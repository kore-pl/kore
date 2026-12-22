// 运行环境视图的插件契约类型（逐项对照，不臆造字段）：
// - kore-plugin-runtime-node/internal/nodeop/{types.go,ext.go,guard_call.go}
// - kore-plugin-runtime-php/internal/phpop/types.go
// - kore-plugin-runtime-python/internal/pyop/{types.go,venv.go}
// - 三仓 info.json 的 method_capabilities（方法清单：versions/info/projects/doctor/paths/use、
//   guard.*、ext.*；Python 另有 venv.* 与 pip.*）
// 内核 invoke 契约：POST /api/v1/invoke/<plugin>/<plugin>.<method>，body 为 JSON 对象；
// 成功直接返回业务 result，失败为 { code, message, detail?, hint? }
// （internal/core/httpapi/handlers_invoke.go 与 errorBody 口径）。

/** 三个运行时 tab。 */
export type RuntimeId = 'node' | 'php' | 'python'
/** 对应插件 id（invoke 的路径段与完整限定名前缀）。 */
export type RuntimeDomain = 'runtime-node' | 'runtime-php' | 'runtime-python'
/** doctor 检查项状态。 */
export type CheckStatus = 'pass' | 'warn' | 'fail'

/** 运行时发现渠道：PATH / 常见路径 / 版本管理器。 */
export type VersionSource = 'path' | 'known_path' | 'nvm' | 'pyenv' | 'phpenv' | 'conda'

/** versions[].*：一个已安装的运行时可执行文件。 */
export interface RuntimeVersion {
  version: string
  path: string
  source: string
  is_default: boolean
  bin_dir: string
  package_manager: string
  package_manager_path: string
  /** runtime-php 专有：CLI / FPM 等 SAPI。 */
  sapi?: string
  /** runtime-php 专有：已加载扩展数。 */
  extensions_count?: number
  /** runtime-python 专有：CPython / PyPy 等实现。 */
  implementation?: string
}

/** versions 结果（三 runtime 同形）。 */
export interface VersionsResult {
  versions: RuntimeVersion[]
  default_version: string
  pinned_version?: string
  pinned_path?: string
  count: number
  hint?: string
}

/** runtime-php.info 里的 php.ini 有效值。 */
export interface IniSettings {
  memory_limit: string
  upload_max_filesize: string
  post_max_size: string
  max_execution_time: string
}

/** info 结果：按 runtime 取各自字段，未返回的字段为 undefined。 */
export interface RuntimeInfo {
  version: string
  /** runtime-node */
  node_path?: string
  npm_path?: string
  npm_version?: string
  v8?: string
  openssl?: string
  global_packages?: number
  /** runtime-php */
  php_path?: string
  ini_path?: string
  extensions?: string[]
  ini_settings?: IniSettings
  /** runtime-python */
  executable?: string
  prefix?: string
  pip_version?: string
  site_packages?: string
  installed_packages?: number
  venv_available?: boolean
}

/** use 结果：把某个已装版本钉为默认（cleared=true 表示取消钉住）。 */
export interface UseResult {
  version: string
  path: string
  bin_dir: string
  cleared: boolean
  updated_at: string
  hint?: string
}

/** projects[].*：一个含项目清单文件的目录。 */
export interface ProjectEntry {
  path: string
  name: string
  /** runtime-node / runtime-php 的依赖数。 */
  dependencies_count?: number
  /** runtime-python 的依赖数。 */
  dependency_count?: number
  has_lock: boolean
  /** runtime-php：识别出的框架。 */
  framework?: string
  /** runtime-python：目录下是否已有 venv。 */
  has_venv?: boolean
  version?: string
  engines_node?: string
  php_requirement?: string
  python_requires?: string
  project_type?: string
}

/** projects 结果（三 runtime 同形）。 */
export interface ProjectsResult {
  projects: ProjectEntry[]
  count: number
  warnings: string[]
}

/** doctor 的一条检查。 */
export interface DoctorCheck {
  name: string
  status: CheckStatus
  detail: string
}

/** doctor 结果：ok = 没有任何 fail 项。 */
export interface DoctorResult {
  ok: boolean
  checks: DoctorCheck[]
}

/** guard 列表里的一行（声明 + 实时状态）。 */
export interface GuardApp {
  name: string
  dir: string
  script: string
  args: string[]
  version: string
  state: string
  pid: number
  uptime_s: number
  rss_kb: number
  log_path: string
  log_bytes: number
  hint?: string
  error?: string
  last_error?: string
  exit_code?: number
  already_running?: boolean
  restarted?: boolean
}

/** guard.list 结果。 */
export interface GuardListResult {
  apps: GuardApp[]
  count: number
  root: string
  hint?: string
}

/** guard.start / stop / restart 的统一结果。 */
export interface GuardActionResult {
  action: string
  apps: GuardApp[]
  count: number
  started: number
  stopped: number
  failed: number
  already_running: number
  hint?: string
}

/** guard.logs 结果（日志尾部）。 */
export interface GuardLogsResult {
  name: string
  path: string
  lines: string[]
  returned: number
  total_lines: number
  requested: number
  bytes: number
  truncated: boolean
  hint?: string
}

/** ext.list 里的一个隔离扩展。 */
export interface ExtPackage {
  name: string
  version: string
}

/** ext.list 结果。 */
export interface ExtListResult {
  prefix: string
  packages: ExtPackage[]
  count: number
  hint?: string
}

/** ext.install 结果。 */
export interface ExtInstallResult {
  prefix: string
  packages: string[]
  output: string
  truncated: boolean
  duration_ms: number
  network_used: boolean
  hint?: string
}

/** ext.remove 结果。 */
export interface ExtRemoveResult {
  prefix: string
  removed: string[]
  output: string
  truncated: boolean
  hint?: string
}

/** venv.list 里的一个虚拟环境。 */
export interface VenvInfo {
  name: string
  path: string
  version: string
}

/** venv.list 结果。 */
export interface VenvListResult {
  root: string
  venvs: VenvInfo[]
  count: number
  hint?: string
}

/** venv.create 结果。 */
export interface VenvCreateResult {
  path: string
  python_version: string
  created: boolean
  packages?: string[]
  network_used: boolean
  hint?: string
}

/** pip.list 里的一个包。 */
export interface PipPackage {
  name: string
  version: string
}

/** pip.install 结果。 */
export interface PipInstallResult {
  venv_path: string
  packages: string[]
  output: string
  truncated: boolean
  duration_ms: number
  network_used: boolean
  hint?: string
}

/** pip.list 结果。 */
export interface PipListResult {
  venv_path: string
  packages: PipPackage[]
  count: number
  hint?: string
}

/** GET /api/v1/plugins 的插件视图（只取本视图用到的字段）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  enabled: boolean
  state: string
}

/** GET /api/v1/plugins 响应体。 */
export interface PluginListResult {
  plugins: InstalledPlugin[]
}

/** 运行时插件在本机的可用状态。 */
export type PluginAvailability = 'unknown' | 'ready' | 'missing' | 'disabled'
