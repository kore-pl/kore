# app-deploy 真实故障注入验收（task-137）

> 状态: 已提交（app-deploy `411beed`）· 日期: 2026-12-01 · 执行: agent `appd-real`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-app-deploy`（只改 `tests/fault/**`）
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 d / §6、`docs/PLUGIN-CATALOG.md:90` 四类口径、`scripts/fault-synthetic-pending.txt` 的 app-deploy 行
> 环境: Linux `7.0.0-44-generic` · systemd 259（用户会话可达）· cgroup v2 · Go 1.26.8 · `unshare -rm` + 64 KiB tmpfs 可用

## 0. 结论

- **kill / 磁盘满 / cgroup 三类已转真实注入**，全部由 `KORE_REAL_FAULT=1` 门控；默认 `go test` 打印 skip 原因后跳过，skip 不是通过。
- **超时仍为既有合成用例**（本卡任务范围只要求 SIGKILL / ENOSPC / cgroup，未要求真实超时）；`scripts/fault-synthetic-pending.txt` 的 app-deploy 行继续保留，建议理由行见 §4。
- 三条验收命令 + `go test ./...` + `make check` 均 **exit 0**（见 §5）。
- 唯一提交 `411beed` **只含 `tests/fault/` 4 个新文件**，未 push、未 amend、未 `git add .`。

## 1. 真伪对照（本次新增 vs 存量）

| 类别 | 用例文件 / 测试 | 真伪 | 物理证据（断言的内核/进程事实） |
| --- | --- | --- | --- |
| kill -9 | `tests/fault/real_kill_test.go` · `TestRealKill9NoSilentSuccess` / `TestRealKill9SignalEvidence` | **真实** | 真实 docker CLI 替身是 OS 子进程，测试外部 `kill -9`；生产 `DockerClient`/`Runtime` 看到 `signal: killed`，进程 `kill(pid,0)=ESRCH` |
| 磁盘满 | `tests/fault/real_disk_test.go` · `TestRealENOSPCReadableFailure` | **真实** | `unshare -rm` 内 64 KiB tmpfs；控制组 400 KiB 写入 `ENOSPC`，生产 `app-deploy.upload` 解压路径返回含 `no space left on device` 的可读失败 |
| cgroup 超限 | `tests/fault/real_cgroup_test.go` · `TestRealCgroupOOMReadableFailure` | **真实** | systemd 用户瞬时 scope `MemoryMax=32M` + `MemorySwapMax=0` + `OOMPolicy=continue`；128 MiB 触碰触发内核 OOM，`memory.events oom=1 oom_kill=1`、子进程退出 137 |
| 超时 | `tests/fault/timeout_test.go`（存量未改） | 合成（如实登记） | `apop.NewFaultError(FaultTimeout)` 方法级映射；不证明真实超时 |

新增公共夹具：`tests/fault/real_fault_helper_test.go`（门控、skip 打印、真实执行面调用、PID 等待/回收、错误契约）。4 个文件全部 `//go:build linux`，不改变既有 24 个合成用例的断言。

## 2. 门控与默认 skip

- 门控变量：`KORE_REAL_FAULT`，只有 `=1` 才真正注入；其余任何值/未设置都在用例开头 skip。
- skip 原因用 `fmt.Printf("[SKIP] ...")` 主动打印（配 `go test -v` 可见），并带复现命令；`t.Skip` 保留 skip 语义。默认运行输出（原文）：

```text
[SKIP] TestRealCgroupOOMReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealENOSPCReadableFailure: 环境门控未开启：…
[SKIP] TestRealKill9NoSilentSuccess: 环境门控未开启：…
[SKIP] TestRealKill9SignalEvidence: 环境门控未开启：…
```

- 环境依赖不满足时同样是 **skip + 打印原文/复现命令**，不是通过：
  - ENOSPC：`unshare -rm` 不可用 / tmpfs 限额不可用 → 打印 `mount`+`dd` 复现命令；
  - cgroup：无 `systemd-run`/`systemctl`/`python3`、缺 `XDG_RUNTIME_DIR`/`DBUS_SESSION_BUS_ADDRESS`、非 cgroup v2、或预检 `memory.max≠33554432` → 打印复现命令后 skip。
- 本机上述依赖全部具备，`KORE_REAL_FAULT=1` 真跑 **0 skip**。

## 3. 真跑证据（2026-12-01 本机）

真实证据原文（`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...`）：

```text
真实 cgroup OOM 证据：scope=/user.slice/.../kore-appd-cgroup-docker-<pid>-<ns>.scope memory.max=33554432 memory.swap.max=0；hog pid=<pid> 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；app-deploy.list 返回 E_UPSTREAM（"docker 命令失败：Killed"）；结果体为空；scope 无残留
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；app-deploy.upload 返回 E_INVALID（"write <tmpfs>/.staging-*/big.bin: no space left on device"）；应用目录未创建、暂存残留 0 项
真实 SIGKILL 证据（方法级）：真实替身 pid=<pid> 被 kill -9；app-deploy.deploy 返回 E_UPSTREAM（"docker 命令失败：signal: killed"）；结果体为空；kill(pid,0)=ESRCH
真实 SIGKILL 归因证据：pid=<pid> 被 SIGKILL；生产 DockerClient 返回 "E_UPSTREAM: docker 命令失败：signal: killed"；kill(pid,0)=ESRCH
```

用例计数（`-v` 顶层）：

| 运行 | RUN | PASS | SKIP | FAIL |
| --- | --- | --- | --- | --- |
| 默认（门控关闭） | 28 | 12 | 4（全部为真实用例） | 0 |
| `KORE_REAL_FAULT=1` | 28 | 16 | 0 | 0 |

## 4. 建议 pending 行（**不改清单**，按任务约束只给建议）

`kore/scripts/fault-synthetic-pending.txt` 中 app-deploy 行当前为：

```text
app-deploy|2026-12-01|v1.1|四类方法级注入共用 apop.NewFaultError(kind)；artifact_test.go 的真实只读数据根仅旁证，不覆盖四类命名用例
```

建议下一轮（有写域归属的卡）替换为：

```text
app-deploy|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

