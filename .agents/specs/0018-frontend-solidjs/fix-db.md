# fix-db：db / db-tables 两目录 TS 错误修复
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 批次：ADR-0080 阶段1 · M5 主壳 SolidJS 迁移｜Timeline tree：`tree-55511702ab6ffe3f`
> 写域：`web/src/views/db/**`、`web/src/views/db-tables/**`（本报告除外）
> 依据：`conventions.md`（SolidJS 2.0 写法）、`evidence/ubuntu-noble/integration-build/10-tsc-errors-by-file.md`、`11-error-stats.md`
> **构建未验证**：按任务要求未跑 VM / `tsc` / Vite 构建，由 verifier 统一验证；本文只做语法检查与人工类型核对。

## 1. 结论

| 目录 | 修复前 tsc 错误 | 修复后（本地判断） | 改动文件 |
| --- | ---: | --- | --- |
| `web/src/views/db-tables` | 53（`useTables.ts` 51：TS2307 ×1 + TS7006 ×50；`index.tsx` 2） | 预期 0（未跑 tsc，待 verifier 确认） | `useTables.ts`、`index.tsx` |
| `web/src/views/db` | 49（`useDb.ts` 39：TS2307 ×1 + TS7006 ×38；`AutoBanner.tsx` 2；`index.tsx` 2；6 个面板各 1） | 预期 0（未跑 tsc，待 verifier 确认） | `useDb.ts`、`index.tsx`、`DatabasesPanel.tsx`、`ExecPanel.tsx`、`InstancesPanel.tsx`、`SqlConsole.tsx`、`TableStructurePanel.tsx`、`UsersPanel.tsx` |

未新增 `any` / `as any`，未删功能，未改业务分支、请求参数或异步守卫。

## 2. 逐文件修改

### 2.1 `web/src/views/db-tables/useTables.ts`（51 条）

- **根因**：`import { createStore } from 'solid-js/store'`。Solid 2.0 把 store API 并入核心包，该子路径不存在 → TS2307；`S` / `setS` 退化为 `any`，`setS((s) => …)` 的 `s` 与 `S.filters.map((filter) => …)`、`s.filters.map((item, i) => …)`、`S.order.find((item) => …)` 等回调参数全部失去推断 → 50 条 TS7006。
- **做法**：合并为 `import { createMemo, createStore, flush } from 'solid-js'`，并留一行说明注释；`createStore<TablesState>({…})` 的显式泛型随即让 `setS` 恢复 `StoreSetter<TablesState>`（`(fn: (state: T) => T | void) => void`），50 条 TS7006 属级联错误，应由类型推断消除。
- **核对**：所有 `setS` 回调内的赋值逐项对照 `TablesState` 字段类型（`PluginAvailability`、`InstanceStatus[]`、`DatabaseEntry[]`、`TableEntry[]`、`Row[]`、`FilterRow[]`、`OrderTerm[]`、`MyTableSchema | PgTableSchema | null`、`PlanResult | null`、`TablesNotice | null` 等均匹配）；全部 `setS` 调用都是 draft 回调形态，无 Solid 1.x 路径式 setter。

### 2.2 `web/src/views/db-tables/index.tsx`（2 条）

- `L41` / `L44`（证据中的原始行号）：`aria-pressed={boolean}` → `aria-pressed={cond ? 'true' : 'false'}`（`@solidjs/web` 的 JSX 类型只接受 `EnumeratedPseudoBoolean = "false" | "true"`，不接受 boolean）。每处补一行说明注释。

### 2.3 `web/src/views/db/useDb.ts`（39 条）

- **根因**：同 2.1，`import { createStore } from 'solid-js/store'` → TS2307 + 38 条 TS7006（`setS((s) => …)` 与 `S.instances.find((item) => …)`）。
- **做法**：合并为 `import { createStore, flush } from 'solid-js'`，并留一行说明注释。
- **附带修复**：`versionText(version: string)` 放宽为 `versionText(version?: string)`（函数体本就以空值分支处理，行为不变），消除 `AutoBanner.tsx` 的 2 条 TS2345。仅 `AutoBanner.tsx` / `InstancesPanel.tsx` 调用，均在本文档写域内。
- **核对**：所有 `setS` 赋值对照 `DbState` 字段类型（`PluginAvailability`、`DiscoveredService | null`、`StatusResult | null`、`DatabaseInfo[]`、`TableEntry[]`、`StructInfo | null`、`SlowLogResult | null`、`DbNotice | null` 等均匹配）；`structTarget = { db, table, schema }` 的 `schema?: string` 与目标类型一致。

