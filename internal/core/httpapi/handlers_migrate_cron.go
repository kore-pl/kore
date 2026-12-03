// Package httpapi · 计划任务迁移端点（迁移导入的「任务面」）。
//
// 两个端点：
//
//	GET  /api/v1/migrate/cron/preview?root=&panel=   只读解析宝塔 / 1Panel 的任务库，
//	                                                 并标注本机 crontab 里已有的同命令任务
//	POST /api/v1/migrate/cron/apply                  {root,panel,ids[]}：逐条走 cron.add，
//	                                                 再做一次 cron.list 回读校验
//
// 【为什么 apply 只收 id + 扫描参数，不收 schedule/command】
// 客户端只表达「我要迁移哪几条」，命令与周期一律由服务端重新从源库只读解析得到——
// 这是防「改一改请求体就往 crontab 里塞任意命令」的受控通道（confused-deputy 红线）。
//
// 【幂等口径】以**命令**为幂等键：本机 crontab 里已存在完全相同的命令 → 跳过并说明
// 在哪一条。同名不同命令、同命令不同名都不会重复写入（同命令重复执行是真事故）。
//
// 【失败口径】先读 crontab 再动第一笔：读不到就整批不改（fail closed），
// 单条失败只影响该条（其余继续），每条都有可读原因与「怎么办」。
//
// 【写边界】不写 handlers.go 的 routes()（并行写域）：挂点由 server.go New() 调用
// registerMigrateCron() 完成，与 registerSiteImportRoutes 同策略。
package httpapi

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
	migrateCronPreviewPath = "/api/v1/migrate/cron/preview"
	migrateCronApplyPath   = "/api/v1/migrate/cron/apply"
	// migrateCronTimeout 是单次预览/应用的处理硬上限（扫描 + 逐条写 crontab + 回读）。
	migrateCronTimeout = 30 * time.Second
	// migrateCronMaxBody 是 apply 请求体上限（只有 root/panel/ids，256 KiB 足够）。
	migrateCronMaxBody = 256 << 10
	// migrateCronPluginID 是计划任务插件的 id（任务定义与执行都归它）。
	migrateCronPluginID = "cron"
	// migrateCronMaxIDs 是单次 apply 选中的任务条数上限。
	migrateCronMaxIDs = 200
)

// migrateCronApplyMu 让同一进程内的迁移应用串行：双击「开始导入」不会并发写 crontab
// 造成同一命令写两遍（写入本身由 cron 插件加锁，这里只做事前幂等判定）。
var migrateCronApplyMu sync.Mutex

// registerMigrateCron 注册计划任务迁移的两条路由。
func (s *Server) registerMigrateCron() {
	s.mux.HandleFunc("GET "+migrateCronPreviewPath, s.handleMigrateCronPreview)
	s.mux.HandleFunc("POST "+migrateCronApplyPath, s.handleMigrateCronApply)
	s.mux.HandleFunc(migrateCronPreviewPath+"/", s.handleNotFound)
}

// ── 与 cron 插件的方法级契约（只取本页需要的字段，G-24 显式字段）────────────

// cronEntryView 是 cron.list 的一条任务（只取匹配与展示需要的字段）。
type cronEntryView struct {
	Index    int    `json:"index"`
	Schedule string `json:"schedule"`
	Command  string `json:"command"`
	Comment  string `json:"comment"`
	TaskName string `json:"task_name"`
	Enabled  bool   `json:"enabled"`
}

// cronListView 是 cron.list 的响应（Entries 为任务数组）。
type cronListView struct {
	Entries []cronEntryView `json:"entries"`
	Count   int             `json:"count"`
	Warning string          `json:"warning"`
}

// cronAddView 是 cron.add 的响应（只取回读需要的部分）。
type cronAddView struct {
	Type       string         `json:"type"`
	Entry      *cronEntryView `json:"entry"`
	BackupPath string         `json:"backup_path"`
	Note       string         `json:"note"`
}

// cronAddParams 是发给 cron.add 的入参（与 cron 插件的 AddParams 同形）。
type cronAddParams struct {
	Type     string `json:"type"`
	Schedule string `json:"schedule"`
	Command  string `json:"command"`
	Comment  string `json:"comment,omitempty"`
}

// cronToggleParams 是发给 cron.disable 的入参（index = list 的 0 起下标）。
type cronToggleParams struct {
	Index int `json:"index"`
}

