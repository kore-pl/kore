// 表数据视图的契约类型：字段名逐字对照两个插件仓的 Go 结构体（json tag）。
// 来源：kore-plugin-db-mysql/internal/mysqlop/tableschema.go、
//       kore-plugin-db-postgres/internal/pgop/table_types.go。

/** 数据库类型。 */
export type DbType = 'mysql' | 'postgres'

/** 连接条目（两域同形状）。 */
export interface InstanceStatus {
  name: string
  host: string
  port: number
  reachable: boolean
  version: string
  error: string
  credential_source: string
}

/** 库条目：MySQL 裸字符串 / PG {name,size_bytes} 由调用方归一。 */
export interface DatabaseEntry {
  name: string
  size_bytes?: number
}

/** 表条目：MySQL 只有表名；PG 带 schema / 类型 / 容量 / 估算行数。 */
export interface TableEntry {
  name: string
  schema?: string
  type?: string
  size_bytes?: number
  row_estimate?: number
}

/** 单元格值（数据库动态列）。 */
export type Row = Record<string, unknown>

/** tableRows 结果（两域同形状，PG 多 schema 字段）。 */
export interface TableRowsResult {
  instance: string
  database: string
  schema?: string
  table: string
  columns: string[]
  rows: Row[]
  count: number
  page: number
  page_size: number
  row_count: number
  truncated: boolean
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
}

/** MySQL describeTable 的索引。 */
export interface MyIndex {
  name: string
  unique: boolean
  type: string
  method: string
  columns: Array<{ column: string; sub_part: number }> | string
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

/** PostgreSQL describeTable 的约束。 */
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

/** 归一后的列（行表单 / 筛选器使用）。 */
export interface ColumnMeta {
  name: string
  dataType: string
  nullable: boolean
  defaultValue: string
  extra: string
  comment: string
  auto: boolean
}

/** 归一后的索引。 */
export interface IndexMeta {
  name: string
  kind: string
  columns: string
  unique: boolean
  primary: boolean
}

/** 归一后的外键。 */
export interface ForeignKeyMeta {
  name: string
  columns: string
  target: string
  targetColumns: string
}

/** 结构 tab 的归一结果。 */
export interface TableStructure {
  columns: ColumnMeta[]
  indexes: IndexMeta[]
  foreignKeys: ForeignKeyMeta[]
  primaryKey: string[]
  meta: string
  createSql: string
}

/** 筛选条件（UI 层；提交时按域转换）。 */
export interface FilterRow {
  column: string
  op: string
  value: string
}

/** 排序项。 */
export interface OrderTerm {
  column: string
  direction: 'asc' | 'desc'
}

/** EXPLAIN 结果的归一形态：MySQL 表格 / PG 文本计划。 */
export interface PlanResult {
  columns: string[]
  rows: Row[]
  planText: string[]
  truncated: boolean
}
