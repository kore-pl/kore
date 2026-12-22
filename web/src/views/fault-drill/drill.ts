// 此 key 对应旧模块 web/fault-drill.js（数据层）。
// 故障演练：场景词表、可演练插件判定（核心屏蔽 + 白名单 + 在用提示）、本地报告存储。
//
// 安全红线（与旧版一致，刻进代码）：只允许非核心插件白名单；核心 / 正在使用的插件一律禁止
// 并给人话原因；本视图所有「演练」都是只读观察，不 kill、不注入超时、不写磁盘，
// 报告只落本机 localStorage（kore:faultdrill:v1），不动共享后端。
import { formatDuration } from '../../utils/format'

/** 一个演练场景：会做什么、预期什么、风险与是否需要后端受控端点。 */
export interface DrillScenario {
  id: string
  name: string
  does: string
  expect: string
  risk: '低' | '中' | '高'
  reversible: boolean
  needBackend: string
}

export const SCENARIOS: DrillScenario[] = [
  {
    id: 'kill_plugin',
    name: '结束一个非核心插件进程',
    does: '向选中的非核心插件进程发出结束信号，观察主壳与插件的降级/自愈。',
    expect: 'supervisor 应在数秒内自动重启该插件；主壳保持可操作、其它插件不受影响。',
    risk: '中',
    reversible: true,
    needBackend: '真实结束进程需后端受控端点（supervisor 受控重启）；本页当前为只读观察演练。',
  },
  {
    id: 'api_timeout',
    name: '模拟某个 API 超时',
    does: '模拟某插件方法调用超时，观察主壳请求是否超时降级、是否有明确错误提示。',
    expect: '主壳应在超时后给出人话错误、不卡死界面、不影响其它请求。',
    risk: '低',
    reversible: true,
    needBackend: '真实超时注入需后端受控端点；本页当前为只读观察演练。',
  },
  {
    id: 'disk_full',
    name: '模拟磁盘写满',
    does: '模拟插件写入目录空间耗尽，观察是否有明确失败提示、是否误写系统状态。',
    expect: '写入应失败并给可操作提示，不应破坏配置或留下半写文件。',
    risk: '高',
    reversible: true,
    needBackend: '真实写满模拟需隔离临时目录；本页当前绝不触碰磁盘，为只读观察演练。',
  },
]

/** 核心插件硬屏蔽清单：命中即禁止演练，并给出人话原因（不暴露内部术语）。 */
export const CORE_PLUGINS: Record<string, string> = {
  site: '网站服务正在承载站点，演练会导致网站中断。',
  ssl: '证书服务负责全站加密，演练会影响 HTTPS 访问。',
  firewall: '防火墙是安全边界，演练会短暂失去防护。',
  waf: 'Web 防护是安全边界，演练会短暂失去防护。',
  process: '进程管理是排障入口，演练会让您失去观察手段。',
  terminal: '终端是运维入口，演练会中断正在进行的操作。',
  container: '容器服务承载运行中应用，演练会导致应用中断。',
  'db-mysql': '数据库承载业务数据，演练可能影响读写。',
  'db-postgres': '数据库承载业务数据，演练可能影响读写。',
  redis: '缓存/数据库承载业务数据，演练可能影响读写。',
  backup: '备份服务负责数据安全，演练会影响恢复能力。',
  cron: '定时任务负责自动运维，演练可能错过计划任务。',
  'app-deploy': '部署服务承载着手的发布流程，演练会中断部署。',
  monitor: '监控服务是观察系统状态的眼睛，演练会致盲。',
  logs: '日志服务是排障依据，演练会丢失现场。',
}

/** 非核心插件白名单（双重护栏：白名单 + 排除核心）。 */
export const ALLOWLIST = [
  'echo',
  'discover',
  'dns',
  'runtime-php',
  'runtime-node',
  'runtime-python',
  'integrity',
  'ssh-guard',
]

/** 「当前在用」提示：state=ready 时视为在用（保守口径）。 */
const IN_USE_HINT: Record<string, string> = {
  discover: '正在用于服务发现',
  integrity: '正在用于完整性校验（安全边界）',
}

/** 本视图只依赖 PluginStatus 的这几个字段（Go 真源 internal/core/httpapi/types.go）。 */
export interface PluginSummary {
  id: string
  name?: string
  state?: string
  enabled?: boolean
}

export interface PluginCandidate extends PluginSummary {
  // toCandidates 已用 id 兜底，候选清单里的 name 一定有值。
  name: string
  allowed: boolean
  reason: string
}

