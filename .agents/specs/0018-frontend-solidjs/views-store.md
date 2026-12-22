# 主壳 SolidJS 重构 · 软件商店（store）视图迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：**已实现，构建与端到端均未验证**（本卡不跑 VM / 构建，统一由 verifier 验证）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md) 阶段 1
> 角色：implementer（agent `view-store2`，任务 `views-batch1`，Timeline `tree-55511702ab6ffe3f`）
> 写域：`web/src/views/store/**`；本报告按任务要求另写于 `.agents/specs/0018-frontend-solidjs/views-store.md`。
> 未新增 npm 依赖；未改 `registry.tsx` / `Shell.tsx` / `App.tsx` / 其它 views / `components/**` / `i18n/**` / `api/client.ts` / `store/**` / `styles/**` / `Makefile` / `scripts/**` / 旧 `web/*.js`；未提交。

## 1. 文件清单

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `views/store/index.tsx` | 265 | 视图入口（默认导出 `StoreView`）：页头统计、提示条、筛选条、卡片网格、分页、空态；组合下面各子视图。文件头注明来源 `web/store.js`。 |
| `views/store/useStore.ts` | 824 | 控制器：数据加载、筛选派生、安装 / 升级 / 启停 / 卸载、批量升级中心、预设一键安装、弹窗状态。视图组件不自己发请求。 |
| `views/store/data.ts` | 241 | 端点常量、`api/client` 封装、版本比较、卡片四态、分类 / 状态筛选表、徽章与风险文案。 |
| `views/store/types.ts` | 332 | 后端契约类型（索引 / 预设 / 安装 / 卸载 / 刷新 / task 事件 / PluginStatus）+ 视图状态类型。字段与 Go `json` tag 逐字对齐。 |
| `views/store/progress.ts` | 198 | 安装 / 升级进度：单条 SSE 订阅 + `task.*` 过滤 + 降级轮询 + 兜底文案 + 卸载清理。 |
| `views/store/StoreCard.tsx` | 250 | 单插件卡片：图标、版本、深度 / 生命周期 / 安装状态徽章、用途、升级勾选与更新说明、状态条、操作按钮。 |
| `views/store/UpgradePanel.tsx` | 136 | 升级中心：已装 / 可升级汇总、一键全部升级、勾选批量升级、批量进度与逐项结果、失败重试。 |
| `views/store/PresetPanel.tsx` | 99 | 场景预设：预设卡、一键安装、本次运行的进度与逐项结果。 |
| `views/store/Dialogs.tsx` | 276 | 弹窗：离线包路径、单插件升级 / 重装 / 卸载（危险色二次确认）、批量升级确认、预设安装确认。 |
| `views/store/icons.tsx` | 88 | 内联线性 SVG 图标（迁移旧 `ICON_PATHS`）与成功勾，零外链、零 emoji。 |
| `views/store/store.css` | 206 | 视图补充样式：批量升级中心、勾选、更新说明、预设结果、状态条动作、移动端触摸目标。基础 `.store-*` 类复用 `styles/main.css`。 |

