// 此 key 对应旧模块 web/tasks.js。
// 计划任务：系统 crontab（cron 插件）与内核调度任务（ADR-0019）的统一入口。
// - 新建 / 编辑 / 启停 / 批量启停 / 立即执行 / 删除 / 修复路径；
// - 执行结果与关键日志、逐次执行历史（cron.runlog）、系统 cron 启动日志（cron.logs）；
// - 内核任务：列表 / 立即执行 / 执行历史 / 改计划 / 删除；
// - 依赖插件未安装时给可操作空态；权限不足时只读锁定并说明怎么授权。
// 不轮询（G-19）：所有数据在挂载与用户操作后读取；卸载时作废在途响应。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import type {
  CronAddResult,
  CronEntry,
  CronListResult,
  CronLogEntry,
  CronLogsResult,
  CronMigrateResult,
  CronRemoveResult,
  CronReplaceResult,
  CronTemplate,
  CronTemplatesResult,
  CronToggleResult,
  InstalledPlugin,
  RunRecord,
  RunlogEntry,
  RunlogResult,
  SchedulerTask,
} from './api'
import {
  availabilityOf,
  batchCronTasks,
  createSchedulerTask,
  deleteSchedulerTask,
  fetchPlugins,
  invokeCron,
  listSchedulerTasks,
  runCronTask,
  runSchedulerTask,
  schedulerRuns,
} from './api'
import type { LatestRun } from './CronList'
import CronList from './CronList'
import RunPanel, { emptyRunPanel } from './RunPanel'
import type { RunPanelState } from './RunPanel'
import SchedEditDialog from './SchedEditDialog'
import SchedList from './SchedList'
import TaskForm from './TaskForm'
import type { TaskFormSeed, TaskSubmission } from './TaskForm'
import {
  BUILTIN_PRESETS,
  commandNeedsPathFix,
  entryAbnormal,
  humanTime,
  recordFromRun,
  recordFromRunlog,
  recordFromSchedRun,
  runVerdict,
  schedAbnormal,
  schedName,
  schedStatus,
  tt,
} from './format'
import type { QuickPreset } from './format'
import { toApiError } from '../../api/client'
import './tasks.css'

interface RunlogState {
  available: boolean | null
  entries: RunlogEntry[]
  note: string
  loading: boolean
  error: string
  failuresOnly: boolean
}

interface LogsState {
  available: boolean | null
  source: string
  entries: CronLogEntry[]
  note: string
  loading: boolean
  error: string
}

interface ConfirmState {
  title: string
  message: string
  detail?: string
  error?: string
  confirmText?: string
  tone?: 'default' | 'danger'
  busy?: boolean
  onConfirm: () => Promise<void> | void
}

/** 权限类失败识别：E_UNAUTHORIZED / E_NEED_ROOT / 权限错误都算，填完才报错不行。 */
function permissionProblem(text: string): string {
  const msg = String(text || '')
  if (!msg) return ''
  if (/E_UNAUTHORIZED|E_NEED_ROOT|E_PERM|权限|permission|not permitted|must be root|需要 root/i.test(msg)) return msg
  return ''
}

function errText(err: unknown): string {
  const api = toApiError(err)
  return api.code && !api.message.startsWith(api.code) ? `${api.code}：${api.message}` : api.message
}

function templateToPreset(item: CronTemplate): QuickPreset | null {
  if (!item.id || !item.name || !item.schedule || (item.type !== 'shell' && item.type !== 'http')) return null
  let why = item.description || ''
  if (item.type === 'shell' && commandNeedsPathFix(item.command ?? '')) {
    why = tt(
      'quick.pathWarn',
      '注意：命令里的 /var/www、/var/backups 不是 Kore 的实际路径，必须先改成你的站点目录与备份目录，否则到点会失败',
    )
  }
  return {
    id: item.id,
    name: item.name,
    why,
    type: item.type,
    schedule: item.schedule,
    command: item.command,
    url: item.url,
    method: 'GET',
    comment: item.comment || item.name,
  }
}

