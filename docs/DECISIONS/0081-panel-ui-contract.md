> 状态: proposed · 归属: architect（panel-adr）· 更新: 2026-12-23 · 里程碑: M5
> ADR 状态: proposed（architect 起草，**待用户拍板**；未拍板前任何条款都不是既定决策）· 决策者: 用户 · 关联: [ADR-0078](./0078-server-management-panel-is-a-plugin.md)、[ADR-0040](./0040-plugin-ui-distribution.md)、[ADR-0080](./0080-main-web-framework-solidjs.md)、[ADR-0050](./0050-db-and-runtime-aggregation.md)、[ADR-0016](./0016-resource-budget-final.md)、[ADR-0023](./0023-zero-intrusion.md)、[ADR-0025](./0025-index-signing-redesign.md)、[ADR-0057](./0057-login-account-model.md)、[FRONTEND](../FRONTEND.md)、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md)、[Slint Spike 报告](../../.agents/specs/0019-panel-desktop/slint-spike.md)
> 纪律: 本 ADR 只做形态、分发与 UI 契约的裁决草案，**不改**任何 `.go` / `web/**` / 索引 / 插件仓 / 运行态，不建仓、不提交、不 push。`file:line` 相对 `kore` 仓根；跨仓路径单独标注。

# ADR-0081：面板 UI 契约与双端分发形态（T3 落地）

## 0. 结论摘要（给赶时间的人）

| # | 问题 | 本文建议的裁决 |
| --- | --- | --- |
| Q1 | 面板插件的身份 | **分发层插件 + 运行形态分离**：Web 面板 = 内核托管的服务端静态制品；桌面面板 = 用户桌面会话里的独立客户端。两者都不是 `kore.plugin.v1` 的受监管插件进程（§4 Q1） |
| Q2 | 分发与安装 | **同一索引仓、同一签名信任根、独立的 `index/panels.json`**；Web 资产由 kore 装到 `<install>/data/panels/` 并由内核托管；桌面制品只登记、不由服务器安装（§4 Q2） |
| Q3 | UI 契约 | **契约先行、源码分离**：共享信息架构（IA）、设计令牌、API 映射与文案键；不共享组件源码。`panel.ui.v1` 为独立契约（§4 Q3） |
| Q4 | 认证 | **双端复用同一 Web 登录**（账号 + 口令 + 验证码挑战 + TOTP）；会话 cookie + CSRF 双提交；桌面端 cookie 存系统钥匙串；远程走 HTTPS 反代 / SSH 隧道，内核不终结 TLS（§4 Q4） |
| Q5 | 安全面 | 面板持有管理员会话 = 与浏览器同等权限；以钥匙串、短会话、签名发布、显式安装确认、审计 UA 标识收敛（§4 Q5） |
| Q6 | 资源预算 | **24 MiB 红线只约束服务器常驻进程**；Web 面板受首屏 300 KiB 约束；桌面客户端另立预算（包 ≤15 MiB / RSS 目标 ≤32 MiB）（§4 Q6） |
| Q7 | 落地路线 | **先 Web 面板仓**（复用现有 SolidJS），再做内核托管入口，最后桌面面板；每步有验证判据（§5） |
| Q8 | 未决问题 | 12 项产品问题单列，**由用户拍板**，本文不替选（§6） |

> 本文是 `proposed`。上表是**建议**，不是已生效的裁决；§6 的任一问题翻盘都可能改写对应建议。

## 1. 背景

### 1.1 已生效的前提

- **ADR-0078 §3.4.1**：Web 与桌面两种面板，`kore-plugin-panel-web` 与 `kore-plugin-panel-desktop` 两个独立仓，**两者都是插件，不是内核内置**，各自独立版本线、独立 CI（`0078:107-114`）。
- **ADR-0078 §3.4.2**：桌面端暂定 Rust + Slint 1.19.1 + Material Components 1.1.0，明确标"暂定"，T3 落地 ADR 定稿（`0078:116-146`）。
- **ADR-0078 §4 T3**：T3 是"把内嵌 `web/dist` 抽成可替换前端插件"，2026-12-18 扩为双端；须先解 ADR-0040 的 UI 契约张力，另起 ADR + 双评审（`0078:174`）。
- **ADR-0080**：主壳前端已切 SolidJS + Vite + pnpm；阶段 2 原本叫 `kore-plugin-panel` 新仓（`0080:9-12`），阶段 1 已完成（`0080:341-346`）。
- **ADR-0040**：v1.0 前不补插件 iframe 分发链；插件 UI = 主壳懒加载视图；独立 origin + postMessage 桥是未来方案（`0040:22-24`）。

### 1.2 核心张力

项目里"插件"一词同时指三件事，ADR-0078 没有把它们拆开：

1. **协议插件**：被 `kored` supervisor 拉起、有 `info.json` / 方法表 / UDS / capability / lifecycle 的服务器进程（`PLUGIN-PROTOCOL.md:29`、`:592`）；
2. **分发制品**：出现在 `kore-plugins` 索引里、有 id / 版本 / `requires_kore` / sha256 / 签名链的可下载物；
3. **产品形态**：用户嘴里"面板是个插件"指的是"面板不是内核本体，可装卸、可替换"。

桌面面板只可能是第 2/3 种：它运行在用户桌面会话里，而 supervisor 把插件降权到系统账号 `kore-<id>`（`supervisor/demote.go:13-14`、`:47`），没有用户的 Wayland 会话，也没有显示访问。把它硬塞进第 1 种模型，等于要求一个 GUI 进程以服务账号在无显示环境启动。本文的任务就是把这句话写成显式模型，而不是在"是插件 / 不是插件"上打转。

### 1.3 范围

