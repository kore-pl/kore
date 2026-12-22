// discover 视图的纯派生逻辑：服务分型、端口归属、容器索引、过滤与增强数据说明。
// 全部来自真实返回，不做二次猜测：匹配不到就是「未识别」，不硬连。
import { hostPortsOf } from './format'
import type {
  ContainerEntry,
  EnrichNotes,
  ListeningPort,
  ProcessListener,
  Service,
} from './types'

/** 服务分组的固定顺序（未知类型进「其他服务」）。 */
export const TYPE_ORDER = ['web', 'db', 'cache', 'mw', 'runtime', 'container', 'system', 'other'] as const

/** 服务类型 → 中文分组名。 */
export const TYPE_LABEL: Record<string, string> = {
  web: 'Web 服务',
  db: '数据库',
  cache: '缓存与消息',
  mw: '搜索与中间件',
  runtime: '语言运行时',
  container: '容器引擎',
  system: '系统工具',
  other: '其他服务',
}

const SERVICE_TYPE: Record<string, string> = {
  nginx: 'web',
  caddy: 'web',
  apache2: 'web',
  httpd: 'web',
  traefik: 'web',
  mysql: 'db',
  mariadb: 'db',
  postgres: 'db',
  mongodb: 'db',
  redis: 'cache',
  memcached: 'cache',
  rabbitmq: 'cache',
  elasticsearch: 'mw',
  php: 'runtime',
  node: 'runtime',
  python3: 'runtime',
  docker: 'container',
  podman: 'container',
  crontab: 'system',
  systemctl: 'system',
  ufw: 'system',
  iptables: 'system',
  'firewall-cmd': 'system',
}

// 进程名 → 服务 id 候选组：mysqld 同时可能是 MySQL 或 MariaDB，只有恰好命中一个才归属。
const PROC_ALIAS: Record<string, string[]> = {
  mysqld: ['mysql', 'mariadb'],
  mariadbd: ['mariadb'],
  'redis-server': ['redis'],
  nginx: ['nginx'],
  caddy: ['caddy'],
  httpd: ['httpd', 'apache2'],
  apache2: ['apache2'],
  postgres: ['postgres'],
  dockerd: ['docker'],
  containerd: ['docker', 'podman'],
  'php-fpm': ['php'],
  memcached: ['memcached'],
  cron: ['crontab'],
  crond: ['crontab'],
}

/** 服务 id → 分组类型。 */
export function typeOf(s: Service): string {
  return SERVICE_TYPE[s.id] || 'other'
}

/** 已检测到的服务（found=true）。 */
export function foundServices(services: Service[] | null): Service[] {
  return (services || []).filter((s) => !!s.found)
}

/** 处于监听状态的端口。 */
export function listeningPorts(ports: ListeningPort[] | null): ListeningPort[] {
  return (ports || []).filter((p) => !!p.listening)
}

/** 按端口去重：同一端口 IPv4 / IPv6 各一条 listener，列表里只算一个。 */
export function uniqByPort(ports: ListeningPort[]): ListeningPort[] {
  const seen = new Set<number>()
  const out: ListeningPort[] = []
  for (const p of ports || []) {
    if (!p || seen.has(p.port)) continue
    seen.add(p.port)
    out.push(p)
  }
  return out
}

/** 端口的进程名；后端为 null（非 root 看不到别的 uid）时返回空串。 */
export function procNameOf(p?: ListeningPort | null): string {
  return p?.process ? String(p.process) : ''
}

/** 端口 → PID：来自 process.ports 的 listeners，同一端口取第一个有效 pid。 */
export function pidOf(listeners: ProcessListener[] | null, port: number): number {
  if (!listeners) return 0
  for (const listener of listeners) {
    if (listener && listener.port === port && listener.pid) return listener.pid
  }
  return 0
}

