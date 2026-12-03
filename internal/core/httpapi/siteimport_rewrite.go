package httpapi

// 伪静态迁移：只读解析宝塔 / 1Panel 的站点 rewrite 文件（竞品清单条目 7 的伪静态面）。
//
// 分层（P2 架构）：
//   - 内核 = 特权只读宿主适配：探测 rewrite 目录、列文件、按上限读原文；
//   - site 插件 = 业务语义：换行归一、白名单校验、行数字节数（site.import.rewriteParse）。
//     规则「能不能迁移」由插件判定，内核不复制第二份白名单（第二份真源必然漂移）。
//
// 设计红线（与 siteimport_parse.go 同口径）：
//   - 只读：仅 os.Stat / WalkDir / ReadFile，不写、不改、不删源面板任何文件；
//   - 不碰 nginx：不执行 nginx -t / reload；真正写入走 site 插件的 site.rewrite.set；
//   - G-24：对外结构全部显式字段；G-19：无定时器，单次扫描用请求级 ctx。

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// siteRewriteDomainPattern 与 site 插件 validateDomain 同口径的小写域名形状。
// 伪静态迁移的域名来自文件名，必须先判形状再拼进 vhost 路径（防路径穿越）。
var siteRewriteDomainPattern = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)

const (
	// rewriteImportMaxFiles 是单次扫描的文件上限（rewrite 目录通常只有几十个站点）。
	rewriteImportMaxFiles = 240
	// rewriteImportMaxFileBytes 是单个 rewrite 文件的读取上限；插件正文上限 32 KiB，
	// 这里留足余量后仍能给出「文件过大」的可读原因，而不是先被内存拖住。
	rewriteImportMaxFileBytes = 256 << 10
	// rewriteImportMaxSites 是单次返回的站点条数上限。
	rewriteImportMaxSites = 240
	// rewriteImportMaxPayloadBytes 是单次传给插件的原文总量上限（帧上限 8 MiB 留足余量）。
	rewriteImportMaxPayloadBytes = 4 << 20
)

// ── 面板与目录发现 ─────────────────────────────────────────────────────────

// rewritePanelDef 是一个源面板的 rewrite 目录定义。
type rewritePanelDef struct {
	ID    string
	Label string
	Root  string
	Dirs  []string // 相对 Root 的候选目录，按优先顺序探测
	Note  string
}

// rewritePanelDefs 是支持的源面板。宝塔把伪静态放在 vhost/rewrite/<domain>.conf；
// 1Panel 在 OpenResty 的 conf/rewrite 下，v2 也可能按站点落在 www/sites/<domain>/rewrite。
var rewritePanelDefs = []rewritePanelDef{
	{
		ID: "bt", Label: "宝塔面板", Root: "/www/server/panel",
		Dirs: []string{"vhost/rewrite"},
		Note: "宝塔的伪静态在 /www/server/panel/vhost/rewrite/<域名>.conf；本机没有该目录说明未装宝塔或装在自定义位置",
	},
	{
		ID: "1panel", Label: "1Panel", Root: "/opt/1panel",
		Dirs: []string{
			"apps/openresty/openresty/conf/rewrite",
			"apps/openresty/conf/rewrite",
			"www/sites",
		},
		Note: "1Panel 的伪静态在 /opt/1panel/apps/openresty/openresty/conf/rewrite/<域名>.conf（v2 也可能在 www/sites/<域名>/rewrite/）；本机没有该目录说明未装 1Panel 或装在自定义位置",
	},
}

// migrateRewriteSource 是一个源面板目录的探测结果（显式 DTO）。
type migrateRewriteSource struct {
	Panel     string `json:"panel"`
	Label     string `json:"label"`
	Root      string `json:"root"`
	RepoDir   string `json:"rewrite_dir"`
	Available bool   `json:"available"`
	Note      string `json:"note"`
}

// resolveRewritePanelDir 返回第一个存在的 rewrite 目录。
func resolveRewritePanelDir(root string, def rewritePanelDef) string {
	for _, rel := range def.Dirs {
		dir := filepath.Join(root, filepath.FromSlash(rel))
		info, err := os.Stat(dir)
		if err == nil && info.IsDir() {
			return dir
		}
	}
	return ""
}

