package httpapi

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/internal/core/auth"
	"github.com/pengtang1024/kore/internal/core/store"
)

// newPluginAssetServer 构造带真实鉴权、插件根目录、面板允许列表与注册表视图的
// Server；返回 Server 与插件根目录（测试自行往里写 <id>/<version>/web/）。
func newPluginAssetServer(t *testing.T, noWeb bool, allowed []string, installed []PluginStatus) (*Server, string) {
	t.Helper()
	root := t.TempDir()
	db, err := store.Open(t.TempDir(), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	s := New(Options{
		Version:           "0.1.0-test",
		Paths:             PathsInfo{StateDir: t.TempDir(), PluginDir: root},
		Auth:              auth.NewManager(db, csrfTestHash(t, "csrf-pass"), 0, false),
		NoWeb:             noWeb,
		PanelWebPluginIDs: allowed,
		Backend:           versionBackend{plugins: installed},
	}, nil)
	return s, root
}

// pluginAssetTestServer 是 noWeb=false 的常用形态。
func pluginAssetTestServer(t *testing.T, allowed []string, installed []PluginStatus) (*Server, string) {
	t.Helper()
	return newPluginAssetServer(t, false, allowed, installed)
}

// writePluginAsset 在 <root>/<id>/<version>/web/ 下写一个资产文件。
func writePluginAsset(t *testing.T, root, id, version, name, content string) string {
	t.Helper()
	dir := filepath.Join(root, id, version, "web")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("建插件 web 目录: %v", err)
	}
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("写插件资产: %v", err)
	}
	return path
}

// getPluginAsset 发一次 GET（session 非 nil 时带会话 cookie）。
func getPluginAsset(t *testing.T, s *Server, path string, session *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if session != nil {
		req.AddCookie(session)
	}
	recorder := httptest.NewRecorder()
	s.Handler().ServeHTTP(recorder, req)
	return recorder
}

// errorCodeOf 解析统一错误体的 code（非错误体返回空串）。
func errorCodeOf(t *testing.T, recorder *httptest.ResponseRecorder) string {
	t.Helper()
	var body map[string]string
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		return ""
	}
	return body["code"]
}

// TestPluginAssetServing 覆盖允许列表、安装/版本核对、后缀白名单、
// 单段路径与未登录鉴权（ADR-0081 S1 的核心判据）。
func TestPluginAssetServing(t *testing.T) {
	s, root := pluginAssetTestServer(t, []string{"panel-web"}, []PluginStatus{
		{ID: "panel-web", Version: "0.1.0"},
		{ID: "other", Version: "0.1.0"},
	})
	writePluginAsset(t, root, "panel-web", "0.1.0", "index.js", "export const x = 1;")
	writePluginAsset(t, root, "panel-web", "0.1.0", "style.css", "body{}")
	writePluginAsset(t, root, "panel-web", "0.1.0", "page.html", "<p>hi</p>")
	writePluginAsset(t, root, "panel-web", "0.1.0", "notes.txt", "nope")
	writePluginAsset(t, root, "other", "0.1.0", "index.js", "x")
	// 旧版本目录存在、但注册表当前版本是 0.1.0：不能被当作入口。
	writePluginAsset(t, root, "panel-web", "0.0.9", "index.js", "old")

	tests := []struct {
		name       string
		path       string
		session    bool
		wantStatus int
		wantCode   string
		wantCT     string
		wantCache  bool
	}{
		{name: "允许列表内 js", path: "/plugin-assets/panel-web@0.1.0/index.js", session: true,
			wantStatus: http.StatusOK, wantCT: contentTypeJS, wantCache: true},
		{name: "允许列表内 css", path: "/plugin-assets/panel-web@0.1.0/style.css", session: true,
			wantStatus: http.StatusOK, wantCT: contentTypeCSS, wantCache: true},
		{name: "允许列表内 html", path: "/plugin-assets/panel-web@0.1.0/page.html", session: true,
			wantStatus: http.StatusOK, wantCT: contentTypeHTML, wantCache: true},
		{name: "未登录 401", path: "/plugin-assets/panel-web@0.1.0/index.js",
			wantStatus: http.StatusUnauthorized, wantCode: "E_UNAUTHORIZED"},
		{name: "不在允许列表", path: "/plugin-assets/other@0.1.0/index.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "版本不匹配（旧目录存在）", path: "/plugin-assets/panel-web@0.0.9/index.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "未安装版本", path: "/plugin-assets/panel-web@9.9.9/index.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "非版本目录名", path: "/plugin-assets/panel-web@current/index.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "缺少 @ 版本", path: "/plugin-assets/panel-web/index.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "文件不存在", path: "/plugin-assets/panel-web@0.1.0/missing.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "未知后缀", path: "/plugin-assets/panel-web@0.1.0/notes.txt", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "多段文件路径", path: "/plugin-assets/panel-web@0.1.0/sub/index.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "文件名含双点", path: "/plugin-assets/panel-web@0.1.0/..index.js", session: true,
			wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var session *http.Cookie
			if tt.session {
				session = cookieFrom(t, csrfLogin(t, s), auth.CookieName)
			}
			recorder := getPluginAsset(t, s, tt.path, session)
			if recorder.Code != tt.wantStatus {
				t.Fatalf("GET %s 状态码 = %d，期望 %d（body: %s）",
					tt.path, recorder.Code, tt.wantStatus, recorder.Body.String())
			}
			if tt.wantCode != "" {
				if code := errorCodeOf(t, recorder); code != tt.wantCode {
					t.Fatalf("错误码 = %q，期望 %q（body: %s）", code, tt.wantCode, recorder.Body.String())
				}
			}
			if tt.wantCT != "" {
				if ct := recorder.Header().Get("Content-Type"); ct != tt.wantCT {
					t.Fatalf("Content-Type = %q，期望 %q", ct, tt.wantCT)
				}
			}
			if tt.wantCache {
				if cc := recorder.Header().Get("Cache-Control"); cc != pluginAssetCacheControl {
					t.Fatalf("Cache-Control = %q，期望 %q", cc, pluginAssetCacheControl)
				}
			}
		})
	}
}

