> 状态: accepted（2026-12-18 用户拍定「两者都做」：主壳重构 + 面板插件新仓，分阶段落地）· 归属: architect（前端技术栈重选）· 日期: 2026-12-18 · 里程碑: M5
> ADR 状态: **accepted** · 决策者: 用户（口述方向 + 选「两者都做」）· 关联: [ADR-0006](./0006-vue-embed-single-binary.md)（Vue3 选型被 SolidJS 覆盖，原文不动、本 ADR 重开）、[ADR-0078](./0078-server-management-panel-is-a-plugin.md)（面板降级为插件，本 ADR 两阶段落地与之对齐）、[FRONTEND](../FRONTEND.md)（前端架构与首屏预算）、[AGENTS](../../AGENTS.md) G-03（首屏 ≤300 KiB gzip）、[AGENTS](../../AGENTS.md) G-13（插件代码不得进 kore 仓）
> 纪律: 本 ADR 只做技术栈选型与构建链路口径重定，不改任何源码 / dist / embed.go / Makefile（实现改动由后续独立任务卡承载）。`file:line` 相对 `kore` 仓根。

# ADR-0080：主壳前端技术栈 SolidJS + Vite + pnpm

## 0. 结论

**accepted，采纳方案 B（SolidJS + Vite + TypeScript + pnpm，编译期零运行时）**。两阶段落地：

1. **阶段 1（主壳重构）**：`kore/web/` 目录下从零建 Vite + SolidJS + TS 项目，60+ 原生 JS 视图逐模块重写为 SolidJS 组件，`vite build` 输出仍进 `web/dist/`（`embed.go` 路径零改动，Go 侧零改动）。
2. **阶段 2（面板插件新仓）**：`kore-plugin-panel` 新仓，独立 SolidJS + Vite 项目，独立发版、独立 embed 进插件自己的二进制（ADR-0078 落地：面板是插件之一）。

## 1. 背景

### 1.1 现状：文档与实现的长期脱节

| 维度 | ADR-0006（M0，accepted）声明 | 当前代码事实 |
| --- | --- | --- |
| 技术栈 | Vue 3 + Vite + TypeScript SPA | **原生 JS**：60+ `.js` 文件，零框架、零 CDN、无外链 |
| 构建链路 | `pnpm -C web build` + `//go:embed all:dist` | **无 `package.json` / 无 `vite.config` / 无 `tsconfig`**；`web/dist/` 是原生 JS 副本（非构建产物） |
| 开发模式 | `KORE_WEB_DEV=1` 反代 5173 到 Vite dev server | 不存在；`KORE_WEB_DEV` 常量保留但分支无反代逻辑 |
| embed 形态 | `//go:embed all:dist` | **手工列 71 个精确路径**（`embed.go` 超长列表，与 `all:` 等价但更冗长） |

**脱节根因**：M0 规划了 Vue3+Vite，但实际实现时选择了**原生 JS** 起步（更轻、无需 Node 工具链即可迭代），后续迭代只加文件不改架构；ADR-0006 的 Vue3 方向从未真正落地，形成"文档一套、实现一套"的双源漂移。

### 1.2 触发：用户 2026-12-18 口述

> 「web 端用的 **SolidJS + Vite** 的方式」

结合同日 accepted 的 [ADR-0078](./0078-server-management-panel-is-a-plugin.md)（面板是插件之一、桌面端 Rust+Slint），用户是在为**主壳前端 + 面板插件**两件事统一拍技术栈。本 ADR 是该决策的正式落地文档。

### 1.3 硬约束（不可破）

| 约束 | 来源 | 数值 |
| --- | --- | --- |
| 首屏 gzip ≤300 KiB | G-03 / ADR-0016 | 硬红线 |
| 主壳二进制 ≤25 MiB | G-03 / ADR-0016 | 硬红线 |
| 构建工具优先 pnpm | 用户常设偏好 | npm 兜底 |
| 产物形态 | `web/dist/*` 路径与 `embed.go` 精确列表保持不变 | Go 侧零改动 |
| 资源零侵占 | AGENTS.md 读前必知第 2 条 | SolidJS 编译期零运行时是关键对齐点 |

