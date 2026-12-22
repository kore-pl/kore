# 备份主视图（backup）· SolidJS 迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建未验证**（按任务要求不在本卡跑 VM / 构建，统一由 verifier 验证）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 角色：implementer（agent 名 `view-backup`）· Timeline：tree `tree-55511702ab6ffe3f` · tasks `views-batch2`
> 写域：`web/src/views/backup/**`（本报告 `views-backup.md` 为任务要求的交付物）
> 依据文档：`kore/AGENTS.md`、根 `AGENTS.md`、ADR-0080、`conventions.md`、`inventory.md`、`docs/DESIGN-SYSTEM.md`、旧 `web/backups.js`（2040 行）、`kore-plugin-backup/info.json` 与插件 Go 源码

## 1. 结论

`web/src/views/backup/index.tsx` 的占位 stub 已替换为完整的备份视图，默认导出 `BackupView`，内部按职责拆成同目录 17 个 TS/TSX + 1 份视图样式（共 18 个文件）。

- **契约对齐**：用到的插件方法全部来自 `kore-plugin-backup/info.json` 的 `methods` 与 `method_capabilities`，参数 / 结果形状逐个对照插件 Go 结构体（§4），没有臆造方法或字段。
- **功能对齐旧版**：备份列表与状态、新建（预设 / 路径 / 站点数据库对象 / 维度 / 压缩 / 立即备份）、恢复向导（识别 → 两级确认 → 回读结果）、删除二次确认、定时备份与任务管理、保留策略预览与清理、备份设置、来源检测、统计、导入 / 导出 / 校验。
- **插件未安装 / 未启用 / 插件表读不到**：三种情况各有可操作空态或错误态（去商店安装 / 去插件管理 / 重试），不会白屏。
- 未改任何共享文件、未新增依赖、未 commit / push。

## 2. 文件清单

全部位于 `web/src/views/backup/`（本卡写域），合计 5661 行：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 149 | 默认导出 `BackupView`：页头、全局状态、概览指标、双栏布局、插件可用性三态、弹层挂载 |
| `types.ts` | 531 | 插件 / 内核契约的显式 TS 类型（备份、恢复、作业、预设、探测、配置、定时任务），逐项对照 Go json tag |
| `api.ts` | 77 | 端点常量、超时常量、`invokeBackup`（长任务可放宽超时并随卸载中断）、插件表 / 调度器封装 |
| `data.ts` | 369 | 共享数据层：可用性、状态行、列表、统计、作业、预设、来源探测、站点数据库清单、内核任务、校验 / 导入能力探测 |
| `helpers.ts` | 144 | 纯函数：cron 预设与人话、保留任务偏移、版本比较、任务识别与载荷、路径 / 排除解析、错误归一 |
| `copy.ts` | 9 | i18n 文案入口 `tt(key, fallback)`：复用现有 key，缺项回退中文，不显示 key 名 |
| `shared.tsx` | 94 | 共享展示件：状态 chip、行内提示、指标卡、自动检测徽标、等宽值、小节标题 |
| `CreatePanel.tsx` | 617 | 新建备份：预设展开、名称 / 压缩、备份源 + 探测 chip、站点数据库勾选、排除 glob、维度、库名、进度阶段、结果卡 |
| `DetectPanel.tsx` | 158 | 只读来源探测结果：目录 chip、填入 / 取消、加入允许根路径、重新检测、失败与空结果指引 |
| `EntityPicker.tsx` | 133 | 按站点 / 数据库勾选备份对象：来源状态、分组 chip、不可用原因、勾选摘要 |
| `SchedulePanel.tsx` | 540 | 定时备份：常用方案、频率 / 自定义 cron / 份数 / 路径 / 对象 / 库名、任务表、暂停恢复、行内删除确认 |
| `RetentionPanel.tsx` | 222 | 保留策略：份数（与定时面板共享）、预览（dry-run）、立即清理、删除清单与被跳过包 |
| `JobsPanel.tsx` | 107 | 最近作业：状态 chip、名称 / 维度 / 时间 / 条目 / 大小 / 错误；空态引导到定时备份 |
| `ListPanel.tsx` | 409 | 备份列表：分批渲染、对象与库摘要、校验行内结果、分块下载、恢复入口、删除确认 |
| `RestoreWizard.tsx` | 552 | 恢复向导三段：`plan_only` 识别 → 两级确认（短语 + 覆盖勾选 + 快照）→ 执行结果逐库 / 逐站点回读 |
| `UploadDialog.tsx` | 265 | 导入备份：文件校验、sha256（可选）、begin / 4 MiB 分块 / commit、失败 abort、真实进度 |
| `ConfigDrawer.tsx` | 358 | 备份设置抽屉：按 `config.get` 的 schema 渲染（string / int / bool / select / list / 敏感占位），保存后重新读取 |
| `backup.css` | 927 | 本视图全部样式：双栏 / 指标 / 表单 / chip / 进度 / 表格 / 向导 / 移动端卡片化 |

