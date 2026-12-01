# task-126 验收报告：redis 真实超时 + 真实 cgroup OOM

> 执行 agent：`[agent:redis-timeout-cg]` · 日期：2026-12-01 · 类型：测试增强（真实故障注入，未 push / 未 amend / 未 `git add .`）
> 写域：`kore-plugin-redis/tests/fault/**`（新增 2 文件）、`kore/.agents/verify/redis-timeout-cg.md`（本报告）。**未改** `kore/scripts/fault-synthetic-pending.txt`（并发写域禁用）。
> 取证现场：`kore-plugin-redis` `develop` 提交 `13d25b9ea4b301055c90114fbe21ac7c11b1ba0a`（父 `71156f2`）。
> 依据：task-126、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md)（判据② 方案 B）、`tests/fault/{real_*,helper_test.go}`、`internal/redisop`（生产 RESP Client，**无特权 runner**）、`docs/PLUGIN-CATALOG.md:90`（四类各 1 次）。
> 纪律：只新增真实注入用例；既有合成用例与断言**一条未删、一条未放宽**；未改生产代码、未改门禁脚本、未碰 pending、未 push。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 真实超时 | ✅ PASS | `TestRealTimeoutReadableFailure`：慢上游是真实子进程（读完 INFO 后延迟 5s 回复），生产 `timeout_s=1` 在 **1.001s** 到点返回 `E_UPSTREAM`「INFO 失败: read tcp …: i/o timeout」；返回时上游**仍存活且未回复**；客户端断开被上游读到 `EOF`；`Kill+Wait` 后 `kill(pid,0)=ESRCH` |
| 真实 cgroup OOM | ✅ PASS | `TestRealCgroupOOMReadableFailure`：`systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0` 内 `memory.max=33554432`/`swap.max=0`；替身分配 128 MiB 被内核 **SIGKILL**；生产 `redis.info` 14ms 返回 `E_UPSTREAM`「INFO 失败: EOF」；`--collect` 后 transient scope **无残留**（`LoadState=not-found`）；`kill(pid,0)=ESRCH` |
| 默认 `go test` | ✅ exit 0 | 5 个真实用例 `[SKIP]` 且**打印原因**（含可复现命令口径）；合成用例全绿 |
| `KORE_REAL_FAULT=1` 真跑 | ✅ exit 0（**连跑 2 次**） | 5 真实用例全 PASS（含既有 SIGKILL/容器/ENOSPC 3 条） |
| `go test ./...` | ✅ exit 0 | 6 包全 ok |
| `make check` | ✅ exit 0 | gofmt clean + vet + test + race 全绿 |
| `presets-check` | ✅ exit 0 · `8 pass, 20 warn, 0 fail` | 判据② 实跑 23 仓 PASS 23 / 0；redis 仍 WARN（pending 未改，理由为旧文案） |
| 写域 | ✅ 仅 2 个新增测试文件 | `git show --name-only` = `tests/fault/real_timeout_test.go`、`tests/fault/real_cgroup_test.go`；pending/生产代码零改动 |

**一句话**：redis 的 timeout 与 cgroup 从「进程内 `NewFaultError(kind)` 的方法级映射」升级为**真实物理故障命中生产执行路径**（慢上游子进程超时 / 32 MiB cgroup 内核 OOM），两类均由 `KORE_REAL_FAULT=1` 门控、默认 skip 打印原因，断言未放宽；**任务卡里的「context 100ms」在 redis 生产契约里无法表达**（见 §2，属卡面口径差异，已按生产可表达的最小值 1s 落真）。

## 1. 真伪对照

