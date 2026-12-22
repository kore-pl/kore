# 0018 · 旧前端资产处置盘点（legacy JS disposition）

> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准
> 状态: 已完成（只读盘点；未删除、未提交、未改任何源码） · 里程碑: M5 · 依据 ADR-0080 §4.6 / §9 · 日期: 2026-12-23
> 写域: 仅本文件。工作区 `/home/pt/Work/GolandProjects/kore-pl`，主仓 `kore/`，分支 `main`，HEAD `0ef3419`。
> 纪律: 只做只读 git / grep / `node --check`；未运行构建或测试（项目验证默认在 VM 内）；未碰 `.kore-local*`、`bin/kored`、8787 或任何运行态资产；未 commit / push。

## 1. 结论先行

- 旧前端**已完全退出运行时**：`web/embed.go` 只 `//go:embed all:dist`，`web/dist/` 只有 Vite 三件套，Go 代码不读取任何旧 `web/*.js` / `web/*.css`。旧文件现在是纯粹的迁移过渡资产。
- 盘点结果：**62 个顶层 JS + 2 个 i18n JS + 4 个 CSS = 68 个跟踪文件**；其中 **66 个干净、2 个有未提交改动**（`web/app.js`、`web/shell.js`），没有未跟踪的旧源码。62 个顶层 JS 合计 **57,119 行**，与 inventory §2 一致。
- 两个未提交改动都**已被 SolidJS 版本取代**：`web/app.js` 的 +888/−138 是概览页重设计，其设计元素与多处文案已出现在 `web/src/views/dashboard/**`（HEAD 已提交）；`web/shell.js` 的 +2/−2 正是未跟踪 spec `0013-status-combined-size-fix` 的「连接状态按钮 44→32px」修复（该 spec 因 G-28 未满足而从未提交），而新 Shell 顶栏已没有这个控件。
- 处置建议：**B（先让用户确认两个未提交改动的去留，再一次性删除）**。确认「不要了」后等价于 A；若用户要保留，先把 diff 导出成 patch 再删。**C / D 都不推荐**：C 会留下依赖已被删除文件的半死入口；D 与 ADR-0080 §4.6 的已接受决策相悖。
- 删除不是「只 `git rm` 就完事」：同轮必须处理 **3 个门禁/脚本依赖点** 与 **29 条会断的 markdown 链接**（否则 `docs-check` / copy-consistency 自测会红）。逐项见 §7。

## 2. 仓库与运行时事实

| 项 | 事实 | 证据 |
| --- | --- | --- |
| 运行时加载 | 只托管 `dist/` 的 `index.html` + `/assets/<单段文件名>`；旧文件不在 dist | `web/embed.go:32` `//go:embed all:dist`；`internal/core/httpapi/server.go` 的 handleIndex / handleAsset |
| Go 代码引用 | 无读取；只有注释提到旧文件名（`web/alerts.js`、`web/settings.js` 等） | `grep -rn 'web/.*\.js' --include='*.go'` 仅注释命中 |
| `web/dist` 现状 | `index.html` 373 B、`index.js` 53,848 B、`index.css` 94,968 B；无旧 JS | `ls -la web/dist` |
| 旧文件跟踪状态 | 68 个全部 tracked；`git status --short web/` 在采集时（02:37）只有 ` M web/app.js`、` M web/shell.js` | `git ls-files web`、`git status --short web/` |
| 并发改动 | 02:45 另一会话修改了 `web/usability.yaml`（保留文件、非旧资产，+91/−52）；处置时不要把它混入删除提交 | `stat`、`git diff --stat -- web/usability.yaml` |
| 暂存区 | `web/` 下无 staged 改动 | `git diff --cached --stat -- web/` 为空 |
| 未跟踪旧源码 | 无（`web/` 下未跟踪项只有被 ignore 的 `dist/`、`node_modules/`、`.cache/`） | `git status --short --untracked-files=all web/` |
| stash | 空，未提交改动没有任何 stash 副本 | `git stash list` |
| 保留文件 | `web/index.html`、`embed.go`、`package.json`、`pnpm-lock.yaml`、`tsconfig*.json`、`vite.config.ts`、`usability.yaml` 均干净；`web/src/**` 493 个 tracked | `git ls-files`、`git status --short` |

