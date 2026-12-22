// 通用模态框（SolidJS，迁移自旧 kore-modal 结构）：
// role=dialog + aria-modal，Esc / 遮罩点击策略可配，焦点陷阱与关闭后焦点归还由 overlay.ts 负责。
import { Show, createUniqueId, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { Portal } from '@solidjs/web'
import { installOverlay } from './overlay'
import { t } from '../i18n'

export interface ModalProps {
  open: boolean
  title?: string
  children: JSX.Element
  footer?: JSX.Element
  onClose?: () => void
  /** 面板宽度档位，默认 md（420px）。 */
  size?: 'sm' | 'md' | 'lg'
  /** Esc 是否关闭，默认 true。 */
  closeOnEsc?: boolean
  /** 点遮罩是否关闭，默认 true；危险确认框建议传 false。 */
  closeOnMask?: boolean
  /** 是否显示右上角关闭按钮，默认 true（无 onClose 时自动隐藏）。 */
  showClose?: boolean
  /** 无 title 时的可访问名称。 */
  ariaLabel?: string
  /** 正文说明元素的 id（role=dialog 的 aria-describedby）。 */
  ariaDescribedBy?: string
  class?: string
}

function ModalPanel(props: { modal: ModalProps }) {
  let panel!: HTMLDivElement
  const titleId = `kore-modal-title-${createUniqueId()}`

  onSettled(() => {
    const modal = props.modal
    return installOverlay(panel, {
      onEscape: () => {
        if (modal.closeOnEsc !== false) modal.onClose?.()
      },
      lockScroll: true,
    })
  })

  const close = () => props.modal.onClose?.()

  return (
    <div
      class="kore-modal"
      onPointerDown={(event) => {
        // 只处理「按在遮罩上」：面板内按下再拖出去不关闭
        if (event.target === event.currentTarget && props.modal.closeOnMask !== false) close()
      }}
    >
      <div
        ref={panel}
        class={`kore-modal-box is-${props.modal.size ?? 'md'}${props.modal.class ? ` ${props.modal.class}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.modal.title ? titleId : undefined}
        aria-label={props.modal.title ? undefined : (props.modal.ariaLabel ?? '对话框')}
        aria-describedby={props.modal.ariaDescribedBy}
        tabindex="-1"
      >
        <Show when={props.modal.title || props.modal.showClose !== false}>
          <div class="kore-modal-head">
            <Show when={props.modal.title}>
              <h2 class="kore-modal-title" id={titleId}>
                {props.modal.title}
              </h2>
            </Show>
            <Show when={props.modal.onClose && props.modal.showClose !== false}>
              <button type="button" class="kore-modal-close" aria-label={t('common.close')} onClick={close}>
                ×
              </button>
            </Show>
          </div>
        </Show>
        <div class="kore-modal-body">{props.modal.children}</div>
        <Show when={props.modal.footer}>
          <div class="kore-modal-actions">{props.modal.footer}</div>
        </Show>
      </div>
    </div>
  )
}

export default function Modal(props: ModalProps) {
  return (
    <Portal mount={document.body}>
      <Show when={props.open}>
        <ModalPanel modal={props} />
      </Show>
    </Portal>
  )
}
