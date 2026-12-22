// 来源磁盘占用（logs.usage）：谁在吃磁盘一眼看清。
// 每条数值自带单位；超策略红标 + 原因；占比条只作视觉参考，数值以带单位文本为准。
import { For, Show } from 'solid-js'
import { fmtInt, fmtSize, tt } from './api'
import type { UsageResult } from './api'

export interface UsagePanelProps {
  usage: UsageResult | null
  error: string
  onRefresh: () => void
}

export default function UsagePanel(props: UsagePanelProps) {
  const maxBytes = () =>
    (props.usage?.sources ?? []).reduce((max, item) => Math.max(max, item.total_bytes), 0)

  return (
    <section class="logs-usage" aria-label={tt('usage.title', '来源磁盘占用')}>
      <div class="logs-usage-head">
        <span class="logs-usage-title">{tt('usage.title', '来源磁盘占用')}</span>
        <span class="logs-usage-total">
          {props.usage
            ? tt('usage.total', '合计 {size}{over}', {
                size: fmtSize(props.usage.total_bytes),
                over: props.usage.over_count
                  ? ` · ${props.usage.over_count} 个来源超策略`
                  : '',
              })
            : tt('usage.loading', '读取中…')}
        </span>
        <button
          type="button"
          class="btn btn-ghost logs-usage-refresh"
          aria-label={tt('usage.refreshAria', '重新读取各来源磁盘占用')}
          onClick={() => props.onRefresh()}
        >
          {tt('usage.refresh', '刷新占用')}
        </button>
      </div>

      <Show when={props.error}>
        <p class="logs-usage-note">{props.error}</p>
      </Show>

      <Show
        when={props.usage && props.usage.sources.length > 0}
        fallback={
          <p class="logs-usage-note">
            {props.usage
              ? tt('usage.empty', '暂无占用数据（配置日志来源后显示）')
              : tt('usage.loadingSources', '正在读取各来源占用…')}
          </p>
        }
      >
        <div class="logs-usage-rows">
          <For each={props.usage!.sources}>
            {(item) => (
              <div class="logs-usage-row">
                <div class="logs-usage-line">
                  <span class="logs-usage-name">{item.source}</span>
                  <span class="logs-usage-val">{fmtSize(item.total_bytes)}</span>
                  <Show when={item.over_policy}>
                    <span class="logs-usage-badge">{tt('usage.over', '超策略')}</span>
                  </Show>
                </div>
                <div class="logs-usage-track">
                  <div
                    class={['logs-usage-fill', item.over_policy ? 'is-over' : '']}
                    style={{
                      width: `${
                        maxBytes() > 0 && item.total_bytes > 0
                          ? Math.max(2, (item.total_bytes / maxBytes()) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <div class="logs-usage-note">
                  {tt('usage.parts', '活跃 {active} · 轮转 {rotated} · 轮转文件 {files} 个', {
                    active: fmtSize(item.active_bytes),
                    rotated: fmtSize(item.rotated_bytes),
                    files: fmtInt(item.files),
                  })}
                  {item.policy && item.policy.max_size_mb > 0
                    ? ` · ${tt('usage.limit', '上限 {size}', { size: `${fmtInt(item.policy.max_size_mb)} MB` })}`
                    : ''}
                </div>
                <Show when={item.over_policy && item.reasons.length > 0}>
                  <div class="logs-usage-why">
                    {tt('usage.reasons', '原因：{list}', { list: item.reasons.join('、') })}
                  </div>
                </Show>
                <Show when={item.note}>
                  <div class="logs-usage-note">{item.note}</div>
                </Show>
              </div>
            )}
          </For>
        </div>
        <Show when={props.usage?.note}>
          <p class="logs-usage-note">
            {props.usage!.note} {tt('usage.noteSuffix', '可用「维护」里的清理功能处理。')}
          </p>
        </Show>
      </Show>
    </section>
  )
}
