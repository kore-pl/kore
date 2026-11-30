# Round 11 最终门禁 · 独立验收报告（task-106 / final-gate-r11）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: final-gate-r11（verifier，task-106）· 更新: 2026-12-01 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · 起止 HEAD `c589e4d8f998f166bbf60bb5bcbb7ef121328c61`（`make check` 前后未变）· 不 push / 不 amend / 不 `git add .`
> 依据: `AGENTS.md`（本仓 AGENTS.md 无 §0 章节，DoD 以用户级 `AGENTS.md` §0 与本卡「只认命令 + 退出码」为准）+ 本轮 4 份报告（`invoke-mem11.md` / `waf-real-faults.md` / `no-fault-env.md` / `journal-flake.md`，只作对照、不替代复跑）
> 执行契约: 独立复跑；不修改 tests / evals / 评分资产（fault 套件只读取并执行）；E2E 夹具全在 `.tmp/r11final`（gitignored，验收后删除）；只提交本文件。

## 0. 总评

**代码面 PASS（独立复跑）**：`make check` **21/21 段、exit 0**，墙钟 **331s**（`GOCACHE=/tmp/gocache-r11final GOTMPDIR=/tmp/gotmp-r11final`）；全段零 `[FAIL]`，末行 `[OK] 门禁全部通过`。独立门禁 **9 条 + 7 个 `--self-test`（16 次调用）全部 exit 0**。回归复跑：invoke 预算 11 个用例 PASS（公式 12 行边界 + 64M/128M 边界 + 并发 413），httpapi `-race` **56s / 零 DATA RACE**；64 MiB cgroup E2E **连跑 2 次**均 8 MiB→413、2×4 MiB→1×200+1×413、4 MiB 串行→200、`oom_kill=0`、healthz 200；waf 默认 3 例 `[SKIP]` 且 exit 0、`KORE_REAL_FAULT=1` 三例真实执行 PASS；`KORE_FAULT` 代码/README/测试命中 **0**；logs `TestJournalSource` 连跑 **5/5 PASS**；`presets-check` **8 pass / 20 warn / 0 fail**，pending 清单 20 条格式全合法。

**但发布面仍不可签收**：kore `v0.1.15`（`v0.1.14` 亦无）、waf `v0.9.0`、site `v0.10.2`、dns `v0.5.4`、ssh-guard `v0.6.0` 的 tag 在 origin 上**均不存在**；对应 release 页面与索引 `download_url` 实测 **404**；kore 本地 `main` 未推送 **176** 条、kore-plugins **9**、waf **19**、site **7**。该 P1 与 Round 10 同一项，**未闭环**。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：5 个目标 tag 缺失 + release/download_url 404 + 多仓未推（§6.1） |
| P2 | 7 | waf timeout 仍合成（§6.2）；19 条合成故障债 + waf 部分真实（§6.3）；G14 ssh-guard 真写宿主未执行（§6.4）；logs 生产全量扫描超时风险（§6.5）；SDK `pkg/pluginapi/v0.5.0` 未裁决（§6.6）；B1 文档仍写「没有真实 SIGKILL/ENOSPC/cgroup」与 d06998b 事实矛盾（§6.7，本轮新发现）；64 MiB 运行点残余（4 MiB body 峰值 79–83%，6 MiB 未 E2E 复测，§6.8） |
| P3 | 3 | 工作区未跟踪文件（kore 43 / kore-plugins 2）；usability-pending 4 条陈旧；既有 WARN（docs 行数 11 / case URL owner 2 / 首屏漂移） |
| 本轮已复核闭环 | 4 | /invoke 低内存预算（7ef130b）；waf 三类真实注入（d06998b）；logs/ssl 生产不读 `KORE_FAULT`（f4b6d35/71313b4）；journal 搜索 flake（9c67bbd） |

**一句话结论**：代码与门禁面可签收（21 段 + 9 门禁 + 回归全绿、零 P0）；发布链仍是空白——tag 未打、提交未推、release/download_url 404，**不能对外宣称 Round 11 已发布**。

### 本轮 4 份报告的独立复核

