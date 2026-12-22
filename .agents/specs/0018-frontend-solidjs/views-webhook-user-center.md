# 通知通道（webhook）与账户中心（user-center）· SolidJS 迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建未验证**（按任务要求不在本卡跑 VM / 构建，统一由 verifier 验证；本卡只做了 esbuild 语法解析）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 角色：implementer（agent 名 `view-webhook2`）· Timeline：tree `tree-55511702ab6ffe3f` · tasks `views-batch4`
> 写域：`web/src/views/webhook/**`、`web/src/views/user-center/**`（本报告为任务要求的交付物）
> 依据文档：`kore/AGENTS.md`、根 `AGENTS.md`、ADR-0080、`conventions.md`、`inventory.md`、`docs/DESIGN-SYSTEM.md`、旧 `web/webhook.js`（512 行）/ `web/user-center.js`（772 行）/ `web/security.js`（308 行）、Go 侧 `handlers_webhook.go` / `webhook.go` / `handlers_sessions.go` / `handlers_security.go` / `handlers_auth.go` / `handlers_password.go`

## 1. 结论

两个占位 stub 已替换为完整的 SolidJS 视图：

- **通知通道**：通道列表（Webhook / 邮件 / 企业微信 / 钉钉 / 飞书）、新建（默认不启用）、发送测试、启用 / 停用、删除（二次确认）、最近 200 条投递记录；只调 `/api/v1/webhook`。
- **账户中心**：账户安全总览六卡、活跃会话（单个踢 / 一键全踢）、最近登录记录（异常标记）、改口令（内联弹层 + 强度提示）、退出登录；并把旧「设置 → 安全」的两步验证 / API 令牌 / 登录网络限制收口到本页（旧 `security.js` 的三块能力）。

- 未改任何共享文件（`registry.tsx` / `Shell.tsx` / `App.tsx` / `api/client.ts` / `store/**` / `i18n/**` / `styles/**` / `components/**`），未新增 npm 依赖，未改旧 `web/*.js`、`Makefile`、`scripts`。
- 未 commit / push；未触碰运行态资产（`.kore-local*`、`bin/kored`）。
- 接手时 `webhook/api.ts`、`webhook/meta.ts` 已是未提交的在途文件（非本卡创建，来源未知）；本卡逐项对照 Go 结构核对后保留并补全，其余文件由本卡新建。

## 2. 文件清单

### 2.1 `web/src/views/webhook/`

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 288 | 默认导出 `WebhookView`：页头 / 概览 / 边界说明 / 提示条 / 列表 / 表单 / 历史 / 删除确认；请求中止与有界刷新 |
| `api.ts` | 145 | `/api/v1/webhook` 的显式 TS 类型与 `listChannels` / `createChannel` / `setChannelEnabled` / `deleteChannel` / `testChannel` |
| `meta.ts` | 116 | 受控词表（事件 / 级别 / IM 类型 / 渠道类型 / TLS）、展示名、通道摘要、订阅摘要、`splitKind` |
| `ChannelForm.tsx` | 503 | 新建表单：按类型显隐字段、事件 / 级别订阅、与后端同口径的就地校验 |
| `ChannelList.tsx` | 142 | 已配置通道：徽标 / 启停状态 / 订阅 / 密钥与请求头「有没有」/ 行内操作 |
| `DeliveryHistory.tsx` | 105 | 投递记录表（最新优先）：时间 / 通道 / 级别 / 事件 / 结果 / 尝试、失败原因与 HTTP 码 |
| `webhook.css` | 450 | 本视图样式：两栏布局、通道卡、表单、宽表转卡片、390px 断点 |

