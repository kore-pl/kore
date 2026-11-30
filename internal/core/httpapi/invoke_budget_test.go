package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// budgetBackend 是在途预算测试的最小 Backend：记录调用次数，可选阻塞到 gate 关闭。
type budgetBackend struct {
	mu      sync.Mutex
	calls   int
	gate    chan struct{}
	started chan struct{}
}

func (b *budgetBackend) Plugins(context.Context) ([]PluginStatus, error) { return nil, nil }
func (b *budgetBackend) Plugin(context.Context, string) (PluginStatus, bool, error) {
	return PluginStatus{}, false, nil
}
func (b *budgetBackend) Enable(context.Context, string) error  { return nil }
func (b *budgetBackend) Disable(context.Context, string) error { return nil }
func (b *budgetBackend) Stats(context.Context) (SupervisorStats, error) {
	return SupervisorStats{}, nil
}
func (b *budgetBackend) Invoke(context.Context, string, string, json.RawMessage, string) (json.RawMessage, error) {
	b.mu.Lock()
	b.calls++
	b.mu.Unlock()
	if b.started != nil {
		select {
		case b.started <- struct{}{}:
		default:
		}
	}
	if b.gate != nil {
		<-b.gate
	}
	return json.RawMessage(`{"ok":true}`), nil
}
func (b *budgetBackend) callCount() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.calls
}

// countingBody 统计实际被读取的字节数，用来证明 413 路径没有读 body。
type countingBody struct {
	r io.Reader
	n int
}

func (b *countingBody) Read(p []byte) (int, error) {
	n, err := b.r.Read(p)
	b.n += n
	return n, err
}
func (b *countingBody) Close() error { return nil }

// newBudgetServer 构造不带鉴权的 Server（auth==nil 时路由裸挂，便于直接测 handler）。
func newBudgetServer(t *testing.T, backend Backend) *Server {
	t.Helper()
	return New(Options{Version: "0.1.0-budget", Backend: backend}, nil)
}

// postInvoke 在内存中执行一次 invoke 请求。
func postInvoke(srv *Server, body io.Reader) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/api/v1/invoke/echo/echo", body)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	return rec
}

// decodeErrorBody 解析统一错误体。
func decodeErrorBody(t *testing.T, rec *httptest.ResponseRecorder) errorBody {
	t.Helper()
	var body errorBody
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("响应不是统一错误体: %v body=%s", err, rec.Body.String())
	}
	return body
}

// TestResolveInvokeBudgetFormula 覆盖预算公式：env > cgroup/4（封顶 16 MiB）> 默认 16 MiB。
func TestResolveInvokeBudgetFormula(t *testing.T) {
	noCgroup := func() (int64, bool) { return 0, false }
	cgroup := func(n int64) func() (int64, bool) {
		return func() (int64, bool) { return n, true }
	}
	getenv := func(v string) func(string) string {
		return func(string) string { return v }
	}
	cases := []struct {
		name       string
		env        string
		cg         func() (int64, bool)
		want       int64
		wantSource string
	}{
		{"无 cgroup 默认 16MiB", "", noCgroup, 16 << 20, "default"},
		{"cgroup 64MiB → 1/4 = 16MiB", "", cgroup(64 << 20), 16 << 20, "cgroup"},
		{"cgroup 128MiB → 仍封顶 16MiB", "", cgroup(128 << 20), 16 << 20, "cgroup"},
		{"cgroup 8MiB → 2MiB", "", cgroup(8 << 20), 2 << 20, "cgroup"},
		{"env 覆盖优先于 cgroup", "1048576", cgroup(64 << 20), 1 << 20, "env"},
		{"env 超过 64MiB 截断", "134217728", noCgroup, 64 << 20, "env"},
		{"env 非法回退 cgroup", "abc", cgroup(32 << 20), 8 << 20, "cgroup"},
		{"env 为 0 回退默认", "0", noCgroup, 16 << 20, "default"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, source := resolveInvokeBudget(getenv(c.env), c.cg)
			if got != c.want {
				t.Fatalf("预算 = %d，期望 %d", got, c.want)
			}
			if !strings.HasPrefix(source, c.wantSource) {
				t.Fatalf("来源 = %q，期望前缀 %q", source, c.wantSource)
			}
		})
	}
	// env 来源必须写明变量名，供启动日志定位覆盖方。
	_, source := resolveInvokeBudget(getenv("1048576"), noCgroup)
	if !strings.Contains(source, invokeBudgetEnv) {
		t.Fatalf("env 来源未包含变量名: %q", source)
	}
}

