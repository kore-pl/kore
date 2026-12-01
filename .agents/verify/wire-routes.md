# task-192 · 三组后端路由 + 两个前端页签接线（集成卡）验收

- 执行者：`wire-routes`（集成）
- 日期：2026-12-01 19:0x–19:4x +08:00
- 环境：`GOCACHE=/tmp/gocache-wire GOTMPDIR=/tmp/gotmp-wire`（已先 `mkdir -p`）
- 结论：**5 条后端路由已在 `New()` 接线并经隔离实例只读探测（无 404、契约正确）；迁移页签进入「设置 → 配置治理」分区并出双端截图；端点计数/能力矩阵/版本引用同步。** 验证命令全绿（`go build` / `go test` / `make frontend` / `docs-check` / `store-check` 均 exit 0）。残余见 §7（主实例未重启、G-33 A4 存量红、写域偏离三处）。

## 1. 接线行（代码事实）

| # | 文件 | 位置 | 内容 |
| --- | --- | --- | --- |
| 1 | `internal/core/httpapi/server.go` | `New()`，`registerSiteRewrite()` 之后（`:461`） | `server.registerMigrateDB()` / `server.registerMigrateCron()` / `server.registerFirewallV6()` 三行 + 注释（沿用「独立注册、不写 `routes()`」策略，注册顺序无关） |
| 2 | `Makefile` | `:85` `WEB_SRC_FILES` | `site-migrate.js` 之后追加 `migrate-db.js migrate-cron.js`（`web-dist`/`dist` 目标随 `$(WEB_SRC_FILES)` 自动拷贝） |
| 3 | `web/app.js` | `:1940`、`:1942` `SHELL_VIEWS` | `'migrate-db': ['KoreMigrateDB', '/assets/migrate-db.js', 'nav.migrateDb', '数据库迁移']`；`'migrate-cron': ['KoreMigrateCronView', '/assets/migrate-cron.js', 'nav.migrateCron', '计划任务迁移']` |
| 4 | `web/app.js` | `:2137` 配置治理分区 | `sections('snapshot', 'migrate', 'migrate-db', 'migrate-cron', 'config-drift')`——两页作为「设置 → 配置治理」tab 内分区，默认仍 `snapshot` |
| 5 | `web/app.js` | `:1976` `LEGACY_SUB` | `'migrate-db'` / `'migrate-cron'` → `['settings','governance']`，旧 hash 深链可达 |
| 6 | `web/app.js` | `:1841–1900` | `KoreMigrateCronView` 适配器：`migrate-cron.js` 只导出 `mount`（无 `render`），壳的 `lazyView/ensureModule` 契约是 `render`；适配器首次进入时注入 `/assets/migrate-cron.js` 再转调 `mount(el)`，导出名故意与模块不同名以免被脚本覆盖 |
| 7 | `web/i18n/zh-CN.js` `web/i18n/en-US.js` | `nav` 段 | `nav.migrateDb`（数据库迁移 / Database migration）、`nav.migrateCron`（计划任务迁移 / Cron migration） |
| 8 | `web/embed.go` | 注释清单 + `//go:embed` | 路径清单 67→69，补 `dist/migrate-db.js`、`dist/migrate-cron.js`；`make frontend` 产出「68 文件」= 66 源 + 英文包 + 迁移两页 |

后端实际新增 **5 条端点**（均 `system:admin` 或 `system:read`，见各 handlers 注释）：

```text
POST /api/v1/migrate/db/preview      (registerMigrateDB)
POST /api/v1/migrate/db/apply        (registerMigrateDB)
GET  /api/v1/migrate/cron/preview    (registerMigrateCron)
POST /api/v1/migrate/cron/apply      (registerMigrateCron)
POST /api/v1/firewall/ip/validate    (registerFirewallV6)
```

## 2. 路由探测（隔离实例，未触碰 8787）

