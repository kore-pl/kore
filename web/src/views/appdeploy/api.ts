// 应用部署的 API 适配与纯函数：
// - 只经共享 client 调插件方法（不直接 fetch），长任务单独放宽超时；
// - 插件可用性探测（GET /api/v1/plugins）与降级分类（未装 / 无权限 / 版本太旧 / 其它）；
// - 后端错误 → 人话「怎么办」；格式化与小工具。
// 契约来源：kore-plugin-app-deploy/internal/apop/{call,types,artifact,validate}.go。
import { apiGet, apiPost, ApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import type { InstalledPlugin, PluginAvailability } from './types'

/** 插件 id：同时是 invoke 路径段与方法域前缀。 */
export const PLUGIN_ID = 'app-deploy'
/** 0.3.0 引入 upload / deployFromArtifact / upgrade / jobs（见插件 CHANGELOG）。 */
export const MIN_METHOD_VERSION = '0.3.0'
/** 0.4.0 引入 stop / start / logs。 */
export const MIN_CONTROL_VERSION = '0.4.0'
/** 部署名强制前缀（app-deploy 容器命名空间隔离，validate.go ContainerPrefix）。 */
export const NAME_PREFIX = 'kore-app-'
/** 一次 invoke 的请求体上限是 8 MiB；base64 膨胀 4/3，留出 JSON 余量后取 5 MiB。 */
export const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024

/** 普通只读调用的超时。 */
const TIMEOUT_MS = 30_000
/** 部署 / 上传 / 升级 / 移除这类真实 docker 动作的超时（插件单条 docker 命令上限 300s）。 */
const LONG_TIMEOUT_MS = 180_000

/** 本视图 i18n 取词：key 统一 appdeploy. 前缀，缺 key 回退中文，绝不显示 key 名。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`appdeploy.${key}`, params, fallback)
}

/** 调 app-deploy 方法（method 不带插件前缀，invoke 路径仍是 <id>.<method>）。 */
export function invokeApp<T>(
  method: string,
  params: Record<string, unknown> = {},
  long = false,
): Promise<T> {
  const id = encodeURIComponent(PLUGIN_ID)
  return apiPost<T>(`/api/v1/invoke/${id}/${id}.${encodeURIComponent(method)}`, params, {
    timeoutMs: long ? LONG_TIMEOUT_MS : TIMEOUT_MS,
  })
}

/** 读已装插件清单；失败抛 ApiError（视图据此给「插件状态未知」而不是假装没装）。 */
export async function fetchPlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<{ plugins?: InstalledPlugin[] }>('/api/v1/plugins')
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 按插件 id 判定可用性。 */
export function availabilityOf(plugins: InstalledPlugin[], id: string): PluginAvailability {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** 从插件清单取已装版本（未装为空串）。 */
export function versionOf(plugins: InstalledPlugin[], id: string): string {
  return String(plugins.find((item) => item.id === id)?.version ?? '')
}

/** 版本比较：数字逐段比，缺段按 0（只服务于「确认旧插件」这一件事）。 */
export function versionAtLeast(version: string, want: string): boolean {
  const a = String(version || '').split('.').map((x) => parseInt(x, 10) || 0)
  const b = String(want || '').split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0
    const y = b[i] || 0
    if (x !== y) return x > y
  }
  return true
}

/** 降级四态：无权限 / 未装或未启用 / 版本确认更旧 / 其它。 */
export type DegradeKind = 'denied' | 'notinstalled' | 'unsupported' | 'other'

/** 错误原文（ApiError 保留后端 message，不吞成「未知错误」）。 */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return String(err ?? '')
}

/** 错误码（非 ApiError 为空串）。 */
export function errorCode(err: unknown): string {
  return err instanceof ApiError ? err.code : ''
}

/**
 * 降级分类：「未知方法」只说明方法没找到，必须由版本证据支撑才敢提示「去升级」，
 * 否则按原始错误中性展示（可能是前端路径拼错，也可能是插件比前端新）。
 */
export function degrade(err: unknown, pluginVersion: string): DegradeKind {
  const code = errorCode(err)
  const msg = errorMessage(err)
  if (code === 'E_UNAUTHORIZED' || code === 'E_FORBIDDEN' || /无权限|未授权|E_UNAUTHORIZED/.test(msg)) {
    return 'denied'
  }
  if (/未安装|未 enable|插件不存在|插件未启用/.test(msg)) return 'notinstalled'
  if (/未知方法|不支持的方法|method\s+.*not\s+found/i.test(msg)) {
    return pluginVersion && !versionAtLeast(pluginVersion, MIN_METHOD_VERSION) ? 'unsupported' : 'other'
  }
  if (code === 'E_NOTFOUND') return 'notinstalled'
  return 'other'
}

