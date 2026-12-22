// 慢查询视图的数据层：两域 instances / slowlog / query 调用，慢查询行归一、
// 时间范围过滤、启发式优化建议与 CSV 导出。全部只读，不改数据库服务端状态。
import { invoke } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import type {
  Engine,
  InstanceStatus,
  RangeOption,
  SlowInstance,
  SlowQueryItem,
  SlowRow,
  SortOption,
} from './types'

/** 本视图 i18n 取词：key 前缀 slowquery.，缺 key 回退中文。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`slowquery.${key}`, params, fallback)
}

/** 插件 id。 */
export function pluginOf(engine: Engine): string {
  return engine === 'pg' ? 'db-postgres' : 'db-mysql'
}

/** 引擎展示名。 */
export function engineLabel(engine: Engine): string {
  return engine === 'pg' ? 'PostgreSQL' : 'MySQL'
}

/** 调数据库插件方法。 */
export function invokeDb<T>(engine: Engine, method: string, params: Record<string, unknown> = {}): Promise<T> {
  return invoke<T>(pluginOf(engine), method, params)
}

/** 连接列表读取结果：成功列表 + 每域失败说明（单域失败不拖垮另一域）。 */
export interface InstancesLoad {
  instances: SlowInstance[]
  notes: string[]
}

/** 并发读取 MySQL / PostgreSQL 的连接列表；任一域失败只记说明。 */
export async function loadInstances(): Promise<InstancesLoad> {
  const engines: Engine[] = ['mysql', 'pg']
  const results = await Promise.all(
    engines.map(async (engine) => {
      try {
        const data = await invokeDb<{ instances?: InstanceStatus[] }>(engine, 'instances', {})
        return { engine, list: data.instances ?? [], error: '' }
      } catch (err) {
        return { engine, list: [], error: err instanceof Error ? err.message : String(err) }
      }
    }),
  )
  const instances: SlowInstance[] = []
  const notes: string[] = []
  for (const result of results) {
    for (const item of result.list) {
      instances.push({
        engine: result.engine,
        name: String(item.name || ''),
        reachable: !!item.reachable,
        error: String(item.error || ''),
      })
    }
    if (result.error) {
      notes.push(
        tt('instances.failed', '{engine} 连接列表读取失败：{reason}', {
          engine: engineLabel(result.engine),
          reason: stripErr(result.error),
        }),
      )
    }
  }
  return { instances: instances.filter((item) => item.name), notes }
}

/** 去掉 E_XXX：前缀。 */
export function stripErr(text: unknown): string {
  return String(text || '').replace(/^E_[A-Z_]+[:：]\s*/, '')
}

