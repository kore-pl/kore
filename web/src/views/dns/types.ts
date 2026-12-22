// DNS 视图的数据形状：逐项对照 kore-plugin-dns 的 internal/dnsop 结果结构，
// 字段名与 JSON tag 一致（不臆造字段，可选字段按 Go omitempty 标 ?）。

/** 一个监听套接字（DNS 端口 TCP / UDP）。 */
export interface Listening {
  addr: string
  port: number
  proto: string
  process?: string
}

/** 单个引擎的探测结果。 */
export interface EngineStatus {
  engine: string
  name: string
  detected: boolean
  running: boolean
  primary: boolean
  version: string
  unit?: string
  enabled?: string
  listening: Listening[] | null
  upstreams: string[] | null
  config_paths: string[] | null
  note?: string
  error?: string
}

/** dns.status 的结果。 */
export interface StatusResult {
  available: boolean
  engine: string
  version: string
  listening: Listening[] | null
  upstreams: string[] | null
  engines: EngineStatus[] | null
  resolv_nameservers: string[] | null
  checked_at: string
  hint?: string
  error_code?: string
}

/** 一个区域的只读视图。 */
export interface ZoneEntry {
  name: string
  type: string
  file: string
  records_count: number
  readable: boolean
  engine: string
}

/** dns.zones 的结果。 */
export interface ZonesResult {
  engine: string
  zones: ZoneEntry[] | null
  count: number
  scanned: string[] | null
  warnings: string[] | null
  hint?: string
  error_code?: string
}

/** 一条 DNS 记录。 */
export interface DnsRecord {
  name: string
  type: string
  value: string
  ttl: number
}

/** dns.records 的结果。 */
export interface RecordsResult {
  zone: string
  engine: string
  file: string
  records: DnsRecord[] | null
  count: number
  total: number
  truncated: boolean
}

/** 一条查询应答。 */
export interface Answer {
  name: string
  type: string
  value: string
  ttl: number
}

/** dns.query 的结果。 */
export interface QueryResult {
  name: string
  type: string
  answers: Answer[] | null
  rcode: string
  elapsed_ms: number
  resolver: string
  note?: string
}

/** dns.engine.start / stop / restart 的结果。 */
export interface EngineControlResult {
  engine: string
  unit: string
  action: string
  ok: boolean
  running: boolean
  enabled: string
  version?: string
  hint?: string
}

/** dns.engine.upgrade 的结果：只给计划，不代执行（executed 恒 false）。 */
export interface EngineUpgradeResult {
  engine: string
  manager: string
  package: string
  installed: string
  candidate: string
  upgradable: boolean
  commands: string[] | null
  executed: boolean
  hint: string
}

/** dns.reload 的结果。 */
export interface ReloadResult {
  engine: string
  reloaded: boolean
  reload_required: boolean
  command?: string
  hint?: string
}

/** 视图内部：从区域记录跳到「增删记录」表单时携带的预填值（不是后端契约）。 */
export interface WriteSeed {
  op: 'add' | 'update' | 'delete'
  zone: string
  name: string
  type: string
  value: string
  ttl: number
}

/** dns.record.add / update / delete 的结果。 */
export interface RecordWriteResult {
  operation: string
  channel: string
  zone: string
  name: string
  type: string
  value?: string
  ttl?: number
  previous: string[] | null
  changed: boolean
  applied: boolean
  verified: boolean
  verified_by?: string
  rolled_back: boolean
  journal?: string
  reload_required: boolean
  server: string
  port: number
  hint?: string
  error_code?: string
}
