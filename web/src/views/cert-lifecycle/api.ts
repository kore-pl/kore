// 证书看板的数据访问层与展示工具：请求统一经共享 web/src/api/client.ts。
import { apiFetch, apiGet, invoke, toApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import { formatTime } from '../../utils/format'
import type { InstalledPlugin, PluginListResult, SchedulerListResult, SchedulerTask } from './types'

/** ssl 插件 id（info.json.id）。 */
export const SSL_PLUGIN_ID = 'ssl'
/** 内核调度任务端点（ADR-0019）。 */
export const SCHEDULER_TASKS_PATH = '/api/v1/scheduler/tasks'
/** 内核已装插件端点。 */
export const PLUGINS_PATH = '/api/v1/plugins'

/** 看板自动刷新周期（毫秒）；文档隐藏时跳过，卸载时清理。 */
export const POLL_MS = 30_000

/** 续期可能重新签发并部署，给足超时。 */
export const RENEW_TIMEOUT_MS = 60_000

/** 调 ssl 插件方法：`ssl('list')` → `POST /api/v1/invoke/ssl/ssl.list`。 */
export function ssl<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  return invoke<T>(SSL_PLUGIN_ID, method, params)
}

/** 需要更长超时的 ssl 方法（invoke 不暴露超时参数，仍走同一个 client）。 */
export function sslWithTimeout<T>(
  method: string,
  params: Record<string, unknown>,
  timeoutMs: number,
): Promise<T> {
  return apiFetch<T>(
    `/api/v1/invoke/${SSL_PLUGIN_ID}/${SSL_PLUGIN_ID}.${encodeURIComponent(method)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      timeoutMs,
    },
  )
}

/** GET /api/v1/plugins → 已登记插件视图。 */
export async function fetchPlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<PluginListResult>(PLUGINS_PATH)
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 按插件 id 判定可用性。 */
export function availabilityOf(plugins: InstalledPlugin[], id: string): 'missing' | 'disabled' | 'ready' {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** GET /api/v1/scheduler/tasks → 内核定时任务。 */
export async function fetchTasks(): Promise<SchedulerTask[]> {
  const data = await apiGet<SchedulerListResult>(SCHEDULER_TASKS_PATH)
  return Array.isArray(data.tasks) ? data.tasks : []
}

/** 错误 → 可读文案（message + hint，保留后端原文）。 */
export function errText(err: unknown): string {
  const api = toApiError(err)
  const message = api.message || '未知错误'
  return api.hint && !message.includes(api.hint) ? `${message}｜${api.hint}` : message
}

/** 时间格式化（共享实现，空值 → 「—」）。 */
export const fmtTime = formatTime

/** 剩余天数：非数字返回 null（不伪装成 0）。 */
export function daysOf(cert: { days_left?: number }): number | null {
  return typeof cert.days_left === 'number' && Number.isFinite(cert.days_left) ? cert.days_left : null
}

/** 到期分级：expired / soon（30 天内）/ ok。 */
export function severity(cert: {
  days_left?: number
  expired?: boolean
  expiring_soon?: boolean
}): 'expired' | 'soon' | 'ok' {
  const days = daysOf(cert)
  if (cert.expired || (days !== null && days < 0)) return 'expired'
  if (cert.expiring_soon || (days !== null && days <= 30)) return 'soon'
  return 'ok'
}

/** 剩余天数的短语。 */
export function daysLabel(days: number | null): string {
  if (days === null) return '有效期未知'
  return days < 0 ? `已过期 ${Math.abs(days)} 天` : `剩余 ${days} 天`
}

/** 本视图的 i18n 取词：key 统一前缀 certlife.；缺 key 回退中文兜底。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`certlife.${key}`, params, fallback) || fallback
}