// TestParseCgroupV2Path 覆盖 cgroup v2 归属解析（0::<path>）。
func TestParseCgroupV2Path(t *testing.T) {
	cases := []struct {
		name string
		data string
		want string
		ok   bool
	}{
		{"systemd scope", "0::/user.slice/user-1000.slice/app.slice/x.scope\n", "/user.slice/user-1000.slice/app.slice/x.scope", true},
		{"多行取 v2 行", "1:name=systemd:/legacy\n0::/a/b\n", "/a/b", true},
		{"根 cgroup 不读", "0::/\n", "", false},
		{"v1 行不认", "1:name=systemd:/x\n", "", false},
		{"空内容", "", "", false},
		{"上跳路径拒绝", "0::/a/../b\n", "", false},
		{"带空格容错", "  0::/a/b  \n", "/a/b", true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, ok := parseCgroupV2Path(c.data)
			if ok != c.ok || got != c.want {
				t.Fatalf("parseCgroupV2Path(%q) = (%q,%v)，期望 (%q,%v)", c.data, got, ok, c.want, c.ok)
			}
		})
	}
}

// TestParseCgroupMemoryMax 覆盖 memory.max 文本解析（数字 / max / 脏值）。
func TestParseCgroupMemoryMax(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want int64
		ok   bool
	}{
		{"64MiB", "67108864\n", 64 << 20, true},
		{"无限额", "max\n", 0, false},
		{"空", "", 0, false},
		{"非法", "abc", 0, false},
		{"零", "0", 0, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, ok := parseCgroupMemoryMax(c.raw)
			if ok != c.ok || got != c.want {
				t.Fatalf("parseCgroupMemoryMax(%q) = (%d,%v)，期望 (%d,%v)", c.raw, got, ok, c.want, c.ok)
			}
		})
	}
}

// TestInvokeBudgetAcquireRelease 覆盖预算加减与拒绝边界。
func TestInvokeBudgetAcquireRelease(t *testing.T) {
	b := &invokeBudget{limit: 100}
	if !b.acquire(60) {
		t.Fatal("首次 60 字节应准入")
	}
	if b.acquire(60) {
		t.Fatal("在途 60 + 60 > 100 应拒绝（不排队）")
	}
	if got := b.inFlightBytes(); got != 60 {
		t.Fatalf("在途 = %d，期望 60", got)
	}
	b.release(60)
	if got := b.inFlightBytes(); got != 0 {
		t.Fatalf("释放后在途 = %d，期望 0", got)
	}
	if !b.acquire(100) {
		t.Fatal("释放后 100 字节应重新准入")
	}
	if b.acquire(1) {
		t.Fatal("预算已满时 1 字节也应拒绝")
	}
	b.release(100)
	// 超预算的单请求也必须立即拒绝，不能"部分预留"。
	if b.acquire(101) {
		t.Fatal("单请求超过总预算应拒绝")
	}
}

// TestInvokeBudget413DoesNotReadBody 覆盖预算耗尽：413 E_LIMIT + Retry-After + 不读 body。
func TestInvokeBudget413DoesNotReadBody(t *testing.T) {
	backend := &budgetBackend{}
	srv := newBudgetServer(t, backend)
	srv.invokeBudget = &invokeBudget{limit: 100}
	body := &countingBody{r: strings.NewReader(strings.Repeat("a", 200))}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/invoke/echo/echo", nil)
	req.Body = body
	req.ContentLength = 200 // charge=400 > 100
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("状态码 = %d，期望 413 body=%s", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Retry-After"); got != invokeRetryAfter {
		t.Fatalf("Retry-After = %q，期望 %s", got, invokeRetryAfter)
	}
	errBody := decodeErrorBody(t, rec)
	if errBody.Code != pluginapi.E_LIMIT {
		t.Fatalf("错误码 = %q，期望 %q", errBody.Code, pluginapi.E_LIMIT)
	}
	for _, want := range []string{"请", "KORE_INVOKE_BUDGET", "Retry-After"} {
		if !strings.Contains(errBody.Message, want) {
			t.Fatalf("413 文案缺可操作信息 %q: %s", want, errBody.Message)
		}
	}
	if body.n != 0 {
		t.Fatalf("预算拒绝路径读取了 %d 字节 body（应为 0）", body.n)
	}
	if got := backend.callCount(); got != 0 {
		t.Fatalf("预算拒绝后不应转发 invoke，实际调用 %d 次", got)
	}
	if got := srv.invokeBudget.inFlightBytes(); got != 0 {
		t.Fatalf("拒绝后在途 = %d，期望 0", got)
	}
}

