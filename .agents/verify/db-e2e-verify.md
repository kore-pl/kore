# 数据库能力补齐 · 独立真机验证（[agent:db-e2e-verify]）

> 角色：独立 verifier（只读验证 + 起隔离实例）。**未修改任何产品代码**，只提交本报告。
> 时间：2026-12-01（Asia/Shanghai）。验证对象：`kore-plugin-db-postgres` 0.7.0（`03bc06c`）、`kore-plugin-db-mysql` 0.7.0（**未提交**）、主壳 `web/db.js`（`9628a3e`）。
> 结论口径：**不看报告，只看亲手跑出来的返回值。**

---

## 0. 方法与证据链

| 项 | 值 |
| --- | --- |
| PG 容器 | `docker run -d --name kore-verify-pg -p 15998:5432 -e POSTGRES_PASSWORD=… postgres:16`（`PostgreSQL 16.16`） |
| 插件二进制 | 从干净工作树 `go build`（`git status --porcelain` = 0 行，HEAD=`03bc06c`） |
| 驱动方式 | 自己实现 kore.plugin.v1 帧协议客户端（4 字节大端长度 + JSON），走真实 UDS → `kore.hello` 握手 → 逐方法调用。**不经过**仓库的 e2e 测试文件，避免复用被测方的断言逻辑 |
| 执行通道 | 本机**没有 `psql`**，插件自动回退 `docker exec psql`——顺带验证了降级通道 |
| 前端实例 | 隔离 `kored`（`127.0.0.1:48449`，config/state/run/log 全在 `/home/pt/.kore-verify-db/fe`），未碰 8787 与 `.kore-local*` |
| 前端驱动 | Playwright（缓存内 chromium-1248，未装新依赖）+ mock `/api/v1/invoke/db-postgres/*` 桩数据 |
| 清理 | `docker rm -f kore-verify-pg` 完成；kored 已退出（端口监听数 0，8787 仍在）；临时目录在收尾时删除 |

---

## 1. PostgreSQL 链路逐步骤真实返回值

全部为**原始响应**摘录（`RESULT:` 行即插件真实返回）。

### 1.1 建库

```json
METHOD: db-postgres.createDatabase  {"instance":"default","name":"verify_biz"}
RESULT: {"created":true,"name":"verify_biz"}
```

### 1.2 createTable（走 exec DDL，两级确认）

```json
{"instance":"default","database":"verify_biz","sql":"CREATE TABLE orders (id int PRIMARY KEY, name text NOT NULL, amount numeric, note text, customer_id int REFERENCES customers(id))","confirm":true,"confirm_text":"CREATE TABLE"}
RESULT: {"instance":"default","kind":"ddl","executed":true,"columns":[],"rows":[],"row_count":0}
```

### 1.3 tables

```json
RESULT: {"instance":"default","database":"verify_biz","schema":"public",
 "tables":[{"schema":"public","name":"customers","type":"table","size_bytes":16384,"row_estimate":-1},
           {"schema":"public","name":"orders","type":"table","size_bytes":16384,"row_estimate":-1}],
 "count":2,"truncated":false}
```

### 1.4 insertRow —— ✅ affected=1（非恒 0）

```json
"values":[{"column":"id","value":"1"},{"column":"name","value":"o'brien"},{"column":"amount","value":"10.5"},{"column":"note","is_null":true}]
RESULT: {"instance":"default","database":"verify_biz","schema":"public","table":"orders",
         "operation":"insert","affected":1,"committed":true,"audit_note":"verify insert first row"}
```

另插 `2/alice`、`3/bob` 两行，均 `affected=1`。

### 1.5 tableRows —— ✅ count 与分页正确、内容对

```json
page=1&page_size=2 → RESULT: {"columns":["id","name","amount","note","customer_id","__kore_count"],
 "rows":[{"amount":10.5,"customer_id":null,"id":1,"name":"o'brien","note":null},
         {"amount":20,"customer_id":null,"id":2,"name":"alice","note":null}],
 "count":3,"page":1,"page_size":2,"row_count":2,"truncated":false}

page=2&page_size=2 → RESULT: {"rows":[{"amount":30,"customer_id":null,"id":3,"name":"bob","note":null}],
 "count":3,"page":2,"page_size":2,"row_count":1}

where name='alice' → RESULT: {"rows":[{"id":2,"name":"alice",…}],"count":1,"page_size":20,"row_count":1}
```