## 3. 功能对照（旧 `web/backups.js` → 新视图）

旧文件行号相对 `web/backups.js`；新实现均指本目录。

| 旧功能（行号） | 新实现 | 契约 / 数据源 | 状态 |
| --- | --- | --- | --- |
| 页头、上传、⚙ 设置、状态行、进度层、确认 / 结果宿主（:1884-2015） | `index.tsx` + `ConfigDrawer` + `UploadDialog` | 无（布局） | 对齐；配置面板改为按插件 schema 的抽屉 |
| 新建备份表单：预设、库名、名称、路径、对象、排除、维度、压缩（:1902-1940） | `CreatePanel` | `backup.presets` / `backup.create` | 对齐 |
| 预设展开与默认预设自动套用（:364-514） | `CreatePanel` 的 `activePreset` / `effective*` 派生值 | `PresetsResult.presets[].expanded` | 对齐（用派生值代替命令式写 DOM） |
| 备份源只读探测、填入 / 取消、加入允许根路径（:516-708） | `DetectPanel` + `CreatePanel.addAllowRoot` | `backup.sources.detect`、`backup.config.get/set` | 对齐 |
| 站点 / 数据库对象勾选（:710-866） | `EntityPicker` + `CreatePanel` | `backup.targets` | 对齐；`E_NOTFOUND` 时整块隐藏退回手填 |
| 恢复向导 plan → confirm → done（:868-1173） | `RestoreWizard` | `backup.restore`（`plan_only` / 执行） | 对齐 |
| 分块下载为 Blob（:1175-1197） | `ListPanel.download` | `backup.download` | 对齐；Blob URL 10 秒回收，卸载立即回收 |
| 最近作业表（:1199-1240） | `JobsPanel` | `backup.jobs {limit:8}` | 对齐 |
| 长任务阶段进度与失败指引（:1242-1293） | `CreatePanel` 的 `CREATE_PHASES` + 进度条 | 无（前端阶段文案） | 对齐；定时器随操作完成 / 卸载清理 |
| 统计摘要（:1295-1312） | `index.tsx` 指标条 | `backup.stats` | 对齐 |
| 保留策略预览 / 清理 / 结果（:1313-1357） | `RetentionPanel` | `backup.retention {keep,dry_run}` | 对齐；常用方案按钮移到定时面板（见 §7） |
| 备份列表、分批渲染、行内操作（:1358-1439） | `ListPanel` | `backup.list` | 对齐（50 行 + 加载更多） |
| 操作结果卡（:1440-1472） | `CreatePanel` / `UploadDialog` 结果卡、校验行内块、恢复向导结果；删除改为状态行 | 各方法结果 | 基本对齐（见 §7） |
| 删除二次确认（:1473-1544） | `ListPanel` + 共享 `ConfirmDialog` | `backup.delete` | 对齐 |
| 导入备份分块上传（:1545-1619） | `UploadDialog` | `backup.upload` 四阶段 | 对齐 |
| 版本能力探测、校验行内结果（:1620-1715） | `data.loadPlugins`（≥0.4.2 / ≥0.6.0）+ `ListPanel.verify` | `GET /api/v1/plugins`、`backup.verify` | 对齐 |
| 读取列表 / 创建备份（:1716-1783） | `data.loadList` + `CreatePanel.submit` | `backup.list` / `backup.create` | 对齐 |
| 打开通用配置面板（:1784-1793） | `ConfigDrawer` | `backup.config.get/set` | 对齐（不再依赖旧 `KoreShell.openConfig`） |
| 视图内注入 CSS（:1794-1883） | `backup.css` | 无 | 对齐（改为 Vite 引入的独立样式） |
| 定时任务创建 / 回填 / 暂停恢复 / 删除（:154-343） | `SchedulePanel` | `/api/v1/scheduler/tasks` | 对齐 |
| 渲染、首屏并发加载、destroy 清理（:2016-2030） | `index.tsx` + 各面板 `onSettled` | 无 | 对齐；所有在途请求可中断 |

