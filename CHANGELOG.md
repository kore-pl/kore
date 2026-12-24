# Changelog

本项目的所有重要变更都记录在这里。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.2.0] - 2026-12-24

> 本次是 **主壳前端 SolidJS + Vite + pnpm 重写落地的一版**（ADR-0080 阶段 1，含双端面板内核 UI 契约 ADR-0081 的文档先决）：`web/` 从原生 JS 迁移到 SolidJS 2.0 + TypeScript + Vite，`web/dist` 由 Go 单二进制 embed 托管；45 个视图全部迁移并懒加载，前端单元测试 100 例，旧原生 JS 资产一次性删除。新增面向 `panel-web` / `panel-desktop` 双端面板的内核 UI 契约（`docs/DECISIONS/0081-panel-ui-contract.md`，proposed，拍板 OQ-1/2/3/13：两端均为 L3 协议插件、与内嵌主壳并存、桌面声明子集）。
> 对外插件协议 `kore.plugin.v1` 与插件 `requires_kore` 区间均未变化，按 [RELEASE.md](docs/RELEASE.md) §1 为 **minor（0.1.20 → 0.2.0，0.x 主版本不动）**；**0.2.0 是首个含 SolidJS 主壳的版本**。

### Added

- **主壳前端迁移到 SolidJS + Vite + pnpm（ADR-0080 阶段 1）**：`web/` 由原生 JS（60+ 散文件、无构建链）重写为 SolidJS 2.0 + TypeScript + Vite 单入口项目（`web/src/**`），`vite build` 产出 `web/dist/{index.html,index.js,index.css,indexN.js}`；`web/embed.go` 改为 `//go:embed all:dist`，懒加载 chunk 随构建自动纳入、HTTP 层仍只暴露单段白名单后缀文件名。45 个旧视图全部迁移为 `web/src/views/<key>/index.tsx` 组件并由 `registry.tsx` 懒加载；Shell 按旧信息架构还原 10 项一级导航、hub tab/分区、旧 hash 书签重定向与 404 兜底；登录按真实契约重建（账号 + 口令 + 图形验证码 428 流程 + 2FA + 限速倒计时），统一 API 客户端处理 CSRF 双提交、错误体归一化与全局 401。`Makefile` 新增 `web-build`、`web-dist` 按需构建，`make frontend` 与 `scripts/frontend-check.sh` 切到 Vite 三件套口径（首屏 gzip ≤300 KiB）。G-33 可用性门禁换源到 `web/src/**`（A6 解析 `Shell.tsx` 一级菜单、A4 扫 TSX 字面量、A5 遍历 `VIEW_KEYS`），判据未放宽。旧 `web/*.js` 在迁移期保留，阶段 1 收尾后一次性删除。

### Changed

- 主壳静态资源由逐文件路由改为 Vite 产物托管：入口两件 + 按需 chunk，新增视图不再需要改 Go 路由或 embed 清单。

### Removed

- **旧原生前端资产**：SolidJS 主壳（ADR-0080 阶段1）取代的 68 个文件（`web/*.js`、`web/i18n/*.js`、旧 `web/*.css`）已删除；构建、embed 与静态托管只用 `web/src/**` + Vite 产物。配套同步 `frontend-check.sh`、`copy-consistency-check.sh` 与相关文档引用。

## [0.1.20] - 2026-12-12

> 本次是 **ADR-0079 R5 四位 mode 绕过缺陷修复的一版**：`dir_provision` 原用 `os.FileMode.Perm()` 判定既有目录 / 内嵌文件权限，剥掉 setuid / setgid / sticky 位，导致 `4755` / `2755` / `1755` 被当成 `0755` 幂等 no-op 放行并谎报审计；本版改用完整四位 mode（只剥文件类型位）判定，特殊位一律 REJECT，审计 end 如实回显真实 mode。
> 纯行为修复：对外协议 `kore.plugin.v1` 与插件 `requires_kore` 区间不变，按 `docs/RELEASE.md` §1 为 **patch（0.1.19 → 0.1.20）**，不打 v1.0.0；**0.1.20 是首个含本修复的版本**（已发版 v0.1.19 不含）。
> 证据：`.agents/verify/site-root-r2-mode-fix-round23.md`（VM 内 gofmt / vet / test / -race 全绿，10 条四位 mode 用例逐条通过）、`.agents/verify/kore-v0120-release-round23.md`。

### Fixed

- **拒绝 dir_provision 四位 mode 特殊位绕过**（`f16fcfb`，ADR-0079 R5 发现）：`dpModeBits` / `dpSpecialBits` 用完整 `os.FileMode` 判定既有目录与 docroot 内嵌文件，`4755` / `2755` / `1755` / `6755` 等全部 `E_INVALID` 拒绝，不再静默 chown 或走 exec；`Perm()` 剥位缺陷不再生效（未改 platform 公共函数，避免波及 filewrite / filedelete）。审计 begin 前移到幂等判定之前，保证拒绝路径也有一对 begin/end；end 按真实四位 mode 回显，不再谎报 `mode=0755 created=false`。`0755` 幂等 no-op 与 `0777` / `0775` 拒绝行为不变。

## [0.1.19] - 2026-12-12

> 本次是 **ADR-0079 R2 受控目录预置执行器落地的一版**：内核新增 domain 作为不透明参数的受控目录预置 root-action 执行器（逐段 `Lstat` / realpath 收口、属主由插件身份派生、`0755`、幂等 no-op、审计 fail-closed、不写 `changes.jsonl`），配套 SDK 声明与校验（R1 / `pkg/pluginapi/v0.6.3`）。
> 版本定级依据 ADR-0079（accepted 分阶段）§2.5「加法不升主版本」：`dir_provision` 是对既有 root-action 声明的**纯加法**扩展，与 `argv` / `file_write` / `file_delete` / `file_block_write` 互斥，协议仍是 `kore.plugin.v1`；按 `docs/RELEASE.md` §1 为 **patch（0.1.18 → 0.1.19）**，0.1.19 < 0.2.0 仍在各插件仓 `requires_kore` 上界内（G-14），不打 v1.0.0。**0.1.19 是首个含 R2 执行器的内核版本。**
> 同批收录已提交的竞品迁入移除（2026-12-12 裁决）与 ADR-0076 D1/D2 站点根策略装配；0.1.18 未单独打 tag，其告警风暴修复条目保留在 [0.1.18] 段并随本版一并发布。
> 证据：`.agents/verify/site-root-r2-round23.md`（VM 内 gofmt / vet / test / -race 全绿，14 条反例全 REJECT）、`.agents/verify/site-root-r1-sdk-round23.md`、`.agents/verify/kore-v0119-release-round23.md`。

### Added

- **ADR-0079 R2 · 受控目录预置内核执行器**（`871207f`）：`internal/core/privilege/dirprovision.go` 新增执行器，经通用 root-action 通道在 `<install>/sites/<domain>` 预置目录；domain 只按 R1 常量校验形状、不进内核词表（G-01），父目录逐段 `Lstat` 拒软链 / 非目录 / group-writable，建前建后各做一次 realpath 收口，目标已存在且属主 + `0755` 一致时 no-op 且绝不静默 `chown`，其余冲突 fail-closed；属主固定派生 `kore-<plugin-id>`、不接受请求指定 uid；审计 begin/end 复用现有通道且不带正文，`writes_host=false`、不写 `changes.jsonl`、不调用 `os/exec`、不开新提权端点。`service.go` 按声明分派，`serve_runtime.go` 与站点根策略同源装配；`thin-shell-check.sh` 仅对本文件 + `"/sites"` 单个 token 精确豁免，红线扫描与其它词强度不变。
- **ADR-0079 R1 · 受控目录预置声明与校验**（`e2723ca`，SDK `pkg/pluginapi/v0.6.3`）：`RootAction` 新增与既有四类声明互斥的 `DirProvision` 字段，domain 形状校验与目标模板常量收在 SDK、内核只做通用调用；`ValidateRootAction` 覆盖新形状，旧插件在新内核上行为不变。
- **ADR-0076 D1/D2 · 站点根策略注入与内核装配 K1**（`82263c9` / `b91e13a`）：realpath 安全收口 + 站点根策略前缀由 SDK 注入，thin-shell 精确豁免按既有口径。

### Removed

- **彻底移除竞品迁入功能（2026-12-12 裁决）**：删除 `GET /site-import/scan`、`POST /migrate/db/preview|apply`、`GET /migrate/cron/preview`、`POST /migrate/cron/apply`、`GET /migrate/rewrite/preview`、`POST /migrate/rewrite/apply` 共 7 个端点及对应内核 handler / 支撑源码与测试；前端删除 `site-migrate.js` / `migrate-db.js` / `migrate-cron.js` / `migrate-rewrite.js` 与 dist 产物、导航与 i18n 项。端点实测 90→83（移除 7 条，76 业务 + 7 store；旧文档 88/95 含 5 条已下线路由：a147000 site rewrite 3 + f5d3807 firewall/network 2，本次按实测订正）。依据「我们只是对标不是为了替代，安装时保证服务器干净、由我们维护服务器」——竞品迁入要读竞品在宿主留下的存量配置，与该定位冲突。保留 kore 自有配置迁移 `/migrate/export|preview|apply`（用户自定义伪静态 `/sites/{domain}/rewrite` 已于 a147000 下线、IPv6 校验 `/firewall/ip/validate` 已于 f5d3807 下线，不再计入）。本条本身不 bump VERSION（删业务端点不动插件协议 `requires_kore` 区间）；本版因 ADR-0079 R2 执行器 bump 至 0.1.19，一并收录。G-23 留痕见 `.agents/LOG/DECISIONS.md`。

