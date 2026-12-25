> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 / ADR-0081 / v0.2.0 现状

# 0021 · 29 仓插件能力覆盖与缺口盘点（v0.2.0 现状）

> 执行者：capability-audit（architect，只读分析）· 采样时间：2026-12-26 00:53–01:15 +08:00
> 纪律：只读，未改任何源码 / 索引 / 运行态 / git 历史，未装包、未 commit/push。
> 基线：`kore/Makefile:29` `VERSION ?= 0.2.0`；29 个 `../kore-plugin-*/info.json`；`../kore-plugins/index/plugins.json`（29 条）；`kore/spec/panel-ui/v1/{ia.json,api-map.json}`；`kore/internal/core/httpapi/*.go`；`.agents/verify/screenshots/`（1635 张 PNG）与 `.agents/verify/*.md`。
> 口径：一切数字以源码与文件实测为准；无法从文件确认的项标「未确认」并给线索。

## 0. 采样口径

- **业务方法总数**：按 `dispatch case` / `businessVerb(s)` / `verbRegistry` / `methodTable` / `Methods()` 白名单逐仓计数；排除 `kore.ping|shutdown|reload` 协议方法与 `<id>.config.get|set` 配置契约，排除别名（`waf.blockLog`→`logs`）与 `deniedMethods`（`container.shell|attach`）。实测 **29 仓合计 479 个业务方法**。
- **`method_capabilities` 覆盖**：`info.json` 中 26 仓声明共 **493 条键 = 465 业务 + 28 `config.*`**；未声明的 3 仓为 `echo`（5 验证方法）、`panel-web`（4）、`panel-desktop`（5），合计 14 个业务方法无 capability 声明（验证件与面板契约插件，按 ADR-0081 §4.1.2 最小面设计）。
- **索引逐项比对字段**：`version` / `depth_level` / `lifecycle` 三项 29/29 一致；`requires_kore` 索引不总是携带仓库下界（见 §5.3 漂移 #10）。
- **G-28 当前版本判定**：v0.2.0 联动发版落在 2026-12-24（`.agents/specs/0020-v020-release/push-p1.md`、`release-mirrors.md`、`sync-index.md`）；截图与自评文件最新 mtime 均为 **2026-12-23**，故「v0.2.0 发版后重取的双端证据」为 **0 仓**；28 个有 UI 的仓仅有发版前成对证据 + 自评，统一判「过期」，`echo` 无 UI 不适用。

## 1. 总览表

| 维度 | 实测值 | 证据 |
|---|---|---|
| 插件仓 / 索引条目 | **29 / 29**（含 2 面板仓；28 production / 1 basic=`integrity`） | `../kore-plugins/index/plugins.json`；各仓 `info.json` |
| 版本 / depth / lifecycle 一致 | **29/29**；2 resident（`site`、`terminal`）+ 27 lazy + 0 oneshot | 同上 |
| 业务方法总数 | **479**（26 仓 `method_capabilities` 覆盖 465；14 未声明） | §2 表；各仓 Go 白名单 |
| 内核 HTTP 端点 | `grep -rn 'HandleFunc(' internal/core/httpapi/*.go` **93 处** = 82 具体主 mux（75 业务含面板资产 + 7 store）+ 7 catch-all + 2 静态 + 2 `/-/`（`healthz` / `onboarding`）；另 UDS-only `POST /api/v1/system/self-update` 1 条 | `internal/core/httpapi/handlers.go:81-167` 等；`docs/CORE.md:64,422` |
| spec 端点 / 视图 | `api-map.json` **73** 端点；`ia.json` **10 hub / 45 page / 61 独立 HTTP 端点 / 32 invoke 登记项** | `spec/panel-ui/v1/api-map.json`、`ia.json` |
| 前端悬空 HTTP 端点 | **0**（ia.json 61 个 HTTP 端点 + 前端源码全部命中 Go 注册） | §3.1 |
| ia.json 虚假方法声明 | **15 条**（`site.write` 等，含动态族误列与跨插件候选误列） | §3.1 |
| 后端有而前端/IA 未接 | 见 §3.2 逐仓逐方法清单（静态扫描在 20 仓检出 **112 个**未在前端调用/IA 显式登记的方法，其中含动态包装已调用、内部埋点与刻意不做别名，已逐条判别） | §3.2 |
| G-28 v0.2.0 当前版本双端证据 | **0/29**；28 仓有发版前成对截图 + 自评（判过期），`echo` 不适用 | §4 |

## 2. 逐仓方法面与索引比对

白名单真源举例：`kore-plugin-site/siteverbs.go:14`（verbRegistry）、`kore-plugin-redis/internal/redisop/call.go:23,54` + `server.go:77`（methodTable/dottedMethods/lifecycleMethods）、`kore-plugin-echo/methods.go:89`、`kore-plugin-cron/methods.go:113`、`kore-plugin-discover/methods.go:45`、`kore-plugin-dns/internal/dnsop/call.go:15`、`kore-plugin-monitor/internal/monitor/call.go:28` + `workflow.go`、`kore-plugin-process/methods.go:45`、`kore-plugin-service/methods.go:25`、`kore-plugin-sysconfig/methods.go:15`、`kore-plugin-terminal/methods.go:23`、`kore-plugin-container/internal/containerop/call.go:119`、`kore-plugin-waf/internal/wafop/call.go:119`、`kore-plugin-ssh-guard/methods.go:89`、`kore-plugin-firewall/methods.go:51`、`kore-plugin-panel-web/methods.go:22`、`kore-plugin-panel-desktop/methods.go:24`。

