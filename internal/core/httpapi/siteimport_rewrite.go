package httpapi

// 伪静态迁移：只读解析宝塔 / 1Panel 的站点 rewrite 文件（竞品清单条目 7 的伪静态面）。
//
// 设计红线（与 siteimport_parse.go / siteimport_cron.go 同口径）：
//   - 只读：仅 os.Stat / ReadDir / ReadFile，不写、不改、不删源面板任何文件；
//     源面板必须保持可用，迁移失败不能把别人的面板弄坏。
//   - 不碰 nginx：不执行 nginx -t / reload；真正写入走 site 插件的 site.rewrite.set。
//   - 不引第三方依赖（G-02）：只读文本，不解析面板 SQLite（宝塔 rewrite 是平铺文件，
//     1Panel 也是文件；站点归属由文件名映射到域名）。
//   - G-01：本文件是只读适配层 + 写入前的**同口径预检**，不含站点生命周期逻辑；
//     最终校验仍由 site 插件负责（本层只保证「过本校验 ⇒ 过插件校验」）。
//   - G-24：对外结构全部显式字段，无 any / object / map[string]any。
//   - G-19：无定时器；单次扫描用请求级 ctx。

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"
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
	// 以下三项与 site 插件 rewrite_custom.go 逐字同值（改一处必须同步另一处）。
	rewriteImportMaxBytes     = 32 << 10
	rewriteImportMaxLines     = 100
	rewriteImportMaxLineRunes = 512
	// rewriteImportMaxIssues 是单个站点返回的校验问题条数上限（避免异常文本刷屏）。
	rewriteImportMaxIssues = 20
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

// ── 扫描主流程 ────────────────────────────────────────────────────────────

// scanRewriteImport 只读解析源面板的 rewrite 目录，产出逐站点规则与校验结果。
func scanRewriteImport(ctx context.Context, root, panel string) (rewriteImportPreviewBody, error) {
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
		site, skip := loadRewriteImportSite(ctx, def.ID, f)
		if skip != nil {
			body.Skipped = append(body.Skipped, *skip)
			continue
		}
		seen[f.Domain] = true
		body.Scanned++
		body.Sites = append(body.Sites, site)
	}
	sort.Slice(body.Sites, func(i, j int) bool { return body.Sites[i].Domain < body.Sites[j].Domain })
	sort.Slice(body.Skipped, func(i, j int) bool { return body.Skipped[i].Path < body.Skipped[j].Path })

	recountRewritePreview(&body)
	if len(body.Sites) == 0 && len(body.Skipped) > 0 {
		body.Note = "这些文件都没有解析成可用站点，详情见下方逐条说明。"
	}
	return body, nil
}

