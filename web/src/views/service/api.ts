// 服务管理视图的 API 适配层：
// - 结果类型（逐项对照 kore-plugin-service/types.go 与 internal/svcop 的对外结构）
// - invoke 封装（只走共享 client，不直接 fetch）
// - 插件可用性探测、错误 → 白话、状态 / 内存 / 时长格式化
// 契约：service.list{filter} / status{unit} / logs{unit,limit,since} / config.get{unit}
//       / startup.list{} / protected{} / environment{}
//       / start|stop|restart|reload|enable|disable{unit,danger_ack}
import { apiGet, apiPost, invoke, toApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'

/** 本视图 i18n 取词：key 统一 service. 前缀，缺 key 回退中文。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`service.${key}`, params, fallback)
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

/** 服务列表的一行。 */
export interface ServiceItem {
  name: string
  description: string
  load_state: string
  active_state: string
  sub_state: string
  enabled: string
  main_pid: number
  memory_bytes: number
}

/** service.list 结果。 */
export interface ServiceListResult {
  items: ServiceItem[]
  total: number
  filter: string
  available: boolean
  error: string
  hint: string
}

/** 受保护单元信息。 */
export interface Protection {
  protected: boolean
  reason: string
  requires_ack: boolean
}

/** service.status 结果（详情）。 */
export interface ServiceStatus {
  name: string
  description: string
  load_state: string
  active_state: string
  sub_state: string
  enabled: string
  main_pid: number
  memory_bytes: number
  started_at: string
  uptime_s: number
  n_restarts: number
  unit_file: string
  log_lines: number
  requires: string[]
  wants: string[]
  protection: Protection
  can_control: boolean
  control_reason: string
}

/** service.config.get 结果（只读）。 */
export interface ServiceConfig {
  name: string
  unit_file: string
  content: string
  drop_in_dir: string
  drop_in: string
  can_write: boolean
  write_reason: string
}

/** service.logs 结果。 */
export interface ServiceLogsResult {
  unit: string
  lines: string[]
  total: number
  limit: number
  since: string
  available: boolean
  error: string
  hint: string
}

/** service.environment：宿主 systemd 与提权通道能力。 */
export interface ServiceEnvironment {
  available: boolean
  reason: string
  hint: string
  has_journal: boolean
  can_control: boolean
  control_reason: string
  control_hint: string
}

/** 开机启动项的一行。 */
export interface StartupEntry {
  name: string
  enabled: string
  active_state: string
  failed: boolean
  description: string
}

/** service.startup.list 结果。 */
export interface StartupResult {
  items: StartupEntry[]
  total: number
  failed: number
  available: boolean
  error: string
  hint: string
}

/** 保护名单的一行。 */
export interface ProtectedEntry {
  unit: string
  reason: string
}

/** service.protected 结果。 */
export interface ProtectedResult {
  units: ProtectedEntry[]
}

/** 6 个 systemctl 写动词的结果（执行后回读校验）。 */
export interface ControlResult {
  unit: string
  verb: string
  applied: boolean
  active_state: string
  enabled: string
  output?: string
}

/** 写动词：受控提权通道执行的动作名。 */
export type WriteVerb = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable'

/** 列表过滤条件（与插件白名单同口径）。 */
export type ServiceFilter = 'all' | 'running' | 'stopped' | 'failed'

/** 日志时间窗（与插件侧白名单同口径）。 */
export const SINCE_OPTIONS: { value: string; label: string }[] = [
  { value: '-1h', label: '最近 1 小时' },
  { value: '-6h', label: '最近 6 小时' },
  { value: '-24h', label: '最近 24 小时' },
  { value: '-7d', label: '最近 7 天' },
  { value: '-30d', label: '最近 30 天' },
]

/** 日志行数上限（插件上限 2000）。 */
export const LOG_LIMIT = 200

/** 写动作超时：内核 root-action timeout_s=30，另留回读与排队余量。 */
export const CONTROL_TIMEOUT_MS = 45_000

/** 服务插件的全部业务方法。 */
export const serviceApi = {
  environment: () => invoke<ServiceEnvironment>('service', 'environment'),
  list: (filter: ServiceFilter) => invoke<ServiceListResult>('service', 'list', { filter }),
  status: (unit: string) => invoke<ServiceStatus>('service', 'status', { unit }),
  logs: (unit: string, since: string, limit = LOG_LIMIT) =>
    invoke<ServiceLogsResult>('service', 'logs', { unit, limit, since }),
  configGet: (unit: string) => invoke<ServiceConfig>('service', 'config.get', { unit }),
  startupList: () => invoke<StartupResult>('service', 'startup.list'),
  protectedList: () => invoke<ProtectedResult>('service', 'protected'),
  control: (verb: WriteVerb, unit: string, dangerAck = false) =>
    apiPost<ControlResult>(
      `/api/v1/invoke/service/service.${encodeURIComponent(verb)}`,
      { unit, danger_ack: dangerAck },
      { timeoutMs: CONTROL_TIMEOUT_MS },
    ),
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

/** 整数千分位。 */
export function fmtInt(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—'
}

/** 字节 → B / KiB / MiB / GiB；-1 表示 systemd 无数据。 */
export function fmtMem(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KiB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MiB`
  return `${(bytes / 1073741824).toFixed(2)} GiB`
}

/** 秒 → 已运行时长。 */
export function fmtUptime(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  return `${minutes} 分`
}

/** active_state → 语义色。 */
export function stateTone(activeState: string): 'ok' | 'warn' | 'fail' | 'na' {
  if (activeState === 'active') return 'ok'
  if (activeState === 'failed') return 'fail'
  if (activeState === 'activating' || activeState === 'deactivating') return 'warn'
  return 'na'
}

/** active_state + sub_state → 中文状态。 */
export function stateLabel(activeState: string, subState?: string): string {
  if (activeState === 'active')
    return `运行中${subState && subState !== 'running' ? `（${subState}）` : ''}`
  if (activeState === 'failed') return '失败'
  if (activeState === 'inactive') return '已停止'
  if (activeState === 'activating') return '启动中'
  if (activeState === 'deactivating') return '停止中'
  return activeState || '未知'
}

/** unit_file_state → 中文自启状态。 */
export function enabledLabel(enabled: string): string {
  if (enabled === 'enabled') return '开机自启'
  if (enabled === 'disabled') return '未自启'
  if (enabled === 'static') return '静态（无自启概念）'
  if (enabled === 'masked') return '已屏蔽'
  return '未知'
}
