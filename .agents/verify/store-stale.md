# 插件批量升级：先刷新索引/插件列表 + 版本漂移刷新重试 · 实现与自验（task-156）

> 状态: implemented（implementer 自验；G-09 独立 verifier 由 lead 另派）· 归属: store-stale（task-156）· 更新: 2026-12-01 · 里程碑: M5
> 代码提交: `530e171` `[agent:store-stale] fix(web/plugins-view): 批量升级先刷新索引/插件列表并按当前 latest_version 重试`
> 写域: `web/plugins-view.js` + 本报告；无后端、无脚本、无测试资产改动。本报告随后的 `docs(verify)` 提交见本轮回报（报告内不写自身 sha，避免 amend）。
> 主实例未被触碰：全部验证在隔离 `kored`（独立 `--config` + state/run/log 全落 `/tmp`）中完成，未改 `.kore-local*`、未重启动 8787（G-29）。

## 1. 现象与根因

**现象（任务卡截图）**：点「一键全部升级」后请求 `0.6.2`，后端拒绝「索引版本为 0.6.3，请求 0.6.2」。

**根因链（两套数据源的时间差）**：

1. `GET /api/v1/plugins` 的 `latest_version` 由 `alignIndexVersions` 把已装视图与**已验签索引**按 id 对齐后填入（[handlers_plugins.go:34-70](../../internal/core/httpapi/handlers_plugins.go)）。
2. `POST /api/v1/store/install` 的 `download=true` 路径**每次请求现场重读索引并验签**，再用 `findEntry` 按 `id@version` 精确定位（[download.go:44-58](../../internal/core/market/download.go)、[market.go:323-334](../../internal/core/market/market.go)）；版本字符串不相等即 `E_INVALID「索引版本为 X，请求 Y」`——这是「索引有 0.6.3，但请求 0.6.2」的直接来源。
3. 旧 `upgradeAll()` 在**点击瞬间**用 `upgradablePlugins()` 固化清单，并把当时的 `plugin.latest_version` 直接发出（旧 `web/plugins-view.js:969-999`）。索引在页面拉取之后被发布/重签（或批量队列执行期间又被更新）时，这份快照立刻过期。
4. 旧代码对 `E_CONFLICT`/版本漂移**没有刷新重试**：失败即写进一行 `id（v旧：message）`，不刷新索引、不给最新版本；勾选批量的 `runPluginUpgrade` 更是不看返回值，失败被吞。
5. 结果区只是一个字符串，用户看不到「现在索引最新是多少、下一步怎么办」。

## 2. 修法（`web/plugins-view.js`，单文件）

| 改动点 | 行为 |
| --- | --- |
| `refreshStoreState()`（新增） | 先 `POST /api/v1/store/refresh`（重读 + 验签，[handlers_store.go:151-163](../../internal/core/httpapi/handlers_store.go)），再 `GET /api/v1/plugins` 覆盖 `state.plugins`，让 `latest_version` 与索引同一时刻对齐；并发去重（同一时刻只发一轮）；刷新失败返回 `ok/status/res`，不臆造版本 |
| `upgradeAll()`（重写） | 点击 → **先刷新** → 用刷新后的 state **重算**可升级清单 → 串行队列；**每个插件升级前**用 `currentUpgradeTarget(id)` 取当前 `latest_version`（不固化快照）；队列期间已不可升级的插件记「跳过」；失败收集后继续下一个，不中断 |
| `upgradePluginWithRetry()`（新增） | 失败为「索引版本为 X，请求 Y」或 `E_CONFLICT` → 刷新一次 → 重试目标取「刷新后 `latest_version`」与「后端原文 X」中**高于已装版本**的最大值 → 重试一次；刷新后已是最新按完成处理（不重装同版本）；仍失败走 `staleFailText` |
| `staleFailText()`（新增） | 文案 = 失败原因 + 「已刷新索引，最新 vX」+ 可操作下一步（确认索引已更新、升级包已发布且未缺失/资产缺失时无法安装） |
| 结果区（`#kore-upgrade-fails`） | 失败项**逐条**列出「原因 + 刷新后最新版本」；汇总含成功/经刷新重试成功/跳过/失败；只有失败才升顶部红色「操作未完成」横幅（成功走汇总条绿色状态，不再红绿同屏） |
| 勾选批量 + 单条升级 | 复用同一刷新/重试口径：勾选批量先刷新再重算、失败项带原因与最新版本、结果跨重绘保留（`pickedNotice`）；单条升级同样在冲突时刷新重试一次 |
| 边界 | 只改懒加载视图，无新增后端/轮询/依赖；首屏六件套零 diff；未新增表格列，移动端 `data-label` 卡片布局不变 |