## 4. 契约引用（Go 真源 → 前端）

方法清单来自 `kore-plugin-backup/info.json` 的 `methods`；参数 / 结果形状来自插件源码（行号相对 `kore-plugin-backup`）。

以下是各方法的调用位置：

| 插件方法 | Go 真源 | 入参 / 结果要点 | 前端实现 |
| --- | --- | --- | --- |
| `backup.list` | `internal/backupop/list.go`；`types.go` `BackupInfo` / `ListResult` | `{}` → `{backups[],count,duration_ms}`；每条含 `id/name/created_at/size_bytes/sha256/entries/compression/corrupted/managed/dimensions/entities/databases` | `data.loadList`；`ListPanel` |
| `backup.jobs` | `internal/backupop/jobs.go`（`JobRecord` / `JobsResult`） | `{id?,limit}`（1–50，默认 20）→ `{jobs[],count,hint}`；作业状态 `pending/running/succeeded/failed` | `data.loadJobs`；`JobsPanel` |
| `backup.create` | `internal/backupop/create.go`（`createParams` / `createDBParams`）；`types.go` `CreateData` | `{preset?,name,dimensions?,paths?,exclude?,compression?,db?{database,engine?},targets?[{kind,id}]}` → `CreateData{id,path,size_bytes,uncompressed_bytes,entries,sha256,created_at,duration_ms,skipped[],warnings[],dimensions[],preset?,stages[],job?}` | `CreatePanel.submit` |
| `backup.presets` | `internal/backupop/preset.go`（`PresetInfo` / `RetentionPresetInfo` / `PresetsResult`） | `{}` → `{default_preset,presets[],retention_presets[],hint}`；预设含 `fields[]` 与 `expanded{name,dimensions,paths,exclude,compression,requires_database}` | `data.loadPresets`；`CreatePanel` / `SchedulePanel` |
| `backup.sources.detect` | `internal/backupop/detect.go`（`DetectedSource` / `SourcesDetectResult`） | `{}` → `{allow_roots[],sources[],suggested_paths[],checked[],detected_at,hint?,note?,entities[],entity_sources{site,database}}` | `data.loadDetect`；`DetectPanel` |
| `backup.targets` | `internal/backupop/entities.go`（`BackupEntity` / `EntityList` / `EntitySource`） | `{}` → `{entities[],sites,databases,site_source,database_source,detected_at,hint?}` | `data.loadEntities`；`EntityPicker` |
| `backup.restore` | `internal/backupop/restore_db.go`（`RestorePlan` / `restoreParams` / `restoreDBParams`）；`types.go` `RestoreData` | `plan_only=true` → `RestorePlan`；执行入参 `{id,target_dir?,paths?,dimensions?,databases?[{source,target?}],sites?[],confirm,acknowledge_overwrite,snapshot?,plan_only?}` → `RestoreData{restored_entries,target_dir,failed[],databases[],sites[],snapshot?,rolled_back,rollback_reason?,steps[],hint?}` | `RestoreWizard` |
| `backup.delete` | `internal/backupop/delete.go`（`deleteParams`）；`types.go` `DeleteResult` | `{id}` → `{id,deleted,duration_ms}` | `ListPanel.remove` |
| `backup.verify` | `internal/backupop/verify.go`；`types.go` `VerifyData` / `VerifyCheck` | `{id}` → `{id,ok,checks[],legacy,entries,size_bytes,uncompressed_bytes,sha256,sidecar_sha256?,sha_match,corrupted,created_at,duration_ms}` | `ListPanel.verify` |
| `backup.retention` | `internal/backupop/retention.go`（`retentionParams`）；`types.go` `RetentionData` | `{preset?,keep,dry_run}` → `{kept,deleted[],freed_bytes,dry_run,protected[],preset?,schedule?}`；keep 1–100 | `RetentionPanel` |
| `backup.stats` | `internal/backupop/stats.go`；`types.go` `StatsData` / `StatsNameBucket` | `{}` → `{total_count,total_bytes,oldest,newest,by_name[]}` | `data.loadStats`；`index.tsx` |
| `backup.download` | `internal/backupop/download.go`（`downloadParams` / `DownloadData`） | `{id,inline?,offset?,limit?}` → `{id,filename,path,size_bytes,sha256?,content_type,inline,offset,next_offset,eof,chunk_bytes,max_chunk_bytes,data_base64?,hint}` | `ListPanel.download` |
| `backup.upload` | `internal/backupop/upload.go`（`uploadParams` 与四阶段结果） | `phase=begin/chunk/commit/abort` + `upload_id` 等；单块 ≤4 MiB，整包 ≤512 MiB | `UploadDialog` |
| `backup.config.get` | `kore-plugin-backup/methods.go` `handleConfigGet`；`internal/plugincfg/plugincfg.go` `GetResult` / `Field`；schema 在 `config.go` `backupSchema` | `{}` → `{schema{title,fields[]},values,source}`；字段 `key/label/type/item/default/required/help/options/min/max/placeholder/sensitive` | `ConfigDrawer` |
| `backup.config.set` | `methods.go` `handleConfigSet`；`plugincfg.SetResult` | `{values}` → `{saved,applied,restart_required,warnings[]}`；敏感字段占位 `***` 表示不修改 | `ConfigDrawer.save` |
| `backup.schedule.set` / `.get` | `internal/backupop/schedule.go` | 生成「待创建任务描述」并本地保存；插件不创建内核任务 | **未使用**（见 §7） |

