// 备份与磁盘占用分区：container.diskUsage / backups / backup / restore /
// backup.rotate / backup.rotate.undo；写动作全部走二次确认并传 confirm=true。
// 结果逐项呈现，失败保留后端原文与「怎么办」，不伪造成功。
import { createSignal, createStore } from 'solid-js'
import {
  ACTION_TIMEOUT_MS,
  invokeContainer,
  summarizeBackupError,
  summarizeError,
  tt,
} from './api'
import type {
  BackupEntry,
  BackupResult,
  DiskUsageResult,
  RestoreResult,
  RotateResult,
  UndoResult,
} from './types'

export type BackupKind = 'image' | 'volume'

/** 表单输入（存在 just for form，不直接发后端）。 */
export interface BackupForm {
  kind: BackupKind
  ref: string
  helperImage: string
  rotateKind: '' | BackupKind
  keep: number
}

/** 一次可撤销的轮转批次。 */
export interface RotationRecord {
  id: string
  kind: string
  moved: number
}

/** 待确认的写动作；typed 非空表示需手输一致文本才解锁确认按钮。 */
export type BackupConfirm =
  | { action: 'backup'; kind: BackupKind; ref: string; helperImage: string; typed: string }
  | {
      action: 'restore'
      entry: BackupEntry
      kind: BackupKind
      ref: string
      helperImage: string
      overwrite: boolean
      typed: string
    }
  | { action: 'rotate'; kind: '' | BackupKind; keep: number; typed: string }
  | { action: 'undo'; rotationId: string; typed: string }

export interface BackupState {
  loading: boolean
  loaded: boolean
  disk: DiskUsageResult | null
  diskLoading: boolean
  diskError: string
  diskHint: string
  diskCode: string
  backups: BackupEntry[]
  backupsError: string
  backupsHint: string
  backupsCode: string
  busy: string
  notice: string
  noticeOk: boolean
  resultText: string
  rotations: RotationRecord[]
}

export interface BackupSection {
  state: BackupState
  form: BackupForm
  setForm: <K extends keyof BackupForm>(key: K, value: BackupForm[K]) => void
  load: () => Promise<void>
  refreshDisk: () => Promise<void>
  refreshBackups: () => Promise<void>
  askBackup: () => void
  askRestore: (entry: BackupEntry, overwrite: boolean) => void
  askRotate: () => void
  askUndo: (rotationId: string) => void
  confirm: () => BackupConfirm | null
  confirmTyped: () => string
  setConfirmTyped: (value: string) => void
  setConfirmRestoreRef: (value: string) => void
  confirmBusy: () => boolean
  confirmMsg: () => string
  cancelConfirm: () => void
  submitConfirm: () => Promise<void>
  dismissNotice: () => void
  dispose: () => void
}

/** 取文件名（后端返回绝对路径，展示只给最后一段）。 */
export function baseName(path: string): string {
  const raw = String(path || '').trim()
  if (!raw) return ''
  const parts = raw.split(/[\\/]/)
  return parts[parts.length - 1] || raw
}

/** 从卷备份文件名推导目标卷名（<卷名>_<时间戳>.tar.gz）。 */
function volumeNameFromBackup(path: string): string {
  const name = baseName(path).replace(/\.tar\.gz$/, '')
  return name.replace(/_\d+$/, '')
}

