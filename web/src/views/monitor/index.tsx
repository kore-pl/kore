// 此 key 对应旧模块 web/monitor.js。
// 系统监控：CPU / 内存 / 磁盘 / 网络 / 温度 / 历史曲线 / 阈值配置。
//
// 数据源优先级：monitor 插件（真实读 /proc 与 /sys）→ 内核 /api/v1/system/metrics 降级。
// 插件未安装或调用失败时不报错、不白屏：降级渲染内核基础指标并在顶部标一条灰字提示。
//
// 真实契约（逐项对照 Go 处理器与插件源码，不臆造）：
//   invoke monitor.system / processes / temperature / config.get / config.set
//     ../kore-plugin-monitor/internal/monitor/{schema.go,params.go,history.go}
//   GET /api/v1/system/metrics   kore/internal/core/httpapi/types.go metricsBody
//   POST /api/v1/alerts         kore/internal/core/httpapi/handlers_alerts.go
// 刷新只由「刷新」按钮触发，不轮询（G-19）；唯一的定时器是图表层 100ms resize 防抖。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { apiGet, apiPost, invoke, toApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { t } from '../../i18n'
import { formatTime } from '../../utils/format'
import { AlertPanel, Chip, DiskPanel, KernelCards, NetworkPanel, ProcessPanel, SystemCards, TemperaturePanel } from './cards'
import ConfigModal from './config'
import { chartCount, disposeAllCharts, HistoryPanel } from './history'
import { WorkflowSection } from './workflow'
import type { ConfigGetResult, KernelMetrics, ProcessesResult, SystemResult, TemperatureResult, ThresholdAlert } from './types'
import { DEFAULT_THRESHOLDS, METRIC_LABEL, num } from './types'
import type { Thresholds } from './types'
import './monitor.css'

type Mode = '' | 'plugin' | 'kernel'

interface NoticeLine {
  text: string
  tone: 'na' | 'warn' | 'fail' | 'ok'
}

const FALLBACK_NOTE = '当前使用内核基础指标，安装监控插件可获得磁盘 / 网络 / 温度详情'

function sourceLabel(source: string): string {
  if (source === 'sysctl/ps') return 'macOS 系统命令'
  if (source === 'powershell/wmi') return 'Windows 系统信息'
  if (source === 'proc') return 'Linux 系统文件'
  return 'monitor 插件'
}

