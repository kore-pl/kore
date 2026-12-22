# views-runtimes · 运行环境视图迁移（ADR-0080 阶段1）

> 状态: 实现完成；**构建与类型检查未验证**（本卡不跑 VM / 构建，统一由 verifier 验证）· 里程碑: M5 · 归属: implementer（agent 名 `view-runtimes`）· 日期: 2026-12-22
> 任务: tree=`tree-55511702ab6ffe3f` · tasks=`views-batch2`
> 写域: `web/src/views/runtimes/**`（本次只在该目录内建文件；本报告由任务卡明确要求写在 `.agents/specs/0018-frontend-solidjs/`）
> 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[0018 conventions](./conventions.md)、[0018 inventory](./inventory.md)、[DESIGN-SYSTEM](../../../docs/DESIGN-SYSTEM.md)、旧 `web/runtimes.js`、三个 runtime 插件仓的 `info.json` 与 Go 实现。

## 1. 结论

`runtimes` 视图从 14 行占位 stub 重写为完整的 SolidJS 视图：Node.js / PHP / Python 三 tab、版本探测与详情、默认版本钉住、隔离扩展管理、Python 虚拟环境与 pip、项目扫描、健康检查、进程守护；每个运行时各自保留状态，切 tab 不丢。

- 只改/建 `web/src/views/runtimes/**`；未动 `registry.tsx`（该 key 已登记）、`Shell.tsx`、`App.tsx`、其它 views、`components`、`i18n`、`api/client.ts`、`store/**`、`styles/**`、`Makefile/scripts`、旧 `web/*.js`。
- 未新增 npm 依赖；未直接 `fetch`；颜色全部走 `var(--kore-*)`；未 commit / push。
- **未在本机或 VM 跑 `pnpm -C web run build` / `tsc`**，因此类型与打包结果未验证；G-28 的双端截图也尚未产出（需要可运行实例，留给 verifier）。

## 2. 文件清单

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `web/src/views/runtimes/index.tsx` | 75 | 默认导出 `RuntimesView`：页面头、共享 `Tabs` 三 tab、tabpanel、`onSettled` 首载与卸载清理 |
| `web/src/views/runtimes/types.ts` | 283 | 插件契约类型（versions/info/projects/doctor/guard/ext/venv/pip/plugins），逐项对照 Go struct |
| `web/src/views/runtimes/data.ts` | 183 | 三运行时元数据、安装提示命令、扩展文案、`invokeRuntime`（含长任务超时）、插件列表查询、包名校验 |
| `web/src/views/runtimes/copy.ts` | 9 | `tt()`：`runtimes.*` 取词，缺 key 回退中文，绝不显示 key |
| `web/src/views/runtimes/controller.ts` | 157 | 视图级控制器：三份运行时状态、插件可用性、当前 tab、刷新、dispose |
| `web/src/views/runtimes/useVersions.ts` | 164 | versions / info / use（默认版本钉住） |
| `web/src/views/runtimes/useDoctor.ts` | 61 | doctor 健康检查 |
| `web/src/views/runtimes/useProjects.ts` | 106 | projects 项目扫描 + `localStorage` 记忆根目录 |
| `web/src/views/runtimes/useGuard.ts` | 285 | guard.add/list/start/stop/restart/remove/logs |
| `web/src/views/runtimes/useExt.ts` | 182 | ext.list/install/remove（三运行时共用） |
| `web/src/views/runtimes/useVenv.ts` | 348 | venv.list/create + pip.install/list（仅 Python） |
| `web/src/views/runtimes/shared.tsx` | 132 | `Panel` / `InlineError` / `Note` / `Kv` / `CommandList` / `Metric` |
| `web/src/views/runtimes/VersionsPanel.tsx` | 239 | 版本表、来源、默认 / 钉住标记、展开详情、设为默认、空态安装指引 |
| `web/src/views/runtimes/GuardPanel.tsx` | 268 | 守护工具条、添加表单、列表状态、删除确认 |
| `web/src/views/runtimes/GuardRow.tsx` | 175 | 守护应用行、状态 / 运行时长 / 内存、日志展开行 |
| `web/src/views/runtimes/VenvPanel.tsx` | 290 | 建环境表单、环境表、装包 / 查看包内联工具 |
| `web/src/views/runtimes/ExtPanel.tsx` | 178 | 扩展安装表单、扩展表、移除确认 |
| `web/src/views/runtimes/ProjectsPanel.tsx` | 175 | 根目录工具条、项目表、告警、空 / 未扫描提示 |
| `web/src/views/runtimes/DoctorPanel.tsx` | 127 | 检查项列表、状态、失败 / 警告计数、修复命令提取 |
| `web/src/views/runtimes/RuntimePanel.tsx` | 134 | 单 tab 内容编排：汇总条、插件空态、各面板 |
| `web/src/views/runtimes/runtimes.css` | 525 | 本视图样式（`.rt-*` 前缀，全部 `--kore-*` 令牌，手机卡片化表格） |

