# 0018 · batch3 视图迁移：logs / process / service
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：已实现，待验证（**构建未验证**）· 里程碑：M5 · 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](./conventions.md)、[inventory](./inventory.md)
> 写域：`web/src/views/logs/**`、`web/src/views/process/**`、`web/src/views/service/**`（本文件为交付报告）。
> 一句话：三个视图按旧 `web/{logs,process,service}.js` 的功能面整体重写为 SolidJS，只经 `web/src/api/client.ts` 调插件方法。

## 1. 文件清单

| 视图 | 文件 | 行数 | 职责 |
| --- | --- | ---: | --- |
| logs | `logs/index.tsx` | 158 | 视图编排：标题区、插件可用性三态、来源栏 + 内容区、设置 / 维护 / 切割弹层 |
| logs | `logs/useLogs.ts` | 562 | 控制器：来源选择、tail / search / follow、聚合、占用、下载、切割、来源配置、清理定时器 |
| logs | `logs/useLogsMaintenance.ts` | 237 | 维护控制器：一键维护、清理预览 → 确认 → 撤销、保留策略读写 |
| logs | `logs/api.ts` | 447 | 结果类型、`logs.*` invoke 封装、插件可用性探测、错误 / 数值 / 时间格式化、下载 |
| logs | `logs/LogToolbar.tsx` | 144 | 行数、搜索（防抖 + 回车）、级别 chip、跟随开关、下载 / 切割 / 刷新、文件统计 |
| logs | `logs/LogStream.tsx` | 129 | 日志行渲染（级别色条、命中高亮、行号）、截断提示、底部口径 |
| logs | `logs/SourceRail.tsx` | 81 | 来源清单（journal / 文件、可读性、大小、修改时间）与空态 |
| logs | `logs/DistributionChart.tsx` | 217 | G-32 静态 SVG 占比环（来源 / 级别），每点可读且带单位 |
| logs | `logs/UsagePanel.tsx` | 108 | 来源磁盘占用（活跃 / 轮转 / 文件数 / 超策略原因） |
| logs | `logs/MaintenanceDrawer.tsx` | 324 | 维护抽屉：维护、清理、撤销、保留策略表单 |
| logs | `logs/ConfigDialog.tsx` | 68 | 来源配置弹窗（`logs.config.get/set`） |
| logs | `logs/logs.css` | 440 | 日志子部件样式（令牌全部来自 `--kore-*`） |
| process | `process/index.tsx` | 402 | 视图编排：工具栏、系统趋势、进程表（排序 / 过滤 / 分页）、全系统工具、详情抽屉 |
| process | `process/useProcess.ts` | 526 | 控制器：列表、趋势、详情、树、端口、守护建议、结束、优先级、全局工具、定时器清理 |
| process | `process/api.ts` | 311 | 结果类型、`process.*` invoke 封装、可用性探测、格式化 |
| process | `process/TrendChart.tsx` | 399 | 自研 Canvas 时序折线：LTTB、坐标轴、hover / 键盘 / 点按读数、RAF + ResizeObserver 清理 |
| process | `process/DetailDrawer.tsx` | 384 | 详情抽屉：字段、结束 / 优先级 / 树 / 端口 / 守护建议、单进程趋势 |
| process | `process/ProcPanels.tsx` | 103 | 端口表（详情 / 全系统共用，可过滤）与进程树文本 |
| process | `process/process.css` | 187 | 趋势图、端口表、守护建议、全局工具样式 |
| service | `service/index.tsx` | 481 | 视图编排：口径条、筛选 / 搜索、服务表、开机启动项与保护名单折叠区 |
| service | `service/useService.ts` | 498 | 控制器：环境能力、列表、详情、日志、配置、写动作确认、启动项 / 保护名单 |
| service | `service/api.ts` | 258 | 结果类型、`service.*` invoke 封装、可用性探测、状态 / 内存 / 时长格式化 |
| service | `service/DetailDrawer.tsx` | 237 | 详情抽屉：状态 / 日志 / 配置三页签（按需加载） |
| service | `service/WriteConfirm.tsx` | 116 | 写动作确认框：危险动作说明、关键服务输入单元名、失败原文 |
| service | `service/service.css` | 332 | 服务视图样式（旧 `web/service.js` 注入的 `.svc-*` 规则迁入） |

合计 25 个文件、7157 行。`registry.tsx` / `Shell.tsx` / `App.tsx` / 共享组件 / i18n / `api/client.ts` / `styles/**` / 旧 `web/*.js` **未改**。

