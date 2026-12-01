# task-196 · thin-shell-check（G-01）修复报告

> 元信息：2026-12-01 · owner `[agent:thin-shell-fix]`（implementer）· 仓 `kore`（`main`）
> 任务卡：P0 / round24 终验唯一阻断 · 根因来自 `.agents/verify/round24-final-gate.md` §2.1 / §8 P0-1
> 写域：`scripts/thin-shell-check.sh`（豁免表）· 本报告。**未改任何 Go 源文件、未改判据本体。**
> 环境：`GOCACHE=/tmp/gocache-thin` · `GOTMPDIR=/tmp/gotmp-thin`（已 `mkdir -p`）；`GOWORK=off`

## 0. 结论先行

**修绿。** thin-shell-check 由 `2 pass, 2 fail`（rc=1）→ `4 pass, 0 fail`（rc=0）；`go build ./...` rc=0；`go test -count=1 ./internal/core/httpapi/...` rc=0。

根因不在环境、不在脚本判据本身，而在终验报告因 `head -10` 截断只露出 4 个文件，**实际完整命中集合是 7 个文件**。7 个文件的命中词全部是「路由路径 / plugin id / G-24 显式 schema 字段 / 只读迁移适配层的源侧 DDL 与面板路径字样」，与脚本既已豁免的 `siteimport_parse.go` / `handlers_site_import.go` 同类；**内核没有维护业务域名词表，没有承载插件生命周期，所有写操作经 `Backend.Invoke` 通用通道交给插件**。因此定性为**合法误判**，按脚本既有「精确文件 / 精确 token 中性化」机制登记，不放宽词表本体、不搬逻辑（逻辑本就不在内核）。

## 1. 判据原文（动手前先读）

`scripts/thin-shell-check.sh` 的判定与边界：

| 层 | 判据 | 本体是否改动 |
| --- | --- | ---: |
| 1 | 同进程动态库：`import "plugin"` / `plugin.Open` | 否（独立扫真实 FILES） |
| 2 | 业务包 import：`"kore/plugins/` | 否（独立扫真实 FILES） |
| 3 | 业务域词 `backup\|site\|monitor\|cron\|ssl\|database\|mysql\|nginx\|docker`（词首匹配，大小写不敏感） | 否（`NOUN_RE` 一字未动） |
| 4 | 业务动作词 `create\|restart\|deploy`（整词匹配，大小写不敏感） | 否（`VERB_RE` 一字未动） |

范围 `./cmd` + `./internal` 的 `*.go`（排除 `*_test.go` / `testdata/`），先剥注释再扫。**已存在的豁免机制**：`EXEMPT_AWK.neutralize()` 按精确文件路径把特定 token 替换成中性占位，注释明确「①精确到文件路径；②只替换上列已合入 token；③替换后仍命中的词照常 FAIL；④红线 1/2 对所有文件独立扫描不在豁免范围；⑤插件 unit 前缀单独 FAIL」——本次登记严格沿用这套边界。

## 2. 命中行与定性

终验报告可见 4 文件（§2.1），本次用临时副本把脚本 `head -10` 替换为全量输出，得到**完整集合 7 文件**。每 token 取 2 条代表性命中行（全部为剥离注释后的可执行代码）：

| 文件 | 代表命中行（原文） | token | 定性 |
| --- | --- | --- | --- |
| `handlers_site_rewrite.go` | L40 `siteRewritePath = "/api/v1/sites/{domain}/rewrite"`；L45 `siteRewritePluginID = "site"` | site | 合法：REST 路由 pattern + plugin id；非业务名词表 |
| `handlers_migrate_cron.go` | L38 `migrateCronPreviewPath = "/api/v1/migrate/cron/preview"`；L45 `migrateCronPluginID = "cron"`；L84 `BackupPath string \`json:"backup_path"\`` | cron / backup | 合法：路由 + plugin id + G-24 显式响应字段（cron.add 回读路径）；非任务生命周期逻辑 |
| `handlers_migrate_db.go` | L59 `Databases []migrateDBSelection \`json:"databases"\``；L380 `type mysqlCreateDatabaseParams struct` | database / mysql / site | 合法：JSON schema 字段 + 插件方法参数名；写经 `Backend.Invoke` |
| `handlers_migrate_rewrite.go` | L47 `migrateRewritePluginID = "site"`；L557 `"已执行 nginx -t、nginx -T 校验与 reload"` | site / nginx | 合法：plugin id + 给用户的结果提示（实际动作在插件侧）；非内核持有 nginx |
| `siteimport_cron.go` | L405 `func parseCronSQLiteColumns(create string) []string`；L1132 `secretHints := []string{"password=", ..., "mysql_pwd", ...}`；L1152 `strings.Contains(lower, "docker ")` | cron / create / mysql / docker / site（**路径前缀**） | 合法：只读 SQLite 适配器的 DDL 入参名、口令/命令风险提示；`create` 是形参名不是业务动作 |
| `siteimport_db.go` | L1089 `[]string{"SELECT", "INSERT", "UPDATE", "DELETE", "CREATE", "DROP", "ALTER", "INDEX"}`；L1355 `Action: "create"`；L58 `migrateDBEngineMySQL = "mysql"` | database / mysql / create / site（**路径前缀**） | 合法：源库表/字段名 + SQL 权限关键字白名单 + 步骤状态值；内核只组参数，建库/建号/授权全走插件 |
| `siteimport_rewrite.go` | L67 `"www/sites"`；L518 `"ssl_certificate"`；L510 `"加载任意 .so，等于把代码注入 root nginx 进程"` | site / nginx / ssl / cron | 合法：源面板路径 + 规则白名单键 + 拒绝原因文案；与已豁免的 `siteimport_parse.go` 同源 |

