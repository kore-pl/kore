// 证书看板的契约类型：只声明本视图读取的字段，逐项对照
// kore-plugin-ssl/internal/certs 的 Go 结果结构与 json tag（不臆造字段）。

/** 单张证书的结构化视图（certs.CertInfo）。 */
export interface CertInfo {
  domain: string
  domains: string[]
  file?: string
  not_before?: string
  not_after?: string
  days_left: number
  issuer?: string
  subject?: string
  serial?: string
  is_ca: boolean
  key_type?: string
  key_bits?: number
  chain_length: number
  fingerprint_sha256?: string
  self_signed: boolean
  source?: string
  expired: boolean
  expiring_soon: boolean
  error?: string
}

/** ssl.list 结果（只取本视图用到的 certs）。 */
export interface SslListResult {
  certs: CertInfo[]
  count: number
}

/** 证书 → 站点归属登记（certs.SiteBinding）。 */
export interface SiteBinding {
  cert: string
  site: string
  note?: string
  created_at: string
  updated_at: string
  cert_path: string
  key_path: string
  cert_exists: boolean
}

/** ssl.bind.list 结果。 */
export interface BindingsResult {
  bindings: SiteBinding[]
  count: number
  hint: string
}

/** ssl.verify 结果（certs.VerifyResult）。 */
export interface VerifyResult {
  reachable: boolean
  host: string
  address: string
  matched: boolean
  not_before?: string
  not_after?: string
  days_left: number
  issuer?: string
  subject?: string
  serial?: string
  self_signed: boolean
  chain_length: number
  fingerprint_sha256?: string
  error?: string
}

/** ssl.renew 结果（只取本视图展示的字段）。 */
export interface RenewResult {
  domain: string
  days_left: number
  not_after?: string
  fingerprint_sha256?: string
  renewed: boolean
  skipped?: string
  backup_path?: string
}

/** 内核定时任务（scheduler.Task，只取用到的字段）。 */
export interface SchedulerTask {
  id: string
  name: string
  plugin: string
  method: string
  enabled: boolean
  next_run_at: string
  last_run_at?: string
  last_result?: string
}

/** GET /api/v1/scheduler/tasks 响应体。 */
export interface SchedulerListResult {
  tasks: SchedulerTask[]
}

/** GET /api/v1/plugins 的插件视图（只取用到的字段）。 */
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
