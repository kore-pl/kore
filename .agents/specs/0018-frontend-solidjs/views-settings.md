# 设置主视图（settings）· SolidJS 迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建未验证**（按任务要求不在本卡跑 VM / 构建，统一由 verifier 验证）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 角色：implementer（agent 名 `view-settings2`）· Timeline：tree `tree-55511702ab6ffe3f` · tasks `views-batch1`
> 写域：`web/src/views/settings/**`（本报告 `views-settings.md` 为任务要求的交付物）
> 依据文档：`kore/AGENTS.md`、根 `AGENTS.md`、ADR-0080、`conventions.md`、`inventory.md`、`docs/DESIGN-SYSTEM.md`、旧 `web/settings.js` / `web/security.js`、Go 侧 `handlers_password.go` / `handlers_auth.go` / `handlers_security.go` / `selfupdate.go` / `handlers_audit.go`

## 1. 结论

设置 hub 第一个 tab 的占位 stub 已替换为完整视图：账户与安全（会话 / 改密 / 退出）、外观与语言（主题 / 语言）、系统与网络（版本 / 环境 / 隔离能力 / 常驻插件 / 降权 / 目录 / 预算）、内核升级（状态 / 升级 / 轮询进度 / 回滚）、操作审计（`GET /api/v1/audit` 最近记录 + 筛选 + 分页）、相关入口（含通知通道等跨页链接）与关于。

- 旧 `settings.js` 的「安全 / 操作审计 / 凭据」三个子 tab **未在本卡重写**：本页在「相关入口 → 尚未迁移」里逐项写明归属，不伪装可用。
- `sysconfig` / `user-center` / `governance` 三个 hub tab 由其它卡片负责，本页只给 hash 入口。
- 未改任何共享文件、未新增依赖、未 commit / push。

## 2. 文件清单

全部位于 `web/src/views/settings/`（本卡写域）：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 86 | 默认导出 `SettingsView`：页头、状态摘要、分区索引、7 个分区的组合与顺序 |
| `shared.tsx` | 181 | 共享展示件：`SettingsSection` / `SettingsRow` / `AdvancedDetails` / `InlineStatus` / `Segmented` / `Badge` / `Mono` / `jumpTo` / `dash` |
| `api.ts` | 181 | 端点常量、Go 契约的显式 TS 类型、`fetchSession` / `fetchUpgradeStatus` / `startUpgrade` / `startRollback` / `fetchUpgradeJob` / `fetchAudit`、sha256 归一化与到期时间格式化 |
| `account.tsx` | 320 | 账户与安全分区 + 改密弹层 + 退出确认 |
| `appearance.tsx` | 78 | 主题（auto / light / dark）与界面语言 |
| `system.tsx` | 236 | 系统信息、隔离能力、常驻插件、降权、运行目录、资源预算 |
| `upgrade.tsx` | 487 | 内核升级状态 / 表单 / 危险确认 / 任务轮询 / 回滚 / 重启等待 |
| `audit.tsx` | 249 | 操作审计：时间范围 / 结果 / 关键字筛选，加载更多，错误与空态 |
| `entries.tsx` | 200 | 跨页入口分组 + 未迁移能力的归属说明 |
| `about.tsx` | 50 | 版本、协议、许可、仓库、前端实现 |
| `icons.tsx` | 86 | 内联 SVG 图标（20×20、currentColor、stroke 1.5） |
| `settings.css` | 709 | 本视图全部样式（桌面双栏索引、卡片、行、分段控件、审计、入口、移动端） |

## 3. 功能对照（旧 `web/settings.js` → 新视图）

旧文件行号相对 `web/settings.js`；「新实现」均指本目录文件。

### 3.1 常规设置主 tab

