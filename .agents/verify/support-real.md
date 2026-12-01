> 状态: delivered · 归属: support-real（task-171；lead 派发）· 更新: 2026-12-01
> 任务: 三仓（`kore-plugin-discover` / `kore-plugin-process` / `kore-plugin-terminal`）各补至少两类真实故障注入（`KORE_REAL_FAULT=1` 门控）：真 SIGKILL（真实子进程/探测目标被杀）+ 真 ENOSPC（tmpfs 打自有写路径）；可行则补 cgroup/timeout。terminal 的 kill 从「旁证」升级为「杀生产 shell 替身并断言可读错误」。
> 执行契约: 真实优先；skip 打印原文；**不改 pending**（`kore/scripts/fault-synthetic-pending.txt` 未动，建议行见 §4）。
> 关联: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md)（判据② 口径与 v1.1 真实注入复审条件）、task-162 cron/backup/app-deploy 真实注入样板（`real_*_test.go` 命名与父/子 unshare 模式同源）。

# support-real · task-171 三仓真实故障注入验收报告

## 1. 结论速览

| 仓 | 新增真实注入 | 生产面缺失（不补伪真实） | 门控 | gate | 真跑 | 全量 | commit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| discover | kill + timeout | disk（插件零落盘点）、cgroup（无限额面） | `KORE_REAL_FAULT=1` | 0 | 0 | 0 | `604c15e` |
| process | kill + disk | cgroup（无限额面）、timeout（方法无 context 预算） | 同上 | 0 | 0 | 0 | `2ba89a2` |
| terminal | kill + disk + timeout | cgroup（无 cgroup 逻辑面） | 同上 | 0 | 0 | 0 | `40bdfee` |

- 每仓新增文件全部落在 `tests/fault/`（discover +3 文件 463 行、process +3 文件 491 行、terminal +4 文件 621 行），零既有文件改动；三仓各 1 次提交、未 push、未 amend、未 `git add .`。
- 存量模拟注入用例（`NewFaultError` / `InjectFault` 协议码映射面）全部保留，判据②的四类静态面与实跑面不受影响。
- 真实用例命名沿用 task-162 家规（`real_*_test.go` + `TestReal*`），全部带 `KORE_REAL_FAULT` 门控；**本卡未改动** `scripts/fault-synthetic-pending.txt`（契约：不改 pending），建议行见 §4，由 lead/scribe 裁决后更新。

## 2. 门控与 skip 原文

- 门控实现与 cron/backup/app-deploy 样板一致：`requireRealFault(t)` 检查 `KORE_REAL_FAULT`，非 `"1"` 时 `fmt.Printf("[SKIP] %s: %s\n", ...)` + `t.Skip(reason)` 双通道打印原因（含当前变量值与可复现口径）。
- **事实核对**：skip 原文在 `go test -v`（或用例失败）时可见；默认无 `-v` 且包全绿时 go 工具链不回显通过包的标准输出——cron 样板注释里「默认输出可见」的说法在 go1.26 下不成立，本套件行为与其代码一致（双通道打印），如实记录。
- 真实模式下若宿主环境不具备（如 user+mount 命名空间不可用），走 `skipRealFault` 打印可复现命令与原文后 skip；父用例对子用例输出做「--- PASS + 证据标记 + 无 --- SKIP」三重核对，**skip 不等于通过**。
- 本机环境实探：`unshare -rm` tmpfs ENOSPC 探测 `PROBE-ENOSPC-OK`（exit 0）；`KORE_REAL_FAULT` 默认未设置。

## 3. 真实注入逐仓证据

### 3.1 discover（commit `604c15e`，3 文件 +463 行）

生产执行面结论：`hostSource` 只读（`hostFS` 只提供 stat/read/glob，logger 只写 stderr），**插件零落盘点 → ENOSPC 无自有写路径可打；无限额面 → cgroup 无处生效**。因此第二类真实注入落在 timeout（生产 `newExecRunner` 的 exec.CommandContext 预算），两类合计覆盖 kill + timeout。

1. `TestRealKill9ProbeTargetKilledAndObserved`（真 SIGKILL，探测目标被杀）：
   - 替身 = `/usr/bin/sleep` 复制为 `memcached` 放进探测 PATH 后 exec 300 → `/proc/<pid>/comm=memcached`（测试侧先验证身份）；探测目标选 catalog 的 memcached 条目（本机无 memcached 进程、11211 端口空闲，前置核对命中即 skip）。
   - 生产 `discover.services`（真实 /proc comm 扫描 + /proc/net/tcp + runningDecision）认出替身：`running=true`。
   - `kill -9` + 父进程 `Wait` 回收（kill(pid,0)=ESRCH）→ 复扫：bin 恒在而 comm 消失 → `found=true`、`running=false`，可读文案 `未检测到 Memcached 宿主进程，且宿主 11211 端口未监听`——running 翻转只能来自真实 comm 扫描，归因干净。
   - 实跑证据：`生产 /proc 扫描认出替身 pid=… comm=memcached → id=memcached running=true（source="process"）`（前置态）；死亡复扫文案如上。
