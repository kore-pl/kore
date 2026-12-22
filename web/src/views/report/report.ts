// 运行报告的纯逻辑：数据契约 + 五个数据源的摘要 + Markdown / 可打印 HTML 生成。
// 全部无 DOM、无请求，便于单独核对；渲染与采集在 index.tsx。
//
// 契约来源（逐项对照，不凭记忆）：
//   monitor.system   kore-plugin-monitor/internal/monitor/schema.go SystemResult.history（HistoryResult）
//   /api/v1/alerts   kore/internal/core/httpapi/alerts.go AlertView + handlers_alerts.go alertsListBody
//   /api/v1/plugins  kore/internal/core/httpapi/types.go PluginStatus
//   backup.jobs      kore-plugin-backup/internal/backupop/jobs.go JobsResult / JobRecord
//   /api/v1/audit    kore/internal/core/httpapi/handlers_audit.go auditRecordDTO / auditListBody
// 取不到的数据一律标「暂无数据 / 读取失败」，绝不以 0 或推测值代替。

export interface RangeDef {
  key: string
  label: string
  ms: number
  points: number
  interval: number
}

/** 时间范围：24h / 7d 各换成后端允许的 720 点与对应采样间隔（history_points 2..720、interval 1..3600）。 */
export const RANGES: RangeDef[] = [
  { key: '24h', label: '最近 24 小时', ms: 24 * 3600000, points: 720, interval: 120 },
  { key: '7d', label: '最近 7 天', ms: 7 * 24 * 3600000, points: 720, interval: 840 },
]

export interface SourceDef {
  key: string
  label: string
  hint: string
}

/** 可勾选的数据项：key 同时是勾选状态键与数据模型键。 */
export const SOURCES: SourceDef[] = [
  { key: 'metrics', label: '资源使用趋势', hint: 'CPU / 内存 / 磁盘（monitor.history）' },
  { key: 'alerts', label: '告警统计', hint: '告警中心历史记录' },
  { key: 'plugins', label: '插件状态变更', hint: '当前状态 + 审计里的启停记录' },
  { key: 'backups', label: '备份完成情况', hint: 'backup.jobs 作业记录' },
  { key: 'audit', label: '操作审计摘要', hint: '写操作与权限拒绝记录' },
]

export interface MonitorHistory {
  timestamps?: number[]
  cpu_percent?: number[]
  memory_percent?: number[]
  load1?: number[]
  disk_percent?: number[]
  interval_s?: number
  capacity?: number
  count?: number
}

export interface AlertView {
  id?: string
  ts?: string
  severity?: string
  source?: string
  title?: string
  detail?: string
  seen?: boolean
  count?: number
}

export interface AlertsList {
  alerts?: AlertView[]
  count?: number
  unread?: number
  limit?: number
}

export interface PluginEntry {
  id?: string
  name?: string
  state?: string
  enabled?: boolean
  version?: string
}

export interface PluginList {
  plugins?: PluginEntry[]
}

export interface BackupJob {
  id?: string
  name?: string
  status?: string
  dimensions?: string[]
  started_at?: string
  finished_at?: string
  entries?: number
  bytes?: number
  error?: string
}

export interface BackupJobs {
  jobs?: BackupJob[]
  count?: number
  hint?: string
}

export interface AuditDetailEntry {
  key?: string
  value?: string
}

export interface AuditRecord {
  at?: string
  subject?: string
  action?: string
  plugin?: string
  target?: string
  result?: string
  detail?: AuditDetailEntry[]
}

export interface AuditList {
  records?: AuditRecord[]
  count?: number
  total?: number
  limit?: number
  offset?: number
}

export type SourceStatus = 'ok' | 'fail' | 'empty'

export interface ReportSource {
  key: string
  label: string
  endpoint: string
  note: string
  status: SourceStatus
}

export interface HistoryRow {
  label: string
  unit: string
  min: number | null
  max: number | null
  avg: number | null
  latest: number | null
}

export interface HistorySummary {
  available: boolean
  points: number
  intervalS: number | null
  coverageFrom: string
  coverageTo: string
  rows: HistoryRow[]
}

export interface AlertRow {
  ts: string
  severity: string
  source: string
  title: string
  count: number
  seen: boolean
}

