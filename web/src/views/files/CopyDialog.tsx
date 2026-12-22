// 复制到：弹层里浏览目录并选目标（复用 file.list），不让人手写路径。
// 旧 web/files-l2.js 的 copy（:400-486）对应；目标冲突时勾选「覆盖同名」后重试。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Loading } from '../../components'
import { displayPath, errorText, hintFor, tr } from './api'
import { FormDialog, dialogOf } from './DialogShell'
import type { FileEntry } from './types'
import type { FilesController } from './useFiles'

export default function CopyDialog(props: { c: FilesController }) {
  const state = () => dialogOf(props.c, 'copy')
  const entry = () => state()?.entry ?? null
  const [target, setTarget] = createSignal(() => state()?.startPath ?? '')
  const [dirs, setDirs] = createSignal<FileEntry[]>([])
  const [loading, setLoading] = createSignal(false)
  const [browseError, setBrowseError] = createSignal('')
  const [overwrite, setOverwrite] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  let generation = 0

  async function load(pathToLoad: string): Promise<void> {
    const gen = ++generation
    setLoading(true)
    setBrowseError('')
    try {
      const list = await props.c.listDirs(pathToLoad)
      if (gen !== generation) return
      setDirs(list)
    } catch (err) {
      if (gen === generation) setBrowseError(errorText(err))
    } finally {
      if (gen === generation) setLoading(false)
    }
  }

  onSettled(() => {
    void load(target())
    return () => {
      generation += 1
    }
  })

  function up(): void {
    const current = target()
    if (!current) return
    const slash = current.lastIndexOf('/')
    const parent = slash >= 0 ? current.slice(0, slash) : ''
    setTarget(parent)
    void load(parent)
  }

  async function submit(): Promise<void> {
    const source = entry()
    if (!source) return
    const dst = target() ? `${target()}/${source.name}` : source.name
    if (dst === source.path) {
      setError(tr('files.copy.samePath', '目标与原路径相同，请换一个目录'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await props.c.copyEntry(source, dst, overwrite())
    } catch (err) {
      const hint = hintFor('copy', err)
      setError(`${errorText(err)}${hint ? ` ${hint}` : ''}`)
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={tr('files.copy.title', '复制到 · {name}', { name: entry()?.name ?? '' })}
      okText={tr('files.copy.ok', '复制到这里')}
      busy={busy()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={
        <p>
          {tr('files.copy.intro', '源：{src}。选择目标目录后复制为同名副本；目标已存在时需要勾选「覆盖同名」。', {
            src: displayPath(entry()?.path ?? ''),
          })}
        </p>
      }
    >
      <div class="files-actions files-copy-nav">
        <span class="files-selected muted">
          {tr('files.copy.target', '目标目录：{path}', { path: displayPath(target()) })}
        </span>
        <button type="button" class="btn btn-ghost" disabled={!target()} onClick={up}>
          {tr('files.copy.up', '上一级')}
        </button>
      </div>

      <div class="files-copy-browser" aria-label={tr('files.copy.browserAria', '可选的子目录')}>
        <Show when={!loading()} fallback={<Loading inline label={tr('files.copy.loading', '正在读取目录')} />}>
          <Show when={!browseError()} fallback={<p class="kore-modal-msg">{browseError()}</p>}>
            <Show
              when={dirs().length > 0}
              fallback={
                <p class="files-copy-empty">
                  {tr('files.copy.noDirs', '这个目录下没有子目录；可直接点「复制到这里」。')}
                </p>
              }
            >
              <For each={dirs()}>
                {(dir) => (
                  <button
                    type="button"
                    class="btn btn-ghost files-copy-dir"
                    onClick={() => {
                      setTarget(dir.path)
                      void load(dir.path)
                    }}
                  >
                    <span aria-hidden="true">▸</span> {dir.name}/
                  </button>
                )}
              </For>
            </Show>
          </Show>
        </Show>
      </div>

      <label class="field field-check">
        <input
          type="checkbox"
          class="files-checkbox"
          checked={overwrite()}
          onChange={(event) => setOverwrite(event.currentTarget.checked)}
        />
        <span>{tr('files.copy.overwrite', '覆盖同名目标')}</span>
      </label>
      <p class="field-hint">
        {tr(
          'files.copy.overwriteHint',
          '覆盖只允许同类型：文件覆盖文件、空目录覆盖空目录；非空目录不会合并。',
        )}
      </p>
    </FormDialog>
  )
}
