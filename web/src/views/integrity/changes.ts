// 变更清单的纯逻辑：把 check 结果摊平成行、判高危目录、按筛选条件取可见行。
// 与后端口径的关系（kore-plugin-integrity/internal/integrity/changes.go）：
// 后端 severity 只标系统二进制 / 配置；Web 根与部署目录在这里按用户可见口径补成「站点与部署」。
import type { AckMap, ChangeRow, CheckResult, Filters, HistoryRun } from './types'
import { fmtBytes, fmtDelta, hasNum } from './format'

const RISK_SYSTEM = [
  '/etc/',
  '/bin/',
  '/sbin/',
  '/lib/',
  '/lib64/',
  '/boot/',
  '/usr/bin/',
  '/usr/sbin/',
  '/usr/lib/',
  '/usr/lib64/',
  '/usr/local/bin/',
  '/usr/local/sbin/',
  '/usr/local/lib/',
  '/root/',
]

const RISK_WEB = ['/var/www', '/srv/www', '/srv/http', '/usr/share/nginx', '/opt/']

/** 变更类型的展示元数据。 */
export const KIND_META: Record<string, { text: string; tone: 'warn' | 'fail'; sign: string }> = {
  added: { text: '新增', tone: 'warn', sign: '+' },
  modified: { text: '修改', tone: 'warn', sign: '~' },
  removed: { text: '删除', tone: 'fail', sign: '−' },
}

function startsWithAny(path: string, list: string[]): boolean {
  return list.some((prefix) => path.indexOf(prefix) === 0)
}

/** 路径 → 风险档位。高位目录会高亮并在概览计数。 */
export function riskOf(path: string): {
  key: ChangeRow['risk']
  label: string
  tone: ChangeRow['riskTone']
  high: boolean
} {
  const p = String(path || '')
  if (startsWithAny(p, RISK_SYSTEM)) return { key: 'system', label: '系统关键', tone: 'fail', high: true }
  if (startsWithAny(p, RISK_WEB) || /\/public_html\//.test(p)) {
    return { key: 'web', label: '站点与部署', tone: 'warn', high: true }
  }
  return { key: 'other', label: '普通', tone: 'na', high: false }
}

/** 一行的稳定键：类型 + 路径 + 新旧指纹（接受标记按它去重）。 */
export function rowKey(row: ChangeRow): string {
  return `${row.type}|${row.path}|${row.newSha || ''}|${row.oldSha || ''}`
}

/** check 结果 → 变更行（删除 → 修改 → 新增，与后端 changes[] 顺序一致）。 */
export function rowsFromCheck(result: CheckResult, runAt: string): ChangeRow[] {
  const rows: ChangeRow[] = []
  const severity: Record<string, string> = Object.create(null)
  for (const change of result.changes || []) severity[change.path] = change.severity

  function push(
    type: ChangeRow['type'],
    path: string,
    oldSha?: string,
    newSha?: string,
    oldMode?: string,
    newMode?: string,
    list?: string[],
    oldSize?: number,
    newSize?: number,
    sizeDelta?: number,
  ) {
    const risk = riskOf(path)
    rows.push({
      type,
      path,
      risk: risk.key,
      riskLabel: risk.label,
      riskTone: risk.tone,
      high: risk.high,
      severity: severity[path] || (risk.high ? 'critical' : 'warning'),
      oldSha: oldSha || '',
      newSha: newSha || '',
      oldMode: oldMode || '',
      newMode: newMode || '',
      // 体积只在插件真给了数字时才置位；旧插件保持 null，界面显示「—」而不是 0 B。
      oldSize: hasNum(oldSize) ? oldSize : null,
      newSize: hasNum(newSize) ? newSize : null,
      sizeDelta: hasNum(sizeDelta) ? sizeDelta : null,
      changes: list || [],
      at: runAt,
    })
  }

  for (const path of result.removed || []) push('removed', path)
  for (const item of result.modified || []) {
    push(
      'modified',
      item.path,
      item.old_sha256,
      item.new_sha256,
      item.old_mode,
      item.new_mode,
      item.changes,
      item.old_size,
      item.new_size,
      item.size_delta,
    )
  }
  for (const path of result.added || []) push('added', path)
  return rows
}

/** 体积变化文案：`1.2 KiB → 1.4 KiB (+200 B)`；没变化或旧插件不给字段时返回空串。 */
export function sizeText(row: ChangeRow): string {
  if (row.oldSize === null || row.newSize === null || row.oldSize === row.newSize) return ''
  const delta = row.sizeDelta === null ? row.newSize - row.oldSize : row.sizeDelta
  return `${fmtBytes(row.oldSize)} → ${fmtBytes(row.newSize)} (${fmtDelta(delta)})`
}

/** 一行「变化」列的白话描述：指纹、体积、权限、判定原因。 */
export function changeText(row: ChangeRow): string {
  if (row.type === 'added') return '基线里没有，现在出现'
  if (row.type === 'removed') return '基线里有，现在消失'
  const parts: string[] = []
  if (row.oldSha || row.newSha) parts.push(`指纹 ${row.oldSha.slice(0, 8) || '—'} → ${row.newSha.slice(0, 8) || '—'}`)
  const size = sizeText(row)
  if (size) parts.push(`体积 ${size}`)
  if (row.oldMode !== row.newMode) parts.push(`权限 ${row.oldMode || '—'} → ${row.newMode || '—'}`)
  for (const change of row.changes || []) {
    const text = String(change)
    if (text.indexOf('mode') < 0 && text !== 'sha256') parts.push(text)
  }
  return parts.length ? parts.join(' · ') : '内容或权限位有变化'
}

/** 已接受标记查表。 */
export function ackOf(acks: AckMap, row: ChangeRow): { at: string } | null {
  return acks[rowKey(row)] ?? null
}

function rangeStart(id: Filters['range']): number {
  const now = Date.now()
  if (id === '1h') return now - 3600000
  if (id === '24h') return now - 86400000
  if (id === '7d') return now - 604800000
  return 0
}

/** 按时间范围 / 锁定扫描取扫描记录。 */
export function runsInRange(history: HistoryRun[], filters: Filters): HistoryRun[] {
  const list = history.slice()
  if (filters.pinAt) return list.filter((run) => run.at === filters.pinAt)
  if (filters.range === 'latest') return list.slice(0, 1)
  const from = rangeStart(filters.range)
  if (!from) return list
  return list.filter((run) => {
    const t = Date.parse(run.at)
    return Number.isFinite(t) && t >= from
  })
}

/** 取当前筛选下的可见变更行（按行键去重，保留最新一次）。 */
export function visibleRows(runs: HistoryRun[], filters: Filters, acks: AckMap): ChangeRow[] {
  const seen: Record<string, boolean> = Object.create(null)
  const out: ChangeRow[] = []
  const q = filters.q
  for (const run of runs) {
    for (const row of run.rows || []) {
      const key = rowKey(row)
      if (seen[key]) continue
      seen[key] = true
      if (filters.kind !== 'all' && row.type !== filters.kind) continue
      if (filters.high && !row.high) continue
      if (filters.hideAck && ackOf(acks, row)) continue
      if (q && row.path.toLowerCase().indexOf(q) < 0) continue
      out.push(row)
    }
  }
  return out
}
