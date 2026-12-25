> 状态: draft · 归属: architect · 更新: 2026-12-23 · 里程碑: M2

# PLUGIN-CATALOG — 插件目录与生命周期配额

## 0. 文档定位

| 项 | 内容 |
| --- | --- |
| 读者 | lead 拆任务、插件作者、red-team 审依赖与配额、scribe 对外说明 |
| 作用 | 定义 v1 的 22 个插件：生命周期、预估 RSS、能力、依赖、冲突、pids、对标、里程碑、仓库名 |
| 不作用 | 不写 `info.json` 字段级 schema（见 DATA-MODEL.md）、不写协议（见 PLUGIN-PROTOCOL.md）、不写预设组合（见 [SCENARIOS.md](./SCENARIOS.md)） |
| 硬预算 | **同时常驻 ≤3**、常驻合计 **≤24 MiB**、单常驻 **≤12 MiB**、插件包 **≤15 MiB**、lazy 空闲 300 s 退出、冷启动 p95 ≤300 ms |
| 口径 | 插件 = 独立仓库 `kore-plugin-<id>`；内核内置 `installer` / `market` **不是插件**，不计入 |

生命周期三态：`resident`（常驻，占配额）/ `lazy`（**默认**，按需拉起、空闲 300 s 退出）/ `oneshot`（每次调用拉起、用完即退，空闲 RSS=0）。

> **v0.2.0 版本口径（2026-12-26 收敛）**：§1–§5 表内「当前 0.x：N 方法」等括注为 2026-11-30 前后的历史快照；截至 2026-11-30 快照，当前 v0.2.0 实数见 §6 与 `.agents/specs/0021-capability-advance/inventory.md` §1/§2（29 仓 / 479 业务方法 / 28 production + 1 basic / 2 resident + 27 lazy + 0 oneshot），索引与仓库版本逐项见 `../kore-plugins/index/plugins.json`。

## 1. web 族

| id | 名称 | 等级 | lifecycle | 预估 RSS | capabilities | 依赖 | 冲突 | pids | 对标 | 里程碑 | 仓库 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `site` | 站点与反向代理 | 生产级 | resident | 10 MiB | `site:read` `site:write` `net:read` | — | 同端口只属一个站点 | 64 | 网站/域名/伪静态（vhost 内联受管块）/反代（当前 0.11.1：+`site.rewrite.*` 3 动词） | M2 | `kore-plugin-site` |
| `ssl` | 证书与自动续期 | 生产级 | oneshot | 峰值 12 MiB | `net:write` `ssl:read` `ssl:write` | `site`(可选) | — | 32 | SSL 签发/续期 + 续期后部署编排（当前 0.9.0：25 方法，含 `deploy.apply/status/retry`） | M2 | `kore-plugin-ssl` |
| `runtime-php` | PHP-FPM 管理 | 生产级 | lazy | 8 MiB | `system:read` `system:admin` `net:read` | — | 同端口 FPM 池冲突 | 64 | PHP 运行时 | M2 | `kore-plugin-runtime-php` |
| `runtime-node` | Node 进程守护 | 生产级 | lazy | 8 MiB | `system:read` `net:read` | — | 同端口进程冲突 | 48 | Node 运行时 | M3 | `kore-plugin-runtime-node` |
| `runtime-python` | Python 运行时 | 生产级 | lazy | 8 MiB | `system:read` `net:read` | — | 同端口进程冲突 | 48 | Python 运行时 | M3 | `kore-plugin-runtime-python` |

## 2. data 族

| id | 名称 | 等级 | lifecycle | 预估 RSS | capabilities | 依赖 | 冲突 | pids | 对标 | 里程碑 | 仓库 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `db-mysql` | MySQL/MariaDB 管理 | 生产级 | lazy | 8 MiB | `db-mysql:read` `db-mysql:write` `system:read` | — | 同实例端口冲突 | 32 | MySQL/MariaDB 管理 + 表数据/表结构/索引/EXPLAIN（当前 0.7.1：26 方法；MySQL 8.4.13 + MariaDB 11.8.10 双服务端审计修复） | M3 | `kore-plugin-db-mysql` |
| `db-postgres` | PostgreSQL 管理 | 生产级 | lazy | 8 MiB | `db-postgres:read` `db-postgres:write` `system:read` | — | 同实例端口冲突 | 32 | PostgreSQL 管理 + 表数据/表结构/索引/EXPLAIN（当前 0.7.1：31 方法；0.7.1 修 `createIndex`/`dropIndex` 空帧、`indexes.primary` 恒 false、`instance` 两套语义，见 FEATURE-PARITY） | M3 | `kore-plugin-db-postgres` |
| `redis` | Redis 管理 | 生产级 | lazy | 6 MiB | `redis:read` `redis:write` | — | 同实例端口冲突 | 32 | Redis 管理/键扫描 + 逻辑库/结构化 Key 编辑（当前 0.7.0：30 方法） | M3 | `kore-plugin-redis` |

