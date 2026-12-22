// 进程守护（guard.*）：启动 / 停止 / 重启 / 状态 / 日志尾部。
// 契约：kore-plugin-runtime-<lang>/internal/*op/guard_call.go
//   guard.add { name, dir, script, args[], version }
//   guard.list {} → { apps, count, root, hint? }
//   guard.start / stop { names?: string[] }（空 = 全部）
//   guard.restart / remove { name }；guard.logs { name, lines }
// 不自动重启：内核无常驻 supervisor（G-05 / G-19），进程退出后由用户点「重启」。
import { createStore } from 'solid-js'
import type { Store } from 'solid-js'
import { ApiError, toApiError } from '../../api/client'
import { tt } from './copy'
import { GUARD_LOG_TIMEOUT_MS, GUARD_TIMEOUT_MS, invokeRuntime } from './data'
// RuntimeTab 是 data.ts 的运行时展示配置类型，不属于 types.ts 的插件契约。
import type { RuntimeTab } from './data'
import type {
  GuardActionResult,
  GuardApp,
  GuardListResult,
  GuardLogsResult,
} from './types'

/** 表单字段。 */
export interface GuardForm {
  name: string
  dir: string
  script: string
  args: string
  version: string
}

/** start / stop / restart / remove 的返回：remove 返回 { name, status }，其余是动作结果。 */
type GuardMutationResult = Partial<GuardActionResult> & { name?: string; status?: string }

export interface GuardState {
  /** null = 尚未读取。 */
  apps: GuardApp[] | null
  root: string
  loading: boolean
  error: ApiError | null
  /** '' | 'add' | `<动作>:<应用名或 *>` */
  busy: string
  message: string
  actionError: ApiError | null
  showForm: boolean
  form: GuardForm
  logFor: string
  log: GuardLogsResult | null
  logLoading: boolean
  logError: ApiError | null
}

export interface GuardController {
  state: Store<GuardState>
  load: (force?: boolean) => Promise<void>
  setForm: (field: keyof GuardForm, value: string) => void
  toggleForm: () => void
  add: () => Promise<void>
  action: (action: 'start' | 'stop' | 'restart' | 'remove', name: string) => Promise<void>
  toggleLogs: (name: string) => Promise<void>
  reset: () => void
}

