# 18 生产级插件 tests/fault 四类覆盖与真实性独立审计（task-97）

> 审计 agent：`[agent:fault-audit]` · 日期：2026-12-01 · 类型：只读取证（唯一写域 = 本文件）
> 路径约定：`kore/...`、`kore-plugin-<id>/...` 均相对 `/home/pt/Work/GolandProjects/kore-pl`。
> 取证现场：`kore` HEAD `9ef5a1b`（`main`）；18 个插件仓 HEAD 见 §1.3（全部工作树干净，0 改动）。
> 判据：`docs/PLUGIN-CATALOG.md` §6.1 `:90` ②；执行口径 `docs/DECISIONS/0070-waf-product-grade-18-2.md` §2.4 `:105`（四类齐 + 实跑 PASS + 进 CI + 披露合成）；分级名单 `§6.1:85`、ADR-0064 §2.1。
> 纪律：本卡**未**改门禁 / 测试 / 插件仓代码，**未** push、**未** amend；只提交本文件。

## 0. 结论先行

| 项 | 结论 | 一句话依据 |
| --- | --- | --- |
| 四类**齐**（静态：每类 ≥1 个 Test） | **17/18** | 唯一不齐：`dns` 无 cgroup 用例（`grep -rni cgroup tests/fault` 0 命中）。 |
| 四类**真实**（命中被测对象） | **3/18** | 仅 `site`（4/4）、`db-postgres`（2/4）、`dns`（2/4）；其余 15 仓 0 真实注入。 |
| 纯合成仓（四类全是 flag/枚举 → 错误码） | **12/18（66.7%）** | helper 统一 `NewFaultError(kind)` / `InjectFault(...)`，无任何物理故障。 |
| 有物理旁证但不命中被测对象 | **3/18** | `logs`（4 类方法级合成 + 真实 SIGKILL//dev/full//context 旁证）、`ssl`（真实 TLS 握手超时）、`app-deploy`（真实只读数据根）。 |
| 72 个类别格（18×4） | **R 8 / H 7 / S 56 / M 1** | 真实 11.1%、有物理证据 20.8%、纯合成 77.8%、缺失 1.4%。 |
| 实跑 | **17 仓绿 / 1 仓红** | 合计 673 RUN / 1 FAIL：`dns` 在指定 `GOTMPDIR` 下 UDS 路径 109 B > 108 B，`methods_coverage_test.go:400`。 |
| 门禁 ② 假绿灯 | **23/23 production 声明仓全绿** | 门禁只查目录 + `func Test`（`:561-565`），不查四类、不辨真实/合成、**不跑** fault 测试；实测 `presets-check: 8 pass, 0 warn, 0 fail`。 |
| 推荐 | **B（缺类硬 FAIL + 合成 WARN 登记）**，C 作 v1.1 补齐路径，A 待 C 全绿后再收敛 | 见 §6；本卡不实施。 |

**一句话结论**：18 个生产级插件的 `tests/fault/` 已经“目录齐、能跑绿”，但**四类真实注入只有 3 个仓**——门禁 ② 把“有目录”当成了“有故障注入”，在 15 个仓上给出假绿灯，且连 `dns` 的实跑红都看不见。

---

## 1. 判据、口径与取证方法

### 1.1 判据原文

- `PLUGIN-CATALOG.md:85`：生产级要求「边界用例 + 故障注入 + 完整错误处理；`tests/fault/` 必须存在」。
- `PLUGIN-CATALOG.md:90`：② 故障注入通过 =「`kill -9`、超时、磁盘满、cgroup 超限四类各 1 次，行为符合 §8 DoD」。
- `ADR-0070 §2.4:105`：本项目既有执行口径 =「四类齐备 + 实跑 PASS + 进 CI」，并**同时披露合成故障**；不得写成「真实 kill -9 已通过」（§3.1 B1 `:116`）。

### 1.2 真实性分层（本审计新增的判读口径，只为区分证据强弱，不改判据）

