// 版本探测 / 单版本详情 / 默认版本钉住（versions、info、use 三个只读或管理方法）。
// 契约：kore-plugin-runtime-<lang>/internal/*op/{versions.go,info.go,pin.go}。
import { createStore } from 'solid-js'
import type { Store } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { tt } from './copy'
import { invokeRuntime } from './data'
// RuntimeTab 是 data.ts 的运行时展示配置类型，不属于 types.ts 的插件契约。
import type { RuntimeTab } from './data'
import type { RuntimeInfo, RuntimeVersion, UseResult, VersionsResult } from './types'

export interface VersionsState {
  /** null = 尚未探测；[] = 探测过但没有安装。 */
  versions: RuntimeVersion[] | null
  defaultVersion: string
  pinnedVersion: string
  hint: string
  loading: boolean
  error: string
  /** 展开详情的版本号；空串 = 全部收起。 */
  selected: string
  /** version → info 结果缓存。 */
  info: Record<string, RuntimeInfo>
  infoErrors: Record<string, string>
  infoLoading: string
  pinBusy: string
  pinMessage: string
  pinError: ApiError | null
}

export interface VersionsController {
  state: Store<VersionsState>
  load: (force?: boolean) => Promise<void>
  toggle: (version: string) => void
  pin: (version: string) => Promise<void>
  reset: () => void
}

/** 初始状态：每个运行时各一份（不在模块顶层共享）。 */
function initialState(): VersionsState {
  return {
    versions: null,
    defaultVersion: '',
    pinnedVersion: '',
    hint: '',
    loading: false,
    error: '',
    selected: '',
    info: {},
    infoErrors: {},
    infoLoading: '',
    pinBusy: '',
    pinMessage: '',
    pinError: null,
  }
}

/** 创建某个运行时的版本控制器；alive() 为 false（视图已卸载）时丢弃异步结果。 */
export function createVersionsController(tab: RuntimeTab, alive: () => boolean): VersionsController {
  const [state, setState] = createStore<VersionsState>(initialState())
  // 每次重新探测递增：晚到的旧响应不得覆盖新结果。
  let seq = 0

  async function load(force = false): Promise<void> {
    if (state.loading) return
    if (!force && state.versions !== null) return
    const token = ++seq
    setState((s) => {
      s.loading = true
      s.error = ''
    })
    try {
      const data = await invokeRuntime<VersionsResult>(tab, 'versions', {})
      if (!alive() || token !== seq) return
      setState((s) => {
        s.loading = false
        s.versions = Array.isArray(data.versions) ? data.versions : []
        s.defaultVersion = data.default_version || ''
        s.pinnedVersion = data.pinned_version || ''
        s.hint = data.hint || ''
      })
    } catch (err) {
      if (!alive() || token !== seq) return
      setState((s) => {
        s.loading = false
        s.error = toApiError(err).message
      })
    }
  }

  async function loadInfo(version: string): Promise<void> {
    if (state.info[version] || state.infoLoading === version) return
    setState((s) => {
      s.infoLoading = version
    })
    try {
      const data = await invokeRuntime<RuntimeInfo>(tab, 'info', { version })
      if (!alive()) return
      setState((s) => {
        if (s.infoLoading === version) s.infoLoading = ''
        delete s.infoErrors[version]
        s.info[version] = data
      })
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        if (s.infoLoading === version) s.infoLoading = ''
        s.infoErrors[version] = toApiError(err).message
      })
    }
  }

  function toggle(version: string): void {
    if (state.selected === version) {
      setState((s) => {
        s.selected = ''
      })
      return
    }
    setState((s) => {
      s.selected = version
    })
    void loadInfo(version)
  }

  async function pin(version: string): Promise<void> {
    const target = state.pinnedVersion === version ? '' : version
    setState((s) => {
      s.pinBusy = version
      s.pinError = null
      s.pinMessage = ''
    })
    try {
      const data = await invokeRuntime<UseResult>(tab, 'use', { version: target })
      if (!alive()) return
      setState((s) => {
        s.pinBusy = ''
        s.pinMessage = data.cleared
          ? tt('pin.cleared', '已恢复跟随系统默认版本（点「重新探测」刷新）')
          : `${tt('pin.done', '已把 ')}${data.version || version}${tt('pin.doneSuffix', ' 设为默认版本：站点与「进程守护」启动时优先使用它')}`
      })
      await load(true)
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.pinBusy = ''
        s.pinError = toApiError(err)
      })
    }
  }

  function reset(): void {
    seq++
    setState((s) => {
      s.versions = null
      s.error = ''
      s.selected = ''
      s.pinMessage = ''
      s.pinError = null
      s.loading = false
    })
  }

  return { state, load, toggle, pin, reset }
}
