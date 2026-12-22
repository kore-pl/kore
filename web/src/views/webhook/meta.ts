// 通知通道的受控词表与展示名：与 internal/core/httpapi/webhook.go 的
// webhookEvents / channelSeverities / channelIMKinds 逐项对齐（G-24 显式 schema）。
// 词表是后端契约的一部分，前端只做展示映射，不增不减。
import type { ChannelKind, ChannelTarget, ImKind } from './api'

export interface Option<T extends string> {
  value: T
  label: string
  hint?: string
}

/** 可订阅的告警来源（后端 webhookEvents）。 */
export const EVENT_OPTIONS: Option<string>[] = [
  { value: 'audit', label: '安全与权限', hint: '登录失败、越权被拒、敏感配置变更' },
  { value: 'plugin', label: '插件异常', hint: '插件崩溃、启动失败、反复重启' },
  { value: 'resource', label: '资源红线', hint: '内存 / CPU / 磁盘触到硬红线' },
  { value: 'slot', label: '常驻槽位', hint: '常驻插件超过推荐槽位' },
]

/** 告警级别（后端 channelSeverities）。 */
export const SEVERITY_OPTIONS: Option<string>[] = [
  { value: 'critical', label: '严重' },
  { value: 'warning', label: '警告' },
  { value: 'info', label: '提示' },
]

/** IM 机器人类型（后端 channelIMKinds）。 */
export const IM_KIND_OPTIONS: Option<ImKind>[] = [
  { value: 'wecom', label: '企业微信', hint: '群机器人 Webhook，不需要加签' },
  { value: 'dingtalk', label: '钉钉', hint: '安全设置选「加签」时填密钥' },
  { value: 'feishu', label: '飞书', hint: '开启签名校验时填密钥' },
]

/** 渠道类型：IM 在后端统一是 im + im_kind，这里拆成三个易选项。 */
export const KIND_OPTIONS: Option<'webhook' | 'email' | ImKind>[] = [
  { value: 'webhook', label: 'Webhook', hint: '向你的 HTTP 接口 POST 一条 JSON' },
  { value: 'email', label: '邮件', hint: '通过你的 SMTP 服务器发信' },
  { value: 'wecom', label: '企业微信机器人', hint: '群机器人 Webhook' },
  { value: 'dingtalk', label: '钉钉机器人', hint: '群机器人 Webhook + 可选加签' },
  { value: 'feishu', label: '飞书机器人', hint: '群机器人 Webhook + 可选签名' },
]

/** 各 IM 机器人的配置指引（旧版 webhook.js 的 IM_HINT 原文迁移）。 */
export const IM_HINT: Record<ImKind, string> = {
  wecom: '在企业微信群 → 群机器人 → 添加机器人，复制 Webhook 地址。企业微信不需要加签。',
  dingtalk: '在钉钉群 → 群设置 → 机器人 → 自定义，复制 Webhook 地址；安全设置选「加签」时把密钥填到上面。',
  feishu: '在飞书群 → 设置 → 群机器人 → 添加「自定义机器人」，复制 Webhook 地址；开启签名校验时把密钥填到上面。',
}

/** SMTP 加密方式。 */
export const TLS_OPTIONS: Option<'starttls' | 'ssl' | 'none'>[] = [
  { value: 'starttls', label: 'STARTTLS（常用，587）' },
  { value: 'ssl', label: 'SSL 直连（465）' },
  { value: 'none', label: '明文（25，仅本机中继）' },
]

const EVENT_LABEL: Record<string, string> = Object.fromEntries(
  EVENT_OPTIONS.map((item) => [item.value, item.label]),
)
const SEVERITY_LABEL: Record<string, string> = Object.fromEntries(
  SEVERITY_OPTIONS.map((item) => [item.value, item.label]),
)
const IM_LABEL: Record<string, string> = Object.fromEntries(
  IM_KIND_OPTIONS.map((item) => [item.value, item.label]),
)

/** 事件名 → 人话；未知值原样返回，绝不吞成「未知」。 */
export function eventLabel(value: string): string {
  if (value === 'webhook_test') return '测试事件'
  return EVENT_LABEL[value] ?? value
}

/** 级别 → 人话。 */
export function severityLabel(value: string): string {
  return SEVERITY_LABEL[value] ?? value
}

/** 通道类型徽标文案（邮件 / IM 细分到具体机器人）。 */
export function kindBadge(target: ChannelTarget): string {
  if (target.kind === 'email') return '邮件'
  if (target.kind === 'im') return IM_LABEL[target.im?.kind ?? ''] ?? 'IM 机器人'
  return 'Webhook'
}

/** SMTP 加密方式的短标签（列表里只显示短名，完整说明在表单下拉里）。 */
export function tlsLabel(value: string): string {
  if (value === 'starttls') return 'STARTTLS'
  if (value === 'ssl') return 'SSL'
  if (value === 'none') return '明文'
  return value || '默认'
}

/** 通道的一句话摘要：地址或服务器，永远不含密钥。 */
export function targetSummary(target: ChannelTarget): string {
  if (target.kind === 'email' && target.email) {
    return `${target.email.host}:${target.email.port} · ${target.email.recipients.length} 个收件人`
  }
  if (target.kind === 'im' && target.im) {
    return target.url || '未填写机器人地址'
  }
  return target.url || '未填写接收地址'
}

/** 订阅摘要：推送哪些事件、哪些级别。 */
export function subscriptionText(target: ChannelTarget): string {
  const events = target.events.map(eventLabel).join('、') || '未选择事件'
  const severities = target.severities.map(severityLabel).join('、') || '未选择级别'
  return `${events} · ${severities}`
}

/** 把 kind 选项拆回后端的 kind / im_kind。 */
export function splitKind(value: string): { kind: ChannelKind; imKind: ImKind } {
  if (value === 'webhook') return { kind: 'webhook', imKind: 'wecom' }
  if (value === 'email') return { kind: 'email', imKind: 'wecom' }
  return { kind: 'im', imKind: (value as ImKind) ?? 'wecom' }
}
