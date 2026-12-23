# panel.ui.v1 · 面板 UI 契约

> 契约版本：`panel.ui.v1` · 状态：草案（随 ADR-0081 S0 交付）
> 依据：[ADR-0081](../../../docs/DECISIONS/0081-panel-ui-contract.md) §4 Q3（用户已拍板 OQ-3「桌面声明子集」）
> 适用：`kore-plugin-panel-web`、`kore-plugin-panel-desktop` 以及后续任何实现本契约的面板客户端。
> 本目录是**规范与数据**，不是前端代码，也不是插件代码（不违反 G-13）。产品源码不在此共享：Web 用 SolidJS，桌面用 Slint，两端各自实现。

## 1. 目录

```text
spec/panel-ui/v1/
├── ia.json               信息架构：10 个一级导航、45 个页面、顺序、标题键、每页 API、最小能力
├── tokens.json           设计令牌：颜色（深/浅两套）、间距、字号、行高、圆角、阴影、层级、动效
├── api-map.json          主壳（含面板托管入口）用到的 HTTP 端点：方法/路径/类型名/错误码/CSRF
├── messages/
│   ├── zh-CN.json        中文主表（键集合 == web/src/i18n/zh-CN.ts）
│   └── en-US.json        英文辅助表（同键集合；缺译为空串，运行期回退中文）
├── page-states.json      每页 loading / empty / error / denied / success 规则（统一默认 + 特例）
├── acceptance.md         每页验收清单模板（G-28 双端截图、手机会话、键盘可达）
├── unsupported.json      桌面 v1 不支持的页面 id + 原因 + Web 回退路径
├── README.md             本文件
└── validate.sh           静态校验脚本（只读，不跑项目构建）
```

## 2. 数据形状

所有 JSON 文件都带 `contract: "panel.ui.v1"` 与 `kind`。对外 schema 显式列出字段，**不使用 `object` / `any`**（G-24）。

### 2.1 `ia.json`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `capabilityLevels` | `{read,write,root: string}` | 页面最小能力的定义。`read` 只读即可；`write` 主流程含写操作（需 CSRF）；`root` 主流程需宿主 root 授权。 |
| `hubs[]` | 数组 | `{id, order, titleKey, titleFallback, tabs[]}`；`tabs[]` 为 `{id, titleKey, titleFallback}`。一级项固定 10 个（G-33 A6）。 |
| `pages[]` | 数组 | `{id, order, hub, tab, section, titleKey, titleFallback, legacySub, minCapability, apis[], notes?}`。 |
| `pages[].section` | `string \| null` | 非空时必须等于页面 id（Shell.tsx 的 `section.view` 约定）。 |
| `pages[].legacySub` | `string \| null` | 旧 hash 书签的二级名，对应 Shell.tsx `LEGACY_SUB`。 |
| `pages[].apis[]` | 数组 | `{method, path, kind, plugin, pluginCandidates, methods, source}`。`kind` ∈ `http` / `invoke` / `sse` / `static`；`plugin` 为具体插件 id 或 `null`（动态时看 `pluginCandidates`）；`methods` 是该方法族已知的插件方法名；`source` 是抽取来源文件。 |

页面 id 与 `web/src/views/registry.tsx` 的 `VIEW_KEYS` 一一对应（45 个）。顺序按 `VIEW_KEYS` 的 IA 排列。

### 2.2 `tokens.json`

键名保留 CSS 变量原名（`--kore-*`；层叠令牌为 `--z-*`）。

| 字段 | 说明 |
| --- | --- |
| `color.dark` / `color.light` | 同一键集合的两套颜色。深色基线在 `main.css:6`，浅色覆盖在 `theme.css:27`。 |
| `space` / `fontSize` / `radius` / `metrics` | 间距、字号、圆角、固定尺寸（顶栏 48 / 行高 32 / 触摸 44）。 |
| `shadow.dark` / `shadow.light` | 主题各自的阴影值。 |
| `layer` | `--z-content/card/float/drawer/modal/tip/badge` = 0/10/20/30/40/50/60。 |
| `lineHeight` / `motion` | 实测值；`token: null` 表示当前**没有**对应的 CSS 自定义属性，属于生成器候选，不是既有令牌。 |
| `notes` | 已知偏差，例如 `--kore-primary` 只在 `theme.css` 定义。 |

