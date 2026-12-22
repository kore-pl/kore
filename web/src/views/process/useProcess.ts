// 进程视图控制器：列表 / 排序 / 过滤 / 分页、系统趋势、详情抽屉（详情、进程树、端口、守护建议、
// 结束、优先级调整）与全系统只读工具（端口、进程树）。
// 原则：进入视图才请求；不轮询；切换 / 关闭抽屉即作废在途响应；dispose() 清定时器。
import { createMemo, createSignal } from 'solid-js'
import { errInfo, fetchPluginAvailability, processApi } from './api'
import type {
  ChartPoint,
  DetailResult,
  ErrInfo,
  HistoryResult,
  KillResult,
  KillSignal,
  ListResult,
  PluginAvailability,
  PortsResult,
  ProcessEntry,
  ReniceResult,
  SortKey,
  TreeResult,
  TrendResult,
  WatchdogResult,
} from './api'

/** 列表一次渲染 20 行，之后每次「加载更多」+20。 */
export const PAGE_SIZE = 20
/** 接口单次最多返回 500 条。 */
export const FETCH_LIMIT = 500

/** 优先级预设（后端只收 0..19，数字越小优先级越高）。 */
export const NICE_PRESETS: { key: string; label: string; value: number }[] = [
  { key: 'high', label: '高（nice 0）', value: 0 },
  { key: 'normal', label: '普通（nice 10）', value: 10 },
  { key: 'low', label: '低（nice 19）', value: 19 },
]

