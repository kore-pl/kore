# echo 边界用例修复验收：TestBoundaryConcurrentInstances（task-10）

- 仓库：`kore-plugin-echo`（独立 git 仓库）｜任务卡：task-10｜角色：implementer + RCA
- 环境：`go1.26.8 linux/amd64`｜隔离构建：`GOWORK=off GOCACHE=<workspace>/.verify-gocache-echo GOTMPDIR=/tmp/gotmp-echo`
- 提交：`kore-plugin-echo` `4789e238fefc083189ca2c470f368117f63f7ae7`；本报告首版提交 `22a431a`（kore 仓）
- 结论：**测试侧环境假设错误**（非插件缺陷、非数据竞争）。已在 `tests/boundary/` 修复，未改实现、未 bump 版本、未重打 dist。

## 1. 失败原文（修复前，确定性复现）

复现命令（parity 报告点名的隔离 GOTMPDIR 位置，目录先 `mkdir -p`）：

```bash
cd kore-plugin-echo
export GOWORK=off GOCACHE=<workspace>/.verify-gocache-echo
GOTMPDIR=<workspace>/.tmp-gotmp go test ./tests/boundary/ -count=1 -v
```

输出（**EXIT=1**，`--- FAIL` 原文摘录）：

```text
--- FAIL: TestBoundaryConcurrentInstances (0.00s)
    --- FAIL: TestBoundaryConcurrentInstances/instance-0 (0.00s)
        boundary_test.go:166: 监听 UDS 失败: listen unix /home/pt/Work/GolandProjects/kore-pl/.tmp-gotmp/TestBoundaryConcurrentInstancesinstance-07683874/001/kernel.sock: bind: invalid argument
    --- FAIL: TestBoundaryConcurrentInstances/instance-7 (0.01s)
        boundary_test.go:166: 监听 UDS 失败: listen unix .../TestBoundaryConcurrentInstancesinstance-71522679546/001/kernel.sock: bind: invalid argument
    ...（8 个子测试同一错误）
--- FAIL: TestBoundaryConcurrentCallsSameSession (0.00s)
    boundary_test.go:236: 监听 UDS 失败: listen unix .../TestBoundaryConcurrentCallsSameSession1810848486/001/kernel.sock: bind: invalid argument
FAIL
FAIL	github.com/pengtang1024/kore-plugin-echo/tests/boundary	0.171s
```

复现次数：同一命令 **3/3 全失败**（EXIT=1）；失败点全部在建 UDS 监听，插件进程尚未启动。

## 2. 根因（证据链）

**`t.TempDir()` 在 Go 1.26 会落到 `$GOTMPDIR` 下，导致被测 UDS 路径越过 Linux `sun_path` 108 字节上限。**

| 证据 | 内容 |
| --- | --- |
| Go 运行时源码 | `/usr/lib/go-1.26/src/testing/testing.go:1460`：`c.tempDir = os.MkdirTemp(os.Getenv("GOTMPDIR"), pattern)`——`t.TempDir()` **优先用 GOTMPDIR**，且目录名取测试全名（子测试名拼接、截断 64 字节）。原 `newKernel` 用 `filepath.Join(t.TempDir(), "kernel.sock")`，路径长度随测试名/GOTMPDIR 漂移。 |
| 路径实测 | 失败路径 **115 字节**：`/home/pt/Work/GolandProjects/kore-pl/.tmp-gotmp/TestBoundaryConcurrentInstancesinstance-02451512857/001/kernel.sock`；同文件里 `TestBoundaryPermissionDenied` 路径 **102 字节** → PASS。这就是「为什么只有并发用例挂」：子测试名最长，恰好跨过 108。 |
| 内核上限实测 | `bind()` 107 字节 OK / 108 字节 `AF_UNIX path too long`（Go 包装为 `bind: invalid argument` = EINVAL），证明是 OS 限制而非插件协议问题。 |
| 非竞态 | 修复前在短 GOTMPDIR（`/tmp/gotmp-echo`）下 `-count=200` 全 PASS，`-race -count=10` 全 PASS、零 `WARNING: DATA RACE`；长 GOTMPDIR 下 3/3 稳定失败 → 环境依赖的确定性失败，不是偶发竞态。 |
| 非实现缺陷 | 失败发生在 fake kernel `net.Listen("unix", socket)`，早于 `startEcho()`：插件二进制没有启动，`main.go`/`serve.go`/`dispatch` 未参与。 |
| 与 parity 报告对齐 | parity 报告（`parity-docs-drift.md` §4）点名 echo 失败用例为 `TestBoundaryConcurrentInstances`，其创建的隔离目录正是 `<workspace>/.tmp-gotmp`；本报告用同一 GOTMPDIR 位置复现。 |

## 3. 修复（仅 `tests/boundary/boundary_test.go`，+39 / −3）