本文只裁决**形态、分发、UI 契约、认证、安全面、资源预算与路线**；不实现、不建仓、不改代码。面板的具体页面、组件与视觉稿不在本文范围。

## 2. 事实核查（全部只读核实）

| # | 事实 | 证据（file:line） | 对本文的含义 |
| --- | --- | --- | --- |
| F1 | 协议插件 = 独立进程 + 独立 UDS + 降权到 `kore-<id>` + cgroup | `docs/PLUGIN-PROTOCOL.md:29`、`:592`；`internal/core/supervisor/demote.go:13-14`、`:47`；`internal/core/supervisor/start.go:151`、`:184-192` | 桌面 GUI 不可能由该模型启动 |
| F2 | 插件进程以系统账号运行、清空补充组、写 `KORE_PLUGIN_*` 环境变量 | `supervisor/demote.go:47`；`supervisor/start.go:184-192` | 没有用户桌面会话，也没有显示连接 |
| F3 | 面板当前焊死在内核：`//go:embed all:dist` + 两条静态路由；`serve` 只有 `--config` / `--state-dir` | `web/embed.go:32`；`internal/core/httpapi/server.go:659-660`；`cmd/kored/flags.go:10-30` | T2（可关闭）与 T3（可替换）都未实现 |
| F4 | 插件 UI 当前 = 主壳懒加载视图；iframe / `/plugin-assets/` 未实现 | `docs/DECISIONS/0040-plugin-ui-distribution.md:22-24`；`docs/FRONTEND.md:76`、`:105-113` | 面板不能直接套用现有插件 UI 模型 |
| F5 | 协议已预留 `info.json.web` 段，但当前无运行期消费者 | `docs/PLUGIN-PROTOCOL.md:29`、`:76`；`internal/core/installer/installer_test.go:38` | 是未来视图分发的字段，不是现成能力 |
| F6 | 索引是单一已验签清单；每个 `id@version` 只允许一个 sha256 与一个 download_url | `../kore-plugins/index/plugins.json:1-16`；`../kore-plugins/scripts/validate-index.sh:70-80`；`../kore-plugins/scripts/sign-index.sh:5-14`；`internal/core/market/verify.go:16` | 多平台桌面制品放不进现有条目 |
| F7 | `versions.lock.json` 是 `id@version → sha` 账本，版本单调、同版 sha 唯一 | `../kore-plugins/scripts/validate-index.sh:111` 起 | 多平台制品需要独立账本 |
| F8 | 登录已支持账号 + 口令 + 验证码挑战 + TOTP | `internal/core/httpapi/handlers_auth.go:20-30`、`:43`、`:157-178`；`internal/core/auth/security.go:36-43` | 双端可复用同一登录流程 |
| F9 | 会话 cookie `kore_session`：HttpOnly、SameSite=Strict、默认 7 天滑动、绝对上限 30 天 | `internal/core/auth/session.go:24`、`:27-29`、`:746-763`；`docs/SECURITY.md:89-95` | 桌面 HTTP 客户端需要持久 cookie jar |
| F10 | CSRF = 双提交：`kore_csrf`（非 HttpOnly）+ `X-Kore-CSRF` 头 | `internal/core/httpapi/middleware.go:169-170`、`:210-240`；`docs/SECURITY.md:171-178` | 桌面端必须同时存 cookie 与 CSRF 值 |
| F11 | API token 是可选 Bearer 凭据：read/admin 两档、默认 90 天上限 365 天、可绑来源 CIDR | `internal/core/auth/security.go:550-595`；`docs/SECURITY.md:153` | 适合自动化，不应作面板默认凭据 |
| F12 | 内核不终结 TLS；MVP `server.addr` 只允许 `127.0.0.1:<port>` | `internal/core/config/checks.go:12-24`；`internal/core/config/validate.go:39-44`；`docs/SECURITY.md:100` | 远程桌面面板必须经反代 / 隧道，不能直连明文 |
| F13 | 资源红线面向服务器常驻进程（主壳 / 插件），非桌面客户端 | `docs/DECISIONS/0016-resource-budget-final.md:18-23`；`AGENTS.md` G-03 | 桌面客户端既不能借用 24 MiB，也无需受它约束；必须另立预算 |
| F14 | 零侵入豁免清单只有 5 项，清单外写入需先改 ADR-0023 | `docs/DECISIONS/0023-zero-intrusion.md:104-114` | 服务器侧面板安装必须落在安装目录内 |
| F15 | Slint spike：10.0 MiB 包 / 22.4 MiB RSS / Material 无数据表格 / IME 与 a11y 未验证 | `.agents/specs/0019-panel-desktop/slint-spike.md:47-52`、`:56-61` | 桌面只能是轻客户端；不能承载插件 Web UI |
| F16 | 主壳已 SolidJS 化：`web/src/**` 493 个源文件、46 个视图目录 | `web/src/**`；`docs/DECISIONS/0080-main-web-framework-solidjs.md:341-346` | Web 面板仓可直接复用，不必从零重写 |

## 3. 术语：把"插件"拆成四层

本 ADR 之后，"面板是插件"必须带层号，否则不算有效表述：

| 层 | 名称 | 定义 | 双端是否具备 |
| --- | --- | --- | --- |
| L1 | **分发制品**（panel artifact） | 已验签目录中的一条 `kind: panel` 记录：id、version、`requires_kore`、`ui_contract`、平台产物。可被发现、比较版本、校验来源。 | **是（两端）** |
| L2 | **面板宿主**（panel host） | 实际渲染 UI 的运行时：浏览器（Web）或用户桌面进程（桌面）。 | **是（两端）** |
| L3 | **协议插件**（protocol plugin） | `kore.plugin.v1` 的受监管服务器进程（F1）。 | **否（两端 v1 都不做）** |
| L4 | **UI 贡献**（view contribution） | 其它插件向面板宿主注册的视图 / 菜单。 | Web v1 延续 ADR-0040 的懒加载视图口径；桌面 v1 **不支持**（见 Q3） |

