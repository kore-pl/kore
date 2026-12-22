// WAF 视图的纯格式化 / 校验函数：不依赖框架与 DOM，面板只拿结果做展示。
// 文案口径沿用旧 web/waf.js（中文、不出现 observe/enforce/off 这类内部枚举）。
import type { ApiError } from '../../api/client'
import type { LogEntry, NftElement } from './types'

/** 把 ApiError 压成一行可读结论（表单旁的消息位，不吞 code 语义）。 */
export function failureLine(err: ApiError, verb: string): string {
  if (err.code === 'E_NEED_ROOT') return '需要以 root 运行的 kore 服务：当前没有可用的提权通道。'
  const hint = err.hint && err.hint !== err.message ? `（${err.hint}）` : ''
  return `${verb}失败：${err.message || '原因未知'}${hint}`
}

/** 模式 → 用户语言。 */
export function modeText(mode: string | undefined | null): string {
  if (mode === 'observe') return '只记录不拦截'
  if (mode === 'enforce') return '直接拦截'
  if (mode === 'off') return '已关闭'
  if (!mode) return '未启用'
  return mode
}

/** 防护等级 → 用户语言。 */
export function levelText(level: string | undefined | null): string {
  if (level === 'loose') return '宽松'
  if (level === 'standard') return '标准'
  if (level === 'strict') return '严格'
  return '未启用'
}

/** nft 集合名 → 用户语言。 */
export function setText(set: string | undefined | null): string {
  if (set === 'banned4') return 'IPv4 封禁'
  if (set === 'banned6') return 'IPv6 封禁'
  return set || '—'
}

/** 封禁剩余时间：expires_s 优先，其次 timeout_s；都没有 = 永久。 */
export function remainText(item: NftElement | null | undefined): string {
  if (!item) return '—'
  if (!item.expires_s) return item.timeout_s ? '即将到期' : '永久'
  let left = Number(item.expires_s)
  if (!Number.isFinite(left) || left <= 0) return '不到 1 分钟后到期'
  const out: string[] = []
  if (left >= 86400) {
    out.push(`${Math.floor(left / 86400)} 天`)
    left %= 86400
  }
  if (left >= 3600) {
    out.push(`${Math.floor(left / 3600)} 小时`)
    left %= 3600
  }
  if (left >= 60 && out.length < 2) out.push(`${Math.floor(left / 60)} 分钟`)
  return out.length ? `${out.join(' ')}后到期` : '不到 1 分钟后到期'
}

/** nft 表达式 → 一句人能懂的话（原表达式仍会在第二行展示，便于核对）。 */
export function rulePurpose(summary: string | undefined | null): string {
  const text = String(summary ?? '')
  if (text.includes('@banned4')) return '封禁名单（IPv4）命中即丢包'
  if (text.includes('@banned6')) return '封禁名单（IPv6）命中即丢包'
  if (text.includes('meter') || text.includes('limit rate')) return '单 IP 扫描限速：SYN 过多即丢包'
  if (text.includes('ct count')) return '单 IP 并发连接上限：超过即丢包'
  return text || '—'
}

/** 规则动作 → 用户语言。 */
export function actionText(action: string | undefined | null): string {
  if (action === 'drop') return '拦截'
  if (action === 'accept') return '放行'
  if (action === 'log') return '只记录'
  return action || '—'
}

/** nft 规则 verdict → 用户语言。 */
export function verdictText(verdict: string | undefined | null): string {
  if (verdict === 'drop') return '拦截'
  if (verdict === 'accept') return '放行'
  return '只记录'
}

/** 日志结果 → 用户语言。 */
export function logActionText(action: string | undefined | null): string {
  return action === 'blocked' ? '已拦截' : '仅记录'
}

