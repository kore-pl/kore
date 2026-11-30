# Round 8 最终门禁 · 独立验收报告（task-88 / final-gate-r8）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: final-gate-r8（verifier，task-88）· 更新: 2026-12-01 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · 起止 HEAD `1adfdd2c86672ef5dd2effbf7ac5886abbf310a7`（make check 前后未变）· 不 push / 不 amend / 不 `git add .`
> 依据：`AGENTS.md` 读前必知与 G-07/G-12/G-29、`.agents/QUALITY-GATES.md`、本轮 6 份 `.agents/verify/*.md` 报告（只作对照，不替代复跑）。
> 执行契约：只认命令 + 退出码；失败区分真/环境；只提交本文件。

## 0. 总评

**代码面 PASS（独立复跑）**：`make check` 21/21 段无 `[FAIL]`、汇总 **exit 0**（冷缓存 **303s**）；独立门禁 9 条（15 次调用，含 6 个 `--self-test`）全部 **exit 0**；回归抽查（waf fault **39 RUN / 17 新增**、`crashes` handler + `cmd/kored` 装配、supervisor 退避 6/6 `-race`、前端、预设定量、B1 代码证据）全绿；跨仓工作树无已跟踪脏改动。

**但发布面不可签收**：三个目标 tag 全缺（kore `v0.1.15` / waf `v0.9.0` / site `v0.10.2`），四仓本地提交未推，索引 `download_url` 指向的 release 资产实测 **HTTP 404**；B1 的 P1 OOM 与 P2 孤儿备份原样保留，B1 真故障仍未进自动化套件，SDK tag 未裁决。**本轮结论只覆盖“代码与门禁”，不构成发版放行。**

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 2 | 发布链未闭环（§6.1）；64M cgroup 下 kored 自身 OOM 无应用层可读错误（§6.2） |
| P2 | 3 | 备份 ENOSPC 遗留 0 字节孤儿文件（§6.3）；B1 真故障未进自动化套件（§6.4）；SDK tag 未裁决（§6.5） |
| 记录 | 4 | CHANGELOG 版本行日期 / RELEASE-NOTES 一处措辞 / 首屏 WARN 基线 / site `size_bytes` Δ−1（§6.6） |

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `GOCACHE=/tmp/gocache-r8final GOTMPDIR=/tmp/gotmp-r8final make check`（cwd=`kore`） |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`；全日志 `grep '^\[FAIL\]'` 零命中） |
| 耗时 | **303s** 墙钟（03:29:29 → 03:34:32 +08:00）；冷缓存首跑 |
| 起始 HEAD | `1adfdd2c86672ef5dd2effbf7ac5886abbf310a7` |
| 结束 HEAD | `1adfdd2c86672ef5dd2effbf7ac5886abbf310a7`（未变） |
| 工具链 | `go version go1.26.8 linux/amd64`；`nproc=24`；起始负载 `2.27 2.59 2.77` |
| 工作树前后 | 前/后均 `0` 个已跟踪改动、`0` 个暂存；`42` 个 untracked（24 `dist/` + 17 `.agents/` + 1 `data/`，非本轮写域） |

> 运行日志落在 gitignore 的 `.tmp/verify-r8/`，验收后已删除；未改 `.kore-local*` / `bin/kored` / 主实例 8787。第 10 段 `make frontend` 重建 `web/dist` 后工作树零已跟踪改动。

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 结果 |
| ---: | --- | --- | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；1701 条相对链接可达；11 份文档行数越界（既有 WARN） | 通过 |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过`；第三方依赖 **2/3**（bbolt、yaml.v3）；`pkg/pluginapi` `replace => ./` 不计配额 | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 210 个可执行 `.go`）；业务域词/动作词 0 命中 | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码/import/索引/submodule） | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 copy-consistency 23 pass | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树，无 `wt-*`/`tmp-*` 残留分支 | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail` | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`（2 个文档 URL owner 大写，既有 WARN） | 通过 |
| 10 | frontend 首屏 | 66 文件；首屏 gzip **91092 B / 307200 B**；i18n 增量 2941 B ≤ 3072 B；`[WARN] 首屏体积漂移`（91092 > 90000，既有 WARN，非阻断） | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建/运行全过 | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（WARN 均为 grep 正则片段） | 通过 |
| 13 | 插件仓开源资产 | `汇总: 25 pass / 0 warn / 0 fail`（24 插件 + kore-plugins） | 通过 |
| 14 | store-check（G-17，WARN 级） | `24 pass, 0 fail, 0 warn`；DIST **239 一致 / 0 缺件 / 27 索引未收录跳过**；无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT` | 通过 |
| 15 | presets-check（G-18/G-20，阻断） | `8 pass, 0 warn, 0 fail`；depth 不一致 0 条；判据① 23 仓真跑 PASS / 0 不通过（41.2s） | 通过 |
| 16 | 公钥单一真源 + market | 两端公钥逐字一致 `3e461a07…df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过（18013ms） | 通过 |
| 18 | race 门禁（boundary 面） | kore 本仓无 `tests/boundary` → `[SKIP]`；跨仓接线完整，**24 仓 `-race` 真跑全绿** | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，79s，零 DATA RACE）` | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（存量豁免清单，WARN 级不阻断） | 通过 |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `2 个包，2s，零 DATA RACE` | 通过 |

**汇总：21/21 段无阻断失败，`make check` exit 0。**

## 3. 独立门禁 9 条（15 次调用，逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r8final`。9 条基线门禁与 round7 口径一致，`--self-test` 为各脚本正反例自证。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；1701 链接可达 |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `5 pass, 0 fail` |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配`，5 WARN 为 grep 正则片段 |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| 4s | copy-consistency 自测 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0；漂移/真源缺失非 0；历史文档排除 exit 0 |
| 5 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 239 一致 |
| 5s | store-check 自测 | `bash scripts/store-check.sh --self-test` | **0** | `6 pass, 0 fail`（DOC_VERSION_DRIFT 正反例，含 2–3 段 semver） |
| 6 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 6s | oss-check 自测 | `bash scripts/oss-check.sh --self-test` | **0** | 10 类缓存/临时目录不触发，只命中根 `bad.go` |
| 7 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（既有 WARN） |
| 7s | case-check 自测 | `bash scripts/case-check.sh --self-test` | **0** | `7 pass, 0 fail`（5 个缓存目录 prune 生效） |
| 8 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 0 warn, 0 fail`；判据① 23 仓真跑 PASS（25.0s） |
| 8s | presets-check 自测 | `bash scripts/presets-check.sh --self-test` | **0** | `0 fail` |
| 9 | market-check | `make --no-print-directory market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |

## 4. 回归与抽查（命令 + 退出码 + 证据）

### 4.1 waf fault 套件：RUN=39，新增 17

工作目录 `kore-plugin-waf`（HEAD `34e1099`），`GOWORK=off go test -count=1 -v ./tests/fault/` → **exit 0**，`ok …/tests/fault 0.005s`。

- `grep -c '^=== RUN'` = **39**；`--- FAIL` = **0**；`--- SKIP` = **0**。
- 新增 5 个顶层 Test 的 RUN 分布逐项复算：`TestP1EnableFaultRollback` 6 + `TestP1DisableFaultWritesBack` 3 + `TestP1StatusChannelFailureDegraded` 4 + `TestL7EnableReloadFaultRestoresPreviousFragment` 1 + `TestP1L7FaultSanityNoFault` 3 = **17**，与报告一致；其余 22 为既有。
- 用例仍为合成注入：`internal/wafop/types.go:242` 的 `FaultError` / `NewFaultError` 是内存错误注入，不产生真实 SIGKILL/ENOSPC——与 §6.4 口径一致。

### 4.2 `crashes`：handler + `cmd/kored` 装配

| 命令（cwd=`kore`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `go test -count=1 -run '^TestPluginCrashesFollowsRuntimeView$' -v ./internal/core/httpapi/` | **0** | `--- PASS: TestPluginCrashesFollowsRuntimeView (0.00s)`；`ok … 0.006s` |
| `go test -count=1 -run 'TestRuntimeCrashes\|TestPluginCrashesFilledFromRuntimeView' -v ./cmd/kored/` | **0** | `TestRuntimeCrashes` 4 条子测试全 PASS；`TestPluginCrashesFilledFromRuntimeView` PASS（1.31s）；`ok … 1.315s` |

代码逐点核对：`internal/core/httpapi/types.go:54` 有 `Crashes int \`json:"crashes"\``（无 `omitempty`）；`cmd/kored/serve_daemon.go:130` 由 `runtimeCrashes(runtimeView, hasRuntime)` 填充，`hasRuntime=false` 返回 0（`serve_daemon.go:281`）。纯追加、字段恒出现。

