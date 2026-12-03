// Package bus 负责插件帧转发：请求-响应关联、req_id 透传、请求级超时、
// 每插件并发背压与插件事件扇出。
//
// 薄壳边界：本包只搬运帧与调度并发，不做业务路由、不持久化消息、不自动重试业务失败。
// 帧编解码复用 pkg/pluginapi（4 字节大端长度 + JSON 载荷，单帧上限 8 MiB）。
//
// 连接模型：每插件每代 1 条 UDS 长连接。写侧每连接一把写锁保证帧不交错；
// 读侧每连接一个 reader goroutine，把 Response 分发给 pending[requestID]，
// 把 Event 交给 EventHub，Ping 就地回 Pong。超时是请求级的，不改共享连接 deadline。
package bus

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net"
	"sync"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

const (
	// defaultCallTimeout 是未显式指定时的单次调用上限（协议默认 15s）。
	defaultCallTimeout = 15 * time.Second
	// defaultMaxInflight 是每插件同时执行的调用上限。
	defaultMaxInflight = 64
	// defaultMaxWaiting 是每插件等待队列上限，超过即 E_RATELIMIT。
	defaultMaxWaiting = 256
	// defaultEventRing 是事件环形缓冲条数，只服务 SSE 断线补发。
	defaultEventRing = 256
	// defaultSubscriberBuffer 是单个 SSE 订阅者的实时事件缓冲。
	defaultSubscriberBuffer = 64
)

// Provider 是 bus 对插件运行时的最小依赖（supervisor.Manager 实现）。
type Provider interface {
	// Ensure 确保插件就绪并返回主壳持有的 UDS 连接；
	// 未安装/未 enable 返回 E_NOTFOUND，冷启动排队满返回 E_RATELIMIT。
	Ensure(ctx context.Context, id string) (net.Conn, error)
}

// Options 是 Bus 的构造参数；零值全部走默认。
type Options struct {
	// CallTimeout 是单次调用超时，默认 15s（会被 ctx 截止时间收紧）。
	CallTimeout time.Duration
	// Logger 可空，默认 slog.Default()。
	Logger *slog.Logger
	// MaxInflight 是每插件并发调用上限，默认 64。
	MaxInflight int
	// MaxWaiting 是每插件等待队列上限，默认 256；超限返回 E_RATELIMIT。
	MaxWaiting int
	// EventRing 是事件环形缓冲条数，默认 256。
	EventRing int
	// SubscriberBuffer 是单个 SSE 订阅者的实时事件缓冲，默认 64。
	SubscriberBuffer int
}

// Reply 是一次调用的结果；ReqID 是插件回显的跨进程追踪标识，调用方据此核对透传。
type Reply struct {
	// ReqID 响应回显的 req_id，必须与请求一致。
	ReqID string
	// Result 成功结果的 JSON 值。
	Result json.RawMessage
}

// Bus 把内部调用转成协议帧并等待响应；并发安全。
type Bus struct {
	provider Provider
	opts     Options
	logger   *slog.Logger

	// mu 保护 states 与 limiters；锁内不做 IO。
	mu       sync.Mutex
	states   map[net.Conn]*connState
	limiters map[string]*pluginLimiter

	hub *EventHub
}

// New 构造 Bus；Provider 为空返回错误（装配错误，不属于运行期降级）。
func New(provider Provider, opts Options) (*Bus, error) {
	if provider == nil {
		return nil, errf(pluginapi.E_INTERNAL, "bus 缺少 Provider")
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}
	if opts.CallTimeout <= 0 {
		opts.CallTimeout = defaultCallTimeout
	}
	if opts.MaxInflight <= 0 {
		opts.MaxInflight = defaultMaxInflight
	}
	if opts.MaxWaiting <= 0 {
		opts.MaxWaiting = defaultMaxWaiting
	}
	if opts.EventRing <= 0 {
		opts.EventRing = defaultEventRing
	}
	if opts.SubscriberBuffer <= 0 {
		opts.SubscriberBuffer = defaultSubscriberBuffer
	}
	return &Bus{
		provider: provider,
		opts:     opts,
		logger:   opts.Logger,
		states:   make(map[net.Conn]*connState),
		limiters: make(map[string]*pluginLimiter),
		hub: NewEventHub(EventHubOptions{
			RingSize:         opts.EventRing,
			SubscriberBuffer: opts.SubscriberBuffer,
		}),
	}, nil
}

// Events 返回插件事件中心；SSE 层据此订阅。
func (b *Bus) Events() *EventHub { return b.hub }

// PublishShutdown 发布内核关闭事件（SSE 客户端据此感知内核退出）。
func (b *Bus) PublishShutdown(reason string) { b.hub.PublishShutdown(reason) }

// stateFor 取该连接的状态机；首次使用时创建并启动唯一 reader goroutine。
func (b *Bus) stateFor(conn net.Conn, plugin string) *connState {
	b.mu.Lock()
	if state, ok := b.states[conn]; ok {
		b.mu.Unlock()
		return state
	}
	state := newConnState(b, conn, plugin)
	b.states[conn] = state
	b.mu.Unlock()
	go state.readLoop()
	return state
}

// dropState 在连接不可用时回收状态记录，避免 map 随插件重启增长。
func (b *Bus) dropState(state *connState) {
	b.mu.Lock()
	if b.states[state.conn] == state {
		delete(b.states, state.conn)
	}
	b.mu.Unlock()
}

// limiter 取该插件专用的并发限流器；插件 id 数量有界，不做淘汰。
func (b *Bus) limiter(plugin string) *pluginLimiter {
	b.mu.Lock()
	defer b.mu.Unlock()
	limiter, ok := b.limiters[plugin]
	if !ok {
		limiter = newPluginLimiter(b.opts.MaxInflight, b.opts.MaxWaiting)
		b.limiters[plugin] = limiter
	}
	return limiter
}

// timeout 计算本次调用超时：默认值，再被 ctx 截止时间收紧。
func (b *Bus) timeout(ctx context.Context) time.Duration {
	timeout := b.opts.CallTimeout
	if timeout <= 0 {
		timeout = defaultCallTimeout
	}
	if deadline, ok := ctx.Deadline(); ok {
		if remaining := time.Until(deadline); remaining > 0 && remaining < timeout {
			timeout = remaining
		}
	}
	return timeout
}

// errf 构造带协议错误码的统一错误体。
func errf(code, format string, args ...any) *pluginapi.Error {
	return &pluginapi.Error{Code: code, Message: fmt.Sprintf(format, args...)}
}