**本文对 ADR-0078 §3.4.1 的解读**：那句话里的"插件"指 **L1 + L2**，不是 L3。因此：

- "两者都是插件"仍然成立：两者都在同一份已验签目录里、都有独立版本线与 `requires_kore`、都可装卸/可禁用；
- "不是内核内置"仍然成立：制品来自独立仓，内核只提供宿主与契约；
- 但**桌面面板不由服务器 supervisor 拉起**，因为 L3 与 L2 是两种不同的运行形态，不是同一种东西的两种包装。

这是对 0078 措辞的**显式解读**，不是无痕改写；用户若认为"插件"必须包含 L3，则本文 Q1 的裁决不成立（见 §8 复审条件 1、OQ-1）。

## 4. 多选一决策

### Q1 面板插件的身份模型

| 方案 | 内容 | 判定 |
| --- | --- | --- |
| A | 双端都做成 L3 协议插件：有 `info.json` / 方法表，由 supervisor 拉起 | **否决**：桌面 GUI 无法在 `kore-<id>` 系统账号、无用户会话、无显示的进程里运行（F1/F2）；Web 面板也不需要常驻进程，为一个浏览器 UI 付 cgroup / 独立用户 / 生命周期成本没有收益。 |
| B | 双端都只当纯客户端应用，不进任何插件目录 | **否决**：丢失 `requires_kore`、版本一致性、可发现性与"可禁用"的语义；与 ADR-0078 §3.4.1 的"两者都是插件"直接冲突；等于回到"面板是另一个随意下载的网页"。 |
| **C** | **分发身份统一（L1），运行形态分离（L2）：Web = 内核托管的静态制品；桌面 = 用户会话客户端。v1 两端都不做 L3。** | **采纳（建议）**：这是唯一同时满足"面板是插件"与"桌面不能在服务器上运行"两项事实的模型；内核改动集中在托管与面板注册，不碰 supervisor / 插件协议。 |
| D | 维持 ADR-0040 现状：Web 面板仍是主壳内嵌视图，桌面另做客户端 | **否决**：Web 面板仍焊死在 `kore` 二进制里（F3），无法独立发版、无法真正禁用/替换，T3 没有落地；G-13 的方向也要求插件前端离开内核仓。 |

**C 的显式形态**：

```text
              kore-plugins（同一信任根、同一签名密钥）
              index/plugins.json          index/panels.json
                     │                         │
        服务器协议插件（L3）        ┌──────────┴──────────┐
                                    │                     │
                              panel-web               panel-desktop
                           hosting=server-static     hosting=client
                           kore 安装/托管/禁用       用户 OS 安装/运行
                           host=浏览器               host=桌面进程（Slint）
                                    └──────────┬──────────┘
                                       同一 panel.ui.v1 契约
                                       （IA / 令牌 / API 映射 / 文案）
```

- 若将来某个面板确实需要服务器端能力（例如代理、缓存、后台任务），它**可以**声明一个 `server_plugin_id` 依赖，该依赖是普通 L3 插件，照常受 G-03 / G-13 / supervisor 约束。v1 不需要。
- 面板的"卸载"：Web = 删除面板目录 + 清状态记录；桌面 = 用户运行 OS 卸载程序。

### Q2 分发与安装

| 方案 | 内容 | 判定 |
| --- | --- | --- |
| A | 双端都塞进 `index/plugins.json`，当普通插件包安装 | **否决**：桌面制品是分平台的客户端安装包，`kore` 会把它当服务器插件下载、解包、甚至尝试拉起进程；现有索引一个 `id@version` 只允许一个 sha 和一个 `download_url`（F6/F7），装不下 linux/windows/macos 多产物；`versions.lock.json` 也会被迫改语义。 |
| B | 完全另立渠道：桌面只在官网/GitHub Releases，Web 也不进插件目录 | **否决**：没有 `requires_kore` 的统一真源，没有可被商店展示的版本，违背 0078"同一分发与版本体系"的意图；用户也无法在一个地方看到面板与内核的兼容关系。 |
| C | 扩展 `plugins.json`：加 `kind` / `hosting` / `artifacts[]`，内核按 `kind` 过滤 | **否决（v1）**：一个字段的改动会牵动内核 store/install 过滤、索引校验、market 页派生、versions 账本，风险面大于收益；仍会把客户端产物放进服务器插件的安装路径，容易误装。 |
| **D** | **同一索引仓、同一 ed25519 信任根，新增 `index/panels.json`；服务器侧只安装 `hosting=server-static` 的 Web 资产；桌面端只登记、不下载。** | **采纳（建议）**：不碰现有插件安装链；面板有自己的显式 schema 与账本；两端共用版本与兼容策略；零侵入边界保持。 |

**`index/panels.json` 的显式 schema（字段全部定形，不用 `object` / `any`）**：

