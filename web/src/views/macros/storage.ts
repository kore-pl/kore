// 操作宏的持久化与数据形状（localStorage key = kore.macros.v1）：
// 纯个人偏好，零后端、零 state 目录写入。
// G-24：字段与类型逐一列明，无 object / any 逃逸；G-30：敏感字段绝不落盘。

/** 一个宏步骤：录制时拦截到的 invoke 请求。 */
export interface MacroStep {
  /** 插件 id，如 site。 */
  plugin: string
  /** 方法限定名，如 site.list。 */
  method: string
  /** 入参：string / number / boolean / 数组 / 对象；敏感字段值为 null。 */
  params: Record<string, unknown>
  /** 是否含已脱敏字段（回放时跳过，绝不发 ***）。 */
  redacted: boolean
}

/** 宏最近一次执行摘要。 */
export interface MacroLastRun {
  at: string
  success: boolean
  total: number
  ok: number
  fail: number
}

/** 宏定义。 */
export interface Macro {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** 单步失败策略。 */
  onFail: 'stop' | 'continue'
  steps: MacroStep[]
  lastRun: MacroLastRun | null
}

/** 历史记录里的单步结果。 */
export interface MacroHistoryStep {
  plugin: string
  method: string
  ok: boolean
  skipped: boolean
  error: string
}

/** 一次回放的历史记录（最多 30 条）。 */
export interface MacroHistory {
  id: string
  macroId: string
  macroName: string
  at: string
  success: boolean
  total: number
  ok: number
  fail: number
  aborted: boolean
  results: MacroHistoryStep[]
}

/** 落盘根形状。 */
export interface MacroData {
  version: 1
  macros: Macro[]
  history: MacroHistory[]
}

export const MACRO_STORAGE_KEY = 'kore.macros.v1'
export const HISTORY_MAX = 30

/** 方法名 → 中文标签（未命中回退原始限定名，不臆造能力）。 */
export const METHOD_LABEL: Record<string, string> = {
  'site.list': '列出站点',
  'site.get': '查看站点',
  'site.status': '站点状态',
  'site.create': '新建站点',
  'site.delete': '删除站点',
  'site.enable': '启用站点',
  'site.disable': '停用站点',
  'site.clone': '克隆站点',
  'site.config.get': '读取站点配置',
  'site.config.set': '设置站点配置',
  'site.traffic': '查看流量',
  'site.setPassword': '设置访问口令',
  'site.clearPassword': '关闭访问口令',
  'ssl.list': '列出证书',
  'ssl.expiring': '即将到期证书',
  'ssl.verify': '校验证书',
  'ssl.import': '导入证书',
  'ssl.selfsign': '自签证书',
  'ssl.renew': '续期证书',
  'ssl.renew.set': '设置自动续期',
  'ssl.https.status': 'HTTPS 状态',
  'ssl.acme.status': 'ACME 状态',
  'ssl.acme.issue': 'ACME 签发',
  'ssl.acme.auto': '自动 ACME',
  'ssl.acme.builtin.status': '内置 ACME 状态',
  'ssl.acme.builtin.issue': '内置 ACME 签发',
}

/** 步骤可读名：中文标签优先，否则原始方法名。 */
export function stepLabel(step: MacroStep): string {
  return METHOD_LABEL[step.method] || step.method
}

/** 生成带前缀与时间戳的本地 id。 */
export function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 100_000)}`
}

/** ISO 时间 → 本地时间串；空 / 非法给「从未执行」。 */
export function stamp(iso: string | null | undefined): string {
  if (!iso) return '从未执行'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '从未执行'
  return d.toLocaleString('zh-CN', { hour12: false })
}

/** 空数据。 */
export function emptyMacroData(): MacroData {
  return { version: 1, macros: [], history: [] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 读 localStorage；损坏 / 版本不符 / 形状不对一律回到空数据（不抛给界面）。 */
export function loadMacroData(): MacroData {
  try {
    const raw = window.localStorage.getItem(MACRO_STORAGE_KEY)
    if (!raw) return emptyMacroData()
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.version !== 1) return emptyMacroData()
    if (!Array.isArray(parsed.macros) || !Array.isArray(parsed.history)) return emptyMacroData()
    return {
      version: 1,
      macros: parsed.macros as Macro[],
      history: parsed.history as MacroHistory[],
    }
  } catch {
    return emptyMacroData()
  }
}

/** 写 localStorage；失败（隐私模式 / 配额满）返回 false，由界面如实提示。 */
export function saveMacroData(data: MacroData): boolean {
  try {
    window.localStorage.setItem(MACRO_STORAGE_KEY, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

// G-30：字段名匹配即脱敏（大小写不敏感）。password / token / secret / key 四类必匹配，
// 另覆盖常见变体。
const SENSITIVE_FIELD_RE = /(pass(word|wd)?|pwd|token|secret|key|apikey|api_key|credential|privatekey|private_key|pem|authorization)/i

export interface SanitizedParams {
  params: Record<string, unknown>
  redacted: boolean
}

/** 递归脱敏：命中敏感字段名的值置 null 并标 redacted；数组原样保留（不深挖）。 */
export function sanitizeParams(params: unknown): SanitizedParams {
  const src = isRecord(params) ? params : {}
  const out: Record<string, unknown> = {}
  let redacted = false
  for (const key of Object.keys(src)) {
    const value = src[key]
    if (SENSITIVE_FIELD_RE.test(key)) {
      out[key] = null
      redacted = true
    } else if (isRecord(value)) {
      const sub = sanitizeParams(value)
      out[key] = sub.params
      if (sub.redacted) redacted = true
    } else {
      out[key] = value
    }
  }
  return { params: out, redacted }
}
