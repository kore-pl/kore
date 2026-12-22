# views-dashboard · 概览页迁移为 SolidJS（ADR-0080 阶段1）

> 状态: 已实现，**构建未验证**（按任务约定由 verifier 统一验证）· 里程碑: M5 · 归属: implementer（agent 名 `view-dashboard2`）· 日期: 2026-12-22
> 任务: tree=tree-55511702ab6ffe3f · tasks=views-batch1
> 写域: `web/src/views/dashboard/**`（另按任务要求交付本报告）；未改 registry.tsx / Shell.tsx / App.tsx / 其它 views / components / i18n / api/client.ts / store / styles / Makefile / scripts / 旧 `web/*.js`
> 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[0018 conventions](./conventions.md)、[0018 inventory](./inventory.md)、[DESIGN-SYSTEM](../../../docs/DESIGN-SYSTEM.md)、[原型审美修正段](../../../docs/prototypes/README.md)、旧概览 `web/app.js:1380-2590`、`web/monitor-cards.js:288`

## 1. 结论

概览页（默认视图）已从「复用根级 `views/Dashboard.tsx`」替换为目录内的完整 SolidJS 实现：健康焦点（仪表 + 六项检查 + 明细折叠）、四项指标卡（CPU / 内存 / 磁盘 / 负载）、快捷入口、插件状态、告警摘要与最近告警、待办清单、详情折叠区。

数据面按真实契约接线：`monitor.system` 插件优先，失败降级内核 `/api/v1/system/metrics` 并如实标注缺了什么；`/api/v1/plugins`、`/api/v1/alerts`、`/api/v1/scheduler/tasks`、`/api/v1/system/info` 各自独立降级，任一失败不拖垮整页。所有缺失值显示「—」/「未采集」，不编 0。

**构建未验证**：本卡未跑 `pnpm -C web run build` / `make frontend`（任务约定统一由 verifier 在 VM 内验证），也未做浏览器 E2E 与 G-28 双端截图，详见 §7。

## 2. 文件清单

全部位于 `web/src/views/dashboard/`，共 12 个源文件 + 1 个样式文件（行数为交付时实测）：

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `index.tsx` | 260 | 默认导出 `DashboardView`：数据装载、独立降级、卸载清理、页面骨架 |
| `types.ts` | 347 | 真实契约类型（内核 metrics / monitor.system / PluginStatus / AlertView / scheduler Task / systemInfo）+ 归一化快照与派生模型；文件头列契约来源 |
| `system.ts` | 381 | 纯函数：两种来源归一化、缺口如实置 null、格式化、插件/告警计数、指标卡派生、历史表行 |
| `health.ts` | 174 | 六项检查（CPU / 内存 / 磁盘 / 负载 / 服务 / 任务）+ 加权健康分（沿用旧 `ovHealth` 口径） |
| `todos.ts` | 144 | 待办清单（告警、插件失败、反复重启、磁盘、内存、任务失败、可更新插件、监控降级） |
| `icons.tsx` | 55 | 20×20 内联描边 SVG 图标集（无图标库） |
| `parts.tsx` | 176 | 迷你趋势线、占用条、状态 chip、区块标题、卡片内空态 |
| `HealthHero.tsx` | 204 | 健康焦点卡：仪表、结论、分布条、检查矩阵、明细折叠 |
| `Metrics.tsx` | 120 | 四张指标卡 + 降级提示 + 指标错误态 |
| `StatusPanels.tsx` | 224 | 插件状态卡与告警卡（各自三个状态） |
| `TodoPanel.tsx` | 121 | 待办面板 + 快捷入口 |
| `Details.tsx` | 264 | 系统信息 / 指标来源与采样 / 采样历史三折叠 |
| `dashboard.css` | 895 | 本目录样式：全部 `dash-*` 前缀，颜色只走 `var(--kore-*)`，640 / 1024 断点 |

`web/src/views/dashboard/index.tsx` 文件头保留约定要求的来源注释：`此 key 对应旧模块 web/app.js（概览区）`。

## 3. 功能对照（旧概览 → 新视图）

旧实现依据 `web/app.js:1380-2590` 与 `web/monitor-cards.js:288`。

