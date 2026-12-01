# task-131 验收报告：ssl 故障转真（真实 cgroup OOM + 生产 TLS 握手超时）

> 执行 agent：`[agent:sslf-real]` · 日期：2026-12-01 · 类型：真实故障注入测试 + 门控 + 验收
> 写域：`kore-plugin-ssl/tests/fault/**`（4 个文件）、`kore/.agents/verify/sslf-real.md`（本报告）
> 依据：task-131、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/d、§1.3、§7 复审条件 1、[PLUGIN-CATALOG](../../docs/PLUGIN-CATALOG.md) §6.1、`scripts/fault-synthetic-pending.txt` ssl 行、兄弟仓真跑范式（`db-postgres/tests/fault/real_*.go`、`db-mysql/tests/fault/real_fault_helper_test.go`、`backup/tests/fault/real_*.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未改生产代码；未 push / 未 amend / 未 `git add .`；未改既有合成用例的断言。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| cgroup 转真 | ✅ 内核 OOM killer 真实 SIGKILL | systemd 用户 scope `MemoryMax=32M` + `MemorySwapMax=0` 内先跑真实 `certs.Service.SelfSign`，再派生内存子进程；scope 内 `memory.max=33554432`、`memory.swap.max=0`、`memory.events oom=1 oom_kill=1`；子进程 wait status=被 SIGKILL（exit=-1）；`--collect` 后 `LoadState=not-found`、cgroup 目录消失、不在 `list-units --all` |
| 超时 | ✅ 真实握手超时 + 真实慢上游生产预算 | 既有 `TestRealHandshakeTimeout` 补强断言（等待预算 / 超时类错误 / 地址命中）；新增 `TestRealSlowUpstreamProductionTimeout`：只 Accept 不回 TLS 的慢上游，生产默认 10s 预算在 10.009s 截断 |
| 默认门控 | ✅ skip 打印原文、exit 0 | 三条真实用例默认 `[SKIP]`，打印 `KORE_REAL_FAULT=""` 与门控原文；默认路径不访问 systemd/cgroup/真实慢上游 |
| 真跑 | ✅ exit 0（`-count=2` 22.6s 仍 0；cgroup 用例 `-count=5` 亦 0） | §4 |
| 全量 | ✅ `go test ./...` exit 0；`make check`（gofmt/vet/test/race）exit 0 | §4 |
| 残留合成 | ⚠️ kill / disk 两类仍为 `certs.FaultKind` 构造注入 | §5 建议行；本卡只要求 cgroup 与 timeout 转真 |
| 提交 | `767779f`（`767779f8701d1f77b6d6fb78a44de38b6d60b2c5`） | 仅 4 个 `tests/fault/*` 文件，791 insertions / 1 deletion；父提交 `52f5280` |

**一句话结论**：ssl 的 cgroup 类从「`faultError(FaultCgroupLimit)` 协议码映射」升级为「真实 systemd 用户 scope + 内核 OOM SIGKILL + 内核记账 + 真实签发产物 + 零残留 scope」；timeout 类从「仅一条 200ms 握手超时旁证」补强为「真实握手超时断言 + 真实慢上游 10s 生产预算实跑」；默认 `go test` 只 skip 并打印门控原文，`KORE_REAL_FAULT=1` 真跑 exit 0；kill / disk 仍合成，pending 行应保留并更新理由。

## 1. 真伪矩阵（四类）

| 类别 | 真伪 | 真实注入方式 | 接的生产路径 | 错误面 |
| --- | --- | --- | --- | --- |
| kill -9 | **合成（未变）** | `certs.Options{Fault: FaultKill}` → `faultError` | 方法入口拦截 | `E_UPSTREAM`「证书操作进程被 kill -9 终止」 |
| 超时 | **真实** | ① 本地 TCP 监听只 listen 不 Accept/不说话，200ms 预算；② 慢上游 Accept 后一个 TLS 字节都不回，零值预算走生产默认 10s | `certs.Service.Verify` → `probeTLS` → `tls.Dialer.DialContext`（`internal/certs/verify.go:12` 生产常量 10s） | 观测值 `reachable=false` + `error`（`context deadline exceeded`），不映射协议错误 |
| 磁盘满 | **合成（未变）** | `certs.Options{Fault: FaultDiskFull}` → `faultError` | 方法入口拦截 | `E_INTERNAL`「磁盘满（ENOSPC）」 |
| cgroup 超限 | **真实** | `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0` 内跑替身：真实 `SelfSign` 落盘后派生 hog 子进程触碰内存 → 内核 OOM killer SIGKILL；`OOMPolicy=continue` 让 leader 存活落盘 `memory.events` | `certs.Service.SelfSign` → `issueSelfSigned` → `atomicWriteFile` → `List` 回读（真实生产签发入口） | scope 内可读诊断 + 父测试核对 `memory.events oom_kill` 与 SIGKILL wait status |

关键边界（诚实声明）：

- **cgroup 的「替身」不是 `bin/ssl` 进程本身**：本仓插件不是自包含 CLI，其协议面必须由 kore 内核经 UDS 驱动（`main.go:run → handshake → serve`），cgroup 故障域在进程层，单测里没有真实内核。替身 = 同一测试二进制 + 真实 `internal/certs` 生产签发入口；被 kill 的进程确实在跑生产代码，kill 也确实来自内核 OOM killer，不是构造注入。
- **「可读错误」的生产侧边界**：本仓没有子进程守护/协议错误映射层（那在 kore 内核），真实 OOM 的协议错误归因无法在本仓端到端复现；本用例由 scope 内 leader 输出可读诊断（`cgroup OOM：... SIGKILL ...`）并落盘内核取证，插件侧 `E_INTERNAL` 的 OOM 文案仍由既有合成用例 `TestFaultCgroupLimit` 覆盖。两者叠加覆盖「真实故障事实」与「协议错误面」，不把替身写成端到端生产故障。

## 2. 门控与 skip 原文

门控常量 `KORE_REAL_FAULT`（`tests/fault/real_gate_test.go`），只有值为 `"1"` 才真跑。默认跳过时同时 `fmt.Printf("[SKIP] ...")` 与 `t.Skip(reason)`，原文含门控当前值：

```text
[SKIP] TestRealCgroupSigningUnderLimit: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（systemd user scope 32M 限额下跑真实签发入口（对照组））；当前 KORE_REAL_FAULT=""（默认 go test 不访问 systemd/cgroup/真实慢上游）
[SKIP] TestRealCgroupOOM: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（systemd user scope 32M 限额内真实 OOM（SIGKILL））；当前 KORE_REAL_FAULT=""（默认 go test 不访问 systemd/cgroup/真实慢上游）
[SKIP] TestRealSlowUpstreamProductionTimeout: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（真实慢上游 + 生产默认 TLS 握手预算）；当前 KORE_REAL_FAULT=""（默认 go test 不访问 systemd/cgroup/真实慢上游）
```

- `go test` 非 `-v` 时 Go 不展示通过/跳过用例的测试输出（本仓实测），因此 skip 原文以 `-v` 日志取证；门控状态在代码与输出中都显式可核对，不做静默跳过。
- 真跑模式下的环境探测（`requireCgroupSupport`）：`systemd-run` / `systemctl` 在 PATH、`XDG_RUNTIME_DIR` 与 `DBUS_SESSION_BUS_ADDRESS` 非空、`/sys/fs/cgroup` 是 cgroup v2、一次性 probe scope 内 `memory.max` 实际等于 33554432。任一不满足 → 打印原因与复现命令后 skip，**不把环境缺失伪装成通过**；本机全部满足，真跑为 PASS（非 SKIP）。
- 慢上游用例的监听与端口由内核分配（`127.0.0.1:0`），不依赖外网、不依赖证书文件。

## 3. 真跑取证（2026-12-01 本机）

命令（先 `mkdir -p /tmp/gocache-sslf /tmp/gotmp-sslf`，与验收口径逐字一致）：

```bash
GOWORK=off GOCACHE=/tmp/gocache-sslf GOTMPDIR=/tmp/gotmp-sslf \
  go test -count=1 ./tests/fault/...                    # exit 0

KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-sslf GOTMPDIR=/tmp/gotmp-sslf \
  go test -count=1 ./tests/fault/...                    # exit 0

GOWORK=off GOCACHE=/tmp/gocache-sslf GOTMPDIR=/tmp/gotmp-sslf \
  go test ./...                                         # exit 0
```

`-v` 日志原文（节选）：

```text
=== RUN   TestRealCgroupSigningUnderLimit
    cgroup_real_test.go:37: 对照组：scope 内 memory.max=33554432 memory.swap.max=0，真实签发成功（cgroup-real.example.com.crt），scope=sslf-fault-sign-651419-1796088268230339264 已回收（58ms）
--- PASS: TestRealCgroupSigningUnderLimit (0.07s)
=== RUN   TestRealCgroupOOM
    cgroup_real_test.go:83: helper: cgroup OOM：hog 子进程 pid=651456 被内核 OOM killer 以 SIGKILL 终止（memory.events oom=1 oom_kill=1）；scope 内 memory.max=33554432 memory.swap.max=0，oom_kill=1，真实签发=cgroup-real.example.com.crt，scope=sslf-fault-oom-leader-651419-1796088268327490674 无残留
--- PASS: TestRealCgroupOOM (0.10s)
=== RUN   TestRealHandshakeTimeout
    timeout_test.go:69: 真实握手超时：预算=200ms 实际=201ms error="context deadline exceeded"
--- PASS: TestRealHandshakeTimeout (0.20s)
=== RUN   TestRealSlowUpstreamProductionTimeout
    timeout_test.go:100: 真实慢上游：127.0.0.1:38079 不回 TLS，生产预算在 10.009s 截断，error="context deadline exceeded"
--- PASS: TestRealSlowUpstreamProductionTimeout (10.01s)
```

断言强度（不是只看 Go 错误文案）：

1. **cgroup 限额**：scope 内 `/sys/fs/cgroup<path>/memory.max=33554432`、`memory.swap.max=0`，且 `<path>` 含本用例唯一 unit 名——限额确实施加在了跑生产代码的进程上。
2. **内核 OOM**：同目录 `memory.events` 的 `oom=1`、`oom_kill=1`，且断言 ≥1——不是普通 exit-code 或测试自己 kill。
3. **SIGKILL**：hog 子进程 wait status `signaled=true`、`signal=killed`、`exit_code=-1`（128+9）——死亡方式是内核 SIGKILL，不是正常退出。
4. **真实签发**：OOM 前 `SelfSign` 已完成，证书目录恰好 1 张 `.crt` + 1 个 `.key`、无 `.tmp`、非空；父测试用生产 `List` 回读，`count=1 / self_signed=true / domain=cgroup-real.example.com`。
5. **可读错误**：scope 内 leader 输出 `cgroup OOM：... SIGKILL ... memory.events oom=1 oom_kill=1`，父测试核对 stderr 原文。
6. **零残留**：`--collect` 后 `LoadState=not-found`、cgroup 目录 `stat=no such file`、`list-units --all --type=scope` 不含该 unit；另置 `reset-failed` 兜底，异常路径不留 failed 记录。

重复性：`KORE_REAL_FAULT=1 ... -count=5 -run TestRealCgroup` exit 0（5 轮全部 PASS，1.2s）；`KORE_REAL_FAULT=1 ... -count=2 ./tests/fault/...` exit 0（22.6s）。

## 4. 退出码与门禁

| # | 命令 | 退出码 | 备注 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-sslf GOTMPDIR=/tmp/gotmp-sslf go test -count=1 ./tests/fault/...` | **0** | 47 RUN / 14 PASS / 3 SKIP（skip=三条真实用例） |
| 2 | `KORE_REAL_FAULT=1 … go test -count=1 ./tests/fault/...` | **0** | 47 RUN / 17 PASS / 0 SKIP（真实用例全跑） |
| 3 | `go test ./...`（同 env） | **0** | 全仓 7 个含测试包全绿 |
| 4 | `KORE_REAL_FAULT=1 … -count=2 ./tests/fault/...` | **0** | 防一次性偶然通过 |
| 5 | `KORE_REAL_FAULT=1 … -count=5 -run TestRealCgroup ./tests/fault/` | **0** | 5 轮 cgroup 真实注入均 PASS |
| 6 | `make check`（gofmt → vet → `go test ./...` → race） | **0** | `gofmt: clean`；race 目标 `tests/boundary` PASS |
| 7 | 残留复核：`systemctl --user list-units --all --type=scope` / `find /sys/fs/cgroup -name 'sslf-fault-*'` | — | 均无 `sslf-fault-*` 残留（grep 自身命令行命中的假阳性已排除） |

- 命令 3、6 不设 `KORE_REAL_FAULT`，只验证 skip 路径；真实注入由命令 2/4/5 单独验收（与 ADR-0072 §1.1 d 实跑口径一致）。
- `GOTMPDIR` 目录需先存在，否则 `go test` 直接报错；验收前已 `mkdir -p`。

## 5. 建议 pending 行（**未改文件**，仅供 task 执行者落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 ssl 行（第 37 行原文）：

```text
ssl|2026-12-01|v1.1|四类通过 certs.FaultKind 构造注入（KORE_FAULT 同源）；仅 timeout_test.go 真实 TLS 握手超时为旁证
```

建议替换为（行**仍应保留**在清单——kill / disk 两类仍是构造注入，不满足移出条件）：

```text
ssl|2026-12-01|v1.1|kill/disk 仍为 certs.FaultKind 构造注入；cgroup 已真实注入（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内跑真实 SelfSign，内核 OOM killer SIGKILL 内存子进程，memory.events oom_kill=1，scope 无残留）；timeout 已真实注入（真实 TLS 握手超时 + 真实慢上游 10s 生产预算），两类均由 KORE_REAL_FAULT=1 门控
```

说明：四段格式 `id|登记日期|期限|理由` 不变；本报告**未修改**该文件（任务卡明确「不改 pending 文件」）。

## 6. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-ssl` | `767779f`（`767779f8701d1f77b6d6fb78a44de38b6d60b2c5`）`[agent:sslf-real] test(fault): 真实 cgroup OOM 与生产 TLS 握手超时用例` | 4 个文件、791 insertions / 1 deletion：新增 `tests/fault/cgroup_real_test.go`、`tests/fault/real_gate_test.go`、`tests/fault/real_harness_linux_test.go`；改 `tests/fault/timeout_test.go`（补强断言 + 生产预算用例）；父提交 `52f5280`；带 DCO `-s` |
| 2 | `kore` | 本报告单独提交（`git log -1 --format=%H -- .agents/verify/sslf-real.md` 回读） | 仅 `.agents/verify/sslf-real.md`；因报告引用第 1 笔 sha，故单独提交（沿用本仓既定惯例）；未 amend、未 `git add .` |

- 边界：`kore-plugin-ssl` 提交后 `git status` 为空；`git show --stat 767779f` 只含 `tests/fault/`。生产代码、`go.mod`、`go.sum`、Makefile、门禁脚本、既有合成用例断言均未改。
- 未 push（任务卡要求）。

## 7. 残余与诚实边界

1. **kill / disk 仍是合成**：`kill_test.go` / `disk_test.go` 走 `certs.FaultKind` 构造注入，只验证协议码映射，不是真实 SIGKILL / ENOSPC；pending 行必须保留（§5）。
2. **cgroup 替身边界**：未运行真实 `bin/ssl` 进程（无自包含 CLI，协议面依赖 kore 内核 UDS）；真实故障发生在「真实生产签发入口 + 真实内核 OOM」上，测试侧 supervisor（leader/hog）是替身夹具，不是生产代码。kore 内核侧的「子进程死亡 → 协议错误」映射不在本仓，未在本轮覆盖。
3. **可读错误分两层**：真实 OOM 的可读诊断由 scope 内 leader 产出并被父测试核对；插件协议层 `E_INTERNAL` 的 OOM 文案由既有合成用例覆盖。两层证据都在，但不是同一条端到端链路。
4. **skip 可见性**：Go 在非 `-v` 且测试全通过/跳过时不展示包内测试输出，skip 原因只能在 `-v` 日志查看；这是 Go 测试框架行为，不是门控静默。
5. **未改**：pending 文件、ADR、QUALITY-GATES、AGENTS、`PLUGIN-CATALOG`、kore 索引/预设、任何生产代码。
6. **复审触发**：按 ADR-0072 §7 条件 1，ssl 的 cgroup/timeout 已落地真实注入；待 kill/disk 转真后再从 pending 清单移除 ssl 行；移除前不得把本报告写成「ssl 四类已全部真实」。
