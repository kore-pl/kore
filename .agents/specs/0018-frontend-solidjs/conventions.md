# 0018 主壳 SolidJS 重构 · 实现约定
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：生效（ADR-0080 阶段1）· 里程碑 M5 · 适用：`kore/web/src/**` 全部迁移批次
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[FRONTEND](../../../docs/FRONTEND.md)、[inventory](./inventory.md)、[AGENTS](../../../AGENTS.md) G-03 / G-28 / G-33
> 一句话：**一个视图一个目录、一个默认导出；路由与注册表由 core-shell 维护，各批次只写自己的目录。**

## 1. 文件路径与导出约定

1. 每个视图 key 对应一个目录：`web/src/views/<key>/index.tsx`，**默认导出**一个 SolidJS 组件。
   - 组件名用 PascalCase：`sites` → `SitesView`，`db-tables` → `DbTablesView`。
   - 视图内部需要的子组件、类型、样式放在同目录（`web/src/views/<key>/`）下，不散落到别处。
2. 视图 key 取旧 `SHELL_VIEWS` 的 sub 名（小写 + 连字符），全量清单在 `web/src/views/registry.tsx` 的 `VIEW_KEYS`。
3. 每个视图文件头必须写一行来源注释：`// 此 key 对应旧模块 web/<file>.js。`
4. 文件内注释用中文；命名遵循 DSH 用户级规则：变量 / 函数 camelCase，组件 / 类型 PascalCase，常量 UPPER_SNAKE。
5. 不新增 `web/src/**` 之外的源码；不改 `web/index.html`、`vite.config.ts`、`tsconfig*.json`、`Makefile`、`web/embed.go`（构建链卡负责）。

## 2. 注册表（registry.tsx）与新增视图步骤

`web/src/views/registry.tsx` 是 key → 组件的唯一映射，由 core-shell 维护。

新增一个视图：

1. 建目录与文件：`web/src/views/<key>/index.tsx`，默认导出组件（先可用占位空态）。
2. 在 `VIEW_KEYS` 数组里加 `<key>`（保持信息架构顺序，类型 `ViewKey` 自动扩展）。
3. 在 `VIEWS` 映射里加一行显式懒加载：`<key>: lazy(() => import('./<key>/index')),`。
4. **禁止**写成 `import(\`./${key}/index\`)` 或任何变量拼接：Vite 需要可静态分析的 import，否则整棵目录被打包或构建失败。
5. 跑 `pnpm -C web run build`（含 `tsc -b`）确认类型与打包通过。

`VIEW_KEYS` 是全集清单：新增视图只加不删；删视图必须同步 `Shell.tsx` 的 `HUB_DEFS` 并说明原因。

## 3. 主壳（Shell.tsx）与路由

- hash 是唯一真源：`#/<hub>`、`#/<hub>/<sub>`、`#/<hub>/<sub>?section=<view>`。不另存内存路由栈，前进/后退由 `hashchange` 驱动。
- `HUB_DEFS` 的形状被 G-33 A6 / A5 静态解析依赖，**不要改字段名**：
  - 一级项用 `id:`（必须恰好 10 项）；
  - hub 内 tab 用 `sub:`；
  - tab 内分区用 `view:`。
- 单 tab 的 hub 不显示 tab 条（旧行为）；tab 内只有一个分区时也不显示分区条。
- 旧书签重定向表 `LEGACY_SUB` 与 inventory §1.3 一致；重定向用 `history.replaceState`，不制造「后退又被弹回」的历史回环。
- 未知一级路由渲染友好 404（保留用户输错的地址 + 返回概览 / 去搜索），不静默回概览、不白屏。
- 视图切换的资源清理交给 Solid 的 owner 生命周期：组件内用 `onSettled(() => { ...; return () => cleanup() })`；不要在模块顶层注册监听器或定时器。

## 4. 共享组件与 API 封装