### 2.3 `api-map.json`

| 字段 | 说明 |
| --- | --- |
| `baseUrl` | 同源相对路径；MVP 为 `http://127.0.0.1:8787`。 |
| `csrf` | `kore_csrf` cookie + `X-Kore-CSRF` 头；豁免路径；失败固定 401 `E_UNAUTHORIZED`。 |
| `auth` | `kore_session`（HttpOnly）与 `kore_csrf`（非 HttpOnly，双提交需可读）。 |
| `errorEnvelope` | 错误体 `errorBody`：`code/message/detail` + 可选 `hint/requires_restart`。 |
| `invoke` | 插件方法固定 `POST /api/v1/invoke/{plugin}/{method}`，`method` 必须是完整限定名 `<plugin-id>.<action>`。 |
| `endpoints[]` | `{method, path, handler, requestType, responseType, errorCodes, csrf, auth, usedBy}`。类型名是 Go 侧显式结构体名，`null` 表示响应为内联结构或插件 payload。`usedBy` 是页面 id 或 `shell/*`。 |

### 2.4 `messages/*.json`

`{contract, locale, direction, fallback, source, entries}`。`entries` 是扁平的键值表；中文表是唯一必须完整的表。源码不得硬编码用户可见字符串，键集合必须是本契约的子集。

### 2.5 `page-states.json`

`defaults` 给出五态的统一规则，`specialCases[]` 用 `{pageId, state, override, reason?}` 覆盖。`appliesTo` 必须覆盖全部页面 id。

### 2.6 `unsupported.json`

`{contract, kind, platform, subsetVersion, authority, supportedPageIds, supportedActivities, reasonCatalog, unsupported[], webFallback}`。桌面 v1 支持 7 页 + 登录/服务器连接；其余 38 页逐项给 `reasons`、`reasonText` 与 `webPath`。GUI 必须显示原因与「在 Web 面板中打开」，不静默隐藏。

## 3. 生成规则（tokens → 两端代码）

```text
tokens.json ──生成器──┬──► web/src/styles/tokens.css     （:root 深色 + [data-kore-effective=light] 浅色）
                     └► panel-desktop/ui/tokens.slint   （全局属性 / 常量）
```

- **生成物禁手改**：`tokens.css` 与 `tokens.slint` 文件头必须写明 `GENERATED from spec/panel-ui/v1/tokens.json — DO NOT EDIT`。
- **单一真源**：改令牌只改 `tokens.json`，再跑生成器；CI 重新生成并与入库产物逐字节比对（或比对 sha256），不一致即失败。
- **颜色**：按主题输出两个作用域；未加载主题脚本时保持深色基线。`--kore-primary` 没有基线值，生成器必须显式写入两套值，不能依赖 `var(--kore-primary, var(--kore-info))` 的偶然回退。
- **非令牌值**：`lineHeight` / `motion` 中 `token: null` 的条目由生成器决定是否落成变量；落成时键名需在 README 变更记录里新增，不得悄悄改名。
- **命名**：CSS 变量名原样保留；Slint 侧用同名的 kebab 属性（`--kore-bg-0` → `kore-bg-0`），不做语义重命名。
- **文案**：`messages/zh-CN.json` 是主表；英文缺项必须留空并由运行期回退中文，禁止把键名显示给用户。

## 4. 版本与变更策略

- 每个文件都带 `contract: "panel.ui.v1"`；版本只在**主版本**变化时改目录（`v2/`）。
- **向后兼容的新增**（新页面、新字段、新端点、新文案键）：保持 `panel.ui.v1`，在 CHANGELOG 段落里记一条，并保证旧客户端能忽略未知字段。
- **破坏性变更**（删改页面 id、改字段语义、删令牌、改错误码、改 API 路径）：升主版本，新建 `v2/`，旧版保留。
- `unsupported.json.subsetVersion` 独立于契约版本：桌面子集扩大时只升它，并同步 ADR-0081 的 Q3 表。
- 插件仓按版本 vendor 本目录，并在 `manifest` 里返回契约版本与哈希；客户端不匹配时拒绝渲染并给「此面板需要 kore X–Y / 契约 Z」的人话。
- 改契约必须同轮更新：`acceptance.md`、`validate.sh`（若新增字段）、以及 ADR-0081 §9 同步清单指向的文档。

## 5. 校验

