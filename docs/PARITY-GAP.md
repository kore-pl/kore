> 状态: active · 归属: lead · 更新: 2026-11-30 · 里程碑: M5（版本 v0.1.13；v1.0 gate 未开考）

# PARITY-GAP — 现状 vs 目标：对标宝塔 / 1Panel 专业版的差距账

本文件只回答一个问题：**按「对标宝塔 / 1Panel 专业版」的能力覆盖面口径，现在还差什么、差多少、下一步推不推。** 它是 2026-11-30 的现场快照，不是承诺书。

## 0. 口径与基线

- **快照基线**：`kore` HEAD `f14b502`（2026-11-30，本卡现场采集基线）、最新 tag `v0.1.13`（`Makefile:29` 的 `VERSION ?= 0.1.13`）。全部数字与证据为当日现场采集，命令见 §4。
- **22 能力域 = 14 生产级 + 8 基础级 + 6 项明确不做**：20 个产品插件承载 22 域（`site` 一仓覆盖站点 / 域名 / 反代 3 域），`echo` 为验证件不评级，另有 `discover` / `process` / `terminal` 3 个支撑件，合计 **24 个插件仓**。来源 [FEATURE-PARITY.md](./FEATURE-PARITY.md):12、[PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md):81-90。
- **域数 vs 插件数**：14 个生产级域由 12 个生产级插件承载（`site` 覆盖 3 域）；8 个基础级域与 8 个基础级插件一一对应。两种说法不矛盾，本账按「域」计数、按「仓」列证据。
- **v1.0 = Linux GA**：macOS 12+ / Windows 10 1809+ 仅 preview（交叉编译 + 基础链路），不计入 v1.0 gate（[ROADMAP.md](./ROADMAP.md):14）。
- **状态定义**：`已交付` = 代码在且核心动作有验收；`部分交付` = 主干可用、明确边界未做；`未取证` = 实现可能存在但缺可复核证据；`不做` = G-11 非目标或已裁决不做。**已实现只认代码事实（file:line / commit）与现场命令**，不认文档宣称。
- **分级口径的三处差异（不掩盖，否则会读错表）**：① 产品分级真源 = [PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md):81-90 的 **12 生产级 / 8 基础级**，本账「等级」列采用，`waf` 仍记基础级；② **`depth_level` 必须分两个镜头**：**已发布索引 18 production / 6 basic**（basic：`integrity`、`dns`、`runtime-node`、`runtime-python`、`db-postgres`、`container`），**仓库 `info.json` 现场 21 production / 3 basic**（basic：`integrity`、`runtime-node`、`runtime-python`）——`dns` / `container` / `db-postgres` 三仓仓库已升 production、索引尚未收录；`waf` 已由 `1c1b58d` 升 production 并补四类 boundary、`echo` 亦为 production，但产品分级表尚未回写；③ [PLUGIN-MATURITY.md](./PLUGIN-MATURITY.md):70 旧述「`basic` 已清零」已被现场推翻（索引仍有 6 仓 basic、仓库仍有 3 仓 basic）。差异按 ADR-0045 随各仓自然发版收敛；**三仓「待收录」会触发 `make presets-check` 的 G-20 depth 不一致 FAIL（`scripts/depth-level-pending.txt` 当前为空），见 §1.2。**
- **上一版（2026-11-22、HEAD `e2043da`）整体作废**：那是插件仓尚未落地时的快照，与当前 HEAD 的事实冲突，不再引用（需要追溯看 git 历史）。[README.md](./README.md):40 与 `docs/site/build-index.sh:34` 仍按同一路径引用本文件，故本版按当前 HEAD 全量重算。

## 1. 现状盘点

### 1.1 22 能力域逐行

证据列可复跑：`info.json` 给 `version` / `depth_level`，方法行给分发入口；批量命令见 §4。