## 3. ops 族

| id | 名称 | 等级 | lifecycle | 预估 RSS | capabilities | 依赖 | 冲突 | pids | 对标 | 里程碑 | 仓库 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `file` | 文件管理 | 生产级 | oneshot | 峰值 12 MiB | `file:read` `file:write` `system:read` | — | — | 32 | 在线编辑/上传/解压/权限 | M2 | `kore-plugin-file` |
| `cron` | 计划任务（写宿主调度条目） | 生产级 | lazy | 4 MiB（峰值） | `system:admin` `system:read` | — | 只管理 `kore:` 前缀条目；不接管宿主其它任务 | 32 | cron + 执行日志 | M2 | `kore-plugin-cron` |
| `logs` | 日志查看 | 生产级 | lazy | 6 MiB | `system:read` | — | — | 64 | 日志分类/过滤/下载 | M2 | `kore-plugin-logs` |
| `monitor` | 监控与告警 | 生产级 | resident | 6 MiB | `system:read` `system:admin`（0.7.0 起告警通道写入走 admin；`net:write` 未在 info.json 声明，见验收报告残余 R2） | — | — | 64 | CPU/内存/磁盘/告警 + 告警规则/通知通道/事件历史/留存管理（当前 0.7.0：17 方法） | M3 | `kore-plugin-monitor` |
| `backup` | 备份（打包/校验 + **恢复还库**含快照回滚 + 站点实体恢复 + **实体维度备份**） | 生产级 | oneshot | 峰值 16 MiB | `system:admin`（`backup.targets` 为 `system:read`；`net:write` 未在 info.json 声明，S3 按 G-11 不做，见验收报告残余 R2） | `db-*`(可选) | 同目标目录并发冲突 | 32 | 本地备份 + 恢复（站点/数据库实体维度，当前 0.7.0：17 方法） | M2 | `kore-plugin-backup` |
| `sysconfig` | 系统设置（主机名/时区/Swap/hosts/内核参数/磁盘挂载） | 基础级 | lazy | 6 MiB | `system:read` `system:admin` | — | — | 16 | 系统设置（无同类插件；对标 BT/1Panel 的「系统」设置页） | M3 | `kore-plugin-sysconfig` |
| `service` | 服务管理（systemd 单元） | 生产级 | lazy | 6 MiB | `system:read` | — | — | 16 | 服务列表/详情/日志/配置/开机自启/保护名单（当前 0.1.0：14 方法；写面 7 个方法如实返回 `E_UNSUPPORTED`，见 FEATURE-PARITY） | M3 | `kore-plugin-service` |

## 4. sec 族

| id | 名称 | 等级 | lifecycle | 预估 RSS | capabilities | 依赖 | 冲突 | pids | 对标 | 里程碑 | 仓库 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `firewall` | 防火墙与端口 | 生产级 | lazy | 6 MiB | `system:admin` | — | 只改 `kore:` 注释段 | 32 | 防火墙/端口放行 + IPv4/IPv6 名单 + 端口转发/规则测试（当前 0.5.0：22 方法，root_actions 19） | M3 | `kore-plugin-firewall` |
| `waf` | WAF | 生产级 | lazy | 8 MiB | `net:read` `net:write` `waf:read` | `site`(可选前置) | 与 `site` 内建反代二选一 | 64 | WAF/拦截日志 + L7 CC 限流 + UA/目录扫描/防盗链 | M4 | `kore-plugin-waf` |
| `ssh-guard` | SSH 加固 | 基础级 | oneshot | 峰值 10 MiB | `system:admin` `system:read` | `firewall`(可选) | — | 32 | 失败封禁/配置审计 | M3 | `kore-plugin-ssh-guard` |
| `integrity` | 文件完整性 | 基础级 | oneshot | 峰值 12 MiB | `integrity:read` `system:read` | — | — | 32 | 关键文件哈希基线 | M3 | `kore-plugin-integrity` |
| `network` | 网络管理 | 生产级（`depth_level`；网络能力插件，见下方口径注） | lazy | 6 MiB | `system:admin` `net:read` `net:write` | — | 与宿主 netplan / NetworkManager / systemd-networkd 配置共存（只读探测优先） | 16 | 网卡/地址/网关/DNS/路由 + 监听端口 + 连通性自检；写面产出可复核计划（断网保护 + 零侵入备份） | M5 | `kore-plugin-network` |

