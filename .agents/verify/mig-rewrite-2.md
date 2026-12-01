> 状态: 验收报告 · 卡: task-194 · 归属: agent `mig-rewrite-2` · 更新: 2026-12-01
> 写域: `kore/internal/core/httpapi/{siteimport_rewrite.go,handlers_migrate_rewrite.go,server.go}`、
> `kore/web/migrate-rewrite.js`、`kore/web/app.js`、`kore/Makefile`、
> `kore/web/i18n/{zh-CN,en-US}.js`、`kore/web/embed.go`、`kore/docs/FEATURE-PARITY.md`、
> `kore/.agents/verify/mig-rewrite-2.md`（本文件）

# 伪静态迁移（宝塔 / 1Panel → Kore site.rewrite）· task-194

## 0. 结论

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 解析：BT `vhost/rewrite/<域名>.conf` + 1Panel rewrite 目录 → 站点映射 + 规则文本 | ✅ | §1（fixture：BT / 1Panel v2 / 自定义目录） |
| 白名单：与 site 插件 / 内核 tokenizer 同口径 | ✅ | §2（6 正例 + 15 反例子测试全过） |
| 预览：可搬 / 危险指令 / 站点不存在 / 目标已有规则→覆盖确认 | ✅ | §3（五状态 fixture + 覆盖 409） |
| apply：受控写 `site.rewrite.set` → `get` 回读比对 → 不一致回滚原规则 | ✅ | §4（两条回滚分支单测） |
| E2E：隔离真 nginx + 真 site 插件 + 真迁移端点 | ✅ | §5（301 / rewrite 命中真实文件 / 幂等） |
| 接线：`server.go` 一行 `server.registerMigrateRewrite()` | ✅ | §6 |
| 前端：`web/migrate-rewrite.js` `{render(el)}` + Makefile/embed/app.js/i18n | ✅ | §7（`node --check`、`make frontend` 0） |
| 双端截图 + 产品自评 | ✅ | §7（1440×900 / 390×844） |
| `go build` / `go test ./internal/core/httpapi/...` | ✅ exit 0 | §8 |
| 提交 | ✅ | `ed15269cdbcf17ae3dfd1099c3433c6324d637e7`（本报告另起一条） |

**一句话**：伪静态页签只读解析源面板规则，写前用与 site 插件逐字同口径的白名单预检，
写只走 `site.rewrite.set` 受控通道，写完 `get` 回读比对、不一致回滚原规则；并用真 nginx
证明迁移后的 `/old-path/` 真的 301、`/news/x` 真的命中被 rewrite 的真实文件。

## 1. 解析（只读，不碰源面板）

新增 `internal/core/httpapi/siteimport_rewrite.go`：

- 面板目录：
  - 宝塔：`<root>/vhost/rewrite/*.conf`（默认 `/www/server/panel`）
  - 1Panel：`apps/openresty/openresty/conf/rewrite`、`apps/openresty/conf/rewrite`、
    `www/sites`（v2 按站点：`www/sites/<域名>/rewrite/<域名>.conf`）
  - 用户直接把任意 rewrite 目录填进 root → 按「自定义目录」扫描
- 站点映射：文件名去 `.conf` 得域名，用小写域名形状校验（与 site 路由同口径）；
  非法文件名（如下划线）跳过并给「伪静态文件应以主域名命名」。
- 只读红线：仅 `os.Stat / WalkDir / ReadFile`；不读源面板 SQLite、不执行 nginx、
  不写源目录一个字节。单文件上限 256 KiB、单次 240 个文件、深度 ≤3。
- 空文件 → `empty`；重复域名只解析第一个并给 warning。

单测 `siteimport_rewrite_test.go`：

- `TestScanRewriteImportBTPanel`：4 个文件 → demo `can`（3 行）/ php `can` / broken `danger` /
  empty `empty`；非法域名文件进 `skipped`。
- `TestScanRewriteImportOnePanelV2`：`www/sites/panel.kore.test/rewrite/...` 正确映射。
- `TestScanRewriteImportCustomDir`：直接填目录 → `panel=generic`。

## 2. 白名单（与 site 插件 / 内核 tokenizer 同口径）

允许指令与上下文矩阵（与 `kore-plugin-site/rewrite_custom.go` 逐条对应）：

| 指令 | server | location | if |
| --- | --- | --- | --- |
| `location` | ✅（块） | — | — |
| `if` | — | ✅（块） | — |
| `rewrite` | — | ✅ | ✅ |
| `return` | ✅ | ✅ | — |
| `try_files` | — | ✅ | — |

