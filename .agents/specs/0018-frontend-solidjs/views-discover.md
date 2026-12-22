# 0018 主壳 SolidJS 重构 · discover 视图迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建未验证**（按任务分工由 verifier 统一跑 `pnpm -C web run build` / `bash scripts/frontend-check.sh`）
> Timeline：tree `tree-55511702ab6ffe3f`（kore 主壳 SolidJS 重构 · ADR-0080 阶段1）· tasks `views-batch4`
> agent：`view-discover2`（implementer）· 日期：2026-12-22
> 写域：`kore/web/src/views/discover/**`
> 未改：`registry.tsx`、`Shell.tsx`、`App.tsx`、其它 views、`components/**`、`i18n/**`、`api/client.ts`、`store/**`、`styles/**`、`Makefile`、`scripts/**`、旧 `web/*.js`。

## 1. 文件清单

旧模块 `web/discover.js`（1106 行）→ `web/src/views/discover/`：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 142 | 视图入口：页头、插件缺失空态、未知方法闸门、六个面板的装配 |
| `useDiscover.ts` | 261 | 状态与加载：四路并行（summary / services / ports / config.get）、基线对比、增强数据、过滤与分页、卸载中止 |
| `api.ts` | 111 | `invoke` 封装（带 signal）、插件缺失判定、错误分类、已装插件查询、process / container 增强调用 |
| `types.ts` | 162 | discover / process / container / 基线 / 差异的 TS 类型投影（字段名与 JSON tag 一致） |
| `derive.ts` | 223 | 服务分型、端口归属、容器索引、过滤、需补详情的 PID、增强数据说明 |
| `baseline.ts` | 78 | localStorage 基线读写与差异计算（只存端口号与服务 id+名） |
| `format.ts` | 84 | 内存 / CPU / 时长 / 时间 / 地址族 / 版本来源格式化 |
| `guide.ts` | 70 | 按错误类别给出「下一步」文案与主操作 |
| `ui.tsx` | 139 | 通用展示件：`Panel` / `Callout` / `Metric` / `Badge` / `Note` / `ErrorCallout` |
| `OverviewPanel.tsx` | 141 | 概览：结论、六个指标、安装建议 |
| `ChangePanel.tsx` | 142 | 与上次扫描对比：首次基线、有变化 / 无变化、分组标签、只看新增 |
| `RelationsPanel.tsx` | 308 | 服务关系：按类型分组的服务卡（端口 → 进程 / 容器 / 资源）+ 未归属端口 |
| `CatalogPanel.tsx` | 283 | 服务目录：按类型分组的表格（版本来源、状态、端口、PID、运行时长、资源、跳转） |
| `PortsPanel.tsx` | 215 | 监听端口：过滤、只看新增、表格、显示更多 |
| `ConfigPanel.tsx` | 99 | 探测配置：`config.get` 的凭据声明与注入状态（永不显示凭据值） |
| `PluginGate.tsx` | 126 | 「未知方法」分流：未安装 / 可升级 / 已最新仍缺方法 |
| `discover.css` | 371 | 本视图样式（`disc-` 前缀，只用 `--kore-*` 令牌） |

## 2. 功能对照（旧版 → 新版）