> **`network` 的口径（2026-12-18 对齐，回答「表内第 23 行 vs 汇总 22」）**：`kore-plugin-network` 已交付（0.2.1，`depth_level=production`，索引收录），能力面达生产级；但**按 [ADR-0064](./DECISIONS/0064-product-grading-17-3.md) 名单表口径它不在 22 个产品插件之列**。两条真源各管一件事：`info.json` 决定**等级**，ADR-0064 名单表决定**产品成员**。所以本表出现 **23 个插件条目**、§6 汇总仍写 **22 个产品插件**——不是漏数，是统计对象不同（与 README / AGENTS 的「22 产品 + `echo` + `terminal` / `process` / `discover` + `network`」同口径）。**把 `network` 纳入产品评级须新开 ADR 改名单**（届时为 20 生产级 / 23 产品，并同轮回写 README / AGENTS / 商店 / 安装器文案与 `copy-consistency-check` 的 EXPECT）；未改名单前不得写 20 / 23。

## 5. app 族

| id | 名称 | 等级 | lifecycle | 预估 RSS | capabilities | 依赖 | 冲突 | pids | 对标 | 里程碑 | 仓库 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `app-deploy` | 一键部署应用 | 生产级 | oneshot | 峰值 16 MiB | `app-deploy:read` `app-deploy:write` `system:admin` | `site`；`runtime-*`/`db-*` 可选 | 模板声明端口冲突 | 64 | WordPress/Laravel/Next.js | M4 | `kore-plugin-app-deploy` |
| `dns` | DNS 管理 | 生产级 | lazy | 6 MiB | `net:write` `system:read` | — | 与宿主 `dnsmasq`/`bind` 端口冲突 | 32 | 区域与记录管理 | M4 | `kore-plugin-dns` |
| `container` | 容器管理（可选） | 生产级 | lazy | 10 MiB | `system:admin` `net:read` | — | 默认不装；与 firewall 规则段共存 | 64 | Docker/Podman 面板 | M4 | `kore-plugin-container` |

## 6. 生命周期与配额汇总

### 6.0 计数两层：已交付 vs 规划（G-06 数字唯一来源；v0.2.0 已全量交付）

| 层 | 插件仓 | 产品插件 | 生产级 / 基础级 | 依据与状态 |
| --- | --- | --- | --- | --- |
| **已交付**（用户可经商店安装） | **29** | **22** | 19 / 3 | 发布物实数：`kore-plugins/index/plugins.json` **29 条**，工作区 **29 个 `../kore-plugin-*` 仓全部已进索引并三端发版**（含 `panel-web` / `panel-desktop` 0.1.1；`.agents/specs/0020-v020-release/sync-index.md` §1、`push-gate-fixes.md`、`release-mirrors.md`）。22 = 19 + 3（见 §6.1），**不含** 4 个支撑件（`echo` / `terminal` / `process` / `discover`）、1 个网络能力插件 `network` 与 2 个面板仓；29 = 22 + 4 + 1 + 2 |
| **规划（未交付）** | **0**（目标已全部交付） | — | — | 原规划的 `kore-plugin-panel-web`（Web 管理面板）与 `kore-plugin-panel-desktop`（桌面管理面板：Slint GUI，桌面 v1 子集），裁决见 [ADR-0078](./DECISIONS/0078-server-management-panel-is-a-plugin.md) §3.4 与 [ADR-0081](./DECISIONS/0081-panel-ui-contract.md)，均已有 `v0.1.1` tag 与三端远端并进索引。**截至 2026-11-30 快照**：两仓本地已实现但无 tag、无远端、未进索引/未发版 → 仍属未交付；**当前 v0.2.0 实数见上行与 `0021-capability-advance/inventory.md` §1**，任何"已交付 / 已装 N 个插件"的表述现在均含两仓 |

