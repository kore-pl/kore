> 状态: proposed · 归属: architect（panel-adr）· 更新: 2026-12-23 · 里程碑: M5
> ADR 状态: proposed（architect 起草，**待用户逐条确认**；OQ-1/2/3/13 已由用户拍板，其余未定）· 决策者: 用户 · 关联: [ADR-0078](./0078-server-management-panel-is-a-plugin.md)、[ADR-0040](./0040-plugin-ui-distribution.md)、[ADR-0080](./0080-main-web-framework-solidjs.md)、[ADR-0050](./0050-db-and-runtime-aggregation.md)、[ADR-0016](./0016-resource-budget-final.md)、[ADR-0023](./0023-zero-intrusion.md)、[ADR-0025](./0025-index-signing-redesign.md)、[ADR-0057](./0057-login-account-model.md)、[FRONTEND](../FRONTEND.md)、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md)、[Slint Spike 报告](../../.agents/specs/0019-panel-desktop/slint-spike.md)
> 纪律: 本 ADR 只做形态、分发与 UI 契约的裁决草案，**不改**任何 `.go` / `web/**` / 索引 / 插件仓 / 运行态，不建仓、不提交、不 push。`file:line` 相对 `kore` 仓根；跨仓路径单独标注。

# ADR-0081：面板 UI 契约与双端分发形态（T3 落地）

> **2026-12-23 修订**：用户已拍板 OQ-1「必须是 L3 协议插件」、OQ-2「两种东西并存不冲突」、OQ-3「桌面声明子集」，并补充「桌面也是一个插件啊」。上一版把「面板是插件」解读为分发层/宿主层（L1/L2），**已被否决**；本版按 L3 重新推导。L1/L2 只作为 L3 插件的分发与运行结果保留描述，不再作为「插件」成立与否的替代口径。

## 0. 结论摘要

| # | 问题 | 本版结论 |
| --- | --- | --- |
| Q1 | 面板插件的身份 | **两端都是 L3 协议插件**（用户拍板）：`panel-web`、`panel-desktop` 各有 `info.json` / 方法表 / lifecycle，由 supervisor 监管。GUI 不是 L3 进程——桌面 GUI 的会话归属与启动方式单列为 OQ-13（§4 Q1） |
| Q2 | 分发与安装 | 两个 L3 插件走现有 `plugins.json` / 商店 / 安装链；Web 资产随插件包进 `web/`，由内核托管。**内嵌主壳保留，面板是第二种 UI，不替换**（用户拍板，§4 Q2） |
| Q3 | UI 契约 | 契约先行、源码分离：`panel.ui.v1` 由插件方法返回，两端各自实现。**桌面声明子集**（用户拍板，清单见 §4 Q3） |
| Q4 | 认证 | 双端复用同一 Web 登录（账号+口令+验证码挑战+TOTP）；会话 cookie + CSRF 双提交；桌面 cookie 存钥匙串；远程走 HTTPS 反代/隧道。**待用户逐条确认**（OQ-4…OQ-7、OQ-10） |
| Q5 | 安全面 | L3 插件只持自有能力、不做管理 API 代理；GUI 直接以用户会话调内核 API（§4 Q5） |
| Q6 | 资源预算 | L3 面板插件属服务器常驻插件，**24 MiB 红线适用**；桌面 GUI 是客户端，另立预算（§4 Q6） |
| Q7 | 落地路线 | 先内核托管入口与 `panel-web` 插件，再并存入口，最后 `panel-desktop` 插件 + GUI（§5） |
| Q8 | 未决问题 | OQ-4…OQ-12 **保留推荐值、待逐条确认**；新增 OQ-13（桌面 GUI 会话归属）待拍板（§6） |

## 1. 背景

### 1.1 已生效的前提

- **ADR-0078 §3.4.1**：两种面板、两个独立插件仓，**两者都是插件、不是内核内置**，各自版本线与 CI（`0078:107-114`）。
- **ADR-0078 §3.4.2**：桌面端暂定 Rust + Slint + Material 3，T3 落地 ADR 定稿（`0078:116-146`）。
- **ADR-0080**：主壳已 SolidJS 化，阶段 1 完成（`0080:341-346`）；阶段 2 原本是单个 `kore-plugin-panel` 仓（`0080:9-12`）。
- **ADR-0040**：v1.0 前不补插件 iframe 分发链；插件 UI = 主壳懒加载视图（`0040:22-24`）。

### 1.2 2026-12-23 用户拍板（原文口径）

1. **OQ-1：不接受 L1/L2 解读，必须做 L3 协议插件**——面板必须是 `kore.plugin.v1` 受监管插件，有 `info.json` / methods。
2. **OQ-2：「2种东西啊，不冲突啊」**——面板插件与现有内嵌主壳是两种东西，**并存**，不是替换。
3. **OQ-3：桌面面板声明子集**——先做核心管理子集，明确列出不支持项。
4. **补充：「桌面也是一个插件啊」**——`kore-plugin-panel-desktop` 与 `kore-plugin-panel-web` 同属插件体系（可安装、有版本、走商店/索引），不能把桌面当成「面板之外的独立客户端」特殊对待。

