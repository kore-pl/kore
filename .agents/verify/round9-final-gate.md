# Round 9 最终门禁 · 独立验收报告（task-93 / final-gate-r9）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: final-gate-r9（verifier，task-93）· 更新: 2026-12-01 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · 起止 HEAD `bc079b9a08e1d3fc58357d6dfa058f5da9439fb2`（`make check` 前后未变）· 不 push / 不 amend / 不 `git add .`
> 依据: `AGENTS.md` §0/§2（G-07/G-12/G-29）、`.agents/QUALITY-GATES.md`、本轮 4 份报告（`invoke-budget.md` / `real-fault-suite.md` / `rel-doc-fix.md` / `b1-real-faults.md`，只作对照，不替代复跑）。
> 执行契约: 只认命令 + 退出码；失败区分真缺陷 / 环境问题；只提交本文件；不修改 tests / evals / 评分资产，只执行。

## 0. 总评

**代码面 PASS（独立复跑）**：`make check` **21/21 段、exit 0**，墙钟 **302s**（冷缓存口径）；**零 `[FAIL]` 行**，末行 `[OK] 门禁全部通过`。独立门禁 **9 条 + 7 个 `--self-test`（16 次调用）全部 exit 0**。回归复跑：`httpapi` 全量 9.237s、`-race` 55.294s（零 DATA RACE）、**11 个新用例 11/11 PASS**；`filewrite` 全量 + 孤儿 3 用例 PASS，`make test-real-faults` **exit 0**（真实 ENOSPC 2 子用例 + 64M cgroup 崩溃退避，crash→ready 1.013s）；64M E2E 报告完成 journal / 源码 / 算式三面抽查；CHANGELOG 日期与 notes 插件数已修正；索引版本相对 Round 8 **无变化**。

