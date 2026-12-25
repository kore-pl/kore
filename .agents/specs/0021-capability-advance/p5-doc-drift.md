> 状态: 已完成 · 里程碑: M5 · 依据 0021 能力盘点 P5

# 0021 · P5 文档口径漂移收敛报告（p5-doc-drift）

> 执行者：p5-doc-drift（scribe）· 执行时间：2026-12-26 01:12–01:25 +08:00
> 写域：`kore/docs/{PLUGIN-CATALOG,PARITY-GAP,PLUGIN-MATURITY,FEATURE-PARITY,CORE}.md`、`kore/README.md`、`kore/AGENTS.md`（仅修正旧数字/口径行，未改门禁规则本体）+ 本报告。
> 纪律：按 G-06 逐条同步活文档事实口径；不改写历史证据文档（`.agents/verify/**`、`DECISIONS` 正文）；不改代码、不改 `spec/panel-ui/v1/**`、不改插件仓、不碰运行态、未装包、不 push；未使用 force / rebase / amend / reset / `git add .`。
> 真源：`kore/Makefile:29`（`VERSION ?= 0.2.0`）、`../kore-plugins/index/plugins.json`（29 条）、29 仓 `info.json`、`kore/internal/core/httpapi/*.go`（93 处 `HandleFunc`）、`inventory.md` §1/§2/§5.3。
> 口径原则：盘点类历史快照（PARITY-GAP 正文、PLUGIN-MATURITY §0/§2/§6、PLUGIN-CATALOG §1–§5 括注与 §13、FEATURE-PARITY §13）保留历史叙述，统一加「截至 2026-11-30 快照，当前 v0.2.0 实数见 …」并补当前实数节（PARITY-GAP §0.1、PLUGIN-MATURITY §0.1）；现役口径行直接替换为 v0.2.0 实数。

## 1. §5.3 16 条逐项旧值 → 新值 + 依据