口径纪律：**已交付**只以索引与发布物实数为准（G-08 / canonical-check 可校验），不以工作区目录数代替；若未来新增**规划**项，必须带"未进索引 / 未发版"字样，且不得进入 README / 商店首屏 / 安装器三处文案——那三处只说已交付。

| 生命周期 | 数量 | 插件 |
| --- | --- | --- |
| `resident` | **2** | `site`(10) `terminal`(6) → 合计 **16 MiB（目标 ≤19.2，余量 8.0）** |
| `lazy`（默认） | **27** | 29 仓除 `site` / `terminal` 外全部（含 `monitor`、原 oneshot 6 仓、`network`、2 面板仓与 4 支撑件；逐仓见 `0021-capability-advance/inventory.md` §2） |
| `oneshot` | **0** | 现网无 oneshot 仓；**截至 2026-11-30 快照**为 2 resident（`site` / `monitor`）+ 14 lazy + 6 oneshot = 22 产品插件，当前 v0.2.0 29 仓实数见上两行与 `0021-capability-advance/inventory.md` §1/§2 |
| 合计 | **29** | 常驻 **2 / 29**，其余 27 lazy 按需；索引与 29 仓 `info.json` 三字段 29/29 一致（`0021-capability-advance/inventory.md` §1/§2） |

**每个里程碑的同时常驻数**（硬门禁 ≤3）：

| 里程碑 | 本里程碑新增 resident | 累计 resident | 常驻合计 | 判定 |
| --- | --- | --- | --- | --- |
| M2 | `site`(10) | 1 | 10 MiB | ✅ 推荐 ≤2 / 目标 ≤19.2 |
| M3 | `monitor`(6) | 2 | 16 MiB | ✅ 推荐 ≤2 / 目标 ≤19.2 |
| M4 | 无（全部 lazy/oneshot） | 2 | 16 MiB | ✅ 推荐 ≤2 / 目标 ≤19.2 |

为什么只有这两个常驻：`site` 要接请求（晚 300 ms 冷启动不可接受）、`terminal` 要保交互式 PTY 会话（重连游标与历史需在进程内）；`monitor` 已转 lazy（采样由内核 scheduler 与请求级触发，不再常驻）。`cron` 看似必须常驻，其实它不自己跑调度：`shell` / `http` 任务写**本插件用户 crontab**（由系统 cron 直接 exec 插件二进制的 `__task-run`，全程不经内核），`plugin` 任务只返回 `scheduler_task` 建议、由内核 scheduler（ADR-0019，`POST /api/v1/scheduler/tasks`）到点经 bus 拉起插件，因此 `cron` 仍转 lazy。**没有对外 CLI 唤醒入口**（`kored invoke` 未实现，ADR-0046 裁为设计选择、不再计划）。其余能力都可以"用户点开/事件到达时才拉起"，代价是首次点击多 100–300 ms。

### 6.1 深度等级（19 生产级 / 3 基础级）

| 等级 | 数量 | 插件 | 要求 | 用户可见 |
| --- | --- | --- | --- | --- |
| **生产级** | 19 | `site` `ssl` `runtime-php` `db-mysql` `file` `backup` `cron` `logs` `monitor` `firewall` `redis` `app-deploy` `runtime-node` `runtime-python` `db-postgres` `dns` `container` `waf` `service` | 边界用例 + 故障注入 + 完整错误处理；`tests/fault/` 必须存在 | 商店标「生产级」 |
| **基础级** | 3 | `ssh-guard` `integrity` `sysconfig` | 核心路径可用；边界用例与高级配置延到 v1.1 | 商店标「基础级 · 边界能力 v1.1」 |