1. **新增 `newSocketPath(t)`**：socket 目录改用 `os.MkdirTemp("", "ek-sock-")`（走 `os.TempDir()`，只看 `TMPDIR`、不受 `GOTMPDIR` 影响）→ 路径 ~29 字节；`t.Cleanup` 负责删除；若仍 ≥108 字节则 `t.Fatalf` 给出「路径 N 字节 ≥ sun_path 上限 108」的可诊断错误，不再伪装成 `bind: invalid argument`。`newKernel` 改用该 helper，**全部 5 个边界用例同时受益**（同类隐患一并消除）。
2. **并发不变量加强**（不降低覆盖）：8 个真实进程仍并行握手 + `echo.ping`；新增响应 `id`/`req_id` 必须回显本会话请求的断言（串包即失败），原有 `{"pong":true}` 与 `kore.shutdown` 退出码 0 断言保留。
3. **顺带修真实泄漏**：`TestMain` 里 `os.Exit(m.Run())` 会跳过 `defer os.RemoveAll(dir)`，每次跑门禁在 `/tmp` 漏一个 ~4.6 MiB 探针二进制目录（实测清理前积压 19 个 / ~87 MiB）。改为 `code := m.Run(); os.RemoveAll(dir); os.Exit(code)`；修复后单跑一次目录数 19 → 19（不再增长）。

## 4. 验证（修复后，全部在本机实跑）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `GOTMPDIR=/tmp/gotmp-echo go test ./tests/boundary/ -count=1 -v`（任务卡复现命令） | **0** | 5 个用例 + 8 个并发子测试全 PASS |
| `GOTMPDIR=/tmp/gotmp-echo go test -count=1 ./...`（验收命令） | **0** | `ok` 根包 / `tests/boundary` / `tests/fault` 三包全绿 |
| `GOTMPDIR=<workspace>/.tmp-gotmp go test ./tests/boundary/ -count=1`（曾失败环境回归） | **0** | 3/3 次 PASS（修复前 3/3 FAIL） |
| `GOTMPDIR=<超长隔离路径> go test ./tests/boundary/ -count=1` | **0** | 5 用例全 PASS |
| `go test -race ./tests/boundary/ -count=10` | **0** | 零 DATA RACE |
| `GOCACHE=<iso> GOTMPDIR=/tmp/gotmp-echo make check` | **0** | gofmt clean / vet / test / race 四段全过 |
| `git status --short`（echo 仓） | — | 仅 `tests/boundary/boundary_test.go` 已提交；`?? zeroparam_test.go` 为开工前既存未跟踪文件（见 §6） |

## 5. 版本与发布处理（为什么只改 tests 不 bump）

- `Makefile` 的 `dist` 只打包 `info.json` + `bin/echo` + `SHA256SUMS`；`tar -tzf dist/echo-0.1.7.tar.gz` 实测成员即这 3 项，**`tests/` 不进包** ⇒ dist sha 不变。
- 未改实现、未改 `info.json`/`manifest.json`/`CHANGELOG.md`，无 `make dist` 需求；若为此 bump 会凭空产生一个与产品无关的版本与发布链。
- 依据 kore `AGENTS.md` §3「同 `id@version` 只允许一个 sha，任何改变 dist sha 的改动必须 bump」——本次不改变 dist sha，故不 bump。

## 6. 诚实边界与遗留

1. **parity 原始日志未落盘**，无法逐字引用其失败文本；本报告依据 parity 报告点名的同一 GOTMPDIR 位置（`<workspace>/.tmp-gotmp`）做确定性复现，失败用例名与报告一致（另发现 `TestBoundaryConcurrentCallsSameSession` 同因失败——两者 socket 路径 115/112 字节，均 >108；parity 报告只列了第一条，推测为 failfast/代表项）。若 parity 当时另有环境差异，结论应以新证据修正。
2. **同类隐患仍在 `tests/fault`（本卡写域外，未改）**：`GOTMPDIR=<workspace>/.tmp-gotmp go test -count=1 ./...` 下 `tests/fault` 的 `TestFaultMethodPanicProcessSurvives` 因同一根因失败（`fault_test.go:289`，路径 `.../TestFaultMethodPanicProcessSurvives2302025573/001/kernel.sock`，112 字节）。建议单开卡把 `newSocketPath` 同款 helper 落到 `tests/fault`；本卡按写域（`tests/boundary/**`）未越界修改。任务卡指定隔离环境（`GOTMPDIR=/tmp/gotmp-echo`）与无隔离普通环境下 `./...` 均 exit 0，不阻塞本卡验收。
3. **`zeroparam_test.go`** 是开工时（`git status` 首条记录，16:20）即存在的未跟踪文件，属 G-33 A1 另一轨道工作，本卡未改、未提交、未删除。
4. 未跑 kore 仓 21 段全量 `make check`（跨仓门禁不在本卡写域）；本卡只对 echo 仓跑 `make check`（四段全过）。
5. 未 push / 未 amend / 未 `git add .`；两仓均按精确路径提交。

## 7. 一句话结论

`TestBoundaryConcurrentInstances` 的「真失败」根因是**测试用 `t.TempDir()` 建 UDS，而 Go 1.26 让 `t.TempDir()` 继承长 `GOTMPDIR`，子测试 socket 路径越界 108 字节被内核 EINVAL 拒绝**；改用不受 `GOTMPDIR` 影响的短 socket 目录并加长度诊断后，曾失败环境 3/3 转绿、`-race` 与 `./...` 全绿，插件实现零改动。