### 4.3 supervisor 退避（ADR-0071）

`go test -count=1 -race -run '^(TestCrashBackoff…|TestActiveStop…|TestOneshot…|TestLazy…)$' -v ./internal/core/supervisor/` → **exit 0**，`ok … 1.577s`，6/6 PASS（成功清零、1s/2s/4s 耗尽、Stop 取消、oneshot 不重试、lazy 同策略、lazy 耗尽等显式调用），零 `DATA RACE`。常量与文档一致：`RetryMax` 默认 3、`RetryBase=1s`、`RetryMaxDelay=4s`（`internal/core/supervisor/options.go:67-73`）。

### 4.4 前端

| 命令（cwd=`kore`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `node --check web/plugins-view.js` | **0** | 无输出（语法通过；0 字节 stdout） |
| `make --no-print-directory frontend` | **0** | `[OK] 首屏体积达标：91092 字节 ≤ 307200 字节`；`[OK] i18n 增量达标：2941 ≤ 3072`；`[WARN] 首屏体积漂移`（既有基线告警，非阻断） |

### 4.5 B1 报告证据抽查（真跑以外的可核对项）

| 报告断言 | 独立核对 | 结论 |
| --- | --- | --- |
| invoke 请求体上限 8 MiB | `internal/core/httpapi/handlers_invoke.go:19` `maxInvokeBody = 8 << 20`；`:89` `http.MaxBytesReader` | 成立 |
| P2 孤儿备份：`copyFile` 失败不清理已创建目标 | `internal/core/filewrite/filewrite.go:477-500` 三条失败分支（`io.Copy` / `Sync` / `Chmod`）只 `Close` 后返回，无 `os.Remove(copyPath)` | 成立（代码未变，P2 保留） |
| 构建时 HEAD `dc86323` 已包含在当前历史 | `git merge-base --is-ancestor dc86323 HEAD` → 是 | 成立 |
| 测试台已清理 | `/tmp/b1e2e` 不存在；宿主 `/etc/nginx/conf.d` 无 `kore-site-b1*` 残留 | 成立 |
| `filewrite` 包测试仍绿 | `go test -count=1 ./internal/core/filewrite/` → exit **0**，`ok … 0.236s` | 成立 |