额外拒绝面（错误文案点名危险原因）：`include` / `proxy_pass` / `fastcgi_*` / `root` /
`alias` / `access_log` / `error_log` / `load_module` / `ssl_*` / `server` / `listen` /
`server_name` / `index` / Lua / Perl / njs 前缀族等；参数含 `..` 或绝对文件系统路径
（`/etc`、`/var`、`/root`…）一律拒。

与内核 tokenizer 同口径的 4 条词法拒绝（task-190 的结论，本卡在迁移预检里复刻）：

| 形态 | 迁移预检 |
| --- | --- |
| token 中间 `#`（URI 里的 `#` 需加引号） | 拒绝，给行号 |
| 未加引号 token 中出现引号 | 拒绝，提示整个参数加引号 |
| `${name}` 复合变量 | 拒绝，提示用 `$name` |
| token 中间 `{` / `}`（如 `{2,3}`） | 拒绝，提示改写 |

单测 `TestValidateMigrateRewriteAcceptsWhitelist`（6 正例）与
`TestValidateMigrateRewriteRejectsDanger`（15 反例子测试）全过；另
`TestNormalizeRewriteTextIdempotent` 锁住回读比对口径（CRLF→LF、行尾空白、首尾空行）。

## 3. 预览（逐站点状态）

`GET /api/v1/migrate/rewrite/preview?root=&panel=`（`system:admin`），在只读扫描结果上补
`site.list` / `site.rewrite.get`，逐站点给出：

| 状态 | 含义 | 可勾选 |
| --- | --- | --- |
| `can` | 目标站点存在且没有自定义规则 | ✅ |
| `overwrite` | 目标已有不同规则，迁移会整体覆盖 | ✅ + 必须二次确认 |
| `up_to_date` | 目标已有逐字节相同规则 | ❌（跳过） |
| `danger` | 规则含危险/非法指令 | ❌（带行号原因 + 怎么办） |
| `site_missing` | 目标端没有该域名站点 | ❌（提示先迁移站点） |
| `target_disabled` / `target_error` / `plugin_unavailable` | 目标停用 / 读取失败 / site 插件不可用 | ❌ |

`TestMigrateRewritePreviewStatuses` 用同一棵源目录树同时断言
`can / overwrite / site_missing / danger / empty` 五状态与汇总计数；
`TestMigrateRewriteFailsClosedWhenPluginUnavailable` 断言插件不可用时
`plugin_ready=false`、`importable=0`。

## 4. apply：受控写 + 回读 + 回滚

`POST /api/v1/migrate/rewrite/apply`（`system:admin`）请求体只有
`{root,panel,domains[],overwrite}`——**不携带规则正文**，服务端重新从源目录解析，
防「改请求体往 vhost 塞任意规则」。流程：

1. 重新扫描源目录 → 域名必须在本次扫描结果里；危险/空规则直接 400；
2. `site.list` 读目标站点 → 站点不存在 / 已停用 → 400，**一笔不写**；
3. `site.rewrite.get` 读现有规则 → 已有不同规则且未确认覆盖 → 409，**一笔不写**；
4. 逐站点 `site.rewrite.set` → `site.rewrite.get` 回读，规范化后逐字节比对；
5. 回读不一致：原来为空 → `site.rewrite.remove`；原来非空 → `set` 原文；
   回滚后再 `get` 复核，失败则明确标「回滚失败，请立即人工检查」；
6. 单站点失败不影响其它站点；`applied` 只在无失败、无回滚时为 true。

单测：

- `TestMigrateRewriteApplyOverwriteGateAndReadback`：未确认覆盖 409 且 `set` 调用 0 次；
  确认后写入 2 个站点、1 个覆盖、全部回读命中；再迁移一次全部 `up_to_date` 且不重复写。
- `TestMigrateRewriteRollbackOnReadbackMismatch`：
  - 原规则为空 → `remove` 回滚，`rolled_back=1`、`applied=false`；
  - 原规则非空 → `set` 原文回滚，回读恢复原规则。
- `TestMigrateRewriteRejectsUnknownAndDangerousDomains`：伪造域名/危险规则 400，
  且不产生任何写入。
- 覆盖 `site.rewrite.set` 返回 `proxy_cleared` 时在结果 note 里明示「原反向代理已清除」。

## 5. E2E：隔离真 nginx + 真 site 插件

`internal/core/httpapi/migrate_rewrite_e2e_test.go`，显式开启：

