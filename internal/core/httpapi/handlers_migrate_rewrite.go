package httpapi

// 伪静态迁移端点（迁移导入的「伪静态」页签）：
//
//	GET  /api/v1/migrate/rewrite/preview?root=&panel=
//	     只读解析源面板的 rewrite 目录，逐站点给出规则文本、白名单校验结果、
//	     目标站点是否存在、目标是否已有规则（需要覆盖确认）。
//	POST /api/v1/migrate/rewrite/apply
//	     {root,panel,domains[],overwrite}：服务端重新解析源规则（客户端不携带规则正文），
//	     逐站点调用 site.rewrite.set，再 site.rewrite.get 回读比对；失败/不一致回滚原规则。
//
// 契约要点：
//   - 两个端点都要求 system:admin（预览会读目标站点现有伪静态，应用会写 vhost）。
//   - 客户端只表达「迁移哪些域名」：规则正文由服务端重新从源目录只读解析，
//     防「改请求体就往 vhost 里塞任意规则」的 confused-deputy 风险。
//   - 预检失败（危险指令 / 目标站点不存在 / 未确认覆盖）返回 4xx 且**没有任何写入**；
//     写入开始后的单站点失败只影响该站点，逐条给原因；回读不一致必须回滚并如实报告。
//   - 挂点与 siteimport 同策略：server.go 的 New() 里加一行 s.registerMigrateRewrite()，
//     不改 handlers.go 的 routes()（并行写域）。
//   - 源面板只读；本层不碰 nginx（nginx -t / reload 都在 site 插件内）。

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

const (
	migrateRewritePreviewPath = "/api/v1/migrate/rewrite/preview"
	migrateRewriteApplyPath   = "/api/v1/migrate/rewrite/apply"
	// migrateRewritePreviewTimeout 覆盖「扫描源目录 + 逐站点读目标现有规则」。
	migrateRewritePreviewTimeout = 30 * time.Second
	// migrateRewriteApplyTimeout 覆盖逐站点 set / get / 回滚（每次 set 含 nginx -t + reload）。
	migrateRewriteApplyTimeout = 120 * time.Second
	// migrateRewriteMaxBody 是 apply 请求体上限（只有 root/panel/domains/overwrite）。
	migrateRewriteMaxBody = 256 << 10
	// migrateRewriteMaxDomains 是单次 apply 选中的站点条数上限。
	migrateRewriteMaxDomains = 200
	// migrateRewritePluginID 是伪静态能力的提供方（站点插件）。
	migrateRewritePluginID = "site"
)

// migrateRewriteApplyMu 让同一进程内的迁移写入串行：双击「开始迁移」不会并发写 vhost。
var migrateRewriteApplyMu sync.Mutex

// ── site 插件方法契约（只取本页需要的字段，G-24 显式字段）───────────────

// migrateRewriteTargetSite 是 site.list 的一条站点。
type migrateRewriteTargetSite struct {
	Domain    string `json:"domain"`
	VHostPath string `json:"vhost_path"`
	Enabled   bool   `json:"enabled"`
	Disabled  bool   `json:"disabled"`
	Exists    bool   `json:"exists"`
}

// migrateRewriteSiteList 是 site.list 的结果。
type migrateRewriteSiteList struct {
	Sites []migrateRewriteTargetSite `json:"sites"`
	Count int                        `json:"count"`
}

// migrateRewriteTargetState 是 site.rewrite.get 的结果（只取回显与比对需要的字段）。
type migrateRewriteTargetState struct {
	Domain    string `json:"domain"`
	VHostPath string `json:"vhost_path"`
	Text      string `json:"text"`
	Lines     int    `json:"lines"`
	Bytes     int    `json:"bytes"`
	Present   bool   `json:"present"`
}

// migrateRewriteSetParams 是 site.rewrite.set 的入参。
type migrateRewriteSetParams struct {
	Domain string `json:"domain"`
	Text   string `json:"text"`
}

// migrateRewriteDomainParams 是 site.rewrite.get / remove 的入参。
type migrateRewriteDomainParams struct {
	Domain string `json:"domain"`
}

// migrateRewriteSetResult 是 site.rewrite.set 的结果（只取展示字段）。
type migrateRewriteSetResult struct {
	Domain       string `json:"domain"`
	VHostPath    string `json:"vhost_path"`
	Changed      bool   `json:"changed"`
	Applied      bool   `json:"applied"`
	TestPassed   bool   `json:"test_passed"`
	Reloaded     bool   `json:"reloaded"`
	Lines        int    `json:"lines"`
	ProxyCleared bool   `json:"proxy_cleared"`
}

