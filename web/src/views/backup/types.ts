// 备份视图的显式契约类型：逐项对照 kore-plugin-backup 的 Go 结构体（json tag 原样）。
// 真源：
//   - internal/backupop/types.go（CreateData / BackupInfo / RestoreData / VerifyData / RetentionData / StatsData …）
//   - internal/backupop/entities.go（BackupEntity / EntityList / EntitySource / EntityRef）
//   - internal/backupop/preset.go（PresetsResult / PresetInfo / RetentionPresetInfo）
//   - internal/backupop/detect.go（SourcesDetectResult / DetectedSource）
//   - internal/backupop/restore_db.go（RestorePlan / restoreParams）
//   - internal/backupop/download.go、upload.go、jobs.go、schedule.go
//   - internal/plugincfg/plugincfg.go（配置 schema / get / set）
//   - internal/core/scheduler/task.go（内核定时任务）
// 字段一律显式，不用 any / object 逃逸；后端没给的字段用可选并如实显示「—」。

/** 备份插件在当前实例上的可用状态。 */
export type PluginAvailability = 'unknown' | 'ready' | 'missing' | 'disabled' | 'error'

/** GET /api/v1/plugins 的一条已装插件（internal/core/httpapi 的插件视图）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  enabled: boolean
  state: string
}

/** GET /api/v1/plugins 响应体。 */
export interface PluginListResult {
  plugins: InstalledPlugin[]
}

/** 备份覆盖的实体（ResolvedEntity）：kind=site|database。 */
export interface BackupEntity {
  kind: string
  id: string
  label: string
  path?: string
  engine?: string
}

/** 可勾选实体（BackupEntity）：比 ResolvedEntity 多 availability/reason/detail/site_root。 */
export interface TargetEntity {
  kind: string
  id: string
  label: string
  detail?: string
  available: boolean
  reason?: string
  site_root?: string
  engine?: string
}

/** 实体来源的读取状态（EntitySource）。 */
export interface EntitySource {
  plugin: string
  status: string
  count: number
  reason?: string
}

/** backup.targets 的结果（EntityList）。 */
export interface EntityList {
  entities: TargetEntity[]
  sites: number
  databases: number
  site_source: EntitySource
  database_source: EntitySource
  detected_at: string
  hint?: string
}

/** 一张表的行数（TableRows）。 */
export interface TableRows {
  table: string
  rows: number
}

/** 一个库在备份里的元数据（DatabaseMeta）。 */
export interface DatabaseMeta {
  database: string
  engine: string
  archive_path: string
  size_bytes: number
  tables: number
  key_tables: TableRows[]
  stats_error?: string
}

/** backup.list 的一条备份（BackupInfo）。 */
export interface BackupInfo {
  id: string
  name: string
  created_at: string
  size_bytes: number
  sha256?: string
  entries?: number
  compression?: string
  corrupted: boolean
  managed: boolean
  dimensions: string[]
  entities: BackupEntity[]
  databases: DatabaseMeta[]
}

/** backup.list 的结果（ListResult）。 */
export interface BackupListResult {
  backups: BackupInfo[]
  count: number
  duration_ms: number
}

/** 一次作业的真实分阶段记录（JobStage）。 */
export interface JobStage {
  name: string
  started_at: string
  finished_at: string
  duration_ms: number
  entries: number
  bytes: number
}

/** 持久化作业记录（JobRecord）：pending → running → succeeded | failed。 */
export interface JobRecord {
  id: string
  name: string
  status: string
  dimensions: string[]
  started_at: string
  finished_at?: string
  entries: number
  bytes: number
  archive_bytes?: number
  archive_id?: string
  sha256?: string
  error?: string
  stages: JobStage[]
}

/** backup.jobs 的结果（JobsResult）。 */
export interface JobsResult {
  jobs: JobRecord[]
  count: number
  hint: string
}

/** backup.create 的结果（CreateData）。 */
export interface CreateData {
  id: string
  path: string
  size_bytes: number
  uncompressed_bytes: number
  entries: number
  sha256: string
  created_at: string
  duration_ms: number
  skipped: string[]
  warnings: string[]
  dimensions: string[]
  preset?: string
  stages: JobStage[]
  job?: JobRecord
}