**但发布面仍不可签收**：kore `v0.1.15`、waf `v0.9.0`、site `v0.10.2` 三个 tag **仍不存在**，四仓本地提交**仍未推送**（kore 156 / kore-plugins 9 / waf 18 / site 7 ahead），三个 release 资产 URL 实测 **404**。另发现 1 处新的协议文档缺口：新错误码 `E_LIMIT` 只登记在 `docs/CORE.md`，未进 `docs/PLUGIN-PROTOCOL.md` §9 单一真源表与 `pkg/pluginapi/errors.go`。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：三 tag 缺失 + 四仓未推 + 三 release 资产 404（§6.1） |
| P2 | 4 | 64M 下单 7.34MB 峰值 97–99.5% 残余风险（§6.2）；scheduler 时钟窗口 flake（§6.3）；`E_LIMIT` 未进协议错误码单一真源（§6.4，本轮新发现）；SDK `v0.5.0` tag 未裁决（§6.5） |
| 本轮已闭环 | 4 | 孤儿备份修复（c98f425）；B1 真故障进自动化（f16835a + `make test-real-faults`）；CHANGELOG 0.1.15 日期；RELEASE-NOTES「三个插件」→「两个插件」 |

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `GOCACHE=/tmp/gocache-r9final GOTMPDIR=/tmp/gotmp-r9final make check`（cwd=`kore`） |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`；全日志 `grep '^\[FAIL\]'` **零命中**） |
| 耗时 | **302s** 墙钟（04:10:07 → 04:15:09 +08:00）；冷缓存首跑 |
| 起始 HEAD | `bc079b9a08e1d3fc58357d6dfa058f5da9439fb2` |
| 结束 HEAD | `bc079b9a08e1d3fc58357d6dfa058f5da9439fb2`（未变） |
| 工具链 | `go version go1.26.8 linux/amd64`；`nproc=24`；起始负载 `3.41 3.28 3.00` |
| 工作树前后 | 前/后均 `0` 个已跟踪改动、`0` 个暂存；`43` 个 untracked（26 个 `dist/` + 17 个 `.agents/`；非本轮写域） |

> **环境事实（诚实记录）**：第 1 次执行 `make check` **exit 2**（62s）——原因是本轮新建的 `/tmp/gotmp-r9final` 不存在，Go 不会自动创建 `GOTMPDIR`，导致第 11/15/20/21 段所有 `go test` 报 `go: creating work dir: stat /tmp/gotmp-r9final: no such file or directory`。先 `mkdir -p /tmp/gocache-r9final /tmp/gotmp-r9final` 后原命令重跑即 **exit 0 / 302s**。该失败归因于 verifier 环境准备遗漏，**不是代码缺陷**；上表与 §2 只采用第 2 次（official）结果，第 1 次仅用于说明失败已被排除。

## 2. `make check` 21 段逐段摘要

> 说明：`make check` 在单条 shell 里顺序执行 21 段，**不逐段输出独立退出码**；段级结果由段内 `[FAIL]` 标记与聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 零命中且终态 exit 0，因此 21/21 段均通过。耗时由日志行高精度时间戳（`perl Time::HiRes`）相邻 `[RUN ]` 差分得到。

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；143 份文档 / 568 份证据 / **1702 条相对链接全部可达**；11 份行数越界 WARN | 11.0s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；第三方依赖 **2/3**（bbolt、yaml.v3）；`pkg/pluginapi` `replace => ./` 不计配额；`dep-check: 2 pass, 0 fail` | 0.1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 **211** 个可执行 `.go`）；go.mod 无禁止依赖 | 0.4s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule） | 0.1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 copy-consistency 23 pass | 0.1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | 0.0s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留分支 | 0.0s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail` | 1.5s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`（2 个文档 URL owner 大写，既有 WARN） | 42.7s | 通过 |
| 10 | frontend 首屏 | 66 文件；首屏 gzip **91092 B / 307200 B**；i18n 增量 2941 ≤ 3072；`dist 无 source map / .vite / 全量字体`；`[WARN] 首屏体积漂移`（91092 > 90000，既有 WARN，非阻断） | 0.1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建/运行全过 | 9.6s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（WARN 均为 grep 正则片段） | 0.1s | 通过 |
| 13 | 插件仓开源资产 | `汇总: 25 pass / 0 warn / 0 fail`（24 插件 + kore-plugins） | 3.3s | 通过 |
| 14 | store-check（G-17，WARN 级） | `24 pass, 0 fail, 0 warn`；DIST **239 一致 / 0 缺件 / 27 索引未收录跳过**；无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT` | 0.2s | 通过 |
| 15 | presets-check（G-18/G-20，阻断） | `8 pass, 0 warn, 0 fail`；depth 不一致 **0**；判据① 23 仓真跑 **PASS 23 / 不通过 0**（41.4s） | 41.5s | 通过 |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 0.1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过（**17166ms**） | 17.2s | 通过 |
| 18 | race 门禁（boundary 面） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑通过 24 仓** | 83.5s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，79s，零 DATA RACE）` | 79.7s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与 Round 8 基线一致，无新增 FAIL） | 9.0s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `2 个包，2s，零 DATA RACE` | 1.9s | 通过 |

**汇总：21/21 段通过，`make check` exit 0；段耗时合计 302s，与墙钟一致。**

## 3. 独立门禁 9 条（16 次调用，逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r9final GOTMPDIR=/tmp/gotmp-r9final`。9 条主门禁与 Round 8 口径一致；`--self-test` 为各脚本正反例自证（Round 8 为 6 个自测，本轮额外补跑 `secret-check --self-test`，共 7 个）。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；1702 链接可达 |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `docs-check self-test: 5 pass, 0 fail`（3 条跨仓链接不误判） |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配 / 5 WARN` |
| 2s | secret-check 自测 | `bash scripts/secret-check.sh --self-test` | **0** | `6 pass, 0 fail`（正则片段 / 元字符赋值 / 占位三组正反例） |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| 4s | copy-consistency 自测 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0；漂移/真源缺失非 0；历史文档排除 exit 0 |
| 5 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 239 一致 |
| 5s | store-check 自测 | `bash scripts/store-check.sh --self-test` | **0** | `6 pass, 0 fail`（DOC_VERSION_DRIFT 正反例，含 2–3 段 semver） |
| 6 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 6s | oss-check 自测 | `bash scripts/oss-check.sh --self-test` | **0** | 10 类缓存/临时目录不触发，只命中根 `bad.go`；`1 pass, 0 fail` |
| 7 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（既有 WARN） |
| 7s | case-check 自测 | `bash scripts/case-check.sh --self-test` | **0** | `7 pass, 0 fail`（5 个缓存目录 prune 生效，命中组数=1） |
| 8 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 0 warn, 0 fail`；判据① 23 仓真跑 PASS |
| 8s | presets-check 自测 | `bash scripts/presets-check.sh --self-test` | **0** | `presets-check --self-test: 0 fail`（非法区间写法按预期拒绝） |
| 9 | market-check | `make --no-print-directory market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |

## 4. 回归与抽查

### 4.1 httpapi：全量 + `-race` + 11 个新用例

| 命令（cwd=`kore`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `go test -count=1 -timeout 300s ./internal/core/httpapi/...` | **0** | `ok …/internal/core/httpapi 9.237s` |
| `go test -race -count=1 -timeout 600s ./internal/core/httpapi/` | **0** | `ok … 55.294s`，零 `DATA RACE` |
| `go test -count=1 -v -run '^(11 个用例名)$' ./internal/core/httpapi/` | **0** | `--- PASS` **11** / `--- FAIL` **0**，`ok … 0.008s` |

11 个新用例（`internal/core/httpapi/invoke_budget_test.go`，`3d8476f` 新增，`go test -v` 计数与文件顶层 `func Test` 数量一致）：
`TestResolveInvokeBudgetFormula`、`TestParseCgroupV2Path`、`TestParseCgroupMemoryMax`、`TestInvokeBudgetAcquireRelease`、`TestInvokeBudget413DoesNotReadBody`、`TestInvokeBudgetReleaseAfterSuccess`、`TestInvokeBudgetExhaustedImmediate413`、`TestInvokeMissingContentLength411`、`TestInvokeOverProtocolLimit413`、`TestNewInvokeBudgetLogsEffectiveSource`、`TestFormatBudget`。

### 4.2 64M E2E 报告证据抽查（`invoke-budget.md` §2/§3）

**源码核对（`internal/core/httpapi/invoke_budget.go` + `handlers_invoke.go`）**：

| 报告断言 | 代码实测 | 结论 |
| --- | --- | --- |
| 默认预算 16 MiB / cgroup `memory.max/4` / env 覆盖上限 64 MiB | `invokeBudgetDefault = 16 << 20`、`invokeBudgetCgroupDivisor = 4`、`invokeBudgetMaxOverride = 64 << 20` | 成立 |
| 2 倍计价 | `invokeBudgetChargeFactor = 2`，`invokeCharge = Content-Length × 2`（带溢出保护） | 成立 |
| 读 body 前准入 + 412/413 语义 | `admitInvoke` 在 `readParams` 前调用；缺 `Content-Length` → **411**，`>8 MiB` → **413 `E_INVALID`**，预算不足 → **413 `E_LIMIT` + `Retry-After: 1` + `Connection: close`**，不读 body | 成立 |
| 请求结束释放 | `defer s.invokeBudget.release(charge)` 覆盖成功/失败/panic 路径 | 成立 |
| 预算实现零后台 goroutine | `sync.Mutex` + `int64`，无 ticker / 无 goroutine | 成立（不违反 G-19） |

**journal 独立佐证（系统日志，非报告自述）**：

| 时间（12-01） | 日志事实 |
| --- | --- |
| 03:44:24 | `kore-invoke-budget-before.scope: The kernel OOM killer killed some processes in this unit.` + `Failed with result 'oom-kill'.`（修复前缺陷真实存在） |
| 03:54:41 → 04:01:52 | `kore-invoke-budget-after.scope` 起停（中间版本验证） |
| 04:02:06 → 04:07:23 | `kore-invoke-budget-final.scope` 起停；该 unit 的启动命令原文包含「2 并发 7.34MB + 存活/healthz/小 invoke 复核 + memory.events/scope 取证」，与报告 §3 方法一致 |
| 04:07:23 | `kill` 残留进程 + `rm -rf /tmp/invoke-budget-e2e /tmp/kore-httpapi-verify /tmp/kore-httpapi-committed` 清理 |

**清理与算式复核**：三个 `/tmp` 测试目录实测均不存在；`kore-invoke-budget-*` scope 均已停止/重置；主实例 8787 未被本卡触碰（报告 §7 与 journal 命令均未指向 8787）。预算算式复核：7,340,044 × 2 = 14,680,088 B = **14.0 MiB** ≤ 16 MiB（首请求准入），两请求合计 28 MiB > 16 MiB（第二请求 413），413 文案「上限 16 MiB，本次需 14.0 MiB」与 `formatBudget` 输出一致；报告峰值 65,687,552 / 67,108,864 = **97.9%**，单请求 66,772,992 / 67,108,864 = **99.5%**，与「97–99.5%」口径一致。

> **边界**：未重跑 64M scope E2E；413 的 1.257 ms、获准请求 0.199978 s 等时延数字来自报告（测试目录已清理，无法从产物复算），本轮只做源码 / journal / 算式三面抽查，不把抽查包装成 E2E 复跑。

### 4.3 filewrite：孤儿修复 + 真故障套件 + 默认 skip

| 命令（cwd=`kore`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `go test -count=1 ./internal/core/filewrite/` | **0** | `ok …/internal/core/filewrite 0.246s` |
| `go test -count=1 -v -run 'TestCopyFileFailureRemovesPartialCopy\|TestWriteBackupFailureLeavesNoOrphanAndKeepsTarget\|TestDeleteBackupFailureLeavesTargetAndNoOrphan'` | **0** | 3/3 `--- PASS`（0.00s / 0.01s / 0.00s） |
| `go test -count=1 -v -run '^TestRealFault' ./internal/core/filewrite/`（未设门控） | **0** | 3 个 `--- SKIP`，原文见下 |
| `make test-real-faults` | **0** | ENOSPC 2 子用例 PASS + cgroup 用例 PASS + `[OK] test-real-faults 通过` |

默认 skip 原文（未设 `KORE_REAL_FAULT=1`，默认 `go test` 仍编译并打印原因）：

```text
realfault_integration_test.go:70: 跳过真实故障集成测试：未设置 KORE_REAL_FAULT=1（默认 go test 只跑单元测试；真实 ENOSPC 需 unshare/tmpfs，cgroup 需 systemd --user；用 make test-real-faults 显式开启）
--- SKIP: TestRealFaultENOSPC (0.00s)
realfault_integration_test.go:106: 外层门控：本用例只在 unshare -Ur -m 子进程中执行
--- SKIP: TestRealFaultENOSPCInNamespace (0.00s)
realfault_integration_test.go:390: 跳过真实故障集成测试：未设置 KORE_REAL_FAULT=1（默认 go test 只跑单元测试；真实 ENOSPC 需 unshare/tmpfs，cgroup 需 systemd --user；用 make test-real-faults 显式开启）
--- SKIP: TestRealFaultCgroupPluginCrash (0.00s)
```

`make test-real-faults` 真跑关键行：

```text
PASS 备份复制 ENOSPC：err="备份原文件失败（已中止）：… copy_file_range: no space left on device（已删除本次半成品副本）"；目标 sha 不变、无临时文件、无孤儿备份、释放后可恢复
PASS 原子写 ENOSPC：err="原子写失败：write …/.kore-write-…: no space left on device"；目标未出现、无 .kore-write-* 残留、无孤儿备份、释放后可恢复
cgroup 限额生效：unit=kore-realfault-682104-911799898.scope memory.max=67108864
PASS 插件崩溃可读 + 退避重启：crash→ready=1.013223778s restarts=1 crashes=1
[OK] test-real-faults 通过（真实用例 PASS；环境缺失项以 SKIP 原文出现，不影响默认门禁）
```

### 4.4 CHANGELOG 日期 / 发布说明插件数

| 事实 | 实测 | 判定 |
| --- | --- | --- |
| CHANGELOG 0.1.15 日期 | `CHANGELOG.md:6` = `## [0.1.15] - 2026-12-01` | 已修正（原 `2026-11-30`） |
| RELEASE-NOTES 插件数量 | `docs/RELEASE-NOTES-0.1.15.md:22` = `两个插件（site 0.10.2 / waf 0.9.0）…` | 已修正（原「三个插件」） |
| 残留错写 | `grep -n '三个插件' CHANGELOG.md docs/RELEASE-NOTES-0.1.15.md` → **0 命中** | 清零 |
| 改动范围 | `4fc53c5` 仅 `CHANGELOG.md` + `docs/RELEASE-NOTES-0.1.15.md`，2 files / +2 / −2 | 精确 |
| 版本矩阵旁证 | site `info.json` = 0.10.2 / waf = 0.9.0；两者 `requires_kore = >=0.1.15 <0.2.0`；waf `root_actions` = 20 | 一致 |

