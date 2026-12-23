> 状态: draft · 归属: architect · 更新: 2026-12-23 · 里程碑: M0
> 2026-12-23 注：旧原生 JS（`web/*.js`、`web/i18n/*.js`、旧 `web/*.css`）已在 ADR-0080 阶段1 收尾时删除；下文涉及它们的路径与行号是历史引用，当前实现见 `web/src/**`（SolidJS + Vite）。

# kore 前端架构（FRONTEND）

主壳前端是 kore 的操作面，不是 kore 的门面。本文件定义信息架构、布局与设计令牌、插件前端契约、性能与可访问性底线；安全边界见 [SECURITY.md](./SECURITY.md)，框架选型理由见 [ADR-0006](./DECISIONS/0006-vue-embed-single-binary.md)。

## 1. 设计立场

一句话立论：**在最短路径上完成操作，优先于任何观感收益。**

由此推出四条硬约束，违反即返工：

1. **一屏原则**：一个操作所需的输入与确认在同一屏完成；不允许"列表 → 详情 → 再点编辑"的两跳往返。
2. **视觉预算只花在两件事**：状态可读、危险可辨。颜色只用于语义、状态点、焦点环，不做装饰。
3. **键盘是一等公民**：可操作元素可 Tab 到达、可 Enter/Space 激活、弹层可 Esc 关闭。
4. **默认高密度**：默认暗色、表格 32px 行高、正文 13px。大留白属于官网，不属于控制台。

## 2. 信息架构

### 2.1 路由树

```text
/                              Root（无壳）
├── /login                     LoginView     会话缺失/过期时的唯一可达页
└── (Layout 壳：顶栏 48px + 侧栏 220/48px + 内容区)
    ├── /                      重定向 → /plugins
    ├── /plugins               PluginListView
    ├── /plugins/:id           PluginDetailView
    ├── /system                SystemView
    └── /settings              SettingsView
    └── /p/<pluginId>/*        插件自有路由（运行时注册，前缀不可越界）
```

路由守卫：无有效会话 → 只放行 `/login`；有会话访问 `/login` → 重定向 `/plugins`。插件路由统一挂在 `/p/<pluginId>/` 前缀下，前缀与 `pluginId` 不符的注册请求被拒绝（见 4.5）。

### 2.2 页面清单

| 页面 | 作用 | 核心操作 | 数据来源 API |
| --- | --- | --- | --- |
| `/login` | 首启或会话过期时输入口令 | 提交口令、显示错误码与限速剩余次数 | `POST /api/v1/auth/login` |
| `/plugins` | 插件总览与生命周期 | 上传安装、启用、禁用、升级、卸载、进入详情 | `GET /api/v1/plugins`、`POST /api/v1/plugins`、`POST /api/v1/plugins/{id}/enable`、`POST /api/v1/plugins/{id}/disable`、`POST /api/v1/plugins/{id}/upgrade`、`DELETE /api/v1/plugins/{id}` |
| `/plugins/:id` | 单插件详情与调用 | 看 info/resources/triggers、改插件配置、调业务方法、看日志尾部 | `GET /api/v1/plugins`、`POST /api/v1/invoke/{plugin}/{method}` |
| `/system` | 主壳与宿主态势 | 看版本/RSS/磁盘/插件进程、复制诊断包 | `GET /api/v1/system/info`、`GET /api/v1/events` |
| `/settings` | 主壳设置 | 会话信息、日志级别、导出配置、登出 | `GET /api/v1/auth/session`、`GET /api/v1/system/info`、`POST /api/v1/auth/logout` |

**业务方法调用形态（硬约束）**：插件业务方法一律走 `POST /api/v1/invoke/<plugin-id>/<method>`，其中 `method` 必须是完整限定名 `<plugin-id>.<action>`——例如 `POST /api/v1/invoke/db-mysql/db-mysql.instances`，**不得**写成裸动词 `POST /api/v1/invoke/db-mysql/instances`。内核按 [PLUGIN-PROTOCOL](PLUGIN-PROTOCOL.md) §7.2 把 `method` 原样转发、不做方法名改写，裸动词只有插件自己保留的兼容层才认；插件一旦收紧命名（如 `db-mysql` 只认 `db-mysql.` 前缀），裸动词立即变成 `E_NOTFOUND 未知方法`。因此每个视图模块的文件头注释都要写明本条调用形态，方法段一律带域前缀（`file.list`、`site.status`、`db-mysql.query` 等）。

**补充（2026-11-23 真机实测）**：已收紧命名的插件不保留裸动词兼容层，裸方法名直接 404 `E_NOTFOUND 未知方法`；前端视图、脚本与插件桥一律写死完整限定名，不做裸名回退或前缀猜测（契约原文见 [PLUGIN-PROTOCOL](PLUGIN-PROTOCOL.md) §7.2.1）。

`GET /-/healthz` 不进入前端路由，只给探针与 `curl` 用。

## 3. 布局规范

- **顶栏 48px 固定**：左为产品名与当前页标题，右为连接状态点（`GET /api/v1/events` SSE 心跳）、全局搜索、告警铃铛与「设置」图标入口。**退出登录不在顶栏**（C10：一级位置只放高频可逆操作，退出不可逆）：全站唯一入口在「设置 → 账户与安全」，红字 + 确认弹层「确定退出 Kore 控制台？」——顶栏设置入口 → 账户与安全 → 退出，2 次点击可达。
- **侧栏**：展开 220px、折叠 48px，折叠状态存 `localStorage['kore.sidebar']`；只放插件菜单与管理入口，不做多级嵌套（深度上限 2 级：分组 → 项）。
- **内容区**：自适应剩余宽度，最小 960px；低于 960px 时侧栏强制折叠，不出现横向滚动条（表格内部横向滚动）。
- **滚动策略**：顶栏与侧栏 `position: sticky` 各自独立滚动；内容区是唯一主滚动容器，禁止 `body` 滚动。表格头 sticky，冻结在内容区顶部下方 0px。
- **密度**：行高 32px、表头 36px、区块间距 16px；表单控件高 28px，紧凑模式 24px。

### 3.1 响应式与手机适配（裁决41）

主壳 UI 必须响应式适配手机 / 平板 / 桌面，插件 iframe UI 同样适配；这是硬需求，不是渐进增强项。

- **viewport**：`index.html` 的 `<meta name="viewport">` 必须含 `width=device-width, initial-scale=1`；缺失或写成固定宽度即返工。
- **断点**：只用 CSS media query，三段——`640px` 以下手机、`640px–1024px` 平板、`1024px` 以上桌面；断点值集中在 `style.css` 定义，禁止散落硬编码。
- **禁 JS 探测**：禁止用 `window.innerWidth` / `matchMedia` 等做布局分支（屏幕尺寸判断一律 CSS 负责）；JS 不得因视口宽度切换 DOM 结构或重载组件。
- **触摸目标**：所有可点击元素（按钮、图标、表格操作、表单控件、侧栏项）在触摸视口下命中区 ≥ 44×44 px；视觉尺寸可小于 44px，命中区不得缩小。
- **布局降级**：手机下侧栏折叠为抽屉 / 底部入口，顶栏保留连接状态点与用户菜单；表格改卡片或表内横向滚动，不出现整页横向滚动条（延续 §3 内容区纪律）。
- **插件 iframe**：子帧按自身视口自适应，响应式样式由插件自带；主壳经 postMessage 桥**只传视口元数据**（如宽度档位），不代管子帧布局、不强制尺寸、不注入样式。iframe 容器随主壳断点伸缩，裁决40 的独立 origin / sandbox / 桥校验约束不变。
- **预算不放宽**：移动端首屏 gzip 仍 ≤ 300 KiB（§7），不因适配引入框架、UI 库或额外依赖；断点与触摸规则只用原生 CSS 实现，零框架不变。
- **落地细节（2026-11-25 手机专项，web/style.css 末尾「手机体验专项」段；390×844 实测）**：① 手机顶栏隐藏两个纯桌面入口（`#kore-shortcut-trigger` 快捷键、`#kore-help-trigger` 帮助——后者的三项在手机上分别由 tab bar / 搜索 / 「更多」直达），其余动作（搜索 / 提醒 / 状态灯 / 设置 / 主题 / 新手引导）一屏内可达；改前内容宽 474px 挤在 366px 容器里，末两个被推到屏幕外且手机无滚动条提示。② 二级 tab 条 <640px 换行（改前安全 8 个 tab 共 570px，只有前 5 个可见，当前 tab 可能在视口外）。③ 表单控件 `font-size: 16px`——iOS Safari 对 <16px 控件聚焦会放大整页，键盘弹起后提交按钮出视口。④ 弹层顶部对齐 + `max-height: 100dvh` + 底部 `env(safe-area-inset-bottom)`。⑤ 视图内按钮统一 ≥44×44 命中区（叠类名压过各视图注入的 28–32px）。⑥ 宽表转卡片并补 `data-label` 列名：Redis 键列表与运行环境四张表；进程表**刻意不转卡片**（100+ 行会撑成超长单页），继续「隐藏次要列 + 点行进抽屉」的 C 方案。

