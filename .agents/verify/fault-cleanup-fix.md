# 故障注入 scope 清理根治 · fault-cleanup-fix

- 执行时间：2026-12-01 21:45–22:40 +08:00
- 任务来源：用户 2026-12-01「一直 OOM 不先处理下吗」；由 lead 派发至 `[agent:fault-cleanup-fix]`
- 前置：存量清理已完成（`task-oom-cleanup-r25`，脚本 `kore/scripts/fault-test-cleanup.sh`）；本卡治**产生源**
- 写域：`kore-plugin-*/tests/fault/**`、`kore/scripts/**`、本报告
- 纪律：**只做清理收尾与 unit 命名**；未放宽任何故障断言、未删用例、未改判据

---

## 1. 根因复核（与前卡结论一致，并补充第三条）

| # | 根因 | 复核结果 |
| --- | --- | --- |
| 1 | 无 `--unit` 的 `systemd-run --scope` → 自动生成 `run-p<pid>-i<n>.scope`，不可枚举、无从清理 | **确认**。dns/echo/firewall 三仓共 4 处探测与主 scope 无命名 |
| 2 | `--collect` 只回收 cgroup，**不清 failed 记账** | **确认**。cron/file/monitor/redis/ssh-guard/waf 等 8 仓有 `--unit` 但无 `reset-failed` |
| 3 | **新增**：`defer os.RemoveAll` 遇 `os.Exit` 不执行 → `/tmp` 临时目录泄漏 | **确认**。echo `TestMain` 泄漏 10 项 `echo-fault-*`；ssh-guard `buildPlugin` 从不删目录，泄漏 14 项 `ssh-guard-fault-*` |

第 3 条是 dry-run 时实测暴露的（`/tmp/echo-fault-*` 有 10 项、`/tmp/ssh-guard-fault-*` 有 14 项），属同一类「测试收尾不闭环」，一并根治。

---

## 2. 全仓盘点

盘点范围：`kore-plugin-*/tests/fault`、`kore/internal/**`（`kore/tests` 不存在，本仓无该目录）。

| 仓 | 有 `--scope` | 有 `--unit` | 原有 reset-failed | 缺什么 | 本次处理 |
| --- | :---: | :---: | :---: | --- | --- |
| kore-plugin-dns | 1 | **0** | 0 | 无命名 + 无 reset | 命名 + 登记收尾 |
| kore-plugin-echo | 1 | **0** | 0 | 无命名 + 无 reset + tmp 泄漏 | 命名 + 收尾 + tmp 修复 |
| kore-plugin-firewall | 1 | **0** | 0 | 无命名（替身脚本内）+ 无 reset | 命名 + 登记收尾 |
| kore-plugin-container | 1 | 1 | **0** | 无 reset（`stop` 不清记账） | `stopScopeUnit` 补 reset |
| kore-plugin-cron | 1 | 1 | **0** | 无 reset | 命名统一 + 登记收尾 |
| kore-plugin-db-mysql | 1 | 1 | **0** | 无 reset | 命名统一 + 登记收尾 |
| kore-plugin-file | 1 | 1 | **0** | 无 reset | 命名统一 + 登记收尾 |
| kore-plugin-monitor | 1 | 1 | **0** | 无 reset | 命名统一 + 登记收尾 |
| kore-plugin-redis | 1 | 1 | **0** | 无 reset + 残留断言绑死旧前缀 | 命名统一 + 收尾 + 断言同步 |
| kore-plugin-ssh-guard | 1 | 1 | **0** | 无 reset + build 目录泄漏 | 命名统一 + 收尾 + tmp 修复 |
| kore-plugin-waf | 1 | 1 | **0** | 无 reset | 命名统一 + 登记收尾 |

已达标（未改）：`app-deploy`、`backup`、`db-postgres`、`logs`、`runtime-node`、`runtime-php`、`runtime-python`、`ssl`（均有命名 + reset-failed）。
无 scope 创建点（未改）：`discover`、`integrity`、`process`、`site`、`terminal`、`sysconfig`。

