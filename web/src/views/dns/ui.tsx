// DNS 视图的通用展示件：面板头、提示条、键值栅格、状态胶囊、命令块。
// 只服务本视图（类名 dns- 前缀），不复制 main.css 已有的按钮 / 表格 / 空态样式。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'

/** 面板：沿用 main.css 的 .panel / .panel-head / .panel-title 结构。 */
export function Panel(props: {
  title: string
  meta?: JSX.Element
  actions?: JSX.Element
  children: JSX.Element
}) {
  return (
    <section class="panel dns-panel">
      <div class="panel-head dns-panel-head">
        <h2 class="panel-title">{props.title}</h2>
        <div class="panel-meta dns-panel-meta">
          {props.meta}
          {props.actions}
        </div>
      </div>
      <div class="dns-panel-body">{props.children}</div>
    </section>
  )
}

/** 提示条：info / warn / error / ok 四档。 */
export function Callout(props: {
  tone?: 'info' | 'warn' | 'error' | 'ok'
  title?: string
  children?: JSX.Element
}) {
  return (
    <div
      class={['dns-callout', `is-${props.tone ?? 'info'}`]}
      role={props.tone === 'error' ? 'alert' : undefined}
    >
      <Show when={props.title}>
        <p class="dns-callout-title">{props.title}</p>
      </Show>
      <Show when={props.children}>
        <div class="dns-callout-body">{props.children}</div>
      </Show>
    </div>
  )
}

/** 键值栅格。 */
export interface KvRow {
  label: string
  value: JSX.Element | string
  mono?: boolean
}

export function KvGrid(props: { rows: KvRow[]; class?: string }) {
  return (
    <dl class={['dns-kv', props.class ?? '']}>
      <For each={props.rows}>
        {(row) => (
          <>
            <dt>{row.label}</dt>
            <dd class={{ 'dns-mono': !!row.mono }}>{row.value}</dd>
          </>
        )}
      </For>
    </dl>
  )
}

/** 状态胶囊：颜色只做辅助，文本始终可读。 */
export function Chip(props: {
  tone?: 'ok' | 'warn' | 'fail' | 'na' | 'info'
  title?: string
  children: JSX.Element
}) {
  return (
    <span class={['dns-chip', `is-${props.tone ?? 'na'}`]} title={props.title}>
      {props.children}
    </span>
  )
}

/** 可复制的命令块（只读展示；手机上横向滚动，不撑破页面）。 */
export function CommandBlock(props: { commands: string[] }) {
  return (
    <Show when={props.commands.length > 0}>
      <div class="dns-cmds">
        <For each={props.commands}>
          {(command) => (
            <code class="dns-cmd" tabindex="0" aria-label="可复制的命令">
              {command}
            </code>
          )}
        </For>
      </div>
    </Show>
  )
}
