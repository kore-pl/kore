// Redis 视图控制器：状态（createStore）+ 全部读写动作。
//
// 生命周期：index.tsx 在 onSettled 里调用 init()，卸载时调用 dispose()。
// 本视图不轮询：唯一的定时器是 BGSAVE 后的 1.5s 单次回读，dispose 时清除；
// 所有异步结果都带 generation 守卫，切实例 / 切库 / 卸载后旧响应直接丢弃。
import { createStore } from 'solid-js'
import {
  availabilityOf,
  errText,
  fetchPlugins,
  invokeDiscoverServices,
  invokeRedis,
  pickService,
  redisWriteHint,
} from './api'
import type {
  CopyResult,
  DBEntry,
  DBFlushResult,
  DBListResult,
  DiscoveredService,
  EditModel,
  EditRow,
  InfoResult,
  InstanceStatus,
  InstancesResult,
  KeyDeleteResult,
  KeyEntry,
  KeyInfoResult,
  KeyManageOp,
  KeyRenameResult,
  KeyScanResult,
  KeySetResult,
  KeyTTLResult,
  KeyValueResult,
  MemoryResult,
  MoveResult,
  NoticeItem,
  PersistenceResult,
  PluginAvailability,
  ServerConfig,
  ServerConfigResult,
  ServerConfigSetResult,
  SlowlogResult,
} from './types'

/** 视图全部可观察状态。 */
export interface RedisState {
  // 插件可用性
  plugin: PluginAvailability
  pluginError: string
  // 连接实例
  instances: InstanceStatus[]
  instancesLoaded: boolean
  loadError: string
  selected: string
  // 连接信息
  info: InfoResult | null
  infoError: string
  infoLoaded: boolean
  // 键浏览
  keys: KeyEntry[]
  pattern: string
  page: number
  pageSize: number
  scanned: number
  truncated: boolean
  keysLoaded: boolean
  keysError: string
  totalInDB: number
  hasMore: boolean
  keyTypeFilter: string
  // 键详情
  activeKey: KeyEntry | null
  value: KeyValueResult | null
  valueError: string
  valueAsked: boolean
  keyInfo: KeyInfoResult | null
  keyInfoError: string
  // 选择与提示
  checked: Record<string, boolean>
  notice: NoticeItem | null
  // 运维指标
  persist: PersistenceResult | null
  persistError: string
  memory: MemoryResult | null
  memoryError: string
  slowlog: SlowlogResult | null
  slowlogError: string
  slowlogLoaded: boolean
  // 逻辑库
  dbs: DBEntry[]
  db: number
  dbTouched: boolean
  dbLoading: boolean
  dbError: string
  dbTotalKeys: number
  dbConfigured: number
  // 批量删除（ConfirmDialog）
  deleteOpen: boolean
  deleteKeys: string[]
  deleteBusy: boolean
  deleteError: string
  // 结构化值编辑
  edit: EditModel | null
  editBusy: boolean
  editError: string
  editNotice: string
  // 清库
  flushConfirm: boolean
  flushText: string
  flushNote: string
  flushBusy: boolean
  flushError: string
  flushNotice: string
  // 写入键
  setKey: string
  setType: string
  setText: string
  setTTL: number
  setBusy: boolean
  setError: string
  setNotice: string
  // 服务端配置
  cfg: ServerConfigResult | null
  cfgDraft: ServerConfig | null
  cfgError: string
  cfgBusy: boolean
  cfgNotice: string
  bgBusy: boolean
  // 键管理（重命名 / 迁移 / 复制）
  keyMgrOp: KeyManageOp
  keyMgrTarget: string
  keyMgrDB: number
  keyMgrCopyDB: string
  keyMgrConfirm: boolean
  keyMgrBusy: boolean
  keyMgrError: string
  keyMgrNotice: string
  // 自动检测
  discoveryState: 'loading' | 'ready' | 'error'
  discovery: DiscoveredService | null
  discoveryError: string
  autoNotice: NoticeItem | null
  autoPending: boolean
  // 连接设置弹窗
  connOpen: boolean
  connPrefill: Record<string, string> | null
  connAutoKeys: Record<string, boolean> | null
  connAutoFocus: boolean
}

/** 键扫描参数覆盖：写状态后立刻发请求时，用它传本次的新值（不依赖微任务 flush）。 */
interface KeyQuery {
  db?: number
  page?: number
  pageSize?: number
  pattern?: string
  type?: string
}

/** 视图控制器：子组件通过 `c` 属性拿到同一份状态与动作。 */
export interface RedisController {
  state: RedisState
  dispose: () => void
  init: () => Promise<void>
  detect: () => Promise<void>
  reloadInstances: () => Promise<void>
  selectInstance: (name: string) => Promise<void>
  loadKeys: () => Promise<void>
  loadInfo: () => Promise<void>
  loadOps: () => Promise<void>
  selectDB: (db: number) => Promise<void>
  loadKeyDetail: (entry: KeyEntry) => Promise<void>
  loadStructuredValue: (key: string) => Promise<void>
  setPattern: (value: string) => void
  setTypeFilter: (value: string) => void
  setPageSize: (value: number) => void
  runSearch: () => Promise<void>
  prevPage: () => Promise<void>
  nextPage: () => Promise<void>
  toggleChecked: (key: string, checked: boolean) => void
  toggleCheckAll: (checked: boolean) => void
  checkedKeys: () => string[]
  askDelete: () => void
  cancelDelete: () => void
  confirmDelete: () => Promise<void>
  patchEditText: (text: string) => void
  patchEditRow: (index: number, side: 'left' | 'right', value: string) => void
  addEditRow: () => void
  removeEditRow: (index: number) => void
  saveValue: () => Promise<void>
  runKeyTTL: (seconds: number) => Promise<void>
  runKeyPersist: () => Promise<void>
  runBgsave: () => Promise<void>
  setKeyMgrOp: (op: KeyManageOp) => void
  setKeyMgrTarget: (value: string) => void
  setKeyMgrDB: (value: number) => void
  setKeyMgrCopyDB: (value: string) => void
  setKeyMgrConfirm: (value: boolean) => void
  runKeyManage: () => Promise<void>
  setSetKey: (value: string) => void
  setSetType: (value: string) => void
  setSetText: (value: string) => void
  setSetTTL: (value: number) => void
  runSet: () => Promise<void>
  setFlushConfirm: (value: boolean) => void
  setFlushText: (value: string) => void
  setFlushNote: (value: string) => void
  runDBFlush: () => Promise<void>
  patchCfgDraft: (field: keyof ServerConfig, value: string) => void
  saveServerConfig: () => Promise<void>
  openConfig: (fromDiscovery: boolean) => void
  closeConfig: () => void
  configSaved: () => Promise<void>
  clearNotice: () => void
}

