# task-120 验收报告：redis 真实故障注入（SIGKILL / 容器停机 / ENOSPC）

> 执行 agent：`[agent:redis-real]` · 日期：2026-12-01 · 类型：测试增强（真实故障注入，未 push / 未 amend / 未 `git add .`）
> 写域：`kore-plugin-redis/tests/fault/**`（新增 4 文件）、`kore/scripts/fault-synthetic-pending.txt`（仅 redis 行）、`kore/.agents/verify/redis-real.md`（本报告）
> 依据：task-120、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md)（判据② 方案 B）、`tests/fault/helper_test.go`、`internal/redisop`（生产 RESP Client）、`scripts/presets-check.sh` 的 `FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE`
> 判据：真实故障优先；环境不可用时 skip 并打印复现命令与原文；合成用例保留但不冒充真实；默认 `go test` 绿（skip），`KORE_REAL_FAULT=1` 才真跑。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 真 SIGKILL | ✅ PASS | `TestRealSIGKILLReadableFailure`：真实子进程被 SIGKILL（`WaitStatus.Signaled=true`），方法返回 `E_UPSTREAM`「INFO 失败: EOF」；杀死后再次调用返回连接拒绝 |
| 真容器停机 | ✅ PASS | `TestRealContainerStopReadableFailure`：真实 `redis:7`（读到 7.4.12）→ `docker stop` → 端口拒绝 TCP → 方法返回 `E_UPSTREAM`「connection refused」，无结果体 |
| 真 ENOSPC | ✅ PASS | `TestRealENOSPCReadableFailure`：64 KiB tmpfs 上配置写入返回内核 `ENOSPC`（`errors.Is(err, syscall.ENOSPC)=true` + errno 原文），无半写残留 |
| 默认 `go test` | ✅ exit 0 | 3 个真实用例 `[SKIP]` 且打印门控原因；合成用例全绿 |
| `KORE_REAL_FAULT=1` 真跑 | ✅ exit 0（连跑 2 次） | 三例真实执行并 PASS，无 skip |
| `go test ./...` | ✅ exit 0 | 6 个包全 ok |
| `presets-check` | ✅ exit 0 · 8 pass / 20 warn / 0 fail | redis 为 WARN，登记理由已更新；判据② 实跑 23/23 PASS |
| 提交 | redis 仓 `71156f2`；kore 仓 `1c617d6`（本报告与合成登记；sha 回填见 §6） | 精确 pathspec，未夹带他人改动 |

**一句话结论**：redis 的 kill / 磁盘满从「共用 `NewFaultError(kind)` 的方法级映射」升级为真实内核/进程证据，并新增真实 `redis:7` 容器停机；三类均由 `KORE_REAL_FAULT=1` 门控、默认 skip 打印原因，断言未放宽，合成 timeout/cgroup 仍如实保留在债务登记中。

## 1. 真伪对照

