> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S2（Go 侧骨架）· 结论以正文为准
> 归属: s2-panel-web（implementer）· 日期: 2026-12-23 · gate: G-07 / G-12 / G-14 / G-16 / G-17 / G-20 / G-24 / G-26 / G-29 · 结论: PASS（VM 内 gofmt / vet / test / build / dist 全绿）

# 0018 · S2：`kore-plugin-panel-web` 新仓与 L3 插件 Go 侧骨架

> 写域：新仓 `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-panel-web/**` 全部；`kore` 内只写本报告。
> 纪律：新仓只做一次本地初始 commit，**未推远端、未建 tag**；未改 `kore` 其它文件；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包；全部构建与测试在临时 Ubuntu 24.04 VM `kore-s2pw` 内完成，用后已关机并删除覆盖盘 / seed / 临时 key。

## 0. 结论先行

**PASS。** 新建 `kore-plugin-panel-web` 仓库并实现 L3 协议插件的 Go 侧骨架：`kore.plugin.v1` 会话（hello 握手 → 帧循环 → 方法分发），方法面为 `panel-web.manifest` / `.tokens` / `.messages` / `.config.get` / `.config.set` / `.health`；`info.json` / `manifest.json` / `Makefile` / 九件套与 CI 齐备；`panel.ui.v1` 契约按版本 vendor 并 `go:embed`，`manifest` / `health` 返回契约原始字节的 sha256。

VM 内门禁（`kore-s2pw`，Ubuntu 24.04.5 LTS，Go 1.26.8，QEMU TCG）：

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 格式 | `gofmt -l .` | 0 | `[]`（无输出） |
| 静态检查 | `go vet ./...` | 0 | 无告警 |
| 单测 | `go test ./... -count=1` | 0 | `ok github.com/pengtang1024/kore-plugin-panel-web 0.296s` |
| 构建 | `make build` | 0 | `bin/panel-web` 3,580,066 字节 |
| 打包 | `make dist`（连跑两次） | 0 / 0 | 两次 sha256 相同 `e9d42df654efaa4337aed15a004b7c8082d8e6d1f837847d2d3ea3d1017d4f4a` |
| 聚合门禁 | `make check` | 0 | gofmt clean → vet → test → race（无 `tests/boundary` 时 SKIP） |

dist 包首条目为 `info.json`，随后 `manifest.json` / `bin/panel-web` / `web/` / `SHA256SUMS`；包内 `size_bytes=1449413`，实际包体 1,449,414 字节（偏差 1，符合 ≤2 的收敛口径）。

## 1. 仓库文件清单

新仓 `kore-plugin-panel-web/`（`git init -b main`，一次初始 commit）：

| 文件 | 作用 |
| --- | --- |
| `main.go` / `run.go` | 进程入口：建连 `KORE_PLUGIN_SOCK` → 握手 → 会话循环；退出码 0 优雅 / 1 失败 |
| `config.go` | 运行期配置：协议环境变量 + 内嵌 `manifest.json`（不读配置文件） |
| `handshake.go` | `kore.hello` 三步握手（发请求 → 读响应 → 校验 ok/id/协议主版本） |
| `serve.go` | 帧循环：`ping→pong`、`request→response`、shutdown 退出；方法级 panic 隔离为 `E_INTERNAL` |
| `methods.go` | 方法表（唯一清单）、分发、`kore.ping` / `kore.reload` / `kore.shutdown`、参数解码与错误体 |
| `panel.go` | 六个业务方法的实现与面板偏好（配置）读写 |
| `contract.go` | `go:embed` 契约 + 显式模型 + 契约校验 + sha256 |
| `logger.go` | stderr 结构化日志（stdout 留给协议帧） |
| `main_test.go` / `panel_test.go` / `contract_test.go` / `info_test.go` | 协议循环、方法面、契约一致性、`info.json` 自检 |
| `info.json` / `manifest.json` | 安装期声明 / 握手内嵌清单（版本同步） |
| `Makefile` | `build` / `dist` / `check` / `race` / `clean` |
| `go.mod` / `go.sum` | module `github.com/pengtang1024/kore-plugin-panel-web`，只依赖 `kore/pkg/pluginapi v0.6.3` |
| `go.work`（不提交） | 开发期指向 `../kore/pkg/pluginapi` |
| `contract/panel-ui/v1/{ia.json,tokens.json,messages/zh-CN.json}` | kore 契约的按版本 vendor 副本（只读） |
| `web/{index.html,index.js,index.css}` | 面板入口资产（当前为占位页，见 §6） |
| `LICENSE` | MIT，与 `kore/LICENSE` 逐字相同 |
| `README.md` / `CONTRIBUTING.md` / `CODE_OF_CONDUCT.md` / `SECURITY.md` / `CHANGELOG.md` / `AGENTS.md` | 开源资产（文档部分由 `kore/scripts/plugin-templates/plugin-repo` 渲染） |
| `.github/workflows/ci.yml` | GitHub CI：**只** `workflow_dispatch` |
| `.gitea/workflows/ci.yml` | Gitea CI：`push tags: ["v*"]` + `workflow_dispatch` |
| `.github/{PULL_REQUEST_TEMPLATE.md,ISSUE_TEMPLATE/*}` | 模板渲染产物 |
| `.gitignore` | `go.work` / `go.work.sum` / `bin/` / `dist/` / `.tmp/` |