| 旧功能（`web/discover.js`） | 旧实现位置 | 新实现 |
| --- | --- | --- |
| invoke 封装、超时、CSRF、错误归一 | `:21-83` | `api.ts` `call()` → 共享 `apiPost`（`api/client.ts` 自带 CSRF / 超时 / `ApiError`） |
| 错误三态分类 + 平台不支持 | `:85-101` | `api.ts` `errorKind()`（`notinstalled` / `unsupported` / `noperm` / `platform` / `error`） |
| 引导块（标题、说明、可复制命令、主操作） | `:102-167`、`:141-167` | `ui.tsx` `ErrorCallout` + `guide.ts` |
| 「未知方法」再分流（未装 / 可升级 / 已最新仍缺） | `:168-220` | `PluginGate.tsx`（查 `/api/v1/plugins` 的 `version` / `latest_version` / `update_available`） |
| 状态 chip / 小标签 / 面板 / 指标 / 跳转按钮 | `:221-248` | `ui.tsx` + 共享 `StatusDot`；跳转改成语义 `<a href>` |
| 内存 / CPU / 时长 / 时间格式化 | `:250-278` | `format.ts` |
| 服务分型、端口归属、进程别名、端口去重、版本选择 | `:280-401` | `derive.ts`、`format.ts` |
| 上次扫描基线（localStorage，只存端口与服务 id） | `:403-435` | `baseline.ts`（沿用同一存储键 `kore.discover.baseline.v1`，旧基线可直接读） |
| 概览：就绪结论、六个指标、建议列表 | `:436-473` | `OverviewPanel.tsx` |
| 变化提示：首次基线、有变化 / 无变化、分组、只看新增 | `:475-539` | `ChangePanel.tsx` |
| 服务关系：类型分组、关系卡、未归属端口、数量上限 | `:541-661` | `RelationsPanel.tsx`（`MAX_REL_PORTS=6` / `MAX_UNOWNED=12`） |
| 服务目录：类型分组表格、版本 / 状态 / 端口 / PID / 时长 / 资源 / 操作 | `:663-766` | `CatalogPanel.tsx` |
| 端口表：过滤、只看新增、20 行分页、新增高亮、空态 | `:768-841` | `PortsPanel.tsx`（`MAX_PORT_ROWS=20`） |
| 主流程：三路并行、整页闸门、基线更新、增强数据串联 | `:843-892` | `useDiscover.ts` `refresh()` |
| 增强数据：`process.ports` / `list` / `detail`、`container.list`、最多 12 个 PID | `:894-942` | `useDiscover.ts` `loadEnrich()`、`derive.ts` `ownerPids()` |
| 动态注入 CSS | `:944-1047` | `discover.css`（Vite 静态引入） |
| 挂载 / destroy | `:1049-1105` | Solid 组件生命周期 `onSettled()` 返回清理函数（中止在途请求） |
| （旧版未展示）探测配置 | 仅有 `config` 状态 `:37` | `ConfigPanel.tsx` 补齐 `discover.config.get`：凭据声明、环境变量、注入状态、用途与补齐指引 |

## 3. 契约引用（逐项核对，未臆造）

插件 id `discover`，方法清单来自 `kore-plugin-discover/info.json` 的 `method_capabilities`（4 个业务方法）：

| 方法 | 能力 | 入参（源码） | 结果（源码） |
| --- | --- | --- | --- |
| `discover.services` | `system:read` | `{}` 或 `{refresh:true}`（`internal/probe/runtime.go` `parseParams`） | `[]probe.Service`（`internal/probe/types.go`） |
| `discover.ports` | `system:read` | 同上 | `[]probe.ListeningPort`（`types.go`） |
| `discover.summary` | `system:read` | 同上 | `probe.Summary{ready, web_server, db, conclusion, suggestions[]}`（`summary.go` `BuildSummary`） |
| `discover.config.get` | `system:read` | `{}` | `probe.ConfigGetResult{plugin, persisted, credential_requirements[], transport, hint}`（`credentials.go`） |

- **调用形态**：`POST /api/v1/invoke/discover/discover.<method>`，方法名带域前缀（旧 `discover.js:2-3` 的硬约束；`api.ts` 只拼这一种路径）。
- **服务条目字段**：`id/name/found/bin?/client_version?/server_version?/version_source/version_hint?/config_dir?/running/running_hint?/port/source?/install_hint?`（`types.go` `Service`）。本页版本列优先服务端版本，其次客户端版本，并用小标签标出来源，**绝不用客户端版本冒充服务端版本**。
- **端口条目字段**：`{port, addr, family, listening, process|null}`；`process` 为 `null` 是「非 root 看不到别的 uid 的 socket」，界面显示「进程未识别」并解释原因。
- **缓存与 `refresh`**：插件结果缓存 30s；只有「重新探测」与错误重试传 `{refresh:true}`。本页不轮询（G-19）。
- **增强数据（跨插件只读）**：`process.ports {listeners:[{pid,name,protocol,address,port}]}`、`process.list {items:[{pid,name,rss_kib,cpu_pct,...}]}`、`process.detail {pid,elapsed_s,...}`、`container.list {containers:[{name,image,status,ports,running_for,...}]}`；任一路失败只影响对应列，主清单照常。
- **已装插件列表**：`GET /api/v1/plugins`（`internal/core/httpapi/handlers_plugins.go`）只用于「未知方法」分流，查询失败不等于未安装。

