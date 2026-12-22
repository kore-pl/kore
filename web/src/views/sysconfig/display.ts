// 系统设置视图的展示换算：把插件返回的原始字段转成一句人话。
// 空值一律显示「—」，不拿 0 冒充数据（与 utils/format 的口径一致）。
import { formatDuration } from '../../utils/format'

/** 空值兜底：'', null, undefined 都显示破折号。 */
export function dash(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  const text = String(value).trim()
  return text ? text : '—'
}

/** 运行时长（秒）→「3 天 4 小时」。 */
export function uptimeText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '—'
  return formatDuration(seconds * 1000)
}

/** 主频（MHz）→「3200 MHz」；0 表示读不到。 */
export function mhzText(mhz: number | null | undefined): string {
  if (mhz === null || mhz === undefined || !Number.isFinite(mhz) || mhz <= 0) return '—'
  return `${Math.round(mhz)} MHz`
}

/** NTP 三态（插件用字符串表达 true / false / unknown）。 */
export function ntpText(state: string | null | undefined): string {
  if (state === 'true') return '已同步'
  if (state === 'false') return '未同步'
  return '未知'
}

/** NTP 三态对应的状态色。 */
export function ntpTone(state: string | null | undefined): 'ok' | 'warn' | 'na' {
  if (state === 'true') return 'ok'
  if (state === 'false') return 'warn'
  return 'na'
}

/** swap 类型（插件原样给 partition / file）。 */
export function swapTypeText(type: string | null | undefined): string {
  if (type === 'partition') return '分区'
  if (type === 'file') return '文件'
  return dash(type)
}

/** 挂载选项数组 → 逗号分隔；空显示「—」。 */
export function optionsText(options: string[] | null | undefined): string {
  return options && options.length > 0 ? options.join(',') : '—'
}

/** 百分比安全格式化：插件给 0 与「不可读」是两回事，由调用方先判断 stats_available。 */
export function percentText(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value.toFixed(1)}%`
}