/** 预设里仍需用户补的字段（PresetField）。 */
export interface PresetField {
  key: string
  label: string
  type: string
  required: boolean
  help: string
}

/** 预设在本机的展开结果（PresetExpanded）。 */
export interface PresetExpanded {
  name: string
  dimensions: string[]
  paths: string[]
  exclude: string[]
  compression: string
  requires_database: boolean
}

/** 一条备份预设（PresetInfo）。 */
export interface PresetInfo {
  id: string
  label: string
  description: string
  fields: PresetField[]
  expanded: PresetExpanded
}

/** 一条保留策略预设（RetentionPresetInfo）。 */
export interface RetentionPresetInfo {
  id: string
  label: string
  keep: number
  schedule: string
  rationale: string
}

/** backup.presets 的结果（PresetsResult）。 */
export interface PresetsResult {
  default_preset: string
  presets: PresetInfo[]
  retention_presets: RetentionPresetInfo[]
  hint: string
}

/** 探测到的一条备份源（DetectedSource）。 */
export interface DetectedSource {
  path: string
  kind: string
  label: string
  in_roots: boolean
  usable: boolean
  hint?: string
}

/** 实体来源概览（EntitySources）。 */
export interface EntitySources {
  site: EntitySource
  database: EntitySource
}

/** backup.sources.detect 的结果（SourcesDetectResult）。 */
export interface SourcesDetectResult {
  allow_roots: string[]
  sources: DetectedSource[]
  suggested_paths: string[]
  checked: string[]
  detected_at: string
  hint?: string
  note?: string
  entities: TargetEntity[]
  entity_sources: EntitySources
}

/** 按备份名汇总的一行（StatsNameBucket）。 */
export interface StatsNameBucket {
  name: string
  count: number
  bytes: number
}

/** backup.stats 的结果（StatsData）。 */
export interface StatsData {
  total_count: number
  total_bytes: number
  oldest: string | null
  newest: string | null
  by_name: StatsNameBucket[]
}

/** 单条校验检查（VerifyCheck）。 */
export interface VerifyCheck {
  name: string
  ok: boolean
  detail: string
}

/** backup.verify 的结果（VerifyData）。 */
export interface VerifyData {
  id: string
  ok: boolean
  checks: VerifyCheck[]
  legacy: boolean
  entries: number
  size_bytes: number
  uncompressed_bytes: number
  sha256: string
  sidecar_sha256?: string
  sha_match: boolean
  corrupted: boolean
  created_at: string
  duration_ms: number
}

/** backup.delete 的结果（DeleteResult）。 */
export interface DeleteResult {
  id: string
  deleted: boolean
  duration_ms: number
}

/** 保留策略将删除（或已删除）的一份备份（RetentionItem）。 */
export interface RetentionItem {
  id: string
  name: string
  created_at: string
  size_bytes: number
}

/** 被保留策略跳过的一份备份（RetentionProtected）。 */
export interface RetentionProtected {
  id: string
  name: string
  reason: string
}

/** backup.retention 的结果（RetentionData）。 */
export interface RetentionData {
  kept: number
  deleted: RetentionItem[]
  freed_bytes: number
  dry_run: boolean
  protected: RetentionProtected[]
  preset?: string
  schedule?: string
}

/** backup.download 的结果（DownloadData）。 */
export interface DownloadData {
  id: string
  filename: string
  path: string
  size_bytes: number
  sha256?: string
  content_type: string
  inline: boolean
  offset: number
  next_offset: number
  eof: boolean
  chunk_bytes: number
  max_chunk_bytes: number
  data_base64?: string
  hint: string
}

/** upload begin 阶段的结果（uploadBeginResult）。 */
export interface UploadBegin {
  upload_id: string
  chunk_bytes: number
  expires_at: string
  hint: string
}

/** upload chunk 阶段的结果（uploadChunkResult）。 */
export interface UploadChunk {
  upload_id: string
  offset: number
  next_offset: number
  received_bytes: number
}

