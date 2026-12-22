// 容器列表分区：container.list / stats / start / stop / restart（stop、restart 需二次确认）。
// stats 只为可见的运行中行补一次（docker stats --no-stream 较慢，串行拉取），不轮询。
import { createSignal } from 'solid-js'
import { createStore } from 'solid-js'
import {
  ACTION_TIMEOUT_MS,
  invokeContainer,
  summarizeError,
  tt,
} from './api'
import type { ContainerEntry, ContainerListResult, StatsResult } from './types'

export const PAGE_SIZE = 20

export interface ListNotice {
  tone: 'ok' | 'fail'
  text: string
}

export interface ContainerListState {
  loading: boolean
  loaded: boolean
  items: ContainerEntry[]
  all: boolean
  shown: number
  error: string
  errorHint: string
  errorCode: string
  stats: Record<string, StatsResult | null>
  statsBusy: boolean
  rowBusy: Record<string, boolean>
}

export interface ActionTarget {
  kind: 'stop' | 'restart'
  id: string
  name: string
}

export interface ContainerListSection {
  state: ContainerListState
  notice: () => ListNotice | null
  dismissNotice: () => void
  reload: () => Promise<void>
  loadMore: () => void
  toggleAll: () => Promise<void>
  start: (c: ContainerEntry) => Promise<void>
  actionTarget: () => ActionTarget | null
  actionTyped: () => string
  setActionTyped: (value: string) => void
  actionBusy: () => boolean
  actionMsg: () => string
  askAction: (kind: 'stop' | 'restart', c: ContainerEntry) => void
  cancelAction: () => void
  confirmAction: () => Promise<void>
  dispose: () => void
}

/** 容器列表分区。 */
export function createContainerListSection(opts: {
  onActionDone?: (id: string) => void
}): ContainerListSection {
  const [state, setState] = createStore<ContainerListState>({
    loading: false,
    loaded: false,
    items: [],
    all: false,
    shown: PAGE_SIZE,
    error: '',
    errorHint: '',
    errorCode: '',
    stats: {},
    statsBusy: false,
    rowBusy: {},
  })
  const [notice, setNotice] = createSignal<ListNotice | null>(null)
  const [actionTarget, setActionTarget] = createSignal<ActionTarget | null>(null)
  const [actionTyped, setActionTyped] = createSignal('')
  const [actionBusy, setActionBusy] = createSignal(false)
  const [actionMsg, setActionMsg] = createSignal('')
  let disposed = false
  const alive = () => !disposed

  async function reload(all = state.all): Promise<void> {
    if (!alive()) return
    setState((s) => {
      s.loading = true
      s.shown = PAGE_SIZE
      s.stats = {}
      s.error = ''
      s.errorHint = ''
      s.errorCode = ''
    })
    try {
      const data = await invokeContainer<ContainerListResult>('list', { all })
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.items = Array.isArray(data.containers) ? data.containers : []
      })
      void fetchStats()
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.items = []
        s.error = summary.message
        s.errorHint = summary.hint
        s.errorCode = summary.code
      })
    }
  }

  async function fetchStats(): Promise<void> {
    if (state.statsBusy || !alive()) return
    const ids = state.items
      .slice(0, state.shown)
      .filter((item) => item.state === 'running' && state.stats[item.id] === undefined)
    if (!ids.length) return
    setState((s) => {
      s.statsBusy = true
    })
    for (const item of ids) {
      if (!alive()) return
      try {
        const data = await invokeContainer<StatsResult>('stats', { id: item.id })
        if (!alive()) return
        setState((s) => {
          s.stats[item.id] = data
        })
      } catch {
        if (!alive()) return
        setState((s) => {
          s.stats[item.id] = null
        })
      }
    }
    if (!alive()) return
    setState((s) => {
      s.statsBusy = false
    })
    // 链跑完再补一次：期间 load() 换过列表的话，新行的 stats 还没人拉。
    void fetchStats()
  }

  function loadMore(): void {
    setState((s) => {
      s.shown += PAGE_SIZE
    })
    void fetchStats()
  }

  async function toggleAll(): Promise<void> {
    const next = !state.all
    setState((s) => {
      s.all = next
    })
    await reload(next)
  }

  async function start(c: ContainerEntry): Promise<void> {
    if (state.rowBusy[c.id]) return
    setState((s) => {
      s.rowBusy[c.id] = true
    })
    try {
      await invokeContainer('start', { id: c.id }, ACTION_TIMEOUT_MS)
      if (!alive()) return
      setNotice({ tone: 'ok', text: tt('notice.started', '已启动「{name}」', { name: c.name || c.id }) })
      await reload()
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setNotice({ tone: 'fail', text: `${summary.message}。${summary.hint}` })
    } finally {
      if (alive()) {
        setState((s) => {
          s.rowBusy[c.id] = false
        })
      }
    }
  }

  function askAction(kind: 'stop' | 'restart', c: ContainerEntry): void {
    setActionTyped('')
    setActionMsg('')
    setActionTarget({ kind, id: c.id, name: c.name || c.id })
  }

  function cancelAction(): void {
    if (actionBusy()) return
    setActionTarget(null)
    setActionTyped('')
    setActionMsg('')
  }

  async function confirmAction(): Promise<void> {
    const target = actionTarget()
    if (!target || actionBusy()) return
    setActionBusy(true)
    setActionMsg('')
    try {
      await invokeContainer(
        target.kind,
        { id: target.id, confirm: true },
        ACTION_TIMEOUT_MS,
      )
      if (!alive()) return
      setActionTarget(null)
      setNotice({
        tone: 'ok',
        text:
          target.kind === 'stop'
            ? tt('notice.stopped', '已停止「{name}」', { name: target.name })
            : tt('notice.restarted', '已重启「{name}」', { name: target.name }),
      })
      await reload()
      opts.onActionDone?.(target.id)
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setActionMsg(`${summary.message}。${summary.hint}`)
    } finally {
      if (alive()) setActionBusy(false)
    }
  }

  function dismissNotice(): void {
    setNotice(null)
  }

  function dispose(): void {
    disposed = true
  }

  return {
    state,
    notice,
    dismissNotice,
    reload,
    loadMore,
    toggleAll,
    start,
    actionTarget,
    actionTyped,
    setActionTyped,
    actionBusy,
    actionMsg,
    askAction,
    cancelAction,
    confirmAction,
    dispose,
  }
}