## 3. mock 证据（索引 0.6.3 / 请求 0.6.2）

**方法**：真实隔离 `kored`（真实登录态、真实静态资源、真实 `/api/v1/system/info`）+ 真实 Chromium；Playwright 只拦截三个端点（`/api/v1/plugins`、`/api/v1/store/refresh`、`/api/v1/store/install`）来模拟「索引版本与页面缓存不一致」。**不修改仓库内任何测试/评分资产**；驱动与日志在 `/tmp/store20/`（临时证据，验收后可删）。

- harness：`/tmp/store20/mock-upgrade-retry.mjs`；驱动：`/tmp/store20/run-mock.sh`；日志：`/tmp/store20/mock-upgrade-retry.log`（`ALL PASS`，exit 0）。

| 场景 | mock 事实 | 请求序列（日志原文） | 断言 |
| --- | --- | --- | --- |
| A 先刷新再升级 | 安装 0.6.1、页面 latest 0.6.2；第 1 次 `store/refresh` 后索引变 0.6.3 | `refresh#1 -> install:0.6.3` | 只发 0.6.3、**未发 0.6.2**；refresh 早于 install；结果「成功 1 个」 |
| B 版本漂移刷新后重试 | 前两次刷新后列表仍是 0.6.2；安装接口实际索引 0.6.3 | `refresh#1 -> install:0.6.2 -> refresh#2 -> install:0.6.3` | 0.6.2 被拒后刷新、按 0.6.3 重试成功；结果「成功 1 个（其中 1 个经索引刷新后重试成功）」 |
| C 重试仍失败 | 索引 0.6.4；0.6.4 安装返回「升级包不存在或已损坏（资产缺失）」 | `refresh#1 -> install:0.6.2 -> refresh#2 -> install:0.6.4` | 结果「失败 1 个」；失败行含原因「资产缺失」+「已刷新索引，最新 v0.6.4」+ 可操作提示；队列只 1 个插件时无法再证，见 §7 |
| D E_CONFLICT 分支 | 第一次安装 409 `E_CONFLICT`（插件正在停止），刷新后同版本重试 | `refresh#1 -> install:0.6.2 -> refresh#2 -> install:0.6.2` | E_CONFLICT 后刷新并**同版本重试一次**成功；结果「成功 1 个（其中 1 个经索引刷新后重试成功）」 |

场景 B/C 的浏览器实拍：`/tmp/store20/mock-retry-desktop.png`、`/tmp/store20/mock-fail-desktop.png`（见 §4）。

**真实端点交叉验证**（不是 mock）：隔离实例上 `POST /api/v1/store/refresh` 无 CSRF → `401 E_UNAUTHORIZED`；带 `X-Kore-CSRF` → `200 {"refreshed":true,"plugin_count":24,"message":"索引已刷新并通过验签"}`（日志 `/tmp/store20/check-refresh.log`，exit 0）——证明前端 `writeJson` 的请求形状（POST + JSON + CSRF 头）与真实后端契约一致。

## 4. 截图（G-28 双端）