### 4.5 索引版本无变化

| 检查 | 实测 |
| --- | --- |
| kore-plugins HEAD | `eae9c9f`（与 Round 8 相同；`12-01 02:42 [agent:p1-status-index] chore(index): 收录 waf 0.9.0 + site 0.10.2 并重签（task-80）`） |
| 已跟踪改动 | `git diff --stat` 为空；仅 2 个既有 untracked（`.tmp-validate-out.txt`、`dist/`） |
| 索引条目 | site 0.10.2 / size 2,973,597 / sha `5a8e3aa9…f5a8d4`；waf 0.9.0 / size 3,012,615 / sha `5dc7bca4…784fc8`（与 Round 8 逐字一致） |
| dist ↔ 索引 | `sha256sum dist/site-0.10.2.tar.gz` / `waf-0.9.0.tar.gz` 与索引 sha、`.sha256` 旁文件、实测 size **四处一致** |
| 结论 | 本轮（`8d206e9..HEAD`）**未改索引**；索引↔仓库 `depth_level` 由第 15 段复验 0 条不一致 |

## 5. 跨仓对账

### 5.1 kore

- `HEAD=bc079b9`，分支 `main`；`origin/main=acdd6cb`；**ahead 156 / behind 0**（本报告提交前的快照；本报告落盘提交后 ahead 变 157，未推送）；工作树 **0** 已跟踪改动、**0** 暂存、**43** untracked（非本轮写域）。
- `8d206e9..HEAD` 计数：**6**（本轮任务起点 `8d206e9` 是 Round 8 报告后的修正提交；`1adfdd2..HEAD` = 8，与 Round 8 的 ahead 148 → 156 差 +8 一致）。提交清单：

