> 状态: accepted · 归属: architect（alert-design-arch）· 更新: 2026-12-12 · 里程碑: M5
> ADR 状态: **accepted 草案（待 lead 审阅）** · 日期: 2026-12-12 · 决策者: alert-design-arch 提议 → lead 审阅 · 关联: [ADR-0054](./0054-user-configured-webhook-egress.md)、[ADR-0071](./0071-supervisor-backoff-retry.md) §4/§7.3/§7.4、[G-03/G-19/G-22/G-23/G-29](../../AGENTS.md)
> 纪律: 本 ADR 只登记证据、裁决、被否项、后果、检查与复审条件；**本轮不改任何 `.go` / `web/**` / 门禁脚本、不碰运行态、不跑构建与测试、不提交**。证据报告见 [`.agents/verify/alert-storm-rootcause.md`](../../.agents/verify/alert-storm-rootcause.md)。`file:line` 相对 `kore` 仓根。

# ADR-0077：告警风暴根因与告警埋点设计

## 0. 问题

用户截图显示告警中心「共 102 条 · 未读 25」，软件尚未正式使用即大量告警；用户判断「这是设计问题」。截图三类：ssl / monitor / discover「反复重启（17 次）」×2/×3、`goroutine 数超红线（24）`、主壳内存超红线（当前 25.5 MiB / 红线 16.0 MiB）。

根因已由 [证据报告](../../.agents/verify/alert-storm-rootcause.md) 坐实，是**四个设计决定叠加**，不是 102 个真实故障：

1. 读端点写告警（`GET /plugins` / `/system/metrics` / `/system/info` 各带 `note*`，前端 `collect()` 一次并行拉四个端点）；
2. 用永不复位的累计水位 `restarts` 判断「反复重启」；
3. 空载红线套在任意 GET 采样时刻（面板自身并发请求抬高读数）；
4. 易变数字进 title + 合并重置 `seen`（数值一变即新记录，合并又把已读翻回未读）。

**事实起点**：ssl / monitor / discover 累计启动失败 17 次是真实残余信号，须留在插件状态与审计可观测面，不能被噪声淹没；真正的红线判定留在 G-03 离线门禁。

本 ADR 回答五个多选一：埋点时机 / `restarts` 语义 / 阈值口径 / 去重与未读 / 兼容与迁移，每项给「选 / 否决 + 依据 + 后果」。

---

## 1. 裁决

### 1.1 埋点时机 —— **选 B：迁到真实事件出口（零读副作用）**

- **选 B**：
  - **插件类**：告警改由 supervisor 的 `plugin.retry_exhausted`（连续失败耗尽，detail 已有 `attempts`，`backoff.go:123-131`）与 `plugin.crash` / 启动失败转 `failed` 出口产生，而非 `GET /plugins`。
  - **槽位类 / 资源类**：服务端埋点撤销，前端本地 WARN 保留（`web/alerts.js:221-243`）；不新增采样任务（见 §1.3）。
  - **AlertSink 如何进 supervisor 且不破 G-01**：照 `Auditor` 的既有形态（`supervisor/audit.go:49-54` 明写「supervisor 自身不 import config / store」），在 `supervisor.Options` 增一个**单方法窄接口**（如 `AlertRecorder{ RecordAlert(ctx, ev) error }`），supervisor 只依赖自己定义的接口；`cmd/kored` 装配层注入适配器（`serve_runtime.go:115-124` 的 `Auditor` 注入是先例）。适配器复用 `serve_alerts.go:31-40` 的 `PutAlertCounted`，并**经 httpapi 的统一出口派发通知**：新增一个导出薄方法（如 `Server.RecordAlert` → 现有 `recordAlertView`，`alerts.go:98-112`），由 `cmd/kored` 以装配期绑定的函数指针交给适配器。因为 `dispatchAlert` 未导出、`s.webhooks` 私有（`webhook.go:714`、`server.go:386-387`），**不得让 supervisor 直接写 store 后自己派发**，否则 ADR-0054 通知回退。
  - **依据**：读副作用是根因 #1；G-19 禁止轮询 / 新定时器，`RESOURCE-MODEL.md:339/355` 明列「内核每 N 秒轮询」为反模式；ADR-0071 §7.3 已有现成连续失败事件；`Auditor` 注入证明 G-01 可守。
  - **后果**：三个 GET 变纯读；告警只在真实事件产生；装配期须保证通知适配器在首个插件事件前绑定（实现卡须核对启动期是否自动拉起插件，见 §4 遗留）。
