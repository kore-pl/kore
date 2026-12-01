# task-125 · db-mysql 真实超时 + cgroup OOM 验收报告

> 任务卡：task-125（timeout / cgroup 两类真实故障注入）
> 执行 agent：`dbm-timeout-cg` · 日期：2026-12-01
> 仓库：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-db-mysql`（develop）
> 写域：`kore-plugin-db-mysql/tests/fault/**`、`kore/.agents/verify/dbm-timeout-cg.md`
> 提交：`b5870c29d70a59d20f7a7044da22670624611ae0`（`b5870c2`，未 push / 未 amend / 未 `git add .`）
> 结论：**timeout 与 cgroup 两类已从「仅合成」转为「真实注入 + 门控 + 真跑」，验收命令全部 exit 0；四类真实性证据链完整，pending 行建议按 §5 更新（本轮未改 pending）。**

## 1. 交付

| 文件 | 类型 | 内容 |
| --- | --- | --- |
| `tests/fault/real_timeout_test.go` | 新增（126 行） | `TestRealTimeoutTerminatesClient`（方法级）、`TestRealTimeoutDeadlineAttribution`（归因级） |
| `tests/fault/real_cgroup_test.go` | 新增（377 行） | `TestRealCgroupOOMNoSilentSuccess`（方法级）、`TestRealCgroupOOMPidKilledBySignal`（归因级）+ scope/journal 取证 helper |
| `tests/fault/helper_test.go` | 改注释 | `timeoutContract` / `cgroupContract` 注释改为「合成侧现状」，说明真实路径归因 |
| `tests/fault/real_fault_helper_test.go` | 改注释 | 真实故障套件头注释：三类 → 五类（补真实超时 / 真实 cgroup OOM） |

断言只增不减：既有合成用例、既有真实用例（SIGKILL / ENOSPC / 容器停机）的契约与断言一条未动；未放宽、未删除、未改 `kore/scripts/fault-synthetic-pending.txt`（该文件在 `kore` 仓 `git status` 干净）。

## 2. 真伪矩阵（kill / 超时 / 磁盘满 / cgroup 四类）

| 类别 | 真实注入（证据） | 合成残留 | 判定 |
| --- | --- | --- | --- |
| kill -9 | `real_kill_test.go`：真实子进程 `sleep 30` 被外部 `kill -9`，方法 E_UPSTREAM + `WaitStatus.SIGKILL`，`kill(pid,0)=ESRCH` | `kill_test.go` 13 方法 `FaultKind` 映射 | 真实（task-113 已有） |
| 超时 | **本轮新增** `real_timeout_test.go`：真实子进程 `exec sleep 5`，生产 Client context=100ms；方法返回「操作超时（100ms），已终止 mysql 客户端」+ 子进程回收 + 耗时 101ms；归因级 `errors.Is(context.DeadlineExceeded)=true` 且不暴露 `*exec.ExitError` | `timeout_test.go` 13 方法 `FaultKind` 映射 | **真实（本轮转真）** |
| 磁盘满 | `real_disk_test.go`：`unshare -rm` 内 64 KiB tmpfs + 400 KiB 写入，真实内核 ENOSPC；E_INTERNAL「磁盘空间不足」+ 无半写残留 | `disk_test.go` 13 方法 `FaultKind` 映射 | 真实（task-113 已有） |
| cgroup 超限 | **本轮新增** `real_cgroup_test.go`：`systemd-run --user --scope --collect -p MemoryMax=32M -p MemorySwapMax=0` 跑真实内存替身（python3 逐页触碰 100 MiB）；scope 内 `memory.max=33554432` / `memory.swap.max=0`；systemd journal「The kernel OOM killer killed some processes in this unit.」+「Failed with result 'oom-kill'.」；插件直接子进程被 SIGKILL（`WaitStatus.Signaled=true`）；scope `LoadState=not-found` 且 cgroup 目录消失 | `cgroup_test.go` 13 方法 `FaultKind` 映射 | **真实（本轮转真）** |

> 合成残留的含义：`helper_test.go` 的 `faultExecutor` 仍对 13 个方法面注入 `mysqlop.NewFaultError(kind)`，用于固化「FaultKind → 协议码」映射；它**不是**四类真实性的证据，因此本仓仍应在 pending 清单中登记（见 §5）。

## 3. 门控

- 门控环境变量：`KORE_REAL_FAULT=1`（`real_fault_helper_test.go:realFaultGate`）。
- 未开启时：新增 4 个真实用例与既有 4 个真实用例一样打印 `[SKIP]` 原因并 `t.Skip`，默认套件零真实子进程、零容器、零 systemd scope。
- 默认 `go test`（Go 1.26）对通过包只输出 `ok`，`[SKIP]` 行需 `-v` 才可见；门禁 `presets-check.sh` 只判 exit 0，行为不变。`-v` 实测输出（节选，8 条真实用例全部 skip）：

```text
[SKIP] TestRealTimeoutTerminatesClient: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/容器）
[SKIP] TestRealTimeoutDeadlineAttribution: …（同上）
[SKIP] TestRealCgroupOOMNoSilentSuccess: …（同上）
[SKIP] TestRealCgroupOOMPidKilledBySignal: …（同上）
[SKIP] TestRealKill9NoSilentSuccess / TestRealKill9SignalEvidence / TestRealENOSPCNoHalfWrite / TestRealContainerStopReadableFailure: …（同上）
```

- 真跑：`KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`（`-v` 观察证据行）。

## 4. 真跑证据（本机 2026-12-01，systemd 259 · cgroup v2）

### 4.1 验收命令与退出码

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-dbmt GOTMPDIR=/tmp/gotmp-dbmt go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 0.008s`（真实用例按门控 skip） |
| 2 | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 14.281s`；`-v` 复跑 `14.369s`，8 个 `TestReal*` 全 PASS；提交后在 HEAD 复跑 `18.638s`（容器停机耗时波动） |
| 3 | `go test ./...` | **0** | 6 个包全 `ok`（根 / internal/mysqlop / internal/plugincfg / tests/boundary / tests/e2e / tests/fault） |
| 4 | `gofmt -l .` / `go vet ./...` | **0** | 无输出 / 无告警 |

真实用例 PASS 明细（`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...`）：

```text
--- PASS: TestRealCgroupOOMNoSilentSuccess (0.14s)
--- PASS: TestRealCgroupOOMPidKilledBySignal (0.10s)
--- PASS: TestRealContainerStopReadableFailure (13.89s)   # 本机有 mysql:8 镜像，真实容器停机也真跑
--- PASS: TestRealENOSPCNoHalfWrite (0.02s)
--- PASS: TestRealKill9NoSilentSuccess (0.00s)
--- PASS: TestRealKill9SignalEvidence (0.00s)
--- PASS: TestRealTimeoutTerminatesClient (0.10s)
--- PASS: TestRealTimeoutDeadlineAttribution (0.10s)
```

### 4.2 超时证据（真实子进程 + 100ms context）

```text
真实超时证据：真实子进程 pid=247917（exec sleep 5）在 100ms context 到期后被终止；
db-mysql.query 返回 E_UPSTREAM（"操作超时（100ms），已终止 mysql 客户端"）；
耗时 101ms（< 2s）；kill(pid,0)=ESRCH；结果体为空
真实超时归因证据：pid=247921 被预算终止；底层错误
"E_UPSTREAM: 操作超时（100ms），已终止 mysql 客户端"
（errors.Is(context.DeadlineExceeded)=true，errors.As(*exec.ExitError)=false）；kill(pid,0)=ESRCH
```

断言面：E_UPSTREAM + `timeoutContract`（「超时」）+ 生产文案「操作超时」「100ms」「已终止 mysql 客户端」；无结果体；耗时 < 2s（若未终止会拖到 5s）；`kill(pid,0)=ESRCH`；归因级排除 `*exec.ExitError`（没有落到信号终止分支）。

### 4.3 cgroup OOM 证据（systemd 用户 scope + 内核 OOM）

实现口径：`systemd-run --user --scope --collect --quiet -p MemoryMax=32M -p MemorySwapMax=0 -- <替身>`。替身在分配内存前把 scope 内 `memory.max` / `memory.swap.max` / cgroup 路径落盘到宿主临时目录（`--collect` 会在 OOM 后立刻回收 scope，证据必须先落盘）；随后 `exec python3` 逐页触碰 100 MiB，保持「插件直接子进程 = 被 OOM 杀死的进程」同一 PID。

```text
真实 cgroup OOM 证据：unit=kore-dbm-cg-oom-246318-1796085983503590014
memory.max=33554432 字节 memory.swap.max=0；db-mysql.query 返回
E_UPSTREAM（"进程被信号 9 终止（signal: killed）"）；真实子进程 pid=246341 已被回收
（kill(pid,0)=ESRCH）；systemd journal 归因：
  kore-dbm-cg-oom-….scope: The kernel OOM killer killed some processes in this unit.
  kore-dbm-cg-oom-….scope: Failed with result 'oom-kill'.
；scope LoadState=not-found 且 cgroup 目录已消失
真实 cgroup OOM 归因证据：… pid=246357 被 SIGKILL（WaitStatus.Signaled=true，底层错误 "signal: killed"）；
systemd journal 归因：…（同上两行）；scope LoadState=not-found 且 cgroup 目录已消失
```

**`MemorySwapMax=0` 是必要的**：本机有 swap（`/swapfile` + `zram0`），只设 `MemoryMax=32M` 时内核把超量匿名页换出，实测 200 MiB 分配完成后 `memory.events` 的 `oom_kill` 仍为 0，无法复现 cgroup 超限；压住 swap 后内核在 32 MiB 处 OOM kill 该进程。

断言面：`killContract`（E_UPSTREAM +「进程被信号 9 终止（signal: killed）」）；无结果体；`kill(pid,0)=ESRCH`；scope 内 `memory.max=33554432`、`memory.swap.max=0`；systemd journal 内核 OOM 归因两行；归因级 `*exec.ExitError` + `WaitStatus.Signaled()==SIGKILL` + 原生 `signal: killed`；scope `LoadState=not-found` 且 cgroup 目录消失。

## 5. 建议 pending 行（本轮未改 `kore/scripts/fault-synthetic-pending.txt`）

现状第 24 行（原文，供对照，**未修改**）：

```text
db-mysql|2026-12-01|v1.1|kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC + docker mysql:8 停机，均由 KORE_REAL_FAULT=1 门控）且合成与真实断言已统一到新契约（0.6.2：信号号 N / ENOSPC→E_INTERNAL「磁盘空间不足」+ 操作提示）；timeout/cgroup 与四方法级注入仍为 mysqlop.NewFaultError(kind)
```

**建议替换为（单行原文，字段 `id|登记日期|期限|理由`，理由内无 `|`）：**

```text
db-mysql|2026-12-01|v1.1|kill/disk/timeout/cgroup 四类真实注入均已落地（真实子进程 kill -9、100ms context 超时+SIGKILL 回收、64 KiB tmpfs 真实 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为 13 方法×四类的 mysqlop.NewFaultError(kind) 方法级映射用例，只证明协议码映射、不证明四类真实性
```

> 行不能删：`tests/fault/` 仍命中 `FAULT_SYNTHETIC_RE`（`helper_test.go` 的 `FaultKind` / `NewFaultError` 等强特征），删除会立刻 `[FAIL]`；本条仍应保留为「方法级合成映射」的披露。四类真实覆盖已补齐，收尾卡更新本行后即完成本轮披露义务。

门禁静态口径自检（复用 `scripts/presets-check.sh` 的 `FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE` 源码执行）：

```text
fault files: 12
missing categories: 无（四类齐全）
synthetic hits（前 6）：errcontract_test.go:7 FaultKind；helper_test.go:49 FaultKind；
helper_test.go:53 NewFaultError；helper_test.go:199 FaultKind；helper_test.go:202 不是真实；helper_test.go:222 FaultKind
suggested line fields: 4 / date ok: True / deadline ok: True / reason contains "|": False
```

> 注：`helper_test.go:202` 的「不是真实」命中来自本轮注释（说明「合成 cgroup 的 E_UNSUPPORTED 不是真实 OOM 的协议码」），该文件本就因 `FaultKind`/`NewFaultError` 命中合成检测，登记状态不变。

## 6. 残余与风险

1. **真实 cgroup OOM 的协议码是 `E_UPSTREAM`（killContract），合成 cgroup 仍是 `E_UNSUPPORTED`**：两者语义不同——合成表示「插件不自己实现 cgroup 限额」，真实 OOM 是内核以 SIGKILL 终结子进程，`execError` 按 WaitStatus 归因。是否把真实 OOM 也映射成 `E_UNSUPPORTED` 属协议裁决，本轮不改（任务卡只要求「可读错误 + SIGKILL + 无残留 scope」）。
2. **cgroup 真实用例依赖环境**：用户 systemd session（`systemd-run --user`）、cgroup v2 限额、可读用户 journal、`python3`。任一缺失时打印复现命令与原文后 skip（不伪造通过）；本机全部具备，已真跑。
3. **cgroup 未用 `mysql:8` 当内存替身**：任务卡允许「替身（或 mysql:8）」，本轮选 python3 替身是为了让 OOM 目标确定（scope 内唯一大内存进程）、取证快（0.1s 级）；`mysql:8` 已由真实容器停机用例覆盖，不作为 OOM 替身。
4. **默认 `go test` 不展开 skip 原文**（Go 1.26 对通过包只打 `ok`）：门控行为未变，`-v` 可核对 8 条 `[SKIP]` 原因；门禁 `presets-check.sh` 只判 exit 0。
5. **pending 行未改**（按任务卡由收尾卡统一改，避免与并发卡冲突），本报告 §5 给出替换原文；`kore/scripts/fault-synthetic-pending.txt` 本轮 `git status` 干净。
6. **真实套件耗时**：容器停机 13.89s（既有，本机 mysql:8 真跑）；新增超时/cgroup 各 ~0.1s。`FAULT_TEST_TIMEOUT=180s` 余量充足。

## 7. 复现命令

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-db-mysql
export GOWORK=off GOCACHE=/tmp/gocache-dbmt GOTMPDIR=/tmp/gotmp-dbmt
mkdir -p "$GOCACHE" "$GOTMPDIR"

# 默认（门控关闭）：只跑合成；真实用例打印 [SKIP] 原因（-v 可见）
go test -count=1 ./tests/fault/...

# 真跑（8 个 TestReal* 全真注入）
KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...

# 全仓
go test -count=1 ./...
```

cgroup 单测手工复现（等价替身）：

```bash
systemd-run --user --scope --collect -p MemoryMax=32M -p MemorySwapMax=0 -- \
  python3 -c 'n=100*1024*1024; b=bytearray(n); b[0::4096]=bytes([1])*(n//4096)'
# 退出码 137（SIGKILL）；journalctl --user 可见
#   "The kernel OOM killer killed some processes in this unit." / "Failed with result 'oom-kill'."
```

## 8. 证据与提交

- commit：`b5870c29d70a59d20f7a7044da22670624611ae0`（短 `b5870c2`），4 files changed（+511 / −3），全部在 `tests/fault/`；`git status --short` 提交后干净。
- 未 push、未 amend、未 `git add .`；未改 `kore/scripts/fault-synthetic-pending.txt`。
- 实测环境：Go 1.26.8、systemd 259（259.9-0ubuntu0.1）、cgroup v2（`cgroup2fs`）、用户 journal 可读、本机 `mysql:8` 镜像可用。