**合计：11 仓需改，23 处 scope 创建点；另发现 `kore-plugin-service` 非本任务对象（见 §7 残余）。**

---

## 3. 改动清单

统一收口方式：每仓新增 `tests/fault/scope_cleanup_test.go`（包内共享 helper），提供
`newFaultScopeUnit`（统一命名）、`registerFaultScopeCleanup`（登记 + reset-failed + 残留断言）、
`sweepFailedFaultScopes`（TestMain 兜底）。

| 仓 | 文件 | 改动 | 为什么不是放宽 |
| --- | --- | --- | --- |
| dns | `cgroup_test.go` | 探测与主 scope 加 `--unit` + 登记收尾 | 只加命名与清理；OOM 断言（SIGKILL/退出码）逐字未动 |
| echo | `cgroup_test.go`、`helper_test.go` | 同上；`defer os.RemoveAll` → 显式 `cleanupTemp()` 覆盖全部退出路径 | 只改清理路径；断言未动；tmp 清理不参与判定 |
| firewall | `real_cgroup_test.go` | 替身脚本模板加 `--unit=%s`；探测加命名；过期注释「落在 run-p*.scope 内」改准 | unit 名仍从 `/proc/<pid>/cgroup` 直读取证，**不**从脚本回传；断言链 6 条未动 |
| container | `real_cgroup_test.go` | `unitBase` 用统一命名；`stopScopeUnit` 在 `stop` 后补 `reset-failed` | `stop` 原本就只停单元，补 reset 不动任何断言 |
| cron | `real_cgroup_test.go`、`main_test.go` | 两处 scope 统一命名 + 登记；TestMain 加 sweep | 五条内核证据断言逐字未动 |
| db-mysql | `real_cgroup_test.go`、`helper_test.go` | `cgroupUnitName` 走统一命名；cleanup 补 reset + 残留断言；TestMain 加 sweep | OOM 归因、`requireScopeGone`、错误码断言未动 |
| file | `real_cgroup_test.go` | 三处 scope 统一命名 + 登记 | 证据链断言未动 |
| monitor | `real_cgroup_test.go` | 两处 scope 统一命名 + 登记 | 采样/PID 证据断言未动 |
| redis | `real_cgroup_test.go` | 两处 scope 统一命名 + 登记；`realCgroupUnitPrefix` 改为引用 `faultScopeUnitPrefix`；残留断言改为按本进程 pid 精确判定 | **关键**：若不同步前缀，残留断言会扫空变「永远通过」= 放宽。改为同一常量 + 本进程 pid 匹配，判定更精确（原先「全前缀非空即红」会误伤并发跑） |
| ssh-guard | `cgroup_test.go`、`fault_test.go` | `cgroupScopeUnit` 走统一命名并登记；`realCgroupReason`/`realOOMScopeReason` 传 `t`；`buildPlugin` 目录登记给 TestMain 清理 | 三个子用例断言未动（pids 限制、合成 OOM、真实 OOM） |
| waf | `real_fault_helper_test.go` + 4 个调用文件 | `realFaultChannel` 加 `t` 字段；两处 scope 统一命名 + 登记 | OOM/超时/kill 断言未动 |

`kore/scripts/fault-test-cleanup.sh`：新增 `/tmp/kore-ui-shot.*`、`/tmp/dbui-e2e.*` 前缀；
新增 `cleanup_orphan_isolation`——只杀 exe 落在上述两个前缀下且名为 kored 的孤儿进程，
**绝不碰** `system.slice/kore.service` 主实例。

### 为什么统一 helper 而不是跨仓共享包
各插件仓是独立 Go module（`module github.com/pengtang1024/kore-plugin-*`），
**无 `go.work`**，各仓 `AGENTS.md` 明确「不提交 go.work 与跨仓 replace」。
跨仓共享需改 11 份 `go.mod`，超出「清理收尾」边界，故按每仓同一套 helper 落地（代码逐字一致，仅前缀常量不同）。

---

## 4. 可复现验证

环境：`GOCACHE=/tmp/gocache-fcl GOTMPDIR=/tmp/gotmp-fcl`。

