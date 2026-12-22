# 0018 主壳 SolidJS 重构 · batch3 视图报告：tasks / calendar / macros
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，验证待 verifier · 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 写域：`web/src/views/tasks/**`、`web/src/views/calendar/**`、`web/src/views/macros/**`（+ 本报告）
> 纪律：未改 `registry.tsx` / `Shell.tsx` / `App.tsx` / 其它 views / components / i18n / api/client.ts / store / styles / Makefile / scripts / 旧 `web/*.js`；未新增 npm 依赖；未跑构建与 VM 验证。

## 0. 结论

三个视图已从占位 stub 替换为真实实现，默认导出组件、文件头保留旧模块来源注释，路由注册沿用 `registry.tsx` 已有条目（`tasks` / `calendar` / `macros`），无需改共享文件。

- **tasks**：系统 crontab 与内核调度任务的统一管理页，覆盖旧版的任务列表、新建 / 编辑 / 启停 / 批量启停 / 立即执行 / 删除 / 修复路径、执行结果与关键日志、逐次执行历史、系统 cron 日志、内核任务列表 / 立即执行 / 执行历史 / 改计划 / 删除。
- **calendar**：把内核调度任务与 crontab 任务聚合进月视图，支持上 / 下月与今天、来源图例、任务详情与跳转、手机日程清单。
- **macros**：录制 / 命名 / 保存 / 回放 / 编辑 / 删除操作宏，含单步失败策略、进度与逐步结果、执行历史、敏感参数脱敏与跳过。

## 1. 文件清单

### 1.1 tasks（9 个文件）

| 文件 | 作用 |
| --- | --- |
| `web/src/views/tasks/index.tsx` | 视图入口与状态编排：加载、权限锁定、表单、确认框、结果面板、执行历史、系统日志 |
| `web/src/views/tasks/api.ts` | 类型与调用封装：cron 插件方法、`/api/v1/scheduler/tasks` 系列、插件可用性 |
| `web/src/views/tasks/format.ts` | 纯函数：人话时间 / 时长 / cron、关键行、执行判定、状态映射、请求头解析、内置预设 |
| `web/src/views/tasks/TaskForm.tsx` | 新建 / 编辑抽屉：类型三段、预设优先的时间表达式、三类字段、就地校验 |
| `web/src/views/tasks/CronList.tsx` | crontab 列表：批量选择、失败标记、最近执行、行内操作 |
| `web/src/views/tasks/SchedList.tsx` | 内核任务列表：计划 / 下次 / 最近结果 / 操作 |
| `web/src/views/tasks/SchedEditDialog.tsx` | 就地改计划：表达式或固定间隔 + 启停 |
| `web/src/views/tasks/RunPanel.tsx` | 执行结果与日志：结论、元信息、关键行、折叠全量输出、内核执行历史 |
| `web/src/views/tasks/tasks.css` | 视图样式（`tasks-` 前缀，只读 `var(--kore-*)` 令牌） |

### 1.2 calendar（3 个文件）

| 文件 | 作用 |
| --- | --- |
| `web/src/views/calendar/index.tsx` | 月视图、来源归一、两源独立加载、详情弹窗、手机日程清单 |
| `web/src/views/calendar/cron.ts` | cron 字段匹配 / 某天是否执行 / 人话表达式 / 日期 key |
| `web/src/views/calendar/calendar.css` | 视图样式（`calendar-` 前缀） |

### 1.3 macros（4 个文件）

| 文件 | 作用 |
| --- | --- |
| `web/src/views/macros/index.tsx` | 视图入口：列表 / 详情 / 编辑、录制条、回放与历史 |
| `web/src/views/macros/storage.ts` | 显式数据形状、localStorage 读写、脱敏、方法中文标签 |
| `web/src/views/macros/recorder.ts` | 模块级录制会话 + 仅在录制期安装的 fetch 钩子 |
| `web/src/views/macros/macros.css` | 视图样式（`macros-` 前缀） |

## 2. 功能对照

