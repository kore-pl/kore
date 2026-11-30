# Round 10 最终门禁 · 独立验收报告（task-101 / final-gate-r10）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: final-gate-r10（verifier，task-101）· 更新: 2026-12-01 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · 起止 HEAD `d1e416271dc49575a6b34ea74190555506c2645d`（`make check` 前后未变）· 不 push / 不 amend / 不 `git add .`
> 依据: `AGENTS.md`（读前必知 + §2 硬门禁；本仓 `AGENTS.md` 无 §0 章节，DoD 以用户级 `AGENTS.md` §0 与本卡「只认命令 + 退出码」为准）、本轮 7 份报告（`proto-limit.md` / `sched-flake.md` / `ssh-guard-grading-audit.md` / `sshg-fix.md` / `fault-coverage-audit.md` / `fault-gate.md` / `fault-fix2.md`，只作对照，不替代复跑）。
> 执行契约: 只认命令 + 退出码；独立复跑；不修改 tests / evals / 评分资产（只读取并执行 fault 套件）；只提交本文件。

## 0. 总评

**代码面 PASS（独立复跑）**：`make check` **21/21 段、exit 0**，墙钟 **332s**（`GOCACHE=/tmp/gocache-r10final GOTMPDIR=/tmp/gotmp-r10final`，冷缓存口径）；全段零 `[FAIL]`，末行 `[OK] 门禁全部通过`。独立门禁 **9 条 + 7 个 `--self-test`（16 次调用）全部 exit 0**。回归复跑：`presets-check` **8 pass / 20 warn / 0 fail**（23 条 production 声明，判据② 23/23 实跑 PASS 24.5s、判据① 23/23 25.1s）；dns 17 RUN / echo 20 / ssh-guard 37 RUN 全 0 FAIL，且 dns/echo 的 `memory.max`、ssh-guard 的 `pids.max` 均为**真实 cgroup v2 生效**（非 Skip、非纯合成）；scheduler 连跑 3 次全绿；E_LIMIT / 413 / 411 / healthz 8 个用例全 PASS；fault 四类矩阵 23/23 齐、20 条合成债全部登记且无未登记、无陈旧。

**但发布面仍不可签收**：kore `v0.1.15`、waf `v0.9.0`、site `v0.10.2` 三个 tag **在 origin 上不存在**（kore origin 最高 `v0.1.13`；waf `v0.6.0`；site `v0.9.0`），三个 release URL 实测 **404**；kore / kore-plugins / waf / site 本地提交**未推送**（168 / 9 / 18 / 7）。本轮 4 个插件仓新增提交（dns 2 / echo 1 / ssh-guard 1）也未推送。该 P1 与 Round 9 同一项，**未闭环**。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：三 tag 缺失 + 四仓未推 + 三 release 404（§6.1） |
| P2 | 6 | 64 MiB 下单请求峰值 62–64 MiB（≈100%，只提示不硬拦，§6.2）；20 条合成故障债（v1.1 期限，§6.3）；G14 ssh-guard 真写宿主未执行（§6.4）；SDK `v0.5.0` tag 未裁决（§6.5）；ssh-guard cgroup 真实面仅 `pids.max` + 合成 OOM（§6.4）；ssl `KORE_FAULT` 生产可达（§6.6，审计 P2 残留） |
| P3 | 4 | dns Makefile 自定义「四类」口径（§6.7）；db-postgres/dns fault 包注释仍写「基础级…两类」（§6.7）；usability-pending 4 条陈旧条目（§6.7）；工作区未跟踪文件 43 + 2 项（§6.8） |
| 本轮已闭环 | 5 | 判据② 有运行面（e4bfcb2）；dns UDS 108B 红转绿（977cfd4）；dns/echo 缺类补齐（1a0aa7b / cf5a2ca）；ssh-guard「四类故障注入/已升生产级」失实表述订正 + cgroup 用例（1555bd8）；scheduler 03:55–04:00 窗口 flake（c4b6915） |

