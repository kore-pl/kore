# S3 · 主壳与 Web 面板并存入口（ADR-0081 S3）

> 状态: 已完成（VM 内门禁与隔离实例 E2E 通过；浏览器渲染与 G-28 双端截图未验证）· 里程碑: M5 · 依据 [ADR-0081](../../../docs/DECISIONS/0081-panel-ui-contract.md) S3 · 结论以正文为准
> 归属: implementer（agent 名 `s3-entry`）· 日期: 2026-12-23 · Timeline: tree `tree-55511702ab6ffe3f`
> 写域: `cmd/kored/**`、`internal/core/{httpapi,config}/**`、`web/src/**`（仅入口相关文件）、`docs/{CORE,DATA-MODEL,FRONTEND}.md`、`docs/DECISIONS/0081-panel-ui-contract.md`（仅追加实施记录）、测试文件、本报告
> 纪律: 未 commit / push；未碰主实例运行态（`.kore-local*`、宿主 `bin/kored`、8787）；未装宿主包、未跑宿主构建；全部构建与测试在临时 VM `kore-s3e` 内完成，用后已清理。

## 1. 结论

**并存入口已落地，主壳没有被替换。** 新增配置 `panel.default_entry`（`shell` 默认 / `panel`），`panel` 只让 `GET /` 在「面板入口可用 + 请求已登录」时 302 到面板入口；其余情况（未安装 / 未启用 / 未允许 / 未登录 / 无入口文件）一律回退 200 主壳，不 404、不白屏。主壳顶栏在入口可用时显示「面板」按钮（图标 + `aria-label` + tooltip，新标签打开），不可用时不渲染按钮。非法枚举值拒绝启动（退出码 2）。

- 未删除任何主壳路由：`GET /`、`GET /assets/*` 在 `panel.default_entry=panel` 下照常注册（只是 `GET /` 多一个 302 分支）。
- 入口选择是配置驱动：按 `panel.web_plugin_ids` 顺序取第一个「已安装、已启用、`web/index.html` 存在」的插件；内核与前端都不硬编码 `panel-web` 这个名字（G-01）。
- `panel.web_plugin_ids` 的语义未变；`panel.default_entry` 与它一样是**冷字段**（SIGHUP 保留旧值并 WARN）。

## 2. 改动清单

| 文件 | 改动 |
| --- | --- |
| `internal/core/config/types.go` | `Panel.DefaultEntry` + `PanelEntryShell` / `PanelEntryPanel` 常量；默认 `shell` |
| `internal/core/config/parse.go` | `panelKeys` 增 `default_entry`（未知键仍 WARN，不打死服务） |
| `internal/core/config/parse_nested.go` | `decodePanel` 解析 `panel.default_entry` |
| `internal/core/config/validate.go` | 枚举校验：只接受 `shell` / `panel`，否则配置错误（serve → 退出码 2） |
| `internal/core/config/reload.go` | 归入冷字段：`coldChanged` 列出 `panel.default_entry`，SIGHUP 保留旧值并 WARN |
| `internal/core/config/panel_test.go` | 默认值 / 显式解析 / 非法值 / 冷字段重载 4 组测试 |
| `internal/core/httpapi/panel_entry.go` | 新文件：入口 URL 推导（`panelEntryURL`）、登录可达性（`panelEntryReachable`）、默认入口零值归一 |
| `internal/core/httpapi/server.go` | `Options.PanelDefaultEntry`；`handleIndex` 的 302 分支 |
| `internal/core/httpapi/handlers.go` | `systemInfo.Panel` 字段与赋值 |
| `internal/core/httpapi/types.go` | `PanelInfo{default_entry, entry_url}` 显式 DTO（G-24） |
| `internal/core/httpapi/panel_entry_test.go` | 新文件：`GET /` 分支矩阵、无鉴权骨架、system info 投影 |
| `cmd/kored/config.go` / `serve_boot.go` | `panelDefaultEntry(cfg)` 并注入 `httpapi.Options` |
| `web/src/store/auth.ts` | `SystemInfo.panel?` 类型（旧内核缺字段时按无入口处理） |
| `web/src/Shell.tsx` | 顶栏「面板」入口（`Show` 条件渲染）+ 回退提示条 + 面板图标 |
| `web/src/i18n/{zh-CN,en-US}.ts` | `nav.panel` / `nav.panelHint` / `nav.panelFallback` |
| `web/src/styles/shell.css` | `.app-panel-fallback`（只用 `--kore-*` 令牌） |
| `docs/DATA-MODEL.md` | 配置表新增 `panel.default_entry` 行 + 示例配置 |
| `docs/CORE.md` | §2.9 默认入口行为；§2.4 `system/info` 的 `panel{...}` 投影 |
| `docs/FRONTEND.md` | §4.7 并存入口；§9 `GET /` 路由表与 `--no-web` 口径 |
| `docs/DECISIONS/0081-panel-ui-contract.md` | 只在 §9 末尾追加「实施记录（S3）」，正文裁决未改 |