## 2. 功能对照

### 2.1 日志（旧 `web/logs.js`，1238 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 来源列表 + 可读性 + 大小 / 时间 + note | `SourceRail.tsx` + `logs.sources` | 选中态 `aria-pressed`；空态直接给「添加来源」 |
| 行数 100 / 200 / 500 | `LogToolbar.tsx` | 变化后搜索态重搜、尾部态重读 |
| 搜索（输入即搜、300ms 防抖、命中高亮、命中 N / 共 M） | `LogToolbar` + `LogStream` + `logs.search` | 回车立即搜索；字面匹配、大小写不敏感 |
| 级别筛选 ALL / ERROR / WARN / INFO | `LogToolbar` | 客户端过滤，不发请求 |
| 跟随（3s、服务端 cursor、最多 500 行、reset 重新对齐、页面隐藏暂停） | `useLogs.followTick` + `logs.follow` | 用户主动开启；`setInterval` 在卸载 / 切来源 / 关闭时清理 |
| 下载（`data_base64` → Blob → `<a download>`） | `useLogs.download` + `triggerDownload` | 同 file.download 通道 |
| 切割（确认、保留 5 份、说明写入进程需重载） | `ConfirmDialog` + `logs.rotate` | 破坏性操作走共享确认框 |
| 设置（schema / 当前来源 / 保存即生效） | `ConfigDialog` + `logs.config.get/set` | 每行「名称=绝对路径」或「名称=journal」 |
| 文件统计（大小 / 行数 / 修改时间 / 可读性 / note） | `LogToolbar` + `logs.stats` | `lines=null` 显示「文件过大，未统计」 |
| 来源磁盘占用 + 超策略原因 + 刷新 | `UsagePanel` + `logs.usage` | 数值带单位，超策略红标 |
| 最近命中分布（来源 / 级别环形图，G-32） | `DistributionChart` + `logs.aggregate` | 静态 SVG、≤1000 点、环心读数 + 图例常显数值 |
| 一键维护 | `MaintenanceDrawer` + `logs.maintain` | 结果计数 + 逐来源明细；刷新后写入提示，避免被清空 |
| 保留策略（默认值 + 按来源覆盖） | `MaintenanceDrawer` + `logs.retention.get/set` | 表单预填；0=不限制；提交前同口径范围校验 |
| 清理旧日志（dry_run 预览 → 内联确认 → 真执行） | `MaintenanceDrawer` + `logs.clean` | 活跃文件永不被清；候选最多列 50 个 |
| 撤销上次清理 | `MaintenanceDrawer` + `logs.clean.restore` | 同名不覆盖，结果说明跳过数 |
| 错误 / 截断 / 单行截断提示 | `LogStream` | 错误 `role=alert`，成功 `role=status` |
| 视图销毁清理 | `index.tsx` `onSettled` → `c.dispose()` | 跟随、搜索防抖、聚合防抖、在途回填全部作废 |

### 2.2 进程（旧 `web/process.js`，1235 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 进程列表 + 列头排序（pid / name / mem / cpu） | `index.tsx` + `process.list` | 同列不重复请求；`limit=500` |
| 名称 / 命令行过滤 | `index.tsx` | 客户端过滤，重置分页 |
| 每页 20 行 + 加载更多 + 总数口径 | `index.tsx` | 到接口上限时说明剩余未返回 |
| 首次采样说明 / CPU note | `index.tsx` | note 文本 + `cpu_note` 进 title |
| 保护 / 受限标记 | 表格行 + 详情 | 禁用结束与优先级并说明原因 |
| 系统资源趋势（CPU% / 内存 MiB，Canvas + LTTB） | `TrendChart` + `process.history` | 单图 ≤1000 点、hover / 键盘 / 点按读数带单位、卸载取消 RAF |
| 详情抽屉（状态、nice、用户、RSS / Peak、线程、启动时间、已运行、exe / cwd / cmdline） | `DetailDrawer` + `process.detail` | 关闭即作废在途响应 |
| 结束进程（信号选择、confirm + name、KILL 带 force） | `DetailDrawer` + `process.kill` | 结果展示 killed / still_alive / waited_ms |
| 优先级调整（三档预设 + 自定义 0–19，confirm + name） | `DetailDrawer` + `process.renice` | 提权由后端判 `E_NEED_ROOT` 并给 hint |
| 进程树（详情按 pid / 全系统） | `ProcPanels.ProcessTree` + `process.tree` | 节点字段按 0.2.1 契约（无 state） |
| 端口占用（详情按 pid / 全系统） | `ProcPanels.PortsTable` + `process.ports` | 全系统表带进程列与过滤 |
| 守护建议（用户级 / 系统级 unit 文本） | `DetailDrawer` + `process.watchdog.suggest` | 只生成文本，不写文件、不起服务 |
| 单进程趋势（CPU% / RSS） | `DetailDrawer` + `process.trend` | `insufficient_data` 时显示 hint，不画空图 |
| Esc 关闭抽屉、行 Enter / Space 打开 | 共享 `Drawer` + 行键盘处理 | Drawer 自带焦点管理与 Esc |
| 视图销毁清理 | `onSettled` → `c.dispose()` + 图表自身清理 | 清延迟刷新定时器、resize 监听、document 监听、RAF |

