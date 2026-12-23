package httpapi

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// 面板插件前端资产托管（ADR-0081 S1）。
//
// 与主壳静态资源的分工：主壳是 embed 进二进制的自有产物（/ 与 /assets/）；
// 插件资产是运行期目录里的第三方产物，只在 /plugin-assets/ 前缀下、且只对
// panel.web_plugin_ids 显式允许的面板插件开放。内核不认识具体插件名或文件名
// （G-01），只做"前缀 + 单段净名 + 后缀白名单 + 允许列表"的结构性校验。
const (
	// pluginAssetsURLPrefix 是面板插件前端资产的 URL 前缀。
	pluginAssetsURLPrefix = "/plugin-assets/"
	// pluginAssetCacheControl 是带版本路径的缓存策略：URL 含 @<version>，
	// 升级即换 URL，旧 URL 的内容永不改变，因此可以长期 immutable。
	pluginAssetCacheControl = "public, max-age=31536000, immutable"
)

// pluginAssetRoutes 注册面板插件资产路由：
// GET /plugin-assets/{id}@{version}/{file}。
//
// {idver} 与 {file} 各占一段：多段路径不匹配本模式，由 routes() 的 "/"
// 兜底回既有 404。id 与 version 在处理器内再按 @ 拆分并逐项校验。
func (s *Server) pluginAssetRoutes() {
	s.mux.HandleFunc("GET "+pluginAssetsURLPrefix+"{idver}/{file}", s.handlePluginAsset)
}

// handlePluginAsset 托管 <pluginRoot>/<id>/<version>/web/<file>。
//
// 安全边界（ADR-0081 Q2/Q5、SECURITY §10）：
//   - 只对 panel.web_plugin_ids 显式允许的插件开放；默认空列表 = 全部 404；
//   - id / version / file 都必须是单段净名：拒绝 /、\、.. 与空段；
//   - 后缀沿用主壳 /assets/ 的白名单（.js/.css/.html），即 Content-Type 的唯一判据；
//   - 插件必须已安装，且 URL 版本等于注册表里的当前版本（旧版本目录不可作为入口）；
//   - 只读普通文件：符号链接、目录、设备文件一律拒绝。
//
// 任何失败都收敛为既有 404 E_NOTFOUND，且响应体不区分「未允许 / 未安装 /
// 版本不符 / 文件不存在」——不泄露插件是否安装、目录结构或文件清单。
func (s *Server) handlePluginAsset(w http.ResponseWriter, r *http.Request) {
	id, version, hasVersion := strings.Cut(r.PathValue("idver"), "@")
	file := r.PathValue("file")
	if !hasVersion || !s.pluginAssetAllowed(id) ||
		!validVersionSegment(version) || !validAssetFileName(file) {
		s.handleNotFound(w, r)
		return
	}
	if !s.pluginAssetInstalled(r, id, version) {
		s.handleNotFound(w, r)
		return
	}
	root := s.pluginAssetRoot()
	if root == "" {
		s.handleNotFound(w, r)
		return
	}
	dir := filepath.Join(root, id, version, "web")
	path := filepath.Join(dir, file)
	// 纵深防御：即使上游校验被绕过，最终路径也必须仍在 web 目录内。
	if !strings.HasPrefix(path, dir+string(filepath.Separator)) {
		s.handleNotFound(w, r)
		return
	}
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		s.handleNotFound(w, r)
		return
	}
	f, err := os.Open(path)
	if err != nil {
		s.handleNotFound(w, r)
		return
	}
	defer func() { _ = f.Close() }()
	w.Header().Set("Content-Type", assetContentType(file))
	w.Header().Set("Cache-Control", pluginAssetCacheControl)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	// ServeContent 流式发送（不把整个文件读进内存），并处理 Range / If-Modified-Since。
	http.ServeContent(w, r, file, info.ModTime(), f)
}

// pluginAssetAllowed 报告插件是否在显式允许列表内。
func (s *Server) pluginAssetAllowed(id string) bool {
	_, ok := s.pluginAssetIDs[id]
	return ok
}

// pluginAssetInstalled 对照插件注册表确认 id 已安装且请求版本就是当前版本。
//
// 只认注册表（不是磁盘目录）：安装器保留的旧版本目录、.staging 与 current
// 符号链接都不能成为资产入口。注册表未装配时 fail-closed（404）。
func (s *Server) pluginAssetInstalled(r *http.Request, id, version string) bool {
	if s.opts.Backend == nil {
		return false
	}
	view, ok, err := s.opts.Backend.Plugin(r.Context(), id)
	return err == nil && ok && view.Version == version
}

// pluginAssetRoot 返回插件落盘根目录，派生规则与 installer 一致
// （paths.plugin_dir，未设置时 <state_dir>/plugins）。
func (s *Server) pluginAssetRoot() string {
	if dir := s.opts.Paths.PluginDir; dir != "" {
		return dir
	}
	if dir := s.opts.Paths.StateDir; dir != "" {
		return filepath.Join(dir, "plugins")
	}
	return ""
}

// validAssetFileName 只接受单段净名 + 主壳同口径的后缀白名单。
func validAssetFileName(name string) bool {
	if name == "" || name == "." || name == ".." ||
		strings.ContainsAny(name, `/\`) || strings.Contains(name, "..") {
		return false
	}
	return assetContentType(name) != ""
}

// validVersionSegment 只接受 MAJOR.MINOR.PATCH 三段数字（与安装目录名同形），
// 挡住 current / .staging / <ver>.bak-<ts> 这类非版本目录与任何路径跳转。
func validVersionSegment(v string) bool {
	if v == "" || len(v) > 32 {
		return false
	}
	parts := strings.Split(v, ".")
	if len(parts) != 3 {
		return false
	}
	for _, part := range parts {
		if part == "" {
			return false
		}
		for _, r := range part {
			if r < '0' || r > '9' {
				return false
			}
		}
	}
	return true
}