## 3. 逐文件盘点

口径：`行数` = `wc -l`；`状态` 取 `git status --porcelain`；`最后提交` = `git log -1 --format='%h %cs'`；`文档引用` = `docs/` 与 `.agents/` 下引用该精确路径的 Markdown 文件数（**不含 `.agents/verify/`**，且是「引用文件数」不是行号级引用次数）。

**共同门禁面**：全部 62 个顶层 JS 与 2 个 i18n JS 仍被 `scripts/frontend-check.sh:123` 的过渡期 `node --check` glob 覆盖；其中 `store.js` / `plugins-view.js` / `settings.js` 另被 `scripts/copy-consistency-check.sh` 当作扫描目标（见 §4.1）。

### 3.1 顶层 JS（62 个，57,119 行）

| 文件 | 行数 | 状态 | 最后提交 | 文档引用 |
| --- | ---: | --- | --- | ---: |
| `alert-rules.js` | 482 | clean | d9f12c2 2026-11-27 | 1 |
| `alerts.js` | 472 | clean | ecc10bc 2026-12-06 | 6 |
| `app.js` | 3093 | **M（未提交）** | d4b362e 2026-12-12 | 23 |
| `appdeploy.js` | 1146 | clean | d9f12c2 2026-11-27 | 1 |
| `audit.js` | 616 | clean | d9f12c2 2026-11-27 | 8 |
| `backups.js` | 2040 | clean | 4a320fa 2026-12-08 | 6 |
| `batch.js` | 497 | clean | d9f12c2 2026-11-27 | 2 |
| `calendar.js` | 483 | clean | d9f12c2 2026-11-27 | 1 |
| `cert-lifecycle.js` | 483 | clean | d9f12c2 2026-11-27 | 0 |
| `config-drift.js` | 444 | clean | d9f12c2 2026-11-27 | 1 |
| `config-panel.js` | 532 | clean | d9f12c2 2026-11-27 | 2 |
| `container.js` | 1063 | clean | 53e34a5 2026-12-08 | 2 |
| `credentials.js` | 316 | clean | d9f12c2 2026-11-27 | 3 |
| `db-l2.js` | 837 | clean | d9f12c2 2026-11-27 | 3 |
| `db-mysql.js` | 299 | clean | 9628a3e 2026-12-01 | 2 |
| `db-postgres.js` | 305 | clean | 9628a3e 2026-12-01 | 1 |
| `db-tables.js` | 1383 | clean | 5841873 2026-12-01 | 1 |
| `db.js` | 1534 | clean | 9628a3e 2026-12-01 | 8 |
| `discover.js` | 1106 | clean | d9f12c2 2026-11-27 | 1 |
| `disk-analysis.js` | 471 | clean | d9f12c2 2026-11-27 | 1 |
| `dns.js` | 925 | clean | afe5ee4 2026-12-08 | 5 |
| `fault-drill.js` | 445 | clean | d9f12c2 2026-11-27 | 1 |
| `files-l2.js` | 532 | clean | d9f12c2 2026-11-27 | 3 |
| `files.js` | 1225 | clean | c3b1104 2026-11-30 | 7 |
| `firewall.js` | 1348 | clean | f5d3807 2026-12-03 | 4 |
| `health.js` | 313 | clean | d9f12c2 2026-11-27 | 2 |
| `i18n.js` | 91 | clean | d9f12c2 2026-11-27 | 6 |
| `integrity.js` | 1078 | clean | d9f12c2 2026-11-27 | 1 |
| `log-alerts.js` | 513 | clean | d9f12c2 2026-11-27 | 1 |
| `logs.js` | 1238 | clean | d9f12c2 2026-11-27 | 1 |
| `macros.js` | 649 | clean | d9f12c2 2026-11-27 | 1 |
| `migrate.js` | 342 | clean | c15cce0 2026-11-30 | 1 |
| `monitor-cards.js` | 446 | clean | d9f12c2 2026-11-27 | 2 |
| `monitor.js` | 1739 | clean | 6f39494 2026-12-01 | 9 |
| `network.js` | 1046 | clean | f5d3807 2026-12-03 | 3 |
| `onboarding.js` | 461 | clean | d9f12c2 2026-11-27 | 2 |
| `plugins-view.js` | 1579 | clean | 530e171 2026-12-01 | 4 |
| `process.js` | 1235 | clean | d9f12c2 2026-11-27 | 4 |
| `redis.js` | 1705 | clean | 81f76e3 2026-12-01 | 2 |
| `report.js` | 805 | clean | d9f12c2 2026-11-27 | 1 |
| `runtimes.js` | 962 | clean | afcf5c8 2026-11-28 | 5 |
| `search.js` | 1075 | clean | d4b362e 2026-12-12 | 2 |
| `security.js` | 308 | clean | d9f12c2 2026-11-27 | 3 |
| `service.js` | 880 | clean | 978e67f 2026-12-01 | 1 |
| `settings.js` | 1414 | clean | d4b362e 2026-12-12 | 5 |
| `shell.js` | 1221 | **M（未提交）** | d9f12c2 2026-11-27 | 15 |
| `shortcuts.js` | 422 | clean | d9f12c2 2026-11-27 | 2 |
| `site-edit.js` | 765 | clean | b7de888 2026-12-01 | 4 |
| `sites.js` | 1273 | clean | 7be2508 2026-12-01 | 4 |
| `slow-query.js` | 560 | clean | d9f12c2 2026-11-27 | 1 |
| `snapshot.js` | 320 | clean | d9f12c2 2026-11-27 | 0 |
| `sshguard.js` | 1418 | clean | 9aa3415 2026-11-30 | 4 |
| `ssl.js` | 1169 | clean | bc65460 2026-12-01 | 2 |
| `store.js` | 1314 | clean | d9f12c2 2026-11-27 | 4 |
| `sysconfig.js` | 457 | clean | 8567477 2026-12-07 | 2 |
| `tasks.js` | 2038 | clean | c3b1104 2026-11-30 | 5 |
| `terminal.js` | 1951 | clean | d9f12c2 2026-11-27 | 6 |
| `theme.js` | 193 | clean | d9f12c2 2026-11-27 | 4 |
| `topology.js` | 526 | clean | d9f12c2 2026-11-27 | 2 |
| `user-center.js` | 772 | clean | d9f12c2 2026-11-27 | 1 |
| `waf.js` | 2252 | clean | e32d5d3 2026-12-01 | 6 |
| `webhook.js` | 512 | clean | d9f12c2 2026-11-27 | 2 |