- **否决 A（读端点加节流/去重）**：仅把「每 GET 一次」降为「每 N GET 一次」，仍是 observer 写 observed；打开面板仍改变系统状态，根因 #1 未除，通知语义继续被读请求绑架。
- **否决 C（删服务端埋点、只留前端本地聚合）**：历史与铃铛持久化丢失，webhook 通知直接回退 ADR-0054；「已读」无处可标，真实残余信号也一起消失。

### 1.2 `restarts` 语义 —— **选 B：保留水位，告警换用可复位的连续失败信号**

- **选 B**：对外 `restarts` 保留「只增不减的历史累计水位」；告警信号改用 supervisor **既有**的 `retryAttempts`（连续启动失败、成功 / 显式 enable 即清零，`ADR-0071:179`）与 `plugin.retry_exhausted` 事件。历史 17 次留在 `/plugins.restarts` 与审计 detail，不进告警 title。
- **正面回应 ADR-0071**：§7.3 否决「连续失败清零」的对象是**对外持久化字段** `plugin_state.restarts`——其理由是持久语义回退、需同轮改 `cmd/kored` 对账（`daemon.update` / `countCrashLocked`）、httpapi 类型与存量迁移。本方案**不改对外字段、不触持久化、不做迁移**，只换告警这一侧的信号源，故不落入其否决理由；§7.4 R2「改变单调性须先评估并开新 ADR」未被触发（单调性不变）。§4:117「反复重启告警因此更早触发，属期望行为，不改阈值」是对**旧告警信号（累计水位）**的历史描述，本 ADR 仅 supersede 告警信号源，不 supersede §7.3 字段语义；ADR-0071 原文不改写，另追加 append-only 注记说明范围。
- **后果**：告警数与实际连续失败次数对齐（3 次耗尽记一次事件型告警），17 次历史仍可见；需在 ADR-0071 追加注记并在 DATA-MODEL §9 口径说明两数并存。
- **否决 A（改成连续失败、成功清零）**：正是 ADR-0071 §7.3 明确否决的方案，触持久化迁移 + 跨 `cmd/kored`/httpapi 涟漪；属「当小改」的误判，且需先满足 §7.4 R2。
- **否决 C（告警改用 `crashes`）**：`View.Crashes` 未进 HTTP `PluginStatus`（ADR-0071 §7.4 R1），需改 httpapi / 前端 / DATA-MODEL；且 `crashes` 只计 `ready` 态意外退出，不覆盖截图中的启动失败类，会漏报真实信号。

### 1.3 阈值口径 —— **选 C：撤销服务端资源红线告警，红线只由 G-03 离线门禁判**

- **选 C**：删除 `noteResourceAlerts` 的服务端 critical 写入；`GET /system/metrics` 继续返回采样值，前端本地 WARN 保留（`web/alerts.js:224-233`）。`noteSlotAlerts` 同处理（服务端撤销，前端 `web/alerts.js:236-243` WARN 保留）。
- **依据**：G-03 / `RESOURCE-MODEL.md:283,293-314` 定义的是**空载 60s RSS 中位数**与空载 goroutine，25.5 MiB 是面板 4 并发 GET 下的运行时采样，场景错配；**选 B（放宽阈值）是 G-22 明禁的「设计层未穷尽即调参」**；选 A（运行时只在空载基线判）在运行时没有可靠「空载」判据，新增 sampler 还要撞 G-19 定时器白名单与空载开销（`RESOURCE-MODEL.md:339/355`）。
- **G-16 不破**：不引入平台专有 API、不改 `CGO_ENABLED` / 交叉编译参数 / `internal/core` 平台调用面。
- **G-19 不破**：**不新增 ticker / 轮询**，反而去掉三个 GET 的写副作用，空闲行为更干净。
- **后果**：运行时不再有 critical 资源告警；真实红线仍由 `make budget-check` / `make mem MEM_POINTS=60` / `make idle` 阻断级守护；若未来要「运行时红线通知」，须走 scheduler 内置空闲采样任务 + 新 ADR（本次不做）。`docs/CORE.md:182` 的资源告警埋点描述需同步。

