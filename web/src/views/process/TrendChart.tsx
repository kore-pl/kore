// 自研 Canvas 时序折线（G-32 / FRONTEND §13）：零图表库、无动画、点数 ≤1000、
// 每个数据点 hover / 键盘 / 手机点按可读且带单位。组件卸载时取消 RAF 并移除监听。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ChartPoint } from './api'

const PAD = 22
const MARK_POINTS = 12
const MAX_POINTS = 1000

export interface TrendChartProps {
  /** 系列名（图注与读数面板）。 */
  label: string
  /** 单位（带前导空格，如 " MiB"）。 */
  unit: string
  /** 线条颜色（CSS 变量或 hex）。 */
  color: string
  /** 数据点：t 原始时间串，value 已换算为展示单位。 */
  points: ChartPoint[]
  /** Y 轴上限（CPU 固定 100）；缺省按数据自适应。 */
  max?: number
}

/** 毫秒时间戳 → HH:MM:SS。 */
function clockText(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 轴刻度：≥10 取整，≥1000 用 k 缩写，再拼单位首字母。 */
function axisFmt(value: number, unit: string): string {
  const text =
    Math.abs(value) >= 1000
      ? `${(value / 1000).toFixed(1)}k`
      : Math.abs(value) >= 10
        ? String(Math.round(value))
        : value.toFixed(1)
  const suffix = unit.trim().charAt(0)
  return text + suffix
}

/** 读根元素上的 CSS 令牌值（Canvas 不认识 var()，必须解析成具体颜色）。 */
function cssColor(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/** 把 `var(--kore-*)` 形式的颜色解析成具体值；已是具体颜色则原样返回。 */
function resolveInk(value: string): string {
  const match = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)$/.exec(value.trim())
  if (!match) return value
  return cssColor(match[1], match[2]?.trim() || 'rgb(76, 141, 255)')
}

/** Largest-Triangle-Three-Buckets 降采样：保留形状特征，首尾必留。 */
function lttb(xs: number[], ys: number[], target: number): number[] {
  const n = ys.length
  const out: number[] = []
  if (n === 0 || target <= 0) return out
  if (target >= n || target < 3) {
    for (let i = 0; i < n; i += 1) out.push(i)
    return out
  }
  const every = (n - 2) / (target - 2)
  out.push(0)
  let anchor = 0
  for (let i = 0; i < target - 2; i += 1) {
    const c0 = Math.floor(i * every) + 1
    const c1 = Math.max(c0 + 1, Math.min(Math.floor((i + 1) * every) + 1, n - 1))
    const n0 = Math.floor((i + 1) * every) + 1
    const n1 = Math.max(n0 + 1, Math.min(Math.floor((i + 2) * every) + 1, n))
    let ax = 0
    let ay = 0
    const count = n1 - n0
    for (let j = n0; j < n1; j += 1) {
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
    for (let j = c0; j < c1; j += 1) {
      const area = Math.abs((xs[anchor] - ax) * (ys[j] - ys[anchor]) - (xs[anchor] - xs[j]) * (ay - ys[anchor]))
      if (area > best) {
        best = area
        pick = j
      }
    }
    out.push(pick)
    anchor = pick
  }
  out.push(n - 1)
  return out
}

export default function TrendChart(props: TrendChartProps) {
  let canvas!: HTMLCanvasElement
  let box!: HTMLDivElement

  const [tip, setTip] = createSignal<{ left: number; top: number; time: string; value: string } | null>(null)
  const [pinned, setPinned] = createSignal(false)
  const [latest, setLatest] = createSignal<number | null>(null)

  let width = 0
  let height = 120
  let dpr = 1
  let xs: number[] = []
  let ys: number[] = []
  let capMax = 100
  let hover: number | null = null
  let raf = 0
  let resizeTimer: ReturnType<typeof setTimeout> | null = null

  const schedule = () => {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      draw()
    })
  }

  /** 量尺寸并按 dpr 放大缓冲；尺寸没变就不重设（重设会清空画布状态）。 */
  function layout(): void {
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const nextW = Math.max(40, Math.round(rect.width) || 320)
    const nextH = Math.max(40, Math.round(rect.height) || 120)
    const nextDpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    if (nextW === width && nextH === height && nextDpr === dpr) {
      schedule()
      return
    }
    width = nextW
    height = nextH
    dpr = nextDpr
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    schedule()
  }

  function draw(): void {
    const ctx = canvas?.getContext('2d')
    if (!ctx || !width || !height) return
    const ink = resolveInk(props.color)
    const gridColor = cssColor('--kore-border-1', 'rgba(148,163,184,.28)')
    const labelColor = cssColor('--kore-text-3', 'rgba(148,163,184,.75)')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const plot = Math.max(10, height - 2 * PAD)

    // 网格 + Y 轴刻度（数值带单位）+ X 轴时间刻度。
    ctx.strokeStyle = gridColor
    ctx.lineWidth = 1
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    for (let i = 0; i <= 2; i += 1) {
      const y = Math.round(height - PAD - plot * (i / 2)) + 0.5
      ctx.beginPath()
      ctx.moveTo(PAD, y)
      ctx.lineTo(width - PAD, y)
      ctx.stroke()
      ctx.fillStyle = labelColor
      ctx.fillText(axisFmt(capMax * (i / 2), props.unit), 2, y)
    }
    const n = xs.length
    if (n < 2) return
    ctx.textBaseline = 'bottom'
    const ticks = width < 360 ? 2 : width < 640 ? 3 : 4
    for (let i = 0; i < ticks; i += 1) {
      // ticks 由上一行限定为 2|3|4，不可能等于 1：去掉无交集的分支。
      const frac = i / (ticks - 1)
      const index = Math.round(frac * (n - 1))
      const x = PAD + (width - 2 * PAD) * frac
      ctx.textAlign = i === 0 ? 'left' : i === ticks - 1 ? 'right' : 'center'
      ctx.fillStyle = labelColor
      const label = clockText(xs[index])
      ctx.fillText(label ? label.slice(0, 5) : '—', x, height - 2)
    }

    // 折线（超过画布宽度时 LTTB 降采样）。
    const target = Math.min(MAX_POINTS, Math.max(2, Math.round(width)))
    const picks = n > target ? lttb(xs, ys, target) : null
    ctx.strokeStyle = ink
    ctx.lineWidth = 2
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let i = 0; i < (picks ? picks.length : n); i += 1) {
      const index = picks ? picks[i] : i
      const x = PAD + (width - 2 * PAD) * (index / Math.max(1, n - 1))
      const y = height - PAD - plot * (Math.max(0, Math.min(capMax, ys[index])) / capMax)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()

    // 点少时直接标数值（不悬停也能逐点读）。
    if (!picks && n <= MARK_POINTS) {
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      ctx.fillStyle = ink
      for (let i = 0; i < n; i += 1) {
        const x = PAD + (width - 2 * PAD) * (i / Math.max(1, n - 1))
        const y = height - PAD - plot * (Math.max(0, Math.min(capMax, ys[i])) / capMax)
        ctx.fillText(`${ys[i].toFixed(1)}${props.unit}`, x, Math.max(8, y - 4))
      }
    }

    // 悬停 / 点按：竖向准线 + 命中点。
    if (hover !== null && hover >= 0 && hover < n) {
      const hx = PAD + (width - 2 * PAD) * (hover / Math.max(1, n - 1))
      const hy = height - PAD - plot * (Math.max(0, Math.min(capMax, ys[hover])) / capMax)
      ctx.strokeStyle = labelColor
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(hx, PAD)
      ctx.lineTo(hx, height - PAD)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = ink
      ctx.beginPath()
      ctx.arc(hx, hy, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  /** 新数据到达：换算 xs/ys、更新上限与图注，再调度一帧重绘（不重建 canvas）。 */
  function setData(points: ChartPoint[]): void {
    const nextXs: number[] = []
    const nextYs: number[] = []
    for (const point of points.slice(-MAX_POINTS)) {
      if (point.value === null || !Number.isFinite(point.value)) continue
      const stamp = Date.parse(point.t)
      nextXs.push(Number.isNaN(stamp) ? nextXs.length : stamp)
      nextYs.push(point.value)
    }
    xs = nextXs
    ys = nextYs
    const last = ys.length ? ys[ys.length - 1] : 0
    setLatest(ys.length ? last : null)
    capMax = props.max ?? Math.max(4, ...ys) * 1.1
    if (hover !== null && hover >= ys.length) {
      hover = null
      setTip(null)
    }
    if (canvas) {
      const lo = ys.length ? Math.min(...ys) : null
      const hi = ys.length ? Math.max(...ys) : null
      canvas.setAttribute(
        'aria-label',
        `${props.label}趋势图：${ys.length} 点，区间 ${
          lo === null ? '暂无数据' : `${lo.toFixed(1)}${props.unit} ~ ${hi!.toFixed(1)}${props.unit}`
        }，最近 ${ys.length ? `${last.toFixed(1)}${props.unit}` : '—'}；悬停或点按可读出该点时间与数值`,
      )
    }
    schedule()
  }

  const indexAt = (clientX: number): number => {
    if (!canvas || !ys.length) return -1
    const rect = canvas.getBoundingClientRect()
    const t = (clientX - rect.left - PAD) / Math.max(1, rect.width - 2 * PAD)
    return Math.round(Math.max(0, Math.min(1, t)) * (ys.length - 1))
  }

  const showAt = (index: number): void => {
    if (index < 0 || index >= ys.length) return
    hover = index
    const rect = canvas.getBoundingClientRect()
    const plot = Math.max(10, rect.height - 2 * PAD)
    const px = PAD + (rect.width - 2 * PAD) * (index / Math.max(1, ys.length - 1))
    const py = rect.height - PAD - plot * (Math.max(0, Math.min(capMax, ys[index])) / capMax)
    setTip({
      left: Math.max(4, Math.min(px + 12, rect.width - 158)),
      top: Math.max(4, Math.min(rect.height - 46, py - 46)),
      time: clockText(xs[index]),
      value: `${ys[index].toFixed(1)}${props.unit}`,
    })
    schedule()
  }

  const hideTip = (): void => {
    setPinned(false)
    hover = null
    setTip(null)
    schedule()
  }

  onSettled(() => {
    layout()
    const onResize = () => {
      if (resizeTimer !== null) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        resizeTimer = null
        layout()
      }, 100)
    }
    const onOutside = (event: PointerEvent): void => {
      if (pinned() && box && !box.contains(event.target as Node)) hideTip()
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('pointerdown', onOutside, true)
    // 抽屉 / 折叠展开会改变画布尺寸：有 ResizeObserver 时跟随容器而不是等 window.resize。
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null
    observer?.observe(box)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('pointerdown', onOutside, true)
      observer?.disconnect()
      if (resizeTimer !== null) {
        clearTimeout(resizeTimer)
        resizeTimer = null
      }
      if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }
  })

  createEffect(
    () => props.points,
    (points) => setData(points),
  )

  return (
    <div class="proc-chart-mini" ref={(el) => (box = el)}>
      <div class="proc-chart-head">
        <span>{props.label}</span>
        <span class="proc-chart-val">
          {latest() === null ? '—' : `${latest()!.toFixed(1)}${props.unit}`}
        </span>
      </div>
      <div class="proc-chart-box" role="group" aria-label={`${props.label}趋势图`}>
        <canvas
          ref={(el) => (canvas = el)}
          class="proc-chart-canvas"
          role="img"
          tabindex="0"
          aria-label={`${props.label}趋势图：等待数据`}
          onPointerMove={(event) => showAt(indexAt(event.clientX))}
          onPointerDown={(event) => {
            setPinned(true)
            showAt(indexAt(event.clientX))
          }}
          onPointerLeave={() => {
            if (!pinned()) {
              hover = null
              setTip(null)
              schedule()
            }
          }}
          onPointerCancel={() => {
            if (!pinned()) {
              hover = null
              setTip(null)
              schedule()
            }
          }}
          onBlur={() => hideTip()}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            if (!ys.length) return
            event.preventDefault()
            const next =
              hover === null
                ? ys.length - 1
                : Math.max(0, Math.min(ys.length - 1, hover + (event.key === 'ArrowRight' ? 1 : -1)))
            setPinned(true)
            showAt(next)
          }}
        />
        <Show when={tip()}>
          {(readout) => (
            <div class="proc-chart-tip" style={{ left: `${readout().left}px`, top: `${readout().top}px` }}>
              <div class="proc-chart-tip-time">{readout().time}</div>
              <div class="proc-chart-tip-row">
                <i class="proc-chart-tip-dot" style={{ background: props.color }} aria-hidden="true" />
                <span>{props.label}</span>
                <span class="proc-chart-val">{readout().value}</span>
              </div>
            </div>
          )}
        </Show>
      </div>
    </div>
  )
}
