# 对标矩阵（2026-12）：服务器运维管理面 / 软件生命周期口径

> 状态: 生效（2026-12 口径，持续更新） · 里程碑: M5

> 本文件**取代**旧版「功能点勾对」矩阵。旧版以方法数量计分，导致数据库/Redis 插件把
> 「库表内容 / 键值数据」当成核心能力，抽象层错误。本版以**软件/服务的生命周期**为
> 唯一对比维度，先界定每个插件管理什么、不管理什么，再评估达标度。

## 0. 产品定位（硬标准）

这是**服务器运维管理产品**（对标宝塔面板 / 1Panel 的运维管理面），不是开发调试工具。

插件能力只围绕以下八类：

1. 安装部署
2. 配置调优
3. 启停与自启
4. 版本升级 / 回滚
5. 备份恢复
6. 监控告警
7. 安全加固
8. 日志排查

**不作为核心 / 不做对标主线**（可以有，但优先级低、不占主要设计投入）：

- 代码调试、断点、变量查看；
- 开发环境 / 构建工具 / 包管理开发工作流；
- 代码级性能剖析（profiler）；
- 业务数据内容工作台（数据库库表行浏览、Redis 键值浏览等）。

已有且合理的数据面能力**保留**，但在矩阵中标注为「次级」，不参与 D1–D10 评分，
也不因为「有数据面」就判定插件达标。

## 1. 判定维度

| 代号 | 维度 | 判据 |
| --- | --- | --- |
| D1 | 软件发现与版本 | 能识别已安装软件、版本、运行实例 |
| D2 | 安装 / 部署 | 能安装软件或部署应用实例 |
| D3 | 实例生命周期 | 能创建 / 销毁 / 纳管独立实例 |
| D4 | 配置调优 | 能读取并修改服务配置，且能持久化 |
| D5 | 启停 / 自启 | start / stop / restart / reload / enable / disable |
| D6 | 备份 / 恢复 | 能做服务级备份与恢复 |
| D7 | 监控 / 告警 | 状态、指标、健康检查、告警 |
| D8 | 安全加固 | 认证、TLS、访问控制、加固建议 |
| D9 | 日志排查 | 能定位并检索服务日志 |
| D10 | 升级 / 回滚 | 能升级版本并在失败时回滚 |

工具型插件（文件、终端、进程、日志查看、监控采集、服务发现）不按 D1–D10 逐项评分，
只判断「是否越界成开发工具」与「是否稳定可用」。

## 2. 插件边界总表