| 类别 | 改造前（存量合成） | 本卡真实证据 | 用例 | 关键断言 |
| --- | --- | --- | --- | --- |
| 超时 | `TestTimeoutFault` → `assertFault(FaultTimeout)`：进程内 `FaultError`，只验 `classify()` → `E_UPSTREAM`/「超时」文案 | 慢上游是**真实 OS 子进程**（本测试二进制替身模式）：真实 TCP 监听 → 读完生产客户端 `INFO` → 延迟 5s 才回复；生产 RESP Client 按实例 `timeout_s=1` 设置读写截止时间，到点真实 `i/o timeout` | `TestRealTimeoutReadableFailure` | 错误码 `E_UPSTREAM` +「INFO 失败」+ 原生 `i/o timeout`；无结果体；**不得**落建连/EOF 分支；耗时 ∈ [1s, 5s)；返回时上游存活（`kill(pid,0)=nil`）且 `replied` 标志不存在；上游读到客户端 `EOF`；`Kill+Wait` 后 `kill(pid,0)=ESRCH` |
| cgroup 超限 | `TestCgroupLimitFault` → `assertFault(FaultCgroup)`：进程内 `FaultError` → `E_UNSUPPORTED`/「cgroup」文案 | `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0` 把替身关进 32 MiB cgroup：scope 内 `memory.max=33554432`；替身监听 TCP、收命令后申请并触碰 128 MiB → 内核 OOM **SIGKILL** | `TestRealCgroupOOMReadableFailure` | scope 内限额逐字核对；`WaitStatus.Signaled()` 且 `Signal()==SIGKILL`；`survived` 标志不存在（限额未生效会 FAIL）；生产 `E_UPSTREAM` +「INFO 失败」+ `EOF`/`connection reset`/`broken pipe`；**不得**落超时分支；`--collect` 后 `LoadState=not-found` 且同前缀 scope 列表为空；`kill(pid,0)=ESRCH` |

覆盖口径（如实披露）：两条真实用例按**执行路径**取证（`redis.info` → `Client.Info` → 真实 RESP 传输），不把同一物理故障在 19 个方法上重复制造；方法级 19 方法 × 四类的 `NewFaultError` 映射矩阵**原样保留**（错误码回归，不是物理证据）。

## 2. 与任务卡的口径差异（先说不藏）

任务卡写「真实子进程 `sleep 5` 作 runner，**context 100ms**」。redis 仓**不存在可被 100ms context 约束的生产 runner**，逐条证据：

1. **生产面无子进程 runner**：`grep -rn "exec.Command\|exec.CommandContext" --include=*.go .` 在生产代码（`internal/**`、根包）**零命中**；redis 的生产执行面是纯 RESP 客户端（`internal/redisop`，每次调用短连接，`resp.go:208-216` 建连 + `SetDeadline`）。任务卡措辞（sleep 5 子进程、context 100ms）与 `kore-plugin-waf` 的 root-action runner 形态一致（`kore-plugin-waf/tests/fault/real_fault_helper_test.go:37` 的 `realTimeoutRunnerContext = 100 * time.Millisecond`），是 waf 口径的沿用，不是 redis 的事实。
2. **生产超时是整秒、最小 1s**：`config.go:37` `minTimeoutS = 1`、`config.go:220` 校验 `[1,30]`；`internal/redisop/types.go:96-97` 的 `InstanceConfig.TimeoutS` 是 `int` 秒，`resp.go:247-251` 直接 `time.Duration(TimeoutS) * time.Second`。**100ms 无法经生产契约表达**；在测试里自建 100ms runner 只能自证 harness，不构成生产超时证据（这正是 task-120 §7.1 拒绝「把客户端 read deadline 自证成真实上游超时」的原因）。
3. **本卡落法**：用生产可表达的**最小整秒 1s** + **真实慢上游 5s** 把超时钉成真实——「生产 1.001s 到点返回、上游 5s 的回复始终没被读到、返回时上游仍存活」。这既保留卡面「真实子进程 + 5s + 超时文案 + 进程回收」的意图，又不在生产契约外伪造 100ms。
4. **附带发现（残余，未改）**：`internal/redisop/errors.go:27` 的 `timeoutError`（「操作超时（%s），已断开 Redis 连接」）**全仓仅有定义、无调用点**；真实超时当前只回原生 `i/o timeout`（经 `client.go:413 upstreamError`）。是否需要接线由后续生产卡裁决——本卡写域不含生产代码。

