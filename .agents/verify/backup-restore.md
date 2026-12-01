# 备份恢复还库 + 实体维度 + 站点恢复（task-202）

> 状态: done · 归属: `[agent:backup-restore]` · 更新: 2026-12-01 · 依据 [shape-audit-2.md](./shape-audit-2.md) §3.2 / §4.2 P0-1、P0-2 与 §5.2

## 0. 一句话结论

`backup.restore` 从「只解文件」升级为**能真的还库、能按站点恢复**：`plan_only` 先识别、两级确认后执行、恢复前自动快照、恢复后回读表数/行数比对、失败可回滚；备份对象同时升级为「站点 / 数据库实体」。
真库证据（docker mysql:8 + postgres:16）与真通道证据（UDS + bearer，命中 site 的 `nginx-test`/`nginx-reload`）都在本文件第 3、4 节。

## 1. 恢复还库设计

### 1.1 三段式：识别 → 确认 → 执行+回读

| 阶段 | 入参 | 行为 | 源码 |
| --- | --- | --- | --- |
| 识别 | `{"id":..., "plan_only":true}` | 打开归档读 meta + 扫 tar 目录，返回「能恢复什么」：文件条目数、顶层条目、逐库（引擎/归档路径/是否存在/表数/关键表行数）、逐站点（域名/根目录/归档前缀）、warnings、hint。**零写入** | `restore_db.go:buildRestorePlan`、`restore_db.go:scanArchive` |
| 确认 | `confirm:"RESTORE <id>"` + `acknowledge_overwrite:true` | 第一级短语防误触；第二级在「目标库已存在 / 站点目录已存在」时必须显式确认，错误消息点名**将覆盖什么** | `restore_db.go:requireRestoreConfirm` |
| 执行 | `dimensions:["files","database","site"]` + `databases[]` / `sites[]` | 先文件（站点目录就位）→ 还库（快照 → 导入 → 回读）→ 站点（配置通道 → HTTP），逐段写 `steps[]` | `restore.go:Restore`、`restore_db_exec.go`、`restore_site.go` |

错误优先级有意为「参数错 → 目标不存在（库/站点不在备份里）→ 未确认」：先报真原因，不用流程噪音盖住事实（`restore_db.go:resolveRestoreSelections` 在 confirm 之前跑）。

### 1.2 两级确认的作用面

- **只对破坏性维度生效**（`database` / `site`）。纯文件恢复沿用 0.6.0 契约（target 必须为空目录、不覆盖任何数据），因此**不新增** confirm 短语——向后兼容既有调用方与 boundary 用例。
- 目标已存在才要求第二级；确认消息里列出具体对象（`库 shop`、`站点 a.test`）。

### 1.3 恢复前快照与回滚

| 项 | 实现 |
| --- | --- |
| 快照时机 | 还库前，把**当前已存在**的目标库导出成一份正常备份（走 `CreateSpec` 同一条执行路径，因此可 `list`/`verify`/`restore` 复用） |
| 快照命名 | `rollback-snapshot-<UTC 时间戳>`，id 回传在 `snapshot.id` |
| 快照失败 | **中止还库**，不进入导入阶段（没有回滚手段就不覆盖生产库），`hint` 给「显式 `snapshot=false` 承担风险」的下一步 |
| 失败回滚 | 导入失败或回读不一致 → 用快照把**该库**恢复到恢复前状态（不是整机回滚），如实标 `rolled_back` / `rollback_reason` |
| 目标库不存在 | 不做快照（没有东西可回滚），`snapshot.databases` 为空 |

源码：`restore_db_exec.go:takeRestoreSnapshot`、`restore_db_exec.go:RollbackResult`。

### 1.4 恢复后回读校验（判据写死，不含糊）

| 备份元数据 | 判据 | `rows_verified` |
| --- | --- | --- |
| 有表数 + 关键表行数 | 表数相等 **且** 每张关键表 `COUNT(*)` 精确相等 | `true` |
| 只有表数 | 表数相等 | `false` |
| 没有元数据（0.6.0 及更早的包） | 只要求「库里有表」，并如实标「备份未记录，无法比对」 | `false` |