### 2.2 `web/src/views/user-center/`

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 329 | 默认导出 `UserCenterView`：并行取数（总览 / 会话 / 登录记录 / 会话到期 / 安全状态）、局部降级、踢会话、改口令 / 退出弹层 |
| `api.ts` | 240 | 账户中心全部端点的显式 TS 类型与调用（总览、会话、登录记录、session、status、totp、ipallow、tokens） |
| `meta.ts` | 106 | 时间 / 相对时间 / UA 摘要 / 异常标记 / 结果 / token 权限名 / 口令强度 |
| `OverviewCards.tsx` | 189 | 六张总览卡：口令、两步验证、API 令牌、白名单、活跃登录、最近登录 |
| `SessionsSection.tsx` | 142 | 活跃会话表：当前标记、来源、设备、最后活跃、到期、单个踢 / 一键全踢 |
| `LoginRecordsSection.tsx` | 126 | 登录记录表：时间 / 网段 / 结果 / 原因 / 设备 / 异常标记 |
| `SecuritySection.tsx` | 61 | 安全选项区块：状态加载与三张卡片的组合 |
| `TwoFactorCard.tsx` | 324 | 两步验证：生成密钥 / 恢复码（只显示一次）/ 确认开启 / 关闭（二次确认） |
| `TokensCard.tsx` | 448 | API 令牌：列表、生成（明文只显示一次）、改来源绑定、吊销（二次确认） |
| `IPAllowCard.tsx` | 172 | 登录网络限制：网段编辑、开启开关、保存 / 重新读取 |
| `PasswordDialog.tsx` | 156 | 改口令弹层：强度条、就地校验、成功后由主壳回登录页 |
| `icons.tsx` | 90 | 内联 SVG 图标（20×20，currentColor，stroke 1.5，不引图标库） |
| `clipboard.ts` | 10 | 用户点击时的复制到剪贴板；失败由调用方提示手动复制 |
| `user-center.css` | 675 | 本视图样式：页头、六卡、表格、安全选项、令牌、弹层、390px 断点 |

## 3. 功能对照

旧文件行号相对 `web/`；「新实现」均指上表文件。

### 3.1 通知通道（旧 `webhook.js` → 新 `webhook/index.tsx`）

| 旧功能（行号） | 新实现 | 契约 / 数据源 | 状态 |
| --- | --- | --- | --- |
| 边界说明「你的数据你做主」（:136-146） | `index.tsx` 的 `aside.wh-boundary`，含「密钥只在进程内存、重启需重填」 | `webhook.go:27-30` 设计约束 | 对齐 |
| 渠道类型 / 名称 / 分组字段（:183-261） | `ChannelForm.tsx`：类型下拉 + 名称 + Webhook / 邮件 / IM 三组字段 | `webhook.go:248-341` 的 `add` 校验 | 对齐 |
| Webhook：URL / 密钥 / 自定义请求头 / JSON 模板（:204-219） | `ChannelForm.tsx` 对应字段；请求头按「Name: Value」解析并去重 | `webhook.go:486-534`（请求头）、`:535-555`（模板） | 对齐（长度与格式前端先校验，最终以后端为准） |
| 邮件：SMTP 主机 / 端口 / 加密 / 账号 / 口令 / 发件人 / 收件人（:221-245） | `ChannelForm.tsx` 邮件组 | `webhook.go:586-660` | 对齐（端口留空按加密方式默认） |
| IM：机器人地址 / 加签密钥 / 指引（:247-261） | `ChannelForm.tsx` IM 组；企业微信的密钥文案单独说明 | `webhook.go:296-309`、`channelIMKinds` | 对齐 |
| 事件 / 级别勾选（:263-266） | 两个 `fieldset`，默认全选；空选就地报错 | `webhookEvents` / `channelSeverities` | 对齐 |
| 保存通道（默认不启用）（:268-289） | `ChannelForm` → `onSubmit` → `createChannel`；成功后清空表单并提示先测试 | `POST /api/v1/webhook` | 对齐 |
| 通道列表 / 启停 / 测试 / 删除（:356-441） | `ChannelList.tsx` + `index.tsx` 的 `handleToggle` / `handleTest` / 删除确认 | `PATCH` / `DELETE` / `POST /{id}/test` | 对齐（删除由 `window.confirm` 改为共享 `ConfirmDialog`） |
| 投递记录（:450-478） | `DeliveryHistory.tsx`，最新优先，失败显示原因与 HTTP 码 | `GET /api/v1/webhook` 的 `history` | 对齐 |
| 错误 / 提示 / 空态（:91-110、:480-497） | `ErrorState` / 内联提示条 / `EmptyState`（带下一步动作） | `ApiError` | 对齐 |

### 3.2 账户中心（旧 `user-center.js` → 新 `user-center/index.tsx`）

