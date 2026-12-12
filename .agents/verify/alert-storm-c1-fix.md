> 状态: C1 缺陷 F1/F3 修复完成（未验证，待 VM 内独立复验）· 角色: alert-embed-fix（implementer）· 日期: 2026-12-12 · 里程碑: M5
> 上游: [C5 独立验收报告](alert-storm-verification.md) §0/§3/§4/§6/§7 · [ADR-0077](../../docs/DECISIONS/0077-alert-storm-design.md) §1.1/§1.2 · C1 原提交 `b05129f`
> 写域: 仅 `cmd/kored/serve_alert_notifier.go`、`internal/core/supervisor/alert_test.go` + 本报告。未碰 `internal/core/store/**`（F2 归 alert-migrate-impl）、`httpapi/**`、`serve_boot.go`/`serve_runtime.go`、`docs/**`、`Makefile`、运行态与他人未跟踪文件。

# C1 缺陷 F1/F3 修复证据

## 1. 改动 file:line（最小范围）

| 缺陷 | 文件:行（改后） | 改动 |
| --- | --- | --- |
| F1 | `cmd/kored/serve_alert_notifier.go:17-18` | 编译期守卫由 `var _ recordAlertFunc = (*httpapi.Server).RecordAlert` 改为 `var _ recordAlertFunc = (&httpapi.Server{}).RecordAlert`（+ 一行说明注释）；`recordAlertFunc` 类型定义（:14）与回填点（:42 `bind` / :61 `record(...)`）**未动**。 |
| F3 | `internal/core/supervisor/alert_test.go:195-197` | `TestRetryExhaustedEmitsExactlyOneAlert` 的 start-failed 计数片段由 `"启动失败"` 改为完整稳定 title `"插件 echo 启动失败"`（+ 两行说明注释）；`countAlertTitle` 实现（:37-45）与其它测试断言**未动**。生产事件逻辑（`internal/core/supervisor/alert.go`）**未动**。 |

## 2. F1 为何是方法值、不是方法表达式

`recordAlertFunc` 定义为 `func(severity, source, title, detail string) error`（:14，4 个 string 参数）。

- **方法表达式** `(*httpapi.Server).RecordAlert` 的类型首参是 receiver：`func(*httpapi.Server, string, string, string, string) error`（5 个参数），不等于 `recordAlertFunc` → `go vet`/`go test`/`race-full`/`cross-build`/`make check` 全红（C5 §3 `serve_alert_notifier.go:17:25`）。
- **方法值** `(&httpapi.Server{}).RecordAlert` 已绑定 receiver，类型是 `func(string, string, string, string) error`（4 个参数），与 `recordAlertFunc` 精确一致 → 守卫成立。

C5 验收报告 §2 第 2 点已在 VM 快照中以此改法验证可编译（原缺陷仍判 FAIL，因为改动只在 VM 快照）。本次把该已验证改法落到工作区。不改 `recordAlertFunc` 签名、不改回填点的原因：晚绑定适配器（`alertRecorderFromStore.bind`/`RecordAlert`）本就按 4-string 出口设计，改签名会涟漪到装配层，超出「只修两处」的写域。

## 3. F3 精确匹配如何区分两个 title

生产侧三条稳定 title（`internal/core/supervisor/alert.go:50/62/73`，插件 id = `echo`）：

| 事件 | 完整 title | 含旧片段「启动失败」? | 含新片段「插件 echo 启动失败」? |
| --- | --- | --- | --- |
| start-failed（×3） | `插件 echo 启动失败` | 是 | **是**（与完整 title 相等） |
| exhausted（×1） | `插件 echo 连续启动失败已达上限` | **是**（误匹配根因） | **否**（`echo ` 后紧跟「连续」，非「启动失败」） |
| crash（×1） | `插件 echo 意外退出` | 否 | 否 |

旧片段「启动失败」命中 3 条 start-failed + 1 条 exhausted = 4≠3，故测试自身红（生产事件数量本身正确）。新片段用**完整稳定 title** 作 `strings.Contains` 的模式：在这三条 title 中它只与 start-failed 完整 title 相等，exhausted/crash 均不含该连续子串，故精确得到 3。未改 `countAlertTitle`（保留其它调用的子串语义），只在出问题的这一条断言上换用可区分的片段。

语义断言保持不变：一次耗尽恰好 1 条 exhausted（:189）、1 条 crash（:192）、3 条 start-failed（:197），detail 含 attempts/next_delay/err（:183-186）。

以纯字符串运算核对（`python3`，非 go/make）：新片段对 start-failed/exhausted/crash 的命中为 `True/False/False`，旧片段为 `True/True/False`。

## 4. 验证状态（未跑，待 VM 复验）

遵循项目 VM 规则与任务卡约束：**未在宿主机执行 `go test` / `go vet` / `go build` / `make`**。本轮只做静态核对：读源码定位根因、`git diff` 复核两处改动范围、纯字符串运算验证片段区分性。权威验证由后续 verifier 在 VM 内复跑，建议命令（C5 §7）：

- F1：`go vet ./...`、`make cross-build`（应不再出现 `serve_alert_notifier.go:17:25` 类型不匹配）。
- F3：`go test -count=1 -timeout 200s -run '^TestRetryExhaustedEmitsExactlyOneAlert$' ./internal/core/supervisor/`（应从 4≠3 转绿），再 `go test -count=1 -timeout 200s ./...`。
- F5（imp-kore 删 4 个 `web/*.js` 未同步 embed 清单）**已由 imp-kore 另案修复**（`9c81a9a` 从 `go:embed` 清单移除四项 + `374a95d` 恢复被并发误卷入的清单；lead 已回读 `web/embed.go`，清单不含那 4 个文件），非本次告警修复范围 → 修完 F1 后干净树编译不应再受 F5 阻断。
- 全量 A 面门禁待 F2（alert-migrate-impl 并行卡）修复后一并重跑。

## 5. 运行态声明（G-29）

本轮**未改动主实例运行态**：未读写 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`，未触碰 8787 端口、宿主系统配置或任何他人 VM。只改了两个受控源码文件与本报告，均为 git 工作区文本文件，不影响运行中进程。

## 6. 提交

精确 pathspec 一步到位提交（不 push / amend / reset / add .）：

```
git commit -m "[agent:alert-embed-fix] fix(core): 修 C1 编译守卫方法值与耗尽告警测试子串误匹配" -- \
  cmd/kored/serve_alert_notifier.go internal/core/supervisor/alert_test.go .agents/verify/alert-storm-c1-fix.md
```

提交前逐路径 `git status --short` + `git diff` 已确认：两个源码文件只有本次改动，无他人未提交在途改动（详见对话交付记录；commit sha 见交付回报）。
