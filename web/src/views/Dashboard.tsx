// 概览（Dashboard）视图：系统指标卡 + 插件状态 + 告警摘要 + 待办
// 替换原生 app.js 概览区域（约 40 KB 代码）
import { For, Show, createSignal } from 'solid-js'
import { apiFetch } from '../api/client'
import { apiFetch as invokeApiFetch } from '../api/client'

// === 类型定义 ===
interface SysCpu {
  percent: number
  history?: number[]
}
interface SysMemory {
  percent: number
  used_mb?: number
  total_mb?: number
  history?: number[]
}
interface SysLoad {
  avg_1m: number
  avg_5m: number
  avg_15m: number
}
interface SysDisk {
  mount: string
  percent: number
  used_mb?: number
  total_mb?: number
}
interface SysMetrics {
  cpu?: SysCpu
  memory?: SysMemory
  load?: SysLoad
  disks?: SysDisk[]
  history?: { timestamp: number[]; cpu_percent?: number[]; memory_percent?: number[] }
}
interface PluginBrief {
  id: string
  name: string
  state: string // enabled / disabled / supervisor_state
  lifecycle: string // resident / lazy
}
interface AlertBrief {
  id: string
  level: 'crit' | 'warn' | 'info'
  message: string
  source?: string
}

interface DashboardState {
  sys: SysMetrics | null
  sysSrc: 'plugin' | 'kernel' | 'none'
  sysReason: string
  plugins: PluginBrief[]
  alerts: AlertBrief[]
  loading: boolean
}

// === 指标卡组件 ===
function MetricCard({
  label,
  value,
  unit,
  percent,
  tone,
}: {
  label: string
  value: string | number
  unit?: string
  percent?: number
  tone?: 'ok' | 'warn' | 'fail' | 'na'
}) {
  const toneClass = tone ? ` tone-${tone}` : ''
  const pctClass = percent !== undefined ? ' has-pct' : ''
  return (
    <div class={`metric-card${toneClass}${pctClass}`}>
      <div class="metric-label">{label}</div>
      <div class="metric-value">
        {value}
        {unit ? <span class="metric-unit">{unit}</span> : null}
      </div>
      {percent !== undefined ? (
        <div class="metric-bar">
          <div class="metric-bar-fill" style={`width: ${Math.min(100, percent)}%`} />
        </div>
      ) : null}
    </div>
  )
}

