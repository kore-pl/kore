# 数据库表数据管理界面（web/db-tables.js）

日期：2026-12-01 22:00–23:05（Asia/Shanghai）｜Owner：`db-tables-ui`｜隔离实例端口 **18099**｜真实 MySQL 8.4.13（容器 `kore-dbm-tableops-test`，端口 13307）

> ▎[🟠 阿里味] 用户原话「数据库对数据库的管理基本为 0」，本质是**能力已交付、入口没闭环**——后端 10 个表操作方法齐全，界面零调用。本轮补的就是这个末端的抓手：不新增后端一行代码，让用户能真的在界面上管表数据。

## 0. 一句话结论

**能。** 用户现在可以在「数据库 → 表数据」分区里：选连接 → 选库 → 选表 → 浏览分页数据、按列排序、按字段加筛选（含 IS NULL）、行内编辑/删除/新增（每次操作后回读该页并高亮变更行）、看列/索引/外键结构、建/删索引、看执行计划。全链路 28 条 DOM 断言在真实 MySQL 上 **28/28 通过**。

## 1. 交付内容（五大块功能）

| # | 功能 | 实现要点 |
| --- | --- | --- |
| 1 | **表列表** | 调 `tables`；PG 显示 schema/type/行数估算（`row_estimate`），MySQL 显示表名；点击进表详情 |
| 2 | **数据浏览** | `tableRows` 分页（20/50/100）；列头点击排序（asc→desc→取消）；筛选构建器（字段/操作符/值，支持 `IS NULL`/`IS NOT NULL`）；显示总行数（`count`）；表格横向滚动 + 手机卡片降级 |
| 3 | **行编辑** | 编辑/删除/新增；表单按 `describeTable` 的列类型渲染（数字/日期/datetime/布尔/文本域/NULL 复选框）；**主键列只读**；删除与删索引两级确认（手打 `DELETE`/`DROP INDEX`）；每次操作后重拉该页 + 变更行高亮；失败给可读原因 |
| 4 | **表结构** | 列（名称/类型/可空/默认值/注释/主键标记）、索引（区分主键/唯一/普通）、外键；建索引表单（列多选 + 唯一选项 → `createIndex`）、删索引（确认 → `dropIndex`） |
| 5 | **执行计划** | 输入 SQL → `explain`；PG 展示文本计划树（缩进 + cost + rows），MySQL 展示 EXPLAIN 表格（rows/type/key） |

**域差异处理**（两插件契约不同，模块内统一对外形态）：
- 表列表：MySQL `[string]` / PG `[{schema,name,type,size_bytes,row_estimate}]`
- 行定位：MySQL `primary_key:[{column,op,value}]` / PG `primary_key`+`key_value`
- IS NULL：MySQL 用 `op="="`+`kind:"null"` / PG 用 `op="IS NULL"`（PG 支持 11 个算子，MySQL 6 个）
- createIndex 列：MySQL `[{column,sub_part}]` / PG `[string]` + `method`
- 索引形状：MySQL `columns:[{column,sub_part}]` / PG `columns:"a, b"` 字符串

## 2. 接线（最小侵入，db.js 零改动）

| 文件 | 改动 |
| --- | --- |
| `kore/web/db-tables.js` | **新建**，自包含模块，`window.KoreDbTables.render(container)` |
| `kore/web/app.js` | `SHELL_VIEWS` 注册 `'db-tables': ['KoreDbTables', '/assets/db-tables.js', 'nav.dbTables', '表数据']`；`HUB_DEFS` 的 db hub 分区扩为 `sections('db', 'db-tables', 'slowquery')` |
| `kore/web/embed.go` | `//go:embed` 追加 `dist/db-tables.js`；注释清单 +1（69→71，含他人并行新增项） |
| `kore/Makefile` | `WEB_SRC_FILES` 追加 `db-tables.js` |
| `kore/web/i18n/{zh-CN,en-US}.js` | 仅加导航键 `nav.dbTables`（视图内文案走模块内联 fallback，与 db.js 的 107 个 `tr()` 同范式） |

`web/db.js` **未修改一行**——新功能作为 db hub 内的独立分区挂载，既有 SQL 控制台 / 表结构 / 慢查询 / 用户授权全部原样。

## 3. E2E 断言（28 条，全链路真实数据）

隔离实例 `127.0.0.1:18099`（config/state/run/log 全落 `/tmp/dbtui-inst`）+ MySQL 容器 `kore-dbm-tableops-test:13307`（库 `kore_dbtui_e2e`，表 `orders`）。驱动：Playwright（缓存 chromium，未装新依赖）。

