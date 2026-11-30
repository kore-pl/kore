# db-mysql 错误契约整改（task-114）验收报告

> 执行 agent：`[agent:dbmysql-err]` · 日期：2026-12-01 · 类型：实现 + 真跑取证（非只读审计）
> 写域：`kore-plugin-db-mysql/{internal/mysqlop/**, info.json, manifest.json, CHANGELOG.md, tests/fault/**}`、`kore/scripts/fault-synthetic-pending.txt`（仅 db-mysql 行）、本文件。
> 取证现场：db-mysql `develop` 提交 `808df5e`（父 `851d2c5`）；kore `main` 本文件与 pending 行同提交。
> 纪律：未 push、未 `amend`、未 `git add .`；测试断言**只增不减**（13 个方法面覆盖数量不变）；未改门禁脚本、未改他人写域文件。
> 关联：执行契约见 task-114；上游裂缝见 [dbmysql-real.md](dbmysql-real.md) §7-1/§7-2；门禁口径 [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 信号终止文案 | ✅ `execError` 对 `WaitStatus.Signaled()` 给出「进程被信号 N 终止（signal: xxx）」，N 取自真实 `WaitStatus` | 真实 SIGKILL：`E_UPSTREAM`（"进程被信号 9 终止（signal: killed）"） |
| ENOSPC 归因 | ✅ stderr/err 命中 ENOSPC → `E_INTERNAL` +「磁盘空间不足」+ 可操作提示 | 真实 64 KiB tmpfs ENOSPC：`E_INTERNAL`（含 `No space left on device` 原文） |
| 普通失败 | ✅ 非信号、非 ENOSPC 仍 `E_UPSTREAM` +「mysql 客户端失败: <stderr>」 | 负向对照用例 `TestErrorContractOrdinaryFailure` |
| 合成/真实统一 | ✅ 同一物理故障同一文案与错误码（`signalTerminationMessage`/`diskFullMessage` 单点真源 + `faultContract` 单份断言） | `call.go:122-132` 与 `client.go:489-525` 共用文案函数；两类用例共用 `helper_test.go:205` |
| 版本/产物 | ✅ 0.6.2；`make dist` 连跑两次 sha256 相同 | `c7966d3e…371e`；size_bytes 1583092 / 实际 1583090（差 2，≤2 收口） |
| 门禁 | ✅ `go test ./...` / `KORE_REAL_FAULT=1 go test ./tests/fault/...` / `go vet` 全 exit 0 | 见 §5 |
| pending 行 | ✅ 理由更新为「kill/disk 真实 + 断言已统一到新契约」；行保留（timeout/cgroup 仍合成，门禁仍 WARN） | `kore/scripts/fault-synthetic-pending.txt:24` |

**一句话**：§7 的两条裂缝（信号号缺失、disk 错误码自相矛盾）已修在**生产错误映射的单点**上，合成注入与真实物理故障现在断言同一份契约，真跑双绿。

## 1. 两条裂缝：改造前 → 改造后

| # | 裂缝（dbmysql-real.md §7） | 改造前 | 改造后 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | Call 层信号文案不含信号号 | 真实 SIGKILL → `E_UPSTREAM`「mysql 客户端失败: mysql 客户端无错误输出」（被杀进程 stderr 为空，信号事实只留在 Client 层的 `*exec.ExitError`） | `E_UPSTREAM`「进程被信号 9 终止（signal: killed）」，N 取自 `WaitStatus.Signal()`；信号分支优先于 stderr 匹配 | `client.go:489`（execError）、`client.go:505-515`（信号分支）；真跑见 §5 第 2 条 |
| 2 | disk 错误码口径不一致 | 合成 `FaultDisk` → `E_INTERNAL`「磁盘满: …」；真实 ENOSPC → `E_UPSTREAM`「No space left on device」——同一物理故障两个协议码 | 两条路径都 → `E_INTERNAL`「磁盘空间不足（ENOSPC）: <原文>；<可操作提示>」 | `errors.go:55-77`（文案单点）、`call.go:122-132`、`client.go:516-520`；真跑见 §5 第 2 条 |

附带修正：`sanitizeStderr` 的空占位文案抽成 `emptyStderrText` 常量（`errors.go:46-47`），磁盘满文案在没有可展示 stderr 时不再拼接「mysql 客户端无错误输出」这类噪音（`client.go:470`）。

## 2. 新错误契约（判定顺序即实现顺序）

`Client.execError`（`client.go:489`）自上而下：

| # | 判定 | 错误码 | 文案 |
| --- | --- | --- | --- |
| 1 | `*exec.Error`（LookPath 失败） | `E_UNSUPPORTED` | 无法执行 mysql 客户端 …（装客户端或 `KORE_MYSQL_BIN`）——**语义未变** |
| 2 | `*os.PathError{Op:"fork/exec"}`（本地进程创建失败） | `E_UPSTREAM` | 本地进程创建失败（…）: errno——**语义未变**（0.5.1/0.5.2 契约） |
| 3 | `*exec.ExitError` 且 `WaitStatus.Signaled()` | `E_UPSTREAM` | `进程被信号 N 终止（signal: <name>）`，N 来自内核；有 stderr 时追加详情 |
| 4 | `errors.Is(err, syscall.ENOSPC)` 或 stderr 含 `No space left on device` / `ENOSPC` | **`E_INTERNAL`** | `磁盘空间不足（ENOSPC）：<stderr 原文>；请清理磁盘空间后重试（检查导出目标分区 KORE_DB_EXPORT_DIR 与 MySQL 数据目录所在分区）` |
| 5 | 其它 | `E_UPSTREAM` | `mysql 客户端失败: <sanitizeStderr>`——**语义未变** |

判定顺序的理由：信号是**终结进程的事件**（进程可能先写 ENOSPC 再被杀），必须优先；ENOSPC 判在 stderr（导出时子进程直接写 `cmd.Stdout = file`，Go 侧拿不到子进程 errno）。ENOSPC 的可操作提示同时点名两处磁盘：插件导出分区与服务端数据目录（服务端 errno 28 会被客户端原样带回 stderr），避免运维查错机器。

合成路径 `classify`（`call.go:123-133`）与真实路径共用同一组文案函数：
- `FaultKill` → `signalTerminationMessage(SIGKILL, detail)`（`errors.go:61`）
- `FaultDisk` → `internalErr(diskFullMessage(detail))`（`errors.go:71`）

## 3. 测试（三向 + 合成/真实统一）

### 3.1 合成与真实断言共用一份契约

`tests/fault/helper_test.go:183-215` 新增 `faultContract`（`code` + `fragments`）与 `assertFaultContract`：

| 契约 | 错误码 | 文案片段 | 合成用例 | 真实用例 |
| --- | --- | --- | --- | --- |
| `killContract` | `E_UPSTREAM` | `进程被信号 9 终止`、`（signal: killed）` | `TestKillFault`（13 方法面） | `TestRealKill9NoSilentSuccess`、`TestErrorContractSignaled` |
| `diskContract` | `E_INTERNAL` | `磁盘空间不足`、`KORE_DB_EXPORT_DIR` | `TestDiskFullFault`（13 方法面） | `TestRealENOSPCNoHalfWrite`、`TestErrorContractENOSPC` |
| `timeoutContract` | `E_UPSTREAM` | `超时` | `TestTimeoutFault` | 未转真（pending） |
| `cgroupContract` | `E_UNSUPPORTED` | `cgroup` | `TestCgroupLimitFault` | 未转真（pending） |

真实用例改的是**断言预期**（跟随新契约），不是放宽：`real_kill_test.go:54-55` 由「mysql 客户端失败」升级为契约双片段 + 仍排除超时分支；`real_disk_test.go:132-133` 由 `E_UPSTREAM` 改为 `E_INTERNAL` + 契约片段 + 仍校验 errno 原文、无半写残留。

### 3.2 新增三向用例

| 用例 | 层次 | 断言 |
| --- | --- | --- |
| `TestExecErrorSignaled`（`internal/mysqlop/exec_error_test.go:29`） | 生产 `execError` 直测 | 真实子进程 `kill -9 $$` → `E_UPSTREAM` + 信号文案 + 保留 `*exec.ExitError` cause |
| `TestExecErrorDiskFull`（同文件 `:48`） | 同上 | 真实子进程写 ENOSPC 到 stderr → `E_INTERNAL` +「磁盘空间不足」+ `KORE_DB_EXPORT_DIR` + 内核原文 |
| `TestExecErrorOrdinaryFailure`（同文件 `:63`） | 同上 | `ERROR 1045` → `E_UPSTREAM` +「mysql 客户端失败」+ 原文 |
| `TestErrorContractSignaled`（`tests/fault/errcontract_test.go:43`） | 生产 `Call` + 真实 `Client` | 协议面 `E_UPSTREAM` + `killContract`，且**不含**「磁盘空间不足」 |
| `TestErrorContractENOSPC`（`:59`） | 同上（export 路径） | 协议面 `E_INTERNAL` + `diskContract` + 无半写文件，且**不含**「进程被信号」 |
| `TestErrorContractOrdinaryFailure`（`:78`） | 同上（负向对照） | `E_UPSTREAM` + 原文，且**不含**信号/磁盘分支文案（证明新分支未扩大命中面） |

三向用例不依赖 `KORE_REAL_FAULT`（只起真实 `/bin/sh` 子进程，不碰 tmpfs/容器），默认 `go test` 即覆盖；真实物理故障仍由 `KORE_REAL_FAULT=1` 门控。

## 4. 版本与 dist

- `info.json` / `manifest.json`：`0.5.3` → **`0.6.2`**（错误码口径变更 = 行为变更，minor）。
- `CHANGELOG.md` 新增 0.6.2 段（fix 两条 + test 三条 + chore）。
- `make dist` 连跑两次，包名 `dist/db-mysql-0.6.2.tar.gz`，两次 sha256 一致：

```text
第 1 次: c7966d3ecaed278e3f060e15a473b26206cea4682a66d67e9c4e608a62e2371e  size_bytes=1583092 实际=1583090
第 2 次: c7966d3ecaed278e3f060e15a473b26206cea4682a66d67e9c4e608a62e2371e  size_bytes=1583092 实际=1583090
sha256sum dist/db-mysql-0.6.2.tar.gz: c7966d3ecaed278e3f060e15a473b26206cea4682a66d67e9c4e608a62e2371e
```

- `bin/`、`dist/` 均为 `.gitignore` 条目，不入库；工作树 diff 只有写域文件。

## 5. 退出码与真跑证据

| # | 命令（环境前缀 `GOWORK=off GOCACHE=/tmp/gocache-dbmysql2 GOTMPDIR=/tmp/gotmp-dbmysql2`） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `go test -count=1 ./...` | **0** | 6 包全 ok（根 / mysqlop / plugincfg / boundary / e2e / fault） |
| 2 | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | 真实 SIGKILL / ENOSPC / 容器停机全 PASS（容器 13.93s）；详见下方原文 |
| 3 | `go vet ./...` | **0** | 无输出 |
| 4 | `gofmt -l .` | 0 | 无输出 |
| 5 | `bash scripts/presets-check.sh`（kore，收尾复核 pending 行可解析） | **0** | `presets-check: 8 pass, 20 warn, 0 fail`；db-mysql 仍为 `[WARN]`（理由已更新为「…且合成与真实断言已统一到新契约（0.6.2：信号号 N / ENOSPC→E_INTERNAL「磁盘空间不足」+ 操作提示）」）；`判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0` |

真实故障原文（2026-12-01 06:52–06:55 +08:00，本机）：

```text
=== RUN   TestRealKill9NoSilentSuccess
    real_kill_test.go:60: 真实 SIGKILL 证据：真实子进程 pid=2569683 被 kill -9；方法返回 E_UPSTREAM（"进程被信号 9 终止（signal: killed）"）；结果体为空；kill(pid,0)=ESRCH
--- PASS: TestRealKill9NoSilentSuccess (0.00s)
=== RUN   TestRealKill9SignalEvidence
    real_kill_test.go:111: 真实 SIGKILL 归因证据：pid=2569685 被 SIGKILL；底层错误 "signal: killed"（WaitStatus.Signaled=true）；kill(pid,0)=ESRCH
--- PASS: TestRealKill9SignalEvidence (0.01s)

=== RUN   TestRealENOSPCNoHalfWrite
    real_disk_test.go:92: 子用例证据：real_disk_test.go:51: 真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；db-mysql.export 返回 E_INTERNAL（"磁盘空间不足（ENOSPC）：dd: IO error: No space left on device；请清理磁盘空间后重试（检查导出目标分区 KORE_DB_EXPORT_DIR 与 MySQL 数据目录所在分区）"）；目标文件已删除、目录残留 0 项
    real_disk_test.go:95: 真实 ENOSPC 父进程核对：子用例在 unshare -rm 命名空间内 exit 0 且带证据标记；末行：PASS
--- PASS: TestRealENOSPCNoHalfWrite (0.01s)

=== RUN   TestRealContainerStopReadableFailure
    real_container_test.go:101: 真实容器停机证据：mysql:8 容器 kore-dbmysql-real-2567621-… 已停、127.0.0.1:36807 拒绝 TCP；db-mysql.query 返回 E_UPSTREAM（"mysql 客户端失败: ERROR 2002 (HY000): Can't connect to server on '127.0.0.1' (115)"）；结果体为空
--- PASS: TestRealContainerStopReadableFailure (13.93s)
```

判读：裂缝 1 的证据是方法级文案里出现 `进程被信号 9 终止`（改造前是「客户端无错误输出」）；裂缝 2 的证据是同一次 ENOSPC 现在落 `E_INTERNAL`，且合成 `TestDiskFullFault` 与真实用例断言同一 `diskContract`——两者同时绿才成立。

负向对照（证明新分支没有吞掉普通失败）：`TestErrorContractOrdinaryFailure` 用真实客户端失败（`ERROR 1045`）驱动 `Call`，断言 `E_UPSTREAM` +「mysql 客户端失败」且**不含**「进程被信号」「磁盘空间不足」；若把 `isDiskFullFailure` 改成恒真或把信号分支扩大到所有 `*exec.ExitError`，该用例立即变红。

## 6. commit

| 仓 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-db-mysql` | `808df5e` | `[agent:dbmysql-err] fix(mysqlop): 统一错误契约（信号号 / ENOSPC→E_INTERNAL）`，15 文件 +341/−37，含 `git commit -s` DCO |
| `kore` | `28fd05d` | `[agent:dbmysql-err] docs(verify): db-mysql 错误契约整改（信号号 / ENOSPC→E_INTERNAL）`：`scripts/fault-synthetic-pending.txt`（仅 db-mysql 行）+ 本文件 |

db-mysql 提交文件清单（全部落在写域）：`CHANGELOG.md`、`info.json`、`manifest.json`、`internal/mysqlop/{call,client,errors}.go`、`internal/mysqlop/exec_error_test.go`、`tests/fault/{cgroup,disk,errcontract,helper,kill,real_disk,real_kill,timeout}_test.go`。

## 7. 残余与后续（不藏）

1. **README / CONTRIBUTING 版本引用仍是 0.5.3**：`README.md:159,203` 与 `CONTRIBUTING.md:29,46,47` 的 `dist/db-mysql-<ver>.tar.gz`、tag 示例未同步到 0.6.2——不在本卡写域（本卡只允许 info/manifest/CHANGELOG），留给 repo 级版本对齐卡；`make store-check` 对文档版本漂移只 WARN（`DOC_VERSION_DRIFT`），不阻断。
2. **timeout / cgroup 未转真**：仍为 `mysqlop.NewFaultError(kind)` 合成注入，pending 行因此保留（v1.1 债务）；本轮未扩大真实故障套件范围。
3. **四方法级注入仍是合成**：`tests/fault/{kill,disk,timeout,cgroup}_test.go` 的 13 方法面 `FaultKind → 错误码` 覆盖继续用 `faultExecutor`；真实用例覆盖执行路径，两者互补不替代。
4. **ENOSPC 归因面变宽（有意为之）**：`stderr` 匹配对 `run` / `runStdin` 同样生效——若 MySQL **服务端**数据目录满（`ERROR 3 … Errcode: 28`），也归 `E_INTERNAL` 而不是 `E_UPSTREAM`。这是任务契约「stderr 命中 ENOSPC → E_INTERNAL」的直接结果；磁盘满属环境问题、重试无意义（`E_INTERNAL` 语义为不重试），提示文案已同时点名服务端数据目录，不误导排查方向。若协议侧后续要求区分「宿主盘满 / 服务端盘满」，需要新增结构化字段（协议变更），本轮不做。
5. **信号名依赖平台字符串**：`signalTerminationMessage` 用 `syscall.Signal(n).String()` 取 `killed` 等名称；Linux/amd64 为本项目唯一构建目标（G-16 Tier A），非 Linux 平台名可能不同，测试断言以 linux 为准。
6. **`make check` 未整跑**：本轮按任务卡跑指定三条命令 + gofmt，另单跑 `scripts/presets-check.sh` 复核 pending 行与判据②实跑（exit 0）；`make check` 的其余段（race / 跨仓九件套等）属收尾批次口径。
7. **门禁 WARN 未变化**：db-mysql 仍因合成注入登记为 WARN（行保留是事实，不是洗白）；门禁脚本未改。
