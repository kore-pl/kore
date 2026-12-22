// 操作宏录制器：只在【主壳视图层】拦截 fetch 里的 invoke 请求。
// - 录制会话是模块级的：用户切到别的页面继续操作时步骤不丢；
// - 只在录制期间安装 window.fetch 钩子，停止 / 放弃后立刻还原（不长期劫持全局）；
// - 回放复用共享 invoke 契约（api/client.ts），不经过本钩子（回放时禁止录制）。
import { createSignal } from 'solid-js'
import { sanitizeParams } from './storage'
import type { MacroStep } from './storage'

export interface RecordSession {
  active: boolean
  steps: MacroStep[]
  startedAt: string
}

const [recordSession, setRecordSession] = createSignal<RecordSession | null>(null)
const [capturedCount, setCapturedCount] = createSignal(0)

let nativeFetch: typeof fetch | null = null

const INVOKE_PATH_RE = /^\/api\/v1\/invoke\/([^/]+)\/([^/?]+)/

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

function capture(input: RequestInfo | URL, init?: RequestInit): MacroStep | null {
  let path = urlOf(input)
  try {
    path = new URL(path, window.location.origin).pathname
  } catch {
    // 解析不了就按原样匹配（相对路径也能命中）。
  }
  const match = INVOKE_PATH_RE.exec(path)
  if (!match) return null
  const method = (init?.method ?? 'GET').toUpperCase()
  if (method !== 'POST') return null // invoke 一律 POST；静态资源等 GET 不录
  let params: unknown = {}
  const body = init?.body
  if (typeof body === 'string') {
    try {
      params = JSON.parse(body)
    } catch {
      params = {}
    }
  } else if (body !== null && body !== undefined && typeof body === 'object' && !(body instanceof FormData)) {
    params = body
  }
  const clean = sanitizeParams(params)
  let action = match[2]
  try {
    action = decodeURIComponent(action)
  } catch {
    // 保留原样
  }
  return { plugin: match[1], method: action, params: clean.params, redacted: clean.redacted }
}

function installHook(): void {
  if (nativeFetch) return
  nativeFetch = window.fetch.bind(window)
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const session = recordSession()
    if (session?.active) {
      const step = capture(input, init)
      if (step) {
        session.steps.push(step)
        setCapturedCount(session.steps.length)
      }
    }
    return nativeFetch!(input, init)
  }) as typeof fetch
}

function uninstallHook(): void {
  if (!nativeFetch) return
  window.fetch = nativeFetch
  nativeFetch = null
}

/** 开始录制（安装钩子）。 */
export function beginRecord(): void {
  setRecordSession({ active: true, steps: [], startedAt: new Date().toISOString() })
  setCapturedCount(0)
  installHook()
}

/** 停止录制并返回捕获的步骤（卸载钩子）。 */
export function stopRecord(): MacroStep[] {
  const session = recordSession()
  const steps = session ? session.steps.slice() : []
  setRecordSession(null)
  setCapturedCount(0)
  uninstallHook()
  return steps
}

/** 放弃本次录制（卸载钩子）。 */
export function discardRecord(): void {
  setRecordSession(null)
  setCapturedCount(0)
  uninstallHook()
}

/** 当前录制会话（响应式；null 表示未录制）。 */
export function currentRecord(): RecordSession | null {
  return recordSession()
}

/** 已捕获步数（响应式）。 */
export function recordCount(): number {
  return capturedCount()
}

/** 是否正在录制。 */
export function isRecording(): boolean {
  return recordSession()?.active === true
}
