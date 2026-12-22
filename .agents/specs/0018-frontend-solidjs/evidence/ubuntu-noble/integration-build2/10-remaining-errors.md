> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 证据文件，结论以正文为准
# 剩余错误原文与归类（快照 2026-12-22T23:44:47+08:00）

## 类型检查（tsc -b）

0 条 TS 错误（TSC_EXIT=0，见 05b-tsc.log）。上轮 272 条已全部清零；integrity/ssl 的 9 条在本快照中也不复现。

## Vite 打包（vite build）

```text
error during build:
  Build failed with 1 error:
  
  [UNRESOLVED_IMPORT] Could not resolve './integrity.css' in src/views/integrity/index.tsx
      ╭─[ src/views/integrity/index.tsx:24:8 ]
      │
   24 │ import "./integrity.css";
      │        ────────┬────────  
      │                ╰────────── Module not found.
      │ 
      │ Help: 'src/views/integrity/index.tsx' is imported by the following path:
      │         - src/views/integrity/index.tsx
      │         - src/views/registry.tsx
      │         - src/Shell.tsx
      │         - src/App.tsx
      │         - src/main.tsx
      │         - index.html
  ────╯
  
      at aggregateBindingErrorsIntoJsError (file:///home/kore/kore/web/node_modules/.pnpm/rolldown@1.5.1/node_modules/rolldown/dist/shared/error-CU4ae_tH.mjs:142:18)
      at unwrapBindingResult (file:///home/kore/kore/web/node_modules/.pnpm/rolldown@1.5.1/node_modules/rolldown/dist/shared/error-CU4ae_tH.mjs:110:128)
      at #build (file:///home/kore/kore/web/node_modules/.pnpm/rolldown@1.5.1/node_modules/rolldown/dist/shared/rolldown-B338efnl.mjs:120:26)
      at async buildEnvironment (file:///home/kore/kore/web/node_modules/.pnpm/vite@8.4.4_@types+node@26.6.12/node_modules/vite/dist/node/chunks/node.js:35605:66)
      at async Object.build (file:///home/kore/kore/web/node_modules/.pnpm/vite@8.4.4_@types+node@26.6.12/node_modules/vite/dist/node/chunks/node.js:36045:19)
      at async Object.buildApp (file:///home/kore/kore/web/node_modules/.pnpm/vite@8.4.4_@types+node@26.6.12/node_modules/vite/dist/node/chunks/node.js:36042:153)
      at async CAC.<anonymous> (file:///home/kore/kore/web/node_modules/.pnpm/vite@8.4.4_@types+node@26.6.12/node_modules/vite/dist/node/cli.js:1045:3) {
    errors: [Getter/Setter]
  }
```

| 文件 | 位置 | 错误 | 归类 |
| --- | --- | --- | --- |
| `web/src/views/integrity/index.tsx` | :41（vite 报 24:8，为转换后行号） | `[UNRESOLVED_IMPORT] Could not resolve .\/integrity.css` | **新错误**：TS 阶段不可见（`*.css` 由 vite/client 声明兜底），Vite 阶段才暴露；该文件在快照中不存在 |