| # | commit | 时间（12-01） | 主题 |
| ---: | --- | --- | --- |
| 1 | `bc079b9` | 04:07 | `[agent:invoke-budget] docs(verify): task-89 在途字节预算 64M OOM 复现/修复报告` |
| 2 | `3d8476f` | 04:01 | `[agent:invoke-budget] fix(core/httpapi): /invoke 在途字节预算，64M cgroup 下 413 替代 OOM` |
| 3 | `847a653` | 03:56 | `[agent:real-fault-suite] docs(verify): task-90/91 孤儿修复与真故障套件验收报告` |
| 4 | `f16835a` | 03:55 | `[agent:real-fault-suite] test(filewrite): 新增 KORE_REAL_FAULT 门控真故障集成套件与 make 目标` |
| 5 | `c98f425` | 03:55 | `[agent:real-fault-suite] fix(filewrite): 清理备份复制失败留下的半成品与空目录` |
| 6 | `4fc53c5` | 03:42 | `[agent:rel-doc-fix] docs(release): 修正 0.1.15 发版日期与发布说明插件口径` |

### 5.2 kore-plugins

- `HEAD=eae9c9f`，分支 `main`，**ahead 9 / behind 0**；0 已跟踪改动，untracked 2（`.tmp-validate-out.txt`、`dist/`）。HEAD 与 Round 8 相同，本轮无新增提交。

