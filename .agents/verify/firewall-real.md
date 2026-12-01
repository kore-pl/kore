# task-146 验收报告：firewall 故障转真（真 SIGKILL / 真 EPERM / 真 ENOSPC）

> 执行 agent：`[agent:firewall-real]` · 日期：2026-12-01 · 类型：真实故障注入测试 + 门控 + 验收
> 写域：`kore-plugin-firewall/tests/fault/**`（4 个新文件）、`kore/.agents/verify/firewall-real.md`（本报告）
> 依据：task-146、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 b/c/d、§1.3、§7 复审条件 1、[PLUGIN-CATALOG](../../docs/PLUGIN-CATALOG.md) §6.1、`scripts/fault-synthetic-pending.txt` 第 28 行 `firewall`、兄弟仓真跑范式（`kore-plugin-db-mysql/tests/fault/real_disk_test.go`、`kore-plugin-waf/tests/fault/real_kill_test.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未改生产代码；未 push / 未 amend / 未 `git add .`；既有合成用例断言一条未动。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| kill -9 转真 | ✅ 真实 SIGKILL 杀死真实子进程 | 生产 `execRunner`（`exec.CommandContext`）启动 ufw 替身；测试从外部 `syscall.Kill(pid, SIGKILL)`；生产 `commandError` 收到 `*exec.ExitError` 原文 `signal: killed` → `E_UPSTREAM`；`kill(pid,0)=ESRCH` 证明已回收 |
| EPERM 转真 | ✅ 真实非特权拒绝 + 真实只读执行拒绝 | ① 非 root 执行真实 `/usr/sbin/iptables -S`：内核拒绝（exit 4，`Permission denied (you must be root)`）→ `E_NEED_ROOT` + `detail.hint`；② 0644 无执行位 ufw 替身：`fork/exec ... permission denied` → `E_NEED_ROOT` + hint |
| ENOSPC 转真 | ✅ 真实内核 ENOSPC | `unshare -rm` 子进程内挂 64 KiB tmpfs 并打满（控制组 `dd` 与 1 字节写均返回 ENOSPC）；生产 `firewall.bruteSet` → `iplistStore.saveLocked` 写入返回 `no space left on device` → `E_INTERNAL`，无 `.iplist-*` 半写残留 |
| 默认门控 | ✅ skip 打印原因、exit 0 | 5 条真实用例默认 `[SKIP]`，原因含 `KORE_REAL_FAULT=""`；默认路径不启动真实子进程、不挂 tmpfs、不跑非特权 iptables |
| 真跑 | ✅ exit 0 | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`：5 条真实用例全 PASS、0 SKIP；`-count=3` 亦 exit 0 |
| 全量 | ✅ `go test ./...` exit 0；`make check` exit 0 | §4 |
| 残留合成 | ⚠️ timeout / cgroup 两类仍为 `fwop.NewFaultError(kind)` | §1 / §5；本卡未要求这两类转真，pending 行保留 |
| 提交 | firewall `89a1d74`（`89a1d7464eb3e21ee3b85fd28437d8acee8de9e8`） | 仅 4 个 `tests/fault/*` 新文件，555 insertions；父提交 `7614bd3`；DCO `-s` 已签 |

**一句话结论**：firewall 的 kill / disk 两类从「`NewFaultError` 协议码映射」升级为「真实子进程 SIGKILL / 真实内核 ENOSPC 命中生产持久化写」，并按任务卡补了防火墙特有的真实 EPERM（非特权 iptables + 只读执行文件）；五条真实用例由 `KORE_REAL_FAULT=1` 门控，默认 `go test` 只 skip 并打印门控原文；timeout / cgroup 仍是合成，pending 行必须保留并更新理由。

## 1. 真伪矩阵

判定口径：**真实 = 错误来自内核对真实子进程的 wait status / 对真实文件系统的 errno**，不是进程内 `FaultError` 构造；每个真实用例先做环境探测，缺能力时 skip 并打印复现命令与原始输出，不把 skip 当通过。