| 类别 | 旧状态（仍是存量合成） | 本卡新增的真实证据 | 用例 | 关键断言 |
| --- | --- | --- | --- | --- |
| kill -9 | `TestKillFault` → `assertFault(FaultKill)`：进程内 `FaultError`，只验证 `classify()` → `E_UPSTREAM` /「信号 9」文案 | 真实 OS 子进程（测试二进制替身模式）监听真实 TCP 并实现最小 RESP，生产 `Client` 真实建连；读到 `INFO` 后由测试 `kill -9`，连接以 `EOF` 结束 | `TestRealSIGKILLReadableFailure` | 子进程 `WaitStatus.Signaled()==SIGKILL`、`kill(pid,0)=ESRCH`；方法 `E_UPSTREAM` +「INFO 失败」+ `EOF`；无结果体；不得落超时分支；杀死后再调返回连接拒绝 |
| 容器停机 | 无（四类之外的任务要求） | 真实 `redis:7` 容器（本机镜像 `sha256:2e3eb114…`）启动并读到版本 7.4.12，`docker stop` 后宿主端口拒绝 TCP | `TestRealContainerStopReadableFailure` | 对照组 `redis.info` 成功且版本 7.x；停机后 `E_UPSTREAM` +「连接 Redis」+ `connection refused`；无结果体；不得落超时分支 |
| 磁盘满 | `TestDiskFullFault` → `assertFault(FaultDisk)`：进程内 `FaultError(FaultDisk)` → `E_INTERNAL` /「磁盘满」 | `unshare -rm` 内挂 64 KiB tmpfs：控制组 400 KiB 写入得到内核 `ENOSPC`；生产唯一写路径 `plugincfg.Store.Write` 写 128 KiB 配置同样得到 `ENOSPC` | `TestRealENOSPCReadableFailure`（父）+ `requireRealENOSPCWrite`（命名空间子用例） | `errors.Is(err, syscall.ENOSPC)=true`；错误含「写临时配置文件」+ `no space left on device`；不留 `config.json`、不留 `.config-*.tmp` |
| 超时 | `TestTimeoutFault`：合成 `FaultError(FaultTimeout)` | **仍为合成**（本卡范围外，未冒充真实） | `TestTimeoutFault` | 原断言未动 |
| cgroup | `TestCgroupLimitFault`：合成 `FaultError(FaultCgroup)` | **仍为合成**（redis 生产面是进程内 TCP Client，无 cgroup 子进程；本卡不伪造） | `TestCgroupLimitFault` | 原断言未动 |

补充边界（如实披露）：

- `internal/redisop` 是纯 RESP 客户端，**没有本地落盘路径**；插件唯一生产写入路径是 `internal/plugincfg` 的配置原子写（`config.json`：临时文件 → 0600 → fsync → rename）。因此真实 ENOSPC 落在该写路径上；`redisop` 方法级的磁盘满契约（合成 `FaultDisk` → `E_INTERNAL`）保留，不把「配置写失败」冒充成「redis 方法已真实验证磁盘满」。
- kill 用例杀的是「真实 OS 子进程 + 真实 TCP 连接」，验证的是生产 `Client` 的传输错误收敛；redis-server 自身的崩溃语义由容器停机用例覆盖。两者不互相替代。
- 既有 19 方法合成矩阵（`helper_test.go` 的 `assertFault`）与四类合成用例**一条未删、一条未放宽**；新增文件只加真实路径。

## 2. 门控与 skip 规则

- **门控**：只有 `KORE_REAL_FAULT=1`（精确值）才真实执行；未设置/其它值一律 `t.Skip`，并先 `fmt.Printf("[SKIP] <测试名>: <原因>")`（不是静默跳过）。默认 `go test` 不启动子进程、不碰 docker、不挂 tmpfs。
- **不可用环境**（每项 skip 都带可复现命令 + 原始输出末行）：

| 用例 | skip 条件 | 打印内容 |
| --- | --- | --- |
| kill | 测试二进制无法定位/启动，或 5s 内未就绪 | 标志文件路径 + 子进程日志末行 |
| container | PATH 无 docker / daemon 不可用 / 本机无 `redis:7` 镜像 / 启动或 60s 内未就绪 | 原文末行 + `docker pull redis:7` 或 `docker logs <name>` |
| ENOSPC | PATH 无 `unshare` / `sh`，或 user+mount 命名空间与 tmpfs 限额不可用（探测写 400 KiB 未得到 `No space left on device`） | `unshare -rm sh -c 'mount -t tmpfs -o size=64k tmpfs <dir> && dd … count=400'` + 探测退出码与原文 |

- **skip 不算通过**：默认门禁的绿只证明「门控/夹具可编译、合成用例仍绿」；真实故障证据只认 `KORE_REAL_FAULT=1` 的实跑。ENOSPC 子用例若 skip 会让父用例失败（父断言子进程 exit 0 且输出了「真实 ENOSPC 证据」标记），不存在「子 skip、父 exit 0」的假通过。

