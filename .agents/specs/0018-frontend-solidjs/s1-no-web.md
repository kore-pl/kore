> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S1 / ADR-0078 T2 · 结论以正文为准
> 归属: s1-no-web（implementer）· 日期: 2026-12-23 · gate: G-01 / G-06 / G-07 / G-16 / G-29 · 结论: PASS（VM 内四项门禁全绿）

# 0018 · S1 第一小步：`kored serve --no-web`

> 写域：`cmd/kored/**`、`internal/core/httpapi/**`、`docs/CORE.md`、`docs/FRONTEND.md`、测试文件与本报告。未改 `web/**`、Makefile、scripts、ADR、LOG、BOARD、CHANGELOG。
> 纪律：未 commit / push；未碰共享工作区的主实例运行态（`.kore-local*`、8787、宿主 `bin/kored` 均未触碰）；未装宿主包；全部构建与测试在临时 Ubuntu 24.04 VM 内完成。

## 0. 结论先行

**PASS。** `serve --no-web` 已落地：只跳过 `GET /{$}` 与 `GET /assets/` 两条静态路由，`/-/healthz`、全部 `/api/v1/*`、UDS 通道与 CLI 不受影响；embed 资源不删，二进制仍是单文件。

VM 内实测（`kore-s1nw`，Ubuntu 24.04）：

| 门禁 | 命令 | 退出码 |
| --- | --- | --- |
| 格式 | `gofmt -l <6 个目标文件>`（无输出） | 0 |
| 静态检查 | `go vet ./...` | 0 |
| 单测 | `go test ./internal/core/httpapi/ ./cmd/kored/ -count=1` | 0 |
| 构建 | `make build` | 0 |
| 端到端 | 两个隔离实例 curl 对照（下表） | 全部符合预期 |

隔离实例对照（独立 `--config`，state/run/log 落 `/tmp`，端口 18891/18892）：

| 请求 | 默认实例 | `--no-web` 实例 |
| --- | --- | --- |
| `GET /` | **200**（返回 index.html） | **404** `E_NOTFOUND` |
| `GET /assets/index.js` | **200** | **404** `E_NOTFOUND` |
| `GET /-/healthz` | 200 | **200** |
| `GET /api/v1/system/info`（未登录） | 401 | **401** |
| `GET /-/healthz` over UDS | — | **200** |

## 1. 改动文件

| 文件 | 改动 |
| --- | --- |
| `cmd/kored/flags.go` | `serveOptions` 增 `noWeb bool`；`parseServeFlags` 新增布尔 flag `--no-web`（默认 false）；usage 补一行说明 |
| `cmd/kored/serve.go` | `startHTTP(...)` 传入 `opts.noWeb` |
| `cmd/kored/serve_boot.go` | `startHTTP` 增 `noWeb bool` 参数，装配 `httpapi.Options.NoWeb` |
| `internal/core/httpapi/server.go` | `Options` 增 `NoWeb bool`；`New()` 仅在 `!opts.NoWeb` 时调用 `staticRoutes()`。`staticRoutes` / `handleIndex` / `handleAsset` / embed 本身未删 |
| `cmd/kored/flags_test.go`（新增） | 表驱动：默认 false、`--no-web` true；另守住 `--config` / `--state-dir` 既有语义 |
| `internal/core/httpapi/server_noweb_test.go`（新增） | 表驱动（httptest）：默认 `/` 200、`/assets/index.js` 200；NoWeb 时二者 404 `E_NOTFOUND`、`/-/healthz` 200、未登录 `/api/v1/system/info` 401 |
| `docs/CORE.md` | §2.9 static 增「可关闭」段；§10 CLI 入口补 `serve` 三个参数 |
| `docs/FRONTEND.md` | §9 静态路由段增「可关闭（`serve --no-web`）」 |
| `AGENTS.md` | **未改**：命令速查无需新增条目（flag 属 `serve` 细节，已在 CORE §10） |

`web/embed.go` 未改：`//go:embed all:dist` 与二进制单文件形态保持不变。

## 2. flag 行为

- **作用域**：`kored serve --no-web`。`--no-web` 是 serve 子命令的 flag，不是全局 flag（无子命令时 `kored` 等价 `kored serve` 只在**零参数**时成立，`kored --no-web` 不是有效写法）。
- **默认 false**：行为与改动前逐字节一致。
- **true 时**：
  - `New()` 不注册 `GET /{$}` 与 `GET /assets/`（Go 1.22 尾斜杠子树模式）；
  - `GET /`、`GET /assets/x.js` 由 `routes()` 既有的 `"/"` 兜底返回 **404 `E_NOTFOUND`**（`{"code":"E_NOTFOUND","message":"路由不存在","detail":""}`），**未新增错误码**；
  - `GET /-/healthz` 200；全部 `/api/v1/*` 路由与鉴权不变（未登录仍 401）；
  - UDS 通道（主 socket 与 root-action 通道）照常；
  - `web.Dist` 仍被 embed 进二进制，只是不暴露 HTTP 路由。
- **不做什么**：不删 embed 资源、不改 `isPublicPath` 白名单、不影响 CLI 子命令与 `kored install/audit/...`。

## 3. 测试

