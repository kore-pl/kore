# B2 审计 P2 修复 · 实现与自验报告（task-81）

> 状态: implemented（implementer 自验；G-09 独立 verifier 由 lead 另派）· 归属: b2-audit-p2（implementer，task-81）· 更新: 2026-12-01 · 里程碑: M5
> 分支 main · 实现提交 `28d6ea5052c27ab4a428952076231d36842d31ab` · 测试补强提交 `968f0ef559dfebcd9ebd7bd6b2d2d19cbd686a69` · 不 push / 不 amend / 不 `git add .`
> 写域: `internal/core/supervisor/**` · `docs/DECISIONS/0071-supervisor-backoff-retry.md`（仅 append）· `docs/DATA-MODEL.md` · 本报告
> 依据: [ADR-0071](../../docs/DECISIONS/0071-supervisor-backoff-retry.md) §7（本次 append）、[DATA-MODEL](../../docs/DATA-MODEL.md) §2/§9、[task-78 kill -9 E2E](./kill9-backoff-e2e.md) 的 P2-1/P2-2/P2-3
> 执行契约：只改审计 / 字段语义与文档；**未改重启参数、退避序列与状态机**（`RetryMax`/`RetryBase`/`RetryMaxDelay`、`ready/starting/failed/stopped` 状态集均未动）。

## 1. 结论

三条 P2 全部落地，且保持 API 兼容：**P2-1** 失败重试事件不再被 `err` 覆盖掉 `from`/`restarts`；**P2-2** 耗尽后的显式 `enable` 同时留下 `admin`/`plugin.enable`（`exhausted=true`）与 `system`/`plugin.retry`，用户意图与系统重试可按 `subject+action` 区分；**P2-3** supervisor 层拆出 `View.Crashes`（崩溃累计）与 `View.Restarts`（启动失败累计），对外 HTTP `restarts` 的单调口径在 ADR/DATA-MODEL 写清，未做破坏性改名。

## 2. 三条改动 before / after

| 项 | 改动前（HEAD `8686ed2`） | 改动后（实现提交 `28d6ea5`） | 落点 |
| --- | --- | --- | --- |
| P2-1 | `plugin.retry` 失败分支 `event.Detail = detail("err", …)` 整体替换 detail，单条事件只剩 `err`，无法自证是第几次尝试 | `restartDetail(from, View)` 统一产出 `from`/`restarts`/`crashes`；失败分支用 `putDetail` 追加 `err`（仍受 256 字符截断）。第 1/2/3 次失败分别带 `restarts=1/2/3` | `audit.go:85-98`、`start.go:39-52` |
| P2-2 | `Start` 的 failed 恢复分支在成功时**不记** `admin/plugin.enable`，只有 `system/plugin.retry`；审计无法归因到发起 enable 的用户 | `resetRetry` 前记录 `wasFailed` 与 `exhausted`（`retryAttempts >= RetryMax`）；**仅耗尽后**的显式 enable 追加一条 `admin/plugin.enable`：成功 `ok` / 失败 `error`，detail=`from=failed`+`restarts`+`crashes`+`exhausted=true`（失败再加 `err`）。未耗尽的 failed 恢复维持原口径，仍是四类事件 | `manager.go:124-190` |
| P2-3 | `View.Restarts` 仅「启动失败累计」，崩溃由 `cmd/kored` 对账另加，两个计数在 API `restarts` 里合并但无文档口径 | supervisor 新增 `View.Crashes`（仅 `ready` 进程意外退出 +1；主动 Stop / 启动失败不计），crash 审计 detail 带 `crashes`，retry 事件同时带 `restarts`/`crashes`。ADR-0071 §7.3 与 DATA-MODEL §2/§9 写清四层计数：`View.Restarts`、`View.Crashes`、内部 `retryAttempts`（连续失败、成功清零）、`plugin_state.restarts`（daemon 单调水位） | `view.go:30-35`、`instance.go:49-53,252`、`start.go:239-246,266-270`、ADR §7.3、DATA-MODEL §2/§9 |

**P2-3 为什么没有把对外 `restarts` 改成「连续失败、成功清零」**：`plugin_state.restarts` 是持久化的单调水位，`/api/v1/plugins` 的 `restarts>3` 告警与 `GET /system/info` 聚合都按累计值解释；改成可清零需要同轮改 `cmd/kored` 对账、`httpapi` 类型与存量数据迁移，超出本卡写域且破坏 API 语义。连续失败口径本来就由 `retryAttempts`（及 `plugin.retry_exhausted.attempts`）承担，本次把它与两个累计计数在审计 detail 中同时暴露，避免一个字段背两种语义。

## 3. 测试（只加断言，未放宽任何判据）

