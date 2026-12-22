// 应用部署视图的类型：逐项对照 kore-plugin-app-deploy/internal/apop 的 Go struct。
// 真源：types.go（list/templates/deploy/logs/remove）、artifact.go（upload/deployFromArtifact/
// upgrade/jobs）、list.go（DeploymentView）。字段名与 json tag 一致，只列前端真正消费的字段。

/** GET /api/v1/plugins 的单插件视图（内核 httpapi.PluginStatus 的子集）。 */
export interface InstalledPlugin {
  id: string
  name?: string
  version?: string
  enabled: boolean
  state?: string
  desired?: string
}

/** 插件在本机的可用状态：未知（还没探测）/ 可用 / 已装未启用 / 未安装。 */
export type PluginAvailability = 'unknown' | 'ready' | 'disabled' | 'missing'

/** 一条已解析的端口映射（types.go ResolvedPort）。 */
export interface ResolvedPort {
  service: string
  container_port: number
  host_port: number
  protocol: string
  access_url: string
}

/** 部署记录里的单个容器（types.go ContainerView）。 */
export interface DeploymentContainer {
  service: string
  name: string
  id: string
  status: string
}

/** 一条部署的聚合资源占用（types.go UsageSummary）。 */
export interface UsageSummary {
  cpu_percent: number
  mem_used_bytes: number
  mem_limit_bytes: number
}

/** app-deploy.list 的一条部署（types.go DeploymentView）。 */
export interface DeploymentView {
  id: string
  template: string
  name: string
  container_id: string
  status: string
  ports: ResolvedPort[]
  access_url: string
  created_at: string
  containers: DeploymentContainer[]
  outside_install: boolean
  hint?: string
  usage?: UsageSummary
}

/** app-deploy.list 的结果（types.go ListResult）。 */
export interface DeploymentListResult {
  deployments: DeploymentView[]
  count: number
  usage_error?: string
}

/** 模板声明的一项环境变量（types.go EnvField）。 */
export interface TemplateEnvField {
  key: string
  label: string
  required: boolean
  default: string
  help: string
  service: string
  secret: boolean
}

/** 模板声明的一条对外端口（types.go PortSpec）。 */
export interface TemplatePort {
  service: string
  container_port: number
  default_host_port: number
  protocol: string
  label: string
  access_prefix: string
  suggested_host_port?: number
}

/** 模板声明的一条挂载（types.go VolumeSpec）。 */
export interface TemplateVolume {
  service: string
  name: string
  kind: string
  container_path: string
  description: string
}

/** 模板内的一个容器（types.go Service）。 */
export interface TemplateService {
  name: string
  image: string
  memory_mb: number
  cmd?: string[]
  primary: boolean
}

/** app-deploy.templates 的一项模板（types.go Template）。 */
export interface AppTemplate {
  id: string
  name: string
  description: string
  image: string
  ports: TemplatePort[]
  volumes: TemplateVolume[]
  env: TemplateEnvField[]
  estimated_memory_mb: number
  services: TemplateService[]
}

/** app-deploy.templates 的结果（types.go TemplatesResult）。 */
export interface TemplatesResult {
  templates: AppTemplate[]
  count: number
}

/** app-deploy.deploy 的结果（types.go DeployResult）。 */
export interface DeployResult {
  deployed: boolean
  id: string
  template: string
  name: string
  container_id: string
  access_url: string
  ports: ResolvedPort[]
  containers: DeploymentContainer[]
  created_at: string
}

/** 任务步骤（artifact.go JobStep）。 */
export interface JobStep {
  name: string
  status: string
  at: string
}

/** 制品任务（artifact.go ArtifactJob）。 */
export interface ArtifactJob {
  id: string
  name: string
  action: string
  status: string
  steps: JobStep[]
  error?: string
  artifact_dir?: string
  snapshot?: string
  started_at: string
  finished_at?: string
}

/** app-deploy.upload 的结果（artifact.go UploadResult）。 */
export interface UploadResult {
  name: string
  path: string
  files: number
  bytes: number
  sha256: string
  job: string
  outside_install: boolean
}

/** 建站提示（artifact.go SiteHint）。 */
export interface SiteHint {
  domain?: string
  port?: number
  root: string
  hint: string
}

/** 制品里声明的数据库（artifact.go DatabaseDecl）。 */
export interface DatabaseDecl {
  engine: string
  name: string
}

/** app-deploy.deployFromArtifact 的结果（artifact.go ArtifactDeployResult）。 */
export interface ArtifactDeployResult {
  deployed: boolean
  name: string
  path: string
  template: string
  site_hint: SiteHint
  databases?: DatabaseDecl[]
  hints?: string[]
  job: ArtifactJob
  access_url?: string
  container_id?: string
}

/** app-deploy.upgrade 的结果（artifact.go UpgradeResult）。 */
export interface UpgradeResult {
  name: string
  upgraded: boolean
  snapshot: string
  files: number
  bytes: number
  rolled_back: boolean
  job: ArtifactJob
}

/** app-deploy.jobs 的结果（artifact.go JobsResult）。 */
export interface JobsResult {
  jobs: ArtifactJob[]
  count: number
}

/** app-deploy.logs 的结果（types.go LogsResult）。 */
export interface AppLogsResult {
  name: string
  service: string
  container: string
  tail: number
  lines: string[]
  truncated: boolean
}

/** app-deploy.stop / start 的结果（types.go ControlResult）。 */
export interface ControlResult {
  name: string
  action: string
  status: string
  containers: string[]
}

/** app-deploy.remove 的结果（types.go RemoveResult）。 */
export interface RemoveResult {
  removed: boolean
  name: string
  containers: string[]
  volumes?: string[]
  network?: string
  warnings?: string[]
}

/** 页面内的轻提示（成功 / 失败），不阻塞操作。 */
export interface SectionNotice {
  tone: 'ok' | 'fail'
  text: string
}

/** 长任务进度条的三态。 */
export interface ProgressState {
  tone: 'idle' | 'busy' | 'ok' | 'warn' | 'fail'
  phase: string
  hint: string
}
