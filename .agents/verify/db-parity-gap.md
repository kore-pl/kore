# 数据库管理能力对标差距清单（BT / 1Panel vs kore db-mysql / db-postgres）

- 调研时间：2026-12-01（Asia/Shanghai）。
- 角色：`db-parity-research`，只读调研；本报告不声称改过任何产品代码。
- 方法：竞品只取官方站点/文档原文；我方只取源码事实（`info.json` / `web/db.js` / `web/db-l2.js` / `web/db-mysql.js` / `web/db-postgres.js` / 后端 `internal/*/call.go`），不采信营销性声明。
- 判定口径：`有`=前端可见、后端可用、用户可完成端到端任务；`部分`=仅有 raw SQL 可手敲、仅一种数据库/一种格式、或仅底层方法存在但前端无完整流程；`无`=源码未发现。
- 重要边界：竞品把"图形化表结构/数据浏览编辑/SQL 控制台"交给 phpMyAdmin / Adminer / PGAdmin4 等外链工具，这是**产品形态的一部分**——用户点一下就能用。kore 目前没有等价内置视图；把 raw SQL textarea 当作等价物，是典型"功能点存在、产品形态不对"。

---

## 1. 竞品能力面（官方来源 + 原文/准确转述 + 日期）

### 1.1 证据来源与声明分级