### 2.3 服务管理（旧 `web/service.js`，880 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 宿主 systemd 环境探测 + 只读口径条 | `index.tsx` + `service.environment` | 三种口径条：检测中 / 不可用 / 只读 / 可执行 |
| 列表（filter all / running / stopped / failed） | `service.list` | 分页 30 行 + 加载更多 |
| 服务名 / 说明搜索 | `index.tsx` | 客户端过滤 |
| 行内操作：详情 / 启动 / 重启 / 停止 | `useService.requestWrite` | 通道未开放时**禁用 + title 说明**，不让用户白点 |
| 详情抽屉：状态 / 日志 / 配置 | `DetailDrawer` + `service.status/logs/config.get` | 页签按需加载，一次开抽屉只发一个请求 |
| 状态字段（active / enabled / PID / 内存 / 启动时间 / 运行时长 / 重启次数 / 依赖） | `DetailDrawer` | 与 `svcop` 对外字段逐项对应 |
| 日志（时间窗白名单 + 200 行 + 刷新） | `DetailDrawer` + `service.logs` | `-1h/-6h/-24h/-7d/-30d` 与插件同口径 |
| 配置只读 + 不可写原因 | `DetailDrawer` + `service.config.get` | `write_reason` 原样展示 |
| 写动作（start / stop / restart / reload / enable / disable） | `WriteConfirm` + `service.<verb>` | 危险动作确认；关键服务要求输入单元名；确认后带 `danger_ack` |
| 开机启动项总览 | `index.tsx` + `service.startup.list` | 折叠区，首次展开才读取 |
| 关键服务保护名单 | `index.tsx` + `service.protected` | 折叠区，首次展开才读取 |
| 空态 / 错误态 / 重试 | 共享 `EmptyState` / `ErrorState` | 空态带下一步动作 |
| 视图销毁清理 | `onSettled` → `c.dispose()` | 本视图不建定时器、不轮询 |

## 3. 契约引用（逐项对照 info.json 与插件 Go 源码）

方法名一律为完整限定名（`invoke()` 自动拼 `<id>.<action>`）；下表只列本视图实际调用的方法。

### 3.1 logs（`kore-plugin-logs` 0.5.5，`methods.go` / `internal/logic/types.go`）

