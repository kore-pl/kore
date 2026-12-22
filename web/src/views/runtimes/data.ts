// 运行环境视图的静态配置与 API 适配：
// - 三个 runtime 的展示元数据（tab 名、入口脚本、项目列、安装提示命令）
// - 扩展管理的文案（Node / PHP / Python 共用一套面板，仅文案不同）
// - invoke 封装与包名校验（与后端 venv.go / ext.go 的白名单同口径）
import { apiGet, apiPost, invoke } from '../../api/client'
import { tt } from './copy'
import type { InstalledPlugin, PluginListResult, RuntimeDomain, RuntimeId } from './types'

/** 项目扫描表格的一列（判别键是语义 id，不是中文列名）。 */
export type ProjectColumn = 'name' | 'path' | 'deps' | 'lock' | 'framework' | 'venv'

/** 一个运行时的展示配置。 */
export interface RuntimeTab {
  id: RuntimeId
  domain: RuntimeDomain
  label: string
  /** 文案里的运行时名词（「未检测到 Node」）。 */
  noun: string
  /** 守护表单的默认入口脚本。 */
  edge: string
  /** projects[] 里依赖数字段名（node/php 与 python 不同）。 */
  depsKey: 'dependencies_count' | 'dependency_count'
  columns: ProjectColumn[]
  commands: { cmd: string; noteKey: string; noteFallback: string }[]
}

export const RUNTIMES: RuntimeTab[] = [
  {
    id: 'node',
    domain: 'runtime-node',
    label: 'Node.js',
    noun: 'Node',
    edge: 'app.js',
    depsKey: 'dependencies_count',
    columns: ['name', 'path', 'deps', 'lock'],
    commands: [
      { cmd: 'apt install nodejs', noteKey: 'cmd.debian', noteFallback: 'Debian / Ubuntu' },
      { cmd: 'nvm install --lts', noteKey: 'cmd.nvmInstalled', noteFallback: '已安装 nvm 时' },
      { cmd: 'https://nodejs.org', noteKey: 'cmd.official', noteFallback: '官方安装包' },
    ],
  },
  {
    id: 'php',
    domain: 'runtime-php',
    label: 'PHP',
    noun: 'PHP',
    edge: 'index.php',
    depsKey: 'dependencies_count',
    columns: ['name', 'path', 'deps', 'framework', 'lock'],
    commands: [
      { cmd: 'apt install php-cli', noteKey: 'cmd.debian', noteFallback: 'Debian / Ubuntu' },
      { cmd: 'phpenv install 8.4.0', noteKey: 'cmd.phpenvInstalled', noteFallback: '已安装 phpenv 时' },
      { cmd: 'https://www.php.net/downloads', noteKey: 'cmd.official', noteFallback: '官方安装包' },
    ],
  },
  {
    id: 'python',
    domain: 'runtime-python',
    label: 'Python',
    noun: 'Python',
    edge: 'app.py',
    depsKey: 'dependency_count',
    columns: ['name', 'path', 'deps', 'lock', 'venv'],
    commands: [
      { cmd: 'apt install python3', noteKey: 'cmd.debian', noteFallback: 'Debian / Ubuntu' },
      { cmd: 'pyenv install 3.13.0', noteKey: 'cmd.pyenvInstalled', noteFallback: '已安装 pyenv 时' },
      { cmd: 'https://www.python.org/downloads', noteKey: 'cmd.official', noteFallback: '官方安装包' },
    ],
  },
]

const BY_ID: Record<RuntimeId, RuntimeTab> = { node: RUNTIMES[0], php: RUNTIMES[1], python: RUNTIMES[2] }

/** 按 id 取运行时配置（id 来自类型联合，必然存在）。 */
export function runtimeTab(id: RuntimeId): RuntimeTab {
  return BY_ID[id]
}

/** venv / pip / ext 后端硬超时 120s，前端给 125s 避免误掐断。 */
export const LONG_TIMEOUT_MS = 125_000
/** guard 动作 / 日志读取的超时。 */
export const GUARD_TIMEOUT_MS = 30_000
export const GUARD_LOG_TIMEOUT_MS = 25_000

/**
 * 调运行时插件方法。
 * 不传 timeoutMs 时走共享 invoke（默认 15s，适合 versions / info / projects / doctor 这类只读探测）；
 * 传了 timeoutMs / signal 时用 apiPost 走同一条 invoke 路径：放宽超时（venv / pip / ext / guard
 * 的合法耗时远超 15s），并让视图卸载时能中断在途请求。
 */