**一句话结论**：代码与门禁面已可签收（21 段 + 9 门禁 + 回归全绿、零 P0）；但发布链仍是空白——tag 未打、提交未推、release 404，**不能对外宣称 Round 10 已发布**。

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `GOCACHE=/tmp/gocache-r10final GOTMPDIR=/tmp/gotmp-r10final make check`（cwd=`kore`；先 `mkdir -p` 两个目录） |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`；段内 `[FAIL]` 零命中） |
| 耗时 | **332s** 墙钟（job 计时 `T+000s` → `T+332s`；2026-12-01 05:16–05:22 +08） |
| 起始 HEAD | `d1e416271dc49575a6b34ea74190555506c2645d` |
| 结束 HEAD | `d1e416271dc49575a6b34ea74190555506c2645d`（未变） |
| 工具链 | `go version go1.26.8 linux/amd64`；`nproc=24` |
| 工作树前后 | 前/后均 **0 个已跟踪改动、0 个暂存**；`43` 个 untracked（延续 Round 9 的 26 个 `dist/` + 17 个 `.agents/`，非本轮写域；本轮未新增） |

> **口径说明**：`make check` 在单条 shell 里顺序执行 21 段，**不逐段输出独立退出码**；段级结果由段内 `[FAIL]` 标记与聚合 `fail` 标志承载。本轮全段零 `[FAIL]` 且终态 exit 0，故 21/21 段均通过；下表耗时由日志 `T+NNNs` 相邻 `[RUN ]` 差分（±1s）。

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；144 份文档 / 576 份证据 / **1716 条相对链接全部可达**；11 份行数越界 WARN（既有） | 11s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；第三方依赖 **2/3**（bbolt、yaml.v3）；`dep-check: 2 pass, 0 fail` | <1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 **211** 个可执行 `.go`）；go.mod 无禁止依赖 | <1s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule） | <1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 copy-consistency **23 pass** | <1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | <1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留分支 | <1s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT LICENSE / 根文档 / CI / 无占位符） | 2s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`（URL owner 大写 2 处，既有 WARN） | 44s | 通过 |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **91092 B / 307200 B**；i18n 增量 2941 / 3072；`dist 无 map/.vite/字体`；`[WARN] 首屏体积漂移`（91092 > 90000，既有 WARN，非阻断） | <1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / UDS healthz / 状态文件 0600 / 账本回滚全过；系统路径零新增 | 9s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则片段 WARN） | <1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail`（24 插件 + kore-plugins） | 3s | 通过 |
| 14 | store-check（G-17，WARN 级） | `24 pass, 0 fail, 0 warn`；DIST **239 一致 / 0 缺件 / 27 索引未收录跳过**；无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT` | 1s | 通过 |
| 15 | presets-check（G-18/G-20，阻断） | `8 pass, 20 warn, 0 fail`；depth 不一致 **0**；production 声明 **23 条**，判据② 实跑 **PASS 23 / 0**（33.0s）、判据① 实跑 **PASS 23 / 0**（34.2s） | 67s | 通过 |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过（**17313ms**） | 17s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑全部通过** | 84s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，80s，零 DATA RACE）` | 80s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与 Round 8 基线一致，无新增 FAIL） | 11s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 2s | 通过 |

**汇总：21/21 段通过，`make check` exit 0；段耗时合计 ≈332s，与墙钟一致。**

## 3. 独立门禁 9 条（16 次调用，逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r10final GOTMPDIR=/tmp/gotmp-r10final`。9 条主门禁 + 7 个 `--self-test`；全部 **exit 0**。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；1716 链接可达 |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `docs-check self-test: 5 pass, 0 fail`（子目录链接 / 文件名含 kore-plugin 不误判） |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配 / 5 WARN` |
| 2s | secret-check 自测 | `bash scripts/secret-check.sh --self-test` | **0** | `6 pass, 0 fail`（正则片段 / 元字符赋值 / 占位正反例） |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail`；常量交叉断言 22/18/2/20/8/24 一致 |
| 4s | copy-consistency 自测 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0；漂移 / 真源缺失非 0；历史文档排除仍 0 |
| 5 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 239 一致 |
| 5s | store-check 自测 | `bash scripts/store-check.sh --self-test` | **0** | `6 pass, 0 fail`（DOC_VERSION_DRIFT 正反例，含 2→3 段 semver） |
| 6 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 6s | oss-check 自测 | `bash scripts/oss-check.sh --self-test` | **0** | `1 pass, 0 fail`（10 类缓存/临时目录不触发） |
| 7 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（既有 WARN） |
| 7s | case-check 自测 | `bash scripts/case-check.sh --self-test` | **0** | `7 pass, 0 fail`（5 个缓存目录 prune 生效，命中组数=1） |
| 8 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 20 warn, 0 fail`；23 条 production；判据②/① 各 PASS 23 |
| 8s | presets-check 自测 | `bash scripts/presets-check.sh --self-test` | **0** | `0 fail`（非法区间写法按预期拒绝，不静默跳过） |
| 9 | market-check | `make --no-print-directory market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |

