> 状态: 方案待 lead 审阅（doc-first；本轮只出文档、不改代码 / 不碰运行态 / 不跑构建测试）· 归属: architect（alert-design-arch）· 更新: 2026-12-12 · 里程碑: M5
> 上游: [ADR-0077](./DECISIONS/0077-alert-storm-design.md)（accepted 草案，五个多选一已裁）｜证据: [`.agents/verify/alert-storm-rootcause.md`](../.agents/verify/alert-storm-rootcause.md)
> 纪律: 卡片只给**实现任务拆解建议**，供 lead 派发；实际派发需写 `.agents/LOG/DISPATCH.md`（G-23）。所有验证在 VM 内执行，隔离实例不碰 8787 / `.kore-local-*`（G-29）。

# DESIGN-ALERT-STORM · 告警风暴修复实现任务卡（拆解建议）

## 0. 目标与范围

把「打开告警面板即生产告警」改为「告警只由真实事件产生」；保留真实残余信号（`restarts` 水位 + audit）；修复「已读被翻转」；清理存量 102 条噪声。**不调阈值、不改 `restarts` 语义、不改协议、不加定时器。**

版本口径：fix → **patch 0.1.18**（`Makefile:29` 当前 0.1.17；`docs/CORE.md:13` 的 0.1.16 是既有漂移，C4 核对）。

---

## 1. 任务分解（写域不相交；依赖顺序 C1/C2 → C3 → C4 → C5）

> G-08：`write_scopes` 同层不得重叠。C1 与 C2 文件集不相交，可并行；C1 内部因「公共接口注入 + 通知适配器 + 测试替身」涟漪，**必须单卡串行**（AGENTS §4）。

| 卡 | 目标 | write_scopes（建议，精确文件） | 依赖 | 通过判据 |
| --- | --- | --- | --- | --- |
| **C1** 埋点迁出 + 通知出口不回退 | 删 `notePluginAlerts` / `noteResourceAlerts` / `noteSlotAlerts` 三个 endpoint 调用与函数定义；supervisor 增窄 `AlertRecorder` 接口 + `Options` 字段，在 `plugin.retry_exhausted` / `plugin.crash` / `failed` 转态出口发告警；`cmd/kored` 注入适配器（复用 `PutAlertCounted` + 经导出 `Server.RecordAlert` 派发 webhook） | `internal/core/httpapi/{alerts.go,handlers_plugins.go,handlers_metrics.go,handlers.go}`、`internal/core/httpapi/alerts_test.go`（如存在）、`internal/core/supervisor/{options.go,alert.go(新),backoff.go,start.go,manager.go,stop.go,alert_test.go(新)}`、`cmd/kored/{serve_runtime.go,serve_boot.go,serve_alerts.go,serve_alert_notifier.go(新)}`、对应 `_test.go` | 无（但需先定 C1 内部接口形态） | 三个 GET 的 spy sink 计数为 0；一次 `retry_exhausted` → 恰好 1 条告警 + 1 次 `dispatchAlert`；`bash scripts/thin-shell-check.sh` 零命中 supervisor import store/httpapi |
| **C2** 稳定 title + `seen` 语义 | title 去易变数字（数值入 detail）；`mergeAlertCounted` 命中时 `count+=n` / detail 最新 / **保留 Seen**，新记录才 `Seen=false` | `internal/core/store/{alerts.go,alerts_test.go}` | 无（可与 C1 并行，文件不相交） | 数值变化仍命中同签名合并；已读后同签名合并不回弹；窗口外新记录 `Seen=false`；500 条裁剪回归不红 |
| **C3** 存量一次性清理 | 幂等标记 + 删除三类旧签名记录 + 写审计；**不得手改 `.kore-local-state/state.db`** | `internal/core/store/{store.go,alert_migrate.go(新),alert_migrate_test.go}`；若 lead 选管理员端点则改为 `internal/core/httpapi/handlers_alerts.go` + `cmd/kored/serve_boot.go`（**与 C1 冲突，须串行并重新划写域**） | C1 + C2（需要最终 title 签名识别旧记录） | 重复启动不重复删、不误删新告警、审计可查；隔离实例验证 |
| **C4** 版本 / 文档 / 台账同步 | patch 0.1.18、CHANGELOG、DATA-MODEL §5 / CORE §2.4（+ 版本基线核对）/ RESOURCE-MODEL 红线归属；ADR-0071 append-only 注记 | `Makefile`、`CHANGELOG.md`、`docs/{DATA-MODEL.md,CORE.md,RESOURCE-MODEL.md}`、`docs/DECISIONS/0071-supervisor-backoff-retry.md`（仅追加）、`docs/DECISIONS/0077-*.md`（如实现复核注记） | C1、C2、C3 | `make docs-check` exit 0；`make secret-check` 0 FAIL；**不重复写 `.agents/LOG/DECISIONS.md` 的 ADR-0077 行**（已由 architect 写入） |
| **C5** 独立 verifier | 独立复跑门禁 + 隔离实例真机复验，产出验收报告 | `.agents/verify/alert-storm-verification.md`（及隔离证据目录） | C4 | 验收报告 PASS；声明「本轮是否改动过主实例运行态配置」= 否（G-29） |

