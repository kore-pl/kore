// 数据库视图的 API 适配与纯函数：
// - invoke 封装（只走共享 client，不直接 fetch）
// - 插件可用性探测（GET /api/v1/plugins）
// - 后端错误 → 白话「怎么办」
// - 两域结果归一（库列表 / 表列表 / 慢查询行）与格式化
// 契约来源：kore-plugin-db-mysql/internal/mysqlop/*、kore-plugin-db-postgres/internal/pgop/*。
import { apiGet, apiPost, invoke, toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import type {
  DatabaseInfo,
  DatabasesResult,
  DbType,
  InstalledPlugin,
  PgTablesResult,
  SlowQueryItem,
  SlowRow,
  TableEntry,
} from './types'

/** 本视图 i18n 取词：key 统一 db. 前缀，缺 key 回退中文，绝不显示 key 名。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`db.${key}`, params, fallback)
}

/** 连接类型对应的插件 id。 */
export function pluginIdOf(type: DbType): string {
  return type === 'postgres' ? 'db-postgres' : 'db-mysql'
}

/** 连接类型的中文名。 */
export function engineLabel(type: DbType): string {
  return type === 'postgres' ? 'PostgreSQL' : 'MySQL'
}

/** 默认端口（与插件缺省一致）。 */
export function defaultPort(type: DbType): number {
  return type === 'postgres' ? 5432 : 3306
}

/**
 * 调数据库插件方法。method 不带插件前缀（invoke 会补成 <id>.<method>）。
 * timeoutMs 用于导出 / 备份下载 / 大查询这类合法耗时操作：走 apiPost 放宽超时。
 */
export function invokeDb<T>(
  type: DbType,
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs?: number,
): Promise<T> {
  const plugin = pluginIdOf(type)
  if (timeoutMs === undefined) return invoke<T>(plugin, method, params)
  const id = encodeURIComponent(plugin)
  return apiPost<T>(`/api/v1/invoke/${id}/${id}.${encodeURIComponent(method)}`, params, {
    timeoutMs,
  })
}

/** 大查询 / 备份下载 / 导入导出使用的放宽超时（后端最长 2 分钟，前端给 125s）。 */
export const LONG_TIMEOUT_MS = 125_000

/** 读已装插件清单（插件缺失 / 未启用时视图给「去商店安装」空态）。 */
export async function fetchPlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<{ plugins?: InstalledPlugin[] }>('/api/v1/plugins')
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 插件在本机的可用状态。 */
export type PluginAvailability = 'unknown' | 'ready' | 'disabled' | 'missing'

/** 按插件 id 判定可用性。 */
export function availabilityOf(plugins: InstalledPlugin[], id: string): PluginAvailability {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** 连接类型偏好：本机记住上次选择（读写失败静默用默认）。 */
const TYPE_PREF_KEY = 'kore.db.type'

/** 读连接类型偏好（缺省 mysql，与旧版一致）。 */
export function readTypePref(): DbType {
  try {
    return localStorage.getItem(TYPE_PREF_KEY) === 'postgres' ? 'postgres' : 'mysql'
  } catch {
    return 'mysql'
  }
}

/** 保存连接类型偏好（隐私模式失败忽略）。 */
export function saveTypePref(type: DbType): void {
  try {
    localStorage.setItem(TYPE_PREF_KEY, type)
  } catch {
    // 存不进去也要让本次切换生效，只是刷新后不保留
  }
}

/** 错误 → 可读文案（保留后端 code + message 原文，不改写成「未知错误」）。 */
export function errText(err: unknown): string {
  if (typeof err === 'string') return err
  const api = toApiError(err)
  return api.code && !api.message.startsWith(api.code) ? `${api.code}：${api.message}` : api.message
}

/** 去掉 E_XXX：前缀，页面上不出现协议码。 */
export function stripErrCode(text: string): string {
  return String(text || '').replace(/^E_[A-Z_]+[:：]\s*/, '')
}

/** 是否「插件没装 / 没启用」类错误（E_NOTFOUND + 未知方法）。 */
export function isMissingPluginError(err: unknown): boolean {
  const api = toApiError(err)
  return api.code === 'E_NOTFOUND' || /未知方法|未安装|未启用|未找到插件/.test(api.message)
}

/**
 * 把后端错误翻成「下一步做什么」。优先用后端给的 hint（内核 errorBody.hint），
 * 否则按错误码 / 原文关键词分域给可执行建议。
 */
export function dbHint(err: unknown, type: DbType): string {
  const api: ApiError = toApiError(err)
  if (api.hint) return api.hint
  const msg = `${api.code} ${api.message}`
  if (isMissingPluginError(err)) {
    return type === 'postgres'
      ? tt('hint.pgMissingPlugin', 'PostgreSQL 连接插件未安装或未启用：到「软件商店」安装 db-postgres 并启用后刷新本页。')
      : tt('hint.myMissingPlugin', 'MySQL 连接插件未安装或未启用：到「软件商店」安装 db-mysql 并启用后刷新本页。')
  }
  if (/E_UNAUTHORIZED|没有权限|权限|denied|Access denied/i.test(msg)) {
    return tt('hint.denied', '当前账号没有该操作的权限：写操作需要管理员能力，数据库账号本身也要有对应权限；请联系管理员或 DBA。')
  }
  if (/Access denied|1045|28000/i.test(msg)) {
    return tt(
      'hint.accessDenied',
      '用户名或密码不对：在右上角「连接设置」里重填密码；忘记密码可在服务器上用 ALTER USER 重置，或改用本机 socket 账号。',
    )
  }
  // 撇号写成 \x27：正则语义不变，同时不让静态扫描把正则里的单引号当成字符串起始。
  if (/2002|2003|refused|Can\x27t connect|连接.*失败|不可达|no such host|Name or service not known/i.test(msg)) {
    return tt(
      'hint.unreachable',
      '连不上数据库服务：确认数据库已启动、端口在监听、地址可达（容器部署请填宿主机映射端口），然后点「重新读取」。',
    )
  }
  if (/password env|密码环境变量/i.test(msg)) {
    return tt('hint.passwordEnv', '密码环境变量未设置：直接在「连接设置」里填写密码，或启动内核前导出该环境变量。')
  }
  if (/E_INVALID/.test(msg)) {
    return tt('hint.invalid', '参数不合法：按提示修正库名 / 表名 / 权限等输入后重试。')
  }
  if (/E_UPSTREAM|超时|timeout|timed out/i.test(msg)) {
    return tt('hint.upstream', '数据库执行失败或超时：检查连接与账号权限；写语句失败前可能已部分生效，先核对数据再重放。')
  }
  return tt('hint.generic', '先看下方原始信息；连接类可重试，权限 / 语法类请交给 DBA。')
}

/** 是否连接失败类错误（用于把实例卡标红）。 */
export function isConnError(err: unknown): boolean {
  return /refused|Can\x27t connect|不可达|no such host|Access denied|1045|2003|2002|连接.*失败/i.test(
    toApiError(err).message,
  )
}

/** 整数千分位。 */
export function fmtInt(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—'
}

/** 字节数 → 人话单位。 */
export function fmtBytes(bytes: unknown): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return tt('unit.unsupported', '不支持')
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${(bytes / 1073741824).toFixed(2)} GB`
}

/** 比例（0–1）→ 百分比。 */
export function fmtPct(ratio: unknown): string {
  return typeof ratio === 'number' && Number.isFinite(ratio) && ratio >= 0
    ? `${(ratio * 100).toFixed(1)}%`
    : '—'
}

/** 秒 → 运行时长。 */
export function fmtUptime(sec: unknown): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '—'
  const days = Math.floor(sec / 86400)
  const hours = Math.floor((sec % 86400) / 3600)
  const minutes = Math.floor((sec % 3600) / 60)
  if (days) return `${days} 天 ${hours} 小时`
  return hours ? `${hours} 小时 ${minutes} 分` : `${minutes} 分`
}

/** 毫秒 → 带单位文本。 */
export function fmtMs(ms: unknown): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(1)} ms`
}

/** 版本串去掉发行版后缀（8.0.36-0ubuntu → 8.0.36）。 */
export function shortVersion(version: unknown): string {
  return String(version || '').split(/[-~+]/)[0]
}

/** 单元格值 → 文本（NULL 显式显示，对象转 JSON，其余 String）。 */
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

/** 标识符白名单：拼 SQL 前一律校验（后端白名单之外的前端纵深防御）。 */
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_$]*$/

