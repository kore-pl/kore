// 目录列表：表格、行内改名、行操作菜单、「加载更多」分页与空态。
// 旧 web/files.js 的 paintList（:357-510）与 startRename（:1003-1043）逐项对应。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import { EmptyState, Loading } from '../../components'
import { formatBytes, formatTime } from '../../utils/format'
import type { FilesController } from './useFiles'
import { isArchive, tr } from './api'
import type { FileEntry } from './types'
import {
  ArchiveIcon,
  DownloadIcon,
  FolderIcon,
  MoreIcon,
  FileIcon,
  LinkIcon,
} from './icons'

/** 全选框：checkbox 的 indeterminate 只能走 DOM 属性，用 effect 同步。 */
function SelectAllBox(props: { c: FilesController }) {
  let el!: HTMLInputElement
  createEffect(
    () => props.c.selectAllState(),
    (state) => {
      if (el) el.indeterminate = state === 'some'
    },
  )
  return (
    <input
      ref={(node) => (el = node)}
      type="checkbox"
      class="files-checkbox files-check-all"
      aria-label={tr('files.selectAll', '全选当前目录')}
      checked={props.c.selectAllState() === 'all'}
      onChange={() => props.c.toggleAll()}
    />
  )
}

/** 行内改名：Enter 保存、Esc 取消；只允许同目录单段名字。 */
function RenameEditor(props: { c: FilesController; entry: FileEntry }) {
  let input!: HTMLInputElement
  const [busy, setBusy] = createSignal(false)

  onSettled(() => {
    input.focus()
    input.select()
  })

  async function commit(): Promise<void> {
    if (busy()) return
    setBusy(true)
    const ok = await props.c.commitRename(input.value)
    if (!ok) {
      setBusy(false)
      input.focus()
      input.select()
    }
  }

  return (
    <span class="files-rename">
      <input
        ref={(el) => {
          input = el
          el.value = props.entry.name
        }}
        class="field-input files-rename-input"
        type="text"
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        aria-label={tr('files.rename.newNameAria', '新名称（同目录改名）')}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            props.c.cancelRename()
          }
        }}
      />
      <span class="files-rename-ops">
        <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void commit()}>
          {tr('files.action.save', '保存')}
        </button>
        <button type="button" class="btn btn-ghost" onClick={() => props.c.cancelRename()}>
          {tr('files.action.cancel', '取消')}
        </button>
      </span>
    </span>
  )
}

/** 行操作菜单：桌面 fixed 定位到「⋯」下方，手机由 CSS 改成底部整宽面板。 */
function RowMenu(props: { c: FilesController; entry: FileEntry }) {
  const [open, setOpen] = createSignal(false)
  const [position, setPosition] = createSignal({ left: 0, top: 0 })
  let trigger!: HTMLButtonElement
  let menu!: HTMLDivElement

  function toggle(): void {
    if (!open()) {
      const rect = trigger.getBoundingClientRect()
      const width = 200
      setPosition({
        left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        top: Math.min(rect.bottom + 4, window.innerHeight - 260),
      })
    }
    setOpen((value) => !value)
  }

  function run(action: () => void): void {
    setOpen(false)
    trigger.focus()
    action()
  }

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) return
      const onDocClick = (event: MouseEvent): void => {
        if (menu.contains(event.target as Node) || trigger.contains(event.target as Node)) return
        setOpen(false)
      }
      document.addEventListener('click', onDocClick)
      menu.querySelector<HTMLButtonElement>('button')?.focus()
      return () => document.removeEventListener('click', onDocClick)
    },
  )

  const entry = () => props.entry

  return (
    <>
      <button
        ref={(el) => (trigger = el)}
        type="button"
        class="btn btn-ghost files-more"
        aria-label={tr('files.more', '更多操作：{name}', { name: entry().name })}
        aria-expanded={open() ? 'true' : 'false'}
        onClick={(event) => {
          event.stopPropagation()
          toggle()
        }}
      >
        <MoreIcon />
      </button>
      <Show when={open()}>
        <div
          ref={(el) => (menu = el)}
          class="files-ops-menu"
          role="group"
          aria-label={tr('files.more', '更多操作：{name}', { name: entry().name })}
          style={{ left: `${position().left}px`, top: `${position().top}px` }}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            setOpen(false)
            trigger.focus()
          }}
        >
          <Show when={!entry().is_dir}>
            <button type="button" class="btn btn-ghost" onClick={() => run(() => void props.c.downloadEntry(entry()))}>
              <DownloadIcon class="files-menu-icon" />
              {tr('files.op.download', '下载')}
            </button>
          </Show>
          <Show when={!entry().is_dir && isArchive(entry().name)}>
            <button type="button" class="btn btn-ghost" onClick={() => run(() => props.c.openExtract(entry()))}>
              <ArchiveIcon class="files-menu-icon" />
              {tr('files.op.extract', '解压')}
            </button>
          </Show>
          <button type="button" class="btn btn-ghost" onClick={() => run(() => props.c.startRename(entry()))}>
            {tr('files.op.rename', '改名')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => run(() => props.c.openCopy(entry()))}>
            {tr('files.op.copyToMenu', '复制到…')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => run(() => props.c.openInfo(entry()))}>
            {tr('files.info.title', '属性')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => run(() => props.c.openChmod(entry()))}>
            {tr('files.op.chmod', '权限')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => run(() => props.c.openMove(entry()))}>
            {tr('files.op.move', '移动')}
          </button>
          <button
            type="button"

            class="btn btn-ghost files-trash-btn"
            onClick={() => run(() => props.c.openDelete(entry()))}
          >
            {tr('files.op.delete', '删除（进回收站）')}
          </button>
        </div>
      </Show>
    </>
  )
}