// loadRewriteImportSite 读并校验单个 rewrite 文件。
func loadRewriteImportSite(ctx context.Context, panel string, f rewriteImportFile) (rewriteImportSite, *rewriteImportSkipped) {
	skip := &rewriteImportSkipped{Path: f.Path}
	if ctx.Err() != nil {
		skip.Reason = "扫描超时，未解析该文件"
		skip.Hint = "请缩小到具体站点目录后再扫一次"
		return rewriteImportSite{}, skip
	}
	info, err := os.Stat(f.Path)
	if err != nil {
		skip.Reason = "文件读不到：" + err.Error()
		skip.Hint = "请确认当前账号有读取权限；也可把该文件复制到其它目录后再扫"
		return rewriteImportSite{}, skip
	}
	if info.Size() > rewriteImportMaxFileBytes {
		skip.Reason = fmt.Sprintf("文件超过 %d KiB，本页只解析正常大小的伪静态文件", rewriteImportMaxFileBytes/1024)
		skip.Hint = "请到原面板确认该文件内容；必要时手工整理后再迁移"
		return rewriteImportSite{}, skip
	}
	raw, err := os.ReadFile(f.Path)
	if err != nil {
		skip.Reason = "文件读不到：" + err.Error()
		skip.Hint = "请确认当前账号有读取权限"
		return rewriteImportSite{}, skip
	}
	text := normalizeRewriteNewlines(string(raw))
	_, issues := validateMigrateRewrite(text)
	site := rewriteImportSite{
		ID: panel + ":" + f.Domain, Panel: panel, Domain: f.Domain, ConfPath: f.Path,
		Text: text, Lines: countRewriteLines(text), Bytes: len(text),
		Issues: issues, Notes: []string{},
	}
	site.Valid = len(issues) == 0
	switch {
	case strings.TrimSpace(text) == "":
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
	return site, nil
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

// ── 白名单校验（与 site 插件 rewrite_custom.go 同口径）────────────────────
//
// 性质：过本校验 ⇒ 过 site 插件校验 ⇒ 过内核 nginx.vhost.v1/v2 策略。
// 本层只做写入前的可读预检，不替代插件；任何一处放宽都会破坏这个性质。

const (
	rwCtxServer = 1 << iota
	rwCtxLocation
	rwCtxIf
)

type migrateRewriteRule struct {
	contexts int
	block    bool
	validate func(args []string, lineNo int) string
}

// migrateRewriteRules 是唯一白名单：location / if / rewrite / return / try_files。
var migrateRewriteRules = map[string]migrateRewriteRule{
	"location":  {contexts: rwCtxServer, block: true, validate: validateMigrateLocationArgs},
	"if":        {contexts: rwCtxLocation, block: true, validate: validateMigrateIfArgs},
	"rewrite":   {contexts: rwCtxLocation | rwCtxIf, validate: validateMigrateRewriteArgs},
	"return":    {contexts: rwCtxServer | rwCtxLocation, validate: validateMigrateReturnArgs},
	"try_files": {contexts: rwCtxLocation, validate: validateMigrateTryFilesArgs},
}

// migrateRewriteDenied 是白名单之外额外逐条拒绝的危险指令（只为给可读原因）。
var migrateRewriteDenied = map[string]string{
	"include":              "可读取任意 root 可读文件，并把目标文件内容带进站点配置",
	"js_include":           "加载任意 njs 脚本文件，等于在本 server 内注入代码",
	"load_module":          "加载任意 .so，等于把代码注入 root nginx 进程",
	"root":                 "站点根由建站参数 / 站点迁移持有，伪静态不得改",
	"alias":                "可把宿主任意目录映射成站点路径（越界读）",
	"proxy_pass":           "反代由 site.setProxy 持有，且与伪静态互斥（都占用 location /）",
	"fastcgi_pass":         "PHP-FPM 由 site.setPHP 持有",
	"fastcgi_param":        "FastCGI 参数由 PHP 面板持有",
	"auth_basic":           "访问控制由登录保护面板持有",
	"auth_basic_user_file": "指向宿主口令文件",
	"ssl_certificate":      "证书记录由 SSL 面板持有",
	"ssl_certificate_key":  "私钥由 SSL 面板持有",
	"access_log":           "以 root master 打开/创建任意文件（可写 /etc/cron.d 等）",
	"error_log":            "同 access_log：以 root master 创建/截断任意文件",
	"server":               "每个 vhost 只允许一个 server 块（防 default_server 抢占）",
	"listen":               "监听端口由建站参数 / SSL 面板持有",
	"server_name":          "域名由建站参数持有",
	"index":                "默认文档由 site.setIndex 持有",
	"user":                 "进程身份不可由站点配置改",
	"worker_processes":     "仅 main 上下文合法",
	"env":                  "仅 main 上下文合法",
	"http":                 "仅 main 上下文合法",
	"stream":               "仅 main 上下文合法",
	"upstream":             "仅 http 上下文合法",
	"map":                  "仅 http 上下文合法",
	"types":                "仅 http 上下文合法",
	"resolver":             "DNS 解析不可由站点配置改",
	"mirror":               "镜像请求可把本站流量导出到外部主机",
	"dav_methods":          "WebDAV 写面，等于给站点开文件写入口",
	"perl":                 "嵌入 Perl 解释器",
	"lua_package_path":     "加载任意 Lua 模块路径",
	"set_by_lua_block":     "在本 server 内执行 Lua 代码",
	"content_by_lua_block": "在本 server 内执行 Lua 代码",
}

// migrateRewriteDeniedPrefixes 是前缀拒绝（Lua / Perl / njs 全家桶一次覆盖）。
var migrateRewriteDeniedPrefixes = []string{"lua_", "perl_", "js_", "njs_"}

var (
	migrateRewriteURIPattern    = regexp.MustCompile(`^/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]*$`)
	migrateRewriteTokenPattern  = regexp.MustCompile("^[A-Za-z0-9._~:/?#\\[\\]@!$&'()*+,;=%^|\\-\\\\ ]+$")
	migrateRewriteStatusPattern = regexp.MustCompile(`^[1-5][0-9]{2}$`)
	migrateRewriteFSRootPattern = regexp.MustCompile(`^/(etc|usr|var|proc|sys|dev|run|tmp|root|home|opt|srv|mnt|media|boot|lib|lib64|bin|sbin)(/|$)`)
)

// validateMigrateRewrite 把用户文本校验成「可渲染的受管块行」，并返回逐条可读原因。
// 返回的 lines 保留缩进、只去行尾空白、裁掉首尾空行（与插件落盘形态一致）。
func validateMigrateRewrite(text string) ([]string, []migrateRewriteIssue) {
	var issues []migrateRewriteIssue
	addIssue := func(line int, reason string) {
		if len(issues) >= rewriteImportMaxIssues {
			return
		}
		issues = append(issues, migrateRewriteIssue{
			Line: line, Reason: reason,
			Hint: "只能写 location / if / rewrite / return / try_files；涉及站点根、反代、证书、日志请用站点详情对应设置项。",
		})
	}
	text = normalizeRewriteNewlines(text)
	if !utf8.ValidString(text) {
		addIssue(0, "伪静态文本不是合法 UTF-8")
		return nil, issues
	}
	if len(text) > rewriteImportMaxBytes {
		addIssue(0, fmt.Sprintf("伪静态文本 %d 字节超过上限 %d 字节", len(text), rewriteImportMaxBytes))
	}
	rawLines := strings.Split(text, "\n")
	if len(rawLines) > rewriteImportMaxLines {
		addIssue(0, fmt.Sprintf("伪静态文本 %d 行超过上限 %d 行", len(rawLines), rewriteImportMaxLines))
	}
	var (
		lines []string
		stack []string
	)
	for index, raw := range rawLines {
		lineNo := index + 1
		line := strings.TrimRight(raw, " \t")
		if utf8.RuneCountInString(line) > rewriteImportMaxLineRunes {
			addIssue(lineNo, fmt.Sprintf("第 %d 行超过 %d 字符", lineNo, rewriteImportMaxLineRunes))
			continue
		}
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			lines = append(lines, "")
			continue
		}
		if strings.HasPrefix(trimmed, "#") {
			lines = append(lines, line)
			continue
		}
		tokens, reason := tokenizeMigrateRewriteLine(trimmed, lineNo)
		if reason != "" {
			addIssue(lineNo, reason)
			continue
		}
		if len(tokens) == 0 {
			lines = append(lines, line)
			continue
		}
		if tokens[0] == "}" {
			if len(tokens) != 1 {
				addIssue(lineNo, fmt.Sprintf("第 %d 行：} 必须独占一行", lineNo))
				continue
			}
			if len(stack) == 0 {
				addIssue(lineNo, fmt.Sprintf("第 %d 行：多余的 }", lineNo))
				continue
			}
			stack = stack[:len(stack)-1]
			lines = append(lines, line)
			continue
		}
		badBlock := false
		for _, token := range tokens[:len(tokens)-1] {
			if token == "{" || token == "}" {
				addIssue(lineNo, fmt.Sprintf("第 %d 行：一行只允许一条指令（块符号 { } 必须在行尾或独占一行）", lineNo))
				badBlock = true
				break
			}
		}
		if badBlock {
			continue
		}
		block := tokens[len(tokens)-1] == "{"
		if !block && tokens[len(tokens)-1] != ";" {
			addIssue(lineNo, fmt.Sprintf("第 %d 行：指令必须以 ; 或 { 结尾", lineNo))
			continue
		}
		name := tokens[0]
		args := tokens[1 : len(tokens)-1]
		context := migrateRewriteContext(stack)
		if context == 0 {
			addIssue(lineNo, fmt.Sprintf("第 %d 行：结构不合法（%s 未闭合）", lineNo, strings.Join(stack, ">")))
			continue
		}
		if reason := checkMigrateRewriteDirective(name, args, context, lineNo); reason != "" {
			addIssue(lineNo, reason)
			continue
		}
		if reason := checkMigrateRewritePaths(args, lineNo); reason != "" {
			addIssue(lineNo, reason)
			continue
		}
		rule := migrateRewriteRules[name]
		if rule.block {
			stack = append(stack, name)
		}
		lines = append(lines, line)
	}
	if len(stack) != 0 {
		addIssue(len(rawLines), "伪静态文本结构不合法："+strings.Join(stack, ">")+" 块未闭合")
	}
	for len(lines) > 0 && strings.TrimSpace(lines[0]) == "" {
		lines = lines[1:]
	}
	for len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) == "" {
		lines = lines[:len(lines)-1]
	}
	if len(lines) == 0 {
		return nil, issues
	}
	return lines, issues
}

