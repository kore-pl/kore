# views-db · 数据库 / 表数据 / 慢查询三视图迁移为 SolidJS（ADR-0080 阶段1）

> 状态: 已实现，**构建未验证**（按任务约定由 verifier 统一验证）· 里程碑: M5 · 归属: implementer（agent 名 `view-db`）· 日期: 2026-12-22
> 任务: tree=tree-55511702ab6ffe3f · tasks=views-batch3
> 写域: `web/src/views/db/**`、`web/src/views/db-tables/**`、`web/src/views/slowquery/**`（另按任务要求交付本报告）；未改 registry.tsx / Shell.tsx / App.tsx / 其它 views / components / i18n / api/client.ts / store / styles / Makefile / scripts / 旧 `web/*.js`
> 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[0018 conventions](./conventions.md)、[0018 inventory](./inventory.md)、[DESIGN-SYSTEM](../../../docs/DESIGN-SYSTEM.md)、旧实现 `web/db.js`（1534 行）、`web/db-l2.js`（837）、`web/db-tables.js`（1383）、`web/db-mysql.js`（300）、`web/db-postgres.js`（305）、`web/slow-query.js`（560）

## 1. 结论

三个视图已从占位 stub 替换为完整 SolidJS 实现（`index.tsx` 默认导出），共 30 个源文件 / 约 8900 行：

- **数据库（`db`）**：MySQL / PostgreSQL 连接类型切换、连接实例卡与状态统计、库列表、SQL 多标签控制台（历史 / CSV / JSON 导出）、表结构浏览、慢查询分析、SQL 写入两级确认、用户与授权、连接设置表单、库管理（建库 / 删库 / 导出 / 导入 / PG 备份 / 恢复 / 备份文件）。
- **表数据（`db-tables`）**：连接 → 库 → 表三级选择；数据 tab（筛选 / 排序 / 分页 / 行增删改）、结构 tab（列 / 索引 / 外键 / 建索引 / 删索引）、执行计划 tab（MySQL 表格计划 / PG 文本计划）。
- **慢查询（`slowquery`）**：跨 MySQL / PostgreSQL 连接多选聚合，时间范围 / TopN / 阈值 / 指标排序、启发式优化建议、只读 EXPLAIN、CSV 导出。

数据面全部按插件 Go 源码的真实方法名与参数形状接线（§4）；**方法名没有 `db.action.*` / `db.list` / `db.tables` 这种内核级命名空间**——任务卡里的那几个是举例，真实契约是 `db-mysql.<verb>` 与 `db-postgres.<verb>`，逐项见 §4。

**构建未验证**：本卡未跑 `pnpm -C web run build`（`tsc -b` + `vite build`）与 `make frontend`，也未做浏览器 E2E / G-28 双端截图；详见 §6。

## 2. 文件清单

