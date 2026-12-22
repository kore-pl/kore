// 搜索结果：路径 / 大小 / 命中行，关键词用 <mark> 高亮（不拼 innerHTML）。
// 旧 web/files.js 的 paintSearchResults（:769-814）对应；手机端不做 JS 截断，
// 交给 CSS 折行/钳制（conventions §8 禁止 JS 读宽度做布局分支）。
import { For, Show, createMemo } from 'solid-js'
import { EmptyState, Loading } from '../../components'
import { formatBytes } from '../../utils/format'
import { tr } from './api'
import type { FilesController } from './useFiles'

interface MarkPart {
  text: string
  hit: boolean
}

/** 把命中关键词切成文本 / 高亮片段（大小写不敏感，保留原文大小写）。 */
function Marked(props: { text: string; query: string }) {
  const parts = createMemo<MarkPart[]>(() => {
    const value = props.text ?? ''
    const query = props.query ?? ''
    if (!query) return [{ text: value, hit: false }]
    const lower = value.toLowerCase()
    const target = query.toLowerCase()
    const out: MarkPart[] = []
    let at = 0
    let index = lower.indexOf(target, at)
    while (index >= 0) {
      if (index > at) out.push({ text: value.slice(at, index), hit: false })
      out.push({ text: value.slice(index, index + query.length), hit: true })
      at = index + query.length
      index = lower.indexOf(target, at)
    }
    out.push({ text: value.slice(at), hit: false })
    return out
  })

  return (
    <For each={parts()}>
      {(part) => (
        <Show when={part.hit} fallback={<>{part.text}</>}>
          <mark class="files-mark">{part.text}</mark>
        </Show>
      )}
    </For>
  )
}

export default function SearchResults(props: { c: FilesController }) {
  const result = () => props.c.searchResult()
  const entries = () => result()?.entries ?? []
  const query = () => props.c.searchQuery().trim()

  return (
    <Show when={result()} fallback={<Loading inline label={tr('files.search.waiting', '等待搜索')} />}>
      <Show
        when={entries().length > 0}
        fallback={
          <EmptyState
            title={tr('files.search.emptyTitle', '没有找到匹配项')}
            description={tr(
              'files.search.emptyText',
              '换个关键词，或切换「按文件名 / 按内容」；内容搜索会跳过二进制与超过 1 MiB 的文件。',
            )}
            actionText={tr('files.search.clearEmpty', '清空搜索')}
            onAction={() => props.c.clearSearch()}
          />
        }
      >
        <table class="files-table files-table-modern files-search-table">
          <caption class="files-visually-hidden">{tr('files.search.caption', '搜索结果')}</caption>
          <thead>
            <tr>
              <th scope="col">{tr('files.search.colPath', '路径')}</th>
              <th scope="col">{tr('files.col.size', '大小')}</th>
              <th scope="col">{tr('files.search.colHit', '命中')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={entries()}>
              {(entry) => (
                <tr
                  class="files-row"
                  tabindex="0"
                  onClick={() => props.c.openSearchHit(entry)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      props.c.openSearchHit(entry)
                    }
                  }}
                >
                  <td class="files-name" data-label={tr('files.search.colPath', '路径')}>
                    <span class="files-kind" aria-hidden="true">
                      {entry.is_dir ? tr('files.kind.dir', '目录') : tr('files.kind.file', '文件')}
                    </span>
                    <span class="files-name-text">
                      <Marked text={entry.path} query={query()} />
                    </span>
                  </td>
                  <td data-label={tr('files.col.size', '大小')}>{entry.is_dir ? '—' : formatBytes(entry.size)}</td>
                  <td data-label={tr('files.search.colHit', '命中')}>
                    <Show
                      when={entry.line > 0}
                      fallback={<span class="muted">{tr('files.search.nameMatch', '文件名匹配')}</span>}
                    >
                      <span class="muted">{tr('files.search.line', '第 {line} 行 ', { line: entry.line })}</span>
                      <span class="files-hit-preview">
                        <Marked text={entry.preview} query={query()} />
                      </span>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
        <p class="files-table-foot muted">
          {tr('files.search.countMatch', '{n} 项匹配', { n: entries().length })} ·{' '}
          {tr('files.search.scannedFoot', '扫描 {scanned} 项，跳过 {skipped} 项', {
            scanned: result()?.scanned ?? 0,
            skipped: result()?.skipped ?? 0,
          })}
          <Show when={result()?.truncated}>
            {' '}
            · {tr('files.search.truncatedFoot', '结果过多已截断，进入子目录或换更精确的关键词')}
          </Show>
        </p>
      </Show>
    </Show>
  )
}
