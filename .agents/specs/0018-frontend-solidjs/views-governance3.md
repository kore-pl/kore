# views-governance3 · 配置迁移 / 配置漂移迁移为 SolidJS（ADR-0080 阶段1）

> 状态: 已实现，**构建未验证**（按任务约定由 verifier 统一验证）· 里程碑: M5 · 归属: implementer（agent 名 `view-governance3`）· 日期: 2026-12-22
> 任务: tree=tree-55511702ab6ffe3f · tasks=views-batch4
> 写域: `web/src/views/migrate/**`、`web/src/views/config-drift/**`（另按任务要求交付本报告）；未改 registry.tsx / Shell.tsx / App.tsx / 其它 views / components / i18n / api/client.ts / store / styles / Makefile / scripts / 旧 `web/*.js`
> 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[0018 conventions](./conventions.md)、[0018 inventory](./inventory.md)、[DESIGN-SYSTEM](../../../docs/DESIGN-SYSTEM.md)、旧实现 `web/migrate.js`（342 行）、`web/config-drift.js`（444 行）、`internal/core/httpapi/handlers_migrate.go`（529 行）、`handlers_snapshots.go`（495 行）、`handlers_audit.go`（265 行）

## 1. 结论

两个占位 stub 已替换为完整的 SolidJS 视图（`index.tsx` 默认导出）：

- **配置迁移（`migrate`）**：导出带 sha256 的版本化 JSON 并下载；导入时选择文件 → 服务端校验预览（兼容性 / 校验值 / 来源版本 / 差异 / 提醒）→ 二次确认 → 应用，最后给结果与手工步骤。文件解析同时接受裸 manifest 与旧版 `{ manifest }` 包装。
- **配置漂移（`config-drift`）**：选择基线快照（localStorage 记忆）→ 并行拉取「基线 vs 当前」差异与操作审计 → 逐项展示变更并关联「谁在何时改了什么」→ 可接受当前配置为新基线，或回滚到基线（危险操作走共享 `ConfirmDialog`）。无快照、审计不可用、检测失败都有独立出口。

两视图都不直接 `fetch`、不新增依赖、不读写运行态文件；请求走 `web/src/api/client.ts`，状态表达复用 `--kore-*` 令牌与共享组件。**构建、类型检查、浏览器 E2E 与 G-28 双端截图均未在本卡执行**（见 §6）。

## 2. 文件清单

| 视图 | 文件 | 行数 | 职责 |
| --- | --- | --- | --- |
| migrate | `index.tsx` | 578 | 入口：页头 / 概览、说明条、导出卡（下载 + 清单摘要）、导入卡（选文件 / 预览 / 差异 / 提醒 / 应用）、结果卡、二次确认 |
| migrate | `api.ts` | 172 | 迁移契约类型（manifest / config / plugin / preset / preview / apply）与三个端点封装，`parseManifestFile` 形状判别 |
| migrate | `helpers.ts` | 107 | 标签词表、动作语气、状态短句、清单计数、ApiError 白话、JSON 文件下载（返回待回收的 blob URL） |
| migrate | `migrate.css` | 553 | 本视图样式（`.mig-*`，只引用令牌；640 断点） |
| config-drift | `index.tsx` | 513 | 入口：页头 / 概览、说明条、基线选择条、检测状态机、漂移清单与审计溯源、回滚确认 |
| config-drift | `api.ts` | 135 | 快照 / 差异 / 回滚 / 审计的显式契约类型与封装（`AUDIT_LIMIT=1000`） |
| config-drift | `audit.ts` | 93 | 纯函数：差异值展示、词边界审计关联、未知标记、`since` 窗口、错误白话 |
| config-drift | `drift.css` | 427 | 本视图样式（`.drift-*`，只引用令牌；640 断点） |

两视图合计 8 个文件、2578 行（含 CSS）。未新增 npm 依赖。

## 3. 功能对照（旧 → 新）

### 3.1 配置迁移 `web/migrate.js` → `views/migrate/`

