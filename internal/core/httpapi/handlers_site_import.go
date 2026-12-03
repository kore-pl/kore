package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 站点迁移扫描端点：GET /api/v1/site-import/scan?root=&panel=
//
// 它只做一件事：把**别的面板**写的 nginx 站点配置读成显式 DTO，供「站点迁移」向导
// 预览、勾选、逐条说明「为什么不支持 + 怎么办」。真正的建站不走这里——向导拿到勾选
// 后调 site 插件自己的 site.create。
//
// 分层（P2 架构）：
//   - 内核 = 特权只读宿主适配：探测面板目录、列 .conf、按上限读原文、探测证书可读性；
//   - site 插件 = 业务语义：nginx 语法解析、字段归一化、可导入判定（site.import.scan /
//     site.import.finalize）。
//
// 为什么不让插件自己读文件：插件以 kore-<id> 低权身份运行，读不到 /www/server/panel
// 与 /opt/1panel；让内核只做受控只读，比新增「任意文件读」root-action 的攻击面小。
//
// 为什么只读：迁移的第一步是"先看清楚"，写动作必须显式确认（USABILITY §7）；
// 源面板是**别人的系统**，任何写入都可能把它弄坏。本端点不执行外部命令、不碰 nginx。

const siteImportScanPath = "/api/v1/site-import/scan"

// siteImportScanTimeout 是单次扫描的硬上限；超时返回已解析部分并标 partial。
const siteImportScanTimeout = 5 * time.Second

// siteImportPluginID 是站点迁移解析的提供方（站点插件）。
const siteImportPluginID = "site"

// siteImportSource 是一个源面板的探测结果（显式 DTO，G-24）。
type siteImportSource struct {
	Panel     string `json:"panel"`     // bt / 1panel
	Label     string `json:"label"`     // 宝塔面板 / 1Panel
	Root      string `json:"root"`      // 探测的根目录
	ConfDir   string `json:"conf_dir"`  // 实际命中的站点配置目录
	Available bool   `json:"available"` // true = 本机有这个面板的配置
	Note      string `json:"note"`      // 给用户看的一句说明
}

// siteImportIssue 是「为什么不支持」的一条原因（reason + 怎么办 hint）。
type siteImportIssue struct {
	Reason string `json:"reason"`
	Hint   string `json:"hint"`
}

// siteImportSite 是一个可预览的站点（显式 DTO，G-24）。
type siteImportSite struct {
	ID            string            `json:"id"`
	Panel         string            `json:"panel"`
	ConfPath      string            `json:"conf_path"`
	Domains       []string          `json:"domains"` // 原始 server_name 列表
	Aliases       []string          `json:"aliases"` // 除主域名外的其余域名（导入后需手工添加）
	PrimaryDomain string            `json:"primary_domain"`
	Root          string            `json:"root"`
	Kind          string            `json:"kind"`       // static / php / proxy / unknown
	KindLabel     string            `json:"kind_label"` // 静态站点 / PHP 站点 / 反向代理 / 未识别
	PHPVersion    string            `json:"php_version"`
	ProxyUpstream string            `json:"proxy_upstream"`
	Ports         []int             `json:"ports"`
	HTTPS         bool              `json:"https"`
	SSLCert       string            `json:"ssl_cert"`
	SSLKey        string            `json:"ssl_key"`
	SSLReady      bool              `json:"ssl_ready"` // 证书与私钥在**本机**存在且可读
	Importable    bool              `json:"importable"`
	Blockers      []siteImportIssue `json:"blockers"`
	Notes         []string          `json:"notes"`
}

// siteImportSkip 是一个没能解析成站点的文件（逐条说明原因与怎么办）。
type siteImportSkip struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
	Hint   string `json:"hint"`
}

// siteImportScanBody 是扫描响应（显式 DTO，G-24）。
type siteImportScanBody struct {
	Panel      string             `json:"panel"` // bt / 1panel / generic / none
	PanelLabel string             `json:"panel_label"`
	SourceRoot string             `json:"source_root"`
	ConfDir    string             `json:"conf_dir"`
	Scanned    int                `json:"scanned"` // 成功解析的文件数
	Partial    bool               `json:"partial"` // true = 有文件因超时/超限未解析
	Sites      []siteImportSite   `json:"sites"`
	Skipped    []siteImportSkip   `json:"skipped"`
	Warnings   []string           `json:"warnings"`
	Detected   []siteImportSource `json:"detected"`
	Note       string             `json:"note"`
}

// ── 与 site 插件的方法级契约（显式字段，G-24）───────────────────────────

// siteImportScanFile 是传给插件的单个站点配置原文。
type siteImportScanFile struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

// siteImportScanParams 是 site.import.scan 的入参。
type siteImportScanParams struct {
	Panel string               `json:"panel"`
	Files []siteImportScanFile `json:"files"`
}

// siteImportScanResult 是 site.import.scan 的结果。
type siteImportScanResult struct {
	Scanned    int              `json:"scanned"`
	Sites      []siteImportSite `json:"sites"`
	Skipped    []siteImportSkip `json:"skipped"`
	ProbePaths []string         `json:"probe_paths"`
}

