// 监控视图的展示构件：指标卡、磁盘占比环、网络/温度/进程横条、阈值告警。
// 只做「数据 → JSX」：不发请求、不持业务状态。
//
// G-32 落点（本文件随 monitor 视图懒加载，不进首屏）：
//  1 按需加载；2 静态 SVG / DOM 不注册图表实例，不占 12 个 Canvas 额度；
//  5 静态占比优先 SVG（环形），排序条用 DOM 百分比宽度（天然响应式、文字不缩放）；
//  8 无动画、无 emphasis、无 markPoint；
// 11 每根柱 / 每个环都是可聚焦按钮，hover / 键盘 focus / 手机 tap 都出读数面板，数值带单位。
import { For, Show, createSignal } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { formatBytes } from '../../utils/format'
import type { DiskUsage, KernelMetrics, NetStat, ProcessInfo, ProcessesResult, SystemResult, TemperatureResult, ThermalZone, ThresholdAlert, Thresholds, Tone } from './types'
import { METRIC_LABEL, clampPct, fmtUptime, human, num, toneOf, withUnit } from './types'

/** 卡内小标签：点 + 文本双通道（颜色永不单独表达状态）。 */
export function Chip(props: { tone: Tone; text: string }) {
  return (
    <span class={`chip chip-${props.tone}`}>
      <span class={`dot ${props.tone === 'ok' || props.tone === 'warn' || props.tone === 'fail' ? props.tone : ''}`} aria-hidden="true" />
      <span>{props.text}</span>
    </span>
  )
}

/** 通用面板外壳（复用 main.css 的 .panel 结构与令牌）。 */
export function Panel(props: { title: string; meta?: JSX.Element; bodyClass?: string; children?: JSX.Element }) {
  return (
    <section class="panel kore-mon-panel">
      <header class="panel-head">
        <h2 class="panel-title">{props.title}</h2>
        <Show when={props.meta}>
          <span class="panel-meta">{props.meta}</span>
        </Show>
      </header>
      <div class={props.bodyClass ?? ''}>{props.children}</div>
    </section>
  )
}

/** 占用条：<80% 绿 / ≥80% 黄 / ≥90% 红；无数据不填充、不冒充 0%。 */
export function BarCell(props: { pct: number | null }) {
  const tone = () => toneOf(props.pct)
  return (
    <div class="kore-mon-barcell">
      <div class="kore-mon-bar" role="progressbar" aria-label="占用比例" aria-valuemin={0} aria-valuemax={100} aria-valuenow={props.pct === null ? undefined : Math.round(clampPct(props.pct))}>
        <span
          class="kore-mon-bar-fill"
          style={{
            width: `${props.pct === null ? 0 : clampPct(props.pct).toFixed(1)}%`,
            background: tone() === 'fail' ? 'var(--kore-danger)' : tone() === 'warn' ? 'var(--kore-warning)' : 'var(--kore-success)',
          }}
        />
      </div>
      <span class="kore-mon-pct">{props.pct === null ? '—' : `${props.pct.toFixed(1)}%`}</span>
    </div>
  )
}

function MetricCard(props: { title: string; value: string; unit?: string; note?: string; chipText?: string; chipTone?: Tone; extra?: JSX.Element }) {
  return (
    <article class="monitor-card">
      <div class="monitor-head">
        <span class="monitor-title">{props.title}</span>
        <Show when={props.chipText}>
          <Chip tone={props.chipTone ?? 'ok'} text={props.chipText!} />
        </Show>
      </div>
      <div class="monitor-value">
        <span class="monitor-num">{props.value}</span>
        <Show when={props.unit}>
          <span class="monitor-unit">{props.unit}</span>
        </Show>
      </div>
      {props.extra}
      <Show when={props.note}>
        <p class="monitor-note">{props.note}</p>
      </Show>
    </article>
  );
}

