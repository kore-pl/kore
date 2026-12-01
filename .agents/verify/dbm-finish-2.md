# db-mysql 0.7.1 收口 · 真机执行面审计验收（task-193c / dbm-finish-2）

> 执行 agent：`[agent:dbm-finish-2]` · 日期：2026-12-01 · 类型：**收尾 + 真机复现审计**（非重写实现）
> 写域：`kore-plugin-db-mysql/{internal/mysqlop,info.json,manifest.json,CHANGELOG.md,README.md,tests}`、本文件。
> 纪律：未 push、未 amend、未 `git add .`；未放宽任何既有断言（**只增不减**）；未改评分/门禁脚本。

## 0. 结论先行

| 项 | 结果 | 依据 |
| --- | --- | --- |
| 真机审计发现 bug 数 | **8 处**（含 3 处 P0） | §2 逐条列出真机复现命令与修复前后对比 |
| 前两任 owner 实现 | **完整吸收，未重写** | §1 来源清单 |
| `go build` / `vet` / `fmt` / `test` | 全 **exit 0** | §5 |
| `tests/fault` 默认 + `KORE_REAL_FAULT=1` 真跑 | 均 **exit 0** | §5 |
| `tests/boundary` | **exit 0** | §5 |
| 真机 E2E | **MySQL 8.4.13 + MariaDB 11.8.10 双服务端 exit 0** | §4 |
| `make dist` ×2 | 同 sha `228b7c8b21d992b2200e5db788b3356a53af61e11f32f2657f7ca46878a538f9` | §6 |
| 版本 | `0.7.0 → 0.7.1`（真机 bug 修复 = patch） | §6 |
| **旧 0.7.0 dist 作废** | **是**：同 id@version 只允许一个 sha，代码已改 → 0.7.0 包已删除，改发 0.7.1 | §6 |
| 残余风险 | 见 §7（3 项，均不阻塞） | — |

**一句话**：两任 owner 的实现方向正确、单测也绿，但**真机上仍有 8 个执行面 bug**（`describeTable` 遇数字默认值整体崩、零行结果丢列清单、`WHERE col = NULL` 恒空、MariaDB 上 `indexes`/`describeTable` 全挂），本次全部修复并在 MySQL + MariaDB 双服务端真机复验；0.7.0 的 dist 因代码变更作废，改发 0.7.1。

## 1. 吸收的前任未提交实现（来源声明）

本卡**接续而非重写**。进入本卡时 `kore-plugin-db-mysql` HEAD 仍为 `b5870c2`（`[agent:dbm-timeout-cg]`），工作区已有前两任 owner 的未提交改动：

| 来源 | 产出 | 本卡处理 |
| --- | --- | --- |
| **owner 1（dbm-tableops）** | 新增 `internal/mysqlop/{tableops.go,client_tableops.go,tableschema.go,tableops_test.go}`、`tests/e2e/tableops_e2e_test.go`；改 `call.go`（10 方法分发）、`types.go`（Executor 扩接口）、`capability_test.go` | **原样保留**，仅在其上修 bug（§2），不改契约形状 |
| **owner 2（dbm-finish）** | 改 `CHANGELOG/README/info.json/manifest.json`、`tests/boundary/{helper,input,permission}_test.go`、`tests/fault/helper_test.go`；打包 `dist/db-mysql-0.7.0.tar.gz`；就地修了 6 处缺陷（`tables` 强制 table 参数、`kind=null` 丢失、`EXPLAIN` 无条件加前缀、索引 DDL 缺 `confirm_text`、`LIMIT/OFFSET` 字符串绑定 → 1064、`create_sql` 被 `--raw` 截断） | **全部保留**；其 CHANGELOG 记录在 §2 作为「0.7.0 已修」基线，本卡新增 0.7.1 条目 |

**未重写的证据**：`internal/mysqlop/tableops.go`（363 行）、`client_tableops.go`、`tableschema.go` 的方法编排骨架、鉴权/两级确认/标识符白名单/全参数化路径**一行未动**；本卡改动集中在「解析与 SQL 谓词构造」两类（§2），并新增 `flavor.go` 一个方言文件。

> 为什么必须亲自真跑：owner 2 的 CHANGELOG 已写明「E2E 用例本身跑不通（前一位 owner 从未真跑）」并修了参数，说明**该链路此前从未真机执行过**。§2 的 8 个 bug 中有 5 个正是「正常路径覆盖不到」的位置，只有换数据形状 / 换服务端才暴露。

## 2. 真机审计发现的 8 处缺陷与修法

取证环境：`docker mysql:8`（8.4.13，`127.0.0.1:13307`）、`docker mariadb:11`（11.8.10，`127.0.0.1:13308`），均以 `--batch` 客户端走**生产 `Client` 路径**（不是 fakeExecutor）。