/** 初始状态。 */
function initialState(): RedisState {
  return {
    plugin: 'checking',
    pluginError: '',
    instances: [],
    instancesLoaded: false,
    loadError: '',
    selected: '',
    info: null,
    infoError: '',
    infoLoaded: false,
    keys: [],
    pattern: '*',
    page: 1,
    pageSize: 50,
    scanned: 0,
    truncated: false,
    keysLoaded: false,
    keysError: '',
    totalInDB: 0,
    hasMore: false,
    keyTypeFilter: '',
    activeKey: null,
    value: null,
    valueError: '',
    valueAsked: false,
    keyInfo: null,
    keyInfoError: '',
    checked: {},
    notice: null,
    persist: null,
    persistError: '',
    memory: null,
    memoryError: '',
    slowlog: null,
    slowlogError: '',
    slowlogLoaded: false,
    dbs: [],
    db: 0,
    dbTouched: false,
    dbLoading: false,
    dbError: '',
    dbTotalKeys: 0,
    dbConfigured: 0,
    deleteOpen: false,
    deleteKeys: [],
    deleteBusy: false,
    deleteError: '',
    edit: null,
    editBusy: false,
    editError: '',
    editNotice: '',
    flushConfirm: false,
    flushText: '',
    flushNote: '',
    flushBusy: false,
    flushError: '',
    flushNotice: '',
    setKey: '',
    setType: 'string',
    setText: '',
    setTTL: 0,
    setBusy: false,
    setError: '',
    setNotice: '',
    cfg: null,
    cfgDraft: null,
    cfgError: '',
    cfgBusy: false,
    cfgNotice: '',
    bgBusy: false,
    keyMgrOp: 'rename',
    keyMgrTarget: '',
    keyMgrDB: 1,
    keyMgrCopyDB: '',
    keyMgrConfirm: false,
    keyMgrBusy: false,
    keyMgrError: '',
    keyMgrNotice: '',
    discoveryState: 'loading',
    discovery: null,
    discoveryError: '',
    autoNotice: null,
    autoPending: false,
    connOpen: false,
    connPrefill: null,
    connAutoKeys: null,
    connAutoFocus: false,
  }
}

/** 把结构化值转成可编辑模型：string→text，hash/zset→键值行，list/set→元素行。 */
function buildEditModel(value: KeyValueResult | null): EditModel | null {
  if (!value) return null
  const model: EditModel = { type: value.type, text: '', rows: [] }
  if (value.type === 'string') {
    model.text = value.string_value === null || value.string_value === undefined ? '' : String(value.string_value)
    return model
  }
  if (value.type === 'hash') {
    for (const field of value.hash ?? []) model.rows.push({ left: field.field, right: field.value })
    return model
  }
  if (value.type === 'zset') {
    for (const item of value.zset ?? []) model.rows.push({ left: item.member, right: item.score })
    return model
  }
  for (const item of value.list ?? value.set ?? []) model.rows.push({ left: item, right: '' })
  return model
}

/** 编辑表格 → 后端 value 载荷；校验失败返回 error。 */
function buildEditPayload(type: string, edit: EditModel): { ok: true; value: unknown } | { ok: false; error: string } {
  if (type === 'string') return { ok: true, value: edit.text }
  const rows = edit.rows.filter((row) => row.left !== '' || row.right !== '')
  if (!rows.length) return { ok: false, error: '请至少填一个元素（每行一个）' }
  if (type === 'hash') {
    for (let i = 0; i < rows.length; i += 1) {
      if (!String(rows[i].left).trim()) return { ok: false, error: `第 ${i + 1} 行：请填写字段名，不能为空` }
    }
    return { ok: true, value: rows.map((row) => ({ field: row.left, value: row.right })) }
  }
  if (type === 'zset') {
    for (let i = 0; i < rows.length; i += 1) {
      if (!String(rows[i].left).trim()) return { ok: false, error: `第 ${i + 1} 行：请填写成员，不能为空` }
      if (String(rows[i].right).trim() === '' || !Number.isFinite(Number(rows[i].right))) {
        return { ok: false, error: `第 ${i + 1} 个分值不是数字：请填写数字，zset 的分值必须是数字` }
      }
    }
    return { ok: true, value: rows.map((row) => ({ member: row.left, score: row.right })) }
  }
  const items = rows.map((row) => row.left)
  for (let i = 0; i < items.length; i += 1) {
    if (items[i] === '') return { ok: false, error: `第 ${i + 1} 行：请填写值，不能为空` }
  }
  return { ok: true, value: items }
}

/** 把 textarea 的「A=B」行拆成二元组；任一行缺分隔符即报错（不静默丢行）。 */
function splitPairs(text: string): { pairs: [string, string][]; badLine: number } {
  const lines = String(text ?? '').split('\n')
  const pairs: [string, string][] = []
  let badLine = 0
  lines.forEach((line, index) => {
    if (!line.trim()) return
    const at = line.indexOf('=')
    if (at <= 0) {
      badLine = index + 1
      return
    }
    pairs.push([line.slice(0, at).trim(), line.slice(at + 1).trim()])
  })
  return { pairs, badLine }
}

