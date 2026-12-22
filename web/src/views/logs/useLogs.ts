// 日志视图的控制器：来源选择、尾部读取、搜索、跟随、分布聚合、占用、下载、切割与来源配置。
// 生命周期由 index.tsx 的 onSettled 管理：dispose() 清定时器并作废在途响应（不轮询、不留后台任务）。
import { createMemo, createSignal } from 'solid-js'
import {
  fetchPluginAvailability,
  fmtInt,
  levelOf,
  logsApi,
  plainError,
  triggerDownload,
} from './api'
import type {
  AggregateResult,
  ConfigGetResult,
  FollowResult,
  PluginAvailability,
  SearchMatch,
  SourceStatus,
  StatsResult,
  TailLine,
  UsageResult,
} from './api'
import { createLogsMaintenance } from './useLogsMaintenance'

/** 跟随间隔：用户主动开启后才存在的定时读取（非默认轮询）。 */
export const FOLLOW_INTERVAL_MS = 3000
/** 跟随最多保留的行数。 */
export const FOLLOW_MAX_LINES = 500
/** 搜索防抖。 */
const SEARCH_DEBOUNCE_MS = 300
/** 分布聚合防抖：快速切来源时只发最后一次。 */
const AGG_DEBOUNCE_MS = 100

/** 级别筛选：空串 = 全部。 */
export type LevelFilter = '' | 'error' | 'warn' | 'info'

