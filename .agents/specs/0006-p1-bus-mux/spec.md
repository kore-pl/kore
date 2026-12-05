# P1 规格：bus 多路复用 / 请求级 deadline / 背压 / 事件扇出

> 状态: 待批准 · 里程碑: M5 · 来源: `.agents/proposals/0006-kernel-architecture-redesign.md` §5 P1
> 用户已确认按提案推进并从 P1 开始；本规格只覆盖 P1，不改门禁文档、不引入运行时开关或双执行路径。

## 1. 范围

P1 只做四件事：

1. 每连接一个 reader goroutine + `pending[requestID]`，同插件调用可并发。
2. 超时改为请求级 deadline，删除共享连接上的 `SetDeadline`。
3. 每插件并发上限与等待队列，超限返回 `E_RATELIMIT`。
4. 插件 `kore.event` 帧进入进程内事件缓冲并接入 SSE（`Last-Event-ID`、缺口 `resync`、shutdown）。

不做：P2 业务迁出、P3 流式/编码协商/长任务/`cmd/kored` 拆分、protobuf、前端与插件改动、文档与 ADR 修改。

## 2. 与提案 §6 决策的关系

| 决策 | P1 是否涉及 | 处理 |
| --- | --- | --- |
| 业务迁出归属（site / 新 migrate） | 否（P2） | P1 不落地，留待 P2 开工前按用户指示确认 |
| 是否引入 protobuf | 否（P3） | P1 不引入任何新依赖 |
| `cmd/kored` 是否拆分 | 否（P3） | P1 只改装配两处调用 |
| 资源红线目标化 ADR | 否 | P1 不改 VISION / V1-GOALS / ADR |

## 3. 不变项

- 协议帧格式、`kore.plugin.v1`、4 个必选方法、单帧 8 MiB 上限不变。
- `bus.Call(ctx, plugin, method, params, reqID) (*Reply, error)` 签名不变。
- `CallFinisher` 语义不变（oneshot 调用边界回收）。
- 任务事件 `task.progress/done/failed` 的 SSE 格式与无 `id:` 现状不变。
- 现有插件零改动。

## 4. 设计

### 4.1 Bus 结构

`internal/core/bus/bus.go`：

```go
type Options struct {
    CallTimeout      time.Duration // 默认 15s
    Logger           *slog.Logger
    MaxInflight      int // 每插件并发上限，默认 64
    MaxWaiting       int // 每插件等待队列上限，默认 256
    EventRing        int // 事件环形缓冲，默认 256
    SubscriberBuffer int // 单订阅者通道，默认 64
}

type Bus struct {
    provider Provider
    opts     Options
    logger   *slog.Logger
    mu       sync.Mutex
    states   map[net.Conn]*connState
    limiters map[string]*pluginLimiter
    hub      *EventHub
}

func (b *Bus) Events() *EventHub
func (b *Bus) PublishShutdown(reason string)
```

删除 `locks`/`connLock`/`dropConnLock`；`New` 归一化默认值并创建 hub。

### 4.2 Call

`internal/core/bus/call.go`：

1. 校验 plugin/method，params 空值归一 `{}`。
2. `callCtx, cancel := context.WithTimeout(ctx, b.timeout(ctx))`，排队、Ensure、RPC 共用一个截止时间。
3. `b.limiter(plugin).acquire(callCtx)`；队列满 → `E_RATELIMIT`（文案含在途/等待数）。
4. `provider.Ensure(callCtx, plugin)`；失败原样返回。
5. `conn` 实现 `CallFinisher` 时 `defer FinishCall()`。
6. 生成 `requestID`（32 hex）与默认 `reqID`（`r-`+前 8 位）。
7. `st := b.stateFor(conn, plugin)`；`st.register(requestID, reqID)`；已关闭则返回其 `lastErr`。
8. `st.write(request, timeout)`：持 `writeMu`，`SetWriteDeadline(now+timeout)` → `WriteJSON` → 清除写截止时间；失败则移除 pending、`st.fail(E_UPSTREAM)`。
9. select：
   - 收到结果 → 返回。
   - `callCtx.Done()` → 移除 pending；父 ctx 取消 → `E_UPSTREAM`「调用被取消」；超时且「移除后无 pending」且 reader `progress>0` → `st.fail(E_UPSTREAM)`，消息含「帧读取中断，连接已断开」；否则保留连接，消息「调用超时」。
10. `defer limiter.release()`。

