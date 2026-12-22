# fix-misc · 视图目录 TS 错误修复
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：完成（**构建未验证**）· 写域：`web/src/views/{alert-rules,container,discover,log-alerts,sites,store,appdeploy,batch,fault-drill,logs,monitor,terminal,disk-analysis,migrate,process}/**`
> 依据：[10-tsc-errors-by-file.md](./evidence/ubuntu-noble/integration-build/10-tsc-errors-by-file.md)、[11-error-stats.md](./evidence/ubuntu-noble/integration-build/11-error-stats.md)
> 纪律：只改本卡写域；未 commit；未跑 VM / 构建 / 类型检查。

## 结论

- 证据清单里落在本卡写域的共 **33 条错误 / 22 个文件 / 15 个目录**（`11-error-stats.md` 逐目录加总），已全部逐条修复。
- 未用 `any` 逃逸、未删功能、未改业务行为；`aria-*` 只把布尔值换成既有组件沿用的 `'true' | 'false'` 字符串写法。
- **构建未验证**：按分工由 verifier 统一在 VM 内跑 `pnpm -C web run build`。本次只做了语法核对：对全部改动文件执行
  `tsc --ignoreConfig --noEmit --noCheck --jsx preserve --jsxImportSource @solidjs/web --target es2023 --module esnext --moduleResolution bundler --skipLibCheck <files>`，exit 0（`--noCheck` 只解析语法，不做类型检查）。

## 逐文件修法

| 文件 | 行 | 错误 | 修法 |
| --- | --- | --- | --- |
| `alert-rules/index.tsx` | L229 | TS2745 / TS2769 ×2 | `<Show keyed>` 的零参回调改成 `(_key)`：Solid 2.0 的 `NonZeroParams` 会把零参回调判成 `never`。回调体不使用该值，渲染语义不变。 |
| `log-alerts/index.tsx` | L339 | TS2745 / TS2769 ×2 | 同上（`(_key)`）。 |
| `container/EngineTab.tsx` | L147 / L160 | TS2345 ×2 | `Show` 的 `when` 从 `string \| false` 收成字符串（`confirm !== '' && confirm !== 'install' ? confirm : ''`），回调 `confirm()` 变成 `string`，可直接传给 `actionLabel(action: string)`。条件与原式等价。 |
| `container/useDrawer.ts` | L106 | TS2345 | Solid 2.0 的 `StoreSetter` 只接受 draft 函数，`setExec(freshExec())` 改为 `setExec(() => freshExec())`（返回新对象 = 顶层整体替换，等价于重置）。 |
| `discover/CatalogPanel.tsx` | L222 / L231 ×2 | TS2531 ×3 | `row()` 是函数调用，重复取 `row().container` / `row().proc` 不会被收窄。把标题文案移进 `createMemo`，在 memo 内先 `const container = row().container` / `const data = row()` 再判空，JSX 改读 `uptimeTitle()` / `resTitle()`。无断言、无兜底值。 |
| `sites/index.tsx` | L293 / L425 | TS2322 ×2 | `aria-expanded` / `aria-pressed` 由布尔改为 `cond ? 'true' : 'false'`。 |
| `sites/TrafficPanel.tsx` | L95 | TS2532 | `<Show when={r().tried && r().tried.length > 0}>` 改为 `when={r().tried?.length}`（`tried?: string[]`，可选链直接按长度判空）。 |
| `store/index.tsx` | L193 / L208 | TS2322 ×2 | `aria-pressed` 改字符串。 |
| `store/StoreCard.tsx` | L20 | TS2322 | `aria-busy` 改字符串。 |
| `appdeploy/ProgressBar.tsx` | L8 | TS2322 | `aria-busy` 改字符串。 |
| `appdeploy/TemplatesPanel.tsx` | L55 | TS2322 | `aria-pressed` 改字符串。 |
| `batch/ExecutionPanel.tsx` | L82 | TS2322 | `aria-busy` 改字符串。 |
| `batch/TargetPicker.tsx` | L57 | TS2322 | `aria-pressed` 改字符串。 |
| `fault-drill/drill.ts`（+ `index.tsx` L99/L106） | L95 | TS2769 / TS2322 | 核对真实结构：`PluginSummary.name?: string` 是 API 原样，但 `toCandidates()` 始终写 `plugin.name \|\| plugin.id`。因此把 `PluginCandidate.name` 收紧为 `name: string`（不是改断言）；`index.tsx` 的 `target.name` 随之为 `string`。 |
| `logs/MaintenanceDrawer.tsx` | L74 | TS2322 | `MaintainResult.quarantine_dir?: string`；三元的真值判断不会跨重复调用收窄，占位参数改为 `result().quarantine_dir ?? ''`（分支只在有值时渲染，兜底值不会被用到）。 |
| `logs/api.ts` | L438 | TS2322 | `base64ToBytes` 的返回类型明确写成 `Uint8Array<ArrayBuffer>`：函数体是 `new Uint8Array(raw.length)`，TS 5.7+ 的该构造器返回 `Uint8Array<ArrayBuffer>`，而 `BlobPart` 不接受 `ArrayBufferLike` 视图。无 cast。 |
| `monitor/cards.tsx` | L253 | TS17001 | 同一 `<span>` 上两个 `class` 合并为一个数组：`class={['kore-mon-bar-fill', { ...原条件对象 }]}`。 |
| `monitor/history.tsx` | L455 | TS2367 | `ticks` 由上一行三元式限定为 `2 \| 3 \| 4`，`ticks === 1` 是无交集的死分支，删除后直接 `i / (ticks - 1)`。 |
| `process/TrendChart.tsx` | L180 | TS2367 | 同上。 |
| `terminal/index.tsx` | L120 / L1066 | TS2322 ×2 | ① `updateTabs` 显式 `: void` 却返回 `Tab[]`：改成花括号体只调用 `setTabs`；② `aria-selected` 改字符串。 |
| `disk-analysis/DiskRing.tsx` | L99 | TS17001 | 重复 `class` 合并为 `class={['kore-disk-arc', { 'is-active': ... }]}`。 |
| `migrate/index.tsx` | L366 | TS2322 | Solid 的 DOM 属性用小写 `tabindex={-1}`（不是 React 的 `tabIndex`），行为不变（隐藏 input 不进 Tab 序）。 |

## 剩余风险

1. **类型检查未跑**：以上修法按 `web/node_modules` 里 Solid 2.0.5 / TS 7.0.2 的类型声明人工核对，但未执行 `tsc`；跨文件推断（尤其 `PluginCandidate.name` 收紧、`Uint8Array<ArrayBuffer>` 泛型）最终以 verifier 的 `pnpm -C web run build` 为准。
2. 证据清单是本卡写域的权威错误面；清单之外若还有其他文件/批次的错误，不在本卡处理范围（`redis` / `slowquery` / `db` / `db-tables` / `runtimes` / `files` / `integrity` / `ssl` 由别的卡负责）。
3. `aria-*` 由布尔改字符串：Solid 对属性值本就按字符串写入，`false` 与 `'false'` 渲染结果一致，运行时行为不变。
4. `Show keyed` 的回调参数未被使用，但保留 `keyed` 语义（key 变化时整段重挂载，表单随之重置）。