/** 人话错误 + 下一步动作；错误原文保留在括号里供排障。 */
export function humanError(action: string, err: unknown, pluginVersion: string): string {
  const raw = errorMessage(err) || tt('error.unknown', '未知错误')
  const kind = degrade(err, pluginVersion)
  if (kind === 'notinstalled') {
    return tt('error.notInstalled', '{action}失败：应用部署插件还没安装好。怎么办：到软件商店安装并启用后刷新本页。', { action })
  }
  if (kind === 'denied') {
    return tt('error.denied', '{action}失败：当前账号没有部署权限。怎么办：让管理员在插件设置里授权后重试。', { action })
  }
  if (kind === 'unsupported') {
    return tt(
      'error.unsupported',
      '{action}失败：插件版本太旧（已确认 {version} < {min}），没有这个方法。怎么办：到软件商店升级应用部署插件后刷新。',
      { action, version: pluginVersion, min: MIN_METHOD_VERSION },
    )
  }
  const code = errorCode(err)
  if (code === 'E_CONFLICT' || /已被占用|已存在|端口.*占用/.test(raw)) {
    return tt('error.conflict', '{action}失败：名称或端口被占用了。怎么办：换一个应用名 / 端口再试（{raw}）。', { action, raw })
  }
  if (code === 'E_INVALID' || /非法|缺少必填|未声明|必须在/.test(raw)) {
    return tt('error.invalid', '{action}失败：填的内容不合要求。怎么办：按提示改好后重试（{raw}）。', { action, raw })
  }
  if (code === 'E_TIMEOUT') {
    return tt('error.timeout', '{action}超时了。怎么办：到「任务 / 历史」看是否仍在后台处理，稍后刷新列表再试。', { action })
  }
  return tt('error.other', '{action}失败：{raw}。怎么办：先重试；反复失败把这段原文交给维护者。', { action, raw })
}

/** 字节数格式化（沿用旧版口径，负数 / 非数字给破折号）。 */
export function fmtBytes(n: number | undefined | null): string {
  if (typeof n !== 'number' || !isFinite(n) || n < 0) return '—'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let value = n
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return (i ? value.toFixed(1) : String(value)) + ' ' + units[i]
}

/** ISO 时间 → 本地 `YYYY-MM-DD HH:mm`；解析失败原样返回。 */
export function fmtTime(iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return String(iso)
  const p = (x: number) => (x < 10 ? '0' : '') + x
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 部署状态 → 中文标签。 */
export function deploymentStatusText(status: string): string {
  if (status === 'running') return tt('status.running', '运行中')
  if (status === 'exited' || status === 'stopped') return tt('status.stopped', '已停止')
  if (status === 'missing') return tt('status.missing', '容器已不在')
  return status || tt('status.unknown', '未知')
}

/** 任务状态 → 中文标签。 */
export function jobStatusText(status: string): string {
  if (status === 'succeeded') return tt('status.succeeded', '成功')
  if (status === 'failed') return tt('status.failed', '失败')
  if (status === 'running') return tt('status.runningJob', '进行中')
  return status || tt('status.unknown', '未知')
}

/** 任务动作 → 中文标签。 */
export function actionText(action: string): string {
  const map: Record<string, string> = {
    upload: tt('action.upload', '上传'),
    upgrade: tt('action.upgrade', '升级'),
    deployFromArtifact: tt('action.deployFromArtifact', '部署登记'),
    deploy: tt('action.deploy', '部署'),
  }
  return map[action] ?? action ?? tt('action.job', '任务')
}

/** 文件名 → 制品名（去扩展名、收敛成合法字符）。 */
export function artifactNameOf(filename: string): string {
  let n = String(filename || '')
    .toLowerCase()
    .replace(/\.(tar\.gz|tgz|tar|zip)$/, '')
  n = n.replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return n || 'app'
}

/**
 * 部署名：自动补 kore-app- 前缀并收敛成后端合法形状（小写字母/数字/连字符，总长 ≤31）。
 * 用户仍可手改；后端 validate.go 是最终裁判。
 */
export function normalizedName(raw: string, templateId: string): string {
  let n = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/--+/g, '-')
  if (!n) n = String(templateId || 'app').toLowerCase().replace(/[^a-z0-9-]+/g, '-')
  if (n.startsWith(NAME_PREFIX)) n = n.slice(NAME_PREFIX.length)
  // 前缀 9 字符，后端总长上限 31 → 用户部分最多 22 字符。
  n = n.slice(0, 31 - NAME_PREFIX.length).replace(/-+$/g, '')
  return NAME_PREFIX + (n || 'app')
}

/** 重名自动加 -2/-3…（原则②自动发现），最多到 -99。 */
export function suggestName(templateId: string, taken: Set<string>): string {
  const base = normalizedName('', templateId)
  if (!taken.has(base)) return base
  for (let i = 2; i <= 99; i++) {
    const candidate = normalizedName(`${base}-${i}`, templateId)
    if (!taken.has(candidate)) return candidate
  }
  return base
}

/** File → base64（分块 btoa，避免大文件参数过长）。 */
export async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}