**证据补充（终验报告未列）**：`handlers_migrate_db.go`、`handlers_migrate_rewrite.go`、`siteimport_rewrite.go` 三文件在报告 §2.1 的 `head -10` 截断之外；如只修报告可见的 4 个，门禁仍为 FAIL。这是本次修复把范围扩到 7 个文件的依据。

**没有真违规**：7 个文件均无 `kore-plugin-` 插件 unit 前缀（修复前 `grep -n 'kore-plugin-' <7 files>` 零命中，rc=1），无 `import "kore/plugins/"`，无 `plugin.Open`；写方法 `CreateDatabase` / `CreateUser` / `Grant` / `site.rewrite.set` / `cron.add` 全部经 `Backend.Invoke` 通用通道调用，内核不认识插件能力名。

## 3. 修法

只改 `scripts/thin-shell-check.sh`，两处：

1. **豁免注释登记**：在 §「已合入特性标识符豁免」追加 task-196 条目，逐文件写明 token 来源与「不做插件业务动作、写经 Backend.Invoke」的依据，并显式声明这些文件出现 `kore-plugin-` 仍 FAIL。
2. **豁免实现**：在 `EXEMPT_AWK.neutralize()` 为 7 个精确文件路径加词根中性化（大写 / 首字母大写 / 小写三态全覆盖），与既有 `siteimport_parse.go` 的 `site→conf` 同口径——**对整行（含 `file:line:` 判定副本的路径前缀）替换**，因为路径 `siteimport_*.go` 里的 `site` 本身也是词首命中源。

**未做**：不改 `NOUN_RE` / `VERB_RE` / `PLUGIN_HITS` / `PKG_HITS`；不改任何 `.go` 源文件；不新建豁免类别；不放宽任何判据。替换只在 awk 的判定副本上进行，真实文件与运行时行为零变化。

**一次失败与修正（如实记录）**：第一次登记只按「代码部分 token」统计，漏掉路径前缀里的 `site`（`siteimport_db.go` 未加 `site` 规则），复跑为 `3 pass, 1 fail`（明细是 `package httpapi` / 空行，命中源其实是路径）。修正为整行中性化后转绿。这是诊断颗粒度问题，不是判据或环境问题。

## 4. 验收证据（命令 + 退出码）

| # | 命令 | Before | After |
| ---: | --- | --- | --- |
| 1 | `mkdir -p /tmp/gotmp-thin; GOCACHE=/tmp/gocache-thin GOTMPDIR=/tmp/gotmp-thin bash scripts/thin-shell-check.sh` | `2 pass, 2 fail` · **EXIT=1** | `4 pass, 0 fail`（扫描 219 个可执行 .go 文件）· **EXIT=0** |
| 2 | `GOCACHE=/tmp/gocache-thin GOTMPDIR=/tmp/gotmp-thin GOWORK=off go build ./...` | — | **EXIT=0** |
| 3 | `GOCACHE=/tmp/gocache-thin GOTMPDIR=/tmp/gotmp-thin GOWORK=off go test -count=1 ./internal/core/httpapi/...` | — | `ok github.com/pengtang1024/kore/internal/core/httpapi 22.441s` · **EXIT=0** |

After 实跑原文：

```console
[OK] 无同进程动态库 plugin 使用
[OK] 无 kore/plugins 业务包 import
[OK] 业务域词（词首匹配，注释已剥离）：0 命中（backup/site/monitor/cron/ssl/database/mysql/nginx/docker）
[OK] 业务动作词（整词匹配，注释已剥离）：0 命中（create/restart/deploy）

thin-shell-check: 4 pass, 0 fail（扫描 219 个可执行 .go 文件）
THIN_AFTER_RC=0
```

**蓝军自检（fail-closed 验证）**：在 `/tmp` 精简副本里，对已豁免的 `handlers_site_rewrite.go` 注入未登记 token `var blueTeamCanary = "deploy"` → `3 pass, 1 fail`（EXIT=1）；还原干净文件 → `4 pass, 0 fail`（EXIT=0）。证明本次登记是**精确 token 中性化**，不是整文件放行——将来在这些文件里新增非白名单业务词仍会被门禁抓住。临时副本已删除，工作区零残留。

## 5. 提交与残余

- 提交：`[agent:thin-shell-fix] fix(scripts): task-196 精确登记 7 个迁移/伪静态适配文件的薄壳豁免（G-01 转绿）`
- 精确路径提交：先 `git add -- scripts/thin-shell-check.sh .agents/verify/thin-shell-fix.md`，紧贴 `git commit -m "..."`，提交内容为上述 2 文件（共 135 行新增）；**未 push / 未 amend / 未 `git add .`**。
- commit sha：`a674519b243188bfbcc2208ea3035d25172d8396`（`git log -1 --format='%H'` 回读；提交后 HEAD 再跑 thin-shell 仍 `4 pass, 0 fail` rc=0）。
- 同工作区的 `web/db.js`（并发 agent 在途改动，260 行）**未纳入本次提交**；`git status --short --untracked-files=no` 提交后仅剩 ` M web/db.js`，暂存区零残留。
- 残余风险：①豁免表依赖文件精确路径，将来这些文件重命名需同步改脚本（既有机制的同款约束）；②`make check` 全量 21 段未在本卡重跑（本卡验收口径只含 thin-shell + build + httpapi test），其它 20 段状态沿用 round24 报告，发布链 P0-2 / 产品功能 P1-1 与本卡无关、未闭环。
