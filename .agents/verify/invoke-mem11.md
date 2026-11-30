# task-102：/invoke 低内存预算自适应 · 边界测试与 64M E2E

> 执行者：`[agent:invoke-mem11]`（实现 + 自验；独立 verifier 另行复跑）· 2026-12-01 05:29–05:41 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；实现提交 **`7ef130b`**
> 契约：公式按 lead 裁决 `min(env, clamp(memory.max/5, 4 MiB, 16 MiB))`；隔离实例 `127.0.0.1:18972`，state/run/log/binary 全在 `.tmp/invoke-mem11`（验收后已删除），未读写 8787 主实例与 `.kore-local-*` 运行态资产。
> 上游：`.agents/verify/invoke-budget.md`（task-89 在途预算）+ `.agents/verify/b1-real-faults.md` §4 P1。

## 0. 结论（先给结果）

| 项 | 结论 | 证据 |
| --- | --- | --- |
| 预算公式 | **PASS** | 64 M cgroup 启动日志 `budget_bytes=13421772`（12.8 MiB）、`budget_source="cgroup(memory.max=64 MiB/5=12.8 MiB)"` |
| healthz 暴露预算与来源 | **PASS** | `invoke_budget=12.8 MiB`、`invoke_budget_source=cgroup(memory.max=64 MiB/5=12.8 MiB)`、`memory_limit=64 MiB` |
| 边界单测（64M/128M/无 cgroup/env） | **PASS** | 64M→13421772、128M→16 MiB、无 cgroup→16 MiB、env 只降不升；8 MiB 在 64M 预算下 413 / 128M 预算下 200、4 MiB 在 64M 下 200 |
| 64M cgroup E2E | **PASS** | 单 8 MiB→**413 E_LIMIT**（读前拒绝，body 0 字节）；2×4 MiB→**1×200 + 1×413**；`oom_kill=0`、进程存活、healthz 200、随后 4 MiB 重试 200 |
| 验收命令 | **PASS** | build 0 / test 0 / race 0 / docs-check 0（见 §4） |
| 残余风险 | **有（已披露）** | ① env 语义由「可上调」改为「只降不升」；② echo 0.1.7 对 8 MiB 顶格 body 在协议帧层回 `E_UPSTREAM`（预算层已准入）；见 §6 |

## 1. 公式与实现

```
adaptive = 无 cgroup 限额 ? 16 MiB : clamp(cgroup v2 memory.max / 5, 4 MiB, 16 MiB)
effective = min(KORE_INVOKE_BUDGET, adaptive)        # env 缺省 = +∞；非法值 WARN 后忽略
charge(请求) = Content-Length × 2                    # 内核读入 + 转发给插件各一份
准入：inFlight + charge ≤ effective；否则读 body 前立即 413 E_LIMIT + Retry-After: 1
```

| 决策点 | 取值 | 理由 |
| --- | --- | --- |
| 自适应分母 | `memory.max/5` | 64 MiB→12.8 MiB：8 MiB body 的 16 MiB 计价在读前 413，同时 4 MiB body（8 MiB 计价）仍可用 |
| 下限 / 上限 | 4 MiB / 16 MiB | 下限避免低内存把健康小请求也拒掉；上限沿用 task-89 的 16 MiB 准入面 |
| 无 cgroup | 16 MiB | 无外部限额时保护内核自身；Tier B（macOS/Windows 读不到 cgroup）同路径 |
| env 语义 | **只降不升** | 公式取 `min`：运维可进一步收紧，不能越过内存限额推导值；旧「env 覆盖到 64 MiB」已退役 |
| 来源字符串 | `default(...)` / `cgroup(...)` / `env(...)` | 启动日志 `budget_source` 与 healthz `invoke_budget_source` 同源，说明"为什么是这个数" |

- 代码落点：`internal/core/httpapi/invoke_budget.go`（公式/来源/413 文案纯函数）、`handlers_invoke.go`（`admitInvoke` 用新文案）、`handlers.go`（healthz 增 `invoke_budget_source`）。
- 边界表（单测 `TestResolveInvokeBudgetFormula` 逐行断言）：

| cgroup memory.max | adaptive | 无 env 生效预算 | 备注 |
| --- | --- | --- | --- |
| 无 cgroup | 16 MiB | 16 MiB | 默认 |
| 8 MiB | 1.6→**4 MiB** | 4 MiB | 下限夹取 |
| 16 MiB | 3.2→**4 MiB** | 4 MiB | 下限夹取 |
| 32 MiB | 6.4 MiB | 6.4 MiB | — |
| **64 MiB** | **12.8 MiB** | **12.8 MiB** | 8 MiB body 413、4/6 MiB body 200 |
| 80 MiB | 16 MiB | 16 MiB | — |
| **128 MiB** | 25.6→**16 MiB** | **16 MiB** | 8 MiB body 计价 16 MiB 恰好准入 |
| 64 MiB + env=4 MiB | 12.8 MiB | **4 MiB** | env 下调生效 |
| 64 MiB + env=32 MiB | 12.8 MiB | **12.8 MiB** | env 不低于预算，`min` 后未生效 |
| 无 cgroup + env=32 MiB | 16 MiB | **16 MiB** | env 不能上调 |

