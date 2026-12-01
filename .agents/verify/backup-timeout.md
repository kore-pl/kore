# task-153 验收报告：backup 超时真实注入（真实子进程 sleep 5 + 生产最小超时预算）

> 执行 agent：`[agent:backup-timeout]` · 日期：2026-12-01 · 仓：`kore-plugin-backup`（`main`）
> 写域：`kore-plugin-backup/tests/fault/**`、`kore/.agents/verify/backup-timeout.md`（本报告）
> 依据：task-153、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 d/e、§1.3、§7 条件 1、`scripts/fault-synthetic-pending.txt` backup 行、既有真实用例（`real_kill_test.go` / `real_disk_test.go` / `real_cgroup_test.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §6 给建议行）；未 push / 未 amend / 未 `git add .`；**仓库生产代码零改动**（超时预算仅测试构建 `-overlay` 注入，边界见 §2）

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 超时转真 | ✅ 真实子进程被生产最小预算终止 | 生产 `backup.create` → `dumpDatabase` → `exec.CommandContext` 拉起 mysqldump 替身（`exec sleep 5`）；1s 预算到点后 Go `os/exec` 终止并由生产 `Wait` 回收；返回 `E_UPSTREAM`「mysqldump 超过 1s 未完成，已终止」 |
| 进程回收 | ✅ `kill(pid,0)=ESRCH` | 替身把 `$$` 写入 `runner.pid`，`exec` 保证 PID 即生产 runner 启动并 Wait 的那个进程；用例在结果返回后断言 ESRCH |
| 无半成品 | ✅ 归档/staging/sidecar 零残留 | 备份目录只剩 `.jobs/` 的 1 条 `failed` 记录，错误文本与协议错误同源；`.stage-*`、`*.tar*`、`*.sha256`、`*.meta.json` 均无 |
| 默认门控 | ✅ skip 打印原文、exit 0 | 未设 `KORE_REAL_FAULT` 时父/子用例均 `[SKIP]`（原文见 §4），不碰真实子进程 |
| 真跑 | ✅ exit 0（`-count=2` 亦 0） | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` 1.287s；两条超时证据均 PASS |
| 全量 | ✅ exit 0 | `go test ./...` exit 0；`go vet ./...` exit 0 |
| 改动范围 | ✅ 仅 `tests/fault/` | `git show --name-only 83b81e1` = `tests/fault/real_timeout_test.go`、`tests/fault/real_fault_helper_test.go` |
| pending | ✅ 未改文件 | 建议行见 §6，由持写域任务落库 |
| 残余合成 | ⚠️ `TestTimeoutFault` 与 12 方法×四类矩阵 | 见 §8；pending 行不能删 |

**一句话结论**：backup 的 timeout 从「进程内 `NewFaultError(FaultTimeout)` 协议码映射」升级为「真实子进程 + 生产 `exec.CommandContext` 真实 deadline 终止 + 生产 Wait 回收 + 可读 `E_UPSTREAM` + 零半成品」；因生产硬超时是 30 分钟常量，最小预算 1s 仅在测试构建以 `-overlay` 注入（仓库生产代码零改动，见 §2），默认 `go test` 只 skip，`KORE_REAL_FAULT=1` 真跑 exit 0。

## 1. 真伪矩阵（四类）

