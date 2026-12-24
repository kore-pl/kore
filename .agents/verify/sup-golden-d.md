> 状态: 已完成 · 归属: sup-golden-d（task-183）· 更新: 2026-12-01
> 判据真源: kore/.agents/verify/matrix-retirement-audit.md §3.7（discover ②）· §4.4 红线 · ADR-0072（fault-gate B 方案）
> 写域: 仅 `kore-plugin-discover/tests/fault/`（8 文件，commit `544cd0a`）+ 本报告；生产代码与 pending 登记零改动

# task-183 · discover 合成矩阵 ② 契约同源落地（sup-golden-d）

## 0. 结论摘要

| 项 | 结论 |
| --- | --- |
| 处理选择 | kill/timeout：**真实样本承接**（契约同源，faultContract 唯一真源）；disk/cgroup：**保留合成 cell + 登记行**（任务卡二选一取「保留 + 注明」），两文件注明「无物理面 · classify() 映射护栏」 |
| 提交 | `544cd0a`（discover 仓 develop 分支）`[agent:sup-golden-d] test(fault): 矩阵断言面契约同源化（task-183）`，git commit -s（DCO），仅 tests/fault 8 文件 |
| 验证 | gofmt clean · `go vet ./...` exit 0 · 默认 `go test ./...` exit 0（5 包）· `KORE_REAL_FAULT=1` fault 套件 10/10 PASS exit 0 · presets-check 终态 `8 pass, 20 warn, 0 fail`（与基线一致） |
| pending 行建议 | **保留**（② 不退役）；行文建议增补「cell 保留为映射护栏 + 契约同源」（不改文件，见 §6） |

## 1. 处理选择与理由

### 1.1 kill/timeout —— 真实样本承接矩阵断言面

- 引入 `faultContract{code, fragments}` + `assertFaultContract`（helper_test.go:33-119），照 db-mysql ② 范式（审计 §1.2）：契约是唯一真源，合成矩阵（`assertFault`）与真实样本共用同一份契约对象，任一侧改协议码或文案，另一侧立刻变红。
- **timeout（协议面真承接）**：真实整体预算超时样本 `TestRealTimeoutSlowVersionProbeAbortsReadable`（real_timeout_test.go:47）改走 `assertFaultContract(..., timeoutContract)`，与合成 timeout cell（timeout_test.go:19）同契；片段「超时」取真实/合成两侧文案交集（真实「探测超时：超出整体预算，请重试或缩小探测范围」∩ 合成「调用超时: …」）。真实面另加硬断言：文案必须含「探测超时」，不得被注入分支的「调用超时: …」顶替（负向对照防分支误判）。真实证据原文：`E_UPSTREAM "探测超时：超出整体预算，请重试或缩小探测范围"`（real_timeout_test.go:94 log，预算 3s 到点、调用耗时 3.0019s、`kill(pid,0)=ESRCH`）。
- **kill（物理面承接、协议面护栏）**：只读探测面没有 kill 类执行面错误的真实协议生产者（真实 kill 表现为探测目标死亡后生产 /proc 复扫 `running` 翻转 + 可读文案，real_kill_test.go——物理真实性由它承接）；`killContract`（E_UPSTREAM +「进程被信号 9 终止」）锁的是「未来执行面报出 kill 类错误时协议码与文案不漂」，为映射护栏——该判断写进 kill_test.go 与 helper_test.go 注释。

### 1.2 disk/cgroup —— 二选一取「保留 + 注明」（选项 b）

理由：

1. 审计 §3.7 ② 原口径即「disk/cgroup 两类 cell 保留合成并保留登记行——classify 里映射到协议码的路径物理不可达，删除等于撤护栏」；本仓实证：hostSource 只读（stat/read/glob）、插件零落盘点、无限额面。
2. 备选（a）「协议常量直测映射」评估后不取：它把断言面从「3 方法全链路 `Runtime.Call → loadXxx → Source 故障 → classify`」收窄为「classify 单点直测」（三方法 wiring 已由 kill/timeout cell 覆盖，等价不增强），且需同步改 pending 行文（「3 方法×四类」→「2 类」）——pending 文件不在本卡写域，过渡期会出现行文与代码不一致。
3. 保留使 presets-check 命中面 / WARN 数稳定，登记行只需行文增补，由 pending owner 执行。

disk_test.go / cgroup_test.go 已按审计要求注明保留理由（无物理面、护栏锁、不补伪真实用例、删除等于撤护栏）。

## 2. 映射表（矩阵断言面 → 契约 → 承接）

| 故障类 | 契约 | code | fragments（vs 基线） | 物理面 | 断言承接 |
| --- | --- | --- | --- | --- | --- |
| kill | `killContract` | E_UPSTREAM | 「进程被信号 9 终止」（**收紧**，原「信号 9」） | 真实：探测目标被外部 kill -9 + Wait 回收 → 生产 /proc 复扫 running 翻转（real_kill_test.go） | 协议映射 = 合成护栏 cell ×3 方法；物理面 = 真实用例 |
| timeout | `timeoutContract` | E_UPSTREAM | 「超时」（真实∩合成交集，等价） | 真实：整体预算 3s 到点 E_UPSTREAM「探测超时…」；命令预算 500ms → version_source=unknown（real_timeout_test.go 两用例） | 协议映射 = 合成 cell + **真实样本同契** |
| disk | `diskContract` | E_INTERNAL | 「磁盘满」（等价） | 无（hostSource 只读、零落盘点） | 合成护栏 cell（注明无物理面） |
| cgroup | `cgroupContract` | E_UNSUPPORTED | 「cgroup 限额触发」（**收紧**，原「cgroup」） | 无（无限额面） | 合成护栏 cell（注明无物理面） |

