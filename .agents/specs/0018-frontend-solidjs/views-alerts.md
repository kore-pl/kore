> 状态: 实现完成（构建未验证）· 归属: implementer（view-alerts）· 里程碑: M5 · 日期: 2026-12-22 · 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](./conventions.md)、[inventory](./inventory.md)
> Timeline: tree-55511702ab6ffe3f · tasks=views-batch3 · 写域: `kore/web/src/views/{alert-rules,fault-drill,log-alerts}/**`（本报告除外）

# 0018 · alert-rules / fault-drill / log-alerts 三视图迁移

一句话：把旧 `web/alert-rules.js`（482 行）、`web/fault-drill.js`（445 行）、`web/log-alerts.js`（513 行）
忠实迁移为 SolidJS 视图，落在各自 `web/src/views/<key>/`，默认导出组件；所有请求走共享
`api/client.ts`，状态表达复用共享组件与 `--kore-*` 令牌。

## 1. 文件清单

| 视图 | 文件 | 行数 | 职责 |
| --- | --- | --- | --- |
| alert-rules | `index.tsx` | 288 | 入口：页头、消息条、表单开关、规则列表、最近告警、删除确认 |
| alert-rules | `types.ts` | 233 | 监控项词表、`AlertRule` 显式 schema、本机读写收口、校验、`/api/v1/alerts` 契约类型 |
| alert-rules | `RuleForm.tsx` | 133 | 新建 / 编辑表单；监控项切换带出建议阈值、单位、范围与帮助 |
| alert-rules | `RulesList.tsx` | 97 | 规则行卡片：启停、测试触发、编辑、删除（含进行中态） |
| alert-rules | `RecentAlerts.tsx` | 133 | 只读最近告警：核对测试触发是否真的落库；加载 / 错误 / 空三态 |
| alert-rules | `alert-rules.css` | 358 | 本视图样式（`.ar-*`，只引用令牌） |
| fault-drill | `index.tsx` | 544 | 入口：页头、安全承诺、场景 / 目标 / 执行 / 报告四区、确认弹层、清空确认 |
| fault-drill | `drill.ts` | 227 | 场景词表、核心屏蔽 + 白名单判定、报告本机存储与格式化 |
| fault-drill | `fault-drill.css` | 486 | 本视图样式（`.fd-*`） |
| log-alerts | `index.tsx` | 367 | 入口：数据加载、规则 CRUD、启停、删除确认、扫描编排、表单挂载 |
| log-alerts | `api.ts` | 190 | 真实契约类型（规则 / 命中 / 扫描 / 来源 / tail）、invoke 封装、扫描体预算 |
| log-alerts | `RuleForm.tsx` | 169 | 弹窗表单：关键字 + 常用预设 + 来源 + 级别 + 启用 |
| log-alerts | `RulesPanel.tsx` | 144 | 规则面板：加载 / 错误 / 空三态、启停开关、编辑 / 删除 |
| log-alerts | `HitsPanel.tsx` | 105 | 命中面板：扫描来源选择、「立即扫描」、结果摘要、命中表 |
| log-alerts | `log-alerts.css` | 436 | 本视图样式（`.la-*`） |

三视图合计 15 个文件、约 3910 行（含 CSS）。未新增 npm 依赖。

## 2. 功能对照（旧 → 新）

### 2.1 告警规则 `web/alert-rules.js` → `views/alert-rules/`

