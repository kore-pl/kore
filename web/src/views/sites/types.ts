// 网站视图的接口契约类型（site 插件 0.12.x）。
// 唯一真源：kore-plugin-site 的 info.json / siteverbs.go / sites.go / get.go / edit.go /
// ssl.go / rewrite.go / rewrite_custom.go / proxy.go / redirect.go / index.go / php.go /
// traffic.go / toggle.go / clone.go / password.go / configapi.go，
// 以及内核 internal/core/httpapi/handlers_store.go、handlers_plugins.go。
// 字段名逐项对照 Go 的 json tag，不臆造；后端可能省略的字段用 ?。

// ===== 插件与商店（内核 API） =====

/** GET /api/v1/plugins 的插件视图（本视图只取用到的字段）。 */
export interface InstalledPlugin {
  id: string
  name: string
  version: string
  enabled: boolean
  state: string
}

/** GET /api/v1/plugins 响应体。 */
export interface PluginListResult {
  plugins: InstalledPlugin[]
}

/** GET /api/v1/store/plugins 的索引条目（本视图只取 id / version / size_bytes）。 */
export interface StorePlugin {
  id: string
  version: string
  size_bytes?: number
}

/** GET /api/v1/store/plugins 响应体。 */
export interface StoreListResult {
  plugins: StorePlugin[]
}

/** POST /api/v1/store/install 请求体（httpapi.storeInstallRequest）。 */
export interface InstallRequest {
  id: string
  version: string
  package_path?: string
  download?: boolean
  force?: boolean
}

/** POST /api/v1/store/install 成功响应（httpapi.storeInstallResponse）。 */
export interface InstallResponse {
  id?: string
  plugin_id?: string
  version?: string
  state?: string
  message?: string
  previous_version?: string
  stale_versions?: string[]
  reload?: string
  enabled: boolean
  hint?: string
}

// ===== site.list / create / delete / status =====

/** 所有业务结果统一披露的命令层模式：host / docker / off。 */
export interface NginxStatus {
  nginx_mode: string
  nginx_reason?: string
}

/** 站点列表中单条记录（plugin sites.go siteInfo）。 */
export interface SiteInfo {
  domain: string
  vhost_path: string
  enabled: boolean
  disabled: boolean
  exists: boolean
  test_ok: boolean
  reloaded: boolean
  test_skipped: boolean
  reload_skipped: boolean
  test_output?: string
  outside_install?: boolean
  outside_install_hint?: string
}

/** site.list 结果（plugin sites.go siteListResult）。 */
export interface SiteListResult extends NginxStatus {
  sites: SiteInfo[]
  count: number
  applied: boolean
  /** 未显式指定 root 时新站点默认根的父目录（不含域名）。 */
  default_root_base: string
  /** off 时有 nginx 安装命令可复制（按发行版识别）。 */
  nginx_install_command?: string
  /** 探测到的运行中 nginx 容器名（不自动接管）。 */
  nginx_container?: string
}

/** 建站 / 删站的显式状态枚举（sites.go）。 */
export type SiteApplyStatus = 'applied' | 'saved_not_applied'

/** site.create 结果（plugin sites.go siteCreateResult）。 */
export interface SiteCreateResult extends NginxStatus {
  domain: string
  vhost_path: string
  root: string
  default_root: string
  default_server: boolean
  test_passed: boolean
  reloaded: boolean
  applied: boolean
  config_saved: boolean
  status: SiteApplyStatus | string
  message?: string
  backup_path?: string
  created: boolean
  test_skipped?: boolean
  reload_skipped?: boolean
  php_enabled: boolean
  php_version?: string
  php_socket?: string
}

/** site.delete 结果（plugin sites.go siteDeleteResult）。 */
export interface SiteDeleteResult extends NginxStatus {
  domain: string
  vhost_path: string
  applied: boolean
  status: SiteApplyStatus | string
  message?: string
  deleted: boolean
  backup_path?: string
  test_passed: boolean
  reloaded: boolean
  test_skipped?: boolean
  reload_skipped?: boolean
}

/** 站点目录三态：unknown 表示查不到，不等于不存在。 */
export type SiteDirState = 'present' | 'absent' | 'unknown'

/** site.status 结果（plugin sites.go siteStatusResult）。 */
export interface SiteStatusResult extends NginxStatus {
  domain: string
  vhost_path: string
  managed: boolean
  conf_exists: boolean
  disabled: boolean
  test_passed: boolean
  test_skipped: boolean
  test_output?: string
  site_dir_exists: boolean
  site_dir_state: SiteDirState | string
  site_dir_reason?: string
  loaded: boolean
  load_checked: boolean
  reload_skipped: boolean
  outside_install?: boolean
  outside_install_hint?: string
  php_enabled: boolean
  php_version?: string
}

