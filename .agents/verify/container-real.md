# task-138 验收报告：container 故障转真（真实 daemon 不可达 / 真实容器停机 / 真实 SIGKILL）

> 执行 agent：`[agent:container-real]` · 日期：2026-12-01 · 类型：真实故障注入测试 + 门控 + 验收
> 写域：`kore-plugin-container/tests/fault/**`（4 个新文件 + 1 处包注释）、`kore/.agents/verify/container-real.md`（本报告）
> 依据：task-138、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1/§1.3/§7、`scripts/fault-synthetic-pending.txt` 第 22 行 container 条目、兄弟仓既有真跑范式（`db-postgres` / `redis` / `backup` 的 `real_*_test.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未 push / 未 amend / 未 `git add .`；未改生产代码与既有注入用例

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 真 daemon 不可达 | ✅ 真实注入 | 错误 TCP 与陈旧 unix socket → `E_UNSUPPORTED` + `detail.reason=docker_missing`；缺失 socket → 结构化 `E_UPSTREAM`（§1.1、§7 R1） |
| 真容器停机 | ✅ 真实注入 | alpine `sleep 30` 外部 `docker stop` → `health=exited/running=false`、`stats.pids=0`；插件 `start` 恢复、`stop` 再停（§1.2） |
| 真 kill | ✅ 真实 SIGKILL | docker CLI 替身自 `kill -9` → `E_UPSTREAM`「docker 命令失败：signal: killed」，结果体为空（§1.3） |
| ENOSPC | ⚠️ 未转真（执行面不可行） | `internal/containerop` 无落盘路径；daemon 数据目录不归插件子进程；保留既有 disk 映射用例（§1.4） |
| 默认门控 | ✅ skip + exit 0 | `-v` 下三条 `[SKIP] ... KORE_REAL_FAULT=""` 原文见 §2；非 `-v` 时 Go 抑制通过包输出（§7 R4） |
| 真跑 | ✅ exit 0 | `KORE_REAL_FAULT=1 ... go test -count=1 ./tests/fault/...` = 0；`-count=2` 亦 0（§4） |
| 全量门禁 | ✅ exit 0 | `go test ./...` = 0、`go vet ./...` = 0、`make check` = 0（含 race）（§4） |
| 提交 | `31e1b18`（`31e1b185187a7a708c61c973a263a3f9a0491024`） | 5 files / +510 −3，全部在 `tests/fault/`；未 push（§6） |
| 建议 pending 行 | 仍保留 container 行，理由按真实面更新 | §5（**未改文件**） |

**一句话结论**：container 插件第一次在真实 docker 边界上取证——错误 `DOCKER_HOST` 的 daemon 不可达、alpine 容器真实停机、docker CLI 子进程真实 SIGKILL 三条均由 `KORE_REAL_FAULT=1` 门控并真跑 exit 0；ENOSPC 在容器执行面无插件自有落盘点、不伪造真跑，残留合成与一条生产 classify 文案缺口如实登记。

## 1. 真伪矩阵

新增文件（全部 `//go:build linux`）：

| 文件 | 作用 |
| --- | --- |
| `tests/fault/real_fault_helper_test.go` | 门控、skip 打印、真实 docker/容器小工具 |
| `tests/fault/real_daemon_test.go` | 真实 daemon 不可达（TCP / 陈旧 socket / 缺失 socket） |
| `tests/fault/real_container_test.go` | alpine 真实停机、health/stats 停机态、start/stop 真实往返 |
| `tests/fault/real_kill_test.go` | docker CLI 子进程真实 SIGKILL |

所有真实用例走生产执行面：`containerop.Call(..., exec=nil)` → `NewRuntime` → `NewClient(opts.DockerBin)` → `exec.CommandContext` 拉起本机 docker CLI；不是测试内自建 demo，也不是 `FaultError` 构造注入。

### 1.1 真实 daemon 不可达（三形态）

