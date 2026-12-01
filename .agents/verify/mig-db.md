# task-185 · 数据库迁移导入（解析 / 预览 / apply 回读 / 页签模块）验收

- 执行者：`mig-db`（implementer）
- 日期：2026-12-01
- 结论：**代码、解析、预览、apply（幂等/回滚/回读）、HTTP 契约、Docker E2E 全部通过**；前端页签模块已交付但**尚未接线进主壳导航**（按任务卡「只新建文件、不改既有文件」），接线行见 §6；因此 UI 的 G-28 双端截图未执行（原因见 §9）。
- 写域：**只新增文件**，未修改任何既有文件（`git status --short` 中无 `M` 条目）。

| 文件 | 行数 | 作用 |
| --- | --- | --- |
| `internal/core/httpapi/siteimport_db.go` | 1563 | 只读 SQLite 页读取器 + 面板表结构识别 + 预览计划 + apply 编排（预检/幂等/回滚/回读） |
| `internal/core/httpapi/handlers_migrate_db.go` | 590 | 两个 HTTP 端点、`registerMigrateDB()`、插件受控写通道 `pluginMigrateDBOps` |
| `internal/core/httpapi/siteimport_db_test.go` | 1059 | 解析/预览/apply/HTTP 单测 + `mysql:8` / `postgres:16` Docker E2E |
| `web/migrate-db.js` | 493 | 自包含页签模块 `window.KoreMigrateDB = { mount, render }` |

## 1. 解析：宝塔 / 1Panel 元数据库（只读）

- 入口：`loadPanelDB(path, panel)`；路径必须是绝对路径，`os.ReadFile` 只读打开，**不写源面板任何文件**。
- **不引入 SQLite 依赖**（G-02）：文件内自带只读页读取器 `sqliteFile`，覆盖
  - 16 字节文件头 + 页大小/保留区/编码校验（UTF-8 / UTF-16LE / UTF-16BE）；
  - table B-tree（页类型 13 叶子 / 5 内部）+ 溢出页拼接；
  - record 解码（serial type 0–9、12+ blob、13+ text）；
  - `INTEGER PRIMARY KEY` 在 record 里是 NULL，关联时回退到 rowid（1Panel 的 `database_id` 关联依赖它）。
  - 索引 B-tree（页类型 2/10）与 WITHOUT ROWID 表不在读取面内，遇到返回可读错误，**不返回猜测结果**。
- **面板识别**：显式 `panel` 参数 > 路径特征（`/www/server/panel` / `1panel`）> 是否存在 `database_users` 表 > 兜底宝塔。
- **宝塔 `data/default.db`**：`databases` 表，列 `name` / `username` / `type` / `charset`；账号内联在同一行。
  **`password` 列完全不读取**（列名命中也不取值），只标「需重置口令」。
- **1Panel `db/1Panel.db`**：`databases`（库）+ `database_users`（账号，`database_id` 关联库 id，也支持直接写库名）；
  `type` 列逐行判定 `mysql` / `postgres`。系统库（`information_schema`/`mysql`/`sys`/`performance_schema`/`postgres`/`template0`/`template1`）过滤。
- **上限**：源文件 ≤ 64 MiB、表 ≤ 64、单表行 ≤ 4096、库 ≤ 200、单库账号 ≤ 32；超限给可读错误。
- **异常类型**（fixture 单测覆盖）：截断文件（<100 字节 / 页被截断）、非 SQLite 魔数、空库（有效 SQLite 但无表）、相对路径。
- **WAL 提示**：源库旁存在非空 `-wal` 时给警告「最近未 checkpoint 的记录可能不在主文件里」，不静默按旧数据迁移。

## 2. 预览：能不能搬 + 为什么 + 怎么办

`POST /api/v1/migrate/db/preview`（`system:admin`），请求 `{path, panel, instance}`，只读：

1. 解析源库 → 每个库给出 `engine / charset / users`；
2. 目标端逐引擎探测：插件是否安装/启用（`Backend.Plugin`）、实例列表与连通性（`<plugin>.instances`）、现有库清单（`<plugin>.databases`）；
3. 逐库状态：`ready`（可搬）/ `exists`（已存在→跳过）/ `blocked`（不可搬，带 `reason` + `hint`）。

状态判定顺序：库名合法性（MySQL `^[a-zA-Z0-9_]{1,64}$`、PG `^[a-zA-Z0-9_]{1,63}$`）→ 插件未装/未启/实例不可达 → 目标库列表读取失败 → 同名库已存在 → 可搬。
账号计划同口径：MySQL 用户名 ≤32、host 白名单；PG 拒绝 `pg_` 前缀与 `postgres` 保留账号；**所有账号 `password_reset=true`**。

## 3. apply：建库 / 建账号 / 授权 / 回读 / 回滚

