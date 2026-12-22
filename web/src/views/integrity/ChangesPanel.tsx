// 变更追踪：筛选 + 高危高亮 + 单条接受 / 撤销 + 「恢复…」指引 + CSV 导出。
// 明细来自本页 localStorage 的扫描记录；插件的 scan_history 只有汇总计数。
import { For, Show } from 'solid-js'
import type { AckMap, ChangeRow, Filters, HistoryRun, StatusResult } from './types'
import { ackOf, changeText, KIND_META, runsInRange, visibleRows } from './changes'
import { fmtTime, idLabel } from './format'
import { Chip, Count, Mono, Notice, Section } from './ui'

const RANGES: Array<{ id: Filters['range']; label: string }> = [
  { id: 'latest', label: '最近一次扫描' },
  { id: '1h', label: '最近 1 小时' },
  { id: '24h', label: '最近 24 小时' },
  { id: '7d', label: '最近 7 天' },
  { id: 'all', label: '全部记录' },
]

const KINDS: Array<{ id: Filters['kind']; label: string }> = [
  { id: 'all', label: '全部类型' },
  { id: 'added', label: '只看新增' },
  { id: 'modified', label: '只看修改' },
  { id: 'removed', label: '只看删除' },
]

const MAX_ROWS = 400

interface ChangesPanelProps {
  history: HistoryRun[]
  acks: AckMap
  filters: Filters
  status: StatusResult | null
  busy: boolean
  checkError: string
  checkHint: string
  onFilters: (patch: Partial<Filters>) => void
  onScan: () => void
  onNewBaseline: () => void
  onAck: (row: ChangeRow) => void
  onUnack: (row: ChangeRow) => void
  onRecover: (row: ChangeRow) => void
  onExport: () => void
}