删除 `readReply`、`readCounter`、`maxStaleResponses`、迟到帧数量上限。

### 4.3 连接状态与 reader

新增 `internal/core/bus/conn.go`：

```go
type connState struct {
    bus      *Bus
    conn     net.Conn
    plugin   string
    writeMu  sync.Mutex
    mu       sync.Mutex
    pending  map[string]*pendingCall
    closed   bool
    lastErr  error
    progress atomic.Int64 // 当前帧已读字节，帧完成即清零
    done     chan struct{}
}
```

- `stateFor`：`b.mu` 下按 conn 查/建，首次创建启动 `readLoop`。
- `readLoop`：`progress` 归零 → `ReadFrame` → `progress` 归零 → `DecodeFrame`；Response 投递、Event 交给 hub、Ping 回 Pong、其它按协议违规关闭。
- `deliverResponse`：按 `resp.ID` 取 pending；命中后用 `replyOf` 校验并投递；未命中（迟到响应）只记 debug 并丢弃，不断连。
- `write`：`writeMu` 串行化帧写入，写侧使用 deadline，读侧不设 deadline。
- `fail(err)`：置 closed、清空 pending、关 `done`、从 `b.states` 删除、关连接、向所有 pending 投递错误。
- 错误映射：`ErrFrameTooLarge → E_INVALID`（8 MiB）；`io.EOF → E_UPSTREAM` 连接断开；其它 → `E_UPSTREAM` 读取失败。

### 4.4 背压

新增 `internal/core/bus/limiter.go`：`inflight < max` 立即占用；否则 `waiting >= waitMax` 返回 `E_RATELIMIT`；否则排队并 select `waiter`/`ctx.Done()`。`release` 优先把槽位交给队首，无人排队才递减。取消时从队列摘除；若已被发放则归还槽位。limiter 按 plugin id 缓存在 `Bus.limiters`。

### 4.5 事件中心

新增 `internal/core/bus/events.go`：

```go
type Event struct {
    ID     uint64          `json:"id"`
    Plugin string          `json:"plugin,omitempty"`
    Event  string          `json:"event"`
    Seq    uint64          `json:"seq,omitempty"`
    TS     string          `json:"ts,omitempty"`
    Data   json.RawMessage `json:"data,omitempty"`
}

type Subscription struct {
    Replay  []Event
    Gap     bool
    GapFrom uint64
    Oldest  uint64
    Latest  uint64
    C       <-chan Event
}

func NewEventHub(opts EventHubOptions) *EventHub
func (h *EventHub) Publish(plugin string, ev *pluginapi.Event)
func (h *EventHub) PublishShutdown(reason string)
func (h *EventHub) Subscribe(lastID uint64) *Subscription
func (s *Subscription) Cancel()
func (s *Subscription) TakeOverflow() bool
```

- 固定环形缓冲（默认 256），`latest` 从 1 递增，满后覆盖最旧。
- 订阅在同一把锁内完成「快照 + 注册」，回放与实时不丢不重。
- `lastID==0` 或 `lastID>=latest` 不回放；`lastID+1<oldest` 置 `Gap`；否则回放 `ID>lastID`。
- 订阅者有界通道（默认 64），`Publish` 非阻塞，满则置 overflow，不阻塞调用。
- `PublishShutdown` 发布 `event=shutdown`，`Plugin` 为空，`data={"reason":...}`。
- 空事件名或 nil 事件忽略。

### 4.6 SSE

`internal/core/httpapi/sse.go` + `server.go`：

- `Options.PluginEvents *bus.EventHub`；`Server.pluginEvents`；两者都 nil 才 501。
- `Last-Event-ID` 用 `strconv.ParseUint` 解析，非法按 0。
- `Gap` 时先写 `event: resync`，data `{reason:"gap",last_event_id,oldest_id,latest_id}`，不回放。
- 非 Gap 先写 `Replay`，再实时。
- 插件事件格式：

```text
id: <Event.ID>
event: <Event.Event>
data: <Event JSON>

```

- 任务事件保持原格式，无 `id:`。
- 订阅者 overflow：下次可写时先写 `event: resync`，data `{reason:"subscriber_overflow",last_event_id:<最后写出的 id>}`，再写当前事件。
- `resync` 不带 `id:`；不新增心跳 ticker 或跨请求 goroutine。

### 4.7 装配与关闭