Go 代码合计 1,572 行（含测试）。

## 2. 方法面

调用路径 `POST /api/v1/invoke/panel-web/<method>`；方法名统一 `<id>.<action>`。方法表在 `methods.go` 只有一份，`main_test.go` 与 `info.json.triggers` 交叉断言。

| 方法 | 参数（显式 struct） | 结果（显式 struct） | 说明 |
| --- | --- | --- | --- |
| `panel-web.manifest` | 无 | `manifestResult`：`ui_contract` / `api_contract` / `min_client_version` / `pages[]` / `unsupported[]` / `tokens_hash` / `messages_hash` | `pages` 来自内嵌 `ia.json`（45 页，按 order 排序） |
| `panel-web.tokens` | 无 | `tokensDocument` | 深浅两套颜色、间距、字号、圆角、阴影、层级、动效 |
| `panel-web.messages` | 无 | `messagesResult{locale, entries[]}` | 中文主表，条目按 key 排序 |
| `panel-web.config.get` | 无 | `panelConfig{theme, density, default_page}` | 文件不存在返回默认值 |
| `panel-web.config.set` | `panelConfig` | 合并后的 `panelConfig` | 空串 = 保持当前值；非法值回 `E_INVALID` |
| `panel-web.health` | 无 | `healthResult` | 版本、协议、契约版本、资产哈希、页面数、uptime、数据目录就绪；**不含密钥 / 路径** |

边界：没有 `map[string]any` 作为对外类型（G-24）；没有跨插件聚合 / 代理 / 转发；没有宿主文件读写；没有 root 能力（`requires_root:false`、无 `root_actions`）。

## 3. 契约来源与哈希

| 文件 | 来源 | sha256 |
| --- | --- | --- |
| `ia.json` | `kore/spec/panel-ui/v1/ia.json` | `659c3974a46235b1cc2cf0d6854f9fe3970c4a0c67ef58031309e6185aa427f2` |
| `tokens.json` | `kore/spec/panel-ui/v1/tokens.json` | `32dabe3a11f4c09e7221bfb5db028315f3c3c5aec32e377d385385197d675999` |
| `messages/zh-CN.json` | `kore/spec/panel-ui/v1/messages/zh-CN.json` | `26b26fba18b2f096753c8ba81264e220be87d7498b92ae55a7a1855b07623c53` |