| # | 旧表述（inventory §5.3 file:line） | 新值 / 处置 | 依据（file:line / 命令） |
| --- | --- | --- | --- |
| 1 | `docs/PLUGIN-CATALOG.md:73`「已交付 27 / 索引 27 条；29 目录 = 27 已交付 + 2 面板仓（未进索引）」 | §6.0 已交付层改为 **29 仓 / 索引 29 条**，29 仓全部已进索引并三端发版（含 `panel-web` / `panel-desktop` 0.1.1）；规划层改为 0；README.md:58,62,223 同步 | `../kore-plugins/index/plugins.json` 29 条；`.agents/specs/0020-v020-release/sync-index.md` §1、`push-gate-fixes.md`、`release-mirrors.md`；inventory §1 |
| 2 | `docs/PLUGIN-CATALOG.md:74`「两面板仓本地已实现但无 tag、无远端 → 仍属未交付」 | 改为两仓均有 `v0.1.1` tag 与三端远端、已进索引并三端发版；原「2026-12-23 无 tag/无远端」表述保留在「截至 2026-11-30 快照」从句内；README.md:58,62,225 同步（兄弟仓九件套 28→30） | `.agents/specs/0020-v020-release/push-gate-fixes.md:1-15`、`release-mirrors.md`；`kore/AGENTS.md` G-26（30 兄弟仓）；inventory §1 |
| 3 | `docs/PLUGIN-CATALOG.md:102`「索引 / 仓库 `depth_level` 26 production / 1 basic（27 仓）」 | §6.1 口径注改为 **28 production / 1 basic（29 仓，仅 `integrity`）**；`echo` 0.1.7→0.1.8；升级判据剩余基础级 2→3（含 `sysconfig`）；README.md:62 同步 | 29 仓 `info.json` 与索引逐项；inventory §1/§2；`../kore-plugins/index/plugins.json` |
| 4 | `docs/PLUGIN-CATALOG.md:80-83` lifecycle 2 resident（`site`/`monitor`）+14 lazy+6 oneshot=22 | §6 生命周期表改为 **2 resident（`site` / `terminal`）+ 27 lazy + 0 oneshot = 29**；旧 22 产品插件分解保留为「截至 2026-11-30 快照」；「为什么只有这两个常驻」改为 `site` + `terminal`（`monitor` 已转 lazy）；§13 加首个可发布版本快照注 | 29 仓 `info.json` / 索引 `lifecycle` 字段；inventory §1/§2；`.agents/verify/resource-full-load.md`（terminal 常驻实测） |
| 5 | `docs/PARITY-GAP.md:1,9,10,48,52,53,56`「v0.1.13 / 24 仓 / 24 条索引 / 23 production+1 basic / 83 内核端点」 | 正文保留 2026-11-30 现场快照原貌并在上述各行加「截至 2026-11-30 快照，当前 v0.2.0 实数见 §0.1」；新增 **§0.1 v0.2.0 当前实数订正**：v0.2.0 / 29 仓 / 29 索引 / 28+1 / 84 端点口径 / 479 方法 / 0 29 G-28 证据 | `kore/Makefile:29`；`../kore-plugins/index/plugins.json`；`grep -rn 'HandleFunc(' internal/core/httpapi/*.go \| grep -v _test.go \| wc -l` = 93；inventory §0/§1/§2/§4/§5.3 #5 |
| 6 | `docs/PLUGIN-MATURITY.md:13,16,19,70,97`「24 仓 / 完整方法面 253 / 9 仓配置契约 / 23 仓 method_capabilities / 24 索引 / 各仓旧版本」 | 正文保留 2026-11-23/12-01 快照原判并逐行加「截至 2026-11-30 快照…」；新增 **§0.1 v0.2.0 当前实数订正**：**29 仓 / 479 业务方法 / 17 仓配置契约 / 26 仓 `method_capabilities`（493 键 = 465 业务 + 28 `config.*`）/ 29 索引 / 2 resident + 27 lazy + 0 oneshot** + 29 仓当前版本全表；§6 复现命令期望值加历史快照注 | inventory §0/§1/§2/§5.3 #6；`grep -rl '"config.get"' kore-plugin-*/ --include='*.go'` = 17；29 仓 `info.json` 逐仓统计 |
| 7 | `docs/FEATURE-PARITY.md:12`「26 production / 1 basic（27 仓）；PARITY-GAP §1.2 写 23/1 已过时」 | 口径行改为索引与仓库 `info.json` 均 **28 production / 1 basic（29 仓，仅 `integrity`）**，PARITY-GAP §1.2 标为 24 仓历史快照、现役见其 §0.1；`AGENTS.md` §6 PLUGIN-MATURITY 索引行同步 29 仓 / 479 方法 / 28+1 | `../kore-plugins/index/plugins.json`；inventory §1/§2/§5.3 #7；`docs/PARITY-GAP.md` §0.1 |
| 8 | `docs/FEATURE-PARITY.md:21,69-76`「18 生产级 / 2 基础级（22 域 / 20 仓）」 | §1.5 改为 **19 生产级 / 3 基础级（`ssh-guard` / `integrity` / `sysconfig`）**；§4 覆盖统计改为 **25 域 / 19（+ `network`）生产级 / 3 基础级 / 22 产品插件**；PLUGIN-CATALOG §15 `echo` 口径 18/2 → 19/3 | `docs/PLUGIN-CATALOG.md` §6.1（19/3 名单行）；inventory §5.3 #8；`scripts/copy-consistency-check.sh` 真源解析（25 域 / 19 / 3 / 22 自洽） |
| 9 | `docs/FEATURE-PARITY.md:30,31,32,33,34,36,41,42,43,44,49,50,51` 各仓旧版本 | 13 处现役版本字符串按 v0.2.0 更新：`ssl` 0.9.1、`runtime-php` 0.4.1、`runtime-node` 0.4.3、`runtime-python` 0.5.2、`db-mysql` 0.10.1、`db-postgres` 0.11.1、`redis` 0.8.1、`monitor` 0.7.1（15 业务方法）、`firewall` 0.5.1、`waf` 0.9.1（E2E 历史锚点保留）、`app-deploy` 0.4.4、`dns` 0.6.2、`container` 0.6.8；§2 前置版本口径注 + PLUGIN-MATURITY §0.1 29 仓全表 | `../kore-plugins/index/plugins.json`；inventory §2 表；inventory §5.3 #9 |
| 10 | 索引 4 条 `requires_kore` 下界 `>=0.1.0` vs 仓库 `>=0.1.15`（`../kore-plugins/index/plugins.json`；4 仓 `info.json:54,106,31,94`） | **已由 P1 收敛**（如 `.agents/specs/0021-capability-advance/p1-index-drift.md`）；P5 写域不含索引仓，未重复改动 | 实测 4 仓 `info.json` 与索引均 `>=0.1.15 <0.3.0`，29/29 逐字一致；`make version-check` exit 0 |
| 11 | `docs/FEATURE-PARITY.md:38,39,43`「sysconfig / service / network 写面当前 `E_UNSUPPORTED` 或不自动执行」 | 三行改为写面已接真实 `root_actions` 通道：**`sysconfig` 10 条 / `service` 6 条 / `network` 6 条**（ADR-0073 / ADR-0022 受控形状）；仅受控通道缺失或受保护单元时回 `E_NEED_ROOT` / `E_UNSUPPORTED` / `blocked:true`，不伪成功；`service.config.set` 仍 `E_UNSUPPORTED`；旧口径保留为「截至 2026-11-30 快照」 | 三仓 `info.json.root_actions` 实测 10 / 6 / 6；inventory §5.3 #11；`docs/FEATURE-PARITY.md` §2 三行 |
| 12 | `docs/CORE.md:64,422`、`kore/AGENTS.md:§6`、`README.md:105`「93 处 = business 75 + store 7 + catch-all 7 + static 2 + healthz 1 + 面板资产 1；主 mux 83 = 75 业务 + 7 store + 1 面板资产」 | 实测 93 = **82 具体主 mux（74 `/api/v1` 业务 + 7 store + 1 面板资产）+ 7 catch-all + 2 静态 + 2 `/-/`（`healthz` + `onboarding`）**；另 UDS-only 1 条 → 主 mux + UDS = 83，含 `/-/onboarding` = **84**；CORE.md §2.4 / §12.2、AGENTS.md §6、README.md:105 与 PARITY-GAP §0.1 同步，旧分解标为 2026-11-30 快照 | `grep -rn 'HandleFunc(' internal/core/httpapi/*.go \| grep -v _test.go \| wc -l` = 93；`handlers.go:81-84`、`server.go`；inventory §1/§5.3 #12 |
| 13 | `docs/CORE.md:64` §2.4 路由清单未逐条列出 19 条现网具体路由 | §2.4 新增「现网具体路由补列」20 行表（`GET /-/onboarding`、`POST /api/v1/onboarding/done`、`GET /api/v1/system/disk-usage`、5 条 `snapshots`、`log-alerts` 5 条、`security/status`、`security/ipallow` ×2、`security/totp/{begin,enable,disable}` 与 §2.9 面板资产路由），逐条给 `file:line` | `internal/core/httpapi/handlers.go:83-88,125-130,151-155`、`handlers_disk.go:26`、`handlers_logalerts.go:63-68`、`handlers_security.go:20-27`、`CORE.md` §2.9；inventory §5.3 #13 |
| 14 | `spec/panel-ui/v1/api-map.json` 73 条 vs Go 82 条具体主 mux；`ia.json:294` 等 15 条虚假方法声明 | **已由 P2 收敛**（api-map 补 `PUT /api/v1/security/tokens/{id}` → 74 条，ia.json 虚假 `(plugin,method)` 归零；见 `.agents/specs/0021-capability-advance/p2-contract-fix.md`）；P5 写域不含 `spec/panel-ui/v1/**`，未重复改动 | 实测 `api-map.json` 74 端点且含 `PUT /api/v1/security/tokens/{id}`；`ia.json` 无 `site/site.write`；P2 报告 §1/§3 |
| 15 | `README.md:58,62,205,223`「27 已交付 + 2 本地面板仓未进索引/未发版/无远端」「24 个插件全装」 | 改为 **29 仓全部已进索引、已发版、有三端远端**，插件总数 29；同时同步 v0.2.0（原 v0.1.16）、30 兄弟仓九件套、84 端点口径 | `../kore-plugins/index/plugins.json`；`kore/Makefile:29`；`.agents/specs/0020-v020-release/`；inventory §1/§5.3 #15 |
| 16 | `kore/web/src/views/sites/types.ts:245` 注释 `GET /api/v1/invoke/ssl/ssl.list` | **P5 写域不含代码文件，未改**：注释仍写 GET，实际 `web/src/views/sites/api.ts` 经 `invoke('ssl','list',{})` 走 **`POST /api/v1/invoke/ssl/ssl.list`**（`api.ts:33` 注释与 `api/client.ts` 口径）；转交后续代码侧修正 | `kore/web/src/views/sites/types.ts:245`、`web/src/views/sites/api.ts:33,42`、`web/src/api/client.ts`；inventory §5.3 #16 |