// TestInvokeBudgetReleaseAfterSuccess 覆盖成功后释放：连续两次同尺寸请求都应 200。
func TestInvokeBudgetReleaseAfterSuccess(t *testing.T) {
	backend := &budgetBackend{}
	srv := newBudgetServer(t, backend)
	srv.invokeBudget = &invokeBudget{limit: 100}
	payload := `{"ok":true}` // 11 B → charge=22 ≤ 100
	for i := 0; i < 2; i++ {
		rec := postInvoke(srv, strings.NewReader(payload))
		if rec.Code != http.StatusOK {
			t.Fatalf("第 %d 次应 200，实际 %d body=%s", i+1, rec.Code, rec.Body.String())
		}
		if got := srv.invokeBudget.inFlightBytes(); got != 0 {
			t.Fatalf("第 %d 次结束后在途 = %d，期望 0（未释放则第二次会被 413）", i+1, got)
		}
	}
	if got := backend.callCount(); got != 2 {
		t.Fatalf("后端调用 = %d，期望 2", got)
	}
}

// TestInvokeBudgetExhaustedImmediate413 覆盖并发：第一个在途时第二个立即 413，不排队。
func TestInvokeBudgetExhaustedImmediate413(t *testing.T) {
	gate := make(chan struct{})
	started := make(chan struct{}, 1)
	backend := &budgetBackend{gate: gate, started: started}
	srv := newBudgetServer(t, backend)
	srv.invokeBudget = &invokeBudget{limit: 200}
	payload := `{"text":"` + strings.Repeat("a", 48) + `"}` // 59 B → charge=118，×2 > 200

	firstDone := make(chan *httptest.ResponseRecorder, 1)
	go func() { firstDone <- postInvoke(srv, strings.NewReader(payload)) }()
	<-started
	if got := srv.invokeBudget.inFlightBytes(); got != 118 {
		t.Fatalf("第一个请求在途 = %d，期望 118", got)
	}
	// 第二个请求同步执行：若实现成排队，这里会一直阻塞到 gate 关闭（测试超时即失败）。
	second := postInvoke(srv, strings.NewReader(payload))
	if second.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("第二个请求状态码 = %d，期望 413 body=%s", second.Code, second.Body.String())
	}
	if got := decodeErrorBody(t, second).Code; got != pluginapi.E_LIMIT {
		t.Fatalf("第二个请求错误码 = %q，期望 %q", got, pluginapi.E_LIMIT)
	}
	close(gate)
	first := <-firstDone
	if first.Code != http.StatusOK {
		t.Fatalf("第一个请求应 200，实际 %d body=%s", first.Code, first.Body.String())
	}
	if got := srv.invokeBudget.inFlightBytes(); got != 0 {
		t.Fatalf("全部结束后在途 = %d，期望 0", got)
	}
	// 释放后同尺寸请求可再次准入。
	if rec := postInvoke(srv, strings.NewReader(payload)); rec.Code != http.StatusOK {
		t.Fatalf("释放后同尺寸请求应 200，实际 %d", rec.Code)
	}
}

// TestInvokeMissingContentLength411 覆盖缺 Content-Length：411 且不读 body。
func TestInvokeMissingContentLength411(t *testing.T) {
	backend := &budgetBackend{}
	srv := newBudgetServer(t, backend)
	body := &countingBody{r: strings.NewReader(`{"x":1}`)}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/invoke/echo/echo", nil)
	req.Body = body
	req.ContentLength = -1
	req.TransferEncoding = []string{"chunked"}
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusLengthRequired {
		t.Fatalf("状态码 = %d，期望 411 body=%s", rec.Code, rec.Body.String())
	}
	if errBody := decodeErrorBody(t, rec); !strings.Contains(errBody.Message, "Content-Length") {
		t.Fatalf("411 文案未说明 Content-Length: %s", errBody.Message)
	}
	if body.n != 0 {
		t.Fatalf("411 路径读取了 %d 字节 body（应为 0）", body.n)
	}
	if got := backend.callCount(); got != 0 {
		t.Fatalf("411 后不应转发 invoke，实际 %d", got)
	}
}

// TestInvokeOverProtocolLimit413 覆盖 Content-Length 超过协议 8 MiB 上限：413 E_INVALID，不读 body。
func TestInvokeOverProtocolLimit413(t *testing.T) {
	backend := &budgetBackend{}
	srv := newBudgetServer(t, backend)
	body := &countingBody{r: strings.NewReader("x")}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/invoke/echo/echo", nil)
	req.Body = body
	req.ContentLength = maxInvokeBody + 1
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("状态码 = %d，期望 413 body=%s", rec.Code, rec.Body.String())
	}
	if got := decodeErrorBody(t, rec).Code; got != "E_INVALID" {
		t.Fatalf("错误码 = %q，期望 E_INVALID", got)
	}
	if body.n != 0 {
		t.Fatalf("协议上限拒绝路径读取了 %d 字节 body（应为 0）", body.n)
	}
	if got := backend.callCount(); got != 0 {
		t.Fatalf("协议上限拒绝后不应转发 invoke，实际 %d", got)
	}
}

