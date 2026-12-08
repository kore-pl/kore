> 状态: accepted · 归属: architect（db-package-surface）· 更新: 2026-12-04 · 里程碑: M5
> 关联: [ADR-0022](./0022-root-command-shapes.md)、[ADR-0018](./0018-privilege-model.md)、[ADR-0073](./0073-host-admin-root-surface.md)、[ADR-0023](./0023-zero-intrusion.md)、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md) §3.1.3、[SECURITY](../SECURITY.md) §15
> 纪律: 本 ADR 只登记证据、裁决、被否项与复审条件；`file:line` 相对 `kore` 仓根，兄弟仓路径相对 `kore-pl`。

# ADR-0074：包管理受控面——apt-get / dnf 的安装与仅升级窄形状

## 0. 问题

`db-mysql` / `db-postgres` 的管理对象是**数据库软件与实例**（安装部署、版本、启停、配置调优、备份恢复、监控），但当前只补齐了启停/日志，**软件安装与版本升级**没有执行通道：

- 插件进程是低权 uid，不能自行 `apt-get` / `dnf`；
- `pkg/pluginapi/rootpolicy.go` 的 `RootCommandPolicies` 里没有 `apt-get` / `dnf`，插件在 `info.json` 里声明这两条命令会在**安装期**被 `ValidateRootAction` 拒绝；
- 结果只能是 `E_UNSUPPORTED`，与「服务器运维管理面板」的定位不符。

同时，`resolvectl dns` 只有 `dns <iface>` + Tail `[serverList]` 一种形状，iface 在**声明段**，插件无法在运行期按用户选择网卡；DNS 插件（并行会话）需要 `dns` + `[iface, servers...]` 的追加形状。

## 1. 备选方案

| 方案 | 内容 | 为什么被否 |
| --- | --- | --- |
| A 不做 | 安装/升级继续 `E_UNSUPPORTED` | 数据库插件无法完成 D1（安装部署）与 D4（版本升级），产品定位不成立 |
| B 通用包名 | 命令名进白名单，包名只做字符集校验 | `apt-get install` 的 postinst 以 root 执行；安装任意包 ≈ 任意 root 代码执行（可从已配置仓库装入后门包）。这与 ADR-0022「命令名不是安全边界」直接冲突 |
| **C 闭集包名（采纳）** | 只开放元数据刷新、安装、仅升级三条语句；包名走 Tail 且限定数据库软件包闭集 | 与 ADR-0022 / ADR-0073 同一设计语言；风险可逐条列出、可测试锁定，不为未来软件包预开面 |
| D 专用 helper | 写一个 root 的 `kore-pkg` 二进制造型化接口 | 新增常驻 root 攻击面，且每个子命令仍要逐条论证；与零侵入（ADR-0023）冲突 |

## 2. 决策

采纳 **C**：在 `pkg/pluginapi/rootpolicy.go` 新增 `apt-get` / `dnf` 两个命令策略（白名单 22 → 24），并新增 `shapeManagedDBPackage`；`resolvectl` 追加一种 Tail 形状。

### 2.1 逐命令形状

| 命令 | 声明 argv（info.json 固定） | Tail（运行期，逐位） | 拒绝面 |
| --- | --- | --- | --- |
| `apt-get` | `update` | 无（禁止追加） | `-o`、`--force-yes`、`--allow-unauthenticated`、`-t`、`dist-upgrade`、`upgrade`、`remove`/`purge`/`autoremove` |
| `apt-get` | `install -y --no-install-recommends` | `shapeManagedDBPackage`（恰好 1 个） | 同上；版本钉 `pkg=1.2`、通配符 `pkg*`、`pkg:arch`、多包 |
| `apt-get` | `install -y --only-upgrade --no-install-recommends` | `shapeManagedDBPackage`（恰好 1 个） | 同上 |
| `dnf` | `makecache` | 无 | `-y` 之外的全局参数；`remove`/`autoremove`/`distro-sync` |
| `dnf` | `install -y` | `shapeManagedDBPackage`（恰好 1 个） | 同上 |
| `dnf` | `upgrade -y` | `shapeManagedDBPackage`（恰好 1 个） | `upgrade` 不带包名（全系统升级）不开放 |
| `resolvectl` | `dns` | `[shapeDNSLink, shapeDNSServerList]`，最后一项可重复 | 首值必须是网卡（拒绝 IP）；server 仅 IP/CIDR 列表，最多 4 个/项；原 `dns <iface>` + `[serverList]` 形状保留 |

`shapeManagedDBPackage` 闭集：

```
mysql-server | default-mysql-server | mariadb-server | postgresql | postgresql-1[0-9] | postgresql-server
```

### 2.2 为什么包名必须在 Tail 而不是声明段

内核执行模型是「声明 argv（安装期校验）+ 追加参数（执行期校验）」。数据库软件包名取决于**运行期的发行版与用户选择**（apt/dnf 二选一、MariaDB 还是 MySQL、PostgreSQL 主版本），无法在 `info.json` 里写死。若不开放 Tail，插件只能声明一条不存在的固定 argv，写能力名义开放、实际不可用——这与 ADR-0073 §2.3 修的是同一个结构性缺陷。

安全面不放松：Tail 元素是 `ArgShape`（含结构化 Check），且这里是**闭集**而不是「合法包名」这种宽形状。放行的是「已定义闭集内的包名」，不是任意值。

### 2.3 `resolvectl dns` 的 iface 追加

`shapeDNSLink` = `shapeIfaceName` 的字符集 + `net.ParseIP(value)==nil`：

- 只复用字符集不够：`resolvectl dns 1.1.1.1` 会被程序解释成链路名 `1.1.1.1`，调用方少写一个 iface 就静默写错链路；
- 追加 `[iface]` = 清空该链路 DNS；`[iface, ip...]` = 设置上游。原 `dns <iface>` + `[serverList]` 形状保留，兼容现有声明。

