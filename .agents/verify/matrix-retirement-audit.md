> 状态: 已完成（只读取证）· 归属: matrix-audit（task-178）· 更新: 2026-12-01
> 纪律: **只读取证**——未改任何 `tests/`、门禁脚本、清单文件；唯一写域本文件。行号基准：`kore` 仓内文件相对 `kore/`，兄弟仓文件相对 `/home/pt/Work/GolandProjects/kore-pl`。
> 判据真源: docs/PLUGIN-CATALOG.md §6.1（四类各 1 次）· docs/DECISIONS/0072-fault-gate-b.md（方案 B）· scripts/fault-synthetic-pending.txt（20 行登记）

# task-178 · G-20 判据② 合成矩阵退役审计（matrix-retirement-audit）

## 0. 结论摘要

| 项 | 结论 |
| --- | --- |
| 审计规模 | 22 仓 = 18 产品级 + `discover` / `process` / `terminal` + `ssh-guard`；`site` / `dns` 核实**零合成命中**（与登记「无合成」一致，见 §3.19–3.20） |
| 登记一致性 | 20 条登记中 **18 条与现状一致**；2 条有口径问题（`db-postgres`「四方法级」表述歧义、`waf` 行文低估 p1 合成面，见 §3.6 / §3.18）；`ssh-guard` 的 `certs.Fault*` 检测词实际**零命中**（命中面是自述词「合成桩×4 + 不是真实×1」，登记行文本就如此表述，一致，见 §3.17） |
| 三选一分布 | ① golden-fixture **10 仓** · ② 共享契约化 **6 仓**（含 db-mysql 已成、0 成本）· ③ 保留登记 **4 仓** |
| 总成本 | ① ≈7 人日 + ② ≈3.5 人日 + ③ ≈0.25 人日 ≈ **10.5–11 人日**，分 4 批进 v1.1（§4.2–4.3） |
| 红线 | 删行前必须有等价或更强锁定（§4.4）；缺类判据不得因删行变松；检测词调整必须走 ADR-0072 §7.4 复审 |

一句话结论：合成矩阵的剩余价值是「方法级 × 四类 classify() 映射锁」——10 仓为测试专用注入 API 且四类真实注入已落地，可走 golden-fixture 把登记行退役为硬判据；6 仓因存在无生产面类别或矩阵含行为语义宜契约同源化、行保留；4 仓（cron / logs / terminal / ssh-guard）锁独立行为或通道语义，登记保留到 v1.1 收口裁决。

## 1. 判据锚点

### 1.1 检测面（本审计「命中」的口径）

`scripts/presets-check.sh:607-610`：

```
NewFaultError | InjectFault | KORE_FAULT | FaultKind | faultError( |
(certS|logic).Fault[A-Z]（正则原文 (?:certs|logic)\.Fault[A-Z]）| FaultKilled | 合成故障 | 合成桩 | 不是真实
```

- 扫描面 = `tests/fault/` 全部文件（`synthetic_hits`，presets-check.sh:641-652，file:line 采样上限 3 条）。
- 分层（ADR-0072 §1.1-c，0072-fault-gate-b.md:26、:30）：已登记 → WARN；未登记 → FAIL；陈旧 → WARN 提示移除；**清单不是放行名单，是带 v1.1 期限的债务登记**。
- ADR-0072 §6（:151）已声明关键词只是辅助面、人工审计是第二道闸——本审计即该闸的产物。审计中发现的检测盲区实例：`waf` 的 `l7_fault_test.go`（L7 故障回滚用例，注入走 env 函数）**零检测词命中**，佐证「未命中 ≠ 不存在合成」。

### 1.2 db-mysql faultContract 先例（选项 ② 的范式，全部已实现）

三件套（kore-plugin-db-mysql 仓）：

1. **契约唯一真源**：`tests/fault/helper_test.go:176-205` 定义 `faultContract{code, fragments}` 与 killContract / diskContract / timeoutContract / cgroupContract 四常量；`assertFaultContract`（helper_test.go:209-219）被合成与真实两侧共用；矩阵 runner `assertFault`（helper_test.go:222-237）对 13 方法逐格断言（methods 表 helper_test.go:161-173）。
2. **真实链路同契**：`tests/fault/errcontract_test.go:1-91` 三向契约（不依赖 KORE_REAL_FAULT）：TestErrorContractSignaled（:43，真子进程 `kill -9 $$` → killContract）、TestErrorContractENOSPC（:59，真子进程 ENOSPC stderr → diskContract + 零半写断言 :71-73）、TestErrorContractOrdinaryFailure（:78，负向对照防分支误判扩大）。real 四条真实用例全部引用同一契约对象：real_kill_test.go:55、real_disk_test.go:133、real_timeout_test.go:60、real_cgroup_test.go:311（真实 cgroup OOM 由内核 SIGKILL 终结，归 killContract）。
3. **生产侧双路径同文案**：`internal/mysqlop/errors.go:57-67` `signalTerminationMessage`——真实路径的信号号来自子进程 WaitStatus、合成路径固定 SIGKILL=9，两路径共用同一文案函数；合成 kill 分支 call.go:119-123 引用之；`diskFullMessage`（errors.go:69-77）同理被合成 disk 分支（call.go:128-130）与真实 ENOSPC 共用。

→ **② 的含义**：合成矩阵保留（检测词仍命中 → 登记行保留），但断言面与真实用例同源——任一侧改文案/改码，另一侧立刻变红。债务从「平行虚构世界」收敛为「同一契约的两条证据路径」。

## 2. 总览表（22 仓）

矩阵规模列的「N 方法×4 类」= 合成矩阵 cell 数；断言数 = `t.Fatal*/t.Error*` 出现次数（含真实用例）；命中数 = FAULT_SYNTHETIC_RE 全量匹配次数（非采样）。