## 4. 回归复跑

### 4.1 `presets-check`：8 pass / 20 warn / 0 fail，判据② 23/23 实跑

```text
$ bash scripts/presets-check.sh            # EXIT=0, 49s
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.5s（单仓上限 180s）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.1s
presets-check: 8 pass, 20 warn, 0 fail
```

- 与 task-100 报告一致；与 Round 9 的 `8/0/0` 相比，20 WARN 就是本轮新增的**合成登记债**（判据收紧、不是新缺陷）。
- `[FAIL]` 行 **0**；20 条 `[WARN]` 全部是「合成故障已登记（期限 v1.1）」逐仓提示。

### 4.2 合成债清单格式与期限（`scripts/fault-synthetic-pending.txt`）

| 检查 | 结果 |
| --- | --- |
| 条目数 | **20**（16 产品仓 + discover / process / terminal / ssh-guard） |
| 字段格式 `id\|登记日期\|期限\|理由` | **20/20 合法**；日期均 `2026-12-01`，期限均 `v1.1`，理由非空 |
| 登记 ↔ 实际合成命中 | 实际命中 **20 仓**；未登记 **0**；陈旧（已无合成命中）**0** |
| 四类齐备 | 23/23 production 声明仓四类齐全（dns 的 cgroup 已由 `1a0aa7b` 补上） |

> 结论：清单不是放行名单，20 条债在脚本里可解析、可追踪、期限统一 v1.1；没有靠删条目或改判据放行（`scripts/presets-check.sh` 本轮零改动，判据块在 `e4bfcb2` 固化）。

### 4.3 dns / echo：四类齐 + **真实** cgroup（非 Skip、非纯合成）

| 仓 | 命令 | 退出码 | RUN / FAIL | 关键输出 |
| --- | --- | ---: | --- | --- |
| `kore-plugin-dns` | `GOWORK=off go test -count=1 -v ./tests/fault/...` | **0** | 17 / 0 | `TestCgroupMemoryLimit` PASS；`真实 cgroup v2 限制已生效: … memory.max=9162752（当前用量 + 4194304 字节）`；`ok … 2.793s` |
| `kore-plugin-echo` | 同上 | **0** | 20 / 0 | `TestCgroupMemoryLimit` PASS（`memory.max=8904704`，超限写帧 `broken pipe`）；`TestDiskFullWriteFailure` PASS（`/dev/full` 真实 ENOSPC）；`ok … 7.454s` |

- 两仓 `tests/fault/` 四类（kill / 超时 / 磁盘满 / cgroup）均在 23 仓门禁中实跑通过；dns 磁盘类为只读目录 EACCES 旁证（报告已如实标注，不是 ENOSPC）。
- 真实 cgroup 依赖 systemd 用户委托；本机 `systemd-run --user --scope` 可用、`memory.max` 回读生效；换环境不可用时测试显式 Skip（不会伪装通过）。

### 4.4 E_LIMIT 一致性 / 413 / 411 / healthz