| 标记 | 定义 | 判定方法 |
| --- | --- | --- |
| **R** | 真实故障注入**命中被测对象**（真插件进程 / 真实写入路径 / 真实资源限制） | 用例里出现 `syscall.SIGKILL`/`Process.Kill`（对被测二进制）、真实 UDS 握手超时、真实 `ENOSPC`/`EACCES`/`ENOTDIR` 写失败、真实 `ulimit -v`/cgroup 限制 |
| **H** | 合成方法级注入为主，**同文件另有真实 OS 机制旁证**（旁证对象不是被测插件，或类别名不对应） | helper 是 `NewFaultError(kind)`，但文件内真实 kill 子进程 / 写 `/dev/full` / `context.WithTimeout` / `chmod 0555` |
| **S** | 纯合成：测试专用 flag/枚举 → `NewFaultError`，不产生任何物理故障 | helper 只做 `kind → error` 映射；生产路径无真实故障 |
| **M** | 缺失：该类无任何测试 | 文件名 / 测试名 / 注释均无该类 |

> 之所以要分层：`ADR-0070 §3.1 B1:116` 已承认「四类共用 `NewFaultError(kind)`，只验证 `classify()` 的 switch」。本审计把 B1 从 waf 单仓推广到 18 仓做计数，**不重新定义“通过”**。

### 1.3 取证现场与逐仓 HEAD

| 插件 | HEAD | 版本 | 工作树 |
| --- | --- | --- | --- |
| site | `f3243520` | 0.10.2 | 干净 |
| ssl | `8d5ff5e2` | 0.8.1 | 干净 |
| runtime-php | `ae38b11a` | 0.4.0 | 干净 |
| db-mysql | `6566658c` | 0.5.3 | 干净 |
| file | `6bec4645` | 0.3.7 | 干净 |
| backup | `60f9e08e` | 0.6.0 | 干净 |
| cron | `7305ee3d` | 0.9.1 | 干净 |
| logs | `514f6ab5` | 0.5.5 | 干净 |
| monitor | `633ec118` | 0.6.0 | 干净 |
| firewall | `7614bd33` | 0.3.2 | 干净 |
| redis | `21382421` | 0.6.1 | 干净 |
| app-deploy | `b1a6e0b8` | 0.4.2 | 干净 |
| runtime-node | `a526b7b9` | 0.4.2 | 干净 |
| runtime-python | `37e35c37` | 0.5.1 | 干净 |
| db-postgres | `666ae6b8` | 0.6.1 | 干净 |
| dns | `6c21e722` | 0.5.4 | 干净 |
| container | `1bde1468` | 0.6.2 | 干净 |
| waf | `34e10990` | 0.9.0 | 干净 |

索引侧（`kore-plugins/index/plugins.json`）18 仓 `depth_level` 均为 `production`——门禁 ② 的核对面因此覆盖它们（实际覆盖 23 条，见 §4.1）。

### 1.4 实跑命令（逐仓）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-<id>
GOWORK=off GOCACHE=/tmp/gocache-faultaudit GOTMPDIR=/tmp/gotmp-faultaudit \
  go test -count=1 -v ./tests/fault/...