### 5.3 waf / site

| 仓 | 分支 | HEAD | 工作树 | 目标 tag | 对 `origin/develop` |
| --- | --- | --- | --- | --- | ---: |
| `kore-plugin-waf` | develop | `34e1099` | clean | **`v0.9.0` 缺失**（最新 `v0.6.0`） | **18 ahead** |
| `kore-plugin-site` | develop | `f324352` | clean | **`v0.10.2` 缺失**（最新 `v0.9.0`） | **7 ahead** |

### 5.4 其它 22 个插件仓

全部 **0** 已跟踪改动 / **0** untracked，本轮**无新增提交**（HEAD 与 Round 8 逐一相同）：

| 仓 | HEAD | 仓 | HEAD | 仓 | HEAD |
| --- | --- | --- | --- | --- | --- |
| `app-deploy` | `b1a6e0b` | `logs` | `514f6ab` | `runtime-node` | `a526b7b` |
| `backup` | `60f9e08` | `monitor` | `633ec11` | `runtime-php` | `ae38b11` |
| `container` | `1bde146` | `process` | `c50b8e9` | `runtime-python` | `37e35c3` |
| `cron` | `7305ee3` | `redis` | `2138242` | `ssh-guard` | `62642f4` |
| `db-mysql` | `6566658` | `discover` | `c06da79` | `ssl` | `8d5ff5e` |
| `db-postgres` | `666ae6b` | `dns` | `6c21e72` | `terminal` | `11db053` |
| `echo` | `dcf12f2` | `file` | `6bec464` | `firewall` | `7614bd3` |
| `integrity` | `351e89d` | — | — | — | — |

