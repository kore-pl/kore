# 批次 4 规格：VM 真实取证（dnf / PG 回退 / root-action 端到端）

> 状态: 已执行（2026-12-04，VM 取证全部通过） · 里程碑: M5 · 来源: 用户 2026-12-04 指令“继续下一批，仍用临时 VM、宿主只读”
> 工作区: `kore` / `kore-plugin-db-mysql` / `kore-plugin-db-postgres`（三仓独立 git）
> 关联: `.agents/specs/0008-db-package-surface/`（上一批功能实现）、`kore/docs/PARITY-MATRIX-2026-12.md` §7
> 硬约束: **宿主只读**——不在宿主安装/卸载软件包、不改系统配置；所有真实执行放临时 VM；用完即清理。

## 1. 目标（三项，全部要真实证据）

1. **G1 dnf 取证**：在 Rocky/RHEL 系 VM 内用 kore 的 `pkg-dnf-*` 受控动作完成 `mariadb-server` 的安装、升级尝试、卸载，记录 `rpm -q` 前后版本。镜像不可用或源无更新时如实记录，不伪造成功。
2. **G2 PG 失败回退**：在 Ubuntu VM 内构造 `pg_upgradecluster` 失败（受控注入），经 `db-postgres.cluster.upgrade` 真实调用，验证插件回退链路：删除目标集群 → 重启旧集群 → 旧集群 online、目标集群消失、旧数据仍在。
3. **G3 端到端三记录**：同一 Rocky VM 内以 root 起 `kored`，安装 `db-mysql` 插件包，经管理员会话调用 root-action `pkg-dnf-install`，三处都可查：
   - root-action HTTP 通道返回 `exit_code=0` 且 `host_change_recorded=true`；
   - privilege 审计（state.db）出现 `root.action` 的 `begin`/`end` 且 `decision=allow`；
   - `<state>/changes.jsonl` 出现一条 `pkg-dnf-install`，`reversible=true`，`purge_op.kind=package.remove`，`args=["mariadb-server"]`。
   随后执行 `ledger-rollback-query/execute`，验证卸载真实发生且账本追加 `reversible=false` 条目。

不做：新增业务功能、任意包名安装、远程 push、与上述取证无关的脏文件提交。

## 2. 已确认事实（来自现有代码与上一批证据）

1. `kore` 版本 `0.1.15`；`pkg/pluginapi/rootpolicy.go` 已有 apt-get/dnf 窄形状，受控闭集为
   `mysql-server|default-mysql-server|mariadb-server|postgresql|postgresql-1[0-9]|postgresql-server`。
2. `kore-plugin-db-mysql/info.json` 的 `pkg-dnf-install`：`argv=["dnf","install","-y"]`、`writes_host=true`、`purge_kind=package.remove`、`target=数据库软件包`；包名由追加参数传入。
3. `kore-plugin-db-postgres/info.json` 有 `pg-upgradecluster` / `pg-dropcluster` / `pg-ctlcluster` 三条动作；`cluster.upgrade` 的失败回退顺序为 `pg_dropcluster <to> <cluster> --stop` → `pg_ctlcluster <from> <cluster> start`。
4. root-action 入口：`POST /api/v1/plugins/{id}/root-action`，管理员会话需 CSRF 双提交（cookie `kore_csrf` == 头 `X-Kore-CSRF`）；登录 `POST /api/v1/auth/login` 同时下发会话与 CSRF cookie。
5. 提权执行要求 kored 以 root 运行；`serve_runtime.go` 已装配 `rootActionAuditor`、`newRootChangeRecorder(stateDir)`、`newLedgerRollbackRunner(stateDir)`。
6. 插件安装：`kored install --package <id>-<ver>.tar.gz --sha256 <hex> --config <cfg>`；`map` 清单由 state 目录/插件目录加载，`RootAction` 查询只读内存清单，不要求插件进程常驻。
7. 宿主：`go1.26.8`、`sudo -n`、`/dev/kvm`、`virsh`/`virt-install`/`qemu-img`/`cloud-localds` 均可用；`/mnt/data/vm` 为 libvirt 默认镜像目录（需 sudo）；`default` 网络活动。
8. 上一批 Ubuntu VM 证据：mysql-server 装/卸成功；PG 16→17 成功。VM 已删除。

## 3. 宿主侧构建（只写工作区，不装包）

```bash
mkdir -p /tmp/kore-vm
cd kore
CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build -trimpath -buildvcs=false \
  -ldflags="-s -w -X main.version=0.1.15" -o /tmp/kore-vm/kored ./cmd/kored

cd ../kore-plugin-db-mysql && make dist   # 产出 dist/db-mysql-0.10.0.tar.gz
cd ../kore-plugin-db-postgres && make dist # 产出 dist/db-postgres-0.10.0.tar.gz
sha256sum dist/*.tar.gz
```

`make dist` 若因 host 工具链问题失败，退回 `make build` + 按 `dist` 目标同样的 stage 规则手工打包，并在证据里注明。

## 4. VM 基础设施（sudo，全部在 /mnt/data/vm 或 /tmp）

