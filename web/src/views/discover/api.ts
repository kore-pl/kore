// discover 插件与增强插件的调用封装。
// 业务方法一律 POST /api/v1/invoke/<plugin>/<plugin>.<method>，方法名带域前缀；
// 方法清单来自 kore-plugin-discover/info.json 的 method_capabilities，不臆造动词。
import { apiGet, apiPost, toApiError } from '../../api/client'
import type {
  ConfigGetResult,
  ContainerEntry,
  InstalledPlugin,
  ListeningPort,
  ProcessDetail,
  ProcessEntry,
  ProcessListener,
  Service,
  Summary,
} from './types'

/** 本视图的主插件 id。 */
export const PLUGIN_ID = 'discover'

/** process.list 的拉取上限（插件硬上限 500，这里取 400 与旧版一致）。 */
export const MAX_PROCS = 400

/** 单次调用的可选控制项：中断信号与超时。 */
export interface CallOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

/** 调任意插件方法；给了 signal / timeout 时走 apiPost 的请求级控制。 */
export function call<T>(
  plugin: string,
  method: string,
  params: Record<string, unknown> = {},
  options: CallOptions = {},
): Promise<T> {
  const path = `/api/v1/invoke/${plugin}/${plugin}.${method}`
  if (options.signal === undefined && options.timeoutMs === undefined) {
    return apiPost<T>(path, params)
  }
  return apiPost<T>(path, params, options)
}

/** discover 的四个业务方法（refresh=true 绕过插件 30s 缓存强制重探）。 */
export const discoverApi = {
  summary: (refresh: boolean, signal?: AbortSignal) =>
    call<Summary>(PLUGIN_ID, 'summary', refresh ? { refresh: true } : {}, { signal }),
  services: (refresh: boolean, signal?: AbortSignal) =>
    call<Service[]>(PLUGIN_ID, 'services', refresh ? { refresh: true } : {}, { signal }),
  ports: (refresh: boolean, signal?: AbortSignal) =>
    call<ListeningPort[]>(PLUGIN_ID, 'ports', refresh ? { refresh: true } : {}, { signal }),
  config: (signal?: AbortSignal) => call<ConfigGetResult>(PLUGIN_ID, 'config.get', {}, { signal }),
}

/** 只读增强数据：进程 / 容器插件没装时整块降级，不影响主清单。 */
export const enrichApi = {
  processPorts: (signal?: AbortSignal) =>
    call<{ listeners?: ProcessListener[] }>('process', 'ports', {}, { signal }),
  processList: (signal?: AbortSignal) =>
    call<{ items?: ProcessEntry[] }>('process', 'list', { sort: 'mem', limit: MAX_PROCS }, { signal }),
  processDetail: (pid: number, signal?: AbortSignal) =>
    call<ProcessDetail>('process', 'detail', { pid }, { signal }),
  containers: (signal?: AbortSignal) =>
    call<{ containers?: ContainerEntry[] }>('container', 'list', { all: false }, { signal }),
}

/** 错误分类：决定是「去安装」「去升级」还是「重试」。 */
export type ErrorKind = 'notinstalled' | 'unsupported' | 'noperm' | 'platform' | 'error'

/**
 * 把错误归到可操作的几类。
 * E_NOTFOUND 有两种含义：内核找不到插件（没装），或已装插件不认识这个方法（版本旧）——
 * 后者用户该做的是升级，所以按错误原文区分，不一律糊成「去安装」。
 */
export function errorKind(err: unknown): ErrorKind {
  const e = toApiError(err)
  const msg = e.message || ''
  if (e.code === 'E_CONFLICT' || /未启用|未安装|not installed/i.test(msg)) return 'notinstalled'
  if (e.code === 'E_NOTFOUND' && /未知方法|unknown method/i.test(msg)) return 'unsupported'
  if (e.code === 'E_NOTFOUND') return 'notinstalled'
  if (
    e.code === 'E_NEED_ROOT' ||
    e.code === 'E_PERM' ||
    e.code === 'E_DENIED' ||
    e.status === 403
  ) {
    return 'noperm'
  }
  if (e.code === 'E_UNSUPPORTED') return 'platform'
  return 'error'
}

/** 增强调用的失败压成短标签：missing = 没装 / 没权限（用户去装就有），error = 其它。 */
export function quietKind(err: unknown): 'missing' | 'error' {
  const kind = errorKind(err)
  return kind === 'notinstalled' || kind === 'unsupported' || kind === 'noperm' || kind === 'platform'
    ? 'missing'
    : 'error'
}

/**
 * 读已装插件列表，用于区分「未安装 / 可升级 / 已最新仍缺方法」。
 * 返回 null 表示查询失败——不等于「未安装」，调用方不得据此下结论。
 */
export async function loadInstalledPlugins(): Promise<InstalledPlugin[] | null> {
  try {
    const data = await apiGet<{ plugins?: InstalledPlugin[] }>('/api/v1/plugins')
    return Array.isArray(data?.plugins) ? data.plugins : []
  } catch {
    return null
  }
}