## 3. 门控与 skip 原文

- 门控变量：`KORE_REAL_FAULT=1`（与 redis 既有真实用例、db-mysql/db-postgres/waf 同源）。未设置/非 `1` → 先 `fmt.Printf("[SKIP] …")` 再 `t.Skip`，**不静默跳过**。
- 环境不具备同样 skip 并打印复现命令 + 原文：`systemd-run`/`python3` 缺失、user bus 不可用、scope 建不起来、`memory.max` 不是 33554432 或 `swap.max` 不是 0。
- **skip 不算通过**：cgroup 用例先 `probeRealCgroupOOM` 证明限额真实生效；probe 通过后的实跑失败（OOM 未触发、进程正常退出、scope 残留、生产侧静默成功）一律 `t.Fatal`。
- 默认 `go test` 的门控原文（`-v`，节选）：

```text
[SKIP] TestRealCgroupOOMReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/docker 容器）
[SKIP] TestRealTimeoutReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/docker 容器）
[SKIP] TestRealSIGKILLReadableFailure: 环境门控未开启：…
[SKIP] TestRealContainerStopReadableFailure: 环境门控未开启：…
[SKIP] TestRealENOSPCReadableFailure: 环境门控未开启：…
```

## 4. 真跑证据（2026-12-01，本机，连跑 2 次均 exit 0）

环境：Linux `7.0.0-44-generic` · Go `1.26.8` · systemd `259` · cgroup v2 · docker `29.7.2` · `redis:7` 镜像 `sha256:2e3eb114…`。全部命令带 `GOWORK=off GOCACHE=/tmp/gocache-redist GOTMPDIR=/tmp/gotmp-redist`。

### 4.1 真实超时（第 2 次跑原文）

```text
=== RUN   TestRealTimeoutReadableFailure
    real_timeout_test.go:187: 真实超时证据：慢上游真实子进程 pid=198966，读完 INFO 后延迟 5s 回复；生产 timeout_s=1s 在 1.001s 到点返回 E_UPSTREAM（"INFO 失败: read tcp 127.0.0.1:44704->127.0.0.1:38011: i/o timeout"）；返回时上游仍存活且未回复；替身随后观察到客户端断开（read-returned: EOF）；Kill+Wait 后 kill(pid,0)=ESRCH
--- PASS: TestRealTimeoutReadableFailure (1.02s)
```

判读：**先证明命令真的到达上游**（`received` 标志）→ 生产按 1s deadline 放弃（`elapsed=1.001s`，远小于替身 5s 回复）→ 返回时上游仍存活（排除「测试先杀进程伪装超时」）→ 上游读到客户端 `EOF`（证明生产「到点断开连接」）→ `Kill+Wait` 后 `ESRCH`（进程回收）。另断言 `replied` 标志不存在——若超时失效，替身 5s 后会发一条**合法 INFO 回复**，用例会看到成功结果并 FAIL。

### 4.2 真实 cgroup OOM（第 2 次跑原文）

```text
=== RUN   TestRealCgroupOOMReadableFailure
    real_cgroup_test.go:178: 真实 cgroup OOM 证据：scope kore-redis-cg-198592-1796085731207807607 内 memory.max=33554432 memory.swap.max=0；替身 pid=198600 在 128 MiB 分配时被内核 SIGKILL；生产 redis.info 在 14ms 返回 E_UPSTREAM（"INFO 失败: EOF"）；结果体为空；transient scope 无残留；kill(pid,0)=ESRCH
--- PASS: TestRealCgroupOOMReadableFailure (0.06s)
```

