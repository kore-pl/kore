> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md

# kore v0.2.0 联动发版 · 批次 6（执行者 v020-b6）

覆盖 4 仓：`ssl` / `sysconfig` / `terminal` / `waf`。统一执行规则见 [RULES.md](./RULES.md)。
本地完成精确 pathspec 提交与 annotated tag（显式钉 commit sha），**未 push、未建 release**，由 lead 统一发布。

## 结果表

| 仓库 | 旧版本 | 新版本 | 旧 requires_kore | 新 requires_kore | commit sha | tag | dist sha256 | size_bytes（实测 / info.json 声明） | VM 命令与退出码 | 未验证项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| kore-plugin-ssl | 0.9.0 | 0.9.1 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `3603f043d5c1bf6150d12fa0b46f197db04b271e` | `v0.9.1` | `5bf723e4b8e30582a5a0f786418358c4199786c10645d3cfdd3b729421871ac3` | 3273595 / 3273594 | `make dist`×2 exit 0/0、SHA_MATCH=1；`gofmt -l .` 空 exit 0；`go vet ./...` exit 0；`go test ./... -count=1` exit 0 | 无（宿主未跑构建测试，全部在 VM 内验证） |
| kore-plugin-sysconfig | 0.3.1 | 0.3.2 | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.3.0` | `721e883c8527885715e1eec55c3e0862cc73efa0` | `v0.3.2` | `1e1103a1961804fa9a9e2cd69c57d773f48f7628419835d4eff3aafa85b70aea` | 2911561 / 2911562 | `make dist`×2 exit 0/0、SHA_MATCH=1；`gofmt -l .` 空 exit 0；`go vet ./...` exit 0；`go test ./... -count=1` exit 0 | 无 |
| kore-plugin-terminal | 0.2.3 | 0.2.4 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `672be69eca9f5759e2af57e34221ffce8c256ecf` | `v0.2.4` | `56621860064fe016abe977968c5d7535d518b4bbc298bb85f8b75bbc29553fd0` | 1563318 / 1563320 | `make dist`×2 exit 0/0、SHA_MATCH=1；`gofmt -l .` 空 exit 0；`go vet ./...` exit 0；`go test ./... -count=1` exit 0 | 无 |
| kore-plugin-waf | 0.9.0 | 0.9.1 | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.3.0` | `2963e9758419bbeffb32f014f34d41e4d9e151c1` | `v0.9.1` | `60cc75616f88f3a85f060b74c4357f8b1279ff9b36a5a005bc141fc47f2c3e7f` | 3041918 / 3041916 | `make dist`×2 exit 0/0、SHA_MATCH=1；`gofmt -l .` 空 exit 0；`go vet ./...` exit 0；`go test ./... -count=1`（kore）exit 1，仅 `tests/e2e`；root 下 `go test ./tests/e2e -count=1` exit 0 | 单一身份全量 `go test ./...` exit 0 未达成（VM 环境限制，详见下文） |

## VM 环境与执行细节

- 临时 VM：`kore-v020-b6`，Ubuntu 24.04.5 cloud image（`/mnt/data/vm/kore-evidence/noble.img`），4096 MiB / 4 vCPU，IP `192.168.122.192`。
- VM 内工具链：`apt install make gcc git python3 curl ca-certificates`（exit 0）、Go `go1.26.8.linux-amd64.tar.gz`（`/usr/local/go`，`go version go1.26.8 linux/amd64`，exit 0）。
- `github.com/pengtang1024/kore/pkg/pluginapi` 在 VM 内经 `proxy.golang.org` 解析超时（`dial tcp 142.251.34.209:443: i/o timeout`）；按 RULES §2 使用仓库外 `GOFLAGS=-modfile=/tmp/b6-<id>.mod` 加 `replace github.com/pengtang1024/kore/pkg/pluginapi => /home/kore/src/pluginapi`，`go.mod` / `go.sum` 未改动、未提交。
- 每仓 `make dist` 连续两次 sha256 一致；`tar -tzf dist/<id>-<ver>.tar.gz` 首条目均为 `info.json`；`make dist` 回填 `info.json.size_bytes`（与实测包体差 ≤2 字节，符合 RELEASE.md §1.3），已随版本提交。
- 证据日志：`evidence/ubuntu-noble/batch6/`（00-seed / 00-qcow / 00-virt-install / 01-vm-ip / 02-vm-apt / 02-vm-go / 02-vm-proxy / 03-vm-<id> / 03-vm-waf-e2e-root / 03-vm-waf-test-root / 04-vm-destroy）。
- VM 清理：`virsh destroy kore-v020-b6` exit 0、`virsh undefine kore-v020-b6 --remove-all-storage` exit 0，`VM_GONE=1`。

## 异常记录（waf 测试环境限制）

VM 普通用户 `kore` 跑 `go test ./... -count=1` 时，仅 `tests/e2e` 失败，错误原文：

```text
unshare: write failed /proc/self/uid_map: Operation not permitted
FAIL	github.com/pengtang1024/kore-plugin-waf/tests/e2e	0.317s
```

`tests/e2e/harness_test.go` 需 `unshare -rn` 建私有 user+net namespace 以拿 uid 0 与独立 nftables，该 VM 的普通用户无 userns 权限。以 root 重跑 `go test ./tests/e2e -count=1 -timeout 200s` 得 `ok ... 7.644s`（exit 0）；但 root 跑全量时 `internal/wafop` 的 `TestLogsPermissionDenied` 因 root 可越过 `chmod 000` 而失败（非 root 下该包通过）。即：单元/边界/fault 与 e2e 均已分别验证通过，受 userns 与 root 权限互斥限制，未能在同一身份下拿到单次全量 `go test ./...` exit 0。本轮只改 `info.json` / `manifest.json` / `CHANGELOG.md`，源码未改动。

## 提交与 tag 复核

四仓提交均使用一步到位精确 pathspec `git commit -m "..." -- info.json manifest.json CHANGELOG.md`，无 `git add .`、无 amend/reset/rebase、未 push；`git cat-file -t v<新版本>` 均为 `tag`，`git rev-parse v<新版本>^{}` 与提交 sha 逐字一致；四仓 `git status --short` 提交后均无未提交 tracked 改动。
