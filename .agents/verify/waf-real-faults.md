# task-103 验收报告：waf 三类真实故障注入（SIGKILL / ENOSPC / cgroup）

> 执行 agent：`[agent:waf-real-faults]` · 日期：2026-12-01 · 类型：测试增强（真实故障注入，未 push / 未 amend）
> 写域：`kore-plugin-waf/tests/fault/real_*_test.go`（新增 4 文件）、`kore/scripts/fault-synthetic-pending.txt`（仅 waf 行）、`kore/.agents/verify/waf-real-faults.md`（本报告）
> 依据：task-103 任务卡、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md)（判据② 方案 B，合成登记 v1.1 期限）、`tests/fault/helper_test.go` / `p1_fault_test.go` / `p1_l7_helper_test.go`、`internal/wafop` P1 事务与 root-action 通道、`scripts/presets-check.sh` 的 `FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE`
> 判据：真实故障优先；环境不可用时 skip 并打印命令与原文；合成用例保留但不冒充真实；默认 `go test` 绿（skip），`KORE_REAL_FAULT=1` 才真跑。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 真 SIGKILL | ✅ PASS | `TestRealKill9NginxTestRollback`：真实子进程 pid 被 SIGKILL，runner 返回原生 `signal: killed`；P1 第 2 道门 `E_UPSTREAM` + 回滚 + 0 reload |
| 真 ENOSPC | ✅ PASS | `TestRealENOSPCWriteRollback`：写 `/dev/full` 返回内核 `ENOSPC`；执行面写入失败 `E_INTERNAL` + `no space left on device` + 回滚 + 无半写 |
| 真 cgroup | ✅ PASS | `TestRealCgroupOOMRollback`：`systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0` 下替身被 OOM `SIGKILL`；`E_UPSTREAM` + `memory.max=33554432` 可读证据 + 回滚 |
| 默认 `go test` | ✅ exit 0（三例 `[SKIP]` 且打印原因） | §3.1 |
| `KORE_REAL_FAULT=1` 真跑 | ✅ exit 0（三例真实执行，无 skip） | §3.2 |
| `go test ./...` | ✅ exit 0 | §3.3 |
| `make check`（waf） | ✅ exit 0（gofmt/vet/test/race） | §3.4 |
| `presets-check` | ✅ exit 0 · 8 pass / 20 warn / 0 fail；waf 为 WARN（登记理由已更新），判据② 实跑 23/23 PASS | §3.5 |
| 合成登记 | waf 条目**保留**：kill/磁盘满/cgroup 已转真实；timeout 与四方法合成用例仍在 | §4 |
| 提交 | `kore-plugin-waf` `d06998b`；`kore` `0a80071`（合成登记）；本报告由紧随其后的 docs 提交落库（sha 见 `git log -1 -- .agents/verify/waf-real-faults.md`） | §5 |

**一句话结论**：waf 的 kill / 磁盘满 / cgroup 三类已从「共用 `NewFaultError(kind)` 的方法级映射」升级为「真实进程 / 真实内核 errno / 真实 cgroup 限额」的可复跑注入（`KORE_REAL_FAULT=1` 门控），默认门禁仍绿；timeout 未在本卡范围，按合成保留并在 `fault-synthetic-pending.txt` 如实披露。

## 1. 真伪对照（四类）

