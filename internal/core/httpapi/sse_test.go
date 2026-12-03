package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pengtang1024/kore/internal/core/bus"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// sseRecord 是一条解析后的 SSE 记录。
type sseRecord struct {
	id    string
	event string
	data  string
}

// newSSEHandler 只挂载 /events 的 SSE 端点，避免测试受鉴权中间件影响。
func newSSEHandler(t *testing.T, tasks *TaskEvents, hub *bus.EventHub) *httptest.Server {
	t.Helper()
	server := &Server{taskEvents: tasks, pluginEvents: hub}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /events", server.handleEvents)
	ts := httptest.NewServer(mux)
	t.Cleanup(ts.Close)
	return ts
}

// openSSE 建立一条 SSE 连接；lastID 非空时带 Last-Event-ID。
func openSSE(t *testing.T, url, lastID string) (*http.Response, *bufio.Reader, context.CancelFunc) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		cancel()
		t.Fatalf("构造 SSE 请求失败: %v", err)
	}
	if lastID != "" {
		request.Header.Set("Last-Event-ID", lastID)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		cancel()
		t.Fatalf("建立 SSE 连接失败: %v", err)
	}
	if response.StatusCode != http.StatusOK {
		cancel()
		_ = response.Body.Close()
		t.Fatalf("SSE 应返回 200，实际 %d", response.StatusCode)
	}
	return response, bufio.NewReader(response.Body), cancel
}

// nextSSE 读取下一条 SSE 记录；注释与空行跳过，2s 超时即失败。
func nextSSE(t *testing.T, reader *bufio.Reader) sseRecord {
	t.Helper()
	records := make(chan sseRecord, 1)
	failures := make(chan error, 1)
	go func() {
		var record sseRecord
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				failures <- err
				return
			}
			line = strings.TrimRight(line, "\r\n")
			if line == "" {
				if record.id != "" || record.event != "" || record.data != "" {
					records <- record
					return
				}
				continue
			}
			if strings.HasPrefix(line, ":") {
				continue
			}
			field, value, found := strings.Cut(line, ": ")
			if !found {
				field, value, _ = strings.Cut(line, ":")
			}
			switch field {
			case "id":
				record.id = value
			case "event":
				record.event = value
			case "data":
				record.data = value
			}
		}
	}()
	select {
	case record := <-records:
		return record
	case err := <-failures:
		t.Fatalf("读取 SSE 失败: %v", err)
	case <-time.After(2 * time.Second):
		t.Fatalf("2s 内未收到 SSE 事件")
	}
	return sseRecord{}
}

// TestSSEForwardsPluginEventsWithIDs 断言插件事件带 id 与事件名到达，data 保留来源字段。
func TestSSEForwardsPluginEventsWithIDs(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 8, SubscriberBuffer: 8})
	ts := newSSEHandler(t, nil, hub)
	response, reader, cancel := openSSE(t, ts.URL+"/events", "")
	defer cancel()
	defer func() { _ = response.Body.Close() }()

	hub.Publish("echo", &pluginapi.Event{
		Event: "plugin.log", Seq: 7, TS: "2026-12-03T00:00:00Z",
		Data: json.RawMessage(`{"msg":"hi"}`),
	})
	record := nextSSE(t, reader)
	if record.id != "1" || record.event != "plugin.log" {
		t.Fatalf("应为 id=1 / plugin.log，实际 id=%q event=%q", record.id, record.event)
	}
	var payload bus.Event
	if err := json.Unmarshal([]byte(record.data), &payload); err != nil {
		t.Fatalf("data 不是合法 JSON: %v", err)
	}
	if payload.Plugin != "echo" || payload.Seq != 7 || string(payload.Data) != `{"msg":"hi"}` {
		t.Fatalf("data 字段未透传：%+v", payload)
	}
}

