# network 插件 G-20 门禁修复（net-gate-fix）

> 任务：`kore-plugin-network` 0.1.0 进索引后暴露的 2 条 `presets-check` FAIL 清零。
> 写域：`kore-plugin-network/tests/{fault,boundary}/**`、`kore/scripts/{fault-synthetic-pending.txt,boundary-pending.txt}`、本文件。
> 环境：`mkdir -p /tmp/gotmp-netg`；`GOWORK=off GOCACHE=/tmp/gocache-netg GOTMPDIR=/tmp/gotmp-netg`；go1.26.8 linux/amd64。
> 纪律：不改判据本体、不放宽门禁、不删既有用例、不动其他仓。

## 1. 2 条 FAIL 原文（复现）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh 2>&1 | grep -A3 network
```

修复前原文，逐字：

```text
[FAIL] production 判据②不满足（硬判据，清单不豁免）: network: 判据②不满足：检测到合成注入但未登记 fault-synthetic-pending.txt（命中 fault_test.go:20 FaultKind；fault_test.go:25 NewFaultError；fault_test.go:47 FaultKind；补真实注入或登记 v1.1 期限与理由）
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: network: 判据①不满足：tests/boundary/ 四类覆盖缺 资源耗尽
```

修复前汇总：`presets-check: 8 pass, 20 warn, 1 fail`，退出码 **1**。

## 2. 根因

### 2.1 判据②（fault 合成未登记）

判据实现：`kore/scripts/presets-check.sh` 的 `FAULT_SYNTHETIC_RE`（L607）以正则匹配 `tests/fault/` 全文，命中 `NewFaultError|InjectFault|KORE_FAULT|FaultKind|faultError(|...` 即判为「合成注入」。命中后分两支：id 在 `scripts/fault-synthetic-pending.txt` → `[WARN]`；不在 → `[FAIL]`（L764–773）。依据 [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 条 c。

`kore-plugin-network` 从未登记（该清单 2026-12-01 首登 20 仓时 network 尚未进索引，见清单 L17 注释）。命中位置与语义：

| 位置 | 内容 | 合成性质 |
| --- | --- | --- |
| `fault_test.go:20` | `kind netop.FaultKind` | `faultRunner` 桩的类型字段 |
| `fault_test.go:25` | `netop.NewFaultError(f.kind, ...)` | 桩 Runner 每条命令直接返回构造的错误，**不拉起任何子进程** |
| `fault_test.go:47` | `kind netop.FaultKind` | `assertFault` 形参 |

**事实核定（关键，不接受「报告说真跑 PASS」当真实性证据）**：

- `tests/fault/` 只有 `fault_test.go` **单文件**（`ls` 实测），**零** `real_*.go`；
- 全仓 `grep -rn "KORE_REAL_FAULT"` **零命中**（所有兄弟仓的真实注入都由它门控）；
- `tests/fault/` 内 `SIGKILL` / `syscall.Kill` / `tmpfs` / `systemd-run` / `memory.max` / `/dev/full` / `exec.Command` **全部零命中**；
- `git log --all --diff-filter=D` 无删除过的 `real_*` 文件。

结论：**network 的四类故障注入 100% 是合成**，不属于「真实已齐、仅剩协议码映射」形态。残留合成为 **3 方法（ifaceList / routeList / portListen）× 四类** 的 `netop.NewFaultError(kind)` 方法级矩阵，只证明 `mapFault`→`classify()` 的协议码映射（`runtime.go:176–187`：kill/timeout→`E_UPSTREAM`、disk→`E_INTERNAL`、cgroup→`E_UNSUPPORTED`+hint）。

> 关于 release-ext 的「fault 真跑 PASS 14/0/0」：本卡实跑为 `go test ./tests/fault/... -v` 共 **6 个顶层 Test / 12 个 RUN（含子测试）/ 0 FAIL**。「14/0/0」量级与之相近，指的是**合成用例执行数**，不是真实注入数——把合成用例跑绿不等于四类物理真实性。登记理由按后者（真实性口径）写，不按前者。

### 2.2 判据①（boundary 缺资源耗尽）

判据实现：`BOUNDARY_CATEGORIES`（L445–450），四类 `异常输入 / 并发 / 权限 / 资源耗尽`，取证面 = **文件名 + 注释行**（`evidence_lines()`，不含可执行代码）。`资源耗尽` 关键词集 = `资源耗尽|耗尽|exhaust|enospc|磁盘满|disk full|out of memory|oom|ulimit|cgroup`（L449）。

修复前 `tests/boundary/boundary_test.go` 的 10 个用例覆盖了异常输入（网卡名/CIDR/metric/严格解码/DNS 上限）、并发（`sync.WaitGroup` 两组）、权限（`E_UNAUTHORIZED`），但**完全没有「上游给出超容量数据」这一面**——没有一处触达 `types.go` 的 `maxIfaceList=256` / `maxAddrPerIface=64` / `maxRoutes=2000` / `maxListeners=2000`。network 不是「无资源耗尽面」：它读的是内核 `ip` / `ss` 的输出，规模由宿主真实状态决定（容器密集、veth 林立、路由全表、ss 过千行），插件无法要求上游变小，只能「限额 + 诚实披露」——这正是第四类要测的东西。

## 3. 修法

### 3.1 判据②：登记（真实注入未落地，如实登记为 v1.1 债务）

`kore/scripts/fault-synthetic-pending.txt` 按现有 20 行格式（`id|date|v1.1|理由`，理由内不得含 `|`）补 1 行，插在 `process` 与 `redis` 之间（保持 id 大致字典序），并在文件头注释追加一行说明补登缘由。

理由行（原文节选）：

```text
network|2026-12-01|v1.1|四类真实注入尚未落地（本仓 tests/fault/ 只有 fault_test.go 单文件、零 real_*.go、
全仓 KORE_REAL_FAULT 零命中，故不适用「真实已齐仅剩协议码映射」口径；release-ext 报告称 network fault
真跑 PASS 14/0/0 指的是合成用例数，不是真实注入）；残留合成为 3 方法（ifaceList/routeList/portListen）×
四类 netop.NewFaultError(kind) 方法级矩阵（faultRunner 桩 Runner 让每条外部命令直接返回 FaultError，
未产生真实 SIGKILL/真实超时/真实 ENOSPC/真实 cgroup OOM），只证明 mapFault→classify() 协议码映射
（kill/timeout→E_UPSTREAM、disk→E_INTERNAL、cgroup→E_UNSUPPORTED+hint）、不证明四类物理真实性；
v1.1 前须补真实注入并删除本行
```

字段校验：`awk -F'|'` 实测 `fields=4`，管道符 3 个（理由内无 `|`），通过 `load_fault_synthetic_pending()` 的 4 字段 + `YYYY-MM-DD` + 期限 `v1.1` 三重格式校验。

**为什么这样修而不是另两种做法**：

- ❌ 补真实注入（`real_*.go` 四类，用 `unshare -rm` 真 ENOSPC / systemd scope 真 OOM 等）——超出本卡写域所对应的最小变更原则与时间预算，且真实注入是**该仓 v1.1 的独立任务**（需要 overlay 注入、tmpfs、scope 回收一整套装置，兄弟仓每仓都是一张独立卡）。本卡职责是「让门禁如实反映事实」，不是「替该仓还清真实性债」。
- ❌ 删掉合成用例让正则不命中——那是**掩盖**：四类协议码映射是有效回归面（`TestHealthyRunnerNoFault` 反例自证也在），删了等于降低覆盖。判据设计本意就是「合成可留，但必须登记 + 限期」。

### 3.2 判据①：补 6 个真实可跑的资源耗尽边界用例

新增 `kore-plugin-network/tests/boundary/resource_exhaustion_test.go`（既有 `boundary_test.go` 一字未改、一例未删）。夹具 `limitsRunner` 按规模**内联生成**上游输出（不落盘、不依赖宿主网络形态），把 `types.go` 四条硬上限逐条钉住：

| 用例 | 覆盖的资源面 | 断言（诚实口径） |
| --- | --- | --- |
| `TestIfaceListOverLimitFailsLoudly` | 网卡条数 `maxIfaceList=256` | 300 张 → `available=false` + `E_UPSTREAM` + 原因含「超过上限」+ `count=0`（**不返回半截网卡表**）；边界内 256 张必须正常可用 |
| `TestIfaceAddrPerLinkLimit` | 单网卡地址数 `maxAddrPerIface=64` | 64 个 OK、65 个 → `E_UPSTREAM` + 含「地址数」（静默只读前 64 条会让人看不到"少了一个地址"） |
| `TestRouteListTruncatesHonestly` | 路由条数 `maxRoutes=2000` | 2500 条 → `truncated=true` + 保留**前** 2000 条（首条 metric=0 验"保留前 N"）；正好 2000 条不得伪标 `truncated` |
| `TestPortListenStaysWithinCapacity` | 监听端口数 `maxListeners=2000` | 2700 条 → 回帧限容至 2000（帧尺寸安全）、顺序保持；正好 2000 条不丢 |
| `TestConcurrentLargeReadsBounded` | 并发 + 资源耗尽组合 | 16 协程同拉 2001 条路由，**每个**结果都独立完成限容 + 截断标注（上限逻辑若有包级可变状态，这里先翻车） |
| `TestOversizedOutputRejectedWithoutPanic` | 超大/畸形输出 | 截断的 JSON → `available=false` + `E_UPSTREAM` + 含「解析」，**不 panic、不拿半截结果冒充成功** |

**为什么这两条口径不同（不是随手定的）**：网卡列表超限选择**硬失败**，因为少一张卡会让 `detectManagement` 错位——面板可能把管理口当普通网卡去停用，属安全事故；路由/监听表选择**限容 + 截断标注**，因为直接失败会让面板完全看不到路由，那是更差的降级。用例分别按生产实现的真实口径断言，不强行统一成一种。

**`boundary-pending.txt` 未改动**：该文件是「存量缺用例的待裁决登记处，不是放行名单」；本次是补齐后真跑通过，按机制「一处补齐并过门禁即删对应行」——本就没登记过 network，所以无需增删。**未触碰**该文件即为正确做法（登记它反而是把已满足的仓降级为 WARN 豁免）。

## 4. 为什么不放宽判据

1. **判据本体零改动**：`scripts/presets-check.sh` 一字未改（`git status` 实测只有 `fault-synthetic-pending.txt` 一个 M）。`FAULT_SYNTHETIC_RE` / `BOUNDARY_CATEGORIES` / `maxIfaceList` 等阈值全部原样。
2. **登记 ≠ 放行**：清单措辞本身写明「不是放行名单，只是带期限的债务登记」。登记后判据② 是 `[WARN]` 而非通过，`v1.1` 期限到期未补真实注入仍是技术债；且清单有陈旧条目反向检查（补齐后不移除会 `[WARN]` 提示）。
3. **拒绝「报告即真实」**：release-ext 说 fault 真跑 PASS，但审计口径是**代码事实**。本卡实测 `real_*.go` 零文件、`KORE_REAL_FAULT` 零命中，因此登记理由写「真实注入尚未落地」，而不是顺手抄成「真实已齐、仅剩协议码映射」——后者会让一笔真实的技术债在账面上消失。
4. **不删用例换绿**：6 个新用例全部是**真实断言生产限额行为**，不是为凑关键词填注释。反向验证过：`资源耗尽` 类关键词出现在文件名与注释里的同时，每条都有一条「边界内对照」正例（256/64/2000/2000 全在界内必须通过），防止「一律报错」的退化实现也能让用例绿。

## 5. 前后对比

命令（两条完全一致）：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
```

| 项 | 修复前 | 修复后 |
| --- | --- | --- |
| 退出码 | **1** | **0** |
| 汇总 | `8 pass, 20 warn, 1 fail` | `8 pass, 21 warn, 0 fail` |
| network 判据② | `[FAIL] 检测到合成注入但未登记…（命中 fault_test.go:20/25/47）` | `[WARN] 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类真实注入尚未落地…）: fault_test.go:20 FaultKind；fault_test.go:25 NewFaultError；fault_test.go:47 FaultKind` |
| network 判据① | `[FAIL] tests/boundary/ 四类覆盖缺 资源耗尽` | 静态四类齐 + 并发证据齐 → 进入实跑，`PASS`（无输出即通过） |
| production 硬判据 | 24 条 · 通过 **23** 条 | 24 条 · 通过 **24** 条 |
| 判据② 实跑 | 24 仓 → PASS 24 / 不通过 0 | 24 仓 → PASS 24 / 不通过 0（累计 26.2s） |
| 判据① 实跑 | 静态通过 **23** 仓 → PASS 23 / 不通过 0 | 静态通过 **24** 仓 → PASS 24 / 不通过 0（累计 26.6s） |
| 合成登记 WARN | 20 条 | 21 条（+network，预期内） |

`0 fail`。剩余 `21 warn` 全部是**预期内的合成登记 WARN**（20 条存量 + network 1 条），无其他 WARN 类别残留。其他 23 个 production 仓结论零变化。

**稳定性复跑（network 之外项目的偶发抖动，如实记录）**：`presets-check` 连续多轮复跑中，有 2 轮出现非 network 的 `[FAIL] … db-mysql: 判据①不满足：go test ./tests/boundary/ … --- FAIL: TestInstanceProbeUnreachableKeepsFalse`，其余轮次均为 `8 pass/21 warn/0 fail`。单独复跑该用例 `go test ./tests/boundary/ -count=1 -run TestInstanceProbeUnreachableKeepsFalse` → PASS，连续 5 次全量 `db-mysql/tests/boundary` → 全 PASS，最近 4 轮完整 `presets-check` → 全部 `0 fail`。该用例是 `t.Parallel()` + 外部替身脚本的时序抖动，属 db-mysql 仓既有问题，**不在本卡写域、未触碰、未掩盖**；本卡的 network 两条 FAIL 在所有轮次中均未复现。

## 6. 退出码与命令证据

```text
# 门禁
$ cd kore && bash scripts/presets-check.sh
$ echo $?
0
presets-check: 8 pass, 21 warn, 0 fail

# network 两套测试（默认）
$ cd kore-plugin-network
$ GOWORK=off GOCACHE=/tmp/gocache-netg GOTMPDIR=/tmp/gotmp-netg go test ./tests/boundary/... -count=1
ok  github.com/pengtang1024/kore-plugin-network/tests/boundary  0.056s
BOUNDARY_EXIT=0

$ GOWORK=off GOCACHE=/tmp/gocache-netg GOTMPDIR=/tmp/gotmp-netg go test ./tests/fault/... -count=1
ok  github.com/pengtang1024/kore-plugin-network/tests/fault  0.004s
FAULT_EXIT=0

# 加严：-race（并发用例 + 限额逻辑）
$ GOWORK=off GOCACHE=/tmp/gocache-netg GOTMPDIR=/tmp/gotmp-netg go test -race ./tests/boundary/... -count=1
ok  github.com/pengtang1024/kore-plugin-network/tests/boundary  1.412s
RACE_EXIT=0

# 格式与静态检查
$ gofmt -l tests/            → 无输出（全部已格式化）
$ GOWORK=off go vet ./tests/... → VET_EXIT=0
```

boundary 用例清单（16 个，原 10 + 新 6，全 PASS）：

```text
--- PASS: TestInvalidIfaceName / TestInvalidCIDR / TestGatewaySameSubnetEnforcement
--- PASS: TestDNSValidation / TestUnknownFieldRejected / TestRouteMetricRange
--- PASS: TestConcurrentJournalWrites / TestConcurrentReadCalls
--- PASS: TestManagementIfaceEnvVarOverrides / TestNoAnyEscape
--- PASS: TestIfaceListOverLimitFailsLoudly      (新)
--- PASS: TestIfaceAddrPerLinkLimit              (新，含 上限内/超上限 子用例)
--- PASS: TestRouteListTruncatesHonestly         (新)
--- PASS: TestPortListenStaysWithinCapacity      (新)
--- PASS: TestConcurrentLargeReadsBounded        (新)
--- PASS: TestOversizedOutputRejectedWithoutPanic (新)
```

fault 实跑：6 顶层 Test / 12 RUN（含子测试）/ 0 FAIL / exit 0。

## 7. git diff 与提交

改动面（`git status --porcelain` 实测，共 2 个文件，全在写域内）：

| 仓 | 文件 | 状态 |
| --- | --- | --- |
| `kore-plugin-network` | `tests/boundary/resource_exhaustion_test.go` | 新增，439 行 |
| `kore` | `scripts/fault-synthetic-pending.txt` | `M`，+3 行（1 条登记 + 2 行头注释） |
| `kore` | `.agents/verify/net-gate-fix.md` | 新增（本文件） |

**未触碰**：`scripts/presets-check.sh`（判据本体）、`scripts/boundary-pending.txt`、`tests/boundary/boundary_test.go`（既有用例）、`tests/fault/fault_test.go`、其余 23 个插件仓、索引仓。

提交（精确 `git add <file>`，无 `git add .`、无 amend、不 push）：

| 仓 | commit sha | 提交信息 | 文件数 |
| --- | --- | --- | --- |
| `kore-plugin-network`（master） | **`36b0559`** | `[agent:net-gate-fix] test(boundary): 补资源耗尽类边界用例，清除 G-20 判据① FAIL` | 1 file, +439 |
| `kore`（main） | **`7b66384`** | `[agent:net-gate-fix] fix(presets-check): 登记 network 合成故障债务，清除 G-20 判据② FAIL` | 2 files, +202 |
| `kore`（main） | **`ad31280`** | `[agent:net-gate-fix] docs(verify): 补 presets-check 复跑稳定性记录（db-mysql 偶发抖动非 network）` | 1 file, +10−7（仅本文件） |

两仓提交后工作区均只剩他人的未跟踪文件（`kore` 侧为历史既有 `??` 项，非本卡产生），本卡改动零残留。均带 `-s`（DCO 签名），均未 push、未 amend。

## 8. 残余（如实报告，不掩盖）

1. **network 四类真实注入仍未落地**（本卡登记为 v1.1 债务，未替其还清）。当前 `tests/fault/` 是纯合成的方法级协议码矩阵：`faultRunner` 桩 Runner 直接返回 `FaultError`，**没有**真实 SIGKILL / 真实超时 / 真实 ENOSPC / 真实 cgroup OOM。兄弟仓的标准装置（`unshare -rm` + 64 KiB tmpfs 真 ENOSPC、`systemd-run --user --scope -p MemoryMax=32M` 真内核 OOM、`exec sleep` 真超时 + `Wait` 回收、外部 `kill -9` 真 SIGKILL，全部由 `KORE_REAL_FAULT=1` 门控）在 network **一个都没有**。补齐后须删除 `fault-synthetic-pending.txt` 的 network 行（届时清单陈旧检查会提示）。
2. **`portListen` 的 `truncated` 标注缺口（生产代码既有缺陷，不在本卡写域）**：`parseSS` 在 `len(listeners) >= maxListeners` 时直接 `break`（`ports.go:96`），因此 `portListen` 里的 `if len(listeners) > maxListeners` 分支（`read.go:221–224`）**永不命中**，`result.Truncated` 恒为 `false`——即「条数被限容但未标注截断」，与 `routeList` 的「限容 + 诚实标注」口径不一致。本卡用例只断言已被保证的性质（限容与顺序），缺口在此显式记债，未在用例里用宽松断言把它粉饰成"设计如此"。修法：`parseSS` 返回 `(listeners, truncated)` 或在 `portListen` 侧比对原始行数。属生产代码改动，按纪律留给独立卡（需同步 `CHANGELOG` + dist sha）。
3. **network 无真实 ENOSPC 面**：network 唯一的自有落盘面是 `<KORE_STATE_DIR>/network-changes.jsonl`（只有显式 `dry_run=false` 才写），是比兄弟仓窄得多的面。补真实 disk 类时目标应锁定该账本路径（`journal.Append` 的 `OpenFile`/`Write`/`Sync`）。
4. **`presets-check.sh` 的合成登记 WARN 计数会长期停在 21 条**，直到各仓 v1.1 补齐真实注入并移出清单。这是判据设计意图（债务可见化），不是本卡引入的问题。

## 9. 一句话结论

2 条 FAIL 均为**测试债务**而非门禁误报：判据② 按 ADR-0072 如实登记为 v1.1 合成债务（理由基于「零 `real_*.go`、`KORE_REAL_FAULT` 零命中」的代码事实，而非抄报告结论），判据① 补齐 6 个真实可跑的资源耗尽边界用例（把 `maxIfaceList=256` / `maxAddrPerIface=64` / `maxRoutes=2000` / `maxListeners=2000` 四条硬上限逐条钉住，含正例对照与并发组合）；门禁本体一字未改、既有用例一例未删，`presets-check` 由 `8 pass/20 warn/1 fail`(exit 1) 转为 `8 pass/21 warn/0 fail`(exit 0)，network 两套测试默认与 `-race` 全 exit 0。
