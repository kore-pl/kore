// Redis 视图的数据契约：字段与 kore-plugin-redis 的 Go 结果结构逐项对齐。
// 真源（按 info.json 方法面）：
//   kore-plugin-redis/internal/redisop/types.go      通用方法（instances/info/memory/persistence/slowlog/keyInfo/set/...）
//   kore-plugin-redis/internal/redisop/dbkeys.go     逻辑库与分类型键方法（dbList/keyScan/keyValue/keySet/keyDelete/keyTtl/keyRename/dbFlush）
//   kore-plugin-redis/internal/plugincfg              config.get / config.set
//   kore-plugin-discover/internal/probe/types.go     discover.services 的单条服务
// JSON tag 用 snake_case，这里保持同名；可选字段按 Go 的 omitempty 标记。

/** redis.instances 的单实例探测结果。 */
export interface InstanceStatus {
  name: string
  host: string
  port: number
  reachable: boolean
  version: string
  uptime_s: number
  error: string
  credential_source?: string
}

/** redis.instances 结果。 */
export interface InstancesResult {
  instances: InstanceStatus[]
  count: number
}

/** INFO server 段的结构化字段。 */
export interface InfoServer {
  version: string
  uptime_s: number
  tcp_port: number
}

/** INFO clients 段。 */
export interface InfoClients {
  connected: number
}

/** INFO memory 段。 */
export interface InfoMemory {
  used_memory_human: string
  used_memory_peak_human: string
  maxmemory_human: string
}

/** INFO stats 段。 */
export interface InfoStats {
  total_connections_received: number
  total_commands_processed: number
  keyspace_hits: number
  keyspace_misses: number
}

/** INFO persistence 段。 */
export interface InfoPersistence {
  rdb_last_save_time: number
  aof_enabled: boolean
}

/** redis.info 结果；keyspace 的键是 dbN，值形如 "keys=1,expires=0"。 */
export interface InfoResult {
  instance: string
  server: InfoServer
  clients: InfoClients
  memory: InfoMemory
  stats: InfoStats
  persistence: InfoPersistence
  keyspace: Record<string, string>
}

/** 键扫描结果中的一项。 */
export interface KeyEntry {
  key: string
  type: string
  ttl_s: number
}

/** redis.keyScan 的一页结果；total 是该库 DBSIZE。 */
export interface KeyScanResult {
  instance: string
  db: number
  keys: KeyEntry[]
  page: number
  page_size: number
  total: number
  scanned: number
  truncated: boolean
  has_more: boolean
}

/** hash 的一个字段。 */
export interface HashField {
  field: string
  value: string
}

/** zset 的一个成员；score 用字符串保留 Redis 原值。 */
export interface ZSetEntry {
  member: string
  score: string
}

/** redis.keyValue 的分类型结构化值：按 type 只填对应字段。 */
export interface KeyValueResult {
  instance: string
  db: number
  key: string
  type: string
  ttl_s: number
  persistent: boolean
  length: number
  string_value: string | null
  hash: HashField[] | null
  list: string[] | null
  set: string[] | null
  zset: ZSetEntry[] | null
  truncated: boolean
}

/** redis.keyInfo 结果（TYPE/TTL/MEMORY USAGE/OBJECT ENCODING）。 */
export interface KeyInfoResult {
  key: string
  type: string
  encoding: string
  ttl_s: number
  memory_bytes: number
}

/** redis.keySet 结果。 */
export interface KeySetResult {
  instance: string
  db: number
  key: string
  type: string
  written: number
  ttl_s: number
  replace: boolean
}

/** redis.keyDelete 结果。 */
export interface KeyDeleteResult {
  instance: string
  db: number
  deleted: number
  keys: string[]
}

/** redis.keyTtl 结果；cleared 表示 seconds=-1 时确实清掉了 TTL。 */
export interface KeyTTLResult {
  instance: string
  db: number
  key: string
  ttl_s: number
  cleared: boolean
}

/** redis.keyRename 结果（默认 RENAMENX）。 */
export interface KeyRenameResult {
  instance: string
  db: number
  key: string
  new_key: string
  renamed: boolean
  target_existed: boolean
  nx: boolean
  hint?: string
}

