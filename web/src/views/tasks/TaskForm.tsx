// 新建 / 编辑任务表单（Drawer）：
// - 类型三段：shell / http 写系统 crontab（cron.add），plugin 直接建内核调度任务；
// - 时间表达式预设优先（DESIGN-SYSTEM C5），自定义展开后就地校验；
// - 编辑只替换 schedule + command（cron.replace 不接收 comment，原备注由插件保留）。
import { For, Show, createEffect, createSignal } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { Drawer, Field } from '../../components'
import type { CronAddParams, CronEntry } from './api'
import {
  METHOD_NAME_RE,
  PLUGIN_ID_RE,
  commandNeedsPathFix,
  parseHeaders,
  tt,
  validateCron,
} from './format'

export type TaskType = 'shell' | 'http' | 'plugin'

/** 从常用预设 / 跨视图 draft 预填的初始值。 */
export interface TaskFormSeed {
  type: TaskType
  schedule?: string
  comment?: string
  command?: string
  url?: string
  method?: string
  plugin?: string
  pluginMethod?: string
  params?: string
}

/** 表单提交的三种结果：crontab 新增 / 内核任务新增 / 替换已有 crontab 行。 */
export type TaskSubmission =
  | { kind: 'crontab'; type: 'shell' | 'http'; payload: CronAddParams }
  | { kind: 'plugin'; input: { name: string; plugin: string; method: string; params: Record<string, unknown>; schedule: string } }
  | { kind: 'replace'; index: number; schedule: string; command: string }

export interface TaskFormProps {
  open: boolean
  /** 非空表示编辑该行（只允许 shell）。 */
  editing: CronEntry | null
  seed: TaskFormSeed | null
  locked: boolean
  busy: boolean
  onClose: () => void
  onSubmit: (submission: TaskSubmission) => void
}

const SCHEDULE_PRESETS: [string, string][] = [
  ['每分钟', '* * * * *'],
  ['每小时', '0 * * * *'],
  ['每天 3 点', '0 3 * * *'],
  ['每周一 3 点', '0 3 * * 1'],
]

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']

interface FormErrors {
  schedule?: string
  command?: string
  url?: string
  headers?: string
  plugin?: string
  method?: string
  params?: string
}

