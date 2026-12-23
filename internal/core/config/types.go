package config

import (
	"path/filepath"
	"time"
)

// Server 是 HTTP / UDS 入口配置。
type Server struct {
	// Addr 是可选 TCP 监听地址；空表示只监听 UDS。
	Addr string
	// Socket 是主壳 UDS 路径。
	Socket string
	// TLS 是 TLS 开关；MVP 固定 false。
	TLS bool
}

// Auth 是单管理员鉴权配置。
type Auth struct {
	// AdminUsername 是单管理员账号标识符（ADR-0057，默认 admin）。
	// 不是秘密、不进 state.db；v1 不可经 UI 修改，缺失/空由解析层归一为 admin。
	AdminUsername string
	// AdminPasswordHash 是 PBKDF2 存储串；空表示首启 bootstrap。
	AdminPasswordHash string
	// SessionTTL 是会话滑动过期时长。
	SessionTTL time.Duration
	// CookieSecure 取 auto / true / false。
	CookieSecure string
	// Initialized 表示是否已完成首启口令生成。
	Initialized bool
	// MustChangePassword 是单管理员一次性状态机（ADR-0055）：true 时首登
	// 只放行改密/登出/静态壳，其余 /api/v1/* 403；改密成功后清标志。
	// 与 admin_password_hash 同文件、同原子写，并随 SIGHUP 热更。
	MustChangePassword bool
}

// Paths 是运行期目录。
type Paths struct {
	// StateDir 是状态目录（单文件 bbolt 落点）。
	StateDir string
	// LogDir 是日志目录。
	LogDir string
	// RunDir 是运行目录（socket 与锁）。
	RunDir string
	// PluginDir 是插件解包目录；空表示由 state_dir 派生为 <state_dir>/plugins。
	PluginDir string
	// IndexDir 是本地插件索引目录（plugins.json + plugins.json.sig）。
	IndexDir string
}

// Rotate 是日志轮转阈值。
type Rotate struct {
	// MaxSizeMB 是单文件轮转阈值（MiB）。
	MaxSizeMB int
	// MaxBackups 是保留份数。
	MaxBackups int
}

// Log 是日志配置。
type Log struct {
	// Level 取 debug / info / warn / error。
	Level string
	// Rotate 是轮转阈值。
	Rotate Rotate
}

// Defaults 是插件未声明资源时的兜底值。
type Defaults struct {
	// MemoryMB 是内存上限（MiB）。
	MemoryMB int
	// CPUQuota 是单核百分比配额串，如 "50%"。
	CPUQuota string
	// PidsMax 是进程数上限。
	PidsMax int
}

// Resources 是资源限额配置。
type Resources struct {
	// Defaults 是插件缺省资源。
	Defaults Defaults
	// Enforce 为 false 时只监控不写限额。
	Enforce bool
	// ResidentMax 是 resident 插件独占配额上限（默认 2，范围 1–3）。
	// 等于 max_slots（3）表示放弃槽位保护，仅排障时使用。
	ResidentMax int
}

// Plugins 是插件安装与启动配置。
//
// plugins.allow_unsigned 已随 ADR-0063 退役：解析器仍识别该键（旧配置不会被当成
// 未知字段），但只发 WARN「已退役、不生效」；配置结构不再保留该字段，安装链路也不读取。
type Plugins struct {
	// Autostart 是启动时按序拉起的插件 id。
	Autostart []string
}

// 面板默认入口取值（panel.default_entry，ADR-0081 S3）。
const (
	// PanelEntryShell 是默认值：GET / 始终返回内嵌主壳。
	PanelEntryShell = "shell"
	// PanelEntryPanel 让 GET / 在面板入口可用时 302 到面板；主壳路由不删除。
	PanelEntryPanel = "panel"
)