export interface AlertsSummary {
  available: boolean
  total: number
  unread: number
  bySeverity: { critical: number; warning: number; info: number }
  rows: AlertRow[]
}

export interface PluginChange {
  at: string
  subject: string
  action: string
  target: string
  result: string
}

export interface PluginsSummary {
  available: boolean
  snapshot: { total: number; active: number; failed: number; idle: number }
  changes: PluginChange[]
}

export interface BackupRow {
  started: string
  status: string
  name: string
  dimensions: string
  entries: number | null
  bytes: number | null
  error: string
}

export interface BackupsSummary {
  available: boolean
  total: number
  succeeded: number
  failed: number
  running: number
  rows: BackupRow[]
}

export interface AuditRow {
  at: string
  subject: string
  action: string
  target: string
  result: string
  detail: string
}

export interface AuditSummary {
  available: boolean
  total: number
  byResult: { ok: number; denied: number; error: number }
  topActions: { action: string; count: number }[]
  rows: AuditRow[]
}

export interface SectionResult<T> {
  status: 'ok' | 'fail'
  error: string
  data: T
}

export interface ReportSections {
  metrics?: SectionResult<HistorySummary>
  alerts?: SectionResult<AlertsSummary>
  plugins?: SectionResult<PluginsSummary>
  backups?: SectionResult<BackupsSummary>
  audit?: SectionResult<AuditSummary>
}

export interface ReportMeta {
  generatedLocal: string
  generatedISO: string
  sinceLocal: string
  untilLocal: string
  rangeLabel: string
}