| 能力域 | 承载插件（版本） | 等级 | 现状 | 证据（file:line） |
| --- | --- | --- | --- | --- |
| 站点管理 | site 0.9.0 | 生产级 | 已交付：建 / 删 / 启停 / 目录 / 日志归属 + 伪静态 / 反代 / 重定向 / PHP 绑定（23 动词） | `../kore-plugin-site/siteverbs.go:14` |
| 域名与伪静态 | site 0.9.0 | 生产级 | 已交付：域名绑定 + 8 个常用模板（WP / Laravel / ThinkPHP 等），其余用户自填 | 同上 `setRewrite` / `getRewrite` |
| 反向代理 | site 0.9.0 | 生产级 | 已交付：upstream + 路径规则；复用宿主 nginx / caddy，不捆绑 web server | 同上 `setProxy` / `unsetProxy` |
| SSL 证书与自动续期 | ssl 0.8.1 | 生产级 | 已交付：ACME 签发 / 续期 / 自签 / 导入 / HTTPS 强制；生产 CA 未验（G05） | `../kore-plugin-ssl/methods.go:75` |
| PHP 运行时 | runtime-php 0.4.0 | 生产级 | 已交付：多版本切换 + 7 个 `guard.*` + `ext.*` | `../kore-plugin-runtime-php/internal/phpop/call.go:94` |
| Node 运行时 | runtime-node 0.4.1 | 基础级 | 已交付：`guard.*` + `use` + `ext.*`；边界用例延 v1.1 | `../kore-plugin-runtime-node/internal/nodeop/call.go:94` |
| Python 运行时 | runtime-python 0.5.0 | 基础级 | 已交付：venv + pip + `guard.*` + `ext.*`；边界用例延 v1.1 | `../kore-plugin-runtime-python/internal/pyop/call.go:102` |
| MySQL/MariaDB | db-mysql 0.5.3 | 生产级 | 已交付：实例 / 库表 / 慢查询 / `exec` / 备份钩子 | `../kore-plugin-db-mysql/internal/mysqlop/call.go:63` |
| PostgreSQL | db-postgres 0.6.1 | 基础级 | 已交付：实例 / 库 / `exec` / 逻辑备份；主从刻意不做（C16） | `../kore-plugin-db-postgres/internal/pgop/call.go:69` |
| Redis | redis 0.6.1 | 生产级 | 已交付：实例 / 键扫描（默认限 1 万键）/ 内存策略；危险动词显式拒绝 | `../kore-plugin-redis/internal/redisop/call.go:83` |
| 文件管理 | file 0.3.7 | 生产级 | 已交付：浏览 / 编辑 / 上传 / 解压 / 权限；限站点根 + 白名单目录 | `../kore-plugin-file/internal/fileop/call.go:73` |
| 计划任务 cron | cron 0.9.1 | 生产级 | 已交付：任务增删改查 + 启停 + 模板 + 批量 + 迁移 + 执行日志 | `../kore-plugin-cron/methods.go:110` |
| 系统监控与告警 | monitor 0.6.0 | 生产级 | 已交付：采样 / 进程 / 磁盘 / 温度 + 阈值 + 5 条通知通道；30 天留存不做（G12） | `../kore-plugin-monitor/methods.go:82` |
| 防火墙 / 端口 | firewall 0.3.2 | 生产级 | 已交付：规则 / 端口 / IP 黑白名单 / 防爆破；只管理 `kore:` 注释段 | `../kore-plugin-firewall/internal/fwop/call.go:13` |
| WAF | waf 0.6.0 | 基础级 | 部分交付：规则引擎 / 拦截日志 / 封禁已交付；HTTP 层（CC / UA / URL 白名单）未做（G02） | `../kore-plugin-waf/internal/wafop/call.go:101` |
| SSH 加固 | ssh-guard 0.5.3 | 基础级 | 部分交付：审计 / 失败封禁 / apply-hardening / rollback；真写宿主 sshd + reload 待授权（G14） | `../kore-plugin-ssh-guard/methods.go:84` |
| 木马 / 文件完整性 | integrity 0.6.1 | 基础级 | 已交付：哈希基线 / 校验 / 恢复 / 周期检查；不做病毒特征库 | `../kore-plugin-integrity/methods.go:54` |
| 备份（本地） | backup 0.6.0 | 生产级 | 已交付：创建 / 恢复 / 校验 / 保留 / 下载 / 入站上传 / 任务 / 定时；S3 与异地不做（G-11） | `../kore-plugin-backup/internal/backupop/call.go:60` |
| 日志查看分析 | logs 0.5.5 | 生产级 | 已交付：来源 / tail / 检索 / 统计 / 跟随 / 轮转 / 聚合 / 清理 | `../kore-plugin-logs/methods.go:545` |
| 一键部署应用 | app-deploy 0.4.2 | 生产级 | 已交付：模板 / 部署 / 上传 / 升级 / 启停 / 日志 / 回滚 | `../kore-plugin-app-deploy/internal/apop/call.go:80` |
| DNS | dns 0.5.4 | 基础级 | 部分交付：区域与记录 CRUD；zone 增删 / DNSSEC 刻意不做（C5） | `../kore-plugin-dns/methods.go:84` |
| 容器管理 | container 0.6.2 | 基础级 | 部分交付：list / inspect / logs / start / stats / exec / health；compose 编排不做（C6） | `../kore-plugin-container/internal/containerop/call.go:84` |