| # | 仓 | 合成矩阵规模 | 命中 | 断言 | 真实注入现状（KORE_REAL_FAULT 门控） | 登记核对 | 建议 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | app-deploy | 3 方法×4 类 = 12 cell | 8 | 126 | 四类全落地（6 真实用例） | 一致 | ① |
| 2 | backup | 12 方法×4 类 = 48 cell | 13 | 77 | 四类全落地（5 真实用例） | 一致 | ① |
| 3 | container | 12 方法×4 类 = 48 cell | 15 | 73 | kill/timeout/cgroup 真实；**disk 无生产面未落地** | 一致 | ② |
| 4 | cron | Store.InjectFault 矩阵（List/Add/Remove/Run/toggle/HTTP/plugin-add） | 32 | 144 | 四类全落地（6 真实用例） | 一致 | ③ |
| 5 | db-mysql | 13 方法×4 类 = 52 cell | 6 | 75 | 四类全落地（11 真实用例）+ 契约同源已成 | 一致 | ②（已成范式） |
| 6 | db-postgres | 12 方法×4 类 = 48 cell | 16 | 86 | 四类全落地（fault_test 真实 kill/超时 + 5 real_*） | **歧义**（行文「四方法级」） | ① |
| 7 | discover | 3 方法×4 类 = 12 cell | 4 | 40 | kill/timeout 真实；**disk/cgroup 无生产面** | 一致 | ② |
| 8 | file | 13 方法×4 类 = 52 cell | 22 | 113 | 四类全落地（6 真实用例） | 一致 | ① |
| 9 | firewall | 4 方法×4 类 = 16 cell | 3 | 65 | 四类全落地（7 真实用例） | 一致 | ① |
| 10 | logs | logic.Fault* 旗标，9 个方法入口 checkFault | 18 | 139 | 四类全落地（9 真实用例） | 一致 | ③ |
| 11 | monitor | 2 方法×4 类 = 8 cell | 6 | 73 | 四类全落地（4 真实用例） | 一致 | ① |
| 12 | process | 5 方法×4 类 = 20 cell | 7 | 43 | kill/disk 真实；**cgroup/timeout 无生产面** | 一致 | ② |
| 13 | redis | 19 方法×4 类 = 76 cell | 3 | 101 | 四类全落地（7 真实用例） | 一致 | ① |
| 14 | runtime-node | 5 方法×4 类 = 20 cell | 7 | 54 | 四类全落地（commit f62ab32，verify/rnode-real.md） | 一致 | ① |
| 15 | runtime-php | 5 方法×4 类 = 20 cell（+ classifyGuard 面） | 7 | 85 | 四类全落地（8 真实用例） | 一致 | ① |
| 16 | runtime-python | 9 方法×4 类 = 36 cell（+ pip_kill 矩阵） | 12 | 105 | 四类全落地（6 真实用例） | 一致 | ① |
| 17 | ssh-guard | UDS 507 通道桩 ×4 + synthetic OOM 分支 | 5 | 155 | disk/cgroup 已转真实（内嵌在 cgroup/diskfull 测试内） | 一致（certs.Fault* 零命中，靠自述词） | ③ |
| 18 | ssl | certs.Options{Fault}，19 方法面 × 四类（非均匀） | 25 | 146 | 四类全落地（3 real_* + 2 内嵌真实） | 一致 | ② |
| 19 | terminal | Manager.InjectFault 四类钩子，方法级行为矩阵 | 22 | 126 | kill/disk/timeout 真实；**cgroup 无生产面** | 一致 | ③ |
| 20 | waf | 4 方法×4 类 = 16 cell（+ p1/l7 故障回滚面） | 8 | 125 | 四类全落地（4 真实用例） | **低估**（行文未含 p1 合成） | ② |
| 21 | site | 无合成 | 0 | — | 四类全真实（cgroup 为 ulimit 近似，ADR-0072 §2.2） | 不在清单 = 正确 | 无动作 |
| 22 | dns | 无合成 | 0 | — | kill/超时真实；磁盘为只读 EACCES 旁证；**cgroup 缺类 = 已知 FAIL**（ADR-0072 §2.2/§6） | 不在清单 = 正确 | 无动作（cgroup 缺类是另一张卡） |

实跑基线（ADR-0072 §2.1，2026-12-01）：`presets-check: 8 pass, 20 warn, 2 fail`，23 仓 `go test` PASS 23 / FAIL 0 / 累计 24.6s；18 产品仓实跑合计 673 RUN / 0 FAIL。

## 3. 逐仓盘点与建议

> 每仓给出：矩阵盘点（file:line）→ 登记行核对 → 建议（①/②/③）+ 改造点 / 成本 / 风险。
> ①/②/③ 判据（本次审计使用，落地卡必须复用）：**① 必要条件** = fault 构造 API 测试专用（生产零构造点）+ 有生产面的类别真实注入已落地 + 矩阵为纯映射；**②** = 存在无生产面类别（该类 cell 无法 golden 化）或矩阵/行为面与真实侧有同源化基础；**③** = 合成面为生产嵌入式 API（删除即生产手术）或矩阵锁独立行为语义（恢复 / 回滚 / 半写防护 / 通道语义）。

### 3.1 app-deploy —— ①