```json
{
  "schema_version": 1,
  "panels": [
    {
      "id": "panel-web",
      "kind": "panel",
      "hosting": "server-static",
      "version": "0.1.0",
      "requires_kore": ">=0.1.20 <0.2.0",
      "ui_contract": "panel.ui.v1",
      "api_contract": "kore.http.v1",
      "entry": "web/index.html",
      "artifacts": [
        {
          "platform": "any",
          "download_url": "https://github.com/kore-pl/kore-plugin-panel-web/releases/download/v0.1.0/panel-web-0.1.0.tar.gz",
          "sha256": "<64 位小写 hex>",
          "size_bytes": 0
        }
      ]
    },
    {
      "id": "panel-desktop",
      "kind": "panel",
      "hosting": "client",
      "version": "0.1.0",
      "requires_kore": ">=0.1.20 <0.2.0",
      "ui_contract": "panel.ui.v1",
      "api_contract": "kore.http.v1",
      "artifacts": [
        {
          "platform": "linux-x86_64",
          "download_url": "https://github.com/kore-pl/kore-plugin-panel-desktop/releases/download/v0.1.0/panel-desktop-0.1.0-linux-x86_64.tar.gz",
          "sha256": "<64 位小写 hex>",
          "size_bytes": 0
        },
        {
          "platform": "windows-x86_64",
          "download_url": "https://github.com/kore-pl/kore-plugin-panel-desktop/releases/download/v0.1.0/panel-desktop-0.1.0-windows-x86_64.zip",
          "sha256": "<64 位小写 hex>",
          "size_bytes": 0
        },
        {
          "platform": "macos-aarch64",
          "download_url": "https://github.com/kore-pl/kore-plugin-panel-desktop/releases/download/v0.1.0/panel-desktop-0.1.0-macos-aarch64.tar.gz",
          "sha256": "<64 位小写 hex>",
          "size_bytes": 0
        }
      ]
    }
  ]
}
```

> 占位口径：`sha256` 写 `<64 位小写 hex>`、`size_bytes` 写 `0`。与 `info.json.size_bytes` 同口径（`PLUGIN-PROTOCOL.md` §3.1）：仓库内可为 0，发版时回填实测值。真实值不得写进本文（G-30 只限制凭据，但假数值同样会造成误读）。

**版本线与兼容关系**：

1. `panel-web` 与 `panel-desktop` **各自 semver 独立**，互不依赖；任一端升级不要求另一端升级。
2. 每条记录有 `requires_kore` 区间，语义与插件 `requires_kore` 相同（semver 区间、不支持 `^` / `~` / `||`、pre-release 不匹配）。
   - Web：kore 在安装 / 启用时校验；不满足 → 拒绝并给人话。
   - 桌面：客户端连接时读 `GET /api/v1/system/info` 的版本，自己校验；不满足 → 明确提示"此面板需要 kore X–Y，当前 Z"，并拒绝进入，不做"勉强能用"。
3. `ui_contract` / `api_contract` 只带**主版本**；次版本用 `ui_contract_minor` / `api_contract_minor`（可选整数）表达，规则同插件协议 `protocol_minor`（`PLUGIN-PROTOCOL.md` §13）。
4. `panels.lock.json` 与 `index/panels.json` 同目录，记录 `id@version@platform → sha256`；校验器禁止同键换 sha、版本回退、两版本同 sha。
5. 索引签名：`panels.json.sig`，用与 `plugins.json` 同一把长期 ed25519 私钥签（`../kore-plugins/scripts/sign-index.sh:5-14`）；公钥仍只在 `internal/core/market/verify.go` 一处。**不新建第二把索引密钥**。

**安装落点与零侵入**：

| 端 | 谁安装 | 落点 | 零侵入判定 |
| --- | --- | --- | --- |
| Web | kore（面板管理器） | `<install>/data/panels/<id>/<version>/`，保留当前 + 上一版 | 在安装目录内，天然满足 ADR-0023；**不新建** `/etc` 路径、系统用户或 systemd unit（F14） |
| 桌面 | 用户的 OS 安装器（deb/rpm/AppImage、MSI/MSIX、dmg） | 用户选择的应用目录 | 不属于 kore 的零侵入范围；必须是用户可正常卸载的常规应用，不得写 kore 的安装目录 |

**内核托管口径**：Web 面板资产由内核静态路由 `/panel/`（入口）与 `/panel/assets/<version>/…`（带版本、immutable）提供；只接受白名单后缀、单段文件名；不遍历目录。`/panel/` 本身公开（登录页需要加载），所有 `/api/v1/*` 仍然强制会话（与现有主壳静态托管同一口径，`docs/FRONTEND.md:309`）。**管理 API 不挂在 `/panel/` 前缀下。**

**薄壳自检（G-01）**：面板管理器管的是展示层制品的安装 / 启用 / 版本 / 静态托管，不是业务域；它必须复用既有 store / installer / state / audit 链路，不复制第二套安装器、不维护业务域名词表。若实现时发现需要在内核里认识"数据库""站点"这类面板页面概念，即判 G-01 违规并停手。

### Q3 UI 契约：共享什么、不共享什么

| 方案 | 内容 | 判定 |
| --- | --- | --- |
| A | 共享组件源码：桌面用 Web 组件 | **否决**：Slint 是 `.slint` DSL，SolidJS 是 TSX；没有可共享的组件运行时（F15/§3.4.2）。 |
| B | 完全独立，只共享截图 | **否决**：两套 UI 必然在导航、术语、状态色、错误文案上漂移；截图不是契约，无法在 CI 里判失败。 |
| **C** | **契约先行：共享 IA、设计令牌、API 映射、文案键与验收清单；组件源码各自维护。** | **采纳（建议）**：这是"不共享源码也能不漂移"的唯一可执行形态；契约可版本化、可机器校验，且不强迫桌面端引入 Web 技术栈。 |
| D | 单一生成式 UI：一份声明式 schema 同时渲染 Web 与 Slint | **否决**：两种渲染器的布局、控件、可访问性语义差异太大；生成器本身会变成第三套必须维护的产品。 |

**`panel.ui.v1` 契约的组成**（建议放在 `kore/spec/panel-ui/v1/` + `docs/PANEL-UI-CONTRACT.md`，面板仓按版本 vendor 并校验哈希；契约是规范与数据，不是插件前端代码，不违反 G-13）：