### 1.3 核心张力（不是措辞问题）

L3 插件的进程由 supervisor 以系统账号 `kore-<id>` 启动，带 cgroup，无用户桌面会话（F1/F2）。桌面 GUI 窗口必须运行在用户自己的 Wayland 会话里（合成器、seat、输入法都在那里）。**这两个进程不能是同一个**。本文的处理原则是：

- **插件身份按用户拍板落 L3**，不退回 L2；
- **GUI 的进程归属如实写明**，并给出可行的分层方案（插件提供契约/资产/方法 + 用户会话侧 GUI）；
- 任何无法在技术上成立的环节（例如「由插件直接拉起 GUI」）**列为开放问题**，不擅自改成客户端模型。

### 1.4 范围

本文裁决形态、分发、UI 契约、认证、安全面、预算与路线；不实现、不建仓、不改代码。页面视觉稿与具体组件不在本文范围。

## 2. 事实核查（只读核实）

| # | 事实 | 证据（file:line） | 含义 |
| --- | --- | --- | --- |
| F1 | 协议插件 = 独立进程 + 独立 UDS + 降权 `kore-<id>` + cgroup | `docs/PLUGIN-PROTOCOL.md:29`、`:592`；`supervisor/demote.go:13-14`、`:47`；`supervisor/start.go:151`、`:184-192` | L3 的进程模型是服务器侧服务，不是桌面 GUI |
| F2 | 插件进程以系统账号运行、清空补充组、无显示会话 | `supervisor/demote.go:47`；`supervisor/start.go:184-192` | 插件进程不能直接开 GUI 窗口 |
| F3 | 面板当前焊死在内核；`serve` 无 `--no-web` | `web/embed.go:32`；`httpapi/server.go:659-660`；`cmd/kored/flags.go:10-30` | T2/T3 未实现 |
| F4 | 插件 UI 当前 = 主壳懒加载视图；`/plugin-assets/` 不存在 | `0040:22-24`；`docs/FRONTEND.md:76`、`:105-113` | 面板插件 UI 需要新的托管入口 |
| F5 | 协议已预留 `info.json.web`，但无运行期消费者 | `docs/PLUGIN-PROTOCOL.md:29`、`:76`；`installer/installer_test.go:38` | 可作为面板 Web 资产的载体，需补内核侧 |
| F6 | 索引每个 `id@version` 只允许一个 sha256 / download_url | `../kore-plugins/index/plugins.json:1-16`；`validate-index.sh:70-80`；`sign-index.sh:5-14`；`market/verify.go:16` | L3 插件可进，但多平台 GUI 产物不能进同一插件条目 |
| F7 | `versions.lock.json` 是 `id@version → sha` 账本 | `../kore-plugins/scripts/validate-index.sh:111` | 同上 |
| F8 | 登录已支持账号 + 口令 + 验证码挑战 + TOTP | `httpapi/handlers_auth.go:20-30`、`:43`、`:157-178`；`auth/security.go:36-43` | 双端复用同一登录 |
| F9 | `kore_session`：HttpOnly、SameSite=Strict、默认 7 天滑动、绝对上限 30 天 | `auth/session.go:24`、`:27-29`、`:746-763`；`docs/SECURITY.md:89-95` | 桌面需要持久 cookie jar |
| F10 | CSRF 双提交：`kore_csrf`（非 HttpOnly）+ `X-Kore-CSRF` | `httpapi/middleware.go:169-170`、`:210-240`；`docs/SECURITY.md:171-178` | 桌面必须同时存 cookie 与 header 值 |
| F11 | API token：Bearer、read/admin、默认 90 天、可绑 CIDR | `auth/security.go:550-595`；`docs/SECURITY.md:153` | 适合自动化，不宜作面板默认 |
| F12 | 内核不终结 TLS；MVP `server.addr` 只许 `127.0.0.1:<port>` | `config/checks.go:12-24`；`config/validate.go:39-44`；`docs/SECURITY.md:100` | 远程 GUI 必须经反代/隧道 |
| F13 | 资源红线面向服务器常驻进程 | `0016-resource-budget-final.md:18-23`；`AGENTS.md` G-03 | L3 面板插件受 24 MiB 约束 |
| F14 | 零侵入豁免清单只有 5 项 | `0023-zero-intrusion.md:104-114` | 插件安装只能落安装目录内 |
| F15 | Slint spike：10.0 MiB / 22.4 MiB / 无数据表格 / IME·a11y 未验 | `slint-spike.md:47-52`、`:56-61` | 桌面 GUI 只能是轻量原生子集 |
| F16 | 主壳已 SolidJS：`web/src/**` 493 源文件、46 视图目录 | `web/src/**`；`0080:341-346` | Web 面板 UI 可复用 |
| F17 | 插件包结构固定为 `info.json` + `bin/<id>` + 可选 `web/` | `docs/PLUGIN-PROTOCOL.md:29` | 桌面 GUI 二进制不能作为插件包内的第二产物，须独立发布资产 |