// Panel 是面板插件托管配置（ADR-0081）。
type Panel struct {
	// WebPluginIDs 是允许内核托管 web/ 前端资产的面板插件 id 显式允许列表。
	// 默认空 = /plugin-assets/ 对任何插件都不开放；只对显式列出的面板插件开放，
	// 不对所有声明 web 段的插件开放（ADR-0081 Q2）。
	WebPluginIDs []string
	// DefaultEntry 是 Web 根入口的默认指向（ADR-0081 S3）：shell（默认）= 主壳；
	// panel = 面板入口可用时 GET / 302 到面板，不可用时回退主壳并在页面提示。
	// 只影响 GET / 的跳转，不删除主壳路由。冷字段：需重启生效。
	DefaultEntry string
}

// Store 是软件商店（market）配置。
//
// 与已退役的 `plugins.allow_unsigned`（插件包签名，ADR-0063）语义不同：本字段管索引级
// ed25519 签名（M2），默认零值 false；禁止在 Default() 中显式放行，须显式配置并写 WARN 审计。
type Store struct {
	// AllowUnsigned 为 true 时允许未签名/验签失败的索引（仅显式配置）。
	AllowUnsigned bool
}

// Backup 是旧版本备份份数与磁盘上限（ADR-0059 §3.5 / U6）。
//
// 只约束 <install> 内的版本目录；清理保底 1 份可回滚版本（market 层执行）。
// 份数与上限均可配：默认 keep_count=2、max_disk_bytes=256 MiB（见 defaultBackup*）。
type Backup struct {
	// KeepCount 是保留的旧版本份数上限（含当前版本之外的可回滚版本）。
	// 默认 2；范围 1–10，清理层还会强制保底至少 1 份可回滚版本。
	KeepCount int
	// MaxDiskBytes 是旧版本目录合计字节上限；超限触发清理最旧版本。
	// 默认 256 MiB；范围 1 MiB–1 GiB。
	MaxDiskBytes int64
}

// defaultBackupKeepCount / defaultBackupMaxDiskBytes 是 backup.* 的保守默认。
//
// 推导：G-03 单插件解压硬上限 128 MiB × keep_count 默认 2 = 256 MiB；
// 对应 ADR-0059 §3.5「按 G-03 预算比例取保守值」的量级，不会因默认配置
// 无限增长挤占安装目录磁盘。默认值只用于未配置场景，用户可显式调大。
const (
	defaultBackupKeepCount    = 2
	defaultBackupMaxDiskBytes = 256 * 1024 * 1024 // 256 MiB
)

// Audit 是审计写入面与保留策略配置。
type Audit struct {
	// InvokeAll 为 true 时审计全部 invoke（含只读方法），用于调试；
	// 默认 false 只审计需要 admin 能力的写/管理类方法，避免日志爆炸。
	InvokeAll bool
	// Retention 是审计记录保留期（audit.retention，默认 90 天）；
	// 由 scheduler 内置任务 builtin-audit-clean 按龄删除（DATA-MODEL §11）。
	Retention time.Duration
	// CleanEnabled 为 false 时不注册按龄清理内置任务（audit.clean_enabled）。
	CleanEnabled bool
	// CleanInterval 是清理周期（audit.clean_interval，默认 6h）。
	CleanInterval time.Duration
	// CleanBatch 是单次清理删除上限（audit.clean_batch，默认 1000）。
	CleanBatch int
	// MaxRecords 是审计记录数硬上限（audit.max_records，默认 100000）。
	// 超过后由内置清理任务从最旧端删除（配合按龄清理，封住高频拒绝的磁盘维度）。
	MaxRecords int
}

// RateLimit 是登录限速参数。
type RateLimit struct {
	// Attempts 是窗口内失败次数上限。
	Attempts int
	// Window 是计数窗口。
	Window time.Duration
	// Lock 是触发后的锁定时长。
	Lock time.Duration
}

// Security 是安全相关配置。
type Security struct {
	// LoginRateLimit 是登录限速。
	LoginRateLimit RateLimit
}

