# task-161 验收报告：container timeout + cgroup 故障转真（cnt-tcg）

> 执行 agent：`[agent:cnt-tcg]` · 日期：2026-12-01 · 类型：真实故障注入补齐（timeout + cgroup，KORE_REAL_FAULT=1 门控）
> 写域：`kore-plugin-container/tests/fault/**`、本报告（kore 仓）
> 依据：task-161 执行契约「真实优先；skip 打印原文；不改 pending（报告给建议行）」、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md)（fault 套件实跑与合成登记纪律）、G-20 判据②、task-138 / task-141 既有真实套件形态
> 纪律：未 push、未 amend、未 `git add .`；**未改 pending**（`scripts/fault-synthetic-pending.txt` 零改动，建议行见 §5）；既有合成用例（`timeout_test.go`/`cgroup_test.go` 等）与生产代码（`internal/containerop/**`）零改动

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| timeout 转真 | ✅ 真实慢 docker CLI 替身 + 生产超时预算，生产 `context` 到点 SIGKILL 子进程并回收 | `tests/fault/real_timeout_test.go`；§3 证据行 |
| cgroup 转真 | ✅ systemd 用户 scope（MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue）内核 memcg OOM SIGKILL，journal 权威归因 + scope 零残留 | `tests/fault/real_cgroup_test.go`；§3 证据行 |
| 门控 | ✅ `KORE_REAL_FAULT=1`；默认 skip 且打印原文（`-v` 可见，原文样例见 §2） | §2 |
| 真跑 | ✅ `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` exit 0，**11/11 全 PASS、零 skip** | §3 逐用例表 |
| 三组验收 | ✅ skip 模式 / 真跑 / `go test ./...` 全部 exit 0 | §3.3 |
| 提交 | `f395d2eab774a96538208087fa78396949fdc533`（4 files，只含 `tests/fault`） | §6 |
| 残余 | disk 真实注入未落地；方法级 `NewFaultError` 矩阵仍为合成；非 `-v` 模式 skip 行被 go tool 吞掉（套件级既有行为，未动） | §7 |

**一句话结论**：container 的 docker CLI 超时与 cgroup 内存限额两类故障由合成注入转为真实注入——生产 `Client.run` 的 context 预算真杀真收子进程、systemd 用户 scope 真触发内核 OOM 且 journal 给出权威 SIGKILL 归因，默认门控 skip 打印原文、真跑全绿零 skip，diff 只含 `tests/fault` 四个文件。

## 1. 真伪判定（怎么证明「真」）

两个新用例都**不含** `NewFaultError` / `FaultKind` 构造注入，全部走生产 `containerop.Call(method, params, opts, nil)`（exec=nil → 生产 `Client`），故障由真实 OS / 内核产生，替身只负责确定性触发：

### 1.1 timeout（`TestRealDockerCLITimeout`）

- 替身写「已执行」标记 + 自身 PID 后 `exec sleep 30`（同 PID 换映像，不留孤儿子进程）；
- 生产预算 `Options.Timeout=1s`（生产 `run()` 的 `context.WithTimeout` 路径，零生产改动）到点由 `exec.CommandContext` SIGKILL 子进程；
- 断言：`E_UPSTREAM` + 文案含「超时」与实际生效预算 `1s`、无结果体、非 daemon 不可达分支；
- **进程回收双重取证**：① 调用耗时 1.001s ≪ sleep 30s（排除「等替身自然退出」）；② 替身 PID 从 `/proc` 消失（非僵尸残留）；
- 反向边界：耗时 < 900ms 即失败（错误必须来自超时路径而非其它）。

### 1.2 cgroup（`TestRealDockerCLICgroupOom`）