### 1.4 去重与未读 —— **选 B：title 去数字 + 合并不重置 `seen`**

- **选 B**：title 固定为不含易变数值的签名（数值移入 detail），合并命中时 `count += n`、detail 取最新，但**保留原 `Seen`**；只有新记录（不同 title+source，或超出 5 分钟窗口）才 `Seen=false`。
- **依据**：数字进 title 使每次读数变化都新建记录（根因 #4 前半）；`store/alerts.go:151` 的 `rec.Seen=false` 使用户「全部标为已读」被下一次合并翻转（后半）。铃铛红点语义明确为「存在未确认的新告警签名」：同类复发在窗口内只累加 count，不再点亮；窗口外是新事件，红点回归。
- **后果**：`docs/DATA-MODEL.md:179` 的「合并即 seen 归 false」契约须改写为「新记录未读、同签名合并保留已读」并补测试；`capability.denied` 突发合并也走同一 `mergeAlertCounted`（`serve_alerts.go:31-40`），其「已读后同类拒绝不再点亮」属**预期的语义变化**，须一并登记——安全信号不因此丢失（审计侧仍逐条 / 合并可追溯，通知仍派发）。
- **否决 A（去数字但保留 seen=false）**：解决记录数膨胀但不解决红点反复；「全部标为已读」仍会被下一次同类事件翻转（用户明确抱怨点）。
- **否决 C（保持现状只缩短窗口）**：只缩短 5 分钟窗口，数字仍进 title，仍会膨胀；治标不治本且削弱合并能力。

### 1.5 兼容与迁移 —— **一次性清理 + patch 0.1.18 + 不触 G-14 + 新 ADR（本文件）**

| 子项 | 裁决 | 依据 / 后果 |
| --- | --- | --- |
| 存量 102 条 | **一次性清理（选）** | `store/alerts.go:24-27` 有 500 条上限但**无 TTL / 按龄清理**，102 条不会自然过期；title 改版后旧签名与新签名不再合并，会永久留在面板。清理必须幂等、带标记、写审计；**不得在共享工作区手改 `.kore-local-state/state.db`（G-29）**，走启动期受控迁移或新增管理员端点（任务卡给两种写域，由 lead 选）。否决「不迁移」（面板继续显示 102 条噪声、用户无法分辨真伪）；否决「自然过期」（机制不存在，新增保留期涟漪更大） |
| 版本 bump | **fix → patch `0.1.18`** | `Makefile:29 VERSION=0.1.17`，CHANGELOG 头部 0.1.17（2026-12-11）；`cmd/kored/main.go:17` 默认 `0.1.16` 由构建 `-X` 注入，实现卡须核对 CORE 版本基线的既有漂移 |
| G-14 协议兼容 | **不触发** | `restarts` 字段名与语义不变、不新增 HTTP 端点、`info.json` / 帧格式不变；不升主版本、不改 `requires_kore` |
| 新 ADR | **是（本文件 ADR-0077）** | 多选一 + 不可逆行为变更按 G-23 留痕；另建议在 ADR-0071 追加 append-only 注记（不改原文），ADR-0054 视通知路径改动决定是否追加 |
| 文档同步（G-06） | 必改：`docs/DATA-MODEL.md` §5（alerts 契约：稳定 title / seen 语义 / 一次性清理）、`docs/CORE.md` §2.4（supervisor 新注入接口 + metrics 不再写告警）、`docs/RESOURCE-MODEL.md`（红线唯一判据为离线门禁）、`CHANGELOG.md`（0.1.18 fix） | `AGENTS.md` 门禁表**不改**：G-03 / G-14 / G-19 / G-22 判据与数字均不变；§6 索引可加一行本 ADR 引用（非门禁必需）。建议 ADR-0071 追加注记说明 supersede 范围 |

---

## 2. 证据（file:line 逐条可复核）

