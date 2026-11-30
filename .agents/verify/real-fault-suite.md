# task-90/91 验收报告：孤儿备份修复 + 环境门控真故障套件

> 执行者：`[agent:real-fault-suite]` · 2026-12-01 03:40–04:05 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`
> 代码提交：`c98f425`（孤儿修复 + 单测）· `f16835a`（真故障套件 + Makefile 目标）
> 写域：`internal/core/filewrite/**`、`Makefile`（仅新增 `test-real-faults` 目标）、本文件

## 0. 结论（先给结果）

| 项 | 结论 | 关键证据 |
| --- | --- | --- |
| copyFile 失败孤儿备份（P2-1） | **FIXED** | 失败删除本次半成品副本 + 本次新建空目录链；单测 3 条全 PASS |
| ENOSPC 真故障（备份复制） | **PASS** | 1 MiB tmpfs 真实 ENOSPC；errno 文本在、目标 sha 不变、无 `.kore-write-*`、无孤儿备份、释放后可恢复 |
| ENOSPC 真故障（原子写） | **PASS** | 目标不出现、临时文件 0 残留、无孤儿备份、释放后可恢复 |
| cgroup 64M + 插件崩溃 | **PASS** | scope `memory.max=67108864`；502 `E_UPSTREAM`「插件 echo 连接已断开」；crash→ready **1.012967264s**、`restarts=1`、`crashes=1` |
| 默认门控 | **PASS（skip 打印原因）** | 未设 `KORE_REAL_FAULT=1` 时 3 个集成用例 SKIP，原因为中文可读 |
| 验收命令 | **全绿** | `go build ./...` 0；默认 `go test` 0；`make test-real-faults` 0；`make docs-check` 0 |

**总判定：完成。** 修复与套件均已真跑；报告末尾列出残余风险与未覆盖项，未把原语层证据包装成 HTTP 层证据。

## 1. 孤儿备份修法（P2-1）

### 1.1 根因

`copyFile` 在 `io.Copy` / `Sync` / `Chmod` / `Close` 失败时直接返回，**不删除本次已用 `O_CREATE|O_EXCL` 创建的副本**；`Write`/`Delete` 的 `os.MkdirAll(dir)` 创建的本次备份目录也不会回收。磁盘写满时每次失败都留下「目录 + 0 字节/半截文件」，而该备份没有账本记录、`purge_op` 不会引用 → 永久垃圾并干扰人工恢复判断。

### 1.2 修法（`internal/core/filewrite/filewrite.go`）

1. **副本自清理**：`copyFile` 增加统一 `cleanup(cause)`，`copyStream`/`Sync`/`Chmod`/`Close` 任一失败时：
   - `out.Close()` → `os.Remove(target)`（`O_EXCL` 保证 target 本次才创建，不会碰到既有备份）；
   - 错误用 `%w` 保留原始原因，并追加清理结论（如「已删除本次半成品副本」）；清理本身失败时把清理错误也带出，不静默吞掉。
2. **目录链精确回收**：新增 `makeBackupDir` 记录**本次真正新建**的目录（由深到浅），失败时 `removeCreatedDirs` 只删仍为空的目录：
   - 非空目录一律保留（插件目录下可能有并发写入的其它备份）；
   - 不递归删除，绝不清 `copyRoot` 下既有内容；
   - `Write` 与 `Delete` 的「建目录失败」与「copyFile 失败」两条路径都接同一套清理。
3. **错误口径**：保留原文 + 追加清理说明，例如真跑原文：
   `备份原文件失败（已中止）：write .../backups/ssh-guard/.../kore-realfault.conf: copy_file_range: no space left on device（已删除本次半成品副本）`
4. **同类缺陷一并修**：`delete.go` 的删前备份是同一 `MkdirAll + copyFile` 结构，同样接入 `makeBackupDir`/`removeCreatedDirs`（P8 口径：一类问题一起收口，不止修眼前一个点）。

### 1.3 单测（默认 `go test` 即跑）

新增 `internal/core/filewrite/orphan_test.go`：

| 用例 | 注入方式 | 断言 |
| --- | --- | --- |
| `TestCopyFileFailureRemovesPartialCopy` | 替换 `copyStream`：先写半截再返回 ENOSPC | 错误含 errno 原文与「已删除本次半成品副本」；target 不存在 |
| `TestWriteBackupFailureLeavesNoOrphanAndKeepsTarget` | 同上，走完整 `Write` 备份路径 | 目标字节不变；`.kore-write-*` 0 残留；备份树 = 预置的既有备份（目录/文件逐项比对）；恢复生产 `copyStream` 后重试成功且新备份为失败前原文 |
| `TestDeleteBackupFailureLeavesTargetAndNoOrphan` | 同上，走 `Delete` 删前备份 | 错误码 `E_BACKUP_FAILED` + errno 原文；目标仍在且内容不变；`copyRoot` 不留空目录/孤儿 |

`copyStream` 是唯一新增测试注入点（生产恒为 `io.Copy`），注释写明「只在同包测试替换」，避免为可测性改掉生产调用形状。

## 2. 门控选择与理由

**选择：环境变量 `KORE_REAL_FAULT=1`，不用 build tag `integration`。**

1. 仓内既有真实环境用例（`internal/core/privilege/rootaction_e2e_test.go` 等）都用运行时 `t.Skip` 门控，env 门控与仓内惯例一致；
2. env 门控下默认 `go test` **仍编译**该文件并打印 skip 原文，集成测试不会「隐身」到编译错误都没人发现；build tag 会把文件排除在默认编译之外，`go vet`/跨平台类型检查也覆盖不到；
3. 真跑入口收敛为 `make test-real-faults`，不会混进 `make test` / `make check`；
4. ENOSPC 断言体通过 `unshare -Ur -m` 重入测试二进制（挂 tmpfs 需要 CAP_SYS_ADMIN），父进程只做门控、探测与输出转发；cgroup 用例直接驱动真实 `kored`。环境不可用时 `t.Skipf` 打印**原文**（命令、错误、输出），不伪绿。

## 3. 真跑结果（本地，一次真跑）

### 3.1 命令与退出码

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `go build ./...` | 0 | 全仓构建通过 |
| `go test -count=1 ./internal/core/filewrite/...` | 0 | 单元测试全 PASS；3 个真故障用例 SKIP（原因见 §3.2） |
| `go test -race -count=1 ./internal/core/filewrite/` | 0 | 无 DATA RACE |
| `make test-real-faults` | 0 | ENOSPC 2 子用例 + cgroup 用例全 PASS（原文见 §3.3） |
| `make docs-check` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；WARN 为既有 11 份 docs 行数越界（不阻断，非本卡引入） |

### 3.2 默认 skip 原文（未设门控）

```text
=== RUN   TestRealFaultENOSPC
    realfault_integration_test.go:70: 跳过真实故障集成测试：未设置 KORE_REAL_FAULT=1（默认 go test 只跑单元测试；真实 ENOSPC 需 unshare/tmpfs，cgroup 需 systemd --user；用 make test-real-faults 显式开启）
--- SKIP: TestRealFaultENOSPC (0.00s)
=== RUN   TestRealFaultENOSPCInNamespace
    realfault_integration_test.go:106: 外层门控：本用例只在 unshare -Ur -m 子进程中执行
--- SKIP: TestRealFaultENOSPCInNamespace (0.00s)
=== RUN   TestRealFaultCgroupPluginCrash
    realfault_integration_test.go:390: 跳过真实故障集成测试：未设置 KORE_REAL_FAULT=1（默认 go test 只跑单元测试；真实 ENOSPC 需 unshare/tmpfs，cgroup 需 systemd --user；用 make test-real-faults 显式开启）
--- SKIP: TestRealFaultCgroupPluginCrash (0.00s)
```

### 3.3 门控真跑原文（`make test-real-faults`，exit 0）

```text
[RUN ] test-real-faults: KORE_REAL_FAULT=1 go test -count=1 -v -timeout 300s -run '^TestRealFault' ./internal/core/filewrite/
=== RUN   TestRealFaultENOSPC
    realfault_integration_test.go:93: 内层 unshare ENOSPC 用例输出：
        === RUN   TestRealFaultENOSPCInNamespace
        === RUN   TestRealFaultENOSPCInNamespace/备份复制ENOSPC
            realfault_integration_test.go:111: tmpfs 填充完成：可用 106496 字节（目标 ≤106496）
            realfault_integration_test.go:111: PASS 备份复制 ENOSPC：err="备份原文件失败（已中止）：write .../backups/ssh-guard/20261130T195433Z-584934862-1/kore-realfault.conf: copy_file_range: no space left on device（已删除本次半成品副本）"；目标 sha 不变、无临时文件、无孤儿备份、释放后可恢复
        === RUN   TestRealFaultENOSPCInNamespace/原子写ENOSPC
            realfault_integration_test.go:116: tmpfs 填充完成：可用 57344 字节（目标 ≤57344）
            realfault_integration_test.go:116: PASS 原子写 ENOSPC：err="原子写失败：write .../direct.d/.kore-write-1756871532: no space left on device"；目标未出现、无 .kore-write-* 残留、无孤儿备份、释放后可恢复
        --- PASS: TestRealFaultENOSPCInNamespace (0.12s)
--- PASS: TestRealFaultENOSPC (0.13s)
=== RUN   TestRealFaultCgroupPluginCrash
    realfault_integration_test.go:492: cgroup 限额生效：unit=kore-realfault-226179-937774920.scope memory.max=67108864
    realfault_integration_test.go:523: 插件崩溃可读错误：HTTP 502 code=E_UPSTREAM message="插件 echo 连接已断开"
    realfault_integration_test.go:558: PASS 插件崩溃可读 + 退避重启：crash→ready=1.012967264s restarts=1 crashes=1
--- PASS: TestRealFaultCgroupPluginCrash (2.52s)
PASS
ok  	github.com/pengtang1024/kore/internal/core/filewrite	2.653s
[OK] test-real-faults 通过（真实用例 PASS；环境缺失项以 SKIP 原文出现，不影响默认门禁）
```

### 3.4 真故障套件覆盖的断言

| 场景 | 断言 |
| --- | --- |
| ENOSPC：备份复制 | `E_BACKUP_FAILED` + `no space left on device`；失败阶段确为「备份原文件失败」；目标 sha 前后一致；`.kore-write-*` 0；孤儿备份 0；释放空间后写成功、新备份为失败前原文 |
| ENOSPC：原子写 | `E_IO` + `no space left on device`；目标文件不出现；`.kore-write-*` 0；备份根目录 0 残留；释放空间后写成功 |
| cgroup：限额 | kored 的 `ControlGroup` 必须属于本次 transient scope；`/sys/fs/cgroup<cg>/memory.max == 67108864` |
| cgroup：崩溃可读 | `POST /api/v1/invoke/echo/crash` → HTTP 502 + JSON `E_UPSTREAM` + 非空可读 message（原文「插件 echo 连接已断开」） |
| cgroup：退避重启 | 观察到 `failed` 后回到 `ready`；耗时 `1.012967264s`（ADR-0071 首次退避 1s，断言窗口 0.7–15s）；`restarts=1`、`crashes=1` |

隔离口径（G-29）：kored 的 config/state/run/log、插件包、kored 二进制全部在 `t.TempDir()`；主实例 8787、`.kore-local*`、`bin/kored` 均未读写；scope 清理按 cgroup 杀全部成员并 `systemctl --user reset-failed`。

## 4. E_INTERNAL 口径说明（诚实边界）

任务口径写的是「E_INTERNAL/errno 文本」。本套件在 **filewrite 原语层**断言 `E_BACKUP_FAILED` / `E_IO` + 底层 errno 文本 `no space left on device`；HTTP 层 `E_INTERNAL` 映射由源码与既有实测交叉证明：

- `internal/core/privilege/filewrite.go:199-207`：`fileWriteProtocolError` 对路径/大小/内容类校验错误之外的 `filewrite.Error` **统一走 default → `pluginapi.E_INTERNAL`**，消息前缀「受控写失败：」+ 原 message（errno 文本随 message 透出）；
- 既有 `.agents/verify/b1-real-faults.md` §2.2 E4 已实测 HTTP 500 `E_INTERNAL` + `no space left on device`（同一失败路径）。

本轮未再起 kored 走 HTTP 受控写复测：该路径依赖真实 site 插件/root 形态的写入口，超出本卡写域；不把原语层证据包装成新的 HTTP 层实测。

## 5. 残余风险与未覆盖

1. **真实 HTTP 受控写未在 ENOSPC 用例中重跑**：见 §4；映射链由源码 + b1 实测证据覆盖，属于交叉证据而非本套件直接实测。
2. **崩溃插件来源**：cgroup 用例在测试运行时读取仓内 `cmd/kored/testdata/echoplugin/main.go`，注入 `crash`（`os.Exit(7)`）后构建安装，语义与产品 `echo.crash` 一致，但不是产品 echo 插件；产品插件路径由 b1 报告覆盖。
3. **环境依赖**：ENOSPC 需 `unshare -Ur -m` + `mount/umount/stat`；cgroup 需 `systemd-run --user --scope` 且 `memory.max` 可写。缺失时用例 SKIP 并打印原文（不伪绿），因此 `make test-real-faults` 在受限 CI 上可能「全 skip 但 exit 0」——判定真跑必须看 `-v` 输出中的 PASS 行。
4. **测试注入点**：`copyStream` 为同包测试替换点；当前包内无 `t.Parallel`，race 实测通过。若未来有并行测试改它，需要改为显式依赖注入。
5. **并发工作区**：本轮期间共享工作树存在他人未提交的 `internal/core/httpapi/*` 与 `docs/CORE.md` 改动；本卡未触碰、未提交这些文件，提交均按精确路径。
6. **`Delete` 路径**：同缺陷一并修复并由单测覆盖，但任务卡只点名 `copyFile`/写路径；若验收只认写路径，Delete 修复属额外收口（不影响写路径行为）。

## 6. 一句话结论

**孤儿备份已闭环、真实 ENOSPC 与 64M cgroup 崩溃退避均已真跑 PASS（exit 0）**；env 门控让默认 `go test` 仍能打印 skip 原因，修复+套件分别落在 `c98f425` / `f16835a`，第 3 笔 docs 提交仅用于记录这两个 sha（禁 amend）。
