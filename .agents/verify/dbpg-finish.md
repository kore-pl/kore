# db-postgres 0.7.0 收口验收（task-194b）

> 2026-12-01 · 执行者 `dbpg-finish`（task-194b）· 仓 `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-db-postgres`
> 前一个 owner `dbpg-tableops`（**task-194**）中途失败退出，实现已写完但未提交、未跑全量测试、未打包。本任务**接手收口，不重写**。

## 0. 吸收他人未提交实现（来源声明）

本收口的基线是 **task-194（owner: dbpg-tableops）遗留在工作区的未提交实现**，全部保留并在此基础上审计修复，未推倒重写。

**前 owner 新增的未跟踪文件（9 个，继承来源）**：

| 文件 | 行数（接手时→收口后） | 归属 |
| --- | --- | --- |
| `internal/pgop/tables.go` | 398 → 426 | task-194 新增；本任务修复分页默认值、外键目标、列解析 |
| `internal/pgop/table_types.go` | 340 → 384 | task-194 新增；本任务加 `maxPageNumber`、`decodeColumnInfo`/`parsePgBool` |
| `internal/pgop/client_tables.go` | 170 → 189 | task-194 新增；本任务修复 DDL 跨库 |
| `internal/pgop/sqlparams.go` | 161 → 194 | task-194 新增；本任务修复 `affected` 计数与零参数 `EXECUTE` |
| `internal/pgop/indexddl.go` | 74 → 74 | task-194 新增；本任务改 DDL 调用签名（带 database） |
| `internal/pgop/slowlog_tables.go` | 140 → 173 | task-194 新增；本任务修复时长单位换算 |
| `internal/pgop/identifiers_table.go` | 116 → 116 | task-194 新增（未改动） |
| `internal/pgop/explain.go` | 58 → 58 | task-194 新增（未改动） |
| `internal/pgop/tableops_test.go` | 292 → 484 | task-194 新增；本任务改分页断言并补 7 组回归 |

**前 owner 已修改的受跟踪文件（11 个，继承来源）**：`info.json`、`manifest.json`、`CHANGELOG.md`、`README.md`、`methods_test.go`、`internal/pgop/{call.go,call_test.go,capability_test.go,types.go}`、`tests/boundary/helper_test.go`、`tests/fault/inject_test.go`。

**本任务新增**：`tests/e2e/tableops_e2e_test.go`（318 行，真机 E2E）、本验收文档。

**关键点（诚实口径）**：info.json 的新方法清单、README 的方法表、CHANGELOG 的 0.7.0 条目、`businessVerb` 的 12 个动词、三处测试替身签名，**都是 task-194 的产出**，本任务只做增量修复与补测，不动其主体设计。

## 1. 质量审计结论

审计在**真实 PostgreSQL 16 容器**上做实机复现（`kore-pg-tableops-e2e`，`postgres:16`，非 mock 推断），确认 **7 处真实缺陷**，全部已修并逐条补回归。前 owner 的实现**框架正确、防线齐全**（标识符白名单 + `quoteIdentifier` 双防线、`$n` 参数化、系统 schema 禁写、两级确认、显式 schema），缺陷集中在**执行面接线与结果解码**。

| # | 缺陷 | 真实证据 | 影响 |
| --- | --- | --- | --- |
| 1 | `createIndex`/`dropIndex` 固定连 `defaultDatabase`(postgres) | `docker psql -d postgres -c 'CREATE INDEX ... ON "public"."orders"'` → `ERROR: relation "public.orders" does not exist` | 对任何业务库建/删索引 100% 失败；若同名表恰在 postgres 库则**打错库** |
| 2 | 三种行写 `affected` 恒为 0 | `psql --csv` 对无 `RETURNING` 的 DML 不产生输出行（实测空输出），旧码读 `RowCount` | 用户以为「没改到任何行」，实际已提交 |
| 3 | 全 `is_null` 的 INSERT 生成 `EXECUTE kore_stmt()` | `EXECUTE kore_stmt();` → `ERROR: syntax error at or near ")"` | 整行 NULL 插入直接失败 |
| 4 | `describeTable.columns` 恒为空 | E2E STEP2 实跑返回 `"columns":[]`；psql 把 boolean 渲染成 `t`/`f`，`Nullable bool` 反序列化失败后被 `continue` 静默吞掉 | 表结构页无列信息，且**无任何报错** |
| 5 | `describeTable` 外键目标错取本表 | 实测 `ord2_cid_fkey` 返回 `foreign_table=ord2`（本表），应为 `customers` | 外键关系图全错，指向自己 |
| 6 | `slowlogConfig.current_ms` 丢单位 | 实测 `current_setting` 回显 `2min`/`1h`，旧码 `Sscanf` 得 2/1 | 前端显示的慢查询阈值差 60000 倍 |
| 7 | `tableRows` 的 `page`/`page_size` 默认值从未生效 | `normalizePage` 里 `_ = defaultSize` 是死代码；按 README 省略分页即报 `page 需在 1 到 100000 之间` | 文档承诺的默认分页不存在 |