```

`-v` 只用于统计 `=== RUN`；测试集合与任务卡给定命令一致。

---

## 2. 18 行矩阵（四类映射 + file:line + 测试名 + 真实性）

> 每格格式：`文件:行 测试名 · 标记`。行号为 `func Test` 所在行（相对 `<repo>/tests/fault/`）。

| # | 插件 | kill -9 | 超时 | 磁盘满 | cgroup 超限 | 四类 | 真实度 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `site` | `kill_test.go:19 TestFaultKill` · **R** | `timeout_test.go:15 TestFaultTimeout` · **R** | `disk_test.go:19 TestFaultDisk` · **R** | `cgroup_test.go:21 TestFaultCgroup` · **R\*** | 齐 | 4R |
| 2 | `ssl` | `kill_test.go:12 TestFaultKill` · S | `timeout_test.go:14 TestFaultTimeout` · S（`timeout_test.go:27 TestRealHandshakeTimeout` 为真实握手旁证 → H） | `disk_test.go:12 TestFaultDiskFull` · S | `cgroup_test.go:12 TestFaultCgroupLimit` · S | 齐 | 3S+1H |
| 3 | `runtime-php` | `kill_test.go:12 TestKillFault` · S | `timeout_test.go:11 TestTimeoutFault` · S | `disk_test.go:11 TestDiskFullFault` · S | `cgroup_test.go:11 TestCgroupLimitFault` · S | 齐 | 4S |
| 4 | `db-mysql` | `kill_test.go:11 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFullFault` · S | `cgroup_test.go:10 TestCgroupLimitFault` · S | 齐 | 4S |
| 5 | `file` | `kill_test.go:11 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFullFault` · S | `cgroup_test.go:10 TestCgroupLimitFault` · S | 齐 | 4S |
| 6 | `backup` | `kill_test.go:11 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFullFault` · S | `cgroup_test.go:10 TestCgroupLimitFault` · S | 齐 | 4S |
| 7 | `cron` | `kill_test.go:15 TestKillFaultList` · S | `timeout_test.go:16 TestTimeoutFaultList` · S | `disk_test.go:13 TestDiskFullFaultAdd` · S | `cgroup_test.go:15 TestCgroupFaultList` · S | 齐 | 4S |
| 8 | `logs` | `kill_test.go:16 TestFaultKill` · **H** | `timeout_test.go:14 TestFaultTimeout` · **H** | `disk_test.go:15 TestFaultDiskFull` · **H** | `cgroup_test.go:29 TestFaultCgroup` · **H** | 齐 | 4H |
| 9 | `monitor` | `kill_test.go:7 TestKillFault` · S | `timeout_test.go:8 TestTimeoutFault` · S | `disk_test.go:7 TestDiskFault` · S | `cgroup_test.go:7 TestCgroupFault` · S | 齐 | 4S |
| 10 | `firewall` | `kill_test.go:12 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFullFault` · S | `cgroup_test.go:10 TestCgroupLimitFault` · S | 齐 | 4S |
| 11 | `redis` | `kill_test.go:11 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:11 TestDiskFullFault` · S | `cgroup_test.go:10 TestCgroupLimitFault` · S | 齐 | 4S |
| 12 | `app-deploy` | `kill_test.go:10 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFullFault` · S（`artifact_test.go:123 TestUploadDataRootReadOnly` 真实 `chmod 0555` 为旁证 → H） | `cgroup_test.go:10 TestCgroupLimitFault` · S | 齐 | 3S+1H |
| 13 | `runtime-node` | `kill_test.go:11 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFault` · S | `cgroup_test.go:10 TestCgroupFault` · S | 齐 | 4S |
| 14 | `runtime-python` | `kill_test.go:11 TestKillFault` · S（`pip_kill_recovery_test.go:26 TestPipKillThenRetry` 仍用 `NewFaultError`） | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFault` · S | `cgroup_test.go:10 TestCgroupFault` · S | 齐 | 4S |
| 15 | `db-postgres` | `fault_test.go:14 TestKill9` · **R** | `fault_test.go:57 TestTimeout` · **R** | `inject_test.go:111 TestDiskFullFault` · S | `inject_test.go:116 TestCgroupLimitFault` · S | 齐 | 2R+2S |
| 16 | `dns` | `fault_test.go:14 TestKill9` · **R** | `fault_test.go:57 TestTimeout` · **R** | `degrade_test.go:79 TestStateDirUnwritable` · **H**（真实 `chmod 0500`，非 ENOSPC） | **无**（M） | **不齐** | 2R+1H+1M |
| 17 | `container` | `kill_test.go:14 TestKillFault` · S | `timeout_test.go:13 TestTimeoutFault` · S | `disk_test.go:13 TestDiskFault` · S | `cgroup_test.go:13 TestCgroupFault` · S | 齐 | 4S |
| 18 | `waf` | `kill_test.go:10 TestKillFault` · S | `timeout_test.go:10 TestTimeoutFault` · S | `disk_test.go:10 TestDiskFullFault` · S | `cgroup_test.go:10 TestCgroupLimitFault` · S | 齐 | 4S |

