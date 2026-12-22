// 备份视图的共享数据层：插件可用性、全局状态行、备份列表、统计、作业、
// 预设、来源探测、实体清单与内核定时任务。所有请求经 ./api.ts，写入只在
// 事件 / onSettled 触发的异步回调里发生（Solid 2 不允许组件体内写信号）。
import { createSignal } from 'solid-js'
import type { Accessor } from 'solid-js'
import {
  CONFIG_TIMEOUT_MS,
  fetchPlugins,
  fetchSchedulerTasks,
  invokeBackup,
} from './api'
import { errorText, isBackupTask, isNotFoundError, LIST_PAGE, versionAtLeast } from './helpers'
import type {
  BackupInfo,
  BackupListResult,
  EntityList,
  JobRecord,
  JobsResult,
  PluginAvailability,
  PresetsResult,
  SchedulerTask,
  SourcesDetectResult,
  StatsData,
} from './types'

/** 全局状态行语气。 */
export type StatusTone = 'info' | 'ok' | 'fail'

/** 一行全局状态（role=status）。 */
export interface StatusLine {
  tone: StatusTone
  text: string
}

/** 来源探测状态。 */
export interface DetectState {
  state: 'idle' | 'loading' | 'ok' | 'fail'
  data: SourcesDetectResult | null
  error: unknown
}

/** 实体清单状态（off = 旧插件没有 backup.targets，整块隐藏）。 */
export interface EntityState {
  state: 'idle' | 'loading' | 'ok' | 'fail' | 'off'
  data: EntityList | null
  error: unknown
}

/** 视图共享数据层。 */
export interface BackupData {
  availability: Accessor<PluginAvailability>
  pluginVersion: Accessor<string>
  status: Accessor<StatusLine>
  setStatus: (text: string, tone?: StatusTone) => void

  list: Accessor<BackupInfo[]>
  listLoading: Accessor<boolean>
  listError: Accessor<unknown>
  listShown: Accessor<number>
  loadList: (quiet?: boolean) => Promise<void>
  showMore: () => void

  stats: Accessor<StatsData | null>
  statsFailed: Accessor<boolean>
  loadStats: () => Promise<void>

  jobs: Accessor<JobRecord[]>
  jobsError: Accessor<unknown>
  loadJobs: (quiet?: boolean) => Promise<void>

  presets: Accessor<PresetsResult | null>
  presetsError: Accessor<unknown>
  loadPresets: () => Promise<void>

  detect: Accessor<DetectState>
  loadDetect: (force?: boolean) => Promise<void>

  entities: Accessor<EntityState>
  loadEntities: (force?: boolean) => Promise<void>

  tasks: Accessor<SchedulerTask[]>
  tasksError: Accessor<unknown>
  loadTasks: (quiet?: boolean) => Promise<void>

  /** 保留份数：定时面板与清理面板共用一份，预设点一下两处同步。 */
  retentionKeep: Accessor<string>
  setRetentionKeep: (value: string) => void

  /** 插件版本是否支持 backup.verify（≥0.4.2）；null = 尚未探测。 */
  verifySupported: Accessor<boolean | null>
  /** 插件版本是否支持 backup.upload（≥0.6.0）；null = 尚未探测。 */
  uploadSupported: Accessor<boolean | null>

  /** 插件登记表读取失败后重试。 */
  reloadPlugins: () => Promise<void>
  init: () => Promise<void>
  refreshAll: () => void
  dispose: () => void
}