- **矩阵盘点**：methods 表 `kore-plugin-app-deploy/tests/fault/helper_test.go:63-71`（deploy / list / remove，3 方法）；faultExecutor（NewFaultError 构造点 :21-41）；assertFault（:86）；四类入口 kill_test.go:10 / timeout_test.go:10 / disk_test.go:10 / cgroup_test.go:10。命中 8 处全在 helper_test.go（:17 FaultKind + :21-41 NewFaultError）。
- **真实侧**：real_kill_test.go:35（docker ps 替身被 SIGKILL → E_UPSTREAM + "signal: killed"，断言 :50）、real_disk_test.go:48（64 KiB tmpfs ENOSPC）、real_cgroup_test.go:307（systemd scope OOM）、real_timeout_test.go:83/:160（生产 exec.CommandContext 以 1s 最小预算终止替身；DefaultTimeout=300s 为常量 internal/apop/types.go:30，1s 仅测试构建 -overlay 注入，real_timeout_test.go:5-9 注释明示）。
- **登记核对**：✅ 一致（3 方法×四类 apop.NewFaultError；DefaultTimeout/overlay 表述与代码相符）。
- **建议 ①**：删 `internal/apop/types.go` 的 FaultError/NewFaultError/FaultKind（唯一构造点为测试 faultExecutor）+ classify 的 FaultError 四分支（internal/apop/call.go:95-107）；矩阵改「golden 重放」——real_* harness 加捕获模式（KORE_GOLDEN_CAPTURE=1 写 testdata/fault-golden/<kind>.json），常开矩阵用例反序列化 golden 错误对象经 stub executor 注入 apop.Call，断言协议码与片段。**成本 ≈0.5 人日**（12 cell，小矩阵）。**风险**：golden 文本须归一化（code + 稳定片段，不整段比对）；四类关键词命中面改由 real_* 文件名/内容承接，删行前需跑 presets-check 确认四类仍命中。

### 3.2 backup —— ①

- **矩阵盘点**：faultExecutor 11 个执行面方法（helper_test.go:22-56）；methodsFor 动态构造 12 行方法表（helper_test.go:126-154：create/list/restore/delete/verify/retention/stats/download/upload-begin/jobs/schedule-set/schedule-get）；assertFault（:101-120，断言 code + 类别关键词）。四类入口 kill_test.go:11（"信号 9"）/ timeout_test.go:10 / disk_test.go:10 / cgroup_test.go:10。TestKillFaultContract（kill_test.go:16）只是 verifyErrorContract 结构自检（helper_test.go:171+），**不是**与真实侧同源的契约。
- **真实侧**：real_kill_test.go:36（断言 :63 = E_UPSTREAM + "mysqldump" + "退出码 -1" + "等待 SIGKILL"）、real_disk_test.go:49、real_cgroup_test.go:310、real_timeout_test.go:66/:130。
- **登记核对**：✅ 一致（TestTimeoutFault + 12 方法×四类）。
- **关键发现（同源性缺口）**：合成 kill 文案 = `upstream("进程被信号 9 终止: …")`（internal/backupop/call.go:91-92），真实 kill 证据文案 = "退出码 -1/等待 SIGKILL"（real_kill_test.go:63）——同一故障类两条路径**不同源**。
- **建议 ①**：同 §3.1 模式：删 backupop/types.go fault API + classify 四分支（call.go:87-99）；golden 捕获自 real_* harness；12×4 矩阵改 golden 重放。**成本 ≈1 人日**（48 cell）。**风险**：golden 重放锁的是「真实形状错误 → 协议码」映射；FaultError 分支随 API 删除消亡，映射锁由 golden 承接，强度等价（stub executor 注入这一点与现状相同）。

### 3.3 container —— ②

- **矩阵盘点**：methods 表 helper_test.go:76-…（12 方法：list/inspect/logs/start/stop/restart/stats/images/health/pull/rmi/update）；assertFault（:96）；四类入口 kill/timeout/disk/cgroup 各 1（:13-14）。
- **真实侧**：real_kill_test.go:25（docker CLI 替身 SIGKILL）、real_timeout_test.go:40（替身 sleep 30 + 生产 1s 预算）、real_cgroup_test.go:63（scope memcg OOM）、real_container_test.go:33（alpine stop 真实停机往返）、real_daemon_test.go:32（错误 DOCKER_HOST 五形态）。**disk 无 real 测试文件**。
- **登记核对**：✅ 一致——「disk 真实注入未落地（ENOSPC 无插件自有落盘面）」：`internal/containerop` 全包 `os.WriteFile/os.Create/OpenFile` **零命中**（grep 实证），插件确实没有自有落盘写点。
- **建议 ②**：kill/timeout/cgroup 三类可 golden 化（有真实形状可捕获），disk cell 保留合成并保留登记行——disk 类既有真实面缺失是**结构性**的（无写点），不是欠工。改造点：三类 golden + 契约常量提取（killContract/timeoutContract/cgroupContract，真实与合成共用）；disk cell 加「无生产面」注释。**成本 ≈0.5–0.75 人日**。**风险**：低——三类 golden 模板与批次 A 共用。

### 3.4 cron —— ③

- **矩阵盘点**：注入点为**生产方法** `Store.InjectFault`（internal/croncore/store.go:43-44，注释「仅测试使用；生产路径永不调用」）；矩阵覆盖 List/Add/Remove（kill_test.go:15-31、disk_test.go:13-51、timeout_test.go:16-41、cgroup_test.go:15-54）+ Run 故障（features_test.go:18-38）+ logs resource / HTTP add disk full / plugin add no-write（features_test.go:52-91）+ toggle 恢复语义（toggle_test.go:17-90：DisableDiskFull / DisableRollback / DisabledNotRunnable / DisabledMarkerIsComment）。命中 32 处（InjectFault 26 + FaultKilled 6）。
- **真实侧**：real_kill_test.go:29/:96（双路径 137）、real_disk_test.go:58（双落盘面 ENOSPC 零半写）、real_cgroup_test.go:102、real_timeout_test.go:47/:108。
- **登记核对**：✅ 一致（四类 Store.InjectFault 方法级矩阵）。
- **建议 ③**：InjectFault 是生产结构体方法（删除即生产 API 手术），且矩阵锁**独立行为语义**——no-panic、ClearedRecovers、DisableRollback（故障后禁用回滚留痕）等不是纯映射，golden 无法表达「恢复后行为」。真实注入已覆盖物理面，两侧互补。**成本 ≈0**（登记行保留；可选 0.25 人日把行文与 features/toggle 面对齐）。**风险**：无——维持现状即维持 ADR-0072 分层。