## 3. 真跑证据

环境：Linux `7.0.0-44-generic` · Go `1.26.8` · docker server `29.7.2` · `redis:7` 镜像 `sha256:2e3eb11462c4e3759e6972678dd051d150ff54b1e60714b3c33b701260172a90`（报告内版本 7.4.12）· 全部命令带 `GOWORK=off`、`GOCACHE=/tmp/gocache-redis`、`GOTMPDIR=/tmp/gotmp-redis`。

### 3.1 默认 `go test`（skip 门控）

```text
命令: GOWORK=off GOCACHE=/tmp/gocache-redis GOTMPDIR=/tmp/gotmp-redis go test -count=1 -v ./tests/fault/...
退出码: 0
[SKIP] TestRealContainerStopReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/docker 容器）
[SKIP] TestRealENOSPCReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/docker 容器）
[SKIP] TestRealSIGKILLReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/真实内核 ENOSPC/docker 容器）
ok  github.com/pengtang1024/kore-plugin-redis/tests/fault  0.006s
```

### 3.2 `KORE_REAL_FAULT=1` 真跑

```text
命令: KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-redis GOTMPDIR=/tmp/gotmp-redis go test -count=1 -v -run 'TestReal' ./tests/fault/...
退出码: 0
--- PASS: TestRealContainerStopReadableFailure (0.52s)
    真实容器停机证据：redis:7 容器 kore-redis-real-<pid>-<ns> 已停、127.0.0.1:32771 拒绝 TCP；
    停机前 redis.info 读到版本 7.4.12；停机后返回 E_UPSTREAM（"连接 Redis 127.0.0.1:32771 失败:
    dial tcp 127.0.0.1:32771: connect: connection refused"）；结果体为空
--- PASS: TestRealENOSPCReadableFailure (0.01s)
    真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；
    plugincfg.Store.Write 返回 "写临时配置文件: write <dir>/.config-*.tmp: no space left on device"
    （errors.Is(ENOSPC)=true）；config.json 未创建、临时文件残留 0 项
--- PASS: TestRealSIGKILLReadableFailure (0.02s)
    真实 SIGKILL 证据：真实子进程 pid=<pid> 被 kill -9（WaitStatus.Signaled=true）；
    redis.info 返回 E_UPSTREAM（"INFO 失败: EOF"）；结果体为空；
    后置调用返回 E_UPSTREAM（"连接 Redis 127.0.0.1:<port> 失败: dial tcp … connection refused"）；
    kill(pid,0)=ESRCH
ok  github.com/pengtang1024/kore-plugin-redis/tests/fault  0.560s
```

- 连续 2 次 `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` 均 exit 0（0.549s / 0.523s）。
- 复跑后无残留容器（`docker ps -a` 无 `kore-redis-real-*`），无残留替身进程。

### 3.3 全量 `go test ./...`

```text
命令: GOWORK=off GOCACHE=/tmp/gocache-redis GOTMPDIR=/tmp/gotmp-redis go test -count=1 ./...
退出码: 0
ok  github.com/pengtang1024/kore-plugin-redis
ok  …/internal/plugincfg
ok  …/internal/redisop
ok  …/tests/boundary
ok  …/tests/e2e
ok  …/tests/fault
```

### 3.4 `presets-check`（kore 仓）

```text
命令: cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
退出码: 0
presets-check: 8 pass, 20 warn, 0 fail
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.6s
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: redis: 合成故障已登记（期限 v1.1，登记 2026-12-01；
  理由：kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，
  目标为 plugincfg 配置写入路径）已由 KORE_REAL_FAULT=1 门控用例覆盖；timeout/cgroup 与方法级 NewFaultError 矩阵仍为合成）
```

redis 仍为 WARN（合成登记，不是放行），判据② 实跑 PASS；四类硬检查文件/函数/关键词未变（`kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go` 原样保留）。