- cell 面：3 方法（services/ports/summary）× 4 类 = 12 cell **全保留**；断言对比基线**只收紧不放宽**（kill/cgroup 片段加强，timeout/disk 等价）。
- 附加面：`TestKillFaultContract` 增加契约断言；`sanityNoFault`/healthy 对照保留；real_timeout 负向对照（「探测超时」硬断言）新增。

## 3. grep 复核

- **构造点唯一性**：`grep -rn "probe.NewFaultError" --include='*.go' .` 排除 tests/fault 后零命中（exit 1）——`NewFaultError` 唯一构造点 = tests/fault/helper_test.go:87/:92；生产仅 types.go:98 定义（零调用）。审计红线 3 前提成立。
- **classify 分支**：internal/probe/runtime.go:277-299 四分支即契约锚点；services.go:134/:153 与 server_version.go 6 处为传播护栏（`errors.As` 短路，注入错误不许被版本降级吞掉）——本轮零改动。
- **检测词命中面（FAULT_SYNTHETIC_RE）**：恰 4 条全在 helper_test.go（:82 FaultKind / :87 NewFaultError / :92 NewFaultError / :131 FaultKind）；基线 4 条（:19/:24/:29/:54）→ 行号平移、条数不变，pending 登记依据不变。披露：撰写过程中注释曾误增 2 条「不是真实」自述词命中（helper:73 / cgroup:17），已改写为「不是物理」消除噪音，命中面维持干净。
- **改动范围**：`git show --stat 544cd0a` = tests/fault/ 8 文件，+134/−25；生产代码、scripts/、pending 登记零改动。

## 4. presets-check 变化（前后对照）

| 时点 | 结果 | discover 采样命中 |
| --- | --- | --- |
| 基线（改前） | `presets-check: 8 pass, 20 warn, 0 fail`（exit 0） | helper_test.go:19/:24/:29（FaultKind/NewFaultError×2） |
| 终态（提交后复跑） | `presets-check: 8 pass, 20 warn, 0 fail`（exit 0） | helper_test.go:82/:87/:92（FaultKind/NewFaultError×2，行号平移） |

- WARN 数不降 = ② 保留登记行的预期形态（审计 §4.1：WARN 20→6 只发生在 ① 批次）；discover 行 WARN 文本不变。
- 四类命中面（FAULT_CATEGORIES）：kill/timeout/disk/cgroup 文件名命中不变，无类别消失（审计红线 2 满足）。
- **过程观察（归属披露）**：中途一次复跑曾出现 1 FAIL，归属 **kore-plugin-process 仓兄弟 agent 的在途未提交改动**（该仓未跟踪 `contract_test.go`，报「协议码 E_UPSTREAM 被两条契约占用（kill 与 timeout）——码面互异守护失效」；git status 实证 7 个 M + 1 个 ??，均非本卡改动）；discover 自身全量 go test exit 0，终态复跑该 FAIL 已消失（对方树转绿）。**跨仓提示**：process 兄弟卡新立的「码面互异守护」若收口采纳，与本仓 kill/timeout 同为 E_UPSTREAM 的契约形态（与 db-mysql 范式一致）存在口径冲突，需在 ADR-0072 §7.4 复审时统一裁决。

## 5. 验证证据（命令 + 退出码）

| 命令（cwd = kore-plugin-discover，presets 除外） | 退出码 | 关键输出 |
| --- | --- | --- |
| `gofmt -l .` | 0 | 无输出（clean） |
| `go vet ./...` | 0 | — |
| `go test -count=1 -timeout 200s ./...`（默认/全量） | 0 | 5 包 ok：root 0.004s / probe 2.396s / boundary 0.028s / e2e 0.495s / fault 0.004s |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`（真跑） | 0 | 10/10 PASS：real kill 0.35s、real timeout 整体预算面 3.00s（证据见 §1.1）、命令预算面 0.69s；合成 12 cell 全过 |
| `bash scripts/presets-check.sh`（cwd = kore） | 0 | `8 pass, 20 warn, 0 fail` |

## 6. pending 行建议（不改文件，由 pending owner 执行）

**建议：保留（移出条件未满足）。**

理由：② 的判据是「行保留但同源」——合成注入（faultSource / probe.NewFaultError）仍在，检测词命中 4 条，登记机制依赖该命中面；删除 disk/cgroup cell = 撤映射护栏（审计红线 1），kill/timeout cell 是三方法 wiring 的锁。同源化提升债务质量，不改变期限语义（审计红线 6）。

建议行文增补（现有行文已含「未补伪真实用例」，追加两句）：

- 「残留合成 cell 保留为 classify() 映射护栏：kill/timeout 与真实样本契约同源（faultContract 唯一真源，real_timeout 整体预算面同契），disk/cgroup 无物理面（注明于 disk_test/cgroup_test）」；
- 「断言面 3 方法×四类 12 cell 全保留，片段较基线收紧（kill「进程被信号 9 终止」、cgroup「cgroup 限额触发」）」。

## 7. 风险与交接

- 契约同源后，若生产 classify 文案/码改动（如「进程被信号 9 终止」「cgroup 限额触发」），合成 cell 与真实 timeout 用例**同时变红**——这是锁生效，不是回归；改文案必须同步契约（单点）。
- process 兄弟卡的「码面互异守护」若收口采纳，需复核对本仓 kill/timeout 同码契约的适用性（见 §4 披露），裁决走 ADR-0072 §7.4。
- 本报告与提交均在 discover 仓 develop 分支；报告文件本身未提交（本卡提交写域仅 tests/fault）。