| 方法 | 参数 | 结果字段（本视图消费） |
| --- | --- | --- |
| `logs.sources` | `{}` | `sources[]{name,file,type,exists,readable,size_bytes,modified_at,note}`, `count` |
| `logs.tail` | `{source, lines}` | `entries[]{text,time,level,truncated}`, `count`, `position`, `scanned_bytes`, `truncated`, `line_truncated` |
| `logs.search` | `{source, query, limit:200}` | `matches[]{line_no,text,time,level,truncated}`, `total`, `count`, `scanned_bytes`, `truncated`, `note` |
| `logs.stats` | `{source}` | `size_bytes`, `lines(number|null)`, `modified_at`, `readable`, `note` |
| `logs.follow` | `{source, cursor?, max_lines:500}` | `cursor`, `position`, `entries[]`, `count`, `reset`, `eof`, `scanned_bytes`, `truncated`, `line_truncated` |
| `logs.rotate` | `{source, confirm:true, keep:5}` | `rotated_to`, `file`, `removed[]`, `kept`, `retention` |
| `logs.download` | `{source}` | `filename`, `data_base64`, `size_bytes`, `lines` |
| `logs.aggregate` | `{sources:[name], limit:500}` | `groups[]{source,type,file,count,truncated,error,entries[]{source,text,time,level,truncated}}`, `count`, `truncated`, `errors` |
| `logs.usage` | `{}` | `sources[]{source,type,active_bytes,rotated_bytes,total_bytes,files,policy,over_policy,reasons,note}`, `total_bytes`, `over_count`, `note` |
| `logs.retention.get` | `{}` | `defaults`, `policies`, `note` |
| `logs.retention.set` | `{source, max_age_days?, max_size_mb?, max_files?, rotate_size_mb?}` | `source`, `policy`, `saved`, `note` |
| `logs.clean` | `{source, dry_run:true}` / `{source, dry_run:false, confirm:true}` | `candidates[]{file,size_bytes,reason}`, `total_bytes`, `moved[]`, `evicted[]`, `note` |
| `logs.clean.restore` | `{source}` | `restored[]`, `skipped[]`, `note` |
| `logs.maintain` | `{}` | `sources[]{source,rotated_to,rotated_by,trimmed[],skipped}`, `rotated`, `cleaned`, `quarantine_dir`, `note` |
| `logs.config.get` | `{}` | `schema{title,fields[]{key,label,type,help,...}}`, `values{sources[]}`, `source` |
| `logs.config.set` | `{values:{sources:string[]}}` | `saved`, `applied`, `restart_required`, `warnings[]` |

### 3.2 process（`kore-plugin-process` 0.3.1，`internal/procfs/{list,detail,tree,ports,kill,renice,history}.go`）

| 方法 | 参数 | 结果字段（本视图消费） |
| --- | --- | --- |
| `process.list` | `{sort: cpu\|mem\|pid\|name, limit:500}` | `items[]{pid,name,state,user,uid,nice,rss_kib,cpu_pct,cmdline,restricted,restricted_reason,protected,protected_reason}`, `total`, `first_sample`, `cpu_note` |
| `process.detail` | `{pid}` | `pid,ppid,name,state,user,uid,nice,cmdline,exe,cwd,status{state,vm_rss_kib,vm_peak_kib,threads},started_at,elapsed_s,restricted*,protected*` |
| `process.tree` | `{root?}`（0/缺省=全系统） | `nodes[]{pid,ppid,name,depth,children_count}`, `roots[]`, `total`, `truncated`, `max_depth`, `max_nodes` |
| `process.ports` | `{pid?}`（0/缺省=全系统） | `listeners[]{pid,name,protocol,address,port,inode}`, `scanned_processes`, `scanned_fds`, `truncated` |
| `process.kill` | `{pid, signal, confirm:true, name, force?(KILL)}` | `signal`, `name`, `killed`, `still_alive`, `waited_ms`, `note` |
| `process.renice` | `{pid, value:0..19, confirm:true, name}` | `previous`, `nice`, `changed` |
| `process.history` | `{}` | `points[]{t,cpu_percent,mem_used_kib,mem_total_kib,load1}`, `interval_s`, `count`, `truncated`, `sampled`, `note` |
| `process.trend` | `{pid, window:60}` | `points[]{t,cpu_percent,rss_kib}`, `count`, `window`, `insufficient_data`, `hint` |
| `process.watchdog.suggest` | `{pid, name}` | `unit_name`, `exec_start`, `user_unit`, `system_unit`, `scope_guide`, `boundary` |

### 3.3 service（`kore-plugin-service` 0.2.2，`types.go` / `internal/svcop`）

| 方法 | 参数 | 结果字段（本视图消费） |
| --- | --- | --- |
| `service.environment` | `{}` | `available`, `reason`, `hint`, `has_journal`, `can_control`, `control_reason`, `control_hint` |
| `service.list` | `{filter: all\|running\|stopped\|failed}` | `items[]{name,description,load_state,active_state,sub_state,enabled,main_pid,memory_bytes}`, `total`, `available`, `error`, `hint` |
| `service.status` | `{unit}` | `name,description,load_state,active_state,sub_state,enabled,main_pid,memory_bytes,started_at,uptime_s,n_restarts,unit_file,log_lines,requires[],wants[],protection{protected,reason,requires_ack},can_control,control_reason` |
| `service.logs` | `{unit, limit:200, since}` | `lines[]`, `total`, `limit`, `since`, `available`, `error`, `hint` |
| `service.config.get` | `{unit}` | `name`, `unit_file`, `content`, `drop_in_dir`, `drop_in`, `can_write`, `write_reason` |
| `service.startup.list` | `{}` | `items[]{name,enabled,active_state,failed,description}`, `total`, `failed`, `available`, `error`, `hint` |
| `service.protected` | `{}` | `units[]{unit,reason}` |
| `service.start\|stop\|restart\|reload\|enable\|disable` | `{unit, danger_ack}` | `unit`, `verb`, `applied`, `active_state`, `enabled`, `output` |

