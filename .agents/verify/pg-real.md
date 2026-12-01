# db-postgres 故障转真（task-123）验收报告

> 执行 agent：`[agent:pg-real]` · 日期：2026-12-01 · 类型：实现 + 真跑取证（非只读审计）
> 写域：`kore-plugin-db-postgres/tests/fault/**`、`kore/scripts/fault-synthetic-pending.txt`（仅 db-postgres 行）、本文件。
> 取证现场：db-postgres `develop` 提交 `0a6a525e6438868ce4ebc20a6f727ff8fd2ee17d`（父 `666ae6b`）；kore 首落库提交见 §6。
> 纪律：**未改生产代码**（`internal/pgop/**` 零改动）、未改门禁脚本、未放宽任何断言、未 push、未 amend、未 `git add .`。
> 判据：`docs/PLUGIN-CATALOG.md:90`「kill -9 / 超时 / 磁盘满 / cgroup 超限四类各 1 次」；执行口径 [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1（四类硬检查 + 合成登记 + 实跑）。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 真实 SIGKILL | ✅ 真实 psql runner 子进程 + 测试外部 `kill -9` | pid 注入前存活、被 SIGKILL、`kill(pid,0)=ESRCH`；方法返回 `E_UPSTREAM`、结果体为空、不落超时分支 |
| 真实容器停机 | ✅ 真实 `postgres:16` 启动 → `docker stop` → 生产方法可读失败 | 停机前 `SELECT 1` 成功（行数=1）、端点可达；停机后端点拒连、返回 `E_UPSTREAM`「container … is not running」 |
| 真实 ENOSPC | ✅ 64 KiB tmpfs + 真实子进程写满，内核返回 ENOSPC | 控制组 `os.WriteFile` 拿到 `syscall.ENOSPC`；`db-postgres.backup` 返回 `E_UPSTREAM` 含 `No space left on device`；失败后目标文件已删、目录零残留 |
| 默认门控 | ✅ 未设 `KORE_REAL_FAULT=1` 时三条用例带原因 skip | `go test -count=1 ./tests/fault/...` exit 0；`-v` 下 `[SKIP]` 原文可见 |
| pending 登记 | 行保留，理由更新为「kill/disk 真实」；门禁仍 WARN | 符合 ADR-0072 §1.3「移出清单 = 转硬判据」；cgroup 与四方法级注入未转真 |
| 门禁 | ✅ `presets-check` exit 0；db-postgres 仍 WARN（理由已更新） | 判据② 实跑 23 仓 PASS 23 / 0；未把 WARN 洗成 PASS |
| 写域 | ✅ 仅 4 个新增测试文件 + pending 单行 + 本文件 | 两仓 `git status` 干净；未触碰生产代码 / 门禁脚本 |

**一句话**：kill（runner 级）/ disk（ENOSPC）/ 容器停机三类已从「进程内 `NewFaultError(kind)` 或旁证」升级为**真实物理故障命中生产执行路径**；cgroup 与四方法级注入按要求保留合成，pending 债务如实登记、不移出清单。

## 1. 真伪对照

| 类别 | 改造前 | 改造后（本卡） | 关键证据 |
| --- | --- | --- | --- |
| kill -9 | `fault_test.go:TestKill9` 真杀**插件进程**，未覆盖 psql runner；`inject_test.go` 的 `FaultKill` 只验 `classify()` 映射 | 新增 `TestRealKill9RunnerReadableFailure`：生产 Client 用 psql 替身拉起**真实 runner 子进程**，测试从外部 `kill -9`；方法必须返回可读错误 | pid=3975437 被 SIGKILL；`E_UPSTREAM`「psql 失败: psql 无错误输出」；`kill(pid,0)=ESRCH`；结果体为空 |
| 磁盘满 | `inject_test.go:TestDiskFullFault` 用 `NewFaultError(FaultDisk)`，只验映射 | 新增 `TestRealENOSPCNoHalfWrite`：`unshare -rm` 内挂 64 KiB tmpfs 作备份目录，pg_dump 替身写 400 KiB，内核 ENOSPC 命中生产 `Client.Backup` | tmpfs=65536 B；控制组 `ENOSPC`；`E_UPSTREAM`「psql 失败: dd: IO error: No space left on device」；目标文件已删、目录 0 项 |
| 容器停机 | 无 | 新增 `TestRealContainerStopReadableFailure`：真实 `postgres:16` 容器 → `docker stop` → 生产 `db-postgres.query` | 停机前 SELECT 1 行数=1、TCP 可达；停机后 `State.Running=false`、TCP 拒绝；`E_UPSTREAM`「docker exec … psql 失败: … is not running」 |
| 超时 | `TestTimeout` 真实握手超时（不回 hello）；`FaultTimeout` 方法级仍合成 | **未改**（超出本卡范围） | 见 §7 残余 |
| cgroup 超限 | `FaultCgroup` 方法级合成 | **未改**（超出本卡范围） | 见 §7 残余 |

覆盖口径差异（如实披露）：合成用例断言 12 个方法面；真实用例按**执行路径**取证（`query` 走 `Client.run/Query`、`backup` 走 `Client.Backup`、容器停机走 `Client.run` 的 docker 通道）。真实注入的价值在「物理故障 → 生产路径 → 可读错误」这条链，不把同一物理故障在 12 个方法上重复制造。

## 2. 门控与运行方式

- 门控变量：`KORE_REAL_FAULT=1`（与 db-mysql / redis / waf 同源口径）；未设置时 `requireRealFault` 打印原因并 `t.Skip`。
- 环境不具备时同样 skip 并打印复现命令与原文，**不把 skip 当通过**：缺 `sleep`/`docker`/`unshare`/`sh`、无 `postgres:16` 镜像、`unshare -rm` 建不出 user+mount 命名空间、tmpfs 限额不生效、容器启动失败。
- ENOSPC 用例在 `unshare -rm` 子命名空间里复跑同一测试二进制（`-test.run=^TestRealENOSPCNoHalfWrite$`）；父进程校验「子进程 exit 0 + 证据标记」双重条件——子进程 skip 或空跑都无法伪造成通过。
- 默认命令输出里 `[SKIP]` 由 `fmt.Printf` 主动打印（`-v` 下可见完整原因；`go test` 对通过包只回显 ok 行是 Go 自身行为）。

## 3. 真跑证据（2026-12-01，本机）

### 3.1 真实 SIGKILL

```text
=== RUN   TestRealKill9RunnerReadableFailure
    real_kill_test.go:61: 真实 SIGKILL 证据：真实子进程 pid=3975437 被 kill -9；db-postgres.query 返回 E_UPSTREAM（"psql 失败: psql 无错误输出"）；结果体为空；kill(pid,0)=ESRCH
--- PASS: TestRealKill9RunnerReadableFailure (0.00s)
```

判读：注入前先 `kill(pid,0)` 确认进程存活（排除陈旧 PID 文件）；kill 后方法返回协议错误且无结果体，并断言未落「超时」分支；最后 `kill(pid,0)=ESRCH` 证明生产 runner 已 `Wait` 回收。

### 3.2 真实 ENOSPC

```text
=== RUN   TestRealENOSPCNoHalfWrite
    real_disk_test.go:92: 子用例证据：real_disk_test.go:51: 真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；db-postgres.backup 返回 E_UPSTREAM（"psql 失败: dd: IO error: No space left on device"）；目标文件已删除、目录残留 0 项
    real_disk_test.go:95: 真实 ENOSPC 父进程核对：子用例在 unshare -rm 命名空间内 exit 0 且带证据标记；末行：PASS
--- PASS: TestRealENOSPCNoHalfWrite (0.01s)
```

三层取证：① `statfs` 确认目录容量 65536 B（限额确已生效）；② 控制组直接 `os.WriteFile` 400 KiB 拿到 `syscall.ENOSPC`（内核事实，与被测路径无关）；③ 生产 `db-postgres.backup` → 真实子进程 `dd` 写 stdout（即插件打开的备份文件）→ 写满后 ENOSPC，错误带 errno 原文，且失败路径删除半成品文件。

### 3.3 真实容器停机

```text
=== RUN   TestRealContainerStopReadableFailure
    real_container_test.go:129: 真实容器停机证据：postgres:16 容器 kore-pg-real-3973915-… 已停、127.0.0.1:39407 拒绝 TCP；停机前 SELECT 1 行数=1；停机后 db-postgres.query 返回 E_UPSTREAM（"docker exec kore-pg-real-3973915-… psql 失败: Error response from daemon: container b0da6de2… is not running"）；结果体为空
--- PASS: TestRealContainerStopReadableFailure (1.81s)
```

前后对照：容器在跑时生产方法 `SELECT 1` 真的成功且行数=1（排除「一开始就连不上」的假故障）、端点接受 TCP；`docker stop` 后 `State.Running=false`、端点拒连，方法返回可读失败。口令为每次随机生成的内存值，不落盘、不进日志。

### 3.4 断言非空转的对照

- SIGKILL：kill 前 `kill(pid,0)` 必须成功；方法若成功、落超时分支或残留结果体都会 FAIL。
- ENOSPC：控制组先证内核对本目录返回 `ENOSPC`；若目录未满，生产 backup 会成功写出文件，`requireReadableFailure` 立刻变红。
- 容器：停机前对照查询成功是硬断言；若停机前就连不上，用例直接 FAIL，不会把「一直不可用」当停机证据。

## 4. pending 变化（`scripts/fault-synthetic-pending.txt`，仅 db-postgres 行）

```diff
-db-postgres|2026-12-01|v1.1|kill/timeout 真实（fault_test.go SIGKILL/不回 hello），disk/cgroup 仍为 pgop.NewFaultError
+db-postgres|2026-12-01|v1.1|kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机，新增三类由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；cgroup 与四方法级注入仍为 pgop.NewFaultError(kind)
```

行**不移除**：`tests/fault/inject_test.go` 仍有 `NewFaultError` 合成注入（cgroup + 四方法级），按 ADR-0072 §1.3「清单里 → WARN，移出 = 转硬判据」，本卡只把理由改成事实。门禁实测仍为 WARN（见 §5）。

## 5. 退出码与门禁

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-pg GOTMPDIR=/tmp/gotmp-pg go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 2.017s`；三条真实用例带原因 skip |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=… GOTMPDIR=… go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 3.735s`；三条真实用例全 PASS（含容器 1.70s） |
| 3 | `GOWORK=off GOCACHE=… GOTMPDIR=… go test -count=1 ./...` | **0** | 6 个包全 ok（根 / pgop / plugincfg / boundary / e2e / fault） |
| 4 | `bash scripts/presets-check.sh`（kore） | **0** | `presets-check: 8 pass, 20 warn, 0 fail`；`判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.2s` |
| 5 | `gofmt -l tests/fault/` / `GOWORK=off go vet ./...` | 0 / 0 | 无输出（已格式化）/ `VET_ALL_OK` |

门禁 db-postgres 行（原文）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: db-postgres: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机，新增三类由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；cgroup 与四方法级注入仍为 pgop.NewFaultError(kind)）: inject_test.go:13 FaultKind；inject_test.go:16 NewFaultError；inject_test.go:20 NewFaultError（fault-synthetic-pending.txt）
```

门禁基线说明（如实归因）：ADR-0072 §2.1 记录的基线是 `8 pass / 20 warn / 2 fail`（`dns` 缺 cgroup、`echo` 缺磁盘满/cgroup）。本次实跑为 **0 fail**，原因是这两个缺类已由并行任务补齐，**不是本卡改的**——本卡未触碰任何其他仓、未改 `presets-check.sh`。

## 6. commit

| 仓 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-db-postgres` | `0a6a525e6438868ce4ebc20a6f727ff8fd2ee17d` | `[agent:pg-real] test(db-postgres): 补真实故障注入（SIGKILL/ENOSPC/容器停机）`，4 文件 +620 行（全为新增 `tests/fault/real_*_test.go`） |
| `kore` | `963008ea4b0de1497158b42a0342f8cec480244c` | `[agent:pg-real] docs(verify): db-postgres 故障转真（kill/disk 真实 + pending 理由更新）`：`scripts/fault-synthetic-pending.txt`（db-postgres 行）+ 本文件 |
| `kore` | 回填提交（sha 见 `git log -1 --format=%H -- .agents/verify/pg-real.md`） | 仅回填上一行的落库 commit sha，不改内容结论 |

均未 push、未 amend、未 `git add .`；db-postgres 仓按 `AGENTS.md` 用 `git commit -s` 签 DCO。

## 7. 残余与后续（不藏）

1. **SIGKILL 文案不含信号号**：真实 SIGKILL 时 `Client.run` 把 `*exec.ExitError` 压成 `OpError` →「psql 失败: psql 无错误输出」。可读（点名执行组件与失败）但**不告诉运维「被信号 9 杀死」**。建议后续在生产 `execError` 中对 `*exec.ExitError` 且 `WaitStatus.Signaled()` 补「进程被信号 N 终止」——本轮写域不含生产代码，**未改**；真实用例已把该行为固化（改文案需同步更新断言片段）。
2. **disk 错误码口径不一致（真实故障暴露的既有裂缝）**：合成用例 `TestDiskFullFault` 断言 `E_INTERNAL`（`classify()` 对 `FaultDisk` 映射 `internalErr`），真实 ENOSPC 走 `execError` 得到 `E_UPSTREAM`；且 `execError` 把 `pg_dump` 失败也描述成「psql 失败」。两条路径对同一物理故障给出不同协议码/文案。是否统一需协议侧裁决；本轮**未改合成断言**（改断言 = 改写验收口径），仅在真实用例中固化现状。
3. **cgroup 与四方法级注入未转真**：本卡范围只含 kill/disk/容器停机；cgroup 与 12 方法级 `FaultKind` 矩阵仍是 `NewFaultError` 合成，pending 行因此保留（v1.1 债务）。
4. **timeout 的两层口径**：`fault_test.go:TestTimeout` 是真实握手超时（插件 2s 预算），但 `FaultTimeout` 方法级注入仍是合成；pending 理由已如实区分。
5. **容器用例的通道选择**：本机无 `psql`（`psql` 仅在容器内）→ 生产 Client 走 `docker exec` 回退，停机错误原文是「container … is not running」；若宿主机装了 psql，用例自动改用宿主机发布端口，停机断言变成连接拒绝——两条通道都是生产真实路径，断言按通道实际结果判定。
6. **环境依赖**：ENOSPC 需 `unshare -rm`（非特权 user namespace + tmpfs）；容器用例需 docker daemon 与本机 `postgres:16` 镜像（不联网拉取）。缺失时 skip 并打印复现命令——这是「环境不具备」而非「故障不存在」，门禁实跑（默认门控）不受影响。
7. **默认运行不显示 skip 原因**：`go test` 对通过包只回显 ok 行，原因在 `-v` 输出里；本轮未改门禁脚本。
