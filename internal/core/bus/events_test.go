package bus_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/pengtang1024/kore/internal/core/bus"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// nextHubEvent 等一条实时事件；超时即失败。
func nextHubEvent(t *testing.T, ch <-chan bus.Event) bus.Event {
	t.Helper()
	select {
	case event := <-ch:
		return event
	case <-time.After(2 * time.Second):
		t.Fatalf("2s 内未收到事件")
		return bus.Event{}
	}
}

// publish 构造并发布一条事件。
func publish(hub *bus.EventHub, plugin, name string, seq uint64) {
	hub.Publish(plugin, &pluginapi.Event{
		Event: name, Seq: seq, TS: "2026-12-03T00:00:00Z",
		Data: json.RawMessage(`{"ok":true}`),
	})
}

// TestEventPublishAssignsMonotonicIDsAndReplays 断言 id 单调，且 Last-Event-ID 之后可回放。
func TestEventPublishAssignsMonotonicIDsAndReplays(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 8, SubscriberBuffer: 8})
	live := hub.Subscribe(0)
	defer live.Cancel()
	for i := 1; i <= 3; i++ {
		publish(hub, "echo", "plugin.log", uint64(i))
		event := nextHubEvent(t, live.C)
		if event.ID != uint64(i) {
			t.Fatalf("第 %d 条事件 id 应为 %d，实际 %d", i, i, event.ID)
		}
		if event.Plugin != "echo" || event.Event != "plugin.log" || event.Seq != uint64(i) {
			t.Fatalf("事件字段未透传：%+v", event)
		}
	}

	replay := hub.Subscribe(1)
	defer replay.Cancel()
	if replay.Gap {
		t.Fatalf("缓冲仍完整时不应判缺口")
	}
	if len(replay.Replay) != 2 || replay.Replay[0].ID != 2 || replay.Replay[1].ID != 3 {
		t.Fatalf("应回放 id 2..3，实际 %+v", replay.Replay)
	}
	if replay.Oldest != 1 || replay.Latest != 3 {
		t.Fatalf("oldest/latest 应为 1/3，实际 %d/%d", replay.Oldest, replay.Latest)
	}

	latest := hub.Subscribe(3)
	defer latest.Cancel()
	if latest.Gap || len(latest.Replay) != 0 {
		t.Fatalf("Last-Event-ID 已是最新时不应回放，实际 gap=%v replay=%+v", latest.Gap, latest.Replay)
	}
}

// TestEventHubGap 断言环形缓冲覆盖后给出缺口，且边界值仍可完整回放。
func TestEventHubGap(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 3, SubscriberBuffer: 2})
	for i := 1; i <= 5; i++ {
		publish(hub, "echo", "plugin.log", uint64(i))
	}

	gap := hub.Subscribe(1)
	defer gap.Cancel()
	if !gap.Gap || gap.GapFrom != 1 || gap.Oldest != 3 || gap.Latest != 5 {
		t.Fatalf("应判缺口（from=1 oldest=3 latest=5），实际 %+v", gap)
	}
	if len(gap.Replay) != 0 {
		t.Fatalf("缺口时不应回放，实际 %+v", gap.Replay)
	}

	boundary := hub.Subscribe(2)
	defer boundary.Cancel()
	if boundary.Gap {
		t.Fatalf("Last-Event-ID=2 恰好接上 oldest=3，不应判缺口")
	}
	if len(boundary.Replay) != 3 {
		t.Fatalf("应回放 id 3..5，实际 %+v", boundary.Replay)
	}
}

// TestEventSubscriberOverflow 断言订阅者通道满时丢事件且置 overflow，发布不阻塞。
func TestEventSubscriberOverflow(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 8, SubscriberBuffer: 1})
	sub := hub.Subscribe(0)
	defer sub.Cancel()
	for i := 1; i <= 3; i++ {
		publish(hub, "echo", "plugin.log", uint64(i))
	}
	if !sub.TakeOverflow() {
		t.Fatalf("通道满后应置 overflow")
	}
	if sub.TakeOverflow() {
		t.Fatalf("TakeOverflow 应清除标记")
	}
	if event := nextHubEvent(t, sub.C); event.ID != 1 {
		t.Fatalf("缓冲里应保留第一条事件，实际 id=%d", event.ID)
	}
}

// TestEventHubPublishShutdown 断言内核关闭事件可被订阅者收到。
func TestEventHubPublishShutdown(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 8, SubscriberBuffer: 4})
	sub := hub.Subscribe(0)
	defer sub.Cancel()
	hub.PublishShutdown("kernel shutdown")
	event := nextHubEvent(t, sub.C)
	if event.Event != "shutdown" {
		t.Fatalf("应发布 shutdown 事件，实际 %q", event.Event)
	}
	if event.Plugin != "" {
		t.Fatalf("内核事件不应带插件 id，实际 %q", event.Plugin)
	}
	var data map[string]string
	if err := json.Unmarshal(event.Data, &data); err != nil || data["reason"] != "kernel shutdown" {
		t.Fatalf("shutdown data 应含 reason，实际 %s（err=%v）", event.Data, err)
	}
}

// TestEventHubCancelClosesChannel 断言退订会关闭实时通道。
func TestEventHubCancelClosesChannel(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 4, SubscriberBuffer: 1})
	sub := hub.Subscribe(0)
	sub.Cancel()
	select {
	case _, open := <-sub.C:
		if open {
			t.Fatalf("退订后通道应关闭")
		}
	case <-time.After(time.Second):
		t.Fatalf("退订后通道未关闭")
	}
}

// TestEventHubRejectsInvalidEventName 断言事件名进入 SSE 前被校验，拒绝换行注入。
func TestEventHubRejectsInvalidEventName(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 4, SubscriberBuffer: 1})
	sub := hub.Subscribe(0)
	defer sub.Cancel()
	hub.Publish("echo", &pluginapi.Event{Event: "bad\nname"})
	hub.Publish("echo", nil)
	select {
	case event := <-sub.C:
		t.Fatalf("非法事件名不应发布，实际收到 %+v", event)
	case <-time.After(50 * time.Millisecond):
	}
	fresh := hub.Subscribe(0)
	defer fresh.Cancel()
	if fresh.Latest != 0 {
		t.Fatalf("非法事件不应占用 id，实际 latest=%d", fresh.Latest)
	}
}
