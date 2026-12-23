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

// newPanelEntryServer 构造带真实鉴权、插件根目录、允许列表、默认入口与注册表视图的
// Server（ADR-0081 S3 的 GET / 分支用）。
func newPanelEntryServer(t *testing.T, defaultEntry string, allowed []string, installed []PluginStatus) (*Server, string) {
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
		PanelWebPluginIDs: allowed,
		PanelDefaultEntry: defaultEntry,
		Backend:           versionBackend{plugins: installed},
	}, nil)
	return s, root
}

// TestRootPanelDefaultEntry 覆盖 GET / 的并存入口矩阵（ADR-0081 S3）：
// 默认仍回主壳；panel 只在「入口存在 + 已登录」时 302；其余全部回退 200 主壳。
func TestRootPanelDefaultEntry(t *testing.T) {
	const entryPath = "/plugin-assets/panel-web@0.1.0/index.html"
	enabled := []PluginStatus{{ID: "panel-web", Version: "0.1.0", Enabled: true}}
	disabled := []PluginStatus{{ID: "panel-web", Version: "0.1.0", Enabled: false}}
	tests := []struct {
		name         string
		defaultEntry string
		allowed      []string
		installed    []PluginStatus
		withSession  bool
		writeIndex   bool
		wantStatus   int
		wantLocation string
	}{
		{name: "默认 shell 不跳转", defaultEntry: "shell", allowed: []string{"panel-web"}, installed: enabled,
			withSession: true, writeIndex: true, wantStatus: http.StatusOK},
		{name: "panel 且入口存在已登录 302", defaultEntry: "panel", allowed: []string{"panel-web"}, installed: enabled,
			withSession: true, writeIndex: true, wantStatus: http.StatusFound, wantLocation: entryPath},
		{name: "panel 但未登录回退主壳登录页", defaultEntry: "panel", allowed: []string{"panel-web"}, installed: enabled,
			withSession: false, writeIndex: true, wantStatus: http.StatusOK},
		{name: "panel 但插件未启用回退", defaultEntry: "panel", allowed: []string{"panel-web"}, installed: disabled,
			withSession: true, writeIndex: true, wantStatus: http.StatusOK},
		{name: "panel 但插件未安装回退", defaultEntry: "panel", allowed: []string{"panel-web"}, installed: nil,
			withSession: true, writeIndex: true, wantStatus: http.StatusOK},
		{name: "panel 但允许列表为空回退", defaultEntry: "panel", allowed: nil, installed: enabled,
			withSession: true, writeIndex: true, wantStatus: http.StatusOK},
		{name: "panel 但入口文件缺失回退", defaultEntry: "panel", allowed: []string{"panel-web"}, installed: enabled,
			withSession: true, writeIndex: false, wantStatus: http.StatusOK},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s, root := newPanelEntryServer(t, tt.defaultEntry, tt.allowed, tt.installed)
			if tt.writeIndex {
				writePluginAsset(t, root, "panel-web", "0.1.0", "index.html", "<!doctype html><p>panel</p>")
			}
			var session *http.Cookie
			if tt.withSession {
				session = cookieFrom(t, csrfLogin(t, s), auth.CookieName)
			}
			recorder := getPluginAsset(t, s, "/", session)
			if recorder.Code != tt.wantStatus {
				t.Fatalf("GET / 状态码 = %d，期望 %d（body: %s）",
					recorder.Code, tt.wantStatus, recorder.Body.String())
			}
			if tt.wantLocation != "" {
				if got := recorder.Header().Get("Location"); got != tt.wantLocation {
					t.Fatalf("Location = %q，期望 %q", got, tt.wantLocation)
				}
			}
			// 回退分支必须是主壳 HTML，不是错误体或空白页。
			if tt.wantStatus == http.StatusOK {
				if got := recorder.Header().Get("Content-Type"); got != contentTypeHTML {
					t.Fatalf("回退 Content-Type = %q，期望 %q", got, contentTypeHTML)
				}
			}
		})
	}
}

// TestRootPanelDefaultEntryWithoutAuth 验证未装配鉴权的骨架（测试 / M0）
// 视为已登录：有入口即 302，不因缺少会话 cookie 而卡在回退分支。
func TestRootPanelDefaultEntryWithoutAuth(t *testing.T) {
	root := t.TempDir()
	writePluginAsset(t, root, "panel-web", "0.1.0", "index.html", "<!doctype html><p>panel</p>")
	s := New(Options{
		Version:           "0.1.0-test",
		Paths:             PathsInfo{PluginDir: root},
		PanelWebPluginIDs: []string{"panel-web"},
		PanelDefaultEntry: "panel",
		Backend:           versionBackend{plugins: []PluginStatus{{ID: "panel-web", Version: "0.1.0", Enabled: true}}},
	}, nil)
	recorder := serve(t, s, http.MethodGet, "/")
	if recorder.Code != http.StatusFound {
		t.Fatalf("状态码 = %d，期望 302（body: %s）", recorder.Code, recorder.Body.String())
	}
	if got := recorder.Header().Get("Location"); got != "/plugin-assets/panel-web@0.1.0/index.html" {
		t.Fatalf("Location = %q", got)
	}
}

// TestSystemInfoPanelEntry 验证 /api/v1/system/info 把默认指向与可用入口投影给主壳：
// 入口可用时给 URL，插件未启用时为空串（前端据此隐藏按钮、显示回退提示）。
func TestSystemInfoPanelEntry(t *testing.T) {
	tests := []struct {
		name      string
		installed []PluginStatus
		wantURL   string
	}{
		{name: "已装且启用", installed: []PluginStatus{{ID: "panel-web", Version: "0.1.0", Enabled: true}},
			wantURL: "/plugin-assets/panel-web@0.1.0/index.html"},
		{name: "已装但未启用", installed: []PluginStatus{{ID: "panel-web", Version: "0.1.0", Enabled: false}},
			wantURL: ""},
		{name: "未安装", installed: nil, wantURL: ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s, root := newPanelEntryServer(t, "panel", []string{"panel-web"}, tt.installed)
			writePluginAsset(t, root, "panel-web", "0.1.0", "index.html", "<!doctype html>")
			session := cookieFrom(t, csrfLogin(t, s), auth.CookieName)
			recorder := getPluginAsset(t, s, "/api/v1/system/info", session)
			if recorder.Code != http.StatusOK {
				t.Fatalf("状态码 = %d，期望 200（body: %s）", recorder.Code, recorder.Body.String())
			}
			var body struct {
				Panel PanelInfo `json:"panel"`
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
				t.Fatalf("解码失败: %v", err)
			}
			if body.Panel.DefaultEntry != "panel" {
				t.Fatalf("default_entry = %q，期望 panel", body.Panel.DefaultEntry)
			}
			if body.Panel.EntryURL != tt.wantURL {
				t.Fatalf("entry_url = %q，期望 %q", body.Panel.EntryURL, tt.wantURL)
			}
		})
	}
}