| 报告 | 报告核心结论 | 本轮独立复核（命令 + 结果） |
| --- | --- | --- |
| `invoke-mem11.md`（task-102，7ef130b） | 公式 `min(env, clamp(memory.max/5,4–16 MiB))`；64M→12.8 MiB；8 MiB 读前 413；2×4 MiB 1×200+1×413；oom_kill=0 | `go test -run '…InvokeBudget…'` 11 PASS / 0 FAIL；64M E2E 连跑 2 次全项成立（§4.1/4.2） |
| `waf-real-faults.md`（task-103，d06998b） | kill/disk/cgroup 三类真实、timeout 仍合成；默认 skip、`KORE_REAL_FAULT=1` 真跑 | 默认 3 SKIP exit 0；`KORE_REAL_FAULT=1` 3 PASS exit 0（§4.3） |
| `no-fault-env.md`（task-104，f4b6d35/141330c + ssl 71313b4/52f5280） | 生产路径不再读 `KORE_FAULT`，仅测试构造注入 | `Getenv("KORE_FAULT")` 0 命中（rc=1）、`*.go` 0 命中（rc=1）；仅 3 处历史 CHANGELOG（§4.4） |
| `journal-flake.md`（task-105，9c67bbd） | 测试侧注入 `--since` 窗口，连跑 5 次全 PASS；生产默认不变 | `TestJournalSource` 连跑 5/5 PASS（0.048–0.071s），§4.5 |

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gocache-r11final /tmp/gotmp-r11final && GOCACHE=/tmp/gocache-r11final GOTMPDIR=/tmp/gotmp-r11final make check`（cwd=`kore`；`T+NNNs` 计时日志落 `.tmp/r11final/make-check.log`） |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`；段内 `[FAIL]` 零命中） |
| 耗时 | **331s** 墙钟（`T+000s` → `T+331s`；2026-12-01 05:47:00 – 05:52:31 +08） |
| 起始 HEAD | `c589e4d8f998f166bbf60bb5bcbb7ef121328c61` |
| 结束 HEAD | `c589e4d8f998f166bbf60bb5bcbb7ef121328c61`（未变） |
| 工具链 | `go version go1.26.8 linux/amd64`；`nproc=24`；systemd 用户 scope / cgroup v2 可用 |
| 工作树前后 | 前/后均 **0 个已跟踪改动、0 个暂存**；`43` 个 untracked（26 个 `dist/` + 17 个 `.agents/verify/*` 等，非本卡写域，未触碰） |

> **口径说明**：`make check` 在单条 shell 里顺序执行 21 段，**不逐段输出独立退出码**；段级结果由段内 `[FAIL]` 标记与聚合 `fail` 标志承载。本轮全段零 `[FAIL]` 且终态 exit 0，故 21/21 段均通过；下表耗时由日志 `T+NNNs` 相邻 `[RUN ]` 差分（±1s）。

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；144 份文档 / 1717 条相对链接全部可达；11 份行数越界 WARN（既有） | 12s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过`；第三方依赖 **2/3**（bbolt、yaml.v3）；同仓 module `pkg/pluginapi` `replace => ./`；`dep-check: 2 pass, 0 fail` | <1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 **211** 个可执行 `.go`）；业务域/动作词 0 命中 | <1s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule） | <1s | 通过 |
| **5** | **canonical-check** | **`15 pass, 0 warn, 0 fail`；规则 6 复跑 copy-consistency `23 pass, 0 warn, 0 skip, 0 fail`；安装器 5 文件扫描完成** | **<1s** | **通过** |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | <1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留分支 | <1s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT LICENSE / 根文档 / CI / 无占位符） | 2s | 通过 |
| **9** | **case-check** | **`27 pass, 1 warn, 0 fail`；1 WARN = 2 个 URL owner 段含大写（既有，不阻断）** | **43s** | **通过** |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **91092 B / 307200 B**；i18n 增量 2941 / 3072；无 map/.vite/字体；`[WARN] 首屏体积漂移`（91092 > 90000 既有 WARN，非阻断） | <1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 状态文件 0600 / 账本回滚全过；系统路径零新增 | 10s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则片段 WARN） | <1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail`（24 插件 + kore-plugins） | 3s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`；DIST **239 一致 / 0 缺件 / 27 索引未收录跳过**；无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT`** | **1s** | **通过** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`；depth 不一致 **0**；production 声明 **23 条**；判据② 实跑 **PASS 23 / 0**（32.6s）、判据① 实跑 **PASS 23 / 0**（34.1s）；20 WARN 全为已登记合成债** | **67s** | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过（**17527ms**） | 17s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑全部通过** | 84s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，81s，零 DATA RACE）` | 81s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与 Round 10 基线一致；4 条「清单条目已不再违规」提示） | 10s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1s | 通过 |

**汇总：21/21 段通过，`make check` exit 0；段耗时合计 ≈331s，与墙钟一致。**

### 2.1 重点段 5 / 9 / 14 / 15 展开