| 文件（均在 `/tmp/store20/`，任务卡指定 `--out-dir /tmp/store20`） | 实测 | 字节 | sha256 前 16 |
| --- | --- | ---: | --- |
| `store-desktop-01.png`（插件管理页 + 1 个可升级插件） | 1440×900 | 56159 | `6f961f809b40b53d` |
| `store-mobile-01.png`（同上） | 390×844 | 42195 | `dfe422117c6c2a86` |
| `store-live-desktop-01.png`（无 mock 的真实隔离空态） | 1440×900 | 120663 | `15a2b9de10733697` |
| `store-live-mobile-01.png`（同上） | 390×844 | 23919 | `cff4c82175af1049` |
| `mock-retry-desktop.png`（场景 B 重试成功结果） | 1440×900 | 57853 | `94267c63b23b32db` |
| `mock-fail-desktop.png`（场景 C 失败原因 + 最新版本） | 1440×900 | 84230 | `2a285772ee274bc5` |

> `store-*` 用 `--mock` 提供「1 个 0.6.2→0.6.3 可升级插件」+ 关闭首登引导：隔离实例里没有任何已装插件，真实数据下该页只有空态（见 `store-live-*`），无法呈现本卡改动的汇总条/结果区；两张均为真实浏览器实拍，非设计稿、非同图缩放。仓库内 `.agents/verify/screenshots/` 未落图（不在写域，任务卡指定 `/tmp/store20`）。

**产品定位自评（G-28 三问）**：

1. 本页解决什么：批量升级在「索引刚更新、页面还是旧版本号」时不再必然失败——先刷新再点、失败自动刷新重试一次，仍失败也告诉用户最新版本和该检查什么，不用猜。
2. 与宝塔/1Panel 同类功能的差距：同类市场一般只有「检查更新 → 逐个升级」，遇到版本漂移多半原样报错；本页现在把「刷新索引 + 按最新版本重试一次 + 失败原因/最新版本」做进结果区，且不中断队列。
3. 当前是「可用」还是「占位」：可用。接口契约、真实刷新端点、真实浏览器交互与双端布局均已验证；mock 仅替换索引版本数据以复现竞态。

## 5. 命令与退出码

| # | 命令（工作目录 `kore`，`GOCACHE=/tmp/gocache-store20 GOTMPDIR=/tmp/gotmp-store20`） | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `node --check web/plugins-view.js` | 0 | 无输出 |
| 2 | `git diff --check -- web/plugins-view.js` | 0 | 无输出 |
| 3 | `bash scripts/ui-shot.sh --scene store --route plugins --desktop --mobile --out-dir /tmp/store20`（任务卡原文） | **6** | `[FAIL] step=route 路由 "plugins" 不存在或未渲染，当前回落到 "404"`（见 §7-1） |
| 4 | `bash scripts/ui-shot.sh --scene store-live --route store/plugins --desktop --mobile --out-dir /tmp/store20` | 0 | `[OK] desktop 1440x900 120663B` / `[OK] mobile 390x844 23919B` |
| 5 | `bash scripts/ui-shot.sh --scene store --route store/plugins --desktop --mobile --mock /tmp/store20/mock-ui.json --expect-text '个可升级' --out-dir /tmp/store20` | 0 | `[OK] desktop 1440x900 56159B` / `[OK] mobile 390x844 42195B` |
| 6 | `bash /tmp/store20/run-mock.sh`（4 场景桩测） | 0 | `ALL PASS`（A/B/C/D 全 PASS） |
| 7 | `bash /tmp/store20/check-refresh.sh`（真实 `store/refresh`） | 0 | 无 CSRF 401 / 带 CSRF 200 `plugin_count:24` |
| 8 | `git show --stat 530e171` | 0 | 1 file changed, 282 insertions(+), 44 deletions(-) |

注：首次执行 #3 之前 `/tmp/gotmp-store20` 不存在，`go build` 直接报 `go: creating work dir: stat /tmp/gotmp-store20: no such file or directory`（exit 3）；`mkdir -p /tmp/gocache-store20 /tmp/gotmp-store20 /tmp/store20` 后重跑才进入路由校验。复跑验收命令前需先建这两个目录。

