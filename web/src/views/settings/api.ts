// 设置视图的类型与接口封装：请求一律走 web/src/api/client.ts（不直接 fetch）。
// 字段形状逐项对照 Go 真源：
//   - 会话 / 登出 / 改密：internal/core/httpapi/handlers_auth.go、handlers_password.go
//   - 系统信息：internal/core/httpapi/handlers.go（systemInfo + envprobe.Report）
//   - 内核升级：internal/core/httpapi/selfupdate.go
//   - 操作审计：internal/core/httpapi/handlers_audit.go
import { apiGet, apiPost } from '../../api/client'

/** 本视图用到的管理端点（与 Go 侧路径常量逐字对齐）。 */
export const SETTINGS_ENDPOINTS = {
  session: '/api/v1/auth/session',
  upgrade: '/api/v1/system/upgrade',
  upgradeRollback: '/api/v1/system/upgrade/rollback',
  audit: '/api/v1/audit',
} as const

/** GET /api/v1/auth/session 的响应体（sessionBody）。 */
export interface SessionBody {
  authenticated: boolean
  expires_at: string
}

/** 一个可升级 / 回滚的二进制视图（SelfUpdateBinary）。 */
export interface UpgradeBinary {
  path: string
  sha256: string
}

/** upgrade-result.json 的对外视图（SelfUpdateMarker）。 */
export interface UpgradeMarker {
  state: string
  from_sha256: string
  to_sha256: string
  version: string
  updated_at: string
  verified_at?: string
}

/** GET /api/v1/system/upgrade 的响应体（SelfUpdateStatus）。 */
export interface UpgradeStatus {
  current: UpgradeBinary
  previous?: UpgradeBinary
  marker?: UpgradeMarker
  can_upgrade: boolean
  can_rollback: boolean
  reason?: string
}

/** 升级任务状态（SelfUpdateJob.State）：服务端只给这四个值。 */
export type UpgradeJobState = 'queued' | 'running' | 'success' | 'failed'

/** 一次升级 / 回滚任务的进度视图（SelfUpdateJob）。 */
export interface UpgradeJob {
  id: string
  kind: string
  state: UpgradeJobState
  message: string
  error_code?: string
  exit_code: number
  started_at: string
  finished_at?: string
  output?: string
}

/** 审计 detail 的一个键值项（auditDetailEntry，显式结构非 map）。 */
export interface AuditDetailEntry {
  key: string
  value: string
}

/** 单条审计记录（auditRecordDTO）。 */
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

/** GET /api/v1/audit 的响应体（auditListBody）。 */
export interface AuditListBody {
  records: AuditRecord[]
  count: number
  total: number
  limit: number
  offset: number
}

/** 审计查询参数（parseAuditQuery 支持的子集）。 */
export interface AuditQuery {
  since: string
  limit?: number
  offset?: number
  order?: 'asc' | 'desc'
  q?: string
  result?: '' | 'ok' | 'failed'
}

/** 读取当前会话（expires_at 为 RFC3339 UTC）。 */
export function fetchSession(signal?: AbortSignal): Promise<SessionBody> {
  return apiGet<SessionBody>(SETTINGS_ENDPOINTS.session, { signal })
}

// 升级相关请求一律 skipAuthNotify：内核重启期间 401 是预期现象，
// 由面板在本地提示「正在重启」，不能把用户直接踢回登录页。
function upgradeInit(signal?: AbortSignal) {
  return { signal, skipAuthNotify: true }
}

/** 读取升级状态（当前 / 上一版本 / 最近标记 / 权限）。 */
export function fetchUpgradeStatus(signal?: AbortSignal): Promise<UpgradeStatus> {
  return apiGet<UpgradeStatus>(SETTINGS_ENDPOINTS.upgrade, upgradeInit(signal))
}

/** 发起升级：来源必须是本机绝对路径 + 期望 sha256 + 显式 confirm。 */
export function startUpgrade(sourcePath: string, sha256: string): Promise<UpgradeJob> {
  return apiPost<UpgradeJob>(
    SETTINGS_ENDPOINTS.upgrade,
    { source_path: sourcePath, sha256, confirm: true },
    upgradeInit(),
  )
}

/** 回滚到 `<bin>.prev`；给了 sha256 时服务端会再校验一次。 */
export function startRollback(sha256?: string): Promise<UpgradeJob> {
  const body: { confirm: boolean; sha256?: string } = { confirm: true }
  if (sha256) body.sha256 = sha256
  return apiPost<UpgradeJob>(SETTINGS_ENDPOINTS.upgradeRollback, body, upgradeInit())
}

/** 查询升级任务进度（客户端按需轮询；未知 id 回 404）。 */
export function fetchUpgradeJob(id: string, signal?: AbortSignal): Promise<UpgradeJob> {
  return apiGet<UpgradeJob>(
    `${SETTINGS_ENDPOINTS.upgrade}/jobs/${encodeURIComponent(id)}`,
    upgradeInit(signal),
  )
}

/** 查询审计记录：since 必填（RFC3339），limit 上限 1000。 */
export function fetchAudit(query: AuditQuery, signal?: AbortSignal): Promise<AuditListBody> {
  const params = new URLSearchParams({
    since: query.since,
    limit: String(query.limit ?? 20),
    offset: String(query.offset ?? 0),
    order: query.order ?? 'desc',
  })
  if (query.q) params.set('q', query.q)
  if (query.result) params.set('result', query.result)
  return apiGet<AuditListBody>(`${SETTINGS_ENDPOINTS.audit}?${params.toString()}`, { signal })
}

/** 归一化 sha256：去掉可选的 sha256: 前缀并转小写（与 cmd/kored normalizeSHA256 同口径）。 */
export function normalizeSha256(raw: string): string {
  return raw.trim().replace(/^sha256:/i, '').toLowerCase()
}

/** 是否是 64 位十六进制 sha256。 */
export function isSha256(raw: string): boolean {
  return /^[0-9a-f]{64}$/.test(normalizeSha256(raw))
}

/** 摘要只显示首尾，避免一行 64 位把布局撑破。 */
export function shortSha(sha: string | undefined): string {
  if (!sha) return '—'
  return sha.length > 20 ? `${sha.slice(0, 12)}…${sha.slice(-8)}` : sha
}

/** RFC3339 → 本地可读时间；剩余有效期用「小时 / 分」表达。 */
export function formatExpiry(iso: string | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const left = date.getTime() - Date.now()
  const tail = left <= 0
    ? '（已过期）'
    : `（剩约 ${Math.floor(left / 3_600_000)} 小时 ${Math.floor((left % 3_600_000) / 60_000)} 分）`
  return `${date.toLocaleString('zh-CN', { hour12: false })} ${tail}`
}