## [0.1.18] - 2026-12-12

> 本次是 **告警风暴修复的一版**：告警不再由打开面板生成，已读不再被同类合并翻转，并一次性清理存量噪声。均为非破坏性行为修复——对外 `restarts` 单调语义、HTTP 端点与插件协议均不变，**patch**（0.1.17 → 0.1.18），0.1.18 < 0.2.0 仍在插件仓 `requires_kore` 上界内，不触发 G-14；裁决与证据见 [ADR-0077](docs/DECISIONS/0077-alert-storm-design.md)。

### Fixed

- **告警不再由打开面板生成**：`GET /plugins`、`GET /system/metrics`、`GET /system/info` 三个读端点不再写告警，恢复纯读；插件类告警改由 supervisor 的 `plugin.retry_exhausted` / `plugin.crash` 事件出口经窄接口产生，由 `cmd/kored` 注入适配器复用统一出口派发通知（ADR-0054「落库成功才派发」不回退）。
- **已读不被同类合并翻转**：告警 title 去掉易变数值（数值移入 detail），同 `title+source` 5 分钟窗口内合并只累加 `count`、detail 取最新并保留原 `seen`；只有新签名或超出窗口的记录才计未读。`capability.denied` 突发合并同口径，审计与通知不变。
- **一次性清理存量噪声**：历史告警签名无 TTL、不会自然过期，随本版做幂等清理（写审计、可追溯），避免 title 改版后旧记录永久留在面板；不手改运行态 `state.db`（G-29）。
- **运行时资源红线告警撤销（不夸大）**：运行时不再有 RSS / goroutine / 常驻槽位的 critical 服务端告警，前端本地 WARN 保留；红线判据仍是 G-03 离线门禁（`make mem` 空载 60s 中位数、`make idle`），运行时 GET 采样只返回观测值。若期待「运行时超线即通知」，本版明确不提供。

## [0.1.17] - 2026-12-11

> 本次是 **内核稳定性与门禁缓存兼容性收口的一版**：修复 fd 卫生误关 Go runtime netpoll fd 的
> 崩溃隐患，`--offline-dir` 文档表述回写为已实现入口，race / make check / presets-check
> 三个门禁在只读 Go 缓存环境下统一回退到可写缓存；同时收口本轮此前的 DNS / 容器引擎面板、
> `kored verify-package` 安装期校验、G-33 A3/A4 存量清零与 SDK ADR-0075 前置。
> 均为**非破坏性扩展**；按发版裁决为 **patch**（0.1.16 → 0.1.17），**不打 v1.0.0**——
> v1.0 gate 仍有兼容 / 安全 / 运维闭环三类卡外部条件。

### Added

- **web/dns.js 接通 DNS 服务管理面板**（`afe5ee4`）：状态探测，启动走 root-action 直接执行，停止与重启在面板二次确认后带 `confirm:true` 调用；升级计划只读、不代执行；不改协议、不 bump 内核版本；口径见 PARITY-MATRIX §4 / §7。
- **web/container.js 接通容器引擎页签与安装入口**（`d1542b2` / `6bee7ce`）：版本/运行态探测（单元、CLI/daemon 版本、cgroup/rootless 等），启动/停止/重启经面板二次确认；闭集 `docker.io|docker-ce|containerd.io` 下拉，先 `dry_run` 只读预览，再带 `confirm:true` 执行 `container.engine.install`，结果展示 `version_before`/`version_after`/`verified`/hint；手机端复用既有触摸目标与媒体查询。插件侧实现见 `kore-plugin-container` 0.6.7（ADR-0075）。
- **kored verify-package 安装期校验**（`f5fcc81`）：把「装不上」挡在打 tag 之前；门禁全绿但 requires_root 与 root_actions 错配的安装失败由此可拦截（G-17 增第 ⑧ 项，`ea269fb`）。
- **前端 JavaScript 语法门禁**（`0b2b6ff`）：`frontend-check` 对 68 个文件跑 `node --check`，并补登反例实测结果（`09044aa`）。
- **成熟度文档按 G-28 双端证据升 L2**（`c3e3746`）：`app-deploy` 与 `discover` 在隔离实例 18889（主实例 8787 零写入）完成桌面 1440×900/DPR1 与手机 390×844/DPR2 独立抓帧，四图 `scrollWidth == innerWidth`；discover 3/3 业务方法真跑渲染，app-deploy 11/11 方法接线，但端到端实际点击与回滚未验证，不宣称全绿。证据 `.agents/verify/g28-appdeploy-discover-maturity.md` 与四张截图；L 分布改为 L1.5 0 / L2 23。

### Changed

- **Makefile 门禁说明去陈旧数字**（`c1cc450`）：`version-check` 与 root_action 基线注释的「24 插件」改为「全部插件仓」（脚本通配实际覆盖 27 仓）；`make version-check` exit 0。
- **发版文档口径与 20 target 脚本真源对齐**（`415190c`）：`docs/RELEASE.md` §6.0–6.2 的覆盖表序号、`--version` 示例与 URL 预检数量按 `TARGETS_ALL`（19 代码仓 × 三端 = 57 URL）纠正；示例仅作说明、不执行发版。
- **G-17 增安装期校验口径**（`ea269fb`）：门禁表登记 verify-package 为第 ⑧ 项。

### Fixed

- **fd 卫生只关闭无 CLOEXEC 的继承 fd**（`8a7a303`）：此前无差别关闭继承 fd 会误关 Go runtime netpoll fd，造成崩溃；证据 `.agents/verify/fd-hygiene-gogc-round23.md`。
- **`--offline-dir` 文档表述回写**（`c66ab3d`）：改为已实现入口与 ADR 引用，消除文档漂移；证据 `.agents/verify/offline-dir-doc-drift-round23.md`。
- **race 门禁在只读缓存下回退可写 GOMODCACHE**（`c0f69f5`）：证据 `.agents/verify/race-cache-fallback-round23.md`。
- **make check 统一回退可写 Go 缓存**（`2e91fa0`）：证据 `.agents/verify/make-check-cache-unified-round23.md` / `make-check-green-round23.md`。
- **presets-check 在只读缓存环境回退可写 GOCACHE**（`5600c55`）。
- **安装期 conflicts 互斥检查**（`fb9f318`）：协议早有规定、实现一直缺失，现已补齐。
- **i18n 与 sysconfig 文案/样式收口**（`8bbcad5` / `d04d3cf` / `9d02e66` / `c1b7460` / `8567477`）：补齐主壳全局 key 与 11 视图 519 个英文 key，banner 按宿主实际条件判定，卡片与副标题样式补齐。


## [0.1.16] - 2026-12-06

> 本次是 **插件总线与 SDK 受控写面收口的一版**：总线多路复用 / 请求级超时 / 背压 / 事件 SSE
> 落地；SDK 新增 block_write、apt·dnf 包管理窄形、resolvectl dns 追加形与 package.remove
> 运行时回滚，为 sysconfig / dns / container / network / db-postgres 提供协议前置；
> 内核侧把站点迁移、伪静态、网络与防火墙校验下沉到插件，薄壳边界进一步收紧。
> 均为**非破坏性扩展**，0.1.16 < 0.2.0 仍落在 27 仓 `requires_kore` 上界内（G-14）；
> 升级顺序内核 → 各插件（按各自新版本）。

### Added

- **插件总线：多路复用 / 请求级超时 / 背压 / 事件 SSE**（`6c8b3a8`）：单插件连接复用承载并发调用，
  每次调用独立超时预算，队列满时按背压拒绝而不是排队等待；任务进度经 SSE 推送。
- **SDK · block_write 单文件受控块写**（`df98ed7`）：新增 `FileBlockClasses` /
  `FileWritePrefixClasses`，覆盖 `/etc/hosts` 与 `/etc/fstab` 的整块受控写，与内核
  rootpolicy 同一形状真源；配套 `fstabconf.go` / `hostsconf.go` 内容策略。
- **SDK · apt-get/dnf 包管理窄形状**（`5877c2e`）：受控 argv 白名单，供 db-postgres / sysconfig
  等以窄形状调用包管理器；同批追加 `resolvectl dns` 形状（DHCP 诊断与上游设置）。
- **SDK · package.remove 运行时回滚与 PostgreSQL 跨版本形状**（`379d3c3`）：包卸载与回滚动作形状，
  以及 PG 跨大版本升级所需的受控形状。
- **SDK · sysctl 受控写类别与主机管理面形状表**（`af6d99e` / `b92ff74` / `155f7db`，ADR-0073）：
  sysctl 写类别与内容策略、宿主机管理面成对判据；形状表补 Tail，宿主机写能力运行期可用。
- **告警中心 · 本地忽略**（`ecc10bc`）：本地实时告警可「忽略」，写入 localStorage、
  24 小时 TTL 自动过期，不写服务端；头部显示已忽略数量，可一键恢复。

### Changed

- **内核薄壳再收紧**（`a147000` / `1d6eef2` / `1fa39c6` / `f5d3807`）：下线站点伪静态 REST 薄代理，
  统一走插件 invoke；站点迁移解析与伪静态校验下沉到 site，计划任务迁移解析下沉到 cron，
  网络与防火墙参数校验迁出内核。

### Fixed

- **商店批量升级用过期 `latest_version` 整批失败**：商店页批量升级沿用打开面板时的旧
  `latest_version`，索引刷新后与当前版本不一致，逐项报「索引版本为 X，请求 Y」整批失败；
  已改为先刷新索引/插件列表并按当前 `latest_version` 重试。实现 `530e171`。