| 重点段 | 独立判读 |
| --- | --- |
| **5 canonical-check** | 15 条规则 0 warn 0 fail；规则 6（README / 商店首屏 / 安装器三处文案）由 `copy-consistency-check` 复跑：干净副本 exit 0，23 pass；本轮 4 份报告与代码提交未引入旧预算 `memory.max/4`、旧字段等漂移 |
| **9 case-check** | 27 pass / 1 warn / 0 fail；WARN 为文档中 2 个 URL 的 owner 段含大写（既有，clone 命令误导级）；插件 `info.json.id` 全部合法、目录名一致 |
| **14 store-check** | 24 pass / 0 fail / 0 warn；DIST 检查按 dist 文件计 **239 一致 / 0 缺件 / 27 索引未收录跳过**；无 `DIST_SHA_DIFF`（本地 dist sha 与索引账本一致）、无 `DOC_VERSION_DRIFT`（README/CONTRIBUTING 全文版本引用一致） |
| **15 presets-check** | 8 pass / 20 warn / 0 fail；8 个预设 id/区间全部可解析、常驻 ≤1 个 = 8 MiB（红线 48 / 目标 24）、包体积达标；depth_level 不一致 **0**（已知待裁决 0）；23 条 production 声明四类硬检查 + 合成登记 + 实跑全过；20 条 WARN 全部是「已登记合成债（期限 v1.1）」，不是放行 |

## 3. 独立门禁 9 条（16 次调用，逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r11final GOTMPDIR=/tmp/gotmp-r11final`。9 条主门禁 + 7 个 `--self-test`；全部 **exit 0**。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；1717 链接可达 |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `5 pass, 0 fail`（本仓/子目录链接、文件名含 kore-plugin 不误判） |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配 / 5 WARN`（正则片段，非凭据） |
| 2s | secret-check 自测 | `bash scripts/secret-check.sh --self-test` | **0** | `6 pass, 0 fail`（正则片段 / 元字符赋值 / 占位正反例） |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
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

> 调用耗时：docs 11s / secret 0s / canonical 0s / copycons 0s / store 0s / oss 2s / case 43s / presets 50s / market 0s / 自测均 0–1s；逐条 rc 均为 0（`.tmp/r11final/gates.tsv`，随临时目录删除）。

## 4. 回归复跑

### 4.1 invoke 预算公式边界 / 8 MiB@64M 413 / `-race`

| 检查 | 命令 | 退出码 | 结果 |
| --- | --- | ---: | --- |
| 预算用例（11 个） | `go test -count=1 -v -run 'TestResolveInvokeBudgetFormula\|TestInvokeBudget64MiBBoundary\|TestInvokeBudget128MiBBoundary\|TestInvokeBudget64MiBTwoConcurrent4MiB\|TestHealthzExposesInvokeMemoryHint\|TestNewInvokeBudgetLogsEffectiveSource\|TestInvokeMemoryHint\|TestELimitContract\|TestInvokeBudget413DoesNotReadBody\|TestInvokeMissingContentLength411\|TestInvokeOverProtocolLimit413' ./internal/core/httpapi/` | **0** | `--- PASS` **11** / `--- FAIL` **0**；2s |
| 公式边界 | 同上 `TestResolveInvokeBudgetFormula` | **0** | 12 行：无 cgroup→16 MiB、8/16 MiB→4 MiB 下限、32 MiB→6.4 MiB、64 MiB→12.8 MiB、80/128 MiB→16 MiB 上限、env 只降不升（64M+env=4M→4 MiB、64M+env=32M→12.8 MiB、无 cgroup+env=32M→16 MiB） |
| 8 MiB@64M 413（单测） | 同上 `TestInvokeBudget64MiBBoundary` | **0** | 8 MiB→413（读 body 0 字节、不转发）、4/6 MiB→200、7 MiB→413 |
| 128M 对照（单测） | 同上 `TestInvokeBudget128MiBBoundary` | **0** | 8 MiB body→200（计价 16 MiB 恰好准入），后端调用 1 次、在途归零 |
| httpapi `-race` | `go test -race -count=1 ./internal/core/httpapi/` | **0** | **56s**，`ok … 55.828s`，`WARNING: DATA RACE` **0** |

### 4.2 64 MiB cgroup E2E（隔离实例 `127.0.0.1:18977`，连跑 2 次）

