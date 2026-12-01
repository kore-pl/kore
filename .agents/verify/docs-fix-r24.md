# task-197 验收报告：断链修复 + 端点计数按实际注册重算（76/73 → 94）

> 执行 agent：`[agent:docs-fix-r24]` · 日期：2026-12-01 · 仓：`kore`（`main`）
> 写域：`.agents/verify/ux-wording-go.md`、`docs/CORE.md`、`README.md`、`AGENTS.md`、本报告
> 触发：本轮新增伪静态迁移路由（task-194，`registerMigrateRewrite()` 2 条）后文档滞后；`docs-check` 有 1 条断链。
> 约束：只改文档与冻结证据里的链接，不改代码、不改路由、不放宽门禁判据。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| `docs-check` 断链 | ✅ 1 → 0 | §1.1（修前）/ §3（修后） |
| 全量相对链接复核 | ✅ 无同类**活链接**错级 | §1.2 / §1.3 |
| 端点计数真值 | **94 = 87 业务 + 7 store**（主 mux 93 条 = 86 业务 + 7 store，另 1 条 UDS-only 不进主 mux） | §2（109 处注册逐处解析） |
| 三份文档同步 | ✅ CORE.md / README.md / AGENTS.md 均为 94 | §2.5 |
| `bash scripts/docs-check.sh` | ✅ `exit 0`（4 pass / 1 warn / 0 fail，WARN 为存量 11 份行数越界） | §3 |
| `git diff` 写域 | ✅ 仅 4 个文档 + 本报告，无越界 | §4.1 |
| 提交 | `[agent:docs-fix-r24]`，精确路径，未 push / 未 amend / 未 `git add .` | §4.2 |

## 1. 断链

### 1.1 修复（`.agents/verify/ux-wording-go.md:5`）

`docs-check` 修前原文：

```console
$ bash scripts/docs-check.sh; echo "EXIT=$?"
-- 3/6 相对链接可达性（文档 + 冻结证据） --
[FAIL] 相对链接断链 1 条（共检查 1804 条；兄弟仓缺失豁免 0 条）
       断链: .agents/verify/ux-wording-go.md → ../docs/USABILITY.md
...
docs-check: 4 pass, 1 warn, 1 fail
结果: 门禁未通过（1 FAIL）
EXIT=1
```

根因：该文件在 `.agents/verify/` 下，`../docs/USABILITY.md` 解析为 `.agents/docs/USABILITY.md`（不存在）；正确相对深度是 `../../docs/USABILITY.md`（解析为仓根 `docs/USABILITY.md`，14975 B 实体存在）。

改动（1 行）：

```diff
-> 口径来源：[docs/USABILITY.md](../docs/USABILITY.md) §4 原则 4 + §4.1 术语对照（「实例 / instance」→「连接」）
+> 口径来源：[docs/USABILITY.md](../../docs/USABILITY.md) §4 原则 4 + §4.1 术语对照（「实例 / instance」→「连接」）
```

### 1.2 `.agents/verify/*.md` 全量相对链接复核（栅栏感知）

先做**朴素正则**扫描（不识别代码围栏与行内代码），444 条相对链接里报 9 处"不可达"。再用与 `scripts/docs-check.sh` 的 `links_of()` 同口径（跳过 ` ``` ` / `~~~` 围栏、只认方括号加圆括号的 markdown 链接语法）复核，结论是**唯一可点击断链就是 §1.1 那一条**：

```console
# 朴素扫描（含围栏内文本与行内代码，会误报）
相对链接总数: 444
断链: 9   # 其中 8 条位于 ``` 围栏 / diff 块 / 行内反引号内，不是渲染链接