### 2.1 `web/src/views/db/`（数据库）

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `index.tsx` | 134 | 默认导出 `DbView`：页头 / 类型切换 / 插件空态 / 各面板装配 / 卸载清理 |
| `types.ts` | 406 | 两域契约类型（实例、库、查询、状态、慢查询、表、describeTable、索引、explain、config、备份）+ 归一类型；文件头列契约来源 |
| `api.ts` | 304 | invoke 封装、插件可用性、错误 → 白话「怎么办」、格式化、库 / 表 / 慢查询行归一、标识符白名单 |
| `useDb.ts` | 713 | 视图控制器（store）：类型切换、实例 / 状态 / 库 / 表 / 结构 / 慢查询加载、配置弹窗、卸载守卫 |
| `useSqlConsole.ts` | 233 | SQL 控制台：三标签、每引擎查询历史（localStorage）、执行、CSV / JSON 导出、结果清理 |
| `structure.ts` | 114 | MySQL / PG describeTable + indexes → 统一列 / 索引 / 外键 |
| `ConnectionConfig.tsx` | 277 | 按 `config.get` schema 渲染连接设置，`config.set` 保存；敏感字段 `***` 表示不修改 |
| `AutoBanner.tsx` | 186 | 连接横幅：已连接信息 / 本机自动检测 / 一键连接（预填 host·port·user）/ 未运行 / 空态 |
| `InstancesPanel.tsx` | 186 | 连接实例卡（可达性双通道）+ 连接状态统计（两域指标不同） |
| `DatabasesPanel.tsx` | 434 | 库列表（容量排序）+ 新建 / 删除 / 导出 / 导入弹窗 + PG 备份入口 |
| `PgBackup.tsx` | 572 | PostgreSQL 备份、恢复、备份文件（列表 / 分块下载 / 删除 / 恢复） |
| `SqlConsole.tsx` | 190 | 控制台 UI：标签 / 历史 / 输入 / 执行导出 / 结果表 |
| `TableStructurePanel.tsx` | 204 | 表名 chips + 列 / 索引 / 外键只读浏览 |
| `SlowQueryPanel.tsx` | 209 | 库 / 阈值 / 条数 → slowlog 表格（按总耗时排序，PG 扩展未就绪空态） |
| `ExecPanel.tsx` | 276 | SQL 写入：预设、读写分类、确认框 + DDL 确认短语、结果与错误 |
| `UsersPanel.tsx` | 500 | 账号列表 + 新建用户 / 授权 / 改密 / 删除（手输名称确认） |
| `db.css` | 271 | 本目录样式：`.dbv-*` 前缀，只走 `--kore-*` 令牌，640 / 1024 断点 |

### 2.2 `web/src/views/db-tables/`（表数据）

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `index.tsx` | 286 | 默认导出 `DbTablesView`：类型切换、连接 / 库选择、表列表、详情三 tab |
| `types.ts` | 186 | 两域表操作契约类型（describeTable / tableRows / 行值 / 计划） |
| `api.ts` | 315 | invoke、插件可用性、错误提示、结构归一（列 / 索引 / 主键 / 外键 / 控件类型） |
| `useTables.ts` | 852 | 控制器：连接 / 库 / 表 / 行分页 / 筛选 / 排序 / 行 CRUD / 索引 / 计划 |
| `RowsTab.tsx` | 459 | 数据 tab：筛选、可排序表格、分页、行表单、删除确认（手输 DELETE） |
| `StructureTab.tsx` | 274 | 结构 tab：列 / 索引 / 外键、建索引、删索引（手输 DROP INDEX） |
| `PlanTab.tsx` | 116 | 执行计划 tab：SQL 输入、ANALYZE（仅 PG）、计划展示 |
| `db-tables.css` | 145 | `.dbx-*` / `.kdbx-*` 样式；窄屏数据表卡片化（`td::before` 读 `data-label`） |

### 2.3 `web/src/views/slowquery/`（慢查询）

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `index.tsx` | 302 | 默认导出 `SlowQueryView`：无连接空态、工具栏、失败清单、排序表格、计划面板 |
| `types.ts` | 99 | 慢查询契约类型与归一类型 |
| `data.ts` | 247 | 两域 instances / slowlog / query 调用、归一、时间范围、建议、CSV |
| `useSlowQuery.ts` | 311 | 控制器：连接多选、参数、并发分析、排序 / TopN 派生、计划 |
| `slowquery.css` | 91 | `.sqv-*` 样式 |

三个 `index.tsx` 都保留了约定要求的文件头来源注释（旧模块路径）。

## 3. 功能对照（旧实现 → 新视图）

