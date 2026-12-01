# runtime-node 四类故障注入转真验收（task-167）

> 状态: 已提交（runtime-node `f62ab32`，未 push / 未 amend）· 日期: 2026-12-01 · 执行: agent `rnode-real`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-runtime-node`
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 a–e、G-20、先例：logs 仓 task-154 真实套件 / app-deploy task-142 真 ENOSPC
> 环境: Linux · Go 1.26.8 · 本机 node v24.21.0（nvm）· cgroup v2 · systemd 用户会话（XDG/DBUS 可达）· `unshare -rm` + 64 KiB tmpfs 可用
> 任务卡边界: 只改 `tests/fault/`；不改 pending 清单；不动 faultExecutor 合成映射用例；不 push

## 0. 结论

- runtime-node 四类故障注入从纯合成（`faultExecutor` → `nodeop.NewFaultError(kind)`）升级为**门控真实注入**：新增 5 个文件（4 用例 + 1 夹具，932 行），全部 `//go:build linux`、`KORE_REAL_FAULT=1` 门控、默认 skip 并打印原因原文；四类真跑全部 PASS，**真实内核/真实子进程证据齐全**。
- 合成映射用例原样保留（`faultExecutor` 四文件未动）——它验证的是 `FaultError → E_*` 协议映射，与真实注入是两层证据，不互相替代。
- 三条验收命令 exit 0（skip 模式 / `KORE_REAL_FAULT=1` 真跑 / 全仓）；gofmt、vet 干净；提交 `f62ab32`，diff 只含 `tests/fault/` 5 个新文件。

## 1. 真伪口径（逐类）

| 类别 | 文件 · 用例 | 真实注入点 | 真伪标注 |
| --- | --- | --- | --- |
| kill -9 | `tests/fault/real_kill_test.go` · `TestRealKill9ExtNpmNodeReadableFailure` | 生产 `runExtCommand`（`exec.CommandContext`）按 PATH 拉起 npm 替身，替身登记 PID 后 `exec node` 常驻循环——被外部 `kill -9` 的**就是本机真实 node 二进制**（nvm v24.21.0，exec 不换 PID） | 真实 node 子进程 + 真实 SIGKILL；替身的只是「npm」入口名 |
| timeout | `tests/fault/real_timeout_test.go` · `TestRealTimeoutExtNpmProductionBudget` | 真实 node 慢上游存活超过生产预算 `nodeop.ExtCommandTimeout=120s`，生产 `context.WithTimeout` 到期对该 PID 真实发 SIGKILL 并 Wait | 真实 node 慢上游 + 生产预算（本卡不缩预算、不改生产代码） |
| 磁盘满 | `tests/fault/real_disk_test.go` · `TestRealENOSPCStateWritePinReadableFailure` | `unshare -rm` 内挂 64 KiB tmpfs 并填到 0 剩余，走生产 `runtime-node.use` → `writePin` → `writeFileAtomic` 状态写，内核返回真实 ENOSPC | 真实内核 ENOSPC；tmpfs 与填满都是真实内核行为 |
| cgroup | `tests/fault/real_cgroup_test.go` · `TestRealCgroupOOMExtNodeReadableFailure` | npm 替身 wrapper 把替身包进 `systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue`，scope 内真实 node 分块分配 128 MiB → 内核 OOM killer SIGKILL | 真实 node 被真实 cgroup OOM 杀死；memory.max/oom_kill 全部内核取证 |

夹具 `tests/fault/real_fault_helper_test.go`：门控（skip 打印原文，`fmt.Printf` 保证不加 `-v` 也可见）、真实调用收敛预算、PID 探活/回收断言（`kill(pid,0)=ESRCH`）。

**stdout 口径说明**：runtime-node 对子进程 stdout 的捕获是进程内 `bytes.Buffer` / `strings.Builder`（`runtime.go` osRunner、`ext.go` runExtCommand），磁盘满打不到 stdout；真实落盘面是 stateRoot 状态文件——本卡用「状态写」（use 钉住记录）承载磁盘满类，源码依据已写进测试注释。

## 2. 真实证据原文（`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/`）

```text
real_kill_test.go:75   真实 SIGKILL 证据（ext.install）：生产 runExtCommand 拉起真实 node 子进程 pid=674488 并 kill -9；
                       runtime-node.ext.install 返回 E_INTERNAL（"执行面失败: 命令执行失败（npm）: signal: killed"）；
                       结果体为空；kill(pid,0)=ESRCH；耗时 5ms
real_timeout_test.go:64 真实超时证据（ext.install）：真实 node 子进程 pid=675864 存活超过生产预算 2m0s，
                       由生产 context.WithTimeout SIGKILL 终止；runtime-node.ext.install 返回 E_UPSTREAM（"调用超时: 扩展命令超时"）；
                       结果体为空；kill(pid,0)=ESRCH；耗时 2m0.101s
real_disk_test.go:54   真实 ENOSPC 证据（状态写）：tmpfs 容量 65536 字节；填满后剩余 0 字节；
                       runtime-node.use(版本 24.21.0) 返回 E_INTERNAL（"保存默认版本失败: write
                       /tmp/gotmp-rn/TestRealENOSPCStateWritePinReadableFailure1290041569/001/default-version.json.tmp: no space left on device"）；
                       钉住文件不存在；.tmp 残留 0 字节
real_cgroup_test.go:342 真实 cgroup OOM 证据（ext.install）：scope=/user.slice/user-1000.slice/user@1000.service/app.slice/
                       kore-rn-cgroup-ext-node-675262-1796106727584713081.scope memory.max=33554432 memory.swap.max=0；
                       被 OOM 的真实 node pid=675295（退出状态 137，memory.events oom=1 oom_kill=1）；
                       runtime-node.ext.install 返回 E_INTERNAL（"执行面失败: 命令执行失败（npm）: exit status 137"）；
                       结果体为空；scope 无残留；耗时 69ms
```