> 能力门槛来自各插件 `info.json` 的 `method_capabilities`：读方法 `system:read` / `proc:read`，写方法 `system:admin` / `proc:write`。插件缺失或未启用时三个视图都只渲染可操作空态（去商店 / 去插件管理），不发业务请求。

## 4. 实现口径

- **API**：只用 `web/src/api/client.ts` 的 `invoke()` / `apiGet()` / `toApiError()`，视图内无直接 `fetch`。
- **共享组件**：`EmptyState` / `ErrorState` / `Loading` / `Modal` / `Drawer` / `ConfirmDialog` / `Tabs`、`useToast`（本批未用 toast，反馈走行内 notice）。
- **i18n**：每个视图一个 `tt(key, fallback, params?)`，key 为 `<view>.<区域.语义>`；现有表无对应项时回退中文，绝不显示 key 名。未修改 `web/src/i18n/**`。
- **主题**：颜色只走 `var(--kore-*)`；Canvas 绘制前用 `getComputedStyle` 解析令牌（Canvas 不认 `var()`），深浅主题随 `data-kore-effective` 生效。
- **移动端（390px）**：断点 640 / 1024；按钮、chip、输入框、折叠头在手机上 ≥44px；服务表 / 端口表转卡片（`data-label`），详情抽屉全屏；宽表在容器内横向滚动，不出现整页横向溢出。
- **无障碍**：状态「图形 + 文本」双通道（dot + 文案）；筛选 chip 用 `aria-pressed`；跟随开关 `role=switch` + `aria-checked`；抽屉 / 弹窗用共享组件的焦点陷阱与 Esc；图表有 `aria-label` 摘要，键盘可读。
- **清理**：日志跟随 `setInterval`、搜索 / 聚合防抖、进程图表 RAF / ResizeObserver / document 监听、在途请求代次校验，全部在 `onSettled` 返回的清理函数或控制器 `dispose()` 里释放。
- **不轮询**：只有用户主动开启的日志跟随是定时读取；进程 / 服务视图进入时才请求，没有周期拉取。

## 5. 未验证项（必须由 verifier / 后续卡补齐）

1. **构建未验证**：未运行 `pnpm -C web run build`（`tsc -b` + `vite build`）与 `bash scripts/frontend-check.sh`；本卡按派发要求不跑构建，类型与首屏体积待 verifier 确认。
2. **运行期未验证**：三个插件在真实 kored 实例上的端到端（日志跟随 / 切割、进程结束 / 优先级、服务启停）未跑；VM E2E 按项目规范在虚拟机内执行。
3. **G-28 双端证据未产出**：1440×900 / 1280×800 与 390×844 截图、三问自评需要在运行中的实例上采集，本卡未提供。
4. **G-33 可用性门禁未跑**：`bash scripts/usability-check.sh` 的解析目标仍是旧 `web/*.js`，迁到 `Shell.tsx` / `registry.tsx` 不在本卡写域。
5. **浏览器兼容**：只在代码层核对，未做真机 / 多浏览器验证；`ResizeObserver` 已有存在性回退，`color-mix` 需要较新的浏览器。

## 6. 与旧版的有意差异

- 日志「跟随」开启时切回尾部模式并清空搜索命中（旧版保留搜索结果，跟随新增行不可见，容易混淆）。
- 分布图读数改为「环心读数 + 图例行常显数值」而不是浮层 tooltip；每段仍可 hover / focus / 点按读出「N 条 · X%」。
- 保留策略表单、清理预览 / 撤销移入「维护」抽屉，不再挤在日志内容下方；功能与后端调用不变。
- 服务保护名单内的**任何**写动作都先走确认框并在确认后带 `danger_ack`（后端对所有受保护单元写动作都要求该字段）；旧版只对 stop / disable 要求输入单元名，本版保留这一级并扩大到所有受保护写动作的确认。
- 维护 / 清理 / 撤销的成功提示在数据刷新之后写入，避免被 `logs.tail` 重置的 notice 清空。
