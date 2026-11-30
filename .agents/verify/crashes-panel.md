# 插件视图 `crashes` 字段 + 前端「崩溃 N 次」· 实现与自验报告（task-84）

> 状态: implemented（implementer 自验；G-09 独立 verifier 由 lead 另派）· 归属: crashes-panel（implementer，task-84）· 更新: 2026-12-01 · 里程碑: M5
> 代码提交: `4c110eb` `[agent:crashes-panel] feat(core/httpapi): 插件视图新增 crashes 字段并从 supervisor 运行视图填充`；装配层测试 `cmd/kored/serve_crashes_test.go` 与 `restarts` 口径注释修正随本报告同提交。
> 本报告随实现检查点提交（文件内不写自身 sha，避免 amend）；报告提交 sha 见本轮回报。

## 1. 字段契约

| 项 | 内容 |
| --- | --- |
| JSON 字段 | `crashes`（int，与 `restarts` 同级、无 `omitempty`，恒出现；0 也输出） |
| Go 类型 | `httpapi.PluginStatus.Crashes int`（`internal/core/httpapi/types.go`，紧随 `Restarts`） |
| 数据源 | `supervisor.View.Crashes`（`internal/core/supervisor/view.go:33-35`；`instance.snapshot()` 透传 `i.crashes`） |
| 填充点 | `cmd/kored/serve_daemon.go` 的 `daemon.status()`：`Crashes: runtimeCrashes(runtimeView, hasRuntime)`；`hasRuntime=false` 时为 0（写域扩域，lead 2026-12-01 已裁决接受，依据见 §6） |
| 语义 | 仅 **ready 态进程意外退出**经 reap 计入；主动 `Stop`、启动期失败均不计（ADR-0071 §7.3）；与 `restarts`（重启类事件累计水位，只增不减）**分开** |
| 生命周期 | supervisor 内存计数：本次 `kored` 会话内累计，**内核重启后归零**；持久审计见 `plugin.crash` / `plugin.retry` 事件 detail 的 `crashes` 键 |
| 端点 | `GET /api/v1/plugins`（列表）与 `GET /api/v1/plugins/{id}`（详情）；启停响应回读同一视图，故也会带上该字段 |

响应形状（列表项节选）：

```json
{ "id": "echo", "state": "ready", "desired": "enabled", "restarts": 0, "crashes": 2, "pid": 12345 }
```

## 2. 兼容性（JSON 只增不改）

1. **纯追加字段**：`restarts` 字段名、类型、「重启类事件累计 / 只增不减」语义与取值路径完全未动（`Restarts: state.Restarts` 原样保留）；旧客户端按名取字段，忽略未知字段即可。
2. **恒出现**：无 `omitempty`，`crashes: 0` 也会出现在 JSON 里，前端可稳定按数字渲染；handler 测试显式断言「字段缺失即失败」。
3. **旧内核 × 新前端**：前端 `crashCount()` 对 `crashes` 缺失/非数字回落 0 → 不渲染徽标，不报错、不产生伪告警。
4. **新内核 × 旧前端**：多出的 `crashes` 键被忽略；`restarts` 展示与告警阈值逻辑（`web/health.js`、`web/alerts.js`、`web/app.js`）零改动。
5. **未登记运行视图**（未启用 / 已停用 / 无 supervisor 实例）：`crashes=0`——不臆造历史崩溃。
6. **G-24**：显式 `int` 标量，无 `any` / `object` 逃生。

## 3. 前端改动（`web/plugins-view.js`，懒加载视图）

| 位置 | 改动 |
| --- | --- |
| 插件主行「状态」格 | `crashes ≥ 1` 时在状态标签旁追加徽标 **「崩溃 N 次」**（`tag tag-muted plugin-crash-tag`，warning 色 + title 说明口径）；`0` 不渲染，正常插件零视觉噪声 |
| 详情抽屉 | `crashes ≥ 1` 时追加一行 `崩溃 N 次（本次内核会话内累计，仅进程异常退出计入；主动停用与启动失败不计，内核重启后从 0 开始）` |
| 响应式 | **不新增表格列 / 表头 / `colsCount()`**（仍 7 列），徽标塞进状态格内新增的 `display:flex;flex-wrap:wrap;min-width:0` 包裹层；<640px 仍走既有 `data-label` 卡片布局，触摸目标规则不受影响（徽标非交互） |
| 首屏预算 | `plugins-view.js` 是首次进「已装插件」tab 才注入的懒加载模块（不在首屏六件套），首屏 gzip 不因本卡增长 |

## 4. 测试与证据

