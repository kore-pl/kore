// 概览视图的数据契约：字段名逐项对照 Go 侧响应结构，不凭记忆增删字段。
// 契约来源（file:line 相对 kore 仓根，2026-12-22 核对）：
//   GET /api/v1/system/metrics    internal/core/httpapi/types.go:113 metricsBody
//   GET /api/v1/system/info       internal/core/httpapi/handlers.go:28 systemInfo（内嵌 envprobe.Report）
//   GET /api/v1/plugins          internal/core/httpapi/types.go:25 PluginStatus
//   GET /api/v1/alerts           internal/core/httpapi/alerts.go:40 AlertView + handlers_alerts.go:29 alertsListBody
//   GET /api/v1/scheduler/tasks  internal/core/scheduler/task.go:72 Task + handlers_scheduler.go:20 schedulerListBody
//   POST /api/v1/invoke/monitor/monitor.system
//                                ../kore-plugin-monitor/internal/monitor/schema.go:9 SystemResult（兄弟仓）
import type { ApiError } from '../../api/client'

/** 颜色语义：ok / warn / fail / na（未采集）/ info。 */
export type Tone = 'ok' | 'warn' | 'fail' | 'na' | 'info'

/** 单个数据源的加载状态；data / error 按 status 存在，便于 JSX 里直接读取。 */
export interface Loadable<T> {
  status: 'loading' | 'ok' | 'error'
  data?: T
  error?: ApiError
}

export function loadOk<T>(data: T): Loadable<T> {
  return { status: 'ok', data }
}

export function loadError<T>(error: ApiError): Loadable<T> {
  return { status: 'error', error }
}

export function dataOf<T>(value: Loadable<T>): T | null {
  return value.status === 'ok' ? (value.data ?? null) : null
}

export function errorOf<T>(value: Loadable<T>): ApiError | null {
  return value.status === 'error' ? (value.error ?? null) : null
}

// ==== 内联图标名（图标路径由 icons.tsx 提供） ====
export type IconName =
  | 'cpu'
  | 'memory'
  | 'disk'
  | 'load'
  | 'shield'
  | 'clock'
  | 'bell'
  | 'plug'
  | 'package'
  | 'terminal'
  | 'file'
  | 'globe'
  | 'refresh'
  | 'arrow'
  | 'check'
  | 'warn'
  | 'fail'
  | 'minus'
  | 'chevron'
  | 'info'
  | 'down'
  | 'up'

// ==== GET /api/v1/system/metrics（内核采样，每次请求现场采样） ====
export interface KernelMetrics {
  cpu_pct?: number
  rss_kib?: number
  disk_used_kib?: number
  disk_total_kib?: number
  load1?: number
  goroutines?: number
  fds?: number
  uptime_sec?: number
}

// ==== monitor.system（monitor 插件）====
export interface MonitorCpu {
  usage_percent?: number
  cores?: number
}

export interface MonitorMemory {
  used_percent?: number
  used_human?: string
  total_human?: string
}

export interface MonitorLoad {
  load1?: number
  load5?: number
  load15?: number
}

export interface MonitorDisk {
  mount?: string
  device?: string
  fs_type?: string
  total_human?: string
  used_human?: string
  used_percent?: number
}

export interface MonitorNet {
  name?: string
  rx_bytes?: number
  tx_bytes?: number
  rx_human?: string
  tx_human?: string
}

export interface MonitorHistory {
  timestamps?: number[]
  cpu_percent?: number[]
  memory_percent?: number[]
  load1?: number[]
  disk_percent?: number[]
}

export interface MonitorSystem {
  schema?: string
  source?: string
  sampled_at?: string
  cpu?: MonitorCpu
  memory?: MonitorMemory
  load?: MonitorLoad
  uptime?: { uptime_s?: number }
  disks?: MonitorDisk[]
  network?: MonitorNet[]
  history?: MonitorHistory
  warnings?: string[]
}

