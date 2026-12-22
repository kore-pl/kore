// 此 key 对应旧模块 web/log-alerts.js（接口契约与纯函数）。
// 日志告警：日志文本命中关键字 → 站内告警。与「告警规则」页的监控指标阈值是两种规则。
//
// 契约真源（逐项对照，不臆造）：
//   internal/core/httpapi/handlers_logalerts.go + logalerts.go
//     GET    /api/v1/log-alerts        → { rules: LogAlertRule[], hits: LogAlertHit[], note }
//     POST   /api/v1/log-alerts        → { rule }（请求 { keyword, source, severity, enabled }）
//     PUT    /api/v1/log-alerts/{id}   → { rule }（同上，全量替换含启停）
//     DELETE /api/v1/log-alerts/{id}   → { deleted }
//     POST   /api/v1/log-alerts/scan   → { scanned, matched, hits, note? }（请求 { source, lines }）
//   kore-plugin-logs/internal/logic/types.go
//     logs.sources                    → { sources: SourceStatus[], count }
//     logs.tail                       → { source, file, requested, count, entries: TailLine[], … }
// 字段名一律小写 snake_case（旧版用 rule.Keyword 这类大写字段读不到值，本轮按真实契约修正）。
import { apiDelete, apiGet, apiPost, apiPut, invoke } from '../../api/client'
import { formatTime } from '../../utils/format'
import { t } from '../../i18n'

/** 规则来源通配符：匹配所有日志来源（Go 常量 logAlertsAllSources）。 */
export const ALL_SOURCES = '*'

/** 严重级别的受控词表（与告警中心同源）。 */
export type Severity = 'critical' | 'warning' | 'info'

export const SEVERITIES: { key: Severity; label: string }[] = [
  { key: 'critical', label: '严重' },
  { key: 'warning', label: '警告' },
  { key: 'info', label: '提示' },
]

/** 常用关键字预设（点一下即填，减少手输）。 */
export const KEYWORD_PRESETS = ['ERROR', 'panic', 'timeout']

/** 一条用户可见规则（Go LogAlertRule）。 */
export interface LogAlertRule {
  id: string
  keyword: string
  source: string
  severity: string
  enabled: boolean
  hit_count: number
  created_at: string
}

/** 一条命中历史（Go LogAlertHit；片段由服务端脱敏）。 */
export interface LogAlertHit {
  id: string
  rule_id: string
  keyword: string
  source: string
  severity: string
  line_no: number
  snippet: string
  at: string
}

/** GET /api/v1/log-alerts 的响应体。 */
export interface LogAlertList {
  rules: LogAlertRule[]
  hits: LogAlertHit[]
  note: string
}

/** 新增 / 编辑的请求体。 */
export interface RuleInput {
  keyword: string
  source: string
  severity: Severity
  enabled: boolean
}

/** logs.sources 的单条探测结果（不含宿主绝对路径）。 */
export interface SourceStatus {
  name: string
  file: string
  type: string
  exists: boolean
  readable: boolean
  size_bytes: number
  modified_at?: string
  note?: string
}

export interface SourcesResult {
  sources: SourceStatus[]
  count: number
}

/** logs.tail 的单行（没有 line_no：行号由前端按顺序生成）。 */
export interface TailLine {
  text: string
  time?: string
  level?: string
  truncated: boolean
}

export interface TailResult {
  source: string
  file: string
  requested: number
  count: number
  entries: TailLine[]
  position: number
  truncated: boolean
}

/** 扫描请求里提交的一行。 */
export interface ScanLine {
  line_no: number
  text: string
}

/**
 * 扫描请求体的安全预算：服务端 decodeJSONBody 的通用上限是 64 KiB
 * （handlers_scheduler.go:maxSchedulerBody）。留出 JSON 包装余量，按 UTF-8 字节截断。
 */
export const MAX_SCAN_BODY_BYTES = 60 * 1024

/** 把 logs.tail 的行转成扫描入参：行号按顺序生成，总量压到服务端上限以内。 */
export function buildScanLines(entries: TailLine[]): ScanLine[] {
  const encoder = new TextEncoder()
  const lines: ScanLine[] = []
  let used = 0
  for (let index = 0; index < entries.length; index += 1) {
    const text = String(entries[index].text ?? '')
    const cost = encoder.encode(JSON.stringify({ line_no: index + 1, text })).length + 1
    if (lines.length > 0 && used + cost > MAX_SCAN_BODY_BYTES) break
    used += cost
    lines.push({ line_no: index + 1, text })
  }
  return lines
}

/** POST /api/v1/log-alerts/scan 的响应体。 */
export interface ScanResult {
  scanned: number
  matched: number
  hits: LogAlertHit[]
  note?: string
}

export function fetchLogAlerts(signal?: AbortSignal): Promise<LogAlertList> {
  return apiGet<LogAlertList>('/api/v1/log-alerts', { signal })
}

export function createLogAlert(input: RuleInput): Promise<{ rule: LogAlertRule }> {
  return apiPost<{ rule: LogAlertRule }>('/api/v1/log-alerts', input)
}

export function updateLogAlert(id: string, input: RuleInput): Promise<{ rule: LogAlertRule }> {
  return apiPut<{ rule: LogAlertRule }>(`/api/v1/log-alerts/${encodeURIComponent(id)}`, input)
}

export function deleteLogAlert(id: string): Promise<{ deleted: boolean }> {
  return apiDelete<{ deleted: boolean }>(`/api/v1/log-alerts/${encodeURIComponent(id)}`)
}

export function scanLogAlerts(source: string, lines: ScanLine[]): Promise<ScanResult> {
  return apiPost<ScanResult>('/api/v1/log-alerts/scan', { source, lines })
}

/** 读日志来源：logs 插件未装 / 未启用时这里会抛错，由调用方降级提示（不阻塞规则配置）。 */
export function fetchLogSources(): Promise<SourcesResult> {
  return invoke<SourcesResult>('logs', 'sources', {})
}

/** 请求级读取某个来源最近 N 行（不跟随、不轮询，G-19）。 */
export function tailLogSource(source: string, lines: number): Promise<TailResult> {
  return invoke<TailResult>('logs', 'tail', { source, lines })
}

/** 取 i18n 文案；缺项用视图内中文兜底（绝不显示 key 名）。 */
export function T(key: string, fallback: string, params?: Record<string, string | number>): string {
  return t(key, params, fallback) || fallback
}

/** 严重级别中文名（未知值原样显示，不猜）。 */
export function severityLabel(value: string): string {
  return SEVERITIES.find((item) => item.key === value)?.label ?? value ?? '提示'
}

/** 来源显示名：`*` 显示「所有来源」。 */
export function sourceLabel(value: string): string {
  return value === ALL_SOURCES ? '所有来源' : value
}

/** 时间格式化：空值 / 非法日期一律「—」（utils/format 的统一口径）。 */
export function fmtTime(value: string): string {
  return formatTime(value)
}
