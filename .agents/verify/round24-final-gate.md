# Round 24 最终门禁 · 独立验收报告（task-192 / final-gate-r24）

> 元信息: 2026-12-01T19:53–20:20+08:00（Asia/Shanghai）· 执行者 `[agent:final-gate-r24]`（独立 verifier，非本轮任一实现者）· 仓 `kore`（`main`）
> 依据：task-192 卡 + 本轮 10 份报告（`mig-db.md` / `mig-cron.md` / `mig-rewrite-2.md` / `fw-ipv6.md` / `site-rewrite-inline.md` / `wire-routes.md` / `usability-fix.md` / `ux-wording-go.md` / `fw-site-index.md` / `docs-fix-r24.md`，**只作对照，不替代复跑**）
> 执行契约：只认命令 + 退出码；**只读验证**——未修改 tests / evals / 门禁脚本 / 评分资产 / 任何被验文件；只提交本文件；不 push / 不 amend / 不 `git add .`
> 环境：`GOCACHE=/tmp/gocache-r24` · `GOTMPDIR=/tmp/gotmp-r24`（已 `mkdir -p`）；插件仓 `GOWORK=off`

## 0. 结论先行

**总评：NOT PASS（不可签收）。** 21 段全部执行，**20 段通过、第 3 段 `thin-shell-check`（G-01 薄壳红线）失败**；`make check` 两轮独立复跑**均为 exit 2**（冷缓存 349s / 暖缓存 302s，`[FAIL]` 3 行可复现），阻断项是**本轮新增内核代码**引入的业务域词 / 业务动作词命中，非脚本或环境问题。

功能面与跨仓面本轮**全部对上**：5 组新路由（含 3 条 apply 的 `E_INVALID` 契约）+ 控制组 404 在**隔离实例**上逐条复现；9 条独立门禁 `--self-test` 9/9 + 实跑 9/9 `rc=0`；kore `go test ./...`、site/firewall 默认与 fault 真跑、cron/db-mysql/db-postgres 抽样全 `rc=0`；site 0.11.1 / firewall 0.4.0 的**索引条目 ↔ dist sha256/size 逐字相等**。发布链、root 真 nft、真机面板残余仍未闭环（§7）。

**口径（按用户 2026-12-01 纠偏）：「工程门禁面通过」本身本轮都尚未成立；即便修绿，工程门禁通过 ≠ 产品功能对标完成。** 核心功能形态缺口（数据库管理等域与竞品差距大）已写入 P1，需按竞品能力逐域补齐。

| 项 | 结果 | 证据 |
| --- | --- | --- |
| `make check` 21 段 | **20 通过 / 1 失败（第 3 段）** | 末行 `[FAIL] 门禁未通过 — 见上方明细` + `make: *** [Makefile:530：check] 错误 1`；`EXIT=2`（两轮一致） |
| `[FAIL]` 计数 | 3 行（2 身份明细 + 1 汇总） | `thin-shell-check: 2 pass, 2 fail（扫描 219 个可执行 .go 文件）` |
| 独立门禁 9 条 | `--self-test` 9/9 `rc=0`；实跑 9/9 `rc=0` | §3（18 次调用） |
| 功能探测 | 5 组新路由 + 3 条 apply 契约 + 控制组 404 + 未登录 401 全符合 | §4（隔离实例 `127.0.0.1:36897`） |
| 回归 | kore `go test ./...` rc=0；site/firewall 默认+fault 真跑 rc=0；三插件抽样 rc=0 | §5 |
| 跨仓对账 | kore `1f96ee4`→`31081a8`（+299 未推 / 0 tracked dirty）；kore-plugins `85ea7e1`（+14 未推 / 0 dirty）；两条索引 ↔ dist 全等 | §6 |
| 未闭环 | 发布链 12/24 资产 404、真 nft root 复验、真机面板残余、功能形态缺口 | §7 |

> **一句话结论**：本轮**功能与跨仓交付可以签收，聚合门禁不能签收**——第 3 段薄壳红线被本轮 `7be2508`（site 伪静态 REST 面）引入、`6556dcb`（计划任务迁移）扩为 2 条，必须先修（补精确豁免或把业务适配搬出 `internal/core`）再谈发布；发布链与产品功能对标另算。