| 旧行为 | 新实现 | 说明 |
| --- | --- | --- |
| `GET /api/v1/migrate/export` 后手工拼 blob 下载 `kore-config-<时间戳>.json` | `helpers.ts:downloadManifest` + `index.tsx:doExport` | 文件名口径不变；blob URL 登记后 10 秒回收，卸载时统一清理 |
| 导出后展示格式 / schema / 版本 / 时间 / sha256 / 插件数 / 预设数 | 导出结果卡（键值网格 + 短 sha，完整值在 `title`） | 另展示自启动插件数 |
| 选择文件，要求顶层有 `manifest` 才继续 | `parseManifestFile` 同时接受裸 manifest 与 `{ manifest }` | 服务端导出的是裸 manifest；旧检查会拒绝自己导出的文件，这里修正 |
| 读文件失败 / 非 JSON / 缺 manifest 各有文案 | 逐项文案 + 「请重新导出完整文件」 | 另加 4 MiB 上限的本地预检（`MIGRATE_MAX_BYTES`） |
| `POST /api/v1/migrate/preview`，展示兼容 / 校验值 / 来源与当前版本 / 变更表 / 提醒 | 状态行（图形 + 文本）、元信息网格、变更卡列表、提醒块 | 不兼容或校验失败时明确禁止导入 |
| 页面内二次确认，`POST /api/v1/migrate/apply` | 共享 `ConfirmDialog`（`tone="danger"`）后应用 | 确认文案列出：只应用启停态、配置 / 预设需人工、失败会回滚 |
| 应用结果：是否应用 / 说明 / 自动变更数 / 手工步骤 | 结果卡（状态 chip + 说明 + 手工步骤列表） | `applied=false` 时用警告语气，不伪装成功 |
| 模块级 `S.gen` / `destroyed` 防卸载后回调 | Solid owner 生命周期 + `AbortController` + 序号守卫 | `onSettled` 返回清理：中止导出 / 预览、作废序号、回收下载 URL |
| 无「未选文件」空态 | 未选文件时给 `EmptyState`（说明 + 「选择迁移 JSON 文件」按钮） | 满足 G-33 A5：空态不是死胡同 |

### 3.2 配置漂移 `web/config-drift.js` → `views/config-drift/`

| 旧行为 | 新实现 | 说明 |
| --- | --- | --- |
| 顶部说明「是什么 / 怎么用 / 未知不猜」 | 说明条 + 漂移概览胶囊（快照数 / 当前基线 / 漂移项） | 概览是新增的扫读入口 |
| 基线下拉 + `localStorage['kore.drift.baseline']` | 同一存储键；保存值仍在列表则用它，否则最新快照 | 隐私模式写失败不阻断本次选择 |
| 「检测漂移」：并行取 diff 与 audit，`since` 取基线创建时间（缺失退回 7 天），audit 失败降级 | `Promise.allSettled`；diff 失败进错误态，audit 失败显示黄条并把溯源标「未知」 | 不编造审计来源；`limit=1000&order=desc` 与旧口径一致 |
| 差异类型 / 插件 / 旧值 / 新值 / 审计溯源 | 变更卡：类型 chip（按 kind 着色）、插件 id、基线→现在、溯源行 | 溯源用 `memo`，审计晚到也会更新 |
| 「接受为新基线」：建快照、写 localStorage、刷新列表 | `createSnapshot('漂移基线 · 时间')`，成功后先补选项再切 value | 旧版在无基线时禁用此按钮；新版只要不忙即可执行（它本身就是采集当前态） |
| 「回滚到基线」：页面内二次确认块 | 共享 `ConfirmDialog`（`tone="danger"`），保留旧的四条事实说明 | 确认后 `rollback` → 保留结果 → 自动重新检测 |
| 回滚失败项逐条展示 | 失败清单（插件 / 动作 / 原因） | 回滚结果文案按失败数切换成功 / 警告语气 |
| 无快照：提示去快照页 | `EmptyState` + 「去建基线快照」链接 `#/settings/governance?section=snapshot` | 有明确出口，不是死胡同 |
| 零轮询；`destroy` 置标志 | 只在用户动作时请求；`onSettled` 卸载时中止列表 / 差异请求 | 无定时器 |
| 无快照时提示去快照页 | `EmptyState` + `href="#/settings/governance?section=snapshot"` | 满足 G-33 A5 |

## 4. 契约引用（逐项对照 Go 真源）

### 4.1 迁移 `internal/core/httpapi/handlers_migrate.go`

| 端点 | 真源 | 请求 | 响应 | 权限 |
| --- | --- | --- | --- | --- |
| `GET /api/v1/migrate/export` | `handleMigrateExport` | — | `migrateManifest` | `system:admin` |
| `POST /api/v1/migrate/preview` | `handleMigratePreview` | `{"manifest": migrateManifest}` | `migratePreview` | `system:admin` |
| `POST /api/v1/migrate/apply` | `handleMigrateApply` | 同上 | `migrateApplyResult` | `system:admin` |