## 3. 术语与显式模型

| 层 | 名称 | 定义 | 与「插件」的关系 |
| --- | --- | --- | --- |
| L1 | 分发制品 | 已验签目录中的一条记录（插件或 GUI 客户端） | L3 插件的分发结果 |
| L2 | 面板宿主 | 渲染 UI 的运行时：浏览器 / 桌面 GUI | L3 插件的表现层 |
| **L3** | **协议插件** | `kore.plugin.v1` 的受监管服务器进程（F1） | **用户要求的身份（OQ-1）** |
| L4 | UI 贡献 | 其它插件向宿主注册视图 | v1 不做 `panel.view.v1`；插件视图仍由主壳承载 |

**一句话**：L3 是身份，L1/L2 是它的分发与表现，不是替代品。本文不再使用「面板只是 L1/L2」的表述。

### 3.1 双端模型

```text
服务器（kored + supervisor）
  ├─ panel-web 插件进程（L3, lazy）── web/ 资产 ──► 内核 /plugin-assets/panel-web@<ver>/
  │                                                   └─► 浏览器（Web GUI，同一用户会话）
  └─ panel-desktop 插件进程（L3, lazy）── manifest/tokens/messages/config/client.info
                                                      ▲
用户桌面                                               │ HTTP(S) + 会话/CSRF
  └─ panel-desktop GUI（Slint 进程，非插件）───────────┘
       └─► 直接调用 /api/v1/*（管理操作不经插件代理）
```

- **Web 面板**：L3 插件提供 Web 资产与契约方法；浏览器是 GUI。插件与 GUI 都在服务器/浏览器两侧，容易成立。
- **桌面面板**：L3 插件在服务器侧提供契约、资产元数据、配置与兼容检查；Slint GUI 在用户会话侧渲染并调用内核 API。**GUI 不是 L3 进程**，这是 F1/F2 的物理结果。
- **产品口径**：桌面面板 = L3 插件 + 其 GUI 客户端（同一仓库、同一版本线）；GUI 是插件的表现层，类似浏览器之于 Web 面板。插件是可安装/出现在商店的单位。
- **它不是「面板之外的独立客户端」**：GUI 启动必须先调 `panel-desktop.manifest`；插件未安装/未启用时 GUI 拒绝渲染（显示「面板插件未启用」），不降级成裸 API 客户端。管理调用仍由 GUI 直接发往内核，不经插件代理（Q5）。

## 4. 决策

### Q1 身份模型：两端都是 L3 协议插件

**裁决（用户拍板 OQ-1，本文据此落地）**：`panel-web` 与 `panel-desktop` 都是普通 `kore.plugin.v1` 插件包，由 `kored` 安装、启用、监管、出现在插件列表与商店。

#### 4.1.1 `info.json` 形态

`info.json` 必填 9 项内核最小集（`PLUGIN-PROTOCOL.md:48` §3.1）与 G-17 的 14 项商店口径全部具备；两端字段值如下（`<id>` 分别为 `panel-web` / `panel-desktop`）：

| 字段 | `panel-web` | `panel-desktop` | 说明 |
| --- | --- | --- | --- |
| `id` / `name` / `version` | `panel-web` / Web 管理面板 / `0.1.0` | `panel-desktop` / 桌面管理面板 / `0.1.0` | 版本各自独立 |
| `protocol` | `kore.plugin.v1` | 同左 | 主版本唯一 |
| `requires_kore` | `>=0.1.20 <0.2.0` | 同左 | 与内核版本区间 |
| `lifecycle` | `lazy` | `lazy` | 见 4.1.3 |
| `idle_timeout_s` | `300` | `300` | 60–1800 合法 |
| `entry` | `bin/panel-web` | `bin/panel-desktop` | 固定 `bin/<id>` |
| `capabilities` | `["panel-web:ui"]` | `["panel-desktop:ui"]` | 仅自有能力，无 6 项特权能力 |
| `method_capabilities` | 省略 | 省略 | 所有方法均为自有能力 |
| `resources` | `memory_mb:12` / `cpu_quota:"10%"` / `pids_max:32` | 同左 | 4–12 MiB 合法 |
| `triggers` | `invoke:manifest`、`invoke:tokens`、`invoke:messages`、`invoke:config.get`、`invoke:config.set`、`invoke:health` | 同上 + `invoke:client.info` | 空数组合法但这里不空 |
| `depends_on` / `conflicts` | `[]` / `[]` | `[]` / `[]` | 两插件可共存 |
| `scenario_tags` | `["ops"]` | `["ops"]` | 能力族标签 |
| `size_bytes` | `0`（发版回填） | `0` | 仓库内占位 |
| `depth_level` | `production` | `production` | 必须过故障注入与边界测试；面板失败不得影响主壳 |
| `requires_root` | `false` | `false` | 无 root 动作 |
| `store_visibility` | `public` | `public` | 商店可见 |
| `web` | `{"entry":"web/index.js"}` | 省略 | 桌面 GUI 不走 web 段 |