// siteImportFinalizeParams 是 site.import.finalize 的入参（回传宿主可读性）。
type siteImportFinalizeParams struct {
	Sites    []siteImportSite `json:"sites"`
	Skipped  []siteImportSkip `json:"skipped"`
	Readable []string         `json:"readable"`
}

// siteImportFinalizeResult 是 site.import.finalize 的结果。
type siteImportFinalizeResult struct {
	Sites   []siteImportSite `json:"sites"`
	Skipped []siteImportSkip `json:"skipped"`
	Note    string           `json:"note"`
}

// registerSiteImportRoutes 注册站点迁移的只读路由。
func (s *Server) registerSiteImportRoutes() {
	s.mux.HandleFunc("GET "+siteImportScanPath, s.handleSiteImportScan)
	s.mux.HandleFunc(siteImportScanPath+"/", s.handleNotFound)
}

// invokeSitePlugin 经 Backend.Invoke 走受控通道调用 site 插件方法。
func (s *Server) invokeSitePlugin(ctx context.Context, method string, params any, reqID string) (json.RawMessage, error) {
	if s.opts.Backend == nil {
		return nil, fmt.Errorf("插件后端未装配")
	}
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, fmt.Errorf("参数编码失败：%w", err)
	}
	return s.opts.Backend.Invoke(ctx, siteImportPluginID, method, json.RawMessage(raw), reqID)
}

// handleSiteImportScan 只读扫描源面板的站点配置。
func (s *Server) handleSiteImportScan(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeTargetAction(w, r) {
		return
	}
	root := strings.TrimSpace(r.URL.Query().Get("root"))
	panel := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("panel")))
	if len(root) > 512 {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"目录路径过长，请填到站点配置所在的目录", "例：/www/server/panel/vhost/nginx")
		return
	}
	if panel != "" && panel != "auto" && panel != "bt" && panel != "1panel" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"不支持的面板类型", "目前支持宝塔面板与 1Panel；其它面板请用「自定义目录」直接指向站点配置目录")
		return
	}
	if s.opts.Backend == nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL,
			"插件后端未装配，无法解析站点配置", "")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), siteImportScanTimeout)
	defer cancel()

	body, err := s.scanSiteImport(ctx, root, panel, requestIDFrom(r.Context()))
	if err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, err.Error(),
			"请确认目录存在且当前账号可读；图省事可以先留空让 Kore 自动检测")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, body)
}

// scanSiteImport 是扫描主流程：定位目录 → 读文件 → 交插件解析 → 合并 DTO。
func (s *Server) scanSiteImport(ctx context.Context, root, panel, reqID string) (siteImportScanBody, error) {
	body := siteImportScanBody{
		Sites: []siteImportSite{}, Skipped: []siteImportSkip{}, Warnings: []string{},
		Detected: detectSiteImportSources(root),
	}
	if root != "" {
		info, err := os.Stat(root)
		if err != nil {
			return body, fmt.Errorf("目录 %s 不存在或不可访问", root)
		}
		if !info.IsDir() {
			return body, fmt.Errorf("%s 不是目录", root)
		}
	}

	def, confDir := pickSiteImportTarget(root, panel)
	switch {
	case confDir == "" && root == "":
		body.Panel = "none"
		body.PanelLabel = "未检测到"
		body.Note = "本机没有发现宝塔面板或 1Panel 的站点配置目录。若面板装在自定义位置，" +
			"请在「自定义目录」里填它的站点配置目录（宝塔一般是 vhost/nginx，1Panel 一般是 " +
			"apps/openresty/openresty/conf/conf.d）。"
		return body, nil
	case confDir == "":
		// 用户直接指向了某个目录：就地扫它（支持任意布局与样例目录）
		confDir = root
		def = siteImportPanelDef{ID: "generic", Label: "自定义目录"}
	}
	body.Panel = def.ID
	body.PanelLabel = def.Label
	body.ConfDir = confDir
	if root != "" {
		body.SourceRoot = root
	} else {
		body.SourceRoot = def.Root
	}

	files, note := findSiteImportConfFiles(ctx, confDir)
	if note != "" {
		body.Warnings = append(body.Warnings, note)
		body.Partial = true
	}
	if len(files) == 0 {
		body.Note = "该目录下没有找到 .conf 站点配置。请确认目录是否选对，再从「自定义目录」扫一次。"
		return body, nil
	}

	// 特权只读：读原文并交给插件解析；读不到/超大/超量都在内核侧给出可读原因。
	payload := make([]siteImportScanFile, 0, len(files))
	payloadBytes := 0
	readSkips := make([]siteImportSkip, 0)
	for _, f := range files {
		if ctx.Err() != nil {
			body.Partial = true
			body.Warnings = append(body.Warnings, "扫描超时，已返回解析完成的部分；可缩小到具体站点目录后再扫一次")
			break
		}
		info, err := os.Stat(f.Path)
		if err != nil {
			readSkips = append(readSkips, siteImportSkip{
				Path: f.Path, Reason: "文件读不到：" + err.Error(),
				Hint: "请确认当前账号有读取权限；也可把该文件复制到其它目录后再扫",
			})
			continue
		}
		if info.Size() > siteImportMaxFileBytes {
			readSkips = append(readSkips, siteImportSkip{
				Path:   f.Path,
				Reason: fmt.Sprintf("文件超过 %d KiB，本页只解析正常大小的站点配置", siteImportMaxFileBytes/1024),
				Hint:   "请手工对照该文件在「网站」页创建站点",
			})
			continue
		}
		raw, err := os.ReadFile(f.Path)
		if err != nil {
			readSkips = append(readSkips, siteImportSkip{
				Path: f.Path, Reason: "文件读不到：" + err.Error(), Hint: "请确认当前账号有读取权限",
			})
			continue
		}
		if payloadBytes+len(raw) > siteImportMaxPayloadBytes {
			body.Partial = true
			body.Warnings = append(body.Warnings,
				"本次要解析的配置总量超过上限，剩余文件未解析；请缩小到具体站点目录后再扫一次")
			break
		}
		payloadBytes += len(raw)
		payload = append(payload, siteImportScanFile{Path: f.Path, Content: string(raw)})
	}

	scan, err := s.callSiteImportScan(ctx, def.ID, payload, reqID)
	if err != nil {
		return body, fmt.Errorf("站点解析失败：%w", err)
	}
	readable := probeReadablePaths(scan.ProbePaths)
	final, err := s.callSiteImportFinalize(ctx, scan, readSkips, readable, reqID)
	if err != nil {
		return body, fmt.Errorf("站点解析失败：%w", err)
	}

	body.Scanned = scan.Scanned
	body.Sites = final.Sites
	body.Skipped = append(body.Skipped, final.Skipped...)
	body.Skipped = append(body.Skipped, readSkips...)
	sort.Slice(body.Skipped, func(i, j int) bool { return body.Skipped[i].Path < body.Skipped[j].Path })
	if final.Note != "" {
		body.Note = final.Note
	}
	return body, nil
}