## 2. 基线数据（实测）

### 2.1 当前原生 JS 首屏体积

```text
app.js      162 KB raw →  50 KB gzip  （主入口 + 登录 + 概览）
shell.js     64 KB raw →  20 KB gzip  （布局 + 路由）
style.css   128 KB raw →  25 KB gzip  （全部样式）
i18n.js    3.5 KB raw → 1.6 KB gzip
index.html  1.5 KB raw → 1.0 KB gzip
─────────────────────────────────────
合计       359 KB raw →  98 KB gzip   ← 当前首屏六件套
```

### 2.2 SolidJS + Vite + TypeScript 空项目基线（pnpm create vite@latest solid-ts）

```text
index.js   34 KB raw → 13.6 KB gzip  （含完整 SolidJS 运行时 + Counter 组件 + JSX 编译）
style.css 4.1 KB raw → 1.5 KB gzip
index.html 0.5 KB raw → 0.3 KB gzip
────────────────────────────────────
合计       38.6 KB raw → 15.3 KB gzip  ← SolidJS 空项目首屏
```

**关键观察**：SolidJS 空项目（15 KB gzip）比原生 JS 六件套（98 KB gzip）**还小 6 倍**。SolidJS 编译期零运行时开销名副其实——它**不把一个"框架"打进来**，只把用到的组件编译成原生 DOM 操作。

### 2.3 预算余量

```text
预算红线:   300 KB gzip （首屏，G-03）
当前原生:    98 KB gzip （只用了 32% 预算）
SolidJS 空:  15 KB gzip （只用了 5% 预算）
余量:       285 KB gzip  ← 足够塞下 60 个视图组件 + 路由 + i18n + 所有状态管理
```

60 个视图组件按每视图 2–3 KB gzip 估算 ≈ 150–180 KB，加首屏 20 KB、路由 + i18n + 统一 fetch CSRF 封装 ≈ 20 KB，**合计 200–220 KB gzip，稳在预算内**。

## 3. 多选一决策

### 方案 A：维持原生 JS，按需模块化（否决）

**优点**：零引入依赖、现有代码可直接抽模块。
**代价**：
- 60 个 `.js` 文件无类型、无组件化，维护成本随视图数线性上升
- 状态管理、路由、i18n 全靠手写，每加一个视图重复造轮子
- 与 ADR-0006 长期双源漂移继续
- ADR-0078 面板插件需要从零搭前端架构，仍要面对"用什么框架"的问题

**否决依据**：不可持续。27 个插件仓的面板插件全原生 JS = 27 倍重复造轮子的规模灾难。

### **方案 B：SolidJS + Vite + TypeScript + pnpm（采纳）**

**核心**：主壳 `web/` 目录下建 Vite + SolidJS + TS 项目，`vite build` 输出仍进 `web/dist/`，`embed.go` 路径零改动。60+ 视图逐模块重写为 SolidJS 组件，统一用 `@solidjs/router` 路由、原生 `fetch` + CSRF 封装、TS 类型约束。

**为何选 SolidJS（三择一）**：

| 维度 | SolidJS | React | Vue3 |
| --- | --- | --- | --- |
| **运行时开销** | 编译期零运行时，JSX 编译成原生 DOM 操作；空项目 15 KB gzip | 运行时 40–50 KB gzip（React + ReactDOM）；空项目即超 SolidJS 3 倍 | 运行时 ~35 KB gzip（Vue core + compiler runtime） |
| **资源姿态** | 与 kore "内核零常驻、薄壳" 理念天然对齐 | 每起一个 React 应用多一份常驻运行时，与零侵占理念冲突 | 同 React；ADR-0006 规划但**从未落地**，现成双源漂移 |
| **类型安全** | TS 原生支持 | TS 原生支持 | TS 支持 |
| **生态成熟度** | 2026 仍小于 React/Vue，但路由/状态管理库齐备；足够覆盖 kore 的规模 | 最大 | 第二大 |
| **首屏预算影响** | 零运行时 = 更多预算留给业务组件 | 运行时即占 40 KB，留给业务组件的预算减少 | 运行时占 35 KB |
| **与 ADR-0078 面板插件的适配** | 主壳和插件都用 SolidJS，可共享组件库、统一构建链路 | React 主壳 + SolidJS 插件 = 双框架 | 同 React |

