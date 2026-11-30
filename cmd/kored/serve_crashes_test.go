package main

import (
	"os"
	"testing"
	"time"

	"github.com/pengtang1024/kore/internal/core/supervisor"
)

// TestRuntimeCrashes 覆盖装配层填充 helper 的两条边界：
//   - 无运行视图（未登记 supervisor 实例）时恒为 0，不臆造历史崩溃；
//   - 有运行视图时原样透传 supervisor.View.Crashes，并随视图变化。
func TestRuntimeCrashes(t *testing.T) {
	cases := []struct {
		name string
		view supervisor.View
		ok   bool
		want int
	}{
		{name: "无运行视图-零值", view: supervisor.View{}, ok: false, want: 0},
		{name: "无运行视图-非零view也不透传", view: supervisor.View{Crashes: 2}, ok: false, want: 0},
		{name: "有运行视图-崩溃1次", view: supervisor.View{Crashes: 1}, ok: true, want: 1},
		{name: "有运行视图-崩溃3次", view: supervisor.View{Crashes: 3}, ok: true, want: 3},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := runtimeCrashes(tc.view, tc.ok); got != tc.want {
				t.Fatalf("runtimeCrashes(%+v, ok=%v) = %d，期望 %d", tc.view, tc.ok, got, tc.want)
			}
		})
	}
}

// TestPluginCrashesFilledFromRuntimeView 是装配层端到端断言：真实 supervisor 进程
// 被 kill -9 后，GET /api/v1/plugins 的 crashes 由 daemon.status() 从 View.Crashes 填入，
// 且自动重试成功后不清零（与 restarts 的「合并水位」分开；restarts 语义本卡未改）。
func TestPluginCrashesFilledFromRuntimeView(t *testing.T) {
	h := newHarness(t, pluginSpec{ID: "echo", Lifecycle: "resident"})
	status := decodeStatus(t, enable(t, h, "echo"))
	if status.Crashes != 0 {
		t.Fatalf("刚就绪的插件 crashes 应为 0，实际 %d", status.Crashes)
	}
	if status.PID == 0 {
		t.Fatalf("enable 后应有 pid，实际 %+v", status)
	}

	process, err := os.FindProcess(status.PID)
	if err != nil {
		t.Fatalf("定位插件进程失败: %v", err)
	}
	if err := process.Kill(); err != nil {
		t.Fatalf("kill -9 插件失败: %v", err)
	}
	_ = process.Release()

	crashed := h.waitState("echo", 3*time.Second, "failed")
	if crashed.Crashes < 1 {
		t.Fatalf("kill -9 后 crashes 应 ≥1（来自 supervisor.View.Crashes），实际 %+v", crashed)
	}

	// supervisor 自动重试成功后，View.Crashes 不因成功重启清零；装配层应继续透传。
	ready := h.waitState("echo", 5*time.Second, "ready")
	if ready.Crashes != crashed.Crashes {
		t.Fatalf("重试成功不应清零 crashes：崩溃时 %d，就绪后 %d", crashed.Crashes, ready.Crashes)
	}
}