### 3.2 i18n 与样式（6 个）

| 文件 | 行数 | 状态 | 最后提交 | 文档引用 |
| --- | ---: | --- | --- | ---: |
| `i18n/en-US.js` | 1500 | clean | d4b362e 2026-12-12 | 7 |
| `i18n/zh-CN.js` | 80 | clean | d4b362e 2026-12-12 | 5 |
| `style.css` | 2683 | clean | 9d02e66 2026-12-07 | 6 |
| `theme.css` | 92 | clean | d9f12c2 2026-11-27 | 2 |
| `onboarding.css` | 159 | clean | d9f12c2 2026-11-27 | 0 |
| `webhook.css` | 104 | clean | d9f12c2 2026-11-27 | 0 |

### 3.3 非跟踪目录

| 路径 | 状态 | 内容 | 处置 |
| --- | --- | --- | --- |
| `web/dist/` | ignored（`.gitignore:13`） | 当前 Vite 三件套；无旧 JS | 不删源码，构建时重建 |
| `web/node_modules/` | ignored（`.gitignore:12`） | 当前 pnpm 构建依赖（含历史遗留的 `echarts` / `zrender`） | **必须保留**：ADR-0080 §4.6 写的「node_modules 废弃」是 SolidJS 构建链落地前的旧口径；现在是 `pnpm -C web` 的构建依赖 |
| `web/.cache/` | ignored（`.gitignore:15`） | 旧 ECharts 缓存 `charts.js` / `charts-echarts.js` | 可本地 `rm -rf`，无 git 影响（图表实现早已回退，当前无人读取） |