// cronInvoke 经 Backend.Invoke 走受控通道调用 cron 插件方法。
func (s *Server) cronInvoke(ctx context.Context, method string, params any, reqID string) (json.RawMessage, error) {
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	return s.opts.Backend.Invoke(ctx, migrateCronPluginID, method, raw, reqID)
}

// cronListTasks 读本机 crontab；插件不可用时返回可读错误（调用方据此决定是否继续）。
func (s *Server) cronListTasks(ctx context.Context, reqID string) (cronListView, error) {
	var list cronListView
	raw, err := s.cronInvoke(ctx, migrateCronPluginID+".list", struct{}{}, reqID)
	if err != nil {
		return list, err
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &list); err != nil {
			return list, fmt.Errorf("cron 插件返回的列表解析失败: %w", err)
		}
	}
	return list, nil
}

// cronPluginUnavailableHint 给「cron 插件调不通」一句可操作提示（不冒充成功）。
func cronPluginUnavailableHint() string {
	return "请先在「软件商店 → 插件管理」启用 cron 插件（计划任务由它写入系统 crontab）；" +
		"本页只做只读解析与预览，插件不可用时不会改动任何任务"
}

// ── 预览 ──────────────────────────────────────────────────────────────────

// handleMigrateCronPreview 只读解析源面板任务库并标注本机已有的同命令任务。
func (s *Server) handleMigrateCronPreview(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeMigrate(w, r, "cron-preview") {
		return
	}
	root := strings.TrimSpace(r.URL.Query().Get("root"))
	panel := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("panel")))
	if len(root) > 512 {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"目录或数据库路径过长，请填面板根目录或数据库文件路径",
			"例：宝塔 /www/server/panel，1Panel /opt/1panel")
		return
	}
	if panel != "" && panel != "auto" && panel != "bt" && panel != "1panel" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, "不支持的面板类型",
			"目前支持宝塔面板与 1Panel；其它面板请把任务库文件路径直接填进来")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), migrateCronTimeout)
	defer cancel()

	body := s.buildCronImportPreview(ctx, root, panel, requestIDFrom(r.Context()))
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, body)
}

// buildCronImportPreview 扫描 + 与本机 crontab 对照，产出预览体。
func (s *Server) buildCronImportPreview(ctx context.Context, root, panel, reqID string) cronImportPreviewBody {
	scan := s.scanCronImport(ctx, root, panel, reqID)
	body := cronImportPreviewBody{
		Panel: scan.Panel, PanelLabel: scan.PanelLabel, SourceDB: scan.SourceDB,
		Total: len(scan.Tasks), Partial: scan.Partial,
		Tasks: scan.Tasks, Warnings: scan.Warnings, Detected: detectCronImportSources(root),
		Note: scan.Note,
	}
	if body.Tasks == nil {
		body.Tasks = []cronImportTask{}
	}
	if body.Warnings == nil {
		body.Warnings = []string{}
	}
	for i := range body.Tasks {
		if body.Tasks[i].Importable {
			body.Importable++
		}
	}
	if scan.Panel == "none" {
		body.CronNote = "没有找到源面板的任务库，因此没有对照本机 crontab（也就没有可导入的任务）"
		return body
	}
	if s.opts.Backend == nil {
		body.CronNote = "插件后端未装配，无法对照本机 crontab"
		return body
	}
	list, err := s.cronListTasks(ctx, reqID)
	if err != nil {
		body.CronNote = "读不到本机 crontab（" + err.Error() + "）。" + cronPluginUnavailableHint()
		return body
	}
	body.CronReady = true
	body.ExistingCount = len(list.Entries)
	if list.Warning != "" {
		body.Warnings = append(body.Warnings, "本机 crontab 读取有提示："+list.Warning)
	}
	byCommand := make(map[string]cronEntryView, len(list.Entries))
	for _, e := range list.Entries {
		if _, ok := byCommand[strings.TrimSpace(e.Command)]; !ok {
			byCommand[strings.TrimSpace(e.Command)] = e
		}
	}
	for i := range body.Tasks {
		task := &body.Tasks[i]
		entry, ok := byCommand[strings.TrimSpace(task.Command)]
		if !ok {
			continue
		}
		task.Duplicate = true
		task.DuplicateNote = fmt.Sprintf("本机 crontab 第 %d 条已有完全相同的命令（备注：%s）；导入时会跳过，不会重复执行",
			entry.Index, cronEntryLabel(entry))
	}
	if body.ExistingCount == 0 {
		body.CronNote = "本机 crontab 当前没有任务；导入会逐条写入"
	}
	return body
}