| 仓库 | 版本 | depth_level | requires_kore | lifecycle | Go 白名单业务方法数 | method_capabilities（总 / 业务） | 索引 version / depth / lifecycle | 一致性 |
|---|---|---|---|---|---:|---:|---|---|
| app-deploy | 0.4.4 | production | `>=0.1.0 <0.3.0` | lazy | 11 | 11 / 11 | 0.4.4 / production / lazy | 一致 |
| backup | 0.7.2 | production | `>=0.1.0 <0.3.0` | lazy | 15 | 17 / 15 | 0.7.2 / production / lazy | 一致 |
| container | 0.6.8 | production | `>=0.1.0 <0.3.0` | lazy | 25 | 27 / 25 | 0.6.8 / production / lazy | 一致 |
| cron | 0.9.2 | production | `>=0.1.0 <0.3.0` | lazy | 12 | 14 / 12 | 0.9.2 / production / lazy | 一致 |
| db-mysql | 0.10.1 | production | `>=0.1.15 <0.3.0` | lazy | 35 | 37 / 35 | 0.10.1 / production / lazy | 三字段一致；`requires_kore` 漂移 |
| db-postgres | 0.11.1 | production | `>=0.1.15 <0.3.0` | lazy | 42 | 44 / 42 | 0.11.1 / production / lazy | 三字段一致；`requires_kore` 漂移 |
| discover | 0.3.3 | production | `>=0.1.0 <0.3.0` | lazy | 3 | 4 / 3 | 0.3.3 / production / lazy | 一致 |
| dns | 0.6.2 | production | `>=0.1.0 <0.3.0` | lazy | 18 | 18 / 18 | 0.6.2 / production / lazy | 一致 |
| echo | 0.1.8 | production | `>=0.1.0 <0.3.0` | lazy | 5 | 0 / 0 | 0.1.8 / production / lazy | 一致（验证件无 mc） |
| file | 0.3.8 | production | `>=0.1.0 <0.3.0` | lazy | 23 | 23 / 23 | 0.3.8 / production / lazy | 一致 |
| firewall | 0.5.1 | production | `>=0.1.0 <0.3.0` | lazy | 21 | 23 / 21 | 0.5.1 / production / lazy | 一致 |
| integrity | 0.6.2 | **basic** | `>=0.1.0 <0.3.0` | lazy | 8 | 8 / 8 | 0.6.2 / basic / lazy | 一致（唯一 basic） |
| logs | 0.5.6 | production | `>=0.1.0 <0.3.0` | lazy | 14 | 16 / 14 | 0.5.6 / production / lazy | 一致 |
| monitor | 0.7.1 | production | `>=0.1.0 <0.3.0` | lazy | 15 | 17 / 15 | 0.7.1 / production / lazy | 一致 |
| network | 0.2.2 | production | `>=0.1.15 <0.3.0` | lazy | 13 | 13 / 13 | 0.2.2 / production / lazy | 三字段一致；`requires_kore` 漂移 |
| panel-desktop | 0.1.1 | production | `>=0.1.20 <0.3.0` | lazy | 5 | 0 / 0 | 0.1.1 / production / lazy | 一致（面板契约插件无 mc） |
| panel-web | 0.1.1 | production | `>=0.1.20 <0.3.0` | lazy | 4 | 0 / 0 | 0.1.1 / production / lazy | 一致（面板契约插件无 mc） |
| process | 0.3.2 | production | `>=0.1.0 <0.3.0` | lazy | 9 | 9 / 9 | 0.3.2 / production / lazy | 一致 |
| redis | 0.8.1 | production | `>=0.1.15 <0.3.0` | lazy | 36 | 38 / 36 | 0.8.1 / production / lazy | 三字段一致；`requires_kore` 漂移 |
| runtime-node | 0.4.3 | production | `>=0.1.0 <0.3.0` | lazy | 16 | 16 / 16 | 0.4.3 / production / lazy | 一致 |
| runtime-php | 0.4.1 | production | `>=0.1.0 <0.3.0` | lazy | 16 | 16 / 16 | 0.4.1 / production / lazy | 一致 |
| runtime-python | 0.5.2 | production | `>=0.1.0 <0.3.0` | lazy | 20 | 20 / 20 | 0.5.2 / production / lazy | 一致 |
| service | 0.2.3 | production | `>=0.1.15 <0.3.0` | lazy | 12 | 13 / 12 | 0.2.3 / production / lazy | 一致 |
| site | 0.12.2 | production | `>=0.1.20 <0.3.0` | **resident** | 26 | 28 / 26 | 0.12.2 / production / resident | 一致 |
| ssh-guard | 0.7.1 | production | `>=0.1.12 <0.3.0` | lazy | 11 | 13 / 11 | 0.7.1 / production / lazy | 一致 |
| ssl | 0.9.1 | production | `>=0.1.0 <0.3.0` | lazy | 23 | 25 / 23 | 0.9.1 / production / lazy | 一致 |
| sysconfig | 0.3.2 | production | `>=0.1.15 <0.3.0` | lazy | 16 | 16 / 16 | 0.3.2 / production / lazy | 一致 |
| terminal | 0.2.4 | production | `>=0.1.0 <0.3.0` | **resident** | 9 | 9 / 9 | 0.2.4 / production / resident | 一致 |
| waf | 0.9.1 | production | `>=0.1.15 <0.3.0` | lazy | 16 | 18 / 16 | 0.9.1 / production / lazy | 一致（`blockLog` 别名不另计；`shell`/`attach` 在 container 为 `deniedMethods` 不另计） |
| **合计 29** | — | **28 production / 1 basic** | 全部 `<0.3.0` | **2 resident / 27 lazy** | **479** | **493 / 465** | **29 条** | version/depth/lifecycle **29/29**；`requires_kore` **4 仓漂移** |

