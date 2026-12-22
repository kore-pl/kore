# fix-runtimes · runtimes / files 目录 TS 错误修复
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 批次：ADR-0080 阶段1 · 0018 主壳 SolidJS 重构
> 写域：`web/src/views/runtimes/**`、`web/src/views/files/**`
> 依据：[conventions.md](./conventions.md)、[10-tsc-errors-by-file.md](./evidence/ubuntu-noble/integration-build/10-tsc-errors-by-file.md)、[11-error-stats.md](./evidence/ubuntu-noble/integration-build/11-error-stats.md)
> 结论：分配的 19 条错误（runtimes 8 / files 11）已全部按根因修复；**构建未验证**（按任务要求不在本机/VM 跑构建，由 verifier 统一验证）。

## 1. 修复清单（逐文件）

### runtimes（8 条 / 8 文件）

| 文件 | 错误 | 修法 |
| --- | --- | --- |
| `controller.ts` | TS2305 `./types` 无 `RuntimeTab` | `RuntimeTab` 真实定义在 `data.ts`，改为 `import type { RuntimeTab } from './data'`，并从 `./types` 导入中移除 |
| `useDoctor.ts` | 同上 | 同上（拆成 data 类型导入 + types 类型导入） |
| `useProjects.ts` | 同上 | 同上 |
| `useVersions.ts` | 同上 | 同上 |
| `useGuard.ts` | 同上 | 多行 `./types` 导入移除 `RuntimeTab`，新增 `import type { RuntimeTab } from './data'` |
| `useVenv.ts` | 同上 | 同上 |
| `useExt.ts` | 同上 | 并入已有的 `import type { ExtCopy } from './data'` → `{ ExtCopy, RuntimeTab }`，`./types` 导入移除 |
| `VersionsPanel.tsx` | TS2322 `aria-expanded` 布尔不兼容 | Solid 2.0 JSX 类型把该属性定为字符串枚举，改为 `aria-expanded={... ? 'true' : 'false'}`（ARIA 取值本身也是字符串） |

### files（11 条 / 2 文件）

| 文件 | 错误 | 修法 |
| --- | --- | --- |
| `useFiles.ts` | TS2304 `formatSize` ×10 | 该函数是 `api.ts` 的既有导出（其它文件一直在用），只是本文件漏导入；在 `./api` 导入列表补齐 `formatSize` |
| `Dialogs.tsx` | TS2304 `setFinished` | `BatchMoveDialog` 里调用了未声明的 setter。按同文件 `DeleteDialog` 的既有口径补 `const [finished, setFinished] = createSignal(false)` 并接 `okDisabled={finished()}`：批量移动部分失败后保留弹层、禁用重复提交 |

## 2. 原则核对

- 不改业务行为：唯一的行为面变化是 `Dialogs.tsx` 的按钮在部分失败后被禁用——这正是原代码 `setFinished(true)` 的意图，与删除弹层一致，不是新逻辑。
- 不用 `any` 逃逸：全部是导入修正 / 类型取值修正 / 缺失 signal 补齐。
- 不删功能：未删除任何调用或字段。
- 单一真源：`RuntimeTab` 仍只在 `data.ts` 定义，未复制到 `types.ts`。

## 3. 验证

- 本地 `tsc` 7.0.2，仅对两个目录做 `--noEmit`（`--ignoreConfig` + 与 `tsconfig.app.json` 同口径选项）：**exit 0**。
- 追加 `--strict` 复核：**exit 0**。
- **未跑**：`pnpm -C web run build`、`tsc -b`、VM 内构建/截图。**构建未验证**，以 verifier 的完整工程构建为准。

## 4. 剩余风险

1. 逐文件 `--noEmit` 不是完整 `tsc -b` 工程图，跨目录类型与生成类型（`vite/client`）的差异可能漏检；最终以 verifier 全量构建为准。
2. `aria-expanded` 改为字符串后运行期渲染为 `"true"` / `"false"`，符合 ARIA 语义；若后续 Solid 类型放宽仍建议保留字符串写法。
3. `BatchMoveDialog` 部分失败后需关闭弹层重开才能重试（与删除弹层一致）；若产品希望可原地重试，应另开任务调整交互。
4. 本次未 commit / push（纪律要求），改动均在工作区未跟踪文件上。
