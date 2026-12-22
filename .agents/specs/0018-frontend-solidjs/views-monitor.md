# 0018 · batch3 视图迁移：monitor / health / report / topology / disk-analysis
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：已实现，待验证（**构建未验证**）· 里程碑：M5 · 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](./conventions.md)、[inventory](./inventory.md)、[FRONTEND §13](../../../docs/FRONTEND.md)、[DESIGN-SYSTEM](../../../docs/DESIGN-SYSTEM.md)
> 写域：`web/src/views/monitor/**`、`health/**`、`report/**`、`topology/**`、`disk-analysis/**`（本文件为交付报告）。
> 一句话：监控 hub 的五个视图按旧 `web/{monitor,monitor-cards,health,report,topology,disk-analysis}.js` 的功能面整体重写为 SolidJS，只经 `web/src/api/client.ts` 调内核 / 插件方法，图表按 G-32 十二条自绘 Canvas / SVG。

## 1. 文件清单

| 视图 | 文件 | 行数 | 职责 |
| --- | --- | ---: | --- |
| monitor | `monitor/index.tsx` | 347 | 视图编排：页头 / 来源 / 时间 / 刷新 / 阈值设置、插件优先 + 内核降级、告警桥接、进程与温度子加载、卸载清理 |
| monitor | `monitor/history.tsx` | 897 | 历史曲线：时间窗口与 720 桶末值分桶、LTTB、Canvas 四图、hover / 键盘 / 点按读数、实例注册表与单 resize 防抖 |
| monitor | `monitor/cards.tsx` | 586 | 指标卡、磁盘环（SVG）、网络 / 温度 / 进程横条、阈值告警、读数面板 |
| monitor | `monitor/config.tsx` | 188 | 阈值 / 采集配置弹层：`config.get` schema 驱动表单 → `config.set` |
| monitor | `monitor/workflow.tsx` | 662 | 告警工作流四块面板：规则 / 事件 / 通知通道 / 留存设置（默认折叠，展开才请求） |
| monitor | `monitor/types.ts` | 375 | 监控 DTO（对照插件 schema 与内核 metricsBody）、展示格式化 |
| monitor | `monitor/monitor.css` | 595 | 本视图样式（`kore-mon-*` 前缀，全部 `--kore-*` 令牌） |
| health | `health/index.tsx` | 137 | 视图编排：开始 / 重新体检、加载态、健康分、分项清单、空态 |
| health | `health/checks.ts` | 287 | 8 项检查判据、取数失败记黄、健康分算法、同端点合并请求 |
| health | `health/health.css` | 211 | 健康分与分项样式 |
| report | `report/index.tsx` | 500 | 视图编排：范围 / 数据项 / 生成 / 下载、预览六个区块 |
| report | `report/report.ts` | 786 | 数据摘要（5 源）与 Markdown / 可打印 HTML 生成（纯函数） |
| report | `report/report.css` | 193 | 工具栏、预览、表格样式 |
| topology | `topology/index.tsx` | 316 | 视图编排：四源读取、SVG 关系图、手机列表、读数面板、验收钩子 |
| topology | `topology/graph.ts` | 256 | 四源聚合（节点 ≤12、关系推导、失败源标未知）与分层布局（纯函数） |
| topology | `topology/topology.css` | 210 | 关系图、图例、列表 fallback、fixed 读数面板 |
| disk-analysis | `disk-analysis/index.tsx` | 255 | 视图编排：类别 Tabs、只读扫描、进度 / 错误 / 空态、结果三块、验收钩子 |
| disk-analysis | `disk-analysis/DiskRing.tsx` | 154 | SVG 占比环：逐扇区 hover / 聚焦 / tap 读数，图例同交互，卸载移除 body 监听 |
| disk-analysis | `disk-analysis/disk.ts` | 105 | 端点契约类型、类别枚举、弧路径几何、读数文案（纯函数） |
| disk-analysis | `disk-analysis/disk-analysis.css` | 323 | 类别栏、进度、双列结果、大文件与建议列表 |

合计 20 个文件、7383 行。`registry.tsx` / `Shell.tsx` / `App.tsx` / 共享组件 / i18n / `api/client.ts` / `store/**` / `styles/**` / `Makefile` / `scripts/**` / 旧 `web/*.js` **未改**。

## 2. 功能对照