对照组先证明真实 daemon 可用：`container.list` 返回 23 个容器；随后 `t.Setenv("DOCKER_HOST", ...)` 注入错误端点，同一生产 Client 必须失败且无结果体。

| 形态 | 构造 | docker CLI 实际输出 | 生产映射 | 用例断言 |
| --- | --- | --- | --- | --- |
| 错误 TCP 地址 | 监听 127.0.0.1:0 取空闲端口后关闭，`DOCKER_HOST=tcp://127.0.0.1:<port>` | `Cannot connect to the Docker daemon at tcp://... Is the docker daemon running?` | `E_UNSUPPORTED` + `detail.reason=docker_missing` | 硬断言 `E_UNSUPPORTED`、reason、原文端点、无结果体、非超时 |
| 陈旧 unix socket | `net.Listen("unix", path)` 后 `SetUnlinkOnClose(false)` + `Close()`，保留 socket 文件无人监听 | `Cannot connect to the Docker daemon at unix://... Is the docker daemon running?` | 同上 | 同上 |
| 缺失 unix socket | `DOCKER_HOST=unix://<不存在路径>` | `failed to connect to the docker API at unix://...; ... no such file or directory` | `E_UPSTREAM`（生产 classify 未识别 docker 29 新文案，见 §7 R1） | 结构化错误、无结果体、保留 socket 路径、点名 daemon/docker API、非超时；接受 `E_UNSUPPORTED`/`E_UPSTREAM` 两种真实码 |

### 1.2 真实容器停机（alpine sleep 30 → stop）

步骤与硬断言：

1. `docker run -d --name <unique> alpine sleep 30`；`docker inspect` 等到 `State.Running=true`；
2. 对照：插件 `container.inspect` 读到 `running`（排除「一开始就是停的」假故障）；
3. 外部 `docker stop -t 5 <name>` 制造真实停机（故障不经过插件代码）；`docker inspect` 等到 `false`；
4. 插件 `container.health` 必须返回 `running=false`、`status=exited`（不得伪成功 running）；
5. 插件 `container.stats` 必须返回 `pids=0`（容器内已无进程，不得沿用停机前数值）；
6. 插件 `container.start` 把同一容器真实拉回 `running`（`docker inspect` 取证）；
7. 插件 `container.stop{confirm:true,timeout:5}` 再真实停机，返回 `action=stop/state=exited`，`docker inspect` 取证 `false`。

`docker stop` 的 5s 宽限是必要的真实等待：alpine 的 `sleep` 作为 PID 1 不处理 SIGTERM，docker 等满 5s 后 SIGKILL，因此本用例约 10.8s（两次 stop）。断言均用 docker 自身状态取证，不复用插件返回值。

### 1.3 真实 docker CLI 子进程 SIGKILL

- 替身 docker CLI（`#!/bin/sh`）先写 `shim-ran` 标记，再 `kill -9 $$`；生产 Client 用 `DockerBin=<替身绝对路径>` 拉起它。
- 期望：真实 `WaitStatus.Signaled` → `execError` → `E_UPSTREAM`「docker 命令失败：signal: killed」；`raw=nil`；错误含 `signal` + `killed`；不得落超时分支；标记文件存在证明替身确实执行到自杀行。
- 这是真实 OS 信号，不是 `FaultError`；替身只负责确定性触发，不模拟 docker 语义（§7 R3）。

### 1.4 ENOSPC 为什么没转真（不伪造）