| 旧功能 | 旧实现 | 新实现 | 说明 |
| --- | --- | --- | --- |
| MySQL / PG 类型切换 | `db.js:switchType` + localStorage `kore.db.type` | `db/useDb.ts`、`db-tables/useTables.ts` | 同一存储键，两个视图共享上次选择 |
| 本机自动检测 + 一键连接 | `db.js:detect/autoBanner` → `discover.services` | `AutoBanner.tsx` + `useDb.detect` | 预填 host / 端口 / 用户并标「已自动填入」，只需密码 |
| 连接实例卡 | `db.js:paintInstances` | `InstancesPanel.tsx` | 可达性用状态点 + 文本双通道；不可达给原因与下一步 |
| 连接状态统计 | `db.js:paintStatus` | `InstancesPanel.StatusPanel` | MySQL 6 项 / PG 6 项，字段按各域真实结果 |
| 库列表 | `db.js:paintDbs` | `DatabasesPanel.tsx` | 容量降序；系统库默认过滤，可勾选纳入；系统库无删除入口 |
| SQL 多标签 / 历史 / 导出 | `db.js` + `db-l2.js` | `SqlConsole.tsx` + `useSqlConsole.ts` | 三标签、每引擎 50 条历史、CSV（BOM）/ JSON |
| 表结构浏览 | `db.js:paintTables/paintStruct`（SHOW FULL COLUMNS / information_schema） | `TableStructurePanel.tsx` | 改用插件 `describeTable` + `indexes` 方法，不再由前端拼 SQL |
| 慢查询分析 | `db.js:paintSlowlog/runSlowlog` | `SlowQueryPanel.tsx` | 阈值 / 条数档位一致；PG `available=false` 给开启步骤 |
| SQL 写入两级确认 | `db-mysql.js` / `db-postgres.js` | `ExecPanel.tsx` | 预设、读写分类、确认框、DDL 确认短语 |
| 用户与授权 | `db-l2.js:mountUsers` | `UsersPanel.tsx` | 列表 / 建用户 / 授权 / 改密 / 删除；口令不回显 |
| 建库 / 删库 / 导出 / 导入 | `db-l2.js` | `DatabasesPanel.tsx` | 删库手输库名；导入导出仅 MySQL（PG 无该方法） |
| PG 备份 / 恢复 / 备份文件 | `db-l2.js:openBackup/openRestore/openBackups` | `PgBackup.tsx` | 分块下载、删除手输文件名、恢复前快照 |
| 连接设置 | `KoreShell.openConfig` | `ConnectionConfig.tsx` | 直接走插件 `config.get` / `config.set` 契约 |
| 表数据浏览 / 行编辑 | `db-tables.js` | `db-tables/RowsTab.tsx` | 筛选、排序、分页、增删改；窄屏表格转卡片（纯 CSS） |
| 结构与索引 | `db-tables.js` | `StructureTab.tsx` | 建索引 / 删索引；删索引手输 `DROP INDEX` |
| 执行计划 | `db-tables.js` | `PlanTab.tsx` | MySQL EXPLAIN 表格 / PG 文本计划；ANALYZE 仅 PG |
| 慢查询看板 | `slow-query.js` | `slowquery/index.tsx` | 多连接聚合、时间范围、TopN、阈值、三指标排序、建议、EXPLAIN、CSV |

## 4. 契约引用（Go 真源，逐项核对）

方法一律为完整限定名 `<plugin-id>.<verb>`，经 `POST /api/v1/invoke/<plugin-id>/<plugin-id>.<verb>` 调用（`kore/internal/core/httpapi/handlers_invoke.go` 的 `validateMethod` / `methodPattern`）。

### 4.1 数据库（`db`）

