> 任务: task-166 · 仓: kore-plugin-file · owner: file-real（implementer，独立 verifier 由 lead 另派）· 日期: 2026-12-01 · 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §7 #1（v1.1 真实故障注入落地）
> 提交: `kore-plugin-file` @ `d78df04`（develop，未 push，未 amend）· 本报告未提交（kore 仓归 scribe/lead 落账）

# file 仓真实故障注入验收（KORE_REAL_FAULT=1）

## 1. 一句话结论

`tests/fault` 新增五件套 `real_*_test.go`（1171 行，//go:build linux）：kill -9 / 超时 / ENOSPC / cgroup 四类真实注入全部落地且真跑 PASS；默认 `go test` 门控跳过、exit 0、[SKIP] 原文打印；合成套件一行未动、断言零放宽、`scripts/fault-synthetic-pending.txt` 未改（建议行见 §6）。

## 2. 真伪口径（逐类）

| 类别 | 真实注入面 | 真实断言 | 残留合成面（仍由合成用例覆盖） |
| --- | --- | --- | --- |
| kill -9 | 真实构建的插件二进制作为真实子进程（`go build` + UDS 黑盒），测试外部 `SIGKILL` | ① kill 前 file.list 真实往返 count=1；② 进程以信号 9 终止（WaitStatus.Signaled）；③ 同一连接再发 file.write 读不到响应帧（EOF/超时）→ E_UPSTREAM 语义；④ 在途 compress 被打断：归档目标「不存在或完整可解析 zip（257 条目）」零半归档 | `kill_test.go` 的 `fileop.NewFaultError(FaultKill)` 只证 `classify()` 的 E_UPSTREAM 映射 |
| 超时 | 慢上游（内核侧接受连接、读走 kore.hello 后不回帧）+ **生产预算** `handshake.go` 的 `helloTimeout=2s` SetDeadline | 实验组：插件耗时 2.0014s 自行退出、退出码恰为 1（生产超时分支，非信号）；对照组：同二进制正常握手 + file.list 往返 + 配对 shutdown 退出码 0 | `timeout_test.go` 的 FaultTimeout 只证 E_UPSTREAM 映射 |
| 磁盘满 | `unshare -rm` + 1 MiB tmpfs 写满（单文件 4 KiB 追加填满，不耗 inode）→ 真实内核 ENOSPC | 控制组：满载面新建文件写入必得 ENOSPC（errors.Is）；file.write 2 MiB → E_INTERNAL + errno 原文 `no space left on device` + 「磁盘剩余空间」建议、目标零半写、`.kore-file-*.tmp` 零残留；file.upload 1 MiB 同断言；错误信息不泄露宿主绝对路径 | `disk_test.go` 的 FaultDisk 只证 E_INTERNAL 映射 |
| cgroup | systemd 用户瞬时 scope `MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue`，双向取证 | 机制面：scope 内 `memory.max=33554432`、`memory.swap.max=0`、python3 触碰 128 MiB 被内核 OOM（hog 退出状态 137、`memory.events oom_kill=1`）、scope 目录被 systemd 卸载无残留；插件面：真实插件二进制在 32M scope 内握手 + file.list + file.write(1 MiB) + file.read 全链路往返成功、VmHWM=16195584 B（≈15.5 MiB）< 32M 上限、配对 shutdown 后 scope 退出码 0 | `cgroup_test.go` 的 FaultCgroup 只证 E_UNSUPPORTED 映射（方法级 OOM 见 §7 残余 #1） |

不伪造声明：**cgroup 方法级 OOM 未做**——file 方法面受 8 MiB 内容上限与流式压缩（`archive_write.go` copyFileInto）保护，任何单个 file 方法都无法把进程推过 32M，这是设计预算（RESOURCE-MODEL 单插件 ≤24 MiB）而非缺陷；故方法级「cgroup 超限 → E_UNSUPPORTED」仍为合成映射，物理面以上表机制面 + 插件面双向取证。

## 3. 门控机制

- `requireRealFault`：仅 `KORE_REAL_FAULT=1` 时运行；否则 `fmt.Printf("[SKIP] <用例>: 原文")` + `t.Skip`。printf + skip 双通道与 cron/backup/logs（task-153/157/162）同构。
- skip 不是通过：ENOSPC 子用例经 `-test.run` 复跑同一测试二进制，父用例断言子输出命中 `--- PASS` + 证据标记且无 `--- SKIP`（防「子 skip、父 exit 0」假通过）。
- 环境不可用（缺 unshare / systemd 用户会话 / cgroup v2 / tmpfs 限额预检失败）一律 skip 并打印复现命令与原文，不伪装通过。
- 隔离（G-29）：KORE_FILE_ROOT 一律指向 t.TempDir()；UDS socket 落短前缀临时目录（ADR-0072 §2.3 sun_path 108 B 教训）；插件二进制构建产物只写临时目录，仓库文件零改动。

## 4. 验收命令与退出码（提交后 d78df04 复跑）

