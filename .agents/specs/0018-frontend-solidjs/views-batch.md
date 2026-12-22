# 0018 主壳 SolidJS 重构 · 批量操作视图（batch）迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：已实现，**构建与双端截图未验证**（统一由 verifier 在 VM 内验证）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 任务：views-batch2（Timeline `tree-55511702ab6ffe3f` / `views-batch2`）· 实现者：view-batch2
> 写域：`web/src/views/batch/**`（本报告另计）。未改 registry.tsx / Shell.tsx / App.tsx / 其它 views / components / i18n / api/client.ts / store / styles / Makefile / 旧 `web/*.js`。

## 1. 结论

批量操作（旧 `web/batch.js`，497 行）已迁移为 SolidJS：

- 默认导出 `web/src/views/batch/index.tsx`（`BatchView`），子组件、类型、契约与样式全部收在 `views/batch/` 内。
- 旧版完整流程保留：选场景 → 选操作并勾选目标 → 预览影响清单 → 逐条执行 → 失败汇总与仅重试失败项。
- 契约逐项对照插件源码：`site.list` / `site.enable` / `site.disable`、`container.list` / `container.restart`，不臆造方法。
- 站点 / 容器插件未安装或未启用时给**可操作空态**（去软件商店 / 去插件管理）；目标为空时给去对应资源页的出口。
- 所有请求走共享 `api/client.ts`；复用共享组件与 i18n；未新增任何 npm 依赖；颜色只走 `--kore-*`。
- 卸载视图会 `abort` 在途请求并停止后续条目（旧版只是置 `destroyed` 标志）。

## 2. 文件清单

全部位于 `web/src/views/batch/`（行数为本次交付时实测）：

| 文件 | 行数 | 职责 |
| --- | ---: | --- |
| `index.tsx` | 125 | `BatchView`：页头、步骤条、状态行、四步切换、危险操作确认框；`onSettled` 挂载探测与卸载清理 |
| `useBatch.ts` | 358 | 状态机与执行器：场景/操作/目标/勾选/阶段/结果/进度、插件可用性探测、串行执行、abort、仅重试失败项 |
| `types.ts` | 110 | 领域类型与契约来源注释：`SiteTarget` / `ContainerTarget` / `BatchOp` / `BatchScenario` / `BatchResult` / `Progress` |
| `scenarios.ts` | 153 | 场景注册表与 JSON 归一化：站点启停、容器重启；逐字段读 `sites[]` / `containers[]` |
| `api.ts` | 86 | 数据访问：插件清单探测、带 `AbortSignal` 的 invoke、错误正文与「怎么办」映射、中止判定 |
| `display.ts` | 78 | 展示映射：目标 key / 名称 / 状态标签与语义色 / 详情 / 次级信息、操作语气、执行结果摘要 |
| `copy.ts` | 9 | i18n 取词 `tt()`：统一 `batch.` 前缀，缺 key 回退中文，绝不显示 key 名 |
| `Stepper.tsx` | 35 | 四步进度条（`aria-current="step"`、完成勾选） |
| `ScenarioPicker.tsx` | 104 | 第一步：场景卡片（真 `<button>`）+ 插件不可用的可操作空态 |
| `TargetPicker.tsx` | 194 | 第二步：操作切换、目标勾选（全选/全不选/计数）、加载/错误/空态、预览入口 |
| `PreviewPanel.tsx` | 99 | 第三步：影响清单、危险警告（可逆用警告黄、不可逆用危险红）、执行入口 |
| `ExecutionPanel.tsx` | 112 | 第四步：统计、`role=progressbar` 进度条、`role=log` 逐项结果、再做一批 / 仅重试失败项 |
| `icons.tsx` | 39 | 内联 SVG（场景图标、步骤完成勾），不引图标库 |
| `batch.css` | 668 | `.batch-*` 前缀样式：令牌取色、深浅主题、640 断点、390px 无整页横向滚动、44px 触摸目标、`prefers-reduced-motion` |