// ===== site.get =====

export interface SslSummary {
  bound: boolean
  cert_path?: string
  key_path?: string
  force_https: boolean
  protocols?: string
  tls_port?: number
}

export interface RewriteSummary {
  template: string
}

export interface ProxySummary {
  enabled: boolean
  upstream?: string
  ws: boolean
}

export interface PhpSummary {
  enabled: boolean
  version?: string
  socket?: string
}

export interface RedirectSummary {
  from_path: string
  to_url: string
  code: number
}

/** site.get 的完整配置摘要（plugin get.go siteGetResult，只读）。 */
export interface SiteGetResult {
  domain: string
  vhost_path: string
  managed: boolean
  enabled: boolean
  disabled: boolean
  root: string
  port: number
  index: string[]
  site_dir_exists: boolean
  site_dir_state: SiteDirState | string
  site_dir_reason?: string
  ssl: SslSummary
  rewrite: RewriteSummary
  proxy: ProxySummary
  php: PhpSummary
  redirects: RedirectSummary[]
}

// ===== L2 写方法共用的结果字段 =====

/** 所有 L2 写方法共用的结果字段（plugin edit.go applyResult）。 */
export interface ApplyResult extends NginxStatus {
  domain: string
  vhost_path: string
  changed: boolean
  applied: boolean
  test_passed: boolean
  reloaded: boolean
  backup_path?: string
  test_skipped?: boolean
  reload_skipped?: boolean
}

/** site.disable / site.enable 结果（plugin toggle.go siteToggleResult）。 */
export interface SiteToggleResult extends NginxStatus {
  domain: string
  vhost_path: string
  disabled_path: string
  enabled: boolean
  changed: boolean
  applied: boolean
  test_passed: boolean
  reloaded: boolean
  test_skipped?: boolean
  reload_skipped?: boolean
}

// ===== SSL =====

/** POST /api/v1/invoke/ssl/ssl.list 的证书条目（旧 web/sites.js 消费的字段）。 */
export interface SslCert {
  domain?: string
  file: string
  days_left: number
}

export interface SslListResult {
  certs: SslCert[]
}

/** site.bindSSL 结果（plugin ssl.go sslBindResult）。 */
export interface SslBindResult extends ApplyResult {
  ssl_bound: boolean
  force_https: boolean
  cert_path: string
  key_path: string
  tls_port: number
}

/** site.unbindSSL 结果（plugin ssl.go sslUnbindResult）。 */
export interface SslUnbindResult extends ApplyResult {
  ssl_bound: boolean
}

// ===== 伪静态（固定模板） =====

/** site.setRewrite 结果（plugin rewrite.go rewriteSetResult）。 */
export interface RewriteSetResult extends ApplyResult {
  template: string
  proxy_cleared: boolean
  php_enabled: boolean
  php_auto_enabled: boolean
  php_version?: string
}

/** site.getRewrite 结果（plugin rewrite.go rewriteGetResult）。 */
export interface RewriteGetResult {
  domain: string
  vhost_path: string
  template: string
  enabled: boolean
}

// ===== 自定义伪静态 =====

/** site.rewrite.get 结果（plugin rewrite_custom.go customRewriteGetResult）。 */
export interface CustomRewriteGetResult {
  domain: string
  vhost_path: string
  text: string
  lines: number
  bytes: number
  present: boolean
  enabled: boolean
  root_location: boolean
}

/** site.rewrite.set 结果（plugin rewrite_custom.go customRewriteSetResult）。 */
export interface CustomRewriteSetResult extends ApplyResult {
  vhost_path: string
  lines: number
  bytes: number
  root_location: boolean
  proxy_cleared: boolean
}

/** site.rewrite.remove 结果（plugin rewrite_custom.go customRewriteRemoveResult）。 */
export interface CustomRewriteRemoveResult extends ApplyResult {
  removed: boolean
}

// ===== 反向代理 =====

/** site.setProxy 结果（plugin proxy.go proxySetResult）。 */
export interface ProxySetResult extends ApplyResult {
  proxy: boolean
  upstream: string
  ws: boolean
  rewrite_cleared: boolean
}