/** 二进制单位（1024 进制），与主壳 formatBytes 同口径；这里保留旧页的短写法。 */
export function bytesText(value: number | undefined | null): string {
  const n = Number(value) || 0
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KiB`
  return `${(n / 1048576).toFixed(1)} MiB`
}

/** sha256 → 12 位短摘要（表格里只露前缀，完整值进 title）。 */
export function shortSha(sum: string | undefined | null): string {
  const text = String(sum ?? '')
  return text ? `${text.slice(0, 12)}…` : '—'
}

/**
 * 前端 IP 预校验（与后端同一底线，但只做低成本格式检查）：
 * 返回空串表示通过，否则是给用户看的一句「错在哪、怎么改」。
 */
export function checkIp(raw: string): string {
  const value = String(raw ?? '').trim()
  if (!value) return '请填一个 IP 地址（例如 203.0.113.7）'
  if (!/^[0-9A-Fa-f:.]{2,45}(\/(\d{1,3}))?$/.test(value)) {
    return '格式看起来不对：只接受 IPv4/IPv6 地址或网段（如 203.0.113.0/24）'
  }
  const parts = value.split('/')
  if (parts.length === 2) {
    const prefix = Number(parts[1])
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return '网段前缀必须在 0–128 之间'
  }
  return ''
}

/** 命中聚合的一行：来源 IP 或规则。 */
export interface HitAggregate {
  key: string
  count: number
  blocked: number
  last: string
}

/** 命中聚合的结果。 */
export interface HitsAggregate {
  ips: HitAggregate[]
  rules: HitAggregate[]
}

/** 按来源 IP / 命中规则聚合日志，按次数降序（次数相同按 key 升序，结果稳定）。 */
export function aggregateHits(entries: LogEntry[] | null | undefined): HitsAggregate {
  const ips = new Map<string, HitAggregate>()
  const rules = new Map<string, HitAggregate>()
  for (const entry of entries ?? []) {
    if (!entry) continue
    const blocked = entry.action === 'blocked'
    const ip = String(entry.ip ?? '').trim()
    if (ip) {
      const row = ips.get(ip) ?? { key: ip, count: 0, blocked: 0, last: '' }
      row.count += 1
      if (blocked) row.blocked += 1
      if (!row.last && entry.time) row.last = entry.time
      ips.set(ip, row)
    }
    const rule = String(entry.rule_id ?? '').trim() || '（未标注规则）'
    const row = rules.get(rule) ?? { key: rule, count: 0, blocked: 0, last: '' }
    row.count += 1
    if (blocked) row.blocked += 1
    rules.set(rule, row)
  }
  const sort = (list: HitAggregate[]) =>
    list.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return { ips: sort([...ips.values()]), rules: sort([...rules.values()]) }
}

/** P1 两文件配对状态 → 用户语言（协议原值只进 title）。 */
export function pairText(pair: string | undefined | null): string {
  if (pair === 'both') return '两文件齐备（声明面 + 执行面）'
  if (pair === 'declaration_only') return '只有声明面（map 已定义但没有 if 消费，流量不变）'
  if (pair === 'server_only') return '只有执行面（server 引用未定义变量，配置可能不合法）'
  if (pair === 'none') return '两文件都不存在'
  return `未知配对状态（${pair || '空'}）`
}

/** 三态布尔 → 是 / 否 / 未返回（不把 undefined 说成否）。 */
export function yesNo(value: boolean | undefined | null): string {
  if (value === true) return '是'
  if (value === false) return '否'
  return '未返回'
}

/** 配置来源 → 用户语言。 */
export function configSourceText(source: string | undefined | null): string {
  if (source === 'file') return '插件配置文件'
  if (source === 'env') return '环境变量'
  if (source === 'default') return '内置默认值'
  return source || '未知来源'
}

/**
 * 判断状态里的 reason / hint 是否在说「没有 root 提权通道」。
 * 后端不一定把错误码 E_NEED_ROOT 原样放进 message（有时只有中文 hint），
 * 所以既认错误码，也认提权通道的几种固定说法；宁可判成只读，也不让人填完才失败。
 */
export function hasRootProblem(...parts: Array<string | undefined | null>): boolean {
  const text = parts.filter(Boolean).join(' ')
  if (!text) return false
  return /E_NEED_ROOT/.test(text) || /root-action|需\s*root|root\s*权限|以\s*root\s*运行|缺少\s*root/i.test(text)
}

/** 字符串按 UTF-8 计字节（后端上限按字节判定，不能拿字符数糊弄）。 */
export function utf8Bytes(text: string): number {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length
  return text.length
}

/** ApiError.detail 可能是对象，也可能是后端序列化后的 JSON 字符串；统一解析成对象。 */
export function parseDetail(detail: unknown): Record<string, unknown> {
  if (detail && typeof detail === 'object') return detail as Record<string, unknown>
  if (typeof detail === 'string' && detail.trim()) {
    try {
      const parsed: unknown = JSON.parse(detail)
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
    } catch {
      return {}
    }
  }
  return {}
}

/** 从错误 detail 里取执行步骤（L7 / P1 的 steps[]）。 */
export function detailSteps(
  detail: Record<string, unknown>,
): Array<{ action: string; ok: boolean; detail?: string }> {
  const steps = detail.steps
  if (!Array.isArray(steps)) return []
  return steps
    .filter((step): step is Record<string, unknown> => !!step && typeof step === 'object')
    .map((step) => ({
      action: String(step.action ?? ''),
      ok: step.ok === true,
      detail: typeof step.detail === 'string' ? step.detail : undefined,
    }))
}
