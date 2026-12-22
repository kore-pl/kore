// SQL 控制台的响应式状态：多标签、查询历史、执行与结果导出。
// 每次执行都经 invokeDb('query')：只读白名单由插件裁决，前端不重写 SQL 解析，只原样展示错误。
import { createSignal } from 'solid-js'
import type { Accessor } from 'solid-js'
import { LONG_TIMEOUT_MS, invokeDb, tt } from './api'
import type { DbType, QueryHistoryItem, QueryResult, SqlTab } from './types'

/** 控制台依赖视图级状态：当前引擎、当前连接、当前库与提示出口。 */
export interface SqlConsoleDeps {
  dbType: Accessor<DbType>
  selected: Accessor<string>
  selectedDb: Accessor<string>
  notify: (tone: 'ok' | 'warn' | 'info', text: string) => void
  isAlive: () => boolean
}

/** SQL 控制台控制器。 */
export interface SqlConsoleController {
  tabs: Accessor<SqlTab[]>
  active: Accessor<number>
  activeTab: () => SqlTab
  busy: () => boolean
  history: Accessor<QueryHistoryItem[]>
  historyOpen: Accessor<boolean>
  setSql: (index: number, sql: string) => void
  switchTab: (index: number) => void
  toggleHistory: () => void
  replay: (index: number) => void
  run: () => void
  prefill: (sql: string) => void
  download: (format: 'csv' | 'json') => void
  clearResults: () => void
  reset: () => void
}

/** 标签数量（与旧版一致：三个标签）。 */
const TAB_COUNT = 3
/** 历史最多保留条数。 */
const HISTORY_MAX = 50

function newTab(index: number): SqlTab {
  // 标签文案在渲染层用 tt() 取（组件体会读 locale()，这里不能提前算成常量）。
  return { label: `查询 ${index + 1}`, sql: '', result: null, error: '', busy: false }
}

