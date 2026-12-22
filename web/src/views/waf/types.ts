// WAF 视图的对外契约类型：逐项对应 kore-plugin-waf 的结果结构
// （internal/wafop/types.go、nft.go、ruleadmin.go、l7.go、p1.go、plugincfg.go）
// 与 info.json 的 method_capabilities 方法清单。
// 只声明 UI 真正读取的字段：后端新增字段不影响这里，删除 / 改名由 TypeScript 报出来。

/** 一次引擎探测的证据（命中的文件或命令输出）。 */
export interface Probe {
  engine: string
  found: boolean
  evidence: string
}

/** waf.status.backend：kore 自有 nft 数据面的状态。 */
export interface StatusBackend {
  tool: string
  available: boolean
  channel: boolean
  table: string
  chain: string
  present: boolean
  mode: string
  level: string
  banned_count: number
  rules_count: number
  reason?: string
  hint?: string
}

/** waf.status 的结果：引擎平面（只读探测）+ 数据面（可写）。 */
export interface WafStatus {
  available: boolean
  engine: string
  version?: string
  version_source?: string
  rules_count: number
  mode: string
  mode_source?: string
  level?: string
  crs_version?: string
  error_code?: string
  hint?: string
  requires_root: boolean
  probed?: Probe[]
  backend: StatusBackend
}

/** 一次 nft 操作步骤（失败时定位卡在哪一步）。 */
export interface NftStep {
  action: string
  exit_code: number
  ok: boolean
  detail?: string
}

/** nft 封禁集合里的一个元素。 */
export interface NftElement {
  ip: string
  timeout_s?: number
  expires_s?: number
  set: string
}

/** nft 链上的一条规则（含计数器）。 */
export interface NftRule {
  handle: number
  summary: string
  verdict: string
  packets: number
  bytes: number
  has_counter: boolean
}

/** waf.rules.nft：数据面规则与封禁的快照。 */
export interface NftRuleset {
  table: string
  chain: string
  present: boolean
  mode: string
  rules_count: number
  rules: NftRule[]
  bans_count: number
  bans: NftElement[]
}

/** kore_waf 链上的托管规则（内置 + 自定义）。 */
export interface ChainRule {
  name: string
  expr: string
  action: string
  enabled: boolean
  builtin: boolean
  handle?: number
  expr_tokens?: number
}

/** 引擎侧的一个规则集（通常对应一个 .conf / .rules 文件）。 */
export interface RuleSet {
  name: string
  path: string
  rule_count: number
  enabled: boolean
}

/** waf.rules 的结果。 */
export interface RulesResult {
  engine: string
  available: boolean
  error_code?: string
  hint?: string
  rulesets: RuleSet[]
  total: number
  nft: NftRuleset
  chain: ChainRule[]
}

/** waf.rule.add / remove / toggle 的结果。 */
export interface RuleChangeResult {
  applied: boolean
  dry_run: boolean
  op: string
  rule: ChainRule
  chain: ChainRule[]
}

/** 一份日志文件的读取情况（只读尾部）。 */
export interface LogSource {
  path: string
  exists: boolean
  readable: boolean
  bytes_scanned: number
  truncated: boolean
  lines: number
  matched: number
  error?: string
}

/** 一条解析出的拦截 / 检测记录。 */
export interface LogEntry {
  time: string
  ip: string
  uri: string
  rule_id: string
  action: string
  source?: string
}

/** waf.logs 的结果。 */
export interface LogsResult {
  engine: string
  available: boolean
  error_code?: string
  hint?: string
  sources: LogSource[]
  entries: LogEntry[]
  count: number
  limit: number
  since?: string
  scanned_lines: number
  matched_lines: number
  skipped_unparsed: number
}

/** waf.bans 的结果。 */
export interface BansResult {
  present: boolean
  mode: string
  count: number
  bans: NftElement[]
}

/** waf.ban 的结果。 */
export interface BanResult {
  ip: string
  family: string
  set?: string
  ttl_s?: number
  reason?: string
  banned: boolean
  hint?: string
  steps: NftStep[]
}

