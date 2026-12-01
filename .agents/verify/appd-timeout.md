# task-160 验收报告：app-deploy 超时真实注入（真实 docker run 替身 + 生产最小预算 -overlay）

> 执行 agent：`[agent:appd-timeout]` · 日期：2026-12-01 · 仓：`kore-plugin-app-deploy`（`main`）
> 写域：`kore-plugin-app-deploy/tests/fault/**`、`kore/.agents/verify/appd-timeout.md`（本报告）
> 依据：task-160、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 d/e、§1.3、§7 条件 1、`scripts/fault-synthetic-pending.txt` app-deploy 行、先例 [backup-timeout](./backup-timeout.md)（task-153）、既有真实用例（`real_kill_test.go` / `real_disk_test.go` / `real_cgroup_test.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §6 给建议行）；未 push / 未 amend / 未 `git add .`；**仓库生产代码零改动**（超时预算仅测试构建 `-overlay` 注入，边界见 §2）

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 超时转真 | ✅ 真实子进程被生产默认预算路径终止 | 生产 `app-deploy.deploy` → `Runtime.callDeploy` → 生产 `DockerClient.run`（`internal/apop/docker.go:280` `exec.CommandContext` + `context.WithTimeout`）拉起 docker CLI 替身；`docker ps` 快照先成功，预算耗尽落在真正的部署命令 `docker run` 上（替身 `exec sleep 5`） |
| 超时文案 | ✅ E_UPSTREAM 且带预算 | `E_UPSTREAM`「docker 命令超时（1s），已终止：docker run」（`docker.go:291` 超时分支原文，含注入的最小预算与子命令名）；非「docker 命令失败」退出码/信号分支，message 不含 `signal` |
| 进程回收 | ✅ `kill(pid,0)=ESRCH` | 替身把 `$$` 写入 `runner.pid`，`exec` 保证被终止的 PID 就是生产 runner 启动并 `Wait` 的那个进程；结果返回后断言 ESRCH |
| 无半成品 | ✅ 记录/容器/env 零残留 | 写部署记录在 `docker run` 成功之后（`deploy.go:110-125` 持锁读改写），run 超时后 `deployments.json` 不含本部署记录；`runService` 的 0600 env 文件无 `.env-*` 残留；失败后 `app-deploy.list` 返回 `"count":0`（无容器/网络） |
| 默认门控 | ✅ skip 打印原文、exit 0 | 未设 `KORE_REAL_FAULT` 时父/子用例均 `[SKIP]`（原文见 §4），不碰真实子进程 |
| 真跑 | ✅ exit 0 | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` exit 0（1.257s）；子用例在最小预算构建内实跑，耗时 1.002s ∈ [1s, 4s) |
| 全量 | ✅ exit 0 | `go vet ./tests/fault/...` 0；`go test ./...` 0；`make check` 0（gofmt→vet→test→race） |
| 改动范围 | ✅ 仅 `tests/fault/` | `git show --stat f9ee28b` = `tests/fault/real_timeout_test.go`（+258，仅此一文件） |
| pending | ✅ 未改文件 | 建议行见 §6，由持写域任务落库 |
| 残余合成 | ⚠️ 3 方法×四类矩阵 | 见 §8；pending 行不能删 |

**一句话结论**：app-deploy 的 timeout 从「进程内 `faultExecutor{FaultTimeout}` → `NewFaultError` 协议码映射」升级为「真实子进程 + 生产 `exec.CommandContext` 真实 deadline 终止 + 生产 `Wait` 回收 + 可读 `E_UPSTREAM` 超时文案 + 零半成品」；因生产默认预算是 300s 常量，最小预算 1s 仅在测试构建以 `-overlay` 注入（仓库生产代码零改动，见 §2），默认 `go test` 只 skip，`KORE_REAL_FAULT=1` 真跑 exit 0。

## 1. 真伪矩阵（四类）

