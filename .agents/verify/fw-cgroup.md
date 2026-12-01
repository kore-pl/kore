# task-158 验收报告：firewall cgroup/timeout 故障转真（真 systemd scope 内核 OOM / 真生产 10s 超时）

> 执行 agent：`[agent:fw-cgroup]` · 日期：2026-12-01 · 类型：真实故障注入测试 + 门控 + 验收
> 写域：`kore-plugin-firewall/tests/fault/**`（2 个新文件 + 1 处文件头注释）、`kore/.agents/verify/fw-cgroup.md`（本报告）
> 依据：task-158、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 b/c/d、§1.3、§7 复审条件 1、[firewall-real.md](./firewall-real.md)（task-146 前置：kill/EPERM/ENOSPC 已转真）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未改生产代码与既有合成用例断言；未 push / 未 amend / 未 `git add .`

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| cgroup 转真 | ✅ 真实 systemd scope + 内核 OOM killer SIGKILL | `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue`（命令原文）承载真实 64 MiB 工作负载；父进程直读内核 `memory.max=33554432`；systemd-run 退出 137；生产错误含真实 unit 名 + 替身 stderr 原文 → `E_UPSTREAM`；journal 有 systemd OOM 原文 |
| 无残留 scope | ✅ | 收尾轮询 `systemctl --user show -p LoadState <unit>` → `not-found`；本轮全部 scope（gotmp-fwc 路径）残留计数 **0**（`systemctl --user list-units 'run-*.scope'` grep 计 0） |
| timeout 转真 | ✅ 真实慢子进程 + 生产预算 | ufw 替身 `exec sleep 30`（真实慢子进程）被生产 `commandTimeout=10s` 的 `exec.CommandContext` SIGKILL；生产把 ctx 超时改写为「命令超时（10s）」→ `E_UPSTREAM`；收敛 10.01s 落在 [9s,15s) |
| 默认门控 | ✅ skip 打印原文、exit 0 | 7 条真实用例默认 `[SKIP]`，原因含 `KORE_REAL_FAULT=""`；默认路径不启动 systemd scope / 不分配 64 MiB / 不跑 10s 慢子进程 |
| 真跑 | ✅ exit 0 | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`：7 条真实用例全 PASS；`-count=3` 亦 exit 0（36.4s） |
| 全量 | ✅ `go test ./...` exit 0；`make check` exit 0 | §4 |
| 残留合成 | ⚠️ 四方法级合成矩阵仍在 | `assertFault`/`NewFaultError` 的四类合成用例原样保留（协议码映射回归面），pending 行必须保留并更新理由（§5） |
| 提交 | firewall `4753935`（`4753935361534a3b2745c93c12327699542c6b26`） | 仅 3 个 `tests/fault/*` 文件、315 insertions / 2 deletions；父提交 `89a1d74`；DCO `-s` 已签 |

**一句话结论**：firewall 的 cgroup 与 timeout 两类从「`NewFaultError` 协议码映射」升级为「真实 systemd scope 内 64 MiB 工作负载被内核 OOM killer SIGKILL」与「真实慢子进程被生产 10s 预算 SIGKILL」，至此 ADR-0072 四类在本仓全部具备真实注入路径，且默认 `go test` 只 skip 并打印门控原文；pending 行仍须保留（四方法级合成矩阵未退役），理由见 §5。

## 1. 真伪矩阵

判定口径：**真实 = 错误来自内核对真实子进程/真实 cgroup 的裁决**（OOM killer / SIGKILL / wait status），不是进程内 `FaultError` 构造；每个真实用例先做环境探测，缺能力时 skip 并打印复现命令与原始输出。

| 类别 | 真伪 | 真实注入方式 | 接的生产路径 | 错误面 |
| --- | --- | --- | --- | --- |
| kill -9 | **真实**（task-146，未变） | 生产 `execRunner` 启动 ufw 替身，测试外部 `SIGKILL` | `execRunner.Run` → `commandError` → `classify` | `E_UPSTREAM`「…失败: signal: killed」 |
| 超时 | **真实**（本轮） | ufw 替身登记 PID 后 `exec sleep 30`（真实慢子进程），生产 `commandTimeout=10s` 的 `exec.CommandContext` 到期发真实 SIGKILL，生产改写为「命令超时（10s）」 | 同上（`internal/fwop/runner.go` 10s context 路径） | `E_UPSTREAM`「执行 `<ufw> allow …` 失败: 命令超时（10s）」 |
| 磁盘满 | **真实**（task-146，未变） | 64 KiB tmpfs 打满 → 生产 `iplistStore.saveLocked` 内核 ENOSPC | 生产状态持久化写 | `E_INTERNAL`「…no space left on device」 |
| cgroup 超限 | **真实**（本轮） | `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue <替身工作负载>`；工作负载真实分配 64 MiB ≫ 32 MiB，内核 OOM killer 发 SIGKILL，systemd-run 以 137 退出 | `execRunner.Run`（argv[0] = Resolve 的 iptables 替身入口，`firewall.rules{backend:iptables}` → `iptables -S`）→ `commandError`（stderr 非空 → detail=stderr 原文）→ `E_UPSTREAM` | `E_UPSTREAM`「执行 `<替身> -S` 失败: Running as unit: run-p*.scope; invocation ID: …\nkore-fw-cgroup-standin: pid=… cgroup=0::/user.slice/…/run-p*.scope\nkore-fw-cgroup-standin: memory.max=33554432」 |
| EPERM（领域补充，非四类） | **真实**（task-146，未变） | 非特权 iptables 内核拒绝 + 只读 EACCES | `commandError` → `E_NEED_ROOT` + hint | `E_NEED_ROOT` + `detail.hint` |

关键边界（诚实声明）：

- **OOM 击杀的替身是脚本工作负载，不是真实 ufw/iptables 二进制**：真实防火墙工具需要 root 且会改宿主防火墙，单测不碰宿主；被内核 OOM 杀死的是真实子进程（`sh`+`dd`+`tr` 树，RSS 由工作负载真实分配产生），`systemd-run`、cgroup v2、`memory.max`、OOM killer、`commandError`、`classify` 全部是真实生产/内核组件，无 `FaultError` 短路。
- **`E_UPSTREAM` 符合契约**：OOM 击杀后 systemd-run 正常退出（退出码 137），生产收到非零退出 + 非空 stderr → `commandError` 归 upstream（stderr 无权限关键词，不误判 `E_NEED_ROOT`）；任务卡「E_UPSTREAM 或按契约」的分支已按生产分类器实际行为取 `E_UPSTREAM`。
- **timeout 与 kill 共用替身夹具**：`killableUfwStandIn`（`real_helper_test.go`）登记 PID 后 `exec sleep 30`，kill 用例靠外部 SIGKILL 收敛、timeout 用例靠生产 10s 预算收敛——同一真实子进程形状，两种真实死亡来源。
- `real_cgroup_test.go` / `real_timeout_test.go` 带 `//go:build linux`；四类合成用例（`kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go`）断言一条未动，`real_helper_test.go` 仅更新文件头注释（3 类→5 类注入清单）。

## 2. 门控与 skip 原文

门控常量 `KORE_REAL_FAULT`（`tests/fault/real_helper_test.go`），值为 `"1"` 才真跑；默认同时 `fmt.Printf("[SKIP] …")` 与 `t.Skip(reason)`：

```text
[SKIP] TestRealCgroupOOMStandIn: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/真实非特权命令）
[SKIP] TestRealTimeoutSlowStandIn: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/真实非特权命令）
```

- 默认路径 `-v` 取证：两条新用例 SKIP（0.00s）、包 PASS、exit 0；默认验收命令（无 `-v`）输出 `ok …`，门控状态在代码与 `-v` 日志双面显式可核对。
- 真跑模式下的环境探测失败同样 skip 并打印复现命令与原始输出：`systemd-run`/`sh`/`dd`/`tr`/`systemctl`/`journalctl` 缺失、`/sys/fs/cgroup` 非 cgroup v2（statfs magic ≠ 0x63677270）、无用户 systemd 管理器（`systemd-run --user --scope true` 探测失败）。前提满足后机制失败一律硬红：scope 的 `memory.max ≠ 33554432`、工作负载存活到分配后（stderr 出现「survived」原文进生产错误）、journal 无 OOM 原文、scope 5s 未 GC——都直接 FAIL，不降级为 skip。

## 3. 真跑取证（2026-12-01 本机，systemd 259.9 / cgroup v2 unified）

前置探针（一次性、已清理）钉死机制行为：`systemd-run --user --scope` 会等待子进程并透传其 stderr；子进程被 OOM 击杀后 systemd-run 退出 **137**；`--collect` 可省（OOM 后 unit 自动 GC，`LoadState=not-found`）；`memory.max` 在工作负载存活期可读；journal 有 systemd 原文「The kernel OOM killer killed some processes in this unit.」。

`KORE_REAL_FAULT=1 … -v` 日志原文（节选，逐字）：

```text
=== RUN   TestRealCgroupOOMStandIn
    real_cgroup_test.go:103: 真实 cgroup OOM 证据：工作负载 pid=3482331 在 /user.slice/user-1000.slice/user@1000.service/app.slice/run-p3482331-i41184148.scope 内（父进程直读 memory.max=33554432 字节）；64 MiB 分配 → 内核 OOM killer SIGKILL，2.06s 返回 E_UPSTREAM（"执行 `/tmp/gotmp-fwc/TestRealCgroupOOMStandIn2801930836/001/iptables -S` 失败: Running as unit: run-p3482331-i41184148.scope; invocation ID: 60534f95213c4c9b9d255d9097088a60\nkore-fw-cgroup-standin: pid=3482331 cgroup=0::/user.slice/user-1000.slice/user@1000.service/app.slice/run-p3482331-i41184148.scope\nkore-fw-cgroup-standin: memory.max=33554432"）；journal 有 OOM 原文；scope 已 GC（LoadState=not-found，无残留）
--- PASS: TestRealCgroupOOMStandIn (2.09s)
=== RUN   TestRealTimeoutSlowStandIn
    real_timeout_test.go:53: 真实超时证据：慢替身 pid=3482416（/tmp/gotmp-fwc/TestRealTimeoutSlowStandIn1551712038/001/ufw exec sleep 30）被生产 commandTimeout=10s 的 context SIGKILL；10.01s 返回 E_UPSTREAM（"执行 `/tmp/gotmp-fwc/TestRealTimeoutSlowStandIn1551712038/001/ufw allow proto tcp from any to any port 8080` 失败: 命令超时（10s）"）；子进程已回收（kill(pid,0)=ESRCH）
--- PASS: TestRealTimeoutSlowStandIn (10.01s)
```

断言强度（不是只看 Go 错误文案）：

1. **真实 scope**：父进程直读 `/proc/<pid>/cgroup` 断言工作负载落在 `run-p*.scope`；直读 `/sys/fs/cgroup/<…>/memory.max` 断言 == 33554432（MemoryMax=32M 已被内核生效），不依赖替身自述。
2. **真实 OOM/SIGKILL**：pid 存活 → 64 MiB 分配 → 方法 <9s 收敛（排除 10s 超时路径）+ 错误不含「超时」；`kill(pid,0)=ESRCH` 证明已被 Wait 回收；journal（`journalctl --user --since`）按行断言含本 unit 名 + 不区分大小写 `oom`（systemd 259 原文「The kernel OOM killer killed …」）。
3. **可读错误**：生产 message 保留 systemd-run 的真实 unit 名行 + 替身工作负载的 stderr 自述（pid / cgroup 路径 / memory.max）——用户拿到错误即可定位「在哪个 scope、限额多少」。
4. **无残留 scope**：收尾轮询 `systemctl --user show -p LoadState --value <unit>` 到 `not-found`（5s 预算）；全轮跑完后 `list-units 'run-*.scope'` 中本卡路径（gotmp-fwc）残留计数 0（列表中仅存的 failed 单元是 dns/echo 其它插件历史用例，与本卡无关）。
5. **真实生产超时**：timeout 用例断言 message 含生产预算原文「命令超时（10s）」（不是测试注入的文案）、收敛耗时 [9s,15s)、`kill(pid,0)=ESRCH`（SIGKILL 后已被 reap）、无结果体。

重复性：`KORE_REAL_FAULT=1 … -count=3 ./tests/fault/...` exit 0（36.4s，21 条真实用例全 PASS，跨轮无 scope 残留）。

## 4. 退出码与门禁

| # | 命令 | 退出码 | 备注 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-fwc GOTMPDIR=/tmp/gotmp-fwc go test -count=1 ./tests/fault/...` | **0** | 默认路径；7 条真实用例 SKIP（打印门控原因），合成四类全 PASS |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-fwc GOTMPDIR=/tmp/gotmp-fwc go test -count=1 ./tests/fault/...` | **0** | 7 条真实用例 PASS、0 SKIP（12.2s） |
| 3 | `GOWORK=off GOCACHE=/tmp/gocache-fwc GOTMPDIR=/tmp/gotmp-fwc go test ./...` | **0** | 全仓 5 个含测试包 + 1 个无测试包全绿 |
| 4 | `KORE_REAL_FAULT=1 … -count=3 ./tests/fault/...` | **0** | 防一次性偶然通过（36.4s） |
| 5 | `make check`（gofmt → vet → `go test ./...` → race） | **0** | `gofmt: clean`；race 目标 `tests/boundary` PASS |
| 6 | `git show --name-only HEAD` / `git status --short` | — | 仅 3 个 `tests/fault/*` 文件；提交后工作区干净 |
| 7 | `systemctl --user list-units 'run-*.scope' --no-legend \| grep -c gotmp-fwc` | 0（计数） | 本卡 scope 残留 0 |

- 命令 1、3、5 不设 `KORE_REAL_FAULT`，只验证 skip 路径；真实注入由命令 2、4 单独验收（与 ADR-0072 §1.1 d 实跑口径一致）。

## 5. 建议 pending 行（**未改文件**，仅供 pending 执行者落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 firewall 行（第 28 行原文，task-146 轮更新过理由）：

```text
firewall|2026-12-01|v1.1|kill/disk 已真实注入（生产 execRunner 启动 ufw 替身被外部真实 SIGKILL、64 KiB tmpfs 打满后生产 iplist 持久化写触发内核 ENOSPC），EPERM 已真实注入（非特权真实 iptables 内核拒绝 + 只读执行文件 EACCES，均 E_NEED_ROOT），三类均由 KORE_REAL_FAULT=1 门控；timeout/cgroup 仍为 fwop.NewFaultError(kind)，四方法级协议码矩阵仍合成
```

建议替换为（行**仍应保留**：`assertFault`/`NewFaultError` 的四方法级合成矩阵仍在仓内，合成检测正则仍命中，不满足 ADR-0072 §1.3「已无合成迹象」的移出条件；四类真实注入已齐是否退役合成矩阵、整体移出清单，须 lead 裁决后另行处理）：

```text
firewall|2026-12-01|v1.1|四类真实注入已齐（kill=外部真实 SIGKILL 杀生产 execRunner 启动的 ufw 替身；disk=64 KiB tmpfs 打满后生产 iplist 持久化写内核 ENOSPC；timeout=真慢子进程 exec sleep 30 被生产 commandTimeout=10s context SIGKILL；cgroup=systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 内 64 MiB 工作负载被内核 OOM killer SIGKILL、systemd-run 退出 137、scope 无残留），EPERM 亦真实（非特权 iptables + 只读 EACCES），全部由 KORE_REAL_FAULT=1 门控；仅四方法级合成矩阵（assertFault/NewFaultError 协议码映射回归面）仍保留
```

说明：四段格式 `id|登记日期|期限|理由` 不变；理由内无 `|`；本报告**未修改**该文件（任务卡明确「不改 pending」）。

## 6. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-firewall` | `4753935`（`4753935361534a3b2745c93c12327699542c6b26`）`[agent:fw-cgroup] test(fault): cgroup/timeout 故障注入转真（真 systemd scope 内核 OOM / 真生产 10s 超时，KORE_REAL_FAULT 门控）` | 3 个文件、315 insertions / 2 deletions：`tests/fault/real_cgroup_test.go`（新）、`tests/fault/real_timeout_test.go`（新）、`tests/fault/real_helper_test.go`（仅文件头注释 3 类→5 类）；父提交 `89a1d74`；`git commit -s` 已签 DCO |
| 2 | `kore` | 本报告单独提交（`git log -1 --format=%H -- .agents/verify/fw-cgroup.md` 回读） | 仅 `.agents/verify/fw-cgroup.md`；因报告引用第 1 笔 sha，故单独提交（沿用 firewall-real 等验收报告惯例）；未 amend、未 `git add .` |

- 边界：`kore-plugin-firewall` 提交后 `git status` 干净；`git show --stat 4753935` 只含 `tests/fault/`。生产代码、`go.mod`、`go.sum`、Makefile、门禁脚本、`scripts/fault-synthetic-pending.txt`、既有合成用例断言均未改。
- 未 push（任务卡要求）。

## 7. 残余与诚实边界

1. **四方法级合成矩阵仍在**：`helper_test.go` 的 `assertFault` 四类矩阵（`kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go`）保留为协议码映射回归面；pending 行按 §5 更新后仍须保留，移出与否待 lead 裁决。
2. **cgroup 替身边界**：被内核 OOM 杀死的是脚本工作负载（`sh`+`dd`+`tr` 真实分配 64 MiB），不是真实 ufw/iptables 二进制（真实工具需 root 且会改宿主防火墙）；真实的是「真实 systemd scope（memory.max=33554432 直读内核）+ 真实 OOM killer SIGKILL + 生产 execRunner/commandError/classify」链路。journal 断言按「行含 unit 名 + oom（不区分大小写）」匹配，规避 systemd 文案翻译差异。
3. **timeout 用例只覆盖写路径**（`firewall.allowPort`）：读路径 status 面未重复（status 对 `E_UPSTREAM` 的渲染行为已由 task-146 的真实 SIGKILL status 用例证明共享同一生产代码）；每轮 +10s 的成本未换取新信息。
4. **cgroup 用例依赖用户 systemd 管理器与 cgroup v2 委派**：`systemd-run --user` 探测失败 / 非 cgroup v2 / `memory.max` 不可读时 skip 并打印复现命令；前提满足后机制失败（memory.max 不符、survived、journal 无 OOM、scope 残留）一律硬红。本机（systemd 259.9 / cgroup v2 unified）实测全链可用。
5. **OOM 击杀对象是 cgroup 内最大 RSS 进程**（工作负载 shell，~64 MiB），`OOMPolicy=continue` 保证 systemd 不扩大击杀面，`dd`/`tr` 经 EPIPE 自然退出后 scope 自动 GC——实测即使不加 `--collect` 也无残留（`Result=success`，非 failed 单元）。
6. **skip 可见性**：Go 在非 `-v` 且包通过时不展示测试输出，skip 原因只能在 `-v` 日志查看；这是 Go 测试框架行为，不是门控静默。默认验收命令本身 exit 0。
7. **未改**：pending 文件、ADR、QUALITY-GATES、AGENTS、`PLUGIN-CATALOG`、kore 索引/预设、任何生产代码；未 push、未 amend、未 `git add .`；探针脚本已随用随清（无临时脚本残留）。
8. **复审触发**：按 ADR-0072 §7 条件 1，firewall 四类已全部具备真实注入路径；待 lead 裁决「四方法级合成矩阵退役 + pending 行移出」后重跑门禁，把合成 WARN 升为硬判据；在此之前不得把本报告写成「firewall 合成债已清零」。