## 3. 功能对照（旧 `web/runtimes.js` → 新实现）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 三 tab（Node.js / PHP / Python），tab 切换只重绘本页、不换 hash | `index.tsx` + 共享 `Tabs` | 用主壳 `Tabs`（roving tabindex、方向键 / Home / End），面板 `role=tabpanel` + `aria-labelledby` |
| 每 tab 独立状态（`state[id]`） | `controller.ts` 三个 `RuntimeController` 常驻 | tab 切换只卸载面板组件，控制器状态不丢 |
| 版本列表 / 来源 / 默认标记 / 展开详情 | `VersionsPanel.tsx` + `useVersions.ts` | 行点击与版本按钮都可展开；`aria-expanded`；来源有 tooltip |
| 「设为默认 / 取消默认」 | `useVersions.pin()` → `use` | 成功后重新拉 versions；失败按错误码给「怎么办」 |
| 未检测到运行时 → 安装命令 | `VersionsPanel` 空态 + `CommandList` | 保留 hint、命令 / 官方链接，并给「重新探测」 |
| Python venv 列表 / 创建 / 装包 / 查看包 | `VenvPanel.tsx` + `useVenv.ts` | 保留前端包名与路径校验，长任务 125s |
| Node / PHP / Python 扩展管理 | `ExtPanel.tsx` + `useExt.ts` | 三运行时共用一套面板，文案按运行时切换 |
| 项目扫描（根目录记忆、表格、告警） | `ProjectsPanel.tsx` + `useProjects.ts` | `localStorage` 键仍为 `kore.runtimes.root.<id>` |
| 健康检查、状态计数、修复命令 | `DoctorPanel.tsx` + `useDoctor.ts` | 修复命令沿用旧正则从 detail 提取，不臆造 |
| 进程守护（添加 / 启动 / 停止 / 重启 / 删除 / 日志尾部） | `GuardPanel.tsx` + `GuardRow.tsx` + `useGuard.ts` | 日志 200 行、25s 超时；删除走 `ConfirmDialog`；不做自动重启 |
| 页面级「重新探测」 | `index.tsx` → `c.refresh()` | 只重置当前 tab，与旧版一致 |
| 插件未装 | `RuntimePanel` 的「去商店安装」空态 | **新增**：先读 `/api/v1/plugins`，未安装→商店；已装未启用→插件管理；两种情况都不发 invoke |
| 手机表格横向滚动 | `runtimes.css` 640px 断点卡片化 | 列名走 `data-label`；按钮 / 输入 44px；输入 16px 防 iOS 放大 |
| 卸载清理 | `onSettled` 返回 `c.dispose()` | 无定时器 / 轮询；dispose 会 `AbortController.abort()` 中断长任务请求，且所有在途响应被 `alive()` 丢弃，不写状态 |

## 4. 契约引用（方法 → 入参 → 前端消费字段 → Go 真源）

内核入口：`POST /api/v1/invoke/<plugin>/<plugin>.<method>`，body 必须是 JSON 对象，成功直接返回 result，失败为 `{ code, message, detail?, hint? }`（[handlers_invoke.go](../../../../internal/core/httpapi/handlers_invoke.go)）。插件可用性来自 `GET /api/v1/plugins`（[handlers_plugins.go](../../../../internal/core/httpapi/handlers_plugins.go)、[types.go PluginStatus](../../../../internal/core/httpapi/types.go)）。

