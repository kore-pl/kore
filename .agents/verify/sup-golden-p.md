> 状态: delivered · 归属: sup-golden-p（task-184；lead 派发）· 更新: 2026-12-01
> 任务: process 仓 fault 矩阵退役承接——kill/disk（已真）用真实样本承接矩阵断言面；cgroup/timeout（无生产面）按审计口径「协议常量直测映射并注明无物理面 / 保留并说明」二选一处理
> 执行契约: **断言不放宽**（差分表见 §4）；样本注明来源（契约 carrier 字段 + 注释）；**不改生产代码与 pending**（`kore/scripts/fault-synthetic-pending.txt` 未动，建议行见 §9）
> 判据真源: [matrix-retirement-audit.md](../../.agents/verify/matrix-retirement-audit.md) §3.12（process = ② 共享契约化）+ §4.4 红线 · `scripts/presets-check.sh` 的 FAULT_SYNTHETIC_RE / FAULT_CATEGORIES · db-mysql faultContract 范式（审计 §1.2）

# sup-golden-p · task-184 process fault 矩阵共享契约化验收报告

## 1. 结论速览

| 项 | 结果 |
| --- | --- |
| 处理选择 | kill/disk：共享契约 + 真实样本承接（② 口径）；cgroup/timeout：**方案 A**（协议常量直测映射并注明无物理面），理由见 §2 |
| 改动边界 | 仅 `tests/fault/` 8 文件（1 新增 + 7 编辑，+220/−41）；生产代码、pending、四类文件名零改动 |
| 断言强度 | 6 处收紧、2 处等强同源化、0 处放宽（差分表 §4） |
| 默认 / 真跑 / 全量 | 三者 exit 0（§7）；gofmt 零输出、vet exit 0 |
| presets-check | 改前 `8 pass, 20 warn, 0 fail` → 改后 `8 pass, 20 warn, 0 fail`（§6）；判据② 实跑 23/0 → 23/0 |
| commit | `1907e91` `[agent:sup-golden-p] test(fault): 故障矩阵接共享契约并用真实样本承接 kill/disk 断言面`（develop，未 push / 未 amend） |
| pending 建议 | **保留** + 理由更新（§9） |

## 2. 处理选择与理由

### 2.1 cgroup/timeout → 方案 A（协议常量直测映射并注明无物理面）

选 A 不选「保留并说明（仅报告说明）」的理由：

1. **审计口径本就如此**：matrix-retirement-audit §3.12 建议②明写「cgroup/timeout 两类 cell 保留合成（物理不可达面，护栏锁）」——A 与该口径一致，B 只是少写一步；
2. **护栏身份要能防漂移**：只写在报告里的理由会随下一轮编辑丢失。方案 A 把「无物理面」写进测试注释 + 契约常量的 `carrier` 字段，并由新增 `TestFaultContractTable` 机器校验（timeout/cgroup 的 carrier 必须含「无生产物理面」，kill/disk 必须引用真实样本用例名）——注释漂移会被测试抓红；
3. **物理不可达是插件结构事实**：Source 五方法签名不带 context（唯一时间窗是 kill 的 500ms confirmAlive 探测窗，不是调用预算），无限额面（无 cgroup 逻辑）。真实注入无法构造，不补伪真实用例（ADR-0072 被否方案 F 口径：缺面不是缺类）；
4. cell 保留 = 四类命中面不动（文件名 kill/timeout/disk/cgroup 原样），登记行照常命中。

### 2.2 kill/disk → 共享契约 + 真实样本承接（② 口径的 task-184 实现）

任务卡的「用真实样本承接矩阵断言面」落成两件事：