### 4.1 默认模式（无 KORE_REAL_FAULT）

```
BEFORE failed=0
default dns exit=0        default file exit=0
default echo exit=0       default monitor exit=0
default firewall exit=0   default redis exit=0
default container exit=0  default ssh-guard exit=0
default cron exit=0       default waf exit=0
default db-mysql exit=0
AFTER-default failed=0
```

### 4.2 真跑模式（KORE_REAL_FAULT=1）

```
real dns exit=0        real file exit=0
real echo exit=0       real monitor exit=0
real firewall exit=0   real redis exit=0
real container exit=0  real ssh-guard exit=0
real cron exit=0       real waf exit=0
real db-mysql exit=0
AFTER-real failed=0
TMP=0
```

**failed scope 增量：0 → 0，增量 = 0。** `/tmp` 测试残留：29 项 → 0 项。

### 4.3 单点真跑证据（摘自 -v 输出）

- dns：`kore-test-dns-cg-<pid>-2.scope` 内 `memory.max` 收紧后大请求 → 插件 SIGKILL
- firewall：`kore-test-firewall-standin-<pid>-2.scope`，`memory.max=33554432`，2.09s 返回 `E_UPSTREAM`，journal 有 OOM 原文，`LoadState=not-found`
- container：`kore-test-container-oom-<pid>-1.scope`，hog 被 SIGKILL，`LoadState=not-found`
- cron：`kore-test-cron-cgroup-oom-<pid>-2.scope`，退出码 137，`oom_kill=1`，无残留
- db-mysql：两个用例均 `LoadState=not-found`，journal 有 `Failed with result 'oom-kill'`
- redis：`kore-test-redis-oom-<pid>-2.scope`，替身 SIGKILL，无残留
- ssh-guard：三子用例全过，journal 记录 `kore-test-ssh-guard-cgroup-oom-<pid>-4.scope`
- waf：`kore-test-waf-real-oom-<pid>-2.scope`，`memory.max=33554432`，SIGKILL

---

## 5. 为什么不是放宽判据（逐条对抗）

| 潜在质疑 | 事实 |
| --- | --- |
| 加 `--unit` 会削弱断言？ | 断言读的是**内核事实**（`/proc/<pid>/cgroup`、`memory.max`、journal、退出信号），不读 unit 名是否等于某字符串；firewall 尤其如此——unit 名仍从 cgroup 路径直读 |
| reset-failed 失败被吞掉会掩盖问题？ | 收尾刻意不 fail 测试（收尾属基础设施）。但**新增了验收断言** `assertNoOwnFailedScopes`：收尾后本进程的 unit 若仍在 failed 列表，`t.Errorf` 打红。净效果是**比原先更严** |
| redis 残留断言改动是否放宽？ | 相反：原先「同前缀任何单元非空即红」（会因并发跑误伤，也会在改名后扫空而永远通过）；现在绑定同一前缀常量 + 本进程 pid 精确匹配，**不会扫空、不会误伤** |
| 临时目录清理是否影响判定？ | 不影响。tmp 清理在 TestMain 退出路径，与用例断言无交集 |
| 是否删了用例 / 改了判据？ | 无。`git diff` 全部为新增命名、收尾、注释；零删除断言、零跳过、零 `t.Skip` 新增 |

---

## 6. 退出码与 commit

- 默认模式 11/11 exit 0；真跑模式 11/11 exit 0
- failed scope 增量 = 0；`/tmp` 残留 = 0
- 主实例 PID 3739451（`kore/bin/kored serve --config .kore-local.yaml`）全程存活未触碰
- commit sha：见 §8 回填

---

## 7. 残余与未覆盖（事实边界，不掩盖）

