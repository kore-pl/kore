// 通知通道契约：逐项对应 internal/core/httpapi/handlers_webhook.go 与 webhook.go 的显式结构。
//   GET    /api/v1/webhook            → { targets, history }        （system:read）
//   POST   /api/v1/webhook            { kind, name, events, ... }    → { target }
//   PATCH  /api/v1/webhook/{id}       { enabled }                    → { target }
//   DELETE /api/v1/webhook/{id}       → { deleted }
//   POST   /api/v1/webhook/{id}/test  { event? }                     → { queued, event }
// 密钥 / 口令 / 加签密钥只回 secret_set / password_set 布尔，绝不回传明文（G-30）。
import { apiDelete, apiFetch, apiGet, apiPost } from '../../api/client'

const BASE = '/api/v1/webhook'

/** 通道类型（后端受控词表：webhook / email / im）。 */
export type ChannelKind = 'webhook' | 'email' | 'im'
/** IM 机器人类型（后端受控词表）。 */
export type ImKind = 'wecom' | 'dingtalk' | 'feishu'
/** SMTP 加密方式（后端受控词表）。 */
export type EmailTls = 'starttls' | 'ssl' | 'none'

/** 一条自定义请求头（webhook.go:ChannelHeader）。 */
export interface ChannelHeader {
  name: string
  value: string
}

/** 邮件通道的对外配置（口令只回 password_set）。 */
export interface ChannelEmail {
  host: string
  port: number
  tls: EmailTls
  user?: string
  from: string
  recipients: string[]
  password_set: boolean
}

/** IM 机器人通道的对外配置（加签密钥只回 secret_set）。 */
export interface ChannelIm {
  kind: ImKind
  secret_set: boolean
}

/** 一条用户配置的出站通道（webhook.go:ChannelTarget）。 */
export interface ChannelTarget {
  id: string
  kind: ChannelKind
  name: string
  enabled: boolean
  events: string[]
  severities: string[]
  url?: string
  headers?: ChannelHeader[]
  template?: string
  secret_set: boolean
  email?: ChannelEmail
  im?: ChannelIm
}

/** 一次投递结果（不含 URL / 密钥明文）。 */
export interface ChannelDelivery {
  id: string
  target_id: string
  name: string
  kind: ChannelKind
  event: string
  severity: string
  attempts: number
  status: string
  http_code?: number
  err?: string
  at: string
  target_ref: string
}

export interface WebhookListBody {
  targets: ChannelTarget[]
  history: ChannelDelivery[]
}

/** 邮件通道的写请求体（口令只经请求体传入）。 */
export interface ChannelEmailWrite {
  host: string
  port: number
  tls: EmailTls
  user: string
  password: string
  from: string
  recipients: string[]
}

/** 新建通道的请求体（webhook.go:webhookWriteBody；kind 缺省按 webhook）。 */
export interface ChannelWriteBody {
  kind: ChannelKind
  name: string
  events: string[]
  severities: string[]
  url?: string
  secret?: string
  headers?: ChannelHeader[]
  template?: string
  im_kind?: ImKind
  email?: ChannelEmailWrite
}

export interface WebhookCreateBody {
  target: ChannelTarget
}
export interface WebhookUpdateBody {
  target: ChannelTarget
}
export interface WebhookDeleteBody {
  deleted: boolean
}
export interface WebhookTestBody {
  queued: boolean
  event: string
}

/** 读通道列表与最近 200 条投递记录。 */
export function listChannels(signal?: AbortSignal): Promise<WebhookListBody> {
  return apiGet<WebhookListBody>(BASE, { signal })
}

/** 新建通道：默认未启用，先测试再手动启用。 */
export function createChannel(body: ChannelWriteBody): Promise<WebhookCreateBody> {
  return apiPost<WebhookCreateBody>(BASE, body)
}

/** 只改启用态（地址 / 密钥要改请删除后重建，避免半套配置）。 */
export function setChannelEnabled(id: string, enabled: boolean): Promise<WebhookUpdateBody> {
  return apiFetch<WebhookUpdateBody>(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
}

/** 删除一条通道（不可恢复）。 */
export function deleteChannel(id: string): Promise<WebhookDeleteBody> {
  return apiDelete<WebhookDeleteBody>(`${BASE}/${encodeURIComponent(id)}`)
}

/** 发一条测试事件；不写告警库、不影响其它通道，结果去投递记录里看。 */
export function testChannel(id: string, event?: string): Promise<WebhookTestBody> {
  return apiPost<WebhookTestBody>(`${BASE}/${encodeURIComponent(id)}/test`, event ? { event } : {})
}