## 3. 行为矩阵

### 3.1 配置 `panel.default_entry`

| 值 | 结果 |
| --- | --- |
| 缺失 / `shell` | 默认；`GET /` 恒 200 主壳 |
| `panel` | 入口可用且已登录时 `GET /` 302；否则 200 主壳 |
| 其它（如 `desktop`） | 配置校验失败，`kored serve` 退出码 2（VM 实测） |

**热更分类**：冷字段。理由与 `panel.web_plugin_ids` 同类：值在 `httpapi.New` 构造时固化为启动参数，热更会造出「配置显示 panel、实际仍回主壳」的假象。SIGHUP 会保留旧值并输出 `不可热更，需重启内核；已保留旧值`。

### 3.2 `GET /`（VM 实测）

| 条件 | 状态码 | 实测 |
| --- | --- | --- |
| `default_entry=shell`，入口存在 | 200 主壳 | ✅ |
| `default_entry=panel`，面板未安装 | 200 主壳 | ✅ |
| `default_entry=panel`，已安装未启用 | 200 主壳 | ✅ |
| `default_entry=panel`，入口可用，未登录 | 200 主壳（先给登录页） | ✅ |
| `default_entry=panel`，入口可用，已登录 | 302 → `/plugin-assets/panel-web@0.1.0/index.html` | ✅ |
| `default_entry=panel`，面板被禁用 | 200 主壳 | ✅ |
| 主壳 `GET /assets/index.js` | 200（主壳路由未被删除） | ✅ |

> 未登录不跳转是刻意行为：面板资产前缀要求会话（ADR-0081 S1 / FRONTEND §9），未登录跳过去只会得到 401；先回主壳登录页更合理。

### 3.3 面板入口资产

| 请求 | 结果 | 实测 |
| --- | --- | --- |
| `GET /plugin-assets/panel-web@0.1.0/index.html` 带会话 | 200，`text/html; charset=utf-8` | ✅ |
| 同上，未登录 | 401 `E_UNAUTHORIZED` | ✅ |
| 插件未安装 / 未启用 | 入口 URL 为空，不产生链接 | ✅ |

### 3.4 主壳前端（`web/src/Shell.tsx`）

| 条件（来自 `system/info.panel`） | 渲染 |
| --- | --- |
| `entry_url` 非空 | 顶栏「面板」图标链接，`target="_blank" rel="noopener noreferrer"`，`aria-label` + `title` |
| `entry_url` 为空 | 完全不渲染（不是禁用假按钮） |
| `default_entry=panel` 且 `entry_url` 为空 | 顶部 `role=status` 提示「已配置默认进入面板，但面板插件未安装或未启用，已回退到主壳。」 |

## 4. 接口契约

`GET /api/v1/system/info` 新增只读字段（additive，无新端点）：

```json
"panel": { "default_entry": "shell|panel", "entry_url": "/plugin-assets/<id>@<version>/index.html 或空串" }
```

- `entry_url` 的推导与 `GET /` 的 302 目标**同一函数**（`panelEntryURL`），不会出现「按钮指向一个 404」的半套事实。
- 只暴露入口 URL，不暴露允许列表、插件目录或文件清单。
- 端点总数不变：未新增路由，面板资产路由仍是在 S1 计入的 1 条。