// migrateRewriteContext 依据块栈推导当前行的上下文；未知嵌套返回 0。
func migrateRewriteContext(stack []string) int {
	switch len(stack) {
	case 0:
		return rwCtxServer
	case 1:
		if stack[0] == "location" {
			return rwCtxLocation
		}
	case 2:
		if stack[0] == "location" && stack[1] == "if" {
			return rwCtxIf
		}
	}
	return 0
}

// checkMigrateRewriteDirective 判指令是否放行、上下文是否合法、参数形状是否合规。
func checkMigrateRewriteDirective(name string, args []string, context, lineNo int) string {
	if reason, ok := migrateRewriteDenied[name]; ok {
		return fmt.Sprintf("第 %d 行：拒绝 %s —— %s", lineNo, name, reason)
	}
	for _, prefix := range migrateRewriteDeniedPrefixes {
		if strings.HasPrefix(name, prefix) {
			return fmt.Sprintf("第 %d 行：拒绝 %s —— %s* 指令族（可执行代码注入面）", lineNo, name, prefix)
		}
	}
	rule, ok := migrateRewriteRules[name]
	if !ok {
		return fmt.Sprintf("第 %d 行：%s 不在伪静态白名单内（只允许 location / if / rewrite / return / try_files）", lineNo, name)
	}
	if rule.contexts&context == 0 {
		return fmt.Sprintf("第 %d 行：%s 不允许出现在 %s 内（伪静态只支持 server 级 location/return、location 内 if/rewrite/return/try_files、if 内 rewrite）",
			lineNo, name, migrateRewriteContextName(context))
	}
	return rule.validate(args, lineNo)
}

