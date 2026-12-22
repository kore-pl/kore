// 镜像页：container.images / pull / rmi / update（pull、rmi、update 都需手输名称二次确认）。
import { createSignal } from 'solid-js'
import { createStore } from 'solid-js'
import {
  ACTION_TIMEOUT_MS,
  invokeContainer,
  summarizeImageError,
  tt,
} from './api'
import type { ContainerEntry, ImageEntry, ImagesResult, PullResult } from './types'
import type { ListNotice } from './useContainerList'

export type ImageRule = 'pull' | 'rmi' | 'update'

export interface ImageConfirmTarget {
  rule: ImageRule
  ref: string
  id: string
  name: string
}

export interface ImagesState {
  loading: boolean
  loaded: boolean
  images: ImageEntry[]
  error: string
  errorHint: string
  errorCode: string
  pullRef: string
  pullBusy: boolean
  pullResult: string
  pullOk: boolean
}

export interface ImagesSection {
  state: ImagesState
  load: () => Promise<void>
  setPullRef: (value: string) => void
  askPull: (ref: string) => void
  askRmi: (ref: string) => void
  askUpdate: (c: ContainerEntry) => void
  target: () => ImageConfirmTarget | null
  typed: () => string
  setTyped: (value: string) => void
  force: () => boolean
  setForce: (value: boolean) => void
  memory: () => string
  setMemory: (value: string) => void
  cpus: () => string
  setCpus: (value: string) => void
  busy: () => boolean
  msg: () => string
  cancelConfirm: () => void
  submitConfirm: () => void
  dispose: () => void
}