// registerMigrateRewrite 注册伪静态迁移的两条路由；由 server.go 的 New() 调用。
func (s *Server) registerMigrateRewrite() {
	s.mux.HandleFunc("GET "+migrateRewritePreviewPath, s.handleMigrateRewritePreview)
	s.mux.HandleFunc("POST "+migrateRewriteApplyPath, s.handleMigrateRewriteApply)
	s.mux.HandleFunc(migrateRewritePreviewPath+"/", s.handleNotFound)
	s.mux.HandleFunc(migrateRewriteApplyPath+"/", s.handleNotFound)
}

// rewriteInvoke 经 Backend.Invoke 走受控通道调用 site 插件方法。
func (s *Server) rewriteInvoke(ctx context.Context, method string, params any, reqID string) (json.RawMessage, error) {
	if s.opts.Backend == nil {
		return nil, fmt.Errorf("插件后端未装配")
	}
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, fmt.Errorf("参数编码失败：%w", err)
	}
	return s.opts.Backend.Invoke(ctx, migrateRewritePluginID, method, json.RawMessage(raw), reqID)
}

// rewriteSiteIndex 读目标端站点清单（按域名索引）。
func (s *Server) rewriteSiteIndex(ctx context.Context, reqID string) (map[string]migrateRewriteTargetSite, error) {
	raw, err := s.rewriteInvoke(ctx, migrateRewritePluginID+".list", struct{}{}, reqID)
	if err != nil {
		return nil, err
	}
	var list migrateRewriteSiteList
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &list); err != nil {
			return nil, fmt.Errorf("site.list 结果解析失败：%w", err)
		}
	}
	index := make(map[string]migrateRewriteTargetSite, len(list.Sites))
	for _, site := range list.Sites {
		index[site.Domain] = site
	}
	return index, nil
}

// getRewriteTarget 读目标站点当前的伪静态文本。
func (s *Server) getRewriteTarget(ctx context.Context, domain, reqID string) (migrateRewriteTargetState, error) {
	var state migrateRewriteTargetState
	raw, err := s.rewriteInvoke(ctx, migrateRewritePluginID+".rewrite.get",
		migrateRewriteDomainParams{Domain: domain}, reqID)
	if err != nil {
		return state, err
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &state); err != nil {
			return state, fmt.Errorf("site.rewrite.get 结果解析失败：%w", err)
		}
	}
	return state, nil
}

// setRewriteTarget 写目标站点的伪静态文本。
func (s *Server) setRewriteTarget(ctx context.Context, domain, text, reqID string) (migrateRewriteSetResult, error) {
	var result migrateRewriteSetResult
	raw, err := s.rewriteInvoke(ctx, migrateRewritePluginID+".rewrite.set",
		migrateRewriteSetParams{Domain: domain, Text: text}, reqID)
	if err != nil {
		return result, err
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &result); err != nil {
			return result, fmt.Errorf("site.rewrite.set 结果解析失败：%w", err)
		}
	}
	return result, nil
}

// removeRewriteTarget 清空目标站点的伪静态文本（回滚「原来没有规则」的站点用）。
func (s *Server) removeRewriteTarget(ctx context.Context, domain, reqID string) error {
	_, err := s.rewriteInvoke(ctx, migrateRewritePluginID+".rewrite.remove",
		migrateRewriteDomainParams{Domain: domain}, reqID)
	return err
}

// rewritePluginHint 给「site 插件不可用」一句可操作提示。
func rewritePluginHint() string {
	return "请先在「软件商店 → 插件管理」启用 site 插件；本页只做只读解析，插件不可用时不会改动任何站点"
}

// rewriteErrorText 取插件错误的可读文案（复用数据库迁移的同一实现）。
func rewriteErrorText(err error) string {
	var perr *pluginapi.Error
	if errors.As(err, &perr) && strings.TrimSpace(perr.Message) != "" {
		return perr.Message
	}
	return err.Error()
}

// validateRewritePanelParam 校验 root / panel 查询参数（只做形状，不碰文件系统）。
func validateRewritePanelParam(w http.ResponseWriter, root, panel string) bool {
	if len(root) > 512 {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"目录路径过长，请填到伪静态目录",
			"例：宝塔 /www/server/panel/vhost/rewrite；1Panel /opt/1panel/apps/openresty/openresty/conf/rewrite")
		return false
	}
	switch panel {
	case "", "auto", "bt", "1panel":
		return true
	default:
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"不支持的面板类型", "目前支持宝塔面板与 1Panel；其它面板请把 rewrite 目录直接填进来")
		return false
	}
}

