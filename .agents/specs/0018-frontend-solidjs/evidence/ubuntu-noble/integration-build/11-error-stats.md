> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 证据文件，结论以正文为准
# tsc 错误分组统计（共 272 条，48 个文件）

## 按错误码

| 错误码 | 条数 |
| --- | ---: |
| TS7006 | 110 |
| TS2554 | 86 |
| TS2322 | 28 |
| TS2304 | 11 |
| TS2305 | 7 |
| TS2769 | 5 |
| TS2345 | 5 |
| TS2551 | 4 |
| TS2307 | 3 |
| TS2531 | 3 |
| TS2339 | 3 |
| TS2745 | 2 |
| TS17001 | 2 |
| TS2367 | 2 |
| TS2532 | 1 |

## 按「共享文件 / views 目录」

- 共享文件（Shell/App/registry/components/i18n/api/store/styles 等）：**0 条**
- `src/views/**`：**272 条**，分布在 23 个视图目录

| 目录 | 条数 | 文件数 |
| --- | ---: | ---: |
| src/views/redis | 86 | 1 |
| src/views/db-tables | 53 | 2 |
| src/views/db | 49 | 9 |
| src/views/slowquery | 23 | 1 |
| src/views/files | 11 | 2 |
| src/views/runtimes | 8 | 8 |
| src/views/integrity | 5 | 2 |
| src/views/ssl | 4 | 1 |
| src/views/alert-rules | 3 | 1 |
| src/views/container | 3 | 2 |
| src/views/discover | 3 | 1 |
| src/views/log-alerts | 3 | 1 |
| src/views/sites | 3 | 2 |
| src/views/store | 3 | 2 |
| src/views/appdeploy | 2 | 2 |
| src/views/batch | 2 | 2 |
| src/views/fault-drill | 2 | 1 |
| src/views/logs | 2 | 2 |
| src/views/monitor | 2 | 2 |
| src/views/terminal | 2 | 1 |
| src/views/disk-analysis | 1 | 1 |
| src/views/migrate | 1 | 1 |
| src/views/process | 1 | 1 |

## Top 20 高频错误模式

| # | 模式 | 条数 | 典型位置 |
| ---: | --- | ---: | --- |
| 1 | TS7006 参数 's' 隐式 any | 97 | src/views/db-tables/useTables.ts:205 |
| 2 | TS2554 Expected 1 arguments, but got 2. | 86 | src/views/redis/useRedis.ts:394 |
| 3 | TS2322 属性 "aria-pressed" 类型不兼容 | 13 | src/views/appdeploy/TemplatesPanel.tsx:55 |
| 4 | TS2304 Cannot find name 'formatSize' | 10 | src/views/files/useFiles.ts:469 |
| 5 | TS2305 "./types" 无导出成员 RuntimeTab | 7 | src/views/runtimes/controller.ts:16 |
| 6 | TS2769 No overload matches this call | 5 | src/views/alert-rules/index.tsx:229 |
| 7 | TS2322 属性 "aria-expanded" 类型不兼容 | 5 | src/views/db/ExecPanel.tsx:157 |
| 8 | TS2322 属性 "aria-busy" 类型不兼容 | 4 | src/views/appdeploy/ProgressBar.tsx:8 |
| 9 | TS2551 Property 'steps' does not exist on type 'DeployRecord'. Did you mean 'sites'? | 4 | src/views/ssl/DeployPanel.tsx:49 |
| 10 | TS2307 Cannot find module 'solid-js/store' | 3 | src/views/db-tables/useTables.ts:4 |
| 11 | TS7006 参数 'item' 隐式 any | 3 | src/views/db-tables/useTables.ts:547 |
| 12 | TS2531 Object is possibly 'null' | 3 | src/views/discover/CatalogPanel.tsx:222 |
| 13 | TS2745 This JSX tag's 'children' prop expects type 'never' which requires multiple children, but only a sin | 2 | src/views/alert-rules/index.tsx:229 |
| 14 | TS2345 Argument of type 'string | boolean' is not assignable to parameter of type 'string'. | 2 | src/views/container/EngineTab.tsx:147 |
| 15 | TS7006 参数 'filter' 隐式 any | 2 | src/views/db-tables/useTables.ts:471 |
| 16 | TS7006 参数 'i' 隐式 any | 2 | src/views/db-tables/useTables.ts:547 |
| 17 | TS2345 Argument of type 'string | undefined' is not assignable to parameter of type 'string'. | 2 | src/views/db/AutoBanner.tsx:104 |
| 18 | TS17001 JSX elements cannot have multiple attributes with the same name. | 2 | src/views/disk-analysis/DiskRing.tsx:99 |
| 19 | TS2322 属性 string | undefined 类型不兼容 | 2 | src/views/fault-drill/index.tsx:106 |
| 20 | TS2367 This comparison appears to be unintentional because the types '2 | 3 | 4' and '1' have no overlap. | 2 | src/views/monitor/history.tsx:455 |
