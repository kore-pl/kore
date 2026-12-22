// 日志视图的 API 适配层：
// - 结果类型（逐项对照 kore-plugin-logs/internal/logic/types.go 与 methods.go 的入参）
// - invoke 封装（只走共享 client，不直接 fetch）
// - 插件可用性探测（GET /api/v1/plugins）
// - 错误 → 白话「怎么办」、数值 / 时间格式化
// 契约来源：kore-plugin-logs/info.json 的 method_capabilities + 上述 Go 源码；不臆造字段。
import { apiGet, invoke, toApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import { formatBytes, formatTime } from '../../utils/format'

/** 本视图 i18n 取词：key 统一 logs. 前缀，缺 key 回退中文，绝不显示 key 名。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`logs.${key}`, params, fallback)
}

/** 已安装插件的一行（GET /api/v1/plugins）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  enabled: boolean
  state: string
}

/** 插件在本机的可用状态。 */
export type PluginAvailability = 'unknown' | 'ready' | 'disabled' | 'missing'

/** 读已装插件清单并按 id 判定可用性；插件缺失 / 未启用时视图给可操作空态。 */
export async function fetchPluginAvailability(id: string): Promise<PluginAvailability> {
  const data = await apiGet<{ plugins?: InstalledPlugin[] }>('/api/v1/plugins')
  const hit = (data.plugins ?? []).find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** 日志来源类型：文件或 systemd journal。 */
export type SourceType = 'file' | 'journal'

/** logs.sources 的单条来源状态。 */
export interface SourceStatus {
  name: string
  file: string
  type: SourceType
  exists: boolean
  readable: boolean
  size_bytes: number
  modified_at?: string
  note?: string
}

/** logs.sources 结果。 */
export interface SourcesResult {
  sources: SourceStatus[]
  count: number
}

/** 一行日志（tail / follow 共用）。 */
export interface TailLine {
  text: string
  time?: string
  level?: string
  truncated?: boolean
}

/** logs.tail 结果。 */
export interface TailResult {
  source: string
  file: string
  requested: number
  count: number
  entries: TailLine[]
  position: number
  keyword?: string
  since?: string
  scanned_bytes: number
  truncated: boolean
  line_truncated: boolean
}

/** 一条搜索命中（带行号）。 */
export interface SearchMatch {
  line_no: number
  text: string
  time?: string
  level?: string
  truncated?: boolean
}

/** logs.search 结果。 */
export interface SearchResult {
  source: string
  file: string
  keyword: string
  limit: number
  count: number
  total: number
  matches: SearchMatch[]
  scanned_bytes: number
  truncated: boolean
  window?: string
  window_source?: string
  since?: string
  note?: string
}

/** logs.stats 结果；lines 为 null 表示文件过大未统计。 */
export interface StatsResult {
  name: string
  file: string
  path: string
  type: SourceType
  size_bytes: number
  lines: number | null
  modified_at?: string
  readable: boolean
  note?: string
}

/** logs.follow 结果：cursor 是服务端游标，reset 表示文件轮转 / 截断需重新对齐。 */
export interface FollowResult {
  source: string
  file: string
  cursor: string
  position: number
  entries: TailLine[]
  count: number
  eof: boolean
  reset: boolean
  keyword?: string
  scanned_bytes: number
  truncated: boolean
  line_truncated: boolean
  note?: string
}

/** logs.rotate 结果。 */
export interface RotateResult {
  source: string
  file: string
  rotated_to: string
  size_bytes: number
  kept: number
  retention: number
  removed: string[]
  note?: string
}

/** logs.download 结果：整份模式带 data_base64，分块模式带 id / offset / next_offset。 */
export interface DownloadResult {
  path: string
  filename: string
  id: string
  size_bytes: number
  lines: number
  data_base64?: string
  offset: number
  next_offset: number
  eof: boolean
  chunk_bytes: number
  max_chunk_bytes: number
  truncated: boolean
  note?: string
}

/** 聚合中的一行。 */
export interface AggregateEntry {
  source: string
  text: string
  time?: string
  level?: string
  truncated?: boolean
}

/** 聚合按来源分组。 */
export interface AggregateGroup {
  source: string
  type: SourceType
  file: string
  count: number
  truncated: boolean
  error?: string
  entries: AggregateEntry[]
}

/** logs.aggregate 结果。 */
export interface AggregateResult {
  sources: string[]
  keyword?: string
  since?: string
  limit: number
  count: number
  truncated: boolean
  errors: number
  groups: AggregateGroup[]
}

/** 保留策略（0 表示不限制）。 */
export interface RetentionPolicy {
  max_age_days: number
  max_size_mb: number
  max_files: number
  rotate_size_mb: number
}

/** logs.retention.get 结果。 */
export interface RetentionGetResult {
  defaults: RetentionPolicy
  policies: Record<string, RetentionPolicy>
  note?: string
}

/** logs.retention.set 的参数。 */
export interface RetentionSetParams {
  source: string
  max_age_days: number | null
  max_size_mb: number | null
  max_files: number | null
  rotate_size_mb: number | null
}

/** logs.retention.set 结果。 */
export interface RetentionSetResult {
  source: string
  policy: RetentionPolicy
  saved: boolean
  note?: string
}

/** 磁盘占用中的一条来源。 */
export interface UsageEntry {
  source: string
  file: string
  type: SourceType
  active_bytes: number
  rotated_bytes: number
  total_bytes: number
  files: number
  oldest_at?: string
  policy: RetentionPolicy
  over_policy: boolean
  reasons: string[]
  note?: string
}

/** logs.usage 结果。 */
export interface UsageResult {
  sources: UsageEntry[]
  total_bytes: number
  over_count: number
  note?: string
}

/** 待清理候选（dry_run 预览）。 */
export interface CleanCandidate {
  file: string
  size_bytes: number
  reason: string
}

/** logs.clean 结果：预览只带 candidates / total_bytes，真执行另带 moved / evicted。 */
export interface CleanResult {
  source?: string
  dry_run?: boolean
  candidates?: CleanCandidate[]
  total_bytes?: number
  moved?: string[]
  evicted?: string[]
  partial?: boolean
  failed?: { source: string; file?: string; reason: string }[]
  note?: string
}

/** logs.clean.restore 结果。 */
export interface RestoreResult {
  restored: string[]
  skipped: string[]
  note?: string
}

/** 一键维护中单个来源的动作。 */
export interface MaintainAction {
  source: string
  file?: string
  rotated_to?: string
  rotated_by?: string
  trimmed: string[]
  skipped?: string
}

/** logs.maintain 结果。 */
export interface MaintainResult {
  auto: boolean
  dry_run: boolean
  sources: MaintainAction[]
  rotated: number
  cleaned: number
  policy: RetentionPolicy
  quarantine_dir?: string
  note?: string
}

/** 配置表单字段（plugincfg.Field 的投影）。 */
export interface ConfigField {
  key: string
  label: string
  type: string
  item?: string
  default?: unknown
  required: boolean
  help: string
  options?: string[]
  min?: number
  max?: number
  placeholder?: string
  sensitive?: boolean
}

/** logs.config.get：表单 schema + 当前值 + 值来源（file / env / 空）。 */
export interface ConfigGetResult {
  schema: { title: string; fields: ConfigField[] }
  values: { sources: string[] }
  source: string
}

/** logs.config.set 结果。 */
export interface ConfigSetResult {
  saved: boolean
  applied: boolean
  restart_required: boolean
  warnings: string[]
}

/** 日志插件的全部业务方法（方法名是完整限定名的动作段，invoke 负责拼前缀）。 */
export const logsApi = {
  sources: () => invoke<SourcesResult>('logs', 'sources'),
  tail: (source: string, lines: number) => invoke<TailResult>('logs', 'tail', { source, lines }),
  search: (source: string, query: string, limit = 200) =>
    invoke<SearchResult>('logs', 'search', { source, query, limit }),
  stats: (source: string) => invoke<StatsResult>('logs', 'stats', { source }),
  follow: (source: string, cursor: string, maxLines = 500) =>
    invoke<FollowResult>(
      'logs',
      'follow',
      cursor ? { source, cursor, max_lines: maxLines } : { source, max_lines: maxLines },
    ),
  rotate: (source: string) => invoke<RotateResult>('logs', 'rotate', { source, confirm: true, keep: 5 }),
  download: (source: string) => invoke<DownloadResult>('logs', 'download', { source }),
  aggregate: (source: string) =>
    invoke<AggregateResult>('logs', 'aggregate', { sources: [source], limit: 500 }),
  usage: () => invoke<UsageResult>('logs', 'usage'),
  retentionGet: () => invoke<RetentionGetResult>('logs', 'retention.get'),
  retentionSet: (params: RetentionSetParams) => invoke<RetentionSetResult>('logs', 'retention.set', { ...params }),
  cleanPreview: (source: string) => invoke<CleanResult>('logs', 'clean', { source, dry_run: true }),
  cleanConfirm: (source: string) =>
    invoke<CleanResult>('logs', 'clean', { source, dry_run: false, confirm: true }),
  cleanRestore: (source: string) => invoke<RestoreResult>('logs', 'clean.restore', { source }),
  maintain: () => invoke<MaintainResult>('logs', 'maintain'),
  configGet: () => invoke<ConfigGetResult>('logs', 'config.get'),
  configSet: (sources: string[]) =>
    invoke<ConfigSetResult>('logs', 'config.set', { values: { sources } }),
}

/** 错误 → 可读文案（保留后端原文，不改写成「未知错误」）。 */
export function errText(err: unknown): string {
  return toApiError(err).message || '操作未完成'
}

/** 错误 → 「什么错了。怎么办：动作。」；hint 优先用后端给的下一步。 */
export function plainError(err: unknown, fallback: string): string {
  const api = toApiError(err)
  const message = (api.message || fallback).replace(/^E_[A-Z_]+[:：]\s*/, '')
  const hint = api.hint || '请重试；仍失败请刷新页面或查看插件日志。'
  return `${message}。怎么办：${hint}`
}

/** 整数千分位；非法值给「—」。 */
export function fmtInt(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—'
}

/** 字节 → 人话单位；非法值给「—」。 */
export function fmtSize(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? formatBytes(value) : '—'
}

/** RFC3339 / 时间戳 → 本地时间；非法值给「—」。 */
export function fmtTime(value: string | number | null | undefined): string {
  return formatTime(value)
}

/** 来源展示名：journal 来源标 systemd journal，文件来源只显示文件名不暴露宿主绝对路径。 */
export function sourceFileText(source: SourceStatus): string {
  return source.type === 'journal' ? 'systemd journal' : source.file || '—'
}

/** 行级别归一：只认 error / warn / debug，其余按普通行。 */
export function levelOf(item: { level?: string }): '' | 'error' | 'warn' | 'debug' {
  const level = String(item.level ?? '').toLowerCase()
  return level === 'error' || level === 'warn' || level === 'debug' ? level : ''
}

/** 搜索高亮片段：把一行拆成普通文本与命中词两段。 */
export interface HighlightSegment {
  text: string
  mark: boolean
}

/** 按字面匹配（大小写不敏感）拆分一行；空 query 返回整行一段。 */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = query.toLowerCase()
  if (!needle) return [{ text, mark: false }]
  const lower = text.toLowerCase()
  const out: HighlightSegment[] = []
  let from = 0
  let at = lower.indexOf(needle, from)
  while (at !== -1) {
    if (at > from) out.push({ text: text.slice(from, at), mark: false })
    out.push({ text: text.slice(at, at + needle.length), mark: true })
    from = at + needle.length
    at = lower.indexOf(needle, from)
  }
  if (from < text.length) out.push({ text: text.slice(from), mark: false })
  return out
}

/** base64 → 字节数组（导出下载用）；明确是 ArrayBuffer 视图，BlobPart 不接受 ArrayBufferLike。 */
function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return bytes
}

/** 浏览器下载：data_base64 → Blob → <a download>；返回导出摘要给界面提示。 */
export function triggerDownload(data: DownloadResult): string {
  if (!data.data_base64) return `已导出 ${data.filename}（分块读取，请重新下载）`
  const blob = new Blob([base64ToBytes(data.data_base64)], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = data.filename || 'log-export.log'
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return `已导出 ${data.filename}（${fmtSize(data.size_bytes)} · ${fmtInt(data.lines)} 行）`
}