/** 插件数据四卡：CPU / 内存 / 负载 / 运行时长。 */
export function SystemCards(props: { data: SystemResult }) {
  const cpu = () => props.data.cpu ?? {}
  const memory = () => props.data.memory ?? {}
  const load = () => props.data.load ?? {}
  const uptime = () => props.data.uptime ?? {}
  const cpuPct = () => num(cpu().usage_percent)
  const memPct = () => num(memory().used_percent)
  return (
    <div class="monitor-grid">
      <MetricCard
        title="CPU 使用率"
        value={cpuPct() === null ? '—' : cpuPct()!.toFixed(1)}
        unit="%"
        note={`${num(cpu().cores) ?? '—'} 核 · 采样 ${num(cpu().sample_interval_ms) ?? '—'} ms`}
        chipText={cpuPct() === null ? undefined : cpuPct()! >= 80 ? '偏高' : '正常'}
        chipTone={toneOf(cpuPct())}
      />
      <MetricCard
        title="内存"
        value={human(memory().used_human, memory().used, formatBytes)}
        unit={`/ ${human(memory().total_human, memory().total, formatBytes)}`}
        note={`Swap ${num(memory().swap_total) ? `${human(memory().swap_used_human, memory().swap_used, formatBytes)} / ${human(memory().swap_total_human, memory().swap_total, formatBytes)}` : '未启用'}`}
        chipText={memPct() === null ? undefined : memPct()! >= 80 ? '偏高' : '正常'}
        chipTone={toneOf(memPct())}
        extra={<BarCell pct={memPct()} />}
      />
      <MetricCard
        title="负载"
        value={num(load().load1) === null ? '—' : load().load1!.toFixed(2)}
        note={`5 分钟 ${num(load().load5) === null ? '—' : load().load5!.toFixed(2)} · 15 分钟 ${num(load().load15) === null ? '—' : load().load15!.toFixed(2)}${num(load().running) === null ? '' : ` · 运行 ${load().running} / ${load().total}`}`}
      />
      <MetricCard
        title="运行时长"
        value={fmtUptime(num(uptime().uptime_s))}
        note={num(uptime().idle_s) === null ? '自内核启动' : `空闲累计 ${fmtUptime(num(uptime().idle_s))}`}
      />
    </div>
  )
}

/** 内核降级四卡：只用 /api/v1/system/metrics 的字段，不编造插件才有的数据。 */
export function KernelCards(props: { metrics: KernelMetrics }) {
  const pct = () => num(props.metrics.cpu_pct)
  const usedKib = () => num(props.metrics.disk_used_kib)
  const totalKib = () => num(props.metrics.disk_total_kib)
  const diskPct = () => (usedKib() !== null && totalKib() ? (usedKib()! / totalKib()!) * 100 : null)
  return (
    <div class="monitor-grid">
      <MetricCard
        title="CPU 使用率"
        value={pct() === null ? '—' : pct()!.toFixed(1)}
        unit="%"
        note="内核采样 · 仅总使用率"
        chipText={pct() === null ? undefined : pct()! >= 80 ? '偏高' : '正常'}
        chipTone={toneOf(pct())}
      />
      <MetricCard title="负载" value={num(props.metrics.load1) === null ? '—' : props.metrics.load1!.toFixed(2)} note="5 / 15 分钟需监控插件" />
      <MetricCard title="运行时长" value={fmtUptime(num(props.metrics.uptime_sec))} note="自内核启动" />
      <MetricCard
        title="磁盘（根分区汇总）"
        value={usedKib() === null ? '—' : (usedKib()! / 1048576).toFixed(1)}
        unit={totalKib() === null ? '' : `/ ${(totalKib()! / 1048576).toFixed(1)} GiB`}
        note="内核汇总值；逐挂载点 / inode 需监控插件"
        extra={<BarCell pct={diskPct()} />}
      />
      <MetricCard
        title="主壳内存"
        value={num(props.metrics.rss_kib) === null ? '—' : (props.metrics.rss_kib! / 1024).toFixed(1)}
        unit="MiB"
        note={`goroutine ${num(props.metrics.goroutines) ?? '—'} · fd ${num(props.metrics.fds) ?? '—'}`}
      />
    </div>
  )
}

// ===== 读数面板：横条 / 环共用一套 Tip =====

interface TipRow {
  text: string
  tone?: string
}

interface TipContent {
  title?: string
  rows: TipRow[]
}

interface TipState {
  content: TipContent
  x: number
  y: number
}