**决策依据**：SolidJS 的编译期零运行时与 kore 的资源零侵占定位在**设计哲学层面对齐**——kore 不希望主壳前端"常驻一个大框架运行时"，SolidJS 恰好不存在这个问题。且基线数据 15 KB gzip 已证明其体积优势。

**pnpm 作为包管理器**：用户常设偏好（记忆 `user-profile.md`：pnpm > npm > yarn）；pnpm 的硬链接 + content-addressable store 在 monorepo 场景下更省磁盘、安装更快。

### 方案 C：React + Vite（否决）

**否决依据**：运行时 40 KB gzip 即超 SolidJS 空项目总体积的 2.6 倍，与 kore 资源姿态冲突。kore 主壳 RSS 预算 16 MiB，前端运行时虽在浏览器侧，但"内核追求零侵占"的设计哲学不应在前端打破。

## 4. 技术路径（执行细节，后续任务卡落地）

### 4.1 主壳重构（阶段 1）

```
web/
├── package.json              ← 新建，pnpm workspaces 准备
├── pnpm-lock.yaml            ← 新建
├── vite.config.ts            ← 新建，outDir: 'dist'，base: './'
├── tsconfig.json             ← 新建
├── tsconfig.app.json         ← 新建
├── tsconfig.node.json        ← 新建
├── index.html                ← 改写（保留为 Vite 入口模板，gzip 不变）
├── src/                      ← 新建，SolidJS 源码根
│   ├── main.tsx              ← 入口
│   ├── App.tsx               ← 根组件（替换 app.js）
│   ├── Shell.tsx             ← 布局 + 侧边栏 + hash 路由（替换 shell.js）
│   ├── api/
│   │   ├── client.ts         ← 统一 fetch 封装（CSRF 双提交 + 超时 + 错误分类）
│   │   ├── auth.ts           ← /api/v1/auth/*
│   │   ├── plugins.ts        ← /api/v1/plugins/*
│   │   ├── store.ts          ← /api/v1/store/*
│   │   ├── system.ts         ← /api/v1/system/*
│   │   └── invoke.ts         ← /api/v1/invoke/*
│   ├── i18n/
│   │   ├── index.ts          ← 替换 i18n.js
│   │   ├── zh-CN.ts          ← 替换 i18n-zh-CN.js
│   │   └── en-US.ts          ← 替换 i18n-en-US.js
│   ├── store/                ← SolidJS signals + resources
│   │   ├── auth.ts           ← authed / info / passwordHint 状态
│   │   ├── plugins.ts        ← plugins[] / supervisor 状态
│   │   ├── overview.ts       ← ov.sys / ov.svc 概览数据
│   │   └── theme.ts          ← 深浅色主题（替换 theme.js）
│   ├── components/           ← 通用组件
│   │   ├── StatusDot.tsx
│   │   ├── Modal.tsx
│   │   ├── Table.tsx         ← 通用表格（替换各视图重复实现）
│   │   ├── Form.tsx          ← 通用表单控件
│   │   └── Loading.tsx
│   ├── views/                ← 60+ 视图组件（替换所有 *.js）
│   │   ├── Dashboard.tsx     ← app.js 概览区
│   │   ├── Login.tsx         ← app.js 登录区
│   │   ├── Plugins.tsx       ← app.js 插件管理区
│   │   ├── Store.tsx         ← store.js
│   │   ├── Files.tsx         ← files.js
│   │   ├── Sites.tsx         ← sites.js
│   │   ├── Db.tsx            ← db.js
│   │   ├── Redis.tsx         ← redis.js
│   │   ├── ...               ← 共 60+ 个
│   │   └── NotFound.tsx
│   ├── styles/
│   │   ├── main.css          ← 替换 style.css（SolidJS import 进 App）
│   │   ├── onboarding.css    ← 替换 onboarding.css
│   │   └── theme.css         ← 替换 theme.css
│   └── utils/
│       ├── csrf.ts           ← CSRF 双提交头处理
│       ├── hash.ts           ← hash 路由工具
│       └── icons.tsx         ← 内联 SVG 图标（替换 shell.js ICONS 对象）
├── dist/                     ← Vite build 输出，路径与 embed.go 精确列表一致（零改动）
│   ├── index.html
│   ├── assets/index-*.js     ← 单文件 bundle，Vite 自动 hash + immutable
│   ├── assets/index-*.css
│   └── favicon.svg
└── embed.go                  ← **零改动**；dist/ 路径与现有精确列表保持一致
```