**\* site cgroup 的诚实边界**：用 `sh -c 'ulimit -v 32768'` 限制真实插件进程的地址空间（`helper_test.go:12`、`:74`、`:93`），观测进程在预算内退出；**不是 cgroup v2 `memory.max` 写入**（该文件 `cgroup_test.go:5-6` 自述「不写 `/sys/fs/cgroup`」）。按“真实进程限制”记 R，按“字面 cgroup 控制器”仍不成立——与 §6 的方案 A 直接相关。

**合成侧证据（helper 只做 kind → error）**：

| 仓 | 注入点 | 说明 |
| --- | --- | --- |
| runtime-php | `tests/fault/helper_test.go:20` | `phpop.NewFaultError(f.kind, ...)` |
| db-mysql | `tests/fault/helper_test.go:52` | `mysqlop.NewFaultError(...)` |
| file | `tests/fault/helper_test.go:20` | `fileop.NewFaultError(...)` |
| backup | `tests/fault/helper_test.go:22` | `backupop.NewFaultError(...)` |
| monitor | `tests/fault/helper_test.go:32` | `monitor.NewFaultError(...)` |
| firewall | `tests/fault/helper_test.go:20` | `fwop.NewFaultError(...)` |
| redis | `tests/fault/helper_test.go:23` | `redisop.NewFaultError(...)` |
| app-deploy | `tests/fault/helper_test.go:21` | `apop.NewFaultError(...)` |
| runtime-node | `tests/fault/helper_test.go:20` | `nodeop.NewFaultError(...)` |
| runtime-python | `tests/fault/helper_test.go:21` | `pyop.NewFaultError(...)` |
| container | `tests/fault/helper_test.go:22` | `containerop.NewFaultError(...)` |
| waf | `tests/fault/helper_test.go:39` | `wafop.NewFaultError(f.kind, ...)` |
| cron | `internal/croncore/store.go:44` | `InjectFault(FaultX)` 测试钩子（生产类型上导出） |
| ssl | `internal/certs/types.go:198-211` | `faultError(Fault)` 四类 switch；`KORE_FAULT` 运行期可注入（见 §5.3） |
| logs | `internal/logic/fault.go:10-17` | `FaultKill/Timeout/DiskFull/Cgroup → methodErr(...)` |
| db-postgres | `tests/fault/inject_test.go:16` | `pgop.NewFaultError(...)` |
| dns | —— | 无合成注入面（只有真实 kill / 超时 / 只读目录） |

---

## 3. 实跑证据（逐仓退出码 / RUN）

| # | 插件 | exit | RUN | FAIL | SKIP | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | site | 0 | 46 | 0 | 0 | ok |
| 2 | ssl | 0 | 44 | 0 | 0 | ok |
| 3 | runtime-php | 0 | 26 | 0 | 0 | ok |
| 4 | db-mysql | 0 | 58 | 0 | 0 | ok |
| 5 | file | 0 | 68 | 0 | 0 | ok |
| 6 | backup | 0 | 54 | 0 | 0 | ok |
| 7 | cron | 0 | 26 | 0 | 0 | ok |
| 8 | logs | 0 | 15 | 0 | 0 | ok |
| 9 | monitor | 0 | 16 | 0 | 0 | ok |
| 10 | firewall | 0 | 23 | 0 | 0 | ok |
| 11 | redis | 0 | 84 | 0 | 0 | ok |
| 12 | app-deploy | 0 | 24 | 0 | 0 | ok |
| 13 | runtime-node | 0 | 28 | 0 | 0 | ok |
| 14 | runtime-python | 0 | 45 | 0 | 0 | ok |
| 15 | db-postgres | 0 | 7 | 0 | 0 | ok |
| 16 | **dns** | **1** | 16 | **1** | 0 | **FAIL（见 §3.1）** |
| 17 | container | 0 | 54 | 0 | 0 | ok |
| 18 | waf | 0 | 39 | 0 | 0 | ok |
| — | **合计** | — | **673** | **1** | 0 | 17 绿 / 1 红 |

### 3.1 dns 的 1 次红：UDS 路径长度，不是产品逻辑