- 二进制：`/tmp/wire-kored`（`CGO_ENABLED=0 GOWORK=off go build -trimpath -buildvcs=false -ldflags '-s -w' -o /tmp/wire-kored ./cmd/kored`，exit 0；**未覆盖 `bin/kored`**）
- 实例：`/tmp/wire-probe/config.yaml`（state/run/log 全落 `/tmp`，端口 `127.0.0.1:60025` 自动选空闲；`admin-password --set --stdin` 写测试口令，仅隔离配置）
- 登录：`POST /api/v1/auth/login` → `{"authenticated":true}`，后续带会话 cookie + `X-Kore-CSRF`

| 探测（已登录） | 结果 | 判定 |
| --- | --- | --- |
| `POST /migrate/db/preview` `{}` | `400 E_INVALID`「请填写源面板元数据库文件的绝对路径」 | 已接线（非 404），参数校验生效 |
| `POST /migrate/db/apply` `{}` | `400 E_INVALID` 同上 | 已接线 |
| `GET /migrate/cron/preview` | `200` `{"panel":"none","total":0,"importable":0,"tasks":[],"warnings":[...]}` | 已接线；隔离机无面板，空计划 + 探测记录符合预期 |
| `POST /migrate/cron/apply` `{}` | `400 E_INVALID`「ids 必填：请先在预览里勾选要迁移的任务」 | 已接线 |
| `POST /firewall/ip/validate` `{"ip":"2001:db8::1"}` | `200` `{"valid":true,"family":"ipv6","normalized":"2001:db8::1","cidr":false}` | 已接线，v6 归一化正确 |
| 控制组 `POST /migrate/db/nope` | `404 E_NOTFOUND`「路由不存在」 | 404 形状基线，证明上表非「兜底 200」 |

## 3. 前端与双端截图（G-28）

`scripts/ui-shot.sh` 隔离实例（`--binary /tmp/wire-kored`，`--mock` 仅桩 `/-/onboarding` 防引导弹窗遮挡；页面数据全部来自真实模块渲染，未桩业务端点）：

| 文件 | 尺寸 | sha256 前12 | 字节 |
| --- | --- | --- | --- |
| [migrate-db-desktop-01.png](screenshots/migrate-db-desktop-01.png) | 1440x900 | `458eff802389` | 123333 |
| [migrate-db-mobile-01.png](screenshots/migrate-db-mobile-01.png) | 390x844 | `f8f2b620758d` | 93197 |
| [migrate-cron-desktop-01.png](screenshots/migrate-cron-desktop-01.png) | 1440x900 | `3204e54c8da3` | 98930 |
| [migrate-cron-mobile-01.png](screenshots/migrate-cron-mobile-01.png) | 390x844 | `e8e3804a55dc` | 73209 |
| [firewall-wire-desktop-01.png](screenshots/firewall-wire-desktop-01.png) | 1440x1495 | `61adc50178bc` | 212007 |
| [firewall-wire-mobile-01.png](screenshots/firewall-wire-mobile-01.png) | 390x844 | `b33905a51c4c` | 73280 |

- 路由与视口断言：`ui-shot` 的 `--route 'settings/governance?section=migrate-db|migrate-cron'` 命中 `KoreShell.current()`；`--expect-text` 分别用模块内唯一文案（`源面板元数据库` / `扫描任务`），避免只匹配分区 tab 文案的假阳性（首轮截图正是这样发现模块表单没渲染）。
- 手机端 390x844 单列布局、无横向溢出（表单单列、说明折行）。
- 防火墙页为回归证据：页面代码本卡未改，隔离机无 firewall 插件，展示「插件未安装」空态 + IPv6 预设/提示（v6 chip 与「示例 IPv6」可见），证明新路由接线未破坏既有网络边界分区。

**产品定位自评（G-28 第③项）**