/** 是否安全标识符（字母 / 下划线开头，≤128 位）。 */
export function isSafeIdent(name: unknown): name is string {
  return typeof name === 'string' && name.length > 0 && name.length <= 128 && IDENT_RE.test(name)
}

/** 反引号（MySQL）/ 双引号（PG）包裹标识符；非法返回空串由调用方拒绝。 */
export function quoteIdent(name: string, pg: boolean): string {
  if (!isSafeIdent(name)) return ''
  return pg ? `"${name}"` : `\`${name}\``
}

/** 库列表归一：MySQL 字符串数组 / PG 对象数组 → {name,size_bytes}。 */
export function normalizeDatabases(engine: DbType, data: DatabasesResult | undefined): DatabaseInfo[] {
  return (data?.databases ?? [])
    .map((item) => (typeof item === 'string' ? { name: item } : item))
    .filter((item) => !!item.name)
    .map((item) =>
      engine === 'postgres' && typeof item.size_bytes === 'number'
        ? { name: item.name, size_bytes: item.size_bytes }
        : { name: item.name },
    )
}

/** 表列表归一：MySQL [string] / PG [{schema,name,type,size_bytes,row_estimate}]。 */
export function normalizeTables(engine: DbType, data: MyTablesData | PgTablesResult | undefined): TableEntry[] {
  if (!data) return []
  if (engine === 'postgres') {
    const pg = data as PgTablesResult
    return (pg.tables ?? []).map((item) => ({
      name: item.name,
      schema: item.schema,
      type: item.type,
      sizeBytes: item.size_bytes,
      rowEstimate: item.row_estimate,
    }))
  }
  const my = data as MyTablesData
  return (my.tables ?? []).map((name) => ({ name }))
}