合计：**22 / 22 域有承载插件**，其中产品分级仍为生产级 14、基础级 8；**边界用例现场仅 `runtime-node` / `runtime-python` 两仓缺**（G03），**生产级收录账见 G10（索引 18/6、仓库 21/3，三仓待收录）**。

### 1.2 仓库、索引与门禁对账

- **24 / 24 仓在索引中**：`../kore-plugins/index/plugins.json` 共 24 条。**索引版本 ↔ 仓库 `info.json` 版本：21 一致 / 3 在途**——`dns`（索 0.5.3 / 仓 0.5.4）、`container`（索 0.6.1 / 仓 0.6.2）、`db-postgres`（索 0.6.0 / 仓 0.6.1）三仓仓库已发版、索引待收录。复跑见 §4。
- **`depth_level` 两个镜头（不合成一个数）**：**已发布索引 18 production / 6 basic**（basic：`integrity`、`dns`、`runtime-node`、`runtime-python`、`db-postgres`、`container`）；**仓库 `info.json` 现场 21 production / 3 basic**（basic：`integrity`、`runtime-node`、`runtime-python`）。差异即上述三仓「仓库已升级 production、索引尚未收录」。**这 3 条不在 `scripts/depth-level-pending.txt`（当前为空）里，`make presets-check` 的 G-20 depth 一致性会判 FAIL（阻断）**；必须走索引收录 + 重签闭环，不能靠改文档或加豁免绕过。
- **G-20 判据物**：`tests/fault/` 24 / 24 仓有；`tests/boundary/` 22 / 24 仓有，缺 `runtime-node` / `runtime-python` 两仓（G03）。
- **内核侧**：`internal/core/` 15 个包、HTTP API 73 端点（66 业务 + 7 store）、8 个场景预设；单实例主壳空载 13.18 MiB、首屏 59,709 B gzip、单二进制 9.99 MiB（`.agents/verify/v1-budget-measure.md` §1）。
- **发布态**：`kore` `v0.1.13` 三端（Gitea / GitHub / Gitee）main 与 tag 一致、ahead / behind 全 0；24 条下载 URL 全 200 且 sha 与索引一致（`.agents/verify/delivery-final-r80.md` §1、§3.1）。
- **门禁**：`bash scripts/docs-check.sh` = 5 pass / 1 warn / 0 fail（既有 WARN 为 11 份文档行数越界，与本文件无关）。

### 1.3 内核与平台机制（不构成能力域，但决定能力上限）

| 机制 | 现状 | 证据 |
| --- | --- | --- |
| 薄壳调度 | 15 包，`internal/core` 不含业务；插件独立进程 + systemd / cgroup | [ARCHITECTURE.md](./ARCHITECTURE.md) |
| 插件协议 | `kore.plugin.v1`，UDS + 帧协议，`lifecycle` 三值 | [PLUGIN-PROTOCOL.md](./PLUGIN-PROTOCOL.md) |
| 商店 | 静态索引 + 内置公钥验签（索引级） | `internal/core/market/verify.go:41`、`internal/core/market/market.go:92` |
| 预设 | 8 个场景预设，首装一次装齐 | `../kore-plugins/presets/*.json` |
| 审计 / 告警 | 操作审计 + 5 通道告警（Webhook / 邮件 / 企微 / 钉钉 / 飞书） | `internal/core/httpapi/alerts.go`、`webhook.go` |
| 自升级 / 重启 | UDS-only self-update、重启确认令牌 | ADR-0056 / ADR-0058 |

## 2. 差距账

