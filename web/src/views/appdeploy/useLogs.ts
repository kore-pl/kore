// 运行日志分区：app-deploy.logs（tail 100/200/500/1000）。只读、手动刷新，不轮询。
import { createStore } from 'solid-js'
import { errorMessage, humanError, invokeApp, tt } from './api'
import type { DeployShared } from './useAppDeploy'
import type { AppLogsResult } from './types'

export interface LogsState {
  name: string
  tail: number
  busy: boolean
  lines: string[]
  truncated: boolean
  meta: string
  error: string
}

export interface LogsSection {
  state: LogsState
  select: (name: string) => void
  setTail: (tail: number) => void
  reload: (name?: string) => Promise<void>
  dispose: () => void
}

/** 可选的日志行数（与后端 1..2000 的边界一致，取旧版的四个档位）。 */
export const TAIL_OPTIONS = [100, 200, 500, 1000] as const

/** 运行日志分区。 */
export function createLogsSection(shared: DeployShared, names: () => string[]): LogsSection {
  const [state, setState] = createStore<LogsState>({
    name: '',
    tail: 200,
    busy: false,
    lines: [],
    truncated: false,
    meta: '',
    error: '',
  })
  let disposed = false
  const alive = () => !disposed

  function currentName(): string {
    const list = names()
    if (state.name && list.includes(state.name)) return state.name
    return list[0] ?? ''
  }

  async function reload(name?: string, tail?: number): Promise<void> {
    if (!alive() || shared.availability() !== 'ready') return
    const target = name ?? currentName()
    const tailValue = tail ?? state.tail
    setState((s) => {
      s.name = target
      s.error = ''
      if (!target) {
        s.lines = []
        s.meta = ''
        s.truncated = false
        return
      }
      s.busy = true
    })
    if (!target) return
    try {
      const data = await invokeApp<AppLogsResult>('logs', { name: target, tail: tailValue })
      if (!alive()) return
      const who = data.container || target
      setState((s) => {
        s.busy = false
        s.lines = Array.isArray(data.lines) ? data.lines : []
        s.truncated = !!data.truncated
        s.meta = `${data.service ? `${who} · ${data.service} 容器` : who} · ${tt('logs.meta', '最近 {n} 行', { n: data.tail || s.tail })}`
      })
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.busy = false
        s.lines = []
        s.truncated = false
        s.meta = ''
        s.error = humanError('读取日志', err, shared.version())
      })
    }
  }

  function select(name: string): void {
    if (!name || state.name === name) return
    setState((s) => {
      s.name = name
      s.lines = []
    })
    void reload(name)
  }

  function setTail(tail: number): void {
    setState((s) => {
      s.tail = tail
    })
    void reload(undefined, tail)
  }

  function dispose(): void {
    disposed = true
  }

  return { state, select, setTail, reload, dispose }
}
