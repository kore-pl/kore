// SSL 视图的契约类型：逐项对照 kore-plugin-ssl/internal/certs 的 Go 结果结构与 json tag。
// 只声明视图真正读取的字段；插件没返回的字段不臆造（详情见
// .agents/specs/0018-frontend-solidjs/views-ssl-cert-lifecycle.md §4）。

/** 一个存储路径及它为什么在那里（certs.StoragePath）。 */
export interface StoragePath {
  path: string
  kind: string
  inside_install: boolean
  reason: string
}

/** 存储分布标注（certs.StorageInfo）。 */
export interface StorageInfo {
  portable_root?: string
  install_dir?: string
  cert_dir: string
  meta_dir: string
  portable: boolean
  system_paths: StoragePath[]
  hint: string
}

/** 单张证书的结构化视图（certs.CertInfo）：只含公钥与元数据。 */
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

/** ssl.list 结果（certs.ListResult）。 */
export interface SslListResult {
  certs: CertInfo[]
  count: number
  storage: StorageInfo
}

/** ssl.renew 结果（certs.RenewResult = CertInfo + 续期结论）。 */
export interface RenewResult extends CertInfo {
  renewed: boolean
  skipped?: string
  backup_path?: string
}

/** ssl.verify 结果（certs.VerifyResult）：探测失败是观测值，不是方法错误。 */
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

/** 到期聚合条目（certs.ExpiringEntry）。 */
export interface ExpiringEntry {
  name: string
  path: string
  not_after: string
  days_left: number
  severity: string
}

