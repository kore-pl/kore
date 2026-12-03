package bus

import (
	"encoding/json"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// Event 是插件 kore.event 与内核生命周期事件在进程内的统一表示。
//
// ID 是进程内单调递增的事件序号（从 1 开始），只用于 SSE 断线补发；
// 它不是协议字段，跨内核重启会归零。
type Event struct {
	// ID 是进程内单调事件 id（SSE 的 id: 字段）。
	ID uint64 `json:"id"`
	// Plugin 是事件来源插件 id；内核自身事件（如 shutdown）为空。
	Plugin string `json:"plugin,omitempty"`
	// Event 是事件名（如 plugin.log / shutdown）。
	Event string `json:"event"`
	// Seq 是插件连接内的序号，原样透传。
	Seq uint64 `json:"seq,omitempty"`
	// TS 是事件发生时间（RFC3339 字符串），原样透传。
	TS string `json:"ts,omitempty"`
	// Data 是事件负载，原样透传。
	Data json.RawMessage `json:"data,omitempty"`
}

// Subscription 是一次 SSE 订阅的结果：可选的补发快照 + 实时通道。
//
// Replay 与 C 在同一把锁内产生，因此不会出现「快照之后、注册之前」的事件丢失；
// 订阅者消费慢导致通道满时，事件被丢弃并置 overflow，调用路径不等待。
type Subscription struct {
	// Replay 是 Last-Event-ID 之后仍在环形缓冲内的事件快照（按 id 升序）。
	Replay []Event
	// Gap 为 true 表示请求的 Last-Event-ID 已不在缓冲内，无法补齐。
	Gap bool
	// GapFrom 是请求的 Last-Event-ID（Gap 时用于 resync 说明）。
	GapFrom uint64
	// Oldest 是当前环形缓冲最旧的事件 id；缓冲为空时为 0。
	Oldest uint64
	// Latest 是订阅时刻的最新事件 id；无事件时为 0。
	Latest uint64
	// C 是实时事件通道；Cancel 后关闭。
	C <-chan Event

	overflow   *atomic.Bool
	cancel     func()
	cancelOnce sync.Once
}

// Cancel 退订并关闭实时通道；可重复调用。
func (s *Subscription) Cancel() {
	if s == nil || s.cancel == nil {
		return
	}
	s.cancel()
}

// TakeOverflow 读取并清除「订阅者通道满」标记。
//
// SSE 层在标记为 true 时先发一条 resync，让客户端知道中间有事件缺口。
func (s *Subscription) TakeOverflow() bool {
	if s == nil || s.overflow == nil {
		return false
	}
	return s.overflow.Swap(false)
}

// EventHubOptions 是事件中心容量配置；零值走默认（256 条 / 64 条）。
type EventHubOptions struct {
	// RingSize 是环形缓冲条数，只服务断线补发。
	RingSize int
	// SubscriberBuffer 是单个订阅者的实时通道容量。
	SubscriberBuffer int
}

// EventHub 是进程内事件扇出中心。
//
// 纯内存、无后台 goroutine、无 ticker：插件 reader 写入，SSE handler 订阅读取。
// 它不是消息队列，不持久化、不保证跨重启重放。
type EventHub struct {
	mu        sync.Mutex
	ring      []Event
	capacity  int
	subBuffer int
	latest    uint64
	subs      map[*subscriber]struct{}
}

// subscriber 是单个订阅者的内部状态。
type subscriber struct {
	ch       chan Event
	overflow atomic.Bool
}

// NewEventHub 构造事件中心；容量非正数时使用默认值。
func NewEventHub(opts EventHubOptions) *EventHub {
	if opts.RingSize <= 0 {
		opts.RingSize = defaultEventRing
	}
	if opts.SubscriberBuffer <= 0 {
		opts.SubscriberBuffer = defaultSubscriberBuffer
	}
	return &EventHub{
		ring:      make([]Event, 0, opts.RingSize),
		capacity:  opts.RingSize,
		subBuffer: opts.SubscriberBuffer,
		subs:      make(map[*subscriber]struct{}),
	}
}

// Publish 追加一条事件并扇出给所有订阅者。
//
// 空事件名或 nil 事件直接忽略：事件名会进入 SSE 的 event: 行，必须在边界上
// 拒绝换行等非法字符，避免协议注入。扇出是非阻塞的：通道满的订阅者丢事件。
func (h *EventHub) Publish(plugin string, ev *pluginapi.Event) {
	if h == nil || ev == nil || !validEventName(ev.Event) {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.latest++
	event := Event{
		ID: h.latest, Plugin: plugin, Event: ev.Event,
		Seq: ev.Seq, TS: ev.TS, Data: ev.Data,
	}
	if len(h.ring) < h.capacity {
		h.ring = append(h.ring, event)
	} else {
		copy(h.ring, h.ring[1:])
		h.ring[len(h.ring)-1] = event
	}
	for sub := range h.subs {
		select {
		case sub.ch <- event:
		default:
			sub.overflow.Store(true)
		}
	}
}

// PublishShutdown 发布内核关闭事件；只广播，不做任何阻塞等待。
func (h *EventHub) PublishShutdown(reason string) {
	data, err := json.Marshal(map[string]string{"reason": reason})
	if err != nil {
		data = json.RawMessage(`{}`)
	}
	h.Publish("", &pluginapi.Event{
		Event: "shutdown",
		TS:    time.Now().UTC().Format(time.RFC3339),
		Data:  data,
	})
}

// Subscribe 注册订阅者并返回补发快照。
//
// lastID 为 0（未带 Last-Event-ID）表示只要实时事件；lastID 已不在缓冲内时
// 返回 Gap，调用方应发 resync 而不是静默丢历史。快照与注册在同一锁内完成，
// 因此实时事件与 Replay 既不重叠也不空洞。
func (h *EventHub) Subscribe(lastID uint64) *Subscription {
	sub := &subscriber{ch: make(chan Event, h.subBuffer)}
	h.mu.Lock()
	h.subs[sub] = struct{}{}
	result := &Subscription{
		Latest:   h.latest,
		C:        sub.ch,
		overflow: &sub.overflow,
	}
	if len(h.ring) > 0 {
		result.Oldest = h.ring[0].ID
	}
	if lastID > 0 && lastID < h.latest && len(h.ring) > 0 {
		oldest := h.ring[0].ID
		if lastID+1 < oldest {
			result.Gap = true
			result.GapFrom = lastID
		} else {
			for _, event := range h.ring {
				if event.ID > lastID {
					result.Replay = append(result.Replay, event)
				}
			}
		}
	}
	h.mu.Unlock()

	result.cancel = func() {
		result.cancelOnce.Do(func() {
			h.mu.Lock()
			if _, ok := h.subs[sub]; ok {
				delete(h.subs, sub)
				close(sub.ch)
			}
			h.mu.Unlock()
		})
	}
	return result
}

// validEventName 校验 SSE 事件名：只允许字母、数字、下划线、点与连字符。
//
// 事件名直接写进 `event: <name>` 行，含换行会破坏 SSE 帧结构，必须在入口拒绝。
func validEventName(name string) bool {
	if name == "" {
		return false
	}
	for _, r := range name {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
		case r == '_', r == '-', r == '.':
		default:
			return false
		}
	}
	return true
}