- **发版脚本 target 集缺 firewall**（`3520b2d`）：`docs/RELEASE.md` 已按 2026-12-02 把 firewall
  记为第 17 个 target，脚本侧一直没跟上，`--only=firewall` 会被判非法；已补入 `TARGETS_ALL`
  与 `--only` 白名单。
- **RELEASE.md 目标表编号重复与版本断言示例过期**（`8b3fbd5`）：firewall 与 index 同为第 17 行、
  firewall 同时出现在「已纳入」与「未纳入」两处；`--version` 示例只给 12 个值却标称 16 个，
  按各仓实际版本重算为 17 个。

### Known Issues

- **SDK tag 补发**：`pkg/pluginapi` 的 `v0.5.0` 之后 4 个提交当时既未打 tag 也未推送，
  导致 sysconfig / dns 等仓的 `go.mod` 引用无法解析。本版补打并三端推送
  `pkg/pluginapi/v0.5.0` / `v0.6.0` / `v0.6.1`，四个受影响插件仓（container / network /
  dns / sysconfig）的 `go.sum` 已按真实 tag 内容重新计算。

## [0.1.15] - 2026-12-01

> 本次是 **WAF 流量层与内核可靠性收口的一版**：内核侧交付 ADR-0068 WAF P1-K1/K2——
> 三个受控写类目、三个内容策略与三个校验器 + `nginx.vhost.v2` 委托，为 site 0.10.2 与
> waf 0.9.0 提供协议前置；新增 ADR-0071 supervisor 崩溃自动退避重试（3 次 / 1s·2s·4s /
> 成功清零 / 耗尽 `failed`）、`root_actions` 上限 16→20 与插件视图 `crashes` 字段；
> 同窗口收口 ADR-0070 产品分级 18/2、G02 闭环与机制/门禁债（case-check prune、
> scenario 空版本查重、uninstall stopped 回读、store-check 2–3 段 semver 与 CONTRIBUTING
> 漂移）。均为**非破坏性扩展**，0.1.15 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内（G-14）；
> 配套 site 0.10.2 / waf 0.9.0（`requires_kore >=0.1.15 <0.2.0`），升级顺序内核 → site → waf；
> 只 commit 不 push / 不打 tag。

### Added

- **ADR-0068 P1-K1 · 三个受控写类目**：`nginx.waf.p1.d`（`.conf`、策略 `nginx.waf.v2`、32 KiB）、
  `nginx.waf.server.d`（`.inc`、策略 `nginx.waf.server.v1`、8 KiB）、`nginx.site.v2.conf.d`
  （`.conf`、策略 `nginx.vhost.v2`、256 KiB），均落在已批准的 `/etc/nginx/conf.d/`、
  `0644 root:root`、`PluginNamePrefix=true`（waf 只写 `kore-waf-*`、site 只写 `kore-site-*`）；
  `AllowedPrefixes` 从类目派生、白名单不扩，无新 root 命令形状。
- **三个内容策略 + 三个校验器**：`nginx.waf.v2`（受限 `map`：源变量白名单
  `$http_user_agent` / `$http_referer` / `$request_uri`，目标 `kore_waf_*`，`default 0;` 首条，
  只允许 `~*<pattern> 1;`，4 map / 128 条 / 128 B / 线性子集 K-RE）；`nginx.waf.server.v1`
  （`valid_referers` 0..1 条 + 裸变量 `if` 1..8 个，`return` 只允许 `403` / `444`，
  禁 `rewrite` / `set` / `return <URL>`）；`nginx.vhost.v2`（v1 + 唯一固定 include）。
  三者统一接入 `ValidateFileWriteContent` 分派，未知策略仍 fail-closed；22 个测试函数 /
  268 条用例 + 3 个 fuzz 目标（各 10s，0 crash）。实现 `c37f319`。
- **P1-K2 · `nginx.vhost.v2` 委托**：固定 include 必须是 `server` 块直接子级、深度 1、恰好一次、
  三个 token 逐字等于 `include` / `/etc/nginx/conf.d/kore-waf-*.inc` / `;`；提取后替换为空行再
  委托 `ValidateNginxVHostFragment`（v1 仍是其余规则唯一真源），`TestNginxVHostV2DelegatesToV1`
  断言两边错误串逐字一致（含行号）。实现 `c37f319`。
- **WAF CC 限流前端（waf.l7.*）**：WAF 面板新增 CC 限流状态卡、表单与错误映射（`web/waf.js`），
  并修复三条 P2（幂等关闭 / 确认快照 / 错误提示）。实现 `58508b6` / `b94f174`。
- **WAF P1 状态回读前端**：`web/waf.js` 按 `p1Status.rules`（waf 0.9.0）回填 UA / 扫描器 /
  Referer 表单，`rules_error` 时只提示、不回填不可信内容；用户改过的输入不被状态刷新覆盖，
  写成功后以磁盘为准重新同步。实现 `e32d5d3`。
- **ADR-0071 · supervisor 崩溃自动退避重试**：`ready` 状态下进程自行退出（非 `Stop` / lazy 空闲 /
  oneshot 回收）视为崩溃：默认最多 3 次连续自动重试，间隔 **1s → 2s → 4s**（`RetryMax=3` /
  `RetryBase=1s` / `RetryMaxDelay=4s`），启动成功（`markReady`）即清零，3 次耗尽记
  `plugin.retry_exhausted` 并保持 `failed`、不再拉起。显式 `enable` / `invoke` 取消待执行重试、
  清零并立即尝试；主动 `Stop` 取消重试、不会被退避复活。不新增 `backoff` / `degraded` 状态、
  不引入 ticker（每次退避只创建一个单次 `Timer`），重试重新走槽位准入与冷启动闸门，lazy 重试
  成功后重新计时空闲。审计 `plugin.crash` / `plugin.retry` / `plugin.retry_exhausted` 的 detail
  带 `attempts` / `next_delay`；失败重试补 `from` / `restarts` / `crashes` / `err`，耗尽后显式
  `enable` 另记 `admin` / `plugin.enable`（`exhausted=true`）。实现 `dc793f5` / `28d6ea5`，
  真机 `kill -9` E2E 证据 `8686ed2`。
- **插件视图 `crashes` 字段**：`GET /api/v1/plugins` 的插件视图新增 `crashes`（本次内核会话内的
  异常退出累计——仅 `ready` 进程意外退出计入，主动 `Stop` / 启动失败不计，`kored` 重启归零），
  与既有 `restarts`（启动失败累计、只增不减）分开；`web/plugins-view.js` 在状态格内渲染
  「崩溃 N 次」徽标并在详情说明口径，不新增列、移动端卡片布局不变。`crashes` 为纯追加字段，
  旧客户端忽略即兼容，`restarts` 字段名与语义不变。实现 `4c110eb`。

### Changed

- **`root_actions` 上限 16→20（ADR-0068 §14）**：`info.json.root_actions` 条目上限由 16 提到 20，
  三处实现同改：内核 `internal/core/registry/validate.go` 的 `maxRootActions`、公开 SDK
  `pkg/pluginapi/pluginapitest/infocheck.go` 的 `MaxRootActions`、协议 `PLUGIN-PROTOCOL` §3.1.3；
  抬限只服务 WAF P1——waf 0.9.0 在既有 16 条之上新增 2 条 `file_write`（声明面 / 执行面）+
  2 条 `file_delete`（回滚清理），恰好 **20/20**。属放宽校验、非破坏性协议变更；旧内核仍拒绝
  17–20 条，故首个使用 >16 条的插件必须在 `requires_kore` 下界声明包含本变更的内核版本。
  20 不是新的默认额度，后续新增动作须按 ADR-0068 §14.4 复审。实现 `c7da730`。
- **ADR-0070 · WAF 产品分级 17/3 → 18/2**：`waf` 由基础级升**生产级**，
  `docs/PLUGIN-CATALOG.md` §6.1 计数口径改为「**18 生产级 / 2 基础级**」（剩余基础级为
  `ssh-guard` / `integrity`）。升级依据是 ADR-0062 / ADR-0068 真机 E2E 与判据 ① 边界用例
  12 Test / 31 子用例 / 43 RUN、② 故障注入 6 Test / 16 子用例 / 22 RUN（按门禁口径；合成
  故障标签 B1、waf fault 缺重启 / 退避断言 B2、L7 / P1 未进四类套件 B3 均登记为非阻断
  技术债）。注意两个轴不混：变的是 20 个产品插件的能力分级，`depth_level` 元数据仍是
  **23 production / 1 basic（仅 `integrity`）**。决策 `2289f98`。
- **G02 流量层闭环**：`docs/PARITY-GAP.md` 的 G02（WAF 流量层规则不全）标为**已闭环
  （2026-12-01）**：CC 部分由 ADR-0062 + waf `l7.enable` / `l7.disable` / `l7.status` + 真机
  nginx E2E（`92b6db1`）覆盖；P1 部分由 ADR-0068 方案 A + waf 0.9.0 / site 0.10.2 + 真机
  E2E（`85ba5a9`）覆盖。UA / 目录扫描 / 防盗链规则面已完整，可对 WAF 流量层能力作承诺；
  剩余非阻断项（多 IP / TLS / 生产负载未测、ModSecurity 不做、P1 只覆盖 site 管理的 vhost）
  继续登记。实现 `ff76d59`，版本收录 `b2253c8`。