/** MySQL tables 结果的最小形状（与 MyTablesResult 同）。 */
interface MyTablesData {
  tables?: string[]
}

/** 慢查询单条 → 统一行；两域字段不同，在此一处归一（不臆造缺失字段，取不到为 null）。 */
export function normalizeSlowRow(engine: DbType, item: SlowQueryItem, instance: string): SlowRow {
  const num = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null
  if (engine === 'postgres') {
    return {
      instance,
      engine,
      schema: String(item.schema || ''),
      sql: String(item.query || item.digest || ''),
      digest: String(item.digest || ''),
      executions: num(item.executions) ?? 0,
      totalMs: num(item.total_time),
      avgMs: num(item.mean),
      maxMs: num(item.max),
      rowsExamined: num(item.rows),
      rowsReturned: null,
      firstSeen: '',
      lastSeen: '',
    }
  }
  return {
    instance,
    engine,
    schema: String(item.schema || ''),
    sql: String(item.sql_text || item.digest || ''),
    digest: String(item.digest || ''),
    executions: num(item.executions) ?? 0,
    totalMs: num(item.total_ms),
    avgMs: num(item.avg_ms),
    maxMs: num(item.max_ms),
    rowsExamined: num(item.rows_examined_avg),
    rowsReturned: num(item.rows_sent_avg),
    firstSeen: String(item.first_seen || ''),
    lastSeen: String(item.last_seen || ''),
  }
}
