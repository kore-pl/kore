package bus

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"testing"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// waitUntil 轮询等待条件成立，避免用固定 sleep 赌调度。
func waitUntil(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if condition() {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatalf("2s 内未等到条件：%s", what)
}

// TestLimiterQueueAndReject 断言每插件并发闸门：1 在途 + 1 等待时，第三个请求立即限流。
func TestLimiterQueueAndReject(t *testing.T) {
	limiter := newPluginLimiter(1, 1)
	ctx := context.Background()
	if err := limiter.acquire(ctx); err != nil {
		t.Fatalf("首个占位应成功：%v", err)
	}
	acquired := make(chan error, 1)
	go func() { acquired <- limiter.acquire(ctx) }()
	waitUntil(t, "等待队列出现 1 个", func() bool {
		limiter.mu.Lock()
		defer limiter.mu.Unlock()
		return limiter.waiting == 1
	})
	var protocolErr *pluginapi.Error
	if err := limiter.acquire(ctx); !errors.As(err, &protocolErr) || protocolErr.Code != pluginapi.E_RATELIMIT {
		t.Fatalf("队列满应返回 E_RATELIMIT，实际 %v", err)
	}
	limiter.release()
	if err := <-acquired; err != nil {
		t.Fatalf("释放后等待者应获得槽位：%v", err)
	}
	limiter.release()
	limiter.mu.Lock()
	defer limiter.mu.Unlock()
	if limiter.inflight != 0 || limiter.waiting != 0 {
		t.Fatalf("全部释放后计数应归零，实际 inflight=%d waiting=%d", limiter.inflight, limiter.waiting)
	}
}

// TestLimiterCancelDoesNotLeakSlot 断言等待者取消后不占槽位，后续请求仍可执行。
func TestLimiterCancelDoesNotLeakSlot(t *testing.T) {
	limiter := newPluginLimiter(1, 1)
	if err := limiter.acquire(context.Background()); err != nil {
		t.Fatalf("首个占位应成功：%v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	acquired := make(chan error, 1)
	go func() { acquired <- limiter.acquire(ctx) }()
	waitUntil(t, "等待队列出现 1 个", func() bool {
		limiter.mu.Lock()
		defer limiter.mu.Unlock()
		return limiter.waiting == 1
	})
	cancel()
	if err := <-acquired; !errors.Is(err, context.Canceled) {
		t.Fatalf("取消应返回 context.Canceled，实际 %v", err)
	}
	limiter.release()
	if err := limiter.acquire(context.Background()); err != nil {
		t.Fatalf("取消后槽位不应泄漏，实际 %v", err)
	}
	limiter.release()
}

// fixedProvider 是内部测试用的最小 Provider：始终返回同一个连接。
type fixedProvider struct{ conn net.Conn }

// Ensure 实现 Provider。
func (p fixedProvider) Ensure(context.Context, string) (net.Conn, error) { return p.conn, nil }

// readPipeRequest 从 net.Pipe 读一帧请求。
func readPipeRequest(conn net.Conn) (*pluginapi.Request, error) {
	payload, err := pluginapi.ReadFrame(conn, pluginapi.MaxFrameSize)
	if err != nil {
		return nil, err
	}
	envelope, err := pluginapi.DecodeFrame(payload)
	if err != nil {
		return nil, err
	}
	request, ok := envelope.(*pluginapi.Request)
	if !ok {
		return nil, errUnexpectedEnvelope(envelope)
	}
	return request, nil
}

// writePipeReply 回写成功响应。
func writePipeReply(conn net.Conn, request *pluginapi.Request, result string) error {
	return pluginapi.WriteJSON(conn, &pluginapi.Response{
		Type:   pluginapi.TypeResponse,
		ID:     request.ID,
		ReqID:  request.ReqID,
		Result: json.RawMessage(result),
	})
}

// errUnexpectedEnvelope 生成统一的测试错误。
func errUnexpectedEnvelope(envelope any) error {
	return errors.New("首帧不是 request，实际 " + typeName(envelope))
}

// typeName 返回信封类型名（仅测试使用）。
func typeName(value any) string {
	switch value.(type) {
	case *pluginapi.Response:
		return "response"
	case *pluginapi.Event:
		return "event"
	case *pluginapi.Ping:
		return "ping"
	case *pluginapi.Pong:
		return "pong"
	default:
		return "unknown"
	}
}

// TestBackpressureAcrossCalls 断言真实 Call 路径上的背压：
// 1 个在途 + 1 个排队时第三个调用返回 E_RATELIMIT，前两个最终都成功。
func TestBackpressureAcrossCalls(t *testing.T) {
	client, plugin := net.Pipe()
	t.Cleanup(func() {
		_ = client.Close()
		_ = plugin.Close()
	})
	instance, err := New(fixedProvider{conn: client}, Options{
		CallTimeout: 2 * time.Second, MaxInflight: 1, MaxWaiting: 1,
	})
	if err != nil {
		t.Fatalf("构造 bus 失败：%v", err)
	}

	firstSeen := make(chan struct{})
	release := make(chan struct{})
	scriptDone := make(chan error, 1)
	go func() {
		first, err := readPipeRequest(plugin)
		if err != nil {
			scriptDone <- err
			return
		}
		close(firstSeen)
		<-release
		if err := writePipeReply(plugin, first, `{"ok":1}`); err != nil {
			scriptDone <- err
			return
		}
		second, err := readPipeRequest(plugin)
		if err != nil {
			scriptDone <- err
			return
		}
		scriptDone <- writePipeReply(plugin, second, `{"ok":2}`)
	}()

	firstResult := make(chan error, 1)
	go func() {
		_, callErr := instance.Call(context.Background(), "echo", "echo.one", nil, "r-1")
		firstResult <- callErr
	}()
	<-firstSeen

	secondResult := make(chan error, 1)
	go func() {
		_, callErr := instance.Call(context.Background(), "echo", "echo.two", nil, "r-2")
		secondResult <- callErr
	}()
	waitUntil(t, "第二个调用进入等待队列", func() bool {
		limiter := instance.limiter("echo")
		limiter.mu.Lock()
		defer limiter.mu.Unlock()
		return limiter.waiting == 1
	})

	var protocolErr *pluginapi.Error
	if _, callErr := instance.Call(context.Background(), "echo", "echo.three", nil, "r-3"); !errors.As(callErr, &protocolErr) || protocolErr.Code != pluginapi.E_RATELIMIT {
		t.Fatalf("第三个调用应返回 E_RATELIMIT，实际 %v", callErr)
	}
	close(release)
	if err := <-firstResult; err != nil {
		t.Fatalf("第一个调用应成功：%v", err)
	}
	if err := <-secondResult; err != nil {
		t.Fatalf("第二个调用应成功：%v", err)
	}
	if err := <-scriptDone; err != nil {
		t.Fatalf("插件脚本失败：%v", err)
	}
}
