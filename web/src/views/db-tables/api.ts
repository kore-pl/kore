// 表数据视图的 API 适配与纯函数：invoke 封装、插件可用性、错误「怎么办」、
// 两域结构归一（列 / 索引 / 主键 / 外键）与单元格格式化。
// 契约来源：kore-plugin-db-mysql/internal/mysqlop/tableschema.go、
//           kore-plugin-db-postgres/internal/pgop/table_types.go。
import { apiGet, invoke, toApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import type {
  ColumnMeta,
  DbType,
  ForeignKeyMeta,
  IndexMeta,
  InstanceStatus,
  MyTableSchema,
  PgTableSchema,
  TableStructure,
} from './types'

/** 本视图 i18n 取词：key 前缀 dbTables.，缺 key 回退中文。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`dbTables.${key}`, params, fallback)
}

/** 插件 id。 */
export function pluginIdOf(type: DbType): string {
  return type === 'postgres' ? 'db-postgres' : 'db-mysql'
}

/** 默认端口。 */
export function defaultPort(type: DbType): number {
  return type === 'postgres' ? 5432 : 3306
}

/** 调数据库插件方法（method 不带插件前缀）。 */
export function invokeDb<T>(type: DbType, method: string, params: Record<string, unknown> = {}): Promise<T> {
  return invoke<T>(pluginIdOf(type), method, params)
}

/** 插件清单（判断是否安装 / 启用）。 */
export async function fetchPluginIds(): Promise<Array<{ id: string; enabled: boolean }>> {
  const data = await apiGet<{ plugins?: Array<{ id: string; enabled: boolean }> }>('/api/v1/plugins')
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 插件可用性。 */
export type PluginAvailability = 'unknown' | 'ready' | 'disabled' | 'missing'

/** 按插件 id 判定可用性。 */
export function availabilityOf(plugins: Array<{ id: string; enabled: boolean }>, id: string): PluginAvailability {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** 连接类型偏好（与数据库页共用同一个 localStorage 键）。 */
export function readTypePref(): DbType {
  try {
    return localStorage.getItem('kore.db.type') === 'postgres' ? 'postgres' : 'mysql'
  } catch {
    return 'mysql'
  }
}

/** 保存连接类型偏好。 */
export function saveTypePref(type: DbType): void {
  try {
    localStorage.setItem('kore.db.type', type)
  } catch {
    // 隐私模式：忽略
  }
}

/** 错误 → 文本（保留 code + message 原文）。 */
export function errText(err: unknown): string {
  if (typeof err === 'string') return err
  const api = toApiError(err)
  return api.code && !api.message.startsWith(api.code) ? `${api.code}：${api.message}` : api.message
}

/** 错误 → 白话「怎么办」。 */
export function errHint(err: unknown, type: DbType): string {
  const api = toApiError(err)
  if (api.hint) return api.hint
  const msg = `${api.code} ${api.message}`
  if (api.code === 'E_UNSUPPORTED') {
    return tt(
      'hint.unsupported',
      '请确认数据库服务端已安装可用的命令行客户端（mysql / psql），或在插件设置里指定客户端路径。',
    )
  }
  if (api.code === 'E_UNAUTHORIZED' || /权限|denied|Access denied/i.test(msg)) {
    return tt('hint.unauthorized', '写操作需要管理员能力：请确认当前账号已授予 system:admin，且数据库账号有对应权限。')
  }
  if (api.code === 'E_NOTFOUND' || /未知方法|未安装|未启用/i.test(msg)) {
    return type === 'postgres'
      ? tt('hint.missingPluginPg', 'PostgreSQL 连接插件未安装或未启用：到「软件商店」安装并启用 db-postgres 后刷新本页。')
      : tt('hint.missingPluginMy', 'MySQL 连接插件未安装或未启用：到「软件商店」安装并启用 db-mysql 后刷新本页。')
  }
  if (/refused|Can't connect|不可达|no such host|连接.*失败|2002|2003/i.test(msg)) {
    return tt('hint.unreachable', '连不上数据库服务：确认数据库已启动、端口在监听、地址可达，然后重试。')
  }
  if (api.code === 'E_INVALID') return tt('hint.invalid', '请按提示修正输入后重试。')
  return tt('hint.generic', '先看下方原始信息；连接类可重试，权限 / 语法类请交给 DBA。')
}

/** 是否「没装 / 没启用插件」。 */
export function isMissingPlugin(err: unknown): boolean {
  const api = toApiError(err)
  return api.code === 'E_NOTFOUND' || /未安装|未启用|未知方法/.test(api.message)
}

/** 单元格 → 文本（NULL 显式，对象转 JSON）。 */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/** 字节 → 人话单位。 */
export function fmtBytes(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return ''
  if (value < 1024) return `${value} B`
  if (value < 1048576) return `${(value / 1024).toFixed(1)} KiB`
  if (value < 1073741824) return `${(value / 1048576).toFixed(1)} MiB`
  return `${(value / 1073741824).toFixed(2)} GiB`
}

/** 整数千分位。 */
export function fmtInt(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—'
}

/** 索引列归一：MySQL [{column,sub_part}] / PG 字符串。 */
function indexColumns(columns: unknown): string {
  if (typeof columns === 'string') return columns
  if (!Array.isArray(columns)) return ''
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

/** 是否由数据库自动生成（自增 / serial）：新增行不提交，编辑行只读。 */
function isAutoColumn(dataType: string, extra: string): boolean {
  if (/auto_increment/i.test(extra)) return true
  return /^(serial|bigserial|smallserial)$/i.test(dataType)
}

/** describeTable 结果 → 归一列（两域统一成 ColumnMeta）。 */
export function normalizeColumns(type: DbType, schema: MyTableSchema | PgTableSchema | null): ColumnMeta[] {
  if (!schema) return []
  if (type === 'postgres') {
    const pg = schema as PgTableSchema
    return (pg.columns ?? []).map((col) => ({
      name: col.name,
      dataType: col.data_type || col.udt_name,
      nullable: !!col.nullable,
      defaultValue: col.default || '',
      extra: '',
      comment: '',
      auto: isAutoColumn(col.data_type || col.udt_name, ''),
    }))
  }
  const my = schema as MyTableSchema
  return (my.columns ?? []).map((col) => ({
    name: col.name,
    dataType: col.data_type,
    nullable: !!col.nullable,
    defaultValue: col.default_value,
    extra: col.extra,
    comment: col.comment,
    auto: isAutoColumn(col.data_type, col.extra),
  }))
}

/** 主键列：MySQL 直接给；PG 从 constraints 的 type=p 解析。 */
export function primaryKeyOf(type: DbType, schema: MyTableSchema | PgTableSchema | null): string[] {
  if (!schema) return []
  if (type === 'postgres') {
    const pg = schema as PgTableSchema
    for (const constraint of pg.constraints ?? []) {
      if (constraint.type === 'p' && constraint.columns) {
        return constraint.columns.split(',').map((item) => item.trim()).filter(Boolean)
      }
    }
    return []
  }
  return (schema as MyTableSchema).primary_key ?? []
}

/** MySQL 索引 → 归一索引。 */
function myIndex(index: { name: string; unique: boolean; columns: unknown; type?: string }): IndexMeta {
  const primary = String(index.name).toUpperCase() === 'PRIMARY'
  return {
    name: index.name,
    kind: primary ? tt('index.primary', '主键') : index.unique ? tt('index.unique', '唯一') : tt('index.normal', '普通'),
    columns: indexColumns(index.columns),
    unique: !!index.unique,
    primary,
  }
}

/** PG 索引 → 归一索引。 */
function pgIndex(index: { name: string; unique: boolean; primary: boolean; columns: unknown }): IndexMeta {
  return {
    name: index.name,
    kind: index.primary ? tt('index.primary', '主键') : index.unique ? tt('index.unique', '唯一') : tt('index.normal', '普通'),
    columns: indexColumns(index.columns),
    unique: !!index.unique,
    primary: !!index.primary,
  }
}

/** describeTable（+ indexes 结果）→ 结构 tab 的归一数据。 */
export function normalizeStructure(
  type: DbType,
  schema: MyTableSchema | PgTableSchema | null,
  indexData?: { indexes?: unknown[] },
): TableStructure {
  if (!schema) {
    return { columns: [], indexes: [], foreignKeys: [], primaryKey: [], meta: '', createSql: '' }
  }
  const columns = normalizeColumns(type, schema)
  const primaryKey = primaryKeyOf(type, schema)
  const foreignKeys: ForeignKeyMeta[] = []
  let indexes: IndexMeta[] = []
  let meta = ''
  let createSql = ''

  if (type === 'postgres') {
    const pg = schema as PgTableSchema
    for (const constraint of pg.constraints ?? []) {
      if (constraint.type === 'f') {
        foreignKeys.push({
          name: constraint.name,
          columns: constraint.columns,
          target: [constraint.foreign_schema, constraint.foreign_table].filter(Boolean).join('.'),
          targetColumns: constraint.foreign_columns || '',
        })
      }
    }
    const fromConstraints: IndexMeta[] = (pg.constraints ?? [])
      .filter((constraint) => constraint.type === 'p' || constraint.type === 'u')
      .map((constraint) => ({
        name: constraint.name,
        kind: constraint.type === 'p' ? tt('index.primary', '主键') : tt('index.unique', '唯一'),
        columns: constraint.columns,
        unique: true,
        primary: constraint.type === 'p',
      }))
    indexes = (indexData?.indexes ?? []).length
      ? (indexData?.indexes as Array<{ name: string; unique: boolean; primary: boolean; columns: unknown }>).map(pgIndex)
      : fromConstraints
    meta = [pg.schema, pg.database].filter(Boolean).join(' · ')
  } else {
    const my = schema as MyTableSchema
    for (const fk of my.foreign_keys ?? []) {
      foreignKeys.push({
        name: fk.name,
        columns: fk.columns,
        target: fk.referenced_table,
        targetColumns: fk.referenced_columns,
      })
    }
    const rows = (indexData?.indexes ?? []).length
      ? (indexData?.indexes as Array<{ name: string; unique: boolean; columns: unknown }>)
      : (my.indexes ?? [])
    indexes = rows.map(myIndex)
    meta = [my.engine, my.charset && my.collation ? `${my.charset} / ${my.collation}` : ''].filter(Boolean).join(' · ')
    createSql = my.create_sql || ''
  }

  return { columns, indexes, foreignKeys, primaryKey, meta, createSql }
}

/** 数据列类型 → 表单控件类型。 */
export function controlKind(dataType: string): 'number' | 'date' | 'bool' | 'textarea' | 'text' {
  const dt = String(dataType || '').toLowerCase()
  if (/^(bool|boolean|tinyint\(1\))/.test(dt)) return 'bool'
  if (/^(int|integer|bigint|smallint|mediumint|tinyint|numeric|decimal|real|double|float|serial|bigserial|smallserial|money)/.test(dt)) return 'number'
  if (/^(date|datetime|timestamp|time)/.test(dt)) return 'date'
  if (/(text|blob|json|jsonb|xml|enum|set)/.test(dt)) return 'textarea'
  return 'text'
}

/** 文本值 → MySQL 行值 {kind,value}。 */
export function kindedValue(text: string, dataType: string): { kind: string; value: string } {
  const kind = controlKind(dataType)
  if (kind === 'number') return { kind: 'number', value: String(text).trim() }
  if (kind === 'bool') {
    const raw = String(text).trim().toLowerCase()
    return { kind: 'bool', value: raw === 'true' || raw === '1' ? 'true' : 'false' }
  }
  return { kind: 'string', value: String(text) }
}

/** 连接列表结果的最小形状。 */
export interface InstancesData {
  instances?: InstanceStatus[]
  hint?: string
}