### 3.5 db-mysql —— ②（已成范式，0 成本）

- **矩阵盘点**：13 方法×4 类（helper_test.go:161-173 methods + :47-102 faultExecutor + :222-237 assertFault）；四类入口 kill_test.go:12（直接断言 killContract）/ timeout_test.go:10 / disk_test.go:11 / cgroup_test.go:10；errcontract_test.go 三向真实契约（:43/:59/:78）。
- **同源证据**：见 §1.2——真实四用例全部 `assertFaultContract` 引用契约常量；生产侧 signalTerminationMessage / diskFullMessage 双路径共用。
- **登记核对**：✅ 一致（13 方法×四类映射；「只证明协议码映射、不证明四类真实性」——真实四类真实性由 real_* 承接，登记行说的是矩阵本身的证明范围，准确）。
- **建议 ②**：**维持现状**。契约同源已完成，登记行保留（检测词仍命中：helper_test.go:49/:53/:199/:202「不是真实」自述 + errcontract_test.go:7）。价值：作为其余 ② 仓的范式模板；v1.1 收口时若门禁决定把「契约同源的合成矩阵」升为独立判据（同源即豁免登记），以本仓为验收样本——该门禁变更必须走 ADR-0072 §7.4。**成本 0**。

### 3.6 db-postgres —— ①（登记行有口径歧义，须修正后退役）

- **矩阵盘点**：inject_test.go:68-104 `assertFault` 内嵌 **12 行**方法表（instances/databases/query/exec/status/slowlog/createDatabase/dropDatabase/createUser/dropUser/grant/changePassword）×4 类入口（:110 TestDiskFullFault / :115 TestCgroupLimitFault / :120 TestKillFault / :125 TestTimeoutFault）= 48 cell；faultExecutor（helpers_test.go 同目录，pgop.NewFaultError 构造点 inject_test.go:13-40）。fault_test.go:14 TestKill9 / :57 TestTimeout 为**真实**黑盒（真实二进制 SIGKILL 退出码断言 :27-37、hello 不回真超时）。
- **真实侧**：real_kill_test.go:29、real_disk_test.go:48、real_cgroup_test.go:310/:344、real_container_test.go:41（docker postgres:16 停机）。
- **登记核对**：⚠️ **歧义**——登记行写「四方法级注入仍为 pgop.NewFaultError(kind)」，实际是 **12 方法 × 4 类**（inject_test.go:77-89 cases 表 12 行）；测试注释自称「十一个方法」（inject_test.go:110-125）也有 ±1 漂移（12 行 cases vs 注释 11）。两处都属**行文/注释漂移，不影响门禁判定**（检测面扫内容不数方法），但退役该行前应先修正行文。
- **建议 ①**：删 pgop/types.go fault API + classify 四分支（internal/pgop/call.go:163-182）；fault_test.go 的真实 kill/timeout 保持不动（本就是硬判据）；real_* 四类为 golden 捕获源；inject_test 12×4 改 golden 重放。**成本 ≈0.75 人日**（48 cell + 真实用例已在，衔接顺）。**风险**：注释漂移同步修正，避免 golden 模板继承错误计数。

### 3.7 discover —— ②

- **矩阵盘点**：faultSource 两执行面（Services/Listeners，helper_test.go:31-40）；methods = 3 行（helper_test.go:54：services/ports/summary）；assertFault（:59）。四类入口 kill_test.go:13 / timeout_test.go:12 / disk_test.go:12 / cgroup_test.go:12。命中 4 处全在 helper_test.go（:19/:24/:29/:54）。
- **真实侧**：real_kill_test.go:34（探测替身被外部 kill -9 + 生产复扫翻转 + 可读文案）、real_timeout_test.go:47/:96（慢探测替身被生产预算 SIGKILL；version_source=unknown 显式降级）。
- **登记核对**：✅ 一致——「disk/cgroup 无生产面（hostSource 只读、插件零落盘点、无限额面），未补伪真实用例」。
- **建议 ②**：kill/timeout 两类 golden 化 + 契约提取；disk/cgroup 两类 cell 保留合成并保留登记行（这两类在 classify 里映射到协议码的路径**物理不可达**——锁的是「若未来加落盘面则码不漂」的护栏，删除等于撤护栏）。**成本 ≈0.5 人日**。**风险**：低；disk/cgroup cell 的保留理由必须写进登记行文（现为「未补伪真实用例」，建议补「cell 保留为映射护栏」）。

### 3.8 file —— ①

- **矩阵盘点**：methods 表 13 行（helper_test.go:100-122：list/read/write/search/copy/rename/upload/download/compress/chmod/move/trash.list/delete，铁律注释 :96-99 防依赖前序产物假通过）；assertFault 在四类入口复用；batch_test.go:26/:55（batch/trash 部分失败语义，FaultKind 注入 :14）；matrix_test.go（FaultKind :12）。命中 22 处。
- **真实侧**：real_kill_test.go:34/:85（真实插件二进制 SIGKILL + UDS 无响应帧 + 在途 compress 零半归档）、real_disk_test.go:63（unshare 1MiB tmpfs ENOSPC 双写面）、real_timeout_test.go:28（helloTimeout=2s 真实到期）、real_cgroup_test.go:107/:171（OOM 内核执行 + 32M 限额内全链路服务）。
- **登记核对**：✅ 一致（13 方法×四类；「cgroup 方法级 OOM 受 8MiB 上限设计保护不可触发，E_UNSUPPORTED 仍为合成映射」——internal/fileop/errors.go:23-24 FaultCgroup → unsupported("cgroup 限额触发…") 实证）。
- **建议 ①**：删 fileop/types.go fault API + classify 分支（errors.go:13-27）；13×4 + batch/matrix 用例改 golden 重放。**成本 ≈1 人日**（52 cell + 2 个行为文件）。**风险**：batch/trash 部分失败语义（batch_test.go:26 TestBatchPartialFailureFault）锁的是「部分成功」结构而非纯码——golden 化时该用例的期望结构须随 golden 一并捕获。

