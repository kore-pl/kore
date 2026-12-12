# ADR-0077 C1 · 告警埋点迁出读端点 + 通知出口不回退 · 实现证据

> 归属: alert-embed-impl（implementer；lead 派发）· 日期: 2026-12-12 · 状态: 代码与测试已就位，**未执行构建/测试**
> 写域见 `.agents/LOG/DISPATCH.md` 2026-12-12 C1 行；裁决依据 `docs/DECISIONS/0077-alert-storm-design.md` §1.1/§1.2/§4。

## 0. 验证状态（重要）

**本卡未执行构建/测试**（遵循工作区 `AGENTS.md` 2026-12-12 硬规则「测试与验证默认在虚拟机内执行，宿主机只用于读代码/看状态/回读证据」）。代码与测试用例已就位，待 C5 verifier 在 VM 内复验。因此本文件**不声称**任何 go test / thin-shell-check / make 门禁通过。

## 1. 宿主机命令如实披露

在收到 lead 的验证指令纠正**之前**，执行过两条命令，如实记录：

| 命令原文 | 退出码 | 关键输出 | 说明 |
| --- | --- | --- | --- |
| `go version` | 0 | `go version go1.26.8 linux/amd64` | 仅查询工具链版本，非构建/测试 |
| `GOWORK=off go test -count=1 -timeout 120s ./internal/core/httpapi/... ./internal/core/supervisor/... ./cmd/kored/... 2>&1 \| tail -40; echo "EXIT=${PIPESTATUS[0]}"` | 1 | `open /home/pt/.cache/go-build/...: read-only file system`；`FAIL ... [setup failed]`（三包均是） | 在 setup 阶段即失败，**没有任何测试真正执行**；之后收到纠正，立即停止所有 go/make 命令 |

收到纠正后执行的只读命令：

| 命令原文 | 退出码 | 关键输出 |
| --- | --- | --- |
| `grep -rn 'notePluginAlerts\|noteResourceAlerts\|noteSlotAlerts' internal/core/httpapi/; ec=$?; echo "EXIT=$ec"; if [ $ec -eq 1 ]; then echo "ZERO_HITS_OK"; fi` | 0（脚本整体） | `EXIT=1`（grep 零命中）+ `ZERO_HITS_OK` |
| `wc -l <改动文件清单>` | 0 | 见 §3 行数 |

`bash scripts/thin-shell-check.sh` **未执行**（留 C5 verifier 在 VM 内跑）。静态自查：对 `internal/core/supervisor/**/*.go` 搜索 `internal/core/store` / `internal/core/httpapi` / `internal/core/config` 导入，**零命中**（grep 工具返回 No matches found）。

## 2. C5 待复验命令（VM 内执行，本卡未跑）

```bash
go test -count=1 ./internal/core/httpapi/... ./internal/core/supervisor/... ./cmd/kored/...
bash scripts/thin-shell-check.sh
grep -rn 'notePluginAlerts\|noteResourceAlerts\|noteSlotAlerts' internal/core/httpapi/   # 应零命中
```

## 3. 交付文件与行数

| 文件 | 行数 | 改动 |
| --- | --- | --- |
| `internal/core/httpapi/alerts.go` | 171 | 删三个 `note*` 函数；新增导出薄方法 `RecordAlert`（:104-110）；保留 `emitDeniedAlert` / `noteLoginFailure` |
| `internal/core/httpapi/handlers_plugins.go` | 155 | 删 `notePluginAlerts` 调用 |
| `internal/core/httpapi/handlers_metrics.go` | 64 | 删 `noteResourceAlerts` 调用 |
| `internal/core/httpapi/handlers.go` | 231 | 删 `noteSlotAlerts` 调用 |
| `internal/core/httpapi/handlers_alerts_test.go` | 512 | 三个旧断言改写为零写断言 + 新增 `RecordAlert` 出口测试 |
| `internal/core/supervisor/alert.go` | 76 | 新文件：`AlertEvent`（全标量）、窄接口 `AlertRecorder`、`recordAlert`、三个事件构造器 |
| `internal/core/supervisor/options.go` | 150 | `Options.AlertRecorder` 字段 |
| `internal/core/supervisor/backoff.go` | 229 | `retryExhausted` 分支发一条告警（:134） |
| `internal/core/supervisor/start.go` | 324 | `failed→failed` 失败（:54）、`plugin.crash`（:278）各发一条告警 |
| `internal/core/supervisor/alert_test.go` | 219 | 新文件：4 个 supervisor 侧告警测试 |
| `cmd/kored/serve_alert_notifier.go` | 69 | 新文件：分段绑定适配器（落库即时 + 派发 late-bound） |
| `cmd/kored/serve_alert_notifier_test.go` | 128 | 新文件：回填前落库 / 回填后首条派发 / 错误上抛 / nil 静默 |
| `cmd/kored/serve_runtime.go` | 553 | `service.alertRecorder` 字段、构造并注入 supervisor（:120/:129） |
| `cmd/kored/serve_boot.go` | 487 | `httpapi.New` 成功后回填 `server.RecordAlert`（:217） |

## 4. 测试清单与关键断言（file:line）

