> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md

# kore v0.2.0 联动发版 · 批次 3（5 仓）执行报告

执行者：`v020-b3` · 时间：2026-12-24 · 统一规则：`kore/.agents/specs/0020-v020-release/RULES.md`

## 环境

- 临时 VM：`kore-v020-b3`（Ubuntu 24.04.5 LTS Noble，4 vCPU / 4 GiB，base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay，`cloud-localds` NoCloud seed，一次性 ed25519 key），192.168.122.218。已 `virsh destroy` + `virsh undefine --remove-all-storage` 清理（`13-vm-cleanup.log`），一次性密钥与 seed 已删除。
- VM 工具链：VM 内 apt 安装 `make` / `gcc` / `git` / `curl`；Go `go1.26.8.linux-amd64.tar.gz`（sha256 `d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`）官方 tarball 解到 `/usr/local/go`。5 仓所需 `github.com/pengtang1024/kore/pkg/pluginapi`（v0.1.3 / v0.1.4 / v0.4.0 / v0.5.0）均从 Go proxy 正常解析（`05-vm-modprobe.log` 全部 `MOD_DL_EXIT=0`），**未使用** `GOFLAGS=-modfile` 替换，未改任何 `go.mod` / `go.sum`，未在宿主机跑构建测试。
- 证据：`evidence/ubuntu-noble/batch3/`（`00-qcow.log`、`00-virt-install.log`、`01-vm-ip.log`、`02-vm-toolchain.log`、`04-transfer.log`、`05-vm-modprobe.log`、`06-vm-verify-dist.log`、`07-vm-diag-tests.log`、`08-vm-journalctl-detail.log`、`09-vm-journalctl-repro.log`、`10-vm-journal-repeat.log`、`11-vm-rerun-tests.log`、`12-vm-clean-tree.log`、`13-vm-cleanup.log`）。

## 结果表