## 2. 单测与集成用例（`internal/core/httpapi/invoke_budget_test.go`）

| 用例 | 覆盖点 |
| --- | --- |
| `TestResolveInvokeBudgetFormula` | 上表 12 条公式边界 + 来源串（64M 含 `/5=`、env 含变量名与 12.8 MiB） |
| `TestInvokeBudget64MiBBoundary` | 64M 预算下 8 MiB→413（读 body 0 字节、不转发、文案含 64 MiB/128 MiB/6.4 MiB/env）；4 MiB、6 MiB→200；7 MiB→413 |
| `TestInvokeBudget128MiBBoundary` | 128M 预算 16 MiB 下 8 MiB body→**200**、后端调用 1 次、在途归零 |
| `TestInvokeBudget64MiBTwoConcurrent4MiB` | 2×4 MiB：第一个在途 8 MiB 时第二个立即 413（不排队），gate 放开后第一个 200 |
| `TestHealthzExposesInvokeMemoryHint` | healthz 返回 12.8 MiB + `invoke_budget_source` + 64 MiB 限额 + 6 MiB/128 MiB 建议；无 cgroup 时 `memory_limit=unknown` |
| `TestNewInvokeBudgetLogsEffectiveSource` | 启动日志含 `budget_bytes` / `budget_source` / `charge_factor` / `memory_limit_bytes` / `memory_hint` |
| `TestInvokeMemoryHint` | 64M/128M/无 cgroup 三档提示文案 |
| 既有用例（413 不读 body/411/协议上限/释放/并发） | 全部保持通过，断言未放宽 |

## 3. 64M cgroup E2E

- 二进制：工作树（提交前构建，内容与 `7ef130b` 一致）`go build -trimpath -buildvcs=false -o .tmp/invoke-mem11/bin/kored ./cmd/kored`；
- 隔离实例：config/state/run/log 全在 `.tmp/invoke-mem11`，`127.0.0.1:18972`；echo 0.1.7（sha256 `1d6478fb…`，与 dist/索引一致）离线 `kored install` + `POST /plugins/echo/enable`；
- cgroup：`systemd-run --user --scope -p MemoryMax=64M -p MemorySwapMax=0 --unit=kore-invoke-mem11`；`memory.max=67108864`、进程 cgroup 为 `.../app.slice/kore-invoke-mem11.scope`；
- 启动日志实测：

```json
{"level":"INFO","msg":"invoke 在途字节预算","budget_bytes":13421772,"budget_source":"cgroup(memory.max=64 MiB/5=12.8 MiB)","charge_factor":2,"memory_limit_bytes":67108864,"memory_hint":"cgroup memory.max=64 MiB 低于建议下限 128 MiB：生效预算 12.8 MiB（memory.max/5 夹取 4–16 MiB），单请求 8 MiB body（×2=16 MiB 计价）会在读前 413；64 MiB 下建议单请求 body ≤6 MiB，或把内存限额提高到 ≥128 MiB（预算 16 MiB，可承载 8 MiB 顶格 body）"}
```

| 请求 | HTTP | 关键结果 |
| --- | --- | --- |
| 单 8 MiB（8,388,608 B） | **413** | `E_LIMIT`，message 含「生效预算 12.8 MiB、本次需 16 MiB、当前 cgroup memory.max=64 MiB」与三条调法；未读 body；进程存活 |
| 2 并发 ×4 MiB（4,194,304 B） | **1×200 + 1×413** | 200 方正常回显；413 方 `E_LIMIT`；`oom_kill=0`，进程存活 |
| 并发结束后再单发 4 MiB | **200** | 预算已释放（未泄漏） |

- 存活与内存：

| 检查 | 实测 |
| --- | --- |
| kored 进程 | pid 存活（`kill -0` yes） |
| `/-/healthz` | **200**，`invoke_budget=12.8 MiB`、`invoke_budget_source=cgroup(memory.max=64 MiB/5=12.8 MiB)`、`memory_limit=64 MiB` |
| cgroup `memory.events` | `oom 0` / **`oom_kill 0`** |
| cgroup `memory.peak` | 8 MiB 单请求后 **9,302,016**（8.9 MiB）；2×4 MiB 后 **43,610,112**（41.6 MiB，65% of 64 MiB） |
| scope | `ActiveState=active`、`Result=success`、`MemoryPeak=43610112` |