| 检查 | 证据 | 结果 |
| --- | --- | --- |
| 单一真源 | `pkg/pluginapi/errors.go:25 E_LIMIT` + `docs/PLUGIN-PROTOCOL.md:521` §9 行（HTTP 413、处置含 `Retry-After`） | 一致 |
| HTTP 映射 | `internal/core/httpapi/middleware.go:416 case pluginapi.E_LIMIT → http.StatusRequestEntityTooLarge` | 413 |
| 411 分支 | `internal/core/httpapi/handlers_invoke.go:95 writeError(w, http.StatusLengthRequired, pluginapi.E_INVALID…)` | 411 |
| 8 MiB 上限未动 | `handlers_invoke.go:19 maxInvokeBody = 8 << 20` | 8 MiB |
| healthz 只读字段 | `handlers.go:19-23 InvokeBudget / MemoryLimit / MemoryAdvice`（`omitempty`，`Status` 语义不变） | additive |
| 用例 | `go test -count=1 -v -run 'TestErrorCodeSingleSourceConsistency\|TestELimitContract\|TestInvokeBudget413DoesNotReadBody\|TestInvokeBudgetExhaustedImmediate413\|TestInvokeMissingContentLength411\|TestInvokeOverProtocolLimit413\|TestInvokeMemoryHint\|TestHealthzExposesInvokeMemoryHint' ./internal/core/httpapi/` → **exit 0**，`--- PASS` **8** / `--- FAIL` **0**，`ok … 0.012s` | PASS |

> 注：最后一个 `grep -c '^--- FAIL'` 因零命中返回 1，是 grep 语义而非门禁失败（用例本身 exit 0）。
> 诚实边界：`http://127.0.0.1:8787/-/healthz` 仍只返回 `{"status":"ok"}`——8787 上的 kored 是 15h 前启动的**旧二进制**（改动前），本卡按 G-29 未重启主实例；新字段由 httptest 用例 + `make check` 第 11 段隔离实例（`/-/healthz = 200`）共同证明，不是 live 实测。

### 4.5 scheduler 连跑 3 次（task-95 flake 回归）

| 次 | 命令 | 退出码 | 耗时 | 输出 |
| ---: | --- | ---: | ---: | --- |
| 1 | `go test -count=1 ./internal/core/httpapi/ -run 'Scheduler'` | **0** | 1417ms | `ok … 0.143s` |
| 2 | 同上 | **0** | 360ms | `ok … 0.142s` |
| 3 | 同上 | **0** | 351ms | `ok … 0.136s` |

- 3 次均覆盖 `TestSchedulerUpdateInPlace` 与新增窗口反例 `TestSchedulerUpdateNextRunWindow`；固定时钟注入 `scheduler.Options.Now`，生产代码零改动（`c4b6915` 仅测试文件 +64/−2）。

### 4.6 ssh-guard：表述 grep + cgroup RUN

| 检查 | 命令 | 退出码 | 结果 |
| --- | --- | ---: | --- |
| 失实串（仓内） | `grep -rn "四类故障注入" kore-plugin-ssh-guard --include='*.md' --include='*.go' --include='*.json'` | **1** | 零命中（exit 1 = 无匹配） |
| 失实串（kore 活文档） | `grep -rn "四类故障注入" docs README.md AGENTS.md --include='*.md'` | **1** | 零命中（历史 verify 报告保留原文，按验收口径豁免） |
| 「已升生产级」 | `grep -rn "已升生产级" kore-plugin-ssh-guard --include='*.md'` | **1** | 零命中（已改为「产品分级仍为基础级，`depth_level=production` 只是元数据轴」） |
| fault 套件 | `GOWORK=off go test -count=1 -v ./tests/fault/...` | **0** | RUN **37** / 顶层 PASS **20** / FAIL **0**；`ok … 2.605s` |
| cgroup 真实分支 | 同上（`TestCgroupLimitFault/real_pids_max`） | **0** | PASS；`real cgroup pids.max=1：非 0 退出 + 可读原因 · err=exit status 2 · stderr 首行="runtime: failed to create new OS thread…errno=11"` |
| cgroup 合成分支 | 同上（`synthetic_oom_kill`） | **0** | PASS，且用例内自述「合成桩…非真实 cgroup 限制」 |
| boundary 套件 | `go test -count=1 -v ./tests/boundary/...` | **0** | RUN **29**，exit 0 |