#### 4.1.2 方法表（最小面）

方法名一律带插件域前缀（`PLUGIN-PROTOCOL.md` §7.2.1；调用路径 `POST /api/v1/invoke/<id>/<id>.<action>`）：

| 方法 | 用途 | 读写 | 备注 |
| --- | --- | --- | --- |
| `<id>.manifest` | 返回 `ui_contract` / `api_contract` / `min_client_version` / `pages[]` / `unsupported[]` / 令牌与文案哈希 | 读 | 桌面 GUI 启动时先调它做兼容检查 |
| `<id>.tokens` | 返回 `tokens.json`（设计令牌） | 读 | 可按版本缓存 |
| `<id>.messages` | 返回 `{locale, entries:[{key,text}]}` 文案表 | 读 | 中文字段必须齐全 |
| `<id>.config.get` | 读面板偏好（主题/密度/默认页） | 读 | 只读插件自己的数据目录 |
| `<id>.config.set` | 写面板偏好 | 写 | 只写自己的数据目录 |
| `<id>.health` | 返回插件版本、契约版本、资产哈希、就绪状态 | 读 | 不返回任何密钥 |
| `panel-desktop.client.info` | 返回桌面 GUI 最新版本 + 各平台产物的 `{platform,download_url,sha256,size_bytes}` | 读 | 只给元数据，不下载 |

**明确不做的方法**：任何跨插件聚合、代理、转发（`panel.*` 不得成为第二个 `/api/v1/invoke`）、任何宿主文件读写、任何 root 动作。聚合归 UI，见 ADR-0050（`0050:88-104`）。

#### 4.1.3 lifecycle 三值裁决

| 值 | 判定 | 理由 |
| --- | --- | --- |
| `resident` | **否决（v1）** | 面板插件没有长期内存状态；常驻会占掉 ≤3 个常驻槽位之一，违背资源零侵占 |
| **`lazy`** | **采纳** | 首次 invoke 冷启，空闲 `idle_timeout_s=300` 后退出；UI 会话期间多次调用不需要反复冷启 |
| `oneshot` | **否决** | 一次 UI 会话会多次调用 manifest/tokens/messages/config；每次冷启浪费且增加延迟 |

#### 4.1.4 GUI 进程模型：事实、分层方案、待确认项

**事实（不可绕过）**：L3 插件进程以 `kore-<id>` 系统账号运行，没有用户的 Wayland 会话与显示（F1/F2）。Slint/GUI 窗口必须在用户会话内创建。**因此 GUI 进程不能是 L3 插件进程本身。**

**分层方案（本文建议，OQ-13 待确认）**：

1. **L3 层（服务器）**：插件提供 `manifest` / `tokens` / `messages` / `config` / `client.info`，并（Web 端）提供 `web/` 资产。它是可安装、可禁用、有版本、进商店的单位。
2. **GUI 层（用户会话）**：Slint 进程由用户启动（应用菜单、托盘或 URL scheme），登录后拉取 `manifest`，渲染桌面子集，直接调用内核 API。它是插件的表现层，不是第二个插件。
3. **启动器（OQ-13 已拍板 A+B）**：GUI 由用户启动（应用菜单/托盘），并注册 `kore-panel://` URL scheme，由浏览器/主壳链接触发 OS 拉起 GUI。**插件进程不直接拉起 GUI**（无用户会话，C/D 已否决）。
4. **远程场景**：L3 插件在服务器，GUI 在用户机器，经 HTTPS 反代/隧道连接；**本机场景同构**，只是回环地址。两种场景没有第二套模型。

**为什么不能「由插件拉起本地壳」**：插件进程没有用户会话，`fork/exec` 出的 GUI 也拿不到 Wayland socket、seat 与输入法；即使同机也会显示失败。若一定要插件触发 GUI，需要用户会话侧的代理（systemd --user unit / D-Bus activation / 托盘守护），这些都是安装目录外的新文件与新进程，必须先改 ADR-0023 并单独评审。**列为 OQ-13，不擅自选。**

**若用户要求 GUI 进程本身也是受监管插件**：那等于要求 supervisor 在用户会话里运行插件，牵动多用户、权限与会话模型，必须另开 ADR；本文不做，也不假装能做到。

**被否决的具体选项**：面板插件以 `resident` 常驻只为等 GUI；插件直接 `exec` GUI；把桌面 GUI 定义为「非插件」（用户已明确否决）；用 webview 让 GUI 变成插件进程的一部分（0078 §3.4.3 已否，且仍需显示会话）。

### Q2 分发、安装与并存

**裁决（OQ-2 用户拍板 + 分发事实）**：

