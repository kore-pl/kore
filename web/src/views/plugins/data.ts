// 已装插件管理的数据访问与纯函数工具。
// 契约唯一真源：internal/core/httpapi/handlers_plugins.go、handlers_plugins_uninstall.go、
// handlers_store.go、types.go（PluginStatus / PluginWeb）、internal/core/market/types.go、
// docs/PLUGIN-CONFIG.md。视图只经本文件发请求，不直接 fetch。
import { apiDelete, apiGet, apiPost, invoke, toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { t } from '../../i18n'
import type { StatusTone } from '../../components'
import type {
  ConfigGetResponse,
  ConfigSetResponse,
  ConfigValue,
  ErrorLike,
  InstallRequest,
  InstallResponse,
  PluginCounts,
  PluginStatus,
  PluginListResponse,
  RefreshResult,
  UninstallOutcome,
  UpgradeFailure,
} from './types'

/** 已装插件相关端点（与 internal/core/httpapi/handlers.go 的注册路径逐字一致）。 */
export const ENDPOINTS = {
  plugins: '/api/v1/plugins',
  storeInstall: '/api/v1/store/install',
  storeRefresh: '/api/v1/store/refresh',
} as const

/** 安装 / 升级请求的超时：下载 + 解包 + 重载比普通写请求慢得多。 */
export const INSTALL_TIMEOUT_MS = 120_000
/** 索引刷新（重读 + 验签）的超时。 */
export const REFRESH_TIMEOUT_MS = 20_000

/** 单个插件的基础路径（DELETE / enable / disable 共用）。 */
export function pluginPath(id: string): string {
  return `${ENDPOINTS.plugins}/${encodeURIComponent(id)}`
}

// ===== 请求 =====

/** GET /api/v1/plugins → 已登记插件视图（含索引版本对齐字段）。 */
export async function fetchPlugins(signal?: AbortSignal): Promise<PluginStatus[]> {
  const data = await apiGet<PluginListResponse>(ENDPOINTS.plugins, { signal })
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** POST /api/v1/plugins/{id}/enable → 当前插件视图。 */
export function enablePlugin(id: string, signal?: AbortSignal): Promise<PluginStatus> {
  return apiPost<PluginStatus>(`${pluginPath(id)}/enable`, {}, { signal })
}

/** POST /api/v1/plugins/{id}/disable → 当前插件视图。 */
export function disablePlugin(id: string, signal?: AbortSignal): Promise<PluginStatus> {
  return apiPost<PluginStatus>(`${pluginPath(id)}/disable`, {}, { signal })
}

/** DELETE /api/v1/plugins/{id}：停进程 + 删程序文件；未装 id 回 200 already_absent。 */
export function uninstallPlugin(id: string, signal?: AbortSignal): Promise<UninstallOutcome> {
  return apiDelete<UninstallOutcome>(pluginPath(id), { signal })
}

/** POST /api/v1/store/install：升级 / 重装统一走这里（download=true + force=true）。 */
export function installPlugin(body: InstallRequest, signal?: AbortSignal): Promise<InstallResponse> {
  return apiPost<InstallResponse>(ENDPOINTS.storeInstall, body, {
    timeoutMs: INSTALL_TIMEOUT_MS,
    signal,
  })
}

/** POST /api/v1/store/refresh：重读索引并验签，失败保留旧索引。 */
export function refreshStoreIndex(signal?: AbortSignal): Promise<RefreshResult> {
  return apiPost<RefreshResult>(ENDPOINTS.storeRefresh, {}, {
    timeoutMs: REFRESH_TIMEOUT_MS,
    signal,
  })
}

/** POST /api/v1/invoke/{id}/{id}.ping → 服务端原样结果。 */
export function pingPlugin(id: string): Promise<unknown> {
  return invoke<unknown>(id, 'ping', {})
}

/** POST /api/v1/invoke/{id}/{id}.config.get。 */
export function getPluginConfig(id: string): Promise<ConfigGetResponse> {
  return invoke<ConfigGetResponse>(id, 'config.get', {})
}

/** POST /api/v1/invoke/{id}/{id}.config.set。 */
export function setPluginConfig(
  id: string,
  values: Record<string, ConfigValue>,
): Promise<ConfigSetResponse> {
  return invoke<ConfigSetResponse>(id, 'config.set', { values })
}

// ===== 文案 / 元数据 =====

/** 取 i18n 文案；缺项用视图内中文兜底（约定：绝不显示 key 名）。 */
export function T(key: string, fallback: string, params?: Record<string, string | number>): string {
  return t(key, params, fallback) || fallback
}

/** 深度等级白话化（英文值只作 class，不直出给用户）。 */
const DEPTH_LABELS: Record<string, string> = { production: '生产级', basic: '基础级' }

export function depthLabel(value: string | undefined): string {
  const v = String(value ?? '')
  return DEPTH_LABELS[v] ?? (v ? `${v}（未知深度）` : '未标注')
}

/** 运行方式白话化。 */
const LIFECYCLE_LABELS: Record<string, string> = {
  resident: '常驻',
  lazy: '按需启动',
  oneshot: '一次性',
}

export function lifecycleLabel(value: string | undefined): string {
  const v = String(value ?? '')
  return LIFECYCLE_LABELS[v] ?? (v ? `${v}（未知运行方式）` : '未标注')
}

/** 汇总 / 行内共用的状态标签。 */
export interface PluginStateInfo {
  tone: StatusTone
  label: string
  detail: string
}

/** lazy 语义：按需拉起、空闲退出是正常状态，不是故障。 */
export const LAZY_IDLE_TIP =
  '按需启动：收到请求才拉起，空闲时退出以省资源；这是正常状态，不是故障。'

/** 四态状态：运行中（绿）/ 空闲（蓝）/ 已停用（灰）/ 过渡（黄）/ 异常（红）。 */
export function pluginStateInfo(plugin: PluginStatus): PluginStateInfo {
  // 缺 state 时按「未运行」处理：宁可显示空闲 / 已停用，也不无证据地宣称运行中。
  const st = String(plugin.state || 'stopped')
  const desired = String(plugin.desired || (plugin.enabled === true ? 'enabled' : 'disabled'))
  const lazy = String(plugin.lifecycle || '') === 'lazy'
  if (st === 'ready' || st === 'running') {
    return { tone: 'ok', label: '运行中', detail: '进程已就绪，可处理请求。' }
  }
  if (st === 'stopped' && desired === 'disabled') {
    return { tone: 'na', label: '已停用', detail: '用户已停用：不会处理请求，点「启用」后生效。' }
  }
  if (st === 'stopped' && desired === 'enabled' && lazy) {
    return { tone: 'info', label: '空闲', detail: LAZY_IDLE_TIP }
  }
  if (st === 'starting' || st === 'draining') {
    return {
      tone: 'warn',
      label: st === 'starting' ? '启动中' : '停止中',
      detail: `插件正在${st === 'starting' ? '启动' : '停止'}，稍后刷新即可。`,
    }
  }
  if (st === 'failed') {
    return { tone: 'fail', label: '异常', detail: '插件进程异常退出，请查看插件日志或重启内核。' }
  }
  return {
    tone: 'fail',
    label: '异常',
    detail: `非预期状态（${st}），期望 ${desired}；请查看日志。`,
  }
}

/** 崩溃次数：只统计 ready 后异常退出（ADR-0071 §7.3），0 不渲染。 */
export function crashCount(plugin: PluginStatus): number {
  const n = plugin.crashes
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0
}

/** 四态计数：与 pluginStateInfo 同一本账。 */
export function pluginCounts(plugins: PluginStatus[]): PluginCounts {
  const counts: PluginCounts = {
    total: plugins.length,
    enabled: 0,
    running: 0,
    idle: 0,
    disabled: 0,
    failed: 0,
  }
  for (const plugin of plugins) {
    const st = String(plugin.state || '')
    const desired = String(plugin.desired || (plugin.enabled === true ? 'enabled' : 'disabled'))
    const lazy = String(plugin.lifecycle || '') === 'lazy'
    if (desired === 'enabled') counts.enabled += 1
    else counts.disabled += 1
    if (st === 'ready' || st === 'running') counts.running += 1
    else if (st === 'failed') counts.failed += 1
    else if (st === 'stopped' && desired === 'enabled' && lazy) counts.idle += 1
  }
  return counts
}

// ===== 版本与升级 =====

/** 语义化版本比较（MAJOR.MINOR.PATCH）：-1 / 0 / 1。 */
export function cmpVer(left: string, right: string): number {
  const a = String(left || '').split('.')
  const b = String(right || '').split('.')
  for (let i = 0; i < 3; i++) {
    const x = Number.parseInt(a[i] ?? '', 10)
    const y = Number.parseInt(b[i] ?? '', 10)
    const nx = Number.isFinite(x) ? x : 0
    const ny = Number.isFinite(y) ? y : 0
    if (nx !== ny) return nx < ny ? -1 : 1
  }
  return 0
}

function majorOf(version: string): number {
  const n = Number.parseInt(String(version || '').split('.')[0] ?? '', 10)
  return Number.isFinite(n) ? n : 0
}

/** 跨大版本升级（0.x → 1.x）：功能与配置项可能不兼容，必须单独提示。 */
export function isMajorJump(from: string, to: string): boolean {
  return majorOf(to) > majorOf(from)
}

/** 安装状态：latest 最新 / upgradable 可升级 / unindexed 索引未收录或更旧。 */
export type UpgradeState = 'latest' | 'upgradable' | 'unindexed'

/** 内核只给原始 latest_version，方向由前端按语义化版本判定。 */
export function upgradeState(plugin: PluginStatus): UpgradeState {
  const latest = plugin.latest_version ? String(plugin.latest_version) : ''
  if (!latest) return 'unindexed'
  const cmp = cmpVer(latest, plugin.version)
  if (cmp > 0) return 'upgradable'
  if (cmp === 0) return 'latest'
  return 'unindexed'
}

/** 从后端原文里取「索引版本为 X」的 X；取不到返回空串，不臆造版本。 */
export function indexVersionFrom(raw: string): string {
  const match = /索引版本为\s*([0-9A-Za-z.+-]+)/.exec(String(raw || ''))
  return match ? match[1] : ''
}

/** 版本漂移判据：E_CONFLICT 或「索引版本为 X，请求 Y」。 */
export function isStaleVersionFailure(failure: UpgradeFailure): boolean {
  if (failure.code === 'E_CONFLICT') return true
  return /索引版本为[^，,]*[，,]\s*请求/.test(String(failure.raw || failure.message || ''))
}

/** 升级失败文案：保留后端 message，并按错误码补一条可执行提示。 */
export function upgradeErrorText(err: ApiError): string {
  let message = err.message
  if (err.code === 'E_CONFLICT') message += '（可先点「重装」再试）'
  else if (err.code === 'E_UPSTREAM') message += '（检查网络或商店镜像后重试）'
  else if (err.code === 'E_UNAUTHORIZED') message += '（索引刚更新时需重启 kored）'
  return message
}

/** 重试仍失败：把「做了什么、现在最新是什么、下一步怎么办」一次说清。 */
export function staleFailText(failure: UpgradeFailure, freshLatest: string, sameTarget = false): string {
  const head = failure.message || '升级失败'
  let tail = '已刷新索引'
  if (freshLatest) {
    tail += sameTarget
      ? `，索引最新仍为 v${freshLatest}（与请求版本一致）`
      : `，最新 v${freshLatest}`
  } else {
    tail += '，但没能取到最新版本'
  }
  tail += '；请确认商店索引已更新、升级包已发布且未缺失（资产缺失时无法安装），然后重试。'
  return `${head}；${tail}`
}

/** 失败行：原因 + 刷新后最新版本（没有刷新过时给当前索引最新）。 */
export function upgradeFailLine(id: string, failure: UpgradeFailure, plugins: PluginStatus[]): string {
  let line = `${id}：${failure.message || '升级失败'}`
  const plugin = plugins.find((item) => item.id === id)
  const latest = plugin?.latest_version ? String(plugin.latest_version) : ''
  if (latest) line += `（当前索引最新 v${latest}）`
  return line
}

// ===== 错误与结果 =====

/** ApiError → 视图可读的错误投影（码 / 原文 / 状态 / 详情全部保留，不吞）。 */
export function toErrorLike(err: unknown): ErrorLike {
  const apiError = toApiError(err)
  return {
    code: apiError.code,
    message: apiError.message,
    status: apiError.status,
    detail: apiError.detail,
    hint: apiError.hint,
  }
}

/** 错误来源场景：决定补充哪一句「怎么办」。 */
export type ErrorContext = 'load' | 'lifecycle' | 'uninstall' | 'upgrade' | 'ping' | 'config'

/**
 * 把任意异常归一成一句人话（保留后端原文，只补可执行提示，不改写成「未知错误」）。
 * 不吞错误码：调用方需要码时直接用 ApiError。
 */
export function humanError(err: unknown, context: ErrorContext = 'load'): string {
  const apiError = toApiError(err)
  const message = apiError.message || '操作未完成'
  if (context === 'uninstall' || apiError.code === 'E_UNSUPPORTED') {
    if (apiError.status === 409 || apiError.code === 'E_CONFLICT') {
      return '插件停不下来，未做任何删除；请查看插件日志或稍后重试'
    }
    if (apiError.status === 503) return '审计写入失败，操作已整体回滚，插件仍完好'
    if (apiError.status === 404 || apiError.status === 405 || apiError.status === 501) {
      return '当前内核版本不支持卸载插件'
    }
  }
  if (apiError.code === 'E_CONFLICT') return `${message}（插件正在启停或安装中，请稍后重试）`
  if (apiError.code === 'E_UPSTREAM') return `${message}（检查网络或商店镜像后重试）`
  if (context === 'ping') return `ping 失败：${message}`
  return message
}

/** 是否「卸载能力不可用」的状态码（老内核 / 未装配后端）。 */
export function isUnsupportedUninstall(err: unknown): boolean {
  const apiError = toApiError(err)
  return apiError.status === 404 || apiError.status === 405 || apiError.status === 501
}

/** ping 结果的单行展示：字符串原样，对象 JSON，空结果显式说明。 */
export function formatResult(value: unknown): string {
  if (value === undefined || value === null) return '（空结果）'
  if (typeof value === 'string') return value
  try {
    const text = JSON.stringify(value)
    return text === undefined ? String(value) : text
  } catch {
    return String(value)
  }
}

/** 配置值的可读写法：布尔说开启 / 关闭，列表用顿号，空值明确写「（空）」。 */
export function formatValue(value: ConfigValue | undefined): string {
  if (value === null || value === undefined) return '（空）'
  if (Array.isArray(value)) return value.length ? value.join('、') : '（空）'
  if (value === true) return '开启'
  if (value === false) return '关闭'
  return String(value)
}

/** 已装插件 id 集合：用于把索引条目对齐到已装视图。 */
export function pluginById(plugins: PluginStatus[], id: string): PluginStatus | undefined {
  return plugins.find((plugin) => plugin.id === id)
}