// cronEntryLabel 给一条已有任务一个可读标签（备注优先，其次命令首段）。
func cronEntryLabel(entry cronEntryView) string {
	if v := strings.TrimSpace(entry.Comment); v != "" {
		return v
	}
	if v := strings.TrimSpace(entry.TaskName); v != "" {
		return v
	}
	cmd := strings.TrimSpace(entry.Command)
	if len([]rune(cmd)) > 40 {
		return string([]rune(cmd)[:40]) + "…"
	}
	if cmd == "" {
		return "（无备注）"
	}
	return cmd
}

// ── 应用 ──────────────────────────────────────────────────────────────────

// cronImportApplyRequest 是 apply 的请求体：只表达「迁移哪几条」，不携带命令。
type cronImportApplyRequest struct {
	Root  string   `json:"root,omitempty"`
	Panel string   `json:"panel,omitempty"`
	IDs   []string `json:"ids"`
}

// cronImportApplyItem 是单条任务的导入结果。
type cronImportApplyItem struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Action        string `json:"action"` // added / skipped / failed
	Index         int    `json:"index"`
	Verified      bool   `json:"verified"`
	VerifiedIndex int    `json:"verified_index"`
	Reason        string `json:"reason,omitempty"`
	Hint          string `json:"hint,omitempty"`
	Note          string `json:"note,omitempty"`
	// command 是幂等键（命令原文），只用于回读对照，不进响应体。
	command string
}

// cronImportApplyResult 是 apply 的整体结果。
type cronImportApplyResult struct {
	Applied  bool                  `json:"applied"`
	Message  string                `json:"message"`
	Total    int                   `json:"total"`
	Added    int                   `json:"added"`
	Skipped  int                   `json:"skipped"`
	Failed   int                   `json:"failed"`
	Items    []cronImportApplyItem `json:"items"`
	Readback string                `json:"readback"`
	Warnings []string              `json:"warnings"`
}