/** site.unsetProxy 结果（plugin proxy.go proxyUnsetResult）。 */
export interface ProxyUnsetResult extends ApplyResult {
  proxy: boolean
}

// ===== 重定向 =====

/** site.setRedirect 结果（plugin redirect.go redirectSetResult）。 */
export interface RedirectSetResult extends ApplyResult {
  from_path: string
  to_url: string
  code: number
  redirects: number
}

/** site.unsetRedirect 结果（plugin redirect.go redirectUnsetResult）。 */
export interface RedirectUnsetResult extends ApplyResult {
  from_path: string
  removed: boolean
  redirects: number
}

// ===== 默认文档 =====

/** site.setIndex 结果（plugin index.go indexResult）。 */
export interface IndexResult extends ApplyResult {
  index: string[]
}

// ===== PHP-FPM =====

/** 一个探测到的 FPM socket 候选（plugin php.go fpmCandidate）。 */
export interface FpmCandidate {
  version?: string
  socket: string
}

/** site.setPHP / site.unsetPHP 结果（plugin php.go phpSetResult）。 */
export interface PhpSetResult extends ApplyResult {
  php_enabled: boolean
  php_version?: string
  php_socket?: string
  php_socket_verified: boolean
  php_socket_source?: string
  php_hint?: string
}

/** site.getPHP 结果（plugin php.go phpGetResult，只读）。 */
export interface PhpGetResult {
  domain: string
  vhost_path: string
  enabled: boolean
  php_enabled: boolean
  php_version?: string
  php_socket?: string
  available: FpmCandidate[]
  hint?: string
}

// ===== 流量 =====

export interface TrafficStatus {
  class: string
  count: number
}

export interface TrafficPath {
  path: string
  count: number
}

export interface TrafficIP {
  ip: string
  count: number
}

/** site.traffic 结果（plugin traffic.go siteTrafficResult，只读）。 */
export interface SiteTrafficResult extends NginxStatus {
  domain: string
  available: boolean
  reason?: string
  log_path?: string
  tried?: string[]
  lines: number
  parsed: number
  skipped: number
  total_requests: number
  bytes_sent: number
  unique_ips: number
  window_start?: string
  window_end?: string
  status: TrafficStatus[]
  top_paths: TrafficPath[]
  top_ips: TrafficIP[]
  hint?: string
}

// ===== 克隆 / 访问保护 =====

/** site.clone 结果（plugin clone.go siteCloneResult）。 */
export interface SiteCloneResult extends NginxStatus {
  source_domain: string
  domain: string
  vhost_path: string
  source_vhost_path: string
  root: string
  root_copied: boolean
  copied_files: number
  copied_bytes: number
  ssl_copied: boolean
  rewrite_copied: boolean
  proxy_copied: boolean
  redirect_count: number
  applied: boolean
  test_passed: boolean
  reloaded: boolean
  test_skipped?: boolean
  reload_skipped?: boolean
  hint?: string
}

/** site.setPassword / site.clearPassword 结果（plugin password.go sitePasswordResult）。 */
export interface SitePasswordResult extends NginxStatus {
  domain: string
  username?: string
  enabled: boolean
  changed: boolean
  auth_file?: string
  hash_scheme: string
  applied: boolean
  test_passed: boolean
  reloaded: boolean
  test_skipped?: boolean
  reload_skipped?: boolean
  hint?: string
}

// ===== 连接配置（site.config.get / set） =====

export interface ConfigField {
  key: string
  label: string
  /** string / int / bool / select。 */
  type: string
  default: unknown
  required: boolean
  help: string
  options?: string[]
  placeholder?: string
}

export interface ConfigSchema {
  title: string
  fields: ConfigField[]
}

/** site.config.get 结果（plugin configapi.go configGetResult）。 */
export interface ConfigGetResult {
  schema: ConfigSchema
  values: Record<string, unknown>
  /** file / env / default。 */
  source: string
}

/** site.config.set 结果（plugin configapi.go configSetResult）。 */
export interface ConfigSetResult {
  saved: boolean
  applied: boolean
  restart_required: boolean
  warnings: string[]
}

/** config.set 的 values（plugin settings.go pluginSettings）。 */
export interface SiteConfigValues {
  nginx_mode?: string
  docker_container?: string
  docker_conf_dir?: string
  host_conf_dir?: string
  php_fpm_socket?: string
}

// ===== file.write（建站目录，跨插件） =====

/** file.write 结果（本视图只读 created 用于如实回显）。 */
export interface FileWriteResult {
  path?: string
  created?: boolean
  bytes?: number
}
