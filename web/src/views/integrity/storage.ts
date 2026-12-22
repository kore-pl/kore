// 本页前端态的持久化（localStorage）：扫描明细、已接受标记、基线扫描路径。
// 只存本浏览器可见的辅助数据，不碰运行态文件（G-29 / G-31），也不存任何凭据。
// 隐私模式 / 存储被禁用时读写都失败：调用方按「仅本页内存态」降级并如实提示。
import type { AckMap, HistoryRun, RootMap } from './types'

export const LS_HISTORY = 'kore.integrity.history.v1'
export const LS_ACKS = 'kore.integrity.acks.v1'
export const LS_ROOTS = 'kore.integrity.roots.v1'

/** 扫描明细保留的扫描次数上限。 */
export const HISTORY_RUNS = 20
/** 单次扫描保留的明细行上限。 */
export const HISTORY_ROWS = 300
/** 已接受标记的条数上限。 */
export const ACK_LIMIT = 400
/** 基线 → 扫描路径映射的条数上限。 */
export const ROOT_LIMIT = 20

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const value: unknown = JSON.parse(raw)
    return value === null || value === undefined ? fallback : (value as T)
  } catch {
    return fallback
  }
}

function writeJSON(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function isRun(value: unknown): value is HistoryRun {
  if (value === null || typeof value !== 'object') return false
  const run = value as Partial<HistoryRun>
  return typeof run.at === 'string' && run.at.length > 0 && Array.isArray(run.rows)
}

/** 读取本页保存的扫描明细（损坏项逐条丢弃，不整页崩）。 */
export function loadHistory(): HistoryRun[] {
  const list = readJSON<unknown>(LS_HISTORY, [])
  return Array.isArray(list) ? list.filter(isRun) : []
}

/** 保存扫描明细；返回 false 表示浏览器不允许存储。 */
export function saveHistory(list: HistoryRun[]): boolean {
  return writeJSON(LS_HISTORY, list.slice(0, HISTORY_RUNS))
}

/** 读取已接受标记。 */
export function loadAcks(): AckMap {
  const map = readJSON<unknown>(LS_ACKS, {})
  return map !== null && typeof map === 'object' ? (map as AckMap) : {}
}

/** 保存已接受标记（超出上限时按时间裁掉最旧的）。 */
export function saveAcks(map: AckMap): boolean {
  const keys = Object.keys(map)
  if (keys.length > ACK_LIMIT) {
    keys
      .sort((a, b) => String(map[a]?.at || '').localeCompare(String(map[b]?.at || '')))
      .slice(0, keys.length - ACK_LIMIT)
      .forEach((key) => delete map[key])
  }
  return writeJSON(LS_ACKS, map)
}

/** 读取基线 id → 扫描路径。 */
export function loadRoots(): RootMap {
  const map = readJSON<unknown>(LS_ROOTS, {})
  return map !== null && typeof map === 'object' ? (map as RootMap) : {}
}

/** 记住某个基线的扫描路径（最多 20 个基线、每个 64 条路径）。 */
export function saveRoots(map: RootMap): boolean {
  const keys = Object.keys(map)
  if (keys.length > ROOT_LIMIT) keys.slice(0, keys.length - ROOT_LIMIT).forEach((key) => delete map[key])
  return writeJSON(LS_ROOTS, map)
}
