# 0018 · 两个面板仓 Go 门禁 VM 复验（独立 verifier）

> 状态: 已完成 · 日期: 2026-12-23 · 里程碑: M5 · 树 `tree-55511702ab6ffe3f`
> 角色: 独立 verifier（`panel-test-vm`，G-09，不复用实现者结论）
> 依据: [panel-usability.md](panel-usability.md) §5 未验证项、根 `AGENTS.md`（测试与验证默认在 VM 内执行）
> 纪律: 只验证不改代码；未 commit / push；未装宿主包；未碰宿主运行态；VM 已清理。
> 证据: [evidence/ubuntu-noble/panel-test-vm/](evidence/ubuntu-noble/panel-test-vm/)

## 1. 结论

**两个面板仓在临时 Ubuntu 24.04.5 VM + Go 1.26.8 内全绿。** 逐仓 6 项命令（gofmt / vet / test / ZeroParam / make build / make check）
**全部 exit 0**，未发现代码缺陷。`TestWriteMethodsZeroParam`（G-33 A1）在两个仓里都**真实执行并 PASS**（`-v` 原文可见），不是「无匹配用例但 ok」的假绿。

唯一的环境问题是**版本解析**：`GOWORK=off` 时 `github.com/pengtang1024/kore/pkg/pluginapi@v0.6.3` 无法从 Go proxy 解析
（`invalid version: unknown revision pkg/pluginapi/v0.6.3`）。按任务允许的方式，用**仓库外**临时 modfile 加
`replace => <VM 内>/kore/pkg/pluginapi` 解决；仓库内 `go.mod` / `go.sum` 的 sha256 与宿主一致，**未被写入**。

## 2. 环境

| 项 | 值 | 来源 |
| --- | --- | --- |
| VM | `kore-ptv1`，4 vCPU / 3915 MiB / 30 GiB overlay | `00-vm-create.log` |
| 系统 | Ubuntu 24.04.5 LTS（Noble），kernel 6.8.0-147-generic | `01-vm-ssh.log`、`06-vm-env-full.log` |
| 基础镜像 | `/mnt/data/vm/kore-evidence/noble.img`（qcow2 backing） | `00-vm-create.log` |
| Go | go1.26.8 linux/amd64，官方 tarball sha256 `d0f743b3…b57b` | `03-vm-go.log` |
| gcc / make / git | gcc 13.3.0、GNU Make 4.3、git 2.43.0 | `02-vm-toolchain.log` |
| 网络 | libvirt `default`，VM IP 192.168.122.53 | `01-vm-ssh.log` |

VM 通过 `cloud-localds` seed（用户 `kore`、一次性 ed25519 key、`sudo NOPASSWD`）+ `qemu-img create -b noble.img` +
`virt-install --import` 建立；同一时刻没有其它 VM 在跑（`tiny10-live` / `win11-live` 均为关闭，未触碰）。

## 3. 源码传入与模块解析

源码用 `tar` 快照经 SSH 传入 VM 的 `~/kore-pl/`，目录布局保持 `kore-plugin-panel-web/go.work` 的
`../kore/pkg/pluginapi` 相对路径可解析：

- 传入：`kore/`、`kore-plugin-panel-web/`、`kore-plugin-panel-desktop/`；快照 241 MiB，解压后 kore 302 MiB、两面板各 11 MiB（`04-transfer.log`）。
- 排除：`.git`、`node_modules`、`target`、`.verify-gocache*`（任务要求），另加 `kore/.tmp`（11 GiB 本地构建缓存）、
  `kore/data`、`kore/run`、`kore/logs`、`kore/bin`、`kore/dist-legacy`、`*.pid`（运行态 / 缓存，不应进入 VM）。

**版本解析（归因：环境，不是代码缺陷）**：`GOWORK=off` 下 `go mod download` 失败（`05-vm-env.log`）：

```text
$ GOWORK=off go mod download github.com/pengtang1024/kore/pkg/pluginapi
go: github.com/pengtang1024/kore/pkg/pluginapi@v0.6.3: invalid version: unknown revision pkg/pluginapi/v0.6.3
MOD_DL_EXIT=1
```

解决（不写仓库）：每仓 `cp go.mod /tmp/<id>.mod && cp go.sum /tmp/<id>.sum`，在临时 modfile 末尾追加
`replace github.com/pengtang1024/kore/pkg/pluginapi => /home/kore/kore-pl/kore/pkg/pluginapi`，以
`GOFLAGS=-modfile=/tmp/<id>.mod` + `GOWORK=off` 执行全部命令。`make build` / `make check` 内硬编码的 `GOWORK=off`
不受影响，仍按原样生效。仓库完整性：

| 文件 | 宿主 sha256 | VM 内 sha256 |
| --- | --- | --- |
| panel-web `go.mod` | `398b6efc…6ea62` | `398b6efc…6ea62` |
| panel-web `go.sum` | `70a83537…14dd` | `70a83537…14dd` |
| panel-desktop `go.mod` | `cbe7384c…bd40` | `cbe7384c…bd40` |
| panel-desktop `go.sum` | `70a83537…14dd` | `70a83537…14dd` |

