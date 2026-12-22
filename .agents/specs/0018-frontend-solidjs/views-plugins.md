> 状态: 实现完成（构建未验证）· 归属: implementer（view-plugins2）· 里程碑: M5 · 日期: 2026-12-22 · 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](./conventions.md)、[inventory](./inventory.md)
> Timeline: tree-55511702ab6ffe3f · tasks=views-batch1 · 写域: `kore/web/src/views/plugins/**`（本报告除外）

# 0018 · plugins 视图迁移（已装插件管理）

一句话：把旧 `web/plugins-view.js`（1579 行）忠实迁移为 SolidJS 视图，落在
`web/src/views/plugins/`，默认导出 `PluginsView`；所有请求走共享 `api/client.ts`，
所有状态表达复用共享组件与 `--kore-*` 令牌。

## 1. 文件清单

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 182 | 视图入口：页头、提示条、加载 / 错误 / 空三态、二次确认、组装表格与抽屉 |
| `types.ts` | 304 | API 契约类型（`PluginStatus` / `PluginWeb` / 卸载 / 安装 / 刷新 / 配置）与视图内部状态、控制器接口 |
| `data.ts` | 350 | 端点与请求函数、纯函数（版本比较、升级态、四态标签、计数、错误文案） |
| `usePlugins.ts` | 786 | 控制器：加载、启停、卸载、单条 / 一键 / 批量升级、索引刷新、ping、勾选、确认框、onSettled 清理 |
| `PluginsTable.tsx` | 196 | 汇总条（四态计数 + 可升级数 + 一键全部升级）、批量操作条、表头与全选 |
| `PluginRow.tsx` | 265 | 单行七列 + 详情行（设置 / 升级 / 卸载 / ping / 崩溃口径） |
| `PluginConfigDrawer.tsx` | 594 | 插件设置抽屉：按 schema 渲染 `string/int/bool/select/list`，敏感字段掩码、高级项折叠、搜索、未保存拦截 |
| `PluginUiPanel.tsx` | 252 | 插件 UI 沙箱桥：`sandbox="allow-scripts"` + srcdoc + postMessage RPC + 能力白名单 |
| `plugins.css` | 320 | 本视图补充样式（全部作用域在 `.plugins-view` 下，只引用令牌） |

## 2. 功能对照（旧 `web/plugins-view.js` → 新）