### 5.5 tag / push / release 资产

| 检查 | 结果 |
| --- | --- |
| `git tag -l v0.1.15`（kore） | **0**；最新 `v0.1.13` |
| `git tag -l v0.9.0`（waf） | **0**；最新 `v0.6.0` |
| `git tag -l v0.10.2`（site） | **0**；最新 `v0.9.0` |
| SDK tag（`pkg/pluginapi/v*`） | 最新 `v0.4.0`；`v0.5.0` 未创建 |
| `curl -sIL` kore v0.1.15 资产 | **404** |
| `curl -sIL` waf v0.9.0 资产 | **404** |
| `curl -sIL` site v0.10.2 资产 | **404** |

> 索引 `download_url` 已指向这三个不存在的 tag（site `…/releases/download/v0.10.2/site-0.10.2.tar.gz`、waf `…/v0.9.0/waf-0.9.0.tar.gz`、kore `v0.1.15`），商店升级路径会 404。

## 6. 未闭环项与分级

### 6.1 P1 · 发布链未闭环（阻断“已发布/可升级”声明）

证据：§5.5 三个目标 tag 全缺、三个 release 资产 URL 实测 404、四仓提交未推（kore 156 / kore-plugins 9 / waf 18 / site 7 ahead）。与 Round 8 的 P1 相同，本轮 6 笔均为代码/文档提交，未改变发布面。处置：按 `docs/RELEASE.md` 打 annotated tag → 三端推送（Gitea 权威源先推）→ 建 release 资产 → `validate-index.sh` + 下载 sha 回读；发布前不得置 confirmed。

### 6.2 P2 · 64M 下单 7.34MB 请求峰值 97–99.5% 的残余风险

`invoke-budget.md` §6.1/§6.2 已披露：2 倍计价是准入下限不是 RSS 估算；单个 7.34 MB 在 64 MiB cgroup 下峰值 62.65–63.7 MiB（97–99.5%），8 MiB 顶格 body 计入 16 MiB 预算后仍可被准入。生产 unit 无 `MemoryMax`（B1 报告 §5.1），64 MiB 是任务指定压力值；若产品把 64M 定义为受支持运行点，应升级为 P1 并加 `KORE_INVOKE_BUDGET` 指引或提高限额。本轮未重跑（见 §4.2 边界）。

### 6.3 P2 · scheduler 时钟窗口 flake（既有测试缺陷，非产品缺陷）

`internal/core/httpapi/handlers_scheduler_test.go:154` 断言「改表达式后 `NextRunAt` 必须变化」；在 03:55–03:59 窗口内，`*/5 * * * *` 与 `0 4 * * *` 的下一次执行同为 04:00，断言不成立。`invoke-budget.md` §6.8 记录 03:56 首次失败、04:00:09 重跑通过；本轮 `make check` 第 19 段（含该用例）全绿，属间歇性 flake。建议另立卡改为比较表达式或换不冲突 cron。

### 6.4 P2 · `E_LIMIT` 未进协议错误码单一真源（本轮新发现）

- `/invoke` 预算耗尽返回 **413 `E_LIMIT`**（`internal/core/httpapi/handlers_invoke.go:23`），只登记在 `docs/CORE.md` §2.4。
- `docs/PLUGIN-PROTOCOL.md` §9 错误码表（声称“唯一来源”）**无 `E_LIMIT` 行**；同文件 §11 明确「错误码只增且必须给 HTTP 映射与调用方处置」。
- `pkg/pluginapi/errors.go` **无 `E_LIMIT` 常量**（只有 `E_UPSTREAM` / `E_RATELIMIT` 等）。
- 影响：客户端无法从单一真源得知 413 的业务码与处置；SDK 无法引用常量。实现者在 `3d8476f` 代码注释与本报告 §6 已披露「待协议层收录后迁移」，但 G-06 文档同步/协议兼容口径未闭环。建议下一提交补 §9 表行 + `pluginapi` 常量（或改映射到既有 `E_RATELIMIT`，二选一并留痕）。

### 6.5 P2 · SDK tag 未裁决

`pkg/pluginapi` 导出面自 `v0.4.0` 后有新增（策略常量、`ValidateNginxVHostV2Fragment`、`MaxRootActions=20`），release notes §2 写「待发版人裁决」，`v0.5.0` 未创建；插件作者无法用版本表达新策略依赖。

