> 状态: active · 归属: lead · 更新: 2026-12-26 · 里程碑: M5（本文正文为 2026-11-30 / v0.1.13 现场快照；截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1 与 `.agents/specs/0021-capability-advance/inventory.md` §1/§2）

# PARITY-GAP — 现状 vs 目标：对标宝塔 / 1Panel 专业版的差距账

本文件只回答一个问题：**按「对标宝塔 / 1Panel 专业版」的能力覆盖面口径，现在还差什么、差多少、下一步推不推。** 它是 2026-11-30 的现场快照，不是承诺书；截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1。

## 0. 口径与基线

- **快照基线**：`kore` HEAD `3441c8c`（2026-11-30 本轮收口现场采集基线；并发轨道持续提交，采集后 HEAD 会前进，数字以 §4 复跑为准）、最新 tag `v0.1.13`（`Makefile:29` 当时为 `VERSION ?= 0.1.13`）。全部数字与证据为当日现场采集，命令见 §4。**截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1**（`Makefile:29` 现为 `VERSION ?= 0.2.0`）。
- **22 能力域 = 20 生产级 + 2 基础级 + 6 项明确不做**：20 个产品插件承载 22 域（`site` 一仓覆盖站点 / 域名 / 反代 3 域），`echo` 为验证件不评级，另有 `discover` / `process` / `terminal` 3 个支撑件，合计 **24 个插件仓**。**截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1**（25 域 = 22 生产级 + 3 基础级、29 仓全部已进索引）。来源 [FEATURE-PARITY.md](./FEATURE-PARITY.md):12、[PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md):81-90。
- **域数 vs 插件数**：20 个生产级域由 18 个生产级插件承载（`site` 覆盖 3 域）；2 个基础级域与 2 个基础级插件一一对应（`ssh-guard` / `integrity`）。两种说法不矛盾，本账按「域」计数、按「仓」列证据。
- **v1.0 = Linux GA**：macOS 12+ / Windows 10 1809+ 仅 preview（交叉编译 + 基础链路），不计入 v1.0 gate（[ROADMAP.md](./ROADMAP.md):14）。
- **状态定义**：`已交付` = 代码在且核心动作有验收；`部分交付` = 主干可用、明确边界未做；`未取证` = 实现可能存在但缺可复核证据；`不做` = G-11 非目标或已裁决不做。**已实现只认代码事实（file:line / commit）与现场命令**，不认文档宣称。
- **分级口径的三处差异（不掩盖，否则会读错表）**：① 产品分级真源 = [PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md):81-90 的 **18 生产级 / 2 基础级**（[ADR-0070](./DECISIONS/0070-waf-product-grade-18-2.md) 于 2026-12-01 将 `waf` 升生产级），本账「等级」列采用（基础级：`ssh-guard`、`integrity`）；② **`depth_level` 两个镜头现已同值**：**已发布索引 23 production / 1 basic**、**仓库 `info.json` 现场 23 production / 1 basic**，两侧 basic 均只剩 `integrity`——`dns` / `container` / `db-postgres` / `runtime-node` / `runtime-python` 五仓已升 production 并被索引收录（dns 0.5.4 / container 0.6.2 / db-postgres 0.7.1 / runtime-node 0.4.2 / runtime-python 0.5.1）；`waf` 与 `echo` 亦为 production；③ [PLUGIN-MATURITY.md](./PLUGIN-MATURITY.md):70 旧述「`basic` 已清零」已被现场推翻（当前仅 `integrity` 仍 basic，其升级属另一裁决，不在本轮）。**24/24 版本与 depth 两侧一致，`scripts/depth-level-pending.txt` 为空，`make presets-check` 的 G-20 depth 一致性 0 条不一致（判据①② 23/23 满足），见 §1.2。**
- **上一版（2026-11-22、HEAD `e2043da`）整体作废**：那是插件仓尚未落地时的快照，与当前 HEAD 的事实冲突，不再引用（需要追溯看 git 历史）。[README.md](./README.md):40 与 `docs/site/build-index.sh:34` 仍按同一路径引用本文件，故本版按当前 HEAD 全量重算。

### 0.1 v0.2.0 当前实数订正（2026-12-26，G-06 口径收敛）

> 本账正文保留 2026-11-30 / v0.1.13 现场快照原貌（历史证据不涂改）；**截至 2026-11-30 快照，当前 v0.2.0 实数见下表**，真源为 `kore/Makefile:29`、`../kore-plugins/index/plugins.json`、`../kore-plugin-*/info.json`、`internal/core/httpapi/*.go` 与 `.agents/specs/0021-capability-advance/inventory.md` §1/§2/§5.3。

