// Redis 视图的 API 适配与纯函数：
// - invoke 封装：只用共享 client（invoke 会拼成 /api/v1/invoke/<id>/<id>.<method>），不直接 fetch；
// - 数字 / 字节 / TTL / 时长格式化；
// - 后端错误原文 → 白话「怎么办」；
// - discover.services 结果归一与实例选取。
// 契约来源：kore-plugin-redis/internal/redisop/*、kore-plugin-discover/internal/probe/types.go。
import { apiGet, invoke, toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import type { DiscoveredService, InstalledPlugin, PluginAvailability } from './types'

/** Redis 插件 id（invoke 的插件段）。 */
export const REDIS_PLUGIN = 'redis'
/** 服务发现插件 id。 */
export const DISCOVER_PLUGIN = 'discover'

/** 调 redis 插件方法；method 不带插件前缀（invoke 补成 redis.<method>）。 */
export function invokeRedis<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  return invoke<T>(REDIS_PLUGIN, method, params)
}

/** 调 discover 插件的本机服务探测（只读，不装不改）。 */
export function invokeDiscoverServices(): Promise<DiscoveredService[]> {
  return invoke<DiscoveredService[]>(DISCOVER_PLUGIN, 'services', {})
}

/** 读已登记插件清单（插件缺失 / 未启用时视图给可操作空态）。 */
export async function fetchPlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<{ plugins?: InstalledPlugin[] }>('/api/v1/plugins')
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 按插件 id 判定可用性。 */
export function availabilityOf(plugins: InstalledPlugin[], id: string): PluginAvailability {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** 错误 → 可读文案（保留后端 code + message 原文，不改写成「未知错误」）。 */
export function errText(err: unknown): string {
  if (typeof err === 'string') return err
  const api = toApiError(err)
  return api.code && !api.message.startsWith(api.code) ? `${api.code}：${api.message}` : api.message
}

/** 错误对象（需要拆 code / hint 时用）。 */
export function asApiError(err: unknown): ApiError {
  return toApiError(err)
}

/** 千分位整数；非有限数给「—」。 */
export function fmtInt(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—'
}

/** 运行时长：天 / 小时 / 分。 */
export function fmtUptime(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '—'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d) return `${d} 天 ${h} 小时`
  return h ? `${h} 小时 ${m} 分` : `${m} 分`
}

/** TTL：-1 永不过期，-2 键不存在，其余按秒/分/小时/天。 */
export function fmtTTL(sec: number | null | undefined): string {
  if (sec === -1) return '永不过期'
  if (sec === -2) return '已不存在'
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '—'
  if (sec < 60) return `${sec} 秒`
  if (sec < 3600) return `${Math.floor(sec / 60)} 分`
  if (sec < 86400) return `${Math.floor(sec / 3600)} 小时`
  return `${Math.floor(sec / 86400)} 天`
}