2. `TestRealTimeoutSlowVersionProbeAbortsReadable`（真超时，整体预算面）：
   - 替身 = `caddy` 脚本（PathDirs 命中即触发生产版本探测，无 ServerProbe 干扰），登记 PID 后 `exec sleep 30`；`OverallTimeout=3s / CommandTimeout=30s` 确保先到期的是整体预算。
   - 生产 CommandContext SIGKILL 替身并回收（ESRCH）→ `E_UPSTREAM` + `探测超时：超出整体预算，请重试或缩小探测范围`（可读）；调用耗时 3.002s（预算真实发生），未挂死。
3. `TestRealTimeoutCommandBudgetDegradesVersion`（真超时，命令预算面）：
   - `CommandTimeout=500ms` 到点 SIGKILL 替身（ESRCH）→ 整表照常返回（0.62s），该条目 `client_version` 空 + `version_source=unknown` 显式降级——不把被杀命令的输出伪造成版本号。

### 3.2 process（commit `2ba89a2`，3 文件 +491 行）

生产执行面结论：真实 `/proc` 面（`procSource.Signal → syscall.Kill`）+ StateDir 下 `history.json`/`trend.json` 原子写（`writeStateAtomic`）——kill 与 disk 均有天然生产面；方法不带 context（无预算面）、无限额面 → timeout/cgroup 不补。

1. `TestRealKill9ProductionKillOnRealChild`（真 SIGKILL，生产 process.kill 真投递）：
   - 真实 `sleep 300` 子进程；`Runtime{SelfPID: 本用例 pid, ParentPID: 宿主 go 工具链 pid}` 真实 /proc 面，sleep 不在任何保护名单。
   - 生产护栏两次可读拒绝且**均未投递信号**（alive 复核）：缺 `force` → `E_INVALID`「SIGKILL 不可恢复…」；`name` 与 comm 复核不符 → `E_CONFLICT`「进程名不符…」（防 PID 复用护栏被真实执行面验证）。
   - 生产 kill（confirm+force+name 一致）→ `killed=true`、`still_alive=false`（confirmAlive 500ms 窗口判定）、`waited_ms=50`；父进程 `WaitStatus` 证实死于 SIGKILL；ESRCH 回收；对已回收 pid 复杀 → `E_NOTFOUND`「pid 779670 不存在或已退出」（可读）。
2. `TestRealENOSPCStateWriteNoHalfWrite`（真 ENOSPC，StateDir 原子写）：
   - 父用例 `unshare -rm` 环境探测（`PROBE-ENOSPC-OK`）后复跑本测试二进制，子用例内 `statfs=65536 字节`、控制组新建文件写入必得 ENOSPC。
   - `process.history`：生产 `sampleSystem` 先**真实读 /proc/stat 成功**，随后 `saveHistoryState` 原子写撞内核 ENOSPC → `E_INTERNAL`「写 history state 失败: write <dir>/.state-3553046507: no space left on device」；`history.json` 一个字节不变（零半写）、无 `.state-*` 残留。
   - `process.trend`（首采路径）：`E_INTERNAL`「写 trend state 失败: … no space left on device」；`trend.json` 零半成品（保持不存在）。

### 3.3 terminal（commit `40bdfee`，4 文件 +621 行）

生产执行面结论：真实 PTY（`/dev/ptmx` + Setsid/Setctty）+ 命令历史落盘（`History.writeFile` 同目录临时文件 → fsync → rename）+ 生产 write 循环的 100ms 写等待——kill / disk / timeout 三类均有真实面；无 cgroup 逻辑 → 不补。

1. `TestRealKill9ShellStandinReadableError`（真 SIGKILL，**杀生产 shell 替身并断言可读错误**——本卡的升级项）：
   - 生产 `Create(shell=替身脚本)`：`resolveShell` 校验替身、`startSession` 用真实 PTY 启动；替身把「已启动」横幅打进 PTY 并登记自身 PID，`exec sleep 30` 等待外部信号。
   - 身份一致：替身登记 pid == 生产 `Create` 返回 pid（809286）——被杀的就是生产拉起的进程。
   - PTY 曾真实工作：横幅经生产 `Read` 可读（`terminal-real-kill-standin 已启动`）。
   - `kill -9` 后：生产 `Read` 收敛 EOF（PTY EIO）；生产 `Write` 回**可读域错误** `ErrClosed`「terminal: 会话已关闭」——不是裸 syscall、不是静默成功；生产 `Close` 成功、会话清单清空、pid 被生产 wait goroutine 回收（ESRCH）。