1. **两个 L3 插件都走现有插件分发链**：`kore-plugins/index/plugins.json` → ed25519 验签 → `POST /api/v1/store/install` / `kored install --package` → `<pluginRoot>/<id>/<version>/`。不新建面板专用插件索引。
2. **Web 资产随插件包 `web/` 分发**：内核补 `/plugin-assets/<id>@<ver>/` 托管（ADR-0040 §4.7 的未来方案，现在由面板插件触发）。v1 **只对显式允许的面板插件**开放该路由（配置 `panel.web_plugin_ids`，默认空，安装面板时由管理员确认写入），不对所有声明 `web` 的插件开放；通用插件 UI 仍按 ADR-0040 的主壳视图模型。
3. **桌面 GUI 产物不进插件包**（F17）：它是同一仓库的独立发布资产。推荐用 `kore-plugins/index/panel-clients.json` 登记 `{plugin_id, platform, version, download_url, sha256, size_bytes, requires_kore, min_plugin_version}`；**OQ-8 待用户确认**是否采用同一目录还是独立官网。
4. **版本线**：`panel-web` 与 `panel-desktop` 插件各自 semver 独立（0078 §3.4.1）。桌面 GUI 与其插件同一 tag/版本（v1），`manifest.min_client_version` 表达兼容下限；若将来 GUI 独立发版，再拆 `client_version`。
5. **安装落点 / 零侵入**：插件走既有 `<pluginRoot>/<id>/<version>/`（安装目录内，满足 ADR-0023）；GUI 由用户 OS 安装，不写 kore 安装目录、不新增 `/etc` 路径 / 系统用户 / unit。

**并存策略（两种东西，不冲突）**：

| 产品 | 载体 | 用户入口 | 默认 |
| --- | --- | --- | --- |
| 主壳（现有） | `kore` embed `/` + `/assets/` | `http://127.0.0.1:8787/` | **保持默认**，所有现有插件视图继续在这里 |
| Web 面板（新） | `panel-web` L3 插件 + 浏览器 | 主壳顶栏「面板」入口 → `/plugin-assets/panel-web@<ver>/web/index.html`（新标签） | 非默认；配置 `panel.default_entry: shell`（默认）可改 `panel` |
| 桌面面板（新） | `panel-desktop` L3 插件 + Slint GUI | 用户桌面的应用菜单 / 托盘 | 独立应用，不进服务器入口 |

- 不写「替换后删除旧壳」：主壳是长期并存的第二种 UI，不是迁移过渡物。
- 面板禁用/未安装：主壳入口隐藏，`/plugin-assets/` 该插件 404，主壳不受影响。
- 默认指向由配置 `panel.default_entry` 控制，默认 `shell`；改 `panel` 只影响 `/` 的跳转，不删除主壳。
- **被否决**：面板替换主壳并删除旧壳（用户明确「不冲突」）；面板完全独立于插件体系（OQ-1/「桌面也是插件」否决）；双端面板各自另立索引（与插件体系重复）。

### Q3 UI 契约与桌面声明子集

**裁决：契约先行、源码分离。** 共享 IA、设计令牌、API 映射、文案键、页面状态与验收清单；不共享组件源码（SolidJS TSX 与 Slint DSL 无可共享运行时）。

**`panel.ui.v1` 契约**（建议由 `kore/spec/panel-ui/v1/` 维护，插件仓按版本 vendor 并校验哈希；契约是规范与数据，不是插件前端代码，不违反 G-13）：

| 文件 | 内容 | 强制 |
| --- | --- | --- |
| `ia.json` | 导航分组、页面 id、顺序、标题键、每页 API、最小能力 | 必须 |
| `tokens.json` | 颜色/间距/字号/行高/圆角/层级/动效时长 | 必须 |
| `api-map.json` | HTTP 方法/路径/类型名/错误码/是否需 CSRF | 必须 |
| `messages/zh-CN.json`（+ `en-US.json`） | 文案键 | 中文必须，英文建议 |
| `page-states.json` | loading/empty/error/denied/success 规则 | 必须 |
| `acceptance.md` | 每页验收清单（含 G-28） | 必须 |
| `unsupported.json` | 未实现页面 id + 原因 | 必须（桌面） |

- 生成：`tokens.json` → Web `tokens.css`、桌面 `tokens.slint`；生成物禁手改，CI 比对哈希。
- 运行时：`<id>.manifest` 返回契约版本与哈希；GUI 不匹配时拒绝渲染并给"此面板需要 kore X–Y / 契约 Z"的人话。
- 文案：源码不得硬编码用户可见字符串；键集合必须是契约子集，中文全覆盖。

**桌面 v1 子集（按现有视图挑核心项）**：

| 支持 | 说明 |
| --- | --- |
| 登录 / 服务器连接 | 账号+口令+验证码挑战+TOTP；多服务器分区 |
| `dashboard` | 概览：系统信息、插件计数、健康摘要（只读） |
| `plugins` | 已装插件列表、启用/禁用、详情（只读字段 + 状态） |
| `store` | 商店浏览、安装/升级（走现有 API，带确认） |
| `monitor` | 监控指标（只读，简单折线/数值；不做复杂图表） |
| `logs` | 日志与审计（只读、筛选、分页） |
| `settings` | 账户与安全（改密/2FA/会话）、主题、关于 |
| `health` | 健康检查与版本信息（只读） |