| 文件 | 内容 | 强制程度 |
| --- | --- | --- |
| `ia.json` | 导航分组、页面 id、顺序、标题文案键、每页使用的 API 方法、最小能力 | 必须 |
| `tokens.json` | 颜色、间距、字号、行高、圆角、层级、动效时长（语义名 + 值） | 必须 |
| `api-map.json` | 面板用到的 HTTP 方法 / 路径 / 请求响应类型名 / 错误码 / 是否需要 CSRF | 必须 |
| `messages/zh-CN.json` | 中文文案键（ADR-0021：中文为主） | 必须 |
| `messages/en-US.json` | 英文文案键（可选语言包） | 建议 |
| `page-states.json` | 每页 loading / empty / error / denied / success 的呈现规则 | 必须 |
| `acceptance.md` | 每页验收清单（含 G-28 双端截图要求） | 必须 |

**生成与校验**：

- Web：`tokens.json` → `tokens.css`（`--kore-*` 自定义属性）；桌面：`tokens.json` → `tokens.slint`（全局常量）。两份生成物都**禁止手改**，CI 比对生成哈希。
- IA 对等：每个面板必须在 `unsupported.json` 里声明未实现的页面 id + 原因；契约测试断言"每个页面要么实现、要么显式声明不支持"，不允许静默缺失。
- 文案：面板源码中不得出现面向用户的硬编码字符串（lint 白名单只放调试日志）；键集合必须是契约键集的子集，且中文键全覆盖。
- API 映射：每个页面列出的方法必须能在 mock 服务器上跑通；错误码必须走统一错误呈现。
- 版本：`panel.ui.v1` 主版本破坏性变更需新 ADR；加页面 / 加令牌属次版本，两端可不同步升级，但必须显式声明。

**与 ADR-0040 插件 UI 的边界**：

- 面板是**宿主**，不是 ADR-0040 意义上的"插件 UI"。ADR-0040 的懒加载视图模型在 Web 面板里延续（`panel.view.v1`，另立契约）。
- **聚合归面板，不归内核**：面板可以在一页里并发调用多个插件并合并渲染，但不得要求内核提供域级扇出端点或将聚合逻辑下沉——ADR-0050 已裁决聚合只在主壳前端、内核不新增聚合 API（`0050:88-104`）。面板是该裁决的新宿主，不是例外。
- **桌面 v1 不承载其它插件贡献的 Web UI**：Slint 无 webview、Material 组件库无数据表格（F15），IME / a11y 未验证。桌面 v1 只渲染面板自有页面 +（可选）按插件方法名驱动的通用调用表单。
- 若用户要求桌面端与 Web 端功能完全对等（含所有插件页面），则 ADR-0078 §3.4.2 证伪条件①成立，桌面选型必须改回 webview 系或只做 Web 面板（`0078:143-146`）。这是 §6 的 OQ-3。

**面板可关闭（T2）**：

- `serve` 增加 `--no-web`（或 `panel.enabled: false`）：不注册 `/` 与 `/panel/*` 静态路由；API、UDS、CLI 不受影响。
- 迁移期（Web 面板未成为默认 UI 前），`/` 仍服务内嵌主壳；切换后面板禁用即 `/` 与 `/panel/*` 均 404，给纯文本提示"面板已禁用；请用 CLI 或 API"。
- **否决**"禁用后自动回退到旧内嵌壳"：那会让旧壳永远不能删，等于两套 UI 永久维护。是否保留一个最小登录页，见 OQ-7。

### Q4 认证：桌面面板登录、会话、CSRF、远程连接、token 存储

**总裁决：双端复用同一套 kore Web 登录与会话语义，不引入第二套身份。**

| 子问题 | 方案 | 判定 |
| --- | --- | --- |
| 登录入口 | A. 复用 `POST /api/v1/auth/login`（账号 + 口令 + 验证码 + OTP） | **采纳**：已有实现（F8），双端行为一致，2FA / 限速 / 审计不需要重做。 |
| 登录入口 | B. 桌面专用登录端点 / 设备码 | **否决（v1）**：新增协议面与审计分叉，收益只是省一个表单；设备码适合无浏览器输入场景，桌面端有完整键盘。 |
| 凭据形态 | A. 会话 cookie + CSRF 双提交 | **采纳**：与浏览器同权同生命周期，可被服务端会话列表踢下线（`docs/SECURITY.md:89-95`）。 |
| 凭据形态 | B. 长期 admin API token | **否决为默认**：admin token 默认 90 天、最长 365 天（F11），绕过验证码 / 2FA / 登录限速；泄漏即长期管理员。可作为自动化/只读监控的可选模式。 |
| 凭据形态 | C. 桌面保存口令 | **否决**：口令落盘是长期秘密；会话可撤销、口令不能。 |
| token 存储 | A. OS 钥匙串（Secret Service / macOS Keychain / Windows Credential Manager） | **采纳**：只存 `kore_session` 与 `kore_csrf`，按服务器 origin 分区；登出即删。 |
| token 存储 | B. 0600 文件 | **仅作兜底**：钥匙串不可用时显式告警，文件 0600、属主为当前用户，不存口令。 |
| token 存储 | C. 仅内存 | **否决为默认**：每次启动重新登录违反"预设优先、步骤少"（`AGENTS.md` 读前必知第 7 条）；可作为"不记住我"选项。 |
| 远程连接 | A. HTTPS 反向代理 / SSH 隧道 | **采纳**：内核 MVP 只许回环、TLS 固定 off（F12）；反代可终结 TLS 并透传 `X-Forwarded-Proto: https`（`docs/SECURITY.md:100-116`）。 |
| 远程连接 | B. 内核直接监听非回环并终结 TLS | **v1 不做**：要改 `server.addr` 校验与 TLS 配置，属独立内核 ADR；不是面板能单方面决定的。 |
| 远程连接 | C. 明文 HTTP 远程 | **否决**：会话 cookie 可被同网段嗅探，7 天管理员会话等同长期口令。 |
| 远程连接 | D. 桌面端自带 web server | **否决**：违反薄壳与"无中间件"取向，且把面板变成第二个服务端。 |
| 证书信任 | A. 系统信任库 + 可选 SPKI pin（每服务器、需显式确认） | **采纳**：默认不降低 TLS 校验；pin 只用于自签/内网证书，显示指纹并允许撤销。 |
| 证书信任 | B. "信任所有证书"开关 | **否决**：等于关闭 TLS。 |
| 2FA / 验证码 | 与 Web 同等：`E_CAPTCHA_REQUIRED` 时取图、填 OTP | **必须**：桌面端不得绕过挑战态；否则它是最弱的一环。 |