export default function TaskForm(props: TaskFormProps): JSX.Element {
  const [type, setType] = createSignal<TaskType>('shell')
  const [schedule, setSchedule] = createSignal('')
  const [customSchedule, setCustomSchedule] = createSignal(false)
  const [comment, setComment] = createSignal('')
  const [command, setCommand] = createSignal('')
  const [url, setUrl] = createSignal('')
  const [httpMethod, setHttpMethod] = createSignal('GET')
  const [headers, setHeaders] = createSignal('')
  const [body, setBody] = createSignal('')
  const [plugin, setPlugin] = createSignal('')
  const [pluginMethod, setPluginMethod] = createSignal('')
  const [params, setParams] = createSignal('')
  const [errors, setErrors] = createSignal<FormErrors>({})

  const isEdit = () => props.editing !== null

  function reset(seed: TaskFormSeed | null, editing: CronEntry | null): void {
    setErrors({})
    if (editing) {
      setType('shell')
      setSchedule(editing.schedule)
      setCustomSchedule(!SCHEDULE_PRESETS.some((pair) => pair[1] === editing.schedule))
      setCommand(editing.command)
      setComment(editing.comment ?? '')
      setUrl('')
      setHeaders('')
      setBody('')
      setPlugin('')
      setPluginMethod('')
      setParams('')
      return
    }
    const s = seed
    setType(s?.type ?? 'shell')
    setSchedule(s?.schedule ?? '')
    setCustomSchedule(!!s?.schedule && !SCHEDULE_PRESETS.some((pair) => pair[1] === s?.schedule))
    setComment(s?.comment ?? '')
    setCommand(s?.command ?? '')
    setUrl(s?.url ?? '')
    setHttpMethod(s?.method && HTTP_METHODS.includes(s.method) ? s.method : 'GET')
    setHeaders('')
    setBody('')
    setPlugin(s?.plugin ?? '')
    setPluginMethod(s?.pluginMethod ?? '')
    setParams(s?.params ?? '')
  }

  // 每次打开（或预填内容变化）重置成一组干净的字段；关闭时不清，避免收起动画丢字。
  // Solid 2.0 的 createEffect 是两参形式：第一个只做读取（追踪依赖），第二个做副作用。
  createEffect(
    () => ({ open: props.open, seed: props.seed, editing: props.editing }),
    (state) => {
      if (!state.open) return
      reset(state.seed, state.editing)
    },
  )

  function chooseType(next: TaskType): void {
    if (isEdit()) return
    setType(next)
    setErrors({})
  }

  function choosePreset(expr: string): void {
    setSchedule(expr)
    setCustomSchedule(false)
    setErrors((prev) => ({ ...prev, schedule: undefined }))
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault()
    if (props.locked || props.busy) return
    const next: FormErrors = {}
    const expr = schedule().trim()
    const cronError = validateCron(expr)
    if (cronError) next.schedule = cronError

    if (isEdit()) {
      const cmd = command().trim()
      if (!cmd) next.command = tt('form.commandRequired', '命令不能为空')
      setErrors(next)
      if (Object.keys(next).length > 0) return
      props.onSubmit({ kind: 'replace', index: props.editing!.index, schedule: expr, command: cmd })
      return
    }

    if (type() === 'shell') {
      const cmd = command().trim()
      if (!cmd) next.command = tt('form.commandRequired', '命令不能为空')
      setErrors(next)
      if (Object.keys(next).length > 0) return
      props.onSubmit({ kind: 'crontab', type: 'shell', payload: { type: 'shell', schedule: expr, command: cmd, comment: comment().trim() } })
      return
    }

    if (type() === 'http') {
      const target = url().trim()
      if (!/^https?:\/\/[^\s]+$/i.test(target)) {
        next.url = tt('form.urlInvalid', 'URL 必须以 http:// 或 https:// 开头且不含空白')
      }
      const parsed = parseHeaders(headers())
      if (parsed.error) next.headers = parsed.error
      setErrors(next)
      if (Object.keys(next).length > 0) return
      props.onSubmit({
        kind: 'crontab',
        type: 'http',
        payload: {
          type: 'http',
          schedule: expr,
          url: target,
          method: httpMethod(),
          headers: parsed.headers ?? {},
          body: body(),
          comment: comment().trim(),
        },
      })
      return
    }

    // plugin：直接创建内核任务（ADR-0019），不依赖 cron 插件。
    const pid = plugin().trim()
    const method = pluginMethod().trim()
    if (!PLUGIN_ID_RE.test(pid)) next.plugin = tt('form.pluginInvalid', '插件 id 须为小写字母开头的字母 / 数字 / 连字符')
    if (!METHOD_NAME_RE.test(method)) next.method = tt('form.methodInvalid', '方法名须是点分方法名（如 backup.create）')
    let parsedParams: Record<string, unknown> = {}
    const raw = params().trim()
    if (raw) {
      try {
        const value: unknown = JSON.parse(raw)
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          next.params = tt('form.paramsObject', '参数必须是 JSON 对象')
        } else {
          parsedParams = value as Record<string, unknown>
        }
      } catch {
        next.params = tt('form.paramsJson', '参数必须是合法 JSON')
      }
    }
    setErrors(next)
    if (Object.keys(next).length > 0) return
    props.onSubmit({
      kind: 'plugin',
      input: {
        name: comment().trim() || `${pid}.${method}`,
        plugin: pid,
        method,
        params: parsedParams,
        schedule: expr,
      },
    })
  }

  const title = () => (isEdit() ? tt('form.editTitle', '编辑第 {n} 条任务', { n: props.editing?.index ?? '' }) : tt('form.title', '新建任务'))

  return (
    <Drawer open={props.open} title={title()} size="lg" onClose={props.onClose} class="tasks-form-drawer">
      <form class="tasks-form" id="tasks-form" onSubmit={submit} novalidate>
        <fieldset class="tasks-form-fields" disabled={props.locked}>
        <Show when={!isEdit()}>
          <div class="tasks-type" role="group" aria-label={tt('form.typeLabel', '任务类型')}>
            <For each={[['shell', 'Shell 命令'], ['http', 'HTTP 请求'], ['plugin', '插件任务']] as [TaskType, string][]}>
              {([value, label]) => (
                <button
                  type="button"
                  class="tasks-type-btn"
                  aria-pressed={type() === value ? 'true' : 'false'}
                  onClick={() => chooseType(value)}
                >
                  {label}
                </button>
              )}
            </For>
          </div>
          <p class="tasks-form-hint">
            {type() === 'http'
              ? tt('form.hintHttp', '按你设定的时间自动访问这个地址；访问失败会记为执行失败。')
              : type() === 'plugin'
                ? tt('form.hintPlugin', '按你设定的时间调用已安装插件里的动作；由内核调度，不写系统 crontab。')
                : tt('form.hintShell', '按你设定的时间自动执行这条命令。')}
          </p>
        </Show>

        <Show when={isEdit()}>
          <p class="tasks-form-hint">
            {tt('form.editHint', '修改这条任务的时间与命令，原备注保留；http 任务请删除后重建。')}
          </p>
        </Show>

        <Show when={isEdit() || type() === 'shell'}>
          <Field label={tt('form.command', '命令')} error={errors().command} required>
            {(control) => (
              <>
                <input
                  class="field-input tasks-mono"
                  id={control.id}
                  aria-describedby={control['aria-describedby']}
                  aria-invalid={control['aria-invalid']}
                  value={command()}
                  placeholder="/usr/local/bin/backup.sh"
                  autocomplete="off"
                  onInput={(event) => setCommand(event.currentTarget.value)}
                />
                <Show when={commandNeedsPathFix(command())}>
                  <p class="tasks-cmd-warn" role="alert">
                    {tt(
                      'form.pathWarn',
                      '请先把命令里的 /var/www 改成实际站点目录、/var/backups 改成实际备份目录，再保存（否则到点会失败）。',
                    )}
                  </p>
                </Show>
              </>
            )}
          </Field>
        </Show>

        <Show when={!isEdit() && type() === 'http'}>
          <Field label={tt('form.url', 'URL（http / https）')} error={errors().url} required>
            {(control) => (
              <input
                class="field-input tasks-mono"
                id={control.id}
                aria-describedby={control['aria-describedby']}
                aria-invalid={control['aria-invalid']}
                type="url"
                value={url()}
                placeholder="https://example.com/health"
                autocomplete="off"
                onInput={(event) => setUrl(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label={tt('form.httpMethod', '请求方法')}>
            {(control) => (
              <select class="field-input" id={control.id} value={httpMethod()} onChange={(event) => setHttpMethod(event.currentTarget.value)}>
                <For each={HTTP_METHODS}>{(name) => <option value={name}>{name}</option>}</For>
              </select>
            )}
          </Field>
          <Field label={tt('form.headers', '请求头（每行「名称: 值」，可留空）')} error={errors().headers}>
            {(control) => (
              <textarea
                class="field-input tasks-mono"
                id={control.id}
                aria-describedby={control['aria-describedby']}
                aria-invalid={control['aria-invalid']}
                rows={3}
                placeholder="X-Token: abc"
                value={headers()}
                onInput={(event) => setHeaders(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label={tt('form.body', '请求体（可留空）')}>
            {(control) => (
              <textarea
                class="field-input tasks-mono"
                id={control.id}
                rows={2}
                placeholder='{"ok":true}'
                value={body()}
                onInput={(event) => setBody(event.currentTarget.value)}
              />
            )}
          </Field>
        </Show>

        <Show when={!isEdit() && type() === 'plugin'}>
          <Field label={tt('form.pluginId', '插件 id')} error={errors().plugin} required>
            {(control) => (
              <input
                class="field-input tasks-mono"
                id={control.id}
                aria-describedby={control['aria-describedby']}
                aria-invalid={control['aria-invalid']}
                value={plugin()}
                placeholder="backup"
                autocomplete="off"
                onInput={(event) => setPlugin(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label={tt('form.pluginMethod', '插件方法')} error={errors().method} required>
            {(control) => (
              <input
                class="field-input tasks-mono"
                id={control.id}
                aria-describedby={control['aria-describedby']}
                aria-invalid={control['aria-invalid']}
                value={pluginMethod()}
                placeholder="backup.create"
                autocomplete="off"
                onInput={(event) => setPluginMethod(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label={tt('form.params', '参数（JSON 对象，可留空）')} error={errors().params}>
            {(control) => (
              <textarea
                class="field-input tasks-mono"
                id={control.id}
                aria-describedby={control['aria-describedby']}
                aria-invalid={control['aria-invalid']}
                rows={3}
                placeholder='{"scope":"files"}'
                value={params()}
                onInput={(event) => setParams(event.currentTarget.value)}
              />
            )}
          </Field>
        </Show>

        <Field label={tt('form.schedule', '时间表达式（分 时 日 月 周）')} error={errors().schedule} required>
          {(control) => (
            <div class="tasks-schedule">
              <div class="tasks-preset-row" role="group" aria-label={tt('form.schedulePresets', '常用时间')}>
                <For each={SCHEDULE_PRESETS}>
                  {([label, expr]) => (
                    <button
                      type="button"
                      class="tasks-preset"
                      aria-pressed={!customSchedule() && schedule() === expr ? 'true' : 'false'}
                      onClick={() => choosePreset(expr)}
                    >
                      {label}
                    </button>
                  )}
                </For>
                <button
                  type="button"
                  class="tasks-preset tasks-preset-custom"
                  aria-pressed={customSchedule() ? 'true' : 'false'}
                  aria-expanded={customSchedule() ? 'true' : 'false'}
                  onClick={() => setCustomSchedule((open) => !open)}
                >
                  {tt('form.custom', '自定义')} <span aria-hidden="true">{customSchedule() ? '▴' : '▾'}</span>
                </button>
              </div>
              <Show when={customSchedule()}>
                <input
                  class="field-input tasks-mono"
                  id={control.id}
                  aria-describedby={control['aria-describedby']}
                  aria-invalid={control['aria-invalid']}
                  value={schedule()}
                  placeholder="0 3 * * *"
                  autocomplete="off"
                  onInput={(event) => setSchedule(event.currentTarget.value)}
                />
                <p class="tasks-form-hint">
                  {tt('form.scheduleExample', '常用示例：0 3 * * *（每天 03:00）· 0 */6 * * *（每 6 小时）· 0 3 * * 1（每周一）')}
                  <Show when={schedule().trim() && !validateCron(schedule())}>
                    <span class="tasks-valid"> ✓ {tt('form.scheduleValid', '格式有效')}</span>
                  </Show>
                </p>
              </Show>
              <Show when={!customSchedule()}>
                <p class="tasks-form-hint tasks-mono">
                  {schedule() || tt('form.scheduleEmpty', '选一个常用时间，或展开「自定义」')}
                </p>
              </Show>
            </div>
          )}
        </Field>

        <Field
          label={tt('form.comment', '备注（可选）')}
          help={type() === 'plugin' && !isEdit() ? tt('form.commentName', '插件任务会把它作为任务名。') : undefined}
        >
          {(control) => (
            <input
              class="field-input"
              id={control.id}
              aria-describedby={control['aria-describedby']}
              value={comment()}
              placeholder={tt('form.commentPlaceholder', '例如：每日备份')}
              autocomplete="off"
              readonly={isEdit()}
              onInput={(event) => setComment(event.currentTarget.value)}
            />
          )}
        </Field>
        </fieldset>

        <div class="tasks-form-actions">
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()} disabled={props.busy}>
            {tt('form.cancel', '取消')}
          </button>
          <button type="submit" class="btn btn-primary" disabled={props.locked || props.busy}>
            {props.busy
              ? tt('form.saving', '保存中…')
              : isEdit()
                ? tt('form.saveEdit', '保存修改')
                : type() === 'plugin'
                  ? tt('form.createPlugin', '创建内核任务')
                  : tt('form.create', '新增任务')}
          </button>
        </div>
      </form>
    </Drawer>
  )
}
