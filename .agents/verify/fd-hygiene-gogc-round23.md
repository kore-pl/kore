# fd hygiene 启动崩溃修复 · 验收报告（GOGC / GOMEMLIMIT）

- 日期：2026-12-10（Asia/Shanghai）
- 角色：implementer 子 agent `fd-hygiene-fix`（不兼任 verifier）
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`，内核仓 `kore/`
- 代码基线：`kore` HEAD `53e34a5`（未改动的 `bin/kored` sha256 `b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88`）
- 写域：`kore/cmd/kored/fd_hygiene_linux.go`、`kore/cmd/kored/fd_hygiene_test.go`、本报告
- 前提证据：`kore/.agents/verify/v10-mem-ab-round23c.md`（verifier `v10-mem-ab2` 的第 23c 轮报告）
- 约束：未改 `info.json` / 版本 / 索引；未碰 8787 运行态；未跑 `KORE_REAL_FAULT`；未打印任何凭据

## 0. 结论

1. **缺陷已复现**：改前 `GOGC=30` 8 次尝试仅 1 次成功，`GOMEMLIMIT=8MiB` 5 次全失败，原文为 `runtime: epollwait on fd 3 failed with 9` / `fatal error: runtime: netpoll failed`。
2. **根因确认**：`closeInheritedFDs` 无条件关闭 fd≥3，把 Go runtime 在 main 之前创建、带 `FD_CLOEXEC` 的 netpoll epoll fd 一并关掉。strace 直接抓到 `epoll_create1(EPOLL_CLOEXEC) = 3` 之后 `close(3) = 0`。
3. **修复**：只关闭 fd≥3 且**没有 `FD_CLOEXEC`** 的 fd。execve 会关闭所有带 `FD_CLOEXEC` 的 fd，因此 main 时刻仍存在的继承 fd 必然没有该标志，而 runtime 自建的 fd 一律带该标志。
4. **修复后 20/20 启动成功**：`GOGC=30` 10/10、`GOMEMLIMIT=8MiB` 10/10（均 healthz=200）。
5. **门禁全绿**：`go vet ./cmd/kored/` 退出 0；`go test -count=1 ./cmd/kored/` 退出 0（12.003s）；`make build`（BIN 重定向到 .tmp）退出 0。
6. **未替换运行态 `bin/kored`**：其 sha256 改前改后一致（`b2365f42…`），主实例 8787 未受影响。

## 1. 改前复现

隔离实例：独立 `--config`，state/log/run/index 全在 `kore/.tmp/fd-hygiene-round23/`，端口 18980/18981，一次性脚本用完即删。被测二进制是改前的 `bin/kored`（sha256 `b2365f42…`）。

```
$ cd kore && .tmp/fd-hygiene-round23/repro.sh gogc30 8 18980      # 改前 bin/kored
attempt 1: FAIL
    runtime: epollwait on fd 3 failed with 9
    fatal error: runtime: netpoll failed
...
attempt 4: OK healthz=200
...
SUMMARY mode=gogc30 ok=1 fail=7

$ .tmp/fd-hygiene-round23/repro.sh ml8 5 18981                   # 改前 bin/kored
attempt 1: FAIL
    runtime: epollwait on fd 3 failed with 9
    fatal error: runtime: netpoll failed
...
SUMMARY mode=ml8 ok=0 fail=5
```

退出码均为 0（脚本本身只汇总，不把实例失败当脚本失败）。与第 23c 轮报告的 3/23、0/27 同一签名。

### 1.1 strace 直证（改前）

```
$ timeout 5 strace -f -qq -e trace=epoll_create1,epoll_ctl,epoll_wait,fcntl,close \
    -o .tmp/fd-hygiene-round23/strace-1.log \
    env -i PATH=… HOME=… LANG=C.UTF-8 GOGC=30 ./bin/kored serve --config <隔离配置>
