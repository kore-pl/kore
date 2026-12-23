> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S1 第二小步 · 结论以正文为准
> 归属: s1-plugin-assets（implementer）· 日期: 2026-12-23 · gate: G-01 / G-06 / G-07 / G-08 / G-16 / G-29 · 结论: PASS（VM 内四项门禁 + 隔离实例 E2E 全绿）

# 0018 · S1 第二小步：内核托管面板插件前端资产 `/plugin-assets/`

> 写域：`cmd/kored/**`、`internal/core/{httpapi,config}/**`、`docs/CORE.md`、`docs/FRONTEND.md`、`docs/PLUGIN-PROTOCOL.md`、`docs/DATA-MODEL.md`、`AGENTS.md`、测试文件与本报告。未改 `web/**`、Makefile、scripts、ADR、LOG、BOARD、CHANGELOG、插件仓。
> 纪律：未 commit / push；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包；全部构建与测试在临时 Ubuntu 24.04 VM `kore-s1pa` 内完成，用后已关机、解除定义并删除覆盖盘。

## 0. 结论先行

**PASS。** 新增受限静态路由 `GET /plugin-assets/{id}@{version}/{file}`：只对配置 `panel.web_plugin_ids` 显式允许、且已安装且 URL 版本 == 当前版本的插件开放；从 `<plugin_dir>/<id>/<version>/web/<file>` 流式读取；单段净名 + 主壳同口径后缀白名单；带版本路径 immutable 缓存；任何失败统一既有 404 `E_NOTFOUND`；未登录 401（鉴权先于路由）。

VM 内门禁（`kore-s1pa`，Ubuntu 24.04.5 LTS，Go 1.26.8，Node v24.21.0 + pnpm 12.26.0）：

| 门禁 | 命令 | 退出码 |
| --- | --- | --- |
| 格式 | `gofmt -l`（12 个目标文件，无输出） | 0 |
| 静态检查 | `go vet ./...` | 0 |
| 单测 | `go test ./internal/core/httpapi/ ./internal/core/config/ -count=1` | 0（httpapi 87.8s / config 0.4s） |
| 构建 | `make build` | 0 |
| 隔离实例 | 允许列表 / 鉴权 / 版本 / 穿越 / `--no-web` / SIGHUP / 非法配置 | 全部符合预期 |

原始日志：[gates.log](./evidence/ubuntu-noble/s1-plugin-assets/gates.log)、[e2e.log](./evidence/ubuntu-noble/s1-plugin-assets/e2e.log)、[vm-info.log](./evidence/ubuntu-noble/s1-plugin-assets/vm-info.log)。

## 1. 改动文件