/** waf.unban 的结果（不在集合里也算成功）。 */
export interface UnbanResult {
  ip: string
  family: string
  set: string
  removed: boolean
  hint?: string
  steps: NftStep[]
}

/** waf.toggle 的结果：模式 / 等级切换 + 回读校验。 */
export interface ModeResult {
  mode: string
  previous_mode: string
  level: string
  previous_level: string
  applied: boolean
  verified: boolean
  hint?: string
  rules: NftRule[]
  steps: NftStep[]
}

// ── HTTP 层：CC 限流（waf.l7.*）────────────────────────────────────────────

/** CC 限流片段的只读状态。 */
export interface L7Fragment {
  path: string
  exists: boolean
  size: number
  sha256?: string
  marker_present: boolean
  rate?: number
  burst?: number
  status?: number
}

/** nginx -T 生效性门的结果。 */
export interface L7Dump {
  checked: boolean
  ok: boolean
  contains_marker: boolean
  detail?: string
}

/** waf.l7.status 的结果。 */
export interface L7StatusResult {
  available: boolean
  fragment: L7Fragment
  dump: L7Dump
  enabled: boolean
  error_code?: string
  hint?: string
  requires_root: boolean
}

/** CC 限流操作的一步。 */
export interface L7Step {
  action: string
  ok: boolean
  detail?: string
}

/** waf.l7.enable / disable 的结果。 */
export interface L7ApplyResult {
  applied: boolean
  verified: boolean
  enabled: boolean
  already_disabled?: boolean
  fragment: L7Fragment
  rate?: number
  burst?: number
  status?: number
  steps: L7Step[]
  rolled_back?: boolean
}

// ── HTTP 层：流量规则 P1（waf.l7.p1*）────────────────────────────────────

/** P1 单份片段的只读状态。 */
export interface P1Fragment {
  path: string
  exists: boolean
  size: number
  sha256?: string
  marker_present: boolean
}

/** dump 中两个 marker 的命中情况。 */
export interface P1Marker {
  maps: boolean
  server: boolean
}

/** P1 覆盖度：期望 = site vhost 的 server{} 数，实际 = 固定 include 行数。 */
export interface P1Coverage {
  expected: number
  actual: number
  inc_sections: number
  matched: boolean
}

/** 已落盘规则的只读快照（表单回填用）。 */
export interface P1Rules {
  uaPatterns: string[]
  blockScanners: string[]
  refererAllow: string[]
}

/** waf.l7.p1Status 的结果。 */
export interface P1StatusResult {
  available: boolean
  pair: string
  enabled: boolean
  maps: P1Fragment
  server: P1Fragment
  marker: P1Marker
  coverage: P1Coverage
  rules: P1Rules
  rules_error?: string
  config_valid: boolean
  summary: string
  error_code?: string
  hint?: string
  requires_root: boolean
}

/** P1 操作的一步。 */
export interface P1Step {
  action: string
  ok: boolean
  detail?: string
}

/** waf.l7.p1Enable / p1Disable 的结果：reverted / config_valid / verified 三字段分开。 */
export interface P1ApplyResult {
  applied: boolean
  enabled: boolean
  verified: boolean
  reverted: boolean
  config_valid: boolean
  already_disabled?: boolean
  pair: string
  maps: P1Fragment
  server: P1Fragment
  coverage: P1Coverage
  steps: P1Step[]
}

// ── 插件配置（waf.config.get / set）────────────────────────────────────────

/** 配置值：字符串 / 整数 / 字符串列表。 */
export type ConfigValue = string | number | string[]

/** 配置表单的一个字段（由插件 schema 驱动，UI 不硬编码字段清单）。 */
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

/** 配置表单描述。 */
export interface ConfigSchema {
  title: string
  fields: ConfigField[]
}

/** waf.config.get 的结果。 */
export interface ConfigGetResult {
  schema: ConfigSchema
  values: Record<string, ConfigValue>
  source: string
}

/** waf.config.set 的结果。 */
export interface ConfigSetResult {
  saved: boolean
  applied: boolean
  restart_required: boolean
  warnings: string[]
}