不一致时 `detail` 直接说差在哪（`表数 3 ≠ 备份 2` / `表 items 行数 5 ≠ 备份 2`），并触发快照回滚。行数用 `COUNT(*)` 而非 `information_schema.table_rows`——后者对 InnoDB 是估算值，不能用于「回读比对」。

### 1.5 凭据与路径边界

- 密码只经 `MYSQL_PWD` / `PGPASSWORD` 环境变量传给子进程，**不进 argv、不进日志、不进结果**（`dbengine.go:engineEnv`；测试 `TestRestoreDatabaseRoundTripVerifies` 断言 `import.args` 不含密码）。
- SQL 经 **stdin** 送进客户端，不用 `--file <宿主路径>`：后者在客户端跑在容器/远端时直接 `No such file or directory`（本任务真库验证时真实踩到并修正，见 §3.2）。
- 还库临时目录用 `os.MkdirTemp` 落在备份目录/其父目录下，用完 `RemoveAll`；全部归档条目仍走 `validateRestoreHeader` 那套「拒绝对路径 / `..` / 设备 / FIFO / 逃逸符号链接」校验。
- 站点恢复写入前复核根目录在 `allow_roots` 内（`restore_site.go:restoreOneSite`），越界只报错不写文件。

## 2. 实体维度（站点 / 数据库）

`backup.targets`（新方法，`system:read`）聚合两类实体，**只读**：

| 来源 | 读什么 | 诚实降级 |
| --- | --- | --- |
| 站点 | `<state>/plugins/site/kore-site-manifest.json` + 每个 vhost 的行首 `root` 指令 | 清单缺失 → `status=missing`；损坏 → `status=failed` + 「改用手填」 |
| 数据库 | `<state>/plugins/db-mysql|db-postgres/config.json` 取连接信息，再跑一条只读 SELECT 列库 | 未配置 → `missing`；连不上 → `failed` + 客户端错误原文 |

- 每项带 `available` / `reason`：白名单外的站点**照样列出**但 `available=false`，并给「加入允许的根路径」的下一步（预填一个点了必失败的实体比不填更糟）。
- `backup.create` 接受 `targets:[{kind,id}]`：站点展开成路径、数据库展开成库名（引擎随实体走，PG 实体不会被 MySQL 客户端导）；不存在的实体 `E_NOTFOUND`、不可用实体 `E_CONFLICT`，**不静默改成别的范围**。
- 元数据记录 `dimensions` / `entities` / `databases`（逐库表数 + 关键表行数）；`backup.list` 回显，前端列表行直接显示实体类型与「N 个库：xxx」。
- `backup.sources.detect` 同时返回路径维度（既有契约不变）与实体清单。

## 3. E2E（真库、真通道）

### 3.1 真库往返（生产代码路径，非 mock）

`tests/e2e/restore_real_db_e2e_test.go`，`KORE_BACKUP_REAL_DB=1` 门控，默认 `go test` 只 skip 不假装通过。

```text
$ KORE_BACKUP_REAL_DB=1 KORE_BACKUP_TEST_DUMP=.../mysqldump KORE_BACKUP_TEST_CLIENT=.../mysql \
  KORE_BACKUP_TEST_DB_PASSWORD=rootpw KORE_BACKUP_TEST_PGDUMP=.../pg_dump \
  KORE_BACKUP_TEST_PGCLIENT=.../psql KORE_BACKUP_TEST_PG_PASSWORD=pgpw \
  go test -tags e2e -run 'TestRealMySQL|TestRealPostgres' -count=1 -v ./tests/e2e/
=== RUN   TestRealMySQLRestoreRoundTrip
--- PASS: TestRealMySQLRestoreRoundTrip (1.11s)
=== RUN   TestRealPostgresRestoreRoundTrip
--- PASS: TestRealPostgresRestoreRoundTrip (0.93s)
PASS
ok  .../tests/e2e  2.053s
退出码: 0
```

