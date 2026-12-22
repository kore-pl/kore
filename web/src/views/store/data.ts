// 商店视图的数据访问与纯函数工具。
// 契约唯一真源：internal/core/httpapi/handlers_store.go、handlers_plugins.go、
// handlers_plugins_uninstall.go、sse.go 与 internal/core/market/types.go。
// 视图只通过本文件发请求；不直接 fetch（web/src/api/client.ts 已统一 CSRF / 错误归一化）。
import { apiDelete, apiGet, apiPost } from '../../api/client'
import { t } from '../../i18n'
import type {
  InstallRequest,
  InstallResponse,
  InstalledListResponse,
  InstalledPlugin,
  PresetListResponse,
  RefreshResult,
  StoreListResponse,
  StorePlugin,
  StorePreset,
  UninstallOutcome,
} from './types'

/** 商店相关端点（与 internal/core/httpapi/handlers.go 的注册路径逐字一致）。 */
export const ENDPOINTS = {
  storePlugins: '/api/v1/store/plugins',
  storePresets: '/api/v1/store/presets',
  storeInstall: '/api/v1/store/install',
  storeRefresh: '/api/v1/store/refresh',
  plugins: '/api/v1/plugins',
  events: '/api/v1/events',
} as const

/** 每页卡片数（24 个插件正好两页）。 */
export const PAGE_SIZE = 12

/** 单个插件的基础路径（DELETE / POST enable / disable 共用）。 */
export function pluginPath(id: string): string {
  return `${ENDPOINTS.plugins}/${encodeURIComponent(id)}`
}

// ===== 只读 =====

/** GET /api/v1/store/plugins → 已验签索引的全部条目。 */
export async function fetchStorePlugins(): Promise<StorePlugin[]> {
  const data = await apiGet<StoreListResponse>(ENDPOINTS.storePlugins)
  return data.plugins ?? []
}

/** GET /api/v1/store/presets → 预设元数据。 */
export async function fetchStorePresets(): Promise<StorePreset[]> {
  const data = await apiGet<PresetListResponse>(ENDPOINTS.storePresets)
  return data.presets ?? []
}

/** GET /api/v1/plugins → 已登记插件视图（含索引版本对齐字段）。 */
export async function fetchInstalledPlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<InstalledListResponse>(ENDPOINTS.plugins)
  return data.plugins ?? []
}

// ===== 写操作 =====

/** POST /api/v1/store/refresh：重读索引并验签。 */
export function refreshStore(): Promise<RefreshResult> {
  return apiPost<RefreshResult>(ENDPOINTS.storeRefresh, {})
}

export interface InstallArgs {
  id: string
  version: string
  /** 本地包路径；给了就不发 download。 */
  packagePath?: string
  /** 允许覆盖已装同版本（重装 / 升级）。 */
  force?: boolean
}

/** POST /api/v1/store/install：本地包或索引下载二选一（后端校验歧义）。 */
export function installPlugin(args: InstallArgs): Promise<InstallResponse> {
  const body: InstallRequest = { id: args.id, version: args.version }
  if (args.packagePath) body.package_path = args.packagePath
  else body.download = true
  if (args.force) body.force = true
  return apiPost<InstallResponse>(ENDPOINTS.storeInstall, body)
}

/** POST /api/v1/plugins/{id}/enable → 当前插件视图。 */
export function enablePlugin(id: string): Promise<InstalledPlugin> {
  return apiPost<InstalledPlugin>(`${pluginPath(id)}/enable`, {})
}

/** POST /api/v1/plugins/{id}/disable → 当前插件视图。 */
export function disablePlugin(id: string): Promise<InstalledPlugin> {
  return apiPost<InstalledPlugin>(`${pluginPath(id)}/disable`, {})
}

/** DELETE /api/v1/plugins/{id}：停进程 + 删程序文件，未装 id 回 200 already_absent。 */
export function uninstallPlugin(id: string): Promise<UninstallOutcome> {
  return apiDelete<UninstallOutcome>(pluginPath(id))
}

// ===== 文案 / 元数据 =====

/** 取 i18n 文案；缺项用视图内中文兜底（约定：绝不显示 key 名）。 */
export function T(key: string, fallback: string, params?: Record<string, string | number>): string {
  return t(key, params, fallback) || fallback
}

/** 场景标签 → 中文分类名（与旧商店的 CN 表一致）。 */
export const SCENARIO_LABELS: Record<string, string> = {
  web: '站点',
  app: '运行时',
  data: '数据库',
  ops: '运维',
  sec: '安全',
}

/** 场景标签 → 卡片一句话用途（索引没有 description 字段，不编造功能）。 */
export function describePlugin(p: StorePlugin): string {
  const tags = (p.scenario_tags ?? []).map((tag) => SCENARIO_LABELS[tag] ?? tag).join(' / ')
  return `${tags || '通用'}场景`
}