| 插件 | 管理对象 | 对象类型 | 应做 | 不应做 | 结论 |
| --- | --- | --- | --- | --- | --- |
| service | systemd 单元 | 系统服务 | 列表/详情/日志、启停/自启、受保护单元门控、drop-in 配置 | 任意命令执行、绕过 systemd 管进程 | 定位正确；drop-in 配置写入缺失 |
| network | 主机网络栈 | 系统能力 | 网卡/路由/DNS 配置与启停、链路状态 | 业务流量分析、抓包调试 | 定位正确；写路径未收口 |
| sysconfig | 主机基础配置 | 系统能力 | 主机名/时区/Swap/hosts/sysctl/挂载 | 业务应用配置 | 定位正确；写路径未收口 |
| firewall | 防火墙策略 | 安全服务 | 规则、端口、封禁、转发、启停 | 业务 WAF 规则 | 定位正确 |
| waf | WAF 策略 | 安全服务 | 规则、封禁、L7 开关、日志 | 替用户改业务代码 | 定位正确 |
| ssh-guard | sshd 加固 | 安全服务 | 审计、封禁、加固 drop-in、回滚 | 管理用户业务文件 | 定位正确；真机验证缺失 |
| ssl | TLS 证书 | 安全服务 | 签发/续期/绑定/强制 HTTPS/部署 | 业务密钥托管之外的代码接入 | 定位正确 |
| integrity | 文件完整性 | 安全服务 | 基线、校验、恢复、计划任务 | 代码审计 | 定位正确 |
| backup | 备份任务与数据 | 运维任务 | 创建/恢复/校验/保留/目标/计划 | 备份软件自身的安装升级 | 定位正确（对象是备份数据，不是备份软件） |
| cron | 计划任务 | 运维任务 | 任务 CRUD、启停、日志、模板、迁移 | 管理业务代码 | 定位正确（cron 守护进程由 service 管） |
| monitor | 系统监控 | 运维工具 | 指标采集、告警规则/通知、保留策略 | 业务 APM / 代码级剖析 | 定位正确 |
| logs | 日志 | 运维工具 | 采集、检索、轮转、清理与恢复 | 代码调试 | 定位正确 |
| process | 进程 | 运维工具 | 列表、树、端口、kill/renice、趋势 | 代码级性能剖析 | 定位正确；`trend` 只做系统级 |
| file | 文件 | 运维工具 | 浏览、上传下载、权限、压缩、回收站 | 代码编辑 IDE、构建 | 定位正确 |
| terminal | 交互终端 | 运维工具 | Web 终端会话 | 远程 IDE | 定位正确 |
| discover | 本机服务发现 | 运维工具 | 服务/端口/摘要 | 业务拓扑推测 | 定位正确 |
| container | 容器与镜像 | 软件运行面 | 镜像/容器/网络/日志/启停/更新/健康 | 镜像构建流水线（CI）、代码调试 | 定位正确；D1 版本探测 / D5 启停 / D10 升级计划已交付，D2 引擎安装已实现（待发版） |
| runtime-php/node/python | 语言运行时软件 | 软件 | 版本、启用、扩展安装/卸载、守护进程、日志、诊断 | 项目代码构建、代码调试 | 定位正确 |
| site | 站点 / vhost | 应用实例 | 站点 CRUD、启停、SSL、代理、重写、PHP 绑定、流量 | 管理 nginx 软件本身（归 service） | 定位正确；需明确 nginx 软件边界 |
| app-deploy | 应用实例 | 应用实例 | 模板部署、升级、启停、日志、任务 | 代码编译/构建、调试 | 定位正确 |
| dns | DNS 服务与区域 | 网络服务 | 区域/记录、引擎状态、重载 | 递归解析内容运营 | 定位正确；引擎生命周期（版本/启停/配置/备份）缺失 |
| **db-mysql** | MySQL/MariaDB 软件与实例 | 数据库软件 | D1/D4/D5/D6/D7/D8/D9/D10（数据面为次级） | 数据面不作为对标主线 | **核心偏移（P0）：生命周期缺失，数据面占主导** |
| **db-postgres** | PostgreSQL 软件与实例 | 数据库软件 | D1/D4/D5/D6/D7/D8/D9/D10（数据面为次级） | 同上 | **核心偏移（P0）** |
| **redis** | Redis 软件与实例 | 缓存软件 | D1/D4/D5/D6/D7/D8/D9（数据面为次级） | 数据面不作为对标主线 | **核心偏移（P0）** |
| echo | 协议自检 | 基础设施 | 协议回显 | 业务能力 | 非业务插件 |

## 3. P0：核心偏移（补生命周期，保留已有数据面）

### 3.1 db-mysql

**实施状态（2026-12-04）：已完成**（`c00524f`）。新增 `server.start/stop/restart/reload/enable/disable` + `server.logs`，经内核 root-action 执行 systemctl 并回读；数据面保留并降级标注。

**现状能力（错误核心）**

- 数据内容：`query`、`exec`、`tables`、`tableRows`、`describeTable`、`indexes`、
  `explain`、`insertRow`、`updateRow`、`deleteRow`、`createIndex`、`dropIndex`
- 服务面（保留）：`instances`、`status`、`slowlog`、`config.get/set`、
  `databases`、`createDatabase/dropDatabase`、用户与授权、`export/import`
- 缺口：安装/版本管理、实例启停、配置持久化、升级/回滚、错误日志

**目标设计**

- 核心对象：MySQL/MariaDB **软件与实例**。
- 保留：实例探测、版本、状态、慢日志、运行时变量调优、逻辑库/用户/授权、
  逻辑备份恢复（export/import 归入 D6）。