function placeTip(host: HTMLElement, clientX: number, clientY: number): { x: number; y: number } {
  const rect = host.getBoundingClientRect()
  const width = 280
  const height = 120
  return {
    x: Math.max(4, Math.min(clientX - rect.left + 14, Math.max(4, rect.width - width - 4))),
    y: Math.max(4, Math.min(clientY - rect.top + 14, Math.max(4, rect.height - height - 4))),
  }
}

function TipBox(props: { state: TipState | null }) {
  return (
    <Show when={props.state}>
      {(state) => (
        <div class="kore-mon-tip is-open" role="status" style={{ left: `${state().x}px`, top: `${state().y}px` }}>
          <Show when={state().content.title}>
            <div class="kore-mon-tip-time">{state().content.title}</div>
          </Show>
          <For each={state().content.rows}>
            {(row) => (
              <div class="kore-mon-tip-row">
                <Show when={row.tone}>
                  <i class="kore-mon-tip-dot" style={{ background: row.tone! }} aria-hidden="true" />
                </Show>
                <span class="kore-mon-tip-val">{row.text}</span>
              </div>
            )}
          </For>
        </div>
      )}
    </Show>
  )
}

interface BarItem {
  id: string
  name: string
  value: number
  display: string
  tone?: 'warn' | 'fail' | 'alt'
  readout: () => TipContent
}

function BarList(props: { items: BarItem[]; max: number; note?: string; ariaLabel: string }) {
  const [tip, setTip] = createSignal<TipState | null>(null)
  let host!: HTMLDivElement

  const show = (item: BarItem, clientX: number, clientY: number): void => {
    const pos = placeTip(host, clientX, clientY)
    setTip({ content: item.readout(), ...pos })
  }

  const showAtElement = (item: BarItem, element: Element): void => {
    const rect = element.getBoundingClientRect()
    show(item, rect.left + rect.width / 2, rect.top + rect.height / 2)
  }

  const ratio = (value: number): number => (props.max > 0 ? Math.max(0, Math.min(1, value / props.max)) : 0)

  return (
    <div class="kore-mon-readout-host" ref={(el) => (host = el)}>
      <div class="kore-mon-bars" role="group" aria-label={props.ariaLabel}>
        <For each={props.items}>
          {(item) => (
            <button
              type="button"
              class="kore-mon-bar-row"
              aria-label={`${item.name}：${item.display}`}
              onPointerEnter={(event) => show(item, event.clientX, event.clientY)}
              onPointerDown={(event) => show(item, event.clientX, event.clientY)}
              onFocus={(event) => showAtElement(item, event.currentTarget)}
              onBlur={() => setTip(null)}
            >
              <span class="kore-mon-bar-name">{item.name}</span>
              <span class="kore-mon-bar-track" aria-hidden="true">
                {/* 合并重复的 class：数组里保留原条件对象，避免同名属性两次。 */}
                <span
                  class={[
                    'kore-mon-bar-fill',
                    { 'is-warn': item.tone === 'warn', 'is-fail': item.tone === 'fail', 'is-alt': item.tone === 'alt' },
                  ]}
                  style={{ width: `${(ratio(item.value) * 100).toFixed(1)}%` }}
                />
              </span>
              <span class="kore-mon-bar-val">{item.display}</span>
            </button>
          )}
        </For>
      </div>
      <Show when={props.note}>
        <p class="kore-mon-bar-note">{props.note}</p>
      </Show>
      <TipBox state={tip()} />
    </div>
  )
}