## 3. 功能对照（旧版 → 新版）

| 能力 | 旧位置（`web/batch.js`） | 新位置 |
| --- | --- | --- |
| 页头 / 四步指示 / 状态行 | `render` :191-217 | `index.tsx` + `Stepper.tsx` |
| 场景注册表（新增能力只追加一项） | `SCENARIOS` :139-179 | `scenarios.ts` `SCENARIOS` |
| 选场景（键盘 Enter/Space） | `showScenarios` :219-240 | `ScenarioPicker.tsx`（原生 `<button>`，无需手写 keydown） |
| 选操作 | `showOps` :242-266 | `TargetPicker.tsx` 操作切换 |
| 读取目标并过滤 eligible | `loadTargets` :268-290 | `useBatch.ts` `loadTargets` |
| 读取失败提示 | :282-289 | `TargetPicker.tsx` `ErrorState`（含重试）或插件不可用空态 |
| 目标清单 / 默认全选 / 全选 / 全不选 / 已选计数 | `paintTargets` :298-350 | `TargetPicker.tsx` + `useBatch.ts` `toggle` / `setAll` |
| 无目标空态 | :300-308 | `TargetPicker.tsx` `EmptyState`（去网站页 / 去容器页） |
| 至少勾选一项才可继续 | :341-345 | `useBatch.ts` `goPreview` + 按钮禁用 + 行内提示 |
| 预览影响清单 | `showPreview` :358-393 | `PreviewPanel.tsx` |
| 危险操作警告 | :367-378 | `PreviewPanel.tsx` `role="alert"` 警告 |
| 危险操作二次确认 | 预览页复选框 :372-390 | 共享 `ConfirmDialog`（不可逆红色、可逆中性） |
| 从预览返回目标页且保留勾选 | `showTargetsAgain` :395-408 | `useBatch.ts` `goBack`（目标与勾选原样保留） |
| 逐条执行 / 进度条 / 计数 | `execute` :410-485 | `useBatch.ts` `run` + `ExecutionPanel.tsx` |
| 逐项结果（成功摘要 / 失败原因与下一步） | :425-439, :465-475 | `display.ts` `summarizeResult` + `api.ts` `errHint` + `ExecutionPanel.tsx` |
| 完成汇总 | :440-449 | `useBatch.ts` 结束状态 + `ExecutionPanel.tsx` 统计 |
| 再做一批 | :447-449 | `useBatch.ts` `reset` |
| 仅重试失败项 | :450-458 | `useBatch.ts` `retryFailed` |
| 卸载时停止执行 | `destroy` :488-493（置标志） | `useBatch.ts` `dispose`（`AbortController.abort` + token 失效） |

有意的行为差异（均不削弱安全流程）：

- 危险操作的确认从「预览页复选框」改为「点执行后弹 `ConfirmDialog`」：交互次数相同，但确认框会明确列出目标数与操作名，且不可逆操作使用危险色。
- 执行中离开页面会真正中止在途请求；旧版只忽略后续结果。
- 目标行增加状态点 + 文本双通道与 tooltip（站点：启用/停用、配置是否加载；容器：受保护/运行状态）。

## 4. 契约引用

真源（字段名逐项对照源码，不凭记忆）：

