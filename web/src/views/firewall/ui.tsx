// 防火墙视图的局部展示原语：面板头、指标、提示、命令预览。
// 只做排版收敛，不含业务逻辑；状态一律「图形 + 文本」双通道（DESIGN-SYSTEM C7）。
import { For, Show } from 'solid-js'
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
    <section class={['panel', 'fw-panel', props.class ?? '']}>
      <header class="panel-head fw-panel-head">
        <div class="fw-panel-heading">
          <h2 class="panel-title">{props.title}</h2>
          <Show when={props.description}>
            <p class="fw-panel-desc">{props.description}</p>
          </Show>
        </div>
        <Show when={props.aside}>
          <div class="panel-meta fw-panel-aside">{props.aside}</div>
        </Show>
      </header>
      <div class="fw-panel-body">{props.children}</div>
    </section>
  )
}

/** 状态标签（点 + 文本）。 */
export function Chip(props: { tone: StatusTone; label: string; detail?: string }) {
  return <StatusDot tone={props.tone} label={props.label} detail={props.detail} />
}

/** 指标：标签在上、值在下，值永远比标签高一档字号（DESIGN-SYSTEM C2）。 */
export function Stat(props: { label: string; value: JSX.Element | string; hint?: string }) {
  return (
    <div class="fw-stat">
      <span class="fw-stat-label">{props.label}</span>
      <span class="fw-stat-value">{props.value}</span>
      <Show when={props.hint}>
        <span class="fw-stat-hint">{props.hint}</span>
      </Show>
    </div>
  )
}

/** 行内提示条：title 一句结论，children 说明「怎么办」。 */
export function Notice(props: {
  tone?: 'info' | 'warn' | 'fail' | 'ok'
  title?: string
  children?: JSX.Element
}) {
  const tone = () => props.tone ?? 'info'
  return (
    <div class={['fw-notice', `is-${tone()}`]} role={tone() === 'info' ? 'note' : 'alert'}>
      <Show when={props.title}>
        <div class="fw-notice-title">{props.title}</div>
      </Show>
      <Show when={props.children}>
        <div class="fw-notice-text">{props.children}</div>
      </Show>
    </div>
  )
}

/** 命令预览：等宽、可横向滚动、保留空白；执行与否由调用方决定。 */
export function CommandPreview(props: {
  command: string[]
  title?: string
  note?: string
  children?: JSX.Element
}) {
  return (
    <div class="fw-preview">
      <div class="fw-preview-title">{props.title ?? '将执行的命令（预览，尚未执行）'}</div>
      <pre class="fw-cmd">{props.command.length ? props.command.join(' ') : '（无命令：仅保存配置）'}</pre>
      <Show when={props.note}>
        <p class="fw-preview-note">{props.note}</p>
      </Show>
      <Show when={props.children}>
        <div class="fw-preview-extra">{props.children}</div>
      </Show>
    </div>
  )
}

/** 键值清单（详情 / 属性块）。 */
export function KeyValues(props: { items: Array<[string, JSX.Element | string | null | undefined]> }) {
  return (
    <dl class="fw-kv">
      <For each={props.items}>
        {([key, value]) => (
          <div class="fw-kv-row">
            <dt>{key}</dt>
            <dd>{value === null || value === undefined || value === '' ? '—' : value}</dd>
          </div>
        )}
      </For>
    </dl>
  )
}

/** 等宽文本（IP、命令、路径）。 */
export function Mono(props: { children: JSX.Element | string; class?: string }) {
  return <span class={['fw-mono', props.class ?? '']}>{props.children}</span>
}