**前 owner 实现中无需修改、审计通过的部分**：标识符白名单（`^[a-zA-Z0-9_]{1,63}$`）、`quoteIdentifier`/`quoteLiteral` 双防线、`where`/`order` 结构化拒绝裸 SQL、系统 schema（`pg_catalog`/`information_schema`/`pg_*`）禁写、写操作 `system:admin` + `confirm` + `audit_note`、DDL 额外 `confirm_text`、`explain` 只读前缀守卫（复用 `ValidateReadOnlySQL`）、多 schema 显式支持、slowlog 不可用空态提示。

## 2. 修了什么

| 缺陷 | 修法 | 落点 |
| --- | --- | --- |
| 1 | `Executor.CreateIndex/DropIndex` 增加 `database` 形参，`callCreateIndex/callDropIndex` 传入 `db`，执行面 `runStdin(instance, database, ...)`；并补「DDL 必须显式 schema」守卫 | `types.go`、`indexddl.go`、`client_tables.go` |
| 2 | 新增 `buildAffectedSQL`/`execCountedDML`/`decodeAffected`：`WITH __kore_dml AS (<dml> RETURNING 1) SELECT count(*)::bigint AS affected FROM __kore_dml` | `sqlparams.go`、`tables.go` |
| 3 | `executeStmt(params)`：零参数输出 `EXECUTE kore_stmt`（不带括号） | `sqlparams.go` |
| 4 | SQL 侧 `(c.is_nullable='YES')::text`，Go 侧 `decodeColumnInfo`+`parsePgBool` 显式收 `t/f/true/false/1/0`；**解析失败返回 E_INTERNAL 而非静默跳过** | `tables.go`、`table_types.go` |
| 5 | `foreign_schema`/`foreign_table` 改用被引用表别名 `fns`/`fcl`（原为本表 `ns`/`cl`） | `tables.go` |
| 6 | 重写 `parseDurationSetting`，按 PG 时间单位表（`ms/s/min/h/d`…）换算；未知单位返回 false | `slowlog_tables.go` |
| 7 | `normalizePage`：`page==0→1`、`pageSize==0→defaultSize`，仅真正越界拒绝（与 db-mysql 同口径） | `tables.go`、`table_types.go` |

## 3. 方法清单（31 个，与 info.json 完全一致）

`config.get` · `config.set` · `instances` · `databases` · `query` · `exec` · `status` · `slowlog` · `createDatabase` · `dropDatabase` · `createUser` · `dropUser` · `grant` · `changePassword` · `backup` · `restore` · `backupList` · `backupDelete` · `backupDownload` · **`tables`** · **`tableRows`** · **`insertRow`** · **`updateRow`** · **`deleteRow`** · **`describeTable`** · **`indexes`** · **`createIndex`** · **`dropIndex`** · **`explain`** · **`slowlogConfig`** · **`slowlogEntries`**

加粗为 0.7.0 新增 12 个。`method_capabilities` 31 条全覆盖（18 条 `system:admin`、13 条 `system:read`），`businessVerb` 覆盖全部 29 个业务动词（`config.get/set` 由 main 包分发，与 db-mysql 一致，非遗漏）。

## 4. E2E（真实 docker postgres:16）

容器 `kore-pg-tableops-e2e`（`postgres:16`，`-p 16099:5432`），临时库 `kore_tableops_e2e`，全链路真跑通过：

```
KORE_PG_E2E=1 KORE_PG_DOCKER_CONTAINER=kore-pg-tableops-e2e KORE_PG_E2E_PORT=16099 \
  go test -timeout 300s -v ./tests/e2e -run TestRealTableOps   → PASS (1.79s)
```

实测响应摘录（非编造，均来自 t.Logf 真实回包）：

- `tables` → `count:2`，列出 `public.orders` / `public.customers`
- `describeTable` → **5 列全出**（`id/name/amount/note/customer_id`，`nullable` 正确 true/false），外键 `orders_customer_id_fkey → foreign_table:"customers"`
- `insertRow` → `affected:1, committed:true`（修前恒 0）
- `tableRows` → `count:3`（全表命中数）`row_count:2`（当页）；page=2 → `row_count:1, count:3`
- `tableRows` where `name=alice` → `count:1`
- `updateRow` → `affected:1`，回读 `name:"renamed"` 已落库
- `createIndex` → `indexes` 出现 `idx_orders_name ... USING btree (name)`（同库，非跨库）
- `explain(analyze)` → 真实计划 `Seq Scan on orders ... Rows Removed by Filter: 3`，`count:8`
- `dropIndex` → 回读索引只剩 `orders_pkey`
- `deleteRow` → `affected:1`
- 导出 `query` → `row_count:2`（插 3 删 1），`note:null` NULL 语义保留