1. 解决什么：把「从宝塔 / 1Panel 迁到 kore」的**库与计划任务**落地页补齐——先只读预览「能不能搬 / 为什么 / 怎么办」，勾选后建库建账号/写 crontab 并回读，失败逆序回滚；与站点/SSL 导入同一条迁移链路。
2. 与宝塔 / 1Panel 差距：两家迁移工具都在自家生态内（宝塔迁移 / 1Panel 备份恢复），**跨面板只读导入**是差异点；本页不读源库口令、临时口令需迁移后在数据库页重置，属安全默认而非能力缺口。
3. 当前状态：**可用**（非占位）——表单、预览、状态卡、勾选、页内二次确认、结果/回滚表均已渲染；隔离机无插件时给「插件未安装 + 怎么办」空态。

## 4. 文档同步（G-06）

| 文档 | 改动 |
| --- | --- |
| `docs/CORE.md` | 端点总数 **76 → 81**（69 业务 + 7 store → **74 业务 + 7 store**）；§2.4 独立注册清单补 `registerMigrateDB` / `registerMigrateCron` / `registerFirewallV6` 与 5 条路由说明；§12.2 计数链 `70 → 71 → 72 → 73 → 76 → 81`；交叉核对补「task-192 再 +5」 |
| `docs/FEATURE-PARITY.md` | 「迁移导入」行改为 **站点 / SSL / 数据库 / 计划任务已支持；伪静态待下一卡**，补两组 commit（`cce1adf` / `6556dcb`）与接线事实 |
| `docs/PLUGIN-MATURITY.md` | 防火墙行与 §99：删「IPv6 名单不做」，改为 task-188 已交付（`8746a7c`，`allow6`/`deny6` + `ip6 saddr`，0.4.0），真 nft 下发仍待 root 复验（保留历史快照口径） |
| `../kore-plugin-firewall/CONTRIBUTING.md` | `dist/firewall-0.3.2.tar.gz` / `tag v0.3.2` 三处 → `0.4.0`；`store-check` 该仓 `[OK]`，无 `DOC_VERSION_DRIFT`（残留两条 drift 在 `site` 仓，pre-existing） |

## 5. 命令与退出码（本机 2026-12-01）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `mkdir -p /tmp/gocache-wire /tmp/gotmp-wire` | 0 | 两目录就绪 |
| `make frontend` | **0** | `web/dist（68 文件）`；首屏 gzip `85777 / 307200`；i18n 增量 `2966 / 3072` |
| `GOCACHE=... GOTMPDIR=... go build ./...` | **0** | 无输出 |
| `GOCACHE=... GOTMPDIR=... go test -count=1 -timeout 900s ./internal/core/httpapi/...` | **0** | `ok github.com/pengtang1024/kore/internal/core/httpapi 18.791s` |
| `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` |
| `bash scripts/store-check.sh` | **0** | `[OK] kore-plugin-firewall`；本仓无 `DOC_VERSION_DRIFT` |
| `node --check web/app.js web/i18n/zh-CN.js web/i18n/en-US.js web/migrate-db.js` | **0** | 语法通过（`migrate-cron.js` 未改） |
| `gofmt -l`（server.go + 3 个测试文件） | 0 | 空输出（已格式化） |
| `scripts/ui-shot.sh` × 3 场景（`migrate-db` / `migrate-cron` / `firewall-wire`，desktop+mobile） | **0** | 6 张 PNG，尺寸见表 |
| `bash scripts/usability-check.sh --no-run-tests` | **1（存量红，见 §7-2）** | `0 pass, 502 warn, 5 fail`；5 条 FAIL 全在 `web/migrate-db.js` 的「实例」文案（HEAD 已存在） |

## 6. 写域偏离（3 处，全部因接线涟漪，非本卡业务改动）