| 编号 | 来源 | 日期/版本 | 备注 |
| --- | --- | --- | --- |
| BT-O | [宝塔官方文档·数据库](https://docs.bt.cn/user-guide/database)（[Markdown 源](https://docs.bt.cn/user-guide/database/index.md)） | 页面标注「更新于 2026年11月24日」 | 官方一手文档；六类数据库引擎总览；声明级描述 |
| BT-M | [宝塔官方文档·MySQL 索引](https://docs.bt.cn/user-guide/database/mysql)（[Markdown 源](https://docs.bt.cn/user-guide/database/mysql/index.md)） | 2026-11-24 | 官方一手文档；任务入口索引 |
| BT-A | [宝塔官方文档·添加 MySQL 数据库](https://docs.bt.cn/user-guide/database/mysql/add)（[Markdown 源](https://docs.bt.cn/user-guide/database/mysql/add/index.md)） | 2026-11-24 | 官方一手文档；建库/账号/权限/随机密码/本地·所有人·指定 IP |
| BT-B | [宝塔官方文档·自动备份、同步与高级设置](https://docs.bt.cn/user-guide/database/mysql/advanced-and-backup)（[Markdown 源](https://docs.bt.cn/user-guide/database/mysql/advanced-and-backup/index.md)） | 2026-11-24 | 官方一手文档；备份/恢复/增量/远程/同步/守护/等保；含"验证操作结果"操作口径 |
| BT-S | [宝塔官方文档·SQLServer](https://docs.bt.cn/user-guide/database/sqlserver)（[Markdown 源](https://docs.bt.cn/user-guide/database/sqlserver/index.md)） | 2026-11-24 | 官方一手文档；远程纳管 + 建库账号 + 同步 |
| BT-P | [宝塔官方文档·PgSQL](https://docs.bt.cn/user-guide/database/pgsql/index.md) | 2026-11-24 | 官方一手文档；建库/用户密码/访问权限/备份/导入/管理员密码/双向同步 |
| BT-R | [宝塔官方文档·Redis](https://docs.bt.cn/user-guide/database/redis/index.md) | 2026-11-24 | 官方一手文档；DB0–DB15、Key/TTL 增删改、RDB 备份与恢复、远程纳管、清空库 |
| BT-L | [宝塔官方文档·SQLite](https://docs.bt.cn/user-guide/database/sqlite/index.md) / [添加与管理 SQLite 文件](https://docs.bt.cn/user-guide/database/sqlite/add-database-file/index.md) | 2026-11-24 | 官方一手文档；表浏览/行级增删改/批量操作/SQL 查询器/一键备份 |
| 1P-M | [1Panel 官方文档（v2, en）· MySQL](https://1panel.pro/docs/v2/user_manual/databases/mysql/) | 文档页面版权年份 2026；页面未给明确更新日期 | 官方一手文档；14 项目录 + 逐步说明；中文站 `1panel.cn/docs/...` 当前 404，故用官方英文站 |
| 1P-P | [1Panel 官方文档（v2, en）· PostgreSQL](https://1panel.pro/docs/v2/user_manual/databases/postgresql/) | 文档页面版权年份 2026；页面未给明确更新日期 | 官方一手文档；12 项目录 + 逐步说明 |

> 声明级数字 vs 一手实测：本表能力数来自官方**文档声明**，不是我对 1Panel/BT 运行的实测；不把"宝塔支持六类数据库"误写成"我实测通过六类连接"。日期以文档页面标注为准；1Panel 页面未提供精确更新日期，只标注版权年 2026。

### 1.2 能力逐项（BT = 宝塔面板，1P = 1Panel）

| # | 能力域 | BT 能力（原文摘录/准确转述） | 1Panel 能力（原文摘录/准确转述） | 竞品覆盖 |
| --- | --- | --- | --- | --- |
| A1 | 多引擎统一管理 | BT-O 原文：一个界面支持 MySQL、SQLServer、MongoDB、Redis、PgSQL、SQLite 六类，既能管本机也能纳管 RDS/远程库 | 1P-M/1P-P 分别有 MySQL/MariaDB、PostgreSQL 文档；其它页另有 Redis/MongoDB 目录 | BT 强；1P 多引擎 |
| A2 | 本机安装/服务接管 | BT-M：安装 MySQL；BT-O：本机安装；BT-B：守护进程异常自动拉起 | 1P-M §1.1：App Store 安装 MySQL/MariaDB 后自动出现在实例列表；1P-P §1.1 同理 | 两家都有 |
| A3 | 远程实例纳管 | BT-B：添加 RDS/其他服务器的地址、端口、类型、管理员账号、密码、备注 | 1P-M §1.2 Remote Server；1P-P §1.2 Remote Server | 两家都有 |
| A4 | 多实例切换 | BT-B：新库可建到远程实例；BT-O：远程统一管理 | 1P-M §1.3 / 1P-P §1.3：下拉切换实例 | 两家都有 |
| A5 | 创建数据库 | BT-A：填库名、编码（默认 utf8mb4）、用户名、随机密码、访问权限 | 1P-M §2 / 1P-P §2：库名、编码/用户名、随机密码、访问权限 | 两家都有 |
| A6 | 用户/账号创建 | BT-A：建库时创建登录用户；BT-B：高级设置用户管理，按服务器统一查看/添加用户 | 1P-M §2：Username；1P-P §2：Username | 两家都有 |
| A7 | 权限/访问来源 | BT-A：本地服务器 / 所有人（不安全）/ 指定 IP；BT-B：精细控制全局权限与访问主机 | 1P-M §8：Permissions，all hosts / specified IP；1P-P §8：设置绑定用户是否 superuser | 两家都有 |
| A8 | 改密/管理员密码 | BT-M：Root 密码修改；BT-B：同步后密码不可反查，需行尾改密 | 1P-M §3/§9：连接信息处 root password 与当前用户改密（两者不同）；1P-P §3/§9 同理 | 两家都有 |
| A9 | 库列表与元数据展示 | BT-S：筛选/检索，列表展示库名、用户名、密码、位置、备注 | 1P-M §4 Sync from Server：外部改动后刷新列表 | 两家都有；1P 侧重同步 |
| A10 | 从服务器同步/双向同步 | BT-B：从面板同步到服务器、从服务器同步到面板；BT-S：SQLServer 从服务器拉取库列表 | 1P-M §4 / 1P-P §4：Sync from Server | 两家都有（BT 双向更强） |
| A11 | SQL 控制台（图形化 GUI） | BT-B：phpMyAdmin 浏览器 SQL 管理；BT-O 把 GUI 列为核心能力 | 1P-M §5：phpMyAdmin / Adminer 跳转；1P-P §5：PGAdmin4 | 两家都有（外链但产品内可达） |
| A12 | 表结构/数据浏览编辑 | BT-L：SQLite 在线查看全部表、添加数据、全文搜索、行级更改/删除、批量操作；MySQL 走 phpMyAdmin | 1P：通过 1P-M §5/1P-P §5 的 Web 管理工具提供（文档未逐项列出表编辑） | BT 内置（SQLite）+ GUI；1P 依赖 GUI |
| A13 | SQL 查询器 | BT-L：管理窗口"新建查询"执行自定义 SQL；MySQL 走 phpMyAdmin | 1P：文档定义 WEB 管理工具跳转，由 phpMyAdmin/Adminer/PGAdmin4 提供 | 两家都有产品路径 |
| A14 | 导入/导出 | BT-A 描述：从备份文件恢复；BT-B：主列表备份列导入，服务器已有文件或本地上传 | 1P-M §7：Import Backup 上传本地文件或选已有备份；1P-P §7 同理 | 两家都有 |
| A15 | 备份（单库/定时/增量） | BT-B：全局自动备份开关、周期与保留份数；常规备份/增量备份生成 `.sql.zip`；BT-L：SQLite 一键快照 | 1P-M §6：mysqldump 备份，默认路径 `/opt/1panel/backup/database/mysql`；1P-P §6：pg_dump | 两家都有；BT 增量/定时更强 |
| A16 | 备份文件管理 | BT-B：文件名/存储对象/大小/时间，行尾恢复/下载/删除 | 1P-M §6/§7 / 1P-P §6/§7：备份与导入备份 | 两家都有；BT 明确列表管理 |
| A17 | 恢复 | BT-B：备份列表一键恢复；BT-A：从备份恢复 | 1P-M §7 / 1P-P §7：选已有备份或上传文件恢复 | 两家都有 |
| A18 | 慢查询/性能诊断 | BT 官方数据库总览未单列 MySQL 慢查询页；phpMyAdmin/GUI 与等保日志保存时间间接相关 | 1P-M §10–§14：Current Status（缓存命中率/索引命中率）、Performance Tuning、Logs、Slow query logs；1P-P 仅 Logs（未列状态/调优） | 1P 明确有；BT 不明确（文档声明级） |
| A19 | 变量/配置调优 | BT-B：等保加固基础设置（日志保存时间、等待/命令行超时、密码到期）、密码复杂度、限制登录；守护进程 | 1P-M §10/§12：手动编辑 my.cnf、表单化调优 index buffer/max connections、预设；1P-P §10：手动编辑 postgresql.cnf | 两家都有（BT 偏安全加固；1P 偏性能调优） |
| A20 | 数据库配置编辑 | BT-B：高级设置集中管理 | 1P-M §10 / 1P-P §10：配置文件编辑，错误配置可恢复默认 | 1P 明确；BT 高级设置声明级 |
| A21 | 端口修改 | BT-O/BT-B 未在数据库页声明；面板全局端口另有文档 | 1P-M §13 / 1P-P §11：设置界面直接改端口 | 1P 明确有 |
| A22 | 日志 | BT-B：等保日志保存时间 180 天（配置项，不是日志查看器）；面板日志另见总览 | 1P-M §14 / 1P-P §12：容器日志按时间过滤、实时 follow、下载；MySQL 另有慢查询日志 | 1P 明确有；BT 仅配置项 |
| A23 | 进程/会话管理 | BT 文档未见；1P 文档未见 | 同左 | 两家官方数据库页未声明（通常是 Web GUI 内部能力） |
| A24 | 锁/死锁分析 | BT 文档未见；1P 文档未见 | 同左 | 两家官方数据库页未声明（通常由 GUI/DBA SQL 完成） |
| A25 | 索引管理 | BT 文档未见独立页；1P-M §12 仅提 index buffer 性能参数 | 1P 调优参数而非表索引维护；表索引由 Web GUI 提供 | 官方页非核心声明 |
| A26 | 主从/复制状态 | BT 文档未见；1Panel 文档未见 | 同左 | 非本卡竞品共同核心；不列 P0 |
| A27 | 容量分析 | BT-L：SQLite 列表显示大小；BT-B 备份包显示大小 | 1P-P §useDb 在 kore 侧对照；1P 文档未明确库容量报表 | 声明级弱 |
| A28 | 服务健康/守护 | BT-B：守护进程检测异常停止自动重启 | 1P-M §11 Current Status 给性能指标 | 两家各有侧重 |
| A29 | 关联站点/绑定 | BT-B：高级设置"关联服务"，查看/切换数据库与站点对应关系 | 1P 文档未在数据库页声明 | BT 独有 |
| A30 | 安全加固 | BT-B：等保加固（日志保存/超时/密码到期/复杂度/失败登录锁定） | 1P-M §8 权限来源 IP；无对应合规页 | BT 独有 |

**竞品核心能力数**：按"两家都有或任一家明确作为数据库产品核心"统计，上表 A1–A22 共 **22 项**（A23–A30 为官方数据库页未共同声明的专项，不计入核心）。其中双方都覆盖 **17 项**（A1–A17），1Panel 在性能/状态/日志（A18/A21/A22）更强，宝塔在增量备份/双向同步/守护/关联站点/等保（A15/A10/A28/A29/A30）更强。

---

## 2. 我方能力面：源码事实盘点（不采信文档宣称）

### 2.1 方法面（`info.json` + 后端 `call.go`）

| 插件 | 版本 | info.json 声明方法数 | backend `Call` 动词 | 判定 |
| --- | --- | --- | --- | --- |
| db-mysql | 0.6.2 | 16（含 config.get/set；业务动词 14：instances/databases/query/exec/status/createDatabase/dropDatabase/createUser/changePassword/dropUser/grant/export/import/slowlog） | `internal/mysqlop/call.go` 逐项实现，`businessVerb` 仅接受 `db-mysql.` 前缀 | 方法名全部落地；"有方法"≠"有产品能力" |
| db-postgres | 0.6.1 | 19（含 config.get/set；业务动词 17：上列 14 + slowlog + backup/restore/backupList/backupDelete/backupDownload） | `internal/pgop/call.go` 逐项实现，`businessVerb` 仅接受 `db-postgres.` 前缀 | 方法名全部落地；`slowlog` 后端有但前端未提供入口（见 2.2） |

注意：`info.json` 把两个插件声明为 `conflicts`（互斥），与竞品"统一数据库页多引擎切换"的形态不同；用户不能同时装两个插件，只能靠前端 localStorage `kore.db.type` 切换已装的那一个。

### 2.2 前端真实能力（逐文件证据）

| 能力 | 对应源码位置 | MySQL | PostgreSQL | 判定说明 |
| --- | --- | --- | --- | --- |
| 连接实例列表/选择/可达性 | `web/db.js:490-566,1197-1237` | 有 | 有 | 卡片展示 host/port/version/reachable；MySQL 有 discover 自动检测与一键连接（`:364-489`），PG 无自动检测，靠插件配置（`:377-396`） |
| 连接设置 | `web/db.js:1254-1275` + `KoreShell.openConfig` | 有 | 有 | 走插件配置弹窗，密码脱敏 |
| 状态概览 | `web/db.js:567-584` + `status()` | 有 | 有 | MySQL 线程/运行时间/查询数/慢查询/最大连接；PG 连接数/库数/运行时间/缓存命中/命中块；静态数值，非时序列 |
| 库列表 | `web/db.js:585-618,1177-1196` | 有 | 有 | 支持 include_system；MySQL 返回字符串数组，PG 返回 name/size_bytes 但前端压平为名字（size 没展示） |
| 建/删库 | `web/db-l2.js:266-317` | 有 | 有 | 表单 + 手输库名确认；库名白名单，系统库禁删 |
| 用户列表/建用户/授权/改密/删用户 | `web/db-l2.js:358-595` | 有 | 有 | 列表来自 raw `query`（`mysql.user` / `pg_roles`）；权限 MySQL 9 种库级，PG 4 种库级；root / `pg_` 前缀禁删 |
| SQL 控制台（只读） | `web/db.js:990-1012` + `query()` | 有 | 有 | raw textarea，MySQL 仅 SELECT/SHOW/DESCRIBE/EXPLAIN；PG 仅 SELECT/SHOW/EXPLAIN/WITH；数据库参数可切（PG） |
| SQL 写入面板 | `web/db-mysql.js` / `web/db-postgres.js` | 有 | 有 | 单条写语句 + confirm + DDL 确认短语；5 个预设示例；多语句/元命令拒绝 |
| 表列表 | `web/db.js:620-648,1101-1143` | 有 | 有 | 从 `SHOW TABLES` / `pg_tables` 结果解析，仅 public schema（PG） |
| 表结构（列） | `web/db.js:649-725` | 部分 | 部分 | 只读列清单：MySQL `SHOW FULL COLUMNS`；PG `information_schema.columns` public schema；无索引/约束/外键/注释/DDL/统计信息 |
| 数据浏览/编辑 | `web/db.js` | 无 | 无 | 只能自己写 `SELECT`；无分页网格、无行内编辑/新增/删除按钮 |
| SQL 控制台体验 | `web/db.js:990-1012` | 部分 | 部分 | 单 textarea、Ctrl+Enter、无历史、无多标签、无语法高亮、无结果导出、无查询计划可视化 |
| 备份 | `web/db-l2.js:653-695` | 部分（export） | 有（backup） | MySQL `export` 仅 dump 到导出目录的 .sql 文件，无自动/定时/增量；PG backup 支持 custom/sql、压缩、指定表、schema-only |
| 导入/恢复 | `web/db-l2.js:336-356,697-744` | 部分（import） | 有（restore） | MySQL 只能从导出目录里的 .sql 导入，无上传、无备份列表、无恢复前快照；PG restore 有文件列表/快照/自动建库/确认 |
| 备份文件管理 | `web/db-l2.js:746-829` | 无 | 有 | PG 有列表/下载/删除/恢复；MySQL 没有对应备份文件面板 |
| 慢查询分析 | `web/db.js:770-931` + `slowlog()` | 有 | 无（前端不渲染） | MySQL 有 digest 聚合面板（阈值/条数/库过滤），但来源仅 `performance_schema`，不读 slow_query_log；PG 后端 `pg_stat_statements` 方法存在，`web/db.js:1022-1040` 明确 `if (!isPg())` 才渲染 → **用户点不到** |
| 配置/变量调优 | `web/db.js:1254-1275`（仅连接配置） | 无 | 无 | 没有 my.cnf/postgresql.cnf 编辑、没有性能参数表单、没有预设调优档 |
| 状态监控历史/日志 | `web/db.js:567-584` | 无 | 无 | 瞬时 status 卡片；无日志查看器、无历史曲线、无告警 |
| 远程实例纳管 | 插件 config（单 host/port） | 部分 | 部分 | 只能配"默认连接"+旧环境变量多实例，不是竞品那种"RDS/远程服务器实例库 + 建库时选目标实例" |
| 从服务器同步 | 无 | 无 | 无 | 没有 sync 方法，也没有 UI |
| 进程/会话/锁/死锁 | 无 | 无 | 无 | 源码未发现 |
| 索引/约束维护 | 无 | 无 | 无 | 没有专门 UI；只能 raw SQL 手敲（受写入面板白名单/确认约束） |
| 主从/复制状态 | 无 | 无 | 无 | 源码未发现 |
| 容量分析 | 部分 | 部分 | 部分 | PG `databases` 后端返回 size_bytes，db.js `loadDbs` 压平成名字不展示；MySQL 未见库大小入口 |
| 关联站点 | 无 | 无 | 无 | 源码未发现 |
| 安全加固 | 无 | 无 | 无 | 没有日志保存时间/密码复杂度/失败登录锁定等配置 |

> 结论：method 数量（16/19）看起来不低，但真正覆盖竞品 22 项核心能力的只有 A5/A6/A7/A8/A10 的一部分 + A11 的 raw SQL 替代 + A14/A15/A17 的部分形态；**核心数据库管理大量缺口是产品形态层面的，不是"再补几个 method"能掩盖的**。

---

## 3. 差距分级（用户日常高频 × 竞品都有 × 我方缺/弱）

排序原则：日常高频操作先补（建库后的下一步就是看表和数据、改数据、备份恢复），再补运维高频（慢查询/调优/日志），最后补差异化/合规。

| 级别 | 缺口 | 为什么要补（竞品+高频） | 补齐形态建议（新插件方法 + 前端面板 + Needed 后端能力） | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 表数据浏览/编辑（行级增删改、分页、筛选、排序） | BT SQLite 已内置行级增删改/批量操作，MySQL/PG 经 phpMyAdmin/PGAdmin 一步可达；这是"数据库管理"第一高频，我方只有 raw SQL textarea | 新插件方法：`tables`, `tableRows`(database,table,where,order,page,pageSize), `insertRow`, `updateRow`, `deleteRow`；前端：库→表→数据网格 + 行内编辑/新增/删除（按主键构造参数化 SQL，复用写入两级确认）；后端：显式 schema（列类型/主键/可空），参数化 DML，分页 count，标识符白名单，事务短小 | 大 |
| **P0-2** | 表结构管理（列/索引/约束/外键/注释/DDL 预览） | 竞品 GUI 默认能力；我方只有列清单（且 PG 限 public schema），改索引要手敲 DDL | 新插件方法：`describeTable`, `indexes`, `createIndex`, `dropIndex`, `alterColumn`；前端：表详情页 tabs（列/索引/约束/SQL 预览），DDL 用 SQL 写入面板的两级确认；后端：从 information_schema / SHOW CREATE 解析显式结构，索引变更走参数化/白名单 | 大 |
| **P0-3** | 完整 SQL 控制台（历史/多标签/结果导出/查询计划/语法提示） | 竞品具备 phpMyAdmin/Adminer/PGAdmin4 一体体验；我方只有单 textarea，用户每次重复输入 | 新插件方法：`queryHistory`（本地或 state 持久化）, `explain`(sql,database), `exportResult`(query/result,format)；前端：多标签 SQL 编辑器 + 历史下拉 + EXPLAIN 按钮 + 结果 CSV/JSON 导出；后端：EXPLAIN 白名单（只接受 SELECT 前缀）、结果序列化与分页上限 | 中 |
| **P0-4** | MySQL 备份恢复闭环（自动/定时/增量、备份列表、上传、下载、恢复前快照） | BT-B 明确常规/增量备份、周期/保留份数、列表恢复/下载/删除、本地上传；1P-M §6/§7 也有；我方 MySQL 只有 export/import 且无备份列表 | 新插件方法（对齐 PG）：`backup`, `restore`, `backupList`, `backupDelete`, `backupDownload`；增量/定时可经 scheduler task 或后端 cron-like（设计层先判轻壳边界）；前端：复用 `db-l2.js` PG 备份面板，扩到 MySQL；后端：mysqldump 参数化（--single-transaction/--routines/--triggers/增量标记）、恢复前快照、文件 root 限制 | 大（全量）/中（先对齐 PG 形态） |
| **P0-5** | PostgreSQL 慢查询入口缺失 + 两侧慢查询形态升级 | 1P-M §10–§14 明确慢查询日志、Current Status、性能调优；我方 PG 后端 `slowlog()` 已实现但 `db.js:1023` 故意不渲染，MySQL 面板只读 performance_schema 聚合 | 新插件方法：`slowlogConfig`(查看/设置 long_query_time / log_min_duration_statement), `slowlogEntries`(按时间/库过滤), `explainAnalyze`；前端：去掉 `if (!isPg())` 的入口门禁，PG 走 pg_stat_statements 面板 + MySQL 保留 digest；后端：PG 扩展可用性检测已具备，给前端可用状态与单位；慢日志文件读取需评估零侵入与权限，优先用 SQL 视图 | 中 |
| P1-1 | 实例纳管与切换（远程 RDS/多连接库） | BT-B/1P §1.2–1.3 都有远程服务器管理 + 实例切换 + 建库时选目标；我方只支持单 host/port + 旧环境变量多实例 | 新插件方法：`instances.add/update/remove`, `instances.test`；前端：实例管理弹窗与建库目标选择；后端：多实例配置 schema + 凭据脱敏 + 连接复用/短连接策略 | 中 |
| P1-2 | 状态/性能调优/配置编辑 | 1P-M §10–§12 明确 Current Status、表单化调优、配置编辑；BT-B 有守护/等保配置项；我方只有瞬时 status 卡片 | 新插件方法：`configGet`(my.cnf/pg 参数), `configSet`, `tuningPresets`, `statusHistory`；前端：设置页三个 tab（状态/调优/配置），调优预设；后端：配置白名单（禁止改危险参数）、备份回滚、变更审计 | 大 |
| P1-3 | 日志查看与下载 | 1P-M/1P-P §日志明确时间过滤/实时 follow/下载；我方无日志页（logs 插件是通用日志，不是数据库日志） | 新插件方法：`dbLogs`(instance,type,from,to,limit), `dbLogsDownload`；前端：日志面板（慢查询/错误/常规，时间过滤，实时刷新受控）；后端：优先 SQL 视图/容器日志 API，避免直接读宿主文件；零侵入边界评估 | 中 |
| P1-4 | 从服务器同步 / 双向同步 | BT-B 双向同步、1P §4 Sync from Server；我方无 sync 方法，shell/外部工具改库后 UI 与真实库会漂移 | 新插件方法：`syncFromServer`（只同步库列表/用户列表元数据，绝不同步明文密码）；前端：工具栏"同步"按钮 + 差异预览；后端：读系统目录/表，更新本地缓存，密码标 `<需重新设置>` | 中 |
| P1-5 | 库容量/对象统计 | 1P/MySQL status 有缓存命中/索引命中；PG databases 后端已有 size_bytes 但前端不展示 | 新插件方法：`databaseStats`(size, tables, rows, index_size)；前端：库列表显示大小 + 容量排行；后端：统一 MySQL `information_schema` / PG `pg_database` 查询 | 小 |
| P2-1 | 进程/会话/锁/死锁面板 | 竞品官方数据库页未共同声明，通常由 phpMyAdmin/PGAdmin 提供；运维排障有价值但非日常高频 | 新插件方法：`processes`, `locks`, `killSession`（需高危确认）；前端：进程/锁列表 + 一键 kill（手输确认）；后端：SQL 只读视图 + 高危 capability | 中 |
| P2-2 | 主从/复制状态 | 非两家官方数据库页共同核心；属于进阶运维 | 新插件方法：`replicationStatus`；前端：复制状态卡；后端：SHOW SLAVE STATUS / pg_stat_replication 只读解析 | 中 |
| P2-3 | 关联站点/安全加固/等保 | BT-B 独有关联服务、等保加固；非两家共同核心，但国内合规场景有价值 | 新插件方法：`siteBindings`, `hardeningGet/Set`；前端：站点关联与等保表单；后端：配置白名单 + 审计 + 回退 | 大 |

### P0 缺口 Top 5（一句话版）

1. **表数据浏览/编辑**：竞品一步可达，我方只能手写 SELECT/INSERT。
2. **表结构管理**：竞品看列/索引/约束/DDL，我方只有列清单且没有索引视图。
3. **SQL 控制台体验**：竞品有历史/多标签/GUI，我方是单 textarea + 结果表格。
4. **MySQL 备份恢复闭环**：竞品自动/增量/列表/上传/恢复，我方只有 export/import 两个裸方法。
5. **PG 慢查询入口 + 两侧慢查询形态**：竞品有慢查询日志/状态/调优，我方 PG 有方法没入口、MySQL 仅 digest 聚合。

---

## 4. 横向候选域（本卡不展开，下一步精确盘点）

| 候选域 | 一句话风险假设（需要下一步读代码确认） |
| --- | --- |
| site | 方法清单看着齐全（list/create/status/get/bindSSL/setRewrite/setProxy/...），但需确认是否只是"配置对象 CRUD"，缺站点文件浏览/部署/日志/SSL 续期/多 PHP 版本切换的实际产品流程 |
| waf | 仅 status/rules/logs/bans/ban/unban/toggle 7 个方法，需确认是否只是规则开关，缺防护大屏/规则组/报表/误报处置/白名单工作流 |
| monitor | 仅 system/sample/processes/disks/temperature，需确认是否只有即时采样，缺阈值告警/历史留存/告警通道/报表 |
| firewall | 方法多但偏端口/IP 规则增删改，需确认是否缺区域/服务模板/规则测试/入侵防御事件联动 |
| backup | 方法面广（create/list/restore/verify/retention/download/upload/jobs），需确认是否真的对接各插件的库/站点备份，而不是"对文件打包" |
| logs | 有 search/follow/rotate/aggregate/stats，需确认是否只是通用文件日志，缺数据库慢日志/应用日志结构化解析与告警闭环 |
| ssl | 有 issue/renew/import/expiring/verify，需确认证书生命周期是否完整（自动续期回调/部署到站点/失败重试） |
| container | 有 list/inspect/logs/stats/exec 等，需确认是否缺 compose 编排、镜像构建、健康检查修复、资源限制这类产品能力 |
| redis | 方法覆盖 Key/TTL/持久化/慢日志（bt-redis 的对照域），需确认是否具备 DB0–DB15 逻辑库切换和可视化 Key 编辑形态，而不只是 raw get/set |

---

## 5. 结论

- 竞品核心能力 **22 项**；双方共同核心 **17 项**。
- 我方方法数看似接近（MySQL 16 / PG 19），但按"用户能不能完成日常数据库管理任务"看，P0 缺口集中在**表数据/表结构/SQL 体验/MySQL 备份恢复/PG 慢查询入口**五项。
- 下一步不应继续用"门禁绿 / 方法数量 / 源码覆盖"论证完成；应按本卡 P0 逐项做产品形态补齐，并以"用户三步内完成一个真实数据库任务"作为验收。