> 未复跑 ENOSPC/cgroup 实验：需 `unshare -Ur -m` + 真实 tmpfs/cgroup，且报告 §5.6 记录过一次测试台误写宿主目录的事故；本轮按 G-29 不碰宿主形态，只做代码与清理面抽查。

### 4.6 CHANGELOG / RELEASE-NOTES 版本事实

| 事实 | 实测 | 判定 |
| --- | --- | --- |
| 内核版本 | `Makefile:29 VERSION ?= 0.1.15`；`cmd/kored/main.go:17 version="0.1.15"` | 一致 |
| RELEASE-NOTES 矩阵 | kore 0.1.15 / site 0.10.2 / waf 0.9.0；`requires_kore >=0.1.15 <0.2.0` | 一致 |
| 插件 `info.json` | waf `0.9.0` + `>=0.1.15 <0.2.0` + `root_actions` 恰 20；site `0.10.2` + `>=0.1.15 <0.2.0` | 一致 |
| CHANGELOG 0.1.15 覆盖 | ADR-0071 / `root_actions` 16→20 / `crashes` / ADR-0070 18/2 / G02 闭环 / site·waf 配套 均命中 | 一致 |
| 索引资产 | waf sha `5dc7bca4…784fc8` size 3012615；site sha `5a8e3aa9…f5a8d4` size 2973597；dist 实测 / `.sha256` / `index/plugins.json` / `versions.lock.json` 四处逐字一致 | 一致 |
| 索引全量校验 | `bash scripts/validate-index.sh`（kore-plugins）→ **exit 0**（schema 24 / 账本 24 / 预设 47 / ed25519 通过） | 一致 |