- `internal/containerop` 没有文件落盘路径：`grep -rn "os.Create\|os.WriteFile\|os.OpenFile\|MkdirAll\|TempDir\|TempFile" internal/containerop` 无输出；`docker.go` 的 `run` 用 `bytes.Buffer` 收敛 stdout/stderr，`logs`/`pull` 用内存 `cappedBuffer`（上限 `MaxLogBytes` / `MaxPullOutputBytes`）。
- 容器镜像层/容器写盘发生在 dockerd 的 data-root（典型 `/var/lib/docker`），由 daemon 进程承担，不是插件子进程；在该路径注入真实 ENOSPC 需要 root + daemon 级文件系统隔离，超出 `tests/fault/**` 写域，且会波及宿主 Docker。
- 本插件唯一的落盘点是 `internal/plugincfg.Store.Write`（状态目录 `config.json` 原子写），属于 `config.set` 持久化面，不在 `container.*` 方法执行面；在 fault 套件里注入它只能证明「配置存储抗 ENOSPC」，不能证明容器方法盘满映射，故不用它冒充 disk 类真跑。
- 结论：保留既有 `FaultDisk` 进程内映射用例（12 方法 → `E_INTERNAL`），pending 行继续登记 disk 类合成债（§5）。

### 1.5 未变的四类方法级注入

`kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go` 与 `helper_test.go` 的 `faultExecutor{kind}` 原样保留：它们覆盖 12 个方法 × 四类 `FaultKind` → 协议码映射，与真实用例互补，不是被真实用例替代。合成检测面仍命中既有文件（`helper_test.go:19` 起 `FaultKind` / `NewFaultError` 等 15 处），新增 `real_*` 文件 0 命中——所以 pending 行仍必须保留，不能因本轮真跑而删除。

## 2. 门控与 skip 原文

门控：`KORE_REAL_FAULT=1`（`tests/fault/real_fault_helper_test.go` 的 `realFaultGate`）；只有值为 `"1"` 才真跑。默认运行（无 `-v`）：

```text
$ go test -count=1 ./tests/fault/...
ok  	github.com/pengtang1024/kore-plugin-container/tests/fault	0.006s
```

加 `-v` 后 skip 原文（三条真实用例逐条打印原因，不静默）：

```text
=== RUN   TestRealContainerStopOutage
[SKIP] TestRealContainerStopOutage: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 docker daemon/真实容器/真实 SIGKILL 子进程）
--- SKIP: TestRealContainerStopOutage (0.00s)
=== RUN   TestRealDockerDaemonUnavailable
[SKIP] TestRealDockerDaemonUnavailable: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 docker daemon/真实容器/真实 SIGKILL 子进程）
--- SKIP: TestRealDockerDaemonUnavailable (0.00s)
=== RUN   TestRealDockerCLIKilled
[SKIP] TestRealDockerCLIKilled: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实 docker daemon/真实容器/真实 SIGKILL 子进程）
--- SKIP: TestRealDockerCLIKilled (0.00s)
PASS
ok  	github.com/pengtang1024/kore-plugin-container/tests/fault	0.004s
```

诚实披露：Go 在非 `-v` 模式下抑制通过包的测试输出，所以上面的 `[SKIP]` 只在 `-v` 可见；测试代码用 `fmt.Printf` + `t.Skip(reason)` 双通道打印，门控本身 exit 0。这是 Go 的输出策略，不是「静默跳过」——真实用例默认确实没有运行（见 §7 R4）。

## 3. 真跑取证（2026-12-01 本机）

命令：

```bash
mkdir -p /tmp/gocache-cnt /tmp/gotmp-cnt
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-container
KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-cnt GOTMPDIR=/tmp/gotmp-cnt \
  go test -count=1 -v ./tests/fault/...
```

关键日志原文：