export interface ReportModel {
  meta: ReportMeta
  sources: ReportSource[]
  sections: ReportSections
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** 本地时间 YYYY-MM-DD HH:mm:ss；空值 / 非法日期给「—」。 */
export function localTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

/** 文件名时间戳 YYYYMMDD-HHmmss。 */
export function fileStamp(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
}

export function pct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`
}

export function bytes(value: number | null): string {
  if (value === null) return '—'
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1048576) return `${(value / 1024).toFixed(1)} KiB`
  if (value < 1073741824) return `${(value / 1048576).toFixed(1)} MiB`
  return `${(value / 1073741824).toFixed(2)} GiB`
}

export function statusText(status: SourceStatus): string {
  return status === 'ok' ? '已获取' : status === 'fail' ? '读取失败（详见下方说明）' : '暂无数据'
}

function statusOf(available: boolean, failed: boolean): SourceStatus {
  return failed ? 'fail' : available ? 'ok' : 'empty'
}

export function rangeDef(key: string): RangeDef {
  return RANGES.find((r) => r.key === key) ?? RANGES[0]
}

export function sourceMeta(key: string): { label: string; endpoint: string; note: string } {
  const label = SOURCES.find((s) => s.key === key)?.label ?? key
  const endpoint =
    {
      metrics: '/api/v1/invoke/monitor/monitor.system',
      alerts: '/api/v1/alerts?limit=500',
      plugins: '/api/v1/plugins',
      backups: '/api/v1/invoke/backup/backup.jobs',
      audit: '/api/v1/audit?since=<ISO>&limit=1000',
    }[key] ?? ''
  const note =
    {
      metrics: 'monitor.system.history（24h=720 点×120s；7d=720 点×840s）+ 窗口过滤',
      alerts: 'GET /api/v1/alerts?limit=500，仅前端按 ts 过滤（端点无 since）',
      plugins: 'GET /api/v1/plugins 当前快照 + 审计 plugin.* 动作（无历史序列）',
      backups: 'POST backup.jobs，按 started_at 过滤窗口',
      audit: 'GET /api/v1/audit?since=<ISO>&limit=1000&order=desc（上限 1000 条）',
    }[key] ?? ''
  return { label, endpoint, note }
}

// ==== 摘要函数（纯函数，可单测） ====

/** 从 monitor.history 列式数组按窗口取数并算 min/max/avg/latest。 */
export function summarizeHistory(history: MonitorHistory | null | undefined, since: number): HistorySummary {
  const ts = Array.isArray(history?.timestamps) ? history.timestamps : []
  const out: HistorySummary = {
    available: false,
    points: 0,
    intervalS: num(history?.interval_s),
    coverageFrom: '',
    coverageTo: '',
    rows: [],
  }
  const kept: number[] = []
  ts.forEach((value, index) => {
    const t = Number(value)
    if (Number.isFinite(t) && t >= since) kept.push(index)
  })
  if (kept.length === 0) return out
  out.available = true
  out.points = kept.length
  out.coverageFrom = localTime(ts[kept[0]])
  out.coverageTo = localTime(ts[kept[kept.length - 1]])
  const defs = [
    { key: 'cpu_percent', label: 'CPU', unit: '%' },
    { key: 'memory_percent', label: '内存', unit: '%' },
    { key: 'disk_percent', label: '磁盘', unit: '%' },
  ] as const
  for (const def of defs) {
    const arr = history?.[def.key]
    if (!Array.isArray(arr)) {
      out.rows.push({ label: def.label, unit: def.unit, min: null, max: null, avg: null, latest: null })
      continue
    }
    let min: number | null = null
    let max: number | null = null
    let sum = 0
    let count = 0
    let latest: number | null = null
    for (const index of kept) {
      const v = num(arr[index])
      if (v === null) continue
      if (min === null || v < min) min = v
      if (max === null || v > max) max = v
      sum += v
      count++
      latest = v
    }
    out.rows.push({
      label: def.label,
      unit: def.unit,
      min: count ? min : null,
      max: count ? max : null,
      avg: count ? sum / count : null,
      latest,
    })
  }
  return out
}

/** 告警按严重度计数 + 按时间窗口过滤（端点不支持 since，只能前端过滤）。 */
export function summarizeAlerts(alerts: AlertsList | null | undefined, since: number, until: number): AlertsSummary {
  const out: AlertsSummary = {
    available: false,
    total: 0,
    unread: 0,
    bySeverity: { critical: 0, warning: 0, info: 0 },
    rows: [],
  }
  if (!alerts || !Array.isArray(alerts.alerts)) return out
  out.available = true
  out.unread = num(alerts.unread) ?? 0
  for (const alert of alerts.alerts) {
    const t = Date.parse(alert.ts ?? '')
    if (!Number.isFinite(t) || t < since || t > until) continue
    out.total++
    const severity = alert.severity === 'critical' || alert.severity === 'warning' ? alert.severity : 'info'
    out.bySeverity[severity]++
    out.rows.push({
      ts: alert.ts ?? '',
      severity,
      source: alert.source ?? '',
      title: alert.title ?? '',
      count: num(alert.count) ?? 1,
      seen: !!alert.seen,
    })
  }
  return out
}

/** 插件当前状态快照 + 审计里的插件变更动作（插件端点无历史序列，如实标注）。 */
export function summarizePlugins(
  plugins: PluginList | null | undefined,
  auditRecords: AuditList | null | undefined,
  since: number,
  until: number,
): PluginsSummary {
  const out: PluginsSummary = {
    available: false,
    snapshot: { total: 0, active: 0, failed: 0, idle: 0 },
    changes: [],
  }
  if (plugins && Array.isArray(plugins.plugins)) {
    out.available = true
    for (const plugin of plugins.plugins) {
      out.snapshot.total++
      const state = plugin.state ?? ''
      if (state === 'failed') out.snapshot.failed++
      else if (state === 'active' || state === 'running' || state === 'resident') out.snapshot.active++
      else out.snapshot.idle++
    }
  }
  if (auditRecords && Array.isArray(auditRecords.records)) {
    for (const record of auditRecords.records) {
      const t = Date.parse(record.at ?? '')
      if (!Number.isFinite(t) || t < since || t > until) continue
      const action = String(record.action ?? '')
      if (!action.includes('plugin')) continue
      out.changes.push({
        at: record.at ?? '',
        subject: record.subject ?? '',
        action,
        target: record.target || record.plugin || '',
        result: record.result ?? '',
      })
    }
    if (out.changes.length > 0) out.available = true
  }
  return out
}

/** 备份作业按 started_at 过滤窗口并统计终态。 */
export function summarizeBackups(data: BackupJobs | null | undefined, since: number, until: number): BackupsSummary {
  const out: BackupsSummary = { available: false, total: 0, succeeded: 0, failed: 0, running: 0, rows: [] }
  if (!data || !Array.isArray(data.jobs)) return out
  out.available = true
  for (const job of data.jobs) {
    const t = Date.parse(job.started_at ?? '')
    if (!Number.isFinite(t) || t < since || t > until) continue
    out.total++
    const status = job.status ?? ''
    if (status === 'succeeded') out.succeeded++
    else if (status === 'failed') out.failed++
    else out.running++
    out.rows.push({
      started: job.started_at ?? '',
      status,
      name: job.name ?? '',
      dimensions: Array.isArray(job.dimensions) ? job.dimensions.join(' + ') : '',
      entries: num(job.entries),
      bytes: num(job.bytes),
      error: job.error ?? '',
    })
  }
  return out
}

/** 审计摘要：按 result 计数 + 动作分布，明细留最近 20 条。 */
export function summarizeAudit(data: AuditList | null | undefined, since: number, until: number): AuditSummary {
  const out: AuditSummary = {
    available: false,
    total: 0,
    byResult: { ok: 0, denied: 0, error: 0 },
    topActions: [],
    rows: [],
  }
  if (!data || !Array.isArray(data.records)) return out
  out.available = true
  const actions: Record<string, number> = {}
  for (const record of data.records) {
    const t = Date.parse(record.at ?? '')
    if (!Number.isFinite(t) || t < since || t > until) continue
    out.total++
    const result = record.result === 'denied' || record.result === 'error' ? record.result : 'ok'
    out.byResult[result]++
    const action = record.action || 'unknown'
    actions[action] = (actions[action] ?? 0) + 1
    if (out.rows.length < 20) {
      const detail = Array.isArray(record.detail)
        ? record.detail.map((kv) => `${kv?.key ? `${kv.key}：` : ''}${kv?.value !== undefined ? String(kv.value) : ''}`).join('；')
        : ''
      out.rows.push({
        at: record.at ?? '',
        subject: record.subject ?? '',
        action,
        target: record.target ?? '',
        result: record.result ?? '',
        detail,
      })
    }
  }
  out.topActions = Object.keys(actions)
    .sort((a, b) => actions[b] - actions[a])
    .slice(0, 5)
    .map((action) => ({ action, count: actions[action] }))
  return out
}

// ==== Markdown / HTML 生成 ====

function mdCell(value: unknown): string {
  return String(value === undefined || value === null || value === '' ? '—' : value).replace(/\|/g, '\\|')
}

export function mdTable(headers: string[], rows: unknown[][]): string {
  const lines = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`]
  for (const row of rows) lines.push(`| ${row.map(mdCell).join(' | ')} |`)
  return lines.join('\n')
}

