// 计划任务视图的 API 适配（只走共享 client，不直接 fetch）：
// - cron 插件方法：invoke('cron', '<verb>', params) → POST /api/v1/invoke/cron/cron.<verb>
// - 内核调度器：/api/v1/scheduler/tasks 及其 {id} / {id}/runs / {id}/run
// 契约来源：kore-plugin-cron/info.json methods、internal/croncore/types.go，
//          kore/internal/core/scheduler/{task,input}.go、httpapi/handlers_scheduler.go。
import { apiDelete, apiGet, apiPost, apiPut, invoke } from '../../api/client'

/** 内核调度任务端点前缀（ADR-0019）。 */
export const SCHEDULER_PATH = '/api/v1/scheduler/tasks'
/** 插件列表端点（判定 cron 是否已装 / 已启用）。 */
export const PLUGINS_PATH = '/api/v1/plugins'

/** cron.run 同步执行任务的最长等待：插件预算 60 秒，再加 15 秒网络余量。 */
const CRON_RUN_TIMEOUT_MS = 75_000
/** cron.batch 的插件预算上限 120 秒。 */
const CRON_BATCH_TIMEOUT_MS = 125_000

// ===== 已装插件 =====

/** GET /api/v1/plugins 的插件视图（本视图只用到 id / enabled）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  enabled: boolean
  state: string
}

/** 插件可用性：ready 正常；disabled 装了没启用；missing 没装。 */
export type PluginAvailability = 'ready' | 'disabled' | 'missing'

