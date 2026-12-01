# cron 真实故障注入验收报告（task-162 / cron-real）

> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未改生产代码；未改既有合成用例断言；未 push / 未 amend / 未 `git add .`（kore-plugin-cron 内精确 `git add <file>` + `git commit -s`）。改动面 = kore-plugin-cron `tests/fault/` 5 个新文件。
> 依据：task-162、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1（判据② a–e）、§7 复审条件 1、`scripts/fault-synthetic-pending.txt` cron 行、兄弟仓真跑范式（backup `real_*` / monitor `real_cgroup` / redis）。

## 1. 结论

**四类真实故障注入全部落地并通过真跑**（KORE_REAL_FAULT=1 门控，默认 `go test` 打印 skip 原文后跳过）。cron pending 原文「无真实 SIGKILL/ENOSPC/cgroup 写入」已不再成立；合成残留收窄为既有四类 `Store.InjectFault` 方法级矩阵（未动）。提交 `9c8d81cd714d8adfbac3c93704c2bb2a930adcdd`（develop，5 文件 +1203 行，diff 仅 tests/fault）。

## 2. 新增用例与真伪（全部 `//go:build linux`）

| 用例 | 生产路径 | 物理注入 | 关键断言（真跑实测） |
| --- | --- | --- | --- |
| `TestRealKill9ScheduledCommandManualRun` | `store.Run` → `executeEntry`（`exec.CommandContext(/bin/sh -c)`，进程组 + WaitDelay） | 计划命令替身（写 PID 文件 + `exec sleep 5`）被外部 `kill -9` | `RunResult.ExitCode=137`（本机 dash 不做 exec 优化，sh 上报 128+9）、`TimedOut=false`、Output 保留替身 stderr 原文、runlog `exit_code=137 mode=manual`、`kill(pid,0)=ESRCH` |
| `TestRealKill9ScheduledCommandWrapperRun` | 生产包装命令 `croncore.RunTaskMode`（定时执行面） | 同上替身被外部 `kill -9` | 包装命令退出码 137、runlog `exit_code=137 mode=scheduled timed_out=false`、输出原文保留、回收 ESRCH |
| `TestRealENOSPCStateWriteNoHalfWrite` | `commit→saveBackup`（备份写）+ `appendRunLog`（journal 追加） | `unshare -rm` + 64 KiB tmpfs 真实写满（控制组：新建文件写入必得 ENOSPC + statfs ≤128 KiB） | `cron.add` → `ErrIO` + "写备份文件失败: … no space left on device"；crontab 零半写、备份目录零残留；`cron.run` 任务本身成功（ExitCode=0）但 `RunResult.LogError` 上报 runlog 追加 ENOSPC 原文、runlog 零半截行 |
| `TestRealCgroupOOMWrapperTaskRun` | 真实构建插件二进制的生产包装模式（`<bin> __task-run <runlog> <name> <command>`） | `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue`，scope 内 python3 触碰 128 MiB → 内核 OOM SIGKILL | 内核事实：scope 内 `memory.max=33554432`、`memory.swap.max=0`、`memory.events oom_kill=1`、hog 退出 137；生产：包装命令退出 137、runlog `exit_code=137 mode=scheduled`、`py_pid` 取自 runlog output_head（生产产物）且回收 ESRCH、scope cgroup 目录无残留 |
| `TestRealTimeoutSlowCommandManualRun` | `store.Run`（调用方 context 预算——生产 dispatch 同机制传 65s） | 真实慢命令 `exec sleep 5` + 调用方 100ms 预算 | `TimedOut=true`、`ExitCode=-1`（进程组被信号终止）、耗时 101ms（≥预算且 ≪ sleep 5）、runlog `timed_out=true`、回收 ESRCH |
| `TestRealTimeoutWrapperProductionBudget` | `<bin> __task-run`（定时执行面，生产硬超时 `taskRunTimeout=1h` 常量） | `go build -overlay` 测试构建把该常量覆盖为 1s（仓库文件零改动、断言不放宽，同 backup task-153 口径） | 进程退出码 124、runlog `exit_code=124 timed_out=true mode=scheduled`、耗时 1.005s（≥1s 且 ≪ sleep 5） |

## 3. 门控与退出码（验收命令逐条实测）