`requires_kore` 漂移明细（均为仓库下界 `>=0.1.15`、索引下界 `>=0.1.0`）：`../kore-plugin-db-mysql/info.json:54`、`../kore-plugin-db-postgres/info.json:106`、`../kore-plugin-network/info.json:31`、`../kore-plugin-redis/info.json:94`；索引 4 条在 `../kore-plugins/index/plugins.json` 对应 id 条目。

## 3. 前端接线核对

核对三层：Go 真实注册（`internal/core/httpapi/*.go` 82 具体主 mux + 2 `/-/` + 7 catch-all + 2 静态，另 UDS 1）、`spec/panel-ui/v1/api-map.json`（73）、`spec/panel-ui/v1/ia.json`（45 page / 61 HTTP + 32 invoke 登记）、`kore/web/src/views/<key>/**` 源码实际调用（含 `kore-plugin-panel-web/web/src/views/**` 同源副本）。

### 3.1 「前端调用的端点在后端不存在」：运行期代码 0 条；规格层 15 条虚假方法声明 + 1 条 api-map 漏登记

- **HTTP 端点**：ia.json 全部 61 个 `kind=http` 端点在 Go `HandleFunc` 中逐项命中（含 `GET /api/v1/plugins/{id}/root-action/{action}/confirm-token` 对应 Go `handlers.go:102` 的 `{action_id}`）；前端源码 81 条 `apiGet/apiPost/...` 与模板路径全部命中 Go 注册。**0 条悬空 HTTP 端点**。
- **api-map.json 4 条非 `/api/v1` 项**（`GET /` `:1296`、`GET /-/healthz` `:135`、`GET /-/onboarding` `:148`、`GET /assets/{file}` `:1309`）分别对应 Go `server.go:684`、`handlers.go:81`、`handlers.go:83`、`server.go:685`，亦非悬空。
- **ia.json 虚假 `invoke` 方法声明（15 条）**——下列声明的路径/方法在对应插件 Go 白名单中不存在（实际前端源码不调用这些名字，属规格漂移；逐条 `file:line`）：

| # | ia.json 位置 | 声明 | Go 真实现状 |
|---|---|---|---|
| 1 | `spec/panel-ui/v1/ia.json:294-300` | `POST /api/v1/invoke/site/site.write`（`methods:["write"]`） | `../kore-plugin-site/siteverbs.go:14-44` 26 动词中无 `write`；实际站点写操作是 `create`/`set*` |
| 2–13 | `ia.json:679-699`（redis `services`）、`ia.json:1520-1526`（cron `cron`）、`ia.json:1748-1759`（`ssh-guard.apply-hardening` / `rollback-hardening`）、`ia.json:1992-1996`（discover `container` / `process`）、`ia.json` runtimes 页 `pip.install` / `pip.list` / `venv.create` / `venv.list` 对 `runtime-node` 与 `runtime-php` 两个候选 | 方法名或 pluginCandidates 不正确 | `../kore-plugin-redis/internal/redisop/call.go:23,54` 无 `services`；`kore-plugin-cron/methods.go:113` 无 `cron`；`../kore-plugin-ssh-guard/methods.go:89` 白名单无 `apply-hardening`（该 id 只做 root_action）；`../kore-plugin-discover/methods.go:45-47` 仅 `services/ports/summary/config.get`；`venv.*`/`pip.*` 仅 `../kore-plugin-runtime-python/internal/pyop/call.go` 具备 |
| 14–15 | ia.json sites/runtimes 等前缀分组 | 以家族前缀（如 `acme`、`bind`、`https`、`deploy`）充当方法名 | 实际是 `acme.*` / `bind.*` / `https.*` / `deploy.*` 的方法族，需按具体动词登记 |

- **api-map.json 漏登记**：`PUT /api/v1/security/tokens/{id}`（`internal/core/httpapi/handlers.go:133`；前端调用 `web/src/views/user-center/api.ts:232`）未出现在 `spec/panel-ui/v1/api-map.json`（该文件 `:1186` 只登记 `DELETE` 同路径）。Go 82 具体主 mux 端点相对 api-map 73 条共差 13 条（见 §5.3 #14），其中 5 条 `credentials` + `POST /plugins`（501 占位）+ `POST /plugins/{id}/root-action` 属内核内部/占位，不需前端登记。

### 3.2 「后端有能力但主壳/面板前端未接」

按 ia.json 登记与前端源码调用（含动态包装 `invokeRuntime`/`invokeDb`/`invokeBatch`/`call` 展开）比对，后端有而 IA/前端未登记或未调用的重点能力清单（**均为 Go 白名单已实现，非需求臆断**）：

