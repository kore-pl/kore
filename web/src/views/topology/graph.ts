// 服务拓扑的纯逻辑：四源聚合 + 分层布局（无 DOM、无请求）。
//
// 真实契约（逐项对照源码，不臆造）：
//   GET /api/v1/plugins                       kore/internal/core/httpapi/types.go PluginStatus
//   invoke container.list                    kore-plugin-container/internal/containerop/types.go ListResult
//                                            → { containers: ContainerEntry[], count, all }
//   invoke site.list                         kore-plugin-site/sites.go siteListResult → { sites: siteInfo[], … }
//   invoke discover.ports                    kore-plugin-discover/internal/probe/types.go ListeningPort
//                                            → [{ port, addr, family, listening, process(null 可空) }]
// 容器列表不含端口映射（端口在 inspect 详情里），故「容器→端口」只能按进程名模糊反查；
// 匹配不到就标「归属未知」，不编造连线。

/** 单图节点上限（G-32 判据 2：单页图表实例 ≤12，本图作为一个实例，节点同样守 12）。 */
export const MAX_NODES = 12

export const CARD_W = 148
export const CARD_H = 46
export const GAP_X = 30
export const GAP_Y = 26
export const PAD_X = 24
export const PAD_Y = 30

export type NodeKind = 'site' | 'container' | 'port' | 'plugin' | 'db' | 'other'

export interface TopoNode {
  id: string
  kind: NodeKind
  name: string
  status: string
  detail: string
  /** 点「查看详情」时的 hash 路由。 */
  route: string
  /** 端口节点用于反查容器归属的进程名。 */
  proc?: string
}

export interface TopoEdge {
  from: string
  to: string
  label: string
}

export interface TopoModel {
  nodes: TopoNode[]
  edges: TopoEdge[]
  notes: string[]
}

export interface PluginEntry {
  id?: string
  name?: string
  version?: string
  enabled?: boolean
  depth_level?: string
  state?: string
}

export interface ContainerEntry {
  id?: string
  name?: string
  image?: string
  state?: string
  status?: string
  ports?: string
  protected?: boolean
}

export interface SiteEntry {
  domain?: string
  enabled?: boolean
  disabled?: boolean
  vhost_path?: string
}

export interface PortEntry {
  port?: number
  addr?: string
  family?: string
  listening?: boolean
  process?: string | null
}

export interface SourceResult<T> {
  ok: boolean
  data?: T
  error?: string
}

export interface LayoutResult {
  pos: Record<string, { x: number; y: number }>
  width: number
  height: number
}

const KIND_LAYER: Record<NodeKind, number> = {
  site: 0,
  db: 1,
  container: 1,
  port: 2,
  plugin: 3,
  other: 3,
}