| 方法 | 入参 | 结果字段（本视图使用） | 源码 |
| --- | --- | --- | --- |
| `site.list` | `{}` | `sites[]`：`domain` / `vhost_path` / `enabled` / `disabled` / `exists` / `test_ok` / `reloaded` / `test_skipped` / `reload_skipped` / `outside_install` | `kore-plugin-site/sites.go:14`（`siteInfo`）、`:44`（`siteListResult`）、`kore-plugin-site/inspect.go:14`（handler） |
| `site.enable` / `site.disable` | `{ domain }` | `domain` / `enabled` / `changed` / `applied` / `test_passed` / `reloaded` / `test_skipped` / `reload_skipped` / `nginx_mode` | `kore-plugin-site/state.go:99`（`siteDomainParams`）、`kore-plugin-site/toggle.go:14`（`siteToggleResult`）、`:61`（`toggle`） |
| `container.list` | `{ all: true }` | `containers[]`：`id` / `name` / `image` / `state` / `status` / `protected`；`count` / `all` | `kore-plugin-container/internal/containerop/types.go:86`（`ContainerEntry`）、`:100`（`ListResult`）、`call.go:132`（`callList`） |
| `container.restart` | `{ id, confirm: true }` | `id` / `action` / `ok` / `state` | `kore-plugin-container/internal/containerop/types.go:354`（`actionParams`）、`:222`（`ActionResult`）、`call.go:207`（`callAction`：stop/restart 必须 `confirm=true`，写前过保护名单） |

调用形态（`api.ts` `invokeBatch`，与共享 `invoke()` 同路径）：

```
POST /api/v1/invoke/<plugin-id>/<plugin-id>.<action>
Content-Type: application/json
X-Kore-CSRF: <cookie kore_csrf 值>
body: 参数对象
```

- 方法清单依据：`kore-plugin-site/info.json` `method_capabilities`（含 `site.list/enable/disable`）与 `kore-plugin-container/info.json` `method_capabilities`（含 `container.list/restart`）。
- 共享 `invoke()` 没有 `init` 参数，无法传 `AbortSignal`；本视图直接用共享 `apiPost` 传 signal，未改共享文件。
- 插件可用性来自内核 `GET /api/v1/plugins` 的 `id` / `enabled`（`internal/core/httpapi/types.go:25` `PluginStatus`）。

## 5. 设计与可用性

- **四步流程**：步骤条 `aria-current="step"`，当前步高亮、已完成步打勾。
- **危险操作**：预览页 `role="alert"` 警告 + `ConfirmDialog` 二次确认；可逆操作（批量停用）用警告黄与中性按钮，不可逆操作（批量重启容器）用危险红。
- **逐条结果**：成功给插件显式字段摘要（`applied` / `reloaded` / `ok` / `changed` / `enabled` / `state` / `status`），失败给白话原因 + 「怎么办」；失败不中断整批。
- **空态/错误态**：插件缺失/未启用可跳转；目标为空可去对应资源页；读取失败可重试；三种状态都不白屏。
- **移动端**：640 断点；390px 下场景卡单列、目标清单不设最大高度、按钮/操作项 ≥44px、步骤条自身横向滚动（整页无横向滚动）。
- **无障碍**：原生按钮/复选框/`label`，状态 `图形 + 文本` 双通道，进度条 `role="progressbar"`，结果区 `role="log"`，确认框 Esc/焦点陷阱由共享 `Modal` 负责。
- **清理**：`onSettled` 返回 `dispose()`；`AbortController` + run token 保证卸载后不再写 signal、不再发后续请求。

## 6. 未验证项

| 项 | 状态 |
| --- | --- |
| **构建 / 类型检查** | **构建未验证**：按任务约定不在本机跑 `pnpm -C web run build` / `tsc -b`，由 verifier 在 VM 内验证 |
| 双端截图（G-28） | 未产出：本卡不跑构建与浏览器；由 verifier 验收 |
| 390px 真机 / 触摸 / 读屏 | 静态审查已按 640 断点与 44px 约束实现，未实测 |
| 插件真跑 | 未调用真实 `site.*` / `container.*`（需运行中的 kored 与已装插件） |
| i18n 英文表 | 新表尚未收录旧版 `batch.*` key；`copy.ts` 统一回退中文兜底，英文表补齐后自动生效（本视图不改 `web/src/i18n/**`） |
| 无插件 / 插件未启用的真实响应码 | 按 `E_NOTFOUND` 与插件清单探测处理；具体错误码文案由真实环境验证 |