| 仓库 | 未接方法（后端 file:line） | 前端现状（file:line） | 判定 |
|---|---|---|---|
| `container` | `backup` / `backups` / `restore` / `backup.rotate` / `backup.rotate.undo` / `diskUsage` / `engine.start` / `engine.stop` / `engine.restart` / `restart` / `stop`（`../kore-plugin-container/internal/containerop/call.go:119-124`；`info.json` 25 mc） | `web/src/views/container/api.ts:26` 仅 12 动词；ia.json container 页登记 17 | **部分交付**：容器备份/恢复与引擎启停后端已就绪、UI 未接 |
| `service` | `start` / `stop` / `restart` / `reload` / `enable` / `disable`（`../kore-plugin-service/methods.go:25-29`；`info.json` 6 条 `systemctl-*` root_actions） | `web/src/views/service/api.ts:182-188` 仅读面 + `config.get`/`environment`；ia.json service 页 6 | **部分交付**：写通道已由 ADR-0073 具备，UI 未接 |
| `dns` | `upstream.get` / `upstream.set` / `logs` / `record.add` / `record.update` / `record.delete` / `addRecord` / `updateRecord` / `deleteRecord`（`../kore-plugin-dns/internal/dnsop/call.go:15-18`；`info.json` 7 root_actions） | `web/src/views/dns/{ServicePanel,ReloadPanel,WritePanel,ZonesPanel,QueryPanel}.tsx` 覆盖 status/zones/records/query/engine.*/reload，未接 upstream.*/logs | **部分交付** |
| `db-mysql` / `db-postgres` | `package.install/plan/uninstall/upgrade`、`server.start/stop/restart/reload/enable/disable/logs`、`explain`；PG 另有 `cluster.upgrade/upgradePlan`、`slowlogConfig/Entries`（`../kore-plugin-db-mysql/info.json`、`../kore-plugin-db-postgres/info.json`） | `web/src/views/db/api.ts:46`、`web/src/views/db-tables/**` 接 CRUD/索引/慢查询/备份；ia.json 未登记上述管理面 | **部分交付**（包/实例管理面未接） |
| `redis` | `server.start/stop/restart/reload/enable/disable/logs`、`config.rewrite`、`copy`/`move`/`rename`/`keyRename`/`delete`/`get`/`keys`/`expire`/`persist`/`ttl`/`dbSelect`（`../kore-plugin-redis/internal/redisop/call.go:23,54`、`server.go:77`） | `web/src/views/redis/api.ts:17-23` 与 `useRedis.ts` 接 17 动词 | **部分交付** |
| `app-deploy` | `start` / `stop`（`../kore-plugin-app-deploy/internal/apop/call.go`） | `web/src/views/appdeploy/useApps.ts:125` 通过动态 `control(name, action)` 调用，实际已接（IA 未显式登记） | **IA 登记缺口**，非前端缺口 |
| `backup` | `schedule.get` / `schedule.set`（`../kore-plugin-backup/internal/backupop/call.go`） | `web/src/views/backup/api.ts:13` 直接走内核 `/api/v1/scheduler/tasks`，插件 schedule 契约未登记 | **IA 登记缺口**（前端用内核调度替代） |
| `cron` | `enable` / `disable`（`kore-plugin-cron/methods.go:113`） | `web/src/views/batch/scenarios.ts:83-96` + `invokeBatch` 动态调用，实际已接 | **IA 登记缺口** |
| `site` | `enable` / `disable`（`../kore-plugin-site/siteverbs.go:28-29`） | `web/src/views/batch/scenarios.ts:83-96` 动态调用，实际已接 | **IA 登记缺口** |
| `ssl` | `deploy.retry` / `acme.builtin.renew` / `issue`（`../kore-plugin-ssl/methods.go`） | `web/src/views/ssl/useSsl.ts:579` 已接 `https.enforce/unenforce`；`deploy.retry` 与 `acme.builtin.renew` 未在前端/IA 登记 | **部分交付** |
| `runtime-node/php/python` | `paths`（三仓 `info.json` 均有） | `web/src/views/runtimes/data.ts:91` 未调用 `paths`，IA runtimes 页亦未登记 | **IA/前端小缺口** |
| `discover` | `summary`（`../kore-plugin-discover/methods.go:45-47`） | `web/src/views/discover/**` 调用 `services`/`ports` | **部分交付**（只读汇总方法未接） |
| `firewall` | `recordFail`（`../kore-plugin-firewall/info.json`） | `web/src/views/firewall/api.ts:42-48` 未调用 | 内部/上游埋点方法，非用户动作 |
| `monitor` | `sample` / `disks`（`../kore-plugin-monitor/internal/monitor/call.go:28-85`） | `sample` 供内核 scheduler 调用；`disks` 由 `system` 聚合 | 非 UI 缺口 |
| `waf` | `blockLog`（`../kore-plugin-waf/internal/wafop/call.go:119-127`） | 兼容别名，指向 `logs` | **刻意保留的别名，不另计** |

> 注：容器 `shell`/`attach` 在 `../kore-plugin-container/internal/containerop/call.go:124` 出现在 `businessVerb` 但属 `deniedMethods`（交互式通道归 terminal，ADR / PLUGIN-MATURITY §2 行明载刻意不做），**不是**「未接」缺口；`echo` 5 方法与 `panel-web`/`panel-desktop` 方法面分别为验证件与面板契约接口（ADR-0081 §4.1.2 明确不做跨插件代理），亦不计前端缺口。

## 4. G-28 双端证据覆盖（29 仓）

统计口径：`.agents/verify/screenshots/` 内 `<场景>-desktop[-<date>].png` 与 `<场景>-mobile[-<date>].png` 同名成对；自评三问（解决什么用户问题 / 与宝塔·1Panel 的差距 / 当前「可用」还是「占位」）在 `.agents/verify/*.md` 或 `.agents/specs/*/*.md` 可查。**v0.2.0 联动发版（2026-12-24）后两目录 0 个新文件**（最新 PNG mtime 2026-12-23 17:45，最新 `.agents/verify/*.md` mtime 2026-12-23 10:14）；故全部判「过期（仅发版前证据）」。