| 类别 | 旧状态（合成） | 新状态（本卡） | 用例 | 关键断言 |
| --- | --- | --- | --- | --- |
| kill -9 | `TestKillFault` → `assertFault(FaultKill)`：进程内 `FaultError`，只验证 `classify()` → `E_UPSTREAM` / 「信号 9」文案 | **真实**：启动 nginx 替身脚本（`fake-nginx.sh`），等它 `exec sleep 30` 后 `syscall.Kill(pid, SIGKILL)`；`cmd.Wait()` 原生错误 `signal: killed` 作为 runner 错误返回 | `TestRealKill9NginxTestRollback` | P1 第 2 道门 `E_UPSTREAM`；`reverted=true` / `config_valid=true` / `verified=false`；两文件逐字还原；`run:nginx-reload` 0 次；被终止信号 `SIGKILL` |
| 磁盘满 | `TestDiskFullFault` → `FaultError(FaultDisk)`：只验证 `E_INTERNAL` / 「磁盘满」文案 | **真实**：受控写执行面时对 `/dev/full` 做真实写入，内核返回 `*PathError` 包 `syscall.ENOSPC`（`no space left on device`）；目标片段不被触碰（tmp+rename，失败无半写） | `TestRealENOSPCWriteRollback` | `E_INTERNAL`；message 含「写入执行面失败」+ `no space left on device`；`errors.Is(err, syscall.ENOSPC)` 为真；两文件逐字还原；无 `.tmp` 残留；0 reload |
| cgroup 超限 | `TestCgroupLimitFault` → `FaultError(FaultCgroup)`：只验证 `E_UNSUPPORTED` / 「cgroup」文案 | **真实**：`systemd-run --user --scope --collect -p MemoryMax=32M -p MemorySwapMax=0` 跑替身；替身先打印自身 `memory.max` / `memory.swap.max`，再申请并触碰 128 MiB，被 cgroup OOM 以 `SIGKILL` 杀死 | `TestRealCgroupOOMRollback` | P1 第 2 道门 `E_UPSTREAM`；message 含 `cgroup OOM` / `SIGKILL` / `memory.max=33554432`；`memory.swap.max=0`；两文件逐字还原；0 reload |
| 超时 | `TestTimeoutFault` → `FaultError(FaultTimeout)` | **仍为合成**（本卡范围外，未冒充真实） | `TestTimeoutFault` | 保持原断言；已在 pending 如实披露 |

补充：

- 旧的 `assertFault` 四方法矩阵（`status` / `rules` / `logs` / `toggle`）**原样保留**，没有删除或改写成真实用例；它们是方法级错误码映射的合成回归，不能当作真实故障证据。
- kill / cgroup 的 `E_UPSTREAM` 来自 P1 第 2 道门对 `nginx -t` 失败的固定判据（`p1GateFailure(pluginapi.E_UPSTREAM, ...)`）；ENOSPC 的 `E_INTERNAL` 来自 `classify()` 对真实写错误（非 `FaultError`）的兜底。两处都是被测生产代码的既有语义，本卡未改业务代码。
- 测试文件均带 `//go:build linux`（依赖 SIGKILL / `/dev/full` / cgroup v2）。

## 2. 门控与 skip 规则

- **门控**：只有 `KORE_REAL_FAULT=1`（精确值）才真实执行；未设置/其它值一律 `t.Skip`，并在 stdout 打印 `[SKIP] <测试名>: <原因>`（不是静默跳过）。默认 `go test` 不启动真实进程、不碰 `/dev/full`、不创建 cgroup scope。
- **不可用环境**（每一项 skip 都带「可复现命令 + 原始输出/错误」）：
  | 用例 | skip 条件 | 打印内容 |
  | --- | --- | --- |
  | kill | PATH 无 `sh` | 复现命令 `sh -c 'exec sleep 30'` + `kill -9 <pid>` |
  | disk | `/dev/full` 不存在，或写入未返回 `ENOSPC` | 复现命令 `dd if=/dev/zero of=/dev/full bs=1 count=1` + `dd` 退出码与原文 |
  | cgroup | 无 `systemd-run` / `python3` / `sh`、无 cgroup v2、user scope 启动失败、或 `memory.max != 33554432` / `memory.swap.max != 0` | 完整 `systemd-run ...` 命令 + 退出码 + 原始输出 |
- **门控默认值实测**：
  ```text
  $ go test -count=1 -v ./tests/fault/...
  [SKIP] TestRealCgroupOOMRollback: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实进程/真实 cgroup）
  [SKIP] TestRealENOSPCWriteRollback: 同上
  [SKIP] TestRealKill9NginxTestRollback: 同上
  --- SKIP
  ok  github.com/pengtang1024/kore-plugin-waf/tests/fault
  ```
- **skip 不算通过**：默认门禁的绿只证明「门控/夹具可编译、合成用例仍绿」；真实故障证据只认 `KORE_REAL_FAULT=1` 的实跑（§3.2）。

## 3. 真跑证据

环境：Linux `7.0.0-44-generic` · cgroup v2（`cgroup2fs`）· systemd 259 · Go 1.26.8 · 全部命令带 `GOWORK=off`、`GOCACHE=/tmp/gocache-wafreal`、`GOTMPDIR=/tmp/gotmp-wafreal`。

### 3.1 默认 `go test`（skip 门控）