/** 进程视图控制器。 */
export function createProcessController() {
  const [availability, setAvailability] = createSignal<PluginAvailability>('unknown')
  const [initError, setInitError] = createSignal('')

  const [items, setItems] = createSignal<ProcessEntry[]>([])
  const [total, setTotal] = createSignal(0)
  const [sort, setSort] = createSignal<SortKey>('cpu')
  const [query, setQuery] = createSignal('')
  const [shown, setShown] = createSignal(PAGE_SIZE)
  const [loading, setLoading] = createSignal(false)
  const [loadError, setLoadError] = createSignal<ErrInfo | null>(null)
  const [firstSample, setFirstSample] = createSignal(false)
  const [cpuNote, setCpuNote] = createSignal('')

  const [history, setHistory] = createSignal<HistoryResult | null>(null)
  const [historyNote, setHistoryNote] = createSignal('')

  const [drawerOpen, setDrawerOpen] = createSignal(false)
  const [detailPid, setDetailPid] = createSignal(0)
  const [detail, setDetail] = createSignal<DetailResult | null>(null)
  const [detailError, setDetailError] = createSignal<ErrInfo | null>(null)

  const [confirmKill, setConfirmKill] = createSignal(false)
  const [signal, setSignal] = createSignal<KillSignal>('TERM')
  const [killBusy, setKillBusy] = createSignal(false)
  const [killResult, setKillResult] = createSignal<KillResult | null>(null)
  const [killError, setKillError] = createSignal('')

  const [reniceOpen, setReniceOpen] = createSignal(false)
  const [renicePreset, setRenicePreset] = createSignal('normal')
  const [reniceCustom, setReniceCustom] = createSignal('')
  const [reniceBusy, setReniceBusy] = createSignal(false)
  const [reniceResult, setReniceResult] = createSignal<ReniceResult | null>(null)
  const [reniceError, setReniceError] = createSignal('')

  const [treeOpen, setTreeOpen] = createSignal(false)
  const [tree, setTree] = createSignal<TreeResult | null>(null)
  const [treeError, setTreeError] = createSignal('')
  const [portsOpen, setPortsOpen] = createSignal(false)
  const [ports, setPorts] = createSignal<PortsResult | null>(null)
  const [portsError, setPortsError] = createSignal('')
  const [wdOpen, setWdOpen] = createSignal(false)
  const [wd, setWd] = createSignal<WatchdogResult | null>(null)
  const [wdError, setWdError] = createSignal('')

  const [trend, setTrend] = createSignal<TrendResult | null>(null)
  const [trendHint, setTrendHint] = createSignal('')

  const [globalPortsOpen, setGlobalPortsOpen] = createSignal(false)
  const [globalPorts, setGlobalPorts] = createSignal<PortsResult | null>(null)
  const [globalPortsError, setGlobalPortsError] = createSignal('')
  const [globalPortsQuery, setGlobalPortsQuery] = createSignal('')
  const [globalTreeOpen, setGlobalTreeOpen] = createSignal(false)
  const [globalTree, setGlobalTree] = createSignal<TreeResult | null>(null)
  const [globalTreeError, setGlobalTreeError] = createSignal('')

  let disposed = false
  let listGen = 0
  let detailGen = 0
  let refreshTimer: ReturnType<typeof setTimeout> | null = null

  const later = (fn: () => void, ms: number) => {
    if (refreshTimer !== null) clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => {
      refreshTimer = null
      if (!disposed) fn()
    }, ms)
  }

  /** 探测插件可用性；就绪才发业务请求。 */
  async function init(): Promise<void> {
    setInitError('')
    try {
      const state = await fetchPluginAvailability('process')
      if (disposed) return
      setAvailability(state)
      if (state === 'ready') await load()
    } catch (err) {
      if (!disposed) setInitError(errInfo(err).message)
    }
  }

  /** process.list：按后端排序取前 500 条，再做本地过滤 / 分页；同时拉系统趋势。 */
  async function load(): Promise<void> {
    const gen = ++listGen
    setLoading(true)
    setLoadError(null)
    try {
      const data: ListResult = await processApi.list(sort(), FETCH_LIMIT)
      if (disposed || gen !== listGen) return
      setItems(data.items ?? [])
      setTotal(data.total ?? 0)
      setFirstSample(Boolean(data.first_sample))
      setCpuNote(data.cpu_note ?? '')
      setShown(PAGE_SIZE)
      void loadHistory()
    } catch (err) {
      if (disposed || gen !== listGen) return
      setItems([])
      setTotal(0)
      setLoadError(errInfo(err))
    } finally {
      if (!disposed && gen === listGen) setLoading(false)
    }
  }

  /** process.history：只在进程页内按需拉取，失败只影响趋势面板。 */
  async function loadHistory(): Promise<void> {
    try {
      const data = await processApi.history()
      if (disposed) return
      setHistory(data)
      setHistoryNote(data.note ?? '')
    } catch (err) {
      if (disposed) return
      setHistoryNote(errInfo(err).message)
    }
  }

  /** 排序：同列不重复请求。 */
  function changeSort(next: SortKey): void {
    if (sort() === next) return
    setSort(next)
    void load()
  }

  /** 过滤：本地过滤名称 / 命令行，重置分页。 */
  function changeQuery(value: string): void {
    setQuery(value)
    setShown(PAGE_SIZE)
  }

  /** 加载更多（接口最多 500 条，到上限后如实提示剩余未返回）。 */
  function loadMore(): void {
    setShown((prev) => Math.min(prev + PAGE_SIZE, rows().length))
  }

  const rows = createMemo(() => {
    const needle = query().trim().toLowerCase()
    if (!needle) return items()
    return items().filter(
      (item) =>
        (item.name ?? '').toLowerCase().includes(needle) ||
        (item.cmdline ?? '').toLowerCase().includes(needle),
    )
  })
  const displayTotal = createMemo(() => (query().trim() ? rows().length : total() || rows().length))
  const visibleRows = createMemo(() => rows().slice(0, shown()))

  /** 抽屉打开时重置全部子面板状态（避免上一个进程的数据残留）。 */
  function resetDetailSections(): void {
    setConfirmKill(false)
    setSignal('TERM')
    setKillBusy(false)
    setKillResult(null)
    setKillError('')
    setReniceOpen(false)
    setRenicePreset('normal')
    setReniceCustom('')
    setReniceBusy(false)
    setReniceResult(null)
    setReniceError('')
    setTreeOpen(false)
    setTree(null)
    setTreeError('')
    setPortsOpen(false)
    setPorts(null)
    setPortsError('')
    setWdOpen(false)
    setWd(null)
    setWdError('')
    setTrend(null)
    setTrendHint('')
  }

  /** 打开进程详情：先占位，再拉 detail 与单进程趋势。 */
  function openDetail(pid: number): void {
    if (!pid) return
    detailGen += 1
    const gen = detailGen
    resetDetailSections()
    setDetailPid(pid)
    setDetail(null)
    setDetailError(null)
    setDrawerOpen(true)
    void loadTrend(pid, gen)
    void (async () => {
      try {
        const data = await processApi.detail(pid)
        if (disposed || gen !== detailGen) return
        setDetail(data)
      } catch (err) {
        if (disposed || gen !== detailGen) return
        setDetailError(errInfo(err))
      }
    })()
  }

  /** 关闭抽屉：作废在途详情响应，清子面板。 */
  function closeDetail(): void {
    detailGen += 1
    setDrawerOpen(false)
    setDetailPid(0)
    setDetail(null)
    setDetailError(null)
    resetDetailSections()
  }

  /** process.trend：单进程资源趋势；采样不足时按后端 hint 提示，不画空图。 */
  async function loadTrend(pid: number, gen: number): Promise<void> {
    setTrendHint('正在读取进程资源趋势…')
    try {
      const data = await processApi.trend(pid, 60)
      if (disposed || gen !== detailGen) return
      setTrend(data)
      setTrendHint(data.insufficient_data ? (data.hint ?? '采样点不足，稍后再试') : '')
    } catch (err) {
      if (disposed || gen !== detailGen) return
      setTrendHint(errInfo(err).message)
    }
  }

  /** process.tree：详情内以该 pid 为根；节点只有 pid/ppid/name/depth/children_count。 */
  async function loadTree(pid: number): Promise<void> {
    if (treeOpen()) {
      setTreeOpen(false)
      setTree(null)
      setTreeError('')
      return
    }
    setTreeOpen(true)
    setTree(null)
    setTreeError('')
    try {
      const data = await processApi.tree(pid)
      if (disposed || detailPid() !== pid) return
      setTree(data)
    } catch (err) {
      if (disposed || detailPid() !== pid) return
      setTreeError(errInfo(err).message)
    }
  }

  /** process.ports：详情内按 pid 查监听端口。 */
  async function loadPorts(pid: number): Promise<void> {
    if (portsOpen()) {
      setPortsOpen(false)
      return
    }
    setPortsOpen(true)
    setPorts(null)
    setPortsError('')
    try {
      const data = await processApi.ports(pid)
      if (disposed || detailPid() !== pid) return
      setPorts(data)
    } catch (err) {
      if (disposed || detailPid() !== pid) return
      setPortsError(errInfo(err).message)
    }
  }

  /** process.watchdog.suggest：生成可复制的 systemd 建议（只生成文本，不写文件、不起服务）。 */
  async function loadWatchdog(pid: number, name: string): Promise<void> {
    if (wdOpen()) {
      setWdOpen(false)
      return
    }
    setWdOpen(true)
    setWd(null)
    setWdError('')
    try {
      const data = await processApi.watchdogSuggest(pid, name)
      if (disposed || detailPid() !== pid) return
      setWd(data)
    } catch (err) {
      if (disposed || detailPid() !== pid) return
      setWdError(errInfo(err).message)
    }
  }

  /** 优先级取值：自定义框优先，其次预设；越界在提交前拦下。 */
  function reniceValue(): number | null {
    const custom = reniceCustom().trim()
    if (custom !== '') {
      const value = Number.parseInt(custom, 10)
      if (Number.isNaN(value) || value < 0 || value > 19) return null
      return value
    }
    return NICE_PRESETS.find((preset) => preset.key === renicePreset())?.value ?? 10
  }

  /** process.renice：confirm + name 防 PID 复用；提权（调小 nice）由后端判 E_NEED_ROOT。 */
  async function doRenice(): Promise<void> {
    const target = detail()
    if (!target || reniceBusy()) return
    const gen = detailGen
    const value = reniceValue()
    if (value === null) {
      setReniceError('优先级没改成。怎么办：自定义优先级填 0–19 的整数（数字越小优先级越高）。')
      return
    }
    setReniceBusy(true)
    setReniceError('')
    setReniceResult(null)
    try {
      const data = await processApi.renice(target.pid, value, target.name)
      if (disposed || gen !== detailGen) return
      setReniceResult(data)
      later(() => void load(), 400)
    } catch (err) {
      if (disposed || gen !== detailGen) return
      const info = errInfo(err)
      setReniceError(info.hint ? `${info.message}（${info.hint}）` : info.message)
    } finally {
      setReniceBusy(false)
    }
  }

  /** process.kill：confirm + name 防 PID 复用；SIGKILL 另带 force。 */
  async function doKill(): Promise<void> {
    const target = detail()
    if (!target || killBusy()) return
    const gen = detailGen
    setKillBusy(true)
    setKillError('')
    setKillResult(null)
    try {
      const data = await processApi.kill(target.pid, signal(), target.name)
      if (disposed || gen !== detailGen) return
      setConfirmKill(false)
      setKillResult(data)
      if (!data.still_alive) later(() => void load(), 500)
    } catch (err) {
      if (disposed || gen !== detailGen) return
      const info = errInfo(err)
      setKillError(info.hint ? `${info.message}（${info.hint}）` : info.message)
    } finally {
      setKillBusy(false)
    }
  }

  /** 全系统端口：缺省 pid = 扫描全部进程（谁占了 8080）。 */
  async function toggleGlobalPorts(): Promise<void> {
    if (globalPortsOpen()) {
      setGlobalPortsOpen(false)
      return
    }
    setGlobalPortsOpen(true)
    if (globalPorts() || disposed) return
    await loadGlobalPorts()
  }

  async function loadGlobalPorts(): Promise<void> {
    setGlobalPortsError('')
    try {
      const data = await processApi.ports()
      if (disposed) return
      setGlobalPorts(data)
    } catch (err) {
      if (!disposed) setGlobalPortsError(errInfo(err).message)
    }
  }

  /** 全系统进程树：缺省 root = 全系统森林。 */
  async function toggleGlobalTree(): Promise<void> {
    if (globalTreeOpen()) {
      setGlobalTreeOpen(false)
      return
    }
    setGlobalTreeOpen(true)
    if (globalTree() || disposed) return
    await loadGlobalTree()
  }

  async function loadGlobalTree(): Promise<void> {
    setGlobalTreeError('')
    try {
      const data = await processApi.tree()
      if (disposed) return
      setGlobalTree(data)
    } catch (err) {
      if (!disposed) setGlobalTreeError(errInfo(err).message)
    }
  }

  const historyCpu = createMemo<ChartPoint[]>(() =>
    (history()?.points ?? []).map((point) => ({ t: point.t, value: point.cpu_percent })),
  )
  const historyMem = createMemo<ChartPoint[]>(() =>
    (history()?.points ?? []).map((point) => ({ t: point.t, value: point.mem_used_kib / 1024 })),
  )
  const trendCpu = createMemo<ChartPoint[]>(() =>
    (trend()?.points ?? []).map((point) => ({ t: point.t, value: point.cpu_percent })),
  )
  const trendMem = createMemo<ChartPoint[]>(() =>
    (trend()?.points ?? []).map((point) => ({ t: point.t, value: point.rss_kib / 1024 })),
  )

  function dispose(): void {
    disposed = true
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer)
      refreshTimer = null
    }
  }

  return {
    availability,
    initError,
    items,
    total,
    sort,
    query,
    shown,
    loading,
    loadError,
    firstSample,
    cpuNote,
    history,
    historyNote,
    drawerOpen,
    detailPid,
    detail,
    detailError,
    confirmKill,
    setConfirmKill,
    signal,
    setSignal,
    killBusy,
    killResult,
    killError,
    reniceOpen,
    setReniceOpen,
    renicePreset,
    setRenicePreset,
    reniceCustom,
    setReniceCustom,
    reniceBusy,
    reniceResult,
    reniceError,
    treeOpen,
    tree,
    treeError,
    portsOpen,
    ports,
    portsError,
    wdOpen,
    wd,
    wdError,
    trend,
    trendHint,
    globalPortsOpen,
    globalPorts,
    globalPortsError,
    globalPortsQuery,
    setGlobalPortsQuery,
    globalTreeOpen,
    globalTree,
    globalTreeError,
    rows,
    displayTotal,
    visibleRows,
    historyCpu,
    historyMem,
    trendCpu,
    trendMem,
    init,
    load,
    changeSort,
    changeQuery,
    loadMore,
    openDetail,
    closeDetail,
    loadTree,
    loadPorts,
    loadWatchdog,
    doKill,
    doRenice,
    reniceValue,
    toggleGlobalPorts,
    loadGlobalPorts,
    toggleGlobalTree,
    loadGlobalTree,
    dispose,
  }
}

/** 控制器类型（组件 props 用）。 */
export type ProcessController = ReturnType<typeof createProcessController>
