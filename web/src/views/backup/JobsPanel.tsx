// 最近作业面板（旧 web/backups.js 的「最近作业」）：backup.jobs {limit} → JobRecord[]。
// 空态不是死胡同：给一个「创建定时备份」动作，滚到定时面板。
import { For, Show } from 'solid-js'
import { EmptyState } from '../../components'
import type { BackupData } from './data'
import { Chip, Note } from './shared'
import { formatBytes, formatTime } from '../../utils/format'
import { errorText } from './helpers'
import type { JobRecord } from './types'

/** 作业状态 → chip 语气。 */
function jobChip(job: JobRecord) {
  if (job.status === 'succeeded') return { tone: 'ok' as const, text: '成功' }
  if (job.status === 'failed') return { tone: 'fail' as const, text: '失败' }
  if (job.status === 'running') return { tone: 'warn' as const, text: '进行中' }
  if (job.status === 'pending') return { tone: 'warn' as const, text: '排队中' }
  return { tone: 'na' as const, text: job.status || '—' }
}

/** 滚到定时备份面板（同一页内的下一步动作）。 */
function focusSchedule(): void {
  const host = document.getElementById('bkv-schedule-title')
  host?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export interface JobsPanelProps {
  data: BackupData
}

/** 最近作业表：状态 / 名称 / 维度 / 开始时间 / 条目 / 大小 / 错误。 */
export default function JobsPanel(props: JobsPanelProps) {
  const jobs = () => props.data.jobs()

  return (
    <section class="panel bkv-panel" aria-labelledby="bkv-jobs-title">
      <header class="panel-head">
        <h2 class="panel-title" id="bkv-jobs-title">
          最近作业
        </h2>
        <div class="panel-meta">
          <span>定时 / 手动备份的执行进度</span>
          <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => void props.data.loadJobs()}>
            刷新
          </button>
        </div>
      </header>

      <Show when={props.data.jobsError()}>
        <div class="bkv-pad">
          <Note tone="fail">作业记录读取失败：{errorText(props.data.jobsError())}</Note>
        </div>
      </Show>

      <Show when={!props.data.jobsError() && jobs().length === 0}>
        <EmptyState
          compact
          title="还没有备份作业"
          description="创建一次备份，或保存定时备份让它自动执行。作业记录会显示每次打包的状态、条目与大小。"
          actionText="创建定时备份"
          onAction={focusSchedule}
        />
      </Show>

      <Show when={jobs().length > 0}>
        <div class="bkv-table-scroll">
          <table class="bkv-table bkv-cards" aria-label="最近备份作业">
            <thead>
              <tr>
                <th scope="col">状态</th>
                <th scope="col">名称</th>
                <th scope="col">维度</th>
                <th scope="col">开始时间</th>
                <th scope="col">条目</th>
                <th scope="col">大小</th>
                <th scope="col">错误</th>
              </tr>
            </thead>
            <tbody>
              <For each={jobs()}>
                {(job) => (
                  <tr>
                    <td data-label="状态">
                      <Chip tone={jobChip(job).tone} text={jobChip(job).text} />
                    </td>
                    <td data-label="名称">
                      <span class="bkv-name">{job.name || '—'}</span>
                      <Show when={job.archive_id}>
                        <span class="bkv-id">{job.archive_id}</span>
                      </Show>
                    </td>
                    <td data-label="维度">{(job.dimensions ?? []).join(' + ') || '—'}</td>
                    <td data-label="开始时间">{formatTime(job.started_at)}</td>
                    <td data-label="条目">{typeof job.entries === 'number' ? job.entries : '—'}</td>
                    <td data-label="大小">{formatBytes(job.bytes || 0)}</td>
                    <td data-label="错误" class="bkv-job-error" title={job.error ?? ''}>
                      {job.error || '—'}
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  )
}
