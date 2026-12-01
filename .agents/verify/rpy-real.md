# runtime-python 真实故障注入验收（task-169）

> 状态: 已提交（runtime-python `d950a6d`）· 日期: 2026-12-01 · 执行: agent `rpy-real`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-runtime-python`（只改 `tests/fault/**`）
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c-e / §7、`docs/PLUGIN-CATALOG.md:90` 四类口径、`scripts/fault-synthetic-pending.txt` 的 runtime-python 行、同系列先例 [appd-real](./appd-real.md)
> 环境: Linux `7.0.0-44-generic` · systemd 259（用户会话可达）· cgroup v2 · Go 1.26.8 · python3.14（ensurepip 可用，venv 带 pip）· `unshare -rm` + 64 KiB tmpfs 可用

## 0. 结论

- **kill / 磁盘满 / cgroup / 超时四类全部转真实注入**，全部由 `KORE_REAL_FAULT=1` 门控；默认 `go test` 打印 skip 原文后跳过，skip 不是通过。
- **kill 含 pip 恢复路径**：真实 `<venv>/bin/pip` 子进程被外部 kill -9 后，bin/pip 与 pyvenv.cfg 完好，同一 venv 立即重试真实装包成功、pip.list 读回——`pip_kill_recovery_test` 的真实版。
- **超时走生产预算**：生产硬超时 `VenvCommandTimeout`（120s 常量）仅在测试构建以 `-overlay` 覆盖为 1s 最小预算，仓库生产代码零改动；真实慢 pip 子进程由生产 `exec.CommandContext` 到点终止并由生产 Wait 回收。
- 四条验收命令（默认 fault / 真跑 fault / `go test ./...`）+ `gofmt` + `go vet` 均 **exit 0**（见 §5）。
- 唯一仓内提交 `d950a6d` **只含 `tests/fault/` 5 个新文件（1290 行）**，未 push、未 amend、未 `git add .`；`scripts/fault-synthetic-pending.txt` 的 runtime-python 行**未改动**，建议理由行见 §4。

## 1. 真伪对照（本次新增 vs 存量）

| 类别 | 用例文件 / 测试 | 真伪 | 物理证据（断言的内核/进程事实） |
| --- | --- | --- | --- |
| kill -9 | `real_kill_test.go` · `TestRealKill9VenvCreateReadableFailure` | **真实** | 生产 `realVenvManager` 经 `exec.CommandContext` 真实拉起 `python3 -m venv`，测试按 `/proc`（ppid+argv 唯一目标路径）定位后外部 `kill -9`；错误含 exec 侧信号死亡事实 `signal: killed`；`kill(pid,0)=ESRCH` |
| kill -9 + pip 恢复 | `real_kill_test.go` · `TestRealKill9PipInstallVenvIntactAndRetry` | **真实** | 真实 venv（生产 venv.create）+ 真实 `<venv>/bin/pip` 子进程（本地 wheel `PIP_NO_INDEX=1`+`PIP_FIND_LINKS` 离线通道）被外部 kill -9 → `signal: killed`；bin/pip、pyvenv.cfg 完好；同 venv 重试真实装包成功、`pip.list` 读回 korefaultpkg 1.0；状态根零临时目录 |
| 磁盘满 | `real_disk_test.go` · `TestRealENOSPCTmpfsVenvCreate` | **真实** | `unshare -rm` 内 64 KiB tmpfs 状态根：控制组 512 KiB 写入 `syscall.ENOSPC`；生产 venv.create 的真实 python3 -m venv 在 ensurepip 阶段撞 ENOSPC（exit status 1 → E_INTERNAL，目录无 bin/pip）；佐证 A：python 进程直写 tmpfs → `OSError: [Errno 28] No space left on device`；佐证 B：同 argv 复跑失败点在 ensurepip |
| cgroup 超限 | `real_cgroup_test.go` · `TestRealCgroupOOMVenvCreate` | **真实** | PATH 缝 wrapper：生产解析的 `python3` → `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue` → 真实 python3 -m venv；scope 内 ensurepip 的 pip 子进程被内核 memcg OOM SIGKILL（`memory.events oom=1 oom_kill=1`，`memory.max=33554432`、`memory.swap.max=0`，python 退出状态 1/137）；scope 零残留（LoadState=not-found + cgroup 目录消失） |
| 超时 | `real_timeout_test.go` · `TestRealTimeoutPipInstallMinimalBudget`（父）+ `…Child`（-overlay 子） | **真实** | 黑洞代理（测试持有的只连接不响应监听，pip 解析必挂 ≥15s）下的真实慢 pip 子进程，被生产 `runVenvCommand` 的 `exec.CommandContext` 以 1s 生产预算（测试构建 -overlay 注入，生产常量 120s 零改动）终止并回收；E_UPSTREAM「venv/pip 命令超时（上限 1s）」；耗时 1.003s ∈ [1s, 4s)；`kill(pid,0)=ESRCH` |
| （存量）方法级矩阵 | `helper_test.go` / `kill_test.go` / `disk_test.go` / `cgroup_test.go` / `timeout_test.go` / `pip_kill_recovery_test.go` | 合成（如实保留） | `faultExecutor` / `killOnceVenvExec` 走 `pyop.NewFaultError(kind)`，只证明 `classify()` 映射、不证明物理真实性 |

新增公共夹具：`real_fault_helper_test.go`（门控、skip 原文打印、真实执行面调用、`/proc` 子进程定位与回收取证、本地 wheel 构建）。5 个文件全部 `//go:build linux`，既有合成用例断言零改动。

## 2. 门控与默认 skip

- 门控变量：`KORE_REAL_FAULT`，只有 `=1` 才真正注入；其余任何值/未设置都在用例开头 skip。
- skip 原因用 `fmt.Printf("[SKIP] ...")` 主动打印（配 `-v` 可见，失败场景必现），并带复现命令；`t.Skip` 保留 skip 语义。默认运行输出（原文，`-v`）：

```text
[SKIP] TestRealCgroupOOMVenvCreate: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 python 子进程与生产超时预算/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealENOSPCTmpfsVenvCreate: 环境门控未开启：…
[SKIP] TestRealKill9VenvCreateReadableFailure: 环境门控未开启：…
[SKIP] TestRealKill9PipInstallVenvIntactAndRetry: 环境门控未开启：…
[SKIP] TestRealTimeoutPipInstallMinimalBudget: 环境门控未开启：…
[SKIP] TestRealTimeoutPipInstallMinimalBudgetChild: 环境门控未开启：…
```

- 环境依赖不满足时同样是 **skip + 打印原文/复现命令**，不是通过：
  - ENOSPC：`unshare -rm` 不可用 / tmpfs 限额不可用 → 打印 `mount`+`dd` 复现命令；
  - cgroup：无 `systemd-run`/`systemctl`/`python3`、缺 `XDG_RUNTIME_DIR`/`DBUS_SESSION_BUS_ADDRESS`、非 cgroup v2、或预检 `memory.max≠33554432` → 打印复现命令后 skip。
- 本机上述依赖全部具备，`KORE_REAL_FAULT=1` 真跑 **仅 1 条 skip**（超时子用例按设计只由父用例以 `-overlay` 拉起，单独直跑时打印指引后 skip，父用例已在同轮覆盖）。

## 3. 真跑证据（2026-12-01 本机）

真实证据原文（`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...`）：

```text
真实 SIGKILL 证据（venv.create）：真实 python 子进程 pid=839993 被 kill -9；venv.create 返回 E_INTERNAL（"执行面失败: 命令执行失败（python3）: signal: killed"）；结果体为空；kill(pid,0)=ESRCH；venvs/ 零多余目录
真实 SIGKILL 证据（pip.install）：真实 venv=<state>/venvs/fault；pip 子进程 pid=840208 被 kill -9；pip.install 返回 E_INTERNAL（"执行面失败: 命令执行失败（<venv>/bin/pip）: signal: killed"）；bin/pip 与 pyvenv.cfg 完好；同一 venv 重试成功（output 含 Successfully installed）；pip.list 读回 korefaultpkg 1.0；kill(pid,0)=ESRCH；状态根零临时目录
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 524288 字节写入 → ENOSPC；venv.create 返回 E_INTERNAL（"执行面失败: 命令执行失败（python3）: exit status 1"）且目标目录无 bin/pip；佐证 A：python 直写 → OSError Errno 28 No space left on device；佐证 B：同 argv python3 -m venv 复跑失败点在 ensurepip
真实 cgroup OOM 证据（venv.create）：scope=/user.slice/…/kore-py-cgroup-venv-<pid>-<ns>.scope memory.max=33554432 memory.swap.max=0；python 退出状态 1（137=SIGKILL / 1=ensurepip 子进程被 OOM 杀死后 python 以错误退出），memory.events oom=1 oom_kill=1；venv.create 返回 E_INTERNAL（"执行面失败: 命令执行失败（python3）: exit status 1"）；目标目录无 bin/pip；venvs/ 零多余目录；scope 无残留
真实超时证据：生产 realVenvManager 拉起真实 pip 子进程 pid=840488（黑洞代理下解析必挂），生产预算 1s 到点后由 os/exec 终止并由生产 Wait 回收；pip.install 返回 E_UPSTREAM（"venv/pip 命令超时（上限 1s）"）；耗时 1.003s（≥ 1s 且 < 4s）；kill(pid,0)=ESRCH
```

用例计数（`-v` 顶层 RUN，含子测试）：

| 运行 | RUN | PASS | SKIP | FAIL |
| --- | --- | --- | --- | --- |
| 默认（门控关闭） | 51 | 45 | 6（全部为真实用例） | 0 |
| `KORE_REAL_FAULT=1` | 51 | 50 | 1（超时子用例，按设计由父用例覆盖） | 0 |

## 4. 建议 pending 行（本卡未改动清单，仅建议）

`scripts/fault-synthetic-pending.txt` 的 runtime-python 行按本卡**未改动**；按 ADR-0072 §7，移除需「真实注入补齐且合成用例可移除」，而方法级矩阵仍是合成，行应保留、理由建议更新为：

```text
runtime-python|2026-12-01|v1.1|kill/ENOSPC/cgroup/timeout 四类真实注入已落地（真实 python3 -m venv 子进程被外部 kill -9 → E_INTERNAL signal: killed；真实 <venv>/bin/pip 被 kill -9 后 bin/pip 与 pyvenv.cfg 完好、同 venv 重试经本地 wheel 真实装包并 pip.list 读回；unshare -rm 内 64 KiB tmpfs：控制组 ENOSPC + python 直写 Errno 28 + 同 argv ensurepip 失败 → E_INTERNAL；systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 内 ensurepip 真实 OOM（memory.events oom=1 oom_kill=1）→ E_INTERNAL；黑洞代理下真实慢 pip 子进程由 -overlay 注入的 1s 生产 VenvCommandTimeout 终止并回收 → E_UPSTREAM 上限 1s）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 helper_test.go faultExecutor 四类×9 方法与 pip_kill_recovery_test killOnceVenvExec 的 pyop.NewFaultError(kind) 方法级矩阵，只证明 classify() 映射、不证明物理真实性
```

## 5. 验收命令与退出码（2026-12-01 本机）

```text
命令: mkdir -p /tmp/gocache-ry /tmp/gotmp-ry
命令: cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-runtime-python \
  && GOWORK=off GOCACHE=/tmp/gocache-ry GOTMPDIR=/tmp/gotmp-ry go test -count=1 ./tests/fault/...
输出: ok  github.com/pengtang1024/kore-plugin-runtime-python/tests/fault  0.006s
退出码: 0
命令: … && GOWORK=off GOCACHE=/tmp/gocache-ry GOTMPDIR=/tmp/gotmp-ry KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...
输出: ok  github.com/pengtang1024/kore-plugin-runtime-python/tests/fault  6.015s
退出码: 0
命令: … && GOWORK=off GOCACHE=/tmp/gocache-ry GOTMPDIR=/tmp/gotmp-ry go test ./...
输出: ok（根 / internal/pyop / tests/boundary / tests/e2e / tests/fault 五包全 ok）
退出码: 0
命令: git diff（已跟踪改动）+ git status
输出: git diff 0 行；仅 5 个新增 untracked 文件，全部在 tests/fault/
```

辅助检查：`gofmt -l tests/fault/` 空（格式干净）；`go vet ./tests/fault/` exit 0。

## 6. commit 与残余

- runtime-python 仓提交：`d950a6d`（`[agent:rpy-real] test(fault): 四类故障转真（KORE_REAL_FAULT=1 门控：真实 python 子进程 SIGKILL 含 pip 恢复、64KiB tmpfs ENOSPC、systemd scope 32M OOM、-overlay 生产预算超时）`，5 files / +1290，`git commit -s` 已签 DCO；未 push、未 amend）。
- kore 仓提交：本验收报告 `docs(verify)` 单独提交（见 HEAD）。
- 残余与边界：
  1. **方法级合成矩阵仍在**：`helper_test.go`（四类×9 方法）与 `pip_kill_recovery_test.go`（killOnceVenvExec）继续证明 `classify()` 映射；按 ADR-0072 §7 属另一张卡的删除决策，本卡不动。
  2. **超时预算经 -overlay 注入**：生产常量 120s 零改动；若 `internal/pyop/venv.go` 常量形状变化，父用例的正则命中数会硬失败并提示同步（不会悄悄失约）。
  3. **ENOSPC 佐证形态**：python3.14 的 ensurepip 捕获 pip stderr，`No space left on device` 原文在 venv 输出里不可靠——故佐证改为「python 进程直写 tmpfs 取 Errno 28 原文 + 同 argv ensurepip 失败形状」双通道（§3 已如实记录）。
  4. **被 kill 的 pip 可能残留在系统 /tmp 的 pip 临时目录**：pip 自身临时目录行为（与生产一致），不落入状态根断言面；宿主 /tmp 常规自清。
  5. **cgroup 用例的 python 退出状态**：本机实测 1（ensurepip 子进程被 OOM 杀死后 python 以错误退出）；用例同时接受 137（python 本体被 OOM），两种形态的内核事实（oom/oom_kill ≥1）不变。