| 旧功能（行号） | 新实现 | 契约 / 数据源 | 状态 |
| --- | --- | --- | --- |
| 账户状态总览六卡（:336-390） | `OverviewCards.tsx`（口令 / 两步验证 / 令牌 / 白名单 / 活跃登录 / 最近登录） | `GET /security/overview` | 对齐（值缺失显示「未评估 / 未知」） |
| 快捷动作（:410-427） | 页头「改口令 / 退出登录」；卡内「管理两步验证 / 令牌 / 白名单」滚动到本页对应区块 | `POST /auth/password`、`POST /auth/logout`、安全选项端点 | 对齐并落地（旧版后四项跳转到 `settings.js` 的安全 tab；新 IA 无该 tab，本页直接实现） |
| 活跃会话表（:435-497） | `SessionsSection.tsx`：当前标记、来源、设备、最后活跃、到期、单个踢 | `GET /security/sessions` | 对齐 |
| 单个踢下线（:507-525） | `handleRevoke` | `DELETE /security/sessions/{id}` | 对齐 |
| 一键全踢（保留当前）（:527-547） | `handleRevokeOthers` | `POST /security/sessions/revoke-others` | 对齐 |
| 登录记录与异常标记（:550-620） | `LoginRecordsSection.tsx`：`new_network` / `fail_burst` / `rate_limited` 中文化并带说明 | `GET /security/login-records?limit=50&days=30` | 对齐 |
| 改口令弹层 / 强度提示（:623-738） | `PasswordDialog.tsx`；强度口径与后端「长度阶梯 + 字符种类」一致 | `POST /auth/password`（经 `store/auth.ts` 的 `changePassword`） | 对齐 |
| 页面头 / 刷新 / 一句话定位（:253-264） | `index.tsx` 页头：eyebrow + 32px 标题 + lede + 结论胶囊 + 刷新 | `GET /security/overview` 等 | 对齐 |

### 3.3 安全选项（旧 `web/security.js`，旧位置「设置 → 安全」）

新信息架构没有安全 tab；`settings/entries.tsx` 已声明这块归「账户中心」。本卡在 `user-center` 内实现：

| 旧功能（`security.js` 行号） | 新实现 | 契约 |
| --- | --- | --- |
| 两步验证：生成密钥 → 显示密钥 / 恢复码 → 6 位码确认；口令 + 验证码关闭（:88-160） | `TwoFactorCard.tsx` | `POST /security/totp/{begin,enable,disable}` |
| 登录网络限制：网段编辑、开启开关、保存（:163-211） | `IPAllowCard.tsx` | `GET/POST /security/ipallow` |
| API 令牌：生成（明文只显示一次）、列表、吊销（:213-303） | `TokensCard.tsx`；另支持 `PUT /security/tokens/{id}` 改来源绑定 | `GET/POST /security/tokens`、`PUT/DELETE /security/tokens/{id}` |
| 状态读取（:305-307） | `SecuritySection.tsx` 经 `GET /security/status` | 501 时只在该区块降级说明，不拖垮整页 |

### 3.4 有意差异与边界

1. **删除 / 吊销 / 关闭 2FA 一律二次确认**：旧通知通道用 `window.confirm`，新版统一走共享 `ConfirmDialog`（可访问性、危险色、忙碌态）。
2. **不轮询**：测试投递只在 1.2s 后做一次有界刷新，另有手动「刷新」；组件卸载清定时器。
3. **改口令账号**：`POST /auth/password` 要求显式 `username`，但前端无法得知自定义管理员账号（`/auth/session` 不返回）。沿用 `settings/account.tsx` 的既有约定默认 `admin`；若部署改过 `auth.admin_username`，该操作会被后端拒绝并显示原因（已在错误文案里保留后端 message）。
4. **退出登录在账户中心与设置页各有一个入口**：账户中心是账号归属页；设置页的入口由 settings 卡维护，不在本卡写域，未改动。DESIGN-SYSTEM C10 的「唯一入口」如需严格执行，应由 core-shell 统一收敛。
5. **操作审计入口**：本页的「看完整操作审计」跳到 `#/settings/settings`（完整审计视图在设置页；旧 `audit.js` 的独立视图尚未迁移）。不伪造一个不存在的深链接。
6. **通知通道不可原地改地址 / 密钥**：后端只提供启停（`PATCH {enabled}`），改配置需删除重建；表单与列表文案都按这个事实写。
7. **登录记录的来源是脱敏网段**：界面统一写「网段」，不写「IP」（`handlers_sessions.go:114-115`）。
8. **安全选项的写操作都要当前口令**：口令只在请求体里，成功后立即清空 signal，不写本地存储、不回显。

## 4. 契约引用（Go 真源 → 前端）

行号相对 `kore` 仓根。

### 4.1 通知通道