| 仓库 | 当前版本 | 双端截图配对数 / 最新日期 | 自评报告（日期） | v0.2.0 版本判定 |
|---|---|---|---|---|
| app-deploy | 0.4.4 | 9 / 20261208 | `.agents/verify/g28-appdeploy-discover-maturity.md`（2026-12-08） | 过期 |
| backup | 0.7.2 | 16 / 20261223 | `.agents/verify/backup-redis-ui.md`（2026-11-23） | 过期 |
| container | 0.6.8 | 11 / 20261208 | `.agents/verify/g28-engine-install-fixed.md`（2026-12-08） | 过期 |
| cron | 0.9.2 | 10 / 20261223 | `.agents/verify/cron-toggle-ui.md`（2026-11-23） | 过期 |
| db-mysql | 0.10.1 | 17 / 20261223 | `.agents/verify/dbui-console.md`（2026-12-01） | 过期 |
| db-postgres | 0.11.1 | 22 / 20261223 | `.agents/verify/ui-pg-exec-selfeval.md`（2026-11-27） | 过期 |
| discover | 0.3.3 | 9 / 20261208 | `.agents/verify/g28-appdeploy-discover-maturity.md`（2026-12-08） | 过期 |
| dns | 0.6.2 | 3 / 20261208 | `.agents/verify/g28-dns-container-engine-ui.md`（2026-12-08） | 过期 |
| echo | 0.1.8 | 0 / — | — | **不适用**（无 UI 验证件） |
| file | 0.3.8 | 13 / 20261223 | `.agents/verify/files-l2.md`（2026-11-23） | 过期 |
| firewall | 0.5.1 | 12 / 20261223 | `.agents/verify/firewall-logs-ui.md`（2026-11-23） | 过期 |
| integrity | 0.6.2 | 8 / 20261125 | `.agents/verify/integrity-verify.md`（2026-11-25） | 过期（证据年代较早） |
| logs | 0.5.6 | 8 / 20261223 | `.agents/verify/firewall-logs-ui.md`（2026-11-23） | 过期 |
| monitor | 0.7.1 | 9 / 20261223 | `.agents/verify/monitor-alerts.md`（2026-12-01） | 过期 |
| network | 0.2.2 | 1 / 20261223 | `.agents/verify/net-plugin.md`（2026-12-01） | 过期（仅 1 对） |
| panel-desktop | 0.1.1 | 8 / 20261223 | `.agents/specs/0018-frontend-solidjs/panel-desktop-g28.md`（2026-12-23；取证时面板为 0.1.0） | 过期 |
| panel-web | 0.1.1 | 11 / 20261223 | `.agents/specs/0018-frontend-solidjs/panel-web-g28.md`（2026-12-23；取证时面板为 0.1.0） | 过期 |
| process | 0.3.2 | 7 / 20261223 | `.agents/verify/process-v2.md`（2026-11-23） | 过期 |
| redis | 0.8.1 | 8 / 20261223 | `.agents/verify/backup-redis-ui.md`（2026-11-23） | 过期 |
| runtime-node | 0.4.3 | 4 / 20261127 | `.agents/verify/ui-c13-node-ext-selfeval.md`（2026-11-27） | 过期（证据年代较早） |
| runtime-php | 0.4.1 | 4 / 20261127 | `.agents/verify/ui-c13-php-ext-selfeval.md`（2026-11-27） | 过期（证据年代较早） |
| runtime-python | 0.5.2 | 5 / 20261128 | `.agents/verify/ui-py-ext-selfeval.md`（2026-11-28） | 过期（证据年代较早） |
| service | 0.2.3 | 3 / 20261223 | `.agents/verify/svc-plugin.md`（2026-12-01） | 过期 |
| site | 0.12.2 | 17 / 20261223 | `.agents/specs/0018-frontend-solidjs/views-sites.md`（2026-12-23） | 过期 |
| ssh-guard | 0.7.1 | 5 / 20261130 | `.agents/verify/sshguard-ledger-selfeval.md`（2026-11-30） | 过期（证据年代较早） |
| ssl | 0.9.1 | 6 / 20261223 | `.agents/verify/ssl-deploy.md`（2026-12-01） | 过期 |
| sysconfig | 0.3.2 | 3 / 20261223 | `.agents/verify/sys-plugin.md`（2026-12-01） | 过期 |
| terminal | 0.2.4 | 8 / 20261223 | `.agents/verify/terminal-session.md`（2026-11-23） | 过期 |
| waf | 0.9.1 | 8 / 20261130 | `.agents/verify/waf-p1-ui.md`（2026-11-30） | 过期（证据年代较早） |

**汇总**：v0.2.0 当前版本 **0/29**；发版前双端+自评齐备 **28/29**（`echo` 不适用）；其中 8 仓最新配对 ≤2026-12-08（app-deploy / container / discover / dns / integrity / runtime-node / runtime-php / runtime-python），另 ssh-guard / waf 为 2026-11-30，这 10 仓应优先补拍。补充事实：`.agents/specs/0018-frontend-solidjs/gui-https-totp.md:90-91` 虽在 2026-12-25 产出 `1180×760` Slint GUI 帧（显示 `0.2.0`），但非 G-28 要求的 PC+手机成对截图与自评，不计入覆盖。

## 5. 三类缺口清单（对齐 PARITY-GAP「已交付 / 部分交付 / 未取证 / 不做」）

### 5.1 「部分交付 / 未取证」但仍可客观补做的能力