| 旧行为 | 新实现 | 说明 |
| --- | --- | --- |
| 插件表：插件 / 版本 / 最新版本 / 深度 / 运行方式 / 状态 / 操作 | `PluginRow.tsx` 同七列 | 复用 `main.css` 的 `.plugin-table` 与 `data-label` 手机卡片规则 |
| 四态状态标签（运行中 / 空闲 / 已停用 / 异常，含过渡态） | `data.ts:pluginStateInfo` + 共享 `StatusDot` | 图形 + 文本双通道；空闲用信息蓝，明确「正常不是故障」 |
| 崩溃徽标（`crashes>0` 才渲染）+ 详情口径说明 | `PluginRow.tsx` | 不新增列，移动端卡片布局不变 |
| 版本箭头、跨大版本徽标 | `LatestCell` + `isMajorJump` | 索引未收录 / 索引更旧统一淡灰提示 |
| 行勾选、表头全选（含 indeterminate）、批量条 | `PluginsTable.tsx` + `usePlugins.ts` | 批量升级 / 启用 / 停用，外加「取消选择」 |
| 启用 / 停用（回读单插件视图并回填行） | `setEnabled` | 响应体是完整 `PluginStatus`，原地 upsert 不整表重排 |
| 批量启用 / 停用 | `batchLifecycle` | 并行发既有端点，单条失败不中断，结束后刷新一次 |
| 卸载（红字、二次确认、成功移除行） | `ConfirmDialog` + `uninstallOne` | 不可逆操作统一走确认框；危险色只给它 |
| 卸载能力探测：永不存在的 id 探 DELETE，老内核 404/405/501 → 全部禁用 | `probeUninstall` | 一次性、无定时器；探测失败保持未知，下次加载再试，不臆断 |
| 卸载六种状态码人话（409 停不下来 / 503 审计回滚 / 501 不支持…） | `humanError` | 后端 message 保留，只补「怎么办」 |
| 单条升级：`download=true + force=true`，索引漂移 / `E_CONFLICT` 刷新后重试一次 | `upgradePluginWithRetry` | 重试目标取「刷新后 latest」与「后端原文索引版本」较高者，且必须高于已装版本 |
| 一键全部升级：先 `store/refresh` + 重读列表，再串行、失败不中断、逐条列失败原因 | `upgradeAll` + `runUpgradeQueue` | 版本漂移自动收敛；成功后汇总绿色结果、失败才升顶部红条 |
| 勾选批量升级 | `upgradePicked` | 与一键同一队列，结果留在批量条 |
| `POST /store/refresh` + 重读 `/plugins` | `refreshStoreState` | 并发去重；索引刷新失败仍重读列表 |
| ping：`invoke/{id}/{id}.ping`，`E_NOTFOUND` → 标记不支持 | `ping` | 只有已启用且 `state=ready` 才能点，按钮 tooltip 说明原因 |
| 设置：通用配置面板 `config.get/set` | `PluginConfigDrawer` | `docs/PLUGIN-CONFIG.md` 契约；schema 五类型、`"***"` 不回显、`restart_required` 醒目提示 |
| 插件 UI 桥（有 `web.entry` 且已启用才建帧） | `PluginUiPanel` | 每卡片独立会话与 message 监听；管理 API 永不进白名单 |
| 空态：未装插件给「去软件商店」 | `EmptyState href="#/store"` | G-33 A5：空态 + 跳转出口 |
| 顶部 notice / 行内 note / 批量状态 | `state.notice` + 行内 note + `role=status` | 写操作成功 / 失败都有可见反馈 |
| 401 手动回登录页 | 交给全局 `api/client.ts` 401 回调 + auth store | 视图不重复处理会话过期 |
| 轮询 / 定时器 | **无** | 只在挂载、手动刷新、操作完成后拉取；卸载时 abort 全部在途请求 |

## 3. 契约引用（逐项对照 Go 处理器）

| 前端调用 | 端点 | Go 真源 | 请求 / 响应 |
| --- | --- | --- | --- |
| `fetchPlugins` | `GET /api/v1/plugins` | `handlers_plugins.go:handlePlugins` → `httpapi.PluginStatus` | `{plugins: PluginStatus[]}`（按 id 升序，索引版本已对齐） |
| 行内启停 | `POST /api/v1/plugins/{id}/enable` / `disable` | `handleEnable` / `handleDisable` → `handleLifecycle` | 空对象请求体；200 = 当前 `PluginStatus`（含 `state/desired/enabled/crashes/web/...`） |
| `uninstallPlugin` | `DELETE /api/v1/plugins/{id}` | `handlers_plugins_uninstall.go:handlePluginUninstall` | 200 `UninstallOutcome{id,deleted,already_absent,stopped}`；未装 id 也 200；400 id 非法；409 停不下来；503 审计失败；501 未装配 |
| `installPlugin` | `POST /api/v1/store/install` | `handlers_store.go:handleStoreInstall`（`storeInstallRequest.validate`） | `{id,version,download:true,force:true}`；200 `storeInstallResponse`（`InstallJob` + `reload` + `enabled` + `hint`）；超时设 120s |
| `refreshStoreIndex` | `POST /api/v1/store/refresh` | `handleStoreRefresh` → `market.RefreshResult` | `{}` → `{refreshed,plugin_count,message}`；超时 20s |
| `pingPlugin` | `POST /api/v1/invoke/{id}/{id}.ping` | `internal/core/httpapi` invoke 路由 | 服务端原样结果；方法不存在为 `E_NOTFOUND` |
| `getPluginConfig` / `setPluginConfig` | `POST /api/v1/invoke/{id}/{id}.config.get` / `config.set` | `docs/PLUGIN-CONFIG.md` §1 | `{}` → `{schema,values,source}`；`{values}` → `{saved,applied,restart_required,warnings}` |

`PluginStatus` 本视图实际用到的字段：`id / name / version / latest_version / update_available /
lifecycle / depth_level / state / desired / restarts（不显示）/ crashes / pid（不显示）/
enabled / web / granted_capabilities`。全部来自 `internal/core/httpapi/types.go`。