### 2.1 监控（旧 `web/monitor.js` 1739 行 + `monitor-cards.js` 446 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 插件优先、失败降级内核 `/system/metrics` | `monitor/index.tsx loadAll` | 两层都失败才进错误态；降级时顶部灰字说明原因；401 单独给「会话过期」 |
| 数据来源 chip（proc / sysctl / wmi） | `sourceLabel()` + `Chip` | 与插件 `source` 字段同口径 |
| 最后更新时间 / 手动刷新 | 页头 `aria-live` + 刷新按钮 | 无轮询，唯一定时器是图表 resize 防抖 |
| CPU / 内存 / 负载 / 运行时长四卡 | `cards.SystemCards` + `.monitor-card` 旧类 | 数值、单位、阈值 chip、内存占用条 |
| 内核降级五卡 | `cards.KernelCards` | 只用 metricsBody 字段（CPU / 负载 / 运行时长 / 根分区磁盘 / 主壳 RSS） |
| 磁盘容量环形占比 | `cards.DiskPanel`（SVG） | 环心占用比，下方已用 / 总量；hover / Tab / tap 读数带单位 |
| 网络累计收发对比 | `cards.NetworkPanel` | 只画累计计数器，不伪造速率折线（速率需两次采样） |
| 温度 | `cards.TemperaturePanel` + `monitor.temperature` | 当前值横条，不伪造趋势；不支持 / 失败 / 加载三态 |
| 进程 Top10 + 按 CPU / 内存排序 | `cards.ProcessPanel` + `monitor.processes` | 横条 + 读数（PID / RSS / 线程）；「查看全部」到 `#/monitor/process` |
| 阈值告警面板 | `cards.AlertPanel` | 级别 chip + 当前值 / 阈值 + hint；无告警时说明三条阈值 |
| 阈值写入告警中心（ADR-0054） | `bridgeAlerts()` + `POST /api/v1/alerts` | 仅本次 invoke 成功时写；失败静默；按 `severity+metric+threshold` 去重 |
| 阈值设置（旧复用通用配置面板） | `config.tsx`（Modal + `config.get/set`） | schema 驱动、不硬编码字段；min/max/options/help 均来自后端 |
| 历史曲线：今天 / 昨天 / 7 天 / 自定义 | `history.tsx` `HistoryPanel` | 窗口与旧实现同口径；自定义日期按本地时区解析 |
| 720 桶末值分桶 + 点数硬上限 | `bucketHistory()` | 与旧纯函数逐行等价（桶首时间戳、末值、超 720 自动放大桶宽） |
| 四条 Canvas 折线 + LTTB + 无动画 | `LineChart` + `lttbSample()` | 单帧 rAF；刷新只重绘数据层，不重建 canvas / DOM |
| Y 轴 ≥3 档带单位、X 轴时间刻度、窄屏抽稀 | `drawAxes()` | <360px 两档、<640px 三档、其余四档；首末刻度左 / 右对齐不裁 |
| hover / 手机 tap / 方向键读数 | canvas 指针与键盘处理 + `.kore-mon-tip` | tap 后钉住，点别处收起；tip `pointer-events:none` |
| <12 点直接标注数值 | `draw()` | 与旧实现同阈值 |
| 图表实例注册表 / dispose / 单 resize 监听 / 100ms 防抖 | `instances` + `registerChart` / `unregisterChart` | 硬上限 12，第 13 个直接抛错；实例清零解绑监听 |
| 验收钩子 `window.__koreMonitorChart` | `onSettled` 安装 / 卸载删除 | `count()` = 注册表大小，`dispose()` 清场 |
| 告警工作流：通道 / 规则 / 事件 / 留存 | `workflow.tsx` 四块面板 | 高级区默认折叠，首次展开才请求；凭据只显示「已配置」徽标 |
| 一键开启连续采样（sessionStorage 草稿） | `goEnableSampling()` | 写 `kore:task-draft:v1` 后导航，由 tasks 视图消费；不自动创建任务 |

