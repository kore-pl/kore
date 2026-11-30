package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/pengtang1024/kore/internal/core/envprobe"
)

// crashBackend 模拟装配层从 supervisor.View 组装出的单插件视图。
//
// status 用指针持有：测试在两次请求之间改写 Crashes，等同于运行视图里崩溃计数
// 发生变化，用来断言 handler 每次请求都读取当前视图，而不是返回缓存常量。
type crashBackend struct{ status *PluginStatus }

func (b crashBackend) Plugins(context.Context) ([]PluginStatus, error) {
	return []PluginStatus{*b.status}, nil
}

func (b crashBackend) Plugin(_ context.Context, id string) (PluginStatus, bool, error) {
	if id != b.status.ID {
		return PluginStatus{}, false, nil
	}
	return *b.status, true, nil
}

func (b crashBackend) Enable(context.Context, string) error  { return nil }
func (b crashBackend) Disable(context.Context, string) error { return nil }
func (b crashBackend) Invoke(context.Context, string, string, json.RawMessage, string) (json.RawMessage, error) {
	return nil, nil
}
func (b crashBackend) Stats(context.Context) (SupervisorStats, error) { return SupervisorStats{}, nil }

func newCrashTestServer(status *PluginStatus) *Server {
	return New(Options{
		Version: "0.1.0-test",
		Report:  envprobe.Report{OS: "linux", Arch: "amd64"},
		Backend: crashBackend{status: status},
	}, nil)
}

// crashFields 用指针区分「字段缺失」与「字段为 0」：crashes 是纯追加字段，
// 0 也必须出现在 JSON 里（与 restarts 一致），前端才能稳定按数字渲染。
type crashFields struct {
	Restarts *int `json:"restarts"`
	Crashes  *int `json:"crashes"`
}

func decodeCrashFields(t *testing.T, raw json.RawMessage) crashFields {
	t.Helper()
	var got crashFields
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatalf("解码插件视图失败: %v（%s）", err, raw)
	}
	if got.Restarts == nil {
		t.Fatalf("restarts 字段缺失: %s", raw)
	}
	if got.Crashes == nil {
		t.Fatalf("crashes 字段缺失（应为只增不改的常驻字段）: %s", raw)
	}
	return got
}

// TestPluginCrashesFollowsRuntimeView 验证 GET /api/v1/plugins 与
// GET /api/v1/plugins/{id} 的 crashes 随运行视图变化，且 restarts 语义不受影响：
//
//  1. 初始视图 crashes=0 → 字段仍存在且为 0（JSON 契约，不是 omitempty）；
//  2. 视图崩溃 2 次 → 详情端点返回 2；
//  3. 视图崩溃 3 次 → 列表端点返回 3；
//  4. 全程 restarts=5 不变——两个计数分开，restarts 的「启动失败累计」语义未被改写。
func TestPluginCrashesFollowsRuntimeView(t *testing.T) {
	status := PluginStatus{
		ID: "echo", Name: "Echo 验证插件", Version: "0.1.1",
		Lifecycle: "resident", DepthLevel: "basic", State: "ready", Desired: "enabled",
		Enabled: true, Restarts: 5, Crashes: 0,
	}
	s := newCrashTestServer(&status)

	list := func() crashFields {
		t.Helper()
		rec := serve(t, s, http.MethodGet, "/api/v1/plugins")
		if rec.Code != http.StatusOK {
			t.Fatalf("列表状态码 = %d，期望 200：%s", rec.Code, rec.Body.String())
		}
		var body struct {
			Plugins []json.RawMessage `json:"plugins"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("解码列表失败: %v", err)
		}
		if len(body.Plugins) != 1 {
			t.Fatalf("列表长度 = %d，期望 1", len(body.Plugins))
		}
		return decodeCrashFields(t, body.Plugins[0])
	}
	detail := func() crashFields {
		t.Helper()
		rec := serve(t, s, http.MethodGet, "/api/v1/plugins/echo")
		if rec.Code != http.StatusOK {
			t.Fatalf("详情状态码 = %d，期望 200：%s", rec.Code, rec.Body.String())
		}
		return decodeCrashFields(t, rec.Body.Bytes())
	}

	if got := list(); *got.Crashes != 0 || *got.Restarts != 5 {
		t.Fatalf("初始列表 crashes/restarts = %d/%d，期望 0/5", *got.Crashes, *got.Restarts)
	}

	status.Crashes = 2
	if got := detail(); *got.Crashes != 2 || *got.Restarts != 5 {
		t.Fatalf("崩溃 2 次后详情 crashes/restarts = %d/%d，期望 2/5", *got.Crashes, *got.Restarts)
	}

	status.Crashes = 3
	if got := list(); *got.Crashes != 3 || *got.Restarts != 5 {
		t.Fatalf("崩溃 3 次后列表 crashes/restarts = %d/%d，期望 3/5", *got.Crashes, *got.Restarts)
	}
}
