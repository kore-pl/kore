> 状态: accepted · 归属: architect+implementer（task-74）· 更新: 2026-12-01 · 里程碑: M5
> ADR 状态: accepted（2026-12-01：lead 裁决「默认最多 3 次连续尝试、1s/2s/4s 指数封顶」；关闭 [waf 分级审计](../../.agents/verify/waf-grading-audit.md) B2 的**内核侧实现缺口**）
> 关联: [ADR-0070](./0070-waf-product-grade-18-2.md)（B2 登记来源）、[PLUGIN-CATALOG](../PLUGIN-CATALOG.md) §8 DoD、[CORE](../CORE.md) §4.4（旧退避口径）、[MILESTONE-M1](../MILESTONE-M1.md) §5 #3、[G-01 / G-06 / G-19 / G-23](../../AGENTS.md)
> 纪律: 只登记证据、裁决、被否项与复审条件；不改 waf / 索引仓 / 运行实例；不 push、不改写历史。`file:line` 中「改动前」均以 `b8608c1` 为准，「改动后」以本卡提交为准。

# ADR-0071：supervisor 崩溃自动退避重试（3 次 · 1s/2s/4s）

## 0. 问题

`PLUGIN-CATALOG` §8 DoD（`:114`）要求插件「`kill -9` 后按退避重启；`failed` 不无限重拉」。改动前 `internal/core/supervisor` 的实际行为是：

- 崩溃只把状态置 `failed` 并记 `plugin.crash`，**不拉起**（`start.go` 的 `reap`，`b8608c1`）；
- `View.Restarts` 明写「M1 只计数，不做退避」（`view.go:30`），`StateFailed` 注释是「需人工 enable 才重试」（`instance.go:27`），包注释把退避重启整体归 M1-12/13（`manager.go:8-9`）；
- `docs/MILESTONE-M1.md:106` 登记为未做，waf 独立审计（task-68，`5551d70`）据此把 **B2** 列为 v1.1 前非阻断技术债：内核无实现、waf fault 套件也无重启/退避断言。

同时存在**文档与代码的第二重漂移**：`docs/CORE.md` §4.4 与 `docs/PLUGIN-PROTOCOL.md` §6 写的是旧方案「1/2/4/8/16/32/60 s，稳定 10 分钟清零，10 分钟内 5 次 → failed」，`docs/ARCHITECTURE.md` §7 也沿用该序列——代码里一行都没有。旧方案与本轮 lead 裁决（3 次 / 1s / 2s / 4s）不同，必须由 ADR 收口，不能让「文档一套、代码另一套、裁决第三套」继续漂。

## 1. 裁决

### 1.1 策略参数（默认值，均可经 `supervisor.Options` 覆盖）

| 参数 | 默认值 | 语义 |
| --- | --- | --- |
| `RetryMax` | **3** | 崩溃后连续自动重试次数上限；耗尽即停，不再拉起 |
| `RetryBase` | **1s** | 第 1 次重试前等待；后续每次 ×2 |
| `RetryMaxDelay` | **4s** | 单次等待上限；默认三次恰为 `1s → 2s → 4s` |
| 计数清零 | 启动成功（`markReady`） | 稳定 ready 后再次崩溃重新从 1s 起算 |
| 显式意图 | `enable` / `invoke` | 取消待执行重试、清零计数并立即尝试（耗尽后同样可再试） |
| 主动 Stop | `Stop` | 取消重试，不自动拉起；已执行中的尝试等其结束后由 Stop 回收 |

### 1.2 触发条件（什么算「崩溃」）

只有 **`ready` 状态下进程自行退出**（`reap` 观察到 `state == ready` 且 `Wait` 返回）才触发自动重试。以下都**不算**崩溃、不重试：

- 主动 `Stop`：先把状态置 `draining` 再发 `kore.shutdown`/`SIGKILL`，`reap` 看到的是 `draining`；
- lazy 空闲退出：走同一 `Stop` 路径；
- oneshot 调用结束回收：走同一 `Stop` 路径；
- 启动期失败（hello 超时、hello 校验拒绝、exec 失败、槽位拒绝）：属于一次**失败的重试尝试**，由重试循环计数，不额外触发新一轮崩溃调度。

### 1.3 状态机（不新增状态）

