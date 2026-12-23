> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S4（Go 侧骨架）· 结论以正文为准
> 归属: s4-panel-desktop（implementer）· 日期: 2026-12-23 · gate: G-07 / G-12 / G-14 / G-16 / G-17 / G-20 / G-24 / G-26 / G-29 · 结论: PASS（VM 内 gofmt / vet / test / build / dist 全绿）

# 0018 · S4：`kore-plugin-panel-desktop` 新仓与 L3 插件 Go 侧骨架

> 写域：新仓 `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-panel-desktop/**` 全部；`kore` 内只写本报告（未提交）。
> 纪律：新仓只做一次本地初始 commit（`d783e9a`），**未推远端、未建 tag**；未改 `kore` 其它文件；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包；全部构建与测试在临时 Ubuntu 24.04 VM `kore-s4pd` 内完成，用后已销毁并删除覆盖盘 / seed / 临时 key。

## 0. 结论先行

**PASS。** 新建 `kore-plugin-panel-desktop` 仓库并实现 L3 协议插件的 Go 侧骨架：`kore.plugin.v1`
会话（hello 握手 → 帧循环 → 方法分发 → shutdown 优雅退出），方法面为
`panel-desktop.{manifest,tokens,messages,config.get,config.set,health,client.info}`；
九件套、CI 模板、`info.json` / `manifest.json` / `Makefile` / 确定性打包齐备；
`panel.ui.v1` 契约按版本 vendor 并以 `go:embed` 打入二进制，`manifest` / `health`
返回契约文件原始字节的 sha256。

VM 内门禁（`kore-s4pd`，Ubuntu 24.04.5 LTS，Go 1.26.8）：

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 格式 | `gofmt -l .` | 0 | 无输出 |
| 静态检查 | `go vet ./...` | 0 | 无告警 |
| 单测 | `go test ./... -count=1` | 0 | `ok github.com/pengtang1024/kore-plugin-panel-desktop 0.448s` |
| 构建 | `make build` | 0 | `bin/panel-desktop` 3,653,794 字节 |
| 打包 | `make dist`（连跑两次） | 0 / 0 | 两次 sha256 相同 `570fe94e27f56f4ad96042a02586c93b3129e6ec6216439581ce2b69ec0bae24` |
| 聚合门禁 | `make check` | 0 | gofmt clean → vet → test（0.118s）→ race（无 `tests/boundary` 时 SKIP） |
| 全仓 race（附加） | `CGO_ENABLED=1 go test -race ./... -count=1` | 0 | `ok ... 1.114s`，零 DATA RACE |
| 契约跨仓比对（附加） | `go test -run TestContractMatchesKore -v .` | 0 | 4 个子测试全部 PASS（ia / unsupported / tokens / messages） |

## 1. 仓库文件清单

新仓 `kore-plugin-panel-desktop/`（`git init -b main`，一次初始 commit `d783e9a`，37 个跟踪文件）：

