package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/pengtang1024/kore/internal/core/auth"
	"github.com/pengtang1024/kore/internal/core/store"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件是 /api/v1/sites/{domain}/rewrite 三层契约的证据：
//  1. 形状与转发：方法名/参数原样到 Backend.Invoke，结果原样回；
//  2. 边界：域名形状、JSON 对象、64 KiB 硬顶、空文本——都在内核侧就被判死，不到插件；
//  3. 鉴权：未登录 401、写路径缺 system:admin 401、CSRF 缺失不得写通。
//
// 之所以能在 Auth=nil 下跑：M0 探活骨架未装配鉴权时 authorizeSiteRewrite 直接放行，
// 与既有 handler 的口径一致（写路径的真实鉴权断言在第二个用例里单独覆盖）。

// rewriteCall 是一次被记录的插件调用。
type rewriteCall struct {
	plugin string
	method string
	params string
	reqID  string
}

// rewriteFakeBackend 是最小 Backend 替身：只关心 Invoke，其余方法返回零值。
type rewriteFakeBackend struct {
	calls  []rewriteCall
	result json.RawMessage
	err    error
}

func (f *rewriteFakeBackend) Plugins(context.Context) ([]PluginStatus, error) { return nil, nil }

func (f *rewriteFakeBackend) Plugin(context.Context, string) (PluginStatus, bool, error) {
	return PluginStatus{}, false, nil
}

func (f *rewriteFakeBackend) Enable(context.Context, string) error  { return nil }
func (f *rewriteFakeBackend) Disable(context.Context, string) error { return nil }
func (f *rewriteFakeBackend) Stats(context.Context) (SupervisorStats, error) {
	return SupervisorStats{}, nil
}

func (f *rewriteFakeBackend) Invoke(_ context.Context, plugin, method string,
	params json.RawMessage, reqID string) (json.RawMessage, error) {
	f.calls = append(f.calls, rewriteCall{plugin: plugin, method: method, params: string(params), reqID: reqID})
	if f.err != nil {
		return nil, f.err
	}
	return f.result, nil
}

// newRewriteTestServer 造一个装配了伪静态路由的 Server。
// task-190 起接线在 New() 内（server.go 的 registerSiteRewrite()），这里不再重复注册
// ——重复注册同 pattern 会让 ServeMux 直接 panic。
func newRewriteTestServer(t *testing.T, backend Backend, opts Options) *Server {
	t.Helper()
	opts.Backend = backend
	return New(opts, nil)
}

// TestSiteRewriteRoutesProxyToPlugin 覆盖三个方法的转发与参数形状。
func TestSiteRewriteRoutesProxyToPlugin(t *testing.T) {
	fake := &rewriteFakeBackend{result: json.RawMessage(`{"text":"location / { }","lines":1}`)}
	srv := newRewriteTestServer(t, fake, Options{})

	// GET：domain 进路径，参数只有 domain。
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/sites/example.com/rewrite", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET 应 200，实际 %d: %s", rec.Code, rec.Body.String())
	}
	if rec.Body.String() != `{"text":"location / { }","lines":1}` {
		t.Fatalf("结果应原样透传，实际 %s", rec.Body.String())
	}
	if len(fake.calls) != 1 || fake.calls[0].method != "site.rewrite.get" || fake.calls[0].plugin != "site" {
		t.Fatalf("GET 转发不对: %+v", fake.calls)
	}
	if fake.calls[0].params != `{"domain":"example.com"}` {
		t.Fatalf("GET 参数=%s", fake.calls[0].params)
	}

	// PUT：正文 text 转成 {domain,text}，且 rewrite 别名等价。
	for _, body := range []string{
		`{"text":"location /x/ { return 301 /y/; }"}`,
		`{"rewrite":"location /x/ { return 301 /y/; }"}`,
	} {
		fake.calls = nil
		rec = httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPut, "/api/v1/sites/example.com/rewrite", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("PUT %s 应 200，实际 %d: %s", body, rec.Code, rec.Body.String())
		}
		if len(fake.calls) != 1 || fake.calls[0].method != "site.rewrite.set" {
			t.Fatalf("PUT 转发不对: %+v", fake.calls)
		}
		want := `{"domain":"example.com","text":"location /x/ { return 301 /y/; }"}`
		if fake.calls[0].params != want {
			t.Fatalf("PUT 参数=%s，期望 %s", fake.calls[0].params, want)
		}
	}

	// DELETE：只带 domain。
	fake.calls = nil
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/v1/sites/example.com/rewrite", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE 应 200，实际 %d: %s", rec.Code, rec.Body.String())
	}
	if len(fake.calls) != 1 || fake.calls[0].method != "site.rewrite.remove" {
		t.Fatalf("DELETE 转发不对: %+v", fake.calls)
	}
}