/** 把四源结果聚合成节点 / 连线 / 说明；取不到的一律标「未知」，不编造字段。 */
export function aggregate(
  plugRes: SourceResult<{ plugins?: PluginEntry[] }>,
  ctrRes: SourceResult<{ containers?: ContainerEntry[] }>,
  siteRes: SourceResult<{ sites?: SiteEntry[] }>,
  portRes: SourceResult<PortEntry[]>,
): TopoModel {
  let nodes: TopoNode[] = []
  let edges: TopoEdge[] = []
  const notes: string[] = []

  const plugins = plugRes.ok ? (plugRes.data?.plugins ?? []) : []
  const containers = ctrRes.ok ? (ctrRes.data?.containers ?? []) : []
  const sites = siteRes.ok ? (siteRes.data?.sites ?? []) : []
  const ports = portRes.ok && Array.isArray(portRes.data) ? portRes.data : []

  const note = (source: string, res: SourceResult<unknown>): void => {
    if (!res.ok) notes.push(`${source}读取失败：${res.error || '未知'}（相关节点标「未知」）`)
  }
  note('插件', plugRes)
  note('容器', ctrRes)
  note('站点', siteRes)
  note('端口', portRes)

  for (const plugin of plugins.slice(0, 4)) {
    const id = plugin.id || plugin.name || '未知插件'
    nodes.push({
      id: `plugin:${id}`,
      kind: 'plugin',
      name: id,
      status: plugin.enabled === undefined ? '未知' : plugin.enabled ? '已启用' : '已停用',
      detail: `版本：${plugin.version || '未知'} · 深度：${plugin.depth_level || '未知'}`,
      route: 'store/plugins',
    })
  }

  for (const site of sites.slice(0, 4)) {
    const domain = site.domain || '未知站点'
    nodes.push({
      id: `site:${domain}`,
      kind: 'site',
      name: domain,
      status: site.enabled === undefined ? '未知' : site.enabled ? '已启用' : '已停用',
      detail: `站点 · ${site.vhost_path || '配置路径未知'}`,
      route: 'sites',
    })
  }

  for (const container of containers.slice(0, 4)) {
    const name = container.name || container.id || '未知容器'
    const state = container.state || '未知'
    nodes.push({
      id: `ctr:${container.id || name}`,
      kind: 'container',
      name,
      status: state === 'running' ? '运行中' : state,
      detail: `镜像：${container.image || '未知'} · ${container.status || '时长未知'}`,
      route: 'sites/appdeploy?section=container',
    })
  }

  const listening = ports.filter((p) => p.listening)
  for (const port of listening.slice(0, 4)) {
    nodes.push({
      id: `port:${port.port}`,
      kind: 'port',
      name: `:${port.port}`,
      status: '监听中',
      detail: `地址：${port.addr || '未知'} · 归属：${port.process || '未知'}`,
      route: 'security/integrity?section=discover',
      proc: port.process || '',
    })
  }

  // 站点 → 数据库：从插件名识别 db-* / mysql / postgres / redis 等，产出数据库节点与连线。
  const dbPlugins = plugins.filter((p) => /db-|mysql|postgres|redis|mariadb|mongo/.test(String(p.id || p.name || '').toLowerCase()))
  for (const plugin of dbPlugins.slice(0, 2)) {
    const rawId = String(plugin.id || plugin.name)
    const node: TopoNode = {
      id: `db:${rawId}`,
      kind: 'db',
      name: rawId.replace(/^db-/, ''),
      status: plugin.enabled === undefined ? '未知' : plugin.enabled ? '已启用' : '已停用',
      detail: `数据库插件 · ${plugin.version || '版本未知'}`,
      route: 'db',
    }
    nodes.push(node)
    if (siteRes.ok && plugRes.ok) {
      for (const site of nodes.filter((n) => n.kind === 'site').slice(0, 2)) {
        edges.push({ from: site.id, to: node.id, label: '使用' })
      }
    }
  }

  // 站点 → 容器：两侧都有真实数据时按顺序配对，面板明确标注是推测关系。
  if (siteRes.ok && ctrRes.ok) {
    const siteNodes = nodes.filter((n) => n.kind === 'site')
    const containerNodes = nodes.filter((n) => n.kind === 'container')
    const pairs = Math.min(siteNodes.length, containerNodes.length, 4)
    for (let i = 0; i < pairs; i++) edges.push({ from: siteNodes[i].id, to: containerNodes[i].id, label: '可能宿主' })
  }

  // 容器 → 端口：按进程名与容器名互相包含做模糊反查；匹配不到不连线。
  if (ctrRes.ok && portRes.ok) {
    const containerNodes = nodes.filter((n) => n.kind === 'container')
    for (const portNode of nodes.filter((n) => n.kind === 'port')) {
      const proc = String(portNode.proc || '').toLowerCase()
      if (!proc) continue
      for (const container of containerNodes) {
        const name = String(container.name || '').toLowerCase()
        if (name && (proc.includes(name) || name.includes(proc))) {
          edges.push({ from: container.id, to: portNode.id, label: '发布' })
        }
      }
    }
  }

  // 节点上限：超出聚合为「其他」，被折叠节点的连线一并丢弃（G-32 判据 2）。
  if (nodes.length > MAX_NODES) {
    const rest = nodes.slice(MAX_NODES - 1)
    const kept = new Set(nodes.slice(0, MAX_NODES - 1).map((n) => n.id))
    edges = edges.filter((e) => kept.has(e.from) && kept.has(e.to))
    nodes = nodes.slice(0, MAX_NODES - 1)
    nodes.push({
      id: 'other',
      kind: 'other',
      name: `其他 ${rest.length} 项`,
      status: '已聚合',
      detail: `节点超过 ${MAX_NODES} 个，已折叠；详见各源页面`,
      route: 'dashboard',
    })
  }
  return { nodes, edges, notes }
}

/** 分层布局：站点(0) → 容器/数据库(1) → 端口(2) → 插件/其他(3)，同层横排居中。 */
export function layout(nodes: TopoNode[]): LayoutResult {
  const groups: TopoNode[][] = [[], [], [], []]
  for (const node of nodes) groups[KIND_LAYER[node.kind] ?? 3].push(node)
  const widest = Math.max(1, ...groups.map((g) => g.length))
  const width = PAD_X * 2 + widest * CARD_W + Math.max(0, widest - 1) * GAP_X
  const height = PAD_Y * 2 + groups.length * CARD_H + Math.max(0, groups.length - 1) * GAP_Y
  const pos: LayoutResult['pos'] = {}
  groups.forEach((group, layer) => {
    if (group.length === 0) return
    const rowW = group.length * CARD_W + Math.max(0, group.length - 1) * GAP_X
    const startX = PAD_X + (width - PAD_X * 2 - rowW) / 2
    group.forEach((node, index) => {
      pos[node.id] = { x: startX + index * (CARD_W + GAP_X), y: PAD_Y + layer * (CARD_H + GAP_Y) }
    })
  })
  return { pos, width, height }
}