| 类别 | 锚点 | 事实 |
| --- | --- | --- |
| 埋点 | `internal/core/httpapi/alerts.go:151-170` / `172-184` / `186-193` | 三个 `note*`；plugin title 嵌 `Restarts`（`:166`）、goroutine title 嵌数字（`:181`）、slot title 嵌数字（`:190`） |
| 调用点 | `handlers_plugins.go:28-30`、`handlers_metrics.go:57-58`、`handlers.go:199-200` | 三个 GET 在 `writeJSON` 前写告警 |
| 前端 | `web/alerts.js:246-262` | `collect()` 四路并行（audit/plugins/metrics/info），打开面板即触发写入 |
| 合并 | `internal/core/store/alerts.go:120-158`、`20-31` | 同 title+source 5 min 合并；`Count += n`（`:150`）、`Seen=false`（`:151`）；500 条上限、无 TTL |
| 水位 | `internal/core/supervisor/view.go:30-35`、`docs/DECISIONS/0071-...:173-184` | `Restarts`/`Crashes` 均不清零；`retryAttempts` 连续失败、成功清零；对外水位只增不减 |
| 通知 | `internal/core/httpapi/alerts.go:98-112`、`webhook.go:714`、`server.go:386-387` | `recordAlertView` 是落库 + `dispatchAlert` 的唯一出口；dispatch 未导出、registry 私有 |
| 装配 | `cmd/kored/serve_runtime.go:115-124`、`serve_boot.go:208`、`serve_alerts.go:31-40`、`supervisor/audit.go:49-54` | Auditor / Alerts 均由 `cmd/kored` 注入；`PutAlertCounted` 适配器已存在；supervisor 只认窄接口 |
| 红线 | `docs/RESOURCE-MODEL.md:283,293-314,339,355`、`docs/CORE.md:182` | 红线 = 空载 60s 中位数；轮询列反模式；metrics 端点被写成告警埋点 |
| 版本 | `Makefile:29`、`CHANGELOG.md:5`、`docs/CORE.md:13` | 0.1.17 / 0.1.17 / 0.1.16（既有漂移） |

完整取证与补充核实见 [`.agents/verify/alert-storm-rootcause.md`](../../.agents/verify/alert-storm-rootcause.md)。

---

## 3. 被否方案（逐项）

| 维度 | 被否方案 | 否决依据 | 若采纳的后果 |
| --- | --- | --- | --- |
| 埋点 | A 读端点加节流 / 去重 | observer 仍写 observed；打开面板仍改变系统状态，G-19 事件驱动精神未守 | 告警数下降但根因保留；通知继续被读触发 |
| 埋点 | C 只留前端本地聚合 | 历史 / 铃铛持久化丢失，ADR-0054 通知回退 | 真实残余信号一起消失，「已读」无载体 |
| restarts | A 改连续失败清零 | ADR-0071 §7.3 明确否决；触持久化迁移 + cmd/kored 对账 + 存量数据 | 破坏 `plugin_state.restarts` 单调语义，跨仓涟漪 |
| restarts | C 告警改用 `crashes` | 未进 HTTP（§7.4 R1），且只覆盖 ready 态意外退出，漏报启动失败 | 前端 / DATA-MODEL 涟漪 + 真实信号漏报 |
| 阈值 | B 放宽运行时阈值 | G-22 设计层未穷尽即调参；场景错配不是阈值问题 | 红线口径被悄悄改写，G-03 门禁失去意义 |
| 阈值 | A 运行时只在空载基线判 | 运行时无可靠空载判据；sampler 撞 G-19 定时器白名单与空载开销 | 新增常驻成本，违背薄壳定位 |
| 去重 | A 去数字但保留 seen=false | 「已读」仍被下一次合并翻转，用户抱怨点未解 | 红点反复出现 |
| 去重 | C 只缩短合并窗口 | 数字仍进 title，仍新建记录 | 治标不治本，合并能力下降 |
| 存量 | 不迁移 / 自然过期 | 无 TTL（500 条上限不触发于 102 条）；title 改版后旧记录不再合并 | 面板长期被噪声污染 |
| 其它 | 把告警写入改成 bbolt 异步队列 / 合批 flush | 参照 ADR 审计侧同类否决：崩溃丢告警 + bbolt `Batch` 内部 goroutine 破 G-19 | 引入新丢数据面与定时器 |

