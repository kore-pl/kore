# db-postgres 0.7.1 · 三缺陷收口与发版证据（[agent:dbpg-fix2b]）

> 角色：收口 agent。承接 [agent:dbpg-fix2] 中断时**留在工作区未提交**的实现，复核 + 补回归 + 反证 + 真机验证 + 发版。
> 时间：2026-12-01（Asia/Shanghai）。验证对象：`kore-plugin-db-postgres`，基线 HEAD `03bc06c`（0.7.0）→ 本轮提交 0.7.1。
> 缺陷原始取证：[db-e2e-verify.md](./db-e2e-verify.md)（[agent:db-e2e-verify]，独立 verifier）。

---

## 0. 吸收前 owner 未提交实现（口径声明）

**本轮不是重写，是收口。** 接手时工作区状态（未提交）：

```
 M internal/pgop/exec.go
 M internal/pgop/indexddl.go
 M internal/pgop/tableops_test.go
 M internal/pgop/tables.go
 M tests/e2e/tableops_e2e_test.go
?? internal/pgop/indexregress_test.go
```

逐行复核结论：前 owner（[agent:dbpg-fix2]）的**产品代码改动已正确覆盖三条缺陷的三处根因**，无遗漏、无方向性错误，故**原样吸收**，不推翻重写：

| 缺陷 | 前 owner 改动 | 复核结论 |
| --- | --- | --- |
| P1 空帧 | `indexddl.go:46` / `:72` 改 `!isNilError(err)` | ✅ 与同仓 `admin.go:61/195`、`callExec` 同口径 |
| P2 primary 恒 false | `tables.go` 改 JOIN `pg_index`/`pg_class` 取 `indisunique`/`indisprimary` | ✅ 彻底移除 indexdef 文本推断；`unique` 同步改用目录真值 |
| P3 instance 两套语义 | `tables.go` 两处 + `exec.go` 一处改 `resolveInstance` | ✅ 覆盖表操作读写路径与 exec；`findInstance` 保留给 metadata 方法（`instances`/`databases`/`status`/`slowlog`/`query`/admin 系列），符合「只有需要选目标的写/读才回落」边界 |

本轮**在原实现之上补齐**的部分（前 owner 做到一半就断了）：

1. **`internal/pgop/indexregress_test.go`（新增回归断言）** — 前 owner 已写但未验证跑通，本轮复核并跑绿（5 组用例）。
2. **`tests/e2e/tableops_e2e_test.go` 断言强化** — 前 owner 已加 `assertIndexChange`/`decodeIndexes`/`assertIndexFlags`/STEP11，本轮**真机跑通并做反证**。
3. **`internal/pgop/tableops_test.go` 的 `TestTableOpsRegistered` 判据调整** — 前 owner 改过，本轮确认其不放松判据（见 §5.4 说明）。
4. **版本 bump + CHANGELOG + README/CONTRIBUTING + dist** — 前 owner 完全未做，本轮补齐。
5. **fault 默认 + 真跑、全量 E2E 4/4** — 前 owner 中断在 e2e，本轮全部跑完。

---

## 1. 环境

| 项 | 值 |
| --- | --- |
| Go 构建隔离 | `GOWORK=off GOCACHE=/tmp/gocache-pgf3 GOTMPDIR=/tmp/gotmp-pgf3` |
| 临时目录 | `mkdir -p /tmp/gotmp-pgf3` |
| PostgreSQL | `docker run -d --name kore-pg-test -p 15432:5432 -e POSTGRES_PASSWORD=*** postgres:16` → `PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1)` |
| 本机 psql | **无**（插件自动回退 `docker exec psql`，顺带验证降级通道） |
| 前端/kored | 全程未触碰（本次为插件层收口） |

---

## 2. 三缺陷修复证据（代码 + 单元 + 真机）

### 2.1 P1：`createIndex`/`dropIndex` 空帧

**根因链（复核确认）**：`Client.CreateIndex` 成功返回 `(*OpError)(nil)` → 装进 `error` 接口后 `err != nil` 为 **true**（类型化 nil）→ 旧 `indexddl.go:42/67` 走失败分支 → `classify(err)` 开头 `if err == nil || isNilError(err) { return nil }` 判成 nil → `(nil, nil)` → 协议层省略 `result` 与 `error` 两字段。

