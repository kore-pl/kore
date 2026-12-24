> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md

# v0.2.0 联动发版 · 批次 1（5 仓，执行者 v020-b1）

> 规则源：`kore/.agents/specs/0020-v020-release/RULES.md`；执行日期：2026-12-24；临时 VM：`kore-v020-b1`（Ubuntu 24.04.5 LTS，192.168.122.6，Go 1.26.8）。
> 提交范围：每仓仅 `info.json` / `manifest.json` / `CHANGELOG.md` 精确 pathspec 一步到位；annotated tag 显式钉 commit sha；**未 push、未建 release、未改索引仓或 kore 主仓**。

## 1. 逐仓结果

| 仓库 | 旧版本 | 新版本 | 旧 requires_kore | 新 requires_kore | commit sha | tag | dist sha256 | size_bytes | VM 命令与退出码 | 未验证项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| kore-plugin-app-deploy | 0.4.3 | 0.4.4 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `4ec3110edb535d27a5b176b609e58a17dff9e930` | `v0.4.4` | `ab216036e5e9b63c4c20c5300f6a7a539bc03ce717dfbde4a584fa1a2ab938ce` | 1709244 | `make dist`×2 exit 0/0、sha 一致；`tar -tzf` 首条目 `info.json`；`gofmt -l .` 0 行 exit 0；`go vet ./...` exit 0；`go test ./... -count=1` exit 0 | 远端 push / release / 索引同步（由 lead 统一执行）；`KORE_REAL_FAULT` 真跑（未改 fault 代码，按规则不跑） |
| kore-plugin-backup | 0.7.1 | 0.7.2 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `29396c1d913e2a15129ebc2cb2eba3a3d2f58f58` | `v0.7.2` | `39429f651d9602e3e850bd563aa79867a672eb99bcdb4a677fa70c2fde753a0b` | 3081089 | 同上全绿（dist1=dist2 sha；`gofmt`/`vet`/`test` exit 0） | 同上 |
| kore-plugin-container | 0.6.7 | 0.6.8 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `f4da4cdf132e35aabea7d9b271bfbef30153662a` | `v0.6.8` | `b687593abc7651c7890d9394074488e447528404e8601f42b2a37d2742934d9e` | 2995565 | 同上全绿（dist1=dist2 sha；`gofmt`/`vet`/`test` exit 0；`info.json.size_bytes` 收口值 2995566，与实测包体差 1，符合 RELEASE §1.3） | 同上 |
| kore-plugin-cron | 0.9.1 | 0.9.2 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `b5891cfa4063615421377105d51a369b8ddf66c2` | `v0.9.2` | `8ed225a4690eb7c327b80732adca61ccc99840e14dc42274f355730e19d5ba47` | 1592409 | 同上全绿（dist1=dist2 sha；`gofmt`/`vet`/`test` exit 0；`info.json.size_bytes` 收口值 1592408，差 −1） | 同上 |
| kore-plugin-db-mysql | 0.10.0 | 0.10.1 | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.3.0` | `d52671f31f85141cd990f2adef8d886f712c393b` | `v0.10.1` | `f7b372ac49f86c7098567cfd1db2d87318c17ad9bea98cf946d0857882570cd3` | 2972395 | 同上全绿（dist1=dist2 sha；`gofmt`/`vet`/`test` exit 0） | 同上 |

`size_bytes` 列为 `stat -c%s dist/<id>-<ver>.tar.gz` 的权威实测字节数；VM 内 `make dist` 回填的 `info.json.size_bytes` 已同步回宿主，未手改。

## 2. VM 与证据

- 建 VM：`qemu-img create -f qcow2 -b /mnt/data/vm/kore-evidence/noble.img -F qcow2 /mnt/data/vm/kore-v020-b1/kore-v020-b1.qcow2 20G` + `virt-install --import --name kore-v020-b1 --memory 4096 --vcpus 4 --osinfo generic`，`cloud-localds` seed（一次性 ed25519 key）。
- 工具链：VM 内 `apt-get install -y make gcc git curl ca-certificates`（exit 0）；Go `go1.26.8.linux-amd64.tar.gz` 官方 tarball sha256 校验 OK，`go version go1.26.8 linux/amd64`。五仓均无 `web/` 工程或 `web-build` 目标，未装 Node/pnpm。
- 依赖解析：`github.com/pengtang1024/kore/pkg/pluginapi`（v0.1.3 / v0.6.2）在 VM 内可由默认 GOPROXY 正常解析，因此**未使用** `GOFLAGS=-modfile` 兜底，仓库 `go.mod` / `go.sum` 零改动。
- 逐仓命令原文、退出码与关键输出：`evidence/b1/vm-verify-detail.log`（每仓 `make dist`×2、`sha256sum`、`stat -c%s`、`tar -tzf` 首条目、`gofmt -l .`、`go vet ./...`、`go test ./... -count=1`）；汇总 `evidence/b1/vm-verify.log`；环境 `vm-create.log` / `vm-apt.log` / `vm-go.log` / `vm-ip.txt`。
- 宿主核对：五仓 `dist/<id>-<ver>.tar.gz` 回传后 `sha256sum` 与 VM 逐字一致；`git cat-file -t v<ver>` 全部为 `tag`，`git rev-parse v<ver>^{}` 等于上表 commit sha。
- 清理：VM `kore-v020-b1` 已 `virsh destroy` + `virsh undefine --remove-all-storage`（见 `evidence/b1/vm-cleanup.log`）；一次性 seed/key/脚本目录 `.tmp/b1-vm` 已删除。宿主 `kore.service` 全程 inactive（既有状态，未碰），未装宿主系统包、未跑宿主构建测试；未 force push / rebase / amend / reset / `git add .`。

## 3. 未验证项（留给 lead 统一收口）

- 五仓未推送远端、未建 GitHub/Gitea release、未更新 `kore-plugins` 索引与 `market/plugins.js`、未重签索引。
- `KORE_REAL_FAULT=1` 真跑未执行（按 kore/AGENTS.md §4，本次仅 bump 元数据、未改 fault 代码，默认 `go test` skip 路径已全绿）。
- G-28 双端 UI 截图未做（本批无 UI 改动）。
