// 网站视图的数据访问层：所有请求都经共享 web/src/api/client.ts（CSRF / 超时 / 错误归一化），
// 本文件不做第二套 fetch 封装。跨插件读取只用于只读探测与建站目录，失败一律降级。
import { apiGet, apiPost, invoke, toApiError } from '../../api/client'
import type {
  FileWriteResult,
  InstallRequest,
  InstallResponse,
  InstalledPlugin,
  PluginListResult,
  SslListResult,
  StoreListResult,
  StorePlugin,
} from './types'

/** 内核端点（与 internal/core/httpapi/handlers.go 的注册路径逐字一致）。 */
export const ENDPOINTS = {
  plugins: '/api/v1/plugins',
  storePlugins: '/api/v1/store/plugins',
  storeInstall: '/api/v1/store/install',
} as const

/** 安装 / 升级的超时：下载 + 解包 + 重载比普通写请求慢得多。 */
export const INSTALL_TIMEOUT_MS = 120_000

/** 站点插件 id（info.json.id）。 */
export const SITE_PLUGIN_ID = 'site'
/** 文件插件 id（建站目录用它写默认首页）。 */
export const FILE_PLUGIN_ID = 'file'

// ===== 插件方法 =====

/**
 * 调 site 插件方法：`site('list')` → `POST /api/v1/invoke/site/site.list`。
 * 方法名是插件内的动词（可含点号，如 `config.get` / `rewrite.set`）。
 */
export function site<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  return invoke<T>(SITE_PLUGIN_ID, method, params)
}

/** 调 ssl 插件的证书列表（SSL 绑定下拉用；域与插件不一致时不能走 site 前缀）。 */
export function sslList(): Promise<SslListResult> {
  return invoke<SslListResult>('ssl', 'list', {})
}

/** 调 file 插件写站点目录默认首页（建站向导的「同时创建目录」）。 */
export function fileWrite(path: string, content: string): Promise<FileWriteResult> {
  return invoke<FileWriteResult>(FILE_PLUGIN_ID, 'write', {
    path,
    content,
    create_if_missing: true,
  })
}

// ===== 内核：插件与商店 =====

/** GET /api/v1/plugins → 已登记插件视图。 */
export async function fetchPlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<PluginListResult>(ENDPOINTS.plugins)
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 在已装插件里按 id 查找；找不到返回 null。 */
export async function findInstalledPlugin(id: string): Promise<InstalledPlugin | null> {
  const plugins = await fetchPlugins()
  return plugins.find((plugin) => plugin.id === id) ?? null
}