判读：四层取证闭环——① 替身在 scope 内读到的 `memory.max=33554432`/`swap.max=0`（限额真的写在 payload 的 cgroup 上）；② `WaitStatus.Signaled()==true && Signal()==SIGKILL`（内核级终止，不是正常退出）；③ 生产 `E_UPSTREAM`「INFO 失败: EOF」且**不落超时分支**（归因是上游中断）；④ `--collect` 后 `LoadState=not-found`、同前缀 scope 列表为空、`kill(pid,0)=ESRCH`（无残留 scope / 无残留进程）。`survived` 标志不存在：若限额未生效，128 MiB 分配会成功并立刻 FAIL。

### 4.3 集合结果

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-redist GOTMPDIR=/tmp/gotmp-redist go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 0.006s`；5 真实用例带原因 skip |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=… GOTMPDIR=… go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 1.677s`（第 2 次 1.7s），真实用例全 PASS |
| 3 | `GOWORK=off GOCACHE=… GOTMPDIR=… go test -count=1 ./...` | **0** | 6 包全 ok（根 / plugincfg / redisop / boundary / e2e / fault） |
| 4 | `GOWORK=off GOCACHE=… GOTMPDIR=… make check` | **0** | `gofmt: clean` + vet + `go test` + `race: … boundary` 全绿 |
| 5 | `bash scripts/presets-check.sh`（kore） | **0** | `presets-check: 8 pass, 20 warn, 0 fail`；`判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.0s` |
| 6 | `gofmt -l tests/fault/` / `GOWORK=off go vet ./...` | 0 / 0 | 无输出（已格式化）/ `VET_OK` |

## 5. 真伪与断言强度的蓝军核对

- **超时不是「测试自证」**：慢上游是父用例 `Start/Wait` 的真实子进程；先断言 `received`（命令已到达），再断言 `elapsed<5s` 且 `replied` 不存在（回复从未被读到），最后断言上游在超时返回时仍存活——如果超时是伪造的（例如测试提前杀进程），`kill(pid,0)` 会立即失败。
- **cgroup 不是「跑个进程就算」**：probe 先证明 `memory.max=33554432`；实跑要求 `WaitStatus` 是 SIGKILL 且 `survived` 不存在；scope 回收与进程 `ESRCH` 双向核对。任何一步不成立都 FAIL，不会「skip 成绿」。
- **未放宽存量**：`timeout_test.go` / `cgroup_test.go` / `helper_test.go` 的合成断言逐字未动（`git show --name-only` 只有 2 个新增文件）。

## 6. 提交与改动范围

