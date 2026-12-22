// 通用异步加载：data / error / loading 三态 + reload；组件卸载时中断在途请求。
// 每个分区在挂载时加载自己的只读数据，切走即 abort（不轮询，G-19）。
import { createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'

/** 一次异步加载的句柄。 */
export interface CallHandle<T> {
  data: () => T | null
  error: () => ApiError | null
  loading: () => boolean
  reload: () => Promise<void>
}

/** 创建加载器：loader 收到的 signal 在组件卸载或下一次 reload 时被 abort。 */
export function createCall<T>(loader: (signal: AbortSignal) => Promise<T>): CallHandle<T> {
  const [data, setData] = createSignal<T | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(false)
  let controller: AbortController | null = null
  let disposed = false

  onSettled(() => () => {
    disposed = true
    controller?.abort()
  })

  async function reload(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    try {
      const result = await loader(ctrl.signal)
      if (disposed || ctrl.signal.aborted) return
      setData(() => result)
      setError(null)
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setLoading(false)
    }
  }

  return { data, error, loading, reload }
}

/**
 * 外部刷新信号变化后重跑（跳过首次：首次加载由挂载时的 onSettled 负责）。
 * 必须在组件体内调用。
 */
export function onGeneration(generation: () => number, reload: () => void): void {
  createEffect(generation, () => reload(), { defer: true })
}
