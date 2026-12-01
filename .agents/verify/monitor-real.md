# monitor 真实故障注入验收（task-147）

> 状态: 已提交（`kore-plugin-monitor` `dada66f`）· 日期: 2026-12-01 · 执行: agent `monitor-real`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-monitor`（只改 `tests/fault/**`）
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 d / §6、`docs/PLUGIN-CATALOG.md:90` 四类口径、`scripts/fault-synthetic-pending.txt` 的 monitor 行
> 环境: Linux `7.0.0-44-generic` · systemd 259（用户会话可达，`XDG_RUNTIME_DIR` / `DBUS_SESSION_BUS_ADDRESS` 齐）· cgroup v2 · Go 1.26.8 · `unshare -rm` + 64 KiB tmpfs 可用 · python3 可用

## 0. 结论

- **kill / 磁盘满 / cgroup 三类已转真实注入**，全部由 `KORE_REAL_FAULT=1` 门控；默认 `go test` 打印 skip 原因后跳过，skip 不是通过。
- **超时仍为存量合成用例**（本卡任务范围只要求 SIGKILL / ENOSPC / cgroup，未要求真实超时）；`scripts/fault-synthetic-pending.txt` 的 monitor 行继续保留，建议理由行见 §4。
- 三条验收命令 + `go test ./...` + `make check` 均 **exit 0**（真跑 19 RUN / 0 SKIP / 0 FAIL，见 §3/§5）。
- 唯一提交 `dada66fc860cc26a0e3fd75b7888f399d856a915` **只含 `tests/fault/` 4 个新文件**（670 insertions），未 push、未 amend、未 `git add .`。

## 1. 真伪对照（本次新增 vs 存量）

| 类别 | 用例文件 / 测试 | 真伪 | 物理证据（断言的内核/进程事实） |
| --- | --- | --- | --- |
| kill -9 | `tests/fault/real_kill_test.go` · `TestRealSIGKILLMonitoredProcess` | **真实** | 真实 `sh` 替身（`while :; do :; done`，CPU% 稳定 >0）是 OS 子进程，测试外部 `kill -9`；`cmd.Wait()` 的内核状态为 `signaled=SIGKILL`；生产 `monitor.processes` 采样前含该 PID、SIGKILL 后不再返回（无幽灵行），`kill(pid,0)=ESRCH` |
| 磁盘满 | `tests/fault/real_disk_test.go` · `TestRealENOSPCHistoryWriteWarning` | **真实** | `unshare -rm` 内 64 KiB tmpfs；控制组 400 KiB 写入 `ENOSPC`；生产 `monitor.system` 的历史落盘（`history.json`：CreateTemp→Write→Rename）失败降级为 warning，含内核 errno 原文 `no space left on device`，本次采样点仍在返回结果中，无 `.history-*.tmp` 半成品 |
| cgroup 超限 | `tests/fault/real_cgroup_test.go` · `TestRealCgroupOOMKilledProcessGone` | **真实** | systemd 用户瞬时 scope `MemoryMax=32M` + `MemorySwapMax=0` + `OOMPolicy=continue`；在 scope 内触碰 128 MiB 触发内核 OOM；`memory.max=33554432`、`memory.swap.max=0`、`memory.events oom_kill=1`、hog 退出状态 137；生产 `monitor.processes` 采样前含 scope 替身、scope 结束后替身与 hog 均消失且 `kill(pid,0)=ESRCH`，scope cgroup 无残留 |
| 超时 | `tests/fault/timeout_test.go`（存量未改） | 合成（如实登记） | `monitor.NewFaultError(FaultTimeout)` 的方法级协议码映射；不证明真实超时 |

新增公共夹具：`tests/fault/real_fault_helper_test.go`（门控、skip 打印、生产 `monitor.Call` 调用与预算、进程列表查找、证据文件等待/解析、进程回收断言）。4 个文件全部 `//go:build linux`，不改变既有 8 个合成用例（含 8 个子测试）的断言。

**语义边界（如实披露）**：monitor 的 Linux 生产执行面是只读 `/proc`、`/sys` 采集器，本身不拉起任何外部命令；因此 kill 类真实注入的「替身」选的是**被监控的真实 OS 子进程被外部 kill -9**，断言落在生产采集路径（采样前可见 → 被杀后无幽灵行）。不是对插件自身进程 `kill -9`——那会直接终止采集器/测试进程，无法形成可判定行为。

## 2. 门控与默认 skip

- 门控变量：`KORE_REAL_FAULT`，只有 `=1` 才真正注入；其余任何值/未设置都在用例开头 skip。
- skip 原因用 `fmt.Printf("[SKIP] ...")` 主动打印（配 `go test -v` 可见），并带复现命令；`t.Skip` 保留 skip 语义。默认运行输出（原文）：

```text
[SKIP] TestRealCgroupOOMKilledProcessGone: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 SIGKILL/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealENOSPCHistoryWriteWarning: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 SIGKILL/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealSIGKILLMonitoredProcess: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 SIGKILL/内核 ENOSPC/cgroup OOM）
```

- 环境依赖不满足时同样是 **skip + 打印原文/复现命令**，不是通过：
  - ENOSPC：`unshare -rm` 不可用 / tmpfs 限额不可用 → 打印 `mount` + `dd` 复现命令；
  - cgroup：无 `systemd-run` / `python3`、缺 `XDG_RUNTIME_DIR` / `DBUS_SESSION_BUS_ADDRESS`、非 cgroup v2、或预检 `memory.max≠33554432` → 打印复现命令后 skip；
  - kill：PATH 无 `sh` → 打印复现命令后 skip。
- 本机上述依赖全部具备，`KORE_REAL_FAULT=1` 真跑 **0 skip**。

## 3. 真跑证据（2026-12-01 本机）

真实证据原文（`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...`）：

```text
真实 cgroup OOM 证据：scope=kore-mon-cgroup-2158488-1796096578755053596 memory.max=33554432 memory.swap.max=0；hog pid=2158943 被 SIGKILL（退出状态 137，memory.events oom_kill=1）；monitor.processes 采样前含替身 pid=2158528、scope 结束后替身与 hog 均不再返回且 kill(pid,0)=ESRCH；scope 无残留
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；monitor.system 成功返回且 warning 含 errno 原文「no space left on device」；内存采样点 count=1 appended=true；history.json 未落地、.history-*.tmp 残留 0
真实 SIGKILL 证据：替身 pid=2158981 comm="sh" 外部 kill -9；内核 Wait 状态 signaled=SIGKILL；kill(pid,0)=ESRCH；monitor.processes 采样前含该 PID、SIGKILL 后不再返回（无幽灵行）
```

用例计数（`-v` 顶层 PASS 行；子测试为缩进行，未计入 PASS 列）：

| 运行 | RUN | PASS（顶层） | SKIP | FAIL |
| --- | --- | --- | --- | --- |
| 默认（门控关闭） | 19 | 8 | 3（全部为真实用例） | 0 |
| `KORE_REAL_FAULT=1` | 19 | 11 | 0 | 0 |

- 默认 19 RUN = 11 个顶层测试 + 8 个子测试；真跑 11 个顶层测试全 PASS（含 3 个真实用例），0 skip。
- ENOSPC 子用例在 `unshare -rm` 命名空间内独立执行，父进程核对「子用例 exit 0 且带证据标记」；父/子任一断言失败都会红，不存在「子进程 skip、父进程 exit 0」的假通过。

## 4. 建议 pending 行（**不改清单**，按任务约束只给建议）

`kore/scripts/fault-synthetic-pending.txt` 中 monitor 行当前为：

```text
monitor|2026-12-01|v1.1|四类共用 monitor.NewFaultError(kind)，无真实物理故障
```

建议下一轮（有写域归属的卡）替换为：

```text
monitor|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

说明：

- 合成用例仍在（`helper_test.go` 的 `assertFault` / `faultExecutor`，以及 `kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go` 的入口），所以该行**不能删**，只能更新理由；删行需等合成用例移除。
- 新增 4 个真实文件不含 `NewFaultError` / `InjectFault` / `KORE_FAULT` / `FaultKind` / `faultError(` / `FaultKilled` / 「合成故障」/「合成桩」/「不是真实」等合成检测命中词（实测 `grep` 零命中），不会新增合成检测面；四类取证面由 `real_kill_test.go` / `real_disk_test.go` / `real_cgroup_test.go` 文件名 + 测试名 + 内容关键词（`SIGKILL` / `ENOSPC` / `memory.max`）覆盖，超时仍由存量 `timeout_test.go` 命中。
- 本报告未改 `fault-synthetic-pending.txt`、未改 `scripts/presets-check.sh`（写域仅 `tests/fault/**` 与本文件）。

## 5. 退出码与命令

```text
[1] cd kore-plugin-monitor
    GOWORK=off GOCACHE=/tmp/gocache-mon GOTMPDIR=/tmp/gotmp-mon \
      go test -count=1 ./tests/fault/...
    → exit 0（ok ... 1.795s）

[2] KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-mon GOTMPDIR=/tmp/gotmp-mon \
      go test -count=1 ./tests/fault/...
    → exit 0（ok ... 5.851s；3 个真实用例全 PASS、0 skip）

[3] GOWORK=off GOCACHE=/tmp/gocache-mon GOTMPDIR=/tmp/gotmp-mon go test -count=1 ./...
    → exit 0（5 包：根 / internal/monitor / internal/plugincfg[无测试] / tests/boundary / tests/e2e / tests/fault）

[附加] make check → exit 0（gofmt clean → go vet ./... → go test ./... → CGO_ENABLED=1 go test -race ./tests/boundary/...）
```

工作区范围核对：`git diff --name-only HEAD~1 HEAD` 仅 4 个文件，全部在 `tests/fault/`：

```text
tests/fault/real_cgroup_test.go
tests/fault/real_disk_test.go
tests/fault/real_fault_helper_test.go
tests/fault/real_kill_test.go
```

`git status --porcelain` 空；未 push、未 amend、未 `git add .`（四个文件逐个精确 add；提交 `git commit -s` 签 DCO）。

## 6. Commit SHA

- `kore-plugin-monitor`：**`dada66fc860cc26a0e3fd75b7888f399d856a915`**
  `[agent:monitor-real] test(fault): monitor 真实故障注入（SIGKILL 替身 / tmpfs ENOSPC / cgroup 32M OOM）`
  4 files changed, 670 insertions(+)；`git show --stat` 只含上述 4 个 `tests/fault/real_*.go`。
- 本报告在 `kore` 仓另以 `[agent:monitor-real]` 提交（同一 agent 归属；报告自身无法自引用 sha）。

## 7. 残余与风险

1. **超时仍为合成**：本卡未要求真实超时；pending 行继续登记，等 v1.1 或后续卡补真实慢上游/context 超时。
2. **合成方法级矩阵仍在**：2 方法（`monitor.system` / `monitor.processes`）× 四类的 `NewFaultError` 映射用例保留（不删、不放宽），只证明 `classify()` 映射，不证明物理真实性；G-20 仍按 WARN（已登记）。
3. **SIGKILL 语义边界**：monitor 是只读采集器、无自有外部子进程；真实注入是「被监控真实进程被外部 kill -9」，断言为生产采集面看到存活 → 消失、无幽灵行（见 §1 语义边界）。
4. **ENOSPC 覆盖范围**：只打 `history.json` 落盘（生产唯一持久化写入面）；`internal/plugincfg` 的配置落盘不属 monitor 方法执行面，本卡未覆盖。
5. **环境依赖**：cgroup 用例依赖 systemd 用户会话 + cgroup v2 + python3，ENOSPC 用例依赖 `unshare -rm` + tmpfs；不满足时 skip 并打印复现命令（不伪装通过）。换宿主需看 skip 输出判断「真跑」是否覆盖三类。
6. **cgroup 只验证内存 OOM**：未做 pids.max / CPU 限额；monitor 生产面不读 cgroup 统计，故 cgroup 故障落在「被监控进程被内核 OOM 收尸」的可观察事实。
7. **采样窗依赖**：kill 用 CPU 排序、cgroup 用 mem 排序的 top-500 采样窗；本机 rss>0 进程 409 < 500，若宿主进程规模显著更大需复核断言（测试会以明确失败暴露）。
8. **未改业务代码 / 门禁脚本 / pending 清单**：写域仅 `kore-plugin-monitor/tests/fault/**` 与本报告。