| 旧行为 | 新实现 | 说明 |
| --- | --- | --- |
| 规则存本机 `kore:alert-rules:v1`，读盘 normalize / 去重 | `types.ts:loadRules/normalizeRule` | 同键同形状，升级后旧规则不丢；坏数据逐字段丢弃 |
| 新建 / 编辑规则（名称、监控项、阈值） | `RuleForm.tsx` + `saveDraft` | 监控项切换自动带出建议阈值与单位；表单按需展开 |
| 阈值范围与帮助随监控项走（cpu/memory/disk/load） | `types.ts:METRICS` | 与旧词表一致，不手填魔法数 |
| 表单校验（≥8 字、含「请/应/需/例/如」） | `types.ts:validateRule` | 文案保留旧版口径，错误就地显示在字段下 |
| 启用 / 停用 | `RulesList` → `toggle` | `aria-pressed` 双通道，立即写回本机 |
| 删除（旧为行内二次确认） | `ConfirmDialog` | 危险操作统一走共享确认框 |
| 测试触发：`POST /api/v1/alerts`，回填最近触发 / 累计次数 | `testTrigger` | 真实端点；成功后展示返回的 `AlertView` 标题与时间 |
| 重新加载本机规则 | 页头「重新加载」 | 同旧行为 |
| 旧版无告警历史入口 | 新增只读「最近告警」 | `GET /api/v1/alerts?limit=8`；核对测试触发，不轮询 |
| 提示 / 错误条 | `notice` / `error` + `role=status/alert` | 关闭按钮，不吞错误 |

### 2.2 故障演练 `web/fault-drill.js` → `views/fault-drill/`

| 旧行为 | 新实现 | 说明 |
| --- | --- | --- |
| 读 `GET /api/v1/plugins` | `load()` | 仅取 `id/name/state/enabled`；失败给重试 |
| 核心插件屏蔽 + 非核心白名单 + 在用提示 | `drill.ts:classify` | 判定顺序与旧版一致，原因为人话 |
| 不可演练插件逐条列出原因 | 折叠 `<details>` | 信息保留，默认不淹没可操作项 |
| 3 个场景（风险 / 可逆 / 会做什么 / 预期） | `SCENARIOS` + 场景卡 | `aria-pressed` 选中态 |
| 选目标插件 | 列表「选择 / 已选」 | 触摸目标 ≥44px |
| 强确认：列目标 / 影响 / supervisor 重启，输入插件 ID 解锁 | `Modal` + 输入校验 | Enter 可直接开始；焦点由 overlay 负责 |
| 10 秒本地观察倒计时 | `setInterval` + 进度条 | 可取消；卸载 / 完成后清理，不轮询后端 |
| 演练结果（只读模拟） | `runResult` 区块 | 明确标注「只读模拟」 |
| 报告存 `kore:faultdrill:v1`，最多 50 条，展示 10 条 | `drill.ts:loadReports/saveReport` | 读盘收口；与界面状态同步 |
| 导出报告 JSON | Blob 下载 | URL 1 秒后 revoke，卸载时清掉 revoke 定时器 |
| 清空本地报告 | `ConfirmDialog` | 不可逆操作二次确认 |
| 绝不 kill / 注入 / 写盘 | 保持 | 无任何后端写操作 |

### 2.3 日志告警 `web/log-alerts.js` → `views/log-alerts/`

| 旧行为 | 新实现 | 说明 |
| --- | --- | --- |
| `GET /api/v1/log-alerts` 读规则 + 命中 | `loadRules` | 真实字段 `rules/hits/note` |
| 来源下拉走 `invoke logs.sources` | `loadSources` | 失败降级提示，不阻塞规则配置 |
| 新增 / 编辑规则（关键字、来源、级别、启用） | `RuleForm` 弹窗 | 预设 ERROR/panic/timeout 一键填入 |
| 启停规则 | `RulesPanel` 开关 | `role=switch` + `aria-checked`，颜色之外有文字 |
| 删除规则（旧为行内确认） | `ConfirmDialog` | 删除后命中历史保留 |
| 立即扫描：`logs.tail` 200 行 → `POST /log-alerts/scan` | `scanNow` | 一次性动作，无跟随循环 |
| 命中历史表（时间 / 来源 / 关键字 / 脱敏片段） | `HitsPanel` + 共享 `Table` | 最新 50 条；窄屏表内横向滚动 |
| 进程内存储提示 | 服务端 `note` 原样展示 | 明确「重启后需重新配置」 |
| 旧版用 `rule.Keyword` 等大写字段 | 修正为 snake_case | 旧字段读不到值，属真实契约修正 |
| 旧版「打开告警中心」按钮 | 移除，改为划界说明 | 新主壳没有独立告警中心视图；不链接死路由 |