| 类别 | 改造前（存量合成） | 本卡后的真实证据 | 用例 | 关键断言 |
| --- | --- | --- | --- | --- |
| kill -9 | —（task-137 已真） | 真实替身子进程被外部 `kill -9` | `TestRealKill9NoSilentSuccess` 等 | 未改 |
| 磁盘满 | —（task-137 已真） | 64 KiB tmpfs 真实内核 ENOSPC | `TestRealENOSPCReadableFailure` | 未改 |
| cgroup | —（task-137 已真） | systemd 用户 scope `MemoryMax=32M` 真实内核 OOM | `TestRealCgroupOOMReadableFailure` | 未改 |
| **超时** | `TestTimeoutFault` → `faultExecutor{FaultTimeout}` → `NewFaultError`，只证明 `classify()` 映射 | 生产 runner 拉起真实子进程（`exec sleep 5`）；生产最小预算 1s 到点后 `os/exec` 终止、生产 `Wait` 回收；`docker.go:290` 的 `DeadlineExceeded` 分支产出 `E_UPSTREAM` 超时文案 | `TestRealTimeoutDeployMinimalBudget`（父，-overlay 拉起）+ `...Child`（最小预算构建内实跑） | `E_UPSTREAM` +「docker 命令超时（1s），已终止：docker run」；message 不含 `signal`；无结果体；耗时 ∈ [1s, 4s)；`kill(pid,0)=ESRCH`；`deployments.json` 无记录、`.env-*` 残留 0、`list` count=0 |

覆盖口径：真实用例按**执行路径**取证（`app-deploy.deploy` → `callDeploy` → `DockerClient.run`），不逐方法重复制造同一物理故障；`list` / `remove` 与 `deploy` 走同一条生产 `run()` 超时分支（同一 `context.WithTimeout` + 同一文案），方法级 3 方法×四类 `NewFaultError` 矩阵**原样保留**（协议码回归，不是物理证据）。

## 2. 「生产最小预算」与 `-overlay` 边界（先说不藏）

1. **生产默认预算是 300s 常量**：`internal/apop/types.go:30` `DefaultTimeout = 300 * time.Second`（单条 docker 命令超时，首次 `docker run` 可能拉镜像）。`main.go` / `config.go` / `serve.go` 均未设置 `Options.Timeout`（grep `timeout` 零命中），生产实际运行**总是**走默认常量；`Options.Timeout`（`types.go:440`）虽有字段，但没有任何生产装配点给它赋值。直接等 300s 才能触发，超出 ADR-0072 判据② 的单仓 180s 实跑上限。
2. **最小预算取内核协议下限**：`kore/pkg/pluginapi/timeout.go:8` `MinTimeoutMS = 1000`。本用例定义 `realTimeoutMinBudget = time.Duration(pluginapi.MinTimeoutMS) * time.Millisecond`（=1s），与 backup 先例的取值口径一致。
3. **注入方式**：父用例读取 `internal/apop/types.go`，把 `DefaultTimeout = ...` 赋值**恰好一处**替换为 `time.Duration(1) * time.Second`，写入临时文件，再以 `go test -overlay=<临时 overlay> -run ^TestRealTimeoutDeployMinimalBudgetChild$` 拉起子进程；子用例构造 `Options` 时**故意不设 Timeout**，走生产 `normalize()` 默认路径（`types.go:459-460`）——证明是生产默认预算路径触发的超时，而不是测试自选的预算值。**仓库文件零改动**（父用例还在子进程结束后复读源文件比对字节，防泄漏）；替换命中 0 处或多处直接 FAIL（生产常量形状变化时用例会响，不会悄悄失去约束）。
4. **这证明了什么 / 没证明什么**：证明生产超时分支（`exec.CommandContext` + `DeadlineExceeded` 文案 + 生产 `Wait` 回收 + 部署记录/容器零残留）在真实 deadline、真实子进程、真实回收下成立；**没有**证明 300s 默认时长本身会到点（没有等 5 分钟），也**不是**测试自建 runner——runner 是生产 `DockerClient.run`，唯一替换的是默认预算数值。
5. **过期条件**：若后续生产把预算改成可配置项（如给 `Options.Timeout` 加 env 装配），应删除 `-overlay` 注入、直接传最小预算，本边界随之消失。pending 建议行与结论都明写「1s 仅在测试构建注入、仓库生产代码零改动」，不写成「生产已支持 1s 超时」。