- `count=3` 是**全表命中数**，不是当页行数；分页切片正确；`o'brien` 单引号经参数化写入后原样读回（未被截断/转义错）。

### 1.6 updateRow —— ✅ 回读值已改

```json
{"values":[{"column":"name","value":"renamed"}],"primary_key":"id","key_value":"2",…}
RESULT: {"operation":"update","affected":1,"committed":true}
回读 where id=2 → RESULT: {"rows":[{"id":2,"name":"renamed","amount":20,…}],"count":1}
```

### 1.7 describeTable —— ✅ columns 非空、外键指向正确表

```json
RESULT: {"table":"orders",
 "columns":[{"name":"id","data_type":"integer","nullable":false,"ordinal_position":1},
            {"name":"name","data_type":"text","nullable":false,"ordinal_position":2},
            {"name":"amount","data_type":"numeric","nullable":true,"ordinal_position":3},
            {"name":"note","data_type":"text","nullable":true,"ordinal_position":4},
            {"name":"customer_id","data_type":"integer","nullable":true,"ordinal_position":5}],
 "constraints":[{"name":"orders_customer_id_fkey","type":"f","columns":"customer_id",
                 "foreign_schema":"public","foreign_table":"customers","foreign_columns":"id"},
                {"name":"orders_pkey","type":"p","columns":"id"}]}
```

外键 `orders.customer_id → public.customers.id` 指向正确。

### 1.8 createIndex —— ⚠️ **DDL 已生效，但响应是空帧**

```json
"confirm":true,"confirm_text":"CREATE INDEX" → RESULT: null
```

**原始响应字节（逐字节抓取，不是解析后的 null）：**

```json
{"type":"response","id":"i2","req_id":"r2"}
```

即 **`result` 与 `error` 两个字段都被省略** —— 不是"返回了 null"，是调用方拿不到任何结果。

### 1.9 indexes —— ✅ 能查到，且确实建在业务库

```json
RESULT: {"indexes":[
  {"schema":"public","table":"orders","name":"idx_orders_name","unique":false,"primary":false,
   "method":"btree","columns":"name",
   "definition":"CREATE INDEX idx_orders_name ON public.orders USING btree (name)"},
  {"schema":"public","table":"orders","name":"orders_pkey","unique":true,"primary":false,
   "method":"btree","columns":"id",
   "definition":"CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)"}],"count":2}
```

- 索引建在 **`verify_biz` 业务库**（跨库会直接 `relation does not exist`），`definition` 里 `ON public.orders` 可证。
- ⚠️ **`orders_pkey` 的 `primary` 字段为 `false`**，而 PG 目录真值是主键：

```sql
-- docker exec psql 直查，不经插件自证
SELECT i.indisprimary, c.relname FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname='t_pkey';
--> t | t_pkey
```

### 1.10 explain —— ✅ 真实计划含 Seq Scan

```json
{"sql":"SELECT id, name FROM orders WHERE name = 'alice'","analyze":true}
RESULT: {"plan":["Seq Scan on orders  (cost=0.00..1.04 rows=1 width=36) (actual time=0.005..0.005 rows=0 loops=1)",
                 "  Filter: (name = 'alice'::text)",
                 "  Rows Removed by Filter: 3",
                 "  Buffers: shared hit=1",
                 "Planning:","  Buffers: shared hit=81 read=1",
                 "Planning Time: 0.286 ms","Execution Time: 0.020 ms"],
         "analyze":true,"count":8}
```

真实 `Seq Scan` + `actual time` + `Planning Time`——不是伪造文本。

### 1.11 dropIndex —— ⚠️ 同样空帧，但删除已生效

```json
"confirm_text":"DROP INDEX" → RESULT: null
原始字节：{"type":"response","id":"i3","req_id":"r3"}
回读 indexes → {"indexes":[{"name":"orders_pkey",…}],"count":1}   // idx_orders_name 已消失
```