**桌面明确不做（v1）**：文件管理、终端、数据库/Redis、站点、SSL、DNS、防火墙、SSH Guard、WAF、容器、应用部署、运行环境、备份、计划任务（写）、日历、宏、迁移、注册表、报表、快照、系统配置、拓扑、发现、Webhook、用户中心、配置漂移、故障演练、磁盘分析、批量操作、慢查询、日志告警、证书生命周期、告警规则，以及**任何插件贡献的 UI**（`panel.view.v1`）。

**不做原因（分组）**：需要富文本/代码编辑器；需要终端模拟；需要大数据表格或复杂图表；需要多步破坏性操作确认链；依赖插件自带 Web UI；Slint Material 无数据表格（F15）且 IME/a11y 未验证。每个不支持项在 `unsupported.json` 写明 id + 原因，并在 GUI 里给「在 Web 面板中打开」链接，不静默隐藏。

**与 ADR-0040 的边界**：v1 不做 `panel.view.v1`；插件视图继续由主壳承载（ADR-0040 现状）。面板只渲染面板自有页面。若将来要让插件向面板贡献视图，另立 ADR。

**面板可关闭（T2）**：`serve --no-web`（或 `panel.enabled:false`）不注册 `/` 与 `/panel-assets/*` 静态路由；API/UDS/CLI 不受影响；主壳与面板的关系按 Q2 的并存口径处理。

### Q4 认证：桌面 GUI 登录、会话、CSRF、远程连接、token 存储

**总裁决：双端 GUI 复用同一套 kore Web 登录，不引入第二套身份。L3 插件不参与认证，也永远看不到用户口令。**

| 子问题 | 采纳 | 否决与依据 |
| --- | --- | --- |
| 登录入口 | `POST /api/v1/auth/login`（账号+口令+验证码+OTP） | 否决桌面专用端点/设备码：新增协议面与审计分叉（F8） |
| 凭据形态 | 会话 cookie + CSRF 双提交 | 否决长期 admin API token 作默认（90–365 天、绕过验证码/2FA/限速，F11）；否决桌面保存口令 |
| token 存储 | OS 钥匙串：只存 `kore_session` + `kore_csrf`，按服务器 origin 分区，登出即删 | 否决仅内存为默认（每次重登）；0600 文件仅作钥匙串不可用时的显式兜底 |
| 远程连接 | HTTPS 反代 / SSH 隧道 | 否决明文远程；否决 v1 内核直接监听非回环并终结 TLS（需独立内核 ADR，F12）；否决桌面自带 web server |
| 证书信任 | 系统信任库 + 可选 SPKI pin（每服务器、显式确认、可撤销） | 否决「信任所有证书」 |
| 2FA / 验证码 | 与 Web 同等：`E_CAPTCHA_REQUIRED` 时取图、填 OTP | 必须；否则桌面是最弱环 |

**关键细节**：登录体 `{username,password,otp,captcha_id,captcha_answer}`（`handlers_auth.go:20-30`），顺序 账号→验证码→口令→OTP→签发（`:43`、`:157-178`）；验证码 `GET /api/v1/auth/captcha` 返回 `{id,image,text_question,expires_in}`，`image` 为 `data:image/png;base64,...`（`handlers_captcha.go:14`、`:35-62`；`auth/captcha.go:155`）；挑战响应 `428 E_CAPTCHA_REQUIRED` / `401 E_CAPTCHA_INVALID`（`handlers_captcha.go:18-19`、`:64-76`）；`kore_session` 与 `kore_csrf` 语义见 F9/F10；写请求带 `X-Kore-CSRF`；401 显示登录页不静默重试；多服务器不共享 cookie。

### Q5 安全面

| 威胁 | 收敛 | 残余 |
| --- | --- | --- |
| 本地会话窃取 | 钥匙串、短 TTL、服务端可踢会话、2FA | 同 uid 恶意进程可读钥匙串 |
| 面板插件变成提权代理 | **插件只持自有能力**；管理操作由 GUI 直接调 `/api/v1/*`，不经插件代理 | 若 GUI 有漏洞，等同浏览器会话失守 |
| Web 面板同源 XSS | 仅对显式允许的面板插件开放 `/plugin-assets/`；CSP；无第三方脚本；版本化 immutable 资产；安装时明示"面板享有当前会话全部权限" | 面板即管理员 UI，XSS = 管理员失守 |
| 供应链 | 插件索引签名 + sha256；GUI 独立发布签名密钥（不复用索引私钥） | 维护者密钥泄漏 |
| 日志泄漏 | 禁止记录 `Authorization`/`Cookie`/`set-cookie`/OTP/口令；错误只记状态码与 request id | 用户自行截图 |
| 中间人 | 默认系统信任库；首次连接显示 origin+指纹；可选 pin；无"跳过校验" | 用户 pin 错指纹 |

- **最小权限**：L3 插件的能力是自有能力（`panel-web:ui` / `panel-desktop:ui`），不含 6 项特权能力；`method_capabilities` 为空。GUI 以用户会话直接调 API，插件不代理。破坏性操作走既有 confirm-token / root-action。
- **审计**：插件 invoke 与 GUI 的 API 调用都落既有审计；GUI 用固定 UA `kore-panel-desktop/<ver> (<os>)`，不新增身份字段；无遥测（G-10）。

