# supervisor 崩溃自动退避重试 · 验收报告（task-74 / ADR-0071）

> 状态: verified（implementer 自验；G-09 独立 verifier 由 lead 另派）· 归属: supervisor-backoff（architect+implementer，task-74）· 更新: 2026-12-01 · 里程碑: M5
> 分支 main · 主提交 `dc793f5d7f12a1b0fb0de5bce761d06b16b9e27d` · 不 push / 不 amend / 不 `git add .`
> 策略全文与裁决依据见 [ADR-0071](../../docs/DECISIONS/0071-supervisor-backoff-retry.md)；本报告只登记实现、测试、退出码与残余风险。

## 1. 策略与状态机（摘要）

| 项 | 取值 |
| --- | --- |
| 触发 | 仅 `ready` 状态下进程自行退出（非主动 Stop / lazy 空闲退出 / oneshot 回收） |
| 连续重试上限 | 默认 3 次（`Options.RetryMax`） |
| 退避 | `1s → 2s → 4s`，`RetryBase=1s` 每次 ×2、`RetryMaxDelay=4s` 封顶 |
| 成功 | `markReady` 清零连续失败计数，后续崩溃重新从 1s 起算 |
| 耗尽 | 保持 `failed`，记 `plugin.retry_exhausted`（detail `attempts=3`、`next_delay=0s`、`err`），不再调度 |
| 显式意图 | `enable` / `invoke` 取消待执行重试并清零计数（耗尽后可再试并重新计数）；`Stop` 取消且不得被自动重试复活 |
| lazy | 同策略；重试成功后 `rearmIdleLocked` 重新计时 |
| oneshot | 不自动重试（崩溃只置 `failed` + crash 审计，`attempts=0` / `next_delay=0s`） |
| 状态机 | 不新增状态：`ready --crash--> failed --退避到期--> starting --ok--> ready`；`starting --失败--> failed`（计数）；第 3 次失败后停留 `failed` |
| 并发 | 冷启动主体与 Stop 用实例级 `opMu` 串行（锁序 `gate → opMu`）；重试重走槽位准入；单次 Timer + 有界等待协程，无 ticker（G-19） |
| 审计 | `plugin.crash`（扩展 `attempts` / `next_delay`）、`plugin.retry`（既有）、`plugin.retry_exhausted`（新增；`retry` 为薄壳禁用词 `restart` 的语义等价命名） |

## 2. 测试（新增/调整）

新增文件 [backoff_test.go](../../internal/core/supervisor/backoff_test.go)：假时钟（实现 `supervisor.Clock` / `Timer`）精确断言 1s/2s/4s 与「不再调度」；连续失败用假插件 `hello_bad=1` 秒级拒绝，不真实等待 2s 握手超时；`Options.Command` 统计拉起次数。

| 用例 | 断言 | 结果 |
| --- | --- | --- |
| `TestCrashBackoffRetrySucceedsAndResets` | 崩溃 → crash detail `attempts=1/next_delay=1s` → 1s 后重试成功换新 PID、`plugin.retry` ok；再次崩溃仍为 1s（成功清零） | PASS |
| `TestCrashBackoffExhaustsAfterThreeFailures` | 间隔 1s/2s/4s 逐次失败 → `plugin.retry_exhausted`（`attempts=3/next_delay=0s`）→ 状态 `failed`、无待执行定时器、拉起次数恰为 4（初始 + 3 次）；显式 Start 可再试并从 1s 重新计数 | PASS |
| `TestActiveStopCancelsPendingRetry` | 崩溃后 1s 窗口内 Stop → 状态 `stopped`；迟到的定时器到期不复活、无 `plugin.retry`、socket 已清理 | PASS |
| `TestOneshotCrashDoesNotRetry` | oneshot 进程被 SIGKILL → `failed`；crash detail `attempts=0/next_delay=0s`；无定时器、无重试事件 | PASS |
| `TestLazyCrashUsesSameBackoff` | lazy 崩溃 → 1s 退避 → 重拉新进程 ready | PASS |
| `TestLazyExhaustedWaitsForExplicitCall` | lazy 三次失败 → `failed`/耗尽审计；显式 `Ensure` 后立即冷启成功（重新计数） | PASS |
| `TestAuditLifecycleEvents`（既有，改为注入不触发的假时钟） | 四类事件顺序与 detail 不变，显式恢复不被自动重试打断 | PASS |

## 3. 验收命令与退出码（2026-12-01 本机实跑）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/tmp/gocache-b2 GOTMPDIR=/tmp/gotmp-b2

