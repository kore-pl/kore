// 导入备份弹层（旧 web/backups.js 的「上传备份」）：backup.upload 四阶段
// begin → chunk（4 MiB base64）→ commit，失败时 abort 清理半包。
// 契约见 ../kore-plugin-backup/internal/backupop/upload.go：
//   begin  { upload_id, filename, size_bytes, sha256? } → { upload_id, chunk_bytes, expires_at, hint }
//   chunk  { upload_id, offset, data_base64 }           → { upload_id, offset, next_offset, received_bytes }
//   commit { upload_id }                                → { id, filename, size_bytes, sha256, entries, compression, managed, duration_ms, hint }
//   abort  { upload_id }                                → { upload_id, aborted }
// 只导入本插件生成的 .tar / .tar.gz，不自动恢复；上限 512 MiB。
import { Show, createSignal, onSettled } from 'solid-js'
import { Modal } from '../../components'
import { invokeBackup, TRANSFER_TIMEOUT_MS } from './api'
import type { BackupData } from './data'
import { Note } from './shared'
import { errorText, MAX_UPLOAD_BYTES, UPLOAD_CHUNK_BYTES } from './helpers'
import { formatBytes } from '../../utils/format'
import { tt } from './copy'
import type { UploadBegin, UploadChunk, UploadCommit } from './types'

/** 进度：真实已传字节 / 总字节。 */
interface UploadProgress {
  received: number
  total: number
  phase: string
}

/** FileReader 分块转 base64（一次读整文件会炸栈）。 */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
    reader.onerror = () => reject(new Error('读取文件失败，请重新选择备份包'))
    reader.readAsDataURL(blob)
  })
}

/** 可选完整性声明：浏览器不支持 Web Crypto 时返回空串（后端按未声明处理）。 */
async function fileSHA256(file: File): Promise<string> {
  if (!window.crypto?.subtle || !file.arrayBuffer) return ''
  try {
    const buffer = await file.arrayBuffer()
    const digest = await window.crypto.subtle.digest('SHA-256', buffer)
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return ''
  }
}

export interface UploadDialogProps {
  data: BackupData
  onClose: () => void
}