### 2.4 `web/src/views/db/AutoBanner.tsx`（2 条）

- `L104` / `L116`：`versionText(svc().server_version || svc().client_version)` 与 `versionText(svc().server_version)` 的实参为 `string | undefined`。未改调用点，改由 2.3 放宽 `versionText` 入参类型解决；`DiscoveredService.server_version / client_version` 为可选字段，`InstanceStatus.version` 仍是必填，语义不变。

### 2.5 `web/src/views/db/index.tsx`（2 条）

- `L48` / `L56`（证据中的原始行号）：`aria-pressed={boolean}` → `'true' / 'false'` 字符串三元，每处一行注释。

### 2.6 面板文件（各 1 条，共 6 条）

统一修法：`aria-*` 的 boolean 绑定改为 `'true' / 'false'` 字符串三元，并各补一行说明注释。

| 文件 | 行 | 属性 | 原绑定表达式 |
| --- | ---: | --- | --- |
| `db/DatabasesPanel.tsx` | 212 | `aria-pressed` | `c.selectedDb() === db.name` |
| `db/ExecPanel.tsx` | 161 | `aria-expanded` | `open()` |
| `db/InstancesPanel.tsx` | 76 | `aria-pressed` | `c.selected() === inst.name` |
| `db/SqlConsole.tsx` | 49 | `aria-expanded` | `ctl.historyOpen()` |
| `db/TableStructurePanel.tsx` | 63 | `aria-pressed` | `c.structTarget()?.table === table.name` |
| `db/UsersPanel.tsx` | 234 | `aria-expanded` | `open()` |

## 3. 验证（构建未验证）

| 命令 | 退出码 | 结果 |
| --- | ---: | --- |
| `node --check web/src/views/db/useDb.ts` | 0 | 语法通过 |
| `node --check web/src/views/db-tables/useTables.ts` | 0 | 语法通过 |
| `parseAst(<10 个改动文件>, { lang: 'tsx' / 'ts' })`（rolldown 1.5.1，Vite 8 自带解析器） | 0 | 10/10 语法通过（仅解析，不做类型检查） |
| `grep -rn "solid-js/store" web/src/views/db web/src/views/db-tables` | 0（2 行命中） | 2 行均为本次添加的说明注释，无废弃子路径导入 |
| `grep -rn "aria-pressed={\|aria-expanded={" web/src/views/db web/src/views/db-tables` | 0 | 10 处命中全部为 `? 'true' : 'false'` 三元，无 boolean 绑定 |

`.tsx` 用 `web/node_modules` 内 rolldown 的 `parseAst`（`lang: 'tsx'`）做纯语法解析；类型层面另做逐行人工核对（`{/* … */}` 位于 children 位置、回调内 `//` 注释位于括号表达式前、三元与属性类型匹配）。

未执行：`tsc`、`pnpm -C web run build`、VM 内 `make frontend` / `integration-build`（任务要求由 verifier 统一验证）。

## 4. 剩余风险

1. **未做真实类型检查**：51 / 39 条中的 TS7006 是按「TS2307 消除后恢复推断」判断的；若 verifier 环境仍报个别隐式 any，需按具体行补精确参数类型（不得用 any）。
2. **store 类型恢复后的新暴露**：原先被 `any` 掩盖的赋值错误理论上可能浮出。已人工逐条核对两个 State 接口与全部 `setS` 赋值，未发现不匹配；最终以 verifier 的 `tsc` 为准。
3. **`aria-*` 语义**：属性值由 boolean 变为字符串 `"true" / "false"`，渲染结果与 CSS 选择器（`[aria-pressed='true']`）保持一致，无行为变化。
4. **`versionText` 签名放宽**：可选入参只扩大可接受范围，空值分支与原逻辑相同，不影响现有调用。
5. **G-28 不适用**：纯类型修复，无 UI / 交互 / 文案变化。