### 3.9 firewall —— ①

- **矩阵盘点**：methods 表 4 行（helper_test.go:59-…：rules/allowPort/denyPort/deleteRule）；assertFault（:71）；四类入口 kill_test.go:12 / timeout_test.go:10 / disk_test.go:10 / cgroup_test.go:10 + TestKillFaultContract（kill_test.go:17，结构自检）+ TestStatusFaultReportedInErrorField（kill_test.go:24，status 错误字段行为）。命中仅 3 处（helper_test.go:16/:20/:71）——全仓最小命中面之一。
- **真实侧**：real_kill_test.go:23/:60（ufw 替身 SIGKILL，断言 real_kill_test.go:49 = E_UPSTREAM + "signal: killed"）、real_disk_test.go:40（iplist 持久化 ENOSPC）、real_timeout_test.go:25（10s commandTimeout）、real_cgroup_test.go:40（64MiB 负载 OOM）、real_permission_test.go:27/:72（非特权 iptables EPERM + 只读 EACCES）。
- **登记核对**：✅ 一致（仅四方法级合成矩阵保留）。
- **建议 ①**：删 fwop fault API + classify 分支（internal/fwop/call.go:188-200）；4×16 改 golden 重放。**成本 ≈0.5 人日**。**风险**：低；real_permission_test 的 EPERM/EACCES 是独立真实面，不在本次矩阵改造范围。

### 3.10 logs —— ③

- **矩阵盘点**：生产嵌入式旗标面——`internal/logic/fault.go:6-22` checkFault 四类映射（FaultKill→CodeUpstream「进程被 kill -9 终止」等），**9 个方法入口**织入 checkFault：tail.go:16、search.go:19、stats.go:15、rotate.go:31、maintain.go:81、aggregate.go:53、download.go:50、follow.go:33、sources.go:150；旗标来源 methods.go:73 `logic.ParseFault(cfg.fault)`，config.go:46-48 注释「fault 仅供测试通过构造参数注入…生产恒为空」。用例：kill_test.go:16 TestFaultKill（Sources+Tail 断言 + 真实 SIGKILL 子进程旁证 :36-56）、timeout_test.go:14（+ 真实 context DeadlineExceeded :26-40）、disk_test.go:15、cgroup_test.go:29、clean_test.go 11 用例（:69-340：clean 部分成功 / restore 不覆盖 / retention 状态损坏 / usage / 新方法 DiskFull，FaultDiskFull 旗标注入 + **logic.FaultError 类型名**参与命中）。命中 18 处 = logic.Fault{K,T,D,C} 旗标 + logic.FaultError 类型名（检测词前缀截断显示）。
- **真实侧**：real_kill_test.go 3 用例（:67/:102/:136，journalctl 替身 SIGKILL 双路径 + download 零半写）、real_disk_test.go:50/:62（export/maintain 旋转双面）、real_timeout_test.go 3 用例（:87/:124/:153，生产 15s/10s 预算）、real_cgroup_test.go:294。
- **登记核对**：✅ 一致（四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射）。
- **建议 ③**：旗标面是**生产代码常驻路径**（9 个方法入口 + config 字段 + ParseFault），golden 化等于拆生产死代码（生产恒为空 → checkFault 分支生产不可达）——这是一次横跨 9 文件的生产手术，收益是删债但风险面大；且旗标矩阵锁的方法级粒度（clean/restore/retention/usage 等状态面行为）真实注入无法逐一复现。**成本 ≈0**（登记保留）。**备注**：v1.1 可另立一张「logs 生产旗标面拆除」设计卡（删 checkFault + cfg.fault + ParseFault，9 入口还原直通），那是生产简化不是测试整改，须独立评审——不属于本审计三选一的执行范围。

### 3.11 monitor —— ①

- **矩阵盘点**：methods 表 2 行（helper_test.go:16-…：system/processes）；assertFault（:48，带 detail 参数）；四类入口 kill/disk/timeout/cgroup 各 2 Test（Fault + Sanity，kill_test.go:7/:12 等）。命中 6 处（helper_test.go:27/:32-44/:48）。
- **真实侧**：real_kill_test.go:21（sh 替身 SIGKILL）、real_disk_test.go:45（历史落盘 ENOSPC + .history-*.tmp 残留 0）、real_timeout_test.go:51（FIFO 慢源 + 慢写端真实耗尽生产采样预算，1 tRun 23 断言，全仓最重的单真实用例）、real_cgroup_test.go:119。
- **登记核对**：✅ 一致（2 方法×四类）。
- **建议 ①**：删 monitor fault API + classify 分支（internal/monitor/call.go:102）；2×8 改 golden 重放。**成本 ≈0.5 人日**——全批最小矩阵，**建议作为批次 A 首仓立 golden 模板**。**风险**：低。

### 3.12 process —— ②

- **矩阵盘点**：faultSource 5 执行面（Scan/Stat/Signal/SetNice/Probe，helper_test.go:19-46，**签名均无 context**）；methods 5 行（helper_test.go:56-63：list/detail/kill/tree/renice）；assertFault（:66）。四类入口 kill_test.go:13 / timeout_test.go:12（**合成 timeout，无 real_timeout_test.go**）/ disk_test.go:12 / cgroup_test.go:12。
- **真实侧**：real_kill_test.go:57（生产 kill 对真实 sleep 子进程：两次护栏拒绝 → 真实 SIGKILL → WaitStatus 证实）、real_disk_test.go:57（StateDir 原子写 ENOSPC 零半写）。
- **登记核对**：✅ 一致——「cgroup/timeout 无生产面（方法不带 context、无限额面）」与 Source 接口签名（无 ctx）及仓内无限额面相符；「残留合成为 5 方法×四类」相符。
- **建议 ②**：kill/disk 两类 golden 化 + 契约提取；cgroup/timeout 两类 cell 保留合成（物理不可达面，护栏锁）+ 登记行补「cell 保留为映射护栏」。**成本 ≈0.5 人日**。**风险**：低；timeout 合成 cell 现为四类命中面的一部分（timeout_test.go 文件名/内容命中「超时」），若 golden 化 kill/disk 后保留该文件则四类判据不受影响——删行前跑 presets-check 复核。