断言强度（每类都有）：错误码精确匹配 + 文案片段（信号原文 / 超时文案 / errno 原文 / 137）+ 结果体为空 + PID 已回收 + （cgroup/磁盘）内核侧取证与无半写/无残留；超时用例额外断言耗时落在生产预算区间（预算-2s ~ 预算+8s）。

## 3. 门控与验收命令（全部实跑，退出码）

环境：`GOWORK=off GOCACHE=/tmp/gocache-rn GOTMPDIR=/tmp/gotmp-rn`（先 mkdir，已执行）。

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `go test -count=1 ./tests/fault/...`（默认 skip 模式） | 0 | `ok … tests/fault 1.322s`；4 条真实用例打印 `[SKIP] …环境门控未开启…` 后 SKIP |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` | 0 | `ok … tests/fault 121.506s`（合成 24 + 真实 4 全过） |
| `go test ./...`（全仓） | 0 | 5 包全 `ok`（root / nodeop / boundary / e2e / fault） |
| `gofmt -l .` / `go vet ./...` | 0 | 无输出 / 无告警 |
| `git diff --stat` | — | 空（无已跟踪文件改动）；新增仅 5 个 `tests/fault/real_*.go` |

skip 原文示例（默认模式，无 `-v` 可见）：

```text
[SKIP] TestRealKill9ExtNpmNodeReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；
当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM/生产超时预算）
```

## 4. 提交

| 项 | 值 |
| --- | --- |
| 仓库 · 分支 | kore-plugin-runtime-node · develop |
| commit | `f62ab32` `[agent:rnode-real] test(fault): 四类故障注入转真实（KORE_REAL_FAULT=1 门控，默认 skip）` |
| 范围 | 仅 `tests/fault/` 5 个新文件（+932）；未 push、未 amend、精确 `git add`（未用 `git add .`）、`-s` 签 DCO |
| 版本/CHANGELOG/dist | 未动（任务卡 diff 域限制；升版另卡） |

## 5. 建议 pending 行（gate owner 落账，本卡不改清单）

现有行（`kore/scripts/fault-synthetic-pending.txt`）：

```text
runtime-node|2026-12-01|v1.1|四类共用 nodeop.NewFaultError(kind)，无真实物理故障
```

**建议改为**（合成迹象仍在——`faultExecutor` 协议映射用例保留且命中检测正则，条目不能移出；理由更新为「真实注入已补、合成仅为映射层」）：

```text
runtime-node|2026-12-01|v1.1|四类真实注入已补（KORE_REAL_FAULT=1 真跑通过，commit f62ab32，见 verify/rnode-real.md）；保留的 faultExecutor 合成仅覆盖 FaultError→E_* 协议映射
```

## 6. 残余与风险

1. **真实与合成的错误码语义差（未修，超本卡域）**：真实子进程信号死亡经 `classify` 落 `E_INTERNAL`（「执行面失败: 命令执行失败…signal: killed」），而合成 `FaultKill` 映射 `E_UPSTREAM`（「进程被信号 9 终止」）。真实用例按生产行为断言（`E_INTERNAL`）。若产品契约要求真实信号死亡也归 `E_UPSTREAM`，需另卡改 `internal/nodeop/call.go` 的 classify（本卡 diff 域禁止）。
2. **真跑时长**：timeout 用例受生产 `ExtCommandTimeout=120s` 预算约束，真跑全套 ≈122s，低于门禁单仓上限 180s 但余量不大；宿主显著变慢时优先排查该用例。
3. **环境依赖**：cgroup 用例依赖 systemd 用户会话（XDG_RUNTIME_DIR；DBUS 缺失时按 `$XDG_RUNTIME_DIR/bus` 标准布局推导）+ cgroup v2；磁盘用例依赖 `unshare -rm` 非特权 user+mount 命名空间；环境缺失均 skip 并打印复现命令（本机三类已实测可用）。
4. **探测面 5s 预算无错误出口**：`versions/info/paths` 对慢 node 的 5s（`CommandTimeout`）超时按设计静默降级（候选跳过/字段留空），不产生方法级错误——真实超时错误出口只有 ext 的 120s 预算，已写入测试注释，不在本卡扩大。
5. **nvm node 版本漂移**：kill/timeout/cgroup 依赖 PATH 上的真实 node（当前 nvm v24.21.0）；node 缺失时三类 skip（打印原因），磁盘用例对「探测不到 node」硬失败（use 的前置）。
