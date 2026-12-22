// Python 虚拟环境与依赖（venv.list / venv.create / pip.install / pip.list）。
// 契约：kore-plugin-runtime-python/internal/pyop/venv.go
//   venv.create 入参 { path, python_version, packages }
//   pip.install 入参 { venv_path, packages }；pip.list 入参 { venv_path }
// 写域限制在插件允许目录内，后端有路径白名单、软链逃逸防护与 120s 超时。
import { createStore } from 'solid-js'
import type { Store } from 'solid-js'
import { ApiError, toApiError } from '../../api/client'
import { tt } from './copy'
import { firstBadPackage, invokeRuntime, LONG_TIMEOUT_MS, parsePackages } from './data'
// RuntimeTab 是 data.ts 的运行时展示配置类型，不属于 types.ts 的插件契约。
import type { RuntimeTab } from './data'
import type {
  PipInstallResult,
  PipListResult,
  VenvCreateResult,
  VenvInfo,
  VenvListResult,
} from './types'

/** Python 版本格式：3.11 或 3.11.2。 */
const PY_VERSION_RE = /^\d+\.\d+(\.\d+)?$/

export interface VenvState {
  root: string
  /** null = 尚未读取。 */
  venvs: VenvInfo[] | null
  listLoading: boolean
  listError: ApiError | null
  path: string
  version: string
  packages: string
  busy: boolean
  message: string
  error: ApiError | null
  /** 哪一行展开了装包 / 查看包工具。 */
  pkgFor: string
  pkgMode: '' | 'install' | 'list'
  pkgInput: string
  pkgBusy: boolean
  pkgResult: string
  pkgError: ApiError | null
}

export interface VenvController {
  state: Store<VenvState>
  load: (force?: boolean) => Promise<void>
  setPath: (value: string) => void
  setVersion: (value: string) => void
  setPackages: (value: string) => void
  create: () => Promise<void>
  openInstall: (venvPath: string) => void
  setPkgInput: (value: string) => void
  install: (venvPath: string) => Promise<void>
  listPackages: (venvPath: string) => Promise<void>
  closeTools: () => void
  reset: () => void
}

function invalid(message: string): ApiError {
  return new ApiError({ code: 'E_INVALID', message })
}