| 维度 | 本账正文（2026-11-30 / v0.1.13 快照） | 当前 v0.2.0 实数 | 依据 |
| --- | --- | --- | --- |
| 内核版本 | `v0.1.13`（`VERSION ?= 0.1.13`） | **v0.2.0**（2026-12-24 联动发版） | `kore/Makefile:29`；`.agents/specs/0020-v020-release/push-p1.md`、`release-mirrors.md`、`sync-index.md` |
| 插件仓 / 索引条目 | 24 仓 / 24 条索引 | **29 仓 / 29 条索引**（含 `panel-web` / `panel-desktop` 0.1.1；28 已交付原仓 + 2 面板仓全量进索引并三端发版） | `../kore-plugins/index/plugins.json`；inventory §1 |
| `depth_level`（索引与仓库同值） | 23 production / 1 basic | **28 production / 1 basic**（29 仓，basic 仅 `integrity`） | 29 仓 `info.json` 与索引逐项；inventory §1/§2 |
| `lifecycle` | 正文未列 | **2 resident（`site` / `terminal`）+ 27 lazy + 0 oneshot** | 29 仓 `info.json` 与索引；inventory §1/§2 |
| Go 白名单业务方法 | 正文未列 | **479**（26 仓 `method_capabilities` 493 键 = 465 业务 + 28 `config.*`；`echo` / `panel-web` / `panel-desktop` 14 方法无声明） | inventory §0/§1/§2 |
| 配置契约 | 正文未列 | **17 仓**（Go 源字面 `"config.get"` 口径） | inventory §5.3 #6 |
| 内核 HTTP 端点 | 83（76 业务 + 7 store；主 mux 82 = 75 业务 + 7 store，另 UDS 1） | **84 端点口径**：93 处 `HandleFunc` = 82 具体主 mux（74 `/api/v1` 业务 + 7 store + 1 面板资产）+ 7 catch-all + 2 静态 + 2 `/-/`（`healthz` + `onboarding`），另 UDS-only 1 条；主 mux + UDS = 83，含 `/-/onboarding` = 84 | `internal/core/httpapi/*.go`；[CORE.md](./CORE.md) §2.4/§12.2；inventory §1/§5.3 #12 |
| 能力域 / 产品分级 | 22 域 / 20 生产级 + 2 基础级 | **25 域 / 22 生产级 + 3 基础级**（产品插件 19 生产级 + 3 基础级：`ssh-guard` / `integrity` / `sysconfig`） | [FEATURE-PARITY.md](./FEATURE-PARITY.md) §0；[PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md) §6.1 |
| G-28 当前版本双端证据 | 正文为 2026-11-30 前证据 | **0/29**（28 UI 仓仅有发版前成对证据判过期，`echo` 不适用；最新截图与自评 mtime 2026-12-23） | inventory §0/§4 |

## 1. 现状盘点

### 1.1 22 能力域逐行

证据列可复跑：`info.json` 给 `version` / `depth_level`，方法行给分发入口；批量命令见 §4。**截至 2026-11-30 快照**，下表「承载插件（版本）」为当日实数；**当前 v0.2.0 各仓版本见 §0.1 与 `0021-capability-advance/inventory.md` §2 逐仓表**（如 `site` 0.12.2 / `ssl` 0.9.1 / `db-mysql` 0.10.1 / `db-postgres` 0.11.1 / `redis` 0.8.1 / `container` 0.6.8 / `dns` 0.6.2 / `waf` 0.9.1 / `firewall` 0.5.1 / `monitor` 0.7.1 / `app-deploy` 0.4.4 / `runtime-node` 0.4.3 / `runtime-python` 0.5.2 / `runtime-php` 0.4.1）。