- 二进制：当前 HEAD `c589e4d` 构建（`CGO_ENABLED=0 go build -trimpath -buildvcs=false`），exit 0；echo `0.1.7` 离线 `kored install`（sha256 `1d6478fb…` 与 `kore-plugin-echo/dist` 及索引一致），exit 0；
- cgroup：`systemd-run --user --scope --collect -p MemoryMax=64M -p MemorySwapMax=0 --unit=kore-r11final-e2e`；`memory.max=67108864`、`memory.swap.max=0`；
- 启动日志：`budget_bytes=13421772`、`budget_source="cgroup(memory.max=64 MiB/5=12.8 MiB)"`、`charge_factor=2`、`memory_limit_bytes=67108864`；
- healthz：`invoke_budget="12.8 MiB"`、`invoke_budget_source="cgroup(memory.max=64 MiB/5=12.8 MiB)"`、`memory_limit="64 MiB"`（前后各一次均 200）。

| 请求 | 第 1 次 | 第 2 次 | 判定 |
| --- | --- | --- | --- |
| 单 8 MiB（8,388,608 B，恰为协议上限） | **413** `E_LIMIT` / 13ms | **413** `E_LIMIT` / 17ms | 读前拒绝；文案含「生效预算 12.8 MiB、本次需 16 MiB、cgroup memory.max=64 MiB」与三条调法；与公式一致 |
| 2 并发 ×4 MiB | **1×200 + 1×413** | **1×200 + 1×413** | 413 方为 `E_LIMIT`；200 方回显 4 MiB params |
| 并发后串行 4 MiB | **200** | **200** | 预算已释放（未泄漏） |
| cgroup `memory.events` | `oom 0` / **`oom_kill 0`** / `oom_group_kill 0` | 同左 | 未发生 OOM kill |
| cgroup `memory.peak` | 50,663,424（48.3 MiB，75.5%） | 52,871,168（50.4 MiB，78.8%） | 在 64 MiB 内的受控水位 |
| scope 状态 | `ActiveState=active`、`Result=success` | 同左 | 未崩溃 |
| 进程存活 | `cgroup.procs` 2 个 pid 均 `kill -0` 成功 | 同左（kored + echo 子进程） | 存活（scope 单元无 MainPID，以 cgroup.procs 为准） |
| healthz after | **200** | **200** | 服务仍健康 |

> 判定：**8 MiB 读前 413 + 2×4 MiB 1×200/1×413 + 4 MiB 释放后 200 + oom_kill=0 + 进程存活 + healthz 200** 六项两次均成立；与 task-89 修复前「2 并发大请求 → oom-kill」形成对照。

### 4.3 waf 真故障：默认 skip 与 `KORE_REAL_FAULT=1` 真跑