/** 创建 Python 虚拟环境控制器（仅 runtime-python tab 使用）。 */
export function createVenvController(
  tab: RuntimeTab,
  alive: () => boolean,
  signal: AbortSignal,
): VenvController {
  const [state, setState] = createStore<VenvState>({
    root: '',
    venvs: null,
    listLoading: false,
    listError: null,
    path: '',
    version: '',
    packages: '',
    busy: false,
    message: '',
    error: null,
    pkgFor: '',
    pkgMode: '',
    pkgInput: '',
    pkgBusy: false,
    pkgResult: '',
    pkgError: null,
  })
  // 重置 / 新一轮读取后，晚到的旧列表结果不再写回。
  let seq = 0

  async function load(force = false): Promise<void> {
    if (state.listLoading) return
    if (!force && state.venvs !== null) return
    const token = ++seq
    setState((s) => {
      s.listLoading = true
      s.listError = null
    })
    try {
      const data = await invokeRuntime<VenvListResult>(tab, 'venv.list', {}, LONG_TIMEOUT_MS, signal)
      if (!alive() || token !== seq) return
      setState((s) => {
        s.listLoading = false
        s.venvs = Array.isArray(data.venvs) ? data.venvs : []
        s.root = data.root || ''
        // 自动填默认路径：用户不必知道插件状态目录在哪（只在绝对路径且用户没填时）。
        const suggested = s.root.startsWith('/') ? `${s.root.replace(/\/+$/, '')}/venvs/venv` : ''
        if (suggested && !s.path) s.path = suggested
      })
    } catch (err) {
      if (!alive() || token !== seq) return
      setState((s) => {
        s.listLoading = false
        s.listError = toApiError(err)
      })
    }
  }

  function setPath(value: string): void {
    setState((s) => {
      s.path = value
    })
  }
  function setVersion(value: string): void {
    setState((s) => {
      s.version = value
    })
  }
  function setPackages(value: string): void {
    setState((s) => {
      s.packages = value
    })
  }

  async function create(): Promise<void> {
    if (state.busy) return
    const path = state.path.trim()
    const version = state.version.trim()
    const packages = parsePackages(state.packages)
    if (version && !PY_VERSION_RE.test(version)) {
      setState((s) => {
        s.error = invalid(tt('venv.hint.version', 'Python 版本要写成 3.11 或 3.11.2 这样的格式'))
        s.message = ''
      })
      return
    }
    if (path && (path !== state.path || path.includes('..') || path.includes('\\') || !path.startsWith('/'))) {
      setState((s) => {
        s.error = invalid(
          tt('venv.hint.path', '路径必须是插件允许目录内的绝对路径，不能含 .. 或反斜杠；留空则用默认路径'),
        )
        s.message = ''
      })
      return
    }
    const bad = firstBadPackage(packages)
    if (bad) {
      setState((s) => {
        s.error = invalid(
          tt(
            'venv.hint.pkgBad',
            '包名「{p}」不合法：只允许字母数字和 . _ -，可带 ==版本；不要写空格、分号或 -r 选项',
            { p: bad },
          ),
        )
        s.message = ''
      })
      return
    }
    setState((s) => {
      s.busy = true
      s.error = null
      s.message = ''
    })
    try {
      const data = await invokeRuntime<VenvCreateResult>(
        tab,
        'venv.create',
        { path, python_version: version, packages },
        LONG_TIMEOUT_MS,
        signal,
      )
      if (!alive()) return
      const pkgCount = data.packages ? data.packages.length : 0
      const pkgNote = pkgCount
        ? tt('venv.done.withPkgs', '，已装 {n} 个初始包', { n: pkgCount })
        : ''
      setState((s) => {
        s.busy = false
        s.message = `${tt('venv.done.create', '虚拟环境已就绪：')}${data.path || path}${data.created ? tt('venv.done.created', '（新建）') : tt('venv.done.exists', '（已存在，未覆盖）')}${pkgNote}`
        s.path = ''
        s.version = ''
        s.packages = ''
      })
      await load(true)
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.busy = false
        s.error = toApiError(err)
      })
    }
  }

  function openInstall(venvPath: string): void {
    setState((s) => {
      if (s.pkgFor === venvPath && s.pkgMode === 'install') {
        s.pkgMode = ''
        s.pkgFor = ''
        return
      }
      s.pkgFor = venvPath
      s.pkgMode = 'install'
      s.pkgInput = ''
      s.pkgError = null
      s.pkgResult = ''
    })
  }

  function setPkgInput(value: string): void {
    setState((s) => {
      s.pkgInput = value
    })
  }

  async function install(venvPath: string): Promise<void> {
    if (state.pkgBusy) return
    const packages = parsePackages(state.pkgInput)
    if (!packages.length) {
      setState((s) => {
        s.pkgError = invalid(tt('venv.hint.pkgEmpty', '请先填写要安装的包名，例如 requests 或 flask==3.0.0'))
        s.pkgResult = ''
      })
      return
    }
    const bad = firstBadPackage(packages)
    if (bad) {
      setState((s) => {
        s.pkgError = invalid(
          tt(
            'venv.hint.pkgBad',
            '包名「{p}」不合法：只允许字母数字和 . _ -，可带 ==版本；不要写空格、分号或 -r 选项',
            { p: bad },
          ),
        )
        s.pkgResult = ''
      })
      return
    }
    setState((s) => {
      s.pkgBusy = true
      s.pkgError = null
      s.pkgResult = ''
    })
    try {
      const data = await invokeRuntime<PipInstallResult>(
        tab,
        'pip.install',
        { venv_path: venvPath, packages },
        LONG_TIMEOUT_MS,
        signal,
      )
      if (!alive()) return
      const duration = data.duration_ms != null ? `${Math.round(data.duration_ms / 1000)}s` : '—'
      setState((s) => {
        s.pkgBusy = false
        s.pkgMode = ''
        s.pkgInput = ''
        s.pkgResult = `${tt('venv.done.install', '已安装：')}${(data.packages || packages).join('、')}${tt('venv.done.duration', '（耗时 ')}${duration}）${data.truncated ? tt('venv.done.truncated', '；输出较长已截断') : ''}`
      })
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.pkgBusy = false
        s.pkgError = toApiError(err)
      })
    }
  }

  async function listPackages(venvPath: string): Promise<void> {
    if (state.pkgBusy) return
    setState((s) => {
      s.pkgFor = venvPath
      s.pkgMode = 'list'
      s.pkgBusy = true
      s.pkgError = null
      s.pkgResult = ''
    })
    try {
      const data = await invokeRuntime<PipListResult>(
        tab,
        'pip.list',
        { venv_path: venvPath },
        LONG_TIMEOUT_MS,
        signal,
      )
      if (!alive()) return
      const packages = data.packages || []
      setState((s) => {
        s.pkgBusy = false
        s.pkgResult = packages.length
          ? packages.map((pkg) => `${pkg.name}==${pkg.version || '?'}`).join('、')
          : tt('venv.pkg.empty', '这个环境还没有安装包')
      })
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.pkgBusy = false
        s.pkgError = toApiError(err)
      })
    }
  }

  function closeTools(): void {
    setState((s) => {
      s.pkgMode = ''
      s.pkgFor = ''
      s.pkgError = null
      s.pkgResult = ''
    })
  }

  function reset(): void {
    seq++
    setState((s) => {
      s.venvs = null
      s.listError = null
      s.listLoading = false
      s.message = ''
      s.error = null
      s.pkgFor = ''
      s.pkgMode = ''
      s.pkgResult = ''
      s.pkgError = null
      s.pkgBusy = false
    })
  }

  return {
    state,
    load,
    setPath,
    setVersion,
    setPackages,
    create,
    openInstall,
    setPkgInput,
    install,
    listPackages,
    closeTools,
    reset,
  }
}