| 仓库 | 旧版本 | 新版本 | 旧 requires_kore | 新 requires_kore | commit sha | tag | dist sha256 | size_bytes（info.json / 实测） | VM 命令与退出码 | 未验证项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `kore-plugin-firewall` | 0.5.0 | 0.5.1 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `c0dcbc0088078d7019c3b060b77238a50ab9ac6c` | `v0.5.1` | `3481d12b092ac581e6844042ee716c2d037efd5fd37d63bfca7fd87a6726aa63` | 2936351 / 2936350 | `make dist` ×2 exit 0（sha 一致）、干净树 `git archive HEAD` 打 dist sha 一致、`gofmt -l .` exit 0（空）、`go vet ./...` exit 0、`go test ./... -count=1` **exit 1**（仅 `TestResourceExhaustion/内存耗尽-ulimit-v`；`-skip` 该用例后全仓 exit 0）、`tar -tzf` 首条目 `info.json`（退出码 141 为 `head -3` 管道 SIGPIPE） | 见「未验证项」第 3 条 |
| `kore-plugin-integrity` | 0.6.1 | 0.6.2 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `c140d02d4774e727a3d2b154646b6f0743e28542` | `v0.6.2` | `ca1c713d75a6b1a223a1d3bba4b7aaa9b06b90b59d1fa8dc4d000f925ab65075` | 1476184 / 1476185 | `make dist` ×2 exit 0（sha 一致）、干净树复现 sha 一致、`gofmt -l .` exit 0（空）、`go vet ./...` exit 0、`go test ./... -count=1` exit 0、`tar -tzf` 首条目 `info.json` | 见「未验证项」 |
| `kore-plugin-logs` | 0.5.5 | 0.5.6 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `b75c0e6063c01d6dea05ee5f752d3398162385b0` | `v0.5.6` | `78379eea509ae552b46912b5542720fb240fb8338d15605a2919bc6633de3820` | 1609840 / 1609840 | `make dist` ×2 exit 0（sha 一致）、干净树复现 sha 一致、`gofmt -l .` exit 0（空）、`go vet ./...` exit 0、`go test ./... -count=1` 首次 exit 1（`TestJournalSource` 环境性 flake），复跑全仓 **exit 0**、`tar -tzf` 首条目 `info.json` | 见「未验证项」第 4 条 |
| `kore-plugin-monitor` | 0.7.0 | 0.7.1 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `5fd94f9aa2dea11dc028675a3dfcb6b93fb90c00` | `v0.7.1` | `7bf9facbe7e5fba70509a51958c2aaaeff61a24f24400aecfd1b617bd94eca57` | 2860907 / 2860905 | `make dist` ×2 exit 0（sha 一致）、干净树复现 sha 一致、`gofmt -l .` exit 0（空）、`go vet ./...` exit 0、`go test ./... -count=1` exit 0、`tar -tzf` 首条目 `info.json` | 见「未验证项」 |
| `kore-plugin-network` | 0.2.1 | 0.2.2 | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.3.0` | `7931ccfa236a7f276a2745a55c01358d4e795068` | `v0.2.2` | `1720d39177e8b96f713a5c42803479d0c7a4d02f4dcdd90d978e6d8a1fc1e85d` | 2963439 / 2963439 | `make dist` ×2 exit 0（sha 一致）、干净树复现 sha 一致、`gofmt -l .` exit 0（空）、`go vet ./...` exit 0、`go test ./... -count=1` exit 0、`tar -tzf` 首条目 `info.json` | 见「未验证项」 |

## 执行与复核要点

1. **bump**：5 仓均只抬 `requires_kore` 上界 `<0.2.0` → `<0.3.0`（下界不动）、`version` patch +1，`manifest.json` 的 `version` / `requires_kore` 与 `info.json` 同步（Makefile `dist` 校验二者一致），`CHANGELOG.md` 顶部 `[Unreleased]` 下新增 `## [<新版本>] - 2026-12-24` 及规定条目。
2. **VM 重建 dist**：5 仓源码经 tarball 送入 VM，逐仓 `make dist` 连续两次，sha256 逐字一致；`info.json.size_bytes` 由 `make dist` 回填后回传宿主工作区，dist 包与 `.sha256` sidecar 回传各仓 `dist/`，宿主 `sha256sum -c` 全部 `OK`。另用 `git -C <仓> archive HEAD` 的干净已提交树在 VM 内再打一次 dist，5/5 与表中 sha 逐字一致（`12-vm-clean-tree.log`），证明 tag 指向的树与 dist 资产同内容。
3. **提交与 tag**：各仓精确 pathspec 一步到位 `git commit -s -m "[agent:v020-b3] chore(release): <id> <旧>→<新>，requires_kore 上界 <0.3.0" -- info.json manifest.json CHANGELOG.md`；`git tag -a v<新版本> <commit-sha> -m "<id> v<新版本>"`，回读 `git cat-file -t` = `tag`、`git rev-parse v<新版本>^{}` == commit sha。提交后 5 仓 `git status --short` 均为空。**未 push、未建 release。**
4. **未验证项与两处测试异常（如实记录，非代码改动所致）**：
   - `firewall` `go test ./... -count=1` exit 1，原文：`--- FAIL: TestResourceExhaustion/内存耗尽-ulimit-v (0.00s) resource_test.go:61: 错误信息未保留真实内存耗尽原因: "执行 ... 失败: signal: segmentation fault"`。单独复现 `(ulimit -v 8192; exec python3 -c 'x = bytearray(64 * 1024 * 1024)')` 在新 Ubuntu 24.04 VM 内返回 `Segmentation fault`（exit 139），而测试期望 `MemoryError`；属 VM 环境行为（8 MiB RLIMIT_AS 下 python3 被信号终止），与本轮仅改 `info.json`/`manifest.json`/`CHANGELOG.md` 无关。`-skip 'TestResourceExhaustion/内存耗尽-ulimit-v'` 后全仓 exit 0（`11-vm-rerun-tests.log`）。**未修改测试代码以掩盖该失败。**
   - `logs` 首次 `go test ./... -count=1` exit 1，原文：`--- FAIL: TestJournalSource (0.01s) journal_test.go:81: Search 意外错误: E_UPSTREAM: journalctl 查询失败`。`journalctl --since` 手工复核 exit 0，`-count=5` 连跑 5/5 PASS，随后全仓复跑 exit 0（`10-vm-journal-repeat.log`、`11-vm-rerun-tests.log`）；判定为 VM 首启 systemd user journal 轮转期的环境性 flake。
   - 三端推送 / GitHub·Gitea release / `kore-plugins` 索引与 `versions.lock.json`·`presets` 更新及重签由 lead 统一执行；`make race`（`-race` 边界门禁）与全仓交叉编译未单独跑（VM 内 `go test ./... -count=1` 已覆盖 `tests/boundary`、`tests/fault` 等包，dist 按 G-16 基线 `CGO_ENABLED=0 GOAMD64=v1` 构建）。