```
[PASS] #1  模块挂载：.kdbx 容器渲染
[PASS] #2  连接列表来自后端 instances            :: [["db-mysql","db-postgres"],["选择连接","default"],["选择数据库","kore_dbtui_e2e"]]
[PASS] #3  表列表展示 orders 表                  :: ["orders"]
[PASS] #4  数据浏览：渲染 3 行                   :: rows=3
[PASS] #5  显示总行数 3                          :: 共 3 行
[PASS] #6  首行数据为 alice                      :: ["编辑删除","1","alice","10.5","first","2026-12-01 14:58:42"]
[PASS] #7  列头含 name/amount
[PASS] #8  点列头排序生效（asc 首行 alice）
[PASS] #9  编辑表单主键列只读                    :: disabled=true
[PASS] #10 编辑后数据真实变更（alice_edited 出现）
[PASS] #11 变更行高亮                            :: highlighted=1
[PASS] #12 新增行后 dave_new 出现
[PASS] #13 总行数变为 4                          :: 共 4 行
[PASS] #14 删除两级确认：未输短语时按钮禁用      :: disabled=true
[PASS] #15 删除两级确认：输入 DELETE 后解锁
[PASS] #16 删除后总行数回到 3                    :: 共 3 行
[PASS] #17 结构 tab 展示列信息
[PASS] #18 结构 tab 标注主键                     :: pk=true
[PASS] #19 建索引后索引出现在列表                :: idx_orders_name_e2e 普通 name
[PASS] #20 执行计划返回计划内容                  :: 1 SIMPLE orders NULL ref idx_orders_name_e2e idx_orders_name_e2e 25
[PASS] #21 筛选 name=bob 后只剩 1 行             :: rows=1 共 1 行
[PASS] #22 IS NULL 筛选正确返回                  :: bob 20 NULL
[PASS] #23 清空筛选后恢复全量                    :: 共 3 行
[PASS] #24 删索引两级确认：未输短语时禁用
[PASS] #25 删索引后列表不再含该索引
[PASS] #26 无外键时不渲染外键表                  :: hasFk=false
[PASS] #27 分页每页 20/50/100 可选               :: 20,50,100
[PASS] #28 无页面 JS 异常

=== TOTAL 28 assertions, 28 passed, 0 failed ===   exit 0
```

**关键：断言的是真实数据变化，不是元素存在。** 例如 #20 执行计划里出现 `ref` + `idx_orders_name_e2e`，证明 #19 建的索引**真的被优化器用上了**；#13/#16 的总行数 3→4→3 与真实 `count` 一致。

手机端专项（390×844，`hasTouch`）：
```json
{ "cards": 3, "gridVisible": 0, "btnCount": 16, "smallTargets": [], "docScrollWidth": 390, "viewportW": 390 }
```
→ 卡片降级生效（3 张卡片 / 0 个表格）、**16 个按钮全部 ≥44px**、无横向溢出。

## 4. 本轮修掉的 5 个真实缺陷（E2E 抓到，非测试问题）

| # | 缺陷 | 现象 | 根因 | 修法 |
| --- | --- | --- | --- | --- |
| 1 | **`createElement` 标签名非法** | 编辑后整个表格 body 消失 | `el('tr' + (hl ? ' row-changed' : ''))` 把 class 拼进 tag → `createElement('tr row-changed')` 抛错，渲染中断 | 改为 `el('tr', 'row-changed')` |
| 2 | **datetime 被截断为 00:00:00** | 改一行后 `created_at` 时间部分变 `00:00:00` | 日期控件一律 `slice(0,10)` 并 `type=date` | datetime/timestamp 用文本框保留到秒；date 才用 `type=date` |
| 3 | **自增列被提交空值** | 新增行报 `number 值非法` | 新增时把空的 `id` 也塞进 values | `resolveAuto()` 识别 `auto_increment`/`serial`，新增不提交、编辑只读 |
| 4 | **空列被写成 `''`** | 新增行 `ERROR 1292 Incorrect datetime value: ''` | 未勾 NULL 的留空列提交成空字符串 | 新增行「留空且未勾 NULL」→ 整列不提交，交回数据库默认值 |
| 5 | **索引列显示 `[object Object]`** | 结构 tab 的索引列是 `[object Object]` | MySQL `columns` 是对象数组，未归一 | `indexColumnText()` + `normalizeIndexes()` 统一两种形状；主键按 `PRIMARY` 名识别 |

> 这 5 个都是「只看元素存在」的验收发现不了的——必须断言真实数据。第 4 个尤其典型：接口 200、行数也对，但值已经写坏了。