> 判定：**表述订正成立**；`depth_level=production` 与产品分级两轴口径在 README/CHANGELOG 已拆开。但 cgroup 真实面只有 `pids.max`（+ 合成 OOM），真实 `memory.max` OOM 未覆盖 → 仍计入合成债（见 §6.4），不得据此称「四类真实齐备」。

### 4.7 fault 审计矩阵（独立重算，不复用门禁输出）

按 `presets-check.sh` 的 `FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE` 同一规则，对索引 `depth_level=production` 的 23 仓逐仓重算文件名 + 测试名 + 内容关键词：

| 指标 | 结果 |
| --- | --- |
| production 声明仓 | **23** |
| 四类齐全 | **23/23**（唯一旧缺口 `dns` 的 cgroup 已补，`cgroup_test.go` 真限制 + SIGKILL） |
| 合成注入命中仓 | **20**（file / ssl / cron / ssh-guard / monitor / logs / runtime-php / runtime-node / runtime-python / db-mysql / db-postgres / redis / backup / firewall / waf / container / app-deploy / terminal / process / discover） |
| 未登记合成 | **0**；陈旧登记 **0** |
| 顶层 `func Test`（tests/fault 合计） | **260** |
| 18 产品仓矩阵更新 | R 8→**9**（dns cgroup 由 M 转 R）；H 7；S 56；M 1→**0**（72 格：9+7+56=72） |

- 真实度口径不变：`site` 4R（cgroup 为 ulimit 近似）、`db-postgres` 2R、`dns` 3R+1H；其余 15 产品仓仍以合成为主（这是 §6.3 的债，不是本轮新增）。
- 实跑面：23 仓 `go test ./tests/fault/...` 与 23 仓 `./tests/boundary/...` 均由门禁实跑 PASS（本报告另复跑 dns / echo / ssh-guard 三仓，见 §4.3/§4.6）。

## 5. 跨仓对账

### 5.1 本轮提交（04:22 后；kore 从 `0d73d55` 起算）

| 仓 | 分支 / HEAD | 本轮提交数 | 提交清单 |
| --- | --- | ---: | --- |
| `kore` | `main` / `d1e4162` | **11** | `c4b6915` sched-flake 测试修复；`8355f44` sched-flake 报告；`0ca162a` E_LIMIT 协议收口；`ae3f2c3` ssh-guard 审计；`9ef5a1b` proto-limit 报告；`09513b8` fault 覆盖审计；`4dd45fc` ssh-guard 文档订正；`e4bfcb2` presets-check 判据②；`ab831a1`/`5f6a2b1` fault-gate 报告补丁；`d1e4162` dns/echo 验收报告 |
| `kore-plugin-dns` | `develop` / `1a0aa7b` | **2** | `977cfd4` UDS 短路径修复；`1a0aa7b` 真实 cgroup v2 内存超限用例 |
| `kore-plugin-echo` | `main` / `cf5a2ca` | **1** | `cf5a2ca` 磁盘满 + 真实 cgroup v2 用例 |
| `kore-plugin-ssh-guard` | `develop` / `1555bd8` | **1** | `1555bd8` 订正失实表述 + cgroup 用例 |
| `kore-plugins` / `waf` / `site` | — | **0** | 最后提交分别在 02:42 / 03:15 / 02:26，均早于本轮起点 |
| 其余 19 个插件仓 | — | **0** | 工作树全干净 |

### 5.2 未推送与工作树（origin 跟踪引用口径）

