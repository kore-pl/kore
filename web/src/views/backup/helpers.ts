// 备份视图的纯函数工具：cron 预设 / 人话回显 / 版本比较 / 路径解析 / 错误文案。
// 不依赖框架与 DOM，便于各自在组件里复用；所有边界值对齐插件侧校验。
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import type { SchedulerCreateInput, SchedulerTask } from './types'

/** 列表分批渲染：backup.list 一次返回全部，上百份时整表铺开太重。 */
export const LIST_PAGE = 50
/** 保留份数边界（插件 retention.go：MinRetentionKeep / MaxRetentionKeep）。 */
export const KEEP_MIN = 1
export const KEEP_MAX = 100
/** 上传包大小上限（插件 upload.go：MaxUploadBytes = 512 MiB）。 */
export const MAX_UPLOAD_BYTES = 512 * 1024 * 1024
/** 上传分块大小（插件 upload.go：MaxUploadChunk = 4 MiB）。 */
export const UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024
/** 定时备份任务名前缀（与旧视图一致，用于识别「本页创建」的任务）。 */
export const TASK_PREFIX = '备份 · '

/** 执行频率预设（DESIGN-SYSTEM C5 的参考实现：≤4 个、单击即生效）。 */
export const CRON_PRESETS: { id: string; label: string; cron: string }[] = [
  { id: 'daily3', label: '每天 3 点', cron: '0 3 * * *' },
  { id: 'sixh', label: '每 6 小时', cron: '0 */6 * * *' },
  { id: 'weekly', label: '每周日 2 点', cron: '0 2 * * 0' },
  { id: 'custom', label: '自定义 cron', cron: '' },
]

/** 常见 cron 的人话回显（含「备份后 1 分钟」的清理任务）。 */
const CRON_LABELS: Record<string, string> = {
  '0 3 * * *': '每天 03:00',
  '1 3 * * *': '每天 03:01（备份后 1 分钟）',
  '0 */6 * * *': '每 6 小时',
  '1 */6 * * *': '每 6 小时（备份后 1 分钟）',
  '0 2 * * 0': '每周日 02:00',
  '1 2 * * 0': '每周日 02:01（备份后 1 分钟）',
  '0 3 1 * *': '每月 1 日 03:00',
  '1 3 1 * *': '每月 1 日 03:01（备份后 1 分钟）',
}

/** cron 表达式的人话：常见写法给中文，其它原样显示；固定间隔单独说明。 */
export function cronText(schedule?: string, intervalS?: number): string {
  if (intervalS && intervalS > 0) return `每 ${intervalS} 秒`
  const cron = String(schedule ?? '').trim()
  if (!cron) return '—'
  return CRON_LABELS[cron] ?? cron
}

/** 5 段 cron 是否合法（与插件 schedule.go 的 parseCron 入口同口径的最简校验）。 */
export function cronValid(cron: string): boolean {
  return String(cron ?? '').split(/\s+/).filter((part) => part.length > 0).length === 5
}

/**
 * 清理任务排在备份后 1 分钟：同刻并发时保留任务可能先跑，导致本次多留一份。
 * 首段不是数字或 > 58 时原样返回（交给内核判非法），不猜。
 */
export function retentionCron(cron: string): string {
  const parts = String(cron ?? '').trim().split(/\s+/)
  if (parts.length !== 5 || !/^\d+$/.test(parts[0])) return cron
  const minute = Number.parseInt(parts[0], 10)
  if (Number.isNaN(minute) || minute > 58) return cron
  parts[0] = String(minute + 1)
  return parts.join(' ')
}

/** 语义化版本比较：a >= b 返回 true；非数字段按 0 处理（与旧视图 versionAtLeast 一致）。 */
export function versionAtLeast(version: string, want: string): boolean {
  const a = String(version ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0)
  const b = String(want ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] || 0
    const y = b[i] || 0
    if (x !== y) return x > y
  }
  return true
}

/** 本页创建的定时任务（插件 backup 且名字带固定前缀）。 */
export function isBackupTask(task: SchedulerTask): boolean {
  return !!task && task.plugin === 'backup' && String(task.name ?? '').startsWith(TASK_PREFIX)
}

/** 任务的创建载荷（暂停 / 恢复时按原定义重建，旧视图同口径）。 */
export function taskPayload(task: SchedulerTask, enabled: boolean): SchedulerCreateInput {
  return {
    name: task.name,
    plugin: task.plugin,
    method: task.method,
    params: task.params || {},
    schedule: task.schedule || '',
    interval_s: task.interval_s || 0,
    timeout_s: task.timeout_s || 300,
    enabled,
  }
}

/** 实体勾选键（kind + id；不用可打印分隔符，避免 id 里出现同名组合）。 */
export function entKey(entity: { kind: string; id: string }): string {
  return `${entity.kind}\u0000${entity.id}`
}

/** 文本域 / 多行输入 → 去空行的列表。 */
export function splitPaths(text: string): string[] {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

/** 排除 glob：逗号或换行分隔。 */
export function splitExclude(text: string): string[] {
  return String(text ?? '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

/** sha256 短显示：前 12 位；空值给「—」。 */
export function shortSha(sha?: string): string {
  return sha ? String(sha).slice(0, 12) : '—'
}

/** 任意错误 → 可读文案（ApiError 保留 code 前缀，不吞 hint）。 */
export function errorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err) return err
  return '未知错误'
}

/** 错误 → 「怎么办」提示（ApiError.hint 原样保留）。 */
export function errorHint(err: unknown): string {
  const apiError: ApiError = toApiError(err)
  return apiError.hint ?? ''
}

/** 错误码（非 ApiError 给空串）。 */
export function errorCode(err: unknown): string {
  const apiError: ApiError = toApiError(err)
  return apiError.code ?? ''
}

/** 错误是否「方法不存在」（旧插件版本降级用）。 */
export function isNotFoundError(err: unknown): boolean {
  return errorCode(err) === 'E_NOTFOUND'
}