## 4. pending redis 行变化

`kore/scripts/fault-synthetic-pending.txt` 第 32 行：

```text
改前: redis|2026-12-01|v1.1|四类共用 redisop.NewFaultError(kind)，无真实物理故障
改后: redis|2026-12-01|v1.1|kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）已由 KORE_REAL_FAULT=1 门控用例覆盖；timeout/cgroup 与方法级 NewFaultError 矩阵仍为合成
```

保留登记的理由：timeout / cgroup 两类与方法级 `NewFaultError` 矩阵仍是合成，未到「从清单删除 = 转硬判据」的条件；理由已按真实覆盖范围更新，期限 v1.1 不变。

## 5. 退出码汇总

| 命令 | 退出码 |
| --- | --- |
| `go test -count=1 ./tests/fault/...`（默认） | 0 |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`（第 1 次 / 第 2 次） | 0 / 0 |
| `go test -count=1 ./...` | 0 |
| `go vet ./tests/fault/...` | 0 |
| `bash scripts/presets-check.sh` | 0（8 pass / 20 warn / 0 fail） |

## 6. 提交与写域

| 仓库 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-redis` | `71156f266e8c629f94a61f9db4e04c35f8cabbb6` | 新增 `tests/fault/real_fault_helper_test.go`、`real_kill_test.go`、`real_container_test.go`、`real_disk_test.go`（4 files / 650 insertions）；`git commit -s`，首行 `[agent:redis-real] test(fault): …` |
| `kore` | `1c617d6b5501dc325c7773bdce508bd2dd1ebe6f` | `scripts/fault-synthetic-pending.txt`（仅 redis 行）+ 本报告 |

- 回填说明：本报告初版由 `1c617d6` 提交；为避免自引用哈希，`git show` 无法在提交内写自身 sha，故以追加小提交回填本行，未 amend / 未改写历史。

- 未 push、未 amend、未 reset/rebase、未 `git add .`；提交用精确 pathspec。
- `kore-plugin-redis` 生产代码零改动；既有合成用例与 `helper_test.go` 零改动。
- `git status --short` 复核：redis 仓提交后干净；kore 仓本卡提交只含写域两文件。工作区另有并发 agent 在途的 `docs/RELEASE.md` 修改与既有未跟踪验证文件（均非本卡改动，未暂存/未提交）。

## 7. 残余与边界

1. **timeout / cgroup 仍为合成**：redis 生产面是进程内 RESP Client，没有可被 cgroup 限额的子进程；真实超时注入需要可控慢上游（本卡未做，避免把「客户端 read deadline」自证成真实上游超时）。留待 v1.1 前按 ADR-0072 复审条件补齐或产品裁决。
2. **方法级合成矩阵仍在**：19 个方法的 `FaultError` 映射是错误码回归，不是物理故障证据；已如实保留并登记。
3. **ENOSPC 作用面**：真实 ENOSPC 只覆盖插件唯一写路径 `plugincfg.Store.Write`；`redisop` 无本地落盘路径，若未来给 redis 方法增加落盘能力，需把真实 ENOSPC 扩到该路径并同步本报告。
4. **SIGKILL 替身边界**：被杀的是测试二进制以替身模式启动的真实子进程（真实 TCP + 最小 RESP），验证生产 Client 的传输错误收敛；redis-server 崩溃语义由容器停机用例覆盖，两者不互相替代。
5. **环境依赖**：容器用例需本机预置 `redis:7` 镜像（不联网拉取，缺失即 skip 并打印 `docker pull`）；ENOSPC 用例需 user namespace + tmpfs（不可用即 skip 并打印 `unshare -rm` 复现命令）。默认门禁不依赖这些环境。
6. **presets-check 全局状态**：2026-12-01 本机实跑 0 fail；其它仓的后续变化不在本卡写域内。