// ── 预览 ──────────────────────────────────────────────────────────────────

// handleMigrateRewritePreview 只读解析源面板伪静态并标注目标端状态。
func (s *Server) handleMigrateRewritePreview(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeMigrate(w, r, "rewrite-preview") {
		return
	}
	root := strings.TrimSpace(r.URL.Query().Get("root"))
	panel := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("panel")))
	if !validateRewritePanelParam(w, root, panel) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), migrateRewritePreviewTimeout)
	defer cancel()

	body, err := s.scanRewriteImport(ctx, root, panel, requestIDFrom(r.Context()))
	if err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, err.Error(),
			"请确认目录存在且当前账号可读；图省事可以先留空让 Kore 自动检测")
		return
	}
	s.enrichRewriteImportPreview(ctx, &body, requestIDFrom(r.Context()))
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, body)
}

// enrichRewriteImportPreview 给扫描结果补目标端状态：站点是否存在、现有规则、是否需覆盖确认。
func (s *Server) enrichRewriteImportPreview(ctx context.Context, body *rewriteImportPreviewBody, reqID string) {
	if body.Panel == "none" || len(body.Sites) == 0 {
		return
	}
	if s.opts.Backend == nil {
		body.PluginNote = "插件后端未装配，无法读取目标站点状态；预览仍可查看源规则"
		markRewriteSitesStatus(body, "plugin_unavailable")
		return
	}
	index, err := s.rewriteSiteIndex(ctx, reqID)
	if err != nil {
		body.PluginReady = false
		body.PluginNote = "读不到目标站点列表（" + rewriteErrorText(err) + "）。" + rewritePluginHint()
		markRewriteSitesStatus(body, "plugin_unavailable")
		return
	}
	body.PluginReady = true
	for i := range body.Sites {
		site := &body.Sites[i]
		if !site.Valid || strings.TrimSpace(site.Text) == "" {
			continue
		}
		target, ok := index[site.Domain]
		if !ok {
			site.Status = "site_missing"
			site.Importable = false
			site.Notes = append(site.Notes,
				"目标端没有域名 "+site.Domain+" 的站点；请先在「网站 → 站点迁移」建好站点，再回来迁移伪静态。")
			continue
		}
		site.TargetExists = true
		site.TargetVHost = target.VHostPath
		site.TargetDisabled = target.Disabled
		if target.Disabled {
			site.Status = "target_disabled"
			site.Importable = false
			site.Notes = append(site.Notes, "目标站点已停用；请先在「网站」页启用，再迁移伪静态。")
			continue
		}
		state, getErr := s.getRewriteTarget(ctx, site.Domain, reqID)
		if getErr != nil {
			site.Status = "target_error"
			site.Importable = false
			site.Notes = append(site.Notes, "读取目标现有规则失败："+rewriteErrorText(getErr))
			continue
		}
		site.TargetText = state.Text
		site.TargetLines = state.Lines
		if state.VHostPath != "" {
			site.TargetVHost = state.VHostPath
		}
		current := normalizeRewriteText(state.Text)
		source := normalizeRewriteText(site.Text)
		switch {
		case current == "":
			site.Status = "can"
			site.Importable = true
		case current == source:
			site.Status = "up_to_date"
			site.Importable = false
			site.Notes = append(site.Notes, "目标站点已有逐字节相同的规则，无需再写。")
		default:
			site.Status = "overwrite"
			site.Importable = true
			site.Overwrite = true
			site.Notes = append(site.Notes,
				fmt.Sprintf("目标站点已有 %d 行规则，迁移会整体覆盖；请在页面上勾选确认后再开始。", state.Lines))
		}
	}
	recountRewritePreview(body)
}

// markRewriteSitesStatus 在插件不可用时统一标注可迁移站点（保留危险/空规则的原状态）。
func markRewriteSitesStatus(body *rewriteImportPreviewBody, status string) {
	for i := range body.Sites {
		if body.Sites[i].Valid && strings.TrimSpace(body.Sites[i].Text) != "" {
			body.Sites[i].Status = status
			body.Sites[i].Importable = false
		}
	}
	recountRewritePreview(body)
}

