// 完整性视图的纯格式化函数：体积、时间、指纹、cron 人话与 CSV 转义。
// 不读 DOM、不读全局状态，方便在 memo 里安全调用。

/** 字节数 → 人类可读（B / KiB / MiB / GiB）。 */
export function fmtBytes(n: number | null | undefined): string {
  const v = Number(n) || 0
  if (v < 1024) return `${v} B`
  if (v < 1048576) return `${(v / 1024).toFixed(1)} KiB`
  return v < 1073741824 ? `${(v / 1048576).toFixed(1)} MiB` : `${(v / 1073741824).toFixed(2)} GiB`
}

/** 体积差：+200 B / −1.2 KiB / ±0 B。 */
export function fmtDelta(n: number): string {
  const v = Number(n) || 0
  if (v === 0) return '±0 B'
  return `${v > 0 ? '+' : '−'}${fmtBytes(Math.abs(v))}`
}

function pad(v: number): string {
  return v < 10 ? `0${v}` : String(v)
}

/** ISO 时间 → 本地「YYYY-MM-DD HH:mm」；解析不了时原样返回。 */
export function fmtTime(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 秒级时间：同一次排查里连扫两次很常见，分钟级会显示成同一时刻。 */
export function fmtTimeSec(value?: string | null): string {
  const base = fmtTime(value)
  if (!value || base === '—') return base
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return base
  return `${base}:${pad(d.getSeconds())}`
}

/** sha256 只露前 8 位。 */
export function shortHash(hash?: string | null): string {
  return hash ? String(hash).slice(0, 8) : '—'
}

/** 基线 id 形如 bl-20261124-0210-7f3c9a12：前段常相同，露头尾才分得清。 */
export function idLabel(id?: string | null): string {
  const s = String(id || '')
  return s.length > 16 ? `${s.slice(0, 3)}…${s.slice(-8)}` : s || '—'
}

/** 路径的最后一段。 */
export function baseName(path?: string | null): string {
  const s = String(path || '')
  const i = s.lastIndexOf('/')
  return i >= 0 ? s.slice(i + 1) : s
}

const KNOWN_SCHEDULES: Record<string, string> = {
  '0 4 * * *': '每天 04:00',
  '0 3 * * *': '每天 03:00',
  '0 2 * * *': '每天 02:00',
  '0 * * * *': '每小时整点',
  '0 */6 * * *': '每 6 小时',
  '0 0 * * *': '每天 00:00',
  '0 3 * * 0': '每周日 03:00',
  '0 3 * * 1': '每周一 03:00',
  '0 3 1 * *': '每月 1 日 03:00',
}

/** cron 表达式翻成人话；不认识的表达式原样说明，不猜。 */
export function humanSchedule(expr?: string | null): string {
  const text = String(expr || '').trim()
  if (KNOWN_SCHEDULES[text]) return KNOWN_SCHEDULES[text]
  const m = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(text)
  if (m) return `每天 ${pad(Number(m[2]))}:${pad(Number(m[1]))}`
  return text ? `自定义（${text}）` : '—'
}

/** 逗号 / 空格 / 中文标点分隔的路径串拆成数组。 */
export function splitPaths(raw?: string | null): string[] {
  return String(raw || '')
    .split(/[\s,，;；]+/)
    .filter((s) => s.length > 0)
}

/** 导出文件名用的时间戳：YYYYMMDD-HHmm。 */
export function stamp(): string {
  const d = new Date()
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
}

/** CSV 单元格转义：含逗号 / 引号 / 换行时加引号并把引号翻倍。 */
export function csvCell(value: unknown): string {
  const s = String(value === undefined || value === null ? '' : value)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** 后端是否真的给了体积字段：旧插件整个键缺失 → undefined，界面显示「—」而不是 0 B。 */
export function hasNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** 本地时区日期时间是否落在给定起点之后。 */
export function afterTime(at: string, from: number): boolean {
  const t = Date.parse(at)
  return Number.isFinite(t) && t >= from
}