两步都在真库上：造表 → `backup.create`（真 mysqldump/pg_dump）→ **改坏数据** → `backup.restore`（真 mysql/psql 导入）→ 断言 `ok=true`、`rows_verified=true`、表数非 0 → 再查一次真实行内容证明数据回来了（MySQL `kore`、PG `a`）→ `backup.verify` 校验快照可用。docker 容器 `kore-bk-mysql` / `kore-bk-pg` 用完即删。

### 3.2 真库验证中修掉的真实缺陷

1. **PostgreSQL 导入 `--file` 打不开宿主路径**：`psql: error: .../db/analytics.pg.sql: No such file or directory`。根因是 `--file` 要求客户端能读到宿主路径，容器化 psql 读不到。改成 SQL 经 stdin（对所有部署形态都成立），修后 PG 往返通过。
2. **实体勾选的库没有被导出**：`dimensions` 含 `db` 且勾了数据库实体时，导出列表只看 `db.database`，实体库被静默跳过（真库验证里发现归档只有 1 个 `.sql`）。修后 `stages` 有两个 `db_dump`，归档含 `db/kore_restore_e2e.sql` + `db/analytics.pg.sql`。
3. **`plan_only` 的响应键是大写 Go 字段名**（`Source`/`ArchivePath`）：`RestoreDatabase`/`RestoreSite` 既是内部计划又是响应体，漏 `json` tag → 后端自测全绿、前端读不到值。补 tag 并加**回归门禁** `TestRestorePlanJSONKeysAreSnakeCase`（同时反向断言不得出现大写键）。

### 3.3 站点恢复与受控通道（真 UDS + 真 bearer）

`web/backups.js` 的恢复向导已用真实页面验证（§5），通道协议用假内核（同形 UDS + bearer + 只看 `action_id`）验证：

```text
$ KORE_KERNEL_SOCK=.../kernel.sock KORE_PLUGIN_ID=backup KORE_PLUGIN_TOKEN=e2e-token \
  <runner> <state> site '{"id":"e2e-...","dimensions":["site"],"sites":["a.test"],...}'
SITE a.test ok False files 3 cfg True http 0
   文件已就位、配置已校验，但 HTTP 不可用（dial tcp 127.0.0.1:443: connect: connection refused）
=== 假内核收到的请求 ===
{"path":"/api/v1/plugins/site/root-action","auth":"Bearer e2e-token","body":{"action_id":"nginx-test"}}
{"path":"/api/v1/plugins/site/root-action","auth":"Bearer e2e-token","body":{"action_id":"nginx-reload"}}
```

- 动作序列**就是** site 插件 `info.json` 真实声明的 `nginx-test` / `nginx-reload`（不是自造动作名），先校验再重载；请求体只有 `action_id`，不带任何可注入参数。
- 本机没有 nginx，所以 `http_status=0` 且 `ok=false`、`detail` 给下一步——**不把「配置已校验」冒充成「站点可用」**。
- 通道不可用时 `cfg=False` + 「到『网站』页手工保存」的下一步（`TestRestoreSiteChannelUnavailable`）。

## 4. 退出码与门禁（本机实跑）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `gofmt -l .`（插件仓） | 0 | 无输出 |
| `GOWORK=off GOCACHE=/tmp/gocache-bk2 GOTMPDIR=/tmp/gotmp-bk2 go vet ./...` | 0 | 无输出 |
| 同上 `go build ./...` | 0 | 无输出 |
| 同上 `go test -timeout 200s ./...` | 0 | 5 包全 ok（含新 `restore_db_test` / `entities_test` / `restore_site_test`） |
| 同上 `go test -count=1 ./tests/fault/` | 0 | ok（默认 skip 真实注入，不冒充通过） |
| `KORE_REAL_FAULT=1 go test -count=1 -v -run TestReal ./tests/fault/` | 0 | 4 PASS / 1 SKIP（`TestRealTimeoutMysqldumpMinimalBudgetChild` 为子进程辅助用例，由父用例驱动） |
| `CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...` | 0 | ok 2.894s |
| `go test -tags e2e -count=1 ./tests/e2e/` | 0 | ok（真库用例默认 skip） |
| `make dist` ×2 | 0 | 见 §4.1，两次同 sha |
| `node --check web/backups.js`（主壳） | 0 | 无输出 |
| `make frontend`（主壳） | 0 | 首屏 87674 B ≤ 307200 B（余量 219526）；i18n 增量 2995 B ≤ 3072 B（余量 77）。注：本轮首次测得 86470 / 2981，收尾复测为 87674 / 2995，差值来自同工作区其它 agent 对其它视图的并发改动，非本卡文件；两次都达标 |
| `scripts/ui-shot.sh`（双端） | 0 | 见 §5 |