## 4. 引用面

### 4.1 门禁与脚本

| 门禁 / 脚本 | 对旧文件的依赖 | 删除后的行为 | 同轮动作 |
| --- | --- | --- | --- |
| `scripts/frontend-check.sh:117-138` | 过渡期 `node --check` 遍历 `web/*.js web/i18n/*.js` | 循环 0 个文件，打印 `[OK] JavaScript 语法检查通过（0 个旧文件，过渡期）`，**exit 0** | 建议删除整段（注释已写明「阶段1完成后旧文件删除，本段自然变成 0 个文件」） |
| `scripts/copy-consistency-check.sh:296-298` | 把 `web/store.js`、`web/plugins-view.js`、`web/settings.js` 当作文案一致性扫描目标 | 主跑：目标缺失走 `[SKIP]`（`skip()`，不 FAIL，其余目标仍在），exit 0 | **必须同轮改脚本** |
| 同上 `:477-479` | `--self-test` 夹具复制这三个真实文件 | 复制时 `RuntimeError: 无法构造自测夹具：真实目标/真源缺失 …` → **非 0** | 删除这三个夹具项 |
| 同上 `:596`、`:630`、`:648` | 漂移注入用例与 `[SKIP] store.js` 期望 | 用例失去目标，自测红或误判 | 删除/改写对应用例；若文案一致性仍需要，改指 `web/src/views/{store,plugins,settings}/**` 的真实文案（需先核实字符串仍在） |
| `scripts/usability-check.sh` | 只解析 `web/src/**`；旧文件只出现在注释和插件 `web/*.js` 的旧口径函数名里 | 不变 | 无需改 |
| `Makefile:80` | 仅注释 | 无功能影响 | 改注释 |
| `web/embed.go` | `all:dist` | 不变 | 无需改 |

### 4.2 文档

- **会断的 markdown 链接：29 条，分布在 3 个 tracked 文件**（`docs-check` 的链接检查覆盖 `docs/` 与 `.agents/verify/`，删除后会 FAIL）：
  - `.agents/verify/shape-audit-1.md`：26 条（`../../web/waf.js`、`monitor.js`、`firewall.js` 的锚点链接）；
  - `docs/DESIGN-CLEAN-SITE.md`：2 条（`../web/site-edit.js`、`../web/sites.js`）；
  - `docs/DECISIONS/adr-0021-amendment-i18n-budget.md`：1 条（`../../web/i18n/en-US.js`）。
  - 最小修法：证据文件把链接降级为行内代码（保留原文与行号，不改事实）；活文档改指 `web/src/**` 对应视图（或同样降级并注明「旧实现已删除」）。ADR 修订文件按只追加口径，优先降级为代码而不是重写。
- **非链接的行内引用：约 2,009 处，分布在 305 个 Markdown 文件**（多数是冻结证据与 `.agents/LOG` 台账）。它们不会让任何门禁变红，不建议批量回写；按「历史文档不回写」只处理活文档。
- **活文档（建议同步，引用多者优先）**：`docs/FRONTEND.md`（28 处，§4.2.1 / §7 / §13 仍描述旧实现）、`docs/PLUGIN-MATURITY.md`（63）、`docs/DESIGN-REDUCTION.md`（59）、`docs/FEATURE-GAP-BACKLOG.md`（46）、`docs/USABILITY-AUDIT.md`（31）、`docs/USABILITY.md`（20）、`.agents/HANDOFF.md`（12）、`.agents/specs/0018-frontend-solidjs/inventory.md`（12）。统一加一行「旧 `web/*.js` 已于 2026-12-23 删除，文中 `file:line` 为历史引用」比逐条改行号更可靠。
- **ADR / 台账 / 证据（不回写）**：`docs/DECISIONS/0021`、`0050`、`0080` 的历史正文，`.agents/LOG/{DECISIONS,DISPATCH}.md`，`.agents/verify/**`（除上面 26 条必须处理的链接外）。