## 2. 功能对照（旧 `web/store.js` → 新实现）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| 插件列表 + 已安装卡对齐 | `useStore.cards()` + `StoreCard` | 索引条目与 `/api/v1/plugins` 按 id 对齐。 |
| 四态（未装 / 最新 / 可升级 / 索引未收录） | `data.cardState()` | 前端用 `cmpVer` 判方向（后端只给原始版本，不判方向）。 |
| 分类筛选（web+app / data / ops / sec） | `CATEGORIES` + `inCategory` | 与旧 `CATS` 同口径，多标签插件出现在多个分类。 |
| 状态筛选（全部 / 已安装 / 可更新） | `SCOPES` + `visible()` | 与可升级清单同一口径。 |
| 搜索（id / 名称 / 场景标签） | `visible()` | 大小写不敏感。 |
| 分页（每页 12） | `PAGE_SIZE` + `pages()/pageItems()` | 纯派生，不在渲染期回写页码。 |
| 安装（索引下载） | `runInstall` → `POST /store/install {id,version,download:true}` | 成功后按旧行为**自动启用一次**；启用失败给原因 + 去插件管理入口。 |
| 离线安装 | `Dialogs.OfflineInstallDialog` → `{package_path}` | 后端要求 `package_path` 时自动弹出。 |
| 升级 | `runInstall(..., {force:true})` | `download:true + force:true`，保留配置与期望态。 |
| 重装 | 确认弹窗 → `{force:true}` | 覆盖同版本，仍走索引摘要校验。 |
| 升级中心 / 一键全部升级 | `UpgradePanel` + `startBatch` | 串行执行、逐项结果、失败重试、需重启时停止并如实报告。 |
| 进度（SSE） | `progress.ts` | 旧实现每次安装开一个 `EventSource`；新实现**每个视图只开一条**，按 `task_id=<id>@<version>` 过滤 `task.progress/task.done/task.failed`。 |
| SSE 不可用 | `polling()` 派生 + 每 2s `GET /plugins` | 只在有任务进行中时轮询（G-19：空闲零轮询），界面显示「实时进度不可用…」说明。 |
| 预设区 | `PresetPanel` | 旧版「一键安装」是禁用占位；本卡按任务要求实现串行安装（见 §4）。 |
| 深度徽章 | `depthInfo` | production→生产级、basic→基础级、未知值原样 + 解释。 |
| 已装状态 / 版本 | 徽章 + `InstalledPlugin.version` | 另显示索引版本 `v旧 → v新`。 |
| 启用 / 停用 | `enableNow` / `disable` | `POST /plugins/{id}/enable|disable`。 |
| 卸载 | 二次确认 → `DELETE /plugins/{id}` | 200 / already_absent / 409 / 503 / 501 / 401 分别给人话；不支持时按钮保留但禁用并说明。 |
| 错误与空态 | 顶部 notice + `EmptyState` 四分支 | 索引空 / 已装空 / 可更新空 / 筛选空，各有不同下一步。 |
| 需重启 kored 提示 | 顶部常驻提示条 + 折叠错误码 | 验签失败（`requires_restart`）时出现，不淹没其它错误。 |

## 3. 契约引用（逐项对照 Go 处理器）

| 端点 | 请求 | 响应（前端使用的字段） | Go 真源 | 前端入口 |
| --- | --- | --- | --- | --- |
| `GET /api/v1/store/plugins` | — | `plugins[]`：`id,name,version,depth_level,lifecycle,size_bytes,sha256,download_url,requires_kore,depends_on,conflicts,scenario_tags` | `handlers_store.go:handleStorePlugins`、`market/types.go:Plugin` | `fetchStorePlugins` |
| `GET /api/v1/store/presets` | — | `presets[]`：`id,name,description,out_of_box,plugins[]{id,version,desired}` | `handleStorePresets`、`market/types.go:Preset/PresetPlugin` | `fetchStorePresets` |
| `POST /api/v1/store/install` | `{id,version,package_path?,download?,force?}`（来源二选一） | `InstallJob` 平铺字段 + `reload?`、`enabled`、`hint?` | `handleStoreInstall`、`storeInstallRequest/Response`、`market.InstallJob` | `installPlugin` |
| `POST /api/v1/store/refresh` | `{}` | `{refreshed,plugin_count,message}` | `handleStoreRefresh`、`market.RefreshResult` | `refreshStore` |
| `GET /api/v1/plugins` | — | `plugins[]`（`PluginStatus`：`id,name,version,latest_version?,latest_sha256?,update_available,lifecycle,depth_level,state,desired,restarts,crashes,pid,enabled`） | `handlers_plugins.go:handlePlugins`、`httpapi/types.go:PluginStatus` | `fetchInstalledPlugins` |
| `POST /api/v1/plugins/{id}/enable` | `{}` | `PluginStatus` | `handleEnable → handleLifecycle` | `enablePlugin` |
| `POST /api/v1/plugins/{id}/disable` | `{}` | `PluginStatus` | `handleDisable → handleLifecycle` | `disablePlugin` |
| `DELETE /api/v1/plugins/{id}` | — | `{id,deleted,already_absent,stopped}` | `handlers_plugins_uninstall.go:handlePluginUninstall` | `uninstallPlugin` |
| `GET /api/v1/events`（SSE） | — | `event: task.progress|task.done|task.failed`，`data:{task_id,phase?,percent?,message?}` | `sse.go:handleEvents/taskEvent` | `progress.ts`（`EventSource`） |

未使用但已核对的相邻端点：`GET /store/plugins/{id}`（列表已足够）、`POST /store/update`（升级走 `install+force`，与旧实现一致）、`GET /store/jobs/{id}`（当前固定 501 占位）。

## 4. 实现要点与取舍

