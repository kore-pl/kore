// 商店视图的 API 契约类型。
// 唯一真源：internal/core/market/types.go（索引 / 预设 / 安装任务）、
// internal/core/httpapi/types.go（已装插件视图 PluginStatus）、
// handlers_store.go（安装 / 刷新响应）、handlers_plugins_uninstall.go（卸载结果）、
// sse.go（task.* 事件）。字段名与 Go 的 json tag 逐字对齐；后端没有的字段这里也不补。

// ===== 后端契约 =====

/** 商店索引中的单条插件记录（market.Plugin）。 */
export interface StorePlugin {
  id: string
  name: string
  version: string
  /** 深度等级：production / basic（G-20 要求商店展示）。 */
  depth_level: string
  /** 生命周期：resident / lazy / oneshot。 */
  lifecycle: string
  /** 包字节数。 */
  size_bytes: number
  /** 包摘要（64 位小写 hex）。 */
  sha256: string
  /** 发布物地址（索引已验签，安装时由后端取用，前端只展示）。 */
  download_url: string
  /** 兼容的内核版本区间。 */
  requires_kore: string
  depends_on: string[]
  conflicts: string[]
  /** 场景标签：web / app / data / ops / sec，分类筛选据此映射。 */
  scenario_tags: string[]
}

/**
 * 卡片使用的索引条目。
 * installedOnly：已安装但索引未收录时由前端合成的展示项（只用于列表，不是后端字段）。
 */
export interface StoreCardEntry extends StorePlugin {
  installedOnly?: boolean
}

/** 预设里的单条插件引用（market.PresetPlugin）。 */
export interface PresetPlugin {
  id: string
  version: string
  /** 期望状态：enabled / disabled。 */
  desired: string
}

/** 场景预设元数据（market.Preset）。 */
export interface StorePreset {
  id: string
  name: string
  description: string
  /** 开箱可用（basic 深度插件不得标 true，由 presets-check 守护）。 */
  out_of_box: boolean
  plugins: PresetPlugin[]
}

/** 已装插件视图（httpapi.PluginStatus，只列本视图用到的字段）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  /** 已验签索引中的版本；索引未收录时为空。 */
  latest_version?: string
  latest_sha256?: string
  /** 已装与索引版本不一致（纯数据对齐，方向由前端比较）。 */
  update_available: boolean
  lifecycle: string
  depth_level: string
  /** 运行期实际状态。 */
  state: string
  /** 持久化期望状态。 */
  desired: string
  restarts: number
  crashes: number
  pid: number
  /** 是否已在 registry 置为 enabled。 */
  enabled: boolean
}

/** POST /api/v1/store/install 请求体（httpapi.storeInstallRequest）。 */
export interface InstallRequest {
  id: string
  version: string
  /** 本地 tar.gz 路径（离线安装）；与 download 二选一。 */
  package_path?: string
  /** true：按已验签索引的 download_url 下载安装。 */
  download?: boolean
  /** true：允许覆盖已装同版本（重装 / 升级）。 */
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
  /** 清理后仍保留的旧版本目录名（仍占用磁盘的回滚点）。 */
  stale_versions?: string[]
  /** 安装后登记重载的结果；未装配回调时为空。 */
  reload?: string
  /** 安装结束后插件在 registry 中的真实启用态。 */
  enabled: boolean
  /** 未启用时的白话下一步。 */
  hint?: string
}

/** 卸载结果（httpapi.UninstallOutcome）。 */
export interface UninstallOutcome {
  id: string
  /** 本次调用真的删掉了东西。 */
  deleted: boolean
  /** 调用前就不存在（幂等命中，不是错误）。 */
  already_absent: boolean
  /** 卸载前在运行、已被优雅停止。 */
  stopped: boolean
}

/** 索引刷新结果（market.RefreshResult）。 */
export interface RefreshResult {
  refreshed: boolean
  plugin_count: number
  message: string
}

/** GET /api/v1/events 的 task.* 事件 data（httpapi.taskEvent）。 */
export interface TaskEvent {
  /** 任务标识，固定 <plugin-id>@<version>，前端据此过滤。 */
  task_id: string
  /** download / verify / extract / register / reload。 */
  phase?: string
  /** 总体进度 0–100。 */
  percent?: number
  message?: string
}

/** 列表端点的统一外层。 */
export interface StoreListResponse {
  plugins: StorePlugin[]
}

export interface PresetListResponse {
  presets: StorePreset[]
}

export interface InstalledListResponse {
  plugins: InstalledPlugin[]
}

// ===== 视图状态 =====

/** 卡片内的操作反馈（成功 / 失败 / 提示 / 进行中）。 */
export interface CardStatus {
  kind: 'busy' | 'ok' | 'fail' | 'note'
  text: string
  /** 补充说明（如后端 hint），小字显示。 */
  hint?: string
  action?: CardStatusAction
}

/** 状态条上的可执行动作：启用插件，或跳转到下一个视图。 */
export interface CardStatusAction {
  type: 'enable' | 'link'
  label: string
  /** type=enable 时的插件 id。 */
  pluginId?: string
  /** type=link 时的 hash 地址。 */
  href?: string
}