## 5. 未提交改动分析

### 5.1 总览

```text
$ git diff --stat -- web/app.js web/shell.js
 web/app.js   | 1026 ++++++++++++++++++++++++++++++++++++++++++++++++++--------
 web/shell.js |    4 +-
 2 files changed, 890 insertions(+), 140 deletions(-)

$ git diff --numstat -- web/app.js web/shell.js
888  138  web/app.js
2    2    web/shell.js
```

两个文件都是**未暂存**改动；采集时 `web/` 下没有其它 M / D / untracked 源码（02:45 并发会话另改了保留文件 `web/usability.yaml`，不属于旧资产范围）。

### 5.2 `web/app.js`：概览页重设计（+888 / −138）

- **范围**：全部 hunk 落在旧文件第 1029–1797 行，即概览（`.ov`）的样式注入块与渲染逻辑；**没有**改 `HUB_DEFS`、路由、登录、其它视图，也没有新增网络请求。
- **主题摘要**：把概览从「焦点 1 + 快捷 + 待办」的减法版升级为精致运维台：
  - `.ov` 作用域的设计令牌与深浅色派生；健康焦点卡（环形仪表 `ovGauge` + 状态分布条 `ovDistBar` + 七项图标矩阵 `ovCheckCell` + 人话大标题）；
  - 四项指标卡（CPU / 内存 / 磁盘 / 网络）配零依赖内联 SVG 迷你图：刻度尺、环形占比、分区条、收发条，以及从同一次 `monitor.system` 的 `history` 列式数据画真实 sparkline（`ovHistory` / `ovSparkViz`），无图表库、无定时器；
  - 待办面板加语义图标与分布条；「详情」折叠区（最近告警 / 全部站点）；
  - 动效 `ovRise`、`prefers-reduced-motion`、1024 / 640 / 380 断点。
- **性质**：纯 UI 重设计，不含其它人的独立功能，也没有测试或证据引用它。文件 mtime 为 **2026-12-12 19:14**，最后一次提交是同日 13:31 的 `d4b362e`；工作区里没有对应 spec、没有 stash、没有分支。
- **是否已被取代**：**是（高置信）**。HEAD 的 SolidJS 概览（`web/src/views/dashboard/**`，提交 `984360b`）已经具备同一套设计语汇：仪表（`HealthHero.tsx` 的 `GAUGE_R` / 弧长）、分布条（`segments`）、检查矩阵（`CheckCell`）、四项指标卡与 `Sparkline` / `Meter`（`Metrics.tsx`、`parts.tsx`）、详情折叠（`Details.tsx`）、`prefers-reduced-motion`（`dashboard.css:888`）；若干独特文案也一致：`health.ts:168`「系统运行正常」、`system.ts:315`「近 N 点」、`system.ts:333`「阈值 80 / 90%」、`Details.tsx:164`「网络（…，累计）」。
- **差异保留**：新实现并非逐字节等价（例如旧版第四张卡是「网络」，新 `Metrics.tsx` 是「负载」，网络数据移到 `Details.tsx`；「全部站点」折叠未在新实现中检出）。若用户在意这些细节，应先导出 patch 再删。

### 5.3 `web/shell.js`：顶栏连接状态按钮尺寸（+2 / −2）

- 改动只有两行：`#kore-status-combined` 的 `width/height` 44px→32px，pip 的 `right/bottom` 8px→3px。
- 来源明确：未跟踪的 `.agents/specs/0013-status-combined-size-fix/summary.md` 完整记录了这个 diff；该 spec 的状态是「完成编码与静态验证，**G-28 未满足 → 不得声明完成**」，因此从未提交。mtime 2026-12-12 15:51 与 spec 时间一致。
- 是否已被取代：**是**。新 Shell 顶栏（`web/src/Shell.tsx:769-830`）已经没有 `kore-status-combined` 控件（只有菜单 / 搜索 / 告警 / 主题 / 语言 / 设置），该 44px 问题在新架构里不存在。

### 5.4 判断