```text
$ cd kore-plugin-dns
$ GOWORK=off GOCACHE=/tmp/gocache-faultaudit GOTMPDIR=/tmp/gotmp-faultaudit \
    go test -count=1 -v ./tests/fault/...
EXIT=1  RUN=16 FAIL=1
--- FAIL: TestReloadDegradesExplicitly (0.14s)
    --- FAIL: TestReloadDegradesExplicitly/bind9_缺_rndc_时显式要求_root (0.00s)
        methods_coverage_test.go:400: 监听临时 UDS 失败:
          listen unix /tmp/gotmp-faultaudit/TestReloadDegradesExplicitlybind9_缺_rndc_时显式要求_root…/002/kore.sock:
          bind: invalid argument
FAIL	github.com/pengtang1024/kore-plugin-dns/tests/fault	2.928s
```

- 失败路径 **109 字节** > Linux `sockaddr_un.sun_path` 上限 **108 字节**（含 NUL）；`bind(2)` 返回 `EINVAL`，被测试打印为 `invalid argument`。
- 变量是 `GOTMPDIR` 前缀（任务卡指定 `/tmp/gotmp-faultaudit`，比默认 `/tmp` 长 18 B）+ 长子测试名（中文 3 B/字）。
- 敏感性复跑（如实记录）：指定 `GOTMPDIR` 共 5 次，**4 红 1 绿**——首次全量红，随后单跑 1 次绿，再连跑 3 次全红；`GOTMPDIR=/tmp/gt`（短前缀）**2/2 绿**；默认 TMPDIR **绿**（`ok … 2.838s`）。长度处于 108 B 边界时对路径前缀极敏感，故不是稳定通过的用例。
- 定性：**测试对 TMPDIR 长度敏感（P2 测试健壮性缺陷）**，不是 dns 产品逻辑失败；但在任务卡给定环境变量下，它是真实的红——而门禁 ② 完全看不见（§4）。

失败计数口径：本审计的验证动作**已确认失败 1 次 → L0**（未形成同一子目标的重复失败，不升级）。

---

## 4. 判据② 只查目录存在：行号与假绿灯影响面

### 4.1 实现（只读核对）

```text
scripts/presets-check.sh:29  判据② … <插件仓>/tests/fault/ 存在，且含 `func Test` 的 *_test.go（静态核对；
                             实跑由各仓 CI / make check 负责，本门禁不重复跑 go test）
scripts/presets-check.sh:561 fault_root = os.path.join(repo_dir, "tests", "fault")
scripts/presets-check.sh:562 if not os.path.isdir(fault_root):
scripts/presets-check.sh:563     fault_issues.append("判据②不满足：缺 tests/fault/")
scripts/presets-check.sh:564 elif not has_test_func(go_test_files(fault_root)):
scripts/presets-check.sh:565     fault_issues.append("判据②不满足：tests/fault/ 无含 func Test 的 *_test.go")
```

- `go_test_files` 递归收 `*_test.go`（`:427-438`），`has_test_func` 只匹配 `(?m)^func Test`（`:447`）。
- **不查**四类关键词、**不辨**真实/合成、**不跑**任何 fault 测试；`fault_issues` 无 WARN 分支，一律计入 `n_fail`（`:595-597`、`:608`）。
- 与判据① 的不对称：① 有并发证据（`:575`）、四类关键词（`:472-489`）、**静态通过后真跑**（`:582-586`）；② 只有「目录 + 一个 `func Test`」。
- 实测门禁口径（`bash scripts/presets-check.sh`，exit 0）：

```text
[INFO] production 声明核对: 23 条 · 判据①②全满足 23 条（其余为待裁决 WARN 或已 FAIL）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.3s
presets-check: 8 pass, 0 warn, 0 fail
```

> 注意“23 条”不是 18：门禁按 `depth_level=production` 核对，包含 `echo`、`discover`、`process`、`terminal`、`ssh-guard`；产品分级 18 仓是它的子集。引用时不要混用两轴（ADR-0064 §1.5）。

### 4.2 影响面（多少仓四类不齐 / 多少仓假绿灯）