## 3. 断言强度（为什么不是假通过）

- **父用例**：子进程退出码 0 之外，必须命中 `--- PASS: TestRealTimeoutDeployMinimalBudgetChild` 且输出含「真实超时证据」；出现 `--- SKIP` 或 `-run` 未命中（同样 exit 0）即 FAIL。
- **子用例**：先由替身 `runner.pid` 证明生产 runner 真的拉起了真实子进程；`requireRealFailure` 要求 `raw==nil`、`E_UPSTREAM`、message 含完整超时文案 `docker 命令超时（1s），已终止：docker run`（预算值与子命令名都来自生产 `docker.go:291` 原文格式化）；再断言 message **不含 `signal`**（排除信号死亡分支）、耗时 ≥1s（预算真的等满）且 <4s（远早于替身 5s 自然退出）；随后 `kill(pid,0)=ESRCH`；最后三重无半成品核对（记录 / env / list count=0）。
- **替身 stderr 不参与文案**：超时文案来自生产 `run()` 的 `ctx.Err()` 分支，不是替身输出拼接。
- **替身分支**：`ps` 子命令立即成功返回空列表（`parsePSOutput` 容忍空输出），预算耗尽落在 `run` 子命令上——证明超时终止的是**部署命令**本身；未预期子命令 `exit 64` 让意外路径显式失败。

## 4. 门控与 skip 原文

门控常量：`KORE_REAL_FAULT`，只有值为 `"1"` 才真跑（`tests/fault/real_fault_helper_test.go`）。

默认 `-v` 输出原文（未设门控；不加 `-v` 时 `go test` 只显示 `ok`，skip 原因走测试 stdout）：

```text
[SKIP] TestRealTimeoutDeployMinimalBudget: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealTimeoutDeployMinimalBudgetChild: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
```

- 子用例在父用例进程内、无 `KORE_APPD_REAL_TIMEOUT_CHILD=1` 时打印专用 skip：「该子用例只由父用例 … 以 -overlay 最小预算拉起；直接验收请运行 KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...」，属设计内跳过（与 backup 先例同构），不是失败。

## 5. 真跑证据（命令 + 退出码 + 关键输出）

环境：先 `mkdir -p /tmp/gocache-appt /tmp/gotmp-appt`（验收要求的隔离缓存/临时目录）。

| # | 命令（在 `kore-plugin-app-deploy` 内） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-appt GOTMPDIR=/tmp/gotmp-appt go vet ./tests/fault/...` | 0 | VET-OK |
| 2 | `GOWORK=off GOCACHE=/tmp/gocache-appt GOTMPDIR=/tmp/gotmp-appt go test -count=1 ./tests/fault/...` | 0 | `ok .../tests/fault 0.037s`（默认门，真实用例 skip） |
| 3 | 同上 + `KORE_REAL_FAULT=1`（命令原文） | 0 | `ok .../tests/fault 1.257s` |
| 4 | `GOWORK=off GOCACHE=/tmp/gocache-appt GOTMPDIR=/tmp/gotmp-appt go test ./...` | 0 | 5 包全 `ok`（根 / apop / boundary / e2e / fault） |
| 5 | `GOWORK=off GOCACHE=/tmp/gocache-appt GOTMPDIR=/tmp/gotmp-appt make check` | 0 | gofmt→vet→test→race 全绿 |

`-v` 真跑的两条超时证据行（子用例在 -overlay 构建内）：