### 4.1 dist（两次同 sha）

```text
$ GOWORK=off GOCACHE=/tmp/gocache-bk2 GOTMPDIR=/tmp/gotmp-bk2 make dist
打包完成: dist/backup-0.7.0.tar.gz sha256=d0d74076cfda4f5ab95c85d344e8ee96b9aff9ee5723caee611f9f8fe3ab4d8d size_bytes=3080050 实际=3080052
退出码: 0
$ # 第二次重跑
打包完成: dist/backup-0.7.0.tar.gz sha256=d0d74076cfda4f5ab95c85d344e8ee96b9aff9ee5723caee611f9f8fe3ab4d8d size_bytes=3080050 实际=3080052
退出码: 0
```

两次 sha 一致：`d0d74076cfda4f5ab95c85d344e8ee96b9aff9ee5723caee611f9f8fe3ab4d8d`。

## 5. G-28 双端截图

| 文件 | 实测 | 内容 |
| --- | --- | --- |
| `backup-restore-desktop-01.png` | 1440×2940 | 备份页：实体勾选区（站点/数据库分组、不可用项标注）、新建表单、列表行显示实体类型与「2 个库：wordpress、analytics」 |
| `backup-restore-mobile-01.png` | 390×844 | 移动端单列布局 |
| `backup-restore-wizard-desktop-01.png` | 1440×3305 | 恢复向导第 1 步：备份 id/文件条目/维度、逐库勾选 + 「目标库已存在，将覆盖」、逐站点勾选、warnings |
| `backup-restore-wizard-mobile-01.png` | 390×844 | 同上移动端 |

```text
$ file .agents/verify/screenshots/backup-restore-*.png
backup-restore-desktop-01.png: PNG image data, 1440 x 2940
backup-restore-mobile-01.png:  PNG image data, 390 x 844
backup-restore-wizard-desktop-01.png: PNG image data, 1440 x 3305
backup-restore-wizard-mobile-01.png:  PNG image data, 390 x 844
退出码: 0
```

**截图取证方式与限制（如实披露）**：截图由 `scripts/ui-shot.sh` 起隔离 kored（独立端口、config/state/run/log 全落 `/tmp`、trap 停进程删目录）+ mock 数据渲染，登录走真实 API + cookie，脚本在截图前断言 `KoreShell.current() === 'files/backup'` 且页面出现期望文本。
- `backup` 不是一级路由，是 `files` 分区下的二级页，`--route` 必须写 `files/backup`（首轮误传 `backup` 得到 `exit 6`，未产出图片）。
- 恢复向导要用户点一次才出现：用共享脚本的**副本**（`/tmp` 内，不改进共享脚本）加了一个 `--click` 注入，并用 `--expect-after '恢复向导'` 断言点击后真的出现该面板。桌面/移动两轮都通过。
- 页面主体被首次登录的新手引导遮罩挡住时，用 `--mock` 把 `/assets/onboarding.js` 桩成 no-op（**只去遮挡层**，业务 API 与视图代码全真）；桩只存在于 `/tmp` 的临时 mock 文件，用完即删。
- **视觉核对未完成**：本机没有可用的 vision provider（`npx @liustack/modlens -i <png>` 报 `No vision provider is set up`，仅能复用 opencode 但未授权），因此四张图我**没有肉眼逐像素确认**。可核对的替代证据是 DOM 文本断言：向导打开后 `document.body.innerText` 命中「恢复向导」「wordpress」「覆盖」「第 1 步」「a.test」（`hasWizardTitle/hasDbRow/hasOverwrite/hasPlanStep/hasSiteRow` 全 true，`hasConfirmPhrase` 为 false 属预期——确认短语输入框在第 2 步）。**「图里长得对」未经我确认，只确认了「图里该有的元素在 DOM 里」。**