### 2.2 系统体检（旧 `web/health.js` 313 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 8 项检查、每项 0 / 50 / 100 | `checks.ts` `CHECKS` | healthz / 资源 / 插件 / 重启 / 告警 / 定时任务 / 系统信息 / 自升级 |
| 健康分 = 八项平均四舍五入 | `summarize()` | 90+ 健康、70–89 基本正常、<70 需要关注 |
| 单项取数失败记黄并写原因 | `runChecks()` | 同一 URL 只请求一次；失败不影响其它项 |
| 分项清单（点 + 状态 + 详情 + 怎么办） | `index.tsx` | 图形 + 文本双通道；错误码只在说明里 |
| 空态 / 加载态 | 共享 `EmptyState` / `Loading` | 空态按钮即开始体检 |
| 卸载清理 | `onSettled` → abort + generation 作废 | 不把旧结果写回新视图 |

### 2.3 运行报告（旧 `web/report.js` 805 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 24h / 7d 范围 | `RANGES` | 720 点 × 120s / 840s，仍在插件 2..720、1..3600 边界内 |
| 5 个数据项可多选 | `SOURCES` + 复选项 | 默认全选（预设优先） |
| 资源趋势摘要 | `summarizeHistory()` | 窗口过滤 + min / max / avg / latest |
| 告警统计 | `summarizeAlerts()` | 端点无 since，按 ts 前端过滤；按严重度计数 |
| 插件状态 + 变更 | `summarizePlugins()` | 当前快照 + 审计 `plugin.*` 动作（插件端点无历史序列） |
| 备份作业 | `summarizeBackups()` | `limit=50`（后端上限），按 started_at 过滤 |
| 审计摘要 | `summarizeAudit()` | 结果计数 + 高频动作 + 最近 20 条 |
| 预览六区块 | `ReportSection` 等 | 每个数据源独立降级；未勾选的显式写「未选择该数据项」 |
| 下载 Markdown / 可打印 HTML | `buildMarkdown()` / `buildHtml()` | Blob + `a.download`；URL 4s 后 revoke，卸载清定时器 |
| 取不到标「暂无数据 / 读取失败」 | 全链路 | 从不用 0 或推测值代替 |

旧实现的一个缺陷：只勾选部分数据项时，`buildMarkdown` / `previewRows` 会因访问未采集的 section 抛错。新实现把每个 section 当可缺省处理（未选择、读取失败、无数据三种文案分开），属于修正而非行为放宽。

### 2.4 服务拓扑（旧 `web/topology.js` 526 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 四源读取：插件 / 容器 / 站点 / 端口 | `load()` + `settled()` | 单源失败只标「未知」，不拖垮整图 |
| 四类节点 + 数据库节点 | `graph.aggregate()` | 插件 ≤4、站点 ≤4、容器 ≤4、监听端口 ≤4、数据库 ≤2 |
| 关系：站点→数据库、站点→容器、容器→端口 | `aggregate()` | 明确标注「可能宿主」「发布」是推测；进程名匹配不到不连线 |
| 节点上限 12，超出聚合「其他」 | `MAX_NODES` + 截断 | 被折叠节点的关系一并丢弃 |
| 纯 SVG 分层布局 | `layout()` | 站点(0) → 容器/数据库(1) → 端口(2) → 插件/其他(3) |
| hover / 键盘 / tap 读数面板 | 节点事件 + `.kore-topo-tip` | fixed 挂视图顶层，不被 stage `overflow:auto` 裁切；触摸后合成 click 不跳转 |
| 手机列表 fallback | CSS `max-width:640px` | 列表项同样 tap / focus 出面板，另有「查看详情」链接 |
| 实例计数 / dispose 钩子 | `window.__koreTopoChart` | 单图实例；卸载删除钩子 |

几何布局改为 viewBox 自适应，因此不再需要 resize 监听（旧实现为 resize 重绘绑定了一个监听）。

### 2.5 磁盘分析（旧 `web/disk-analysis.js` 471 行）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 6 个类别 Tabs | `CATEGORIES` + 共享 `Tabs` | 与后端 `diskCategoryValid` 一一对应；前端只传枚举，不传路径 |
| 「开始扫描」+ 进度态 | `scan()` + 进度条 | 请求级 10s 超时；切走 abort；换类别放弃在途结果 |
| 目录占用 SVG 占比环 | `DiskRing` | ≤12 扇区（后端已归并）、每扇区带名称 / 大小 / 百分比；hover / focus / tap |
| 图例交互 | 图例按钮 | 与扇区同一读数面板；键盘和触摸不必精确点扇区 |
| 大文件 TopN | 结果右列 | 文件名、相对路径、修改时间、带单位大小 |
| 可清理建议 + 跳转 | 建议列表 | 只给跳转（日志 / 备份 / 文件管理），绝不真删；无路由时写「需人工确认」 |
| 截断 / note / 摘要 | 横幅 + 摘要行 | 后端 note 原样展示；扫描数、总字节、目录、是否部分结果 |
| 空态 / 错误态 | 共享 `EmptyState` / `ErrorState` | 错误态带重试；说明只读、文件未被改动 |
| 验收钩子 | `window.__koreDiskAnalysisChart` | `count()` 环存在为 1，`dispose()` 清结果；卸载删除 |

