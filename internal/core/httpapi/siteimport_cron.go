package httpapi

// 计划任务迁移：只读解析宝塔 / 1Panel 的任务库（竞品清单条目 7 的定时任务面）。
//
// 分层（P2 架构）：
//   - 内核 = 特权只读宿主适配：探测面板任务库位置、读源库字节、检查 WAL；
//   - cron 插件 = 业务语义：SQLite 页解析、面板周期映射、任务规范化与风险标注
//     （cron.import.parse）。
//
// 设计红线：
//   - 只读：仅 os.Stat / ReadFile，不打开写、不触发 WAL 检查点；
//   - 不执行命令：任务里的 Command 原样展示，只打风险标签，不解析口令值（G-30）；
//   - G-02：内核不引入 sqlite 依赖，页解析在插件侧完成；内核只搬运字节。

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// cronImportPluginID 是计划任务迁移解析的提供方。
const cronImportPluginID = "cron"

// cronImportMaxTransferBytes 是单次传给插件的源库字节上限（base64 + JSON 后仍在 8 MiB 帧内）。
const cronImportMaxTransferBytes = 5 << 20

// ── 面板定义：任务库在哪（宿主路径属于内核的特权只读知识）─────────────────

// cronImportPanelDef 是一个源面板的任务库位置与表名候选。
type cronImportPanelDef struct {
	ID    string
	Label string
	// Base 是面板默认安装根目录（root 为空时用它）。
	Base string
	// RelDBs 是相对 Base 的数据库候选（按优先顺序探测）。
	RelDBs []string
	// Tables 仅用于给用户展示「尝试过哪些表」；实际表解析在 cron 插件。
	Tables []string
	// Note 是未检测到时的提示（说清面板装在哪）。
	Note string
}

var cronImportPanels = []cronImportPanelDef{
	{
		ID: "bt", Label: "宝塔面板", Base: "/www/server/panel",
		RelDBs: []string{"data/db/crontab.db", "db/crontab.db", "crontab.db", "data/default.db", "default.db"},
		Tables: []string{"crontab"},
		Note:   "宝塔的任务库在 /www/server/panel/data/db/crontab.db（老版本在 data/default.db 的 crontab 表）；本机没有说明未装宝塔或装在自定义位置",
	},
	{
		ID: "1panel", Label: "1Panel", Base: "/opt/1panel",
		RelDBs: []string{"db/1Panel.db", "db/1panel.db", "1Panel.db"},
		Tables: []string{"cronjobs", "crons", "cron_jobs", "cronjob"},
		Note:   "1Panel 的任务库在 /opt/1panel/db/1Panel.db 的 cronjobs 表；本机没有说明未装 1Panel 或装在自定义位置",
	},
}

// cronImportSource 是一个源面板任务库的探测结果（显式 DTO，G-24）。
type cronImportSource struct {
	Panel     string `json:"panel"`
	Label     string `json:"label"`
	DBPath    string `json:"db_path"`
	Table     string `json:"table"`
	Available bool   `json:"available"`
	Note      string `json:"note"`
}

// resolveCronImportDB 返回第一个存在的数据库路径与提示。
// root 为空 → 用面板默认根；root 是文件 → 直接用它；root 是目录 → 当面板根目录拼候选。
func resolveCronImportDB(root string, def cronImportPanelDef) (dbPath string, note string) {
	if root != "" {
		if info, err := os.Stat(root); err == nil && !info.IsDir() {
			return root, ""
		}
	}
	base := root
	if base == "" {
		base = def.Base
	}
	for _, rel := range def.RelDBs {
		candidate := filepath.Join(base, filepath.FromSlash(rel))
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, ""
		}
	}
	return "", def.Note
}

// detectCronImportSources 探测本机（或给定根目录下）有哪些源面板任务库可用。
func detectCronImportSources(root string) []cronImportSource {
	out := make([]cronImportSource, 0, len(cronImportPanels))
	for _, def := range cronImportPanels {
		dbPath, note := resolveCronImportDB(root, def)
		src := cronImportSource{Panel: def.ID, Label: def.Label, DBPath: dbPath, Note: note}
		if dbPath != "" {
			src.Available = true
			src.Note = "已找到任务库，可直接只读解析"
		}
		out = append(out, src)
	}
	return out
}