| 旧功能 | 旧实现 | 新实现 | 说明 |
| --- | --- | --- | --- |
| 健康焦点 | `ovHealth()` `app.js:1537` | `health.ts` + `HealthHero.tsx` | 保留同一评分口径：权重只在有数据的项上归一，缺数据不扣分也不冒充正常 |
| 七项检查 | CPU / 内存 / 磁盘 / 负载 / 服务 / 证书 / 任务 | 六项：CPU / 内存 / 磁盘 / 负载 / 服务 / 任务 | **证书检查未迁移**：本卡契约端点清单不含 `ssl.list`；后续由证书视图或补卡承担（见 §6） |
| 指标卡 | `paintOvMetrics()` `app.js:2005`（CPU / 内存 / 磁盘 / 网络） | `Metrics.tsx`（CPU / 内存 / 磁盘 / 负载） | 按本卡要求改为四项核心指标；网络累计收发保留在详情折叠区 |
| 历史迷你趋势 | `ovSparkViz()`（monitor history） | `parts.tsx` `Sparkline` | 静态内联 SVG；精确逐点读数在「采样历史」表 |
| 插件计数 | `pluginCounts()` `app.js:885` | `system.ts` `countPlugins()` | 口径一致：desired 判启用/停用，ready 判运行，stopped+lazy+enabled 判空闲，failed 判异常 |
| 告警摘要 | `ovCollectAlerts()`（audit 5 分钟窗口 + 插件失败合成） | `AlertsCard`（`/api/v1/alerts` 持久化告警） | severity 取真实值 `critical` / `warning` / `info`；不再前端合成告警 |
| 最近告警 | `paintOvAdvanced()` 告警折叠 | `AlertsCard` 列表前 6 条 | 今日只显时分秒，旧告警显「月-日 时:分」，不伪装成刚刚发生 |
| 待办 | `ovTodoItems()` `app.js:1625` | `todos.ts` | 保留严重度排序与直达入口；证书项随证书检查一起缺席 |
| 快捷入口 | `OV_ACTIONS` `app.js:1687` | `TodoPanel.tsx` `QuickActions` | 新建网站 / 查日志 / 打开终端，三项一致 |
| 详情下沉 | `paintOvAdvanced()` + `<details>` | `Details.tsx` | 系统信息、指标来源与采样、采样历史，默认收起 |
| 重新检测 | `start()` | 页头与焦点卡按钮 → `load()` | 每次进入 / 点击拉一次，无轮询、无定时器（G-19） |
| 健康仪表 | `ovGauge()` SVG 弧 | `HealthHero.tsx` SVG 弧 | 弧长=分值、中心=精确分、角标=状态形状（三通道） |
| 状态分布条 | `ovDistBar()` | `HealthHero.tsx` `segments()` | 颜色 + 数量 title + 根 aria-label |
| 空 / 错误 / 加载 | 局部 `stub` / `notice` | 共享 `Loading` / `ErrorState` + 卡片内空态 | 每张卡独立三态；全源失败给整页 `ErrorState` |

## 4. 契约对账（Go 真源，行号相对 `kore` 仓根）