新增用例在 VM 内显式 `-run` 复跑，全部 PASS：

```text
=== RUN   TestStaticRoutesWebToggle
=== RUN   TestStaticRoutesWebToggle/默认托管根壳
=== RUN   TestStaticRoutesWebToggle/默认托管资源
=== RUN   TestStaticRoutesWebToggle/no-web_不托管根壳
=== RUN   TestStaticRoutesWebToggle/no-web_不托管资源
=== RUN   TestStaticRoutesWebToggle/no-web_健康检查照常
=== RUN   TestStaticRoutesWebToggle/no-web_API_照常鉴权
--- PASS: TestStaticRoutesWebToggle (0.48s)
HTTPAPI_RUN_EXIT=0
=== RUN   TestParseServeFlagsNoWeb
=== RUN   TestParseServeFlagsNoWeb/默认托管主壳
=== RUN   TestParseServeFlagsNoWeb/显式_--no-web
--- PASS: TestParseServeFlagsNoWeb (0.01s)
=== RUN   TestParseServeFlagsExisting
--- PASS: TestParseServeFlagsExisting (0.00s)
KORED_RUN_EXIT=0
```

测试用带真实 `auth.Manager` 的 Server（不是无鉴权骨架），因此 `401` 是鉴权链的真实结果，而不是"路由不存在"。

## 4. VM 证据

| 项 | 值 |
| --- | --- |
| VM | `kore-s1nw`，Ubuntu 24.04（Noble），kernel `6.8.0-147-generic`，16 vCPU / 8 GiB，磁盘 qcow2 覆盖层扩至 16 GiB |
| 基础镜像 | `/mnt/data/vm/kore-evidence/noble.img`（只读 backing file，未改） |
| 加速 | **TCG**（`-accel tcg,thread=multi`）：本 subagent 沙箱内没有 `/dev/kvm`，无法用 KVM；仍是真 VM，不是宿主上跑 |
| 工具链 | Go `go1.26.8 linux/amd64`、Node `v24.21.0`、pnpm `12.30.1`、gcc `13.3.0`、GNU Make `4.3` |
| 快照 | `git archive HEAD` + 本任务 8 个改动文件；排除 `.git`、`web/node_modules`、`web/dist`、`.verify-gocache*`、`.tmp*`、`data`、`bin`。VM 内重新 `pnpm install` + Vite 构建 `web/dist`，未用宿主产物 |
| 快照包 | `src.tar.gz` 224,337,359 字节，sha256 `682a349a922ee43db3d6db4f476411a01bbc5e3479a9446a5f388b5fc28b7295` |

门禁原始输出与退出码：[gates.log](./evidence/ubuntu-noble/gates.log)（`: go version` / `gofmt` / `go vet` / `go test` / `make build` / `-run` 明细）。
两个隔离实例的 curl 原始输出：[no-web-e2e.log](./evidence/ubuntu-noble/no-web-e2e.log)。

关键片段：

```text
=== go vet ./...
VET_EXIT=0
=== go test ./internal/core/httpapi/ ./cmd/kored/ -count=1
ok  github.com/pengtang1024/kore/internal/core/httpapi 88.892s
ok  github.com/pengtang1024/kore/cmd/kored              126.399s
TEST_EXIT=0
=== make build
[OK] 构建完成: ./bin/kored
BUILD_EXIT=0
-rwxrwxr-x 1 kore kore 13770914 Dec 23 03:36 bin/kored
kored 0.1.20
协议 kore.plugin.v1
```

```text
UP_DEFAULT=0 UP_NOWEB=0
DEFAULT / => 200
DEFAULT /assets/index.js => 200
NOWEB / => 404
NOWEB /assets/index.js => 404
NOWEB /-/healthz => 200
NOWEB /api/v1/system/info => 401
NOWEB / body => {"code":"E_NOTFOUND","message":"路由不存在","detail":""}
NOWEB /assets/index.js body => {"code":"E_NOTFOUND","message":"路由不存在","detail":""}
NOWEB UDS healthz => 200
```

VM 用后已关机并删除磁盘覆盖层与临时目录。

## 5. 未验证项与限制

1. **`make docs-check` 未全绿（exit 2）**：VM 内跑出 26 条相对链接断链，均为快照里缺失的既有未跟踪/兄弟仓文件（如 `.agents/verify/*.md`、`docs/prototypes/`、`docs/DECISIONS/0079-*.md`），与本次改动无关；本次新增的文档段落没有新增链接。另 `docs/FRONTEND.md` 现在 404 行（上限 400，改动前已是 403 行，属既有越界 WARN 面）。
2. **未跑 `make check` 全量 21 段**：任务卡只要求上述四项门禁；全量含 race / 交叉编译 / 插件仓检查，需要更完整的兄弟仓与更长时间。
3. **未覆盖的通道面**：UDS 只验证了 `/-/healthz`；未在 `--no-web` 实例上做登录、invoke 或 root-action 通道的真实调用（API 面仅验证未登录 401）。
4. **无 KVM**：TCG 仿真下计时（如 vet 约 74s）不能当作宿主机性能基线；功能结论不受影响。
5. **未提交**：按纪律保留为工作区改动，由 lead 决定检查点提交。
