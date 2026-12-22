// 任务 / 历史：上传、部署、升级的步骤时间线（app-deploy.jobs）。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading, StatusDot } from '../../components'
import type { StatusTone } from '../../components'
import { actionText, fmtTime, jobStatusText, tt } from './api'
import type { JobsSection } from './useJobs'

function jobTone(status: string): StatusTone {
  if (status === 'succeeded') return 'ok'
  if (status === 'failed') return 'fail'
  return 'warn'
}

export default function JobsPanel(props: { jobs: JobsSection }) {
  const state = () => props.jobs.state
  return (
    <section class="panel adp-panel" aria-label={tt('jobs.title', '任务 / 历史')}>
      <div class="panel-head">
        <span class="panel-title">{tt('jobs.title', '任务 / 历史')}</span>
        <span class="panel-meta">
          {tt('jobs.sub', '上传、部署、升级的每一步时间线')}
          <button
            type="button"
            class="btn btn-ghost adp-mini-btn"
            disabled={state().loading}
            onClick={() => void props.jobs.reload()}
          >
            {state().loading ? tt('common.refreshing', '刷新中…') : tt('jobs.refresh', '刷新任务')}
          </button>
        </span>
      </div>
      <Show
        when={state().error}
        fallback={
          <Show
            when={state().loaded}
            fallback={<Loading label={tt('jobs.loading', '正在读取任务记录')} minHeight="90px" />}
          >
            <Show
              when={state().jobs.length}
              fallback={
                <EmptyState
                  title={tt('jobs.empty.title', '还没有部署任务')}
                  description={tt(
                    'jobs.empty.desc',
                    '上传或升级一次应用就会在这里出现时间线；没有记录通常说明还没做过部署。',
                  )}
                  actionText={tt('jobs.empty.action', '刷新任务记录')}
                  onAction={() => void props.jobs.reload()}
                />
              }
            >
              <div class="adp-jobs">
                <For each={state().jobs}>
                  {(job) => (
                    <article class="adp-job">
                      <div class="adp-job-head">
                        <StatusDot
                          tone={jobTone(job.status)}
                          label={`${actionText(job.action)} · ${jobStatusText(job.status)}`}
                        />
                        <span class="mono">{job.name || ''}</span>
                        <span class="muted">{fmtTime(job.started_at || job.finished_at)}</span>
                      </div>
                      <Show when={job.steps?.length}>
                        <div class="adp-steps">
                          <For each={job.steps}>
                            {(step, index) => (
                              <>
                                <Show when={index() > 0}>
                                  <span class="adp-step-arrow" aria-hidden="true">
                                    →
                                  </span>
                                </Show>
                                <span
                                  class={[
                                    'adp-step',
                                    step.status === 'succeeded'
                                      ? 'is-ok'
                                      : step.status === 'failed'
                                        ? 'is-fail'
                                        : 'is-run',
                                  ]}
                                >
                                  {step.name || '步骤'}
                                  {step.status === 'succeeded' ? ' ✓' : step.status === 'failed' ? ' ✗' : ' …'}
                                </span>
                              </>
                            )}
                          </For>
                        </div>
                      </Show>
                      <Show when={job.error}>
                        <p class="adp-job-error">
                          {tt('jobs.failedReason', '失败原因：{error}', { error: job.error ?? '' })}
                        </p>
                      </Show>
                    </article>
                  )}
                </For>
              </div>
            </Show>
          </Show>
        }
      >
        <ErrorState
          title={tt('jobs.error.title', '任务记录读取失败')}
          message={state().error}
          hint={tt('jobs.error.hint', '点重试再读一次；反复失败请确认应用部署插件已启用。')}
          code={state().errorCode}
          onRetry={() => void props.jobs.reload()}
        />
      </Show>
    </section>
  )
}