### B1（P0）`describeTable` 遇数字默认值整体失败

| 项 | 内容 |
| --- | --- |
| 真机现象 | `information_schema.COLUMNS.COLUMN_DEFAULT` 回的是**表达式原文**而非带引号字符串：`INT DEFAULT 0` → `0`、`DECIMAL(10,2) DEFAULT 1.50` → `1.50`、甚至 `VARCHAR DEFAULT '1234'` 也是 `1234`。这些经 `buildRow` 编码成 JSON **number** |
| 错误 | `describeTable` → `E_INTERNAL: 解析列结构失败: json: cannot unmarshal number into Go struct field .COLUMN_DEFAULT of type string` |
| 影响面 | **任何带数字默认值的表**都无法 describe（现实中绝大多数业务表） |
| 修法 | 新增 `nullableText` 类型，同时接受 `null`/`string`/`number`/`bool` 并**保留原始字面量**（`1.50` 不退化成 `1.5`、大整数不掉精度）；`Default` 字段由 `string` 改 `nullableText` |
| 回归 | `TestColumnDefaultAcceptsNumericLiteral`（7 组形态）；E2E 审计点 1（断言 `0` / `1.50` / `1234` 保真） |

### B2（P0）零行结果丢失列清单

| 项 | 内容 |
| --- | --- |
| 真机现象 | `mysql --batch` 对**零行结果完全不输出表头**（`SELECT id,note FROM n WHERE id=999` 的 stdout 为空，`od -c` 实测 0 字节） |
| 错误 | `tableRows` 返回 `columns:[]`，调用方拿不到「这张表有哪些列」 |
| 修法 | 列清单已在同一次调用中从 `information_schema` 读出，零行时回填 `columns = columnList`，让「列清单」与「有没有行」解耦 |
| 回归 | E2E 审计点 5（零行仍断言 8 列且含 `note`/`ratio`） |

### B3（P1）`where kind=null` 拼出恒假的 `col = NULL`

| 项 | 内容 |
| --- | --- |
| 真机现象 | `SELECT COUNT(*) FROM n WHERE note = NULL` = **0**（SQL 三值逻辑下恒不成立） |
| 错误 | 「查所有 note 为空的记录」静默返回空集，`count=0` 且无任何报错 |
| 修法 | `whereSQL` 对 `Kind=="null"` 按操作符分流：`=` → `col IS NULL`、`!=` → `col IS NOT NULL`；其它比较符配 null 显式 `E_INVALID`（不能拼出恒假 SQL） |
| 回归 | `TestWhereNullUsesIsNullPredicate`（含 5 个非法操作符负向）；E2E 审计点 4（真实命中 1 行 + `IS NOT NULL` 命中 1 行） |

### B4（P1）表结构列清单静默截断

| 项 | 内容 |
| --- | --- |
| 真机现象 | 1010 列表：`describeTable` 只回 **1000** 列；`tableRows` 直接 `columns=[]` 却报成功 |
| 根因 | 列清单查询复用 `maxQueryLimit=1000`，`readQueryStream` 读满即标 `truncated` 并返回，调用方未检查 |
| 修法 | 新增 `MaxTableColumns=1024`（MySQL 单表硬上限 1017，留余量）；**读满即报 `E_UNSUPPORTED`**，绝不交半张表（`columnNames` 与 `DescribeTable` 双处） |
| 回归 | 真机 1010 列表实测：修复前 `columns=0`/`1000 列`，修复后 `columns=1010` |

### B5（P2）复合外键列名残留反引号

| 项 | 内容 |
| --- | --- |
| 真机现象 | `CONSTRAINT fk_multi FOREIGN KEY (\`a\`, \`b\`)` → 输出 `"columns":"a\`, \`b"` |
| 修法 | 新增 `splitBacktickList`：按逗号切分后逐列剥离反引号，输出 `a,b`；单列仍输出 `pid`（与旧契约兼容） |
| 回归 | `TestCompositeForeignKeyColumnsHaveNoBackticks`（复合 + 单列）；E2E 审计点 3 |

### B6（P2）`DEFAULT NULL` 与 `DEFAULT ''` 不可区分

| 项 | 内容 |
| --- | --- |
| 真机现象 | `DEFAULT NULL`（无默认值）与 `DEFAULT ''`（空串默认值）都输出 `default_value:""` |
| 修法 | 新增 `default_is_null bool` 字段，显式区分两者 |
| 回归 | E2E 审计点 2（`blank` 空串默认值 vs `note` 无默认值）；`TestColumnDefaultAcceptsNumericLiteral` 覆盖 sql-null 与 empty-string 两形态 |

