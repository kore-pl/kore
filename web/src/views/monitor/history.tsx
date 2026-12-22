// 历史曲线：时间范围分桶 + 自研 Canvas 折线（零图表库 / 零动画 / hover 与 tap 读数面板）。
//
// G-32 / FRONTEND §13 落点：
//  1 按需加载：本文件随 monitor 视图懒加载，不进首屏；
//  2 实例上限：图表注册表硬上限 MAX_CHARTS=12，第 13 个创建直接抛错（本页最多 4 个）；
//  4 时序折线：Canvas + LTTB 采样 + 单帧增量重绘（不重建 DOM / canvas）+ 无动画；
//  5 渲染器：时序用 Canvas；静态占比在 cards.tsx 用 SVG；
//  6 销毁：组件卸载 / 切范围进空态时取消 rAF、清引用、canvas 尺寸归零并注销实例；
//  7 resize：模块内唯一监听 + 100ms 防抖，实例清零即解绑；
//  9 单图 ≤1000 点：尾部截断，再按可视宽度做 LTTB；
// 11 每点可读：hover / 键盘方向键 / 手机点按都出面板，数值带单位，<12 点直接标注；
// 12 层级与刻度：tip 在无 overflow 的图表容器内绝对定位，Y 轴 ≥3 档带单位、X 轴 ≥2 档时间刻度，
//    窄屏 X 刻度抽稀到 ≤3 档。
import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js'
import { effectiveTheme } from '../../store/theme'
import type { HistoryResult, Thresholds } from './types'
import { num, withUnit } from './types'

export interface SeriesDef {
  key: 'cpu_percent' | 'memory_percent' | 'load1' | 'disk_percent'
  label: string
  unit: string
  /** 主题令牌名（布局时读一次 computedStyle，不硬编码颜色）。 */
  ink: string
  pct: boolean
  thresholdSource: 'cpu_percent' | 'memory_percent' | 'disk_percent' | 'cores'
}

/** 四条曲线：CPU / 内存 / 负载 / 磁盘（负载不是百分比，按核数换算参照线）。 */
export const SERIES: SeriesDef[] = [
  { key: 'cpu_percent', label: 'CPU', unit: '%', ink: '--kore-info', pct: true, thresholdSource: 'cpu_percent' },
  { key: 'memory_percent', label: '内存', unit: '%', ink: '--kore-success', pct: true, thresholdSource: 'memory_percent' },
  { key: 'load1', label: '负载', unit: '', ink: '--kore-text-3', pct: false, thresholdSource: 'cores' },
  { key: 'disk_percent', label: '磁盘', unit: '%', ink: '--kore-warning', pct: true, thresholdSource: 'disk_percent' },
]

/** 单序列点数硬上限；超出尾部截断（保留最近的点）。 */
export const MAX_POINTS = 1000
/** 单页图表实例上限（G-32 判据 2）；第 13 个创建被硬拒绝。 */
export const MAX_CHARTS = 12
const RESIZE_DEBOUNCE_MS = 100
const CHART_PAD = 22
const SMALL_POINTS = 12
const MAX_BUCKETS = 720
const DAY_MS = 24 * 60 * 60 * 1000
const BUCKET_5MIN = 5 * 60 * 1000
const BUCKET_1H = 60 * 60 * 1000

export type RangeId = 'today' | 'yesterday' | 'week' | 'custom'

/**
 * 一键开启采样的预填（只导航 + 预填，不自动创建任务）：
 * 推荐 A 档与 scheduler 周期相等——每小时一次 + 历史间隔 3600s，避免「采了但不落点」。
 * 键名与形状是 tasks 视图消费的契约（web/src/views/tasks/index.tsx applyTaskDraft）。
 */
const SAMPLE_DRAFT = {
  type: 'plugin',
  plugin: 'monitor',
  method: 'monitor.sample',
  schedule: '0 * * * *',
  comment: '监控连续采样（每小时）',
  params: { history_points: 720, history_interval_s: 3600 },
}
const TASK_DRAFT_KEY = 'kore:task-draft:v1'