// callSiteImportScan 调 site.import.scan；payload 为空时不发起调用。
func (s *Server) callSiteImportScan(ctx context.Context, panel string, payload []siteImportScanFile, reqID string) (siteImportScanResult, error) {
	out := siteImportScanResult{Sites: []siteImportSite{}, Skipped: []siteImportSkip{}}
	if len(payload) == 0 {
		return out, nil
	}
	raw, err := s.invokeSitePlugin(ctx, siteImportPluginID+".import.scan",
		siteImportScanParams{Panel: panel, Files: payload}, reqID)
	if err != nil {
		return out, err
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &out); err != nil {
			return out, fmt.Errorf("解析 site.import.scan 结果失败：%w", err)
		}
	}
	return out, nil
}

// callSiteImportFinalize 回传宿主可读性，由插件补证书结论与提示。
func (s *Server) callSiteImportFinalize(ctx context.Context, scan siteImportScanResult,
	readSkips []siteImportSkip, readable []string, reqID string) (siteImportFinalizeResult, error) {
	out := siteImportFinalizeResult{Sites: scan.Sites, Skipped: scan.Skipped}
	skipped := append(append([]siteImportSkip{}, scan.Skipped...), readSkips...)
	raw, err := s.invokeSitePlugin(ctx, siteImportPluginID+".import.finalize",
		siteImportFinalizeParams{Sites: scan.Sites, Skipped: skipped, Readable: readable}, reqID)
	if err != nil {
		return out, err
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &out); err != nil {
			return out, fmt.Errorf("解析 site.import.finalize 结果失败：%w", err)
		}
	}
	return out, nil
}

// probeReadablePaths 只读探测宿主上哪些路径可打开（证书 / 私钥）。
func probeReadablePaths(paths []string) []string {
	out := make([]string, 0, len(paths))
	for _, path := range paths {
		if path == "" {
			continue
		}
		f, err := os.Open(filepath.Clean(path))
		if err != nil {
			slog.Debug("站点迁移：路径不可读", "path", path, "err", err)
			continue
		}
		_ = f.Close()
		out = append(out, path)
	}
	return out
}

// pickSiteImportTarget 选面板与配置目录：显式 root 优先，其次自动检测标准位置。
func pickSiteImportTarget(root, panel string) (siteImportPanelDef, string) {
	bases := make([]struct {
		def  siteImportPanelDef
		root string
	}, 0, len(siteImportPanels))
	for _, def := range siteImportPanels {
		base := root
		if base == "" {
			base = def.Root
		}
		if panel != "" && panel != "auto" && panel != def.ID {
			continue
		}
		bases = append(bases, struct {
			def  siteImportPanelDef
			root string
		}{def: def, root: base})
	}
	for _, b := range bases {
		if dir := resolvePanelConfDir(b.root, b.def); dir != "" {
			return b.def, dir
		}
	}
	return siteImportPanelDef{}, ""
}