| 文件 | 作用 |
| --- | --- |
| `main.go` / `run.go` | 进程入口：建连 `KORE_PLUGIN_SOCK` → 握手 → 会话循环；退出码 0 优雅 / 1 失败 |
| `config.go` | 运行期配置：协议环境变量 + 内嵌 `manifest.json`（不读配置文件） |
| `handshake.go` | `kore.hello` 三步握手（发请求 → 读响应 → 校验 ok/id/协议主版本） |
| `serve.go` | 帧循环：`ping→pong`、`request→response`、shutdown 退出；方法级 panic 隔离为 `E_INTERNAL` |
| `methods.go` | 方法表（唯一清单）、分发、`kore.ping` / `kore.reload` / `kore.shutdown`、严格参数解码与错误体 |
| `panel.go` | 七个业务方法实现；偏好读写（白名单字段、0600 原子写）；`client.info` 静态表 |
| `contract.go` | `go:embed` 契约 + 显式模型 + 子集划分校验 + sha256 |
| `logger.go` | stderr 结构化日志（stdout 留给协议帧） |
| `main_test.go` / `panel_test.go` / `contract_test.go` / `info_test.go` | 协议循环、方法面、契约一致性、`info.json` 自检 |
| `info.json` / `manifest.json` | 安装期声明 / 握手内嵌清单（版本同步） |
| `Makefile` | `build` / `dist` / `check` / `race` / `clean` |
| `scripts/package.sh` | 确定性打包 + `size_bytes` 收敛 + 包内容校验（`make dist` 调用） |
| `go.mod` / `go.sum` | module `github.com/pengtang1024/kore-plugin-panel-desktop`，只依赖 `kore/pkg/pluginapi v0.6.3` |
| `go.work`（不提交） | 开发期指向 `../kore/pkg/pluginapi`（`use .` + workspace `replace`；G-17 允许跨仓 replace 只放 go.work） |
| `contract/panel-ui/v1/{ia.json,unsupported.json,tokens.json,messages/zh-CN.json}` | kore 契约的按版本 vendor 副本（只读） |
| `LICENSE` | MIT，与 `kore/LICENSE` 逐字相同 |
| `README.md` / `CONTRIBUTING.md` / `CODE_OF_CONDUCT.md` / `SECURITY.md` / `CHANGELOG.md` / `AGENTS.md` | 开源资产（九件套文档部分） |
| `.github/workflows/ci.yml` | GitHub CI：**只** `workflow_dispatch` |
| `.gitea/workflows/ci.yml` | Gitea CI：`push tags: ["v*"]` + `workflow_dispatch` |
| `.github/{PULL_REQUEST_TEMPLATE.md,ISSUE_TEMPLATE/*}` | 模板渲染产物 |
| `.gitignore` | `go.work` / `go.work.sum` / `bin/` / `dist/` / `.tmp/` / `/panel-desktop` |

Go 代码合计 2,244 行（含测试）。

## 2. 方法面

调用路径 `POST /api/v1/invoke/panel-desktop/<method>`；方法名统一 `<id>.<action>`。
方法表在 `methods.go` 只有一份，`panel_test.go` 与 `info.json.triggers` 交叉断言。

| 方法 | 参数（显式 struct） | 结果（显式 struct） | 说明 |
| --- | --- | --- | --- |
| `panel-desktop.manifest` | 无 | `manifestResult`：`ui_contract` / `api_contract` / `min_client_version` / `pages[]` / `unsupported[]` / `tokens_hash` / `messages_hash` | 桌面 GUI 启动时先调它做兼容检查 |
| `panel-desktop.tokens` | 无 | `tokensDocument` | 全局设计令牌，深层无损 round-trip |
| `panel-desktop.messages` | 无 | `messagesResult{locale, entries[]}` | 中文主表按桌面页过滤（47 条），按 key 排序 |
| `panel-desktop.config.get` | 无 | `panelConfig{theme, density, default_page, servers[]}` | 文件不存在返回默认值 |
| `panel-desktop.config.set` | `panelConfig`（严格字段） | 合并后的 `panelConfig` | 空串 / 省略 `servers` = 保持；`servers: []` = 清空；非法值回 `E_INVALID` |
| `panel-desktop.health` | 无 | `healthResult` | 版本、协议、契约、子集版本、4 个哈希、计数、uptime、数据目录就绪；**不含密钥 / 路径** |
| `panel-desktop.client.info` | 无 | `clientInfoResult` | GUI 最新版本、通道、兼容区间、各平台产物元数据、空表说明 |

边界：没有跨插件聚合 / 代理 / 转发；没有宿主文件读写；没有 root 能力
（`requires_root:false`、无 `root_actions`）；没有 `map[string]any` 作为对外类型（G-24）。

## 3. 桌面页子集

`unsupported.json` 是唯一真源：45 页恰好划分为 **7 页支持 + 38 页不支持**，另加
**登录 / 服务器连接**活动。`manifest.pages[]` 共 8 条（活动 order 为负，排在页面之前）：

| 支持 | 说明 |
| --- | --- |
| 登录 / 服务器连接 | 账号 + 口令 + 验证码挑战 + TOTP；多服务器分区（`supportedActivities`，不是 45 页 IA 中的页面） |
| `dashboard` / `plugins` / `store` / `monitor` / `logs` / `settings` / `health` | 来自 `ia.json`，字段（order / hub / tab / titleKey / minCapability）逐项一致 |

不支持的 38 页逐条返回 `id` / `title_key` / `title_fallback` / `reasons[]` / `reason_text[]` /
`web_path`（Web 面板回退 hash 路由，如 `#/sites/sites?section=sites`），GUI 必须显示原因与
「在 Web 面板中打开」，不静默隐藏。`contract_test.go` 断言支持 / 不支持集合恰好划分 45 页、
每条原因都在 `reasonCatalog` 中且 `webPath` 是 `#/` 开头。

