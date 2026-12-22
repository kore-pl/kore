// SSH 防护视图的数据契约：字段名与形状逐项来自 kore-plugin-ssh-guard
// （info.json 的方法声明 + types.go / methods.go / banview.go / suggest.go / hardening.go）。
// 只声明界面真正读取的字段；后端新增字段不会破坏这里。

/** 防护源检测：fail2ban 是否可自动封禁，日志来源是什么。 */
export interface ProtectionInfo {
  available: boolean
  engine: 'fail2ban' | 'sshd' | 'none' | string
  version?: string
  fail2ban_installed: boolean
  fail2ban_active: boolean
  banned_count: number
  failed_24h: number
  log_source: 'auth' | 'journal' | 'none' | string
  hint?: string
}

/** 单条 sshd 配置审计项。 */
export interface AuditCheck {
  directive: string
  current: string
  compliant: boolean
  recommended: string
  advice: string
}

/** ssh-guard.status 的结果：只读审计 + 防护源检测（applied 恒 false）。 */
export interface StatusResult {
  status: string
  uptime_s: number
  goroutines: number
  checks: AuditCheck[]
  total: number
  issues: number
  applied: boolean
  protection?: ProtectionInfo
  config_source: 'request' | 'host' | 'none' | string
  note?: string
}

/** top_ips 的单条来源统计。 */
export interface IpCount {
  ip: string
  failed: number
  success: number
  total: number
}

/** timeline_hourly 的单小时桶（本地时间）。 */
export interface HourCount {
  hour: string
  failed: number
  success: number
}

/** 失败类型分布条目。 */
export interface FailureKind {
  kind: string
  label: string
  count: number
  ratio: number
}

/** ssh-guard.attempts 的结果。 */
export interface AttemptsResult {
  source: string
  since: string
  until: string
  total: number
  failed: number
  invalid_users: number
  successful_logins: number
  unique_ips: number
  events_without_time: number
  top_ips: IpCount[]
  timeline_hourly: HourCount[]
  kinds?: FailureKind[]
  raw_lines: number
  raw_tail: string[]
  truncated: boolean
  note?: string
}

/** 封禁 / 可疑 IP 单条记录：source=fail2ban 为真封禁，log 为日志推断。 */
export interface BanItem {
  address: string
  failures: number
  last_seen?: string
  reason: string
  source: 'fail2ban' | 'log' | string
  rule?: string
  banned_at?: string
  banned_at_source?: 'observed' | 'log' | 'unknown' | string
  remaining_s?: number | null
  whitelisted: boolean
}

/** ssh-guard.ban.list 的结果。 */
export interface BanListResult {
  bans: BanItem[]
  count: number
  total: number
  limit: number
  offset: number
  engine: string
  source: string
  available: boolean
  applied: boolean
  whitelisted: number
  note?: string
}

/** 白名单条目。 */
export interface WhitelistEntry {
  ip: string
  added_at: string
  note?: string
}

/** 「可能是你自己」的来源 IP 候选（来自成功登录日志）。 */
export interface LoginCandidate {
  ip: string
  last_seen: string
  success: number
}

/** ssh-guard.whitelist 的结果。 */
export interface WhitelistResult {
  entries: WhitelistEntry[]
  count: number
  persisted: boolean
  path?: string
  note?: string
  candidates: LoginCandidate[]
  current_ip?: string
  current_whitelisted: boolean
  banned_whitelisted: string[]
  log_source: string
}

/** 白名单写操作的结果：动作 + 一次回读的完整现状。 */
export interface WhitelistWriteResult {
  ip: string
  added: boolean
  removed: boolean
  whitelist: WhitelistResult
  note?: string
}

/** 封禁 / 解封的结果：真实执行信息 + 回读证明。 */
export interface BanWriteResult {
  ip: string
  action: string
  applied: boolean
  exit_code: number
  stdout?: string
  stderr?: string
  banned: string[]
  banned_count: number
  verified: boolean
  note?: string
}

/** config.get / config.set 的结果（bantime_s 用于推算剩余时长）。 */
export interface ConfigResult {
  log_path: string
  log_source: string
  suspicious_threshold: number
  raw_tail_limit: number
  bantime_s: number
  persisted: boolean
  note: string
}

/** 加固建议的参数（全部可选：不传 = 不改）。 */
export interface SuggestParams {
  disable_password_auth?: boolean
  disable_root_login?: boolean
  port?: number
  max_auth_tries?: number
}

/** 建议配置与当前值的差异项。 */
export interface DiffItem {
  directive: string
  current: string
  suggested: string
}

/** 风险提示：每条都带回滚方式。 */
export interface RiskItem {
  code: string
  level: 'high' | 'medium' | 'low' | string
  message: string
  rollback: string
}

/** ssh-guard.suggest 的结果（dry-run 预览）。 */
export interface SuggestResult {
  config_text: string
  path_hint: string
  diff_from_current?: DiffItem[]
  risk: RiskItem[]
  apply_commands: string[]
  verify_commands: string[]
  dry_run: boolean
}

/** apply-hardening 的结果：写入 drop-in 后的校验与账本信息。 */
export interface HardeningApplyResult {
  applied: boolean
  file: string
  action: string
  sha256?: string
  size?: number
  diff_from_current?: DiffItem[]
  risk: RiskItem[]
  reload_hint: string
  session_hint: string
  rollback: string
  verified: boolean
  verify_note?: string
  precheck?: string
  rolled_back: boolean
}

/** rollback-hardening 的结果：按账本撤销。 */
export interface HardeningRollbackResult {
  rolled_back: boolean
  file: string
  operation: string
  ledger_purge_op: string
  hint: string
}

/** confirm-token 端点的响应（一次性令牌）。 */
export interface ConfirmToken {
  token: string
  plugin_id: string
  action_id: string
  expires_at: string
}