/** 创建共享数据层；必须在组件 body 内调用，由 onSettled 负责 init / dispose。 */
export function createBackupData(): BackupData {
  const abort = new AbortController()
  let disposed = false
  let started = false

  const [availability, setAvailability] = createSignal<PluginAvailability>('unknown')
  const [pluginVersion, setPluginVersion] = createSignal('')
  const [status, setStatusSignal] = createSignal<StatusLine>({ tone: 'info', text: '' })

  const [list, setList] = createSignal<BackupInfo[]>([])
  const [listLoading, setListLoading] = createSignal(false)
  const [listError, setListError] = createSignal<unknown>(null)
  const [listShown, setListShown] = createSignal(LIST_PAGE)

  const [stats, setStats] = createSignal<StatsData | null>(null)
  const [statsFailed, setStatsFailed] = createSignal(false)

  const [jobs, setJobs] = createSignal<JobRecord[]>([])
  const [jobsError, setJobsError] = createSignal<unknown>(null)

  const [presets, setPresets] = createSignal<PresetsResult | null>(null)
  const [presetsError, setPresetsError] = createSignal<unknown>(null)

  const [detect, setDetect] = createSignal<DetectState>({ state: 'idle', data: null, error: null })
  const [entities, setEntities] = createSignal<EntityState>({
    state: 'idle',
    data: null,
    error: null,
  })

  const [tasks, setTasks] = createSignal<SchedulerTask[]>([])
  const [tasksError, setTasksError] = createSignal<unknown>(null)
  const [retentionKeep, setRetentionKeep] = createSignal('7')

  const [verifySupported, setVerifySupported] = createSignal<boolean | null>(null)
  const [uploadSupported, setUploadSupported] = createSignal<boolean | null>(null)

  const alive = () => !disposed

  function setStatus(text: string, tone: StatusTone = 'info'): void {
    setStatusSignal({ tone, text })
  }

  async function loadPlugins(): Promise<void> {
    try {
      const plugins = await fetchPlugins()
      if (!alive()) return
      const found = plugins.find((plugin) => plugin.id === 'backup')
      if (!found) {
        setAvailability('missing')
        return
      }
      const version = String(found.version ?? '')
      setPluginVersion(version)
      setVerifySupported(versionAtLeast(version, '0.4.2'))
      setUploadSupported(versionAtLeast(version, '0.6.0'))
      setAvailability(found.enabled ? 'ready' : 'disabled')
    } catch {
      // 插件登记表读不到时给出明确错误与重试，不留无限加载。
      if (alive()) setAvailability('error')
    }
  }

  /** 插件确认可用后拉起首屏数据（init 与「插件表读取失败后重试」共用）。 */
  function startFeeds(): void {
    void loadJobs(true)
    void loadList(false)
    void loadStats()
    void loadEntities(false)
    // 探测依赖预设展开（旧视图同口径）：预设读完再发一次全量调用，避免两个请求抢同一 socket。
    void loadPresets().then(() => {
      if (alive()) void loadDetect(false)
    })
  }

  async function reloadPlugins(): Promise<void> {
    setAvailability('unknown')
    await loadPlugins()
    if (!alive() || availability() !== 'ready') return
    startFeeds()
  }

  async function loadList(quiet = false): Promise<void> {
    if (!alive()) return
    setListLoading(true)
    setListError(null)
    if (!quiet) setStatus('正在读取备份列表…')
    try {
      const data = await invokeBackup<BackupListResult>('list', {}, { signal: abort.signal })
      if (!alive()) return
      setList(Array.isArray(data.backups) ? data.backups : [])
      setListShown(LIST_PAGE)
      if (!quiet) setStatus(`共 ${(data.backups || []).length} 个备份`, 'ok')
    } catch (err) {
      if (!alive() || abort.signal.aborted) return
      setList([])
      setListError(err)
      if (!quiet) setStatus(`读取失败：${errorText(err)}`, 'fail')
    } finally {
      if (alive()) setListLoading(false)
    }
  }

  async function loadStats(): Promise<void> {
    if (!alive()) return
    try {
      const data = await invokeBackup<StatsData>('stats', {}, { signal: abort.signal })
      if (!alive()) return
      setStats(data)
      setStatsFailed(false)
    } catch {
      if (!alive()) return
      setStats(null)
      setStatsFailed(true)
    }
  }

  async function loadJobs(quiet = false): Promise<void> {
    if (!alive()) return
    setJobsError(null)
    try {
      const data = await invokeBackup<JobsResult>('jobs', { limit: 8 }, { signal: abort.signal })
      if (!alive()) return
      setJobs(Array.isArray(data.jobs) ? data.jobs : [])
    } catch (err) {
      if (!alive() || abort.signal.aborted) return
      setJobs([])
      setJobsError(err)
      if (!quiet) setStatus(`作业记录读取失败：${errorText(err)}`, 'fail')
    }
  }

  async function loadPresets(): Promise<void> {
    if (!alive()) return
    setPresetsError(null)
    try {
      const data = await invokeBackup<PresetsResult>('presets', {}, {
        timeoutMs: CONFIG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (!alive()) return
      setPresets(data)
    } catch (err) {
      if (!alive() || abort.signal.aborted) return
      setPresets(null)
      setPresetsError(err)
    }
  }

  async function loadDetect(force = false): Promise<void> {
    if (!alive()) return
    setDetect((prev) => ({ ...prev, state: 'loading' }))
    try {
      const data = await invokeBackup<SourcesDetectResult>('sources.detect', {}, {
        timeoutMs: CONFIG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (!alive()) return
      setDetect({ state: 'ok', data, error: null })
    } catch (err) {
      if (!alive() || abort.signal.aborted) return
      setDetect((prev) => ({ ...prev, state: 'fail', error: err }))
    }
  }

  async function loadEntities(force = false): Promise<void> {
    if (!alive()) return
    setEntities((prev) => ({ ...prev, state: 'loading' }))
    try {
      const data = await invokeBackup<EntityList>('targets', {}, {
        timeoutMs: CONFIG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (!alive()) return
      setEntities({ state: 'ok', data, error: null })
      if (force) setStatus(`已刷新站点与数据库清单：${(data.entities || []).length} 个可选项`, 'ok')
    } catch (err) {
      if (!alive() || abort.signal.aborted) return
      if (isNotFoundError(err)) {
        // 旧插件没有 backup.targets：整块隐藏，退回手填路径 / 库名（不制造报错噪音）。
        setEntities({ state: 'off', data: null, error: null })
        return
      }
      setEntities({ state: 'fail', data: null, error: err })
    }
  }

  async function loadTasks(quiet = false): Promise<void> {
    if (!alive()) return
    setTasksError(null)
    try {
      const all = await fetchSchedulerTasks(abort.signal)
      if (!alive()) return
      setTasks(all.filter(isBackupTask))
    } catch (err) {
      if (!alive() || abort.signal.aborted) return
      setTasks([])
      setTasksError(err)
      if (!quiet) setStatus(`读取定时任务失败：${errorText(err)}`, 'fail')
    }
  }

  function showMore(): void {
    setListShown((shown) => shown + LIST_PAGE)
  }

  function refreshAll(): void {
    if (!alive()) return
    void loadList(false)
    void loadStats()
    void loadJobs(true)
    void loadTasks(true)
    void loadPresets()
    void loadDetect(false)
    void loadEntities(false)
  }

  async function init(): Promise<void> {
    if (started) return
    started = true
    await loadPlugins()
    if (!alive() || availability() !== 'ready') return
    // 定时任务由 SchedulePanel 自己读取并回填表单，避免同一次打开发两遍。
    startFeeds()
  }

  function dispose(): void {
    disposed = true
    abort.abort()
  }

  return {
    availability,
    pluginVersion,
    status,
    setStatus,
    list,
    listLoading,
    listError,
    listShown,
    loadList,
    showMore,
    stats,
    statsFailed,
    loadStats,
    jobs,
    jobsError,
    loadJobs,
    presets,
    presetsError,
    loadPresets,
    detect,
    loadDetect,
    entities,
    loadEntities,
    tasks,
    tasksError,
    loadTasks,
    retentionKeep,
    setRetentionKeep,
    verifySupported,
    uploadSupported,
    reloadPlugins,
    init,
    refreshAll,
    dispose,
  }
}