**修复**：

```go
// internal/pgop/indexddl.go:46
if err := exec.CreateIndex(ic, db, schema, p.Table, p.Name, p.Columns, p.Unique, method); !isNilError(err) {
// internal/pgop/indexddl.go:72
if err := exec.DropIndex(ic, db, schema, p.Name); !isNilError(err) {
```

**真机修复后原始响应**（STEP6 / STEP8）：

```json
STEP6 createIndex → {"instance":"default","database":"kore_tableops_e2e","schema":"public","name":"idx_orders_name","operation":"create_index","executed":true,"audit_note":"r194 e2e 建索引"}

STEP8 dropIndex  → {"instance":"default","database":"kore_tableops_e2e","schema":"public","name":"idx_orders_name","operation":"drop_index","executed":true,"audit_note":"r194 e2e 删索引"}
```

对比 verifier 修前原始帧（逐字节）：`{"type":"response","id":"i2","req_id":"r2"}` —— 已消除。

### 2.2 P2：`indexes.primary` 恒 false

**修复**：SQL 从 `pg_indexes.indexdef` 文本改为目录 JOIN：

```sql
SELECT n.nspname::text AS schema, t.relname::text AS table, c.relname::text AS name,
       i.indisunique::text AS is_unique, i.indisprimary::text AS is_primary,
       COALESCE(pg_get_indexdef(c.oid), '')::text AS definition
FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
```

`::text` 取 `t`/`f` 后由 `parsePgBool` 显式解析，**解析失败返回 `E_INTERNAL` 而不是静默当 false**（与 `describeTable` 同口径）。

**真机修复后原始响应**（STEP6b）—— 两种真值同时出现：

```json
{"instance":"default","database":"kore_tableops_e2e","schema":"public","table":"orders","indexes":[
 {"schema":"public","table":"orders","name":"idx_orders_name","unique":false,"primary":false,"method":"btree","columns":"name","definition":"CREATE INDEX idx_orders_name ON public.orders USING btree (name)"},
 {"schema":"public","table":"orders","name":"orders_pkey","unique":true,"primary":true,"method":"btree","columns":"id","definition":"CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)"}],"count":2}
```

- `orders_pkey` → `primary:true`（主键）✅ 修前为 `false`
- `idx_orders_name` → `primary:false`（普通索引）✅ 两种真值都有用例
- STEP8b（dropIndex 后回读）：`orders_pkey` 仍 `unique:true, primary:true`，普通索引已消失。

### 2.3 P3：instance 语义统一

**修复**：`normalizeReadTarget` / `normalizeWriteTarget` / `callExec` 由 `findInstance` → `resolveInstance`（显式名 → `default` → 唯一实例 → 多实例才要求显式）。

**真机原始响应**（STEP11，省略 `instance`）：

```json
{"instance":"default","database":"kore_tableops_e2e","schema":"public","table":"orders","indexes":[
 {"schema":"public","table":"orders","name":"orders_pkey","unique":true,"primary":true,"method":"btree","columns":"id","definition":"CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)"}],"count":1}
```

→ 省略 instance 成功，且**回显 `instance:"default"`**（证明落到的是 default，不是碰巧连上唯一实例）。

**语义不放松的负例**（单测 `TestTableOpsInstanceDefaultsToDefault` 覆盖）：多实例无 default 仍 `E_INVALID`；未知实例名仍 `E_NOTFOUND`。

---

## 3. 反证：回退修复后断言必须变红

**方法**：把修复文件 `git checkout HEAD --` 回退到 0.7.0 原版，跑断言，再还原（sha256 校验）。

### 3.1 R1 — 单元级：回退 `indexddl.go`

```
=== RUN   TestIndexDDLTypedNilReturnsResult
--- FAIL: TestIndexDDLTypedNilReturnsResult (0.00s)
    indexregress_test.go:53: createIndex 返回空帧（无 result）：这正是 r195 的缺陷
FAIL	github.com/pengtang1024/kore-plugin-db-postgres/internal/pgop	0.006s
R1_UNIT_RC=1
```