- 共享组件统一从 `web/src/components` 引入：
  - `EmptyState`（空态四件套：标题 + 解释 + 主操作 + 跳转出口）
  - `Loading`（spinner / skeleton，带 `aria-busy`）
  - `ErrorState`（错误 + 「怎么办」+ 折叠错误码）
  - `Modal` / `ConfirmDialog` / `Drawer` / `Tabs` / `Table` / `Field` / `FormRow` / `StatusDot` / `Toast`
- `ToastRegion` + `useToast()` 用于操作反馈；危险操作（删除、卸载、回滚）必须走 `ConfirmDialog`。
- API 只走 `web/src/api/client.ts`：`apiGet` / `apiPost` / `apiPut` / `apiDelete` / `apiFetch` / `invoke` / `ApiError`。
  - **禁止视图内直接 `fetch`**（client.ts 内部引导 CSRF 的探测除外）。
  - 插件业务方法用 `invoke(pluginId, method, params)`，方法名是完整限定名 `<plugin-id>.<action>`（如 `file.list`、`site.status`），不要写裸动词。
  - 错误一律接 `ApiError`：`code` / `status` / `message` / `detail` / `hint` / `retryAfter` 原样保留，不吞、不改写成「未知错误」。
- 认证状态从 `web/src/store/auth.ts` 读（`authed` / `sessionReady` / `systemInfo` / `initError` / `passwordHint` / `login` / `logout` / `changePassword` 等），视图不要自己探测会话。

## 5. 错误 / 加载 / 空态规则

每个视图三种状态都要有明确出口，不允许白屏：

| 状态 | 规则 |
| --- | --- |
| 加载 | 用 `<Loading />`；超过 300ms 才用骨架，短请求不闪 skeleton；`aria-busy="true"` |
| 错误 | 用 `<ErrorState />`：白话说明 + 「怎么办」+ 重试按钮；错误码 / 原始 JSON 只进折叠区 |
| 空 | 用 `<EmptyState />`：说清「没有什么」+ 为什么空 + 一个可执行动作（按钮或跳转） |

- 错误文案要给下一步（「请检查服务是否在运行，或稍后重试」），不出现内部术语（实例 / 生命周期 / capability / revision）。
- 局部失败不拖垮整页：多个数据源各自降级，先到先显示。
- 写操作成功 / 失败都要有可见反馈（Toast 或行内状态），危险操作二次确认。
- 视图卸载必须清理：定时器、`AbortController`、SSE / `EventSource`、`window` 监听器（统一在 `onSettled` 返回的清理函数里做）。

## 6. i18n

- 从 `web/src/i18n` 引入 `t` / `locale` / `setLocale`；默认中文（`zh-CN`），英文可选，缺项自动回退中文，**绝不显示 key 名**。
- 新文案优先复用已有 key；需要新 key 时在 PR 说明里列出 `区域.语义` 命名，由 i18n 负责人加表。**视图卡不得私自改 `web/src/i18n/**`。**
- 读翻译要在 JSX 或 memo 内调用 `t(...)`（`t` 读 `locale()`，这样切语言会响应式重绘）；不要在模块顶层算成常量。
- 占位符用 `{name}`，通过 `t('key', { name })` 传参。

## 7. 主题

- 主题由 `web/src/store/theme.ts` 管理：`<html data-kore-theme="auto|light|dark" data-kore-effective="light|dark">`，localStorage 键 `kore.theme`。
- 视图**不要**自己读写 `data-kore-*` 属性或 `kore.theme`；需要切换时调 `toggleTheme()` / `setTheme()`。
- 颜色只写 `var(--kore-*)` 令牌，深浅色随 `data-kore-effective` 自动切换；禁止在视图里硬编码 hex。

## 8. CSS 复用与移动端