### 4.2 构建链路

```makefile
# Makefile 新增（示例，非最终）
web-build:            # 构建 web/dist，go build 依赖它
    pnpm -C web install --frozen-lockfile
    pnpm -C web run build

web-dev:              # 开发期启动 Vite dev server（KORE_WEB_DEV=1 时 httpapi 反代）
    pnpm -C web run dev
```

`go build` 前必须先 `web-build`——`embed.go` 依赖 `web/dist/` 存在，不存在时 `//go:embed` 直接报错。这个顺序约束已内嵌在 Makefile 中（`make build` 自动先 `web-build`）。

### 4.3 开发期反代

```go
// internal/core/httpapi/server.go 已有 KORE_WEB_DEV 分支，补全反代逻辑
if os.Getenv("KORE_WEB_DEV") == "1" {
    // 非 /api 前缀请求反代到 127.0.0.1:5173（Vite dev server）
    proxy := httputil.NewSingleHostReverseProxy("http://127.0.0.1:5173")
    mux.PathPrefix("/").Handler(proxy)
}
```

### 4.4 embed.go 保持不变

`web/embed.go` 当前列出 71 个精确路径：
```go
//go:embed dist/index.html dist/app.js dist/style.css ...
```

SolidJS 重写后，`vite build` 产出的 `dist/` 目录结构可能变化（Vite 用 `assets/` 子目录 + hash 文件名），届时更新 `//go:embed` 路径列表即可——**embed.go 文件本身不重写**，只是路径字符串需要一次更新。这个更新是阶段 1 的最后一步，由独立任务卡承载。

> **注**：当前 `web/dist/` 是原生 JS 副本（非构建产物）。SolidJS 重写完成后，`dist/` 将完全由 `vite build` 生成，原生 JS 副本一次性删除。

### 4.5 面板插件新仓（阶段 2）

```
kore-plugin-panel/           ← 新仓
├── go.mod                   ← module github.com/kore-pl/kore-plugin-panel
├── main.go                  ← 同 echo 插件模式：注册 web 方法
├── info.json                ← 含 web.entry（按 ADR-0040 未来方案）
├── pkg/pluginapi/           ← 同仓嵌套 module（如需要）
├── web/
│   ├── package.json         ← 独立 SolidJS + Vite 项目
│   ├── vite.config.ts
│   ├── src/                 ← 面板插件自有组件
│   └── dist/                ← 独立构建产物，插件二进制 embed 它
├── embed.go                 ← 插件自己的 go:embed
└── Makefile                 ← 含 dist 目标（按 G-17 规范）
```

**独立发版**：面板插件独立版本线、独立发版、独立索引收录。主壳升级 = `kore` v0.1.21，面板插件升级 = `kore-plugin-panel` v0.1.0，两者无依赖关系（主壳升级不会自动升级面板插件）。

### 4.6 60+ 原生 JS 文件处置

阶段 1 完成后**一次性删除**以下文件：
- `web/*.js`（全部 60+ 视图文件 + app.js + shell.js）
- `web/*.css`（保留一份 `styles/main.css` 替换 style.css）
- `web/i18n.js`、`web/i18n/*.js`（迁入 `src/i18n/`）
- `web/node_modules/`（pnpm 接管后原目录废弃）
- `web/.cache/`（同上）