**C1 的关键设计约束**（写入任务卡正文，防实现者走捷径）：
- `dispatchAlert` 未导出、`s.webhooks` 私有（`webhook.go:714`、`server.go:386-387`），**禁止 supervisor 直接写 store 后自行派发通知**；必须经 `recordAlertView` 或导出薄方法，保持 ADR-0054「落库成功才派发」。
- `supervisor.New`（`serve_runtime.go:115`）早于 `httpapi.New`（`serve_boot.go:182`）；若存在启动期自动拉起插件，late-bound 适配器可能丢首条告警——实现者必须先确认，必要时改为 cmd/kored 同时持有 sink + notifier 并注入两端。
- 新增接口须为 supervisor 自己定义的单方法窄接口（仿 `Auditor`，`audit.go:49-54`），不得 import `httpapi` / `store`（G-01）。

---

## 2. 验收命令（实现期在 VM 内执行；本卡未跑）

```bash
# 每层必跑
make docs-check && make secret-check
make vet && make test
make race-full && make pluginapi-race          # 新适配器/合并状态零 DATA RACE
make cross-build                               # G-16 五目标真编译
bash scripts/thin-shell-check.sh               # G-01
bash scripts/log-check.sh                      # G-23 台账（含被否项）

# 单测断言（C1/C2/C3 各自补，verifier 复核覆盖面，不能只看 go test 绿）
go test -count=1 ./internal/core/store/... ./internal/core/supervisor/... ./internal/core/httpapi/...
```

**真机复验（C5，隔离实例）**：独立 `--config` + state/run/log 落 `/tmp`、独立端口（非 8787）；①打开告警面板 N 次 → `GET /api/v1/alerts` 的 `total` 不增长、`unread` 不回弹；②触发一次 `retry_exhausted` → `total +1` 且 webhook 收到 1 次；③「全部标为已读」后同签名事件再发生 → 红点不回归，窗口外新签名 → 红点回归；④存量清理前后 `total` 差 = 旧噪声条数，审计有对应记录。

---

## 3. DoD（卡片完成判据）

1. 五张卡的 `write_scopes` 两两不相交；C1 单卡串行派发；依赖按 C1/C2 → C3 → C4 → C5。
2. 每条命令贴「命令 + 退出码 + 关键输出」到对应 `.agents/verify/` 报告（G-07）。
3. C1 证明零读副作用（spy sink 计数）+ ADR-0054 通知不回退（恰好 1 次派发）。
4. C2 证明「已读不再翻转」且 `DATA-MODEL.md` §5 契约同步（G-06）。
5. C3 证明清理幂等、不碰主实例运行态（G-29）。
6. C4 版本 0.1.18 落在插件仓 `requires_kore` 区间内（G-14 不触发）；台账不重复登记。
7. C5 独立于实现者（G-09），验收报告 PASS，隔离资源用后删净。

---

## 4. 明确不改项（写域红线）