export const RANGE_OPTIONS: { id: RangeId; label: string }[] = [
  { id: 'today', label: '今天' },
  { id: 'yesterday', label: '昨天' },
  { id: 'week', label: '7 天' },
  { id: 'custom', label: '自定义' },
]

// ===== 纯函数：窗口与分桶（可 Node 断言，不依赖 DOM） =====

/** 本地日期起点（00:00:00.000）。 */
export function dayStart(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** YYYY-MM-DD 按本地时区解析；非法返回 null。 */
/** 毫秒时间戳 → 本地 YYYY-MM-DD（日期输入框的默认值，不用 UTC 切片避免跨日偏差）。 */
export function localDateInput(ms: number): string {
  const d = new Date(ms)
  const p2 = (v: number) => (v < 10 ? `0${v}` : String(v))
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}

export function parseDateInput(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const [y, m, d] = text.split('-').map((v) => Number(v))
  const date = new Date(y, m - 1, d, 0, 0, 0, 0)
  return Number.isNaN(date.getTime()) ? null : date.getTime()
}

/**
 * 时间窗口 [start,end]（闭区间）：
 * 今天=今日 00:00 → 现在；昨天=前一日全天；7 天=最近 7×24h → 现在；
 * 自定义=from 00:00 → to 次日 00:00（含结束日全天，端点颠倒自动交换）。
 * now 可注入，便于纯函数断言。
 */
export function rangeWindow(range: RangeId, from: string, to: string, now?: number): [number, number] | null {
  const t = typeof now === 'number' ? now : Date.now()
  const today = dayStart(t)
  if (range === 'yesterday') return [today - DAY_MS, today]
  if (range === 'week') return [t - 7 * DAY_MS, t]
  if (range === 'custom') {
    let a = parseDateInput(from)
    let b = parseDateInput(to)
    if (a === null || b === null) return null
    if (b < a) [a, b] = [b, a]
    return [a, b + DAY_MS]
  }
  return [today, t]
}

export interface Bucketed {
  ts: number[]
  columns: Record<string, number[]>
  rawCount: number
  bucketMs: number
  start: number
  end: number
}

/**
 * 按窗口筛选原始点并按 bucketMs 分桶，每桶取末值（时间戳用桶首，X 轴落在时间刻度上）。
 * 桶数上限 720：会超时把 bucketMs 放大到 ceil(span/720)，不丢末值语义、不造伪均值。
 */
export function bucketHistory(
  history: HistoryResult | null | undefined,
  range: RangeId,
  from: string,
  to: string,
  now?: number,
): Bucketed {
  const win = rangeWindow(range, from, to, now)
  const tsSource = Array.isArray(history?.timestamps) ? history!.timestamps! : []
  const empty: Bucketed = {
    ts: [],
    columns: Object.fromEntries(SERIES.map((s) => [s.key, [] as number[]])),
    rawCount: 0,
    bucketMs: 0,
    start: win ? win[0] : 0,
    end: win ? win[1] : 0,
  }
  if (!win) return empty

  const inWindow: number[] = []
  tsSource.forEach((value, index) => {
    const t = num(value)
    if (t !== null && t >= win[0] && t <= win[1]) inWindow.push(index)
  })
  empty.rawCount = inWindow.length
  if (inWindow.length === 0) return empty

  const span = Math.max(1, win[1] - win[0])
  let bucketMs = range === 'yesterday' || range === 'today' ? BUCKET_5MIN : BUCKET_1H
  if (range === 'custom') bucketMs = Math.max(60 * 1000, Math.ceil(span / MAX_BUCKETS / 60000) * 60000)
  if (Math.ceil(span / bucketMs) > MAX_BUCKETS) bucketMs = Math.ceil(span / MAX_BUCKETS)
  empty.bucketMs = bucketMs

  const lastByBucket = new Map<number, number>()
  for (const index of inWindow) {
    const key = Math.floor(num(tsSource[index])! / bucketMs) * bucketMs
    lastByBucket.set(key, index) // ts 单调递增，后写覆盖即末值
  }
  const keys = [...lastByBucket.keys()].sort((a, b) => a - b)
  for (const key of keys) {
    const index = lastByBucket.get(key)!
    empty.ts.push(key)
    for (const series of SERIES) {
      const column = Array.isArray(history?.[series.key]) ? history![series.key]! : []
      empty.columns[series.key].push(num(column[index]) ?? 0)
    }
  }
  return empty
}

/**
 * LTTB（Largest Triangle Three Buckets）：保留首尾点，target 为目标点数。
 * xs/ys 等长且按 x 递增，返回保留点的下标数组。
 */
export function lttbSample(xs: number[], ys: number[], target: number): number[] {
  const n = ys.length
  const out: number[] = []
  if (n === 0 || target <= 0) return out
  if (target >= n || target < 3) {
    for (let i = 0; i < n; i++) out.push(i)
    return out
  }
  const every = (n - 2) / (target - 2)
  out.push(0)
  let a = 0
  for (let i = 0; i < target - 2; i++) {
    const c0 = Math.floor(i * every) + 1
    const c1 = Math.max(c0 + 1, Math.min(Math.floor((i + 1) * every) + 1, n - 1))
    const n0 = Math.floor((i + 1) * every) + 1
    const n1 = Math.max(n0 + 1, Math.min(Math.floor((i + 2) * every) + 1, n))
    let ax = 0
    let ay = 0
    const count = n1 - n0
    for (let j = n0; j < n1; j++) {
      ax += xs[j]
      ay += ys[j]
    }
    if (count > 0) {
      ax /= count
      ay /= count
    } else {
      ax = xs[n - 1]
      ay = ys[n - 1]
    }
    let best = -1
    let pick = c0
    for (let j = c0; j < c1; j++) {
      const area = Math.abs((xs[a] - ax) * (ys[j] - ys[a]) - (xs[a] - xs[j]) * (ay - ys[a]))
      if (area > best) {
        best = area
        pick = j
      }
    }
    out.push(pick)
    a = pick
  }
  out.push(n - 1)
  return out
}

function clockText(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const p2 = (v: number) => (v < 10 ? `0${v}` : String(v))
  return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`
}

function cssVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
  const value = style.getPropertyValue(name).trim()
  return value || fallback
}

// ===== 图表注册表：实例计数 / 单 resize 监听 / 硬上限 =====

interface ChartInstance {
  layout: () => void
  dispose: () => void
  ownsTarget: (target: EventTarget | null) => boolean
  unpin: () => void
}

const instances = new Set<ChartInstance>()
const pinned = new Set<ChartInstance>()
let resizeBound = false
let resizeTimer: ReturnType<typeof setTimeout> | null = null
let outsideBound = false

function onWindowResize(): void {
  if (resizeTimer) clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    resizeTimer = null
    for (const chart of instances) chart.layout()
  }, RESIZE_DEBOUNCE_MS)
}

function bindResize(): void {
  if (resizeBound) return
  resizeBound = true
  window.addEventListener('resize', onWindowResize)
}

function unbindResize(): void {
  if (resizeTimer) {
    clearTimeout(resizeTimer)
    resizeTimer = null
  }
  if (!resizeBound) return
  resizeBound = false
  window.removeEventListener('resize', onWindowResize)
}

function onOutsidePointer(event: PointerEvent): void {
  for (const chart of [...pinned]) {
    if (!chart.ownsTarget(event.target)) chart.unpin()
  }
}

function bindOutside(): void {
  if (outsideBound) return
  outsideBound = true
  document.addEventListener('pointerdown', onOutsidePointer, true)
}

function unbindOutside(): void {
  if (!outsideBound) return
  outsideBound = false
  document.removeEventListener('pointerdown', onOutsidePointer, true)
}

function setPinned(chart: ChartInstance, value: boolean): void {
  if (value) {
    pinned.add(chart)
    bindOutside()
  } else {
    pinned.delete(chart)
    if (pinned.size === 0) unbindOutside()
  }
}

function registerChart(chart: ChartInstance): void {
  if (instances.size >= MAX_CHARTS) throw new Error(`图表数量已达上限 ${MAX_CHARTS}，请拆分页面后再试`)
  instances.add(chart)
  bindResize()
}

function unregisterChart(chart: ChartInstance): void {
  setPinned(chart, false)
  instances.delete(chart)
  if (instances.size === 0) unbindResize()
}

/** 当前活动图表实例数（G-32 判据 2 / 6 的验收断言入口）。 */
export function chartCount(): number {
  return instances.size
}

/** 主动销毁全部实例（验收脚本用；正常路径由组件卸载驱动）。 */
export function disposeAllCharts(): void {
  for (const chart of [...instances]) chart.dispose()
}

// ===== Canvas 折线组件 =====

interface TipModel {
  time: string
  value: string
}

export interface LineChartProps {
  series: SeriesDef
  ts: number[]
  values: number[]
  cores: number | null
  /** 参照线（阈值）；负载曲线传核数。 */
  threshold: number | null
  /** 参照线说明文案（如「阈值 90%」）。 */
  thresholdNote: string
  /** 后端采样间隔（秒），进 aria 摘要。 */
  intervalS: number | null
}

export function LineChart(props: LineChartProps) {
  let canvas!: HTMLCanvasElement
  let box!: HTMLDivElement
  let tip!: HTMLDivElement
  let tipTime!: HTMLDivElement
  let tipVal!: HTMLSpanElement

  let ctx: CanvasRenderingContext2D | null = null
  let grid: HTMLCanvasElement | null = null
  let width = 0
  let height = 0
  let dpr = 0
  let ink = ''
  let gridInk = ''
  let refInk = ''
  let crossInk = ''
  let xs: number[] = []
  let ys: number[] = []
  let max = 1
  let raf = 0
  let hover: number | null = null
  let isPinned = false
  let disposed = false

  const latest = createMemo(() => {
    const finite = props.values.filter((v) => Number.isFinite(v))
    return finite.length > 0 ? finite[finite.length - 1] : null
  })

  function schedule(): void {
    if (raf || disposed) return
    raf = window.requestAnimationFrame(() => {
      raf = 0
      draw()
    })
  }

  function layout(force = false): void {
    if (!canvas || disposed) return
    const rect = canvas.getBoundingClientRect()
    let w = Math.round(rect.width) || canvas.clientWidth || 320
    let h = Math.round(rect.height) || 132
    if (w < 40) w = 40
    if (h < 40) h = 40
    const nextDpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    if (!force && w === width && h === height && nextDpr === dpr && grid) return
    width = w
    height = h
    dpr = nextDpr
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    const style = window.getComputedStyle(canvas)
    ink = cssVar(style, props.series.ink, style.color)
    gridInk = cssVar(style, '--kore-border-2', style.color)
    refInk = cssVar(style, '--kore-danger', style.color)
    crossInk = cssVar(style, '--kore-text-3', style.color)
    grid = document.createElement('canvas')
    grid.width = canvas.width
    grid.height = canvas.height
    const g = grid.getContext('2d')
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.strokeStyle = gridInk
      g.lineWidth = 1
      const plot = Math.max(10, h - 2 * CHART_PAD)
      for (let i = 0; i <= 2; i++) {
        const y = Math.round(h - CHART_PAD - plot * (i / 2)) + 0.5
        g.beginPath()
        g.moveTo(CHART_PAD, y)
        g.lineTo(w - CHART_PAD, y)
        g.stroke()
      }
    }
    schedule()
  }

  function axisFmt(value: number, unit: string): string {
    const text =
      Math.abs(value) >= 1000
        ? `${(value / 1000).toFixed(1)}k`
        : Math.abs(value) >= 10
          ? Math.round(value).toString()
          : value.toFixed(1)
    return text + (unit ? unit.charAt(0) : '')
  }

  function drawAxes(g: CanvasRenderingContext2D): void {
    const plot = Math.max(10, height - 2 * CHART_PAD)
    g.font = '10px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
    g.textBaseline = 'middle'
    g.textAlign = 'left'
    g.fillStyle = crossInk
    for (let i = 0; i <= 2; i++) {
      const value = max * (i / 2)
      const y = Math.round(height - CHART_PAD - plot * (i / 2))
      g.fillText(axisFmt(value, props.series.unit), 2, y)
    }
    const n = xs.length
    if (n < 2) return
    g.textBaseline = 'bottom'
    const ticks = width < 360 ? 2 : width < 640 ? 3 : 4
    for (let i = 0; i < ticks; i++) {
      // ticks 由上一行限定为 2|3|4，不可能等于 1：去掉无交集的分支。
      const frac = i / (ticks - 1)
      const index = Math.round(frac * (n - 1))
      const x = CHART_PAD + (width - 2 * CHART_PAD) * frac
      g.textAlign = i === 0 ? 'left' : i === ticks - 1 ? 'right' : 'center'
      g.fillText(clockText(xs[index]).slice(0, 5) || '—', x, height - 2)
    }
  }

  function draw(): void {
    if (!ctx || !width || !height || disposed) return
    const g = ctx
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    if (grid) g.drawImage(grid, 0, 0)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawAxes(g)
    const plot = Math.max(10, height - 2 * CHART_PAD)
    if (props.threshold !== null && props.threshold > 0) {
      const y = Math.round(height - CHART_PAD - plot * Math.min(1, props.threshold / max)) + 0.5
      g.strokeStyle = refInk
      g.lineWidth = 1
      g.setLineDash([4, 3])
      g.beginPath()
      g.moveTo(CHART_PAD, y)
      g.lineTo(width - CHART_PAD, y)
      g.stroke()
      g.setLineDash([])
    }
    const n = ys.length
    if (n < 2) return
    const target = Math.min(MAX_POINTS, Math.max(2, Math.round(width)))
    const picks = n > target ? lttbSample(xs, ys, target) : null
    g.strokeStyle = ink
    g.lineWidth = 2
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.beginPath()
    const count = picks ? picks.length : n
    for (let i = 0; i < count; i++) {
      const index = picks ? picks[i] : i
      const x = CHART_PAD + ((width - 2 * CHART_PAD) * index) / Math.max(1, n - 1)
      const y = height - CHART_PAD - (plot * Math.max(0, Math.min(max, ys[index]))) / max
      if (i === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
    if (!picks && n > 0 && n <= SMALL_POINTS) {
      g.font = '10px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
      g.textAlign = 'center'
      g.textBaseline = 'bottom'
      g.fillStyle = ink
      for (let i = 0; i < n; i++) {
        const x = CHART_PAD + ((width - 2 * CHART_PAD) * i) / Math.max(1, n - 1)
        const y = height - CHART_PAD - (plot * Math.max(0, Math.min(max, ys[i]))) / max
        g.fillText(ys[i].toFixed(1) + (props.series.unit || ''), x, Math.max(8, y - 4))
      }
    }
    if (hover !== null && hover >= 0 && hover < n) {
      const x = CHART_PAD + ((width - 2 * CHART_PAD) * hover) / Math.max(1, n - 1)
      const y = height - CHART_PAD - (plot * Math.max(0, Math.min(max, ys[hover]))) / max
      g.strokeStyle = crossInk
      g.lineWidth = 1
      g.setLineDash([3, 3])
      g.beginPath()
      g.moveTo(x, CHART_PAD)
      g.lineTo(x, height - CHART_PAD)
      g.stroke()
      g.setLineDash([])
      g.fillStyle = ink
      g.beginPath()
      g.arc(x, y, 3.2, 0, Math.PI * 2)
      g.fill()
    }
  }

  function indexAt(clientX: number): number {
    const n = ys.length
    if (!n) return -1
    const rect = canvas.getBoundingClientRect()
    const plot = Math.max(1, width - 2 * CHART_PAD)
    let t = (clientX - rect.left - CHART_PAD) / plot
    if (t < 0) t = 0
    if (t > 1) t = 1
    return Math.round(t * (n - 1))
  }

  function showTipAt(index: number, clientX: number): void {
    if (!tip || index < 0 || index >= ys.length) return
    hover = index
    const model: TipModel = { time: clockText(xs[index]), value: withUnit(ys[index], props.series.unit) }
    tipTime.textContent = model.time
    tipVal.textContent = model.value
    tip.hidden = false
    const plot = Math.max(10, height - 2 * CHART_PAD)
    const py = height - CHART_PAD - (plot * Math.max(0, Math.min(max, ys[index]))) / max
    const boxWidth = box.clientWidth || width
    const tipWidth = tip.offsetWidth || 96
    const tipHeight = tip.offsetHeight || 34
    const x = clientX - canvas.getBoundingClientRect().left
    let left = x + 14
    if (left + tipWidth > boxWidth) left = Math.max(0, x - tipWidth - 14)
    tip.style.left = `${Math.round(left)}px`
    tip.style.top = `${Math.round(Math.max(0, Math.min(height - tipHeight, py - tipHeight - 8)))}px`
    schedule()
  }

  function hideTip(): void {
    isPinned = false
    setPinned(chart, false)
    hover = null
    if (tip) tip.hidden = true
    schedule()
  }

  function move(event: PointerEvent, pin: boolean): void {
    if (ys.length === 0) return
    if (pin) {
      isPinned = true
      setPinned(chart, true)
    }
    showTipAt(indexAt(event.clientX), event.clientX)
  }

  function setData(ts: number[], values: number[], cores: number | null, intervalS: number | null): void {
    if (disposed) return
    if (!width) layout()
    const n = Math.min(ts.length, values.length)
    const start = Math.max(0, n - MAX_POINTS)
    const nextXs: number[] = []
    const nextYs: number[] = []
    for (let i = start; i < n; i++) {
      const value = num(values[i])
      if (value === null) continue
      nextXs.push(num(ts[i]) ?? i)
      nextYs.push(value)
    }
    xs = nextXs
    ys = nextYs
    const last = ys.length ? ys[ys.length - 1] : null
    const min = ys.length ? Math.min(...ys) : null
    const highest = ys.length ? Math.max(...ys) : null
    // 纵轴上界：百分比固定 100；负载按核数留参照余量，并覆盖窗口内峰值（不被最新值裁掉）。
    max = props.series.pct ? 100 : Math.max(1, (cores ?? 1) * 1.5, highest === null ? 0 : highest * 1.2)
    const span =
      min === null || highest === null
        ? '暂无数据'
        : `${min.toFixed(1)}${props.series.unit} ~ ${highest.toFixed(1)}${props.series.unit}`
    canvas.setAttribute(
      'aria-label',
      `${props.series.label} 历史曲线：${ys.length} 个点，区间 ${span}，最近 ${withUnit(last, props.series.unit)}` +
        (intervalS === null ? '' : `，采样间隔 ${intervalS} 秒`) +
        '；悬停、方向键或点按曲线可读出该点时间与数值',
    )
    if (hover !== null && hover >= ys.length) hideTip()
    else if (hover !== null && tip && !tip.hidden) {
      tipTime.textContent = clockText(xs[hover])
      tipVal.textContent = withUnit(ys[hover], props.series.unit)
    }
    schedule()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    if (raf) {
      window.cancelAnimationFrame(raf)
      raf = 0
    }
    unregisterChart(chart)
    ctx = null
    grid = null
    xs = []
    ys = []
    hover = null
    if (tip) tip.hidden = true
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }

  const chart: ChartInstance & { setData: typeof setData; hideTip: () => void } = {
    layout,
    dispose,
    ownsTarget: (target) => !!target && (canvas === target || canvas.contains(target as Node)),
    unpin: hideTip,
    setData,
    hideTip,
  }

  // 组件渲染完成后 canvas 才在文档里：此时量尺寸、注册实例；卸载时注销并归零。
  onSettled(() => {
    ctx = canvas.getContext('2d')
    registerChart(chart)
    layout()
    setData(props.ts, props.values, props.cores, props.intervalS)
    return () => dispose()
  })

  // 主题切换：颜色是布局时从 computedStyle 读的，强制重读一次令牌再重绘（不重建 canvas）。
  createEffect(
    () => effectiveTheme(),
    () => {
      if (!ctx) return
      layout(true)
      schedule()
    },
  )

  // 数据变化只重绘数据层，不重建任何 DOM / canvas（G-32 判据 4）。
  createEffect(
    () => ({ ts: props.ts, values: props.values, cores: props.cores, intervalS: props.intervalS, threshold: props.threshold }),
    (data) => {
      if (!ctx) return
      chart.setData(data.ts, data.values, data.cores, data.intervalS)
      schedule()
    },
  )

  return (
    <div class="kore-mon-mini">
      <div class="kore-mon-mini-head">
        <span class="kore-mon-mini-label">{props.series.label}</span>
        <span class="kore-mon-mini-note">{props.thresholdNote}</span>
        <span class="kore-mon-mini-val">{withUnit(latest(), props.series.unit)}</span>
      </div>
      <div class="kore-mon-chart-box" ref={(el) => (box = el)}>
        <canvas
          class="kore-mon-chart"
          ref={(el) => (canvas = el)}
          role="img"
          tabindex="0"
          onPointerMove={(event) => move(event, false)}
          onPointerDown={(event) => move(event, true)}
          onPointerLeave={() => {
            if (!isPinned) hideTip()
          }}
          onPointerCancel={() => {
            if (!isPinned) hideTip()
          }}
          onBlur={() => hideTip()}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            const n = ys.length
            if (!n) return
            event.preventDefault()
            const index = hover === null ? n - 1 : hover + (event.key === 'ArrowRight' ? 1 : -1)
            const clamped = Math.max(0, Math.min(n - 1, index))
            isPinned = true
            setPinned(chart, true)
            const rect = canvas.getBoundingClientRect()
            const plot = Math.max(1, width - 2 * CHART_PAD)
            showTipAt(clamped, rect.left + CHART_PAD + (plot * clamped) / Math.max(1, n - 1))
          }}
        />
        <div class="kore-mon-tip" ref={(el) => (tip = el)} hidden>
          <div class="kore-mon-tip-time" ref={(el) => (tipTime = el)} />
          <div class="kore-mon-tip-row">
            <i class="kore-mon-tip-dot" style={{ background: `var(${props.series.ink})` }} aria-hidden="true" />
            <span class="kore-mon-muted">{props.series.label}</span>
            <span class="kore-mon-tip-val" ref={(el) => (tipVal = el)}>
              —
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ===== 历史曲线面板（范围控件 + 四图 + 图注 + 空态） =====

export interface HistoryPanelProps {
  history: HistoryResult
  cores: number | null
  thresholds: Thresholds
  /** 空态下一步的跳转（计划任务页）。 */
  tasksHref?: string
}

export function HistoryPanel(props: HistoryPanelProps) {
  const [range, setRange] = createSignal<RangeId>('today')
  const [from, setFrom] = createSignal('')
  const [to, setTo] = createSignal('')

  const bucketed = createMemo(() => bucketHistory(props.history, range(), from(), to(), Date.now()))
  const hasPoints = () => (props.history.timestamps?.length ?? 0) >= 2

  const rangeNote = createMemo(() => {
    const b = bucketed()
    if (b.rawCount === 0) return '该时间段没有采样点，可切换范围或开启连续采样。'
    const spanDays = (b.end - b.start) / DAY_MS
    const keptDays = ((num(props.history.capacity) ?? 0) * (num(props.history.interval_s) ?? 0)) / DAY_MS
    const parts: string[] = []
    if (b.ts.length < b.rawCount) parts.push('密集采样已按每桶末值合并显示。')
    if (keptDays > 0 && spanDays > keptDays) {
      parts.push(`当前只保留 ${props.history.capacity} 点（约 ${keptDays.toFixed(1)} 天），调大历史间隔可看更久。`)
    }
    return parts.join('')
  })

  const legend = createMemo(() => {
    const b = bucketed()
    return `范围 ${range()}：原始 ${b.rawCount} 点 → 显示 ${b.ts.length} 桶（末值）· 间隔 ${
      num(props.history.interval_s) ?? '—'
    }s · 后端保留 ${num(props.history.capacity) ?? '—'} 点（重启接续）· 悬停/点按读数 · 无动画`
  })

  function thresholdFor(series: SeriesDef): number | null {
    if (series.thresholdSource === 'cores') return props.cores
    return props.thresholds[series.thresholdSource] ?? null
  }

  function thresholdNote(series: SeriesDef): string {
    const ref = thresholdFor(series)
    if (ref === null) return ''
    if (series.thresholdSource !== 'cores' && ref === 0) return '告警已关闭'
    return series.pct ? `阈值 ${ref}%` : `阈值 ${ref}（${props.cores ?? '—'} 核）`
  }

  /** 写入一次性预填草稿再导航；存储不可用（隐私模式）时仍导航，用户可手填。 */
  function goEnableSampling(): void {
    try {
      window.sessionStorage.setItem(TASK_DRAFT_KEY, JSON.stringify(SAMPLE_DRAFT))
    } catch {
      // 隐私模式 / 禁用存储：不阻断导航
    }
    window.location.hash = `#${(props.tasksHref ?? '#/tasks').replace(/^#/, '')}`
  }

  function pick(next: RangeId): void {
    if (next === 'custom') {
      if (!from()) setFrom(localDateInput(Date.now() - 7 * DAY_MS))
      if (!to()) setTo(localDateInput(Date.now()))
    }
    setRange(next)
  }

  const seriesFor = (series: SeriesDef) => ({
    ts: bucketed().ts,
    values: bucketed().columns[series.key] ?? [],
  })

  return (
    <section class="panel kore-mon-panel" aria-label="历史曲线">
      <header class="panel-head">
        <h2 class="panel-title">历史曲线</h2>
        <span class="panel-meta">末值分桶 · Canvas 自绘 · 无动画</span>
      </header>

      <div class="kore-mon-history-body">
        <div class="kore-mon-range" role="group" aria-label="历史曲线时间范围">
          <For each={RANGE_OPTIONS}>
            {(option) => (
              <button
                type="button"
                class="btn btn-ghost kore-mon-range-btn"
                aria-pressed={range() === option.id ? 'true' : 'false'}
                onClick={() => pick(option.id)}
              >
                {option.label}
              </button>
            )}
          </For>
          <Show when={range() === 'custom'}>
            <div class="kore-mon-range-custom">
              <label class="kore-mon-range-field">
                <span>开始</span>
                <input
                  type="date"
                  class="field-input"
                  value={from()}
                  aria-label="开始日期"
                  onChange={(event) => setFrom(event.currentTarget.value)}
                />
              </label>
              <span aria-hidden="true">至</span>
              <label class="kore-mon-range-field">
                <span>结束</span>
                <input
                  type="date"
                  class="field-input"
                  value={to()}
                  aria-label="结束日期"
                  onChange={(event) => setTo(event.currentTarget.value)}
                />
              </label>
            </div>
          </Show>
        </div>

        <p class="kore-mon-range-note">{rangeNote()}</p>

        <Show
          when={bucketed().ts.length >= 2}
          fallback={
            <div class="kore-mon-empty">
              <p class="kore-mon-empty-title">{hasPoints() ? '这个时间段没有采样点' : '监控数据还在收集中'}</p>
              <p class="kore-mon-muted">
                {hasPoints()
                  ? range() === 'today' || range() === 'yesterday'
                    ? '当前保留的历史点不在这一天；可以切换范围看更早的数据，或开启每小时连续采样积累跨天曲线。'
                    : '当前保留的历史点不到这段跨度；可以收窄范围，或开启每小时连续采样慢慢积累。'
                  : '还差采样点才画得出曲线；手动刷新会按历史间隔追加一个点，开启连续采样后会自动积累跨天数据。'}
              </p>
              <p class="kore-mon-muted">离线安装后，请先到「软件商店 → 插件管理」启用监控插件，再回来建采样任务；直接建任务会失败。</p>
              <button type="button" class="btn btn-primary" onClick={goEnableSampling}>
                去计划任务开启连续采样
              </button>
            </div>
          }
        >
          <div class="kore-mon-charts">
            <For each={SERIES}>
              {(series) => (
                <LineChart
                  series={series}
                  ts={seriesFor(series).ts}
                  values={seriesFor(series).values}
                  cores={props.cores}
                  threshold={thresholdFor(series)}
                  thresholdNote={thresholdNote(series)}
                  intervalS={bucketed().bucketMs > 0 ? Math.round(bucketed().bucketMs / 1000) : null}
                />
              )}
            </For>
          </div>
          <div class="kore-mon-legend" aria-hidden="true">
            <For each={SERIES}>
              {(series) => (
                <span class="kore-mon-legend-item">
                  <i style={{ background: `var(${series.ink})` }} />
                  {series.label}
                </span>
              )}
            </For>
            <span class="kore-mon-legend-note">{legend()}</span>
          </div>
        </Show>
      </div>
    </section>
  )
}