| 文件 | 改动 |
| --- | --- |
| `internal/core/config/types.go` | 新增 `Panel{WebPluginIDs []string}`；`Snapshot.Panel`；默认 `WebPluginIDs: []string{}` |
| `internal/core/config/parse.go` | 顶层合法键加 `panel`；新增 `panelKeys = ["web_plugin_ids"]` 与 decode 步骤 |
| `internal/core/config/parse_nested.go` | 新增 `decodePanel`（复用 `p.strings`，类型错误即退出码 2） |
| `internal/core/config/validate.go` | 新增 `validatePanel`：元素非空、无首尾空白、无 `/` `\`、非 `.`/`..`/含 `..`、不重复 |
| `internal/core/config/reload.go` | `coldChanged` 增 `panel.web_plugin_ids`：允许列表是信任边界开关，SIGHUP 保留旧值并 WARN 需重启 |
| `internal/core/httpapi/server.go` | `Options.PanelWebPluginIDs`；`Server.pluginAssetIDs` 集合视图（构造时固化）；`New()` 在 `!NoWeb` 时同时注册 `staticRoutes()` 与 `pluginAssetRoutes()` |
| `internal/core/httpapi/plugin_assets.go`（新） | 路由、处理器、允许列表 / 版本 / 文件名 / 根目录校验与 Content-Type / 缓存头 |
| `internal/core/httpapi/middleware.go` | `withAuth` 对 `/plugin-assets/` 前缀显式要求会话（此前后者不在 `/api/v1` 前缀下、不会被鉴权）；`isPublicPath` 注释保持「不在白名单」 |
| `cmd/kored/serve_boot.go` | 装配 `PanelWebPluginIDs: panelWebPluginIDs(cfg)` |
| `cmd/kored/config.go` | 新增 `panelWebPluginIDs(cfg)`（快照为空返回 nil） |
| `internal/core/httpapi/plugin_assets_test.go`（新） | 表驱动：200 + Content-Type + Cache-Control；未登录 401；不在列表 / 版本不匹配 / 未安装 / 非版本名 / 缺 `@` / 文件不存在 / 未知后缀 / 多段 / 双点 → 404；处理器级穿越（`../`、绝对路径、多段、反斜杠、id/版本穿越）404；符号链接 404；`--no-web` 404 + 未登录 401 |
| `internal/core/config/panel_test.go`（新） | 解析、默认空、6 类非法值、SIGHUP 冷字段 |
| `docs/CORE.md` | §2.4 端点计数 83→84（逐组重算）；§2.9 插件资产托管口径；§12.2 计数演进 |
| `docs/FRONTEND.md` | §4 / §4.2.1 / §4.7 / §9：路由已窄口径落地、托管需允许列表与会话、后缀白名单、immutable |
| `docs/PLUGIN-PROTOCOL.md` | §3.1 `web` 行补充「内核托管是显式可选项」 |
| `docs/DATA-MODEL.md` | §3 字段表与完整示例新增 `panel.web_plugin_ids` |
| `AGENTS.md` | §6 CORE 条目端点计数同步为 84 |

## 2. 路由与安全边界

**路由**：`GET /plugin-assets/{idver}/{file}`（`pluginAssetRoutes()`，`{idver}` 在处理器内按 `@` 拆成 id/version）。`GET` 模式同时匹配 `HEAD`（实测 HEAD 200）。

**校验顺序（任一失败即 `handleNotFound`，统一 404 `E_NOTFOUND`，不区分原因）**：

1. `idver` 含 `@`；`id` ∈ `panel.web_plugin_ids`；
2. `version` 严格 `MAJOR.MINOR.PATCH` 三段数字（挡 `current`、`.staging`、`<ver>.bak-<ts>`）；
3. `file` 单段净名：非空、非 `.`/`..`、不含 `/` `\`、不含 `..`，且后缀在主壳同口径白名单（`.js` / `.css` / `.html`）内；
4. 对照插件注册表：插件已安装且 `PluginStatus.Version == version`（磁盘上的旧版本目录、`current` 链接都不算入口）；
5. 插件落盘根目录 = `paths.plugin_dir`（未设置时 `<state_dir>/plugins`，与 installer 同规则）；
6. `filepath.Join(root, id, version, "web", file)` 必须仍以 `.../web/` 为前缀（纵深防御）；
7. `os.Lstat` 必须是普通文件（符号链接 / 目录 / 设备文件一律拒绝，SECURITY §10 口径），再 `os.Open` + `http.ServeContent` 流式发送（不整文件读入内存）。

**响应头**：`Content-Type` 由后缀白名单唯一判定；`Cache-Control: public, max-age=31536000, immutable`（URL 含 `@<version>`，升级即换 URL）；`X-Content-Type-Options: nosniff`。`ServeContent` 另带 `Last-Modified` 并支持 Range / If-Modified-Since。

**不泄露**：404 体固定 `{"code":"E_NOTFOUND","message":"路由不存在","detail":""}`，不区分「未允许 / 未安装 / 版本不符 / 文件不存在」。`../` 这类路径在到达处理器前会被 `net/http.ServeMux` 归一化（实测 307 → 归一路径 → 404），处理器自身仍独立拒绝并回 404（单测用 `SetPathValue` 直接驱动处理器覆盖）。

## 3. 配置项

```yaml
panel:
  web_plugin_ids: []   # 允许托管 web/ 资产的面板插件 id；默认空 = /plugin-assets/ 不开放