// migrateRewriteContextName 返回上下文中文名（错误信息用）。
func migrateRewriteContextName(context int) string {
	switch context {
	case rwCtxServer:
		return "server"
	case rwCtxLocation:
		return "location"
	case rwCtxIf:
		return "if"
	default:
		return "未知上下文"
	}
}

// checkMigrateRewritePaths 拒绝绝对文件系统路径与路径穿越。
func checkMigrateRewritePaths(args []string, lineNo int) string {
	for _, arg := range args {
		if strings.Contains(arg, "..") {
			return fmt.Sprintf("第 %d 行：参数 %q 含路径穿越（..），已拒绝", lineNo, arg)
		}
		if migrateRewriteFSRootPattern.MatchString(arg) {
			return fmt.Sprintf("第 %d 行：参数 %q 是绝对文件系统路径，伪静态只允许 URI（以 / 开头的站点内路径）", lineNo, arg)
		}
	}
	return ""
}

func validateMigrateLocationArgs(args []string, lineNo int) string {
	if len(args) == 0 || len(args) > 2 {
		return fmt.Sprintf("第 %d 行：location 应为 [修饰符] <path|regex>", lineNo)
	}
	if len(args) == 1 {
		return checkMigrateLocationPath(args[0], lineNo)
	}
	switch args[0] {
	case "=", "^~":
		return checkMigrateLocationPath(args[1], lineNo)
	case "~", "~*":
		if utf8.RuneCountInString(args[1]) > 256 {
			return fmt.Sprintf("第 %d 行：location 正则超过 256 字符", lineNo)
		}
		if !migrateRewriteTokenPattern.MatchString(args[1]) {
			return fmt.Sprintf("第 %d 行：location 正则含非法字符 %q", lineNo, args[1])
		}
		return ""
	default:
		return fmt.Sprintf("第 %d 行：location 修饰符 %q 不在 {=, ^~, ~, ~*} 内", lineNo, args[0])
	}
}

