# waf 真实超时用例（task-109）验收报告

> 角色：implementer · 仓：`kore-plugin-waf` · 写域：`tests/fault/**` + `scripts/fault-synthetic-pending.txt`（仅 waf 行）+ 本报告
> 日期：2026-12-01 · 依据：ADR-0072 判据②（四类硬检查 + 合成登记 + 实跑）、ADR-0070 §3.1 B1

## 1. 结论

- `waf` 四类故障（kill / 超时 / 磁盘满 / cgroup）现已**全部有真实注入路径**：超时由「真实子进程 `sleep 5` + `context` 100ms 到点 SIGKILL 回收」覆盖，不再只是 `NewFaultError` 合成分支。
- 默认 `go test` 仍 skip 真实套件并打印原因；`KORE_REAL_FAULT=1` 真跑全绿。
- `presets-check` exit 0：`waf` 仍为**合成登记 WARN**（四方法级 `NewFaultError` 仍在 `helper_test.go`），理由已按「四类真实 + 仅方法级合成」更新。

## 2. 改动

| 文件 | 改动 |
| --- | --- |
| `kore-plugin-waf/tests/fault/real_fault_helper_test.go` | `realFaultChannel` 新增 `timeoutFirstTest/timeout` 开关与 `timeoutPID/timeoutSignal/timeoutElapsed/timeoutCtxErr` 证据字段；新增 `runTimeoutTest`：`exec.CommandContext` 真启 `sleep 5`，context 到点由 os/exec 杀进程并 `Wait` 回收，再按内核提权动作超时契约返回 `ChannelError{E_UPSTREAM}` |
| `kore-plugin-waf/tests/fault/real_timeout_test.go` | 新增 `TestRealTimeoutRunnerCleanup`：`KORE_REAL_FAULT=1` 门控；P1 第 2 道门首次 `nginx -t` 走真实超时；断言 E_UPSTREAM + 超时文案 + 两文件逐字回滚 + 回滚后 `-t` 复核 + 不 reload + 子进程清理 |
| `kore/scripts/fault-synthetic-pending.txt` | 仅改 `waf` 行理由：四类真实覆盖写清，仅保留方法级合成披露 |

未改：`internal/wafop/**`（生产代码零改动）、`info.json`、`dist`、索引、其它插件仓。

## 3. 真伪与门控

### 3.1 真实部分

- **真子进程**：`exec.CommandContext(ctx, "sleep", "5")`，PID 记录在 `channel.timeoutPID`。
- **真 context 超时**：`context.WithTimeout(context.Background(), 100ms)`，到点后 `ctx.Err() == context.DeadlineExceeded`。
- **真回收**：os/exec 对子进程 `SIGKILL` 并 `Wait` 回收；断言 `WaitStatus.Signal() == SIGKILL`、`kill(pid, 0) == ESRCH`。
- **非自然结束**：子进程存活 100.48ms，远小于 `sleep 5`；整条 `p1Enable` 链路也在 5s 前结束。
- **回滚是真复跑**：超时后 `p1Restore` 写回两文件并真实执行第二次 `nginx -t`（替身脚本成功路径），断言 `reverted=true`、`config_valid=true`、调用尾部 `write 执行面 → write 声明面 → run nginx-test`。

### 3.2 仍非真实/未覆盖部分（如实披露）

- 超时**错误体**由 runner 替身按内核提权动作超时契约构造（`ChannelError{E_UPSTREAM, "提权动作超时（100ms）…context deadline exceeded"}`）；未启动 kore `internal/core/privilege.Service` 做跨进程 E2E。超时机制本身是真实 deadline，不是进程内旗标。
- `helper_test.go` 的四方法级 `NewFaultError` 注入仍为合成 → `waf` 继续保留在 `scripts/fault-synthetic-pending.txt`，当前只覆盖「方法级合成」这一部分，不是放行名单。

### 3.3 门控

- `requireRealFault(t)`：仅 `KORE_REAL_FAULT=1` 运行；否则 `skipRealFault` 用 `fmt.Printf` + `t.Skip` 打印原因（`-v` 可见，不伪造通过）。
- 环境探测：`exec.LookPath("sleep")` 缺失时 skip 并打印复现命令，不把环境缺失当通过。

## 4. 真跑证据（2026-12-01，本机）

### 4.1 默认（门控关闭）

```text
$ GOWORK=off GOCACHE=/tmp/gocache-waftimeout GOTMPDIR=/tmp/gotmp-waftimeout go test -count=1 -v -run TestRealTimeoutRunnerCleanup ./tests/fault/...
=== RUN   TestRealTimeoutRunnerCleanup
[SKIP] TestRealTimeoutRunnerCleanup: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实进程/真实 cgroup）
--- SKIP: TestRealTimeoutRunnerCleanup (0.00s)
PASS
exit 0
```

```text
$ GOWORK=off GOCACHE=/tmp/gocache-waftimeout GOTMPDIR=/tmp/gotmp-waftimeout go test -count=1 ./tests/fault/...
ok  github.com/pengtang1024/kore-plugin-waf/tests/fault  0.003s
exit 0
```

### 4.2 真跑（KORE_REAL_FAULT=1）