### Q6 资源预算

| 对象 | 预算 | 数值 | 依据 |
| --- | --- | --- | --- |
| L3 面板插件进程 | 单常驻插件红线 | **≤24 MiB**（目标 12；声明 `memory_mb:12`） | ADR-0016；G-03 |
| Web 面板首屏 | 前端首屏 gzip | ≤300 KiB | G-03；`docs/FRONTEND.md:247-263` |
| 桌面 GUI 包体 | 客户端预算（新立） | ≤15 MiB / 平台（目标 10） | 0078 §3.4.2（`0078:132`）；spike 10.0 MiB |
| 桌面 GUI RSS | 客户端预算（新立） | 目标 ≤32 MiB，红线 ≤48 MiB | spike 22.4 MiB；留表格/字体余量 |
| 桌面冷启动 | 客户端预算 | ≤1 s（目标 300 ms） | spike 只测到窗口 show |

- L3 插件是服务器进程，**24 MiB 照常适用，不因"面板"豁免**；桌面 GUI 不是服务器进程，不受 24 MiB 约束，但受新立的客户端预算。
- 超红线判未完成；红线与目标之间记 WARN（与 G-03 同口径）。

## 5. 落地路线

| 步 | 写域 | 交付 | 验证判据 |
| --- | --- | --- | --- |
| S0 | `kore/docs/`、`.agents/specs/0019-panel-desktop/` | 本 ADR + 报告 + `panel.ui.v1` 契约文本 | 用户确认 OQ-13 与关键 OQ；`make docs-check` |
| S1 | `kore` 内核 | `/plugin-assets/`（显式允许列表）、`web` 段消费、`--no-web`、面板入口配置 | 隔离实例：装/启/停插件；资产 200/未知 404；未登录 401；`make check` 相关段 |
| S2 | `kore-plugin-panel-web`（新仓） | Go L3 插件（info.json + 方法）+ 从 `web/src` 抽取的 SolidJS UI | 插件安装/启用/lazy 退出/RSS；build；首屏 ≤300 KiB；VM E2E；G-28 |
| S3 | `kore` + panel-web | 并存入口：主壳「面板」链接、`panel.default_entry` 默认 shell | 面板禁用不影响主壳；默认不跳转；无旧壳删除 |
| S4 | `kore-plugin-panel-desktop`（新仓） | Go L3 插件 + Slint GUI（桌面子集） | 真实 Wayland：IME、Orca/a11y、表格、RSS、钥匙串、远程 HTTPS；Windows/macOS CI |
| S5 | `kore-plugins` + 两仓 | `plugins.json` 两条 L3 条目；GUI 产物目录（OQ-8）；市场页 | `validate-index` 全绿；签名验证；sha 逐一一致；兼容区间正确 |

**与 ADR-0080 的关系**：`web/src/**` 是 Web 面板 UI 的起跑线，复制/迁移到 `panel-web` 仓；`kore` 主壳**不删除**（OQ-2 并存）。0080 阶段 2 的 `kore-plugin-panel` 细化为 `panel-web` + `panel-desktop` 两个 L3 插件仓。

## 6. 未决问题

**已拍板（记录，不再问）**：OQ-1 = 必须 L3；OQ-2 = 并存；OQ-3 = 桌面声明子集。

| id | 问题 | 选项 | 推荐（待确认） | 翻转影响 |
| --- | --- | --- | --- | --- |
| OQ-4 | v1 是否支持远程连接服务器？ | 需要 / 本机优先 | 本机优先，远程走反代 | 需要则接受 HTTPS 反代或另开内核 TLS ADR |
| OQ-5 | Web 面板与 API 同源可接受？ | 同源 / 独立 origin | 同源（v1） | 独立 origin 需 CORS/token/桥 |
| OQ-6 | 桌面凭据存哪里？ | 钥匙串 / 文件 / 不记住 | 钥匙串，文件兜底 | 文件降低本地安全性 |
| OQ-7 | 面板禁用后 `/` 与入口如何表现？ | 404+提示 / 最小登录页 / 入口隐藏 | 入口隐藏 + 404 | 回退旧壳语义不同 |
| OQ-8 | 桌面 GUI 产物走 `panel-clients.json` 还是独立官网？ | 同目录 / 独立渠道 | 同目录 | 独立渠道需另一套版本真源 |
| OQ-9 | 桌面视觉：Material 3 还是 kore 令牌重做？ | Material 3 / 令牌重做 | 令牌重做 | 影响工期与审美 |
| OQ-10 | 是否提供只读模式（read token）？ | 提供 / 不提供 | 不提供（v1） | 多一套连接与 UI 状态 |
| OQ-11 | 是否允许第三方开发面板插件？ | 官方 / 第三方 | 官方（v1） | 第三方引入信任与签名策略 |
| OQ-12 | 是否需要面板离线安装包？ | 需要 / 不需要 | 需要 | 影响安装入口与文档 |
| **OQ-13** | **桌面 GUI 的会话归属与启动方式**：GUI 进程在用户会话、由用户启动；是否要插件触发启动（URL scheme / 用户会话代理 / D-Bus）？是否接受 GUI 不是 L3 进程这一事实？ | A 用户启动；B URL scheme；C 用户会话代理；D 要求 GUI 本身受监管 | **已拍板（2026-12-23）：A + B**——GUI 由用户启动，并注册 `kore-panel://` URL scheme 供主壳/浏览器拉起；不接受 C/D（插件进程不直接拉起 GUI） | 选 C/D 需改 ADR-0023 或 supervisor 会话模型，必须另开 ADR（用户已否决） |