说明：

- 合成用例仍在（`kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go` 的 `assertFault`），所以该行**不能删**，只能更新理由；删行需等合成用例移除。
- 新增 4 个真实文件不含 `NewFaultError` / `InjectFault` / `FaultKind` / 「合成故障」等命中词，不会触发 G-20 合成检测；四类取证面由 `real_kill_test.go` / `real_disk_test.go` / `real_cgroup_test.go` 文件名 + 测试名 + 内容关键词覆盖（超时仍由存量 `timeout_test.go` 命中）。
- 本报告未改 `fault-synthetic-pending.txt`、未改 `scripts/presets-check.sh`（写域仅 `tests/fault/**` 与本文件）。

## 5. 退出码与命令

```text
[1] cd kore-plugin-app-deploy
    GOWORK=off GOCACHE=/tmp/gocache-appd GOTMPDIR=/tmp/gotmp-appd \
      go test -count=1 ./tests/fault/...
    → exit 0

[2] KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-appd GOTMPDIR=/tmp/gotmp-appd \
      go test -count=1 ./tests/fault/...
    → exit 0

[3] GOWORK=off GOCACHE=/tmp/gocache-appd GOTMPDIR=/tmp/gotmp-appd go test -count=1 ./...
    → exit 0（5 包：根 / internal/apop / tests/boundary / tests/e2e / tests/fault）

[附加] gofmt -l . → 空；go vet ./... → exit 0；make check → exit 0
```

工作区范围核对：`git diff --name-only HEAD~1 HEAD` 仅 4 个文件，全部在 `tests/fault/`：

```text
tests/fault/real_cgroup_test.go
tests/fault/real_disk_test.go
tests/fault/real_fault_helper_test.go
tests/fault/real_kill_test.go
```

`git status --short` 干净；未 push、未 amend、未 `git add .`（四个文件逐个精确 add，提交用 `git commit -s -m ... -- <四个精确路径>`，`-s` 满足仓内 DCO 约定）。

## 6. Commit SHA

- app-deploy：`411beed28ff1b9fac2913af89ec0fa38af58c96c`
  `[agent:appd-real] test(fault): app-deploy 真实故障注入（SIGKILL 替身 / tmpfs ENOSPC / cgroup 32M OOM）`
  4 files changed, 796 insertions(+)；`git show --stat` 只含上述 4 个 `tests/fault/real_*.go`。
- 本报告在 `kore` 仓另以 `[agent:appd-real]` 提交（同一 agent 归属；报告自身无法自引用 sha）。

## 7. 残余与风险

1. **超时仍为合成**：本卡未要求真实超时；pending 行继续登记，等 v1.1 或后续卡补真实慢上游/context 超时。
2. **合成方法级矩阵仍在**：四类 × `deploy` / `list` / `remove` 的 `NewFaultError` 映射用例保留（不删、不放宽），只证明 `classify()` 映射，不证明物理真实性；G-20 仍按 WARN（已登记）。
3. **ENOSPC 的错误码语义**：解压落盘失败当前映射为 `E_INVALID`（`extractInto` 对解压错误统一 `invalid`），不是 `E_INTERNAL`。本次只断言「可读 + 无半成品 + errno 原文」，未改业务代码（写域仅 tests/fault）；错误码是否该改为 `E_INTERNAL` 建议另卡评估。
4. **环境依赖**：cgroup 用例依赖 systemd 用户会话 + cgroup v2，ENOSPC 用例依赖 `unshare -rm` + tmpfs；不满足时 skip 并打印复现命令（不伪装通过）。本机三类均真跑通过；换宿主需看 skip 输出判断「真跑」是否覆盖三类。
5. **未覆盖**：`e2e` 真实 docker 部署（`KORE_APP_E2E`）不在本卡范围；cgroup 只验证内存 OOM 一类限额，未做 pids.max/CPU 限额。