| 契约 | Go 真源 | 前端实现 |
| --- | --- | --- |
| `GET /api/v1/webhook` → `{targets[],history[]}`；`POST` 新建；`PATCH /{id}` 只改启停；`DELETE /{id}`；`POST /{id}/test`（空 body 用 `webhook_test`） | `internal/core/httpapi/handlers_webhook.go:11-16,68-182`、路由 `internal/core/httpapi/handlers.go:141-146` | `webhook/api.ts` 全部五个方法；`index.tsx` 调度 |
| 能力：列表 `system:read`，写 / 删 / 测试 `system:admin`；未装配后端 501 `E_UNSUPPORTED` | `handlers_webhook.go:41-66` | 错误分支显示「当前内核版本没有装配通知通道后端」 |
| 对外 `ChannelTarget`：`id/kind/name/enabled/events/severities/url?/headers?/template?/secret_set/email?/im?`；密钥只回 set 布尔 | `internal/core/httpapi/webhook.go:99-139` | `webhook/api.ts` 同名 snake_case 字段 |
| 写请求体：`kind/name/events/severities/url/secret/headers/template/im_kind/email` | `webhook.go:179-191` | `ChannelWriteBody` |
| 上限：通道 16、名称 64 字、URL 2048、密钥 256、请求头 8 条、模板 2048、收件人 10、历史 200 | `webhook.go:35-57` | 表单就地校验名称 / 请求头 / 收件人 / 模板长度；其余以后端错误为准 |
| 受控词表：事件 `audit/plugin/resource/slot`、级别 `critical/warning/info`、IM `wecom/dingtalk/feishu`、TLS `starttls/ssl/none` | `webhook.go:76-89` | `webhook/meta.ts` 一一映射，只做展示，不增不减 |
| 新建默认未启用；密钥 / 口令只在进程内存，重启清空 | `webhook.go:20-30,248-341` | 表单提示 + 边界说明 |

### 4.2 账户与会话

| 契约 | Go 真源 | 前端实现 |
| --- | --- | --- |
| `GET /security/overview` → 六个分块（password / twoFactor / tokens / ipAllow / sessions / login） | `internal/core/httpapi/handlers_sessions.go:118-167,336-407` | `user-center/api.ts` `SecurityOverview`；`OverviewCards.tsx` |
| `GET /security/sessions` → `{sessions[],count}`；`DELETE /sessions/{id}` 拒绝踢当前；`POST /sessions/revoke-others` → `{revoked}` | `handlers_sessions.go:69-95,213-329` | `SessionsSection.tsx` + `index.tsx` |
| `GET /security/login-records?limit&days` → `{records[],count,limit,days,ipMasked}`；limit ≤200、days ≤90，非法 400 | `handlers_sessions.go:97-116,471-535` | `fetchLoginRecords`（固定 50 条 / 30 天）；`LoginRecordsSection.tsx` |
| 异常标记 `new_network` / `fail_burst` / `rate_limited` 由审计流合并计算 | `handlers_sessions.go:537-603` | `user-center/meta.ts` `flagInfo` |
| `GET /auth/session` → `{authenticated,expires_at}` | `internal/core/httpapi/handlers_auth.go:32-38,269-284` | `fetchSession`；会话区块显示到期时刻 |
| `POST /auth/logout` 幂等 200 `{authenticated:false}` | `handlers_auth.go:257-267` | `store/auth.ts` `logout()`（本视图调用） |
| `POST /auth/password` `{username,current_password,new_password}`；新口令 ≥12 且不得等于旧口令；成功后吊销全部会话并清 cookie | `internal/core/httpapi/handlers_password.go:37-50,61-165` | `PasswordDialog.tsx` → `store/auth.ts` `changePassword()` |

### 4.3 安全选项

| 契约 | Go 真源 | 前端实现 |
| --- | --- | --- |
| `GET /security/status` → `{totpEnabled,ipAllow{enabled,cidrs},tokenCount}` | `internal/core/httpapi/handlers_security.go:19-26,68-72,121-142` | `fetchSecurityStatus`；`SecuritySection.tsx` |
| `POST /security/totp/begin {password}` → `{secret,otpauthURI,recoveryCodes[]}`（明文只此一次） | `handlers_security.go:74-77,145-161` | `TwoFactorCard.tsx` |
| `POST /security/totp/enable {code}` / `POST /security/totp/disable {password,code}` | `handlers_security.go:163-209` | `TwoFactorCard.tsx` |
| `GET/POST /security/ipallow`（POST 需口令；开启时列表不能为空或全网段） | `handlers_security.go:79-83,211-250`、`internal/core/auth/security.go:64-65,385-410` | `IPAllowCard.tsx` |
| `GET/POST /security/tokens`、`PUT/DELETE /tokens/{id}`；创建明文只回一次 | `handlers_security.go:84-88,252-350`、`internal/core/auth/security.go:106-114` | `TokensCard.tsx` |

