// discover 视图的纯格式化函数：单位跟着数字走，空值一律返回空串（由调用方决定显示「—」）。
// 不读 DOM、不读全局状态，可在 memo 里安全调用。
import type { Service } from './types'

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** KiB → 人类可读（KiB / MiB / GiB）；负数或非数字返回空串。 */
export function fmtMem(kib?: number | null): string {
  if (kib === null || kib === undefined || !Number.isFinite(kib) || kib < 0) return ''
  if (kib < 1024) return `${Math.round(kib)} KiB`
  const mib = kib / 1024
  if (mib < 1024) return `${mib >= 100 ? Math.round(mib) : mib.toFixed(1)} MiB`
  return `${(mib / 1024).toFixed(2)} GiB`
}

/** CPU 百分比：≥10 取整，否则一位小数。 */
export function fmtCPU(pct?: number | null): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return ''
  return `${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%`
}

/** 秒 → 中文时长（秒 / 分钟 / 小时+分 / 天+小时）。 */
export function fmtDur(sec?: number | null): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return ''
  if (sec < 60) return `${Math.round(sec)} 秒`
  if (sec < 3600) return `${Math.floor(sec / 60)} 分钟`
  if (sec < 86400) return `${Math.floor(sec / 3600)} 小时 ${Math.floor((sec % 3600) / 60)} 分`
  return `${Math.floor(sec / 86400)} 天 ${Math.floor((sec % 86400) / 3600)} 小时`
}

/** ISO 时间 → 本地 HH:mm；解析不了返回空串。 */
export function fmtClock(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** ISO 时间 → 本地「M月D日 HH:mm」；解析不了返回空串。 */
export function fmtDay(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}月${d.getDate()}日 ${fmtClock(iso)}`
}

/** 地址族 → 展示名。 */
export function familyText(family?: string): string {
  if (family === 'ipv4') return 'IPv4'
  if (family === 'ipv6') return 'IPv6'
  return family || '—'
}

/** 版本展示：服务端版本优先，其次客户端版本；都没有返回空串。 */
export function serviceVersion(s: Service): string {
  if (s.version_source === 'server' && s.server_version) return s.server_version
  if (s.version_source === 'client' && s.client_version) return s.client_version
  return s.client_version || s.server_version || ''
}

/** 版本来源标签：告诉用户这个号是服务端的还是客户端二进制的，不混为一谈。 */
export function versionSourceLabel(s: Service): string {
  if (!serviceVersion(s)) return ''
  if (s.version_source === 'server') return '服务端'
  if (s.version_source === 'client') return '客户端'
  return '来源未知'
}

/** docker 的端口展示串（"0.0.0.0:8080->80/tcp, :::8080->80/tcp"）→ 宿主端口数组。 */
export function hostPortsOf(display?: string): number[] {
  const out: number[] = []
  for (const part of String(display || '').split(',')) {
    const seg = part.trim()
    const arrow = seg.indexOf('->')
    if (arrow < 0) continue
    const host = seg.slice(0, arrow)
    const colon = host.lastIndexOf(':')
    const num = Number.parseInt(host.slice(colon + 1), 10)
    if (Number.isFinite(num) && num > 0 && !out.includes(num)) out.push(num)
  }
  return out
}