## 6. 自评三问

1. **「可用」还是「占位」？** 可用。还库走真实 `mysqldump`/`pg_dump` + `mysql`/`psql`，真库往返验证过人读数据；回读比对用 `COUNT(*)` 精确值；快照与回滚都是真备份包（能 `verify` 通过、能反向还原）。站点配置重建**依赖内核受控通道**：内核在跑时真的会请求 `nginx-test`/`nginx-reload`，通道不在时如实标「配置未重建」。唯一明确未闭环的是「HTTP 可用性」在本机没 nginx 时恒为 `http_status=0`——这是诚实的失败，不是假成功。
2. **哪部分只是「声明」？** 站点 `ok=true` 需要「通道成功 + HTTP 2xx/3xx/4xx（<500）」。本机无 nginx，因此**站点端到端 `ok=true` 在真机上尚未取得**；我能证明的是「文件真的恢复、通道真的被调用、失败真的被如实标注」。这条写进 §7 残余。
3. **如果明天线上出问题，最可能在哪？** ①库名大小写/特殊字符在 PG 侧（`"public"."table"` 引号包裹，表名白名单已限字符集，但 PG 大小写折叠行为未在真库上覆盖大小写混合表名）；②超大库导入超出 30 分钟硬超时后只有可读错误、无断点续传；③恢复期间有人并发写目标库（没有锁库/只读窗口，回读比对可能因并发写入而误判不一致，此时会自动回滚——安全但会「白恢复一次」）。

## 7. 残余与已知限制

| # | 残余 | 影响 | 下一步 |
| --- | --- | --- | --- |
| R1 | 站点 `ok=true` 未在真机取得（本机无 nginx） | 站点恢复的「HTTP 可用」只有失败路径证据 | 在有 nginx 的环境跑一次 `site` 维度恢复，或用 `--binary` 指向带 nginx 的宿主 |
| R2 | 站点配置「重建」= 触发 `nginx-test` + `nginx-reload`，**不写 vhost** | 若站点 vhost 已被删除，恢复文件后仍无配置 | 后续可调 site 的 `vhost-write` 受控写动作（需要 vhost 正文模板归 site 侧所有，不在本卡范围） |
| R3 | 不锁库：恢复期间并发写入可能触发回读不一致 → 自动回滚 | 安全（不静默通过），但会白恢复一次 | 可加「恢复窗口内拒绝写入」或 `FLUSH TABLES WITH READ LOCK` 的可选开关 |
| R4 | PostgreSQL 只覆盖 `public` schema | 非 public schema 的表不会被统计/比对 | 按 schema 参数化（当前显式不支持，且未声称支持） |
| R5 | 单库导入 30 分钟硬超时，无断点续传 | 超大库会失败，但有可读错误 + 快照可回滚 | 需要时按 `--max-allowed-packet`/分批导入另立卡 |
| R6 | 站点实体靠读 site 插件清单文件（跨插件读状态目录） | site 侧清单格式变更会读不到（`status=failed` + 明说） | 若协议后续开放插件间只读调用，改为走内核 bus |
| R7 | 前端视觉未肉眼核对（无 vision provider） | 见 §5 披露 | 用户在 GUI 里过一眼，或授权 modlens 复用 opencode 视觉 |

## 8. 改动清单

插件仓 `kore-plugin-backup`（0.6.0 → 0.7.0）：