## 4. 插件前端契约

**安全边界（ADR-0040 取代裁决40）**：v1.0 的**现行**边界是**主壳 realm + 主壳 API 鉴权**——插件 UI 就是主壳内的懒加载视图（`web/<id>.js`），与主壳同 realm，所有动作走主壳会话（`HttpOnly` cookie）+ CSRF 双提交 + `Origin` 校验（[SECURITY](./SECURITY.md) §4），不额外开第二条信任通道。**独立站点 origin 的 iframe + postMessage 桥是未来方案**（[ADR-0040](./DECISIONS/0040-plugin-ui-distribution.md) §2.1「v1.0 前不补」/ §2.4「保留为未来方案并标注未实现」），**v1.0 前不实现**：`kore_csrf` 仍为**非 `HttpOnly`**（双提交要求前端可读）。**ADR-0081 S1 起**，`/plugin-assets/` 只有一条窄口径的静态托管路由（`GET /plugin-assets/{id}@{version}/{file}`，仅对配置 `panel.web_plugin_ids` 显式允许的面板插件、需会话、单段文件名 + 后缀白名单、带版本 immutable；见 §4.7 与 §9），它**不是** iframe 分发链：桥、独立 origin、`web.menus` 注册都仍未实现。下面 4.1 / 4.2 的 iframe 分发链与 `web/` 段字段仍属该未来方案，按 ADR-0040 §2 保留标注、**不得据此建链**；管理 API 永不对任何桥（现在或未来）开放。**服务端根因单列**：管理端点（如 `/api/v1/plugins/{id}/enable`，`middleware.go:24-25` 只查 session+CSRF）缺"按目标操作做 capability 校验"，列为 M4 待办独立修补，视图隔离只是兜底，不由本方案代替。

**首屏纪律**：首屏只加载主壳三件套，插件 UI 按需懒加载（未来方案下才是按需入 iframe），`d(首屏)/d(插件数)=0`——装 100 个插件首屏体积不变。`kore` 的 `go:embed` 只含主壳前端，不含任何插件资产；插件前端永不进主二进制。

### 4.1 清单来源

插件前端不设第二份清单文件：**直接取插件包内 `info.json` 的 `web` 段**（`info.json` 是包内唯一清单，见地基契约）。不引入独立 `plugin.json` 的理由：两份清单必然漂移，且安装校验只需一处真源。

### 4.2 `web` 段字段

| 字段 | 类型 | 必填 | 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `entry` | string | 是 | 相对包根、以 `.js` 结尾、不含 `..` | ES module 入口，产物须为单入口多 chunk |
| `styles` | string[] | 否 | ≤ 5 项、合计 ≤ 200 KiB | 由 iframe 文档自行加载，主壳不注入样式 |
| `menus` | object[] | 否 | ≤ 8 项、`path` 必须落在 `/p/<id>/` 下 | 侧栏入口，字段 `id`/`label`/`path`/`order`/`icon?` |
| `routes` | object[] | 否 | `path` 必须以 `/p/<id>/` 为前缀 | 仅用于启用时的前缀冲突预检；真实路由由子帧内部管理 |

`web/` 产物结构：

```text
web/
├── index.html     iframe 文档入口，自行加载 entry 与样式
├── index.js       entry，ES module（构建后文件名带 content hash 亦可）
├── index.css      styles 指向的文件，可选
└── chunks/*.js    entry 内部的相对 import，按 URL 解析，不需要清单声明
```

**来源与托管链路**：插件前端在 `kore-plugin-<id>` 仓库内用任意栈（Vite 或其它）构建 → 产物以 `web/` 进包 → 安装时落到 `/var/lib/kore/plugins/<id>/<version>/web/` → 由 kore 以带版本的 `/plugin-assets/<id>@<ver>/` 路径托管（版本化是清缓存与隔离的基础）。**托管是显式可选项**（ADR-0081 Q2）：只有插件 id 写进 `panel.web_plugin_ids`（默认空）时才开放该路径，且需登录会话。**kore 的 `go:embed` 只含主壳前端，不含任何插件资产**：插件前端永不进主二进制，M2 不得以"省事"为由把插件前端打进 kore。

### 4.2.1 实施现状：插件 UI = 主壳视图（ADR-0040 增补，2026-11-23）

上面 4.1/4.2 的 iframe + `/plugin-assets/` 是**未来方案，当前未实现**，不要按它去建链。2026-11-23 核实（证据 `.agents/verify/plugin-ui-delivery.md` @ `53694c2`）：

- 24 个插件仓 dist 里 `web/` 命中 **0**（打包规则只列 `info.json` + `bin/<id>` + `SHA256SUMS`，见 `kore-plugin-backup/Makefile:19`）；
- 内核**没有** iframe 分发链（`handlers.go:57-64` 的 `routes()` 无该前缀），`web/app.js:925` 的 `frame.src` 指向不存在的路径；`httpapi/types.go:15-17` 的 `Entry`/`Styles` 无人消费；**2026-12-23（ADR-0081 S1）起**只补了一条窄口径静态托管路由 `GET /plugin-assets/{id}@{version}/{file}`（显式允许列表 + 会话 + 后缀白名单，见 §4.7），桥与独立 origin 仍不存在；
- 没有任何「插件 iframe 加载成功」的运行证据。

**裁决**（ADR-0040）：v1.0 前不补这条链；**插件 UI = 主壳视图**——所有插件界面在 `kore/web/<id>.js` 实现，走主壳导航/权限/响应式；插件仓 `web/` 标记「未启用、勿新增」。复审条件见 [ADR-0040](DECISIONS/0040-plugin-ui-distribution.md) §3。

### 4.3 桥接口（window.kore.invoke）

子帧里由主壳提供的几十行 RPC shim 暴露唯一入口 `window.kore.invoke`；插件**只调这个入口**，不接触主壳 cookie / csrf / DOM。管理端点永不对桥开放。

```ts
// 子帧侧（插件调用）
declare global {
  interface Window {
    kore: {
      invoke: (method: string, params?: unknown) => Promise<unknown>
      onEvent: (topic: string, fn: (payload: unknown) => void) => () => void
    }
  }
}
```

桥协议用 postMessage 承载，`req_id` 回投一一对应；请求字段显式定形，禁止 `object` / `any`（G-24）：

```ts
interface KoreBridgeRequest {
  kind: 'kore.invoke'
  req_id: string
  method: string
  params_json: string   // 受控载荷，按插件声明的 schema 校验
}
interface KoreBridgeResponse {
  kind: 'kore.result'
  req_id: string
  ok: boolean
  result_json?: string
  error?: { code: string; message: string }
}
```

> 口径注记：桥实现兼容 `type`/`reqId`/`params` 旧字段，新代码统一用 `kind`/`req_id`/`params_json`（`kore.invoke` / `kore.result`）。

### 4.4 注册时序

```text
安装完成 ──► POST /api/v1/plugins/{id}/enable
                  │
                  ▼
       supervisor 拉起进程 → kore.hello 返回 methods → 标记 ready
                  │
                  ▼
       主壳 GET /plugin-assets/<id>@<ver>/info.json 读 web 段
                  │
                  ▼
       主壳入 iframe（独立站点 origin、非仅跨端口，sandbox 限权）
                  │
                  ▼
       子帧加载 /plugin-assets/<id>@<ver>/<entry>，注入几十行 RPC shim
                  │
                  ▼
       前缀校验 → 子帧内部渲染 → 侧栏菜单由主壳按 web.menus 注册
                  │
                  ▼
       侧栏出现菜单；失败则整个插件 UI 置为 degraded（4.6）
```

主壳收到子帧消息时**必须**校验 `event.origin`（等于插件 asset 的独立 origin）与 `event.source`（等于该 iframe 的 `contentWindow`），两者任一不符即丢弃；随后按该插件 `granted_capabilities` 限权，管理 API 类 method 一律拒绝、不进桥。

### 4.5 卸载与热替换

1. asset 路径恒带版本 `/plugin-assets/<id>@<ver>/`；升级后 `<ver>` 变化 → 新 iframe 加载新路径，无模块缓存残留问题。
2. 卸载顺序固定：通知子帧 `teardown` → 移除 iframe 节点 → 菜单注销 → 清空该插件的桥 `req_id` 映射与 source 引用。不保留闭包，旧文档才能被 GC。
3. 禁止把插件前端 `import` 进主壳 bundle：插件运行时安装，静态收集会把集合固化在构建期并让插件进入主壳 realm（越权）。
4. 热替换 = 卸载旧版本 iframe + 按新 `<ver>` 重新走 4.4；替换过程中该插件菜单置灰，不允许并发二次触发。
5. 子帧内部组件不允许引用主壳内部模块路径——不同 realm，跨包引用一律失败。

### 4.6 失败隔离