`POST /api/v1/migrate/db/apply`（`system:admin`），请求 `{path, panel, instance, databases:[{name, engine}]}`。

- 顺序固定：**预检（只读目标库列表）→ 建库 → 建账号 → 授权 → 回读**，任一步失败按逆序回滚。
- **幂等**（插件已有「先查后建」）：
  - 库已存在 → `created=false` → 记 `skip`，**不改动现有库、不补账号、不补授权**；
  - 账号已存在 → `created=false` → 记 `skip`，**不改口令、不补授权**；
  - 重复 apply 同一批库：全部跳过、零新建（单测 + E2E 各验证一次）。
- **口令策略**（G-30 延伸）：不读源库口令；给新建账号生成一次性随机临时口令（`crypto/rand`，base64url，32 字符），**只在当次插件调用里出现，不回显、不落日志、不进响应**；结果里标 `password_reset=true` 并要求用户到「数据库」页重置后使用。
- **默认授权**（两侧插件白名单内的最小可用集合）：
  - MySQL：`SELECT/INSERT/UPDATE/DELETE/CREATE/DROP/ALTER/INDEX`；
  - PostgreSQL：`CONNECT/CREATE`。
- **回读**：apply 结束后再次调用 `<plugin>.databases`（即 `SHOW DATABASES` / `pg_database` 语义），逐库标 `readback=exists|missing`；`missing` 视为失败并回滚。
- **回滚**：本次新建的账号逆序 `dropUser` → 本次新建的库逆序 `dropDatabase`（`confirm=true`），逐条记 `rollback` 步骤；回滚失败的对象列进 `warnings` 提示手工删除。授权不单独 revoke（插件无此方法）：**只对本次新建账号授权**，账号被删后授权随之消失，因此不存在「授权残留」。
- **HTTP 状态契约**：
  - 预检失败（参数/源文件/目标不可用/勾选库不存在）→ `400 E_INVALID`，**零写入**；
  - 写入开始后失败 → `200` + `{applied:false, message:"…已回滚 n 个…", steps:[…含回滚…], rolled_back:n}`，让前端能看到回滚了什么；
  - 成功 → `200` + `{applied:true, created_databases, created_users, skipped, steps, manual_steps}`。
- **超时**：预览 15s、apply 120s（请求级 ctx）；上限：单次 ≤200 库、请求体 ≤64 KiB。

## 4. 前端页签模块（自包含，不改 `web/migrate.js`）

- 对外契约：`window.KoreMigrateDB = { mount(el), render(el) }`（同一实现；`render` 是主壳 `KoreShell.view` 懒加载工厂调用的方法名）。返回 `{destroy}`。
- 交互：源库路径 + 面板（自动/宝塔/1Panel）+ 可选实例 → 「预览能否迁移」→ 目标端状态卡（插件/实例/连通性 + 怎么办）→ 逐库表格（勾选、状态徽标、原因/怎么办、账号列表带「需重置口令」）→ 页面内二次确认 → 「确认导入」→ 进度条 → 结果表（步骤/对象/结果/说明/回读，含跳过与回滚行）+ 手工步骤。
- 安全：全部 `textContent` 构造，无 `innerHTML`；CSRF 走 `kore_csrf` cookie + `X-Kore-CSRF`；错误展示 `message + detail`（怎么办）。
- 响应式：`auto-fit` 表单栅格、表格横向滚动、44px 触摸目标、640px 断点。

## 5. 命令与退出码（本机 2026-12-01）

```text
$ mkdir -p /tmp/gocache-migdb /tmp/gotmp-migdb
$ GOCACHE=/tmp/gocache-migdb GOTMPDIR=/tmp/gotmp-migdb go build ./...
exit=0
$ GOCACHE=/tmp/gocache-migdb GOTMPDIR=/tmp/gotmp-migdb go vet ./internal/core/httpapi/
exit=0
$ GOCACHE=/tmp/gocache-migdb GOTMPDIR=/tmp/gotmp-migdb go test -count=1 -timeout 600s ./internal/core/httpapi/...
ok  github.com/pengtang1024/kore/internal/core/httpapi  23.553s
exit=0
$ node --check web/migrate-db.js
exit=0
$ gofmt -l internal/core/httpapi/siteimport_db.go internal/core/httpapi/handlers_migrate_db.go internal/core/httpapi/siteimport_db_test.go
（空输出 = 已格式化）
```

单测覆盖：`TestLoadPanelDBBT`、`TestLoadPanelDBOnePanel`、`TestLoadPanelDBCorruptAndEmpty`、`TestParseSQLiteColumns`、`TestBuildMigrateDBPreview`、`TestRunMigrateDBApplySuccess/Idempotent/Rollback/RollbackGrant/Precheck`、`TestMigrateDBRoutes`。