- 链路：生产 Client 拉起替身 → 替身 `exec systemd-run --user --scope --unit=<name> -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue -- <hog> "$@"`；
- hog 写三件证据（已执行 / 自身 PID / 未标记正常完成）后把 300 MiB 拉进内存 → 内核 memcg OOM，受害者（cgroup 内占内存最大的 hog）被内核 SIGKILL；
- **exec 模型事实（本机 systemd 实测）**：`systemd-run --scope` 对命令是 exec 而非 fork（scope 存活期间无 systemd-run 进程），hog 就是生产 Client 的直接子进程，SIGKILL 直接落在生产 WaitStatus 上（壳层 `$?` 显示 137=128+9，Go 进程状态为 `signal: killed`）；预检同时兼容 fork 模型变体（正常退出 137）；
- 断言：`E_UPSTREAM` + stderr 原文保留（错误体含 scope 单元名）、无结果体、非超时/非 daemon 分支、「正常完成」标记缺失、hog PID 从 `/proc` 消失、journal 归因行、scope `LoadState=not-found`；
- **SIGKILL 权威归因**：`journalctl --user -u <unit>` 命中 systemd 的「The kernel OOM killer killed some processes in this unit.」行，不靠推断；
- **可用性预检先行**（与 `requireDockerDaemon` 同哲学）：同形态最小 OOM 替身链先真跑一次（SIGKILL 形态 + journal 归因行都拿到才进生产断言）；systemd 用户会话、内存限额或 journal 不可用 → skip 并打印原文与复现命令，不让环境毛病伪装成故障路径已验证。

### 1.3 过程实证记录（写入用例前完成）

bash 侧三轮探针：32M 限额 + 200/300 MiB 暴涨稳定复现 `exit=137`、marker 写入、进程消失、`LoadState=not-found`、journal OOM 归因行命中；文件式替身链（与 Go 生成的脚本文本一致、含生产 argv `ps --format {{json .}} --all` 透传）94ms 完成。**首轮用例曾按「systemd-run 正常退出 137」判定，真跑暴露为静默 skip**——按 bash「已杀死」消息 + hog PID 与被杀 PID 同一性改判 exec 模型并修正预检判定，二轮真跑 11/11 全 PASS。

## 2. 门控与 skip 行为

- 门控：`requireContainerRealFault`（`real_fault_helper_test.go`，套件既有夹具）；未开启时两条新用例 skip 并打印原因；
- skip 原文样例（默认门控下 `-v` 实捕，当前代码）：

```
[SKIP] TestRealDockerCLICgroupOom: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 docker daemon/真实容器/真实 SIGKILL 子进程）
[SKIP] TestRealDockerCLITimeout: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 docker daemon/真实容器/真实 SIGKILL 子进程）
```

- 环境不可用类 skip（systemd-run/journalctl 缺失、无用户会话、预检未得 SIGKILL、限额未生效、journal 无归因行）均走 `skipContainerRealFault`，消息含原文末行与复现命令；
- 已知边界（套件级既有行为，本轮未动）：非 `-v` 的 `go test` 在包成功时由 go tool 吞掉测试 stdout，`[SKIP]` 行不显示（`ok` 行照常）；skip 原文经 `go test -v` 可见。验收退出码不受影响（skip 包 exit 0）。

## 3. 真跑证据

### 3.1 逐用例（`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...`，2026-12-01 13:2x，exit 0，11.908s）

| 用例 | 结果 | 耗时 |
| --- | --- | --- |
| TestRealDockerCLICgroupOom（新增） | PASS | 0.16s |
| TestRealContainerStopOutage | PASS | 10.63s |
| TestRealDockerDaemonUnavailable | PASS | 0.11s |
| TestRealDockerCLIKilled | PASS | 0.00s |
| TestRealDockerCLITimeout（新增） | PASS | 1.00s |
| TestCgroupFault / TestDiskFault / TestKillFault / TestKillFaultContract / TestTimeoutFault / TestTimeoutSanity（合成，未改动） | PASS ×6 | 0.00s |

零 `--- SKIP`，零 FAIL。

### 3.2 新用例证据行原文（`-v` 捕获）

```
real_timeout_test.go: 真实超时证据：生产预算 1s 到点后 container.list 返回 E_UPSTREAM（"docker 命令超时（1s），已终止"），结果体为空；调用耗时 1.001192745s（替身 sleep 30s 未耗尽）；替身进程 3499010 已从 /proc 回收
real_cgroup_test.go: 真实 cgroup OOM 证据：MemoryMax=32M scope 内 hog 进程 3584489 被内核 OOM SIGKILL（journal 归因行已记录），container.list 返回 E_UPSTREAM（"docker 命令失败：Running as unit: kore-ct-oom-3584150-1796102408442644002.scope; invocation ID: 65f2fa6a83a54a6bbba8ff575e53f0ef"），结果体为空，scope kore-ct-oom-3584150-1796102408442644002 已回收（LoadState=not-found）
```