// TestPluginAssetRejectsTraversalAtHandler 直接驱动处理器，覆盖被 ServeMux
// 路径归一化挡住、走不到处理器的穿越形态（../、绝对路径、多段、反斜杠）：
// 处理器自身必须独立拒绝，返回 404。
func TestPluginAssetRejectsTraversalAtHandler(t *testing.T) {
	s, root := pluginAssetTestServer(t, []string{"panel-web"}, []PluginStatus{
		{ID: "panel-web", Version: "0.1.0"},
	})
	writePluginAsset(t, root, "panel-web", "0.1.0", "index.js", "ok")
	tests := []struct {
		name  string
		idver string
		file  string
	}{
		{name: "父目录 ../", idver: "panel-web@0.1.0", file: "../index.js"},
		{name: "双父目录", idver: "panel-web@0.1.0", file: "../../etc/passwd"},
		{name: "仅双点", idver: "panel-web@0.1.0", file: ".."},
		{name: "仅点", idver: "panel-web@0.1.0", file: "."},
		{name: "绝对路径", idver: "panel-web@0.1.0", file: "/etc/passwd"},
		{name: "反斜杠穿越", idver: "panel-web@0.1.0", file: `..\index.js`},
		{name: "反斜杠多段", idver: "panel-web@0.1.0", file: `sub\index.js`},
		{name: "多段", idver: "panel-web@0.1.0", file: "sub/index.js"},
		{name: "id 穿越", idver: "../panel-web@0.1.0", file: "index.js"},
		{name: "版本穿越", idver: "panel-web@../../etc", file: "index.js"},
		{name: "id 带分隔符", idver: "panel-web/../panel-web@0.1.0", file: "index.js"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/plugin-assets/", nil)
			req.SetPathValue("idver", tt.idver)
			req.SetPathValue("file", tt.file)
			recorder := httptest.NewRecorder()
			s.handlePluginAsset(recorder, req)
			if recorder.Code != http.StatusNotFound {
				t.Fatalf("状态码 = %d，期望 404（body: %s）", recorder.Code, recorder.Body.String())
			}
			if code := errorCodeOf(t, recorder); code != "E_NOTFOUND" {
				t.Fatalf("错误码 = %q，期望 E_NOTFOUND", code)
			}
		})
	}
}

// TestPluginAssetRejectsSymlink 验证符号链接不被当作普通资产文件（SECURITY §10 口径）。
func TestPluginAssetRejectsSymlink(t *testing.T) {
	s, root := pluginAssetTestServer(t, []string{"panel-web"}, []PluginStatus{
		{ID: "panel-web", Version: "0.1.0"},
	})
	target := writePluginAsset(t, root, "panel-web", "0.1.0", "index.js", "ok")
	link := filepath.Join(filepath.Dir(target), "link.js")
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("本平台不支持创建符号链接: %v", err)
	}
	session := cookieFrom(t, csrfLogin(t, s), auth.CookieName)
	recorder := getPluginAsset(t, s, "/plugin-assets/panel-web@0.1.0/link.js", session)
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("符号链接状态码 = %d，期望 404（body: %s）", recorder.Code, recorder.Body.String())
	}
}

// TestPluginAssetDisabledWithNoWeb 验证 ADR-0081 Q3：--no-web 时 /plugin-assets/
// 与主壳一起不注册；已登录请求回既有 404（未登录仍先被鉴权层拦成 401，与 /api/v1 一致）。
func TestPluginAssetDisabledWithNoWeb(t *testing.T) {
	s, root := newPluginAssetServer(t, true, []string{"panel-web"}, []PluginStatus{
		{ID: "panel-web", Version: "0.1.0"},
	})
	writePluginAsset(t, root, "panel-web", "0.1.0", "index.js", "ok")
	session := cookieFrom(t, csrfLogin(t, s), auth.CookieName)

	recorder := getPluginAsset(t, s, "/plugin-assets/panel-web@0.1.0/index.js", session)
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("--no-web 下已登录状态码 = %d，期望 404（body: %s）", recorder.Code, recorder.Body.String())
	}
	recorder = getPluginAsset(t, s, "/plugin-assets/panel-web@0.1.0/index.js", nil)
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("--no-web 下未登录状态码 = %d，期望 401（鉴权层先于路由，与 /api/v1 一致）", recorder.Code)
	}
}

// TestPluginAssetRequiresInstalledPlugin 验证注册表未装该插件时 404（不靠磁盘目录猜测）。
func TestPluginAssetRequiresInstalledPlugin(t *testing.T) {
	s, root := pluginAssetTestServer(t, []string{"panel-web"}, nil)
	writePluginAsset(t, root, "panel-web", "0.1.0", "index.js", "ok")
	session := cookieFrom(t, csrfLogin(t, s), auth.CookieName)
	recorder := getPluginAsset(t, s, "/plugin-assets/panel-web@0.1.0/index.js", session)
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("未安装插件状态码 = %d，期望 404（body: %s）", recorder.Code, recorder.Body.String())
	}
	if !strings.Contains(recorder.Body.String(), "E_NOTFOUND") {
		t.Fatalf("期望统一 E_NOTFOUND 错误体，实际: %s", recorder.Body.String())
	}
}