### 1.12 deleteRow —— ✅ affected=1 且行真的没了

```json
{"primary_key":"id","key_value":"3",…} → RESULT: {"operation":"delete","affected":1,"committed":true}
```

### 1.13 导出/查询 + NULL 语义 —— ✅ 保留

```json
{"sql":"SELECT id, name, amount, note FROM orders ORDER BY id"}
RESULT: {"columns":["id","name","amount","note"],
 "rows":[{"id":1,"name":"o'brien","amount":10.5,"note":null},
         {"id":2,"name":"renamed","amount":20,"note":null}],
 "row_count":2,"truncated":false}
```

NULL / 空串区分（专门造 `a=''`、`b=NULL` 两列对比）：

```json
{"sql":"SELECT id, a, b, c FROM nt ORDER BY id"}
RESULT: {"rows":[{"id":1,"a":"","b":null,"c":"x"},
                 {"id":2,"a":"q\"uote,comma","b":"plain","c":null}]}
```

→ `""` 与 `null` **可区分**；含引号/逗号值原样返回。insertRow 用 `is_null:true` 写入后回读仍为 `null`、`value:""` 写入后回读为 `""`：

```json
insertRow {"column":"a","is_null":true},{"column":"b","value":""} → affected=1
回读 → {"id":3,"a":null,"b":""}
```

### 1.14 slowlogConfig / slowlogEntries —— ✅ 可读可写、不可用时给可读提示

```json
写入 {"min_duration_ms":250,"confirm":true,"confirm_text":"ALTER DATABASE","audit_note":"set slowlog"}
RESULT: {"available":true,"setting":"250ms","unit":"ms","current_ms":250,"changed":true,"audit_note":"set slowlog"}
回读 → {"available":true,"setting":"250ms","current_ms":250,"changed":false}
缺 confirm 负例 → {"code":"E_INVALID","message":"写操作不可撤销：请传 confirm=true 并填写 audit_note 说明操作原因"}
```

扩展未装时 `slowlogEntries`：

```json
RESULT: {"available":false,"entries":[],"count":0,
 "hint":"数据来自 pg_stat_statements：需 CREATE EXTENSION pg_stat_statements 且在 shared_preload_libraries 中预加载后重启实例…当前探测失败：relation \"pg_stat_statements\" does not exist"}
```

→ 不可用时不静默空白、不伪造数据，给出可执行下一步。

### 1.15 实例探测

```json
RESULT: {"instances":[{"name":"default","host":"127.0.0.1","port":15998,"reachable":true,
 "version":"PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on x86_64-pc-linux-gnu…",
 "error":"","credential_source":"plugin_config"}],"count":1}
```

---

## 2. 发现的缺陷（含根因实证）

### 2.1 P1：`createIndex` / `dropIndex` 返回空帧 —— 调用方拿不到任何结果

**现象**：真实响应为 `{"type":"response","id":"i2","req_id":"r2"}`，无 `result` 无 `error`。DDL 本身已落库（indexes 可查到、删除后消失），但调用方无法区分"成功"与"未执行"。

**根因（读码 + 单点复现确证）**：`Client.CreateIndex` / `Client.DropIndex` 返回 `error` 接口，但内部返回的是 `*OpError`。成功时 `(*OpError)(nil)` 装进 `error` 接口后 `err != nil` 为 **true**（类型化 nil）。`callCreateIndex` / `callDropIndex` 用 `if err := …; err != nil` 判断，于是把成功当失败进入 `classify(err)`；`classify` 开头 `if err == nil || isNilError(err) { return nil }` 把类型化 nil 判为 nil，返回 `(nil, nil)` → 空帧。

同仓其它写方法（`callExec` / `callInsertRow` / `grant` / `changePassword` / backup 系列）**都**用 `!isNilError(err)`，只有这两个索引方法是 `err != nil`：

