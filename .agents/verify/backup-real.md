# task-132 验收报告：backup 故障转真（真实 SIGKILL / ENOSPC / cgroup）

> 执行 agent：`[agent:backup-real]` · 日期：2026-12-01 · 类型：真实故障注入测试 + 门控 + 验收
> 写域：`kore-plugin-backup/tests/fault/real_*.go`（4 个新文件）、`kore/.agents/verify/backup-real.md`（本报告）
> 依据：task-132、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.3/§7（v1.1 真实故障注入落地条件）、`scripts/fault-synthetic-pending.txt` backup 行、兄弟仓既有真跑范式（`db-postgres/tests/fault/real_*.go`、`db-mysql/tests/fault/real_fault_helper_test.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未 push / 未 amend / 未 `git add .`；未改生产代码与既有合成用例

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| SIGKILL 转真 | ✅ 真实子进程被 `kill -9` | 生产 `dumpDatabase` 经 `exec.CommandContext` 拉起 mysqldump 替身，外部 `syscall.Kill(pid, SIGKILL)`；返回 `E_UPSTREAM`「mysqldump 退出码 -1」；`kill(pid,0)=ESRCH` |
| ENOSPC 转真 | ✅ 64 KiB tmpfs 真实内核 ENOSPC | `unshare -rm` 内复跑测试二进制；生产 `archive/tar + gzip` 写入返回「no space left on device（已写 65536 字节）」；E_INTERNAL |
| cgroup 转真 | ✅ systemd 用户 scope 真实内核 OOM | scope `MemoryMax=32M` + `MemorySwapMax=0` + `OOMPolicy=continue`；`memory.max=33554432`、`hog_status=137`、`memory.events oom_kill=1`；scope `LoadState=not-found` |
| 默认门控 | ✅ skip 打印原文、exit 0 | 三条真实用例默认 `[SKIP] ... KORE_REAL_FAULT=""`，不碰真实子进程/内核 |
| 真跑 | ✅ exit 0（重复 `-count=2` 亦 0） | §3/§4 |
| 残留合成 | ⚠️ 超时 + 12 方法×四类 `NewFaultError(kind)` 矩阵 | §5 建议行；本轮任务卡只要求 kill/disk/cgroup 三类转真 |
| 提交 | `ffd9afa`（`ffd9afaa8acf7ca8b9c7653693ff4febcac32595`） | 仅 4 个 `tests/fault/real_*.go`，870 insertions |

**一句话结论**：backup 的 SIGKILL / ENOSPC / cgroup 三类已从「`NewFaultError(kind)` 协议码映射」升级为「真实 OS 故障 → 生产执行路径 → 可读错误 + 零半成品残留」，默认 `go test` 只 skip 并打印门控原文，`KORE_REAL_FAULT=1` 真跑 exit 0；超时仍合成，pending 行仍应保留并更新理由。

## 1. 真伪矩阵（四类）

| 类别 | 真伪 | 真实注入方式 | 接的生产路径 | 错误面 |
| --- | --- | --- | --- | --- |
| kill -9 | **真实** | 生产 runner 拉起 `fake-mysqldump.sh`，外部 `kill -9`（`syscall.Kill`） | `backupop.Call("backup.create")` → `realFS.Create` → `dumpDatabase` → `exec.CommandContext` | `E_UPSTREAM`「mysqldump 退出码 -1: 替身 mysqldump 已启动，等待 SIGKILL」 |
| 磁盘满 | **真实** | `unshare -rm` 命名空间内挂 64 KiB tmpfs；生产 `archive/tar + compress/gzip` 写入 512 KiB 不可压缩内容 | `backupop.Call("backup.create")` → `realFS.Create` 真实归档写入 | `E_INTERNAL`「读取文件内容失败（已写 65536 字节，底层错误: no space left on device）；请检查磁盘剩余空间…」 |
| cgroup 超限 | **真实** | `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue` 内 python3 触碰 128 MiB → 内核 OOM killer SIGKILL | `backupop.Call("backup.create")` → `dumpDatabase` → wrapper → systemd scope | `E_UPSTREAM`「mysqldump 退出码 137: Killed」 |
| 超时 | **合成（未变）** | `faultExecutor{kind: FaultTimeout}` → `NewFaultError` | `classify()` 映射 | `E_UPSTREAM`「调用超时」 |

关键点：三类真实用例全部落在**生产执行路径**上，不是测试内自建 demo；kill 与 cgroup 用的是 backup 唯一真实外部命令 `mysqldump`（db 维度），ENOSPC 用的是 backup 唯一归档写入点（标准库 tar+gzip，`internal/backupop/archive.go`）。

## 2. 门控与 skip 原文

门控常量：`KORE_REAL_FAULT`，只有值为 `"1"` 才真跑（`tests/fault/real_fault_helper_test.go`）。

```bash
# 默认：真实用例全部 skip，skip 原因用 fmt.Printf 打到默认输出（不加 -v 也可见）
$ go test -count=1 ./tests/fault/...
[SKIP] TestRealCgroupOOMMysqldumpReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealENOSPCNoHalfWrite: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealKill9MysqldumpReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
ok  	github.com/pengtang1024/kore-plugin-backup/tests/fault	0.014s
```

- skip 不是通过：真实用例在 `KORE_REAL_FAULT=1` 下必须硬跑，环境确实不具备时（缺 `unshare` / `systemd-run` / `python3`）才 skip，并打印复现命令与原文。
- ENOSPC 的子用例在 `unshare -rm` 内**硬失败不 skip**；父用例额外断言子进程输出含「真实 ENOSPC 证据」标记，防止「子进程 skip、父进程 exit 0」的假通过。
- 本轮新增文件均带 `//go:build linux`，与兄弟仓真跑文件一致。

