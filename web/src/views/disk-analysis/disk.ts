// 磁盘分析的数据契约与纯函数（无 DOM）：
// 端点 GET /api/v1/system/disk-usage?category=<枚举> 逐项对照
// kore/internal/core/httpapi/handlers_disk.go 的 diskUsageBody / diskDirUsage / diskBigFile / diskCleanAdvice。
// 类别枚举与后端 diskCategoryValid 一一对应；前端只传枚举，绝不传路径。
import { formatBytes } from '../../utils/format'

export const DISK_API = '/api/v1/system/disk-usage'

export interface DiskCategory {
  key: string
  label: string
}

/** 与 Go diskCategoryValid 的六个取值一一对应（顺序按界面习惯）。 */
export const CATEGORIES: DiskCategory[] = [
  { key: 'logs', label: '日志' },
  { key: 'backups', label: '备份' },
  { key: 'plugins', label: '插件数据' },
  { key: 'sites', label: '站点目录' },
  { key: 'temp', label: '临时文件' },
  { key: 'system', label: '系统分区' },
]

export interface DiskDirUsage {
  name: string
  bytes: number
  files: number
}

export interface DiskBigFile {
  path: string
  bytes: number
  mod_time: string
}

export interface DiskCleanAdvice {
  kind: string
  title: string
  reason: string
  route: string
  bytes: number
}

/** handlers_disk.go:65 diskUsageBody（显式 DTO）。 */
export interface DiskUsageBody {
  category: string
  root: string
  total_bytes: number
  dirs: DiskDirUsage[]
  top_files: DiskBigFile[]
  advice: DiskCleanAdvice[]
  scanned: number
  truncated: boolean
  note?: string
}

/** 类别 key → 中文标签（未知 key 原样返回，不编造）。 */
export function labelOf(key: string): string {
  return CATEGORIES.find((c) => c.key === key)?.label ?? key
}

/** 占位色板：只用语义令牌，不硬编码 hex（深浅主题自动切换）。 */
export const SLICE_COLORS = [
  'var(--kore-info)',
  'var(--kore-success)',
  'var(--kore-warning)',
  'var(--kore-danger)',
  'var(--kore-term-magenta)',
  'var(--kore-term-cyan)',
  'var(--kore-text-2)',
  'var(--kore-text-3)',
] as const

export function sliceColor(index: number): string {
  return SLICE_COLORS[index % SLICE_COLORS.length]
}

/** 极坐标 → 直角坐标（0° 指向 12 点方向）。 */
function polar(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const a = ((angleDeg - 90) * Math.PI) / 180
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }
}

/** 以弧长描述一段圆环路径（与旧实现同一几何：起止按周长折算成角度）。 */
export function describeArc(cx: number, cy: number, r: number, startLen: number, endLen: number): string {
  const circumference = 2 * Math.PI * r
  const startDeg = (startLen / circumference) * 360
  let endDeg = (endLen / circumference) * 360
  if (endDeg - startDeg < 0.6) endDeg = startDeg + 0.6 // 极小扇区也保证可见
  const a = polar(cx, cy, r, endDeg)
  const b = polar(cx, cy, r, startDeg)
  const large = endDeg - startDeg > 180 ? 1 : 0
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${r} ${r} 0 ${large} 0 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`
}

/** 扇区读数文案：名称 + 体量 + 占比（数值与单位齐全，G-32 §13-11）。 */
export function sliceLabel(dir: DiskDirUsage, total: number, fmtBytes: (v: number) => string): string {
  const pct = total > 0 ? ((dir.bytes / total) * 100).toFixed(1) : '0.0'
  return `${dir.name}：${fmtBytes(dir.bytes)} · ${pct}%`
}

/** 字节格式化：复用共享 utils/format 的同一实现，不复制一份单位表。 */
export function fmtSize(bytes: number | null | undefined): string {
  return formatBytes(bytes)
}