// CertRenew 是唯一允许的常驻定时器配置。
type CertRenew struct {
	// Enabled 为 false 时内核不创建任何 ticker。
	Enabled bool
	// Interval 是检查周期（仅 Enabled 时生效）。
	Interval time.Duration
}

// Snapshot 是一次解析产物；加载完成后调用方只读，不做原地修改。
type Snapshot struct {
	// Profile 是零侵入安装形态（portable / fhs，ADR-0023）。
	Profile string
	// Source 是本次解析使用的配置文件路径（文件不存在时仍记录期望路径）。
	Source string
	// Server 是入口配置。
	Server Server
	// Auth 是鉴权配置。
	Auth Auth
	// Paths 是运行期目录。
	Paths Paths
	// Log 是日志配置。
	Log Log
	// Resources 是资源限额。
	Resources Resources
	// Plugins 是插件配置。
	Plugins Plugins
	// Panel 是面板插件托管配置（ADR-0081）。
	Panel Panel
	// Store 是软件商店配置。
	Store Store
	// Backup 是旧版本备份份数与磁盘上限（ADR-0059 §3.5）。
	Backup Backup
	// Security 是安全配置。
	Security Security
	// Audit 是审计写入面配置。
	Audit Audit
	// CertRenew 是证书续期检查配置。
	CertRenew CertRenew
}

// Default 返回内置默认快照（profile 由 KORE_PROFILE 与可执行文件位置决定，ADR-0023）。
func Default() *Snapshot { return defaultsFor(resolveProfile()) }

// defaultsFor 返回指定 profile 的默认快照：portable 全部落安装目录，fhs 用系统路径。
func defaultsFor(profile string) *Snapshot {
	paths, socket := defaultLayout(profile)
	return &Snapshot{
		Profile: profile,
		Server:  Server{Socket: socket},
		Auth: Auth{
			AdminUsername: "admin",            // ADR-0057：固定单账号标识符，非空显式类型（G-24）
			SessionTTL:    7 * 24 * time.Hour, // ADR-0041：面板默认 7 天；显式配置优先
			CookieSecure:  "auto",
		},
		Paths:     paths,
		Log:       Log{Level: "info", Rotate: Rotate{MaxSizeMB: 10, MaxBackups: 5}},
		Resources: Resources{Defaults: Defaults{MemoryMB: 12, CPUQuota: "50%", PidsMax: 128}, Enforce: true, ResidentMax: 2},
		Plugins:   Plugins{Autostart: []string{}},
		Panel:     Panel{WebPluginIDs: []string{}, DefaultEntry: PanelEntryShell},
		Backup:    Backup{KeepCount: defaultBackupKeepCount, MaxDiskBytes: defaultBackupMaxDiskBytes},
		Security:  Security{LoginRateLimit: RateLimit{Attempts: 1, Window: 60 * time.Second, Lock: 300 * time.Second}},
		Audit: Audit{
			InvokeAll: false,
			// 审计无限增长是真实运维问题：默认保留 90 天，清理走 scheduler
			// 内置任务（单 ticker、单次 ≤1000 条），见 DATA-MODEL §11。
			Retention:     90 * 24 * time.Hour,
			CleanEnabled:  true,
			CleanInterval: 6 * time.Hour,
			CleanBatch:    1000,
			MaxRecords:    100000,
		},
		CertRenew: CertRenew{Enabled: false, Interval: 6 * time.Hour},
	}
}

// ConfigDir 返回配置文件所在目录（供平台层创建目录使用）。
func (s *Snapshot) ConfigDir() string {
	if s.Source != "" {
		if dir := filepath.Dir(s.Source); dir != "." && dir != "" {
			return dir
		}
	}
	if s.Profile == ProfileFHS {
		return "/etc/kore"
	}
	return filepath.Join(InstallRoot(), "config")
}
