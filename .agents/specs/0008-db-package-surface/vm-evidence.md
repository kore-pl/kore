# VM 真实取证：数据库软件安装/卸载与 PostgreSQL 跨大版本升级

> 状态: 已完成（2026-12-04 VM 取证） · 里程碑: M5

- 日期：2026-12-04
- 环境：临时 Ubuntu 24.04 云镜像 VM（libvirt/KVM，2 vCPU / 2 GiB / 20 GiB），默认 NAT 网络
- 宿主口径：只在 VM 内 `apt` 与建集群；宿主机未装包、未改配置
- 完整原始日志：[vm-verify.log](./vm-verify.log)（690 行）

## 1. 结果摘要

| 验证项 | 命令 | 结果 |
| --- | --- | --- |
| 安装 MySQL | `apt-get install -y mysql-server` | 成功，`MYSQL_VERSION=8.0.46-0ubuntu0.24.04.5` |
| 卸载 MySQL | `apt-get remove -y mysql-server` | 成功，`dpkg-query` 不再显示 installed（`MYSQL_REMOVED_OK`） |
| 安装 PostgreSQL 16/17 | PGDG `apt-get install -y postgresql-16 postgresql-17` | 成功 |
| 目标集群清理 | `pg_dropcluster 17 main --stop` | 成功（等价 `reset_target=true` 的前置步骤） |
| 跨大版本升级 | `pg_upgradecluster 16 main 17` | 成功；`17 main 5432 online`，`16 main 5433 down` |
| 数据回读 | `select count(*) from kore_probe`（17/main） | `1`，迁移前写入的探针行仍在 |

PGDG 源：`deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main`。

## 2. 与插件行为的对应关系

- 插件的 `package.install/upgrade/uninstall` 发出的 argv 与上表一致（apt 系）：
  - `apt-get update`
  - `apt-get install -y --no-install-recommends <pkg>`
  - `apt-get install -y --only-upgrade --no-install-recommends <pkg>`
  - `apt-get remove -y <pkg>`
- 插件 `cluster.upgrade` 的顺序为：
  1. `pg_dropcluster <to> <cluster> --stop`（仅当 `reset_target=true` 且目标集群存在）
  2. `pg_upgradecluster <from> <cluster> <to>`
  3. 失败时 `pg_dropcluster <to> <cluster> --stop` + `pg_ctlcluster <from> <cluster> start`
  4. 成功后用 `pg_lsclusters` 回读在线状态
- 本次 VM 按同一顺序人工执行了 1 → 2 → 4，成功路径已取证。

## 3. 未取证 / 限制

- **失败回退路径未在 VM 复现**：人为让 `pg_upgradecluster` 中途失败需要注入磁盘/权限故障，本轮未构造；该路径只有单元测试（fake 通道断言调用顺序与错误透传）。
- **未在 VM 内运行 kore 内核与真实插件进程**：本次验证的是插件将要下发的底层命令序列，不包含 root-action 通道、审计与 changes.jsonl 的端到端链路。
- **dnf 路径未取证**：VM 为 Ubuntu（apt 系），RHEL 系本机不具备可用 VM；dnf 形状只有形状测试锁定。
- 本次未测试 MySQL 数据目录在 `remove` 后的保留状态（命令语义为 remove，不做 purge）。

## 4. 批次 4 补充取证（2026-12-04，临时 VM）

本轮把上一轮的三项“未取证”全部放临时 VM 复现，宿主只读；证据目录
`/home/pt/Work/GolandProjects/kore-pl/.agents/specs/0009-vm-evidence-batch/evidence/`
（同时复制到 `kore/.agents/specs/0009-vm-evidence-batch/` 随仓提交）。

### 4.1 Rocky 9：dnf 安装 / 升级 / 卸载

| 步骤 | 命令（经 kore root-action） | 结果 |
| --- | --- | --- |
| 安装 | `pkg-dnf-install mariadb-server` | `mariadb-server-10.5.29-5.el9.x86_64` |
| 升级 | 先 `dnf module reset/enable mariadb:10.11`，再 `pkg-dnf-upgrade mariadb-server` | `10.5.29-5.el9` → `10.11.19-1.module+el9.9.0+40518+de5bbe1c` |
| 卸载 | 账本回滚 `ledger-rollback-execute` | `rpm -q mariadb-server` → “is not installed”（exit 1） |

证据：`evidence/rocky/rpm-*.txt`、`mariadb-version-*.txt`、`upgrade-summary.txt`、`module-switch.log`。

### 4.2 Rocky 9：内核 + 插件端到端三记录

| 记录面 | 实测 |
| --- | --- |
| root-action HTTP | `exit_code=0`、`host_change_recorded=true`（`rootaction-install.json`） |
| privilege 审计 | `root.action` / `pkg-dnf-install` 的 `phase=begin` 与 `phase=end`、`decision=allow`、end `exit_code=0`（`audit.txt`） |
| changes.jsonl | `action=pkg-dnf-install`、`reversible=true`、`purge_op.kind=package.remove`、`args=["mariadb-server"]`（`changes-install.jsonl`） |
| 账本回滚 | `ledger-rollback-query` 命中 1 条；`execute` 结果 `outcome=applied`，卸载真实发生，账本追加 `reversible=false`（`ledger-*.json`、`changes-rollback.jsonl`） |

操作注意（非产品缺陷，已记录）：
- `kored audit` 只读 `KORE_STATE_DIR`，不读 `KORE_CONFIG`；导出时必须显式给 `KORE_STATE_DIR`。
- `POST /api/v1/invoke/{plugin}/{method}` 要求插件已启用；未启用返回 `E_CONFLICT`。root-action 通道本身不要求插件进程常驻。

### 4.3 Ubuntu 24.04：PostgreSQL 迁移失败回退

受控注入：在 `/usr/local/bin/pg_upgradecluster` 放置 shim，先真实 `pg_createcluster 17 main`，再 `exit 1`。
`db-postgres.cluster.upgrade`（`from=16,to=17,cluster=main,reset_target=true`）返回：

```
E_UPSTREAM: pg_upgradecluster 执行失败，已回退到升级前状态：命令退出码 1:
injected pg_upgradecluster failure（回退：已删除目标集群 17/main；已启动旧集群 16/main）
```

回退后：`pg_lsclusters` 仅 `16/main online`（17/main 已删除）；旧表 `select count(*)` 仍为 `1`；
审计可查 `pg-dropcluster`（reset + 回退两次）、`pg-upgradecluster`（end `exit_code=1`）、
`pg-ctlcluster 16 main start`（end `exit_code=0`），全部经内核 root-action 通道。

首次尝试失败记录（保留证据）：
- `pg-upgrade-response-1-not-enabled.json`：插件未启用 → `E_CONFLICT`；
- `pg-upgrade-response-2-root-state-denied.json`：状态目录放在 `/root`（0700），降权插件用户无法穿越 → `permission denied`；
  改用 `/srv/kore`（0755）后通过。两项均为取证环境问题，不是产品缺陷。