### 3.2 R2 — 单元级：回退 `tables.go`（P2）

```
--- FAIL: TestIndexesPrimaryFromCatalog (0.00s)
    indexregress_test.go:128: orders_pkey primary/unique=false/true，期望 true/true（主键索引）:
    {"indexes":[{"name":"orders_pkey","unique":true,"primary":false,...},{"name":"idx_orders_name","unique":false,"primary":false,...}]}
R2_RC=1
```

→ 旧实现给出 `primary:false`，与 r195 真机现象逐字一致。

### 3.3 R3 — 单元级：回退 `exec.go`+`tables.go`（P3）

```
--- FAIL: TestTableOpsInstanceDefaultsToDefault (0.00s)
    indexregress_test.go:172: db-postgres.tables 省略 instance 应回落 default，实际错误: E_INVALID: 请填写必填参数 instance（要操作的数据库连接名称）
R3_RC=1
```

### 3.4 R4 — **真机 E2E 级**：只回退 `indexddl.go`，起真实容器跑 `TestRealTableOps`

```
tableops_e2e_test.go:216: STEP6 db-postgres.createIndex →
tableops_e2e_test.go:217: STEP6 createIndex result 返回空帧（无 result）——调用方无法区分成功与未执行
--- FAIL: TestRealTableOps (1.57s)
R4_E2E_RC=1
```

→ 这是我们最需要的那一条：**修复回退后，真机上 STEP6 的 result 真的是空的**，断言捕捉到了；修复还原后同一用例 PASS（§4.1）。断言不是空转。

### 3.5 还原后复核

```
sha256(indexddl.go)   = 513fdffbe70dac480c4f68f7b873f652e82893514d283a5fe29f3487809c8af6
sha256(tables.go)     = f58bc31d25ef2834f8d36b14d5fba929c5e834e0a40893ac96a80093fb82bb6a
sha256(exec.go)       = b4c4f5bfc575c460076d8056ccb81d0ddabf866e9644cffce31cea66901754a6
```

还原后 `go test ./...` 全绿（§5.1）。反证用的文件备份放在 `.git/pgf3-backup/`，**收尾已删除**，不留在工作区。

---

## 4. 真机 E2E 原始响应

### 4.1 `TestRealTableOps`（0.7.1 表操作全链路）— PASS

命令：

```bash
GOWORK=off GOCACHE=/tmp/gocache-pgf3 GOTMPDIR=/tmp/gotmp-pgf3 \
KORE_PG_E2E=1 KORE_PG_DOCKER_CONTAINER=kore-pg-test \
go test -timeout 600s -count=1 -v ./tests/e2e
```

关键步骤原始响应（摘录，全文见测试日志）：

