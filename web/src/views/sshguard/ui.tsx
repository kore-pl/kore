// SSH 防护视图的局部展示原语：面板、状态、提示、内联消息与比例条。
// 只做排版收敛，不含业务逻辑；状态一律「图形 + 文本」双通道（DESIGN-SYSTEM C7）。
import { Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import StatusDot from '../../components/StatusDot'
import type { StatusTone } from '../../components/StatusDot'

/** 面板：标题 + 可选说明 + 右上角操作 + 内容。 */
export function Section(props: {
  title: string
  description?: string
  aside?: JSX.Element
  children: JSX.Element
  class?: string
}) {
  return (
    <section class={['panel', 'sg-panel', props.class ?? '']}>
      <header class="panel-head sg-panel-head">
        <div class="sg-panel-heading">
          <h2 class="panel-title">{props.title}</h2>
          <Show when={props.description}>
            <p class="sg-panel-desc">{props.description}</p>
          </Show>
        </div>
        <Show when={props.aside}>
          <div class="panel-meta sg-panel-aside">{props.aside}</div>
        </Show>
      </header>
      <div class="sg-panel-body">{props.children}</div>
    </section>
  )
}

/** 状态标签（点 + 文本）。 */
export function Chip(props: { tone: StatusTone; label: string; detail?: string }) {
  return <StatusDot tone={props.tone} label={props.label} detail={props.detail} />
}

/** 指标：标签在上、值在下，值比标签高一档字号。 */
export function Stat(props: { label: string; value: JSX.Element | string; hint?: string }) {
  return (
    <div class="sg-stat">
      <span class="sg-stat-label">{props.label}</span>
      <span class="sg-stat-value">{props.value}</span>
      <Show when={props.hint}>
        <span class="sg-stat-hint">{props.hint}</span>
      </Show>
    </div>
  )
}

/** 提示条：title 一句结论，children 说明「怎么办」。 */
export function Notice(props: {
  tone?: 'info' | 'warn' | 'fail' | 'ok'
  title?: string
  children?: JSX.Element
}) {
  const tone = () => props.tone ?? 'info'
  return (
    <div class={['sg-notice', `is-${tone()}`]} role={tone() === 'info' ? 'note' : 'alert'}>
      <Show when={props.title}>
        <div class="sg-notice-title">{props.title}</div>
      </Show>
      <Show when={props.children}>
        <div class="sg-notice-text">{props.children}</div>
      </Show>
    </div>
  )
}

/** 内联消息（操作结果）：tone 只影响颜色，文本始终存在。 */
export function Msg(props: { text: string; tone?: 'ok' | 'fail' | '' }) {
  return (
    <p class={['sg-msg', { 'is-ok': props.tone === 'ok', 'is-fail': props.tone === 'fail' }]} aria-live="polite">
      {props.text}
    </p>
  )
}

/** 比例条：数值与单位常显，不依赖 hover（G-32）。 */
export function Bar(props: { ratio: number; text: string; label?: string }) {
  const width = () => `${Math.max(4, Math.min(100, props.ratio || 0))}%`
  return (
    <span class="sg-bar-row">
      <span class="sg-bar" aria-hidden="true">
        <span class="sg-bar-fill" style={{ width: width() }} />
      </span>
      <span class="sg-bar-text">{props.text}</span>
    </span>
  )
}

/** 等宽文本（IP、命令、路径）。 */
export function Mono(props: { children: JSX.Element | string; class?: string }) {
  return <span class={['sg-mono', props.class ?? '']}>{props.children}</span>
}
