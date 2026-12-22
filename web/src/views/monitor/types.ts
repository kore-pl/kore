// 监控视图的数据契约：字段逐项对照 kore-plugin-monitor 的 schema 与 kore 内核 DTO。
// 契约来源（2026-12-22 核对）：
//   monitor.system / processes / temperature
//     ../kore-plugin-monitor/internal/monitor/schema.go（SystemResult / CPUInfo / MemoryInfo / …）
//     ../kore-plugin-monitor/internal/monitor/history.go HistoryResult
//     ../kore-plugin-monitor/internal/monitor/workflow.go WorkflowResult
//   monitor.config.get / config.set
//     ../kore-plugin-monitor/internal/plugincfg/plugincfg.go GetResult / SetParams / SetResult
//   GET /api/v1/system/metrics   kore/internal/core/httpapi/types.go metricsBody
//   GET /api/v1/alerts          kore/internal/core/httpapi/alerts.go AlertView
// 全部字段可缺省（插件降级 / 旧版本时字段可能不存在），渲染侧一律按「缺失 = 未知」处理。

export interface PerCPU {
  name?: string
  usage_percent?: number
}

export interface CPUInfo {
  usage_percent?: number
  user_percent?: number
  system_percent?: number
  iowait_percent?: number
  idle_percent?: number
  cores?: number
  sample_interval_ms?: number
  per_cpu?: PerCPU[]
}

export interface MemoryInfo {
  total?: number
  total_human?: string
  available?: number
  available_human?: string
  used?: number
  used_human?: string
  free?: number
  free_human?: string
  buffers?: number
  buffers_human?: string
  cached?: number
  cached_human?: string
  swap_total?: number
  swap_total_human?: string
  swap_used?: number
  swap_used_human?: string
  used_percent?: number
}

export interface LoadInfo {
  load1?: number
  load5?: number
  load15?: number
  running?: number
  total?: number
  last_pid?: number
}

export interface UptimeInfo {
  uptime_s?: number
  idle_s?: number
}

export interface DiskUsage {
  mount?: string
  device?: string
  fs_type?: string
  total?: number
  total_human?: string
  used?: number
  used_human?: string
  avail?: number
  avail_human?: string
  used_percent?: number
}

export interface NetStat {
  name?: string
  rx_bytes?: number
  tx_bytes?: number
  rx_packets?: number
  tx_packets?: number
  rx_errors?: number
  tx_errors?: number
  rx_human?: string
  tx_human?: string
}

export interface ThresholdAlert {
  metric?: string
  current?: number
  threshold?: number
  level?: string
  hint?: string
}

export interface HistoryResult {
  schema?: string
  interval_s?: number
  capacity?: number
  count?: number
  appended?: boolean
  timestamps?: number[]
  cpu_percent?: number[]
  memory_percent?: number[]
  load1?: number[]
  disk_percent?: number[]
}

export interface ProcessInfo {
  pid?: number
  comm?: string
  name?: string
  state?: string
  cpu_percent?: number
  mem_rss_bytes?: number
  mem_rss_human?: string
  mem_percent?: number
  threads?: number
}

export interface ProcessesResult {
  schema?: string
  sampled_at?: string
  sample_interval_ms?: number
  sort?: string
  limit?: number
  count?: number
  total?: number
  items?: ProcessInfo[]
  warnings?: string[]
}

export interface ThermalZone {
  zone?: string
  temp_c?: number
  type?: string
}

export interface TemperatureResult {
  schema?: string
  sampled_at?: string
  available?: boolean
  count?: number
  zones?: ThermalZone[]
  warnings?: string[]
}

// ==== 告警工作流（monitor 0.7.0 的方法，不是站内告警中心） ====
export interface AlertRule {
  id?: string
  name?: string
  metric?: string
  operator?: string
  threshold?: number
  duration_s?: number
  silence_s?: number
  enabled?: boolean
  notify_channels?: string[]
  created_at?: string
  updated_at?: string
}

export interface AlertEvent {
  id?: string
  rule_id?: string
  rule_name?: string
  metric?: string
  value?: number
  threshold?: number
  operator?: string
  level?: string
  status?: string
  at?: string
  acked_at?: string
  acked_by?: string
  silence_s?: number
  reason?: string
  channel_id?: string
  notified?: boolean
}

export interface NotifyChannel {
  id?: string
  kind?: string
  name?: string
  enabled?: boolean
  masked_url?: string
  host?: string
  port?: number
  from?: string
  to?: string[]
  username?: string
  has_credential?: boolean
  updated_at?: string
}

export interface NotifyDelivery {
  channel_id?: string
  channel_name?: string
  kind?: string
  sent?: boolean
  skipped?: boolean
  attempts?: number
  reason?: string
  at?: string
}