## 7. 影响面

| 范围 | 影响 | 状态 |
| --- | --- | --- |
| `kore` 内核 | `/plugin-assets/` 允许列表、`web` 段消费、`--no-web`、入口配置 | 未实现（S1） |
| `kore/web/**` | 保留主壳；新增「面板」入口 | 未改（S3） |
| `kore-plugins` | `plugins.json` 增两条 L3 条目；GUI 产物目录待 OQ-8 | 未改（S5） |
| 两个面板仓 | `kore-plugin-panel-web`、`kore-plugin-panel-desktop` | 均未建；规划未建，不计已交付（G-06） |
| 文档 | FRONTEND §4/§9、PLUGIN-PROTOCOL §3.1、0078/0080/0040 交叉引用 | 待同步（§9） |
| 运行态 | 无改动 | 遵守 G-29 |

## 8. 复审条件

1. 用户对 OQ-13 选择 C/D（插件触发 GUI 或 GUI 本身受监管）——需要改 ADR-0023 或 supervisor 会话模型；
2. Slint spike 证伪条件①（需 web 内容/富文本）、②（渲染/IME/a11y）、③（包体/内存/构建链）、④（停更/许可/维护）任一确认（`0078:143-146`、`slint-spike.md:54-61`）；
3. 桌面子集被用户判定不足，或要求全对等；
4. 用户要求独立 origin 的 Web 面板，或第三方面板插件；
5. 远程连接成为 v1 硬需求且不接受反代/隧道；
6. 首屏或桌面预算被实测突破；
7. `panel.ui.v1` 主版本或 `requires_kore` 语义变化；
8. 出现"面板只能通过 UI 完成、CLI/API 做不到"的能力（违反 0078 §3 推论 1/2）；
9. `/plugin-assets/` 无法在只对面板插件开放的前提下安全托管，或必须对所有插件开放。

## 9. 同步清单

| 落点 | 动作 |
| --- | --- |
| `docs/DECISIONS/0081-panel-ui-contract.md` | 本轮修订（proposed；L3 口径） |
| `.agents/specs/0019-panel-desktop/adr-draft.md` | 本轮修订：裁决摘要 / 被否项 / 问题清单 / 下一步 |
| `0078-server-management-panel-is-a-plugin.md` | 待办：§3.4.1 指向本文的 L3 落地口径 |
| `0080-main-web-framework-solidjs.md` | 待办：阶段 2 更名为 `panel-web` + `panel-desktop` 两个 L3 插件仓 |
| `0040-plugin-ui-distribution.md` | 待办：`/plugin-assets/` 对面板插件的窄口径与 `panel.view.v1` 边界 |
| `docs/FRONTEND.md` | 待办：§4 插件 UI、§9 构建与托管 |
| `docs/PLUGIN-PROTOCOL.md` | 待办：§3.1 `web` 段与面板托管的关系 |
| `kore-plugins/docs/` 与脚本 | 待办：GUI 产物目录（OQ-8 后） |
| `.agents/LOG/DECISIONS.md` | 待办（G-23）：记录 OQ-1/2/3 拍板与 OQ-13 |
| `docs/PLUGIN-CATALOG.md` §6 / `docs/ROADMAP.md` | 待办：计数分两层 |
| `.go` / `web/**` / 索引 / 插件仓 / 运行态 | 本轮不动 |

> **实施记录（S3 并存入口，2026-12-23，implementer `s3-entry`）**：内核侧新增配置 `panel.default_entry`（`shell` 默认 / `panel`，非法值退出码 2，冷字段）与 `GET /` 的 302 分支——面板入口可用且请求已登录时跳转，否则回退 200 主壳；主壳路由未删除。`GET /api/v1/system/info` 增 `panel{default_entry,entry_url}` 只读投影，主壳顶栏按 `entry_url` 渲染「面板」入口（新标签打开 `/plugin-assets/<id>@<version>/index.html`，无入口时完全不渲染），`default_entry=panel` 但入口不可用时页面显示回退提示。入口按 `panel.web_plugin_ids` 顺序选择，内核与前端都不硬编码插件名。`panel.web_plugin_ids` 语义未变。验证证据见 `.agents/specs/0018-frontend-solidjs/s3-entry.md` 与同目录 `evidence/ubuntu-noble/s3-entry/`。