iframe 加载、桥握手、前缀校验、子帧渲染全部包在 `try/catch` 内：

- 失败仅影响该插件：菜单隐藏、iframe 移除、详情页展示错误摘要（错误类型 + 发生阶段 + 时间戳，栈截断 8 KiB）。
- 主壳不因此白屏；SSE 通道与其余插件保持可用。
- 连续 2 次启用失败写入审计事件 `plugin.ui_load_failed`，并在 `/plugins` 行内标红。

### 4.7 静态资源路径

插件前端资产由主壳托管在带版本的 `/plugin-assets/<id>@<ver>/*`（鉴权后，但**不把管理 API 挂在该前缀下**）。**已实现的口径（ADR-0081 S1）**：`GET /plugin-assets/{id}@{version}/{file}` 只对 `panel.web_plugin_ids` 显式允许的面板插件开放，需登录会话（未登录 401）；`{id}`、`{version}`（MAJOR.MINOR.PATCH）与 `{file}` 各为单段净名，`{file}` 后缀沿用主壳 `/assets/` 白名单（`.js` / `.css` / `.html`），其余返回 404。带版本的路径统一 `Cache-Control: public, max-age=31536000, immutable`；无版本路径返回 404，不提供 `no-cache` 的无版本入口。**未来方案**（仍属 §4.2.1 的未实现链）：更宽的 `Content-Type` 集合（`svg`/`png`/`woff2`/`json` 等）与 iframe 目标 origin 必须与主站点不同站、子帧不继承主域 cookie。

**并存入口（ADR-0081 S3）**：主壳与面板是两种并存的 UI，不替换。主壳顶栏在 `GET /api/v1/system/info` 的 `panel.entry_url` 非空时显示「面板」入口（图标 + `aria-label` + tooltip，`target="_blank"` 打开该 URL）；为空时不渲染按钮（不是禁用占位）。入口按 `panel.web_plugin_ids` 顺序选择，前端不硬编码插件名。`panel.default_entry=panel` 时 `GET /` 在「入口可用 + 已登录」下 302 到面板，否则 200 回主壳并在页面显示回退提示；未安装 / 未启用 / 未允许都不 404、不白屏。该配置是冷字段（SIGHUP 不热更）。

### 4.8 面板前端：主壳与双端面板并存（ADR-0081）

**现状（2026-12-23）**：主壳（`web/src/**`，SolidJS + Vite + pnpm）继续是默认 UI，不因面板出现而删除。两个面板是独立的 L3 协议插件仓，前端形态不同：

| 面板 | 仓库 | 前端形态 | 入口 / 运行 |
| --- | --- | --- | --- |
| Web 面板 | `kore-plugin-panel-web` | SolidJS + Vite（UI 从主壳 `web/src` 抽取，不是第二套框架） | 插件包 `web/` 资产 → 内核 `/plugin-assets/<id>@<ver>/` 受限托管 → 浏览器（同一用户会话）；主壳顶栏「面板」入口 |
| 桌面面板 | `kore-plugin-panel-desktop` | Rust + Slint（Slint 官方 Material 3 组件库），桌面 v1 子集 | L3 插件提供契约 / 令牌 / 文案 / `client.info`；Slint GUI 在用户会话运行、由用户启动（OQ-13 拍板 A+B：应用菜单 / 托盘启动，并注册 `kore-panel://` URL scheme 供拉起），直接调用 `/api/v1/*` |

- **并存不是替换**（ADR-0081 OQ-2）：`panel.default_entry` 默认 `shell`，改 `panel` 只影响 `GET /` 的 302 分支；`/plugin-assets/` 仅对 `panel.web_plugin_ids` 显式允许的插件开放；面板未安装 / 未启用时主壳入口隐藏，主壳照常可用。
- **契约共享、源码分离**：两端共享 `panel.ui.v1`（信息架构 / 设计令牌 / API 映射 / 文案键 / 页面状态），不共享组件源码——SolidJS TSX 与 Slint DSL 没有可共享的运行时。
- **交付状态**：两仓本地已建并完成实现，`panel-web` 已有本地打包产物，**均未进索引、未发版**；ADR-0081 为 proposed（OQ-1/2/3/13 已拍板，其余待确认）。索引（S5）、打包发版与 G-28 双端截图是后续步骤。

## 5. 设计令牌

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--kore-bg-0` | `#0D1117` | 应用最底层 |
| `--kore-bg-1` | `#161B22` | 顶栏、侧栏、表格底 |
| `--kore-bg-2` | `#1C2128` | 悬浮、选中、输入框 |
| `--kore-text-1` | `#E6EDF3` | 主文本 |
| `--kore-text-2` | `#9DA7B3` | 次文本、表头 |
| `--kore-text-3` | `#7D8590` | 辅助说明、占位符 |
| `--kore-success` | `#3FB950` | 运行中、成功 |
| `--kore-warning` | `#D29922` | 降级、待处理 |
| `--kore-danger` | `#F85149` | 失败、危险操作 |
| `--kore-info` | `#58A6FF` | 链接、信息提示 |
| `--kore-border-1` | `#30363D` | 分隔线、表格线、控件边框 |
| `--kore-border-2` | `#21262D` | 弱分隔（区块之间） |

对比度（WCAG 2.1 相对亮度计算）：`text-1` on `bg-0` ≈ 15.2:1，`text-2` on `bg-1` ≈ 7.0:1，`text-3` on `bg-1` ≈ 4.6:1，四个语义色 on `bg-0` 均 ≥ 5:1。

尺度：

| 维度 | 取值 | 约束 |
| --- | --- | --- |
| 间距 | 4 / 8 / 12 / 16 / 24 px | 4px 基线；禁止 5、7、10、18 等非基线值 |
| 字号 | 令牌 `--kore-font-12/13/14/15/16/20/32`（12/13/14/15/16/20/32 px） | 12 仅限 Caption（标签/时间戳/单位/列名）；正文 13；数值与控件 14+；15 区块/卡片标题（H2）；16 辅助强调；20 页面标题（H1）；32 Display 单页核心数字（每页 ≤4）；禁止裸写字号，统一走令牌 |
| 层叠 | 令牌 `--z-content/card/float/drawer/modal/tip/badge` = 0/10/20/30/40/50/60 | 角标父容器 `overflow` 必须 `visible` 或预留 ≥6px 溢出空间；角标层永远最高（60） |
| 行高 | 正文 1.5；标题 1.2；表格行 32px | 表格单元格内文本单行截断 + `title` 提示 |
| 圆角 | 控件 4px；容器 6px；表格与分隔区 0 | 不允许 > 6px，禁止胶囊按钮 |
| 阴影 | 至多 1 级：`0 4px 12px rgba(0,0,0,.4)` | 仅用于浮层，静态区块不用阴影 |

## 6. 反样板红线

1. 禁止大卡片堆叠：同屏内容区最多 2 个容器级区块，其余用表格与分隔线。
2. 禁止渐变按钮、渐变文字、玻璃拟态。
3. 禁止入场动画 > 150ms；禁止错峰 stagger 超过 3 级；`prefers-reduced-motion` 下动画归零。
4. 禁止径向装饰、光晕、背景网格、装饰性插画。
5. 禁止全屏 loading 遮罩：用按钮内联 loading 或行内骨架，超 300ms 才出骨架。
6. 表格必须键盘可达：Tab 进入、方向键移行、Enter 打开详情、`/` 聚焦搜索框。
7. 禁止自动轮播、公告浮层、引导气泡；帮助走文档链接。
8. 禁止自造图标：只用 `unplugin-icons` 的线性图标，尺寸 16/20px，禁用 emoji 作功能图标。
9. 禁止把状态只靠颜色表达：状态点 + 文本，二者必须同时出现。
10. 禁止用 `...` 菜单藏关键操作：主操作平铺在行内，危险操作可收起但需二次确认。
11. 禁止硬编码色值与间距：必须引用令牌变量，`style` 内出现 `#` 十六进制值即违规。
12. 禁止骨架屏滥用：首屏与列表首次加载可用，切换筛选不重放骨架。
13. 禁止 KPI 磁贴超过 4 个，且每个必须可下钻，否则改成文本行。

## 7. 性能预算与手段