| 命令 | 退出码 | 说明 |
| --- | --- | --- |
| `GOWORK=off GOCACHE=/tmp/gocache-cron GOTMPDIR=/tmp/gotmp-cron go test -count=1 ./tests/fault/...` | **0** | 26 条既有合成用例 PASS；6 条真用例全部 `--- SKIP` 且默认输出可见 `[SKIP] <name>: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例…`（skip 打印原文，静默跳过与真通过可区分） |
| `GOWORK=off GOCACHE=/tmp/gocache-cron GOTMPDIR=/tmp/gotmp-cron KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` | **0** | 0 skip：6 条真用例全 PASS（真跑证据见各用例 `真实…证据` 日志行），合成 26 条同过 |
| `GOWORK=off GOCACHE=/tmp/gocache-cron GOTMPDIR=/tmp/gotmp-cron go test ./...` | **0** | 全仓（含 tests/boundary / tests/e2e）绿 |
| `make check`（gofmt→vet→test→race） | **0** | 仓门禁口径，含 `-race ./tests/boundary/...` |
| `git diff HEAD~1 --stat` | — | 仅 5 个新文件（tests/fault），无既有文件改动 |

## 4. 提交

- 仓：kore-plugin-cron（develop）
- SHA：`9c8d81cd714d8adfbac3c93704c2bb2a930adcdd`
- Message：`[agent:cron-real] test(fault): cron 故障转真（真实 SIGKILL/ENOSPC/cgroup OOM/双路径真超时，KORE_REAL_FAULT=1 门控默认 skip）`（`-s` 签 DCO）
- 文件：`tests/fault/real_fault_helper_test.go`、`real_kill_test.go`、`real_disk_test.go`、`real_cgroup_test.go`、`real_timeout_test.go`
- 未 push、未 amend；kore 仓仅新增本验收报告（未提交），pending 清单未动。

## 5. pending 建议行（不改文件，待 lead/architect 按 ADR-0072 §7-1 裁决）

原行（`scripts/fault-synthetic-pending.txt`）：

```text
cron|2026-12-01|v1.1|四类共用 Store.InjectFault(croncore.Fault*) 测试钩子，无真实 SIGKILL/ENOSPC/cgroup 写入
```

建议替换为：

```text
cron|2026-12-01|v1.1|kill/ENOSPC/cgroup/timeout 真实注入均已落地（真实子进程 kill -9 经 /bin/sh 上报 137 双路径、64 KiB tmpfs 真实内核 ENOSPC 打备份与 runlog 双落盘面、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢命令经调用方 context 预算与 -overlay 1s 生产 taskRunTimeout 终止并回收，均由 KORE_REAL_FAULT=1 门控）；残留合成为四类 Store.InjectFault 方法级矩阵，只证明 preflight 错误映射、不证明物理真实性
```

## 6. 残余与发现（真实优先，如实披露）

1. **真实 OOM 暴露的生产语义（新发现）**：定时命令内 hog 被内核 OOM 杀掉后，若命令在 hog 之后还有收尾命令，sh 以最后一条命令的退出状态结束 → 生产 wrapper 把整次执行记成 `exit_code=0`，仅 runlog `output_head` 里的 "Killed" 留痕（实测确认，见用例注释）。本用例以 `exit $st` 结尾让 sh 以 hog 的 137 退出，使失败在生产面上可见；该语义是 sh/cron 生态固有（系统 cron 同样如此），非本插件缺陷。若产品侧希望 OOM 后更醒目，属后续改进议题，不在本卡范围。
2. **`systemd-run --scope` 参数展开**：按 systemd.exec 规则 `$$`→字面 `$`（实测）。用例用 python 自打印 `py_pid` 规避。生产上 cron wrapper 由系统 cron 拉起、不经 systemd-run，不受影响；仅测试注入通道需注意。
3. **python stdout 块缓冲**：hog 的 `print(py_pid)` 若无 `flush=True` 会在 SIGKILL 时丢失（实测）；用例已加 flush。这是「被杀进程丢缓冲输出」的通用事实，runlog 的 output_head 只能拿到已刷出的部分。
4. **预算口径**：手动路径预算=调用方 context（dispatch 常量 65s，本用例取调用方 100ms 驱动同一生产终止机制）；定时路径预算=生产 `taskRunTimeout` 常量，经 `-overlay` 在测试构建内覆盖为 1s（仓库零改动）。两者都是生产机制的真实驱动，值为测试选择，无断言放宽。
5. **ENOSPC 打点阶段**：`cron.add` 的 ENOSPC 打在备份写阶段（生产 commit「先备份后写回」顺序使然）；crontab 写回阶段由 tests/boundary/resource_test.go 的 RLIMIT_FSIZE=0（EFBIG，同一 write(2) 失败路径）覆盖，两套互补不重复。备份目录经 `KORE_CRON_BACKUP_DIR` 显式钉在满载 tmpfs（解析优先级：显式配置最高，与生产一致）。
6. **环境依赖**：unshare -rm / systemd 用户会话 / cgroup v2 / python3 / go 不具备时逐项 skip 并打印复现命令与原文（skip 不是通过）；本机四类全可行。
7. **合成残留**：既有四类 `Store.InjectFault(croncore.Fault*)` 方法级矩阵用例未动、仍在 pending 登记（WARN 层）；本卡只加真实层，未删合成层。
