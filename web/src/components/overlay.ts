// 弹层公共行为（Modal / Drawer 共用）：焦点陷阱、Esc 关闭、后台 aria-hidden、滚动锁。
// 只在组件生命周期里调用：onSettled(() => installOverlay(panel, options))，返回值即清理函数。

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
  )
}

export interface OverlayOptions {
  /** 按 Esc 或等价关闭动作时调用（由组件决定是否真的关闭）。 */
  onEscape?: () => void
  /** 关闭后把焦点还给打开前的元素，默认 true。 */
  restoreFocus?: boolean
  /** 打开期间锁 body 滚动，默认 true。 */
  lockScroll?: boolean
}

let openCount = 0
let savedOverflow = ''
let backgroundHidden = false

function lockBackground(): void {
  openCount += 1
  if (openCount > 1) return
  const app = document.getElementById('app')
  if (app && app.getAttribute('aria-hidden') !== 'true') {
    app.setAttribute('aria-hidden', 'true')
    backgroundHidden = true
  }
  savedOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
}

function unlockBackground(): void {
  openCount = Math.max(0, openCount - 1)
  if (openCount > 0) return
  if (backgroundHidden) {
    document.getElementById('app')?.removeAttribute('aria-hidden')
    backgroundHidden = false
  }
  document.body.style.overflow = savedOverflow
}

/** 安装弹层行为，返回清理函数（恢复焦点 / 解锁滚动 / 移除监听）。 */
export function installOverlay(panel: HTMLElement, options: OverlayOptions = {}): () => void {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const { onEscape, restoreFocus = true, lockScroll = true } = options

  if (lockScroll) lockBackground()

  const initial =
    panel.querySelector<HTMLElement>('[data-autofocus]') ??
    panel.querySelector<HTMLElement>('[autofocus]') ??
    focusableElements(panel)[0] ??
    panel
  initial.focus()

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && onEscape) {
      event.preventDefault()
      event.stopPropagation()
      onEscape()
      return
    }
    if (event.key !== 'Tab') return
    const items = focusableElements(panel)
    if (items.length === 0) {
      event.preventDefault()
      panel.focus()
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!active || !panel.contains(active)) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
      return
    }
    if (event.shiftKey && active === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  document.addEventListener('keydown', onKeyDown, true)

  return () => {
    document.removeEventListener('keydown', onKeyDown, true)
    if (lockScroll) unlockBackground()
    if (restoreFocus && previous && document.contains(previous)) previous.focus()
  }
}
