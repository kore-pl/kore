// 健康焦点：把系统快照、插件、告警与计划任务折成「一句话结论 + 六项分项 + 健康分」。
// 口径沿用旧概览 web/app.js:1537 ovHealth()：权重只在有数据的项上归一，
// 缺数据既不扣分也不冒充正常；分项 tone 用同一本账（占用 80/90、负载 1×/2× 核数）。
import type { AlertCounts, HealthCheck, HealthSummary, PluginCounts, SchedulerTask, SystemSnapshot, Tone } from './types'
import { loadTone, pctText, toneOf } from './system'

export interface HealthInput {
  system: SystemSnapshot | null
  pluginCounts: PluginCounts | null
  alertCounts: AlertCounts | null
  alertsKnown: boolean
  tasks: SchedulerTask[] | null
}

const TONE_TEXT: Record<Exclude<Tone, 'info'>, string> = {
  ok: '正常',
  warn: '注意',
  fail: '异常',
  na: '未采集',
}

const TONE_RANK: Record<Exclude<Tone, 'info'>, number> = { na: 0, ok: 1, warn: 2, fail: 3 }

function worse(a: Exclude<Tone, 'info'>, b: Exclude<Tone, 'info'>): Exclude<Tone, 'info'> {
  return TONE_RANK[b] > TONE_RANK[a] ? b : a
}

function check(
  id: string,
  label: string,
  tone: Tone,
  value: string,
  detail: string,
  weight: number,
  href?: string,
  cta?: string,
): HealthCheck {
  return { id, label, tone, value, detail, weight, href, cta }
}

/** 计划任务里上次执行失败 / 超时的数量（内核 scheduler 的真实 last_result 取值）。 */
export function failedTasks(tasks: SchedulerTask[] | null): SchedulerTask[] {
  return (tasks ?? []).filter((task) => task.last_result === 'failed' || task.last_result === 'timeout')
}

function serviceCheck(input: HealthInput): HealthCheck {
  const failedPlugins = input.pluginCounts?.failed ?? 0
  const critical = input.alertCounts?.critical ?? 0
  const warning = input.alertCounts?.warning ?? 0
  const alertsKnown = input.alertsKnown
  if (failedPlugins > 0) {
    return check('svc', '服务', 'fail', `插件异常 ${failedPlugins}`, '有插件进程运行失败，去插件管理看日志并重启', 20, '#/store/plugins', '去处理')
  }
  if (critical > 0) {
    return check('svc', '服务', 'fail', `严重告警 ${critical}`, '告警中心有严重告警待处理，先看再决定是否忽略', 20, '#/monitor/alert', '去处理')
  }
  if (warning > 0) {
    return check('svc', '服务', 'warn', `告警 ${warning}`, '有告警待确认，确认后可标记已读', 20, '#/monitor/alert', '去处理')
  }
  if (!alertsKnown) {
    return check('svc', '服务', 'na', '读取失败', '告警列表没有读到，可能是服务繁忙；去告警中心重试', 20, '#/monitor/alert', '去看')
  }
  const total = input.pluginCounts?.total ?? 0
  return check('svc', '服务', 'ok', '正常', total > 0 ? `无严重告警，${total} 个插件运行正常` : '无严重告警；还没有安装插件', 20)
}

function jobCheck(input: HealthInput): HealthCheck {
  if (input.tasks === null) {
    return check('job', '任务', 'na', '读取失败', '计划任务列表没有读到；去计划任务页重试', 10, '#/tasks', '看任务')
  }
  const failed = failedTasks(input.tasks)
  if (failed.length > 0) {
    const names = failed.slice(0, 2).map((task) => task.name || task.id)
    return check('job', '任务', 'fail', `${failed.length} 失败`, `最近失败：${names.join('、')}；去计划任务看输出并重试`, 10, '#/tasks', '看任务')
  }
  const enabled = input.tasks.filter((task) => task.enabled !== false).length
  return check('job', '任务', 'ok', '正常', enabled > 0 ? `共 ${enabled} 个启用的任务，上次执行正常` : '还没有启用的计划任务', 10, '#/tasks', '看任务')
}

/** 六项分项 + 加权分。输入为 null 的项记 na，不扣分。 */
export function buildHealth(input: HealthInput): HealthSummary {
  const snap = input.system
  const checks: HealthCheck[] = []

  const cpu = snap?.cpuPercent ?? null
  const cores = snap?.cpuCores ?? null
  checks.push(
    check(
      'cpu',
      'CPU',
      toneOf(cpu),
      pctText(cpu),
      cores !== null ? `${cores} 核 · 阈值 80% / 90%` : '缺少总使用率或核数',
      15,
      '#/monitor',
      '看监控',
    ),
  )

  const memory = snap?.memPercent ?? null
  checks.push(
    check(
      'mem',
      '内存',
      toneOf(memory),
      pctText(memory),
      snap?.memTotalText ? `${snap.memUsedText ?? '—'} / ${snap.memTotalText}` : '内核采样不含内存，安装监控插件后可见',
      15,
      '#/monitor',
      '看监控',
    ),
  )

  const disk = snap?.diskPercent ?? null
  checks.push(
    check(
      'disk',
      snap ? `磁盘 ${snap.diskMount === '磁盘' ? '' : snap.diskMount}`.trim() : '磁盘',
      toneOf(disk),
      pctText(disk),
      snap?.diskTotalText ? `${snap.diskUsedText ?? '—'} / ${snap.diskTotalText}` : '未读取到磁盘容量',
      20,
      '#/monitor/monitor?section=disk-analysis',
      '查磁盘',
    ),
  )

  const load1 = snap?.load1 ?? null
  checks.push(
    check(
      'load',
      '负载',
      loadTone(load1, cores),
      load1 === null ? '—' : load1.toFixed(2),
      cores !== null ? `对照 ${cores} 核 · 1 分钟均值` : '缺少核数，无法对照',
      10,
      '#/monitor',
      '看监控',
    ),
  )

  checks.push(serviceCheck(input))
  checks.push(jobCheck(input))

  const counts: HealthSummary['counts'] = { ok: 0, warn: 0, fail: 0, na: 0 }
  let tone: Exclude<Tone, 'info'> = 'na'
  let scoreSum = 0
  let weightSum = 0
  for (const item of checks) {
    const itemTone = item.tone === 'info' ? 'na' : item.tone
    counts[itemTone]++
    if (itemTone === 'na') continue
    tone = worse(tone, itemTone)
    weightSum += item.weight
    scoreSum += item.weight * (itemTone === 'ok' ? 1 : itemTone === 'warn' ? 0.6 : 0)
  }
  const score = weightSum > 0 ? Math.round((scoreSum / weightSum) * 100) : null
  const stateText = counts.na === checks.length ? TONE_TEXT.na : TONE_TEXT[tone]
  const need = counts.fail + counts.warn
  let headline =
    tone === 'fail'
      ? need > 0
        ? `有 ${need} 项要处理`
        : '运行异常'
      : tone === 'warn'
        ? `有 ${need} 项建议处理`
        : tone === 'ok'
          ? '系统运行正常'
          : '等待采集指标'
  // 6 项检查里 2 项没数据（约三分之一）就明说，不让 100 分看起来像全验过。
  if (counts.na >= 2) headline += '，指标不全'

  return { tone, score, stateText, headline, counts, checks }
}
