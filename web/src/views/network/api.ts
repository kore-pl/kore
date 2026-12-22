// network 插件的调用封装与展示文案。
// 契约：POST /api/v1/invoke/network/network.<method>（docs/FRONTEND.md §业务方法调用形态）；
// 方法清单来自 ../kore-plugin-network/info.json 的 method_capabilities（13 个）。
import { apiPost, invoke, toApiError } from '../../api/client'

/** 插件 id（info.json id）。 */
export const PLUGIN_ID = 'network'
/** invoke 路径前缀（需要自定义超时 / 中断时拼完整路径）。 */
export const INVOKE_BASE = `/api/v1/invoke/${PLUGIN_ID}/`

/** 调用的可选控制项：超时与中断信号（视图卸载时 abort）。 */
export interface CallOptions {
  timeoutMs?: number
  signal?: AbortSignal
}

/**
 * 调 network 插件方法。只传方法名（不带 network. 前缀）：
 * call('ifaceList') → POST /api/v1/invoke/network/network.ifaceList。
 * 不传控制项时走共享 invoke（默认 15s 超时）。
 */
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

/** 是否「插件没装 / 没启用」类错误（内核 E_NOTFOUND 或 supervisor 的插件不存在）。 */
export function isPluginMissing(err: unknown): boolean {
  const apiError = toApiError(err)
  return apiError.code === 'E_NOTFOUND' || /未知方法|未安装|未启用|未找到插件/.test(apiError.message)
}

/** 网络管理后端的中文名（backend 常量见 netop/types.go:19-29）。 */
export function backendLabel(id: string): string {
  switch (id) {
    case 'netplan':
      return 'netplan'
    case 'networkmanager':
      return 'NetworkManager'
    case 'systemd-networkd':
      return 'systemd-networkd'
    case 'iproute2':
      return 'iproute2（仅运行期，不持久化）'
    case 'none':
      return '未检测到网络管理栈'
    default:
      return id || '未检测到网络管理栈'
  }
}

/** 管理网卡判定依据（management_source）。 */
export function managementSourceLabel(source: string): string {
  switch (source) {
    case 'ssh_connection':
      return 'SSH 连接反推或显式指认'
    case 'default_route':
      return '默认路由推断'
    default:
      return '未判定'
  }
}

/** 网卡连接状态：state 是归一值，oper_state 是内核原值（未知时一并展示）。 */
export function ifaceStateLabel(state: string, operState: string): string {
  if (state === 'up') return '已连接'
  if (state === 'down') return '未连接'
  return operState ? `状态未知（${operState}）` : '状态未知'
}

/** 网卡状态对应的语义色档（与 StatusDot tone 同口径）。 */
export function ifaceStateTone(state: string): 'ok' | 'warn' | 'na' {
  if (state === 'up') return 'ok'
  if (state === 'down') return 'warn'
  return 'na'
}

/** 风险等级文案（RiskNone/Low/Medium/High）。 */
export function riskLabel(level: string): string {
  switch (level) {
    case 'high':
      return '高风险 · 可能断网'
    case 'medium':
      return '有影响'
    case 'low':
      return '低风险'
    case 'none':
      return '无风险'
    default:
      return level || '未评估'
  }
}

/** 风险等级的样式后缀（CSS 类 net-risk-<tone>）。 */
export function riskTone(level: string): 'high' | 'med' | 'low' | 'none' {
  if (level === 'high') return 'high'
  if (level === 'medium') return 'med'
  if (level === 'low') return 'low'
  return 'none'
}

/** 连通性探测方式（method）。 */
export function probeMethodLabel(method: string): string {
  switch (method) {
    case 'neighbor':
      return '邻居表（不需要 root）'
    case 'tcp':
      return 'TCP 连接'
    case 'dns':
      return '系统解析器'
    case 'icmp':
      return 'ICMP'
    default:
      return '未探测'
  }
}

/** 监听暴露面：全地址优先，其次回环 / 指定地址。 */
export function listenerScopeLabel(scope: string, exposed: boolean): string {
  if (exposed) return '对外'
  if (scope === 'loopback') return '仅本机'
  if (scope === 'any') return '全地址'
  return '指定地址'
}

/** system DNS 配置来源（state.source）。 */
export function dnsSourceLabel(source: string): string {
  if (source === 'systemd-resolved') return 'systemd-resolved（stub）'
  if (source === 'static') return '静态 /etc/resolv.conf'
  return '未知来源'
}

/** 计划动作的中文名（plan.action）。 */
export function actionLabel(action: string): string {
  switch (action) {
    case 'iface.set':
      return '修改网卡地址'
    case 'iface.up':
      return '启用网卡'
    case 'iface.down':
      return '停用网卡'
    case 'route.add':
      return '添加路由'
    case 'route.delete':
      return '删除路由'
    case 'dns.set':
      return '修改系统 DNS'
    default:
      return action || '变更'
  }
}
