// 应用列表分区：app-deploy.list / stop / start / remove。
// 状态、资源占用、端口与访问地址全部来自后端真实字段，不在前端拼造。
import { createMemo, createSignal } from 'solid-js'
import { createStore } from 'solid-js'
import { errorCode, errorMessage, humanError, invokeApp, tt } from './api'
import type { DegradeKind } from './api'
import type { DeployShared } from './useAppDeploy'
import type {
  ControlResult,
  DeploymentListResult,
  DeploymentView,
  RemoveResult,
  SectionNotice,
} from './types'

export interface AppsState {
  loading: boolean
  loaded: boolean
  deployments: DeploymentView[]
  usageError: string
  error: string
  errorCode: string
  errorKind: DegradeKind
  denied: string
  rowBusy: Record<string, boolean>
  notice: SectionNotice | null
}

export interface AppsSection {
  state: AppsState
  counts: () => { total: number; running: number; stopped: number; missing: number }
  deploymentNames: () => string[]
  removeTarget: () => string
  removeTyped: () => string
  setRemoveTyped: (value: string) => void
  removeBusy: () => boolean
  removeMsg: () => string
  reload: () => Promise<void>
  control: (name: string, action: 'start' | 'stop') => Promise<void>
  askRemove: (name: string) => void
  closeRemove: () => void
  confirmRemove: (name: string) => Promise<void>
  dismissNotice: () => void
  dispose: () => void
}

/** 应用列表分区（一台实例内共享一份状态）。 */
export function createAppsSection(
  shared: DeployShared,
  opts: { onControlled?: (name: string) => void },
): AppsSection {
  const [state, setState] = createStore<AppsState>({
    loading: false,
    loaded: false,
    deployments: [],
    usageError: '',
    error: '',
    errorCode: '',
    errorKind: 'other',
    denied: '',
    rowBusy: {},
    notice: null,
  })
  const [removeTarget, setRemoveTarget] = createSignal('')
  const [removeTyped, setRemoveTyped] = createSignal('')
  const [removeBusy, setRemoveBusy] = createSignal(false)
  const [removeMsg, setRemoveMsg] = createSignal('')
  let disposed = false
  const alive = () => !disposed

  const counts = createMemo(() => {
    const list = state.deployments
    let running = 0
    let stopped = 0
    let missing = 0
    for (const item of list) {
      if (item.status === 'running') running++
      else if (item.status === 'missing') missing++
      else stopped++
    }
    return { total: list.length, running, stopped, missing }
  })

  function deploymentNames(): string[] {
    return state.deployments.map((item) => item.name || item.id)
  }

  async function reload(): Promise<void> {
    if (!alive() || shared.availability() !== 'ready') return
    setState((s) => {
      s.loading = true
    })
    try {
      const data = await invokeApp<DeploymentListResult>('list')
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.deployments = Array.isArray(data.deployments) ? data.deployments : []
        s.usageError = data.usage_error ?? ''
        s.error = ''
        s.errorCode = ''
        s.errorKind = 'other'
        s.denied = ''
      })
    } catch (err) {
      if (!alive()) return
      const kind = shared.degradeOf(err)
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.error = errorMessage(err)
        s.errorCode = errorCode(err)
        s.errorKind = kind
        if (kind === 'denied') {
          s.denied = tt(
            'denied.banner',
            '当前账号没有应用部署的权限（只读展示）：写操作已隐藏，需要管理员在插件设置里授权。',
          )
        }
      })
    }
  }

  async function control(name: string, action: 'start' | 'stop'): Promise<void> {
    if (!name || state.rowBusy[name]) return
    setState((s) => {
      s.rowBusy[name] = true
    })
    try {
      await invokeApp<ControlResult>(action, { name }, true)
      if (!alive()) return
      setState((s) => {
        s.rowBusy[name] = false
        s.notice = {
          tone: 'ok',
          text: (action === 'stop' ? tt('notice.stopped', '已停止「{name}」', { name }) : tt('notice.started', '已启动「{name}」', { name })),
        }
      })
      await reload()
      opts.onControlled?.(name)
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.rowBusy[name] = false
        s.notice = { tone: 'fail', text: humanError(action === 'stop' ? '停止' : '启动', err, shared.version()) }
      })
    }
  }

  function askRemove(name: string): void {
    setRemoveMsg('')
    setRemoveTyped('')
    setRemoveTarget(name)
  }

  function closeRemove(): void {
    if (removeBusy()) return
    setRemoveTarget('')
    setRemoveTyped('')
    setRemoveMsg('')
  }

  async function confirmRemove(name: string): Promise<void> {
    if (removeBusy() || !name) return
    setRemoveBusy(true)
    setRemoveMsg('')
    shared.startProgress(`移除「${name}」`)
    try {
      const data = await invokeApp<RemoveResult>('remove', { name, confirm: true }, true)
      if (!alive()) return
      setRemoveBusy(false)
      setRemoveTarget('')
      setRemoveTyped('')
      const warn = data.warnings && data.warnings.length ? `（注意：${data.warnings.join('；')}）` : ''
      shared.finishProgress(`移除「${name}」`, `相关容器与数据卷已清理${warn}`)
      setState((s) => {
        s.notice = { tone: 'ok', text: `已移除「${name}」${warn}` }
      })
      await reload()
    } catch (err) {
      if (!alive()) return
      setRemoveBusy(false)
      setRemoveMsg(humanError('移除', err, shared.version()))
      shared.failProgress('移除', err)
    }
  }

  function dismissNotice(): void {
    setState((s) => {
      s.notice = null
    })
  }

  function dispose(): void {
    disposed = true
  }

  return {
    state,
    counts,
    deploymentNames,
    removeTarget,
    removeTyped,
    setRemoveTyped,
    removeBusy,
    removeMsg,
    reload,
    control,
    askRemove,
    closeRemove,
    confirmRemove,
    dismissNotice,
    dispose,
  }
}
