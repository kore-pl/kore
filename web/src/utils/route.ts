// hash 路由的唯一真源：解析 / 生成 / 归一（旧书签重定向）。
// 从 Shell.tsx 抽出的纯函数，零 DOM 依赖，可单测（route.test.ts）；行为与抽取前逐字一致。
//
//   #/<hub>                         一级项（默认落到第一个 tab）
//   #/<hub>/<sub>                   hub 内 tab
//   #/<hub>/<sub>?section=<view>    tab 内分区（一个 tab 合并多个旧视图）

export const DEFAULT_HUB = 'dashboard'

// 旧 hash 书签：inventory.md §1.3 的清单，key 是旧二级 sub，值是 [新 hub, 新 tab]。
export const LEGACY_SUB: Record<string, readonly [string, string]> = {
  batch: ['sites', 'sites'],
  container: ['sites', 'appdeploy'],
  slowquery: ['db', 'db'],
  'disk-analysis': ['monitor', 'monitor'],
  health: ['monitor', 'monitor'],
  report: ['monitor', 'monitor'],
  topology: ['monitor', 'monitor'],
  'fault-drill': ['monitor', 'alert'],
  'log-alerts': ['monitor', 'alert'],
  calendar: ['tasks', 'tasks'],
  macros: ['tasks', 'tasks'],
  waf: ['security', 'network'],
  sshguard: ['security', 'network'],
  dns: ['security', 'network'],
  'cert-lifecycle': ['security', 'ssl'],
  discover: ['security', 'integrity'],
  snapshot: ['settings', 'governance'],
  migrate: ['settings', 'governance'],
  'config-drift': ['settings', 'governance'],
  webhook: ['settings', 'settings'],
}

export interface RouteState {
  hub: string
  tab: string
  section: string
  /** 视图自定义查询参数（如 #/sites?domain=…），原样保留并透传，不参与路由解析。 */
  extra: string
}

/** 解析 location.hash：`section` 单独取出，其余 query 原样进 extra。 */
export function parseHash(hash: string): RouteState {
  const raw = String(hash || '').replace(/^#/, '')
  const [path, query = ''] = raw.split('?')
  const parts = path.replace(/^\/+/, '').split('/').filter(Boolean)
  const params = new URLSearchParams(query)
  const section = params.get('section') ?? ''
  params.delete('section')
  return { hub: parts[0] ?? '', tab: parts[1] ?? '', section, extra: params.toString() }
}

/** 生成 hash：hub 缺省补概览，section 追加在 extra 之后（已有同名键则原位替换）。 */
export function hashFor(route: RouteState): string {
  const hub = route.hub || DEFAULT_HUB
  const tab = route.tab ? `/${route.tab}` : ''
  const params = new URLSearchParams(route.extra)
  if (route.section) params.set('section', route.section)
  const query = params.toString()
  return `#/${hub}${tab}${query ? `?${query}` : ''}`
}

/** 空 hash 归位概览；旧二级书签按 LEGACY_SUB 换到新 tab + 分区。 */
export function normalizeRoute(route: RouteState): RouteState {
  if (!route.hub) return { hub: DEFAULT_HUB, tab: '', section: '', extra: route.extra }
  const legacy = route.tab ? LEGACY_SUB[route.tab] : undefined
  if (legacy) return { hub: legacy[0], tab: legacy[1], section: route.tab, extra: route.extra }
  return route
}