- **disk**：码面真实同源。`real_disk_test.go` 的两处协议码断言由字面量 `"E_INTERNAL"` 改为引用 `diskContract.code`——真实 ENOSPC 样本与合成矩阵共享同一份码常量，任一侧改码另一侧立刻变红。文案不同源（真实路径是 errno 原文 "no space left on device"，合成路径是 "磁盘满: …" 前缀），**片段不取交集、各自断言**（audit R4 口径：第一步只同源错误码）——这不是缺口，是两条证据路径的如实分账。
- **kill**：物理面真实承接 + 码面不对称如实登记。`TestRealKill9ProductionKillOnRealChild` 承接物理投递证据（真实 sleep 子进程被生产 process.kill 投递 SIGKILL、killed=true、WaitStatus 证实、复杀 E_NOTFOUND）；但 **FaultKill → E_UPSTREAM 的码面在本插件真实路径不可达**——callKill 对活目标投递成功后返回 killed=true 而非错误（kill.go 结果段），投递失败走 notFound / needRoot / classify 兜底（signalError），均不经 FaultError 分支。该不对称已写入 `killContract.carrier` 与 real_kill_test.go 头注释，并由 TestFaultContractTable 校验 carrier 必须引用真实样本用例名——**不伪称真实样本携带该码面**（红线二：事实驱动）。

金样捕获 harness（KORE_GOLDEN_CAPTURE）未建：那是 ① 仓（删生产 fault API）的机器；process 是 ② 仓，生产 API 保留，真实样本已经存在，契约同源即达成审计 §1.2 的「两条证据路径同一契约」目标，无需再加一层 golden 文件。

## 3. 映射表（交付核心）

| 类别 | 契约常量（contract_test.go） | code | fragments（全部命中才算过） | 合成承接（矩阵 cell，Runtime.Call→faultSource→classify 全链） | 真实样本承接 | 共享面 |
| --- | --- | --- | --- | --- | --- | --- |
| kill | `killContract` | `E_UPSTREAM` | `进程被信号 9 终止` | kill_test.go `TestKillFault`（list/detail/kill/tree/renice 5 cell）+ `TestKillFaultContract` | real_kill_test.go `TestRealKill9ProductionKillOnRealChild`（物理 SIGKILL + 死亡确认 + WaitStatus；**不含码面**） | 无共享码面（生产 kill 成功不报错）；码面 = 合成护栏，物理面 = 真实样本，`carrier` 如实分账 |
| disk | `diskContract` | `E_INTERNAL` | `磁盘满` | disk_test.go `TestDiskFullFault`（5 cell） | real_disk_test.go `TestRealENOSPCStateWriteNoHalfWrite`（64 KiB tmpfs 真实 ENOSPC → history/trend 生产原子写） | **码面同源**：真实用例码断言引用 `diskContract.code`；文案片段不取交集、各自断言 |
| timeout | `timeoutContract` | `E_UPSTREAM` | `调用超时` | timeout_test.go `TestTimeoutFault`（5 cell） | 无（方案 A：无生产物理面，方法不带 context） | 码面 = 协议常量直测映射护栏（`carrier` 注明无物理面） |
| cgroup | `cgroupContract` | `E_UNSUPPORTED` | `cgroup 限额触发` | cgroup_test.go `TestCgroupLimitFault`（5 cell） | 无（方案 A：无限额面） | 同上 |

- 契约表自身由新增 `TestFaultContractTable` 守护：四类各一条、kind 与 `procfs.FaultKind` 常量一一对应、kind 互异、码/片段/carrier 非空、carrier 锚点（kill/disk 必须引用真实用例名，timeout/cgroup 必须含「无生产物理面」）。
- 码**不**要求互异——生产事实就是 kill 与 timeout 同映 E_UPSTREAM（classify 两分支同码）；码面精确性由四个入口用例经 Runtime.Call 断言，表格只守护结构。
- 原单关键词断言的 containment 关系：「信号 9」⊂「进程被信号 9 终止」；「超时」⊂「调用超时」；「cgroup」⊂「cgroup 限额触发」；「磁盘满」=「磁盘满」。

## 4. 断言强度差分（断言不放宽的证据）