export function invokeRuntime<T>(
  tab: RuntimeTab,
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs?: number,
  signal?: AbortSignal,
): Promise<T> {
  if (timeoutMs === undefined && signal === undefined) return invoke<T>(tab.domain, method, params)
  const id = encodeURIComponent(tab.domain)
  return apiPost<T>(`/api/v1/invoke/${id}/${id}.${encodeURIComponent(method)}`, params, { timeoutMs, signal })
}

/** 读取已登记插件（用于判断运行时插件是否已安装 / 已启用）。 */
export async function fetchRuntimePlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<PluginListResult>('/api/v1/plugins')
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 包名白名单：与后端 ext.go / venv.go 一致（字母数字开头，可带 ==版本）。 */
export const PACKAGE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}(==[A-Za-z0-9][A-Za-z0-9._-]{0,63})?$/

/** 空格 / 中英文逗号分隔的包名串 → 去重前的列表。 */
export function parsePackages(raw: string): string[] {
  return (raw || '')
    .split(/[\s,，]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

/** 返回第一个不合法的包名；全部合法返回 null。 */
export function firstBadPackage(packages: string[]): string | null {
  for (const name of packages) if (!PACKAGE_RE.test(name)) return name
  return null
}

/** 扩展管理面板的运行时文案（Node / PHP / Python 共用一份实现）。 */
export interface ExtCopy {
  pkgExample: string
  emptyPkg: string
  badPkg: string
  meta: string
  suffix: string
  fieldHint: string
  fieldLabel: string
  installNote: string
}

/** 按运行时取扩展面板文案。 */
export function extCopy(id: RuntimeId): ExtCopy {
  if (id === 'php') {
    return {
      pkgExample: 'redis memcached-3.1.5',
      emptyPkg: tt('ext.php.emptyPkg', '请先填写要安装的扩展包名，例如 redis 或 redis-6.0.0'),
      badPkg: tt(
        'ext.php.badPkg',
        '包名「{p}」不合法：只允许字母数字和 . _ -，可带 -版本；不要写空格、分号、斜杠或 apt 选项',
      ),
      meta: tt('ext.php.meta', '装到插件隔离目录，不碰宿主 php / apt 全局扩展；仅允许字母数字 . _ - 与 -版本'),
      suffix: tt('ext.php.suffix', '；只写插件状态目录，不影响宿主 php / apt 全局扩展。'),
      fieldHint: tt('ext.php.fieldHint', '空格或逗号分隔多个扩展；不会安装到系统 php 目录'),
      fieldLabel: tt('ext.php.fieldLabel', '要装的扩展'),
      installNote: tt('ext.php.installNote', '扩展仅写插件状态目录的隔离前缀；失败时检查网络或 PECL 源。'),
    }
  }
  if (id === 'python') {
    return {
      pkgExample: 'requests==2.31.0 flask',
      emptyPkg: tt('ext.py.emptyPkg', '请先填写要安装的扩展包名，例如 requests 或 requests==2.31.0'),
      badPkg: tt(
        'ext.py.badPkg',
        '包名「{p}」不合法：只允许字母数字和 . _ -，可带 ==版本；不要写空格、分号、斜杠或 --user 选项',
      ),
      meta: tt('ext.py.meta', '装到插件隔离目录，不碰宿主 site-packages；仅允许字母数字 . _ - 与 ==版本'),
      suffix: tt('ext.py.suffix', '；只写插件状态目录，不影响宿主 site-packages。'),
      fieldHint: tt('ext.py.fieldHint', '空格或逗号分隔多个包；不会安装到宿主 site-packages'),
      fieldLabel: tt('ext.py.fieldLabel', '要装的扩展'),
      installNote: tt('ext.py.installNote', '扩展仅写插件状态目录的隔离前缀；失败时检查网络或镜像源。'),
    }
  }
  return {
    pkgExample: 'chalk commander==12.0.0',
    emptyPkg: tt('ext.node.emptyPkg', '请先填写要安装的扩展包名，例如 chalk 或 chalk==5.0.0'),
    badPkg: tt(
      'ext.node.badPkg',
      '包名「{p}」不合法：只允许字母数字和 . _ -，可带 ==版本；不要写空格、分号、@scope 或 -g 选项',
    ),
    meta: tt('ext.node.meta', '装到插件隔离目录，不影响系统全局 npm；仅允许字母数字 . _ - 与 ==版本'),
    suffix: tt('ext.node.suffix', '；只写插件状态目录，不影响系统全局 npm。'),
    fieldHint: tt('ext.node.fieldHint', '空格或逗号分隔多个包；不会安装到全局环境'),
    fieldLabel: tt('ext.node.fieldLabel', '要装的扩展'),
    installNote: tt('ext.node.installNote', '扩展仅写插件状态目录的隔离前缀；失败时检查网络或镜像源。'),
  }
}
