> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全量门禁第15/18段修复

# v0.2.0 全量门禁 · firewall 与 logs 环境性失败修复报告（fix-fw-logs）

- 执行者：`fix-fw-logs`；依据：[gate-full.md §3.1① / §3.2](./gate-full.md)、[kore/AGENTS.md](../../../AGENTS.md) G-07/G-12/G-20、根 `AGENTS.md`（VM 内验证）
- 写域：`kore-plugin-firewall/tests/boundary/resource_test.go`、`kore-plugin-logs/internal/logic/lock_unix.go`、本报告与 VM 证据；未改门禁判据、未降并发轮次、未删核心断言、未 bump 版本、未重建 dist、未改 waf、未碰运行态、未装宿主包、未跑宿主构建。

## 1. VM 与快照

| 项 | 值 |
| --- | --- |
| VM | `kore-fwl`，Ubuntu 24.04.5 LTS（6.8.0-147-generic），4 vCPU / 4 GiB，IP `192.168.122.54`；base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay + `cloud-localds` NoCloud seed |
| 工具链 | `make` 4.3 / `gcc` 13.3.0 / `git` 2.43.0 / `python3` 3.12.3 / `xz` 5.4.5（VM 内 apt）；`go1.26.8.linux-amd64.tar.gz` 官方 tarball → `/usr/local/go` |
| 网络 | `GOPROXY=https://goproxy.cn,direct`；`github.com/pengtang1024/kore/pkg/pluginapi` v0.1.3 / v0.1.4 正常解析 |
| 传输 | 仅打包 `kore-plugin-firewall` 与 `kore-plugin-logs` 两仓（排除 `.git` 与 `dist/`），4.7 MiB，`repos.tar.zst` sha256 `366713f4e44fff4ee7d6b1765f549909bf27ef5f7466cc93c060629848e4e827` 两端一致；**未使用 `*/config` 通配排除**，不触及 `kore/internal/core/config` |
| 清理 | `virsh destroy kore-fwl` + `virsh undefine kore-fwl --remove-all-storage` exit 0，seed.iso 与本地一次性 key / seed / tarball 已删；`virsh list --all` 仅余原有 `tiny10-live`、`win11-live`（关闭） |

## 2. firewall：真实 ENOMEM 路径修复（第 15、18 段）

**根因（VM 实测，非断言白名单缺项）**：`bash -c "ulimit -v 8192; exec python3 -c 'x = bytearray(64 * 1024 * 1024)'"` → exit 139 `Segmentation fault`（10/10）。Ubuntu 24.04 的 python3.12 空载 VmSize 为 **15,112 kB**；8 MiB `RLIMIT_AS` 小于解释器自身启动虚拟内存，进程在初始化阶段即被信号终止，根本没机会执行分配语句、抛出 `MemoryError`。`commandError` 收到的是 `signal: segmentation fault`，原有 `memorySignals` 关键词表无法也不应把它认作「真实内存耗尽原因」。

**修法（首选路径：稳定制造真实 ENOMEM，不放宽任何断言）**：`resource_test.go:44-49` 将 `ulimit -v 8192` → `65536`（64 MiB，给解释器留 ~49 MiB 启动余量）、分配量 `64 MiB` → `512 MiB`（远超 RLIMIT_AS，确保命中真实 ENOMEM）；`memorySignals`、`requireExecutionFailure` 与所有子用例断言逐字不变，**无需 `t.Skipf`**。

VM 内参数扫描（`ulimit-probe.log`）：

| `ulimit -v` | 分配请求 | 结果（无负载 50 次 / 4 路 CPU 负载 30 次） |
| ---: | ---: | --- |
| 8192 KiB | 256 MiB | `MemoryError` 0，SIGSEGV 10/10 |
| 12288 KiB | 256 MiB | `Fatal Python error: _PyErr_NoMemory` 50/50（解释器初始化失败，rc=134） |
| 16384 KiB | 256 MiB | `MemoryError` 50/50 + 负载下 30/30 |
| 24576 KiB | 256 MiB | `MemoryError` 50/50 + 负载下 30/30 |
| **65536 KiB（采用）** | **512 MiB** | `MemoryError` 50/50 + 负载下 30/30，`SIGSEGV=0` |