- **门禁/机制改进**：`case-check` 抽出 `case_collisions` 并对 `.git` / 验证缓存 / `.tmp*` 显式
  prune（真实工作区 251.01s → 54.51s / 44.87s，判决计数不变），新增 `--self-test` 7 例；
  `store-check` 的 `DOC_VERSION_DRIFT` 覆盖 `CONTRIBUTING.md` 并带 `file:line`，版本正则支持
  2–3 段 semver，`--self-test` 3→6 例；`oss-check` 对缓存目录显式 prune 并新增 10 例自测；
  `install_scenario` 的重复 `id@version` 判据覆盖空版本（`E_INVALID`，空版本仍不进摘要表）；
  `uninstall` 的 `stopped` 改为回读调用前 `plugin_state.actual`（仅 `starting` / `ready` /
  `draining` 算运行中，已 stopped / failed 不再谎报 true）；`ui-shot` 登录补 username +
  分区深链断言 + 移动端目标面板滚动。实现 `78c4042` / `c0720c6` / `bece1d0`。
- **文档同步**：`docs/PLUGIN-PROTOCOL.md` §3.1.3.2 增三个类目 + 三段策略说明；ADR-0028 §11
  append-only 修订记录；`798dbd6` 同步 `DOC_VERSION_DRIFT` 判据名与 `--scenario` 事实。

### 版本元数据

- `Makefile` / `cmd/kored/main.go` 同步 `0.1.14→0.1.15`（G-14 断言①：`go run` 与 `make build`
  必须报同一版本）；`README.md` / `docs/CORE.md` 当前版本串同步。
- **配套插件**：`kore-plugin-site` 0.10.2 与 `kore-plugin-waf` 0.9.0 均声明
  `requires_kore >=0.1.15 <0.2.0`。site 的 v2 vhost 全量重渲染（失败回退 `vhost-write-v1`）
  与自定义 TLS 监听端口由本版 `nginx.site.v2.conf.d` / `nginx.vhost.v2` 协议前置支撑；
  waf 新增 `p1Status.rules` / `rules_error` 只读回读，`root_actions` 恰好 20/20。索引
  `kore-plugins` 已收录两版本 sha256 与 `size_bytes`。升级顺序必须是内核 → site → waf
  （site 先完成 v2 重渲染，waf P1 覆盖度门才有对象）。收录 `b2253c8`。

## [0.1.14] - 2026-11-30

> 本次是 **R2 批次（task-32）**：内核新增 WAF L7 受控写协议类目（ADR-0062）与 `--scenario`
> 包摘要 fail-closed（ADR-0067），并把文案口径与 Linux 兼容矩阵纳入可复跑门禁（G08 / G06）；
> 同窗口还合入了 `--package` 摘要强制（ADR-0063 B1/B3）。均为**非破坏性扩展**，0.1.14 < 0.2.0
> 仍落在既有 24 仓 `requires_kore` 上界内（G-14，patch 不递增主版本）；waf 插件因使用新类目
> 把下界抬到 `>=0.1.14` 并随 0.7.1 发版。只 commit 不 push / 不打 tag。

### Added

- **ADR-0062 · WAF L7 协议层（受控写新类目）**：`pkg/pluginapi` 新增类目
  `nginx.waf.conf.d`（目录 `/etc/nginx/conf.d/`、后缀 `.conf`、0644、`kore-<plugin>-` 前缀、
  32 KiB 上限）与内容策略 `nginx.waf.v1`（纯文本 allowlist：`limit_req_zone` / `limit_req` /
  `limit_req_status` / `limit_conn_zone` / `limit_conn` / `limit_conn_status` 六条指令逐条
  形状校验 + 引用存在性；至少 1 条 `limit_req`、指令总数 ≤8）。waf 插件据此写
  `kore-waf-cc.conf` 做全站 CC 限速，并由 `nginx -t` / `nginx -T` 生效性 / `nginx -s reload`
  三门前置校验。不新增白名单目录、不改 root-action 形状。实现 `c8d6df2`，独立复验 `f0f278e` PASS。
- **ADR-0067 · `--scenario` 包摘要 fail-closed**：`kored install --scenario` 为每个包先解析
  非空期望摘要，三档优先级 ① 索引 `id@version` 的 `sha256` → ② 包旁 `<pkg>.sha256` /
  `<pkg 去 .tar.gz>.sha256` → ③ 两者都缺 **fail-closed**（该条失败、不调用安装、计入汇总）；
  摘要不符返回 `ErrChecksum`（退出码 2），批量继续后续项、已成功项不回滚。installer 的
  「空期望值 + 无 sidecar 即跳过」分支对 `--scenario` 不再可达。实现 `09f8f2c`，
  独立复验 `f0f278e` PASS。
- **G08 文案口径一致性门禁**：新增 `scripts/copy-consistency-check.sh`（从
  `docs/PLUGIN-CATALOG.md` / `FEATURE-PARITY.md` / 预设与兄弟仓解析真源，禁止硬编码兜底；
  `--self-test` 10/10 正反例），接入 `scripts/canonical-check.sh` 规则 6 与 `make check`
  第 5 段（阻断级）。实现 `ec1dbac`，独立反证 `a4bd8c2` PASS。
- **G06 Linux 兼容矩阵 R2 取证**：六发行版容器冒烟（ubuntu 22.04 / 20.04、debian 11、
  almalinux 8、fedora 41、opensuse/leap 15.6）+ debian:12 arm64 仿真（标注非真机）；
  `kored version` 与 `serve + GET /-/healthz` 全部 PASS，`docs/COMPATIBILITY.md` 10/10 行
  已取证（R1 4 行 + R2 6 行，无重复、无遗漏）。证据 `aa4722f` / `ec5f57e`。

### Changed

- **ADR-0063 B1/B3（同窗口合入）**：`kored install --package` 强制显式 `--sha256`
  （缺失 / 非法退出码 2，不回退包旁 `.sha256`），退役包级 ed25519 验签残留；文档改为事实口径。
  实现 `8684af9`，独立验收 `e0bbca1` PASS。

### 版本元数据

- `Makefile` / `cmd/kored/main.go` 同步 `0.1.13→0.1.14`（G-14 断言①：`go run` 与 `make build`
  必须报同一版本）。

## [0.1.13] - 2026-11-30

> 本次是 **fix**（D2 卡2+3，task-454）：前端加固面板「确认回滚」改走管理员会话签发的一次性令牌 +
> 内核 0.1.12 通用账本回滚 root-action，插件不再私读 `changes.jsonl`。只改前端 embed（`web/sshguard.js`）
> 与版本元数据，协议与内核逻辑不变；附带 ssh-guard 0.5.2 / 索引同步。仅 commit 不 push / 不打 tag。

### Fixed

- **加固回滚确认链路**：`web/sshguard.js` 的「确认回滚」按钮在二次确认后先以管理员会话
  `GET /api/v1/plugins/ssh-guard/root-action/ledger-rollback-execute/confirm-token` 取一次性令牌，
  再以 `invoke('rollback-hardening', {confirm: token})` 传给插件转发（照 ban.add / apply-hardening 模式）；
  插件 bearer 自签令牌会被内核 401 拒绝，因此必须由管理员会话取令牌。按钮名、提示文案语义不变。
- 版本元数据 `Makefile` / `cmd/kored/main.go` / `docs/CORE.md` / `README.md` 同步 `0.1.12→0.1.13`。

## [0.1.12] - 2026-11-30

> 本次是 **feat**（D2 卡1，task-453）：内核新增**通用账本回滚 root-action**，以非破坏性协议扩展
> 支撑 ssh-guard 改调用。实现 `b832978` + 独立验收 `44d1f98` PASS（十项全绿）。0.1.12 <
> 0.2.0 仍落在 24 仓 `requires_kore` 上界内（G-14 非破坏性扩展，patch 不递增主版本）。

### Added

- **通用账本回滚 root-action**：新增 `ledger-rollback-query`（查询可回滚条目）与
  `ledger-rollback-execute`（执行回滚）两个 root-action。不带业务域名词，沿用既有
  `system:` 特权能力与通用 `<plugin-id>:<action>` 语法（G-01）；账本读取与 purge 校验、
  `file.restore` / `file.remove` 全部在内核 root 侧复用 `changes.go` / `filewrite.Restore`
  既有出口，不新开端点、不新增对外写路径（G-31）。`plugin_id` 由 bearer 身份推导，
  请求显式不符即 `E_UNAUTHORIZED`；对外 schema 全部 typed，无 `any` / `object`（G-24）。
  query 需 `system:read`，**回滚执行需 `system:admin` + 既有 confirm 令牌**；幂等由
  条目 `Reversible=false` + tombstone 抑制二次回滚，审计追加 `root.action` 与
  `changes.jsonl`。cmd/kored + privilege + httpapi 三层单测 + 独立验收十项全绿。
- **非破坏性扩展**：既有插件 `requires_kore` 上界（< 0.2.0）继续覆盖 0.1.12，**旧插件不受
  影响**，无需改动或重发；未新增协议主版本、未改 ADR。

## [0.1.11] - 2026-11-30

> 本次是 **fix**（task-407）：CLI 重置管理员口令成功后必须消费一次性管理员凭据文件，
> 与在线改密 `SetCredentialConsumedHook` 对称；不改协议 / 不改宿主写 / 不新增 ADR。
> 0.1.11 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内；只 commit 不 push / 不打 tag /
> 不建 Release。

### Fixed