1. 镜像：
   - Rocky 9：`https://download.rockylinux.org/pub/rocky/9/images/x86_64/Rocky-9-GenericCloud-Base.latest.x86_64.qcow2`
   - Ubuntu 24.04：`https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img`
   下载到 `/mnt/data/vm/kore-evidence/`，`qemu-img info` 校验。失败即记录 G1 未取证（G3 改用 Ubuntu + apt 通道，仍须三记录）。
2. 每台 VM：
   - `ssh-keygen -t ed25519 -N '' -f /tmp/kore-vm/id_ed25519`
   - `cloud-localds seed.iso user-data meta-data`：用户 `kore`、该公钥、`sudo NOPASSWD:ALL`、`package_update: false`
   - `qemu-img create -f qcow2 -F qcow2 -b <base> <name>.qcow2 20G`
   - `virt-install --name <name> --memory 4096 --vcpus 4 --disk <overlay>,format=qcow2 --disk seed.iso,device=cdrom --import --osinfo detect=on,require=off --network network=default --noautoconsole`
   - `virsh domifaddr <name> --source lease` 取 IP；`ssh -o StrictHostKeyChecking=no -i /tmp/kore-vm/id_ed25519 kore@<ip>`。
3. 任何一步失败：`virsh destroy` + `virsh undefine --remove-all-storage`，保留失败日志到 evidence 目录。

## 5. G1+G3：Rocky VM

### 5.1 环境
```bash
sudo dnf -y install curl tar   # 仅 VM 内
mkdir -p /root/kore
# 拷入：/tmp/kore-vm/kored、dist/db-mysql-0.10.0.tar.gz
```

配置文件 `/root/kore/config.yaml`：
```yaml
server:
  addr: "127.0.0.1:8787"
auth:
  session_ttl: "12h"
  cookie_secure: "auto"
paths:
  state_dir: "/root/kore/state"
  run_dir: "/root/kore/run"
  log_dir: "/root/kore/log"
```

口令与安装：
```bash
printf 'KoreVm!2026' | /root/kore/kored admin-password --set --stdin --config /root/kore/config.yaml
KORE_CONFIG=/root/kore/config.yaml /root/kore/kored install \
  --package /root/kore/db-mysql-0.10.0.tar.gz --sha256 <sha256>
```

启动（PATH 含 /usr/local/bin，供 G2 的 shim 也用同一口径）：
```bash
nohup env KORE_CONFIG=/root/kore/config.yaml \
  PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /root/kore/kored serve > /root/kore/serve.log 2>&1 &
curl -fsS http://127.0.0.1:8787/-/healthz
```

### 5.2 登录与调用
```bash
curl -sS -c /root/kore/jar -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"KoreVm!2026"}' \
  http://127.0.0.1:8787/api/v1/auth/login
csrf=$(awk '$6=="kore_csrf"{print $7}' /root/kore/jar)
curl -sS -b /root/kore/jar -H "X-Kore-CSRF: $csrf" -H 'Content-Type: application/json' \
  -d '{"action_id":"pkg-dnf-install","args":["mariadb-server"]}' \
  http://127.0.0.1:8787/api/v1/plugins/db-mysql/root-action | tee /root/evidence/rootaction-install.json
rpm -q mariadb-server | tee /root/evidence/rpm-after-install.txt
```

### 5.3 三记录核验
```bash
# ① HTTP 响应：exit_code=0、host_change_recorded=true（jq）
# ② 审计：state.db
KORE_CONFIG=/root/kore/config.yaml kored audit --since '-10m' | tee /root/evidence/audit.txt
# ③ 账本
cat /root/kore/state/changes.jsonl | tee /root/evidence/changes-install.jsonl
```
判定：审计中至少一条 `root.action` + `phase=begin/end` + `decision=allow`；账本条目 `action=pkg-dnf-install`、`reversible=true`、`purge_op.kind=package.remove`、`args=["mariadb-server"]`。

### 5.4 升级尝试（G1）
优先尝试真实版本变化：
```bash
dnf -y module reset mariadb
dnf -y module enable mariadb:10.5
# 若已安装 10.5，切到 10.11 需要先让 10.11 可见：
dnf -y module reset mariadb && dnf -y module enable mariadb:10.11
rpm -q mariadb-server
```
再调用 root-action `pkg-dnf-upgrade`（`args=["mariadb-server"]`），记录升级前后版本与响应。
若源中无更高版本或模块切换不可行：如实记录“升级动作执行成功但版本未变化/升级被源状态阻断”，不写成版本已升级。

### 5.5 回滚闭环
```bash
curl ... -d '{"action_id":"ledger-rollback-query","op":"query"}' > /root/evidence/ledger-query.json
# 取 confirm token
curl ... http://127.0.0.1:8787/api/v1/plugins/db-mysql/root-action/ledger-rollback-execute/confirm-token
curl ... -d '{"action_id":"ledger-rollback-execute","op":"execute","confirm":"<token>"}' > /root/evidence/ledger-execute.json
rpm -q mariadb-server   # 期望 “未安装”
tail -n 2 /root/kore/state/changes.jsonl > /root/evidence/changes-rollback.jsonl
```
判定：包已卸载；账本新增 `reversible=false` 条目；审计新增对应 begin/end。

