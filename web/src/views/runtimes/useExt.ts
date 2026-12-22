// 扩展管理（ext.list / ext.install / ext.remove）：三运行时共用一套面板。
// 契约：kore-plugin-runtime-<lang>/internal/*op/ext.go
//   install/remove 入参 { packages: string[] }，list 入参 {}；
//   隔离前缀由后端固定为 <state>/global（前端只展示，不传路径）。
import { createStore } from 'solid-js'
import type { Store } from 'solid-js'
import { ApiError, toApiError } from '../../api/client'
import { tt } from './copy'
import { extCopy, firstBadPackage, invokeRuntime, LONG_TIMEOUT_MS, parsePackages } from './data'
// RuntimeTab 是 data.ts 的运行时展示配置类型，不属于 types.ts 的插件契约。
import type { ExtCopy, RuntimeTab } from './data'
import type { ExtInstallResult, ExtListResult, ExtPackage, ExtRemoveResult } from './types'

export interface ExtState {
  /** 后端固定的隔离安装前缀。 */
  prefix: string
  /** null = 尚未读取。 */
  packages: ExtPackage[] | null
  listLoading: boolean
  listError: ApiError | null
  input: string
  /** '' | 'install' | `remove:<包名>` */
  busy: string
  message: string
  error: ApiError | null
}

export interface ExtController {
  state: Store<ExtState>
  /** 扩展面板文案：函数形式，切语言后重新取词。 */
  copy: () => ExtCopy
  load: (force?: boolean) => Promise<void>
  setInput: (value: string) => void
  install: () => Promise<void>
  remove: (name: string) => Promise<void>
  reset: () => void
}

/** 创建某个运行时的扩展管理控制器。 */
export function createExtController(
  tab: RuntimeTab,
  alive: () => boolean,
  signal: AbortSignal,
): ExtController {
  const copy = () => extCopy(tab.id)
  const [state, setState] = createStore<ExtState>({
    prefix: '',
    packages: null,
    listLoading: false,
    listError: null,
    input: '',
    busy: '',
    message: '',
    error: null,
  })
  // 重置 / 新一轮读取后，晚到的旧列表结果不再写回。
  let seq = 0

  async function load(force = false): Promise<void> {
    if (state.listLoading) return
    if (!force && state.packages !== null) return
    const token = ++seq
    setState((s) => {
      s.listLoading = true
      s.listError = null
    })
    try {
      const data = await invokeRuntime<ExtListResult>(tab, 'ext.list', {}, LONG_TIMEOUT_MS, signal)
      if (!alive() || token !== seq) return
      setState((s) => {
        s.listLoading = false
        s.packages = Array.isArray(data.packages) ? data.packages : []
        s.prefix = data.prefix || ''
      })
    } catch (err) {
      if (!alive() || token !== seq) return
      setState((s) => {
        s.listLoading = false
        s.listError = toApiError(err)
      })
    }
  }

  function setInput(value: string): void {
    setState((s) => {
      s.input = value
    })
  }

  /** 解析并校验输入；非法时写入错误并返回 null。 */
  function readPackages(raw: string): string[] | null {
    const text = copy()
    const packages = parsePackages(raw)
    if (!packages.length) {
      setState((s) => {
        s.error = new ApiError({ code: 'E_INVALID', message: text.emptyPkg })
        s.message = ''
      })
      return null
    }
    const bad = firstBadPackage(packages)
    if (bad) {
      setState((s) => {
        s.error = new ApiError({ code: 'E_INVALID', message: text.badPkg.replace('{p}', bad) })
        s.message = ''
      })
      return null
    }
    return packages
  }

  async function install(): Promise<void> {
    if (state.busy) return
    const packages = readPackages(state.input)
    if (!packages) return
    setState((s) => {
      s.busy = 'install'
      s.error = null
      s.message = ''
    })
    try {
      const data = await invokeRuntime<ExtInstallResult>(
        tab,
        'ext.install',
        { packages },
        LONG_TIMEOUT_MS,
        signal,
      )
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.input = ''
        s.message = `${tt('ext.done.install', '已安装隔离扩展：')}${(data.packages || packages).join('、')}${copy().suffix}`
      })
      await load(true)
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.error = toApiError(err)
      })
    }
  }

  async function remove(name: string): Promise<void> {
    if (state.busy) return
    setState((s) => {
      s.busy = `remove:${name}`
      s.error = null
      s.message = ''
    })
    try {
      await invokeRuntime<ExtRemoveResult>(
        tab,
        'ext.remove',
        { packages: [name] },
        LONG_TIMEOUT_MS,
        signal,
      )
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.message = `${tt('ext.done.remove', '已移除隔离扩展：')}${name}${copy().suffix}`
      })
      await load(true)
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.error = toApiError(err)
      })
    }
  }

  function reset(): void {
    seq++
    setState((s) => {
      s.packages = null
      s.listError = null
      s.listLoading = false
      s.message = ''
      s.error = null
    })
  }

  return { state, copy, load, setInput, install, remove, reset }
}
