// 配置迁移契约：逐项对应 internal/core/httpapi/handlers_migrate.go 的显式 schema（G-24）。
//   GET  /api/v1/migrate/export   → MigrateManifest（文件下载；本视图读 JSON 后自行触发下载）
//   POST /api/v1/migrate/preview  { manifest } → MigratePreview（只读校验 + 差异）
//   POST /api/v1/migrate/apply    { manifest } → MigrateApplyResult（应用插件启停态）
// 权限：三个端点都要求 system:admin；CSRF 由共享 client 处理。
import { apiGet, apiPost } from '../../api/client'

const BASE = '/api/v1/migrate'

/** 导出文件格式标识与唯一支持的 schema 版本（handlers_migrate.go:55-61）。 */
export const MIGRATE_FORMAT = 'kore-migrate'
export const MIGRATE_SCHEMA_VERSION = 1
/** 导入请求体上限 4 MiB（handlers_migrate.go:migrateMaxBody）。 */
export const MIGRATE_MAX_BYTES = 4 << 20

export interface MigratePaths {
  state_dir: string
  log_dir: string
  run_dir: string
  plugin_dir: string
  index_dir: string
}

export interface MigrateLog {
  level: string
  max_size_mb: number
  max_backups: number
}

export interface MigrateResources {
  memory_mb: number
  cpu_quota: string
  pids_max: number
  enforce: boolean
  resident_max: number
}

export interface MigrateSecurity {
  attempts: number
  window_seconds: number
  lock_seconds: number
}

export interface MigrateAudit {
  invoke_all: boolean
  retention_seconds: number
  clean_enabled: boolean
  clean_interval_seconds: number
  clean_batch: number
}

export interface MigrateCertRenew {
  enabled: boolean
  interval_seconds: number
}

/**
 * 配置快照的允许导出部分（handlers_migrate.go:migrateConfig）。
 * 只有非敏感字段；凭据 / 会话数据永远不在 schema 里。
 */
export interface MigrateConfig {
  profile: string
  server_addr: string
  server_socket: string
  server_tls: boolean
  session_ttl_seconds: number
  cookie_secure: string
  auth_initialized: boolean
  paths: MigratePaths
  log: MigrateLog
  resources: MigrateResources
  plugins: { autostart: string[] }
  store: { allow_unsigned: boolean }
  security: MigrateSecurity
  audit: MigrateAudit
  cert_renew: MigrateCertRenew
}

export interface MigratePlugin {
  id: string
  name: string
  version: string
  lifecycle: string
  desired: string
  enabled: boolean
  state: string
}

export interface MigratePresetPlugin {
  id: string
  version: string
  desired: string
}

export interface MigratePreset {
  id: string
  name: string
  description: string
  out_of_box: boolean
  plugins: MigratePresetPlugin[]
}

export interface MigratePayload {
  config: MigrateConfig
  plugins: MigratePlugin[]
  presets: MigratePreset[]
}

/** 落盘 / 下载文件的顶层形状（handlers_migrate.go:migrateManifest）。 */
export interface MigrateManifest {
  format: string
  schema_version: number
  kore_version: string
  exported_at: string
  sha256: string
  payload: MigratePayload
}

/** 一条待预览 / 已应用的变更（kind：plugin / config / preset；action：enable / disable / manual / unchanged）。 */
export interface MigrateChange {
  kind: string
  target: string
  from: string
  to: string
  action: string
}

export interface MigratePreview {
  compatible: boolean
  reason: string
  sha_ok: boolean
  from_version: string
  to_version: string
  changes: MigrateChange[]
  warnings: string[]
}

export interface MigrateApplyResult {
  applied: boolean
  message: string
  changes: MigrateChange[]
  manual_steps: string[]
}

/** 导出当前配置清单（不含任何明文凭据 / 令牌 / 会话）。 */
export function exportManifest(signal?: AbortSignal): Promise<MigrateManifest> {
  return apiGet<MigrateManifest>(`${BASE}/export`, { signal })
}

/** 只读校验与差异预览：不写任何状态。 */
export function previewManifest(manifest: MigrateManifest, signal?: AbortSignal): Promise<MigratePreview> {
  return apiPost<MigratePreview>(`${BASE}/preview`, { manifest }, { signal })
}

/** 应用插件启停态；配置与预设只给手工步骤，不覆盖运行态文件。 */
export function applyManifest(manifest: MigrateManifest): Promise<MigrateApplyResult> {
  return apiPost<MigrateApplyResult>(`${BASE}/apply`, { manifest })
}

/**
 * 解析用户选择的 JSON 文件：既接受导出的裸 manifest，也接受旧版要求的 `{ manifest }` 包装。
 * 只做形状判别，格式 / schema / 校验值仍由服务端 preview 权威校验。
 */
export function parseManifestFile(raw: unknown): MigrateManifest | null {
  if (raw === null || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const candidate = record.manifest !== null && typeof record.manifest === 'object' ? record.manifest : record
  const value = candidate as Record<string, unknown>
  if (typeof value.format !== 'string') return null
  if (value.payload === null || typeof value.payload !== 'object') return null
  return candidate as MigrateManifest
}
