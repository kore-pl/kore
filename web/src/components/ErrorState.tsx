// 错误态：错误本身 + 「怎么办」下一步引导（FRONTEND §12 原则 4：白话 message + hint + 折叠 code）。
// 禁止把内部术语 / 裸 JSON 放在主文案里；错误码与技术细节只进折叠区。
import { Show } from 'solid-js'
import { t } from '../i18n'

export interface ErrorStateProps {
  /** 标题，默认「出错了」。 */
  title?: string
  /** 白话错误说明，默认「网络不太顺畅，稍后再试一次」。 */
  message?: string
  /** 「怎么办」引导，默认提示重试 / 检查服务 / 看日志。 */
  hint?: string
  /** 机器错误码（只进折叠区）。 */
  code?: string
  /** 原始错误详情（只进折叠区）。 */
  detail?: string
  onRetry?: () => void
  retryText?: string
  /** 文档链接（可选出口）。 */
  docsHref?: string
  docsText?: string
  compact?: boolean
}

export default function ErrorState(props: ErrorStateProps) {
  return (
    <div class={['kore-error-state', { 'is-compact': props.compact }]} role="alert">
      <svg class="kore-error-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5" stroke-linecap="round" />
        <circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none" />
      </svg>
      <div class="kore-error-body">
        <h3 class="kore-error-title">{props.title ?? t('common.error')}</h3>
        <p class="kore-error-message">{props.message ?? t('common.networkError')}</p>
        <p class="kore-error-hint">{props.hint ?? t('common.errorHint')}</p>
        <div class="kore-error-actions">
          <Show when={props.onRetry}>
            <button type="button" class="btn btn-primary" onClick={() => props.onRetry?.()}>
              {props.retryText ?? t('common.retry')}
            </button>
          </Show>
          <Show when={props.docsHref}>
            <a class="btn btn-ghost" href={props.docsHref} target="_blank" rel="noreferrer">
              {props.docsText ?? t('common.docs')}
            </a>
          </Show>
          <Show when={props.code || props.detail}>
            <details class="kore-error-details">
              <summary>{t('common.details')}</summary>
              <Show when={props.code}>
                <div class="kore-error-code">{props.code}</div>
              </Show>
              <Show when={props.detail}>
                <pre class="kore-error-detail">{props.detail}</pre>
              </Show>
            </details>
          </Show>
        </div>
      </div>
    </div>
  )
}
