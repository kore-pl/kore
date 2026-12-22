// 网络管理视图的通用展示件：面板头、提示条、键值栅格、状态胶囊、不可用卡片、插件缺失空态。
// 只服务本视图（类名 net- 前缀），不复制 main.css 已有的按钮 / 表格 / 空态样式。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import EmptyState from '../../components/EmptyState'

/** 面板：沿用 main.css 的 .panel / .panel-head / .panel-title 结构。 */
export function Panel(props: {
  title: string
  meta?: JSX.Element
  actions?: JSX.Element
  children: JSX.Element
  class?: string
}) {
  return (
    <section class={['panel', 'net-panel', props.class ?? '']}>
      <div class="panel-head net-panel-head">
        <h2 class="panel-title">{props.title}</h2>
        <div class="panel-meta net-panel-meta">
          {props.meta}
          {props.actions}
        </div>
      </div>
      <div class="net-panel-body">{props.children}</div>
    </section>
  )
}

/** 提示条：info / warn / error / ok 四档，颜色 + 标题文字双通道。 */
export function Callout(props: {
  tone?: 'info' | 'warn' | 'error' | 'ok'
  title?: string
  children?: JSX.Element
}) {
  return (
    <div
      class={['net-callout', `is-${props.tone ?? 'info'}`]}
      role={props.tone === 'error' ? 'alert' : undefined}
    >
      <Show when={props.title}>
        <p class="net-callout-title">{props.title}</p>
      </Show>
      <Show when={props.children}>
        <div class="net-callout-body">{props.children}</div>
      </Show>
    </div>
  )
}

/** 键值栅格：一行一个事实，label 弱色、value 主色。 */
export interface KvRow {
  label: string
  value: JSX.Element | string
  mono?: boolean
}

export function KvGrid(props: { rows: KvRow[]; class?: string }) {
  return (
    <dl class={['net-kv', props.class ?? '']}>
      <For each={props.rows}>
        {(row) => (
          <>
            <dt>{row.label}</dt>
            <dd class={{ 'net-mono': !!row.mono }}>{row.value}</dd>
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
    <span class={['net-chip', `is-${props.tone ?? 'na'}`]} title={props.title}>
      {props.children}
    </span>
  )
}

/**
 * 插件结果 available=false 的降级卡片：原因 + 怎么办 + 错误码，不伪装成「0 条数据」。
 * 这是插件返回的降级信息（不是协议错误），与请求失败区分展示。
 */
export function UnavailableCard(props: {
  title: string
  error?: string
  code?: string
  hint?: string
  onRetry?: () => void
}) {
  return (
    <div class="net-unavailable" role="status">
      <p class="net-unavailable-title">{props.title}</p>
      <Show when={props.error}>
        <p class="net-unavailable-text">{props.error}</p>
      </Show>
      <Show when={props.hint}>
        <p class="net-unavailable-hint">怎么办：{props.hint}</p>
      </Show>
      <div class="net-unavailable-foot">
        <Show when={props.code}>
          <code class="net-code">{props.code}</code>
        </Show>
        <Show when={props.onRetry}>
          <button type="button" class="btn" onClick={() => props.onRetry?.()}>
            重试
          </button>
        </Show>
      </div>
    </div>
  )
}

/** 插件未安装 / 未启用：可操作空态，指向插件管理而不是留空白。 */
export function PluginMissing(props: { plugin: string }) {
  return (
    <EmptyState
      title={`还没有安装或启用「${props.plugin}」插件`}
      description="这个页面的能力由插件提供：安装并启用后，数据会自动出现在这里。"
      actionText="去插件管理"
      href="#/store/plugins"
    />
  )
}