- **CLI 重置口令不再遗留失效的旧明文凭据**：`kored admin-password --generate` / `--set` /
  `--stdin` / `--hash` 写新哈希成功后，按 `--config` 解析出的本实例 `paths.state_dir`
  删除 `initial-admin-credential`（与首启落点、在线改密消费同源；绝不按空串回退安装根，
  避免隔离实例误删 / 漏删）。删除失败仅告警不阻断，口令已改的事实照常返回；老单行格式
  升级留下的 `.legacy` 备份不误删，重复重置幂等。回归覆盖三模式、幂等、state_dir 与安装根
  分离、`.legacy` 保护与删除失败告警，全部使用 `t.TempDir()` 与 P1/P2 明文代号。

## [0.1.10] - 2026-11-30

> 本次是 **fix**（r70 小白走查两处用户可见卡点，任务卡 task-403）：只改前端文案与
> 提示，不新增宿主写、不改协议、不改行为面。0.1.10 < 0.2.0 仍落在 24 仓
> `requires_kore` 上界内；只 commit 不 push / 不打 tag / 不建 Release。

### Fixed

- **计划任务备份预设不再误导小白建失败任务（N1）**：预设卡说明与填入状态条改为
  明确「命令里的 /var/www、/var/backups 不是 Kore 实际路径，必须先改成你的站点目录
  （数据目录/sites/域名）与备份目录」；命令输入框旁常驻醒目必改警示并把该字段标红，
  输入改好后警示自动消失。后端 `cron.templates` 的同类模板同样覆盖。预设仍保留，
  不要求填 cron 语法。系统 crontab 不注入 `KORE_STATE_DIR`，故不把路径改成变量蒙混。
- **只读位置新建文件不再外泄内部错误（N2）**：`E_INTERNAL` + `read-only file system`
  这类错误在 `errText` 局部归一为白话「这个位置不能写文件，请点到 home 或你的站点
  目录再试」，内部码与英文细节只进 `console.warn` 日志；其它错误（E_CONFLICT、
  单帧上限、解压/改名/batch 等 8 类 hint）保持原样不回归。

## [0.1.9] - 2026-11-29

> 本次是 **fix**（site P1 配套前端，方案 DESIGN-CLEAN-SITE §4 P1）：只改站点视图的
> 结果语义与无 nginx 引导，不新增宿主写、不改协议。0.1.9 < 0.2.0 仍落在 24 仓
> `requires_kore` 上界内；只 commit 不 push / 不打 tag / 不建 Release。

### Fixed

- **网站页不再把「配置已保存」渲染成「站点已建好」**：`site.create` 在 mode=off 时返回
  `status="saved_not_applied"`，前端结果卡片改为「配置已保存 · 未生效」，不再给
  「在浏览器打开 / 复制 hosts」等必然打不开的 CTA；状态栏同步用未生效口径。
- **无 nginx 提示条升级为三选一**：复制安装命令（命令来自后端按 `/etc/os-release` 识别）、
  连接已检测到的 nginx 容器（写 `nginx_mode=docker` 后重新检测）、仅保存配置；
  没有命令/容器时按钮禁用并说明原因，不静默失败。
- **建站向导默认根不再写死 `/var/www`**：默认根父目录由 `site.list.default_root_base`
  回报；用户未手改目录时不提交 `root`，让后端按 `KORE_PLUGIN_DATA` 决定零侵入默认根。
- **E_CONFLICT 提示带具体处理建议**：明确「目标路径上已有不是本插件生成的文件，
  插件不会自动删除或覆盖；请改名或迁移」，不再只说「刷新后重试」。

## [0.1.8] - 2026-11-29

> 本次是 **fix**（hands-on-r51 七条 P2 分诊 task-366 后 lead 裁决：内核 5 条合并一次 bump），按 semver 为 patch。
> 全部是用户可见文案与引导，不改行为面：首启凭据仍只在非 TTY 给路径不打印明文（G-30），
> CSRF 双提交校验逻辑与验证码挑战防暴破行为不修，P2-4 默认路径（零侵入 G-31 / 需 ADR-0023）不修。
> 0.1.8 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内，`make version-check` 不阻断；
> 本次只 commit 不 push / 不打 tag / 不建 Release（发版由 lead 统一组织）。

### Fixed

- **首启凭据读取格式白话化（P2-1 / USABILITY 原则④）**：非 TTY 提示追加
  `请用 cat <凭据路径> 读取，文件为两行：username: 账号、password: 口令。`——与真实凭据格式
  （`credential_format.go` 的 `username: ` / `password: ` 冒号空格前缀）逐字一致，用户照提示即可读到；仍不打印明文（G-30）。
  （首版曾按 task 文案写成等号 `username=`，独立验收判误导后本版改为冒号，避免用户找不到等号格式。）
- **CSRF 失败给「怎么办」（P2-2）**：401 文案改为「CSRF 校验失败：请刷新页面重试；脚本调用请检查请求头为
  X-Kore-CSRF 且与 kore_csrf cookie 一致。」；保留「CSRF」字样避免打破既有 contains 断言，头名与 cookie 名为公开契约。
- **验证码触发引导（P2-3）**：`writeCaptchaRequired` 文案改为「密码错误次数过多，请点登录框右侧的验证码图片
  （看不清请点『换一张』）后再试。」；`writeCaptchaInvalid`（:73）已合规不动，challenge 先于口令的防暴破行为面不修。
- **监控空态死链（P2-6）**：历史曲线空态 hint 的启用入口由不存在的「插件」页改为「软件商店 → 插件管理」，
  并说明「离线安装后……直接建任务会失败」，给可执行的下一步。
- **建站 CTA 打不开怎么办（P2-7）**：建站成功卡片增「复制本机 hosts 行」按钮（一键复制 `127.0.0.1 <domain>`），
  提示补上域名解析与 Windows hosts 路径——未解析域名也能在本机按域名 Host 预览；CTA 行为本身正确不改。
- **版本涟漪与 UI 证据**：`VERSION` / `main.go` / `README.md` / `docs/CORE.md` 同步 0.1.8；web 经 embed 进二进制，
  `make frontend` 重打 `web/dist`；G-28 双端截图 + 三问自评见 `.agents/verify/kore-p2-selfeval.md`。

## [0.1.7] - 2026-11-29

> 本次是 **fix**（宝塔真机实测独立验收 task-351/commit fbb093f 坐实的 G-03 fd≤64 硬红线突破），按 semver 为 patch。
> 修复动机如实记录：实测 `kored` 主壳 `ls /proc/<pid>/fd | wc -l` = 79（shell-only）/82（主壳+插件），
> 超硬红线 15–18 远超噪声。逐项分类定位根因：这 70 个额外 fd **不是 kored 自己打开的**，
> 而是 Linux `execve` 不清空 fd 表、kored 被带大量常驻 fd 的父进程（图形化 harness / supervisor /
> 测试框架）spawn 时继承的无关描述符（Electron app.asar、Chromium shm、GPUCache、leveldb、
> D-Bus/abstract UDS 等）——干净 fd 表启动（等价 systemd）的同一二进制仅 **9** 个 fd。
> 修复只动启动卫生，不调整 G-03 红线口径、不碰监听/插件通道功能、不加 ticker（G-19）、不破薄壳（G-01）。
> 0.1.7 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内，`make version-check` 不阻断；
> 本次不 push / 不打 tag / 不建 Release（发版由 lead 统一组织）。

### Fixed

- **启动关闭继承 fd（G-03 fd≤64 硬红线）**：在 `cmd/kored/main.go` 真正进程入口（早于任何
  Go netpoll / bbolt / HTTP 装配）调用新增的 `closeInheritedFDs()`，关闭 fd≥3 的继承描述符，
  只保留 0/1/2。Linux 实现 `cmd/kored/fd_hygiene_linux.go` 读 `/proc/self/fd` 逐个 `close`，
  非 Linux（Tier B）`fd_hygiene_stub.go` 为 no-op（不引入平台专有 syscall，G-16）。
  只放 `main` 不放 `runServe`：go test 在进程内调 `runServe` 时 netpoll epoll 已就绪，
  关它会 `runtime: netpoll failed`（实测），放 `main` 则测试路径零影响。
- **fd 卫生单测**：`cmd/kored/fd_hygiene_test.go` 用子进程验证「关闭数≥3、计数下降、
  重复调用幂等、stdout 保留」；网络可用性由 60s 隔离实例 healthz/首屏/login 回归覆盖
  （测试二进制内 netpoll 已初始化，不适合在单测里断言 net.Listen）。
- **实测收敛**：同一被污染 harness fd 表下，修复前 fd=79、修复后 fd=9（60s 稳定后采样，
  `GET /-/healthz`=200 / `GET /`=200 / `GET /api/v1/system/info`=401 均正常）；
  fd 组成 9 = 3 socket（主 UDS + 自更新 UDS + TCP LISTEN）+ 1 bbolt `state.db` +
  1 epoll + 1 eventfd + stdin/stdout/stderr，无重复监听、无未关 watch、无 idle 连接。
- **文档口径同步**：`docs/CORE.md` 版本基线与 `README.md` 当前版本更新到 0.1.7；
  G-03 红线口径（≤64）与 ADR-0016 / RESOURCE-MODEL 未改动，红线数值不调整需 lead 裁决。

## [0.1.6] - 2026-11-28