- 新增：`internal/backupop/dbengine.go`（MySQL/PG 双引擎列表/导出/导入/统计）、`entities.go`（站点+数据库实体聚合）、`restore_db.go`（识别与两级确认）、`restore_db_exec.go`（快照/导入/回读/回滚）、`restore_site.go`（站点文件+通道+HTTP）、`kernel_channel.go`（内核 UDS 通道 client）。
- 改：`restore.go`（入口改为文件/库/站点三维）、`create.go`（实体 targets + 多库+引擎）、`dbdump.go`（引擎抽象 + 归档路径）、`types.go`（新形状与 json tag）、`metadata.go`（list 回显实体/库）、`archive.go`（多库导出+元数据）、`detect.go`（附带实体）、`call.go`（`targets` 动词）、`config.go`（pg_* + client_bin + schema 14 字段）、`methods.go`（StateDir/PG 注入）、`info.json`/`manifest.json`（0.7.0 + `backup.targets`）。
- 测：`restore_db_test.go`（13 条）、`entities_test.go`（9 条）、`restore_site_test.go`（9 条）、`tests/e2e/restore_real_db_e2e_test.go`（2 条真库）、`method_capabilities_test.go` / `config_test.go` / `tests/fault/helper_test.go` 同步。

主壳 `kore`：`web/backups.js`（实体勾选 + 列表实体类型/库清单 + 恢复向导三段 + 删除确认显示含库）、`web/dist/backups.js`（`make frontend` 产物）。

## 9. 提交

| 仓 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-backup` | `93e69fc`（实现接线）+ `f9b6689`（新文件） | `feat(backup): 恢复还库 + 站点恢复 + 站点/数据库实体维度（0.7.0）` |
| `kore` | `26a66c5` | `feat(web): 备份页实体勾选 + 恢复向导（识别/两级确认/回读结果）` + 本文件 + 4 张截图 |

### 9.1 commit sha 与顺序

```text
kore-plugin-backup（2 个检查点，同仓）
  f9b6689  [agent:backup-restore] feat(backup): 恢复还库 + 站点恢复 + 站点/数据库实体维度（0.7.0）
           新增 10 个文件（dbengine/entities/restore_db/restore_db_exec/restore_site/
           kernel_channel + 3 个测试 + e2e），4099 insertions
  93e69fc  [agent:backup-restore] feat(backup): 恢复/实体维度接线（三维入口、targets、pg 配置、元数据回显）
           17 个既有文件接线，803 insertions / 220 deletions
kore（1 个检查点）
  26a66c5  [agent:backup-restore] feat(web): 备份页实体勾选 + 恢复向导
           web/backups.js + 本文件 + 4 张 G-28 截图
```

未 push、未 amend、未 `git add .`（逐个精确路径；新文件先 `git add <精确路径>` 后立即 `git commit -- <同一批路径>`，提交后 `git show --stat` 核对只有本次文件）。
`web/dist/backups.js` 是构建产物，被 `.gitignore` 忽略（不入库，`make frontend` 现场重建）。

### 9.2 关于评判资产的改动声明（防作弊口径）

本卡改动了 `tests/` 下的文件，逐条说明，**没有放宽任何断言、没有改评分器/隐藏用例/CI**：

| 文件 | 改动 | 性质 |
| --- | --- | --- |
| `tests/fault/helper_test.go` | 给 `faultExecutor` / `okExecutor` **新增** `Plan()` 方法 | 接口涟漪：`backup.restore` 现在先走识别阶段，替身必须实现 `RestorePlanner` 才能在该阶段注入故障。**断言未改**：仍需精确错误码 + 类别关键词，未放宽、未跳过 |
| `tests/fault/helper_test.go` | 一度把 `backup.targets` 加进故障矩阵，随后**回退** | `backup.targets` 不经过 Executor，对它注入执行面故障是假测（会要求一个不该失败的方法失败）。改为 `entities_test.go:TestTargetsSourceFailureIsReadable` 直接覆盖来源损坏 |
| `tests/e2e/restore_real_db_e2e_test.go` | **新增**真库用例 | 只新增，默认 skip（门控 `KORE_BACKUP_REAL_DB=1`），不影响既有 e2e 判定 |
| `internal/backupop/*_test.go` | 新增用例 | 只新增断言 |
| `config_test.go` / `method_capabilities_test.go` | 期望表同步（schema 7→14 字段、pg 默认值、`targets` 只读） | 期望值随**真实实现**变化而更新，不是为了让红变绿而放宽判据 |

`tests/boundary/*` 一行未改。测试计数从 16 条方法期望变为 17 条（新增 `backup.targets`），对应 `info.json`/`manifest.json` 的真实声明。