---

## 1. 起止 HEAD 与环境事实

| 时点 | kore HEAD | 说明 |
| --- | --- | --- |
| 门禁开跑（19:54:27） | `1f96ee44861c1f82c7393b68f2e49fe380a995fa` `[agent:docs-fix-r24] docs(verify): 回填 task-197 修复 commit sha` | 写 `.tmp/r24/head-start.txt` 固化 |
| 门禁收尾（20:20） | `31081a87a323461fca8ad2035fd6b59293056f08` `[agent:parity-count-fix] docs(verify): 回填 task-198 修复 commit sha` | **并发提交**（非本 agent）：`b70412a` + `31081a8` |

- 并发位移核对：`git diff --stat 1f96ee4..31081a8` = 4 文件（`docs/PARITY-GAP.md`、`docs/DESIGN-AUDIT-DENY-OPT.md`、`docs/DESIGN-TOKEN-IP-BIND.md`、`.agents/verify/parity-count-fix.md`），**零代码、零测试、零门禁脚本**；对 21 段判定无实质影响（`docs-check` 两轮均在后一状态下通过）。
- 工作树：`TRACKED_DIRTY=0`（62 项 `??` 为他人未跟踪验收报告/截图）；本轮**未新增/修改**任何被跟踪文件（本报告提交前）。
- 隔离声明（G-29）：所有探测实例的 config/state/run/log 全落 `/tmp`，**未触碰** `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例；`make check` 自带的零侵入段自建 `.zero-intrusion-tmp.*` 并在结束时清理（复核：残留 0 个）。

## 2. make check 21 段（逐段摘要 · 退出码 · 耗时）

口径：`make check` 是**单条 shell recipe 聚合 21 段**，段内不产生独立进程退出码；段结果由段内 `[OK]`/`[FAIL]` + 聚合 `fail` 标志承载，整体 `make` 退出码 **2**（recipe `[FAIL] 门禁未通过` → `Makefile:530` 错误 1，make 对 recipe 失败统一返回 2）。
耗时来源：第一轮（冷缓存）只取总墙钟 349s；**逐段耗时取第二轮插桩跑**（`stdbuf -oL … | while read; printf "%s %s" "$(date +%H:%M:%S)"`，20:03:37→20:08:39，合计 302s，暖缓存，段内不含并发干扰）。

| # | 段 | 关键输出（原文摘要） | 判定 | 耗时 |
| ---: | --- | --- | --- | ---: |
| 1 | docs-check | `docs-check: 5 pass, 1 warn, 0 fail`；`检查 1805 条相对链接，全部可达`；WARN 为 11 份文档行数越界（存量） | 通过 | 19s |
| 2 | 依赖白名单 + 兼容基线 | `dep-check: 2 pass, 0 fail`；`第三方依赖 2/3（bbolt yaml.v3）`；GOAMD64/GOARM64/buildvcs 文本基线齐 | 通过 | 0s |
| 3 | **薄壳边界** | `thin-shell-check: 2 pass, 2 fail（扫描 219 个可执行 .go 文件）`；2 条 FAIL 详见 §2.1 | **FAIL（阻断）** | 0s |
| 4 | repo-check | `repo-check: 5 pass, 0 fail` | 通过 | 1s |
| 5 | canonical-check | `canonical-check: 15 pass, 0 warn, 0 fail` | 通过 | 0s |
| 6 | log-check | `log-check: 8 pass, 0 warn` | 通过（WARN 级） | 0s |
| 7 | wt-check | `wt-check: 4 pass, 0 warn` | 通过（WARN 级） | 0s |
| 8 | oss-check | `oss-check: 8 pass, 0 warn, 0 fail` | 通过 | 3s |
| 9 | case-check | `case-check: 27 pass, 1 warn, 0 fail` | 通过 | 52s |
| 10 | frontend 首屏 | `web/dist（69 文件）`；`首屏合计 gzip -9: 85864 / 307200`；`i18n 增量 2981 / 3072`；无 map/.vite | 通过 | 0s |
| 11 | 零侵入（ADR-0023） | 隔离根 + 18 项 `[PASS]`（`<install>/data|run|logs`、state 0600、账本回滚、`系统路径零新增`） | 通过 | 6s |
| 12 | secret-check | `0 FAIL / 49 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` | 通过 | 0s |
| 13 | 插件仓开源资产 | `汇总: 25 pass / 0 warn / 0 fail` | 通过 | 4s |
| 14 | **store-check** | `store-check: 24 pass, 0 fail, 0 warn`；`DIST 检查: 245 一致 / 0 缺件跳过 / 27 索引未收录跳过` | 通过（WARN 级） | 0s |
| 15 | **presets-check** | `presets-check: 8 pass, 20 warn, 0 fail`；判据①② 23 仓真跑 PASS | 通过（阻断级） | 54s |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 通过 | 0s |
| 17 | 交叉编译（G-16） | `[OK] 全仓交叉编译五目标全通过（exit 0，耗时 19256ms）` | 通过（阻断级） | 3s |
| 18 | race 门禁（boundary 面） | `race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓` | 通过（阻断级） | 72s |
| 19 | 全仓 `-race` | `全仓 -race 通过（17 个包，83s，零 DATA RACE）` | 通过（阻断级） | 79s |
| 20 | usability-check | `usability-check: 0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）` | 通过（WARN 级） | 8s |
| 21 | 嵌套 module `-race` | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 通过（阻断级） | 1s |

**汇总**：21/21 段执行完毕，**20 段通过、1 段失败**；`[FAIL]` 3 行；末行 `[FAIL] 门禁未通过 — 见上方明细`；`make` 退出码 **2**；第二轮分段合计 302s = 墙钟 302s；第一轮（冷）349s。

### 2.1 唯一阻断项：第 3 段 `thin-shell-check`（G-01）

独立单跑（非复用段内结论）：

```console
$ bash scripts/thin-shell-check.sh; echo "RC=$?"
[FAIL] 可执行代码出现业务域词（词首匹配）
       ./internal/core/httpapi/handlers_migrate_cron.go:38:	migrateCronPreviewPath = "/api/v1/migrate/cron/preview"
       ./internal/core/httpapi/handlers_migrate_cron.go:39:	migrateCronApplyPath   = "/api/v1/migrate/cron/apply"
       ./internal/core/httpapi/handlers_migrate_cron.go:45:	migrateCronPluginID = "cron"
       ./internal/core/httpapi/handlers_migrate_cron.go:64:type cronEntryView struct {
       ./internal/core/httpapi/handlers_migrate_cron.go:74:type cronListView struct {
       …（明细按设计 `head -10` 截断）
[FAIL] 可执行代码出现业务动作词（整词匹配；豁免只覆盖已合入特性的精确文件/token）
       ./internal/core/httpapi/siteimport_cron.go:405:func parseCronSQLiteColumns(create string) []string {
       ./internal/core/httpapi/siteimport_db.go:1089:		return []string{"SELECT", "INSERT", "UPDATE", "DELETE", "CREATE", "DROP", "ALTER", "INDEX"}
       ./internal/core/httpapi/siteimport_db.go:1091:		return []string{"CONNECT", "CREATE"}
       ./internal/core/httpapi/siteimport_db.go:1355:			Kind: "database", … Action: "create",
       …（明细按设计 `head -10` 截断）
thin-shell-check: 2 pass, 2 fail（扫描 219 个可执行 .go 文件）
RC=1
```

判定词表（脚本头注释原文）：业务域词 `backup|site|monitor|cron|ssl|database|mysql|nginx|docker`（词首匹配）；业务动作词 `create|restart|deploy`（整词匹配）；范围 `./cmd ./internal` 的 `*.go`，剥离注释、排除 `_test.go`/`testdata/`。

**引入点定位（`git archive` 逐提交复跑，不改工作树）**：

| 提交 | 说明 | thin-shell 结果 |
| --- | --- | --- |
| `c28ca5c` | `[agent:r21-reverify]`（Round 21 复验基线） | `4 pass, 0 fail` ✅ |
| `91240d8` | `[agent:release-full]` | `4 pass, 0 fail` ✅ |
| `0b9fdba` | `[agent:fw-ipv6] feat(httpapi): 防火墙 IPv6 校验端点` | `4 pass, 0 fail` ✅ |
| **`7be2508`** | `[agent:site-rewrite] feat(core/httpapi): 站点伪静态 REST 面（task-189）` | **`3 pass, 1 fail` ❌ 首次引入**（`handlers_site_rewrite.go:40,45,50,53` 命中 `site`） |
| **`6556dcb`** | `[agent:mig-cron] feat(httpapi): 计划任务迁移导入（task-186）` | **`2 pass, 2 fail` ❌ 扩为 2 条**（`handlers_migrate_cron.go` 命中 `cron`；`siteimport_cron.go` 命中 `create`） |
| `cce1adf` | `[agent:mig-db] feat(migrate): 数据库迁移导入（task-185）` | `2 pass, 2 fail`（`siteimport_db.go` 再添 `create/SELECT/INSERT/…` 命中） |
| `HEAD` | 本轮收尾 | `2 pass, 2 fail` ❌ |

**结论**：这不是环境/缓存/脚本问题，而是**本轮内核侧新增的 site/cron/db 迁移适配代码**触发 G-01 薄壳红线；`make check` 第 3 段在 `Makefile:552-555` 直接 `fail=1`，聚合门禁因此不可绿。

**静音噪声（不影响判定）**：明细 `printf … | head -10 | while …` 在 `pipefail` 下产生 `scripts/thin-shell-check.sh: 第 168 行： printf: 断开的管道`；这是「明细上限 10 行」的实现副作用，`fail` 计数与退出码不受影响，但**完整命中集合无法从输出直接读到**（§9 列为边界）。

---

## 3. 独立门禁 9 条（逐条退出码）

口径同 Round 19/21：本仓支持 `--self-test` 的脚本共 10 个，`install-root-once.sh` 是安装器而非门禁，其余 **9 条**分别以独立进程跑 `--self-test` 与实跑取 `rc`。

| # | 门禁 | `--self-test` rc | 自测耗时 | 实跑 rc | 实跑耗时 | 实跑关键输出 |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | docs-check | 0 | 18ms | **0** | 17151ms | `5 pass, 1 warn, 0 fail`；1805 条链接全可达（断链已由 `7c65f98` 清零） |
| 2 | oss-check | 0 | 29ms | **0** | 3399ms | `8 pass, 0 warn, 0 fail` |
| 3 | case-check | 0 | 49ms | **0** | 64078ms | `27 pass, 1 warn, 0 fail` |
| 4 | pubkey-sync-check | 0 | 36ms | **0** | 16ms | 两端公钥一致 `3e461a07…d2df1c0` |
| 5 | secret-check | 0 | 432ms | **0** | 40ms | `0 FAIL / 49 处匹配 / 5 WARN`（WARN 为 grep 正则片段） |
| 6 | store-check | 0 | 152ms | **0** | 266ms | `24 pass, 0 fail, 0 warn`；DIST 245 一致 |
| 7 | copy-consistency-check | 0 | 1238ms | **0** | 75ms | `23 pass, 0 warn, 0 skip, 0 fail` |
| 8 | presets-check | 0 | 20ms | **0** | 50914ms | `8 pass, 20 warn, 0 fail`；判据①② 23/23 真跑 |
| 9 | usability-check | 0 | 44ms | **0** | 5121ms | `0 pass, 502 warn, 0 fail, 195 unverified` |

**统计：9 条 × 2 = 18 次调用，18 次 `rc=0`（自测 9/9 + 实跑 9/9）。** 与第 1/8/9/12/14/15/20 段结论一致；差异点：第 3 段薄壳门禁不在 9 条之列（无 `--self-test`），已按 §2.1 单跑独立取证。

**指定命令单跑**（task 卡第 3 项口径）：

```console
$ bash scripts/usability-check.sh --no-run-tests; echo "RC=$?"
usability-check: 0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）
RC=0
$ bash scripts/store-check.sh; echo "RC=$?"
store-check: 24 pass, 0 fail, 0 warn
RC=0
```

## 4. 功能验收（隔离实例 · 5 组新路由 + 契约 + 控制组）

做法：独立构建 `kored`（`CGO_ENABLED=0 GOWORK=off go build -o /tmp/r24-kored ./cmd/kored`，`BUILD_RC=0`，**未覆盖 `bin/kored`**）；config/state/run/log 全落 `/tmp/r24-probe`（等价 `t.TempDir` 语义），端口 36897（随机空闲）；`admin-password --set --stdin` 只写隔离配置（`PWSET_RC=0`）；`/-/healthz` 200 后就绪；管理员登录 `{"authenticated":true}` 并取得会话 cookie + `kore_csrf`（43 字节）。

| # | 探测 | 方法/路径 | HTTP | 响应摘要（原文截断） | 判定 |
| ---: | --- | --- | ---: | --- | --- |
| 1 | 数据库迁移预览 | `POST /api/v1/migrate/db/preview` `{}` | **400** | `{"code":"E_INVALID","message":"请填写源面板元数据库文件的绝对路径","detail":"宝塔一般是 /www/server/panel/data/default.db；1Panel 是 /opt/1panel/db/1Panel.db"}` | 已接线 + 参数校验 |
| 2 | 数据库迁移 apply 契约 | `POST /api/v1/migrate/db/apply` `{}` | **400** | 同上 `E_INVALID`（零写入） | 契约符合 |
| 3 | 计划任务预览 | `GET /api/v1/migrate/cron/preview` | **200** | `{"panel":"none","total":0,"importable":0,"tasks":[],"warnings":["探测记录：宝塔面板：…"]}` | 已接线；空面板如实说明 |
| 4 | 计划任务 apply 契约 | `POST /api/v1/migrate/cron/apply` `{}` | **400** | `{"code":"E_INVALID","message":"ids 必填：请先在预览里勾选要迁移的任务"}` | 契约符合 |
| 5 | 伪静态预览 | `GET /api/v1/migrate/rewrite/preview` | **200** | `{"panel":"none","scanned":0,"importable":0,"plugin_ready":false,"sites":[]…}` | 已接线（task-194 路由生效） |
| 6 | 伪静态 apply 契约 | `POST /api/v1/migrate/rewrite/apply` `{}` | **400** | `{"code":"E_INVALID","message":"domains 必填：请先在预览里勾选要迁移的站点"}` | 契约符合 |
| 7 | IPv6 校验（正例） | `POST /api/v1/firewall/ip/validate` `{"ip":"2001:db8::1"}` | **200** | `{"valid":true,"family":"ipv6","normalized":"2001:db8::1","cidr":false}` | v6 归一化正确 |
| 8 | IPv6 校验（反例） | 同上 `{"ip":"not-an-ip"}` | **400** | `E_INVALID`「IP 只能包含数字、字母 a-f、点、冒号与斜杠：不支持主机名、IPv6 zone id…」 | 文案可操作（≥8 字含"如"） |
| 9 | **控制组 404** | `POST /api/v1/migrate/db/nope` | **404** | `{"code":"E_NOTFOUND","message":"路由不存在"}` | 证明上表非「兜底 200」 |
| 10 | 未登录面 | `GET /api/v1/migrate/cron/preview`（无 cookie） | **401** | `{"code":"E_UNAUTHORIZED","message":"未授权"}` | 鉴权生效 |

- 与 `wire-routes.md` §2 逐条对上（其探测结果同样 400/200/200/400/200/404）；本报告为**独立实例 + 独立登录 + 独立端口**复跑，不复用其结论。
- 隔离实例日志：`kore ready … version 0.1.15 … addr 127.0.0.1:36897`；`非 root：插件降权未生效` 为预期（本机非 root）。
- 探测结束后进程已停（`STOP_RC=0`），`/tmp/r24-probe` 仅留证据日志，不进入工作树。

## 5. 回归面

| # | 目标 | 命令 | rc | 耗时 | 关键输出 |
| ---: | --- | --- | ---: | ---: | --- |
| 1 | kore 全仓 | `go test -count=1 -timeout 900s ./...` | **0** | 24707ms | `ok … httpapi 22.351s`、`store 7.256s`、`supervisor 9.430s` 等全 `ok`；无 FAIL |
| 2 | site 默认 | `go test -count=1 ./...` | **0** | 8347ms | 根 1.431s / boundary 8.096s / **fault 2.671s** |
| 3 | site fault 真跑 | `KORE_REAL_FAULT=1 go test -v ./tests/fault/...` | **0** | 2811ms | **PASS 16 / SKIP 0 / FAIL 0** |
| 4 | firewall 默认 | `go test -count=1 ./...` | **0** | 630ms | 根/fwop/boundary/e2e 全 `ok`；fault 0.003s（无门控时全 skip，设计如此） |
| 5 | firewall fault 真跑 | `KORE_REAL_FAULT=1 go test -v ./tests/fault/...` | **0** | 12259ms | **PASS 14 / SKIP 0 / FAIL 0**（真实 SIGKILL/ENOSPC/cgroup/超时） |
| 6 | cron 抽样 | `go test -count=1 ./...` | **0** | 854ms | 根 / croncore / boundary / e2e / fault 全 `ok` |
| 7 | db-mysql 抽样 | `go test -count=1 ./...` | **0** | 439ms | 根 / mysqlop / plugincfg / boundary / e2e / fault 全 `ok` |
| 8 | db-postgres 抽样 | `go test -count=1 ./...` | **0** | 2190ms | 根 / pgop / plugincfg / boundary / e2e / fault（2.023s）全 `ok` |

- **只跑不改**：`tests/fault/**`、`tests/boundary/**`、`tests/e2e/**` 一行未动；`git status` 全程 `TRACKED_DIRTY=0`。
- site 的 fault 用例无环境门控（真注入默认执行），firewall 的 `KORE_REAL_FAULT=1` 才转真——两类口径均按仓内实现如实记录，不把「默认 skip」写成「真跑」。

## 6. 跨仓对账

| 仓库 | HEAD | 未推数 | tracked dirty | 关键事实 |
| --- | --- | ---: | ---: | --- |
| `kore` | `31081a8`（开跑 `1f96ee4`，并发 docs-only 位移） | **299**（`origin/main..HEAD`） | **0** | 62 项 `??`（验收报告/截图，未入库） |
| `kore-plugins` | `85ea7e140b6a92b7214e7c730b75af781dd1b377` | **14** | **0** | 2 项 `??`：`.tmp-validate-out.txt`（11-25 既有）、`dist/`（11-26 既有），非本轮产生 |
| `kore-plugin-site` | `0f7447b`（`[agent:site-contrib-fix]` 文档对齐后） | 无 upstream 配置 | 0 | `info.json`/`manifest.json` = **0.11.1** |
| `kore-plugin-firewall` | `3cd8bdc`（`[agent:wire-routes]` 文档版本对齐） | 6 | 0 | `info.json`/`manifest.json` = **0.4.0** |

**索引两条 entry ↔ dist 实测（逐字节级）**：

| 插件 | 索引 version | 索引 size_bytes | 实测 `stat` | 索引 sha256 | 实测 `sha256sum` | Δ |
| --- | --- | ---: | ---: | --- | --- | --- |
| site | 0.11.1 | 2997041 | 2997041 | `f337f29c82cd6fc6d15f81ed7c470cadc0affd8f346a924f4d6a349ff0b26df1` | 同 | **0** |
| firewall | 0.4.0 | 2886342 | 2886342 | `88ecf7d534d8864c5be936d7cadb678fe5c13c610d638a52d0d727c24fe9d3af` | 同 | **0** |

- 索引侧复跑（独立调用，非只读引用报告）：`bash kore-plugins/scripts/validate-index.sh` → `rc=0`（schema 24 条 / 版本单调 / 预设 47 引用 / **ed25519 签名验证通过**）；`build-market.sh --check` → `rc=0`（`market/plugins.js 与索引逐字节一致（24 个插件）`）。
- 与 `fw-site-index.md` §1 的三方对照一致；其记录的包内 `info.json.size_bytes` +1/+2 公差属打包器定点收口，本报告只认「索引 ↔ dist 实测」，不把公差写成脏数据。

## 7. 未闭环清单（逐项实证）

1. **发布链（P0/P1）**：索引 24 条 release 资产逐个 `curl -I -L` 实测 **ok=12 / 404=12**；404 清单：`site@0.11.1`、`firewall@0.4.0`（本轮新收录即 404）、`ssh-guard@0.6.0`、`dns@0.5.4`、`runtime-node@0.4.2`、`runtime-python@0.5.1`、`db-mysql@0.6.2`、`db-postgres@0.6.1`、`redis@0.6.2`、`waf@0.9.0`、`container@0.6.3`、`app-deploy@0.4.3`。另：kore 本地与 origin 的 tag 均止于 **v0.1.13**，而 `cmd/kored` 版本已是 **0.1.15**、main 领先 origin **299** 个提交 → 商店「装了就是 404」的风险仍在。
2. **真 nft 下发（P1，root 复验）**：本机非 root，`allow6`/`deny6` + `ip6 saddr` 只验证到 dry-run/形状/状态视图；`nft list table inet kore_fw` 实机复核未做（`fw-ipv6.md` §6.1 同口径披露）。
3. **真机面板残余（P2）**：1Panel 真实实例未验（候选目录/表名按 GORM 默认构造）；宝塔版本列名差异只做降级提示；表数据不迁移（by design）；WAL 未 checkpoint 时只给警告。
4. **方法级矩阵债（基本收口）**：`docs/PLUGIN-MATURITY.md` 当前口径「方法级 capability 23/24（`echo` 验证件不计）」→ 实质 0 债；仅 §3.5 #12 保留 2026-11-23 历史快照措辞（同文件已就地注明「以当前 23/24 为准」），属文档口径而非代码缺口。
5. **PARITY-GAP 双源（已收口）**：`b70412a [agent:parity-count-fix]` 把落点统一为 **94 端点（87 业务 + 7 store）**；本报告实测 `docs/CORE.md` / `README.md` / `AGENTS.md` / `docs/PARITY-GAP.md` 四源一致，全仓 grep `73/76/81 个端点|66 业务|74 业务` **零命中**。
6. **功能形态缺口（P1，产品面，用户 2026-12-01 指出）**：数据库管理等域与竞品差距大——当前数据库插件侧重连接管理，缺核心管理与优化能力；需按竞品能力逐域补齐（**工程门禁通过 ≠ 功能对标完成**）。

## 8. P0 / P1 / P2

| 级别 | 事项 | 证据 | 建议 |
| --- | --- | --- | --- |
| **P0-1** | **`make check` 第 3 段 `thin-shell-check` 红（G-01 薄壳红线）**：2 条 FAIL，业务域词 `site|cron` 与业务动作词 `create|SELECT|INSERT|CREATE|DROP` 命中内核侧迁移/伪静态适配文件 | §2.1；`thin-shell-check: 2 pass, 2 fail`；`EXIT=2` 两轮 | 二选一：① 把迁移适配搬出 `internal/core`（推荐，符合薄壳定位）；② 按脚本既有「已合入特性精确文件/token 豁免」机制登记并写明边界（`site-rewrite`/`migrate-*` 四文件），登记后 `make check` 才可能转绿 |
| **P0-2** | **发布链未闭环**：12/24 索引资产 404（含本轮新收录 site/firewall）；kore 299 未推、tag 止于 v0.1.13（版本 0.1.15）；kore-plugins 14 未推 | §7.1 实测 | 发版人按 `docs/RELEASE.md` 补齐 tag/release/dist 与三端推送；未推送前不得宣称「可安装」 |
| **P1-1** | **核心功能形态缺口：数据库管理等域与竞品差距大（用户 2026-12-01 指出），需按竞品能力逐域补齐** | 用户口径 + `PLUGIN-CATALOG`/`PARITY-GAP` 现状 | 以竞品能力矩阵逐域立项；**不得把工程门禁转绿当作产品对标完成** |
| **P1-2** | **IPv6 真 nft 下发未复验**（root） | `fw-ipv6.md` §6.1 + 本机非 root | root 机跑一次 v6 allow/deny 并 `nft list table inet kore_fw` 留证 |
| **P1-3** | 产品可用性判据未覆盖新视图：`usability-check` A5 只解析 `SHELL_ROUTES/HUB_DEFS`，**不解析 `SHELL_VIEWS`**，两个迁移页签的空状态/跳转不在门禁面 | `wire-routes.md` §7.2 + `usability-check: 0 fail` 现状 | 扩展 A5 解析或登记 pending，避免「门禁绿 ≠ 视图有下一步」 |
| **P2-1** | 真机面板残余（1Panel 真实实例 / 宝塔版本列名 / WAL / 表数据不迁移） | §7.3 | 有面板的机器逐项复核；页面已给「怎么办」 |
| **P2-2** | `web/migrate-cron.js` 只导出 `mount`，靠 `app.js` 的 `KoreMigrateCronView` 适配器兜底 | `wire-routes.md` §1-6 | 模块补 `{mount, render}` 后删适配器 |
| **P2-3** | `thin-shell-check.sh` 明细上限 10 行 + `pipefail` SIGPIPE 告警，完整命中集合读不全 | §2.1 末段 | 脚本改用 `head -10 || true` 或收集到临时文件，避免噪声与证据不全 |
| **P2-4** | `docs-check` 11 份文档行数越界 WARN（`CORE.md` 455 等，存量，无新增） | §2 第 1 段 | 收口时按真源类豁免逐条登记，不注水删内容 |

## 9. 诚实边界

1. **段级退出码**：`make check` 是单条 shell recipe，段内不产出独立 `rc`；本报告以「段内 `[OK]`/`[FAIL]` 原文 + 整体 `EXIT=2`」判定 20/21 通过、第 3 段失败；可单跑的门禁已在 §3 给出独立 `rc`（9/9 绿），第 3 段已单跑取 `rc=1`。
2. **两轮门禁**：第一轮冷缓存 349s（19:54:27–20:00:16），第二轮插桩暖缓存 302s（20:03:37–20:08:39）；**逐段耗时只取第二轮**，与第一轮不可直接横比（`docs-check`/`case-check`/`cross` 冷热差最大）。
3. **HEAD 位移**：开跑 `1f96ee4` → 收尾 `31081a8`，位移来自并发 `parity-count-fix` 的 **docs-only** 提交（4 文件，零代码/测试/脚本）；两轮结论一致，不据此调整判定。
4. **明细截断**：第 3 段命中明细按脚本设计 `head -10` 截断，本报告只引用可见 4 个文件（`handlers_site_rewrite.go` / `handlers_migrate_cron.go` / `siteimport_cron.go` / `siteimport_db.go`），**不臆测完整命中数**。
5. **未跑项**：`make cross-vet`（信息入口，不入 17 段）、`make budget-check` / `make idle` / `make mem`（资源收口项，不在 21 段口径）、`make release-dry-run`、`make dist` 重打包（未触碰插件仓 dist 资产）、Gitee 镜像/三端 release 核对、真 nft 下发（非 root）。均不据此下结论。
6. **截图**：G-28 证据只做**文件级复核**（12 张 PNG 的实际像素与字节，见下表），未重跑 `ui-shot`（浏览器 + 桩数据成本高，且本轮 UI 代码未变）。`migrate-db`/`migrate-cron`/`firewall-wire` 各 1440×900 或 1440×1495 + 390×844；`migrate-rewrite` 1440×900/390×844；`site-rewrite-inline` 1440×3360/390×844；`firewall-ipv6` 1440×1751/390×844。
7. **对照而非采信**：10 份报告均未声明「kore `make check` 通过」（`mig-db.md` §9.9、`mig-cron.md` §10.8、`docs-fix-r24.md` §5.5 明写未跑全量），因此**本轮不是虚报，而是聚合门禁漏跑**；差异点已在 §3/§6 标出（`wire-routes.md` 记 `store-check 24/0/2 warn`，本轮实测 `0 warn`——task-196 已修 site `DOC_VERSION_DRIFT`）。
8. **只读自证**：`git status --porcelain` 全程 `TRACKED_DIRTY=0`；`tests/fault|boundary|e2e`、`scripts/*.sh`、`internal/**` 一行未改；唯一写入是本文件。

## 10. 提交

- 本文件：`[agent:final-gate-r24] docs(verify): round24 最终门禁独立验收（21 段 20 通过/第 3 段薄壳阻断 + 9 门禁 18/18 + 隔离探测 + 跨仓对账）`
- 精确路径提交（`git commit -m … -- .agents/verify/round24-final-gate.md`）；未 `git add .`、未 amend、未 push。
- 本文件所在提交的 sha 见 agent 汇报（自引用限制，遵循 `site-rewrite-inline.md` / `docs-fix-r24.md` 先例）。