/** redis.move 结果。 */
export interface MoveResult {
  key: string
  db: number
  moved: boolean
  hint?: string
}

/** redis.copy 结果；dest_db=-1 表示同库复制。 */
export interface CopyResult {
  key: string
  dest: string
  dest_db: number
  copied: boolean
  replaced: boolean
  hint?: string
}

/** 一个逻辑库的键数。 */
export interface DBEntry {
  index: number
  keys: number
}

/** redis.dbList 结果。 */
export interface DBListResult {
  instance: string
  databases: DBEntry[]
  total_keys: number
  default_db: number
  configured_databases: number
}

/** redis.dbFlush 结果。 */
export interface DBFlushResult {
  instance: string
  db: number
  flushed: boolean
  async: boolean
  audit_note: string
  message: string
}

/** redis.persistence 结果（INFO persistence）。 */
export interface PersistenceResult {
  instance: string
  aof_enabled: boolean
  aof_last_write_status: string
  aof_size: number
  rdb_last_save_time: number
  rdb_changes_since_save: number
  rdb_bgsave_in_progress: boolean
}

/** redis.memory 结果。 */
export interface MemoryResult {
  instance: string
  used: number
  peak: number
  maxmemory: number
  maxmemory_policy: string
  fragmentation_ratio: number
  eviction_keys: number
}

/** 一条慢查询记录。 */
export interface SlowlogEntry {
  id: number
  ts: number
  duration_us: number
  command: string
  args_summary: string
}

/** redis.slowlog 结果。 */
export interface SlowlogResult {
  entries: SlowlogEntry[]
  count: number
}

/** 允许读写三个白名单参数。 */
export interface ServerConfig {
  maxmemory: string
  maxmemory_policy: string
  timeout: string
}

/** redis.serverConfig.get 结果。 */
export interface ServerConfigResult {
  instance: string
  config: ServerConfig
}

/** redis.serverConfig.set 结果。 */
export interface ServerConfigSetResult {
  instance: string
  changed: string[]
  config: ServerConfig
}

/** redis.bgsave 结果。 */
export interface BgsaveResult {
  started: boolean
  message: string
}

/** config.get 的字段类型（docs/PLUGIN-CONFIG.md 的显式枚举）。 */
export interface ConfigField {
  key: string
  label: string
  type: 'string' | 'int' | 'bool' | 'select' | 'list'
  default?: unknown
  required: boolean
  help: string
  placeholder?: string
  options?: string[]
  min?: number
  max?: number
  /** 密码 / Token 类字段：config.get 不回传原值（"***"）。 */
  sensitive?: boolean
  item?: 'string' | 'int' | 'bool' | 'select'
}

/** redis.config.get 结果。 */
export interface ConfigGetResult {
  schema: { title?: string; fields: ConfigField[] }
  values: Record<string, unknown>
  source?: string
}

/** redis.config.set 结果。 */
export interface ConfigSetResult {
  saved?: boolean
  applied?: boolean
  restart_required?: boolean
  warnings?: string[]
}

/** discover.services 的单条服务（只取本视图用到的字段）。 */
export interface DiscoveredService {
  id: string
  name: string
  found: boolean
  /** 旧版 discover 只有 version（客户端版本）；0.2.0 起改用下面两个字段。 */
  version?: string
  client_version?: string
  server_version?: string
  version_source: string
  version_hint?: string
  running: boolean
  running_hint?: string
  port: number
  install_hint?: string
}

/** GET /api/v1/plugins 的插件视图（只取可用性判断用到的字段）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  enabled: boolean
  state: string
}

/** 插件在本机的可用状态。 */
export type PluginAvailability = 'checking' | 'ready' | 'disabled' | 'missing' | 'error'

/** 键值编辑模型：string 用 text，hash/zset 两列，list/set 单列。 */
export interface EditRow {
  left: string
  right: string
}

export interface EditModel {
  type: string
  text: string
  rows: EditRow[]
}

/** 顶部提示（成功 / 失败）。 */
export interface NoticeItem {
  tone: 'ok' | 'warn' | 'fail'
  text: string
}

/** 键管理操作类型。 */
export type KeyManageOp = 'rename' | 'move' | 'copy'
