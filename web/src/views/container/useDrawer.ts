// 容器抽屉：日志（container.logs）/ 详情（container.inspect）/ 健康检查（container.health）
// + 详情里的执行命令（container.exec，argv 数组、不经 shell）。
import { createStore } from 'solid-js'
import {
  EXEC_TIMEOUT_MS_VALUE,
  errorCode,
  errorMessage,
  invokeContainer,
  summarizeError,
  tt,
} from './api'
import type { ContainerEntry, ExecResult, HealthResult, InspectResult, LogsResult } from './types'

export type DrawerMode = 'logs' | 'detail' | 'health'

export interface ExecState {
  cmd: string
  workdir: string
  userPreset: '' | 'root' | '__custom'
  customUser: string
  confirm: boolean
  busy: boolean
  result: ExecResult | null
  error: string
}

export interface DrawerState {
  mode: DrawerMode | ''
  id: string
  name: string
  loading: boolean
  logs: LogsResult | null
  detail: InspectResult | null
  health: HealthResult | null
  error: string
  errorHint: string
  errorCode: string
  since: string
}

export interface DrawerSection {
  state: DrawerState
  exec: ExecState
  open: (mode: DrawerMode, c: ContainerEntry) => void
  close: () => void
  closeIf: (id: string) => void
  reload: () => Promise<void>
  setSince: (value: string) => void
  setExecCmd: (value: string) => void
  setExecWorkdir: (value: string) => void
  setUserPreset: (value: '' | 'root' | '__custom') => void
  setCustomUser: (value: string) => void
  setExecConfirm: (value: boolean) => void
  currentUser: () => string
  canExec: () => boolean
  runExec: () => Promise<void>
  dispose: () => void
}

function freshExec(): ExecState {
  return {
    cmd: '',
    workdir: '',
    userPreset: '',
    customUser: '',
    confirm: false,
    busy: false,
    result: null,
    error: '',
  }
}