判据：只列**当前仍然存在**的差距；G04 按 task-1 要求保留 1 条「已闭环」留痕，其余闭环记录留在 [FEATURE-GAP-BACKLOG.md](./FEATURE-GAP-BACKLOG.md) 各 C 项。共 **14 条**：待推进 6、外部资源或授权受阻 2、不排期或不做 3、不可比项 1、文档回写 1、已闭环 1。

| ID | 差距 | 现状与证据 | 影响 | 是否计划推进 |
| --- | --- | --- | --- | --- |
| G01 | 架构不可比 | 薄壳 + 独立插件进程 + 宿主复用（nginx / MySQL / PHP 均为宿主已装）；BT / 1Panel 是单体面板自带或深度集成 LNMP。见 [ARCHITECTURE.md](./ARCHITECTURE.md) 与 [FEATURE-PARITY.md](./FEATURE-PARITY.md):202 | 功能「覆盖数」可比，「开箱即用度 / 生态聚合 / 一键装齐」不可直接比；资源要按「主壳 RSS vs 面板整栈 RSS」分列 | 不消除（设计选择）——文案标「不可比项」，不折算成优势或差距 |
| G02 | WAF 无 L7 流量层规则 | 规则编辑器 / 日志 / 封禁已交付；CC、UA 黑白名单、URL 白名单等 HTTP 层规则缺，`web/waf.js:1141` 明示需宿主 ModSecurity / Naxsi。C4 记录同结论 | 专业版 WAF 的核心卖点只覆盖一半：应用层规则有、流量层没有，不能对高强度 CC 场景作承诺 | 不排期；补齐需新 ADR 越过 ADR-0023 零侵入边界，先提案再评估 |
| G03 | 2 个基础级仓缺 `tests/boundary/` | 缺的 2 仓：`runtime-node`（0.4.1）、`runtime-python`（0.5.0）；`container` / `db-postgres` / `dns` / `integrity` / `ssh-guard` 已有真实 boundary 用例，`tests/fault/` 24 / 24 仓有。现场目录探测见 §4 | G-20 判据①对这两仓「升生产级」未闭环；索引侧这两仓仍 basic | 是（v1.1，ADR-0045 随各仓自然发版补，不单独冻版） |
| G04 | 包级 ed25519 验签未实现 → **已裁决并落地（ADR-0063：B 案退役 + CLI `--sha256` 收紧）** | ADR-0063 采纳 B：`signature.go`（`ReadSignature` / `hasSignature`）已删、`plugins` 记录 `signed` 字段已删、`plugins.allow_unsigned` 退役（旧键只 WARN）；商店路径「篡改包拒装」由**已验签索引声明的 sha256**承担，CLI `install --package` 必须显式 `--sha256`（缺失/非法退出码 2，不符 `ErrChecksum` 拒绝） | ROADMAP M5 退出条件已改成可验证表述；残余：第三方发布者自带签名能力本轮放弃，待 §8 复审条件触发重开 | 已闭环（ADR-0063；证据 `.agents/verify/sig-retire.md`） |
| G05 | C2 生产 CA 真签发未验证 | 本地回环独立 mock CA 真签发 PASS（`c4c7f30` / `7a8d8b6`）；生产 CA 受四类外部资源限制：真实域名 + DNS 控制权、DNS provider token、公网 IPv4 + 80 入站、真实公网出网（当前 198.18.x 代理层） | SSL 域的「生产级」结论只在 mock 链上成立，不能对用户承诺公网签发 / 真实可信链 | 受阻（非代码缺口）：等真实域名或 EAB 凭据，用户确认非代理层后再开考 |
| G06 | Linux 10 发行版 + arm64 矩阵 smoke 未取证 | `.agents/verify/` 无矩阵报告；现有证据为单机 Ubuntu 实测 + 五目标交叉编译。矩阵定义见 [COMPATIBILITY.md](./COMPATIBILITY.md) | v1.0 gate 的「Linux 全矩阵」无证据，10 发行版兼容只能标「设计目标」 | 是（v1.0 gate 前，需容器 / runner 资源） |
| G07 | 资源取证不满载、两处口径不一 | 空载 13.18 MiB、单二进制 9.99 MiB、首屏 59,709 B、空闲 CPU 0 ms、fd 14 均达标（`.agents/verify/v1-budget-measure.md`）；常驻插件满载与 goroutine 未测；`.agents/HANDOFF.md:404` 另记 17.8 MiB 超 16 MiB 红线的历史实测（另一时点、未复测） | 「资源合计达标」只有空载结论；满载与 goroutine 缺失，且 13.18 / 17.8 两处口径未统一 | 是（上线前补满载 + goroutine 采样并统一口径） |
| G08 | 三处文案一致未取证 | `scripts/` 无对应检查，`.agents/verify/` 无验收报告；README / 商店首屏 / 安装器文案分散在两仓 | v1.0 gate 的「三处文案口径一致」无证据 | 是（低成本：加一条 grep / 脚本检查） |
| G09 | macOS / Windows 仅 preview | Tier B：交叉编译 + 基础链路，无安装器、无签名、无全链路（[ROADMAP.md](./ROADMAP.md):14、`:166`） | 非 Linux 用户「能用」但不在 v1.0 承诺内；分发与签名差距同时存在 | 是（v1.1 评估 GA，多平台放最后） |
| G10 | 基础级插件升生产级的收录收尾未闭环 | 两个镜头：**索引侧**仍 18 production / 6 basic，待升 6 个（`integrity`、`dns`、`runtime-node`、`runtime-python`、`db-postgres`、`container`），其中 `dns` / `container` / `db-postgres` **仓库侧已升 production、索引待收录**；**仓库侧** 21 production / 3 basic，待升 3 个（`integrity`、`runtime-node`、`runtime-python`），其中 `runtime-node` / `runtime-python` 还缺 boundary（G03） | `make presets-check` 的 G-20 depth 一致性会因 3 条待收录判 FAIL（阻断）；v1.1「基础级全过故障注入」在索引口径未闭合 | 是（v1.1：先收索引 + 补两仓 boundary；不做的子项不因升级而变） |
| G12 | 监控按天长期留存 30 天不做 | 前端四档视图已交付（`web/monitor.js`，commit `0b924b4`）；数据层为 720 点环形缓冲；round 39 裁决不做，四理由与可重开判据见 `.agents/LOG/DECISIONS.md` 同日行 | 与 BT 默认 30 天 ≈43,200 点存在量级差，用户无法回看 30 天；但「有没有天/周视图」已不是差距 | 否（明确不做，可重开） |
| G13 | 迁移导入只覆盖站点 + SSL | 解析 / 逐条勾选 / 回读已支持（`a4a6cd2`，[FEATURE-PARITY.md](./FEATURE-PARITY.md):82）；DB、计划任务、伪静态规则不搬（C5 / C14 与零侵入边界） | 从 BT / 1Panel 迁入仍需手工重建 3 类资产，迁移体验不完整 | 不排期（v1.1 评估；先解「不搬库 / 不搬私钥 / 不写宿主」三条约束） |
| G14 | SSH 加固真写宿主待授权 | `apply-hardening` / `rollback-hardening` 已交付并有隔离验收（C12、`.agents/verify/c12-sshdropin-vm.md`）；真写宿主 `/etc/ssh` + reload 未执行 | 能力「能演示、未落在本机宿主」；不影响插件功能判定，但真机结论缺最后一跳 | 受阻：等用户授权后跑一次，不自动执行 |
| G15 | 文档口径滞后于代码 | `FEATURE-PARITY.md:33` 写 runtime-python 0.4.2 且 `ext.*` 仍缺，现场 0.5.0 已有 `ext.install` / `ext.list` / `ext.remove`（`internal/pyop/call.go:102`）；`:44` 写 backup「15 方法无 `upload`、真差距为上传还原」，现场 `backup.upload` 已实现入站分块上传（`internal/backupop/upload.go:22`）；`PLUGIN-MATURITY.md:70` 写「`basic` 已清零」，现场索引 18 production / 6 basic、仓库 21 production / 3 basic（§1.2），并非清零；`PLUGIN-CATALOG.md:88` 写 echo basic，现场 production | 对外引用会得出错误结论（本文件即按 HEAD 重算的例证）；三份文档的口径互相打架 | 是（各文档 owner 随版本回写；本文件不改他人文件） |