| 能力域 | 承载插件（版本） | 等级 | 现状 | 证据（file:line） |
| --- | --- | --- | --- | --- |
| 站点管理 | site 0.11.1 | 生产级 | 已交付：建 / 删 / 启停 / 目录 / 日志归属 + 伪静态 / 反代 / 重定向 / PHP 绑定（26 动词），每个 server 固定 WAF include（`nginx.vhost.v2`） | `../kore-plugin-site/siteverbs.go:14` |
| 域名与伪静态 | site 0.11.1 | 生产级 | 已交付：域名绑定 + 8 个常用模板（WP / Laravel / ThinkPHP 等）+ 自定义伪静态规则（`site.rewrite.get/set/remove`，唯一生效面是 vhost **内联**受管块 `# >>> kore-site:rewrite-custom >>>`；`.inc` + `include` 方案已删除） | 同上 `setRewrite` / `getRewrite` / `rewrite.*` |
| 反向代理 | site 0.11.1 | 生产级 | 已交付：upstream + 路径规则；复用宿主 nginx / caddy，不捆绑 web server | 同上 `setProxy` / `unsetProxy` |
| SSL 证书与自动续期 | ssl 0.9.0 | 生产级 | 已交付：ACME 签发 / 续期 / 自签 / 导入 / HTTPS 强制 + **续期后部署编排**（`ssl.deploy.apply` / `.status` / `.retry`；三态裁决 `issued` / `deployed` / `deploy_failed`，**只认回读**：TLS 握手取对端叶子，serial + SHA-256 指纹与盘上叶子逐字节比对）+ **失败退避重试**（1h 起 2 的幂、封顶 24h、上限 5 次，超限写告警并停止自动重试）；生产 CA 未验（G05） | `../kore-plugin-ssl/internal/certs/deploy_apply.go:266`（`DeployApply`；裁决 `:216 judgeSite`、退避 `deploy.go:354 deployBackoff`、动词注册 `methods.go:62`） |
| PHP 运行时 | runtime-php 0.4.0 | 生产级 | 已交付：多版本切换 + 7 个 `guard.*` + `ext.*` | `../kore-plugin-runtime-php/internal/phpop/call.go:94` |
| Node 运行时 | runtime-node 0.4.2 | 生产级 | 已交付：`guard.*` + `use` + `ext.*`；边界用例 22 Test / 243 RUN 已补（`9b44aa9`） | `../kore-plugin-runtime-node/internal/nodeop/call.go:94`；`.agents/verify/rn-prod.md` |
| Python 运行时 | runtime-python 0.5.1 | 生产级 | 已交付：venv + pip + `guard.*` + `ext.*`；边界用例 19 Test / 74 RUN 已补（`76ac4c1`） | `../kore-plugin-runtime-python/internal/pyop/call.go:102`；`.agents/verify/rp-prod.md` |
| MySQL/MariaDB | db-mysql 0.7.1 | 生产级 | 已交付：实例 / 库 / 表数据（tables/tableRows/insertRow/updateRow/deleteRow）/ 表结构（describeTable）/ 索引（indexes/createIndex/dropIndex）/ `explain` / 慢查询 / `exec` / 备份钩子；真机 MySQL 8.4.13 + MariaDB 11.8.10 双服务端审计修复 8 处执行面缺陷（0.7.1，`959cbe5`） | `../kore-plugin-db-mysql/internal/mysqlop/call.go:63`；`.agents/verify/index-dbm-071.md` |
| PostgreSQL | db-postgres 0.7.1 | 生产级 | 已交付：实例 / 库 / 表数据（tables/tableRows/insertRow/updateRow/deleteRow）/ 表结构（describeTable）/ 索引（indexes/createIndex/dropIndex）/ `explain` / `exec` / 逻辑备份；主从刻意不做（C16）；边界用例 + G-33 A1 回归已补。**0.7.1（`c5a240d`）修三处执行面缺陷**：① `createIndex`/`dropIndex` 返回契约修复——成功时执行面返回类型化 nil `(*OpError)(nil)`，旧 `err != nil` 判成失败后交 classify 得 `(nil,nil)`（真机原始响应无 result 无 error），改 `!isNilError(err)`（`../kore-plugin-db-postgres/internal/pgop/indexddl.go:46`）；② `indexes.primary` 真值——旧 `strings.Contains(indexdef,"PRIMARY KEY")` 永不命中（PG 主键写作 `CREATE UNIQUE INDEX …_pkey`），改 JOIN `pg_index`/`pg_class` 直取 `indisunique`/`indisprimary`，`parsePgBool` 显式解析、失败报 `E_INTERNAL` 不静默当 false（`internal/pgop/tables.go:346-400`）；③ `instance` 缺省回落统一——表操作面与 `exec` 曾强制必填、`backup`/`restore` 允许缺省，统一走 `resolveInstance`（显式名→`default`→唯一实例，多实例才要求显式；未知实例仍 `E_NOTFOUND`、多实例缺省仍 `E_INVALID`，语义不放松；`internal/pgop/tables.go:16-20`、`exec.go:35-37`）；回归见 `indexregress_test.go`（5 组）+ `tests/e2e/tableops_e2e_test.go`（`assertIndexChange` 强制 result 非空）；验收 `.agents/verify/index-pg-071.md` | `../kore-plugin-db-postgres/internal/pgop/call.go:69`；`.agents/verify/repo-prep.md` |
| Redis | redis 0.7.0 | 生产级 | 已交付：实例 / 键扫描（默认限 1 万键）/ 内存策略 / 逻辑库（dbList/dbSelect/dbFlush）+ 结构化 Key 编辑（keyScan/keyValue/keySet/keyDelete/keyRename/keyTtl）；危险动词显式拒绝 | `../kore-plugin-redis/internal/redisop/call.go:83` |
| 文件管理 | file 0.3.7 | 生产级 | 已交付：浏览 / 编辑 / 上传 / 解压 / 权限；限站点根 + 白名单目录 | `../kore-plugin-file/internal/fileop/call.go:73` |
| 计划任务 cron | cron 0.9.1 | 生产级 | 已交付：任务增删改查 + 启停 + 模板 + 批量 + 迁移 + 执行日志 | `../kore-plugin-cron/methods.go:110` |
| 系统监控与告警 | monitor 0.7.0 | 生产级 | 已交付：采样 / 进程 / 磁盘 / 温度 + 告警闭环（告警规则 `alertRuleList/Set/Delete` + 通知通道 `notifyChannelList/Set`·`notifyTest` 5 类 + 事件历史 `alertEventList`·`alertAck`）+ 留存管理（`retentionGet/Set`：采样间隔 × 保留天数 + 容量估算与真实占用）；17 方法。**留存仍有环形缓冲上限（720 点）**：保留天数超上限时钳到 720 点并给出「要真留 N 天，间隔至少 M 秒」的建议，不静默许诺；按天 30 天长期留存仍不做（G12） | `../kore-plugin-monitor/methods.go:82`；`.agents/verify/index-mon-070.md` |
| 防火墙 / 端口 | firewall 0.5.0 | 生产级 | 已交付：规则 / 端口 / 端口转发（forwardList/forwardAdd/forwardDelete）/ 规则测试（ruleTest + rulesExport/Import/Sync）/ IP 黑白名单（IPv4 + **IPv6** `allow6`/`deny6` + `ip6 saddr` 链规则，root_actions 13→19）/ 防爆破；只管理 `kore:` 注释段 | `../kore-plugin-firewall/internal/fwop/call.go:13`；`.agents/verify/fw-ipv6.md` |
| WAF | waf 0.9.0 | 生产级 | 已交付：规则引擎 / 拦截日志 / 封禁 + L7 CC 限流（后端 `l7.enable/disable/status` + 前端面板 `58508b6`）+ P1 流量层规则（UA / 恶意 Referer / 目录扫描；`nginx.waf.v2` 声明面 + `nginx.waf.server.v1` 执行面 + `nginx.vhost.v2` 固定 include）；真机 E2E `92b6db1`（CC）/ `85ba5a9`（P1）。剩余非阻断：多 IP / TLS / 生产负载未测、ModSecurity 不做（G02 已闭环；产品分级 2026-12-01 按 [ADR-0070](./DECISIONS/0070-waf-product-grade-18-2.md) 升生产级，附 B1–B3 技术债） | `../kore-plugin-waf/internal/wafop/call.go:99`；`.agents/verify/waf-l7-e2e.md`、`.agents/verify/waf-l7-p1-e2e.md` |
| SSH 加固 | ssh-guard 0.6.0 | 基础级 | 部分交付：审计 / 失败封禁 / apply-hardening / rollback；真写宿主 sshd + reload 待授权（G14） | `../kore-plugin-ssh-guard/methods.go:84` |
| 木马 / 文件完整性 | integrity 0.6.1 | 基础级 | 已交付：哈希基线 / 校验 / 恢复 / 周期检查；不做病毒特征库 | `../kore-plugin-integrity/methods.go:54` |
| 备份（本地） | backup 0.7.0 | 生产级 | 已交付：创建 / 恢复 / 校验 / 保留 / 下载 / 入站上传 / 任务 / 定时 + **恢复还库**（`database` 维度：`plan_only` 识别备份内的 `db/*.sql` / `db/*.pg.sql`，两级确认（短语 `RESTORE <id>` + 目标库已存在时 `acknowledge_overwrite`），**恢复前自动把当前库导出成快照可回滚**，恢复后回读表数与关键表 `COUNT(*)` 比对；MySQL 走 `mysql` 导入、PostgreSQL 走 `psql`，SQL 经 stdin、密码只走 `MYSQL_PWD`/`PGPASSWORD` 绝不进 argv）+ **站点实体恢复**（`site` 维度经内核受控通道 `POST /api/v1/plugins/site/root-action` 请求 site 侧重建/校验，通道不可用时如实标 `config_synced=false`，插件不写 nginx 配置）+ **实体维度备份**（新增只读 `backup.targets` 聚合站点/数据库实体，`backup.create` 接受 `targets:[{kind,id}]`）；17 方法；S3 与异地不做（G-11） | `../kore-plugin-backup/internal/backupop/restore_db.go:119`（`callRestore`；恢复前快照 `:44` `restoreSnapshotName`）、`entities.go:125`（`callTargets`）、`restore_site.go:30`（`siteRootActionPath`）；`.agents/verify/index-bk-070.md` |
| 日志查看分析 | logs 0.5.5 | 生产级 | 已交付：来源 / tail / 检索 / 统计 / 跟随 / 轮转 / 聚合 / 清理 | `../kore-plugin-logs/methods.go:545` |
| 一键部署应用 | app-deploy 0.4.3 | 生产级 | 已交付：模板 / 部署 / 上传 / 升级 / 启停 / 日志 / 回滚；0.4.3 解压 ENOSPC 改 `E_INTERNAL` 并给可操作提示 | `../kore-plugin-app-deploy/internal/apop/call.go:80` |
| DNS | dns 0.5.4 | 生产级 | 部分交付：区域与记录 CRUD；zone 增删 / DNSSEC 刻意不做（C5）；边界用例 19 用例 / 802 行已补 | `../kore-plugin-dns/methods.go:84`；`.agents/verify/repo-prep.md` |
| 容器管理 | container 0.6.3 | 生产级 | 部分交付：list / inspect / logs / start / stats / exec / health；compose 编排不做（C6）；边界用例 + G-33 A1 回归已补；0.6.3 补齐 docker 连接失败 5 类文案并收紧 fault 断言 | `../kore-plugin-container/internal/containerop/call.go:84`；`.agents/verify/repo-prep.md` |

