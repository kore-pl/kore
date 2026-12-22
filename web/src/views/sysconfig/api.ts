// sysconfig 插件的调用封装与写能力判定。
// 契约：POST /api/v1/invoke/sysconfig/sysconfig.<method>；
// 方法清单来自 kore-plugin-sysconfig/info.json 的 method_capabilities，
// 结果形状见同仓 internal/sysconfig/types.go（本视图 types.ts 逐项对照）。
import { apiPost, invoke, toApiError } from '../../api/client'
import type {
  Capabilities,
  DiskListResult,
  HostsResult,
  HostsWriteEntry,
  HostnameResult,
  MountWriteParams,
  Overview,
  SwapResult,
  SwapWriteParams,
  SysctlResult,
  SysctlWriteItem,
  TimezoneResult,
  WriteAvailability,
  WriteReceipt,
} from './types'

/** 插件 id（info.json 的 id）。 */
export const PLUGIN_ID = 'sysconfig'
/** invoke 路径前缀（需要自定义超时 / 中断时拼完整路径）。 */
export const INVOKE_BASE = `/api/v1/invoke/${PLUGIN_ID}/`

/** 调用的可选控制项：超时与中断信号（视图卸载时 abort 在途只读请求）。 */
export interface CallOptions {
  timeoutMs?: number
  signal?: AbortSignal
}

/** 调 sysconfig 方法（方法名不带 sysconfig. 前缀；hostname.get 这类带点的照原样传）。 */
export function call<T>(
  method: string,
  params: Record<string, unknown> = {},
  options: CallOptions = {},
): Promise<T> {
  if (options.timeoutMs === undefined && options.signal === undefined) {
    return invoke<T>(PLUGIN_ID, method, params)
  }
  return apiPost<T>(`${INVOKE_BASE}${PLUGIN_ID}.${method}`, params, options)
}

/** 按 info.json 的 method_capabilities 收口的调用面（不臆造动词）。 */
export const sysApi = {
  // 只读（都接受中断信号）
  overview: (options?: CallOptions) => call<Overview>('overview', {}, options),
  hostname: (options?: CallOptions) => call<HostnameResult>('hostname.get', {}, options),
  timezone: (options?: CallOptions) => call<TimezoneResult>('timezone.get', {}, options),
  swap: (options?: CallOptions) => call<SwapResult>('swap.get', {}, options),
  hosts: (options?: CallOptions) => call<HostsResult>('hosts.get', {}, options),
  sysctl: (options?: CallOptions) => call<SysctlResult>('sysctl.get', {}, options),
  disk: (options?: CallOptions) => call<DiskListResult>('disk.list', {}, options),
  capabilities: (options?: CallOptions) => call<Capabilities>('capabilities', {}, options),

  // 写（不中断：请求已发出就必须拿到真实回执）
  setHostname: (hostname: string) => call<WriteReceipt>('hostname.set', { hostname }),
  setTimezone: (timezone: string) => call<WriteReceipt>('timezone.set', { timezone }),
  setSwap: (params: SwapWriteParams) => call<WriteReceipt>('swap.set', { ...params }),
  setHosts: (entries: HostsWriteEntry[]) => call<WriteReceipt>('hosts.set', { entries }),
  setSysctl: (key: string, value: string) => call<WriteReceipt>('sysctl.set', { key, value }),
  persistSysctl: (items: SysctlWriteItem[]) => call<WriteReceipt>('sysctl.persist', { items }),
  mount: (params: MountWriteParams) => call<WriteReceipt>('disk.mount', { ...params }),
  umount: (mountPoint: string, persist: boolean) =>
    call<WriteReceipt>('disk.umount', { mount_point: mountPoint, persist }),
}

/** 是否「插件没装 / 没启用」类错误（内核 bus 对未安装插件返回 E_NOTFOUND）。 */
export function isPluginMissing(err: unknown): boolean {
  const apiError = toApiError(err)
  return apiError.code === 'E_NOTFOUND' || /未安装|未启用|未 enable|插件不存在/.test(apiError.message)
}

/** 某项写操作当前的闸门结论：是否可用 + 不可用的人话原因。 */
export interface WriteGate {
  available: boolean
  reason: string
}

/**
 * 合并两处真源得到写闸门：
 * 1. capabilities.methods[]（插件声明的逐方法可用性，含 root / 通道判定）；
 * 2. 只读结果自带的 writable / blocked_reason（同一闸门的运行时投影）。
 * capabilities 没覆盖到的方法（如 sysctl.persist）只能靠第 1 处，读不到时按不可写处理。
 */
export function gateFor(
  caps: Capabilities | null,
  method: string,
  availability?: WriteAvailability | null,
): WriteGate {
  const declared = (caps?.methods ?? []).find((item) => item.method === method)
  if (declared && availability) {
    // 两处真源取更严格的结论：任一处说不可写就按不可写处理（fail-closed）。
    const available = declared.available && availability.writable
    return {
      available,
      reason: available ? '' : declared.reason || availability.blocked_reason || '',
    }
  }
  if (declared) return { available: declared.available, reason: declared.reason ?? '' }
  if (availability) {
    return { available: availability.writable, reason: availability.blocked_reason ?? '' }
  }
  return {
    available: false,
    reason: '写能力清单还没加载出来，无法确认当前是否可写；请刷新页面后再试。',
  }
}

/** 统计写方法里当前可用的数量（概览条用）。 */
export function writeMethodCounts(caps: Capabilities | null): { available: number; total: number } {
  const writes = (caps?.methods ?? []).filter((item) => item.effect === 'write')
  return { available: writes.filter((item) => item.available).length, total: writes.length }
}

/** 把写操作的错误转成可执行的一段话：保留插件原文，再补「这一步该怎么办」。 */
export function describeWriteError(err: unknown): string {
  const apiError = toApiError(err)
  let text = apiError.message || '执行失败'
  if (apiError.code === 'E_NEED_ROOT') {
    text += ' 请确认 kored 以 root 运行，或升级到带受控提权通道的内核版本后再试。'
  } else if (apiError.code === 'E_UPSTREAM') {
    text += ' 如果反复失败，请在宿主终端核对配置是否真的写入。'
  } else if (apiError.code === 'E_INVALID' && apiError.hint) {
    text += ` ${apiError.hint}`
  }
  return text
}

/** 阻塞缺口类别的中文短标签（kind 是插件给的结构化值，不直接展示给用户）。 */
export function blockerKindLabel(kind: string): string {
  switch (kind) {
    case 'root_action_shape':
      return '命令权限'
    case 'root_action_tail':
      return '参数通道'
    case 'block_write_class':
      return '受控块写'
    case 'file_write_class':
      return '文件写入'
    case 'file_write_model':
      return '文件写模型'
    case 'privilege_channel':
      return '提权通道'
    default:
      return kind || '未知限制'
  }
}