### 4.4 认证与 CSRF

- 所有请求走 `web/src/api/client.ts`（`apiGet/apiPost/apiPut/apiDelete/apiFetch`）：JSON 编解码、超时、错误归一化为 `ApiError`、非安全方法自动带 `X-Kore-CSRF` 双提交头。视图内没有直接 `fetch`。
- 错误契约 `{code,message,detail?,hint?,requires_restart?}` 与 `internal/core/httpapi/handlers.go` 的 `errorBody` 对齐；401 / 403 / 429 / 501 都按状态给「怎么办」，不吞成「未知错误」。
- 认证状态与登出 / 改口令复用 `web/src/store/auth.ts`，视图不自行探测会话。

## 5. 设计与可用性

- **视觉方向**：克制的控制台风格（Apple / Linear / Vercel）——32px Display 标题 + eyebrow + 一句定位；卡片统一「图标 + 标题 + 值 + 键值行 + 单个轻动作」；通知通道桌面两栏（左列表 / 右表单与历史），账户中心纵向分区；间距走 4/8/12/16/24，圆角 4/6。
- **颜色**：只写 `var(--kore-*)` 令牌；深浅色由 `theme.css` 的 `data-kore-effective` 自动切换。状态永远「图形 + 文本」双通道（`StatusDot` / 彩色圆点 + 文字），`danger` 只给不可逆操作。
- **移动端 390px**：网格降为单列；宽表（会话 / 登录记录 / 投递记录）转 `data-label` 卡片式；按钮与表单控件 `min-height: var(--kore-touch)`（44px）；输入框保持 14px 并由移动端规则兜底；无整页横向滚动（表格容器在窄屏改为 `overflow: visible`）。
- **可访问性**：`Field` / `FormRow` 统一 `label for` + `aria-describedby` + `aria-invalid`；分区 `aria-labelledby`；表格有 `caption`（视觉隐藏）；弹层走共享 `Modal` / `ConfirmDialog`（焦点陷阱、Esc、焦点归还）；提示条 `role=status` / `role=alert`；当前会话用 `is-current` + 「当前」文本双通道。
- **加载 / 错误 / 空态**：通知通道有 `ErrorState`（白话 + 怎么办 + 重试 + 错误码）、空通道与空历史 `EmptyState`（带下一步按钮）；账户中心按数据源各自降级（总览失败给整页错误，会话 / 登录记录 / 安全状态失败只影响各自区块），每个列表都有空态与出口。
- **i18n**：复用 `t()` 现有 key（`common.retry` / `common.cancel` / `common.delete` / `common.dismiss`），其余为中文主表口径；**未私改 `web/src/i18n/**`**，新增 key 需 i18n owner 加表。
- **无轮询**：只在进入、手动刷新、写操作后取数；通知通道测试后的一次刷新有定时器并在卸载时清除。

## 6. 未验证项与交付状态

- **构建 / 类型检查未验证**：本卡未运行 `pnpm -C web run build`（含 `tsc -b`）与 `bash scripts/frontend-check.sh`，按要求交给 verifier。
- **已做的静态检查（仅语法，不含类型检查）**：`cd web && for f in src/views/webhook/*.{ts,tsx} src/views/user-center/*.{ts,tsx}; do node_modules/esbuild/bin/esbuild "$f" --format=esm >/dev/null; done` → 全部文件解析通过（exit 0，无输出）；两份 CSS 同样用 esbuild 解析通过。
- **G-28 双端截图未产出**：本卡没有运行实例，无法截 1440×900 / 390×844；产品定位自评：本页解决「我的账户现在安全吗 + 告警怎么发出去」，与宝塔 / 1Panel 同类功能相比补齐了会话吊销、登录记录与通知通道测试，当前为「可用（待验证）」而非占位。
- **运行期行为未验证**：剪贴板复制、真实 SMTP / 机器人投递、浏览器对 `color-mix()` 的兼容性需 verifier 在 VM 内用真实实例确认（本卡 CSS 只用到该函数与既有令牌）。
- **未做**：`GET /api/v1/audit` 的完整审计视图（属设置页）、通知通道的原地编辑（后端不提供）。

## 7. 纪律声明

- 未 commit / push / amend / reset。
- 未改共享文件、其它 views、components、i18n、api client、store、styles、Makefile / scripts、旧 `web/*.js`。
- 未触碰运行态（`.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`）。
- 未新增 npm 依赖，未安装宿主包。
