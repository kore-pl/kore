// 数据库视图控制器：连接类型切换、实例 / 状态 / 库 / 表 / 表结构 / 慢查询与 SQL 控制台。
// 状态用 createStore（属性级订阅），所有异步回写都有「已卸载 / 已切换连接」守卫，
// 不建定时器、不轮询；页面卸载由 index.tsx 的 onSettled 清理函数调 dispose()。
// Solid 2.0：createStore 由 'solid-js' 主入口导出，'solid-js/store' 子路径已不存在。
import { createStore, flush } from 'solid-js'
import { invoke } from '../../api/client'
import {
  availabilityOf,
  dbHint,
  fetchPlugins,
  invokeDb,
  normalizeDatabases,
  normalizeTables,
  pluginIdOf,
  readTypePref,
  saveTypePref,
  shortVersion,
  tt,
} from './api'
import type { PluginAvailability } from './api'
import { normalizeMySchema, normalizePgSchema } from './structure'
import { createSqlConsole } from './useSqlConsole'
import type { SqlConsoleController } from './useSqlConsole'
import type {
  DatabaseInfo,
  DatabasesResult,
  DbType,
  DiscoveredService,
  InstalledPlugin,
  InstanceStatus,
  InstancesResult,
  MyIndexesResult,
  MyTableSchema,
  MyTablesResult,
  PgIndexesResult,
  PgTableSchema,
  PgTablesResult,
  SlowLogResult,
  StatusResult,
  StructInfo,
  TableEntry,
} from './types'

/** 慢查询阈值档位（后端 min_ms 上限 1 小时，这里只给常用档）。 */
export const SLOW_MIN_MS = [100, 500, 1000]
/** 慢查询条数档位（后端 limit 上限 100）。 */
export const SLOW_LIMITS = [10, 20, 50]

/** 提示条内容。 */
export interface DbNotice {
  tone: 'ok' | 'warn' | 'info'
  text: string
}

interface DbState {
  type: DbType
  availability: PluginAvailability
  instances: InstanceStatus[]
  instHint: string
  selected: string
  loadError: string
  loadingInstances: boolean
  discovery: DiscoveredService | null
  discoveryState: 'loading' | 'ready' | 'error'
  discoveryError: string
  autoNotice: DbNotice | null
  autoPending: boolean
  status: StatusResult | null
  statusError: string
  dbs: DatabaseInfo[]
  dbError: string
  dbLoaded: boolean
  includeSystem: boolean
  selectedDb: string
  tables: TableEntry[]
  tableError: string
  tablesLoaded: boolean
  structTarget: { db: string; table: string; schema?: string } | null
  structInfo: StructInfo | null
  structError: string
  structBusy: boolean
  slow: SlowLogResult | null
  slowError: string
  slowBusy: boolean
  slowLoaded: boolean
  slowSchema: string
  slowMinMs: number
  slowLimit: number
  configOpen: boolean
  configPrefill: Record<string, string> | null
  configAutoKeys: Record<string, boolean> | null
  notice: DbNotice | null
  disposed: boolean
}

export interface DbController {
  dbType: () => DbType
  availability: () => PluginAvailability
  instances: () => InstanceStatus[]
  instHint: () => string
  selected: () => string
  currentInstance: () => InstanceStatus | undefined
  loadError: () => string
  loadingInstances: () => boolean
  discovery: () => DiscoveredService | null
  discoveryState: () => 'loading' | 'ready' | 'error'
  discoveryError: () => string
  autoNotice: () => DbNotice | null
  status: () => StatusResult | null
  statusError: () => string
  dbs: () => DatabaseInfo[]
  dbError: () => string
  dbLoaded: () => boolean
  includeSystem: () => boolean
  selectedDb: () => string
  tables: () => TableEntry[]
  tableError: () => string
  tablesLoaded: () => boolean
  structTarget: () => { db: string; table: string; schema?: string } | null
  structInfo: () => StructInfo | null
  structError: () => string
  structBusy: () => boolean
  slow: () => SlowLogResult | null
  slowError: () => string
  slowBusy: () => boolean
  slowLoaded: () => boolean
  slowSchema: () => string
  slowMinMs: () => number
  slowLimit: () => number
  configOpen: () => boolean
  configPrefill: () => Record<string, string> | null
  configAutoKeys: () => Record<string, boolean> | null
  notice: () => DbNotice | null
  console: SqlConsoleController
  loadPlugins: () => Promise<void>
  loadInstances: (reset?: boolean) => void
  refreshStatus: () => void
  refreshDbs: () => void
  detect: () => void
  switchType: (type: DbType) => void
  selectInstance: (name: string) => void
  setIncludeSystem: (value: boolean) => void
  selectDb: (name: string) => void
  showStructure: (db: string, table: string, schema?: string) => void
  runSlow: () => void
  setSlowSchema: (value: string) => void
  setSlowMinMs: (value: number) => void
  setSlowLimit: (value: number) => void
  openConfig: (prefill?: Record<string, string>, autoKeys?: Record<string, boolean>) => void
  closeConfig: () => void
  onConfigSaved: () => void
  notify: (tone: DbNotice['tone'], text: string) => void
  dismissNotice: () => void
  dispose: () => void
}