- **单一 SSE 连接**：在视图挂载后建立，按任务 id 过滤；视图卸载或连接判定不可用时关闭。事件不落库、不跨重启，与后端一致。
- **降级轮询**：仅当「有任务进行中且 SSE 不可用」时每 2 秒刷新已装列表，并在页面上如实说明；任务结束立即停止（无后台定时器）。
- **清理**：`onSettled` 返回的清理函数关闭 `EventSource`、清除轮询与兜底定时器；卡片/批量/预设的定时器都在任务结束时清理。
- **预设一键安装**：预设内插件按顺序串行安装；已装同版本或更高版本直接跳过（**绝不降级**）；`desired=enabled` 时在安装后启用；任一项「需重启 kored」即停止并报告剩余未执行项。
- **批量升级**：串行执行（并发安装会争状态库与插件目录）；单项失败不中断；结果分成功 / 失败 / 需重启三态；失败项可按当前索引重试。批量或预设运行期间锁定其它写入口。
- **安装 ≠ 启用**：后端默认「只装不启」并在响应里给 `enabled` / `hint`；UI 对**新装**插件沿用旧商店的自动启用一次（失败不静默），对**升级 / 重装**只在卡片上给「立即启用」动作，不擅自改变用户已停用的状态。
- **不臆造字段**：索引没有 `description` / `changelog`，卡片用途由 `scenario_tags` 合成，更新说明如实写「未提供」。
- **视觉 / 响应式 / 无障碍**：颜色全部 `var(--kore-*)`；复用 `main.css` 的 `.store-*` / `.btn` / `.field-input` / `.notice`；断点 640/1024；<640px 可点元素 ≥44px；筛选用 `aria-pressed`，卡片带 `aria-busy`，状态 `role=status`，错误 `role=alert`，弹窗走共享 `Modal/ConfirmDialog`（焦点陷阱）。
- **主题**：不直接读写 `data-kore-*` 或 `kore.theme`，深浅色由全局令牌自动切换。

## 5. 与旧实现的差异（有意为之）

1. **「设置」按钮**：共享组件里还没有通用插件配置面板（旧 `config-panel.js` 未迁移），改为跳转 `#/store/plugins`（插件管理 tab）的链接，不再打开配置面板。
2. **更新说明**：索引 schema 没有 `changelog/release_notes/update_notes/notes` 字段，旧代码的读取分支在新契约下永远为空；新实现只显示一句诚实的「未提供」，不编造版本变化。
3. **卸载能力探测**：不再在首轮加载时对不存在的 id 发一次幂等 DELETE 探测；改为收到 404/405/501 后把按钮置灰并说明（少一次写请求）。
4. **已装但索引未收录的卡片**：旧实现把它算成「已是最新」（版本相同），新实现标为「索引未收录」，语义更准确。
5. **预设一键安装**：旧版是禁用占位（「待支持」），新实现真正串行安装并逐项报告（任务要求）。
6. **批量升级遇「需重启 kored」**：旧实现会继续跑剩余项（必然连环失败）；新实现停止并报告未执行数量。
7. **进度连接**：旧实现每次安装一条 `EventSource`；新实现每视图一条。
8. **安装后自动启用**：保留旧行为；但若后端返回已启用则不重复调用。

## 6. i18n

复用了既有 key：`store.uninstall.{title,btn,unsupported,confirmTitle,confirmOk,cancel,ok,absent}`。新增文案暂用中文兜底（约定：不显示 key 名），建议由 i18n 负责人补表，命名如下（不私自改 `i18n/**`）：
`store.title`、`store.stats.*`、`store.filter.category|scope`、`store.install.*`、`store.upgrade.*`、`store.batch.*`、`store.preset.*`、`store.sse.fallback`、`store.uninstall.{conflict,audit}`。

## 7. 未验证项（交给 verifier）

1. **构建未验证**：未跑 `pnpm -C web run build` / `tsc -b`（本卡纪律：不跑构建）。类型与打包结果待 verifier 在 VM 内确认。
2. **VM E2E 未验证**：未在隔离 VM 里登录并走「商店 → 安装 / 升级 / 卸载 / 预设」全路径。
3. **G-28 双端截图未提供**：本卡不跑浏览器 / 构建，按门禁不能声明「完成」；需 verifier 出 1440×900 与 390×844 截图及三问自评。
4. **SSE 实际事件未观测**：进度过滤与降级轮询的运行时行为未对真实 kored 验证。
5. **危险写操作未执行**：安装 / 升级 / 启停 / 卸载只做了静态实现，未对运行实例执行。
6. **可访问性与 390px 布局未实测**：仅按约定实现，待截图核对。