# 门禁同口径（links_of：跳过围栏）修前
断链: 1 条 → .agents/verify/ux-wording-go.md → ../docs/USABILITY.md
```

逐条定性其余 `../docs/` 命中（均为**历史叙述**，不是活链接，故不改、也改不得——冻结证据要求保留原文）：

| 文件:行 | 形态 | 定性 |
| --- | --- | --- |
| `.agents/verify/monitor-link.md:35,36` | 栅栏内 diff（`-` 行写 `../docs/`、`+` 行写 `../../docs/`，指向 ADR-0072） | 记录历史修复的 diff 原文，非链接 |
| `.agents/verify/round19-final-gate.md:101,105,444,446` | 栅栏内 diff | 同上（ADR-0072 修复前后对照） |
| `.agents/verify/round19-final-gate.md:9,18,82,424` 等 | 行内反引号 + 叙述 | 正文在**描述**该错级 bug（"`../docs/` 应为 `../../docs/`"），不是引用 |
| `.agents/verify/compat-doc.md:44,59` | 栅栏内 diff | 历史 diff 原文 |

结论：`.agents/verify/` 下不存在第二处**同类活链接错级**；上述命中若强行改写会篡改冻结证据的 diff 原文，故按证据规范保留。

### 1.3 新增文件的自引用

`docs/CORE.md` §12.2 末尾新增了对本报告的相对链接 `../.agents/verify/docs-fix-r24.md`（从 `docs/` 出发解析为 `.agents/verify/docs-fix-r24.md`），本报告落盘后可达（§3 的 0 fail 即证据）。

## 2. 端点计数真值推导

### 2.1 口径（先定口径，再数数）

- **只数具体「方法 + 路径」路由**；不数 catch-all 兜底、healthz、静态前缀。
- **业务 / store 二分**：`/api/v1/store/*` 的 7 条计 store，其余计业务。
- **UDS-only 端点计入业务总量**：ADR-0058 的 `POST /api/v1/system/self-update` 注册在独立 socket 的独立 `http.Server`（`internal/core/httpapi/selfupdate_local.go:36,88` 的 `selfUpdateHandler`），**不进主 mux**，按历史口径仍计入端点总数并单列说明。
- `GET /-/healthz`（`handlers.go:79`）与 `staticRoutes()` 的 2 条（`GET /{$}`、`GET /assets/*`，`server.go:664-665`）单列，不计入总数。

### 2.2 从源码逐处解析（不照抄任何既有文档数字）

`httpapi` 包内（非测试）共 **109 处** `HandleFunc`；路径中含 `+` 拼接的常量（`pluginsPath` / `securityPath+"/status"` / `migrateRewriteApplyPath` 等）逐一定位其 `const` 定义后展开：

```console
$ grep -rn "HandleFunc(" internal/core/httpapi/*.go | grep -v _test.go | wc -l
109

# 按文件分布
     1 handlers_firewall_v6.go
    75 handlers.go
     6 handlers_logalerts.go
     3 handlers_migrate_cron.go
     4 handlers_migrate_db.go
     4 handlers_migrate_rewrite.go
     3 handlers_restart.go
     5 handlers_sessions.go
     2 handlers_site_import.go
     3 handlers_site_rewrite.go
     3 server.go
```

分类结果（解析脚本对每条注册输出「方法 + 路径」，再按 §2.1 口径归类；脚本为一次性 shell 内联 python，未落盘）：

| 类别 | 条数 | 计算 |
| --- | --- | --- |
| `HandleFunc` 总数 | 109 | 上表合计 |
| catch-all / 前缀兜底 | **13** | `routes()` 6（`/api/v1/store/`、`/api/v1/auth/`、`/api/v1/alerts/`、`/api/v1/webhook/`、`/api/v1/scheduler/`、`/`）+ 独立注册组 7（`/api/v1/log-alerts/`、`/api/v1/site-import/scan/`、`/api/v1/migrate/db/{preview,apply}/`、`/api/v1/migrate/cron/preview/`、`/api/v1/migrate/rewrite/{preview,apply}/`） |
| 具体路由 | 96 | 109 − 13 |
| 其中静态前缀 | 2 | `GET /{$}`、`GET /assets/*` |
| 其中 healthz | 1 | `GET /-/healthz` |
| **主 mux 业务 + store 端点** | **93** | 96 − 2 − 1 |
| 其中 store | 7 | `GET /store/plugins`、`GET /store/plugins/{id}`、`POST /store/refresh`、`GET /store/presets`、`POST /store/install`、`POST /store/update`、`GET /store/jobs/{id}` |
| 其中业务（主 mux） | 86 | 93 − 7 |
| 主 mux 外 UDS-only（业务） | 1 | `POST /api/v1/system/self-update` |
| **端点总数** | **94** | 86 + 7 + 1 = **87 业务 + 7 store** |

### 2.3 注册段清单（两条路径相加必须闭合）

| 注册段 | 具体路由 | 兜底 | 说明 |
| --- | --- | --- | --- |
| `routes()`（`handlers.go:78`） | 69（61 业务 + 7 store + 1 healthz） | 6 | 75 条注册 − 6 兜底 = 69 |
| `registerCaptcha`（`server.go:450`） | 1 | 0 | `GET /api/v1/auth/captcha`（ADR-0057） |
| `registerRestartRoutes()` | 3 | 0 | `GET /system/restart/confirm-token`、`POST /system/restart`、`POST /system/config`（ADR-0056） |
| `registerLogAlertRoutes()` | 5 | 1 | `/api/v1/log-alerts` 5 条具体路由 |
| `registerSiteImportRoutes()` | 1 | 1 | `GET /api/v1/site-import/scan` |
| `registerSiteRewrite()` | 3 | 0 | `GET/PUT/DELETE /api/v1/sites/{domain}/rewrite`（task-190） |
| `registerSecurityCenterRoutes()` | 5 | 0 | `security/overview`、`security/sessions`、`sessions/revoke-others`、`sessions/{id}`、`login-records` |
| `registerMigrateDB()` | 2 | 2 | `POST /migrate/db/preview`、`POST /migrate/db/apply`（task-192） |
| `registerMigrateCron()` | 2 | 1 | `GET /migrate/cron/preview`、`POST /migrate/cron/apply`（task-192） |
| `registerMigrateRewrite()` | 2 | 2 | `GET /migrate/rewrite/preview`、`POST /migrate/rewrite/apply`（**task-194，本轮翻车源头**） |
| `registerFirewallV6()` | 1 | 0 | `POST /firewall/ip/validate`（task-192） |
| `staticRoutes()` | 2 | 0 | `GET /{$}`、`GET /assets/*`（单列） |
| **合计** | 69+1+3+5+1+3+5+2+2+2+1+2 = **96**，减静态 2、healthz 1 → **93**，加 UDS 1 → **94** | 13 | 与 §2.2 一致 |

### 2.4 旧值 81 的偏差定位（task 卡给的 76/78 同样不成立）

修前 `docs/CORE.md` §2.4 写 `共 81 个端点（74 业务 + 7 store）`，其自述算式为
`routes() 69 + registerRestartRoutes 3 + 「独立注册」5 + registerCaptcha 1 + UDS 1 + staticRoutes 2 = 81`。

问题在「独立注册」那一段被整体当成 5 条，实际是 **21 条**（logalerts 5 + siteimport 1 + siterewrite 3 + 安全中心 5 + migrateDB 2 + migrateCron 2 + migrateRewrite 2 + firewall 1）。**少算 12 条**（81 → 93 主 mux），再加主 mux 外 UDS 1 条 = **94**。逐项核对：

| 组 | 文档当成的条数 | 实际 | 差额 |
| --- | --- | --- | --- |
| 安全中心（sessions） | 0（只写"独立注册"） | 5 | +5 |
| migrate/db | 0 | 2 | +2 |
| migrate/cron | 0 | 2 | +2 |
| migrate/rewrite（task-194） | 0 | 2 | +2 |
| firewall ip/validate | 0 | 1 | +1 |
| 合计 | — | 12 | **+12** |

因此：

- 任务卡写的「CORE.md 仍 76、应为 78」是**过时基线**——HEAD 上 CORE.md 已是 81（task-192 推进），但 81 本身算错；
- 按源码真值，正确值是 **94（87 业务 + 7 store）**，不是 78，也不是 81；
- 本轮不采用任务卡的数字，改用源码推导（红线二：事实驱动，不拍脑袋）。

### 2.5 三份文档的同步落点

| 文件 | 位置 | 修前 | 修后 |
| --- | --- | --- | --- |
| `docs/CORE.md` | §2.4 端点总数 | `81 个端点（74 业务 + 7 store）` | `94 个端点（87 业务 + 7 store）` |
| `docs/CORE.md` | §2.4 端点口径 + 交叉核对 | 5 条兜底、独立注册一行带过、算式不闭合 | 13 条兜底、逐组 25 条、`61 + 25 = 86`、`+7 store = 93`、`+UDS 1 = 94` 两侧闭合 |
| `docs/CORE.md` | §12.2 计数变化链 | `70 → 71 → 72 → 73 → 76 → 81` | `… → 81 → 94`，并写明 81 少算 12 条与 task-194 的 2 条 |
| `README.md` | 文档表 `docs/CORE.md` 行 | `73 个端点（66 业务 + 7 store，含 …` | `94 个端点（87 业务 + 7 store；主 mux 93 … 另 1 条 UDS-only …）` |
| `AGENTS.md` | §6 细则索引 `docs/CORE.md` 行 | `HTTP API **73 个端点**：66 业务 + 7 store` | `HTTP API **94 个端点**：87 业务 + 7 store（主 mux 93 …）`，并补 task-190/192/194 来源与 `73→76→81→94` 演进链 |

三处口径一致、互指（CORE §2.4 ↔ §12.2 ↔ README/AGENTS），不再出现 73/76/81 三个数并存。

## 3. 门禁命令与退出码

修后（本报告已落盘，链接可达）：

```console
$ bash scripts/docs-check.sh; echo "EXIT=$?"
[INFO] 已排除 .agents/verify/（冻结证据，按证据规范而非文档模板）
[INFO] 文档计数: 144 份（docs/**.md + .agents/**.md，不含 verify）· 证据计数: 667 份（.agents/verify/，仅参与链接检查）
-- 1/6 必需文件 --        [PASS]
-- 2/6 元信息 --          [PASS] 全部 144 份文档元信息合规
-- 3/6 相对链接可达性 --   [PASS] 检查 1805 条相对链接，全部可达（兄弟仓豁免 0 条）
-- 4/6 占位词 --          [PASS] 全部 ≤ 2 次
-- 5/6 行数 --            [WARN] 行数越界 11 份（WARN，不阻断；含 docs/CORE.md:455）
-- 6/6 关键口径 --        [PASS]
docs-check: 5 pass, 1 warn, 0 fail
EXIT=0
```

WARN 逐条比对：修前修后同为 11 份（`CORE.md` / `DATA-MODEL.md` / `DESIGN-REDUCTION.md` / `DETAIL.{md,de,en,es,fr,pt,ru}.md` / `SECURITY.md`），**无新增 WARN 文件**，符合「仅允许既有 WARN」。(`docs/CORE.md` 行数 455 未变——改动均为行内替换，未增加行数。)

## 4. 写域与提交

### 4.1 diff 范围

```console
$ git status --short docs/CORE.md README.md AGENTS.md .agents/verify/ux-wording-go.md
 M .agents/verify/ux-wording-go.md
 M AGENTS.md
 M README.md
 M docs/CORE.md

$ git diff --stat
 .agents/verify/ux-wording-go.md | 2 +-
 AGENTS.md                       | 2 +-
 README.md                       | 2 +-
 docs/CORE.md                    | 4 ++--
 4 files changed, 5 insertions(+), 5 deletions(-)
```

全部落在写域内；未触碰 `internal/**`、`scripts/**`、`web/**`，未改路由代码（只改文档描述与 1 条相对链接）。

### 4.2 提交

- 提交：`7c65f98d84beb3deac8aeec493aa0420cffa9fa8`（短 sha `7c65f98`），`[agent:docs-fix-r24]`，`5 files changed, 229 insertions(+), 5 deletions(-)`；`git show --stat` 核对 5 个文件全部在写域内（`docs/CORE.md` 4 行、`README.md` 2 行、`AGENTS.md` 2 行、`ux-wording-go.md` 2 行、本报告新增）。
- 未 push、未 amend、未 `git add .`（G-12 / 提交原子性：`git add` 新文件后同一指令内立即 `git commit -m ... -- <5 个精确路径>` 一步到位）。
- 本报告的 sha 回填为追加提交（同 `874c73e` 先例），不改写历史。

## 5. 残余与边界

1. **`docs/PARITY-GAP.md:55` 仍写 73 端点**（`15 个包、HTTP API 73 端点（66 业务 + 7 store）`）。该文件不在本卡写域，未改；建议后续文档卡一并同步为 94，否则仍是双源。已确认全仓除该文件外无其他 73/76/81 残留：`grep -rn "73 个端点\|76 个端点\|81 个端点\|66 业务\|74 业务" docs/*.md README.md AGENTS.md QUICKSTART.md`。
2. **计数口径依赖手工核对**：`docs-check` 不校验端点计数（无自动断言），本次靠「109 处注册逐处解析 + 两侧闭合算式」自证。若要防回退，需新增脚本把 `HandleFunc` 解析结果与文档数字比对，属新门禁，不在本卡范围。
3. **UDS-only 端点是否计入**属口径选择而非事实：本次沿用历史口径（计入并单列）。若后续改为「只数主 mux」，总数应写 93（86 业务 + 7 store），需在同一处统一改三份文档。
4. **`.agents/verify/` 内 4 处历史 `../docs/` 命中保留原样**（§1.2）：它们是记录 bug 的栅栏内 diff / 叙述，改写会破坏冻结证据；`docs-check` 的 `links_of()` 已跳过围栏，不影响门禁。
5. 本卡未跑 `make check` 全量（21 段，含跨仓 24 插件仓），仅跑任务卡指定的 `docs-check`；`docs-check` 是 `make check` 第 1 段，静态文档面已绿。
