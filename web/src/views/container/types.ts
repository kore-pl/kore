// 容器视图的类型：逐项对照 kore-plugin-container/internal/containerop 的 Go struct。
// 真源：types.go（list/images/inspect/logs/health/stats/update/action）、engine.go（EngineInfo/
// EngineUpgrade/EngineActionResult）、engine_install.go（EngineInstallPlan/Result）、exec.go、
// maintenance.go（DiskUsageResult/BackupResult/BackupEntry/RestoreResult/RotateResult/UndoResult）。

/** GET /api/v1/plugins 的单插件视图（内核 httpapi.PluginStatus 的子集）。 */
export interface InstalledPlugin {
  id: string
  name?: string
  version?: string
  enabled: boolean
  state?: string
  desired?: string
}

/** 插件在本机的可用状态。 */
export type PluginAvailability = 'unknown' | 'ready' | 'disabled' | 'missing'

/** container.list 的单条容器（types.go ContainerEntry）。 */
export interface ContainerEntry {
  id: string
  name: string
  image: string
  state: string
  status: string
  ports: string
  created: string
  running_for: string
  protected: boolean
}

/** container.list 的结果（types.go ListResult）。 */
export interface ContainerListResult {
  containers: ContainerEntry[]
  count: number
  all: boolean
}

/** container.images 的单条镜像（types.go ImageEntry）。 */
export interface ImageEntry {
  id: string
  repository: string
  tag: string
  size: string
  created: string
  dangling: boolean
}

/** container.images 的结果（types.go ImagesResult）。 */
export interface ImagesResult {
  images: ImageEntry[]
  count: number
}

/** container.pull 的结果（types.go PullResult）。 */
export interface PullResult {
  ref: string
  ok: boolean
  message: string
  truncated: boolean
}

/** container.rmi 的结果（types.go ImageRemoveResult）。 */
export interface ImageRemoveResult {
  ref: string
  ok: boolean
  force: boolean
}

/** container.update 的结果（types.go UpdateResult）。 */
export interface UpdateResult {
  id: string
  ok: boolean
  memory_bytes?: number
  cpus?: number
}

/** container.health 的结果（types.go HealthResult）。 */
export interface HealthResult {
  id: string
  status: string
  health: string
  running: boolean
  restart_count: number
  started_at: string
}

/** container.inspect 的 state 子结构（types.go InspectState）。 */
export interface InspectState {
  status: string
  running: boolean
  started_at: string
  restart_count: number
}

/** container.inspect 的 config 子结构；env 已脱敏（types.go InspectConfig）。 */
export interface InspectConfig {
  env: string[]
  cmd: string[]
  labels: Record<string, string>
}

/** 一条端口映射（types.go InspectPort）。 */
export interface InspectPort {
  container_port: string
  protocol: string
  host_ip: string
  host_port: string
}

/** container.inspect 的 network 子结构（types.go InspectNetwork）。 */
export interface InspectNetwork {
  ip: string
  ports: InspectPort[]
}

/** 一条挂载记录（types.go InspectMount）。 */
export interface InspectMount {
  type: string
  source: string
  destination: string
  mode: string
  rw: boolean
}

/** 容器资源限额（types.go InspectResources）。 */
export interface InspectResources {
  memory_limit: number
  cpu_quota: number
  restart_policy: string
}

/** container.inspect 的结果（types.go InspectResult）。 */
export interface InspectResult {
  id: string
  name: string
  image: string
  state: InspectState
  config: InspectConfig
  network: InspectNetwork
  mounts: InspectMount[]
  resources: InspectResources
  health: string
}

/** container.logs 的结果（types.go LogsResult）。 */
export interface LogsResult {
  id: string
  lines: string[]
  truncated: boolean
}

/** start/stop/restart 的结果（types.go ActionResult）。 */
export interface ActionResult {
  id: string
  action: string
  ok: boolean
  state: string
}

/** container.stats 的内存子结构（types.go MemoryStats）。 */
export interface MemoryStats {
  usage: number
  limit: number
  percent: number
}

/** container.stats 的网络子结构（types.go NetStats）。 */
export interface NetStats {
  input: number
  output: number
}