attempt 1 exit=2
```

日志关键序列（行号:线程号 调用）：

```
60:16    epoll_create1(EPOLL_CLOEXEC)      = 3
61:16    epoll_ctl(3, EPOLL_CTL_ADD, 4, …) = 0
102:6    close(3)                          = 0
```

即：runtime 用 `EPOLL_CLOEXEC` 原子创建 epoll（fd 3），随后被 fd 卫生循环关闭。之后 runtime 再 wait 该 fd 即 EBADF，与复现的 fatal 原文对应（fatal 发生在 `serve_limits.go` 的 `runtime.GOMAXPROCS(8)` → `startTheWorld`）。

### 1.2 CLOEXEC 判据的事实依据

- Go 1.26 runtime 源码：`/usr/lib/go-1.26/src/runtime/netpoll_epoll.go:23` → `epollcreate1(epfd, linux.EPOLL_CLOEXEC)`。
- main 时刻探针（`GOGC=30`）：父进程继承来的 fd（app.asar、Chromium shm、leveldb、D-Bus、以及 **anon_inode:[eventpoll]** 等）的 `F_GETFD` 全部为 `0x0`（无 CLOEXEC）。
- 这同时说明：按 fd 类型（如只跳过 `anon_inode:[eventpoll]`）做白名单是错的——父进程继承的 fd 里也有 eventpoll，会被误当 runtime fd 保留；而 runtime 还有 eventfd、管道等其它 fd。CLOEXEC 区分的是「谁创建的」，不是「fd 指向什么」。

## 2. 修复

### 2.1 判据

`closeInheritedFDs` 对每个 fd≥3：

1. `fcntl(fd, F_GETFD)` 读标志；
2. 带 `FD_CLOEXEC` → 跳过（runtime 自建 fd；execve 语义下不可能是继承来的）；
3. 不带 `FD_CLOEXEC` → 照旧 `close` 并计数；
4. `fcntl` 失败（fd 已关闭等）→ 按「未设置」处理，close 返回 EBADF 时不计入。

0/1/2 继续无条件保留。注释已删掉被证伪的「netpoll 在首次网络 I/O 才创建」，改为记录 CLOEXEC 判据、理由与本次崩溃教训。

### 2.2 采纳的替代方案对比

| 方案 | 结论 | 依据 |
| --- | --- | --- |
| 无条件关闭全部 fd≥3（原实现） | **已证伪** | 极小 GOGC/memlimit 下 runtime 在 main 前建 epoll，关掉后 fatal |
| 只跳过 `anon_inode:[eventpoll]` | **不采纳** | 继承 fd 里也有 eventpoll（探针实测）；且漏掉 eventfd/管道等 runtime fd |
| 只跳过 fd 3 | **不采纳** | 脆弱：fd 号随继承表变化，且 runtime 可能用其它 fd 号 |
| **只关闭无 `FD_CLOEXEC` 的 fd** | **采纳** | execve 关闭 CLOEXEC fd 是内核语义；继承 fd 必无该标志，runtime fd 必有 |

### 2.3 diff 摘要

```
$ cd kore && git diff --stat -- cmd/kored/fd_hygiene_linux.go cmd/kored/fd_hygiene_test.go
 cmd/kored/fd_hygiene_linux.go |  39 ++++++--
 cmd/kored/fd_hygiene_test.go  | 217 +++++++++++++++++++++++++++++++++++++-----
 2 files changed, 227 insertions(+), 29 deletions(-)
```

- `fd_hygiene_linux.go`：新增 `hasCloseOnExec(fd int) bool`（`syscall.Syscall(SYS_FCNTL, F_GETFD)`）；关闭循环增加 CLOEXEC 跳过；重写注释。
- `fd_hygiene_test.go`：加 `//go:build linux`；单测 helper 区分「继承 fd（清掉 CLOEXEC）」与「runtime 类 fd（保留 CLOEXEC）」；新增集成回归 `TestServeStartupUnderAggressiveGC`（子进程起真实 kored serve，GOGC=30 与 GOMEMLIMIT=8MiB 各一次，断言 healthz=200）。
- 未改 `main.go`、`fd_hygiene_stub.go`、`fd_hygiene_racetag*.go`、`info.json`、版本、索引。

## 3. 单元测试（三类判据）

```
$ cd kore && GOCACHE=$PWD/.tmp/gocache-deps-container go test -count=1 -timeout 120s \
    -run 'TestCloseInheritedFDsSubprocess|TestServeStartupUnderAggressiveGC' -v ./cmd/kored/
=== RUN   TestCloseInheritedFDsSubprocess
    fd_hygiene_test.go:48: helper 输出:
        STDOUT_OK
        FD_HYGIENE_OK before=84 closed=77 after=7
        PASS
--- PASS: TestCloseInheritedFDsSubprocess (0.01s)
=== RUN   TestServeStartupUnderAggressiveGC
=== RUN   TestServeStartupUnderAggressiveGC/GOGC=30
=== RUN   TestServeStartupUnderAggressiveGC/GOMEMLIMIT=8MiB
--- PASS: TestServeStartupUnderAggressiveGC (0.87s)
    --- PASS: TestServeStartupUnderAggressiveGC/GOGC=30 (0.10s)
    --- PASS: TestServeStartupUnderAggressiveGC/GOMEMLIMIT=8MiB (0.10s)
PASS
ok  github.com/pengtang1024/kore/cmd/kored  0.882s
```

helper 断言逐项（任一失败即 `os.Exit(1)`）：

| 判据 | 断言 | 结果 |
| --- | --- | --- |
| 继承 fd（无 CLOEXEC）仍被关闭 | 3 个 fd 清掉 CLOEXEC 后 `F_GETFD` 必须返回 `EBADF`；`closed >= 3`；`after <= before-3` | PASS（closed=77，after=7） |
| 带 CLOEXEC 的 fd（模拟 runtime）不被关闭 | `F_GETFD` 成功且 `flags & FD_CLOEXEC != 0` | PASS |
| 0/1/2 不动 | 三个 fd `F_GETFD` 成功 + stdout 可写 | PASS |
| 幂等 | 第二次调用 `closedAgain == 0` 且 fd 数不变 | PASS |
| netpoll 未被误伤 | `net.Listen("tcp","127.0.0.1:0")` 成功 | PASS |

