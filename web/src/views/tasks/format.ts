// 计划任务视图的纯函数与人话格式化：
// cron 表达式、时间 / 时长、执行判定、关键行、请求头解析。
// 契约来源：kore-plugin-cron/internal/croncore（Entry / RunResult / RunlogEntry）
// 与 kore/internal/core/scheduler（Run.Status / Task.LastResult）。
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import type { CronEntry, CronRunResult, RunRecord, RunlogEntry, SchedulerRun, SchedulerTask } from './api'

/** 本视图取词：key 用 tasks. 前缀；缺项回退中文，绝不显示 key 名。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`tasks.${key}`, params, fallback)
}

/** 两位补零。 */
export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function hhmm(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** ISO 时间 / 毫秒时间戳 → 「刚刚 / 5 分钟前 / 今天 14:03 / 昨天 09:20 / 11-20 09:20」。解析不了原样显示。 */
export function humanTime(value: string | number | Date | null | undefined): string {
  if (value === undefined || value === null || value === '') return ''
  const d = value instanceof Date ? value : new Date(typeof value === 'number' ? value : String(value))
  if (Number.isNaN(d.getTime())) return String(value)
  // Go 的零值时间（0001-01-01）表示「从未执行」：留空而不是显示一个假日期。
  if (d.getFullYear() < 100) return ''
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  if (diff >= 0 && diff < 60_000) return tt('time.justNow', '刚刚')
  if (diff >= 0 && diff < 3_600_000) {
    return tt('time.minutesAgo', '{n} 分钟前', { n: Math.max(1, Math.floor(diff / 60_000)) })
  }
  if (sameDay(d, now)) return `${tt('time.today', '今天')} ${hhmm(d)}`
  if (sameDay(d, new Date(now.getTime() - 86_400_000))) return `${tt('time.yesterday', '昨天')} ${hhmm(d)}`
  if (diff > 0 && diff < 7 * 86_400_000) {
    return tt('time.daysAgo', '{n} 天前 {time}', { n: Math.floor(diff / 86_400_000), time: hhmm(d) })
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hhmm(d)}`
}

/** 毫秒 → 「820 毫秒 / 1.4 秒 / 2 分 05 秒」。 */
export function humanDuration(ms: number | null | undefined): string {
  const n = Number(ms)
  if (!Number.isFinite(n) || n < 0) return ''
  if (n < 1000) return tt('time.ms', '{n} 毫秒', { n: Math.round(n) })
  if (n < 60_000) return tt('time.seconds', '{n} 秒', { n: (n / 1000).toFixed(n < 10_000 ? 1 : 0) })
  const total = Math.round(n / 1000)
  return tt('time.minutes', '{m} 分 {s} 秒', { m: Math.floor(total / 60), s: pad2(total % 60) })
}

/** 固定间隔秒数 → 「每 6 小时 / 每 5 分钟 / 每 30 秒」。 */
export function intervalLabel(sec: number | null | undefined): string {
  if (!sec || sec <= 0) return ''
  if (sec % 3600 === 0) return tt('interval.hours', '每 {n} 小时', { n: sec / 3600 })
  if (sec % 60 === 0) return tt('interval.minutes', '每 {n} 分钟', { n: sec / 60 })
  return tt('interval.seconds', '每 {n} 秒', { n: sec })
}

const CRON_KNOWN: Record<string, string> = {
  '* * * * *': '每分钟',
  '0 * * * *': '每小时整点',
  '0 */6 * * *': '每 6 小时',
  '0 3 * * *': '每天 03:00',
  '0 4 * * *': '每天 04:00',
  '0 2 * * *': '每天 02:00',
  '0 0 * * *': '每天 00:00',
  '0 3 * * 1': '每周一 03:00',
  '0 3 * * 0': '每周日 03:00',
  '0 2 * * 0': '每周日 02:00',
}

/** cron 表达式翻成人话：常见预设直出，看不懂返回空串（不猜）。 */
export function humanCron(expr: string): string {
  const text = String(expr || '').trim()
  if (CRON_KNOWN[text]) return CRON_KNOWN[text]
  const m = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(text)
  if (m) return `每天 ${pad2(Number(m[2]))}:${pad2(Number(m[1]))}`
  return ''
}

const CRON_TOKEN = /^[0-9A-Za-z*/,\-]+$/

/** 前端先做一层 cron 表达式检查；更细的语义由内核 / 插件校验并原样回显。 */
export function validateCron(expr: string): string {
  const parts = String(expr || '').trim().split(/\s+/)
  if (parts.length !== 5 || !parts[0]) return tt('cron.fiveParts', '需恰好 5 段：分 时 日 月 周')
  for (const part of parts) {
    if (!CRON_TOKEN.test(part)) return tt('cron.badChars', '「{p}」含不支持的字符', { p: part })
  }
  return ''
}

/** 调度器固定间隔边界（与 scheduler/task.go 的 minIntervalS / maxIntervalS 一致）。 */
export const INTERVAL_MIN_S = 30
export const INTERVAL_MAX_S = 366 * 24 * 3600

/** 间隔秒数校验；返回空串表示合法。 */
export function validateInterval(raw: string): string {
  if (!/^\d+$/.test(raw)) return tt('interval.integer', '间隔需是整数秒')
  const n = Number(raw)
  if (n < INTERVAL_MIN_S || n > INTERVAL_MAX_S) {
    return tt('interval.range', '间隔需在 {min} 秒到 {max} 秒之间（最多一年）', {
      min: INTERVAL_MIN_S,
      max: INTERVAL_MAX_S,
    })
  }
  return ''
}

const KEY_LINE_RE =
  /(error|errno|fail|denied|refused?|not found|no such|cannot|can't|unable|permission|timed?\s?out|panic|fatal|traceback|exception|exit code|错误|失败|拒绝|权限|不存在|未找到|超时)/i
const MAX_KEY_LINES = 12

export interface KeyLines {
  lines: string[]
  hidden: number
  total: number
}

/** 从执行输出里挑关键行：报错类行（≤6）+ 首 2 行 + 尾 3 行，其余折叠并如实计数。 */
export function keyLines(raw: string | null | undefined): KeyLines {
  const text = String(raw ?? '').replace(/\r\n/g, '\n')
  const all = text.split('\n')
  const nonEmpty = all.filter((line) => line.trim()).length
  if (!nonEmpty) return { lines: [], hidden: 0, total: 0 }
  const picked: { i: number; text: string }[] = []
  const seen = new Set<number>()
  const take = (idx: number) => {
    if (idx < 0 || idx >= all.length || seen.has(idx)) return
    const line = all[idx].replace(/\s+$/, '')
    if (!line.trim()) return
    seen.add(idx)
    picked.push({ i: idx, text: line.length > 240 ? `${line.slice(0, 240)}…（该行过长已截断）` : line })
  }
  if (nonEmpty <= MAX_KEY_LINES) {
    all.forEach((_, i) => take(i))
  } else {
    let hits = 0
    for (let i = 0; i < all.length && hits < 6; i++) {
      if (KEY_LINE_RE.test(all[i]) && all[i].trim()) {
        take(i)
        hits++
      }
    }
    take(0)
    take(1)
    take(all.length - 3)
    take(all.length - 2)
    take(all.length - 1)
  }
  picked.sort((a, b) => a.i - b.i)
  return { lines: picked.map((p) => p.text), hidden: Math.max(0, nonEmpty - picked.length), total: nonEmpty }
}

export type Tone = 'ok' | 'warn' | 'fail' | 'na'

export interface Verdict {
  tone: Tone
  short: string
  text: string
}

/** 统一判定一次执行：成功 / 失败（退出码）/ 超时 / 没能执行。 */
export function runVerdict(record: RunRecord | null): Verdict {
  if (!record) return { tone: 'na', short: tt('run.none', '未执行'), text: tt('run.noneText', '这条任务在本页还没有执行记录') }
  if (record.runnerError) {
    return { tone: 'fail', short: tt('run.callFailed', '调用失败'), text: tt('run.callFailedText', '没能执行：{e}', { e: record.runnerError }) }
  }
  if (record.timedOut) return { tone: 'fail', short: tt('run.timeout', '超时（60 秒）'), text: tt('run.timeoutText', '执行超时：60 秒未结束已被终止') }
  if (record.exitCode === 0) return { tone: 'ok', short: tt('run.ok', '成功'), text: tt('run.okText', '执行成功（退出码 0）') }
  return {
    tone: 'fail',
    short: tt('run.failed', '失败（退出码 {c}）', { c: String(record.exitCode) }),
    text: tt('run.failedText', '执行失败（退出码 {c}）', { c: String(record.exitCode) }),
  }
}

/** 内核执行结果状态 → 文案与色档（与 scheduler.Status* 常量一一对应）。 */
export function schedStatus(status: string): Verdict {
  switch (status) {
    case 'ok':
      return { tone: 'ok', short: tt('sched.ok', '成功'), text: tt('sched.ok', '成功') }
    case 'failed':
      return { tone: 'fail', short: tt('sched.failed', '失败'), text: tt('sched.failed', '失败') }
    case 'timeout':
      return { tone: 'fail', short: tt('sched.timeout', '超时'), text: tt('sched.timeout', '超时') }
    case 'skipped':
      return { tone: 'warn', short: tt('sched.skipped', '跳过（上次还没跑完）'), text: tt('sched.skipped', '跳过（上次还没跑完）') }
    case 'missed':
      return { tone: 'warn', short: tt('sched.missed', '错过（停机未补跑）'), text: tt('sched.missed', '错过（停机未补跑）') }
    default:
      return { tone: 'na', short: status || tt('sched.unknown', '未知'), text: status || tt('sched.unknown', '未知') }
  }
}

/** cron.run 结果 → 本页统一的执行记录。 */
export function recordFromRun(data: CronRunResult): RunRecord {
  return {
    at: Date.now(),
    runnerError: '',
    exitCode: typeof data.exit_code === 'number' ? data.exit_code : null,
    timedOut: !!data.timed_out,
    durationMs: data.duration_ms,
    command: data.command || '',
    output: data.output || '',
    outputBytes: data.output_bytes || 0,
  }
}

/** runlog 条目 → 本页统一的执行记录（定时执行的持久记录）。 */
export function recordFromRunlog(entry: RunlogEntry): RunRecord {
  return {
    at: entry.started_at,
    runnerError: '',
    exitCode: typeof entry.exit_code === 'number' ? entry.exit_code : null,
    timedOut: !!entry.timed_out,
    durationMs: entry.duration_ms,
    command: '',
    output: entry.output_head || '',
    outputBytes: entry.output_bytes || 0,
    // runlog 里既有定时执行也有立即执行：只有 mode=manual 的才不是「定时」。
    scheduled: entry.mode !== 'manual',
  }
}

/** 内核 run 结果 → 本页统一的执行记录。 */
export function recordFromSchedRun(run: SchedulerRun): RunRecord {
  return {
    at: run.started_at || Date.now(),
    runnerError: '',
    exitCode: null,
    timedOut: false,
    durationMs: run.dur_ms,
    command: '',
    output: '',
    outputBytes: 0,
    status: run.status,
    error: run.error || '',
  }
}

/** 任务行风险：binary_status 预判「到点会失败」。 */
export function entryRisk(entry: CronEntry): string {
  if (entry.binary_status === 'missing') {
    return entry.binary_note || tt('risk.missing', '任务指向的程序不存在，到点会静默失败：点「修复路径」改写为当前版本，或删除后重建。')
  }
  if (entry.binary_status === 'stale') {
    return entry.binary_note || tt('risk.stale', '任务指向的是旧版本程序，升级后可能执行失败：点「修复路径」改写到当前稳定路径。')
  }
  return ''
}

/** 内核任务是否异常（最近执行失败 / 超时）。 */
export function schedAbnormal(task: SchedulerTask): boolean {
  return task.last_result === 'failed' || task.last_result === 'timeout'
}

/** 内核任务展示名：name 优先，其次 plugin.method。 */
export function schedName(task: SchedulerTask): string {
  return task.name || `${task.plugin}.${task.method}`
}

/** 内核任务计划：cron 表达式优先（翻人话），否则固定间隔。 */
export function schedSchedule(task: SchedulerTask): string {
  if (task.schedule) return humanCron(task.schedule) || task.schedule
  return intervalLabel(task.interval_s) || '—'
}

export interface ParsedHeaders {
  headers?: Record<string, string>
  error?: string
}

/** 「每行 Key: Value」→ 对象；格式错误返回 { error }（与后端 Header 校验同口径）。 */
export function parseHeaders(text: string): ParsedHeaders {
  const headers: Record<string, string> = {}
  const lines = String(text || '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const idx = line.indexOf(':')
    if (idx <= 0) return { error: tt('headers.format', '第 {n} 行请求头格式应为「名称: 值」', { n: i + 1 }) }
    const name = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (!/^[A-Za-z0-9_-]+$/.test(name)) {
      return { error: tt('headers.name', '第 {n} 行请求头名称非法：{name}', { n: i + 1, name }) }
    }
    headers[name] = value
  }
  return { headers }
}

/** 插件 id 语法（PLUGIN-PROTOCOL §7.2）。 */
export const PLUGIN_ID_RE = /^[a-z][a-z0-9-]*$/
/** 插件方法名语法（点分，ADR-0047 允许下划线）。 */
export const METHOD_NAME_RE = /^[a-z][A-Za-z0-9_-]*(\.[a-z][A-Za-z0-9_-]*)*$/

/** 旧版常用预设（cron.templates 不可用时兜底，不白屏）。 */
export interface QuickPreset {
  id: string
  name: string
  why: string
  type: 'shell' | 'http'
  schedule: string
  command?: string
  url?: string
  method?: string
  comment: string
}

export const BUILTIN_PRESETS: QuickPreset[] = [
  {
    id: 'backup',
    name: '每天备份站点',
    type: 'shell',
    schedule: '0 3 * * *',
    command: 'tar czf /var/backups/site-$(date +%F).tar.gz /var/www',
    comment: '每日备份站点',
    why: '注意：/var/www 与 /var/backups 不是 Kore 的实际路径，必须先改成你的站点目录与备份目录，否则到点会失败',
  },
  {
    id: 'cleanup',
    name: '每周清理日志',
    type: 'shell',
    schedule: '0 4 * * 0',
    command: "find /var/log -name '*.log' -mtime +14 -delete",
    comment: '每周清理日志',
    why: '每周日 04:00 删除 14 天前的 .log',
  },
  {
    id: 'health',
    name: '每小时健康检查',
    type: 'http',
    schedule: '0 * * * *',
    url: 'https://example.com/health',
    method: 'GET',
    comment: '每小时健康检查',
    why: '每小时访问一次健康检查地址',
  },
  {
    id: 'cert',
    name: '每月检查证书到期',
    type: 'http',
    schedule: '0 6 1 * *',
    url: 'https://example.com',
    method: 'GET',
    comment: '每月检查证书到期',
    why: '每月 1 日 06:00 检查 HTTPS 端点',
  },
]

/** 预设命令里的示例路径是否仍需修改（/var/www、/var/backups 不是 Kore 实际路径）。 */
export const PLACEHOLDER_PATH_RE = /\/var\/www|\/var\/backups/

export function commandNeedsPathFix(value: string): boolean {
  return PLACEHOLDER_PATH_RE.test(String(value || ''))
}

/** 异常任务判定：路径风险或最近一次执行失败。 */
export function entryAbnormal(entry: CronEntry, latest: RunRecord | null): boolean {
  if (entryRisk(entry)) return true
  if (!latest) return false
  return !!(latest.runnerError || latest.timedOut || latest.exitCode !== 0)
}
