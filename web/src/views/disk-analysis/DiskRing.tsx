// 目录占用占比环（静态占比 → SVG，G-32 §13 判据 5）：
// 每个扇区都是可聚焦的读数入口，hover / Tab 聚焦 / 手机点按都出面板，面板里的数值带单位；
// 图例同样可交互（键盘与触摸不必精确点到细扇区）。无动画、无图表库、无定时器。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { describeArc, fmtSize, sliceColor, sliceLabel } from './disk'
import type { DiskDirUsage } from './disk'

interface TipState {
  text: string
  x: number
  y: number
}

const SIZE = 240
const CX = SIZE / 2
const CY = SIZE / 2
const R = 90

export default function DiskRing(props: { dirs: DiskDirUsage[] }) {
  const [tip, setTip] = createSignal<TipState | null>(null)
  const [active, setActive] = createSignal(-1)
  const [pinned, setPinned] = createSignal(false)
  let wrapEl!: HTMLDivElement

  const total = () => props.dirs.reduce((sum, d) => sum + Math.max(0, d.bytes), 0)

  /** 把指针坐标夹进容器，面板不遮挡扇区、也不出界（G-32 §13-12）。 */
  function place(clientX: number, clientY: number): { x: number; y: number } {
    const rect = wrapEl.getBoundingClientRect()
    const w = 280
    const h = 80
    return {
      x: Math.max(4, Math.min(clientX - rect.left + 14, Math.max(4, rect.width - w - 4))),
      y: Math.max(4, Math.min(clientY - rect.top + 14, Math.max(4, rect.height - h - 4))),
    }
  }

  function show(index: number, clientX: number, clientY: number, pin: boolean): void {
    const dir = props.dirs[index]
    if (!dir) return
    const pos = place(clientX, clientY)
    setActive(index)
    setTip({ text: sliceLabel(dir, total(), fmtSize), x: pos.x, y: pos.y })
    setPinned(pin)
  }

  function hide(): void {
    setPinned(false)
    setActive(-1)
    setTip(null)
  }

  function onPointer(index: number, event: PointerEvent, pin: boolean): void {
    show(index, event.clientX, event.clientY, pin)
  }

  function onFocus(index: number, event: FocusEvent): void {
    const rect = (event.currentTarget as Element).getBoundingClientRect()
    show(index, rect.left + rect.width / 2, rect.top + rect.height / 2, false)
  }

  onSettled(() => {
    const onDoc = (event: PointerEvent): void => {
      if (wrapEl && !wrapEl.contains(event.target as Node)) hide()
    }
    document.addEventListener('pointerdown', onDoc, true)
    return () => document.removeEventListener('pointerdown', onDoc, true)
  })

  const arcs = () => {
    let offset = 0
    const sum = total()
    return props.dirs.map((dir, index) => {
      const fraction = sum > 0 ? Math.max(0, dir.bytes) / sum : 0
      const len = 2 * Math.PI * R * fraction
      const path = describeArc(CX, CY, R, offset, offset + len)
      offset += len
      return { dir, index, path }
    })
  }

  return (
    <div class="kore-disk-ring-wrap" ref={(el) => (wrapEl = el)}>
      <svg
        class="kore-disk-ring"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="group"
        aria-label={`目录占用占比，合计 ${fmtSize(total())}；悬停、聚焦或点按扇区可读出每项数值`}
      >
        <circle cx={CX} cy={CY} r={R} fill="none" stroke="var(--kore-bg-0)" stroke-width="34" />
        <For each={arcs()}>
          {(arc) => (
            /* 合并重复的 class：静态类与条件对象放进同一个数组。 */
            <path
              d={arc.path}
              fill="none"
              stroke={sliceColor(arc.index)}
              stroke-width="34"
              class={['kore-disk-arc', { 'is-active': active() === arc.index }]}
              tabindex="0"
              role="button"
              aria-label={sliceLabel(arc.dir, total(), fmtSize)}
              onPointerEnter={(event) => onPointer(arc.index, event, false)}
              onPointerDown={(event) => onPointer(arc.index, event, true)}
              onPointerLeave={() => {
                if (!pinned()) hide()
              }}
              onFocus={(event) => onFocus(arc.index, event)}
              onBlur={hide}
              onKeyDown={(event) => {
                if (event.key === 'Escape') hide()
              }}
            />
          )}
        </For>
      </svg>

      <ul class="kore-disk-legend">
        <For each={props.dirs}>
          {(dir, index) => (
            <li>
              <button
                type="button"
                class="kore-disk-legend-item"
                aria-label={sliceLabel(dir, total(), fmtSize)}
                onPointerEnter={(event) => onPointer(index(), event, false)}
                onPointerDown={(event) => onPointer(index(), event, true)}
                onPointerLeave={() => {
                  if (!pinned()) hide()
                }}
                onFocus={(event) => onFocus(index(), event)}
                onBlur={hide}
              >
                <span class="kore-disk-dot" style={{ background: sliceColor(index()) }} aria-hidden="true" />
                <span class="kore-disk-legend-name">{dir.name}</span>
                <span class="kore-disk-legend-val">
                  {fmtSize(dir.bytes)} · {total() > 0 ? ((dir.bytes / total()) * 100).toFixed(1) : '0.0'}%
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>

      <Show when={tip()}>
        {(state) => (
          <div class="kore-disk-tip" role="status" style={{ left: `${state().x}px`, top: `${state().y}px` }}>
            {state().text}
          </div>
        )}
      </Show>
    </div>
  )
}
