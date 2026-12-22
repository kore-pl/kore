# 0018 主壳 SolidJS 重构 · 旧实现盘点（迁移依据）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：进行中（分块盘点，由 lead 只读核对源码后落盘）· 里程碑 M5 · 依据 ADR-0080
> 写域：本文件。源码未改。行号与命令均相对 `kore` 仓根，采集于 2026-12-20。
> 纪律：字段名与形状一律以本仓源码为准，不凭记忆；未核对的部分显式标「待补」，不臆断。

## 1. 旧版信息架构（web/app.js + web/shell.js）

### 1.1 壳 API（web/shell.js）

`window.KoreShell = { mount, navigate, current, openConfig, ... }`（`web/shell.js:1219`）。

- `mount(routes)`：`routes = [{ id, label, render(container), children? }]`；一级项无 `views` 时直接渲染，有 `children` 时显示 tab 条。
- `navigate(id)`：`#/<hub>` 或 `#/<hub>/<sub>` 是唯一真源；未知 id 回退 `dashboard`。
- `current()`：当前视图 id；未挂载返回空串。
- 未知识别：`NOT_FOUND_ID = '404'` 兜底路由（`web/shell.js` 头部注释）。
- 图标：`ICONS` 对象内联 SVG path（20×20，currentColor，stroke 1.5），不引图标库。

### 1.2 一级导航与 hub 分区（web/app.js `HUB_DEFS`，约 :2780）

一级菜单固定 10 项（G-33 A6）：

| 一级 id | 名称 | tab / 分区（section） |
| --- | --- | --- |
| `dashboard` | 概览 | 直接渲染（无 tab） |
| `sites` | 网站 | `sites` 分区：`sites` + `batch`；tab `runtimes`；`appdeploy` 分区：`appdeploy` + `container` |
| `db` | 数据库 | `db` 分区：`db` + `db-tables` + `slowquery`；tab `redis` |
| `files` | 文件 | `files` 直接渲染；tab `backup` |
| `store` | 软件商店 | `store`；tab `plugins`（插件管理） |
| `monitor` | 监控 | `monitor` 分区：`monitor` + `health` + `report` + `topology` + `disk-analysis`；tab `logs`；tab `process`；tab `service`；`alert` 分区：`alert-rules` + `fault-drill` + `log-alerts` |
| `tasks` | 计划任务 | `tasks` 分区：`tasks` + `calendar` + `macros` |
| `security` | 安全 | `network` 分区：`firewall` + `waf` + `sshguard` + `dns` + `network`；`ssl` 分区：`ssl` + `cert-lifecycle`；`integrity` 分区：`integrity` + `discover` |
| `terminal` | 终端 | 直接渲染 `terminal` |
| `settings` | 设置 | `settings` 分区：`settings` + `webhook`；tab `sysconfig`；tab `user-center`；`governance` 分区：`snapshot` + `migrate` + `config-drift` |

### 1.3 旧 hash 书签重定向（`LEGACY_SUB`，web/app.js）

`#/<hub>/<旧 sub>` → `#/<hub>/<新 tab>?section=<旧 sub>`：

```
batch→sites/sites   container→sites/appdeploy   slowquery→db/db
disk-analysis→monitor/monitor   health→monitor/monitor   report→monitor/monitor
topology→monitor/monitor   fault-drill→monitor/alert   log-alerts→monitor/alert
calendar→tasks/tasks   macros→tasks/tasks   waf→security/network
sshguard→security/network   dns→security/network
cert-lifecycle→security/ssl   discover→security/integrity
snapshot→settings/governance   migrate→settings/governance
config-drift→settings/governance   webhook→settings/settings
```

### 1.4 视图加载

`SHELL_VIEWS`（web/app.js:2596）登记 `[全局名, /assets/<file>.js, i18n 键, 中文兜底]`；壳在切视图时动态注入脚本并调用全局名。单文件 bundle 化后改为按 key 懒加载 SolidJS 组件。

## 2. 旧视图模块清单（web/*.js，62 个，共 57,119 行）

最大者（行数）：app.js 3093（主壳+概览+登录）、waf.js 2252、backups.js 2040、tasks.js 2038、terminal.js 1951、monitor.js 1739、redis.js 1705、plugins-view.js 1579、db.js 1534、sshguard.js 1418、settings.js 1414、db-tables.js 1383、firewall.js 1348、store.js 1314、sites.js 1273、logs.js 1238、process.js 1235、files.js 1225、shell.js 1221、ssl.js 1169、appdeploy.js 1146、discover.js 1106、integrity.js 1078、search.js 1075。

不需要单独迁移的模块及去向：