| 旧功能（行号） | 新实现 | 契约 / 数据源 | 状态 |
| --- | --- | --- | --- |
| 会话状态、登录身份、登录到期时刻（`itemsAccount` :211） | `account.tsx`「会话状态 / 登录身份 / 登录到期时刻」 | `GET /api/v1/auth/session` → `{authenticated, expires_at}` | 对齐 |
| 修改管理员口令弹层（`openPasswordDialog` :933） | `account.tsx` → `PasswordDialog` | `POST /api/v1/auth/password` `{username,current_password,new_password}`；成功后服务端吊销全部会话并清 cookie | 对齐 |
| 退出登录 + 确认弹层（`openLogoutConfirm` :1039） | `account.tsx` → `ConfirmDialog` + auth store `logout()` | `POST /api/v1/auth/logout`（幂等，CSRF 豁免） | 对齐 |
| 高级：数据保护令牌 / 凭证存放位置 | `account.tsx` 高级信息（页面校验令牌 / 浏览器 Cookie） | 读 `document.cookie` 的 `kore_csrf` 是否存在（非 HttpOnly，双提交要求前端可读） | 对齐（只读展示） |
| 首登改密提示 | `account.tsx` 在改密行显示「当前仍是初始口令」 | auth store `passwordHint`（`X-Kore-Password-Hint: 1`） | 对齐 |
| 站点与域名 / 解析 / 证书入口（`itemsSites` :264） | `entries.tsx`「站点与数据」 | hash：`#/sites/sites`、`#/security/network?section=dns`、`#/security/ssl?section=ssl` | 对齐 |
| 备份 / 磁盘分析 / 快照 / 迁移 / 漂移入口（`itemsData` :275） | `entries.tsx`「站点与数据」 | hash：`#/files/backup`、`#/monitor/monitor?section=disk-analysis`、`#/settings/governance?section={snapshot,migrate,config-drift}` | 对齐 |
| 告警中心 / 告警规则 / 日志告警 / 通知通道（`itemsNotify` :295） | `entries.tsx`「告警与通知」 | hash：`#/monitor/alert`、`#/monitor/alert?section=alert-rules`、`#/monitor/alert?section=log-alerts`、`#/settings/settings?section=webhook` | 对齐 |
| 界面语言（`itemsSystem` :308） | `appearance.tsx` 语言下拉 | `web/src/i18n`：`locale()` / `setLocale()`；`localStorage['kore_locale']` | 对齐 |
| 内核版本、常驻插件、重启计数、降权、目录、环境、资源预算 | `system.tsx` | `GET /api/v1/system/info`（经共享 auth store；`initSession(true)` 刷新） | 对齐 |
| 升级内核表单（`buildUpgradeForm` :672） | `upgrade.tsx` | 见 §4.2 | 对齐 |
| 关于：版本 / 协议 / 许可 / 仓库 / 插件仓 / 预设 / 前端实现（`itemsAbout` :388） | `about.tsx` | 版本来 `system/info`；其余为构建期常量 | 对齐（插件 / 预设数量改为不带会漂移的数字描述） |
| 主题 | `appearance.tsx`（新增，旧页没有；旧主题在顶栏 `theme.js`） | `web/src/store/theme.ts`：`theme()` / `effectiveTheme()` / `setTheme()` | 新增对齐 |

### 3.2 子 tab

| 旧子 tab | 旧实现 | 新处理 |
| --- | --- | --- |
| 安全 | `web/security.js`（308 行）：两步验证 / 登录 IP 白名单 / API 令牌 | 未迁移。`entries.tsx` 写明「归属账户中心，就绪前不能在新界面配置」。 |
| 操作审计 | `web/audit.js`（616 行）：异常聚合 / CSV 导出 | 部分迁移：`audit.tsx` 用 `GET /api/v1/audit` 做最近记录 + 基础筛选 + 分页；完整视图在 `entries.tsx` 标为待迁移。 |
| 凭据 | `web/credentials.js`（316 行） | 未迁移。`entries.tsx` 写明「后续由独立卡片承接」。 |

### 3.3 有意差异

1. **旧页的逐项搜索框未迁移**：新页用常驻的分区索引（桌面为左侧粘性导航）定位。原因：逐项过滤要在异步加载的卡片（审计 / 升级）上做 DOM 级隐藏，会与 Solid 的响应式更新互相覆盖；不做半可用的假搜索。若后续要求完全对齐，应作为独立卡片设计声明式过滤。
2. 旧页的四个内部 tab（常规设置 / 安全 / 审计 / 凭据）改为一个纵向分区页：新主壳本身已有 hub tab，再套一层 tab 层级过深。
3. 旧页的「数据保护令牌 / 登录凭证存放位置」保留为高级只读信息，不进入首屏。

## 4. 契约引用（Go 真源 → 前端）

行号相对 `kore` 仓根；前端实现行号见各文件。

### 4.1 会话、登出、改密