| 指标 | 预算 | 手段 |
| --- | --- | --- |
| 首屏 JS + CSS（gzip） | ≤ 300 KiB | 路由级 `() => import()` code split；登录页独立 chunk |
| i18n 骨架（gzip） | ≤ 3 KiB（旧原生 JS 架构的独立预算；SolidJS 单 bundle 下并入首屏总预算，ADR-0080） | 旧架构 `i18n.js` + `i18n-zh-CN.js` 同批进首屏；`en-US` 切语言时才注入（ADR-0021）。Vite 构建把语言包编进 `index.js`，无独立文件可计量 |
| Element Plus | 按需 | `unplugin-vue-components` + `unplugin-auto-import`，禁整库 `import ElementPlus` |
| 图标 | 逐图标编译 | `unplugin-icons` + `@iconify-json/lucide`，禁止运行时拉取图标集 |
| CSS | 原子化 | UnoCSS preset-wind，禁止引入完整 UI 框架样式包 |
| 状态管理 | 无 | composables + `provide/inject`，不引 Pinia |
| 首屏请求数 | ≤ 3 | 静态资源合并出 1 CSS + 1 JS + 1 字体，字体 `font-display: swap` |
| 图表（首选 ECharts5，可等效替代） | **不进首屏**（`d(首屏)/d(图表数)=0`） | 任何图表实现都必须懒加载；首选默认方案为按需 ESM + vendor chunk（`charts.js` + `charts-echarts.js`）；判据见 §13 / [ADR-0027](./DECISIONS/0027-echarts-chart-standard.md) |

预算自检（构建后执行，数值为 gzip 后字节数之和）：

```bash
gzip -9 -c web/dist/index.js | wc -c   # 单文件口径
for f in web/dist/index.html web/dist/index.js web/dist/index.css; do gzip -9 -c "$f"; done | wc -c  # 合计口径
```

合计口径 ≤ 307200 字节为通过（`scripts/frontend-check.sh` 卡的就是这条）。旧原生 JS 架构的 i18n 两文件另有 3072 字节独立硬预算；SolidJS 单 bundle 把语言包编进 `index.js`，该独立预算并入总预算（ADR-0080）。超预算优先删依赖与路由，不删可访问性。

## 8. 开发工作流

