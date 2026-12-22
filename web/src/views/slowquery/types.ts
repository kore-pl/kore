// 慢查询分析视图的契约类型：字段名对照两个插件仓的 slowlog 结果。
// - kore-plugin-db-mysql/internal/mysqlop/slowlog.go（SlowLogResult / SlowQueryItem）
// - kore-plugin-db-postgres/internal/pgop/slowlog.go（SlowLogResult / SlowQueryItem）

/** 数据库引擎。 */
export type Engine = 'mysql' | 'pg'

/** 连接条目（两域 instances 同形状）。 */
export interface InstanceStatus {
  name: string
  host: string
  port: number
  reachable: boolean
  version: string
  error: string
}

/** 带引擎的连接条目。 */
export interface SlowInstance {
  engine: Engine
  name: string
  reachable: boolean
  error: string
}

/** 慢查询单条原始字段（两域并集，读取处归一）。 */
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
  total_time?: number
  mean?: number
  max?: number
  rows?: number
}

/** slowlog 结果。 */
export interface SlowLogResult {
  instance?: string
  source?: string
  available?: boolean
  count?: number
  queries?: SlowQueryItem[]
  warnings?: string[]
  hint?: string
}

/** 归一后的慢查询行（表格 / 排序 / 导出共用）。 */
export interface SlowRow {
  instance: string
  engine: Engine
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

/** 执行计划结果（query 方法的结构化结果）。 */
export interface PlanResult {
  columns: string[]
  rows: Array<Record<string, unknown>>
  row_count: number
  truncated: boolean
}

/** 一个连接读取失败的原因。 */
export interface FailedSource {
  name: string
  reason: string
}

/** 时间范围档位。 */
export interface RangeOption {
  key: string
  label: string
  ms: number
}

/** 排序列。 */
export interface SortOption {
  key: 'totalMs' | 'executions' | 'rowsExamined'
  label: string
}