/** 字节数：B/KB/MB/GB/TB。 */
export function fmtBytes(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = n
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${unit ? value.toFixed(value < 10 ? 2 : 1) : String(value)} ${units[unit]}`
}

/** 微秒时长（慢查询）。 */
export function fmtDurUS(us: number | null | undefined): string {
  if (typeof us !== 'number' || !Number.isFinite(us) || us < 0) return '—'
  if (us < 1000) return `${us} µs`
  if (us < 1_000_000) return `${(us / 1000).toFixed(us < 10_000 ? 2 : 1)} ms`
  return `${(us / 1_000_000).toFixed(2)} s`
}

/** unix 秒 → 本地日期时间；非正数给「—」。 */
export function fmtClock(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '—'
  const d = new Date(sec * 1000)
  return `${d.toLocaleDateString('zh-CN')} ${d.toLocaleTimeString('zh-CN', { hour12: false })}`
}

/** unix 秒 → 「N 秒/分/天前」。 */
export function fmtAgo(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '—'
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - sec)
  if (diff < 90) return `${diff} 秒前`
  if (diff < 90_000) return `${Math.floor(diff / 60)} 分前`
  return `${Math.floor(diff / 86400)} 天前`
}

/** 版本串只留语义版本段（去掉 -rc / ~ / + 后缀）。 */
export function shortVersion(version: string | null | undefined): string {
  return String(version ?? '').split(/[-~+]/)[0]
}

/** 服务监听端口；缺省 6379。 */
export function svcPort(svc: DiscoveredService | null): number {
  return svc?.port ? svc.port : 6379
}

/**
 * 归一版本来源（与旧 db/redis 同一口径）：
 * 0.2.0 起用 client_version / server_version / version_source；0.1.0 只有 version。
 * 旧字段按客户端版本归一，绝不当服务端；运行中但没版本时降级为 client（空版本）。
 */
export function normalizeService(svc: DiscoveredService | null): DiscoveredService | null {
  if (!svc) return null
  if (!svc.version_source) {
    if (svc.version || svc.client_version) {
      return { ...svc, client_version: svc.client_version ?? svc.version, version_source: 'client' }
    }
    if (svc.found && svc.running) return { ...svc, version_source: 'client' }
    return { ...svc, version_source: 'unknown' }
  }
  return svc
}

/** 从服务清单里挑 Redis：优先真实服务端版本，其次运行中的条目，否则 null。 */
export function pickService(list: DiscoveredService[] | null | undefined): DiscoveredService | null {
  const candidates = (list ?? []).map(normalizeService).filter((svc): svc is DiscoveredService => !!svc && svc.id === 'redis')
  const server = candidates.find((svc) => svc.version_source === 'server')
  if (server) return server
  return candidates.find((svc) => svc.found && svc.running) ?? null
}

/** 汇总 INFO keyspace 各库键数（分页的「共 N 个键」用它，而不是 SCAN 返回的 scanned）。 */
export function keyspaceTotal(info: { keyspace?: Record<string, string> } | null): number {
  const ks = info?.keyspace ?? {}
  let total = 0
  for (const value of Object.values(ks)) {
    const m = /keys=(\d+)/.exec(String(value))
    if (m) total += parseInt(m[1], 10) || 0
  }
  return total
}

/** 连接类错误 → 「怎么办」；NOAUTH 直接给 requirepass 位置。 */
export function hintFor(text: string | null | undefined): string {
  const msg = String(text ?? '')
  if (/NOAUTH|WRONGPASS|AUTH|invalid password|认证/i.test(msg)) {
    return '请确认 Redis 密码，可在 /etc/redis/redis.conf 的 requirepass 查看；Docker 启动的 Redis 看容器命令里的 --requirepass 或 REDIS_PASSWORD 环境变量。'
  }
  if (/refused|连接.*失败|dial tcp/i.test(msg)) {
    return 'Redis 未在目标端口监听：确认服务已启动（systemctl status redis-server），Docker 用 docker ps 核对端口映射。'
  }
  if (/no such host|Name or service not known/i.test(msg)) {
    return '主机名无法解析：本机 Redis 请填 127.0.0.1，远程服务请填可解析的 IP 或域名。'
  }
  return '检查地址、端口和密码，确认 Redis 已启动并允许从本机连接，然后重试。'
}

/** 写操作错误 → 下一步（不展示 E_* 码）。 */
export function redisWriteHint(text: string | null | undefined): string {
  const msg = String(text ?? '')
  if (/READONLY/i.test(msg)) return '当前连到的是只读副本（replica）：请切换到主节点再写'
  if (/NOAUTH|WRONGPASS|NO_PERM|ACL/i.test(msg)) return '当前账号没有写权限：请用有 SET/HSET/RPUSH/SADD/ZADD 权限的账号连接'
  if (/OOM|maxmemory/i.test(msg)) return 'Redis 内存已满（maxmemory）：先扩容或在「服务端配置」里调整淘汰策略'
  if (/E_INVALID|非法|不得为空|超过上限/i.test(msg)) return '键名或值不合法：键名不能为空，元素数与单值字节需在后端上限内'
  return hintFor(msg)
}

/** 服务端配置错误 → 「怎么办」，重点回答「为什么这个参数改不了」。 */
export function cfgHint(text: string | null | undefined): string {
  const msg = String(text ?? '')
  if (/E_UNSUPPORTED/.test(msg) || /redis\.conf|不支持的参数|危险/.test(msg)) {
    return '该参数需改 redis.conf：本页只允许热改 maxmemory / maxmemory_policy / timeout，dir / appendonly / requirepass / save 等必须写配置文件并重启 Redis'
  }
  if (/E_INVALID/.test(msg)) {
    return '值不合法：maxmemory 只接受字节整数或 kb/mb/gb 后缀（0 = 不限制），策略必须是 8 种之一，timeout 必须是非负整数秒（0 = 不断开空闲连接）'
  }
  if (/CONFIG|disabled|rename-command|unknown command/i.test(msg)) {
    return 'Redis 禁用了 CONFIG 命令（rename-command 或 ACL）：请在 redis.conf 里启用 CONFIG，或改用允许 CONFIG 的管理账号'
  }
  return hintFor(msg)
}
