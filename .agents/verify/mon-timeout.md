# monitor 超时故障转真实注入验收（task-159）

> 状态: 已提交（`kore-plugin-monitor` `3f4cd41`）· 日期: 2026-12-01 · 执行: agent `mon-timeout`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-monitor`（只改 `tests/fault/**`，新增 1 个文件）
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/d、§7 复审条件 1（v1.1 真实注入落地）、`docs/PLUGIN-CATALOG.md:90` 四类口径、`scripts/fault-synthetic-pending.txt` monitor 行（task-147 报告 `monitor-real.md` §4 建议行的延续）
> 环境: Linux · cgroup v2 · Go 1.26.8（`go1.26.8 linux/amd64`）· `KORE_REAL_FAULT` 门控 · `GOWORK=off GOCACHE=/tmp/gocache-mont GOTMPDIR=/tmp/gotmp-mont`

## 0. 结论

- **超时已转真实注入**（`tests/fault/real_timeout_test.go` · `TestRealTimeoutUpstreamBudgetExhausted`，217 行），`KORE_REAL_FAULT=1` 真跑 PASS；默认 `go test` 打印 skip 原文后跳过，skip 不是通过。至此 monitor 四类（kill / 磁盘满 / cgroup / 超时）真实注入**全部落地**（前三类由 task-147 `dada66f` 落地）。
- 三条验收命令 + `go test ./...` 均 **exit 0**（默认 4 real SKIP / 真跑 4 real PASS，见 §3/§5）；`gofmt -l tests/fault/` 无输出、`go vet ./tests/fault/` 通过。
- 唯一提交 `3f4cd416cae8f5359a1c67928835c73ffad3f5f0`（develop 分支）**只含 `tests/fault/real_timeout_test.go`**（217 insertions），未 push、未 amend、未 `git add .`；提交后 `git status --short` 干净。
- 生产代码零改动：`git diff` / `git show --stat` 仅上述测试文件。

## 1. 真伪对照（本卡新增 vs 存量）

| 类别 | 用例文件 / 测试 | 真伪 | 物理证据（断言的 OS/进程事实） |
| --- | --- | --- | --- |
| 超时（本卡） | `tests/fault/real_timeout_test.go` · `TestRealTimeoutUpstreamBudgetExhausted` | **真实** | ① 真实慢数据源：fixture `procRoot` 下 `/proc/stat` 是真实 FIFO（`syscall.Mkfifo`），写端是真实 `sh` 子进程（`Setpgid` 整组隔离，首份快照延迟 400ms、之后每 100ms 送达）；无预算的生产 `monitor.system` 调用真实阻塞 **608ms** 后成功返回（上游是真的慢，不是进程内旗标）；② 生产最小预算：`ctx.Deadline` 按 `methods.go` 的 `timeout_ms` 生产语义构造（UnixNano），100ms 预算被 sanity 调用等待真实慢上游的流逝真实耗尽——不是手工构造过去时间戳；③ 生产超时契约：`internal/monitor` `collector.go` `window()`（唯一请求级超时执行点）在采样窗口入口拒绝 → `errCallTimeout` → `E_UPSTREAM`，system / processes 同路径各断言一次（拒绝耗时 32.69µs / 10.18µs，文案含负剩余，见 §3 原文）；④ 无半写：`KORE_STATE_DIR` 隔离状态目录，超时前后 `history.json` **字节一致**、`.history-*.tmp` 残留 0；⑤ 进程回收：真实慢上游子进程整组 SIGKILL → `Wait` 内核状态 `signaled=SIGKILL` → `kill(pid,0)=ESRCH`（无僵尸） |
| 超时（存量，本卡未动） | `tests/fault/timeout_test.go` · `TestTimeoutFault` | 合成（继续如实登记） | `monitor.NewFaultError(FaultTimeout)` 方法级协议码映射（`helper_test.go` `faultExecutor`）；不证明物理真实性。任务契约「不改 pending」→ 合成用例保留，建议行见 §4 |
| kill / 磁盘满 / cgroup（存量，task-147） | `real_kill_test.go` / `real_disk_test.go` / `real_cgroup_test.go` | 真实（未改动） | 见 `monitor-real.md` §1；本轮 `KORE_REAL_FAULT=1` 真跑继续全 PASS（§3） |

**语义边界（如实披露）**：

- monitor 的 Linux 生产执行面是只读 `/proc`、`/sys` 采集器，**自身不拉起外部命令**（`shell.go` 仅供 darwin/windows 使用）——因此按任务卡的分支走「真实慢数据源」：真实 FIFO 替身 `/proc/stat` + 真实慢写端子进程；`procRoot` 注入是 `Collector` 既有 fixture 注入点（`collector.go` 「root 可注入，便于 fixture 单测」），**生产零改动**。
- 生产超时契约的如实形状：`window()` 只在**采样窗口入口**检查请求预算——预算已耗尽（`remaining ≤ 0`）→ `errCallTimeout` 拒绝；预算为正但很小时生产行为是**收窄采样窗口**（`interval = remaining/2`，下限 5ms）而不是拒绝，慢读也不会被中途切断。真实测试断言的是生产真实存在的入口拒绝路径（真实文案 `调用在采样窗口内到达 deadline（剩余 -X）`），未伪造「中途切断慢读」这类生产没有的行为。
- 真实超时文案与存量合成文案**不同**：生产是 `执行面故障: 调用在采样窗口内到达 deadline（剩余 -508.434623ms）`，合成断言是 `…调用超时 15000ms…`——两套用例各自按其物理机制断言，未互相改动。

## 2. 门控与默认 skip

- 门控变量 `KORE_REAL_FAULT`：仅 `=1` 真跑；复用 task-147 的 `real_fault_helper_test.go`（`requireRealFault` / `requireRealBin` / `requireRealPIDReaped` / `realCallOutcome`），未改动该夹具。
- 默认运行实测输出（原文，`go test -count=1 -v`）：

```text
[SKIP] TestRealTimeoutUpstreamBudgetExhausted: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 SIGKILL/内核 ENOSPC/cgroup OOM）
--- SKIP: TestRealTimeoutUpstreamBudgetExhausted (0.00s)
```

（同轮 `TestRealCgroupOOMKilledProcessGone` / `TestRealENOSPCHistoryWriteWarning` / `TestRealSIGKILLMonitoredProcess` 同样 skip；合成 8 用例全 PASS。）

## 3. 真跑证据（`KORE_REAL_FAULT=1`）

新增用例实测输出（原文）：

```text
real_timeout_test.go:156: 真实超时证据（monitor.system）：预算 100ms 于等待真实慢上游时耗尽；拒绝耗时 32.69µs；文案：执行面故障: 调用在采样窗口内到达 deadline（剩余 -508.434623ms）
real_timeout_test.go:156: 真实超时证据（monitor.processes）：预算 100ms 于等待真实慢上游时耗尽；拒绝耗时 10.183µs；文案：执行面故障: 调用在采样窗口内到达 deadline（剩余 -508.48278ms）
real_timeout_test.go:194: 真实超时证据：FIFO=/tmp/gotmp-mont/TestRealTimeoutUpstreamBudgetExhausted592236887/001/proc/stat；写端 pid=3446086（首份延迟 400ms / 周期 100ms）已整组回收；sanity 无预算调用 608.339256ms（真实慢上游送达后成功，history.count=1）；预算 100ms 在真实流逝中耗尽后 system/processes 均立即返回 E_UPSTREAM「调用在采样窗口内到达 deadline」；history.json 与基线字节一致、.history-*.tmp 残留 0
--- PASS: TestRealTimeoutUpstreamBudgetExhausted (0.61s)
```

同轮其它真实用例（本卡未改动，继续 PASS）：

```text
--- PASS: TestRealCgroupOOMKilledProcessGone (3.31s)   memory.max=33554432 / oom_kill=1 / scope 无残留
--- PASS: TestRealENOSPCHistoryWriteWarning (0.22s)    64 KiB tmpfs / errno 原文 / .history-*.tmp 残留 0
--- PASS: TestRealSIGKILLMonitoredProcess (0.47s)      signaled=SIGKILL / 无幽灵行 / ESRCH
ok  	github.com/pengtang1024/kore-plugin-monitor/tests/fault	6.374s
```

## 4. 建议 pending 行（**不改清单**，按任务约束只给建议）

`kore/scripts/fault-synthetic-pending.txt` 中 monitor 行当前为：

```text
monitor|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

建议下一轮（有写域归属的卡）替换为：

```text
monitor|2026-12-01|v1.1|kill/disk/cgroup/timeout 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢数据源 FIFO 替身 /proc/stat + 真实 sh 慢写端子进程（首份 400ms）把生产最小请求预算（timeout_ms 语义）真实耗尽后由生产采样窗口入口拒绝（errCallTimeout → E_UPSTREAM，system/processes 双路径），KORE_STATE_DIR 隔离状态目录证明超时零落盘与 .history-*.tmp 残留 0，慢上游进程组 Wait 回收 ESRCH，均由 KORE_REAL_FAULT=1 门控）；残留合成为 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

说明：

- 存量合成用例仍在（`helper_test.go` 的 `faultExecutor`/`assertFault` 与四个 `*_test.go` 入口），monitor 行**不能删**、只能更新理由；删行转硬判据需等四类方法级映射用例移除（与 task-147 报告 §4 口径一致）。
- 新文件实测 `grep -cE "NewFaultError|InjectFault|KORE_FAULT|FaultKind|faultError\(|FaultKilled|合成故障|合成桩|不是真实"` = **0**（不新增合成检测面）；超时类取证面由文件名 / 测试名（`real_timeout_test.go` / `TestRealTimeoutUpstreamBudgetExhausted`）与内容关键词（「超时」×16）命中，且不再仅依赖存量 `timeout_test.go`。
- 本报告未改 `fault-synthetic-pending.txt`、未改 `scripts/presets-check.sh`。

## 5. 退出码与命令

| # | 命令（`kore-plugin-monitor` 内，先 `mkdir -p /tmp/gocache-mont /tmp/gotmp-mont`） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-mont GOTMPDIR=/tmp/gotmp-mont go test -count=1 ./tests/fault/...` | **0** | `ok … 1.769s`；4 个真实用例 skip（原文见 §2），合成 8 用例 PASS |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-mont GOTMPDIR=/tmp/gotmp-mont go test -count=1 -timeout 300s ./tests/fault/...` | **0** | `ok … 6.374s`；4 个真实用例全 PASS（§3 原文） |
| 3 | `GOWORK=off GOCACHE=/tmp/gocache-mont GOTMPDIR=/tmp/gotmp-mont go test -count=1 ./...` | **0** | 6 包全 ok（根 / internal/monitor / boundary / e2e / fault；plugincfg 无测试文件） |
| 附加 | `gofmt -l tests/fault/`；`go vet ./tests/fault/` | 0 / 0 | 无输出 / 通过 |

## 6. 提交与写域

- 提交：`kore-plugin-monitor` develop 分支 `3f4cd416cae8f5359a1c67928835c73ffad3f5f0`（`[agent:mon-timeout] test(fault): 超时故障转真实注入（真实慢上游 FIFO + 生产最小预算采样窗口拒绝）`，`-s` 签 DCO）；`git show --stat` 仅 `tests/fault/real_timeout_test.go`（217 insertions）；提交后 `git status --short` 干净。未 push、未 amend、未 `git add .`。
- 本报告：`kore/.agents/verify/mon-timeout.md`（kore 仓单独提交，不与插件仓提交混淆；kore 仓 main 上他人的未提交文件未触碰）。

## 7. 残余

1. **monitor 仍在 `fault-synthetic-pending.txt`**：残留 = 2 方法（system/processes）×四类 `monitor.NewFaultError(kind)` 方法级协议码映射与存量合成用例入口；建议行见 §4，需有写域归属的卡执行清单替换（本卡按契约不改 pending）。方法级映射移除后 monitor 才能删行转硬判据。
2. **语义边界披露**：`window()` 是入口检查——预算为正但很小时生产收窄采样窗口、慢读不中途切断（ADR-0072 检测面是关键词辅助，人工审计为第二道闸；本披露供 v1.1 评审判断「真实超时」的边界）。若后续产品裁决要求「慢读中途被预算切断」，那属于生产行为变更（另立 ADR），不是本测试能伪造的。
3. **kore 门禁侧未重跑**：`presets-check.sh` 判据② 的 monitor 行仍按清单状态 WARN；清单更新（§4）后才反映 timeout 转真。