| # | 契约 | Go 真源 | 前端落点 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | `POST /api/v1/invoke/{plugin}/{method}` 原样返回插件结果 JSON（无信封） | `internal/core/httpapi/handlers.go:101` 路由、`handlers_invoke.go:76-78` 写回 | `index.tsx` `invoke<MonitorSystem>('monitor','system',{})` | 对齐 |
| 2 | `monitor.system` 结果：`cpu.usage_percent` / `cpu.cores`、`memory.used_percent` / `used_human` / `total_human`、`load.load1/5/15`、`disks[].mount/used_percent/used_human/total_human`、`network[].name/rx_bytes/tx_bytes`、`history.*`、`warnings[]` | 兄弟仓 `../kore-plugin-monitor/internal/monitor/schema.go:8`、`history.go:49` | `types.ts` `MonitorSystem`、`system.ts` `snapshotFromPlugin()` | 对齐（字段逐个核对） |
| 3 | `GET /api/v1/system/metrics` → `{cpu_pct,rss_kib,disk_used_kib,disk_total_kib,load1,goroutines,fds,uptime_sec}` | `internal/core/httpapi/types.go:116` `metricsBody`、`handlers_metrics.go:38` | `types.ts` `KernelMetrics`、`system.ts` `snapshotFromKernel()` | 对齐；内存 / 核数 / 逐挂载点 / 历史确实不存在 → 置 null 并标注 |
| 4 | `GET /api/v1/system/info` → capability report（`os/os_version/arch/kernel/cgroup_mode/delegation/systemd/selinux/apparmor/fs_type/warnings`）+ `version` + `supervisor{resident,restarts,resident_max,lazy_slots}` + `paths` + `demotion{enabled,kernel_uid,reason}`；**无插件列表** | `internal/core/httpapi/handlers.go:28`（内嵌 `internal/core/envprobe/report.go:53`）、`handlers.go:83`、`handlers.go:189`、`types.go:80` | `types.ts` `SystemInfoReport`、`Details.tsx`、`PluginsCard` 的 supervisor 行 | 对齐；插件列表另取 `/api/v1/plugins` |
| 5 | `GET /api/v1/plugins` → `{plugins:[PluginStatus]}`；字段含 `id/name/version/latest_version/update_available/lifecycle/depth_level/state/desired/restarts/crashes/pid/enabled` | `internal/core/httpapi/types.go:25`、`handlers_plugins.go:18`、`handlers.go:92` | `types.ts` `PluginStatus`、`system.ts` `countPlugins()` / `pluginRuntimeState()` | 对齐 |
| 6 | `GET /api/v1/alerts?limit=` → `{alerts:[AlertView],count,unread,limit}`；`AlertView{id,ts,severity,source,title,detail,seen,count}`；severity 受控词表 `critical/warning/info` | `internal/core/httpapi/handlers_alerts.go:30`、`alerts.go:40`、`alerts.go:22-24`、`handlers_alerts.go:84`、`handlers.go:136` | `types.ts` `AlertView/AlertsList`、`StatusPanels.tsx`、`system.ts` `countAlerts()` / `severityTone()` | 对齐（旧骨架用的 `level: crit/warn` 不存在，已弃用） |
| 7 | `GET /api/v1/scheduler/tasks` → `{tasks:[Task]}`；`Task.last_result ∈ ok/failed/timeout/skipped/missed`、`enabled`、`name`、`id` | `internal/core/scheduler/task.go:72`（`:95` LastResult）、`handlers_scheduler.go:21`、`handlers_scheduler.go:154` | `types.ts` `SchedulerTask`、`health.ts` `failedTasks()` | 对齐 |
| 8 | 统一错误体 `{code,message,detail,hint?,requires_restart?}`，401/429 原样保留 | `handlers.go:58-69`、`web/src/api/client.ts` `ApiError` | 所有请求经 `apiGet` / `invoke`，错误进各卡 `ErrorState`（code 只进折叠区） | 对齐 |

**旧实现的一处数据口径问题（新实现已修正）**：旧 `ovFetchKernelMetrics()`（`web/app.js:2359`）把内核 `metricsBody` 原样赋给 `ov.sys`，随后 `ovHealth` / `paintOvMetrics` 却按插件字段（`sys.cpu.usage_percent`、`sys.memory`、`sys.disks`）读取，内核降级时这些项实际上全是「未采集」。新实现显式映射 `cpu_pct` / `disk_used_kib` / `disk_total_kib` / `load1` / `uptime_sec`，并明确标注内核不提供内存、核数与历史。

## 5. 视觉 / 交互 / 可访问性