## 3. 真跑取证（2026-12-01 本机）

命令（三条验收口径逐字执行，工作目录 `kore-plugin-backup`）：

```bash
GOWORK=off GOCACHE=/tmp/gocache-bkf GOTMPDIR=/tmp/gotmp-bkf \
  go test -count=1 ./tests/fault/...                      # exit 0

KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-bkf GOTMPDIR=/tmp/gotmp-bkf \
  go test -count=1 ./tests/fault/...                      # exit 0

go test ./...                                             # exit 0
```

真跑证据（`-v` 日志原文，节选关键行）：

```text
真实 SIGKILL 证据：生产 runner 拉起真实子进程 pid=626554 并 kill -9；backup.create 返回 E_UPSTREAM（"mysqldump 退出码 -1: 替身 mysqldump 已启动，等待 SIGKILL"）；结果体为空；kill(pid,0)=ESRCH；归档零残留（仅 .jobs/ 失败记录："upstream: mysqldump 退出码 -1: 替身 mysqldump 已启动，等待 SIGKILL"）

真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 524288 字节写入 → ENOSPC；backup.create 返回 E_INTERNAL（"读取文件内容失败（已写 65536 字节，底层错误: no space left on device）；请检查磁盘剩余空间与文件读取权限后重试"）；归档/staging/sidecar 零残留；失败作业记录="internal: 读取文件内容失败（已写 65536 字节，底层错误: no space left on device）；请检查磁盘剩余空间与文件读取权限后重试"

真实 cgroup OOM 证据（mysqldump）：scope=/user.slice/user-1000.slice/user@1000.service/app.slice/kore-backup-cgroup-dump-621940-1796087798217138615.scope memory.max=33554432 memory.swap.max=0；hog pid=621958 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；backup.create 返回 E_UPSTREAM（"mysqldump 退出码 137: Killed"）；归档零残留（仅 .jobs/ 失败记录："upstream: mysqldump 退出码 137: Killed"）；scope 无残留
```

断言强度（不是只看 Go 错误文案）：

1. **kill**：先 `kill(pid,0)` 证进程活着 → `kill -9` → 生产方法返回非 nil 错误且 `raw==nil`；错误含「退出码 -1」（`exec.ExitError.ExitCode()` 对信号死亡的唯一事实）；`kill(pid,0)=ESRCH` 证生产 `Wait` 已回收；归档零残留 + `.jobs/` 记录 `status=failed`。
2. **ENOSPC**：`statfs` 证容量 65536 字节；控制组同目录写 524288 字节必须 `errors.Is(err, syscall.ENOSPC)`；生产归档真实写到「已写 65536 字节」才失败；错误含内核 errno 原文；归档/staging/sidecar 零残留 + `.jobs/` 记录含同一 errno。
3. **cgroup**：scope 内 `memory.max=33554432`、`memory.swap.max=0`；hog 退出状态 137；`memory.events oom=1 oom_kill=1`；生产 scope 主进程被回收；`--collect` 后 `LoadState=not-found` 且 cgroup 目录消失；归档零残留。

## 4. 退出码与门禁

