// 定时备份面板（旧 web/backups.js 的「定时备份」+ 任务列表）。
// 定时不在插件里实现：本面板直接调内核 ADR-0019 的 /api/v1/scheduler/tasks，
// 保存时创建 backup.create（打包）+ backup.retention（1 分钟后清理）两条任务，
// 重复保存 = 先删本页创建的旧任务再按当前配置重建（与旧视图同口径）。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { createSchedulerTask, deleteSchedulerTask } from './api'
import type { BackupData } from './data'
import { AutoBadge, Chip, Note, SectionLabel } from './shared'
import {
  CRON_PRESETS,
  KEEP_MAX,
  KEEP_MIN,
  TASK_PREFIX,
  cronText,
  cronValid,
  errorText,
  isBackupTask,
  retentionCron,
  splitPaths,
  taskPayload,
} from './helpers'
import type { RetentionPresetInfo, SchedulerCreateInput, SchedulerTask } from './types'

/** 本页写入的任务名（与旧视图一致，前缀用于识别归属）。 */
const TASK_NAME_CREATE = '备份 · 自动创建'
const TASK_NAME_KEEP = (keep: number) => `备份 · 保留 ${keep} 份`

/** 上次结果 → chip。 */
function lastResultChip(status?: string) {
  if (!status) return { tone: 'na' as const, text: '未执行' }
  if (status === 'ok') return { tone: 'ok' as const, text: '成功' }
  if (status === 'skipped' || status === 'missed') return { tone: 'warn' as const, text: status }
  return { tone: 'fail' as const, text: status }
}

export interface SchedulePanelProps {
  data: BackupData
}