// handleMigrateCronApply 逐条把选中任务写进 crontab，再回读校验。
func (s *Server) handleMigrateCronApply(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeMigrate(w, r, "cron-apply") {
		return
	}
	if s.opts.Backend == nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "插件后端未装配，无法导入计划任务", "")
		return
	}
	var req cronImportApplyRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, migrateCronMaxBody))
	if err := dec.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, "请求体不是合法的 JSON", err.Error())
		return
	}
	req.Root = strings.TrimSpace(req.Root)
	req.Panel = strings.ToLower(strings.TrimSpace(req.Panel))
	if req.Panel != "" && req.Panel != "auto" && req.Panel != "bt" && req.Panel != "1panel" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, "不支持的面板类型", "目前支持宝塔面板与 1Panel")
		return
	}
	ids, dupErr := dedupeCronIDs(req.IDs)
	if dupErr != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, dupErr.Error(), "请只提交预览里勾选的任务 id")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), migrateCronTimeout)
	defer cancel()
	reqID := requestIDFrom(r.Context())

	// 串行化：避免双击造成的并发重复写入；写锁只覆盖「判定 + 写入 + 回读」这一段。
	migrateCronApplyMu.Lock()
	defer migrateCronApplyMu.Unlock()

	scan := s.scanCronImport(ctx, req.Root, req.Panel, reqID)
	byID := make(map[string]cronImportTask, len(scan.Tasks))
	for _, task := range scan.Tasks {
		byID[task.ID] = task
	}
	selected := make([]cronImportTask, 0, len(ids))
	var unknown []string
	for _, id := range ids {
		task, ok := byID[id]
		if !ok {
			unknown = append(unknown, id)
			continue
		}
		selected = append(selected, task)
	}
	if len(unknown) > 0 {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"有任务 id 不在本次扫描结果里（源库可能已变化）",
			"找不到的 id："+strings.Join(unknown, "、")+"；请刷新预览后重新勾选")
		return
	}
	if scan.Panel == "none" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"没有找到源面板的任务库："+scan.Note, cronPluginUnavailableHint())
		return
	}

	// fail closed：先读 crontab。读不到就整批不改——否则无法判断是否已有同命令任务。
	list, err := s.cronListTasks(ctx, requestIDFrom(r.Context()))
	if err != nil {
		writeError(w, http.StatusConflict, pluginapi.E_CONFLICT,
			"读不到本机 crontab（"+err.Error()+"），为避免重复任务，本次没有做任何改动",
			cronPluginUnavailableHint())
		return
	}
	byCommand := make(map[string]cronEntryView, len(list.Entries))
	for _, e := range list.Entries {
		if _, ok := byCommand[strings.TrimSpace(e.Command)]; !ok {
			byCommand[strings.TrimSpace(e.Command)] = e
		}
	}

	result := cronImportApplyResult{Items: []cronImportApplyItem{}, Warnings: append([]string{}, scan.Warnings...)}
	if list.Warning != "" {
		result.Warnings = append(result.Warnings, "本机 crontab 读取有提示："+list.Warning)
	}
	// addedCommands 收集本次成功写入的命令：同一批里重复选中同命令也只写一次。
	addedCommands := make(map[string]bool, len(selected))
	for _, task := range selected {
		item := cronImportApplyItem{ID: task.ID, Name: task.Name, Index: -1}
		cmdKey := strings.TrimSpace(task.Command)
		switch {
		case !task.Importable:
			item.Action = "failed"
			item.Reason = task.Reason
			item.Hint = task.Hint
		case addedCommands[cmdKey]:
			item.Action = "skipped"
			item.Reason = "本次选中的任务里有相同命令，已跳过重复项（同一条命令只写一次）"
		default:
			if entry, ok := byCommand[cmdKey]; ok {
				item.Action = "skipped"
				item.Index = entry.Index
				item.Reason = fmt.Sprintf("本机 crontab 第 %d 条已有完全相同的命令（备注：%s）；未重复写入",
					entry.Index, cronEntryLabel(entry))
				item.Verified = true
				item.VerifiedIndex = entry.Index
				break
			}
			item.command = cmdKey
			item = s.applyOneCronTask(ctx, task, item, requestIDFrom(r.Context()))
			if item.Action == "added" {
				addedCommands[cmdKey] = true
			}
		}
		switch item.Action {
		case "added":
			result.Added++
		case "skipped":
			result.Skipped++
		default:
			result.Failed++
		}
		result.Items = append(result.Items, item)
	}

	result.Total = len(result.Items)
	result.Readback = s.readbackCronImports(ctx, &result, requestIDFrom(r.Context()))
	result.Applied = result.Failed == 0
	switch {
	case result.Total == 0:
		result.Message = "没有选中任何任务"
	case result.Failed > 0:
		result.Message = fmt.Sprintf("导入完成但有失败：新增 %d 条、跳过 %d 条、失败 %d 条；失败项的原因见下方逐条说明",
			result.Added, result.Skipped, result.Failed)
	default:
		result.Message = fmt.Sprintf("导入完成：新增 %d 条、跳过 %d 条（本机已有相同命令）；%s",
			result.Added, result.Skipped, result.Readback)
	}
	writeJSON(w, http.StatusOK, result)
}

// applyOneCronTask 写入一条任务（含源码里本就停用的任务：先加再停用）。
func (s *Server) applyOneCronTask(ctx context.Context, task cronImportTask, item cronImportApplyItem, reqID string) cronImportApplyItem {
	params := cronAddParams{
		Type: "shell", Schedule: task.Schedule, Command: task.Command,
		Comment: cronImportComment(task),
	}
	raw, err := s.cronInvoke(ctx, migrateCronPluginID+".add", params, reqID)
	if err != nil {
		item.Action = "failed"
		item.Reason = "写入 crontab 失败：" + err.Error()
		item.Hint = cronAddFailureHint(err)
		return item
	}
	var added cronAddView
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &added); err != nil {
			item.Action = "failed"
			item.Reason = "cron.add 返回解析失败：" + err.Error()
			item.Hint = "到「计划任务」页确认是否已写入；若已写入请手工删除重复项"
			return item
		}
	}
	item.Action = "added"
	if added.Entry != nil {
		item.Index = added.Entry.Index
	}
	switch {
	case !task.Enabled:
		// 源码里停用的任务按「停用」导入，保持原意；停用失败不回滚已写入的任务（回滚=删除任务）。
		if _, derr := s.cronInvoke(ctx, migrateCronPluginID+".disable",
			cronToggleParams{Index: item.Index}, reqID); derr != nil {
			item.Note = "已写入 crontab，但停用失败（" + derr.Error() + "）；请到「计划任务」页手工停用，避免它按周期执行"
		} else {
			item.Note = "源任务原本是停用状态，已按停用导入（到点不会执行）"
		}
	case added.Note != "":
		item.Note = added.Note
	}
	return item
}

