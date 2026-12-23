package httpapi

import (
	"context"
	"encoding/json"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// PluginWeb 是 info.json 的 web 段对外 DTO（FRONTEND §4.2）。
//
// 只暴露桥建帧所需的最小字段；G-24：显式类型，不用 any/object。
// 前端 fail-closed 依赖 entry 为字符串：无 web 段时 PluginStatus.Web 为 nil（JSON 省略）。
type PluginWeb struct {
	// Entry iframe 文档加载的 ES module 入口（相对包根、.js 结尾）。
	Entry string `json:"entry"`
	// Styles 由 iframe 文档自行加载的样式文件（相对包根），≤5 项。
	Styles []string `json:"styles,omitempty"`
}

// PluginStatus 是插件列表/启停响应的单插件视图。
//
// state 是运行期实际状态（ready/starting/stopped/failed），desired 是持久化的
// 期望状态（enabled/disabled）；两者分开表达，避免前端把"想开"误读成"已就绪"。
type PluginStatus struct {
	// ID 插件 id。
	ID string `json:"id"`
	// Name 展示名。
	Name string `json:"name"`
	// Version 已安装版本。
	Version string `json:"version"`
	// LatestVersion 已验签索引中的版本；索引未收录该插件时为空。
	// 与 Version 一样是原始数据，由装配层从索引对齐填入，内核不做升级策略判断。
	LatestVersion string `json:"latest_version,omitempty"`
	// LatestSHA256 索引声明的包摘要（64 位小写 hex），仅用于展示与核对。
	LatestSHA256 string `json:"latest_sha256,omitempty"`
	// UpdateAvailable 已装版本与索引版本不一致（纯数据对齐，不判方向、不判策略）。
	// 是否"可升级/索引未收录"由前端按语义化版本比较决定。
	UpdateAvailable bool `json:"update_available"`
	// Lifecycle 生命周期（resident/lazy/oneshot）。
	Lifecycle string `json:"lifecycle"`
	// DepthLevel 深度等级（production/basic）。
	DepthLevel string `json:"depth_level"`
	// State 运行期实际状态。
	State string `json:"state"`
	// Desired 持久化期望状态。
	Desired string `json:"desired"`
	// Restarts 重启计数（历史累计水位，只增不减；与 crashes 分开，口径见 ADR-0071 §7.3）。
	Restarts int `json:"restarts"`
	// Crashes 崩溃累计次数：仅 ready 状态下的进程意外退出计入；主动 Stop、
	// 启动期失败均不计（与 Restarts 分开，ADR-0071 §7.3）。由装配层从
	// supervisor.View.Crashes 填入；未登记运行视图时为 0。纯追加字段，
	// 旧客户端忽略即可，restarts 字段名与语义不变。
	Crashes int `json:"crashes"`
	// PID 插件进程号；未运行时为 0。
	PID int `json:"pid"`
	// Enabled 是否已在 registry 置为 enabled。
	Enabled bool `json:"enabled"`
	// Web 插件前端清单段（info.json 的 web）；无 web 段时为 nil（JSON 省略，前端 fail-closed）。
	Web *PluginWeb `json:"web,omitempty"`
	// GrantedCapabilities 已授予能力集（来源 plugins bucket 的 granted_capabilities 记录；
	// 存量库无记录时回退 manifest 声明，默认为放行）。
	GrantedCapabilities []string `json:"granted_capabilities,omitempty"`
	// GrantedBy 授予来源：install:auto / upgrade:auto / enable:<subject> / legacy:backfill。
	GrantedBy string `json:"granted_by,omitempty"`
	// GrantedAt 授予时间（RFC3339 UTC）。
	GrantedAt string `json:"granted_at,omitempty"`
	// PendingCapabilities 升级新增、尚未被显式启用确认的能力；非空即面板告警信号。
	PendingCapabilities []string `json:"pending_capabilities,omitempty"`
	// MethodCapabilities 方法级能力覆盖（来源 manifest method_capabilities）；nil 表示未声明。
	// 键为完整方法名 `<id>.<action>`，值为 6 项特权能力之一。
	MethodCapabilities map[string]string `json:"method_capabilities,omitempty"`
	// RequiresRoot 声明插件是否需要宿主 root 权限（ADR-0018）。
	RequiresRoot bool `json:"requires_root,omitempty"`
	// RootActions 是插件声明的固定 argv 提权动作（启用确认与 UI 展示用）。
	RootActions []pluginapi.RootAction `json:"root_actions,omitempty"`
}

// SupervisorStats 是 /api/v1/system/info 的 supervisor 统计。
type SupervisorStats struct {
	// Resident 当前有进程的 resident 插件数（ready/starting/draining）；活跃 lazy 不计入。
	Resident int `json:"resident"`
	// Restarts 全部插件重启计数之和。
	Restarts int `json:"restarts"`
	// ResidentMax 是 resident 插件独占配额上限（默认 2，见 resources.resident_max）。
	ResidentMax int `json:"resident_max"`
	// LazySlots 是当前 resident 之外仍可供 lazy 使用的槽位数（max_slots − resident）。
	LazySlots int `json:"lazy_slots"`
}

// DemotionInfo 是 /api/v1/system/info 的插件降权状态（ADR-0018）。
//
// 非 root 内核是合法形态（显式降级），但必须在接口里明说「未生效」：只打一条
// WARN 日志不算告知，产品定位的「插件低权运行」会变成用户看不见的空话。
type DemotionInfo struct {
	// Enabled 为 true 表示插件进程确实以 kore-<id> 运行。
	Enabled bool `json:"enabled"`
	// KernelUID 是判定依据：内核进程的有效 uid。
	KernelUID int `json:"kernel_uid"`
	// Reason 是结论与可操作提示（未生效时说明如何生效）。
	Reason string `json:"reason"`
}

// DemotionReporter 是装配层可选实现：回报插件降权是否生效。
//
// 未实现时 /system/info 的 demotion 段保持 enabled=false 且 reason 说明
// 「装配层未回报」，不假装已降权。
type DemotionReporter interface {
	// Demotion 返回当前内核的降权结论。
	Demotion() DemotionInfo
}

// PanelInfo 是 /api/v1/system/info 的面板入口投影（ADR-0081 S3）。
//
// 主壳据此决定是否显示顶栏「面板」入口、以及是否提示「默认入口是面板但不可用」。
// 纯读投影：不暴露插件目录、文件清单或允许列表本身。
type PanelInfo struct {
	// DefaultEntry 是配置 panel.default_entry 的生效值（shell / panel）。
	DefaultEntry string `json:"default_entry"`
	// EntryURL 是当前可用的面板入口；空串 = 未安装 / 未启用 / 未允许 / 无入口文件。
	EntryURL string `json:"entry_url"`
}

// metricsBody 是 GET /api/v1/system/metrics 的成功响应体。
//
// 字段名即前端契约（web/monitor.js），全部为显式标量（G-24，无 any/object）。
type metricsBody struct {
	// CPUPercent 是自上次采样以来的整机 CPU 占用（0–100）。
	CPUPercent float64 `json:"cpu_pct"`
	// RSSKiB 是主壳常驻内存（KiB）。
	RSSKiB uint64 `json:"rss_kib"`
	// DiskUsedKiB 是状态目录所在文件系统已用容量（KiB）。
	DiskUsedKiB uint64 `json:"disk_used_kib"`
	// DiskTotalKiB 是状态目录所在文件系统总容量（KiB）。
	DiskTotalKiB uint64 `json:"disk_total_kib"`
	// Load1 是 1 分钟系统平均负载。
	Load1 float64 `json:"load1"`
	// Goroutines 是当前活跃 goroutine 数。
	Goroutines int `json:"goroutines"`
	// FDs 是当前打开的文件描述符数。
	FDs int `json:"fds"`
	// UptimeSec 是主壳进程运行秒数。
	UptimeSec uint64 `json:"uptime_sec"`
}

// RootActionLookup 是装配层可选实现的 root_actions 查询（ADR-0018）。
// 未实现时 root-action 端点回 501，不假装成功。
type RootActionLookup interface {
	// RootAction 返回插件清单里指定 id 的动作；未声明时第二返回值为 false。
	RootAction(ctx context.Context, pluginID, actionID string) (pluginapi.RootAction, bool, error)
}

// PluginCapabilityLookup 是装配层可选实现的「插件声明能力」只读查询。
//
// 返回 info.json 的 capabilities（Manifest.Capabilities 原样）；插件未安装时
// 第二返回值为 false。实现方只读内存清单，不解释能力语义（G-01）。
// 未实现时 httpapi 回退到 Backend.Plugin 的 GrantedCapabilities（与清单同源）。
type PluginCapabilityLookup interface {
	// PluginCapabilities 返回目标插件声明的能力集；未安装返回 known=false。
	PluginCapabilities(ctx context.Context, id string) ([]string, bool, error)
}

// CapabilityGrantConfirmer 是装配层可选实现的「启用即确认授予」动作（SECURITY §5.1）。
//
// 未实现时启用不追加确认动作：授予记录由安装/升级路径写入，httpapi 不伪造确认。
// 实现方负责写授予记录（清空升级新增的待确认项）并落审计。
type CapabilityGrantConfirmer interface {
	// ConfirmCapabilities 确认目标插件当前授予记录；subject 为操作者账号。
	ConfirmCapabilities(ctx context.Context, id, subject string) error
}

// PluginMethodCapabilityLookup 是装配层可选实现的「方法级能力」只读查询。
//
// 返回 info.json 的 method_capabilities 原样（完整方法名 → 6 项特权能力之一）；
// 插件未安装时第二返回值为 false。实现方只读内存清单，不解释能力语义（G-01）。
// 未实现时 httpapi 回退 Backend.Plugin 的 PluginStatus.MethodCapabilities。
type PluginMethodCapabilityLookup interface {
	// PluginMethodCapabilities 返回目标插件的方法级能力表；未安装返回 known=false。
	PluginMethodCapabilities(ctx context.Context, id string) (map[string]string, bool, error)
}

// Backend 是 httpapi 对装配层（cmd/kored）的最小依赖。
//
// 薄壳边界：httpapi 不直接读 bbolt、不直接 exec 进程，只通过本接口驱动
// registry/supervisor/bus；错误一律以 *pluginapi.Error 透传，由 HTTP 层映射状态码。
type Backend interface {
	// Plugins 返回全部已登记插件的视图（按 id 升序）。
	Plugins(ctx context.Context) ([]PluginStatus, error)
	// Plugin 返回单个插件视图；未安装时第二返回值为 false。
	Plugin(ctx context.Context, id string) (PluginStatus, bool, error)
	// Enable 启用插件并拉起进程（幂等）。
	Enable(ctx context.Context, id string) error
	// Disable 停止进程并退回 installed（幂等）。
	Disable(ctx context.Context, id string) error
	// Invoke 经 bus 转发一次方法调用；params 为插件方法参数原始 JSON。
	Invoke(ctx context.Context, plugin, method string, params json.RawMessage, reqID string) (json.RawMessage, error)
	// Stats 返回 supervisor 统计。
	Stats(ctx context.Context) (SupervisorStats, error)
}

// PathsInfo 是 /api/v1/system/info 暴露的运行期目录视图。
//
// 全部为配置加载阶段归一化后的绝对路径：排查"插件二进制找不到"这类问题时，
// 调用方不必再猜进程当前工作目录。
type PathsInfo struct {
	// StateDir 状态目录。
	StateDir string `json:"state_dir"`
	// RunDir 运行目录（socket 与锁）。
	RunDir string `json:"run_dir"`
	// LogDir 日志目录。
	LogDir string `json:"log_dir"`
	// IndexDir 本地插件索引目录。
	IndexDir string `json:"index_dir"`
	// PluginDir 插件解包目录。
	PluginDir string `json:"plugin_dir"`
}
