// 项目扫描（projects）：root 必填且必须在插件白名单目录内（后端校验）。
// 契约：kore-plugin-runtime-<lang>/internal/*op/projects.go → { projects, count, warnings }。
import { createStore } from 'solid-js'
import type { Store } from 'solid-js'
import { toApiError } from '../../api/client'
import { tt } from './copy'
import { invokeRuntime } from './data'
// RuntimeTab 是 data.ts 的运行时展示配置类型，不属于 types.ts 的插件契约。
import type { RuntimeTab } from './data'
import type { ProjectEntry, ProjectsResult } from './types'

/** 扫描根目录按运行时记在 localStorage（旧版行为一致）。 */
const ROOT_STORAGE_PREFIX = 'kore.runtimes.root.'

export interface ProjectsState {
  root: string
  /** null = 尚未扫描。 */
  projects: ProjectEntry[] | null
  warnings: string[]
  scanning: boolean
  error: string
}

export interface ProjectsController {
  state: Store<ProjectsState>
  setRoot: (value: string) => void
  scan: () => Promise<void>
  reset: () => void
}

function readRoot(id: string): string {
  try {
    return localStorage.getItem(ROOT_STORAGE_PREFIX + id) || ''
  } catch {
    return '' // 隐私模式 / 禁用存储：只是不持久化
  }
}

/** 创建某个运行时的项目扫描控制器。 */
export function createProjectsController(tab: RuntimeTab, alive: () => boolean): ProjectsController {
  const [state, setState] = createStore<ProjectsState>({
    root: readRoot(tab.id),
    projects: null,
    warnings: [],
    scanning: false,
    error: '',
  })
  // 重置 / 新扫描后，晚到的旧扫描结果不再写回。
  let seq = 0

  function persistRoot(value: string): void {
    try {
      localStorage.setItem(ROOT_STORAGE_PREFIX + tab.id, value)
    } catch {
      // 存不进去不阻断扫描
    }
  }

  function setRoot(value: string): void {
    setState((s) => {
      s.root = value
    })
    persistRoot(value)
  }

  async function scan(): Promise<void> {
    if (state.scanning) return
    const token = ++seq
    const root = state.root.trim()
    setState((s) => {
      s.root = root
    })
    persistRoot(root)
    if (!root) {
      setState((s) => {
        s.error = tt('err.rootEmpty', '请先填写根目录（预设 /var/www、/opt、/home）')
      })
      return
    }
    setState((s) => {
      s.scanning = true
      s.error = ''
    })
    try {
      const data = await invokeRuntime<ProjectsResult>(tab, 'projects', { root })
      if (!alive() || token !== seq) return
      setState((s) => {
        s.scanning = false
        s.projects = Array.isArray(data.projects) ? data.projects : []
        s.warnings = Array.isArray(data.warnings) ? data.warnings : []
      })
    } catch (err) {
      if (!alive() || token !== seq) return
      setState((s) => {
        s.scanning = false
        s.error = toApiError(err).message
      })
    }
  }

  function reset(): void {
    seq++
    setState((s) => {
      s.projects = null
      s.warnings = []
      s.error = ''
      s.scanning = false
    })
  }

  return { state, setRoot, scan, reset }
}