> 口径澄清：索引中 `echo` 的 depth_level 为 `production`（当前 0.1.8，与仓库 `info.json` 一致），但它是 M1 验证件、不参与 19 生产级 / 3 基础级评级；19/3 统计只数 22 个产品插件。**索引 / 仓库 `info.json` 的 `depth_level` 口径为 28 production / 1 basic（29 仓，仅 `integrity`；`echo` 与 2 个面板仓均计入 depth 统计、不参与产品评级）。**（截至 2026-11-30 快照为 26 production / 1 basic、27 仓，当前 v0.2.0 实数见 §6.0 与 `0021-capability-advance/inventory.md` §1/§2；`network` 当前 0.2.2、`depth_level=production`，属网络能力插件，**不计入本表 19 / 3**，见 §4 口径注）

**升级判据**（基础级 → 生产级，两条都要满足）：① 边界用例覆盖（异常输入、并发、权限不足、资源耗尽各 ≥1 例并进 CI）；② 故障注入通过（`kill -9`、超时、磁盘满、cgroup 超限四类各 1 次，行为符合 `PLUGIN-CATALOG` §8 DoD）。等级不是永久标签，v1.1 目标是把剩余 3 个基础级（`ssh-guard` / `integrity` / `sysconfig`）按 G-20 单独裁决升到生产级；`waf` 已按 [ADR-0070](./DECISIONS/0070-waf-product-grade-18-2.md) 升生产级（附 B1–B3 技术债）。

## 7. 资源预算推导

| 约束 | 值 | 推导 |
| --- | --- | --- |
| 单常驻插件 | ≤12 MiB | 24 MiB / 2 的余量分配，留 1 个 resident 位给运维临时启用 |
| 同时常驻合计 | 目标 **≤19.2 MiB**（预算 24 的 80%），24 MiB 为红线 | **推荐配置 2 个 / 16 MiB**（余量 8）；3 个是硬上限，不是目标 |
| 常驻个数 | resident 默认 ≤2（总数 ≤3） | 每个 resident 占 1 个配额；第 3 个 resident 启用即拒绝（`E_RATELIMIT` + 当前 resident 列表），lazy 至少保留 1 槽（见 [RESOURCE-MODEL.md](./RESOURCE-MODEL.md) §2.6） |
| 插件包 | ≤15 MiB | 单二进制 + web 资源；超限拒绝收录（G-17） |
| lazy 冷启动 | p95 ≤300 ms | 进程 exec + hello ≤2 s 协议上限内的工程目标；超时即为不达标 |
| lazy 空闲 | 300 s | 空闲计时由 supervisor 维护；到期 drain 后退出，RSS 归 0 |

## 8. 每个插件的最小验收（DoD）

| 检查 | 判据 |
| --- | --- |
| 包结构 | `<id>-<version>.tar.gz` 含 `info.json` + `bin/<id>` + 可选 `web/`，≤15 MiB |
| 声明完整 | `requires_kore`/`capabilities`/`resources`/`lifecycle`/`depends_on`/`conflicts`/`scenario_tags`/`size_bytes` 齐全 |
| hello | 拉起后 2 s 内 `kore.hello` 成功，`protocol=kore.plugin.v1` |
| 能力最小化 | capabilities 合法：6 特权能力或自有 `<id>:<action>`（域=插件 id），非空 ≤16、无重复，且与 `info.json` 一致 |
| 预算达标 | 实测 RSS ≤ 预估值的 110%，常驻插件 ≤12 MiB |
| lazy 冷启动 | 5 次冷启动取 p95 ≤300 ms（oneshot 同样适用） |
| 空闲回收 | lazy 空闲 300 s 后进程消失（`pgrep`=0） |
| 崩溃行为 | `kill -9` 后按退避重启；`failed` 不无限重拉 |
| 日志 | 写 stderr 到 `/var/log/kore/plugins/<id>.log`，不自行建日志文件 |

## 9. 端口与文件占用