/** GET /api/v1/store/plugins → 已验签索引条目。 */
export async function fetchStorePlugins(): Promise<StorePlugin[]> {
  const data = await apiGet<StoreListResult>(ENDPOINTS.storePlugins)
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 在商店索引里按 id 查找；索引没收录返回 null。 */
export async function findStoreEntry(id: string): Promise<StorePlugin | null> {
  const plugins = await fetchStorePlugins()
  return plugins.find((plugin) => plugin.id === id) ?? null
}

/** POST /api/v1/store/install：按已验签索引下载安装。 */
export function installStorePlugin(entry: StorePlugin): Promise<InstallResponse> {
  const body: InstallRequest = { id: entry.id, version: entry.version, download: true }
  return apiPost<InstallResponse>(ENDPOINTS.storeInstall, body, { timeoutMs: INSTALL_TIMEOUT_MS })
}

/** POST /api/v1/plugins/{id}/enable → 当前插件视图。 */
export function enablePlugin(id: string): Promise<InstalledPlugin> {
  return apiPost<InstalledPlugin>(`${ENDPOINTS.plugins}/${encodeURIComponent(id)}/enable`, {})
}

// ===== 错误文案 =====

/** 用户可见的错误正文：只留白话 message 与 detail，不露错误码（错误码单独进折叠区）。 */
export function errText(err: unknown): string {
  const error = toApiError(err)
  let text = error.message || '未知错误'
  // 旧封装曾把 code 拼进 message；这里兜底剥掉，避免历史文案带出 E_ 前缀。
  text = text.replace(/^E_[A-Z_]+[：:]\s*/, '')
  if (error.detail !== undefined && error.detail !== null && error.detail !== '') {
    const detail =
      typeof error.detail === 'string' ? error.detail : JSON.stringify(error.detail)
    if (detail && !text.includes(detail)) text += `（${detail}）`
  }
  return text
}

/** 是否是「插件不存在 / 未安装」这类错误。 */
export function isPluginMissing(err: unknown): boolean {
  const error = toApiError(err)
  if (error.code !== 'E_NOTFOUND') return false
  return /plugin|插件|site|未安装|未启用/.test(`${error.message} ${String(error.detail ?? '')}`)
}

/**
 * 「怎么办」：把错误翻译成下一步动作。顺序：具体已知场景 → 后端给的 hint → 空串。
 * 与旧 web/sites.js 的 hintFor 同口径，改为读 ApiError 的 code / message / hint。
 */
export function siteHint(err: unknown): string {
  const error = toApiError(err)
  const code = error.code
  const msg = `${error.message || ''} ${typeof error.detail === 'string' ? error.detail : ''}`
  if (isPluginMissing(error)) {
    return '站点插件还没安装或已被停用：点上方「安装站点插件」一键装好（也可到软件商店安装），装好后重试即可。'
  }
  if (/nginx|NGINX/.test(msg) && /没有|未检测|找不到|not found|missing/.test(msg)) {
    return '本机没有可用的 nginx：站点配置能保存但浏览器打不开。请先安装 nginx 并启动，或到「连接配置」改用已有的 nginx 容器。'
  }
  if (code === 'E_CONFLICT') {
    return '目标路径上已有不是本插件生成的文件（插件不会自动删除或覆盖）：请把该文件改名或迁移后重试。'
  }
  if (/nginx 配置校验失败/.test(msg)) {
    return '配置未通过 nginx -t，插件已回滚；请检查路径、端口或模板是否冲突。'
  }
  if (/重载失败/.test(msg)) {
    return '文件已写入但 nginx 未确认；页面的 applied / reloaded 会如实显示。'
  }
  if (/证书|私钥|cert_path|key_path/.test(msg)) {
    return '证书与私钥必须是存在的绝对路径，且与证书域名匹配。'
  }
  if (/upstream/.test(msg)) {
    return '反代只接受 http://host:port，不支持 https 或带路径的地址。'
  }
  if (/template/.test(msg)) {
    return '伪静态只支持 none / wordpress / laravel / thinkphp / discuz / nextjs。'
  }
  if (/PHP-FPM|php_version|socket|PHP 伪静态|依赖 PHP/.test(msg)) {
    return '这是 PHP 模板必须要 PHP-FPM 才能访问：请在 PHP-FPM 面板选一个已检测到的版本保存；若提示要先切回 none，请先把伪静态改成 none 再关闭 PHP。'
  }
  if (/from_path|to_url|code/.test(msg)) {
    return '重定向只允许 / 开头的来源路径与 http(s):// 或站内 / 目标，code 为 301/302。'
  }
  if (/docker|container/.test(msg)) {
    return '容器模式需要填运行中的容器名，并确认 conf.d 已挂载到宿主目录；不确定就先用默认的自动检测模式。'
  }
  if (/nginx_mode|host_conf_dir|docker_conf_dir/.test(msg)) {
    return '连接配置决定插件去哪里读写 nginx 片段；改错会让站点操作失败，保存前请对照宿主的 nginx 配置。'
  }
  if (/认证|E_UNAUTHORIZED/.test(msg)) {
    return '当前会话没有该操作权限：请用管理员账号登录后重试。'
  }
  return error.hint || ''
}