| 维度 | 数量 | 说明 |
| --- | --- | --- |
| 门禁 ② 绿 | **23/23** production 声明仓 | 18 个产品生产级仓全部在内；② 实际是「有目录即有注入」的恒真检查。 |
| 四类**不齐**却绿 | **1/18** | `dns` 缺 cgroup；门禁无感。 |
| 四类齐但**零真实注入**却绿 | **15/18（83.3%）** | 12 仓纯合成 + 3 仓仅物理旁证（ssl/logs/app-deploy）。 |
| **四类真实**（字面口径）却绿 | **3/18** | site（cgroup 为 ulimit 近似）、db-postgres、dns；其余 15 仓按字面口径不成立。 |
| 实跑 **红**却绿 | **1/18** | dns 在指定 `GOTMPDIR` 下 `EXIT=1`；② 不跑测试，红绿灯看不见。 |
| 若 ② 改判“四类齐” | 变红 **1 仓** | dns。 |
| 若 ② 改判“真实注入” | 变红 **17 仓** | 仅 site 过（且 cgroup 仍是 ulimit 近似）。 |

**结论**：假绿灯不是“个别仓偷懒”，而是**判据形态问题**——② 的检查强度低于它声称的判据（`:90` 要求四类各 1 次、行为符合 §8 DoD），且低于同脚本的判据①。`ADR-0070 §3.1 B1` 只登记了 waf 一仓的合成问题；按本审计，**它是 15 仓的系统性缺口**（12 纯合成 + 3 旁证），不是单仓技术债。

### 4.3 与既有审计的关系

- `.agents/verify/production-claim-audit.md`（ADR-0070 §2.4 引用的先例）已记录「13 条是进程内故障旗标……物理上不可能是真实 kill -9 / 磁盘满 / cgroup 超限」——本次把该结论从“13 条”精确到 **18 仓 72 格的 R/H/S/M 分布**，并补上 `dns` 缺类与实跑红。
- 本审计**不推翻** ADR-0070 的分级结论：它按“门禁口径”判 waf 满足并披露 B1，程序上自洽；本审计指出的是**门禁口径本身覆盖不到“真实注入”**，因此不能用 ② 的绿来证明“故障注入已通过（字面）”。

---

## 5. 真实 vs 合成的逐仓证据（关键行）

### 5.1 真实注入（命中被测对象）

| 仓 | 证据 | 说明 |
| --- | --- | --- |
| site | `kill_test.go:28 cmd.Process.Signal(syscall.SIGKILL)`；`helper_test.go:93 ulimit -v`；`disk_test.go:19` 把 `KORE_SITE_CONF_DIR` 指向普通文件（真实 ENOTDIR 写失败）；`timeout_test.go:15` 内核不回 hello | 黑盒真二进制、真 UDS；4/4 类真实（cgroup 为 ulimit 近似）。 |
| db-postgres | `fault_test.go:21 Signal(syscall.SIGKILL)`；`fault_test.go:57 TestTimeout` 真不回 hello、断言 exit 1 | kill/超时真实；disk/cgroup 仍是 `inject_test.go:111/116` 合成。 |
| dns | `fault_test.go:21 Signal(syscall.SIGKILL)`；`fault_test.go:57 TestTimeout`；`degrade_test.go:79 TestStateDirUnwritable` + `:85 os.Chmod(stateDir, 0o500)` | kill/超时真实；disk 用“状态目录只读”替代（真实 EACCES，非 ENOSPC）；cgroup 缺失。 |

### 5.2 物理旁证（真实机制存在，但不命中被测插件）

| 仓 | 证据 | 边界 |
| --- | --- | --- |
| logs | `kill_test.go:35 exec.Command(path,"30")` + `:39 cmd.Process.Kill()`（真实 SIGKILL，但杀的是 `sleep`，不是 logs 插件）；`disk_test.go:33 os.OpenFile("/dev/full")`（真实 ENOSPC，但不是插件写路径）；`timeout_test.go:29 context.WithTimeout(...5ms)`（真实 deadline，但不是插件方法）；`cgroup_test.go:45 os.ReadFile(cgroupMemoryMaxPath())`（只读探测，不是注入） | 四类的**方法级断言全部是 `logic.FaultX` 合成**；旁证只能证明“测试作者懂真实语义”，不能证明插件在真实故障下的行为。 |
| ssl | `timeout_test.go:27 TestRealHandshakeTimeout`（真 TCP 监听、不回 ServerHello，真实握手超时）；其余三类 `certs.FaultKind` 合成 | 真实超时只覆盖 `Verify`，不覆盖四类注入面。 |
| app-deploy | `artifact_test.go:123 TestUploadDataRootReadOnly`（`:125 os.Chmod(root, 0o555)` 真实只读）、`:162`（状态路径被普通文件占用）、`:239`（升级时只读） | 真实写失败覆盖 upload/upgrade；四类命名文件（`disk_test.go:10` 等）仍是合成。 |