function FileRow(props: { c: FilesController; entry: FileEntry }) {
  const entry = () => props.entry
  const open = (): void => props.c.selectEntry(entry())

  return (
    <tr
      class={['files-row', { 'is-selected': props.c.selected()?.path === entry().path }]}
      tabindex="0"
      onClick={(event) => {
        const target = event.target as HTMLElement
        if (target.closest('button, input, a, label')) return
        open()
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          open()
        }
      }}
    >
      <td class="files-check" data-label={tr('files.select', '选择')}>
        <input
          type="checkbox"
          class="files-checkbox"
          aria-label={tr('files.selectItem', '选择 {name}', { name: entry().name })}
          checked={props.c.checked().has(entry().path)}
          onClick={(event) => event.stopPropagation()}
          onChange={() => props.c.toggleChecked(entry().path)}
        />
      </td>
      <td class="files-name" data-label={tr('files.col.name', '名称')}>
        <span class="files-kind" aria-hidden="true">
          {entry().is_dir ? '目录' : entry().is_symlink ? '链接' : '文件'}
        </span>
        <Show
          when={props.c.renaming() === entry().path}
          fallback={
            <span class="files-name-text" title={tr('files.name.dblclick', '双击改名（只改同目录下的名字）')} onDblClick={() => props.c.startRename(entry())}>
              <span class="files-name-icon" aria-hidden="true">
                {entry().is_dir ? <FolderIcon /> : entry().is_symlink ? <LinkIcon /> : <FileIcon />}
              </span>
              {entry().name}
              {entry().is_dir ? '/' : ''}
            </span>
          }
        >
          <RenameEditor c={props.c} entry={entry()} />
        </Show>
      </td>
      <td data-label={tr('files.col.size', '大小')}>{entry().is_dir ? '—' : formatBytes(entry().size)}</td>
      <td data-label={tr('files.col.modified', '修改时间')}>{formatTime(entry().mod_time)}</td>
      <td data-label={tr('files.col.mode', '权限')}>
        <code class="files-mode">{entry().mode || '—'}</code>
      </td>
      <td class="cell-ops" data-label={tr('files.col.actions', '操作')}>
        <Show when={!entry().is_dir}>
          <button
            type="button"
            class="btn btn-ghost files-quick-download"
            aria-label={tr('files.download.aria', '下载 {name}', { name: entry().name })}
            onClick={(event) => {
              event.stopPropagation()
              void props.c.downloadEntry(entry())
            }}
          >
            <DownloadIcon />
          </button>
        </Show>
        <RowMenu c={props.c} entry={entry()} />
      </td>
    </tr>
  )
}

/** 目录空态：两个并列真实动作（上传 / 新建文件夹），不做点了才报错的假按钮。 */
function ListEmpty(props: { c: FilesController }) {
  return (
    <div class="files-empty-wrap">
      <EmptyState
        title={tr('files.empty.title', '这个目录是空的')}
        description={tr(
          'files.empty.text',
          '可以上传文件或新建文件夹；也可以先用「新建文件」建一个空文件再编辑。',
        )}
        actionText={tr('files.empty.upload', '上传文件')}
        onAction={() => props.c.requestUpload()}
      />
      <button type="button" class="btn btn-ghost" onClick={() => props.c.openNewEntry(true)}>
        {tr('files.empty.newFolder', '新建文件夹')}
      </button>
    </div>
  )
}

export default function FileList(props: { c: FilesController }) {
  return (
    <Show when={!props.c.loading()} fallback={<Loading label={tr('files.status.loading', '正在读取 {path}…', { path: props.c.path() ? `/${props.c.path()}` : '/' })} />}>
      <Show when={props.c.entries().length > 0} fallback={<ListEmpty c={props.c} />}>
        <table class="files-table files-table-modern">
          <caption class="files-visually-hidden">{tr('files.table.caption', '当前目录的文件与目录列表')}</caption>
          <thead>
            <tr>
              <th class="files-check-head" scope="col">
                <SelectAllBox c={props.c} />
              </th>
              <th scope="col">{tr('files.col.name', '名称')}</th>
              <th scope="col">{tr('files.col.size', '大小')}</th>
              <th scope="col">{tr('files.col.modified', '修改时间')}</th>
              <th scope="col">{tr('files.col.mode', '权限')}</th>
              <th scope="col">{tr('files.col.actions', '操作')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.c.visibleEntries()}>{(entry) => <FileRow c={props.c} entry={entry} />}</For>
          </tbody>
        </table>
        <Show when={props.c.hasMore()}>
          <div class="files-list-more">
            <span class="panel-meta">
              {tr('files.list.shown', '已显示 {shown} / 共 {total} 项', {
                shown: props.c.visibleEntries().length,
                total: props.c.entries().length,
              })}
            </span>
            <button type="button" class="btn" onClick={() => props.c.loadMore()}>
              {tr('files.list.loadMore', '加载更多（剩余 {n} 项）', {
                n: props.c.entries().length - props.c.visibleEntries().length,
              })}
            </button>
          </div>
        </Show>
      </Show>
    </Show>
  )
}