/** 服务条目的三态归一（与旧 db.js 同口径：服务端版本 > 运行中 > 空）。 */
function normalizeService(service: DiscoveredService | undefined): DiscoveredService | null {
  if (!service) return null
  if (!service.version_source) {
    if (service.client_version) service.version_source = 'client'
    else if (service.found && service.running) service.version_source = 'client'
    else service.version_source = 'unknown'
  }
  return service
}

const DB_SERVICE_IDS = new Set(['mariadb', 'mysql'])

/** 从 discover.services 里挑出数据库服务：优先有服务端版本、其次运行中的 MySQL 条目。 */
function pickService(list: DiscoveredService[] | undefined): DiscoveredService | null {
  const candidates = (list ?? [])
    .map(normalizeService)
    .filter((item): item is DiscoveredService => !!item && DB_SERVICE_IDS.has(item.id))
  const server = candidates.filter((item) => item.version_source === 'server')
  if (server.length) return server[0]
  const running = candidates.filter((item) => item.found && item.running)
  const mysql = running.find((item) => item.id === 'mysql')
  return mysql ?? running[0] ?? null
}

/** 库名对应的服务名（启动提示用）。 */
function serviceUnit(service: DiscoveredService): string {
  return service.id === 'mariadb' ? 'mariadb' : 'mysql'
}