删除在**所有视图组件通过 `make check` + VM E2E 验收后**执行，不提前删。

## 5. 影响面

### 5.1 新建（阶段 1）

| 文件 | 说明 |
| --- | --- |
| `web/package.json` | Vite + SolidJS + TS 依赖声明 |
| `web/pnpm-lock.yaml` | pnpm 锁文件 |
| `web/vite.config.ts` | `outDir: 'dist'`, `base: './'`, solid() 插件 |
| `web/tsconfig*.json` | TS 编译配置 |
| `web/src/**` | 全部 SolidJS 源码（main/App/Shell/API/i18n/store/components/views/styles/utils） |

### 5.2 改写

| 文件 | 改动 |
| --- | --- |
| `web/index.html` | 保留路径，内容改为 Vite 入口模板（gzip 体积不变） |
| `web/embed.go` | 最后一步：更新 `//go:embed` 路径列表（Vite hash 文件名 + assets/ 子目录） |
| `Makefile` | 新增 `web-build` / `web-dev` 目标；`build` 前置 `web-build` |
| `internal/core/httpapi/server.go` | 补全 `KORE_WEB_DEV=1` 反代逻辑（约 10 行） |
| `docs/DECISIONS/0006-*.md` | 加注：SolidJS 已覆盖 Vue3 方向，原文保留作历史 |
| `docs/FRONTEND.md` | 框架/构建链路段落更新为 SolidJS + Vite |
| `.agents/BOARD.md` | 新增主壳重构 + 面板插件两张任务卡 |
| `AGENTS.md` | 构建工具命令速查加 `pnpm -C web build` |

### 5.3 删除（阶段 1 完成后一次性）

| 文件 | 数量 | 条件 |
| --- | --- | --- |
| `web/*.js` | 60+ 个 | 全部组件通过验证 |
| `web/*.css` | 4 个 | 迁入 `src/styles/` |
| `web/i18n.js`, `web/i18n/*.js` | 3 个 | 迁入 `src/i18n/` |
| `web/node_modules/`, `web/.cache/` | — | pnpm 接管后废弃 |

### 5.4 不动（明确边界）

| 范围 | 说明 |
| --- | --- |
| `internal/core/**` | Go 业务逻辑零改动 |
| `cmd/kored/**` | 启动/安装逻辑零改动 |
| `internal/core/httpapi/server.go`（主静态托管分支） | 路径、缓存策略、不可变 hash 零改动 |
| 27 个插件仓 | ADR-0040 未来方案前仍按原生 JS 懒加载；面板插件是新仓，不影响现有插件 |
| `web/dist/**` | 路径结构在阶段 1 最后一次调整，embed.go 同步 |

## 6. 依赖清单（pnpm）

```json
{
  "dependencies": {
    "solid-js": "^2.0",
    "@solidjs/router": "^0.14"
  },
  "devDependencies": {
    "@solidjs/vite-plugin": "^0.3",
    "vite": "^8.0",
    "typescript": "^7.0"
  }
}
```

**理由**：
- `solid-js`：核心，编译期零运行时
- `@solidjs/router`：SolidJS 官方路由，hash 模式与现有 `shell.js` 路由行为一致（`#/<id>`）
- `@solidjs/vite-plugin`：SolidJS 官方 Vite 插件，JSX 编译
- 其他依赖（状态管理、UI 库、图表库等）**阶段 1 不引入**——主壳保持最小依赖，图表按 FRONTEND §13 用 Canvas 或 SVG 实现（ADR-0027 允许 ECharts5，但不强制；先不上）

## 7. 验收标准

阶段 1 声明完成前，以下五条必须同时满足：

