// SSL 视图的数据访问层与展示工具：所有请求都经共享 web/src/api/client.ts
//（CSRF / 超时 / 错误归一化），本文件不做第二套 fetch 封装。
import { apiGet, apiPost, apiFetch, invoke, toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import { formatTime } from '../../utils/format'
import type {
  InstalledPlugin,
  PluginListResult,
  SchedulerCreateInput,
  SchedulerListResult,
  SchedulerTask,
} from './types'

/** ssl 插件 id（info.json.id）。 */
export const SSL_PLUGIN_ID = 'ssl'
/** 内核调度任务端点（ADR-0019）。 */
export const SCHEDULER_TASKS_PATH = '/api/v1/scheduler/tasks'
/** 内核已装插件端点。 */
export const PLUGINS_PATH = '/api/v1/plugins'
/** 自动续期默认计划：每天 03:00 检查，到期前才重签。 */
export const RENEW_SCHEDULE = '0 3 * * *'

/**
 * 超时分层：探测 / 签发 / 部署都是真实网络与磁盘动作，默认 15s 不够。
 * 数值只影响客户端放弃等待的时间，不代表服务端已停止（服务端仍会完成并落盘）。
 */
export const TIMEOUT = {
  default: 15_000,
  probe: 30_000,
  issue: 180_000,
  deploy: 120_000,
  renew: 60_000,
  write: 30_000,
} as const

/**
 * 调 ssl 插件方法：`ssl('list')` → `POST /api/v1/invoke/ssl/ssl.list`。
 * 需要更长超时时走同一个 client 的 apiFetch（invoke 不暴露超时参数）。
 */
export function ssl<T>(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
  if (!timeoutMs) return invoke<T>(SSL_PLUGIN_ID, method, params)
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

/** POST /api/v1/scheduler/tasks → 创建任务（插件无权自建，必须由前端经内核 API 落库）。 */
export function createTask(input: SchedulerCreateInput): Promise<SchedulerTask> {
  return apiPost<SchedulerTask>(SCHEDULER_TASKS_PATH, input)
}

/** 错误 → 可读文案：白话 message + hint，不吞、不改写成「未知错误」。 */
export function errText(err: unknown): string {
  const api = toApiError(err)
  const message = api.message || '未知错误'
  return api.hint && !message.includes(api.hint) ? `${message}｜${api.hint}` : message
}

/** catch 到的任意值归一成 ApiError（拆 code / status / hint 时用）。 */
export function asApiError(err: unknown): ApiError {
  return toApiError(err)
}

/** 时间格式化（共享实现，空值 → 「—」）。 */
export const fmtTime = formatTime

/** 剩余天数的语气：过期红 / 30 天内黄 / 其余绿 / 未知灰。 */
export function daysTone(days: number | null | undefined): 'ok' | 'warn' | 'fail' | 'na' {
  if (days === null || days === undefined || !Number.isFinite(days)) return 'na'
  if (days < 0) return 'fail'
  if (days < 30) return 'warn'
  return 'ok'
}

/** 剩余天数的人话文案。 */
export function daysLabel(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days)) return '有效期未知'
  return days < 0 ? `已过期 ${Math.abs(days)} 天` : `剩余 ${days} 天`
}

/** 部署三态的中文标签（服务端 state：issued / deployed / deploy_failed）。 */
export const DEPLOY_LABEL: Record<string, string> = {
  issued: '已签发 · 未部署',
  deployed: '已部署生效',
  deploy_failed: '部署失败',
}

/** 部署三态的语气。 */
export const DEPLOY_TONE: Record<string, 'ok' | 'warn' | 'fail'> = {
  issued: 'warn',
  deployed: 'ok',
  deploy_failed: 'fail',
}

/**
 * 部署重试状态的人话文案（证书行与部署面板共用）。
 * 字段来自 DeployRecord / RetryStatus；缺字段按保守默认值处理。
 */
export function retryText(rec: {
  state?: string
  attempts?: number
  max_attempts?: number
  next_retry_at?: string
  alert_raised?: boolean
} | null): string {
  if (!rec) return '—'
  const attempts = typeof rec.attempts === 'number' ? rec.attempts : 0
  const max = typeof rec.max_attempts === 'number' ? rec.max_attempts : 5
  if (rec.state === 'deployed') return '已生效'
  if (rec.alert_raised) return `已停用（${attempts}/${max} 次，超上限）`
  let text = `${attempts}/${max} 次`
  if (rec.next_retry_at) text += ` · 下次 ${fmtTime(rec.next_retry_at)}`
  return text
}

/** 本视图的 i18n 取词：key 统一前缀 ssl.；缺 key 回退中文兜底，绝不显示 key 名。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`ssl.${key}`, params, fallback) || fallback
}