export function createDbController(): DbController {
  const [S, setS] = createStore<DbState>({
    type: readTypePref(),
    availability: 'unknown',
    instances: [],
    instHint: '',
    selected: '',
    loadError: '',
    loadingInstances: false,
    discovery: null,
    discoveryState: 'loading',
    discoveryError: '',
    autoNotice: null,
    autoPending: false,
    status: null,
    statusError: '',
    dbs: [],
    dbError: '',
    dbLoaded: false,
    includeSystem: false,
    selectedDb: '',
    tables: [],
    tableError: '',
    tablesLoaded: false,
    structTarget: null,
    structInfo: null,
    structError: '',
    structBusy: false,
    slow: null,
    slowError: '',
    slowBusy: false,
    slowLoaded: false,
    slowSchema: '',
    slowMinMs: 500,
    slowLimit: 20,
    configOpen: false,
    configPrefill: null,
    configAutoKeys: null,
    notice: null,
    disposed: false,
  })

  const alive = (): boolean => !S.disposed

  function notify(tone: DbNotice['tone'], text: string): void {
    if (!alive()) return
    setS((s) => {
      s.notice = { tone, text }
    })
  }

  const consoleCtl = createSqlConsole({
    dbType: () => S.type,
    selected: () => S.selected,
    selectedDb: () => S.selectedDb,
    notify,
    isAlive: alive,
  })

  function pluginOf(type: DbType): string {
    return pluginIdOf(type)
  }

  async function loadPlugins(): Promise<void> {
    try {
      const plugins: InstalledPlugin[] = await fetchPlugins()
      if (!alive()) return
      setS((s) => {
        s.availability = availabilityOf(plugins, pluginOf(s.type))
      })
    } catch {
      if (!alive()) return
      setS((s) => {
        s.availability = 'unknown'
      })
    }
  }

  function loadInstances(reset = false): void {
    if (!alive() || S.availability === 'missing' || S.availability === 'disabled') return
    const type = S.type
    if (reset) {
      setS((s) => {
        s.selected = ''
        s.status = null
        s.dbs = []
        s.dbLoaded = false
      })
      // 先让重置生效，随后的响应处理才能读到 selected='' 并自动选中第一个可达连接。
      flush()
      consoleCtl.clearResults()
    }
    setS((s) => {
      s.loadError = ''
      s.loadingInstances = true
    })
    invokeDb<InstancesResult>(type, 'instances', {}).then(
      (data) => {
        if (!alive() || S.type !== type) return
        const list = data.instances ?? []
        setS((s) => {
          s.loadingInstances = false
          s.instances = list
          s.instHint = data.hint || ''
        })
        // 刚保存连接配置：把探测结果回填到横幅（成功给版本与地址，失败给原因 + 怎么办）。
        if (S.autoPending) {
          const first = list.find((item) => item.reachable) ?? list[0]
          setS((s) => {
            s.autoPending = false
            s.autoNotice = !first
              ? { tone: 'warn', text: tt('config.noConn', '保存成功，但没有可用的连接；请检查设置后重试。') }
              : first.reachable
                ? {
                    tone: 'ok',
                    text: tt('config.connected', '已连接「{name}」{version}（{host}:{port}）', {
                      name: first.name === 'default' ? tt('instances.default', '默认连接') : first.name,
                      version: first.version ? ` · ${shortVersion(first.version)}` : '',
                      host: first.host,
                      port: first.port,
                    }),
                  }
                : {
                    tone: 'warn',
                    text: `${tt('config.connectFailed', '保存成功，但连接失败：')}${first.error || tt('instances.unknownReason', '原因未知')}。${tt('instances.howto', '怎么办：')}${dbHint(new Error(first.error), type)}`,
                  }
          })
        }
        if (!S.selected && list.length) {
          const first = list.find((item) => item.reachable) ?? list[0]
          selectInstance(first.name)
        }
      },
      (err: unknown) => {
        if (!alive() || S.type !== type) return
        setS((s) => {
          s.loadingInstances = false
          s.loadError = err instanceof Error ? err.message : String(err)
        })
      },
    )
  }

  function detect(): void {
    if (!alive() || S.type !== 'mysql') return
    setS((s) => {
      s.discoveryState = 'loading'
      s.discoveryError = ''
    })
    // discover 是独立插件：直接走共享 invoke，不经数据库插件。
    invoke<DiscoveredService[]>('discover', 'services', {}).then(
      (data) => {
        if (!alive() || S.type !== 'mysql') return
        const service = pickService(data)
        setS((s) => {
          s.discovery = service && service.version_source !== 'unknown' ? service : null
          s.discoveryState = 'ready'
        })
      },
      (err: unknown) => {
        if (!alive() || S.type !== 'mysql') return
        setS((s) => {
          s.discovery = null
          s.discoveryState = 'error'
          s.discoveryError = err instanceof Error ? err.message : String(err)
        })
      },
    )
  }

  function resetForType(type: DbType): void {
    setS((s) => {
      s.type = type
      s.instances = []
      s.instHint = ''
      s.selected = ''
      s.loadError = ''
      s.discovery = null
      s.discoveryState = type === 'mysql' ? 'loading' : 'ready'
      s.discoveryError = ''
      s.autoNotice = null
      s.autoPending = false
      s.status = null
      s.statusError = ''
      s.dbs = []
      s.dbError = ''
      s.dbLoaded = false
      s.selectedDb = ''
      s.tables = []
      s.tableError = ''
      s.tablesLoaded = false
      s.structTarget = null
      s.structInfo = null
      s.structError = ''
      s.slow = null
      s.slowError = ''
      s.slowLoaded = false
      s.slowSchema = ''
    })
    consoleCtl.reset()
  }

  function switchType(type: DbType): void {
    if (S.type === type) return
    saveTypePref(type)
    resetForType(type)
    void loadPlugins().then(() => {
      loadInstances(false)
      if (S.type === 'mysql' && S.availability === 'ready') detect()
    })
  }

  function loadStatus(): void {
    const instance = S.selected
    if (!instance) return
    const type = S.type
    invokeDb<StatusResult>(type, 'status', { instance }).then(
      (data) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.status = data
          s.statusError = ''
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.statusError = err instanceof Error ? err.message : String(err)
        })
      },
    )
  }

  function loadDbs(): void {
    const instance = S.selected
    if (!instance) return
    const type = S.type
    setS((s) => {
      s.dbLoaded = false
      s.dbError = ''
    })
    const params: Record<string, unknown> = { instance }
    if (S.includeSystem) params.include_system = true
    invokeDb<DatabasesResult>(type, 'databases', params).then(
      (data) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.dbs = normalizeDatabases(type, data)
          s.dbLoaded = true
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.dbLoaded = true
          s.dbError = err instanceof Error ? err.message : String(err)
        })
      },
    )
  }

  function selectInstance(name: string): void {
    if (!name || S.selected === name) return
    setS((s) => {
      s.selected = name
      s.status = null
      s.statusError = ''
      s.dbs = []
      s.dbError = ''
      s.dbLoaded = false
      s.selectedDb = ''
      s.tables = []
      s.tableError = ''
      s.tablesLoaded = false
      s.structTarget = null
      s.structInfo = null
      s.structError = ''
      s.slow = null
      s.slowError = ''
      s.slowLoaded = false
      s.slowSchema = ''
    })
    // Solid 2.0：setter 的写入要到下一次 flush 才可读，后续加载需要读新值。
    flush()
    consoleCtl.clearResults()
    loadStatus()
    loadDbs()
  }

  function setIncludeSystem(value: boolean): void {
    setS((s) => {
      s.includeSystem = value
    })
    flush()
    loadDbs()
  }

  function loadTables(dbName: string): void {
    const instance = S.selected
    if (!instance || !dbName) return
    const type = S.type
    setS((s) => {
      s.tablesLoaded = false
      s.tableError = ''
      s.tables = []
    })
    const params: Record<string, unknown> = { instance, database: dbName }
    if (type === 'postgres') params.schema = ''
    invokeDb<MyTablesResult | PgTablesResult>(type, 'tables', params).then(
      (data) => {
        if (!alive() || S.selected !== instance || S.selectedDb !== dbName) return
        setS((s) => {
          s.tables = normalizeTables(type, data)
          s.tablesLoaded = true
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance || S.selectedDb !== dbName) return
        setS((s) => {
          s.tablesLoaded = true
          s.tableError = err instanceof Error ? err.message : String(err)
        })
      },
    )
  }

  function selectDb(name: string): void {
    setS((s) => {
      s.selectedDb = name
      s.tables = []
      s.tablesLoaded = false
      s.structTarget = null
      s.structInfo = null
    })
    // 预填控制台 SQL（与旧版一致：点库即给出该库的浏览语句）。
    if (S.type === 'postgres') {
      consoleCtl.prefill(
        `SELECT datname AS database, pg_size_pretty(pg_database_size(datname)) AS size FROM pg_database WHERE datname = '${name.replace(/'/g, "''")}'`,
      )
    } else {
      consoleCtl.prefill(`SHOW TABLES FROM \`${name}\``)
    }
    loadTables(name)
  }

  function showStructure(dbName: string, table: string, schema?: string): void {
    const instance = S.selected
    if (!instance) return
    const type = S.type
    setS((s) => {
      s.structTarget = { db: dbName, table, schema }
      s.structBusy = true
      s.structInfo = null
      s.structError = ''
    })
    const params: Record<string, unknown> = { instance, database: dbName, table }
    if (type === 'postgres') params.schema = schema || 'public'
    const describe = invokeDb<MyTableSchema | PgTableSchema>(type, 'describeTable', params)
    const indexes = invokeDb<MyIndexesResult | PgIndexesResult>(type, 'indexes', params)
    Promise.all([describe, indexes.catch(() => undefined)]).then(
      ([schema, indexData]) => {
        if (!alive() || S.selected !== instance || S.structTarget?.table !== table) return
        const info =
          type === 'postgres'
            ? normalizePgSchema(schema as PgTableSchema, indexData as PgIndexesResult | undefined)
            : normalizeMySchema(schema as MyTableSchema, indexData as MyIndexesResult | undefined)
        setS((s) => {
          s.structBusy = false
          s.structInfo = info
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.structBusy = false
          s.structError = err instanceof Error ? err.message : String(err)
        })
      },
    )
  }

  function runSlow(): void {
    const instance = S.selected
    if (!instance || S.slowBusy) return
    const type = S.type
    setS((s) => {
      s.slowBusy = true
      s.slowError = ''
      s.slow = null
      s.slowLoaded = false
    })
    const params: Record<string, unknown> = { instance, min_ms: S.slowMinMs, limit: S.slowLimit }
    if (S.slowSchema) params.schema = S.slowSchema
    invokeDb<SlowLogResult>(type, 'slowlog', params).then(
      (data) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.slowBusy = false
          s.slow = data
          s.slowLoaded = true
        })
      },
      (err: unknown) => {
        if (!alive() || S.selected !== instance) return
        setS((s) => {
          s.slowBusy = false
          s.slowError = err instanceof Error ? err.message : String(err)
        })
      },
    )
  }

  function openConfig(prefill?: Record<string, string>, autoKeys?: Record<string, boolean>): void {
    setS((s) => {
      s.configOpen = true
      s.configPrefill = prefill ?? null
      s.configAutoKeys = autoKeys ?? null
    })
  }

  function closeConfig(): void {
    setS((s) => {
      s.configOpen = false
      s.configPrefill = null
      s.configAutoKeys = null
    })
  }

  function onConfigSaved(): void {
    setS((s) => {
      s.autoPending = true
      s.autoNotice = { tone: 'ok', text: tt('config.saved', '连接信息已保存，正在重新连接…') }
    })
    loadInstances(true)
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
    currentInstance: () => S.instances.find((item) => item.name === S.selected),
    loadError: () => S.loadError,
    loadingInstances: () => S.loadingInstances,
    discovery: () => S.discovery,
    discoveryState: () => S.discoveryState,
    discoveryError: () => S.discoveryError,
    autoNotice: () => S.autoNotice,
    status: () => S.status,
    statusError: () => S.statusError,
    dbs: () => S.dbs,
    dbError: () => S.dbError,
    dbLoaded: () => S.dbLoaded,
    includeSystem: () => S.includeSystem,
    selectedDb: () => S.selectedDb,
    tables: () => S.tables,
    tableError: () => S.tableError,
    tablesLoaded: () => S.tablesLoaded,
    structTarget: () => S.structTarget,
    structInfo: () => S.structInfo,
    structError: () => S.structError,
    structBusy: () => S.structBusy,
    slow: () => S.slow,
    slowError: () => S.slowError,
    slowBusy: () => S.slowBusy,
    slowLoaded: () => S.slowLoaded,
    slowSchema: () => S.slowSchema,
    slowMinMs: () => S.slowMinMs,
    slowLimit: () => S.slowLimit,
    configOpen: () => S.configOpen,
    configPrefill: () => S.configPrefill,
    configAutoKeys: () => S.configAutoKeys,
    notice: () => S.notice,
    console: consoleCtl,
    loadPlugins,
    loadInstances,
    refreshStatus: loadStatus,
    refreshDbs: loadDbs,
    detect,
    switchType,
    selectInstance,
    setIncludeSystem,
    selectDb,
    showStructure,
    runSlow,
    setSlowSchema: (value) => setS((s) => { s.slowSchema = value }),
    setSlowMinMs: (value) => setS((s) => { s.slowMinMs = value }),
    setSlowLimit: (value) => setS((s) => { s.slowLimit = value }),
    openConfig,
    closeConfig,
    onConfigSaved,
    notify,
    dismissNotice: () => setS((s) => { s.notice = null }),
    dispose,
  }
}

/** 实例卡上的「怎么办」：连接失败给白话原因与下一步。 */
export function instanceHint(error: string, type: DbType): string {
  return dbHint(new Error(error), type)
}

/** 版本串展示：空值给「版本未知」。 */
// 放宽入参为可选：discover 的 server_version / client_version 可能缺省，空值仍走同一分支。
export function versionText(version?: string): string {
  return version ? shortVersion(version) : tt('state.versionUnknown', '版本未知')
}

/** 服务启动提示（检测到服务但未运行时）。 */
export function serviceStartHint(service: DiscoveredService): string {
  return tt('banner.startService', '启动服务后再点「重新检测」：systemctl start {unit}（不同发行版也可能是 mysqld）。', {
    unit: serviceUnit(service),
  })
}

/** 配置表单的 source 徽标文案。 */
export function configSourceText(source: string): string {
  if (source === 'file') return tt('config.source.file', '来自插件配置文件')
  if (source === 'env') return tt('config.source.env', '来自环境变量')
  return tt('config.source.default', '来自默认值')
}