1. **`kore/tests` 不存在**：任务书写域含 `kore/tests/**`，本仓无该目录，故无改动。对应的 kore 侧真实故障用例在 `kore/internal/core/filewrite/realfault_integration_test.go`（已有 `--unit` + `reset-failed`），本次未改。
2. **`kore-plugin-service` 未纳入**：该目录**无 `.git`**、文件每分钟都在变（另一 agent 正在实时创建），非本任务对象。我在调查初期误写入过一份 helper，**已确认内容为我所写并删除**，未留痕迹。其 `tests/fault/cgroup_test.go` 仍有 2 处无 `--unit` 的 `--scope` 探测，待该仓稳定后由 owner 处理。
3. **cron `TestRealTimeoutSlowCommandManualRun` 存在既有 flaky**：并发 3 路 × 10 轮压测下，改动后 2/30 失败、**stash 掉本次改动后的基线 1/30 也失败**（同一断言 `requireProcessReaped`）。即与本次改动无关，属被测超时回收路径在负载下的竞态。串行验收口径 3/3 全过。未改该判据。
4. **`/tmp/waf-e2e-bin-*` 5 项权限不足**清理脚本跳过（属其它 agent 的构建产物，`rm` 被拒）。源在 `kore-plugin-waf/tests/e2e/harness_test.go` 的 `defer os.RemoveAll` + `os.Exit` 组合（与 echo 同类问题），但 `tests/e2e` 超出本卡写域，未改。
5. **dbui E2E 无法定位源头**：全仓 grep `dbui-e2e` 只命中本仓验收文档，**无任何代码创建该前缀目录**；本仓唯一起隔离 kored 实例的 `kore/scripts/ui-shot.sh` 自带完整 trap 收尾（TERM→KILL→wait→`rm -rf`）。当前 `/tmp/dbui-e2e.*` 为 0 项、无孤儿进程。已在清理脚本中补该前缀兜底 + 孤儿进程回收，但**无法声称修好了不存在的创建源**。
6. **未 push / 未 amend / 未 `git add .`**：按纪律执行。

---

## 7.5 提交后复跑（最终验收）

提交完成后再次全量复跑 `KORE_REAL_FAULT=1 go test ./tests/fault/...`（11 仓）：

```
FINAL-RECHECK before_failed=0
real dns exit=0        real file exit=0
real echo exit=0       real monitor exit=0
real firewall exit=0   real redis exit=0
real container exit=0  real ssh-guard exit=0
real cron exit=0       real waf exit=0
real db-mysql exit=0
FINAL-RECHECK after_failed=0 delta=0
TMP=0
```

即：提交后的代码在真跑模式下 11/11 exit 0，failed scope 增量仍为 0，`/tmp` 残留为 0。

---

## 8. commit 清单

全部 `git commit -s`（签 DCO），精确 `git add <file>`，未 push、未 amend、未 `git add .`。

| 仓库 | commit | 分支 |
| --- | --- | --- |
| kore | `e038bd6` | main |
| kore-plugin-dns | `4d170ef` | develop |
| kore-plugin-echo | `f84312a` | main |
| kore-plugin-firewall | `fcaea36` | main |
| kore-plugin-container | `a971083` | develop |
| kore-plugin-cron | `61d07ec` | develop |
| kore-plugin-db-mysql | `4026a33` | develop |
| kore-plugin-file | `3a9c099` | develop |
| kore-plugin-monitor | `ce0f916` | develop |
| kore-plugin-redis | `4f61efe` | develop |
| kore-plugin-ssh-guard | `432ecd5` | develop |
| kore-plugin-waf | `d828b35` | develop |

提交后核对（`git show --stat`）：每个提交只含 `tests/fault/**`（kore 含 `scripts/fault-test-cleanup.sh` + 本报告），无夹带他人改动。

### 提交后观察到的并发写入（未提交，留给对应 owner）

- `kore-plugin-firewall/tests/fault/real_cgroup_test.go`：文件 mtime 22:40:53，晚于我的提交 22:40:07；diff 为 wrapper 增加 `--quiet --collect`。
- `kore-plugin-container/tests/fault/real_cgroup_test.go`：文件 mtime 22:42:34，晚于我的提交 22:40:15；diff 为替身脚本增加 `--collect`（两处）。

两处均为其他 agent 的在途改动，**我不替他人提交**；我的提交已包含 `--unit` 命名与收尾，与这些改动方向一致（`--collect` 回收 cgroup + 我的 `reset-failed` 清记账，正好互补）。