`-race` 下按现有 skip 机制跳过（`fd_hygiene_racetag_race.go`）：

```
$ GOCACHE=… go test -race -count=1 -timeout 120s \
    -run 'TestCloseInheritedFDsSubprocess|TestServeStartupUnderAggressiveGC' ./cmd/kored/
--- SKIP: TestCloseInheritedFDsSubprocess
--- SKIP: TestServeStartupUnderAggressiveGC
PASS
ok  github.com/pengtang1024/kore/cmd/kored  1.034s
（go test exit=0）
```

## 4. 集成回归（子进程真实 serve）

`TestServeStartupUnderAggressiveGC`：用当前源码 `go build` 出临时 kored（不碰 `bin/kored`），每档在独立临时目录 + 随机空闲端口上启动 `kored serve --config …`，轮询 `http://127.0.0.1:<port>/-/healthz` 至多 5s，断言 200；用例结束 SIGTERM 回收。配置 `auth.initialized: false`，不生成、不打印任何口令。

结果见 §3：两档各 0.10s，整体 0.87s（远低于 10s 上限），退出 0。

## 5. 修复后启动实测（20/20）

修复版二进制：`.tmp/fd-hygiene-round23/kored-fixed`，sha256 `adc27a65746c98d170a9662c7fa3992b054b8744fc863f2310a4ae32fe33bd5d`（`go build -trimpath -buildvcs=false -ldflags='-s -w'`）。

```
$ KORED_BIN=$PWD/.tmp/fd-hygiene-round23/kored-fixed .tmp/fd-hygiene-round23/repro.sh gogc30 10 18980
attempt 1..10: OK healthz=200
SUMMARY mode=gogc30 ok=10 fail=0

$ KORED_BIN=$PWD/.tmp/fd-hygiene-round23/kored-fixed .tmp/fd-hygiene-round23/repro.sh ml8 10 18981
attempt 1..10: OK healthz=200
SUMMARY mode=ml8 ok=10 fail=0
```

| 配置 | 改前 | 改后 |
| --- | --- | --- |
| `GOGC=30` | 1/8 | **10/10** |
| `GOMEMLIMIT=8MiB` | 0/5 | **10/10** |

## 6. 门禁与构建

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `GOCACHE=$PWD/.tmp/gocache-deps-container go vet ./cmd/kored/` | **0** | 无输出 |
| `GOCACHE=$PWD/.tmp/gocache-deps-container go test -count=1 -timeout 200s ./cmd/kored/` | **0** | `ok github.com/pengtang1024/kore/cmd/kored 12.003s` |
| `GOCACHE=… make -o web-dist build BIN=./.tmp/fd-hygiene-round23/kored-make` | **0** | `[OK] 构建完成: ./.tmp/fd-hygiene-round23/kored-make` |

构建产物 sha256：

```
c2b8d2a8f128ff97c34d46c745ff9a37cc9d594b5c29a56082001d1bbfda4ea0  .tmp/fd-hygiene-round23/kored-make
```

- **是否替换 `bin/kored`：没有。** 改前 sha256 `b2365f42…`，构建后 `sha256sum -c` 仍 `OK`。`bin/kored` 是 8787 主实例的运行态资产（G-29），且本任务写域不含它。
- 用 `-o web-dist` 的原因：`make build` 依赖 `web-dist`，而当前 `web/i18n/*.js` 比 `web/dist/*` 新，直接跑会写 `web/dist`（写域之外）。`-o web-dist` 只跳过该前置，`build` recipe 原样执行（`BIN` 也重定向到 .tmp）。

## 7. 未验证 / 限制

- 未在 `-race` 构建下执行 fd 卫生与集成用例（按既有 skip 机制跳过；race runtime 的 netpoll 与子进程 fd 清理不适用）。
- 未跑全仓长门禁（`make check` / `make race-full`），按要求只跑 `./cmd/kored/`。
- 未跑 `KORE_REAL_FAULT`。
- `cmd/kored/main.go:31-38` 的注释仍写着「早于任何 Go netpoll …」，前提同样已过时；它在本次写域之外，未修改，建议后续顺手更正。
- 修复判据依赖内核 execve 的 CLOEXEC 语义与 Go runtime「自建 fd 均 CLOEXEC」的约定；本次已在 Linux/amd64（内核 7.0.0-44-generic、Go 1.26.8）实测，其它平台由 `fd_hygiene_stub.go` 保持无操作。

## 8. 清理

- 一次性脚本 / 探针在收尾时删除（`.tmp/fd-hygiene-round23/`）。
- 未残留 kored 进程；隔离端口用后即释放（脚本等待端口释放）。
- 8787 主实例：`bin/kored` sha 未变，未改配置 / state，未重启。
