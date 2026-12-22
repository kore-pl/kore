// 数据库视图的契约类型：字段名逐字对照两个插件仓的 Go 结构体（json tag），不臆造。
// - kore-plugin-db-mysql/internal/mysqlop/{types,tableschema,slowlog}.go
// - kore-plugin-db-postgres/internal/pgop/{types,table_types,slowlog}.go
// 行数据是数据库动态列，前端只能按「列名 → 标量」读取；这里显式声明为 Record<string, unknown>，
// 读取处一律经 cellText() 收口成字符串，不把动态结构散落到组件里。

/** 当前数据库连接类型（与 localStorage 键 kore.db.type 的取值一致）。 */
export type DbType = 'mysql' | 'postgres'

/** db-mysql.instances / db-postgres.instances 的单条结果（两域同形状）。 */
export interface InstanceStatus {
  name: string
  host: string
  port: number
  reachable: boolean
  version: string
  error: string
  /** kernel_env | plugin_config | none（只读诊断，不含口令）。 */
  credential_source: string
}

/** instances 结果；hint 只有 PostgreSQL 在空态 / 全不可达时给出。 */
export interface InstancesResult {
  instances: InstanceStatus[]
  count?: number
  hint?: string
}

/** 单个库：MySQL 返回裸字符串，PostgreSQL 返回 {name,size_bytes}。 */
export interface DatabaseInfo {
  name: string
  size_bytes?: number
}

/** databases 结果（databases 字段两域形状不同，由调用方归一）。 */
export interface DatabasesResult {
  instance: string
  databases: Array<string | DatabaseInfo>
  count: number
}

/** query / exec 的结构化结果（两域同形状）。 */
export interface QueryResult {
  columns: string[]
  rows: Array<Record<string, unknown>>
  row_count: number
  truncated: boolean
}

/** exec 结果在 QueryResult 之上多了写语句元信息。 */
export interface ExecResult extends Partial<QueryResult> {
  instance?: string
  kind?: string
  executed?: boolean
}

/** status 结果：MySQL 与 PostgreSQL 的字段并集（按当前域取用）。 */
export interface StatusResult {
  instance?: string
  version?: string
  uptime_s?: number
  // MySQL
  max_connections?: number
  threads_connected?: number
  queries?: number
  slow_queries?: number
  // PostgreSQL
  connections?: number
  databases?: number
  cache_hit_ratio?: number
  blocks_hit?: number
  blocks_read?: number
}

/** slowlog 的单条聚合；MySQL digest 与 PG pg_stat_statements 字段不同，读取处做归一。 */
export interface SlowQueryItem {
  schema?: string
  digest?: string
  sql_text?: string
  query?: string
  executions?: number
  total_ms?: number
  avg_ms?: number
  max_ms?: number
  rows_examined_avg?: number
  rows_sent_avg?: number
  first_seen?: string
  last_seen?: string
  // PostgreSQL 原字段
  total_time?: number
  mean?: number
  max?: number
  rows?: number
}

/** slowlog 结果：PostgreSQL 扩展未就绪时 available=false + hint（不是错误）。 */
export interface SlowLogResult {
  instance?: string
  source?: string
  schema?: string
  min_ms?: number
  limit?: number
  available?: boolean
  count?: number
  queries?: SlowQueryItem[]
  warnings?: string[]
  hint?: string
}

/** tables 结果的归一形态：MySQL 只有表名，PostgreSQL 带 schema / 类型 / 容量 / 估算行数。 */
export interface TableEntry {
  name: string
  schema?: string
  type?: string
  sizeBytes?: number
  rowEstimate?: number
}

/** MySQL db-mysql.tables 结果。 */
export interface MyTablesResult {
  instance: string
  database: string
  tables: string[]
  count: number
}

/** PostgreSQL db-postgres.tables 结果。 */
export interface PgTablesResult {
  instance: string
  database: string
  schema?: string
  tables: Array<{ schema: string; name: string; type: string; size_bytes: number; row_estimate: number }>
  count: number
  truncated?: boolean
}

/** MySQL describeTable 的列。 */
export interface MyColumn {
  name: string
  data_type: string
  column_type: string
  nullable: boolean
  default_value: string
  default_is_null: boolean
  extra: string
  comment: string
  character_set?: string
  collation?: string
  ordinal_position: number
}

/** MySQL describeTable 的索引。 */
export interface MyIndex {
  name: string
  unique: boolean
  type: string
  method: string
  columns: Array<{ column: string; sub_part: number }>
  comment?: string
  visible?: string
}

/** MySQL describeTable 的外键。 */
export interface MyForeignKey {
  name: string
  columns: string
  referenced_table: string
  referenced_columns: string
}