| # | 命令 | 退出码 |
| --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-bkf GOTMPDIR=/tmp/gotmp-bkf go test -count=1 ./tests/fault/...` | **0** |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-bkf GOTMPDIR=/tmp/gotmp-bkf go test -count=1 ./tests/fault/...` | **0** |
| 3 | `go test ./...` | **0** |
| 4 | `KORE_REAL_FAULT=1 ... go test -count=2 ./tests/fault/...`（防一次性偶然通过） | **0** |
| 5 | `make check`（gofmt → vet → `go test ./...` → race） | **0** |

- `GOTMPDIR=/tmp/gotmp-bkf` 需先存在；本机执行前 `mkdir -p /tmp/gocache-bkf /tmp/gotmp-bkf`。
- `make check` 的 `go test ./...` 未设 `KORE_REAL_FAULT`，因此只验证 skip 路径；真实注入由命令 2/4 单独验收（与 ADR-0072 §1.1 d 的实跑口径一致）。

## 5. 建议 pending 行（**未改文件**，仅供 task 执行者落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 backup 行：

```text
backup|2026-12-01|v1.1|四类共用 backupop.NewFaultError(kind)，只验证 classify() 映射，无真实 SIGKILL/ENOSPC/cgroup 写入
```

建议替换为（理由已按实测收敛，行仍应保留在清单——超时与 12 方法矩阵仍是合成，不满足移出条件）：

```text
backup|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明超时真实性
```

说明：四段格式 `id|登记日期|期限|理由` 不变；本报告**未修改**该文件（任务卡明确「不改 pending 文件」）。

## 6. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-backup` | `ffd9afa`（`ffd9afaa8acf7ca8b9c7653693ff4febcac32595`）`[agent:backup-real] test(fault): 备份故障转真（真实 SIGKILL/ENOSPC/cgroup，KORE_REAL_FAULT 门控）` | 仅 4 个新增文件：`tests/fault/real_fault_helper_test.go`、`real_kill_test.go`、`real_disk_test.go`、`real_cgroup_test.go`；870 insertions / 0 deletions；父提交 `60f9e08` |
| 2 | `kore` | 本报告落库提交（sha 由 `git log -1 --format=%H -- .agents/verify/backup-real.md` 回读） | 仅 `.agents/verify/backup-real.md`；因报告需引用第 1 笔 sha，故报告单独提交（沿用本仓既定惯例）；未 amend、未 `git add .` |

- `git diff` 边界：`kore-plugin-backup` 侧 `git status` 提交后为空；`git show --stat ffd9afa` 仅 `tests/fault/`。生产代码、既有合成测试、`go.mod`、门禁脚本均未改。
- 未 push（任务卡要求）。

## 7. 残余与诚实边界

1. **超时仍为合成**：本轮任务卡只要求 SIGKILL / ENOSPC / cgroup 三类转真；`TestTimeoutFault` 仍是 `faultExecutor` 的 `NewFaultError(FaultTimeout)` 协议码映射，pending 行必须保留。
2. **12 方法×四类合成矩阵仍在**：`helper_test.go` 的 `assertFault` 对 12 个方法注入四类 `FaultError`，只证明 `classify()` 映射，不证明四类真实性；本轮未删未改。
3. **SIGKILL 错误文案是「退出码 -1」，不是「信号 9」**：`internal/backupop/dbdump.go` 的 `dumpError` 用 `exec.ExitError.ExitCode()`；信号死亡时 Go 返回 -1。测试据 -1 判定信号死亡，**未伪造信号号**；若未来生产改为显式输出 `WaitStatus.Signal()`，需同步断言。
4. **cgroup 用例的环境依赖**：systemd 用户会话（`XDG_RUNTIME_DIR` + `DBUS_SESSION_BUS_ADDRESS`）、cgroup v2、`python3`、`systemd-run`/`systemctl`。任一缺失时 skip 并打印复现命令——skip 不是通过。本机（2026-12-01）四项齐备，真跑通过。
5. **ENOSPC 用例的环境依赖**：`unshare -rm`（user+mount 命名空间）与 `sh`。不可用时 skip；子用例在命名空间内硬失败不 skip，父用例校验证据标记。
6. **真实用例不进 presets-check 的默认实跑**：`scripts/presets-check.sh` 判据② 不设 `KORE_REAL_FAULT`，默认只跑 skip 路径；真实注入必须用本报告 §4 命令 2 单独验收。这与 ADR-0072 §1.1 d 的「实跑 exit 0」不冲突，但意味着门禁绿 ≠ 真实注入跑过。
7. **未改 `scripts/fault-synthetic-pending.txt`**：按任务卡要求只给建议行；落库与门禁复跑由 task 执行者完成。
