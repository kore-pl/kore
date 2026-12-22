// 基线版本：当前与历史快照列表 + 「恢复到此版本」入口。
// 契约：integrity.baseline.list { baselines[], count, keep, roots[] }。
import { For, Show } from 'solid-js'
import { fmtBytes, fmtTime, idLabel } from './format'
import type { BaselineListItem } from './types'
import { Chip, Notice, Section } from './ui'

interface BaselinesPanelProps {
  baselines: BaselineListItem[]
  keep: number
  error: string
  loading: boolean
  onRefresh: () => void
  onNewBaseline: () => void
  onRestore: (item: BaselineListItem) => void
}

export default function BaselinesPanel(props: BaselinesPanelProps) {
  return (
    <Section
      title="基线版本"
      description="每次新建基线都会把上一份归档进历史；可随时切回。"
      aside={
        <>
          <button type="button" class="btn btn-ghost" onClick={() => props.onRefresh()}>
            刷新
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.onNewBaseline()}>
            新建基线
          </button>
        </>
      }
    >
      <Show when={props.error}>
        <Notice tone="warn" title="基线列表读取失败">
          <p>{props.error}</p>
          <button type="button" class="btn" onClick={() => props.onRefresh()}>
            重试
          </button>
        </Notice>
      </Show>

      <Show when={!props.error && props.loading && props.baselines.length === 0}>
        <p class="int-hint">正在读取基线版本…</p>
      </Show>

      <Show when={!props.error && !props.loading && props.baselines.length === 0}>
        <div class="int-changes-empty">
          <p class="int-empty-title">还没有任何基线版本</p>
          <p class="int-hint">建立一次基线后，这里会按时间列出每个版本；定时扫描需要一个当前基线。</p>
          <button type="button" class="btn btn-primary" onClick={() => props.onNewBaseline()}>
            建立基线
          </button>
        </div>
      </Show>

      <Show when={props.baselines.length > 0}>
        <div class="int-table-wrap">
          <table class="int-table int-baselines-table">
            <thead>
              <tr>
                <th scope="col">版本</th>
                <th scope="col">建立时间</th>
                <th scope="col">文件</th>
                <th scope="col">体积</th>
                <th scope="col">上次扫描</th>
                <th scope="col">状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.baselines}>
                {(item) => (
                  <tr class={['int-row', { 'int-row-current': item.current }]}>
                    <td class="int-mono" data-label="版本">
                      <span title={item.id}>{idLabel(item.id)}</span>
                      <Show when={item.current}>
                        <Chip tone="ok" label="当前" />
                      </Show>
                    </td>
                    <td data-label="建立时间">{fmtTime(item.created_at)}</td>
                    <td data-label="文件">
                      {item.entries || 0} 个
                      <Show when={item.roots && item.roots.length > 0}>
                        <span class="int-scope-inline" title={(item.roots ?? []).join('、')}>
                          {item.roots?.length} 路径
                        </span>
                      </Show>
                    </td>
                    <td data-label="体积">{fmtBytes(item.total_bytes)}</td>
                    <td data-label="上次扫描">{item.last_check_at ? fmtTime(item.last_check_at) : '从未'}</td>
                    <td data-label="状态">
                      <Chip
                        tone={item.last_check_ok === true ? 'ok' : item.last_check_ok === false ? 'fail' : 'na'}
                        label={
                          item.last_check_ok === true ? '通过' : item.last_check_ok === false ? '有改动' : '未扫描'
                        }
                      />
                      <Show when={item.note}>
                        <span class="int-muted int-note-inline" title={item.note}>
                          {item.note}
                        </span>
                      </Show>
                    </td>
                    <td data-label="操作">
                      <Show
                        when={!item.current}
                        fallback={<span class="int-muted">定时扫描使用此版本</span>}
                      >
                        <button type="button" class="btn btn-ghost int-mini" onClick={() => props.onRestore(item)}>
                          恢复到此版本
                        </button>
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
        <Show when={props.keep > 0}>
          <p class="int-hint">最多保留 {props.keep} 个版本；当前版本参与定时扫描。</p>
        </Show>
        <p class="int-hint">
          版本 id 是基线快照的稳定标识；恢复只切换「基线记录」，不会改动磁盘上的文件。
        </p>
      </Show>
    </Section>
  )
}