```
internal/pgop/indexddl.go:42  if err := exec.CreateIndex(...); err != nil {   ← 缺陷
internal/pgop/indexddl.go:67  if err := exec.DropIndex(...);  err != nil {   ← 缺陷
internal/pgop/admin.go:61     if !isNilError(err) {                            ← 正确
internal/pgop/admin.go:195    if err := exec.Grant(...); !isNilError(err) {     ← 正确
```

**反向证明**：把副本（**非仓库文件**，`/home/pt/.kore-verify-db/pgfix-src`）这两处改成 `!isNilError(err)` 重新构建，同一驱动、同一容器，响应立刻变成：

```json
{"type":"response","id":"i2","req_id":"r2","result":{"instance":"default","database":"vi3","schema":"public","name":"idx_t3_name","operation":"create_index","executed":true,"audit_note":"probe"}}
{"type":"response","id":"i3","req_id":"r3","result":{…,"operation":"drop_index","executed":true,…}}
```

→ 行为差异由该两处判断导致，不是驱动写法问题。

**文档一致性**：`README.md:36-37` 明确承诺返回 `{operation, executed, audit_note?}`。实测空帧 → **文档与实现不一致**。

### 2.2 P2：`indexes` 的 `primary` 字段恒为 false

**根因**：`internal/pgop/tables.go:380` 用 `strings.Contains(strings.ToUpper(indexdef), "PRIMARY KEY")` 判断主键。但 PG 的 `pg_indexes.indexdef` 里主键索引写作 `CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)`，**从不包含字符串 "PRIMARY KEY"**，因此恒为 false。正确来源是 `pg_index.indisprimary`（实测 `t`）。

**影响**：前端/用户无法区分主键索引与普通唯一索引；主键列会被误认为普通唯一索引。

### 2.3 P3（契约一致性，非用户可见）：表操作方法强制 `instance`

即使只配置了一个 `default` 实例，`tables`/`tableRows`/`insertRow`/`updateRow`/`deleteRow`/`describeTable`/`indexes`/`createIndex`/`dropIndex`/`explain`/`slowlogConfig`/`slowlogEntries`/`exec` 全部要求显式 `instance`，缺省直接 `E_INVALID：请填写必填参数 instance`。而 backup 路径的 `resolveInstance` 允许缺省并回落 default。

- **不构成用户可见缺陷**：`web/db.js` 每次调用都带 `instance: S.selected`（`db.js:731/1097/1255/1337/1352/1386`），前端链路不受影响。
- 但同一插件内两套策略不一致，脚本/第三方 SDK 直接调用时容易踩坑。建议统一为 `resolveInstance` 语义。

---

## 3. MySQL 情况

**未验证，因未提交。**

`kore-plugin-db-mysql` HEAD 仍是 `b5870c2`，0.7.0 的全部改动都在**工作树未提交**状态（`manifest.json`/`info.json` 已写 `0.7.0`，但 `internal/mysqlop/tableops.go`、`tableschema.go`、`client_tableops.go`、`tests/e2e/tableops_e2e_test.go` 均为未跟踪/已修改）：

```
 M internal/mysqlop/call.go, types.go, capability_test.go …
?? internal/mysqlop/tableops.go, tableschema.go, client_tableops.go, tableops_test.go
?? tests/e2e/tableops_e2e_test.go
```

按验收口径"未提交则跳过并注明"——**跳过**。容器 `kore-dbm-tableops-test`（13307）与 `kore-dbm-e2e` 仍在运行，属他人环境，**未触碰**。

---

## 4. 前端验证（隔离实例 + 真实浏览器）

隔离 `kored`（`127.0.0.1:48449`，`web/dist` 与源码同尺寸 92335B）、登录态 cookie 注入、`/api/v1/invoke/db-postgres/*` 桩数据、真实 chromium 点击。

**结果：22/22 断言通过，0 失败，0 未捕获 JS 异常。**