| 当前 | 事件 | 目标 | 动作 / 条件 |
| --- | --- | --- | --- |
| ready | 进程自行退出（非 Stop） | failed | 记 `plugin.crash`（detail 含 attempts / next_delay）；`attempts=0` 时调度第 1 次重试（1s） |
| failed | 退避到期（代次仍有效） | starting | 走与显式启动相同的槽位准入 + 冷启动闸门；第 N 次尝试等待 `base·2^(N-1)`（封顶 4s） |
| starting | hello 成功 | ready | `markReady` 清零连续失败计数 |
| starting | 启动失败 | failed | `attempts++`；未达 3 次则调度下一次退避；达到 3 次记 `plugin.retry_exhausted` 并停止调度 |
| failed | 显式 enable / invoke | starting | `resetRetry`：取消待执行重试、清零计数，立即尝试 |
| ready / starting / failed | 主动 Stop | draining → stopped | `cancelRetry` + 等启动锁；不得被自动重试复活 |
| failed（耗尽） | 无外部动作 | failed | 保持；直到下一次显式 enable / invoke |

**退避等待期状态保持 `failed`**（最后错误可见），重试执行时短暂 `starting`，耗尽后仍 `failed`。不引入 `backoff` / `degraded` 等新状态：运行期协议、前端状态映射与 `/system/info` 都按现有状态集消费，加状态需要同轮改协议与 UI，收益仅是展示倒计时，本轮不做（见 §4-D/G）。

### 1.4 显式意图优先（耗尽后的再试语义）

- `Start` / `Ensure` 在进入任何 lifecycle 分支前调用 `resetRetry`：取消上一轮崩溃循环的待执行定时器、`attempts=0`；
- `Stop` 先 `cancelRetry` 再取启动锁，保证「主动停止」不会被 1s 后的自动重试复活；
- 因此 lazy 耗尽后 `failed` 直到下次显式 invoke；`enable` 也可作为显式恢复入口；oneshot 每次调用本就是新进程，**不自动重试**。

### 1.5 并发、槽位与防重启风暴

- **串行化**：冷启动主体与 `Stop` 共用实例级 `opMu`（锁序恒为 `gate → opMu`）；退避重试经带守卫的 `startResidentGuarded` / `ensureLazyGuarded` 进入同一闸门，守卫在 `opMu` 内复核代次——Stop 已取消时不再拉起，Stop 在重试拉起中则等其结束后回收，杜绝「Stop 早退 + 重试留下无主进程」。
- **槽位**：重试重新走 `admitResident` / `admitSlot`，不因崩溃保留空占位，也不因重试突破 resident 配额或总槽位上限；准入拒绝按一次失败尝试计数（不静默超卖）。
- **lazy 空闲计时**：重试成功后由重试路径 `rearmIdleLocked`，否则 lazy 会被重拉后永久常驻（G-19）。
- **无轮询**：每次退避只创建一个单次 `Timer`（`defer Stop`），等待协程有界（最多 3 次），不使用 ticker（G-19 定时器白名单）。
- **风暴上限**：单插件一次崩溃最多 3 次拉起，间隔 1/2/4s；计数是**进程内**的，kored 重启后清零（见 §6 复审条件 5）。

### 1.6 审计事件与 detail

| 动作 | 主体 / 结果 | 触发点 | detail |
| --- | --- | --- | --- |
| `plugin.crash` | system / error | 崩溃事件发生（原有事件，本卡扩展 detail） | `err`、`pid`、`attempts`（即将执行的重试序号；oneshot 为 0）、`next_delay`（`1s`/`2s`/`4s`/`0s`） |
| `plugin.retry` | system / ok·error | 每次实际执行的重试启动（原有事件） | `from`、`restarts`（失败尝试数） |
| `plugin.retry_exhausted` | system / error | 第 3 次尝试失败、停止自动拉起 | `attempts=3`、`next_delay=0s`、`err`（最后错误） |

命名口径：薄壳门禁禁止 `create/restart/deploy` 整词出现在可执行代码里（`scripts/thin-shell-check.sh`），因此不用 `plugin.restart*`；`retry` / `retry_exhausted` 是与 `AuditRestart = "plugin.retry"`（M3-C 先例）一致的语义等价命名。

### 1.7 可测试性注入

