# 批次 4 任务清单：VM 真实取证

> 状态: 已完成（2026-12-04） · 里程碑: M5
> 对应规格：[spec.md](./spec.md)
> 顺序不可跳；每项完成即产出证据，失败如实记录并继续可独立项。

## P. 准备（宿主只读）

- [x] P1 建 `/tmp/kore-vm`，构建 `kored`（`CGO_ENABLED=0 GOAMD64=v1`，`-X main.version=0.1.15`）。
- [x] P2 构建 `kore-plugin-db-mysql/dist/db-mysql-0.10.0.tar.gz` 与 `kore-plugin-db-postgres/dist/db-postgres-0.10.0.tar.gz`，记录 sha256。
- [x] P3 生成临时 SSH 密钥；下载 Rocky 9 与 Ubuntu 24.04 cloud 镜像到 `/mnt/data/vm/kore-evidence/`（失败则标记 G1 未取证）。
- [x] P4 起两台 VM（Rocky / Ubuntu），确认 SSH 可达。

## G1 + G3. Rocky VM

- [x] R1 VM 内建 `/root/kore/config.yaml`（`server.addr=127.0.0.1:8787`、state/run/log 在 `/root/kore`）。
- [x] R2 `kored admin-password --set --stdin` 设口令；`kored install --package db-mysql-0.10.0.tar.gz --sha256 <hex>` 成功。
- [x] R3 起 `kored serve`，`/-/healthz` 返回 ok。
- [x] R4 管理员登录，取得会话与 CSRF。
- [x] R5 root-action `pkg-dnf-install` + `args=["mariadb-server"]`：记录响应、`rpm -q`、`changes.jsonl`、`kored audit`。
- [x] R6 判定三记录齐全（HTTP / 审计 begin+end / 账本 reversible+purge_op）。
- [x] R7 升级尝试：`pkg-dnf-upgrade`；记录前后版本；无可用更新则如实记录。
- [x] R8 ledger 回滚：`ledger-rollback-query` → confirm-token → `ledger-rollback-execute`；验证 `rpm -q` 已卸载、账本新增 `reversible=false`、审计有对应记录。
- [x] R9 `/root/evidence` 打包并 scp 回 `.agents/specs/0009-vm-evidence-batch/evidence/rocky/`。

## G2. Ubuntu VM

- [x] U1 安装 postgresql-16 与 PGDG postgresql-17；在 16/main 建表并写入 1 行，记录 count。
- [x] U2 安装 kore + `db-postgres` 包并起服务（PATH 含 `/usr/local/bin`）。
- [x] U3 放受控 shim `/usr/local/bin/pg_upgradecluster`（`pg_createcluster "$3" "$2"` 后 `exit 1`）。
- [x] U4 调用 `db-postgres.cluster.upgrade`（from=16,to=17,cluster=main,reset_target=true）。
- [x] U5 判定：响应含“回退”；`pg_lsclusters` 16/main online 且 17/main 不存在；旧表 count 仍为 1；审计有 pg-dropcluster / pg-ctlcluster。
- [x] U6 证据 scp 回 `.agents/specs/0009-vm-evidence-batch/evidence/ubuntu/`。

## F. 修复与提交（仅当有代码问题）

- [x] F1 若暴露问题：按 spec §7 最小修复，三仓分别 gofmt/vet/test（必要时 `-race`）。
- [x] F2 追加 `0008-db-package-surface/vm-evidence.md`（本轮结果与未取证项）。
- [x] F3 更新 `kore/docs/PARITY-MATRIX-2026-12.md` §7。
- [x] F4 三仓 `git add` 仅本批文件 → `git commit -s`；**不 push**。

## C. 清理

- [x] C1 `virsh destroy` + `virsh undefine --remove-all-storage` 两台 VM。
- [x] C2 删除 `/mnt/data/vm/kore-evidence/` 与 `/tmp/kore-vm`。
- [x] C3 确认宿主无新增软件包/配置改动；输出提交号与证据索引。
