// 运行环境视图的控制器：三个运行时各持一份状态（切 tab 不丢），并共享插件可用性探测。
import { createEffect, createSignal, createStore } from 'solid-js'
import { fetchRuntimePlugins, RUNTIMES, runtimeTab } from './data'
// RuntimeTab 是 data.ts 的运行时展示配置类型，不属于 types.ts 的插件契约。
import type { RuntimeTab } from './data'
import { createDoctorController } from './useDoctor'
import type { DoctorController } from './useDoctor'
import { createExtController } from './useExt'
import type { ExtController } from './useExt'
import { createGuardController } from './useGuard'
import type { GuardController } from './useGuard'
import { createProjectsController } from './useProjects'
import type { ProjectsController } from './useProjects'
import { createVenvController } from './useVenv'
import type { VenvController } from './useVenv'
import { createVersionsController } from './useVersions'
import type { VersionsController } from './useVersions'
import type { PluginAvailability, RuntimeId } from './types'

/** 单个运行时的全部面板控制器。 */
export interface RuntimeController {
  tab: RuntimeTab
  versions: VersionsController
  doctor: DoctorController
  projects: ProjectsController
  guard: GuardController
  venv: VenvController
  ext: ExtController
  /** 首次进入该 tab 时按需加载各面板（幂等）。 */
  loadInitial: () => void
  /** 清空各面板数据（随后由 loadInitial 重新拉取）。 */
  reload: () => void
  dispose: () => void
}

function createRuntime(id: RuntimeId): RuntimeController {
  const tab = runtimeTab(id)
  let disposed = false
  // 卸载时中断所有长任务请求；短探测由 alive() 丢弃晚到结果。
  const abort = new AbortController()
  const alive = () => !disposed

  const projects = createProjectsController(tab, alive)
  const versions = createVersionsController(tab, alive)
  const doctor = createDoctorController(tab, alive)
  // 守护表单的目录默认值取项目扫描的根目录（旧版行为）。
  const guard = createGuardController(tab, alive, () => projects.state.root, abort.signal)
  const venv = createVenvController(tab, alive, abort.signal)
  const ext = createExtController(tab, alive, abort.signal)

  function loadInitial(): void {
    void versions.load()
    void doctor.load()
    void guard.load()
    if (tab.id === 'python') void venv.load()
    void ext.load()
  }

  function reload(): void {
    versions.reset()
    doctor.reset()
    projects.reset()
    guard.reset()
    venv.reset()
    ext.reset()
  }

  function dispose(): void {
    disposed = true
    abort.abort()
  }

  return { tab, versions, doctor, projects, guard, venv, ext, loadInitial, reload, dispose }
}

/** 视图级控制器：当前 tab、插件可用性、三个运行时状态。 */
export interface RuntimesController {
  active: () => RuntimeId
  select: (id: RuntimeId) => void
  runtime: (id: RuntimeId) => RuntimeController
  availability: (id: RuntimeId) => PluginAvailability
  loadPlugins: () => Promise<void>
  refresh: () => void
  dispose: () => void
}

/** 创建视图控制器；卸载时 dispose 让所有在途响应失效。 */
export function createRuntimesController(): RuntimesController {
  const [active, setActive] = createSignal<RuntimeId>('node')
  const [availability, setAvailability] = createStore<Record<RuntimeId, PluginAvailability>>({
    node: 'unknown',
    php: 'unknown',
    python: 'unknown',
  })
  const runtimes: Record<RuntimeId, RuntimeController> = {
    node: createRuntime('node'),
    php: createRuntime('php'),
    python: createRuntime('python'),
  }
  let disposed = false
  let pluginsRequested = false
  // 每次「重新探测」递增：面板 reset() 与重新加载分两拍，确保读到清空后的状态。
  const [reloadSeq, setReloadSeq] = createSignal(0)

  // Solid 2.0 的信号 / 存储写入暂存到下一次 flush 才提交：setActive、
  // setAvailability 与各面板 reset() 之后同一轮读到的都是旧提交值（切 tab
  // 首访不发 invoke、Node 点「重新探测」只清空不重发的根因）。把当前 tab、
  // 该 tab 可用性与重探序号作为计算依赖，effect 阶段在写入落定后发起真实 invoke。
  createEffect(
    () => {
      const id = active()
      return `${id}:${availability[id]}:${reloadSeq()}`
    },
    (key) => {
      if (disposed) return
      const [id, state] = key.split(':')
      const tab = RUNTIMES.find((item) => item.id === id)
      if (tab && state === 'ready') runtimes[tab.id].loadInitial()
    },
  )

  async function loadPlugins(): Promise<void> {
    if (pluginsRequested) return
    pluginsRequested = true
    try {
      const plugins = await fetchRuntimePlugins()
      if (disposed) return
      const byId = new Map(plugins.map((plugin) => [plugin.id, plugin]))
      setAvailability((s) => {
        for (const tab of RUNTIMES) {
          const plugin = byId.get(tab.domain)
          s[tab.id] = !plugin ? 'missing' : plugin.enabled ? 'ready' : 'disabled'
        }
      })
    } catch {
      // 插件列表读不到不阻断本页：invoke 失败时错误态会给出可操作提示。
    }
  }

  function select(id: RuntimeId): void {
    if (active() === id) return
    setActive(id)
  }

  function refresh(): void {
    if (disposed) return
    runtimes[active()].reload()
    setReloadSeq((n) => n + 1)
  }

  function dispose(): void {
    disposed = true
    for (const runtime of Object.values(runtimes)) runtime.dispose()
  }

  return {
    active,
    select,
    runtime: (id) => runtimes[id],
    availability: (id) => availability[id],
    loadPlugins,
    refresh,
    dispose,
  }
}