export default function ChangesPanel(props: ChangesPanelProps) {
  const runs = () => runsInRange(props.history, props.filters)
  const rows = () => visibleRows(runs(), props.filters, props.acks)
  const latest = () => runs()[0] ?? null
  const totalOfLatest = () => (latest()?.rows ?? []).length
  const highRows = () => rows().filter((row) => row.high)

  function resetFilters() {
    props.onFilters({ range: 'latest', kind: 'all', high: false, hideAck: false, q: '', pinAt: '' })
  }

  return (
    <Section
      title="变更追踪"
      description="按时间范围回看每次扫描的逐条变更；高危目录单独高亮。"
      aside={
        <>
          <button type="button" class="btn btn-ghost" onClick={() => props.onExport()}>
            导出 CSV
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.onScan()} disabled={props.busy}>
            {props.busy ? '正在扫描…' : '立即扫描'}
          </button>
        </>
      }
    >
      <Show when={props.checkError}>
        <Notice tone="warn" title="扫描未完成">
          <p>
            {props.checkError}
            {props.checkHint ? `（提示：${props.checkHint}）` : ''}
          </p>
          <button type="button" class="btn btn-primary" onClick={() => props.onNewBaseline()}>
            建立基线
          </button>
        </Notice>
      </Show>

      <Show
        when={runs().length > 0}
        fallback={
          <div class="int-changes-empty">
            <p class="int-empty-title">
              {props.filters.range === 'latest' ? '还没有扫描记录' : '这个时间范围内没有扫描记录'}
            </p>
            <p class="int-hint">
              点「立即扫描」比对一次当前文件与基线；结果会按新增 / 修改 / 删除列在这里，高危目录单独高亮。
            </p>
            <div class="int-ops">
              <button type="button" class="btn btn-primary" onClick={() => props.onScan()} disabled={props.busy}>
                {props.busy ? '正在扫描…' : '立即扫描'}
              </button>
              <Show when={!props.status || !props.status.has_baseline}>
                <button type="button" class="btn btn-ghost" onClick={() => props.onNewBaseline()}>
                  先建立基线
                </button>
              </Show>
            </div>
          </div>
        }
      >
        <Show when={props.filters.pinAt}>
          <div class="int-pin-row">
            <Chip tone="na" label={`已锁定 ${fmtTime(props.filters.pinAt)} 这次扫描`} />
            <span class="int-muted">下面只列这一次的逐条变更；换时间范围或点「取消锁定」回到正常筛选。</span>
            <button type="button" class="btn btn-ghost int-mini" onClick={() => props.onFilters({ pinAt: '' })}>
              取消锁定
            </button>
          </div>
        </Show>

        <div class="int-filters">
          <label class="int-filter">
            <span class="int-label">时间范围</span>
            <select
              class="int-input"
              value={props.filters.range}
              onChange={(event) =>
                props.onFilters({ range: event.currentTarget.value as Filters['range'], pinAt: '' })
              }
            >
              <For each={RANGES}>{(item) => <option value={item.id}>{item.label}</option>}</For>
            </select>
          </label>
          <label class="int-filter">
            <span class="int-label">变更类型</span>
            <select
              class="int-input"
              value={props.filters.kind}
              onChange={(event) => props.onFilters({ kind: event.currentTarget.value as Filters['kind'] })}
            >
              <For each={KINDS}>{(item) => <option value={item.id}>{item.label}</option>}</For>
            </select>
          </label>
          <label class="int-filter int-filter-q">
            <span class="int-label">按路径搜索</span>
            <input
              class="int-input"
              type="search"
              placeholder="/etc/nginx/nginx.conf 或 nginx"
              value={props.filters.q}
              onInput={(event) => props.onFilters({ q: event.currentTarget.value.trim().toLowerCase() })}
            />
          </label>
          <div class="int-filter int-filter-flags">
            <label class="int-check">
              <input
                type="checkbox"
                checked={props.filters.high}
                onChange={(event) => props.onFilters({ high: event.currentTarget.checked })}
              />
              <span>只看高危目录</span>
            </label>
            <label class="int-check">
              <input
                type="checkbox"
                checked={props.filters.hideAck}
                onChange={(event) => props.onFilters({ hideAck: event.currentTarget.checked })}
              />
              <span>隐藏已接受</span>
            </label>
          </div>
        </div>

        <Show when={latest()}>
          {(run) => (
            <div class={['int-verdict', run().ok ? 'is-ok' : 'is-fail']}>
              <span class="int-verdict-dot" aria-hidden="true" />
              <span class="int-verdict-text">
                {run().ok
                  ? '未检测到改动'
                  : totalOfLatest()
                    ? `检测到 ${totalOfLatest()} 处改动`
                    : '检测到改动但清单为空'}
              </span>
              <span class="int-verdict-meta">
                最近一次扫描 {fmtTime(run().at)} · 基线 {idLabel(run().baseline_id)}
                {runs().length > 1 ? ` · 当前范围含 ${runs().length} 次扫描` : ''}
              </span>
            </div>
          )}
        </Show>

        <div class="int-counts int-counts-flat">
          <Count label="可见变更" value={rows().length} />
          <Count label="系统关键" value={highRows().filter((row) => row.risk === 'system').length} tone="fail" />
          <Count label="站点与部署" value={highRows().filter((row) => row.risk === 'web').length} tone="warn" />
          <Count label="已接受" value={rows().filter((row) => ackOf(props.acks, row)).length} tone="ok" />
        </div>

        <Show when={rows().length === 0}>
          <div class="int-changes-empty is-small">
            <p class="int-empty-title">当前筛选下没有变更</p>
            <p class="int-hint">可能被筛掉了：换个时间范围 / 类型，或取消「隐藏已接受」「只看高危」。</p>
            <button type="button" class="btn" onClick={resetFilters}>
              清除筛选
            </button>
          </div>
        </Show>

        <Show when={rows().length > 0}>
          <div class="int-table-wrap">
            <table class="int-table int-changes-table">
              <thead>
                <tr>
                  <th scope="col">类型</th>
                  <th scope="col">风险</th>
                  <th scope="col">路径</th>
                  <th scope="col">变化</th>
                  <th scope="col">时间</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                <For each={rows().slice(0, MAX_ROWS)}>
                  {(row) => {
                    const meta = () => KIND_META[row.type] ?? KIND_META.modified
                    const acked = () => ackOf(props.acks, row)
                    return (
                      <tr class={['int-row', { 'int-row-high': row.high, 'int-row-acked': !!acked() }]}>
                        <td data-label="类型">
                          <Chip tone={meta().tone} label={`${meta().sign} ${meta().text}`} />
                        </td>
                        <td data-label="风险">
                          <Chip tone={row.riskTone} label={row.riskLabel} />
                          <Show when={row.severity === 'critical' && row.risk !== 'system'}>
                            <Chip tone="fail" label="系统级" />
                          </Show>
                        </td>
                        <td class="int-path" data-label="路径">
                          <Mono class="int-path-code">{row.path}</Mono>
                          <Show when={acked()}>
                            <Chip tone="ok" label="已接受" detail={`接受于 ${fmtTime(acked()?.at)}`} />
                          </Show>
                        </td>
                        <td class="int-chg-cell" data-label="变化">
                          <span class="int-chg-text">{changeText(row)}</span>
                        </td>
                        <td class="int-time" data-label="时间">
                          <span class="int-muted">{fmtTime(row.at)}</span>
                        </td>
                        <td class="int-actions" data-label="操作">
                          <Show
                            when={acked()}
                            fallback={
                              <>
                                <button type="button" class="btn int-mini" onClick={() => props.onAck(row)}>
                                  接受
                                </button>
                                <button type="button" class="btn btn-ghost int-mini" onClick={() => props.onRecover(row)}>
                                  恢复…
                                </button>
                              </>
                            }
                          >
                            <button type="button" class="btn btn-ghost int-mini" onClick={() => props.onUnack(row)}>
                              撤销接受
                            </button>
                          </Show>
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </div>
          <Show when={rows().length > MAX_ROWS}>
            <p class="int-hint">
              还有 {rows().length - MAX_ROWS} 条未显示（表格最多列 {MAX_ROWS} 条）；用筛选或缩小时间范围查看，导出的 CSV 包含全部可见行。
            </p>
          </Show>
          <p class="int-hint">
            「接受」只是本页标记，不会改基线；要让变更进入基线，请点概览里的「新建基线」。删除与修改类变更点「恢复…」会给出恢复步骤，并能当场校验是否恢复成功。
          </p>
        </Show>
      </Show>
    </Section>
  )
}