## 3. 契约引用（逐项对照 Go 处理器）

| 前端调用 | 端点 | Go 真源 | 请求 / 响应 |
| --- | --- | --- | --- |
| `RecentAlerts` | `GET /api/v1/alerts?limit=8` | `handlers_alerts.go:handleAlertsList` → `alertsListBody` | `{alerts: AlertView[], count, unread, limit}`；`AlertView{id,ts,severity,source,title,detail?,seen,count}` |
| `testTrigger` | `POST /api/v1/alerts` | `handlers_alerts.go:handleAlertsWrite` | 请求 `{severity, source, title, detail?}`；`severity ∈ critical/warning/info`，`source ∈ audit/plugin/resource/slot`；200 返回 `AlertView` |
| 删除确认（保留能力，未启用） | `POST /api/v1/alerts/{id}/seen` | `handleAlertSeen` | `{seen:true}`；本视图只读最近告警，不代用户标已读 |
| `load` | `GET /api/v1/plugins` | `handlers_plugins.go:handlePlugins` → `pluginList` | `{plugins: PluginStatus[]}`；本视图只取 `id/name/state/enabled` |
| `loadRules` | `GET /api/v1/log-alerts` | `handlers_logalerts.go:handleLogAlertsList` → `logAlertListBody` | `{rules: LogAlertRule[], hits: LogAlertHit[], note}` |
| `createLogAlert` | `POST /api/v1/log-alerts` | `handleLogAlertsCreate` | 请求 `{keyword,source,severity,enabled}`；响应 `{rule}` |
| `updateLogAlert` | `PUT /api/v1/log-alerts/{id}` | `handleLogAlertsUpdate` | 同上；404 `E_NOTFOUND` 表示规则已不存在 |
| `deleteLogAlert` | `DELETE /api/v1/log-alerts/{id}` | `handleLogAlertsDelete` | `{deleted:true}`；不存在 404 |
| `scanLogAlerts` | `POST /api/v1/log-alerts/scan` | `handleLogAlertsScan` → `logAlertScanResult` | 请求 `{source, lines:[{line_no,text}]}`；响应 `{scanned, matched, hits, note?}` |
| `fetchLogSources` | `invoke logs.sources` | `kore-plugin-logs/internal/logic/types.go:SourcesResult` | `{sources: SourceStatus[], count}`；`SourceStatus{name,file,type,exists,readable,size_bytes,modified_at?,note?}` |
| `tailLogSource` | `invoke logs.tail` | `types.go:TailResult` | 请求 `{source, lines}`；`entries: TailLine[]`，`TailLine{text,time?,level?,truncated}`（**没有 line_no**，行号由前端按顺序生成） |

**扫描请求体预算**：服务端 `decodeJSONBody` 的通用上限是 64 KiB（`handlers_scheduler.go:maxSchedulerBody`），
而 `logalerts.go` 声明的 `logAlertsMaxScanBytes` 当前未被使用。`api.ts:buildScanLines` 按 UTF-8 字节
把提交行压到 60 KiB 内，并在界面摘要里说明「日志较长，只提交前 N 行」，避免大日志被 400 拒绝。

**受控词表**：`severity` 三值 `critical/warning/info`；告警来源四值 `audit/plugin/resource/slot`；
日志规则来源 `*` 表示所有来源。全部来自上述 Go 常量，不新增词。

## 4. 设计要点

- **视觉**：统一的页头（12px eyebrow + 32px 标题 + 13px 定位句）、概览胶囊、发丝边框卡片；
  告警级别用「圆点/徽标 + 文本」双通道；数字 `tabular-nums`；关键字用等宽体。
  三视图共用同一套节奏（4/8/12/16/24），深浅色全部走 `var(--kore-*)`，无新增 hex。
