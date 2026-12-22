# fix-integrity-ssl：integrity / ssl 两目录 TS 错误修复
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 批次：ADR-0080 阶段1 · M5 主壳 SolidJS 迁移｜Timeline tree：`tree-55511702ab6ffe3f`
> 写域：`web/src/views/integrity/**`、`web/src/views/ssl/**`（本报告除外）
> 依据：`conventions.md`（SolidJS 2.0 写法）、`evidence/ubuntu-noble/integration-build/10-tsc-errors-by-file.md`、`11-error-stats.md`
> **构建未验证**：按任务要求未跑 VM / `tsc` / Vite 构建，由 verifier 统一验证；本文只做 esbuild 语法检查与人工类型核对。

## 1. 结论

| 目录 | 修复前 tsc 错误 | 修复后（本地判断） | 改动文件 |
| --- | ---: | --- | --- |
| `web/src/views/integrity` | 5（`OverviewPanel.tsx` 4、`Dialogs.tsx` 1） | 预期 0（未跑 tsc，待 verifier 确认） | `OverviewPanel.tsx`、`Dialogs.tsx` |
| `web/src/views/ssl` | 4（`DeployPanel.tsx`） | 预期 0（未跑 tsc，待 verifier 确认） | `DeployPanel.tsx`、`useSsl.ts` |

未新增 `any` / `as any`，未删功能，未改业务分支、请求参数或异步守卫。

## 2. 逐文件修改

### 2.1 `web/src/views/integrity/OverviewPanel.tsx`（4 条）

- 证据 L61–L63（TS2339 ×3）：`<Show when={props.error && !props.status}>` 的 `when` 是 `boolean | null`，Solid 2.0 的 `Show` 把 `T` 推成 `true`，回调参数 accessor 因此是 `Accessor<true>`，取 `.message` / `.hint` / `.code` 全部报「不存在」。
  - 修法：`when` 改为三元 `props.error && !props.status ? props.error : null`，条件与原式等价，类型收窄为 `ApiError | null`，回调里恢复完整的 `ApiError`。没有用非空断言。
- 证据 L166（TS2322）：`aria-busy={props.busy}` 传 boolean，`@solidjs/web` 的 DOM 属性类型只接受 `EnumeratedPseudoBoolean | RemoveAttribute`。
  - 修法：`aria-busy={props.busy ? 'true' : 'false'}`，并补一行说明注释。

### 2.2 `web/src/views/integrity/Dialogs.tsx`（1 条）

- 证据 L102（TS2322）：预设多选按钮的 `aria-pressed={chosen().includes(preset.path)}` 传 boolean。
  - 修法：`aria-pressed={chosen().includes(preset.path) ? 'true' : 'false'}`，并补一行说明注释。

### 2.3 `web/src/views/ssl/DeployPanel.tsx`（4 条）

- 证据 L49 / L51 / L53（TS2551 ×4：`Property 'steps' does not exist on type 'DeployRecord'. Did you mean 'sites'?`）。
  - **先核对真实数据结构**：`kore-plugin-ssl/internal/certs/deploy.go:122` 的 `DeployRecord` 没有 `Steps` 字段；`steps` 只存在于 `DeployApplyResult`（同文件 `:187-188`，`ssl.deploy.apply` 的结果）与 `RenewDeployOutcome`（`acme_issue.go:339`）。`DeployStatus()`（`deploy_apply.go:519`）直接返回落盘账本 `state.Records`，不会附带步骤。旧模块 `web/ssl.js:348` 同样读 `rec.steps`，所以该折叠区在旧版也恒为空。
  - 修法：不把 `steps` 塞进 `DeployRecord`（那是为绿改断言），而是把 `deploy.apply` 真正返回的 steps 按证书名关联回对应账本行：`DeployRow` 新增 `steps: DeployStep[]` 入参，`stepsFor(cert)` 从控制器暂存值里取匹配项；JSX 结构与文案保持原样，不删该功能。

### 2.4 `web/src/views/ssl/useSsl.ts`（配合 2.3）

- 新增 `deploySteps` 信号（`{ cert: string; steps: DeployStep[] } | null`）：`deployCert` 开始时清空，拿到 `ssl.deploy.apply` 结果后写入 `result.steps`，并在控制器返回对象里导出给 `DeployPanel`。
- 只给类型引用补 `DeployStep` 导入，无 any、无断言。

## 3. 验证（构建未验证）

| 命令 | 退出码 | 结果 |
| --- | ---: | --- |
| `web/node_modules/esbuild/bin/esbuild src/views/integrity/OverviewPanel.tsx src/views/integrity/Dialogs.tsx src/views/ssl/DeployPanel.tsx src/views/ssl/useSsl.ts --loader:.tsx=tsx --loader:.ts=ts --format=esm --log-level=warning` | 0 | 4 个改动文件语法全部通过 |

未跑 `tsc`、未跑 `pnpm -C web run build`、未进 VM。

## 4. 剩余风险

1. **类型检查未跑**：以上按 `web/node_modules` 里的 Solid 2.0.5 类型声明人工核对；`Show` 的泛型收窄、`DeployStep[]` 的跨文件推断最终以 verifier 的 `pnpm -C web run build` 为准。
2. **steps 的生命周期**：待执行步骤只存在于 `deploy.apply` 的响应里，服务端账本不持久化它们。当前实现保留到下一次 apply 开始（同一页面会话内可见）；刷新页面后无法回读。这是插件契约决定的，不是本次改动引入。
3. `aria-*` 由 boolean 改字符串：Solid 对属性值本就按字符串写入，`false` 与 `'false'` 的渲染结果一致，运行时行为不变。
4. 证据清单是本卡写域的权威错误面；清单之外若还有其他文件/批次的错误，不在本卡处理范围。