export function esc(value: unknown): string {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function htmlCell(value: unknown): string {
  return esc(value === undefined || value === null || value === '' ? '—' : value)
}

export function htmlTable(headers: string[], rows: unknown[][]): string {
  const head = `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>`
  const body = rows.map((row) => `<tr>${row.map((c) => `<td>${htmlCell(c)}</td>`).join('')}</tr>`).join('')
  return `${head}${body}</tbody></table>`
}

/** 缺省段落文案：未勾选 vs 读取失败要分开说，不冒充空数据。 */
function isUnavailable(data: unknown): boolean {
  if (typeof data !== 'object' || data === null || !('available' in data)) return false
  return (data as { available?: unknown }).available === false
}

function sectionFallback<T>(section: SectionResult<T> | undefined, emptyText: string): string {
  if (!section) return '未选择该数据项。'
  if (section.status === 'fail') return `读取失败：${section.error}`
  if (!section.data || isUnavailable(section.data)) return emptyText
  return ''
}

function metricsRows(section: SectionResult<HistorySummary>): unknown[][] {
  return section.data.rows.map((r) => [r.label, pct(r.min), pct(r.max), pct(r.avg), pct(r.latest), r.unit])
}

export function buildMarkdown(model: ReportModel): string {
  const { meta, sections } = model
  const L: string[] = []
  L.push('# Kore 运维报告', '')
  L.push(`- 生成时间：${meta.generatedLocal}（${meta.generatedISO}）`)
  L.push(`- 数据范围：${meta.sinceLocal} ～ ${meta.untilLocal}（${meta.rangeLabel}）`)
  L.push('- 报告说明：本报告由 Kore 控制台一键生成，数据来自下列现有端点，未做任何估算或补全。', '')
  L.push('## 一、数据来源与口径', '')
  L.push(
    mdTable(
      ['数据项', '端点', '口径与局限', '状态'],
      model.sources.map((s) => [s.label, s.endpoint, s.note, statusText(s.status)]),
    ),
    '',
  )
  L.push(
    '> 取不到的项目一律标注「暂无数据」或「读取失败」，不以 0 或推测值代替。' +
      '告警端点只保留最近 500 条并按 5 分钟去重合并；审计为最近 1000 条快照；' +
      '历史曲线为插件环形缓冲，实际覆盖范围以「采样区间」为准。',
    '',
  )

  L.push('## 二、资源使用趋势')
  const m = sections.metrics
  if (m && m.status === 'ok' && m.data.available) {
    L.push(
      `采样区间：${m.data.coverageFrom} ～ ${m.data.coverageTo}；采样点 ${m.data.points} 个` +
        (m.data.intervalS ? `，间隔 ${m.data.intervalS} 秒` : '') +
        '。',
      '',
      mdTable(['指标', '最小', '最大', '平均', '最新', '单位'], metricsRows(m)),
    )
  } else {
    L.push(`暂无数据（${sectionFallback(m, 'monitor 插件未提供历史曲线') || '未选择该数据项'}）。`)
  }
  L.push('')

  L.push('## 三、告警统计')
  const a = sections.alerts
  if (a && a.status === 'ok' && a.data.available) {
    L.push(
      `窗口内共 ${a.data.total} 条告警（严重 ${a.data.bySeverity.critical} / 警告 ${a.data.bySeverity.warning} / 提示 ${a.data.bySeverity.info}）；全库未读 ${a.data.unread} 条。`,
      '',
      mdTable(
        ['时间', '级别', '来源', '标题', '合并次数'],
        a.data.rows.slice(0, 40).map((r) => [localTime(r.ts), r.severity, r.source, r.title, r.count]),
      ),
      ...(a.data.rows.length > 40 ? ['', `（仅列出最近 40 条，共 ${a.data.rows.length} 条。）`] : []),
    )
  } else {
    L.push(`暂无数据（${sectionFallback(a, '告警历史未装配或无记录') || '未选择该数据项'}）。`)
  }
  L.push('')

  L.push('## 四、插件状态变更')
  const p = sections.plugins
  if (p && p.status === 'ok' && p.data.available) {
    L.push(`当前快照：已装 ${p.data.snapshot.total} 个（运行 ${p.data.snapshot.active} / 空闲 ${p.data.snapshot.idle} / 异常 ${p.data.snapshot.failed}）。`, '')
    L.push(
      p.data.changes.length > 0
        ? mdTable(
            ['时间', '操作者', '动作', '目标', '结果'],
            p.data.changes.slice(0, 30).map((r) => [localTime(r.at), r.subject, r.action, r.target, r.result]),
          )
        : '窗口内没有插件启停变更记录（插件状态端点只提供当前快照，历史变更取审计）。',
    )
  } else {
    L.push(`暂无数据（${sectionFallback(p, '插件列表不可读') || '未选择该数据项'}）。`)
  }
  L.push('')

  L.push('## 五、备份完成情况')
  const b = sections.backups
  if (b && b.status === 'ok' && b.data.available) {
    L.push(`窗口内作业 ${b.data.total} 个：成功 ${b.data.succeeded} / 失败 ${b.data.failed} / 进行中 ${b.data.running}。`, '')
    L.push(
      mdTable(
        ['开始时间', '名称', '维度', '状态', '条目', '大小', '错误'],
        b.data.rows
          .slice(0, 30)
          .map((r) => [localTime(r.started), r.name, r.dimensions, r.status, r.entries ?? '—', bytes(r.bytes), r.error]),
      ),
    )
  } else {
    L.push(`暂无数据（${sectionFallback(b, 'backup 插件未提供作业记录') || '未选择该数据项'}）。`)
  }
  L.push('')

  L.push('## 六、操作审计摘要')
  const u = sections.audit
  if (u && u.status === 'ok' && u.data.available) {
    L.push(`窗口内记录 ${u.data.total} 条（成功 ${u.data.byResult.ok} / 拒绝 ${u.data.byResult.denied} / 失败 ${u.data.byResult.error}）。`)
    if (u.data.topActions.length > 0) {
      L.push('', `高频动作：${u.data.topActions.map((x) => `${x.action} ×${x.count}`).join('、')}。`)
    }
    L.push(
      '',
      mdTable(
        ['时间', '操作者', '动作', '目标', '结果', '详情'],
        u.data.rows.map((r) => [localTime(r.at), r.subject, r.action, r.target, r.result, r.detail]),
      ),
    )
  } else {
    L.push(`暂无数据（${sectionFallback(u, '审计无记录') || '未选择该数据项'}）。`)
  }
  L.push('', '---', '', `*由 Kore 控制台生成 · ${meta.generatedISO}*`)
  return `${L.join('\n')}\n`
}

export function buildHtml(model: ReportModel): string {
  const { meta, sections } = model
  const P: string[] = []
  P.push('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">')
  P.push('<meta name="viewport" content="width=device-width,initial-scale=1">')
  P.push(`<title>Kore 运维报告 · ${esc(meta.generatedLocal)}</title>`)
  P.push('<style>')
  P.push(
    '*{box-sizing:border-box}body{margin:0 auto;padding:32px 24px;max-width:960px;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:#1f2430;background:#fff}',
  )
  P.push('h1{font-size:26px;margin:0 0 8px}h2{font-size:18px;margin:28px 0 10px;padding-bottom:6px;border-bottom:2px solid #e3e8ef}')
  P.push('h3{font-size:15px;margin:0}.meta{color:#5b6472;font-size:13px;margin:2px 0}')
  P.push(
    'table{width:100%;border-collapse:collapse;font-size:13px;margin:10px 0}th,td{border:1px solid #dfe5ee;padding:6px 8px;text-align:left;vertical-align:top;word-break:break-word}',
  )
  P.push(
    'th{background:#f2f5f9;white-space:nowrap}blockquote{margin:12px 0;padding:10px 14px;background:#f7f9fc;border-left:3px solid #5b8def;color:#4a5464;font-size:13px}',
  )
  P.push('.foot{margin-top:32px;color:#8a93a1;font-size:12px}')
  P.push(
    '@media print{body{padding:0;max-width:none;font-size:11px}h2{page-break-after:avoid}table{page-break-inside:auto}tr{page-break-inside:avoid}a{text-decoration:none}}',
  )
  P.push('@media(max-width:639px){body{padding:16px 12px}table{display:block;overflow-x:auto;white-space:nowrap}th,td{padding:5px 6px}}')
  P.push('</style></head><body>')
  P.push('<h1>Kore 运维报告</h1>')
  P.push(`<p class="meta">生成时间：${esc(meta.generatedLocal)}（${esc(meta.generatedISO)}）</p>`)
  P.push(`<p class="meta">数据范围：${esc(meta.sinceLocal)} ～ ${esc(meta.untilLocal)}（${esc(meta.rangeLabel)}）</p>`)
  P.push('<p class="meta">数据来源：下列现有端点；取不到标注「暂无数据」，未做估算或补全。</p>')

  P.push('<h2>一、数据来源与口径</h2>')
  P.push(
    htmlTable(
      ['数据项', '端点', '口径与局限', '状态'],
      model.sources.map((s) => [s.label, s.endpoint, s.note, statusText(s.status)]),
    ),
  )
  P.push(
    '<blockquote>告警端点只保留最近 500 条并按 5 分钟去重合并；审计为最近 1000 条快照；历史曲线为插件环形缓冲，实际覆盖范围以「采样区间」为准。</blockquote>',
  )

  P.push('<h2>二、资源使用趋势</h2>')
  const m = sections.metrics
  if (m && m.status === 'ok' && m.data.available) {
    P.push(
      `<p class="meta">采样区间：${esc(m.data.coverageFrom)} ～ ${esc(m.data.coverageTo)}；采样点 ${m.data.points} 个` +
        (m.data.intervalS ? `，间隔 ${m.data.intervalS} 秒` : '') +
        '。</p>',
    )
    P.push(htmlTable(['指标', '最小', '最大', '平均', '最新', '单位'], metricsRows(m)))
  } else {
    P.push(`<p>暂无数据（${esc(sectionFallback(m, 'monitor 插件未提供历史曲线') || '未选择该数据项')}）。</p>`)
  }

  P.push('<h2>三、告警统计</h2>')
  const a = sections.alerts
  if (a && a.status === 'ok' && a.data.available) {
    P.push(
      `<p class="meta">窗口内共 ${a.data.total} 条（严重 ${a.data.bySeverity.critical} / 警告 ${a.data.bySeverity.warning} / 提示 ${a.data.bySeverity.info}）；全库未读 ${a.data.unread} 条。</p>`,
    )
    P.push(
      htmlTable(
        ['时间', '级别', '来源', '标题', '合并次数'],
        a.data.rows.slice(0, 40).map((r) => [localTime(r.ts), r.severity, r.source, r.title, r.count]),
      ),
    )
  } else {
    P.push(`<p>暂无数据（${esc(sectionFallback(a, '告警历史未装配或无记录') || '未选择该数据项')}）。</p>`)
  }

  P.push('<h2>四、插件状态变更</h2>')
  const p = sections.plugins
  if (p && p.status === 'ok' && p.data.available) {
    P.push(`<p class="meta">当前快照：已装 ${p.data.snapshot.total} 个（运行 ${p.data.snapshot.active} / 空闲 ${p.data.snapshot.idle} / 异常 ${p.data.snapshot.failed}）。</p>`)
    P.push(
      p.data.changes.length > 0
        ? htmlTable(
            ['时间', '操作者', '动作', '目标', '结果'],
            p.data.changes.slice(0, 30).map((r) => [localTime(r.at), r.subject, r.action, r.target, r.result]),
          )
        : '<p>窗口内没有插件启停变更记录（插件端点只提供当前快照，历史变更取审计）。</p>',
    )
  } else {
    P.push(`<p>暂无数据（${esc(sectionFallback(p, '插件列表不可读') || '未选择该数据项')}）。</p>`)
  }

  P.push('<h2>五、备份完成情况</h2>')
  const b = sections.backups
  if (b && b.status === 'ok' && b.data.available) {
    P.push(`<p class="meta">窗口内作业 ${b.data.total} 个：成功 ${b.data.succeeded} / 失败 ${b.data.failed} / 进行中 ${b.data.running}。</p>`)
    P.push(
      htmlTable(
        ['开始时间', '名称', '维度', '状态', '条目', '大小', '错误'],
        b.data.rows
          .slice(0, 30)
          .map((r) => [localTime(r.started), r.name, r.dimensions, r.status, r.entries ?? '—', bytes(r.bytes), r.error]),
      ),
    )
  } else {
    P.push(`<p>暂无数据（${esc(sectionFallback(b, 'backup 插件未提供作业记录') || '未选择该数据项')}）。</p>`)
  }

  P.push('<h2>六、操作审计摘要</h2>')
  const u = sections.audit
  if (u && u.status === 'ok' && u.data.available) {
    P.push(`<p class="meta">窗口内记录 ${u.data.total} 条（成功 ${u.data.byResult.ok} / 拒绝 ${u.data.byResult.denied} / 失败 ${u.data.byResult.error}）。</p>`)
    if (u.data.topActions.length > 0) {
      P.push(`<p class="meta">高频动作：${esc(u.data.topActions.map((x) => `${x.action} ×${x.count}`).join('、'))}。</p>`)
    }
    P.push(
      htmlTable(
        ['时间', '操作者', '动作', '目标', '结果', '详情'],
        u.data.rows.map((r) => [localTime(r.at), r.subject, r.action, r.target, r.result, r.detail]),
      ),
    )
  } else {
    P.push(`<p>暂无数据（${esc(sectionFallback(u, '审计无记录') || '未选择该数据项')}）。</p>`)
  }
  P.push(`<p class="foot">由 Kore 控制台生成 · ${esc(meta.generatedISO)} · 可直接用浏览器打印为 PDF 存档</p>`)
  P.push('</body></html>')
  return P.join('\n')
}