// detectRewriteImportSources 探测本机（或给定根目录下）有哪些源面板可用。
func detectRewriteImportSources(root string) []migrateRewriteSource {
	out := make([]migrateRewriteSource, 0, len(rewritePanelDefs))
	for _, def := range rewritePanelDefs {
		base := root
		if base == "" {
			base = def.Root
		}
		dir := resolveRewritePanelDir(base, def)
		src := migrateRewriteSource{
			Panel: def.ID, Label: def.Label, Root: base,
			RepoDir: dir, Available: dir != "", Note: def.Note,
		}
		if dir != "" {
			src.Note = "已找到伪静态目录，可直接扫描"
		}
		out = append(out, src)
	}
	return out
}

// pickRewriteImportTarget 选面板与 rewrite 目录：显式 root 优先，其次自动检测标准位置；
// 用户直接指向任意含 *.conf 的目录时按「自定义目录」扫描。
func pickRewriteImportTarget(root, panel string) (rewritePanelDef, string) {
	for _, def := range rewritePanelDefs {
		if panel != "" && panel != "auto" && panel != def.ID {
			continue
		}
		base := root
		if base == "" {
			base = def.Root
		}
		if dir := resolveRewritePanelDir(base, def); dir != "" {
			return def, dir
		}
	}
	if root == "" {
		return rewritePanelDef{}, ""
	}
	info, err := os.Stat(root)
	if err == nil && info.IsDir() {
		return rewritePanelDef{ID: "generic", Label: "自定义目录"}, root
	}
	return rewritePanelDef{}, ""
}

// rewriteImportFile 是一个待解析的 rewrite 文件与从文件名推导出的域名。
type rewriteImportFile struct {
	Path   string
	Domain string
}

// rewriteConfAccepted 判断相对路径是否属于 rewrite 文件：
// 平铺在探测目录下的 *.conf 直接收；嵌套形态只收路径里出现 rewrite 目录的
// （1Panel v2 的 www/sites/<domain>/rewrite/<domain>.conf，避免把 vhost 主配置当伪静态）。
func rewriteConfAccepted(rel string) bool {
	parts := strings.Split(filepath.ToSlash(rel), "/")
	if len(parts) == 1 {
		return true
	}
	for i := 0; i < len(parts)-1; i++ {
		if parts[i] == "rewrite" {
			return true
		}
	}
	return false
}

// collectRewriteImportFiles 在 dir 下递归收集 rewrite 文件（深度 ≤3，条数封顶）。
func collectRewriteImportFiles(ctx context.Context, dir string) (files []rewriteImportFile, note string) {
	baseDepth := strings.Count(filepath.Clean(dir), string(filepath.Separator))
	truncated := false
	_ = filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil || ctx.Err() != nil {
			return nil
		}
		if d.IsDir() {
			depth := strings.Count(filepath.Clean(path), string(filepath.Separator)) - baseDepth
			if depth > 3 {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(strings.ToLower(d.Name()), ".conf") {
			return nil
		}
		rel, relErr := filepath.Rel(dir, path)
		if relErr != nil || !rewriteConfAccepted(rel) {
			return nil
		}
		if len(files) >= rewriteImportMaxFiles {
			truncated = true
			return filepath.SkipAll
		}
		domain := strings.ToLower(strings.TrimSuffix(d.Name(), ".conf"))
		files = append(files, rewriteImportFile{Path: path, Domain: domain})
		return nil
	})
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	if truncated {
		note = fmt.Sprintf("rewrite 文件超过 %d 个，本次只解析前 %d 个；请缩小到具体站点目录后再扫一次",
			rewriteImportMaxFiles, rewriteImportMaxFiles)
	}
	return files, note
}

// ── 预览 DTO ──────────────────────────────────────────────────────────────

// migrateRewriteIssue 是一条不可迁移原因（带行号，前端可直接定位）。
type migrateRewriteIssue struct {
	Line   int    `json:"line"`
	Reason string `json:"reason"`
	Hint   string `json:"hint,omitempty"`
}

// rewriteImportSkipped 是一个没能解析成站点的文件。
type rewriteImportSkipped struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
	Hint   string `json:"hint"`
}

