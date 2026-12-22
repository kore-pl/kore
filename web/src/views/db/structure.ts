// 表结构归一：MySQL describeTable/indexes 与 PostgreSQL describeTable/indexes 形状不同，
// 在这里一处收口成 StructInfo（列 / 索引 / 外键 / 元信息），组件只读归一结果。
// 取不到的字段显式留空，不臆造（G-24：动态结构只在解析收口处出现）。
import type {
  MyIndex,
  MyIndexesResult,
  MyTableSchema,
  PgIndex,
  PgIndexesResult,
  PgTableSchema,
  StructColumn,
  StructForeignKey,
  StructIndex,
  StructInfo,
} from './types'

/** MySQL 索引列是 [{column,sub_part}]，PG 是字符串：都归一成逗号分隔文本。 */
function indexColumnText(columns: unknown): string {
  if (typeof columns === 'string') return columns
  if (Array.isArray(columns)) {
    return columns
      .map((item) => {
        if (item === null || item === undefined) return ''
        if (typeof item === 'string') return item
        if (typeof item === 'object') {
          const obj = item as { column?: string; name?: string }
          return obj.column || obj.name || ''
        }
        return String(item)
      })
      .filter(Boolean)
      .join(', ')
  }
  return ''
}

function myIndexRow(index: MyIndex): StructIndex {
  const primary = String(index.name).toUpperCase() === 'PRIMARY'
  return {
    name: index.name,
    kind: primary ? '主键' : index.unique ? '唯一' : '普通',
    columns: indexColumnText(index.columns),
    unique: !!index.unique,
    primary,
  }
}

function pgIndexRow(index: PgIndex): StructIndex {
  return {
    name: index.name,
    kind: index.primary ? '主键' : index.unique ? '唯一' : '普通',
    columns: indexColumnText(index.columns),
    unique: !!index.unique,
    primary: !!index.primary,
  }
}

/** MySQL describeTable（+ 可选 indexes 结果）→ 归一结构。 */
export function normalizeMySchema(data: MyTableSchema, indexes?: MyIndexesResult): StructInfo {
  const columns: StructColumn[] = (data.columns ?? []).map((col) => ({
    name: col.name,
    type: col.column_type || col.data_type,
    nullable: !!col.nullable,
    def: col.default_is_null || col.default_value === null ? 'NULL' : String(col.default_value ?? ''),
    extra: col.extra || '',
    comment: col.comment || '',
  }))
  const indexSource = indexes?.indexes?.length ? indexes.indexes : (data.indexes ?? [])
  const foreignKeys: StructForeignKey[] = (data.foreign_keys ?? []).map((fk) => ({
    name: fk.name,
    columns: fk.columns,
    target: fk.referenced_table,
    targetColumns: fk.referenced_columns,
  }))
  const meta = [data.engine, data.charset && data.collation ? `${data.charset} / ${data.collation}` : '']
    .filter(Boolean)
    .join(' · ')
  return { columns, indexes: indexSource.map(myIndexRow), foreignKeys, meta }
}

/** PostgreSQL describeTable（+ 可选 indexes 结果）→ 归一结构；约束里的 p/u/f 一并展开。 */
export function normalizePgSchema(data: PgTableSchema, indexes?: PgIndexesResult): StructInfo {
  const columns: StructColumn[] = (data.columns ?? []).map((col) => ({
    name: col.name,
    type: col.data_type || col.udt_name,
    nullable: !!col.nullable,
    def: col.default || '',
    extra: '',
    comment: '',
  }))
  const foreignKeys: StructForeignKey[] = []
  const fromConstraints: StructIndex[] = []
  for (const constraint of data.constraints ?? []) {
    if (constraint.type === 'f') {
      foreignKeys.push({
        name: constraint.name,
        columns: constraint.columns,
        target: [constraint.foreign_schema, constraint.foreign_table].filter(Boolean).join('.'),
        targetColumns: constraint.foreign_columns || '',
      })
    } else if (constraint.type === 'p' || constraint.type === 'u') {
      fromConstraints.push({
        name: constraint.name,
        kind: constraint.type === 'p' ? '主键' : '唯一',
        columns: constraint.columns,
        unique: true,
        primary: constraint.type === 'p',
      })
    }
  }
  const list = indexes?.indexes?.length ? indexes.indexes.map(pgIndexRow) : fromConstraints
  const meta = [data.schema, data.database].filter(Boolean).join(' · ')
  return { columns, indexes: list, foreignKeys, meta }
}