- 文件形状：`format="kore-migrate"`、`schema_version=1`、`kore_version`、`exported_at`（RFC3339）、`sha256`（payload 规范化 JSON 的 sha256）、`payload{config,plugins,presets}`；请求体上限 4 MiB（`migrateMaxBody`）。
- 兼容口径：同主版本可导入；`validateMigrate` 先校验 format → schema → sha → 主版本。
- 应用边界：只改插件启停态；逐项预检后写入，任一失败按逆序补偿回滚；配置 / 预设差异只进 `manual_steps`，不覆盖 `config.yaml` 与商店索引。

### 4.2 漂移 `handlers_snapshots.go` + `handlers_audit.go`

| 端点 | 真源 | 请求 | 响应 | 权限 |
| --- | --- | --- | --- | --- |
| `GET /api/v1/snapshots` | `handleSnapshotsList` | — | `{snapshots: Snapshot[]}`（created_at 倒序） | `system:read` |
| `POST /api/v1/snapshots` | `handleSnapshotsCreate` | `{name}`（≤60 字） | `Snapshot` | `system:admin` |
| `GET /api/v1/snapshots/{id}/diff` | `handleSnapshotsDiff` | — | `{snapshot_id, changes: SnapshotDiffItem[]}` | `system:read` |
| `POST /api/v1/snapshots/{id}/rollback` | `handleSnapshotsRollback` | `{"confirm":"yes"}` | `{snapshot_id, applied, failed}` | `system:admin` |
| `GET /api/v1/audit` | `handleAudit` | `since`（必填 RFC3339）、`limit≤1000`、`order=desc` | `{records, count, total, limit, offset}` | `system:read` |

- `SnapshotDiffItem.from` 是快照（基线）值、`to` 是当前值；`kind ∈ added/removed/version/enabled`；`from_exists/to_exists=false` 显示「无」。
- 回滚只恢复启停态，不卸载、不换版本；快照中不存在的新装插件会进 `failed` 并提示手动处理。
- 审计记录字段：`at/subject/action/plugin/target/result/capability?/detail[{key,value}]`；`since` 必填，故基线缺时间时退回最近 7 天（不查全量、不编造时间）。

## 5. 设计、移动端与可访问性

- **视觉**：沿用 snapshot 的页头节奏（eyebrow / Display 标题 / lede / 概览胶囊）与 `.panel` 卡片；颜色全部 `var(--kore-*)`，无硬编码 hex；深浅主题由 `data-kore-effective` 自动切换，视图不读写主题属性。
- **信息层级**：每页一个焦点（页头），卡片内先结论后细节（状态行 → 元信息 → 差异 → 提醒 → 操作）；危险操作永远在弹层里，不在卡片标题栏。
- **移动端**：640px 断点单列；按钮 / 下拉 / 文件选择 ≥44px（`--kore-touch`）；下拉在手机 16px 防聚焦放大；变更卡自动换行，无整页横向滚动。
- **可访问性**：原生 `button/select/input` 可 Tab 到达；`aria-labelledby` 标注每个卡片；状态用 `role=status` / `role=alert`；状态 chip 同时有文字与颜色；`ConfirmDialog` 自带焦点管理、Esc 取消；`prefers-reduced-motion` 下关闭过渡。
- **i18n**：视图内新文案为中文（项目默认 zh-CN），共享组件（ConfirmDialog / ErrorState / Loading）内部已走 `t()`；本卡未改 `web/src/i18n/**`，新增视图 key 需 i18n 负责人统一加表（conventions §6）。

## 6. 未验证项

1. **构建未验证**：未跑 `pnpm -C web run build`（`tsc -b` + `vite build`）与 `make frontend`，类型 / 打包错误需 verifier 在 VM 内确认。
2. **E2E 未跑**：未在浏览器里点过导出 / 导入 / 检测 / 回滚，也未对真实 `kored` 验证接口接线。
3. **G-28 双端证据未产出**：PC 1440×900 / 手机 390×844 截图与「产品定位三问」自评待验证阶段补做；本卡不声明「完成」。
4. **权限路径未实测**：`system:admin` / `system:read` 的 401 提示只按错误契约实现，未在受限账号下复现。
5. **A7 口径**：导出主流程 1 次点击；导入为「选文件 → 预览 → 确认导入 → 弹层确认」，其中弹层确认是危险操作的必要闸门（DESIGN-SYSTEM C10），不做合并。
6. **`web/usability.yaml` 未更新**：`migrate` / `config-drift` 的 `main_flow` 仍是 stub 口径（「打开页面 → 返回概览」）。该文件不在本卡写域，需由 owner 按真实流程改写。

## 7. 纪律声明

- 未 commit / push / amend / reset；未触碰运行态（`.kore-local*`、`bin/kored`）。
- 未改共享文件与旧 `web/*.js`；未新增第三方依赖。
- 本报告是唯一写域外的产物（任务要求）。
