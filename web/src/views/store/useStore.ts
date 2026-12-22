// 商店视图的控制器：数据加载、筛选、安装 / 升级 / 启停 / 卸载、批量升级与预设一键安装。
// 视图组件只读这里的响应式状态并调用动作，不自己发请求。
import { createMemo, createSignal, createStore, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { createTaskTracker } from './progress'
import {
  PAGE_SIZE,
  T,
  cardState,
  cmpVer,
  disablePlugin,
  enablePlugin,
  fetchInstalledPlugins,
  fetchStorePlugins,
  fetchStorePresets,
  inCategory,
  installPlugin,
  NEXT_VIEW,
  refreshStore,
  uninstallPlugin,
} from './data'
import type {
  BatchMode,
  BatchResult,
  CardStatus,
  DialogState,
  InstalledPlugin,
  PresetResult,
  RunOutcome,
  StoreCardEntry,
  StoreController,
  StorePreset,
  StoreState,
  UpgradableItem,
} from './types'

/** 初始状态：每次挂载都是干净的一份（不在模块顶层共享）。 */
function initialState(): StoreState {
  return {
    plugins: [],
    presets: [],
    installed: {},
    loading: true,
    refreshing: false,
    indexError: null,
    presetError: null,
    installedError: null,
    requiresRestart: false,
    restartCode: '',
    notice: null,
    cat: 'all',
    scope: 'all',
    q: '',
    page: 1,
    status: {},
    busy: {},
    selected: {},
    notes: {},
    uninstallSupported: true,
    batch: { running: false, mode: 'all', total: 0, done: 0, current: '', results: [], message: '' },
    presetRun: null,
  }
}

/** 安装 / 升级动作的附加参数。 */
interface RunOptions {
  /** 覆盖已装同版本（重装 / 升级）。 */
  force?: boolean
  /** 本地包路径；给了就是离线安装。 */
  packagePath?: string
  /** 批量 / 预设流程内部调用（不因「另一个批量任务正在跑」而拒绝自己）。 */
  internal?: boolean
}

export function useStoreController(): StoreController {
  const [state, setState] = createStore<StoreState>(initialState())
  const [dialog, setDialogSignal] = createSignal<DialogState | null>(null)
  // SSE 不可用时，任务进行中每 2 秒刷新一次已装列表；空闲不轮询。
  const tracker = createTaskTracker(() => {
    void reloadInstalled(true)
  })

  // ===== 基础写入 =====

  function setDialog(next: DialogState | null): void {
    setDialogSignal(next)
  }

  function setNotice(tone: 'ok' | 'warn', text: string): void {
    setState((s) => {
      s.notice = { tone, text }
    })
  }

  function markRestart(err: ApiError): void {
    setState((s) => {
      s.requiresRestart = true
      s.restartCode = [err.code, err.message].filter(Boolean).join(' · ')
    })
  }

  function setStatus(id: string, status: CardStatus | null): void {
    setState((s) => {
      if (status) s.status[id] = status
      else delete s.status[id]
    })
  }

  function isBusy(id: string): boolean {
    return state.busy[id] === true
  }

  // ===== 数据加载 =====

  async function reloadPlugins(): Promise<void> {
    try {
      const list = await fetchStorePlugins()
      setState((s) => {
        s.plugins = list
        s.indexError = null
      })
    } catch (err) {
      const e = toApiError(err)
      setState((s) => {
        s.plugins = []
      })
      if (e.requiresRestart) markRestart(e)
      else
        setState((s) => {
          s.indexError = `商店索引读取失败：${e.message}`
        })
    }
  }

  async function reloadPresets(): Promise<void> {
    try {
      const list = await fetchStorePresets()
      setState((s) => {
        s.presets = list
        s.presetError = null
      })
    } catch (err) {
      const e = toApiError(err)
      setState((s) => {
        s.presets = []
      })
      if (e.requiresRestart) markRestart(e)
      else
        setState((s) => {
          s.presetError = `场景预设读取失败：${e.message}`
        })
    }
  }

  async function reloadInstalled(silent = false): Promise<Record<string, InstalledPlugin>> {
    try {
      const list = await fetchInstalledPlugins()
      const map: Record<string, InstalledPlugin> = {}
      for (const plugin of list) map[plugin.id] = plugin
      setState((s) => {
        s.installed = map
        s.installedError = null
      })
      return map
    } catch (err) {
      const e = toApiError(err)
      if (!silent)
        setState((s) => {
          s.installedError = `已安装插件读取失败：${e.message}`
        })
      return { ...state.installed }
    }
  }

  async function reloadAll(): Promise<void> {
    setState((s) => {
      s.loading = true
    })
    await Promise.all([reloadPlugins(), reloadPresets(), reloadInstalled(true)])
    setState((s) => {
      s.loading = false
    })
  }

  async function refreshIndex(): Promise<void> {
    if (state.refreshing) return
    setState((s) => {
      s.refreshing = true
    })
    try {
      const res = await refreshStore()
      await Promise.all([reloadPlugins(), reloadPresets()])
      setNotice('ok', res.message || `索引已刷新：${res.plugin_count} 个插件`)
    } catch (err) {
      const e = toApiError(err)
      if (e.requiresRestart) markRestart(e)
      else setNotice('warn', `索引刷新失败：${e.message}`)
    } finally {
      setState((s) => {
        s.refreshing = false
      })
    }
  }

  // ===== 派生数据 =====

  // 已安装但索引未收录的插件也要有卡片，否则「索引未收录」状态永远不可见。
  const cards = createMemo<StoreCardEntry[]>(() => {
    const list: StoreCardEntry[] = state.plugins.slice()
    const known = new Set(list.map((plugin) => plugin.id))
    for (const id of Object.keys(state.installed)) {
      if (known.has(id)) continue
      const installed = state.installed[id]
      list.push({
        id,
        name: installed.name || id,
        version: installed.version,
        depth_level: installed.depth_level || 'basic',
        lifecycle: installed.lifecycle || '',
        size_bytes: 0,
        sha256: '',
        download_url: '',
        requires_kore: '',
        depends_on: [],
        conflicts: [],
        scenario_tags: [],
        installedOnly: true,
      })
    }
    return list
  })

  const installedCount = createMemo(() => Object.keys(state.installed).length)

  // 可升级 = 索引版本严格高于已装版本（与卡片四态、顶部汇总同一口径）。
  const upgradable = createMemo<UpgradableItem[]>(() => {
    const out: UpgradableItem[] = []
    for (const plugin of cards()) {
      if (plugin.installedOnly) continue
      const installed = state.installed[plugin.id]
      if (installed && cardState(installed, plugin.version) === 'upgradable') {
        out.push({ plugin, installed })
      }
    }
    return out
  })

  const upgradableCount = createMemo(() => upgradable().length)

  const selectedCount = createMemo(
    () => upgradable().filter((item) => state.selected[item.plugin.id] === true).length,
  )

  const visible = createMemo<StoreCardEntry[]>(() => {
    const query = state.q.trim().toLowerCase()
    return cards().filter((plugin) => {
      const installed = state.installed[plugin.id]
      if (state.scope === 'installed' && !installed) return false
      if (state.scope === 'upgradable' && (!installed || cardState(installed, plugin.version) !== 'upgradable')) {
        return false
      }
      if (!inCategory(plugin, state.cat)) return false
      if (!query) return true
      const haystack = [plugin.id, plugin.name, ...(plugin.scenario_tags ?? [])].join(' ').toLowerCase()
      return haystack.includes(query)
    })
  })

  const pages = createMemo(() => Math.max(1, Math.ceil(visible().length / PAGE_SIZE)))
  const currentPage = createMemo(() => Math.min(Math.max(1, state.page), pages()))
  const pageItems = createMemo(() => {
    const start = (currentPage() - 1) * PAGE_SIZE
    return visible().slice(start, start + PAGE_SIZE)
  })

  // 失败 / 需重启项：按当前索引重新解析成可升级项；已升级成功或已下架的不再重试。
  const retryItems = createMemo<UpgradableItem[]>(() => {
    if (!state.batch.results.length) return []
    const byId = new Map<string, UpgradableItem>()
    for (const item of upgradable()) byId.set(item.plugin.id, item)
    const out: UpgradableItem[] = []
    const seen = new Set<string>()
    for (const result of state.batch.results) {
      if (result.state === 'ok' || seen.has(result.id)) continue
      const item = byId.get(result.id)
      if (item) {
        out.push(item)
        seen.add(result.id)
      }
    }
    return out
  })

  // ===== 筛选 =====

  function setQuery(q: string): void {
    setState((s) => {
      s.q = q
      s.page = 1
    })
  }

  function setCategory(cat: string): void {
    setState((s) => {
      s.cat = cat
      s.page = 1
    })
  }

  function setScope(scope: string): void {
    setState((s) => {
      s.scope = scope
      s.page = 1
    })
  }

  function goPage(delta: number): void {
    const next = Math.min(Math.max(1, currentPage() + delta), pages())
    setState((s) => {
      s.page = next
    })
  }

  function clearFilters(): void {
    setState((s) => {
      s.q = ''
      s.cat = 'all'
      s.scope = 'all'
      s.page = 1
    })
  }

  function dismissNotice(): void {
    setState((s) => {
      s.notice = null
    })
  }

  // ===== 安装 / 升级 =====

  /** 错误码 → 可执行的下一步（与旧商店同一口径）。 */
  function withNextStep(err: ApiError): string {
    const base = err.message || '请求未完成'
    switch (err.code) {
      case 'E_CONFLICT':
        return `${base} · 可先点「重装」再试`
      case 'E_UPSTREAM':
        return `${base} · 检查网络或镜像后重试`
      case 'E_UNAUTHORIZED':
        return `${base} · 索引刚更新时需重启 kored`
      default:
        return base
    }
  }

  async function runInstall(plugin: StoreCardEntry, options: RunOptions = {}): Promise<RunOutcome> {
    if (!options.internal && (state.batch.running || state.presetRun?.running)) {
      return { state: 'fail', message: '另一个批量任务正在进行，请等它结束后再试' }
    }
    if (isBusy(plugin.id)) return { state: 'fail', message: '该插件已有操作正在进行，请稍候' }
    setState((s) => {
      s.busy[plugin.id] = true
    })
    setStatus(plugin.id, {
      kind: 'busy',
      text: options.packagePath ? '正在从本地包安装…' : options.force ? '正在升级…' : '正在安装…',
    })
    const stop = tracker.begin(plugin.id, plugin.version)
    try {
      const res = await installPlugin({
        id: plugin.id,
        version: plugin.version,
        packagePath: options.packagePath,
        force: options.force,
      })
      if (res.state === 'failed') {
        const message = res.message || '安装失败'
        setStatus(plugin.id, { kind: 'fail', text: message })
        return { state: 'fail', message, enabled: res.enabled }
      }
      const from = res.previous_version ?? ''
      const verb =
        from && cmpVer(from, plugin.version) !== 0
          ? `已从 v${from} 升级到 v${plugin.version}`
          : options.force
            ? `已升级到 v${plugin.version}`
            : `已安装 v${plugin.version}`
      const reloadText = res.reload ? `（${res.reload}）` : ''
      const stale = res.stale_versions?.length
        ? ` · 旧版本文件仍占用磁盘：${res.stale_versions.map((v) => `data/plugins/${plugin.id}/${v}`).join('、')}`
        : ''
      if (res.enabled) {
        const next = NEXT_VIEW[plugin.id]
        setStatus(plugin.id, {
          kind: 'ok',
          text: `${verb}${reloadText} · 已启用${stale}`,
          action: next ? { type: 'link', href: next.href, label: next.label } : undefined,
        })
      } else {
        setStatus(plugin.id, {
          kind: 'note',
          text: `${verb}${reloadText} · 尚未启用${stale}`,
          hint: res.hint,
          action: { type: 'enable', pluginId: plugin.id, label: '立即启用' },
        })
      }
      return { state: 'ok', message: verb, enabled: res.enabled }
    } catch (err) {
      const e = toApiError(err)
      if (e.requiresRestart) {
        markRestart(e)
        setStatus(plugin.id, { kind: 'fail', text: '索引已更新，需重启 kored' })
        return { state: 'restart', message: '索引刚更新，需重启 kored 后才能继续' }
      }
      if (e.status === 401) {
        setStatus(plugin.id, { kind: 'fail', text: '登录已过期，请重新登录' })
        return { state: 'fail', message: '登录已过期，请重新登录' }
      }
      const message = withNextStep(e)
      setStatus(plugin.id, { kind: 'fail', text: `安装失败：${message}` })
      return { state: 'fail', message }
    } finally {
      stop()
      setState((s) => {
        s.busy[plugin.id] = false
      })
      await reloadInstalled(true)
    }
  }

  // 新装插件默认停用：安装成功后自动启用一次（旧商店行为）；失败给出原因与处理入口。
  async function autoEnableAfterInstall(plugin: StoreCardEntry): Promise<void> {
    const enabled = await enableNow(plugin.id)
    const next = NEXT_VIEW[plugin.id]
    if (enabled.state === 'ok') {
      setStatus(plugin.id, {
        kind: 'ok',
        text: '安装成功 · 已自动启用',
        action: next ? { type: 'link', href: next.href, label: next.label } : undefined,
      })
    } else {
      setStatus(plugin.id, {
        kind: 'fail',
        text: `安装成功，但启用失败：${enabled.message}`,
        action: { type: 'link', href: '#/store/plugins', label: '去插件管理处理' },
      })
    }
  }

  async function install(plugin: StoreCardEntry): Promise<void> {
    const outcome = await runInstall(plugin)
    if (outcome.state === 'fail' && /package_path/i.test(outcome.message)) {
      // 后端要求本地包路径时，直接把离线安装入口摆出来，不让用户自己猜。
      setStatus(plugin.id, { kind: 'note', text: '当前版本需从本地包安装' })
      setDialog({ kind: 'offline', plugin })
      return
    }
    if (outcome.state === 'ok' && outcome.enabled !== true) {
      await autoEnableAfterInstall(plugin)
    }
  }

  async function installOffline(plugin: StoreCardEntry, path: string): Promise<void> {
    setDialog(null)
    const outcome = await runInstall(plugin, { packagePath: path })
    if (outcome.state === 'ok' && outcome.enabled !== true) {
      await autoEnableAfterInstall(plugin)
    }
  }

  async function upgrade(plugin: StoreCardEntry): Promise<RunOutcome> {
    return runInstall(plugin, { force: true })
  }

  async function reinstall(plugin: StoreCardEntry): Promise<void> {
    await runInstall(plugin, { force: true })
  }

  // ===== 启用 / 停用 / 卸载 =====

  // 启用（不做并发前置检查）：安装 / 预设流程内部调用，调用点已完成上一个动作。
  async function enableNow(id: string): Promise<RunOutcome> {
    setState((s) => {
      s.busy[id] = true
    })
    setStatus(id, { kind: 'busy', text: '启用中…' })
    try {
      const res = await enablePlugin(id)
      setState((s) => {
        s.installed[id] = res
      })
      setStatus(id, { kind: 'ok', text: '已启用' })
      return { state: 'ok', message: '已启用', enabled: true }
    } catch (err) {
      const e = toApiError(err)
      const message = e.status === 401 ? '登录已过期，请重新登录' : e.message
      setStatus(id, { kind: 'fail', text: `启用失败：${message}` })
      return { state: 'fail', message }
    } finally {
      setState((s) => {
        s.busy[id] = false
      })
    }
  }

  async function enable(id: string): Promise<RunOutcome> {
    if (isBusy(id)) return { state: 'fail', message: '该插件已有操作正在进行，请稍候' }
    return enableNow(id)
  }

  async function disable(id: string): Promise<void> {
    if (isBusy(id)) return
    setState((s) => {
      s.busy[id] = true
    })
    setStatus(id, { kind: 'busy', text: '停用中…' })
    try {
      const res = await disablePlugin(id)
      setState((s) => {
        s.installed[id] = res
      })
      setStatus(id, { kind: 'note', text: '已停用（可随时再启用）' })
    } catch (err) {
      const e = toApiError(err)
      const message = e.status === 401 ? '登录已过期，请重新登录' : e.message
      setStatus(id, { kind: 'fail', text: `停用失败：${message}` })
    } finally {
      setState((s) => {
        s.busy[id] = false
      })
    }
  }

  async function uninstall(plugin: StoreCardEntry): Promise<void> {
    if (isBusy(plugin.id)) return
    setState((s) => {
      s.busy[plugin.id] = true
    })
    setStatus(plugin.id, { kind: 'busy', text: '卸载中…' })
    try {
      const res = await uninstallPlugin(plugin.id)
      if (res.already_absent) {
        setStatus(plugin.id, { kind: 'ok', text: T('store.uninstall.absent', '该插件已不在，列表已同步') })
      } else {
        setStatus(plugin.id, {
          kind: 'ok',
          text: T('store.uninstall.ok', '已卸载 {name}', { name: plugin.name || plugin.id }),
        })
      }
    } catch (err) {
      const e = toApiError(err)
      if (e.status === 404 || e.status === 405 || e.status === 501) {
        setState((s) => {
          s.uninstallSupported = false
        })
        setStatus(plugin.id, {
          kind: 'fail',
          text: T('store.uninstall.unsupported', '当前内核版本不支持卸载插件'),
        })
      } else if (e.status === 409) {
        setStatus(plugin.id, {
          kind: 'fail',
          text: T('store.uninstall.conflict', '插件停不下来，未做任何删除；请查看插件日志或稍后重试'),
        })
      } else if (e.status === 503) {
        setStatus(plugin.id, {
          kind: 'fail',
          text: T('store.uninstall.audit', '审计写入失败，操作已整体回滚，插件仍完好'),
        })
      } else if (e.status === 401) {
        setStatus(plugin.id, { kind: 'fail', text: '登录已过期，请重新登录' })
      } else {
        setStatus(plugin.id, { kind: 'fail', text: `卸载失败：${e.message}` })
      }
    } finally {
      setState((s) => {
        s.busy[plugin.id] = false
      })
      await reloadInstalled(true)
    }
  }

  // ===== 选择 / 批量升级 =====

  function toggleSelected(id: string): void {
    setState((s) => {
      s.selected[id] = s.selected[id] !== true
    })
  }

  function selectAll(checked: boolean): void {
    const next: Record<string, boolean> = {}
    if (checked) for (const item of upgradable()) next[item.plugin.id] = true
    setState((s) => {
      s.selected = next
    })
  }

  function toggleNote(id: string): void {
    setState((s) => {
      s.notes[id] = s.notes[id] !== true
    })
  }

  function requestBatch(mode: BatchMode): void {
    if (state.batch.running || state.presetRun?.running) return
    const items =
      mode === 'all'
        ? upgradable()
        : mode === 'selected'
          ? upgradable().filter((item) => state.selected[item.plugin.id] === true)
          : retryItems()
    if (!items.length) return
    setDialog({ kind: 'batch', mode, items })
  }

  async function startBatch(items: UpgradableItem[], mode: BatchMode): Promise<void> {
    if (!items.length || state.batch.running) return
    setDialog(null)
    setState((s) => {
      s.batch = { running: true, mode, total: items.length, done: 0, current: '', results: [], message: '' }
    })
    const results: BatchResult[] = []
    for (const item of items) {
      setState((s) => {
        s.batch.current = `${item.plugin.name || item.plugin.id}（v${item.installed.version} → v${item.plugin.version}）`
      })
      const outcome = await runInstall(item.plugin, { force: true, internal: true })
      const result: BatchResult = {
        id: item.plugin.id,
        name: item.plugin.name || item.plugin.id,
        from: item.installed.version,
        to: item.plugin.version,
        state: outcome.state === 'ok' ? 'ok' : outcome.state === 'restart' ? 'restart' : 'fail',
        message: outcome.message,
      }
      results.push(result)
      setState((s) => {
        s.batch.done += 1
        s.batch.results.push(result)
      })
      // 需重启 kored 时继续跑只会连环失败：停下并如实报告剩余未执行。
      if (outcome.state === 'restart') break
    }
    const ok = results.filter((item) => item.state === 'ok').length
    const fail = results.filter((item) => item.state === 'fail').length
    const restart = results.filter((item) => item.state === 'restart').length
    const skipped = items.length - results.length
    const scopeLabel = mode === 'retry' ? '重试失败项' : mode === 'selected' ? '所选' : '全部'
    const message =
      `批量升级完成（${scopeLabel}）：成功 ${ok} 个` +
      (fail ? `，失败 ${fail} 个` : '') +
      (restart ? `，需重启 kored ${restart} 个` : '') +
      (skipped ? `，未执行 ${skipped} 个` : '')
    setState((s) => {
      s.batch.running = false
      s.batch.current = ''
      s.batch.message = message
      s.selected = {}
    })
  }

  function clearBatchResults(): void {
    setState((s) => {
      s.batch.results = []
      s.batch.message = ''
      s.batch.done = 0
      s.batch.total = 0
    })
  }

  // ===== 预设一键安装 =====

  async function startPreset(preset: StorePreset): Promise<void> {
    if (state.presetRun?.running || state.batch.running) return
    setDialog(null)
    const plugins = preset.plugins ?? []
    setState((s) => {
      s.presetRun = {
        presetId: preset.id,
        name: preset.name || preset.id,
        running: true,
        total: plugins.length,
        done: 0,
        current: '',
        results: [],
        message: '',
      }
    })
    const results: PresetResult[] = []
    for (const item of plugins) {
      const entry = state.plugins.find((plugin) => plugin.id === item.id)
      const name = entry?.name || item.id
      setState((s) => {
        if (s.presetRun) s.presetRun.current = `${name} v${item.version}`
      })
      if (!entry) {
        const result: PresetResult = {
          id: item.id,
          name,
          version: item.version,
          state: 'fail',
          message: '商店索引未收录该插件',
        }
        results.push(result)
        setState((s) => {
          if (!s.presetRun) return
          s.presetRun.done += 1
          s.presetRun.results.push(result)
        })
        continue
      }
      const target: StoreCardEntry = { ...entry, version: item.version }
      const installed = state.installed[item.id]
      let outcome: RunOutcome
      if (installed && cmpVer(installed.version, item.version) >= 0) {
        // 已装同版本或更高版本：不降级，直接视为完成。
        outcome = {
          state: 'ok',
          message:
            cmpVer(installed.version, item.version) > 0
              ? `已装 v${installed.version}，高于预设 v${item.version}，跳过`
              : '已是目标版本',
          enabled: installed.enabled,
        }
      } else {
        outcome = await runInstall(target, { force: installed !== undefined, internal: true })
      }
      let ok = outcome.state === 'ok'
      let message = outcome.message
      if (ok && item.desired === 'enabled' && !outcome.enabled) {
        const enabled = await enableNow(item.id)
        if (enabled.state === 'ok') message = `${message} · 已启用`
        else {
          ok = false
          message = `已安装，但启用失败：${enabled.message}`
        }
      }
      const result: PresetResult = { id: item.id, name, version: item.version, state: ok ? 'ok' : 'fail', message }
      results.push(result)
      setState((s) => {
        if (!s.presetRun) return
        s.presetRun.done += 1
        s.presetRun.results.push(result)
      })
      if (outcome.state === 'restart') break
    }
    const ok = results.filter((item) => item.state === 'ok').length
    const fail = results.length - ok
    const skipped = plugins.length - results.length
    setState((s) => {
      if (!s.presetRun) return
      s.presetRun.running = false
      s.presetRun.current = ''
      s.presetRun.message =
        `预设「${preset.name || preset.id}」处理完成：成功 ${ok} 个` +
        (fail ? `，失败 ${fail} 个` : '') +
        (skipped ? `，未执行 ${skipped} 个` : '')
    })
  }

  function clearPresetRun(): void {
    setState((s) => {
      s.presetRun = null
    })
  }

  // ===== 状态查询 =====

  function statusFor(plugin: StoreCardEntry): CardStatus | null {
    const running = tracker.progress[`${plugin.id}@${plugin.version}`]
    if (running) return { kind: 'busy', text: tracker.label(plugin.id, plugin.version) }
    return state.status[plugin.id] ?? null
  }

  // 首次渲染后加载一次；SSE / 轮询的生命周期由 createTaskTracker 自己清理。
  onSettled(() => {
    void reloadAll()
  })

  return {
    state,
    cards,
    visible,
    pages,
    currentPage,
    pageItems,
    upgradable,
    upgradableCount,
    installedCount,
    selectedCount,
    retryItems,
    polling: tracker.polling,
    setQuery,
    setCategory,
    setScope,
    goPage,
    clearFilters,
    reloadAll,
    refreshIndex,
    reloadInstalled,
    dismissNotice,
    statusFor,
    isBusy,
    install,
    installOffline,
    upgrade,
    reinstall,
    enable,
    disable,
    uninstall,
    toggleSelected,
    selectAll,
    toggleNote,
    requestBatch,
    startBatch,
    startPreset,
    clearBatchResults,
    clearPresetRun,
    dialog,
    setDialog,
  }
}