- 不改 `restarts` 语义 / `plugin_state.restarts` 持久化 / `cmd/kored` 对账逻辑（ADR-0071 §7.3）。
- 不改 G-03 / G-16 / G-19 / G-22 判据与阈值数字；不新增 ticker / 轮询 / 采样任务。
- 不改 HTTP 端点数量与 `PluginStatus` 字段（G-14）；不 bump 插件仓版本、不动索引 / preset / 插件前端。
- 不碰 `pkg/pluginapi/nginxconf.go`（他人未提交在途改动）、`.kore-local-*` / `bin/kored` / 8787 / 宿主（G-29）。
- 不 `git add .` / `git commit --amend` / `git reset` / force push；不提交、不 push、不联网（由 lead 统一提交）。

---

## 5. 开放问题（lead 需拍板）

1. C3 落地形态：启动期幂等迁移（写 `store/store.go`）vs 新管理员端点（写 `handlers_alerts.go`，与 C1 抢 `serve_boot.go`）——建议前者，写域更干净。
2. C1 通知适配器绑定时点：late-bound 函数指针 vs 导出 webhook 构造器由 `cmd/kored` 统一持有；取决于是否存在启动期自动拉起。
3. `docs/CORE.md:13` 版本基线 0.1.16 与 `Makefile:29` 0.1.17 的既有漂移：C4 是否顺带纠正（建议纠正并在 CHANGELOG 说明，不属本 ADR 行为变更）。
4. 截图文案与源码不完全逐字一致（证据报告 §6）：确认截图来源版本；不影响根因，但影响验收时如何比对告警文本。

---

## 6. 每卡专属验收命令与 ADR 映射

| 卡 | 专属验收命令（VM 内执行；贴命令 + 退出码 + 关键输出） | 对应 ADR 裁决 |
| --- | --- | --- |
| C1 | `go test -count=1 ./internal/core/httpapi/... ./internal/core/supervisor/... ./cmd/kored/...`；`bash scripts/thin-shell-check.sh`；`grep -rn "notePluginAlerts\|noteResourceAlerts\|noteSlotAlerts" internal/core/httpapi/` 应零命中 | ADR-0077 §1.1 B、§1.2 B；ADR-0054 通知不回退 |
| C2 | `go test -count=1 -run 'Alert' ./internal/core/store/...`；新增断言：同签名 `count+=n` 且 `Seen` 保持、新记录 `Seen=false`、500 条裁剪回归 | ADR-0077 §1.4 B |
| C3 | `go test -count=1 -run 'Migrate\|Cleanup' ./internal/core/store/...`；隔离实例重启两次核对幂等与审计 | ADR-0077 §1.5 一次性清理；G-29 |
| C4 | `make docs-check`、`make secret-check`、`bash scripts/log-check.sh`、`make version-check`；CORE 版本基线核对 | ADR-0077 §1.5 文档同步；G-06 / G-14 |
| C5 | `make check`（21 段）、`make race-full`、`make pluginapi-race`、`make cross-build`；隔离实例四项真机判据 | ADR-0077 §5 检查方法；G-07 / G-09 |

**证据落点**：每张卡的报告落 `.agents/verify/alert-storm-<card>.md`（C5 为 `alert-storm-verification.md`），含命令原文、退出码、关键输出与「本轮是否改动过主实例运行态配置」声明（G-29）。

**验证纪律**：所有构建 / 测试 / 门禁在 VM 内由独立 verifier 执行（项目 AGENTS「测试与验证默认在虚拟机内执行」+ 用户级「耗时动作必派子 agent」）；主 agent 只读回读证据。本卡及三份配套文档均为 doc-first 产物，**未执行上列任何命令**，不得据此声称「已修复 / 已达标 / 已通过门禁」。

**版本与提交**：C4 完成且门禁全绿后由 lead 统一精确 `git add` 与提交（首行带 `[agent:<name>]`），不 push、不 amend、不 reset、不 `git add .`；插件仓 / 索引 / 预设 / 运行态一律不动。

**本批文档交付清单**：[ADR-0077](./DECISIONS/0077-alert-storm-design.md)（裁决与证据）、[根因报告](../.agents/verify/alert-storm-rootcause.md)（取证与补充核实）、[本任务卡](./DESIGN-ALERT-STORM.md)（拆解与 DoD），以及 `.agents/LOG/DECISIONS.md` 的 2026-12-12 G-23 行。四者构成「根因 → 裁决 → 派发 → 留痕」闭环；实现期证据另落 `.agents/verify/alert-storm-*.md`，不覆盖本批文档。