## 6. 接线行（本卡未改既有文件，由承接人落地）

1. `internal/core/httpapi/server.go:457` 之后（与 `registerSiteImportRoutes()` 同段）加一行：

   ```go
   server.registerMigrateDB()
   ```

2. `Makefile:85` 的 `WEB_SRC_FILES` 追加 `migrate-db.js`（否则 `make frontend` 不拷贝、`web/dist` 与 embed 里没有该文件）。

3. `web/app.js` 的 `SHELL_VIEWS`（`migrate:` 那一行，约 1875 行）之后加一条：

   ```js
   'migrate-db': ['KoreMigrateDB', '/assets/migrate-db.js', 'nav.migrateDb', '数据库迁移'],
   ```

   并在 `web/i18n/zh-CN.js` / `web/i18n/en-US.js` 的 `nav` 段补 `migrateDb` 文案；若要从旧 hash 深链进入，再在 `LEGACY_SUB` 加 `'migrate-db': ['settings','governance']`。

4. 若更希望并进「配置迁移」页的页签（而不是独立导航项）：在承载 `migrate` 视图的 hub 里把 `migrate-db` 登记成该 tab 内的 section，挂载时调用 `window.KoreMigrateDB.mount(box)` —— 不需要改 `web/migrate.js`。
5. 接线后需要 `make build` 并重启 `kored`（静态资源编进二进制）。

## 7. Docker E2E

- 环境：`docker 29.7.2`；镜像 `mysql:8`（`sha256:a81d04…0902`）、`postgres:16`（`sha256:408529…b6e8cc`）。
- 执行面：容器内 `mysql` / `psql` 客户端**模拟插件执行面**（真实建库、建账号、`GRANT`、回读），迁移编排仍走本卡的 `migrateDBOps` 接口；不启动插件进程。
- 用例：预置同名库 → apply：同名库 `skip`、新库建成功、账号创建、授权生效（`SHOW GRANTS` / `has_database_privilege` 读真值）、回读 `exists`；第二次 apply 全部跳过。
- 结果（`-v` 单跑）：

  ```text
  --- PASS: TestMigrateDBApplyE2EMySQL (7.27s)
  --- PASS: TestMigrateDBApplyE2EPostgres (2.21s)
  ```

- skip 口径（打印原因）：`docker` 命令不存在 / 守护进程不可用 / 本地没有对应镜像（拉取需联网）；`KORE_MIGDB_E2E=0` 可显式关闭。MySQL 额外等日志里第二次 `ready for connections`，避开 entrypoint 临时实例的重启窗口。

## 8. 提交

- 代码 + 测试 + 前端：`cce1adf6bd452b49b19d3a9fa0ee52a1aa64a8d1` `[agent:mig-db] feat(migrate): 数据库迁移导入（只读解析宝塔/1Panel 元数据库 + 预览 + apply 建库/建账号/授权/回读/回滚 + 页签模块）`
- 本验收报告：紧随其后的 `[agent:mig-db] docs(verify): task-185 数据库迁移验收（解析/预览/apply/E2E/接线行）` 提交（sha 见 `git log -- .agents/verify/mig-db.md`，不在文件内自引用）
- 未 push、未 amend、未 `git add .`。

## 9. 残余与边界（未验证 / 明确不做）

1. **UI 未接线、未过 G-28 双端截图**：模块按要求只新增文件，未进 `app.js` 导航、未进 `make frontend` 清单，因此跑不起真实页面；接线（§6）后需补 PC 1440×900 + 手机 390×844 截图与产品自评。当前不声明 UI 完成。
2. **面板版本差异**：识别依赖 `databases` / `database_users` 的稳定列名；若某版本改了列名，会返回「没有识别到数据库记录」并给提示，不静默漏库（不会误报成功）。
3. **只读面限制**：WITHOUT ROWID 表、索引 B-tree、加密/损坏页不支持；WAL 未 checkpoint 的数据可能缺失（有警告）。
4. **表数据不迁移**：本功能只建库/账号/授权；数据需用数据库插件的导出/导入（结果里已列手工步骤）。
5. **临时口令不回显**：重置前账号不可用是安全默认；若用户忘记重置，需到数据库插件改密。
6. **E2E 依赖本机 docker 与镜像**；CI 无镜像时自动 skip，属预期（非静默跳过，会打印原因）。
7. **主壳内存预算**：解析把源文件整读进内存（≤64 MiB 上限）；面板元数据库正常 <5 MiB，符合 16 MiB 主壳预算场景，但极端大库不适用。
8. **文件体量**：`siteimport_db.go` 1563 行（含内置 SQLite 读取器约 600 行）；受写域限制未再拆分，后续可拆成 `sqlite_readonly.go`。
9. 未跑全仓 `make check`（非本卡验收命令；跨仓门禁由 lead/verifier 统一跑）。