2. `TestRealENOSPCHistoryWriteNoHalfWrite`（真 ENOSPC，命令历史落盘）：
   - 父/子 unshare 模式同上；子用例内基线首次 write 落盘恰好 1 条记录，随后写满 64 KiB tmpfs（statfs=65536 字节、控制组 ENOSPC）。
   - 满载后第二次 write：终端输入**不受阻**（`n=24 err=nil`，best-effort 契约），但 `History.Status` 如实披露 errno 原文「写入命令历史: write <dir>/history/.session-3887001345.tmp: no space left on device」——不静默丢历史。
   - 零半写：session 文件一个字节不变、目录无 `.session-*.tmp` 残留；`CloseAll` 的 Flush 同样失败并继续如实披露。
3. `TestRealTimeoutPTYBufferFullBackpressure`（真超时，真实内核背压，无注入桩）：
   - 替身 `exec sleep 300`（从端无读者）→ 生产持续写入 1,728,512 字节后内核写缓冲打满 → 生产 write 循环 54ms 内到点回**可读域错误** `ErrTimeout`「terminal: 操作超时」，部分写契约成立（已写入 >0 字节）；`Close` 后替身被生产 Wait 回收（ESRCH）。
   - 数字随内核缓冲而变，断言只锚定 ErrTimeout 语义与部分写契约，不锚定具体字节数。

## 4. 各仓建议 pending 行（供 lead/scribe 更新 `kore/scripts/fault-synthetic-pending.txt`；**本卡未改动清单**）

格式沿用 `id|登记日期|期限|理由`（理由内不含 `|`）。建议在三仓真伪口径变化后整体替换对应三行：

```text
discover|2026-12-01|v1.1|kill/timeout 真实注入已落地（真实探测目标替身 comm+bin 双命中被生产 /proc 扫描认出，外部 kill -9 + Wait 回收后生产复扫 running 翻转并给「未检测到宿主进程且 11211 端口未监听」可读文案；真实慢探测替身由生产 exec.CommandContext 以注入预算 SIGKILL 并回收，分别得到 E_UPSTREAM 探测超时与 version_source=unknown 显式降级，均由 KORE_REAL_FAULT=1 门控）；disk/cgroup 无生产面（hostSource 只读、插件零落盘点、无限额面），未补伪真实用例；残留合成为 3 方法×四类 probe.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
process|2026-12-01|v1.1|kill/disk 真实注入已落地（生产 process.kill 对真实 sleep 子进程先两次可读护栏拒绝再真实投递 SIGKILL，killed=true/still_alive=false/WaitStatus 证实死于 SIGKILL/ESRCH 回收/复杀 E_NOTFOUND；64 KiB tmpfs 写满后生产 history/trend 的 StateDir 原子写撞内核 ENOSPC → E_INTERNAL 含 errno 原文、history.json 零半写、无 .state-* 残留，均由 KORE_REAL_FAULT=1 门控）；cgroup/timeout 无生产面（方法不带 context、无限额面）；残留合成为 5 方法×四类 procfs.NewFaultError(kind) 协议码映射
terminal|2026-12-01|v1.1|kill/disk/timeout 真实注入已落地（生产 Create 以真实 PTY 拉起 shell 替身、kill -9 后生产 Read 收敛 EOF、Write 回可读域错误「terminal: 会话已关闭」、生产 Wait 回收；64 KiB tmpfs 写满后生产 History 落盘撞内核 ENOSPC → Status 如实披露 errno 原文、终端输入不受阻、session 文件零半写；PTY 从端无读者内核写缓冲打满 → 生产 write 循环回可读 ErrTimeout、部分写契约成立，均由 KORE_REAL_FAULT=1 门控）；cgroup 无生产面；残留合成为 Manager.InjectFault(terminal.Fault*) 四类模拟钩子用例
```

- 注意：按 ADR-0072 §3，补齐真实注入后本应「从清单删除并转硬判据」，但三仓**每仓仍各有一类无生产面**（discover disk/cgroup、process cgroup/timeout、terminal cgroup），且方法级模拟注入映射仍在——因此建议行**保留登记**并如实缩窄理由，是否移出清单属 lead 裁决（本卡只登记事实与建议，不改清单）。
- 逐仓仍保持 WARN（不阻断）；四类静态硬检查由存量文件继续满足（kill/disk/timeout/cgroup 文件与关键词都在）。