```text
real_timeout_test.go:236: 真实超时证据：生产 runner 拉起真实子进程 pid=3446049（docker ps 成功后 exec sleep 5），生产最小预算 1s 到点后由 os/exec 终止并由生产 Wait 回收；app-deploy.deploy 返回 E_UPSTREAM（"docker 命令超时（1s），已终止：docker run"）；耗时 1.002s（< 4s）；kill(pid,0)=ESRCH；deployments.json 无本部署记录、.env 残留 0、list count=0
real_timeout_test.go:155: 真实超时父进程核对：-overlay 仅作用于子进程测试构建；生产源文件 …/internal/apop/types.go 字节不变
```

同轮既有真实用例（未改）：`TestRealCgroupOOMReadableFailure` / `TestRealENOSPCReadableFailure` / `TestRealKill9NoSilentSuccess` / `TestRealKill9SignalEvidence` 全 PASS，四类真实注入在同一次 `KORE_REAL_FAULT=1` 实跑内齐备。

## 6. 建议 pending 行（未改文件）

`kore/scripts/fault-synthetic-pending.txt` 第 20 行现文（本卡后已过时，「超时用例」仍在残留描述里）：

```text
app-deploy|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

建议由持写域任务替换为（措辞对齐 backup 行第 21 行）：

```text
app-deploy|2026-12-01|v1.1|kill/disk/cgroup/timeout 四类真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实 docker run 替身 exec sleep 5 由生产 exec.CommandContext 以生产最小预算 1s（=协议 MinTimeoutMS）终止并由生产 Wait 回收，docker ps 快照先成功、预算耗尽落在部署命令 docker run 上；DefaultTimeout 300s 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

注意：条目**不能删除**——3 方法×四类 `NewFaultError` 矩阵（`helper_test.go` 的 `faultExecutor`）仍是合成特征，删行即转硬判据会 FAIL；移出清单的前提见 ADR-0072 §1.3。

## 7. 改动范围与提交

| 仓 | 提交 | 内容 | 校验 |
| --- | --- | --- | --- |
| `kore-plugin-app-deploy` | `f9ee28b` `[agent:appd-timeout] test(fault): app-deploy 超时转真实注入（真实 docker run 替身 + 生产最小预算 -overlay）`（-s DCO） | 仅 `tests/fault/real_timeout_test.go`（+258） | `git show --stat` 单文件；提交前后 `git status --short` 干净 |
| `kore` | 见本报告提交（`[agent:appd-timeout] docs(verify): app-deploy 超时真实注入验收报告`） | 仅 `.agents/verify/appd-timeout.md` | 精确 add，不卷入他人在途改动 |

未 push、未 amend、未 `git add .`。

## 8. 残余

- **3 方法×四类协议码矩阵仍为合成**（`helper_test.go` 的 `faultExecutor{kind}` + `assertFault`）：按原样保留为 `classify()` 协议回归面，pending 行按 §6 更新后继续登记；四类物理真实性由 4 个 `real_*` 用例承载。
- **`list` / `remove` 未做独立物理超时取证**：两者与 `deploy` 共用同一条生产 `DockerClient.run()` 超时分支（同一 `context.WithTimeout` + 同一文案），本卡按执行路径只对部署命令实跑；如需逐方法物理取证另开卡。
- **-overlay 边界**（§2.4/§2.5）：若生产将来给 `Options.Timeout` 加 env 装配，应删除 overlay 直接传最小预算；在此之前 overlay 是证明「生产默认预算路径」的唯一不侵入手段。
- **子用例直接实跑时按设计 SKIP**（防递归 marker 门控），与 backup 先例同构；真实证据以父用例拉起的 -overlay 子进程输出为准。
- **cgroup 实跑对宿主 systemd 用户实例有依赖**（既有用例，非本卡引入）；无 systemd 的宿主上四类真实注入中 cgroup 一类会按门控 skip 并打印原文。