// rewriteImportSite 是一个待迁移的伪静态站点。
type rewriteImportSite struct {
	ID             string                `json:"id"`
	Panel          string                `json:"panel"`
	Domain         string                `json:"domain"`
	ConfPath       string                `json:"conf_path"`
	Text           string                `json:"text"`
	Lines          int                   `json:"lines"`
	Bytes          int                   `json:"bytes"`
	Valid          bool                  `json:"valid"`
	Issues         []migrateRewriteIssue `json:"issues"`
	Importable     bool                  `json:"importable"`
	Status         string                `json:"status"`
	StatusLabel    string                `json:"status_label"`
	TargetExists   bool                  `json:"target_exists"`
	TargetDisabled bool                  `json:"target_disabled"`
	TargetVHost    string                `json:"target_vhost"`
	TargetText     string                `json:"target_text"`
	TargetLines    int                   `json:"target_lines"`
	Overwrite      bool                  `json:"overwrite_required"`
	Notes          []string              `json:"notes"`
}

// rewriteImportPreviewBody 是预览响应（显式 DTO，G-24）。
type rewriteImportPreviewBody struct {
	Panel          string                 `json:"panel"`
	PanelLabel     string                 `json:"panel_label"`
	SourceRoot     string                 `json:"source_root"`
	RewriteDir     string                 `json:"rewrite_dir"`
	Scanned        int                    `json:"scanned"`
	Partial        bool                   `json:"partial"`
	Total          int                    `json:"total"`
	Importable     int                    `json:"importable"`
	OverwriteCount int                    `json:"overwrite_count"`
	DangerCount    int                    `json:"danger_count"`
	SiteMissing    int                    `json:"site_missing_count"`
	PluginReady    bool                   `json:"plugin_ready"`
	PluginNote     string                 `json:"plugin_note"`
	Sites          []rewriteImportSite    `json:"sites"`
	Skipped        []rewriteImportSkipped `json:"skipped"`
	Warnings       []string               `json:"warnings"`
	Detected       []migrateRewriteSource `json:"detected"`
	Note           string                 `json:"note"`
}

// rewriteStatusLabel 把内部状态翻成用户能看懂的一句话。
func rewriteStatusLabel(status string) string {
	switch status {
	case "can":
		return "可迁移"
	case "overwrite":
		return "目标已有规则（覆盖需确认）"
	case "up_to_date":
		return "目标已一致"
	case "danger":
		return "含危险或非法指令"
	case "empty":
		return "源侧没有规则"
	case "site_missing":
		return "目标站点不存在"
	case "target_disabled":
		return "目标站点已停用"
	case "target_error":
		return "读取目标规则失败"
	case "plugin_unavailable":
		return "站点插件不可用"
	default:
		return "待确认"
	}
}

// ── 与 site 插件的方法级契约（显式字段，G-24）───────────────────────────

// rewriteParseFile 是传给插件的单个源伪静态文件。
type rewriteParseFile struct {
	Path   string `json:"path"`
	Domain string `json:"domain"`
	Text   string `json:"text"`
}

// rewriteParseParams 是 site.import.rewriteParse 的入参。
type rewriteParseParams struct {
	Files []rewriteParseFile `json:"files"`
}

// rewriteParseParsed 是插件对单个文件的规范化与校验结果。
type rewriteParseParsed struct {
	Path   string                `json:"path"`
	Domain string                `json:"domain"`
	Text   string                `json:"text"`
	Lines  int                   `json:"lines"`
	Bytes  int                   `json:"bytes"`
	Valid  bool                  `json:"valid"`
	Issues []migrateRewriteIssue `json:"issues"`
}

// rewriteParseResult 是 site.import.rewriteParse 的结果。
type rewriteParseResult struct {
	Files []rewriteParseParsed `json:"files"`
}

// ── 扫描主流程 ────────────────────────────────────────────────────────────

