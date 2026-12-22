// 系统体检的八项检查与健康分算法（唯一真源）。
// 全部只读：只用已有的 GET 端点，前端聚合；不改后端、不写运行态、不新增特权端点。
//
// 分值口径（迁移自旧 web/health.js，判据不变）：每项 0 / 50 / 100 三档，
// 总分 = 八项算术平均四舍五入；90+ 健康、70–89 基本正常、<70 需要关注。
// 取数失败一律记 50（黄）并写明原因，绝不静默当成正常。
import { apiGet, toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'

/** 单条检查结果：分档 + 事实说明 + 「怎么办」。 */
export interface CheckResult {
  score: 0 | 50 | 100
  detail: string
  fix: string
}

export interface CheckDef {
  id: string
  name: string
  /** 该检查读取的端点（同一端点可被多项复用，不重复请求由调用方合并）。 */
  url: string
  run: (data: unknown) => CheckResult
}

// ==== 端点响应形状（逐项对照 Go 侧 DTO，不凭记忆） ====
// GET /-/healthz                internal/core/httpapi/handlers.go:15 healthBody
export interface HealthzBody {
  status?: string
  invoke_budget?: string
  memory_limit?: string
}

// GET /api/v1/system/metrics    internal/core/httpapi/types.go:113 metricsBody
export interface KernelMetrics {
  cpu_pct?: number
  rss_kib?: number
  disk_used_kib?: number
  disk_total_kib?: number
  load1?: number
  goroutines?: number
  fds?: number
  uptime_sec?: number
}

// GET /api/v1/plugins           internal/core/httpapi/types.go:25 PluginStatus
export interface PluginEntry {
  id?: string
  name?: string
  state?: string
  restarts?: number
  enabled?: boolean
}

export interface PluginList {
  plugins?: PluginEntry[]
}

// GET /api/v1/alerts            internal/core/httpapi/alerts.go:40 AlertView
export interface AlertEntry {
  id?: string
  severity?: string
  title?: string
}

export interface AlertsList {
  alerts?: AlertEntry[]
  unread?: number
}

// GET /api/v1/scheduler/tasks   internal/core/scheduler/task.go:72 Task
export interface SchedulerTask {
  id?: string
  name?: string
  enabled?: boolean
  last_result?: string
  missed_count?: number
}

export interface SchedulerList {
  tasks?: SchedulerTask[]
}

// GET /api/v1/system/info       internal/core/httpapi/handlers.go:28 systemInfo
export interface SystemInfo {
  version?: string
  supervisor?: { resident?: number; resident_max?: number; restarts?: number; lazy_slots?: number }
  demotion?: { enabled?: boolean; reason?: string }
}

// GET /api/v1/system/upgrade    internal/core/httpapi/selfupdate.go:74 SelfUpdateStatus
export interface SelfUpdateStatus {
  can_upgrade?: boolean
  can_rollback?: boolean
  reason?: string
  marker?: { state?: string; version?: string; updated_at?: string }
}

function result(score: 0 | 50 | 100, detail: string, fix: string): CheckResult {
  return { score, detail, fix }
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function checkHealthz(data: unknown): CheckResult {
  const body = (data ?? {}) as HealthzBody
  if (body.status === 'ok') {
    return result(100, '内核进程存活，健康检查返回 ok。', '无需处理。')
  }
  return result(0, '健康检查未返回 ok，内核可能不可用。', '检查 kored 是否运行：systemctl status kore，必要时重启服务。')
}

function checkMetrics(data: unknown): CheckResult {
  if (!data) {
    return result(50, '资源采样端点未返回数据（部分平台不支持）。', '确认平台是否支持资源采样；降级平台上本项可忽略。')
  }
  const m = data as KernelMetrics
  const cpu = num(m.cpu_pct) ?? 0
  const rss = num(m.rss_kib) ?? 0
  const fds = num(m.fds) ?? 0
  const gor = num(m.goroutines) ?? 0
  const detail = `CPU ${cpu.toFixed(1)}% · 内存 ${rss} KiB · fd ${fds} · goroutine ${gor}。`
  if (cpu >= 90 || rss >= 16384 || fds >= 64 || gor >= 20) {
    return result(0, `${detail} 某项已达资源红线。`, '资源占用触顶：到「监控」页查看是什么占满，按主壳红线（RSS ≤ 16 MiB / fd ≤ 64 / goroutine ≤ 20）排查。')
  }
  if (cpu >= 80 || rss >= 12288 || fds >= 48 || gor >= 16) {
    return result(50, `${detail} 接近警戒线。`, '资源接近警戒，建议到「监控」页观察趋势，暂不必处理。')
  }
  return result(100, `${detail} 资源占用健康。`, '无需处理。')
}

function pluginsOf(data: unknown): PluginEntry[] {
  const list = (data ?? {}) as PluginList
  return Array.isArray(list.plugins) ? list.plugins : []
}

function checkPlugins(data: unknown): CheckResult {
  if (!data || !Array.isArray((data as PluginList).plugins)) {
    return result(50, '插件列表取数失败。', '刷新页面重试；仍失败到「软件商店 → 插件管理」查看。')
  }
  const failed: string[] = []
  const starting: string[] = []
  for (const p of pluginsOf(data)) {
    if (p.state === 'failed') failed.push(p.name || p.id || '未命名插件')
    else if (p.state === 'starting') starting.push(p.name || p.id || '未命名插件')
  }
  if (failed.length > 0) {
    return result(0, `异常插件：${failed.join('、')}。`, '这些插件处于 failed：到「软件商店 → 插件管理」重启或卸载它们，必要时看插件日志。')
  }
  if (starting.length > 0) {
    return result(50, `启动中插件：${starting.join('、')}。`, '这些插件正在冷启动，稍后刷新体检即可；若长期卡住到插件管理重启。')
  }
  return result(100, '已装插件状态均正常（无 failed / 卡住的 starting）。', '无需处理。')
}

function checkRestarts(data: unknown): CheckResult {
  if (!data || !Array.isArray((data as PluginList).plugins)) {
    return result(50, '插件列表取数失败，无法统计重启次数。', '刷新页面重试。')
  }
  const total = pluginsOf(data).reduce((sum, p) => sum + (num(p.restarts) ?? 0), 0)
  if (total >= 4) return result(0, `插件累计重启 ${total} 次，存在反复崩溃。`, '重启次数偏高：到「监控 → 日志」查插件为何反复重启，必要时卸载重装。')
  if (total >= 1) return result(50, `插件累计重启 ${total} 次。`, '少量重启可能是升级导致，观察即可；持续增长再到日志排查。')
  return result(100, '插件累计重启 0 次。', '无需处理。')
}

function checkAlerts(data: unknown): CheckResult {
  const list = (data ?? {}) as AlertsList
  if (!Array.isArray(list.alerts)) {
    return result(50, '告警列表取数失败。', '刷新页面重试；本项需要读取系统信息的权限。')
  }
  const critical = list.alerts.filter((a) => a.severity === 'critical').length
  if (critical >= 3) return result(0, `有 ${critical} 条严重告警。`, '到「监控 → 告警中心」逐条处理 critical 告警，处理完再体检。')
  if (critical >= 1) return result(50, `有 ${critical} 条严重告警。`, `到「监控 → 告警中心」查看这 ${critical} 条告警，确认是否需要处理。`)
  return result(100, '无严重告警。', '无需处理。')
}

function checkScheduler(data: unknown): CheckResult {
  if (!data) {
    return result(50, '定时任务列表取数失败。', '刷新页面重试；此端点需要管理员权限，普通用户可忽略本项。')
  }
  const tasks = Array.isArray((data as SchedulerList).tasks) ? (data as SchedulerList).tasks! : []
  // 真实字段（scheduler.Task）：last_result ∈ ok/failed/timeout/skipped/missed、missed_count。
  const bad = tasks.filter((task) => {
    const r = task.last_result
    return (!!r && r !== 'ok' && r !== 'skipped') || (num(task.missed_count) ?? 0) > 0
  })
  if (bad.length > 0) {
    return result(50, `有 ${bad.length} 个定时任务最近执行异常（共 ${tasks.length} 个）。`, '到「计划任务」查看这些任务的最近结果并修正。')
  }
  return result(100, `定时任务端点正常（共 ${tasks.length} 个任务，最近执行均正常）。`, '无需处理。')
}

function checkInfo(data: unknown): CheckResult {
  const info = (data ?? {}) as SystemInfo
  if (!info || !info.supervisor) {
    return result(0, '系统信息取数失败，无法判断常驻槽位与降权状态。', '刷新页面重试；仍失败检查 kored 状态。')
  }
  const sup = info.supervisor
  const resident = num(sup.resident) ?? 0
  const max = num(sup.resident_max) ?? 2
  const detail = `常驻插件 ${resident}/${max}。`
  if (resident >= max) {
    return result(50, `${detail} 常驻槽位已满。`, '常驻插件已达上限，新的常驻插件将以按需方式启动；如需常驻到「插件管理」停用不用的插件。')
  }
  const demotion = info.demotion?.enabled === false ? ' 插件降权未生效（内核非 root，属合法降级）。' : ''
  return result(100, `${detail} 槽位充足。${demotion}`, '无需处理。')
}

function checkUpgrade(data: unknown): CheckResult {
  if (data === null || data === undefined) {
    return result(50, '自升级状态取数失败（可能无管理员权限）。', '此项需管理员复核；普通用户可忽略，不影响其它结论。')
  }
  const status = data as SelfUpdateStatus
  const marker = status.marker?.state
  if (marker === 'pending') {
    return result(50, '上一次自升级还未确认生效（pending）。', '重启内核后确认新版本是否生效；失败时可用回滚入口恢复。')
  }
  return result(100, '内核自升级状态可读，无阻塞。', '无需处理。')
}

/** 八项检查（顺序即页面展示顺序）。 */
export const CHECKS: CheckDef[] = [
  { id: 'healthz', name: '内核存活', url: '/-/healthz', run: checkHealthz },
  { id: 'metrics', name: '资源占用', url: '/api/v1/system/metrics', run: checkMetrics },
  { id: 'plugins', name: '插件状态', url: '/api/v1/plugins', run: checkPlugins },
  { id: 'restarts', name: '插件重启', url: '/api/v1/plugins', run: checkRestarts },
  { id: 'alerts', name: '告警中心', url: '/api/v1/alerts?limit=500', run: checkAlerts },
  { id: 'scheduler', name: '定时任务合规', url: '/api/v1/scheduler/tasks', run: checkScheduler },
  { id: 'info', name: '系统信息与槽位', url: '/api/v1/system/info', run: checkInfo },
  { id: 'upgrade', name: '内核自升级', url: '/api/v1/system/upgrade', run: checkUpgrade },
]

/** 取数失败的原因文案：保留错误码与原文，不吞成「未知错误」。 */
export function describeError(err: unknown): string {
  const apiError: ApiError = toApiError(err)
  const code = apiError.code && apiError.code !== 'E_UNKNOWN' ? `${apiError.code}：` : ''
  return `${code}${apiError.message || '未知错误'}`
}

/** 采集一次：同一端点只请求一次，某项失败只影响该项。 */
export async function runChecks(signal?: AbortSignal): Promise<CheckResult[]> {
  const urls = [...new Set(CHECKS.map((c) => c.url))]
  const responses = new Map<string, { ok: true; data: unknown } | { ok: false; error: unknown }>()
  await Promise.all(
    urls.map(async (url) => {
      try {
        const data = await apiGet<unknown>(url, signal ? { signal } : {})
        responses.set(url, { ok: true, data })
      } catch (err) {
        responses.set(url, { ok: false, error: err })
      }
    }),
  )
  return CHECKS.map((check) => {
    const res = responses.get(check.url)
    if (!res) return result(50, '取数失败：请求未发出。', '刷新页面重试。')
    if (!res.ok) {
      const extra = check.id === 'upgrade' ? '（此项需管理员权限，普通用户可忽略）' : ''
      return result(50, `取数失败：${describeError(res.error)}`, `刷新页面重试；若持续失败检查网络或登录状态。${extra}`)
    }
    return check.run(res.data)
  })
}

export interface ScoreSummary {
  total: number
  tone: 'good' | 'warn' | 'bad'
  label: string
  ok: number
  warn: number
  bad: number
}

/** 八项分数 → 总分与分档（旧算法：算术平均四舍五入）。 */
export function summarize(results: CheckResult[]): ScoreSummary {
  const total = Math.round(results.reduce((sum, r) => sum + r.score, 0) / Math.max(1, results.length))
  const tone: ScoreSummary['tone'] = total >= 90 ? 'good' : total >= 70 ? 'warn' : 'bad'
  return {
    total,
    tone,
    label: tone === 'good' ? '健康' : tone === 'warn' ? '基本正常' : '需要关注',
    ok: results.filter((r) => r.score === 100).length,
    warn: results.filter((r) => r.score === 50).length,
    bad: results.filter((r) => r.score === 0).length,
  }
}