```bash
spec/panel-ui/v1/validate.sh
```

只读静态校验，不跑项目构建，不依赖 Go / Node，只需要 `python3`。检查项：

1. 7 个 JSON 文件可解析，`contract` 一致，无 `object` / `any` 类型逃逸；
2. 必填字段完整（逐文件逐条）；
3. `ia.json` 页面 id 唯一、45 个、全部 ⊆ `web/src/views/registry.tsx` 的 `VIEW_KEYS`；hub/tab 引用存在；order 为 1..45；
4. `messages/zh-CN.json` 键集合与 `web/src/i18n/zh-CN.ts` 完全一致，`en-US.json` 同键集合；
5. `api-map.json` 每个「方法 + 路径」都能在 `internal/core/httpapi/server.go` 与 `httpapi/*.go` 的真实 `HandleFunc` 注册中对上（路径常量会先展开）；
6. `page-states.json` 五态齐全且覆盖全部页面；`unsupported.json` 的支持/不支持集合恰好划分 45 页；
7. `acceptance.md` 含 G-28、390×844、键盘可达且页面表覆盖 45 页；`README.md` 含版本、生成物与校验约定。

退出码：`0` 全绿；`1` 有校验失败；`2` 缺 `python3`。

## 6. 抽取来源（只读核对）

| 数据 | 来源 |
| --- | --- |
| 一级导航 / tab / section / 顺序 | `web/src/Shell.tsx:92-291`（`HUB_DEFS`）、`:294-315`（`LEGACY_SUB`） |
| 45 个页面 id | `web/src/views/registry.tsx:11-57`（`VIEW_KEYS`） |
| 颜色 / 间距 / 字号 / 圆角 / 层级 | `web/src/styles/main.css:6-54`、`web/src/styles/theme.css:27-58` |
| 页面 API | `web/src/views/<page>/**` 的 `api.ts` / `use*.ts` 与字面量路径；旧模块前缀见 `.agents/specs/0018-frontend-solidjs/inventory.md` §3 |
| 文案键 | `web/src/i18n/zh-CN.ts`、`en-US.ts` |
| HTTP 路由 / handler | `internal/core/httpapi/server.go`、`handlers.go:79-165`、各 `handlers_*.go`、`handlers_logalerts.go`、`handlers_sessions.go`、`handlers_restart.go`、`plugin_assets.go` |
| CSRF / 错误归一化 | `web/src/api/client.ts:9-16,136-150,270-285`、`internal/core/httpapi/middleware.go:199-260` |
| 端点清单文档 | `docs/CORE.md` §2.4 |
| 桌面子集 | `docs/DECISIONS/0081-panel-ui-contract.md:215-232` |

## 7. 已知缺口 / 待决

- **OQ-9（桌面视觉）未决**：Slint 端是 Material 3 还是按 kore 令牌重做尚未拍板。`tokens.json` 只提供令牌事实，不裁决映射；在 OQ-9 定案前，桌面生成器只能做无损映射，不得自创视觉。
- **19 个 `nav.*` 键缺失**：`Shell.tsx` 使用了 `nav.batch`、`nav.slowquery`、`nav.health`、`nav.report`、`nav.topology`、`nav.diskAnalysis`、`nav.alert`、`nav.alertRules`、`nav.faultdrill`、`nav.logAlerts`、`nav.calendar`、`nav.macros`、`nav.networkBoundary`、`nav.certLifecycle`、`nav.webhook`、`nav.governance`、`nav.snapshot`、`nav.migrate`、`nav.configDrift`，当前靠 `titleFallback` 字面量显示。`messages` 必须与 `zh-CN.ts` 保持一致，因此契约不擅自补键；`ia.json` 同时保留 `titleKey` 与 `titleFallback`，待主壳补齐键后自然生效。
- **`theme.css` 是懒加载样式**：浅色令牌只在主题样式注入后生效；未注入时保持深色基线。
- **`en-US.ts` 有 1479 个键，`zh-CN.ts` 只有 81 个**：契约以中文主表为准，英文表只导出同键集合；8 个中文键在英文表缺失，值为空串（回退中文）。
- **图表 / 插件贡献 UI**：本契约只覆盖主壳现有 45 个页面；`panel.view.v1` 与插件贡献视图不在 v1 范围（ADR-0081 §4 Q3）。
