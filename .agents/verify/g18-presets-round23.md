# G-18 presets-check 复跑验证 · round23（可写 GOCACHE）

> 执行者：g18-presets-r23（lead 派发的 verifier 子 agent，未复用实现者结论） · 时间：2026-12-10 18:40+ CST · 工作区：`/home/pt/Work/GolandProjects/kore-pl`
> **只读纪律**：未改任何源码 / 文档 / 配置 / 运行态，未提交、未 push、未触碰 8787（`.kore-local*`、`kore.service`），未跑 `KORE_REAL_FAULT`。写入仅本报告（untracked）+ 命令显式指定的可写缓存目录 `.tmp/gocache-deps-container` 及过程日志 `.tmp/g18-r23-*.log`（.tmp 已 gitignore，摘录后已删日志）。
> 对照基线：`kore/.agents/verify/g18-presets-isolated-round17.md`（隔离缓存下 8 pass / 21 warn / 0 fail；默认只读缓存下 8 pass / 21 warn / 10 fail）。
> 本轮必须用可写 GOCACHE 重跑，才有与 round17 默认缓存 10 fail 的对照意义。

## 0. 结论先行

| 项 | 结论 |
| --- | --- |
| presets-check（可写 GOCACHE） | **全绿无 FAIL**：`presets-check: 8 pass, 21 warn, 0 fail`，退出码 **0** |
| 判据② 实跑 | PASS 26 / 不通过 **0**（累计 40.2s，单仓上限 180s） |
| 判据① 实跑 | PASS 26 / 不通过 **0**（累计 26.7s，单仓上限 120s） |
| depth_level 一致性 | 27 个已收录插件 · 不一致 **0** 条 |
| 8 个预设 | 全部 `[OK]`（RSS / 同时常驻 / 包体积均在红线内） |
| 21 条 WARN | 非阻断登记：20 条「合成故障登记」+ 1 条「合成登记清单陈旧条目（ssh-guard）」；**无一条 FAIL 来自合成登记** |
| store-check（可写 GOCACHE） | **无 FAIL**：`store-check: 27 pass, 0 fail, 28 warn`，退出码 **0**；DIST：273 一致 / 0 缺件跳过 / 28 索引未收录跳过 |
| 5600c55 修复结论 | 在当前 HEAD 下，可写缓存环境中 G-18 判据本体全绿，无 FAIL 可定性。**注意**：本轮显式指定了可写 GOCACHE，脚本的「默认 GOCACHE 只读则自动回退」分支未被触发（日志只出现 GOPATH 回退行，见 §2）；因此本轮证明的是「缓存可写即全绿」，不是该自动回退分支本身的执行证据 |

## 1. 版本基线

```
$ git -C kore log -1 --oneline
53e34a5 [agent:lead] fix(dnsui): 安装预览读取后端 package_manager 键

$ git -C kore-plugins log -1 --oneline
01dc8bc [agent:index-container-067] chore(index): 收录 container 0.6.7 并重签市场页
```

- 5600c55 `fix(gates): presets-check 在只读缓存环境下回退可写 GOCACHE` 已确认是 HEAD 的祖先（`git merge-base --is-ancestor 5600c55 HEAD` → 是）。
- kore 工作树为 `main...origin/main`，本报告属于 untracked 的 `.agents/verify/` 产物，不参与门禁。

## 2. presets-check：命令、退出码、关键输出

命令（任务指定，可写缓存，不改默认只读缓存）：

```
cd /home/pt/Work/GolandProjects/kore-pl/kore && \
  GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-deps-container make presets-check
```

- **退出码：0**（`make presets-check` → `bash scripts/presets-check.sh` 直接返回 0）
- 缓存目录已预先核验可写（`touch` 探针成功，670M 热缓存），非只读挂载。
- 关键原文（未截断）：