## 5. VM 证据（`kore-s3e`，Ubuntu 24.04.5，KVM，4 vCPU / 4 GiB）

临时 VM 自建自删，未触碰其它 VM。工作树快照排除 `.git`、`node_modules`、`.verify-gocache*`、`web/dist`、运行态与缓存目录。VM 内：Go 1.26.8、Node v24.21.0、pnpm 12.26.0、make/gcc/git。

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 构建 | `make build` | 0 | Vite 517 modules → `web/dist` 三件套 + `[OK] 构建完成: ./bin/kored` |
| 格式（本卡文件） | `gofmt -l <S3 的 13 个 Go 文件>` | 0 | 无输出 |
| 格式（全仓） | `gofmt -l .` | 0 | 5 个**既有**文件：`internal/core/auth/{auth_test,session,username_test}.go`、`internal/core/httpapi/handlers_alerts_test.go`、`web/embed.go`（与 HEAD 一致，非本卡改动；见 §7） |
| 静态检查 | `go vet ./...` | 0 | 无告警 |
| 单测 | `go test ./internal/core/httpapi/ ./internal/core/config/ ./cmd/kored/ -count=1` | 0 | httpapi 9.401s / config 0.183s / cmd-kored 13.036s，全 `ok` |
| 入口配置退出码 | 非法 `default_entry: desktop` 下 `kored serve --config …` | **2** | `config.yaml:15: panel.default_entry 必须是 shell / panel，实际为 desktop` |
| 隔离实例 E2E | `bash e2e.sh`（独立 config/state/run/log，端口 18891） | 0 | **PASS=29 FAIL=0** |
| 前端产物静态检查 | `grep` `web/dist/index.js` | 0 | 含 `nav.panelFallback` 与回退中文文案 |

证据：同目录 [`evidence/ubuntu-noble/s3-entry/`](./evidence/ubuntu-noble/s3-entry/)（`gates.log`、`e2e.log`、`e2e.sh`、`toolchain-install.log`、`vm-create.log`、`manifest.json`）。

## 6. 未验证项

1. **浏览器渲染（G-28 双端截图）**：VM 内没有装浏览器，本卡也没有要求截图；按钮 / 回退条的实际像素表现留给 verifier 在带浏览器的环境验收。已静态确认 bundle 含入口与回退文案，且入口渲染条件只依赖已被单测覆盖的 `panel.entry_url`。
2. **前端单元测试**：`web/` 没有测试运行器（`package.json` 只有 dev/build/preview），入口显示逻辑是单行条件渲染，未另加测试框架；由 `system/info.panel` 的后端测试 + 构建产物静态检查覆盖。
3. **全仓 `gofmt -l` 非空**：5 个既有文件在 HEAD 即未格式化，与本卡改动无关；本卡新增 / 修改的 Go 文件单独检查为空。未去改他人写域的文件（G-08）。
4. **`make docs-check`**：未跑。共享工作树里 `scripts/docs-check.sh` 有其它 agent 未提交的改动，跑出来的结果无法归因到本卡；本卡新增文档内容只在既有文档内追加，未新增相对链接。
5. **ADR 正文 URL 偏差**：ADR-0081 Q2 表写 `/plugin-assets/panel-web@<ver>/web/index.html`，而路由映射的是 `<plugin>/<version>/web/<file>`，实际入口是 `/plugin-assets/panel-web@<ver>/index.html`（本卡与任务口径）。按「不改正文裁决」只在本报告和 §9 实施记录里写明，未改 ADR 正文。

## 7. 复现

```bash
# VM 内（已装 Go/Node/pnpm）
cd ~/kore-src
make build
go vet ./...
go test ./internal/core/httpapi/ ./internal/core/config/ ./cmd/kored/ -count=1
# 隔离实例 E2E（脚本自建 config/state/run/log，端口 18891，装 panel-web dist 后跑）
bash ~/s3e-assets/e2e.sh
```