**登录契约的关键细节（实现必须照此）**：

- 登录体：`{username, password, otp, captcha_id, captcha_answer}`（`handlers_auth.go:20-30`）；校验顺序 账号 → 验证码（挑战态）→ 口令 → OTP → 签发（`:43`、`:157-178`）。
- 验证码：`GET /api/v1/auth/captcha` 返回 `{id, image, text_question, expires_in}`，`image` 是 `data:image/png;base64,...`（`handlers_captcha.go:14`、`:35-62`；`auth/captcha.go:155`）。桌面端必须能解码 PNG 并显示；2 分钟 TTL、一次性。
- 挑战响应：`428 E_CAPTCHA_REQUIRED` / `401 E_CAPTCHA_INVALID`（`handlers_captcha.go:18-19`、`:64-76`）→ 刷新验证码，不自动重试。
- 会话：`kore_session` HttpOnly、SameSite=Strict、默认 7 天滑动、绝对上限 30 天（F9）。桌面端用持久 cookie jar 即可，不自行解析 token 内容。
- CSRF：写请求必须带 `X-Kore-CSRF`，值与 `kore_csrf` cookie 相同（F10）；桌面端不得只在内存里存 header 而丢失 cookie。
- 登出：`POST /api/v1/auth/logout` 后清钥匙串；401 时显示登录页，不静默重试或刷新 cookie。
- 多服务器：按 `scheme://host:port` 分区存 cookie/CSRF，禁止跨服务器复用。

### Q5 安全面

**威胁与收敛**：

| 威胁 | 场景 | 收敛措施 | 残余风险 |
| --- | --- | --- | --- |
| 本地会话窃取 | 同机恶意进程读钥匙串 / 内存 | 钥匙串加密、短 TTL、可远程踢会话、2FA 重新登录 | 同 uid 恶意进程仍可读钥匙串；需 OS 账户隔离 |
| 面板供应链 | 下载到被替换的桌面包 | 索引签名 + `panels.json.sig` + sha256 + 客户端发布签名（独立密钥，不复用索引私钥） | 维护者私钥泄漏；需签名 SOP |
| Web 面板同源 XSS | `/panel/` 与 API 同源，面板脚本可读 CSRF | CSP、无第三方脚本、资产不可变带版本、只服务已签名面板；安装时明示"面板享有你当前会话的全部权限" | 面板本身就是管理员 UI，XSS = 管理员失守；独立 origin 是更重的未来方案 |
| 恶意插件 UI | 插件通过面板注入脚本 | v1 不开放插件自带 UI 模块；`panel.view.v1` 另立契约并按 ADR-0040 的隔离口径评审 | 主壳视图模型下插件 UI 与主壳同 realm（ADR-0040 已知） |
| 明文/日志泄漏 | 桌面日志打印 cookie、口令、OTP | 日志脱敏白名单；禁止记录 `Authorization` / `Cookie` / `set-cookie` / OTP / 口令；错误只记状态码与请求 id | 用户自行截图/粘贴 |
| 中间人 | 用户被诱导连到假服务器 | 首次连接显示 origin + 证书指纹；默认系统信任库；可选 pin；不接受"跳过校验" | 用户主动 pin 错指纹 |
| 重放 / 共享会话 | 会话无 UA/IP 绑定（F9） | 服务端会话列表可见来源、可踢；桌面端登出清凭据 | 被窃 cookie 在有效期内可重放（内核已知设计） |

**最小权限**：

- kore 是单管理员产品（G-11 不做多用户 RBAC），面板无法比登录者更低权；真正的"最小权限"落在**调用面**：页面只调用当前视图需要的方法，不预取全量、不做后台轮询（G-19），破坏性操作必须显式确认并走既有 confirm-token / root-action 机制。
- 可选"只读模式"：用 `read` scope 的 API token 连接，只显示 GET 页面；这不是 RBAC，只是客户端自限。是否作为 v1 功能见 OQ-10。
- 桌面端不安装插件、不改服务器配置（除用户明确操作）；它是客户端，不是第二个内核。

**审计**：

- 服务端已有 `login.success` / `login.failed` / `invoke` / `root.action` 等审计（`docs/SECURITY.md:143`、`:153`、`:171-178`）。桌面端以固定 UA `kore-panel-desktop/<ver> (<os>)` 标识，复用现有 IP / UA 字段，**不新增身份字段**。
- 面板不得把审计数据外发；不得内置遥测（G-10）。
- Web 面板与桌面面板的每个写操作最终都落到同一批 API 与同一份审计，不存在"面板自己的旁路"。

### Q6 资源预算

**裁决：G-03 的 24 MiB 是"服务器常驻插件"红线，不适用于桌面客户端；桌面另立预算。** 这不是放宽，而是把口径落回 ADR-0016 的定义（F13）。