两处改动都只作用于**已经不再被 embed、不再被托管**的旧文件，因此对产品行为零影响；它们的设计意图都已在 SolidJS 版本中体现或不再适用。它们唯一的剩余价值是「旧实现的设计细节参照」，而不是可运行功能。按 G-12 的精神（不静默丢弃他人的未完成改动），先确认再删；按证据，确认「丢弃」是合理的默认建议。

## 6. 处置选项

| 选项 | 做法 | 影响 | 风险 | 推荐 |
| --- | --- | --- | --- | --- |
| **A** | 立即删除全部旧文件并提交（含 M 文件的未提交改动） | 一次达成 ADR §4.6；删除 68 个 tracked 文件；门禁/文档需同轮同步 | `git rm -f` 会不可逆丢弃 app.js 重设计与 0013 两行修复（无 stash、无分支）；虽已取代但非逐字节等价 | 仅在用户明确说「在途改动不要了」时执行 |
| **B** | 先让用户确认 M 文件去留，再删 | 多一次确认；可先导出 patch；其余同 A | 多一轮往返，阶段 1 收尾会等用户 | **首选**：成本一次确认，符合不静默丢改动 |
| **C** | 只删干净文件，保留 M 文件 | `app.js` / `shell.js` 留下，但它们依赖的 `i18n.js`、`theme.js`、`style.css`、其它视图都被删；embed 不含它们；frontend-check 仍检查这 2 个文件；ADR §4.6 未完成 | 高：留下「看起来还在、实际不可运行」的入口，后续接手者可能误改；清理债务更大 | 不推荐；若要保留，导出 diff 后全删更干净 |
| **D** | 暂不删除，保留到 v1.1 | 旧文件继续占树；frontend-check 继续 64 文件语法检查；copy-consistency 继续依赖 3 个旧文件；文档继续引用死文件 | 与已接受的 ADR-0080 §4.6「阶段 1 完成后一次性删除」冲突；双源漂移与误改风险持续 | 不推荐；除非用户明确要保留旧壳存档 |

## 7. 执行清单草案（选 B 或 C；推荐 B 确认后按 A 执行）

### 7.1 前置确认（B）

1. 向用户确认两个未提交改动的去留：`web/app.js` 概览重设计、`web/shell.js` 0013 尺寸修复。
2. 若用户要保留证据，先导出（在仓库外，避免污染工作区）：
   ```bash
   git diff -- web/app.js web/shell.js > ~/kore-legacy-inflight-2026-12-23.patch
   sha256sum ~/kore-legacy-inflight-2026-12-23.patch
   ```
   若团队要求可追溯，可改为存到 `.agents/specs/0018-frontend-solidjs/evidence/<vm>/` 并在本节记录 sha256；默认建议仓库外。
3. 确认后再丢弃：
   ```bash
   git checkout -- web/app.js web/shell.js   # 只有用户确认后才执行；不可逆
   ```
4. 再核对一次写域：`git status --short web/` 应只剩这两个文件（丢弃后变空）。

### 7.2 `git rm` 分组（精确路径）

> G-12 提醒：`git rm` 会写暂存区。共享工作树里不要把暂存区放着过夜；每组 `git rm` 后立刻按 7.5 的精确路径提交，或改用 `rm` + `git commit -- <精确路径>` 一步到位。`-f` 只对 M 文件需要，且会丢弃未提交内容。

