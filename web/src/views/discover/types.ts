// discover 视图的数据类型：字段名与 kore-plugin-discover 的 JSON tag 一一对应
// （internal/probe/types.go、credentials.go），增强数据来自 process / container 插件。
// 不臆造字段：插件没给的键一律 optional，界面显示「—」而不是编一个值。

/** discover.services 的单条服务（probe.Service）。 */
export interface Service {
  id: string
  name: string
  found: boolean
  bin?: string
  client_version?: string
  server_version?: string
  /** server = 连上服务端查到的版本；client = 只有二进制版本；unknown = 都没有。 */
  version_source: 'server' | 'client' | 'unknown' | string
  version_hint?: string
  config_dir?: string
  running: boolean
  running_hint?: string
  port: number
  source?: string
  install_hint?: string
}

/** discover.ports 的单条监听套接字（probe.ListeningPort）。 */
export interface ListeningPort {
  port: number
  addr: string
  family: string
  listening: boolean
  /** 非 root 只能看到同 uid 进程的 socket，此时后端给 null。 */
  process: string | null
}

/** discover.summary 的建议项（probe.Suggestion）。 */
export interface Suggestion {
  plugin: string
  reason: string
}

/** discover.summary 的结果（probe.Summary）。 */
export interface Summary {
  ready: boolean
  web_server: string
  db: string
  conclusion: string
  suggestions: Suggestion[]
}

/** discover.config.get 的单条凭据声明（probe.CredentialRequirement，不含凭据值）。 */
export interface CredentialRequirement {
  id: string
  label: string
  env_var: string
  services: string[]
  purpose: string
  required: boolean
  status: 'configured' | 'missing' | string
  fill_hint: string
}

/** discover.config.get 的结果（probe.ConfigGetResult）。 */
export interface ConfigGetResult {
  plugin: string
  persisted: boolean
  credential_requirements: CredentialRequirement[]
  transport: string
  hint: string
}

/** process.ports 的监听归属（procfs.PortListener）。 */
export interface ProcessListener {
  pid: number
  name: string
  protocol: string
  address: string
  port: number
  inode: number
}

/** process.list 的单条进程（procfs.ProcessEntry，只取本页用到的字段）。 */
export interface ProcessEntry {
  pid: number
  name: string
  state: string
  user: string
  rss_kib: number
  cpu_pct: number
}

/** process.detail 的结果（只取本页用到的字段）。 */
export interface ProcessDetail {
  pid: number
  name: string
  started_at: string
  elapsed_s: number
  exe: string
  cwd: string
  status?: { threads?: number; vm_rss_kib?: number }
}

/** container.list 的单条容器（containerop.ContainerEntry）。 */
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

/** GET /api/v1/plugins 的单条已装插件（只用版本与更新字段）。 */
export interface InstalledPlugin {
  id: string
  name?: string
  version?: string
  latest_version?: string
  update_available?: boolean
  methods?: string[]
}

/** 扫描基线里的服务指纹（只存 id + 名，不含任何凭据）。 */
export interface BaselineService {
  id: string
  name: string
}

/** 存在浏览器本地的上次扫描基线。 */
export interface Baseline {
  at: string
  ports: number[]
  services: BaselineService[]
}

/** 与上次扫描的差异；first=true 表示这是第一次记录基线。 */
export interface PortDiff {
  first: boolean
  at: string
  newPorts: number[]
  gonePorts: number[]
  newServices: BaselineService[]
  goneServices: BaselineService[]
}

/** 增强数据的降级备注：ok / missing（没装或没权限）/ error。 */
export interface EnrichNotes {
  processPorts: string
  processList: string
  containers: string
}

/** 来自 process / container 插件的只读增强数据。 */
export interface EnrichData {
  listeners: ProcessListener[] | null
  procs: Record<number, ProcessEntry> | null
  containers: ContainerEntry[] | null
  byPort: Record<number, ContainerEntry> | null
  details: Record<number, ProcessDetail>
  notes: EnrichNotes
}