### 5.3 合成钩子的“生产可达性”（顺手发现的治理点，非本次判据）

- `ssl`：`config.go:60 fault: os.Getenv("KORE_FAULT")` → `main.go:45 certs.NewService(Options{Fault: ParseFault(cfg.fault)})`。**故障注入钩子随生产二进制发布，且由环境变量触发**；若宿主环境被置 `KORE_FAULT=disk-full`，插件会对所有方法返回伪造错误。风险等级低（需运维权限），但“生产路径永不注入”的注释（`config.go:29`）与实现不完全一致。
- `cron`：`internal/croncore/store.go:44 func (s *Store) InjectFault(...)` 定义在**生产类型**上，无环境变量/JSON 入口，只有测试调用；可接受，但建议 `_test.go` 化或 build tag 隔离。
- `logs`：`internal/logic/types.go:59` 等 `Fault Fault \`json:"-"\``，外部不可触发；做法正确，可作为其他仓的参考。

---

## 6. 方案 A / B / C 对比与推荐（不实施）

| 维度 | **A. 立即 FAIL** | **B. WARN + 登记** | **C. `KORE_REAL_FAULT` 套件** |
| --- | --- | --- | --- |
| 门禁规则 | 四类齐 + 真实注入 + 实跑，缺一即 FAIL | 缺类 FAIL（或按清单 WARN）、合成为 WARN 并登记 pending；② 增加实跑 | 现有合成套件保留；真实注入套件由 env 开关，CI/nightly 在特权环境跑 |
| 今日阻断面 | 真实轴 17/18 红；仅缺类轴 1/18 红 | 存量 0 红（登记），新增不一致 1 红（dns 若按缺类硬判） | 默认 0 红（不跑真实套件） |
| 检出能力 | 最强 | 中：把缺口可见化、可追踪，但不改变物理面 | 强（真实注入），但**默认不跑 = 默认未验证** |
| 实施成本 | 极高：18 仓各自搭真实 harness（SIGKILL/UDS 超时/ENOSPC/cgroup2）+ 特权 CI | 低：复用 `BOUNDARY_CATEGORIES` 同构逻辑 + 一个 `fault-pending.txt`，② 增加 `go test ./tests/fault/` 真跑 | 高：同 A 的 harness，另加 env 开关、CI 特权（root、cgroup 委派）、18 仓维护 |
| 与既有先例 | 与 ADR-0070 §2.4 冲突（它已接受“四类齐+实跑+披露合成”） | 与 `boundary-pending.txt`、`depth-level-pending.txt` 同构（分层上线、存量 WARN、新增 FAIL） | 与 ADR-0070 B1「补齐真实注入后再升级口径」同构 |
| 对 18/2 分级 | 迫使 17 仓降级或无限期挂起，实质推翻 ADR-0070 | 不改分级，只登记债 | 不改分级，产出证据 |
| 治理风险 | 为过门禁改测试/伪造真实注入；release 阻断 | WARN 疲劳，债可能长期不还 | “写了不跑”的假证据；特权 CI 难复现 |
| 推荐度 | 现在否；C 全绿后再评估 | **✅ 立即采用** | **✅ v1.1 并行补齐** |

### 推荐（分两段）