export interface WorkflowResult {
  fired?: AlertRule[]
  events?: AlertEvent[]
  deliveries?: NotifyDelivery[]
  warning?: string
}

export interface SystemResult {
  schema?: string
  source?: string
  sampled_at?: string
  cpu?: CPUInfo
  memory?: MemoryInfo
  load?: LoadInfo
  uptime?: UptimeInfo
  disks?: DiskUsage[]
  network?: NetStat[]
  alerts?: ThresholdAlert[]
  history?: HistoryResult
  workflow?: WorkflowResult
  warnings?: string[]
}

// ==== 内核降级采样（GET /api/v1/system/metrics） ====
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

// ==== 配置契约（config.get / config.set） ====
export interface ConfigField {
  key: string
  label: string
  type: string
  default?: unknown
  required?: boolean
  help?: string
  options?: string[]
  min?: number
  max?: number
  placeholder?: string
  sensitive?: boolean
}

export interface ConfigSchema {
  title?: string
  fields?: ConfigField[]
}

export interface ConfigGetResult {
  schema?: ConfigSchema
  values?: Record<string, unknown>
  source?: string
}

export interface ConfigSetResult {
  saved?: boolean
  applied?: boolean
  restart_required?: boolean
  warnings?: string[]
}

// ==== 小工具与展示口径 ====
export type Tone = 'ok' | 'warn' | 'fail' | 'na'

/** 数字型字段：非有限值一律 null（缺失 = 未知，不冒充 0）。 */
export function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 占用分档：<80 正常 / ≥80 偏高 / ≥90 严重 / 无数据 中性。 */
export function toneOf(pct: number | null): Tone {
  if (pct === null) return 'na'
  if (pct >= 90) return 'fail'
  if (pct >= 80) return 'warn'
  return 'ok'
}

export function clampPct(value: number): number {
  return Math.max(0, Math.min(100, value))
}

/** 开机时长的人话（旧 monitor-cards.fmtUptime 同口径）。 */
export function fmtUptime(sec: number | null): string {
  if (sec === null) return '—'
  const s = Math.max(0, Math.floor(sec))
  const day = Math.floor(s / 86400)
  const hour = Math.floor((s % 86400) / 3600)
  const minute = Math.floor((s % 3600) / 60)
  if (day > 0) return `${day} 天 ${hour} 小时`
  if (hour > 0) return `${hour} 小时 ${minute} 分`
  if (minute > 0) return `${minute} 分 ${s % 60} 秒`
  return `${s} 秒`
}

/** 优先用后端给的人类可读串，缺失时退回字节数格式化。 */
export function human(text: string | undefined, bytes: number | undefined, fallback: (v: number | null) => string): string {
  if (text && text.trim()) return text
  return fallback(num(bytes))
}

/** 带单位的读数：非有限值给「—」，绝不出 NaN。 */
export function withUnit(value: number | null, unit: string): string {
  return value === null ? '—' : `${value.toFixed(1)}${unit}`
}

/** 三条阈值（0 表示关闭该指标告警，与插件语义一致）。 */
export interface Thresholds {
  cpu_percent: number
  memory_percent: number
  disk_percent: number
}

/** 与 ../kore-plugin-monitor 的代码默认值一致（读不到 config 时的兜底）。 */
export const DEFAULT_THRESHOLDS: Thresholds = { cpu_percent: 90, memory_percent: 90, disk_percent: 90 }

export const METRIC_LABEL: Record<string, string> = { cpu: 'CPU', memory: '内存', disk: '磁盘' }

export const SERIES_KEYS = ['cpu_percent', 'memory_percent', 'load1', 'disk_percent'] as const
export type SeriesKey = (typeof SERIES_KEYS)[number]

// ==== 留存设置（monitor.retentionGet / retentionSet，../kore-plugin-monitor/internal/monitor/retention.go） ====
export interface RetentionSettings {
  schema?: string
  sample_interval_s?: number
  retention_days?: number
  effective_points?: number
  max_points?: number
  min_interval_s?: number
  max_interval_s?: number
  min_days?: number
  max_days?: number
  source?: string
}

export interface RetentionEstimate {
  samples_per_day?: number
  samples_for_window?: number
  bytes_per_sample?: number
  estimated_bytes?: number
  estimated_human?: string
  truncated?: boolean
  actual_kept_hours?: number
  advice?: string
}

export interface RetentionUsage {
  history_human?: string
  history_points?: number
  alerts_human?: string
  alert_events?: number
  total_human?: string
  state_dir_writable?: boolean
}

export interface RetentionResult {
  schema?: string
  settings?: RetentionSettings
  estimate?: RetentionEstimate
  usage?: RetentionUsage
  warnings?: string[]
}