/** 可升级项：索引条目 + 已装视图。 */
export interface UpgradableItem {
  plugin: StoreCardEntry
  installed: InstalledPlugin
}

export type BatchMode = 'all' | 'selected' | 'retry'

/** 批量升级里单个插件的结果。 */
export interface BatchResult {
  id: string
  name: string
  from: string
  to: string
  /** ok 成功 / fail 失败 / restart 需重启 kored */
  state: 'ok' | 'fail' | 'restart'
  message: string
}

/** 批量升级的进度与结果。 */
export interface BatchState {
  running: boolean
  mode: BatchMode
  total: number
  done: number
  /** 当前正在升级的插件（人话）。 */
  current: string
  results: BatchResult[]
  /** 收尾汇总文案。 */
  message: string
}

/** 预设一键安装里单个插件的结果。 */
export interface PresetResult {
  id: string
  name: string
  version: string
  state: 'ok' | 'fail'
  message: string
}

/** 预设一键安装的进度与结果。 */
export interface PresetRun {
  presetId: string
  name: string
  running: boolean
  total: number
  done: number
  current: string
  results: PresetResult[]
  message: string
}

/** 顶部提示条（成功 / 警告）。 */
export interface StoreNotice {
  tone: 'ok' | 'warn'
  text: string
}

/** 当前打开的弹窗（同一时刻只有一个）。 */
export type DialogState =
  | { kind: 'offline'; plugin: StoreCardEntry }
  | { kind: 'upgrade'; plugin: StoreCardEntry; installed: InstalledPlugin }
  | { kind: 'reinstall'; plugin: StoreCardEntry }
  | { kind: 'uninstall'; plugin: StoreCardEntry }
  | { kind: 'batch'; mode: BatchMode; items: UpgradableItem[] }
  | { kind: 'preset'; preset: StorePreset }

/** 商店视图的响应式状态。 */
export interface StoreState {
  // 数据
  plugins: StorePlugin[]
  presets: StorePreset[]
  installed: Record<string, InstalledPlugin>
  // 加载 / 错误
  loading: boolean
  refreshing: boolean
  indexError: string | null
  presetError: string | null
  installedError: string | null
  requiresRestart: boolean
  restartCode: string
  notice: StoreNotice | null
  // 筛选
  cat: string
  scope: string
  q: string
  page: number
  // 逐插件操作态
  status: Record<string, CardStatus>
  busy: Record<string, boolean>
  selected: Record<string, boolean>
  notes: Record<string, boolean>
  uninstallSupported: boolean
  // 批量 / 预设
  batch: BatchState
  presetRun: PresetRun | null
}

/** 单个安装 / 升级动作的结果，供批量与预设复用。 */
export interface RunOutcome {
  state: 'ok' | 'fail' | 'restart'
  message: string
  /** 动作结束时插件是否已启用（后端响应里的真实值）。 */
  enabled?: boolean
}

/** 控制器对外暴露的形状（组件只读它、不自己发请求）。 */
export interface StoreController {
  state: StoreState
  // 派生
  cards: () => StoreCardEntry[]
  visible: () => StoreCardEntry[]
  pages: () => number
  currentPage: () => number
  pageItems: () => StoreCardEntry[]
  upgradable: () => UpgradableItem[]
  upgradableCount: () => number
  installedCount: () => number
  selectedCount: () => number
  retryItems: () => UpgradableItem[]
  /** 是否处于 SSE 不可用时的降级轮询。 */
  polling: () => boolean
  // 筛选
  setQuery: (q: string) => void
  setCategory: (cat: string) => void
  setScope: (scope: string) => void
  goPage: (delta: number) => void
  clearFilters: () => void
  // 数据
  reloadAll: () => Promise<void>
  refreshIndex: () => Promise<void>
  reloadInstalled: (silent?: boolean) => Promise<Record<string, InstalledPlugin>>
  dismissNotice: () => void
  // 逐插件动作
  statusFor: (plugin: StoreCardEntry) => CardStatus | null
  isBusy: (id: string) => boolean
  install: (plugin: StoreCardEntry) => Promise<void>
  installOffline: (plugin: StoreCardEntry, path: string) => Promise<void>
  upgrade: (plugin: StoreCardEntry) => Promise<RunOutcome>
  reinstall: (plugin: StoreCardEntry) => Promise<void>
  enable: (id: string) => Promise<RunOutcome>
  disable: (id: string) => Promise<void>
  uninstall: (plugin: StoreCardEntry) => Promise<void>
  toggleSelected: (id: string) => void
  selectAll: (checked: boolean) => void
  toggleNote: (id: string) => void
  // 批量 / 预设
  requestBatch: (mode: BatchMode) => void
  startBatch: (items: UpgradableItem[], mode: BatchMode) => Promise<void>
  startPreset: (preset: StorePreset) => Promise<void>
  clearBatchResults: () => void
  clearPresetRun: () => void
  // 弹窗
  dialog: () => DialogState | null
  setDialog: (dialog: DialogState | null) => void
}