| # | 断言 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | 多标签数量 ≥3 | PASS | `count=3` |
| 2 | 库容量显示可读大小 | PASS | `postgres 7.7 MB`、`verify_biz 16.0 KB` |
| 3 | `size_bytes=-1` 显示「不支持」不冒充 0 | PASS | `tiny 不支持` |
| 4 | 第三行库名真实渲染 | PASS | `tiny` 在列表内 |
| 5 | 执行后渲染结果行 | PASS | `rows=2` |
| 6 | 历史按钮计数增加 | PASS | `查询历史（1）` |
| 7 | 历史列表记录本次 SQL | PASS | `SELECT id,name,note,blank FROM t · 2026/12/1 21:45:35` |
| 8 | 切回标签1 保留自己的 SQL | PASS | textarea = `SELECT id,name,note,blank FROM t` |
| 9 | 标签1 结果显示自己的行 | PASS | `1 o'brien NULL`、`2 comma,here ok x` |
| 10 | 标签1 不显示标签2 的结果 | PASS | 无 `second_tab_row` |
| 11 | 存在 CSV 导出按钮 | PASS | `count=1` |
| 12 | CSV 前 3 字节是 UTF-8 BOM | PASS | `ef bb bf` |
| 13 | CSV 保留 NULL 字样 | PASS | `1,o'brien,NULL,` |
| 14 | CSV 对含逗号值加引号 | PASS | `2,"comma,here",ok,x` |
| 15 | CSV 对单引号值原样输出 | PASS | `o'brien` |
| 16 | PG 慢查询入口存在（折叠区） | PASS | `details.panel` 含「慢查询分析」 |
| 17 | 展开后渲染慢查询表单 | PASS | `form count=1` |
| 18 | 「分析」按钮可点且未禁用 | PASS | `label=分析` |
| 19 | 结果区给「需启用 pg_stat_statements + 重启」提示 | PASS | 原文：`慢查询统计尚不可用：需启用 pg_stat_statements 扩展并预加载后重启数据库服务。` |
| 20 | 结果区回显后端 hint | PASS | `…需 CREATE EXTENSION pg_stat_statements 且在 shared_preload_libraries 中预加载后重启实例` |
| 21 | 确实发出了 slowlog 请求（不是没调） | PASS | `db-postgres.slowlog {"instance":"default","min_ms":500,"limit":20}` |
| 22 | 无未捕获 JS 异常 | PASS | `none` |

### 4.1 验证过程中两次自我纠错（记录口径，避免误判产品）

1. **初次「容量不支持」FAIL 是我的断言错**：`fmtBytes()` 对负值返回「不支持」，而「容量不支持」只用于 `size_bytes` **缺失**（`null`）。改为分别断言两种语义后通过——**非产品缺陷**。
2. **初次慢查询断言用 `body.innerText` 是弱断言**：全文匹配会命中页面上别处的 `pg_stat_statements` 字样（如折叠区说明段），实际当时**根本没发 slowlog 请求**（我把分区标题「慢查询分析」当按钮点了）。改为展开 `details` → 点表单内 `.btn-primary` → 断言 `.db-slow-hint` 精确文案 + 断言请求确实发出，才真正闭环。**这说明弱断言会给出假阳性，已替换。**

### 4.2 前端未覆盖项

`web/db.js` 只调用 `query`/`exec`/`databases`/`instances`/`status`/`slowlog` 等方法面，**未调用** `tables`/`tableRows`/`insertRow`/`updateRow`/`deleteRow`/`describeTable`/`indexes`/`createIndex`/`dropIndex`/`explain` 这批 0.7.0 新表操作方法（全仓 `grep` 零命中）。

→ **能力在插件层可用，但主壳前端没有表数据浏览/编辑/索引管理/执行计划界面**。用户当前只能通过 SQL 控制台间接使用。

---

## 5. 汇总：真的可用 / 形态不到位 / 失败与跳过

### 5.1 ✅ 真机证据可用（PG）

