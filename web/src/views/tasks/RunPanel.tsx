// 执行结果与日志面板：
// - cron：一次 cron.run（或 runlog 定时记录）的结论 + 关键行 + 折叠的全量输出；
// - sched：内核任务最近一次执行 / 本次立即执行的状态与错误；
// - runs：内核任务执行历史（GET /scheduler/tasks/{id}/runs）。
// 结论先给颜色与一句话，日志只给关键行，全量输出进 <details>，不整屏倾倒。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { Loading } from '../../components'
import type { CronEntry, RunRecord, SchedulerRun, SchedulerTask } from './api'
import { humanDuration, humanTime, keyLines, runVerdict, schedStatus, tt } from './format'

export interface RunPanelState {
  visible: boolean
  kind: 'cron' | 'sched' | 'runs' | ''
  title: string
  index: number | null
  id: string
  record: RunRecord | null
  runs: SchedulerRun[]
  note: string
  loading: boolean
  error: string
}

export function emptyRunPanel(): RunPanelState {
  return { visible: false, kind: '', title: '', index: null, id: '', record: null, runs: [], note: '', loading: false, error: '' }
}

export interface RunPanelProps {
  state: RunPanelState
  cronEntry: CronEntry | null
  schedTask: SchedulerTask | null
  onClose: () => void
  onRetryCron: (entry: CronEntry) => void
  onEditCron: (entry: CronEntry) => void
  onRetrySched: (task: SchedulerTask) => void
  onReloadRuns: (task: SchedulerTask) => void
}