- **现代精致方向**（DESIGN-SYSTEM + 原型审美修正）：焦点卡 = 仪表 + 人话结论 + 状态 pill + 分布条 + 六格检查矩阵；指标卡 32px 等宽大数字 + 迷你趋势 / 占用条；柔和分层阴影用 `--kore-overlay` 派生，不使用硬编码颜色。
- **深浅主题**：不读 `data-kore-*`，颜色全部 `var(--kore-*)` 或 `color-mix(... var(--kore-*))`；`theme.css` 的浅色覆盖自动生效。
- **状态双通道**：所有状态都是「色点/图标 + 文字」，颜色从不单独表意（`StatusDot` / `Chip` / 检查格）。
- **键盘**：可操作项是可聚焦的真链接（检查格、待办、快捷入口、折叠 summary），不使用 `div role=button` + 手写 keydown；`:focus-visible` 2px 描边。
- **移动端 390px**：指标 2×2、检查 3 列、状态卡单列、快捷入口单列；主要可点元素（按钮、检查格、待办行、折叠标题、独立链接）在 `<640px` 撑到 `--kore-touch`（44px），正文内联链接按 WCAG 2.5.8 的例外处理；表格在自身容器内横向滚动，不产生整页横向滚动。
- **动效**：`dash-rise` 入场一次，`backwards` 填充不压住 hover；`prefers-reduced-motion` 全关。
- **生命周期**：`onSettled` 返回清理函数 → 作废 generation、`AbortController.abort()` 在途请求；无定时器、无 SSE、无 window 监听器。
- **G-32 图表口径**：迷你趋势线是静态内联 SVG，不注册图表实例、无动画、单图 ≤60 点；`aria-label` / `<title>` 给区间与最新值，逐点精确值（带单位）在「采样历史」表。未引入任何图表库。

## 6. 与旧版的差异 / 取舍

1. **证书检查与推荐插件未迁移**：本卡端点清单不含 `ssl.list`、`cron.list`、`store/presets`，故健康检查为六项、待办不含证书与「推荐未装」。建议由证书视图 / 商店视图或后续补卡承担，不在本卡私加插件调用。
2. **指标卡口径**：旧版第四张是「网络」，本卡按任务要求改为「负载」；网络累计收发保留在详情「指标来源与采样」。
3. **告警来源**：旧版前端用 audit 5 分钟窗口 + 插件状态合成告警；新版读内核持久化告警中心（`/api/v1/alerts`），阈值不在前端复制第二本账。
4. **健康分缺失阈值**：旧版 7 项中 `na ≥ 3` 提示「指标不全」，新版 6 项取 `na ≥ 2`（约三分之一），避免内核降级时 100 分看起来像全验过。
5. **根级 `views/Dashboard.tsx` 未被本卡修改**：它现在不再被 `dashboard` key 引用（`registry.tsx` 指向本目录）。该骨架按 `cpu.percent` / `memory.percent` / `load.avg_1m` / `alerts[].level` 读取，与真实契约（`cpu.usage_percent`、`load.load1`、`severity: critical/warning/info`）不符；是否删除 / 复归其它 key 由 core-shell 决定。
6. **可更新判定按语义化版本比较**：`internal/core/httpapi/types.go:37-39` 明确 `update_available` 只是「已装版本与索引版本不一致」的数据对齐、不判方向；`system.ts` 的 `isUpgradable()` 只在索引版本确实高于已装版本时才提示更新（本地版本更新或索引未收录不误报）。

## 7. 未验证项（必须由 verifier 或后续卡完成）

1. **构建未验证**：未跑 `pnpm -C web run build`（`tsc -b && vite build`）、`bash scripts/frontend-check.sh`、`make frontend`；类型、打包与首屏 gzip 预算均待 VM 内复跑。
2. **浏览器 E2E 未验证**：登录 → 概览真实渲染、点「重新检测」、各降级分支、深链跳转未在浏览器点过。
3. **G-28 双端截图未产出**：1440×900 / 1280×800 full-page 与 390×844 截图及「产品定位三问」自评需 verifier 在可用环境补；本卡不能声明 G-28 完成。
4. **真实实例响应未实测**：字段形状来自 Go 源码逐项核对，未对运行中的 8787 实例发请求（遵守「不碰运行态」）。
5. **深浅色实机观感未验证**：只做了令牌与 `data-kore-effective` 覆盖路径的静态核对。
6. **i18n 新文案**：仅复用现有 `nav.brandSub` / `nav.dashboard`；其余为中文文案。建议后续由 i18n 负责人补 `dashboard.*` 键（如 `dashboard.hero.headline`、`dashboard.todo.title`、`dashboard.metrics.cpu`…），本卡按约定未改 `web/src/i18n/**`。

## 8. 纪律与并发说明

- 未 commit / push / amend / reset；未改运行态（`.kore-local*`、`bin/kored`、8787 进程）；未安装任何宿主包或 npm 依赖。
- 共享工作树里其它卡正在写 `web/src/views/{store,plugins,settings}` 等目录；本卡只写 `web/src/views/dashboard/**` 与本报告，未触碰他人文件。
