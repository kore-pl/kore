// 页面内轻提示：失败用 role=alert，成功用 role=status；可选关闭按钮。
import { Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { tt } from './api'

export default function NoticeBox(props: {
  tone?: 'ok' | 'fail'
  children: JSX.Element
  onClose?: () => void
}) {
  return (
    <div
      class={['adp-notice', props.tone === 'ok' ? 'is-ok' : props.tone === 'fail' ? 'is-fail' : '']}
      role={props.tone === 'fail' ? 'alert' : 'status'}
    >
      <span class="adp-notice-text">{props.children}</span>
      <Show when={props.onClose}>
        <button
          type="button"
          class="adp-notice-close"
          aria-label={tt('common.close', '关闭')}
          onClick={() => props.onClose?.()}
        >
          ×
        </button>
      </Show>
    </div>
  )
}