## 3. 契约引用（逐项对照 Go 处理器与插件源码）

### 3.1 监控插件（`kore-plugin-monitor` 0.7.0）

方法名一律为完整限定名（`invoke()` 自动拼 `<id>.<action>`）。

| 方法 | 参数 | 本视图消费的字段 |
| --- | --- | --- |
| `monitor.system` | `{per_cpu:false, thresholds:{cpu_percent,memory_percent,disk_percent}}`（可选 `history_points` 2..720、`history_interval_s` 1..3600） | `source`、`cpu{usage_percent,cores,sample_interval_ms}`、`memory{used_human,total_human,used_percent,swap_*} `、`load{load1,load5,load15,running,total}`、`uptime{uptime_s,idle_s}`、`disks[]`、`network[]`、`alerts[]`、`history{timestamps,cpu_percent,memory_percent,load1,disk_percent,interval_s,capacity}`、`workflow{fired,deliveries}`、`warnings[]` |
| `monitor.processes` | `{limit:10, sort:'cpu'\|'mem'}` | `items[]{pid,comm,name,cpu_percent,mem_percent,mem_rss_human,mem_rss_bytes,threads}`、`total`、`sample_interval_ms`、`sort` |
| `monitor.temperature` | `{}` | `available`、`zones[]{zone,temp_c,type}`、`warnings[]` |
| `monitor.config.get` | `{}` | `schema{title,fields[]}`、`values`、`source`（file / env / default） |
| `monitor.config.set` | `{values:{…}}` | `saved`、`applied`、`restart_required`、`warnings[]` |
| `monitor.alertRuleList` / `alertRuleSet` / `alertRuleDelete` | 规则表单字段 / `{id, metric, enabled}` / `{id}` | `rules[]{id,name,metric,operator,threshold,duration_s,silence_s,enabled}`、`warnings[]` |
| `monitor.alertEventList` / `alertAck` | `{limit, status?}` / `{event_id, silence_s}` | `events[]{id,rule_name,metric,value,operator,threshold,status,at,acked_at,silence_s,reason}` |
| `monitor.notifyChannelList` / `notifyChannelSet` / `notifyTest` | `{}` / 通道表单 / `{id}` | `channels[]{id,kind,name,enabled,masked_url,host,port,has_credential}`、`kinds[]`、`delivery{sent,skipped,attempts,reason}` |
| `monitor.retentionGet` / `retentionSet` | `{}` / `{sample_interval_s?, retention_days?}` | `settings`、`estimate`、`usage` |

**与任务卡字面不一致的地方（以源码为准）**：任务卡提到 `invoke monitor.monitor.system/history/...`，但插件没有独立的 `monitor.history` 方法——历史曲线是 `monitor.system` 结果的 `history` 字段（`HistoryResult`）。

### 3.2 内核端点

| 端点 | 位置 | 本视图用途 |
| --- | --- | --- |
| `GET /api/v1/system/metrics` | `internal/core/httpapi/types.go` `metricsBody` | monitor 降级采样；health 资源项 |
| `GET /api/v1/system/info` | `handlers.go` `systemInfo` | health 槽位 / 降权项 |
| `GET /api/v1/system/upgrade` | `selfupdate.go` `SelfUpdateStatus` | health 自升级项 |
| `GET /api/v1/plugins` | `types.go` `PluginStatus` | health、report、topology |
| `GET /api/v1/alerts?limit=500` | `alerts.go` `AlertView` + `handlers_alerts.go` | health 严重告警、report 统计 |
| `POST /api/v1/alerts` | `handlers_alerts.go` `alertsWriteBody` | monitor 阈值告警桥接（severity/source/title/detail 均按后端上限截断） |
| `GET /api/v1/scheduler/tasks` | `scheduler/task.go` `Task` | health 定时任务项 |
| `GET /api/v1/audit?since=&limit=1000&order=desc` | `handlers_audit.go` `auditRecordDTO` | report 插件变更 / 审计摘要 |
| `GET /api/v1/system/disk-usage?category=` | `handlers_disk.go` `diskUsageBody` | disk-analysis |
| `GET /-/healthz` | `handlers.go` `healthBody` | health 存活项 |

