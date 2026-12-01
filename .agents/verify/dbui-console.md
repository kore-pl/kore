# 数据库页前端控制台体验升级（task-195）

- 角色：`dbui-console`（实现者）
- 时间：2026-12-01（Asia/Shanghai）
- 写域：`kore/web/db.js`、`kore/web/db-l2.js`、`kore/web/db-mysql.js`、`kore/web/db-postgres.js`、本报告、`.agents/verify/screenshots/dbui-console-*.png`
- 边界：只用现有后端方法（`query` / `exec` / `slowlog` / `databases` / `instances` / `status`），未新增或依赖任何在途插件方法；未触碰后端插件仓、`server.go` 或其它 `web/*` 文件。

---

## 1. 改动清单

### 1.1 SQL 控制台：多标签 / 历史 / 导出（`web/db.js`）

| 项 | 实现 | 位置 |
| --- | --- | --- |
| 多标签 ≥3 | `newSqlTab()` 生成 3 个标签（查询 1/2/3），每个标签独立持有 `sql` / `result` / `error` / `busy` 与自己的结果 DOM 节点 | `db.js` 的 `newSqlTab` / `fresh` / `paintSqlTabs` / `switchSqlTab` |
| 切换保留各自 SQL | 切标签时先把当前 textarea 值写回旧标签，再回填新标签的 `sql` | `switchSqlTab` |
| 切换保留各自结果 | 每个标签有独立 `resultHost` / `noticeHost`，切换只切 `hidden`，不重绘对方结果 | `paintDetail` 建节点 + `switchSqlTab` |
| 查询历史 ≤50 条 | 成功执行后 `recordQuery()` 写入 `localStorage['kore.db.queryHistory.<mysql|postgres>']`，超 50 截断；读取时按形状过滤 | `historyKey` / `loadQueryHistory` / `recordQuery` |
| 回看 | 「查询历史」按钮展开列表，显示 SQL 摘要 + 时间 + 库名 | `paintHistory` |
| 重放 | 点历史条目把 SQL 填回当前标签，再点「执行」重放 | `replayHistory` |
| CSV/JSON 导出 | 前端序列化当前标签结果；CSV 加 `\uFEFF` BOM 并用标准双引号转义；JSON 输出结构化结果原文 | `serializeResult` / `csvCell` / `downloadResult` |
| 空结果提示 | 无结果点导出时给「请先执行一次查询」，不产出空文件 | `downloadResult` |
| 通道与确认不变 | 仍只走 `query`（只读白名单）；`exec` 写入面板与两级确认完全未改，白名单未放宽 | 无改动 |

### 1.2 PostgreSQL 慢查询入口（`web/db.js`）

- 删除原 `if (!isPg())` 门禁：慢查询折叠区两域都渲染（原 `db.js:1022-1040`）。
- `runSlowlog()` 由硬编码 `invoke('db-mysql.slowlog', …)` 改为 `invoke(methodFor('slowlog'), …)`，按当前域走 `db-postgres.slowlog`。
- PG 结果字段归一（`query`/`total_time`/`mean`/`max`/`rows` → 渲染层 `sql_text`/`total_ms`/`avg_ms`/`max_ms`/`rows_examined_avg`），不改后端契约。
- `available === false` 时不再空白：显示「需启用 pg_stat_statements 扩展并预加载后重启数据库服务」，并回显后端 `hint`；`slowlogHintFor` 增加 `pg_stat_statements` 的「怎么办」。
- MySQL 仍保留 digest 面板（`performance_schema`），逻辑未回退。

### 1.3 库容量展示（`web/db.js`）

- `loadDbs()` 不再把 PG `[{name,size_bytes}]` 压平成名字，保留结构供渲染。
- 库行显示可读容量：`fmtBytes()`（B / KB / MB / GB，`12.4 MB` 形态）；`size_bytes = -1`（后端约定「取不到」）显示「容量不支持」，不冒充 0。
- 排序：`sortDbs()` 有容量时按容量倒序，容量缺失排后，同容量按名称排序。
- MySQL 无容量字段时明示「当前连接未提供库容量统计（不支持），这里只列库名」，不伪造数据。

### 1.4 触摸目标（`web/db-mysql.js`、`web/db-postgres.js`、`web/db.js`）

- 两个 exec 面板注入的 CSS 在 `max-width:640px` 下把预设按钮、确认区按钮、表单按钮统一提到 `min-height:44px`。
- `db.js` 注入样式：移动端 `.db-sql-tab` / 历史按钮 / 历史条目 / 执行区按钮均 `min-height: var(--kore-touch)`（44px）；用户与授权表行按钮同样提到 44px。

---

