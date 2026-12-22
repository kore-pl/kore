// 账户中心的展示映射：时间 / 相对时间 / 浏览器摘要 / 异常标记 / token 权限名 / 口令强度。
// 只做展示，不含请求；未知值原样返回，绝不吞成「未知错误」。
import { formatTime } from '../../utils/format'
import type { LoginRecord } from './api'

/** 与 internal/core/httpapi/handlers.go 的 passwordMinLen 对齐。 */
export const PASSWORD_MIN_LEN = 12

/** 单管理员体系：登录与改密都显式带账号（ADR-0057 T6，默认 admin）。 */
export const ADMIN_USERNAME = 'admin'

/** 本地时间；空值 / 非法值显示「未知」而不是 1970。 */
export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '未知'
  const text = formatTime(iso)
  return text === '—' ? '未知' : text
}

/** 相对时间：最后活跃 / 最近登录用（与后端 5 分钟节流粒度相称）。 */
export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return '未知'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '未知'
  const diff = Math.floor((Date.now() - date.getTime()) / 1000)
  if (diff < 0) return fmtTime(iso)
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`
  return fmtTime(iso)
}

/** 只留「像浏览器」的片段，避免把整串 UA 塞进手机屏。 */
export function uaSummary(ua: string | null | undefined): string {
  if (!ua) return '未知浏览器'
  const text = String(ua)
  const browser = text.match(/(Edg|Chrome|Firefox|Safari|OPR|MicroMessenger|curl|Wget)[/ ]?([0-9.]+)?/)
  const os = text.match(/(Windows NT [0-9.]+|Mac OS X [0-9_.]+|Android [0-9.]+|iPhone OS [0-9_]+|Linux)/)
  let out = browser ? browser[1] + (browser[2] ? ` ${browser[2]}` : '') : text.slice(0, 24)
  if (os) out += ` · ${os[1].replace(/_/g, '.')}`
  return out.length > 60 ? `${out.slice(0, 60)}…` : out
}

export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'info'

export interface FlagInfo {
  label: string
  tone: Tone
  hint: string
}

/** 登录记录异常标记（后端 loginRecordView.flags）。 */
export function flagInfo(flag: string): FlagInfo {
  switch (flag) {
    case 'new_network':
      return { label: '首次该网段登录', tone: 'warn', hint: '30 天内这个网段第一次成功登录；如果是你自己换网络就正常。' }
    case 'fail_burst':
      return { label: '同网段多次失败', tone: 'bad', hint: '同一网段失败达到 3 次以上，可能有人在试口令。' }
    case 'rate_limited':
      return { label: '触发失败延迟', tone: 'bad', hint: '失败次数多到触发了递增延迟，建议检查来源并考虑开启登录网络限制。' }
    default:
      return { label: flag, tone: 'muted', hint: '后端新增的标记，暂未映射说明。' }
  }
}

/** 登录结果（loginRecordView.result）：成功 / 失败双通道。 */
export function resultInfo(result: string): { label: string; tone: Tone } {
  if (result === 'ok') return { label: '成功', tone: 'ok' }
  if (result === 'failed' || result === 'error' || result === 'denied') return { label: '失败', tone: 'bad' }
  return { label: result || '未知', tone: 'muted' }
}

/** 口令强度分值（0–3 档）：口径与后端 PasswordStrength 的「长度阶梯 + 字符种类」一致，仅作即时提示。 */
export function passwordStrength(pw: string): { score: number; label: string; tone: Tone } {
  if (!pw) return { score: 0, label: '等待输入', tone: 'muted' }
  if (pw.length < PASSWORD_MIN_LEN) {
    return { score: 0, label: `太短（不足 ${PASSWORD_MIN_LEN} 位）`, tone: 'bad' }
  }
  let score = 0
  let classes = 0
  if (/[a-zA-Z]/.test(pw)) classes += 1
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) classes += 1
  if (/[0-9]/.test(pw)) classes += 1
  if (/[^A-Za-z0-9]/.test(pw)) classes += 1
  if (pw.length >= 10) score += 1
  if (pw.length >= 14) score += 1
  if (pw.length >= 18) score += 1
  if (classes >= 3) score += 1
  score = Math.min(score, 4)
  const labels = ['弱', '较弱', '一般', '强', '很强']
  const tones: Tone[] = ['bad', 'bad', 'warn', 'ok', 'ok']
  return { score, label: labels[score] ?? '一般', tone: tones[score] ?? 'muted' }
}

/** token 权限范围的人话。 */
export function scopeLabel(scope: string): string {
  if (scope === 'read') return '只读（只能查看）'
  if (scope === 'admin') return '全部（可修改设置）'
  return scope || '未声明'
}

/** 一条登录记录的可读摘要（用于 aria-label / title）。 */
export function recordSummary(record: LoginRecord): string {
  const result = resultInfo(record.result).label
  return `${fmtTime(record.at)} ${record.ip || '本机通道'} ${result}`
}