// ==== GET /api/v1/plugins ====
export interface PluginStatus {
  id: string
  name: string
  version: string
  latest_version?: string
  update_available?: boolean
  lifecycle?: string
  depth_level?: string
  state?: string
  desired?: string
  restarts?: number
  crashes?: number
  pid?: number
  enabled?: boolean
}

export interface PluginList {
  plugins: PluginStatus[]
}

// ==== GET /api/v1/alerts ====
export interface AlertView {
  id: string
  ts: string
  severity: string
  source: string
  title: string
  detail?: string
  seen?: boolean
  count?: number
}

export interface AlertsList {
  alerts: AlertView[]
  count: number
  unread: number
  limit: number
}

// ==== GET /api/v1/scheduler/tasks ====
export interface SchedulerTask {
  id: string
  name: string
  plugin?: string
  method?: string
  enabled?: boolean
  schedule?: string
  interval_s?: number
  next_run_at?: string
  last_run_at?: string
  last_result?: string
  missed_count?: number
}

export interface SchedulerList {
  tasks: SchedulerTask[]
}

// ==== GET /api/v1/system/info（capability report + 版本 + supervisor + 路径 + 降权） ====
export interface SupervisorStats {
  resident: number
  restarts: number
  resident_max: number
  lazy_slots: number
}

export interface SystemPaths {
  state_dir: string
  run_dir: string
  log_dir: string
  index_dir: string
  plugin_dir: string
}

export interface DemotionInfo {
  enabled: boolean
  kernel_uid: number
  reason: string
}

export interface SystemInfoReport {
  os: string
  os_version: string
  arch: string
  kernel: string
  cgroup_mode: string
  delegation: boolean
  systemd: boolean
  selinux: string
  apparmor: boolean
  fs_type: string
  warnings?: string[]
  version: string
  supervisor: SupervisorStats
  paths: SystemPaths
  demotion: DemotionInfo
}

// ==== 归一化后的系统快照（插件 / 内核两种来源统一成一种形状） ====
export interface DiskRow {
  mount: string
  usedPercent: number | null
  usedText: string
  totalText: string
}

export interface NetRow {
  name: string
  rx: number
  tx: number
  rxText: string
  txText: string
}

export interface HistorySeries {
  timestamps: number[]
  cpu: number[]
  memory: number[]
  load1: number[]
  disk: number[]
}

export interface SystemSnapshot {
  source: 'plugin' | 'kernel' | 'none'
  reason: string
  sampledAt: string
  cpuPercent: number | null
  cpuCores: number | null
  memPercent: number | null
  memUsedText: string | null
  memTotalText: string | null
  diskPercent: number | null
  diskMount: string
  diskUsedText: string | null
  diskTotalText: string | null
  load1: number | null
  load5: number | null
  load15: number | null
  uptimeSec: number | null
  diskRows: DiskRow[]
  net: NetRow | null
  history: HistorySeries | null
  warnings: string[]
}

// ==== 派生模型 ====
export interface MetricData {
  id: 'cpu' | 'memory' | 'disk' | 'load'
  label: string
  icon: IconName
  value: string
  unit: string
  tone: Tone
  flag: string
  foot: string
  pct: number | null
  marks: number[]
  max: number
  history: number[]
  rows: DiskRow[]
}

export interface HealthCheck {
  id: string
  label: string
  tone: Tone
  value: string
  detail: string
  href?: string
  cta?: string
  weight: number
}

export interface HealthSummary {
  tone: Tone
  score: number | null
  stateText: string
  headline: string
  counts: Record<'ok' | 'warn' | 'fail' | 'na', number>
  checks: HealthCheck[]
}

export interface TodoItem {
  tone: 'fail' | 'warn' | 'info'
  title: string
  detail: string
  href: string
  cta: string
  icon: IconName
}

export interface PluginCounts {
  total: number
  enabled: number
  running: number
  idle: number
  disabled: number
  failed: number
  restarts: number
  crashes: number
}

export interface AlertCounts {
  critical: number
  warning: number
  info: number
}

export interface HistoryRow {
  time: string
  cpu: string
  memory: string
  load: string
  disk: string
}