1. **构建链路全绿**：`make web-build` exit 0 → `make build` exit 0（`embed.go` 路径已同步）
2. **首屏预算守住**：`find web/dist/assets -name '*.js' -o -name '*.css' | xargs gzip -9 -c | wc -c` ≤ 307200（G-03 红线）
3. **VM E2E 全绿**：隔离 VM（Ubuntu 24.04 / Rocky 9）上安装后：
   - 登录 → 概览 → 插件管理 → 软件商店 → 任意视图 → 退出登录，全路径无 404 / JS error / 死循环
   - `curl -s http://127.0.0.1:8787/-/healthz` → 200
4. **旧文件清零**：`ls web/*.js web/*.css web/i18n/` → 全部删除，仅剩 `web/src/**` + `web/dist/**`
5. **`make check` 21/21 段全绿**（含 `make frontend` 第 10 段）

## 8. 复审条件

出现以下任一信号即重开本 ADR：

1. SolidJS + Vite 首屏 gzip 实际产物 > 250 KB（预算余量耗尽）
2. Go build 因 `embed.go` 路径漂移连续 3 次触发 P0（构建顺序耦合需改 Makefile 为自动探测）
3. 面板插件 SolidJS 选型与插件仓技术栈统一需求冲突（27 仓已用 React/Vue）
4. 阶段 1 重写期间连续发现原生 JS 业务逻辑不可还原（须放弃 SolidJS，保留原生 JS）

---

**注**：本 ADR 不推翻 [ADR-0006](./0006-vue-embed-single-binary.md) 的 **go:embed 单二进制交付** 决策——那部分是正确的，SolidJS 只是替换其技术栈层。ADR-0006 的 Vue3 方向从未真正落地（仅规划），SolidJS 是首次把 ADR-0006 的"前端框架 + Vite + go:embed"链路真正跑通。

## 9. 实施记录（阶段 1，2026-12-23）

- **已落地**：`web/` 的 Vite + SolidJS + TS + pnpm 工程（`web/src/**`，45 个视图目录全部有真实实现、零占位）；`web/embed.go` 改为 `//go:embed all:dist`（本 ADR §4.4 预告的「embed 路径最后一步」——视图拆 chunk 后逐个列名必 404，HTTP 层 `handleAsset` 的单段/白名单后缀限制保证不扩大暴露面）；`Makefile` 的 `web-build` / `web-dist` 按需构建与 `make frontend` 新口径；G-33 可用性门禁换源 `web/src/**`（判据未放宽）。
- **验证（VM 内，独立 verifier）**：`pnpm -C web install/build`、`frontend-check`（首屏 94,646 B ≤ 307,200 B）、`go vet ./web/...`、`make build` 全 exit 0；全仓 `make check` 中与本轮相关的第 10/17/19/21 段通过（3 个阻断失败均为既有文档元信息、既有测试文件引用与 VM 快照缺兄弟仓，与本轮无关）；真实 Chromium E2E 12 视图零未捕获异常、G-28 双端截图 15 张（桌面 1440×900、手机 390×844）；隔离实例静态资源与懒加载 chunk 均 200、未知资源 404。
- **仍未完成**：旧 `web/*.js` / `web/i18n/*.js` 的一次性删除（§4.6）尚未执行；手机端只覆盖 login/dashboard/store 三页；深色主题与英文态未做浏览器实测；阶段 2 面板插件仓 `kore-plugin-panel` 未建。
- **证据**：`.agents/specs/0018-frontend-solidjs/`（inventory / conventions / integration-build2 / e2e-browser 等报告）与 `.agents/verify/screenshots/*-20261223.png`。

- **旧文件删除（2026-12-23，§4.6 收尾）**：68 个旧原生前端文件（62 个视图/壳 JS + 2 个 i18n 表 + 4 个 CSS）一次性删除；同轮同步 `frontend-check.sh` 过渡语法段、`copy-consistency-check.sh` 三个旧目标与夹具、29 条 Markdown 链接（证据文件降级为行内代码，活文档改指 `web/src/**`）。删除前把 `web/app.js` / `web/shell.js` 的在途改动导出到 `.tmp/legacy-inflight-backup/`（含 sha256）后丢弃。VM 内验证：构建、门禁、隔离实例冒烟见本批报告。
