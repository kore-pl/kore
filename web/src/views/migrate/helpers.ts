// 配置迁移的展示辅助：标签词表、清单摘要、错误白话与文件下载。
// 请求与 schema 在 ./api.ts；这里不发起任何请求。
import { toApiError } from '../../api/client'
import type { MigrateChange, MigrateManifest } from './api'

/** migrateChange.kind 的服务端取值（handlers_migrate.go:migrateChange）。 */
const KIND_LABEL: Record<string, string> = {
  plugin: '插件',
  config: '配置',
  preset: '预设',
}

/** migrateChange.action 的服务端取值：enable / disable / manual / unchanged。 */
const ACTION_LABEL: Record<string, string> = {
  enable: '启用',
  disable: '停用',
  manual: '需手工处理',
  unchanged: '保持不变',
}

export type ActionTone = 'ok' | 'warn' | 'muted'

export function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? (kind || '未知类型')
}

export function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? (action || '未知动作')
}

/** 动作语气：启用是正向，停用与手工处理需要留意，其余中性。 */
export function actionTone(action: string): ActionTone {
  if (action === 'enable') return 'ok'
  if (action === 'disable' || action === 'manual') return 'warn'
  return 'muted'
}

/** sha256 太长，列表里只露前 12 位；完整值放在 title 里。 */
export function shortSha(sha: string, head = 12): string {
  const text = String(sha || '')
  return text ? `${text.slice(0, head)}…` : '—'
}

export function manifestCounts(manifest: MigrateManifest | null): { plugins: number; presets: number; autostart: number } {
  return {
    plugins: manifest?.payload?.plugins?.length ?? 0,
    presets: manifest?.payload?.presets?.length ?? 0,
    autostart: manifest?.payload?.config?.plugins?.autostart?.length ?? 0,
  }
}

export function changeCount(changes: MigrateChange[] | undefined): number {
  return Array.isArray(changes) ? changes.length : 0
}

/**
 * 把服务端的 `desired=enabled enabled=true` 这类原始状态串翻成短句；
 * 原文仍由调用方放在 title 里，保证可精确核对。
 */
export function stateSummary(raw: string): string {
  const text = String(raw || '')
  if (!text) return '无'
  return text
    .replace(/desired=enabled/g, '期望启用')
    .replace(/desired=disabled/g, '期望停用')
    .replace(/enabled=true/g, '已启用')
    .replace(/enabled=false/g, '已停用')
}

/**
 * 把 ApiError 转成一句可操作的白话：保留服务端 message 与 hint，
 * 401 / 403 补一句「需要管理员权限」，不吞成「未知错误」。
 */
export function describeError(err: unknown): string {
  const api = toApiError(err)
  const hint = api.hint ? `（${api.hint}）` : ''
  if (api.status === 401 || api.status === 403) {
    return `${api.message}${hint} 配置迁移需要管理员权限，请确认当前账号有权限。`
  }
  return `${api.message}${hint}`
}

export interface DownloadHandle {
  name: string
  /** blob URL：调用方下载后择机回收。 */
  url: string
}

/**
 * 把导出的清单存成 JSON 文件并触发下载，返回文件名与待回收的 blob URL。
 * 文件名带导出时间，便于同机多次导出时区分。
 */
export function downloadManifest(manifest: MigrateManifest): DownloadHandle {
  const text = JSON.stringify(manifest, null, 2)
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const name = `kore-config-${stamp}.json`
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  return { name, url }
}