/** 数字或 null（不把非数字当 0）。 */
export function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 慢查询原始条目 → 统一行：两域字段不同，在此一处归一，缺失记 null。 */
export function normalizeRow(engine: Engine, item: SlowQueryItem, instance: string): SlowRow {
  if (engine === 'pg') {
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

/** 时间范围：slowlog 无时间参数；只有 MySQL 的 last_seen 可判定（PG 视图无时间列）。 */
export function withinRange(row: SlowRow, range: RangeOption): boolean {
  if (!range.ms || row.engine !== 'mysql' || !row.lastSeen) return true
  const at = Date.parse(row.lastSeen.replace(' ', 'T'))
  if (!Number.isFinite(at)) return true // 解析不了就保留，不误删数据
  return at >= Date.now() - range.ms
}

/** 启发式优化建议：只给检查方向，不臆造具体索引名。 */
export function advice(row: SlowRow): string {
  const tips: string[] = []
  const scan = row.rowsExamined
  const returned = row.rowsReturned
  const executions = row.executions ?? 0
  const avg = row.avgMs
  const max = row.maxMs
  if (scan !== null && returned !== null && scan > 1000 && scan > returned * 10) {
    tips.push(tt('advice.scanVsReturn', '扫描行数远大于返回行数，检查 WHERE / JOIN 条件是否命中合适索引'))
  } else if (scan !== null && scan > 10000) {
    tips.push(tt('advice.scanHigh', '单次扫描行数偏高，检查是否存在全表扫描、能否缩小查询范围'))
  }
  if (executions > 100 && avg !== null && avg > 100) {
    tips.push(tt('advice.frequentSlow', '执行频繁且单次偏慢，优先优化这条 SQL 的访问路径'))
  }
  if (max !== null && avg !== null && avg > 0 && max > avg * 10 && max > 500) {
    tips.push(tt('advice.tailLatency', '存在明显慢的长尾执行，检查数据倾斜或偶发锁等待'))
  }
  if (tips.length === 0) tips.push(tt('advice.none', '暂无明显信号，可点「执行计划」查看访问路径'))
  return tips.join('；')
}

/** 毫秒 → 带单位文本。 */
export function fmtMs(ms: number | null): string {
  if (ms === null) return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(1)} ms`
}

/** 次数 → 文本。 */
export function fmtCount(value: number | null): string {
  return value === null ? '—' : `${Math.round(value).toLocaleString('zh-CN')} 次`
}

/** 行数 → 文本。 */
export function fmtRows(value: number | null): string {
  return value === null ? '—' : `${Math.round(value).toLocaleString('zh-CN')} 行`
}

/** 时间范围档位（label 是中文兜底，渲染时用 tt('range.<key>') 取当前语言）。 */
export const RANGES: RangeOption[] = [
  { key: '1h', label: '最近 1 小时', ms: 3_600_000 },
  { key: '24h', label: '最近 24 小时', ms: 86_400_000 },
  { key: '7d', label: '最近 7 天', ms: 7 * 86_400_000 },
  { key: 'all', label: '全部', ms: 0 },
]

/** TopN 档位。 */
export const TOPS = [10, 20, 50]

/** 耗时阈值档位（后端 min_ms 上限 1 小时）。 */
export const MIN_MS = [100, 500, 1000, 5000]

/** 排序列（label 是中文兜底，渲染时用 tt('sort.<key>')）。 */
export const SORTS: SortOption[] = [
  { key: 'totalMs', label: '总耗时' },
  { key: 'executions', label: '执行次数' },
  { key: 'rowsExamined', label: '扫描行数' },
]

/** CSV 单元格转义。 */
export function csvCell(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** 生成带 UTF-8 BOM 的 CSV 文本；表头在调用时取当前语言。 */
export function buildCsv(rows: SlowRow[]): string {
  const columns: Array<[string, (row: SlowRow) => unknown]> = [
    [tt('csv.instance', '数据库'), (row) => row.instance],
    [tt('csv.engine', '引擎'), (row) => engineLabel(row.engine)],
    [tt('csv.schema', '库'), (row) => row.schema],
    [tt('csv.sql', 'SQL 摘要'), (row) => row.sql],
    [tt('csv.executions', '执行次数'), (row) => row.executions],
    [tt('csv.total', '总耗时(ms)'), (row) => row.totalMs ?? ''],
    [tt('csv.avg', '平均耗时(ms)'), (row) => row.avgMs ?? ''],
    [tt('csv.max', '最大耗时(ms)'), (row) => row.maxMs ?? ''],
    [tt('csv.rowsExamined', '扫描行数'), (row) => row.rowsExamined ?? ''],
    [tt('csv.rowsReturned', '返回行数'), (row) => row.rowsReturned ?? ''],
    [tt('csv.advice', '优化建议'), (row) => advice(row)],
  ]
  const lines = [columns.map(([title]) => csvCell(title)).join(',')]
  for (const row of rows) lines.push(columns.map(([, read]) => csvCell(read(row))).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** 导出文件名（带时间戳）。 */
export function exportFilename(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `slow-query-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.csv`
}

/** 触发浏览器下载（事件处理函数内调用）。 */
export function downloadCsv(rows: SlowRow[]): string {
  const name = exportFilename()
  const blob = new Blob([buildCsv(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return name
}

/** 单域 slowlog 读取失败 → 白话原因。 */
export function failureReason(message: string): string {
  if (/performance_schema/i.test(message)) return tt('fail.noPerfSchema', '未开启 performance_schema 或无读取权限')
  if (/pg_stat_statements|shared_preload/i.test(message)) return tt('fail.noPgStat', 'pg_stat_statements 扩展未就绪')
  if (/refused|连接|timeout|超时|Can't connect/i.test(message)) return tt('fail.conn', '连接不可用，请检查地址与账号')
  return stripErr(message)
}