/** 分类筛选：多标签插件会出现在多个分类。 */
export interface FilterOption {
  id: string
  label: string
  /** 仅分类使用：命中任一标签即属于该分类。 */
  tags?: string[]
}

export const CATEGORIES: FilterOption[] = [
  { id: 'all', label: '全部分类', tags: [] },
  { id: 'site', label: '站点与运行时', tags: ['web', 'app'] },
  { id: 'data', label: '数据库', tags: ['data'] },
  { id: 'ops', label: '运维', tags: ['ops'] },
  { id: 'sec', label: '安全', tags: ['sec'] },
]

/** 安装状态轴（与分类正交）：全部 / 已安装 / 可更新。 */
export const SCOPES: FilterOption[] = [
  { id: 'all', label: '全部' },
  { id: 'installed', label: '已安装' },
  { id: 'upgradable', label: '可更新' },
]

export function inCategory(p: StorePlugin, categoryId: string): boolean {
  if (categoryId === 'all') return true
  const option = CATEGORIES.find((item) => item.id === categoryId)
  if (!option?.tags?.length) return true
  return (p.scenario_tags ?? []).some((tag) => option.tags?.includes(tag))
}

const DEPTH_LABELS: Record<string, string> = { production: '生产级', basic: '基础级' }

/** 深度等级白话化：英文值只作 class，文案给中文；未知值原样 + 解释。 */
export function depthInfo(value: string): { cls: string; text: string } {
  if (DEPTH_LABELS[value]) return { cls: value, text: DEPTH_LABELS[value] }
  return { cls: 'basic', text: `${value ? String(value) : '未标注'}（未知深度）` }
}

const LIFECYCLE_LABELS: Record<string, string> = {
  resident: '常驻',
  lazy: '按需启动',
  oneshot: '单次运行',
}

export function lifecycleLabel(value: string): string {
  return LIFECYCLE_LABELS[value] ?? (value ? String(value) : '')
}

/** 批量 / 预设结果的语义色类名（成功 / 失败 / 需重启）。 */
export const RESULT_CLASS = {
  ok: 'store-batch-result-ok',
  fail: 'store-batch-result-fail',
  restart: 'store-batch-result-restart',
} as const

/** 安装完成后的下一步入口（USABILITY 原则④：成功后给下一个动作）。 */
export const NEXT_VIEW: Record<string, { href: string; label: string }> = {
  site: { href: '#/sites', label: '去创建第一个站点' },
  file: { href: '#/files', label: '去管理文件' },
  'db-mysql': { href: '#/db', label: '去连接数据库' },
  redis: { href: '#/db/redis', label: '去连接 Redis' },
  backup: { href: '#/files/backup', label: '去配置备份' },
}

// ===== 版本与卡片状态 =====

/** 语义化版本比较（只认 MAJOR.MINOR.PATCH 三段数字）：返回 -1 / 0 / 1。 */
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

export type CardState = 'missing' | 'latest' | 'upgradable' | 'unindexed'

/**
 * 卡片四态：missing 未安装 / latest 已装最新 / upgradable 可升级 /
 * unindexed 已安装但索引未收录（或索引版本更旧）。
 */
export function cardState(
  installed: InstalledPlugin | undefined,
  indexVersion: string | undefined,
  installedOnly = false,
): CardState {
  if (!installed) return 'missing'
  if (installedOnly || !indexVersion) return 'unindexed'
  const cmp = cmpVer(indexVersion, installed.version)
  if (cmp > 0) return 'upgradable'
  if (cmp === 0) return 'latest'
  return 'unindexed'
}

function majorOf(version: string): number {
  const n = Number.parseInt(String(version || '').split('.')[0] ?? '', 10)
  return Number.isFinite(n) ? n : 0
}

/** 跨大版本升级（0.x → 1.x）：功能与配置项可能不兼容，必须单独提示。 */
export function isMajorJump(from: string, to: string): boolean {
  return majorOf(to) > majorOf(from)
}

/** 升级风险提示；单个确认与批量确认共用同一口径。 */
export function upgradeRiskLines(installed: InstalledPlugin, target: string): string[] {
  const lines = ['升级会重启该插件，重启期间可能短暂不可用（通常几秒到几十秒）；配置与启用状态会保留。']
  if (isMajorJump(installed.version, target)) {
    lines.push(
      `这是一次跨大版本升级（v${installed.version} → v${target}）：功能与配置项可能有变化，建议确认后再升级。`,
    )
  }
  if (installed.enabled || installed.desired === 'enabled') {
    lines.push('该插件当前处于启用状态，升级时会先停一次再重新拉起。')
  }
  return lines
}