| 插件 | 默认端口/路径 | 说明 |
| --- | --- | --- |
| `site` | 80/443、`/etc/kore/sites/` | 站点配置与 vhost 片段 |
| `ssl` | 仅出站 443（ACME） | 证书落 `/var/lib/kore/plugins/ssl/certs/` |
| `runtime-php` | 9000+（FPM 池） | 池配置在插件状态目录 |
| `runtime-node` / `runtime-python` | 3000–3999 / 8000–8999 | 由插件分配并登记，避免撞车 |
| `db-mysql` / `db-postgres` / `redis` | 3306 / 5432 / 6379 | 只管理宿主实例，不新建实例（M3） |
| `firewall` | nftables `kore:` 段 | 不接管其它段 |
| `waf` | 8080（前置） | 与 `site` 80/443 串联 |
| `monitor` | 无监听 | webhook 出站，仅告警时 |
| `cron` | 宿主调度器条目：`/etc/cron.d/kore-*` 或 `kore-<task>.timer`（macOS `LaunchAgent`、Windows Task） | 插件不自建调度器、不轮询 |
| `dns` | 53（管理宿主实例） | 插件不监听 |
| `container` | Docker socket（只读+受限） | 可选；M4 |

## 10. 能力使用统计

六特权能力的使用面（内核固定认识，不可扩展）：

| 特权能力 | 使用插件数 | 插件 |
| --- | --- | --- |
| `system:read` | 10 | cron logs monitor firewall ssh-guard integrity ssl db-mysql db-postgres runtime-php |
| `system:admin` | 6 | cron runtime-php firewall ssh-guard app-deploy container |
| `net:read` | 5 | site runtime-php runtime-node runtime-python waf container |
| `net:write` | 5 | ssl backup monitor waf dns |
| `proc:read` | 0 | 预留给需要读宿主进程表的插件（M2 起按需授予） |
| `proc:write` | 0 | 预留给需要向宿主进程发信号的插件（M2 起按需授予） |

**插件自有能力**：每个插件声明自己的 `<id>:<action>`（如 `db-mysql:read`、`backup:write`），**域必须等于插件 id**，非空 ≤16；内核只校验语法、域匹配与数量，**不维护业务域名词表**。

原则：能用 `system:read` 就不申请 `system:admin`；能读就不写；能用自己的域就不借用别人的域。

## 11. 插件间协作

| 场景 | 协作方式 |
| --- | --- |
| 站点部署后申请证书 | `site` 发 `kore.event{type:"site.created"}` → `ssl`（lazy 唤醒） |
| 备份含数据库 | `backup` 调 `invoke db-mysql db.dump`（HTTP 统一入口，非直连） |
| SSH 封禁落到防火墙 | `ssh-guard` 调 `invoke firewall block`；无 firewall 时降级为日志告警 |
| 站点流量异常触发 WAF | `waf` 独立前置，`site` 通过 upstream 串联 |
| 一键部署串起运行时 | `app-deploy` 依次 `invoke runtime-php`/`db-mysql`/`site` |

禁止：插件间直连 socket、共享内存、绕过内核直接改对方状态目录。

## 12. 反模式

| 反模式 | 为什么不行 |
| --- | --- |
| 让插件"顺手常驻" | 常驻配额默认只有 2（总数 3）；第 3 个 resident 必须等别人让位 |
| 把 UI 数据放进插件常驻内存 | 插件退出即丢；状态应落 `/var/lib/kore/plugins/<id>/` 或 bbolt |
| 为省冷启动把 lazy 改 resident | 直接吃掉 1/2 常驻配额；误声明还可能挤压 lazy 保底槽（R5-5 保护会拒绝超额 resident） |
| 插件包塞进前端依赖树 | 包 >15 MiB 拒收；前端资源应构建期打包并压缩 |
| plugin 内部起后台定时轮询数据库 | 违"零轮询"；用事件或 `cron` 插件触发 |

## 13. 仓库清单速查

> 截至 2026-11-30 快照：本表记各仓首个可发布版本时的生命周期规划（`cron` resident、`monitor` 第 3 个配额等）；当前 v0.2.0 实数（2 resident = `site` / `terminal`、27 lazy、0 oneshot，29 仓全部已进索引并三端发版）见 §6 与 `.agents/specs/0021-capability-advance/inventory.md` §2。