## 5. 截图（G-28 双端）

| 场景 | 文件 | 实测 |
| --- | --- | --- |
| PC（真实数据） | `.agents/verify/screenshots/db-tables-desktop-01.png` | 1440×914，85924 B |
| 手机（真实数据，卡片降级） | `.agents/verify/screenshots/db-tables-mobile-01.png` | 390×844，53201 B |
| PC（官方 ui-shot 门禁证据，全新实例空状态） | `.agents/verify/screenshots/db-tables-empty-desktop-01.png` | 1440×900，128770 B |
| 手机（同上） | `.agents/verify/screenshots/db-tables-empty-mobile-01.png` | 390×844，40545 B |

```text
$ bash scripts/ui-shot.sh --scene db-tables-empty --route "db/db?section=db-tables" --desktop --mobile --binary /tmp/dbtui-final --expect-text "表数据"
[OK] desktop 1440x900 128770B .../db-tables-empty-desktop-01.png
[OK] mobile 390x844 40545B .../db-tables-empty-mobile-01.png
[DONE] scene=db-tables-empty route=db/db?section=db-tables
退出码: 0
```
说明：`ui-shot.sh` 每次起**全新隔离实例**（不装插件），所以它只能截到空状态；带真实数据的双端图由同一 Playwright 驱动对 18099 实例抓取（`db-tables-*`），两套都留档。

## 6. 产品自评三问

**① 本页解决什么用户问题？**
解决「我有数据库、也能用 SQL 控制台，但改一行数据要手写 UPDATE 还得自己拼 WHERE」的问题。小白最常见的三个动作——看看表里有什么、改一个值、删一行——现在不用写 SQL：选表、点编辑、改完保存，每次操作后页面回读并高亮那行，确认真的改了。这是从「能执行 SQL」到「能管表数据」的差别。

**② 与宝塔 / 1Panel 的 phpMyAdmin 差距？**
- **已经对齐**：分页浏览、列排序、字段筛选、行内增删改、列/索引结构、建删索引、执行计划——phpMyAdmin 的高频面基本覆盖。
- **仍有差距**：① 无 SQL 结果集直接编辑（phpMyAdmin 可在查询结果上改）；② 无多表关联浏览/外键跳转（只展示外键定义，不能点进去看被引用行）；③ 无数据导入导出（CSV/SQL dump）、无批量选中删除；④ 无 BLOB/JSON 专用编辑器与图片预览；⑤ 无查询书签、无用户权限细粒度管理（那部分在既有「用户与授权」）。
- 定位差异：phpMyAdmin 是**DBA 工具**，本页是**面板里的日常数据维护入口**——深度不如它，但不需要单独登录、连接已由面板托管、危险操作统一走两级确认 + 审计。

**③ 当前是「可用」还是「占位」？**
**可用。** 判据：真实 MySQL 上 28 条 DOM 断言全过，且断言的是数据真实变化（改完回读、删完行数回落、建完索引执行计划从 `ALL` 变 `ref`）。不是占位：没有 TODO、没有假数据、失败路径有可读原因（`E_UNSUPPORTED`/`E_INVALID`/`E_UNAUTHORIZED` 都给下一步）。
需如实标注的边界：**PG 分支按契约实现但本轮未在真机跑通**（本机无 psql、PG 容器未起；MySQL 是端到端验证的那一端）。PG 的域差异代码路径（`schema` 参数、`primary_key`+`key_value`、`IS NULL` 算子、`plan` 文本）已按后端源码逐字段对齐，但**没有真机证据**。

## 7. 门禁与退出码

```text
$ node --check web/db-tables.js
退出码: 0
$ make frontend
[OK] 首屏体积达标：88014 字节 ≤ 307200 字节，余量 219186 字节
[OK] i18n 增量达标：3028 字节 ≤ 3072 字节
退出码: 0
$ GOCACHE=/tmp/gocache-dbtui GOTMPDIR=/tmp/gotmp-dbtui go build ./...
退出码: 0
$ go vet ./web/...
退出码: 0
$ bash scripts/usability-check.sh --no-run-tests | grep db-tables
（零命中：A4 无内部术语、A5 空状态带跳转按钮均通过）
$ bash scripts/ui-shot.sh --scene db-tables-empty ... --desktop --mobile
退出码: 0
$ node e2e.mjs（28 条断言）
退出码: 0
```

## 8. 残余与未覆盖