**契约里没有、因此没有迁移的旧列 / 区块（不臆造）**：

1. **方法数**：`PluginStatus` 没有 `methods` 字段（方法清单在各插件 `info.json` / 协议层），表里不虚构计数。
2. **插件包大小**：`PluginStatus` 没有 `size_bytes`；大小只在商店索引条目里，本视图不为此额外拉 `/store/plugins`。
3. **`supervisor_state`**：不存在；运行期用 `state`，持久期望用 `desired`，两者分开显示。
4. **更新说明（changelog / release_notes / update_notes / notes）**：`PluginStatus` 没有这些字段，
   旧版的「更新说明」折叠区在本视图收敛为升级确认框里的风险说明（重启、跨大版本）。
5. **系统信息卡**：旧版只在壳缺席的降级单页（`renderLegacy`）出现；hub 内 tab 从不显示，故不迁移。

## 4. 设计要点

- **视觉**：页头（20px 标题 + 12px 元信息）、汇总条（发丝边框卡片 + 色点计数 + 主按钮）、
  批量条、表格行 hover；等宽插件 id、表格数字 `tabular-nums`；深浅色全部走
  `var(--kore-*)`（浅色由 `theme.css` 覆盖），无硬编码 hex。
- **移动端**：<640px 复用 `main.css` 的 `.plugin-table` 卡片化（隐藏表头、`td::before` 显示列名），
  勾选 / 按钮 / 摘要行触摸目标 ≥44px，不出现整页横向滚动；详情行单独去掉卡片内边距。
- **aria**：勾选框 `aria-label`、详情按钮 `aria-expanded` + `aria-controls`、状态与批量结果
  `role=status`、错误 `role=alert`、危险确认走 `Modal` 的焦点陷阱 / Esc 语义。
- **生命周期**：`onSettled(() => { load(); return cleanup })`；cleanup 里 `disposed=true` 并
  abort 全部在途 `AbortController`，异步回写前判 `disposed`，不写已销毁作用域。
- **不轮询**：没有任何 `setInterval` / 周期 ticker（G-19）。

## 5. 未验证项（交给 verifier）

1. **构建未验证**：未运行 `pnpm -C web run build`（`tsc -b` + `vite build`），也未跑
   `bash scripts/frontend-check.sh`；本卡按派发要求不跑 VM / 构建。
2. **类型检查未验证**：TS 严格模式（`tsconfig.app.json`）下新文件未实际编译过。
3. **VM E2E 未验证**：真实 `kored` 上的启用 / 停用（resident、lazy、oneshot）、卸载（含老内核 501 分支）、
   单条升级、一键全部升级、索引漂移重试、ping、`config.get/set` 均未联调。
4. **G-28 双端证据未产出**：无桌面 / 手机截图与三问自评（本会话不能起浏览器 / VM）；
   任务不应据此记 PASS。
5. **i18n**：`web/src/i18n/zh-CN.ts` / `en-US.ts` 目前没有任何插件管理专用 key，
   视图文案为中文常量并通过 `T(key, fallback)` 预留（例：标题用已有的 `nav.store.plugins`）。
   新 key 需由 i18n 负责人统一加表，本卡未改共享 i18n 文件。
6. **插件 UI 桥**：当前插件 `info.json` 没有 `web` 对象（`"web"` 只出现在 `scenario_tags` 里），
   面板在本环境不会出现；其 srcdoc / postMessage 路径只有代码审查，没有真实插件联调。
7. **任务板**：`team_task_list` 当前为空，没有可 claim 的 `views-batch1` 条目；按 lead 的派发消息执行，
   未改动 BOARD / 共享文件。

## 6. 纪律核对

- 只写 `web/src/views/plugins/**` 与本报告；未改 `registry.tsx` / `Shell.tsx` / `App.tsx` / 其它 views /
  `components` / `i18n` / `api/client.ts` / `store` / `styles` / Makefile / scripts / 旧 `web/*.js`。
- 未新增 npm 依赖；未 commit / push；未碰运行态；未安装宿主包。
