// 完整性插件调用封装：业务方法走共享 invoke（POST /api/v1/invoke/integrity/integrity.<verb>），
// 定时任务描述由本页 POST 到内核调度器（ADR-0019：插件不起 ticker）。
// 方法名与 kore-plugin-integrity/info.json 的 method_capabilities 一一对应，不臆造动词。
import { apiPost, invoke } from '../../api/client'
import type { ApiError } from '../../api/client'
import type {
  BaselineListResult,
  BaselineResult,
  CheckResult,
  RecommendedTask,
  RestoreResult,
  ScheduleGetResult,
  ScheduleSetResult,
  StatusResult,
  VerifyFileResult,
} from './types'

export const INTEGRITY_PLUGIN = 'integrity'

/** 内核调度器的任务入口（与 backup / ssl 的定时任务同一路径）。 */
export const SCHEDULER_PATH = '/api/v1/scheduler/tasks'

/**
 * 是否「插件没装 / 没启用」。
 * E_NOTFOUND 有两种含义：内核找不到插件，或已装插件不认识这个方法（旧版本）。
 * 后者用户该做的是升级插件，不是去商店安装，所以按错误原文区分。
 */
export function isPluginMissing(err: ApiError): boolean {
  if (err.code === 'E_NOTFOUND') return !/未知方法|unknown method/i.test(err.message)
  return err.status === 404
}

export const integrityApi = {
  // 只读
  status: () => invoke<StatusResult>(INTEGRITY_PLUGIN, 'status'),
  baselineList: (limit = 20) =>
    invoke<BaselineListResult>(INTEGRITY_PLUGIN, 'baseline.list', { limit }),
  check: () => invoke<CheckResult>(INTEGRITY_PLUGIN, 'check', {}),
  verifyFile: (path: string, expectedSha256: string) =>
    invoke<VerifyFileResult>(INTEGRITY_PLUGIN, 'verify_file', {
      path,
      expected_sha256: expectedSha256,
    }),
  scheduleGet: () => invoke<ScheduleGetResult>(INTEGRITY_PLUGIN, 'schedule.get', {}),

  // 写
  baseline: (params: { paths: string[]; exclude?: string[]; note?: string; keep?: number }) =>
    invoke<BaselineResult>(INTEGRITY_PLUGIN, 'baseline', { ...params }),
  restore: (baselineId: string) =>
    invoke<RestoreResult>(INTEGRITY_PLUGIN, 'restore', { baseline_id: baselineId }),
  scheduleSet: (params: {
    schedule: string
    timeout_s?: number
    paths: string[]
    exclude?: string[]
    baseline_id?: string
  }) => invoke<ScheduleSetResult>(INTEGRITY_PLUGIN, 'schedule.set', { ...params }),
}

/** 把插件产出的任务描述提交给内核调度器，任务才真正生效。 */
export function createSchedulerTask(task: RecommendedTask): Promise<unknown> {
  return apiPost(SCHEDULER_PATH, task)
}