> 判定：**8 MiB 读前 413 + 2×4 MiB 1×200/1×413 + oom_kill=0 + 进程存活 + healthz 200 + 预算释放** 六项全部成立；与 task-89 修复前「2 并发大请求 → oom-kill、客户端连接中断」形成对照。

**补充：128M cgroup 对照（非验收项，如实记录）**：同一隔离实例 `MemoryMax=128M`，启动日志 `budget_bytes=16777216`、`budget_source="cgroup(memory.max=128 MiB/5=25.6 MiB，按 16 MiB 上限)"`；单 8 MiB 请求**通过预算准入（无 413）**，但 echo 0.1.7 回 **502 `E_UPSTREAM`「帧载荷超过 8 MiB 上限」**；`oom_kill=0`、`memory.peak=37,691,392`（35.9 MiB）、进程存活、healthz 200。该 502 是协议帧上限（8 MiB 载荷 + 方法名等开销）而非预算拒绝，见 §6.2。

## 4. 验收命令与退出码

环境：`GOCACHE=/tmp/gocache-mem11 GOTMPDIR=/tmp/gotmp-mem11`；执行时工作树 = 提交内容。

| 命令 | 退出码 | 输出 |
| --- | --- | --- |
| `go build ./...` | **0** | 无输出 |
| `go test -count=1 ./internal/core/httpapi/...` | **0** | `ok … 9.344s` |
| `go test -race ./internal/core/httpapi/` | **0** | `ok … 56.506s`（无 `DATA RACE`） |
| `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（WARN 为既有 docs 行数越界，不阻断） |

## 5. 提交与写域

- 实现提交：**`7ef130b139bf666c1e091ae36b19de1c3f8d7468`** `[agent:invoke-mem11] fix(core/httpapi): /invoke 低内存自适应预算（memory.max/5 夹取 4–16 MiB）并补 64M/128M 边界（task-102）`；父 `0a80071`（并发窗口内其他 agent 的提交，未夹带其文件）。
- 变更文件（7 个，全部在写域内）：`internal/core/httpapi/{invoke_budget.go,invoke_budget_test.go,handlers.go,handlers_invoke.go}`、`docs/{CORE,DATA-MODEL}.md`、`docs/RELEASE-NOTES-0.1.15.md`；本报告为紧随其后的 `docs(verify)` 提交。
- 未 push / 未 amend / 未 `git add .`；`git show --stat 7ef130b` 无写域外文件。

## 6. 残余风险与诚实边界

1. **env 语义变更（有意为之）**：旧实现 `KORE_INVOKE_BUDGET` 可上调到 64 MiB；新公式取 `min`，env **只能进一步下调**。依赖「env 调大预算」的部署脚本需改为提高 cgroup `memory.max`（或接受预算被内存限额夹取）；`413` 文案与 `memory_hint` 已同步改写。
2. **8 MiB 顶格 body 与协议帧上限**：128M cgroup E2E 中预算已准入 8 MiB body，但 echo 0.1.7 在协议层回 502「帧载荷超过 8 MiB 上限」——`/invoke` 的 body 上限（8 MiB）与协议单帧载荷上限之间存在方法名等开销，真实插件可承载的 body 略低于 8 MiB。本卡只负责预算准入（单测用受控 backend 证明预算层 200），协议/文档口径未在写域内，建议另立卡核对 PLUGIN-PROTOCOL 帧上限与 CORE §3 `body_limit` 的表述。
3. **2 倍计价是准入下限，不是 RSS 估算**：64M 下 2×4 MiB 的峰值 41.6 MiB（65%），4 MiB 获准请求本身仍可压到较高水位；预算只保证大请求互斥，不保证任意小请求并发绝对不 OOM。
4. **cgroup 限额只在启动时读一次**：运行期调整 `memory.max` 需重启 kored 才反映到预算；`memoryHint`/healthz 同属启动快照。
5. **E2E 的 cgroup 委派降级**：`systemd-run --scope` 下 kored 日志有「cgroup 委派不可写，限额不生效」WARN（无法再建插件子 cgroup），但 scope 级 `memory.max=64 MiB` 仍对 kored + 插件整组生效，故压力语义成立；生产 systemd unit（`Delegate=yes`）不受此限。
6. **Tier B 平台**：macOS/Windows 读不到 cgroup v2 → 走「无 cgroup → 默认 16 MiB」分支（单测覆盖），不因平台差异失败。
7. **未覆盖**：chunked 请求仍按 411 拒绝（既有口径）；预算拒绝不写审计（既有口径）；本轮未改 8787 主实例、未跑全仓 `make check`（不在本卡验收面）。