---

## 4. 后果与遗留

**正面**：GET 变纯读；告警数与实际事件对齐；「已读」不再被同类合并翻转；G-01 / G-16 / G-19 均未被削弱；真实残余信号留在状态与审计面。

**负面 / 需接受的语义变化**：
- 运行时不再有 RSS / goroutine / 槽位的 critical 告警，用户需依赖 G-03 离线门禁与前端本地 WARN；若用户期待「运行时超线就通知」，本次明确不提供。
- `capability.denied` 等复用 `mergeAlertCounted` 的告警，「已读后同类复发不再点亮」是新口径（审计与通知不变）。
- 一次性清理会删除历史告警记录；须写审计、可追溯，且只在受控迁移 / 管理员动作中发生。

**遗留（实现必须回答，不属本 ADR 裁决）**：
1. 通知适配器在装配期绑定的时点：`supervisor.New` 早于 `httpapi.New`（`serve_runtime.go:115` vs `serve_boot.go:182`）。若启动期存在自动拉起插件并产生事件，late-bound 适配器可能丢首条告警；实现卡须核对，必要时改为「导出 webhook 构造器，由 `cmd/kored` 同时持有 sink + notifier 并注入两端」。
2. 存量清理落地形态（启动期幂等迁移 vs 新管理员端点）由 lead 在任务卡择一；两者写域不同。
3. ADR-0071 append-only 注记、ADR-0054 是否追加注记，随实现卡决定。
4. 截图文案与源码不完全逐字一致（见证据报告 §6），需 lead 确认截图来源版本，不影响根因。

---

## 5. 检查方法（实现期执行；本轮未跑）

```bash
# 门禁与稳定性（实现卡在 VM 内执行，本卡不跑）
make docs-check                       # G-06 文档同步：DATA-MODEL/CORE/RESOURCE-MODEL/CHANGELOG
make secret-check                     # G-30 零明文凭据
make vet && make test                 # 全仓 + 嵌套 module
make race-full && make pluginapi-race # 新增适配器/合并状态零 DATA RACE
make cross-build                      # G-16 五目标真编译
bash scripts/thin-shell-check.sh      # G-01 supervisor 不得 import store/httpapi
bash scripts/log-check.sh             # G-23 台账含被否项

# 单测断言（实现卡补）
go test -count=1 ./internal/core/store/... ./internal/core/supervisor/... ./internal/core/httpapi/...
# ① GET /plugins、/system/metrics、/system/info 不再调 PutAlert（spy sink 计数为 0）
# ② plugin.retry_exhausted → 恰好 1 条告警 + 1 次 dispatchAlert（ADR-0054）
# ③ 同签名 title 稳定：数值变化仍命中 5 分钟合并，count+=n
# ④ 已读后同签名合并：Seen 保持 true；窗口外新记录 Seen=false
# ⑤ 存量清理幂等：重复启动不重复删、不误删新告警、写审计

# 真机复验（隔离实例，G-29：独立 --config + state/run/log 落 /tmp，非 8787）
# 打开告警面板 N 次 → GET /api/v1/alerts total 不增长、unread 不回弹
# 触发一次 retry_exhausted → total +1 且 webhook 收到 1 次
```

---

## 6. 复审条件（任一触发即重开 ADR，不静默开工）

1. **空载 RSS / goroutine 在 `make mem` / `make idle` 下真超 G-03 红线** → 那是独立的资源问题，另开资源 ADR，不得借本 ADR 放宽判据。
2. **改为运行时红线通知** → 须重审 §1.3，并先解决 scheduler 内置采样与 G-19 定时器白名单冲突。
3. **要改变 `plugin_state.restarts` 单调性或对外字段** → ADR-0071 §7.4 R2，先评估存量告警阈值与迁移，另开 ADR。
4. **ADR-0054 通知出口语义变化**（新增通道 / 改变「落库成功才派发」）→ 重审 §1.1 适配器形态。
5. **合并窗口 / 500 条上限 / severity 参与合并键等持久层口径变化** → 重审 §1.4 与 DATA-MODEL §5。
6. **上线后告警记录数仍随面板打开次数增长** → 说明仍有未发现的读端点写副作用，回到 §0 根因重新取证。
