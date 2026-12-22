// Toast 渲染区：aria-live 播报，堆叠在视口右下（手机底部），点击 × 或超时自动消失。
// 只需在 App 根挂载一次：<ToastRegion />。
import { For } from 'solid-js'
import { dismissToast, useToast } from './useToast'
import { t } from '../i18n'

export default function ToastRegion() {
  const { toasts } = useToast()
  return (
    <div class="kore-toast-region" aria-live="polite" aria-relevant="additions text">
      <For each={toasts()}>
        {(item) => (
          <div class={['kore-toast', `is-${item.tone}`]} role="status">
            <span class="kore-toast-dot" aria-hidden="true" />
            <span class="kore-toast-msg">{item.message}</span>
            <button
              type="button"
              class="kore-toast-close"
              aria-label={t('common.dismiss')}
              onClick={() => dismissToast(item.id)}
            >
              ×
            </button>
          </div>
        )}
      </For>
    </div>
  )
}