- `cmd/kored/serve_boot.go`：注入 `PluginEvents: svc.bus.Events()`。
- `cmd/kored/serve_shutdown.go`：`shutdownAll` 在 `shutdownHTTP` 前调用 `svc.bus.PublishShutdown("kernel shutdown")`。

## 5. 文件清单

| 文件 | 动作 |
| --- | --- |
| `internal/core/bus/bus.go` | 改写结构、Options、`Events`、`PublishShutdown`、`stateFor`、`limiter` |
| `internal/core/bus/call.go` | 改写 `Call`；删除串行锁/连接 deadline/迟到帧上限 |
| `internal/core/bus/conn.go` | 新增 reader、pending、写路径、失败收敛 |
| `internal/core/bus/limiter.go` | 新增每插件并发/等待队列 |
| `internal/core/bus/events.go` | 新增 EventHub/环形缓冲/订阅/resync 数据 |
| `internal/core/httpapi/sse.go` | 改写双源订阅、Last-Event-ID、回放、resync |
| `internal/core/httpapi/server.go` | 新增 `PluginEvents` 装配 |
| `cmd/kored/serve_boot.go` | 注入事件中心 |
| `cmd/kored/serve_shutdown.go` | 关闭前发布 shutdown |
| `internal/core/bus/{bus_test,call_test,call_internal_test}.go` | 适配并改写旧用例 |
| `internal/core/bus/events_test.go` | 新增事件中心用例 |
| `internal/core/httpapi/sse_test.go` | 新增 SSE 用例 |

## 6. 测试与验收

### 6.1 bus

- 并发 8 调用、插件乱序回包：每个调用拿到自己的 `req_id` 与 result，`Ensure` 8 次，连接不关闭。
- 慢/快调用并发：快调用先成功，慢调用超时 `E_UPSTREAM`，连接保留。
- 超时后迟到响应：迟到帧丢弃，下一次调用成功，不重连。
- 连续 3 次超时：迟到帧被清空后第 4 次成功。
- 半帧超时：消息含「帧读取中断」，连接关闭，后续调用失败。
- 背压：`MaxInflight=1, MaxWaiting=1` 时第 3 个调用 `E_RATELIMIT`，前两个最终成功。
- 未知响应帧：连续丢弃，正确响应仍送达，连接不断。
- context 取消：快速返回 `E_UPSTREAM`，无悬挂 pending。
- 超限帧：`E_INVALID` 且连接关闭。

### 6.2 事件与 SSE

- 环形缓冲回放：`Subscribe(2)` 回放 id 3..N，`Gap=false`。
- 缺口：容量 3、发布 5 后 `Subscribe(1)`：`Gap=true`，oldest/latest 正确。
- 订阅者溢出：缓冲 1、发布 3：`TakeOverflow()==true`，发布不阻塞。
- shutdown：产生 `event=shutdown`。
- SSE 插件事件：`id: 1`、`event: plugin.log`、data 含 plugin/seq/ts/data。
- SSE Last-Event-ID：带 `Last-Event-ID: 1` 先收到 id 2。
- SSE 缺口：收到 `event: resync`，reason=`gap`。
- SSE 任务事件共存：`task.progress` 原格式到达且无 `id:`。

### 6.3 命令

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
gofmt -l internal/core/bus internal/core/httpapi cmd/kored
go test ./internal/core/bus/... -race -count=1
go test ./internal/core/httpapi/... -race -count=1
go test ./... -count=1
(cd pkg/pluginapi && go test ./... -count=1)
```

要求 0 failures / 0 errors，`-race` 覆盖 bus 与 httpapi。

## 7. 风险与回退

| 风险 | 处置 |
| --- | --- |
| reader 泄漏 | 所有退出路径统一 `fail`：清 pending、删状态、关连接；`done` 只关一次 |
| 半帧误判 | 仅「最后一个 pending + progress>0」弃连接；帧边界超时保留连接 |
| 事件拖慢调用 | Publish 非阻塞，订阅者满则丢并置 overflow |
| 旧测试语义冲突 | 旧「迟到帧上限断连」用例改写；保留半帧断连与重同步用例 |
| 事件 id 跨重启 | id 进程内单调、重启归零；过期 Last-Event-ID 大于 latest 时只实时不回放 |
| 回退 | P1 独立 commit，失败直接 revert，不保留开关或双路径 |

## 8. 批准

无剩余待选决策。批准后按 `tasks.md` 顺序执行；未批准不写实现代码。