// TestSSELastEventIDReplays 断言重连时按 Last-Event-ID 补齐缓冲内事件。
func TestSSELastEventIDReplays(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 8, SubscriberBuffer: 8})
	hub.Publish("echo", &pluginapi.Event{Event: "plugin.log", Seq: 1})
	hub.Publish("echo", &pluginapi.Event{Event: "plugin.log", Seq: 2})

	ts := newSSEHandler(t, nil, hub)
	response, reader, cancel := openSSE(t, ts.URL+"/events", "1")
	defer cancel()
	defer func() { _ = response.Body.Close() }()

	record := nextSSE(t, reader)
	if record.id != "2" || record.event != "plugin.log" {
		t.Fatalf("应从 id=2 补齐，实际 id=%q event=%q", record.id, record.event)
	}
}

// TestSSEGapSendsResync 断言 Last-Event-ID 已不在缓冲时先发 resync。
func TestSSEGapSendsResync(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 2, SubscriberBuffer: 4})
	for i := 1; i <= 4; i++ {
		hub.Publish("echo", &pluginapi.Event{Event: "plugin.log", Seq: uint64(i)})
	}
	ts := newSSEHandler(t, nil, hub)
	response, reader, cancel := openSSE(t, ts.URL+"/events", "1")
	defer cancel()
	defer func() { _ = response.Body.Close() }()

	record := nextSSE(t, reader)
	if record.event != "resync" || record.id != "" {
		t.Fatalf("应收到无 id 的 resync，实际 id=%q event=%q", record.id, record.event)
	}
	var payload resyncPayload
	if err := json.Unmarshal([]byte(record.data), &payload); err != nil {
		t.Fatalf("resync data 不是合法 JSON: %v", err)
	}
	if payload.Reason != "gap" || payload.LastEventID != 1 || payload.OldestID != 3 || payload.LatestID != 4 {
		t.Fatalf("resync 缺口信息不正确：%+v", payload)
	}
}

// TestSSETaskEventsCoexist 断言任务事件与插件事件共享同一 SSE 连接且格式互不影响。
func TestSSETaskEventsCoexist(t *testing.T) {
	tasks := NewTaskEvents()
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 8, SubscriberBuffer: 8})
	ts := newSSEHandler(t, tasks, hub)
	response, reader, cancel := openSSE(t, ts.URL+"/events", "")
	defer cancel()
	defer func() { _ = response.Body.Close() }()

	tasks.PublishProgress("echo", "1.0.0", "download", 10, "正在下载…")
	record := nextSSE(t, reader)
	if record.id != "" || record.event != "task.progress" {
		t.Fatalf("任务事件应无 id，实际 id=%q event=%q", record.id, record.event)
	}
	if !strings.Contains(record.data, `"task_id":"echo@1.0.0"`) {
		t.Fatalf("任务事件 data 应含 task_id，实际 %s", record.data)
	}

	hub.Publish("echo", &pluginapi.Event{Event: "plugin.log", Seq: 3})
	pluginRecord := nextSSE(t, reader)
	if pluginRecord.id != "1" || pluginRecord.event != "plugin.log" {
		t.Fatalf("插件事件应带 id，实际 id=%q event=%q", pluginRecord.id, pluginRecord.event)
	}
}

// TestSSEShutdownEvent 断言内核关闭事件通过 SSE 送达。
func TestSSEShutdownEvent(t *testing.T) {
	hub := bus.NewEventHub(bus.EventHubOptions{RingSize: 8, SubscriberBuffer: 4})
	ts := newSSEHandler(t, nil, hub)
	response, reader, cancel := openSSE(t, ts.URL+"/events", "")
	defer cancel()
	defer func() { _ = response.Body.Close() }()

	hub.PublishShutdown("kernel shutdown")
	record := nextSSE(t, reader)
	if record.event != "shutdown" || record.id != "1" {
		t.Fatalf("应为 id=1 / shutdown，实际 id=%q event=%q", record.id, record.event)
	}
	if !strings.Contains(record.data, `"reason":"kernel shutdown"`) {
		t.Fatalf("shutdown data 应含 reason，实际 %s", record.data)
	}
}
