// 此 key 对应旧模块 web/calendar.js。
// 运维日历：把散落在 cron 插件、内核 scheduler、backup.schedule、ssl 续期的定时任务
// 聚合成一张「全局任务时间线」月视图，回答「下周有什么会自动跑」。
//
// 数据源（全部现有端点，不改后端）：
// - GET /api/v1/scheduler/tasks：内核 ADR-0019 的权威聚合点（plugin 型任务 / backup /
//   cert_renew / audit_clean），含 next_run_at / last_run_at / last_result；
// - POST /api/v1/invoke/cron/cron.list：crontab 的 shell / http 型任务，只有 5 段表达式，
//   内核不提供下次 / 上次时间——详情里照实标「未知」，日历只按日 / 周 / 月字段推算「哪天会跑」。
//
// 纪律：不轮询（G-19）；下次 / 上次取不到标「未知」不编造；两源独立成败；
// 卸载作废在途响应；手机窄屏网格转日程清单，触摸目标 ≥44px。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { apiGet, invoke, toApiError } from '../../api/client'
import { EmptyState, ErrorState, Loading, Modal } from '../../components'
import { t } from '../../i18n'
import {
  WEEKDAYS,
  cronRunsOn,
  dateKey,
  daysInMonth,
  firstWeekday,
  fmtLocal,
  humanCron,
  keyFromISO,
} from './cron'
import './calendar.css'

/** 本视图取词：key 用 calendar. 前缀；缺项回退中文，绝不显示 key 名。 */
function tt(key: string, fallback: string, params?: Record<string, string | number>): string {
  return t(`calendar.${key}`, params, fallback)
}

interface SchedulerTask {
  id: string
  name: string
  plugin: string
  method: string
  schedule?: string
  interval_s?: number
  enabled: boolean
  next_run_at: string
  last_run_at?: string
  last_result?: string
  missed_count: number
}

interface CronEntry {
  index: number
  schedule: string
  command: string
  comment?: string
  enabled: boolean
  type: string
}

interface CronListResult {
  entries: CronEntry[]
  count: number
  warning?: string
}

type SourceKind = 'kernel' | 'plugin' | 'crontab'

interface CalendarTask {
  id: string
  name: string
  kind: SourceKind
  sourceLabel: string
  plugin: string
  method: string
  schedule: string
  period: string
  enabled: boolean
  nextAt: string
  lastAt: string
  lastResult: string
  command: string
  index: number | null
  target: string
}

const RESULT_TEXT: Record<string, string> = {
  ok: '成功',
  failed: '失败',
  timeout: '超时',
  skipped: '跳过（上次未完成）',
  missed: '错过（停机未补跑）',
}

function sourceOf(task: Pick<CalendarTask, 'plugin' | 'method' | 'kind'>): { label: string; kind: SourceKind } {
  if (task.kind === 'crontab') return { label: tt('source.crontab', '系统计划任务'), kind: 'crontab' }
  if (task.plugin === 'kore') {
    if (task.method === 'cert.renew_due') return { label: tt('source.kernelCert', '内核 · 证书续期'), kind: 'kernel' }
    if (task.method === 'audit.clean') return { label: tt('source.kernelAudit', '内核 · 审计清理'), kind: 'kernel' }
    return { label: tt('source.kernel', '内核任务'), kind: 'kernel' }
  }
  if (task.plugin === 'backup') return { label: tt('source.backup', '备份插件'), kind: 'plugin' }
  if (task.plugin === 'ssl') return { label: tt('source.ssl', 'SSL 插件'), kind: 'plugin' }
  if (task.plugin === 'cron') return { label: tt('source.cronPlugin', '计划任务插件'), kind: 'plugin' }
  return { label: task.plugin ? tt('source.plugin', '插件 · {id}', { id: task.plugin }) : tt('source.unknown', '未知来源'), kind: 'plugin' }
}

function targetOf(task: Pick<CalendarTask, 'plugin' | 'method' | 'kind'>): string {
  if (task.kind === 'crontab' || task.plugin === 'cron') return '#/tasks'
  if (task.plugin === 'backup') return '#/files/backup'
  if (task.plugin === 'ssl' || (task.method || '').startsWith('cert.')) return '#/security/ssl'
  if (task.plugin === 'kore') return '#/settings'
  return '#/store'
}