- 契约是唯一真源，插件仓副本只读；改契约先改 `kore` 再重新 vendor（契约 README §4）。
- `manifest` / `health` 的 `tokens_hash` / `messages_hash` 是**契约文件原始字节**的 sha256，不是重新序列化后的结构哈希——客户端要拿它与 `kore` 契约文件比对。
- `tokens` 用显式模型（`tokensDocument`）返回，`panel_test.go` 做「显式模型 ↔ 契约文件」语义往返断言：新增字段会先让测试失败，而不是静默丢数据。
- `contract_test.go` 在 kore 源码可达时（`KORE_SPEC_DIR` 或 `../kore`）逐字节比对 vendored 副本与 `kore` 真源；VM 内以 `KORE_SPEC_DIR=/home/kore/kore/spec/panel-ui/v1` 真跑通过。
- 取 `go:embed` 而非生成代码：契约是数据不是逻辑，embed 保持「文件 → 二进制」单一映射，哈希可对原始字节计算；生成代码会引入第二份可漂移的中间形态。

## 4. 数据与安全边界

- **偏好存储**：只在 `KORE_PLUGIN_DATA` 下写 `config.json`（目录 0700、文件 0600、同目录临时文件 + fsync + rename + 目录 fsync）。未配置数据目录时 `config.*` 回 `E_UNSUPPORTED`，**不落任何宿主路径**。
- **能力**：只有自有能力 `panel-web:ui`；`method_capabilities` 省略；`requires_root:false`，无 `root_actions`。
- **进程**：独立进程 + 内核创建的 UDS（`KORE_PLUGIN_SOCK`）；不连其它插件 socket；无 ticker / 轮询（`lazy` + `idle_timeout_s:300` 可真正空闲退出）。
- **日志**：只写 stderr；不打印 token、路径或用户输入。

## 5. VM 证据

环境：`kore-s2pw`，Ubuntu 24.04.5 LTS（kernel 6.8.0-147-generic），2 vCPU / 4 GiB，QEMU TCG（宿主无 `/dev/kvm`），Go 1.26.8 linux/amd64，GNU Make 4.3，gcc 13.3.0，git 2.43.0。基础镜像 `/mnt/data/vm/kore-evidence/noble.img` 只作 qcow2 backing file（只读，未修改）；覆盖盘、seed.iso、临时 ed25519 key 均在 `.tmp/s2pw-vm/`，验证后删除。

传入 VM 的源码：

- `kore` 子集（`kore-src.tar.gz`，262 KiB）：`spec/panel-ui/v1/**`、`pkg/pluginapi/**`、`docs/PLUGIN-PROTOCOL.md`、`docs/PLUGIN-SDK.md`、`docs/DECISIONS/0081-panel-ui-contract.md`、`LICENSE`、`AGENTS.md`；
- 新仓源码（`panel-web-src.tar.gz`，46 KiB，排除 `.git` / `bin` / `dist` / `go.work`）。

依赖解析：`proxy.golang.org` 对 `github.com/pengtang1024/kore/pkg/pluginapi@v0.6.3` 返回 404（该 tag 尚未推送）。VM 内使用本地文件代理：从本地 `kore` 的 `pkg/pluginapi/v0.6.3` tag 重建模块 zip（含仓库根 `LICENSE`、无目录条目），其 `h1:xPQi46PWtd0eBw333f1vOEmYzot/6rteSGS1jR3Nmv4=` 与 `kore-plugin-site/go.sum` 的既有记录逐字一致，因此不是放宽校验。

关键输出（原文摘录）：

```text
=== gofmt -l . ===
[]
GOFMT_EXIT=0
=== go vet ./... ===
go: downloading github.com/pengtang1024/kore/pkg/pluginapi v0.6.3
VET_EXIT=0
=== go test ./... -count=1 ===
ok  	github.com/pengtang1024/kore-plugin-panel-web	0.296s
TEST_EXIT=0
=== make build ===
BUILD_EXIT=0
-rwxrwxr-x 1 kore kore 3580066 Dec 23 05:08 bin/panel-web
=== make dist (第 1 次) ===
打包完成: dist/panel-web-0.1.0.tar.gz sha256=e9d42df654efaa4337aed15a004b7c8082d8e6d1f837847d2d3ea3d1017d4f4a size_bytes=1449413 实际=1449414
DIST1_EXIT=0
=== make dist (第 2 次) ===
打包完成: dist/panel-web-0.1.0.tar.gz sha256=e9d42df654efaa4337aed15a004b7c8082d8e6d1f837847d2d3ea3d1017d4f4a size_bytes=1449413 实际=1449414
DIST2_EXIT=0
=== dist 首条目 ===
info.json
manifest.json
bin/
bin/panel-web
web/
web/index.css
web/index.html
web/index.js
=== make check ===
gofmt: clean
GOWORK=off go vet ./...
GOWORK=off go test -timeout 200s ./...
ok  	github.com/pengtang1024/kore-plugin-panel-web	0.320s
[SKIP] 无 tests/boundary：race 门禁无目标（新增边界用例后自动生效）
CHECK_EXIT=0
VM_VERIFY_DONE
SCRIPT_EXIT=0
```