其它前端依赖：

| 端点 | 真源 | 用途 |
| --- | --- | --- |
| `GET /api/v1/plugins` | `kore/internal/core/httpapi`（插件登记表） | 判断 backup 是否安装 / 启用、版本能力（校验 ≥0.4.2、导入 ≥0.6.0） |
| `GET/POST/DELETE /api/v1/scheduler/tasks` | `kore/internal/core/scheduler/task.go` `Task`、`input.go` `CreateInput` | 定时打包 + 1 分钟后清理两条任务；暂停 / 恢复按原定义重建；行内删除 |

## 5. 数据与状态流

- **共享数据层**：`data.ts` 持有插件可用性、状态行、列表、统计、作业、预设、探测、站点数据库清单、内核任务与版本能力；所有请求经 `api.ts`，写信号只发生在事件处理器或 `onSettled` 触发的异步回调里（Solid 2 不在组件体内写信号）。
- **表单优先用派生值**：新建面板的预设展开、探测填入、徽标来源都由 `createMemo` / 访问器派生（`effectiveName` / `effectivePaths` / `effectiveDims`），用户手改后才切到本地值；用户改过的路径不会被下一次探测覆盖（与旧视图同口径）。
- **长任务**：`backup.create`、`backup.restore`、`backup.verify`、`backup.retention`、`backup.upload`、`backup.download` 都按真实耗时设置超时（30 分钟 / 2 分钟 / 10 分钟 / 2 分钟），并把 `AbortSignal` 传进共享 api 封装；面板卸载时统一 abort。进度阶段定时器、Blob URL 与回收定时器全部登记并在卸载时清理。
- **错误不吞**：每个区块都有错误态（白话 + 怎么办 + 重试 / 折叠错误码）；`E_NOTFOUND` 用于旧插件能力降级（隐藏对象清单、禁用校验、隐藏导入），不当作未知错误。

## 6. 设计与可用性

- **视觉**：32px Display 标题 + eyebrow + 一句定位；4 个指标卡（份数 / 占用 / 最早 / 最新）；双栏工作区（左：新建、列表、作业；右：定时、保留）；面板统一「标题 + 轻量元信息 + 主体」。颜色全部 `var(--kore-*)`，深浅色由 `data-kore-effective` 自动切换；间距 4/8/12/16/24，圆角 4/6。
- **桌面 ≥1024**：双栏，右栏粘性；640–1023 单栏；<640 单栏、指标两列。
- **手机 390px**：表单单列，按钮与 chip 命中区撑到 `--kore-touch`（44px），输入框 16px 防 iOS 聚焦放大；业务宽表在 `max-width:639px` 下转为卡片（`data-label` 行标签），不出现整页横向滚动；向导长表保留横向滚动；弹层走共享 `Modal` / `Drawer`（`max-height:100dvh`、焦点陷阱、Esc、焦点归还）。
- **可访问性**：表头 `scope="col"`、表格 `aria-label`、状态 chip「色点 + 文本」双通道、勾选按钮 `aria-pressed`、进度 `role=status` / `aria-live`、上传进度 `role=progressbar` + `aria-valuenow`、危险操作经共享 `ConfirmDialog`、恢复向导要求精确短语并可选覆盖确认。
- **i18n**：`copy.ts` 的 `tt` 复用现有 key（`nav.backup`、`common.cancel`、`common.close`），备份域暂无既有 key 的文案按中文主表口径直出；未改 `web/src/i18n/**`，新 key 需 i18n owner 加表。