## 2. 验证证据（命令 + 退出码 + 关键输出）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `mkdir -p /tmp/gotmp-dbui && GOCACHE=/tmp/gocache-dbui GOTMPDIR=/tmp/gotmp-dbui node --check web/db{,-l2,-mysql,-postgres}.js` | `0` | 四个文件语法检查全部通过（逐文件执行，无输出即通过） |
| 2 | `make frontend` | `0` | `[OK] 前端静态产物已打包: web/dist（69 文件…）`；`[OK] 首屏体积达标：85864 字节 ≤ 307200 字节，余量 221336 字节`；`[OK] i18n 增量达标：2981 字节 ≤ 3072 字节` |
| 3 | `bash scripts/usability-check.sh --no-run-tests` | **`1`** | 21 条 FAIL，**全部**落在并发插件仓：`A3 db-mysql`（writeguard/methods）、`A3 redis`（set/slowlog/validate/methods）+ 汇总行 `G-33 有新违规`。**本卡写域零命中**：`grep '^\[FAIL\]' \| grep -E 'web/db'` → `none`；`A4 web/db` 无告警。 |
| 4 | `scripts/ui-shot.sh --scene dbui-console --route db --desktop --mobile …` | `0` | `[OK] desktop 1440x1495`、`[OK] mobile 390x844`；`identify` 实测宽高见 §3 |
| 5 | 隔离 kored + Playwright DOM 断言（19 项） | `0` | `SUMMARY pass=19 fail=0`（明细见 §2.1） |
| 6 | `git diff --name-only \| grep -v -E '^web/(db\|db-l2\|db-mysql\|db-postgres)\.js$'` | — | `none`（tracked 改动只含写域四文件中的三个；`db-l2.js` 无需改动） |

### 2.1 产品行为实证（真浏览器 + 隔离实例，非 DOM 猜测）

隔离 `kored`（独立端口/state/run/log 全落 `/tmp`）+ 注入登录态 + 按真实请求路径（`/api/v1/invoke/db-mysql/db-mysql.<action>`）返回桩数据，断言结果：

```
[PASS] 多标签数量 ≥3 :: count=3
[PASS] 切回标签 1 保留自己的 SQL :: value=SELECT 1 AS first_tab
[PASS] 标签 2 保留自己的 SQL :: value=SELECT 2 AS second_tab
[PASS] 执行后渲染结果行 :: rows=2
[PASS] 标签 1 不显示标签 2 的结果（结果按标签隔离） :: visibleTables=0
[PASS] 查询成功后写入历史 :: n=1 first=SELECT 2 AS second_tab
[PASS] 点历史可回放 SQL 到当前标签 :: value=SELECT 2 AS second_tab
[PASS] 无结果时导出给可操作提示 :: 没有可导出的结果：请先执行一次查询。
[PASS] CSV 带 UTF-8 BOM :: first="﻿n,"
[PASS] CSV 含表头与转义逗号/引号 :: "﻿n,name\r\n1,\"a,b\"\r\n2,\"q\"\"x\"\r\n"
[PASS] JSON 导出可解析且含 columns
[PASS] 历史最多保留 50 条 :: len=50
[PASS] MySQL 慢查询 digest 面板仍可用 :: rows=1
[PASS] MySQL 无容量时标注不支持而非伪造 :: 当前连接未提供库容量统计（不支持）…
[PASS] PG 库列表按容量倒序 :: ["big12.4 MB","mid3.2 MB","small1.0 KB"]
[PASS] PG 库容量显示为可读单位 :: ["12.4 MB","3.2 MB","1.0 KB"]
[PASS] PG 页存在慢查询入口 :: count=1
[PASS] PG 扩展不可用时给「需启用扩展」可操作提示 :: hint 命中
[PASS] 移动端触摸目标 ≥44px :: all ok
SUMMARY pass=19 fail=0
```

> 该验证脚本为一次性使用，跑完已从 `/tmp` 删除，未入库、未改任何测试/评分资产。

### 2.2 门禁 `usability-check` exit 1 的归因（不改判据、不掩盖）

- 失败项 100% 位于 `../kore-plugin-db-mysql`、`../kore-plugin-db-postgres`、`../kore-plugin-redis` 三个**兄弟仓的在途改动**，本卡写域外。
- 证据：三个仓 `git status --short` 显示未提交的 `M`/`??` 源文件；相关文件 mtime 与本轮并发时间一致（如 `tableschema.go` 2026-12-01 20:33）。
- 对照实验：用 `git show HEAD:scripts/usability-pending.txt` 复跑，FAIL 集合完全相同（27 条）→ 与本卡是否改动 pending 无关；本卡**未改** `scripts/usability-pending.txt`。
- 已告知并发 owner（`dbm-tableops`、`dbpg-tableops`）在其写域内收口 A3 文案，双方确认互不改写域。

