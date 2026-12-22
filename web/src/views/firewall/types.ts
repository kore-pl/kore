// 防火墙视图的数据契约：字段名与形状逐项来自 kore-plugin-firewall
// （info.json 的方法声明 + internal/fwop/*.go 的结果结构）。
// 只声明界面真正读取的字段；后端新增字段不会破坏这里（多余字段忽略）。

/** 防火墙后端：ufw 可写；iptables 只读；none 未检测到。 */
export type FirewallBackend = 'ufw' | 'iptables' | 'none' | string

/** firewall.status 的结果（StatusResult）。available=false 时其余状态字段不可信。 */
export interface FirewallStatus {
  backend: FirewallBackend
  available: boolean
  enabled: boolean
  default_in: string
  rules_count: number
  error: string
  /** 机器可读错误码（非 root 时 E_NEED_ROOT）。 */
  error_code?: string
  /** 「下一步怎么做」的中文提示。 */
  hint?: string
}

/** 一条统一结构的防火墙规则（ufw 编号）。port 单端口为数字，区间/多端口为字符串。 */
export interface FirewallRule {
  index: number
  action: string
  direction: string
  proto: string
  port: number | string
  from: string
  comment: string
}

/** firewall.rules 的结果。 */
export interface RulesResult {
  backend: string
  rules: FirewallRule[]
  count: number
}

/** 写操作（allowPort / denyPort / enable / disable）的结果；dry_run=true 时 applied 恒 false。 */
export interface WriteResult {
  applied: boolean
  dry_run: boolean
  backend: string
  command: string[]
  rule?: FirewallRule
  deleted?: FirewallRule
}

/** IP 名单条目类型：白名单 / 黑名单 / 临时封禁（防爆破）。 */
export type IpMode = 'allow' | 'deny' | 'ban'

/** IP 白/黑名单的一条记录。 */
export interface IpRule {
  id: string
  mode: IpMode
  ip: string
  comment?: string
  created_at: string
  expires_at?: string
  expired?: boolean
}

/** 防爆破配置。 */
export interface BruteConfig {
  enabled: boolean
  threshold: number
  ban_min: number
}

/** firewall.ipList 的结果。 */
export interface IpListResult {
  rules: IpRule[]
  count: number
  brute: BruteConfig
  backend: string
  error?: string
}

/** IP 名单写操作（ipAllow / ipDeny / ipRemove）的结果。 */
export interface IpWriteResult {
  applied: boolean
  dry_run: boolean
  command: string[]
  rule: IpRule
  note?: string
}

/** firewall.ipValidate 的结果：地址族与归一化值由插件裁决。 */
export interface IpCheck {
  valid: boolean
  family: 'ipv4' | 'ipv6'
  normalized: string
  cidr: boolean
}

/** 一条端口转发规则。 */
export interface ForwardRule {
  id: string
  local_port: number
  proto: string
  target_addr: string
  target_port: number
  comment?: string
  created_at: string
}

/** 转发数据面状态：未就绪时 reason 说明缺什么。 */
export interface DataPlane {
  ready: boolean
  backend: string
  reason?: string
}

/** firewall.forwardList 的结果。local_addrs 用于提示「目标打回本机」的风险。 */
export interface ForwardListResult {
  rules: ForwardRule[]
  count: number
  data_plane: DataPlane
  local_addrs: string[]
}

/** 端口转发写操作的结果。applied=false + note 表示幂等命中或未下发。 */
export interface ForwardWriteResult {
  applied: boolean
  dry_run: boolean
  command: string[]
  rule: ForwardRule
  note?: string
  data_plane: DataPlane
}

/** 规则测试命中链上的一步。 */
export interface RuleTestStep {
  stage: string
  index: number
  rule: string
  action: string
  matched: boolean
  reason: string
}

/** firewall.ruleTest 的结果：只推演，不写真实防火墙（simulated 恒 true）。 */
export interface RuleTestResult {
  decision: string
  stage: string
  matched_rule?: string
  matched_at?: number
  default_in?: string
  chain: RuleTestStep[]
  evaluated: number
  backend: string
  notes: string[]
  simulated: boolean
}

/** 导出统计。 */
export interface ExportStats {
  port_rules: number
  ip_rules: number
  forward_rules: number
  total: number
}

/** firewall.rulesExport 的结果：json / text 两种格式同回。 */
export interface ExportResult {
  format: string
  json: string
  text: string
  stats: ExportStats
  notes: string[]
}

/** 导入冲突：类型 / 条目 / 原因。 */
export interface ImportConflict {
  kind: string
  item: string
  reason: string
}

/** firewall.rulesImport 的结果（增量合并，不覆盖已有规则）。 */
export interface ImportResult {
  dry_run: boolean
  applied: boolean
  imported: number
  skipped: number
  conflicts: ImportConflict[]
  notes: string[]
}

/** 一条差异：类型 / 段 / 条目 / 期望值 / 实际值 / 说明。 */
export interface SyncDiff {
  kind: string
  segment: string
  item: string
  declared?: string
  actual?: string
  detail: string
}

/** firewall.rulesSync 的结果：只报告差异，不自动修改。 */
export interface SyncResult {
  backend: string
  read_only: boolean
  consistent: boolean
  diffs: SyncDiff[]
  counts: { missing: number; orphan: number; drift: number }
  notes: string[]
}