| 仓 | HEAD | 未推送 | 工作树 |
| --- | --- | ---: | --- |
| `kore` | `d1e4162`（main） | **168**（develop 320） | 43 untracked / 0 tracked |
| `kore-plugins` | `eae9c9f`（main） | **9** | 2 untracked（`dist/`、`.tmp-validate-out.txt`） |
| `kore-plugin-waf` | `34e1099`（develop） | **18** | 干净 |
| `kore-plugin-site` | `f324352`（develop） | **7** | 干净 |
| `kore-plugin-dns` | `1a0aa7b`（develop） | **4** | 干净 |
| `kore-plugin-echo` | `cf5a2ca`（main） | **5** | 干净 |
| `kore-plugin-ssh-guard` | `1555bd8`（develop） | **8** | 干净 |
| 其它 19 个插件仓 | 见 §5.1 | 1–4 不等 | 全部干净（0 改动） |

### 5.3 tag / release 现状（origin 实测）

| 目标版本 | 本地 tag 最高 | origin tag 最高 | 目标 tag 是否存在 | release URL |
| --- | --- | --- | --- | --- |
| kore `v0.1.15` | `v0.1.13` | `v0.1.13` | **否**（`v0.1.14` 也无） | GitHub / Gitea 均 **404** |
| waf `v0.9.0` | `v0.6.0` | `v0.6.0` | **否**（`v0.8.x` 亦无） | GitHub **404** |
| site `v0.10.2` | `v0.9.0` | `v0.9.0` | **否**（`v0.10.x` 全无） | GitHub / Gitea 均 **404** |
| dns `v0.5.4` | `v0.5.3` | `v0.5.3` | **否** | GitHub **404** |
| echo `v0.1.7` | `v0.1.7` | `v0.1.7` | 是 | — |
| ssh-guard `v0.6.0` | `v0.5.3` | `v0.5.3` | **否** | 未探测 |

> `git ls-remote --tags origin` 与 `curl -o /dev/null -w '%{http_code}'` 均为本轮实测；404 = 目标 tag 的 release 页不存在。

## 6. 未闭环项（逐项对账）

### 6.1 P1 · 发布链未闭环（与 Round 9 同一项，未推进）

- 三 tag 缺失：kore `v0.1.15`、waf `v0.9.0`、site `v0.10.2`；origin 最高分别 `v0.1.13` / `v0.6.0` / `v0.9.0`。
- 三 release 404：`github.com/kore-pl/kore/releases/tag/v0.1.15`、`gitea.iouf.cn/kore-pl/kore/releases/tag/v0.1.15`、`github.com/kore-pl/kore-plugin-waf/releases/tag/v0.9.0`、`github.com/kore-pl/kore-plugin-site/releases/tag/v0.10.2`（+ Gitea site 同名）。
- 四仓未推：kore **168**、kore-plugins **9**、waf **18**、site **7**；本轮新增的 dns（4）/ echo（5）/ ssh-guard（8）也未推送。
- 影响：`RELEASE-NOTES-0.1.15.md` 的发布顺序（内核 → site → waf → 索引）无法成立——索引已收录 site 0.10.2 / waf 0.9.0，但 release 资产不存在，商店 `download_url` 会指向 404。
- 本轮**未**做任何 tag / push / release（不在 verifier 授权内），只取证。

### 6.2 P2 · 单请求内存峰值残余风险（task-94 只提示不硬拦）

- `docs/CORE.md:66/332`：64 MiB cgroup 下 8 MiB 顶格 `/invoke` 实测峰值约 **62–64 MiB（≈100%）**，未给内核与插件留余量；建议 `memory.max ≥128 MiB`、或调低 `KORE_INVOKE_BUDGET`（如 12 MiB）、或分片。
- 本卡未在 128 MiB cgroup 重跑 8 MiB 顶格 E2E；预算公式 / 2 倍计价未改，只加启动日志 `memory_hint` 与 `/-/healthz` 的 `memory_advice`。
- 判据：`make check` / 单测全绿，但「64 MiB 是受支持运行点」仍**不成立**（降级口径写在文档，不是运行时硬拦）。

### 6.3 P2 · 20 条合成故障债（v1.1 期限）