| 类别 | 改造前（存量合成） | 本卡后的真实证据 | 用例 | 关键断言 |
| --- | --- | --- | --- | --- |
| kill -9 | —（task-132 已真） | 真实子进程被外部 `kill -9` | `TestRealKill9MysqldumpReadableFailure` | 未改 |
| 磁盘满 | —（task-132 已真） | 64 KiB tmpfs 真实内核 ENOSPC | `TestRealENOSPCNoHalfWrite` | 未改 |
| cgroup | —（task-132 已真） | systemd 用户 scope 真实内核 OOM | `TestRealCgroupOOMMysqldumpReadableFailure` | 未改 |
| **超时** | `TestTimeoutFault` → `faultExecutor{FaultTimeout}` → `NewFaultError`，只证明 `classify()` 映射 | 生产 runner 拉起真实子进程 `exec sleep 5`；生产最小预算 1s 到点后 `os/exec` 终止、生产 `Wait` 回收；`dumpError` 的 `context.DeadlineExceeded` 分支产出 `E_UPSTREAM` | `TestRealTimeoutMysqldumpMinimalBudget`（父）+ `...Child`（最小预算构建内实跑） | 错误码 `E_UPSTREAM` +「mysqldump 超过 1s 未完成，已终止」；**不得**含「退出码」；无结果体；耗时 ∈ [1s, 4s)；`kill(pid,0)=ESRCH`；归档零残留 + `.jobs/` failed 记录含同一原因 |

覆盖口径：真实用例按**执行路径**取证（`backup.create` → `realFS.Create` → `dumpDatabase` → 生产 `exec.CommandContext`），不在 12 个方法上重复制造同一物理故障；方法级 12 方法×四类 `NewFaultError` 矩阵**原样保留**（协议码回归，不是物理证据）。

## 2. “生产最小超时预算”与 `-overlay` 边界（先说不藏）

1. **生产硬超时是 30 分钟常量**：`internal/backupop/dbdump.go:27` `dbDumpTimeout = 30 * time.Minute`（与 `ScheduleDefaultTimeoutS=1800` 对齐），`dbdump.go:123` 用它构造 `context.WithTimeout`，`dbdump.go:191` 在 `DeadlineExceeded` 时产出超时文案。直接等 30 分钟才能触发，超出 ADR-0072 判据② 的单仓 180s 实跑上限。
2. **生产契约允许的最小预算是 1s**：`internal/backupop/schedule.go:34` `ScheduleMinTimeoutS = 1`（与内核 scheduler `timeout_s` 下限、协议 `pluginapi.MinTimeoutMS=1000` 同口径）。本用例把该值定义为 `realTimeoutMinBudget = time.Duration(backupop.ScheduleMinTimeoutS) * time.Second`。
3. **注入方式**：父用例读取生产源文件，把 `dbDumpTimeout = ...` 赋值**恰好一处**替换为 `time.Duration(1000000000)`，写入临时文件，再用 `go test -overlay=<temp overlay>` 拉起子进程。**仓库文件零改动**；替换命中 0 处或多处直接 FAIL（生产常量形状变化时用例会响，不会悄悄失去约束）。
4. **这证明了什么 / 没证明什么**：证明生产超时分支（`exec.CommandContext` + `dumpError` + job 记录 + staging 清理）在真实 deadline、真实子进程、真实回收下成立；**没有**证明 30 分钟默认时长本身会到点（没有等 30 分钟），也**不是**测试自建 runner——runner 是生产 `dumpDatabase`，唯一替换的是预算数值。若后续生产把超时改成可配置项（如 `Options` 字段/env），应删除 `-overlay` 注入、直接传最小预算，本边界随之消失。
5. **不把注入说成生产配置**：pending 建议行与结论都明写「1s 仅在测试构建注入、仓库生产代码零改动」，不写成「生产已支持 1s 超时」。

## 3. 断言强度（为什么不是假通过）

- **父用例**：子进程退出码 0 之外，必须命中 `--- PASS: TestRealTimeoutMysqldumpMinimalBudgetChild` 且输出含「真实超时证据」；出现 `--- SKIP` 或 `-run` 未命中（同样 exit 0）即 FAIL。
- **子用例**：先由替身 `runner.pid` 证明生产 runner 真的拉起了真实子进程；`requireReadableFailure` 要求 `raw==nil`、`E_UPSTREAM`、message 含 `mysqldump` 与完整超时文案；再断言 message **不含「退出码」**（排除信号死亡分支）、耗时 ≥1s（预算真的等满）且 <4s（远早于 `sleep 5` 自然退出）；随后 `kill(pid,0)=ESRCH`；最后 `requireNoArchiveResidue` 断言只剩 `.jobs/` 且 failed 记录含 `mysqldump` + `未完成`。
- **替身 stderr 不参与文案**：超时文案来自生产 `dumpError` 的 `ctx.Err()` 分支，不是替身输出拼接。

