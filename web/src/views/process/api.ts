// 进程视图的 API 适配层：
// - 结果类型（逐项对照 kore-plugin-process/internal/procfs 的 list/tree/ports/detail/kill/renice/history）
// - invoke 封装（只走共享 client，不直接 fetch）
// - 插件可用性探测、错误 → 白话、数值 / 时间格式化
// 契约：process.list{sort,limit} / detail{pid} / tree{root} / ports{pid} / kill{pid,signal,confirm,name,force?}
//       / renice{pid,value,confirm,name} / history{} / trend{pid,window} / watchdog.suggest{pid,name}
import { apiGet, invoke, toApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import { formatTime } from '../../utils/format'

/** 本视图 i18n 取词：key 统一 process. 前缀，缺 key 回退中文。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`process.${key}`, params, fallback)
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

/** 读已装插件清单并按 id 判定可用性。 */
export async function fetchPluginAvailability(id: string): Promise<PluginAvailability> {
  const data = await apiGet<{ plugins?: InstalledPlugin[] }>('/api/v1/plugins')
  const hit = (data.plugins ?? []).find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** 进程列表的一行。 */
export interface ProcessEntry {
  pid: number
  name: string
  state: string
  user: string
  uid: number
  nice: number
  rss_kib: number
  cpu_pct: number
  cmdline: string
  restricted: boolean
  restricted_reason?: string
  protected: boolean
  protected_reason?: string
}

/** process.list 结果。 */
export interface ListResult {
  schema: string
  sampled_at: string
  first_sample: boolean
  cpu_note: string
  sort: string
  limit: number
  count: number
  total: number
  masked_args: boolean
  items: ProcessEntry[]
}

/** process.detail 中的 status 块。 */
export interface DetailStatus {
  state: string
  vm_rss_kib: number
  vm_peak_kib: number
  threads: number
}

/** process.detail 结果。 */
export interface DetailResult {
  schema: string
  pid: number
  ppid: number
  name: string
  state: string
  user: string
  uid: number
  nice: number
  cmdline: string
  exe: string
  cwd: string
  status: DetailStatus
  start_ticks: number
  clk_tck: number
  started_at: string
  elapsed_s: number
  restricted: boolean
  restricted_reason?: string
  protected: boolean
  protected_reason?: string
}

/** 进程树节点（0.2.1 起只有 pid/ppid/name/depth/children_count）。 */
export interface TreeNode {
  pid: number
  ppid: number
  name: string
  depth: number
  children_count: number
}

/** process.tree 结果。 */
export interface TreeResult {
  schema: string
  roots: number[]
  count: number
  total: number
  truncated: boolean
  max_depth: number
  max_nodes: number
  nodes: TreeNode[]
}

/** 一条监听端口归属。 */
export interface PortListener {
  pid: number
  name: string
  protocol: string
  address: string
  port: number
  inode: number
}

/** 一个 fd 的归类。 */
export interface PortFD {
  pid: number
  name: string
  fd: string
  target: string
  kind: string
  sensitive: boolean
  inode?: number
  port?: number
  protocol?: string
}

/** process.ports 结果：pid=0 表示全系统扫描。 */
export interface PortsResult {
  schema: string
  pid: number
  scanned_processes: number
  scanned_fds: number
  listeners: PortListener[]
  fds: PortFD[]
  truncated: boolean
}

/** 系统资源趋势的一个采样点。 */
export interface HistoryPoint {
  t: string
  cpu_percent: number
  mem_used_kib: number
  mem_total_kib: number
  load1: number
}

/** process.history 结果。 */
export interface HistoryResult {
  schema: string
  points: HistoryPoint[]
  interval_s: number
  count: number
  truncated: boolean
  sampled: boolean
  note?: string
}

/** 单进程趋势的一个采样点。 */
export interface TrendPoint {
  t: string
  cpu_percent: number
  rss_kib: number
}

/** process.trend 结果。 */
export interface TrendResult {
  schema: string
  pid: number
  name: string
  points: TrendPoint[]
  count: number
  window: number
  insufficient_data: boolean
  hint?: string
}

/** process.watchdog.suggest 结果：一套可直接复制的 systemd 建议。 */
export interface WatchdogResult {
  schema: string
  pid: number
  name: string
  unit_name: string
  exec_start: string
  user_unit: string
  system_unit: string
  scope_guide: string
  boundary: string
}

/** process.kill 结果。 */
export interface KillResult {
  schema: string
  pid: number
  signal: string
  name: string
  killed: boolean
  still_alive: boolean
  waited_ms: number
  note?: string
}

/** process.renice 结果。 */
export interface ReniceResult {
  schema: string
  pid: number
  name: string
  previous: number
  nice: number
  changed: boolean
}

/** 结束信号类型。 */
export type KillSignal = 'TERM' | 'KILL' | 'HUP' | 'INT'
/** 结束信号（插件支持的常见集合）。 */
export const KILL_SIGNALS: KillSignal[] = ['TERM', 'KILL', 'HUP', 'INT']
/** 列表排序字段（插件只接受这四个）。 */
export type SortKey = 'cpu' | 'mem' | 'pid' | 'name'

/** 进程插件的全部业务方法。 */
export const processApi = {
  list: (sort: SortKey, limit = 500) => invoke<ListResult>('process', 'list', { sort, limit }),
  detail: (pid: number) => invoke<DetailResult>('process', 'detail', { pid }),
  tree: (root = 0) => invoke<TreeResult>('process', 'tree', root > 0 ? { root } : {}),
  ports: (pid = 0) => invoke<PortsResult>('process', 'ports', pid > 0 ? { pid } : {}),
  kill: (pid: number, signal: KillSignal, name: string) =>
    invoke<KillResult>('process', 'kill', {
      pid,
      signal,
      confirm: true,
      name,
      ...(signal === 'KILL' ? { force: true } : {}),
    }),
  renice: (pid: number, value: number, name: string) =>
    invoke<ReniceResult>('process', 'renice', { pid, value, confirm: true, name }),
  history: () => invoke<HistoryResult>('process', 'history'),
  trend: (pid: number, window = 60) => invoke<TrendResult>('process', 'trend', { pid, window }),
  watchdogSuggest: (pid: number, name: string) =>
    invoke<WatchdogResult>('process', 'watchdog.suggest', { pid, name }),
}

/** 归一化后的错误信息（保留后端原文与 hint）。 */
export interface ErrInfo {
  message: string
  hint?: string
  code?: string
}

/** 任意错误 → ErrInfo。 */
export function errInfo(err: unknown): ErrInfo {
  const api = toApiError(err)
  return { message: api.message || '操作未完成', hint: api.hint, code: api.code }
}

/** 错误 → 一行可读文案（含 hint）。 */
export function errLine(err: unknown): string {
  const info = errInfo(err)
  return info.hint ? `${info.message}（${info.hint}）` : info.message
}

/** 整数千分位。 */
export function fmtInt(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—'
}

/** KiB → MiB / GiB。 */
export function fmtKiB(kib: number | null | undefined): string {
  if (typeof kib !== 'number' || !Number.isFinite(kib)) return '—'
  const mib = kib / 1024
  if (mib >= 1024) return `${(mib / 1024).toFixed(1)} GiB`
  if (mib >= 1) return `${mib.toFixed(1)} MiB`
  return `${kib} KiB`
}

/** 秒 → 已运行时长。 */
export function fmtElapsed(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days) return `${days} 天 ${hours} 小时`
  if (hours) return `${hours} 小时 ${minutes} 分`
  return minutes ? `${minutes} 分` : `${seconds} 秒`
}

/** 时间戳 → 本地时间。 */
export function fmtTime(value: string | null | undefined): string {
  return formatTime(value)
}

/** 图表用的通用点：t 是原始时间串，value 已换算成展示单位。 */
export interface ChartPoint {
  t: string
  value: number | null
}
