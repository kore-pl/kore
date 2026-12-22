// 扫描历史：插件记录（status.scan_history，只存汇总计数）与本页明细双源对齐。
// 只有本浏览器存过明细的那一次才能「看明细」；不能假装能跳。
import { For, Show } from 'solid-js'
import { fmtTime, fmtTimeSec, idLabel } from './format'
import type { HistoryRun, StatusResult } from './types'
import { Chip, Mono, Section } from './ui'

interface HistoryItem {
  at: string
  ok: boolean
  added: number
  modified: number
  removed: number
  unchanged: number
  skipped: number
  truncated: boolean
  baseline: string
  source: 'plugin' | 'local'
}

interface HistoryPanelProps {
  status: StatusResult | null
  history: HistoryRun[]
  pinAt: string
  busy: boolean
  onScan: () => void
  onPin: (at: string) => void
}

export default function HistoryPanel(props: HistoryPanelProps) {
  const items = (): HistoryItem[] => {
    const backend = props.status?.scan_history
    if (Array.isArray(backend) && backend.length > 0) {
      return backend.map((rec) => ({
        at: rec.checked_at || '',
        ok: !!rec.ok,
        added: rec.added || 0,
        modified: rec.modified || 0,
        removed: rec.removed || 0,
        unchanged: rec.unchanged || 0,
        skipped: rec.skipped || 0,
        truncated: !!rec.truncated,
        baseline: rec.baseline_id || '',
        source: 'plugin' as const,
      }))
    }
    // 旧插件 / 还没扫描：回退到本页记录，并如实标注来源。
    return props.history.map((run) => ({
      at: run.at,
      ok: !!run.ok,
      added: run.summary.added || 0,
      modified: run.summary.modified || 0,
      removed: run.summary.removed || 0,
      unchanged: run.summary.unchanged || run.unchanged || 0,
      skipped: run.summary.skipped || 0,
      truncated: !!run.truncated,
      baseline: run.baseline_id || '',
      source: 'local' as const,
    }))
  }

  const localRunAt = (at: string): HistoryRun | null =>
    props.history.find((run) => run.at === at) ?? null

  return (
    <Section
      title="扫描历史"
      description="最近 20 次扫描的时刻、结论与计数。"
      aside={
        <button type="button" class="btn btn-ghost" onClick={() => props.onScan()} disabled={props.busy}>
          {props.busy ? '正在扫描…' : '立即扫描'}
        </button>
      }
    >
      <Show
        when={items().length > 0}
        fallback={
          <div class="int-history-empty">
            <p class="int-empty-title">还没有扫描历史</p>
            <p class="int-hint">
              点「立即扫描」比对一次当前文件与基线；之后这里会按时间列出最近 20 次扫描的结论与计数（由插件记录，换浏览器也在）。
            </p>
            <button type="button" class="btn btn-primary" onClick={() => props.onScan()} disabled={props.busy}>
              {props.busy ? '正在扫描…' : '立即扫描'}
            </button>
          </div>
        }
      >
        <p class="int-hint">
          {items()[0]?.source === 'plugin'
            ? `最近 ${items().length} 次扫描（插件记录：只存汇总计数，落盘上界约 4 KiB）；逐文件明细只在本浏览器存过的那几次能「看明细」。`
            : `插件没有返回扫描历史（0.6.0 之前的版本），下面是本浏览器记录的最近 ${items().length} 次扫描——换浏览器或清缓存后就没了，升级插件后改为由插件记录。`}
        </p>
        <div class="int-table-wrap">
          <table class="int-table int-history-table">
            <thead>
              <tr>
                <th scope="col">扫描时间</th>
                <th scope="col">结论</th>
                <th scope="col">新增</th>
                <th scope="col">修改</th>
                <th scope="col">删除</th>
                <th scope="col">未变化</th>
                <th scope="col">基线</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <For each={items()}>
                {(item, index) => {
                  const prev = () => (index() > 0 ? items()[index() - 1] : null)
                  const sameMinute = () => !!prev() && fmtTime(prev()?.at) === fmtTime(item.at)
                  const detail = () => localRunAt(item.at)
                  const pinned = () => props.pinAt === item.at
                  return (
                    <tr class={['int-row', { 'int-row-pin': pinned() }]}>
                      <td data-label="扫描时间">{sameMinute() ? fmtTimeSec(item.at) : fmtTime(item.at)}</td>
                      <td data-label="结论">
                        <Chip tone={item.ok ? 'ok' : 'fail'} label={item.ok ? '无改动' : '有改动'} />
                        <Show when={item.truncated}>
                          <Chip tone="warn" label="已截断" detail="结果被条目上限截断，结论可能不完整" />
                        </Show>
                      </td>
                      <td class="int-num" data-label="新增">{item.added}</td>
                      <td class="int-num" data-label="修改">{item.modified}</td>
                      <td class="int-num" data-label="删除">{item.removed}</td>
                      <td class="int-num" data-label="未变化">{item.unchanged}</td>
                      <td data-label="基线">
                        <Mono>{idLabel(item.baseline) || '—'}</Mono>
                      </td>
                      <td data-label="操作">
                        <button
                          type="button"
                          class="btn btn-ghost int-mini"
                          disabled={!detail()}
                          title={
                            detail()
                              ? undefined
                              : '这次扫描的逐文件明细不在本浏览器（可能在另一台设备，或已被清理）；这里只有汇总计数。'
                          }
                          onClick={() => props.onPin(pinned() ? '' : item.at)}
                        >
                          {pinned() ? '取消锁定' : '看明细'}
                        </button>
                      </td>
                    </tr>
                  )
                }}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </Section>
  )
}
