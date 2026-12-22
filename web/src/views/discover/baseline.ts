// 上次扫描基线：只存在浏览器本地（localStorage），只存端口号与服务 id+名，
// 不含任何凭据、不上报。存不进去（隐私模式 / 存储被禁用）时如实返回 false，
// 由调用方显示「基线未保存」，而不是假装对比成功。
import type { Baseline, BaselineService, ListeningPort, PortDiff, Service } from './types'
import { foundServices, listeningPorts, uniqByPort } from './derive'

/** 存储键；带 v1 便于以后换形状时并存而不是读坏旧数据。 */
export const BASE_KEY = 'kore.discover.baseline.v1'

/** 有界上限：基线不得随端口数无限增长。 */
const MAX_PORTS = 400
const MAX_SERVICES = 100

/** 读上次基线；没有 / 损坏 / 存储不可用一律返回 null（= 首次记录）。 */
export function readBaseline(): Baseline | null {
  try {
    const raw = window.localStorage.getItem(BASE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Partial<Baseline>
    if (!record.at || !Array.isArray(record.ports)) return null
    return {
      at: String(record.at),
      ports: record.ports.map(Number).filter((n) => Number.isFinite(n)),
      services: Array.isArray(record.services) ? record.services : [],
    }
  } catch {
    return null
  }
}

/** 写本次基线；返回是否真的存进去了。 */
export function writeBaseline(snapshot: Baseline): boolean {
  try {
    window.localStorage.setItem(BASE_KEY, JSON.stringify(snapshot))
    return true
  } catch {
    return false
  }
}

/** 把当前扫描结果压成基线快照（端口去重、排序；服务只留 id + 名）。 */
export function snapshotNow(services: Service[] | null, ports: ListeningPort[] | null): Baseline {
  const portList = uniqByPort(listeningPorts(ports))
    .map((p) => p.port)
    .sort((a, b) => a - b)
    .slice(0, MAX_PORTS)
  const svcList: BaselineService[] = foundServices(services)
    .map((s) => ({ id: s.id, name: s.name || s.id }))
    .slice(0, MAX_SERVICES)
  return { at: new Date().toISOString(), ports: portList, services: svcList }
}

/** 与上次基线对比：新增 / 消失的端口与服务。prev 为 null 时只标记首次。 */
export function computeDiff(prev: Baseline | null, cur: Baseline): PortDiff {
  if (!prev) {
    return {
      first: true,
      at: cur.at,
      newPorts: [],
      gonePorts: [],
      newServices: [],
      goneServices: [],
    }
  }
  const prevPorts = prev.ports
  const prevIds = (prev.services || []).map((s) => s.id)
  const curIds = cur.services.map((s) => s.id)
  return {
    first: false,
    at: prev.at,
    newPorts: cur.ports.filter((p) => !prevPorts.includes(p)),
    gonePorts: prevPorts.filter((p) => !cur.ports.includes(p)),
    newServices: cur.services.filter((s) => !prevIds.includes(s.id)),
    goneServices: (prev.services || []).filter((s) => !curIds.includes(s.id)),
  }
}