/** 读已装插件清单。 */
export async function fetchPlugins(signal?: AbortSignal): Promise<InstalledPlugin[]> {
  const data = await apiGet<{ plugins?: InstalledPlugin[] }>(PLUGINS_PATH, signal ? { signal } : {})
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 按插件 id 判定可用性（与 db / redis 视图同一口径）。 */
export function availabilityOf(plugins: InstalledPlugin[], id: string): PluginAvailability {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

// ===== cron 插件：请求 / 响应形状 =====

/** 一条 crontab 任务（croncore.Entry）。 */
export interface CronEntry {
  index: number
  type: string
  schedule: string
  command: string
  comment?: string
  raw: string
  enabled: boolean
  task_name?: string
  wrapped?: boolean
  binary?: string
  /** stable / ok / stale / missing。 */
  binary_status?: string
  binary_note?: string
}

/** cron.list 结果（croncore.ListResult）。 */
export interface CronListResult {
  entries: CronEntry[]
  count: number
  warning?: string
  stale_count?: number
  stable_path?: string
  stable_path_state?: string
}

/** cron.add 入参（croncore.AddParams）。 */
export interface CronAddParams {
  type?: 'shell' | 'http' | 'plugin'
  schedule: string
  command?: string
  comment?: string
  url?: string
  method?: string
  headers?: Record<string, string>
  body?: string
  plugin?: string
  params?: Record<string, unknown>
}

/** 内核调度器任务描述（croncore.SchedulerTaskSuggestion）。 */
export interface SchedulerTaskSuggestion {
  name: string
  plugin: string
  method: string
  params: unknown
  schedule: string
  timeout_s: number
  enabled: boolean
  endpoint?: string
}

/** cron.add 结果（croncore.AddResult）。 */
export interface CronAddResult {
  type: string
  entry?: CronEntry
  backup_path?: string
  scheduler_task?: SchedulerTaskSuggestion
  scheduled_log: boolean
  note?: string
}

/** cron.remove 结果。 */
export interface CronRemoveResult {
  removed: CronEntry
  backup_path: string
}

/** cron.replace / cron.enable / cron.disable 结果。 */
export interface CronReplaceResult {
  entry: CronEntry
  backup_path: string
}

export interface CronToggleResult {
  entry: CronEntry
  enabled: boolean
  changed: boolean
  backup_path?: string
}

/** cron.run 同步执行结果（croncore.RunResult）。 */
export interface CronRunResult {
  index: number
  schedule: string
  command: string
  started: boolean
  output: string
  exit_code: number
  duration_ms: number
  timed_out?: boolean
  output_bytes?: number
  task_name?: string
  log_error?: string
}

/** cron.logs 的一条系统 cron 启动记录。 */
export interface CronLogEntry {
  time: string
  user: string
  command: string
  pid: number
}

/** cron.logs 结果。 */
export interface CronLogsResult {
  available: boolean
  source: string
  entries: CronLogEntry[]
  count: number
  note?: string
}

/** cron.runlog 的一条逐次执行记录。 */
export interface RunlogEntry {
  task_name: string
  started_at: string
  duration_ms: number
  exit_code: number
  output_head: string
  output_bytes: number
  truncated: boolean
  mode: string
  timed_out?: boolean
}

/** cron.runlog 结果。 */
export interface RunlogResult {
  available: boolean
  entries: RunlogEntry[]
  count: number
  note?: string
}

/** cron.templates 的只读模板。 */
export interface CronTemplate {
  id: string
  name: string
  description: string
  schedule: string
  type: string
  command?: string
  url?: string
  comment?: string
}

export interface CronTemplatesResult {
  templates: CronTemplate[]
  count: number
  note: string
}

/** cron.batch 的单条结果。 */
export interface CronBatchItem {
  id: number
  ok: boolean
  error?: string
  changed?: boolean
  task_name?: string
  backup_path?: string
}

/** cron.batch 结果。 */
export interface CronBatchResult {
  action: string
  total: number
  succeeded: CronBatchItem[]
  failed: CronBatchItem[]
  note?: string
}

/** cron.migrate 结果（旧版本程序路径 → 稳定路径）。 */
export interface CronMigrateResult {
  rewritten: number
  backup_path?: string
  stable_path?: string
  stable_ready: boolean
  skipped?: number
  note?: string
}

// ===== 内核调度器：任务 / 执行记录 =====

/** 内核定时任务（scheduler.Task 的 JSON 投影）。 */
export interface SchedulerTask {
  id: string
  name: string
  plugin: string
  method: string
  params: unknown
  schedule?: string
  interval_s?: number
  enabled: boolean
  timeout_s: number
  next_run_at: string
  last_run_at?: string
  last_result?: string
  missed_count: number
  created_at: string
}

/** 内核执行记录（scheduler.Run）。 */
export interface SchedulerRun {
  task_id: string
  started_at: string
  finished_at: string
  status: string
  error?: string
  dur_ms: number
}

export interface SchedulerRunsResult {
  runs: SchedulerRun[]
  count: number
  note?: string
}

/** 创建内核任务的入参（scheduler.CreateInput）。 */
export interface SchedulerCreateInput {
  name: string
  plugin: string
  method: string
  params: Record<string, unknown>
  schedule: string
  interval_s: number
  timeout_s: number
  enabled: boolean
}

/** 就地修改内核任务（scheduler.UpdateInput；字段缺省 = 不改）。 */
export interface SchedulerUpdateInput {
  name?: string
  schedule?: string
  interval_s?: number
  timeout_s?: number
  enabled?: boolean
}

// ===== 本页统一的执行记录 =====

/** 行内「最近执行」与结果面板共用的记录形状。 */
export interface RunRecord {
  at: string | number
  runnerError: string
  exitCode: number | null
  timedOut: boolean
  durationMs?: number
  command: string
  output: string
  outputBytes: number
  scheduled?: boolean
  /** 内核任务的执行状态（ok / failed / timeout / skipped / missed）。 */
  status?: string
  error?: string
}

// ===== 调用封装 =====

/**
 * 调 cron 插件方法；timeoutMs 用于 cron.run / cron.batch 这类合法长操作。
 * 方法名不带插件前缀（invoke 会补成 cron.<verb>）。
 */
export function invokeCron<T>(verb: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
  if (timeoutMs === undefined) return invoke<T>('cron', verb, params)
  return apiPost<T>(`/api/v1/invoke/cron/cron.${encodeURIComponent(verb)}`, params, { timeoutMs })
}

/** 立即执行一条 crontab 任务（同步，最长 60 秒）。 */
export function runCronTask(index: number): Promise<CronRunResult> {
  return invokeCron<CronRunResult>('run', { index }, CRON_RUN_TIMEOUT_MS)
}

/** 批量启停 / 删除 / 执行 crontab 任务。 */
export function batchCronTasks(action: 'enable' | 'disable' | 'remove' | 'run', ids: number[]): Promise<CronBatchResult> {
  return invokeCron<CronBatchResult>('batch', { action, ids }, CRON_BATCH_TIMEOUT_MS)
}

/** 列出内核定时任务。 */
export function listSchedulerTasks(signal?: AbortSignal): Promise<{ tasks: SchedulerTask[] }> {
  return apiGet<{ tasks: SchedulerTask[] }>(SCHEDULER_PATH, signal ? { signal } : {})
}

/** 创建内核定时任务。 */
export function createSchedulerTask(input: SchedulerCreateInput): Promise<SchedulerTask> {
  return apiPost<SchedulerTask>(SCHEDULER_PATH, input)
}

/** 就地修改内核任务的计划 / 启停（插件与方法不可改）。 */
export function updateSchedulerTask(id: string, input: SchedulerUpdateInput): Promise<SchedulerTask> {
  return apiPut<SchedulerTask>(`${SCHEDULER_PATH}/${encodeURIComponent(id)}`, input)
}

/** 立即执行一次内核任务；等待上限按任务超时 + 30 秒。 */
export function runSchedulerTask(id: string, timeoutS: number): Promise<SchedulerRun> {
  const timeoutMs = Math.min(3_700_000, Math.max(30, timeoutS || 300) * 1000 + 30_000)
  return apiPost<SchedulerRun>(`${SCHEDULER_PATH}/${encodeURIComponent(id)}/run`, undefined, { timeoutMs })
}

/** 删除内核任务。 */
export function deleteSchedulerTask(id: string): Promise<{ deleted: boolean }> {
  return apiDelete<{ deleted: boolean }>(`${SCHEDULER_PATH}/${encodeURIComponent(id)}`)
}

/** 读内核任务的执行历史（最新在前，内核最多保留 100 条）。 */
export function schedulerRuns(id: string, limit = 20): Promise<SchedulerRunsResult> {
  return apiGet<SchedulerRunsResult>(`${SCHEDULER_PATH}/${encodeURIComponent(id)}/runs?limit=${limit}`)
}
