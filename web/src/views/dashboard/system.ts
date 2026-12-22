// 概览数据归一化：把 monitor 插件与内核采样两种来源折成同一个 SystemSnapshot，
// 并派生指标卡 / 插件计数 / 告警计数。纯函数，不碰 DOM、不发请求。
// 字段口径见 types.ts 顶部的契约来源清单；缺数据一律 null（界面显示「未采集」），绝不编 0。
import { formatBytes, formatDuration, formatTime } from '../../utils/format'
import type {
  AlertCounts,
  AlertView,
  DiskRow,
  HistoryRow,
  HistorySeries,
  KernelMetrics,
  MetricData,
  MonitorDisk,
  MonitorNet,
  MonitorSystem,
  NetRow,
  PluginCounts,
  PluginStatus,
  SystemSnapshot,
  Tone,
} from './types'

/** 有限数字才算数据；其余（undefined / null / NaN / 字符串）一律 null。 */
export function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function pctText(value: number | null | undefined): string {
  const n = num(value)
  return n === null ? '—' : `${n.toFixed(1)}%`
}

function loadText(value: number | null | undefined): string {
  const n = num(value)
  return n === null ? '—' : n.toFixed(2)
}

/** 占用率三档：≥90 异常、≥80 注意，其余正常；无数据是「未采集」而不是正常。 */
export function toneOf(pct: number | null): Tone {
  if (pct === null) return 'na'
  if (pct >= 90) return 'fail'
  if (pct >= 80) return 'warn'
  return 'ok'
}

/** 负载要对照核数：> 2×核数异常、> 核数注意；核数未知时只展示读数，不判健康。 */
export function loadTone(load: number | null, cores: number | null): Tone {
  if (load === null || cores === null) return 'na'
  if (load > cores * 2) return 'fail'
  if (load > cores) return 'warn'
  return 'ok'
}

export function sourceLabel(source: SystemSnapshot['source']): string {
  if (source === 'plugin') return '监控插件'
  if (source === 'kernel') return '内核采样'
  return '不可用'
}

export function formatUptime(sec: number | null): string {
  return sec === null ? '—' : formatDuration(sec * 1000)
}

/** 只保留有限值的数组（sparkline 用；表格仍按原始下标对齐）。 */
function finite(values: readonly number[]): number[] {
  return values.filter((v) => Number.isFinite(v))
}

function numberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => (typeof item === 'number' && Number.isFinite(item) ? item : Number.NaN))
}

/** 根分区优先；没有 `/` 就取占用最高的挂载点，再不行取第一个。 */
function rootDisk(disks: MonitorDisk[]): MonitorDisk | null {
  for (const disk of disks) if (disk.mount === '/') return disk
  let worst: MonitorDisk | null = null
  for (const disk of disks) {
    const pct = num(disk.used_percent)
    if (pct === null) continue
    if (worst === null || pct > (num(worst.used_percent) ?? -1)) worst = disk
  }
  return worst ?? disks[0] ?? null
}

function toDiskRows(disks: MonitorDisk[]): DiskRow[] {
  return disks
    .map((disk) => ({
      mount: disk.mount || '未知挂载点',
      usedPercent: num(disk.used_percent),
      usedText: disk.used_human || '—',
      totalText: disk.total_human || '—',
    }))
    .sort((a, b) => {
      if (a.mount === '/' && b.mount !== '/') return -1
      if (b.mount === '/' && a.mount !== '/') return 1
      return (b.usedPercent ?? -1) - (a.usedPercent ?? -1)
    })
}

/** 取累计收发最大的非 loopback 网卡作代表；没有就 null（不冒充 0）。 */
function bestNet(list: MonitorNet[]): NetRow | null {
  let best: MonitorNet | null = null
  let score = -1
  for (const item of list) {
    const name = String(item.name ?? '')
    if (/^lo($|\d)/.test(name)) continue
    const total = (num(item.rx_bytes) ?? 0) + (num(item.tx_bytes) ?? 0)
    if (total > score) {
      score = total
      best = item
    }
  }
  if (best === null) return null
  const rx = num(best.rx_bytes) ?? 0
  const tx = num(best.tx_bytes) ?? 0
  return {
    name: best.name || '—',
    rx,
    tx,
    rxText: best.rx_human || formatBytes(rx),
    txText: best.tx_human || formatBytes(tx),
  }
}