### 6.6 本轮已闭环（Round 8 P2/记录项）

| 项 | 证据 |
| --- | --- |
| 孤儿备份（P2） | `c98f425`：`copyFile` 失败删除半成品副本 + 精确回收本次新建空目录；3 条单测 PASS；真实 ENOSPC 用例 PASS（§4.3） |
| B1 真故障未进自动化（P2） | `f16835a` + `make test-real-faults`：env 门控、默认 skip 原文可读、`make test-real-faults` exit 0（§4.3） |
| CHANGELOG 0.1.15 日期 | `4fc53c5`，现为 2026-12-01（§4.4） |
| RELEASE-NOTES 插件数量 | `4fc53c5`，现为「两个插件（site 0.10.2 / waf 0.9.0）」（§4.4） |

### 6.7 记录（不升级为 P2）

1. **WARN 基线未变**：docs 11 份超长、case 1 个 WARN（2 个 URL owner 大写）、secret 5 条 grep 正则片段、首屏 91092 > 90000、usability 502 warn / 195 unverified——均 WARN 级、判据未放宽，本轮无新增 FAIL。
2. **E2E 测试台清理**：`/tmp/invoke-budget-e2e`、`/tmp/kore-httpapi-verify`、`/tmp/kore-httpapi-committed` 已不存在；`kore-invoke-budget-*` scope 已停止并 reset-failed；无 kored 残留进程。
3. **测试台口令暴露面（卫生观察，不入库）**：04:02 的 `kore-invoke-budget-final.scope` 启动命令在 user journal 中可见隔离实例登录请求（明文口令随命令行进日志）。该实例已删除、口令仅对已删除的 `/tmp` state 有效，不构成仓库凭据泄漏；建议后续 E2E 用 env/file 传口令，避免 journal 留痕。
4. **413 不写审计**：预算拒绝不写 `capability.denied`（报告 §6.4 已披露，属资源保护设计取舍）。

## 7. 诚实边界

1. 本报告只对本地 `kore` HEAD `bc079b9` 与同一工作树下的 `kore-plugins`/`waf`/`site` 当前 HEAD 负责；远端 ahead 计数来自本地跟踪 ref，未验证“推送后”行为（release 404 为 `curl -sIL` 联网实测）。
2. **未重跑 64M scope E2E**：报告 §4.2 已区分「源码 / journal / 算式抽查」与「E2E 复跑」，413 与 200 的时延数字未复算；真实 ENOSPC/cgroup 由 `make test-real-faults` 独立真跑（exit 0）。
3. **`make check` 第 1 次失败是环境问题**：`GOTMPDIR=/tmp/gotmp-r9final` 未预先创建，Go 不自动创建该目录；`mkdir -p` 后重跑 exit 0。该失败不计入代码结论。
4. **逐段退出码**：`make check` 为单 shell 顺序执行，不逐段透出退出码；本报告以「全日志零 `[FAIL]` + 终态 exit 0」作为 21 段通过判据，段耗时来自时间戳差分。
5. **未触碰主实例 8787 / 运行态资产**：未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未重启 kored；G-29 运行态零写入（只读扫描时对被 root 权限保护的 `.kore-local-state/plugins/*` 出现 `权限不够`，属既有权限形态，未尝试提权）。
6. **未修改 tests / evals / 评分资产**：`invoke_budget_test.go`、`orphan_test.go`、`realfault_integration_test.go` 只有执行（`go test`），无改动；提交只含本文件。
7. **本轮唯一写入**：本文件；不 push、不 amend、不 `git add .`；文件内不写自身 commit sha（避免 amend），提交 sha 见回报与 `git log -1 -- .agents/verify/round9-final-gate.md`。
8. **耗时受环境影响**：302s 为冷缓存口径；第 9/15/18/19 段占 246.9s（81.7%），与 Round 8 的 303s 同量级。

## 8. 一句话结论

`make check` 21/21 段 exit 0（302s）、9 条独立门禁 + 7 个自测共 16 次调用全 exit 0、httpapi 11 新用例与 filewrite 真故障套件全绿，**代码面可签收**；但三个 tag 全缺、四仓未推、release 资产 404，加上 64M 单请求残余峰值、scheduler flake、`E_LIMIT` 协议登记缺口与 SDK tag 未裁决——**代码质量过关，发布链仍未闭环。**