```bash
# G1 入口 / 壳 / 主题 / i18n 运行时 + i18n 语言表（6 个）
git rm -f -- web/app.js web/shell.js          # 仅 B 确认「丢弃」后；-f 丢弃未提交改动
git rm -- web/theme.js web/i18n.js web/i18n/en-US.js web/i18n/zh-CN.js

# G2 旧样式（4 个；新样式已在 web/src/styles/）
git rm -- web/style.css web/theme.css web/onboarding.css web/webhook.css

# G3 共享模块（7 个）
git rm -- web/alerts.js web/config-panel.js web/monitor-cards.js web/onboarding.js \
  web/plugins-view.js web/search.js web/shortcuts.js

# G4a 视图模块（17 个）
git rm -- web/alert-rules.js web/appdeploy.js web/audit.js web/backups.js web/batch.js \
  web/calendar.js web/cert-lifecycle.js web/config-drift.js web/container.js web/credentials.js \
  web/db-l2.js web/db-mysql.js web/db-postgres.js web/db-tables.js web/db.js web/discover.js web/disk-analysis.js

# G4b 视图模块（17 个）
git rm -- web/dns.js web/fault-drill.js web/files-l2.js web/files.js web/firewall.js \
  web/health.js web/integrity.js web/log-alerts.js web/logs.js web/macros.js web/migrate.js \
  web/monitor.js web/network.js web/process.js web/redis.js web/report.js web/runtimes.js

# G4c 视图模块（17 个）
git rm -- web/security.js web/service.js web/settings.js web/site-edit.js web/sites.js \
  web/slow-query.js web/snapshot.js web/sshguard.js web/ssl.js web/store.js web/sysconfig.js \
  web/tasks.js web/terminal.js web/topology.js web/user-center.js web/waf.js web/webhook.js
```

合计 G1 6（2 个 M + 4 个干净）+ G2 4 + G3 7 + G4 51 = **68 个 tracked 文件**，逐路径核对无遗漏、无重复。**不要** `git rm web/node_modules`、`web/dist`（未跟踪 / 构建产物）；`.cache` 用本地清理：

```bash
rm -rf web/.cache     # 可选；旧 ECharts 缓存，被 .gitignore 忽略
```

### 7.3 同轮同步（与删除放同一检查点，保证该提交自身是绿的）

1. `scripts/frontend-check.sh`：删除 117–138 行的过渡期语法段（或保留并接受 0 文件输出）。
2. `scripts/copy-consistency-check.sh`：删 296–298 三个目标、477–479 三个自测夹具、596 / 630 / 648 的相关用例与期望；更新 26–27 行的范围注释。若要保留「商店 / 插件 / 设置文案一致性」检查，另立卡把它改指 `web/src/views/**` 并核实字符串仍在。
3. 29 条 markdown 链接：`.agents/verify/shape-audit-1.md`（26）、`docs/DESIGN-CLEAN-SITE.md`（2）、`docs/DECISIONS/adr-0021-amendment-i18n-budget.md`（1）。
4. `Makefile:80` 注释。
5. `docs/FRONTEND.md`：§4.2.1 / §7 / §13 等仍引用旧文件的段落，改为 SolidJS 现状并注明旧实现已删除。
6. `docs/DECISIONS/0080-main-web-framework-solidjs.md` §9：**追加**一条删除记录（日期、文件数、验证命令与结果），不要改写历史正文。
7. `CHANGELOG.md`：新增条目（`chore(web): 删除 SolidJS 重构后遗留的旧原生 JS/CSS 资产`）。
8. `.agents/LOG/DECISIONS.md`：按 G-23 记录 A/B/C/D 的选择及被否决理由；`.agents/BOARD.md` 更新任务状态与证据。
9. 活文档一行注记（可选但推荐）：`docs/PLUGIN-MATURITY.md`、`docs/DESIGN-REDUCTION.md`、`docs/FEATURE-GAP-BACKLOG.md`、`docs/USABILITY-AUDIT.md`、`docs/USABILITY.md`、`.agents/HANDOFF.md`。

### 7.4 建议的提交拆分

- **推荐单提交**：删除 + 门禁 + 链接 + ADR §9 + CHANGELOG 一起，作为一个自洽检查点（避免中间提交出现「门禁被临时放宽」或「门禁红」）。
  ```bash
  git commit -m "chore(web): 删除 SolidJS 主壳取代的旧原生 JS/CSS（ADR-0080 §4.6）" -- \
    web/app.js web/shell.js web/theme.js web/i18n.js web/i18n/en-US.js web/i18n/zh-CN.js \
    web/style.css web/theme.css web/onboarding.css web/webhook.css \
    <G3/G4 全部路径> scripts/frontend-check.sh scripts/copy-consistency-check.sh \
    .agents/verify/shape-audit-1.md docs/DESIGN-CLEAN-SITE.md \
    docs/DECISIONS/adr-0021-amendment-i18n-budget.md \
    docs/DECISIONS/0080-main-web-framework-solidjs.md docs/FRONTEND.md CHANGELOG.md \
    .agents/LOG/DECISIONS.md .agents/BOARD.md
  ```