- **信息层级**：可操作项在前（规则、可演练插件、扫描），解释与边界说明在后；
  不可演练插件、详细口径收进 `<details>` 或帮助文案，而不是删掉。
- **移动端（390px）**：<640px 单列、按钮与开关 ≥44px、输入框 16px 防 iOS 聚焦放大、
  长文本 `overflow-wrap:anywhere`、宽表只在 `.kore-table-wrap` 内横向滚动，不出现整页横向滚动。
- **aria**：`role=status` / `alert`、`aria-pressed`、`role=switch` + `aria-checked`、
  `role=progressbar` + `aria-valuenow`、Modal 的 `role=dialog` + 焦点陷阱 / Esc、
  表单 label 与 `aria-describedby` 由共享 `Field` 生成。
- **生命周期**：`onSettled(() => { void load(); return cleanup })`；cleanup 里置 `disposed`、
  abort 在途 GET、清倒计时 / revoke 定时器；每个 `await` 之后判 `disposed`，不写已销毁作用域。
- **不轮询**：三视图没有任何周期后端请求（G-19）；故障演练的 10 秒倒计时是用户主动触发的
  一次性本地定时器，卸载即清理。

## 5. 未验证项（交给 verifier）

1. **构建未验证**：未运行 `pnpm -C web run build`（`tsc -b` + `vite build`），也未跑
   `bash scripts/frontend-check.sh`；本卡按派发要求不跑 VM / 构建。
2. **类型检查未验证**：新文件未在 `tsconfig.app.json` 下实际编译过；已人工核对导入 / 导出、
   Solid 2.0 API（`onSettled`、`Show keyed`、`For`、两参数 `createEffect` 未使用）与属性大小写。
3. **VM E2E 未验证**：真实 `kored` 上的规则 CRUD、启停、扫描（logs 插件已装 / 未装两种）、
   测试触发告警（含 401 / 501 分支）、插件列表与演练倒计时均未联调。
4. **G-28 双端证据未产出**：无 1440×900 / 390×844 截图与三问自评（本会话不能起浏览器 / VM）；
   任务不应据此记 PASS。
5. **产品定位自评（文字版）**：告警规则解决「阈值规则可视化 + 可验证」；故障演练解决「只读、
   有护栏的故障观察与报告」；日志告警解决「日志关键字命中 → 站内告警」的配置与回溯。
   相对宝塔 / 1Panel 的同类功能，信息层级与安全护栏更明确，但缺少告警中心独立视图
   （由主壳共享组件负责），当前为「可用（扫描/规则主流程齐全），未做真机验收」。
6. **i18n**：`web/src/i18n/zh-CN.ts` / `en-US.ts` 没有这三视图的专用 key；页面标题复用
   `nav.alertRules` / `nav.faultdrill` / `nav.logAlerts`（缺项回退中文），其余文案为中文常量。
   新 key 需由 i18n 负责人统一加表，本卡未改共享 i18n 文件。
7. **任务板**：`team_task_list` 当前为空，没有可 claim 的 `views-batch3` 条目；按 lead 的派发消息执行。
8. **共享组件依赖**：样式依赖 `main.css` 的共享类（`.panel` / `.btn` / `.field-input` /
   `.kore-data-table` / `.kore-status` 等）；若 ui-foundation 后续改名，需要同步。

## 6. 纪律核对

- 只写 `web/src/views/alert-rules/**`、`web/src/views/fault-drill/**`、`web/src/views/log-alerts/**`
  与本报告；未改 `registry.tsx` / `Shell.tsx` / `App.tsx` / 其它 views / `components` / `i18n` /
  `api/client.ts` / `store/**` / `styles/**` / Makefile / scripts / 旧 `web/*.js`。
- 未新增 npm 依赖；未 commit / push / amend / reset；未碰运行态；未安装宿主包。
- 所有请求走共享 `api/client.ts`（`apiGet/apiPost/apiPut/apiDelete/invoke`），视图内无直接 `fetch`。