- 20 仓登记在 `scripts/fault-synthetic-pending.txt`，期限统一 `v1.1`；本轮 dns / echo 已把缺类补成真实 cgroup（dns 另补磁盘旁证），但 18 产品仓中仍有 15 仓以 `NewFaultError(kind)` / `InjectFault` 合成为主（`site` 4R、`db-postgres` 2R、`dns` 3R+1H，其余合成/旁证）。
- 判据未放宽：新增合成未登记 → FAIL；缺类 → FAIL；实跑红 → FAIL。债由清单显式化，不是「已通过真实故障注入」。
- v1.1 前需逐仓补真实注入并删行；否则下一轮门禁会把「期限到期」暴露为 WARN 甚至 FAIL（取决于后续裁决）。

### 6.4 P2 · G14（PARITY-GAP 差距编号）真写宿主未执行

- 口径：`docs/PARITY-GAP.md:88` 的 **G14**（ssh-guard 真写宿主 `/etc/ssh` + reload 待授权），**不是** `QUALITY-GATES.md` 的 G14（空闲行为）。
- 现状：`apply-hardening` / `rollback-hardening` 只有隔离容器验收（C12），真机 `/etc/ssh` 写 + `sshd` reload **未执行**；等用户授权。
- 叠加 cgroup 真实面只有 `pids.max` + 合成 OOM（真实 `memory.max` 未覆盖），ssh-guard 产品分级维持**基础级**，产品名录维持 **18 生产级 / 2 基础级**（ssh-guard / integrity）；`depth_level=production` 只是元数据轴。

### 6.5 P2 · SDK `v0.5.0` tag 未裁决

- `pkg/pluginapi` 最新 tag 为 `v0.4.0`；自 `v0.4.0` 起导出面已有新增：`E_LIMIT`（`errors.go`）、WAF P1 三策略三校验器 + `ValidateNginxVHostV2Fragment`（`c37f319`）、`nginx.waf.v1` 类目（`c8d6df2`）、`MaxRootActions=20`（`c7da730`，`pluginapitest/infocheck.go:51`）。
- `docs/RELEASE-NOTES-0.1.15.md` §4.7 明写「应由发版人裁决是否补 `pkg/pluginapi/v0.5.0`，并完成干净目录消费验证；本轮不代打」——仍**未裁决**，插件若要用新导出面只能钉 `v0.4.0` 之后不存在的 tag。

### 6.6 P2 · ssl `KORE_FAULT` 生产可达（审计 P2 残留，未在本轮写域）

- `kore-plugin-ssl/config.go:60 fault: os.Getenv("KORE_FAULT")`；`internal/certs/service.go:9` 自述「Fault 只由运行期 KORE_FAULT 注入」。
- 风险：生产进程环境若被注入 `KORE_FAULT`，故障注入路径可达；建议 build tag 隔离或启动期拒绝非空并告警（task-97 审计 P2，本轮未改）。

### 6.7 P3 · 文档 / 清单卫生

- `kore-plugin-dns/Makefile:101` 仍写「故障注入：kill / 握手超时 / 状态目录不可写 / 依赖缺失降级（四类）」——与 `PLUGIN-CATALOG §6.1` 的四类定义不同，属第二套口径。
- `kore-plugin-db-postgres/tests/fault/fault_test.go:1`、`kore-plugin-dns/tests/fault/fault_test.go:1` 包注释仍写「基础级…两类」，与已补的四类 / production 声明不符（注释陈旧，不影响门禁）。
- `usability-check` 报 4 条「清单条目已不再违规，请从 usability-pending.txt 移除」（runtime-node / runtime-php / runtime-python / ssh-guard）——存量清单卫生，WARN 级。

### 6.8 P3 · 工作区未跟踪文件

- kore：**43** 项（26 个 `dist/*.tar.gz(.sha256)` + 17 个 `.agents/verify/*.md` 等），延续 Round 9，非本轮写域；`.tmp/` 为 `.gitignore` 既有目录。
- kore-plugins：2 项（`dist/`、`.tmp-validate-out.txt`）。
- 无已跟踪改动、无暂存内容；本轮 verifier 只新增并提交 `round10-final-gate.md` 一个文件。

## 7. P0 / P1 / P2 汇总