/** 创建某个运行时的进程守护控制器；defaultDir 提供项目扫描的根目录作默认值。 */
export function createGuardController(
  tab: RuntimeTab,
  alive: () => boolean,
  defaultDir: () => string,
  signal: AbortSignal,
): GuardController {
  const [state, setState] = createStore<GuardState>({
    apps: null,
    root: '',
    loading: false,
    error: null,
    busy: '',
    message: '',
    actionError: null,
    showForm: false,
    form: { name: '', dir: '', script: tab.edge, args: '', version: '' },
    logFor: '',
    log: null,
    logLoading: false,
    logError: null,
  })
  // 重置 / 新一轮读取后，晚到的旧列表或日志结果不再写回。
  let listSeq = 0
  let logSeq = 0

  async function load(force = false): Promise<void> {
    if (state.loading) return
    if (!force && state.apps !== null) return
    const token = ++listSeq
    setState((s) => {
      s.loading = true
      s.error = null
    })
    try {
      const data = await invokeRuntime<GuardListResult>(tab, 'guard.list', {})
      if (!alive() || token !== listSeq) return
      setState((s) => {
        s.loading = false
        s.apps = Array.isArray(data.apps) ? data.apps : []
        s.root = data.root || s.root
        if (!s.form.script) s.form.script = tab.edge
        if (!s.form.dir) s.form.dir = defaultDir()
      })
    } catch (err) {
      if (!alive() || token !== listSeq) return
      setState((s) => {
        s.loading = false
        s.error = toApiError(err)
      })
    }
  }

  function setForm(field: keyof GuardForm, value: string): void {
    setState((s) => {
      s.form[field] = value
    })
  }

  function toggleForm(): void {
    setState((s) => {
      s.showForm = !s.showForm
      s.actionError = null
    })
  }

  async function add(): Promise<void> {
    if (state.busy) return
    const name = state.form.name.trim()
    const dir = state.form.dir.trim()
    const script = state.form.script.trim()
    if (!name || !dir || !script) {
      setState((s) => {
        s.actionError = new ApiError({
          code: 'E_INVALID',
          message: tt(
            'guard.err.required',
            '请把应用名、目录、入口脚本都填上：目录可在「项目扫描」里复制，脚本通常是 app.js / app.py / index.php',
          ),
        })
        s.message = ''
      })
      return
    }
    const args = state.form.args.split(/\s+/).filter((item) => item.length > 0)
    setState((s) => {
      s.busy = 'add'
      s.actionError = null
      s.message = ''
    })
    try {
      await invokeRuntime(tab, 'guard.add', {
        name,
        dir,
        script,
        args,
        version: state.form.version,
      })
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.form.name = ''
        s.form.args = ''
        s.showForm = false
        s.message = tt('guard.added', '已添加；点行内「启动」即拉起进程（日志写到插件状态目录）。')
      })
      await load(true)
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.actionError = toApiError(err)
      })
    }
  }

  async function action(
    kind: 'start' | 'stop' | 'restart' | 'remove',
    name: string,
  ): Promise<void> {
    if (state.busy) return
    const params: Record<string, unknown> =
      kind === 'restart' || kind === 'remove' ? { name: name || '' } : name ? { names: [name] } : {}
    setState((s) => {
      s.busy = `${kind}:${name || '*'}`
      s.actionError = null
      s.message = ''
    })
    try {
      const data = await invokeRuntime<GuardMutationResult>(
        tab,
        `guard.${kind}`,
        params,
        GUARD_TIMEOUT_MS,
        signal,
      )
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        if (Array.isArray(data.apps)) s.apps = data.apps
        const failed = data.failed || 0
        const first = (data.apps || []).find((app) => !!app.error)
        if (failed && first?.error) {
          s.actionError = new ApiError({ code: 'E_PARTIAL', message: first.error })
        }
        if (kind === 'start') {
          s.message = data.started
            ? `${tt('guard.msg.started', '已启动 ')}${data.started}${tt('guard.msg.startedSuffix', ' 个应用')}`
            : data.already_running
              ? tt('guard.msg.already', '已在运行，无需重复启动')
              : ''
        } else if (kind === 'stop') {
          s.message = data.stopped
            ? `${tt('guard.msg.stopped', '已停止 ')}${data.stopped}${tt('guard.msg.stoppedSuffix', ' 个应用')}`
            : ''
        } else if (kind === 'restart') {
          s.message = tt('guard.msg.restarted', '已重启；新日志从这次启动开始追加')
        } else {
          s.message = tt('guard.msg.removed', '已删除该应用（进程需先停止才能删）')
        }
      })
      if (kind === 'remove') await load(true)
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.actionError = toApiError(err)
      })
    }
  }

  async function toggleLogs(name: string): Promise<void> {
    if (state.logFor === name && state.log) {
      setState((s) => {
        s.logFor = ''
        s.log = null
        s.logLoading = false
      })
      return
    }
    const token = ++logSeq
    setState((s) => {
      s.logFor = name
      s.logLoading = true
      s.logError = null
      s.log = null
    })
    try {
      const data = await invokeRuntime<GuardLogsResult>(
        tab,
        'guard.logs',
        { name, lines: 200 },
        GUARD_LOG_TIMEOUT_MS,
        signal,
      )
      if (!alive() || token !== logSeq) return
      setState((s) => {
        // 期间可能已切到另一个应用的日志：只认当前目标，避免串行。
        if (s.logFor !== name) return
        s.logLoading = false
        s.log = data
      })
    } catch (err) {
      if (!alive() || token !== logSeq) return
      setState((s) => {
        if (s.logFor !== name) return
        s.logLoading = false
        s.logError = toApiError(err)
      })
    }
  }

  function reset(): void {
    listSeq++
    logSeq++
    setState((s) => {
      s.apps = null
      s.error = null
      s.loading = false
      s.busy = ''
      s.message = ''
      s.actionError = null
      s.logFor = ''
      s.log = null
      s.logError = null
      s.logLoading = false
    })
  }

  return { state, load, setForm, toggleForm, add, action, toggleLogs, reset }
}