/** 磁盘容量：环形占比（静态 → SVG），精确值进读数面板。 */
export function DiskPanel(props: { disks: DiskUsage[] }) {
  const [tip, setTip] = createSignal<TipState | null>(null)
  let host!: HTMLDivElement
  const radius = 34
  const circumference = 2 * Math.PI * radius

  const show = (disk: DiskUsage, clientX: number, clientY: number): void => {
    const pct = num(disk.used_percent)
    const pos = placeTip(host, clientX, clientY)
    setTip({
      content: {
        title: `${disk.mount ?? '—'}${disk.fs_type ? ` · ${disk.fs_type}` : ''}`,
        rows: [
          { text: `占用 ${withUnit(pct, '%')}`, tone: 'var(--kore-info)' },
          { text: `已用 ${human(disk.used_human, disk.used, formatBytes)}` },
          { text: `可用 ${human(disk.avail_human, disk.avail, formatBytes)}` },
          { text: `总量 ${human(disk.total_human, disk.total, formatBytes)}` },
        ],
      },
      ...pos,
    })
  }

  return (
    <Panel title="磁盘容量">
      <Show
        when={props.disks.length > 0}
        fallback={<p class="panel-empty">无可用块设备挂载点</p>}
      >
        <div class="kore-mon-readout-host" ref={(el) => (host = el)}>
          <div class="kore-mon-donuts">
            <For each={props.disks}>
              {(disk) => {
                const pct = () => num(disk.used_percent)
                const tone = () => toneOf(pct())
                const stroke = () =>
                  tone() === 'fail'
                    ? 'var(--kore-danger)'
                    : tone() === 'warn'
                      ? 'var(--kore-warning)'
                      : 'var(--kore-info)'
                return (
                  <button
                    type="button"
                    class="kore-mon-donut"
                    aria-label={`${disk.mount ?? '挂载点'}：占用 ${withUnit(pct(), '%')}，已用 ${human(disk.used_human, disk.used, formatBytes)}，总量 ${human(disk.total_human, disk.total, formatBytes)}`}
                    onPointerEnter={(event) => show(disk, event.clientX, event.clientY)}
                    onPointerDown={(event) => show(disk, event.clientX, event.clientY)}
                    onFocus={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect()
                      show(disk, rect.left + rect.width / 2, rect.top + rect.height / 2)
                    }}
                    onBlur={() => setTip(null)}
                  >
                    <svg viewBox="0 0 84 84" aria-hidden="true">
                      <circle cx="42" cy="42" r={radius} fill="none" stroke="var(--kore-bg-0)" stroke-width="9" />
                      <circle
                        cx="42"
                        cy="42"
                        r={radius}
                        fill="none"
                        stroke-width="9"
                        stroke-linecap="round"
                        stroke={stroke()}
                        stroke-dasharray={`${((circumference * (pct() === null ? 0 : clampPct(pct()!))) / 100).toFixed(2)} ${circumference.toFixed(2)}`}
                        transform="rotate(-90 42 42)"
                      />
                      <text x="42" y="42" text-anchor="middle" dominant-baseline="central" fill="var(--kore-text-1)" font-size="15" font-weight="600">
                        {pct() === null ? '—' : `${clampPct(pct()!).toFixed(0)}%`}
                      </text>
                    </svg>
                    <span class="kore-mon-donut-cap">{disk.mount ?? '—'}</span>
                    <span class="kore-mon-donut-sub">
                      {human(disk.used_human, disk.used, formatBytes)} / {human(disk.total_human, disk.total, formatBytes)}
                    </span>
                  </button>
                )
              }}
            </For>
          </div>
          <p class="kore-mon-bar-note">环心是占用比，下方是已用 / 总量；悬停、Tab 聚焦或手机点按看精确值（含单位）。</p>
          <TipBox state={tip()} />
        </div>
      </Show>
    </Panel>
  )
}

/** 网络：后端只有累计计数器（无历史、无速率），故画累计收发对比，不伪造速率折线。 */
export function NetworkPanel(props: { network: NetStat[] }) {
  const items = (): BarItem[] => {
    const rows: BarItem[] = []
    for (const net of props.network) {
      const name = net.name ?? '—'
      rows.push({
        id: `${name}-rx`,
        name: `${name} 收`,
        value: num(net.rx_bytes) ?? 0,
        display: human(net.rx_human, net.rx_bytes, formatBytes),
        readout: () => ({
          title: `${name} · 接收`,
          rows: [
            { text: `累计 ${human(net.rx_human, net.rx_bytes, formatBytes)}`, tone: 'var(--kore-info)' },
            { text: `包 ${num(net.rx_packets) ?? 0} · 错误 ${num(net.rx_errors) ?? 0}` },
          ],
        }),
      })
      rows.push({
        id: `${name}-tx`,
        name: `${name} 发`,
        value: num(net.tx_bytes) ?? 0,
        display: human(net.tx_human, net.tx_bytes, formatBytes),
        tone: 'alt',
        readout: () => ({
          title: `${name} · 发送`,
          rows: [
            { text: `累计 ${human(net.tx_human, net.tx_bytes, formatBytes)}`, tone: 'var(--kore-text-3)' },
            { text: `包 ${num(net.tx_packets) ?? 0} · 错误 ${num(net.tx_errors) ?? 0}` },
          ],
        }),
      })
    }
    return rows
  }

  return (
    <Panel title="网络累计收发">
      <Show
        when={props.network.length > 0}
        fallback={<p class="panel-empty">无网络接口数据（loopback 已排除）</p>}
      >
        <BarList
          ariaLabel="各网卡累计收发字节"
          items={items()}
          max={props.network.reduce((m, n) => Math.max(m, num(n.rx_bytes) ?? 0, num(n.tx_bytes) ?? 0), 0)}
          note="网卡累计计数器（不是速率）：monitor.system 只返回累计收/发，速率需要两次采样求差；本页按次刷新，所以这里给累计对比而不是折线。"
        />
      </Show>
    </Panel>
  )
}