| 注入点 | 类型 | 用途 |
| --- | --- | --- |
| `Options.Clock` | `Clock`（`NewTimer` → `Timer`） | 假时钟精确断言 1s/2s/4s 与「耗尽后不再调度」，测试不真实等待 |
| `Options.Command` | `func(name string) *exec.Cmd` | 替换 / 包装进程启动器，统计拉起次数、注入启动失败 |

`Clock` / `Timer` 是 supervisor 自有最小接口（生产实现是 `time.Timer` 包装），不引入新依赖。

### 1.8 实现落点

- 新增 `internal/core/supervisor/backoff.go`：参数、`Clock`/`Timer`、`planCrashRetry`、`startRetry`/`runRetry`、实例侧 `beginRetry`/`cancelRetry`/`resetRetry`/`settleRetry`；
- `start.go`：`startGuarded`（`opMu` + 守卫）、`command`（启动器注入）、`reap` 崩溃分支调度重试并扩展 crash detail；
- `manager.go`：`Start`/`Ensure` 显式意图重置、`startResidentGuarded`、`startIfNeededGuarded`；
- `lazy.go`：`ensureLazyGuarded`；`stop.go`：`cancelRetry` + `opMu`；`instance.go`：重试字段、`opMu`、`markReady` 清零；`options.go`：参数与默认值；`audit.go`：新事件常量。

## 2. 证据

本卡测试（`internal/core/supervisor/backoff_test.go`，假时钟 + 假插件）：崩溃 → 1s 后成功且成功清零；连续 3 次失败 → `failed` + 耗尽审计且不再拉起/不再调度；主动 Stop 取消待执行重试；oneshot 崩溃不重试；lazy 崩溃同策略并重新计时；lazy 耗尽后显式 invoke 再试。命令与退出码见 `.agents/verify/supervisor-backoff.md`。

## 3. 被否方案

| 方案 | 否决理由 |
| --- | --- |
| A. 沿用 `docs/CORE.md` §4.4 旧方案（1/2/4/8/16/32/60 s + 10 分钟/5 次） | 与 lead 本轮裁决冲突；最长 60s 等待把「崩溃后恢复」拖到分钟级，且 10 分钟窗口需要持久化时间窗（进程内单调时钟跨重启失效），复杂度高于收益；现有代码本来就没实现它，没有兼容包袱 |
| B. 无上限重试 / 固定 1s 快速重试 | 直接违反 DoD「`failed` 不无限重拉」，并形成重启风暴（hello 秒退场景 1s 一次持续打满 CPU / 日志） |
| C. 崩溃直接 `failed`、不自动拉起（维持现状） | DoD 要求自动退避重启；瞬时崩溃会让能力一直不可用直到人工 enable，把可用性问题转给用户 |
| D. 新增 `backoff` / `degraded` 状态 | 运行期协议、前端状态映射、`/system/info` 与文档状态机都要同轮改；收益只是展示倒计时，而 `failed + last_error + 审计` 已满足可观测性 |
| E. 后台 ticker 扫描所有插件到期重试 | 违反 G-19 定时器白名单（只允许 scheduler 单 ticker）；每插件一个单次 timer 已足够，且不会空转 |
| F. 插件改由 systemd transient unit 托管、用 `Restart=on-failure` | 破 G-04/G-05（插件进程不是 systemd 服务）与 G-01 薄壳边界；重启策略会被拆到内核之外，审计与槽位仲裁失效 |
| G. 退避窗口保持 `starting` 并显示倒计时 | 需要新状态或新字段 + 前端改造；本轮只收口内核行为，展示层不扩容 |
| H. 测试里真实 `sleep 1/2/4s` | 慢且易 flaky；注入时钟可以精确断言序列与「不再调度」，是本卡明确要求的测试方式 |
| I. 只在 waf fault 套件补断言、不改内核 | B2 的根因是内核没有实现；waf 仓断言只能证明缺口。本卡只闭环内核侧，waf 侧断言仍按 ADR-0070 复审保留 |

## 4. 后果与遗留

