// 命中记录与「立即扫描」：扫描是一次性动作（读 logs.tail 最近 200 行 → POST /scan），
// 不在前端起跟随循环（G-19）。命中片段由服务端脱敏，这里只作文本渲染。
import { For, Show } from 'solid-js'
import EmptyState from '../../components/EmptyState'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { fmtTime } from './api'
import type { LogAlertHit } from './api'

const COLUMNS: TableColumn<LogAlertHit>[] = [
  { key: 'at', label: '时间', render: (hit) => <span class="la-time">{fmtTime(hit.at)}</span> },
  {
    key: 'source',
    label: '来源',
    render: (hit) => (
      <span>
        {hit.source} · 第 {hit.line_no} 行
      </span>
    ),
  },
  { key: 'keyword', label: '关键字', render: (hit) => <code class="la-keyword">{hit.keyword}</code> },
  {
    key: 'snippet',
    label: '匹配行片段（已脱敏）',
    render: (hit) => <span class="la-snippet">{hit.snippet}</span>,
  },
]

export interface HitsPanelProps {
  hits: LogAlertHit[]
  sources: string[]
  scanSource: string
  scanBusy: boolean
  /** 上一次扫描的结果摘要。 */
  summary: string
  /** 日志来源读取失败的降级说明（为空表示正常）。 */
  sourcesNote: string
  onSourceChange: (value: string) => void
  onScan: () => void
}

export default function HitsPanel(props: HitsPanelProps) {
  return (
    <section class="panel la-panel" aria-label="命中记录与扫描">
      <div class="panel-head la-hits-head">
        <span class="panel-title">
          最近命中 <span class="la-count">{props.hits.length}</span>
        </span>
        <div class="la-scan">
          <label class="la-scan-label" for="la-scan-source">
            扫描来源
          </label>
          <select
            id="la-scan-source"
            class="field-input la-scan-select"
            value={props.scanSource}
            disabled={props.scanBusy || props.sources.length === 0}
            onChange={(event) => props.onSourceChange(event.currentTarget.value)}
          >
            <Show when={props.sources.length === 0}>
              <option value="">还没有日志来源</option>
            </Show>
            <For each={props.sources}>{(name) => <option value={name}>{name}</option>}</For>
          </select>
          <button
            type="button"
            class="btn btn-primary"
            disabled={props.scanBusy || props.sources.length === 0}
            onClick={() => props.onScan()}
          >
            {props.scanBusy ? '扫描中…' : '立即扫描'}
          </button>
        </div>
      </div>
      <div class="la-panel-body">
        <p class="la-note">
          扫描是一次性动作：只读取所选来源最近 200 行做匹配，不会在后台持续跟随日志。
        </p>
        <Show when={props.sourcesNote}>
          <p class="la-note la-note-warn">{props.sourcesNote}</p>
        </Show>
        <Show when={props.summary}>
          <p class="la-scan-summary" role="status">
            {props.summary}
          </p>
        </Show>
        <Show
          when={props.hits.length > 0}
          fallback={
            <EmptyState
              compact
              title="还没有命中记录"
              description="配置关键字规则后点「立即扫描」；命中行会自动脱敏后出现在这里，并同步进告警中心。"
              actionText={props.sources.length > 0 ? '立即扫描' : '去日志页配置来源'}
              href={props.sources.length > 0 ? undefined : '#/monitor/logs'}
              onAction={() => props.onScan()}
            />
          }
        >
          <Table columns={COLUMNS} rows={props.hits.slice(0, 50)} />
        </Show>
      </div>
    </section>
  )
}