- 降级：上列 12 个数据内容/开发工具方法**保留**，在文档与前端标注为「数据工作台（次级）」，
  不纳入 D1–D10 评分，不作为对标主线。
- 新增：`server.start/stop/restart/reload/enable/disable`、`server.version`、
  `server.logs`、`config.persist`（写 `conf.d`，待内核文件类别）。

### 3.2 db-postgres

**实施状态（2026-12-04）：已完成**（`551d719`）。新增 `server.start/stop/restart/reload/enable/disable` + `server.logs`，支持版本化/集群单元探测；数据面保留并降级标注。

与 MySQL 同构：

- 降级：`query`、`exec`、`tables`、`tableRows`、`insertRow`、`updateRow`、
  `deleteRow`、`describeTable`、`indexes`、`createIndex`、`dropIndex`、`explain`
  **保留**为次级数据工作台，不纳入对标主线。
- 核心保留：实例/状态/慢日志（含 slowlogEntries）、配置、库/用户/授权、
  backup/restore/backupList/backupDelete/backupDownload。
- 新增：`server.start/stop/restart/reload/enable/disable`、`server.version`、`server.logs`。

### 3.3 redis

**实施状态（2026-12-04）：已完成**（`d397abd`）。新增 `server.start/stop/restart/reload/enable/disable`、`server.logs`、`config.rewrite`（CONFIG REWRITE）；systemd/journalctl 调用隔离到 `internal/redislife`，保持执行面无 `os/exec`；键值面保留并降级标注。

**现状能力（错误核心）**

- 数据内容：`keys`、`get`、`keyInfo`、`ttl`、`delete`、`set`、`expire`、`persist`、
  `rename`、`move`、`copy`、`dbList`、`dbSelect`、`keyScan`、`keyValue`、`keySet`、
  `keyDelete`、`keyTtl`、`keyRename`、`dbFlush`
- 服务面（保留）：`instances`、`info`、`memory`、`persistence`、`slowlog`、
  `serverConfig.get/set`、`config.get/set`、`bgsave`
- 缺口：启停/自启、版本显式探测、配置持久化（CONFIG REWRITE）、备份文件落盘/恢复、
  错误日志

**目标设计**

- 核心对象：Redis **软件与实例**。
- 保留服务观测与调优面；`bgsave` 归入 D6 的备份动作。
- 降级：上列 20 个键值/数据方法**保留**为次级数据工作台，不纳入 D1–D10 评分。
- 新增：`server.start/stop/restart/reload/enable/disable`、`server.version`、
  `config.rewrite`、`server.logs`、`backup`（RDB 落盘到备份目录）。

## 4. P1：定位正确但生命周期不完整

| 插件 | 缺口 | 处理 |
| --- | --- | --- |
| container | 引擎版本/启停/安装/升级（D1/D2/D5/D10） | D1 引擎版本/单元/运行态探测、D5 启停/重启（经 root-action 执行 systemctl，停止/重启需 `confirm:true`）、D10 升级计划（只读给计划与可复制命令、`executed:false`，不代执行）已由插件后端交付（`272e995`；`internal/containerop/engine.go` / `call.go`；`container.engine` / `engine.start|stop|restart|upgrade` 与 3 条 systemctl root_actions）；D2 引擎安装已由 `642a6b6`（`internal/containerop/engine_install.go` / `engine_install_test.go`）实现：`container.engine.install` 闭集 `docker.io|docker-ce|containerd.io`、dry_run 只读预览 + confirm、`writes_host`/`target`/`purge_kind=package.remove` 可回滚、回读版本未变不报成功；主壳 `web/container.js` 已加安装入口；待 dist 重打 + 索引收录 + 插件 go.mod 的 SDK 版本同步到含 ADR-0075 形状后恢复 SDK 全量校验 |
| dns | 引擎版本/启停/配置/备份（D1/D5/D6/D10） | D1 版本/单元探测、D5 启停/重启（systemctl root-action；停止/重启由面板二次确认后带 `confirm:true` 调用）、D10 升级计划（只给计划不代执行）已由插件后端交付（`9b6b99d`；`internal/dnsop/engine_control.go` / `call.go`；`dns.engine.start/stop/restart/upgrade`、`dns.logs` 与 3 条 root_actions）；D6 配置/备份按 ADR-0051 仍不做，zone/记录面保留；主壳 `web/dns.js` 已接入「DNS 服务管理」面板（启动/停止/重启、升级计划只读） |
| service | drop-in 配置写入（D4） | 复用 ADR-0028 受控写，补 `conf.d` 类别 |
| network | 写路径已接内核通道（`95ee579`） | DNS 的 iface 仍在声明段，待内核新增 `dns` Tail 形状 |
| sysconfig | hosts/sysctl/swap·挂载持久化已接线（`3cd5e61`） | hosts/fstab 走 block_write，sysctl 走独立 drop-in；命令执行仍依赖内核通道 |
| ssh-guard | 真机 sshd 落盘/回滚证据缺失 | 交由并行会话做门禁 e2e 验证 |
| cron | cron 守护进程生命周期 | 由 service 插件覆盖，cron 不再重复 |

