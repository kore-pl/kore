// 已装插件管理视图的 API 契约类型。
// 唯一真源：internal/core/httpapi/types.go（PluginStatus / PluginWeb）、
// handlers_plugins.go（列表 / 详情 / enable / disable）、
// handlers_plugins_uninstall.go（DELETE 与 UninstallOutcome）、
// handlers_store.go（install / refresh 响应）、internal/core/market/types.go、
// docs/PLUGIN-CONFIG.md（config.get / config.set）。字段名与 Go 的 json tag 逐字对齐；
// 后端没有的字段这里也不补（如 methods / supervisor_state / 插件包大小）。

// ===== 后端契约 =====

/** 插件前端清单段（info.json 的 web）。 */
export interface PluginWeb {
  /** iframe 文档入口（相对包根，.js 结尾）。 */
  entry: string
  /** 由 iframe 文档自行加载的样式文件。 */
  styles?: string[]
}

/** 已登记插件视图（httpapi.PluginStatus，全部字段）。 */
export interface PluginStatus {
  id: string
  name: string
  version: string
  /** 已验签索引中的版本；索引未收录时为空。 */
  latest_version?: string
  /** 索引声明的包摘要（64 位小写 hex）。 */
  latest_sha256?: string
  /** 已装版本与索引版本不一致（纯数据对齐，方向由前端比较）。 */
  update_available: boolean
  /** 运行方式：resident / lazy / oneshot。 */
  lifecycle: string
  /** 深度等级：production / basic。 */
  depth_level: string
  /** 运行期实际状态：ready / starting / draining / stopped / failed。 */
  state: string
  /** 持久化期望状态：enabled / disabled。 */
  desired: string
  /** 重启计数（历史累计水位）。 */
  restarts: number
  /** 崩溃累计次数（仅 ready 后异常退出计入）。 */
  crashes: number
  /** 插件进程号；未运行为 0。 */
  pid: number
  /** 是否已在 registry 置为 enabled。 */
  enabled: boolean
  web?: PluginWeb
  /** 已授予能力集（来源 plugins bucket 的授予记录）。 */
  granted_capabilities?: string[]
  /** 授予来源：install:auto / upgrade:auto / enable:<subject> / legacy:backfill。 */
  granted_by?: string
  /** 授予时间（RFC3339 UTC）。 */
  granted_at?: string
  /** 升级新增、尚未确认的能力；非空即需要用户启用确认。 */
  pending_capabilities?: string[]
}

/** GET /api/v1/plugins 成功响应。 */
export interface PluginListResponse {
  plugins: PluginStatus[]
}

/** DELETE /api/v1/plugins/{id} 成功响应。 */
export interface UninstallOutcome {
  id: string
  /** 本次调用真的删掉了东西。 */
  deleted: boolean
  /** 调用前就不存在（幂等命中，不是错误）。 */
  already_absent: boolean
  /** 卸载前在运行、已被优雅停止。 */
  stopped: boolean
}

/** POST /api/v1/store/install 请求体（httpapi.storeInstallRequest）。 */
export interface InstallRequest {
  id: string
  version: string
  /** 本地 tar.gz 路径（离线安装）；与 download 二选一。 */
  package_path?: string
  /** true：按已验签索引的 download_url 下载安装。 */
  download?: boolean
  /** true：允许覆盖已装同版本（重装 / 修复）。 */
  force?: boolean
}

/** POST /api/v1/store/install 成功响应（httpapi.storeInstallResponse）。 */
export interface InstallResponse {
  id?: string
  plugin_id?: string
  version?: string
  /** queued / succeeded / failed。 */
  state?: string
  message?: string
  /** 安装前的已装版本；首次安装为空。 */
  previous_version?: string
  /** 清理后仍保留的旧版本目录名（回滚点）。 */
  stale_versions?: string[]
  /** 安装后登记重载的结果；未装配回调时为空。 */
  reload?: string
  /** 安装结束后插件在 registry 中的真实启用态。 */
  enabled: boolean
  /** 未启用时的白话下一步。 */
  hint?: string
}

/** POST /api/v1/store/refresh 成功响应（market.RefreshResult）。 */
export interface RefreshResult {
  refreshed: boolean
  plugin_count: number
  message: string
}

/** config.get 的字段类型（docs/PLUGIN-CONFIG.md §2 的显式枚举）。 */
export type ConfigFieldType = 'string' | 'int' | 'bool' | 'select' | 'list'

/** list 的元素类型（只允许标量）。 */
export type ConfigItemType = 'string' | 'int' | 'bool' | 'select'

/** 一个配置字段。 */
export interface ConfigField {
  key: string
  label: string
  type: ConfigFieldType
  default?: ConfigValue
  required?: boolean
  help?: string
  /** select 的枚举值。 */
  options?: string[]
  /** int 的取值范围。 */
  min?: number
  max?: number
  placeholder?: string
  /** 密码 / Token 类字段：config.get 不回传原值（"***"）。 */
  sensitive?: boolean
  /** list 的元素类型。 */
  item?: ConfigItemType
  /** 高级项：默认折叠。 */
  advanced?: boolean
}