### 2.1 tasks（旧 `web/tasks.js`，2038 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| `cron.list` 读取、warning 灰条、权限只读锁定 | `index.tsx` `loadCron()` + 权限提示条 | `E_UNAUTHORIZED / E_NEED_ROOT / 权限` 判据与旧版一致；锁定时禁用写操作 |
| 空态「用预设创建第一个任务 / 手动填写 / 重试 / 去商店」 | `CronList.tsx` 空态 + `EmptyState` | 插件缺失 / 未启用另有「去软件商店」空态 |
| 常用任务预设（`cron.templates`，失败回退内置 4 张） | `index.tsx` 快捷预设卡 + `format.ts` `BUILTIN_PRESETS` | 点卡片打开抽屉并预填；示例路径 `/var/www`、`/var/backups` 保留必改警示 |
| 新建 shell / http / plugin 三类任务 | `TaskForm.tsx` + `submitForm()` | shell / http 走 `cron.add`；plugin 直接建内核任务（见 §2.4 偏差 1） |
| 编辑（仅 shell，`cron.replace`，备注只读） | `TaskForm.tsx` 编辑态 + 确认框 | http 任务编辑按钮禁用并说明「删除后重建」 |
| 启停（`cron.enable` / `cron.disable`，乐观更新 + 失败回滚） | `toggleEntry()` | 成功后刷新并展示备份路径 |
| 批量启用 / 停用（`cron.batch`） | `CronList.tsx` 批量条 + `batch()` | 旧插件无 `cron.batch` 时给逐条操作指引 |
| 立即执行（`cron.run`，确认 + 60 秒同步） | `runEntry()` + `api.ts` `runCronTask()` | 前端超时 75 秒（插件预算 60 秒 + 余量） |
| 执行结果面板（结论 / 元信息 / 关键行 / 全量折叠） | `RunPanel.tsx` | 成功 / 失败 / 超时 / 跳过分色，错误行 + 首尾优先 |
| 逐次执行历史（`cron.runlog`，只看失败） | `index.tsx` 执行历史面板 | 行内「最近执行」优先本页结果，其次持久 runlog |
| 系统 cron 日志（`cron.logs`，available=false 如实说明） | `index.tsx` 系统日志面板 | 来源与 note 原样展示，不伪装成功 |
| 内核任务列表 / 立即执行 / 执行历史 / 改计划 / 删除 | `SchedList.tsx` + `SchedEditDialog.tsx` + `RunPanel.tsx` | `kore` 内置任务禁止改计划并说明原因 |
| 任务路径风险（`binary_status` stale / missing）与「修复路径」 | `format.ts` `entryRisk()` + `fixPaths()`（`cron.migrate`） | 行内红色 chip + 二次确认 |
| 行内「只看异常」过滤、异常计数 | `CronList.tsx` + `abnormalCount` | 异常 = 路径风险或最近执行失败 |
| 备份路径展示、CSRF、错误码保留 | `backupPath` + 共享 `api/client` | 不吞错误码，失败给下一步 |
| 跨视图预填（`sessionStorage: kore:task-draft:v1`） | `applyTaskDraft()` | 白名单字段、读完即删、不自动提交 |

### 2.2 calendar（旧 `web/calendar.js`，483 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 聚合 `GET /api/v1/scheduler/tasks` 与 `cron.list` | `index.tsx` `load()` | 两源独立成败；一个失败仍显示另一个 |
| 月视图、上 / 下月、今天、周标题（周日在前） | `index.tsx` + `cells()` + `shiftMonth()` / `goToday()` | 与旧版一致 |
| 内核任务按 `next_run_at` 精确落格 + cron 递推 | `groups()` | 无 cron 的 interval 任务只标 `next_run_at`，不臆造历史 |
| crontab 只按日 / 周 / 月字段推算「哪天会跑」 | `cron.ts` `cronRunsOn()` | 不编造时分；详情里标「内核不提供精确时间」 |
| 来源图例（内核 / 插件 / 系统计划任务） | `index.tsx` 图例 + `calendar.css` | 三类来源用不同色点 |
| 任务详情弹窗、去对应页面 | `Modal` + `detail()` + `navigate()` | 来源、周期、下次、上次结果、状态、命令 |
| 空态「去创建计划任务」、来源说明、页脚 | `EmptyState` + `sourceNotes()` + 页脚 | 空态带回计划任务页的出口 |
| 手机窄屏可用 | `calendar.css` `@media (max-width: 639px)` | 网格只留日期，任务转为 ≥44px 的日程清单 |

### 2.3 macros（旧 `web/macros.js`，649 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 录制主壳 invoke 请求（fetch 拦截） | `recorder.ts` | 只在录制期安装钩子；会话是模块级，切视图继续录 |
| `localStorage kore.macros.v1` 持久化 | `storage.ts` | 形状与旧版一致：`version / macros / history` |
| 命名保存 / 放弃 / 录制条 | `index.tsx` 录制条 | 名称必填；无步骤时明确提示 |
| 宏列表、上次结果徽标、执行 / 编辑 / 删除 | `index.tsx` 列表 + `ConfirmDialog` | 删除走二次确认 |
| 回放：逐步执行、进度、逐步结果 | `execute()` | 复用共享 `invoke(plugin, method, params)` |
| 单步失败策略（停止 / 继续） | `OnFailPicker` | 保存进宏定义 |
| 编辑：重命名、步骤上移 / 下移 / 移除 | 编辑视图 + `StepList` | 每次改动立即落盘 |
| 执行历史（全局与单个宏，最多 30 条） | `HistoryBlock` + `HISTORY_MAX` | 旧口径一致 |
| G-30 敏感字段脱敏、回放跳过 | `sanitizeParams()` + `execute()` | 命中字段名置 `null` 并标 `redacted`；绝不把占位符发出去 |
| 方法名中文标签 | `METHOD_LABEL` + `stepLabel()` | 未命中回退原始限定名，不臆造 |