/** container.stats 的块设备子结构（types.go BlockStats）。 */
export interface BlockStats {
  read: number
  write: number
}

/** container.stats 的结果（types.go StatsResult）。 */
export interface StatsResult {
  id: string
  name: string
  cpu_percent: number
  memory: MemoryStats
  network: NetStats
  block: BlockStats
  pids: number
}

/** container.exec 的结果（exec.go execResult）。 */
export interface ExecResult {
  schema: string
  id: string
  cmd: string[]
  exit_code: number
  timed_out: boolean
  stdout: string
  stderr: string
  stdout_truncated: boolean
  stderr_truncated: boolean
  timeout_clamped: boolean
  duration_ms: number
}

/** container.engine 的结果（engine.go EngineInfo）。 */
export interface EngineInfo {
  available: boolean
  cli_version: string
  engine_version: string
  api_version: string
  os: string
  arch: string
  storage_driver: string
  cgroup_version: string
  rootless: boolean
  unit: string
  active: boolean
  enabled: boolean
  config_path: string
  containers: number
  images: number
  install_hint?: string
  hint?: string
  error_code?: string
}

/** container.engine.upgrade 的结果（engine.go EngineUpgrade）。 */
export interface EngineUpgrade {
  manager: string
  package: string
  installed: string
  candidate: string
  upgradable: boolean
  commands: string[]
  executed: boolean
  hint: string
}

/** container.engine.start/stop/restart 的结果（engine.go EngineActionResult）。 */
export interface EngineActionResult {
  unit: string
  action: string
  ok: boolean
  active: boolean
  enabled: boolean
  engine_version: string
  hint?: string
}

/** container.engine.install 的只读预览（engine_install.go EngineInstallPlan）。 */
export interface EngineInstallPlan {
  package: string
  os_version?: string
  package_manager: string
  supported: boolean
  installed: boolean
  current_version?: string
  update_action?: string
  install_action?: string
  remove_action?: string
  commands: string[]
  risk: string
  blocked_reason?: string
  probe_error?: string
  hint?: string
}

/** container.engine.install 的真实执行结果（engine_install.go EngineInstallResult）。 */
export interface EngineInstallResult {
  package: string
  package_manager: string
  executed: boolean
  exit_code: number
  version_before?: string
  version_after?: string
  verified: boolean
  hint?: string
}

/** container.diskUsage 的一行（maintenance.go DiskUsageEntry）。 */
export interface DiskUsageEntry {
  type: string
  total: number
  active: number
  size: string
  reclaimable: string
}

/** container.diskUsage 的结果（maintenance.go DiskUsageResult）。 */
export interface DiskUsageResult {
  entries: DiskUsageEntry[]
  checked_at: string
  hint?: string
}

/** container.backup 的结果（maintenance.go BackupResult）。 */
export interface BackupResult {
  kind: string
  ref: string
  path: string
  bytes: number
  command: string
  created_at: string
  note?: string
  hint?: string
}

/** container.backups 的一条历史备份（maintenance.go BackupEntry；结果直接是数组）。 */
export interface BackupEntry {
  kind: string
  file: string
  bytes: number
  created_at: string
}

/** container.restore 的结果（maintenance.go RestoreResult）。 */
export interface RestoreResult {
  kind: string
  ref?: string
  file: string
  command: string
  ok: boolean
  overwrite: boolean
  loaded_refs?: string[]
  note?: string
  hint?: string
}

/** 一次可回滚的文件移动（maintenance.go BackupMove）。 */
export interface BackupMove {
  from: string
  to: string
}

/** container.backup.rotate 的单个类型结果（maintenance.go RotateKindResult）。 */
export interface RotateKindResult {
  kind: string
  keep: number
  kept: number
  rotation_id?: string
  quarantine_dir?: string
  moved: BackupMove[]
}

/** container.backup.rotate 的结果（maintenance.go RotateResult）。 */
export interface RotateResult {
  checked_at: string
  results: RotateKindResult[]
}

/** container.backup.rotate.undo 的结果（maintenance.go UndoResult）。 */
export interface UndoResult {
  rotation_id: string
  restored: BackupMove[]
  skipped: string[]
}
