// 概览内的小构件：迷你趋势线、占用条、状态 chip、区块标题、卡片内空态。
// 全部无依赖、无定时器；颜色只走 var(--kore-*) 令牌，深浅主题自动切换。
import { For, Show } from 'solid-js'
import { Icon } from './icons'
import type { IconName, Tone } from './types'

const SPARK_W = 100
const SPARK_H = 28

export interface SparklineProps {
  values: number[]
  label: string
  unit?: string
  marks?: number[]
  max?: number
}

/**
 * 静态迷你趋势线（内联 SVG，不注册图表实例、无动画）。
 * 精确读数：aria-label / title 给区间与最新值，完整逐点数据在「详情 → 采样历史」表里。
 */
export function Sparkline(props: SparklineProps) {
  const max = () => Math.max(1, props.max ?? 100)
  const scale = (value: number) => SPARK_H - 2 - (Math.max(0, Math.min(max(), value)) / max()) * (SPARK_H - 4)

  const summary = () => {
    const values = props.values
    if (values.length < 2) return `${props.label}：历史采样不足`
    const unit = props.unit ?? ''
    const min = Math.min(...values)
    const maxValue = Math.max(...values)
    const last = values[values.length - 1]
    return `${props.label}趋势（近 ${values.length} 点）：最低 ${min.toFixed(1)}${unit}，最高 ${maxValue.toFixed(1)}${unit}，最新 ${last.toFixed(1)}${unit}`
  }

  const points = () => {
    const values = props.values
    return values
      .map((value, index) => {
        const x = values.length === 1 ? SPARK_W : (index / (values.length - 1)) * SPARK_W
        return `${x.toFixed(2)},${scale(value).toFixed(2)}`
      })
      .join(' ')
  }

  const area = () => `M0 ${SPARK_H} L${points().replaceAll(' ', ' L')} L${SPARK_W} ${SPARK_H} Z`

  return (
    <svg
      class="dash-spark"
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={summary()}
    >
      <title>{summary()}</title>
      <For each={props.marks ?? []}>
        {(mark) => (
          <line
            x1="0"
            x2={SPARK_W}
            y1={scale(mark)}
            y2={scale(mark)}
            class="dash-spark-mark"
            style={{ 'vector-effect': 'non-scaling-stroke' }}
          />
        )}
      </For>
      <Show when={props.values.length >= 2}>
        <path d={area()} class="dash-spark-area" />
        <polyline points={points()} class="dash-spark-line" style={{ 'vector-effect': 'non-scaling-stroke' }} />
      </Show>
    </svg>
  )
}

export interface MeterProps {
  pct: number | null
  tone: Tone
  label: string
}

/** 占用条：有值才填充；aria-valuenow 缺省表示不确定（无数据不冒充 0%）。 */
export function Meter(props: MeterProps) {
  const width = () => (props.pct === null ? 0 : Math.max(0, Math.min(100, props.pct)))
  return (
    <div
      class={['dash-meter', `is-${props.tone}`]}
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={props.pct === null ? undefined : Math.round(width())}
    >
      <span class="dash-meter-fill" style={{ width: `${width()}%` }} />
    </div>
  )
}

export interface ChipProps {
  tone: Tone
  text: string
  detail?: string
}

/** 状态 chip：色点 + 文本双通道，detail 进 title / 读屏。 */
export function Chip(props: ChipProps) {
  return (
    <span class={['dash-chip', `is-${props.tone}`]} title={props.detail}>
      <span class="dash-chip-dot" aria-hidden="true" />
      <span>{props.text}</span>
      <Show when={props.detail}>
        <span class="kore-visually-hidden">：{props.detail}</span>
      </Show>
    </span>
  )
}

export interface SectionHeadProps {
  title: string
  titleId?: string
  meta?: string
  href?: string
  linkText?: string
}

/** 卡片标题行：标题 + 一句汇总 + 至多一个跳转。 */
export function SectionHead(props: SectionHeadProps) {
  return (
    <header class="dash-card-head">
      <h2 class="dash-card-title" id={props.titleId}>
        {props.title}
      </h2>
      <Show when={props.meta}>
        <span class="dash-card-meta">{props.meta}</span>
      </Show>
      <Show when={props.href}>
        <a class="dash-link" href={props.href}>
          {props.linkText ?? '查看'}
          <Icon name="arrow" size={12} />
        </a>
      </Show>
    </header>
  )
}

export interface EmptyLineProps {
  icon?: IconName
  title: string
  text?: string
  href?: string
  action?: string
}

/** 卡片内空态：图标 + 说清没有什么 + 一句解释 + 一个出口（不是「暂无数据」死胡同）。 */
export function EmptyLine(props: EmptyLineProps) {
  return (
    <div class="dash-empty">
      <span class="dash-empty-ico" aria-hidden="true">
        <Icon name={props.icon ?? 'info'} size={22} />
      </span>
      <div class="dash-empty-body">
        <p class="dash-empty-title">{props.title}</p>
        <Show when={props.text}>
          <p class="dash-empty-text">{props.text}</p>
        </Show>
      </div>
      <Show when={props.href}>
        <a class="dash-link" href={props.href}>
          {props.action ?? '去看看'}
          <Icon name="arrow" size={12} />
        </a>
      </Show>
    </div>
  )
}