| 旧文件 | 去向 |
| --- | --- |
| `i18n.js` / `i18n/*.js` | `web/src/i18n/**`（TS 模块，key 结构保留） |
| `theme.js` / `theme.css` | `web/src/store/theme.ts` + `styles/theme.css` |
| `onboarding.js` / `onboarding.css` | 共享组件或设置页内组件 |
| `shortcuts.js` | 共享组件（快捷键帮助） |
| `shell.js` | 由 `web/src/Shell.tsx` + 路由承接 |
| `app.js` | 拆为 App/概览/登录等（大部分归 dashboard 与 auth） |
| `config-panel.js` | 通用配置面板组件（`components/` 或 settings 子视图） |
| `monitor-cards.js` | monitor 视图子组件 |
| `search.js` | 顶栏全局搜索组件 |
| `alerts.js` | 顶栏告警中心组件（铃铛） |
| `plugins-view.js` | 商店 → 插件管理 tab |
| 其余 `<view>.js` | `web/src/views/<key>/index.tsx` |

### 2.1 每个视图 key 的目录约定（ADR-0080 阶段1）

`web/src/views/<key>/index.tsx` 默认导出组件，`key` 取旧 `SHELL_VIEWS` 的 sub 名（含连字符和小写规则）。注册表 `web/src/views/registry.tsx` 由 core-shell 维护，各批次实现者只写自己 key 的文件。

## 3. 每个视图调用的 API 端点（grep 自旧 web/*.js）

> 方法级细节（invoke 的具体 action 名与参数）与 Go 侧响应结构逐项对照「待补」；下表是可确认的路径面。

| 旧模块 | 端点前缀（去重） |
| --- | --- |
| alert-rules.js | `/api/v1/alerts` |
| alerts.js | `/api/v1/alerts` `/api/v1/audit` `/api/v1/plugins` `/api/v1/system/info` `/api/v1/system/metrics` |
| appdeploy.js | `/api/v1/invoke/app…` `/api/v1/plugins` |
| app.js | `/api/v1/audit` `/api/v1/auth/captcha` `/api/v1/auth/login` `/api/v1/invoke/cron/cron.list` `/api/v1/invoke/monitor/monitor.system` `/api/v1/invoke/ssl/ssl.list` `/api/v1/plugins` `/api/v1/scheduler/tasks` `/api/v1/store/presets` `/api/v1/system/info` `/api/v1/system/metrics` |
| audit.js | `/api/v1/audit` |
| backups.js | `/api/v1/invoke/backup/…` `/api/v1/plugins` `/api/v1/scheduler/tasks` |
| batch.js | `/api/v1/invoke/…` |
| calendar.js | `/api/v1/invoke/cron/…` `/api/v1/scheduler/tasks` |
| cert-lifecycle.js | `/api/v1/invoke/ssl/…` `/api/v1/scheduler/tasks` |
| config-drift.js | `/api/v1/audit` `/api/v1/snapshots` `/api/v1/snapshots/{id}/diff` `/api/v1/snapshots/{id}/rollback` |
| config-panel.js | `/api/v1/invoke/…` |
| container.js | `/api/v1/invoke/container/…` |
| credentials.js | `/api/v1/credentials` `/api/v1/plugins` |
| db.js | `/api/v1/invoke/db…` `/api/v1/invoke/discover/…` |
| db-tables.js | `/api/v1/invoke/…` |
| discover.js | `/api/v1/invoke/discover/…` `/api/v1/plugins` |
| disk-analysis.js | `/api/v1/system/disk` |
| dns.js | `/api/v1/invoke/dns/…` |
| fault-drill.js | `/api/v1/plugins` |
| files.js | `/api/v1/invoke/file/…` |
| firewall.js | `/api/v1/invoke/firewall/…` |
| health.js | `/api/v1/alerts` `/api/v1/plugins` `/api/v1/scheduler/tasks` `/api/v1/system/info` `/api/v1/system/metrics` `/api/v1/system/upgrade` |
| integrity.js | `/api/v1/invoke/integrity/…` `/api/v1/scheduler/tasks` |
| log-alerts.js | `/api/v1/alerts` `/api/v1/invoke/logs/…` `/api/v1/log` |
| logs.js | `/api/v1/invoke/logs/…` |
| macros.js | `/api/v1/invoke/…` |
| migrate.js | `/api/v1/migrate/apply` `/api/v1/migrate/export` `/api/v1/migrate/preview` |
| monitor-cards.js | `/api/v1/system/metrics` |
| monitor.js | `/api/v1/alerts` `/api/v1/invoke/monitor/…` `/api/v1/system/metrics` |
| network.js | `/api/v1/invoke/network/…` |
| onboarding.js | `/api/v1/onboarding/done` |
| plugins-view.js | `/api/v1/invoke/…` `/api/v1/plugins/{id}` `/api/v1/store/install` `/api/v1/store/refresh` |
| process.js | `/api/v1/invoke/process/…` |
| redis.js | `/api/v1/invoke/discover/…` `/api/v1/invoke/redis/…` |
| report.js | `/api/v1/alerts` `/api/v1/audit` `/api/v1/invoke/backup/backup.jobs` `/api/v1/invoke/monitor/monitor.system` `/api/v1/plugins` |
| runtimes.js | `/api/v1/invoke/runtime…` |
| search.js | `/api/v1/invoke/…` `/api/v1/plugins` `/api/v1/store/plugins` |
| security.js | `/api/v1/security/{ipallow,status,tokens,totp/begin,totp/disable,totp/enable}` `/api/v1/system/info` |
| service.js | `/api/v1/invoke/service/…` |
| settings.js | `/api/v1/auth/{logout,password,session}` `/api/v1/invoke/…` `/api/v1/system/{info,upgrade,upgrade/rollback}` `/api/v1/system/upgrade/jobs/{id}` |
| sites.js | `/api/v1/invoke/site/…` `/api/v1/plugins/…` `/api/v1/store/{install,plugins}` |
| slow-query.js | `/api/v1/invoke/db…` |
| snapshot.js | `/api/v1/snapshots` |
| sshguard.js | `/api/v1/invoke/ssh…` `/api/v1/plugins/ssh…` |
| ssl.js | `/api/v1/invoke/ssl/…` `/api/v1/scheduler/tasks` |
| store.js | `/api/v1/events`（SSE） `/api/v1/invoke/…` `/api/v1/plugins/{id}` `/api/v1/store/{install,plugins,presets}` |
| sysconfig.js | `/api/v1/invoke/sysconfig/…` |
| tasks.js | `/api/v1/invoke/cron/…` `/api/v1/scheduler/tasks/{id}/runs` |
| terminal.js | `/api/v1/invoke/{file,terminal}/…` |
| topology.js | `/api/v1/invoke/{container,discover,site}/…` `/api/v1/plugins` |
| user-center.js | `/api/v1/auth/{logout,password}` `/api/v1/security/{login,overview,sessions,sessions/revoke}` |
| waf.js | `/api/v1/invoke/waf/…` |
| webhook.js | `/api/v1/webhook` |