func checkMigrateLocationPath(value string, lineNo int) string {
	if !strings.HasPrefix(value, "/") {
		return fmt.Sprintf("第 %d 行：location 路径必须以 / 开头：%q", lineNo, value)
	}
	if !migrateRewriteURIPattern.MatchString(value) {
		return fmt.Sprintf("第 %d 行：location 路径含非法字符：%q", lineNo, value)
	}
	return ""
}

func validateMigrateIfArgs(args []string, lineNo int) string {
	if len(args) != 2 || args[0] != "(!-e" || args[1] != "$request_filename)" {
		return fmt.Sprintf(`第 %d 行：if 条件只允许未加引号的两个 token "(!-e" + "$request_filename)"（当前 %d 项：%q）`,
			lineNo, len(args), args)
	}
	return ""
}

func validateMigrateReturnArgs(args []string, lineNo int) string {
	if len(args) == 0 || len(args) > 2 {
		return fmt.Sprintf("第 %d 行：return 参数应为 <code> [target]", lineNo)
	}
	if !migrateRewriteStatusPattern.MatchString(args[0]) {
		return fmt.Sprintf("第 %d 行：return 状态码 %q 不是三位数字", lineNo, args[0])
	}
	if len(args) == 1 {
		if code := args[0]; code[0] != '4' && code[0] != '5' {
			return fmt.Sprintf("第 %d 行：单参数 return 只允许 4xx/5xx（跳转必须给目标）", lineNo)
		}
		return ""
	}
	switch args[0] {
	case "301", "302", "303", "307", "308":
	default:
		return fmt.Sprintf("第 %d 行：带目标的 return 只允许 301/302/303/307/308", lineNo)
	}
	target := args[1]
	if !strings.HasPrefix(target, "http://") && !strings.HasPrefix(target, "https://") &&
		!strings.HasPrefix(target, "$scheme://") && !strings.HasPrefix(target, "/") {
		return fmt.Sprintf("第 %d 行：跳转目标必须以 http(s)://、$scheme:// 或 / 开头：%q", lineNo, target)
	}
	if !migrateRewriteTokenPattern.MatchString(target) {
		return fmt.Sprintf("第 %d 行：跳转目标含非法字符：%q", lineNo, target)
	}
	return ""
}

func validateMigrateRewriteArgs(args []string, lineNo int) string {
	if len(args) < 2 || len(args) > 3 {
		return fmt.Sprintf("第 %d 行：rewrite 参数应为 <regex> <replacement> [flag]", lineNo)
	}
	if utf8.RuneCountInString(args[0]) > 256 {
		return fmt.Sprintf("第 %d 行：rewrite 正则超过 256 字符", lineNo)
	}
	if !migrateRewriteTokenPattern.MatchString(args[0]) {
		return fmt.Sprintf("第 %d 行：rewrite 正则含非法字符：%q", lineNo, args[0])
	}
	replacement := args[1]
	if !strings.HasPrefix(replacement, "/") && !strings.HasPrefix(replacement, "$") &&
		!strings.HasPrefix(replacement, "http://") && !strings.HasPrefix(replacement, "https://") {
		return fmt.Sprintf("第 %d 行：rewrite 目标必须以 /、$ 或 http(s):// 开头：%q", lineNo, replacement)
	}
	if !migrateRewriteTokenPattern.MatchString(replacement) {
		return fmt.Sprintf("第 %d 行：rewrite 目标含非法字符：%q", lineNo, replacement)
	}
	if len(args) == 3 {
		switch args[2] {
		case "last", "break", "redirect", "permanent":
		default:
			return fmt.Sprintf("第 %d 行：rewrite flag %q 不在 {last, break, redirect, permanent} 内", lineNo, args[2])
		}
	}
	return ""
}

