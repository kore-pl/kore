// 运行环境视图的小组件：面板壳、错误态、提示行、键值表、安装命令列表。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { ApiError } from '../../api/client'
import { ErrorState } from '../../components'
import { t } from '../../i18n'
import { tt } from './copy'
import type { RuntimeTab } from './data'

/** 统一面板：标题 + 可选说明/操作 + 内容（复用主壳 .panel 结构）。 */
export function Panel(props: {
  title: string
  meta?: JSX.Element
  actions?: JSX.Element
  class?: string
  children: JSX.Element
}) {
  return (
    <section class={['panel', 'rt-panel', props.class ?? '']}>
      <div class="panel-head rt-panel-head">
        <span class="panel-title">{props.title}</span>
        <div class="panel-meta rt-panel-meta">
          {props.meta}
          {props.actions}
        </div>
      </div>
      {props.children}
    </section>
  )
}

/** 错误态：白话说明 + 怎么办 + 折叠错误码；error 为空时不渲染。 */
export function InlineError(props: {
  error: ApiError | string | null
  title?: string
  hint?: string
  onRetry?: () => void
}) {
  const message = () => (typeof props.error === 'string' ? props.error : (props.error?.message ?? ''))
  const code = () => (props.error && typeof props.error !== 'string' ? props.error.code : undefined)
  const detail = () => {
    const err = props.error
    if (!err || typeof err === 'string' || err.detail === undefined) return undefined
    return typeof err.detail === 'string' ? err.detail : JSON.stringify(err.detail)
  }
  return (
    <Show when={props.error}>
      <div class="rt-error-host">
        <ErrorState
          compact
          title={props.title ?? tt('error.title', '出错了')}
          message={message()}
          hint={
            props.hint ??
            tt('error.hint', '请稍后重试；若连续失败，去「软件商店 → 插件管理」确认运行时插件已启用。')
          }
          code={code()}
          detail={detail()}
          onRetry={props.onRetry}
          retryText={t('common.retry')}
        />
      </div>
    </Show>
  )
}

/** 一行提示：普通说明 / 成功 / 失败。 */
export function Note(props: { tone?: 'muted' | 'ok' | 'error'; children: JSX.Element }) {
  return (
    <p
      role={props.tone === 'ok' ? 'status' : undefined}
      class={[
        'rt-note',
        {
          'rt-note-ok': props.tone === 'ok',
          'rt-note-error': props.tone === 'error',
        },
      ]}
    >
      {props.children}
    </p>
  )
}

/** 详情键值表（版本详情用）。 */
export function Kv(props: { pairs: [string, string][] }) {
  return (
    <dl class="rt-kv">
      <For each={props.pairs}>
        {([label, value]) => (
          <>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </>
        )}
      </For>
    </dl>
  )
}

/** 未检测到运行时的安装指引：命令 / 链接 + 一句说明。 */
export function CommandList(props: { tab: RuntimeTab }) {
  return (
    <div class="rt-cmds">
      <For each={props.tab.commands}>
        {(command) => (
          <div class="rt-cmd-row">
            <Show
              when={/^https?:/.test(command.cmd)}
              fallback={<code class="rt-cmd">{command.cmd}</code>}
            >
              <a class="rt-link" href={command.cmd} target="_blank" rel="noopener noreferrer">
                {command.cmd}
              </a>
            </Show>
            <span class="rt-cmd-note">{tt(command.noteKey, command.noteFallback)}</span>
          </div>
        )}
      </For>
    </div>
  )
}

/** 大号统计数字（每页的 Display 焦点）。 */
export function Metric(props: { value: string; label: string }) {
  return (
    <div class="rt-metric">
      <span class="rt-metric-value">{props.value}</span>
      <span class="rt-metric-label">{props.label}</span>
    </div>
  )
}