```text
=== RUN   TestRealContainerStopOutage
    real_container_test.go:124: 真实容器停机证据：alpine 容器 kore-ct-real-1044123-1796090343189621115 外部 stop 后 health=exited running=false、stats.pids=0；插件 start 后真实 running；插件 stop 后真实 exited
--- PASS: TestRealContainerStopOutage (10.76s)
=== RUN   TestRealDockerDaemonUnavailable
    real_daemon_test.go:47: 对照证据：真实 daemon 可用，container.list 返回 23 个容器
=== RUN   TestRealDockerDaemonUnavailable/tcp_unreachable
    real_daemon_test.go:59: 真实 daemon 不可达证据（tcp://127.0.0.1:32845）：container.list 返回 E_UNSUPPORTED（"Docker daemon 不可达：请确认 dockerd 已启动，且当前用户可访问 docker socket（Cannot connect to the Docker daemon at tcp://127.0.0.1:32845. Is the docker daemon running?）"），结果体为空
=== RUN   TestRealDockerDaemonUnavailable/unix_socket_stale
    real_daemon_test.go:72: 真实 daemon 不可达证据（陈旧 socket /tmp/gotmp-cnt/TestRealDockerDaemonUnavailableunix_socket_stale3908497028/001/docker.sock）：container.images 返回 E_UNSUPPORTED（"Docker daemon 不可达：请确认 dockerd 已启动，且当前用户可访问 docker socket（Cannot connect to the Docker daemon at unix:///tmp/gotmp-cnt/TestRealDockerDaemonUnavailableunix_socket_stale3908497028/001/docker.sock. Is the docker daemon running?）"），结果体为空
=== RUN   TestRealDockerDaemonUnavailable/unix_socket_missing
    real_daemon_test.go:109: 真实 daemon 不可达证据（unix:///tmp/gotmp-cnt/TestRealDockerDaemonUnavailableunix_socket_missing392092168/001/docker.sock）：container.images 返回 E_UPSTREAM（"docker 命令失败：failed to connect to the docker API at unix:///tmp/gotmp-cnt/TestRealDockerDaemonUnavailableunix_socket_missing392092168/001/docker.sock; check if the path is correct and if the daemon is running: dial unix /tmp/gotmp-cnt/TestRealDockerDaemonUnavailableunix_socket_missing392092168/001/docker.sock: connect: no such file or directory"），结果体为空
--- PASS: TestRealDockerDaemonUnavailable (0.09s)
=== RUN   TestRealDockerCLIKilled
    real_kill_test.go:53: 真实 SIGKILL 证据：docker 替身执行后自毁，container.list 返回 E_UPSTREAM（"docker 命令失败：signal: killed"），结果体为空
--- PASS: TestRealDockerCLIKilled (0.00s)
PASS
ok  	github.com/pengtang1024/kore-plugin-container/tests/fault	10.858s
```

## 4. 退出码与门禁

| # | 命令（工作目录 `kore-plugin-container`） | 退出码 | 备注 |
| --- | --- | --- | --- |
| 0 | `mkdir -p /tmp/gocache-cnt /tmp/gotmp-cnt` | 0 | `GOTMPDIR` 必须存在，否则 Go 报 `creating work dir: stat ... no such file or directory` |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-cnt GOTMPDIR=/tmp/gotmp-cnt go test -count=1 ./tests/fault/...` | **0** | 默认门控，真实用例 skip |
| 2 | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-cnt GOTMPDIR=/tmp/gotmp-cnt go test -count=1 ./tests/fault/...` | **0** | 真跑；10.843s |
| 3 | `KORE_REAL_FAULT=1 ... go test -count=2 ./tests/fault/...` | **0** | 防一次性偶然通过；21.565s |
| 4 | `go test ./...` | **0** | 全仓 |
| 5 | `GOWORK=off go vet ./...` | **0** | 静态 |
| 6 | `make check` | **0** | gofmt clean + vet + `go test ./...` + `race`（`tests/boundary` 1.017s） |

`make check` 的 `go test ./...` 未设 `KORE_REAL_FAULT`，只验证 skip 路径；真实注入由 #2/#3 单独验收。

## 5. 建议 pending 行（**未改文件**，仅供落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 container 行（第 22 行）：

```text
container|2026-12-01|v1.1|四类共用 containerop.NewFaultError(kind)，无真实物理故障
```

建议替换为（四段格式不变，理由内无 `|`）：

