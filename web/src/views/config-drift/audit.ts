// 配置漂移的纯函数：差异值展示、审计关联、时间窗口与错误白话。
// 取不到的数据一律标「未知」并保留原因，不推测、不编造。
import { toApiError } from '../../api/client'
import { formatTime } from '../../utils/format'
import type { AuditRecord, DriftDiffItem } from './api'

const KIND_LABEL: Record<string, string> = {
  added: '新增插件',
  removed: '插件已移除',
  version: '版本变化',
  enabled: '启停变化',
}

export function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? (kind || '未知变化')
}

/** 差异值展示：不存在标「无」；版本加 v 前缀；启停态已是中文原值。 */
export function showValue(item: DriftDiffItem, field: 'from' | 'to'): string {
  const exists = field === 'from' ? item.from_exists : item.to_exists
  if (!exists) return '无'
  const value = item[field]
  if (value === undefined || value === null || value === '') return '无'
  return item.kind === 'version' ? `v${value}` : String(value)
}

export function escapeRegExp(text: string): string {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 一条差异关联到的审计信息；全「未知」表示没有匹配记录。 */
export interface AuditMatch {
  who: string
  when: string
  action: string
  target: string
}

const UNKNOWN_MATCH: AuditMatch = { who: '未知', when: '未知', action: '未知', target: '未知' }

/**
 * 关联审计：按 plugin_id 在审计记录（order=desc，最新优先）里找最近一条。
 * 匹配字段：plugin / target / action / detail 的值；用词边界正则避免 `ssl` 命中 `kore-plugin-ssl-extra`。
 * 取不到或字段为空一律标「未知」，不推测。
 */
export function matchAudit(change: DriftDiffItem, records: AuditRecord[] | undefined): AuditMatch {
  const pluginId = String(change.plugin_id || '')
  const list = Array.isArray(records) ? records : []
  if (!pluginId) return UNKNOWN_MATCH
  const re = new RegExp(`(^|[^a-z0-9-])${escapeRegExp(pluginId)}([^a-z0-9-]|$)`, 'i')
  for (const record of list) {
    if (!record) continue
    const fields: string[] = [record.plugin, record.target, record.action]
    for (const entry of record.detail ?? []) {
      if (entry && entry.value !== undefined && entry.value !== null) fields.push(String(entry.value))
    }
    if (!fields.some((field) => field && re.test(String(field)))) continue
    return {
      who: record.subject || '未知',
      when: record.at ? formatTime(record.at) : '未知',
      action: record.action || '未知',
      target: record.target || record.plugin || '未知',
    }
  }
  return UNKNOWN_MATCH
}

/** 审计匹配是否完全失败（用于决定显示整行「未知」还是分字段展示）。 */
export function isUnknownMatch(match: AuditMatch): boolean {
  return match.who === '未知' && match.when === '未知' && match.action === '未知'
}

/**
 * 审计查询的起始时间：优先基线快照的创建时间；缺失或非法时退回最近 7 天。
 * 不编造基线时间，也不悄悄查全量（since 是服务端必填参数）。
 */
export function baselineSince(createdAt: string | null | undefined): string {
  if (createdAt) {
    const date = new Date(createdAt)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
}

/** 把 ApiError 转成可操作的白话：保留 message / hint，401/403 补权限提示。 */
export function describeError(err: unknown): string {
  const api = toApiError(err)
  const hint = api.hint ? `（${api.hint}）` : ''
  if (api.status === 401 || api.status === 403) {
    return `${api.message}${hint} 该操作需要管理员权限，请确认当前账号有权限。`
  }
  return `${api.message}${hint}`
}