## 4. 门控与 skip 原文

门控常量：`KORE_REAL_FAULT`，只有值为 `"1"` 才真跑（`tests/fault/real_fault_helper_test.go`）。

默认 `-v` 输出原文（未设门控；不加 `-v` 时 `go test` 只显示 `ok`，skip 原因走测试 stdout）：

```text
[SKIP] TestRealTimeoutMysqldumpMinimalBudget: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程与超时预算/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealTimeoutMysqldumpMinimalBudgetChild: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程与超时预算/内核 ENOSPC/cgroup OOM）
```

- 子用例在父用例进程内、无 `KORE_BACKUP_REAL_TIMEOUT_CHILD=1` 时打印专用 skip：「该子用例只由父用例 … 以 -overlay 最小预算拉起」，属设计内跳过，不是失败。
- 环境不具备时（`go` 不在 PATH、`sleep` 缺失）父/子用例 skip 并打印复现命令；**skip 不是通过**，真实注入由 `KORE_REAL_FAULT=1` 命令单独验收。

## 5. 真跑取证（2026-12-01 本机）

命令与退出码（工作目录 `kore-plugin-backup`；前三条按任务卡验收口径）：

| # | 命令 | 退出码 | 结果摘要 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-bkt GOTMPDIR=/tmp/gotmp-bkt go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 0.014s`，真实用例全部带原因 skip |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-bkt GOTMPDIR=/tmp/gotmp-bkt go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 1.287s`；超时/ kill / ENOSPC / cgroup 真实用例全 PASS |
| 3 | `KORE_REAL_FAULT=1 … go test -count=2 -v -run 'TestRealTimeoutMysqldumpMinimalBudget' ./tests/fault/` | **0** | 两轮均 PASS（1.15s / 1.16s），防一次性偶然通过 |
| 4 | `go test ./...` | **0** | 根包 / backupop / plugincfg / boundary / fault 全 ok |
| 5 | `GOWORK=off … go vet ./...`（附加门禁） | **0** | 无告警 |

真实超时证据（连续两轮的 `-v` 原文，节选）：

```text
真实超时证据：生产 runner 拉起真实子进程 pid=3173419（exec sleep 5），生产最小预算 1s 到点后由 os/exec 终止并由生产 Wait 回收；backup.create 返回 E_UPSTREAM（"mysqldump 超过 1s 未完成，已终止"）；耗时 1.014s（< 4s）；kill(pid,0)=ESRCH；归档零残留（仅 .jobs/ 失败记录："upstream: mysqldump 超过 1s 未完成，已终止"）
--- PASS: TestRealTimeoutMysqldumpMinimalBudget (1.15s)
真实超时证据：生产 runner 拉起真实子进程 pid=3173752（exec sleep 5），生产最小预算 1s 到点后由 os/exec 终止并由生产 Wait 回收；backup.create 返回 E_UPSTREAM（"mysqldump 超过 1s 未完成，已终止"）；耗时 1.021s（< 4s）；kill(pid,0)=ESRCH；归档零残留（仅 .jobs/ 失败记录："upstream: mysqldump 超过 1s 未完成，已终止"）
--- PASS: TestRealTimeoutMysqldumpMinimalBudget (1.16s)
```

同轮既有真实用例（未改，回归通过）：

```text
真实 cgroup OOM 证据（mysqldump）：scope=… memory.max=33554432 memory.swap.max=0；hog pid=3168824 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；backup.create 返回 E_UPSTREAM（"mysqldump 退出码 137: Killed"）…
真实 ENOSPC 父进程核对：子用例在 unshare -rm 命名空间内 exit 0 且带证据标记；末行：PASS
真实 SIGKILL 证据：生产 runner 拉起真实子进程 pid=3168851 并 kill -9；backup.create 返回 E_UPSTREAM（"mysqldump 退出码 -1: …"）
```