## 5. 验收命令与退出码（原文）

前置：`mkdir -p /tmp/gocache-sup /tmp/gotmp-sup`；环境 `GOWORK=off GOCACHE=/tmp/gocache-sup GOTMPDIR=/tmp/gotmp-sup`。

| 命令 | discover | process | terminal |
| --- | --- | --- | --- |
| `go test -count=1 ./tests/fault/...`（门控默认 skip） | exit 0 | exit 0 | exit 0 |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`（真跑） | exit 0 | exit 0 | exit 0 |
| `go test ./...`（全量） | exit 0 | exit 0 | exit 0 |

真跑关键输出（`-v` 摘录，全文见 §3）：

```text
discover  --- PASS: TestRealKill9ProbeTargetKilledAndObserved / TestRealTimeoutSlowVersionProbeAbortsReadable / TestRealTimeoutCommandBudgetDegradesVersion（3 real tests PASS，真跑 exit 0）
process   --- PASS: TestRealENOSPCStateWriteNoHalfWrite / TestRealKill9ProductionKillOnRealChild（2 real tests PASS，真跑 exit 0）
terminal  --- PASS: TestRealENOSPCHistoryWriteNoHalfWrite / TestRealKill9ShellStandinReadableError / TestRealTimeoutPTYBufferFullBackpressure（3 real tests PASS，真跑 exit 0）
```

`go vet ./tests/fault/`（三仓）全部 exit 0；`gofmt -l`（三仓 tests/fault）零输出。

## 6. 提交与边界核对

| 仓 | commit | 内容 | 后置 `git status --short` |
| --- | --- | --- | --- |
| kore-plugin-discover | `604c15e` `[agent:support-real] test(fault): 补 discover 真实 kill/timeout 故障注入（KORE_REAL_FAULT 门控）` | 3 文件 +463 | 干净 |
| kore-plugin-process | `2ba89a2` `[agent:support-real] test(fault): 补 process 真实 kill/disk 故障注入（KORE_REAL_FAULT 门控）` | 3 文件 +491 | 干净 |
| kore-plugin-terminal | `40bdfee` `[agent:support-real] test(fault): 补 terminal 真实 kill/disk/timeout 故障注入（KORE_REAL_FAULT 门控）` | 4 文件 +621 | 干净 |

- 提交方式：精确 `git add <files>` 后立即 `git commit -s -m "..." -- <files>`（DCO 签名；一步不留窗口）；未 push、未 amend、未 reset；`git show --stat` 核对无夹带。
- diff 边界：三仓改动**仅** `tests/fault/` 新增文件（8 文件，全部 `*_test.go`），零生产代码、零 pending/索引/文档改动。
- 本报告 `kore/.agents/verify/support-real.md` 为 untracked 交付物（未提交 kore 仓，按 verify 目录既有惯例等 scribe 收录）。

## 7. 残余与边界

1. **cgroup 对三仓均无生产面**：discover 只读无限额面、process 无 cgroup 逻辑、terminal 无 cgroup 逻辑——未补，且不伪造（ADR-0072 被否方案 F 的口径：缺面不是缺类，四类静态面由存量文件继续满足）。若未来三仓引入限额执行面，另开任务补真实 cgroup。
2. **discover 的 disk 类结构性不可行**：插件零落盘点（hostSource 只读 + logger 只写 stderr）。建议行如实记录「无生产面」，不以旁路写路径伪造真实 ENOSPC。
3. **pending 清单未动**（契约）：三仓建议行见 §4，更新与否由 lead/scribe 裁决；更新后 `presets-check.sh` 的合成检测仍会命中存量模拟注入文件（WARN 维持），与登记一致。
4. **环境依赖**：真跑依赖本机 `unshare`/`sleep`/`sh` 可用（已实探 PROBE-ENOSPC-OK）；其它宿主不具备时真实用例打印 skip 原文（可复现命令），不静默、不假通过。
5. **PTY 背压用例的字节数不固定**（~1.7MB，随内核缓冲），断言锚定 ErrTimeout 语义/部分写/回收，不锚定数值；timeout 用例的预算（3s/500ms）经生产 Options 注入，生产代码零改动（与 task-162 -overlay 注入生产常量同类口径，此处 Options 本就是测试注入口，无需 overlay）。
6. **skip 原文的可见性**：默认无 `-v` 且包全绿时不回显（go 工具链行为），`-v` 或失败时可见；与 task-162 家规代码行为一致，ADR/家规注释中「默认输出可见」的说法建议后续勘误。