| # | 分类 | 仓库 / 方法或对象 | 现状证据 | 客观补做与验收判据 |
|---|---|---|---|---|
| A1 | 部分交付（索引漂移） | `db-mysql` / `db-postgres` / `network` / `redis` 的 `requires_kore` | `info.json:54/106/31/94` 为 `>=0.1.15 <0.3.0`，索引对应 4 条为 `>=0.1.0 <0.3.0` | 更新索引 4 条下界并重签；`bash scripts/validate-index.sh` exit 0；29/29 `requires_kore` 与 `info.json` 逐字一致；`make market-check` exit 0 |
| A2 | 未取证（G-28） | 28 个 UI 仓当前 v0.2.0 版本双端截图 + 自评 | §4，发版后 0 证据 | 隔离实例按 G-28 重拍 PC 1440×900 full-page + 手机 390×844 + 自评三问；PNG 实测尺寸合规、desktop/mobile sha 各异、`scrollWidth==innerWidth`；报告注明当前 `info.json.version` 与 G-29 未碰主实例 |
| A3 | 部分交付（后端有能力、前端未接） | `container` 11 方法（backup/backups/restore/backup.rotate/backup.rotate.undo/diskUsage/engine.start|stop|restart/restart/stop） | `../kore-plugin-container/internal/containerop/call.go:119-124`，`web/src/views/container/api.ts:26` | 前端补入口并登记 ia.json；每条 invoke 在隔离实例真跑并回读结果（备份生成 + 恢复 + 引擎状态变化），G-28 双端补拍 |
| A4 | 部分交付（后端有能力、前端未接） | `service` 6 写动词（start/stop/restart/reload/enable/disable） | `../kore-plugin-service/methods.go:25-29`；`info.json` 6 条 `systemctl-*` root_actions；`web/src/views/service/api.ts:182-188` | 前端补受保护单元确认链与启停按钮；在 root-action 可用隔离环境回读 `ActiveState` / `UnitFileState`，受保护单元断言拒绝，G-28 双端补拍 |
| A5 | 部分交付（后端有能力、前端未接） | `dns` `upstream.get/set` / `logs` / `record.add|update|delete` / `addRecord|updateRecord|deleteRecord` | `../kore-plugin-dns/internal/dnsop/call.go:15-18`，`info.json` 7 root_actions；`web/src/views/dns/**` | 前端补上游 DNS 与日志面板；invoke 真跑并回读 zone/record 与上游配置，G-28 补拍 |
| A6 | 部分交付（IA/spec 契约不准） | ia.json 15 条虚假方法声明 + api-map 漏 `PUT /security/tokens/{id}` | §3.1 | ia.json 每条 invoke `(plugin,method)` 命中 Go 白名单；api-map 补齐前端已调端点；0 悬空声明 |
| A7 | 部分交付（基础级唯一仓） | `integrity` `depth_level=basic`（G-10 剩余） | `../kore-plugin-integrity/info.json`；PARITY-GAP:85 | 边界用例已 24/24 齐备，需按 G-20 单独裁决升级；`make presets-check` 判据② 23/23 + integrity 单独复跑后改 level 并同步索引 |
| A8 | 未取证（外部资源受阻，非纯代码可补） | `ssl` 生产 CA 真签发（G05）、Linux 真机 / arm64 真机 / systemd / cgroup / SELinux（G06）、`ssh-guard` 真写宿主 `/etc/ssh`（G14） | PARITY-GAP:80,81,88 | 待真实域名 + DNS 控制权 + 公网 80 入站 / 真机资源 / 用户授权；**不自动执行**，拿到前置条件后按各 G 证据格式补验 |

### 5.2 「刻意不做」（G-11 / 架构裁决，列依据，不重开）

| 不做项 | 依据（file:line） | 口径 |
|---|---|---|
| G-11 六项：多用户/RBAC、集群/多机、模板市场、厂商云存储深度集成（含备份 S3/异地）、拖拽建站、多语言全量框架 i18n | `kore/AGENTS.md:§2 G-11`；`docs/PARITY-GAP.md:91-102`；`docs/FEATURE-PARITY.md:95-104`；ADR-0021 | 永久不排期；i18n 仅「中文为主 + 英文可选」骨架例外 |
| G-11 延伸：容器编排、多租户 SaaS、移动 App、重型主题；备份 S3/异地；DB 主从（C16）；MFA（C11）；i18n 七语言 UI（C10） | `docs/PARITY-GAP.md:102`；`docs/FEATURE-PARITY.md:35,47` | 已裁决不做，不因版本推进解禁 |
| G12 监控按天长期留存 30 天（720 点环形缓冲为上限） | `docs/PARITY-GAP.md:86`；`docs/FEATURE-PARITY.md:41`；`.agents/LOG/DECISIONS.md` round 39 行 | 明确不做，附可重开判据，不派卡 |
| G13 竞品（宝塔/1Panel）迁入（7 端点 + 4 前端页已移除，保留自有 `/migrate/export|preview|apply`） | `docs/PARITY-GAP.md:87`；`docs/FEATURE-PARITY.md:85`；2026-12-12 裁决 | 安装保证服务器干净，不读竞品宿主存量；不再作 v1.1 评估 |
| ADR-0073 / ADR-0022 / ADR-0028 受控形状表边界：`service.config.set` 保持 `E_UNSUPPORTED` | `../kore-plugin-service/methods.go:33-36` | 内核缺 `daemon-reload` 形状，需新 ADR 才重开 |
| ADR-0081 面板契约：L3 插件不做跨插件聚合/代理/转发、`panel.*` 不得成为第二个 `/api/v1/invoke`；桌面 v1 38 项不支持页面与 `panel.view.v1` | `docs/DECISIONS/0081-panel-ui-contract.md:79,145,228,232` | 取舍见 `unsupported.json`，GUI 给「在 Web 面板中打开」链接 |
| ADR-0080 方案 A 原生 JS 按需模块化、方案 C React+Vite 否决 | `docs/DECISIONS/0080-main-web-framework-solidjs.md:82,112` | 采纳 SolidJS + Vite + TS + pnpm，不重开前端框架选型 |
| 其他范围取舍：container `shell`/`attach`（归 terminal）、DNS zone 增删/DNSSEC（C5）、容器编排（C6）、ModSecurity/Naxsi（C4）、ER 关系图与「点格子」行编辑（C7）、app-deploy 建库/写 vhost（`G-13` 旧编号） | `../kore-plugin-container/internal/containerop/methodset.go:26`；`docs/FEATURE-PARITY.md:50,44,76,93`；`docs/PLUGIN-MATURITY.md:93` | 均属已裁决不做，不列为待补缺口 |

