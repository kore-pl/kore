// 轻量 Toast 队列：模块级 createSignal，自动消失，可手动关闭。
// 使用：pushToast('已保存', { tone: 'success' })，并在 App 里挂载一次 <ToastRegion />。
import { createSignal } from 'solid-js'

export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface ToastItem {
  id: number
  message: string
  tone: ToastTone
  /** 毫秒；0 表示不自动消失。 */
  duration: number
}

const DEFAULT_DURATION = 4000
const ERROR_DURATION = 8000

const [toasts, setToasts] = createSignal<ToastItem[]>([])
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let seq = 0

/** 推入一条通知，返回 id（可传给 dismissToast 手动关闭）。 */
export function pushToast(
  message: string,
  options: { tone?: ToastTone; duration?: number } = {},
): number {
  const id = (seq += 1)
  const tone = options.tone ?? 'info'
  const item: ToastItem = {
    id,
    message,
    tone,
    duration: options.duration ?? (tone === 'error' ? ERROR_DURATION : DEFAULT_DURATION),
  }
  setToasts((list) => [...list, item])
  if (item.duration > 0) {
    timers.set(
      id,
      setTimeout(() => dismissToast(id), item.duration),
    )
  }
  return id
}

/** 关闭指定通知（自动消失与手动点击走同一条路径）。 */
export function dismissToast(id: number): void {
  const timer = timers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    timers.delete(id)
  }
  setToasts((list) => list.filter((item) => item.id !== id))
}

/** 组件内快捷 API：useToast().success('已保存')。 */
export function useToast() {
  return {
    toasts,
    push: pushToast,
    dismiss: dismissToast,
    info: (message: string, duration?: number) => pushToast(message, { tone: 'info', duration }),
    success: (message: string, duration?: number) => pushToast(message, { tone: 'success', duration }),
    warning: (message: string, duration?: number) => pushToast(message, { tone: 'warning', duration }),
    error: (message: string, duration?: number) => pushToast(message, { tone: 'error', duration }),
  }
}
