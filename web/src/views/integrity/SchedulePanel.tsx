// 定时扫描：插件只产任务描述（integrity.schedule.set），本页 POST 到内核调度器后才生效。
// 契约：schedule.get {records[],count,hint}；schedule.set → recommended_task（ADR-0019）。
import { For, Show, createEffect, createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { createSchedulerTask, integrityApi } from './api'
import { fmtTime, humanSchedule, idLabel, splitPaths } from './format'
import type { BaselineListItem, Notice, ScheduleRecord } from './types'
import { Chip, Notice as NoticeBox, Section } from './ui'

const SCHEDULE_PRESETS = [
  { label: '每天 04:00（推荐）', cron: '0 4 * * *' },
  { label: '每周日 03:00', cron: '0 3 * * 0' },
  { label: '每 6 小时', cron: '0 */6 * * *' },
  { label: '自定义', cron: '' },
]

const DEFAULT_EXCLUDE = '*.log, *.tmp, */cache/*'

interface SchedulePanelProps {
  schedules: ScheduleRecord[]
  hint: string
  error: string
  baselines: BaselineListItem[]
  /** 已探测到的扫描根：能自动填的字段先填好（USABILITY ②）。 */
  defaultPaths: string[]
  busy: boolean
  onRefresh: () => void
  onNotice: (notice: Notice) => void
  onChanged: () => void
}

export default function SchedulePanel(props: SchedulePanelProps) {
  const [preset, setPreset] = createSignal(0)
  const [customCron, setCustomCron] = createSignal('')
  const [paths, setPaths] = createSignal('')
  const [exclude, setExclude] = createSignal(DEFAULT_EXCLUDE)
  const [baselineId, setBaselineId] = createSignal('')
  const [timeoutS, setTimeoutS] = createSignal('1800')
  const [message, setMessage] = createSignal('')
  const [submitting, setSubmitting] = createSignal(false)
  let pathsTouched = false

  // 用户一旦手改过就不再覆盖（自动填只在用户没表达意见时生效）。
  createEffect(
    () => props.defaultPaths.join(', '),
    (joined) => {
      if (!pathsTouched && joined) setPaths(joined)
    },
  )

  function markPathsTouched() {
    pathsTouched = true
  }

  async function submit() {
    if (submitting()) return
    const chosen = SCHEDULE_PRESETS[preset()] ?? SCHEDULE_PRESETS[0]
    const cron = chosen.cron || customCron().trim()
    const roots = splitPaths(paths())
    setMessage('')
    if (!cron) {
      setMessage('请选择预设频率，或填写自定义 cron 表达式。')
      return
    }
    if (roots.length === 0) {
      setMessage('请至少填一个要扫描的路径（例如 /etc）。')
      return
    }
    setSubmitting(true)
    const seconds = Number.parseInt(timeoutS(), 10)
    const params: {
      schedule: string
      timeout_s?: number
      paths: string[]
      exclude: string[]
      baseline_id?: string
    } = { schedule: cron, paths: roots, exclude: splitPaths(exclude()) }
    if (Number.isFinite(seconds) && seconds >= 1 && seconds <= 3600) params.timeout_s = seconds
    if (baselineId()) params.baseline_id = baselineId()
    try {
      const result = await integrityApi.scheduleSet(params)
      const task = result.recommended_task
      let createdId = ''
      try {
        const created: unknown = await createSchedulerTask(task)
        if (created !== null && typeof created === 'object' && 'id' in created) {
          createdId = String((created as { id?: unknown }).id ?? '')
        }
      } catch (err) {
        const apiError = toApiError(err)
        setMessage(`任务描述已生成，但提交内核调度失败：${apiError.message}；请稍后重试（不会重复建基线）。`)
        return
      }
      props.onNotice({
        tone: 'ok',
        title: '定时扫描已提交给内核调度器',
        lines: [
          `频率：${humanSchedule(task.schedule || cron)}；下次执行：${fmtTime(result.next_run_at)}`,
          `任务：${task.name || '—'}${createdId ? `（${createdId}）` : ''}；插件本身不起定时器，由内核调度（G-19）`,
          ...(result.hint ? [result.hint] : []),
        ],
      })
      props.onChanged()
    } catch (err) {
      const apiError = err as ApiError
      if (apiError.code === 'E_NOTFOUND') {
        setMessage('还没有可用基线：请先点「基线版本」里的「建立基线」，再回来创建定时扫描。')
      } else {
        setMessage(`创建失败：${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}`)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Section
      title="定时扫描"
      description="选一个预设时间、挑好路径，一次提交就建好；不需要手写 cron。"
      aside={
        <button type="button" class="btn btn-ghost" onClick={() => props.onRefresh()}>
          刷新
        </button>
      }
    >
      <Show when={props.error}>
        <NoticeBox tone="warn" title="定时扫描读取失败">
          <p>{props.error}</p>
          <button type="button" class="btn" onClick={() => props.onRefresh()}>
            重试
          </button>
        </NoticeBox>
      </Show>

      <p class="int-hint">
        这里只展示插件给出的任务描述，不代表内核任务是否真的在跑；下方表单会把描述提交给内核调度器后才生效。
      </p>

      <Show
        when={props.schedules.length > 0}
        fallback={
          <div class="int-changes-empty is-small">
            <p class="int-empty-title">还没有定时扫描</p>
            <p class="int-hint">选一个预设时间、挑好要扫描的路径，一次提交就建好；不需要手写 cron。</p>
            <Show when={props.hint}>
              <p class="int-hint">{props.hint}</p>
            </Show>
          </div>
        }
      >
        <div class="int-table-wrap">
          <table class="int-table int-schedules-table">
            <thead>
              <tr>
                <th scope="col">任务名</th>
                <th scope="col">频率</th>
                <th scope="col">下次执行</th>
                <th scope="col">状态</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.schedules}>
                {(record) => (
                  <tr class="int-row">
                    <td class="int-mono" data-label="任务名">
                      {record.name || record.recommended_task?.name || '—'}
                    </td>
                    <td data-label="频率">{humanSchedule(record.recommended_task?.schedule)}</td>
                    <td data-label="下次执行">{fmtTime(record.next_run_at)}</td>
                    <td data-label="状态">
                      <Chip
                        tone={record.recommended_task?.timeout_s ? 'ok' : 'na'}
                        label={record.recommended_task?.timeout_s ? '已提交调度' : '描述待提交'}
                      />
                      <Show when={record.hint}>
                        <span class="int-muted int-note-inline" title={record.hint}>
                          {record.hint}
                        </span>
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>

      <form
        class="int-sched-form"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label class="int-field">
          <span class="int-label">扫描频率（预设优先，不写 cron）</span>
          <select class="int-input" value={String(preset())} onChange={(event) => setPreset(Number(event.currentTarget.value))}>
            <For each={SCHEDULE_PRESETS}>
              {(item, index) => <option value={String(index())}>{item.label}</option>}
            </For>
          </select>
        </label>

        <Show when={preset() === SCHEDULE_PRESETS.length - 1}>
          <label class="int-field">
            <span class="int-label">自定义 cron 表达式（高级）</span>
            <input
              class="int-input"
              type="text"
              placeholder="0 4 * * *"
              value={customCron()}
              onInput={(event) => setCustomCron(event.currentTarget.value)}
            />
            <span class="int-field-hint">5 段：分 时 日 月 周；常用示例 0 3 * * *（每天 3 点）。</span>
          </label>
        </Show>

        <label class="int-field">
          <span class="int-label">要扫描的路径（逗号或空格分隔，至少一个）</span>
          <input
            class="int-input"
            type="text"
            value={paths()}
            onInput={(event) => {
              markPathsTouched()
              setPaths(event.currentTarget.value)
            }}
          />
        </label>

        <label class="int-field">
          <span class="int-label">排除规则（可选）</span>
          <input
            class="int-input"
            type="text"
            value={exclude()}
            onInput={(event) => setExclude(event.currentTarget.value)}
          />
        </label>

        <label class="int-field">
          <span class="int-label">基于哪个基线（可选）</span>
          <select class="int-input" value={baselineId()} onChange={(event) => setBaselineId(event.currentTarget.value)}>
            <option value="">使用当前基线（推荐）</option>
            <For each={props.baselines}>
              {(item) => (
                <option value={item.id}>
                  {idLabel(item.id)} · {fmtTime(item.created_at)}
                  {item.current ? '（当前）' : ''}
                </option>
              )}
            </For>
          </select>
        </label>

        <label class="int-field">
          <span class="int-label">单次扫描超时（秒，可选）</span>
          <input
            class="int-input"
            type="number"
            min="1"
            max="3600"
            value={timeoutS()}
            onInput={(event) => setTimeoutS(event.currentTarget.value)}
          />
        </label>

        <p class="int-form-msg" aria-live="polite">
          {message()}
        </p>
        <div class="int-ops">
          <button type="submit" class="btn btn-primary" disabled={submitting() || props.busy}>
            {submitting() ? '正在提交…' : '创建定时扫描'}
          </button>
        </div>
      </form>
    </Section>
  )
}
