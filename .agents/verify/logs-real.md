# logs 真实故障注入验收（task-154）

> 状态: 已提交（`kore-plugin-logs` `24c7ccc`）· 日期: 2026-12-01 · 执行: agent `logs-real`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-logs`（只改 `tests/fault/**`；本报告单独提交到 `kore` 仓）
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 b/c/d/e、§6、§7；`scripts/fault-synthetic-pending.txt` 第 29 行 logs 行；`docs/PLUGIN-CATALOG.md:90` 四类口径
> 环境: Linux `7.0.0-44-generic` · systemd 259（用户会话可达）· cgroup v2 · Go 1.26.8 · `unshare -rm` + 64 KiB tmpfs 可用 · `journalctl` PATH 替身可用

## 0. 结论

- **kill / 磁盘满 / cgroup 三类已由合成转真实注入**，全部由 `KORE_REAL_FAULT=1` 门控；默认 `go test` 打印 skip 原文后跳过，skip 不是通过。
- 新增 **6 条真实用例**（1 个公共夹具 + 3 个 `real_*.go`）：真实 SIGKILL × 3（journal tail / journal search / journal download 导出）、真实内核 ENOSPC × 2（导出写盘 / 自动切割历史）、真实 cgroup OOM × 1（journal 读取子进程）。
- **超时仍为存量合成用例**（本卡任务只要求 SIGKILL / ENOSPC / cgroup）；`scripts/fault-synthetic-pending.txt` 的 logs 行继续保留，建议理由行见 §4。
- 三条验收命令 + `go test ./...` + `make check` 均 **exit 0**（见 §5）；默认门控 21 RUN / 15 PASS / 6 SKIP / 0 FAIL，真跑 21 RUN / 21 PASS / 0 SKIP / 0 FAIL。
- 唯一提交 `24c7ccc` **只含 `tests/fault/` 4 个新文件**，未 push、未 amend、未 `git add .`；生产代码、门禁脚本、pending 文件、ADR 均未改。

## 1. 真伪对照（本次新增 vs 存量）

| 类别 | 用例文件 / 测试 | 真伪 | 物理证据（断言的内核/进程事实） |
| --- | --- | --- | --- |
| kill -9 | `tests/fault/real_kill_test.go` · `TestRealKill9JournalctlTailReadableFailure` | **真实** | 生产 `tailJournal` 通过 `exec.CommandContext` 真实拉起 PATH 中的 `journalctl` 替身（替身登记 `$$` 后 `exec sleep 30`）；测试外部 `kill -9` 该 PID；`logs.tail` 返回 `E_UPSTREAM`（「journalctl 读取失败」），结果体为空，`kill(pid,0)=ESRCH` |
| kill -9 | 同上 · `TestRealKill9JournalctlSearchReadableFailure` | **真实** | 生产 `searchJournal` 拉起真实子进程并被外部 `kill -9`；`logs.search` 返回 `E_UPSTREAM`（「journalctl 查询失败」），结果体为空，PID 已回收 |
| kill -9 | 同上 · `TestRealKill9JournalDownloadNoHalfWrite` | **真实** | 生产 `Download → exportLines → tailJournal` 拉起真实子进程并被 `kill -9`；`logs.download` 返回 `E_UPSTREAM`，结果体为空；**导出目录不存在（零半写）**，PID 已回收 |
| 磁盘满 | `tests/fault/real_disk_test.go` · `TestRealENOSPCExportNoHalfWrite` | **真实** | `unshare -rm` 内 64 KiB tmpfs；控制组 512 KiB 写入得到内核 `ENOSPC`；生产 `logs.download` 把 408000 B 导出内容真实写进 `<state>/exports/*.tmp-*`，内核返回 `no space left on device`；`E_INTERNAL`、**exports 目录 0 残留**（占位文件与临时文件均清理） |
| 磁盘满 | 同上 · `TestRealENOSPCMaintainRotationNoHalfWrite` | **真实** | 64 KiB tmpfs 预填到只剩 8 KiB；生产 `logs.maintain` 的 copytruncate 真实复制 16 KiB 活跃日志 → 内核 `ENOSPC`；结果 `Skipped="自动切割复制失败: … no space left on device"`、半成品历史文件 0 残留、活跃文件保持 16384 B（复制失败不截断） |
| cgroup 超限 | `tests/fault/real_cgroup_test.go` · `TestRealCgroupOOMJournalctlReadableFailure` | **真实** | systemd 用户瞬时 scope `MemoryMax=32M` + `MemorySwapMax=0` + `OOMPolicy=continue`；替身 `memory.max=33554432`、`memory.swap.max=0`、`python3` 触碰 128 MiB 触发内核 OOM、子进程退出状态 `137`、`memory.events oom=1 oom_kill=1`；`logs.tail` 返回 `E_UPSTREAM`、结果体为空；scope `not-found` 且 cgroup 目录消失 |
| 超时 | `tests/fault/timeout_test.go`（存量未改） | 合成（如实登记） | 方法级 `context.WithTimeout` 旁证 + `logic.FaultTimeout` 协议码映射；不证明真实慢上游/生产超时 |

新增公共夹具：`tests/fault/real_fault_helper_test.go`（门控、skip 原文打印、真实执行面调用、PID 等待/回收、错误契约、残留枚举）。4 个文件全部 `//go:build linux`；既有 15 条合成用例断言未动。

真实注入的边界（不夸大）：

- kill 类：被杀的**子进程**是生产 `exec.CommandContext("journalctl", …)` 真实启动的 PATH 替身（真实 `journalctl` 无法被稳定地挂住以注入 SIGKILL）；生产调用链、进程创建、`Wait` 回收与错误映射全部是真实代码路径。
- cgroup 类：OOM 发生在生产执行路径拉起的瞬时 scope 内，替身是受控脚本；内核限额、OOM killer、`memory.events`、退出码 137 与 scope 回收都是真实内核/systemd 事实。
- 磁盘类：真实内核 ENOSPC，写入路径是生产 `writeFilePrivate` / `copyFile`，不是错误桩。

## 2. 门控与默认 skip

- 门控变量：`KORE_REAL_FAULT`，只有 `=1` 才真正注入；其余任何值/未设置都在用例开头 `t.Skip`。
- skip 原因用 `fmt.Printf("[SKIP] …")` 主动打印（`-v` 可见），并带门控当前值；默认路径输出原文（6 条）：

```text
[SKIP] TestRealCgroupOOMJournalctlReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealENOSPCExportNoHalfWrite: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealENOSPCMaintainRotationNoHalfWrite: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealKill9JournalctlTailReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealKill9JournalctlSearchReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealKill9JournalDownloadNoHalfWrite: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
```

- 环境依赖不满足时同样是 **skip + 打印原文/复现命令**，不是通过：
  - ENOSPC：`unshare -rm` 不可用 / tmpfs 限额不可用 → 打印 `mount` + `dd` 复现命令；
  - cgroup：无 `systemd-run`/`systemctl`/`python3`、缺 `XDG_RUNTIME_DIR`/`DBUS_SESSION_BUS_ADDRESS`、非 cgroup v2、或预检 `memory.max≠33554432` → 打印复现命令后 skip。
- 本机上述依赖全部具备，`KORE_REAL_FAULT=1` 真跑 **0 skip**；默认门控 **6 skip**（全部为真实用例，不是失败）。
- skip 可见性说明：Go 在非 `-v` 且包内全部通过/跳过时不展示测试输出，skip 原因只能在 `-v` 日志查看；这是 Go 测试框架行为，不是门控静默。

## 3. 真跑证据（2026-12-01 本机）

`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` 原文（6 条真实用例）：

```text
真实 cgroup OOM 证据（journal tail）：scope=/user.slice/user-1000.slice/user@1000.service/app.slice/kore-logs-cgroup-journal-<pid>-<ns>.scope memory.max=33554432 memory.swap.max=0；hog pid=<pid> 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；logs.tail 返回 E_UPSTREAM（"journalctl 读取失败"）；结果体为空；scope 无残留
真实 ENOSPC 证据（导出）：tmpfs 容量 65536 字节；源日志 408000 字节；logs.download 返回 E_INTERNAL（"写入导出文件失败: write …/exports/app-<ts>.log.tmp-<n>: no space left on device"）；exports 目录 0 残留
真实 ENOSPC 证据（切割历史）：tmpfs 容量 65536 字节；活跃日志 16384 字节；logs.maintain 返回 Skipped="自动切割复制失败: write …/app.log.<ts>: copy_file_range: no space left on device"；半成品历史文件 0 残留；活跃文件保持 16384 字节
真实 SIGKILL 证据（journal tail）：生产 tailJournal 拉起真实子进程 pid=<pid> 并 kill -9；logs.tail 返回 E_UPSTREAM（"journalctl 读取失败"）；结果体为空；kill(pid,0)=ESRCH；耗时 5ms
真实 SIGKILL 证据（journal search）：生产 searchJournal 拉起真实子进程 pid=<pid> 并 kill -9；logs.search 返回 E_UPSTREAM（"journalctl 查询失败"）；结果体为空；kill(pid,0)=ESRCH；耗时 5ms
真实 SIGKILL 证据（journal download）：生产 exportLines 拉起真实子进程 pid=<pid> 并 kill -9；logs.download 返回 E_UPSTREAM（"journalctl 读取失败"）；结果体为空；kill(pid,0)=ESRCH；导出目录不存在（零半写）
```

用例计数（`-v` 顶层）：

| 运行 | RUN | PASS | SKIP | FAIL |
| --- | --- | --- | --- | --- |
| 默认（门控关闭） | 21 | 15 | 6（全部为真实用例） | 0 |
| `KORE_REAL_FAULT=1` | 21 | 21 | 0 | 0 |

重复性：

- `KORE_REAL_FAULT=1 … -count=2 ./tests/fault/...` → exit 0（两轮全部 PASS，0.29s）。
- `KORE_REAL_FAULT=1 … -count=5 -run TestRealCgroup ./tests/fault/` → exit 0（5 轮 OOM 全部 PASS，0.44s）。
- 残留复核：`systemctl --user list-units --all --type=scope` 与 `find /sys/fs/cgroup -name 'kore-logs-cgroup-*'` 均无残留（唯一 grep 命中是 DSH 自身命令行文本，已排除）。

## 4. 建议 pending 行（**未改文件**，按任务约束只给建议）

`kore/scripts/fault-synthetic-pending.txt` 第 29 行当前为：

```text
logs|2026-12-01|v1.1|四类方法级断言用 logic.Fault* 合成旗标；同文件真实 SIGKILL(sleep)、/dev/full、context 仅旁证，不命中插件
```

建议下一轮（有写域归属的卡）替换为（四段格式不变，理由内无 `|`）：

```text
logs|2026-12-01|v1.1|kill/disk/cgroup 已真实注入（生产 journalctl 子进程被外部真实 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC 打导出与自动切割历史、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为 timeout 用例与四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性
```

说明：

- 合成用例仍在（`kill_test.go` / `disk_test.go` / `cgroup_test.go` / `timeout_test.go` 的 `logic.Fault*` 方法级矩阵），所以该行**不能删**，只能更新理由；删行需等合成用例移除。
- 新增 4 个真实文件不含 `NewFaultError` / `InjectFault` / `KORE_FAULT` / `FaultKind` / `faultError(` / `logic.Fault[A-Z]` / 「合成故障」等命中词，不会给 G-20 合成检测新增命中；四类取证面由既有文件名/测试名 + 新增 `real_kill_test.go` / `real_disk_test.go` / `real_cgroup_test.go` 覆盖（超时仍由存量 `timeout_test.go` 命中）。
- 本报告未改 `scripts/fault-synthetic-pending.txt`、未改 `scripts/presets-check.sh`（写域仅 `tests/fault/**` 与本文件）。

## 5. 退出码与命令

```text
[1] cd kore-plugin-logs
    GOWORK=off GOCACHE=/tmp/gocache-logsr GOTMPDIR=/tmp/gotmp-logsr \
      go test -count=1 ./tests/fault/...
    → exit 0（21 RUN / 15 PASS / 6 SKIP / 0 FAIL）

[2] KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-logsr GOTMPDIR=/tmp/gotmp-logsr \
      go test -count=1 ./tests/fault/...
    → exit 0（21 RUN / 21 PASS / 0 SKIP / 0 FAIL）

[3] GOWORK=off GOCACHE=/tmp/gocache-logsr GOTMPDIR=/tmp/gotmp-logsr \
      go test -count=1 ./...
    → exit 0（6 包：根 / internal/logic / internal/plugincfg / tests/boundary / tests/e2e / tests/fault）

[附加 1] KORE_REAL_FAULT=1 … -count=2 ./tests/fault/...        → exit 0
[附加 2] KORE_REAL_FAULT=1 … -count=5 -run TestRealCgroup …    → exit 0
[附加 3] make check（gofmt → vet → go test → race）             → exit 0
[附加 4] gofmt -l .                                              → 空
```

工作区范围核对：`git diff --name-only HEAD~1 HEAD` 仅 4 个文件，全部在 `tests/fault/`：

```text
tests/fault/real_cgroup_test.go
tests/fault/real_disk_test.go
tests/fault/real_fault_helper_test.go
tests/fault/real_kill_test.go
```

`git status --short` 干净；未 push、未 amend、未 `git add .`（四个文件逐个精确 add，提交用 `git commit -s` 签 DCO）。

## 6. Commit SHA

- `kore-plugin-logs`：`24c7cccd48a6add2f6abcb38169439b4ac8fdc4f`
  `[agent:logs-real] test(fault): logs 真实故障注入（SIGKILL 替身 / tmpfs ENOSPC / cgroup 32M OOM）`
  4 files changed, 932 insertions(+)；`git show --stat` 只含上述 4 个 `tests/fault/real_*.go`；父提交 `5e47348`。
- `kore`：本报告单独提交（`[agent:logs-real]`），仅 `.agents/verify/logs-real.md`；因报告引用第 1 笔 sha，故单独提交（沿用本仓既定惯例）；未 amend、未 `git add .`。

## 7. 残余与诚实边界

1. **超时仍为合成**：`timeout_test.go` 只验证 `context.WithTimeout` 的 `DeadlineExceeded` 与 `logic.FaultTimeout` 协议码映射，不是真实慢上游/生产超时注入。本卡任务未要求转真，pending 行继续登记（v1.1）。
2. **本仓没有「file 读取子进程」**：`grep -rn 'exec\.' internal/` 只有 `internal/logic/journal.go` 4 处（journalctl），文件来源读取是进程内 `openFile`/`ReadAt` syscall，不存在可被外部 SIGKILL 的生产子进程。未伪造该子进程；kill 类真实注入落在唯一的生产子进程 journalctl 上，file 侧的故障覆盖由 ENOSPC（导出写盘 / 自动切割历史）与「download 被杀后导出零半写」承担。
3. **替身边界**：kill 与 cgroup 用例使用 PATH 上的 journalctl 替身（真实 journalctl 无法被稳定挂住以注入 SIGKILL/OOM）；生产 `exec.CommandContext` 调用链、进程创建、Wait 回收、错误映射是真实代码路径。替身脚本不是生产二进制，这一点如实披露。
4. **ENOSPC 依赖命名空间**：需要 `unshare -rm` + tmpfs 限额；本机可用，缺失宿主会 skip 并打印复现命令，不会假通过。切割场景按生产设计落在 `MaintainResult.Sources[].Skipped`（单来源失败不整体报错），不是 `E_INTERNAL`；断言的是 errno 可读 + 零半写 + 活跃文件不截断，没有为拿 `E_INTERNAL` 改生产语义。
5. **cgroup 依赖用户会话**：需要 systemd 用户管理器、cgroup v2 与 python3；本机可用（scope 无残留）。缺失宿主 skip。
6. **合成方法级矩阵仍在**：四类 × 方法的 `logic.Fault*` 映射用例保留（不删、不放宽），只证明 `checkFault()` 映射，不证明物理真实性；G-20 仍按 WARN（已登记）。
7. **未改**：pending 文件、ADR、QUALITY-GATES、AGENTS、`PLUGIN-CATALOG`、kore 索引/预设、任何生产代码；未 push、未 amend、未 `git add .`。
8. **skip 可见性**：Go 非 `-v` 不展示跳过测试输出；本报告 §2 原文来自 `-v` 运行。
