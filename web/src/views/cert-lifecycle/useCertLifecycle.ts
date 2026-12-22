// 证书看板控制器：全部证书 + 站点归属 + 内核定时任务的聚合视图，以及续期 / 解绑动作。
//
// 生命周期：index.tsx 在 onSettled 里调用 init()，卸载时调用 dispose()。
// 轮询：插件可用后每 30s 静默刷新一次（页面隐藏时跳过）；dispose 清 interval，
// 并用 generation 作废在途响应。
import { createSignal } from 'solid-js'
import {
  POLL_MS,
  RENEW_TIMEOUT_MS,
  availabilityOf,
  daysLabel,
  daysOf,
  errText,
  fetchPlugins,
  fetchTasks,
  ssl,
  sslWithTimeout,
} from './api'
import type {
  BindingsResult,
  CertInfo,
  RenewResult,
  SchedulerTask,
  SiteBinding,
  SslListResult,
  VerifyResult,
} from './types'

/** 插件在本机的可用状态。 */
export type PluginAvailability = 'checking' | 'missing' | 'disabled' | 'ready' | 'error'

/** 页面提示。 */
export interface CertNotice {
  tone: 'info' | 'ok' | 'error'
  text: string
}

/** 证书看板控制器（类型由工厂返回值推导）。 */
export function createCertLifecycle() {
  const [availability, setAvailability] = createSignal<PluginAvailability>('checking')
  const [availabilityError, setAvailabilityError] = createSignal('')

  const [certs, setCerts] = createSignal<CertInfo[]>([])
  const [bindings, setBindings] = createSignal<SiteBinding[]>([])
  const [tasks, setTasks] = createSignal<SchedulerTask[]>([])
  const [loading, setLoading] = createSignal(false)
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal('')
  const [notice, setNotice] = createSignal<CertNotice | null>(null)

  const [detailOf, setDetailOf] = createSignal('')
  const [detail, setDetail] = createSignal<VerifyResult | null>(null)
  const [detailLoading, setDetailLoading] = createSignal(false)
  const [detailError, setDetailError] = createSignal('')

  const [autoRefresh, setAutoRefresh] = createSignal(true)
  const [busy, setBusy] = createSignal<Record<string, boolean>>({})

  let disposed = false
  let loadGen = 0
  let detailGen = 0
  let pollTimer: ReturnType<typeof setInterval> | null = null

  function isBusy(key: string): boolean {
    return !!busy()[key]
  }

  function setBusyKey(key: string, value: boolean): void {
    setBusy((prev) => ({ ...prev, [key]: value }))
  }

  function dismissNotice(): void {
    setNotice(null)
  }

  function stopPolling(): void {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  function startPolling(): void {
    stopPolling()
    pollTimer = setInterval(() => {
      if (disposed || !autoRefresh()) return
      if (typeof document !== 'undefined' && document.hidden) return
      void load(true)
    }, POLL_MS)
  }

  function toggleAutoRefresh(): void {
    setAutoRefresh((value) => !value)
  }

  /** 读取证书、归属与任务；证书列表失败才算整页失败，归属 / 任务失败降级为空。 */
  async function load(silent = false): Promise<void> {
    const gen = ++loadGen
    setLoading(true)
    setError('')
    try {
      const [list, binds, taskList] = await Promise.all([
        ssl<SslListResult>('list', {}),
        ssl<BindingsResult>('bind.list', {}).catch((): BindingsResult => ({ bindings: [], count: 0, hint: '' })),
        fetchTasks().catch((): SchedulerTask[] => []),
      ])
      if (disposed || gen !== loadGen) return
      setCerts(Array.isArray(list.certs) ? list.certs : [])
      setBindings(Array.isArray(binds.bindings) ? binds.bindings : [])
      setTasks(Array.isArray(taskList) ? taskList : [])
      setLoaded(true)
      if (!silent) {
        setNotice(null)
      }
    } catch (err) {
      if (disposed || gen !== loadGen) return
      setCerts([])
      setError(errText(err))
      if (!silent) {
        setNotice({
          tone: 'error',
          text: `读取证书失败：${errText(err)}。请确认 ssl 插件已加载后点「刷新」重试。`,
        })
      }
    } finally {
      if (!disposed && gen === loadGen) setLoading(false)
    }
  }

  /** 首次进入：判定插件可用性；ready 才发 invoke 并启动轮询。 */
  async function init(): Promise<void> {
    setAvailability('checking')
    setAvailabilityError('')
    try {
      const plugins = await fetchPlugins()
      if (disposed) return
      const state = availabilityOf(plugins, 'ssl')
      setAvailability(state)
      if (state !== 'ready') return
      startPolling()
      await load()
    } catch (err) {
      if (disposed) return
      setAvailability('error')
      setAvailabilityError(errText(err))
    }
  }

  /** 点行展开 / 收起：展开时用 ssl.verify 取指纹、链与握手结论。 */
  async function toggleDetail(domain: string): Promise<void> {
    if (!domain) return
    if (detailOf() === domain) {
      setDetailOf('')
      setDetail(null)
      setDetailError('')
      setDetailLoading(false)
      return
    }
    const gen = ++detailGen
    setDetailOf(domain)
    setDetail(null)
    setDetailError('')
    setDetailLoading(true)
    try {
      const result = await ssl<VerifyResult>('verify', { domain })
      if (disposed || gen !== detailGen || detailOf() !== domain) return
      setDetail(result)
    } catch (err) {
      if (disposed || gen !== detailGen || detailOf() !== domain) return
      setDetailError(errText(err))
    } finally {
      if (!disposed && gen === detailGen) setDetailLoading(false)
    }
  }

  /** 续期一张证书（覆盖前插件会备份旧证书）。 */
  async function renew(domain: string): Promise<void> {
    if (!domain) return
    const key = `renew:${domain}`
    setBusyKey(key, true)
    setNotice({ tone: 'info', text: `正在续期 ${domain}…` })
    try {
      const info = await sslWithTimeout<RenewResult>('renew', { domain }, RENEW_TIMEOUT_MS)
      if (disposed) return
      setNotice(
        info.renewed === false
          ? { tone: 'ok', text: `${domain} 未到续期窗口（${daysLabel(daysOf(info))}），未改动任何文件` }
          : { tone: 'ok', text: `已续期 ${domain}，新指纹 ${info.fingerprint_sha256 || '—'}` },
      )
      await load(true)
    } catch (err) {
      if (!disposed) setNotice({ tone: 'error', text: `续期失败：${errText(err)}` })
    } finally {
      setBusyKey(key, false)
    }
  }

  /** 逐个解除证书在若干站点上的归属登记（bind.remove 一次只处理 cert+site）。 */
  async function unbind(domain: string, sites: string[]): Promise<void> {
    if (!domain || !sites.length) return
    const key = `unbind:${domain}`
    setBusyKey(key, true)
    try {
      for (const site of sites) {
        await ssl('bind.remove', { cert: domain, site })
        if (disposed) return
      }
      setNotice({ tone: 'ok', text: `已解除 ${domain} 的 ${sites.length} 条站点归属登记` })
      await load(true)
    } catch (err) {
      if (!disposed) setNotice({ tone: 'error', text: `解绑失败：${errText(err)}` })
    } finally {
      setBusyKey(key, false)
    }
  }

  /** 卸载清理：停轮询、作废在途响应、清详情与提示。 */
  function dispose(): void {
    disposed = true
    loadGen += 1
    detailGen += 1
    stopPolling()
    setDetail(null)
    setDetailOf('')
    setDetailError('')
    setNotice(null)
  }

  return {
    availability,
    availabilityError,
    certs,
    bindings,
    tasks,
    loading,
    loaded,
    error,
    notice,
    detailOf,
    detail,
    detailLoading,
    detailError,
    autoRefresh,
    init,
    load,
    toggleDetail,
    renew,
    unbind,
    toggleAutoRefresh,
    dismissNotice,
    isBusy,
    dispose,
  }
}

/** 控制器类型：由工厂推导。 */
export type CertLifecycleController = ReturnType<typeof createCertLifecycle>