| 仓库 | 里程碑 | 首个可发布版本 | 说明 |
| --- | --- | --- | --- |
| `kore-plugin-site` | M2 | v0.2.0 | 首个 resident，配额基线 |
| `kore-plugin-ssl` | M2 | v0.2.0 | oneshot，ACME |
| `kore-plugin-runtime-php` | M2 | v0.2.0 | lazy，管理宿主 FPM |
| `kore-plugin-file` | M2 | v0.2.0 | oneshot |
| `kore-plugin-cron` | M2 | v0.2.0 | resident，触发器 |
| `kore-plugin-logs` | M2 | v0.2.0 | lazy |
| `kore-plugin-backup` | M2 | v0.2.0 | oneshot，S3 兼容 |
| `kore-plugin-runtime-node` | M3 | v0.3.0 | lazy |
| `kore-plugin-runtime-python` | M3 | v0.3.0 | lazy |
| `kore-plugin-db-mysql` | M3 | v0.3.0 | lazy |
| `kore-plugin-db-postgres` | M3 | v0.3.0 | lazy |
| `kore-plugin-redis` | M3 | v0.3.0 | lazy |
| `kore-plugin-monitor` | M3 | v0.3.0 | resident（第 3 个配额） |
| `kore-plugin-firewall` | M3 | v0.3.0 | lazy |
| `kore-plugin-ssh-guard` | M3 | v0.3.0 | oneshot |
| `kore-plugin-integrity` | M3 | v0.3.0 | oneshot |
| `kore-plugin-waf` | M4 | v0.4.0 | lazy，前置串联 |
| `kore-plugin-app-deploy` | M4 | v0.4.0 | oneshot，模板 |
| `kore-plugin-dns` | M4 | v0.4.0 | lazy，管理宿主实例 |
| `kore-plugin-container` | M4 | v0.4.0 | lazy，可选 |

## 14. lazy 的成本账

| 场景 | 代价 | 缓解 |
| --- | --- | --- |
| 首次打开插件页 | 冷启动 100–300 ms（p95 ≤300 ms） | 前端骨架屏 + 服务端预热（仅预热最近使用的 1 个） |
| 空闲 300 s 退出后再次调用 | 重新 exec + hello | 高频插件在预设里标记 warm 提示（不改变生命周期） |
| 冷启动并发 | 多个请求同时唤起同一插件 | supervisor 冷启动互斥 + bus 排队上限（见 CORE） |
| 内存回落 | 退出后 RSS 才归 0 | 用 `pgrep` + `/proc/<pid>/status` 验收，不看缓存 |

## 15. 开源信息

22 个产品插件各自一个公开仓库，许可一律 MIT，**九件套齐备**（贡献指南 / 披露政策 / 行为准则 / AGENTS / PR 模板 / issue 模板三件 / CI）。仓库地址模板 `https://github.com/kore-pl/kore-plugin-<id>`（GitHub 镜像），**issue / PR 只在 Gitea 更新**：`https://gitea.iouf.cn/kore-pl/kore-plugin-<id>` 是唯一权威源（[ADR-0024](./DECISIONS/0024-repo-topology-and-gitea.md) 决策 B/D），把 `<id>` 换成下表第一列即可得到该仓入口。