| 级别 | 条目 | 证据 | 建议 |
| --- | --- | --- | --- |
| **P0** | 无 | 21 段 + 9 门禁 + 回归全绿；无越权 / 无数据损坏 / 无红线命中 | — |
| **P1** | 发布链未闭环 | §5.3 / §6.1（tag 缺失、release 404、四仓未推） | 按 `RELEASE-NOTES-0.1.15` §4 顺序执行：内核 tag → site 0.10.2 → waf 0.9.0 → 索引收口 → 三端 release；由发版人执行，verifier 只复验资产与 sha |
| **P2** | 64 MiB 下单请求峰值 ≈100% | §6.2 | 运行点下限 ≥128 MiB 或调低 `KORE_INVOKE_BUDGET`；发布说明保持「64 MiB 非受支持运行点」 |
| **P2** | 20 条合成故障债 | §4.2 / §6.3 | v1.1 前逐仓补真实注入并删行；对外文案不得写「真实四类已通过」 |
| **P2** | G14 真写宿主未执行 | `docs/PARITY-GAP.md:88`；§6.4 | 等用户授权后跑一次真机 `/etc/ssh` + reload，再议 ssh-guard 产品分级 |
| **P2** | cgroup 真实面仅 `pids.max` + 合成 OOM | §4.6 | 若要升产品级，需补真实 `memory.max` OOM（合成桩不能替代） |
| **P2** | SDK `v0.5.0` 未裁决 | §6.5 | 发版人裁决并做干净目录 `go get` 消费验证 |
| **P2** | ssl `KORE_FAULT` 生产可达 | §6.6 | build tag 隔离或启动期拒绝非空 + 告警 |
| **P3** | dns Makefile 自定义四类 / 包注释陈旧 / usability 陈旧条目 / 未跟踪文件 | §6.7 / §6.8 | 下轮文档同步时顺手清；不阻断 |

## 8. 诚实边界

1. **段级退出码不可得**：`make check` 是单进程聚合，没有逐段独立退出码；本报告以每段 `[FAIL]` 零命中 + 聚合 exit 0 判定 21/21。未对 `make check` 做第二次冷/热对照跑。
2. **只跑一次 official run**：`make check` 仅执行 1 次（332s），未重复采样；9 门禁中 `presets-check` 单独复跑 1 次（49s）与门禁内（67s）耗时差异来自缓存状态，非结果差异。
3. **未触碰运行态**：8787 上的 kored 为 15h 前旧二进制，`/-/healthz` 仍只回 `{"status":"ok"}`；本卡按 G-29 未重启、未改主配置、未动 `.kore-local-*`。healthz 新字段由 httptest 用例与隔离实例证明，不是 live 实测。
4. **未在 128 MiB cgroup 重跑 8 MiB 顶格 E2E**：内存峰值沿用 task-89 的 99–100% 结论与 task-94 的文档建议；本轮只验证「提示字段 + 413/411 契约」。
5. **cgroup 真实性依赖宿主**：dns / echo / ssh-guard 的真实 cgroup 用例依赖 systemd 用户委托；本机实跑生效（`memory.max` / `pids.max` 回读、SIGKILL / 可读 runtime 错误），换环境不可用时会显式 Skip——不能把「本机 PASS」外推为「所有 CI 都真实跑」。
6. **release 404 是 HTTP 探测**：只探了 release 页面状态码，未逐端核对 release 资产内容、sha 与 `download_url` 可下载性（资产本就不存在，谈不上内容核对）。
7. **跨仓只读**：本轮未对任何插件仓做写操作；dns / echo / ssh-guard 的 fault 套件只执行不改动；20 条合成债清单只校验不增删。
8. **未改评分资产**：未修改 tests / evals / 评分脚本 / 判据 / hidden case；`scripts/presets-check.sh` 判据块（`e4bfcb2`）本轮零 diff。
9. **单请求全链路未压测**：本轮未做并发 / 吞吐压测；`make check` 的 race 与单测只证明功能与并发安全，不证明生产容量。
10. **报告只提交本文件**：提交用精确路径 + `[agent:final-gate-r10]` 前缀，未 push、未 amend、未 `git add .`；工作区其余 43 项未跟踪文件保持原状。