1. **`internal/core/httpapi/{handlers_firewall_v6_test.go, siteimport_db_test.go, siteimport_cron_test.go}`**：三个测试在 `New()` 之后再手动调一次 `register*()`；接线后 `New()` 已注册，同 pattern 二次注册 **panic**（`TestRegisterFirewallV6Route` 首炸）。处理：删掉 4 处重复调用并改注释，断言本身零删减（改为走真实 `New()` 接线路径，证据更强）。
2. **`web/migrate-db.js`**：`panel(title, meta)` 少写 `parent` 形参，而全部调用点是 `panel(parent, title, meta)` → 表单/结果区挂在游离节点，接线后整页只剩标题（首轮截图 `78626B` 暴露）。处理：补 `parent` 形参并 `appendChild`，5 个调用点恢复预期层级。**这是被接线暴露的交付缺陷，不修则页签不可用。**
3. **`siteimport_db_test.go` 的 mysql:8 就绪判定**：原 marker 用裸 `ready for connections`，会同时命中 **X Plugin** 行，把「临时实例尚未关停」误判为就绪，导致全包跑稳定红（单独跑偶绿，task-186 报告曾记为「偶发」）。处理：marker 收窄为 `mysqld: ready for connections`（临时实例 + 正式实例各 1 次）；E2E 断言零放宽。根因证据：手动复现日志里 `Temporary server started` / `Stopping temporary server`，且计数先到 2。

三处均已在提交信息与本节写明；若 lead 判定超出写域，可 revert 后由对应 owner 重做，但**接线本身依赖 1、2 两处修复才能绿**。

## 7. 残余与风险

1. **主实例 8787 未重启**：本卡未 `make build`、未覆盖 `bin/kored`、未改 `.kore-local.yaml`；新路由只在重新构建并重启后生效（G-29）。探测一律走隔离实例（`/tmp/wire-probe`，已停止并保留日志供复核）。发布前需 `make build` + 重启并复核 `/-/healthz`。
2. **G-33 A4 存量红（非本卡引入）**：`web/migrate-db.js` 5 条用户可见文案含「实例」——`git show HEAD:web/migrate-db.js` 同样存在（`cce1adf` 交付），本卡只是把文件注册进视图表；`usability-check` 的 A4 本就全量扫 `web/*.js`，故该门禁在 task-185 交付后即红。另 A5 的视口解析只认 `SHELL_ROUTES/HUB_DEFS`，**不解析 `SHELL_VIEWS`**，两个新视图的空状态/跳转未被门禁覆盖（存量解析缺口）。建议下一卡：改「实例」文案为「数据库服务/数据库」+ 补 A5 解析或登记 pending。
3. **`migrate-cron.js` 无 `render` 导出**：当前靠 `app.js` 的 `KoreMigrateCronView` 适配器兼容；建议模块补 `{mount, render}` 统一契约后删除适配器（下一卡）。
4. **IPv6 真 nft 下发仍未验证**（task-188 遗留）：本机非 root，只有 dry-run/形状校验；root 机需 `nft list table inet kore_fw` 复验。
5. 根 `AGENTS.md` §6 与 `README.md` 文档表仍写 73 端点（写域外，待后续文档卡统一）；本卡只更新 `docs/CORE.md`。
6. `kore-plugin-site` 的 `DOC_VERSION_DRIFT`（info 0.11.1 vs CONTRIBUTING 0.10.2）为存量，非本卡范围。
7. 未 push、未 amend、未 `git add .`。

## 8. 提交

- 代码 + 文档 + 测试涟漪（本仓）：`18ebfdc` `[agent:wire-routes] feat(core/httpapi,web): 接线数据库/计划任务迁移与 IPv6 校验路由 + 迁移页签（task-192）`（13 files changed, 102 insertions, 20 deletions）
- 插件仓（`kore-plugin-firewall`）：`3cd8bdc` `[agent:wire-routes] docs(contributing): 版本引用 0.3.2 → 0.4.0（消 store DOC_VERSION_DRIFT，task-192）`
- 本报告与 6 张截图：紧随其后的 `docs(verify): task-192 接线验收（探测/双端截图/退出码/残余）` 提交（sha 见 `git log -- .agents/verify/wire-routes.md`，不在文件内自引用）
