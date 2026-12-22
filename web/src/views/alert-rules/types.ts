// 此 key 对应旧模块 web/alert-rules.js（数据层）。
// 告警规则：监控项词表、本机规则读写（localStorage）、字段校验，以及 /api/v1/alerts 的契约类型。
//
// 规则存本机（旧版同款，键 kore:alert-rules:v1 向后兼容）；「测试触发」走真实端点
// POST /api/v1/alerts（system:admin + CSRF 双提交），真写一条告警进告警中心，不造假成功。
import { t } from '../../i18n'

/** 监控项 key：与 monitor 插件 alerts[] 的 cpu / memory / disk / load 四项同口径。 */
export type MetricKey = 'cpu' | 'memory' | 'disk' | 'load'

/** 监控项的显示名、单位、阈值范围与帮助文案（范围跟着监控项走，不手填魔法数）。 */
export interface MetricDef {
  key: MetricKey
  label: string
  unit: string
  min: number
  max: number
  step: number
  def: number
  help: string
}

export const METRICS: MetricDef[] = [
  {
    key: 'cpu',
    label: 'CPU 使用率',
    unit: '%',
    min: 1,
    max: 100,
    step: 1,
    def: 90,
    help: 'CPU 长时间超过该百分比时提醒；建议 80–90，太低会频繁提醒。',
  },
  {
    key: 'memory',
    label: '内存使用率',
    unit: '%',
    min: 1,
    max: 100,
    step: 1,
    def: 90,
    help: '内存占用超过该百分比时提醒；建议 80–90。',
  },
  {
    key: 'disk',
    label: '磁盘使用率',
    unit: '%',
    min: 1,
    max: 100,
    step: 1,
    def: 90,
    help: '磁盘占用超过该百分比时提醒；建议 85 左右，留出清理时间。',
  },
  {
    key: 'load',
    label: '系统负载（1 分钟均值）',
    unit: '',
    min: 0.1,
    max: 1024,
    step: 0.1,
    def: 8,
    help: '负载不是百分比；一般设为 CPU 核数的 1–2 倍，例如 4 核机器可填 8。',
  },
]

export const METRIC_MAP: Record<MetricKey, MetricDef> = {
  cpu: METRICS[0],
  memory: METRICS[1],
  disk: METRICS[2],
  load: METRICS[3],
}

/** 一条本机告警规则（旧版显式 schema，读盘时逐字段收口）。 */
export interface AlertRule {
  id: string
  name: string
  metric: MetricKey
  threshold: number
  enabled: boolean
  createdAt: string
  lastTriggeredAt: string
  triggerCount: number
}

/** 表单提交的纯数据（不含 id / 时间戳等派生字段）。 */
export interface RuleDraft {
  name: string
  metric: MetricKey
  threshold: number
}

/** 本机存储键：与旧版一致，升级后已有规则不丢。 */
export const STORE_KEY = 'kore:alert-rules:v1'

/** GET /api/v1/alerts 的单条记录（Go 真源 internal/core/httpapi/alerts.go AlertView）。 */
export interface AlertView {
  id: string
  ts: string
  severity: string
  source: string
  title: string
  detail?: string
  seen: boolean
  count: number
}

/** GET /api/v1/alerts 的响应体（handlers_alerts.go alertsListBody）。 */
export interface AlertListBody {
  alerts: AlertView[]
  count: number
  unread: number
  limit: number
}

/** 取 i18n 文案；缺项用视图内中文兜底（约定：绝不显示 key 名）。 */
export function T(key: string, fallback: string, params?: Record<string, string | number>): string {
  return t(key, params, fallback) || fallback
}

/** 按 key 取监控项定义；未知 key 返回 undefined（不猜）。 */
export function metricOf(key: string): MetricDef | undefined {
  return (METRIC_MAP as Record<string, MetricDef | undefined>)[key]
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function uid(): string {
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 数字解析：空串 / 非数字返回 null（与旧版 num 同口径）。 */
export function num(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** 紧凑时间：MM-DD HH:mm；空值或非法日期显示「从未触发」。 */
export function fmtShort(value: string): string {
  if (!value) return '从未触发'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '从未触发'
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** 读盘即收口：损坏 / 越界字段丢弃或归位，坏数据不进 UI（内部 unknown → 具体类型）。 */
export function normalizeRule(raw: unknown): AlertRule | null {
  if (!isRecord(raw)) return null
  const metric = metricOf(String(raw.metric ?? ''))
  if (!metric) return null
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 40) : ''
  const threshold = num(raw.threshold)
  if (!name || threshold === null || threshold < metric.min || threshold > metric.max) return null
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
    name,
    metric: metric.key,
    threshold,
    enabled: Boolean(raw.enabled),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso(),
    lastTriggeredAt: typeof raw.lastTriggeredAt === 'string' ? raw.lastTriggeredAt : '',
    triggerCount: Math.max(0, Math.floor(num(raw.triggerCount) ?? 0)),
  }
}

/** 从本机读全部规则；JSON 损坏或存储不可用时返回空数组（不抛）。 */
export function loadRules(): AlertRule[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) || '[]')
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const out: AlertRule[] = []
    for (const raw of parsed) {
      const rule = normalizeRule(raw)
      if (rule && !seen.has(rule.id)) {
        seen.add(rule.id)
        out.push(rule)
      }
    }
    return out
  } catch {
    return []
  }
}

/** 写回本机；成功返回空串，失败返回可操作的中文原因（不静默）。 */
export function saveRules(rules: AlertRule[]): string {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(rules))
    return ''
  } catch {
    return '保存到本机失败：浏览器存储不可用或空间已满。请检查浏览器隐私设置后重试，本次改动尚未保存。'
  }
}

/** 表单校验：返回空串表示通过；否则是 ≥8 字、含「请/应/需/例/如」的人话错误。 */
export function validateRule(name: string, metricKey: MetricKey, thresholdRaw: string): string {
  const trimmed = String(name || '').trim()
  if (!trimmed) return '请填写规则名称，例如「CPU 持续偏高」，不超过 40 个字。'
  if (trimmed.length > 40) return '规则名称太长了，请缩到 40 个字以内，例如「磁盘空间不足」。'
  const metric = metricOf(metricKey)
  if (!metric) return '请选择一个监控项（CPU、内存、磁盘或系统负载）。'
  const value = num(thresholdRaw)
  if (value === null) return `请填写阈值数字，例如 ${metric.def}${metric.unit}，不要填文字或留空。`
  if (value < metric.min || value > metric.max) {
    return `${metric.label}的阈值应在 ${metric.min} 到 ${metric.max}${metric.unit} 之间，例如 ${metric.def}${metric.unit}。`
  }
  return ''
}

/** 告警来源的中文名（受控词表：audit / plugin / resource / slot）。 */
export function sourceLabel(source: string): string {
  const labels: Record<string, string> = {
    audit: '审计',
    plugin: '插件',
    resource: '资源',
    slot: '槽位',
  }
  return labels[source] ?? source ?? '未知来源'
}

/** 告警级别的中文名（受控词表：critical / warning / info）。 */
export function severityLabel(severity: string): string {
  const labels: Record<string, string> = { critical: '严重', warning: '警告', info: '提示' }
  return labels[severity] ?? severity ?? '提示'
}
