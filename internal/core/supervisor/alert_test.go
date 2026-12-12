package supervisor_test

import (
	"context"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pengtang1024/kore/internal/core/supervisor"
)

// recordingAlertRecorder 记录 supervisor 发出的告警事件（不落库；落库 + 派发链路
// 由 cmd/kored 与 httpapi 的测试覆盖）。
type recordingAlertRecorder struct {
	mu     sync.Mutex
	events []supervisor.AlertEvent
}

func (r *recordingAlertRecorder) RecordAlert(_ context.Context, ev supervisor.AlertEvent) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.events = append(r.events, ev)
	return nil
}

func (r *recordingAlertRecorder) snapshot() []supervisor.AlertEvent {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]supervisor.AlertEvent, len(r.events))
	copy(out, r.events)
	return out
}

// countAlertTitle 统计同一稳定 title 的告警条数（重复发必被抓到）。
func countAlertTitle(events []supervisor.AlertEvent, fragment string) int {
	n := 0
	for _, ev := range events {
		if strings.Contains(ev.Title, fragment) {
			n++
		}
	}
	return n
}

// waitAlertTitle 等到出现含 fragment 的告警，失败时带上已收到的全部事件便于诊断。
func waitAlertTitle(t *testing.T, rec *recordingAlertRecorder, fragment string, timeout time.Duration) supervisor.AlertEvent {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		for _, ev := range rec.snapshot() {
			if strings.Contains(ev.Title, fragment) {
				return ev
			}
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("等待含 %q 的告警超时，实际事件：%+v", fragment, rec.snapshot())
	return supervisor.AlertEvent{}
}

// assertPluginAlert 校验告警字段与受控词表。
func assertPluginAlert(t *testing.T, ev supervisor.AlertEvent) {
	t.Helper()
	if ev.Severity != supervisor.AlertSeverityCritical ||
		ev.Source != supervisor.AlertSourcePlugin || ev.Plugin != "echo" {
		t.Fatalf("告警字段不符（期望 critical/plugin/echo）: %+v", ev)
	}
}

// TestCrashEmitsExactlyOneAlert 验证 ready 态进程意外退出 → 恰好一条 crash 告警，
// 不与退避重试出口重复（ADR-0077 §1.1 B）。
func TestCrashEmitsExactlyOneAlert(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	alerts := &recordingAlertRecorder{}
	root := t.TempDir()
	pidFile := filepath.Join(root, "plugin.pid")
	env := newTestEnv(t, "echo", map[string]string{"pid_file": pidFile}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
		o.AlertRecorder = alerts
	})
	ctx := context.Background()
	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("首次启动失败: %v", err)
	}
	killPlugin(t, readPID(t, pidFile))
	waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)

	ev := waitAlertTitle(t, alerts, "意外退出", 3*time.Second)
	assertPluginAlert(t, ev)
	if !strings.Contains(ev.Detail, "crashes=1") || !strings.Contains(ev.Detail, "err=") {
		t.Fatalf("crash 告警 detail 应含 crashes/err: %q", ev.Detail)
	}
	// 定时器未触发，不应有启动失败 / 耗尽告警。
	time.Sleep(80 * time.Millisecond)
	got := alerts.snapshot()
	if n := countAlertTitle(got, "意外退出"); n != 1 {
		t.Fatalf("crash 告警应恰好 1 条，实际 %d: %+v", n, got)
	}
	if n := countAlertTitle(got, "启动失败") + countAlertTitle(got, "已达上限"); n != 0 {
		t.Fatalf("未重试时不应有启动失败/耗尽告警，实际 %d: %+v", n, got)
	}
}