```text
命令: GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal go test -count=1 ./tests/fault/...
退出码: 0
输出: ok  github.com/pengtang1024/kore-plugin-waf/tests/fault  0.006s
```

### 3.2 `KORE_REAL_FAULT=1` 真跑

```text
命令: KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal go test -count=1 -v -run 'TestReal' ./tests/fault/...
退出码: 0
关键输出:
  TestRealCgroupOOMRollback  PASS (0.09s)
    真实 cgroup OOM 证据：终止信号=killed memory.max=33554432 memory.swap.max=0；
    错误=nginx -t 未通过，P1 防护未生效：nginx -t 进程被 cgroup OOM 杀死（SIGKILL；memory.max=33554432 memory.swap.max=0；
    命令：systemd-run --user --scope --collect -p MemoryMax=32M -p MemorySwapMax=0 --unit=waf-real-oom-<pid>-<ns> <tmp>/fake-nginx.sh -t；…
  TestRealENOSPCWriteRollback PASS (0.00s)
    真实 ENOSPC 证据：写 /dev/full 返回 write /dev/full: no space left on device（errors.Is(err, ENOSPC)=true）；
    错误=写入执行面失败（内容策略 nginx.waf.server.v1 拒绝或内核通道不可用）：执行面失败: write /dev/full: no space left on device
  TestRealKill9NginxTestRollback PASS (0.00s)
    真实 SIGKILL 证据：真实子进程 pid=<pid> 终止信号=killed；nginx -t 调用 2 次；
    错误=nginx -t 未通过，P1 防护未生效：signal: killed（配置没有被 reload；请先按上面的 nginx 错误修正语法后重试）
  PASS
  ok  github.com/pengtang1024/kore-plugin-waf/tests/fault  0.098s
```

连续 3 次 `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` 均 exit 0（0.091s / 0.103s / 0.106s）；复跑后无残留 `sleep 30` 进程、无残留 `waf-real-*` scope。

### 3.3 全量 `go test ./...`

```text
命令: GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal go test -count=1 ./...
退出码: 0
输出: ok  kore-plugin-waf（root）/ internal/plugincfg / internal/wafop / tests/boundary / tests/e2e / tests/fault 全部 ok
```

### 3.4 `make check`（waf 仓）

```text
命令: GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal make check
退出码: 0
输出: gofmt: clean；go vet ./...；go test ./... 6 包全 ok；race（tests/boundary）ok
```

### 3.5 `presets-check`（kore 仓）

```text
命令: env -u KORE_REAL_FAULT GOCACHE=/tmp/gocache-wafreal bash scripts/presets-check.sh
退出码: 0
关键输出:
  [WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: waf: 合成故障已登记（期限 v1.1，登记 2026-12-01；
    理由：kill（真实 SIGKILL）、磁盘满（真实 /dev/full ENOSPC）、cgroup（真实 MemoryMax=32M OOM）已由 KORE_REAL_FAULT=1 门控用例覆盖；
    四方法 NewFaultError 与 timeout 仍为合成（ADR-0070 B1））: helper_test.go:31 FaultKind；helper_test.go:39 NewFaultError；helper_test.go:119 FaultKind
  [INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）
  [INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 28.8s
  presets-check: 8 pass, 20 warn, 0 fail
```

说明：本轮 `presets-check` 为 0 fail（不是 ADR-0072 §2.1 的 2 fail）；`dns` / `echo` 的缺类已由 task-100 补齐，非本卡改动。waf 行状态 = **WARN（合成登记，理由已更新）**，不是 FAIL，也不是「真实注入已全部补齐」。

## 4. 合成登记条目变化

`kore/scripts/fault-synthetic-pending.txt` 仅改 waf 一行（`0a80071`）：

```diff
-waf|2026-12-01|v1.1|四类共用 wafop.NewFaultError(kind)，只验证 classify() switch（ADR-0070 B1）
+waf|2026-12-01|v1.1|kill（真实 SIGKILL）、磁盘满（真实 /dev/full ENOSPC）、cgroup（真实 MemoryMax=32M OOM）已由 KORE_REAL_FAULT=1 门控用例覆盖；四方法 NewFaultError 与 timeout 仍为合成（ADR-0070 B1）
```