| 契约 | Go 真源 | 前端实现 |
| --- | --- | --- |
| `GET /api/v1/auth/session` → `{authenticated,expires_at}`；无效 401 `E_UNAUTHORIZED`「会话无效」 | `internal/core/httpapi/handlers_auth.go:269-284`、路由 `handlers.go:117` | `api.ts` `fetchSession`；`account.tsx` `loadSession` |
| `POST /api/v1/auth/logout` 幂等 200 `{authenticated:false}` | `handlers_auth.go:257-266`、路由 `handlers.go:116` | auth store `logout()`（本视图只调用） |
| `POST /api/v1/auth/password` 请求三字段；账号必须与会话账号一致；新口令 ≥12 且不得等于旧口令；成功后 `RevokeAll` + 清 cookie | `handlers_password.go:40-49,61-165`、`handlers.go:45,50-54,120` | `account.tsx` `PasswordDialog` → auth store `changePassword()` |
| CSRF：非安全方法需 `X-Kore-CSRF` == cookie `kore_csrf`（login/logout/captcha 豁免） | `middleware.go`（inventory §4.5 已核对） | 统一由 `web/src/api/client.ts` 处理 |

### 4.2 内核升级

| 契约 | Go 真源 | 前端实现 |
| --- | --- | --- |
| `GET /api/v1/system/upgrade` → `SelfUpdateStatus`：`current{path,sha256}`、`previous?`、`marker?{state,from_sha256,to_sha256,version,updated_at,verified_at?}`、`can_upgrade`、`can_rollback`、`reason?` | `internal/core/httpapi/selfupdate.go:74-88,163-178`、路由 `handlers.go:88` | `api.ts` `UpgradeStatus` / `fetchUpgradeStatus`；`upgrade.tsx` `loadStatus` |
| `POST /api/v1/system/upgrade` 请求 `{source_path, sha256, confirm:true}`；`source_path` 必须是本机绝对路径；202 + `SelfUpdateJob` | `selfupdate.go:90-98,184-212`、路由 `handlers.go:89` | `startUpgrade`（客户端先校验绝对路径与 64 位 hex，并归一化 `sha256:` 前缀 / 大小写） |
| `GET /api/v1/system/upgrade/jobs/{id}` → `SelfUpdateJob`；未知 id 404（进程重启后内存任务丢失，以 marker 为准） | `selfupdate.go:108-128,241-256`、路由 `handlers.go:90` | `fetchUpgradeJob`；`upgrade.tsx` `pollJob`（≤15 次、1s 间隔、卸载清定时器） |
| `POST /api/v1/system/upgrade/rollback` 请求 `{confirm:true, sha256?}`；202 + job | `selfupdate.go:100-106,214-239`、路由 `handlers.go:91` | `startRollback` |
| 错误映射：来源非法 400 / sha 不符 409 / 非 root 403 `E_NEED_ROOT` / 已忙 409 / 审计不可用 503 / 重启未提交 500 | `selfupdate.go:277-298` | `upgrade.tsx` 把 `ApiError.message` 展示为主文案，`code` 与 `output` 收进「错误详情」折叠区 |
| 高危确认 `confirm=true` | `selfupdate.go:196-200,227-232` | `PhraseConfirm`：先列后果，再要求输入「升级」/「回滚」 |

### 4.3 操作审计

| 契约 | Go 真源 | 前端实现 |
| --- | --- | --- |
| `GET /api/v1/audit?since=<RFC3339>&limit&offset&order=desc&q&result` | `internal/core/httpapi/handlers_audit.go:110-190,213-237`、路由 `handlers.go:134` | `api.ts` `fetchAudit`；`audit.tsx` |
| 响应 `{records[],count,total,limit,offset}`；单条 `{at,subject,action,plugin,target,result,capability?,detail[{key,value}]}` | `handlers_audit.go:26-55` | `api.ts` `AuditRecord` / `AuditListBody`；`audit.tsx` 列表与「详情」折叠 |
| `since` 必填；`limit` ≤1000；`result` ∈ ok/denied/error/failed | `handlers_audit.go:110-190` | 时间范围固定 7 / 30 天；每页 20 条；结果筛选全部 / 失败 / 成功 |

### 4.4 系统信息

`GET /api/v1/system/info`（`handlers.go:83,186-204`）返回 `envprobe.Report`（`internal/core/envprobe/report.go:53-76`：os/os_version/arch/kernel/cgroup_mode/delegation/systemd/selinux/apparmor/fs_type/warnings）、`version`、`supervisor`（`types.go:80-89`）、`paths`（`types.go:194-204`）、`demotion`（`types.go:91-102`）。`system.tsx` 逐字段展示；未知字段显示「—」，不编造。