| 断言点 | 改前 | 改后 | 强度 |
| --- | --- | --- | --- |
| kill cell（×5 方法） | code 精确 `E_UPSTREAM` + contains「信号 9」 | 同码精确 + contains「进程被信号 9 终止」（⊃） | **更严** |
| timeout cell（×5） | contains「超时」 | contains「调用超时」（⊃） | **更严** |
| disk cell（×5） | contains「磁盘满」 | 同片段 + 与真实侧码常量同源 | 等强 + 同源化 |
| cgroup cell（×5） | contains「cgroup」 | contains「cgroup 限额触发」（⊃） | **更严** |
| TestKillFaultContract | 仅 verifyErrorContract（code/message 非空） | verifyErrorContract + 码精确 + 片段全命中 | **更严** |
| TestFaultContractTable | （无） | 契约表结构 + carrier 锚点守护 | **净增** |
| real_disk 码断言 ×2 | 字面量 `"E_INTERNAL"` | `diskContract.code`（同字面量，合成/真实双源合一） | 等强 + 同源化 |
| real_kill 全部断言、TestTimeoutSanity、verifyErrorContract、四类静态命中面（文件名/测试名/内容）、faultSource 注入面 | — | 未动 | 不变 |

## 5. grep 复核

| 检查 | 结果 |
| --- | --- |
| 生产侧构造点 `grep -rn "NewFaultError" internal/ --include='*.go'` | 仅 types.go:57-58 定义；**零生产构造点**（构造唯一入口是 tests/fault 的 faultSource，audit R3 复核通过） |
| FAULT_SYNTHETIC_RE 命中数 | 7 → **11**（helper_test.go:69 签名改契约参数 −1；contract_test.go 的 `procfs.FaultKind` 类型引用 +5）；净 +4 全部为类型名披露，登记行照常命中 |
| 登记采样前三位 | helper_test.go:19/:24/:29 → contract_test.go:38/:39/:98（采样上限 3 条按字母序首个文件取，登记语义不变，WARN 维持） |
| 自述词「合成故障 / 合成桩 / 不是真实」 | 改前 0 → 改后 0（未引入，不动登记的语义面） |
| 四类命中面 | kill/timeout/disk/cgroup 文件名原样保留，测试名未改（TestKillFault/TestTimeoutFault/TestDiskFullFault/TestCgroupLimitFault），内容关键词通道不变——判据② 四类硬检查改前后均通过（presets 0 fail 佐证） |
| pending / 生产代码 | `kore/scripts/fault-synthetic-pending.txt` 未触碰；`git diff --stat` 仅 tests/fault 8 文件 |

## 6. presets-check 变化（kore 仓 `bash scripts/presets-check.sh`）

| 指标 | 改前（基线） | 改后 |
| --- | --- | --- |
| 汇总 | `presets-check: 8 pass, 20 warn, 0 fail`（exit 0） | `presets-check: 8 pass, 20 warn, 0 fail`（exit 0）——**零漂移** |
| process 判据② | WARN：登记命中（采样 helper_test.go:19/:24/:29） | WARN：登记命中（采样 contract_test.go:38/:39/:98）；登记行全文照旧解析 |
| 判据② 实跑 | 23 仓 go test PASS 23 / 0 · 24.8s | 23 仓 go test PASS 23 / 0 · 25.1s |
| 四类硬检查 | 全通过（0 fail） | 全通过（0 fail） |
| 新增 FAIL | 0 | **0** |

## 7. 验收命令与退出码（原文，`GOWORK=off`）

```
go test -count=1 ./tests/fault/...            → exit 0（7 synthetic PASS + 2 real [SKIP] 打印原因）
KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/... → exit 0（9/9 PASS，含 2 real）
go test -count=1 ./...                        → exit 0（根 / internal/procfs / tests/boundary / tests/e2e / tests/fault 5 包全 ok）
gofmt -l .                                    → 零输出
go vet ./...                                  → exit 0
bash scripts/presets-check.sh                 → exit 0（8 pass, 20 warn, 0 fail）
```

真跑关键证据行（-v 摘录）：

```
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组新建文件写入 → ENOSPC；process.history 生产原子写返回 E_INTERNAL（"写 history state 失败: write …/.state-…: no space left on device"）；history.json 零半写、无 .state-* 残留；process.trend …零半成品
真实 SIGKILL 证据：真实子进程 pid=3335079 comm=sleep；生产护栏两次可读拒绝（缺 force / name 不符）且未投递信号；生产 process.kill 投递 SIGKILL → killed=true still_alive=false waited_ms=50；父进程 WaitStatus 证实死于 SIGKILL；回收后复杀 → E_NOTFOUND
```