| 对象 | 适用预算 | 数值 | 依据 |
| --- | --- | --- | --- |
| Web 面板静态资产 | 首屏 gzip（G-03 前端红线） | ≤300 KiB | `AGENTS.md` G-03；`docs/FRONTEND.md:247-263` |
| Web 面板若引入服务器端 helper 进程 | 单常驻插件红线 | ≤24 MiB（目标 12 MiB） | ADR-0016；无例外 |
| 桌面客户端包体 | 本文新立客户端预算 | ≤15 MiB / 平台（目标 10 MiB） | ADR-0078 §3.4.2 的面板包预算（`0078:132`）；Slint spike 10.0 MiB（F15） |
| 桌面客户端常驻 RSS | 本文新立客户端预算 | 目标 ≤32 MiB，红线 ≤48 MiB | Slint spike 22.4 MiB（F15）；留出表格/字体/多窗口余量 |
| 桌面冷启动到可交互 | 本文新立客户端预算 | ≤1 s（目标 300 ms） | spike `SHOW_MS=0`，但只测到窗口 show |
| 桌面构建时间 | CI 预算 | ≤5 min / 平台（4 vCPU 参考 103 s） | spike §4 |

- **否决"把 24 MiB 直接套到桌面"**：那会为了一个不占服务器资源的客户端做极限瘦身，收益是零，还会逼出不透明的调参（违反 G-22 的优化顺序）。
- **否决"桌面不设预算"**：Electron 式的百 MB 膨胀正是 ADR-0016 要防的形态；客户端也必须可解释。
- 桌面预算由 spike 实测值和后续 CI 实测守护；超红线记为未完成，红线与目标之间记 WARN（与 G-03 同口径）。

## 5. 落地路线（Q7）

**建议顺序：Web 先行，桌面后置。** 理由：Web 可复用 `web/src/**`（F16），而桌面受 IME / a11y / 数据表格 / 多平台构建四项未验证约束（F15），现在投入会返工。

| 步 | 仓库 / 写域 | 交付 | 验证判据（完成前必须全绿） |
| --- | --- | --- | --- |
| S0 | `kore/docs/`、`.agents/specs/0019-panel-desktop/` | 本 ADR + 报告；`panel.ui.v1` 契约文本 | 用户确认 §6 的关键 OQ；ADR 复审通过；`make docs-check` 通过 |
| S1 | `kore` 内核 | 面板注册表 + `panels.json` 读取/验签 + `<install>/data/panels/` 安装/卸载 + `/panel/` 静态托管 + `--no-web` | 隔离实例：装/启用/禁用/卸载面板；未知路径 404；未登录 API 仍 401；`make check` 相关段全绿；零侵入门禁无新增路径 |
| S2 | `kore-plugin-panel-web`（新仓） | 从 `kore/web/src/**` 抽取的 SolidJS 面板：IA 页面、登录/验证码/2FA、插件视图 | `pnpm build` exit 0；首屏 gzip ≤300 KiB；VM 内真实浏览器 E2E（登录 → 每页 → 登出）；G-28 双端截图；契约校验（IA/令牌/文案/API）全绿 |
| S3 | `kore` + 面板仓 | 切换：`/` 默认指向面板；内嵌壳降为登录/引导或删除 | 面板禁用时 API/CLI 正常；面板启用时旧壳可达性按 OQ-7；回滚 = 重新启用内嵌壳；无双重维护未决项 |
| S4 | `kore-plugin-panel-desktop`（新仓） | Slint 桌面客户端：登录、服务器管理、契约页面子集 | 真实 Wayland 会话：中文 IME、Orca/a11y、表格/长列表；Linux 包与 RSS；钥匙串读写；契约校验；Windows/macOS 构建在 CI |
| S5 | `kore-plugins` + 两个面板仓 | `panels.json` 收录、市场页展示、桌面下载入口 | `validate-panels` 全绿；签名验证；**每个平台产物的 sha256 与 `panels.json` 声明逐一一致**；商店页面版本/兼容区间正确 |

**与 ADR-0080 阶段 1 的关系**：

- `web/src/**` 是 Web 面板的**起跑线**，不是要留在 `kore` 的成品；S2 把视图与组件移到面板仓（G-13 的方向），`kore` 侧只保留引导壳。
- ADR-0080 §4.5 的"阶段 2 = `kore-plugin-panel`"由本文细化为 **`panel-web` + `panel-desktop` 两仓**（与 0078 §3.4.1 对齐）；这是命名细化，不是推翻 0080 的技术栈。
- 在 S2 的 E2E 与 G-28 通过前，**不删除** `kore/web/src/**`；删除条件与回滚写在 S3。

## 6. 未决问题（Q8：需要用户拍板，本文不替选）