宿主侧同一源码 `make dist` 也是 `e9d42df654efaa4337aed15a004b7c8082d8e6d1f837847d2d3ea3d1017d4f4a`（与 VM 内逐字相同，说明打包与构建环境无关）。

## 6. 与 ADR-0081 的偏差

| # | ADR-0081 要求 | 本轮实际 | 处置 |
| --- | --- | --- | --- |
| 1 | S2 = Go L3 插件 **+ 从 `web/src` 抽取的 SolidJS UI** | 只交付 Go 侧骨架；`web/` 是如实的占位页 | 本卡范围即 Go 侧；UI 属后续切片，未声明 G-28 完成 |
| 2 | `depth_level: production` 必须过故障注入（G-20） | 已声明 `production`，但尚无 `tests/fault/` 与 `tests/boundary/` | **进商店前必须补齐**，否则应按 `basic` 处理 |
| 3 | `manifest` 返回 `min_client_version` | 暂定 `0.1.0`（ADR 未给具体值） | 客户端版本线确定后同步 |
| 4 | `unsupported[]` 为桌面声明子集 | Web 面板恒为空数组 | 桌面子集属 `panel-desktop` |
| 5 | 契约按版本 vendor 整个 `v1/` 目录 | 只 vendor 方法实际提供的 3 个文件 | `api-map` / `page-states` / `acceptance` 等不走方法面，留在 `kore` |
| 6 | 文案表中文必须、英文建议 | 只内嵌 `zh-CN`（方法形状只需 locale + entries） | 英文表由客户端回退，后续按需 vendor |
| 7 | 任务书写 `go.work` 指向 `../../kore` | 实际兄弟仓布局为 `../kore` | 按真实路径写 `../kore`，`go.work` 不入库（G-17） |
| 8 | `size_bytes` 仓库内可为 `0` | `make dist` 收敛后回填 `1449413` | 协议允许；回填让重复打包幂等 |

## 7. 未验证项

- **真 `kored` E2E**：安装 → 启用 → `invoke` 六个方法 → `lazy` 空闲 300s 退出 → RSS / goroutine / fd 预算。本轮只做构建、单测与打包。
- **`/plugin-assets/` 托管**：内核路由已在 `kore` S1 实现，但未在本轮做端到端取 `web/index.html`。
- **G-28 双端截图 / 产品自评**：UI 尚未交付，不适用也不声明。
- **故障注入与边界并发**：`tests/fault/`、`tests/boundary/` 未建，`make race` 恒 SKIP。
- **真实商店链路**：未更新 `kore-plugins` 索引、未建 release、未推远端、未打 tag。
- Windows / macOS（Tier B）行为未验证；本插件无平台专有代码，风险主要在 UDS 之外的部分为零。

## 8. 复现

宿主机（无需 VM 时，需 kore 源码可解析 `pluginapi v0.6.3`）：

```bash
cd kore-plugin-panel-web
go vet ./... && go test ./... -count=1   # go.work 指向 ../kore/pkg/pluginapi
make build && make dist && make dist   # sha256sum dist/*.tar.gz 两次一致
```

VM 内（本轮实际执行；日志见上）：`gofmt -l .` → `go vet ./...` → `go test ./... -count=1` → `make build` → `make dist` ×2 → `make check`。