| 类别 | 真伪 | 真实注入方式 | 接的生产路径 | 错误面 |
| --- | --- | --- | --- | --- |
| kill -9 | **真实** | 生产 `execRunner` 启动 ufw 替身脚本（真实 fork/exec）；替身登记 PID 后 `exec sleep 30`，测试读 PID 后外部 `SIGKILL` | `Runtime.run` → `execRunner.Run` → `commandError` → `classify` | `E_UPSTREAM`「执行 `<ufw> allow ...` 失败: signal: killed」；`firewall.status` 不报协议错误，`error` 字段保留原文且 `available=false` |
| 超时 | 合成（未变） | `fwop.NewFaultError(fwop.FaultTimeout, ...)` | `classify` 映射 | `E_UPSTREAM`「调用超时」 |
| 磁盘满 | **真实** | 64 KiB tmpfs 打满后，生产 `firewall.bruteSet` → `iplistStore.saveLocked` 的 `os.CreateTemp/Write` 返回内核 ENOSPC | 生产状态持久化写（`internal/fwop/iplist.go`） | `E_INTERNAL`「保存防爆破配置失败：write ...: no space left on device」 |
| cgroup 超限 | 合成（未变） | `fwop.NewFaultError(fwop.FaultCgroup, ...)` | `classify` 映射 | `E_UNSUPPORTED`「cgroup 限额触发」 |
| EPERM（任务卡补充，非 ADR 四类之一） | **真实** | ① 非 root 执行真实 `/usr/sbin/iptables -S`（内核 netlink 拒绝）；② `0644` 只读 ufw 替身的 `fork/exec` 返回 EACCES | `commandError` → `isPermissionDetail` → `classify` → `needRoot` | `E_NEED_ROOT` + `detail.hint`（ADR-0018 可操作提示） |

关键边界（诚实声明）：

- **kill 的替身是 ufw 脚本，不是真实 ufw 二进制**：真实 ufw 需要 root 且会改宿主防火墙，单测不碰宿主。被 SIGKILL 的是真实子进程，死亡来自内核信号；`execRunner`、`commandError`、`classify` 全是生产代码，不是 `FaultError` 短路。
- **ENOSPC 的注入面是插件自己的状态持久化，不是 ufw 写盘**：本插件唯一自有磁盘写是 `iplistStore.saveLocked`；ufw/iptables 自身 ENOSPC 只会以命令 stderr 进入 `E_UPSTREAM`，不在本仓可控范围。因此真实 ENOSPC 落在 `firewall.bruteSet` 的持久化写路径，错误码 `E_INTERNAL` 与合成 disk 契约一致。
- **EPERM 不是 ADR-0072 四类之一**：它是 firewall「ufw/iptables 需要 root」的领域故障，按任务卡要求补真实注入，不参与「四类齐不齐」的判定，也不改变 pending 行的四类口径。
- `real_*_test.go` 全部带 `//go:build linux`；合成四类用例（`kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go`）原样保留，断言未动。

## 2. 门控与 skip 原文

门控常量 `KORE_REAL_FAULT`（`tests/fault/real_helper_test.go`），只有值为 `"1"` 才真跑。默认跳过时同时 `fmt.Printf("[SKIP] ...")` 与 `t.Skip(reason)`，原因含门控当前值：

```text
[SKIP] TestRealENOSPCStatePersist: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/真实非特权命令）
[SKIP] TestRealSIGKILLStandInUfw: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/真实非特权命令）
[SKIP] TestRealSIGKILLStandInStatus: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/真实非特权命令）
[SKIP] TestRealPermissionNonRootIptables: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/真实非特权命令）
[SKIP] TestRealPermissionReadOnlyBinary: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/真实非特权命令）
```

