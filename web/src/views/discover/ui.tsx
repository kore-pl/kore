// discover 视图的通用展示件：面板、提示条、指标、标签、错误引导。
// 只做排版收敛，不含业务逻辑；状态一律「图形 + 文本」双通道（DESIGN-SYSTEM C7）。
import { For, Match, Show, Switch } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { ApiError } from '../../api/client'
import { errorKind } from './api'
import { errorGuide } from './guide'
import type { ErrorGuide } from './guide'

/** 面板：沿用 main.css 的 .panel / .panel-head / .panel-title 结构。 */
export function Panel(props: {
  title: string
  meta?: JSX.Element
  actions?: JSX.Element
  children: JSX.Element
  class?: string
  /** 供页内跳转（如变化提示滚动到端口面板）定位。 */
  id?: string
}) {
  return (
    <section id={props.id} class={['panel', 'disc-panel', props.class ?? '']}>
      <div class="panel-head disc-panel-head">
        <h2 class="panel-title">{props.title}</h2>
        <div class="panel-meta disc-panel-meta">
          {props.meta}
          {props.actions}
        </div>
      </div>
      <div class="disc-panel-body">{props.children}</div>
    </section>
  )
}

/** 提示条：info / warn / error / ok 四档，左侧色条表达语气。 */
export function Callout(props: {
  tone?: 'info' | 'warn' | 'error' | 'ok'
  title?: string
  children?: JSX.Element
}) {
  const tone = () => props.tone ?? 'info'
  return (
    <div class={['disc-callout', `is-${tone()}`]} role={tone() === 'error' ? 'alert' : undefined}>
      <Show when={props.title}>
        <p class="disc-callout-title">{props.title}</p>
      </Show>
      <Show when={props.children}>
        <div class="disc-callout-body">{props.children}</div>
      </Show>
    </div>
  )
}

/** 指标卡：标签在上、值在下；hero 用于首屏焦点数字。 */
export function Metric(props: {
  label: string
  value: JSX.Element | string
  hint?: string
  hero?: boolean
}) {
  return (
    <div class={['disc-metric', { 'is-hero': !!props.hero }]}>
      <span class="disc-metric-label">{props.label}</span>
      <span class="disc-metric-value">{props.value}</span>
      <Show when={props.hint}>
        <span class="disc-metric-hint">{props.hint}</span>
      </Show>
    </div>
  )
}

/** 小标签：不带状态点，只承载 pid / 容器名 / 变化标记这类短语。 */
export function Badge(props: {
  tone?: 'new' | 'gone' | 'proc' | 'container' | 'muted'
  title?: string
  children: JSX.Element
}) {
  return (
    <span class={['disc-badge', `disc-badge-${props.tone ?? 'muted'}`]} title={props.title}>
      {props.children}
    </span>
  )
}

/** 一行说明文字（口径、来源、降级原因）。 */
export function Note(props: { small?: boolean; children: JSX.Element }) {
  return <p class={['disc-note', { 'disc-note-small': !!props.small }]}>{props.children}</p>
}

/** 引导按钮：按 guide.action 渲染链接或重试按钮。 */
function GuideAction(props: { guide: ErrorGuide; onRetry: () => void }) {
  return (
    <Switch>
      <Match when={props.guide.action === 'store'}>
        <a class="btn btn-primary" href="#/store">
          {props.guide.actionText}
        </a>
      </Match>
      <Match when={props.guide.action === 'plugins'}>
        <a class="btn btn-primary" href="#/store/plugins">
          {props.guide.actionText}
        </a>
      </Match>
      <Match when={props.guide.action === 'retry'}>
        <button type="button" class="btn btn-primary" onClick={() => props.onRetry()}>
          {props.guide.actionText}
        </button>
      </Match>
    </Switch>
  )
}

/** 错误块：白话标题 + 「怎么办」+ 可复制命令 + 主操作；错误码与原始提示进折叠区。 */
export function ErrorCallout(props: { error: ApiError; onRetry: () => void }) {
  const kind = () => errorKind(props.error)
  const guide = () => errorGuide(kind())
  return (
    <Callout tone={kind() === 'noperm' ? 'warn' : 'error'} title={guide().title}>
      <For each={guide().lines}>{(line) => <p>{line}</p>}</For>
      <For each={guide().commands}>{(command) => <code class="disc-cmd">{command}</code>}</For>
      <div class="disc-ops">
        <GuideAction guide={guide()} onRetry={props.onRetry} />
      </div>
      <Show when={props.error.code || props.error.hint}>
        <details class="disc-details">
          <summary>查看后端原始提示</summary>
          <Show when={props.error.code}>
            <div class="disc-code">{props.error.code}</div>
          </Show>
          <Show when={props.error.message}>
            <p>{props.error.message}</p>
          </Show>
          <Show when={props.error.hint}>
            <p>{props.error.hint}</p>
          </Show>
        </details>
      </Show>
    </Callout>
  )
}