/** 容器 → 宿主端口索引；容器插件不可用返回 null。 */
export function containerIndex(list: ContainerEntry[] | null): Record<number, ContainerEntry> | null {
  if (!list) return null
  const index: Record<number, ContainerEntry> = {}
  for (const entry of list) {
    for (const port of hostPortsOf(entry?.ports)) {
      if (!index[port]) index[port] = entry
    }
  }
  return index
}

/** 端口归属到哪个已知服务：先按端口（优先运行中），再按进程名候选组唯一命中。 */
export function serviceOfPort(
  services: Service[],
  port: number,
  procName: string,
): Service | null {
  const list = foundServices(services)
  let candidate: Service | null = null
  for (const s of list) {
    if (s.port !== port) continue
    if (s.running) return s
    if (!candidate) candidate = s
  }
  if (candidate) return candidate

  const ids = PROC_ALIAS[String(procName || '').toLowerCase()]
  if (!ids) return null
  const hits: Service[] = []
  for (const s of list) {
    if (ids.includes(s.id)) hits.push(s)
  }
  return hits.length === 1 ? hits[0] : null
}

/** 某服务对应的全部监听端口。 */
export function portsOfService(
  services: Service[],
  ports: ListeningPort[],
  target: Service,
): ListeningPort[] {
  const out: ListeningPort[] = []
  for (const p of uniqByPort(listeningPorts(ports))) {
    if (serviceOfPort(services, p.port, procNameOf(p)) === target) out.push(p)
  }
  return out
}

/** 归属列的人话：已知服务名 → 进程名 → 空串。 */
export function ownerLabel(services: Service[], port: number, procName: string): string {
  const s = serviceOfPort(services, port, procName)
  if (s) return s.name || s.id
  if (procName) return `进程 ${procName}`
  return ''
}

/** 端口过滤：端口号 / 进程名 / 地址 / 归属 / PID / 容器名 任一包含关键词即命中。 */
export function matchPort(
  p: ListeningPort,
  query: string,
  ctx: { services: Service[]; listeners: ProcessListener[] | null; byPort: Record<number, ContainerEntry> | null },
): boolean {
  if (!query) return true
  const pid = pidOf(ctx.listeners, p.port)
  const container = ctx.byPort?.[p.port] ?? null
  const hay = [
    String(p.port),
    String(p.process || ''),
    String(p.addr || ''),
    ownerLabel(ctx.services, p.port, procNameOf(p)),
    pid ? String(pid) : '',
    container ? container.name || '' : '',
  ]
    .join(' ')
    .toLowerCase()
  return hay.includes(query)
}

/** 需要补运行时长的 PID：归属到已知服务的端口优先，最多 max 个。 */
export function ownerPids(
  services: Service[],
  ports: ListeningPort[],
  listeners: ProcessListener[] | null,
  max: number,
): number[] {
  const all = uniqByPort(listeningPorts(ports))
  const owned = all.filter((p) => !!serviceOfPort(services, p.port, procNameOf(p)))
  const rest = all.filter((p) => !serviceOfPort(services, p.port, procNameOf(p)))
  const seen = new Set<number>()
  const out: number[] = []
  for (const p of [...owned, ...rest]) {
    const pid = pidOf(listeners, p.port)
    if (pid && !seen.has(pid)) {
      seen.add(pid)
      out.push(pid)
    }
    if (out.length >= max) break
  }
  return out
}

/** 增强数据来源说明：如实写「装了 / 没装」，不装作全部都有。 */
export function enrichmentNote(notes: EnrichNotes): string {
  const missing: string[] = []
  if (notes.processPorts === 'missing' || notes.processList === 'missing') missing.push('进程（process）')
  if (notes.containers === 'missing') missing.push('容器（container）')
  if (missing.length === 0) {
    return '端口 → 进程 / 资源来自 process 插件，容器归属来自 container 插件（只读调用）。'
  }
  return `没装 ${missing.join(' / ')} 插件，所以对应列显示为「—」；装上之后本页自动补全，不需要重新配置。`
}