### 3.13 redis —— ①

- **矩阵盘点**：methods 表 **19 行**（helper_test.go:158-180：instances/info/keys/get/delete/persistence/memory/slowlog/keyInfo/set/ttl/expire/persist/bgsave/serverConfig.get/serverConfig.set/rename/move/copy）×4 类 = 76 cell（全批最大）；assertFault（:184-201）。四类入口 kill_test.go:11 / timeout_test.go:10 / disk_test.go:11 / cgroup_test.go:10。命中仅 3 处（helper_test.go:19/:23/:185）。
- **真实侧**：real_kill_test.go:41/:164（真实子进程替身 SIGKILL + 语义断言）、real_timeout_test.go:65/:203（慢上游 5s vs 生产 timeout_s=1）、real_disk_test.go:43（plugincfg 配置写路径 ENOSPC）、real_cgroup_test.go:75、real_container_test.go:35（docker redis:7 stop）。
- **登记核对**：✅ 一致（「仍为合成的只剩 19 方法级 NewFaultError 矩阵」）。
- **建议 ①**：删 redisop/types.go fault API + classify 分支（internal/redisop/call.go:173-189）；19×4 改 golden 重放。**成本 ≈1–1.25 人日**（全批最大矩阵）。**风险**：golden 重放对 19 方法的参数合法性依赖既有 methods 表 params——沿用现状表即可；TestKillFaultContract / TestDiskFaultContract（结构自检）保留。

### 3.14 runtime-node —— ①

- **矩阵盘点**：methods 表 5 行（helper_test.go:47-…：versions/info/projects/doctor/paths）；assertFault（:60）；四类入口各 2 Test。命中 7 处（helper_test.go）。
- **真实侧**：四类已补且真跑通过——commit f62ab32（kore/.agents/verify/rnode-real.md:3/:74：三条验收命令 exit 0，diff 仅 tests/fault/ 5 个新文件）；real_kill_test.go:54、real_disk_test.go:51、real_cgroup_test.go:354、real_timeout_test.go:40。
- **登记核对**：✅ 一致（「faultExecutor 合成仅覆盖 FaultError→E_* 协议映射」）。
- **建议 ①**：删 nodeop fault API + classify 分支（internal/nodeop/call.go:138-150）；5×4 改 golden 重放。**成本 ≈0.75 人日**。**风险**：real_* 面是刚落地的（f62ab32），golden 捕获直接复用；注意 guard 面（nodeop/guard_call.go:290 classifyGuard）若也被 faultExecutor 触达需一并核对——本轮 grep 未见 guard 侧合成注入，落地时复核。

### 3.15 runtime-php —— ①

- **矩阵盘点**：methods 表 5 行（helper_test.go:47-…）；assertFault（:60）；四类入口各 2 Test。命中 7 处。
- **真实侧**：real_kill_test.go:44（guard 拉起的真实 php 子进程 SIGKILL + guard.list 观测 crashed）、real_disk_test.go 4 用例（:51/:58/:335/:346，use 钉住 / guard.add 注册表 / 子进程 stdout 追加三类落盘面）、real_cgroup_test.go:321/:373（32M 限额内服务 + OOM 杀 php 子进程）、real_timeout_test.go:52（停止预算 5s 耗尽升级 SIGKILL）。
- **登记核对**：✅ 一致（五方法×四类 phpop.NewFaultError；classify()/classifyGuard() 两映射面——phpop/guard_call.go:290）。
- **建议 ①**：删 phpop fault API + classify/classifyGuard 的 FaultError 分支；5×4 改 golden 重放。**成本 ≈0.75 人日**。**风险**：classifyGuard 分支删除需确认 guard 路径生产不可达（与 classify 同判据：FaultError 唯一构造点为测试）。

### 3.16 runtime-python —— ①

- **矩阵盘点**：methods 表 9 行（helper_test.go:121-152，含 venv.create/venv.list/pip.install/pip.list，makeFaultVenv :143-150 让 pip 参数校验先过）；assertFault（:156）；pip_kill_recovery_test.go:26 TestPipKillThenRetry（killOnceVenvExec + pyop.NewFaultError :21，12 断言）。命中 12 处。
- **真实侧**：real_kill_test.go:33/:80（venv create SIGKILL + pip kill 后 venv 完好重试）、real_disk_test.go:55（unshare tmpfs 控制组 ENOSPC + python 直写 Errno 28）、real_cgroup_test.go:287（ensurepip 真实 OOM）、real_timeout_test.go:55/:119（1s VenvCommandBudget -overlay）。
- **登记核对**：✅ 一致（helper 四类×9 方法 + pip_kill 矩阵）。
- **建议 ①**：删 pyop fault API + classify 分支（internal/pyop/call.go:170-182）；9×4 + pip_kill 改 golden 重放。**成本 ≈0.75–1 人日**。**风险**：pip_kill_recovery 锁「杀后重试成功」复合语义——golden 只承载错误形状，重试成功断言保留原样。

### 3.17 ssh-guard —— ③（本卡重点核对的检测词事实）