// TestSiteRewriteRejectsBadShapeBeforePlugin 覆盖「便宜判死」的边界：插件一次都不该被调到。
func TestSiteRewriteRejectsBadShapeBeforePlugin(t *testing.T) {
	cases := []struct {
		name    string
		method  string
		path    string
		body    string
		wantHas string
	}{
		{"域名穿越", http.MethodGet, "/api/v1/sites/..%2Fetc/rewrite", "", "域名不合法"},
		{"域名大写", http.MethodGet, "/api/v1/sites/Example.com/rewrite", "", "域名不合法"},
		{"空正文", http.MethodPut, "/api/v1/sites/example.com/rewrite", `{}`, "缺少 rewrite 文本"},
		{"空白正文", http.MethodPut, "/api/v1/sites/example.com/rewrite", `{"text":"  \n "}`, "缺少 rewrite 文本"},
		{"裸文本", http.MethodPut, "/api/v1/sites/example.com/rewrite", "location / { }", "JSON 对象"},
		{"非法 JSON", http.MethodPut, "/api/v1/sites/example.com/rewrite", `{"text":}`, "解析失败"},
		{"空请求体", http.MethodPut, "/api/v1/sites/example.com/rewrite", "", "请求体为空"},
		{"超 64 KiB", http.MethodPut, "/api/v1/sites/example.com/rewrite",
			`{"text":"` + strings.Repeat("a", maxSiteRewriteBody) + `"}`, "上限"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fake := &rewriteFakeBackend{result: json.RawMessage(`{}`)}
			srv := newRewriteTestServer(t, fake, Options{})
			var body *bytes.Reader
			if tc.body == "" {
				body = bytes.NewReader(nil)
			} else {
				body = bytes.NewReader([]byte(tc.body))
			}
			req := httptest.NewRequest(tc.method, tc.path, body)
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("应 400，实际 %d: %s", rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), tc.wantHas) {
				t.Fatalf("错误文案不含 %q: %s", tc.wantHas, rec.Body.String())
			}
			if len(fake.calls) != 0 {
				t.Fatalf("畸形请求不得到插件: %+v", fake.calls)
			}
		})
	}
}

// TestSiteRewritePassesPluginErrorThrough 覆盖插件错误码原样映射。
func TestSiteRewritePassesPluginErrorThrough(t *testing.T) {
	fake := &rewriteFakeBackend{err: &pluginapi.Error{
		Code: pluginapi.E_INVALID, Message: "第 2 行：拒绝 include —— 可读取任意 root 可读文件",
	}}
	srv := newRewriteTestServer(t, fake, Options{})
	req := httptest.NewRequest(http.MethodPut, "/api/v1/sites/example.com/rewrite",
		strings.NewReader(`{"text":"location /x/ {\n    include /etc/passwd;\n}"}`))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("E_INVALID 应映射 400，实际 %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "拒绝 include") {
		t.Fatalf("插件错误消息应原样透传: %s", rec.Body.String())
	}
}

