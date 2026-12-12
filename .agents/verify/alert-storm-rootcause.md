> 状态: 完成（**只读取证**；本轮不改代码 / 不碰运行态 / 不跑构建与测试）· 归属: architect（alert-design-arch）· 更新: 2026-12-12 · 里程碑: M5
> 用途: G-23 多选一留痕的前置根因报告；证据供 [ADR-0077](../../docs/DECISIONS/0077-alert-storm-design.md) 引用
> 取信口径: lead 已完成逐条代码取证并回读，本报告直接采用并**核实行号**；§3 为本 agent 的补充核实（均为只读 read/grep/目录查看，未执行构建、测试、联网或任何运行态操作）。`file:line` 相对 `kore` 仓根。

# 告警中心「共 102 条 · 未读 25」根因报告

## 0. 结论先行

**这是告警设计缺陷，不是 102 个真实故障。** 四个设计决定叠加，把「打开告警面板」变成了「生产告警的写入操作」：

1. **读端点写告警**——`GET /plugins` / `GET /system/metrics` / `GET /system/info` 各带一个 `note*` 埋点，而前端 `collect()` 一次并行拉这四个端点（三个业务端点 + audit）。
2. **用永不复位的累计水位判断「反复重启」**——`restarts` 是启动失败累计次数，一次失败 3 次后**每次** GET 都继续写同一句告警。
3. **空载红线套在运行时采样**——G-03 的 16 MiB / goroutine 20 定义于**空载 60s 中位数**，却被写在任意 GET 时刻（面板自身一次发 4 个并发请求）上判断。
4. **易变数字进 title + 合并重置 seen**——数值一变就是新 title（不合并），同签名合并又把 `seen` 翻回 `false`。

真实的残余信号必须单独保留：截图里 ssl / monitor / discover 的「累计启动失败 17 次」是**真事**（`View.Restarts` / `plugin_state.restarts` / audit `plugin.retry` 都记录了），它应当留在插件状态与审计面，不应被 102 条噪声淹没，也不应靠 google 式的「调阈值」掩盖。

---

## 1. lead 取证表（行号已逐条回读核实）

| # | 锚点 | 代码事实 | 在告警风暴中的角色 |
| --- | --- | --- | --- |
| 1 | `internal/core/httpapi/alerts.go:151-170` `notePluginAlerts` | `state=failed` → critical（`:160-163`）；`p.Restarts > alertPluginRestartMin(3)` → warning（`:164-167`），title `"插件 "+name+" 反复重启（"+strconv.Itoa(p.Restarts)+" 次）"` **把易变数字嵌进 title**；detail 也带 `已重启 N 次`（`:163`） | 累计水位触发 + 数字进 title：同一插件数值每次变化都生成新记录 |
| 2 | `internal/core/httpapi/handlers_plugins.go:28-30` | `alignIndexVersions` 之后、`writeJSON` 之前调 `s.notePluginAlerts(plugins)` | 证明 `GET /plugins` 是**写端点**（读请求自带写副作用） |
| 3 | `internal/core/httpapi/alerts.go:172-184` `noteResourceAlerts` | `snap.RSSKiB > 16*1024` → critical（`:175-178`，数字在 detail）；`snap.Goroutines > 20` → critical（`:179-182`，**title 嵌数字**） | 空载红线套在任意 GET 采样时刻 |
| 4 | `internal/core/httpapi/handlers_metrics.go:57-58` | `snap := s.metrics.Collect()` 后紧接 `s.noteResourceAlerts(snap)` | `GET /system/metrics` 也是写端点 |
| 5 | `internal/core/httpapi/alerts.go:186-193` `noteSlotAlerts` | `stats.Resident >= 3` → warning，title 嵌 `N / 3`（`:188-190`） | 第三个读端点写告警 |
| 6 | `internal/core/httpapi/handlers.go:199-200` | `GET /system/info` 在 `writeJSON` 前调 `s.noteSlotAlerts(stats)` | 同上 |
| 7 | `web/alerts.js:246-262` `collect()` | `urls = [audit?since=…, plugins, metrics, info]`，`Promise.all` 四路并行（`:249-252`），逐源聚合（`:255-258`） | **打开面板即生成它要显示的告警**；四路并发还抬高了内存/goroutine 采样值 |
| 8 | `internal/core/store/alerts.go:128-158` `mergeAlertCounted` | 同 `title+source` 5 分钟窗口内命中：`rec.Count += n`（`:150`）、`rec.Seen = false`（`:151`）、detail 取最新（`:152`）；未命中新建 `Seen:false, Count:n`（`:155-157`） | 数字进 title → 每次新数值都新建；合并又把已读翻回未读 |
| 9 | `internal/core/supervisor/view.go:30-35` | `Restarts` = 启动失败累计次数、**不因成功清零**；`Crashes` = `ready` 态意外退出累计（均不清零） | 「反复重启」判据用的是历史水位，不是当前连续失败 |
| 10 | `docs/DECISIONS/0071-supervisor-backoff-retry.md:173-184` §7.3 | 明确对外 `plugin_state.restarts` 为「只增不减的历史累计水位」；**明确否决**改成连续失败/成功清零（理由：持久化语义回退 + 需改 `cmd/kored` 对账 + httpapi 类型 + 存量迁移）；`:179` 已存在内部 `retryAttempts`（连续失败、成功清零）；`:180` 水位 = `max(持久化, View.Restarts)` + 崩溃对账 +1 | 任何改 `restarts` 语义的方案都必须正面回应本 ADR，不能当小改 |
| 11 | `docs/DECISIONS/0071-supervisor-backoff-retry.md:117` §4 | 「`View.Restarts` 语义变为启动失败累计次数……反复重启告警因此会更早触发，属期望行为，不改阈值」 | 旧告警口径的历史裁决，新设计须说明 supersede 范围而不改写原文 |
| 12 | `internal/core/httpapi/alerts.go:98-112` `recordAlertView` | 唯一落库入口 `PutAlert` 成功后调 `s.webhooks.dispatchAlert(...)`（`:110`）；注释明示 ADR-0054 通知出口 | 任何改埋点时机的方案都要保证通知不回退 |

