# ADR-0081 草案报告：面板 UI 契约与双端分发形态

> 状态: draft · 归属: architect（panel-adr）· 更新: 2026-12-23 · 里程碑: M5
> 关联: [ADR-0081](../../../docs/DECISIONS/0081-panel-ui-contract.md)、[ADR-0078](../../../docs/DECISIONS/0078-server-management-panel-is-a-plugin.md)、[ADR-0040](../../../docs/DECISIONS/0040-plugin-ui-distribution.md)、[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[Slint Spike](slint-spike.md)
> 纪律: 本报告只记录草案理由与问题，不改代码、不建仓、不碰运行态。`file:line` 相对 `kore` 仓根。

## 1. 一句话结论

用户拍板 OQ-1 后，**`panel-web` 与 `panel-desktop` 都是 `kore.plugin.v1` 的 L3 协议插件**，由 supervisor 监管、进商店与索引。上一版把“插件”解读为分发层/宿主层（L1/L2）已被否决，本版不再用该解读。唯一无法用 L3 解决的是**桌面 GUI 进程的会话归属**：插件进程以 `kore-<id>` 系统账号运行、没有用户的 Wayland 会话（`supervisor/demote.go:13-14,47`、`start.go:184-192`），GUI 窗口必须在用户会话里。草案因此把“桌面面板”定义为 **L3 插件 + 其 GUI 客户端**（同一仓库、同一版本线），并把 GUI 启动方式列为 OQ-13 待用户确认，而不是擅自改成客户端模型。

## 2. 裁决理由摘要

| # | 结论 | 核心理由 |
| --- | --- | --- |
| Q1 身份 | 两端都是 L3 插件；GUI 不是 L3 进程 | 用户明确要求 L3（OQ-1）；L3 提供 info.json / methods / lifecycle，可安装可禁用可审计。GUI 需要用户会话，物理上不能由 `kore-<id>` 服务账号创建 |
| Q1 形态 | `lifecycle=lazy`、`idle_timeout_s=300`、自有能力、无 root、`memory_mb=8` | 无常驻状态；resident 会占 ≤3 常驻槽位；oneshot 会让一次 UI 会话反复冷启 |
| Q1 方法 | `manifest` / `tokens` / `messages` / `config.get` / `config.set` / `health`（桌面加 `client.info`） | 只做契约与配置，不做聚合/代理/宿主读写；聚合归 UI（ADR-0050） |
| Q2 分发 | 两个 L3 插件走现有 `plugins.json` 与商店；Web 资产走 `/plugin-assets/`（仅显式允许的面板插件）；桌面 GUI 是独立发布资产 | 复用现有签名/安装/审计链；桌面 GUI 二进制不属于插件包固定结构（`PLUGIN-PROTOCOL.md:29`）；GUI 产物目录 OQ-8 待定 |
| Q2 并存 | 主壳保留且默认；Web 面板是新入口（新标签）；桌面 GUI 是独立应用 | 用户原话「2种东西啊，不冲突啊」；不写替换/删旧壳 |
| Q3 契约 | `panel.ui.v1`：共享 IA / 令牌 / API 映射 / 文案 / 页面状态 / 验收清单；源码各自实现 | TSX 与 Slint DSL 无可共享组件运行时；截图不是可执行契约 |
| Q3 子集 | 桌面 v1：登录、dashboard、plugins、store、monitor、logs、settings、health | 核心管理闭集；其余明确不做并给原因 |
| Q4 认证 | 复用同一 Web 登录（账号+口令+验证码+TOTP）、会话 cookie + CSRF、钥匙串、远程 HTTPS 反代 | 现有实现完整；长期 admin token 绕过 2FA/限速不宜作默认；内核只许回环且不终结 TLS |
| Q5 安全 | 插件只持自有能力、不做管理 API 代理；GUI 直接以用户会话调内核 API | 若插件代理全部管理调用，它就必须持全部能力，变成提权代理 |
| Q6 预算 | L3 插件受 24 MiB 红线；桌面 GUI 另立 ≤15 MiB 包 / 32 MiB RSS 目标 | 24 MiB 是服务器进程红线（ADR-0016）；GUI 不占服务器资源但不能无预算 |

## 3. 被否决的选项（摘要）

| 问题 | 被否选项 | 依据 |
| --- | --- | --- |
| 身份 | “面板只是 L1/L2 分发制品/宿主，不需要 L3” | 用户 OQ-1 明确否决 |
| 身份 | 桌面 GUI 直接作为受监管插件进程运行 | `kore-<id>` 服务账号无用户会话、无显示；GUI 需要 Wayland seat/IME |
| 身份 | 插件直接 `exec` 拉起 GUI | 同上；子进程仍拿不到用户会话 |
| 身份 | 桌面 GUI 定义为“非插件” | 用户「桌面也是一个插件啊」否决；本文以“L3 插件 + GUI 表现层”回应 |
| 身份 | `resident` 常驻只为等 GUI / `oneshot` 每次调用 | 无常驻状态；占槽位或反复冷启 |
| 分发 | 面板另立一套与插件体系无关的索引 | 与 OQ-1、「桌面也是插件」冲突 |
| 分发 | GUI 二进制塞进插件包 | 插件包结构固定为 info.json + bin + 可选 web（F17） |
| 分发 | 面板替换主壳并删除旧壳 | OQ-2「不冲突」否决 |
| UI | 共享组件源码 / 只共享截图 / 单一生成式 UI | 无可共享运行时；截图不可 CI 判定；两渲染器差异过大 |
| 认证 | 桌面专用登录 / 长期 admin token 默认 / 保存口令 / 仅内存 token | 重复协议面；绕过 2FA 与限速；长期秘密；每次重登 |
| 认证 | 明文远程 / v1 内核直接监听非回环并终结 TLS / “信任所有证书” | 会话可嗅探；需独立内核 ADR；等于关闭 TLS |
| 预算 | 把 24 MiB 套到桌面 GUI / 桌面不设预算 | GUI 非服务器进程；无预算会滑向 Electron 式膨胀 |

## 4. 给用户的问题清单

**已拍板**：OQ-1 = 必须 L3；OQ-2 = 并存；OQ-3 = 桌面声明子集。

**待逐条确认**（推荐值仅供参考）：

| id | 问题 | 选项 | 推荐 |
| --- | --- | --- | --- |
| OQ-4 | v1 是否支持远程连接？ | 需要 / 本机优先 | 本机优先，远程走反代 |
| OQ-5 | Web 面板与 API 同源？ | 同源 / 独立 origin | 同源（v1） |
| OQ-6 | 桌面凭据存哪里？ | 钥匙串 / 文件 / 不记住 | 钥匙串，文件兜底 |
| OQ-7 | 面板禁用后 `/` 与入口？ | 404+提示 / 最小登录页 / 入口隐藏 | 入口隐藏 + 404 |
| OQ-8 | 桌面 GUI 产物渠道？ | 同目录 `panel-clients.json` / 独立官网 | 同目录 |
| OQ-9 | 桌面视觉？ | Material 3 / kore 令牌重做 | 令牌重做 |
| OQ-10 | 只读模式？ | 提供 / 不提供 | 不提供（v1） |
| OQ-11 | 第三方面板插件？ | 官方 / 第三方 | 官方（v1） |
| OQ-12 | 离线安装包？ | 需要 / 不需要 | 需要 |
| **OQ-13** | **桌面 GUI 会话归属与启动**：A 用户启动（推荐）；B URL scheme；C 用户会话代理；D 要求 GUI 本身受监管 | A / B / C / D | A |

OQ-13 的关键点：选 C 或 D 需要改 ADR-0023（新增安装目录外文件/进程）或 supervisor 的会话模型，必须另开 ADR；选 A/B 则 GUI 由用户会话启动，L3 插件只提供契约与方法。

## 5. 下一步建议

1. **先回答 OQ-13**：它决定桌面端是否还能按 Slint 做。若选 D，桌面方向立即重开；若选 A/B，继续。
2. **S1 内核托管入口**：`/plugin-assets/`（显式允许列表）、`web` 段消费、`--no-web`、面板入口配置；用隔离实例验证装/启/停/404/401。
3. **S2 `panel-web` 仓**：先落 Go L3 插件骨架 + `info.json` + 6 个方法，再从 `web/src` 迁移 SolidJS UI；每批跑首屏预算、契约校验、VM E2E、G-28。
4. **S3 并存入口**：主壳加「面板」链接，`panel.default_entry` 默认 `shell`；不删旧壳。
5. **S4 `panel-desktop` 仓**：先补真实 Wayland 的中文 IME 与 Orca/a11y 两项 spike；不过就不写 GUI 代码，回到 OQ-3 重评。
6. **S5 分发**：两个 L3 插件进 `plugins.json`；GUI 产物按 OQ-8 登记。

## 6. 证据索引（本轮只读核实）

- 进程模型：`docs/PLUGIN-PROTOCOL.md:29,592`；`internal/core/supervisor/demote.go:13-14,47`；`supervisor/start.go:151,184-192`。
- 面板现状：`web/embed.go:32`；`internal/core/httpapi/server.go:659-660`；`cmd/kored/flags.go:10-30`。
- 插件 UI 边界：`docs/DECISIONS/0040-plugin-ui-distribution.md:22-24`；`docs/FRONTEND.md:76,105-113`；`docs/PLUGIN-PROTOCOL.md:76`。
- 分发与签名：`../kore-plugins/index/plugins.json:1-16`；`../kore-plugins/scripts/validate-index.sh:70-80,111`；`../kore-plugins/scripts/sign-index.sh:5-14`；`internal/core/market/verify.go:16`。
- 认证：`internal/core/httpapi/handlers_auth.go:20-30,43,157-178`；`auth/security.go:36-43,550-595`；`auth/session.go:24,27-29,746-763`；`httpapi/middleware.go:169-170,210-240`；`docs/SECURITY.md:100-116,153,171-178`。
- 网络边界：`internal/core/config/checks.go:12-24`；`internal/core/config/validate.go:39-44`。
- 预算与零侵入：`docs/DECISIONS/0016-resource-budget-final.md:18-23`；`docs/DECISIONS/0023-zero-intrusion.md:104-114`。
- 聚合边界：`docs/DECISIONS/0050-db-and-runtime-aggregation.md:88-104`。
- 桌面 spike：`.agents/specs/0019-panel-desktop/slint-spike.md:47-52,56-61`。
- 主壳现状：`web/src/**`（493 源文件、46 视图目录）；`docs/DECISIONS/0080-main-web-framework-solidjs.md:341-346`。

## 7. 未验证 / 本轮边界

- **未验证**：Slint 中文 IME、Orca/a11y、Windows/macOS 构建与渲染、GPU 渲染路径；真实桌面会话下的包体与 RSS 只有 spike 的 headless 数据。
- **未验证**：`/plugin-assets/` 的允许列表实现、CSP 细节、钥匙串三平台可用性、桌面 GUI 的远程 HTTPS 连接。
- **未做**：不建仓、不写代码、不改索引、不跑构建/测试。
- **本轮写域**：仅 `docs/DECISIONS/0081-panel-ui-contract.md` 与 `.agents/specs/0019-panel-desktop/adr-draft.md`。