/** 温度：后端只给当前读数（无历史），用当前值横条，不伪造趋势折线。 */
export function TemperaturePanel(props: { result: TemperatureResult | null; loading: boolean; error: string }) {
  const zones = (): ThermalZone[] => props.result?.zones ?? []
  const items = (): BarItem[] =>
    zones().map((zone, index) => {
      const temp = num(zone.temp_c)
      const name = zone.zone ?? `zone${index}`
      return {
        id: name,
        name,
        value: temp ?? 0,
        display: temp === null ? '—' : `${temp.toFixed(1)}°C`,
        tone: temp === null ? undefined : temp >= 80 ? 'fail' : temp >= 70 ? 'warn' : undefined,
        readout: () => ({
          title: `${name}${zone.type ? ` · ${zone.type}` : ''}`,
          rows: [
            { text: `当前 ${withUnit(temp, '°C')}`, tone: 'var(--kore-warning)' },
            { text: '刻度 0–100°C · ≥70 警告 / ≥80 严重' },
          ],
        }),
      }
    })

  return (
    <Panel title="温度">
      <Show when={!props.loading} fallback={<p class="panel-empty">正在读取温度…</p>}>
        <Show
          when={props.error === ''}
          fallback={<p class="panel-empty">温度读取失败：{props.error}</p>}
        >
          <Show
            when={props.result && props.result.available !== false && zones().length > 0}
            fallback={<p class="panel-empty">本机不支持温度读取</p>}
          >
            <BarList
              ariaLabel="各热区当前温度"
              items={items()}
              max={100}
              note="每行一个传感器 / 热区；monitor.temperature 只给当前值，没有历史序列。"
            />
          </Show>
        </Show>
      </Show>
    </Panel>
  )
}