/** 容器抽屉分区。 */
export function createDrawerSection(): DrawerSection {
  const [state, setState] = createStore<DrawerState>({
    mode: '',
    id: '',
    name: '',
    loading: false,
    logs: null,
    detail: null,
    health: null,
    error: '',
    errorHint: '',
    errorCode: '',
    since: '',
  })
  const [exec, setExec] = createStore<ExecState>(freshExec())
  let disposed = false
  const alive = () => !disposed

  function open(mode: DrawerMode, c: ContainerEntry): void {
    setState((s) => {
      s.mode = mode
      s.id = c.id
      s.name = c.name || c.id
      s.loading = true
      s.logs = null
      s.detail = null
      s.health = null
      s.error = ''
      s.errorHint = ''
      s.errorCode = ''
      s.since = ''
    })
    // Solid 2.0 的 store setter 只接受 draft 函数：返回新对象即整体替换。
    setExec(() => freshExec())
    void reload(c.id, mode)
  }

  function close(): void {
    setState((s) => {
      s.mode = ''
      s.id = ''
      s.name = ''
    })
  }

  function closeIf(id: string): void {
    if (state.id === id) close()
  }

  async function reload(idOverride?: string, modeOverride?: DrawerMode): Promise<void> {
    const id = idOverride ?? state.id
    const mode = modeOverride ?? state.mode
    if (!id || !mode || !alive()) return
    setState((s) => {
      s.loading = true
      s.error = ''
      s.errorHint = ''
      s.errorCode = ''
    })
    try {
      if (mode === 'logs') {
        const params: Record<string, unknown> = { id, tail: 200 }
        if (state.since) params.since = state.since
        const data = await invokeContainer<LogsResult>('logs', params)
        if (!alive() || state.id !== id || state.mode !== mode) return
        setState((s) => {
          s.loading = false
          s.logs = data
        })
        return
      }
      if (mode === 'health') {
        const data = await invokeContainer<HealthResult>('health', { id })
        if (!alive() || state.id !== id || state.mode !== mode) return
        setState((s) => {
          s.loading = false
          s.health = data
        })
        return
      }
      const data = await invokeContainer<InspectResult>('inspect', { id })
      if (!alive() || state.id !== id || state.mode !== mode) return
      setState((s) => {
        s.loading = false
        s.detail = data
      })
    } catch (err) {
      if (!alive() || state.id !== id || state.mode !== mode) return
      const summary = summarizeError(err)
      setState((s) => {
        s.loading = false
        s.error = summary.message
        s.errorHint = summary.hint
        s.errorCode = summary.code
      })
    }
  }

  function setSince(value: string): void {
    setState((s) => {
      s.since = value
    })
  }

  function setExecCmd(value: string): void {
    setExec((s) => {
      s.cmd = value
    })
  }

  function setExecWorkdir(value: string): void {
    setExec((s) => {
      s.workdir = value
    })
  }

  function setUserPreset(value: '' | 'root' | '__custom'): void {
    const nextUser = value === '__custom' ? exec.customUser.trim() : value
    setExec((s) => {
      s.userPreset = value
      if (value !== '__custom') s.customUser = ''
      if (!isRootUserValue(nextUser)) s.confirm = false
    })
  }

  function setCustomUser(value: string): void {
    const nextUser =
      exec.userPreset === '__custom' ? value.trim() : exec.userPreset
    setExec((s) => {
      s.customUser = value
      if (!isRootUserValue(nextUser)) s.confirm = false
    })
  }

  function setExecConfirm(value: boolean): void {
    setExec((s) => {
      s.confirm = value
    })
  }

  function currentUser(): string {
    return exec.userPreset === '__custom' ? exec.customUser.trim() : exec.userPreset
  }

  function canExec(): boolean {
    if (exec.busy || exec.cmd.trim() === '') return false
    return !isRootUserValue(currentUser()) || exec.confirm
  }

  async function runExec(): Promise<void> {
    if (!canExec()) return
    const argv = exec.cmd
      .split('\n')
      .map((line) => line.replace(/\r$/, '').trim())
      .filter((line) => line !== '')
    if (!argv.length) return
    const id = state.id
    const user = currentUser()
    const params: Record<string, unknown> = { id, cmd: argv }
    if (exec.workdir.trim()) params.workdir = exec.workdir.trim()
    if (user) params.user = user
    if (isRootUserValue(user)) params.confirm = true
    setExec((s) => {
      s.busy = true
      s.result = null
      s.error = ''
    })
    try {
      const data = await invokeContainer<ExecResult>('exec', params, EXEC_TIMEOUT_MS_VALUE)
      if (!alive() || state.id !== id) return
      setExec((s) => {
        s.busy = false
        s.result = data
      })
    } catch (err) {
      if (!alive() || state.id !== id) return
      setExec((s) => {
        s.busy = false
        s.error = execErrorText(err)
      })
    }
  }

  function dispose(): void {
    disposed = true
  }

  return {
    state,
    exec,
    open,
    close,
    closeIf,
    reload,
    setSince,
    setExecCmd,
    setExecWorkdir,
    setUserPreset,
    setCustomUser,
    setExecConfirm,
    currentUser,
    canExec,
    runExec,
    dispose,
  }
}

/** 容器内身份是否是 root（含 0 / root:root 这类写法）。 */
export function isRootUserValue(value: string): boolean {
  const parts = String(value || '')
    .trim()
    .toLowerCase()
    .split(':')
  return parts.some((part) => part === 'root' || part === '0')
}

/** exec 错误翻人话：策略拒绝不建议重试；root 未确认引导勾选；其它按错误摘要。 */
function execErrorText(err: unknown): string {
  const code = errorCode(err)
  const msg = errorMessage(err)
  if (/被拒绝：/.test(msg)) {
    return tt(
      'exec.denied',
      '该命令被安全策略拒绝：{msg}。这是策略拦截而非临时故障，请换一种方式完成，不需要重试。',
      { msg },
    )
  }
  if (code === 'E_INVALID' && /confirm|root/i.test(msg)) {
    return tt('exec.rootConfirm', '以 root 执行需要先勾选「我确认以 root 执行」：{msg}', { msg })
  }
  const summary = summarizeError(err)
  return summary.hint ? `${summary.message}。${summary.hint}` : summary.message
}