```
$ KORE_E2E_NGINX=1 GOCACHE=/tmp/gocache-migrw GOTMPDIR=/tmp/gotmp-migrw \
    go test -count=1 -run TestMigrateRewriteNginxE2E -v ./internal/core/httpapi/
容器就绪: nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
基线: curl -H Host:mig-rw-e2e.kore.test http://127.0.0.1:35423/ -> 200
真 nginx 生效: /old-path/ -> 301 http://mig-rw-e2e.kore.test/new-path/；/news/x -> 200 article
--- PASS: TestMigrateRewriteNginxE2E (2.63s)
ok  	github.com/pengtang1024/kore/internal/core/httpapi	2.640s
```

链路：兄弟仓 `kore-plugin-site` 真二进制（UDS + `kore.plugin.v1` 帧）→ `site.create`
建站（`nginx:alpine` 容器、独立端口、临时 conf.d/www）→ 迁移预览 `can` → 迁移 apply
`applied + verified` → curl 断言 301 与 rewrite 命中真实文件 → 容器内 `nginx -T`
必须出现迁移写入的规则 → 再 apply 全部 `up_to_date`。

跳过口径（打印具体原因，不伪造 PASS）：未设 `KORE_E2E_NGINX=1` / 无 docker /
无 `nginx:alpine` 镜像 / 找不到兄弟仓 / 插件构建失败 / 容器 20s 未就绪。

隔离声明（G-29）：容器、临时目录、动态端口；**未触碰主实例** `.kore-local*`、
`bin/kored`、8787 配置与状态。

## 6. 接线

`internal/core/httpapi/server.go`（`New()` 内、`registerMigrateCron()` 之后）：

```go
	// 伪静态迁移（task-194）：与上面两组迁移页签同策略独立注册。
	server.registerMigrateRewrite()
```

注册两条路由与尾斜杠 404：

- `GET  /api/v1/migrate/rewrite/preview`
- `POST /api/v1/migrate/rewrite/apply`

## 7. 前端与双端截图

- `web/migrate-rewrite.js`：`window.KoreMigrateRewrite = { render: mount, mount: mount }`，
  直接满足 `KoreShell.view` 的 `render(el)` 契约，不需要 app.js 适配器。
- `web/app.js`：`SHELL_VIEWS` 新增 `'migrate-rewrite'`；「配置治理」分区加入
  `migrate-rewrite`（在计划任务迁移之后、配置漂移之前）。
- `Makefile` `WEB_SRC_FILES`、`web/embed.go` 的 `//go:embed` 与注释清单同步。
- i18n：`nav.migrateRewrite`（zh-CN / en-US）。
- 交互：默认只读扫描；`can` 默认勾选，`overwrite` 不默认勾选；有覆盖项时确认按钮变为
  「确认覆盖并迁移」，服务端仅在 `overwrite=true` 时放行；结果逐站点显示
  回读命中 / 回滚 / 失败原因；移动端 44px 触摸目标。

```
$ node --check web/migrate-rewrite.js        # exit 0
$ make frontend
[OK] 前端静态产物已打包: web/dist（69 文件…）
[OK] 首屏体积达标：85864 字节 ≤ 307200 字节
[OK] i18n 增量达标：2981 字节 ≤ 3072 字节
exit=0

$ bash scripts/ui-shot.sh --scene migrate-rewrite \
    --route 'settings/governance?section=migrate-rewrite' --desktop --mobile \
    --mock .tmp/migrate-rewrite-mock.json \
    --expect-text '从宝塔 / 1Panel 迁移伪静态' --scroll-to '.kmrw-wrap'
[OK] desktop 1440x900 104975B .agents/verify/screenshots/migrate-rewrite-desktop-01.png
[OK] mobile 390x844 80007B .agents/verify/screenshots/migrate-rewrite-mobile-01.png
[DONE] scene=migrate-rewrite
```

`.tmp/migrate-rewrite-mock.json` 只用于屏蔽首次安装新手引导（`/-/onboarding`
返回 `should_auto_open=false`），截图后已删除；截图是「伪静态迁移」页签的初始状态，
扫描/结果状态由单测与 E2E 覆盖。

产品自评（G-28 三问）：

1. **解决什么用户问题**：迁移站点时伪静态不再手抄——源面板规则一次看清，
   危险指令在勾选前就标红并给行号，目标已存在规则必须确认覆盖，写完回读、
   不一致自动回滚。