// ── 任务 DTO ──────────────────────────────────────────────────────────────

// cronImportTask 是一个可预览的任务（显式 DTO，G-24）。
// Command 是**原样**命令（这条任务在源面板上执行什么就展示什么）；
// 口令类参数只标注风险，不改写、不解析取值（G-30）。
type cronImportTask struct {
	ID            string   `json:"id"`
	Panel         string   `json:"panel"`
	PanelLabel    string   `json:"panel_label"`
	SourceDB      string   `json:"source_db"`
	Name          string   `json:"name"`
	Command       string   `json:"command"`
	Schedule      string   `json:"schedule"`
	ScheduleOK    bool     `json:"schedule_ok"`
	ScheduleText  string   `json:"schedule_text"`
	ScheduleNote  string   `json:"schedule_note"`
	Enabled       bool     `json:"enabled"`
	LogPolicy     string   `json:"log_policy"`
	LogNote       string   `json:"log_note"`
	Risks         []string `json:"risks"`
	Importable    bool     `json:"importable"`
	Reason        string   `json:"reason"`
	Hint          string   `json:"hint"`
	Duplicate     bool     `json:"duplicate"`
	DuplicateNote string   `json:"duplicate_note"`
}

// cronImportPreviewBody 是预览响应（显式 DTO，G-24）。
type cronImportPreviewBody struct {
	Panel         string             `json:"panel"`
	PanelLabel    string             `json:"panel_label"`
	SourceDB      string             `json:"source_db"`
	Total         int                `json:"total"`
	Importable    int                `json:"importable"`
	Partial       bool               `json:"partial"`
	Tasks         []cronImportTask   `json:"tasks"`
	Warnings      []string           `json:"warnings"`
	Detected      []cronImportSource `json:"detected"`
	Note          string             `json:"note"`
	CronReady     bool               `json:"cron_ready"`
	CronNote      string             `json:"cron_note"`
	ExistingCount int                `json:"existing_count"`
}

// cronImportScan 是一次只读扫描的结果（内部结构，供预览与 apply 共用）。
type cronImportScan struct {
	Panel      string
	PanelLabel string
	SourceDB   string
	Tasks      []cronImportTask
	Warnings   []string
	Note       string
	Partial    bool
}

// ── 与 cron 插件的方法级契约（显式字段，G-24）───────────────────────────

// cronImportParseParams 是 cron.import.parse 的入参（源库原始字节）。
type cronImportParseParams struct {
	Panel        string `json:"panel"`
	SourceDB     string `json:"source_db"`
	SQLiteBase64 string `json:"sqlite_base64"`
}

// cronImportParseResult 是 cron.import.parse 的结果。
type cronImportParseResult struct {
	Found    bool             `json:"found"`
	Table    string           `json:"table"`
	Tasks    []cronImportTask `json:"tasks"`
	Warnings []string         `json:"warnings"`
	Note     string           `json:"note"`
	Partial  bool             `json:"partial"`
}