/** 备份与磁盘占用分区。 */
export function createBackupSection(): BackupSection {
  const [state, setState] = createStore<BackupState>({
    loading: false,
    loaded: false,
    disk: null,
    diskLoading: false,
    diskError: '',
    diskHint: '',
    diskCode: '',
    backups: [],
    backupsError: '',
    backupsHint: '',
    backupsCode: '',
    busy: '',
    notice: '',
    noticeOk: true,
    resultText: '',
    rotations: [],
  })
  const [form, setFormStore] = createStore<BackupForm>({
    kind: 'image',
    ref: '',
    helperImage: '',
    rotateKind: '',
    keep: 5,
  })
  const [confirm, setConfirm] = createSignal<BackupConfirm | null>(null)
  const [confirmTyped, setConfirmTyped] = createSignal('')
  const [confirmBusy, setConfirmBusy] = createSignal(false)
  const [confirmMsg, setConfirmMsg] = createSignal('')
  let disposed = false
  const alive = () => !disposed

  function setForm<K extends keyof BackupForm>(key: K, value: BackupForm[K]): void {
    setFormStore((s) => {
      s[key] = value
    })
  }

  async function refreshDisk(): Promise<void> {
    if (!alive()) return
    setState((s) => {
      s.diskLoading = true
      s.diskError = ''
      s.diskHint = ''
      s.diskCode = ''
    })
    try {
      const data = await invokeContainer<DiskUsageResult>('diskUsage')
      if (!alive()) return
      setState((s) => {
        s.diskLoading = false
        s.disk = data
      })
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.diskLoading = false
        s.disk = null
        s.diskError = summary.message
        s.diskHint = summary.hint
        s.diskCode = summary.code
      })
    }
  }

  async function refreshBackups(): Promise<void> {
    if (!alive()) return
    setState((s) => {
      s.loading = true
      s.backupsError = ''
      s.backupsHint = ''
      s.backupsCode = ''
    })
    try {
      // 后端.callBackups 直接返回 BackupEntry 数组（非包装对象）。
      const data = await invokeContainer<BackupEntry[]>('backups')
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.backups = Array.isArray(data) ? data : []
      })
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.backups = []
        s.backupsError = summary.message
        s.backupsHint = summary.hint
        s.backupsCode = summary.code
      })
    }
  }

  /** 首次进页加载：两个读面独立降级，互不拖垮。 */
  async function load(): Promise<void> {
    if (state.loaded || state.loading) return
    await Promise.all([refreshDisk(), refreshBackups()])
  }

  function openConfirm(next: BackupConfirm): void {
    setConfirmMsg('')
    setConfirmTyped('')
    setConfirm(next)
  }

  function askBackup(): void {
    const ref = form.ref.trim()
    if (!ref) return
    openConfirm({
      action: 'backup',
      kind: form.kind,
      ref,
      helperImage: form.helperImage.trim(),
      typed: '',
    })
  }

  function askRestore(entry: BackupEntry, overwrite: boolean): void {
    const kind: BackupKind = entry.kind === 'volume' ? 'volume' : 'image'
    const file = baseName(entry.file)
    openConfirm({
      action: 'restore',
      entry,
      kind,
      ref: kind === 'volume' ? volumeNameFromBackup(entry.file) : '',
      helperImage: form.helperImage.trim(),
      overwrite,
      typed: overwrite ? file : '',
    })
  }

  function askRotate(): void {
    const keep = Number(form.keep)
    if (!Number.isInteger(keep) || keep < 1 || keep > 200) return
    openConfirm({ action: 'rotate', kind: form.rotateKind, keep, typed: '' })
  }

  function askUndo(rotationId: string): void {
    if (!rotationId) return
    openConfirm({ action: 'undo', rotationId, typed: '' })
  }

  function cancelConfirm(): void {
    if (confirmBusy()) return
    setConfirm(null)
    setConfirmTyped('')
    setConfirmMsg('')
  }

  function setConfirmRestoreRef(value: string): void {
    setConfirm((prev) => (prev && prev.action === 'restore' ? { ...prev, ref: value } : prev))
  }

  async function submitConfirm(): Promise<void> {
    const current = confirm()
    if (!current || confirmBusy()) return
    if (current.typed && confirmTyped().trim() !== current.typed) return
    setConfirmBusy(true)
    setConfirmMsg('')
    setState((s) => {
      s.busy = current.action
      s.notice = ''
    })
    try {
      if (current.action === 'backup') {
        const params: Record<string, unknown> = { kind: current.kind, ref: current.ref, confirm: true }
        if (current.helperImage) params.helper_image = current.helperImage
        const data = await invokeContainer<BackupResult>('backup', params, ACTION_TIMEOUT_MS)
        if (!alive()) return
        const fileName = baseName(data.path)
        setState((s) => {
          s.resultText =
            tt('backup.done', '已生成备份「{file}」（{size}）。', {
              file: fileName,
              size: friendlyBytes(data.bytes),
            }) + (data.note ? data.note : '')
          s.noticeOk = true
          s.notice = tt('backup.doneShort', '备份已生成：{file}', { file: fileName })
        })
        await refreshBackups()
        await refreshDisk()
      } else if (current.action === 'restore') {
        const params: Record<string, unknown> = {
          kind: current.kind,
          file: current.entry.file,
          overwrite: current.overwrite,
          confirm: true,
        }
        if (current.kind === 'volume') params.ref = current.ref.trim()
        if (current.helperImage) params.helper_image = current.helperImage
        const data = await invokeContainer<RestoreResult>('restore', params, ACTION_TIMEOUT_MS)
        if (!alive()) return
        const refs = data.loaded_refs?.length ? `（${data.loaded_refs.join('、')}）` : ''
        setState((s) => {
          s.resultText =
            tt('backup.restored', '已从「{file}」恢复{what}{refs}。', {
              file: baseName(data.file),
              what: current.kind === 'volume' ? tt('backup.volume', '数据卷') : tt('backup.image', '镜像'),
              refs,
            }) + (data.note ? ` ${data.note}` : '')
          s.noticeOk = Boolean(data.ok)
          s.notice = tt('backup.restoredShort', '恢复完成：{file}', { file: baseName(data.file) })
        })
        await refreshDisk()
      } else if (current.action === 'rotate') {
        const params: Record<string, unknown> = { keep: current.keep, confirm: true }
        if (current.kind) params.kind = current.kind
        const data = await invokeContainer<RotateResult>('backup.rotate', params, ACTION_TIMEOUT_MS)
        if (!alive()) return
        let moved = 0
        const rotations: RotationRecord[] = []
        for (const item of data.results ?? []) {
          moved += item.moved?.length ?? 0
          if (item.rotation_id) {
            rotations.push({ id: item.rotation_id, kind: item.kind, moved: item.moved?.length ?? 0 })
          }
        }
        setState((s) => {
          s.rotations = rotations.concat(s.rotations).slice(0, 10)
          s.resultText = tt(
            'backup.rotated',
            '轮转完成：共移入隔离区 {n} 份旧备份；需要时可点批次后的「撤销」移回。',
            { n: moved },
          )
          s.noticeOk = true
          s.notice = tt('backup.rotatedShort', '轮转完成：移入隔离区 {n} 份', { n: moved })
        })
        await refreshBackups()
      } else {
        const data = await invokeContainer<UndoResult>(
          'backup.rotate.undo',
          { rotation_id: current.rotationId, confirm: true },
          ACTION_TIMEOUT_MS,
        )
        if (!alive()) return
        setState((s) => {
          s.resultText = tt('backup.undone', '已撤销轮转 {id}：移回 {n} 份，跳过 {skip} 份。', {
            id: data.rotation_id,
            n: data.restored?.length ?? 0,
            skip: data.skipped?.length ?? 0,
          })
          s.noticeOk = true
          s.notice = tt('backup.undoneShort', '已撤销轮转：移回 {n} 份', { n: data.restored?.length ?? 0 })
        })
        await refreshBackups()
        await refreshDisk()
      }
      if (!alive()) return
      setConfirm(null)
      setConfirmTyped('')
    } catch (err) {
      if (!alive()) return
      const summary = summarizeBackupError(current.action, err)
      setConfirmMsg(`${summary.message}。${summary.hint}`)
      setState((s) => {
        s.noticeOk = false
        s.notice = summary.message
      })
    } finally {
      if (alive()) {
        setConfirmBusy(false)
        setState((s) => {
          s.busy = ''
        })
      }
    }
  }

  function dismissNotice(): void {
    setState((s) => {
      s.notice = ''
    })
  }

  function dispose(): void {
    disposed = true
  }

  return {
    state,
    form,
    setForm,
    load,
    refreshDisk,
    refreshBackups,
    askBackup,
    askRestore,
    askRotate,
    askUndo,
    confirm,
    confirmTyped,
    setConfirmTyped,
    setConfirmRestoreRef,
    confirmBusy,
    confirmMsg,
    cancelConfirm,
    submitConfirm,
    dismissNotice,
    dispose,
  }
}

/** 字节 → 人话大小（磁盘占用由 docker 原样给出，备份产物大小在此格式化）。 */
function friendlyBytes(value: number | undefined): string {
  if (typeof value !== 'number' || !isFinite(value) || value < 0) return '—'
  if (value < 1024) return `${value} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB']
  let n = value / 1024
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(1)} ${units[i]}`
}
