// 右侧预览 / 编辑器：只读预览走 file.read（1 MiB），在线编辑走
// file.readRange + file.writeRange（sha256 乐观锁）。旧 web/files.js 的
// paintPreview / startEdit / saveEdit（:534-623）逐项对应。
import { Show, createSignal } from 'solid-js'
import { ErrorState, Loading } from '../../components'
import { formatTime } from '../../utils/format'
import { toApiError } from '../../api/client'
import { MAX_INLINE, displayPath, errorText, formatSize, hintFor, tr } from './api'
import { DownloadIcon, EditIcon, FolderIcon } from './icons'
import type { FilesController } from './useFiles'

/** 在线编辑器：文本域是非受控的（初值写 DOM，保存时读 DOM），避免响应式重绘覆盖未保存输入。 */
function EditorPane(props: { c: FilesController }) {
  let textarea!: HTMLTextAreaElement
  const [busy, setBusy] = createSignal(false)
  const [note, setNote] = createSignal('')
  const [tone, setTone] = createSignal<'muted' | 'ok' | 'fail'>('muted')
  const editor = () => props.c.editor()!

  async function save(): Promise<void> {
    if (busy()) return
    setBusy(true)
    setTone('muted')
    setNote(tr('files.action.saving', '正在保存…'))
    try {
      await props.c.saveEdit(textarea.value)
    } catch (err) {
      const apiError = toApiError(err)
      setTone('fail')
      if (apiError.code === 'E_CONFLICT') {
        setNote(tr('files.edit.conflict', '文件已被其他会话修改，请刷新后重试'))
      } else {
        setNote(`${tr('files.edit.saveFail', '保存失败：')}${errorText(err)} ${hintFor('edit', err)}`.trim())
      }
      setBusy(false)
    }
  }

  return (
    <div class="files-editor-pane">
      <div class="files-meta">
        <span class="files-chip">{editor().entry.mode || '—'}</span>
        <span class="muted">
          {formatSize(editor().size)} · {formatTime(editor().entry.mod_time)}
        </span>
      </div>
      <textarea
        ref={(el) => {
          textarea = el
          el.value = editor().text
        }}
        class="files-editor"
        aria-label={tr('files.preview.editAria', '编辑文件：{name}', { name: editor().entry.name })}
        spellcheck="false"
      />
      <div class="files-save-bar">
        <span class={['files-save-note', `is-${tone()}`]} role="status">
          {note() || tr('files.preview.saveHint', '保存会用乐观锁校验；被其他会话改过会提示刷新。')}
        </span>
        <div class="files-save-ops">
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void save()}>
            {tr('files.action.save', '保存')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.c.cancelEdit()}>
            {tr('files.action.cancel', '取消')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** 只读预览体：目录 / 读取中 / 失败 / 二进制 / 文本各有明确出口。 */
function PreviewBody(props: { c: FilesController }) {
  const preview = () => props.c.preview()!

  return (
    <div class="files-preview-body">
      <div class="files-meta">
        <span class="files-chip">{preview().entry.mode || '—'}</span>
        <span class="muted">
          {formatSize(preview().size)} · {formatTime(preview().entry.mod_time)}
        </span>
      </div>
      <div class="files-actions">
        <button
          type="button"
          class="btn"
          disabled={preview().entry.is_dir || preview().entry.size > MAX_INLINE}
          onClick={() => void props.c.startEdit(preview().entry)}
        >
          <EditIcon class="files-btn-icon" />
          {tr('files.preview.edit', '编辑')}
        </button>
        <Show when={!preview().entry.is_dir}>
          <button type="button" class="btn btn-ghost" onClick={() => void props.c.downloadEntry(preview().entry)}>
            <DownloadIcon class="files-btn-icon" />
            {tr('files.op.download', '下载')}
          </button>
        </Show>
        <Show when={preview().entry.is_dir}>
          <button type="button" class="btn btn-ghost" onClick={() => props.c.navigate(preview().entry.path)}>
            <FolderIcon class="files-btn-icon" />
            {tr('files.preview.enter', '进入目录')}
          </button>
        </Show>
        <Show when={!preview().entry.is_dir}>
          <span class="files-selected muted">
            {preview().entry.size > MAX_INLINE
              ? tr('files.edit.tooLarge', '文件过大，仅支持预览，不支持在线编辑')
              : tr('files.edit.maxInline', '在线编辑上限 {size}', { size: formatSize(MAX_INLINE) })}
          </span>
        </Show>
      </div>

      <Show when={!preview().entry.is_dir} fallback={<p class="files-preview-note">{tr('files.preview.dirNoPreview', '目录不预览；点击左侧进入。')}</p>}>
        <Show when={!preview().loading} fallback={<Loading inline label={tr('files.preview.loading', '正在读取文件')} />}>
          <Show
            when={!preview().error}
            fallback={
              <ErrorState
                compact
                title={tr('files.preview.failTitle', '读取失败')}
                message={preview().error}
                hint={tr('files.preview.failHint', '确认文件仍存在且有读取权限；也可以直接下载到本机查看。')}
                onRetry={() => props.c.selectEntry(preview().entry)}
              />
            }
          >
            <Show
              when={!preview().binary}
              fallback={
                <p class="files-preview-note">
                  {tr('files.preview.binaryNoPreview', '二进制文件，不支持预览；可用「下载」保存到本机')}
                </p>
              }
            >
              <textarea
                class="files-editor files-editor-readonly"
                readonly
                aria-label={tr('files.preview.readonlyAria', '文件内容（只读预览）：{name}', {
                  name: preview().entry.name,
                })}
                value={preview().content}
              />
              <Show when={preview().truncated}>
                <p class="files-preview-note muted">
                  {tr('files.preview.partial', '仅预览前 {size}；完整内容请下载', { size: formatSize(preview().size) })}
                </p>
              </Show>
            </Show>
          </Show>
        </Show>
      </Show>
    </div>
  )
}

export default function PreviewPanel(props: { c: FilesController }) {
  const entry = () => props.c.selected()
  const editing = () => {
    const current = entry()
    const edit = props.c.editor()
    return !!(current && edit && edit.entry.path === current.path)
  }

  return (
    <section class="panel files-preview-panel" aria-label={tr('files.preview.title', '文件预览')}>
      <div class="panel-head">
        <span class="panel-title">{tr('files.preview.title', '文件预览')}</span>
        <span class="panel-meta files-preview-path">{entry() ? displayPath(entry()!.path) : ''}</span>
      </div>
      <div class="files-preview-host">
        <Show
          when={entry()}
          fallback={
            <div class="files-preview-placeholder">
              <svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4">
                <path d="M7 4.5h11l7 7v16H7z" stroke-linejoin="round" />
                <path d="M18 4.5v7h7" stroke-linejoin="round" />
              </svg>
              <p>{tr('files.preview.hint', '点击左侧文件预览内容；目录请点击进入。')}</p>
            </div>
          }
        >
          <Show when={editing()}>
            <EditorPane c={props.c} />
          </Show>
          <Show when={!editing() && props.c.preview()}>
            <PreviewBody c={props.c} />
          </Show>
        </Show>
      </div>
    </section>
  )
}
