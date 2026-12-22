// 日志内容区：行渲染（级别色条 + 搜索命中高亮 + 行号）、截断提示与底部口径。
// 安全口径：日志正文一律走 JSX 文本节点，不拼 HTML，界面只显示来源名与文件名。
import { For, Show } from 'solid-js'
import { highlightSegments, levelOf, tt } from './api'
import type { SearchMatch, TailLine } from './api'
import type { LogsController } from './useLogs'

interface LineItem {
  text: string
  level?: string
  truncated?: boolean
  line_no?: number
}

function LogLine(props: { item: LineItem; lineNo?: number; query: string }) {
  const level = () => levelOf(props.item)
  const segments = () =>
    props.query ? highlightSegments(props.item.text, props.query) : [{ text: props.item.text, mark: false }]
  return (
    <div class={['logs-line', level() ? `lv-${level()}` : '']}>
      <Show when={props.lineNo !== undefined && props.lineNo !== null}>
        <span class="logs-no" aria-hidden="true">
          {props.lineNo}
        </span>
      </Show>
      <For each={segments()}>
        {(seg) => (seg.mark ? <mark>{seg.text}</mark> : <>{seg.text}</>)}
      </For>
      <Show when={props.item.truncated}>
        <span class="logs-line-cut" title={tt('stream.lineTruncated', '单行超过 8 KiB，已截断')}>
          {' '}
          …
        </span>
      </Show>
    </div>
  )
}

export default function LogStream(props: { c: LogsController }) {
  const c = props.c
  const searching = () => c.mode() === 'search'

  return (
    <div class="logs-stream">
      <div class="logs-notices" aria-live="polite">
        <Show when={c.error()}>
          <div class="logs-error" role="alert">
            {c.error()}
          </div>
        </Show>
        <Show when={c.notice()}>
          <div class="logs-notice is-ok" role="status">
            {c.notice()}
          </div>
        </Show>
        <Show when={c.truncated()}>
          <div class="logs-notice">
            {searching()
              ? tt('stream.truncatedSearch', '命中超过上限，仅显示前 {count} 行', { count: c.count() })
              : tt('stream.truncatedTail', '结果已截断（扫描上限 64 MiB）')}
          </div>
        </Show>
        <Show when={c.lineTruncated()}>
          <div class="logs-notice">{tt('stream.lineTruncated', '部分超长行已截断（单行上限 8 KiB）')}</div>
        </Show>
      </div>

      <div class="logs-out" role="log" aria-label={tt('stream.label', '日志行')} tabindex="0">
        <Show
          when={searching()}
          fallback={
            <Show
              when={c.filteredTail().length > 0}
              fallback={
                <div class="logs-line is-hint">
                  {c.entries().length
                    ? tt('stream.noTailFiltered', '当前级别筛选下无日志行')
                    : c.busy()
                      ? tt('stream.loading', '正在读取日志…')
                      : tt('stream.noTail', '暂无日志行')}
                </div>
              }
            >
              <For each={c.filteredTail()}>{(item: TailLine) => <LogLine item={item} query="" />}</For>
            </Show>
          }
        >
          <Show
            when={c.filteredMatches().length > 0}
            fallback={
              <div class="logs-line is-hint">
                {c.matches().length
                  ? tt('stream.noMatchFiltered', '当前级别筛选下无命中行')
                  : tt('stream.noMatch', '无命中行')}
              </div>
            }
          >
            <For each={c.filteredMatches()}>
              {(item: SearchMatch) => <LogLine item={item} lineNo={item.line_no} query={c.query()} />}
            </For>
          </Show>
        </Show>
      </div>

      <div class="logs-foot muted" aria-live="polite">
        <Show when={!c.busy()} fallback={<span>{tt('stream.busy', '读取中…')}</span>}>
          <Show
            when={searching()}
            fallback={
              <span>
                {tt('stream.footTail', '显示 {count} 行', { count: c.count() })}
                {c.follow() ? ` · 跟随中（每 3s，游标增量）` : ''}
                {` · 扫描 ${c.scanned().toLocaleString('zh-CN')} B`}
              </span>
            }
          >
            <span>
              {tt('stream.footSearch', '命中 {total} 行 / 共 {lines} 行', {
                total: c.total().toLocaleString('zh-CN'),
                lines: c.totalLinesText(),
              })}
              {` · 扫描 ${c.scanned().toLocaleString('zh-CN')} B`}
            </span>
          </Show>
        </Show>
      </div>
    </div>
  )
}