```json
STEP0 config.set → {"saved":true,"applied":true,"restart_required":false,"warnings":[]}
STEP1 tables → {"instance":"default","database":"kore_tableops_e2e","schema":"public","tables":[{"schema":"public","name":"customers","type":"table","size_bytes":8192,"row_estimate":-1},{"schema":"public","name":"orders","type":"table","size_bytes":16384,"row_estimate":-1}],"count":2,"truncated":false}
STEP2 describeTable → {"columns":[{"name":"id","data_type":"integer","nullable":false,"ordinal_position":1},…],"constraints":[{"name":"orders_customer_id_fkey","type":"f","columns":"customer_id","foreign_schema":"public","foreign_table":"customers","foreign_columns":"id"},{"name":"orders_pkey","type":"p","columns":"id"}]}
STEP3 insertRow → {"operation":"insert","affected":1,"committed":true,"audit_note":"r194 e2e 插入首行"}
STEP4 tableRows → {"columns":["id","name","amount","note","customer_id","__kore_count"],"rows":[{"amount":10.5,"customer_id":null,"id":1,"name":"o'brien","note":null},{"amount":20,"customer_id":null,"id":2,"name":"alice","note":null}],"count":3,"page":1,"page_size":2,"row_count":2,"truncated":false}
STEP4b tableRows page=2 → {"rows":[{"amount":30,"customer_id":null,"id":3,"name":"bob","note":null}],"count":3,"page":2,"page_size":2,"row_count":1}
STEP4c tableRows where → {"rows":[{"amount":20,"customer_id":null,"id":2,"name":"alice","note":null}],"count":1,"page_size":20,"row_count":1}
STEP5 updateRow → {"operation":"update","affected":1,"committed":true,"audit_note":"r194 e2e 改名"}
STEP5b 回读 → {"rows":[{"amount":20,"customer_id":null,"id":2,"name":"renamed","note":null}],"count":1}
STEP6 createIndex → {"instance":"default","database":"kore_tableops_e2e","schema":"public","name":"idx_orders_name","operation":"create_index","executed":true,"audit_note":"r194 e2e 建索引"}
STEP6b indexes → {"indexes":[{"name":"idx_orders_name","unique":false,"primary":false,"method":"btree","columns":"name","definition":"CREATE INDEX idx_orders_name ON public.orders USING btree (name)"},{"name":"orders_pkey","unique":true,"primary":true,"method":"btree","columns":"id","definition":"CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)"}],"count":2}
STEP7 explain → {"plan":["Seq Scan on orders  (cost=0.00..1.04 rows=1 width=36) (actual time=0.005..0.005 rows=0 loops=1)","  Filter: (name = 'alice'::text)","  Rows Removed by Filter: 3","  Buffers: shared hit=1","Planning:","  Buffers: shared hit=81 read=1","Planning Time: 0.193 ms","Execution Time: 0.027 ms"],"analyze":true,"count":8}
STEP8 dropIndex → {"instance":"default","database":"kore_tableops_e2e","schema":"public","name":"idx_orders_name","operation":"drop_index","executed":true,"audit_note":"r194 e2e 删索引"}
STEP8b 回读索引 → {"indexes":[{"name":"orders_pkey","unique":true,"primary":true,"method":"btree","columns":"id",…}],"count":1}
STEP9 deleteRow → {"operation":"delete","affected":1,"committed":true,"audit_note":"r194 e2e 删行"}
STEP10 query（导出） → {"columns":["id","name","amount","note"],"rows":[{"id":1,"name":"o'brien","amount":10.5,"note":null},{"id":2,"name":"renamed","amount":20,"note":null}],"row_count":2,"truncated":false}
STEP11 indexes 省略 instance → {"instance":"default","database":"kore_tableops_e2e","schema":"public","table":"orders","indexes":[{"name":"orders_pkey","unique":true,"primary":true,…}],"count":1}
```

### 4.2 全量 E2E — 4/4 PASS

```
=== RUN   TestRealBackupRestore
--- PASS: TestRealBackupRestore (1.20s)
=== RUN   TestRealPostgres
--- PASS: TestRealPostgres (1.03s)
=== RUN   TestRealPostgresBusinessDb
--- PASS: TestRealPostgresBusinessDb (0.86s)
=== RUN   TestRealTableOps
--- PASS: TestRealTableOps (1.73s)
PASS
ok  	github.com/pengtang1024/kore-plugin-db-postgres/tests/e2e	4.824s
E2E_ALL_RC=0
```

> 过程记录（避免误判产品）：第一次跑全量 E2E 时 3 个用例 FAIL，原因是**环境**——`e2ePort` 常量固定 15432，而我当时起的容器发布在 16099，插件 `instances` 明确回报
> `容器 kore-pg-fix2b 内部的 PostgreSQL 只监听 5432（宿主机发布端口 5432→16099）：请把实例端口改成该发布端口`。
> 按提示起 `kore-pg-test`（15432）后 4/4 全绿。**非代码缺陷，是环境端口不匹配**。

### 4.3 fault 套件

默认（未开门控）——7 PASS + 5 门控 SKIP（SKIP 不算通过，见 `real_fault_helper_test.go` 口径）：

```
--- PASS: TestKill9 / TestTimeout / TestBinaryExists / TestDiskFullFault / TestCgroupLimitFault / TestKillFault / TestTimeoutFault
--- SKIP: TestRealCgroupOOMPsqlReadableFailure / TestRealCgroupOOMPgDumpReadableFailure / TestRealContainerStopReadableFailure / TestRealENOSPCNoHalfWrite / TestRealKill9RunnerReadableFailure
ok  	.../tests/fault	2.016s
FAULT_DEFAULT_RC=0
```

