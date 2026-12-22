// 安装 / 升级进度：优先订阅 GET /api/v1/events（SSE，请求级连接）。
// 每个任务的事件 data 形如 { task_id, phase?, percent?, message? }，task_id = <plugin-id>@<version>
// （与 internal/core/httpapi/sse.go 的 taskID 同口径）。
// SSE 不可用（浏览器不支持 / 401 / 断网 / 后端未装配）时，静默降级为每 2 秒刷新一次插件状态，
// 并在界面上如实说明；空闲时不开轮询（G-19）。
import { createEffect, createMemo, createSignal, createStore, onSettled } from 'solid-js'
import type { TaskEvent } from './types'
import { ENDPOINTS } from './data'

/** 单个任务的进度快照。 */
export interface TaskProgress {
  phase: string
  percent: number
  message: string
}

export interface TaskTracker {
  /** task_id → 进度；卡片状态条读它。 */
  progress: Record<string, TaskProgress>
  /** SSE 是否可用。 */
  sseAvailable: () => boolean
  /** 当前是否处于降级轮询。 */
  polling: () => boolean
  /** 开始跟踪一个任务，返回幂等的结束函数。 */
  begin: (id: string, version: string) => () => void
  /** 进度文案：真实阶段 + 百分比，没有真实事件时显示兜底文案。 */
  label: (id: string, version: string) => string
}

/** 阶段名 → 用户可读文案（与 sse.go 的阶段枚举一致）。 */
const PHASE_LABELS: Record<string, string> = {
  download: '正在下载…',
  verify: '正在校验签名…',
  extract: '正在解包…',
  register: '正在登记插件…',
  reload: '正在重载插件…',
}

/** 兜底轮询间隔（毫秒）：只在有任务进行中时运行。 */
const POLL_INTERVAL_MS = 2000

function parseEvent(raw: string): TaskEvent | null {
  try {
    return JSON.parse(raw || '{}') as TaskEvent
  } catch {
    return null
  }
}

export function createTaskTracker(onPoll: () => void): TaskTracker {
  const [progress, setProgress] = createStore<Record<string, TaskProgress>>({})
  const [sseAvailable, setSseAvailable] = createSignal(false)
  const [activeCount, setActiveCount] = createSignal(0)
  // 降级轮询是派生状态：有任务进行中且 SSE 不可用。不在 effect 里写信号（Solid 2.0 禁止 owned scope 写入）。
  const polling = createMemo(() => activeCount() > 0 && !sseAvailable())
  // 已收到真实事件的任务：收到后不再显示按耗时的兜底文案。
  const realTasks = new Set<string>()
  // 未完成任务的兜底定时器：视图卸载时统一清理。
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>()
  let source: EventSource | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let gotRealEvent = false

  function write(taskId: string, patch: Partial<TaskProgress>): void {
    setProgress((s) => {
      const current = s[taskId]
      if (!current) return
      s[taskId] = { ...current, ...patch }
    })
  }

  function handle(kind: 'progress' | 'done' | 'failed', event: MessageEvent): void {
    const data = parseEvent(String(event.data ?? ''))
    const taskId = data?.task_id
    if (!data || !taskId || !progress[taskId]) return
    gotRealEvent = true
    realTasks.add(taskId)
    if (kind === 'progress') {
      write(taskId, {
        phase: data.phase ?? '',
        percent: typeof data.percent === 'number' ? data.percent : 0,
        message: data.message ?? '',
      })
    } else if (kind === 'done') {
      write(taskId, { phase: '', percent: 100, message: data.message || '安装完成' })
    } else {
      write(taskId, {
        phase: data.phase ?? '',
        percent: typeof data.percent === 'number' ? data.percent : 100,
        message: data.message || '安装失败',
      })
    }
  }

  function openSse(): void {
    if (typeof EventSource === 'undefined') return
    try {
      source = new EventSource(ENDPOINTS.events)
    } catch {
      source = null
      return
    }
    source.addEventListener('open', () => setSseAvailable(true))
    source.addEventListener('task.progress', (event) => handle('progress', event))
    source.addEventListener('task.done', (event) => handle('done', event))
    source.addEventListener('task.failed', (event) => handle('failed', event))
    source.addEventListener('error', () => {
      if (!source) return
      setSseAvailable(false)
      // 还没收到任何真实事件就出错：判定 SSE 不可用并主动关闭，避免 EventSource 无限自动重连。
      if (!gotRealEvent || source.readyState === EventSource.CLOSED) {
        source.close()
        source = null
      }
    })
  }

  function closeSse(): void {
    if (source) {
      source.close()
      source = null
    }
    setSseAvailable(false)
  }

  function stopPolling(): void {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  // 有任务进行中且 SSE 不可用 → 启动 2s 轮询；任务结束或 SSE 恢复 → 立即停（不留后台定时器）。
  // 轮询状态本身由 polling() 派生，本 effect 只管理定时器这一个副作用。
  createEffect(
    () => polling(),
    (shouldPoll) => {
      if (shouldPoll) {
        if (pollTimer === null) pollTimer = setInterval(onPoll, POLL_INTERVAL_MS)
      } else {
        stopPolling()
      }
      return () => stopPolling()
    },
  )

  function begin(id: string, version: string): () => void {
    const taskId = `${id}@${version}`
    setProgress((s) => {
      s[taskId] = { phase: '', percent: 0, message: '' }
    })
    // 没有真实事件时按耗时给兜底文案（与旧商店一致的 2.5s / 7s 两档）。
    const timers = [
      setTimeout(() => {
        if (!realTasks.has(taskId)) write(taskId, { message: '校验中…' })
      }, 2500),
      setTimeout(() => {
        if (!realTasks.has(taskId)) write(taskId, { message: '安装中…' })
      }, 7000),
    ]
    for (const timer of timers) pendingTimers.add(timer)
    setActiveCount((n) => n + 1)
    let stopped = false
    return () => {
      if (stopped) return
      stopped = true
      for (const timer of timers) {
        clearTimeout(timer)
        pendingTimers.delete(timer)
      }
      realTasks.delete(taskId)
      setProgress((s) => {
        delete s[taskId]
      })
      setActiveCount((n) => Math.max(0, n - 1))
    }
  }

  function label(id: string, version: string): string {
    const entry = progress[`${id}@${version}`]
    if (!entry) return ''
    if (entry.phase) return `${PHASE_LABELS[entry.phase] ?? '处理中…'} ${entry.percent}%`
    return entry.message || '安装中…'
  }

  // SSE 只在该视图存活期间保持；卸载时关闭连接、清掉轮询与兜底定时器。
  onSettled(() => {
    openSse()
    return () => {
      for (const timer of pendingTimers) clearTimeout(timer)
      pendingTimers.clear()
      closeSse()
      stopPolling()
    }
  })

  return { progress, sseAvailable, polling, begin, label }
}
