# fix-redis：redis / slowquery 两目录 TS 错误修复
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 批次：ADR-0080 阶段1 · M5 主壳 SolidJS 迁移｜Timeline tree：`tree-55511702ab6ffe3f`
> 写域：`web/src/views/redis/**`、`web/src/views/slowquery/**`（本报告除外）
> 依据：`conventions.md`（SolidJS 2.0 写法）、`evidence/ubuntu-noble/integration-build/10-tsc-errors-by-file.md`、`11-error-stats.md`
> **构建未验证**：按任务要求未跑 VM / `tsc` / Vite 构建，由 verifier 统一验证；本文只做语法检查与人工类型核对。

## 1. 结论

| 目录 | 修复前 tsc 错误 | 修复后（本地判断） | 改动文件 |
| --- | ---: | --- | --- |
| `web/src/views/redis` | 86（全部 TS2554） | 0 条旧式 setter；赋值类型人工核对通过 | `useRedis.ts` |
| `web/src/views/slowquery` | 23（TS2307 ×1 + TS7006 ×22） | TS2307 已消除，22 条 TS7006 属级联错误应由类型推断消除 | `useSlowQuery.ts` |

未新增 `any` / `as any`，未删功能，未改业务分支与请求参数。

## 2. 逐文件修改

### 2.1 `web/src/views/redis/useRedis.ts`（86 条 TS2554）

- **根因**：Solid 2.0 的 store setter 只接受一个 draft 回调（`StoreSetter<T> = (fn: (state: T) => T | void) => void`），1.x 的路径式 `setState('field', value)` 已移除，故每条报 `Expected 1 arguments, but got 2`。
- **做法**：把 86 处 `setState('<field>', <expr>)` 机械改写为
  `setState((s) => { s.<field> = <expr> })`，`<expr>` 原样保留（含三元、模板字符串、`errText(err)`、`built.error` 等）。
  - 文件内另有 44 处本来就是 draft 回调，未动。
  - 值表达式没有做任何重排或求值顺序改变；`tone`、`text` 等对象字面量原样赋值。
  - `autoNotice` 的两处多行对象顺手整理成块状回调，仅格式变化。
  - 未改任何异步守卫（generation 计数）、未改 `alive()` 判断、未改请求参数。
- **核对**：`RedisState` 各字段与赋值表达式类型逐一对照（`PluginAvailability`、`NoticeItem.tone`、`InstanceStatus[]`、`InfoResult`、`KeyInfoResult`、`PersistenceResult`、`SlowlogResult` 等均匹配）。

### 2.2 `web/src/views/slowquery/useSlowQuery.ts`（23 条）

- **根因**：`import { createStore } from 'solid-js/store'`。Solid 2.0 把 store API 并入核心包，该子路径不存在 → TS2307；`S` / `setS` 因此退化为 `any`，产生 22 条 TS7006（`s`、`inst`、`row`、`a`、`b` 隐式 any）。
- **做法**：合并为 `import { createMemo, createStore } from 'solid-js'`（`conventions.md` §9 的写法）。
- **核对**：`createStore<SlowState>({...})` 显式泛型让 `setS` 的 `s` 与 `S` 各字段恢复 `SlowState` / `Store<SlowState>` 类型；`S.rows` 为 `SlowRow[]`，`withinRange(row, range())` 与 `b[key]`（`key` 为 `'totalMs' | 'executions' | 'rowsExamined'`）均在 `SlowRow` 现有字段内。

## 3. 验证（构建未验证）

| 命令 | 退出码 | 结果 |
| --- | ---: | --- |
| `node --check web/src/views/redis/useRedis.ts` | 0 | 语法通过（Node 24 类型剥离解析） |
| `node --check web/src/views/slowquery/useSlowQuery.ts` | 0 | 语法通过 |
| `grep -rn "setState('[A-Za-z]" web/src/views/redis/` | 1（0 行） | 旧式路径 setter 已清零 |
| `grep -rn "solid-js/store" web/src/views/redis web/src/views/slowquery` | 1（0 行） | 无废弃子路径导入 |

未执行：`tsc`、`pnpm -C web run build`、VM 内 `make frontend` / `integration-build`（任务要求由 verifier 统一验证）。

## 4. 剩余风险

1. **未做真实类型检查**：`node --check` 只验语法；draft 赋值的类型匹配是人工核对，最终以 verifier 的 `tsc` 结果为准。
2. **Solid 2.0 flush 时序**：`useRedis.ts` 原本就有「写入后不在同一微任务内读回」的注释与局部变量规避，本次改写不改变该时序；若 verifier 发现读回语义差异，属原有设计而非本次引入。
3. **slowquery 级联错误**：22 条 TS7006 是按「TS2307 消除后自动推断」判断的；若 verifier 环境仍报个别隐式 any，需按具体行补精确参数类型（不得用 any）。
4. **未改动的同目录文件**：redis 其余 11 个文件、slowquery 其余 3 个文件在证据中均为 0 错误，本次未触碰。
5. **G-28 双端截图不适用**：纯类型修复，无 UI / 交互 / 文案变化；如验收要求 UI 证据，由 verifier 按批次统一处理。
