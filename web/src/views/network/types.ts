// 网络管理视图的数据形状：逐项对照 kore-plugin-network 的 internal/netop 结果结构，
// 字段名与 JSON tag 一致（不臆造字段，可选字段按 Go omitempty 标 ?）。
// 视图只消费这些类型；契约原文见报告 .agents/specs/0018-frontend-solidjs/views-network-dns.md。

/** 网卡上的一个地址。 */
export interface IfaceAddr {
  family: string
  address: string
  prefix_len: number
  cidr: string
  scope: string
  label: string
  dynamic: boolean
}

/** 网卡累计流量计数（只读 sysfs）。 */
export interface IfaceTraffic {
  rx_bytes: number
  tx_bytes: number
  rx_packets: number
  tx_packets: number
  rx_errors: number
  tx_errors: number
}

/** 一张网卡。 */
export interface Iface {
  name: string
  index: number
  mac: string
  state: string
  oper_state: string
  mtu: number
  loopback: boolean
  link_type: string
  flags: string[]
  addrs: IfaceAddr[]
  ipv4: string[]
  ipv6: string[]
  gateway: string
  default_route: boolean
  management: boolean
  traffic: IfaceTraffic | null
}

/** network.ifaceList 的结果。 */
export interface IfaceListResult {
  backend: string
  backend_detail: string
  ifaces: Iface[]
  count: number
  management_iface: string
  management_source: string
  available: boolean
  error: string
  error_code?: string
  hint?: string
}

/** 一条路由。 */
export interface Route {
  dst: string
  gateway: string
  dev: string
  pref_src: string
  protocol: string
  scope: string
  metric: number
  type: string
  flags: string[]
  default: boolean
  family: string
}

/** network.routeList 的结果。 */
export interface RouteListResult {
  routes: Route[]
  count: number
  truncated: boolean
  defaults: Route[]
  available: boolean
  error: string
  error_code?: string
  hint?: string
}

/** 一条链路级 DNS 上游。 */
export interface DNSUpstream {
  link: string
  servers: string[]
  current: string
  default_route: boolean
}

/** 系统 DNS 现状。 */
export interface DNSState {
  source: string
  resolv_conf_path: string
  nameservers: string[]
  search: string[]
  options: string[]
  resolved_upstreams: DNSUpstream[]
  resolved_running: boolean
  warnings: string[]
}

/** network.dnsGet 的结果。 */
export interface DNSGetResult {
  state: DNSState
  available: boolean
  error: string
  error_code?: string
  hint?: string
}

/** 一条监听记录。 */
export interface Listener {
  port: number
  proto: string
  address: string
  scope: string
  iface: string
  process: string
  pid: number
  exposed: boolean
}

/** network.portListen 的结果。 */
export interface PortListenResult {
  listeners: Listener[]
  count: number
  truncated: boolean
  exposed_count: number
  attributable: boolean
  available: boolean
  error: string
  error_code?: string
  hint?: string
}

/** 单条连通性探测结果。 */
export interface CheckResult {
  name: string
  label: string
  ok: boolean
  method: string
  target: string
  latency_ms: number
  detail: string
}

/** network.netStatus 的结果。 */
export interface NetStatusResult {
  checks: CheckResult[]
  healthy: number
  degraded: number
  failed: number
  management_iface: string
  management_source: string
  summary: string
  available: boolean
  error: string
  error_code?: string
  hint?: string
}

/** 执行计划里的一步。 */
export interface PlanStep {
  phase: string
  command: string
  argv?: string[]
  root_action_id?: string
  root_args?: string[]
  needs_root: boolean
  note: string
}

/** 本动作与内核受控形状表的对齐结论。 */
export interface KernelShapeStatus {
  command: string
  statement: string
  shape_exists: boolean
  shape_accepts_values: boolean
  conclusion: string
}

/** 真实执行过的一步的证据。 */
export interface ExecutedStep {
  phase: string
  argv: string[]
  exit_code: number
  stdout?: string
  stderr?: string
  error?: string
}

/** 真实执行证据；只出计划时 attempted=false。 */
export interface ExecutionResult {
  attempted: boolean
  applied: boolean
  verified: boolean
  steps: ExecutedStep[]
  read_back?: string
  error?: string
  error_code?: string
  hint?: string
}

/** 一次写操作的完整执行计划（原值 → 新值 → 备份 → 应用 → 回读 → 回滚）。 */
export interface ChangePlan {
  action: string
  backend: string
  target: string
  before: string
  after: string
  backup_path: string
  writes_host: boolean
  host_paths: string[]
  risk: string
  risk_reason: string
  breaks_management: boolean
  requires_confirm: boolean
  rollback_command: string
  steps: PlanStep[]
  blocked: boolean
  blocked_reason: string
  unblock_hint: string
  mode: string
  kernel_shape: KernelShapeStatus
  execution: ExecutionResult
}

/** ifaceSet / ifaceUp / ifaceDown / routeAdd / routeDelete / dnsSet 的共同结果。 */
export interface WriteResult {
  plan: ChangePlan
  journal_recorded: boolean
  journal_error?: string
  warnings: string[] | null
}

/** 变更账本里的一条记录。 */
export interface ChangeEntry {
  ts: string
  summary?: string
  plugin: string
  action: string
  target: string
  before?: string
  after?: string
  state: string
  reversible: boolean
  rollback_command?: string
  host_paths?: string[]
  error?: string
  blocked?: boolean
  blocked_reason?: string
  executed?: boolean
  verified?: boolean
  failed_step?: string
}

/** network.changes 的结果。 */
export interface ChangesResult {
  entries: ChangeEntry[]
  count: number
  skipped_lines: number
  journal_path: string
  available: boolean
  note: string
}

/** network.validate 的结果。 */
export interface ValidateResult {
  valid: boolean
  kind: string
  normalized: string
  family: string
  prefix_len: number
  same_subnet: boolean
  servers: string[] | null
}