/** 创建 Redis 视图控制器。 */
export function createRedis(): RedisController {
  const [state, setState] = createStore<RedisState>(initialState())

  let disposed = false
  let bgTimer: ReturnType<typeof setTimeout> | null = null
  let keysGen = 0
  let infoGen = 0
  let dbsGen = 0
  let opsGen = 0
  let cfgGen = 0
  let detailGen = 0
  let keyInfoGen = 0
  let instGen = 0
  let detectGen = 0

  const alive = (name?: string) => !disposed && (!name || state.selected === name)

  function setNotice(tone: NoticeItem['tone'], text: string): void {
    setState((s) => { s.notice = { tone, text } })
  }

  function dispose(): void {
    disposed = true
    keysGen += 1
    infoGen += 1
    dbsGen += 1
    opsGen += 1
    cfgGen += 1
    detailGen += 1
    keyInfoGen += 1
    instGen += 1
    detectGen += 1
    if (bgTimer !== null) {
      clearTimeout(bgTimer)
      bgTimer = null
    }
  }

  // ── 插件可用性与初始化 ────────────────────────────────────────────────
  async function init(): Promise<void> {
    setState((s) => { s.plugin = 'checking' })
    setState((s) => { s.pluginError = '' })
    try {
      const plugins = await fetchPlugins()
      if (disposed) return
      const availability = availabilityOf(plugins, 'redis')
      setState((s) => { s.plugin = availability })
      if (availability !== 'ready') return
    } catch (err) {
      if (disposed) return
      setState((s) => { s.plugin = 'error' })
      setState((s) => { s.pluginError = errText(err) })
      return
    }
    // 探测与实例读取互不依赖：并行发起，先到先显示（旧版同为并发）。
    void detect()
    await loadInstances(false)
  }

  // ── 自动探测（discover.services，只读） ──────────────────────────────
  async function detect(): Promise<void> {
    const gen = ++detectGen
    setState((s) => { s.discoveryState = 'loading' })
    setState((s) => { s.discoveryError = '' })
    try {
      const list = await invokeDiscoverServices()
      if (disposed || gen !== detectGen) return
      const svc = pickService(list)
      // version_source=unknown：没有任何可信版本来源 → 不显示横幅，走空态。
      setState((s) => { s.discovery = svc && svc.version_source !== 'unknown' ? svc : null })
      setState((s) => { s.discoveryState = 'ready' })
    } catch (err) {
      if (disposed || gen !== detectGen) return
      setState((s) => { s.discovery = null })
      setState((s) => { s.discoveryState = 'error' })
      setState((s) => { s.discoveryError = errText(err) })
    }
  }

  // ── 连接实例 ─────────────────────────────────────────────────────────
  async function loadInstances(reset: boolean): Promise<void> {
    const gen = ++instGen
    // 本函数在写状态后立刻读回，Solid 2.0 的 setter 要到微任务 flush 才可见；
    // 因此这里用局部变量承载本次结果，不读刚写入的 store。
    const selectedBefore = reset ? '' : state.selected
    if (reset) {
      setState((s) => {
        s.selected = ''
        s.info = null
        s.infoLoaded = false
        s.keys = []
        s.keysLoaded = false
        s.autoNotice = null
      })
    }
    setState((s) => { s.loadError = '' })
    setState((s) => { s.instancesLoaded = false })
    try {
      const data = await invokeRedis<InstancesResult>('instances', {})
      if (disposed || gen !== instGen) return
      const list = Array.isArray(data.instances) ? data.instances : []
      setState((s) => { s.instances = list })
      setState((s) => { s.instancesLoaded = true })
      if (state.autoPending) {
        setState((s) => { s.autoPending = false })
        const pick = list.find((item) => item.reachable) ?? list[0] ?? null
        if (pick && pick.reachable) {
          setState((s) => {
            s.autoNotice = {
              tone: 'ok',
              text: `已连接「${pick.name === 'default' ? '默认连接' : pick.name}」${pick.version ? ` · Redis ${pick.version}` : ''}（${pick.host}:${pick.port}）`,
            }
          })
        } else if (pick) {
          setState((s) => {
            s.autoNotice = {
              tone: 'warn',
              text: `保存成功，但连接失败：${pick.error || '原因未知'}。怎么办：请检查地址、端口和密码。`,
            }
          })
        } else {
          setState((s) => { s.autoNotice = { tone: 'warn', text: '保存成功，但没有可用的连接；请检查设置后重试。' } })
        }
      }
      if (!selectedBefore && list.length) {
        const first = list.find((item) => item.reachable) ?? list[0]
        await selectInstance(first.name)
      }
    } catch (err) {
      if (disposed || gen !== instGen) return
      setState((s) => { s.loadError = errText(err) })
      setState((s) => { s.instancesLoaded = true })
    }
  }

  /** 刷新入口：重新探测本机服务 + 实例列表，并刷新当前选中实例的各面板。 */
  async function reloadInstances(): Promise<void> {
    await detect()
    await loadInstances(false)
    const name = state.selected
    if (!name) return
    const db = await loadDBs(name)
    if (!alive(name)) return
    void loadInfo(name)
    void loadKeys(name, db === undefined ? {} : { db })
    void loadOps(name)
  }

  async function selectInstance(name: string): Promise<void> {
    if (!name || state.selected === name) return
    setState((s) => {
      s.selected = name
      s.info = null
      s.infoError = ''
      s.infoLoaded = false
      s.keys = []
      s.keysLoaded = false
      s.keysError = ''
      s.activeKey = null
      s.value = null
      s.valueError = ''
      s.valueAsked = false
      s.keyInfo = null
      s.keyInfoError = ''
      s.persist = null
      s.persistError = ''
      s.memory = null
      s.memoryError = ''
      s.slowlog = null
      s.slowlogError = ''
      s.slowlogLoaded = false
      s.notice = null
      s.truncated = false
      s.scanned = 0
      s.page = 1
      s.totalInDB = 0
      s.hasMore = false
      s.keyTypeFilter = ''
      s.db = 0
      s.dbTouched = false
      s.dbs = []
      s.dbError = ''
      s.dbLoading = false
      s.checked = {}
      s.edit = null
      s.editError = ''
      s.editNotice = ''
      s.keyMgrTarget = ''
      s.keyMgrCopyDB = ''
      s.keyMgrError = ''
      s.keyMgrNotice = ''
      s.keyMgrBusy = false
      s.keyMgrConfirm = false
      s.setKey = ''
      s.setText = ''
      s.setTTL = 0
      s.setError = ''
      s.setNotice = ''
      s.setBusy = false
      s.cfg = null
      s.cfgDraft = null
      s.cfgError = ''
      s.cfgNotice = ''
      s.cfgBusy = false
      s.flushConfirm = false
      s.flushText = ''
      s.flushNote = ''
      s.flushError = ''
      s.flushNotice = ''
    })
    // 先拿库列表：默认库可能不是 0，键扫描必须落在最终选中的库上。
    // 显式传 name：刚写入的 selected 在微任务 flush 前读不到。
    const effectiveDB = await loadDBs(name)
    if (!alive(name)) return
    void loadInfo(name)
    void loadKeys(name, effectiveDB === undefined ? {} : { db: effectiveDB })
    void loadOps(name)
  }

  // ── 连接信息 ─────────────────────────────────────────────────────────
  async function loadInfo(instance?: string): Promise<void> {
    const name = instance ?? state.selected
    if (!name) return
    const gen = ++infoGen
    setState((s) => { s.info = null })
    setState((s) => { s.infoError = '' })
    setState((s) => { s.infoLoaded = false })
    try {
      const data = await invokeRedis<InfoResult>('info', { instance: name })
      if (!alive(name) || gen !== infoGen) return
      setState((s) => { s.info = data })
      setState((s) => { s.infoLoaded = true })
    } catch (err) {
      if (!alive(name) || gen !== infoGen) return
      setState((s) => { s.infoError = errText(err) })
      setState((s) => { s.infoLoaded = true })
    }
  }

  // ── 逻辑库 ───────────────────────────────────────────────────────────
  async function loadDBs(instance?: string): Promise<number | undefined> {
    const name = instance ?? state.selected
    if (!name) return undefined
    const gen = ++dbsGen
    setState((s) => { s.dbLoading = true })
    setState((s) => { s.dbError = '' })
    try {
      const data = await invokeRedis<DBListResult>('dbList', { instance: name })
      if (!alive(name) || gen !== dbsGen) return undefined
      let effective: number | undefined = undefined
      setState((s) => {
        s.dbLoading = false
        s.dbs = Array.isArray(data.databases) ? data.databases : []
        s.dbTotalKeys = data.total_keys ?? 0
        s.dbConfigured = data.configured_databases ?? 0
        if (!s.dbTouched && typeof data.default_db === 'number' && data.default_db >= 0 && data.default_db <= 15) {
          s.db = data.default_db
        }
        effective = s.db
      })
      return effective
    } catch (err) {
      if (!alive(name) || gen !== dbsGen) return undefined
      setState((s) => { s.dbLoading = false })
      setState((s) => { s.dbError = errText(err) })
      return undefined
    }
  }

  function dbKeyCount(index: number): number | null {
    const hit = state.dbs.find((item) => item.index === index)
    return hit ? hit.keys : null
  }

  async function selectDB(db: number): Promise<void> {
    if (!state.selected || db === state.db) return
    setState((s) => {
      s.db = db
      s.dbTouched = true
      s.keys = []
      s.keysLoaded = false
      s.keysError = ''
      s.checked = {}
      s.activeKey = null
      s.keyInfo = null
      s.keyInfoError = ''
      s.value = null
      s.valueAsked = false
      s.edit = null
      s.editError = ''
      s.editNotice = ''
      s.page = 1
      s.totalInDB = 0
      s.hasMore = false
    })
    await loadKeys(undefined, { db, page: 1 })
  }

  // ── 键扫描 ───────────────────────────────────────────────────────────
  async function loadKeys(instance?: string, query: KeyQuery = {}): Promise<void> {
    const name = instance ?? state.selected
    if (!name) return
    const gen = ++keysGen
    const db = query.db ?? state.db
    const page = query.page ?? state.page
    const pageSize = query.pageSize ?? state.pageSize
    const pattern = query.pattern ?? state.pattern
    const keyType = query.type ?? state.keyTypeFilter
    setState((s) => {
      s.keysLoaded = false
      s.keysError = ''
      s.truncated = false
      s.scanned = 0
    })
    try {
      const params: Record<string, unknown> = {
        instance: name,
        db,
        pattern,
        page,
        page_size: pageSize,
      }
      if (keyType) params.type = keyType
      const data = await invokeRedis<KeyScanResult>('keyScan', params)
      if (!alive(name) || gen !== keysGen) return
      setState((s) => {
        s.keys = Array.isArray(data.keys) ? data.keys : []
        s.scanned = data.scanned ?? 0
        s.truncated = !!data.truncated
        s.totalInDB = data.total ?? 0
        s.hasMore = !!data.has_more
        s.keysLoaded = true
        const next: Record<string, boolean> = {}
        for (const entry of s.keys) if (s.checked[entry.key]) next[entry.key] = true
        s.checked = next
      })
      void loadDBs()
    } catch (err) {
      if (!alive(name) || gen !== keysGen) return
      setState((s) => {
        s.keysError = errText(err)
        s.keysLoaded = true
      })
    }
  }

  function setPattern(value: string): void {
    setState((s) => { s.pattern = value })
  }

  function setTypeFilter(value: string): void {
    setState((s) => { s.keyTypeFilter = value })
  }

  function setPageSize(value: number): void {
    setState((s) => { s.pageSize = value })
  }

  async function runSearch(): Promise<void> {
    const pattern = state.pattern.trim() || '*'
    const size = Math.trunc(Number(state.pageSize))
    if (!Number.isFinite(size) || size < 1 || size > 200) {
      setState((s) => {
        s.keysError = '每页条数无效：请输入 1–200 的整数'
        s.keysLoaded = true
      })
      return
    }
    setState((s) => {
      s.pattern = pattern
      s.pageSize = size
      s.page = 1
    })
    await loadKeys(undefined, { pattern, pageSize: size, page: 1 })
  }

  async function prevPage(): Promise<void> {
    if (state.page <= 1) return
    const page = state.page - 1
    setState((s) => { s.page = page })
    await loadKeys(undefined, { page })
  }

  async function nextPage(): Promise<void> {
    if (!state.hasMore && state.keys.length < state.pageSize) return
    const page = state.page + 1
    setState((s) => { s.page = page })
    await loadKeys(undefined, { page })
  }

  function toggleChecked(key: string, checked: boolean): void {
    setState((s) => {
      s.checked[key] = checked
    })
  }

  function toggleCheckAll(checked: boolean): void {
    setState((s) => {
      const next: Record<string, boolean> = {}
      if (checked) for (const entry of s.keys) next[entry.key] = true
      s.checked = next
    })
  }

  function checkedKeys(): string[] {
    return state.keys.filter((entry) => state.checked[entry.key]).map((entry) => entry.key)
  }

  // ── 批量删除 ─────────────────────────────────────────────────────────
  function askDelete(): void {
    const keys = checkedKeys()
    if (!keys.length) return
    setState((s) => {
      s.deleteKeys = keys
      s.deleteOpen = true
      s.deleteError = ''
    })
  }

  function cancelDelete(): void {
    if (state.deleteBusy) return
    setState((s) => {
      s.deleteOpen = false
      s.deleteKeys = []
      s.deleteError = ''
    })
  }

  async function confirmDelete(): Promise<void> {
    if (!state.selected || state.deleteBusy || !state.deleteKeys.length) return
    const keys = [...state.deleteKeys]
    const name = state.selected
    setState((s) => { s.deleteBusy = true })
    setState((s) => { s.deleteError = '' })
    try {
      const data = await invokeRedis<KeyDeleteResult>('keyDelete', { instance: name, db: state.db, keys })
      if (disposed) return
      setState((s) => {
        s.deleteBusy = false
        s.deleteOpen = false
        s.deleteKeys = []
        s.checked = {}
        s.notice = { tone: 'ok', text: `已删除 ${data.deleted ?? 0} 个键` }
        if (s.activeKey && keys.includes(s.activeKey.key)) {
          s.activeKey = null
          s.value = null
          s.valueAsked = false
          s.keyInfo = null
          s.edit = null
        }
      })
      void loadInfo()
      void loadKeys()
      void loadOps()
    } catch (err) {
      if (disposed) return
      setState((s) => { s.deleteBusy = false })
      setState((s) => { s.deleteError = errText(err) })
    }
  }

  // ── 键详情与结构化值 ────────────────────────────────────────────────
  async function loadKeyDetail(entry: KeyEntry): Promise<void> {
    if (!state.selected) return
    const name = state.selected
    const infoGen = ++keyInfoGen
    setState((s) => {
      s.activeKey = entry
      s.keyInfo = null
      s.keyInfoError = ''
      s.value = null
      s.valueError = ''
      s.valueAsked = false
      s.edit = null
      s.editError = ''
      s.editNotice = ''
      s.editBusy = false
      s.keyMgrTarget = ''
      s.keyMgrError = ''
      s.keyMgrNotice = ''
      s.keyMgrConfirm = false
    })
    // keyInfo 的契约只有 instance + key（没有 db 参数）：不要偷偷多传 db。
    void invokeRedis<KeyInfoResult>('keyInfo', { instance: name, key: entry.key }).then(
      (data) => {
        if (!alive(name) || infoGen !== keyInfoGen || state.activeKey?.key !== entry.key) return
        setState((s) => { s.keyInfo = data })
      },
      (err: unknown) => {
        if (!alive(name) || infoGen !== keyInfoGen) return
        setState((s) => { s.keyInfoError = errText(err) })
      },
    )
    await loadStructuredValue(entry.key)
  }

  async function loadStructuredValue(key: string): Promise<void> {
    const name = state.selected
    if (!name || !key) return
    const gen = ++detailGen
    setState((s) => {
      s.valueAsked = true
      s.value = null
      s.valueError = ''
      s.edit = null
    })
    try {
      const data = await invokeRedis<KeyValueResult>('keyValue', { instance: name, db: state.db, key })
      if (!alive(name) || gen !== detailGen || state.activeKey?.key !== key) return
      setState((s) => {
        s.value = data
        s.edit = buildEditModel(data)
      })
    } catch (err) {
      if (!alive(name) || gen !== detailGen) return
      setState((s) => { s.valueError = errText(err) })
    }
  }

  function patchEditText(text: string): void {
    setState((s) => {
      if (s.edit) s.edit.text = text
    })
  }

  function patchEditRow(index: number, side: 'left' | 'right', value: string): void {
    setState((s) => {
      const row = s.edit?.rows[index]
      if (row) row[side] = value
    })
  }

  function addEditRow(): void {
    setState((s) => {
      if (!s.edit) return
      const row: EditRow = { left: '', right: s.edit.type === 'zset' ? '0' : '' }
      s.edit.rows.push(row)
    })
  }

  function removeEditRow(index: number): void {
    setState((s) => {
      s.edit?.rows.splice(index, 1)
    })
  }

  async function saveValue(): Promise<void> {
    if (!state.selected || !state.activeKey || !state.edit || state.editBusy) return
    const name = state.selected
    const key = state.activeKey.key
    const type = state.edit.type
    const built = buildEditPayload(type, state.edit)
    setState((s) => {
      s.editError = ''
      s.editNotice = ''
    })
    if (!built.ok) {
      setState((s) => { s.editError = built.error })
      return
    }
    setState((s) => { s.editBusy = true })
    try {
      const data = await invokeRedis<KeySetResult>('keySet', {
        instance: name,
        db: state.db,
        key,
        type,
        value: built.value,
        replace: true,
      })
      if (disposed) return
      setState((s) => {
        s.editBusy = false
        s.editNotice = `已保存 ${data.key || key}（${data.type || type}，${data.written ?? 0} 项写入）`
      })
      await loadStructuredValue(key)
      void loadKeys()
    } catch (err) {
      if (disposed) return
      setState((s) => {
        s.editBusy = false
        s.editError = errText(err)
      })
    }
  }

  // ── TTL / 持久化 ────────────────────────────────────────────────────
  async function runKeyTTL(seconds: number): Promise<void> {
    if (!state.selected || !state.activeKey) return
    const name = state.selected
    const active = state.activeKey
    const key = active.key
    try {
      await invokeRedis<KeyTTLResult>('keyTtl', { instance: name, db: state.db, key, seconds })
      if (disposed) return
      setNotice('ok', `键「${key}」过期时间已更新（${seconds === -1 ? '永久保留' : `${seconds} 秒`}）`)
      void loadKeyDetail({ key, type: active.type, ttl_s: active.ttl_s })
      void loadInfo()
    } catch (err) {
      if (disposed) return
      setNotice('fail', `设置过期失败：${errText(err)}。怎么办：${redisWriteHint(errText(err))}`)
    }
  }

  async function runKeyPersist(): Promise<void> {
    if (!state.selected || !state.activeKey) return
    const name = state.selected
    const active = state.activeKey
    const key = active.key
    try {
      const data = await invokeRedis<KeyTTLResult>('keyTtl', { instance: name, db: state.db, key, seconds: -1 })
      if (disposed) return
      setNotice('ok', data.cleared ? `键「${key}」已清除过期（永久保留）` : `键「${key}」本来就没有过期时间`)
      void loadKeyDetail({ key, type: active.type, ttl_s: active.ttl_s })
      void loadInfo()
    } catch (err) {
      if (disposed) return
      setNotice('fail', `清除过期失败：${errText(err)}。怎么办：${redisWriteHint(errText(err))}`)
    }
  }

  async function runBgsave(): Promise<void> {
    if (!state.selected || state.bgBusy) return
    const name = state.selected
    setState((s) => { s.bgBusy = true })
    try {
      const data = await invokeRedis<{ started: boolean; message: string }>('bgsave', { instance: name })
      if (disposed) return
      setState((s) => { s.bgBusy = false })
      setNotice('ok', `已触发 BGSAVE：${data.message || '后台落盘已开始'}（完成状态见 AOF/RDB 卡片）`)
      void loadOps()
      if (bgTimer !== null) clearTimeout(bgTimer)
      bgTimer = setTimeout(() => {
        bgTimer = null
        if (!disposed) void loadOps()
      }, 1500)
    } catch (err) {
      if (disposed) return
      setState((s) => { s.bgBusy = false })
      setNotice('fail', `触发 BGSAVE 失败：${errText(err)}。怎么办：${redisWriteHint(errText(err))}`)
    }
  }

  // ── 运维指标（persistence / memory / slowlog） ─────────────────────
  async function loadOps(instance?: string): Promise<void> {
    const name = instance ?? state.selected
    if (!name) return
    const gen = ++opsGen
    setState((s) => {
      s.persist = null
      s.persistError = ''
      s.memory = null
      s.memoryError = ''
      s.slowlog = null
      s.slowlogError = ''
      s.slowlogLoaded = false
    })
    // 保留 cfgNotice：loadOps 常由「保存配置」触发，读回时不能把刚显示的保存结果清掉。
    void loadServerConfig(name, true)
    try {
      const data = await invokeRedis<PersistenceResult>('persistence', { instance: name })
      if (!alive(name) || gen !== opsGen) return
      setState((s) => { s.persist = data })
    } catch (err) {
      if (!alive(name) || gen !== opsGen) return
      setState((s) => { s.persistError = errText(err) })
    }
    try {
      const data = await invokeRedis<MemoryResult>('memory', { instance: name })
      if (!alive(name) || gen !== opsGen) return
      setState((s) => { s.memory = data })
    } catch (err) {
      if (!alive(name) || gen !== opsGen) return
      setState((s) => { s.memoryError = errText(err) })
    }
    try {
      const data = await invokeRedis<SlowlogResult>('slowlog', { instance: name, limit: 128 })
      if (!alive(name) || gen !== opsGen) return
      setState((s) => { s.slowlog = data })
      setState((s) => { s.slowlogLoaded = true })
    } catch (err) {
      if (!alive(name) || gen !== opsGen) return
      setState((s) => { s.slowlogError = errText(err) })
      setState((s) => { s.slowlogLoaded = true })
    }
  }

  // ── 键管理：重命名 / 迁移 / 复制 ────────────────────────────────────
  function setKeyMgrOp(op: KeyManageOp): void {
    setState((s) => {
      s.keyMgrOp = op
      s.keyMgrError = ''
      s.keyMgrNotice = ''
      s.keyMgrConfirm = false
    })
  }

  function setKeyMgrTarget(value: string): void {
    setState((s) => { s.keyMgrTarget = value })
  }

  function setKeyMgrDB(value: number): void {
    setState((s) => { s.keyMgrDB = value })
  }

  function setKeyMgrCopyDB(value: string): void {
    setState((s) => { s.keyMgrCopyDB = value })
  }

  function setKeyMgrConfirm(value: boolean): void {
    setState((s) => { s.keyMgrConfirm = value })
  }

  async function runKeyManage(): Promise<void> {
    if (!state.selected || !state.activeKey || state.keyMgrBusy) return
    const name = state.selected
    const key = state.activeKey.key
    const params: Record<string, unknown> = { instance: name, key }
    let method = ''
    if (state.keyMgrOp === 'move') {
      const db = Math.trunc(Number(state.keyMgrDB))
      if (!Number.isFinite(db) || db < 0 || db > 1024) {
        setState((s) => { s.keyMgrError = '目标库编号无效：请输入 0–1024 的整数' })
        return
      }
      method = 'move'
      params.db = db
    } else {
      const target = String(state.keyMgrTarget || '').trim()
      if (!target) {
        setState((s) => { s.keyMgrError = '请填写目标键名，不能为空' })
        return
      }
      if (target === key) {
        setState((s) => { s.keyMgrError = '目标键不能与源键相同，请换一个目标键名' })
        return
      }
      if (state.keyMgrOp === 'rename') {
        method = 'keyRename'
        params.db = state.db
        params.new_key = target
        if (state.keyMgrConfirm) {
          params.nx = false
          params.confirm = true
        }
      } else {
        method = 'copy'
        params.dest = target
        if (String(state.keyMgrCopyDB).trim() !== '') {
          const destDB = Math.trunc(Number(state.keyMgrCopyDB))
          if (!Number.isFinite(destDB) || destDB < 0 || destDB > 1024) {
            setState((s) => { s.keyMgrError = '目标库编号无效：请输入 0–1024 的整数' })
            return
          }
          params.db = destDB
        }
        if (state.keyMgrConfirm) {
          params.replace = true
          params.confirm = true
        }
      }
    }
    setState((s) => {
      s.keyMgrError = ''
      s.keyMgrNotice = ''
      s.keyMgrBusy = true
    })
    try {
      const data = await invokeRedis<KeyRenameResult | MoveResult | CopyResult>(method, params)
      if (disposed) return
      const done = 'renamed' in data ? data.renamed : 'moved' in data ? data.moved : data.copied
      const why = data.hint ? `（${data.hint}）` : ''
      const nextKey = 'new_key' in data ? data.new_key : 'dest' in data ? data.dest : ''
      setState((s) => {
        s.keyMgrBusy = false
        if (done) {
          // 操作后源键可能改名 / 换了库：关闭详情并用页面级提示报告结果，避免继续编辑一个已不存在的键。
          s.notice = {
            tone: 'ok',
            text: `操作完成：${method} ${key} → ${nextKey || `db ${'db' in data ? data.db : s.db}`}${why}`,
          }
          s.activeKey = null
          s.keyMgrTarget = ''
          s.keyMgrCopyDB = ''
          s.keyMgrConfirm = false
          s.value = null
          s.valueAsked = false
          s.keyInfo = null
          s.edit = null
        } else {
          s.keyMgrNotice = `未执行（目标已存在或源键不存在，未覆盖）：${why}`
        }
      })
      void loadKeys()
      void loadInfo()
      void loadDBs()
    } catch (err) {
      if (disposed) return
      setState((s) => {
        s.keyMgrBusy = false
        s.keyMgrError = errText(err)
      })
    }
  }

  // ── 写入键（redis.set） ─────────────────────────────────────────────
  function setSetKey(value: string): void {
    setState((s) => { s.setKey = value })
  }

  function setSetType(value: string): void {
    setState((s) => {
      s.setType = value
      s.setError = ''
    })
  }

  function setSetText(value: string): void {
    setState((s) => { s.setText = value })
  }

  function setSetTTL(value: number): void {
    setState((s) => { s.setTTL = value })
  }

  function buildSetValue(): { ok: true; value: unknown } | { ok: false; error: string } {
    const type = state.setType
    if (type === 'string') return { ok: true, value: state.setText }
    if (type === 'list' || type === 'set') {
      const items = String(state.setText || '')
        .split('\n')
        .filter((line) => line.length > 0)
      if (!items.length) return { ok: false, error: '请至少填一个元素（每行一个）' }
      return { ok: true, value: items }
    }
    const parsed = splitPairs(state.setText)
    if (parsed.badLine) return { ok: false, error: `第 ${parsed.badLine} 行缺少「=」：请按「字段=值」格式填写` }
    if (!parsed.pairs.length) {
      return { ok: false, error: type === 'zset' ? '请至少填一个「成员=分值」' : '请至少填一个「字段=值」' }
    }
    if (type === 'hash') {
      return { ok: true, value: parsed.pairs.map(([field, value]) => ({ field, value })) }
    }
    for (let i = 0; i < parsed.pairs.length; i += 1) {
      if (String(parsed.pairs[i][1]).trim() === '' || !Number.isFinite(Number(parsed.pairs[i][1]))) {
        return { ok: false, error: `第 ${i + 1} 个分值不是数字：请填写数字，zset 的「成员=分值」右侧必须是数字` }
      }
    }
    return { ok: true, value: parsed.pairs.map(([member, score]) => ({ member, score })) }
  }

  async function runSet(): Promise<void> {
    if (!state.selected || state.setBusy) return
    const name = state.selected
    const key = String(state.setKey || '').trim()
    setState((s) => {
      s.setError = ''
      s.setNotice = ''
    })
    if (!key) {
      setState((s) => { s.setError = '请填写键名，不能为空' })
      return
    }
    const built = buildSetValue()
    if (!built.ok) {
      setState((s) => { s.setError = built.error })
      return
    }
    const params: Record<string, unknown> = { instance: name, key, type: state.setType, value: built.value }
    if (state.setTTL > 0) params.ttl_s = state.setTTL
    setState((s) => { s.setBusy = true })
    try {
      const data = await invokeRedis<KeySetResult>('set', params)
      if (disposed) return
      setState((s) => {
        s.setBusy = false
        s.setNotice = `已写入 ${data.key || key}（${data.type || s.setType}，TTL ${data.ttl_s === -1 ? '永不过期' : `${data.ttl_s} 秒`}）`
      })
      void loadKeys()
      void loadInfo()
      if (state.activeKey?.key === key) void loadKeyDetail({ key, type: state.setType, ttl_s: -1 })
    } catch (err) {
      if (disposed) return
      setState((s) => {
        s.setBusy = false
        s.setError = errText(err)
      })
    }
  }

  // ── 清空逻辑库（两级确认） ──────────────────────────────────────────
  function setFlushConfirm(value: boolean): void {
    setState((s) => { s.flushConfirm = value })
  }

  function setFlushText(value: string): void {
    setState((s) => { s.flushText = value })
  }

  function setFlushNote(value: string): void {
    setState((s) => { s.flushNote = value })
  }

  async function runDBFlush(): Promise<void> {
    if (!state.selected || state.flushBusy) return
    const expected = `FLUSHDB ${state.db}`
    setState((s) => {
      s.flushError = ''
      s.flushNotice = ''
    })
    if (!state.flushConfirm) {
      setState((s) => { s.flushError = '请先勾选第一级确认' })
      return
    }
    if (state.flushText.trim() !== expected) {
      setState((s) => { s.flushError = `第二级确认短语不匹配：请逐字输入「${expected}」` })
      return
    }
    if (state.flushNote.trim().length < 2) {
      setState((s) => { s.flushError = '请填写审计说明（至少 2 个字符）' })
      return
    }
    const name = state.selected
    const db = state.db
    setState((s) => { s.flushBusy = true })
    try {
      const data = await invokeRedis<DBFlushResult>('dbFlush', {
        instance: name,
        db,
        confirm: true,
        confirm_text: expected,
        audit_note: state.flushNote.trim(),
      })
      if (disposed) return
      setState((s) => {
        s.flushBusy = false
        s.flushNotice = `已清空 DB${data.db === undefined ? db : data.db}：${data.message || ''}`
        s.flushConfirm = false
        s.flushText = ''
        s.flushNote = ''
        s.keys = []
        s.checked = {}
        s.activeKey = null
        s.value = null
        s.edit = null
        s.page = 1
      })
      await loadDBs()
      await loadKeys(undefined, { page: 1 })
    } catch (err) {
      if (disposed) return
      setState((s) => {
        s.flushBusy = false
        s.flushError = errText(err)
      })
    }
  }

  // ── 服务端配置（三个白名单参数） ────────────────────────────────────
  async function loadServerConfig(instance?: string, keepNotice = false): Promise<void> {
    const name = instance ?? state.selected
    if (!name) return
    const gen = ++cfgGen
    setState((s) => {
      s.cfg = null
      s.cfgDraft = null
      s.cfgError = ''
      if (!keepNotice) s.cfgNotice = ''
    })
    try {
      const data = await invokeRedis<ServerConfigResult>('serverConfig.get', { instance: name })
      if (!alive(name) || gen !== cfgGen) return
      setState((s) => {
        s.cfg = data
        s.cfgDraft = { ...data.config }
      })
    } catch (err) {
      if (!alive(name) || gen !== cfgGen) return
      setState((s) => { s.cfgError = errText(err) })
    }
  }

  function patchCfgDraft(field: keyof ServerConfig, value: string): void {
    setState((s) => {
      if (!s.cfgDraft) return
      s.cfgDraft[field] = value
    })
  }

  async function saveServerConfig(): Promise<void> {
    if (!state.selected || state.cfgBusy || !state.cfgDraft) return
    const name = state.selected
    const draft = { ...state.cfgDraft }
    setState((s) => {
      s.cfgNotice = ''
      s.cfgError = ''
    })
    if (!/^[0-9]+(kb|mb|gb)?$/i.test(draft.maxmemory.trim())) {
      setState((s) => { s.cfgError = 'maxmemory 格式不对：请填字节整数或 kb/mb/gb 后缀（0 表示不限制）' })
      return
    }
    if (!/^[0-9]+$/.test(draft.timeout.trim())) {
      setState((s) => { s.cfgError = 'timeout 无效：请填 0 或正整数秒' })
      return
    }
    setState((s) => { s.cfgBusy = true })
    try {
      const data = await invokeRedis<ServerConfigSetResult>('serverConfig.set', {
        instance: name,
        maxmemory: draft.maxmemory.trim(),
        maxmemory_policy: draft.maxmemory_policy,
        timeout: draft.timeout.trim(),
      })
      if (!alive(name)) return
      setState((s) => {
        s.cfgBusy = false
        s.cfg = { instance: data.instance, config: data.config }
        s.cfgDraft = { ...data.config }
        s.cfgNotice = `已保存：${(data.changed ?? []).join(' / ') || '无变化'}（已回读生效值）`
      })
      void loadOps()
    } catch (err) {
      if (!alive(name)) return
      setState((s) => {
        s.cfgBusy = false
        s.cfgError = errText(err)
      })
    }
  }

  // ── 连接设置弹窗 ───────────────────────────────────────────────────
  function openConfig(fromDiscovery: boolean): void {
    const svc = state.discovery
    setState((s) => {
      s.connOpen = true
      if (fromDiscovery && svc && svc.running) {
        s.connPrefill = { host: '127.0.0.1', port: String(svc.port || 6379) }
        s.connAutoKeys = { host: true, port: true }
        s.connAutoFocus = true
      } else {
        s.connPrefill = null
        s.connAutoKeys = null
        s.connAutoFocus = false
      }
    })
  }

  function closeConfig(): void {
    setState((s) => { s.connOpen = false })
  }

  async function configSaved(): Promise<void> {
    setState((s) => {
      s.autoPending = true
      s.autoNotice = null
    })
    await loadInstances(true)
  }

  function clearNotice(): void {
    setState((s) => { s.notice = null })
  }

  return {
    state,
    dispose,
    init,
    detect,
    reloadInstances,
    selectInstance,
    loadKeys,
    loadInfo,
    loadOps,
    selectDB,
    loadKeyDetail,
    loadStructuredValue,
    setPattern,
    setTypeFilter,
    setPageSize,
    runSearch,
    prevPage,
    nextPage,
    toggleChecked,
    toggleCheckAll,
    checkedKeys,
    askDelete,
    cancelDelete,
    confirmDelete,
    patchEditText,
    patchEditRow,
    addEditRow,
    removeEditRow,
    saveValue,
    runKeyTTL,
    runKeyPersist,
    runBgsave,
    setKeyMgrOp,
    setKeyMgrTarget,
    setKeyMgrDB,
    setKeyMgrCopyDB,
    setKeyMgrConfirm,
    runKeyManage,
    setSetKey,
    setSetType,
    setSetText,
    setSetTTL,
    runSet,
    setFlushConfirm,
    setFlushText,
    setFlushNote,
    runDBFlush,
    patchCfgDraft,
    saveServerConfig,
    openConfig,
    closeConfig,
    configSaved,
    clearNotice,
  }
}