### B7（P0，MariaDB）`indexes` / `describeTable` 在 MariaDB 上全部报错

| 项 | 内容 |
| --- | --- |
| 真机现象 | `ERROR 1054 (42S22): Unknown column 'IS_VISIBLE' in 'SELECT'` |
| 根因 | 插件自称「MySQL/MariaDB 管理插件」（`info.json.name` / README L5/L11），但 `indexSchemaSQL` 写死 MySQL 8 才有的 `information_schema.STATISTICS.IS_VISIBLE`；MariaDB 11.8 的 `STATISTICS` **无此列**（它有 `IGNORED`，语义不同：优化器忽略 ≠ 不可见） |
| 影响面 | MariaDB 上 `indexes`、`describeTable`（内部调 `Indexes`）**完全不可用**，属于宣称支持却整体失效 |
| 修法 | 新增 `flavor.go`：按 `VERSION()` 是否含 `MARIADB` 识别方言（按 `host:port/user` 缓存，版本运行期不变）。MariaDB 用常量 `'YES' AS IS_VISIBLE` 占位，**结果结构不变**（`visible` 字段仍存在） |
| 回归 | `TestIndexSchemaSQLSelectsVisibilityColumnByFlavor`、`TestServerFlavorDetectsMariaDBVersion`；**MariaDB 真机 E2E 全套 exit 0**（§4） |

### B8（P1，MariaDB）`COLUMN_DEFAULT` 方言差异

| 项 | 内容 |
| --- | --- |
| 真机差异 | 同一 `DEFAULT '4'`：MariaDB 回 `'4'`（带引号原文）、`''`、`'it''s'`；MySQL 回裸文本 `4`、空串、`it's` |
| 影响 | `describeTable` 输出随服务端类型变化（前端拿到带引号的默认值），同一张表在两库上结果不一致 |
| 修法 | `normalizeServerDefault`：仅 MariaDB 且**整体被单引号包裹**时剥引号并还原 `''`→`'`；`b'101'`（位字面量）、`current_timestamp()`、数字、NULL 一律原样 |
| 回归 | `TestNormalizeServerDefaultStripsMariaDBQuotes`（13 组交叉形态） |

> 附带：审计 E2E 覆盖导出链路时，发现**本卡的测试解析口径**写错了字段名（`bytes` → 实际 `size_bytes`），已修正测试；`export` 实现无缺陷。

## 3. 修法边界（为什么没有动更大的手术）

- **不动方法编排层**：鉴权（`requireAdmin`）、两级确认（`confirm`/`confirm_text`）、标识符白名单、`renderBoundStatement` 单点绑定、`privilege` 白名单**全部原样**。8 个 bug 无一来自这些路径。
- **不动 Executor 接口形状**：`InsertRow/UpdateRow` 收 `[]TableRowValue` 是 owner 2 为修 NULL 丢失而定的契约，本卡沿用。
- **方言识别只影响选列与默认值归一**：`serverFlavor` 不改变任何方法签名、不改变结果 JSON 形状（`visible` 字段在 MariaDB 上填 `YES`）。
- **不自造新上限**：`MaxTableColumns=1024` 取 MySQL 硬上限 1017 之上，不是拍脑袋的魔数。

## 4. 真机 E2E 证据

**新增** `tests/e2e/tableops_audit_e2e_test.go`（10 个审计点）；**原** `tests/e2e/tableops_e2e_test.go` 的 12 步断言**一行未改**。

```
########## MySQL 8.4.13 (13307) ##########
--- PASS: TestTableOpsRealAuditE2E (0.75s)
--- PASS: TestTableOpsE2E (0.41s)
ok  .../tests/e2e  1.165s
MYSQL_RC=0

########## MariaDB 11.8.10 (13308) ##########
--- PASS: TestTableOpsRealAuditE2E (0.92s)
--- PASS: TestTableOpsE2E (0.47s)
ok  .../tests/e2e  1.397s
MARIA_RC=0
```

复现命令：

```bash
KORE_DBM_E2E=1 \
KORE_MYSQL_INSTANCES='[{"name":"primary","host":"127.0.0.1","port":13307,"user":"root","password_env":"KORE_MYSQL_PASSWORD"}]' \
KORE_MYSQL_PASSWORD="$KORE_MYSQL_PASSWORD" \
go test -count=1 -run 'TestTableOpsRealAuditE2E|TestTableOpsE2E' -v ./tests/e2e
```

10 个审计点断言的都是**真实返回值**，不是接口 200：

