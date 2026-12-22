// 完整性视图的数据契约：字段名与形状逐项来自 kore-plugin-integrity
// （info.json 的 method_capabilities + internal/integrity/{methods,changes,history,schedule,alerts}.go）。
// 只声明界面真正读取的字段；后端新增字段不会破坏这里。

/** 一次扫描的汇总记录（status.scan_history / 扫描历史表共用）。 */
export interface ScanRecord {
  checked_at: string
  baseline_id: string
  ok: boolean
  added: number
  removed: number
  modified: number
  unchanged: number
  skipped: number
  truncated?: boolean
  duration_ms?: number
}

/** integrity.status 的结果；从未建立的字段为 null 而不是零值。 */
export interface StatusResult {
  has_baseline: boolean
  created_at: string | null
  entries: number
  total_bytes: number
  last_check_at: string | null
  last_check_ok: boolean | null
  baseline_count: number
  latest_id: string | null
  latest_note?: string | null
  scan_history: ScanRecord[]
}

/** 历史基线列表的一条（不含 entries）。 */
export interface BaselineListItem {
  id: string
  created_at: string
  note?: string
  entries: number
  total_bytes: number
  last_check_at?: string
  last_check_ok?: boolean | null
  current: boolean
  roots?: string[]
}

/** integrity.baseline.list 的结果。 */
export interface BaselineListResult {
  baselines: BaselineListItem[]
  count: number
  keep: number
  roots: string[]
}

/** integrity.baseline 的结果。 */
export interface BaselineResult {
  saved: boolean
  id: string
  note?: string
  entries: number
  total_bytes: number
  duration_ms: number
  previous_entries: number
  archived_id?: string
  kept: number
  baseline_count: number
  warnings?: string[]
}

/** 单条被修改文件的结构化差异。 */
export interface ModifiedEntry {
  path: string
  old_sha256: string
  new_sha256: string
  old_mode: string
  new_mode: string
  old_size: number
  new_size: number
  size_delta: number
  changes: string[]
}

/** 带 severity 的结构化变更（added / removed / modified 摊平）。 */
export interface ChangeEntry {
  type: 'added' | 'removed' | 'modified'
  path: string
  severity: 'critical' | 'warning'
}

/** 本次比对的计数汇总。 */
export interface CheckSummary {
  added: number
  removed: number
  modified: number
  unchanged: number
  skipped: number
}

/** 结构化告警（供主壳告警中心消费）。 */
export interface CheckAlert {
  code: string
  severity: 'critical' | 'warning'
  metric: string
  count: number
  message: string
  hint: string
}

/** 「能不能恢复、由谁恢复」的显式声明（本插件只检测，不支持回滚）。 */
export interface RecoveryGuide {
  supported: boolean
  owner: string
  method: string
  hint: string
}

/** integrity.check 的结果。 */
export interface CheckResult {
  ok: boolean
  baseline_id: string
  added: string[]
  removed: string[]
  modified: ModifiedEntry[]
  changes: ChangeEntry[]
  unchanged: number
  checked_at: string
  truncated: boolean
  summary: CheckSummary
  alerts: CheckAlert[]
  recovery: RecoveryGuide
  warnings?: string[]
}

/** integrity.verify_file 的结果。 */
export interface VerifyFileResult {
  match: boolean
  actual_sha256: string
  expected_sha256: string
}

/** integrity.restore 的结果。 */
export interface RestoreResult {
  from_id: string
  to_id: string
  entries: number
  restored: boolean
  backup_path?: string
  hint: string
  verified: boolean
  changes: number
  alerts?: CheckAlert[]
  message?: string
}

/** 插件给出的、可直接 POST 到内核调度器的任务定义。 */
export interface RecommendedTask {
  name: string
  plugin: string
  method: string
  params: unknown
  schedule: string
  timeout_s: number
}

/** 插件本地保存的一条定时任务描述。 */
export interface ScheduleRecord {
  name: string
  created_at: string
  updated_at: string
  next_run_at: string
  recommended_task: RecommendedTask
  hint: string
}

/** integrity.schedule.get 的结果。 */
export interface ScheduleGetResult {
  records: ScheduleRecord[]
  count: number
  hint: string
}

/** integrity.schedule.set 的结果（created 恒 false：插件不创建内核任务）。 */
export interface ScheduleSetResult {
  created: boolean
  task_id: string
  saved: boolean
  id: string
  schedule: string
  next_run: string
  next_run_at: string
  recommended_task: RecommendedTask
  hint: string
}

/** 本页在 localStorage 里保存的一次扫描明细。 */
export interface HistoryRun {
  at: string
  baseline_id: string
  ok: boolean
  summary: CheckSummary
  unchanged: number
  truncated: boolean
  rows: ChangeRow[]
}

/** 变更清单里的一行（由 check 结果摊平而来）。 */
export interface ChangeRow {
  type: 'added' | 'removed' | 'modified'
  path: string
  risk: 'system' | 'web' | 'other'
  riskLabel: string
  riskTone: 'fail' | 'warn' | 'na'
  high: boolean
  severity: string
  oldSha: string
  newSha: string
  oldMode: string
  newMode: string
  oldSize: number | null
  newSize: number | null
  sizeDelta: number | null
  changes: string[]
  at: string
}

/** 已接受标记（只在本浏览器生效，不改基线）。 */
export type AckMap = Record<string, { at: string }>

/** 基线 id → 扫描路径（插件 0.6.0 之前没有 roots 字段时的本页记忆）。 */
export type RootMap = Record<string, string[]>

/** 变更追踪的筛选状态。 */
export interface Filters {
  range: 'latest' | '1h' | '24h' | '7d' | 'all'
  kind: 'all' | 'added' | 'modified' | 'removed'
  high: boolean
  hideAck: boolean
  q: string
  pinAt: string
}

/** 通知条（操作结果）。 */
export interface Notice {
  tone: 'ok' | 'warn'
  title: string
  lines: string[]
}