| 方法 | 使用处 | 参数 / 结果要点 |
| --- | --- | --- |
| `db-mysql` / `db-postgres`.instances | 实例卡、慢查询 | `{}` → `{instances:[{name,host,port,reachable,version,error,credential_source}],count,hint?}`（PG 有 hint） |
| `.status` | 状态统计 | `{instance}` → MySQL `{version,max_connections,threads_connected,uptime_s,queries,slow_queries}`；PG `{version,connections,databases,uptime_s,cache_hit_ratio,blocks_hit,blocks_read}` |
| `.databases` | 库列表 / 慢查询范围 | `{instance,include_system?}` → MySQL `databases:[string]`；PG `databases:[{name,size_bytes}]` |
| `.query` | 控制台、表结构、用户列表 | MySQL `{instance,sql,limit?}`；PG 另有 `{database}` → `{columns,rows,row_count,truncated}` |
| `.slowlog` | 慢查询面板 | `{instance,schema?,min_ms,limit}` → MySQL digest 字段 / PG pg_stat_statements 字段（`available`、`hint`） |
| `.tables` | 表名列表 | MySQL `{instance,database}` → `[string]`；PG `{instance,database,schema}` → `[{schema,name,type,size_bytes,row_estimate}]` |
| `.describeTable` / `.indexes` | 表结构 | MySQL `{instance,database,table}`；PG 另有 `{schema}` |
| `.exec` | SQL 写入 | `{instance,sql,confirm,confirm_text,database?}` → `{instance,kind,executed,columns,rows,row_count}` |
| `.createDatabase` / `.dropDatabase` | 库管理 | MySQL `{instance,name,charset}` / `{instance,name,confirm}`；PG 另有 `owner` |
| `.createUser` / `.grant` / `.changePassword` / `.dropUser` | 用户与授权 | 形状见 `kore-plugin-db-*/internal/*/types.go`；口令字段只提交不回显 |
| `.export` / `.import` | MySQL 库管理 | `{instance,database,file_path}`（导出另有 `tables?`） |
| `.backup` / `.restore` / `.backupList` / `.backupDelete` / `.backupDownload` | PG 备份 | `backup`：`{instance,database,format,compress,file_path?,tables?,schema_only?}`；`restore`：`{instance,database,file_path,confirm,snapshot?,create_database?}`；下载：`{file_path,offset,limit}` → `{data_base64,next_offset,eof}` |
| `.config.get` / `.config.set` | 连接设置 | `{}` → `{schema:{title,fields[]},values,source}`；`{values}` → `{saved,applied,restart_required,warnings}`（`docs/PLUGIN-CONFIG.md`） |
| `discover.services` | 自动检测 | `{}` → `[{id,name,found,client_version,server_version,version_source,running,port,…}]`（`kore-plugin-discover/internal/probe/types.go`） |
| `GET /api/v1/plugins` | 插件可用性 | `{plugins:[{id,name,version,enabled,state}]}` |

### 4.2 表数据（`db-tables`）

`instances`、`databases`、`tables`、`tableRows`、`describeTable`、`indexes`、`insertRow`、`updateRow`、`deleteRow`、`createIndex`、`dropIndex`、`explain`。

- 行数据：MySQL 值 `{kind,value}`（`null/string/number/bool`），PG 值 `{column,value,is_null}`。
- 行定位：MySQL `primary_key:[{column,op,value}]`；PG `primary_key` + `key_value`。
- 过滤：MySQL `IS NULL` 用 `op="=" + value.kind="null"`；PG 直接 `op="IS NULL"`。
- `createIndex`：MySQL 列 `[{column,sub_part}]` 且 `confirm_text` 恒为 `CREATE INDEX`；PG 列 `[string]`、`method:"btree"`、唯一索引 `confirm_text="CREATE UNIQUE INDEX"`（`kore-plugin-db-postgres/internal/pgop/indexddl.go`）。

### 4.3 慢查询（`slowquery`）

`db-mysql.instances`、`db-postgres.instances`、`db-mysql.slowlog`、`db-postgres.slowlog`、`db-*.query`（只读 `EXPLAIN <SQL>`，PG 带 `database`）。

- MySQL 慢查询字段：`{schema,digest,sql_text,executions,total_ms,avg_ms,max_ms,rows_examined_avg,rows_sent_avg,first_seen,last_seen}`。
- PG 字段：`{schema,digest,query,executions,total_time,mean,max,rows}`；无时间列，时间范围对 PG 不生效（界面已说明）。
- PG `available=false` 是「扩展未就绪」空态，不是错误。