## 5. P2：定位正确、按生命周期补齐

按 D1–D10 逐项补缺口，优先顺序：安全类（ssl/ssh-guard/firewall/waf）→ 运行面
（container/runtime/site/app-deploy）→ 观测类（monitor/logs/process）→ 工具类。

## 6. 实施顺序（自主推进）

1. **P0-a db-mysql**：新增实例启停/版本/日志，数据面保留并降级标注；`-race` 验证提交。
2. **P0-b db-postgres**：同上。
3. **P0-c redis**：新增实例启停/配置重写/版本/备份，键值面保留并降级标注。
4. **P1** container / dns 引擎生命周期。
5. 回到批次 2 的主机写路径（network root-action、ADR-0028 块写、sysconfig 接线、
   ssh-guard 真机验证）——这些属于「配置调优/启停」核心能力，不再被当作次要项。

## 7. 实施进度（2026-12-04）

| 项 | 状态 | 证据 |
| --- | --- | --- |
| P0-a db-mysql | 已完成 | `c00524f`；`make check` + `-race` 全绿 |
| P0-b db-postgres | 已完成 | `551d719`；`make check` + `-race` 全绿 |
| P0-c redis | 已完成 | `d397abd`；`make check` + `-race` 全绿 |
| network 写路径 root-action | 已完成 | `95ee579`；`go test ./... -race` 全绿（含 WIP 的 boundary/fault/realnet） |
| dns 引擎生命周期 | 已完成 | `9b6b99d`（`internal/dnsop/engine_control.go` / `call.go`）：D1 版本/单元探测、D5 启停/重启、D10 升级计划（只给计划不代执行）与 `dns.logs` 已交付；D6 配置/备份按 ADR-0051 不做；主壳 `web/dns.js` 已接入「DNS 服务管理」面板（启动/停止/重启，停止与重启二次确认、升级计划只读），`node --check` 与 `make frontend` 通过 |
| container 引擎生命周期 | D1/D5/D10 已交付；D2 已实现待发版闭环 | `272e995`（`internal/containerop/engine.go` / `call.go`；`info.json` 声明 `container.engine` / `engine.start|stop|restart|upgrade` 与 3 条 systemctl root_actions）：D1 版本/单元/运行态探测、D5 启停/重启（停止/重启需面板二次确认带 `confirm:true`）、D10 升级计划（只读、可复制命令、`executed:false`）已交付；D2 引擎安装未做（仅 `install_hint` 提示，形状表无包管理器执行面）；主壳 `web/container.js` 引擎页签已接入（`container.engine` / `engine.start|stop|restart|upgrade` 均有实调用，停止/重启二次确认，升级计划只读），`node --check` 与 `make frontend` 通过；D2 安装由 `642a6b6`（插件 0.6.7）+ 主壳安装入口实现，go test / go vet 全绿，dist / 索引 / SDK 模块版本待收口 |
| ADR-0028 单文件受控块写（hosts/fstab） | 已完成 | kore `block_write`（协议 + `filewrite.Block` + `privilege.fileblock`）；`-race` 全绿 |
| sysconfig hosts / sysctl / swap·挂载持久化接线 | 已完成 | sysconfig `3cd5e61`；SDK v0.6.0；`go test ./... -race` 全绿（含 fake 通道块写/drop-in 单测） |
| 数据库软件安装 / 版本升级（包管理受控面） | 已完成 | kore `5877c2e`（apt/dnf 窄形状 + ADR-0074，白名单 22→24）；db-mysql `f97bd2a`、db-postgres `2dbfeae`（`package.plan` / `install` / `upgrade`，执行走 root-action 并回读版本）；`go test ./...` 与 `internal -race` 全绿 |
| resolvectl dns 每链路追加形状（内核侧） | 已完成 | kore `5877c2e`：`dns` + `[iface, servers...]` Tail；network/dns 插件侧由并行会话接入 |
| 未做：包卸载 / 回滚、PostgreSQL 跨大版本升级 | 已完成 | kore `379d3c3`（apt/dnf remove、`purge_kind=package.remove`、账本回滚执行）；db-mysql `b7fbd69`（`package.uninstall` + 安装闭环）；db-postgres `fcaa3a2` / `ca1b9f9`（`cluster.upgradePlan` / `upgrade`，`reset_target` 清理自动创建的空目标集群） |
| 包卸载语义 | 已完成（保留数据目录） | 使用 `remove` 而非 `purge`；卸载动作不声明 `writes_host`（无可靠回滚），只进提权审计 |
| VM 真实取证（2026-12-04，成功路径） | 已完成 | Ubuntu 24.04：`mysql-server` 8.0.46 安装/卸载成功；PostgreSQL 16/main → 17/main 升级成功，迁移后探针数据 `count=1`；日志 `.agents/specs/0008-db-package-surface/vm-evidence.md` |
| VM 真实取证（2026-12-04，dnf/RHEL） | 已完成 | Rocky 9：root-action `pkg-dnf-install` 装入 `mariadb-server` 10.5.29 → `pkg-dnf-upgrade` 升至 10.11.19（module stream 10.11）→ 账本回滚卸载，`rpm -q` 由已安装变为未安装；证据 `.agents/specs/0009-vm-evidence-batch/evidence/rocky/` |
| VM 真实取证（2026-12-04，PG 失败回退） | 已完成 | Ubuntu 24.04 + PGDG 16/17：受控注入 `pg_upgradecluster` 失败后，插件经内核依次 `pg_dropcluster 17 main --stop` → `pg_ctlcluster 16 main start`；结果 16/main online、17/main 消失、旧表 `count=1`；证据 `.agents/specs/0009-vm-evidence-batch/evidence/ubuntu/` |
| VM 真实取证（2026-12-04，内核端到端） | 已完成 | Rocky 9 内以 root 起 `kored` + 安装 `db-mysql` 包：三处同时有记录——HTTP 返回 `exit_code=0`/`host_change_recorded=true`；审计 `root.action` begin+end（allow）；`changes.jsonl` 的 `pkg-dnf-install` 带 `purge_op=package.remove ["mariadb-server"]`；随后账本回滚真实卸载并追加 `reversible=false` 条目 |
| VM 未取证项 | 如实记录 | RHEL 系没有 `pg_upgradecluster`，跨大版本升级不适用（插件已返回 E_UNSUPPORTED）；其余本轮三项均已真实取证 |
| fault 测试 scope 隔离 | 已完成 | db 两仓 `tests/fault/real_cgroup_test.go` 统一使用 `--slice=kore-test.slice`，OOM 不再污染系统日志 |
| ssh-guard 真实 sshd 落盘/回滚验证 | 交由并行会话 | 本线不再修改 ssh-guard 仓 |

## 8. 判定口径

- 「达标」= 该插件在其管理对象上覆盖 D1–D10 中适用维度，且有真实执行与回读证据；
- 「不适用」= 该维度对工具型插件无意义；
- 「未达标」= 维度适用但缺失或只有计划没有执行；
- 「核心偏移」= 管理对象的核心生命周期能力缺失，而开发工具/数据面能力占主导
  （判 P0：补生命周期、保留数据面并降级，不砍已有合理能力）。
