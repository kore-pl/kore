# task-168 验收报告：runtime-php 故障转真（真实 php 子进程 SIGKILL / 生产停止预算 / 内核 ENOSPC / cgroup 32M OOM）

> 执行 agent：`[agent:rphp-real]` · 日期：2026-12-01 · 类型：真实故障注入测试 + 门控 + 验收
> 写域：`kore-plugin-runtime-php/tests/fault/**`（6 个文件）、`kore/.agents/verify/rphp-real.md`（本报告）
> 依据：task-168、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/d、§1.3、§7 复审条件 1、[PLUGIN-CATALOG](../../docs/PLUGIN-CATALOG.md) §6.1、`scripts/fault-synthetic-pending.txt` runtime-php 行、兄弟仓真跑范式（`ssl/tests/fault/cgroup_real_test.go`、`backup/tests/fault/real_*.go`、`db-mysql/tests/fault/real_fault_helper_test.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未改生产代码 / 既有合成用例断言；未 push / 未 amend / 未 `git add .`

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| kill 转真 | ✅ 真实 php 子进程被外部 kill -9 | 生产 guard（`guard.add`+`guard.start`，`phpop.Call` exec=nil → 真实 Runtime + 真实 systemGuardIO）拉起宿主 php 8.5.4 跑真实 .php 脚本；`/proc/<pid>/exe=/usr/bin/php8.5` 内核级证明；`syscall.Kill(pid, SIGKILL)` 真实送达；生产 Wait 回收（kill(pid,0)=ESRCH）；`guard.list` 观测 `crashed` + `exit_code=-1` + last_error「进程已退出（退出码 -1）」；守护日志保留子进程 stdout 现场 |
| timeout 转真 | ✅ 真实慢子进程 + 生产停止预算 | 真实 php 子进程用 pcntl `SIG_IGN` 忽略 SIGTERM（生产 info 探测 pcntl 已加载）；生产 `guard.stop` 等满 `phpop.GuardStopTimeout`（5s 生产硬常量）后升级 SIGKILL；耗时 5.113s（≥5s 且 <11s 上界），结果 `stopped` + hint「进程未响应正常停止，已强制结束」（该分支只在 SIGTERM 等待超时出现）；进程被回收（ESRCH） |
| disk 转真 | ✅ 真实内核 ENOSPC 打三类自有落盘面 | 64 KiB tmpfs（`unshare -rm` 委托命名空间挂载，与 backup 同机制）：①状态写 `use` 钉住 → E_INTERNAL「保存默认版本失败: write ...default-version.json.tmp: no space left on device」；②状态写 `guard.add` 注册表 → E_INTERNAL「守护操作失败: write ...apps.json.tmp: no space left on device」；③stdout 落盘面 `guard.start` 打开子进程 stdout/stderr 追加日志 → Failed=1 + app.error「写日志失败: ...: no space left on device」，php 零拉起、运行态零残留；对照组写 512 KiB → ENOSPC；满盘时只读 `versions` 不受影响（count=1） |
| cgroup 转真 | ✅ 真实 systemd scope 32M + 内核 OOM | systemd 用户 scope `MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue + --collect`；生产 guard 拉起的真实 php 内存 hog 移入 scope（写 `cgroup.procs`，`/proc/<pid>/cgroup` 复核生效）后 64 MiB 块触顶 → 内核 memcg OOM killer 真实 SIGKILL（`memory.events oom=1 oom_kill=1`；hog 自升 `oom_score_adj=1000` 钉死 victim，内核 journal 证实受害者全部为 `task=php`）；生产 guard 观测 `crashed` + `exit_code=-1`；对照组同限额零 OOM（`memory.events oom=0`）+ 正常 stop；stop 后 LoadState=not-found、cgroup 目录消失、list-units 无残留 |
| 默认门控 | ✅ skip 打印原文、exit 0 | 9 条真实用例（含 2 条 ENOSPC 子用例 + 1 条 cgroup 对照组）默认 `[SKIP]` 打印门控原文；默认路径不拉起 php 子进程、不访问 systemd/cgroup/tmpfs |
| 真跑 | ✅ exit 0（x1 与 x2 复跑均 0；cgroup 两用例 `-count=40` 亦 0） | §4 |
| 全量 | ✅ `go test ./...` exit 0（5 包）；gofmt/vet 干净 | §4 |
| 残留合成 | ⚠️ 方法级协议码映射矩阵仍为 `phpop.NewFaultError(kind)` | §5 建议行；四类物理真实注入已落地，残留只证明 classify()/classifyGuard() 映射 |
| 提交 | `e88b048`（`e88b048560d4f9cb2b99d0e3ab5c91ca92290b94`）+ `1c4d336`（`1c4d336a39059c0bf4a98b585436faa03765b19d`） | 8 个 `tests/fault/*` 文件、1341 insertions / 0 deletions；父提交 `ae38b11` |

**一句话结论**：runtime-php 的四类故障从「`phpop.NewFaultError(kind)` 协议码映射」升级为「真实内核/生产路径物理注入」——kill/timeout/cgroup 统一走生产 guard 的真实 php 子进程（拉起/停止预算/回收/崩溃观测），disk 打满真实内核 tmpfs 上的 pin/apps.json/守护日志三类自有落盘面；默认 `go test` 只 skip 并打印门控原文，`KORE_REAL_FAULT=1` 真跑 exit 0 且 `-count=40` 稳定；方法级合成矩阵保留为协议码映射回归面，pending 行应保留并更新理由。

## 1. 真伪矩阵（四类）

| 类别 | 真伪 | 真实注入方式 | 接的生产路径 | 错误面 |
| --- | --- | --- | --- | --- |
| kill -9 | **真实** | 生产 guard 拉起真实 php 子进程后，测试进程 `syscall.Kill(pid, SIGKILL)` 外部真实杀 | `phpop.Call("runtime-php.guard.add"/"guard.start"/"guard.list", …, stateRoot, nil)`（exec=nil → 真实 `Runtime` 探测宿主 php + 真实 `systemGuardIO`：os/exec + setsid + /proc 探测） | 内核事实：`/proc/<pid>/exe=/usr/bin/php8.5`、kill(pid,0)=ESRCH（生产 Wait 回收）；生产面：`guard.list` running→crashed、`exit_code=-1`、last_error 可读；守护日志保留子进程 stdout |
| 超时 | **真实**（慢子进程 + 生产预算） | 真实 php 子进程 pcntl `SIG_IGN` 忽略 SIGTERM；生产 `guard.stop` 送 SIGTERM → 等满生产 `GuardStopTimeout`=5s → 升级 SIGKILL | 同上（`guard.stop`） | 生产面：stop 耗时 5.113s ≥ 预算且 <11s 上界；结果 `stopped` + hint「进程未响应正常停止，已强制结束」（仅 SIGTERM 等待超时分支产出）；ESRCH 回收 |
| 磁盘满 | **真实** | 64 KiB tmpfs（内核限额）打满后走生产写路径：`use`（default-version.json 原子写）、`guard.add`（apps.json 原子写）、`guard.start`（子进程 stdout/stderr 追加日志面） | `phpop.Call("runtime-php.use"/"guard.add"/"guard.start")` | 协议错误可读：`use`/`guard.add` → E_INTERNAL 且 message 含内核 errno 原文「no space left on device」；`guard.start` → Failed=1 + app.error 含 errno 原文，php 零拉起、运行态零残留、日志面零写入 |
| cgroup 超限 | **真实** | systemd 用户 scope `MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue`；生产 guard 拉起的真实 php hog（自解 memory_limit、自升 oom_score_adj=1000）移入 scope（cgroup.procs 写 + /proc 复核）→ 64 MiB 块触顶 → 内核 memcg OOM killer SIGKILL | 生产 guard（同 kill）+ 内核 memcg | 内核事实：`memory.max=33554432`、`memory.swap.max=0`、`memory.events oom=1 oom_kill=1`（内核 journal 佐证受害者 `task=php, oom_score_adj=1000`）；生产面：`guard.list` crashed + `exit_code=-1`；对照组同限额 `oom=0` 正常运行 |

关键边界（诚实声明）：

- **「真实 php 子进程」的前提是宿主装有 php**：本机原本无 php（`which php` 为空），任务执行中按用户既定 apt 口径（先 `apt-get -s` 模拟：5 个新装包、0 卸载、0 升级，纯增量）安装了 `php-cli`（8.5.4，Ubuntu 26.04），宿主状态变更如实记录于此；未装 php 的机器上真实用例会在门控开启后 skip 并打印 `phpop.NoPHPHint` + 复现命令，不伪装通过。
- **cgroup 的「三进程各归其位」结构**：scope（32M + sleep 占位保活）/ 生产 guard 拉起的 php hog（移入 scope，`cgroup.procs` 写权限经用户会话 cgroup 委托实测 MOVE_OK + `/proc/<pid>/cgroup` 复核）/ 测试进程与生产 guard 的其余调用面留在限额外。这是三轮证据驱动迭代（`unshare` 探测 → helper-in-scope 模式 → 移入式）收敛出的形态：初版 helper 与 hog 共处 32M 存在两类内核级竞态（①php `-v` 探测窗口 helper/hog 谁大谁被杀；②hog 尸体解记账的毫秒窗口撞上生产 recordExit 的分配，第二次 OOM 全组只剩 helper 被杀，内核 journal 抓到 `task=fault.test` 现场）——移入式让「32M 限额的成员只有 sleep(1MiB, adj=200) 与 hog(adj=1000)」，victim 选择确定，内核 OOM 事实不变。
- **「超时」的物化口径**：本仓把超时故障物化为「子进程对停止信号无响应 → 生产停止预算到点升级 SIGKILL」——这是生产路径里唯一能被真实慢 php 子进程触发的硬预算面。方法级 `osRunner` 预算（`CommandTimeout=5s`）只作用于固定 argv 的 `php -v/-m/-i/--ini`（公开端无法注入慢命令），其「调用超时 → E_UPSTREAM」文案映射仍由既有合成矩阵覆盖；两套证据互补，pending 行按残留合成如实登记。
- **可读错误的两层**：disk 类真实 ENOSPC 直接落到协议错误（E_INTERNAL/Failed=1 + errno 原文），是端到端链路；kill/timeout/cgroup 类的物理事实由 guard 的状态机观测（crashed/exit_code/hint），方法级协议码映射（E_UPSTREAM/E_INTERNAL/E_UNSUPPORTED 文案）由既有合成矩阵覆盖。

## 2. 门控与 skip 原文

门控常量 `KORE_REAL_FAULT`（`tests/fault/real_gate_test.go`），只有值为 `"1"` 才真跑。默认跳过时同时 `fmt.Printf("[SKIP] ...")` 与 `t.Skip(reason)`，原文含门控当前值与场景说明：

```text
[SKIP] TestRealCgroupPHPRunsUnderLimit: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（systemd user scope 32M 限额下生产 guard 跑真实 php 小内存子进程（对照组））；当前 KORE_REAL_FAULT=""（默认 go test 不拉起真实 php 子进程、不碰生产停止预算/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealCgroupOOMKillsPHPChild: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（systemd user scope 32M 限额内真实 php 子进程被内核 OOM SIGKILL）；当前 KORE_REAL_FAULT=""（默认 go test 不拉起真实 php 子进程、不碰生产停止预算/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealENOSPCStateWrite: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（64 KiB tmpfs 打满插件状态写（use 钉住 + guard.add 注册表））；当前 KORE_REAL_FAULT=""（默认 go test 不拉起真实 php 子进程、不碰生产停止预算/内核 ENOSPC/cgroup OOM）
```

- 共 9 条真实用例门控：`TestRealGuardPHPChildSIGKILL`、`TestRealSlowPHPChildStopBudget`、`TestRealCgroupPHPRunsUnderLimit`、`TestRealCgroupOOMKillsPHPChild`、`TestRealENOSPCStateWrite`、`TestRealENOSPCGuardLog` + 2 条 ENOSPC 子用例（只由父用例在 `unshare -rm` 命名空间内拉起）。
- 环境探测分层：php 缺失 → 生产 `versions` 探测 + `NoPHPHint` + 复现命令后 skip；pcntl 缺失 → 生产 `info` 探测后 skip；`unshare`/`systemd-run`/cgroup v2/32M probe 任一不满足 → 打印原因与复现命令后 skip；**不把环境缺失伪装成通过**。
- 父用例对子用例（ENOSPC）核对证据标记「真实 ENOSPC 证据」，防「子进程 skip、父进程 exit 0」假通过。

## 3. 真跑取证（2026-12-01 本机）

命令（先 `mkdir -p /tmp/gocache-rp /tmp/gotmp-rp`，与验收口径逐字一致）：

```bash
GOWORK=off GOCACHE=/tmp/gocache-rp GOTMPDIR=/tmp/gotmp-rp \
  go test -count=1 ./tests/fault/...                    # exit 0

KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-rp GOTMPDIR=/tmp/gotmp-rp \
  go test -count=1 ./tests/fault/...                    # exit 0

GOWORK=off GOCACHE=/tmp/gocache-rp GOTMPDIR=/tmp/gotmp-rp \
  go test ./...                                         # exit 0
```

`-v` 日志原文（节选）：

```text
--- PASS: TestRealGuardPHPChildSIGKILL (0.18s)
    real_kill_test.go:93: 真实 SIGKILL 证据：生产 guard 拉起真实 php 子进程 pid=1055471（exe=/usr/bin/php8.5，版本=8.5.4），外部 kill -9 送达后内核终止、生产 Wait 回收（kill(pid,0)=ESRCH），guard.list 观测 crashed（exit_code=-1，last_error="进程已退出（退出码 -1）"），日志保留子进程 stdout 现场（231 字节）
--- PASS: TestRealSlowPHPChildStopBudget (5.21s)
    real_timeout_test.go:99: 真实超时证据：生产 guard 拉起真实 php 子进程 pid=…（exe=/usr/bin/php8.5，版本=8.5.4）忽略 SIGTERM，guard.stop 等满生产停止预算 5s 后升级 SIGKILL，耗时 5.113s（≥5s 且 <11s），结果 stopped + hint="进程未响应正常停止，已强制结束"，进程被回收（kill(pid,0)=ESRCH）
--- PASS: TestRealCgroupPHPRunsUnderLimit (0.34s)
    real_cgroup_test.go:361: 对照组证据：scope=rphp-fault-under-limit-… 内 memory.max=33554432 memory.swap.max=0，生产 guard 拉起真实 php 子进程（pid=…，exe=/usr/bin/php8.5，版本=8.5.4）移入限额后正常运行，memory.events oom=0，生产 stop 干净回收，scope 已回收
--- PASS: TestRealCgroupOOMKillsPHPChild (0.15s)
    real_cgroup_test.go:420: helper: cgroup OOM：php 子进程 pid=… 被内核 OOM killer 以 SIGKILL 终止（memory.events oom=1 oom_kill=1），生产 guard 观测 crashed（exit_code=-1）；scope=rphp-fault-oom-… 内 memory.max=33554432 memory.swap.max=0，php=8.5.4（exe=/usr/bin/php8.5），守护日志尾部="rphp-hog chunk 0"，stop 后 scope 零残留
    real_disk_test.go:342: 真实 ENOSPC 证据：tmpfs 容量 65536 B；控制组 524288 B 写入 → ENOSPC；满盘后 use 返回 E_INTERNAL（"保存默认版本失败: write …/default-version.json.tmp: no space left on device"）、guard.add 返回 E_INTERNAL（"守护操作失败: write …/apps.json.tmp: no space left on device"）…只读 versions 不受影响（count=1）；钉住文件零半成品
    real_disk_test.go:353: 真实 ENOSPC 证据：tmpfs 容量 65536 B；apps.json 先落成功后满盘；guard.start 返回 Failed=1，app.error="写日志失败: write …/fault-app.log: no space left on device"（含内核 errno 原文），php=8.5.4 零拉起、运行态零残留、日志面零写入
```

断言强度（不是只看错误文案）：

1. **kill**：`/proc/<pid>/exe` 链到 php 二进制（不是替身脚本/测试二进制）＋外部 SIGKILL 送达（syscall 返回 nil）＋生产 Wait 回收（ESRCH）＋guard.list crashed/exit_code=-1＋日志现场保留。
2. **timeout**：耗时有下界（≥ GuardStopTimeout，SIGTERM 等待打满）也有上界（<11s，排除等自然退出 30s）＋hint 文本只在「正常停止未响应」分支产出＋ESRCH 回收。
3. **disk**：statfs 容量 ≤128 KiB（限额生效）＋控制组 512 KiB 写 ENOSPC＋满盘后任何新文件写入 ENOSPC＋协议错误含内核 errno 原文＋零半成品/零残留＋只读方法不受影响。
4. **cgroup**：scope 内 memory.max/swap.max 内核值核对＋`memory.events oom_kill≥1`（内核记账，不是测试自 kill）＋生产 guard 观测信号死亡（exit_code=-1）＋对照组同限额 oom=0（归因唯一）＋stop 后 LoadState=not-found/cgroup 目录消失/list-units 无残留。

重复性：`KORE_REAL_FAULT=1 -count=2 ./tests/fault/...` exit 0（11.9s）；cgroup 两用例 `-count=40` exit 0（三轮修复后，含探测/移入/回收全路径反复执行）；ENOSPC 两用例随套件多次复跑 exit 0。

## 4. 退出码与门禁

| # | 命令 | 退出码 | 备注 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-rp GOTMPDIR=/tmp/gotmp-rp go test -count=1 ./tests/fault/...` | **0** | 真实用例全 SKIP（打印原文），合成矩阵照常 PASS |
| 2 | `KORE_REAL_FAULT=1 … go test -count=1 ./tests/fault/...` | **0** | 6.1s，四类真实注入全 PASS（非 SKIP） |
| 3 | `GOWORK=off … go test ./...`（同 env） | **0** | 5 包全绿（runtime-php / internal/phpop / tests/boundary / tests/e2e / tests/fault） |
| 4 | `KORE_REAL_FAULT=1 … -count=2 ./tests/fault/...` | **0** | 11.9s，防一次性偶然通过 |
| 5 | `KORE_REAL_FAULT=1 … -count=40 -run '^TestRealCgroup' ./tests/fault/` | **0** | 竞态修复后的稳定性留档 |
| 6 | `gofmt -l tests/fault/` + `go vet ./...` | **0/空** | 格式与静态检查干净 |
| 7 | 残留复核：`systemctl --user list-units --all --type=scope`（awk 取单元名后比对）+ `/sys/fs/cgroup/.../app.slice/` 目录清单 | — | 无 `rphp-fault-*` scope/cgroup 残留；无遗留 php 进程（grep 自身命令行命中的假阳性已排除） |

- 命令 1、3 不设 `KORE_REAL_FAULT`，只验证 skip 路径；真实注入由命令 2/4/5 单独验收（与 ADR-0072 §1.1 d 实跑口径一致）。
- `GOTMPDIR` 目录已先 `mkdir -p`；本套件无 UDS，短路径约束不适用（仍按 dns 教训把状态目录放在短 `t.TempDir()` 下）。

## 5. 建议 pending 行（**未改文件**，仅供 task 执行者落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 runtime-php 行（第 27 行原文）：

```text
runtime-php|2026-12-01|v1.1|四类共用 phpop.NewFaultError(kind)，无真实物理故障
```

建议替换为（行**仍应保留**在清单——方法级合成矩阵仍在，不满足移出条件）：

```text
runtime-php|2026-12-01|v1.1|四类真实注入已落地（真实 php 子进程外部 kill -9 经生产 guard 拉起/Wait 回收/guard.list 观测 crashed；真实慢停 php 子进程（pcntl SIG_IGN）被生产停止预算 GuardStopTimeout=5s 耗尽后升级 SIGKILL；64 KiB tmpfs 真实内核 ENOSPC 打 use 钉住/guard.add 注册表/子进程 stdout 追加日志三类自有落盘面，回 E_INTERNAL 或 Failed=1 且含 errno 原文；systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内生产 guard 拉起的真实 php hog 移入 scope 后被内核 OOM killer SIGKILL（memory.events oom_kill=1，hog 自升 oom_score_adj=1000 钉死 victim）+ 同限额对照组 oom=0；以上均由 KORE_REAL_FAULT=1 门控）；残留合成为五方法×四类 phpop.NewFaultError(kind) 协议码映射矩阵，只证明 classify()/classifyGuard() 映射、不证明物理真实性
```

说明：四段格式 `id|登记日期|期限|理由` 不变；本报告**未修改**该文件（任务卡明确「不改 pending」）。四类关键词取证面：kill=real_kill_test.go（SIGKILL/kill -9）；超时=real_timeout_test.go（超时/预算）；磁盘满=real_disk_test.go（ENOSPC/no space left）；cgroup=real_cgroup_test.go（cgroup/memory.max）。

## 6. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-runtime-php` | `e88b048`（`e88b048560d4f9cb2b99d0e3ab5c91ca92290b94`）`[agent:rphp-real] test(fault): 四类故障转真（真实 php 子进程 SIGKILL/生产停止预算/内核 ENOSPC/cgroup 32M OOM，KORE_REAL_FAULT 门控）` | 新增 `tests/fault/{real_gate,real_guard_helper,real_kill,real_timeout,real_cgroup,real_disk}_test.go` 6 文件、1336 insertions；父提交 `ae38b11`；带 DCO `-s` |
| 2 | `kore-plugin-runtime-php` | `1c4d336`（`1c4d336a39059c0bf4a98b585436faa03765b19d`）`[agent:rphp-real] test(fault): kill/timeout 证据行在子进程存活期取 /proc/exe（回收后读到空串）` | 2 文件、4 insertions / 2 deletions（证据行修正，断言不变） |
| 3 | `kore` | 本报告单独提交（`git log -1 --format=%H -- .agents/verify/rphp-real.md` 回读） | 仅 `.agents/verify/rphp-real.md`；报告引用第 1/2 笔 sha 故单独提交（沿用本仓既定惯例）；未 amend、未 `git add .` |

- 边界：提交后 `kore-plugin-runtime-php` 工作树干净；`git show --stat` 两笔均只含 `tests/fault/`。生产代码、`go.mod`、`go.sum`、Makefile、既有合成用例（`kill/disk/cgroup/timeout_test.go` + `helper_test.go`）断言均未改。
- 未 push（任务卡要求）。

## 7. 残余与诚实边界

1. **方法级合成矩阵仍在**：`helper_test.go` 的 `faultExecutor` × 五方法 × 四类 `phpop.NewFaultError(kind)` 映射、`TestKillFaultContract`、`TestTimeoutFault` 保留为协议码回归面——pending 行必须保留（§5）；移出清单的条件是该矩阵也转真（那时「真实注入」成为硬判据）。
2. **超时类的口径边界**：真实预算面是「guard 停止预算（SIGTERM 5s→SIGKILL 升级）」；`osRunner.CommandTimeout` 的方法级「调用超时 → E_UPSTREAM」映射未做真实注入（公开端无法让固定 argv 的 `php -v` 变慢），由合成矩阵覆盖。若 v1.1 后续要把该方法级预算转真，需要 -overlay 改常量 + 慢 php 的可行路径（当前 `php -v/-m/-i/--ini` 无慢化手段）。
3. **cgroup 的宿主假设**：用户会话对自有 cgroup 子树有委托写权限（本机实测 MOVE_OK）；若宿主未委托，`moveIntoScope` 会以明确错误失败（不静默）。php 子进程的 victim 确定性依赖 hog 自升 `oom_score_adj=1000`（非特权允许自升）+ 1 MiB 占位 sleep——若未来 scope 结构变化，断言会如实红。
4. **宿主状态变更**：本机安装了 `php-cli`（apt 模拟零卸载、纯增量 5 包）；这是真实 php 子进程类用例的宿主前提，已在 §1 如实记录。未装 php 的机器走 skip 原文路径。
5. **ENOSPC 的「stdout 落盘面」形态**：满盘时 `open(O_CREATE)` 可能成功而启动头写入 ENOSPC（目录项不占数据页）——用例断言「日志文件不存在或为空（无启动头、无子进程输出）」两种形态都接受，故障事实（写失败 + 可读错误 + 零拉起）不变。
6. **未改**：pending 文件、ADR、QUALITY-GATES、AGENTS、`PLUGIN-CATALOG`、kore 索引/预设、任何生产代码、既有合成用例断言。
7. **复审触发**：按 ADR-0072 §7 条件 1，runtime-php 四类已落地真实注入；待 lead 裁决 pending 行更新与（可选）方法级矩阵转真后，才可从清单移除并转硬判据；移除前不得把本报告写成「runtime-php 无合成残留」。