// cronAddFailureHint 按错误码给出可操作提示（不把机器码当答案甩给用户）。
func cronAddFailureHint(err error) string {
	var perr *pluginapi.Error
	if errors.As(err, &perr) {
		switch perr.Code {
		case pluginapi.E_CONFLICT:
			return "cron 插件当前不可写（可能正在升级或磁盘满）；稍后重试，或到「计划任务」页手工新建"
		case pluginapi.E_INVALID:
			return "cron 插件认为参数非法：请检查命令里是否有换行，或周期是否超出五段语法"
		case pluginapi.E_NOTFOUND, pluginapi.E_UNSUPPORTED:
			return "当前 cron 插件版本不支持这个调用；请在「软件商店」把它升级到最新版后重试"
		}
	}
	return "请到「计划任务」页确认 crontab 是否可用（" + cronPluginUnavailableHint() + "）"
}

// readbackCronImports 回读本机 crontab，逐条标记「确实写进去了」。
// 回读失败不影响已写入的事实，但必须如实说明「没校验成功」。
func (s *Server) readbackCronImports(ctx context.Context, result *cronImportApplyResult, reqID string) string {
	list, err := s.cronListTasks(ctx, reqID)
	if err != nil {
		for i := range result.Items {
			if result.Items[i].Action == "added" {
				result.Items[i].Verified = false
				result.Items[i].Note = cronJoinNote(result.Items[i].Note, "回读失败，未校验："+err.Error())
			}
		}
		return "回读失败（" + err.Error() + "）：任务可能已写入，但本次没校验成功，请到「计划任务」页刷新确认"
	}
	byCommand := make(map[string]cronEntryView, len(list.Entries))
	for _, e := range list.Entries {
		if _, ok := byCommand[strings.TrimSpace(e.Command)]; !ok {
			byCommand[strings.TrimSpace(e.Command)] = e
		}
	}
	total, verified := 0, 0
	for i := range result.Items {
		item := &result.Items[i]
		if item.Action != "added" {
			continue
		}
		total++
		entry, ok := byCommand[item.command]
		if !ok {
			item.Verified = false
			item.Note = cronJoinNote(item.Note, "回读没找到该命令，请到「计划任务」页确认为什么没写进去")
			continue
		}
		item.Verified = true
		item.VerifiedIndex = entry.Index
		verified++
	}
	return fmt.Sprintf("回读 crontab 共 %d 条，本次新增 %d 条中 %d 条命中", len(list.Entries), total, verified)
}

// cronImportComment 生成写入 crontab 的备注：单行、带来源面板、超长截断（不注入换行）。
func cronImportComment(task cronImportTask) string {
	name := strings.Map(func(r rune) rune {
		if r == '\r' || r == '\n' {
			return ' '
		}
		return r
	}, task.Name)
	comment := "迁移自" + task.PanelLabel + "：" + strings.TrimSpace(name)
	if len([]byte(comment)) > 200 {
		runes := []rune(comment)
		comment = ""
		for _, r := range runes {
			if len([]byte(comment+string(r))) > 200 {
				break
			}
			comment += string(r)
		}
	}
	return comment
}

// dedupeCronIDs 去重并校验条数上限。
func dedupeCronIDs(ids []string) ([]string, error) {
	seen := make(map[string]bool, len(ids))
	out := make([]string, 0, len(ids))
	for _, raw := range ids {
		id := strings.TrimSpace(raw)
		if id == "" {
			continue
		}
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	if len(out) == 0 {
		return nil, errors.New("ids 必填：请先在预览里勾选要迁移的任务")
	}
	if len(out) > migrateCronMaxIDs {
		return nil, fmt.Errorf("一次最多导入 %d 条任务；请分批勾选", migrateCronMaxIDs)
	}
	return out, nil
}