// TestStartFailedFromFailedEmitsExactlyOneAlert 验证 failed → failed 的每次启动失败
// 各发一条告警，不因同签名去重在 supervisor 侧丢事件（去重归持久层）。
func TestStartFailedFromFailedEmitsExactlyOneAlert(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	alerts := &recordingAlertRecorder{}
	root := t.TempDir()
	pidFile := filepath.Join(root, "plugin.pid")
	env := newTestEnv(t, "echo", map[string]string{"pid_file": pidFile}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
		o.AlertRecorder = alerts
	})
	ctx := context.Background()
	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("首次启动失败: %v", err)
	}
	writeFakeConfig(t, filepath.Join(env.root, "echo"), map[string]string{"pid_file": pidFile, "hello_bad": "1"})
	killPlugin(t, readPID(t, pidFile))
	waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)

	timer := clock.takeTimer(t)
	if timer.delay != time.Second {
		t.Fatalf("首次退避应为 1s，实际 %s", timer.delay)
	}
	timer.fire()
	waitAuditCount(t, rec, supervisor.AuditRestart, 1, 3*time.Second)

	ev := waitAlertTitle(t, alerts, "启动失败", 3*time.Second)
	assertPluginAlert(t, ev)
	if !strings.Contains(ev.Detail, "from=failed") || !strings.Contains(ev.Detail, "err=") {
		t.Fatalf("启动失败告警 detail 应含 from/err: %q", ev.Detail)
	}
	time.Sleep(80 * time.Millisecond)
	got := alerts.snapshot()
	if n := countAlertTitle(got, "启动失败"); n != 1 {
		t.Fatalf("一次失败重试应恰好 1 条启动失败告警，实际 %d: %+v", n, got)
	}
	if n := countAlertTitle(got, "已达上限"); n != 0 {
		t.Fatalf("首次重试失败不应发耗尽告警，实际 %d: %+v", n, got)
	}
}

// TestRetryExhaustedEmitsExactlyOneAlert 验证连续重试耗尽 → 恰好一条耗尽告警；
// 整条链上 crash / 启动失败 / 耗尽各按其事件数发一次，不重复、不漏。
func TestRetryExhaustedEmitsExactlyOneAlert(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	alerts := &recordingAlertRecorder{}
	root := t.TempDir()
	pidFile := filepath.Join(root, "plugin.pid")
	env := newTestEnv(t, "echo", map[string]string{"pid_file": pidFile}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
		o.AlertRecorder = alerts
	})
	ctx := context.Background()
	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("首次启动失败: %v", err)
	}
	writeFakeConfig(t, filepath.Join(env.root, "echo"), map[string]string{"pid_file": pidFile, "hello_bad": "1"})
	killPlugin(t, readPID(t, pidFile))
	waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)

	for i, want := range []time.Duration{time.Second, 2 * time.Second, 4 * time.Second} {
		timer := clock.takeTimer(t)
		if timer.delay != want {
			t.Fatalf("第 %d 次退避应为 %s，实际 %s", i+1, want, timer.delay)
		}
		timer.fire()
	}
	waitAuditCount(t, rec, supervisor.AuditRetryExhausted, 1, 3*time.Second)

	ev := waitAlertTitle(t, alerts, "已达上限", 3*time.Second)
	assertPluginAlert(t, ev)
	if !strings.Contains(ev.Detail, "attempts=3") ||
		!strings.Contains(ev.Detail, "next_delay=0s") || !strings.Contains(ev.Detail, "err=") {
		t.Fatalf("耗尽告警 detail 应含 attempts/next_delay/err: %q", ev.Detail)
	}
	time.Sleep(80 * time.Millisecond)
	got := alerts.snapshot()
	if n := countAlertTitle(got, "已达上限"); n != 1 {
		t.Fatalf("一次耗尽应恰好 1 条告警，实际 %d: %+v", n, got)
	}
	if n := countAlertTitle(got, "意外退出"); n != 1 {
		t.Fatalf("一次崩溃应恰好 1 条告警，实际 %d: %+v", n, got)
	}
	// 用完整稳定 title 作片段：耗尽告警「插件 echo 连续启动失败已达上限」不含
	// 「插件 echo 启动失败」，故只命中 3 条 start-failed，不与 exhausted 子串误匹配。
	if n := countAlertTitle(got, "插件 echo 启动失败"); n != 3 {
		t.Fatalf("三次失败重试应恰好 3 条告警，实际 %d: %+v", n, got)
	}
}

// TestNilAlertRecorderIsSilent 验证未注入 AlertRecorder 时真实事件路径照常工作、
// 静默跳过（与 Auditor nil 口径一致）。
func TestNilAlertRecorderIsSilent(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	root := t.TempDir()
	pidFile := filepath.Join(root, "plugin.pid")
	env := newTestEnv(t, "echo", map[string]string{"pid_file": pidFile}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
		// 刻意不注入 AlertRecorder。
	})
	ctx := context.Background()
	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("首次启动失败: %v", err)
	}
	killPlugin(t, readPID(t, pidFile))
	waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)
	// 无 panic / 无阻塞即通过；审计路径仍正常。
}