```

- 默认 `[]`：路由存在但对任何插件都 404。
- 冷字段：SIGHUP 不热更，保留旧值并 WARN「不可热更，需重启内核」（`coldChanged` 判据；httpapi 构造时固化）。
- 非法值（空元素、路径分隔符、`.`/`..`、首尾空白、重复）→ 配置校验失败，退出码 2（VM 实测：`panel.web_plugin_ids 第 1 个元素不能含路径分隔符（/ 或 \）`）。
- 语义合法性（该 id 是否真的安装）不在配置期判断，由请求期对照注册表判定。

## 4. `--no-web` 裁决

按 ADR-0081 Q3 原文「`serve --no-web`（或 `panel.enabled:false`）不注册 `/` 与 `/panel-assets/*` 静态路由」，**`--no-web` 同时关闭 `/plugin-assets/`**：`New()` 在 `NoWeb` 时两条注册都不执行。任务卡建议「`--no-web` 只关内嵌主壳」与 ADR 原文冲突，按「以 ADR 为准」实现并在此写明。

VM 实测（允许列表仍为 `[echo]`、已登录）：`/` 404、`/assets/index.js` 404、`/plugin-assets/echo@0.1.7/index.js` 404、`/-/healthz` 200；未登录访问 `/plugin-assets/` 仍先得 401（鉴权层先于路由，与 `/api/v1` 未知路径一致）。

## 5. 鉴权口径

`/plugin-assets/` **不放行公开访问**（不加入 `isPublicPath`），与主壳 `/assets/` 不同。理由：ADR-0081 §5 S1 验收判据写明「未登录 401」，`docs/FRONTEND.md` §4.7 / `docs/CORE.md` §2.9 / `docs/GLOSSARY.md` 的口径是「插件资产需会话」；主壳公开是因为未登录必须能加载登录界面，而面板资产只在登录后由主壳入口打开，没有登录前可用的场景。

由于 `withAuth` 原先只对 `/api/v1` 前缀强制鉴权，本步在 `withAuth` 中显式增加 `/plugin-assets/` 分支（只认浏览器会话 cookie，不接受 API token），否则「未登录 401」不会真正发生。CSRF 不涉及（只有 GET/HEAD）。

## 6. 端点计数

`docs/CORE.md` §2.4：**83 → 84 = 76 业务 + 7 store + 1 面板资产**（主 mux 83 条 = 75 业务 + 7 store + 1 面板资产，另 UDS-only `POST /system/self-update` 1 条）。

- 逐组重算：`grep -rn 'HandleFunc(' internal/core/httpapi/*.go | grep -v _test.go` = **93 处**（含本步新增 1 条）= business 75 + store 7 + catch-all 兜底 7 + static 2 + healthz 1 + 面板资产 1；93 − 7 兜底 − 2 静态 − 1 healthz = 83 主 mux，再加 UDS-only 1 = 84。
- 新路由由 `pluginAssetRoutes()` 独立注册，不属 `staticRoutes()` 的 2 条静态前缀，按「具体方法 + 路径」计入端点；主壳两条静态前缀与 healthz 仍单列不计。
- §12.2 计数演进已追加 `→ 84`，AGENTS.md §6 同步。
- **待同步**：`README.md:105` 仍写 83（不在本任务写域，未改）；CORE §12.2 已注明。

## 7. VM 证据

| 项 | 值 |
| --- | --- |
| VM | `kore-s1pa`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，8 vCPU / 8 GiB，29G 根分区，IP `192.168.122.172` |
| 基础镜像 | `/mnt/data/vm/kore-evidence/noble.img`（只读 backing file，未改）+ 30G qcow2 覆盖层 |
| 加速 | **TCG**（本 subagent 沙箱无 `/dev/kvm`；仍是真 VM） |
| 工具链 | Go `go1.26.8 linux/amd64`（官方 tarball，sha256 `d0f743b3…` 核对一致）、Node `v24.21.0`、pnpm `12.26.0`、gcc 13.3.0、GNU Make 4.3、git |
| 快照 | 工作树 tar（237 MB），排除 `.git`、`web/node_modules`、`web/dist`、`.verify-gocache*`、`.gomodcache-pyext`、`.tmp*`、`data`、`bin`、`run`、`logs`、`.kore-local*`；VM 内重新 `pnpm install --frozen-lockfile` 并 Vite 构建 `web/dist`，未用宿主产物 |
| 清理 | 关机 → `virsh undefine kore-s1pa` → 删除 `/mnt/data/vm/kore-s1pa.qcow2`；未碰在跑 VM（`tiny10-live` / `win11-live` 全程 shut off） |

隔离实例（独立 `--config`，state/run/log/index 全部落 `/tmp/s1pa-e2e`，端口 18891，安装 `echo 0.1.7` 后手工放置 `web/` 文件）：

| 场景 | 结果 |
| --- | --- |
| 允许列表空 · 未登录资产 | **401** |
| 允许列表空 · 已登录资产 | **404** `E_NOTFOUND`（主壳 `/` 与 `/assets/index.js` 仍 200） |
| 允许列表 `[echo]` · `index.js` | **200**，`application/javascript; charset=utf-8`，`immutable`，`nosniff`，body 与文件一致 |
| 允许列表 `[echo]` · `style.css` / `page.html` | **200**，`text/css` / `text/html` |
| 未知后缀 `secret.txt` / 文件不存在 / 多段路径 | **404** |
| 版本不匹配 `echo@0.1.6`（磁盘旧目录不存在） | **404** |
| 未安装插件 `other@0.1.7` | **404** |
| 字面 `../`（`--path-as-is`） | **307** → 归一路径 → 跟随重定向 **404**（ServeMux 先归一化；处理器级单测另证 404） |
| 编码 `%2e%2e%2f` / 反斜杠 `..%5c` / 双点文件名 | **404 / 404 / 404** |
| HEAD | **200** |
| `--no-web` · 已登录资产 | **404**（`/`、`/assets/` 同 404；`/-/healthz` 200；未登录 401） |
| SIGHUP 改允许列表 `[echo]`→`[]` | 资产仍 **200**（冷字段保留旧值，重启才生效） |
| 非法允许列表 `["../escape"]` | 启动拒绝，**退出码 2** |

## 8. 未验证项与限制

1. **`make check` 全量 21 段未跑**：任务只要求 gofmt / vet / 目标包测试 / build；race、交叉编译、插件仓检查需更长环境与时间。
2. **`make docs-check` 未跑**：VM 已按任务要求清理后才意识到该门禁不在必跑清单内；本次文档改动只改文字与既有链接，未新增相对链接。上一小步同类报告也记录了快照内 docs-check 因缺失兄弟仓文件而非全绿的历史事实。
3. **未做真实浏览器加载面板 UI**：本步不实现面板插件本身，Web 端到端属 S2。
4. **iframe + postMessage 桥、独立 origin 仍未实现**（ADR-0040 未来方案）；本步只补静态托管入口。
5. **`README.md:105` 端点计数仍为 83**：不在本任务写域，需 lead 另行派发或授权同步。
6. **TCG 计时不代表宿主性能基线**（vet 1m24s、httpapi 测试 87.8s 含仿真开销）；功能结论不受影响。
7. **未提交**：按纪律保留为工作区改动，由 lead 决定检查点提交。