| 仓 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-redis` | `13d25b9ea4b301055c90114fbe21ac7c11b1ba0a` | `[agent:redis-timeout-cg] test(fault): 补真实超时与真实 cgroup OOM（慢上游子进程 + systemd-run MemoryMax=32M）`，2 文件 +532 行（`real_cgroup_test.go` 277 行、`real_timeout_test.go` 255 行），`git commit -s` 签 DCO |
| `kore` | `88ce0a942f4783f60f099a7b2689909a651d109b`（报告首落）；sha 回填提交见 `git log -1 --format=%H -- .agents/verify/redis-timeout-cg.md` | 仅本报告（`docs(verify): redis 真实超时与 cgroup OOM 验收（task-126）`）；`git show --name-only` 仅本文件 |

- 均未 push、未 amend、未 `git add .`；redis 仓 `git status` 干净，`git show --name-only` 仅 `tests/fault/**`。
- **未碰** `kore/scripts/fault-synthetic-pending.txt`（`git status --porcelain scripts/fault-synthetic-pending.txt` 为空）；建议行见 §7。

## 7. 建议的 pending 行（本卡未落盘，留给持写域任务）

现状（门禁原文，2026-12-01 本机实跑）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: redis: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）已由 KORE_REAL_FAULT=1 门控用例覆盖；timeout/cgroup 与方法级 NewFaultError 矩阵仍为合成）: helper_test.go:19 FaultKind；helper_test.go:23 NewFaultError；helper_test.go:185 FaultKind（fault-synthetic-pending.txt）
```

建议替换为（**行不移除**：19 方法 `NewFaultError` 矩阵仍在，移出即转硬判据不成立）：

```text
redis|2026-12-01|v1.1|kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）、超时（真实慢上游子进程 5s 延迟回复 vs 生产 timeout_s=1 到点 i/o timeout）、cgroup（systemd-run --user --scope -p MemoryMax=32M 真实内核 OOM SIGKILL，--collect 无残留 scope）均已由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩 19 方法级 NewFaultError 矩阵
```

diff 视角：

```diff
-redis|2026-12-01|v1.1|kill（…）、容器停机（…）、磁盘满（…）已由 KORE_REAL_FAULT=1 门控用例覆盖；timeout/cgroup 与方法级 NewFaultError 矩阵仍为合成
+redis|2026-12-01|v1.1|kill（…）、容器停机（…）、磁盘满（…）、超时（真实慢上游子进程 5s 延迟回复 vs 生产 timeout_s=1 到点 i/o timeout）、cgroup（systemd-run --user --scope -p MemoryMax=32M 真实内核 OOM SIGKILL，--collect 无残留 scope）均已由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩 19 方法级 NewFaultError 矩阵
```

理由：理由字段如实反映「五类已真、只剩方法级矩阵合成」；期限不变；未新增/删除条目，门禁仍为 WARN（不是放行）。

**建议行已实跑校验**（把清单复制到 `/tmp/pending-126.txt` 改 redis 行，再用 `FAULT_SYNTHETIC_PENDING_FILE=/tmp/pending-126.txt bash scripts/presets-check.sh` 跑，真实清单未动）：`presets-check: 8 pass, 20 warn, 0 fail`，redis 仍 WARN 且门禁回显的理由就是上面这行，无「陈旧条目」告警。

## 8. 残余与边界（不藏）

1. **「context 100ms」未按卡面字面落**：redis 生产无 runner、`timeout_s` 是整秒且最小 1s（`config.go:37`、`types.go:96`），100ms 只能自证 harness。已用生产可表达的最小 1s 落真（§2）。若产品要求 100ms 级真实超时，需先改生产契约（毫秒级 timeout 或 context 入口）——本卡写域不含生产代码。
2. **`timeoutError` 未接线**：`internal/redisop/errors.go:27` 定义的中文超时文案全仓无调用点；真实超时文案是原生 `i/o timeout`。可读但不含「操作超时（…）」中文口径；建议后续生产卡接线并同步真实用例断言（改文案需同步更新 `real_timeout_test.go` 的 `i/o timeout` 断言）。
3. **cgroup 归因在生产侧不可见**：生产 Redis 客户端不知道 cgroup；本卡的「cgroup 超限」证据在测试侧（`memory.max` + 内核 SIGKILL + 无残留 scope），生产侧只报可读的传输中断（`INFO 失败: EOF`）。方法级合成 `E_UNSUPPORTED`/「cgroup 限额触发」契约仍保留（`classify()`），不冒充物理证据。
4. **cgroup 替身不是 redis-server**：本机未装 `redis-server`（`command -v redis-server` = MISSING），按任务卡「redis-server **或替身**」用 python3 重实现「监听 TCP → 收命令 → 分配」的替身；真实 redis-server 在 cgroup OOM 下的具体死法（RSS 增长曲线、是否落 AOF 半写）未验证。
5. **超时用例只覆盖 `redis.info` 一条执行路径**：取证目的是「物理超时 → 生产路径 → 可读错误」，不重复到 19 方法；方法级覆盖仍由合成矩阵保证。
6. **环境依赖**：cgroup 用例需 user systemd（`systemd-run --user`）+ cgroup v2 + `python3`；容器用例需本机预置 `redis:7` 镜像（不联网拉取）；缺失一律 skip 并打印复现命令，默认门禁不依赖这些环境。超时用例只需 `linux` + 可执行测试二进制。
7. **presets-check 全局状态**：本机实跑 `8 pass / 20 warn / 0 fail`，redis 仍 WARN（pending 未改，理由为旧文案）；其它仓的状态变化不在本卡写域内。
