# P1 任务清单

> 状态: 待执行 · 里程碑: M5
> 依赖规格：`spec.md`。按顺序执行；每个任务完成即跑对应验证。

## T1 事件中心

- [ ] 新增 `internal/core/bus/events.go`：`Event`、`Subscription`、`EventHub`、`NewEventHub`、`Publish`、`PublishShutdown`、`Subscribe`、`Cancel`、`TakeOverflow`。
- [ ] 新增 `internal/core/bus/events_test.go`：单调 id、回放、缺口、overflow、shutdown。
- 验证：`go test ./internal/core/bus/ -run 'TestEvent|TestSubscribe|TestShutdown' -race -count=1`

## T2 Bus 结构与默认值

- [ ] 改写 `internal/core/bus/bus.go`：新增 `Options{MaxInflight,MaxWaiting,EventRing,SubscriberBuffer}`、`states`、`limiters`、`hub`、`Events()`、`PublishShutdown()`、`stateFor`、`dropState`、`limiter`；删除 `locks`/`connLock`/`dropConnLock`。
- [ ] 保持 `Provider`、`Reply`、`timeout`、`errf` 不变。
- 验证：`go build ./internal/core/bus/`

## T3 连接 reader 与写路径

- [ ] 新增 `internal/core/bus/conn.go`：`connState`、`pendingCall`、`callResult`、`readLoop`、`register`、`removePending`、`deliverResponse`、`write`、`fail`、`progress` 计数。
- [ ] 落实错误映射与状态清理（删 `b.states`、关连接、失败全部 pending）。
- 验证：`go build ./internal/core/bus/`

## T4 背压限流

- [ ] 新增 `internal/core/bus/limiter.go`：`pluginLimiter.acquire/release`，取消路径归还槽位，队列满返回 `E_RATELIMIT`。
- 验证：`go build ./internal/core/bus/`

## T5 Call 重写

- [ ] 改写 `internal/core/bus/call.go`：请求级 `context.WithTimeout`、limiter、`Ensure`、`stateFor`、register、write、select；删除 `readReply`/`readCounter`/`maxStaleResponses`。
- [ ] 半帧超时规则：最后一个 pending 且 `progress>0` 才 `fail`；否则保留连接。
- [ ] `CallFinisher` 语义保持。
- 验证：`go build ./internal/core/bus/`

## T6 bus 测试改写与新增

- [ ] 改写 `internal/core/bus/call_test.go`：并发多路复用、超时隔离、迟到帧、连续超时、半帧弃连接、背压、取消。
- [ ] 改写 `internal/core/bus/call_internal_test.go`：未知响应帧丢弃，替换旧上限用例。
- [ ] 适配 `internal/core/bus/bus_test.go` 构造参数。
- 验证：`go test ./internal/core/bus/... -race -count=1`

## T7 SSE 事件接入

- [ ] 改写 `internal/core/httpapi/sse.go`：双事件源、`Last-Event-ID`、回放、gap/overflow `resync`、插件事件 `id:`、`shutdown` 透传。
- [ ] 修改 `internal/core/httpapi/server.go`：`Options.PluginEvents`、`Server.pluginEvents`、`New` 装配。
- 验证：`go build ./internal/core/httpapi/`

## T8 SSE 测试

- [ ] 新增 `internal/core/httpapi/sse_test.go`：插件事件 id、Last-Event-ID 回放、gap resync、任务事件共存、shutdown。
- 验证：`go test ./internal/core/httpapi/ -run 'TestSSE|TestEvents' -race -count=1`

## T9 装配与关闭

- [ ] `cmd/kored/serve_boot.go` 注入 `PluginEvents: svc.bus.Events()`。
- [ ] `cmd/kored/serve_shutdown.go` 在 `shutdownHTTP` 前 `svc.bus.PublishShutdown("kernel shutdown")`。
- 验证：`go build ./cmd/kored/`

## T10 全量验证

- [ ] `gofmt -l internal/core/bus internal/core/httpapi cmd/kored`（输出为空）
- [ ] `go test ./internal/core/bus/... -race -count=1`
- [ ] `go test ./internal/core/httpapi/... -race -count=1`
- [ ] `go test ./... -count=1`
- [ ] 记录改动文件与测试证据，报告剩余风险；未获明确要求不 commit/push。

## 完成后报告

- 改动文件清单
- 命令与结果（race / 全量）
- 与规格的偏差（如有）
- 剩余风险：半帧判定边界、订阅者溢出后的 resync 时机、supervisor `sendShutdown` 与 bus 写锁不共享（既有问题，不在 P1 处理）