/** upload commit 阶段的结果（uploadCommitResult）。 */
export interface UploadCommit {
  id: string
  filename: string
  size_bytes: number
  sha256: string
  entries: number
  compression: string
  managed: boolean
  duration_ms: number
  hint: string
}

/** 恢复计划里的一条库（RestoreDatabase）。 */
export interface RestoreDatabase {
  source: string
  target: string
  engine: string
  archive_path: string
  exists: boolean
  tables: number
  key_tables: TableRows[]
}

/** 恢复计划里的一个站点（RestoreSite）。 */
export interface RestoreSite {
  domain: string
  root: string
  archive_path: string
}

/** backup.restore 的识别结果（RestorePlan，plan_only=true）。 */
export interface RestorePlan {
  id: string
  name: string
  dimensions: string[]
  entities: BackupEntity[]
  file_entries: number
  top_level: string[]
  databases: RestoreDatabase[]
  sites: RestoreSite[]
  has_legacy_sql: boolean
  warnings: string[]
  hint?: string
  duration_ms: number
}

/** 一张表恢复前后的行数比对（TableRowsCheck）。 */
export interface TableRowsCheck {
  table: string
  expected: number
  actual: number
  ok: boolean
}

/** 单库还原结果（DatabaseRestoreResult）。 */
export interface DatabaseRestoreResult {
  database: string
  source: string
  engine: string
  ok: boolean
  imported: boolean
  tables_before: number
  tables_after: number
  expected_tables: number
  key_tables: TableRowsCheck[]
  rows_verified: boolean
  detail: string
  error?: string
}

/** 单站点还原结果（SiteRestoreResult）。 */
export interface SiteRestoreResult {
  domain: string
  root: string
  files_restored: number
  config_synced: boolean
  enabled: boolean
  http_status: number
  ok: boolean
  detail: string
  error?: string
}

/** 恢复前快照（SnapshotResult）。 */
export interface SnapshotResult {
  id: string
  databases: string[]
  size_bytes: number
  created_at: string
  error?: string
}

/** 一条真实执行步骤（RestoreStep）。 */
export interface RestoreStep {
  name: string
  label: string
  ok: boolean
  duration_ms: number
  detail?: string
}

/** backup.restore 的执行结果（RestoreData）。 */
export interface RestoreData {
  id: string
  restored_entries: number
  target_dir: string
  failed: string[]
  duration_ms: number
  databases: DatabaseRestoreResult[]
  sites: SiteRestoreResult[]
  snapshot?: SnapshotResult
  rolled_back: boolean
  rollback_reason?: string
  steps: RestoreStep[]
  hint?: string
}

/** 配置表单的一个字段（plugincfg.Field）。 */
export interface ConfigField {
  key: string
  label: string
  type: string
  item?: string
  default: unknown
  required: boolean
  help: string
  options?: string[]
  min?: number
  max?: number
  placeholder?: string
  sensitive?: boolean
}

/** 配置表单描述（plugincfg.Schema）。 */
export interface ConfigSchema {
  title: string
  fields: ConfigField[]
}

/** backup.config.get 的结果（plugincfg.GetResult）。 */
export interface ConfigGetResult {
  schema: ConfigSchema
  values: Record<string, unknown>
  source: string
}

/** backup.config.set 的结果（plugincfg.SetResult）。 */
export interface ConfigSetResult {
  saved: boolean
  applied: boolean
  restart_required: boolean
  warnings: string[]
}

/** 内核定时任务（internal/core/scheduler Task）。 */
export interface SchedulerTask {
  id: string
  name: string
  plugin: string
  method: string
  params: Record<string, unknown>
  schedule?: string
  interval_s?: number
  enabled: boolean
  timeout_s: number
  next_run_at: string
  last_run_at?: string
  last_result?: string
  missed_count: number
  created_at: string
}

/** GET /api/v1/scheduler/tasks 响应体。 */
export interface SchedulerTaskList {
  tasks: SchedulerTask[]
}

/** 创建定时任务的请求体（scheduler.CreateInput）。 */
export interface SchedulerCreateInput {
  name: string
  plugin: string
  method: string
  params: Record<string, unknown>
  schedule: string
  interval_s?: number
  timeout_s: number
  enabled: boolean
}