- **为什么保留条目**：`helper_test.go` / `kill_test.go` / `disk_test.go` / `cgroup_test.go` / `timeout_test.go` 里的四方法与 timeout 合成用例仍在，`FAULT_SYNTHETIC_RE` 仍命中 `NewFaultError` / `FaultKind`；按 ADR-0072，未删除的合成命中必须登记，移出清单即转硬判据。
- **为什么不写「已全部真实」**：timeout 未真实注入；四方法矩阵仍是合成。条目理由已写明哪三类真实、哪两类合成，避免把「三类真实」冒充「四类全真实」。

## 5. 写域、提交与自检

- **改动文件**（`git status` 核对）：
  - `kore-plugin-waf/tests/fault/real_fault_helper_test.go`（新增，真实夹具）
  - `kore-plugin-waf/tests/fault/real_kill_test.go`（新增）
  - `kore-plugin-waf/tests/fault/real_disk_test.go`（新增）
  - `kore-plugin-waf/tests/fault/real_cgroup_test.go`（新增）
  - `kore/scripts/fault-synthetic-pending.txt`（仅 waf 行）
  - `kore/.agents/verify/waf-real-faults.md`（本报告）
- **未改**：`internal/wafop/**`、业务代码、`info.json` / 版本 / dist、其它插件的 pending 行、`presets-check.sh`。`git diff` 核对只含上述写域；未 `git add .`、未 amend、未 push。
- **提交**：
  - `kore-plugin-waf` `d06998b`：`[agent:waf-real-faults] test(fault): 新增三类真实故障注入（SIGKILL/ENOSPC/cgroup，KORE_REAL_FAULT 门控，task-103）`
  - `kore` `0a80071`：`[agent:waf-real-faults] chore(presets): waf 合成故障登记更新为三类真实覆盖（task-103）`
  - 本报告随紧随的 docs 提交落库（同 agent 标签）。

## 6. 残余与复审条件

1. **timeout 仍为合成**：本卡只覆盖 kill / 磁盘满 / cgroup 三类；`TestTimeoutFault` 及四方法 `FaultError` 矩阵保留。真实超时需另开卡（真实 `context.DeadlineExceeded` / 子进程 hang + 超时杀进程组），补齐后从 pending 删除 waf 行。
2. **ENOSPC 的落点**：本卡按任务卡允许的 `/dev/full` 制造真实内核 `ENOSPC`；未在 `unshare -Ur -m` + tmpfs 1M 的挂载点上做片段落盘（mount namespace 只对子进程可见，写入需在命名空间内完成，本卡未引入自举/命名空间子测试）。真实盘满的挂载点级验证可作为后续增强。
3. **cgroup 依赖宿主**：需要 user systemd（`systemd-run --user --scope`）、cgroup v2 memory 控制器、`python3`；不满足时 skip（打印完整命令与原文），不会伪装成通过。OOM 证据采用「`memory.max=33554432` + `memory.swap.max=0` + SIGKILL」三件套；scope 用 `--collect` 随进程退出销毁，未持久化读取 `memory.events.oom_kill`。
4. **门控默认值**：默认 `go test` 三例 skip，实跑证据只来自 `KORE_REAL_FAULT=1`；CI / `presets-check` 默认不跑真实故障（保持默认绿），这与 ADR-0072 §5 被否方案 C 的边界一致：真实套件是「已接入但需显式开启」，不是「默认已证明真实」。
5. **平台**：测试文件 `//go:build linux`；非 Linux 构建不包含这三个用例。
6. **复审条件**：timeout 转真实、或 waf 四方法合成用例删除、或 `/dev/full` 方案被挂载点级 ENOSPC 取代时，重跑本报告 §3 并更新 pending 行；四类全部真实后从 `fault-synthetic-pending.txt` 删除 waf 行（转硬判据）。

## 7. 复现命令（原样）

```bash
# 默认（skip，门禁绿）
cd kore-plugin-waf
GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal go test -count=1 ./tests/fault/...

# 真实故障（三例真跑）
KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal \
  go test -count=1 -v -run 'TestReal' ./tests/fault/...

# 全量 + 仓内门禁
GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal go test -count=1 ./...
GOWORK=off GOCACHE=/tmp/gocache-wafreal GOTMPDIR=/tmp/gotmp-wafreal make check

# 门禁（kore）
cd ../kore
env -u KORE_REAL_FAULT GOCACHE=/tmp/gocache-wafreal bash scripts/presets-check.sh
```