### 2.4 `writes_host` 取舍（明确登记风险）

安装/升级软件包**确实修改宿主状态**，但本 ADR 的动作**不声明** `writes_host`：

- `writes_host=true` 且无 `purge_op` 的动作会被内核按不可逆处理，要求一次性 confirm 令牌；插件 bearer 拿不到该令牌（ADR-0018 / ADR-0023）。
- 现有 `systemctl-*` 写动作采用同一口径（见 ADR-0073 与 service 插件实现）。

代价：包安装只进 privilege 的 begin/end 审计（含完整 argv、exit_code、dur_ms），**不进** `changes.jsonl` 变更账本，也没有包卸载回滚。这是本 ADR 明确接受的缺口；补齐需要 ADR-0023 增加「package」类 purge kind 与账本字段，属于后续项，不能靠伪造 `writes_host` 绕过。

## 3. 判据

- 形状：`pkg/pluginapi/rootpolicy_hostadmin_test.go` 的 `TestPackageManagerAndResolvectlAppendedShapes`（闭集内放行 + 闭集外 / 危险参数 / 版本钉 / 多包 / dns 首值非网卡 全拒）。
- 数量：`pkg/pluginapi/rootaction_test.go` 的 `TestRootCommandAllowlist`（24 个）。
- 文档：`docs/PLUGIN-PROTOCOL.md` §3.1.3 与本 ADR 同步。
- 插件侧：`db-mysql` / `db-postgres` 的 `package.plan`（只读）/ `install` / `upgrade` 单测（fake OS/Probe/RootAction），执行后回读版本，未变化不伪造成功。

## 4. 复审条件（任一触发即重审）

1. 需要安装闭集外的软件包（redis / nginx / runtime 等）——不得直接放宽为通用包名，须为该组软件单独定义闭集并补 ADR。
2. 需要卸载/降级/跨大版本升级（PostgreSQL `pg_upgradecluster`）。
3. 需要把包安装纳入 `changes.jsonl` 可回滚账本（ADR-0023 扩展）。
4. 发行版包管理器不再只有 apt/dnf（如 apk / pacman）且出现真实消费者。

## 5. 增补（2026-12-04）：卸载、回滚与 PostgreSQL 跨版本工具

### 5.1 新增形状（白名单 24 → 27）

| 命令 | 声明 argv | Tail | 用途 / 拒绝面 |
| --- | --- | --- | --- |
| `apt-get` | `remove -y` | `shapeManagedDBPackage`（1 个） | 卸载数据库软件包；`purge` / `autoremove` / 版本钉 / 通配符仍拒绝 |
| `dnf` | `remove -y` | `shapeManagedDBPackage`（1 个） | 同上 |
| `pg_upgradecluster` | 零参数 | `[shapePGMajor, shapePGCluster, shapePGMajor]` | 跨大版本升级（旧主版本 集群名 新主版本）；只接受 10–19 与合法集群名，不接受 `--link` / `--method` 等选项 |
| `pg_dropcluster` | 零参数 | `[shapePGMajor, shapePGCluster, kwShape("--stop")]` | 失败回退时删除新建集群 |
| `pg_ctlcluster` | 零参数 | `[shapePGMajor, shapePGCluster, start\|stop\|restart]` | 回退后重启旧集群；每个动词单独一条形状 |

`shapePGMajor = ^1[0-9]$`，`shapePGCluster = ^[a-z][a-z0-9_-]{0,31}$`。

### 5.2 安装动作闭环（purge_kind）

`pkg-apt-install` / `pkg-dnf-install` 改为 `writes_host=true`、`target="数据库软件包"`、`purge_kind="package.remove"`：

- 卸载动作（`pkg-apt-remove` / `pkg-dnf-remove`）**不声明** `writes_host`：卸载的回滚需要重装旧版本，当前无法保证，不能伪造回滚信息；
- 升级动作同样只进审计、不进 `changes.jsonl`；
- 安装动作要求目标包**执行前未安装**（插件侧强制），否则回滚会误删用户已有的软件。

purge kind 的协议与执行细节见 [ADR-0023 §12](./0023-zero-intrusion.md)。

### 5.3 PostgreSQL 跨大版本路径

- 仅 Debian/Ubuntu（`pg_upgradecluster` 存在）；RHEL 系返回 `E_UNSUPPORTED`。
- 前置检查：旧主版本集群存在、新主版本软件包已安装、同名目标集群不存在。
- 执行：`pg_upgradecluster <old> <cluster> <new>`；成功后用 `pg_lsclusters` 回读目标集群在线。
- 失败回退：尽力执行 `pg_dropcluster <new> <cluster> --stop` 与 `pg_ctlcluster <old> <cluster> start`，并把回退结果如实返回；回退失败不得报告成功。

风险：这三个命令可迁移/删除数据库集群，属高影响面；仅由 db-postgres 的 admin 方法在用户显式确认后调用，并留 begin/end 审计。跨版本升级不写入 `changes.jsonl`（无可信回滚）。

## 6. 增补注记（2026-12-08，append-only）

[ADR-0075](./0075-container-engine-package-surface.md) 在本 ADR 的包名闭集上扩展容器引擎包（`docker.io` / `docker-ce` / `containerd.io`，`podman` 不纳入），供 container 插件 D2 引擎安装真执行；**本 ADR 扩展闭集，其余继续有效**，原文不改。引擎包只挂在现有 apt-get / dnf 的安装与仅升级语句 Tail 上逐位校验，不开放引擎卸载与跨版本升级迁移；闭集外软件仍按 §4.1 走新 ADR，不放宽为通用包名。