## 5. 退出码与门禁

全部在任务指定隔离环境 `GOWORK=off GOCACHE=/tmp/gocache-pgf GOTMPDIR=/tmp/gotmp-pgf`：

| 命令 | 退出码 |
| --- | --- |
| `go build ./...` | 0 |
| `go test ./...` | 0（6 包全 ok） |
| `go vet ./...` | 0 |
| `gofmt -l .` | 0（无输出） |
| `go test ./tests/fault/...`（默认） | 0 |
| `KORE_REAL_FAULT=1 go test ./tests/fault/...`（真跑） | 0（12 项全 PASS，**0 skip**） |
| `go test ./tests/e2e -run TestRealTableOps`（真机） | 0 |

**变异验证**（证明回归测试不是空转）：临时回退缺陷 3、5 的修复后，`TestZeroParamExecuteSyntax` 与 `TestDescribeTableForeignKeyTarget` **均变红**；还原后全绿。

## 6. 打包

`make dist` 连跑两次，sha256 完全一致（位级可复现）：

```
9833e84547d4b0a7bfe2bd4fd4b84ea481412692bcabc418e2adcb1aa25f2c1f  db-postgres-0.7.0.tar.gz
```

包内：`info.json`（version 0.7.0、size_bytes 1739750、methods 31、method_capabilities 31）、`bin/db-postgres`、`SHA256SUMS`。`sed -i` 无；`sha256sum -c` 在 `dist/` 内校验 **OK**。

## 7. 版本与文档

- `info.json` / `manifest.json`：`0.6.1 → 0.7.0`（新增能力，minor，符合语义化版本）。
- `CHANGELOG.md`：0.7.0 条目补「收口前 owner 未提交实现的 7 处真实缺陷」逐条说明 + E2E/fault 说明。
- `README.md`：方法表新增 12 个方法、发布产物版本号改 0.7.0。
- `CONTRIBUTING.md`：产物名与 tag 示例同步 0.7.0（清理版本残留）。

## 8. 残余风险

1. **E2E 默认 skip**：`tests/e2e` 需 `KORE_PG_E2E=1` + 运行中的容器；CI 未内置该容器时这部分不执行（与既有 `postgres_e2e_test.go`/`backup_e2e_test.go` 同口径）。
2. **`tableRows` 的 count 依赖窗口函数**：超大表上 `count(*) OVER()` 会全量扫描，成本高于独立 COUNT；当前上限 `page_size ≤ 100`、`tableRows` 无超时外的保护。建议后续对大表加「count 可选」开关。
3. **`slowlogEntries` 依赖 `pg_stat_statements`**：未装扩展时返回 `available:false` 空态（有 hint），不报错——这是设计选择，但前端需正确渲染空态。
4. **索引 DDL 无并发选项**：未提供 `CONCURRENTLY`，大表建索引会持锁阻塞写入。
5. **`page` 上限 100000**：对应 offset 最大约 200 万行，深翻页仍会慢。
6. **未在真实多 schema 命名空间做隔离测试**：多 schema 支持已通过 SQL 断言验证（`n.nspname = 'shop'` 透传），但未在真机验证跨 schema 同名表。
7. **前 owner 产物未逐行复核**：`explain.go` 与 `identifiers_table.go` 本任务未改动（审计通过但未做逐字符级独立重写）。

## 9. 提交

| 仓 | 分支 | commit sha | 说明 |
| --- | --- | --- | --- |
| `kore-plugin-db-postgres` | `develop` | **`03bc06c1c6655e978937e51c0ba547c593434d40`** | 22 文件 / +2655 −13；含 task-194 遗留实现 + 7 处修复 + E2E |
| `kore` | `main` | **`8a925e7`** | 本验收文档（1 文件 / +134） |

- 提交者标识：`[agent:dbpg-finish]`（两仓均带 `-s` DCO 签名）。
- 插件仓提交后 `git status` 干净；`git diff` 仅含本仓。
- 未 push、未 amend、未 `git add .`；两仓均用精确路径提交，未夹带他人改动
  （`kore` 仓当时另有 `web/firewall.js` / `web/redis.js` 等他人未提交改动，未被带入）。
- 提交后从干净树复跑：`go build` / `go test` / `go vet` / `gofmt` 全绿，`make dist` 第三次仍为同一 sha。