### 5.6 取证归档
VM 内 `/root/evidence` 打包，`scp` 回 `.agents/specs/0009-vm-evidence-batch/evidence/rocky/`。

## 6. G2：Ubuntu VM（PG 失败回退）

### 6.1 环境
```bash
sudo apt-get update
sudo apt-get install -y postgresql-common postgresql-16 curl
# PGDG 17（与上一批同一路径）
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main" | sudo tee /etc/apt/sources.list.d/pgdg.list
sudo apt-get update && sudo apt-get install -y postgresql-17
```
写入旧集群数据：
```bash
sudo -u postgres psql -p 5432 -c "create table evidence(id int); insert into evidence values (1);"
sudo -u postgres psql -p 5432 -c "select count(*) from evidence;" | tee /root/evidence/pg16-count-before.txt
```

### 6.2 kore + 插件
同 §5.1（Ubuntu 用 apt 安装 curl/tar），安装 `db-postgres-0.10.0.tar.gz`，起 kored。

### 6.3 受控故障注入
在 `/usr/local/bin/pg_upgradecluster` 放 shim：
```bash
#!/usr/bin/env bash
# 受控故障注入：先真实创建目标集群，再以失败退出，验证回退会删除它并重启旧集群。
pg_createcluster "$3" "$2" >/tmp/shim-create.log 2>&1 || true
echo "injected pg_upgradecluster failure" >&2
exit 1
```
`chmod 0755`。kored 的 PATH 已把 `/usr/local/bin` 放最前。

### 6.4 调用与判定
```bash
curl -sS -b jar -H "X-Kore-CSRF: $csrf" -H 'Content-Type: application/json' \
  -d '{"from":"16","to":"17","cluster":"main","reset_target":true}' \
  http://127.0.0.1:8787/api/v1/invoke/db-postgres/db-postgres.cluster.upgrade \
  | tee /root/evidence/pg-upgrade-response.json
pg_lsclusters | tee /root/evidence/pg-clusters-after.txt
sudo -u postgres psql -p 5432 -c "select count(*) from evidence;" | tee /root/evidence/pg16-count-after.txt
```
判定：
- 响应为错误（`E_UPSTREAM` 或 `upstream`），消息含“回退”；
- `pg_lsclusters` 中 `16/main online`，`17/main` 不存在；
- 旧表 count 仍为 1；
- 审计可查到 `pg-dropcluster` 与 `pg-ctlcluster` 的 root.action 记录（说明回退真实经过内核通道）。
异常则如实记录，不把“回退未完成”写成成功。

## 7. 可能暴露的代码问题与修复口径

若 e2e 暴露装配/协议问题（例如插件包安装失败、root-action 500、账本未写），按最小改动修复：
- `kore`：只改与 root-action/账本/审计直接相关的文件；`gofmt -l` 干净、`go vet ./...`、相关包 `go test -race -count=1`。
- 插件仓：只改 `internal/<pkg>/...` 与 `info.json`/`manifest.json`；`go vet ./...`、`go test ./... -race -count=1`。
每仓独立 `git commit -s`，只 `git add` 本批文件。

## 8. 文档与提交

1. 追加 `.agents/specs/0008-db-package-surface/vm-evidence.md`：本轮 G1/G2/G3 结果、证据文件索引、未取证项与原因。
2. 更新 `kore/docs/PARITY-MATRIX-2026-12.md` §7：标注 dnf 安装/卸载/升级、PG 失败回退、root-action 三记录的真实取证状态。
3. 本批 spec 目录（`0009-vm-evidence-batch/`）与 evidence 一并提交。
4. 提交范围：上述文档 + 必要的极小代码修复；**不提交**既有脏文件（`.agents/*` 其它内容、AGENTS.md、Makefile、docs/ARCHITECTURE.md 等）。
5. `git commit -s`，**不 push**。

## 9. 清理与收尾

- `virsh destroy` + `virsh undefine --remove-all-storage` 两台 VM；删除 `/mnt/data/vm/kore-evidence/` 下镜像/overlay/seed。
- 删除 `/tmp/kore-vm` 临时二进制与私钥。
- 汇报：三仓提交号、证据路径、G1/G2/G3 通过/未取证项、剩余风险。

## 10. 验收标准

- [ ] G1：dnf 安装与卸载有 `rpm -q` 前后对照；升级有真实前后版本或如实说明未变化原因。
- [ ] G2：失败回退后旧集群 online、目标集群消失、旧数据 count 不变；响应与审计可复现。
- [ ] G3：HTTP 响应、审计 begin/end、changes.jsonl 三处同时存在且字段符合预期；回滚真实卸载。
- [ ] 宿主未新增软件包、未改系统配置；临时 VM 与镜像已清理。
- [ ] 三仓提交仅含本批文件，未 push。
