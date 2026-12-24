> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md

# 0020 · v0.2.0 联动发版 · 批次 4（5 仓）

> 执行者: `v020-b4` · 日期: 2026-12-24 · 写域: `kore-plugin-panel-desktop` / `kore-plugin-panel-web` / `kore-plugin-process` / `kore-plugin-redis` / `kore-plugin-runtime-node` + 本报告与证据目录
> 证据目录: [`evidence/ubuntu-noble/batch4/`](evidence/ubuntu-noble/batch4/)（VM 创建、工具链、源码传入、两次 `make dist` 与门禁、面板复跑、VM 清理日志）

## 0. 结论

**5/5 仓完成**：`requires_kore` 上界 `<0.2.0` → `<0.3.0`（下界不动）、version patch +1、`manifest.json` / `CHANGELOG.md` 同步、临时 VM `kore-v020-b4` 内 `make dist` 连续两次 sha256 完全一致、首条目均为 `info.json`、`gofmt` / `go vet` / `go test` 全绿；本地精确 pathspec commit + annotated tag（显式钉 commit sha），**未 push、未建 release**。VM 用后已 `destroy` + `undefine --remove-all-storage`，覆盖盘与临时 seed/key/脚本已删除。

VM 环境：Ubuntu 24.04.5 LTS（Noble，kernel `6.8.0-147-generic`）、4 vCPU / 4 GiB、QEMU TCG（宿主无 `/dev/kvm`）、`192.168.122.139`；工具链 Go `go1.26.8`、Node `v24.21.0`、pnpm `12.26.0`、GNU Make `4.3`、gcc `13.3.0`、git、python3。base `/mnt/data/vm/kore-evidence/noble.img` 作只读 backing。`pkg/pluginapi`（v0.6.3 / v0.1.3）默认 GOPROXY 解析成功，未使用 `-modfile` 替换，仓库 `go.mod` / `go.sum` 零改动。

## 1. 逐仓结果表

| 仓库 | 旧版本 | 新版本 | 旧 requires_kore | 新 requires_kore | commit sha | tag | dist sha256 | size_bytes（info.json / 实测包体） | VM 命令与退出码 | 未验证项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| kore-plugin-panel-desktop | 0.1.0 | 0.1.1 | `>=0.1.20 <0.2.0` | `>=0.1.20 <0.3.0` | `ad9977ca3b0997bcc5c33d53a87d194f1f15ab71` | `v0.1.1` | `ad9e06171d83c39d908d120811ddcec2e2f8e6b28db85e29ead135b2007fde67` | `1483215` / `1483213` | `make dist`×2 exit 0/0、sha 一致、`tar -tzf` 首条目 `info.json`；`gofmt -l .` 空、`go vet ./...` 0、`go test ./... -count=1` 0 | GUI 安装包（`make package`/`deb`/`appimage`）未构建（本批只做 Go 插件包）；远端 push/release/索引 |
| kore-plugin-panel-web | 0.1.0 | 0.1.1 | `>=0.1.20 <0.2.0` | `>=0.1.20 <0.3.0` | `c26827204dabbae35eaf145775a3b49e4f76766c` | `v0.1.1` | `c9f7ee7f938f1a3a78eab876cbfcd9a4d20bc26cc00dc8271d01f2755697c220` | `2210879` / `2210878` | `make dist`（含 `web-build`：`pnpm install --frozen-lockfile` + `pnpm run build`）×2 exit 0/0、sha 一致、首条目 `info.json`；`gofmt` 空、`go vet` 0、`go test` 0 | 远端 push/release/索引 |
| kore-plugin-process | 0.3.1 | 0.3.2 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `1ce7c995427fef3a85a8e6ee8003c9eb25efa44e` | `v0.3.2` | `4f72fd2d4c62b72e3e44074f68abaf13412b4a2f0a2e36927925972b9d0ad3cc` | `1468451` / `1468452` | `make dist`×2 exit 0/0、sha 一致、首条目 `info.json`；`gofmt` 空、`go vet` 0、`go test` 0 | 远端 push/release/索引 |
| kore-plugin-redis | 0.8.0 | 0.8.1 | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.3.0` | `00e11f300ef7f69b7dd2ab048050fbd9e22d7a02` | `v0.8.1` | `9dbb797b59670c241df4b52ff6627bcd01d9cf0a469d4f160d73a33700ee560d` | `2957331` / `2957331` | `make dist`×2 exit 0/0、sha 一致、首条目 `info.json`；`gofmt` 空、`go vet` 0、`go test` 0 | 远端 push/release/索引 |
| kore-plugin-runtime-node | 0.4.2 | 0.4.3 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `5e281e670aadee634b572ce6b30e8e9bc3c96736` | `v0.4.3` | `ef0f69cbe83d1c4ae91d5f9b9e6951de8af23992a2d1aac76d7368733778ce04` | `1574101` / `1574101` | `make dist`×2 exit 0/0、sha 一致、首条目 `info.json`；`gofmt` 空、`go vet` 0、`go test` 0 | 远端 push/release/索引 |

> `size_bytes` 两套口径按 RELEASE.md §1.3：`info.json` 为 `make dist` 回填的自指估算值，`实测包体` 为 `stat -c%s dist/<id>-<ver>.tar.gz`（权威值），偏差均 ≤2 字节。

## 2. 过程与偏差留痕

1. **面板仓单元测试断言同步**：首轮 VM 内 `go test ./...` 在 `kore-plugin-panel-desktop/info_test.go:81` 与 `kore-plugin-panel-web/info_test.go:69` 报 `--- FAIL: TestInfoJSONShape`（硬编码断言 `requires_kore == ">=0.1.20 <0.2.0"`，实际 `">=0.1.20 <0.3.0"`）。已把两处期望值同步到 `<0.3.0`，并在对应仓的精确 pathspec commit 中包含 `info_test.go`（仍只含本仓文件）。复跑 `go test ./... -count=1` exit 0；两仓 `make dist` 两次 sha256 与修前完全一致，说明测试文件改动不影响产物。
2. **VM apt HTTP 源限速**：初始 HTTP `archive.ubuntu.com` 下载 gcc 长时间停滞，改用 HTTPS 源后 `apt-get install -y make gcc` exit 0（`GNU Make 4.3`、`gcc 13.3.0`）；Node 24 官方 tarball + `npm install -g pnpm@12.26.0` exit 0；Go 1.26.8 从宿主 `/usr/lib/go-1.26` 拷入 VM（未在宿主机跑构建/测试）。
3. **提交与 tag 核对**：5 仓均用 `git commit -s -m "[agent:v020-b4] chore(release): <id> <旧>→<新>，requires_kore 上界 <0.3.0" -- <精确路径>` 一步到位（无 `git add .` / amend / reset），提交后 `git status --short` 全空；`git cat-file -t v<新版本>` 均为 `tag`，`git rev-parse v<新版本>^{}` 与上述 commit sha 逐字一致；未执行任何 `git push`。
4. **宿主运行态未触碰**：`.kore-local*`、8787 主实例、`data/`、`config/`、`bin/kored`、其它插件仓与索引仓均未修改。

## 3. 未验证项（由 lead 统一处理）

- 各仓 `git archive HEAD` 干净树复现 dist（RELEASE.md §2.3 第 3 步；本批按 RULES.md 做同树 `make dist` 两次核对）。
- `make version-check` 全仓/union 结果、三端 tag push、GitHub/Gitea release、`kore-plugins` 索引与 `market/plugins.js` 同步。