/** 进程 Top：横条为主，PID / RSS / 线程进读数面板。 */
export function ProcessPanel(props: {
  procs: ProcessesResult | null
  error: string
  sort: 'cpu' | 'mem'
  onSort: (sort: 'cpu' | 'mem') => void
}) {
  const items = (): BarItem[] => {
    const list: ProcessInfo[] = props.procs?.items ?? []
    const byMem = props.procs?.sort === 'mem'
    return list.map((proc, index) => {
      const cpu = num(proc.cpu_percent)
      const mem = num(proc.mem_percent)
      const value = (byMem ? mem : cpu) ?? 0
      const name = proc.comm ?? proc.name ?? '—'
      return {
        id: `${proc.pid ?? index}`,
        name,
        value,
        display: byMem ? withUnit(mem, '%') : withUnit(cpu, '%'),
        tone: value >= 80 ? 'fail' : value >= 50 ? 'warn' : undefined,
        readout: () => ({
          title: `${name} · PID ${proc.pid ?? '—'}`,
          rows: [
            { text: `CPU ${withUnit(cpu, '%')}`, tone: 'var(--kore-info)' },
            { text: `内存 ${human(proc.mem_rss_human, proc.mem_rss_bytes, formatBytes)}（${withUnit(mem, '%')}）`, tone: 'var(--kore-success)' },
            { text: `线程 ${num(proc.threads) ?? '—'}` },
          ],
        }),
      }
    })
  }

  const max = (): number => {
    const byMem = props.procs?.sort === 'mem'
    const list: ProcessInfo[] = props.procs?.items ?? []
    return Math.max(1, list.reduce((m, p) => Math.max(m, (byMem ? num(p.mem_percent) : num(p.cpu_percent)) ?? 0), 0))
  }

  return (
    <Panel
      title="进程 Top10"
      meta={
        <span class="kore-mon-proc-head">
          <button type="button" class="btn kore-mon-sort" aria-pressed={props.sort === 'cpu' ? 'true' : 'false'} onClick={() => props.onSort('cpu')}>
            按 CPU
          </button>
          <button type="button" class="btn kore-mon-sort" aria-pressed={props.sort === 'mem' ? 'true' : 'false'} onClick={() => props.onSort('mem')}>
            按内存
          </button>
        </span>
      }
    >
      <Show when={props.error === ''} fallback={<p class="panel-empty">进程读取失败：{props.error}</p>}>
        <Show when={props.procs} fallback={<p class="panel-empty">正在读取进程…</p>}>
          <Show
            when={(props.procs!.items?.length ?? 0) > 0}
            fallback={<p class="panel-empty">无进程数据</p>}
          >
            <BarList
              ariaLabel="进程 CPU / 内存占用"
              items={items()}
              max={max()}
              note={`按 ${props.procs!.sort === 'mem' ? '内存' : 'CPU'} 排序；柱长按本次采样最大值归一，右侧是读数值。`}
            />
          </Show>
          <p class="kore-mon-proc-meta">
            共 {num(props.procs!.total) ?? props.procs!.items?.length ?? 0} 个进程 · 单次采样{' '}
            {num(props.procs!.sample_interval_ms) ?? '—'} ms · CPU% 按单核归一
            <a class="kore-mon-all" href="#/monitor/process" title="打开进程页查看全部进程并结束进程">
              查看全部 →
            </a>
          </p>
        </Show>
      </Show>
    </Panel>
  )
}

/** 阈值 0 在插件里表示关闭该指标告警，不能显示成「0%」。 */
function thresholdText(value: number): string {
  return value === 0 ? '已关闭' : `${value}%`
}

/** 阈值告警面板：alerts 由后端按本次 thresholds 计算；级别色 + 人话 + 怎么办。 */
export function AlertPanel(props: { alerts: ThresholdAlert[]; thresholds: Thresholds }) {
  return (
    <Panel title="阈值告警">
      <Show
        when={props.alerts.length > 0}
        fallback={
          <div class="kore-mon-alert-ok">
            <Chip tone="ok" text="全部正常" />
            <span class="kore-mon-muted">
              CPU / 内存 / 磁盘阈值：{thresholdText(props.thresholds.cpu_percent)} /{' '}
              {thresholdText(props.thresholds.memory_percent)} / {thresholdText(props.thresholds.disk_percent)}
              ；超过阈值时这里会出现告警与处理建议
            </span>
          </div>
        }
      >
        <div class="kore-mon-alerts">
          <p class="kore-mon-alert-hint">
            以下告警会记入告警中心；只有你在「设置 → 通知通道」显式启用后，才会向你配置的地址推送。
          </p>
          <For each={props.alerts}>
            {(alert) => {
              const critical = () => alert.level === 'critical'
              return (
                <div class={{ 'kore-mon-alert': true, 'is-critical': critical() }}>
                  <div class="kore-mon-alert-head">
                    <Chip tone={critical() ? 'fail' : 'warn'} text={`${critical() ? '严重' : '警告'} · ${METRIC_LABEL[alert.metric ?? ''] ?? alert.metric ?? '指标'}`} />
                    <span class="kore-mon-alert-val">
                      {num(alert.current) === null ? '—' : `${alert.current!.toFixed(1)}%`} / 阈值{' '}
                      {num(alert.threshold) === null ? '—' : `${alert.threshold}%`}
                    </span>
                  </div>
                  <p class="kore-mon-alert-hint">{alert.hint ? `怎么办：${alert.hint}` : '超过阈值，请检查对应资源占用'}</p>
                </div>
              )
            }}
          </For>
        </div>
      </Show>
    </Panel>
  )
}