> 本次是 **fix**（round51 C12 隔离 VM 验证发现的通用机制缺陷：账本回滚丢权限），按 semver 为 patch。
> 修复动机如实记录：写前备份固定 0600（不保留源 mode）+ 账本 `file.restore` 用裸 `os.Rename(备份, 目标)`
> 把备份自身 mode 带给目标，导致原本 0644 的 sshd drop-in / nginx vhost 回滚后内容逐字节一致但权限变 0600
> （`.agents/verify/c12-sshdropin-vm.md` §3③ 实证，真机容器内 root 属主下功能不坏，但"逐字节还原"≠"逐属性还原"）。
> 不是新功能，目标只是让既有回滚链正确还原文件属性。0.1.6 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内，
> `make version-check` 不阻断；本次不 push / 不打 tag / 不建 Release（发版由 lead 统一组织）。

### Fixed

- **备份保留源 mode**：`internal/core/filewrite/copyFile` 写副本时创建期 0600、内容落盘后 `Chmod` 成源文件权限
  （备份目录 0700，全文可见性不扩大）。`file.restore` 的 `purge_op` 形状只有 `(备份, 目标)` 两个参数，
  备份文件自身就是原 mode 的唯一载体——这是逐属性还原的前提。
- **账本回滚逐属性还原**：`cmd/kored/changes.go` 的 `purgeKindFileRestore` 不再用裸 `os.Rename`，
  改为调 `internal/core/filewrite.Restore(target, backup)`：读备份属性、校验 mode 落在允许集
  `{0644,0600,0640}`（fail-closed，拒被篡改的宽权限备份），复用包内既有的
  `revertWrite`/`atomicWrite(path, data, mode)` 语义覆盖目标。备份不被消费，重复回滚幂等；
  不改 `purge_op` 协议形状、不改账本登记/审计/原子写语义，不新增依赖。
- **回归用例**：`internal/core/filewrite/filewrite_test.go` 新增备份 mode 保留（0644/0600/0640）、
  `Restore` 逐字节 + mode 一致（sshd drop-in 0644 / nginx vhost 0644 / 0600 片段）、重复回滚幂等、
  0777 备份拒绝还原；`cmd/kored/changes_test.go` 新增完整账本链用例（受控写 → `changes.jsonl` 登记
  `file.restore` → `executePurgeOp` 回滚 → 内容一致且 mode 保持），两类 0644 片段 + 0600 片段全覆盖。
- **文档口径同步**：ADR-0028 §2.1 追加回滚逐属性还原修订（原文 append-only 保留），
  ADR-0053 与 PLUGIN-PROTOCOL 的 `file.restore` 执行体从「rename」订正为「读备份 + atomicWrite(mode)」。

## [0.1.5] - 2026-11-28

> 本次是 **fix**（真机上手演练 round51 发现的 3 个 P1 可用性卡点修复），按 semver 为 patch。
> 修复动机如实记录：round51 隔离实例从零安装→改口令→核心路径真操作（`.agents/verify/hands-on-r51.md`，
> 无 P0）发现纯代码审计看不见的三个卡点——备份页有作业记录时 JS 抛 TypeError 表头渲染失败、
> API 装插件不启用且响应无提示、未启用错误把内部 API 动词甩给用户。不是新功能，目标只是让
> 已声明的能力在"本机实际使用"中真正可用；0.1.5 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内，
> `make version-check` 不阻断。

### Fixed

- **备份页「最近作业」表头 TypeError（P1-1）**：`web/backups.js` 的 `paintJobs` 把字符串 `'thead'`
  直接传给 `add()`/`appendChild`，有作业记录时浏览器抛 2 次
  `TypeError: parameter 1 is not of type 'Node'`（堆栈 `add:57 → paintJobs:745`），表头/作业表渲染失败。
  改为 `add(table, el('thead'))` 创建真实 DOM 节点；浏览器探针（真实 Chromium + 非空 `backup.jobs`）
  断言零 pageerror、表头七列与 1 行作业正确渲染，并以注入旧代码的阴性对照复现原 TypeError。
- **store/install 装完启用态可见（P1-2）**：保留"只装不启"的默认行为（不破坏装而不用场景），
  成功响应新增 `enabled`（安装后 registry 真实状态）与 `hint`（未启用时白话提示到
  「软件商店 → 插件管理」启用，不暴露内部 API 路径）；消除 UI 安装自动启用与 API 直连不一致
  造成的"装了却用不了"。`docs/CORE.md` 同步明确安装≠启用语义。
- **未启用错误文案白话化（P1-3）**：`cmd/kored/serve_daemon_actions.go` 的 `Invoke` 对未启用插件
  不再回「请先 POST /api/v1/plugins/<id>/enable」，改为「插件「<id>」尚未启用，请在
  「软件商店 → 插件管理」里启用后重试」；内部 API 路径只写服务端日志，不进 message / detail
  （detail 会被前端当 hint 展示）。

## [0.1.4] - 2026-11-28

> 本次是 **perf**（性能红线回弹修复），按 semver 为 patch。修复动机如实记录：0.1.3 的 deny
> 突发合并按 key 独立窗口，单一低权 read token 轮转 4 个可 deny 的 GET 端点（credentials /
> scheduler tasks / scheduler runs / migrate export）时，每个 key 各写「前 10 条逐条审计」，
> 4×10=40 次写事务叠加 bbolt 单写者排队，把 c16/N=300 p95 从单 key 的 19–41ms 抬回
> **79.7–105ms**（10/10 越线），击穿 API p95 ≤50ms 硬红线——0.1.3 的性能收益在 key 轮换下
> 大部分丢失（红队报告 `.agents/verify/audit-deny-redteam.md` 场景④）。不是新功能，目标只是
> 回到自身红线内，不宣称超越竞品。

### Performance

- **跨 key 全局逐条写预算**：`capability.denied` 突发窗口新增全局 1s 窗口内的逐条审计写预算
  `DenyGlobalIndividualBudget = DenyBurstThreshold`（10）。预算耗尽后，后续 key 的早期拒绝
  不再各自写 10 条逐条审计，而是走 pending 合并路径，窗口滚动 / 惰性 sweep / `MAX_MERGE`
  触发点补一条带 `count` 的合并记录。单 key 场景（≤10 条）与双 key 场景不受影响，保留取证
  语义与 19–41ms 基线；`MAX_MERGE=1000` 转逐条分支不受预算约束（持续攻击仍逐条可见）。
  审计 `Σ(逐条 + 合并 detail.count) == N` 与告警 `Σ(AlertN) == N` 守恒不变，通知「拒绝即告警」
  语义不变，fail-closed 不变，零新增 goroutine / ticker（G-19）。
- **p95 回弹修复实测**：同口径 4-key 轮换 c16/N=300，p95 从 69.2–78.5ms（基线 5 次）
  降至 10.5–13.7ms（修复后 5 次），连续多次稳定 ≤50ms；单 key 同口径 10.9–13.0ms 不回归；
  双出口守恒审计 Σcount == 告警 count == 708（704 轮换 + 4 触发 flush）精确守恒。
- **内核版本 0.1.3 → 0.1.4**：`Makefile` VERSION、`cmd/kored/main.go` 默认值与 `docs/CORE.md`
  版本基线同步；0.1.4 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内，`make version-check` 不阻断。

## [0.1.3] - 2026-11-28

> 本次是 **perf**（性能修复），按 semver 为 patch。修复动机如实记录：真 `capability.denied` 路径存在
> 1:1 审计写放大（1 条审计 + 1 次告警读改写事务/拒绝），并发 16 拒绝实测 p95=158ms，**击穿 API
> p95 ≤ 50ms 硬红线**（`docs/V1-GOALS.md` / `docs/PLAN.md` / `docs/ROADMAP.md`），是认证后低权 DoS 向量。
> 不是新功能，也不宣称超越竞品——目标只是回到自身红线内。

### Performance

- **审计写放大优化**：`capability.denied` 出口接入突发合并器——同一 `subject+plugin+target+capability+reason`
  的 1s 窗口内前 10 条逐条审计，第 11 条起合并为 detail 带 `count`/`window_ms`/`first_at`/`last_at`
  的记录；单窗口聚合上限 `MAX_MERGE=1000` 后转逐条（合并不掩盖持续攻击）。纯内存 `sync.Mutex` +
  惰性 sweep，零 goroutine / ticker（G-19）。审计记录**不新增顶层字段、不升 schema**，旧记录兼容；
  web/audit.js 的通用 `detailText` 摊平即可显示，前端零改动。
- **告警同源聚合**：`noteDeniedAlert` 与审计共用同一突发窗口判断，窗口触发点一次 `PutAlertCounted(n)`
  累加 n 次拒绝计数，替代每拒绝一次一次 `PutAlert` 读改写事务 + fsync；通知通道同点派发一次，消除通知风暴。
- **审计按量上限**：新增 `audit.max_records`（默认 100000，0 关闭），内置 `audit.clean` 任务在按龄清理后
  从最旧端删除超额记录，单次受 `audit.clean_batch` 限制；删除原因（`trim_deleted`）写审计可追溯，
  封住高频拒绝的磁盘 DoS 维度。
- **内核版本 0.1.2 → 0.1.3**：`Makefile` 的 `VERSION`、`cmd/kored/main.go` 内置默认值与 `docs/CORE.md`
  版本基线同步；0.1.3 < 0.2.0 仍落在 24 仓 `requires_kore` 上界内，`make version-check` 不阻断。

## [0.1.2] - 2026-11-27

> **版本口径（如实记录，不隐瞒张力）**：本次是 **feat**，按 semver 应为 **minor 0.2.0**；但 24 个插件仓的
> `info.json.requires_kore` 上界一律 `<0.2.0`（48/48 行零例外），内核升 0.2.0 会让全部插件在
> `make version-check` / 安装期 `E_UNSUPPORTED` 判定中被阻断。经生态兼容折中，**以 patch 0.1.2 发布**。
> 这是兼容性约束压过 semver 的例外，不是"本次没有新功能"。