提交：`kore-plugin-firewall` `eb3650c` `[agent:fix-fw-logs] fix(boundary): 用 64MiB RLIMIT_AS 稳定触发真实 MemoryError`。

## 3. logs：文件锁等待预算（第 18 段）

**根因**：`internal/logic/lock_unix.go:14` 的 `lockWaitTimeout = 5 * time.Second` 是「非阻塞 flock + 5ms 退避」的等待上限；`TestBoundaryConcurrentRetentionSet` 在 -race 与全链并发负载下调度抖动放大，`make check` 第 18 段实测 `等待文件锁超时（5s）`，隔离单仓复跑 `make race` 1.161s exit 0（`gate-full.md §3.2`）。锁实现为每调用独立 fd 的 `LOCK_EX|LOCK_NB` + `defer unlock()`，未见锁泄漏或数据竞争；属环境负载下的等待预算过紧，非锁逻辑竞争缺陷。

**修法（最小改动）**：`lock_unix.go` 将 `lockWaitTimeout` 5s → 15s，超时文案改为 `fmt.Errorf("等待文件锁超时（%s），可能有异常持有者", lockWaitTimeout)` 以免常量与文案漂移。`retention_test.go` **一字未改**：4 来源 × 6 轮并发、逐条策略断言、临时文件残留断言全部保留。

提交：`kore-plugin-logs` `ddd5330` `[agent:fix-fw-logs] fix(logic): 文件锁等待预算 5s→15s 覆盖 -race 全链调度抖动`。

## 4. VM 内验证（命令 + 退出码）

| 命令 | 退出码 / 关键输出 |
| --- | --- |
| `gofmt -l .../resource_test.go .../lock_unix.go` | `0`（零输出） |
| `cd kore-plugin-firewall && go test ./tests/boundary/... -count=1 -v -run TestResourceExhaustion` | `0`：`--- PASS: TestResourceExhaustion/磁盘满-写规则文件`、`--- PASS: TestResourceExhaustion/内存耗尽-ulimit-v (0.06s)` |
| `cd kore-plugin-firewall && make race` | `0`：`ok .../tests/boundary 1.181s`（4 路 CPU 负载下 `1.575s`，exit 0） |
| `cd kore-plugin-firewall && make check` | `0`：gofmt clean / vet / test 全包 / race 段 |
| `cd kore-plugin-logs && go test ./tests/boundary/... -count=1` | `0`：`ok .../tests/boundary 0.130s` |
| `cd kore-plugin-logs && make race`（连跑 3 次） | `0 / 0 / 0`（`1.157s` / `1.139s` / `1.162s`）；4 路 CPU 负载下再连跑 3 次 `0 / 0 / 0`（`1.742s` / `1.345s` / `1.357s`），`make check` 内 race 段负载下 `4.105s` exit 0 |
| `cd kore-plugin-logs && make check` | `0`：gofmt clean / vet / test 全包 / race 段 |

基线复现（`baseline.log`）：修复前 firewall `go test ./tests/boundary/... -count=1` 与 `make race` 均 exit 1 / 2，原文 `resource_test.go:61: 错误信息未保留真实内存耗尽原因: "... signal: segmentation fault"`；修复前 4 路 CPU 负载下 logs `make race` 连跑 5 次 exit 0（`logs-stress-before.log`），说明 flake 为低概率全链时序问题。

## 5. 证据索引与未改动项

证据：`evidence/ubuntu-noble/fix-fw-logs/`（`toolchain.log`、`baseline.log`、`ulimit-probe.log`、`logs-stress-before.log`、`verify.log`、`verify-full.log`）。

- 第 20 段 A1 `waf` `ZeroParam` 的 `unshare: write failed /proc/self/uid_map: Operation not permitted` 属 WARN 非阻断，本卡未改 waf。
- `kore/cmd/kored` 第 19 段 `requires_kore` 夹具 FAIL 与 panel-desktop / panel-web G-20 判据属其它执行者写域，本卡未触及。
- 两仓均**未 push**、未重建 dist、未 bump 版本，保持与已发布索引一致。