## 6. 建议 pending 行（**未改文件**，仅供 task 执行者落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 backup 行（第 21 行）：

```text
backup|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（…）；残留合成为超时用例与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明超时真实性
```

建议替换为（行保留，理由按实测更新；四段格式 `id|日期|期限|理由` 不变，理由内无 `|`）：

```text
backup|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM）；timeout 真实注入已落地（真实子进程 sleep 5 由生产 exec.CommandContext 以生产最小预算 1s 终止并回收，因生产硬超时 30m 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 TestTimeoutFault 与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明物理真实性
```

**不能删行的理由**：`tests/fault/timeout_test.go` 的 `TestTimeoutFault`（`FaultKind` 映射）与 `helper_test.go` 的 12 方法×四类矩阵仍在，按 ADR-0072 §1.3/§7，只有「真实注入补齐且合成用例可移除」才删行；本卡只补真实注入，未删既有合成用例。

## 7. 提交

| # | 仓 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-backup` | `83b81e16696106950994681c9f3505da37b95ced`（`83b81e1`，父 `ffd9afaa8acf7ca8b9c7653693ff4febcac32595`）`[agent:backup-timeout] test(fault): 新增备份超时真实注入（真实子进程 sleep 5 + 生产最小预算 1s，KORE_REAL_FAULT 门控）` | 2 files / +192 −1：`tests/fault/real_timeout_test.go`（新增 191 行）、`tests/fault/real_fault_helper_test.go`（skip 原因补「超时预算」，1 行）；`git commit -s` 签 DCO；未 push / 未 amend / 未 `git add .` |
| 2 | `kore` | 本报告提交（sha 由 `git log -1 --format=%H -- .agents/verify/backup-timeout.md` 回读） | 仅本文件；未 push / 未 amend / 未 `git add .` |

- **diff 边界**：`kore-plugin-backup` 侧 `git show --name-only 83b81e1` 只含 `tests/fault/`；生产代码、既有合成断言、`go.mod`、门禁脚本、pending 文件均未改；提交后工作区 clean。
- 未 push（任务卡要求）。

## 8. 残余与诚实边界

1. **预算注入边界（最重要）**：生产 `dbDumpTimeout` 是 30 分钟常量，本用例没有等 30 分钟，也没有改仓库生产代码；1s 是生产契约允许的最小值，经 `go test -overlay` 只在测试构建注入。这证明超时**分支与回收/清理行为**，不证明「30m 默认时长到点」这一时长本身。若生产后续新增可配置预算字段，应改为直接传 1s 并删除本注入逻辑。
2. **`TestTimeoutFault` 合成用例仍在**：未删、未改；pending 行必须保留（§6）。
3. **12 方法×四类矩阵仍是合成**：只证明 `classify()` 协议码映射，不是物理真实性。
4. **环境依赖**：父用例需要 PATH 中有 `go`（`-overlay` 构建子进程）；子用例需要 `sleep`。缺失时 skip 并打印复现命令——skip 不是通过。
5. **子用例在真实运行中按设计 skip**：父用例已经用 `-overlay` 子进程完成实跑；`go test -v` 里看到 `--- SKIP: ...Child` 不是失败，而是父/子分工的可见痕迹。
6. **超时归因依赖 `ctx.Err()`**：断言「不含退出码」锁定了当前 `dumpError` 的超时优先分支；若生产改为 `errors.Is(runErr, context.DeadlineExceeded)` 或 `WaitStatus` 归因，需同步收紧/调整断言（信息更准确，不放宽）。
7. **未改 `scripts/fault-synthetic-pending.txt`**：按任务卡「不改 pending 文件」执行；落库与门禁复跑由持写域任务完成。