### 5.3 文档口径漂移清单（旧快照数字 vs v0.2.0 实测新值）

| # | 旧表述（file:line） | v0.2.0 实测新值 |
|---|---|---|
| 1 | `docs/PLUGIN-CATALOG.md:73`「已交付 27 / 索引 27 条；29 目录 = 27 已交付 + 2 面板仓（未进索引）」 | 索引 **29 条**，29 仓全部已进索引并三端发版（panel-web / panel-desktop 0.1.1；`.agents/specs/0020-v020-release/sync-index.md` §1、`push-gate-fixes.md`） |
| 2 | `docs/PLUGIN-CATALOG.md:74`「两面板仓本地已实现但无 tag、无远端 → 仍属未交付」 | 均有 `v0.1.1` tag 与三端远端（`.agents/specs/0020-v020-release/push-gate-fixes.md:1-15`、`release-mirrors.md`） |
| 3 | `docs/PLUGIN-CATALOG.md:102`「索引 / 仓库 `depth_level` 26 production / 1 basic（27 仓）」 | **28 production / 1 basic（29 仓）**，basic 仍仅 `integrity` |
| 4 | `docs/PLUGIN-CATALOG.md:80-83` lifecycle 2 resident（`site`/`monitor`）+14 lazy+6 oneshot=22 | 29 仓 **2 resident（`site`/`terminal`）+ 27 lazy + 0 oneshot** |
| 5 | `docs/PARITY-GAP.md:1,9,10,48,52,53,56`「v0.1.13 / 24 仓 / 24 条索引 / 23 production+1 basic / 83 内核端点」 | **v0.2.0 / 29 仓 / 29 索引 / 28+1 / 84 端点口径（§1 实测主 mux 82 + UDS 1 + `/-/onboarding` 1）** |
| 6 | `docs/PLUGIN-MATURITY.md:13,16,19,70,97`「24 仓 / 完整方法面 253 / 9 仓配置契约 / 23 仓 method_capabilities / 24 索引 / 各仓旧版本」 | **29 仓 / 479 业务方法 / 17 仓配置契约（`<id>.config.get` 或面板 methodTable）/ 26 仓 method_capabilities（493 键）/ 29 索引 / §2 表当前版本** |
| 7 | `docs/FEATURE-PARITY.md:12`「26 production / 1 basic（27 仓）；PARITY-GAP §1.2 写 23/1 已过时」 | **28 / 1（29 仓）**，且 PARITY-GAP §1.2 本身亦为 24 仓旧快照 |
| 8 | `docs/FEATURE-PARITY.md:21,69-76`「18 生产级 / 2 基础级（22 域 / 20 仓）」 | 按 `PLUGIN-CATALOG §6.1` 现为 **19 生产级 / 3 基础级**（`ssh-guard`/`integrity`/`sysconfig`） |
| 9 | `docs/FEATURE-PARITY.md:30,31,32,33,34,36,41,42,43,44,49,50,51` 各仓版本（ssl 0.9.0、runtime-node 0.4.2、db-mysql 0.7.1、redis 0.7.0、monitor 0.7.0、firewall 0.5.0、waf 0.9.0、app-deploy 0.4.3、dns 0.5.4、container 0.6.3 等） | §2 表当前版本：**ssl 0.9.1 / runtime-node 0.4.3 / db-mysql 0.10.1 / redis 0.8.1 / monitor 0.7.1 / firewall 0.5.1 / waf 0.9.1 / app-deploy 0.4.4 / dns 0.6.2 / container 0.6.8** 等 |
| 10 | 索引 4 条 `requires_kore` 下界 `>=0.1.0` vs 仓库 `>=0.1.15`（`../kore-plugins/index/plugins.json` 对应 4 条；`../kore-plugin-{db-mysql,db-postgres,network,redis}/info.json:54,106,31,94`） | 需统一为仓库 `>=0.1.15 <0.3.0`（见 A1） |
| 11 | `docs/FEATURE-PARITY.md:38,39,43`「sysconfig / service / network 写面当前 `E_UNSUPPORTED` 或不自动执行」 | 三仓 `info.json` 已声明 **10 / 6 / 6 条 root_actions**（ADR-0073 / ADR-0022 受控形状），写面已接真实通道；仅通道缺失时回 `E_NEED_ROOT`/`E_UNSUPPORTED` |
| 12 | `docs/CORE.md:64,422` 与 `kore/AGENTS.md:§6`、`README.md:105`「93 处 = business 75 + store 7 + catch-all 7 + static 2 + healthz 1 + 面板资产 1；主 mux 83 = 75 业务 + 7 store + 1 面板资产」 | 实测 93 = **82 具体主 mux（74 `/api/v1` 业务 + 7 store + 1 面板资产）+ 7 catch-all + 2 静态 + 2 `/-/`（`healthz` + `onboarding`）**；另有 UDS-only 1 → 主 mux+UDS = **83**，若含 `/-/onboarding` = **84**；旧分解既重复计入面板资产又漏 `GET /-/onboarding` |
| 13 | `docs/CORE.md:64` §2.4 路由清单未逐条列出 19 条现网具体路由 | 实测缺列（或仅简写）：`GET /-/onboarding`、`POST /api/v1/onboarding/done`、`GET /api/v1/system/disk-usage`、`GET/POST /api/v1/snapshots`、`GET /api/v1/snapshots/{id}/diff`、`POST /api/v1/snapshots/{id}/rollback`、`DELETE /api/v1/snapshots/{id}`、`GET/POST/DELETE /api/v1/log-alerts`、`POST /api/v1/log-alerts/scan`、`PUT /api/v1/log-alerts/{id}`、`GET /api/v1/security/status`、`GET/POST /api/v1/security/ipallow`、`POST /api/v1/security/totp/{begin,enable,disable}`、`GET /plugin-assets/{id}@{version}/{file}`（§2.4 仅 §2.9 提及） |
| 14 | `spec/panel-ui/v1/api-map.json` 73 条 vs Go 82 条具体主 mux；`ia.json:294` 等 15 条虚假方法声明 | 缺 13 条具体端点（其中前端已调未登记的 `PUT /api/v1/security/tokens/{id}` 应补）；15 条虚假声明见 §3.1 |
| 15 | `README.md:58,62,205,223`「27 已交付 + 2 本地面板仓未进索引/未发版/无远端」「24 个插件全装」 | **29 仓全部已进索引、已发版、有三端远端**；插件总数 29 |
| 16 | `kore/web/src/views/sites/types.ts:245` 注释 `GET /api/v1/invoke/ssl/ssl.list` | 实际 `POST /api/v1/invoke/ssl/ssl.list`（`web/src/views/sites/api.ts:42`） |

