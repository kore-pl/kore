# 0018 · panel.ui.v1 契约目录交付报告

> 状态: 已完成（静态契约，未提交）· 里程碑: M5 · 依据 ADR-0081 §4 Q3
> 执行者: panel-contract（architect/implementer）· 写域: `spec/panel-ui/v1/**`、本文件
> 纪律: 未 commit / push；未碰运行态；未装包；未改 `web/**`、Go 代码、Makefile、scripts、ADR、LOG、BOARD、CHANGELOG。

## 1. 结论

在 `kore/spec/panel-ui/v1/` 落成 `panel.ui.v1` 契约目录（规范与数据，不是前端代码，不违反 G-13），共 9 个交付文件 + 2 个文案表。`validate.sh` 在本机实跑 **exit 0**，9 组校验全绿。

## 2. 文件清单

| 文件 | 内容 | 计数 |
| --- | --- | --- |
| `spec/panel-ui/v1/ia.json` | 10 个一级导航、24 个 tab、45 个页面、全局顺序、标题键/兜底、旧书签名、最小能力、每页 API | 45 页 / 152 条 API 引用 |
| `spec/panel-ui/v1/tokens.json` | `--kore-*` 颜色深浅两套、间距、字号、行高、圆角、阴影、`--z-*` 层级、动效 | 颜色 17×2 / 间距 5 / 字号 7 / 层级 7 / 动效 6 |
| `spec/panel-ui/v1/api-map.json` | 主壳 + 面板托管入口的 HTTP 端点：method/path/handler/请求与响应类型名/错误码/CSRF/认证/使用方 | 73 个端点 |
| `spec/panel-ui/v1/messages/zh-CN.json` | 中文主表，键集合与 `zh-CN.ts` 逐键一致 | 81 键 |
| `spec/panel-ui/v1/messages/en-US.json` | 英文辅助表，同键集合；英文缺项为空串（运行期回退中文） | 81 键（8 键缺译） |
| `spec/panel-ui/v1/page-states.json` | 五态统一默认 + 页面特例 | 5 态默认 / 12 条特例 |
| `spec/panel-ui/v1/acceptance.md` | 每页验收模板（G-28 双端截图、390×844 手机会话、键盘可达、五态、API、自评三问） | 45 行页面表 |
| `spec/panel-ui/v1/unsupported.json` | 桌面 v1 声明子集：支持页 + 不支持页 + 原因 + Web 回退 hash | 支持 7 / 不支持 38 |
| `spec/panel-ui/v1/README.md` | 契约版本、字段说明、tokens→CSS/Slint 生成约定、版本策略、校验方式、来源与已知缺口 | — |
| `spec/panel-ui/v1/validate.sh` | 静态校验脚本（只读，不跑项目构建，仅依赖 python3） | 9 组检查 |
| `.agents/specs/0018-frontend-solidjs/panel-ui-contract.md` | 本报告 | — |

## 3. 抽取来源（file:line）

| 数据 | 来源 |
| --- | --- |
| 一级导航 / tab / section / 顺序 / 旧书签 | `web/src/Shell.tsx:92-291`（`HUB_DEFS`）、`web/src/Shell.tsx:294-315`（`LEGACY_SUB`） |
| 45 个页面 id 与顺序 | `web/src/views/registry.tsx:11-57`（`VIEW_KEYS`）、`:65-111`（`VIEWS`） |
| 深色颜色 / 间距 / 字号 / 圆角 / 层级 / 固定尺寸 | `web/src/styles/main.css:6-54`（`:root`） |
| 浅色颜色覆盖 | `web/src/styles/theme.css:27-52` |
| 深色 `--kore-primary` / `color-scheme` | `web/src/styles/theme.css:55-58` |
| 正文行高 1.5 | `web/src/styles/main.css:65` |
| 动效实测值 | `web/src/styles/main.css:790,2648,2772,2778,2875`；`reduced-motion` `:616,2966` |
| 中文主表 | `web/src/i18n/zh-CN.ts:3-87` |
| 英文辅助表 | `web/src/i18n/en-US.ts` |
| 每页 API | `web/src/views/<page>/**` 的 `api.ts` / `use*.ts` / `data.ts`（见各条 `source` 字段）；旧模块前缀对照 `.agents/specs/0018-frontend-solidjs/inventory.md` §3 |
| 路由 / handler | `internal/core/httpapi/server.go:471,679-680`、`handlers.go:79-165`、`handlers_*.go`、`handlers_logalerts.go:63-68`、`handlers_sessions.go:176-180`、`handlers_restart.go:200-202`、`plugin_assets.go:30` |
| 端点清单文档 | `docs/CORE.md` §2.4 |
| CSRF / 错误归一 | `web/src/api/client.ts:9-16,136-150,270-285`、`internal/core/httpapi/middleware.go:199-260` |
| 桌面子集 | `docs/DECISIONS/0081-panel-ui-contract.md:215-232`（Q3） |

## 4. 关键口径与判断