- **B2 内核侧关闭**：崩溃自动退避重试已实现并单测；waf fault 套件仍没有重启/退避/`failed` 断言，ADR-0070 复审条件 #2 只满足一半，B2 作为 **waf 侧**技术债保留，不虚报已关闭。
- **旧文档口径待同步（G-06，不在本卡写域）**：`docs/CORE.md` §4.4、`docs/ARCHITECTURE.md` §7、`docs/PLUGIN-PROTOCOL.md` §6、`docs/GLOSSARY.md` 的监督器描述仍写旧序列；本 ADR 是运行时唯一口径，后续文档卡按本 ADR 改，不得反向改代码迁就旧文。
- **审计动作清单待同步**：`docs/DATA-MODEL.md` §9 的 action 列举未含 `plugin.retry_exhausted`（string 不改变 store schema），随上述文档卡同步。
- `View.Restarts` 语义变为「启动失败累计次数（含重试失败）」；`httpapi/alerts.go` 的反复重启告警阈值因此会更早触发，属期望行为，不改阈值。
- 计数只存在进程内：kored 重启后崩溃循环计数从 0 开始。进程内 3 次上限已足以挡住单次风暴；跨 kored 重启的持久化冷却见 §6。
- 每个待重试实例最多 1 个单次 timer、1 个等待协程；Stop / 耗尽会释放，无泄漏。

## 5. 检查方法（可复核）

```bash
# 1) 构建与 supervisor 全量 race
GOCACHE=/tmp/gocache-b2 GOTMPDIR=/tmp/gotmp-b2 go build ./...; echo "build=$?"
GOCACHE=/tmp/gocache-b2 GOTMPDIR=/tmp/gotmp-b2 go test -count=1 -race ./internal/core/supervisor/...; echo "race=$?"

# 2) 薄壳边界（审计动作命名不得出现禁用整词）
bash scripts/thin-shell-check.sh; echo "thin-shell=$?"

# 3) 文档门禁
bash scripts/docs-check.sh; echo "docs-check=$?"

# 4) 定向复核退避用例（-run 过滤，假时钟不真实等待）
GOCACHE=/tmp/gocache-b2 GOTMPDIR=/tmp/gotmp-b2 \
  go test -count=1 -race -run 'TestCrashBackoff|TestActiveStop|TestOneshotCrash|TestLazyCrash|TestLazyExhausted' \
  ./internal/core/supervisor/ -v
```

判定：1)–3) 全部 exit 0；4) 六个用例全 PASS。

## 6. 复审条件

1. **默认参数变更**（`RetryMax` / `RetryBase` / `RetryMaxDelay`）或改回旧文档序列 → 必须新开 ADR 或追加本 ADR 注记，并同轮同步 §5 与旧文档。
2. **新增 lifecycle** 或 oneshot 改为自动重试 → 重审 §1.2/§1.3 的触发集合。
3. **需要退避倒计时 / 独立展示状态** → 重审方案 D/G（协议 + 前端 + 文档同轮）。
4. **审计动作或 detail 键变更** → 同轮同步 `DATA-MODEL` §9 与 §1.6。
5. **出现 3 次上限仍不足的崩溃风暴**（跨 kored 重启的重复崩溃循环）→ 评估持久化失败计数 / 冷却窗口；本轮明确不做，不得以「已有 3 次」为由宣称覆盖。
6. **进程启动器 / 时钟注入点被移除或改名** → 本 ADR §1.7 与测试方式失效，须同轮更新。

## 7. 追加（task-81 · 审计 detail 与 restarts/crashes 口径，2026-12-01）

> 本节为 append，不改写 §1–§6 的历史记录；与 §1.6 冲突处，以本节为现行口径。

### 7.1 P2-1：失败的重试事件补 `from` / `restarts`

`plugin.retry` 失败分支此前用 `detail("err", …)` 整体替换 detail，单条事件只能看到错误、看不到是第几次尝试。现改为在基础 detail 上追加 `err`：

- `plugin.retry`（ok）detail = `from=failed`、`restarts=<启动失败累计>`、`crashes=<崩溃累计>`；
- `plugin.retry`（error）detail 在上述基础上追加 `err=<失败原文>`。

启动失败次数由 `instance.restarts` 在 `markFailed` 时累加，因此失败事件里的 `restarts` 已包含本次失败（第 1/2/3 次分别为 `1`/`2`/`3`）。

### 7.2 P2-2：耗尽后显式 enable 补 admin 审计

耗尽（`plugin.retry_exhausted`）后用户显式 `enable` 是新的用户意图。除 `start()` 已记的 `system` / `plugin.retry` 外，`Manager.Start` 在本次恢复路径额外记一条 `admin` / `plugin.enable`：