| 审计点 | 断言 |
| --- | --- |
| 1 | 数字默认值 `0` / `1.50`（标度保真）/ `1234` 全部解析成功 |
| 2 | `DEFAULT ''`（`default_is_null=false`）与无默认值（`true`）可区分；`auto_increment` 在 `extra` |
| 3 | 复合外键 `pa,pb → a,b`，无残留反引号 |
| 4 | `IS NULL` 真命中 1 行；`IS NOT NULL` 真命中 1 行（旧实现两者均 0 行） |
| 5 | 零行结果仍回 8 列且含 `note`/`ratio` |
| 6 | 索引建在目标库目标表；**同实例另一个库看不到同名索引**（防跨库连错） |
| 7 | `updateRow` 真报 `affected=1`；主键不存在真报 `0` 行（防 affected 恒 0） |
| 8 | `explain` 真命中刚建的 `idx_audit_code`（计划来自正确库表） |
| 9 | `DATETIME(6)` 微秒 `2026-12-01 21:16:31.123456` 保真（防时间单位丢失） |
| 10 | 导出文件字节数 > 0 且内容真含目标表（防空文件冒充成功） |

## 5. 全量门禁（退出码）

环境：`GOWORK=off GOCACHE=/tmp/gocache-dbmf3 GOTMPDIR=/tmp/gotmp-dbmf3`。

| 命令 | 退出码 |
| --- | --- |
| `go build ./...` | **0** |
| `go vet ./...` | **0** |
| `gofmt -l .`（无输出） | **0** |
| `go test -count=1 -timeout 300s ./...` | **0**（6 个包全 ok） |
| `go test -count=1 ./tests/fault/...`（默认） | **0** |
| `KORE_REAL_FAULT=1 go test -count=1 -timeout 600s ./tests/fault/...` | **0**（17.0s） |
| `go test -count=1 ./tests/boundary/...` | **0** |

## 6. 版本与 dist

| 项 | 值 |
| --- | --- |
| 版本 | `0.7.0 → 0.7.1`（fix = patch）；`info.json` / `manifest.json` 同步 |
| dist 文件 | `dist/db-mysql-0.7.1.tar.gz`（1621584 B） |
| sha256（两次 `make dist` 一致） | `228b7c8b21d992b2200e5db788b3356a53af61e11f32f2657f7ca46878a538f9` |
| 包内 `SHA256SUMS` | `info.json 3103cdde…`、`bin/db-mysql 4bc60046…` |
| **旧 0.7.0 处置** | **已删除并作废**：同 id@version 只允许一个 sha；本次代码有实质变更，sha 必变，故不覆盖而是升版重发 |
| 可复现 | 第 1 次与第 2 次 `make dist` sha 完全相同（`--sort=name --mtime=@0 --owner=0 --group=0 --mode=...` + `gzip -9n`） |

## 7. 残余风险与未覆盖面

| # | 项 | 说明 | 是否阻塞 |
| --- | --- | --- | --- |
| R1 | MariaDB 的 `visible` 字段恒为 `YES` | MariaDB 无「不可见索引」概念（只有 `IGNORED`，语义不同），故用常量占位；不会误报「不可见索引」。若将来要暴露 `IGNORED`，需新增字段而非复用 `visible` | 否 |
| R2 | `MaxTableColumns=1024` 之上不可读 | MySQL 硬上限 1017，实际业务表远达不到；超限显式 `E_UNSUPPORTED` 而非静默截断 | 否 |
| R3 | 方言判定按「VERSION() 含 MariaDB」 | Percona/MariaDB 分支若改版本串格式会退化到 MySQL 分支，表现为 `IS_VISIBLE` 报错（**显式失败而非静默错误数据**） | 否 |

未覆盖（客观限制）：MySQL 5.7（本机无镜像，且插件 `requires_kore` 与现有 CI 基线为 8.x）；不可见索引（`ALTER TABLE ... INVISIBLE`）的读写行为未单独断言。

## 8. 交付清单

**插件仓** `kore-plugin-db-mysql`（1 个提交，`[agent:dbm-finish-2]`）：
- 修改：`CHANGELOG.md`、`README.md`、`info.json`、`manifest.json`、`internal/mysqlop/{call.go,types.go,client.go,client_tableops.go,tableops.go,tableschema.go,tableops_test.go,call_test.go,capability_test.go}`、`tests/boundary/{helper,input,permission}_test.go`、`tests/fault/helper_test.go`
- 新增：`internal/mysqlop/{client_tableops.go,tableops.go,tableschema.go,flavor.go,flavor_test.go,tableops_test.go}`、`tests/e2e/{tableops_e2e_test.go,tableops_audit_e2e_test.go}`
- 说明：`internal/mysqlop/{tableops.go,client_tableops.go,tableschema.go,tableops_test.go}`、`tests/e2e/tableops_e2e_test.go` 为**吸收前任未提交实现**（§1），非本卡原创

**kore 仓**（1 个提交）：本文件。