---

## 2. 四个决定如何叠加成 102 条（机制复现）

1. 用户打开面板 → `collect()` 发 4 个 GET。
2. 三个 GET 各调用一个 `note*`，每次调用都对**当前全量插件/快照**逐条判断：
   - ssl / monitor / discover 的 `restarts` 已是 17（历史水位，永不归零）→ 每次 GET 都写 `反复重启（17 次）`；若期间水位涨到 18/19，title 变化 → 各成新记录（截图「×2/×3」即此类）。
   - 面板自身 4 并发请求使 RSS 采样到 25.5 MiB / goroutine 24 → 写 `主壳内存超红线` 与 `goroutine 数超红线（24）`。
3. 落库走 `mergeAlertCounted`：同 title+source 5 分钟内合并 `count+=n`，但 `seen=false`；跨 5 分钟或 title 变化则新建。
4. 结果：记录条数随「面板打开次数 × 数值变化次数」增长；未读数随每次合并回弹。用户点「全部标为已读」后，下一次 GET 触发的合并立刻把它翻回未读（未读 25）。

**关键反直觉判据**：告警中心的 `count` 不是「故障次数」，而是「被采样到的次数」；`title` 里的数字不是「事件编号」，而是「易变的当前读数」。两者都被当成身份字段使用，是记录爆炸的直接原因。

---

## 3. 本 agent 补充核实（lead 清单之外，均只读）

| 锚点 | 补充事实 | 对方案的意义 |
| --- | --- | --- |
| `internal/core/store/alerts.go:20-31` | `AlertMaxRecords=500`、`alertMergeWindowNs=5min`、title ≤200 / detail ≤512 rune；**无 TTL、无按龄清理** | 102 条不会「自然过期」；只有到 500 条才裁剪。存量必须显式处置 |
| `internal/core/httpapi/handlers.go:136-138` | 告警路由只有 `GET /alerts`、`POST /alerts`、`POST /alerts/{id}/seen`；**无批量清空/全部已读端点** | 一次性清理需要新机制（启动期幂等迁移或新管理员端点），不能假设已有按钮可用 |
| `cmd/kored/serve_runtime.go:115-124` | `supervisor.New(...)` 由 `cmd/kored` 装配，`Auditor: &storeAuditor{db: db}`（`:122`） | 已有「窄接口 + 装配层注入」先例，可照此给 supervisor 注入告警出口而不破 G-01 |
| `cmd/kored/serve_boot.go:208` | httpapi `Options.Alerts: alertSink(svc.db)`；`serve_alerts.go:31-40` 已有 `PutAlertCounted` 适配器 | 落库适配器可复用；不需要新建 store 写入路径 |
| `internal/core/supervisor/audit.go:49-54` | `Auditor` 单方法接口，注释明写「supervisor 自身不 import config / store（G-01）」 | 告警出口照此形态定义（supervisor 自己只认一个窄接口），薄壳红线可守 |
| `internal/core/supervisor/backoff.go:123-131` | `plugin.retry_exhausted` 事件已存在，detail 带 `attempts` / `next_delay` / `err` | 「连续失败耗尽」是现成的真实事件出口，不需要新造事件类型 |
| `internal/core/supervisor/options.go:67-76` | `RetryMax=3` / `RetryBase=1s` / `Clock` 注入；ADR-0071 §7.3 的 `retryAttempts` 成功即清零 | 告警可用的「可复位连续失败计数」已经存在，无需新增字段 |
| `internal/core/httpapi/webhook.go:714` + `server.go:386-387,430,443-445` | `dispatchAlert` 是**未导出**方法；`s.webhooks` 为私有 `*webhookRegistry`，`New` 内缺省 `newWebhookRegistry()`；`cmd/kored` 未设置 `Options.Webhooks`（grep 零命中） | 若 supervisor 直接写 store 会绕开 ADR-0054 通知；必须经 httpapi 的 `recordAlertView` 或导出适配器统一「落库 + 派发」 |
| `docs/RESOURCE-MODEL.md:283,293-314` | 红线判据是**空载 RSS 60s 中位数**、goroutine ≤20 的空载口径；`:339/:355` 把「内核每 N 秒轮询插件状态」列为反模式，要求走事件推送 | 运行时采样判红线是场景错配；新增 sampler 会撞 G-19 定时器白名单 |
| `docs/DATA-MODEL.md:179` | alerts bucket 契约明写「合并即删旧键按当前时刻重写，`seen` 归 false——新发生重新计未读」 | 改「合并不重置 seen」必须同步此契约（G-06） |
| `docs/CORE.md:182` | 明写 metrics 快照「供 `/system/metrics` 观测点的资源红线告警埋点」 | 撤销资源告警后该句需同步 |
| `Makefile:29` / `CHANGELOG.md:5` / `docs/CORE.md:13` / `cmd/kored/main.go:17` | `VERSION=0.1.17`、CHANGELOG 头部 0.1.17（2026-12-11）、CORE 版本基线 0.1.16、`main.go` 默认 `0.1.16`（构建 `-X` 注入） | 本次 fix 应 bump **patch 0.1.18**；CORE 版本基线存在**既有漂移**，属实现卡需核对项，不是本轮改动 |