合计：**22 / 22 域有承载插件**，其中产品分级为生产级 20、基础级 2（`ssh-guard` / `integrity`）；**边界用例 24/24 仓齐备且全部已跟踪**（G03 闭环：`tests/fault/` 与 `tests/boundary/` 均 24/24；`integrity` 的 `tests/boundary/` 已由提交 `4462883` 入库，不再依赖工作树未跟踪目录，见 §1.2）；**生产级收录账见 G10（索引 23/1、仓库 23/1，仅 `integrity` 仍 basic，其升级属另一裁决）**。**截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1**（25 域 / 22 生产级 + 3 基础级；索引与仓库 28 production / 1 basic、29 仓，479 业务方法）。

### 1.2 仓库、索引与门禁对账

- **24 / 24 仓在索引中**：`../kore-plugins/index/plugins.json` 共 24 条。**索引版本 ↔ 仓库 `info.json` 版本：24 一致 / 0 在途**（`dns` 0.5.4、`container` 0.6.3、`db-postgres` 0.6.1、`runtime-node` 0.4.2、`runtime-python` 0.5.1 均已收录）。复跑见 §4，本卡现场输出 24 行全 `OK`。**截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1**（29 / 29 仓在索引中，29 条索引与 29 仓 `info.json` 版本一致）。
- **`depth_level` 两个镜头现已同值**：**已发布索引 23 production / 1 basic**、**仓库 `info.json` 现场 23 production / 1 basic**，两侧 basic 均只剩 `integrity`。`waf` / `echo` 为 production；`dns` / `container` / `db-postgres` / `runtime-node` / `runtime-python` 五仓已升 production 且索引已收录（索引三批：`.agents/verify/index-batch-a.md` / `index-batch-b.md` / `index-batch-c.md`）。**24/24 一致，`scripts/depth-level-pending.txt` 为空，`make presets-check` 的 G-20 depth 一致性 0 条不一致、判据①② 23/23 满足，当前无 FAIL**。**截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1**（28 production / 1 basic、29 仓，仅 `integrity` 仍 basic）。
- **G-20 判据物**：`tests/fault/` 24 / 24 仓有；`tests/boundary/` 24 / 24 仓有且均已入库（G03 闭环；runtime-node / runtime-python 见 §4 现场目录探测与 `rn-prod.md` / `rp-prod.md`，dns 见 `repo-prep.md`，integrity 0.6.1 见 `ws-cleanup.md` 与提交 `4462883`）。口径注记：G-20 判据①只约束 production 仓（23 仓），`integrity` 仍为 basic，其边界用例属额外覆盖，不改变判据① 23/23 的口径。
- **内核侧**：`internal/core/` 15 个包、HTTP API 83 端点（76 业务 + 7 store；主 mux 82 条 = 75 业务 + 7 store，另 ADR-0058 的 UDS-only `POST /api/v1/system/self-update` 1 条不进主 mux，按既有口径计入总数；2026-12-12 移除竞品迁入 7 条，逐条见 [CORE.md](./CORE.md) §12.2）、8 个场景预设；单实例主壳**空载 14.50 MiB（14,852 KiB，60s 中位）**、**满载 14.70 MiB（15,052 KiB）**、单二进制 **12.90 MiB（13,525,154 B，构建自 `aea2404`，固定 sha256 `343373ba…`）**（`.agents/verify/resource-full-load.md` §3/§4）；**首屏 59,709 B gzip 是 2026-11-23 时点值（未复测），不是当前实测**。**截至 2026-11-30 快照，当前 v0.2.0 端点实数见 §0.1**（93 处 `HandleFunc` = 82 具体主 mux〔74 `/api/v1` 业务 + 7 store + 1 面板资产〕+ 7 catch-all + 2 静态 + 2 `/-/`〔`healthz` + `onboarding`〕，另 UDS 1 条；主 mux + UDS = 83，含 `/-/onboarding` = 84）。
- **发布态**：`kore` `v0.1.13` 三端（Gitea / GitHub / Gitee）main 与 tag 一致、ahead / behind 全 0；24 条下载 URL 全 200 且 sha 与索引一致（`.agents/verify/delivery-final-r80.md` §1、§3.1；该快照早于本轮索引收录，域名/资产状态未在本轮重测）。**截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1**（内核 v0.2.0、29 仓进索引并三端发版）。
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