export default function MonitorView() {
  const [mode, setMode] = createSignal<Mode>('')
  const [system, setSystem] = createSignal<SystemResult | null>(null)
  const [kernel, setKernel] = createSignal<KernelMetrics | null>(null)
  const [thresholds, setThresholds] = createSignal<Thresholds>({ ...DEFAULT_THRESHOLDS })
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<{ message: string; code: string; hint?: string } | null>(null)
  const [notices, setNotices] = createSignal<NoticeLine[]>([])
  const [updatedAt, setUpdatedAt] = createSignal('')
  const [configOpen, setConfigOpen] = createSignal(false)
  const [sort, setSort] = createSignal<'cpu' | 'mem'>('cpu')
  const [procs, setProcs] = createSignal<ProcessesResult | null>(null)
  const [procsError, setProcsError] = createSignal('')
  const [temperature, setTemperature] = createSignal<TemperatureResult | null>(null)
  const [temperatureLoading, setTemperatureLoading] = createSignal(false)
  const [temperatureError, setTemperatureError] = createSignal('')

  let generation = 0
  let disposed = false
  let controller: AbortController | null = null
  const bridged = new Set<string>()

  /** 阈值唯一真源：monitor.config.get；读不到时沿用上一次成功的值（初次即默认值），继续渲染不白屏。 */
  async function loadThresholds(): Promise<Thresholds> {
    try {
      const data = await invoke<ConfigGetResult>('monitor', 'config.get', {})
      const values = data?.values ?? {}
      const next: Thresholds = {
        cpu_percent: num(values.cpu_threshold) ?? thresholds().cpu_percent,
        memory_percent: num(values.memory_threshold) ?? thresholds().memory_percent,
        disk_percent: num(values.disk_threshold) ?? thresholds().disk_percent,
      }
      setThresholds(next)
      return next
    } catch {
      return thresholds()
    }
  }

  /**
   * 阈值告警桥接（ADR-0054）：monitor.system 返回的 alerts[] 只在本次真实 invoke 成功时
   * 按「用户手动刷新 / 首次进入」写一条站内告警（POST /api/v1/alerts，system:admin + CSRF）。
   * 失败静默（告警是旁路，不能破坏监控页渲染），同一 severity+title 只写一次。
   */
  function bridgeAlerts(alerts: ThresholdAlert[] | undefined): void {
    if (!Array.isArray(alerts) || alerts.length === 0) return
    for (const alert of alerts) {
      const severity = alert.level === 'critical' || alert.level === 'warning' ? alert.level : ''
      if (!severity) continue
      const metric = alert.metric ? String(alert.metric).slice(0, 40) : 'resource'
      const label = METRIC_LABEL[metric] ?? metric
      const current = num(alert.current) === null ? '-' : alert.current!.toFixed(2)
      const threshold = num(alert.threshold) === null ? '-' : alert.threshold
      const title = `${label} 使用率超过阈值（${current}% / ${threshold}%）`.slice(0, 200)
      const key = `${severity}|${metric}|${threshold}`
      if (bridged.has(key)) continue
      bridged.add(key)
      const detail = `来源：monitor 插件阈值告警；指标：${label}；当前 ${current}%，阈值 ${threshold}%；${alert.hint ?? ''}`.slice(0, 512)
      void apiPost('/api/v1/alerts', { severity, source: 'resource', title, detail }).catch(() => {
        // 告警旁路失败不打断监控页；下一次刷新会重试（缓存里已记过的不再重复）。
        bridged.delete(key)
      })
    }
  }

  function workflowNotice(data: SystemResult): NoticeLine | null {
    const workflow = data.workflow
    if (!workflow) return null
    const fired = workflow.fired ?? []
    const deliveries = workflow.deliveries ?? []
    if (fired.length === 0) return null
    const failed = deliveries.filter((d) => d && !d.sent && !d.skipped).length
    let text = `本次刷新触发 ${fired.length} 条告警规则（已记入「告警事件」面板）`
    if (deliveries.length > 0) {
      text += `，通知成功 ${deliveries.length - failed} 条`
      if (failed) text += `、失败 ${failed} 条（失败原因见事件列表）`
    } else {
      text += '；这些规则未绑定已启用的通知通道，因此没有对外推送'
    }
    return { text, tone: failed ? 'fail' : 'na' }
  }

  async function loadProcs(gen: number, nextSort: 'cpu' | 'mem' = sort()): Promise<void> {
    setProcs(null)
    setProcsError('')
    try {
      const data = await invoke<ProcessesResult>('monitor', 'processes', { limit: 10, sort: nextSort })
      if (disposed || gen !== generation || mode() !== 'plugin') return
      setProcs(data)
    } catch (err) {
      if (disposed || gen !== generation || mode() !== 'plugin') return
      setProcsError(toApiError(err).message || '未知错误')
    }
  }

  async function loadTemperature(gen: number): Promise<void> {
    setTemperatureLoading(true)
    setTemperatureError('')
    try {
      const data = await invoke<TemperatureResult>('monitor', 'temperature', {})
      if (disposed || gen !== generation || mode() !== 'plugin') return
      setTemperature(data)
    } catch (err) {
      if (disposed || gen !== generation || mode() !== 'plugin') return
      setTemperatureError(toApiError(err).message || '未知错误')
    } finally {
      if (!disposed && gen === generation) setTemperatureLoading(false)
    }
  }

  async function loadKernel(gen: number, pluginError: string, signal: AbortSignal): Promise<void> {
    try {
      const metrics = await apiGet<KernelMetrics>('/api/v1/system/metrics', { signal })
      if (disposed || gen !== generation) return
      setMode('kernel')
      setKernel(metrics)
      setSystem(null)
      disposeAllCharts()
      setNotices([
        { text: FALLBACK_NOTE, tone: 'na' },
        { text: `降级原因：${pluginError}`, tone: 'na' },
      ])
      setUpdatedAt(formatTime(new Date(), { timeOnly: true }))
    } catch (err) {
      if (disposed || gen !== generation) return
      const apiError = toApiError(err)
      setMode('')
      setSystem(null)
      setKernel(null)
      setError({
        message:
          apiError.status === 401
            ? '会话已过期，请重新登录后刷新页面'
            : `监控数据读取失败：${apiError.message}`,
        code: apiError.code,
        hint: '点下方「重试」；若会话过期请重新登录。',
      })
    } finally {
      if (!disposed && gen === generation) setLoading(false)
    }
  }

  async function loadAll(): Promise<void> {
    const gen = ++generation
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    setError(null)
    const nextThresholds = await loadThresholds()
    if (disposed || gen !== generation) return
    try {
      const data = await invoke<SystemResult>('monitor', 'system', { per_cpu: false, thresholds: nextThresholds })
      if (disposed || gen !== generation) return
      setMode('plugin')
      setSystem(data)
      setKernel(null)
      bridgeAlerts(data?.alerts)
      const lines: NoticeLine[] = []
      const workflowLine = workflowNotice(data)
      if (workflowLine) lines.push(workflowLine)
      const degraded = Array.isArray(data?.warnings) ? data.warnings : []
      if (degraded.length > 0) lines.push({ text: `部分指标不可用：${degraded[0]}`, tone: 'warn' })
      setNotices(lines)
      setUpdatedAt(formatTime(new Date(), { timeOnly: true }))
      setLoading(false)
      void loadProcs(gen)
      void loadTemperature(gen)
    } catch (err) {
      if (disposed || gen !== generation) return
      const apiError = toApiError(err)
      if (apiError.status === 401) {
        setMode('')
        setSystem(null)
        setKernel(null)
        setError({ message: '会话已过期，请重新登录后刷新页面', code: apiError.code })
        setLoading(false)
        return
      }
      await loadKernel(gen, apiError.message || 'monitor 插件不可用', ctrl.signal)
    }
  }

  onSettled(() => {
    ;(window as unknown as Record<string, unknown>).__koreMonitorChart = {
      count: () => chartCount(),
      dispose: () => disposeAllCharts(),
    }
    void loadAll()
    return () => {
      disposed = true
      generation++
      controller?.abort()
      disposeAllCharts()
      delete (window as unknown as Record<string, unknown>).__koreMonitorChart
    }
  })

  const sourceText = () => {
    if (mode() !== 'plugin') return '数据来源：内核基础指标'
    const label = sourceLabel(system()?.source ?? '')
    return label === 'monitor 插件' ? '数据来源：monitor 插件' : `数据来源：monitor 插件 · ${label}`
  }

  return (
    <div class="kore-monitor-view">
      <header class="kore-mon-head">
        <h1 class="kore-mon-h2">{t('nav.monitor', undefined, '监控')} · 系统监控</h1>
        <Chip tone={mode() === 'plugin' ? 'ok' : 'na'} text={sourceText()} />
        <span class="kore-mon-ts" aria-live="polite">
          {updatedAt() ? `最后更新 ${updatedAt()}` : '尚未刷新'}
        </span>
        <button type="button" class="btn kore-mon-refresh" onClick={() => void loadAll()} disabled={loading()}>
          {loading() ? '刷新中…' : '刷新'}
        </button>
        <button
          type="button"
          class="btn btn-ghost"
          aria-label="监控阈值设置"
          onClick={() => setConfigOpen(true)}
          disabled={loading()}
        >
          ⚙ 阈值设置
        </button>
      </header>

      <Show when={notices().length > 0}>
        <div class="kore-mon-notice" aria-live="polite">
          <For each={notices()}>
            {(line) => <span class={{ 'kore-mon-notice-line': true, [`is-${line.tone}`]: true }}>{line.text}</span>}
          </For>
        </div>
      </Show>

      <Show when={loading() && !system() && !kernel()}>
        <Loading variant="skeleton" lines={5} label="正在读取系统指标" />
      </Show>

      <Show when={error()}>
        {(err) => (
          <ErrorState
            title="监控数据读取失败"
            message={err().message}
            hint={err().hint}
            code={err().code || undefined}
            onRetry={() => void loadAll()}
          />
        )}
      </Show>

      <Show when={mode() === 'plugin' && system()}>
        {(data) => (
          <>
            <SystemCards data={data()} />
            <AlertPanel alerts={data().alerts ?? []} thresholds={thresholds()} />
            <HistoryPanel
              history={data().history ?? {}}
              cores={num(data().cpu?.cores)}
              thresholds={thresholds()}
              tasksHref="#/tasks"
            />
            <DiskPanel disks={data().disks ?? []} />
            <NetworkPanel network={data().network ?? []} />
            <TemperaturePanel result={temperature()} loading={temperatureLoading()} error={temperatureError()} />
            <ProcessPanel
              procs={procs()}
              error={procsError()}
              sort={sort()}
              onSort={(next) => {
                setSort(next)
                void loadProcs(generation, next)
              }}
            />
            <WorkflowSection />
          </>
        )}
      </Show>

      <Show when={mode() === 'kernel' && kernel()}>
        {(metrics) => (
          <>
            <KernelCards metrics={metrics()} />
            <EmptyState
              title="还没有安装监控插件"
              description="上面是内核自带的基础指标；磁盘明细、网络收发、温度与进程 Top10 由 monitor 插件提供，装好并启用后这里会自动出现。"
              actionText="去软件商店安装"
              href="#/store"
            />
          </>
        )}
      </Show>

      <ConfigModal
        open={configOpen()}
        onClose={() => setConfigOpen(false)}
        onSaved={(warnings) => {
          setNotices(warnings.map((text) => ({ text, tone: 'ok' as const })))
          void loadAll()
        }}
      />
    </div>
  )
}