```text
$ GOWORK=off GOCACHE=/tmp/gocache-waftimeout GOTMPDIR=/tmp/gotmp-waftimeout KORE_REAL_FAULT=1 go test -count=1 -v -run TestRealTimeoutRunnerCleanup ./tests/fault/...
=== RUN   TestRealTimeoutRunnerCleanup
    real_timeout_test.go:78: 真实超时证据：pid=1911645 存活 100.48764ms 后收到 killed（context.DeadlineExceeded）；kill(pid,0)=ESRCH；nginx -t 调用 2 次；错误=nginx -t 未通过，P1 防护未生效：E_UPSTREAM: 提权动作超时（100ms），已 kill 整个进程组：context deadline exceeded（缩短操作范围或调大 timeout_s（≤300）后重试）（配置没有被 reload；请先按上面的 nginx 错误修正语法后重试）
--- PASS: TestRealTimeoutRunnerCleanup (0.10s)
PASS
exit 0
```

```text
$ GOWORK=off GOCACHE=/tmp/gocache-waftimeout GOTMPDIR=/tmp/gotmp-waftimeout KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...
ok  github.com/pengtang1024/kore-plugin-waf/tests/fault  0.174s
exit 0
```

### 4.3 全仓测试

```text
$ GOWORK=off GOCACHE=/tmp/gocache-waftimeout GOTMPDIR=/tmp/gotmp-waftimeout go test -count=1 ./...
ok  github.com/pengtang1024/kore-plugin-waf
ok  github.com/pengtang1024/kore-plugin-waf/internal/plugincfg
ok  github.com/pengtang1024/kore-plugin-waf/internal/wafop
ok  github.com/pengtang1024/kore-plugin-waf/tests/boundary
ok  github.com/pengtang1024/kore-plugin-waf/tests/e2e  3.499s
ok  github.com/pengtang1024/kore-plugin-waf/tests/fault
exit 0
```

### 4.4 门禁

```text
$ cd kore && bash scripts/presets-check.sh
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: waf: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类均已真实覆盖：kill（真实 SIGKILL）、超时（真实子进程 sleep 5 + context 100ms 到点杀进程并回收）、磁盘满（真实 /dev/full ENOSPC）、cgroup（真实 MemoryMax=32M OOM），均由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩四方法级 NewFaultError 注入（ADR-0070 B1））: helper_test.go:31 FaultKind；helper_test.go:39 NewFaultError；helper_test.go:119 FaultKind
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.2s（单仓上限 180s）
presets-check: 8 pass, 20 warn, 0 fail
exit 0
```

## 5. 退出码汇总

| 命令 | 退出码 |
| --- | --- |
| 默认 `go test -count=1 ./tests/fault/...` | 0 |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` | 0 |
| `go test -count=1 ./...` | 0 |
| `bash scripts/presets-check.sh` | 0 |
| `go vet ./tests/fault/...` | 0 |

## 6. pending 变化（仅 waf 行）

```diff
-waf|2026-12-01|v1.1|kill（真实 SIGKILL）、磁盘满（真实 /dev/full ENOSPC）、cgroup（真实 MemoryMax=32M OOM）已由 KORE_REAL_FAULT=1 门控用例覆盖；四方法 NewFaultError 与 timeout 仍为合成（ADR-0070 B1）
+waf|2026-12-01|v1.1|四类均已真实覆盖：kill（真实 SIGKILL）、超时（真实子进程 sleep 5 + context 100ms 到点杀进程并回收）、磁盘满（真实 /dev/full ENOSPC）、cgroup（真实 MemoryMax=32M OOM），均由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩四方法级 NewFaultError 注入（ADR-0070 B1）
```

## 7. 提交

| 仓 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-waf` | `0032c415df91b3a055d12e705ea2292651887fdc`（`0032c41`） | `[agent:waf-timeout-real] test(fault): 新增真实 context 超时用例（真子进程 sleep 5，task-109）`；2 files changed, 135 insertions |
| `kore` | 本报告 + pending 行同一次提交 | `[agent:waf-timeout-real]`；sha 见 `git log -1 -- .agents/verify/waf-timeout-real.md scripts/fault-synthetic-pending.txt`（不 amend 改写历史） |

未 push、未 amend、未 `git add .`；两仓均精确 `git add <文件>` 后提交。

## 8. 残余与后续

1. **方法级合成**：`helper_test.go` 的四方法级 `NewFaultError(kind)` 仍是合成注入，`waf` 继续登记在 pending（v1.1 期限）；补齐真实四方法注入后从清单删除，转硬判据。
2. **内核侧 E2E 未跑**：本卡验证插件侧通道错误映射与回滚；kore `privilege.Service` 的超时路径（`E_UPSTREAM` + kill 整个进程组）由 kore 侧用例覆盖，未在本卡跨仓拉起。
3. **环境依赖**：真实超时用例依赖 PATH 中的 `sleep`；kill/disk/cgroup 用例分别依赖 `sh`、`/dev/full`、`systemd-run --user` + cgroup v2。环境不具备时显式 skip 并打印理由，不伪造通过。
4. **门禁现状**：`presets-check` 当前 0 fail、23/23 实跑 PASS；`waf` 的 WARN 只对应第 1 条方法级合成债务。