### Added

- **API token 可选 IP / CIDR 绑定**：token 可声明 `allowed_cidrs`，仅放行来源 IP 命中这些 CIDR 的请求；
  `allowed_cidrs` 缺省 / 为空时行为与旧 token 完全一致——**向后兼容，旧 token 不限制来源**。
- **`PUT /api/v1/security/tokens/{id}`**：新增按 id 更新已有 token（用于调整 CIDR 绑定等属性）。内核
  HTTP API 端点计数由 72 增至 **73**（口径见 `docs/CORE.md` §2.4 / §12.2）。
- **静默自更新能力（ADR-0058 / ADR-0059，M1–M5）**：本机专用更新链落地——① **UDS-only 专用端点**
  `POST /api/v1/system/self-update`（独立于公开门与主 mux，`SO_PEERCRED` uid∈{0, kored 运行 uid} + 单一
  专用能力 `system:self_update`，不含 6 项 admin、不进会话能力集，审计 fail-closed；公开会话门零变化）；
  ② **进程内更新编排**（kored 自身直接调 installer / upgrade 原语，不经 HTTP、不自连接、不另起常驻进程）；
  ③ **M3 批量更新编排器**：读已验签索引算待更新项 → 按 `depends_on` 依赖序逐条调现有单条 store/install
  （download 分支）→ 复用 `reloadOne` 热重载 → 汇总 + 失败分诊，单条失败不整批回滚、失败项可单条重试且
  不 reload 失败项，**不新增对外 schema**（批量 `items[]` API 留完整期评估）；④ **scheduler 内置
  `update.check` 任务**（挂在唯一 ticker，不新增周期源）；⑤ **本地更新状态文件**
  `<state>/update-state.json`（0600、原子写、`changes.jsonl` 账本可回滚，全系统唯一安装目录外写入豁免）；
  ⑥ **用户显式启用的更新源**（默认关闭 / 源地址默认空）。**边界如实记录，不夸大**：更新源默认关闭，
  未显式启用时零出站（符合 G-10）；内置 `update.check` 默认禁用且 `IsOffline` 短路（离线零出站、零报错）；
  验签失败带 `requires_restart:true`、本次不更新；内核升级所需的 **root systemd 服务安装须在执行时单独确认**
  （设计口径授权 ≠ 执行授权，本能力不代授权）。口径逐条见 `docs/CORE.md` / `docs/DATA-MODEL.md` 对应段。

### Changed

- **内核版本 0.1.1 → 0.1.2**：`Makefile` 的 `VERSION`、`cmd/kored/main.go` 内置默认值与 `docs/CORE.md`
  版本基线同步；`make version-check` 实测确认 0.1.2 仍落在 24 仓 `requires_kore` 区间内，不触发上界阻断。
  版本基线沿革不变：`0.1.1` 仍是首个含 `file_write` 受控写的内核版本。

## [0.1.1] - 2026-11-26

开源工程标准化补齐：七语言（zh/en/es/fr/de/ru/pt）`DETAIL` 文档与 `locale/*.json`、README 语言切换行与 star 提示、Git Flow 分支模型与 SSH 签名约定、六语言 `SECURITY` 译文、`.github/dependabot.yml` 与 `CODEOWNERS`；无日语文件、无死链，JSON 与 `docs-check` 门禁通过。

> **发布资产口径（瘦包，2026-11-26）**：`kore` 仓 release 只挂 `kored` 静态二进制 + `checksums.txt`（见 `docs/OPEN-SOURCE.md` §8、`docs/REPOS.md` §7.3），**不是全跟踪树源码归档**。`dist/kore-0.1.1.tar.gz` 只打包这两个发布资产，不含 `.agents/verify/screenshots/` 等证据截图或运行态数据；tag 的 peeled sha 必须等于该包的构建 HEAD。

首个 MVP 版本，覆盖 M0（文档与骨架）与 M1（内核骨架 + 首个插件）。
**0.1.0 从未发布**（仓库与远端都没有内核 tag），首个发布版本直接定为 `0.1.1`：
它是首个含 `file_write` 受控写的内核版本，与插件 `requires_kore` 的下界自洽（见下）。

### Added

- **公开 SDK `pkg/pluginapi/v0.2.0`**（annotated tag，2026-11-24）：`file_write` 受控写协议（ADR-0052 K2/K3）——`FileWrite` 声明、`ValidateFileWrite`、`FileWritePrefixClasses`（当前唯一类别 `nginx.conf.d`）、`MaxFileWriteContentBytes`（256 KiB 硬顶）、nginx 片段指令 allowlist（`ValidateNginxVHost`）、`FileWriteOptionsWithDirs`（证书/口令目录注入）；root_action 变更账本字段 `writes_host` / `target` / `purge_op` 与结构化回滚白名单（ADR-0023 §3.4）。**纯加法**：新字段一律 `omitempty`，exec 动作的声明与请求形状不变，旧插件在新内核上行为不变；用 `file_write` 的插件依赖新内核 → 由 `requires_kore >=0.1.1` 表达，不是破坏性协议改动（协议仍是 `kore.plugin.v1`，不需要主版本递增）。
- **公开 SDK `pkg/pluginapi/v0.3.0`**（annotated tag，2026-11-24）：受控删除协议层（ADR-0053）——`FileDelete{prefix_class}` 声明、`ValidateFileDelete` / `ValidateFileDeleteTarget` / `FileDeletePath` / `ValidateFileDeleteRequest`，以及 `RootAction.FileDelete`（`json:"file_delete,omitempty"`，与 `file_write` 互斥、不得与 `argv` 并存）。**纯加法**：既有 `file_write` / exec 动作的声明与请求形状不变，`file_delete` 缺省时行为与 v0.2.0 完全一致，协议仍是 `kore.plugin.v1`——按 RELEASE.md §1「feat → minor +1」从 0.2.0 升 0.3.0，不是 breaking、不动主版本。用 `file_delete` 的插件依赖含该原语的内核，`requires_kore` 下界须覆盖首个含受控删除的内核版本（0.1.1）；`make version-check` 对 `file_write` / `file_delete` **分别**断言下界 ≥0.1.1（G-14）。
- **通知通道多路外发（ADR-0054 §5）**：告警除站内铃铛外，可按「来源 + 级别」推送到 Webhook（自定义请求头 / JSON 模板）、邮件（SMTP，STARTTLS/SSL/明文）、企业微信 / 钉钉 / 飞书群机器人（钉钉、飞书支持加签）。全部走标准库 `net/http` + `net/smtp`，未新增第三方依赖；新建通道默认未启用（先测试、再启用），密钥与口令只存进程内存、日志与投递记录只记脱敏主机名与失败原因。端点：`GET/POST /api/v1/webhook`、`PATCH/DELETE /api/v1/webhook/{id}`、`POST /api/v1/webhook/{id}/test`。
- **文档基线（M0）**：VISION / ARCHITECTURE / CORE / PLUGIN-PROTOCOL / RESOURCE-MODEL / DATA-MODEL / FRONTEND / SECURITY / ROADMAP / PLAN / GLOSSARY，以及 ADR 决策记录体系。
- **公开 SDK**：`pkg/pluginapi` 作为独立嵌套 module（根 `go.mod` 用 `replace => ./` 指向），插件只依赖该包。
- **内核六模块（M1）**：`config` / `store` / `auth` / `httpapi` / `registry` / `supervisor` 落地；`bus` / `installer` / `market` 由后续里程碑补齐。
- **内核定时任务（ADR-0019）**：新增 `internal/core/scheduler`（单一 ticker，30s 检查）——5 段表达式自写解析（零依赖）、`state.db` 的 `scheduler_tasks` / `scheduler_runs` 任务与执行记录、停机错过不补跑、同任务不并发、单任务超时；`cert_renew` 迁移为内置任务（`cert.renew_due`），G-19 白名单由"仅 `cert_renew`"泛化为"仅 `scheduler`"；新增 4 个 `system:admin` 端点（`GET/POST /api/v1/scheduler/tasks`、`POST .../{id}/run`、`DELETE .../{id}`）。
- **门禁体系**：`make check` 七段聚合门禁（docs-check / 依赖白名单 / 薄壳边界 / 跨仓库边界 / 口径唯一性 / 台账 / worktree 卫生）；本次新增第 8 段 `oss-check`。
- **i18n 骨架（中文为主，英文为辅；ADR-0021）**：新增 `web/i18n.js`（`t()` / `setLocale()` / `onChange()`，零依赖）与 `web/i18n/zh-CN.js`（52 键：18 项导航 + 分组/抽屉 + 通用组件 + 设置页）、`web/i18n/en-US.js`（对应英文，缺项回退中文）；导航标签、分组标题、「更多」抽屉、搜索入口与设置页语言选择器走 `t()`；默认 `zh-CN`、不猜浏览器语言，选择写 `localStorage`，`en-US` 切语言时才懒加载；`make frontend` 新增 i18n 两文件 gzip ≤ 3 KiB 硬校验。G-11 的 i18n 非目标同步收窄为「不做全量框架」，FRONTEND / VISION / USABILITY / PLUGIN-MATURITY 等同轮对齐。
- **门禁扩至 9 段**：新增第 9 段 `case-check`（大小写一致性：module 路径全小写、无同目录大小写冲突、插件 id 小写、文档 URL owner 小写）。
- **首个插件**：`kore-plugin-echo` 独立仓库，验证 `info.json` + `Makefile dist` + `CHANGELOG` 三件套与 pluginapi 调用链。
- **开源资产**：MIT `LICENSE`、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、披露政策 `SECURITY.md`、本 `CHANGELOG.md`、`.github/` CI 与 Issue/PR 模板、`make oss-check`。
- **仓库级开源资产补到 25 个兄弟仓**（24 个插件仓 + `kore-plugins`）：每仓九件套（`CONTRIBUTING` / `SECURITY` / `CODE_OF_CONDUCT` / `AGENTS` / PR 模板 / issue 模板三件 / `ci.yml` / README 开源段）；唯一真源 `scripts/plugin-templates/`（`plugin-repo/` + `index-repo/`），配套 `scripts/plugin-oss-sync.sh`（幂等渲染）与 `scripts/plugin-oss-check.sh`（跨仓校验），并接入 `make check` **第 13 段**作为阻断级门禁。
- **门禁扩至 13 段**：新增第 13 段 `plugin-oss-check`（逐仓校验 25 个兄弟仓九件套存在、README 标记块、`LICENSE` 与 `kore` 逐字一致、`ci.yml` 少触发）；`make check` 现在是 docs / 依赖与兼容基线 / 薄壳 / 跨仓 / 口径 / 台账 / worktree / oss / 大小写 / 首屏 / 零侵入 / 明文凭据 / 插件仓九件套 13 段。