- 若团队偏好两段：先提交门禁与链接的「耐受准备」（文件仍在，门禁仍绿），再提交删除；不要反序。

### 7.5 验证（VM 内；本报告未执行）

> 项目规则：构建 / 测试 / 门禁默认在 VM 内跑，证据落 `.agents/specs/0018-frontend-solidjs/evidence/<vm>/`。以下命令在删除提交的前后各跑一次（前置用于基线）。

```bash
# 构建链与前端门禁
pnpm -C web install --frozen-lockfile
pnpm -C web run build
bash scripts/frontend-check.sh
bash scripts/usability-check.sh
bash scripts/copy-consistency-check.sh
bash scripts/copy-consistency-check.sh --self-test
bash scripts/docs-check.sh

# Go 侧
go build ./...
go vet ./web/...

# 全量门禁（21 段，VM 内）
make check
```

E2E 冒烟（隔离实例，G-29；详细环境与脚本见 `.agents/specs/0018-frontend-solidjs/e2e-browser.md`）：

1. `make build` 后用独立 `--config` 起实例（独立 state / run / log，端口如 `127.0.0.1:18890`），不碰宿主 8787 / `.kore-local*`。
2. 真 Chromium（Playwright）登录，走 10 个一级 hub + 至少 12 个代表视图：断言零未捕获异常、无 `/assets/*` 404、懒加载 chunk 均 200。
3. 断言旧入口确实不再被托管：
   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18890/assets/app.js   # 期望 404
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18890/assets/shell.js # 期望 404
   ```
4. G-28 双端截图（概览桌面 1440×900 / 手机 390×844）留档，即便视觉上无变化也作为资产删除的证据。

### 7.6 验收判据

- `git ls-files web | grep -E '^web/(i18n/)?[^/]+\.(js|css)$'` 输出为空。
- `git status --short web/` 只剩保留文件（`index.html`、`embed.go`、`package.json`、`pnpm-lock.yaml`、`tsconfig*.json`、`vite.config.ts`、`usability.yaml`、`src/**`）；无 M 的旧文件。
- `bash scripts/frontend-check.sh` exit 0，且不再打印「旧文件」计数。
- `bash scripts/copy-consistency-check.sh --self-test` exit 0。
- `bash scripts/docs-check.sh` exit 0（29 条链接已处理）。
- VM 内 `make check` 全绿（或只剩与本轮无关的既有失败，逐条列出）。
- E2E 冒烟 PASS，`/assets/app.js` 与 `/assets/shell.js` 均 404。

### 7.7 回滚

- 已提交的删除可用追加 revert 回滚（仓库禁 reset / amend / force-push）：`git revert --no-edit <sha>`。
- **未提交的 M 改动无法回滚**：这是必须先导出 patch、先取得用户确认的原因。

## 8. 证据与限制

- 本报告在宿主机只读采集：`git status/log/diff/ls-files/grep`、`node --check`（全部旧 JS exit 0，含未提交的 app.js）、文档链接解析脚本（临时内联，未落盘）。
- **未验证**：未在 VM 内构建、未跑 `make check`、未跑 E2E、未测量删除后的首屏体积（预期不变，因为旧文件本来就不进 dist）。
- 行号与路径均相对 `kore/` 仓根、以 HEAD `0ef3419` + 当前工作区为准；其它 agent 的并发改动可能移动行号。
- 工作区还有与本任务无关的未提交改动（`.agents/BOARD.md`、`.agents/LOG/DECISIONS.md`、`scripts/docs-check.sh`、`scripts/frontend-check.sh` 的体积基线、`web/usability.yaml`（02:45 并发改动）、`dist/kore-0.1.11.tar.gz*` 删除等），执行删除时不得把它们混进同一提交。