---

## 3. 截图（G-28 双端）

| 端 | 路径 | 实测尺寸 | 字节 |
| --- | --- | --- | --- |
| PC | `.agents/verify/screenshots/dbui-console-desktop-01.png` | 1440×1495（宽 1440、高 ≥900，full-page） | 175514 |
| 手机 | `.agents/verify/screenshots/dbui-console-mobile-01.png` | 390×844 | 52344 |

- 命令：`scripts/ui-shot.sh --scene dbui-console --route db --desktop --mobile --mock <桩> --expect-text 'SQL 控制台' --settle 2000`，退出码 `0`。
- 尺寸由 `identify -format '%w %h'` 实测，双端为不同视口分别渲染，非同图缩放。
- 截图为最终代码状态（最后一次改动后重截）。桩数据仅用于让页面呈现「已连接 + 库列表 + SQL 控制台」真实布局，不修改产品逻辑。

---

## 4. 产品自评三问

**① 这一页解决什么用户问题？**
把「看一眼库、跑一句只读 SQL」从一次性手输变成可复用工作区：三个标签并行保留各自 SQL 与结果（对照两次查询不用反复粘贴）、历史最多 50 条可回看重放（昨天的排查语句今天还能点回来）、结果可导出 CSV/JSON 给同事或进 Excel（带 BOM，中文不乱码）。同时把 PG 的库容量与慢查询从「后端有、前端点不到」变成可见可用，MySQL 没数据就明说「不支持」。

**② 与宝塔 / 1Panel 同类功能的差距？**
- 仍缺的：图形化表数据浏览/行级编辑、表结构（索引/约束/DDL）管理、备份恢复闭环（MySQL 侧）、查询计划可视化、SQL 语法高亮与自动补全。竞品把 SQL 控制台交给 phpMyAdmin / Adminer / PGAdmin4，能力深度显著更高。
- 已拉平或接近的：多标签 + 历史 + 结果导出这一层控制台体验，此前是完全缺失，现在有可用形态；库容量展示对齐 1Panel 的库列表信息密度；慢查询两域都有入口（此前 PG 点不到）。
- 差距性质：本卡补的是"控制台可用性"，不是"数据库 GUI"。定位上仍明显弱于竞品的一体化管理面板。

**③ 当前是「可用」还是「占位」？**
**可用**，且已用真浏览器实证（§2.1，19/19）：多标签切换保留 SQL 与结果、历史写入/回放/50 条上限、CSV BOM 与转义、JSON 可解析、PG 容量单位与排序、PG 慢查询不可用时的操作指引、移动端触摸 ≥44px，均为可复现的行为而非静态占位。保留的边界：只读控制台（写仍走独立的 SQL 写入面板 + 两级确认），PG 慢查询依赖目标库启用 `pg_stat_statements`（未启用时给步骤而非空白）。

---

## 5. 残余与已知限制

1. **`usability-check` exit 1 未消除**：21 条 FAIL 全部来自并发插件仓在途改动（db-mysql / db-postgres / redis 的 A3 文案），本卡写域外且已通知 owner；本轮未改 `scripts/usability-pending.txt`，未放宽判据。
2. **`db-l2.js` 未改动**：多标签/历史/导出均在 `db.js` 内闭环，L2 模块无需变更；其移动端按钮尺寸已由 `db.js` 注入的样式覆盖（用户授权表行按钮 44px）。
3. **慢查询字段归一在前端**：PG 与 MySQL 的后端字段名不同（`query/total_time` vs `sql_text/total_ms`），本轮在前端归一，未改后端契约；若后续两域统一字段，可删掉这段映射。
4. **历史记录为纯本地**：`localStorage` 按域隔离（mysql/postgres 各 50 条），不跨设备同步、不落服务端；清浏览器数据即丢失。隐私模式下 `localStorage` 写入失败时静默降级（不影响查询）。
5. **导出上限跟随查询结果**：导出的是当前标签已返回的结果（受后端 `limit` 与 `truncated` 约束），不做全量分页拉取；被截断时页面已有「已截断」提示。
6. **截图的可视复核受限**：本轮图像识别引擎不可用，未能对 PNG 做二次目视核对；截图由 `ui-shot` 的路由断言 + 期望文本断言（`SQL 控制台`）+ `identify` 实测宽高共同保证，且同一页面状态另有 Playwright DOM 断言覆盖。

---

## 6. 提交

- commit：见交付回报（`[agent:dbui-console]`，仅提交写域四文件中的三个 + 本报告 + 两张截图）。
- 未 push、未 amend、未 `git add .`。