```text
container|2026-12-01|v1.1|真实注入已补：daemon 不可达（错误 DOCKER_HOST：tcp 不可达/陈旧 unix socket → E_UNSUPPORTED+docker_missing；缺失 socket 因 docker 29 新文案落 E_UPSTREAM，待生产 classify 补关键词）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed），均由 KORE_REAL_FAULT=1 门控；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵，timeout/disk/cgroup 真实注入未落地（ENOSPC 无插件自有落盘面，cgroup 未建真实 scope）
```

保留该行的理由：合成检测仍命中 `helper_test.go` 的 `FaultKind` / `NewFaultError` 等 15 处；四类方法级映射用例未删，`timeout` / `disk` / `cgroup` 三类没有真实注入。真实用例是新增覆盖，不等于「移出清单」的条件全部满足。

## 6. 提交与仓库状态

- 容器仓提交：`31e1b185187a7a708c61c973a263a3f9a0491024`（`[agent:container-real] test(fault): 容器故障转真（daemon 不可达 / 容器停机 / CLI SIGKILL）`）。
- 文件：`tests/fault/helper_test.go`（仅包注释 4+/3−）、`real_fault_helper_test.go`、`real_daemon_test.go`、`real_container_test.go`、`real_kill_test.go`；`git show --stat` = 5 files / 510 insertions / 3 deletions，**全部在 `tests/fault/`**。
- 提交后 `git status --short` 为空；未 push、未 amend、未 `git add .`。
- 本报告单独提交到 kore 仓（`docs(verify)`，仅 `.agents/verify/container-real.md` 一个文件），不随容器仓提交。

## 7. 残余与复审条件

| # | 残余 | 影响 | 建议 |
| --- | --- | --- | --- |
| R1 | 缺失 unix socket 的 daemon 不可达落 `E_UPSTREAM`，不是 `E_UNSUPPORTED` + `docker_missing` | docker 29 CLI 新文案 `failed to connect to the docker API` 不在 `internal/containerop/docker.go` 的 `classify` 关键词里；旧 CLI / TCP / 陈旧 socket 仍走正确分支 | 生产侧把 `failed to connect to the docker api` 加入 daemon 不可达分支（本卡写域不含生产代码）；修完后可把 `unix_socket_missing` 收紧为硬 `E_UNSUPPORTED` |
| R2 | `timeout` / `disk` / `cgroup` 仍为方法级 `FaultKind` 注入 | 只证明 `classify()` 映射，不证明真实内核超时 / ENOSPC / cgroup OOM | ENOSPC 在 `container.*` 执行面不可行（§1.4）；timeout 可用「docker CLI 替身长睡 + 生产 context 到点杀进程」补真；cgroup 需 systemd 用户 scope 或 pids.max 真实限制 |
| R3 | kill 用例的 docker CLI 是确定性替身，不是真 dockerd 被杀 | 覆盖的是插件唯一 kill 边界（子进程被信号终止）→ 协议错误映射；不证明 dockerd 自身崩溃恢复 | 若需 daemon 级 kill，另开用例在受控环境重启 dockerd，属运维面，非本卡 fault 套件 |
| R4 | 非 `-v` 的 `go test` 不显示 `[SKIP]` 文本 | Go 对通过包抑制测试输出；原因在测试代码里已打印，`-v` 可见 | 验收/门禁若需要非 `-v` 可见 skip 原因，只能改为失败或在外部脚本聚合；不建议为日志可见性破坏 exit 0 |
| R5 | 真实停机用例约 10.8s | alpine `sleep` 作为 PID 1 忽略 SIGTERM，两次 `docker stop` 各等满 5s 宽限 | 若门禁时间敏感，可把两处 timeout 降到 1s；当前 180s 单仓上限下余量充足 |

复审条件：R1 修复后重跑 `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` 并收紧断言；R2 任一真实类落地后更新 §5 建议行；四类真实注入全部落地且合成映射用例可被真实用例替代时，才从 `fault-synthetic-pending.txt` 删除 container 行（ADR-0072 §7）。