**不一致 2 处（均为文档级，见 §6.6）**：CHANGELOG 0.1.15 版本行日期仍为 `2026-11-30`（release notes 写 2026-12-01，发版日未定）；RELEASE-NOTES 第 22 行「三个插件（`site` / `waf`）」实列两个。

## 5. 跨仓对账

### 5.1 kore

- `HEAD=1adfdd2`，分支 `main`，`origin/main` 之上 **148** 个提交、behind **0**；工作树 `0` 已跟踪改动、`0` 暂存、`42` untracked。
- `166f4f3..HEAD` 计数：**15**（`git rev-list --count 166f4f3..HEAD`）。提交清单：

| # | commit | 时间 | 主题 |
| ---: | --- | --- | --- |
| 1 | `1adfdd2` | 12-01 03:27 | `[agent:changelog-115] docs(verify): task-87 changelog-115 自验报告` |
| 2 | `c88fbef` | 12-01 03:25 | `[agent:changelog-115] docs(changelog): 补 0.1.15 条目缺口（ADR-0071/root_actions 20/ADR-0070/G02/配套/crashes）` |
| 3 | `dc06cde` | 12-01 03:24 | `[agent:b1-realfault] docs(verify): task-85 B1 真实 ENOSPC/cgroup 故障注入实测` |
| 4 | `dc86323` | 12-01 03:20 | `[agent:crashes-panel] docs(verify): 同步 DATA-MODEL 文档卡闭环状态` |
| 5 | `bf11d57` | 12-01 03:20 | `[agent:release-prep-r8] docs(verify): 补记 notes 第三次提交 sha` |
| 6 | `aaa0bfe` | 12-01 03:19 | `[agent:release-prep-r8] docs(release): 修正 notes 复现口径（dist 与索引记录）` |
| 7 | `1173e86` | 12-01 03:19 | `[agent:crashes-panel] test(core/kored): 补 crashes 装配层断言并更新自验报告` |
| 8 | `d839792` | 12-01 03:19 | `[agent:release-prep-r8] docs(verify): task-86 发版预执行报告（notes/资产/待打 tag）` |
| 9 | `0755845` | 12-01 03:18 | `[agent:b2-doc-sync] docs(data-model): /plugins 视图 restarts 与 crashes 双字段口径修正（task-79 G-06）` |
| 10 | `bd0c3ab` | 12-01 03:17 | `[agent:waf-fault-p1] docs(verify): task-83 WAF P1/L7 故障语义用例自验报告` |
| 11 | `77c98bc` | 12-01 03:17 | `[agent:release-prep-r8] docs(release): B3 状态对齐 waf tests/fault 新增覆盖` |
| 12 | `0185b2f` | 12-01 03:16 | `[agent:crashes-panel] docs(core/httpapi): 修正 restarts 口径注释并同步自验报告` |
| 13 | `9a50e82` | 12-01 03:15 | `[agent:release-prep-r8] docs(release): 新增 kore 0.1.15 发布说明` |
| 14 | `5df0496` | 12-01 03:15 | `[agent:crashes-panel] docs(verify): task-84 插件 crashes 字段与前端崩溃计数自验报告` |
| 15 | `4c110eb` | 12-01 03:13 | `[agent:crashes-panel] feat(core/httpapi): 插件视图新增 crashes 字段并从 supervisor 运行视图填充` |

### 5.2 kore-plugins

- `HEAD=eae9c9f`（`[agent:p1-status-index] chore(index): 收录 waf 0.9.0 + site 0.10.2 并重签（task-80）`），分支 `main`，`origin/main` 之上 **9**；工作树 `0` 已跟踪改动，untracked 2（`.tmp-validate-out.txt`、`dist/`）。
- `validate-index.sh` exit 0（§4.6），索引条目与 dist / 账本逐字一致。

### 5.3 waf / site