---

## 4. 真实残余信号（不能被噪声淹没）

- ssl / monitor / discover 的**累计启动失败 17 次**是真事：保留在 `GET /api/v1/plugins` 的 `restarts` 字段（只增不减）与 audit 的 `plugin.retry` / `plugin.retry_exhausted` / `plugin.crash` 事件 detail 中。
- 连续失败耗尽（`plugin.retry_exhausted`，attempts=3）是**事件型真信号**，应成为新的告警来源；它与历史水位是两个口径，ADR-0071 §7.3 已明确二者并存可观测。
- 若 `make budget-check` / `make mem` 在**空载**条件下真的报 >16 MiB，那是独立的 G-03 红线问题，靠离线门禁处理，不靠运行时 GET 告警。

---

## 5. 与既有 ADR / 门禁的张力（供 ADR §1 正面回应）

- **ADR-0071 §7.3 / §7.4**：不能把对外 `restarts` 改成可清零（其否决理由与迁移范围写明）；本根因报告只把「告警信号源」与「水位字段」解耦，不触字段语义与单调性。§4:117 的「更早触发属期望行为」是旧告警口径下的历史结论，须说明 supersede 范围而不改写原文。
- **ADR-0054**：`recordAlertView` 是「落库成功才派发 webhook」的唯一出口；任何埋点迁移都要保持这条不变量，否则通知回退。
- **G-03 / G-22**：16 MiB 是空载红线；运行时超标是场景错配，放宽阈值属调参（设计层未穷尽即调参，违反 G-22）。
- **G-19**：禁止轮询与新增 ticker（唯一例外 `internal/core/scheduler/`）；读端点写副作用虽非定时器，但「打开面板即写入」同样违背事件驱动精神，且新增采样任务会直接撞定时器白名单。
- **G-29**：存量清理不得在共享工作区直接改 `.kore-local-state/state.db`；必须走受控迁移或隔离实例验证。

---

## 6. 证据边界与未验证项

- 本轮**未跑**任何构建 / 测试 / 门禁 / 真机复现；「102 条」来自用户截图与 lead 的代码取证，不是本轮实测。
- 截图文案与当前源码不完全逐字一致：服务端 RSS 告警 title 为「主壳内存超红线」、数字在 detail（`alerts.go:176-177`）；前端本地提示 title 为「主壳内存接近红线」、数字在 detail（`web/alerts.js:224-226`）。截图中的「主壳内存超红线（当前 25.5 MiB，红线 16.0 MiB）」疑似前端渲染拼接或不同版本文案；**根因不受影响**，但需 lead 确认截图来源版本。
- 未读 25 与告警总数 102 的精确生成序列未逐条复现（需隔离实例 + 历史库），本报告给出的是机制解释，不是逐条账本。
- 未验证是否存在其它 `note*` 埋点调用点（本轮 grep 范围限于 `internal/core/httpapi`，且因 `data/` 权限限制未能全仓扫描）；实现卡开工前应再 grep 一次 `recordAlert(note` 类调用点。
