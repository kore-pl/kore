package httpapi

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"testing"

	"github.com/pengtang1024/kore/internal/core/auth"
	"github.com/pengtang1024/kore/internal/core/store"
)

// newWebToggleTestServer 构造带真实鉴权（而非骨架）的 Server，供 --no-web 行为对照。
// 带 Auth 才能区分"API 正常"与"未登录 401"：静态托管开关只该影响 GET / 与 /assets/。
func newWebToggleTestServer(t *testing.T, noWeb bool) *Server {
	t.Helper()
	db, err := store.Open(t.TempDir(), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return New(Options{
		Version: "0.1.0-test",
		NoWeb:   noWeb,
		Auth:    auth.NewManager(db, csrfTestHash(t, "csrf-pass"), 0, false),
	}, nil)
}

// TestStaticRoutesWebToggle 验证默认注册主壳静态路由、NoWeb 时整组跳过：
// 根壳与资源回既有 404 E_NOTFOUND，健康检查与 API 鉴权不受影响。
func TestStaticRoutesWebToggle(t *testing.T) {
	tests := []struct {
		name       string
		noWeb      bool
		path       string
		wantStatus int
		wantCode   string
	}{
		{name: "默认托管根壳", noWeb: false, path: "/", wantStatus: http.StatusOK},
		{name: "默认托管资源", noWeb: false, path: "/assets/index.js", wantStatus: http.StatusOK},
		{name: "no-web 不托管根壳", noWeb: true, path: "/", wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "no-web 不托管资源", noWeb: true, path: "/assets/index.js", wantStatus: http.StatusNotFound, wantCode: "E_NOTFOUND"},
		{name: "no-web 健康检查照常", noWeb: true, path: "/-/healthz", wantStatus: http.StatusOK},
		{name: "no-web API 照常鉴权", noWeb: true, path: "/api/v1/system/info", wantStatus: http.StatusUnauthorized},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := serve(t, newWebToggleTestServer(t, tt.noWeb), http.MethodGet, tt.path)
			if recorder.Code != tt.wantStatus {
				t.Fatalf("GET %s 状态码 = %d，期望 %d（body: %s）",
					tt.path, recorder.Code, tt.wantStatus, recorder.Body.String())
			}
			if tt.wantCode == "" {
				return
			}
			var body map[string]string
			if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
				t.Fatalf("404 响应不是 JSON: %v（body: %s）", err, recorder.Body.String())
			}
			if body["code"] != tt.wantCode {
				t.Fatalf("错误码 = %q，期望 %q", body["code"], tt.wantCode)
			}
		})
	}
}