## 7. 有意差异与未迁移项

1. **保留策略预设的位置**：旧版在「保留策略」面板点预设会同时填频率与份数；新版把预设按钮放在「定时备份」面板（它本质是在填定时表单），保留份数经共享信号同步到清理面板。能力不变，信息架构更直接。
2. **`backup.schedule.set/get` 未使用**：`info.json` 声明了它们，但旧视图从未调用，定时一直走内核 `scheduler/tasks`。为保持行为一致继续走内核；插件侧 schedule 方法只生成本地任务描述，不能真正调度。若后续要统一，应作为独立卡片改。
3. **删除结果卡**：旧版在结果区列 `id/deleted/duration_ms`，新版用全局状态行 + 列表即时刷新表达；二次确认与不可恢复提示保留。
4. **旧验收钩子 `window.__koreBackupList` 未迁移**：它是旧 E2E 的计数钩子，本卡不跑浏览器 E2E；新的验收应由 verifier 在真实页面上做。
5. **通用配置面板 → 专用抽屉**：旧版复用 `KoreShell.openConfig`，新版按 `backup.config.get` 的 schema 自己渲染，字段与掩码语义不变。
6. **分块下载 / 上传仍在内存里拼整包**：与旧版一致（下载用 base64 分块拼 Blob，上传 4 MiB 分块）。超大备份的内存峰值由浏览器承担，未在本卡改成分片落盘。

## 8. 未验证项（如实声明）

- **构建未验证**：按任务要求未跑 `pnpm -C web run build` / `tsc -b` / `vite build` / `make frontend`。类型检查与打包由 verifier 统一验证。
- **本地只做了语法解析**：用仓库内 oxc（rolldown `parseAst`）逐文件解析 17 个 TS/TSX，全部通过；这不等于类型检查通过。
- **浏览器 E2E 与截图未做（G-28）**：没有在真实浏览器里点过备份 / 恢复 / 上传 / 下载 / 定时任务；没有 1440×900 与 390×844 双端截图，也没有产品定位三问的实机自评。任务明确「统一由 verifier 验证」。
- **深色 / 浅色实机观感未验证**：全部颜色走令牌，但未在浅色主题下截图核对对比度与卡片层次。
- **真实插件数据未跑**：所有形状按插件 Go 结构体实现；未连真实 backup 插件核对 `backup.list` 的 `entities/databases`、`backup.jobs` 的阶段字段、`backup.restore` 的回读结果。
- **长任务未真跑**：`backup.create` / `backup.restore` / `backup.upload` 的成功路径需要真实数据与较长耗时；只实现了状态机、超时与中断清理。
- **`backup.targets` / `backup.sources.detect` 的真实环境差异未验证**：无站点 / 无数据库 / 非 root 等分支按 `reason/status` 渲染，但未实机触发。
- **`web/usability.yaml` 的 A7 标注仍是 stub 路径**：`backup.main_flow` 现为「打开「备份」页, 点「返回概览」」，迁移后应改为真实主流程；该文件不在本卡写域，需 owner 更新，不能算本卡完成。
- 未在 VM（Ubuntu / Rocky）内验证，未涉及任何运行态资产（G-29）。

## 9. 纪律声明

- 只写 `web/src/views/backup/**` 与本报告；未改 `registry.tsx`、`Shell.tsx`、`App.tsx`、其它 views、`components`、`i18n`、`api/client.ts`、`store/**`、`styles/**`、`Makefile` / `scripts`、旧 `web/*.js`。
- 未新增 npm 依赖；未跑 VM / 构建（仅本地语法解析）；未 commit / push / amend / reset；未碰运行态。