/** CSV 单元格转义（RFC 4180：含引号 / 逗号 / 换行时加引号）。 */
function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? 'NULL' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** 把结果序列化成 CSV / JSON 文本。 */
function serialize(result: QueryResult, format: 'csv' | 'json'): string {
  if (format === 'json') return JSON.stringify(result, null, 2)
  const columns = result.columns ?? []
  const rows = result.rows ?? []
  const lines = [columns.map(csvCell).join(',')]
  for (const row of rows) lines.push(columns.map((col) => csvCell(row ? row[col] : null)).join(','))
  // UTF-8 BOM：Excel 打开中文不乱码。
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** 创建控制台控制器；页面卸载时由视图调用 reset 之外的 isAlive 守卫。 */
export function createSqlConsole(deps: SqlConsoleDeps): SqlConsoleController {
  const [tabs, setTabs] = createSignal<SqlTab[]>(
    Array.from({ length: TAB_COUNT }, (_, i) => newTab(i)),
  )
  const [active, setActive] = createSignal(0)
  const [history, setHistory] = createSignal<QueryHistoryItem[]>([])
  const [historyOpen, setHistoryOpen] = createSignal(false)

  const activeTab = (): SqlTab => tabs()[active()] ?? tabs()[0]
  const busy = (): boolean => !!activeTab()?.busy

  function historyKey(type: DbType): string {
    return `kore.db.queryHistory.${type === 'postgres' ? 'postgres' : 'mysql'}`
  }

  function loadHistory(): void {
    try {
      const raw = JSON.parse(localStorage.getItem(historyKey(deps.dbType())) || '[]') as unknown
      const list = Array.isArray(raw) ? raw : []
      setHistory(
        list
          .filter(
            (item): item is QueryHistoryItem =>
              !!item &&
              typeof item === 'object' &&
              typeof (item as QueryHistoryItem).sql === 'string' &&
              typeof (item as QueryHistoryItem).at === 'string',
          )
          .slice(0, HISTORY_MAX),
      )
    } catch {
      setHistory([])
    }
  }

  function saveHistory(next: QueryHistoryItem[]): void {
    try {
      localStorage.setItem(historyKey(deps.dbType()), JSON.stringify(next.slice(0, HISTORY_MAX)))
    } catch {
      // 隐私模式：只在本次会话保留
    }
  }

  function record(sql: string, database: string, type: DbType): void {
    const next = [
      { sql, at: new Date().toISOString(), type: type === 'postgres' ? 'PostgreSQL' : 'MySQL', database },
      ...history(),
    ].slice(0, HISTORY_MAX)
    setHistory(next)
    saveHistory(next)
  }

  function patchTab(index: number, patch: Partial<SqlTab>): void {
    setTabs((list) => list.map((tab, i) => (i === index ? { ...tab, ...patch } : tab)))
  }

  function setSql(index: number, sql: string): void {
    patchTab(index, { sql })
  }

  function switchTab(index: number): void {
    if (index < 0 || index >= tabs().length || index === active()) return
    setActive(index)
    setHistoryOpen(false)
  }

  function toggleHistory(): void {
    setHistoryOpen((open) => !open)
  }

  function replay(index: number): void {
    const item = history()[index]
    if (!item) return
    patchTab(active(), { sql: item.sql })
    setHistoryOpen(false)
  }

  function prefill(sql: string): void {
    patchTab(active(), { sql })
  }

  function run(): void {
    const index = active()
    const tab = tabs()[index]
    if (!tab || tab.busy) return
    const instance = deps.selected()
    if (!instance) {
      deps.notify('warn', tt('sql.needConn', '请先选择一个可达的数据库连接。'))
      return
    }
    const sql = tab.sql.trim()
    if (!sql) {
      patchTab(index, { error: tt('sql.empty', '请输入 SQL 后再执行') })
      return
    }
    const type = deps.dbType()
    const database = deps.selectedDb()
    const params: Record<string, unknown> = { instance, sql }
    // PostgreSQL 无跨库限定名：选中库后查询在该库执行；未选库时插件回落维护库。
    if (type === 'postgres' && database) params.database = database
    patchTab(index, { busy: true, error: '', result: null })
    invokeDb<QueryResult>(type, 'query', params, LONG_TIMEOUT_MS).then(
      (data) => {
        if (!deps.isAlive()) return
        patchTab(index, { busy: false, result: data })
        record(sql, database, type)
      },
      (err: unknown) => {
        if (!deps.isAlive()) return
        patchTab(index, { busy: false, error: err instanceof Error ? err.message : String(err) })
      },
    )
  }

  function download(format: 'csv' | 'json'): void {
    const result = activeTab()?.result
    if (!result) {
      deps.notify('warn', tt('export.empty', '没有可导出的结果：请先执行一次查询。'))
      return
    }
    const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8'
    const blob = new Blob([serialize(result, format)], { type: mime })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `kore-query-${Date.now()}.${format}`
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    // 立即移除在部分浏览器会取消尚未开始的下载：延迟清理。
    setTimeout(() => {
      anchor.remove()
      URL.revokeObjectURL(url)
    }, 10_000)
  }

  /** 切换连接后清掉旧结果，但保留用户输入的 SQL 文本。 */
  function clearResults(): void {
    setTabs((list) => list.map((tab) => ({ ...tab, result: null, error: '', busy: false })))
    setActive(0)
    setHistoryOpen(false)
  }

  function reset(): void {
    setTabs(Array.from({ length: TAB_COUNT }, (_, i) => newTab(i)))
    setActive(0)
    setHistoryOpen(false)
    loadHistory()
  }

  loadHistory()

  return {
    tabs,
    active,
    activeTab,
    busy,
    history,
    historyOpen,
    setSql,
    switchTab,
    toggleHistory,
    replay,
    run,
    prefill,
    download,
    clearResults,
    reset,
  }
}