- `vite dev` 起在 `127.0.0.1:5173`，`server.proxy` 把 `/api` 与 `/plugin-assets` 反代到 `http://127.0.0.1:8787`（主壳的可选 HTTP 监听）。
- 主壳只开 UDS 时，开发期用 `KORE_HTTP_ADDR=127.0.0.1:8787` 启动 `kored`，仅监听回环。
- **mock 策略**：`web/mock/` 下按 URL 命名存放 JSON（如 `plugins.get.json`），vite 插件按 `import.meta.env.DEV` 分支挂中间件；生产构建时该分支被 tree-shake，mock 不进产物。
- **类型来源**：API 与帧类型以 `pkg/pluginapi` 的 Go 类型为唯一真源。M1 起用 `tygo` 生成 `web/src/types/pluginapi.d.ts`，生成物入库，禁止手改；前端不从后端复制类型。
- 提交前本地门禁：`pnpm -C web build`（`tsc -b && vite build`，含类型检查）、`make frontend`（预算自检）。
- **M2 已落地 `web/` 壳**：当前主壳前端为零依赖静态产物，**首屏六件套**（`index.html` / `style.css` / `app.js` / `shell.js` / `i18n.js` / `i18n-zh-CN.js`）+ **二十二个按需视图模块**（`store.js` / `files.js` / `sites.js` / `tasks.js` / `monitor.js` / `settings.js` / `terminal.js` / `db.js` / `logs.js` / `process.js` / `ssl.js` / `backups.js` / `redis.js` / `firewall.js` / `waf.js` / `dns.js` / `sshguard.js` / `runtimes.js` / `integrity.js` / `container.js` / `appdeploy.js` / `discover.js`），`make frontend` 打包三十七个文件到 `web/dist` 并由 `scripts/frontend-check.sh` 按 §7 口径卡首屏六件套 gzip ≤ 300 KiB 与 i18n 增量 ≤ 3 KiB；`i18n/en-US.js` 拍平为 `i18n-en-US.js`，只在切英文时注入；另有八个按需子模块：`files-l2.js`（文件上传/下载/压缩/解压/改权限/移动）、`site-edit.js`（SSL/伪静态/反代/重定向/默认文档）、`config-panel.js`（日志/备份页「设置」打开的通用插件配置面板，见 [PLUGIN-CONFIG.md](./PLUGIN-CONFIG.md)）、`db-l2.js`（数据库页的建库/删库/建用户/授权/导入导出，首次写操作或展开「用户与授权」时注入）、`monitor-cards.js`（监控页的卡片/面板/表格渲染构件，进入监控视图时才注入）、`search.js`（全局搜索命令面板：**跨 11 源**——站点/文件/数据库（库名+表名）/容器/进程/端口/日志/页面/已装插件/商店/操作，逐源 idle→loading→ok/err 降级、前缀限定 `site:/file:/db:/ctr:/proc:/port:/log:/page:/plugin:/store:/act:`、Ctrl/Cmd+K 开合，顶栏入口或首次唤起时注入）、`alerts.js`（顶栏铃铛的告警中心：首屏后懒探测一次、点铃铛才注入；四类来源本地聚合，不落库）、`audit.js`（设置页「操作审计」tab，首次切到该 tab 时注入；列表/筛选/分页）与 `plugins-view.js`（「软件商店 → 插件管理」tab 的已装插件管理视图：插件表 / 单条升级 / 卸载 / 一键全部升级 / invoke ping 探测 / 插件 UI 桥，**从 `app.js` 整体抽出**，首次进该 tab 才注入；`app.js` 只留 `residentText` / `humanWarnings` / `pluginCounts` 三个首屏要用的计数与文案函数，主壳能力经 `window.KoreCtx` 复用，不复制第二套）。上表 Vue/UnoCSS 工具链为后续迭代目标，非当前产物形态。
- **视图清单**：概览（`app.js`）——按 DESIGN-SYSTEM C4 卡片结构重排（DESIGN-AUDIT P0-3）：顶部四张指标卡（CPU / 内存 / 磁盘 / 负载，32px Display 大数字 + 迷你进度条 + 状态点 chip，`role=progressbar`；数据取 `monitor.system`，插件不可用时降级 `/api/v1/system/metrics` 并显式标注）、中段「服务」（站点数 / 证书数 / 数据库检测，`site.list` / `ssl.list` / `discover.services`，插件缺席显示「未启用」不编 0）与「插件」（已装 / 运行 / 空闲 / 已停用 / 异常 + 常驻槽位与 lazy 配额，口径与 `pluginCounts` 同一本账）两张状态卡、底部告警摘要（最近 3 条：audit denied 激增 / 高危拒绝、插件 failed / 反复重启、槽位满、降级告警，阈值与 `alerts.js` 同一本账；「查看全部」懒加载 `alerts.js` 打开告警中心）、剩余键值（版本 / 平台 / cgroup / 重启计数）折叠进「系统信息」`<details>`；样式随视图注入（`ensureAppCss`，`--kore-font-32` Display 档由 style.css 令牌表提供）。软件商店（`store.js`）、已装插件（`plugins-view.js`，随「软件商店」hub 的第二个 tab 懒加载，与 `store.js` 同一 hub 同一口径）——商店卡片与已装插件行按索引版本呈现四态（未安装 / 已安装最新 / 可升级 `v旧 → v新` / 索引未收录），提供单个升级与「一键全部升级」汇总条（进度 N/M、失败列出）；升级走 `store/install {force:true}` 并保留配置与启用状态；**安装成功后默认自动启用**（失败时卡片就地显示原因 + 「去处理」链接，不静默），已安装卡片按状态显示「启用 / 停用」；**卸载已接 `DELETE /api/v1/plugins/{id}`**（商店卡片与已装插件行内同一入口、同一二次确认：说明「将停止该插件并删除其程序文件（`data/plugins/<id>/` 下所有版本），插件业务数据（安装目录外）不受影响，此操作不可撤销」；卸载按钮用危险色红边红字，与中性灰「停用」区分）；结果按状态码给人话——200 `deleted:true`「已卸载 <name>」、200 `already_absent:true`「该插件已不在，列表已同步」（幂等命中，非错误）、409「插件停不下来，未做任何删除；请查看插件日志或稍后重试」、503「审计写入失败，操作已整体回滚，插件仍完好」、400 原样显示后端 message、501「当前内核版本不支持卸载」；成功后复用既有刷新函数（`loadInstalled` / `refreshPluginsView`）刷新，**不新增任何轮询**（G-19）；老内核（DELETE 回 404/405）在首轮加载时用一次幂等探测（不存在的 id → `already_absent`）识别，命中即把按钮置灰并给 title「当前内核版本不支持卸载插件」，不做点了才报错的按钮；升级后旧版本文件仍占用磁盘，卡片提示 `data/plugins/<id>/<旧版本>` 供手动清理。文件管理（`files.js` + 懒加载 `files-l2.js`）、网站（`sites.js` + 懒加载 `site-edit.js`）、计划任务（`tasks.js`）、监控（`monitor.js`）、设置（`settings.js`）——「语言 / 账户与安全 / 运行参数 / 关于」四卡 + 「操作审计」tab；**退出登录全站唯一入口在「账户与安全」卡内**（DESIGN-AUDIT P0-1 / C10 三级：红字 + 确认弹层「确定退出 Kore 控制台？」，Esc / 遮罩 / 取消均不退出；顶栏只有「设置」图标入口，2 次点击可达退出）、终端（`terminal.js`）、**数据库（`db.js`）**、**日志（`logs.js`）**、**进程（`process.js`）**、**SSL 证书（`ssl.js`）**、**备份（`backups.js`）**、**Redis（`redis.js`）**、**防火墙（`firewall.js`）**、**运行环境（`runtimes.js`）**：一个页面用 tab 切换 Node.js / PHP / Python，展示版本列表（版本 / 路径 / 来源 / 是否默认）、单版本详情（Node 的 npm/V8/OpenSSL/全局包，PHP 的 ini/扩展/ini_settings，Python 的 pip/site-packages/包数/venv）、项目扫描（预设 `/var/www`、`/opt`、`/home`，每 tab 记住上次根目录）与健康检查（pass/warn/fail，fail 项显示 detail 里的修复命令）；未安装时给安装指引而不是空白页。**完整性（`integrity.js`）**：基线状态卡（未建立 → 大字「尚未建立完整性基线」+ 一句说明 + 建立基线按钮；已建立 → 建立时间 / 条目 / 合计体积 / 上次校验 + 立即校验 / 重建基线）、基线弹层（四个预设路径点击即选 + 自定义路径 + 排除规则，默认 `*.log` `*.tmp` `*/cache/*`）、校验结论（`ok=true` 绿「未检测到改动」/ 红「检测到 N 处改动」）与新增 / 删除 / 修改三张可折叠表（修改行给 `old→new` sha256 前 8 位与 changes，行内「详情」展开完整路径与权限位，**0.6.0 起修改行附 `old_size → new_size (size_delta)` 体积变化**）、单文件校验（路径 + 期望 sha256 → `match`）；**扫描范围优先用 `baseline.list.roots` 真实路径（插件 <0.6.0 回退表单记忆路径）、扫描历史面板读 `status.scan_history`（缺字段时回退本页 localStorage 记录）**；空态与 `E_NOTFOUND` 都给下一步按钮，0 条目基线显示黄底告警而不是「已建立」。数据库页打开先调 `discover.discover.services`，命中本机 MySQL/MariaDB 时显示「自动检测横幅 + 一键连接」，host/port/user 预填并标「已自动填入」，保存只填密码，随后自动验证并展示实例卡；探测不到时给安装指引与手动配置入口（`db-mysql.config.get/set` + `db-mysql.instances` / `databases` / `query` / `status`）；日志页提供来源卡、tail/关键字过滤/全文件搜索与统计条；进程页提供可排序表格、详情抽屉、进程树与二次确认的信号投递；SSL 页提供证书列表（到期天数/issuer/密钥/指纹）、真实 TLS 握手验证、自签、导入与续期，ACME 入口明确置灰；备份页提供打包、校验、恢复到空目录与删除（恢复/删除均为页面内二次确认）、定时备份（选预设或自定义 cron + 保留份数，保存时直接建内核 scheduler 的 `backup.create` + `backup.retention` 两条任务，可暂停/恢复/删除）与保留策略（列表上方汇总总份数/最早/最晚/占用，保留区块先 dry_run 预览再清理）；备份行内「校验」按 `backup.verify` 的 `checks[]` 就地展示 ✓/✗（`ok=false` 只显示第一项失败 `detail`，`legacy=true` 黄标「旧备份未记录 sha256，仅检查了可读性」，旧版插件 <0.4.2 按钮从头禁用并给升级提示，不弹窗、不整页刷新、可重跑）；Redis 页同样先自动检测并支持一键连接（`redis.config.get/set`，host/port 预填，只需填密码），再提供实例可达性/版本、内存与命中率、keyspace、键扫描与批量删除，以及运维面板：顶部四张指标卡（内存用量进度条 + used/maxmemory、碎片率、AOF/RDB 状态点、24h 慢查询数，数据取 `redis.persistence` / `redis.memory` / `redis.slowlog`）、键行点开先看「键详情」侧栏（`redis.keyInfo` 的类型/编码/TTL/内存占用，O(1) 不取值），点「读取值」才经 `redis.get` 拉取内容（替代旧的行点击即盲取值）、慢查询面板（128 条 + slowlog-log-slower-than 阈值说明，只读不改配置）；防火墙页提供后端/启用态/默认入站/规则表，放行/拒绝/删除统一先 `dry_run` 预览命令再确认，非 root 时降级为黄底说明且禁用真实写操作；**Web 应用防火墙（`waf.js`）**：两个平面分开呈现——引擎平面（`waf.status` 的引擎/版本/规则数/模式，只读探测宿主已装的 modsecurity/naxsi/coraza/crowdsec）与 kore 自有的 nft 数据面（表/链/防护模式/封禁数/规则数）；三档模式「只记录不拦截 / 直接拦截 / 关闭防护」一键切换（`waf.toggle`，关闭必须二次确认，切换后回读 `applied`/`verified` 并如实显示），封禁名单表格（IP / IPv4 或 IPv6 封禁集合 / 剩余时间 / 行内解封，读 `waf.bans`、写 `waf.ban`/`waf.unban`，时长用 1 小时/1 天/7 天/永久预设），基础防护规则只读表（编号 / 规则摘要 / 动作 / 命中包数 / 字节数，读 `waf.rules` 的 nft 段）与最近拦截记录（读 `waf.logs`），插件配置经通用配置面板（`waf.config.get/set`）；引擎没装时明确说明「只做 IP 封禁与网络层防护，URL/参数拦截需另装 ModSecurity/Naxsi」并给安装命令，没装 nftables / kored 非 root 时给「怎么办」并整体禁用写操作，绝不出现「能填、提交才报错」。**DNS 解析（`dns.js`）**：解析状态卡（主引擎 / 监听地址 / 上游 / 系统解析器 / 探测时间，引擎明细折叠）+ **即时查询**（域名输入 + A/AAAA/CNAME/MX/TXT/NS 类型预设，结果表给域名/类型/值/TTL 与 rcode、耗时、查询器；NXDOMAIN 与空应答各有「下一步」说明）+ **区域列表**（区域名 / 类型 / 记录数 / 所属引擎 / 「查看记录」，读不到时说明需要 root）+ **区域记录只读表**（类型/名称/TTL/值）；没有 DNS 服务时给安装命令，未装插件时单张「去商店安装」空态；写入走 BIND9 动态更新（需 TSIG 密钥），本页明确标注只读。**服务发现（`discover.js`）**：概览卡（`summary` 的结论 + 由 `services` / `ports` 现算的已检测服务数、在听端口数、Web 服务器、数据库、容器运行时，另附 `suggestions[]` 安装建议）+ **监听端口表**（端口 / 协议族 / 归属服务 / 进程 / 监听地址，前端按端口或进程名过滤，**不轮询**）+ **服务清单**（版本按 `version_source` 取 server/client、运行态 chip、默认端口与配置目录，`version_hint` / `running_hint` 挂 title）；`process` 为 null 时明确标注非 root 看不到别的 uid 的 socket；三态降级：插件未装 → 「去软件商店安装」、当前版本无此方法（`E_NOTFOUND` + 「未知方法」）→ 「去已装插件升级」、无权限（`E_NEED_ROOT`）→ 只读说明 + 以 root 重启命令；空态给「重新探测」（`{refresh:true}` 绕过插件 30s 缓存）。**SSH 防护（`sshguard.js`）**：防护状态卡（防护源 fail2ban/sshd/none、fail2ban 已装/运行、日志来源、当前封禁数、24 小时失败数）+ **暴力破解统计**（`attempts`：窗口 24 小时/7 天、失败数/来源 IP 数/无效用户、按 IP 聚合 Top 10 带占比条，并给一句判读——「定向爆破 / 分布式扫描 / 量不大先观察」）+ **封禁名单**（`bans`：IP/来源/原因，行内解封二次确认；没有 fail2ban 时是日志推断的可疑 IP，页面用黄底说明并禁用解封）+ **手动封禁**（`ban.add`：IP + 一次性确认令牌，**封禁持续到你手动解封**——后端没有时长参数，页面不放假预设）+ **加固建议（`suggest`，0.3.0 建议态）**：四个输入（关闭密码认证 / 禁止 root 直接登录 / SSH 端口（留空=保持当前）/ 最大认证次数（默认 6））→ 调 `ssh-guard.suggest` 展示建议 drop-in 配置（`<pre>` + 复制）、与当前值差异（`diff_from_current`；读不到则显示 `path_hint`）、按 level 着色的 `risk[]`（high 红 / medium 黄 / low 灰，**每条都必须显示 rollback**）与 `apply_commands` / `verify_commands` 只读复制块；页面明确写「建议态：kore 不会自动下发，请确认后手动执行」，**没有「一键应用」按钮**（后端无真机下发能力，见插件 README「真机下发待 v1.1」）；未接 `config.set`；降级三态：fail2ban 未装/未运行或拿不到提权通道 → 只读模式（黄底说明缺什么、写按钮从一开始禁用），插件未装 → 单张「去商店安装」。**容器（`container.js`）**：容器列表（运行中 / 含已停止切换、20 行分页 + 加载更多、CPU/内存 stats 回填）、行内日志与详情抽屉（tail 200 + since 过滤、端口 / 挂载 / 重启策略 / 健康检查）、启停重启（停止 / 重启手输容器名二次确认），保护名单行锁标禁操作，Docker 缺失与插件未装均给「怎么办」指引。**应用部署（`appdeploy.js`）**：应用列表（空态给「上传第一个应用」）+ 上传部署（**XHR 真实上传进度**，成功显示 files/bytes/sha256/job 与解压路径并自动登记 `deployFromArtifact`）+ 升级（同名新包，**先自动快照并明示「已自动快照，可回滚」**，附快照路径）+ 任务时间线（received→extract 步骤徽标，失败显示原因）；三态降级：插件未装→去商店、无权限→只读说明、方法不存在（老版本）→「去升级」。