// ── 应用 ──────────────────────────────────────────────────────────────────

// migrateRewriteApplyRequest 是 apply 的请求体：只表达「迁移哪些域名」，不携带规则正文。
type migrateRewriteApplyRequest struct {
	Root      string   `json:"root,omitempty"`
	Panel     string   `json:"panel,omitempty"`
	Domains   []string `json:"domains"`
	Overwrite bool     `json:"overwrite,omitempty"`
}

// migrateRewriteApplyItem 是单站点的迁移结果。
type migrateRewriteApplyItem struct {
	Domain     string `json:"domain"`
	Action     string `json:"action"` // applied / overwritten / up_to_date / rolled_back / failed
	Lines      int    `json:"lines"`
	Verified   bool   `json:"verified"`
	VHostPath  string `json:"vhost_path,omitempty"`
	RolledBack bool   `json:"rolled_back"`
	Reason     string `json:"reason,omitempty"`
	Hint       string `json:"hint,omitempty"`
	Note       string `json:"note,omitempty"`
}

// migrateRewriteApplyResult 是 apply 的整体结果。
type migrateRewriteApplyResult struct {
	Applied     bool                      `json:"applied"`
	Message     string                    `json:"message"`
	Total       int                       `json:"total"`
	Succeeded   int                       `json:"succeeded"`
	Overwritten int                       `json:"overwritten"`
	UpToDate    int                       `json:"up_to_date"`
	RolledBack  int                       `json:"rolled_back"`
	Failed      int                       `json:"failed"`
	Items       []migrateRewriteApplyItem `json:"items"`
	Warnings    []string                  `json:"warnings"`
}

// migrateRewritePlan 是通过预检、准备写入的站点。
type migrateRewritePlan struct {
	site        rewriteImportSite
	currentText string
}

