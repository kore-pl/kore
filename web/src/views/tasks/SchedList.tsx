// 内核定时任务列表（ADR-0019）：插件型任务建在这里，必须在本页可见 / 可重试 / 可改计划。
// 契约：GET/POST /api/v1/scheduler/tasks、PUT/DELETE {id}、POST {id}/run、GET {id}/runs。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { EmptyState, Loading } from '../../components'
import type { SchedulerTask } from './api'
import { humanTime, schedAbnormal, schedName, schedSchedule, schedStatus, tt } from './format'

export interface SchedListProps {
  tasks: SchedulerTask[]
  loading: boolean
  error: string
  onRefresh: () => void
  onCreate: () => void
  onRun: (task: SchedulerTask) => void
  onRuns: (task: SchedulerTask) => void
  onEdit: (task: SchedulerTask) => void
  onLog: (task: SchedulerTask) => void
  onDelete: (task: SchedulerTask) => void
}

export default function SchedList(props: SchedListProps): JSX.Element {
  const abnormalCount = () => props.tasks.filter((task) => schedAbnormal(task)).length

  return (
    <section class="panel tasks-sched-panel" aria-label={tt('sched.label', '内核定时任务')}>
      <div class="panel-head">
        <span class="panel-title">{tt('sched.title', '内核定时任务')}</span>
        <span class="panel-meta">
          {props.loading
            ? tt('sched.loading', '读取中…')
            : props.error
              ? tt('sched.loadFailed', '读取失败')
              : tt('sched.meta', '共 {n} 条{extra}', {
                  n: String(props.tasks.length),
                  extra: abnormalCount() ? tt('sched.metaBad', ' · {n} 条最近执行失败', { n: String(abnormalCount()) }) : '',
                })}
        </span>
        <button type="button" class="btn btn-ghost" onClick={props.onRefresh} disabled={props.loading}>
          {tt('sched.refresh', '刷新')}
        </button>
        <button type="button" class="btn btn-ghost" onClick={props.onCreate}>
          {tt('sched.create', '新建插件任务')}
        </button>
      </div>

      <div class="tasks-sched-host">
        <Show when={props.loading && props.tasks.length === 0}>
          <Loading label={tt('sched.loadingLabel', '正在读取内核定时任务')} />
        </Show>

        <Show when={props.error}>
          <div class="tasks-callout is-error" role="alert">
            <div class="tasks-callout-title">{tt('sched.errorTitle', '内核定时任务读不出来')}</div>
            <p class="tasks-callout-text">{props.error}</p>
            <button type="button" class="btn" onClick={props.onRefresh}>
              {tt('sched.retry', '重试读取')}
            </button>
          </div>
        </Show>

        <Show when={!props.error && !props.loading && props.tasks.length === 0}>
          <EmptyState
            title={tt('sched.emptyTitle', '还没有内核定时任务')}
            description={tt('sched.emptyDesc', '插件任务（备份、证书续期、审计清理等）由内核调度，不写系统 crontab。')}
            actionText={tt('sched.emptyAction', '建一条插件任务')}
            onAction={props.onCreate}
          />
        </Show>

        <Show when={props.tasks.length > 0}>
          <div class="kore-table-wrap">
            <table class="kore-data-table tasks-table tasks-sched-table">
              <thead>
                <tr>
                  <th scope="col">{tt('sched.colName', '名称')}</th>
                  <th scope="col">{tt('sched.colMethod', '插件方法')}</th>
                  <th scope="col">{tt('sched.colPlan', '计划')}</th>
                  <th scope="col">{tt('sched.colNext', '下次执行')}</th>
                  <th scope="col">{tt('sched.colLast', '最近执行')}</th>
                  <th scope="col">{tt('sched.colOps', '操作')}</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.tasks}>
                  {(task) => {
                    const status = () => schedStatus(task.last_result ?? '')
                    return (
                      <tr class={{ 'is-abnormal': schedAbnormal(task), 'is-disabled': task.enabled === false }}>
                        <td data-label={tt('sched.colName', '名称')}>
                          <div class="tasks-name-cell">
                            <span class="tasks-name">{schedName(task)}</span>
                            <Show when={task.enabled === false}>
                              <span class="tasks-status is-na">
                                <span class="tasks-dot" aria-hidden="true" />
                                {tt('sched.disabled', '已停用')}
                              </span>
                            </Show>
                            <Show when={task.plugin === 'kore'}>
                              <span class="tasks-tag">{tt('sched.builtin', '内核内置')}</span>
                            </Show>
                          </div>
                        </td>
                        <td data-label={tt('sched.colMethod', '插件方法')} class="tasks-mono muted">
                          {task.plugin}.{task.method}
                        </td>
                        <td data-label={tt('sched.colPlan', '计划')}>
                          <div>{schedSchedule(task)}</div>
                          <Show when={task.schedule}>
                            <span class="tasks-mono muted">{task.schedule}</span>
                          </Show>
                        </td>
                        <td data-label={tt('sched.colNext', '下次执行')} title={task.next_run_at}>
                          {task.next_run_at ? humanTime(task.next_run_at) : '—'}
                        </td>
                        <td data-label={tt('sched.colLast', '最近执行')}>
                          <Show
                            when={task.last_result}
                            fallback={<span class="muted">{tt('sched.never', '还没执行过')}</span>}
                          >
                            <div class="tasks-run-cell">
                              <span class={`tasks-status is-${status().tone}`}>
                                <span class="tasks-dot" aria-hidden="true" />
                                {status().short}
                              </span>
                              <Show when={task.last_run_at}>
                                <span class="tasks-time" title={task.last_run_at}>
                                  {humanTime(task.last_run_at)}
                                </span>
                              </Show>
                              <Show when={task.missed_count > 0}>
                                <span
                                  class="tasks-tag"
                                  title={tt('sched.missedTitle', '停机期间错过的执行不补跑，到下一个时间点再执行')}
                                >
                                  {tt('sched.missedCount', '错过 {n} 次', { n: String(task.missed_count) })}
                                </span>
                              </Show>
                            </div>
                          </Show>
                        </td>
                        <td data-label={tt('sched.colOps', '操作')} class="tasks-ops">
                          <button type="button" class="btn" onClick={() => props.onRun(task)}>
                            {schedAbnormal(task) ? tt('sched.retry', '重试') : tt('sched.run', '立即执行')}
                          </button>
                          <button type="button" class="btn btn-ghost" onClick={() => props.onRuns(task)}>
                            {tt('sched.runs', '执行历史')}
                          </button>
                          <button
                            type="button"
                            class="btn"
                            disabled={task.plugin === 'kore'}
                            title={
                              task.plugin === 'kore'
                                ? tt('sched.builtinEditTitle', '系统自带任务的计划由内核配置管理，请改对应配置项后重启，不能在这里直接改')
                                : tt('sched.editTitle', '就地修改执行时间或启停（调用的插件动作不变）')
                            }
                            onClick={() => props.onEdit(task)}
                          >
                            {tt('sched.edit', '改计划')}
                          </button>
                          <button type="button" class="btn btn-ghost" onClick={() => props.onLog(task)}>
                            {tt('sched.log', '查看日志')}
                          </button>
                          <button type="button" class="btn btn-ghost tasks-del" onClick={() => props.onDelete(task)}>
                            {tt('sched.delete', '删除')}
                          </button>
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </div>
          <p class="tasks-note tasks-sched-foot">
            {tt('sched.foot', '内核定时任务由 Kore 按时间直接调用插件动作，不写系统 crontab；时间或启停可点「改计划」就地修改，插件动作不随之改变——要换动作请删除后重建。')}
          </p>
        </Show>
      </div>
    </section>
  )
}