- 样式分层：`web/src/styles/main.css` 是令牌与共享组件样式的唯一来源；主壳布局在 `shell.css`；视图样式放各自目录（或按批次约定的样式文件）。
- 复用既有类（`.panel` / `.btn` / `.field-input` / `.kore-tabs` / `.kore-empty-state` …），不复制一份同样的按钮 / 表格 / 空态样式。
- 新类名带视图前缀（如 `.sites-*`），避免污染其它视图。
- 断点只用 CSS media query，沿用 640 / 1024；**禁止** JS 读 `window.innerWidth` / `matchMedia` 做布局分支。
- 手机（<640px）硬要求：所有可点击元素命中区 ≥44×44px（可用 `--kore-touch`）；表单控件 `font-size:16px` 防 iOS 聚焦放大；宽表转卡片或表内横向滚动，不出现整页横向滚动条；弹层 `max-height:100dvh` 并留 `env(safe-area-inset-bottom)`。
- 键盘是一等公民：可 Tab 到达、Enter/Space 激活、Esc 关闭弹层；状态同时用类 + `aria-current` / `aria-selected` 双通道表达。

## 9. 依赖与写域纪律

- **禁止新增第三方依赖**（npm 包、图标库、UI 库、图表库、日期库一律不许）。已有依赖仅 `solid-js`、`@solidjs/web`、`@solidjs/router` 与构建期工具；图表按 FRONTEND §13 用 Canvas / SVG 手写。
- 共享文件**不可私自改**：`web/src/Shell.tsx`、`web/src/views/registry.tsx`、`web/src/api/client.ts`、`web/src/store/auth.ts`、`web/src/store/theme.ts`、`web/src/components/**`、`web/src/i18n/**`、`web/src/App.tsx`、`web/src/main.tsx`。
  - 需要改共享文件时：在任务卡里说明理由与影响面，由 core-shell / 对应 owner 统一改；不要在自己的视图卡里顺手改。
  - 视图只通过公开导出使用它们，不改其内部实现。
- SolidJS 2.0 写法：JSX 来自 `@solidjs/web`；`lazy` 从 `solid-js` 导入、`Dynamic` 从 `@solidjs/web` 导入；组件级生命周期用 `onSettled` 返回清理函数；`createEffect` 是两参数形式 `(compute, apply)`。参考 `web/node_modules/.pnpm/solid-js@2.0.5/node_modules/solid-js/CHEATSHEET.md`。

## 10. 验收：G-28 与 G-33

### G-28（UI 交付双端证据，声明「完成」时必须同时给）

1. PC 截图：1440×900 或 1280×800，full-page。
2. 手机截图：390×844。
3. 产品定位自评三问：本页解决什么用户问题 / 与宝塔、1Panel 同类功能的差距 / 当前是「可用」还是「占位」。
4. 截图存 `.agents/verify/screenshots/`，命名 `<场景>-desktop-*.png` / `<场景>-mobile-*.png`；用 `file` / `identify` 核对 PNG 实际宽高，禁止同图缩放冒充双端。
5. 拿接口 200 / DOM 断言 / 设计稿替代截图同判不合格，任务记 BLOCKED 不记 PASS。

### G-33（产品可用性门禁）

- A4：用户可见字符串零内部术语（实例 / 生命周期 / capability / revision）。
- A5：每个视图必须有空状态 + 跳转出口。
- A6：一级菜单 ≤10 且 `store` / `plugins` 不并存（`plugins` 只能是商店 hub 内的 tab）。
- A7：主流程 ≤3 点击。
- 迁移完成后 `scripts/usability-check.sh` 的解析目标要从 `web/app.js` 换到 `web/src/Shell.tsx` / `registry.tsx`（TSX 正则），判据不得放宽。

## 11. 交付检查清单（每张视图卡收尾）

- [ ] `web/src/views/<key>/index.tsx` 默认导出组件，文件头有旧模块来源注释。
- [ ] registry 的 `VIEW_KEYS` 与 `VIEWS` 已登记（或复用已有登记）。
- [ ] 加载 / 错误 / 空三态齐全，空态有下一步动作。
- [ ] 无直接 `fetch`、无新增依赖、无硬编码中文以外的内部术语。
- [ ] 颜色全部走 `var(--kore-*)`；390px 无整页横向滚动，触摸目标 ≥44px。
- [ ] `pnpm -C web run build` 与 `bash scripts/frontend-check.sh` 通过（VM 内执行并留证据）。
- [ ] G-28 双端截图 + 三问自评已落 `.agents/verify/screenshots/`。
- [ ] 未改共享文件（改了就说明理由并走对应 owner）。
