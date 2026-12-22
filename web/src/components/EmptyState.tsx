// 空态四件套（DESIGN-SYSTEM C6）：图标 + 标题 + 一句解释 + 主操作。
// 空态不是死胡同：有可执行动作就给按钮，否则至少给一个跳转出口。
import { Show } from 'solid-js'
import type { JSX } from '@solidjs/web'

export interface EmptyStateProps {
  /** 说清"没有什么"，如「还没有站点」。 */
  title: string
  /** 为什么空 + 空的后果，一句话。 */
  description?: string
  /** 主操作文案（≤6 字为佳），如「新建站点」。 */
  actionText?: string
  onAction?: () => void
  /** 有 href 时渲染为链接而非按钮。 */
  href?: string
  /** 自定义图标；缺省用内置的空盒子。 */
  icon?: JSX.Element
  compact?: boolean
}

function DefaultIcon() {
  return (
    <svg class="kore-empty-icon" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
      <path d="M6 10.5 16 5l10 5.5v11L16 27 6 21.5z" stroke-linejoin="round" />
      <path d="M6 10.5 16 16l10-5.5M16 16v11" stroke-linejoin="round" />
    </svg>
  )
}

export default function EmptyState(props: EmptyStateProps) {
  return (
    <div class={['empty-state', 'kore-empty-state', { 'is-compact': props.compact }]}>
      <span class="kore-empty-icon-wrap">{props.icon ?? <DefaultIcon />}</span>
      <div class="kore-empty-body">
        <h3 class="kore-empty-title">{props.title}</h3>
        <Show when={props.description}>
          <p class="empty-state-text">{props.description}</p>
        </Show>
      </div>
      <Show when={props.actionText && (props.onAction || props.href)}>
        <Show
          when={props.href}
          fallback={
            <button type="button" class="btn btn-primary kore-empty-action" onClick={() => props.onAction?.()}>
              {props.actionText}
            </button>
          }
        >
          <a class="btn btn-primary kore-empty-action" href={props.href}>
            {props.actionText}
          </a>
        </Show>
      </Show>
    </div>
  )
}