go build ./...                                              # exit 0
go test -count=1 -race ./internal/core/supervisor/...       # exit 0，ok ... 10.352s
bash scripts/thin-shell-check.sh                            # exit 0
bash scripts/docs-check.sh                                  # exit 0
```

关键输出：

- `go build ./...` → 无输出，`build=0`；
- `go test -count=1 -race ./internal/core/supervisor/...` → `ok github.com/pengtang1024/kore/internal/core/supervisor 10.352s`，`race=0`，零 `WARNING: DATA RACE`；
- `bash scripts/thin-shell-check.sh` → `thin-shell-check: 4 pass, 0 fail（扫描 210 个可执行 .go 文件）`，`thin-shell=0`；
- `bash scripts/docs-check.sh` → `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`，`docs-check=0`（WARN 为既有 11 份文档行数越界，非本卡引入）。

补充回归（非任务卡验收项，用于排除涟漪）：

```bash
go vet ./internal/core/supervisor/                           # exit 0
go test -count=1 -run 'TestServeWalkingSkeleton|TestEnableIdempotent|TestDisableStopsProcess' ./cmd/kored/   # exit 0
```

`TestServeWalkingSkeleton`（enable → invoke → kill -9 → disable）仍通过：崩溃后状态先为 `failed`（20ms 轮询捕获），disable 取消待执行重试；证明自动重试未破坏既有主链。

## 4. 变更清单与写域核对

主提交 `[agent:supervisor-backoff] feat(core/supervisor): 崩溃自动退避重试 3 次 1s/2s/4s（ADR-0071）`，15 个文件、960 行新增、22 行删除：

- 新增：`internal/core/supervisor/backoff.go`、`internal/core/supervisor/backoff_test.go`、`docs/DECISIONS/0071-supervisor-backoff-retry.md`；
- 修改：`internal/core/supervisor/{audit.go,audit_test.go,instance.go,lazy.go,manager.go,options.go,start.go,stop.go,testdata/fakeplugin/main.go,view.go}`、`.agents/LOG/DECISIONS.md`（追加 ADR-0071 裁决行）、`docs/MILESTONE-M1.md`（仅追加注记，正文未改）；
- 本报告：`.agents/verify/supervisor-backoff.md`（回填提交）。

写域核对：`git show --stat` 仅上述路径；未碰 `kore-plugin-waf` / `kore-plugins` / 索引 / 运行实例 / `.kore-local*` / `bin/kored`；未 `git add .`、未 push、未 amend、未改写历史。

## 5. 残余风险与未闭环项

1. **B2 只关闭内核侧**：waf `tests/fault/` 仍没有「kill -9 后按退避重启 / failed 不无限重拉」断言（ADR-0070 复审条件 #2 只满足一半）；本卡不虚报 waf 侧已闭环，按非阻断技术债保留。
2. **旧文档口径漂移未同步（G-06，不在本卡写域）**：`docs/CORE.md` §4.4、`docs/ARCHITECTURE.md` §7、`docs/PLUGIN-PROTOCOL.md` §6、`docs/GLOSSARY.md` 监督器描述仍写旧序列（1/2/4/8/16/32/60s + 10 分钟/5 次），`docs/DATA-MODEL.md` §9 的 action 列举未含 `plugin.retry_exhausted`；后续文档卡按 ADR-0071 同步，不得反向改代码迁就旧文。
3. **计数为进程内**：kored 重启后崩溃循环计数清零；跨 kored 重启的反复崩溃循环不受 3 次上限约束（ADR-0071 §6 复审条件 5，本轮明确不做持久化冷却窗口）。
4. **展示层无倒计时**：退避等待期状态为 `failed`，前端只能看到最后错误；如需「下次重试倒计时」要新增字段/状态（ADR-0071 §6 复审条件 3）。
5. **槽位准入拒绝计为一次失败尝试**：崩溃窗口内若槽位被他人占满，重试会因 `E_RATELIMIT` 消耗预算；这是 ADR §1.5 的显式选择（不静默超卖），极端并发下可能加速耗尽，未做专项压测。
6. **真实运行实例未验证**：单测用 SIGKILL 假插件验证崩溃→退避→重拉；未在本机 `kored` 主实例上做 kill -9 演练（G-29 运行态边界，本卡不碰主实例），如需产品级证据应另派隔离实例 E2E。
7. **未 push**：按要求只提交到本地 main，无远端变更。

## 6. 证据定位

- 策略 / 被否方案 / 复审条件：[ADR-0071](../../docs/DECISIONS/0071-supervisor-backoff-retry.md)；
- 裁决台账：`.agents/LOG/DECISIONS.md` 2026-12-01 行；
- 里程碑注记：[MILESTONE-M1](../../docs/MILESTONE-M1.md) §5 #3；
- 实现：`internal/core/supervisor/backoff.go`、`start.go`（`reap` 崩溃分支 / `startGuarded` / `command`）、`stop.go`、`manager.go`、`lazy.go`、`options.go`、`audit.go`；
- 主提交：`dc793f5d7f12a1b0fb0de5bce761d06b16b9e27d`（`git show --stat dc793f5`）。