## 9. 构建与 embed（ADR-0080 阶段1：SolidJS + Vite + pnpm）

```text
web/src/** + web/index.html + web/{package.json,pnpm-lock.yaml,vite.config.ts,tsconfig*.json}
  ──pnpm -C web run build（make web-build）──► web/dist/{index.html,index.js,index.css}
  ──go:embed──► kore 单二进制 ──net/http──► 浏览器
```

**状态：ADR-0080 阶段1 进行中**。主壳前端已切到 SolidJS + Vite + pnpm 构建链（`web/package.json` / `pnpm-lock.yaml` / `vite.config.ts` / `tsconfig*.json` / `web/src/**`），产物固定为 `web/dist/index.html` + `index.js` + `index.css` 三件；旧原生 JS（`web/*.js` / `web/i18n/*.js`）在阶段1迁移期保留，但已不进 `dist`、不被 embed。

- 构建顺序固定：`make web-build`（Vite 构建；`node_modules` 缺失时先 `pnpm install --frozen-lockfile`）→ `make frontend`（构建 + `scripts/frontend-check.sh` 卡 §7 首屏 gzip）→ `make build`（`go build ./cmd/kored`）。`make build` / `vet` / `test` / `race-full` / `cross-build` 依赖 `web-dist` 目标：缺 `web/dist` 或源较新时自动 Vite 构建（干净检出可直接构建，前提是构建机有 Node 24+ 与 pnpm）；绕过 Makefile 直接 `go build ./...` 时缺 `web/dist` 仍会因 embed 报错失败。
- **首屏口径（Vite 三件套）**：`index.html` + `index.js` + `index.css` 即首屏。`scripts/frontend-check.sh` 对三者 gzip -9 合计卡 ≤ 300 KiB（G-03），并校验 `index.html` 引用的每个 `/assets/*` 都存在于 `dist/`、入口固定为 `/assets/index.js` 与 `/assets/index.css`。SolidJS 把语言包编进入口 bundle，ADR-0021 的 i18n 独立 3 KiB 预算随之并入总预算；视图组件由 Vite 拆成懒加载 chunk（`indexN.js`），**不计入首屏预算**。
- embed 包位于 `web/embed.go`（`package web`，module 路径 `github.com/pengtang1024/kore/web`）。`//go:embed` 不能引用父目录，故 embed 声明与 `dist/` 同处 `web/` 下；**用 `//go:embed all:dist` 收录整个产物目录**（入口三件 + 懒加载 chunk `indexN.js`）——视图按需拆 chunk 后逐个列名会在每次新增 chunk 时断裂（404），而 HTTP 层 `handleAsset` 只接受单段文件名（无 `/`、`..`）且后缀在白名单内，embed 整个目录不扩大 HTTP 暴露面：

```go
package web

import "embed"

//go:embed dist/index.html dist/index.js dist/index.css
var Dist embed.FS
```

- 该 `//go:embed` 只覆盖主壳三件产物；插件前端资产来自运行期目录 `/var/lib/kore/plugins/<id>/<version>/web/`，由 httpapi 只读托管，**不进二进制**（见 4.2 与 [SECURITY](./SECURITY.md) 第 10 节）。
- **静态路由（已落地，前缀化）**：`httpapi`（`internal/core/httpapi/server.go` 的 `staticRoutes()`）只注册**两条**主壳路由，从 `web.Dist` 按精确路径读文件，不遍历、不回落；另有 `pluginAssetRoutes()` 的 1 条插件资产路由（ADR-0081，见表格第三行）：

