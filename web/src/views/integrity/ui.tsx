// 完整性视图的局部展示原语：面板、状态标签、指标、提示条、键值行。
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
    <section class={['panel', 'int-panel', props.class ?? '']}>
      <header class="panel-head int-panel-head">
        <div class="int-panel-heading">
          <h2 class="panel-title">{props.title}</h2>
          <Show when={props.description}>
            <p class="int-panel-desc">{props.description}</p>
          </Show>
        </div>
        <Show when={props.aside}>
          <div class="panel-meta int-panel-aside">{props.aside}</div>
        </Show>
      </header>
      <div class="int-panel-body">{props.children}</div>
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
    <div class="int-stat">
      <span class="int-stat-label">{props.label}</span>
      <span class="int-stat-value">{props.value}</span>
      <Show when={props.hint}>
        <span class="int-stat-hint">{props.hint}</span>
      </Show>
    </div>
  )
}

/** 计数块：数字 + 名称，tone 只给数字上色。 */
export function Count(props: { label: string; value: number | string; tone?: 'ok' | 'warn' | 'fail' | 'na' }) {
  return (
    <div class={['int-count', `is-${props.tone ?? 'na'}`]}>
      <span class="int-count-num">{props.value}</span>
      <span class="int-count-label">{props.label}</span>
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
    <div class={['int-notice', `is-${tone()}`]} role={tone() === 'info' ? 'note' : 'alert'}>
      <Show when={props.title}>
        <div class="int-notice-title">{props.title}</div>
      </Show>
      <Show when={props.children}>
        <div class="int-notice-text">{props.children}</div>
      </Show>
    </div>
  )
}

/** 等宽文本（路径、指纹、id）。 */
export function Mono(props: { children: JSX.Element | string; class?: string }) {
  return <span class={['int-mono', props.class ?? '']}>{props.children}</span>
}

/** 键值行（弹层里的详情）。 */
export function KeyValue(props: { items: Array<[string, string]> }) {
  return (
    <div class="int-kv">
      {props.items.map(([key, value]) => (
        <div class="int-kv-row">
          <span class="int-kv-key">{key}</span>
          <code class="int-kv-val">{value}</code>
        </div>
      ))}
    </div>
  )
}