// TestSiteRewriteRequiresSessionAndAdmin 覆盖鉴权：读要登录、写要 system:admin + CSRF。
func TestSiteRewriteRequiresSessionAndAdmin(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "state"), nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	hash, err := auth.HashPassword("correct-horse-battery")
	if err != nil {
		t.Fatal(err)
	}
	mgr := auth.NewManager(st, hash, time.Hour, false)
	fake := &rewriteFakeBackend{result: json.RawMessage(`{"changed":true}`)}
	srv := newRewriteTestServer(t, fake, Options{Auth: mgr})

	// 未登录：GET/PUT 都 401，且不到插件。
	for _, method := range []string{http.MethodGet, http.MethodPut} {
		fake.calls = nil
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1/sites/example.com/rewrite", strings.NewReader(`{"text":"return 404;"}`))
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("未登录 %s 应 401，实际 %d: %s", method, rec.Code, rec.Body.String())
		}
		if len(fake.calls) != 0 {
			t.Fatalf("未登录请求不得到插件: %+v", fake.calls)
		}
	}
	t.Log("[OK] 未登录：GET/PUT 均 401 且调用未越过内核边界")

	// 已登录但写请求缺 CSRF：必须被 CSRF 中间件拦住（不得写通）。
	sessionCookie, csrfCookie := loginWithCookies(t, srv)
	fake.calls = nil
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPut, "/api/v1/sites/example.com/rewrite", strings.NewReader(`{"text":"return 404;"}`))
	req.AddCookie(sessionCookie) // 只带会话，不带双提交头
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code == http.StatusOK || len(fake.calls) != 0 {
		t.Fatalf("缺 CSRF 的写请求不得通过，实际 %d / calls=%+v: %s", rec.Code, fake.calls, rec.Body.String())
	}
	t.Logf("[OK] 缺 CSRF 的写请求被拦：HTTP %d，插件调用 0 次", rec.Code)

	// 会话 + CSRF：写路径放行，且能力判定用的是 system:admin（admin 会话具备）。
	fake.calls = nil
	rec = httptest.NewRecorder()
	req = withCookies(httptest.NewRequest(http.MethodPut, "/api/v1/sites/example.com/rewrite",
		strings.NewReader(`{"text":"return 404;"}`)), sessionCookie, csrfCookie)
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("会话+CSRF 的写请求应 200，实际 %d: %s", rec.Code, rec.Body.String())
	}
	if len(fake.calls) != 1 || fake.calls[0].method != "site.rewrite.set" {
		t.Fatalf("合法写请求应转发到插件: %+v", fake.calls)
	}
	t.Log("[OK] 会话+CSRF：写请求转发到 site.rewrite.set")

	// 只读令牌（缺 system:admin）走写路径：必须 401 而不是靠插件兜底。
	readOnly := newRewriteTestServer(t, fake, Options{
		Auth: mgr,
		CapabilityResolver: func(*http.Request) (string, []string) {
			return "token:readonly", []string{"system:read"}
		},
	})
	fake.calls = nil
	rec = httptest.NewRecorder()
	// 会话与 CSRF 都齐备，只把能力集换成只读——这样 401 只能来自 system:admin 判定，
	// 而不是被 CSRF 中间件提前拦掉（否则断言不到真正的越权门）。
	req = withCookies(httptest.NewRequest(http.MethodPut, "/api/v1/sites/example.com/rewrite",
		strings.NewReader(`{"text":"return 404;"}`)), sessionCookie, csrfCookie)
	readOnly.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("缺 system:admin 的写请求应 401，实际 %d: %s", rec.Code, rec.Body.String())
	}
	if len(fake.calls) != 0 {
		t.Fatalf("越权写请求不得到插件: %+v", fake.calls)
	}
	if !strings.Contains(rec.Body.String(), "system:admin") {
		t.Fatalf("越权文案应点名 system:admin: %s", rec.Body.String())
	}
}

// TestSiteRewriteBackendMissing 覆盖后端未装配时不得 200。
func TestSiteRewriteBackendMissing(t *testing.T) {
	srv := New(Options{}, nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/sites/example.com/rewrite", nil))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("后端未装配应 500，实际 %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), pluginapi.E_INTERNAL) {
		t.Fatalf("应回 %s: %s", pluginapi.E_INTERNAL, rec.Body.String())
	}
}