| 仓 | 分支 | HEAD | 工作树 | 最新 tag | 目标 tag | 对 `origin/develop` |
| --- | --- | --- | --- | --- | --- | ---: |
| `kore-plugin-waf` | develop | `34e1099` | clean | `v0.6.0` | **`v0.9.0` 缺失** | **18** ahead |
| `kore-plugin-site` | develop | `f324352` | clean | `v0.9.0` | **`v0.10.2` 缺失** | **7** ahead |

本轮两仓新增提交：waf `34e1099`（`[agent:waf-fault-p1] test(fault): 新增 P1/L7 故障语义用例（task-83）`，自 `983cf2b` 起唯一一笔）；site `f324352` 之后无新提交。

### 5.4 其它 22 个插件仓

全部 `0` 已跟踪改动 / `0` untracked，本轮无新增提交（HEAD 与 round7 一致）。

| 仓 | 分支 | HEAD | ahead | 仓 | 分支 | HEAD | ahead |
| --- | --- | --- | ---: | --- | --- | --- | ---: |
| `app-deploy` | main | `b1a6e0b` | 2 | `monitor` | develop | `633ec11` | — |
| `backup` | main | `60f9e08` | 1 | `process` | develop | `c50b8e9` | — |
| `container` | develop | `1bde146` | — | `redis` | develop | `2138242` | — |
| `cron` | develop | `7305ee3` | — | `runtime-node` | develop | `a526b7b` | — |
| `db-mysql` | develop | `6566658` | — | `runtime-php` | develop | `ae38b11` | — |
| `db-postgres` | develop | `666ae6b` | — | `runtime-python` | main | `37e35c3` | 2 |
| `discover` | develop | `c06da79` | — | `ssh-guard` | develop | `62642f4` | — |
| `dns` | develop | `6c21e72` | — | `ssl` | develop | `8d5ff5e` | — |
| `echo` | main | `dcf12f2` | 4 | `terminal` | develop | `11db053` | — |
| `file` | develop | `6bec464` | — | `firewall` | main | `7614bd3` | 1 |
| `integrity` | develop | `351e89d` | — | `logs` | develop | `514f6ab` | — |

> 「—」表示该仓未设置 upstream 跟踪；未推送提交是发布链未闭环的组成部分，不是本轮代码缺陷。

### 5.5 tag 与 release 资产

| 检查 | 结果 |
| --- | --- |
| `git tag -l v0.1.15`（kore） | **0**；最新 `v0.1.13` |
| `git tag -l v0.9.0`（waf） | **0**；最新 `v0.6.0` |
| `git tag -l v0.10.2`（site） | **0**；最新 `v0.9.0` |
| SDK tag（`kore/pkg/pluginapi/v*`） | 最新 `v0.4.0`，`v0.5.0` 未创建 |
| `curl -sIL … kore v0.1.15 资产` | **404** |
| `curl -sIL … waf v0.9.0 资产` | **404** |
| `curl -sIL … site v0.10.2 资产` | **404** |

## 6. 未闭环项与分级

### 6.1 P1 · 发布链未闭环（阻断“已发布/可升级”声明）

证据：§5.5 三个目标 tag 全缺、三个 release 资产 URL 实测 404、四仓本地提交未推（kore 148 / kore-plugins 9 / waf 18 / site 7）、索引 `download_url` 已指向这三个不存在的 tag。影响：商店拉取 waf 0.9.0 / site 0.10.2 升级会 404；`v0.1.15` 无法被版本化引用。处置：按 [RELEASE](../../docs/RELEASE.md) 打 annotated tag → 三端推送 → 建 release 资产 → `validate-index.sh` + 下载 sha 回读；发布前不得置 confirmed。

### 6.2 P1 · 64M cgroup 下 kored 自身 OOM，客户端无应用层可读错误

`b1-real-faults.md` §3.3：`MemoryMax=64M` scope 内 2 个并发 7.34 MB invoke → `memory.peak=67108864`、`Result=oom-kill`，两个 curl 均 exit 52、HTTP 停在 100，kored 无结构化错误、scope 无重启。本轮 `dc86323..HEAD` 仅文档/CHANGELOG 提交，`internal/core/httpapi` 与该路径零代码改动（`maxInvokeBody` 仍 8 MiB），缺陷原样保留。边界：生产 unit 无 `MemoryMax` 且有 `Restart=on-failure`，属外部强加限额/内存紧张时的边界缺陷；若 64M 非受支持运行点可降级 P2，但需产品口径裁决。