// === 迷你 Sparkline（纯 SVG，零依赖） ===
function Sparkline({ data, color = 'currentColor', height = 36 }: { data: number[]; color?: string; height?: number }) {
  if (!data || data.length < 2) {
    return <svg class="sparkline" viewBox={`0 0 60 ${height}`} height={height} width="60" />
  }
  const w = 60
  const h = height
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const step = w / (data.length - 1)
  const points = data.map((v, i) => {
    const x = i * step
    const y = h - ((v - min) / range) * (h - 4) - 2
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  return (
    <svg class="sparkline" viewBox={`0 0 ${w} ${h}`} height={height} width={w}>
      <polyline points={points.join(' ')} fill="none" stroke={color} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  )
}

// === 状态点 ===
function StatusDot({ state }: { state: string }) {
  const cls = state.includes('enable') || state === 'resident' ? 'ok' :
    state.includes('warn') ? 'warn' :
    state.includes('fail') || state === 'disabled' ? 'fail' : 'na'
  return <span class={`status-dot ${cls}`} title={state} />
}

export default function Dashboard() {
  const [state, setState] = createSignal<DashboardState>({
    sys: null,
    sysSrc: 'none',
    sysReason: '',
    plugins: [],
    alerts: [],
    loading: true,
  })

  async function load() {
    setState((s) => ({ ...s, loading: true }))

    // 1. 系统指标：先试监控插件，失败降级内核 metrics
    try {
      const sysData = await invokeApiFetch<SysMetrics>('/api/v1/invoke/monitor/monitor.system', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (sysData && (sysData.cpu || sysData.memory)) {
        setState((s) => ({ ...s, sysSrc: 'plugin', sysReason: '', sys: sysData }))
      } else {
        throw new Error('monitor 插件未返回系统数据')
      }
    } catch {
      try {
        const kernelData = await apiFetch<SysMetrics>('/api/v1/system/metrics')
        setState((s) => ({
          ...s,
          sysSrc: 'kernel',
          sysReason: 'monitor 插件不可用，已降级内核 metrics',
          sys: kernelData,
        }))
      } catch (err) {
        setState((s) => ({
          ...s,
          sysSrc: 'none',
          sysReason: (err as { message?: string }).message || '指标不可用',
          sys: null,
        }))
      }
    }

    // 2. 插件列表（从 system/info 拿，避免多一次请求）
    try {
      const info = await apiFetch<{ plugins: PluginBrief[] }>('/api/v1/system/info')
      setState((s) => ({ ...s, plugins: info.plugins || [] }))
    } catch {
      // 已在 Store / initSession 里处理
    }

    // 3. 告警（失败只让区块缺席，不阻塞概览）
    try {
      const alerts = await apiFetch<AlertBrief[]>('/api/v1/alerts')
      setState((s) => ({ ...s, alerts: alerts || [] }))
    } catch {
      // 静默跳过
    }

    setState((s) => ({ ...s, loading: false }))
  }

  // SolidJS 2.0: 组件 mount 时加载
  load()

  // 派生：指标 tone
  const cpuTone = () => {
    const p = state().sys?.cpu?.percent ?? null
    if (p === null) return 'na'
    if (p >= 90) return 'fail'
    if (p >= 80) return 'warn'
    return 'ok'
  }
  const memTone = () => {
    const p = state().sys?.memory?.percent ?? null
    if (p === null) return 'na'
    if (p >= 90) return 'fail'
    if (p >= 80) return 'warn'
    return 'ok'
  }
  const diskTone = () => {
    const disks = state().sys?.disks
    if (!disks || disks.length === 0) return 'na'
    const max = Math.max(...disks.map((d) => d.percent))
    if (max >= 90) return 'fail'
    if (max >= 80) return 'warn'
    return 'ok'
  }
  const loadTone = () => {
    const load = state().sys?.load?.avg_1m
    if (load === undefined || load === null) return 'na'
    // 核数未知，按通用口径：≥4 warn，≥8 fail
    if (load >= 8) return 'fail'
    if (load >= 4) return 'warn'
    return 'ok'
  }

  const critAlerts = () => state().alerts.filter((a) => a.level === 'crit').length
  const warnAlerts = () => state().alerts.filter((a) => a.level === 'warn').length
  const enabledPlugins = () => state().plugins.filter((p) => p.state === 'enabled').length
  const totalPlugins = () => state().plugins.length

  return (
    <div class="view dashboard-view">
      <Show when={state().loading}>
        <div class="loading-indicator">加载概览...</div>
      </Show>

      {/* 指标卡四件套 */}
      <div class="metric-row">
        {(() => {
          const sys = state().sys
          const disks = sys?.disks && sys.disks.length > 0 ? sys.disks : null
          const diskPct = disks ? Math.max(...disks.map((d) => d.percent)) : undefined
          return (
            <>
              <MetricCard
                label="CPU"
                value={sys?.cpu?.percent?.toFixed(1) ?? '—'}
                unit="%"
                percent={sys?.cpu?.percent}
                tone={cpuTone()}
              />
              <MetricCard
                label="内存"
                value={sys?.memory?.percent?.toFixed(1) ?? '—'}
                unit="%"
                percent={sys?.memory?.percent}
                tone={memTone()}
              />
              <MetricCard
                label="磁盘"
                value={diskPct !== undefined ? `${diskPct.toFixed(0)}%` : '—'}
                percent={diskPct}
                tone={diskTone()}
              />
              <MetricCard
                label="负载"
                value={sys?.load?.avg_1m?.toFixed(2) ?? '—'}
                tone={loadTone()}
              />
            </>
          )
        })()}
      </div>

      {/* 迷你趋势（Sparkline，复用 history 数组） */}
      <Show when={state().sysSrc === 'plugin' && state().sys?.history}>
        <div class="trend-row">
          <div class="trend-cell">
            <span class="trend-label">CPU 趋势</span>
            <Sparkline data={state().sys!.history!.cpu_percent || []} />
          </div>
          <div class="trend-cell">
            <span class="trend-label">内存趋势</span>
            <Sparkline data={state().sys!.history!.memory_percent || []} />
          </div>
        </div>
      </Show>

      {/* 信息提示（指标来源） */}
      <Show when={state().sysSrc !== 'plugin' && !state().loading}>
        <div class="info-hint">
          {state().sysSrc === 'kernel'
            ? 'monitor 插件未启用，指标来自内核 metrics（无历史曲线）'
            : `指标不可用：${state().sysReason}`}
        </div>
      </Show>

      {/* 插件状态 + 告警 两栏 */}
      <div class="two-col">
        {/* 插件状态 */}
        <div class="panel">
          <div class="panel-header">
            <h3>插件状态</h3>
            <span class="panel-sub">
              {enabledPlugins()}/{totalPlugins()} 启用
            </span>
          </div>
          <div class="plugin-status-list">
            <Show when={state().plugins.length === 0 && !state().loading}>
              <div class="empty-hint">还没有装任何插件</div>
            </Show>
            <For each={state().plugins}>
              {(p) => (
                <div class="plugin-status-row">
                  <StatusDot state={p.state} />
                  <span class="plugin-status-name">{p.name}</span>
                  <span class="plugin-status-tag">{p.lifecycle}</span>
                </div>
              )}
            </For>
          </div>
        </div>

        {/* 告警摘要 */}
        <div class="panel">
          <div class="panel-header">
            <h3>告警摘要</h3>
            <span class="panel-sub">
              <Show when={critAlerts() > 0}>
                <span class="crit-count">{critAlerts()} crit</span>
              </Show>
              <Show when={warnAlerts() > 0}>
                <span class="warn-count">{warnAlerts()} warn</span>
              </Show>
              <Show when={critAlerts() === 0 && warnAlerts() === 0}>正常</Show>
            </span>
          </div>
          <div class="alert-list">
            <Show when={state().alerts.length === 0}>
              <div class="empty-hint">无活跃告警</div>
            </Show>
            <For each={state().alerts.slice(0, 10)}>
              {(a) => (
                <div class={`alert-row level-${a.level}`}>
                  <span class="alert-level">{a.level.toUpperCase()}</span>
                  <span class="alert-msg">{a.message}</span>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </div>
  )
}