## 4. 认证与会话契约（internal/core/httpapi，已逐项核对）

### 4.1 登录 `POST /api/v1/auth/login`

请求体（`handlers_auth.go:20` `loginRequest`）：

```json
{ "username": "admin", "password": "…", "otp": "可选6位/恢复码",
  "captcha_id": "挑战 id（挑战态才要）", "captcha_answer": "用户答案" }
```

状态与错误码：

| 场景 | HTTP | code | 文案（原文） |
| --- | --- | --- | --- |
| 请求体非法 | 400 | `E_INVALID` | 请求体非法 |
| 账号为空 | 400 | `E_INVALID` | 请输入账号 |
| 账号错 | 401 | `E_UNAUTHORIZED` | 账号或口令错误 |
| IP 不在白名单 | 403 | （`writeLoginDenied`） | — |
| 需验证码（首次口令错误后） | 428 | `E_CAPTCHA_REQUIRED` | 密码错误次数过多，请点登录框右侧的验证码图片… |
| 验证码错/过期 | 401 | `E_CAPTCHA_INVALID` | 验证码不对或已过期，请点『换一张』… |
| 口令错（首次） | 401 | `E_UNAUTHORIZED` | 密码错误，请输入右侧验证码 |
| 口令错（限速后） | 429 | `E_RATELIMIT` | 尝试太频繁，请 N 秒后再试（带 `Retry-After`） |
| 需要两步验证 | 428 | （`write2FARequired`） | — |
| 两步码错 | 401 | （`write2FAInvalid`） | — |
| 校验繁忙 | 429 | `E_RATELIMIT` | 登录校验繁忙，请稍后重试 |

成功 200：`{ "authenticated": true, "expires_at": "<RFC3339 UTC>" }`，同时下发 `kore_session`（HttpOnly）与 `kore_csrf`（非 HttpOnly，双提交）cookie。

### 4.2 验证码 `GET /api/v1/auth/captcha`（公开，登录前可读）

200：`{ "captcha_id": "…", "image": "data:image/png;base64,…", "text_question": "文本加法替代", "expires_in": 120 }`；限流 429 `E_RATELIMIT` + `Retry-After: 60`；未启用 501 `E_UNSUPPORTED`。

### 4.3 会话与登出