**与任务卡字面不一致的地方（以源码为准）**：任务卡写 `/api/v1/system/disk`，真实注册路径是 `GET /api/v1/system/disk-usage?category=<枚举>`（`handlers_disk.go:26`，旧实现 `web/disk-analysis.js:16` 也是它）。

### 3.3 兄弟插件

| 方法 | 插件 | 参数 | 消费字段 |
| --- | --- | --- | --- |
| `container.list` | container | `{all:false}` | `containers[]{id,name,image,state,status}` |
| `site.list` | site | `{}` | `sites[]{domain,enabled,vhost_path}` |
| `discover.ports` | discover | `{}` | `[{port,addr,family,listening,process}]`（`process` 可为 null） |
| `backup.jobs` | backup | `{limit:50}` | `jobs[]{name,status,dimensions,started_at,entries,bytes,error}` |

容器列表不含端口映射（端口在 `container.inspect` 的网络字段里），所以「容器→端口」只能按 `discover.ports[].process` 与容器名模糊反查；匹配不到就标「归属未知」，不编造连线。

## 4. 图表判据逐条（FRONTEND §13 / G-32 十二条）

| # | 判据 | 本批实现 | 状态 |
| --- | --- | --- | --- |
| 1 | 按需加载、不进首屏 | 五视图均经 `registry.tsx` 懒加载；零图表库；无图表 vendor 产物 | 结构满足（首屏 gzip 待 `make frontend` 复跑） |
| 2 | 单页图表实例 ≤12，第 13 个硬拒绝 | 监控历史最多 4 个 Canvas；`instances` 注册表 `MAX_CHARTS=12` 超限抛错；拓扑 / 磁盘环各 1 个静态图实例 | 代码满足；浏览器满载断言待验 |
| 3 | 迷你趋势卡不引重型图表库、单卡 ≤50 行 | 指标卡只有数字、占用条与 spark 区域（无图表实例）；磁盘 / 网络 / 温度均为 DOM 横条 | 满足 |
| 4 | 时序 Canvas + 采样 + 增量 + 关动画 | `LineChart`：Canvas、LTTB、单帧 rAF 重绘数据层、无动画 | 代码满足 |
| 5 | 时序 Canvas / 静态占比优先 SVG | 历史曲线 Canvas；磁盘环与拓扑 SVG；横条为 DOM 百分比宽度 | 满足 |
| 6 | 卸载 / 切 Tab 销毁并归零 | `onSettled` 清理 → `dispose()`：取消 rAF、清数组、canvas 尺寸归零、注销实例；空态分支不挂图表 | 代码满足；`__koreMonitorChart.count()` 断言待验 |
| 7 | resize 单监听 + 100ms 防抖 | `history.tsx` 模块级唯一监听，实例清零解绑；拓扑改为 viewBox 自适应（无监听） | 代码满足 |
| 8 | 精简配置、无装饰性提示 | 自绘，无 emphasis / markPoint / 默认 tooltip；只保留坐标轴与读数面板 | 满足 |
| 9 | 单图 ≤1000 点 | 尾部截断 1000，再按可视宽度 LTTB；后端环容量 ≤720 | 满足 |
| 10 | 短窗口多轮验收 + 钩子 + 双端截图 | 钩子：`__koreMonitorChart` / `__koreTopoChart` / `__koreDiskAnalysisChart`；heap / longtask 采样与截图未做 | **未验证**（需浏览器 + 构建） |
| 11 | 每点 hover / tap 可读、带单位、<20 点标注 | 曲线、横条、环、拓扑节点全部有读数面板（数值 + 单位）；曲线 ≤12 点直接标注；面板 `pointer-events:none` | 代码满足；真实浏览器复核待验 |
| 12 | tip 层级 / 坐标轴刻度 | tip 在无 `overflow` 容器内或被显式放开裁剪（`.panel.kore-mon-panel{overflow:visible}`、`.panel.kore-disk-card`）；拓扑 tip fixed 挂视图顶层；Y 轴 3 档带单位、X 轴 2–4 档时间刻度、窄屏 ≤3 档；teardown 移除 tip | 代码满足；层级实测待验 |