// scanCronImport 定位任务库 → 读字节 → 交 cron 插件解析；不对任务做去重标记（apply 时按实测 crontab）。
//
// root 既可以是面板根目录，也可以直接是数据库文件；panel=auto 时按面板候选顺序试到
// 第一张能读到的任务表为止（用户把任务库路径直接粘进来也能用）。
func (s *Server) scanCronImport(ctx context.Context, root, panel, reqID string) cronImportScan {
	out := cronImportScan{Tasks: []cronImportTask{}, Warnings: []string{}}
	var tried []string
	for _, def := range cronImportPanels {
		if panel != "" && panel != "auto" && panel != def.ID {
			continue
		}
		dbPath, note := resolveCronImportDB(root, def)
		if dbPath == "" {
			if root == "" && note != "" {
				tried = append(tried, confNoteOfPanel(def))
			}
			continue
		}
		info, err := os.Stat(dbPath)
		if err != nil {
			tried = append(tried, dbPath+"："+err.Error())
			continue
		}
		if info.Size() > cronImportMaxTransferBytes {
			tried = append(tried, fmt.Sprintf("%s：数据库 %d 字节超过单次解析上限 %d 字节",
				dbPath, info.Size(), cronImportMaxTransferBytes))
			continue
		}
		raw, err := os.ReadFile(dbPath)
		if err != nil {
			tried = append(tried, dbPath+"："+err.Error())
			continue
		}
		result, err := s.callCronImportParse(ctx, def.ID, dbPath, raw, reqID)
		if err != nil {
			tried = append(tried, dbPath+"："+err.Error())
			continue
		}
		if !result.Found {
			tried = append(tried, result.Note)
			continue
		}
		out.Panel, out.PanelLabel, out.SourceDB = def.ID, def.Label, dbPath
		out.Warnings = append(out.Warnings, cronWALWarning(dbPath))
		out.Warnings = append(out.Warnings, result.Warnings...)
		out.Tasks = result.Tasks
		out.Partial = result.Partial
		out.Note = result.Note
		return out
	}
	out.Panel = "none"
	out.PanelLabel = "未检测到"
	if len(tried) > 0 {
		out.Warnings = append(out.Warnings, "探测记录："+strings.Join(tried, "；"))
	}
	out.Note = "本机没有发现宝塔面板或 1Panel 的任务库。若面板装在自定义位置，" +
		"可以把面板根目录（宝塔 /www/server/panel，1Panel /opt/1panel）或数据库文件路径填进来。"
	return out
}

// callCronImportParse 把源库字节（base64）交给 cron 插件解析。
func (s *Server) callCronImportParse(ctx context.Context, panel, dbPath string, raw []byte, reqID string) (cronImportParseResult, error) {
	out := cronImportParseResult{Tasks: []cronImportTask{}, Warnings: []string{}}
	params := cronImportParseParams{
		Panel: panel, SourceDB: dbPath, SQLiteBase64: base64.StdEncoding.EncodeToString(raw),
	}
	result, err := s.invokeCronPlugin(ctx, cronImportPluginID+".import.parse", params, reqID)
	if err != nil {
		return out, err
	}
	if len(result) > 0 {
		if err := json.Unmarshal(result, &out); err != nil {
			return out, fmt.Errorf("解析 cron.import.parse 结果失败：%w", err)
		}
	}
	if out.Tasks == nil {
		out.Tasks = []cronImportTask{}
	}
	if out.Warnings == nil {
		out.Warnings = []string{}
	}
	return out, nil
}

// invokeCronPlugin 经 Backend.Invoke 走受控通道调用 cron 插件方法。
func (s *Server) invokeCronPlugin(ctx context.Context, method string, params any, reqID string) (json.RawMessage, error) {
	if s.opts.Backend == nil {
		return nil, fmt.Errorf("插件后端未装配")
	}
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, fmt.Errorf("参数编码失败：%w", err)
	}
	return s.opts.Backend.Invoke(ctx, cronImportPluginID, method, json.RawMessage(raw), reqID)
}

// confNoteOfPanel 给未检测到的面板一句提示。
func confNoteOfPanel(def cronImportPanelDef) string {
	return def.Label + "：" + def.Note
}

// cronWALWarning 检查源库是否有未合并的 WAL：只读打开不会回放 WAL，
// 最近写入的任务可能读不到，必须如实告诉用户。
func cronWALWarning(dbPath string) string {
	if !strings.HasSuffix(strings.ToLower(dbPath), ".db") {
		return ""
	}
	info, err := os.Stat(dbPath + "-wal")
	if err != nil || info.Size() == 0 {
		return ""
	}
	return "源数据库有未合并的 WAL 文件（" + dbPath + "-wal）：最近写入的任务可能读不到；" +
		"本页只读、不会触发检查点，请先在面板里正常停一次或等它自己合并后再扫"
}

// cronJoinNote 拼接两条说明（空串忽略）。
func cronJoinNote(a, b string) string {
	switch {
	case a == "":
		return b
	case b == "":
		return a
	}
	return a + "；" + b
}