- `GET /api/v1/auth/session` → 200 `{ authenticated: true, expires_at }`；无效 401 `E_UNAUTHORIZED`「会话无效」。
- `POST /api/v1/auth/logout` → 幂等 200 `{ authenticated: false }`（CSRF 豁免）。
- `GET /api/v1/system/info` 用于三态探测：200 已登录 / 401 未登录 / 网络错误。

### 4.4 改密 `POST /api/v1/auth/password`

请求：`{ "username": "…", "current_password": "…", "new_password": "…" }`（`handlers_password.go:44-48`）。新口令最小长度 12（`passwordMinLen`）。

### 4.5 CSRF

- Cookie 名 `kore_csrf`，请求头 `X-Kore-CSRF`（`middleware.go:169-170`）。
- 校验：非安全方法、非豁免路径时 `header == cookie` 且非空。豁免：健康检查、login、logout、captcha（`isCSRFExempt`）。
- `kore_session` 的 cookie 名由 `auth.CookieName` 定义。
- 改密提示：响应头 `X-Kore-Password-Hint: 1`（非阻断，`middleware.go:23`）。

## 5. 主题 / i18n / 静态壳

- 主题：`<html data-kore-theme="<mode>" data-kore-effective="<light|dark>">`（`web/theme.js:19`），localStorage 键 `kore.theme`；令牌在 `theme.css` 按 `data-kore-effective` 覆盖（`web/theme.js:44-45`）。
- i18n：`kore_locale` 存语言；默认 `zh-CN`，`en-US` 懒加载；`t(key, params)` 回退中文表，不显示键名（`web/i18n.js`）；中文表约 73 个 key（含 `nav.*`、`common.*`）。
- 静态托管：`GET /` → `dist/index.html`（no-store）；`GET /assets/{file}` → `dist/{file}`（后缀白名单，immutable）（`internal/core/httpapi/server.go:36-40,655-700`）。

## 6. G-33 可用性门禁的旧解析口径（scripts/usability-check.sh）

- A4：扫 `web/*.js` 与插件 `web/*.js|*.html` 字符串字面量里的内部术语。
- A5：视图集合 = 注册表引用的懒加载模块 + 内联视图（app.js）。
- A6：解析 `SHELL_ROUTES|HUB_DEFS|HUB_ROUTES|FIRST_LEVEL_ROUTES = [ … ];`，数 `id: '…'` 一级项 ≤10，且 store 与 plugins 不得并存（`:220-327`）。
- A7：读 `web/usability.yaml` 的 `views.<id>.main_flow` 步数 ≤3。
- 迁到 SolidJS 后需改为解析 `web/src/Shell.tsx`/`registry.tsx`（TSX 正则），判据不得放宽。

## 7. 迁移批次（与 Timeline 对齐）

| 批次 | 视图 key | 写域 |
| --- | --- | --- |
| batch1 | dashboard、store、plugins、settings | `web/src/views/{dashboard,store,plugins,settings}/**` |
| batch2 | files、backup、sites、runtimes、appdeploy、container | `web/src/views/{files,backup,sites,runtimes,appdeploy,container}/**` |
| batch3 | db、db-tables、slowquery、redis、logs、monitor、alert-rules、fault-drill、log-alerts、tasks、calendar、macros、terminal | 对应目录 |
| batch4 | firewall、waf、sshguard、dns、network、ssl、cert-lifecycle、integrity、discover、sysconfig、snapshot、migrate、config-drift、webhook、user-center | 对应目录 |

## 8. 待补（后续轮次逐项补齐，不臆断）

1. 各视图 `invoke` 的具体 action 名、参数与 Go 侧响应 struct 逐项对照。
2. 每个视图的 destroy/定时器/SSE 清理行为。
3. 现有新骨架（Dashboard/Store/Login）与真实契约的逐项差异表。
4. 共享组件与样式令牌清单（类名级别）。
5. G-32 图表视图清单。

## 9. invoke 调用约定（已核对）

旧视图各自定义局部 helper（如 `web/process.js:58` `function invoke(method, params)`，`API = '/api/v1/invoke/process/'`），最终形态统一为：

```
POST /api/v1/invoke/<plugin-id>/<plugin-id>.<action>
Content-Type: application/json
X-Kore-CSRF: <cookie kore_csrf 值>
body: 参数对象（如 { pid, value, confirm: true }）
```

- `<action>` 可含点号（如 `process.watchdog.suggest`、`db.action.analyze`）与下划线（ADR-0047，如 `integrity.verify_file`）。
- 插件方法清单来自内核 `/api/v1/plugins` 返回的 `methods` 字段与各插件 `info.json`；无插件时视图必须给可操作空态。
- 旧视图的字符串常量里混有大量 i18n key（如 `redis.btn.bgsave`）与 DOM 属性，不能当成方法名；提取真实方法应以「invoke('...') / API 前缀拼接」为准，逐视图核对。
