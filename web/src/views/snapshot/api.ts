// 配置快照契约：逐项对应 internal/core/httpapi/handlers_snapshots.go（显式字段，不含敏感值）。
//   GET    /api/v1/snapshots                     → { snapshots: Snapshot[] }（created_at 倒序）
//   POST   /api/v1/snapshots                     { name } → Snapshot
//   GET    /api/v1/snapshots/{id}/diff           → { snapshot_id, changes: SnapshotDiffItem[] }
//   POST   /api/v1/snapshots/{id}/rollback       { confirm: "yes" } → { snapshot_id, applied, failed }
//   DELETE /api/v1/snapshots/{id}                → { deleted: id }
// 权限：读端点 system:read，创建 / 回滚 / 删除 system:admin；CSRF 由共享 client 处理。
import { apiDelete, apiGet, apiPost } from '../../api/client'

const BASE = '/api/v1/snapshots'

/** 快照里的单个插件条目（handlers_snapshots.go:SnapshotPlugin）。 */
export interface SnapshotPlugin {
  id: string
  version: string
  enabled: boolean
  desired: string
}

/** 快照记录的关键配置项（handlers_snapshots.go:SnapshotConfig；不落敏感值）。 */
export interface SnapshotConfig {
  kore_version: string
  state_dir: string
  plugin_dir: string
  index_dir: string
}

/** 一个完整快照（handlers_snapshots.go:Snapshot）。 */
export interface Snapshot {
  id: string
  name: string
  created_at: string
  config: SnapshotConfig
  plugins: SnapshotPlugin[]
}

export interface SnapshotListBody {
  snapshots: Snapshot[]
}

/** 差异类型：added（快照后新装）/ removed（现已不存在）/ version / enabled。 */
export type SnapshotDiffKind = 'added' | 'removed' | 'version' | 'enabled'

/**
 * 一条差异（handlers_snapshots.go:SnapshotDiffItem）。
 * from 是快照时的值、to 是当前值；回滚方向即把 from 恢复到系统。
 * from_exists / to_exists 为 false 时对应值没有意义（显示「无」）。
 */
export interface SnapshotDiffItem {
  plugin_id: string
  kind: SnapshotDiffKind | string
  from: string
  to: string
  from_exists: boolean
  to_exists: boolean
}

export interface SnapshotDiffBody {
  snapshot_id: string
  changes: SnapshotDiffItem[]
}

/** 回滚失败项（handlers_snapshots.go:SnapshotRollFail）。 */
export interface SnapshotRollFail {
  plugin_id: string
  action: string
  error: string
}

export interface SnapshotRollbackBody {
  snapshot_id: string
  applied: SnapshotDiffItem[]
  failed: SnapshotRollFail[]
}

export interface SnapshotDeleteBody {
  deleted: string
}

/** 快照列表：最新的排在最前。 */
export function listSnapshots(signal?: AbortSignal): Promise<SnapshotListBody> {
  return apiGet<SnapshotListBody>(BASE, { signal })
}

/** 采集当前配置并落一个新快照；名称最长 60 字（服务端按 rune 校验）。 */
export function createSnapshot(name: string): Promise<Snapshot> {
  return apiPost<Snapshot>(BASE, { name })
}

/** 「快照时 → 现在」的差异预览，不产生副作用。 */
export function diffSnapshot(id: string, signal?: AbortSignal): Promise<SnapshotDiffBody> {
  return apiGet<SnapshotDiffBody>(`${BASE}/${encodeURIComponent(id)}/diff`, { signal })
}

/** 回滚启停态；confirm 固定 "yes"，是不可绕过的二次确认闸门。 */
export function rollbackSnapshot(id: string): Promise<SnapshotRollbackBody> {
  return apiPost<SnapshotRollbackBody>(`${BASE}/${encodeURIComponent(id)}/rollback`, { confirm: 'yes' })
}

export function deleteSnapshot(id: string): Promise<SnapshotDeleteBody> {
  return apiDelete<SnapshotDeleteBody>(`${BASE}/${encodeURIComponent(id)}`)
}