## 8. 提交与边界核对

| 项 | 值 |
| --- | --- |
| commit | `1907e91`（develop 分支，DCO `-s`，一步 `git commit -- <8 文件精确路径>`） |
| 内容 | `tests/fault/` 8 文件：contract_test.go（新增 163 行）+ helper/kill/timeout/disk/cgroup/real_kill/real_disk 编辑，合计 +220/−41 |
| 后置 `git status --short` | 干净 |
| 未 push / 未 amend / 未 reset | 是 |

## 9. 建议 pending 行（供 lead/scribe 裁决后更新；**本卡未改清单**）

**建议：保留**。理由：

1. **红线 5（禁止先删行）**：FAULT_SYNTHETIC_RE 仍命中 11 处——残留合成矩阵（5 方法×四类 NewFaultError 映射）未消亡，删行即门禁 FAIL；
2. **v1.1「默认即真」收口条件不满足**：kill/timeout 的 E_UPSTREAM 码面在本插件真实路径不可达（kill 对活目标返回 killed=true；timeout 无 context 面），cgroup 无限额面——无物理面 cell 的映射护栏价值仍在；
3. **债务质量已按 ② 口径提升**：disk 码面与真实样本经 `diskContract.code` 同源（任一侧改码即变红）；矩阵断言面收紧（片段全命中）；护栏身份写进代码（carrier 字段 + 注释 + TestFaultContractTable 机器校验），不再只依赖登记行文。

建议行文（整体替换 process 行；理由内无 `|`）：

```text
process|2026-12-01|v1.1|kill/disk 真实注入已落地（生产 process.kill 对真实 sleep 子进程先两次可读护栏拒绝再真实投递 SIGKILL，killed=true/still_alive=false/WaitStatus 证实死于 SIGKILL/ESRCH 回收/复杀 E_NOTFOUND；64 KiB tmpfs 写满后生产 history/trend 的 StateDir 原子写撞内核 ENOSPC → E_INTERNAL 含 errno 原文、history.json 零半写、无 .state-* 残留，均由 KORE_REAL_FAULT=1 门控）；矩阵已接共享契约 contract_test.go（码/片段唯一真源，disk 码面与真实 ENOSPC 样本经 diskContract.code 同源，任一侧改码即变红；kill 物理面由 TestRealKill9ProductionKillOnRealChild 承接、码面真实不可达已如实登记）；cgroup/timeout 无生产面（方法不带 context、无限额面），cell 保留为协议常量直测映射护栏；残留合成为 5 方法×四类 procfs.NewFaultError(kind) 协议码映射
```

## 10. 残余与边界

1. **kill 码面真实不可达是插件结构事实**（callKill 成功返回 killed=true；投递失败走 notFound/needRoot/classify 兜底）——已写入 killContract.carrier、real_kill_test.go 头注释与本报告；后续任何人若声称「kill 码面已被真实样本覆盖」都会与本文件矛盾。
2. **可选后续（不在本卡）**：真实 EPERM 样本（非特权用户对 root 进程 kill → signalError → E_NEED_ROOT「权限不足：目标进程属于其他用户…」）可给 kill 类错误路径补一条真实码面证据；依赖运行用户非 root 的环境前提，需单独开卡评估，避免本轮加环境敏感用例。
3. **TestFaultContractTable 初版曾断言「四契约码互异」**，与生产事实（kill/timeout 同映 E_UPSTREAM）不符，提交前已修正为 kind 互异 + 结构完整 + carrier 锚点守护——修正过程留痕于此，防止后人误把「码互异」当成不变量。
4. presets-check 的 process WARN 采样前三位由 helper_test.go 移至 contract_test.go，属采样上限（3 条、字母序）行为，登记语义不变。
5. 本报告为 untracked 交付物（未提交 kore 仓，按 verify 目录既有惯例等 scribe 收录）。