## 5. 设计与可用性

- **视觉**：32px Display 标题 + eyebrow + 一句定位；卡片统一「图标 + 标题 + 说明 + 右侧轻动作」；行内 13px 标签 / 12px 帮助；值用等宽字体；间距走 4/8/12/16/24；圆角走 4/6；颜色只写 `var(--kore-*)`，深浅色由 `theme.css` 的 `data-kore-effective` 自动切换。
- **桌面 ≥1024**：分区索引变 210px 左侧粘性导航，内容单列；640–1023 为横向索引 + 单列卡片；<640 索引横向滚动。
- **移动端 390px**：行改为上下堆叠，按钮撑满且 `min-height: var(--kore-touch)`（44px），输入框 16px 防 iOS 聚焦放大，值 / 路径 / 审计详情 `overflow-wrap:anywhere`，表格外层横向滚动，不出现整页横向滚动。
- **可访问性**：分区 `aria-labelledby` + `tabindex=-1` 供页内跳转聚焦；分段控件 `role=group` + `aria-pressed`；状态点始终带文本（`StatusDot`）；弹层走共享 `Modal` / `ConfirmDialog`（焦点陷阱、Esc、焦点归还）；所有 ARIA 布尔值用字符串 `'true'/'false'`。
- **错误 / 加载 / 空态**：会话行有读取中 / 未知 / 有效三态；系统信息与审计有 `EmptyState`（含下一步动作）与 `ErrorState`（白话 + 怎么办 + 重试 + 折叠错误码）；升级有 501 / 网络 / 任务失败 / 重启等待分支。
- **i18n**：只用现有 `t()` key（`settings.language.*`、`common.*`）并带中文兜底；新增文案为中文主表口径，未私改 `web/src/i18n/**`（新 key 需 i18n owner 加表）。
- **无轮询常驻**：升级进度是用户触发的有界轮询（≤15 次 ×1s），组件卸载即清定时器；审计只在进入 / 手动筛选 / 刷新时请求。

## 6. 未迁移子 tab 与归属

| 能力 | 归属说明 |
| --- | --- |
| 安全设置（两步验证 / 登录网络限制 / API 令牌） | 旧 `web/security.js`。预计收口到「账户中心」（`#/settings/user-center`，由该卡片负责）；就绪前不能在新界面配置。 |
| 凭据库 | 旧 `web/credentials.js`。尚未迁移，后续独立卡片。 |
| 完整审计视图（异常聚合 / CSV 导出） | 旧 `web/audit.js`。本页只做最近记录 + 基础筛选。 |
| `sysconfig` / `user-center` / `governance` | 本页只给 hash 入口（`#/settings/sysconfig`、`#/settings/user-center`、`#/settings/governance?section=…`）。 |

## 7. 未验证项（如实声明）

- **构建未验证**：按任务要求未跑 `pnpm -C web run build` / `tsc -b` / `vite build`，也未跑 `make frontend`。类型与打包由 verifier 统一验证。
- **浏览器 E2E 与截图未做（G-28）**：没有在真实浏览器里点过改密、退出、升级轮询、回滚、审计筛选；未做 1440×900 / 390×844 双端截图。任务明确「统一由 verifier 验证」，故此处只给静态实现。
- **深浅色实机观感未验证**：全部颜色走令牌，但未在浅色主题下截图核对对比度。
- **升级 / 回滚的成功路径未真跑**：需要 root 运行的内核与一个真实的新二进制；只按 Go 契约实现了状态机与错误分支。
- **审计数据的真实形状未跑**：按 `handlers_audit.go` 的 DTO 实现；未连真实实例验证 detail 键值。
- 只在源码层核对；未在 VM（Ubuntu / Rocky）内验证，未涉及任何运行态资产（G-29）。

## 8. 纪律声明

- 只写 `web/src/views/settings/**` 与本报告；未改 `registry.tsx`、`Shell.tsx`、`App.tsx`、其它 views、`components`、`i18n`、`api/client.ts`、`store/**`、`styles/**`、`Makefile` / `scripts`、旧 `web/*.js`。
- 未新增 npm 依赖；未跑 VM / 构建；未 commit / push / amend / reset；未碰运行态。