### 2.4 与旧版的有意偏差

1. **plugin 型任务直接建内核任务**：旧版先调 `cron.add` 拿 `scheduler_task` 建议再 `POST /api/v1/scheduler/tasks`。新版表单对 plugin 类型直接 `POST /api/v1/scheduler/tasks`（`SchedulerCreateInput`：`name / plugin / method / params / schedule / interval_s / timeout_s / enabled`），不依赖 cron 插件是否安装；内核本来就是 plugin 型任务的唯一执行者（ADR-0019）。crontab 型任务仍走 cron 插件。
2. **不轮询**：旧版也没有轮询；新版明确只在挂载与用户操作后读取（G-19），卸载时以 generation 计数作废在途响应。
3. **表单进抽屉**：旧版是一长页；新版把新建 / 编辑收进 `Drawer`，主页面只保留列表、结果与历史，减少首屏噪音（DESIGN-SYSTEM C5 预设优先）。
4. **时钟预设优先**：时间表达式默认只露 4 个常用预设 + 「自定义」，展开自定义才显示输入框、示例与就地校验。
5. **插件任务不写 crontab**：与旧版最终行为一致；新版不再经过 cron 插件的 `cron.add` 建议路径。

## 3. 契约引用

> 字段名与形状以本仓源码为准；前端只在共享 `api/client.ts` 之上做类型声明，不另造后端字段。

### 3.1 cron 插件（`kore-plugin-cron/info.json` methods + `internal/croncore/types.go`）

调用形态：`POST /api/v1/invoke/cron/cron.<verb>`，body 为参数对象，CSRF 由共享 client 注入。

使用的 verb（info.json 0.9.1 均有声明）：

| verb | 参数 | 用到的结果字段 |
| --- | --- | --- |
| `cron.list` | `{}` | `entries[]`（`index / type / schedule / command / comment / raw / enabled / task_name / wrapped / binary_status / binary_note`）、`warning`、`stale_count`、`stable_path`、`stable_path_state` |
| `cron.add` | `type / schedule / command / comment / url / method / headers / body` | `backup_path`、`entry`、`scheduled_log`、`note` |
| `cron.replace` | `index / schedule / command` | `backup_path`、`entry` |
| `cron.remove` | `index` | `backup_path`、`removed` |
| `cron.enable` / `cron.disable` | `index` | `entry`、`enabled`、`changed`、`backup_path` |
| `cron.run` | `index` | `exit_code / timed_out / duration_ms / command / output / output_bytes / task_name / log_error` |
| `cron.runlog` | `limit: 50` | `available`、`entries[]`（`task_name / started_at / duration_ms / exit_code / output_head / output_bytes / truncated / mode / timed_out`）、`note` |
| `cron.logs` | `limit: 50` | `available`、`source`、`entries[]`（`time / user / command / pid`）、`note` |
| `cron.templates` | `{}` | `templates[]`（`id / name / description / schedule / type / command / url / comment`）、`note` |
| `cron.batch` | `action: enable\|disable`、`ids[]` | `succeeded[]`、`failed[]`（`id / error`）、`note` |
| `cron.migrate` | `{}` | `rewritten`、`backup_path`、`stable_path`、`stable_ready`、`skipped`、`note` |

### 3.2 内核调度器（`internal/core/httpapi/handlers_scheduler.go` + `internal/core/scheduler/{task,input}.go`）

| 端点 | 用途 | 关键字段 |
| --- | --- | --- |
| `GET /api/v1/scheduler/tasks` | 任务列表 | `tasks[]`：`id / name / plugin / method / params / schedule / interval_s / enabled / timeout_s / next_run_at / last_run_at / last_result / missed_count / created_at` |
| `POST /api/v1/scheduler/tasks` | 创建 | `CreateInput`：`name / plugin / method / params / schedule / interval_s / timeout_s / enabled` |
| `PUT /api/v1/scheduler/tasks/{id}` | 改计划 / 启停 | `UpdateInput`：`name / params / schedule / interval_s / timeout_s / enabled`（插件与方法不可改） |
| `POST /api/v1/scheduler/tasks/{id}/run` | 立即执行 | `Run`：`task_id / started_at / finished_at / status / error / dur_ms` |
| `GET /api/v1/scheduler/tasks/{id}/runs?limit=20` | 执行历史 | `runs[]`、`count`、`note`（内核保留最近 100 条） |
| `DELETE /api/v1/scheduler/tasks/{id}` | 删除 | `deleted` |

