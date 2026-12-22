// 二次确认框：危险操作（删除 / 卸载 / 停用）必须经过它，按钮文案可自定义。
// 基于 Modal：Esc / 遮罩等同「取消」，忙碌时禁用关闭；默认焦点落在「取消」上。
import { Show, createUniqueId } from 'solid-js'
import type { JSX } from '@solidjs/web'
import Modal from './Modal'
import { t } from '../i18n'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  /** 一句话说明将发生什么（白话，不用内部术语）。 */
  message?: string | JSX.Element
  /** 影响范围 / 不可撤销提示等附加说明。 */
  detail?: string
  confirmText?: string
  cancelText?: string
  /** danger 用于不可逆操作（红色确认按钮）。 */
  tone?: 'default' | 'danger'
  /** 请求进行中：两个按钮都禁用，且不可关闭。 */
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog(props: ConfirmDialogProps) {
  const messageId = `kore-confirm-msg-${createUniqueId()}`

  return (
    <Modal
      open={props.open}
      title={props.title}
      size="sm"
      closeOnMask={!props.busy}
      closeOnEsc={!props.busy}
      ariaDescribedBy={props.message ? messageId : undefined}
      onClose={() => {
        if (!props.busy) props.onCancel()
      }}
      footer={
        <>
          <button type="button" class="btn" data-autofocus disabled={props.busy} onClick={() => props.onCancel()}>
            {props.cancelText ?? t('common.cancel')}
          </button>
          <button
            type="button"
            class={props.tone === 'danger' ? 'btn kore-btn-danger' : 'btn btn-primary'}
            disabled={props.busy}
            onClick={() => props.onConfirm()}
          >
            {props.busy ? t('common.processing') : (props.confirmText ?? t('common.confirm'))}
          </button>
        </>
      }
    >
      <Show when={props.message}>
        {(message) => (
          <div id={messageId}>
            <Show when={typeof props.message === 'string'} fallback={<div class="kore-modal-text">{message()}</div>}>
              <p class="kore-modal-text">{String(props.message)}</p>
            </Show>
          </div>
        )}
      </Show>
      <Show when={props.detail}>
        <p class="kore-confirm-detail">{props.detail}</p>
      </Show>
    </Modal>
  )
}
