// 抽屉（侧滑面板）：右侧默认，支持 left / bottom；焦点陷阱、Esc、遮罩策略与 Modal 同一套。
// 适合移动端导航、详情侧栏、批量操作面板；内容多时用 Drawer，短确认用 Modal。
import { Show, createUniqueId, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { Portal } from '@solidjs/web'
import { installOverlay } from './overlay'
import { t } from '../i18n'

export interface DrawerProps {
  open: boolean
  title?: string
  children: JSX.Element
  footer?: JSX.Element
  onClose?: () => void
  side?: 'right' | 'left' | 'bottom'
  size?: 'sm' | 'md' | 'lg'
  closeOnEsc?: boolean
  closeOnMask?: boolean
  ariaLabel?: string
  class?: string
}

function DrawerPanel(props: { drawer: DrawerProps }) {
  let panel!: HTMLElement
  const titleId = `kore-drawer-title-${createUniqueId()}`
  const close = () => props.drawer.onClose?.()

  onSettled(() =>
    installOverlay(panel, {
      onEscape: () => {
        if (props.drawer.closeOnEsc !== false) close()
      },
      lockScroll: true,
    }),
  )

  return (
    <div
      class="kore-drawer-mask"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && props.drawer.closeOnMask !== false) close()
      }}
    >
      <aside
        ref={panel}
        class={[
          'kore-drawer',
          `is-${props.drawer.side ?? 'right'}`,
          `is-${props.drawer.size ?? 'md'}`,
          props.drawer.class ?? '',
        ]}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.drawer.title ? titleId : undefined}
        aria-label={props.drawer.title ? undefined : (props.drawer.ariaLabel ?? '抽屉')}
        tabindex="-1"
      >
        <header class="kore-drawer-head">
          <Show when={props.drawer.title}>
            <h2 class="kore-drawer-title" id={titleId}>
              {props.drawer.title}
            </h2>
          </Show>
          <Show when={props.drawer.onClose}>
            <button type="button" class="kore-drawer-close" aria-label={t('common.close')} onClick={close}>
              ×
            </button>
          </Show>
        </header>
        <div class="kore-drawer-body">{props.drawer.children}</div>
        <Show when={props.drawer.footer}>
          <footer class="kore-drawer-foot">{props.drawer.footer}</footer>
        </Show>
      </aside>
    </div>
  )
}

export default function Drawer(props: DrawerProps) {
  return (
    <Portal mount={document.body}>
      <Show when={props.open}>
        <DrawerPanel drawer={props} />
      </Show>
    </Portal>
  )
}
