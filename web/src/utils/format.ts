// 通用格式化（无框架、无依赖）：字节 / 时间 / 百分比 / 时长。
// 约定：空值（null / undefined / NaN / 空串 / 非法日期）一律返回「—」，绝不显示 0 冒充数据。

const EMPTY = '—'

function isEmptyNumber(value: number | null | undefined): boolean {
  return value === null || value === undefined || !Number.isFinite(value)
}

/** 二进制单位（1024 进制，与资源预算口径一致）：B / KiB / MiB / GiB / TiB / PiB。 */
const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'] as const

/** 人类可读字节数，例如 1536 → "1.5 KiB"；空值 → "—"。 */
export function formatBytes(bytes: number | null | undefined, decimals = 1): string {
  if (isEmptyNumber(bytes)) return EMPTY
  const n = bytes as number
  if (n === 0) return `0 ${BYTE_UNITS[0]}`
  const sign = n < 0 ? '-' : ''
  let value = Math.abs(n)
  let unit = 0
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  // 字节单位不带小数；其余按 decimals 去掉尾随 0
  const text = unit === 0 ? String(Math.round(value)) : trimZeros(value.toFixed(decimals))
  return `${sign}${text} ${BYTE_UNITS[unit]}`
}

function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text
}

/** 百分比，例如 12.345 → "12.3%"；空值 → "—"。 */
export function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (isEmptyNumber(value)) return EMPTY
  return `${trimZeros((value as number).toFixed(decimals))}%`
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export interface FormatTimeOptions {
  /** 只显示日期（YYYY-MM-DD）。 */
  dateOnly?: boolean
  /** 只显示时间（HH:mm:ss）。 */
  timeOnly?: boolean
  /** 是否显示秒，默认 true。 */
  seconds?: boolean
}

/**
 * 本地时间格式化：数字时间戳（< 1e12 视为秒，否则毫秒）、RFC3339 字符串或 Date。
 * 空值 / 非法日期 → "—"。示例："2026-12-20 22:54:13"。
 */
export function formatTime(
  value: number | string | Date | null | undefined,
  options: FormatTimeOptions = {},
): string {
  if (value === null || value === undefined || value === '') return EMPTY
  let date: Date
  if (value instanceof Date) {
    date = value
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return EMPTY
    date = new Date(value < 1e12 ? value * 1000 : value)
  } else {
    date = new Date(value)
  }
  if (Number.isNaN(date.getTime())) return EMPTY

  const ymd = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
  const hms = `${pad2(date.getHours())}:${pad2(date.getMinutes())}${
    options.seconds === false ? '' : `:${pad2(date.getSeconds())}`
  }`
  if (options.dateOnly) return ymd
  if (options.timeOnly) return hms
  return `${ymd} ${hms}`
}

/** 时长（毫秒）→ 中文短句：<1s 用毫秒，<1min 用秒，<1h 用分，<1d 用小时，否则天+小时。空值 → "—"。 */
export function formatDuration(ms: number | null | undefined): string {
  if (isEmptyNumber(ms)) return EMPTY
  const total = Math.max(0, Math.round(ms as number))
  if (total < 1000) return `${total} 毫秒`
  const seconds = total / 1000
  if (seconds < 60) return `${trimZeros(seconds.toFixed(1))} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    const rest = Math.round(seconds - minutes * 60)
    return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    const rest = minutes - hours * 60
    return rest > 0 ? `${hours} 小时 ${rest} 分` : `${hours} 小时`
  }
  const days = Math.floor(hours / 24)
  const restHours = hours - days * 24
  return restHours > 0 ? `${days} 天 ${restHours} 小时` : `${days} 天`
}