- result：拉起成功 `ok`、失败 `error`；
- detail：`from=failed`、`restarts`、`crashes`、`exhausted=true`，失败时另带 `err`。

`exhausted` 只在进入本次 enable 前连续失败次数已达 `RetryMax` 时出现；**未耗尽**的 failed 恢复仍只记 `system/plugin.retry`（不产生重复 admin 事件，保持既有四类事件口径）。区分方式：`subject=admin + action=plugin.enable` 是用户意图，`subject=system + action=plugin.retry` 是系统实际拉起。

### 7.3 P2-3：`restarts` / `crashes` 口径

| 计数 | 位置 | 语义 | 清零 |
| --- | --- | --- | --- |
| `View.Restarts` | supervisor | 启动失败累计次数（显式启动失败 + 自动重试失败；`markFailed` +1） | 不因成功清零 |
| `View.Crashes` | supervisor（本卡新增） | 崩溃累计次数（`ready` 进程意外退出；`reap` +1） | 不清零 |
| `retryAttempts` | supervisor 内部 | 连续启动失败次数（退避调度与 `retry_exhausted.attempts` 用） | `markReady` / 显式 enable\|invoke |
| `plugin_state.restarts`（HTTP `restarts`） | `cmd/kored` 持久化 | 重启类事件累计水位 = `max(持久化, View.Restarts)` + 崩溃对账 +1 | 只增不减 |

**为什么不把对外 `restarts` 改成「连续失败、成功清零」**：`plugin_state.restarts` 是持久化的单调水位，`/api/v1/plugins` 的 `restarts>3` 告警与 `GET /system/info` 的聚合按累计值解释；改成可清零会让持久语义回退，需要同轮改 `cmd/kored` 对账（`daemon.update` / `countCrashLocked`）、`httpapi` 类型与存量数据迁移，超出本卡写域。**连续失败口径**已由 `retryAttempts`（及 `plugin.retry_exhausted.attempts`）承担，两个口径在审计里同时可见，不需要把累计水位伪装成连续失败。

**API 兼容**：HTTP 响应字段不变——`restarts` 保留原字段名与「只增不减」语义，本卡未新增 `crashes` 响应字段；supervisor `View.Crashes` 是 Go 层追加字段（按字段名构造，旧调用方无需改动），审计 detail 只新增键、不改既有键名与取值。`store.PutAudit` 的受控校验（≤16 键 / 键 ≤32 / 值 ≤256 / 序列化 ≤1 KiB）仍满足：crash 事件 5 键、retry 事件 ≤4 键、耗尽恢复 enable 事件 ≤5 键。

**测试口径**：`backoff_test.go` 断言失败重试 detail 的 `from/restarts/crashes/err`、耗尽后显式 enable 的 admin 事件（`exhausted=true`）、以及 `View.Restarts`/`View.Crashes`；`audit_test.go` 断言 crash/retry 事件 detail，并断言「未耗尽恢复不产生重复 admin enable」。

### 7.4 复审条件（追加）

1. 若要把 `crashes` 加进 HTTP 响应 → 同轮改 `httpapi.PluginStatus` / 前端 / `DATA-MODEL`，保持 `restarts` 字段不删；属 API 追加而非破坏。
2. 若要改变 `plugin_state.restarts` 的单调性 → 先评估存量告警阈值与迁移，再开新 ADR。
3. 若新增审计事件 detail 键 → 同轮更新 `DATA-MODEL` §9 与本节清单。

---

## 8. 追加注记（2026-12-12 · [ADR-0077](./0077-alert-storm-design.md) §1.2；append-only，原文不改）

§4「`httpapi/alerts.go` 的反复重启告警阈值因此会更早触发，属期望行为，不改阈值」是对**旧告警信号（累计水位 `restarts`）**的历史描述。[ADR-0077](./0077-alert-storm-design.md) §1.2 已把告警信号源换为 supervisor 的连续失败事件 `retryAttempts` / `plugin.retry_exhausted`，告警不再由累计水位触发；对外 `plugin_state.restarts` 的字段名与「只增不减」单调语义不变，§7.3（含对「改成连续失败清零」的否决理由）与 §7.4 R2 **未被 supersede**。本注记只限定 §4 该句的适用范围，不改写本 ADR 原文。