### Changed
- **受控删除原语 `file_delete`（ADR-0053，新增）**：补上「内核只有受控写、没有受控删除」的缺口——`site` 迁移到 `file_write` 后建站走通道，但删站/停用/启用仍靠目录内 `os.Remove` / `os.Rename`，装 root 后 `kore-site` 对 `/etc/nginx/conf.d/` 无写权限，三条全 DAC 失败。新增协议声明 `file_delete{prefix_class}`（与 `file_write` 对称、二者互斥、不得带静态 `purge_op`）、`internal/core/filewrite.Delete`（校验 → 路径锁 → **删前**属主复核 → **强制备份**（失败即中止）→ 审计 fail-closed → unlink → fsync(dir)）、`privilege.executeFileDelete` 分派（不走 `os/exec`，未装配 `E_UNSUPPORTED` / 非 root `E_NEED_ROOT` / 带正文 `E_INVALID` / 目标不存在 `E_NOTFOUND`）与 `cmd/kored` 装配（与写共用 `<state>/backups`）。**删除不设 `irreversible`**：不可逆性由强制备份消解，账本 `purge_op` 恒为 `file.restore(备份, 原路径)`，不新增 purge kind。**否决**复用 `purge_op`（无类别约束，等于把任意路径删除器发给插件）与写空片段（协议拒空正文，且 nginx 仍 include，文件还在）。测试覆盖通道成功 + 审计 begin/end + 备份内容完整 + `purge_op` 形状、非 root、删他人片段、删不存在、带正文、未装配，并以「备份失败必须中止」做反例自证。


- **内核 `VERSION` 0.1.0 → 0.1.1（G-14 自洽）**：`Makefile` 的 `VERSION` 与 `cmd/kored/main.go` 的内置默认值都提到 0.1.1，与 `kore-plugin-site` 的 `requires_kore`（`>=0.1.1 <0.2.0`）对齐——此前内核自称 0.1.0、却让自己的插件声明只接受 ≥0.1.1，安装期必然 `E_UNSUPPORTED`。新增 `make version-check`（G-14 断言：`VERSION` ↔ `main.go` 默认值 ↔ 24 个插件 `requires_kore` 区间，`file_write` 插件下界必须 ≥0.1.1），并用反例自证（把 `VERSION` 回填 0.1.0 → site 一行 `[FAIL]`、exit 2）。文档同步：`VISION` / `ARCHITECTURE` / `CORE` 的版本基线、`REPOS §5` 的兼容矩阵注记。
- **特权动作改为内核直接执行（ADR-0049）**：移除 `systemd-run` / polkit 中间层，`internal/core/privilege` 用 `os/exec` 直接执行固定 argv（不经 shell、`LC_ALL=C`、1 MiB 输出截断不变），新增 `internal/platform/procgroup{,_unix,_other}.go` 收口 `Setpgid` + `kill(-pgid, SIGKILL)`（超时 / 取消回收整棵进程树，非 Unix 显式 `E_UPSTREAM` 拒绝，禁止静默降级）。**两个缺陷同时修复**：`exit_code` 改为透传被调命令真实退出码（`exit 42` → 42，不再是中间层退出码）；无 systemd 宿主（容器 / Alpine / Tier B）不再返回 `E_NO_SYSTEMD`（常量保留做协议兼容、不再触发）。保留项不变：ADR-0022 三级形状校验、`ValidateAction` + `info.json` 声明 + 安装确认、`Root()` 判定、不可逆动作一次性 confirm 令牌、审计 fail-closed、插件降权 + `Credential` 清空补充组。测试覆盖真实退出码、父子进程组回收（`pgrep -g`）、无 systemd 执行，并用「去掉 `Setpgid` → 用例 FAIL」做反例自证。
- **根文档补到逐插件粒度**：`docs/OPEN-SOURCE.md` 新增「多仓开源资产矩阵」（26 仓 × 10 类资产）、「插件仓开源资产规范（九件套）」、「名称与标识」、「贡献者路径（good first issue / 插件作者 / 维护者）」，并把安全时限统一到根 `SECURITY.md` 的 **72 小时确认 / 90 天协调披露**（删除旧的 48h / 7d / 30d 表述）；`docs/PLUGIN-CATALOG.md` 新增 §15 逐插件开源信息（20 个产品插件 × 仓库 / Issues / Releases / 维护状态 / 验证方式，`echo` 单列为验证件不参与评级）；`docs/REPOS.md` 仓库清单加「开源资产」列并新增规则 **R9 开源资产自包含**，发布流程补每仓 release 资产（`tar.gz` + `.sha256`）与 CI tag 触发说明；`docs/PLUGIN-SDK.md` 新增九件套清单；`docs/README.md`、根 `README.md`、`CONTRIBUTING.md`（10 段 → 13 段）、`AGENTS.md` G-26、`.agents/QUALITY-GATES.md` G19、`.github/PULL_REQUEST_TEMPLATE.md`、`.github/workflows/ci.yml`（job 名 8 → 13 segments）同轮对齐。
- **CI 少触发口径统一**：26 个仓（`kore` + 24 插件仓 + `kore-plugins`）都配 CI，但只在 `push main` / tag / `pull_request` / `workflow_dispatch` 时跑；日常 feature 分支 push 不跑，Gitea 不配 CI。日常反馈以本地 `make check`（13 段）为主，CI 只做合入兜底；`make idle` / `make budget-check` 需要真实进程，仍归本地与里程碑门禁。
- **仓库归属与权威源（ADR-0024）**：文档区分「版权人 `pengtang1024`」与「仓库归属 `kore-pl` 组织」，明确自建 Gitea `gitea.iouf.cn/kore-pl` 为唯一权威源、GitHub / gitee 为镜像，issue / PR 只在 Gitea 更新；module 路径保持 `github.com/pengtang1024/...` 不变。

### Fixed

- **`make version-check` 只断言 `file_write`、漏掉第二个受控原语 `file_delete`（2026-11-24）**：`site` 的 `vhost-delete` 已声明 `file_delete`，但 G-14 门禁只扫描 `"file_write":`，一个下界仍是 `>=0.1.0` 的插件声明受控删除也能过门禁，装到不含该原语的内核上才 `E_INVALID`——与 2026-11-24 `file_write` 事故同型（判据只覆盖第一个原语）。补 `/"file_delete"[ \t]*:/ { fd[FILENAME]=1 }` 检测与「下界 ≥0.1.1」断言（文案：受控删除自首个含该原语的内核版本起支持），OK 行标注 `← file_delete`；同时逐个核实 `writes_host` / `purge_op` / `irreversible` 属 0.1.1 边界之前的 root_action 基线协议，**不另加断言**（给它们造 ≥0.1.1 会误判 4 个声明 `irreversible` 的插件）。用隔离副本四例自证：`file_delete`+`>=0.1.0` → `[FAIL]` exit 2 / `file_write`+`>=0.1.0` → exit 2（既有断言未放宽）/ 删掉 `vhost-delete`+`>=0.1.0` → exit 0 / `file_delete`+`>=0.1.1` → exit 0。
- **HTTP 业务方法名校验（2026-11-23）**：`validateMethod` 的方法段此前只允许小写，插件按自身命名声明的方法（如 `site.bindSSL` / `site.setRewrite`）经 `POST /api/v1/invoke` 会被 400 拒绝；现放宽为「段首小写、段内允许 camelCase」，与插件方法注册表一致，既有纯小写方法不受影响。
- **SDK 发布链（2026-11-22）**：`pkg/pluginapi/v0.1.0` 打 tag 时 `go.mod` 仍是旧 module 路径（`github.com/kore-project/...`），干净目录无法消费；发布物不可改写（proxy / sumdb 已缓存），改为 `retract v0.1.0` 并发布 `pkg/pluginapi/v0.1.1`，`kore-plugin-echo` 同步升到 `v0.1.1`。

### Security

- 安全漏洞披露流程见根 [SECURITY.md](SECURITY.md)；设计文档见 [docs/SECURITY.md](docs/SECURITY.md)。

[0.1.1]: https://github.com/kore-pl/kore/releases/tag/v0.1.1