// handleMigrateRewriteApply 逐站点写入伪静态，回读比对，失败回滚原规则。
func (s *Server) handleMigrateRewriteApply(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeMigrate(w, r, "rewrite-apply") {
		return
	}
	var req migrateRewriteApplyRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, migrateRewriteMaxBody))
	if err := dec.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"请求体不是合法的 JSON", "请从「伪静态迁移」页签发起；本端点只接受要迁移的域名列表")
		return
	}
	req.Root = strings.TrimSpace(req.Root)
	req.Panel = strings.ToLower(strings.TrimSpace(req.Panel))
	if !validateRewritePanelParam(w, req.Root, req.Panel) {
		return
	}
	domains, dupErr := dedupeRewriteDomains(req.Domains)
	if dupErr != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, dupErr.Error(), "请只提交预览里勾选的站点域名")
		return
	}
	if s.opts.Backend == nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "插件后端未装配，无法迁移伪静态", "")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), migrateRewriteApplyTimeout)
	defer cancel()
	reqID := requestIDFrom(r.Context())

	migrateRewriteApplyMu.Lock()
	defer migrateRewriteApplyMu.Unlock()

	scan, err := s.scanRewriteImport(ctx, req.Root, req.Panel, reqID)
	if err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, "伪静态迁移未开始："+err.Error(),
			"请先修正源目录，再刷新预览重新勾选")
		return
	}
	if scan.Panel == "none" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"没有找到源面板的伪静态目录："+scan.Note, rewritePluginHint())
		return
	}
	byDomain := make(map[string]rewriteImportSite, len(scan.Sites))
	for _, site := range scan.Sites {
		byDomain[site.Domain] = site
	}

	// 第一道门：目标站点清单必须读得到，否则无法判断「站点不存在 / 已停用」。
	index, listErr := s.rewriteSiteIndex(ctx, reqID)
	if listErr != nil {
		writeError(w, http.StatusConflict, pluginapi.E_CONFLICT,
			"读不到目标站点列表（"+rewriteErrorText(listErr)+"），本次没有做任何改动", rewritePluginHint())
		return
	}

	// 第二道门：全量预检（源规则 / 站点存在 / 现有规则），全部通过才动第一笔。
	result := migrateRewriteApplyResult{
		Items: []migrateRewriteApplyItem{}, Warnings: append([]string{}, scan.Warnings...),
	}
	var (
		plans      []migrateRewritePlan
		upToDate   []migrateRewriteApplyItem
		needsCover []string
		preflight  []string
	)
	for _, domain := range domains {
		site, ok := byDomain[domain]
		if !ok {
			preflight = append(preflight, domain+"：不在本次源目录扫描结果里（源文件可能已变化）")
			continue
		}
		if strings.TrimSpace(site.Text) == "" {
			preflight = append(preflight, domain+"：源侧伪静态文件是空的")
			continue
		}
		if !site.Valid {
			reason := "规则未通过白名单校验"
			if len(site.Issues) > 0 {
				reason = site.Issues[0].Reason
			}
			preflight = append(preflight, domain+"："+reason)
			continue
		}
		target, exists := index[domain]
		if !exists {
			preflight = append(preflight, domain+"：目标端没有这个站点（请先迁移站点）")
			continue
		}
		if target.Disabled {
			preflight = append(preflight, domain+"：目标站点已停用（请先在「网站」页启用）")
			continue
		}
		state, getErr := s.getRewriteTarget(ctx, domain, reqID)
		if getErr != nil {
			preflight = append(preflight, domain+"：读取目标现有规则失败（"+rewriteErrorText(getErr)+"）")
			continue
		}
		current := normalizeRewriteText(state.Text)
		source := normalizeRewriteText(site.Text)
		if current == source {
			upToDate = append(upToDate, migrateRewriteApplyItem{
				Domain: domain, Action: "up_to_date", Lines: countRewriteLines(site.Text), Verified: true,
				VHostPath: state.VHostPath, Note: "目标站点已有相同规则，本次跳过（不重复写）",
			})
			continue
		}
		if current != "" && !req.Overwrite {
			needsCover = append(needsCover, domain)
			continue
		}
		plans = append(plans, migrateRewritePlan{site: site, currentText: state.Text})
	}

	if len(preflight) > 0 {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"伪静态迁移未开始：有站点没通过预检", strings.Join(preflight, "；")+
				"。本次没有写入任何站点，请修正后刷新预览重试")
		return
	}
	if len(needsCover) > 0 {
		writeError(w, http.StatusConflict, pluginapi.E_CONFLICT,
			"目标站点已有伪静态规则，需要确认覆盖后才能迁移",
			"以下站点已有规则："+strings.Join(needsCover, "、")+
				"；请在页面上勾选「确认覆盖」后重试。本次没有写入任何站点")
		return
	}

	// 第三道门：逐站点写 → 回读 → 不一致回滚。
	for _, item := range upToDate {
		result.Items = append(result.Items, item)
	}
	for _, plan := range plans {
		if err := ctx.Err(); err != nil {
			result.Items = append(result.Items, migrateRewriteApplyItem{
				Domain: plan.site.Domain, Action: "failed",
				Reason: "迁移超时，未写入：" + err.Error(),
				Hint:   "请缩小勾选范围后重试；本次未改动的站点不受影响",
			})
			continue
		}
		item := s.applyOneRewritePlan(ctx, plan, reqID)
		result.Items = append(result.Items, item)
	}
	for _, item := range result.Items {
		switch item.Action {
		case "applied":
			result.Succeeded++
		case "overwritten":
			result.Succeeded++
			result.Overwritten++
		case "up_to_date":
			result.UpToDate++
		case "rolled_back":
			result.RolledBack++
		default:
			result.Failed++
		}
	}
	result.Total = len(result.Items)
	result.Applied = result.Failed == 0 && result.RolledBack == 0
	switch {
	case result.Total == 0:
		result.Message = "没有选中任何站点"
	case !result.Applied:
		result.Message = fmt.Sprintf("迁移完成但有异常：成功 %d、跳过 %d、回滚 %d、失败 %d；逐条原因见下方说明",
			result.Succeeded, result.UpToDate, result.RolledBack, result.Failed)
	default:
		result.Message = fmt.Sprintf("迁移完成：写入 %d 个站点（其中覆盖 %d 个）、跳过 %d 个；已逐站点回读校验",
			result.Succeeded, result.Overwritten, result.UpToDate)
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, result)
}