/** 日志视图控制器（accessor 全部是 Solid signal，组件里调用即响应式）。 */
export function createLogsController() {
  const [availability, setAvailability] = createSignal<PluginAvailability>('unknown')
  const [initError, setInitError] = createSignal('')

  const [sources, setSources] = createSignal<SourceStatus[]>([])
  const [selected, setSelected] = createSignal('')
  const [lines, setLines] = createSignal(200)

  const [mode, setMode] = createSignal<'tail' | 'search'>('tail')
  const [entries, setEntries] = createSignal<TailLine[]>([])
  const [matches, setMatches] = createSignal<SearchMatch[]>([])
  const [stats, setStats] = createSignal<StatsResult | null>(null)
  const [aggregate, setAggregate] = createSignal<AggregateResult | null>(null)
  const [usage, setUsage] = createSignal<UsageResult | null>(null)
  const [usageError, setUsageError] = createSignal('')

  const [query, setQuery] = createSignal('')
  const [searchInput, setSearchInput] = createSignal('')
  const [total, setTotal] = createSignal(0)
  const [count, setCount] = createSignal(0)
  const [scanned, setScanned] = createSignal(0)
  const [position, setPosition] = createSignal(0)
  const [cursor, setCursor] = createSignal('')
  const [truncated, setTruncated] = createSignal(false)
  const [lineTruncated, setLineTruncated] = createSignal(false)

  const [levelFilter, setLevelFilter] = createSignal<LevelFilter>('')
  const [follow, setFollow] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [notice, setNotice] = createSignal('')
  const [error, setError] = createSignal('')
  const [chartMode, setChartMode] = createSignal<'source' | 'level'>('source')

  const [rotateOpen, setRotateOpen] = createSignal(false)
  const [rotateBusy, setRotateBusy] = createSignal(false)

  const [configOpen, setConfigOpen] = createSignal(false)
  const [configLoading, setConfigLoading] = createSignal(false)
  const [configSaving, setConfigSaving] = createSignal(false)
  const [configError, setConfigError] = createSignal('')
  const [config, setConfig] = createSignal<ConfigGetResult | null>(null)
  const [configText, setConfigText] = createSignal('')

  let disposed = false
  let generation = 0
  let streamSeq = 0
  let searchTimer: ReturnType<typeof setTimeout> | null = null
  let aggTimer: ReturnType<typeof setTimeout> | null = null
  let followTimer: ReturnType<typeof setInterval> | null = null
  let followBusy = false

  const clearSearchTimer = () => {
    if (searchTimer !== null) {
      clearTimeout(searchTimer)
      searchTimer = null
    }
  }
  const clearAggTimer = () => {
    if (aggTimer !== null) {
      clearTimeout(aggTimer)
      aggTimer = null
    }
  }
  const stopFollow = () => {
    setFollow(false)
    setCursor('')
    if (followTimer !== null) {
      clearInterval(followTimer)
      followTimer = null
    }
  }

  /** 插件可用性探测；就绪时并行读取来源与磁盘占用。 */
  async function init(): Promise<void> {
    setInitError('')
    try {
      const state = await fetchPluginAvailability('logs')
      if (disposed) return
      setAvailability(state)
      if (state !== 'ready') return
      await Promise.all([loadSources(), loadUsage()])
    } catch (err) {
      if (disposed) return
      setInitError(plainError(err, '插件状态读取失败'))
    }
  }

  /** logs.sources：来源清单；首次进入自动选第一个可读来源。 */
  async function loadSources(): Promise<void> {
    try {
      const data = await logsApi.sources()
      if (disposed) return
      setSources(data.sources ?? [])
      if (!selected() && sources().length > 0) {
        const pick = sources().find((item) => item.readable) ?? sources()[0]
        void selectSource(pick.name)
      }
    } catch (err) {
      if (disposed) return
      setError('来源读取失败：' + plainError(err, '来源读取失败'))
    }
  }

  /** 切换来源：重置全部派生态并重新拉 stats / tail / aggregate。 */
  function selectSource(name: string): void {
    if (!name) return
    stopFollow()
    clearSearchTimer()
    clearAggTimer()
    generation += 1
    streamSeq += 1
    setSelected(name)
    setMode('tail')
    setEntries([])
    setMatches([])
    setStats(null)
    setAggregate(null)
    setCount(0)
    setTotal(0)
    setScanned(0)
    setPosition(0)
    setCursor('')
    setQuery('')
    setSearchInput('')
    setTruncated(false)
    setLineTruncated(false)
    setLevelFilter('')
    setNotice('')
    setError('')
    void loadStats()
    void loadTail()
    void loadAggregate()
  }

  async function loadStats(): Promise<void> {
    const name = selected()
    if (!name) return
    const gen = generation
    try {
      const data = await logsApi.stats(name)
      if (disposed || gen !== generation) return
      setStats(data)
    } catch (err) {
      if (disposed || gen !== generation) return
      setError('统计读取失败：' + plainError(err, '统计读取失败'))
    }
  }

  async function loadTail(): Promise<void> {
    const name = selected()
    if (!name) return
    const gen = generation
    const seq = ++streamSeq
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const data = await logsApi.tail(name, lines())
      if (disposed || gen !== generation || seq !== streamSeq) return
      setMode('tail')
      setEntries(data.entries ?? [])
      setPosition(data.position ?? 0)
      setCount(data.count ?? 0)
      setScanned(data.scanned_bytes ?? 0)
      setTruncated(Boolean(data.truncated))
      setLineTruncated(Boolean(data.line_truncated))
    } catch (err) {
      if (disposed || gen !== generation || seq !== streamSeq) return
      setEntries([])
      setCount(0)
      setError('读取失败：' + plainError(err, '读取失败'))
    } finally {
      if (!disposed && gen === generation && seq === streamSeq) setBusy(false)
    }
  }

  async function loadSearch(): Promise<void> {
    const name = selected()
    const keyword = searchInput().trim()
    if (!name) return
    if (!keyword) {
      setQuery('')
      await loadTail()
      return
    }
    const gen = generation
    const seq = ++streamSeq
    setQuery(keyword)
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const data = await logsApi.search(name, keyword, 200)
      if (disposed || gen !== generation || seq !== streamSeq) return
      stopFollow()
      setMode('search')
      setMatches(data.matches ?? [])
      setTotal(data.total ?? 0)
      setCount(data.count ?? 0)
      setScanned(data.scanned_bytes ?? 0)
      setTruncated(Boolean(data.truncated))
      setLineTruncated(false)
      setNotice(data.note ?? '')
    } catch (err) {
      if (disposed || gen !== generation || seq !== streamSeq) return
      setMatches([])
      setCount(0)
      setTotal(0)
      setError('搜索失败：' + plainError(err, '搜索失败'))
    } finally {
      if (!disposed && gen === generation && seq === streamSeq) setBusy(false)
    }
  }

  /** 搜索输入：防抖 300ms，输入即搜；清空回到尾部。 */
  function onSearchInput(value: string): void {
    setSearchInput(value)
    clearSearchTimer()
    searchTimer = setTimeout(() => {
      searchTimer = null
      if (disposed) return
      if (searchInput().trim()) void loadSearch()
      else {
        setQuery('')
        void loadTail()
      }
    }, SEARCH_DEBOUNCE_MS)
  }

  /** 回车立即搜索（不等防抖）。 */
  function submitSearch(): void {
    clearSearchTimer()
    if (searchInput().trim()) void loadSearch()
  }

  /** 行数变化：搜索态重搜，尾部态重读。 */
  function changeLines(next: number): void {
    setLines(next)
    if (mode() === 'search' && query()) void loadSearch()
    else void loadTail()
  }

  /** 刷新：重读统计 + 当前模式数据。 */
  function refresh(): void {
    void loadStats()
    if (mode() === 'search' && query()) void loadSearch()
    else void loadTail()
  }

  /** 跟随开关：开启后每 3s 用服务端游标增量读取；页面隐藏时跳过本轮。 */
  function toggleFollow(): void {
    if (follow()) {
      stopFollow()
      return
    }
    if (!selected()) return
    if (mode() !== 'tail') {
      setQuery('')
      setSearchInput('')
      setMatches([])
      setMode('tail')
    }
    setFollow(true)
    setCursor('')
    void followTick()
    followTimer = setInterval(() => void followTick(), FOLLOW_INTERVAL_MS)
  }

  async function followTick(): Promise<void> {
    if (!follow() || disposed || followBusy || document.hidden) return
    const name = selected()
    if (!name) return
    followBusy = true
    const boot = !cursor()
    try {
      const data: FollowResult = await logsApi.follow(name, cursor(), FOLLOW_MAX_LINES)
      if (disposed || !follow() || selected() !== name) return
      setCursor(data.cursor ?? '')
      setPosition(data.position ?? 0)
      const fresh = data.entries ?? []
      if (data.reset) {
        setEntries(fresh.slice(-FOLLOW_MAX_LINES))
        setNotice('日志已轮转或被截断，已重新对齐到最新内容')
      } else if (!boot && fresh.length > 0) {
        setEntries((prev) => prev.concat(fresh).slice(-FOLLOW_MAX_LINES))
      } else if (boot && entries().length === 0 && fresh.length > 0) {
        setEntries(fresh.slice(-FOLLOW_MAX_LINES))
      }
      setCount(entries().length)
    } catch (err) {
      if (disposed || !follow() || selected() !== name) return
      setError('跟随读取失败：' + plainError(err, '跟随读取失败'))
      stopFollow()
    } finally {
      followBusy = false
    }
  }

  /** logs.aggregate：最近命中的来源 / 级别分布（100ms 防抖）。 */
  function loadAggregate(): void {
    const name = selected()
    if (!name) return
    clearAggTimer()
    aggTimer = setTimeout(async () => {
      aggTimer = null
      if (disposed || selected() !== name) return
      try {
        const data = await logsApi.aggregate(name)
        if (disposed || selected() !== name) return
        setAggregate(data)
      } catch {
        if (disposed || selected() !== name) return
        setAggregate(null)
      }
    }, AGG_DEBOUNCE_MS)
  }

  /** logs.usage：各来源磁盘占用；失败只降级为行内提示，不影响 tail/search。 */
  async function loadUsage(): Promise<void> {
    setUsageError('')
    try {
      const data = await logsApi.usage()
      if (disposed) return
      setUsage({ ...data, sources: data.sources ?? [] })
    } catch (err) {
      if (disposed) return
      setUsage({ sources: [], total_bytes: 0, over_count: 0 })
      setUsageError(plainError(err, '占用读取失败'))
    }
  }

  /** logs.download：整份导出并触发浏览器下载。 */
  async function download(): Promise<void> {
    const name = selected()
    if (!name || busy()) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const data = await logsApi.download(name)
      if (disposed || selected() !== name) return
      setNotice(triggerDownload(data))
    } catch (err) {
      if (disposed || selected() !== name) return
      setError('导出失败：' + plainError(err, '导出失败'))
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  /** logs.rotate（破坏性，先确认）：切割当前文件并保留最近 5 份。 */
  async function rotate(): Promise<void> {
    const name = selected()
    if (!name || rotateBusy()) return
    setRotateBusy(true)
    setError('')
    setNotice('')
    try {
      const data = await logsApi.rotate(name)
      if (disposed || selected() !== name) return
      const base = String(data.rotated_to ?? '').split('/').pop()
      setNotice(
        '已切割为 ' +
          (base || data.file || '新文件') +
          (data.removed && data.removed.length ? `，清理 ${data.removed.length} 份旧切割文件` : ''),
      )
      await loadSources()
      await loadStats()
      await loadTail()
    } catch (err) {
      if (disposed) return
      setError('切割失败：' + plainError(err, '切割失败'))
    } finally {
      setRotateBusy(false)
      setRotateOpen(false)
    }
  }

  /** logs.config.get：读取来源表单 schema 与当前值。 */
  async function openConfig(): Promise<void> {
    if (configOpen() || configLoading()) return
    setConfigOpen(true)
    setConfigLoading(true)
    setConfigError('')
    setConfig(null)
    try {
      const data = await logsApi.configGet()
      if (disposed) return
      setConfig(data)
      setConfigText((data.values?.sources ?? []).join('\n'))
    } catch (err) {
      if (disposed) return
      setConfigError(plainError(err, '设置读取失败'))
    } finally {
      setConfigLoading(false)
    }
  }

  /** logs.config.set：每行「名称=绝对路径」或「名称=journal」；保存即生效。 */
  async function saveConfig(): Promise<void> {
    if (configSaving()) return
    const rows = configText()
      .split('\n')
      .map((row) => row.trim())
      .filter((row) => row !== '')
    setConfigSaving(true)
    setConfigError('')
    try {
      await logsApi.configSet(rows)
      if (disposed) return
      setConfigOpen(false)
      stopFollow()
      setSelected('')
      setCursor('')
      setNotice('已保存并生效')
      await loadSources()
    } catch (err) {
      if (disposed) return
      setConfigError(plainError(err, '保存失败'))
    } finally {
      setConfigSaving(false)
    }
  }

  const passFilter = (item: { level?: string }) => !levelFilter() || levelOf(item) === levelFilter()

  const filteredTail = createMemo(() => entries().filter(passFilter))
  const filteredMatches = createMemo(() => matches().filter(passFilter))
  const totalLinesText = createMemo(() => {
    const data = stats()
    return data && data.lines !== null ? fmtInt(data.lines) : '≥' + fmtInt(Math.max(scanned(), 0))
  })
  const maintenance = createLogsMaintenance({
    selected,
    sources,
    notify: (message) => {
      setNotice(message)
      setError('')
    },
    fail: (message) => {
      setError(message)
      setNotice('')
    },
    refreshAll: async () => {
      await Promise.all([loadSources(), loadUsage()])
      if (selected()) {
        await loadStats()
        await loadTail()
      }
    },
  })

  /** 卸载清理：作废在途响应、清全部定时器（跟随 / 搜索防抖 / 聚合防抖）。 */
  function dispose(): void {
    disposed = true
    stopFollow()
    clearSearchTimer()
    clearAggTimer()
    maintenance.dispose()
  }

  return {
    availability,
    initError,
    sources,
    selected,
    lines,
    mode,
    entries,
    matches,
    stats,
    aggregate,
    usage,
    usageError,
    query,
    searchInput,
    total,
    count,
    scanned,
    position,
    cursor,
    truncated,
    lineTruncated,
    levelFilter,
    follow,
    busy,
    notice,
    error,
    chartMode,
    rotateOpen,
    rotateBusy,
    configOpen,
    configLoading,
    configSaving,
    configError,
    config,
    configText,
    filteredTail,
    filteredMatches,
    totalLinesText,
    init,
    loadSources,
    selectSource,
    setLines: changeLines,
    setLevelFilter,
    setChartMode,
    onSearchInput,
    submitSearch,
    refresh,
    toggleFollow,
    download,
    setRotateOpen,
    rotate,
    openConfig,
    setConfigOpen,
    setConfigText,
    saveConfig,
    loadUsage,
    ...maintenance,
    dispose,
  }
}

/** 控制器类型（组件 props 用）。 */
export type LogsController = ReturnType<typeof createLogsController>