func validateMigrateTryFilesArgs(args []string, lineNo int) string {
	if len(args) == 0 || len(args) > 16 {
		return fmt.Sprintf("第 %d 行：try_files 参数应为 1–16 个候选", lineNo)
	}
	for _, candidate := range args {
		switch {
		case candidate == "$uri" || candidate == "$uri/" || candidate == "$uri/index.html":
			continue
		case strings.HasPrefix(candidate, "="):
			code := strings.TrimPrefix(candidate, "=")
			if !migrateRewriteStatusPattern.MatchString(code) || (code[0] != '4' && code[0] != '5') {
				return fmt.Sprintf("第 %d 行：try_files fallback %q 必须是 4xx/5xx 三位状态码", lineNo, candidate)
			}
		case strings.HasPrefix(candidate, "/"):
			if !migrateRewriteURIPattern.MatchString(candidate) {
				return fmt.Sprintf("第 %d 行：try_files 候选 %q 含非法字符", lineNo, candidate)
			}
		default:
			return fmt.Sprintf("第 %d 行：try_files 候选 %q 既不是 $uri 形式、也不是 /URI 或 =状态码", lineNo, candidate)
		}
	}
	return ""
}

// tokenizeMigrateRewriteLine 与 site 插件 tokenizeCustomRewriteLine（以及内核 tokenizer）
// 同口径：`#` 只允许出现在 token 起点；引号只能包住整个 token；`${}` 不支持；
// `{` / `}` 只在 token 起点是块符号。
func tokenizeMigrateRewriteLine(line string, lineNo int) ([]string, string) {
	var tokens []string
	var current strings.Builder
	var quote rune
	flush := func() {
		if current.Len() == 0 {
			return
		}
		tokens = append(tokens, current.String())
		current.Reset()
	}
	runes := []rune(line)
	for index := 0; index < len(runes); index++ {
		r := runes[index]
		if quote != 0 {
			if r == quote {
				quote = 0
				continue
			}
			current.WriteRune(r)
			continue
		}
		switch r {
		case '"', '\'':
			if current.Len() > 0 {
				return nil, fmt.Sprintf("第 %d 行：未加引号的 token 中出现引号（nginx 内核解析会直接报错，请把整个参数加引号）", lineNo)
			}
			quote = r
		case '#':
			if current.Len() == 0 {
				flush()
				return tokens, ""
			}
			return nil, fmt.Sprintf("第 %d 行：# 只能出现在 token 起点（注释必须独占一行；URI 里的 # 需加引号）", lineNo)
		case ' ', '\t':
			flush()
		case ';':
			flush()
			tokens = append(tokens, ";")
		case '{', '}':
			if current.Len() == 0 {
				tokens = append(tokens, string(r))
				continue
			}
			return nil, fmt.Sprintf("第 %d 行：块符号 %q 不能出现在 token 中间（正则量词 {2,3} 请改写；nginx 内核解析同样不接受）",
				lineNo, string(r))
		case '$':
			if index+1 < len(runes) && runes[index+1] == '{' {
				return nil, fmt.Sprintf("第 %d 行：不支持 ${} 复合变量写法（nginx 内核解析不支持，请用 $name）", lineNo)
			}
			current.WriteRune(r)
		default:
			current.WriteRune(r)
		}
	}
	if quote != 0 {
		return nil, fmt.Sprintf("第 %d 行：引号未闭合", lineNo)
	}
	flush()
	return tokens, ""
}