- `go test` 不加 `-v` 时 Go 不展示通过/跳过用例的测试输出（本仓 Go 1.26 实测），因此 skip 原文以 `-v` 日志取证；默认验收命令（无 `-v`）只输出 `ok ... exit 0`，门控状态在代码与 `-v` 输出中显式可核对，不做静默跳过。
- 真跑模式下的环境探测失败同样 skip 并打印原始输出：`unshare`/`sh` 缺失、tmpfs 限额不可用（附复现命令与 dd 原文）、euid=0 或带 CAP_NET_ADMIN（无法复现非特权拒绝）、只读文件执行未返回 EACCES。本机全部满足，真跑为 PASS（非 SKIP）。
- ENOSPC 用例的子进程断言全是硬失败（不 skip），父进程核对子进程 exit 0 且输出含「真实 ENOSPC 证据」标记，避免「子进程 skip、父进程 exit 0」的假通过。

## 3. 真跑取证（2026-12-01 本机）

命令（先 `mkdir -p /tmp/gocache-fw /tmp/gotmp-fw`，与验收口径逐字一致）：

```bash
GOWORK=off GOCACHE=/tmp/gocache-fw GOTMPDIR=/tmp/gotmp-fw \
  go test -count=1 ./tests/fault/...                    # exit 0

KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-fw GOTMPDIR=/tmp/gotmp-fw \
  go test -count=1 ./tests/fault/...                    # exit 0

GOWORK=off GOCACHE=/tmp/gocache-fw GOTMPDIR=/tmp/gotmp-fw \
  go test ./...                                         # exit 0
```

`KORE_REAL_FAULT=1 ... -v` 日志原文（节选）：

```text
=== RUN   TestRealENOSPCStatePersist
    real_disk_test.go:81: 子用例证据：real_disk_test.go:43: 真实 ENOSPC 证据：tmpfs 容量 65536 字节；200 KiB 填充 → 内核 ENOSPC；firewall.bruteSet → E_INTERNAL（"保存防爆破配置失败：write /tmp/gotmp-fw/TestRealENOSPCStatePersist2945189044/001/.iplist-957625221.tmp: no space left on device"）；状态目录无 .iplist-* 半写残留
--- PASS: TestRealENOSPCStatePersist (0.01s)
=== RUN   TestRealSIGKILLStandInUfw
    real_kill_test.go:54: 真实 SIGKILL 证据：生产 execRunner 启动 ufw 替身 pid=2194957（argv 含 /tmp/gotmp-fw/TestRealSIGKILLStandInUfw2661414748/001/ufw）；外部发送 SIGKILL 后 0.2ms 返回 E_UPSTREAM（"执行 `/tmp/gotmp-fw/TestRealSIGKILLStandInUfw2661414748/001/ufw allow proto tcp from any to any port 8080` 失败: signal: killed"）；子进程已回收（kill(pid,0)=ESRCH）
--- PASS: TestRealSIGKILLStandInUfw (0.00s)
=== RUN   TestRealSIGKILLStandInStatus
    real_kill_test.go:93: 真实 SIGKILL(status) 证据：pid=2194959 被 SIGKILL；status 结果={"backend":"ufw","available":false,"enabled":false,"default_in":"","rules_count":0,"error":"执行 `/tmp/gotmp-fw/TestRealSIGKILLStandInStatus1740615587/001/ufw status verbose` 失败: signal: killed"}
--- PASS: TestRealSIGKILLStandInStatus (0.00s)
=== RUN   TestRealPermissionNonRootIptables
    real_permission_test.go:65: 真实 EPERM 证据：非 root 执行 /usr/sbin/iptables -S，内核拒绝（探测退出 exit status 4；原文 "iptables v1.8.11 (nf_tables): Could not fetch rule set generation id: Permission denied (you must be root)"）；firewall.rules → E_NEED_ROOT（"执行 `/usr/sbin/iptables -S` 失败: iptables v1.8.11 (nf_tables): Could not fetch rule set generation id: Permission denied (you must be root)（插件需要 root 权限才能读取/修改防火墙）"，带 detail.hint）
--- PASS: TestRealPermissionNonRootIptables (0.00s)
=== RUN   TestRealPermissionReadOnlyBinary
    real_permission_test.go:110: 真实 EACCES 证据：只读替身 /tmp/gotmp-fw/TestRealPermissionReadOnlyBinary1409311943/001/ufw mode=-rw-r--r--，内核 fork/exec 拒绝（fork/exec /tmp/gotmp-fw/TestRealPermissionReadOnlyBinary1409311943/001/ufw: permission denied）；firewall.allowPort → E_NEED_ROOT（"执行 `/tmp/gotmp-fw/TestRealPermissionReadOnlyBinary1409311943/001/ufw allow proto tcp from any to any port 8080` 失败: fork/exec /tmp/gotmp-fw/TestRealPermissionReadOnlyBinary1409311943/001/ufw: permission denied（插件需要 root 权限才能读取/修改防火墙）"，带 detail.hint）
--- PASS: TestRealPermissionReadOnlyBinary (0.00s)
```

