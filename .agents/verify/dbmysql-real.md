# db-mysql 故障转真（task-113）验收报告

> 执行 agent：`[agent:dbmysql-real]` · 日期：2026-12-01 · 类型：实现 + 真跑取证（非只读审计）
> 写域：`kore-plugin-db-mysql/tests/fault/**`、`kore/scripts/fault-synthetic-pending.txt`（仅 db-mysql 行）、本文件。
> 取证现场：db-mysql `develop` 提交 `851d2c5`（父 `6566658`）；kore `main` 提交前 HEAD `1cd0932`。
> 纪律：**未改生产代码**（`internal/mysqlop/**` 零改动）、未改门禁脚本、未放宽任何断言、未 push、未 amend、未 `git add .`。
> 判据：`docs/PLUGIN-CATALOG.md:90`「kill -9 / 超时 / 磁盘满 / cgroup 超限四类各 1 次」；执行口径 [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1（四类硬检查 + 合成登记 + 实跑）。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 真实 SIGKILL | ✅ 真实子进程 + 测试外部 `kill -9` | 方法返回 E_UPSTREAM、结果体为空；生产 Client 层拿到 `*exec.ExitError`（`signal: killed`，`WaitStatus.SIGKILL`）；`kill(pid,0)=ESRCH` |
| 真实 ENOSPC | ✅ 64 KiB tmpfs 写满，内核返回 ENOSPC | 返回 E_UPSTREAM 且含 `No space left on device`；失败后目标文件已删除、目录零残留 |
| 真实容器停机（可选） | ✅ 本机 `mysql:8` `docker stop` 后端点拒连 | 返回 E_UPSTREAM 且含 `Can't connect`；`raw=nil` |
| 默认门控 | ✅ 未设 `KORE_REAL_FAULT=1` 时四条用例全 skip（带原因） | `go test -count=1 ./tests/fault/...` exit 0 |
| pending 登记 | 行保留，理由更新为「kill/disk 真实」；门禁仍 WARN | 符合 ADR-0072 §1.3「移出清单 = 转硬判据」，timeout/cgroup 未转真 |
| 断言强度 | ✅ 负向对照实测变红（exit 1） | 故障不发生 / 目录未满时同一断言 FAIL |

**一句话**：kill / disk 两类已从「进程内 `NewFaultError(kind)` → `classify()` 映射」升级为**真实物理故障命中生产执行路径**；timeout / cgroup 按要求未动，pending 债务如实保留。

## 1. 真伪对照

| 类别 | 改造前（合成） | 改造后（真实） | 关键证据 |
| --- | --- | --- | --- |
| kill -9 | `faultExecutor` 返回 `NewFaultError(FaultKill)`，只验证 `classify()` 的 switch | `sh` 替身记录 `$$` 后 `exec sleep 30` 作真实 runner；测试读 PID 后 `syscall.Kill(pid, SIGKILL)` | pid=2538925 被 SIGKILL；`kill(pid,0)=ESRCH`；Client 层 `signal: killed` / `WaitStatus.Signaled=true` |
| 磁盘满 | `NewFaultError(FaultDisk)` → `E_INTERNAL`「磁盘满: …」 | `unshare -rm` 内挂 64 KiB tmpfs 作导出目录；`mysqldump` 替身写 400 KiB，内核在写满后返回 ENOSPC | tmpfs=65536 B；`db-mysql.export` → `E_UPSTREAM`「dd: IO error: No space left on device」；目标文件已删、目录 0 项 |
| 容器停机（新增，可选） | 无 | 真实 `mysql:8` 容器启动 → `docker stop` → 真实 `mysql` 客户端连已停端点 | 停机前 TCP 可达、停机后拒连；`E_UPSTREAM`「ERROR 2002 … Can't connect to server」 |
| 超时 | `NewFaultError(FaultTimeout)` | **未改**（超出本卡范围） | 见 §7 残余 |
| cgroup 超限 | `NewFaultError(FaultCgroup)` | **未改**（超出本卡范围） | 见 §7 残余 |

覆盖口径差异（如实披露）：合成用例断言 13 个方法面；真实用例按**执行路径**取证（`query` 走 `Client.run/Query`、`export` 走 `Client.Export`、`query` 走真实客户端连接），不对 13 个方法逐一重复制造物理故障——真实注入的价值在「物理故障 → 生产路径 → 可读错误」这条链，重复 13 次不增加证据。

## 2. 门控与运行方式

- 门控变量：`KORE_REAL_FAULT=1`（与 `waf` 同源口径）；未设置时 `requireRealFault` 打印原因并 `t.Skip`。
- 环境不具备时同样 skip 并打印复现命令与原文，**不把 skip 当通过**：缺 `unshare`/`sh`/`sleep`/`docker`/`mysql`、无 `mysql:8` 镜像、`unshare -rm` 建不出 user+mount 命名空间、tmpfs 限额不生效、容器启动失败。
- 默认命令输出里可见 `[SKIP]`（`fmt.Printf` 主动打印，不依赖 `-v` 的回显；`go test` 对**通过**包只显示 ok 行，这是 Go 自身行为，`-v` 下可见完整原因）。

## 3. 真跑证据（2026-12-01 06:40–06:44 +08:00，本机）

### 3.1 真实 SIGKILL

```text
=== RUN   TestRealKill9NoSilentSuccess
    real_kill_test.go:57: 真实 SIGKILL 证据：真实子进程 pid=2538925 被 kill -9；方法返回 E_UPSTREAM（"mysql 客户端失败: mysql 客户端无错误输出"）；结果体为空；kill(pid,0)=ESRCH
--- PASS: TestRealKill9NoSilentSuccess (0.00s)
=== RUN   TestRealKill9SignalEvidence
    real_kill_test.go:108: 真实 SIGKILL 归因证据：pid=2538927 被 SIGKILL；底层错误 "signal: killed"（WaitStatus.Signaled=true）；kill(pid,0)=ESRCH
--- PASS: TestRealKill9SignalEvidence (0.00s)
```

判读：`TestRealKill9NoSilentSuccess` 走 `mysqlop.Call("db-mysql.query")`，断言**协议面**不静默成功；`TestRealKill9SignalEvidence` 走生产 `Client.Query`，断言**归因面**——底层错误是 `*exec.ExitError` 且 `WaitStatus.Signal()==SIGKILL`，排除「返回值造假」。

### 3.2 真实 ENOSPC

```text
=== RUN   TestRealENOSPCNoHalfWrite
    real_disk_test.go:92: 子用例证据：real_disk_test.go:51: 真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；db-mysql.export 返回 E_UPSTREAM（"mysql 客户端失败: dd: IO error: No space left on device"）；目标文件已删除、目录残留 0 项
    real_disk_test.go:95: 真实 ENOSPC 父进程核对：子用例在 unshare -rm 命名空间内 exit 0 且带证据标记；末行：PASS
--- PASS: TestRealENOSPCNoHalfWrite (0.01s)
```

三层取证：① `statfs` 确认目录容量 65536 B（限额确已生效）；② 控制组直接 `os.WriteFile` 400 KiB 拿到 `ENOSPC`（内核事实，与被测路径无关）；③ 生产 `db-mysql.export` → 真实子进程 `dd` 写 stdout（即插件打开的导出文件）→ 写满后 ENOSPC，错误带 errno 原文，且失败路径删除半成品文件。

子用例在独立命名空间中复跑同一测试二进制（`-test.run=^TestRealENOSPCNoHalfWrite$`），父进程校验「子进程 exit 0 + 证据标记」双重条件——子进程 skip 或空跑都无法伪造成通过。

### 3.3 容器停机（可选类）

```text
=== RUN   TestRealContainerStopReadableFailure
    real_container_test.go:101: 真实容器停机证据：mysql:8 容器 kore-dbmysql-real-2536795-… 已停、127.0.0.1:36949 拒绝 TCP；db-mysql.query 返回 E_UPSTREAM（"mysql 客户端失败: ERROR 2002 (HY000): Can't connect to server on '127.0.0.1' (115)"）；结果体为空
--- PASS: TestRealContainerStopReadableFailure (13.94s)
```

前后对照：容器在跑时 `127.0.0.1:<port>` 接受 TCP（排除「一开始就连不上」的假故障）；`docker stop` 后 `State.Running=false` 且拒连，方法返回可读连接错误。口令为每次随机生成的内存值，不落盘、不进日志。

### 3.4 负向对照（证明断言非空转）

临时插入两条「故障不发生」的对照用例（**验证后已删除，未提交**）：

```text
--- FAIL: TestZZNegativeControlSilentSuccess
    真实故障注入后方法返回成功（静默成功），结果体：{"columns":[],"rows":[],"row_count":0,"truncated":false}
--- FAIL: TestZZNegativeControlENOSPCSucceeds
    真实故障注入后方法返回成功（静默成功），结果体：{"database":"kore_fault",…,"size_bytes":25,…}
exit=1
```

即：未 kill 时 `query` 真返回成功、目录未满时 `export` 真写出文件——同一断言立刻变红。断言不是「永远失败」也不是「永远通过」。

## 4. pending 变化（`scripts/fault-synthetic-pending.txt`，仅 db-mysql 行）

```diff
-db-mysql|2026-12-01|v1.1|四类共用 mysqlop.NewFaultError(kind)，无真实物理故障
+db-mysql|2026-12-01|v1.1|kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC + docker mysql:8 停机，均由 KORE_REAL_FAULT=1 门控）；timeout/cgroup 与四方法级注入仍为 mysqlop.NewFaultError(kind)
```

行**不移除**：`tests/fault/` 里仍有 `NewFaultError` 合成注入（四方法级 + timeout/cgroup），按 ADR-0072 §1.3「清单里 → WARN，移出 = 转硬判据」，本卡只把理由改成事实。门禁实测仍为 WARN（见 §5），未把 WARN 洗成 PASS。

## 5. 退出码与门禁

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-dbmysql GOTMPDIR=/tmp/gotmp-dbmysql go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 0.004s`；四条真实用例 skip（带门控原因） |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=… GOTMPDIR=… go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 13.966s`；四条真实用例全 PASS（含容器 13.94s） |
| 3 | `GOWORK=off GOCACHE=… GOTMPDIR=… go test -count=1 ./...` | **0** | 6 个包全 ok（根 / mysqlop / plugincfg / boundary / e2e / fault） |
| 4 | `bash scripts/presets-check.sh`（kore） | **0** | `presets-check: 8 pass, 20 warn, 0 fail`；`判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.7s` |
| 5 | `gofmt -l tests/fault/` / `go vet ./tests/fault/...` | 0 / 0 | 无输出（已格式化）/ `VET_OK` |

门禁 db-mysql 行（原文）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: db-mysql: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC + docker mysql:8 停机，均由 KORE_REAL_FAULT=1 门控）；timeout/cgroup 与四方法级注入仍为 mysqlop.NewFaultError(kind)）: helper_test.go:48 FaultKind；helper_test.go:52 NewFaultError；helper_test.go:176 FaultKind（fault-synthetic-pending.txt）
```

门禁基线说明（如实归因）：ADR-0072 §2.1 记录的基线是 `8 pass / 20 warn / 2 fail`（`dns` 缺 cgroup、`echo` 缺磁盘满/cgroup）。本次实跑为 **0 fail**，原因是这两个缺类已由并行任务补齐（`kore-plugin-dns` `1a0aa7b [agent:fault-fix2]` 补真实 cgroup；`kore-plugin-echo` `cf5a2ca [agent:fault-fix2]` 补磁盘满与 cgroup），**不是本卡改的**——本卡未触碰任何其他仓。

## 6. commit

| 仓 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-db-mysql` | `851d2c5` | `[agent:dbmysql-real] test(db-mysql): 补真实故障注入（SIGKILL/ENOSPC/容器停机）`，4 文件 +635 行 |
| `kore` | `2141fd9` | `[agent:dbmysql-real] docs(verify): db-mysql 故障转真（kill/disk 真实 + pending 理由更新）`：`scripts/fault-synthetic-pending.txt`（db-mysql 行）+ 本文件 |

均未 push、未 amend、未 `git add .`；db-mysql 仓按 `AGENTS.md` 用 `git commit -s` 签 DCO。

## 7. 残余与后续（不藏）

1. **Call 层信号文案不含信号号**：真实 SIGKILL 时 `classify()` 走 `execError` → 「mysql 客户端失败: mysql 客户端无错误输出」。可读（指出组件与失败）但**不告诉运维「被信号 9 杀死」**；信号事实只在 `Client` 层的 `*exec.ExitError` 里。建议后续在生产 `execError` 中对 `*exec.ExitError` 且 `WaitStatus.Signaled()` 补「进程被信号 N 终止（signal: killed）」——本轮写域不含生产代码，**未改**；本卡的真实用例已把该行为**固化**（改文案时需同步更新 `TestRealKill9NoSilentSuccess` 的断言片段）。
2. **disk 错误码口径不一致（真实故障暴露的既有裂缝）**：合成用例 `TestDiskFullFault` 断言 `E_INTERNAL`（`classify()` 对 `FaultDisk` 映射 `internalErr`），而真实 ENOSPC 走 `execError` 得到 `E_UPSTREAM`。两条路径对同一物理故障给出不同协议码。是否统一（建议：按 `ENOSPC`/`no space left` 归 `E_INTERNAL`，或明确写进协议「写失败统一 E_UPSTREAM」）需协议侧裁决；本轮**未改合成断言**（改断言 = 放宽/改写验收口径），仅在真实用例中固化现状。
3. **timeout / cgroup 未转真**：本卡范围只含 kill/disk/容器停机；这两类仍是 `NewFaultError` 合成，pending 行因此保留（v1.1 债务）。
4. **四方法级注入仍是合成**：`tests/fault/{kill,disk,timeout,cgroup}_test.go` 继续覆盖 13 个方法面的 `FaultKind → 错误码` 映射；真实用例覆盖执行路径，两者互补，不互相替代。
5. **环境依赖**：ENOSPC 用例需 `unshare -rm`（非特权 user namespace + tmpfs）；容器用例需本机 `mysql:8` 镜像（不联网拉取）。缺失时 skip 并打印复现命令——这是「环境不具备」而非「故障不存在」，门禁实跑（默认门控）不受影响。
6. **默认运行不显示 skip 原因**：`go test` 对通过包只回显 `ok`，原因在 `-v` 输出里。若要求默认输出可见，需要门禁实跑加 `-v`（本轮未改门禁脚本）。
