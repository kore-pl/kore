// 配置漂移的接口封装：请求一律走 web/src/api/client.ts（不直接 fetch）。
// 字段形状逐项对照 Go 真源：
//   - 快照：internal/core/httpapi/handlers_snapshots.go
//     GET  /api/v1/snapshots                → { snapshots: Snapshot[] }（created_at 倒序）
//     POST /api/v1/snapshots                { name } → Snapshot
//     GET  /api/v1/snapshots/{id}/diff      → { snapshot_id, changes: SnapshotDiffItem[] }
//     POST /api/v1/snapshots/{id}/rollback  { confirm: "yes" } → { snapshot_id, applied, failed }
//   - 审计：internal/core/httpapi/handlers_audit.go
//     GET /api/v1/audit?since=<RFC3339>&limit=≤1000&order=desc
//       → { records: AuditRecord[], count, total, limit, offset }
// since 必填；limit 硬上限 1000，超过直接 400，不静默截断。
import { apiGet, apiPost } from '../../api/client'

const SNAPSHOTS = '/api/v1/snapshots'
const AUDIT = '/api/v1/audit'

/** 审计查询：与旧页一致的窗口与上限（handlers_audit.go:auditMaxLimit）。 */
export const AUDIT_LIMIT = 1000

/** 快照里的单个插件条目（handlers_snapshots.go:SnapshotPlugin）。 */
export interface DriftSnapshotPlugin {
  id: string
  version: string
  enabled: boolean
  desired: string
}

/** 快照记录的关键配置项（handlers_snapshots.go:SnapshotConfig；不落敏感值）。 */
export interface DriftSnapshotConfig {
  kore_version: string
  state_dir: string
  plugin_dir: string
  index_dir: string
}

/** 一个完整快照（handlers_snapshots.go:Snapshot）。 */
export interface DriftSnapshot {
  id: string
  name: string
  created_at: string
  config: DriftSnapshotConfig
  plugins: DriftSnapshotPlugin[]
}

export interface DriftSnapshotListBody {
  snapshots: DriftSnapshot[]
}

/** 差异类型：added（基线后新装）/ removed（现已不存在）/ version / enabled。 */
export type DriftKind = 'added' | 'removed' | 'version' | 'enabled'

/**
 * 一条差异（handlers_snapshots.go:SnapshotDiffItem）。
 * from 是快照（基线）时的值、to 是当前值；回滚方向即把 from 恢复到系统。
 * from_exists / to_exists 为 false 时对应值没有意义（显示「无」）。
 */
export interface DriftDiffItem {
  plugin_id: string
  kind: DriftKind | string
  from: string
  to: string
  from_exists: boolean
  to_exists: boolean
}

export interface DriftDiffBody {
  snapshot_id: string
  changes: DriftDiffItem[]
}

/** 回滚失败项（handlers_snapshots.go:SnapshotRollFail）。 */
export interface DriftRollFail {
  plugin_id: string
  action: string
  error: string
}

export interface DriftRollbackBody {
  snapshot_id: string
  applied: DriftDiffItem[]
  failed: DriftRollFail[]
}

/** 审计 detail 的一个键值项（handlers_audit.go:auditDetailEntry，显式结构非 map）。 */
export interface AuditDetailEntry {
  key: string
  value: string
}

/** 单条审计记录（handlers_audit.go:auditRecordDTO）。 */
export interface AuditRecord {
  at: string
  subject: string
  action: string
  plugin: string
  target: string
  result: string
  capability?: string
  detail: AuditDetailEntry[]
}

/** GET /api/v1/audit 的响应体（handlers_audit.go:auditListBody）。 */
export interface AuditListBody {
  records: AuditRecord[]
  count: number
  total: number
  limit: number
  offset: number
}

/** 快照列表：最新的排在最前。 */
export function listSnapshots(signal?: AbortSignal): Promise<DriftSnapshotListBody> {
  return apiGet<DriftSnapshotListBody>(SNAPSHOTS, { signal })
}

/** 采集当前配置并落一个新快照（「接受为新基线」即此操作）。 */
export function createSnapshot(name: string): Promise<DriftSnapshot> {
  return apiPost<DriftSnapshot>(SNAPSHOTS, { name })
}

/** 「基线快照 → 当前配置」的差异预览，不产生副作用。 */
export function diffSnapshot(id: string, signal?: AbortSignal): Promise<DriftDiffBody> {
  return apiGet<DriftDiffBody>(`${SNAPSHOTS}/${encodeURIComponent(id)}/diff`, { signal })
}

/** 回滚启停态；confirm 固定 "yes"，是不可绕过的二次确认闸门。 */
export function rollbackSnapshot(id: string): Promise<DriftRollbackBody> {
  return apiPost<DriftRollbackBody>(`${SNAPSHOTS}/${encodeURIComponent(id)}/rollback`, { confirm: 'yes' })
}

/** 按起始时间倒序取审计记录（order=desc：最新优先，便于关联最近一次改动）。 */
export function listAudit(since: string, limit = AUDIT_LIMIT, signal?: AbortSignal): Promise<AuditListBody> {
  const params = new URLSearchParams({ since, limit: String(limit), order: 'desc' })
  return apiGet<AuditListBody>(`${AUDIT}?${params.toString()}`, { signal })
}