## 4. 命令与结果

工作目录：VM 内 `~/kore-pl/<repo>`；环境：`GOWORK=off`、`GOFLAGS=-modfile=/tmp/<id>.mod`、Go 1.26.8。

### 4.1 kore-plugin-panel-web

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `gofmt -l .` | 0 | （无输出） |
| 2 | `go vet ./...` | 0 | （无输出） |
| 3 | `go test ./... -count=1` | 0 | `ok github.com/pengtang1024/kore-plugin-panel-web 0.039s` |
| 4 | `go test -run ZeroParam -count=1 ./...` | 0 | `ok … 0.012s`；`-v`：`=== RUN TestWriteMethodsZeroParam` / `--- PASS` |
| 5 | `make build` | 0 | `CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build … -o bin/panel-web .` |
| 6 | `make check` | 0 | `gofmt: clean` → vet → `ok … 0.040s` → `[SKIP] 无 tests/boundary：race 门禁无目标` |

### 4.2 kore-plugin-panel-desktop

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `gofmt -l .` | 0 | （无输出） |
| 2 | `go vet ./...` | 0 | （无输出） |
| 3 | `go test ./... -count=1` | 0 | `ok github.com/pengtang1024/kore-plugin-panel-desktop 0.038s` |
| 4 | `go test -run ZeroParam -count=1 ./...` | 0 | `ok … 0.010s`；`-v`：`=== RUN TestWriteMethodsZeroParam` / `--- PASS` |
| 5 | `make build` | 0 | `CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build … -o bin/panel-desktop .` |
| 6 | `make check` | 0 | `gofmt: clean` → vet → `ok … 0.032s` → `[SKIP] 无 tests/boundary：race 门禁无目标` |

### 4.3 用例覆盖面（`-v` 复核，`12-verbose-tests.log`）

- panel-web：全量 16 个顶层用例（含 `TestContractMatchesKore` 的 3 个子用例）全部 `--- PASS`，含 `TestWriteMethodsZeroParam`。
- panel-desktop：全量 19 个顶层用例全部 `--- PASS`，含 `TestWriteMethodsZeroParam`。
- 无 `--- SKIP` / `--- FAIL`。

## 5. 归因

| 现象 | 归因 | 说明 |
| --- | --- | --- |
| 6 项命令全 exit 0 | 无缺陷 | 代码 / 测试 / 构建链在 VM 内均成立 |
| `GOWORK=off` 下 pluginapi v0.6.3 解析失败 | **版本解析（环境）** | 该 module 版本在 proxy 上不存在对应 tag；不是面板仓代码问题。用仓库外 replace 到本地 `kore/pkg/pluginapi` 后全部通过 |
| `make check` 的 race 段 SKIP | 设计行为 | 两仓均无 `tests/boundary/`，Makefile 原文即 `[SKIP]`，不是失败 |
| 宿主 `kore.service` 当前 inactive / 8787 不监听 | 与本次验证无关 | 本次只创建 / 销毁独立 VM，未对宿主服务做任何操作；检查仅只读记录（`07-vm-state-cleanup.log`） |

## 6. 未验证项

1. `make dist`：需要 pnpm / Node 与联网装前端依赖，任务未要求，VM 内未装。
2. `make package`（桌面 GUI，Rust/Cargo）：任务只要求 Go 侧，VM 内未装 Rust 工具链。
3. 完整 `bash scripts/usability-check.sh`（不带 `--no-run-tests`）：脚本面向全部 29 个插件仓，VM 内只传了两个面板仓与 kore，无法完整运行。
4. Tier B（Windows / macOS preview）行为。
5. 宿主运行实例态：检查时 `kore.service` 未运行（`ActiveState=inactive`、`MainPID=0`、8787 无监听），本次未对其做任何变更，无法证明更早的状态。

## 7. VM 清理

`virsh destroy kore-ptv1` → `virsh undefine kore-ptv1 --remove-all-storage`（删除 overlay 与 seed ISO）→
`rm -rf /mnt/data/vm/kore-ptv1`；工作区 scratch（`.tmp/panel-test-vm`、`/tmp/kore-pl-snapshot.tar.gz`）已删除。
清理后 `virsh list --all` 只剩原有的 `tiny10-live` / `win11-live`（均关闭），未触碰（`07-vm-state-cleanup.log`）。

## 8. 证据索引

`evidence/ubuntu-noble/panel-test-vm/`：

- `00-vm-create.log`、`01-vm-ssh.log`、`02-vm-toolchain.log`、`03-vm-go.log`、`04-transfer.log`、`05-vm-env.log`、`06-vm-env-full.log`
- `10-panel-web-run.log`、`11-panel-desktop-run.log`、`12-verbose-tests.log`
- 逐命令原文：`panel-web-{gofmt,vet,test,zeroparam,build,check}.log`、`panel-desktop-{gofmt,vet,test,zeroparam,build,check}.log`
- `07-vm-state-cleanup.log`（VM 状态、清理、宿主只读检查）