/** 配置值（schema 里出现的标量与标量数组）。 */
export type ConfigValue = string | number | boolean | null | Array<string | number | boolean>

/** config.get 成功响应。 */
export interface ConfigGetResponse {
  schema: { title?: string; fields: ConfigField[] }
  values: Record<string, ConfigValue>
  /** 当前值来源：file / env / default。 */
  source?: string
}

/** config.set 成功响应。 */
export interface ConfigSetResponse {
  saved?: boolean
  applied?: boolean
  /** 需要重启 kored 才生效。 */
  restart_required?: boolean
  warnings?: string[]
}

// ===== 视图内部状态 =====

/** 行内 / 顶部提示。 */
export interface Notice {
  tone: 'ok' | 'warn' | 'error'
  text: string
}

/** ping 的单插件结果。 */
export interface PingState {
  supported: boolean
  result: string
  error: string
}

/** 批量升级的进度与结果（跨重绘保留）。 */
export interface UpgradeBatch {
  running: boolean
  /** 成功升级数。 */
  done: number
  /** 开始时重算的可升级数。 */
  total: number
  /** 失败行（id：原因，含刷新后最新版本）。 */
  failed: string[]
  /** 刷新后已是最新而跳过的数量。 */
  skipped: number
  /** 经索引刷新后重试成功的数量。 */
  retried: number
  /** 结束后的总结。 */
  message: string
  /** 进行中的实时进度文案。 */
  status: string
}

/** 一行升级的结局。 */
export interface UpgradeFailure {
  ok: false
  code: string
  /** 后端原文（用于识别索引版本漂移）。 */
  raw: string
  message: string
}

export interface UpgradeSuccess {
  ok: true
  message: string
  /** 刷新后发现已是最新，未重装。 */
  alreadyLatest?: boolean
  /** 经过一次索引刷新后重试成功。 */
  retried?: boolean
  /** 重试成功时实际使用的版本。 */
  freshLatest?: string
}

export type UpgradeOutcome = UpgradeSuccess | UpgradeFailure

/** 顶部汇总计数（与行内状态标签同一本账）。 */
export interface PluginCounts {
  total: number
  enabled: number
  running: number
  idle: number
  disabled: number
  failed: number
}

/** 插件汇总视图的可变状态。 */
export interface PluginsState {
  plugins: PluginStatus[]
  loading: boolean
  /** 至少成功加载过一次。 */
  loaded: boolean
  /** 整页错误（列表读不出来）。 */
  error: ErrorLike | null
  notice: Notice | null
  /** 行勾选（批量操作）。 */
  picked: Record<string, boolean>
  /** 详情区展开态。 */
  detail: Record<string, boolean>
  /** 每插件 ping 结果。 */
  ping: Record<string, PingState>
  /** 每插件进行中的操作：enable / disable / uninstall / upgrade / ping。 */
  busy: Record<string, string>
  /** 卸载能力：undefined = 未探测，false = 当前内核不支持。 */
  uninstallSupported: boolean | undefined
  upgrade: UpgradeBatch
  /** 批量条里的实时状态 / 结果。 */
  batchStatus: string
  /** 正在刷新索引。 */
  refreshing: boolean
}

/** 归一化后的错误投影（避免视图类型直接依赖 ApiError 的运行时类）。 */
export interface ErrorLike {
  code: string
  message: string
  status: number
  detail?: unknown
  hint?: string
}

/** 二次确认请求。 */
export interface ConfirmRequest {
  kind: 'uninstall' | 'upgrade'
  plugin: PluginStatus
}

/** load 的选项。 */
export interface LoadOptions {
  /** 静默刷新：不显示骨架、不清空现有数据。 */
  quiet?: boolean
}

/** 视图控制器：组件只读状态并调用动作，不自己发请求。 */
export interface PluginsController {
  state: PluginsState
  counts: () => PluginCounts
  upgradable: () => PluginStatus[]
  pickedIds: () => string[]
  pickedUpgradable: () => PluginStatus[]
  hasPickedOff: () => boolean
  hasPickedOn: () => boolean
  allPicked: () => boolean
  somePicked: () => boolean
  configFor: () => PluginStatus | null
  confirmRequest: () => ConfirmRequest | null
  confirmBusy: () => boolean
  load: (options?: LoadOptions) => Promise<void>
  togglePick: (id: string, picked: boolean) => void
  setAllPicked: (picked: boolean) => void
  clearPicked: () => void
  toggleDetail: (id: string) => void
  dismissNotice: () => void
  setEnabled: (plugin: PluginStatus, enable: boolean) => Promise<void>
  askUninstall: (plugin: PluginStatus) => void
  askUpgrade: (plugin: PluginStatus) => void
  cancelConfirm: () => void
  runConfirmed: () => Promise<void>
  upgradeAll: () => Promise<void>
  upgradePicked: () => Promise<void>
  batchLifecycle: (action: 'enable' | 'disable') => Promise<void>
  ping: (plugin: PluginStatus) => Promise<void>
  openConfig: (plugin: PluginStatus) => void
  closeConfig: () => void
}