## 5. 主题、移动端与无障碍

- 颜色全部走 `var(--kore-*)`；深浅主题由 `html[data-kore-effective]` 切换。Canvas 颜色在布局时从 `computedStyle` 读取，主题切换通过 `effectiveTheme()` 的 effect 强制重读令牌并重绘（不重建 canvas）。
- 断点只用 CSS media query（640 / 1024），不做 JS 宽度分支；手机单列，所有可点元素 ≥44px。
- 状态一律「图形 + 文本」双通道（chip / 色点 + 标签）；表格宽内容走 `.kore-mon-scroll` 或结果容器内横向滚动，避免整页横向滚动。
- 键盘：范围按钮、排序按钮、图表 canvas（方向键读数）、横条 / 环 / 拓扑节点（Tab 聚焦出面板）、拓扑节点 Enter / Space 跳转。
- 卸载清理：在途请求 `AbortController` + generation 守卫；图表 rAF / resize / document 监听、报告下载 URL 定时器全部显式清理。

## 6. 未验证项

1. **构建与类型检查未跑**：本卡纪律为「不跑 VM/构建」，`pnpm -C web run build`（含 `tsc -b`）与 `bash scripts/frontend-check.sh` 均未执行 → **构建未验证**，由 verifier 统一验证。已做的只是对 20 个新文件做 esbuild 语法解析（0 语法错误），**不是**类型检查、不是构建。
2. **G-28 双端截图未产出**：无构建产物，无法在 1440×900 / 390×844 下截图；待验证者在 VM 内补 `.agents/verify/screenshots/`。
3. **G-32 判据 10 的 CDP 采样未跑**：实例数、heap 前后 10s 均值、切走后归零、longtask 累积均需真实浏览器。
4. **判据 11 的真实浏览器读数复核未做**：hover / `Input.dispatchTouchEvent` tap 面板、数值与后端一致性待验。
5. **端到端未跑**：没有对真实 kored + 插件实例发请求；所有字段形状来自源码核对，运行期行为待验。
6. **浅色主题对比度**：令牌已由 `theme.css` 提供，但本批未在浅色下截图核对。

## 7. 差异与取舍（有意为之）

- 告警工作流四块面板放在「高级」折叠区，首次展开才请求；旧页是进入即全部加载。功能保留，请求更省。
- 历史空态的「一键开启连续采样」恢复为写 `kore:task-draft:v1` 草稿并导航（由 tasks 视图消费），不自动创建任务。
- 拓扑的「容器」节点路由改为 `#/sites/appdeploy?section=container`，插件节点改为 `#/store/plugins`，磁盘建议的 `logs / backup / files` 映射到 `#/monitor/logs`、`#/files/backup`、`#/files`（旧壳的视图 id 在新 hash 路由里换了位置）。
- 报告部分数据项时不再崩溃（见 2.3），并明确区分「未选择 / 读取失败 / 无数据」。
- 新增中文文案未加 i18n key（视图不改 `web/src/i18n/**`）；已有 key（如 `nav.monitor`）用 `t()` 调用。新 key 命名清单留给 i18n 负责人。
- 图标全部为内联 SVG 或共享组件，无图标库。
- 下载的独立 HTML 报告自带一套打印配色（不引用主壳令牌），因为它要在 Kore 之外单独打开 / 打印；主壳界面本身仍只用 `--kore-*`。

## 8. G-28 产品定位自评（三问）

1. **本页解决什么用户问题**：把「机器现在怎么样、哪里出了问题、下一步做什么」集中到一个 hub：监控给实时指标与历史曲线，体检给可照做的健康结论，报告把一段时间的数据沉淀成可存档文档，拓扑说清服务之间的关系，磁盘分析回答「谁在吃盘、能清什么」。
2. **与宝塔 / 1Panel 同类功能的差距**：优势是告警 / 体检 / 报告 / 拓扑 / 磁盘在同一信息架构下且全部只读可解释、错误带「怎么办」；差距是历史曲线仍依赖插件环形缓冲（不是长期时序库），拓扑关系含推测边，报告是前端聚合而非服务端任务。当前定位为「可用」而非「占位」。
3. **当前是「可用」还是「占位」**：代码面「可用」；因构建、截图与浏览器验收未跑，交付状态按 **待验证** 记。
