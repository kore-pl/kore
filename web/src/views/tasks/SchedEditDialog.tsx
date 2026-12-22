// 就地修改内核任务的执行计划（PUT /api/v1/scheduler/tasks/{id}）：
// 表达式 / 固定间隔二选一 + 启停；插件与方法不可改（改了等于换一条任务）。
import { Show, createEffect, createSignal } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { Field, Modal } from '../../components'
import type { SchedulerTask, SchedulerUpdateInput } from './api'
import { updateSchedulerTask } from './api'
import { intervalLabel, schedName, tt, validateCron, validateInterval } from './format'

export interface SchedEditDialogProps {
  task: SchedulerTask | null
  onClose: () => void
  onSaved: (message: string) => void
}

export default function SchedEditDialog(props: SchedEditDialogProps): JSX.Element {
  const [mode, setMode] = createSignal<'schedule' | 'interval'>('schedule')
  const [value, setValue] = createSignal('')
  const [enabled, setEnabled] = createSignal(true)
  const [error, setError] = createSignal('')
  const [busy, setBusy] = createSignal(false)

  // 每次打开新任务时同步初值（Modal 内容常驻，不能只在创建时读一次）。
  // Solid 2.0 的 createEffect 是两参形式：第一个只做读取，第二个做副作用。
  createEffect(
    () => props.task,
    (task) => {
      if (!task) return
      setMode(task.schedule ? 'schedule' : 'interval')
      setValue(task.schedule || (task.interval_s ? String(task.interval_s) : '3600'))
      setEnabled(task.enabled !== false)
      setError('')
    },
  )

  async function save(): Promise<void> {
    const task = props.task
    if (!task || busy()) return
    const raw = value().trim()
    const problem = mode() === 'schedule' ? validateCron(raw) : validateInterval(raw)
    if (problem) {
      setError(problem)
      return
    }
    const input: SchedulerUpdateInput = { enabled: enabled() }
    if (mode() === 'schedule') input.schedule = raw
    else input.interval_s = Number(raw)
    setBusy(true)
    setError('')
    try {
      await updateSchedulerTask(task.id, input)
      props.onSaved(tt('sched.saved', '已修改「{name}」的执行计划', { name: schedName(task) }))
      props.onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Show when={props.task}>
      {(task) => {
        return (
          <Modal
            open
            title={tt('sched.editTitle2', '修改执行计划')}
            onClose={props.onClose}
            closeOnMask={!busy()}
            closeOnEsc={!busy()}
            footer={
              <>
                <button type="button" class="btn btn-ghost" onClick={props.onClose} disabled={busy()}>
                  {tt('sched.cancel', '取消')}
                </button>
                <button type="button" class="btn btn-primary" onClick={() => void save()} disabled={busy()}>
                  {busy() ? tt('sched.saving', '保存中…') : tt('sched.save', '保存')}
                </button>
              </>
            }
          >
            <p class="kore-modal-text">
              {tt('sched.editIntro', '「{name}」只改什么时候执行，它调用的插件动作不变。', { name: schedName(task()) })}
            </p>
            <Field label={tt('sched.mode', '按什么时间执行')}>
              {(control) => (
                <select
                  class="field-input"
                  id={control.id}
                  value={mode()}
                  onChange={(event) => {
                    const next = event.currentTarget.value === 'interval' ? 'interval' : 'schedule'
                    setMode(next)
                    setValue(
                      next === 'schedule'
                        ? task().schedule || ''
                        : task().interval_s
                          ? String(task().interval_s)
                          : '3600',
                    )
                  }}
                >
                  <option value="schedule">{tt('sched.modeSchedule', '按时间表达式（分 时 日 月 周）')}</option>
                  <option value="interval">{tt('sched.modeInterval', '按固定间隔（秒）')}</option>
                </select>
              )}
            </Field>
            <Field
              label={
                mode() === 'schedule'
                  ? tt('sched.valueSchedule', '时间表达式（例：0 3 * * * 表示每天 03:00）')
                  : tt('sched.valueInterval', '间隔秒数（30 秒到 366 天，例：3600 表示每小时）')
              }
              help={mode() === 'interval' ? intervalLabel(Number(value()) || 0) : undefined}
              error={error()}
            >
              {(control) => (
                <input
                  class="field-input tasks-mono"
                  id={control.id}
                  aria-describedby={control['aria-describedby']}
                  aria-invalid={control['aria-invalid']}
                  value={value()}
                  placeholder={mode() === 'schedule' ? '0 3 * * *' : '3600'}
                  autocomplete="off"
                  onInput={(event) => setValue(event.currentTarget.value)}
                />
              )}
            </Field>
            <label class="tasks-check tasks-check-block">
              <input type="checkbox" checked={enabled()} onChange={(event) => setEnabled(event.currentTarget.checked)} />
              <span>{tt('sched.enabled', '启用这条任务（取消勾选后到点不执行，历史记录保留）')}</span>
            </label>
          </Modal>
        )
      }}
    </Show>
  )
}
