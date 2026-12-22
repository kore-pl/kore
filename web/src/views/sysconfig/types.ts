// 系统设置视图的数据形状：逐项对照 kore-plugin-sysconfig 的
// internal/sysconfig/types.go 结果结构，字段名与 JSON tag 一致。
// 不臆造字段：Go 侧 omitempty 的字段标 ?；Go 的 nil slice 会序列化成 null，故数组标 | null。

/** 主机身份信息（HostInfo）。 */
export interface HostInfo {
  hostname: string
  os_name: string
  os_id: string
  os_version: string
  kernel: string
  arch: string
  uptime_s: number
  boot_time: string
}

/** 处理器信息（CPUInfo）。 */
export interface CPUInfo {
  model: string
  cores: number
  physical_cores: number
  mhz: number
}

/** 内存与 Swap 汇总（MemoryInfo）。 */
export interface MemoryInfo {
  total_bytes: number
  available_bytes: number
  used_bytes: number
  used_percent: number
  swap_total_bytes: number
  swap_used_bytes: number
  swap_used_percent: number
}

/** 单个分区 / 挂载点的用量（DiskUsage；stats_available=false 时字节字段无意义）。 */
export interface DiskUsage {
  device: string
  mount_point: string
  fstype: string
  total_bytes: number
  used_bytes: number
  available_bytes: number
  used_percent: number
  read_only: boolean
  mount_options: string[] | null
  stats_available: boolean
}

/** 系统负载（LoadInfo）。 */
export interface LoadInfo {
  load1: number
  load5: number
  load15: number
  running_procs: number
  total_procs: number
  load_percent: number
}

/** sysconfig.overview 的结果（Overview）。 */
export interface Overview {
  host: HostInfo
  cpu: CPUInfo
  memory: MemoryInfo
  disks: DiskUsage[] | null
  load: LoadInfo
  collected_at: string
}

/** 只读结果里共有的写能力声明（HostnameResult 等的 Writable / BlockedReason）。 */
export interface WriteAvailability {
  writable: boolean
  blocked_reason?: string
}

/** hostname.get 的结果（HostnameResult）。 */
export interface HostnameResult extends WriteAvailability {
  hostname: string
  fqdn: string
}

/** timezone.get 的结果（TimezoneResult；ntp_synchronized 是三态字符串）。 */
export interface TimezoneResult extends WriteAvailability {
  timezone: string
  local_time: string
  utc_offset: string
  ntp_synchronized: string
  ntp_service: string
  timezones: string[] | null
}

/** 一个 swap 设备 / 文件（SwapEntry）。 */
export interface SwapEntry {
  path: string
  type: string
  size_bytes: number
  used_bytes: number
  priority: number
}

/** swap.get 的结果（SwapResult；swappiness 读不到时为 -1）。 */
export interface SwapResult extends WriteAvailability {
  entries: SwapEntry[] | null
  total_bytes: number
  used_bytes: number
  swappiness: number
  max_file_bytes: number
  data_root: string
}

/** /etc/hosts 的一行条目（HostsEntry）。 */
export interface HostsEntry {
  line: number
  ip: string
  hostnames: string[] | null
  comment: string
  managed: boolean
}

/** hosts.get 的结果（HostsResult；raw 限长，truncated 表示被截断）。 */
export interface HostsResult extends WriteAvailability {
  entries: HostsEntry[] | null
  total: number
  managed_count: number
  raw: string
  truncated: boolean
  path: string
}

/** 一个内核参数（SysctlParam）。 */
export interface SysctlParam {
  key: string
  value: string
  writable: boolean
  persist_path?: string
  description: string
}

/** sysctl.get 的结果（SysctlResult）。 */
export interface SysctlResult extends WriteAvailability {
  params: SysctlParam[] | null
  allowlist: string[] | null
  persist_dir: string
}

/** 未挂载的块设备候选（DiskCandidate）。 */
export interface DiskCandidate {
  device: string
  size_bytes: number
  fstype: string
}

/** disk.list 的结果（DiskListResult；mounts 与 overview.disks 同形状）。 */
export interface DiskListResult extends WriteAvailability {
  mounts: DiskUsage[] | null
  candidates: DiskCandidate[] | null
  fstab_path: string
}

/** 单个方法的可用性声明（MethodCapability）。 */
export interface MethodCapability {
  method: string
  effect: string
  available: boolean
  reason?: string
}

/** 一条阻塞写能力的缺口（Blocker；字段是插件给出的结构化事实）。 */
export interface Blocker {
  kind: string
  need: string
  why: string
  next_step: string
}

/** sysconfig.capabilities 的结果（Capabilities）。 */
export interface Capabilities {
  plugin_id: string
  version: string
  root: boolean
  methods: MethodCapability[] | null
  blockers: Blocker[] | null
}

/** 写操作成功回执（writeReceipt；observed 的键随方法而定）。 */
export interface WriteReceipt {
  method: string
  applied: boolean
  observed: Record<string, string>
  output?: string
}

/** swap.set 的请求参数（action=create 时用 size_mb / path；enable/disable/remove 用 path）。 */
export interface SwapWriteParams {
  action: 'create' | 'enable' | 'disable' | 'remove'
  size_mb?: number
  path?: string
  persist?: boolean
}

/** hosts.set 的条目参数（内核 hosts.lines.v1：不含行内注释）。 */
export interface HostsWriteEntry {
  ip: string
  hostnames: string[]
}

/** sysctl.persist 的参数项。 */
export interface SysctlWriteItem {
  key: string
  value: string
}

/** disk.mount 的请求参数（persist=true 时必须给受支持的 fstype）。 */
export interface MountWriteParams {
  device: string
  mount_point: string
  persist?: boolean
  fstype?: string
  options?: string
}

/** 各分区共用的外部输入：写能力矩阵与外部刷新信号。 */
export interface SectionProps {
  caps: Capabilities | null
  generation: number
}