## 4. 实现要点

- **Solid 2.0 写法**：JSX 来自 `@solidjs/web`；`Show` / `For` 的函数子节点在 JSX 内读访问器；`For` 回调体不是跟踪作用域，行数据用 `createMemo`（目录页）或访问器（端口 / 关系页）读取；组件生命周期用 `onSettled` 返回清理函数；不解构 props。
- **状态与降级**：summary / services / ports / config 各自独立 `data / error`；主清单任一命中「未装 / 未启用」→ 整页可操作空态；命中「未知方法」→ `PluginGate` 分流；其它错误 → 面板内 `ErrorCallout`（白话 + 怎么办 + 重试），原始错误码折叠。
- **数据诚实性**：不编造计数（概览全由清单现算）；非 root 的进程归属限制直接说明；增强插件缺失写「没装或版本不支持」，不装作全部都有；凭据只显示名称与状态，不显示值。
- **共享件**：只从 `web/src/components` 引 `EmptyState` / `Loading` / `StatusDot`；API 只走 `web/src/api/client.ts` 的 `apiGet` / `apiPost` / `toApiError`，视图内零直接 `fetch`；标题走 `web/src/i18n` 的 `t('nav.discover')`（不新增 key）。
- **视觉与适配**：复用 `--kore-*` 令牌与 main.css 的 `.panel` / `.btn` / `.chip` / `.field-input` 等类；类名 `disc-` 前缀；断点 640，390px 单列、表格转带 `data-label` 的卡片行、表单 16px、按钮 ≥44px；状态「颜色 + 文本」双通道，表格有 `aria-label`，错误 `role=alert`。
- **生命周期**：无 `setInterval` / `setTimeout` / 全局监听器；每次探测一个 `AbortController`，视图卸载与重探测时中止旧请求，异步回调先检查 `disposed` / `aborted` 再写状态。

## 5. 未验证项（留给 verifier）

1. **构建未验证**：未跑 `pnpm -C web run build`（`tsc -b && vite build`）与 `bash scripts/frontend-check.sh`；类型只做静态核对，未跑编译器。
2. **G-28 双端证据未产出**：1440×900 / 1280×800 与 390×844 截图需 verifier 在可运行实例上补；`.agents/verify/screenshots/` 无本次截图。
3. **VM E2E 未跑**：未在 VM 里装 discover 插件点真实按钮；`process` / `container` 增强、`config.get` 凭据状态只做了源码契约核对，未用真实响应回放。
4. **分支未实测**：插件未装 / 未启用 / 旧版本「未知方法」/ 非 root 权限不足 / 存储不可用等分支按错误码与旧代码构造，未在实例上逐一触发。
5. **产品定位自评（G-28 第三问）**：① 本页解决「这台机器上谁在监听什么、属于哪个服务 / 进程 / 容器、和上次比变了什么、还该装什么插件」；② 与宝塔 / 1Panel 相比，它是**跨插件只读**的服务与端口全景，并如实解释非 root 的归属盲区、版本来源差异与本地基线对比，而不是只在自己的模块里报状态；③ 当前判定「可用（实现完成）」而非占位——是否最终可用以 verifier 的构建、双端截图与 VM E2E 为准。

## 6. 结论

discover 视图已从旧原生 JS 模块迁到 `web/src/views/discover/index.tsx` 默认导出的 SolidJS 组件，功能面按旧源码逐项对照（并补上旧版未展示的 `config.get`），契约字段按插件 `info.json`、`internal/probe` 源码与增强插件源码核对；未改共享文件、未加依赖、未跑构建。是否可合入以 verifier 的构建、双端截图与 VM E2E 结果为准。