### 4.1 handler 契约测试（新增）

`internal/core/httpapi/handlers_plugins_crashes_test.go` · `TestPluginCrashesFollowsRuntimeView`：
后端替身持有**同一份运行视图**，在两次请求之间改写 `Crashes`，断言 handler 每次请求都读当前视图、不做缓存：

1. 初始视图 `crashes=0, restarts=5` → 列表 `crashes` 字段**存在且为 0**（拒绝 `omitempty` 回归）；
2. 视图崩溃 2 次 → 详情端点 `crashes=2`；
3. 视图崩溃 3 次 → 列表端点 `crashes=3`；
4. 全程 `restarts=5` 不变——两计数独立，`restarts` 语义未被改写。

### 4.2 装配层断言（新增，cmd/kored）

`cmd/kored/serve_crashes_test.go`（lead 2026-12-01 要求补装配层可复跑证据）：

- `TestRuntimeCrashes`：`runtimeCrashes(View{}, false)=0`、`runtimeCrashes(View{Crashes:2}, false)=0`（无运行视图不透传）、`runtimeCrashes(View{Crashes:1|3}, true)=1|3`（随 View 变化），4 条子测试 PASS。
- `TestPluginCrashesFilledFromRuntimeView`（真实 supervisor 进程 E2E）：enable 后 `crashes=0` → kill -9 → `waitState(failed)` 的 `crashes≥1`（由 `daemon.status()` 从 `View.Crashes` 填入）→ 自动重试回到 ready 后 `crashes` **不清零**（与 `restarts` 合并水位分开）。PASS。

### 4.3 数据源回归（既有用例，本卡复跑）

`internal/core/supervisor`：`TestCrashBackoffRetrySucceedsAndResets`、`TestCrashBackoffExhaustsAfterThreeFailures` PASS（覆盖 `View.Crashes` 1→2 累计、成功重启不清零、耗尽路径）。

### 4.4 前端语法与首屏

`node --check web/plugins-view.js` exit 0；`make frontend` exit 0：

| 首屏文件 | gzip -9（字节） |
| --- | ---: |
| index.html | 1006 |
| style.css | 23111 |
| app.js | 43766 |
| shell.js | 20268 |
| i18n.js | 1594 |
| i18n-zh-CN.js | 1347 |
| **合计** | **91092 / 307200（余量 216108）** |

> `make frontend` 的 `[WARN] 首屏体积漂移`（91092 > 脚本基线+5% / 90000 绝对线）**非本卡引入**：本卡只改懒加载的 `plugins-view.js`，首屏六件套零 diff，六个数字与改动前一致；WARN 不阻断（脚本设计为告警），exit 0。

## 5. 命令与退出码

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `GOCACHE=/tmp/gocache-crashp GOTMPDIR=/tmp/gotmp-crashp go build ./...` | 0 | 4.974s，无输出（注释修正后复跑仍 0） |
| 2 | `GOCACHE=/tmp/gocache-crashp GOTMPDIR=/tmp/gotmp-crashp go test -count=1 ./internal/core/httpapi/...` | 0 | `ok github.com/pengtang1024/kore/internal/core/httpapi 9.270s` |
| 3 | `… go test -count=1 -run '^TestPluginCrashesFollowsRuntimeView$' -v ./internal/core/httpapi/` | 0 | `--- PASS: TestPluginCrashesFollowsRuntimeView (0.00s)` |
| 4 | `… go test -count=1 -run 'TestCrashBackoff' -v ./internal/core/supervisor/` | 0 | 两条用例 PASS，`ok … 0.271s` |
| 5 | `… go test -count=1 -run 'TestRuntimeCrashes\|TestPluginCrashesFilledFromRuntimeView' -v ./cmd/kored/` | 0 | 4 条子测试 + E2E 用例 PASS，`ok github.com/pengtang1024/kore/cmd/kored 1.345s` |
| 6 | `node --check web/plugins-view.js` | 0 | 无输出 |
| 7 | `make frontend` | 0 | `[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节` |
| 8 | `gofmt -l`（4 个 Go 文件） | 0 | 无输出（格式干净） |
| 9 | `git show --stat 4c110eb` | 0 | 4 files changed, 181 insertions(+), 3 deletions(-) |

## 6. 提交与写域核对

`git show --stat 4c110eb`（仅以下 4 文件，无夹带）：

