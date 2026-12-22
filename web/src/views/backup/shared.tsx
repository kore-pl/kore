// 备份视图的共享展示件：状态 chip / 行内提示 / 指标卡 / 自动检测徽标 / 等宽值。
// 只做展示与可访问性，不发请求；颜色一律走 var(--kore-*) 令牌。
import { Show } from 'solid-js'
import type { JSX } from '@solidjs/web'

/** 状态语气（与共享 chip 类对应）。 */
export type ChipTone = 'ok' | 'warn' | 'fail' | 'na' | 'info' | 'entity'

export interface ChipProps {
  tone: ChipTone
  text: string
  /** 悬停说明（状态详情进 tooltip，主标签保持极简）。 */
  title?: string
}

/** 状态 chip：色点 + 文本双通道（DESIGN-SYSTEM C7）。 */
export function Chip(props: ChipProps) {
  const dotTone = () => (props.tone === 'ok' || props.tone === 'warn' || props.tone === 'fail' ? props.tone : '')
  return (
    <span class={['chip', `chip-${props.tone === 'entity' || props.tone === 'info' ? 'na' : props.tone}`, 'bkv-chip', `bkv-chip-${props.tone}`]} title={props.title}>
      <span class={['dot', dotTone()]} aria-hidden="true" />
      <span>{props.text}</span>
    </span>
  )
}

export interface NoteProps {
  tone?: 'info' | 'ok' | 'fail'
  class?: string
  children: JSX.Element
}

/** 行内提示：中性说明 / 成功 / 失败三态。 */
export function Note(props: NoteProps) {
  const tone = () => props.tone ?? 'info'
  return (
    <p class={['bkv-note', `is-${tone()}`, props.class ?? '']} role={tone() === 'fail' ? 'alert' : undefined}>
      {props.children}
    </p>
  )
}

export interface MetricProps {
  label: string
  value: JSX.Element
  hint?: string
  /** 数字的语气；只影响数字颜色。 */
  tone?: 'default' | 'ok' | 'warn' | 'fail'
  /** 时间 / 长文本用的小号值（Display 档只留给核心数字）。 */
  small?: boolean
}

/** 概览指标卡：一个 Display 数字 + 标签 + 一行口径。 */
export function Metric(props: MetricProps) {
  return (
    <div class={['bkv-metric', `is-${props.tone ?? 'default'}`, { 'is-small': props.small }]}>
      <span class="bkv-metric-label">{props.label}</span>
      <span class="bkv-metric-value">{props.value}</span>
      <Show when={props.hint}>
        <span class="bkv-metric-hint">{props.hint}</span>
      </Show>
    </div>
  )
}

/** 「已自动检测 / 预设已填 / 手动填写」来源徽标。 */
export function AutoBadge(props: { text: string; hidden?: boolean }) {
  return (
    <Show when={!props.hidden && props.text}>
      <span class="auto-badge">{props.text}</span>
    </Show>
  )
}

/** 等宽值（id / 路径 / sha256）：长串可换行，悬停看全文。 */
export function Mono(props: { children: JSX.Element; title?: string; class?: string }) {
  return (
    <code class={['bkv-mono', props.class ?? '']} title={props.title}>
      {props.children}
    </code>
  )
}

/** 小节标题：表单里分组用，保持 13px 粗体 + 一行说明。 */
export function SectionLabel(props: { text: string; hint?: string }) {
  return (
    <div class="bkv-section-label">
      <span>{props.text}</span>
      <Show when={props.hint}>
        <span class="bkv-section-hint">{props.hint}</span>
      </Show>
    </div>
  )
}