1. **10 个一级导航**来自 `HUB_DEFS`，满足 G-33 A6（≤10）；45 个页面来自 `VIEW_KEYS`，两者是并集关系而不是同一层。
2. **最小能力**定义为 `read` / `write` / `root`：只读页 9 个（dashboard、slowquery、monitor、health、report、topology、disk-analysis、fault-drill、discover），`root` 仅 `sshguard`（root-action 流程），其余为 `write`。
3. **api-map 只收主壳真实用到的端点**：73 条全部有 `usedBy`；未用的 `GET /plugins/{id}`、`POST /plugins/{id}/root-action`、`POST /store/update`、`GET /store/jobs/{id}`、`POST /alerts/{id}/seen`、`PUT /security/tokens/{id}` 已剔除。面板托管入口 `GET /plugin-assets/{id}@{version}/{file}` 单列，使用方为 `panel-web`。
4. **类型名以 Go 侧显式结构体为准**（如 `loginRequest`、`sessionBody`、`systemInfo`、`storeInstallRequest`）；`null` 表示内联结构或插件 payload，不臆造。
5. **错误码** = handler 源码中真实出现的 `E_*` + 会话类端点统一补 `E_UNAUTHORIZED`（middleware 的 401）；登录额外补 `E_CAPTCHA_REQUIRED` / `E_CAPTCHA_INVALID` / `E_2FA_REQUIRED` / `E_2FA_INVALID`（`writeCaptchaRequired` / `write2FARequired` 出口）。
6. **CSRF**：所有非安全方法为 true，仅 `POST /auth/login`、`POST /auth/logout` 与 `GET /-/healthz` 豁免（与 `client.ts:136`、`middleware.go:199-205` 一致）。
7. **tokens.json 保留原名**：`--kore-*` 原样；层级令牌原名为 `--z-*`，不重命名。`--kore-primary` 不在 `:root`，深浅值分别来自 `theme.css:43/57`，已在 `notes` 标注。
8. **行高 / 动效没有现成令牌**：以 `token: null` 记录实测值，标明是生成器候选而非既有令牌，避免假装它们已是设计令牌。
9. **19 个 `nav.*` 键在主壳缺失**：`Shell.tsx` 引用但 `zh-CN.ts` 没有，当前靠字面量兜底。契约要求 `messages` 与 `zh-CN.ts` 一致，因此 `ia.json` 同时保留 `titleKey` 与 `titleFallback`，不擅自补键（详见 README §7）。
10. **桌面声明子集**严格对照 ADR-0081 Q3：支持登录/连接 + dashboard、plugins、store、monitor、logs、settings、health；其余 38 页逐项给原因与 `webPath`，GUI 必须给「在 Web 面板中打开」而不是静默隐藏。

## 5. 校验输出（本机实跑）

```text
$ spec/panel-ui/v1/validate.sh
[OK]   7 个 JSON 可解析且 contract=panel.ui.v1
[OK]   ia.json：10 个一级导航 / 45 页 / 152 条 API 引用 / 全部页面 id ⊆ registry VIEW_KEYS
[OK]   tokens.json：颜色 17×2 套 / 间距 5 / 字号 7 / 层级 7 / 动效 6
[OK]   api-map.json：73 个端点，73/73 方法+路径可在 server.go + httpapi/*.go 的真实注册中对上
[OK]   messages：81 个键与 web/src/i18n/zh-CN.ts 完全一致（en-US 同键集合）
[OK]   page-states.json：五态默认 + 12 条页面特例，覆盖 45 页
[OK]   unsupported.json：桌面支持 7 页 / 不支持 38 页（有原因 + Web 回退链接）
[OK]   acceptance.md：45 页清单模板，含 G-28 双端截图 / 手机会话 / 键盘可达
[OK]   README.md：契约版本 / 字段 / 生成规则 / 版本策略 / 校验方式

[OK] panel.ui.v1 契约校验全部通过
exit=0
```

说明：这是**静态 JSON 校验**，不是项目构建，可在宿主执行；`validate.sh` 只读文件、不联网、不写文件。

## 6. 未定项 / 已知缺口

- **OQ-9（桌面视觉）未决**：Slint 端用 Material 3 还是按 kore 令牌重做尚未拍板；`tokens.json` 只记录令牌事实，不做视觉映射裁决。
- **`theme.css` 是懒加载样式**：浅色令牌只在主题样式注入后生效，未注入时保持深色基线。
- **19 个 `nav.*` 文案键缺失**：需主壳后续在 `zh-CN.ts` 补齐；补齐后 `ia.json` 的 `titleKey` 自动生效，无需改契约。
- **英文表不完整**：`zh-CN.ts` 81 键中有 8 键在 `en-US.ts` 缺失，契约里为空串并回退中文。
- **插件方法参数/schema**：`ia.json` 只记录方法名与路径，参数对象由各插件 `info.json` 声明，不在本契约展开。
- **`panel.view.v1`（插件向面板贡献视图）**：v1 明确不做，另立 ADR。
- **生成器**：README 定义了 `tokens.json → tokens.css / tokens.slint` 的约定，实际生成器与 CI 哈希比对属后续实现（本任务只交付契约与校验脚本）。
