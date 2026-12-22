// dns 插件的调用封装与展示文案。
// 契约：POST /api/v1/invoke/dns/dns.<method>，清单来自 ../kore-plugin-dns/info.json 的 method_capabilities。
import { apiPost, invoke, toApiError } from '../../api/client'
import type { Listening } from './types'

/** 插件 id（info.json id）。 */
export const PLUGIN_ID = 'dns'
/** invoke 路径前缀（需要自定义超时 / 中断时拼完整路径）。 */
export const INVOKE_BASE = `/api/v1/invoke/${PLUGIN_ID}/`

/** 调用的可选控制项：超时与中断信号（视图卸载时 abort）。 */
export interface CallOptions {
  timeoutMs?: number
  signal?: AbortSignal
}

/** 调 dns 插件方法（方法名不带 dns. 前缀；record.add 这类带点的照原样传）。 */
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

/** 是否「插件没装 / 没启用」类错误。 */
export function isPluginMissing(err: unknown): boolean {
  const apiError = toApiError(err)
  return apiError.code === 'E_NOTFOUND' || /未知方法|未安装|未启用|未找到插件/.test(apiError.message)
}

/** 可查询类型（覆盖日常 90% 的查询，不让人记类型表）。 */
export const QUERY_TYPES: string[] = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS']

/** 可写类型：比查询少 NS（区域结构记录，改错会破坏整个区域）；SRV 可写但不常查。 */
export const WRITE_TYPES: string[] = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV']

/** 类型说明（表格与下拉复用的同一份）。 */
export const TYPE_HINT: Record<string, string> = {
  A: 'IPv4 地址',
  AAAA: 'IPv6 地址',
  CNAME: '别名指向',
  MX: '邮件服务器',
  TXT: '文本记录（SPF / 校验）',
  NS: '权威域名服务器',
  SRV: '服务定位',
  SOA: '区域起始授权',
}

/** 写记录时的值提示（按类型）。 */
export const WRITE_VALUE_HINT: Record<string, string> = {
  A: '例如 192.0.2.10（IPv4 地址）',
  AAAA: '例如 2001:db8::10（IPv6 地址）',
  CNAME: '例如 target.example.com（域名）',
  MX: '例如 10 mail.example.com（优先级 空格 域名）',
  TXT: '例如 v=spf1 -all（文本内容）',
  SRV: '例如 0 5 443 srv.example.com（优先级 权重 端口 目标）',
}

/** 引擎展示名（与 dnsop.engineNames 同口径；未知原样返回）。 */
export function engineLabel(id: string): string {
  switch (id) {
    case 'systemd-resolved':
      return 'systemd-resolved'
    case 'dnsmasq':
      return 'dnsmasq'
    case 'bind9':
      return 'BIND9（named）'
    case 'coredns':
      return 'CoreDNS'
    case 'auto':
      return '自动选择'
    default:
      return id || '未检测到'
  }
}

/** 开机自启状态：后端是 systemd 原样字符串，兼容布尔只是展示口径统一。 */
export function enabledLabel(value: string | boolean | undefined): string {
  if (value === true || value === 'enabled' || value === 'true') return '已开启'
  if (value === false || value === 'disabled' || value === 'false') return '未开启'
  if (value === 'static') return '静态（由系统管理）'
  if (value === 'masked') return '已屏蔽'
  return '—'
}

/** 监听套接字的可读形式：addr:port/proto。 */
export function listeningText(items: Listening[] | null): string {
  if (!items || items.length === 0) return '未发现 53 端口监听'
  return items.map((item) => `${item.addr}:${item.port}/${item.proto}`).join('；')
}