环境：`GOWORK=off GOCACHE=/tmp/gocache-r11final GOTMPDIR=/tmp/gotmp-r11final`；cwd=`kore-plugin-waf`。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（无门控） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | `TestRealCgroupOOMRollback` / `TestRealENOSPCWriteRollback` / `TestRealKill9NginxTestRollback` 三例 `[SKIP] … 只有 KORE_REAL_FAULT=1 才运行真实故障用例`；`ok … 0.004s`；**skip 不冒充通过** |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v -run 'TestReal' ./tests/fault/...` | **0** | **3 PASS / 0 FAIL**，`ok … 0.083s`：① `signal: killed`（真实子进程 pid=1859862，`nginx -t` 调用 2 次）；② `write /dev/full: no space left on device`（`errors.Is(err, ENOSPC)=true`）；③ `终止信号=killed memory.max=33554432 memory.swap.max=0`（真实 `systemd-run` scope OOM） |

> 「三类真实」只覆盖 kill / 磁盘满 / cgroup；`timeout_test.go:11` 仍是 `assertFault(t, wafop.FaultTimeout, …)` 合成映射（§6.2），不能用本表把四类说成全部真实。

### 4.4 `KORE_FAULT` grep（logs + ssl 两仓）

| 检查 | 命令 | 退出码 / 结果 |
| --- | --- | --- |
| 生产读取点 | `grep -rn 'Getenv("KORE_FAULT")' kore-plugin-logs kore-plugin-ssl --exclude-dir=.git --exclude-dir=bin --exclude-dir=dist` | **rc=1（零命中）** |
| 生产 `.go` 文件 | `grep -rn 'KORE_FAULT' … --include='*.go' …` | **rc=1（零命中）** |
| 全部字符串 | `grep -rn 'KORE_FAULT' …` | 仅 **3 处历史文档**：两仓 `CHANGELOG.md:7` 自述本次删除、ssl `CHANGELOG.md:410` 为 0.2.0 历史条目（按 Keep a Changelog 不改写） |

> 判定：代码/README/测试中 `KORE_FAULT` 命中 = 0；生产 env 入口已下线，`config.fault` / `certs.Options.Fault` 仅测试构造注入（no-fault-env 报告结论独立复现）。

### 4.5 logs `TestJournalSource` 连跑 5 次

命令（每次独立 `-count=1`，cwd=`kore-plugin-logs`）：
`GOWORK=off GOCACHE=/tmp/gocache-r11final GOTMPDIR=/tmp/gotmp-r11final go test -count=1 -run '^TestJournalSource$' -v ./internal/logic`

| 轮次 | 退出码 | 用例耗时 | `ok` 行 |
| ---: | ---: | ---: | --- |
| 1 | **0** | 0.05s | `ok … 0.050s` |
| 2 | **0** | 0.06s | `ok … 0.057s` |
| 3 | **0** | 0.05s | `ok … 0.051s` |
| 4 | **0** | 0.07s | `ok … 0.071s` |
| 5 | **0** | 0.05s | `ok … 0.048s` |

> 5/5 PASS，墙钟 139–171ms/次；修复前 15.02s 超时未复现。注意：修的是**测试侧**窗口注入，生产默认仍无 `--since`（§6.5）。

### 4.6 `presets-check` 8/20/0 与 pending 20 条格式

| 检查 | 结果 |
| --- | --- |
| `bash scripts/presets-check.sh` | **exit 0**；`8 pass, 20 warn, 0 fail`（50s）；`[FAIL]` 行 **0**；20 条 `[WARN]` 全为「合成故障已登记（期限 v1.1）」逐仓提示 |
| 判据② 实跑 | 23 仓 `go test ./tests/fault/...` **PASS 23 / 不通过 0**（32.6s） |
| 判据① 实跑 | 23 仓 `go test ./tests/boundary/...` **PASS 23 / 不通过 0**（34.1s） |
| depth_level | 24 个已收录插件 · 不一致 **0**（已知待裁决 0 / 新增 0） |
| pending 条目数 | **20**（`scripts/fault-synthetic-pending.txt`，非注释行） |
| 字段格式 | **20/20 合法**：`id\|登记日期\|期限\|理由` 四段；id 唯一且匹配 `^[a-z][a-z0-9-]*$`；日期均 `2026-12-01`；期限均 `v1.1`；理由非空且不含 `\|`；无重复 id |
| 登记 ↔ 实际 | 20 条 id 均在索引 `depth_level=production`；未登记合成 **0**；陈旧（已无合成命中）**0** |
| 覆盖关系 | production 23 条 = pending 20 + `echo` / `site` / `dns`（无合成命中，不进清单） |

> 口径澄清：任务卡写「19 条合成债」，实测清单 **20 条**；其中 `waf` 1 条已转 3 类真实（timeout 与四方法合成保留，单列 §6.2），**其余 19 条即任务卡所指合成债**，与清单逐行可对上（20 − waf = 19）。

## 5. 跨仓对账

### 5.1 本轮提交（kore 自 `1bc1a9d`（Round 10 报告）起算；插件仓按 2026-12-01 05:28 后）

| 仓 | 分支 / HEAD | 本轮提交数 | 提交清单 |
| --- | --- | ---: | --- |
| `kore` | `main` / `c589e4d` | **7** | `55dd5e5` no-fault-env 报告；`0a80071` waf 合成登记更新；`7ef130b` /invoke 低内存预算（task-102）；`c3de164` waf 三类真实注入报告；`a14d0e4` 报告 sha 补记；`9ee3aa1` invoke 64M E2E 报告；`c589e4d` journal flake 报告 |
| `kore-plugin-waf` | `develop` / `d06998b` | **1** | `d06998b` 三类真实故障注入（SIGKILL/ENOSPC/cgroup，`KORE_REAL_FAULT` 门控，task-103） |
| `kore-plugin-logs` | `develop` / `9c67bbd` | **3** | `f4b6d35` 生产不读 `KORE_FAULT`；`141330c` 注释收口；`9c67bbd` journal 测试 since 窗口 |
| `kore-plugin-ssl` | `develop` / `52f5280` | **2** | `71313b4` 生产不读 `KORE_FAULT`；`52f5280` 注释收口 |
| `kore-plugins` | `main` / `eae9c9f` | **0** | 最后提交 `eae9c9f`（02:42 收录 waf 0.9.0 + site 0.10.2 并重签） |
| `kore-plugin-site` | `develop` / `f324352` | **0** | 最后提交 02:26 |
| `kore-plugin-dns` | `develop` / `1a0aa7b` | **0** | 最后提交 05:12（本轮起点前） |
| `kore-plugin-echo` | `main` / `cf5a2ca` | **0** | 最后提交 05:12 |
| `kore-plugin-ssh-guard` | `develop` / `1555bd8` | **0** | 最后提交 04:41 |
| 其余 17 个插件仓 | 各自分支 | **0** | 工作树全干净，最后提交均早于本轮 |

### 5.2 未推送与工作树（`origin/<branch>` 跟踪引用口径）

| 仓 | HEAD | 未推送 | 工作树 |
| --- | --- | ---: | --- |
| `kore` | `c589e4d`（main） | **176**（develop 3） | 43 untracked / 0 tracked |
| `kore-plugins` | `eae9c9f`（main） | **9** | 2 untracked（`dist/`、`.tmp-validate-out.txt`） |
| `kore-plugin-waf` | `d06998b`（develop） | **19** | 干净 |
| `kore-plugin-site` | `f324352`（develop） | **7** | 干净 |
| `kore-plugin-logs` | `9c67bbd`（develop） | **5** | 干净 |
| `kore-plugin-ssl` | `52f5280`（develop） | **3** | 干净 |
| `kore-plugin-dns` | `1a0aa7b`（develop） | **4** | 干净 |
| `kore-plugin-echo` | `cf5a2ca`（main） | **5** | 干净 |
| `kore-plugin-ssh-guard` | `1555bd8`（develop） | **8** | 干净 |
| 其余 17 个插件仓 | 见 §5.1 | 1–4 不等 | 全部干净 |

### 5.3 tag / release 现状（origin `ls-remote` + HTTP 实测）

| 目标版本 | 本地 tag 最高 | origin tag 最高 | 目标 tag | release 页面 | 索引 `download_url` |
| --- | --- | --- | --- | --- | --- |
| kore `v0.1.15`（含 `v0.1.14`） | `v0.1.13` | `v0.1.13` | **缺失** | Gitea / GitHub **404** | — |
| waf `v0.9.0` | `v0.6.0` | `v0.6.0` | **缺失** | GitHub **404** | **404** |
| site `v0.10.2` | `v0.9.0` | `v0.9.0` | **缺失** | Gitea / GitHub **404** | **404** |
| dns `v0.5.4` | `v0.5.3` | `v0.5.3` | **缺失** | 未探测 | **404** |
| ssh-guard `v0.6.0` | `v0.5.3` | `v0.5.3` | **缺失** | 未探测 | **404** |
| logs `v0.5.5` / ssl `v0.8.1` / echo `v0.1.7` | 同 origin | 同左 | 已存在 | — | — |

### 5.4 索引 ↔ release 错位

`kore-plugins/index/plugins.json` 已收录 site 0.10.2 / waf 0.9.0 / dns 0.5.4 / ssh-guard 0.6.0 的 sha256 与 `download_url`，但上述 release 资产全部 404——商店安装/更新链路会指向不存在的包。索引本身通过 `market-check`（逐字节一致）与 `presets-check`（版本可解析），**门禁看不到「资产未发布」**，故只能由发布链核对暴露。

## 6. 未闭环项（逐项对账）

### 6.1 P1 · 发布链未闭环（与 Round 10 同一项，未推进）

- 5 个目标 tag 缺失：kore `v0.1.15`（`v0.1.14` 亦无）、waf `v0.9.0`、site `v0.10.2`、dns `v0.5.4`、ssh-guard `v0.6.0`；origin 最高分别 `v0.1.13` / `v0.6.0` / `v0.9.0` / `v0.5.3` / `v0.5.3`。
- release 页面 404：kore v0.1.15（Gitea + GitHub）、waf v0.9.0、site v0.10.2（Gitea + GitHub）；索引 `download_url` 对 waf/site/dns/ssh-guard 四包实测 **404**。
- 未推：kore main **176**（develop 3）、kore-plugins **9**、waf **19**、site **7**；本轮新增/在途的 logs 5 / ssl 3 / dns 4 / echo 5 / ssh-guard 8 也未推。
- 影响：`RELEASE-NOTES-0.1.15.md` §4 的「内核 → site → waf → 索引」顺序无法成立——索引已收录但 release 资产不存在。
- 本轮**未**做任何 tag / push / release（不在 verifier 授权内），只取证。

### 6.2 P2 · waf timeout 仍为合成

- `kore-plugin-waf/tests/fault/timeout_test.go:11` 仍为 `assertFault(t, wafop.FaultTimeout, "E_UPSTREAM", "超时")`，走 `NewFaultError` 标签映射；`KORE_REAL_FAULT=1` 真跑只覆盖 kill / disk / cgroup 三例。
- 真实超时（真实 `context.DeadlineExceeded` / 子进程 hang + 超时杀进程组）未实现；pending 行已如实写「timeout 仍为合成」，不得对外称「四类全部真实」。

### 6.3 P2 · 19 条合成故障债 + waf 部分真实（v1.1 期限）

- `scripts/fault-synthetic-pending.txt` 20 条登记（19 条全合成/部分合成 + waf 1 条三类真实）；期限统一 `v1.1`，全部可解析、无未登记、无陈旧。
- 判据未放宽：新增合成未登记 → FAIL、缺类 → FAIL、实跑红 → FAIL；v1.1 前需逐仓补真实注入并删行。

### 6.4 P2 · G14（PARITY-GAP 差距编号）真写宿主未执行

- `docs/PARITY-GAP.md:88` G14：ssh-guard `apply-hardening` / `rollback-hardening` 只有隔离容器验收（C12），真写宿主 `/etc/ssh` + reload **未执行**，等用户授权；不影响插件功能判定，但真机结论缺最后一跳。
- 叠加 cgroup 真实面：ssh-guard 仅 `pids.max` 真实 + 合成 OOM 分支（pending 行已披露），产品分级维持基础级（18 生产 / 2 基础），`depth_level=production` 只是元数据轴。

### 6.5 P2 · logs 生产全量扫描超时风险（测试侧已修、生产未改）

- `kore-plugin-logs/internal/logic/journal.go:21` `journalSearchTimeout = 15s`；生产默认 `since` 为零值 → **不追加 `--since`**（`journalSearchArgs`），仍全量扫描。
- 本机 journal 3.9 GiB（`journalctl --disk-usage`），全量 `--grep` 实测 14.5–15.9s（`journal-flake.md` §1）；测试侧注入窗口后 5/5 PASS，但产品路径在生产 journal 规模下仍可能超时。
- 属产品层待单独评估，本卡未改生产默认行为（未越界）。

### 6.6 P2 · SDK `pkg/pluginapi/v0.5.0` 未裁决

- 最新 tag 为 `pkg/pluginapi/v0.4.0`；自 v0.4.0 起导出面已有新增（`E_LIMIT`、WAF P1 三策略三校验器 + `ValidateNginxVHostV2Fragment`、`nginx.waf.v1` 类目、`MaxRootActions=20`）。
- `docs/RELEASE-NOTES-0.1.15.md:98` 明写「应由发版人裁决是否补 `pkg/pluginapi/v0.5.0`，并完成干净目录消费验证；本轮不代打」——仍**未裁决**。

### 6.7 P2 · B1 文档与 waf 真实注入事实矛盾（本轮新发现）

- `docs/RELEASE-NOTES-0.1.15.md:102` 仍写「waf fault 四类共用 `NewFaultError(kind)`…**没有真实 SIGKILL / 真实超时 / `ENOSPC` / cgroup 写入**」；`docs/DECISIONS/0070-waf-product-grade-18-2.md:51` 同口径。
- 事实：`d06998b` 已把 kill / ENOSPC / cgroup 三类转为真实注入（`KORE_REAL_FAULT=1` 证），仅 timeout 与四方法矩阵仍合成。
- 影响：对外文案与当前测试事实不一致（不阻断门禁，但违反文档同步 G-06 的精神）；ADR-0072 §7 已把「同步更新 ADR-0070 §3.1 B1」列为复审条件，本轮未更新。

### 6.8 P2 · 64 MiB 运行点残余

- 8 MiB 顶格 body 在 64 MiB 下已稳定**读前 413**（本轮两次 E2E），原「单请求峰值 ≈100%」路径不再可达。
- 但 4 MiB body（8 MiB 计价）在 64 MiB 下实测 `memory.peak` **48.3–50.4 MiB（75.5–78.8%）**；6 MiB body（12 MiB 计价，文档建议上限）本轮**未做 E2E 复测**。64 MiB 仍不是受支持运行点（文档建议 ≥128 MiB）。

### 6.9 P3 · 工作区 / 清单卫生

- kore：**43** 项 untracked（26 个 `dist/*.tar.gz(.sha256)` + 17 个 `.agents/verify/*.md` 等），延续 Round 10，非本卡写域；`.tmp/` 为 `.gitignore` 既有目录。
- kore-plugins：2 项（`dist/`、`.tmp-validate-out.txt`）。
- `usability-check` 报 4 条「清单条目已不再违规，请从 usability-pending.txt 移除」（runtime-node / runtime-php / runtime-python / ssh-guard），WARN 级。
- 既有 WARN：docs 行数 11 份、case URL owner 2 处、首屏体积漂移（91092 > 90000）。

## 7. P0 / P1 / P2 汇总

| 级别 | 条目 | 证据 | 建议 |
| --- | --- | --- | --- |
| **P0** | 无 | 21 段 + 9 门禁 + 回归全绿；无越权 / 无数据损坏 / 无红线命中 | — |
| **P1** | 发布链未闭环 | §5.3 / §5.4 / §6.1（5 tag 缺失、release 与 download_url 404、多仓未推） | 按 `RELEASE-NOTES-0.1.15` §4 顺序执行：内核 tag → site 0.10.2 → waf 0.9.0 → 索引收口 → 三端 release；由发版人执行，verifier 只复验资产与 sha |
| **P2** | waf timeout 仍合成 | §4.3 / §6.2 | 补真实超时注入后删 pending waf 行；对外文案保持「三类真实 + timeout 合成」 |
| **P2** | 19 条合成故障债 | §4.6 / §6.3 | v1.1 前逐仓补真实注入并删行；不得写「真实四类已通过」 |
| **P2** | G14 真写宿主未执行 | `docs/PARITY-GAP.md:88`；§6.4 | 等用户授权后跑一次真机 `/etc/ssh` + reload，再议 ssh-guard 产品分级 |
| **P2** | logs 生产全量扫描超时 | `internal/logic/journal.go:21`；§6.5 | 产品侧评估 `--since` 窗口 / 可配置扫描上限；本卡只修测试 |
| **P2** | SDK `v0.5.0` 未裁决 | `pkg/pluginapi` tag 列表；§6.6 | 发版人裁决并做干净目录 `go get` 消费验证 |
| **P2** | B1 文档漂移 | `RELEASE-NOTES-0.1.15.md:102` / `ADR-0070:51`；§6.7 | 同步为「三类真实、timeout 与四方法合成」 |
| **P2** | 64 MiB 运行点残余 | §6.8 | 发布说明保持「64 MiB 非受支持运行点」；如需 6 MiB body 结论，补 E2E |
| **P3** | 工作区 / 清单卫生 | §6.9 | 下轮收口清理；不阻断 |

## 8. 诚实边界

1. **段级退出码不可得**：`make check` 是单进程聚合，没有逐段独立退出码；本报告以每段 `[FAIL]` 零命中 + 聚合 exit 0 判定 21/21。
2. **E2E 夹具是本轮新建的临时输入**：`.tmp/r11final/e2e/{config.yaml,body*.bin,run-e2e.sh}` 均为 gitignored 临时夹具，验收后删除；**未修改仓库 tests / evals / 评分脚本 / hidden case**，echo 包直接用 `dist/echo-0.1.7.tar.gz` 原包安装。报告保留的是命令与输出，不是夹具本身。
3. **64 MiB E2E 的 cgroup 形态**：`systemd-run --user --scope` 下 kored 日志有「cgroup 委派不可写，限额不生效」WARN（无法再建插件子 cgroup），但 scope 级 `memory.max=64 MiB` 对 kored + 插件整组生效，压力语义成立；生产 systemd unit（`Delegate=yes`）不受此限。scope 单元无 `MainPID`，进程存活以 `cgroup.procs` + `kill -0` + healthz 200 证明。
4. **未在 64 MiB 下做 6 MiB body E2E**：只验证 8 MiB→413、4 MiB→200/峰值、2×4 MiB 竞争；6 MiB（12 MiB 计价）准入结论来自单测与公式，不是 E2E。
5. **waf 真实用例依赖宿主**：需要 user systemd（`systemd-run --user --scope`）、cgroup v2 memory 控制器、`/dev/full`、`sh`；本机实跑生效，换环境不可用时用例显式 Skip（打印原因），不会伪装通过。
6. **release 404 是 HTTP 探测**：只探了 release 页面与 `download_url` 状态码，未逐端核对资产内容、sha 与可下载性（资产本就不存在）。
7. **journal 5/5 只代表本机**：系统 journal 规模、缓存与负载会影响全量扫描耗时；测试侧窗口化后 5/5 稳定，不证明生产全量扫描在其他机器不超时（§6.5）。
8. **跨仓只读**：本轮未对任何插件仓做写操作；dns / echo / ssh-guard 等 fault 套件只执行不改动；pending 清单只校验不增删。
9. **未触碰运行态**：未重启 8787 主实例（其 kored 为 2026-11-30 14:16 启动的旧二进制，`/-/healthz` 仍回 `{"status":"ok"}` 旧结构），未改 `.kore-local*` 运行态配置；E2E 使用独立 `127.0.0.1:18977` 隔离实例与临时 state/run/log。
10. **报告只提交本文件**：精确路径 + `[agent:final-gate-r11]` 前缀，未 push、未 amend、未 `git add .`；工作区其余 43 项未跟踪文件保持原状。