/** monitor.system 成功 → 完整快照（历史曲线随响应带回，零额外请求）。 */
export function snapshotFromPlugin(system: MonitorSystem): SystemSnapshot {
  const disks = Array.isArray(system.disks) ? system.disks : []
  const root = rootDisk(disks)
  const history = system.history
  return {
    source: 'plugin',
    reason: '',
    sampledAt: system.sampled_at ?? '',
    cpuPercent: num(system.cpu?.usage_percent),
    cpuCores: num(system.cpu?.cores),
    memPercent: num(system.memory?.used_percent),
    memUsedText: system.memory?.used_human ?? null,
    memTotalText: system.memory?.total_human ?? null,
    diskPercent: num(root?.used_percent),
    diskMount: root?.mount || '磁盘',
    diskUsedText: root?.used_human ?? null,
    diskTotalText: root?.total_human ?? null,
    load1: num(system.load?.load1),
    load5: num(system.load?.load5),
    load15: num(system.load?.load15),
    uptimeSec: num(system.uptime?.uptime_s),
    diskRows: toDiskRows(disks),
    net: bestNet(Array.isArray(system.network) ? system.network : []),
    history: history
      ? ({
          timestamps: numberArray(history.timestamps),
          cpu: numberArray(history.cpu_percent),
          memory: numberArray(history.memory_percent),
          load1: numberArray(history.load1),
          disk: numberArray(history.disk_percent),
        } satisfies HistorySeries)
      : null,
    warnings: Array.isArray(system.warnings)
      ? system.warnings.filter((warning): warning is string => typeof warning === 'string')
      : [],
  }
}

/**
 * 内核 /api/v1/system/metrics 降级：只映射 metricsBody 真有的字段。
 * 内存占比、核数、逐挂载点与历史曲线内核不给 → null / 空，界面如实标注「需监控插件」。
 */
export function snapshotFromKernel(metrics: KernelMetrics, reason: string): SystemSnapshot {
  const usedKib = num(metrics.disk_used_kib)
  const totalKib = num(metrics.disk_total_kib)
  const percent = usedKib !== null && totalKib !== null && totalKib > 0 ? (usedKib / totalKib) * 100 : null
  const usedText = usedKib === null ? null : formatBytes(usedKib * 1024)
  const totalText = totalKib === null ? null : formatBytes(totalKib * 1024)
  return {
    source: 'kernel',
    reason,
    sampledAt: '',
    cpuPercent: num(metrics.cpu_pct),
    cpuCores: null,
    memPercent: null,
    memUsedText: null,
    memTotalText: null,
    diskPercent: percent,
    diskMount: '状态目录分区',
    diskUsedText: usedText,
    diskTotalText: totalText,
    load1: num(metrics.load1),
    load5: null,
    load15: null,
    uptimeSec: num(metrics.uptime_sec),
    diskRows:
      percent === null
        ? []
        : [{ mount: '状态目录分区', usedPercent: percent, usedText: usedText ?? '—', totalText: totalText ?? '—' }],
    net: null,
    history: null,
    warnings: [],
  }
}

/** 插件汇总：口径与旧概览 pluginCounts（web/app.js:885）一致。 */
export function countPlugins(list: PluginStatus[]): PluginCounts {
  const counts: PluginCounts = {
    total: list.length,
    enabled: 0,
    running: 0,
    idle: 0,
    disabled: 0,
    failed: 0,
    restarts: 0,
    crashes: 0,
  }
  for (const plugin of list) {
    const state = String(plugin.state ?? '')
    const desired = String(plugin.desired ?? (plugin.enabled === true ? 'enabled' : 'disabled'))
    const lazy = String(plugin.lifecycle ?? '') === 'lazy'
    if (desired === 'enabled') counts.enabled++
    else counts.disabled++
    if (state === 'ready' || state === 'running') counts.running++
    else if (state === 'failed') counts.failed++
    else if (state === 'stopped' && desired === 'enabled' && lazy) counts.idle++
    counts.restarts += plugin.restarts ?? 0
    counts.crashes += plugin.crashes ?? 0
  }
  return counts
}