## 4. 契约来源与哈希

| 文件 | 来源 | sha256 |
| --- | --- | --- |
| `ia.json` | `kore/spec/panel-ui/v1/ia.json` | `659c3974a46235b1cc2cf0d6854f9fe3970c4a0c67ef58031309e6185aa427f2` |
| `unsupported.json` | `kore/spec/panel-ui/v1/unsupported.json` | `5efe6f55fd65789b1c05747c6d4e60a04632515aa6ab4761ec4ab4e08f0e0141` |
| `tokens.json` | `kore/spec/panel-ui/v1/tokens.json` | `32dabe3a11f4c09e7221bfb5db028315f3c3c5aec32e377d385385197d675999` |
| `messages/zh-CN.json` | `kore/spec/panel-ui/v1/messages/zh-CN.json` | `26b26fba18b2f096753c8ba81264e220be87d7498b92ae55a7a1855b07623c53` |

- 契约是唯一真源，插件仓副本只读；改契约先改 `kore` 再重新 vendor。
- `manifest` / `health` 的哈希是**契约文件原始字节**的 sha256，不是重新序列化后的结构哈希。
- `tokens` 用显式模型返回并做语义 round-trip 断言；新增字段会先让测试失败，不静默丢数据。
- `messages` 是桌面页子集（47 条）：全部 `common.*`、支持页及 hub/tab 的 `nav.*`、
  `store.*` 与 `settings.*` 的页面专属前缀；不支持页面的 `nav.*` 不下发。
- `contract_test.go` 在 kore 源码可达时（`KORE_SPEC_DIR` 或同级 `../kore`）逐字节比对；
  VM 内 4 个子测试全部真跑 PASS（不是 skip）。

## 5. 数据与安全边界

- **偏好存储**：只在 `KORE_PLUGIN_DATA` 下写 `config.json`（目录 0700、文件 0600、同目录临时文件 +
  fsync + rename + 目录 fsync）。未配置数据目录时 `config.*` 回 `E_UNSUPPORTED`，**不落任何宿主路径**。
- **字段白名单**：`theme` / `density` / `default_page` / `servers[{id,label,base_url}]`；未知字段
  （如 `password` / `token`）直接 `E_INVALID`。`base_url` 必须是 http(s) 且不得含 userinfo。
- **不存凭据**：口令、会话 cookie、CSRF token、私钥都不进本插件；凭据属 GUI 的 OS 钥匙串（ADR-0081 Q4）。
- **能力**：只有自有能力 `panel-desktop:ui`；`method_capabilities` 省略；`requires_root:false`。
- **进程**：独立进程 + 内核创建的 UDS；不连其它插件 socket；无 ticker / 轮询（lazy + 300s 空闲退出）。
- **日志**：只写 stderr；不打印 token、路径或用户输入。

## 6. VM 证据

环境：`kore-s4pd`，Ubuntu 24.04.5 LTS（kernel 6.8.0-147-generic），4 vCPU / 4 GiB，
基础镜像 `/mnt/data/vm/kore-evidence/noble.img` 作 qcow2 backing file（只读，未修改），
30 GiB 覆盖盘 + cloud-init NoCloud seed，`virt-install --import` 成功（`EXIT[virt-install]=0`）。
VM 内工具链：Go 1.26.8 linux/amd64、GNU Make 4.3、gcc 13.3.0、git 2.43.0。
说明：VM 内 `go.dev` 域名无法解析，改为把宿主同版本 Go 1.26.8 工具链经 scp 放进 VM
（`go version go1.26.8 linux/amd64`）；这只是工具来源，不改变任何门禁命令或结论。

传入 VM 的源码（`src.tar.gz`，315 KiB）：

- `kore` 子集：`spec/panel-ui/v1/**`、`pkg/pluginapi/**`、`docs/DECISIONS/0081-panel-ui-contract.md`、
  `docs/PLUGIN-PROTOCOL.md`、`docs/PLUGIN-SDK.md`、`AGENTS.md`、`LICENSE`；
- 新仓源码（排除 `.git` / `.tmp` / `go.work` / `bin` / `dist`）。