## 5. 设计与可用性

- 复用 `main.css` 的 `.panel` / `.btn` / `.field-input` / `.field-check` / `.chip` / `.muted` / `.mono` 与主题令牌；视图类名带前缀（`.dbv-` / `.dbx-` / `.kdbx-` / `.sqv-`），无硬编码色值。
- 三态齐全：加载用共享 `Loading`，错误用 `ErrorState`（白话 + 怎么办 + 折叠详情），空态用 `EmptyState`（说明 + 可执行动作 / 跳转）。
- 移动端：640px 断点，表单控件 16px 防聚焦放大，按钮 / 下拉 / 复选标签 ≥44px；宽表横向滚动，`db-tables` 数据表在窄屏转为卡片；无整页横向溢出设计。
- 键盘 / 无障碍：SQL 控制台 `Ctrl+Enter` 执行；标签用 `role=tab` + `aria-selected`；类型切换 `aria-pressed`；表格列头 `aria-sort`；危险操作有文字说明与二次确认。
- 无轮询、无定时器；异步回写都带「已卸载 / 已切换连接 / 已切换表」守卫，视图卸载时置 disposed 让在途响应失效（请求本身有 15s / 125s 超时上限）。
- 无新增 npm 依赖：只用 `solid-js`、`@solidjs/web` 与共享组件。

## 6. 未验证项

1. **构建未验证**：未跑 `pnpm -C web run build`（`tsc -b` + `vite build`）、`make frontend`、`bash scripts/frontend-check.sh`；类型与打包由 verifier 在 VM 内验证。
2. **G-28 双端证据未产出**：无浏览器 / VM 环境，未出 1440×900 与 390×844 截图，也未写三问自评；需 verifier 在 VM 内补齐，否则本卡不得记 PASS（G-28 原文）。
3. **VM E2E 未跑**：登录 → 数据库 → 表数据 → 慢查询全路径未在真实 kored 上走通。
4. **真实数据库未实测**：未连接真实 MySQL / PostgreSQL；参数与结果形状是按插件 Go 源码与契约类型逐项核对的，不是实跑结果。
5. **390px 布局只做静态核对**：CSS 断点已写，但未截图确认卡片化、触摸目标与横向滚动。
6. **i18n 新 key 未入表**：视图用 `tt(key, 中文兜底)` 取词，未改 `web/src/i18n/**`；英文表补齐后自动生效，当前英文环境回退中文。
7. **Solid 2.0 读后写语义未运行验证**：控制器在「先写 store 再读新值继续加载」处使用 `flush()`（如切换连接 / 打开表 / 翻页），依赖 Solid 2.0 的 flush 行为；静态核对正确，未实跑。
8. **长操作未实测**：备份分块下载、导出 / 导入、大结果集查询的超时与进度提示只按契约实现。

## 7. 已知差异与后续

- **表结构实现方式变化**：旧 `db.js` 用 `SHOW FULL COLUMNS` / `information_schema` 拼 SQL，新实现改走插件 `describeTable` + `indexes`（0.7.0 起的方法面），前端不再拼任何标识符，安全边界更小。
- **点库行为**：旧版点库会自动执行 `SHOW TABLES`；新实现点库预填 SQL 并通过 `tables` 方法加载表列表，不自动消耗一次查询。
- **连接设置**：旧版复用主壳的通用配置面板；新实现直接按插件自描述的 `config.get` schema 渲染，支持自动预填徽标与「需重启」提示。
- **PG 备份恢复**：按任务范围实现了备份 / 恢复 / 备份文件管理；MySQL 侧保留导出 / 导入。若后续要求备份文件也进表数据视图，需另立卡。
- **i18n**：本批新增的 `db.*` / `dbTables.*` / `slowquery.*` key 目前只在视图里以中文兜底出现；正式入表由 i18n 负责人统一处理（conventions §6）。