/** 判定一个插件能否作为演练目标；返回人话原因。 */
export function classify(plugin: PluginSummary): { allowed: boolean; reason: string } {
  const core = CORE_PLUGINS[plugin.id]
  if (core) return { allowed: false, reason: core }
  if (!ALLOWLIST.includes(plugin.id)) {
    return { allowed: false, reason: '该插件不在可演练名单内，为避免影响服务已跳过。' }
  }
  const hint = IN_USE_HINT[plugin.id]
  if (hint && plugin.state === 'ready') {
    return { allowed: false, reason: `${hint}，演练会影响当前使用，请先停下相关操作。` }
  }
  if (!plugin.enabled || plugin.state !== 'ready') {
    return { allowed: false, reason: `该插件当前未运行（状态：${plugin.state || '未知'}），无需演练。` }
  }
  return { allowed: true, reason: '' }
}

/** 把插件列表映射成候选清单（保留全部插件，allowed 决定是否可选）。 */
export function toCandidates(plugins: PluginSummary[]): PluginCandidate[] {
  return plugins.map((plugin) => {
    const verdict = classify(plugin)
    return {
      id: plugin.id,
      name: plugin.name || plugin.id,
      state: plugin.state || '',
      enabled: plugin.enabled,
      allowed: verdict.allowed,
      reason: verdict.reason,
    }
  })
}

/** 一条演练报告（只读观察结果，落本机）。 */
export interface DrillReport {
  id: string
  scenario: string
  scenarioName: string
  target: string
  targetName: string
  time: string
  result: string
  recoverMs: number
  dryRun: boolean
}

export const REPORT_KEY = 'kore:faultdrill:v1'
export const REPORT_MAX = 50
/** 只读观察窗口（秒）：本地倒计时，不轮询后端。 */
export const OBSERVE_SEC = 10

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** 读盘即收口：只保留形状正确的报告，字段逐个定形（内部 unknown → 具体类型）。 */
function normalizeReport(raw: unknown): DrillReport | null {
  if (!isRecord(raw)) return null
  const scenarioName = typeof raw.scenarioName === 'string' ? raw.scenarioName : ''
  const targetName = typeof raw.targetName === 'string' ? raw.targetName : ''
  if (!scenarioName || !targetName) return null
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `drill-${Math.random().toString(36).slice(2, 10)}`,
    scenario: typeof raw.scenario === 'string' ? raw.scenario : '',
    scenarioName,
    target: typeof raw.target === 'string' ? raw.target : '',
    targetName,
    time: typeof raw.time === 'string' ? raw.time : '',
    result: typeof raw.result === 'string' ? raw.result : '',
    recoverMs: Math.max(0, Math.floor(Number(raw.recoverMs) || 0)),
    dryRun: raw.dryRun !== false,
  }
}

/** 读本机报告；损坏或存储不可用时返回空数组（不抛）。 */
export function loadReports(): DrillReport[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(REPORT_KEY) || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(normalizeReport)
      .filter((item): item is DrillReport => item !== null)
      .slice(0, REPORT_MAX)
  } catch {
    return []
  }
}

/** 追加一条报告并返回新的列表；存储失败不阻断演练（与旧版一致）。
 *  existing 传当前视图里的列表，避免 localStorage 与界面状态短暂不一致时把旧记录带回来。 */
export function saveReport(report: DrillReport, existing?: DrillReport[]): DrillReport[] {
  const next = [report, ...(existing ?? loadReports())].slice(0, REPORT_MAX)
  try {
    localStorage.setItem(REPORT_KEY, JSON.stringify(next))
  } catch {
    // 存储不可用：本次演练照常完成，只是不跨刷新保留。
  }
  return next
}

/** 清空本机报告。 */
export function clearReports(): void {
  try {
    localStorage.removeItem(REPORT_KEY)
  } catch {
    // 存储不可用：界面清空即可。
  }
}

/** 报告时间的显示：本地时间；非法时间显示「时间未知」。 */
export function fmtWhen(value: string): string {
  const date = new Date(value)
  if (!value || Number.isNaN(date.getTime())) return '时间未知'
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 恢复耗时的人类可读文案（模拟值也如实标注）。 */
export function fmtRecover(ms: number, dryRun: boolean): string {
  const base = formatDuration(ms)
  return dryRun ? `${base}（模拟）` : base
}

/** 风险等级的语义色（高→危险、中→警告、低→成功）。 */
export function riskTone(risk: DrillScenario['risk']): 'fail' | 'warn' | 'ok' {
  if (risk === '高') return 'fail'
  if (risk === '中') return 'warn'
  return 'ok'
}