| id | 仓库（GitHub 镜像） | 许可 | Issues（Gitea 权威源） | Releases（GitHub 镜像） | 维护状态 | 验证方式 |
| --- | --- | --- | --- | --- | --- | --- |
| `site` | <https://github.com/kore-pl/kore-plugin-site> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-site/issues> | <https://github.com/kore-pl/kore-plugin-site/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `ssl` | <https://github.com/kore-pl/kore-plugin-ssl> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-ssl/issues> | <https://github.com/kore-pl/kore-plugin-ssl/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `runtime-php` | <https://github.com/kore-pl/kore-plugin-runtime-php> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-runtime-php/issues> | <https://github.com/kore-pl/kore-plugin-runtime-php/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `runtime-node` | <https://github.com/kore-pl/kore-plugin-runtime-node> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-runtime-node/issues> | <https://github.com/kore-pl/kore-plugin-runtime-node/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `runtime-python` | <https://github.com/kore-pl/kore-plugin-runtime-python> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-runtime-python/issues> | <https://github.com/kore-pl/kore-plugin-runtime-python/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `db-mysql` | <https://github.com/kore-pl/kore-plugin-db-mysql> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-db-mysql/issues> | <https://github.com/kore-pl/kore-plugin-db-mysql/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `db-postgres` | <https://github.com/kore-pl/kore-plugin-db-postgres> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-db-postgres/issues> | <https://github.com/kore-pl/kore-plugin-db-postgres/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `redis` | <https://github.com/kore-pl/kore-plugin-redis> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-redis/issues> | <https://github.com/kore-pl/kore-plugin-redis/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `file` | <https://github.com/kore-pl/kore-plugin-file> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-file/issues> | <https://github.com/kore-pl/kore-plugin-file/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `cron` | <https://github.com/kore-pl/kore-plugin-cron> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-cron/issues> | <https://github.com/kore-pl/kore-plugin-cron/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `logs` | <https://github.com/kore-pl/kore-plugin-logs> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-logs/issues> | <https://github.com/kore-pl/kore-plugin-logs/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `monitor` | <https://github.com/kore-pl/kore-plugin-monitor> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-monitor/issues> | <https://github.com/kore-pl/kore-plugin-monitor/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `backup` | <https://github.com/kore-pl/kore-plugin-backup> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-backup/issues> | <https://github.com/kore-pl/kore-plugin-backup/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `firewall` | <https://github.com/kore-pl/kore-plugin-firewall> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-firewall/issues> | <https://github.com/kore-pl/kore-plugin-firewall/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `waf` | <https://github.com/kore-pl/kore-plugin-waf> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-waf/issues> | <https://github.com/kore-pl/kore-plugin-waf/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `ssh-guard` | <https://github.com/kore-pl/kore-plugin-ssh-guard> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-ssh-guard/issues> | <https://github.com/kore-pl/kore-plugin-ssh-guard/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `integrity` | <https://github.com/kore-pl/kore-plugin-integrity> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-integrity/issues> | <https://github.com/kore-pl/kore-plugin-integrity/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `app-deploy` | <https://github.com/kore-pl/kore-plugin-app-deploy> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-app-deploy/issues> | <https://github.com/kore-pl/kore-plugin-app-deploy/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `dns` | <https://github.com/kore-pl/kore-plugin-dns> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-dns/issues> | <https://github.com/kore-pl/kore-plugin-dns/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `container` | <https://github.com/kore-pl/kore-plugin-container> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-container/issues> | <https://github.com/kore-pl/kore-plugin-container/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |
| `network` | <https://github.com/kore-pl/kore-plugin-network> | MIT | <https://gitea.iouf.cn/kore-pl/kore-plugin-network/issues> | <https://github.com/kore-pl/kore-plugin-network/releases> | 维护中 | `make check` 本地 + GitHub 手动/Gitea tag CI |

**`echo` 单列**：`kore-plugin-echo` 是 M1 验证件（Walking Skeleton），`depth_level=production`（当前 0.1.8），**不参与产品评级**，也不计入 §6.1 的「19 生产级 / 3 基础级」。它有同样的九件套与 MIT 许可，仓库为 <https://github.com/kore-pl/kore-plugin-echo>，仅用于验证 `info.json` + `Makefile dist` + `CHANGELOG` 三件套与 `pluginapi` 调用链。

**验证口径**：每仓本地跑该仓 `make check`；GitHub CI 只手动触发（`workflow_dispatch`），Gitea CI 按版本 tag 触发（`push` tag `v*` + 手动），都只做"能否拉取 / 能否构建"的兜底；GitHub 绝不被 push / tag 自动触发。九件套的唯一真源与同步命令见 [OPEN-SOURCE.md](./OPEN-SOURCE.md) §4。

## 16. 与其他文档的关系

| 文档 | 关系 |
| --- | --- |
| [FEATURE-PARITY.md](./FEATURE-PARITY.md) | 能力域 → 插件 id 的对标矩阵；本目录是其明细 |
| [SCENARIOS.md](./SCENARIOS.md) | 8 个预设如何组合本目录插件，并验证 ≤3 常驻 / ≤24 MiB |
| [REPOS.md](./REPOS.md) | 插件仓库形态、发布流程、版本兼容；R9 开源资产自包含 |
| [OPEN-SOURCE.md](./OPEN-SOURCE.md) | 逐仓开源资产矩阵与九件套规范（§3 / §4） |
| [CORE.md](./CORE.md) | `installer` / `market` / supervisor 的 lazy 配额仲裁规格 |

> 目录的价值是让"对标"可执行，也让**预算可执行**：22 个产品插件里只有 2 个常驻（`site` / `terminal`），硬上限 3。谁想让自己的插件常驻，先回答"它凭什么替代 site / terminal 其中之一"。