判据：只列**当前仍然存在**的差距；G02 / G03 / G04 / G07 / G08 保留 5 条「已闭环」留痕，其余闭环记录留在 [FEATURE-GAP-BACKLOG.md](./FEATURE-GAP-BACKLOG.md) 各 C 项。共 **14 条**：待推进 1（G09）、部分闭环或部分取证 2（G06 / G10）、外部资源或授权受阻 2（G05 / G14）、明确不做 2（G12 / G13，G13 功能已移除）、不可比项 1（G01）、文档回写 1（G15）、已闭环 5（G02 / G03 / G04 / G07 / G08）。

| ID | 差距 | 现状与证据 | 影响 | 是否计划推进 |
| --- | --- | --- | --- | --- |
| G01 | 架构不可比 | 薄壳 + 独立插件进程 + 宿主复用（nginx / MySQL / PHP 均为宿主已装）；BT / 1Panel 是单体面板自带或深度集成 LNMP。见 [ARCHITECTURE.md](./ARCHITECTURE.md) 与 [FEATURE-PARITY.md](./FEATURE-PARITY.md):202 | 功能「覆盖数」可比，「开箱即用度 / 生态聚合 / 一键装齐」不可直接比；资源要按「主壳 RSS vs 面板整栈 RSS」分列 | 不消除（设计选择）——文案标「不可比项」，不折算成优势或差距 |
| G02 | WAF 流量层规则不全（CC 已闭环） | **已闭环（2026-12-01）**：CC 部分——ADR-0062 协议层 + waf `l7.enable/disable/status` + 真 nginx E2E（`92b6db1`：rate=2/burst=1 串行 2×200+8×503、并发 10×503、disable 恢复 200、两负例无残留）；P1 部分——ADR-0068 方案 A 落地（`nginx.waf.v2` http 声明面受限 `map` + `nginx.waf.server.v1` server 执行面 `valid_referers` + `if/return` + `nginx.vhost.v2` 固定 include，须早于任何 `return`/`rewrite`；site 升级重渲染全部 vhost、失败回退 v1），waf 0.9.0 + site 0.10.2 已收录；真机 E2E `85ba5a9`（R2）：`p1Enable` HTTP 200 / coverage 2/2、sqlmap / Nikto / evil referer 403、`/.git/` `/.svn/` 扫描 444、good / 无 Referer 200、四道门负例 `E_INVALID` / `E_UPSTREAM` / `E_CONFLICT` / `E_UNSUPPORTED` 全部真返回且零残留、`p1Disable` 删除两文件恢复 200、幂等成立，P0-1 / P0-2 / P1-1 / P1-2 全部关闭 | 剩余非阻断：多 IP / TLS / 生产负载未测、ModSecurity 不做（不属 v1 范围）；UA / 目录扫描 / 防盗链规则面已完整覆盖，可对 WAF 流量层能力作承诺；产品分级已于 2026-12-01 按 [ADR-0070](./DECISIONS/0070-waf-product-grade-18-2.md) 升生产级（附 B1–B3 非阻断技术债） | 已闭环（2026-12-01） |
| G03 | 2 个基础级仓缺 `tests/boundary/` | **已闭环（2026-11-30）**：`tests/boundary/` 24 / 24 仓有且全部入库。`runtime-node` 0.4.2（22 Test / 243 RUN）与 `runtime-python` 0.5.1（19 Test / 74 RUN）已补真实四类边界用例并升 production；`dns` 0.5.4 同批补齐（19 用例 / 802 行）；`integrity` 0.6.1 补齐四类边界用例 19 Test（invalid_input 7 / permission 4 / resource 5 / concurrency 3）并入库（`4462883`）——此前 24/24 为工作树口径（含未跟踪目录）、按 HEAD 只有 23/24，本轮订正为 HEAD 口径 24/24。证据 `.agents/verify/rn-prod.md` / `rp-prod.md` / `repo-prep.md` / `ws-cleanup.md`；现场目录探测见 §4 | G-20 判据①对全部 production 仓已闭环（`presets-check` 判据① 23/23 真跑 PASS）；索引 23/1 仅 `integrity` 仍 basic，其边界用例属额外覆盖，不改变判据① 23 仓口径 | 已闭环（2026-11-30） |
| G04 | 包级 ed25519 验签未实现 → **已裁决并落地（ADR-0063：B 案退役 + CLI `--sha256` 收紧）** | ADR-0063 采纳 B：`signature.go`（`ReadSignature` / `hasSignature`）已删、`plugins` 记录 `signed` 字段已删、`plugins.allow_unsigned` 退役（旧键只 WARN）；商店路径「篡改包拒装」由**已验签索引声明的 sha256**承担，CLI `install --package` 必须显式 `--sha256`（缺失/非法退出码 2，不符 `ErrChecksum` 拒绝） | ROADMAP M5 退出条件已改成可验证表述；残余：第三方发布者自带签名能力本轮放弃，待 §8 复审条件触发重开 | 已闭环（ADR-0063；证据 `.agents/verify/sig-retire.md`） |
| G05 | C2 生产 CA 真签发未验证 | 本地回环独立 mock CA 真签发 PASS（`c4c7f30` / `7a8d8b6`）；生产 CA 受四类外部资源限制：真实域名 + DNS 控制权、DNS provider token、公网 IPv4 + 80 入站、真实公网出网（当前 198.18.x 代理层） | SSL 域的「生产级」结论只在 mock 链上成立，不能对用户承诺公网签发 / 真实可信链 | 受阻（非代码缺口）：等真实域名或 EAB 凭据，用户确认非代理层后再开考 |
| G06 | Linux 10 发行版 + arm64 矩阵 smoke 未取证 | **容器冒烟已取证 10/10 行 + arm64 仿真 PASS（非真机）**（2026-11-30）：R1 4 行（`alpine:3.19` / `debian:12` / `ubuntu:24.04` / `rockylinux:9`）绑定 amd64 `751207ad…`（13,521,058 B），R2 6 行（`ubuntu:20.04` / `ubuntu:22.04` / `debian:11` / `almalinux:8` / `fedora:41` / `opensuse/leap:15.6`）绑定 amd64 `7c63b70a…`（13,525,154 B）——**10 行跨两个二进制 sha，不是同一产物**；`kored version` 全 exit 0、`serve + healthz` 全 200（`alpine:3.19` 需 `apk add --no-cache shadow` 前置，默认镜像 `serve` 为 exit 6 的 fail-closed）。**arm64 仿真 PASS（非真机）**：`bin/kored-linux-arm64`（`ebdc8f4c…`，12,714,146 B）在 `debian:12` `linux/arm64` 下 `version` exit 0、`serve + healthz` 200（1410 ms），QEMU 用户态仿真，不代表真机性能。**保留边界**：**真机 / arm64 真机 / systemd / 开机自启 / cgroup 硬限额 / SELinux · AppArmor / CI** 均未验证（10 个容器共享宿主内核、无 systemd，手动冒烟未接 CI）。证据 [compat-matrix-smoke.md](../.agents/verify/compat-matrix-smoke.md)（commit `3441c8c`）+ [compat-matrix-smoke-r2.md](../.agents/verify/compat-matrix-smoke-r2.md)（commit `aa4722f`）+ 独立验收 [round2-gates-verification.md](../.agents/verify/round2-gates-verification.md)（commit `a4bd8c2`），矩阵定义见 [COMPATIBILITY.md](./COMPATIBILITY.md) | v1.0 gate 的「Linux 全矩阵」容器冒烟已 10/10；真机 / arm64 真机 / systemd / cgroup / SELinux 仍是真机取证缺口；Alpine 处置取「先文档前置（COMPATIBILITY 补 `shadow-utils` 要求），缺 `groupadd` 时 WARN 继续的行为降级留 architect 裁决」 | 是（v1.0 gate 前，补真机 / arm64 真机 / systemd 取证） |
| G07 | 资源取证不满载、两处口径不一 | **已闭环（2026-11-30）**：隔离实例 60s 中位实测——空载 **14.50 MiB**（14,852 KiB，n=12）、满载 **14.70 MiB**（15,052 KiB；site 9,244 KiB + terminal 6,504 KiB，常驻合计 15,748 KiB = 15.38 MiB）、goroutine 11、主壳 fd 15、空闲 CPU 0–10 ms/60s。满载 = **索引内唯一可常驻组合 2 个**（site + terminal）；第 3 个受 `resident_max=2` 限制**未验证**；本机 **无 cgroup 限额**（portable 形态，日志明示限额不生效）。17.8 MiB **无命令 / 中位数 / 采样窗口**，当前最高 **15.20 MiB**（480 次真实请求后静置 60s），**弃用**。证据 `.agents/verify/resource-full-load.md` | 资源合计达标由空载扩到「空载 + 满载 + goroutine」；13.18→14.50 增量可解释（二进制 9.99→12.90 MiB 带动 code pages +1,076 KiB、堆 +284 KiB） | 已闭环（2026-11-30） |
| G08 | 三处文案一致未取证 | **已取证（2026-11-30）**：`scripts/copy-consistency-check.sh` 接入 `canonical-check` 规则 6（`make check` 第 5 段），**18 份目标 + 15 例自测**；漂移注入 3 类均 exit 1；独立验收 `a4bd8c2` PASS。证据 [g08-copy-check.md](../.agents/verify/g08-copy-check.md)（实现 `ec1dbac` / 报告 `caf6a9c`）+ [round2-gates-verification.md](../.agents/verify/round2-gates-verification.md)（`a4bd8c2`，含自建夹具三类漂移反证） | v1.0 gate 的「三处文案口径一致」已有可执行门禁 + 独立验收；残余仅长尾旧口径（历史文档显式排除、`.agents` 台账不在扫描目标） | 已闭环（2026-11-30） |
| G09 | macOS / Windows 仅 preview | Tier B：交叉编译 + 基础链路，无安装器、无签名、无全链路（[ROADMAP.md](./ROADMAP.md):14、`:166`） | 非 Linux 用户「能用」但不在 v1.0 承诺内；分发与签名差距同时存在 | 是（v1.1 评估 GA，多平台放最后） |
| G10 | 基础级插件升生产级的收录收尾未闭环 | **部分闭环（2026-11-30）**：索引与仓库 `info.json` 均 **23 production / 1 basic**，24/24 版本与 depth 一致；`dns` / `container` / `db-postgres` / `runtime-node` / `runtime-python` 五仓均已升 production 并被索引收录（dns 0.5.4 / container 0.6.2 / db-postgres 0.6.1 / runtime-node 0.4.2 / runtime-python 0.5.1）。**剩余 `integrity` 仍 basic**：其 depth 升级属另一裁决、不在本轮；`scripts/depth-level-pending.txt` 为空、G-20 一致性 0 条不一致 | `make presets-check` 的 G-20 depth 一致性不再因待收录 FAIL；v1.1「基础级全过故障注入」只剩 `integrity` 一仓未闭合；不做的子项不因升级而变 | 部分闭环——剩 `integrity` 单独裁决 |
| G12 | 监控按天长期留存 30 天不做 | 前端四档视图已交付（`web/monitor.js`，commit `0b924b4`）；数据层为 720 点环形缓冲；round 39 裁决不做，四理由与可重开判据见 `.agents/LOG/DECISIONS.md` 同日行 | 与 BT 默认 30 天 ≈43,200 点存在量级差，用户无法回看 30 天；但「有没有天/周视图」已不是差距 | 否（明确不做，可重开） |
| G13 | 竞品迁入（宝塔/1Panel 存量站点与库） | **已移除，明确不做（2026-12-12 裁决）**：我们只是对标、不是为了替代；安装时保证服务器干净、由我们维护服务器。竞品迁入要读竞品在宿主留下的存量配置，与该定位冲突，7 个迁入端点与 4 个前端页已删除；保留 kore 自有配置迁移 `/migrate/export|preview|apply` | 安装后服务器干净、由我们维护；不读竞品宿主存量配置；用户从零配置新环境 | 否（明确不做，已移除；不再作 v1.1 评估） |
| G14 | SSH 加固真写宿主待授权 | `apply-hardening` / `rollback-hardening` 已交付并有隔离验收（C12、`.agents/verify/c12-sshdropin-vm.md`）；真写宿主 `/etc/ssh` + reload 未执行 | 能力「能演示、未落在本机宿主」；不影响插件功能判定，但真机结论缺最后一跳 | 受阻：等用户授权后跑一次，不自动执行 |
| G15 | 文档口径滞后于代码 | **部分闭环（2026-11-30）**：本轮已把 [FEATURE-PARITY.md](./FEATURE-PARITY.md)（runtime-node 0.4.2 / runtime-python 0.5.1 / db-postgres 0.6.1 / dns 0.5.4 / container 0.6.2 与当时的产品分级计数；域计数 2026-12-01 已随 ADR-0070 变为 20/2）、[PLUGIN-MATURITY.md](./PLUGIN-MATURITY.md)（23/1 两镜头、24/24 索引对齐）、[PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md)（深度等级；现为 18/2）回写到当前事实；`backup.upload` 与 echo production 两处在改前现场已不成立（旧描述已被前轮回写）。其余历史快照按各文件既有口径保留、未逐条全量复核 | 对外引用不再因这 5 仓版本 / depth 与 23/1 计数得出错误结论；三份文档的长尾历史口径仍需各 owner 随发版复核 | 本卡已回写引用面；长尾口径随发版滚动（不再单列待推进） |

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
4. **「已交付」不等于「生产可用」**：基础级 2 域（SSH / integrity；WAF 已于 2026-12-01 按 ADR-0070 升生产级）的边界与高级配置仍按 v1.1 口径；DNS / 容器 / SSH 仍有明确未做边界或授权前置（G05 / G14）；生产 CA、Linux 全矩阵、三处文案一致三项未取证前，v1.0 gate 不能算通过（资源满载 G07 已闭环，不再列）。
5. **本账随 HEAD 走**：本卡数据采集基线 `3441c8c`；结论随本卡提交成立，换 HEAD 后先重跑 §4 再引用。

## 4. 复跑命令与维护

```bash
cd /home/pt/Work/GolandProjects/kore-pl
# 24 仓版本 / depth_level 对账（输出 24 行，全部应匹配；2026-11-30 现场 24/24 OK）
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
# boundary / fault 覆盖（2026-11-30 现场：24/24 boundary=Y fault=Y；integrity tests/boundary 已入库 4462883，HEAD 口径同为 24/24）
for d in kore-plugin-*/; do printf '%-28s boundary=%s fault=%s\n' "$d" \
  "$([ -d "$d/tests/boundary" ] && echo Y || echo N)" "$([ -d "$d/tests/fault" ] && echo Y || echo N)"; done
cd kore
git rev-parse --short HEAD && git describe --tags
bash scripts/presets-check.sh; echo "presets-check exit=$?"   # G-20 depth 一致性 + 判据①②
bash scripts/docs-check.sh; echo "docs-check exit=$?"
```

维护规则：只在 HEAD 变化或出现新缺口 / 闭环时重写对应行；新增差距必须带 file:line / commit / 命令，禁止写无证据结论（仓是否存在必须附目录探测输出）。竞品侧新增断言必须标证据等级（一手实测 / 官方原文 / 推断）。