// applyOneRewritePlan 写单个站点并回读；不一致时回滚到原规则。
func (s *Server) applyOneRewritePlan(ctx context.Context, plan migrateRewritePlan, reqID string) migrateRewriteApplyItem {
	item := migrateRewriteApplyItem{
		Domain: plan.site.Domain, Lines: countRewriteLines(plan.site.Text),
	}
	setResult, setErr := s.setRewriteTarget(ctx, plan.site.Domain, plan.site.Text, reqID)
	if setErr != nil {
		item.Action = "failed"
		item.Reason = "写入伪静态失败：" + rewriteErrorText(setErr)
		item.Hint = "站点插件已把 vhost 回滚到改动前；请到「网站 → 站点详情」检查现有规则是否符合白名单"
		return item
	}
	item.VHostPath = setResult.VHostPath
	if setResult.Applied {
		item.Note = "已执行 nginx -t、nginx -T 校验与 reload"
	} else {
		item.Note = "配置已保存，但本机没有可用 nginx，尚未生效；安装并启动 nginx 后重新保存即可"
	}
	if setResult.ProxyCleared {
		item.Note += "；自定义规则含 location /，原反向代理配置已被清除"
	}

	state, getErr := s.getRewriteTarget(ctx, plan.site.Domain, reqID)
	if getErr == nil && normalizeRewriteText(state.Text) == normalizeRewriteText(plan.site.Text) {
		item.Verified = true
		// 「覆盖」只取决于迁移前目标是否已有规则；overwrite 只是用户确认，不改变动作语义。
		if normalizeRewriteText(plan.currentText) != "" {
			item.Action = "overwritten"
		} else {
			item.Action = "applied"
		}
		return item
	}

	// 回读失败或不一致：必须回滚到原规则，并如实报告回滚结果（不能把「没校验成功」当成功）。
	reason := "回读校验未通过"
	if getErr != nil {
		reason += "：读取失败（" + rewriteErrorText(getErr) + "）"
	} else {
		reason += "：目标文本与写入内容不一致"
	}
	rolled, rollbackNote := s.rollbackRewriteTarget(ctx, plan.site.Domain, plan.currentText, reqID)
	item.Action = "rolled_back"
	item.Verified = false
	item.RolledBack = rolled
	item.Reason = reason
	if rolled {
		item.Note = "已回滚到迁移前的规则（" + rollbackNote + "）"
		item.Hint = "请把该站点的规则改写成白名单指令后再试，或到「网站 → 站点详情」手工编辑"
	} else {
		item.Action = "failed"
		item.Reason = reason + "；回滚也失败了：" + rollbackNote
		item.Hint = "请立即到「网站 → 站点详情」检查并手工恢复伪静态规则；本次未回滚成功是有风险的"
	}
	return item
}

// rollbackRewriteTarget 把目标站点恢复到迁移前的规则：原来为空就用 remove，否则 set 原文，
// 写后再 get 回读确认。返回 (是否回滚成功, 可读说明)。
func (s *Server) rollbackRewriteTarget(ctx context.Context, domain, original, reqID string) (bool, string) {
	originalNorm := normalizeRewriteText(original)
	if originalNorm == "" {
		if err := s.removeRewriteTarget(ctx, domain, reqID); err != nil {
			return false, "清空规则失败（" + rewriteErrorText(err) + "）"
		}
	} else {
		if _, err := s.setRewriteTarget(ctx, domain, original, reqID); err != nil {
			return false, "恢复原规则失败（" + rewriteErrorText(err) + "）"
		}
	}
	state, err := s.getRewriteTarget(ctx, domain, reqID)
	if err != nil {
		return false, "回滚后回读失败（" + rewriteErrorText(err) + "）"
	}
	if normalizeRewriteText(state.Text) != originalNorm {
		return false, "回滚后回读文本仍与迁移前不一致"
	}
	if originalNorm == "" {
		return true, "目标已恢复为无自定义规则"
	}
	return true, "目标已恢复为迁移前的 " + fmt.Sprintf("%d", countRewriteLines(original)) + " 行规则"
}

// dedupeRewriteDomains 去重并校验条数上限与域名形状。
func dedupeRewriteDomains(domains []string) ([]string, error) {
	seen := make(map[string]bool, len(domains))
	out := make([]string, 0, len(domains))
	for _, raw := range domains {
		domain := strings.ToLower(strings.TrimSpace(raw))
		if domain == "" {
			continue
		}
		if !siteRewriteDomainPattern.MatchString(domain) {
			return nil, fmt.Errorf("域名 %q 形状不合法（只允许小写字母数字、连字符与点）", domain)
		}
		if seen[domain] {
			continue
		}
		seen[domain] = true
		out = append(out, domain)
	}
	if len(out) == 0 {
		return nil, errors.New("domains 必填：请先在预览里勾选要迁移的站点")
	}
	if len(out) > migrateRewriteMaxDomains {
		return nil, fmt.Errorf("一次最多迁移 %d 个站点；请分批勾选", migrateRewriteMaxDomains)
	}
	return out, nil
}
