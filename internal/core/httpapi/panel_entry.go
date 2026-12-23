package httpapi

import (
	"context"
	"net/http"
	"os"
	"path/filepath"

	"github.com/pengtang1024/kore/internal/core/auth"
)

// 面板默认入口取值（配置 panel.default_entry，ADR-0081 S3）。
//
// httpapi 不 import config（G-01 薄壳），故在此保留最小枚举；与
// config.PanelEntryShell / config.PanelEntryPanel 同值，字段表以
// docs/DATA-MODEL.md 为唯一真源。
const (
	panelDefaultEntryShell = "shell"
	panelDefaultEntryPanel = "panel"
	// panelEntryFile 是面板 UI 的入口文件（相对插件 web/ 目录）。
	panelEntryFile = "index.html"
)

// panelDefaultEntryValue 返回生效的默认入口：空值等价 shell（配置层默认）。
// 非法值已在配置层被拒绝启动（退出码 2），这里只做零值归一。
func (s *Server) panelDefaultEntryValue() string {
	if s.opts.PanelDefaultEntry == panelDefaultEntryPanel {
		return panelDefaultEntryPanel
	}
	return panelDefaultEntryShell
}

// panelEntryURL 返回当前可用的面板入口 URL；空串表示没有可用入口。
//
// 入口按 panel.web_plugin_ids 的顺序选择（配置驱动，内核不硬编码任何插件名，
// G-01）：取第一个「已安装、已启用、且 <plugin_dir>/<id>/<version>/web/index.html
// 是普通文件」的插件。面板资产路由要求登录会话（ADR-0081 S1），所以这个 URL
// 只代表静态入口可用，不代表当前请求已登录。
func (s *Server) panelEntryURL(ctx context.Context) string {
	if s.opts.NoWeb || s.opts.Backend == nil {
		return ""
	}
	root := s.pluginAssetRoot()
	if root == "" {
		return ""
	}
	for _, id := range s.opts.PanelWebPluginIDs {
		view, ok, err := s.opts.Backend.Plugin(ctx, id)
		if err != nil || !ok || !view.Enabled || !validVersionSegment(view.Version) {
			continue
		}
		info, err := os.Stat(filepath.Join(root, id, view.Version, "web", panelEntryFile))
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		return pluginAssetsURLPrefix + id + "@" + view.Version + "/" + panelEntryFile
	}
	return ""
}

// panelEntryReachable 报告当前请求是否已有登录会话。
//
// 面板资产前缀不在公开白名单内，未登录跳过去只会得到 401（ADR-0081 S1）；
// 没有会话时先返回主壳登录页，登录后再访问 / 才跳转。未装配鉴权
// （测试 / M0 探活骨架）时视为可达。
func (s *Server) panelEntryReachable(r *http.Request) bool {
	if s.auth == nil {
		return true
	}
	cookie, err := r.Cookie(auth.CookieName)
	if err != nil || cookie.Value == "" {
		return false
	}
	_, err = s.auth.Validate(cookie.Value)
	return err == nil
}
