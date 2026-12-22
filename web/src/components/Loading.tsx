// 加载态：旋转指示器或骨架屏，带 aria-busy（FRONTEND 红线 5：不用全屏遮罩，超 300ms 才出骨架）。
import { For, Show } from 'solid-js'
import { t } from '../i18n'

export interface LoadingProps {
  /** spinner（默认）或 skeleton。 */
  variant?: 'spinner' | 'skeleton'
  /** 可读文案，默认「正在加载」。 */
  label?: string
  /** 骨架行数，默认 3。 */
  lines?: number
  /** 行内布局（不占整行）。 */
  inline?: boolean
  /** 最小高度，如 "120px"。 */
  minHeight?: string
}

export default function Loading(props: LoadingProps) {
  const label = () => props.label ?? t('common.loading')

  return (
    <Show
      when={props.variant === 'skeleton'}
      fallback={
        <div
          class={['kore-loading', { 'is-inline': props.inline }]}
          role="status"
          aria-live="polite"
          aria-busy="true"
          style={props.minHeight ? { 'min-height': props.minHeight } : undefined}
        >
          <span class="kore-spinner" aria-hidden="true" />
          <span class="kore-loading-label">{label()}…</span>
        </div>
      }
    >
      <div
        class="kore-skeleton"
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={label()}
        style={props.minHeight ? { 'min-height': props.minHeight } : undefined}
      >
        <For each={Array.from({ length: Math.max(1, props.lines ?? 3) }, (_, i) => i)}>
          {() => <div class="kore-skeleton-line" aria-hidden="true" />}
        </For>
      </div>
    </Show>
  )
}
