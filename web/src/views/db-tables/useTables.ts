// 表数据视图控制器：连接 / 库 / 表选择，行数据分页与筛选排序，结构、索引与执行计划。
// 状态用 createStore；异步回写一律带「已卸载 / 已切换目标」守卫；不建定时器、不轮询。
// Solid 2.0：createStore 由 'solid-js' 主入口导出，'solid-js/store' 子路径已不存在。
import { createMemo, createStore, flush } from 'solid-js'
import {
  availabilityOf,
  errHint,
  errText,
  fetchPluginIds,
  invokeDb,
  kindedValue,
  normalizeStructure,
  pluginIdOf,
  primaryKeyOf,
  readTypePref,
  saveTypePref,
  tt,
} from './api'
import type { InstancesData, PluginAvailability } from './api'
import type {
  ColumnMeta,
  DatabaseEntry,
  DbType,
  FilterRow,
  InstanceStatus,
  MyTableSchema,
  OrderTerm,
  PlanResult,
  PgTableSchema,
  Row,
  TableEntry,
  TableRowsResult,
  TableStructure,
} from './types'

/** 每页条数档位。 */
export const PAGE_SIZES = [20, 50, 100]

/** 提示条。 */
export interface TablesNotice {
  tone: 'ok' | 'warn' | 'info'
  text: string
}

interface TablesState {
  type: DbType
  availability: PluginAvailability
  instances: InstanceStatus[]
  instHint: string
  selected: string
  connError: string
  dbs: DatabaseEntry[]
  selectedDb: string
  dbError: string
  tables: TableEntry[]
  tablesBusy: boolean
  tablesError: string
  active: { name: string; schema: string } | null
  rows: Row[]
  columns: string[]
  count: number
  page: number
  pageSize: number
  truncated: boolean
  rowsBusy: boolean
  rowsError: string
  filters: FilterRow[]
  order: OrderTerm[]
  schema: MyTableSchema | PgTableSchema | null
  indexesRaw: unknown[]
  schemaError: string
  plan: PlanResult | null
  planBusy: boolean
  planError: string
  notice: TablesNotice | null
  disposed: boolean
}

export interface TablesController {
  dbType: () => DbType
  availability: () => PluginAvailability
  instances: () => InstanceStatus[]
  instHint: () => string
  selected: () => string
  connError: () => string
  dbs: () => DatabaseEntry[]
  selectedDb: () => string
  dbError: () => string
  tables: () => TableEntry[]
  tablesBusy: () => boolean
  tablesError: () => string
  active: () => { name: string; schema: string } | null
  rows: () => Row[]
  columns: () => string[]
  columnsMeta: () => ColumnMeta[]
  count: () => number
  page: () => number
  pageSize: () => number
  truncated: () => boolean
  rowsBusy: () => boolean
  rowsError: () => string
  filters: () => FilterRow[]
  order: () => OrderTerm[]
  structure: () => TableStructure | null
  schemaError: () => string
  plan: () => PlanResult | null
  planBusy: () => boolean
  planError: () => string
  notice: () => TablesNotice | null
  primaryKey: () => string[]
  loadPlugins: () => Promise<void>
  loadInstances: () => void
  switchType: (type: DbType) => void
  selectInstance: (name: string) => void
  selectDb: (name: string) => void
  loadTables: () => void
  openTable: (table: TableEntry) => void
  backToTables: () => void
  loadRows: () => void
  reloadSchema: () => void
  setPage: (page: number) => void
  setPageSize: (size: number) => void
  addFilter: () => void
  updateFilter: (index: number, patch: Partial<FilterRow>) => void
  removeFilter: (index: number) => void
  applyFilters: () => void
  clearFilters: () => void
  toggleOrder: (column: string) => void
  insertRow: (values: Array<{ column: string; text: string; isNull: boolean }>) => Promise<boolean>
  updateRow: (row: Row, values: Array<{ column: string; text: string; isNull: boolean }>) => Promise<boolean>
  deleteRow: (row: Row) => Promise<boolean>
  createIndex: (name: string, columns: string[], unique: boolean) => Promise<boolean>
  dropIndex: (name: string) => Promise<boolean>
  explain: (sql: string, analyze: boolean) => void
  notify: (tone: TablesNotice['tone'], text: string) => void
  dismissNotice: () => void
  dispose: () => void
}

