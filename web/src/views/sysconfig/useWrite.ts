// 写操作的统一状态机：忙碌标志 + 结果消息 + 语气。
// 错误一律经 describeWriteError 转成可执行的一段话，不吞、不改写成「未知错误」。
import { createSignal } from 'solid-js'
import { describeWriteError } from './api'

/** 消息语气：空串表示中性（还没操作）。 */
export type WriteTone = '' | 'ok' | 'warn' | 'fail'

/** 一次写表单的句柄。 */
export interface WriteHandle {
  busy: () => boolean
  message: () => string
  tone: () => WriteTone
  /** 执行写操作：成功显示 okText 并回调 onDone；失败显示真实原因。 */
  run: <T>(
    task: () => Promise<T>,
    okText: string | ((result: T) => string),
    onDone?: (result: T) => void | Promise<void>,
  ) => Promise<void>
  /** 本地校验类提示（不发请求）。 */
  note: (text: string, tone?: WriteTone) => void
  reset: () => void
}

/** 创建一个写句柄（在组件体内调用）。 */
export function createWrite(): WriteHandle {
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<WriteTone>('')

  function note(text: string, nextTone: WriteTone = 'warn'): void {
    setMessage(text)
    setTone(nextTone)
  }

  async function run<T>(
    task: () => Promise<T>,
    okText: string | ((result: T) => string),
    onDone?: (result: T) => void | Promise<void>,
  ): Promise<void> {
    if (busy()) return
    setBusy(true)
    setMessage('')
    setTone('')
    try {
      const result = await task()
      setMessage(typeof okText === 'function' ? okText(result) : okText)
      setTone('ok')
      await onDone?.(result)
    } catch (err) {
      setMessage(describeWriteError(err))
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  function reset(): void {
    setMessage('')
    setTone('')
  }

  return { busy, message, tone, run, note, reset }
}
