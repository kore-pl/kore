// 批量操作的 API 适配：只经共享 web/src/api/client.ts（CSRF / 超时 / 错误归一化）。
// 契约见 ./types.ts 文件头。
import { ApiError, apiGet, apiPost, toApiError } from '../../api/client'
import type { PluginAvailability } from './types'

/** 插件列表端点（internal/core/httpapi/handlers_plugins.go）。 */
const PLUGINS_PATH = '/api/v1/plugins'

/** 读取目标列表的超时。 */
export const LIST_TIMEOUT_MS = 30_000
/** 单条批量动作的超时：容器重启要等优雅退出，站点启停要跑 nginx 校验与重载。 */
export const ACTION_TIMEOUT_MS = 120_000

/** /api/v1/plugins 的精简条目（只取判定可用性的字段）。 */
export interface InstalledPluginLite {
  id: string
  enabled: boolean
  version?: string
}

/** 读已装插件清单。 */
export async function fetchInstalledPlugins(): Promise<InstalledPluginLite[]> {
  const data = await apiGet<{ plugins?: InstalledPluginLite[] }>(PLUGINS_PATH)
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 按插件 id 判定可用性。 */
export function pluginAvailability(plugins: InstalledPluginLite[], id: string): PluginAvailability {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/**
 * 调插件方法：`invokeBatch('site', 'enable', { domain })` → POST /api/v1/invoke/site/site.enable。
 * 与共享 invoke() 同一路径形态；这里直接用 apiPost 是为了把 AbortSignal 传进去，
 * 视图卸载时能真正中止在途请求（共享 invoke 没有 init 参数，本视图不改共享文件）。
 */
export function invokeBatch<T>(
  plugin: string,
  method: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = ACTION_TIMEOUT_MS,
): Promise<T> {
  const id = encodeURIComponent(plugin)
  return apiPost<T>(`/api/v1/invoke/${id}/${id}.${encodeURIComponent(method)}`, params, {
    signal,
    timeoutMs,
  })
}

/** 用户可见的错误正文：白话 message，去掉历史上拼进来的 E_ 前缀。 */
export function errText(err: unknown): string {
  const error = toApiError(err)
  return (error.message || '未知错误').replace(/^E_[A-Z_]+[：:]\s*/, '')
}

/** 「怎么办」：按错误码 / detail.reason 给下一步；未收录时用后端 hint。 */
export function errHint(err: unknown): string {
  const error = toApiError(err)
  const detail = error.detail
  const detailText =
    typeof detail === 'string' ? detail : detail === undefined || detail === null ? '' : JSON.stringify(detail)
  if (error.code === 'E_NEED_ROOT' || detailText.includes('need_root')) {
    return '需要宿主授权：请管理员给 Kore 运行用户相应权限后重试。'
  }
  if (error.code === 'E_NOTFOUND') return '请确认对应插件已安装并启用后重试。'
  if (error.code === 'E_TIMEOUT') return '操作超时：目标可能仍在处理，请稍后在对应页面核对状态再重试。'
  if (error.code === 'E_UNAUTHORIZED') return '登录状态已失效：请重新登录后再试。'
  if (error.status === 403) return '没有权限执行该操作，请确认当前账号有管理权限。'
  if (error.hint) return error.hint
  return '请检查该目标的当前状态后单独重试。'
}

/** 是否是「插件不可用（未安装 / 未启用）」这类错误。 */
export function isPluginUnavailable(err: unknown): boolean {
  const error = toApiError(err)
  if (error.code !== 'E_NOTFOUND') return false
  return /plugin|插件|site|container|未安装|未启用/.test(`${error.message} ${String(error.detail ?? '')}`)
}

/** 是否是请求被主动中止（视图卸载 / 新一批覆盖）。 */
export function isAborted(err: unknown): boolean {
  return err instanceof ApiError ? err.code === 'E_ABORTED' : false
}