export default function TasksView(): JSX.Element {
  let disposed = false
  let cronGen = 0
  let schedGen = 0
  let runlogGen = 0
  let logsGen = 0

  // ===== 插件可用性 =====
  const [plugins, setPlugins] = createSignal<InstalledPlugin[]>([])
  const [pluginsLoaded, setPluginsLoaded] = createSignal(false)
  const [pluginsError, setPluginsError] = createSignal('')
  const cronAvail = createMemo(() => availabilityOf(plugins(), 'cron'))

  // ===== crontab 列表 =====
  const [entries, setEntries] = createSignal<CronEntry[]>([])
  const [cronLoading, setCronLoading] = createSignal(false)
  const [cronWarning, setCronWarning] = createSignal('')
  const [cronError, setCronError] = createSignal('')
  const [locked, setLocked] = createSignal(false)
  const [lockReason, setLockReason] = createSignal('')
  const [stablePath, setStablePath] = createSignal('')
  const [selected, setSelected] = createSignal<number[]>([])
  const [filterAbnormal, setFilterAbnormal] = createSignal(false)
  const [localRuns, setLocalRuns] = createSignal<Record<number, RunRecord>>({})
  const [backupPath, setBackupPath] = createSignal('')
  // 行内反馈条替代全局 Toast：本视图自带可见状态，不依赖 App 是否挂载 ToastRegion。
  const [status, setStatus] = createSignal<{ text: string; tone: 'ok' | 'fail' | 'warn' | 'info' } | null>(null)
  const notify = (tone: 'ok' | 'fail' | 'warn' | 'info') => (text: string) => setStatus({ text, tone })
  const toast = { success: notify('ok'), error: notify('fail'), warning: notify('warn'), info: notify('info') }

  // ===== 内核调度任务 =====
  const [schedTasks, setSchedTasks] = createSignal<SchedulerTask[]>([])
  const [schedLoading, setSchedLoading] = createSignal(false)
  const [schedError, setSchedError] = createSignal('')
  const [schedEdit, setSchedEdit] = createSignal<SchedulerTask | null>(null)

  // ===== 执行历史 / 系统日志 =====
  const [runlog, setRunlog] = createSignal<RunlogState>({
    available: null,
    entries: [],
    note: '',
    loading: false,
    error: '',
    failuresOnly: false,
  })
  const [logs, setLogs] = createSignal<LogsState>({
    available: null,
    source: '',
    entries: [],
    note: '',
    loading: false,
    error: '',
  })

  // ===== 结果面板 / 表单 / 确认框 =====
  const [result, setResult] = createSignal<RunPanelState>(emptyRunPanel())
  const [confirm, setConfirm] = createSignal<ConfirmState | null>(null)
  const [formOpen, setFormOpen] = createSignal(false)
  const [formEditing, setFormEditing] = createSignal<CronEntry | null>(null)
  const [formSeed, setFormSeed] = createSignal<TaskFormSeed | null>(null)
  const [formBusy, setFormBusy] = createSignal(false)

  // ===== 常用预设 =====
  const [templates, setTemplates] = createSignal<QuickPreset[]>(BUILTIN_PRESETS)
  const [templateNote, setTemplateNote] = createSignal('')

  // ===== 派生 =====
  const latestOf = (entry: CronEntry): LatestRun | null => {
    const local = localRuns()[entry.index]
    if (local) return { record: local, scheduled: false }
    const name = entry.task_name || entry.comment || entry.command
    if (!name) return null
    const hit = runlog().entries.find((item) => item.task_name === name)
    return hit ? { record: recordFromRunlog(hit), scheduled: true } : null
  }
  const abnormalCount = createMemo(() =>
    entries().filter((entry) => entryAbnormal(entry, latestOf(entry)?.record ?? null)).length,
  )
  const schedAbnormalCount = createMemo(() => schedTasks().filter((task) => schedAbnormal(task)).length)
  const enabledCount = createMemo(() => entries().filter((entry) => entry.enabled !== false).length)
  const runlogShown = createMemo(() => {
    const state = runlog()
    return state.failuresOnly
      ? state.entries.filter((entry) => runVerdict(recordFromRunlog(entry)).tone === 'fail')
      : state.entries
  })

  // ===== 读取 =====
  async function boot(): Promise<void> {
    setPluginsError('')
    let cronReady = false
    try {
      const list = await fetchPlugins()
      if (disposed) return
      setPlugins(list)
      // Solid 2.0 的 signal 读取要等 flush 才看到新值，这里直接用本次结果判定。
      cronReady = availabilityOf(list, 'cron') === 'ready'
    } catch (err) {
      if (disposed) return
      setPlugins([])
      setPluginsError(errText(err))
    } finally {
      if (!disposed) setPluginsLoaded(true)
    }
    if (disposed) return
    if (cronReady) {
      void loadCron()
      loadTemplates()
    }
    void loadSched()
  }

  async function loadCron(): Promise<void> {
    const gen = ++cronGen
    setCronLoading(true)
    setCronError('')
    try {
      const data = await invokeCron<CronListResult>('list')
      if (disposed || gen !== cronGen) return
      setEntries(Array.isArray(data.entries) ? data.entries : [])
      setStablePath(data.stable_path ?? '')
      setSelected([])
      const blocked = permissionProblem(data.warning ?? '')
      setLocked(!!blocked)
      setLockReason(blocked ? (data.warning ?? '') : '')
      setCronWarning(blocked ? '' : (data.warning ?? ''))
      void loadRunlog()
      void loadLogs()
    } catch (err) {
      if (disposed || gen !== cronGen) return
      const api = toApiError(err)
      const blocked = permissionProblem(`${api.code} ${api.message}`)
      setEntries([])
      if (blocked) {
        setLocked(true)
        setLockReason(api.message)
        setCronError('')
      } else {
        setLocked(false)
        setLockReason('')
        setCronError(api.message)
      }
    } finally {
      if (!disposed && gen === cronGen) setCronLoading(false)
    }
  }

  async function loadSched(): Promise<void> {
    const gen = ++schedGen
    setSchedLoading(true)
    setSchedError('')
    try {
      const data = await listSchedulerTasks()
      if (disposed || gen !== schedGen) return
      setSchedTasks(Array.isArray(data.tasks) ? data.tasks : [])
    } catch (err) {
      if (disposed || gen !== schedGen) return
      setSchedTasks([])
      setSchedError(errText(err))
    } finally {
      if (!disposed && gen === schedGen) setSchedLoading(false)
    }
  }

  async function loadRunlog(): Promise<void> {
    const gen = ++runlogGen
    setRunlog((prev) => ({ ...prev, loading: true, error: '' }))
    try {
      const data = await invokeCron<RunlogResult>('runlog', { limit: 50 })
      if (disposed || gen !== runlogGen) return
      setRunlog((prev) => ({
        available: !!data.available,
        entries: Array.isArray(data.entries) ? data.entries : [],
        note: data.note ?? '',
        loading: false,
        error: '',
        failuresOnly: prev.failuresOnly,
      }))
    } catch (err) {
      if (disposed || gen !== runlogGen) return
      setRunlog((prev) => ({ ...prev, available: false, entries: [], loading: false, error: errText(err) }))
    }
  }

  async function loadLogs(): Promise<void> {
    const gen = ++logsGen
    setLogs((prev) => ({ ...prev, loading: true, error: '' }))
    try {
      const data = await invokeCron<CronLogsResult>('logs', { limit: 50 })
      if (disposed || gen !== logsGen) return
      setLogs({
        available: !!data.available,
        source: data.source ?? '',
        entries: Array.isArray(data.entries) ? data.entries : [],
        note: data.note ?? '',
        loading: false,
        error: '',
      })
    } catch (err) {
      if (disposed || gen !== logsGen) return
      setLogs({ available: false, source: '', entries: [], note: '', loading: false, error: errText(err) })
    }
  }

  function loadTemplates(): void {
    void invokeCron<CronTemplatesResult>('templates')
      .then((data) => {
        if (disposed) return
        const list = (data.templates ?? []).map(templateToPreset).filter((item): item is QuickPreset => item !== null)
        if (list.length > 0) {
          setTemplates(list)
          setTemplateNote(tt('quick.fromPlugin', '来自插件模板 · {n} 个', { n: String(list.length) }))
        }
      })
      .catch(() => {
        // 插件版本旧 / 不可用：保留内置预设，不白屏、不报错打断主流程。
        if (!disposed) setTemplateNote(tt('quick.builtin', '内置预设（插件模板不可用） · {n} 个', { n: String(BUILTIN_PRESETS.length) }))
      })
  }

  // ===== 选择 =====
  function toggleSelect(index: number, checked: boolean): void {
    setSelected((prev) => (checked ? [...new Set([...prev, index])] : prev.filter((item) => item !== index)))
  }

  function selectAll(checked: boolean): void {
    setSelected(checked ? entries().map((entry) => entry.index) : [])
  }

  // ===== 确认框 =====
  function askConfirm(state: ConfirmState): void {
    setConfirm({ ...state, busy: false, error: '' })
  }

  async function runConfirm(): Promise<void> {
    const current = confirm()
    if (!current || current.busy) return
    setConfirm({ ...current, busy: true, error: '' })
    try {
      await current.onConfirm()
      setConfirm(null)
    } catch (err) {
      setConfirm({ ...current, busy: false, error: errText(err) })
    }
  }

  // ===== crontab 写操作 =====
  async function toggleEntry(entry: CronEntry): Promise<void> {
    if (locked()) return
    const next = !entry.enabled
    setEntries((list) => list.map((item) => (item.index === entry.index ? { ...item, enabled: next } : item)))
    try {
      const data = await invokeCron<CronToggleResult>(next ? 'enable' : 'disable', { index: entry.index })
      if (data.backup_path) setBackupPath(data.backup_path)
      toast.success(
        tt(next ? 'action.enabled' : 'action.disabled', '第 {n} 条任务已{state}', {
          n: String(entry.index),
          state: next ? tt('action.enableWord', '启用') : tt('action.disableWord', '停用'),
        }) + (data.changed ? '' : tt('action.unchanged', '（状态未变化）')),
      )
      await loadCron()
    } catch (err) {
      setEntries((list) => list.map((item) => (item.index === entry.index ? { ...item, enabled: entry.enabled } : item)))
      toast.error(tt('action.toggleFailed', '操作失败，已恢复原状态：{e}', { e: errText(err) }))
    }
  }

  function removeEntry(entry: CronEntry): void {
    askConfirm({
      title: tt('confirm.deleteTitle', '删除任务'),
      message: tt('confirm.deleteMsg', '确认删除第 {n} 条任务？删除前会自动备份 crontab。', { n: String(entry.index) }),
      detail: `${entry.schedule}  ${entry.command}`,
      confirmText: tt('confirm.deleteOk', '删除'),
      tone: 'danger',
      onConfirm: async () => {
        const data = await invokeCron<CronRemoveResult>('remove', { index: entry.index })
        if (data.backup_path) setBackupPath(data.backup_path)
        if (formEditing()?.index === entry.index) closeForm()
        toast.success(tt('action.deleted', '已删除第 {n} 条任务', { n: String(entry.index) }))
        await loadCron()
      },
    })
  }

  function runEntry(entry: CronEntry): void {
    if (locked()) return
    if (entry.enabled === false) {
      toast.warning(tt('action.disabledRun', '该任务已停用，先点「启用」再执行'))
      return
    }
    const again = !!latestOf(entry)
    askConfirm({
      title: again ? tt('confirm.rerunTitle', '再执行一次') : tt('confirm.runTitle', '立即执行'),
      message: tt('confirm.runMsg', '将{again}执行第 {n} 条任务（同步，最长 60 秒）。', {
        again: again ? tt('confirm.runAgain', '再') : tt('confirm.runNow', '立即'),
        n: String(entry.index),
      }),
      detail: entry.command,
      confirmText: tt('confirm.runOk', '执行'),
      onConfirm: async () => {
        try {
          const data = await runCronTask(entry.index)
          const record = recordFromRun(data)
          setLocalRuns((prev) => ({ ...prev, [entry.index]: record }))
          showCronResult(entry, record)
          const verdict = runVerdict(record)
          toast[verdict.tone === 'ok' ? 'success' : 'error'](
            tt('action.ran', '第 {n} 条任务{verdict}', { n: String(entry.index), verdict: verdict.short }),
          )
          void loadRunlog()
        } catch (err) {
          const api = toApiError(err)
          const record: RunRecord = {
            at: Date.now(),
            runnerError: api.message,
            exitCode: null,
            timedOut: false,
            durationMs: 0,
            command: entry.command,
            output: '',
            outputBytes: 0,
          }
          setLocalRuns((prev) => ({ ...prev, [entry.index]: record }))
          showCronResult(entry, record)
          toast.error(tt('action.runFailed', '立即执行失败：{e}', { e: api.message }))
        }
      },
    })
  }

  function showCronResult(entry: CronEntry, record: RunRecord): void {
    setResult({
      visible: true,
      kind: 'cron',
      title: tt('run.cronTitle', '第 {n} 条任务「{name}」', {
        n: String(entry.index),
        name: entry.comment || entry.command,
      }),
      index: entry.index,
      id: '',
      record,
      runs: [],
      note: '',
      loading: false,
      error: '',
    })
    scrollToResult()
  }

  function showRunLog(entry: CronEntry): void {
    const latest = latestOf(entry)
    if (!latest) {
      toast.warning(
        tt('action.noRun', '这条任务还没有执行记录：等到点执行，或点「立即执行」先跑一次，之后这里就能看到时间、退出码与关键输出'),
      )
      return
    }
    setResult({
      visible: true,
      kind: 'cron',
      title: tt('run.cronTitle', '第 {n} 条任务「{name}」', { n: String(entry.index), name: entry.comment || entry.command }),
      index: entry.index,
      id: '',
      record: latest.record,
      runs: [],
      note: '',
      loading: false,
      error: '',
    })
    scrollToResult()
  }

  function fixPaths(): void {
    if (locked()) return
    askConfirm({
      title: tt('confirm.fixTitle', '修复任务路径'),
      message: tt('confirm.fixMsg', '把任务里指向旧版本程序的路径改写到当前稳定路径？原 crontab 会先备份。'),
      confirmText: tt('confirm.fixOk', '修复'),
      onConfirm: async () => {
        const data = await invokeCron<CronMigrateResult>('migrate', {})
        if (data.backup_path) setBackupPath(data.backup_path)
        toast.success(
          data.rewritten
            ? tt('action.fixed', '已修复 {n} 条任务的程序路径', { n: String(data.rewritten) })
            : tt('action.nothingToFix', '没有需要修复的任务路径'),
        )
        await loadCron()
      },
    })
  }

  async function batch(action: 'enable' | 'disable'): Promise<void> {
    const ids = selected()
    if (ids.length === 0) {
      toast.warning(tt('action.selectFirst', '请先勾选要批量操作的任务'))
      return
    }
    try {
      const data = await batchCronTasks(action, ids)
      const ok = data.succeeded?.length ?? 0
      const bad = data.failed ?? []
      const detail = bad.length
        ? tt('action.batchDetail', '（{list}）', {
            list: bad.map((item) => tt('action.batchItem', '第 {n} 条：{e}', { n: String(item.id), e: item.error || '失败' })).join('；'),
          })
        : ''
      const message = tt('action.batchDone', '批量{action}：成功 {ok} 条，失败 {bad} 条{detail}', {
        action: action === 'enable' ? tt('action.enableWord', '启用') : tt('action.disableWord', '停用'),
        ok: String(ok),
        bad: String(bad.length),
        detail,
      })
      setSelected([])
      await loadCron()
      if (bad.length) toast.warning(message)
      else toast.success(message)
    } catch (err) {
      toast.error(tt('action.batchFailed', '批量操作未完成：{e}；可逐条点「启用 / 停用」。', { e: errText(err) }))
    }
  }

  // ===== 表单 =====
  function openCreate(seed: TaskFormSeed | null = null): void {
    if (locked()) return
    setFormEditing(null)
    setFormSeed(seed)
    setFormOpen(true)
  }

  function openEdit(entry: CronEntry): void {
    if (locked()) return
    setFormEditing(entry)
    setFormSeed(null)
    setFormOpen(true)
  }

  function closeForm(force = false): void {
    if (formBusy() && !force) return
    setFormOpen(false)
    setFormEditing(null)
    setFormSeed(null)
  }

  async function submitForm(submission: TaskSubmission): Promise<void> {
    if (submission.kind === 'replace') {
      askConfirm({
        title: tt('confirm.replaceTitle', '保存修改'),
        message: tt('confirm.replaceMsg', '确认用新的表达式与命令替换第 {n} 条任务？原备注会保留。', {
          n: String(submission.index),
        }),
        detail: `${submission.schedule}  ${submission.command}`,
        confirmText: tt('confirm.replaceOk', '替换'),
        onConfirm: async () => {
          const data = await invokeCron<CronReplaceResult>('replace', {
            index: submission.index,
            schedule: submission.schedule,
            command: submission.command,
          })
          if (data.backup_path) setBackupPath(data.backup_path)
          toast.success(tt('action.replaced', '已替换第 {n} 条任务', { n: String(submission.index) }))
          closeForm()
          await loadCron()
        },
      })
      return
    }
    setFormBusy(true)
    try {
      if (submission.kind === 'crontab') {
        const data = await invokeCron<CronAddResult>('add', { ...submission.payload })
        if (data.backup_path) setBackupPath(data.backup_path)
        toast.success(tt('action.added', '已新增任务：{s}', { s: submission.payload.schedule }))
        closeForm(true)
        await loadCron()
      } else {
        const input = submission.input
        const created = await createSchedulerTask({
          name: input.name,
          plugin: input.plugin,
          method: input.method,
          params: input.params,
          schedule: input.schedule,
          interval_s: 0,
          timeout_s: 300,
          enabled: true,
        })
        toast.success(tt('action.schedCreated', '已创建内核定时任务「{name}」（{id}）', { name: input.name, id: created.id }))
        closeForm(true)
        await loadSched()
      }
    } catch (err) {
      toast.error(tt('action.saveFailed', '保存失败：{e}', { e: errText(err) }))
    } finally {
      setFormBusy(false)
    }
  }

  // ===== 内核任务操作 =====
  function runSched(task: SchedulerTask): void {
    askConfirm({
      title: tt('confirm.schedRunTitle', '立即执行'),
      message: tt('confirm.schedRunMsg', '立即执行一次「{name}」？会真调用它的插件方法（不改下次执行时间）。', {
        name: schedName(task),
      }),
      detail: `${task.plugin}.${task.method}`,
      confirmText: tt('confirm.runOk', '执行'),
      onConfirm: async () => {
        try {
          const run = await runSchedulerTask(task.id, task.timeout_s)
          const record = recordFromSchedRun(run)
          const status = schedStatus(run.status)
          setResult({
            visible: true,
            kind: 'sched',
            title: tt('run.schedTitle', '内核定时任务「{name}」', { name: schedName(task) }),
            index: null,
            id: task.id,
            record,
            runs: [],
            note: '',
            loading: false,
            error: '',
          })
          toast[status.tone === 'ok' ? 'success' : 'error'](
            tt('action.schedRan', '「{name}」执行{state}', { name: schedName(task), state: status.short }),
          )
          scrollToResult()
        } catch (err) {
          const api = toApiError(err)
          setResult({
            visible: true,
            kind: 'sched',
            title: tt('run.schedTitle', '内核定时任务「{name}」', { name: schedName(task) }),
            index: null,
            id: task.id,
            record: {
              at: Date.now(),
              runnerError: api.message,
              exitCode: null,
              timedOut: false,
              durationMs: 0,
              command: '',
              output: '',
              outputBytes: 0,
              status: 'failed',
            },
            runs: [],
            note: '',
            loading: false,
            error: '',
          })
          toast.error(tt('action.schedRunFailed', '没能执行「{name}」：{e}', { name: schedName(task), e: api.message }))
          scrollToResult()
        } finally {
          void loadSched()
        }
      },
    })
  }

  function showSchedRuns(task: SchedulerTask): void {
    setResult({
      visible: true,
      kind: 'runs',
      title: tt('run.schedTitle', '内核定时任务「{name}」', { name: schedName(task) }),
      index: null,
      id: task.id,
      record: null,
      runs: [],
      note: '',
      loading: true,
      error: '',
    })
    scrollToResult()
    void schedulerRuns(task.id, 20)
      .then((data) => {
        if (disposed) return
        setResult((prev) =>
          prev.kind === 'runs' && prev.id === task.id
            ? { ...prev, runs: Array.isArray(data.runs) ? data.runs : [], note: data.note ?? '', loading: false }
            : prev,
        )
      })
      .catch((err: unknown) => {
        if (disposed) return
        setResult((prev) =>
          prev.kind === 'runs' && prev.id === task.id ? { ...prev, loading: false, error: errText(err) } : prev,
        )
      })
  }

  function showSchedLog(task: SchedulerTask): void {
    setResult({
      visible: true,
      kind: 'sched',
      title: tt('run.schedTitle', '内核定时任务「{name}」', { name: schedName(task) }),
      index: null,
      id: task.id,
      record: {
        at: task.last_run_at || Date.now(),
        runnerError: '',
        exitCode: null,
        timedOut: false,
        durationMs: 0,
        command: '',
        output: '',
        outputBytes: 0,
        status: task.last_result || '',
        error: '',
      },
      runs: [],
      note: '',
      loading: false,
      error: '',
    })
    scrollToResult()
  }

  function removeSched(task: SchedulerTask): void {
    askConfirm({
      title: tt('confirm.schedDeleteTitle', '删除内核任务'),
      message: tt('confirm.schedDeleteMsg', '删除内核定时任务「{name}」？删除后不再执行，要恢复只能重新创建。', {
        name: schedName(task),
      }),
      confirmText: tt('confirm.deleteOk', '删除'),
      tone: 'danger',
      onConfirm: async () => {
        await deleteSchedulerTask(task.id)
        toast.success(tt('action.schedDeleted', '已删除内核定时任务「{name}」', { name: schedName(task) }))
        await loadSched()
      },
    })
  }

  // ===== 小工具 =====
  function scrollToResult(): void {
    requestAnimationFrame(() => {
      if (disposed) return
      document.querySelector('.tasks-run-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  }

  function goStore(): void {
    window.location.hash = '#/store'
  }

  // 跨视图预填（G-33 A5）：monitor 等视图写 sessionStorage draft 再导航到本页。
  // 白名单字段直接填进表单，不自动提交、不自动创建；读完即删，避免下次进页又填。
  function applyTaskDraft(): void {
    let raw = ''
    try {
      raw = window.sessionStorage.getItem('kore:task-draft:v1') || ''
      if (!raw) return
      window.sessionStorage.removeItem('kore:task-draft:v1')
    } catch {
      return
    }
    let draft: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return
      draft = parsed as Record<string, unknown>
    } catch {
      return
    }
    const type = draft.type
    if (type !== 'shell' && type !== 'http' && type !== 'plugin') return
    const seed: TaskFormSeed = {
      type,
      schedule: typeof draft.schedule === 'string' ? draft.schedule : undefined,
      comment: typeof draft.comment === 'string' ? draft.comment : undefined,
    }
    if (type === 'plugin') {
      seed.plugin = typeof draft.plugin === 'string' ? draft.plugin : undefined
      seed.pluginMethod = typeof draft.method === 'string' ? draft.method : undefined
      if (draft.params && typeof draft.params === 'object') seed.params = JSON.stringify(draft.params)
    }
    setFormEditing(null)
    setFormSeed(seed)
    setFormOpen(true)
    toast.info(tt('form.draft', '已按你的选择预填任务表单：核对后点保存才会创建，不会自动提交。'))
  }

  onSettled(() => {
    void boot()
    applyTaskDraft()
    return () => {
      disposed = true
      cronGen++
      schedGen++
      runlogGen++
      logsGen++
    }
  })

  const resultCronEntry = () => {
    const state = result()
    return state.kind === 'cron' && state.index !== null ? entries().find((entry) => entry.index === state.index) ?? null : null
  }
  const resultSchedTask = () => {
    const state = result()
    return state.id ? schedTasks().find((task) => task.id === state.id) ?? null : null
  }

  return (
    <section class="tasks-view">
      <header class="tasks-head">
        <div class="tasks-head-text">
          <h1 class="tasks-title">{tt('title', '计划任务')}</h1>
          <p class="tasks-sub">
            {tt(
              'subtitle',
              '任务会在固定时间自动执行：下表是系统计划任务（crontab），下方是内核调度的插件任务。执行失败的任务会标红，点「重试」可以再跑一次。',
            )}
          </p>
          <details class="tasks-advanced">
            <summary>{tt('head.advanced', '高级说明')}</summary>
            <p class="tasks-note">
              {tt(
                'head.advancedText',
                '普通任务写入当前用户的系统计划任务表（crontab，shell / http），每次写入前会自动备份原内容；「插件任务」不写 crontab，而是创建内核调度器（/api/v1/scheduler/tasks）的任务。',
              )}
            </p>
          </details>
        </div>
        <div class="tasks-head-actions">
          <button
            type="button"
            class="btn"
            onClick={() => {
              void loadCron()
              void loadSched()
            }}
          >
            {tt('head.refreshAll', '刷新全部')}
          </button>
          <button type="button" class="btn btn-primary" disabled={locked() || cronAvail() !== 'ready'} onClick={() => openCreate()}>
            {tt('head.create', '新建任务')}
          </button>
        </div>
      </header>

      <Show when={pluginsLoaded()}>
        <div class="tasks-stats" aria-label={tt('stats.label', '任务概况')}>
          <div class="tasks-stat">
            <span class="tasks-stat-num">{entries().length}</span>
            <span class="tasks-stat-label">{tt('stats.cron', '系统任务')}</span>
          </div>
          <div class="tasks-stat">
            <span class="tasks-stat-num">{enabledCount()}</span>
            <span class="tasks-stat-label">{tt('stats.enabled', '已启用')}</span>
          </div>
          <div class="tasks-stat">
            <span class="tasks-stat-num">{schedTasks().length}</span>
            <span class="tasks-stat-label">{tt('stats.sched', '内核任务')}</span>
          </div>
          <div class={{ 'tasks-stat': true, 'is-bad': abnormalCount() + schedAbnormalCount() > 0 }}>
            <span class="tasks-stat-num">{abnormalCount() + schedAbnormalCount()}</span>
            <span class="tasks-stat-label">{tt('stats.abnormal', '异常')}</span>
          </div>
        </div>
      </Show>

      <Show when={locked()}>
        <div class="tasks-callout is-warn" role="status">
          <div class="tasks-callout-title">{tt('perm.title', '当前为只读')}</div>
          <p class="tasks-callout-text">
            {lockReason() || tt('perm.reason', '当前没有读取 / 写入系统计划任务的权限。')}
          </p>
          <p class="tasks-callout-text">
            {tt('perm.hint', '这项操作需要系统管理员权限：请让管理员为 Kore 服务授权后重试（部署手册有具体步骤）。')}
          </p>
          <code class="tasks-code">sudo systemctl restart kore</code>
        </div>
      </Show>

      <Show when={backupPath()}>
        <div class="tasks-backup" role="status">
          <span class="tasks-mono tasks-break">{tt('backup.path', '已备份：{p}', { p: backupPath() })}</span>
          <button type="button" class="btn btn-ghost" onClick={() => setBackupPath('')}>
            {tt('backup.dismiss', '知道了')}
          </button>
        </div>
      </Show>

      <Show when={status()}>
        {(current) => (
          <div class={`tasks-status-bar is-${current().tone}`} role="status">
            <span class="tasks-status-text">{current().text}</span>
            <button type="button" class="btn btn-ghost" onClick={() => setStatus(null)}>
              {tt('status.dismiss', '知道了')}
            </button>
          </div>
        )}
      </Show>

      <Show when={!pluginsLoaded()}>
        <section class="panel">
          <Loading label={tt('boot.checking', '正在检查计划任务插件')} />
        </section>
      </Show>

      <Show when={pluginsLoaded() && pluginsError()}>
        <ErrorState
          title={tt('boot.pluginErrorTitle', '插件状态读不出来')}
          message={pluginsError()}
          hint={tt('boot.pluginErrorHint', '稍后重试；如果一直失败，确认 Kore 服务在运行，或查看日志。')}
          onRetry={() => void boot()}
        />
      </Show>

      <Show when={pluginsLoaded() && !pluginsError() && cronAvail() === 'ready'}>
        <section class="panel tasks-quick-panel" aria-label={tt('quick.label', '常用任务')}>
          <div class="panel-head">
            <span class="panel-title">{tt('quick.title', '常用任务')}</span>
            <span class="panel-meta">
              {templateNote() || tt('quick.hint', '点一下自动填好，确认保存即可')}
            </span>
          </div>
          <div class="tasks-quick-grid">
            <For each={templates()}>
              {(preset) => (
                <button
                  type="button"
                  class="tasks-quick-card"
                  disabled={locked()}
                  aria-label={tt('quick.useAria', '使用预设：{name}', { name: preset.name })}
                  onClick={() =>
                    openCreate({
                      type: preset.type,
                      schedule: preset.schedule,
                      comment: preset.comment,
                      command: preset.command,
                      url: preset.url,
                      method: preset.method,
                    })
                  }
                >
                  <span class="tasks-quick-name">{preset.name}</span>
                  <span class="tasks-quick-why">{preset.why}</span>
                  <span class="tasks-quick-use">{tt('quick.use', '使用 →')}</span>
                </button>
              )}
            </For>
          </div>
          <Show when={stablePath() && entries().some((entry) => entry.binary_status && entry.binary_status !== 'stable')}>
            <p class="tasks-note tasks-quick-foot">
              {tt('quick.stablePath', '当前稳定程序路径：{p}', { p: stablePath() })}
            </p>
          </Show>
        </section>

        <CronList
          entries={entries()}
          loading={cronLoading()}
          locked={locked()}
          warning={cronWarning()}
          error={cronError()}
          filterAbnormal={filterAbnormal()}
          abnormalCount={abnormalCount()}
          selected={selected()}
          latestOf={latestOf}
          onSelect={toggleSelect}
          onSelectAll={selectAll}
          onFilter={() => setFilterAbnormal((value) => !value)}
          onBatch={(action) => void batch(action)}
          onToggle={(entry) => void toggleEntry(entry)}
          onEdit={openEdit}
          onRun={runEntry}
          onLog={showRunLog}
          onDelete={removeEntry}
          onFix={fixPaths}
          onRefresh={() => void loadCron()}
          onCreate={() => openCreate()}
          onStore={goStore}
        />
      </Show>

      <Show when={pluginsLoaded() && !pluginsError() && cronAvail() !== 'ready'}>
        <EmptyState
          title={
            cronAvail() === 'disabled'
              ? tt('plugin.disabledTitle', '计划任务插件已安装但未启用')
              : tt('plugin.missingTitle', '计划任务插件尚未安装')
          }
          description={
            cronAvail() === 'disabled'
              ? tt('plugin.disabledDesc', '系统计划任务（crontab）由它管理。到「软件商店 → 插件管理」启用后刷新本页即可。')
              : tt('plugin.missingDesc', '系统计划任务（crontab）由它管理。到软件商店安装并启用后刷新本页即可。')
          }
          actionText={tt('plugin.goStore', '去软件商店')}
          href="#/store"
        />
      </Show>

      <SchedList
        tasks={schedTasks()}
        loading={schedLoading()}
        error={schedError()}
        onRefresh={() => void loadSched()}
        onCreate={() => openCreate({ type: 'plugin' })}
        onRun={runSched}
        onRuns={showSchedRuns}
        onEdit={(task) => setSchedEdit(task)}
        onLog={showSchedLog}
        onDelete={removeSched}
      />

      <RunPanel
        state={result()}
        cronEntry={resultCronEntry()}
        schedTask={resultSchedTask()}
        onClose={() => setResult(emptyRunPanel())}
        onRetryCron={runEntry}
        onEditCron={openEdit}
        onRetrySched={runSched}
        onReloadRuns={showSchedRuns}
      />

      <Show when={cronAvail() === 'ready'}>
        <section class="panel tasks-runlog-panel" aria-label={tt('runlog.title', '执行历史')}>
          <div class="panel-head">
            <span class="panel-title">{tt('runlog.title', '执行历史')}</span>
            <span class="panel-meta">
              {runlog().loading
                ? tt('runlog.loading', '读取中…')
                : runlog().error
                  ? tt('runlog.loadFailed', '读取失败')
                  : runlog().available
                    ? tt('runlog.meta', '最近 {n} 条{extra}', {
                        n: String(runlog().entries.length),
                        extra: runlog().failuresOnly ? tt('runlog.metaOnlyBad', '（只看失败 {n} 条）', { n: String(runlogShown().length) }) : '',
                      })
                    : tt('runlog.none', '还没有执行记录')}
            </span>
            <Show when={runlog().entries.length > 0}>
              <button
                type="button"
                class="btn btn-ghost"
                aria-pressed={runlog().failuresOnly ? 'true' : 'false'}
                onClick={() => setRunlog((prev) => ({ ...prev, failuresOnly: !prev.failuresOnly }))}
              >
                {runlog().failuresOnly ? tt('runlog.showAll', '显示全部') : tt('runlog.onlyBad', '只看失败')}
              </button>
            </Show>
            <button type="button" class="btn btn-ghost" onClick={() => void loadRunlog()} disabled={runlog().loading}>
              {tt('runlog.refresh', '刷新')}
            </button>
          </div>
          <div class="tasks-runlog-host">
            <Show when={runlog().loading && runlog().entries.length === 0}>
              <Loading label={tt('runlog.loadingLabel', '正在读取执行历史')} />
            </Show>
            <Show when={runlog().error}>
              <div class="tasks-callout is-error" role="alert">
                <div class="tasks-callout-title">{tt('runlog.errorTitle', '执行历史读不出来')}</div>
                <p class="tasks-callout-text">{runlog().error}</p>
                <p class="tasks-callout-text">
                  {tt('runlog.errorHint', '先点「重试」再读一次；一直失败的话，到「软件商店」确认计划任务插件已更新到新版本。')}
                </p>
                <button type="button" class="btn" onClick={() => void loadRunlog()}>
                  {tt('runlog.retry', '重试')}
                </button>
              </div>
            </Show>
            <Show when={!runlog().loading && !runlog().error && runlog().available === false}>
              <EmptyState
                compact
                title={tt('runlog.emptyTitle', '还没有执行记录')}
                description={tt(
                  'runlog.emptyDesc',
                  '任务到点执行后，每一次的时间、状态、退出码和关键输出都会记在这里（刷新不丢）；不想等到点，也可以点任务行的「立即执行」先跑一次。',
                )}
                actionText={tt('runlog.createFirst', '用预设创建第一个任务')}
                onAction={() => {
                  const first = templates()[0]
                  if (first) {
                    openCreate({
                      type: first.type,
                      schedule: first.schedule,
                      comment: first.comment,
                      command: first.command,
                      url: first.url,
                      method: first.method,
                    })
                  } else {
                    openCreate()
                  }
                }}
              />
            </Show>
            <Show when={runlog().available && runlogShown().length === 0 && !runlog().loading && !runlog().error}>
              <EmptyState
                compact
                title={tt('runlog.calmTitle', '最近 {n} 次执行全部成功', { n: String(runlog().entries.length) })}
                description={tt('runlog.calmDesc', '没有失败记录。')}
                actionText={tt('runlog.showAll', '显示全部')}
                onAction={() => setRunlog((prev) => ({ ...prev, failuresOnly: false }))}
              />
            </Show>
            <Show when={runlog().available && runlogShown().length > 0}>
              <div class="kore-table-wrap">
                <table class="kore-data-table tasks-table tasks-runlog-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('runlog.colTime', '时间')}</th>
                      <th scope="col">{tt('runlog.colTask', '任务')}</th>
                      <th scope="col">{tt('runlog.colStatus', '状态')}</th>
                      <th scope="col">{tt('runlog.colDuration', '耗时')}</th>
                      <th scope="col">{tt('runlog.colOutput', '输出')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={runlogShown()}>
                      {(entry) => {
                        const record = () => recordFromRunlog(entry)
                        const verdict = () => runVerdict(record())
                        const picked = () => {
                          const lines = entry.output_head ? entry.output_head.split('\n').filter((line) => line.trim()) : []
                          return lines.length > 8 ? [...lines.slice(0, 6), `…（另有 ${lines.length - 6} 行已折叠）`] : lines
                        }
                        return (
                          <tr class={{ 'is-abnormal': verdict().tone === 'fail' }}>
                            <td data-label={tt('runlog.colTime', '时间')} title={entry.started_at}>
                              {humanTime(entry.started_at)}
                            </td>
                            <td data-label={tt('runlog.colTask', '任务')} class="tasks-mono tasks-break">
                              {entry.task_name || '—'}
                            </td>
                            <td data-label={tt('runlog.colStatus', '状态')}>
                              <span class={`tasks-status is-${verdict().tone}`}>
                                <span class="tasks-dot" aria-hidden="true" />
                                {verdict().short}
                              </span>
                            </td>
                            <td data-label={tt('runlog.colDuration', '耗时')} class="muted">
                              {formatDurationShort(entry.duration_ms)}
                            </td>
                            <td data-label={tt('runlog.colOutput', '输出')} class="tasks-command">
                              <pre class="tasks-output tasks-output-sm" aria-label={tt('runlog.outputAria', '执行记录的关键输出')}>
                                {picked().length > 0 ? picked().join('\n') : tt('run.noOutput', '（这次执行没有输出）')}
                              </pre>
                              <div class="tasks-comment">
                                {tt('runlog.more', '开始于 {t} · {mode}{extra}', {
                                  t: humanTime(entry.started_at),
                                  mode:
                                    entry.mode === 'scheduled'
                                      ? tt('run.scheduled', '定时执行')
                                      : entry.mode === 'manual'
                                        ? tt('run.manual', '立即执行')
                                        : '',
                                  extra: entry.truncated ? tt('runlog.truncated', ' · 只保留了前 512 字节') : '',
                                })}
                              </div>
                              <Show when={verdict().tone === 'fail'}>
                                <details class="tasks-raw">
                                  <summary>{tt('runlog.savedOutput', '查看保存的输出（前 512 字节）')}</summary>
                                  <pre class="tasks-output tasks-output-sm">{entry.output_head || tt('run.noOutput', '（这次执行没有输出）')}</pre>
                                </details>
                              </Show>
                            </td>
                          </tr>
                        )
                      }}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
            <Show when={runlog().note}>
              <p class="tasks-note">{runlog().note}</p>
            </Show>
          </div>
        </section>

        <section class="panel tasks-logs-panel" aria-label={tt('logs.title', '系统 cron 日志')}>
          <div class="panel-head">
            <span class="panel-title">{tt('logs.title', '系统 cron 日志')}</span>
            <span class="panel-meta">
              {logs().loading
                ? tt('runlog.loading', '读取中…')
                : logs().error
                  ? tt('runlog.loadFailed', '读取失败')
                  : logs().available
                    ? tt('logs.meta', '日志源：{s} · {n} 条', { s: logs().source, n: String(logs().entries.length) })
                    : tt('logs.none', '没有可读的日志源')}
            </span>
            <button type="button" class="btn btn-ghost" onClick={() => void loadLogs()} disabled={logs().loading}>
              {tt('logs.refresh', '刷新日志')}
            </button>
          </div>
          <div class="tasks-logs-host">
            <Show when={logs().error}>
              <div class="tasks-inline-error" role="alert">
                {tt('logs.error', '执行日志读取失败：{e}', { e: logs().error })}
              </div>
            </Show>
            <Show when={!logs().error && logs().available === false && !logs().loading}>
              <div class="tasks-callout is-warn" role="status">
                <div class="tasks-callout-title">{tt('logs.unavailableTitle', '本机没有可读的 cron 执行日志')}</div>
                <p class="tasks-callout-text">{logs().note || tt('logs.unavailableNote', '系统 crontab 默认不记录执行日志。')}</p>
                <p class="tasks-callout-text">
                  {tt(
                    'logs.unavailableHint',
                    '要看到「谁在什么时候跑了哪条任务」，需要系统开启 cron 日志（部署手册有一行开启命令）；不看系统日志也能验证任务：点任务行的「立即执行」即可看到退出码与关键输出。',
                  )}
                </p>
                <button type="button" class="btn" onClick={() => void loadLogs()}>
                  {tt('logs.recheck', '重新检测日志源')}
                </button>
              </div>
            </Show>
            <Show when={logs().available && logs().entries.length === 0 && !logs().loading}>
              <EmptyState
                compact
                title={tt('logs.emptyTitle', '日志源里暂无 CRON 启动记录')}
                description={tt('logs.emptyDesc', '任务还没到点执行过，或日志刚被轮转。')}
                actionText={tt('logs.refresh', '刷新日志')}
                onAction={() => void loadLogs()}
              />
            </Show>
            <Show when={logs().available && logs().entries.length > 0}>
              <div class="kore-table-wrap">
                <table class="kore-data-table tasks-table tasks-logs-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('logs.colTime', '时间')}</th>
                      <th scope="col">{tt('logs.colUser', '用户')}</th>
                      <th scope="col">{tt('logs.colPid', 'PID')}</th>
                      <th scope="col">{tt('logs.colCommand', '命令')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={logs().entries}>
                      {(entry) => (
                        <tr>
                          <td data-label={tt('logs.colTime', '时间')} title={entry.time}>
                            {humanTime(entry.time)}
                          </td>
                          <td data-label={tt('logs.colUser', '用户')} class="tasks-mono">
                            {entry.user || '—'}
                          </td>
                          <td data-label={tt('logs.colPid', 'PID')} class="tasks-mono">
                            {entry.pid || '—'}
                          </td>
                          <td data-label={tt('logs.colCommand', '命令')} class="tasks-mono tasks-break">
                            {entry.command || ''}
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
            <Show when={logs().note && logs().available}>
              <p class="tasks-note">{logs().note}</p>
            </Show>
          </div>
        </section>
      </Show>

      <TaskForm
        open={formOpen()}
        editing={formEditing()}
        seed={formSeed()}
        locked={locked()}
        busy={formBusy()}
        onClose={closeForm}
        onSubmit={(submission) => void submitForm(submission)}
      />

      <SchedEditDialog
        task={schedEdit()}
        onClose={() => setSchedEdit(null)}
        onSaved={(message) => {
          toast.success(message)
          void loadSched()
        }}
      />

      <ConfirmDialog
        open={confirm() !== null}
        title={confirm()?.title ?? ''}
        message={confirm()?.message}
        detail={[confirm()?.detail, confirm()?.error ? tt('confirm.errorPrefix', '未完成：{e}', { e: confirm()!.error! }) : '']
          .filter(Boolean)
          .join('\n') || undefined}
        confirmText={confirm()?.confirmText}
        tone={confirm()?.tone ?? 'default'}
        busy={confirm()?.busy}
        onConfirm={() => void runConfirm()}
        onCancel={() => {
          if (!confirm()?.busy) setConfirm(null)
        }}
      />
    </section>
  )
}

/** 执行历史里的耗时列：毫秒 → 短句（与 format.humanDuration 同口径，但更紧凑）。 */
function formatDurationShort(ms: number | null | undefined): string {
  const n = Number(ms)
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1000) return `${Math.round(n)} ms`
  if (n < 60_000) return `${(n / 1000).toFixed(1)} s`
  const total = Math.round(n / 1000)
  return `${Math.floor(total / 60)} 分 ${total % 60} 秒`
}