依赖解析：`github.com/pengtang1024/kore/pkg/pluginapi@v0.6.3` 的 tag 尚未推到 GitHub，
因此 VM 内用临时 `go.work`（不入库）：
`use ./kore-plugin-panel-desktop` + `replace ... => ./kore/pkg/pluginapi`。
这正是 G-17 允许的「跨仓 replace 只放 go.work」口径。

关键输出（原文摘录）：

```text
=== gofmt -l . ===
GOFMT_EXIT=0
=== go vet ./... ===
VET_EXIT=0
=== go test ./... -count=1 ===
ok  	github.com/pengtang1024/kore-plugin-panel-desktop	0.448s
TEST_EXIT=0
=== make build ===
BUILD_EXIT=0
-rwxrwxr-x 1 kore kore 3653794 ... bin/panel-desktop
=== make dist (1) ===
打包完成: dist/panel-desktop-0.1.0.tar.gz sha256=570fe94e...e0bae24 size_bytes=1483093 实际=1483092
DIST1_EXIT=0
=== make dist (2) ===
打包完成: dist/panel-desktop-0.1.0.tar.gz sha256=570fe94e...e0bae24 size_bytes=1483093 实际=1483092
DIST2_EXIT=0
=== first entry ===
info.json
=== make check ===
gofmt: clean
GOWORK=/home/kore/verify/go.work go vet ./...
GOWORK=/home/kore/verify/go.work go test -timeout 200s ./...
ok  	github.com/pengtang1024/kore-plugin-panel-desktop	0.118s
[SKIP] 无 tests/boundary：race 门禁无目标（新增边界用例后自动生效）
CHECK_EXIT=0
=== full -race ===
ok  	github.com/pengtang1024/kore-plugin-panel-desktop	1.114s
RACE_EXIT=0
```

dist 包条目：`info.json` 首位，随后 `manifest.json` / `bin/panel-desktop` /
`contract/panel-ui/v1/{ia.json,tokens.json,unsupported.json,messages/zh-CN.json}` / `SHA256SUMS`。
包内 `size_bytes=1483093`，实际包体 1,483,092 字节（偏差 1，符合 ≤2 的收敛口径）。

首轮 `make dist` 曾在包首条目检查处因 `tar | head` + `set -o pipefail` 退 141（SIGPIPE）；
已改为先把条目清单落文件再校验，重跑两次均 exit 0 且 sha 一致。上述数字是修复后的最终结果。

## 7. 未验证项 / 与 ADR-0081 的偏差

| # | 项 | 现状 | 处置 |
| --- | --- | --- | --- |
| 1 | Slint GUI（桌面子集渲染、IME、a11y、钥匙串、远程 HTTPS） | **未实现、未验证**：本卡只做 Go 插件与仓库骨架 | 下一张卡；`client.info.artifacts` 因此为空数组并说明原因 |
| 2 | `depth_level: production` 的故障注入（G-20） | 已声明 `production`，但尚无 `tests/fault/` 与 `tests/boundary/` | **进商店前必须补齐**；当前 race 段如实 SKIP |
| 3 | `make dist` 的宿主侧复跑 | 只在 VM 内跑过 | 不区分环境：脚本只用 tar/gzip/sha256sum/python3，VM 结果为准 |
| 4 | `min_client_version` | 暂定 `0.1.0`（ADR 未给具体值） | GUI 版本线确定后同步 |
| 5 | 契约按版本 vendor 整个 `v1/` 目录 | 只 vendor 方法实际提供的 4 个文件 | `api-map` / `page-states` / `acceptance` 不走方法面，留在 `kore` |
| 6 | `size_bytes` | 仓库内 `0`（占位）；VM 打包时收敛为 `1483093`，未回写宿主 | 发版由 `make dist` 回填，符合协议 |

## 8. 纪律核对

- 新仓只有一次本地 commit `d783e9a`（`[agent:s4-panel-desktop]` 前缀 + `Signed-off-by`），
  `main` 分支、无远端、无 tag。
- `kore` 仓内只新增本报告，未 commit；未碰他人脏改动。
- 宿主未装包、未跑项目构建；VM 已 `virsh destroy` + `undefine --remove-all-storage`，
  `/mnt/data/vm/kore-s4pd` 已删除，`virsh list --all` 只剩原有的 `tiny10-live` / `win11-live`（均关闭）。