// TestNewInvokeBudgetLogsEffectiveSource 覆盖启动日志：effective budget 与来源必须可见。
func TestNewInvokeBudgetLogsEffectiveSource(t *testing.T) {
	t.Setenv(invokeBudgetEnv, "1048576")
	var buf bytes.Buffer
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelInfo})))
	t.Cleanup(func() { slog.SetDefault(old) })

	b := newInvokeBudget()
	if got := b.limitBytes(); got != 1<<20 {
		t.Fatalf("预算 = %d，期望 1 MiB", got)
	}
	out := buf.String()
	for _, want := range []string{"budget_bytes=1048576", invokeBudgetEnv, "charge_factor=2",
		"memory_limit_bytes=", "memory_hint="} {
		if !strings.Contains(out, want) {
			t.Fatalf("启动日志缺 %q: %s", want, out)
		}
	}
}

// TestInvokeMemoryHint 覆盖只读内存建议的三条分支：低于 128 MiB / 达标 / 无 cgroup 限额。
func TestInvokeMemoryHint(t *testing.T) {
	cases := []struct {
		name  string
		limit int64
		cg    int64
		known bool
		wants []string
	}{
		{"64MiB 低于建议", 16 << 20, 64 << 20, true, []string{"64 MiB", "128 MiB", "100%", invokeBudgetEnv}},
		{"128MiB 达标", 16 << 20, 128 << 20, true, []string{"128 MiB", "无额外内存建议"}},
		{"无 cgroup 限额", 16 << 20, 0, false, []string{"未检测到", "无额外内存限制建议"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := memoryHint(c.limit, c.cg, c.known)
			for _, want := range c.wants {
				if !strings.Contains(got, want) {
					t.Fatalf("memoryHint 缺 %q: %s", want, got)
				}
			}
		})
	}
}

// TestHealthzExposesInvokeMemoryHint 覆盖 /-/healthz 的只读预算 / cgroup 限额 / 建议字段。
func TestHealthzExposesInvokeMemoryHint(t *testing.T) {
	srv := newBudgetServer(t, &budgetBackend{})
	srv.invokeBudget = &invokeBudget{limit: 16 << 20, memoryMax: 64 << 20, memoryKnown: true}
	rec := serve(t, srv, http.MethodGet, "/-/healthz")
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d，期望 200 body=%s", rec.Code, rec.Body.String())
	}
	var body healthBody
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("响应不是 healthBody: %v body=%s", err, rec.Body.String())
	}
	if body.Status != "ok" {
		t.Fatalf("status = %q，期望 ok", body.Status)
	}
	if body.InvokeBudget != "16 MiB" {
		t.Fatalf("invoke_budget = %q，期望 16 MiB", body.InvokeBudget)
	}
	if body.MemoryLimit != "64 MiB" {
		t.Fatalf("memory_limit = %q，期望 64 MiB", body.MemoryLimit)
	}
	for _, want := range []string{"128 MiB", "100%", invokeBudgetEnv} {
		if !strings.Contains(body.MemoryAdvice, want) {
			t.Fatalf("memory_advice 缺 %q: %s", want, body.MemoryAdvice)
		}
	}
	// 未探测到 cgroup 限额时明确标 unknown，不伪装成 0 MiB。
	srv.invokeBudget = &invokeBudget{limit: 1 << 20}
	rec = serve(t, srv, http.MethodGet, "/-/healthz")
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("响应不是 healthBody: %v", err)
	}
	if body.MemoryLimit != "unknown" {
		t.Fatalf("memory_limit = %q，期望 unknown", body.MemoryLimit)
	}
	if !strings.Contains(body.MemoryAdvice, "未检测到") {
		t.Fatalf("memory_advice 未说明未检测到限额: %s", body.MemoryAdvice)
	}
}

// TestFormatBudget 覆盖 413 文案的 MiB 格式化。
func TestFormatBudget(t *testing.T) {
	cases := []struct {
		in   int64
		want string
	}{
		{16 << 20, "16 MiB"},
		{1 << 20, "1 MiB"},
		{3 << 19, "1.5 MiB"},
	}
	for _, c := range cases {
		if got := formatBudget(c.in); got != c.want {
			t.Fatalf("formatBudget(%d) = %q，期望 %q", c.in, got, c.want)
		}
	}
}