断言强度（不是只看 Go 错误文案）：

1. **真实信号**：kill 用例先确认替身进程存活，再外部 `SIGKILL`；生产方法在 5s 预算内返回，错误含 `signal: killed`，且不含「超时」（排除 10s context 超时路径）；`kill(pid,0)=ESRCH` 证明已被 `Wait` 回收。
2. **真实非特权**：先独立探测真实 iptables 的退出码与 stderr，再走生产 `firewall.rules`，两层都命中内核 `Permission denied (you must be root)`；`detail.hint` 经 JSON 解析并断言指向 root。
3. **真实只读**：`os.Stat` 断言替身权限无执行位（0644）；独立探测 `errors.Is(err, fs.ErrPermission)`；生产 `allowPort` 复用同一条执行面。
4. **真实 ENOSPC**：`statfs` 断言目录容量 65536 字节；控制组 200 KiB 写与 1 字节写均由内核返回 ENOSPC；生产 `bruteSet` 错误含 `no space left on device`；状态目录只剩 `fill.bin`，无 `.iplist-*` 半写残留。
5. **不静默成功**：所有真实用例失败路径都断言「无结果体 + 协议错误码 + 非空 message」；`status` 用例断言 `available=false` 且 `error` 保留原文。

重复性：`KORE_REAL_FAULT=1 ... -count=3 ./tests/fault/...` exit 0（15 条真实用例全 PASS）。

## 4. 退出码与门禁

| # | 命令 | 退出码 | 备注 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-fw GOTMPDIR=/tmp/gotmp-fw go test -count=1 ./tests/fault/...` | **0** | 默认路径；5 条真实用例 SKIP（打印门控原因），合成四类全 PASS |
| 2 | `KORE_REAL_FAULT=1 … go test -count=1 ./tests/fault/...` | **0** | 5 条真实用例 PASS、0 SKIP |
| 3 | `go test ./...`（同 env） | **0** | 全仓 5 个含测试/无测试包全绿 |
| 4 | `KORE_REAL_FAULT=1 … -count=3 ./tests/fault/...` | **0** | 防一次性偶然通过 |
| 5 | `make check`（gofmt → vet → `go test ./...` → race） | **0** | `gofmt: clean`；race 目标 `tests/boundary` PASS |
| 6 | `git show --name-only HEAD` / `git status --short` | — | 仅 4 个 `tests/fault/*` 新文件；提交后工作区干净 |

- 命令 1、3、5 不设 `KORE_REAL_FAULT`，只验证 skip 路径；真实注入由命令 2、4 单独验收（与 ADR-0072 §1.1 d 实跑口径一致）。

## 5. 建议 pending 行（**未改文件**，仅供 task 执行者落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 firewall 行（第 28 行原文）：

```text
firewall|2026-12-01|v1.1|四类共用 fwop.NewFaultError(kind)，无真实物理故障
```

建议替换为（行**仍应保留**在清单——timeout / cgroup 两类与四方法级矩阵仍是构造注入，不满足移出条件，ADR-0072 §1.3）：