### ① 三个 GET 的 spy sink 计数为 0
- `internal/core/httpapi/handlers_alerts_test.go:366` `TestPluginReadHasNoAlertSideEffect`：failed / restarts=5 的插件经 `GET /api/v1/plugins` 后 `len(sink.records)==0`。
- `:386` `TestMetricsReadHasNoAlertSideEffect`：RSS=32 MiB / goroutine=25 经 `GET /api/v1/system/metrics` 后 `len(sink.records)==0`。
- `:402` `TestSystemInfoReadHasNoAlertSideEffect`：`fullSlotsBackend`（resident=3）经 `GET /api/v1/system/info` 后 `len(sink.records)==0`。
- 旧断言 `TestPluginAlerts` / `TestMetricsRedlineAlert` / `TestSlotAlert` 已**删除并改写**，不会继续绿着掩盖旧行为。

### ② 一次 retry_exhausted → 恰好 1 告警 + 1 次 dispatchAlert
- `internal/core/supervisor/alert_test.go:153` `TestRetryExhaustedEmitsExactlyOneAlert`：1 次 crash + 3 次失败重试 + 1 次耗尽后，断言 `已达上限` 告警恰好 1 条、`意外退出` 恰好 1 条、`启动失败` 恰好 3 条，detail 含 `attempts=3` / `next_delay=0s` / `err=`。
- `:74` `TestCrashEmitsExactlyOneAlert`、`:110` `TestStartFailedFromFailedEmitsExactlyOneAlert`：两个出口各自「一事件一告警」。
- `internal/core/httpapi/handlers_alerts_test.go:447` `TestRecordAlertPersistsThenDispatchesOnce`：一次 `srv.RecordAlert(...)` → `len(sink.records)==1`、webhook payload 恰好 1 条且字段匹配、150ms 内无第二条（不重复派发）。
- `:487` `TestRecordAlertNoDispatchOnPersistFailure`：落库失败时返回该错误且 **0** webhook payload（ADR-0054「落库成功才派发」不回退）。

### ③ 回填前不发 / 回填后首条即派发
- `cmd/kored/serve_alert_notifier_test.go:46` `TestAlertRecorderPersistsBeforeBinding`：未 bind 时两条事件都经 `PutAlertCounted` 落库（库内 2 条）；bind 不追溯补派历史事件。
- `:71` `TestAlertRecorderFirstEventDispatchesAfterBinding`：回填前一条已落库；bind 后第一条事件 `dispatched==1` 且库内共 2 条——**首条事件不丢**。
- `:106` `TestAlertRecorderBoundErrorPropagates`、`:123` `TestAlertRecorderNilDBSilent`：错误上抛与 nil 静默。
- `cmd/kored/serve_alert_notifier.go:17` 编译期守卫 `var _ recordAlertFunc = (*httpapi.Server).RecordAlert` 保证回填签名一致。

## 5. 首条事件不丢的设计依据

`serve.go:36` `openStore` 已打开 db；`:42` `buildService` 构造适配器并注入 supervisor，此时**落库路径可用**（复用 `serve_alerts.go:34` `PutAlertCounted`）。`:51` `startHTTP` 才 `httpapi.New`；`serve_runtime.go:192` `restoreEnabled()` 确实会拉起 `desired=enabled` 插件，启动期可能产生失败事件。

适配器因此分段绑定：`RecordAlert` 先取 `a.record`（`sync.RWMutex` 保护）；非 nil 走 `Server.RecordAlert → recordAlertView → PutAlert + dispatchAlert` 的唯一出口；nil 时只写 store 不派发。最坏情况是启动期事件无 webhook 通知，**告警库不丢**；回填后（含首条）即经统一出口派发。webhook 派发从未由 supervisor 自己执行，ADR-0054 不变量成立。

## 6. G-29 声明

**本轮是否改动过主实例的运行态配置：否。** 未接触 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 / 宿主；单测仅用 `t.TempDir()` 的独立 store。

## 7. 不确定点（交 verifier / lead 判断）

1. **首启动失败无告警**：按任务卡列举的三个出口，`stopped→failed`（首次 enable/恢复失败、无 crash、不进退避）不产生告警；只有 `failed→failed`、`crash`、`retry_exhausted` 发告警。若产品期望首次启动失败也告警，需扩写域/另开裁决。
2. **一次耗尽伴随两条告警**：第三次失败重试的 `failed→failed` 与 `retry_exhausted` 是两个独立事件，各发一条；`TestRetryExhaustedEmitsExactlyOneAlert` 断言的是「耗尽事件恰好一条」，整链为 1 crash + 3 start-failed + 1 exhausted。
3. **C2 并行改动**：`internal/core/store/alerts.go` 由 C2 并行修改，本卡只调用其既有 `PutAlertCounted` / `ListAlerts`，未触碰其文件；C2 的 title/seen 语义变化会影响本卡告警的合并表现，需在 C5 联合复验。
4. **共享树在途改动**：`internal/core/httpapi/server.go`、`scripts/thin-shell-check.sh`、`pkg/pluginapi/nginxconf.go` 等为他人未提交改动，本卡未触碰；`thin-shell-check.sh` 的结果受其当时内容影响。
5. **未验证**：所有 go 测试、gofmt、vet、thin-shell-check 均未在宿主机执行（见 §0/§1），不得据此声称通过。
