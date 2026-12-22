// discover 视图的状态与数据加载：summary / services / ports / config.get 四路并行，
// 各自独立降级；主清单成功后补充 process / container 的只读增强数据。
// 无轮询（G-19）：进页查一次，重查只由按钮触发；卸载时中止在途请求。
import { createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import {
  discoverApi,
  enrichApi,
  errorKind,
  quietKind,
} from './api'
import { computeDiff, readBaseline, snapshotNow, writeBaseline } from './baseline'
import { containerIndex, ownerPids } from './derive'
import type {
  Baseline,
  ConfigGetResult,
  ContainerEntry,
  EnrichData,
  EnrichNotes,
  ListeningPort,
  PortDiff,
  ProcessDetail,
  ProcessEntry,
  ProcessListener,
  Service,
  Summary,
} from './types'

/** 端口表首屏行数；「显示更多」每点一次 +20。 */
export const MAX_PORT_ROWS = 20

/** 按需补运行时长的最多 PID 数（只取归属到已知服务的前 12 个）。 */
const MAX_DETAILS = 12

const EMPTY_ENRICH: EnrichData = {
  listeners: null,
  procs: null,
  containers: null,
  byPort: null,
  details: {},
  notes: { processPorts: '', processList: '', containers: '' },
}

/** 把一路增强调用的结果压成 ok / missing / error。 */
function noteOf(result: PromiseSettledResult<unknown>): string {
  return result.status === 'fulfilled' ? 'ok' : quietKind(result.reason)
}

export function useDiscover() {
  const [summary, setSummary] = createSignal<Summary | null>(null)
  const [summaryError, setSummaryError] = createSignal<ApiError | null>(null)
  const [services, setServices] = createSignal<Service[] | null>(null)
  const [servicesError, setServicesError] = createSignal<ApiError | null>(null)
  const [ports, setPorts] = createSignal<ListeningPort[] | null>(null)
  const [portsError, setPortsError] = createSignal<ApiError | null>(null)
  const [config, setConfig] = createSignal<ConfigGetResult | null>(null)
  const [configError, setConfigError] = createSignal<ApiError | null>(null)
  const [enrich, setEnrich] = createSignal<EnrichData>(EMPTY_ENRICH)
  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal(false)
  const [missing, setMissing] = createSignal(false)
  const [unsupported, setUnsupported] = createSignal<ApiError | null>(null)
  const [diff, setDiff] = createSignal<PortDiff | null>(null)
  const [diffReady, setDiffReady] = createSignal(false)
  const [baselineNote, setBaselineNote] = createSignal('')
  const [snapshot, setSnapshot] = createSignal<Baseline | null>(null)

  const [filter, setFilter] = createSignal('')
  const [onlyNew, setOnlyNew] = createSignal(false)
  const [portsShown, setPortsShown] = createSignal(MAX_PORT_ROWS)

  let disposed = false
  let controller: AbortController | null = null

  /** 补充 process / container 增强数据；任一路失败只影响对应列。 */
  async function loadEnrich(ctrl: AbortController, known: Service[], open: ListeningPort[]) {
    const [portsRes, listRes, contRes] = await Promise.allSettled([
      enrichApi.processPorts(ctrl.signal),
      enrichApi.processList(ctrl.signal),
      enrichApi.containers(ctrl.signal),
    ])
    if (disposed || ctrl.signal.aborted) return
    const listeners: ProcessListener[] | null =
      portsRes.status === 'fulfilled' ? portsRes.value.listeners ?? [] : null
    const items: ProcessEntry[] | null = listRes.status === 'fulfilled' ? listRes.value.items ?? [] : null
    let procs: Record<number, ProcessEntry> | null = null
    if (items) {
      procs = {}
      for (const entry of items) procs[entry.pid] = entry
    }
    const containers: ContainerEntry[] | null =
      contRes.status === 'fulfilled' ? contRes.value.containers ?? [] : null
    const notes: EnrichNotes = {
      processPorts: noteOf(portsRes),
      processList: noteOf(listRes),
      containers: noteOf(contRes),
    }

    // 运行时长来自 process.detail：只对归属到已知服务的前 12 个 PID 发请求（有界，不逐端口打）。
    const pids = ownerPids(known, open, listeners, MAX_DETAILS)
    const detailResults = await Promise.allSettled(
      pids.map((pid) => enrichApi.processDetail(pid, ctrl.signal)),
    )
    if (disposed || ctrl.signal.aborted) return
    const details: Record<number, ProcessDetail> = {}
    detailResults.forEach((result, i) => {
      if (result.status === 'fulfilled') details[pids[i]] = result.value
    })

    setEnrich({
      listeners,
      procs,
      containers,
      byPort: containerIndex(containers),
      details,
      notes,
    })
  }

  /** 拉取四个数据源；force=true 绕过插件 30s 缓存。 */
  async function refresh(force = false): Promise<void> {
    if (disposed) return
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setBusy(true)
    setLoading(true)
    setMissing(false)
    setUnsupported(null)
    setSummaryError(null)
    setServicesError(null)
    setPortsError(null)
    setDiff(null)
    setDiffReady(false)
    setSnapshot(null)
    setBaselineNote('')
    setEnrich(EMPTY_ENRICH)

    const [sumRes, svcRes, portRes, cfgRes] = await Promise.allSettled([
      discoverApi.summary(force, ctrl.signal),
      discoverApi.services(force, ctrl.signal),
      discoverApi.ports(force, ctrl.signal),
      discoverApi.config(ctrl.signal),
    ])
    if (disposed || ctrl.signal.aborted) return

    // 配置是独立只读视图：它的失败不拖垮主清单。
    if (cfgRes.status === 'fulfilled') {
      setConfig(cfgRes.value)
      setConfigError(null)
    } else {
      setConfigError(toApiError(cfgRes.reason))
    }

    const firstRejected = [sumRes, svcRes, portRes].find((r) => r.status === 'rejected')
    if (firstRejected && firstRejected.status === 'rejected') {
      const err = toApiError(firstRejected.reason)
      const kind = errorKind(err)
      if (kind === 'notinstalled') {
        setMissing(true)
        setLoading(false)
        setBusy(false)
        return
      }
      if (kind === 'unsupported') {
        setUnsupported(err)
        setLoading(false)
        setBusy(false)
        return
      }
    }

    const nextSummary = sumRes.status === 'fulfilled' ? sumRes.value : null
    // 插件约定返回数组；旧版对非数组结果按空清单处理，这里保持同一口径，
    // 不让一个形状异常把整页卡在加载态。
    const nextServices =
      svcRes.status === 'fulfilled' ? (Array.isArray(svcRes.value) ? svcRes.value : []) : null
    const nextPorts =
      portRes.status === 'fulfilled' ? (Array.isArray(portRes.value) ? portRes.value : []) : null
    setSummary(nextSummary)
    setServices(nextServices)
    setPorts(nextPorts)
    if (sumRes.status === 'rejected') setSummaryError(toApiError(sumRes.reason))
    if (svcRes.status === 'rejected') setServicesError(toApiError(svcRes.reason))
    if (portRes.status === 'rejected') setPortsError(toApiError(portRes.reason))
    setLoading(false)

    // 变化对比：读旧基线 → 算差异 → 写新基线。存不进 localStorage 时如实说明。
    if (nextServices !== null && nextPorts !== null) {
      const prev = readBaseline()
      const snap = snapshotNow(nextServices, nextPorts)
      const change = computeDiff(prev, snap)
      const saved = writeBaseline(snap)
      setSnapshot(snap)
      setDiff(change)
      setBaselineNote(saved ? '' : '浏览器不允许本页保存扫描基线（可能是隐私模式或本地存储被禁用）')
    } else {
      // 主清单没读全：不写基线，避免把「半截扫描」当成上次结果。
      setBaselineNote('端口或服务清单没有读全，本次没有更新扫描基线；重新探测后再对比。')
    }
    setDiffReady(true)
    setBusy(false)
    void loadEnrich(ctrl, nextServices ?? [], nextPorts ?? [])
  }

  /** 过滤输入：重置分页，避免停在旧行数。 */
  function changeFilter(value: string) {
    setFilter(value)
    setPortsShown(MAX_PORT_ROWS)
  }

  /** 「只看新增端口」开关：重置分页。 */
  function toggleOnlyNew(value: boolean) {
    setOnlyNew(value)
    setPortsShown(MAX_PORT_ROWS)
  }

  /** 变化提示里的「只看新增端口」：切到端口区并滚动过去。 */
  function onlyNewPorts() {
    setOnlyNew(true)
    setPortsShown(MAX_PORT_ROWS)
    document.getElementById('disc-ports-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  onSettled(() => {
    void refresh(false)
    return () => {
      disposed = true
      controller?.abort()
    }
  })

  return {
    summary,
    summaryError,
    services,
    servicesError,
    ports,
    portsError,
    config,
    configError,
    enrich,
    loading,
    busy,
    missing,
    unsupported,
    diff,
    diffReady,
    baselineNote,
    snapshot,
    filter,
    onlyNew,
    portsShown,
    refresh,
    changeFilter,
    toggleOnlyNew,
    onlyNewPorts,
    showMore: () => setPortsShown((n) => n + MAX_PORT_ROWS),
  }
}