/** 定时备份：频率 / 保留份数 / 路径 / 对象 / 库名 + 已建任务表。 */
export default function SchedulePanel(props: SchedulePanelProps) {
  let disposed = false
  const abort = new AbortController()

  const [cronPreset, setCronPreset] = createSignal('daily3')
  const [customCron, setCustomCron] = createSignal('')
  const [keep, setKeep] = createSignal('7')
  const [manualPaths, setManualPaths] = createSignal('')
  const [pathsTouched, setPathsTouched] = createSignal(false)
  const [dims, setDims] = createSignal<{ site: boolean; db: boolean }>({ site: true, db: true })
  const [database, setDatabase] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal<{ text: string; tone: 'info' | 'ok' | 'fail' }>({
    text: '',
    tone: 'info',
  })
  const [hydrated, setHydrated] = createSignal(false)
  const [taskDeleteId, setTaskDeleteId] = createSignal<string | null>(null)
  const [selectedRetPreset, setSelectedRetPreset] = createSignal('')

  const tasks = () => props.data.tasks()
  const selectedPreset = () => CRON_PRESETS.find((preset) => preset.id === cronPreset()) ?? CRON_PRESETS[0]
  const currentCron = () => (selectedPreset().id === 'custom' ? customCron().trim() : selectedPreset().cron)
  const detectedPaths = () => props.data.detect().data?.suggested_paths ?? []
  const effectivePaths = () => (pathsTouched() ? manualPaths() : detectedPaths().join('\n'))
  const pathList = () => splitPaths(effectivePaths())
  const pathsBadge = () => (pathsTouched() ? '手动填写' : detectedPaths().length ? '已自动检测' : '')
  const retentionPresets = () => props.data.presets()?.retention_presets ?? []

  /** 保留策略预设：点一下同时填好执行频率与保留份数（仍是自定义兜底）。 */
  function applyRetentionPreset(preset: RetentionPresetInfo): void {
    setSelectedRetPreset(preset.id)
    const cron = String(preset.schedule ?? '').trim()
    if (cron) {
      const matched = CRON_PRESETS.find((item) => item.cron === cron)
      if (matched) {
        setCronPreset(matched.id)
      } else {
        setCronPreset('custom')
        setCustomCron(cron)
      }
    }
    if (preset.keep >= KEEP_MIN && preset.keep <= KEEP_MAX) {
      setKeep(String(preset.keep))
      props.data.setRetentionKeep(String(preset.keep))
    }
    const text = `已选「${preset.label || preset.id}」：${cronText(cron)} 自动备份，保留 ${preset.keep} 份。${
      preset.rationale ? `${preset.rationale}。` : ''
    }`
    setNote(text, 'ok')
    props.data.setStatus(text, 'ok')
  }

  function setNote(text: string, tone: 'info' | 'ok' | 'fail' = 'info'): void {
    setMessage({ text, tone })
  }

  /** 首次把已有任务回填到表单：刷新后能看到真正生效的频率 / 份数 / 路径。 */
  function hydrateFromTasks(): void {
    if (hydrated() || disposed) return
    const list = tasks()
    if (!list.length) return
    const createTask = list.find((task) => task.method === 'backup.create')
    const keepTask = list.find((task) => task.method === 'backup.retention')
    if (createTask) {
      const schedule = createTask.schedule ?? ''
      const matched = CRON_PRESETS.find((preset) => preset.cron && preset.cron === schedule)
      if (matched) {
        setCronPreset(matched.id)
      } else if (schedule) {
        setCronPreset('custom')
        setCustomCron(schedule)
      }
      const params = createTask.params ?? {}
      const paths = Array.isArray(params.paths) ? (params.paths as unknown[]).map(String) : []
      if (paths.length) {
        setManualPaths(paths.join('\n'))
        setPathsTouched(true)
      }
      const dimensions = Array.isArray(params.dimensions)
        ? (params.dimensions as unknown[]).map(String)
        : []
      if (dimensions.length) {
        setDims({ site: dimensions.indexOf('site') >= 0, db: dimensions.indexOf('db') >= 0 })
      }
      const db = params.db as { database?: string } | undefined
      if (db && typeof db.database === 'string') setDatabase(db.database)
    }
    const keepValue = (keepTask?.params as { keep?: unknown } | undefined)?.keep
    const parsed = typeof keepValue === 'number' ? keepValue : Number.parseInt(String(keepValue ?? ''), 10)
    if (!Number.isNaN(parsed) && parsed >= KEEP_MIN && parsed <= KEEP_MAX) {
      setKeep(String(parsed))
      props.data.setRetentionKeep(String(parsed))
    }
    setHydrated(true)
  }

  async function loadTasks(): Promise<void> {
    await props.data.loadTasks(true)
    if (!disposed) hydrateFromTasks()
  }

  async function save(): Promise<void> {
    if (busy()) return
    const cron = currentCron()
    if (!cron) {
      setNote('请选择预设或填写自定义 cron。', 'fail')
      return
    }
    if (!cronValid(cron)) {
      setNote('cron 需要 5 段（分 时 日 月 周），例：0 3 * * *。', 'fail')
      return
    }
    const keepValue = Number.parseInt(keep(), 10)
    if (Number.isNaN(keepValue) || keepValue < KEEP_MIN || keepValue > KEEP_MAX) {
      setNote(`保留份数必须是 ${KEEP_MIN}–${KEEP_MAX} 的整数。`, 'fail')
      return
    }
    const paths = pathList()
    const dimensions = [
      ...(dims().site ? ['site'] : []),
      ...(dims().db ? ['db'] : []),
    ]
    if (!dimensions.length) {
      setNote('请至少选择一个备份对象（站点目录 / MySQL 数据库）。', 'fail')
      return
    }
    if (!paths.length && dims().site) {
      setNote('选择了站点目录时请填写至少一个备份路径（每行一个）。', 'fail')
      return
    }
    if (dims().db && !database().trim()) {
      setNote('选择了 MySQL 数据库时请填写库名（在「备份对象」旁的输入框），例：wordpress。', 'fail')
      return
    }

    const createParams: Record<string, unknown> = {
      name: 'auto',
      dimensions,
      // 后端拒绝「dimensions 不含 site 却带 paths」：只在该维度生效时传路径。
      paths: dimensions.indexOf('site') >= 0 ? paths : [],
      compression: 'gzip',
    }
    if (dims().db) createParams.db = { database: database().trim() }
    const definitions: SchedulerCreateInput[] = [
      {
        name: TASK_NAME_CREATE,
        plugin: 'backup',
        method: 'backup.create',
        params: createParams,
        schedule: cron,
        timeout_s: 1800,
        enabled: true,
      },
      {
        name: TASK_NAME_KEEP(keepValue),
        plugin: 'backup',
        method: 'backup.retention',
        params: { keep: keepValue },
        schedule: retentionCron(cron),
        timeout_s: 600,
        enabled: true,
      },
    ]

    setBusy(true)
    setNote('正在保存定时备份配置…')
    try {
      // 保存 = 替换：先删本页创建的旧任务，再按当前配置建两条，避免重复累积。
      for (const task of tasks().filter(isBackupTask)) {
        await deleteSchedulerTask(task.id, abort.signal)
      }
      for (const definition of definitions) {
        await createSchedulerTask(definition, abort.signal)
      }
      if (disposed) return
      setTaskDeleteId(null)
      setHydrated(true)
      const presetLabel = selectedPreset().id === 'custom' ? cron : selectedPreset().label
      setNote(`已保存：${presetLabel} 打包一次，1 分钟后清理到保留 ${keepValue} 份。`, 'ok')
      props.data.setStatus(`定时备份已保存：${presetLabel}，保留 ${keepValue} 份`, 'ok')
      await props.data.loadTasks(true)
      void props.data.loadList(true)
      void props.data.loadStats()
    } catch (err) {
      if (disposed) return
      setNote(`保存失败：${errorText(err)}`, 'fail')
      props.data.setStatus(`保存定时备份失败：${errorText(err)}`, 'fail')
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function toggleTask(task: SchedulerTask): Promise<void> {
    const enable = !task.enabled
    setNote(enable ? '正在恢复任务…' : '正在暂停任务…')
    try {
      // 内核没有原地启停端点：先按原定义建副本，成功后再删旧任务，失败时原任务仍在。
      await createSchedulerTask(taskPayload(task, enable), abort.signal)
      await deleteSchedulerTask(task.id, abort.signal)
      if (disposed) return
      setNote(
        `${enable ? '已恢复：' : '已暂停：'}${task.name}（内核暂无原地启停端点，任务已按原定义重建）`,
        'ok',
      )
      await props.data.loadTasks(true)
    } catch (err) {
      if (disposed) return
      setNote(`${enable ? '恢复' : '暂停'}未完成：${errorText(err)}（原任务仍保留，可重试）`, 'fail')
    }
  }

  async function removeTask(task: SchedulerTask): Promise<void> {
    setTaskDeleteId(null)
    try {
      await deleteSchedulerTask(task.id, abort.signal)
      if (disposed) return
      setNote(`已删除任务：${task.name}`, 'ok')
      await props.data.loadTasks(true)
    } catch (err) {
      if (disposed) return
      setNote(`删除失败：${errorText(err)}`, 'fail')
    }
  }

  onSettled(() => {
    void loadTasks()
    return () => {
      disposed = true
      abort.abort()
    }
  })

  return (
    <section class="panel bkv-panel" aria-labelledby="bkv-schedule-title">
      <header class="panel-head">
        <h2 class="panel-title" id="bkv-schedule-title">
          定时备份
        </h2>
        <div class="panel-meta">
          {tasks().length ? `${tasks().length} 个任务` : '内核调度 · 到点自动打包并清理'}
        </div>
      </header>

      <form
        class="bkv-form bkv-schedule-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Show when={retentionPresets().length > 0}>
          <div class="bkv-block">
            <SectionLabel
              text="常用方案"
              hint="点一下同时填好执行频率与保留份数；之后仍可手改。"
            />
            <div class="bkv-preset-row" role="group" aria-label="保留策略预设">
              <For each={retentionPresets()}>
                {(preset) => (
                  <button
                    type="button"
                    class={['btn btn-ghost bkv-preset', { 'is-active': selectedRetPreset() === preset.id }]}
                    aria-pressed={selectedRetPreset() === preset.id ? 'true' : 'false'}
                    title={`${preset.rationale}（点一下填好频率和保留份数）`}
                    onClick={() => applyRetentionPreset(preset)}
                  >
                    {preset.label || preset.id}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>

        <div class="bkv-grid">
          <Field label="执行频率" help="顶层预设优先；需要别的表达式时选「自定义 cron」。">
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={cronPreset()}
                onChange={(event) => setCronPreset(event.currentTarget.value)}
              >
                <For each={CRON_PRESETS}>{(preset) => <option value={preset.id}>{preset.label}</option>}</For>
              </select>
            )}
          </Field>

          <Show when={cronPreset() === 'custom'}>
            <>
              <Field label="自定义 cron" help="分 时 日 月 周，例：0 3 * * *。">
                {(control) => (
                  <input
                    {...control}
                    class="field-input"
                    type="text"
                    autocomplete="off"
                    placeholder="0 3 * * *（分 时 日 月 周）"
                    value={customCron()}
                    onInput={(event) => setCustomCron(event.currentTarget.value)}
                  />
                )}
              </Field>
              <p class="field-hint bkv-span2">
                常用示例：0 3 * * *（每天 3 点）、0 */6 * * *（每 6 小时）、0 2 * * 0（每周日 2 点）。当前：
                {cronValid(customCron()) ? '✓ 有效' : '✗ 需要 5 段（分 时 日 月 周）'}
              </p>
            </>
          </Show>

          <Field label="保留份数（1–100）" help="清理任务排在打包后 1 分钟，避免同刻并发多留一份。">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="number"
                min={KEEP_MIN}
                max={KEEP_MAX}
                value={keep()}
                onInput={(event) => setKeep(event.currentTarget.value)}
              />
            )}
          </Field>

          <div class="field bkv-span2">
            <div class="bkv-label-row">
              <label class="field-label" for="bkv-sched-paths">
                定时备份的路径（每行一个）
              </label>
              <AutoBadge text={pathsBadge()} />
            </div>
            <textarea
              id="bkv-sched-paths"
              class="field-input bkv-textarea"
              rows={2}
              placeholder="与上面「新建备份」的备份源一致即可，自动检测会填好"
              value={effectivePaths()}
              onInput={(event) => {
                setManualPaths(event.currentTarget.value)
                setPathsTouched(true)
              }}
            />
            <p class="bkv-muted bkv-sched-detect">
              自动检测结果：{detectedPaths().length ? `${detectedPaths().length} 个目录可直接填入` : '暂无可直接填入的目录'}
              。改过路径后不会再被覆盖。
            </p>
          </div>

          <fieldset class="bkv-fieldset bkv-span2">
            <legend class="field-label">备份对象</legend>
            <div class="bkv-checks">
              <label class="bkv-check">
                <input
                  type="checkbox"
                  checked={dims().site}
                  onChange={(event) => setDims((prev) => ({ ...prev, site: event.currentTarget.checked }))}
                />
                <span>站点目录</span>
              </label>
              <label class="bkv-check">
                <input
                  type="checkbox"
                  checked={dims().db}
                  onChange={(event) => setDims((prev) => ({ ...prev, db: event.currentTarget.checked }))}
                />
                <span>MySQL 数据库</span>
              </label>
            </div>
          </fieldset>

          <Show when={dims().db}>
            <Field label="数据库名（选 MySQL 数据库时必填）" help="例：wordpress。连接信息在「备份设置」里配置。">
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  autocomplete="off"
                  placeholder="例：wordpress"
                  value={database()}
                  onInput={(event) => setDatabase(event.currentTarget.value)}
                />
              )}
            </Field>
          </Show>
        </div>

        <p class="field-hint">
          保存会创建两条任务：到点打包 + 1 分钟后按保留份数清理；重复保存会替换本页创建的任务。路径必须在「备份设置」的允许根路径之下。
        </p>

        <div class="bkv-form-ops">
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            {busy() ? '正在保存…' : '保存定时备份'}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => void loadTasks()}>
            重新读取
          </button>
        </div>

        <Show when={message().text}>
          <Note tone={message().tone}>{message().text}</Note>
        </Show>
      </form>

      <div class="bkv-task-host">
        <Show when={props.data.tasksError()}>
          <Note tone="fail">读取定时任务失败：{errorText(props.data.tasksError())}</Note>
        </Show>
        <Show when={!props.data.tasksError() && tasks().length === 0}>
          <p class="bkv-muted bkv-task-empty">
            还没有定时备份；选一个频率并保存，之后到点自动打包并按保留份数清理。
          </p>
        </Show>
        <Show when={tasks().length > 0}>
          <div class="bkv-table-scroll">
            <table class="bkv-table bkv-cards" aria-label="定时备份任务">
              <thead>
                <tr>
                  <th scope="col">任务</th>
                  <th scope="col">执行时间</th>
                  <th scope="col">下次执行</th>
                  <th scope="col">上次结果</th>
                  <th scope="col">状态</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                <For each={tasks()}>
                  {(task) => (
                    <>
                      <Show when={taskDeleteId() === task.id}>
                        <tr class="bkv-confirm-row">
                          <td colspan={6}>
                            <div class="bkv-inline-confirm">
                              <span>删除后不再执行：{task.name}</span>
                              <button type="button" class="btn bkv-danger" onClick={() => void removeTask(task)}>
                                确认删除
                              </button>
                              <button type="button" class="btn btn-ghost" onClick={() => setTaskDeleteId(null)}>
                                取消
                              </button>
                            </div>
                          </td>
                        </tr>
                      </Show>
                      <tr>
                        <td data-label="任务">
                          <span class="bkv-name">{task.name}</span>
                          <span class="bkv-id">
                            {task.method} · {task.id}
                          </span>
                        </td>
                        <td data-label="执行时间">{cronText(task.schedule, task.interval_s)}</td>
                        <td data-label="下次执行">{formatTaskTime(task.next_run_at)}</td>
                        <td data-label="上次结果">
                          <Chip tone={lastResultChip(task.last_result).tone} text={lastResultChip(task.last_result).text} title={task.last_run_at ? `上次执行：${formatTaskTime(task.last_run_at)}` : '从未执行'} />
                        </td>
                        <td data-label="状态">
                          <Chip tone={task.enabled ? 'ok' : 'na'} text={task.enabled ? '已启用' : '已暂停'} />
                        </td>
                        <td data-label="操作">
                          <div class="bkv-row-ops">
                            <button type="button" class="btn btn-ghost" onClick={() => void toggleTask(task)}>
                              {task.enabled ? '暂停' : '恢复'}
                            </button>
                            <button type="button" class="btn btn-ghost bkv-danger" onClick={() => setTaskDeleteId(task.id)}>
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    </>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </div>

      <div class="bkv-schedule-foot">
        <SectionLabel
          text="本页只替换自己创建的任务"
          hint={`名字以「${TASK_PREFIX}」开头的任务会在保存时被重建；别处建的任务保持不动。`}
        />
      </div>
    </section>
  )
}

/** RFC3339 → 本地时间；空值 / 非法值给「—」。 */
function formatTaskTime(value?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('zh-CN', { hour12: false })
}