// scanRewriteImport 只读解析源面板的 rewrite 目录，产出逐站点规则与校验结果。
func (s *Server) scanRewriteImport(ctx context.Context, root, panel, reqID string) (rewriteImportPreviewBody, error) {
	body := rewriteImportPreviewBody{
		Sites: []rewriteImportSite{}, Skipped: []rewriteImportSkipped{},
		Warnings: []string{}, Detected: detectRewriteImportSources(root),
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

	def, dir := pickRewriteImportTarget(root, panel)
	if dir == "" {
		body.Panel = "none"
		body.PanelLabel = "未检测到"
		body.Note = "本机没有发现宝塔面板或 1Panel 的伪静态目录。若面板装在自定义位置，" +
			"请把它的 rewrite 目录直接填进来（宝塔一般是 vhost/rewrite，1Panel 一般是 " +
			"apps/openresty/openresty/conf/rewrite）。"
		return body, nil
	}
	body.Panel = def.ID
	body.PanelLabel = def.Label
	body.RewriteDir = dir
	if root != "" {
		body.SourceRoot = root
	} else {
		body.SourceRoot = def.Root
	}

	files, note := collectRewriteImportFiles(ctx, dir)
	if note != "" {
		body.Warnings = append(body.Warnings, note)
		body.Partial = true
	}
	if len(files) == 0 {
		body.Note = "该目录下没有找到 .conf 伪静态文件。请确认目录是否选对，或直接把 rewrite 目录填进来。"
		return body, nil
	}

	// 特权只读：读原文；读不到/超大的文件由内核给出可读原因。
	payload := make([]rewriteParseFile, 0, len(files))
	payloadBytes := 0
	parsedByPath := make(map[string]rewriteParseParsed, len(files))
	for _, f := range files {
		if ctx.Err() != nil {
			body.Partial = true
			body.Warnings = append(body.Warnings, "扫描超时，部分文件未解析；请缩小到具体站点目录后再扫一次")
			break
		}
		info, err := os.Stat(f.Path)
		if err != nil {
			body.Skipped = append(body.Skipped, rewriteImportSkipped{
				Path: f.Path, Reason: "文件读不到：" + err.Error(),
				Hint: "请确认当前账号有读取权限；也可把该文件复制到其它目录后再扫",
			})
			continue
		}
		if info.Size() > rewriteImportMaxFileBytes {
			body.Skipped = append(body.Skipped, rewriteImportSkipped{
				Path:   f.Path,
				Reason: fmt.Sprintf("文件超过 %d KiB，本页只解析正常大小的伪静态文件", rewriteImportMaxFileBytes/1024),
				Hint:   "请到原面板确认该文件内容；必要时手工整理后再迁移",
			})
			continue
		}
		raw, err := os.ReadFile(f.Path)
		if err != nil {
			body.Skipped = append(body.Skipped, rewriteImportSkipped{
				Path: f.Path, Reason: "文件读不到：" + err.Error(), Hint: "请确认当前账号有读取权限",
			})
			continue
		}
		if payloadBytes+len(raw) > rewriteImportMaxPayloadBytes {
			body.Partial = true
			body.Warnings = append(body.Warnings,
				"本次要解析的伪静态总量超过上限，剩余文件未解析；请缩小到具体站点目录后再扫一次")
			break
		}
		payloadBytes += len(raw)
		payload = append(payload, rewriteParseFile{Path: f.Path, Domain: f.Domain, Text: string(raw)})
	}

	if len(payload) > 0 {
		parsed, err := s.callRewriteParse(ctx, payload, reqID)
		if err != nil {
			return body, fmt.Errorf("伪静态解析失败：%w", err)
		}
		for _, item := range parsed {
			parsedByPath[item.Path] = item
		}
	}

	seen := make(map[string]bool, len(files))
	for _, f := range files {
		if len(body.Sites) >= rewriteImportMaxSites {
			body.Skipped = append(body.Skipped, rewriteImportSkipped{
				Path: f.Path, Reason: "本次解析的站点已达上限", Hint: "请缩小到具体站点目录后再扫一次",
			})
			continue
		}
		if !siteRewriteDomainPattern.MatchString(f.Domain) {
			body.Skipped = append(body.Skipped, rewriteImportSkipped{
				Path:   f.Path,
				Reason: "文件名不是可用的域名（" + f.Domain + "）",
				Hint:   "伪静态文件应以主域名命名（例：example.com.conf）；请确认该文件是否属于某个站点",
			})
			continue
		}
		if seen[f.Domain] {
			body.Warnings = append(body.Warnings,
				"域名 "+f.Domain+" 出现在多个 rewrite 文件里，只解析第一个："+f.Path)
			continue
		}
		parsed, ok := parsedByPath[f.Path]
		if !ok {
			// 未进入 payload 的文件（读失败/超限）已在上面的循环里登记跳过原因。
			continue
		}
		seen[f.Domain] = true
		body.Scanned++
		body.Sites = append(body.Sites, newRewriteImportSite(def.ID, f, parsed))
	}
	sort.Slice(body.Sites, func(i, j int) bool { return body.Sites[i].Domain < body.Sites[j].Domain })
	sort.Slice(body.Skipped, func(i, j int) bool { return body.Skipped[i].Path < body.Skipped[j].Path })

	recountRewritePreview(&body)
	if len(body.Sites) == 0 && len(body.Skipped) > 0 {
		body.Note = "这些文件都没有解析成可用站点，详情见下方逐条说明。"
	}
	return body, nil
}

// callRewriteParse 调 site.import.rewriteParse，返回逐文件规范化与校验结果。
func (s *Server) callRewriteParse(ctx context.Context, files []rewriteParseFile, reqID string) ([]rewriteParseParsed, error) {
	raw, err := s.invokeSitePlugin(ctx, siteImportPluginID+".import.rewriteParse",
		rewriteParseParams{Files: files}, reqID)
	if err != nil {
		return nil, err
	}
	var result rewriteParseResult
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &result); err != nil {
			return nil, fmt.Errorf("解析 site.import.rewriteParse 结果失败：%w", err)
		}
	}
	return result.Files, nil
}