```text
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-file
① GOWORK=off GOCACHE=/tmp/gocache-filer GOTMPDIR=/tmp/gotmp-filer go test -count=1 ./tests/fault/...   → ok 0.027s   EXIT=0（六个真实用例 skip，[SKIP] 原文经 -v 可见）
② KORE_REAL_FAULT=1（同 env）go test -count=1 ./tests/fault/...                                       → ok 3.065s  EXIT=0（合成 + 六个真实用例全 PASS）
③ go test ./...                                                                                      → 5 包 ok    EXIT=0
gofmt -l tests/fault/ = 空；go vet ./tests/fault/... = exit 0
git status --short 提交后 = 空；git show --stat HEAD = 恰 5 个 tests/fault 文件（1171 insertions）
```

## 5. 真跑证据行（-v 抽取，2026-12-01 实跑）

```text
真实 kill -9 证据：进程被信号 9 终止（WaitStatus.Signaled）；kill 前 file.list 往返 count=1；kill 后同连接读错误=EOF → E_UPSTREAM 语义
真实 kill -9（在途 compress）证据：进程被信号 9 终止；kill 已晚于压缩完成，归档完整可解析（257 条目）
真实超时证据：慢上游不回 hello，插件经生产 helloTimeout=2s SetDeadline 预算退出，耗时=2.001431718s、退出码=1（对照组同二进制 file.list 往返成功且 shutdown 退出码 0）
真实 ENOSPC 证据：tmpfs 容量 1048576 字节；控制组新建文件写入 → ENOSPC；file.write 2 MiB → E_INTERNAL（"文件系统操作失败（write）: no space left on device；请检查磁盘剩余空间与目标路径的访问权限，必要时以有权限的用户运行"）；目标零半写、临时零残留；file.upload 1 MiB → E_INTERNAL（同 errno 原文）、目录零残留
真实 cgroup OOM 证据：scope=kore-file-cgroup-oom-* memory.max=33554432 memory.swap.max=0；hog 被 SIGKILL（退出状态 137，memory.events oom_kill=1）；scope 无残留
真实 cgroup 服务证据：scope=kore-file-cgroup-serve-* memory.max=33554432；插件 pid=731014 在限额内完成握手 + file.list + file.write(1098825 字节) + file.read 往返，VmHWM=16195584 字节 < 32M 上限，scope 退出码 0
```

## 6. 建议 pending 行（不改清单本体，待 lead/scribe 裁决落账）

`scripts/fault-synthetic-pending.txt` 第 27 行现值：

```text
file|2026-12-01|v1.1|四类共用 fileop.NewFaultError(kind)，无真实物理故障
```

建议改写为（同构 backup/cron/logs 三行口径；合成矩阵仍在仓内，直接删除该行会使合成检测转 FAIL，故为改写而非删除）：

```text
file|2026-12-01|v1.1|kill/timeout/disk 真实注入已落地（真实插件二进制子进程被外部 kill -9：信号终止 + UDS 无响应帧 + 在途 compress 零半归档；慢上游下生产 helloTimeout=2s 真实到期退出码 1；unshare -rm 1MiB tmpfs 真实内核 ENOSPC 打 file.write/file.upload 双写面、零半写零临时残留）；cgroup 机制面真实（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 内核 OOM：memory.max=33554432、oom_kill=1、hog 退出 137）且真实插件二进制在 32M 限额内全链路服务（VmHWM≈15.5MiB<32M、scope 退出码 0）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 13 方法×四类 fileop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明物理真实性；cgroup 方法级 OOM 受 8MiB 上限设计保护不可触发，E_UNSUPPORTED 仍为合成映射
```

## 7. 残余与边界（如实披露）

1. **cgroup 方法级 OOM 不可触发**：file 方法 8 MiB 上限 + 流式压缩是设计预算；方法级 E_UNSUPPORTED 仍为合成映射（上表已披露，建议行如实措辞）。若产品裁决需要「方法级 cgroup 触发」，需另立设计（如内存密集新方法），本卡不伪造。
2. **serve 循环无 per-request 超时**：本仓生产超时面 = 握手 `helloTimeout=2s`（唯一 SetDeadline）；方法级请求预算属内核侧（kored），不在本仓。
3. **非 -v 输出可见性**：`go test`（非 -v）下两仓（file 与 cron 同跑对照）默认输出均只有 `ok` 行；`[SKIP]` 原文经 `fmt.Printf` 在 `-v` 或失败输出可见——与已过 ADR-0072 门禁的四仓（cron/backup/logs/app-deploy）行为同构，非本卡引入的偏差。
4. **kill 在途落点不定向**：`TestRealKillDuringCompressTargetIntegrity` 的 kill 落点随机器负载落在压缩前/中/后，断言（进程信号终止 + 目标不存在或完整 zip）对三种落点全部成立，时序宽容。
5. **pending 清单未改**（任务约束「不改 pending」）；建议行在 §6 待裁决，本轮 `kore` 仓零改动。
6. 本报告落 `kore/.agents/verify/file-real.md` 未提交（kore 仓提交归 scribe/lead）。