| 用例 | 新增/加强的断言 | 结果 |
| --- | --- | --- |
| `TestAuditLifecycleEvents` | 四类事件仍**精确 4 条**；enable detail `state=ready`、crash detail `pid/attempts=1/next_delay=1s/crashes=1`、retry detail `from=failed/restarts=0/crashes=1`、disable detail `state=ready`（补强提交 `968f0ef`）；并断言未耗尽恢复**不产生**重复 admin enable | PASS |
| `TestCrashBackoffRetrySucceedsAndResets` | 两次崩溃 detail `crashes=1/2`；每次重拉成功后 `View.Restarts=0`、`View.Crashes` 持续累计（1→2）；成功 retry detail 带 `from/restarts/crashes` | PASS |
| `TestCrashBackoffExhaustsAfterThreeFailures` | 三次失败 retry detail 分别 `restarts=1/2/3`、`crashes=1`、`err` 非空；耗尽 detail `attempts=3/next_delay=0s/err`；耗尽后 `View.Restarts=3`/`View.Crashes=1`；显式 enable 产生 admin 事件（`exhausted=true/from=failed/restarts=3/crashes=1`）与 system 第 4 次 retry；恢复成功后 `restarts` 仍 3、crashes 仍 1；再次崩溃 `crashes=2` 且重拉后 `restarts=3/crashes=2` | PASS |
| 其余既有用例（Stop 取消重试、oneshot 不重试、lazy 退避/耗尽） | 未改断言，回归全绿 | PASS |
| 跨包涟漪 `internal/core/store` 的 `TestAuditEventPersistence` | 未改；非耗尽恢复仍 4 条事件，证明 P2-2 的 gating 未改变既有四类事件契约 | PASS |

> 测试改动全部是**新增/加强**断言：`audit_test.go` 的事件条数期望仍是 4（未放宽），`backoff_test.go` 的既有断言保留并把「只检查 result」升级为逐字段 detail 检查。没有删除、跳过或弱化任何判据。

## 4. 命令与退出码（2026-12-01 本机实跑，HEAD `968f0ef`）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/tmp/gocache-b2p2 GOTMPDIR=/tmp/gotmp-b2p2

go build ./...                                            # build=0（无输出）
go test -count=1 -race ./internal/core/supervisor/...     # race=0，ok ... 10.351s，零 DATA RACE
go test -count=1 ./internal/core/store/                   # store_ripple=0，ok ... 3.895s（涟漪回归）
go vet ./internal/core/supervisor/                        # vet=0
bash scripts/thin-shell-check.sh                          # thin-shell=0，4 pass / 0 fail（扫描 210 个 .go）
bash scripts/docs-check.sh                                # docs-check=0，5 pass / 1 warn / 0 fail
```

- `docs-check` 的 1 WARN 是既有 11 份超长文档行数（`docs/DATA-MODEL.md` 改动前 440 行、改动后 444 行，两态均超 400），非本卡引入，不阻断。
- 写域核对：`git diff --name-only 28d6ea5^..aa08455` 共 10 个文件（9 个实现/测试/文档 + 本报告），全部落在写域；期间并发提交 `b2253c8`（p1-status-index）不在本卡提交内，未混入。
- 未跑全量 `make check`（21 段）/ cross-build / 全仓 race：任务卡验收命令只要求上表四项；`go build ./...` 已覆盖主 module 编译。

## 5. 兼容性

| 面 | 结论 | 证据 |
| --- | --- | --- |
| HTTP API | **无字段增删改**：`GET /plugins` 的 `restarts` 字段名与「只增不减」语义不变；本卡未新增 `crashes` 响应字段 | `httpapi.PluginStatus` 未改；动态路由与响应 schema 零 diff |
| 审计 schema | detail **只加键**：`from`/`restarts` 原已存在，新增 `crashes`；`plugin.crash` detail 新增 `crashes`；耗尽恢复 enable 新增 `exhausted` | 键数与长度均过 `store.PutAudit` 受控校验（crash 5 键、retry ≤4、enable ≤5，均 ≤16） |
| Go API | `supervisor.View` 追加 `Crashes` 字段，按字段名构造的旧调用方无需改动 | `go build ./...` exit 0；`supervisor.View{}` 空字面量兼容 |
| 事件契约 | 非耗尽恢复仍是四类事件；仅耗尽后的显式 enable 追加一条 admin 事件（这正是 P2-2 要求） | `internal/core/store` 的 M3-C 事件持久化测试仍绿 |
| 薄壳红线 | 未引入 `create/restart/deploy` 整词或业务域词 | `thin-shell-check` 4 pass / 0 fail |

## 6. 诚实边界与残余风险

1. `View.Crashes` 目前只到 supervisor Go 层与审计 detail，**未进 HTTP 响应**（写域不含 `httpapi`）；需要在面板/API 展示崩溃累计时另开卡，按 ADR §7.4 的追加口径做。
2. `plugin_state.restarts` 仍是 daemon 合并后的**单调水位**，不是「连续失败次数」；这是为兼容存量告警与持久化语义的刻意选择，已在 ADR §7.3 与 DATA-MODEL §2 写明。
3. ADR-0071 §1.6 的旧表未改写（append-only 契约），现行口径在 §7；阅读时以 §7 为准。
4. 本报告是 implementer 自验，不等于独立验收；G-09 verifier 需独立复跑本报告 §4。
5. 未验证真机 `kill -9` E2E（task-78 已完成）；本轮只做单测/编译/文档门禁。

## 7. 证据定位

- 实现：`internal/core/supervisor/{audit.go,manager.go,start.go,instance.go,view.go}`；
- 测试：`internal/core/supervisor/{audit_test.go,backoff_test.go}`（补强提交 `968f0ef`）；
- 口径：[ADR-0071 §7](../../docs/DECISIONS/0071-supervisor-backoff-retry.md)、[DATA-MODEL §2/§9](../../docs/DATA-MODEL.md)；
- 上游问题清单：[kill9-backoff-e2e.md](./kill9-backoff-e2e.md) §8 P2-1/P2-2/P2-3。