| 方法 | 入参 | 前端消费的结果字段 | Go 真源 |
| --- | --- | --- | --- |
| `versions` | `{}` | `versions[]{version,path,source,is_default,…}`、`default_version`、`pinned_version`、`hint` | `runtime-{node,php,python}/internal/*op/versions.go` |
| `info` | `{version}` | Node：`npm_version,v8,openssl,global_packages`；PHP：`ini_path,extensions[],ini_settings{memory_limit,upload_max_filesize,post_max_size,max_execution_time}`；Python：`pip_version,site_packages,installed_packages,venv_available` | `…/info.go` |
| `projects` | `{root}` | `projects[]{path,name,dependencies_count|dependency_count,has_lock,framework?,has_venv?}`、`warnings[]` | `…/projects.go` |
| `doctor` | `{}` | `checks[]{name,status,detail}` | `…/doctor.go` |
| `use` | `{version}`（空串 = 取消钉住） | `version,cleared,hint` | `…/pin.go`、`…/guard_call.go` |
| `guard.list` | `{}` | `apps[]{name,dir,script,version,state,pid,uptime_s,rss_kb,error?,last_error?}`、`root` | `…/guard_call.go`、`…/guard.go` |
| `guard.add` | `{name,dir,script,args[],version}` | 成功后重新 `guard.list` | 同上 |
| `guard.start` / `guard.stop` | `{names?}`（空 = 全部） | `apps[]`、`started`、`stopped`、`failed`、`already_running` | 同上 |
| `guard.restart` / `guard.remove` | `{name}` | `apps[]` / `{name,status}` | 同上 |
| `guard.logs` | `{name,lines}` | `path,lines[],returned,total_lines,truncated,hint` | 同上 |
| `ext.list` | `{}` | `prefix`、`packages[]{name,version}`、`count` | `…/ext.go` |
| `ext.install` / `ext.remove` | `{packages[]}` | `packages` / `removed`、`output`、`truncated`、`duration_ms` | 同上 |
| `venv.list` | `{}` | `root`、`venvs[]{name,path,version}`、`count` | `runtime-python/internal/pyop/venv.go` |
| `venv.create` | `{path,python_version,packages[]}` | `path,python_version,created,packages?,network_used,hint?` | 同上 |
| `pip.install` | `{venv_path,packages[]}` | `venv_path,packages[],output,truncated,duration_ms,network_used` | 同上 |
| `pip.list` | `{venv_path}` | `venv_path,packages[]{name,version},count` | 同上 |

方法清单与 `info.json.method_capabilities` 一致（三仓 `info.json`）：`versions/info/projects/doctor/paths/use`、`guard.{add,list,start,stop,restart,remove,logs}`、`ext.{install,list,remove}`；Python 另有 `venv.{create,list}`、`pip.{install,list}`。**`paths` 旧 UI 未使用，本视图也未调用**（不臆造界面）。

## 5. 设计 / 可用性

- **视觉**：复用 `.panel` / `.btn` / `.field-input` / `.kore-tabs` / `StatusDot` / `ErrorState` / `EmptyState` / `ConfirmDialog` / `Loading`；汇总条用 32px Display 数字 + 13/12px 辅助信息，表格 13px、表头 12px，间距走 `--kore-space-*`，无硬编码 hex。
- **深浅主题**：只写 `var(--kore-*)`，随 `<html data-kore-effective>` 自动切换。
- **移动端 390px**：640px 断点下四张表转卡片（`data-label` 复原列名），按钮 / tab / 输入 ≥44px，输入 16px；表单网格单列；无整页横向滚动。
- **可访问性**：tab 用共享 `Tabs`（`aria-selected` + roving tabindex）；展开行 `aria-expanded`；状态用 `StatusDot`（图形 + 文本双通道）；错误用 `ErrorState`（role=alert，折叠 code/detail）；成功消息 `role=status`；所有输入都有 label。
- **i18n**：全部文案经 `tt()` 取 `runtimes.*` key，缺 key 回退中文。本次未改 `web/src/i18n/**`；建议 i18n 负责人补表，key 分组为 `runtimes.{title,subtitle,aria,btn,status,summary,unit,col,panel,detail,pin,doctor,projects,guard,venv,ext,plugin,error,src,has,none,yes,no}`；完整 key 可用 `grep -rhoE "tt\('[^']+'" web/src/views/runtimes` 提取。
- **清理**：本视图不建定时器 / 轮询 / SSE；卸载时 `dispose()` 置标记并中断长任务请求（`AbortController` 经 `apiPost` 的 `signal`），所有异步回调返回后先判 `alive()`，不再写状态。

## 6. 未验证项与已知差异

1. **构建 / 类型检查未跑**：按任务卡要求留给 verifier（`pnpm -C web run build` / `bash scripts/frontend-check.sh`）；本报告不声称通过。
2. **G-28 双端截图未产出**：需要可运行实例与浏览器；留给 verifier。产品定位自评为：本页解决「多语言运行时版本 / 依赖 / 常驻进程一页管」，对标宝塔 / 1Panel 的运行时管理；当前为「可用」（依赖真实契约，未接真实实例验证）。
3. **短请求超时**：共享 `invoke` 默认 15s，旧版是 20s；venv / pip / ext 保持 125s、guard 动作 30s、日志 25s。差异只影响只读探测的最长等待。
4. **`paths` 方法**：插件提供但旧 UI 未消费，本视图同样不展示。
5. **扩展面板覆盖 Node / PHP / Python**：以三仓 `info.json` 的 `ext.*` 声明为准；旧版 Node / PHP 文案是中文常量，Python 走 i18n 回退，本次统一走 `tt()` 回退。
6. **未接真实插件实例**：字段形状来自 Go struct 与旧前端用法，未在运行中的 kored 上逐字段回读。

## 7. 纪律声明

- 未 commit / push / amend / reset；未改运行态配置；未安装宿主包。
- 写域外只写了本报告（任务卡要求）。`registry.tsx` 已有 `runtimes` 登记，无需改。
