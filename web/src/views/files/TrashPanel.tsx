// 回收站：列表、勾选、恢复、彻底删除与清空。
// 旧 web/files.js 的 showTrash / paintTrash / restoreTrash / purgeTrash（:829-1002）对应；
// 彻底删除必须经带「不可恢复」勾选的确认弹层（Dialogs.tsx 的 PurgeDialog）。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { formatBytes, formatTime } from '../../utils/format'
import { displayPath, tr } from './api'
import { TrashIcon } from './icons'
import type { FilesController } from './useFiles'

export default function TrashPanel(props: { c: FilesController }) {
  const selectedCount = () => props.c.trashCheckedIds().length

  return (
    <Show when={!props.c.trashLoading()} fallback={<Loading label={tr('files.trash.loading', '正在读取回收站…')} />}>
      <Show
        when={!props.c.trashError()}
        fallback={
          <ErrorState
            title={tr('files.trash.failTitle', '回收站读取失败')}
            message={props.c.trashError()?.message ?? tr('files.err.unknown', '未知错误')}
            hint={tr('files.trash.failHint', '确认文件管理插件在运行，然后重试。')}
            code={props.c.trashError()?.code}
            onRetry={() => void props.c.showTrash()}
          />
        }
      >
        <Show
          when={props.c.trashEntries().length > 0}
          fallback={
            <EmptyState
              title={tr('files.trash.emptyTitle', '回收站是空的')}
              description={tr(
                'files.trash.emptyText',
                '在文件列表里删除项目时不会立刻销毁，会先移到这里，随时可以恢复。',
              )}
              actionText={tr('files.trash.back', '返回文件列表')}
              onAction={() => void props.c.showFiles()}
            />
          }
        >
          <div class="files-actions files-trash-ops" role="toolbar" aria-label={tr('files.trash.opsAria', '回收站操作')}>
            <span class="files-selected muted">
              {tr('files.trash.selectedCount', '已选 {n} 项 / 共 {total} 项', {
                n: selectedCount(),
                total: props.c.trashTotal(),
              })}
            </span>
            <button
              type="button"
              class="btn"
              disabled={selectedCount() === 0}
              onClick={() => void props.c.restoreTrash(props.c.trashCheckedIds())}
            >
              {tr('files.trash.restoreSelected', '恢复所选')}
            </button>
            <button
              type="button"
              class="btn btn-ghost files-del"
              disabled={selectedCount() === 0}
              onClick={() => props.c.openPurge(props.c.trashCheckedIds(), false)}
            >
              {tr('files.trash.purgeSelected', '彻底删除所选')}
            </button>
            <button type="button" class="btn btn-ghost files-del" onClick={() => props.c.openPurge([], true)}>
              {tr('files.trash.empty', '清空回收站')}
            </button>
          </div>

          <table class="files-table files-table-modern files-trash-table">
            <caption class="files-visually-hidden">{tr('files.trash.caption', '回收站条目')}</caption>
            <thead>
              <tr>
                <th class="files-check-head" scope="col">
                  <span class="files-visually-hidden">{tr('files.select', '选择')}</span>
                </th>
                <th scope="col">{tr('files.col.originalPath', '原路径')}</th>
                <th scope="col">{tr('files.trash.colType', '类型')}</th>
                <th scope="col">{tr('files.col.size', '大小')}</th>
                <th scope="col">{tr('files.trash.colDeletedAt', '删除时间')}</th>
                <th scope="col">{tr('files.col.actions', '操作')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.c.trashEntries()}>
                {(item) => (
                  <tr class="files-row files-trash-row">
                    <td class="files-check" data-label={tr('files.select', '选择')}>
                      <input
                        type="checkbox"
                        class="files-checkbox"
                        aria-label={tr('files.selectItem', '选择 {name}', { name: item.path })}
                        checked={props.c.trashChecked().has(item.id)}
                        onChange={() => props.c.toggleTrashChecked(item.id)}
                      />
                    </td>
                    <td class="files-name" data-label={tr('files.col.originalPath', '原路径')}>
                      <span class="files-name-icon" aria-hidden="true">
                        <TrashIcon />
                      </span>
                      <span class="files-name-text">{displayPath(item.path)}</span>
                    </td>
                    <td data-label={tr('files.trash.colType', '类型')}>
                      {item.kind === 'dir'
                        ? tr('files.kind.dir', '目录')
                        : item.kind === 'symlink'
                          ? tr('files.trash.kindLink', '链接')
                          : tr('files.kind.file', '文件')}
                    </td>
                    <td data-label={tr('files.col.size', '大小')}>{item.kind === 'dir' ? '—' : formatBytes(item.size)}</td>
                    <td data-label={tr('files.trash.colDeletedAt', '删除时间')}>{formatTime(item.deleted_at)}</td>
                    <td class="cell-ops" data-label={tr('files.col.actions', '操作')}>
                      <button type="button" class="btn btn-ghost" onClick={() => void props.c.restoreTrash([item.id])}>
                        {tr('files.trash.restore', '恢复')}
                      </button>
                      <button type="button" class="btn btn-ghost files-del" onClick={() => props.c.openPurge([item.id], false)}>
                        {tr('files.trash.purge', '彻底删除')}
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </Show>
    </Show>
  )
}
