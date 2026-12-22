// 健康检查（doctor）：只读，无参数。
// 契约：kore-plugin-runtime-<lang>/internal/*op/doctor.go → { ok, checks: [{ name, status, detail }] }。
import { createStore } from 'solid-js'
import type { Store } from 'solid-js'
import { toApiError } from '../../api/client'
import { invokeRuntime } from './data'
// RuntimeTab 是 data.ts 的运行时展示配置类型，不属于 types.ts 的插件契约。
import type { RuntimeTab } from './data'
import type { DoctorCheck, DoctorResult } from './types'

export interface DoctorState {
  /** null = 尚未体检；[] = 体检过但没有检查项。 */
  checks: DoctorCheck[] | null
  loading: boolean
  error: string
}

export interface DoctorController {
  state: Store<DoctorState>
  load: (force?: boolean) => Promise<void>
  reset: () => void
}

/** 创建某个运行时的健康检查控制器。 */
export function createDoctorController(tab: RuntimeTab, alive: () => boolean): DoctorController {
  const [state, setState] = createStore<DoctorState>({ checks: null, loading: false, error: '' })
  let seq = 0

  async function load(force = false): Promise<void> {
    if (state.loading) return
    if (!force && state.checks !== null) return
    const token = ++seq
    setState((s) => {
      s.loading = true
      s.error = ''
    })
    try {
      const data = await invokeRuntime<DoctorResult>(tab, 'doctor', {})
      if (!alive() || token !== seq) return
      setState((s) => {
        s.loading = false
        s.checks = Array.isArray(data.checks) ? data.checks : []
      })
    } catch (err) {
      if (!alive() || token !== seq) return
      setState((s) => {
        s.loading = false
        s.error = toApiError(err).message
      })
    }
  }

  function reset(): void {
    seq++
    setState((s) => {
      s.checks = null
      s.error = ''
      s.loading = false
    })
  }

  return { state, load, reset }
}