### 2.1 G-11 六项明确不做（永久不排期）

| 非目标 | 不做的理由（摘要） | 依据 |
| --- | --- | --- |
| 多用户 / RBAC / 子账号 | 破单管理员 + 单实例模型；权限矩阵与数据分区成本高于收益 | `AGENTS.md:47`、[FEATURE-PARITY.md](./FEATURE-PARITY.md):92 |
| 集群 / 多机 | 定位是单机薄壳，多机聚合需要分布式状态与一致性，与零中间件冲突 | 同上 |
| 模板市场 | 无账号、无审核、无代管包；商店只做静态索引 | 同上 |
| 厂商云存储深度集成 | 云 SDK 常驻客户端与依赖白名单冲突；备份留可下载引用，异地交外部同步 | 同上 |
| 拖拽建站 | 站点是配置对象不是画布；拖拽需要重型前端，破首屏预算 | 同上 |
| 多语言全量框架 i18n | 只保留「中文为主 + 英文可选」的 UI 骨架，不做全量框架 | ADR-0021 |

另：容器编排、多租户 SaaS、移动 App、重型主题同样不做（G-11 延伸）；备份 S3 / 异地（G-11 第 4 项）、DB 主从（C16）、MFA（C11）、i18n 七语言 UI（C10）为已裁决不做项，均不因版本推进自动解禁。

