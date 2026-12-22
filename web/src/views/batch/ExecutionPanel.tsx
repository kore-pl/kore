// 第四步：执行进度与逐项结果。
// 进度条带 role=progressbar；结果区是 role=log（逐条追加，读屏可播报）。
// 失败不中断整批，结束后可「仅重试失败项」。
import { For, Show, createMemo } from 'solid-js'
import { tt } from './copy'
import type { BatchOp, BatchResult, Phase, Progress } from './types'

interface ExecutionPanelProps {
  phase: Phase
  progress: Progress
  results: BatchResult[]
  op: BatchOp | null
  failedCount: number
  onAgain: () => void
  onRetryFailed: () => void
}

export default function ExecutionPanel(props: ExecutionPanelProps) {
  const percent = createMemo(() => {
    const { done, total } = props.progress
    if (!total) return 0
    return Math.min(100, Math.round((done / total) * 100))
  })
  const running = () => props.phase === 'running'

  return (
    <section class="batch-panel" aria-labelledby="batch-exec">
      <header class="batch-panel-head">
        <div class="batch-panel-heading">
          <h2 class="batch-panel-title" id="batch-exec">
            {running() ? tt('runningTitle', '第四步 · 正在执行') : tt('resultTitle', '执行结果')}
          </h2>
          <p class="batch-panel-sub">
            {running()
              ? tt('runningHint', '正在逐条执行，请勿关闭页面；离开本页会中止后续条目。')
              : tt('resultHint', '逐条结果如下，失败项可单独重试。')}
          </p>
        </div>
        <Show when={props.op}>{(op) => <span class="chip">{op().label()}</span>}</Show>
      </header>

      <div class="batch-stats" role="group" aria-label={tt('stats.aria', '执行统计')}>
        <div class="batch-stat is-ok">
          <span class="batch-stat-value">{props.progress.ok}</span>
          <span class="batch-stat-label">{tt('ok', '成功')}</span>
        </div>
        <div class="batch-stat is-fail">
          <span class="batch-stat-value">{props.progress.fail}</span>
          <span class="batch-stat-label">{tt('fail', '失败')}</span>
        </div>
        <div class="batch-stat">
          <span class="batch-stat-value">{props.progress.total}</span>
          <span class="batch-stat-label">{tt('total', '总计')}</span>
        </div>
      </div>

      <div
        class={['batch-progress', { 'is-done': !running() }]}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent()}
        aria-label={tt('progress.aria', '批量执行进度')}
      >
        <div class="batch-progress-fill" style={{ width: `${percent()}%` }} />
      </div>

      <p class="batch-run-line">
        {running()
          ? tt('processing', '正在处理 {i}/{total}：{name}', {
              i: Math.min(props.progress.done + 1, props.progress.total),
              total: props.progress.total,
              name: props.progress.current,
            })
          : tt('done', '完成：成功 {ok} 项 / 失败 {fail} 项 / 共 {total} 项', {
              ok: props.progress.ok,
              fail: props.progress.fail,
              total: props.progress.total,
            })}
      </p>

      {/* aria-busy 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。 */}
      <div
        class="batch-results"
        role="log"
        aria-live="polite"
        aria-busy={running() ? 'true' : 'false'}
        aria-label={tt('results.aria', '逐项结果')}
      >
        <For each={props.results}>
          {(result) => (
            <div class={['batch-result', result.ok ? 'is-ok' : 'is-fail']}>
              <span class="batch-badge">{result.ok ? tt('ok', '成功') : tt('fail', '失败')}</span>
              <span class="batch-result-body">
                <span class="batch-result-name">{result.name}</span>
                <Show when={result.detail}>
                  <span class="batch-result-detail">{result.detail}</span>
                </Show>
              </span>
            </div>
          )}
        </For>
      </div>

      <Show when={!running()}>
        <div class="batch-actions">
          <button type="button" class="btn" onClick={() => props.onAgain()}>
            {tt('again', '再做一批')}
          </button>
          <Show when={props.failedCount > 0}>
            <button type="button" class="btn btn-primary" onClick={() => props.onRetryFailed()}>
              {tt('retryFailed', '仅重试失败项（{n}）', { n: props.failedCount })}
            </button>
          </Show>
        </div>
      </Show>
    </section>
  )
}