/** 镜像页分区。 */
export function createImagesSection(opts: {
  notice: (notice: ListNotice) => void
  onContainersChanged: () => void
}): ImagesSection {
  const [state, setState] = createStore<ImagesState>({
    loading: false,
    loaded: false,
    images: [],
    error: '',
    errorHint: '',
    errorCode: '',
    pullRef: '',
    pullBusy: false,
    pullResult: '',
    pullOk: false,
  })
  const [target, setTarget] = createSignal<ImageConfirmTarget | null>(null)
  const [typed, setTyped] = createSignal('')
  const [force, setForce] = createSignal(false)
  const [memory, setMemory] = createSignal('')
  const [cpus, setCpus] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [msg, setMsg] = createSignal('')
  let disposed = false
  const alive = () => !disposed

  async function load(): Promise<void> {
    if (!alive()) return
    setState((s) => {
      s.loading = true
      s.error = ''
      s.errorHint = ''
      s.errorCode = ''
    })
    try {
      const data = await invokeContainer<ImagesResult>('images')
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.images = Array.isArray(data.images) ? data.images : []
      })
    } catch (err) {
      if (!alive()) return
      const summary = summarizeImageError('pull', err)
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.error = summary.message
        s.errorHint = summary.hint
        s.errorCode = summary.code
      })
    }
  }

  function setPullRef(value: string): void {
    setState((s) => {
      s.pullRef = value
    })
  }

  function openConfirm(next: ImageConfirmTarget): void {
    setTarget(next)
    setTyped('')
    setForce(false)
    setMemory('')
    setCpus('')
    setMsg('')
  }

  function askPull(ref: string): void {
    const value = ref.trim()
    if (!value) return
    openConfirm({ rule: 'pull', ref: value, id: '', name: value })
  }

  function askRmi(ref: string): void {
    if (!ref) return
    openConfirm({ rule: 'rmi', ref, id: '', name: ref })
  }

  function askUpdate(c: ContainerEntry): void {
    openConfirm({ rule: 'update', ref: c.id, id: c.id, name: c.name || c.id })
  }

  function cancelConfirm(): void {
    if (busy()) return
    setTarget(null)
    setMsg('')
  }

  function submitConfirm(): void {
    const current = target()
    if (!current || busy()) return
    if (current.rule === 'pull') {
      setTarget(null)
      void doPull(current.ref)
      return
    }
    if (current.rule === 'rmi') {
      void doRmi(current.ref, force())
      return
    }
    const memRaw = memory().trim()
    const cpuRaw = cpus().trim()
    const mem = memRaw === '' ? null : Math.round(Number(memRaw) * 1048576)
    const cpu = cpuRaw === '' ? null : Number(cpuRaw)
    if (mem === null && cpu === null) {
      setMsg(tt('image.needOne', '请至少填写内存或 CPU 中的一项。'))
      return
    }
    if ((mem !== null && !isFinite(mem)) || (cpu !== null && !isFinite(cpu))) {
      setMsg(tt('image.needNumber', '请输入有效的数字。'))
      return
    }
    void doUpdate(current.id, mem, cpu, current.name)
  }

  async function doPull(ref: string): Promise<void> {
    setState((s) => {
      s.pullBusy = true
      s.pullResult = ''
      s.pullOk = false
    })
    try {
      const data = await invokeContainer<PullResult>(
        'pull',
        { ref, confirm: true },
        ACTION_TIMEOUT_MS,
      )
      if (!alive()) return
      setState((s) => {
        s.pullBusy = false
        s.pullRef = ''
        s.pullOk = true
        s.pullResult =
          tt('image.pulled', '已拉取「{ref}」', { ref: data.ref || ref }) +
          (data.truncated ? tt('image.pullTruncated', '（输出已截断，仅显示摘要）') : '') +
          (data.message ? `：${data.message}` : '')
      })
      await load()
    } catch (err) {
      if (!alive()) return
      const summary = summarizeImageError('pull', err)
      setState((s) => {
        s.pullBusy = false
        s.pullOk = false
        s.pullResult = `${tt('image.pullFailed', '拉取失败')}：${summary.message}。${tt('image.howTo', '怎么办：')}${summary.hint}`
      })
    }
  }

  async function doRmi(ref: string, withForce: boolean): Promise<void> {
    setBusy(true)
    try {
      await invokeContainer('rmi', { ref, confirm: true, force: withForce }, ACTION_TIMEOUT_MS)
      if (!alive()) return
      opts.notice({ tone: 'ok', text: tt('image.removed', '已删除镜像「{ref}」', { ref }) })
      setTarget(null)
      await load()
    } catch (err) {
      if (!alive()) return
      const summary = summarizeImageError('rmi', err)
      setMsg(`${summary.message}。${tt('image.howTo', '怎么办：')}${summary.hint}`)
    } finally {
      if (alive()) setBusy(false)
    }
  }

  async function doUpdate(
    id: string,
    memBytes: number | null,
    cpuCount: number | null,
    name: string,
  ): Promise<void> {
    const params: Record<string, unknown> = { id, confirm: true }
    if (memBytes !== null) params.memory_bytes = memBytes
    if (cpuCount !== null) params.cpus = cpuCount
    setBusy(true)
    try {
      await invokeContainer('update', params, ACTION_TIMEOUT_MS)
      if (!alive()) return
      opts.notice({ tone: 'ok', text: tt('image.updated', '已更新「{name}」的资源限额', { name }) })
      setTarget(null)
      opts.onContainersChanged()
    } catch (err) {
      if (!alive()) return
      const summary = summarizeImageError('update', err)
      setMsg(`${summary.message}。${tt('image.howTo', '怎么办：')}${summary.hint}`)
    } finally {
      if (alive()) setBusy(false)
    }
  }

  function dispose(): void {
    disposed = true
  }

  return {
    state,
    load,
    setPullRef,
    askPull,
    askRmi,
    askUpdate,
    target,
    typed,
    setTyped,
    force,
    setForce,
    memory,
    setMemory,
    cpus,
    setCpus,
    busy,
    msg,
    cancelConfirm,
    submitConfirm,
    dispose,
  }
}