`KORE_REAL_FAULT=1` 真跑 —— **12/12 PASS，0 SKIP**：

```
--- PASS: TestRealCgroupOOMPsqlReadableFailure (0.06s)
--- PASS: TestRealCgroupOOMPgDumpReadableFailure (0.07s)
--- PASS: TestRealContainerStopReadableFailure (1.71s)
--- PASS: TestRealENOSPCNoHalfWrite (0.02s)
--- PASS: TestRealKill9RunnerReadableFailure (0.00s)
ok  	.../tests/fault	3.879s
FAULT_REAL_RC=0
```

---

## 5. 退出码总表（全部 exit 0）

| # | 命令 | 退出码 |
| --- | --- | --- |
| 1 | `go build ./...` | **0** |
| 2 | `gofmt -l .`（无输出） | **0** |
| 3 | `go vet ./...` | **0** |
| 4 | `go test -timeout 200s -count=1 ./...`（全 6 包） | **0** |
| 5 | `make check`（gofmt → vet → test → race） | **0** |
| 6 | `go test -race ./tests/boundary/...`（make check 内含） | **0** |
| 7 | E2E 全量 `KORE_PG_E2E=1` | **0** |
| 8 | fault 默认 `go test ./tests/fault` | **0** |
| 9 | fault 真跑 `KORE_REAL_FAULT=1` | **0** |
| 10 | `make dist`（第 1 轮 / 第 2 轮） | **0 / 0** |

### 5.1 全量单测输出

```
ok  	.../kore-plugin-db-postgres	0.036s
ok  	.../internal/pgop	0.012s
ok  	.../internal/plugincfg	0.011s
ok  	.../tests/boundary	0.006s
ok  	.../tests/e2e	0.003s
ok  	.../tests/fault	2.015s
TEST_RC=0
```

### 5.2 `make check` 原文

```
gofmt: clean
GOWORK=off go vet ./...
GOWORK=off go test -timeout 200s ./...
ok  ...（6 包全 ok）
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
ok  	.../tests/boundary	1.026s
CHECK_RC=0
```

### 5.3 反证段退出码（**预期非 0**，证明断言有效）

| 反证 | 回退对象 | 退出码 |
| --- | --- | --- |
| R1 单元 P1 | `internal/pgop/indexddl.go` | **1**（预期红） |
| R2 单元 P2 | `internal/pgop/tables.go` | **1**（预期红） |
| R3 单元 P3 | `internal/pgop/tables.go` + `exec.go` | **1**（预期红） |
| R4 真机 E2E P1 | `internal/pgop/indexddl.go` | **1**（预期红） |

### 5.4 一处判据调整的说明（不放松）

`TestTableOpsRegistered` 原判据是「空参数 `{}` 必报错」，在 P3 修复后 `tables`/`indexes` 这类只带可选参数的方法 `{}` 已是**合法调用**，该判据失效。调整为：先校验 `businessVerb(method)` 注册成功，再要求调用**不返回 `E_NOTFOUND`**。判据未放松——未注册的方法依然会在这里被抓到（`businessVerb` 返回 `!ok` 直接 Fatal）。

---

## 6. 版本与发版产物

| 项 | 值 |
| --- | --- |
| 版本变更 | `0.7.0` → **`0.7.1`**（patch：纯缺陷修复，无新增能力） |
| `info.json` | `"version": "0.7.1"`，`size_bytes: 1740160`（dist 回填） |
| `manifest.json` | `"version": "0.7.1"`（`id/version/protocol/requires_kore/capabilities` 与 info.json 一致，Makefile 内置校验通过） |
| `README.md:160` / `CONTRIBUTING.md:29,46,47` | 版本引用同步 0.7.1 |
| `CHANGELOG.md` | 新增 0.7.1 段（三缺陷 + 回归 + 反证 + 验证） |

**dist 两打同 sha（位级可复现）**：

