// 上传弹层：文件摘要、覆盖选项、进度、失败明细与「从断点续传」。
// 旧 web/files-l2.js 的 uploadFiles / chunkedUpload / uploadSeq（:128-284）对应；
// 进度与断点信息来自控制器，弹层只负责展示与触发。
import { For, Show, createSignal } from 'solid-js'
import { MAX_INLINE, formatSize, tr } from './api'
import { FormDialog } from './DialogShell'
import type { FilesController } from './useFiles'

export default function UploadDialog(props: { c: FilesController }) {
  const [overwrite, setOverwrite] = createSignal(true)
  const files = () => {
    const state = props.c.dialog()
    return state && state.kind === 'upload' ? state.files : []
  }
  const upload = () => props.c.upload()
  const smallCount = () => files().filter((file) => file.size <= MAX_INLINE).length
  const largeCount = () => files().filter((file) => file.size > MAX_INLINE).length
  const totalSize = () => files().reduce((sum, file) => sum + file.size, 0)

  async function start(): Promise<void> {
    if (upload().running) return
    if (upload().canResume) await props.c.resumeUpload()
    else await props.c.uploadFiles(files(), overwrite())
    const state = props.c.upload()
    if (!state.running && state.failed.length === 0) props.c.closeDialog()
  }

  return (
    <FormDialog
      title={tr('files.upload.dialogTitle', '上传文件')}
      okText={
        upload().canResume
          ? tr('files.upload.resumeAction', '从断点续传')
          : tr('files.upload.start', '开始上传')
      }
      busy={upload().running}
      onOk={() => void start()}
      onCancel={() => props.c.closeDialog()}
      intro={
        <p>
          {tr(
            'files.upload.intro',
            '目标目录 {path}，共 {total} 个文件（小文件 {small} 个 / 大文件 {large} 个，合计 {size}）。大文件分块上传，中断或失败后点「从断点续传」可接着传，不必从头再来。',
            {
              path: props.c.path() ? `/${props.c.path()}` : '/',
              total: files().length,
              small: smallCount(),
              large: largeCount(),
              size: formatSize(totalSize()),
            },
          )}
        </p>
      }
    >
      <ul class="files-upload-list" aria-label={tr('files.upload.listAria', '待上传文件')}>
        <For each={files().slice(0, 12)}>
          {(file) => (
            <li>
              <span class="files-upload-name">{file.name}</span>
              <span class="muted">
                {formatSize(file.size)}
                {file.size > MAX_INLINE ? ` · ${tr('files.upload.chunked', '分块')}` : ''}
              </span>
            </li>
          )}
        </For>
        <Show when={files().length > 12}>
          <li class="muted">{tr('files.upload.moreFiles', '等 {n} 个文件', { n: files().length - 12 })}</li>
        </Show>
      </ul>

      <label class="field field-check">
        <input
          type="checkbox"
          class="files-checkbox"
          checked={overwrite()}
          onChange={(event) => setOverwrite(event.currentTarget.checked)}
        />
        <span>{tr('files.upload.overwrite', '覆盖同名文件')}</span>
      </label>
      <p class="field-hint">
        {tr(
          'files.upload.overwriteHint',
          '不勾选时同名文件若已存在会记为失败；大文件失败后可点「从断点续传」接着传。',
        )}
      </p>

      <Show when={upload().label || upload().running}>
        <div class="files-upload-progress" role="status" aria-live="polite">
          <div class="files-upload-meta">
            <span>{upload().label}</span>
            <span class="muted">{upload().detail}</span>
          </div>
          <Show when={upload().percent !== null}>
            <div
              class="files-upload-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={upload().percent ?? 0}
              aria-label={tr('files.upload.progressAria', '上传进度')}
            >
              <span style={{ width: `${upload().percent ?? 0}%` }} />
            </div>
          </Show>
          <Show when={upload().running}>
            <button type="button" class="btn btn-ghost files-upload-cancel" onClick={() => props.c.cancelUpload()}>
              {tr('files.upload.cancel', '取消上传')}
            </button>
          </Show>
        </div>
      </Show>

      <Show when={upload().failed.length > 0}>
        <div class="files-upload-failed" role="alert">
          <p>{tr('files.upload.failedTitle', '失败明细：')}</p>
          <ul>
            <For each={upload().failed}>{(item) => <li>{item}</li>}</For>
          </ul>
        </div>
      </Show>
    </FormDialog>
  )
}
