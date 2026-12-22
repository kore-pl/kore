// 批量操作视图的领域类型。
// 契约来源（逐项实读，不臆造）：
//   - site.list / site.enable / site.disable：
//     kore-plugin-site/sites.go（siteInfo / siteListResult）、kore-plugin-site/toggle.go（siteToggleResult）
//   - container.list / container.restart：
//     kore-plugin-container/internal/containerop/types.go（ContainerEntry / ListResult / ActionResult）
//     与 call.go（callList / callAction：restart 需要 confirm=true）
// 插件方法名是完整限定名 <plugin-id>.<action>，由 api.ts 统一拼 invoke 路径。

/** 批量操作覆盖的资源类别。 */
export type ScenarioId = 'site' | 'container'

/** site.list 返回的单条站点（只取本视图用到的字段）。 */
export interface SiteTarget {
  kind: 'site'
  domain: string
  enabled: boolean
  disabled: boolean
  exists: boolean
  testOk: boolean
  reloaded: boolean
  testSkipped: boolean
  reloadSkipped: boolean
  vhostPath: string
  outsideInstall: boolean
}

/** container.list 返回的单条容器（只取本视图用到的字段）。 */
export interface ContainerTarget {
  kind: 'container'
  id: string
  name: string
  image: string
  state: string
  status: string
  protected: boolean
}

/** 归一化后的批量目标：两种资源用 kind 区分。 */
export type BatchTarget = SiteTarget | ContainerTarget

/** 一种可批量执行的操作（对应插件里的单对象方法）。 */
export interface BatchOp {
  /** 操作 id（视图内唯一，用于选中态）。 */
  id: string
  /** 按钮文案（渲染时取词，随语言切换）。 */
  label: () => string
  /** 插件方法名（不含插件前缀），如 enable → site.enable。 */
  method: string
  /** 是否必须在执行前二次确认。 */
  dangerous: boolean
  /** 是否可逆：可逆操作不用危险色（DESIGN-SYSTEM C7）。 */
  reversible: boolean
  /** 该目标是否适用于本操作。 */
  eligible: (target: BatchTarget) => boolean
  /** 把目标翻译成插件单操作的真实入参。 */
  params: (target: BatchTarget) => Record<string, unknown>
}

/** 一个批量场景 = 一类资源 + 它的读取方法与操作集合。 */
export interface BatchScenario {
  id: ScenarioId
  /** 插件 id，同时是 invoke 路径段与方法域前缀。 */
  plugin: string
  title: () => string
  desc: () => string
  /** 读取目标列表的插件方法（不含前缀）。 */
  listMethod: string
  /** 读取目标列表的入参。 */
  listParams: Record<string, unknown>
  /** 解析插件列表结果并归一化为批量目标；形状不符的条目直接丢弃。 */
  parse: (data: unknown) => BatchTarget[]
  ops: BatchOp[]
}

/** 单条执行结果。 */
export interface BatchResult {
  key: string
  name: string
  ok: boolean
  detail: string
}

/** 一次批量执行的进度快照。 */
export interface Progress {
  done: number
  ok: number
  fail: number
  total: number
  /** 正在处理（或最后处理）的目标名。 */
  current: string
}

/** 目标清单 / 执行阶段。 */
export type Phase = 'idle' | 'loadingTargets' | 'targets' | 'targetsError' | 'running' | 'done'

/** 插件在本机的可用状态（与 container 视图同口径）。 */
export type PluginAvailability = 'unknown' | 'ready' | 'missing' | 'disabled'

/** 状态栏语气。 */
export type StatusTone = 'muted' | 'ok' | 'fail'

/** 四步流程。 */
export type Step = 0 | 1 | 2 | 3

/** 场景被插件可用性挡住时的提示状态（可操作空态：去商店安装 / 去插件管理启用）。 */
export interface BlockedScenario {
  scenario: BatchScenario
  state: 'missing' | 'disabled'
}