| 能力 | 证据要点 |
| --- | --- |
| `createDatabase` / `dropDatabase` | `{"created":true}` / `{"dropped":true}`，库真实存在与消失 |
| `tables` | 2 张表 + `size_bytes=16384` + 类型 |
| `insertRow` | `affected=1`（非恒 0），`o'brien` 参数化原样落库 |
| `tableRows` | `count=3` 全表命中 + 分页切片正确 + where 过滤 + 内容逐字对 |
| `updateRow` | `affected=1` + 回读 `renamed` |
| `deleteRow` | `affected=1` + 行真实消失 |
| `describeTable` | 5 列 + 外键 `customer_id → public.customers.id` |
| `explain` | 真实 `Seq Scan` + `actual time` + `Planning Time` |
| `slowlogConfig` | 写入 `250ms` 真实生效并可回读；缺 confirm 被 `E_INVALID` 拒绝 |
| `slowlogEntries` | 扩展缺失时 `available:false` + 可执行 hint，不伪造 |
| NULL 语义 | `""` 与 `null` 严格区分，导出保留 |

### 5.2 ⚠️ 方法存在但形态不到位

| 项 | 问题 |
| --- | --- |
| `createIndex` / `dropIndex` | **返回空帧**（无 result 无 error），DDL 实际生效但调用方无法确认。README 承诺 `{operation,executed}` 与实现不符 |
| `indexes` | `primary` 字段恒 false，主键索引被当普通唯一索引 |
| 表操作能力的前端形态 | 0.7.0 新增 10 个表操作方法**前端零调用**，无表浏览/行编辑/索引管理/执行计划 UI |
| `instance` 参数策略 | 表操作方法强制必填、backup 路径允许缺省，同插件两套语义 |

### 5.3 ⏭️ 跳过

| 项 | 原因 |
| --- | --- |
| MySQL 全链路 | 0.7.0 **未提交**（改动全在工作树）|

### 5.4 未验证（能力边界声明）

- `createDatabase` 的 `owner` 分支、`createUser`/`grant`/`changePassword` 权限矩阵——本轮未逐项跑（不在本次验收链路内）。
- `backup`/`restore` 在 0.7.0 下的回归——本轮未跑。
- 前端未覆盖真实后端（用 mock 桩），因此"后端返回空帧时前端如何表现"未在真机链路中验证：`createIndex` 空帧的**用户可见后果**目前只在插件层被观测到，因为前端根本不调用它。

---

## 6. 一句话结论

**PostgreSQL 的日常管理链路（建库→建表→增删改查→结构描述→执行计划→慢查询配置→NULL 语义导出）在真机上真的可用，17 项有原始返回值为证；但 `createIndex`/`dropIndex` 因类型化 nil 缺陷返回空帧、`indexes.primary` 恒为 false 两处需修，且这批表操作能力在主壳前端尚无界面入口——MySQL 0.7.0 因未提交未验证。**

---

## 7. 建议修复（供实现方，非本 verifier 执行）

1. `internal/pgop/indexddl.go:42` 与 `:67`：`err != nil` → `!isNilError(err)`（与 `admin.go` 同口径）。
2. `internal/pgop/tables.go:380`：`primary` 改为查 `pg_index.indisprimary`（或 join `pg_constraint contype='p'`），不要从 `indexdef` 文本推断。
3. 统一表操作方法 `instance` 语义为 `resolveInstance`（缺省回落 default）。
4. 补一条回归断言：`createIndex` 响应必须含 `result.operation == "create_index"`——**注意**：现有 `tests/e2e/tableops_e2e_test.go` 对 createIndex/dropIndex 只做 `mustOK`（不校验 result 内容），所以这个空帧缺陷**没有被现有 e2e 覆盖到**，这正是本轮独立验证的价值所在。

---

## 8. 环境清理与零侵入

| 项 | 状态 |
| --- | --- |
| `docker rm -f kore-verify-pg` | ✅ 已删除，`docker ps -a \| grep kore-verify` 为空 |
| 隔离 kored（48449） | ✅ 已退出，端口监听数 0 |
| 主实例 8787 | ✅ 全程未触碰，仍在监听 |
| `.kore-local*` | ✅ 未读未写 |
| 仓库产品代码 | ✅ 零改动（`kore` 仅 `web/ssl.js` 为他人先前在途改动；`kore-plugin-db-postgres` 完全干净）|
| 缺陷复现用的副本 | 在 `/home/pt/.kore-verify-db/pgfix-src`（仓库外临时目录），已随临时目录清理 |