| 文件 | 性质 | 是否在任务卡写域 |
| --- | --- | --- |
| `internal/core/httpapi/types.go` | 字段追加 | ✅ |
| `internal/core/httpapi/handlers_plugins_crashes_test.go` | 新增契约测试 | ✅ |
| `web/plugins-view.js` | 插件视图前端 | ✅（仅插件视图） |
| `cmd/kored/serve_daemon.go` | **填充点（1 行字段拷贝 + 1 个 8 行 helper）** | ⚖️ 写域扩域（lead 2026-12-01 已裁决接受） |

追加提交（与本报告同提交）：`cmd/kored/serve_crashes_test.go` 新增装配层双测试，lead 裁决接受 `cmd/kored` 扩域后按「补可复跑断言」要求交付。

**写域扩域依据与裁决（lead 2026-12-01 已接受，不要求 revert）**：

1. `httpapi` 只能通过 `Backend.Plugins/Plugin` 拿到**已组装完成的** `PluginStatus`，自身不持有 `supervisor.Manager`——它**没有 supervisor 运行视图访问权**；
2. G-01 薄壳：`internal/core/httpapi` 不直接读 bbolt / 不直接 exec 进程，也不应反向依赖 supervisor 运行态；在 httpapi 里补「取崩溃数」的旁路等于破坏薄壳边界；
3. `cmd/kored/serve_daemon.go` 的 `daemon.status()` 是装配层唯一同时持有 `runtimeView` 与 `hasRuntime` 的位置（`d.update` 返回），且 `PID` 早已在此填充——`Crashes` 与 `PID` 同源同路径，是最小且唯一的填充点；
4. 若删掉该行再提交，`crashes` 将恒为 0：前端「崩溃 N 次」永不出现、handler 断言只能测假数据——这是**假字段**，比扩域一个文件更糟。

裁决结论：接受 `cmd/kored/serve_daemon.go` 的 +13/−1，视为本卡自洽改动；本卡补 `cmd/kored/serve_crashes_test.go`（`runtimeCrashes` 边界 + 真实 kill -9 装配层 E2E）作为防回退证据。

## 7. 诚实边界与未闭环项

1. **G-06 文档同步（已由文档卡闭环，本卡未改）**：`docs/DATA-MODEL.md:181` 原写「HTTP `GET /plugins` 响应保持只返回 `restarts`（不新增字段，API 兼容）」，与本卡事实冲突；lead 2026-12-01 裁决另派文档卡，**已由并发提交 `0755845`（`[agent:b2-doc-sync] docs(data-model): /plugins 视图 restarts 与 crashes 双字段口径修正（task-79 G-06）`）修正为「同时返回 `restarts` 与 `crashes`（crashes 本会话异常退出计数、纯追加字段、kored 重启归零）」，与本卡实现一致**。本卡未触碰该文件，不重复改。
2. **G-28 视觉验收未做**：本卡改的是已有行内状态格 + 详情行文案，未新增页面；但按 G-28 严格口径「UI 交付需 PC/手机双截图」仍缺证据。未做原因：任务卡验收只要求 `node --check` + `make frontend`；要复现「崩溃≥1」需在隔离实例里真杀插件进程（G-29 不允许动主实例 8787），且截图产物路径不在写域。建议 lead 若要求 G-28 证据，另派隔离实例 + `scripts/ui-shot.sh` 场景卡。
3. **未跑 `cmd/kored/...` 全量包测试**：该包以进程级 E2E 为主、耗时且依赖插件夹具；本卡已新增并跑通**定向装配层用例**（§4.2：helper 边界 + 真实 kill -9 E2E），其余语义面由 httpapi 契约测试与 supervisor 崩溃退避测试覆盖，未跑全量套件。
4. **`crashes` 不持久化**：内核重启归零，属本卡设计口径（任务卡只要求从 `View.Crashes` 填充）。若产品要求跨重启累计，需要另立 ADR 把它写进 `plugin_state`（会改 DATA-MODEL，不在本卡）。
5. 本报告对本地 `main` 的 `4c110eb`（crashes 主实现）及其后随报告同提交的 `cmd/kored/serve_crashes_test.go` 与 `restarts` 口径注释修正负责；未 push、未 amend、未 `git add .`。

## 8. 一句话结论

`crashes` 以纯追加字段进入插件列表/详情并从 `supervisor.View.Crashes` 逐请求透传，前端在 ≥1 时以状态格徽标 + 详情行展示「崩溃 N 次」且不新增列、不破响应式、不占首屏预算；`go build` / `go test ./internal/core/httpapi/...` / `cmd/kored` 装配层双测试 / `node --check` / `make frontend` 全 exit 0，主实现提交 `4c110eb`——写域扩域已获 lead 裁决接受（依据见 §6），无待裁决项。