```
[INFO] 默认 GOPATH 不可写，判据①② go test 回退工作区 GOPATH: /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gopath-presets
索引: /home/pt/Work/GolandProjects/kore-pl/kore/../kore-plugins/index/plugins.json（27 个已收录插件）
预设: 8 个
[INFO] depth_level 核对: 27 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] 判据② 实跑: 26 个仓 → go test PASS 26 / 不通过 0 · 累计 40.2s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 26 个仓 → go test PASS 26 / 不通过 0 · 累计 26.7s（单仓上限 120s；静态已不满足的仓不跑）
[OK] db-only.json: 5 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 13.13 MiB
[OK] dev.json: 3 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 4.32 MiB
[OK] full.json: 27 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 60.52 MiB
[OK] gateway.json: 4 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 11.64 MiB
[OK] minimal.json: 0 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 0.00 MiB
[OK] security.json: 5 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 12.93 MiB
[OK] web-lite.json: 3 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 7.46 MiB
[OK] web-pro.json: 6 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 14.55 MiB
presets-check: 8 pass, 21 warn, 0 fail
```

## 3. FAIL / WARN 原文

**FAIL：0 条**（`grep -c '^\[FAIL\]'` = 0），无 FAIL 原文可贴，也就无需「真失败 / 环境性」逐条定性。

**WARN：21 条**（与汇总 `21 warn` 一致），完整原文见附录 A。构成：

| 类别 | 条数 |
| --- | --- |
| `production 判据② 合成故障登记（非真实注入，v1.1 前补）` | 20 |
| `判据② 合成登记清单陈旧条目`（ssh-guard） | 1 |

这 21 条都是已登记的合成注入债务（非阻断），不是断言失败、也不是只读缓存导致的环境错误。

## 4. store-check：命令、退出码、汇总

命令：

```
cd /home/pt/Work/GolandProjects/kore-pl/kore && \
  GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-deps-container make store-check
```

- **退出码：0**
- 汇总行（原文）：`store-check: 27 pass, 0 fail, 28 warn`
- DIST 检查汇总行（原文）：`DIST 检查(按 dist 文件计): 273 一致 / 0 缺件跳过 / 28 索引未收录跳过`
- 28 条 WARN 全部为 `DOC_VERSION_DRIFT`（README/CONTRIBUTING 中 dist 包版本引用与 info.json.version 不一致，带 file:line），非阻断；无 `DIST_SHA_DIFF`、无 FAIL。
- 尾部安装期校验：`[ OK ] 27 个本地 dist 包通过安装期校验`。

## 5. 结论

- **presets-check：全绿（0 FAIL）**。可写 GOCACHE 下 G-18 判据本体（预设一致性、depth_level、判据①②实跑）全部通过，exit 0；21 条 WARN 均为非阻断的已登记合成债。
- 与 round17 对照：round17 默认只读缓存是 10 fail，隔离可写缓存是 0 fail；本轮在当前 HEAD（已含 5600c55）用可写 GOCACHE 复跑仍是 **0 fail**，与 round17 隔离结论一致，10 fail 的只读缓存归因再次得到旁证。
- **store-check：无 FAIL**（27 pass / 0 fail / 28 warn，exit 0），DIST 273 一致。
- 未改任何代码；不跑 `KORE_REAL_FAULT`；未触碰运行态。

## 附录 A：presets-check 全部 21 条 WARN 原文