export default function RunPanel(props: RunPanelProps): JSX.Element {
  const record = () => props.state.record

  const verdict = () => {
    const rec = record()
    if (props.state.kind === 'sched') {
      const status = schedStatus(rec?.status ?? '')
      if (rec?.runnerError) return { tone: 'fail' as const, text: tt('run.callFailedText', '没能执行：{e}', { e: rec.runnerError }) }
      return { tone: status.tone, text: tt('run.schedVerdict', '执行{state}', { state: status.text }) }
    }
    return runVerdict(rec)
  }

  const toneColor = () =>
    verdict().tone === 'ok' ? 'var(--kore-success)' : verdict().tone === 'warn' ? 'var(--kore-warning)' : 'var(--kore-danger)'

  const hint = (): string => {
    const rec = record()
    if (props.state.kind === 'sched') {
      if (rec?.runnerError) return tt('run.hintRunner', '下一步：先点「重试」；一直失败就确认目标插件已启动，或让管理员授权后再试。')
      if (verdict().tone === 'ok') return tt('run.hintOk', '这次执行成功，没有需要处理的错误。')
      if (!rec?.error) return tt('run.hintSchedNoError', '内核只保留最近一次执行的状态；点「重试」立即跑一次就能看到本次的错误信息。')
      return tt('run.hintSchedError', '下一步：按错误信息检查插件与参数，然后点「重试」再跑一次。')
    }
    if (verdict().tone === 'ok') return tt('run.hintOk', '这次执行成功，没有需要处理的错误。')
    if (verdict().tone === 'warn') return tt('run.hintWarn', '这次被跳过或错过，不是命令本身出错；下次到点会正常执行。')
    if (rec?.scheduled) {
      return tt('run.hintScheduled', '这是定时执行留下的真实记录。下一步：点「重试」手动再跑一次对照；重复失败就把命令复制到「终端」执行，能看到完整报错。')
    }
    return tt('run.hintFail', '下一步：点「重试」再跑一次；若重复失败，把命令复制到「终端」手动执行，就能看到完整报错。')
  }

  const sourceText = () => {
    const rec = record()
    if (!rec) return ''
    return props.state.kind === 'sched' ? (rec.error ?? '') : rec.output
  }

  const picked = () => keyLines(sourceText())

  return (
    <Show when={props.state.visible}>
      <section class="panel tasks-run-panel" aria-label={tt('run.panelLabel', '执行结果与日志')}>
        <div class="panel-head">
          <span class="panel-title">{tt('run.panelLabel', '执行结果与日志')}</span>
          <button type="button" class="btn btn-ghost" onClick={props.onClose}>
            {tt('run.close', '关闭')}
          </button>
        </div>
        <div class="tasks-run-host">
          <Show when={props.state.title}>
            <p class="tasks-run-title">{props.state.title}</p>
          </Show>

          <Show when={props.state.kind === 'runs'}>
            <Show when={props.state.loading}>
              <Loading label={tt('run.loadingRuns', '正在读取执行历史')} inline />
            </Show>
            <Show when={props.state.error}>
              <div class="tasks-inline-error" role="alert">
                {tt('run.runsError', '执行历史读取失败：{e}', { e: props.state.error })}
              </div>
              <Show when={props.schedTask}>
                {(task) => (
                  <button type="button" class="btn" onClick={() => props.onReloadRuns(task())}>
                    {tt('run.retry', '重试')}
                  </button>
                )}
              </Show>
            </Show>
            <Show when={!props.state.loading && !props.state.error}>
              <Show
                when={props.state.runs.length > 0}
                fallback={
                  <div class="tasks-runs-empty">
                    <p class="tasks-note">
                      {tt('run.runsEmpty', '这条任务还没有执行记录：到点执行，或点「立即执行」先跑一次，之后每次的时间、结果与耗时都会记在这里（最近 100 条）。')}
                    </p>
                    <Show when={props.schedTask}>
                      {(task) => (
                        <button type="button" class="btn btn-primary" onClick={() => props.onRetrySched(task())}>
                          {tt('run.runOnce', '立即执行一次')}
                        </button>
                      )}
                    </Show>
                  </div>
                }
              >
                <div class="kore-table-wrap">
                  <table class="kore-data-table tasks-runs-table">
                    <thead>
                      <tr>
                        <th scope="col">{tt('run.colTime', '时间')}</th>
                        <th scope="col">{tt('run.colStatus', '状态')}</th>
                        <th scope="col">{tt('run.colDuration', '耗时')}</th>
                        <th scope="col">{tt('run.colError', '错误信息')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={props.state.runs}>
                        {(run) => {
                          const status = () => schedStatus(run.status)
                          return (
                            <tr class={{ 'is-abnormal': status().tone === 'fail' }}>
                              <td data-label={tt('run.colTime', '时间')} title={run.started_at}>
                                {humanTime(run.started_at)}
                              </td>
                              <td data-label={tt('run.colStatus', '状态')}>
                                <span class={`tasks-status is-${status().tone}`}>
                                  <span class="tasks-dot" aria-hidden="true" />
                                  {status().short}
                                </span>
                              </td>
                              <td data-label={tt('run.colDuration', '耗时')} class="muted">
                                {humanDuration(run.dur_ms) || '—'}
                              </td>
                              <td data-label={tt('run.colError', '错误信息')} class="tasks-mono tasks-break">
                                {run.error || '—'}
                              </td>
                            </tr>
                          )
                        }}
                      </For>
                    </tbody>
                  </table>
                </div>
                <Show when={props.state.note}>
                  <p class="tasks-note">{props.state.note}</p>
                </Show>
              </Show>
            </Show>
          </Show>

          <Show when={props.state.kind !== 'runs'}>
            <div class="tasks-verdict" role="status" style={{ color: toneColor() }}>
              {verdict().text}
            </div>
            <div class="tasks-run-meta">
              <span>{humanTime(record()?.at)}</span>
              <Show when={props.state.kind === 'cron'}>
                <span>
                  {record()?.exitCode === null || record()?.exitCode === undefined
                    ? tt('run.noExit', '没有退出码')
                    : tt('run.exitCode', '退出码 {c}', { c: String(record()?.exitCode) })}
                </span>
                <span>{tt('run.duration', '耗时 {d}', { d: humanDuration(record()?.durationMs) || '—' })}</span>
                <Show when={record()?.outputBytes}>
                  <span>{tt('run.outputBytes', '输出共 {n} 字节', { n: String(record()?.outputBytes) })}</span>
                </Show>
                <span>{record()?.scheduled ? tt('run.scheduled', '定时执行') : tt('run.manual', '立即执行')}</span>
              </Show>
              <Show when={props.state.kind === 'sched'}>
                <span>{tt('run.duration', '耗时 {d}', { d: humanDuration(record()?.durationMs) || '—' })}</span>
                <Show when={record()?.error}>
                  <span class="tasks-break">{record()?.error}</span>
                </Show>
              </Show>
              <Show when={record()?.command}>
                <span class="tasks-mono tasks-break">{record()?.command}</span>
              </Show>
            </div>
            <p class="tasks-note">{hint()}</p>

            <Show when={props.state.kind === 'cron' || (props.state.kind === 'sched' && sourceText())}>
              <pre class="tasks-output" aria-label={tt('run.keyOutput', '执行输出关键行')}>
                {picked().lines.length > 0 ? picked().lines.join('\n') : tt('run.noOutput', '（这次执行没有输出）')}
              </pre>
              <Show when={picked().hidden > 0}>
                <p class="tasks-note">
                  {tt('run.folded', '共 {total} 行输出，上面只显示关键行（报错行 + 首尾），另有 {hidden} 行已折叠。', {
                    total: String(picked().total),
                    hidden: String(picked().hidden),
                  })}
                </p>
                <details class="tasks-raw">
                  <summary>{tt('run.viewFull', '查看完整输出')}</summary>
                  <pre class="tasks-output" aria-label={tt('run.fullOutput', '完整执行输出')}>
                    {sourceText()}
                  </pre>
                </details>
              </Show>
            </Show>

            <div class="tasks-run-ops">
              <Show when={props.state.kind === 'cron' && props.cronEntry}>
                {(entry) => (
                  <>
                    <button type="button" class="btn btn-primary" onClick={() => props.onRetryCron(entry())}>
                      {tt('run.retry', '重试')}
                    </button>
                    <Show when={!entry().type || entry().type === 'shell'}>
                      <button type="button" class="btn btn-ghost" onClick={() => props.onEditCron(entry())}>
                        {tt('run.edit', '编辑这条任务')}
                      </button>
                    </Show>
                  </>
                )}
              </Show>
              <Show when={props.state.kind === 'sched' && props.schedTask}>
                {(task) => (
                  <button type="button" class="btn btn-primary" onClick={() => props.onRetrySched(task())}>
                    {tt('run.retry', '重试')}
                  </button>
                )}
              </Show>
            </div>
          </Show>
        </div>
      </section>
    </Show>
  )
}