function normalizeScheduler(raw: SchedulerTask): CalendarTask {
  const source = sourceOf({ plugin: raw.plugin || '', method: raw.method || '', kind: 'kernel' })
  const task: CalendarTask = {
    id: raw.id || '',
    name: raw.name || raw.method || raw.id || tt('task.unnamed', '(未命名任务)'),
    kind: source.kind,
    sourceLabel: source.label,
    plugin: raw.plugin || '',
    method: raw.method || '',
    schedule: raw.schedule || '',
    period: raw.schedule || (raw.interval_s ? tt('period.seconds', '每 {n} 秒', { n: raw.interval_s }) : tt('period.unknown', '未知')),
    enabled: raw.enabled !== false,
    nextAt: raw.next_run_at || '',
    lastAt: raw.last_run_at || '',
    lastResult: raw.last_result || '',
    command: '',
    index: null,
    target: '',
  }
  task.target = targetOf(task)
  return task
}

function normalizeCrontab(raw: CronEntry): CalendarTask {
  const task: CalendarTask = {
    id: `cron-${raw.index}`,
    name: raw.comment || raw.command || tt('task.crontab', '系统计划任务'),
    kind: 'crontab',
    sourceLabel: tt('source.crontab', '系统计划任务'),
    plugin: 'cron',
    method: '',
    schedule: raw.schedule || '',
    period: raw.schedule || '',
    enabled: raw.enabled !== false,
    nextAt: '',
    lastAt: '',
    lastResult: '',
    command: raw.command || '',
    index: raw.index,
    target: '#/tasks',
  }
  return task
}