- **矩阵盘点**：`fault_test.go` 四用例全部**真实**（TestKillFault :172 真实二进制 SIGKILL、TestTimeoutFault :189 不回 hello 真超时、TestGarbageFrameFault :217、TestOversizedFrameFault :233）；`cgroup_test.go:107` TestCgroupLimitFault 三子用例 = real_pids_max（真实 systemd scope pids.max=1）+ real_memory_oom（:278 起，KORE_REAL_FAULT 门控真内核 OOM）+ **synthetic_oom_kill**（:168-170，SIGKILL 模拟 OOM，自述「这是合成桩，不是真实 cgroup 限制」:9）；`diskfull_test.go` 五用例 = **UDS 507 通道语义桩** ×3（:45 / :79 startKernelStub 返回 507 + enospcBody；:95 ledger outcome=failed 桩返回 200 语义失败）+ whitelist persist degraded（:115，os.Chmod 0500 **真实**只读目录）+ TestDiskFullRealTmpfsENOSPC（:216，门控真实 tmpfs ENOSPC）。
- **检测词实际命中（重点核对项）**：`certs.Fault*` 在本仓**零命中**——仓库内无 certs 包（`grep -rn "certs"` 全仓零结果）。实际命中 = **自述词**：「合成桩」×4（cgroup_test.go:9/:119/:168/:170）+「不是真实」×1（cgroup_test.go:9）。**UDS 507 桩本体（diskfull_test.go:45/:79）与 enospcBody 不含任何检测词**——若 cgroup_test.go 的自述注释被移除，507 桩将完全脱离检测面（ADR-0072 §6 :151 已预判此风险）。登记行存续完全依赖这 5 处自述词。
- **登记核对**：✅ 一致——行文「常开面仍含 UDS 507 通道语义桩与 synthetic OOM 分支（合成自述关键词保留故登记不撤），v1.1 收口裁决“默认即真”后再移出转硬判据」与代码事实逐项相符；行文未声称 certs.Fault* 命中（任务卡的该假设经实证不成立）。
- **建议 ③**：登记行自带退役条件（v1.1「默认即真」收口裁决），**按其自身条件保留**。通道语义桩（507）测的是插件对内核通道 507 响应的真实处理行为，属集成契约面；synthetic OOM 的真实替代面（real_memory_oom）已落地。**成本 ≈0**。**风险**：检测面脆弱性（自述词依赖）应记为已知风险——建议后续卡把「合成桩/不是真实」自述与 507 桩用法建立显式关联注释，防止注释单独漂移（不改门禁，仅注释加固，属 ③ 内可选动作）。

### 3.18 ssl —— ②

- **矩阵盘点**：生产嵌入式注入 API——`internal/certs/types.go:198-213` faultError 四类映射（kill/timeout→E_UPSTREAM，disk-full/cgroup-limit→E_INTERNAL）+ `Options.Fault` 字段；方法入口守卫 service.go:63。矩阵非均匀：老四类入口 kill_test.go:12（SelfSign/List）/ disk_test.go:12（SelfSign）+ :23 TestDiskFullImport（Import）/ timeout_test.go:15（SelfSign/Verify）+ :32 TestRealHandshakeTimeout + :76 真实慢上游 / cgroup_test.go:12（SelfSign/List/Renew）+ :24 健康对照；新矩阵 new_methods_test.go:14 TestFaultCoversNewMethods（4 类 × Expiring/RenewalTask/ACMEStatus/ACMEIssue = 16 cell）+ :74 TestFaultCoversSiteBindingAndHTTPS（4 类 × SetBinding/Bindings/HTTPSStatus = 12 cell）；remaining_gaps_test.go:39-53 fourFaults 表 + :121 BindRemove / :175 HTTPSState（HTTPSEnforce/HTTPSUnenforce）/ :256 ACMEBuiltin（Status/Issue/Renew）/ :304 ACMEAuto。**方法面合计 19 方法**，其中 10 方法铺满四类。命中 25 处（certs.Fault* 前缀）。附加价值断言：故障路径 sha256 快照零残留（remaining_gaps_test.go:82-100 assertFilesUnchanged）。
- **真实侧**：real_kill_test.go:59（签发命令替身 SIGKILL → E_UPSTREAM signal:killed，既有证书零改动）、real_disk_test.go:54（tmpfs ENOSPC → 写失败回滚零残留）、cgroup_real_test.go:19/:49（限额内签发 + OOM）、timeout_test.go:32/:76（真实 TLS 握手超时 + 慢上游 10s 预算）。
- **登记核对**：✅ 一致（certs.FaultKind 构造注入 + remaining_gaps 方法级矩阵）。
- **建议 ②**：`Options.Fault` 是生产结构体字段，golden 化须删生产 API——但 ssl 矩阵的 19 方法面铺满四类 + 零残留行为断言，契约同源化（killContract 风格四常量 + assertError 收敛到契约）即可把真实侧（real_kill/real_disk/timeout 真实/cgroup_real）与矩阵同源，成本远低于生产手术。**成本 ≈1 人日**（19 方法面契约提取 + 真实四用例改引契约）。**风险**：契约片段须兼容真实路径文案（real SIGKILL 的 "signal: killed" vs 合成 "kill -9 终止"）——按 db-mysql 先例走「片段取交集 + 生产文案统一（可选加固）」两步走，第一步只同源错误码。

### 3.19 site —— 无动作（核实项）

`tests/fault/` 7 文件（cgroup/disk/helper/kill/sitedir/timeout/write_faults）**零检测词命中**（grep 实证）；四类硬检查由文件名/内容命中（ADR-0072 §2.2：46 RUN / 0 FAIL，cgroup 为 ulimit 近似）。登记「site 无合成」✅ 一致。

### 3.20 dns —— 无动作（核实项；缺类另有裁决线）

`tests/fault/` 6 文件（cgroup/degrade/fault/helpers/methods_coverage/write_channel）**零检测词命中**；实跑 16 RUN / 0 FAIL（UDS 短路径已修，ADR-0072 §2.3）；**cgroup 缺类 = 已知硬 FAIL**（ADR-0072 §2.2 #16、§6），需补真实 cgroup 用例或按产品裁决降级（§7.2 复审条件）——不在本审计三选一范围，防止与缺类裁决混线。