## 6. 下一轮最值得优先推进的 5 项（收益 / 成本排序）

| 优先级 | 项目 | 收益 / 成本 | 写域 | 验收标准 |
|---|---|---|---|---|
| **P1** | 索引 `requires_kore` 4 仓漂移修复 + 索引重签 | **高 / 极低**（4 行 JSON + 签名，直接消除 G-14 协议下界冲突） | `kore-plugins/index/plugins.json`、`index/versions.lock.json`、签名文件、`index/market/plugins.js` | `bash scripts/validate-index.sh` exit 0；`make market-check` exit 0；29/29 `requires_kore` 与 `info.json` 逐字一致 |
| **P2** | ia.json / api-map.json 契约纠偏（15 条虚假方法声明 + `PUT /security/tokens/{id}`） | **高 / 极低**（避免按假契约开发、对齐 73↔82 端点账） | `kore/spec/panel-ui/v1/ia.json`、`api-map.json` | 对账脚本 0 虚假 `(plugin,method)`、0 悬空 HTTP 端点；`PUT /api/v1/security/tokens/{id}` 已登记；`docs-check` 0 fail |
| **P3** | G-28 v0.2.0 当前版本双端证据补拍（先 10 仓旧证据，再全 28 UI 仓） | **高 / 中**（G-28 门禁与成熟度真源；v0.2.0 仅 patch bump，UI 未变但需重取证） | `kore/.agents/verify/screenshots/`、`kore/.agents/verify/*.md`（不改源码） | 每仓 PC 1440×900 full-page + 手机 390×844 成对 PNG、sha 各异、`scrollWidth==innerWidth`，自评三问原文注明当前版本号；隔离实例、未碰 8787 运行态 |
| **P4** | 后端已实现但前端未接的高价值能力补线：`container` 11 方法 + `service` 6 写动词（可拆两卡） | **中高 / 中**（把已交付 root_actions 能力交到用户手里） | `kore/web/src/views/container/**`、`kore/web/src/views/service/**`、`kore/spec/panel-ui/v1/ia.json`（不改插件仓） | 每条方法经 `POST /api/v1/invoke/<id>/<id>.<method>` 真跑并回读（备份/恢复/引擎状态、ActiveState/UnitFileState；受保护单元断言拒绝），ia.json 同步登记，G-28 双端补拍 |
| **P5** | 文档口径全量收敛（§5.3 16 条漂移） | **中 / 低**（消除 24 仓 / 253 方法 / 写面 E_UNSUPPORTED 等误导性旧数） | `kore/docs/{PLUGIN-CATALOG,PARITY-GAP,PLUGIN-MATURITY,FEATURE-PARITY,CORE}.md`、`kore/README.md`、`kore/AGENTS.md` | §5.3 每条已替换为新值并带 file:line；`bash scripts/docs-check.sh` 0 fail、`make secret-check` 0 fail；与 §2 实测表逐项一致 |

**不排期**：§5.2 全部「刻意不做」项，以及 A8 三项外部受阻取证（G05 / G06 / G14，待域名、真机或授权后再开考）；`integrity` 升 production（A7）需单独裁决，不随本清单自动执行。

## 7. 复跑与边界声明

```bash
cd /home/pt/Work/GolandProjects/kore-pl
# 29 仓 info.json ↔ 索引
python3 -c 'import json,glob,os; idx={p["id"]:p for p in json.load(open("kore-plugins/index/plugins.json"))["plugins"]}; \
print(sum(1 for f in glob.glob("kore-plugin-*/info.json") if all((d:=json.load(open(f)))[k]==idx[os.path.basename(os.path.dirname(f))[12:]][k] for k in ("version","depth_level","lifecycle"))), "/ 29")'
# Go HandleFunc 实测
grep -rn 'HandleFunc(' kore/internal/core/httpapi/*.go | grep -v _test.go | wc -l
# G-28 发版后证据探测（预期 0）
find kore/.agents/verify/screenshots -name '*.png' -newermt '2026-12-24' | wc -l
```

- 本次为只读盘点，未触碰 `.kore-local*` / `8787` / `bin/kored` 等运行态资产；未跑 `go build/test`（按项目规范测试与验证在 VM 内执行，本卡不承担执行验证）。
- 所有「未确认」项：无。个别历史截图对应的究竟是哪一版插件 package（部分报告未写 sha）以报告原文日期与版本号为准，已在 §4 如实标注，不外推。