| id | 问题 | 可选项 | 本文倾向（仅供参考） | 翻转的影响 |
| --- | --- | --- | --- | --- |
| OQ-1 | "面板是插件"是否接受第 3 节的 L1/L2 解读（而不是必须做 L3 协议插件）？ | 接受 / 不接受 | 接受 | 不接受则 Q1 重开，桌面端要么放弃、要么改 webview、要么另造"客户端插件"协议 |
| OQ-2 | Web 面板与现有主壳的关系：完全替换、并存默认面板、还是可选安装？ | 替换 / 并存 / 可选 | 先并存、切换后替换 | 决定 S3 是否删旧壳、是否双份维护 |
| OQ-3 | 桌面面板是否必须与 Web 面板功能对等（含所有插件页面）？ | 全对等 / 声明子集 / 暂不做桌面 | 声明子集 | 全对等则 Slint 选型大概率不成立（证伪条件①），需改 webview 或只做 Web |
| OQ-4 | v1 是否需要远程连接服务器（非本机）？ | 需要 / 本机优先 | 本机优先，远程走反代 | 需要则要接受 HTTPS 反代或另开内核 TLS ADR |
| OQ-5 | Web 面板与 API 同源是否可接受？ | 同源 / 独立 origin | 同源（v1） | 独立 origin 需新的 token / CORS / 桥设计，工作量显著增加 |
| OQ-6 | 桌面凭据存系统钥匙串还是文件？ | 钥匙串 / 文件 / 不记住 | 钥匙串，文件兜底 | 文件默认会降低本地安全性；不记住则每次登录 |
| OQ-7 | 面板禁用后 `/` 如何表现？ | 404 + 提示 / 最小登录页 / 自动回退旧壳 | 404 + 提示 | 回退旧壳 = 永久双维护 |
| OQ-8 | 桌面制品走 `panels.json` 还是独立官网下载？ | 同一目录 / 独立渠道 | 同一目录 | 独立渠道需另一套版本真源与兼容展示 |
| OQ-9 | 桌面视觉：直接用 Material 3，还是按 kore 设计令牌重做组件？ | Material 3 / 令牌重做 | 令牌重做（用户偏好现代精致，非通用 Material） | 影响桌面工期与是否满足用户审美 |
| OQ-10 | 是否提供"只读模式"（read scope token）？ | 提供 / 不提供 | 不提供（v1） | 提供则多一套连接与 UI 状态 |
| OQ-11 | 是否允许第三方开发面板插件？ | 只允许官方 / 允许第三方 | 只允许官方（v1） | 第三方会引入信任与签名策略问题（同源面板 = 全权） |
| OQ-12 | 离线 / 内网环境是否需要面板离线安装包？ | 需要 / 不需要 | 需要（与插件离线安装同口径） | 影响面板管理器的安装入口与文档 |

## 7. 影响面

| 范围 | 影响 | 状态 |
| --- | --- | --- |
| `kore` 内核 | 新增面板管理器（注册 / 安装 / 启用 / 禁用 / 卸载）、`/panel/` 静态托管、`--no-web` | **未实现**；由 S1 任务卡承载 |
| `kore/web/**` | 从"产品主壳"降为"引导壳"，最终可能只留登录/跳转 | **未改**；S3 决定 |
| `kore-plugins` | 新增 `index/panels.json`、`panels.lock.json`、校验脚本、市场页可选展示 | **未改**；S5 |
| 两个面板仓 | `kore-plugin-panel-web`、`kore-plugin-panel-desktop` | **均未建**；计数口径为"规划未建"，不得计入已交付（G-06） |
| `docs/FRONTEND.md` | §4 插件 UI 边界、§5 令牌来源、§9 构建链需加面板宿主说明 | **待同步**（见 §9） |
| `docs/PLUGIN-PROTOCOL.md` | `web` 段与面板视图契约的关系需加注 | **待同步** |
| 运行态 | 无改动；不碰 `.kore-local*` / `kored` 进程 / 插件目录 | 遵守 G-29 |

## 8. 复审条件

以下任一成立即重开本 ADR（可能改判）：

1. 用户不接受第 3 节的 L1/L2 解读（OQ-1），要求面板必须是 L3 协议插件；
2. Slint spike 的证伪条件①（需内嵌 web 内容 / 富文本）、②（渲染 / IME / a11y）、③（包体或内存越预算 / 构建链断供）、④（停更 / 许可 / 维护不了）任一被确认（`0078:143-146`、`slint-spike.md:54-61`）；
3. 用户要求 Web 面板与 API 不同源，或要求第三方面板插件；
4. 远程连接成为 v1 硬需求，且用户不接受 HTTPS 反代 / SSH 隧道；
5. 首屏 gzip 或桌面客户端预算被实测突破，且无法在不牺牲功能的前提下收敛；
6. `panels.json` schema、`panel.ui.v1` 主版本或 `requires_kore` 语义发生变化；
7. 出现"面板只能通过 UI 完成、CLI/API 做不到"的能力（违反 ADR-0078 §3 推论 1/2）；
8. `--no-web` 无法真正关闭面板，或禁用后仍需旧壳兜底才能登录（T2 不成立）。

## 9. 同步清单

| 落点 | 本文的动作 |
| --- | --- |
| `docs/DECISIONS/0081-panel-ui-contract.md` | 本轮新建（proposed） |
| `.agents/specs/0019-panel-desktop/adr-draft.md` | 本轮新建：理由摘要 / 被否选项 / 问题清单 / 下一步 |
| `docs/DECISIONS/0078-server-management-panel-is-a-plugin.md` | 待办（不在本轮）：在 §3.4.1 加一句指向本文的 L1/L2 解读，避免"插件"一词继续歧义 |
| `docs/DECISIONS/0080-main-web-framework-solidjs.md` | 待办：§4.5 的 `kore-plugin-panel` 更名为 `panel-web` + `panel-desktop`，并指向本文 |
| `docs/DECISIONS/0040-plugin-ui-distribution.md` | 待办：加注"面板宿主不是插件 UI；`panel.view.v1` 另立契约" |
| `docs/FRONTEND.md` | 待办：§4 边界、§5 令牌（面板令牌来自 `panel.ui.v1`）、§9 构建链 |
| `docs/PLUGIN-PROTOCOL.md` | 待办：§3.1 `web` 段加注"面板视图契约见 ADR-0081" |
| `kore-plugins/docs/` 与校验脚本 | 待办：`panels.json` schema、签名、账本、市场页展示 |
| `.agents/LOG/DECISIONS.md` | 待办（G-23）：用户拍板后追加 accepted 裁决与被否项 |
| `docs/PLUGIN-CATALOG.md` §6 / `docs/ROADMAP.md` | 待办：计数分两层（已交付 vs 规划未建），本文不写第二套数字 |
| `.go` / `web/**` / 索引 / 插件仓 / 运行态 | **本轮不动** |
