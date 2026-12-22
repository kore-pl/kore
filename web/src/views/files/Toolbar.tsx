// 文件工具条：面包屑、默认动作（上传 / 新建 / 刷新）、勾选后的上下文动作、搜索条。
// 旧 web/files.js 的工具栏（:1060-1200）逐项对应；上下文栏替换默认栏是旧版 P0 §2.4 的行为。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import type { FilesController } from './useFiles'
import { tr } from './api'
import { PlusIcon, RefreshIcon, SearchIcon, UploadIcon } from './icons'

export default function FilesToolbar(props: { c: FilesController }) {
  const [newOpen, setNewOpen] = createSignal(false)
  let newHost!: HTMLDivElement
  let fileInput!: HTMLInputElement

  onSettled(() => {
    const onDocClick = (event: MouseEvent): void => {
      if (!newOpen()) return
      if (newHost.contains(event.target as Node)) return
      setNewOpen(false)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  })

  const segments = createMemo(() => props.c.path().split('/').filter(Boolean))
  const contextual = () => props.c.checked().size > 0 || props.c.selected() !== null
  const hasSingle = () => props.c.checked().size === 1 || props.c.selected() !== null
  const hasChecked = () => props.c.checked().size > 0
  const selectionLabel = () => {
    const count = props.c.checked().size
    if (count > 0) return tr('files.selected', '已选 {n} 项', { n: count })
    return props.c.selected() ? tr('files.selectedOne', '已选 1 项') : ''
  }

  function openNew(isDir: boolean): void {
    setNewOpen(false)
    props.c.openNewEntry(isDir)
  }

  return (
    <>
      <div class="files-toolbar panel files-toolbar-panel">
        <nav class="files-crumbs" aria-label={tr('files.crumbs.aria', '当前路径')}>
          <button type="button" class="files-crumb" onClick={() => props.c.navigate('')}>
            {tr('files.crumbs.root', '根目录')}
          </button>
          <For each={segments()}>
            {(segment, index) => (
              <>
                <span class="files-sep" aria-hidden="true">
                  /
                </span>
                <button
                  type="button"
                  class="files-crumb"
                  aria-current={index() === segments().length - 1 ? 'page' : undefined}
                  onClick={() => props.c.navigate(segments().slice(0, index() + 1).join('/'))}
                >
                  {segment}
                </button>
              </>
            )}
          </For>
          <Show when={props.c.path()}>
            <button type="button" class="btn btn-ghost files-up" onClick={() => props.c.goUp()}>
              {tr('files.crumbs.up', '上一级')}
            </button>
          </Show>
        </nav>

        <Show
          when={contextual()}
          fallback={
            <div class="files-actions files-default-actions">
              <input
                ref={(el) => {
                  fileInput = el
                  props.c.bindFileInput(el)
                }}
                type="file"
                class="files-file-input"
                multiple
                hidden
                aria-hidden="true"
                tabindex="-1"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? [])
                  event.currentTarget.value = ''
                  props.c.handleFilesPicked(files)
                }}
              />
              <button type="button" class="btn btn-primary" onClick={() => props.c.requestUpload()}>
                <UploadIcon class="files-btn-icon" />
                {tr('files.upload', '上传')}
              </button>
              <div class="files-new-wrap" ref={(el) => (newHost = el)}>
                <button
                  type="button"
                  class="btn"
                  aria-expanded={newOpen() ? 'true' : 'false'}
                  onClick={() => setNewOpen((open) => !open)}
                >
                  <PlusIcon class="files-btn-icon" />
                  {tr('files.new', '新建')}
                </button>
                <Show when={newOpen()}>
                  <div class="files-new-menu" role="group" aria-label={tr('files.new.menuAria', '新建条目')}>
                    <button type="button" class="btn btn-ghost" onClick={() => openNew(true)}>
                      {tr('files.newFolder', '新建目录')}
                    </button>
                    <button type="button" class="btn btn-ghost" onClick={() => openNew(false)}>
                      {tr('files.newFile', '新建文件')}
                    </button>
                  </div>
                </Show>
              </div>
              <button type="button" class="btn btn-ghost" onClick={() => void props.c.refresh()} disabled={props.c.loading()}>
                <RefreshIcon class="files-btn-icon" />
                {tr('files.refresh', '刷新')}
              </button>
            </div>
          }
        >
          <div class="files-actions files-context-actions" role="toolbar" aria-label={tr('files.context.aria', '已选条目的操作')}>
            <span class="files-selected muted">{selectionLabel()}</span>
            <button type="button" class="btn btn-ghost" disabled={!hasSingle()} onClick={() => props.c.openRenameTarget()}>
              {tr('files.op.rename', '改名')}
            </button>
            <button type="button" class="btn btn-ghost" disabled={!hasSingle()} onClick={() => props.c.openCopyTarget()}>
              {tr('files.op.copyTo', '复制到')}
            </button>
            <button type="button" class="btn btn-ghost" disabled={!hasSingle()} onClick={() => props.c.openInfoTarget()}>
              {tr('files.info.title', '属性')}
            </button>
            <button type="button" class="btn btn-ghost" disabled={!hasChecked()} onClick={() => props.c.openCompress()}>
              {tr('files.compress', '压缩')}
            </button>
            <button type="button" class="btn btn-ghost" disabled={!hasChecked()} onClick={() => props.c.openBatchMove()}>
              {tr('files.batch.move', '批量移动')}
            </button>
            <button type="button" class="btn btn-ghost files-batch-trash" disabled={!hasChecked()} onClick={() => props.c.openBatchDelete()}>
              {tr('files.batch.delete', '批量删除（进回收站）')}
            </button>
            <button type="button" class="btn btn-ghost" onClick={() => props.c.clearChecked()}>
              {tr('files.clearSelection', '取消选择')}
            </button>
          </div>
        </Show>
      </div>

      <div class="files-toolbar files-searchbar panel">
        <div class="files-actions files-search-modes" role="group" aria-label={tr('files.search.modeAria', '搜索方式')}>
          <button
            type="button"
            class={['btn', 'files-search-mode', props.c.searchMode() === 'name' ? 'btn-primary' : 'btn-ghost']}
            aria-pressed={props.c.searchMode() === 'name' ? 'true' : 'false'}
            onClick={() => props.c.setSearchMode('name')}
          >
            {tr('files.search.byName', '按文件名')}
          </button>
          <button
            type="button"
            class={['btn', 'files-search-mode', props.c.searchMode() === 'content' ? 'btn-primary' : 'btn-ghost']}
            aria-pressed={props.c.searchMode() === 'content' ? 'true' : 'false'}
            onClick={() => props.c.setSearchMode('content')}
          >
            {tr('files.search.byContent', '按内容')}
          </button>
        </div>
        <div class="files-search-input-wrap">
          <SearchIcon class="files-search-icon" />
          <input
            class="field-input files-search-input"
            type="search"
            autocomplete="off"
            aria-label={tr('files.search.inputAria', '搜索关键词')}
            placeholder={
              props.c.searchMode() === 'name'
                ? tr('files.search.placeholderName', '文件名，如 *.log 或 report')
                : tr('files.search.placeholderContent', '文件内容里的关键词，如 timeout')
            }
            value={props.c.searchQuery()}
            onInput={(event) => props.c.setSearchQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void props.c.runSearch()
              }
            }}
          />
        </div>
        <button type="button" class="btn" disabled={props.c.searching()} onClick={() => void props.c.runSearch()}>
          {props.c.searching() ? tr('files.search.running', '搜索中…') : tr('files.search.go', '搜索')}
        </button>
        <Show when={props.c.searchResult()}>
          <button type="button" class="btn btn-ghost" onClick={() => props.c.clearSearch()}>
            {tr('files.search.clear', '清除搜索')}
          </button>
        </Show>
        <span class="files-selected muted files-search-hint">
          {props.c.searchMode() === 'name'
            ? tr('files.search.hintName', '按文件名：支持 * 通配；直接输入 report 会自动按 *report* 匹配')
            : tr('files.search.hintContent', '按内容：只搜文本文件，单文件 ≤ 1 MiB，二进制会跳过')}
        </span>
      </div>
    </>
  )
}