```text
firewall|2026-12-01|v1.1|kill/disk 已真实注入（生产 execRunner 启动 ufw 替身被外部真实 SIGKILL、64 KiB tmpfs 打满后生产 iplist 持久化写触发内核 ENOSPC），EPERM 已真实注入（非特权真实 iptables 内核拒绝 + 只读执行文件 EACCES，均 E_NEED_ROOT），三类均由 KORE_REAL_FAULT=1 门控；timeout/cgroup 仍为 fwop.NewFaultError(kind)，四方法级协议码矩阵仍合成
```

说明：四段格式 `id|登记日期|期限|理由` 不变；理由内无 `|`；本报告**未修改**该文件（任务卡明确「不改 pending 文件」）。

## 6. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-firewall` | `89a1d74`（`89a1d7464eb3e21ee3b85fd28437d8acee8de9e8`）`[agent:firewall-real] test(fault): 故障注入转真（真 SIGKILL/EPERM/ENOSPC，KORE_REAL_FAULT 门控）` | 4 个新文件、555 insertions：`tests/fault/real_helper_test.go`、`real_kill_test.go`、`real_permission_test.go`、`real_disk_test.go`；父提交 `7614bd3`；`git commit -s` 已签 DCO |
| 2 | `kore` | 本报告单独提交（`git log -1 --format=%H -- .agents/verify/firewall-real.md` 回读） | 仅 `.agents/verify/firewall-real.md`；因报告引用第 1 笔 sha，故单独提交（沿用 ssl / dbmysql 等验收报告惯例）；未 amend、未 `git add .` |

- 边界：`kore-plugin-firewall` 提交后 `git status` 为空；`git show --stat 89a1d74` 只含 `tests/fault/`。生产代码、`go.mod`、`go.sum`、Makefile、门禁脚本、`scripts/fault-synthetic-pending.txt`、既有合成用例断言均未改。
- 未 push（任务卡要求）。

## 7. 残余与诚实边界

1. **timeout / cgroup 仍是合成**：`timeout_test.go` / `cgroup_test.go` 走 `fwop.NewFaultError(kind)`，只验证协议码映射，不是真实超时 / 真实 cgroup 限额；pending 行必须保留（§5）。
2. **kill 替身边界**：被 SIGKILL 的 ufw 是真实可执行脚本，不是真实 `/usr/sbin/ufw`（真实 ufw 需 root 且会改宿主防火墙）；真实的是「真实 fork/exec + 内核 SIGKILL + 生产 execRunner/commandError/classify」链路。
3. **ENOSPC 注入面边界**：真实 ENOSPC 落在插件自有状态持久化（`firewall.bruteSet` → `iplistStore.saveLocked`），不是 ufw 自身写盘；ufw/iptables 侧的磁盘满只会以命令 stderr 呈现为 `E_UPSTREAM`，本仓无法端到端复现。
4. **EPERM 不是 ADR 四类**：它是 firewall 领域补充项（root 依赖），不改变「kill/超时/磁盘满/cgroup」四类计数；非特权 iptables 用例在 root 或带 CAP_NET_ADMIN 的环境会 skip 并打印复现命令。
5. **skip 可见性**：Go 在非 `-v` 且包通过时不展示测试输出，skip 原因只能在 `-v` 日志查看；这是 Go 测试框架行为，不是门控静默。默认验收命令本身 exit 0。
6. **环境依赖**：ENOSPC 用例依赖 `unshare -rm` + user/mount 命名空间 + tmpfs 限额；不可用时父用例 skip 并打印 `unshare -rm sh -c 'mount -t tmpfs -o size=64k ... && dd ...'` 复现命令，子用例绝不 skip 过夜。
7. **未改**：pending 文件、ADR、QUALITY-GATES、AGENTS、`PLUGIN-CATALOG`、kore 索引/预设、任何生产代码；未 push、未 amend、未 `git add .`。
8. **复审触发**：按 ADR-0072 §7 条件 1，firewall 的 kill/disk 与 EPERM 已落地真实注入；待 timeout/cgroup 转真后再从 pending 清单删除 firewall 行；移除前不得把本报告写成「firewall 四类已全部真实」。