```
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: app-deploy: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup/timeout 四类真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实 docker run 替身 exec sleep 5 由生产 exec.CommandContext 以生产最小预算 1s（=协议 MinTimeoutMS）终止并由生产 Wait 回收，docker ps 快照先成功、预算耗尽落在部署命令 docker run 上；DefaultTimeout 300s 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:17 FaultKind；helper_test.go:21 NewFaultError；helper_test.go:25 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: backup: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM）；timeout 真实注入已落地（真实子进程 sleep 5 由生产 exec.CommandContext 以生产最小预算 1s 终止并回收，因生产硬超时 30m 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 TestTimeoutFault 与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:18 FaultKind；helper_test.go:22 NewFaultError；helper_test.go:26 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: container: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：真实注入已补：daemon 不可达（错误 DOCKER_HOST tcp 不可达/陈旧/缺失 unix socket → E_UNSUPPORTED+docker_missing）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed）、真实 docker CLI 超时（替身 exec sleep 30 + 生产 Options.Timeout=1s 生产预算，生产 context 到点 SIGKILL 并回收子进程 → E_UPSTREAM「docker 命令超时（1s），已终止」，调用耗时与 /proc 双重回收取证）、真实 cgroup OOM（systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 真实内核 memcg OOM SIGKILL → E_UPSTREAM 保留 stderr 原文，journal OOM killer 归因行 + scope LoadState=not-found 零残留，均由 KORE_REAL_FAULT=1 门控）；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵与 disk 真实注入未落地（ENOSPC 无插件自有落盘面））: helper_test.go:20 FaultKind；helper_test.go:24 NewFaultError；helper_test.go:28 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: cron: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/ENOSPC/cgroup/timeout 真实注入均已落地（真实子进程 kill -9 经 /bin/sh 上报 137 双路径、64 KiB tmpfs 真实内核 ENOSPC 打备份与 runlog 双落盘面、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢命令经调用方 context 预算与 -overlay 1s 生产 taskRunTimeout 终止并回收，均由 KORE_REAL_FAULT=1 门控）；残留合成为四类 Store.InjectFault 方法级矩阵，只证明 preflight 错误映射、不证明物理真实性）: cgroup_test.go:17 InjectFault；cgroup_test.go:24 InjectFault；cgroup_test.go:33 InjectFault（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: db-mysql: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/timeout/cgroup 四类真实注入均已落地（真实子进程 kill -9、100ms context 超时+SIGKILL 回收、64 KiB tmpfs 真实 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为 13 方法×四类的 mysqlop.NewFaultError(kind) 方法级映射用例，只证明协议码映射、不证明四类真实性）: errcontract_test.go:7 FaultKind；helper_test.go:51 FaultKind；helper_test.go:55 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: db-postgres: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机、systemd-run --user --scope MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；四方法级注入仍为 pgop.NewFaultError(kind)，inject_test.go 的 TestCgroupLimitFault 保留协议码映射）: inject_test.go:13 FaultKind；inject_test.go:16 NewFaultError；inject_test.go:20 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: discover: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/timeout 真实注入已落地（真实探测目标替身 comm+bin 双命中被生产 /proc 扫描认出，外部 kill -9 + Wait 回收后生产复扫 running 翻转并给「未检测到宿主进程且 11211 端口未监听」可读文案；真实慢探测替身由生产 exec.CommandContext 以注入预算 SIGKILL 并回收，分别得到 E_UPSTREAM 探测超时与 version_source=unknown 显式降级，均由 KORE_REAL_FAULT=1 门控）；disk/cgroup 无生产面（hostSource 只读、插件零落盘点、无限额面），未补伪真实用例；残留合成为 3 方法×四类 probe.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:82 FaultKind；helper_test.go:87 NewFaultError；helper_test.go:92 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: file: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/timeout/disk 真实注入已落地（真实插件二进制子进程被外部 kill -9：信号终止 + UDS 无响应帧 + 在途 compress 零半归档；慢上游下生产 helloTimeout=2s 真实到期退出码 1；unshare -rm 1MiB tmpfs 真实内核 ENOSPC 打 file.write/file.upload 双写面、零半写零临时残留）；cgroup 机制面真实（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 内核 OOM：memory.max=33554432、oom_kill=1、hog 退出 137）且真实插件二进制在 32M 限额内全链路服务（VmHWM≈15.5MiB<32M、scope 退出码 0）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 13 方法×四类 fileop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明物理真实性；cgroup 方法级 OOM 受 8MiB 上限设计保护不可触发，E_UNSUPPORTED 仍为合成映射）: batch_test.go:14 FaultKind；helper_test.go:16 FaultKind；helper_test.go:20 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: firewall: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类真实注入已齐（kill=外部真实 SIGKILL 杀生产 execRunner 启动的 ufw 替身；disk=64 KiB tmpfs 打满后生产 iplist 持久化写内核 ENOSPC；timeout=真慢子进程 exec sleep 30 被生产 commandTimeout=10s context SIGKILL；cgroup=systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 内 64 MiB 工作负载被内核 OOM killer SIGKILL、systemd-run 退出 137、scope 无残留），EPERM 亦真实（非特权 iptables + 只读 EACCES），全部由 KORE_REAL_FAULT=1 门控；仅四方法级合成矩阵（assertFault/NewFaultError 协议码映射回归面）仍保留）: helper_test.go:16 FaultKind；helper_test.go:20 NewFaultError；helper_test.go:71 FaultKind（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: logs: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/timeout/disk/cgroup 四类真实注入均已落地（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、慢上游替身由生产预算 search 15s 与 tail/download 10s 真实到期 SIGKILL 并回收、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性）: cgroup_test.go:31 logic.FaultC；cgroup_test.go:39 logic.FaultC；clean_test.go:177 logic.FaultD（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: monitor: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup/timeout 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢数据源 FIFO 替身 /proc/stat + 真实 sh 慢写端子进程（首份 400ms）把生产最小请求预算（timeout_ms 语义）真实耗尽后由生产采样窗口入口拒绝（errCallTimeout → E_UPSTREAM，system/processes 双路径），KORE_STATE_DIR 隔离状态目录证明超时零落盘与 .history-*.tmp 残留 0，慢上游进程组 Wait 回收 ESRCH，均由 KORE_REAL_FAULT=1 门控）；残留合成为 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:27 FaultKind；helper_test.go:32 NewFaultError；helper_test.go:36 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: network: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类真实注入尚未落地（本仓 tests/fault/ 只有 fault_test.go 单文件、零 real_*.go、全仓 KORE_REAL_FAULT 零命中，故不适用「真实已齐仅剩协议码映射」口径；release-ext 报告称 network fault 真跑 PASS 14/0/0 指的是合成用例数，不是真实注入）；残留合成为 3 方法（ifaceList/routeList/portListen）× 四类 netop.NewFaultError(kind) 方法级矩阵（faultRunner 桩 Runner 让每条外部命令直接返回 FaultError，未产生真实 SIGKILL/真实超时/真实 ENOSPC/真实 cgroup OOM），只证明 mapFault→classify() 协议码映射（kill/timeout→E_UPSTREAM、disk→E_INTERNAL、cgroup→E_UNSUPPORTED+hint）、不证明四类物理真实性；v1.1 前须补真实注入并删除本行）: fault_test.go:20 FaultKind；fault_test.go:25 NewFaultError；fault_test.go:47 FaultKind（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: process: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk 真实注入已落地（生产 process.kill 对真实 sleep 子进程先两次可读护栏拒绝再真实投递 SIGKILL，killed=true/still_alive=false/WaitStatus 证实死于 SIGKILL/ESRCH 回收/复杀 E_NOTFOUND；64 KiB tmpfs 写满后生产 history/trend 的 StateDir 原子写撞内核 ENOSPC → E_INTERNAL 含 errno 原文、history.json 零半写、无 .state-* 残留，均由 KORE_REAL_FAULT=1 门控）；cgroup/timeout 无生产面（方法不带 context、无限额面）；残留合成为 5 方法×四类 procfs.NewFaultError(kind) 协议码映射）: contract_test.go:38 FaultKind；contract_test.go:39 FaultKind；contract_test.go:98 FaultKind（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: redis: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）、超时（真实慢上游子进程 5s 延迟回复 vs 生产 timeout_s=1 到点 i/o timeout）、cgroup（systemd-run --user --scope -p MemoryMax=32M 真实内核 OOM SIGKILL，--collect 无残留 scope）均已由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩 19 方法级 NewFaultError 矩阵）: helper_test.go:19 FaultKind；helper_test.go:23 NewFaultError；helper_test.go:195 FaultKind（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: runtime-node: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类真实注入已补（KORE_REAL_FAULT=1 真跑通过，commit f62ab32，见 verify/rnode-real.md）；保留的 faultExecutor 合成仅覆盖 FaultError→E_* 协议映射）: helper_test.go:16 FaultKind；helper_test.go:20 NewFaultError；helper_test.go:24 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: runtime-php: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类真实注入已落地（真实 php 子进程外部 kill -9 经生产 guard 拉起/Wait 回收/guard.list 观测 crashed；真实慢停 php 子进程（pcntl SIG_IGN）被生产停止预算 GuardStopTimeout=5s 耗尽后升级 SIGKILL；64 KiB tmpfs 真实内核 ENOSPC 打 use 钉住/guard.add 注册表/子进程 stdout 追加日志三类自有落盘面，回 E_INTERNAL 或 Failed=1 且含 errno 原文；systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内生产 guard 拉起的真实 php hog 移入 scope 后被内核 OOM killer SIGKILL（memory.events oom_kill=1，hog 自升 oom_score_adj=1000 钉死 victim）+ 同限额对照组 oom=0；以上均由 KORE_REAL_FAULT=1 门控）；残留合成为五方法×四类 phpop.NewFaultError(kind) 协议码映射矩阵，只证明 classify()/classifyGuard() 映射、不证明物理真实性）: helper_test.go:16 FaultKind；helper_test.go:20 NewFaultError；helper_test.go:24 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: runtime-python: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/ENOSPC/cgroup/timeout 四类真实注入已落地（真实 python3 -m venv 子进程被外部 kill -9 → E_INTERNAL signal: killed；真实 <venv>/bin/pip 被 kill -9 后 bin/pip 与 pyvenv.cfg 完好、同 venv 重试经本地 wheel 真实装包并 pip.list 读回；unshare -rm 内 64 KiB tmpfs：控制组 ENOSPC + python 直写 Errno 28 + 同 argv ensurepip 失败 → E_INTERNAL；systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 内 ensurepip 真实 OOM（memory.events oom=1 oom_kill=1）→ E_INTERNAL；黑洞代理下真实慢 pip 子进程由 -overlay 注入的 1s 生产 VenvCommandTimeout 终止并回收 → E_UPSTREAM 上限 1s）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 helper_test.go faultExecutor 四类×9 方法与 pip_kill_recovery_test killOnceVenvExec 的 pyop.NewFaultError(kind) 方法级矩阵，只证明 classify() 映射、不证明物理真实性）: helper_test.go:17 FaultKind；helper_test.go:21 NewFaultError；helper_test.go:25 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: ssl: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup/timeout 四类真实注入均已落地（kill：生产 ACMEIssue 拉起的签发命令替身被外部 SIGKILL → E_UPSTREAM signal:killed，既有证书零改动/零落盘；disk：64 KiB tmpfs 真实内核 ENOSPC → 私钥/证书写入失败并回滚，目录零残留；cgroup：systemd 用户 scope MemoryMax=32M 内真实 SelfSign + 内核 OOM SIGKILL；timeout：真实 TLS 握手超时 + 真实慢上游 10s 生产预算），均由 KORE_REAL_FAULT=1 门控；残留合成为 certs.FaultKind 构造注入用例（kill/disk/timeout/cgroup 四类、new_methods_test.go 新方法入口）与 remaining_gaps_test.go 的方法级协议码矩阵，只证明 faultError 映射、不证明物理真实性）: cgroup_test.go:13 certs.FaultC；deploy_fault_test.go:15 certs.FaultK；deploy_fault_test.go:19 certs.FaultK（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: terminal: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/timeout 真实注入已落地（生产 Create 以真实 PTY 拉起 shell 替身、kill -9 后生产 Read 收敛 EOF、Write 回可读域错误「terminal: 会话已关闭」、生产 Wait 回收；64 KiB tmpfs 写满后生产 History 落盘撞内核 ENOSPC → Status 如实披露 errno 原文、终端输入不受阻、session 文件零半写；PTY 从端无读者内核写缓冲打满 → 生产 write 循环回可读 ErrTimeout、部分写契约成立，均由 KORE_REAL_FAULT=1 门控）；cgroup 无生产面；残留合成为 Manager.InjectFault(terminal.Fault*) 四类模拟钩子用例）: cgroup_test.go:21 InjectFault；cgroup_test.go:47 InjectFault；cgroup_test.go:51 InjectFault（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: waf: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类均已真实覆盖：kill（真实 SIGKILL）、超时（真实子进程 sleep 5 + context 100ms 到点杀进程并回收）、磁盘满（真实 /dev/full ENOSPC）、cgroup（真实 MemoryMax=32M OOM），均由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩四方法级 NewFaultError 注入（ADR-0070 B1））: helper_test.go:31 FaultKind；helper_test.go:39 NewFaultError；helper_test.go:119 FaultKind（fault-synthetic-pending.txt）
[WARN] 判据② 合成登记清单陈旧条目: ssh-guard tests/fault/ 已无合成注入迹象（真实注入已补齐？） —— 请从 fault-synthetic-pending.txt 移除（移除后转硬判据：仍合成即 FAIL）
```