1. **PG 分支无真机证据**（见 §6③）。补法：起 `postgres:16` 容器 → 装 `db-postgres@0.7.0` → 重跑同一套 E2E（模块已按域分流，脚本只需把库类型切到 PostgreSQL）。
2. **`createIndex`/`dropIndex` 空帧缺陷**（独立 verifier 在 `db-e2e-verify.md` §2.1 记录过）：本轮 MySQL 路径实测返回完整 JSON（`{"operation":"create_index","changed":true}`），PG 路径的 `!isNilError` 修复已在 `indexddl.go` 中，但**未在真机复验 PG**。
3. **无 SQL 结果集编辑、无导入导出、无批量操作**——属功能边界，不在本卡范围。
4. **i18n 骨架余量只剩 44 字节**（3028/3072），是并行 agent 新增 `nav.service`/`nav.sysconfig` 占用的，不是本卡引入（本卡只加 1 个导航键）。后续再加导航项需先压缩骨架。
5. **`make frontend` 首屏 88014 B**：app.js 因新增 2 行注册增长约 50 B，无漂移告警。

## 9. Git

- 分支：`main`
- **模块本体**：`5841873` — `[agent:db-tables-ui] feat(web/db): 补交表数据管理界面模块本体（修复 HEAD 构建中断）`（`web/db-tables.js`，1383 行）
- **接线 4 处**（本应先于/随本体提交，但被并发提交卷入）：`1a3d1fe`（`[agent:sys-plugin]`）
  - `web/app.js`：`SHELL_VIEWS` 注册 + `HUB_DEFS` db hub 分区
  - `web/embed.go`：`//go:embed` + 注释清单（含 `dist/db-tables.js`）
  - `Makefile`：`WEB_SRC_FILES` 追加 `db-tables.js`
  - `web/i18n/{zh-CN,en-US}.js`：`nav.dbTables`
- **验收报告与截图**：本文件 + `screenshots/db-tables-*`，见下一次提交。

### 9.1 并发卷入事件（如实记录，未改写历史）

按 G-12 提交原子性口径，我在共享工作树里改完 4 处接线 + 新建本体后，**`1a3d1fe`（另一 agent）的提交把我 4 处未提交的接线一并带走了**（`git show 1a3d1fe -- web/app.js web/embed.go Makefile | grep db-tables` 可举证），但**模块本体 `web/db-tables.js` 未随之提交**。

后果：**HEAD 一度是坏的**——`web/embed.go` 的 `//go:embed` 强制引用 `dist/db-tables.js`，而该源文件不在仓库里，干净检出 `make web-dist + go build ./...` 直接失败。我用 `git archive HEAD` 复现确认后，立即以独立提交 `5841873` 补齐本体。

处置口径（遵守「禁 amend / reset / rebase」）：
- **不改写** `1a3d1fe`——并发仓库改写历史会覆盖他人已拉取内容；
- 以**追加提交**补齐缺失文件，并在提交信息里写明「接线已被 1a3d1fe 卷入，本提交只补本体」；
- 修复后复验：`git archive HEAD | tar -x` → `make web-dist` → `go build ./...` **exit 0**（见 §9.2）。

教训（供后续 agent 参考）：新建模块文件与它的接线**必须在同一个 `git commit -- <路径...>` 里一次性提交**，否则接线被他人卷走时会留下「引用了不存在的文件」的坏 HEAD，且从 `git status` 上看不出来（本体仍是 `??`，容易被忽略）。

### 9.2 HEAD 修复复验

```text
$ rm -rf /tmp/dbtui-clean2 && mkdir -p /tmp/dbtui-clean2
$ git archive HEAD | tar -x -C /tmp/dbtui-clean2 && cd /tmp/dbtui-clean2
$ make web-dist && ls web/dist/db-tables.js
web/dist/db-tables.js
$ GOCACHE=/tmp/gocache-dbtui GOTMPDIR=/tmp/gotmp-dbtui go build ./...
退出码: 0
```

- **未触碰**他人未提交改动；本卡提交只含 `web/db-tables.js` 一个文件。

## 10. 隔离与边界声明（G-29）

- 主实例 `8787` 全程未重启、未改配置；`.kore-local.yaml` / `.kore-local-state/` 未触碰。
- 隔离实例 `18099`：config/state/run/log 全在 `/tmp/dbtui-inst`，本轮结束仍在运行（供复验），可随时 `kill $(cat /tmp/dbtui-inst/kored.pid)` 清理。
- MySQL 测试库 `kore_dbtui_e2e` 在既有容器 `kore-dbm-tableops-test`（13307）内，用的是该容器自带测试口令，未写入任何报告明文（G-30）。