**汇总**：§5.3 16 条中，P5 活文档直接收敛 **13 条**（#1–#9、#11–#13、#15）；#10 与 #14 在 P5 开工前已分别由 P1 / P2 收敛并实测复核；#16 为代码注释、越出 P5 写域，已如实标注并留待代码侧处理。

## 2. 门禁验证（命令 + 退出码 + 关键输出）

工作目录 `kore/`：

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；既有 WARN 为 11 份文档行数越界，未新增断链或元信息违规 |
| `bash scripts/secret-check.sh` | 0 | `secret-check: 0 FAIL / 56 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` |
| `make version-check` | 0 | `[ OK ] version-check: 内核 VERSION=0.2.0 覆盖 29 个插件，全部落在 requires_kore 区间内` |
| `make canonical-check` | 0 | `copy-consistency-check: 20 pass, 0 warn, 0 skip, 0 fail`；`canonical-check: 15 pass, 0 warn, 0 fail` |

编辑前后基线一致（5 pass / 1 warn / 0 fail；0 FAIL；version-check 0；canonical-check 0）。

## 3. 边界声明

- 未触碰 `.kore-local*` / `8787` / `bin/kored` 等运行态资产；未改任何源码、测试、`spec/panel-ui/v1/**`、插件仓与索引仓。
- 本任务为纯文档口径收敛，未跑 `go build/test`（按项目规范测试与验证在 VM 内执行）；以上 4 项门禁均为本机可执行静态文档门禁且全部 exit 0。
- 历史快照正文不涂改：PARITY-GAP 正文、PLUGIN-MATURITY §0/§2/§6、PLUGIN-CATALOG §1–§5 括注与 §13、FEATURE-PARITY §13 均显式标明快照时点并指向 v0.2.0 实数入口。