/** 导入备份：选择文件 → 分块上传 → 结果。 */
export default function UploadDialog(props: UploadDialogProps) {
  let disposed = false
  const abort = new AbortController()
  let uploadId = ''

  const [file, setFile] = createSignal<File | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [progress, setProgress] = createSignal<UploadProgress | null>(null)
  const [message, setMessage] = createSignal<{ text: string; tone: 'info' | 'ok' | 'fail' }>({
    text: '',
    tone: 'info',
  })
  const [result, setResult] = createSignal<UploadCommit | null>(null)

  function setNote(text: string, tone: 'info' | 'ok' | 'fail' = 'info'): void {
    setMessage({ text, tone })
  }

  function pickFile(input: HTMLInputElement): void {
    const selected = input.files && input.files[0] ? input.files[0] : null
    setFile(selected)
    setResult(null)
    setNote(
      selected
        ? `已选择：${selected.name}（${formatBytes(selected.size)}）；导入前会校验类型与大小。`
        : '尚未选择文件。',
    )
  }

  async function start(): Promise<void> {
    const selected = file()
    if (!selected) {
      setNote('请先选择要导入的备份文件，再点「确认导入」。', 'fail')
      return
    }
    if (!/\.(tar|tar\.gz)$/i.test(selected.name)) {
      setNote('只支持 .tar 或 .tar.gz 备份包；请重新选择文件。', 'fail')
      return
    }
    if (selected.size <= 0 || selected.size > MAX_UPLOAD_BYTES) {
      setNote(`文件不能为空且不能超过 ${formatBytes(MAX_UPLOAD_BYTES)}；请检查文件大小后重试。`, 'fail')
      return
    }

    setBusy(true)
    setResult(null)
    uploadId = `web-${Date.now()}-${Math.floor(Math.random() * 100000)}`
    setProgress({ received: 0, total: selected.size, phase: '正在准备导入…' })
    props.data.setStatus(`正在导入备份 ${selected.name}…`)
    try {
      const sha = await fileSHA256(selected)
      if (disposed) return
      const begin = await invokeBackup<UploadBegin>(
        'upload',
        { phase: 'begin', upload_id: uploadId, filename: selected.name, size_bytes: selected.size, sha256: sha },
        { timeoutMs: TRANSFER_TIMEOUT_MS, signal: abort.signal },
      )
      if (disposed) return
      let offset = 0
      const chunkBytes = begin.chunk_bytes > 0 ? begin.chunk_bytes : UPLOAD_CHUNK_BYTES
      while (offset < selected.size) {
        if (disposed) return
        const end = Math.min(offset + chunkBytes, selected.size)
        const base64 = await blobToBase64(selected.slice(offset, end))
        if (disposed) return
        const chunk = await invokeBackup<UploadChunk>(
          'upload',
          { phase: 'chunk', upload_id: uploadId, offset, data_base64: base64 },
          { timeoutMs: TRANSFER_TIMEOUT_MS, signal: abort.signal },
        )
        if (disposed) return
        const next = Number(chunk.next_offset)
        if (!next || next <= offset) throw new Error('上传进度没有推进，请重试')
        offset = next
        setProgress({ received: offset, total: selected.size, phase: '正在上传…' })
      }
      setProgress({ received: selected.size, total: selected.size, phase: '正在校验并入库…' })
      const commit = await invokeBackup<UploadCommit>(
        'upload',
        { phase: 'commit', upload_id: uploadId },
        { timeoutMs: TRANSFER_TIMEOUT_MS, signal: abort.signal },
      )
      if (disposed) return
      uploadId = ''
      setResult(commit)
      setNote(`导入完成：${commit.id}（${commit.entries} 个条目）。可到备份列表点「恢复」并二次确认。`, 'ok')
      props.data.setStatus(`已导入备份 ${commit.id}（${commit.entries} 个条目）`, 'ok')
      void props.data.loadList(true)
      void props.data.loadStats()
    } catch (err) {
      if (disposed) return
      setNote(`导入失败：${errorText(err)}。怎么办：请确认文件是完整备份包、磁盘空间充足后重试。`, 'fail')
      props.data.setStatus(`导入失败：${errorText(err)}`, 'fail')
      if (uploadId) {
        // 尽力清理半包：abort 失败不覆盖原始错误。
        void invokeBackup('upload', { phase: 'abort', upload_id: uploadId }).catch(() => undefined)
        uploadId = ''
      }
    } finally {
      if (!disposed) {
        setBusy(false)
        setProgress(null)
      }
    }
  }

  onSettled(() => {
    return () => {
      disposed = true
      abort.abort()
      if (uploadId) void invokeBackup('upload', { phase: 'abort', upload_id: uploadId }).catch(() => undefined)
    }
  })

  const percent = () => {
    const value = progress()
    if (!value || value.total <= 0) return 0
    return Math.min(100, Math.round((value.received / value.total) * 100))
  }

  return (
    <Modal
      open
      title="导入备份"
      size="md"
      closeOnMask={!busy()}
      closeOnEsc={!busy()}
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn" disabled={busy()} onClick={() => props.onClose()}>
            {tt('common.cancel', '取消')}
          </button>
          <button type="button" class="btn btn-primary" disabled={busy() || !file()} onClick={() => void start()}>
            {busy() ? '正在导入…' : '确认导入'}
          </button>
        </>
      }
    >
      <p class="bkv-warn bkv-warn-block">
        只导入本插件生成的 .tar / .tar.gz 备份包；导入不会自动恢复，需到列表点「恢复」并二次确认。单个文件不超过{' '}
        {formatBytes(MAX_UPLOAD_BYTES)}。
      </p>

      <div class="field">
        <label class="field-label" for="bkv-upload-file">
          备份文件
        </label>
        <input
          id="bkv-upload-file"
          class="field-input bkv-file-input"
          type="file"
          accept=".tar,.tar.gz"
          disabled={busy()}
          onChange={(event) => pickFile(event.currentTarget)}
        />
      </div>

      <Show when={progress()}>
        {(value) => (
          <div class="bkv-progress is-busy" role="status" aria-live="polite">
            <span class="bkv-progress-phase">{value().phase}</span>
            <span class="bkv-progress-text">{percent()}%</span>
            <div
              class="bkv-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent()}
              aria-label="导入进度"
            >
              <span class="bkv-progress-fill" style={{ width: `${percent()}%` }} />
            </div>
            <span class="bkv-progress-hint">
              {formatBytes(value().received)} / {formatBytes(value().total)}
            </span>
          </div>
        )}
      </Show>

      <Show when={message().text}>
        <Note tone={message().tone}>{message().text}</Note>
      </Show>

      <Show when={result()}>
        {(value) => (
          <div class="bkv-result">
            <p class="bkv-result-title">导入结果 · {value().id}</p>
            <dl class="bkv-kv">
              <dt>文件名</dt>
              <dd class="bkv-break">{value().filename}</dd>
              <dt>大小</dt>
              <dd>{formatBytes(value().size_bytes)}</dd>
              <dt>条目</dt>
              <dd>{value().entries}</dd>
              <dt>sha256</dt>
              <dd class="bkv-break">{value().sha256}</dd>
              <dt>压缩</dt>
              <dd>{value().compression}</dd>
              <dt>耗时</dt>
              <dd>{value().duration_ms} ms</dd>
            </dl>
          </div>
        )}
      </Show>
    </Modal>
  )
}