/** MySQL describeTable 结果。 */
export interface MyTableSchema {
  instance: string
  database: string
  table: string
  engine: string
  charset: string
  collation: string
  row_format: string
  comment: string
  columns: MyColumn[]
  indexes: MyIndex[]
  primary_key: string[]
  foreign_keys: MyForeignKey[]
  create_sql: string
}

/** PostgreSQL describeTable 的列。 */
export interface PgColumn {
  name: string
  data_type: string
  udt_name: string
  nullable: boolean
  default: string
  ordinal_position: number
}

/** PostgreSQL describeTable 的约束（type=p 主键 / f 外键 / u 唯一 …）。 */
export interface PgConstraint {
  name: string
  type: string
  columns: string
  foreign_schema?: string
  foreign_table?: string
  foreign_columns?: string
}

/** PostgreSQL describeTable 结果。 */
export interface PgTableSchema {
  instance: string
  database: string
  schema: string
  table: string
  columns: PgColumn[]
  constraints: PgConstraint[]
}

/** MySQL indexes 结果。 */
export interface MyIndexesResult {
  instance: string
  database: string
  table: string
  indexes: MyIndex[]
  count: number
}

/** PostgreSQL indexes 结果。 */
export interface PgIndex {
  schema: string
  table: string
  name: string
  unique: boolean
  primary: boolean
  method: string
  columns: string
  definition: string
}

/** PostgreSQL indexes 结果。 */
export interface PgIndexesResult {
  instance: string
  database: string
  schema: string
  table: string
  indexes: PgIndex[]
  count: number
}

/** MySQL explain 结果（EXPLAIN 表格）。 */
export interface MyExplainResult {
  instance: string
  database: string
  sql: string
  columns: string[]
  rows: Array<Record<string, unknown>>
  row_count: number
  truncated: boolean
}

/** PostgreSQL explain 结果（文本计划行）。 */
export interface PgExplainResult {
  instance: string
  database: string
  plan: string[]
  analyze: boolean
  count: number
}

/** 插件配置表单的字段（docs/PLUGIN-CONFIG.md §2）。 */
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
  sensitive?: boolean
  item?: 'string' | 'int' | 'bool' | 'select'
}

/** config.get 结果。 */
export interface ConfigGetResult {
  schema: { title: string; fields: ConfigField[] }
  values: Record<string, unknown>
  source: string
}

/** config.set 结果。 */
export interface ConfigSetResult {
  saved: boolean
  applied: boolean
  restart_required: boolean
  warnings?: string[]
}

/** discover.services 的单条服务（只用到的字段子集）。 */
export interface DiscoveredService {
  id: string
  name: string
  found: boolean
  client_version?: string
  server_version?: string
  version_source: string
  version_hint?: string
  running: boolean
  running_hint?: string
  port: number
  install_hint?: string
}

/** 插件清单条目（GET /api/v1/plugins）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  enabled: boolean
  state: string
}

/** SQL 控制台的一个标签页。 */
export interface SqlTab {
  label: string
  sql: string
  result: QueryResult | null
  error: string
  busy: boolean
}

/** 查询历史条目（localStorage，最多 50 条）。 */
export interface QueryHistoryItem {
  sql: string
  at: string
  type: string
  database?: string
}

/** 表结构表格的归一列（MySQL describeTable / PG describeTable 统一）。 */
export interface StructColumn {
  name: string
  type: string
  nullable: boolean
  def: string
  extra: string
  comment: string
}

/** 表结构表格的归一索引。 */
export interface StructIndex {
  name: string
  kind: string
  columns: string
  unique: boolean
  primary: boolean
}

/** 表结构表格的归一外键。 */
export interface StructForeignKey {
  name: string
  columns: string
  target: string
  targetColumns: string
}

/** 表结构面板的归一结果。 */
export interface StructInfo {
  columns: StructColumn[]
  indexes: StructIndex[]
  foreignKeys: StructForeignKey[]
  meta: string
}

/** PG 备份文件条目（db-postgres.backupList）。 */
export interface BackupFile {
  file_name: string
  file_path: string
  size_bytes: number
  modified_at: string
}

/** PG 备份文件列表结果。 */
export interface BackupListResult {
  dir: string
  backups: BackupFile[]
  hint?: string
}

/** 慢查询表格的归一字段（MySQL digest / PG pg_stat_statements 统一到这里）。 */
export interface SlowRow {
  instance: string
  engine: DbType
  schema: string
  sql: string
  digest: string
  executions: number
  totalMs: number | null
  avgMs: number | null
  maxMs: number | null
  rowsExamined: number | null
  rowsReturned: number | null
  firstSeen: string
  lastSeen: string
}