### 6.3 P2 · 备份 ENOSPC 遗留 0 字节孤儿文件与目录

`internal/core/filewrite/filewrite.go:477-500` 的 `copyFile` 在 `io.Copy`/`Sync`/`Chmod` 失败时只 `Close` 返回，不删除已创建目标；`b1-real-faults.md` §4 实测残留目录 + 0 字节文件。代码未变，本轮复读确认。

### 6.4 P2 · B1 真故障注入未进自动化套件

waf `tests/fault` 39 RUN 仍全部是 `FaultError` 合成注入（`internal/wafop/types.go:242`）；真实 ENOSPC/cgroup/kill 只在一次性 E2E 报告中，`make check` 不覆盖。行为有单测与人工 E2E，但不构成“可重复门禁”。

### 6.5 P2 · SDK tag 未裁决

`pkg/pluginapi` 导出面自 v0.4.0 后有新增（策略常量、`ValidateNginxVHostV2Fragment`、`MaxRootActions=20`），release-prep 建议 `v0.5.0`；本轮未打 tag、未做干净目录 `go get`/`go build` 双路径验证。不发会让插件作者无法用版本表达新策略依赖。

### 6.6 记录（不升级为 P2）

1. **CHANGELOG 0.1.15 日期**：版本行写 `2026-11-30`，release notes 更新日 `2026-12-01`；发版日未定，`changelog-115.md` §7 已挂账，应由发版卡统一。
2. **RELEASE-NOTES 措辞**：第 22 行「三个插件（`site` / `waf`）」实列两个，建议改「两个插件」；不影响版本事实。
3. **既有 WARN 基线**：docs 11 份超长、case 2 个 URL owner 大写、secret 5 条 grep 正则片段、首屏 91092 > 90000、usability 502 warn / 195 unverified——均 WARN 级，判据未放宽，本轮无新增 FAIL。
4. **site 包内 `size_bytes` Δ−1**（2973598 vs 实测 2973597）：RELEASE §1.3 自指估算，索引与账本按实测取数，非缺陷。

## 7. 诚实边界

1. 本报告只对本地 `kore` HEAD `1adfdd2` 及同一工作树下的 `kore-plugins`/`waf`/`site` 当前 HEAD 负责；未验证远端已推送代码（远端 ahead 计数来自本地跟踪 ref）。
2. **未触碰主实例 8787**：未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未重启 kored，G-29 运行态零改动。
3. **未重跑运行态 E2E**：B1 的 ENOSPC/cgroup 实验、kill -9 真机、容器内 nginx/TLS E2E 只做代码与报告证据抽查，未复跑；§4.5 已列抽查项，未复跑项不计入 PASS。
4. **release 404 为联网实测**（`curl -sIL`），仅验证资产不存在，未验证 tag 推送后的行为。
5. **未修改任何 tests/evals/评分资产**：`tests/fault`、`tests/boundary` 只有只读检查与 `go test` 执行，未改判据、未放宽阈值；`make check` 期间 `make frontend` 重建 `web/dist`，工作树零已跟踪改动。
6. **耗时受环境影响**：303s 为冷缓存口径；分段耗时仅第 15/17/19/21 段由脚本自报，其余段未单独计时。
7. **提交边界**：只提交本文件；不 push、不 amend、不 `git add .`；文件内不写自身 commit sha（避免 amend），提交 sha 见本轮回报与 `git log -1 -- .agents/verify/round8-final-gate.md`。

## 8. 一句话结论

`make check` 21/21 段、9 条独立门禁（15 次调用）、回归与跨仓工作树全绿，**代码面可签收**；但三个目标 tag 全缺、release 资产 404、四仓未推，P1 OOM 与 P2 孤儿备份/B1 套件/SDK tag 未闭环——**离“可发布”还差整条发布链与两项技术债**。