## 3. 诚实边界

1. **不替代两份真源**：本文件只管「差距账」；能力归属与对标矩阵看 [FEATURE-PARITY.md](./FEATURE-PARITY.md)，成熟度分级 / 缺口 / 批次看 [PLUGIN-MATURITY.md](./PLUGIN-MATURITY.md)。三份文档冲突时，能力归属以 FEATURE-PARITY 为准、分级以 PLUGIN-CATALOG §6.1 为准、仓库事实以 `info.json` 与代码为准。
2. **证据等级必须标**：本账能力现状一律为「一手实测 / 代码事实」（file:line、commit、现场命令）；竞品能力引用 FEATURE-PARITY 的【原文】标注；没有同口径实测的对比只能标「推断」，不得写成结论。
3. **不作「全面超越竞品」断言**：架构不可比（G01），功能「全覆盖」不等于「逐项更强」，资源必须分列口径（主壳 RSS vs 面板整栈）。历史结论：功能全面对标 = 中、全面超越 = 弱（不成立）、资源全面超越 = 弱（[FEATURE-PARITY.md](./FEATURE-PARITY.md):206-212）。
4. **「已交付」不等于「生产可用」**：基础级 8 域边界用例延 v1.1；WAF / DNS / 容器 / SSH 仍有明确未做边界或授权前置（G02 / G05 / G14）；生产 CA、Linux 全矩阵、资源满载三项未取证前，v1.0 gate 不能算通过。
5. **本账随 HEAD 走**：任何结论只在 `f14b502` 这个快照基线 + 本卡提交成立；换 HEAD 后先重跑 §4，再引用。

## 4. 复跑命令与维护

```bash
cd /home/pt/Work/GolandProjects/kore-pl
# 24 仓版本 / depth_level 对账（输出 24 行，全部应匹配）
python3 - <<'PY'
import json, glob, os
idx = {p["id"]: p for p in json.load(open("kore-plugins/index/plugins.json"))["plugins"]}
for f in sorted(glob.glob("kore-plugin-*/info.json")):
    r = os.path.dirname(f)[len("kore-plugin-"):]
    d = json.load(open(f))
    e = idx.get(r, {})
    print(r, d["version"], d.get("depth_level"), e.get("version"), e.get("depth_level"),
          "OK" if (d["version"] == e.get("version") and d.get("depth_level") == e.get("depth_level")) else "MISMATCH")
PY
# boundary / fault 覆盖
for d in kore-plugin-*/; do printf '%-28s boundary=%s fault=%s\n' "$d" \
  "$([ -d "$d/tests/boundary" ] && echo Y || echo N)" "$([ -d "$d/tests/fault" ] && echo Y || echo N)"; done
cd kore
git rev-parse --short HEAD && git describe --tags
bash scripts/docs-check.sh; echo "docs-check exit=$?"
```

维护规则：只在 HEAD 变化或出现新缺口 / 闭环时重写对应行；新增差距必须带 file:line / commit / 命令，禁止写无证据结论（仓是否存在必须附目录探测输出）。竞品侧新增断言必须标证据等级（一手实测 / 官方原文 / 推断）。