### 3.3 验收命令与退出码（`GOWORK=off GOCACHE=/tmp/gocache-cntt GOTMPDIR=/tmp/gotmp-cntt`）

| 命令 | 退出码 |
| --- | --- |
| `go test -count=1 ./tests/fault/...`（默认门控） | 0 |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` | 0 |
| `go test ./...` | 0（全部包 ok，含 tests/boundary、tests/e2e） |
| `gofmt -l tests/fault/`、`go vet ./tests/fault/` | 空 / 0 |

## 4. 生产零改动核对

`git show --stat f395d2e` 仅 4 个文件且全部在 `tests/fault/`：新增 `real_timeout_test.go`、`real_cgroup_test.go`；修改 `helper_test.go`、`real_fault_helper_test.go`（套件自述注释三边界→五边界 + 新增 `mustReadPid`/`waitProcGone` 两个共享小工具）。`internal/`、`config.go`、`info.json`、`CHANGELOG.md` 等零改动；既有合成用例断言零改动。

## 5. 建议 pending 行（**本任务未改** `scripts/fault-synthetic-pending.txt`，交 fault-pending 轮次核对后替换）

现行 container 行（登记理由含「timeout/disk/cgroup 真实注入未落地」）已过时，建议替换为：

```
container|2026-12-01|v1.1|真实注入已补：daemon 不可达（错误 DOCKER_HOST tcp 不可达/陈旧/缺失 unix socket → E_UNSUPPORTED+docker_missing）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed）、真实 docker CLI 超时（替身 exec sleep 30 + 生产 Options.Timeout=1s 生产预算，生产 context 到点 SIGKILL 并回收子进程 → E_UPSTREAM「docker 命令超时（1s），已终止」，调用耗时与 /proc 双重回收取证）、真实 cgroup OOM（systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 真实内核 memcg OOM SIGKILL → E_UPSTREAM 保留 stderr 原文，journal OOM killer 归因行 + scope LoadState=not-found 零残留，均由 KORE_REAL_FAULT=1 门控）；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵与 disk 真实注入未落地（ENOSPC 无插件自有落盘面）
```

## 6. 提交

- commit：`f395d2eab774a96538208087fa78396949fdc533`（develop，DCO `-s` 签名）
- 首行：`[agent:cnt-tcg] test(fault): docker CLI 超时与 cgroup OOM 故障转真`
- 文件：`tests/fault/real_timeout_test.go`、`tests/fault/real_cgroup_test.go`（新增）；`tests/fault/helper_test.go`、`tests/fault/real_fault_helper_test.go`（注释 + 共享小工具）
- 未 push、未 amend；提交前工作树仅含上述 4 文件，提交后干净。

## 7. 残余与边界

1. **disk 真实注入未落地**：container 插件无自有落盘面（配置写入在 kore 内核 plugincfg），ENOSPC 无可注入的物理位置，沿用登记理由；见 §5 建议行。
2. **方法级 `NewFaultError(kind)` 协议码矩阵仍为合成**（12 方法 × 四类），只证明 classify() 映射，本轮未动、不在登记检测面语义外。
3. **非 `-v` 模式 `[SKIP]` 行不可见**：go tool 对成功包吞测试 stdout，套件级既有行为（task-138 起即如此），本轮未改机制；skip 原文经 `-v` 可见（§2）。
4. **systemd 版本差异**：本机 `systemd-run --scope` 为 exec 模型（SIGKILL 落 WaitStatus）；fork 模型变体按正常退出 137 兼容判定，两者任一命中即预检通过。
5. **scope 清理兜底**：预检与真实 scope 均有 `t.Cleanup` best-effort `systemctl --user stop`；正常路径 scope 由 systemd 自动回收（`LoadState=not-found` 断言覆盖）。
