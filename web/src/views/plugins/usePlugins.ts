// 已装插件管理的控制器：列表加载、启停、卸载、升级（单条 / 一键 / 批量）、ping、设置入口。
// 视图组件只读这里的响应式状态并调用动作，不自己发请求。
//
// 生命周期与清理约定（Solid 2.0）：
// - 请求都在本组件 owner 内发起，卸载时统一 abort（onSettled 返回清理函数）；
// - 不轮询：只在挂载、手动刷新、操作完成后重新拉取列表（G-19）；
// - 异步回写前先判 disposed，避免卸载后写已销毁的作用域。
import { createMemo, createSignal, createStore, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import {
  disablePlugin,
  enablePlugin,
  fetchPlugins,
  humanError,
  installPlugin,
  isStaleVersionFailure,
  isUnsupportedUninstall,
  indexVersionFrom,
  pingPlugin,
  pluginById,
  pluginCounts,
  refreshStoreIndex,
  staleFailText,
  uninstallPlugin,
  upgradeFailLine,
  upgradeState,
  formatResult,
  cmpVer,
  toErrorLike,
} from './data'
import type {
  ConfirmRequest,
  ErrorLike,
  LoadOptions,
  Notice,
  PluginStatus,
  PluginsController,
  PluginsState,
  UpgradeOutcome,
} from './types'

/** 行内操作名（与 busy 表的值一致）。 */
type BusyAction = 'enable' | 'disable' | 'uninstall' | 'upgrade' | 'ping'

/** 索引刷新 + 列表重读的结果。 */
interface RefreshOutcome {
  ok: boolean
  /** 索引刷新是否成功（失败时仍尝试重读列表）。 */
  indexOk: boolean
  error?: ErrorLike
}


function initialUpgrade(): PluginsState['upgrade'] {
  return {
    running: false,
    done: 0,
    total: 0,
    failed: [],
    skipped: 0,
    retried: 0,
    message: '',
    status: '',
  }
}

/** 初始状态：每次挂载都是干净的一份（不在模块顶层共享）。 */
function initialState(): PluginsState {
  return {
    plugins: [],
    loading: true,
    loaded: false,
    error: null,
    notice: null,
    picked: {},
    detail: {},
    ping: {},
    busy: {},
    uninstallSupported: undefined,
    upgrade: initialUpgrade(),
    batchStatus: '',
    refreshing: false,
  }
}

/** 刷新失败文案：优先后端原文。 */
function refreshFailText(outcome: RefreshOutcome): string {
  if (outcome.error) {
    if (outcome.error.status === 401) return '登录已过期，请重新登录'
    return outcome.error.message
  }
  return '插件列表不可用'
}

export function usePluginsController(): PluginsController {
  const [state, setState] = createStore<PluginsState>(initialState())
  const [configFor, setConfigFor] = createSignal<PluginStatus | null>(null)
  const [confirmRequest, setConfirmRequest] = createSignal<ConfirmRequest | null>(null)
  const [confirmBusy, setConfirmBusy] = createSignal(false)

  let disposed = false
  let loadSeq = 0
  let uninstallProbing = false
  let refreshInFlight: Promise<RefreshOutcome> | null = null
  const inflight = new Set<AbortController>()

  /** 发起一个可被卸载中止的请求。 */
  function withSignal<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    inflight.add(controller)
    return run(controller.signal).finally(() => {
      inflight.delete(controller)
    })
  }

  function setBusy(id: string, action: BusyAction | null): void {
    if (disposed) return
    setState((s) => {
      if (action) s.busy[id] = action
      else delete s.busy[id]
    })
  }

  function setNotice(notice: Notice | null): void {
    if (disposed) return
    setState((s) => {
      s.notice = notice
    })
  }

  // ===== 列表 =====

  /** 拉取已装插件列表；quiet 时不动骨架、不清空现有数据。 */
  async function load(options: LoadOptions = {}): Promise<void> {
    const seq = (loadSeq += 1)
    if (!options.quiet) {
      setState((s) => {
        s.loading = !s.loaded
        s.refreshing = s.loaded
      })
    }
    try {
      const list = await withSignal((signal) => fetchPlugins(signal))
      if (disposed || seq !== loadSeq) return
      setState((s) => {
        s.plugins = list
        s.loaded = true
        s.error = null
        // 清掉已不在列表里的勾选 / 展开态，避免幽灵项。
        const live: Record<string, boolean> = {}
        for (const plugin of list) live[plugin.id] = true
        for (const id of Object.keys(s.picked)) if (!live[id]) delete s.picked[id]
        for (const id of Object.keys(s.detail)) if (!live[id]) delete s.detail[id]
      })
      if (state.uninstallSupported === undefined) void probeUninstall()
    } catch (err) {
      if (disposed || seq !== loadSeq) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      // 已有数据时保留旧列表，只提示这次刷新失败；首次加载才占满整页错误态。
      if (state.loaded) setNotice({ tone: 'error', text: apiError.message })
      else
        setState((s) => {
          s.error = toErrorLike(err)
        })
    } finally {
      if (!disposed && seq === loadSeq) {
        setState((s) => {
          s.loading = false
          s.refreshing = false
        })
      }
    }
  }

  /**
   * 一次性探测卸载能力（无定时器、无轮询）：用永不存在的 id 探 DELETE。
   * 老内核 404/405/501 → 之后所有卸载入口禁用；新内核回 200 already_absent，无副作用。
   */
  async function probeUninstall(): Promise<void> {
    if (uninstallProbing || state.uninstallSupported !== undefined) return
    uninstallProbing = true
    try {
      await withSignal((signal) => uninstallPlugin('kore-uninstall-probe', signal))
      if (!disposed) setState((s) => { s.uninstallSupported = true })
    } catch (err) {
      if (disposed) return
      // 其它错误（网络 / 401）保持未探测：下次进入或刷新再试，不臆断能力。
      if (isUnsupportedUninstall(err)) setState((s) => { s.uninstallSupported = false })
    } finally {
      uninstallProbing = false
    }
  }

  /** 把启停 / 安装回读的单插件视图并回列表。 */
  function upsertPlugin(updated: PluginStatus): void {
    if (disposed) return
    setState((s) => {
      const index = s.plugins.findIndex((plugin) => plugin.id === updated.id)
      if (index >= 0) s.plugins[index] = updated
      else s.plugins.push(updated)
    })
  }

  // ===== 启停 =====

  async function setEnabled(plugin: PluginStatus, enable: boolean): Promise<void> {
    if (state.busy[plugin.id] || state.upgrade.running) return
    setBusy(plugin.id, enable ? 'enable' : 'disable')
    try {
      const updated = await withSignal((signal) =>
        enable ? enablePlugin(plugin.id, signal) : disablePlugin(plugin.id, signal),
      )
      upsertPlugin(updated)
      setNotice({
        tone: 'ok',
        text: `${plugin.name || plugin.id} 已${enable ? '启用' : '停用'}`,
      })
    } catch (err) {
      if (disposed) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      const verb = enable ? '启用' : '停用'
      setNotice({
        tone: 'error',
        text: `插件 ${plugin.id} ${verb}失败：${humanError(err, 'lifecycle')}`,
      })
    } finally {
      setBusy(plugin.id, null)
    }
  }

  // ===== 卸载 =====

  async function uninstallOne(plugin: PluginStatus): Promise<void> {
    setBusy(plugin.id, 'uninstall')
    try {
      const outcome = await withSignal((signal) => uninstallPlugin(plugin.id, signal))
      if (disposed) return
      setState((s) => {
        s.plugins = s.plugins.filter((item) => item.id !== plugin.id)
        delete s.picked[plugin.id]
        delete s.detail[plugin.id]
        delete s.ping[plugin.id]
        s.notice = {
          tone: 'ok',
          text: outcome.already_absent
            ? '该插件已不在，列表已同步'
            : `已卸载 ${plugin.name || plugin.id}`,
        }
      })
    } catch (err) {
      if (disposed) return
      if (isUnsupportedUninstall(err)) {
        setState((s) => {
          s.uninstallSupported = false
          s.notice = { tone: 'error', text: '当前内核版本不支持卸载插件' }
        })
      } else {
        setNotice({ tone: 'error', text: humanError(err, 'uninstall') })
      }
    } finally {
      setBusy(plugin.id, null)
    }
  }

  // ===== 升级 =====

  /** 索引 + 插件列表刷新：POST /store/refresh 后重读 /plugins，让 latest_version 与索引同一时刻对齐。 */
  async function refreshStoreState(): Promise<RefreshOutcome> {
    if (refreshInFlight) return refreshInFlight
    const run = (async (): Promise<RefreshOutcome> => {
      let indexOk = false
      try {
        await withSignal((signal) => refreshStoreIndex(signal))
        indexOk = true
      } catch {
        // 索引刷新失败不阻断列表重读：可能只是索引暂时不可读，已装插件页仍应可用。
        indexOk = false
      }
      if (disposed) return { ok: false, indexOk }
      try {
        const list = await withSignal((signal) => fetchPlugins(signal))
        if (disposed) return { ok: false, indexOk }
        setState((s) => {
          s.plugins = list
        })
        return { ok: true, indexOk }
      } catch (err) {
        return { ok: false, indexOk, error: toErrorLike(err) }
      }
    })()
    refreshInFlight = run
    try {
      return await run
    } finally {
      refreshInFlight = null
    }
  }

  /** 当前可升级目标：以刷新后的最新列表为准，不用点击时的快照。 */
  function currentUpgradeTarget(id: string): string {
    const plugin = pluginById(state.plugins, id)
    if (!plugin || upgradeState(plugin) !== 'upgradable') return ''
    return String(plugin.latest_version || '')
  }

  /** 单个升级：download=true + force=true；后端保留 desired 并重载。 */
  async function runUpgrade(id: string, target: string): Promise<UpgradeOutcome> {
    try {
      await withSignal((signal) =>
        installPlugin({ id, version: target, download: true, force: true }, signal),
      )
      return { ok: true, message: `已升级到 v${target}` }
    } catch (err) {
      if (disposed) return { ok: false, code: 'E_ABORTED', raw: '', message: '请求已取消' }
      const apiError = toApiError(err)
      const raw = apiError.message
      let message = raw
      if (apiError.code === 'E_CONFLICT') message += '（可先点「重装」再试）'
      else if (apiError.code === 'E_UPSTREAM') message += '（检查网络或商店镜像后重试）'
      else if (apiError.code === 'E_UNAUTHORIZED') message += '（索引刚更新时需重启 kored）'
      return { ok: false, code: apiError.code, raw, message }
    }
  }

  /**
   * 升级单个插件：失败含索引版本漂移 / E_CONFLICT 时刷新一次，用最新版本重试一次；
   * 仍失败返回带最新版本与可操作下一步的文案。批量队列据此继续下一个，不中断。
   */
  async function upgradePluginWithRetry(id: string, target: string): Promise<UpgradeOutcome> {
    const first = await runUpgrade(id, target)
    if (first.ok || !isStaleVersionFailure(first)) return first

    await refreshStoreState()
    if (disposed) return { ok: false, code: 'E_ABORTED', raw: '', message: '请求已取消' }
    const fresh = pluginById(state.plugins, id)
    const freshLatest = fresh?.latest_version ? String(fresh.latest_version) : ''
    const installed = fresh?.version ? String(fresh.version) : ''
    const told = indexVersionFrom(first.raw)

    // 重试目标取「刷新后 latest_version」与「后端原文报的索引版本」里更高的那个。
    const seen: string[] = []
    if (freshLatest) seen.push(freshLatest)
    if (told && told !== freshLatest) seen.push(told)
    let retryTarget = ''
    for (const version of seen) {
      if (installed && cmpVer(version, installed) <= 0) continue
      if (!retryTarget || cmpVer(version, retryTarget) > 0) retryTarget = version
    }

    // 刷新后已是最新：目标版本已不在索引里，按完成处理，不重装同版本。
    if (!retryTarget && installed && (freshLatest || told)) {
      const latest = freshLatest || told
      return {
        ok: true,
        alreadyLatest: true,
        freshLatest: latest,
        message: `索引已刷新，v${installed} 已是最新，无需升级`,
      }
    }
    if (!retryTarget) {
      return { ok: false, code: first.code, raw: first.raw, message: staleFailText(first, '') }
    }
    if (retryTarget === String(target) && first.code !== 'E_CONFLICT') {
      return {
        ok: false,
        code: first.code,
        raw: first.raw,
        message: staleFailText(first, retryTarget, true),
      }
    }

    const again = await runUpgrade(id, retryTarget)
    if (again.ok) {
      return {
        ok: true,
        retried: true,
        freshLatest: retryTarget,
        message: `已升级到 v${retryTarget}（索引刷新后重试成功）`,
      }
    }
    return {
      ok: false,
      code: again.code,
      raw: again.raw,
      message: staleFailText(again, retryTarget),
    }
  }

  /** 一键全部升级：先刷新索引 + 列表并重算清单，再逐个串行升级，失败不中断队列。 */
  async function upgradeAllInner(): Promise<void> {
    if (state.upgrade.running) return
    setState((s) => {
      s.upgrade = { ...initialUpgrade(), running: true, status: '正在刷新索引与插件列表…' }
    })
    const refreshed = await refreshStoreState()
    if (disposed) return
    if (!refreshed.ok) {
      const text = `刷新插件列表失败，批量升级未开始：${refreshFailText(refreshed)}`
      setState((s) => {
        s.upgrade.running = false
        s.upgrade.message = text
        s.upgrade.status = ''
      })
      setNotice({ tone: 'error', text })
      return
    }
    const ids = state.plugins.filter((plugin) => upgradeState(plugin) === 'upgradable').map((p) => p.id)
    setState((s) => {
      s.upgrade.total = ids.length
    })
    if (!ids.length) {
      setState((s) => {
        s.upgrade.running = false
        s.upgrade.message = '索引已刷新：当前没有可升级的插件（全部已是最新）。'
        s.upgrade.status = ''
      })
      return
    }
    await runUpgradeQueue(ids, 'upgrade')
  }

  /** 批量升级勾选项：与「一键全部升级」同一口径，结果留在批量条里。 */
  async function upgradePickedInner(): Promise<void> {
    if (state.upgrade.running) return
    const picked = pickedIds()
    if (!picked.length) return
    setState((s) => {
      s.upgrade = { ...initialUpgrade(), running: true, status: '正在刷新索引与插件列表…' }
      s.batchStatus = '正在刷新索引与插件列表…'
    })
    const refreshed = await refreshStoreState()
    if (disposed) return
    if (!refreshed.ok) {
      const text = `刷新插件列表失败，批量升级未开始：${refreshFailText(refreshed)}`
      setState((s) => {
        s.upgrade.running = false
        s.upgrade.status = ''
        s.batchStatus = text
      })
      return
    }
    const ids = picked.filter((id) => currentUpgradeTarget(id) !== '')
    if (!ids.length) {
      setState((s) => {
        s.upgrade.running = false
        s.upgrade.status = ''
        s.batchStatus = '所选插件均已是最新，无需升级'
      })
      return
    }
    setState((s) => {
      s.upgrade.total = ids.length
    })
    await runUpgradeQueue(ids, 'picked')
  }

  let upgradeLock = false

  /**
   * 升级队列同一时刻只跑一份：store 写入要等一次 flush，连点时读到的 running 可能还是旧值，
   * 所以再加一道普通变量锁（不参与响应式）。
   */
  async function withUpgradeLock(run: () => Promise<void>): Promise<void> {
    if (upgradeLock) return
    upgradeLock = true
    try {
      await run()
    } finally {
      upgradeLock = false
    }
  }

  function upgradeAll(): Promise<void> {
    return withUpgradeLock(upgradeAllInner)
  }

  function upgradePicked(): Promise<void> {
    return withUpgradeLock(upgradePickedInner)
  }

  /** 串行升级队列：每个插件用当前 latest_version，失败收集后继续。 */
  async function runUpgradeQueue(ids: string[], mode: 'upgrade' | 'picked'): Promise<void> {
    // 计数用局部变量：Solid 的 setter 要等一次 flush 才可读，循环末尾不能依赖 store 回读。
    let done = 0
    let skipped = 0
    let retried = 0
    const failed: string[] = []
    for (let index = 0; index < ids.length; index += 1) {
      if (disposed) return
      const id = ids[index]
      const target = currentUpgradeTarget(id)
      if (!target) {
        skipped += 1
        setState((s) => {
          s.upgrade.skipped = skipped
        })
        continue
      }
      const plugin = pluginById(state.plugins, id)
      const progress = `正在升级 ${index + 1}/${ids.length} · ${id}（v${plugin?.version || '?'} → v${target}）`
      setState((s) => {
        s.upgrade.status = progress
        if (mode === 'picked') s.batchStatus = progress
      })
      const outcome = await upgradePluginWithRetry(id, target)
      if (disposed) return
      if (outcome.ok) {
        if (outcome.alreadyLatest) skipped += 1
        else {
          done += 1
          if (outcome.retried) retried += 1
        }
      } else {
        failed.push(upgradeFailLine(id, outcome, state.plugins))
      }
      setState((s) => {
        s.upgrade.done = done
        s.upgrade.skipped = skipped
        s.upgrade.retried = retried
        s.upgrade.failed = [...failed]
      })
    }
    if (disposed) return
    const message = batchMessage(done, skipped, retried, failed)
    setState((s) => {
      s.upgrade.running = false
      s.upgrade.message = message
      s.upgrade.status = ''
      s.batchStatus = message
      // 只有失败才升顶部提示；成功走汇总条 / 批量条的绿色结果，避免「操作未完成」与「成功」同屏。
      s.notice = failed.length ? { tone: 'error', text: message } : { tone: 'ok', text: message }
    })
    await load({ quiet: true })
  }

  function batchMessage(
    done: number,
    skipped: number,
    retried: number,
    failed: string[],
  ): string {
    let message = `批量升级完成：成功 ${done} 个`
    if (retried) message += `（其中 ${retried} 个经索引刷新后重试成功）`
    if (skipped) message += `，跳过 ${skipped} 个（刷新后已是最新）`
    if (failed.length) message += `，失败 ${failed.length} 个（原因见下方）`
    return message
  }

  /** 批量启停：逐条发既有 enable/disable，单条失败不中断其余，完成后刷新一次。 */
  async function batchLifecycle(action: 'enable' | 'disable'): Promise<void> {
    if (state.upgrade.running) return
    const ids = pickedIds().filter((id) => {
      const plugin = pluginById(state.plugins, id)
      if (!plugin) return false
      return action === 'enable' ? plugin.enabled !== true : plugin.enabled === true
    })
    if (!ids.length) return
    const verb = action === 'enable' ? '启用' : '停用'
    let done = 0
    const failed: string[] = []
    setState((s) => {
      s.batchStatus = `正在批量${verb} 0/${ids.length}…`
    })
    await Promise.all(
      ids.map(async (id) => {
        try {
          await withSignal((signal) =>
            action === 'enable' ? enablePlugin(id, signal) : disablePlugin(id, signal),
          )
        } catch (err) {
          const apiError = toApiError(err)
          if (apiError.code !== 'E_ABORTED') failed.push(`${id}：${apiError.message}`)
        } finally {
          done += 1
          if (!disposed) {
            setState((s) => {
              s.batchStatus = `正在批量${verb} ${done}/${ids.length}…`
            })
          }
        }
      }),
    )
    if (disposed) return
    setState((s) => {
      s.batchStatus = `批量${verb}完成：成功 ${ids.length - failed.length} 个${
        failed.length ? `，失败 ${failed.length} 个（${failed.join('、')}）` : ''
      }`
    })
    await load({ quiet: true })
  }

  // ===== ping =====

  async function ping(plugin: PluginStatus): Promise<void> {
    if (state.busy[plugin.id]) return
    setBusy(plugin.id, 'ping')
    setState((s) => {
      s.ping[plugin.id] = { supported: true, result: '', error: '' }
    })
    try {
      const result = await pingPlugin(plugin.id)
      if (disposed) return
      setState((s) => {
        s.ping[plugin.id] = { supported: true, result: formatResult(result), error: '' }
      })
    } catch (err) {
      if (disposed) return
      const apiError: ApiError = toApiError(err)
      setState((s) => {
        if (apiError.code === 'E_NOTFOUND') {
          s.ping[plugin.id] = { supported: false, result: '', error: '' }
        } else {
          s.ping[plugin.id] = {
            supported: true,
            result: '',
            error: apiError.message,
          }
        }
      })
    } finally {
      setBusy(plugin.id, null)
    }
  }

  // ===== 勾选 / 展开 / 提示 / 设置 =====

  function togglePick(id: string, picked: boolean): void {
    setState((s) => {
      if (picked) s.picked[id] = true
      else delete s.picked[id]
    })
  }

  function setAllPicked(picked: boolean): void {
    setState((s) => {
      s.picked = {}
      if (!picked) return
      for (const plugin of s.plugins) if (plugin.id) s.picked[plugin.id] = true
    })
  }

  function clearPicked(): void {
    setState((s) => {
      s.picked = {}
    })
  }

  function toggleDetail(id: string): void {
    setState((s) => {
      if (s.detail[id]) delete s.detail[id]
      else s.detail[id] = true
    })
  }

  function dismissNotice(): void {
    setNotice(null)
  }

  function openConfig(plugin: PluginStatus): void {
    setConfigFor(plugin)
  }

  function closeConfig(): void {
    setConfigFor(null)
  }

  // ===== 二次确认 =====

  function askUninstall(plugin: PluginStatus): void {
    setConfirmRequest({ kind: 'uninstall', plugin })
  }

  function askUpgrade(plugin: PluginStatus): void {
    setConfirmRequest({ kind: 'upgrade', plugin })
  }

  function cancelConfirm(): void {
    if (!confirmBusy()) setConfirmRequest(null)
  }

  async function runConfirmed(): Promise<void> {
    const request = confirmRequest()
    if (!request || confirmBusy()) return
    setConfirmBusy(true)
    try {
      if (request.kind === 'uninstall') await uninstallOne(request.plugin)
      else await upgradeOne(request.plugin)
    } finally {
      setConfirmBusy(false)
      setConfirmRequest(null)
    }
  }

  /** 单条升级（确认框已确认后执行）。 */
  async function upgradeOne(plugin: PluginStatus): Promise<void> {
    const target = plugin.latest_version ? String(plugin.latest_version) : ''
    if (!target) return
    setBusy(plugin.id, 'upgrade')
    try {
      const outcome = await upgradePluginWithRetry(plugin.id, target)
      if (disposed) return
      if (!outcome.ok) {
        setNotice({ tone: 'error', text: `插件 ${plugin.id} 升级失败：${outcome.message}` })
        return
      }
      const fresh = pluginById(state.plugins, plugin.id)
      const enabledNow = fresh?.enabled === true
      setNotice({
        tone: 'ok',
        text: `插件 ${plugin.id} ${outcome.message}${enabledNow ? ' · 已重新启用' : ' · 保持停用'}`,
      })
      await load({ quiet: true })
    } finally {
      setBusy(plugin.id, null)
    }
  }

  // ===== 派生视图 =====

  const counts = createMemo(() => pluginCounts(state.plugins))
  const upgradable = createMemo(() =>
    state.plugins.filter((plugin) => upgradeState(plugin) === 'upgradable'),
  )
  const pickedIds = createMemo(() =>
    state.plugins.filter((plugin) => state.picked[plugin.id] === true).map((plugin) => plugin.id),
  )
  const pickedUpgradable = createMemo(() =>
    pickedIds()
      .map((id) => pluginById(state.plugins, id))
      .filter((plugin): plugin is PluginStatus => !!plugin && upgradeState(plugin) === 'upgradable'),
  )
  const hasPickedOff = createMemo(() =>
    pickedIds().some((id) => pluginById(state.plugins, id)?.enabled !== true),
  )
  const hasPickedOn = createMemo(() =>
    pickedIds().some((id) => pluginById(state.plugins, id)?.enabled === true),
  )
  const allPicked = createMemo(
    () => state.plugins.length > 0 && pickedIds().length === state.plugins.length,
  )
  const somePicked = createMemo(() => pickedIds().length > 0 && !allPicked())

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      for (const controller of inflight) controller.abort()
      inflight.clear()
    }
  })

  return {
    state,
    counts,
    upgradable,
    pickedIds,
    pickedUpgradable,
    hasPickedOff,
    hasPickedOn,
    allPicked,
    somePicked,
    configFor,
    confirmRequest,
    confirmBusy,
    load,
    togglePick,
    setAllPicked,
    clearPicked,
    toggleDetail,
    dismissNotice,
    setEnabled,
    askUninstall,
    askUpgrade,
    cancelConfirm,
    runConfirmed,
    upgradeAll,
    upgradePicked,
    batchLifecycle,
    ping,
    openConfig,
    closeConfig,
  }
}
