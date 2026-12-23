# ADR-0081 草案报告：面板 UI 契约与双端分发形态

> 状态: draft · 归属: architect（panel-adr）· 更新: 2026-12-23 · 里程碑: M5
> 关联: [ADR-0081](../../../docs/DECISIONS/0081-panel-ui-contract.md)、[ADR-0078](../../../docs/DECISIONS/0078-server-management-panel-is-a-plugin.md)、[ADR-0040](../../../docs/DECISIONS/0040-plugin-ui-distribution.md)、[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[Slint Spike](slint-spike.md)
> 纪律: 本报告只记录草案理由与问题，不改代码、不建仓、不碰运行态。`file:line` 相对 `kore` 仓根。

## 1. 一句话结论

ADR-0078 说"Web 面板与桌面面板都是插件"，但 kore 的"插件"一直指**被 supervisor 监管的服务器进程**；桌面 GUI 不可能在 `kore-<id>` 系统账号、无用户会话的环境里运行。草案把"插件"拆成四层（分发制品 / 面板宿主 / 协议插件 / UI 贡献），裁决"两者都是插件"只指前两层，运行形态则分开：**Web 面板是内核托管的静态制品，桌面面板是用户会话里的客户端**。这样既不改 0078 的定位，也不假装桌面能被服务器拉起。

## 2. 裁决理由摘要

| # | 建议裁决 | 核心理由 |
| --- | --- | --- |
| Q1 身份 | 分发统一、运行分离；v1 两端都不做协议插件进程 | supervisor 的模型是"系统账号 + UDS + cgroup + 无显示"（`supervisor/demote.go:13-14,47`、`start.go:184-192`），GUI 需要用户 Wayland 会话；Web 面板也不需要常驻进程 |
| Q2 分发 | 同一索引仓 / 同一签名根，新增 `index/panels.json`；Web 资产落 `<install>/data/panels/`，桌面只登记不下载 | 现有 `plugins.json` 一个 `id@version` 只有一个 sha 和 download_url，装不下多平台桌面产物（`kore-plugins/scripts/validate-index.sh:70-80,111`）；另立文件不碰插件安装链，也不新增 `/etc` 路径、用户或 unit（ADR-0023 §3.5） |
| Q3 UI 契约 | 契约先行：共享 IA / 设计令牌 / API 映射 / 文案键；组件源码各自维护 | SolidJS（TSX）与 Slint（`.slint`）没有可共享的组件运行时；但共享截图不是可执行的契约，必然漂移 |
| Q4 认证 | 复用同一 Web 登录（账号 + 口令 + 验证码挑战 + TOTP）；会话 cookie + CSRF 双提交；钥匙串存 cookie；远程走 HTTPS 反代 / 隧道 | 登录、2FA、限速、审计已经实现（`handlers_auth.go:20-30,43,157-178`）；admin API token 默认 90 天且绕过验证码/2FA，不适合当面板默认凭据；内核 MVP 只许回环且 TLS 固定 off（`config/checks.go:12-24`、`validate.go:39-44`） |
| Q5 安全 | 钥匙串、短会话、签名发布、显式安装确认、审计 UA 标识；Web 面板同源风险明示 | 面板持有管理员会话，与浏览器同权；单管理员产品（G-11）做不了 RBAC，只能收敛凭据与调用面 |
| Q6 预算 | 24 MiB 只约束服务器常驻进程；Web 面板受首屏 300 KiB；桌面另立 ≤15 MiB 包 / 32 MiB RSS 目标 | ADR-0016 的预算是给服务器进程的（`0016:18-23`）；把 24 MiB 套到一个不占服务器资源的桌面客户端没有收益，但不设预算又会滑向 Electron 式膨胀 |
| Q7 路线 | 先 Web 面板仓，再内核托管入口，最后桌面；每步有验证判据 | `web/src/**` 已有 493 个源文件 / 46 个视图目录可复用；Slint 的 IME、a11y、数据表格、多平台构建四项未验证（`slint-spike.md:56-61`），先做桌面会返工 |

## 3. 被否决的选项（摘要）

| 问题 | 被否选项 | 依据 |
| --- | --- | --- |
| 身份 | 双端都做协议插件 | 桌面 GUI 无法以服务账号、无显示运行；Web 面板也不需要进程 |
| 身份 | 双端都当纯客户端、不进插件目录 | 丢失 `requires_kore`、版本一致性与可禁用语义，违背 0078 §3.4.1 |
| 身份 | 维持 ADR-0040 现状（Web 仍内嵌主壳） | Web 面板不能独立发版 / 禁用 / 替换，T3 未落地 |
| 分发 | 双端都进 `plugins.json` | 多平台产物与单 sha 模型冲突；kore 会误装桌面包 |
| 分发 | 完全另立渠道 | 没有统一的版本与兼容真源 |
| 分发 | 直接扩展 `plugins.json` 加 `kind` / `artifacts` | 牵动内核安装过滤、索引校验、市场页与账本，风险大于收益 |
| UI | 共享组件源码 | TSX 与 `.slint` 无可共享的组件运行时 |
| UI | 完全独立、只共享截图 | 截图不能进 CI 判失败，必然漂移 |
| UI | 单一生成式 UI | 两种渲染器的布局 / 控件 / a11y 差异太大，生成器会成为第三套产品 |
| 认证 | 桌面专用登录端点 / 设备码 | 新增协议面与审计分叉，收益只是省一个表单 |
| 认证 | 长期 admin API token 作默认 | 默认 90 天、绕过验证码 / 2FA / 登录限速，泄漏即长期管理员 |
| 认证 | 桌面保存口令 | 长期秘密；会话可撤销，口令不能 |
| 认证 | token 只存内存 | 每次启动重登，违反"预设优先、步骤少" |
| 认证 | 内核直接监听非回环 + 终结 TLS（v1） | 要改 `server.addr` 校验与 TLS 配置，属独立内核 ADR |
| 认证 | 明文 HTTP 远程 | 7 天管理员会话可被嗅探 |
| 认证 | "信任所有证书" | 等于关闭 TLS |
| 预算 | 把 24 MiB 直接套到桌面 | 不占服务器资源，极限瘦身收益为零，且会逼出不透明调参 |
| 预算 | 桌面不设预算 | Electron 式膨胀正是 ADR-0016 要防的形态 |

## 4. 给用户的问题清单（需要拍板）

| id | 问题 | 选项 | 草案倾向 | 为什么必须你定 |
| --- | --- | --- | --- | --- |
| OQ-1 | 接受"面板是插件"只指分发层 / 宿主层，而不是协议插件进程吗？ | 接受 / 不接受 | 接受 | 这决定 0078 §3.4.1 的原文怎么落地；不接受则桌面形态要重开 |
| OQ-2 | Web 面板与现有主壳：替换、并存默认、还是可选安装？ | 替换 / 并存 / 可选 | 先并存、切换后替换 | 决定旧壳是否删除、是否长期双维护 |
| OQ-3 | 桌面面板是否必须与 Web 功能对等（含所有插件页面）？ | 全对等 / 声明子集 / 暂不做桌面 | 声明子集 | 全对等会让 Slint 选型大概率不成立（0078 §3.4.2 证伪条件①） |
| OQ-4 | v1 是否需要远程连接服务器？ | 需要 / 本机优先 | 本机优先，远程走反代 | 需要则要接受 HTTPS 反代 / 隧道，或另开内核 TLS ADR |
| OQ-5 | Web 面板与 API 同源可接受吗？ | 同源 / 独立 origin | 同源（v1） | 独立 origin 要新增 CORS / token / 桥设计，工作量显著增加 |
| OQ-6 | 桌面凭据存哪里？ | 钥匙串 / 文件 / 不记住 | 钥匙串，文件兜底 | 文件默认降低本地安全性；不记住则每次登录 |
| OQ-7 | 面板禁用后 `/` 如何表现？ | 404 + 提示 / 最小登录页 / 回退旧壳 | 404 + 提示 | 回退旧壳等于永久双维护 |
| OQ-8 | 桌面制品走 `panels.json` 还是独立官网渠道？ | 同一目录 / 独立渠道 | 同一目录 | 独立渠道需要另一套版本真源与兼容展示 |
| OQ-9 | 桌面视觉：直接用 Material 3，还是按 kore 令牌重做？ | Material 3 / 令牌重做 | 令牌重做 | 你偏好现代精致、非通用 Material；影响工期与观感 |
| OQ-10 | 是否提供"只读模式"（read scope token）？ | 提供 / 不提供 | 不提供（v1） | 多一套连接与 UI 状态 |
| OQ-11 | 是否允许第三方开发面板插件？ | 只允许官方 / 允许第三方 | 只允许官方（v1） | 同源面板 = 全权，第三方需要新的信任与签名策略 |
| OQ-12 | 是否需要面板离线安装包（内网 / 无网环境）？ | 需要 / 不需要 | 需要 | 影响面板管理器的安装入口与文档 |

## 5. 下一步建议

1. **先让用户回答 OQ-1 / OQ-2 / OQ-3**：这三项决定整个 T3 是否按"双端"推进。若 OQ-1 不接受或 OQ-3 要求全对等，应立即回到 0078 §3.4.2 重评选型，而不是继续写实现。
2. **S0 收尾**：把 `panel.ui.v1` 契约文件（`ia.json` / `tokens.json` / `api-map.json` / `messages/*` / `page-states.json`）落成可校验的样本，跑一次 JSON schema 自检；不需要写任何面板代码。
3. **S1 内核托管最小实现**：面板注册表 + `panels.json` 验签 + `/panel/` 静态路由 + `--no-web`；用一个 hello-world 面板夹具验证装 / 启 / 停 / 卸与 404 边界，并跑零侵入门禁。
4. **S2 Web 面板仓**：从 `web/src/**` 抽取，不重写；先保证登录 / 验证码 / 2FA / 导航 / 三个核心页面，再逐步迁视图；每批跑首屏预算、契约校验与 G-28。
5. **S3 切换前**：必须拿到 VM 内真实浏览器 E2E 与双端截图；未通过不删 `kore/web/src/**`。
6. **S4 桌面面板**：先在真实 Wayland 会话补 IME / Orca 两项 spike；不通过就不开工（0078 证伪条件②）。通过后只做 OQ-3 批准的页面子集。
7. **S5 分发**：`panels.json` 校验器 + 签名 + 市场页展示，与插件索引同一把密钥；桌面发布签名使用独立密钥并写 SOP。

## 6. 证据索引（本轮只读核实）

- 身份与进程模型：`docs/PLUGIN-PROTOCOL.md:29,592`；`internal/core/supervisor/demote.go:13-14,47`；`supervisor/start.go:151,184-192`。
- 面板现状：`web/embed.go:32`；`internal/core/httpapi/server.go:659-660`；`cmd/kored/flags.go:10-30`。
- 插件 UI 边界：`docs/DECISIONS/0040-plugin-ui-distribution.md:22-24`；`docs/FRONTEND.md:76,105-113`；`docs/PLUGIN-PROTOCOL.md:76`。
- 分发与签名：`../kore-plugins/index/plugins.json:1-16`；`../kore-plugins/scripts/validate-index.sh:70-80,111`；`../kore-plugins/scripts/sign-index.sh:5-14`；`internal/core/market/verify.go:16`。
- 认证：`internal/core/httpapi/handlers_auth.go:20-30,43,157-178`；`auth/security.go:36-43,550-595`；`auth/session.go:24,27-29,746-763`；`httpapi/middleware.go:169-170,210-240`；`docs/SECURITY.md:100-116,153,171-178`。
- 网络边界：`internal/core/config/checks.go:12-24`；`internal/core/config/validate.go:39-44`。
- 预算与零侵入：`docs/DECISIONS/0016-resource-budget-final.md:18-23`；`docs/DECISIONS/0023-zero-intrusion.md:104-114`。
- 聚合边界：`docs/DECISIONS/0050-db-and-runtime-aggregation.md:88-104`（聚合只在主壳前端，内核不新增聚合 API；面板是该裁决的新宿主）。
- 桌面 spike：`.agents/specs/0019-panel-desktop/slint-spike.md:47-52,56-61`。
- 主壳现状：`web/src/**`（493 个源文件、46 个视图目录）；`docs/DECISIONS/0080-main-web-framework-solidjs.md:341-346`。

## 7. 未验证 / 本轮边界

- **未验证**：Slint 的中文 IME、Orca/a11y 运行时、Windows/macOS 构建与渲染、GPU 渲染路径；桌面包与 RSS 在真实桌面会话下的数值只有 spike 的 headless 数据。
- **未验证**：`panels.json` 与面板管理器的实现可行性、`/panel/` 同源托管的 CSP 细节、钥匙串在三个平台的可用性。
- **未做**：不建仓、不写代码、不改索引、不跑构建 / 测试（本任务是文档裁决）。
- **本轮写域**：仅 `docs/DECISIONS/0081-panel-ui-contract.md` 与 `.agents/specs/0019-panel-desktop/adr-draft.md` 两份文档。