export default function CalendarView(): JSX.Element {
  const now = new Date()
  const [year, setYear] = createSignal(now.getFullYear())
  const [month, setMonth] = createSignal(now.getMonth())
  const [tasks, setTasks] = createSignal<CalendarTask[]>([])
  const [loading, setLoading] = createSignal(false)
  const [loaded, setLoaded] = createSignal(false)
  const [fatalError, setFatalError] = createSignal('')
  const [sourceNotes, setSourceNotes] = createSignal<string[]>([])
  const [detailId, setDetailId] = createSignal('')

  let disposed = false
  let generation = 0

  async function load(): Promise<void> {
    const gen = ++generation
    setLoading(true)
    setFatalError('')
    setSourceNotes([])
    setTasks([])
    const notes: string[] = []
    const collected: CalendarTask[] = []
    let failures = 0

    const sched = apiGet<{ tasks?: SchedulerTask[] }>('/api/v1/scheduler/tasks')
      .then((data) => {
        const list = Array.isArray(data.tasks) ? data.tasks : []
        list.forEach((item) => collected.push(normalizeScheduler(item)))
        notes.push(tt('source.schedCount', '内核调度任务 {n} 条', { n: list.length }))
      })
      .catch((err: unknown) => {
        failures++
        notes.push(tt('source.schedFailed', '内核调度任务读取失败：{e}', { e: toApiError(err).message }))
      })

    const cron = invoke<CronListResult>('cron', 'list', {})
      .then((data) => {
        const list = Array.isArray(data.entries) ? data.entries : []
        list.forEach((item) => collected.push(normalizeCrontab(item)))
        notes.push(tt('source.cronCount', '系统计划任务 {n} 条', { n: list.length }))
        if (data.warning) notes.push(tt('source.cronWarning', '系统计划任务受限：{w}', { w: data.warning }))
      })
      .catch(() => {
        // 插件未装 / 无 crontab 权限：不打断整个日历，空态与来源说明会解释。
        notes.push(tt('source.cronUnavailable', '系统计划任务不可用（插件未装或无权读取）'))
      })

    await Promise.all([sched, cron])
    if (disposed || gen !== generation) return
    setTasks(collected)
    setSourceNotes(notes)
    setLoading(false)
    setLoaded(true)
    if (failures >= 2) setFatalError(notes.join('；'))
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      generation++
    }
  })

  const byId = createMemo(() => {
    const map = new Map<string, CalendarTask>()
    tasks().forEach((task) => map.set(task.id, task))
    return map
  })

  const groups = createMemo(() => {
    const map = new Map<string, CalendarTask[]>()
    const place = (task: CalendarTask, key: string) => {
      if (!key) return
      const list = map.get(key) ?? []
      if (list.some((item) => item.id === task.id)) return
      list.push(task)
      map.set(key, list)
    }
    const y = year()
    const m = month()
    const days = daysInMonth(y, m)
    for (const task of tasks()) {
      if (task.kind !== 'crontab') {
        // 下次执行日总是精确落格（来自内核权威字段）。
        place(task, keyFromISO(task.nextAt))
        // 重复任务按 cron 在「当前显示月」递推标日；无 cron 的 interval 任务只标 next_at。
        if (task.schedule && task.schedule.split(/\s+/).length === 5) {
          for (let day = 1; day <= days; day++) {
            if (cronRunsOn(task.schedule, new Date(y, m, day))) place(task, dateKey(y, m, day))
          }
        }
      } else {
        // crontab 无 next / last：只按 cron 的日 / 周 / 月字段标日期，不编造时分。
        for (let day = 1; day <= days; day++) {
          if (cronRunsOn(task.schedule, new Date(y, m, day))) place(task, dateKey(y, m, day))
        }
      }
    }
    return map
  })

  const agenda = createMemo(() => {
    const y = year()
    const m = month()
    const days = daysInMonth(y, m)
    const out: { key: string; day: number; tasks: CalendarTask[] }[] = []
    for (let day = 1; day <= days; day++) {
      const key = dateKey(y, m, day)
      const list = groups().get(key)
      if (list && list.length > 0) out.push({ key, day, tasks: list })
    }
    return out
  })

  const detail = createMemo(() => (detailId() ? byId().get(detailId()) ?? null : null))

  function shiftMonth(delta: number): void {
    const d = new Date(year(), month() + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth())
    setDetailId('')
  }

  function goToday(): void {
    const d = new Date()
    setYear(d.getFullYear())
    setMonth(d.getMonth())
    setDetailId('')
  }

  function navigate(target: string): void {
    setDetailId('')
    window.location.hash = target
  }

  const monthLabel = () => tt('month', '{y} 年 {m} 月', { y: year(), m: month() + 1 })
  const todayKey = () => {
    const d = new Date()
    return dateKey(d.getFullYear(), d.getMonth(), d.getDate())
  }
  const cells = createMemo(() => {
    const lead = firstWeekday(year(), month())
    const days = daysInMonth(year(), month())
    const list: (number | null)[] = []
    for (let i = 0; i < lead; i++) list.push(null)
    for (let day = 1; day <= days; day++) list.push(day)
    while (list.length % 7 !== 0) list.push(null)
    return list
  })

  return (
    <section class="calendar-view">
      <header class="calendar-head">
        <div class="calendar-head-text">
          <h1 class="calendar-title">{tt('title', '运维日历')}</h1>
          <p class="calendar-sub">
            {tt('subtitle', '所有会自动跑的任务，一张图看完 · 点任务看详情与跳转')}
          </p>
        </div>
        <div class="calendar-nav" role="group" aria-label={tt('nav.label', '切换月份')}>
          <button type="button" class="btn btn-ghost" onClick={() => shiftMonth(-1)} aria-label={tt('nav.prev', '上月')}>
            ‹ {tt('nav.prevShort', '上月')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={goToday}>
            {tt('nav.today', '今天')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => shiftMonth(1)} aria-label={tt('nav.next', '下月')}>
            {tt('nav.nextShort', '下月')} ›
          </button>
          <span class="calendar-month" aria-live="polite">{monthLabel()}</span>
        </div>
      </header>

      <div class="calendar-legend" aria-label={tt('legend.label', '来源图例')}>
        <span class="calendar-legend-item">
          <i class="calendar-dot is-kernel" aria-hidden="true" />
          {tt('legend.kernel', '内核任务')}
        </span>
        <span class="calendar-legend-item">
          <i class="calendar-dot is-plugin" aria-hidden="true" />
          {tt('legend.plugin', '插件任务')}
        </span>
        <span class="calendar-legend-item">
          <i class="calendar-dot is-crontab" aria-hidden="true" />
          {tt('legend.crontab', '系统计划任务')}
        </span>
      </div>

      <Show when={loading() && !loaded()}>
        <Loading label={tt('loading', '正在读取任务')} />
      </Show>

      <Show when={fatalError()}>
        <ErrorState
          title={tt('error.title', '任务读取失败')}
          message={fatalError()}
          hint={tt('error.hint', '确认 Kore 服务在运行后重试；插件未安装时日历仍可使用内核任务。')}
          onRetry={() => void load()}
        />
      </Show>

      <Show when={loaded() && !fatalError() && tasks().length === 0}>
        <EmptyState
          title={tt('empty.title', '还没有任何定时任务')}
          description={tt('empty.desc', '创建后，它们会自动出现在这张日历上。先去「计划任务」建一条，或安装计划任务插件管理系统 crontab。')}
          actionText={tt('empty.action', '去创建计划任务')}
          href="#/tasks"
        />
        <Show when={sourceNotes().length > 0}>
          <p class="calendar-foot">{sourceNotes().join('；')}</p>
        </Show>
      </Show>

      <Show when={loaded() && !fatalError() && tasks().length > 0}>
        <div class="calendar-grid" aria-label={monthLabel()}>
          <For each={WEEKDAYS}>
            {(weekday) => (
              <div class="calendar-week">
                {weekday}
              </div>
            )}
          </For>
          <For each={cells()}>
            {(day) => (
              <div
                class={{
                  'calendar-cell': true,
                  'is-out': day === null,
                  'is-today': day !== null && dateKey(year(), month(), day) === todayKey(),
                }}
              >
                <Show when={day !== null}>
                  <span class="calendar-daynum">{day}</span>
                  <div class="calendar-chips">
                    <For each={groups().get(dateKey(year(), month(), day as number)) ?? []}>
                      {(task) => (
                        <button
                          type="button"
                          class={`calendar-chip is-${task.kind}`}
                          title={`${task.sourceLabel} · ${task.period || tt('period.unknown', '周期未知')}`}
                          aria-label={tt('chip.aria', '{name}（{source}）', { name: task.name, source: task.sourceLabel })}
                          onClick={() => setDetailId(task.id)}
                        >
                          <i class="calendar-dot" aria-hidden="true" />
                          <span class="calendar-chip-text">{task.name}</span>
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
              </div>
            )}
          </For>
        </div>

        <div class="calendar-agenda" aria-label={tt('agenda.label', '本月任务日程')}>
          <Show
            when={agenda().length > 0}
            fallback={<p class="calendar-hint">{tt('agenda.empty', '本月没有任务执行。')}</p>}
          >
            <For each={agenda()}>
              {(group) => (
                <div class="calendar-agenda-day">
                  <div class="calendar-agenda-date">
                    {tt('agenda.day', '{m} 月 {d} 日', { m: month() + 1, d: group.day })}
                  </div>
                  <For each={group.tasks}>
                    {(task) => (
                      <button
                        type="button"
                        class={`calendar-agenda-item is-${task.kind}`}
                        onClick={() => setDetailId(task.id)}
                      >
                        <i class="calendar-dot" aria-hidden="true" />
                        <span class="calendar-agenda-name">{task.name}</span>
                        <span class="calendar-agenda-source">{task.sourceLabel}</span>
                      </button>
                    )}
                  </For>
                </div>
              )}
            </For>
          </Show>
        </div>

        <p class="calendar-foot" title={tt('foot.title', '只聚合现有端点，不新增后端')}>
          {tt('foot.summary', '共 {n} 条任务', { n: tasks().length })}
          {sourceNotes().length ? ` · ${sourceNotes().join('；')}` : ''}
          {tt('foot.note', ' · 下次执行 / 上次结果取自内核，取不到标「未知」')}
        </p>
      </Show>

      <Modal
        open={detail() !== null}
        title={detail()?.name}
        onClose={() => setDetailId('')}
        footer={
          <>
            <button type="button" class="btn" onClick={() => detail() && navigate(detail()!.target)}>
              {tt('detail.goto', '去对应页面')}
            </button>
            <button type="button" class="btn btn-ghost" onClick={() => setDetailId('')}>
              {tt('detail.close', '关闭')}
            </button>
          </>
        }
      >
        <Show when={detail()}>
          {(task) => (
            <dl class="calendar-detail">
              <dt>{tt('detail.source', '任务来源')}</dt>
              <dd>
                {task().sourceLabel}
                {task().plugin ? `（${task().plugin}${task().method ? ` / ${task().method}` : ''}）` : ''}
              </dd>
              <dt>{tt('detail.period', '重复周期')}</dt>
              <dd>{humanCron(task().schedule) || task().period || tt('period.unknown', '未知')}</dd>
              <Show when={task().schedule}>
                <dt>{tt('detail.expression', '表达式')}</dt>
                <dd class="calendar-mono">{task().schedule}</dd>
              </Show>
              <dt>{tt('detail.next', '下次执行')}</dt>
              <dd>
                {fmtLocal(task().nextAt) || tt('period.unknown', '未知')}
                {task().kind === 'crontab' ? tt('detail.crontabNext', '（系统 crontab 调度，内核不提供精确时间）') : ''}
              </dd>
              <dt>{tt('detail.last', '上次结果')}</dt>
              <dd>
                {(task().lastResult ? RESULT_TEXT[task().lastResult] ?? task().lastResult : tt('period.unknown', '未知')) +
                  (task().lastAt ? ` · ${fmtLocal(task().lastAt)}` : '')}
              </dd>
              <dt>{tt('detail.state', '当前状态')}</dt>
              <dd>{task().enabled ? tt('detail.enabled', '已启用') : tt('detail.disabled', '已停用')}</dd>
              <Show when={task().command}>
                <dt>{tt('detail.command', '执行命令')}</dt>
                <dd class="calendar-mono calendar-break">{task().command}</dd>
              </Show>
            </dl>
          )}
        </Show>
      </Modal>
    </section>
  )
}
