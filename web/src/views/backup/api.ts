// 备份视图的 API 封装：一律走 web/src/api/client.ts，不直接 fetch。
// - 插件业务方法：POST /api/v1/invoke/backup/backup.<action>（完整限定名，inventory §9）
// - 插件登记表：GET /api/v1/plugins（判断插件是否安装 / 启用）
// - 定时任务：/api/v1/scheduler/tasks（ADR-0019；插件侧不实现调度）
import { apiDelete, apiGet, apiPost, invoke } from '../../api/client'
import type { InstalledPlugin, PluginListResult, SchedulerCreateInput, SchedulerTask, SchedulerTaskList } from './types'

/** 备份插件 id（info.json 的 id）。 */
export const BACKUP_ID = 'backup'
/** 已装插件登记表。 */
export const PLUGINS_PATH = '/api/v1/plugins'
/** 内核调度器任务端点（ADR-0019）。 */
export const SCHEDULER_PATH = '/api/v1/scheduler/tasks'

// 超时按操作的真实耗时上限设置（共享 apiFetch 默认 15s，只适合只读小请求）：
/** 打包 / 还库 / 快照这类长任务：30 分钟（与 schedule 的 timeout 上限一致）。 */
export const LONG_TIMEOUT_MS = 30 * 60_000
/** 识别恢复计划（只读解包）：2 分钟。 */
export const PLAN_TIMEOUT_MS = 2 * 60_000
/** 校验整包 sha256：10 分钟。 */
export const VERIFY_TIMEOUT_MS = 10 * 60_000
/** 保留策略清理：10 分钟。 */
export const RETENTION_TIMEOUT_MS = 10 * 60_000
/** 单块上传 / 下载：2 分钟。 */
export const TRANSFER_TIMEOUT_MS = 2 * 60_000
/** 配置读写：30 秒。 */
export const CONFIG_TIMEOUT_MS = 30_000

/** invoke 的扩展参数：放宽超时、随组件卸载中断。 */
export interface InvokeOptions {
  timeoutMs?: number
  signal?: AbortSignal
}

/**
 * 调备份插件方法。
 * 不传选项时走共享 invoke（默认超时）；传了超时 / 中断信号时用同一条 invoke 路径的 apiPost，
 * 让打包、恢复这类长任务不会在 15s 被误掐断，并能在视图卸载时取消。
 */
export function invokeBackup<T>(
  method: string,
  params: Record<string, unknown> = {},
  options: InvokeOptions = {},
): Promise<T> {
  if (options.timeoutMs === undefined && options.signal === undefined) {
    return invoke<T>(BACKUP_ID, method, params)
  }
  const id = encodeURIComponent(BACKUP_ID)
  return apiPost<T>(`/api/v1/invoke/${id}/${id}.${encodeURIComponent(method)}`, params, {
    timeoutMs: options.timeoutMs,
    signal: options.signal,
  })
}

/** 读取已装插件（插件缺失 / 未启用时本视图只显示可操作空态）。 */
export function fetchPlugins(): Promise<InstalledPlugin[]> {
  return apiGet<PluginListResult>(PLUGINS_PATH).then((data) =>
    Array.isArray(data.plugins) ? data.plugins : [],
  )
}

/** 读取内核定时任务。 */
export function fetchSchedulerTasks(signal?: AbortSignal): Promise<SchedulerTask[]> {
  return apiGet<SchedulerTaskList>(SCHEDULER_PATH, { signal }).then((data) =>
    Array.isArray(data.tasks) ? data.tasks : [],
  )
}

/** 新建内核定时任务。 */
export function createSchedulerTask(input: SchedulerCreateInput, signal?: AbortSignal): Promise<unknown> {
  return apiPost<unknown>(SCHEDULER_PATH, input, { signal })
}

/** 删除内核定时任务。 */
export function deleteSchedulerTask(id: string, signal?: AbortSignal): Promise<unknown> {
  return apiDelete<unknown>(`${SCHEDULER_PATH}/${encodeURIComponent(id)}`, { signal })
}