2. **与宝塔 / 1Panel 差距**：能力面覆盖「自定义伪静态」的迁移与写入；差距在
   源面板的模板库可视化（Kore 仍以文本域 + 服务端白名单校验为主），以及尚无
   「按规则片段合并」——当前是整段覆盖。
3. **可用还是占位**：可用。判据是真 nginx 上 `/old-path/` 301、`/news/x` 命中
   被 rewrite 的真实文件、`nginx -T` 里出现迁移写入的规则，且二次迁移幂等。

## 8. 门禁退出码

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `GOCACHE=/tmp/gocache-migrw GOTMPDIR=/tmp/gotmp-migrw go build ./...` | 0 | 无输出 |
| `… go test -count=1 ./internal/core/httpapi/...` | 0 | `ok … 21.343s` |
| `… go test -run 'TestMigrateRewrite\|TestScanRewriteImport\|TestValidateMigrateRewrite\|TestNormalizeRewriteText'` | 0 | 11 个 Test / 15 个危险面 + 2 个回滚子测试全 PASS |
| `KORE_E2E_NGINX=1 … go test -run TestMigrateRewriteNginxE2E -v` | 0 | `PASS (2.63s)`，真 nginx 301 / rewrite |
| `node --check web/migrate-rewrite.js` | 0 | — |
| `make frontend` | 0 | 85864 B 首屏；i18n 增量 2981 B |
| `bash scripts/ui-shot.sh …` | 0 | 双端 PNG，1440×900 / 390×844 |
| `bash scripts/usability-check.sh` | 0 | 0 fail（存量 warn 不计） |
| `make docs-check` | **FAIL（存量，与本卡无关）** | 断链 `.agents/verify/ux-wording-go.md → ../docs/USABILITY.md`；该文件未跟踪、非本卡写域 |

`gofmt`（全部新增/修改 Go 文件）与 `go vet ./internal/core/httpapi/` 均 exit 0。

## 9. 提交

| 提交 | 说明 |
| --- | --- |
| `ed15269cdbcf17ae3dfd1099c3433c6324d637e7` | `[agent:mig-rewrite-2] feat(core/httpapi,web): 伪静态迁移（只读解析+白名单+apply回读回滚+页签，task-194）` |
| 本报告所在提交 | `[agent:mig-rewrite-2] docs(verify): task-194 伪静态迁移验收（解析/白名单/回滚/E2E/退出码）` |

未 push、未 amend、未 `git add .`；代码提交按 13 个精确路径，报告单独一条。

## 10. 残余（必须知道）

| # | 事项 | 影响 | 建议 |
| --- | --- | --- | --- |
| 1 | `docs/CORE.md` 端点计数仍是 76，本卡新增 2 条应为 78；`README.md` / 根 `AGENTS.md` 仍写 73 | 文档计数漂移 | CORE.md 不在本卡写域；下一张文档卡按 §2.4/§12.2 同步 |
| 2 | `make docs-check` 被未跟踪文件 `.agents/verify/ux-wording-go.md` 的相对链接断链卡住 | 本卡无法让该门禁转绿 | 该文件属其它任务产物，本卡未改；建议对应 owner 修链接或清理 |
| 3 | 1Panel 仅按候选目录（`conf/rewrite`、`www/sites/<域名>/rewrite`）解析，未在真实 1Panel 实例上实测 | 1Panel 版本差异可能导致目录探测不到 | 有 1Panel 的机器上按 §1 路径复核；探测不到时页面会给「把 rewrite 目录直接填进来」 |
| 4 | 依赖 site ≥ 0.11.1（`rewrite.get/set/remove`） | 旧版插件会报方法不存在 | 预览会标 `target_error` 并提示升级；不会写入 |
| 5 | `site.rewrite.set` 对含 `location /` 的规则会清除原反向代理 | 迁移后反代丢失（插件既定行为） | apply 结果 note 已明示；迁移前预览可看到目标现有规则 |
| 6 | 截图只覆盖页签初始状态（扫描是按需触发，不自动扫） | G-28 证据不含结果态 | 结果态由单测 + 真 nginx E2E 覆盖；如需结果态截图需给 ui-shot 加交互能力 |
| 7 | E2E 依赖 docker + `nginx:alpine` 镜像 + 兄弟仓 `kore-plugin-site` | 无这些条件时 skip | 已按「不可用打印具体原因」实现；本机实跑 PASS |
| 8 | 主实例运行态未改动 | — | 本卡只用隔离实例（ui-shot / docker），未动 `.kore-local-*` 与 8787 |