/** ssl.expiring 结果（certs.ExpiringResult）。 */
export interface ExpiringResult {
  expiring: ExpiringEntry[]
  checked: number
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

/** ssl.bind.list 结果（certs.BindingsResult）。 */
export interface BindingsResult {
  bindings: SiteBinding[]
  count: number
  hint: string
}

/** 站点侧动作参数（certs.SiteActionParams）。 */
export interface SiteActionParams {
  domain: string
  cert_path?: string
  key_path?: string
  force_https?: boolean
  tls_port?: number
}

/** 站点侧建议动作（certs.SiteAction）：本插件只给载荷，不执行。 */
export interface SiteAction {
  plugin: string
  method: string
  params: SiteActionParams
  note: string
}

/** 443 侧探测（certs.HTTPSProbe）。 */
export interface HTTPSProbe {
  address: string
  reachable: boolean
  matched: boolean
  not_after?: string
  days_left: number
  issuer?: string
  error?: string
}

/** 80 侧探测（certs.HTTPProbe）。 */
export interface HTTPProbe {
  address: string
  reachable: boolean
  status_code: number
  location?: string
  redirects_to_https: boolean
  error?: string
}

/** ssl.https.status 结果（certs.HTTPSStatusResult）。 */
export interface HTTPSStatusResult {
  domain: string
  https: HTTPSProbe
  http: HTTPProbe
  force_https: boolean
  verdict: string
  enforced: boolean
  source: string
  redirect_code: number
  site_action: SiteAction
  hint: string
}

/** ssl.https.enforce 结果（certs.httpsEnforceResult）。 */
export interface HttpsEnforceResult {
  domain: string
  enforced: boolean
  created: boolean
  changed: boolean
  source: string
  updated_at: string
  apply_hint: SiteAction
  storage: StorageInfo
  hint: string
}

/** ssl.https.unenforce 结果（certs.httpsUnenforceResult）。 */
export interface HttpsUnenforceResult {
  domain: string
  enforced: boolean
  removed: boolean
  updated_at: string
  apply_hint: SiteAction
  storage: StorageInfo
  hint: string
}

/** ssl.bind.set 结果（certs.SetBindingResult）。 */
export interface SetBindingResult {
  binding: SiteBinding
  created: boolean
  site_bind: SiteAction
  https?: HTTPSStatusResult
  hint: string
}

/** ssl.bind.remove 结果（certs.RemoveBindingResult）。 */
export interface RemoveBindingResult {
  removed: number
  binding: SiteBinding
  hint: string
}

/** 外部 ACME 客户端探测（certs.ACMEStatus）。 */
export interface ACMEStatus {
  available: boolean
  tool: string
  version: string
}

/** ssl.acme.issue 结果（certs.ACMEIssueResult）。 */
export interface ACMEIssueResult {
  issued: boolean
  imported: boolean
  tool: string
  domain: string
  cert_path: string
  key_path: string
  not_after?: string
  days_left?: number
  fingerprint_sha256?: string
  output_tail?: string
}

/** 内置 CA 预设（acme.CAPreset）。 */
export interface CaPreset {
  id: string
  name: string
  directory_url: string
  requires_eab: boolean
  notes: string
}

/** 内置 ACME 审计条目（certs.acmeAuditEntry）。 */
export interface AcmeAuditEntry {
  at: string
  action: string
  ca?: string
  directory?: string
  domain?: string
  result: string
  reason?: string
}

/** ssl.acme.builtin.status 结果（certs.ACMEBuiltinStatus，已脱敏）。 */
export interface ACMEBuiltinStatus {
  cert_dir: string
  cert_dir_source: string
  kernel_state_dir?: string
  acme_dir: string
  ca: string
  directory_url: string
  staging: boolean
  webroot?: string
  sites_root?: string
  sites_root_hint?: string
  email?: string
  key_type: string
  eab_configured: boolean
  auto_renew: boolean
  days_before: number
  account_exists: boolean
  account_kid?: string
  presets: CaPreset[]
  storage: StorageInfo
  last_audit: AcmeAuditEntry[]
  legacy_dir_seen: boolean
  hint: string
}

/** ssl.acme.builtin.issue 结果（certs.ACMEBuiltinIssueResult）。 */
export interface ACMEBuiltinIssueResult {
  domain: string
  domains: string[]
  ca: string
  directory_url: string
  staging: boolean
  cert_path: string
  key_path: string
  chain_path?: string
  not_after: string
  days_left: number
  chain_length: number
  backup_path?: string
  order_url?: string
  hint: string
}

/** 自动续期任务描述（certs.ACMEAutoTask，字段与 scheduler.CreateInput 对齐）。 */
export interface AcmeAutoTask {
  name: string
  plugin: string
  method: string
  params: { days_before?: number }
  schedule: string
}

/** ssl.acme.auto 结果（certs.ACMEAutoResult，已脱敏）。 */
export interface ACMEAutoResult {
  ca: string
  directory_url: string
  webroot?: string
  sites_root?: string
  email?: string
  key_type: string
  eab_configured: boolean
  auto_renew: boolean
  days_before: number
  updated_at: string
  next_run_at: string
  task: AcmeAutoTask
  warning?: string
  hint: string
}

/** ssl.renew.set 的推荐任务（certs.RecommendedTask）。 */
export interface RecommendedTask {
  name: string
  plugin: string
  method: string
  params: { name: string; days_before?: number }
  schedule: string
}

/** ssl.renew.set 结果（certs.RenewalTaskResult）。 */
export interface RenewalTaskResult {
  created: boolean
  task_id: string
  next_run_at: string
  recommended_task: RecommendedTask
  hint: string
}

/** 部署三态：单站点判定（certs.DeploySiteStatus）。 */
export interface DeploySiteStatus {
  site: string
  state: string
  https_port: number
  cert_path?: string
  key_path?: string
  serial?: string
  fingerprint_sha256?: string
  observed_serial?: string
  observed_fingerprint_sha256?: string
  reachable: boolean
  matched: boolean
  reloaded: boolean
  reason?: string
  next_step?: string
  checked_at: string
}

/** 受控通道载荷（certs.DeployStep）。 */
export interface DeployStep {
  kind: string
  plugin: string
  method?: string
  params?: SiteActionParams
  action_id?: string
  reason: string
}

/** 部署账本条目（certs.DeployRecord）。 */
export interface DeployRecord {
  cert: string
  state: string
  attempts: number
  max_attempts: number
  next_retry_at?: string
  last_attempt_at?: string
  last_deployed_at?: string
  last_error?: string
  alert_raised: boolean
  alert_reason?: string
  sites: DeploySiteStatus[]
  updated_at: string
}

/** 退避状态（certs.RetryStatus）。 */
export interface RetryStatus {
  attempts: number
  max_attempts: number
  next_retry_at?: string
  last_error?: string
  exhausted: boolean
  backoff_seconds: number
  alert?: string
}

/** 推荐的重试任务（certs.DeployRetryTask）。 */
export interface DeployRetryTask {
  name: string
  plugin: string
  method: string
  params: { https_port?: number }
  schedule: string
}

/** ssl.deploy.status 结果（certs.DeployStatusResult）。 */
export interface DeployStatusResult {
  records: DeployRecord[]
  count: number
  issued: number
  deployed: number
  failed: number
  retry: RetryStatus
  recommended_task: DeployRetryTask
  storage: StorageInfo
  hint: string
}

/** ssl.deploy.apply 结果（certs.DeployApplyResult）。 */
export interface DeployApplyResult {
  cert: string
  state: string
  driver: string
  sites: DeploySiteStatus[]
  steps: DeployStep[]
  retry: RetryStatus
  site_count: number
  deployed: number
  failed: number
  record: DeployRecord
  hint: string
}

/** ssl.deploy.retry 结果（certs.DeployRetryResult）。 */
export interface DeployRetryResult {
  checked: number
  attempted: number
  deployed: number
  failed: number
  skipped: number
  entries: { cert: string; action: string; state: string; reason?: string }[]
  next_run_at: string
  hint: string
}

/** 插件配置表单字段（plugincfg.Field）。 */
export interface PluginConfigField {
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

/** 插件配置表单描述（plugincfg.Schema）。 */
export interface PluginConfigSchema {
  title: string
  fields: PluginConfigField[]
}

/** ssl.config.get 结果（plugincfg.GetResult）。 */
export interface PluginConfigGetResult {
  schema: PluginConfigSchema
  values: Record<string, unknown>
  source: string
}

/** ssl.config.set 结果（plugincfg.SetResult）。 */
export interface PluginConfigSetResult {
  saved: boolean
  applied: boolean
  restart_required: boolean
  warnings: string[]
}

/** GET /api/v1/plugins 的插件视图（本视图只取用到的字段）。 */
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

/** 内核定时任务（scheduler.Task，本视图只取用到的字段）。 */
export interface SchedulerTask {
  id: string
  name: string
  plugin: string
  method: string
  params?: unknown
  schedule?: string
  interval_s?: number
  enabled: boolean
  timeout_s: number
  next_run_at: string
  last_run_at?: string
  last_result?: string
}

/** GET /api/v1/scheduler/tasks 响应体。 */
export interface SchedulerListResult {
  tasks: SchedulerTask[]
}

/** 内核建任务入参（scheduler.CreateInput）。 */
export interface SchedulerCreateInput {
  name: string
  plugin: string
  method: string
  params: Record<string, unknown>
  schedule?: string
  interval_s?: number
  timeout_s?: number
  enabled?: boolean
}