## 4. 汇总

### 4.1 三选一分布

| 建议 | 仓 | 数量 |
| --- | --- | --- |
| ① golden-fixture（行移出 → 转硬判据） | app-deploy / backup / db-postgres / file / firewall / monitor / redis / runtime-node / runtime-php / runtime-python | **10** |
| ② 共享契约化（行保留但同源） | db-mysql（已成·0 成本）/ container / discover / process / ssl / waf | **6** |
| ③ 保留登记（映射锁/行为锁独立价值） | cron / logs / terminal / ssh-guard | **4** |
| 无动作（核实为无合成） | site / dns | （2，不在 20 条登记内） |

### 4.2 总成本

| 批 | 内容 | 人日 |
| --- | --- | --- |
| ① | 10 仓：生产 fault API 删除 + golden 捕获 harness（每仓一个，模板复用）+ 矩阵改 golden 重放 + 门禁复核 | ≈7.0 |
| ② | 5 仓改造 + db-mysql 0：契约常量提取 + 真实用例改引 + 无生产面 cell 注释加固 | ≈3.5 |
| ③ | 4 仓：0 改造；可选登记行文对齐 | ≈0.25 |
| **合计** | | **≈10.5–11 人日**（v1.1 窗口内 4 批） |

### 4.3 批次顺序（每批落地判据见 §4.4 红线）

1. **批次 A · 立范式（≈2.5 人日）**：monitor（最小矩阵 8 cell）→ app-deploy → firewall（① 三仓模板）+ discover / process（② 轻改）。产出物：golden 捕获模板（KORE_GOLDEN_CAPTURE）+ 契约常量模板 + 「删 API 后全绿」复核清单。
2. **批次 B · 中矩阵 ①（≈2 人日）**：db-postgres（先修登记行「四方法级」→「12 方法×4 类」）→ runtime-node → runtime-php → runtime-python。
3. **批次 C · 大矩阵 ①（≈2.5–3 人日）**：backup → file → redis（76 cell 收官）。
4. **批次 D · ② 剩余 + ③ 复核收口（≈2–2.5 人日）**：ssl → waf → container；cron / logs / terminal / ssh-guard 保留登记并核对行文；db-mysql 作为 ② 范式引用入 ADR-0072 复审记录。

每批验收命令：各仓 `go test -count=1 ./tests/fault/...` + `KORE_REAL_FAULT=1` 真跑 + `bash scripts/presets-check.sh`（WARN 数下降、无新增 FAIL、四类命中面不变松）+ 相关仓 `make check`。

### 4.4 红线声明（删行纪律）

1. **删行前必须有等价或更强锁定**：任何矩阵 cell 的删除，其断言面（方法 × 故障类 → 协议码）必须有 golden 重放用例或真实用例承接；承接证据（golden 文件路径 / 真实用例名）写入登记行删除前的复核记录。
2. **缺类判据不得因删行变松**：FAULT_CATEGORIES 四类命中面（文件名 / 测试名 / 内容关键词，presets-check.sh:579-605）在删行前后各跑一次 presets-check 对照，任一类命中消失即停。
3. **生产 API 删除是生产代码手术**：删 `FaultError/NewFaultError/FaultKind` 前必须全仓 grep 确认唯一构造点为测试 faultExecutor/faultSource（本审计已在 10 个 ① 仓验证构造点唯一，落地时逐仓复核）；classify 分支删除后跑全量 `go test`（含 `-race` 面，make race-full）。
4. **检测词与登记机制不得为退役而放宽**：FAULT_SYNTHETIC_RE / 登记解析的任何调整走 ADR-0072 §7.4 复审（同轮更新 ADR / QUALITY-GATES / AGENTS），判据只收紧不放宽。
5. **禁止「先删行再看什么红了」**：登记行移除是改造的**最后一步**，不是第一步。
6. **② / ③ 不消解期限**：行保留 = 债务仍在 v1.1 期限内；同源化提升债务质量但不改变期限语义（ADR-0072 §1.3）。

## 5. 风险与复审条件

| # | 风险 | 缓解 |
| --- | --- | --- |
| R1 | golden 文本随环境漂移（docker/journalctl 文案、errno 措辞） | golden 只存 code + 稳定片段（对齐 db-mysql fragments 口径），整段文案不进 golden |
| R2 | golden 重放比真实注入弱（不再物理触发） | 物理真实性由 KORE_REAL_FAULT=1 真实用例承接（golden 捕获模式与真实用例共用 harness，捕获即真跑） |
| R3 | 删 fault API 波及未盘点调用点 | 每仓落地前 `grep -rn "NewFaultError\|FaultKind" --include='*.go' .` 复核唯一构造点；分类分支删除后 make race-full |
| R4 | ② 契约片段在真实/合成两侧文案分歧（backup 实证） | 第一步只同源错误码 + 宽片段交集；生产文案统一（signalTerminationMessage 式）列为可选第二步，独立评审 |
| R5 | ssh-guard / waf 的检测盲区（自述词依赖、env 注入零命中） | 已在 §3.17 / §1.1 披露；不放宽检测词，靠登记行文 + 人工审计（ADR-0072 §6 既定口径） |
| R6 | db-postgres「四方法级」行文漂移被误读为规模依据 | 批次 B 首项先修登记行文再动代码 |

复审条件（对齐 ADR-0072 §7）：每批完成 → 重跑本报告 §2 总览表的该批行（实跑 + 命中数 + WARN 计数）并在 `.agents/verify/` 追加批次验收报告；全部 ① 批次完成 → `fault-synthetic-pending.txt` 对应行移除、presets-check WARN 从 20 降至 6（② 4 条 + ③ 4 条中仍在检测面的 6 条，以实跑为准）；v1.1 收口时 ②/③ 的 10 条登记行按 §4.4 红线 6 复核。
