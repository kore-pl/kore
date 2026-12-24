> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md

# kore v0.2.0 联动发版 · 批次 2（5 仓）执行报告

执行者：`v020-b2` · 时间：2026-12-24 · 统一规则：`kore/.agents/specs/0020-v020-release/RULES.md`

## 环境

- 临时 VM：`kore-v020-b2`（Ubuntu 24.04.5 LTS Noble，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay，`cloud-localds` NoCloud seed，一次性 ed25519 key），192.168.122.132。
- VM 工具链：`make` / `gcc` 由 VM 内 apt 安装；Go `go1.26.8.linux-amd64.tar.gz`（sha256 `d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`）官方 tarball 解到 `/usr/local/go`；`GOPROXY=https://goproxy.cn,direct`，`github.com/pengtang1024/kore/pkg/pluginapi` `v0.1.3` 与 `v0.6.1` 均从 proxy 正常解析（未使用 `GOFLAGS=-modfile` 替换，未改任何 `go.mod` / `go.sum`）。
- 证据：`evidence/ubuntu-noble/batch2/`（`vm-user-data.yaml`、`vm-provision.log`、`vm-install-go.log`、`vm-run.sh`、`vm-run.log`、`vm-cleanup.log`）；VM 已 `virsh destroy` + `virsh undefine --remove-all-storage` 清理。

## 结果表

| 仓库 | 旧版本 | 新版本 | 旧 requires_kore | 新 requires_kore | commit sha | tag | dist sha256 | size_bytes（info.json / 实测） | VM 命令与退出码 | 未验证项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `kore-plugin-db-postgres` | 0.11.0 | 0.11.1 | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.3.0` | `b6cf5b83bbd37bca5dfde063abd6ac1789401e04` | `v0.11.1` | `c7d9ef9c54a5e928728fa9b6a12a308e60658695daf1d26f053f2c1f982ade1a` | 3060824 / 3060823 | `make dist` ×2 exit 0（sha 一致）、`gofmt -l .` exit 0（空）、`go vet ./...` exit 0、`go test ./... -count=1` exit 0、`tar -tzf` 首条目 `info.json` | 见「未验证项」 |
| `kore-plugin-discover` | 0.3.2 | 0.3.3 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `c9870a4993da91d3ca9d621ddcbd0d806b72e74c` | `v0.3.3` | `2f3529b350f300214aa60f171f9de0f26a8f72d725b26f87dfc50ac6aebba629` | 1533973 / 1533973 | 同上（全部 exit 0，sha 一致，`tar -tzf` 首条目 `info.json`） | 见「未验证项」 |
| `kore-plugin-dns` | 0.6.1 | 0.6.2 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `68dc06be589abd0f599c1183ec58f0933cd48046` | `v0.6.2` | `a5cb2e10fbfce75a6e97750928da2fc92700c6b9a3b13e514af7c1ad31db3fbc` | 3028629 / 3028628 | 同上（全部 exit 0，sha 一致，`tar -tzf` 首条目 `info.json`） | 见「未验证项」 |
| `kore-plugin-echo` | 0.1.7 | 0.1.8 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `31a03398a7ae0a20c62cb5cecd02476e53782475` | `v0.1.8` | `d7b7ffe774f3be662c750227f98b579a398ab2293173527e4d83ea2128e64e81` | 1354562 / 1354563 | 同上（全部 exit 0，sha 一致，`tar -tzf` 首条目 `info.json`） | 见「未验证项」 |
| `kore-plugin-file` | 0.3.7 | 0.3.8 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `48bcef6c1424cd651e172c27c06ed203e26044a1` | `v0.3.8` | `dbcd2a2c678e6bb6fb0f976b0fb4e729cd86c59dabaad136ac9008833d09d297` | 1698219 / 1698221 | 同上（全部 exit 0，sha 一致，`tar -tzf` 首条目 `info.json`） | 见「未验证项」 |

## 执行与复核要点

1. **bump**：5 仓均只抬 `requires_kore` 上界 `<0.2.0` → `<0.3.0`（下界不动）、`version` patch +1，`manifest.json` 的 `version` / `requires_kore` 与 `info.json` 同步（Makefile `dist` 校验二者一致），`CHANGELOG.md` 顶部 `[Unreleased]` 下新增 `## [<新版本>] - 2026-12-24` 及规定条目。
2. **VM 重建 dist**：5 仓源码经 tarball 送入 VM，逐仓 `make dist` 连续两次，sha256 逐字一致；`info.json.size_bytes` 由 `make dist` 回填后回传宿主工作区，dist 包与 `.sha256` sidecar 回传各仓 `dist/`，宿主 `sha256sum -c` 全部 `OK`。未改任何 `go.mod` / `go.sum`，未在宿主跑构建与测试。
3. **提交与 tag**：各仓精确 pathspec 一步到位 `git commit -s -m "[agent:v020-b2] chore(release): <id> <旧>→<新>，requires_kore 上界 <0.3.0" -- info.json manifest.json CHANGELOG.md`；`git tag -a v<新版本> <commit-sha> -m "<id> v<新版本>"`，回读 `git cat-file -t` = `tag`、`git rev-parse v<新版本>^{}` == commit sha。提交后 5 仓 `git status --short` 均为空。**未 push、未建 release。**
4. **未验证项**：三端推送 / GitHub·Gitea release / `kore-plugins` 索引与 `versions.lock.json`·`presets` 更新及重签由 lead 统一执行；`make race`（`-race` 边界门禁）与全仓交叉编译未单独跑（VM 内 `go test ./... -count=1` 已覆盖 `tests/boundary`、`tests/fault` 等包，dist 按 G-16 基线 `CGO_ENABLED=0 GOAMD64=v1` 构建）。