状态取值与后端常量一致：`ok / failed / timeout / skipped / missed`；错误分类沿用 HTTP 层映射（400 `E_INVALID`、404 `E_NOTFOUND`、409 `E_CONFLICT`、501 `E_UNSUPPORTED`）。

### 3.3 宏涉及的插件方法

宏不绑定具体插件：录制时按实际 `POST /api/v1/invoke/<plugin>/<plugin>.<method>` 捕获，回放时逐条重放同一契约。中文标签覆盖旧版 `METHOD_LABEL` 里的 `site.*` / `ssl.*` 动作（如 `site.create`、`site.config.set`、`ssl.import`、`ssl.renew.set`、`ssl.acme.issue`），未列出的方法回退原始限定名。依赖插件未装时，回放会在对应步骤给出插件返回的错误原文与「检查该步骤当前状态」的提示。

## 4. 设计 / 可访问性 / 移动端

- **视觉**：页头（H1 + 说明）、数字概况条（Display 档）、面板分区；表格行高、12/13/14/15/20/32 字号档；间距只用 4/8/12/16/24。
- **主题**：颜色全部 `var(--kore-*)`，深浅色随 `html[data-kore-effective]` 自动切换；视图内不读写主题属性。
- **状态双通道**：状态一律「色点 + 文本」，不只靠颜色；失败行另有左侧红色内阴影。
- **可访问性**：表格有 `scope="col"` 表头与 `data-label` 手机标签；按钮均有可读文本或 `aria-label`；筛选 / 只看失败用 `aria-pressed`；进度条用 `role="progressbar"` + `aria-valuenow`；弹层复用共享 `Modal` / `Drawer` / `ConfirmDialog`（焦点陷阱、Esc、焦点归还）。
- **移动端 390px**：表格在 `<640px` 转卡片（`td::before` 读 `data-label`），按钮与输入 ≥44px，表单控件 `font-size:16px` 防 iOS 聚焦放大；日历网格在手机只留日期，任务改在日程清单点选（每项 ≥44px）。
- **键盘**：所有操作都是原生 button / input / select / textarea；Tab 可达、Enter/Space 激活、Esc 关弹层由共享弹层实现。

## 5. i18n 口径

- 每个视图用本地 `tt()`：`t('<view>.<key>', params, '中文兜底')`，不显示 key 名。
- 视图卡**未改** `web/src/i18n/**`（写域限制）；英文表缺项时按约定回退中文。
- `macros.title` / `macros.subtitle` 复用英文表现有 key；tasks / calendar 的新文案待 i18n 负责人统一加表。

## 6. 未验证项（verifier 需补齐）

1. **构建未验证**：本卡未跑 `pnpm -C web run build`（含 `tsc -b`）与 `bash scripts/frontend-check.sh`；按派发口径由 verifier 在 VM 内执行并留证据。只做过一次内存语法解析（rolldown 解析 13 个新文件，全部通过，不产出任何文件），**不是类型检查、不是构建**。
2. **G-28 双端截图未做**：需要真实运行主壳后截 1440×900 / 390×844 两套图并写三问自评；本卡只交付代码与说明。
3. **VM E2E 未做**：真实登录、crontab 读写、权限不足场景（非 root / 无 crontab）、内核任务创建 / 执行 / 改计划 / 删除、宏跨视图录制与回放均未在运行实例上验证。
4. **可操作空态未实测**：cron 插件未安装 / 未启用、插件列表读取失败、系统无 cron 日志源等分支只按代码路径实现，未逐一在 VM 里制造条件验证。
5. **宏的 fetch 钩子**只在源码层核对：录制期间切到其它视图继续捕获、停止后还原 `window.fetch`、隐私模式写盘失败提示，均需实机验证。
6. **英文界面**：未在 `en-US` 下逐个视图核对回退效果（预期为中文兜底）。
7. **390px 无横向滚动**：CSS 已按断点实现并人工推演，未用真机 / 浏览器量测 `document.scrollWidth`。

## 7. 纪律声明

- 未 commit / push / amend / reset；未触碰运行态资产；未安装宿主包。
- 未修改共享文件：`registry.tsx`、`Shell.tsx`、`App.tsx`、`main.tsx`、`api/client.ts`、`store/**`、`components/**`、`i18n/**`、`styles/**`、`Makefile`、`scripts/**`、旧 `web/*.js`。
- 未新增第三方依赖；未在宿主机或 VM 跑构建 / 测试。
