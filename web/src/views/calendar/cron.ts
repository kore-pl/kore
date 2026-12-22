// 运维日历的 cron 解析与日期工具：
// - 只判断「某天是否会跑」，不产生精确时分（crontab 没有 next/last 字段，不编造）；
// - 标准 cron：日（month-day）与周（day-of-week）都受限时取 OR，都 '*' 时每天。
// 契约来源：5 段表达式（分 时 日 月 周），与 cron 插件 / 内核 scheduler 同口径。

/** 两位补零。 */
export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** 本地日期 key：YYYY-MM-DD。 */
export function dateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`
}

/** ISO 时间 → 本地日期 key；解析不了返回空串。 */
export function keyFromISO(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 100) return ''
  return dateKey(d.getFullYear(), d.getMonth(), d.getDate())
}

/** ISO 时间 → 本地「YYYY-MM-DD HH:mm」；解析不了返回空串。 */
export function fmtLocal(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 100) return ''
  return `${dateKey(d.getFullYear(), d.getMonth(), d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** cron 字段是否匹配某个值（支持星号、区间 a-b、步长 /n、逗号列表）。 */
export function fieldHas(field: string, value: number): boolean {
  if (!field || field === '*') return true
  for (const group of String(field).split(',')) {
    let step = 1
    let base = group
    const slash = group.indexOf('/')
    if (slash >= 0) {
      base = group.slice(0, slash)
      step = parseInt(group.slice(slash + 1), 10) || 1
    }
    if (base === '*') {
      if (value % step === 0) return true
    } else if (base.includes('-')) {
      const [lo, hi] = base.split('-').map((part) => parseInt(part, 10))
      if (value >= lo && value <= hi && (value - lo) % step === 0) return true
    } else {
      const one = parseInt(base, 10)
      if (!Number.isNaN(one) && value === one) return true
    }
  }
  return false
}

/** 这条 cron 表达式在某天是否会跑。 */
export function cronRunsOn(expr: string | null | undefined, date: Date): boolean {
  if (!expr || typeof expr !== 'string') return false
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) return false
  if (!fieldHas(parts[3], date.getMonth() + 1)) return false
  const dom = parts[2]
  const dow = parts[4]
  const domAny = dom === '*'
  const dowAny = dow === '*'
  if (domAny && dowAny) return true
  if (!domAny && fieldHas(dom, date.getDate())) return true
  if (!dowAny && fieldHas(dow, date.getDay())) return true
  return false
}

const KNOWN: Record<string, string> = {
  '* * * * *': '每分钟',
  '0 * * * *': '每小时',
  '0 0 * * *': '每天 00:00',
  '0 3 * * *': '每天 03:00',
  '0 * * * 0': '每小时（周日）',
  '0 2 * * 0': '每周日 02:00',
  '0 6 1 * *': '每月 1 日 06:00',
  '0 0 1 * *': '每月 1 日 00:00',
}

/** cron 表达式翻成人话：常见预设直出，看不懂返回空串（不猜）。 */
export function humanCron(expr: string): string {
  if (!expr) return ''
  if (KNOWN[expr]) return KNOWN[expr]
  if (expr.split(/\s+/).length !== 5) return ''
  return ''
}

/** 当月天数。 */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

/** 当月 1 号是周几（0 = 周日，与旧日历一致）。 */
export function firstWeekday(year: number, month: number): number {
  return new Date(year, month, 1).getDay()
}

/** 周标签：周日在前（与旧日历一致）。 */
export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