| 路由 | 资源 | Content-Type |
| --- | --- | --- |
| `GET /` | `dist/index.html`（`panel.default_entry=panel` 且面板入口可用、已登录时先 302 到 `/plugin-assets/<id>@<version>/index.html`） | `text/html; charset=utf-8` |
| `GET /assets/{file}` | `dist/{file}` | 按后缀：`.js` → `application/javascript; charset=utf-8`、`.css` → `text/css; charset=utf-8`、`.html` → `text/html; charset=utf-8` |
| `GET /plugin-assets/{id}@{version}/{file}` | `<plugin_dir>/<id>/<version>/web/{file}`（仅 `panel.web_plugin_ids` 允许的已装插件、需会话） | 同 `/assets/` 后缀白名单；`Cache-Control: public, max-age=31536000, immutable` |

  **为什么前缀化（G-01）**：内核不得维护业务域名词表。若逐文件注册 `/app.js`、`/monitor.js` 等，等于把前端视图名硬编码进内核——`monitor` 正是 thin-shell 门禁的业务域词，实测会让 `make check` 第 3 段直接失败。现在内核只认识 `assets` 一条前缀 + 后缀白名单，**不认识任何具体视图名**；Vite 构建下新增视图只多一个 `indexN.js` chunk，既不需要改静态路由 / httpapi Go 代码，也不需要改 `web/embed.go`（`all:dist` 自动覆盖）。

  `/assets/{file}` 只接受单段文件名（含 `/`、`\`、`.`、`..` 一律 404）且后缀必须在白名单内，其余按未知路由处理。`index.html` 以 `/assets/index.js`、`/assets/index.css` 绝对路径引用 Vite 产物，路径自洽。其它任何路径（含 `/nonexistent`）由 `routes()` 的 `"/"` 兜底返回 404 E_NOTFOUND——**无 SPA 兜底**，未知路径不回落 `index.html`。
- **可关闭（`serve --no-web`）**：`httpapi.Options.NoWeb=true` 时 `staticRoutes()` 与 `pluginAssetRoutes()` 都不注册，`GET /`、`GET /assets/{file}` 与 `GET /plugin-assets/*` 与其它未知路径一样回 404 `E_NOTFOUND`；`GET /-/healthz`、全部 `/api/v1/*` 与 UDS 通道不受影响。embed 产物仍在二进制内（二进制仍单文件），只是不通过 HTTP 暴露。
- **鉴权边界**：`/` 与 `/assets/` 前缀在 `middleware.go` 的 `isPublicPath` 白名单内（面板壳无敏感数据，未登录也要能加载登录界面）。白名单**只认前缀一条**、不枚举文件名；所有 `/api/v1/*` 端点仍强制会话校验，鉴权与 CSRF 逻辑不因静态托管削弱。**插件资产前缀 `/plugin-assets/*` 不在白名单内**：`withAuth` 对该前缀显式要求有效会话（未登录 401，ADR-0081 S1 判据），因为它只在登录后由主壳入口打开、没有登录前可用的场景。视图模块自身的数据请求走 `/api/v1/*`，未登录照样 401——放行只覆盖主壳静态文件本体。
- **访问方式**：kored 默认只开 UDS（`server.addr` 为空），浏览器访问需在配置里显式写 `server.addr: 127.0.0.1:8787`（MVP 只允许回环地址），然后打开 `http://127.0.0.1:8787/`。完整步骤见根 [QUICKSTART.md](../QUICKSTART.md)。
- 单二进制 ≤ 25 MiB（含 embed 前端）是门禁级预算，前端合计体积贡献上限按 300 KiB gzip 反推。
- **图表构建（首选默认方案）**：ECharts 方案在旧原生 JS 架构下由 `make charts`（`scripts/build-charts.sh`）产出 `web/dist/charts.js` 与 `web/dist/charts-echarts.js`，必须平铺、禁 `*.map`；Vite 架构下图表产物是独立的按需 chunk（同样平铺进 `web/dist`，由 `all:dist` 自动纳入 embed，无需改 `web/embed.go`）。首屏口径不变——`scripts/frontend-check.sh` 的 `FILES` 仍只列 Vite 三件套，图表文件**不进首屏预算**。体积复核：`gzip -9 -c web/dist/charts*.js | wc -c`，纳入 embed 后 `make build` 再按 `ls -l bin/kored` 与 `make budget-check` 复核单二进制 ≤ 25 MiB；体积累计见 `make frontend` 输出。替代实现（自研 Canvas/SVG、其它轻量库）没有本步骤，但必须同样满足 §13 判据并计入二进制预算。

## 10. 可访问性底线

- 文本对比度 ≥ 4.5:1（大字号 ≥ 3:1），令牌表已按此校验；新增颜色必须附对比度计算值。
- 焦点必须可见：`:focus-visible` 统一 `outline: 2px solid var(--kore-info); outline-offset: 2px`，禁止 `outline: none` 无替代。
- Esc 关闭所有弹层（Dialog/Drawer/Dropdown/Popover），且关闭后焦点回到触发元素。
- 表单 `label` 必须与控件 `for`/`id` 关联；错误信息同时用文本与 `aria-describedby`。
- 状态不只靠颜色（见红线 9）；图标按钮必须有 `aria-label`。
- 弹层打开时焦点陷阱（focus trap），关闭时释放；后台内容 `aria-hidden="true"`。
- 表格提供 `<caption>` 或 `aria-label`；排序按钮暴露 `aria-sort`。

## 11. UI 交付证据要求（G-28）

这条不是建议，是验收条件：**任何涉及用户界面的交付，声明"完成"时必须同时提交双端截图与产品定位自评**（G-28，条文见 [AGENTS.md](../AGENTS.md) 硬门禁表与 [.agents/QUALITY-GATES.md](../.agents/QUALITY-GATES.md) §3.1）。

| 项 | 要求 |
| --- | --- |
| PC 截图 | 1440×900 或 1280×800，**full-page**（整页含滚动内容，不只首屏视口） |
| 手机截图 | 390×844（iPhone 14 逻辑分辨率），与 PC 同一场景、同一状态 |
| 存放与命名 | `.agents/verify/screenshots/` 下 `<场景>-desktop-*.png` / `<场景>-mobile-*.png`；场景名 kebab-case（如 `store-home-desktop-1220.png`） |
| 产品定位自评 | 一段话答三问：本页解决什么用户问题 / 与宝塔、1Panel 同类功能的**具体**差距 / 当前是"可用"还是"占位"（占位必须写清缺什么） |

- **判定**：三件套缺任一项即不得声明完成；截图必须来自真实浏览器渲染，分辨率以 `file` / `identify` 读到的 PNG 实际宽高为准；禁止同图缩放冒充双端、禁止设计稿或拼接图。
- **为什么**：接口返回 200 / DOM 断言通过只证明"数据到了"，不证明"用户看到的是可用产品"——呈现层必须用双端截图 + 定位自评收口，否则"接口通了"就会被当成"做完了"。
- **与手机适配（§3.1 / 裁决41）的关系**：响应式是要求，双端截图是这条要求的验收证据，两者缺一不可。

## 12. 交互设计约束（USABILITY 四原则）

产品层面的四原则、判据与当前违反清单见 [USABILITY.md](./USABILITY.md)；本节只写**前端必须落到代码里的部分**——在这里四条原则不是文案要求，是 UI 实现约束：

| 原则 | 前端必须做到 | 验收判据 |
| --- | --- | --- |
| 1 预设优先 | 表单首屏只露默认入口；高级字段放进「自定义」折叠区（`<details>` 或 Dialog），默认收起且可一键复位 | 核心任务点击 ≤3；自定义区原样不动也能提交成功 |
| 2 自动发现 | 可探测字段由后端（`/api/v1/system/info` 或插件探测方法）预填，字段旁标「已自动检测」，带「重新检测」 | 首次打开截图里字段已填 + 来源标注可见 |
| 3 步骤尽量少 | 一个任务一个表单一次提交；多步走同一套向导壳（第 N / 共 M 步、可回退、已填内容保留） | 每功能步骤数列表，>3 必须合并 |
| 4 小白看懂 | 错误 = 白话 `message` + 怎么办的 `hint` + 折叠的 `code`；每项中文 label + 一行帮助；空态给主操作按钮 | 抽 3 页文案给非技术用户，能说出这页干什么 |

落地细则（违反即返工）：

- 「自定义」折叠区收起时不得触发额外请求；展开 / 收起不重置已填值，并有「恢复默认」入口。
- 探测标注用统一徽标组件（文本 + `aria-label`），不许只用颜色区分；探测失败显示「未检测到」+ 安装指引，不显示空输入框。
- 向导必须显示进度并在 `Esc` 退出前提示"已填内容会保留"；禁止把半截状态丢给另一个页面自行拼接。
- 错误区禁止直接渲染原始 JSON / 裸错误码；错误码只进折叠区与 `title`。
- 每个列表视图的空态必须有主操作按钮（如「新建站点」「添加数据库连接」），禁止只写"暂无数据"。
- UI 文案出现「实例 / 生命周期 / capability / revision」即违规，替换表见 [USABILITY.md](./USABILITY.md) §4.1。
- 与 §6 反样板红线、§10 可访问性底线叠加生效：折叠不等于可以跳过键盘可达、label 关联与 `aria-describedby`。

> 判定：任一条不满足，UI 交付不得声明完成；G-28 的双端截图必须能证明首屏默认态（原则 1）、字段已自动填（原则 2）与空态按钮（原则 4）。

## 13. 图表工程规范（首选 ECharts5，非唯一实现）

**定调**：图表实现**不锁定具体库**——**ECharts5 按需 ESM 是首选默认方案，不是硬指标**。任何实现（自研 Canvas/SVG、其他轻量库、或 ECharts）只要逐条满足下列判据即可合入；换方案须在 [ADR-0027](./DECISIONS/0027-echarts-chart-standard.md)（或新 ADR）记录选型理由与体积 / 实例证据。图表是**非首屏能力**：任何方案都不得进首屏，`d(首屏)/d(图表数)=0`。

**当前状态（2026-11-23 用户裁决）**：主壳唯一的图表场景——监控页历史曲线——的实现是**自研 Canvas + LTTB**（`9468f05 [agent:monitor-canvas]`），未使用 ECharts，作为「非 ECharts 实现同样合规」的实证；实测锚点：`web/monitor.js` 的 `lttbSample`（约 :259）、`devicePixelRatio` 缩放（约 :302）、验收钩子 `window.__koreMonitorChart`（约 :702），行号以 `grep -n` 为准；另有 1000 点尾部截断与单片 `RESIZE_DEBOUNCE_MS=100` 单监听。三条折线均带 hover 与手机 tap 读数面板（`bindTip` / `showTipAt` / `indexAt`，2026-11-24 落地），点数 < 12 时直接在点上标数值；`web/sshguard.js` 的 24h 失败柱状图同样有 tap 面板（替换原生 `<title>`，后者在手机上不显示）。**这三条折线此前显式 `tooltip:{show:false}`（旧第 8 条要求）——用户 2026-11-24 反馈「没有鼠标移入面板，看不出具体点位」即由此而来，本条为纠偏后的判据。****未使用任何图表库**。ECharts 基础设施曾随 `cc47bac` 落地并按当时门禁通过，随后被并发会话 `c9a5336` 整体回退（`da5b88f` 同轮回退了 §13 校准）；**当前 HEAD 无该实现**——无 `web/charts.js` / `web/charts/` / `scripts/build-charts.sh` / `make charts` / `web/embed.go` 两行，也**无页面消费者**（见 ADR-0027）。ECharts 仍是首选方案但当前不在树；恢复**不是一条命令**（`git revert c9a5336` 会因 `web/embed.go` 冲突，须手工并回 `Makefile` / `web/embed.go` / `scripts/frontend-check.sh` 并与并发会话协调），不重新设计。以 `git log -- web/charts.js` 与 `git cat-file -e HEAD:web/charts.js` 的实际状态为准；判据对两种实现同等适用。

**首选默认方案（ECharts）的契约文件**——选其它方案时这些文件可以不存在，但 §13 判据不变：

| 文件 | 角色 | 约束 |
| --- | --- | --- |
| `web/charts.js` | 运行时封装（ESM） | 导出 `loadEcharts` / `createLineChart` / `disposeChart` / `disposeAll` / `count()`（活动实例数，验收断言用）；同一 host 复用实例、走增量更新 |
| `web/charts/echarts-entry.js` | ECharts 唯一入口 | 只显式 import 用到的图表 / 组件 / 渲染器（允许 `echarts/core` / `echarts/charts` / `echarts/components` / `echarts/renderers` 子路径） |
| `scripts/build-charts.sh` + `make charts` | 构建 | 产出 `web/dist/charts.js` 与 `web/dist/charts-echarts.js` |
| `web/dist/charts*.js` | 产物 | **平铺**（静态路由 `/assets/{file}` 只接受单段文件名）；禁 `*.map`；不进首屏预算 |

十二条细则为**验收条文**，**实现无关**，判据可复跑 / 可回读，**违反即返工**。表中出现的 ECharts 配置 / 字段（`setOption`、`lazyUpdate`、`E_CHART_LIMIT`、`count()` 等）只是首选方案的示例，标注为「（ECharts 为例；其它实现按同一判据）」，**其它实现按同一判据执行**：

| # | 条文 | 可判定判据（违反即返工） |
| --- | --- | --- |
| 1 | **按需加载**：任何图表库都必须按需引入、懒加载、不进首屏；ECharts 走 `web/charts/echarts-entry.js` 的按需 ESM（禁 `import * as echarts from 'echarts'`、禁 `echarts/index`） | 首屏 `FILES` 不含任何图表产物（`d(首屏)/d(图表数)=0`）；ECharts 路径额外判 `grep -rn "from 'echarts'\|echarts/index\|echarts/dist" web/` 零命中、`grep -rn "from 'echarts/" web/` 仅命中 `web/charts/echarts-entry.js`（排除 `node_modules` 与 `web/dist`）；其它库按「首屏 gzip 不随图表数增长」判定 |
| 2 | **单页图表实例 ≤ 12 个**（秒级刷新场景）；超出必须用 Tab / 折叠拆分，不得靠调参硬扛 | `count()` 或等效实例计数在图表页满载时 ≤ 12，且第 13 个创建必须**硬拒绝**而不是静默降级（ECharts 为例：`E_CHART_LIMIT`）；超限即返工，返工方式是改页面结构，不是上调上限或关动画 |
| 3 | **迷你趋势卡不得引入重型图表库**（含 ECharts）：用轻量 DOM / canvas；单卡渲染代码 ≤ 50 行 | 指标卡渲染路径不加载图表 vendor、不创建图表实例；单卡渲染函数 ≤ 50 行；违反即返工 |
| 4 | **时序折线**：Canvas 渲染 + 采样（LTTB 或等效）+ 增量更新（不整图重建）+ 关闭动画 | 折线初始化可见 canvas 渲染、采样开启、`animation: false`；刷新走增量而非 dispose + 重建（ECharts 为例：`{ lazyUpdate: true }`）；> 1000 点未采样即返工 |
| 5 | **渲染器选择（实现无关）**：时序 / 大数据量用 **Canvas 或等效位图**；静态、无交互、切片少的占比图优先 SVG。不绑定具体库，也不以「用了 SVG / 用了 Canvas」本身判合规 | 统一判定看：实例数 ≤12、单图 ≤1000 点、100ms 单监听防抖、切走 dispose 后计数归零、无动画 / 无悬停 / 无标记点、首屏不变；任一不满足即返工 |
| 6 | **销毁**：组件卸载、切 Tab 必须销毁图表实例并置空引用；禁只移除 DOM 不销毁 | 视图 teardown 路径可见 `disposeChart` / `disposeAll` 或等效销毁调用且实例计数回落；只 `removeChild` / `innerHTML=''` / 仅置 `display:none` 即返工 |
| 7 | **resize 统一 100ms 防抖**：由封装层单点绑定，不逐图各自绑定 | 图表容器的唯一全局 resize 监听在封装层（默认方案为 `web/charts.js`，实例表空即解绑）；图表页视图内不得再绑 `window` resize 或对图表容器 `ResizeObserver`。非图表模块的既有绑定（如 `terminal.js` 的 `visualViewport`）不属本条判定范围，但**不得借此放宽**图表侧 |
| 8 | **精简配置**：不需要的坐标轴、**装饰性提示**（没有数据点可读需求的默认 tooltip）、高亮（`emphasis`）、标记点（`markPoint`）等按所选库的等效项全部显式关闭——**数据点读数面板不在精简范围内，见第 11 条** | 每份图表配置里「非读数类」上述项为 `show: false` 或不存在（时序图只保留必要坐标轴）；保留默认开启项即返工；把 `tooltip` 一刀切关掉（连第 11 条要求的读数面板一起关）同判返工 |
| 9 | **单图数据 ≤ 1000 点**：超出由后端预聚合，前端只做兜底截断 / 抽样 | 后端返回点数 ≤ 1000（或显式声明已聚合）；前端 `series.data.length > 1000` 仍未采样即返工 |
| 10 | **验收口径（短窗口多轮）**：满载 = 单页实例达上限 12 且按秒级（≤1s 间隔）刷新；**连续刷新 60s 计 1 轮、重复 3 轮**（总时长约 3 分钟即为上限，**不要求 10 分钟级 continuous soak**） | 每轮用 CDP / `performance.memory` **每 5s 采样** `JSHeapUsedSize` 与实例计数（ECharts 为例：`count()`；自研实现用其验收钩子，如监控页的 `window.__koreMonitorChart.count()`），记录「前 10s 均值 vs 后 10s 均值」。通过判据：① 3 轮内实例数始终 ≤12 且不随刷新增长；② 每轮后 10s 均值 ≤ 前 10s 均值 ×1.05（不单调增长）；③ 切走监控视图后实例计数 `===0`、heap 相对轮内峰值回落 ≥20%；④ longtask（>50ms）条目不呈累积增长。另须给 PC + 手机截图（G-28）。缺任一项即返工 |
| 11 | **每个数据点必须可读**：折线 / 柱状图 hover 与手机 **tap 都必须出读数面板**，显示**准确数值 + 单位**（如 `12.3 MiB`，不是 `12.3`）；多序列图用轴触发（同一 x 位置全部系列），饼图 / 占比图用 item 触发并给「名称 + 值 + 百分比」；**数据点 < 20 时可直接标注**（label / 画布文本），标注与面板可并存；图注与 `aria-label` 仍保留区间与最近值作无脚本兜底 | 逐图在真实浏览器复核（**不接受「库默认支持 tooltip」当证据**）：① 桌面把指针移到曲线上，面板出现在指针附近，数值与单位同后端一致（不得只显示取整值）；② 手机 `390×844` 用 `Input.dispatchTouchEvent` 或真机 tap 复现同一面板，且 tap 后面板保持可见（不能只在鼠标悬停时可见）；③ `< 20` 点的图可见逐点数值标注；④ 面板不得遮挡被读点、不得拦截手势（`pointer-events:none`）；缺任一项即返工 |
| 12 | **tip 层级与坐标轴刻度（下标）**：读数面板 / tip 不得被卡片、表格、滚动容器遮挡或裁切；时序图必须有 X 轴时间刻度与 Y 轴数值刻度（**带单位**），不能只画网格线不给刻度值 | **层级判据**：① tip 的挂载祖先链上不得有 `overflow:hidden/auto/scroll` 或新建层叠上下文的 `transform/filter/opacity`（典型反例：挂在 `overflow:auto` 的拓扑 stage / 滚动面板内的绝对定位 tip 会被裁）；② 有风险的 tip 统一挂 `document.body`（或视图根顶层容器）+ `position:fixed` + 高 `z-index`（≥80）+ 跟随指针 + 右/下超界翻转到指针另一侧并夹进视口；③ 手机有 SVG fallback 列表的图（如拓扑），列表项同样要绑 tap/hover 出面板，不能只在 SVG 节点上有读数；④ 挂 body 的 tip 必须在视图 teardown 里显式 `removeChild`，禁留幽灵节点。**下标判据**：⑤ 时序 Canvas / SVG 折线在画网格线的同时必须绘制 Y 轴≥3 档数值刻度（带单位缩写，如 `50%` / `512M`）与 X 轴≥2 档时间刻度（`HH:MM`），刻度落在 padding 留白内不压折线；⑥ 窄屏（`390×844`）X 轴刻度抽稀到 ≤3 档且首末档不被裁；缺任一项即返工 |

**为什么是短窗口多轮**：短窗口 + 多轮是「不用长跑也能看出泄漏趋势」的口径，**不是降低要求**——判据看的是 3 分钟内的趋势斜率（后段均值 vs 前段均值）、第 13 个实例是否被硬拒、以及切走后实例计数归零与 heap 回落比例；连续 10 分钟级 soak 只作为定位手段，不作为验收前置条件。该口径对自研实现与 ECharts 实现**同等适用**。

**与既有门禁的关系**：

- **§7 首屏预算**：任何图表实现都不得进首屏 `FILES`，300 KiB gzip 不因图表数增长；图表文件被误加进首屏口径即判 G-03 阻断级失败。
- **§9 构建清单**：首选默认方案（ECharts）的 `make charts` 产物平铺进 `web/dist`，是否进 `web/embed.go` 显式清单由实现方按 §13 落定；纳入后单二进制 ≤ 25 MiB 门禁不变，`*.map` 仍禁。替代实现没有本步骤，但体积仍计入二进制预算。
- **G-03**：首屏 gzip 与单二进制两条硬红线都不得因图表放宽。
- **G-06**：图表契约命名、产物路径、构建目标或渲染器口径一变，必须同轮同步本节的表与 §7/§9 的对应句子，并更新 ADR-0027；文档与实现不一致不得合入。
- **G-28**：图表页属用户界面交付，双端截图与产品定位自评照旧，截图必须包含真实图表实例（不能只截空容器或用设计稿替代）。
- **ADR-0027 的定位**：只论证「首选方案 ECharts 的例外边界与体积 / 实例证据」，**不构成唯一实现授权**；换实现按本节的选型记录要求走 ADR，不需要重开本 ADR。