// newRewriteImportSite 把插件解析结果翻成预览 DTO，并写清状态与说明。
func newRewriteImportSite(panel string, f rewriteImportFile, parsed rewriteParseParsed) rewriteImportSite {
	site := rewriteImportSite{
		ID: panel + ":" + f.Domain, Panel: panel, Domain: f.Domain, ConfPath: f.Path,
		Text: parsed.Text, Lines: parsed.Lines, Bytes: parsed.Bytes,
		Issues: parsed.Issues, Notes: []string{}, Valid: parsed.Valid,
	}
	if site.Issues == nil {
		site.Issues = []migrateRewriteIssue{}
	}
	switch {
	case strings.TrimSpace(site.Text) == "":
		site.Status = "empty"
		site.Notes = append(site.Notes, "源侧伪静态文件是空的，没有需要迁移的规则。")
	case !site.Valid:
		site.Status = "danger"
	default:
		site.Status = "can"
		site.Importable = true
	}
	if site.Lines > 0 && site.Valid {
		site.Notes = append(site.Notes, fmt.Sprintf("规则共 %d 行 / %d 字节，将写入目标站点 vhost 的内联受管块。", site.Lines, site.Bytes))
	}
	site.StatusLabel = rewriteStatusLabel(site.Status)
	return site
}

// recountRewritePreview 重算汇总计数。
func recountRewritePreview(body *rewriteImportPreviewBody) {
	body.Total = len(body.Sites)
	body.Importable, body.OverwriteCount, body.DangerCount, body.SiteMissing = 0, 0, 0, 0
	for i := range body.Sites {
		site := &body.Sites[i]
		site.StatusLabel = rewriteStatusLabel(site.Status)
		if site.Importable {
			body.Importable++
		}
		switch site.Status {
		case "overwrite":
			body.OverwriteCount++
		case "danger":
			body.DangerCount++
		case "site_missing":
			body.SiteMissing++
		}
	}
}

// normalizeRewriteNewlines 统一换行（与 site 插件 validateCustomRewrite 同口径）。
func normalizeRewriteNewlines(text string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	return text
}

// normalizeRewriteText 是回读比对用的规范化：统一换行、去行尾空白、裁掉首尾空行。
// 与 site 插件 validateCustomRewrite 的落盘形态一致（重复应用是幂等的）。
func normalizeRewriteText(text string) string {
	lines := strings.Split(normalizeRewriteNewlines(text), "\n")
	for i := range lines {
		lines[i] = strings.TrimRight(lines[i], " \t")
	}
	for len(lines) > 0 && strings.TrimSpace(lines[0]) == "" {
		lines = lines[1:]
	}
	for len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) == "" {
		lines = lines[:len(lines)-1]
	}
	if len(lines) == 0 {
		return ""
	}
	return strings.Join(lines, "\n")
}

// countRewriteLines 返回规范化后的行数（空文本为 0）。
func countRewriteLines(text string) int {
	norm := normalizeRewriteText(text)
	if norm == "" {
		return 0
	}
	return strings.Count(norm, "\n") + 1
}