## 6. 提交与写域核对

- 代码提交：`530e171` `[agent:store-stale] fix(web/plugins-view): 批量升级先刷新索引/插件列表并按当前 latest_version 重试`，仅 `web/plugins-view.js` 一个文件（282+/44-），无夹带。
- 本报告独立提交：`[agent:store-stale] docs(verify): 插件批量升级刷新/重试验收报告`，仅 `.agents/verify/store-stale.md`。
- 提交方式：`git commit -m "<msg>" -- <精确路径>` 一步到位；未 `git add .`、未 `--amend`、未 push、未 reset/rebase。
- 写域：`web/plugins-view.js`、`.agents/verify/store-stale.md`；未触碰 `web/app.js` / 后端 / 脚本 / 测试资产 / `.agents/verify/screenshots/`。
- 文件独占核对：提交前 `git status --short -- web/plugins-view.js` 只有本卡的 ` M`。

## 7. 残余与未闭环

1. **任务卡 `--route plugins` 与真实路由不符（需任务卡修正，非本卡代码问题）**：`app.js` 的 `HUB_DEFS` 只注册了 `store` hub 的 `plugins` tab（`#/store/plugins`），`LEGACY_SUB` 里也没有 `plugins → store/plugins`。`#/plugins` 在改动前后都会落 404（`KoreShell.current()` 回落 `"404"`），与 `web/plugins-view.js` 无关（本卡 diff 只有该视图文件）。验收改用真实路由 `store/plugins`（§5 #4/#5，均 exit 0）。建议 lead 把任务卡改成 `--route store/plugins`；若要保留 `#/plugins` 兼容，需另立卡在 `app.js` 加 legacy 重定向（不在本卡写域）。
2. **桩测脚本未进仓库**：`mock-upgrade-retry.mjs` / `run-mock.sh` 放在 `/tmp/store20`（写域不含测试文件）。若要求可持续回归，建议另立卡把 4 个场景收进仓库测试或扩展 `ui-shot` 交互能力；本卡只保证本次行为有可复现证据。
3. **E_CONFLICT 只在桩里造了 409**：未在真机 24 插件实例上制造「升级/停止竞态」（会改运行态，G-29 禁止动主实例）。版本漂移路径的「真实后端拒绝」已由 #3 的原文与 §3 的 mock 组合覆盖；真实 `store/install` 全链路（下载/安装）不在本卡范围。
4. **未跑 `make frontend` / 全量 `make check`**：本卡只改懒加载视图（不在首屏六件套），未动首屏文件；`make check` 含跨仓与 160s 级 `-race`，任务卡验收未要求，未跑（不声明通过）。
5. **顶部横幅口径变化（有意）**：成功不再升红色「操作未完成」横幅，成功信息改在汇总条绿色显示；失败仍升横幅 + 结果区逐条原因。属本卡结果区改动的组成部分，非顺带重构。
6. **未做真实升级安装**：隔离实例里没有已装插件，所有 install 均为 mock 响应；本卡验证的是「刷新/重试/结果区」的前端编排，安装器行为不在改动范围。

## 8. 一句话结论

批量升级现在**先刷新索引与插件列表、按当前 `latest_version` 发请求**，遇到「索引版本为 X，请求 Y」或 `E_CONFLICT` **刷新一次并用最新版本重试一次**，仍失败在结果区给「原因 + 刷新后最新版本 + 检查索引/升级包」的可操作文案且不中断队列——`node --check`、真实 `store/refresh`（200/24 条）、双端截图（1440×900 / 390×844）与 4 场景桩测（`ALL PASS`）均 exit 0，代码提交 `530e171`；唯一未闭环是任务卡里的 `--route plugins` 路由号写错（真实路由 `store/plugins`）。