1. **现在：B（并把 A 的“缺类硬失败”并入）**——② 从「目录 + `func Test`」升级为「四类各 ≥1 测试 + `go test ./tests/fault/` 实跑」；四类齐但合成 → WARN + 登记 `scripts/fault-pending.txt`（每仓 owner + 复审条件 + 真实化缺口），缺类或新增不一致 → FAIL；存量按清单 WARN，不豁免。理由：与判据① 的分层上线同构，能立刻把 dns 的缺类与红暴露出来，同时不把 15 个仓一夜打红、不推翻 ADR-0070 的 18/2。
2. **v1.1：C 作为补齐路径**——每仓加 `KORE_REAL_FAULT=1` 的真实套件（SIGKILL、真 UDS 超时、真实 ENOSPC/只读、cgroup v2 或 ulimit），在 nightly/release gate 跑；全绿后把“真实注入”从 WARN 升为 FAIL（即 A 的收敛形态）。
3. **不建议现在直接 A**：按字面口径只有 `site` 接近（且 cgroup 仍是 ulimit 近似），A 会让 17 仓红；这不是“更严格”，而是把一个**产品分级裁决**（是否接受合成为 ② 的口径）塞进脚本，超出本卡写域，也与 ADR-0070 §2.4 的现行裁决冲突。

> 本卡**不实施**任何门禁改动；以上仅为审计建议。

---

## 7. 风险与遗留

| 级别 | 项 | 证据 | 建议 |
| --- | --- | --- | --- |
| P1 | 判据② 无运行面 | `presets-check.sh:561-565`；实测 dns `EXIT=1` 仍 23/23 全绿 | ② 增加 `go test ./tests/fault/ -count=1`（复用 ① 的 `BOUNDARY_TEST_TIMEOUT` 模式） |
| P1 | 15 仓真实注入空白（B1 系统性） | §2 矩阵、§5.2 | 登记 + C 补齐；对外文档不得写“真实 kill -9 已通过” |
| P2 | dns fault 套件对 TMPDIR 长度敏感 | 109 B > 108 B，`methods_coverage_test.go:400`，指定 `GOTMPDIR` 下 4/5 红 | 该用例改用短目录名 / `os.Chdir` / 短 socket 名；属测试缺陷，不改产品 |
| P2 | ssl `KORE_FAULT` 生产可达 | `config.go:60`、`main.go:45` | build tag 隔离，或启动期拒绝非空并告警 |
| P3 | dns Makefile 自定义“四类”口径 | `kore-plugin-dns/Makefile:101`「kill / 握手超时 / 状态目录不可写 / 依赖缺失降级（四类）」 | 与 CATALOG §6.1 对齐，避免第二套“四类”定义 |
| P3 | db-postgres / dns fault 包注释仍写“基础级…两类” | `fault_test.go:1`（两仓同文） | 升生产级时同步注释，避免误读覆盖范围 |

---

## 8. 复现命令

```bash
# 逐仓实跑（本报告 §3 数字）
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-<id>
GOWORK=off GOCACHE=/tmp/gocache-faultaudit GOTMPDIR=/tmp/gotmp-faultaudit \
  go test -count=1 -v ./tests/fault/...

# dns 长度敏感性对照
GOWORK=off GOCACHE=/tmp/gocache-faultaudit GOTMPDIR=/tmp/gt go test -count=1 ./tests/fault/...
GOWORK=off GOCACHE=/tmp/gocache-faultaudit go test -count=1 ./tests/fault/...

# 门禁假绿灯（只读；会跑 23 仓 boundary 测试，约 25 s）
cd /home/pt/Work/GolandProjects/kore-pl/kore
bash scripts/presets-check.sh

# 矩阵取证
grep -rn '^func Test' <repo>/tests/fault --include='*.go'
grep -rn 'NewFaultError\|InjectFault' <repo>/tests/fault --include='*.go'
```

---

## 9. 计数附录

- 四类格总数：18 × 4 = **72**。
- R：site 4 + db-postgres 2 + dns 2 = **8**（11.1%）。
- H：ssl 1 + logs 4 + app-deploy 1 + dns 1 = **7**（9.7%）。
- M：dns cgroup = **1**（1.4%）。
- S：72 − 8 − 7 − 1 = **56**（77.8%）。
- 有物理证据（R+H）：**15/72 = 20.8%**；纯合成 **77.8%**。
- 按仓：全真实 1（site）／部分真实 2（db-postgres、dns）／仅旁证 3（ssl、logs、app-deploy）／纯合成 12。
- 实跑：18 仓，**673 RUN / 1 FAIL / 17 绿**。