```
第 1 轮: dist/db-postgres-0.7.1.tar.gz sha256=59172c2dca6fd9f7334ee1a2fd92801e3315efe35cc672ce107efb9795cb80c3 size_bytes=1740160 实际=1740162
第 2 轮: dist/db-postgres-0.7.1.tar.gz sha256=59172c2dca6fd9f7334ee1a2fd92801e3315efe35cc672ce107efb9795cb80c3 size_bytes=1740160 实际=1740162
SAME_SHA=YES
```

| 产物 | 值 |
| --- | --- |
| `dist/db-postgres-0.7.1.tar.gz` sha256 | **`59172c2dca6fd9f7334ee1a2fd92801e3315efe35cc672ce107efb9795cb80c3`** |
| 字节数 | **1740162** |
| 包内 `size_bytes` | 1740160（|实际 − 声明| = 2，在 Makefile 的 ≤2 收口口径内） |
| `.sha256` 文件 | 与上述 sha 逐字一致 |

> `bin/` 与 `dist/` 均在 `.gitignore` 内（`git ls-files dist bin` 为空），**不入库**，符合本仓「HEAD==tag」约定。

---

## 7. commit sha

| 仓 | commit | 内容 |
| --- | --- | --- |
| `kore-plugin-db-postgres` | `COMMIT_SHA_PLACEHOLDER_DBPG` | `fix(db-postgres): 0.7.1 修 createIndex/dropIndex 空帧、indexes.primary 恒 false、instance 语义不统一` |
| `kore` | `COMMIT_SHA_PLACEHOLDER_KORE` | `docs(verify): db-postgres 0.7.1 三缺陷收口证据（agent:dbpg-fix2b）` |

提交口径：`git add` **精确到文件**（未用 `git add .`）；未 amend、未 push、未打 tag；`kore` 仓只提交本文件，**未触碰其它 agent 在途改动**（`Makefile`/`docs/*`/`web/*` 等保持原状）。

---

## 8. 残余与能力边界（明示，不藏）

1. **MySQL 侧未验证**：`kore-plugin-db-mysql` 0.7.0 的全部改动仍在工作树未提交（verifier 已注明「未提交则跳过」），本轮**未触碰**其容器（`kore-dbm-tableops-test` / `kore-dbm-e2e` 仍在跑，属他人环境）。同类缺陷是否存在于 MySQL 侧**未知**。
2. **前端零调用**：`web/db.js` 仍未调用 `tables`/`tableRows`/`insertRow`/…/`createIndex`/`dropIndex`/`explain` 这批方法（verifier §4.2 已取证）。本轮修的是插件层契约，**主壳 UI 仍无表浏览/行编辑/索引管理/执行计划入口**——用户当前只能通过 SQL 控制台间接使用。这属于主壳前端的工作，不在本仓写域内。
3. **`instanceName` 边界**：`resolveInstance` 在「多实例且无 default」时要求显式指定；若用户配置了多个实例且没有一个叫 `default`，省略 instance 仍会 `E_INVALID`——这是**有意保留**的语义（避免歧义选错库），不是缺陷。
4. **`indexes.primary` 的 `::text` 依赖**：走 psql `--csv` 输出，布尔以 `t`/`f` 呈现；若未来换执行通道（如原生驱动）需复核 `parsePgBool` 的输入形态。当前实现对此有显式报错兜底，不会静默错。
5. **未打 tag / 未 push**：按本轮任务口径「不 push / 不 amend」，仅本地提交。release 与三端推送需后续统一发版流程处理。
6. **dist 未入库**：`.gitignore` 排除 `dist/`，产物 sha 记录在本文件；重建需在干净 clone 上 `make dist`（位级可复现已验证两轮同 sha）。

---

## 9. 一句话结论

**前 owner 的三处修复方向正确、已原样吸收；本轮补上了「回退必红」的回归断言并逐条反证（含真机 E2E 级），真机 postgres:16 全量 4/4 与 fault 12/12（真跑）通过，dist 两打同 sha `59172c2d…80c3`，三缺陷在协议层与数据库目录层都已可证伪地修好——残余是 MySQL 侧与主壳前端入口，均明确不在本仓写域内。**