/** 单个插件的状态双通道（色点 + 文字）；detail 进 tooltip / 读屏。不含内部术语。 */
export function pluginRuntimeState(plugin: PluginStatus): { tone: Tone; label: string; detail: string } {
  const state = String(plugin.state ?? '')
  const desired = String(plugin.desired ?? (plugin.enabled === true ? 'enabled' : 'disabled'))
  const lazy = String(plugin.lifecycle ?? '') === 'lazy'
  const restarts = plugin.restarts ?? 0
  const detail = [
    `版本 ${plugin.version || '未知'}`,
    plugin.lifecycle ? `${plugin.lifecycle === 'lazy' ? '按需启动' : plugin.lifecycle === 'oneshot' ? '单次运行' : '常驻'}` : '',
    restarts > 0 ? `累计重启 ${restarts}` : '',
    plugin.crashes ? `崩溃 ${plugin.crashes}` : '',
    state ? `当前状态 ${state}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  if (state === 'failed') return { tone: 'fail', label: '运行失败', detail }
  if (state === 'ready') return { tone: 'ok', label: '运行中', detail }
  if (state === 'starting') return { tone: 'warn', label: '启动中', detail }
  if (state === 'draining') return { tone: 'warn', label: '停止中', detail }
  if (desired !== 'enabled') return { tone: 'na', label: '已停用', detail }
  if (lazy && (state === 'stopped' || state === '')) return { tone: 'na', label: '空闲', detail }
  if (state === 'stopped' || state === '') return { tone: 'na', label: '未运行', detail }
  return { tone: 'na', label: state, detail }
}

const PLUGIN_RANK: Record<string, number> = { fail: 0, warn: 1, ok: 2, na: 3, info: 4 }

/** 异常 / 启动中排在前面，其余按名称。 */
export function sortPlugins(list: PluginStatus[]): PluginStatus[] {
  return [...list].sort((a, b) => {
    const rank = PLUGIN_RANK[pluginRuntimeState(a).tone] - PLUGIN_RANK[pluginRuntimeState(b).tone]
    if (rank !== 0) return rank
    return (a.name || a.id).localeCompare(b.name || b.id)
  })
}

function versionParts(version: string): number[] | null {
  const core = version.trim().replace(/^v/i, '').split(/[-+]/)[0]
  if (!/^\d+(\.\d+)*$/.test(core)) return null
  return core.split('.').map(Number)
}

/** 语义化版本比较：a > b 返回正数，相等 0，无法解析按相等处理。 */
export function compareVersions(a: string, b: string): number {
  const left = versionParts(a)
  const right = versionParts(b)
  if (left === null || right === null) return 0
  const length = Math.max(left.length, right.length)
  for (let i = 0; i < length; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * 是否真的可升级。
 * `update_available` 只是「已装版本与索引版本不一致」的数据对齐，不判方向
 * （internal/core/httpapi/types.go:37-39）；本地版本比索引新时不能提示「更新」。
 */
export function isUpgradable(plugin: PluginStatus): boolean {
  const latest = plugin.latest_version
  return plugin.update_available === true && typeof latest === 'string' && latest !== ''
    ? compareVersions(latest, plugin.version) > 0
    : false
}

/** 告警按 severity 计数（真实取值：critical / warning / info，见 alerts.go:22）。 */
export function countAlerts(list: AlertView[] | null): AlertCounts {
  const counts: AlertCounts = { critical: 0, warning: 0, info: 0 }
  for (const alert of list ?? []) {
    if (alert.severity === 'critical') counts.critical++
    else if (alert.severity === 'warning') counts.warning++
    else counts.info++
  }
  return counts
}

export function severityTone(severity: string): Tone {
  if (severity === 'critical') return 'fail'
  if (severity === 'warning') return 'warn'
  return 'info'
}

function flagOf(history: readonly number[], value: number | null): string {
  const points = finite(history).length
  if (points >= 2) return `近 ${points} 点`
  return value === null ? '未采集' : '当前值'
}

/** 四张指标卡：全部读同一份快照，缺数据写「—」并说明原因，不编 0。 */
export function metricCards(snap: SystemSnapshot): MetricData[] {
  const cores = snap.cpuCores
  const loadMax = Math.max(1, (cores ?? 4) * 2, snap.load1 ?? 0)
  const loadMarks = cores === null ? [] : [(cores / loadMax) * 100, Math.min(100, ((cores * 2) / loadMax) * 100)]
  return [
    {
      id: 'cpu',
      label: 'CPU',
      icon: 'cpu',
      value: snap.cpuPercent === null ? '—' : snap.cpuPercent.toFixed(1),
      unit: snap.cpuPercent === null ? '' : '%',
      tone: toneOf(snap.cpuPercent),
      flag: flagOf(snap.history?.cpu ?? [], snap.cpuPercent),
      foot: cores !== null ? `${cores} 核 · 阈值 80 / 90%` : '核数未知 · 安装监控插件后可见',
      pct: snap.cpuPercent,
      marks: [80, 90],
      max: 100,
      history: finite(snap.history?.cpu ?? []),
      rows: [],
    },
    {
      id: 'memory',
      label: '内存',
      icon: 'memory',
      value: snap.memPercent === null ? '—' : snap.memPercent.toFixed(1),
      unit: snap.memPercent === null ? '' : '%',
      tone: toneOf(snap.memPercent),
      flag: flagOf(snap.history?.memory ?? [], snap.memPercent),
      foot: snap.memTotalText ? `${snap.memUsedText ?? '—'} / ${snap.memTotalText}` : '未采集 · 需监控插件',
      pct: snap.memPercent,
      marks: [80, 90],
      max: 100,
      history: finite(snap.history?.memory ?? []),
      rows: [],
    },
    {
      id: 'disk',
      label: '磁盘',
      icon: 'disk',
      value: snap.diskPercent === null ? '—' : snap.diskPercent.toFixed(1),
      unit: snap.diskPercent === null ? '' : '%',
      tone: toneOf(snap.diskPercent),
      flag: flagOf(snap.history?.disk ?? [], snap.diskPercent),
      foot: snap.diskTotalText
        ? `${snap.diskMount} · ${snap.diskUsedText ?? '—'} / ${snap.diskTotalText}`
        : '未采集',
      pct: snap.diskPercent,
      marks: [80, 90],
      max: 100,
      history: finite(snap.history?.disk ?? []),
      rows: snap.diskRows.slice(0, 3),
    },
    {
      id: 'load',
      label: '负载',
      icon: 'load',
      value: loadText(snap.load1),
      unit: '',
      tone: loadTone(snap.load1, cores),
      flag: '1 分钟',
      foot: cores !== null ? `对照 ${cores} 核 · 5 / 15 分钟 ${loadText(snap.load5)} / ${loadText(snap.load15)}` : '核数未知 · 仅展示读数',
      pct: snap.load1 === null ? null : Math.min(100, (snap.load1 / loadMax) * 100),
      marks: loadMarks,
      max: loadMax,
      history: finite(snap.history?.load1 ?? []),
      rows: [],
    },
  ]
}

/** 历史曲线表格：最新在前，缺失列显示「—」；时间戳按监控插件的毫秒值格式化。 */
export function historyRows(history: HistorySeries | null): HistoryRow[] {
  if (history === null) return []
  const length = Math.max(
    history.timestamps.length,
    history.cpu.length,
    history.memory.length,
    history.load1.length,
    history.disk.length,
  )
  const rows: HistoryRow[] = []
  for (let i = length - 1; i >= 0; i--) {
    const ts = num(history.timestamps[i])
    rows.push({
      time: ts === null ? `第 ${i + 1} 点` : formatTime(ts, { timeOnly: true }),
      cpu: pctText(history.cpu[i]),
      memory: pctText(history.memory[i]),
      load: loadText(history.load1[i]),
      disk: pctText(history.disk[i]),
    })
  }
  return rows
}