/** 库列表归一（MySQL 字符串 / PG 对象）。 */
function normalizeDbs(data: { databases?: Array<string | { name: string; size_bytes?: number }> }): DatabaseEntry[] {
  return (data.databases ?? [])
    .map((item) => (typeof item === 'string' ? { name: item } : item))
    .filter((item) => !!item.name)
}

/** 表列表归一（MySQL 字符串 / PG 对象）。 */
function normalizeTables(
  type: DbType,
  data: { tables?: Array<string | { schema?: string; name: string; type?: string; size_bytes?: number; row_estimate?: number }> },
): TableEntry[] {
  return (data.tables ?? []).map((item) =>
    typeof item === 'string'
      ? { name: item }
      : {
          name: item.name,
          schema: type === 'postgres' ? item.schema : undefined,
          type: item.type,
          size_bytes: item.size_bytes,
          row_estimate: item.row_estimate,
        },
  )
}

export function createTablesController(): TablesController {
  const [S, setS] = createStore<TablesState>({
    type: readTypePref(),
    availability: 'unknown',
    instances: [],
    instHint: '',
    selected: '',
    connError: '',
    dbs: [],
    selectedDb: '',
    dbError: '',
    tables: [],
    tablesBusy: false,
    tablesError: '',
    active: null,
    rows: [],
    columns: [],
    count: 0,
    page: 1,
    pageSize: 20,
    truncated: false,
    rowsBusy: false,
    rowsError: '',
    filters: [],
    order: [],
    schema: null,
    indexesRaw: [],
    schemaError: '',
    plan: null,
    planBusy: false,
    planError: '',
    notice: null,
    disposed: false,
  })

  const alive = (): boolean => !S.disposed
  const isPg = (): boolean => S.type === 'postgres'

  function notify(tone: TablesNotice['tone'], text: string): void {
    if (!alive()) return
    setS((s) => {
      s.notice = { tone, text }
    })
  }

  const columnsMeta = createMemo<ColumnMeta[]>(() => {
    if (!S.schema) return []
    return normalizeStructure(S.type, S.schema, { indexes: S.indexesRaw }).columns
  })

  const structure = createMemo<TableStructure | null>(() => {
    if (!S.schema) return null
    return normalizeStructure(S.type, S.schema, { indexes: S.indexesRaw })
  })

  const primaryKey = createMemo<string[]>(() => {
    if (!S.schema) return []
    return primaryKeyOf(S.type, S.schema)
  })

  async function loadPlugins(): Promise<void> {
    try {
      const plugins = await fetchPluginIds()
      if (!alive()) return
      setS((s) => {
        s.availability = availabilityOf(plugins, pluginIdOf(s.type))
      })
    } catch {
      if (!alive()) return
      setS((s) => {
        s.availability = 'unknown'
      })
    }
  }

  function loadInstances(): void {
    if (!alive() || S.availability === 'missing' || S.availability === 'disabled') return
    const type = S.type
    setS((s) => {
      s.connError = ''
    })
    invokeDb<InstancesData>(type, 'instances', {}).then(
      (data) => {
        if (!alive() || S.type !== type) return
        const list = data.instances ?? []
        setS((s) => {
          s.instances = list
          s.instHint = data.hint || ''
        })
        if (list.length) {
          const first = list.find((item) => item.reachable) ?? list[0]
          if (!S.selected || !list.some((item) => item.name === S.selected)) selectInstance(first.name)
          else loadDbs()
        }
      },
      (err: unknown) => {
        if (!alive() || S.type !== type) return
        setS((s) => {
          s.connError = errText(err)
        })
      },
    )
  }

  function resetTarget(): void {
    setS((s) => {
      s.dbs = []
      s.selectedDb = ''
      s.tables = []
      s.active = null
      s.rows = []
      s.columns = []
      s.schema = null
      s.indexesRaw = []
      s.plan = null
      s.rowsError = ''
      s.schemaError = ''
      s.planError = ''
      s.filters = []
      s.order = []
    })
  }

  function switchType(type: DbType): void {
    if (S.type === type) return
    saveTypePref(type)
    setS((s) => {
      s.type = type
      s.instances = []
      s.selected = ''
      s.connError = ''
    })
    resetTarget()
    void loadPlugins().then(() => loadInstances())
  }

  function selectInstance(name: string): void {
    if (!name || S.selected === name) return
    setS((s) => {
      s.selected = name
    })
    // Solid 2.0：setter 写入要到下一次 flush 才可读，后续加载需要读新值。
    flush()
    resetTarget()
    loadDbs()
  }

  function loadDbs(): void {
    const instance = S.selected
    if (!instance) return
    const type = S.type
    setS((s) => {
      s.dbError = ''
    })
    invokeDb<{ databases?: Array<string | { name: string; size_bytes?: number }> }>(type, 'databases', { instance }).then(
      (data) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.dbs = normalizeDbs(data)
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.dbError = errText(err)
        })
      },
    )
  }

  function selectDb(name: string): void {
    if (!name || S.selectedDb === name) return
    setS((s) => {
      s.selectedDb = name
      s.tables = []
      s.tablesError = ''
      s.active = null
      s.rows = []
      s.columns = []
      s.schema = null
      s.indexesRaw = []
      s.plan = null
    })
    flush()
    loadTables()
  }

  function loadTables(): void {
    const instance = S.selected
    const database = S.selectedDb
    if (!instance || !database) return
    const type = S.type
    setS((s) => {
      s.tablesBusy = true
      s.tablesError = ''
    })
    const params: Record<string, unknown> = { instance, database }
    if (type === 'postgres') params.schema = ''
    invokeDb<{ tables?: Array<string | { schema?: string; name: string; type?: string; size_bytes?: number; row_estimate?: number }> }>(
      type,
      'tables',
      params,
    ).then(
      (data) => {
        if (!alive() || S.selected !== instance || S.selectedDb !== database) return
        setS((s) => {
          s.tablesBusy = false
          s.tables = normalizeTables(type, data)
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance || S.selectedDb !== database) return
        setS((s) => {
          s.tablesBusy = false
          s.tablesError = errText(err)
        })
      },
    )
  }

  function openTable(table: TableEntry): void {
    setS((s) => {
      s.active = { name: table.name, schema: isPg() ? table.schema || 'public' : '' }
      s.rows = []
      s.columns = []
      s.count = 0
      s.page = 1
      s.filters = []
      s.order = []
      s.schema = null
      s.indexesRaw = []
      s.plan = null
      s.planError = ''
      s.schemaError = ''
      s.rowsError = ''
    })
    flush()
    loadSchema()
    loadIndexes()
    loadRows()
  }

  function backToTables(): void {
    setS((s) => {
      s.active = null
      s.rows = []
      s.columns = []
      s.schema = null
      s.indexesRaw = []
      s.plan = null
    })
  }

  function tableParams(): Record<string, unknown> | null {
    if (!S.active) return null
    const params: Record<string, unknown> = {
      instance: S.selected,
      database: S.selectedDb,
      table: S.active.name,
    }
    if (isPg()) params.schema = S.active.schema
    return params
  }

  function loadSchema(): void {
    const params = tableParams()
    const instance = S.selected
    const table = S.active?.name
    if (!params || !table) return
    invokeDb<MyTableSchema | PgTableSchema>(S.type, 'describeTable', params).then(
      (data) => {
        if (!alive() || S.selected !== instance || S.active?.name !== table) return
        setS((s) => {
          s.schema = data
          s.schemaError = ''
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance || S.active?.name !== table) return
        setS((s) => {
          s.schemaError = errText(err)
        })
      },
    )
  }

  function loadIndexes(): void {
    const params = tableParams()
    const table = S.active?.name
    if (!params || !table) return
    invokeDb<{ indexes?: unknown[] }>(S.type, 'indexes', params).then(
      (data) => {
        if (!alive() || S.active?.name !== table) return
        setS((s) => {
          s.indexesRaw = data.indexes ?? []
        })
      },
      () => {
        // 索引读取失败不阻断行浏览：结构 tab 会展示 describeTable 里的索引。
      },
    )
  }

  /** 筛选条件 → 域相关入参（MySQL 的 NULL 用 op + kind=null 表达）。 */
  function whereParams(): unknown[] {
    if (isPg()) {
      return S.filters.map((filter) =>
        filter.op === 'IS NULL' || filter.op === 'IS NOT NULL'
          ? { column: filter.column, op: filter.op }
          : { column: filter.column, op: filter.op, value: filter.value },
      )
    }
    return S.filters.map((filter) => {
      if (filter.op === 'IS NULL') return { column: filter.column, op: '=', value: { kind: 'null', value: '' } }
      if (filter.op === 'IS NOT NULL') return { column: filter.column, op: '!=', value: { kind: 'null', value: '' } }
      const dataType = columnsMeta().find((col) => col.name === filter.column)?.dataType ?? ''
      return { column: filter.column, op: filter.op, value: kindedValue(filter.value, dataType) }
    })
  }

  function loadRows(): void {
    const params = tableParams()
    const table = S.active?.name
    const instance = S.selected
    if (!params || !table) return
    params.page = S.page
    params.page_size = S.pageSize
    if (S.filters.length) params.where = whereParams()
    if (S.order.length) params.order = S.order
    setS((s) => {
      s.rowsBusy = true
      s.rowsError = ''
    })
    invokeDb<TableRowsResult>(S.type, 'tableRows', params).then(
      (data) => {
        if (!alive() || S.selected !== instance || S.active?.name !== table) return
        setS((s) => {
          s.rowsBusy = false
          s.columns = data.columns ?? []
          s.rows = data.rows ?? []
          s.count = typeof data.count === 'number' ? data.count : 0
          s.page = data.page || s.page
          s.pageSize = data.page_size || s.pageSize
          s.truncated = !!data.truncated
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance || S.active?.name !== table) return
        setS((s) => {
          s.rowsBusy = false
          s.rowsError = errText(err)
        })
      },
    )
  }

  function setPage(page: number): void {
    setS((s) => {
      s.page = Math.max(1, page)
    })
    flush()
    loadRows()
  }

  function setPageSize(size: number): void {
    setS((s) => {
      s.pageSize = size
      s.page = 1
    })
    flush()
    loadRows()
  }

  function addFilter(): void {
    const first = columnsMeta()[0]?.name ?? S.columns[0] ?? ''
    setS((s) => {
      s.filters = [...s.filters, { column: first, op: '=', value: '' }]
    })
  }

  function updateFilter(index: number, patch: Partial<FilterRow>): void {
    setS((s) => {
      s.filters = s.filters.map((item, i) => (i === index ? { ...item, ...patch } : item))
    })
  }

  function removeFilter(index: number): void {
    setS((s) => {
      s.filters = s.filters.filter((_, i) => i !== index)
    })
  }

  function applyFilters(): void {
    setS((s) => {
      s.page = 1
    })
    flush()
    loadRows()
  }

  function clearFilters(): void {
    setS((s) => {
      s.filters = []
      s.page = 1
    })
    flush()
    loadRows()
  }

  function toggleOrder(column: string): void {
    const existing = S.order.find((item) => item.column === column)
    if (!existing) setS((s) => { s.order = [{ column, direction: 'asc' }] })
    else if (existing.direction === 'asc') setS((s) => { s.order = [{ column, direction: 'desc' }] })
    else setS((s) => { s.order = [] })
    setS((s) => {
      s.page = 1
    })
    flush()
    loadRows()
  }

  function pkValue(row: Row): string {
    const pk = primaryKey()[0]
    return pk ? String(row[pk] ?? '') : ''
  }

  async function insertRow(values: Array<{ column: string; text: string; isNull: boolean }>): Promise<boolean> {
    const params = tableParams()
    if (!params) return false
    params.confirm = true
    if (isPg()) {
      params.values = values.map((item) => ({ column: item.column, value: item.isNull ? '' : item.text, is_null: item.isNull }))
      params.audit_note = '界面新增行'
    } else {
      params.columns = values.map((item) => item.column)
      params.values = values.map((item) =>
        item.isNull
          ? { kind: 'null', value: '' }
          : kindedValue(item.text, columnsMeta().find((col) => col.name === item.column)?.dataType ?? ''),
      )
    }
    try {
      await invokeDb(S.type, 'insertRow', params)
      notify('ok', tt('rows.inserted', '已新增一行。'))
      setS((s) => {
        s.page = Math.max(1, Math.ceil((s.count + 1) / s.pageSize))
      })
      flush()
      loadRows()
      return true
    } catch (err) {
      notify('warn', `${errText(err)} ${tt('rows.howto', '怎么办：')}${errHint(err, S.type)}`)
      return false
    }
  }

  async function updateRow(row: Row, values: Array<{ column: string; text: string; isNull: boolean }>): Promise<boolean> {
    const params = tableParams()
    const pk = primaryKey()[0]
    if (!params || !pk) {
      notify('warn', tt('rows.noPk', '该表没有主键，无法安全地按行修改。'))
      return false
    }
    params.confirm = true
    if (isPg()) {
      params.values = values.map((item) => ({ column: item.column, value: item.isNull ? '' : item.text, is_null: item.isNull }))
      params.primary_key = pk
      params.key_value = String(row[pk] ?? '')
      params.audit_note = '界面修改行'
    } else {
      params.columns = values.map((item) => item.column)
      params.values = values.map((item) =>
        item.isNull
          ? { kind: 'null', value: '' }
          : kindedValue(item.text, columnsMeta().find((col) => col.name === item.column)?.dataType ?? ''),
      )
      params.primary_key = [
        {
          column: pk,
          op: '=',
          value: kindedValue(String(row[pk] ?? ''), columnsMeta().find((col) => col.name === pk)?.dataType ?? ''),
        },
      ]
    }
    try {
      await invokeDb(S.type, 'updateRow', params)
      notify('ok', tt('rows.updated', '已保存。'))
      loadRows()
      return true
    } catch (err) {
      notify('warn', `${errText(err)} ${tt('rows.howto', '怎么办：')}${errHint(err, S.type)}`)
      return false
    }
  }

  async function deleteRow(row: Row): Promise<boolean> {
    const params = tableParams()
    const pk = primaryKey()[0]
    if (!params || !pk) {
      notify('warn', tt('rows.noPk', '该表没有主键，无法安全删除单行。'))
      return false
    }
    params.confirm = true
    if (isPg()) {
      params.primary_key = pk
      params.key_value = String(row[pk] ?? '')
      params.audit_note = '界面删除行'
    } else {
      params.primary_key = [
        {
          column: pk,
          op: '=',
          value: kindedValue(String(row[pk] ?? ''), columnsMeta().find((col) => col.name === pk)?.dataType ?? ''),
        },
      ]
    }
    try {
      await invokeDb(S.type, 'deleteRow', params)
      notify('ok', tt('rows.deleted', '已删除。'))
      if (S.rows.length === 1 && S.page > 1) setS((s) => { s.page -= 1 })
      flush()
      loadRows()
      return true
    } catch (err) {
      notify('warn', `${errText(err)} ${tt('rows.howto', '怎么办：')}${errHint(err, S.type)}`)
      return false
    }
  }

  async function createIndex(name: string, columns: string[], unique: boolean): Promise<boolean> {
    const params = tableParams()
    const table = S.active?.name
    if (!params || !table) return false
    params.name = name
    params.unique = unique
    params.confirm = true
    if (isPg()) {
      params.columns = columns
      params.method = 'btree'
      params.confirm_text = unique ? 'CREATE UNIQUE INDEX' : 'CREATE INDEX'
      params.audit_note = '界面创建索引'
    } else {
      params.columns = columns.map((column) => ({ column, sub_part: 0 }))
      params.confirm_text = 'CREATE INDEX'
    }
    try {
      await invokeDb(S.type, 'createIndex', params)
      notify('ok', tt('index.created', '索引已创建。'))
      loadSchema()
      loadIndexes()
      return true
    } catch (err) {
      notify('warn', `${errText(err)} ${tt('rows.howto', '怎么办：')}${errHint(err, S.type)}`)
      return false
    }
  }

  async function dropIndex(name: string): Promise<boolean> {
    const params = tableParams()
    if (!params) return false
    params.name = name
    params.confirm = true
    params.confirm_text = 'DROP INDEX'
    if (isPg()) params.audit_note = '界面删除索引'
    try {
      await invokeDb(S.type, 'dropIndex', params)
      notify('ok', tt('index.dropped', '索引已删除。'))
      loadSchema()
      loadIndexes()
      return true
    } catch (err) {
      notify('warn', `${errText(err)} ${tt('rows.howto', '怎么办：')}${errHint(err, S.type)}`)
      return false
    }
  }

  function explain(sql: string, analyze: boolean): void {
    const text = sql.trim()
    if (!text) {
      setS((s) => {
        s.planError = tt('plan.needSql', '请输入要分析的 SQL。')
      })
      return
    }
    const params: Record<string, unknown> = {
      instance: S.selected,
      sql: text,
      database: S.selectedDb,
    }
    if (isPg()) params.analyze = analyze
    setS((s) => {
      s.planBusy = true
      s.planError = ''
      s.plan = null
    })
    invokeDb<Record<string, unknown>>(S.type, 'explain', params).then(
      (data) => {
        if (!alive()) return
        setS((s) => {
          s.planBusy = false
          s.plan = {
            columns: Array.isArray(data.columns) ? (data.columns as string[]) : [],
            rows: Array.isArray(data.rows) ? (data.rows as Row[]) : [],
            planText: Array.isArray(data.plan) ? (data.plan as string[]) : [],
            truncated: !!data.truncated,
          }
        })
      },
      (err: unknown) => {
        if (!alive()) return
        setS((s) => {
          s.planBusy = false
          s.planError = errText(err)
        })
      },
    )
  }

  function dispose(): void {
    setS((s) => {
      s.disposed = true
    })
  }

  return {
    dbType: () => S.type,
    availability: () => S.availability,
    instances: () => S.instances,
    instHint: () => S.instHint,
    selected: () => S.selected,
    connError: () => S.connError,
    dbs: () => S.dbs,
    selectedDb: () => S.selectedDb,
    dbError: () => S.dbError,
    tables: () => S.tables,
    tablesBusy: () => S.tablesBusy,
    tablesError: () => S.tablesError,
    active: () => S.active,
    rows: () => S.rows,
    columns: () => S.columns,
    columnsMeta,
    count: () => S.count,
    page: () => S.page,
    pageSize: () => S.pageSize,
    truncated: () => S.truncated,
    rowsBusy: () => S.rowsBusy,
    rowsError: () => S.rowsError,
    filters: () => S.filters,
    order: () => S.order,
    structure,
    schemaError: () => S.schemaError,
    plan: () => S.plan,
    planBusy: () => S.planBusy,
    planError: () => S.planError,
    notice: () => S.notice,
    primaryKey,
    loadPlugins,
    loadInstances,
    switchType,
    selectInstance,
    selectDb,
    loadTables,
    openTable,
    backToTables,
    loadRows,
    reloadSchema: () => {
      loadSchema()
      loadIndexes()
    },
    setPage,
    setPageSize,
    addFilter,
    updateFilter,
    removeFilter,
    applyFilters,
    clearFilters,
    toggleOrder,
    insertRow,
    updateRow,
    deleteRow,
    createIndex,
    dropIndex,
    explain,
    notify,
    dismissNotice: () => setS((s) => { s.notice = null }),
    dispose,
  }
}
