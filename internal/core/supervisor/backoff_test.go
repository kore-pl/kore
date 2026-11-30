package supervisor_test

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pengtang1024/kore/internal/core/supervisor"
)

// fakeClock 是 supervisor.Clock 的测试实现：记录每次 NewTimer 的时长，由测试显式
// fire；不依赖真实睡眠，因此 1s / 2s / 4s 的退避序列与「不再调度」都能精确断言
// （ADR-0071 的可测试性要求）。
type fakeClock struct {
	mu      sync.Mutex
	pending []*fakeTimer
}

// fakeTimer 是一次待触发的退避定时器。
type fakeTimer struct {
	delay time.Duration
	ch    chan time.Time
}

// newFakeClock 构造空假时钟。
func newFakeClock() *fakeClock { return &fakeClock{} }

// NewTimer 实现 supervisor.Clock：只登记时长，不真实计时。
func (c *fakeClock) NewTimer(d time.Duration) supervisor.Timer {
	timer := &fakeTimer{delay: d, ch: make(chan time.Time, 1)}
	c.mu.Lock()
	c.pending = append(c.pending, timer)
	c.mu.Unlock()
	return timer
}

// C 实现 supervisor.Timer。
func (t *fakeTimer) C() <-chan time.Time { return t.ch }

// Stop 实现 supervisor.Timer；假定时器无需释放资源。
func (t *fakeTimer) Stop() bool { return true }

// fire 模拟到期：缓冲通道保证即使重试协程尚未就绪也不会阻塞测试。
func (t *fakeTimer) fire() { t.ch <- time.Now() }

// takeTimer 取出最早一个尚未消费的退避定时器；短轮询只用于测试同步。
func (c *fakeClock) takeTimer(t *testing.T) *fakeTimer {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		c.mu.Lock()
		if len(c.pending) > 0 {
			timer := c.pending[0]
			c.pending = c.pending[1:]
			c.mu.Unlock()
			return timer
		}
		c.mu.Unlock()
		time.Sleep(2 * time.Millisecond)
	}
	t.Fatalf("等待退避定时器超时（3s）")
	return nil
}

// pendingTimers 返回尚未被测试取走的定时器数量。
func (c *fakeClock) pendingTimers() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.pending)
}

// pendingDelays 返回尚未被测试取走的定时器时长（失败诊断用）。
func (c *fakeClock) pendingDelays() []time.Duration {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make([]time.Duration, 0, len(c.pending))
	for _, timer := range c.pending {
		out = append(out, timer.delay)
	}
	return out
}

// filterAudit 返回指定动作的审计事件（保持发生顺序）。
func filterAudit(events []supervisor.AuditEvent, action string) []supervisor.AuditEvent {
	out := make([]supervisor.AuditEvent, 0, len(events))
	for _, ev := range events {
		if ev.Action == action {
			out = append(out, ev)
		}
	}
	return out
}

// waitAuditCount 等到指定动作累计出现 want 条，返回第 want 条。
func waitAuditCount(t *testing.T, rec *recordingAuditor, action string, want int, timeout time.Duration) supervisor.AuditEvent {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if events := filterAudit(rec.snapshot(), action); len(events) >= want {
			return events[want-1]
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("等待审计事件 %s 第 %d 条超时（%s），实际事件：%+v", action, want, timeout, rec.snapshot())
	return supervisor.AuditEvent{}
}

// waitViewState 轮询等待插件进入指定状态（测试辅助，非生产 ticker）。
func waitViewState(t *testing.T, m *supervisor.Manager, id string, want supervisor.State, timeout time.Duration) supervisor.View {
	t.Helper()
	deadline := time.Now().Add(timeout)
	var last supervisor.View
	for time.Now().Before(deadline) {
		view, ok := m.Snapshot(id)
		if !ok {
			t.Fatalf("插件 %s 无运行态视图", id)
		}
		last = view
		if view.State == want {
			return view
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("插件 %s 未在 %s 内进入状态 %s，当前 %+v", id, timeout, want, last)
	return supervisor.View{}
}

// assertRetryFailure 断言失败重试事件的 detail 完整（task-81 P2-1）：
// from=failed、restarts=启动失败累计（含本次）、crashes=崩溃累计、err 非空。
// 单条失败事件必须能自证是第几次启动失败，而不是只剩一条 err。
func assertRetryFailure(t *testing.T, ev supervisor.AuditEvent, restarts, crashes int) {
	t.Helper()
	if ev.Result != supervisor.AuditResultError || ev.Subject != supervisor.AuditSubjectSystem {
		t.Fatalf("失败重试应为 system/error，实际 %+v", ev)
	}
	want := map[string]string{
		"from":     string(supervisor.StateFailed),
		"restarts": strconv.Itoa(restarts),
		"crashes":  strconv.Itoa(crashes),
	}
	for key, value := range want {
		if ev.Detail[key] != value {
			t.Fatalf("失败重试 detail[%s] 应为 %q，实际 %v", key, value, ev.Detail)
		}
	}
	if ev.Detail["err"] == "" {
		t.Fatalf("失败重试必须带 err detail，实际 %v", ev.Detail)
	}
}

// killPlugin 用 SIGKILL 制造一次崩溃（主动 Stop 之外的进程退出）。
func killPlugin(t *testing.T, pid int) {
	t.Helper()
	proc, err := os.FindProcess(pid)
	if err != nil {
		t.Fatalf("查找进程 %d 失败: %v", pid, err)
	}
	if err := proc.Kill(); err != nil {
		t.Fatalf("SIGKILL 进程 %d 失败: %v", pid, err)
	}
}

// TestCrashBackoffRetrySucceedsAndResets 覆盖 ADR-0071 的主路径：
// 崩溃 → 1s 退避 → 重试成功 → ready；成功启动清零计数后再次崩溃仍从 1s 起算。
func TestCrashBackoffRetrySucceedsAndResets(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	root := t.TempDir()
	pidFile := filepath.Join(root, "plugin.pid")
	env := newTestEnv(t, "echo", map[string]string{"pid_file": pidFile}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
	})
	ctx := context.Background()

	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("首次启动失败: %v", err)
	}
	first := readPID(t, pidFile)

	killPlugin(t, first)
	crash := waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)
	if crash.Detail["attempts"] != "1" || crash.Detail["next_delay"] != "1s" {
		t.Fatalf("崩溃审计 detail 应为 attempts=1 next_delay=1s，实际 %v", crash.Detail)
	}
	if crash.Detail["crashes"] != "1" {
		t.Fatalf("首次崩溃 detail.crashes 应为 1，实际 %v", crash.Detail)
	}
	waitViewState(t, env.manager, "echo", supervisor.StateFailed, time.Second)

	timer := clock.takeTimer(t)
	if timer.delay != time.Second {
		t.Fatalf("首次退避间隔应为 1s，实际 %s", timer.delay)
	}
	timer.fire()

	view := waitViewState(t, env.manager, "echo", supervisor.StateReady, 3*time.Second)
	if view.PID <= 0 || view.PID == first {
		t.Fatalf("重试应拉起新进程：%d → %d", first, view.PID)
	}
	if view.Restarts != 0 || view.Crashes != 1 {
		t.Fatalf("单击溃重拉成功后 View 应为 restarts=0/crashes=1，实际 %+v", view)
	}
	retry := waitAuditCount(t, rec, supervisor.AuditRestart, 1, 3*time.Second)
	if retry.Result != supervisor.AuditResultOK || retry.Subject != supervisor.AuditSubjectSystem {
		t.Fatalf("重试成功应记 system/ok 的 plugin.retry，实际 %+v", retry)
	}
	if retry.Detail["from"] != string(supervisor.StateFailed) ||
		retry.Detail["restarts"] != "0" || retry.Detail["crashes"] != "1" {
		t.Fatalf("成功重试 detail 应为 from=failed/restarts=0/crashes=1，实际 %v", retry.Detail)
	}

	// 成功启动清零：再次崩溃仍从 1s 起算（而不是 2s）；crashes 继续累计。
	second := readPID(t, pidFile)
	killPlugin(t, second)
	crash2 := waitAuditCount(t, rec, supervisor.AuditCrash, 2, 3*time.Second)
	if crash2.Detail["attempts"] != "1" || crash2.Detail["crashes"] != "2" {
		t.Fatalf("第二次崩溃 detail 应为 attempts=1/crashes=2，实际 %v", crash2.Detail)
	}
	secondTimer := clock.takeTimer(t)
	if secondTimer.delay != time.Second {
		t.Fatalf("成功启动后计数应清零，第二次崩溃退避仍为 1s，实际 %s", secondTimer.delay)
	}
	secondTimer.fire()
	final := waitViewState(t, env.manager, "echo", supervisor.StateReady, 3*time.Second)
	if final.PID == second {
		t.Fatalf("第二次重试应换新进程，仍为 %d", second)
	}
	if final.Restarts != 0 || final.Crashes != 2 {
		t.Fatalf("第二次重拉成功后 View 应为 restarts=0/crashes=2，实际 %+v", final)
	}
}

// TestCrashBackoffExhaustsAfterThreeFailures 覆盖耗尽路径：
// 崩溃后 3 次重试全部失败 → failed + 耗尽审计（attempts=3 / next_delay=0s）→
// 不再调度定时器、不再拉起；之后显式 Start 仍可重试并重新计数。
func TestCrashBackoffExhaustsAfterThreeFailures(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	var spawns atomic.Int32
	root := t.TempDir()
	pidFile := filepath.Join(root, "plugin.pid")
	env := newTestEnv(t, "echo", map[string]string{"pid_file": pidFile}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
		o.Command = func(name string) *exec.Cmd {
			spawns.Add(1)
			return exec.Command(name)
		}
	})
	ctx := context.Background()

	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("首次启动失败: %v", err)
	}
	stateDir := filepath.Join(env.root, "echo")
	// 后续每次拉起都发错 hello：秒级失败，3 次尝试不占用 2s 握手超时。
	writeFakeConfig(t, stateDir, map[string]string{"pid_file": pidFile, "hello_bad": "1"})
	killPlugin(t, readPID(t, pidFile))
	waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)

	delays := []time.Duration{time.Second, 2 * time.Second, 4 * time.Second}
	for i, want := range delays {
		timer := clock.takeTimer(t)
		if timer.delay != want {
			t.Fatalf("第 %d 次退避间隔应为 %s，实际 %s（其余待执行 %v）", i+1, want, timer.delay, clock.pendingDelays())
		}
		timer.fire()
		if i < len(delays)-1 {
			ev := waitAuditCount(t, rec, supervisor.AuditRestart, i+1, 3*time.Second)
			assertRetryFailure(t, ev, i+1, 1)
		}
	}

	exhausted := waitAuditCount(t, rec, supervisor.AuditRetryExhausted, 1, 3*time.Second)
	if exhausted.Result != supervisor.AuditResultError || exhausted.Subject != supervisor.AuditSubjectSystem {
		t.Fatalf("耗尽审计应为 system/error，实际 %+v", exhausted)
	}
	if exhausted.Detail["attempts"] != "3" || exhausted.Detail["next_delay"] != "0s" {
		t.Fatalf("耗尽审计 detail 应为 attempts=3 next_delay=0s，实际 %v", exhausted.Detail)
	}
	if exhausted.Detail["err"] == "" {
		t.Fatalf("耗尽审计必须带最后错误 err，实际 %v", exhausted.Detail)
	}
	// 第 3 次失败同样必须带 from/restarts/crashes/err（P2-1 覆盖失败分支）。
	assertRetryFailure(t, waitAuditCount(t, rec, supervisor.AuditRestart, 3, 3*time.Second), 3, 1)
	failedView := waitViewState(t, env.manager, "echo", supervisor.StateFailed, time.Second)
	if failedView.Restarts != 3 || failedView.Crashes != 1 {
		t.Fatalf("耗尽后 View 应为 restarts=3/crashes=1，实际 %+v", failedView)
	}

	time.Sleep(50 * time.Millisecond)
	if pending := clock.pendingTimers(); pending != 0 {
		t.Fatalf("耗尽后不应再调度定时器，实际 %d 个", pending)
	}
	// 初始 1 次 + 3 次重试 = 4；不再有第 5 次拉起。
	if got := spawns.Load(); got != 4 {
		t.Fatalf("拉起次数应为 4（初始 + 3 次重试），实际 %d", got)
	}

	// 显式 Start 可再试并重新计数：去掉故障注入后应成功，再崩溃仍从 1s 起算。
	writeFakeConfig(t, stateDir, map[string]string{"pid_file": pidFile})
	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("耗尽后显式 Start 应可重试成功: %v", err)
	}
	// P2-2：耗尽后的显式 enable 除 system/plugin.retry 外，必须另有一条
	// admin/plugin.enable，detail.exhausted=true 标明是用户意图而非系统重试。
	enables := filterAudit(rec.snapshot(), supervisor.AuditEnable)
	if len(enables) != 2 {
		t.Fatalf("耗尽后显式 enable 应产生 2 条 enable 审计（初次 + 恢复），实际 %d 条: %+v", len(enables), enables)
	}
	recoverEnable := enables[1]
	if recoverEnable.Subject != supervisor.AuditSubjectAdmin || recoverEnable.Result != supervisor.AuditResultOK {
		t.Fatalf("耗尽恢复 enable 应为 admin/ok，实际 %+v", recoverEnable)
	}
	if recoverEnable.Detail["from"] != string(supervisor.StateFailed) ||
		recoverEnable.Detail["exhausted"] != "true" ||
		recoverEnable.Detail["restarts"] != "3" || recoverEnable.Detail["crashes"] != "1" {
		t.Fatalf("耗尽恢复 enable detail 应为 from=failed/exhausted=true/restarts=3/crashes=1，实际 %v", recoverEnable.Detail)
	}
	recoverRetry := waitAuditCount(t, rec, supervisor.AuditRestart, 4, 3*time.Second)
	if recoverRetry.Result != supervisor.AuditResultOK || recoverRetry.Detail["restarts"] != "3" ||
		recoverRetry.Detail["crashes"] != "1" {
		t.Fatalf("显式恢复的系统重试应为 ok/from=failed/restarts=3/crashes=1，实际 %+v", recoverRetry)
	}
	readyView := waitViewState(t, env.manager, "echo", supervisor.StateReady, 3*time.Second)
	if readyView.Restarts != 3 || readyView.Crashes != 1 {
		t.Fatalf("成功恢复不改变累计口径：restarts 仍为 3、crashes 仍为 1，实际 %+v", readyView)
	}

	killPlugin(t, readPID(t, pidFile))
	crash := waitAuditCount(t, rec, supervisor.AuditCrash, 2, 3*time.Second)
	if crash.Detail["crashes"] != "2" {
		t.Fatalf("显式恢复后再次崩溃 detail.crashes 应为 2，实际 %v", crash.Detail)
	}
	resetTimer := clock.takeTimer(t)
	if resetTimer.delay != time.Second {
		t.Fatalf("显式恢复后再次崩溃应从 1s 重新计数，实际 %s", resetTimer.delay)
	}
	resetTimer.fire()
	final := waitViewState(t, env.manager, "echo", supervisor.StateReady, 3*time.Second)
	if final.Restarts != 3 || final.Crashes != 2 {
		t.Fatalf("再次重拉成功后 View 应为 restarts=3/crashes=2，实际 %+v", final)
	}
}

// TestActiveStopCancelsPendingRetry 证明主动 Stop 不触发自动重启：
// 崩溃后在退避窗口内 Stop → 定时器即使到期也不得复活进程、不得记重试事件。
func TestActiveStopCancelsPendingRetry(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	root := t.TempDir()
	pidFile := filepath.Join(root, "plugin.pid")
	env := newTestEnv(t, "echo", map[string]string{"pid_file": pidFile}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
	})
	ctx := context.Background()

	if err := env.manager.Start(ctx, "echo"); err != nil {
		t.Fatalf("首次启动失败: %v", err)
	}
	killPlugin(t, readPID(t, pidFile))
	waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)
	timer := clock.takeTimer(t)
	if timer.delay != time.Second {
		t.Fatalf("退避间隔应为 1s，实际 %s", timer.delay)
	}

	if err := env.manager.Stop(ctx, "echo"); err != nil {
		t.Fatalf("主动 Stop 失败: %v", err)
	}
	waitViewState(t, env.manager, "echo", supervisor.StateStopped, time.Second)

	// 迟到的到期不得复活进程。
	timer.fire()
	time.Sleep(150 * time.Millisecond)
	view, _ := env.manager.Snapshot("echo")
	if view.State != supervisor.StateStopped || view.PID != 0 {
		t.Fatalf("Stop 后即使退避到期也必须保持 stopped，实际 %+v", view)
	}
	if pending := clock.pendingTimers(); pending != 0 {
		t.Fatalf("Stop 后不应再有待执行定时器，实际 %d 个", pending)
	}
	if retries := filterAudit(rec.snapshot(), supervisor.AuditRestart); len(retries) != 0 {
		t.Fatalf("Stop 后不应产生 plugin.retry 事件，实际 %+v", retries)
	}
	if _, err := os.Lstat(filepath.Join(env.runDir, "echo.sock")); !os.IsNotExist(err) {
		t.Fatalf("Stop 后 socket 应被清理，实际 err=%v", err)
	}
}

// TestOneshotCrashDoesNotRetry 证明 oneshot 不自动重启：进程崩溃只置 failed 并记
// 一次 crash 审计（attempts=0 / next_delay=0s），不产生定时器与重试事件。
func TestOneshotCrashDoesNotRetry(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	env := newOneshotEnvWith(t, map[string]string{"os-r": "oneshot"}, nil, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
	})
	ctx := context.Background()

	conn, err := env.manager.Ensure(ctx, "os-r")
	if err != nil {
		t.Fatalf("oneshot 首次 invoke 失败: %v", err)
	}
	_ = conn // bus 持有连接，测试不关闭
	view, _ := env.manager.Snapshot("os-r")
	killPlugin(t, view.PID)

	crash := waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)
	if crash.Detail["attempts"] != "0" || crash.Detail["next_delay"] != "0s" {
		t.Fatalf("oneshot 崩溃审计应为 attempts=0 next_delay=0s，实际 %v", crash.Detail)
	}
	waitViewState(t, env.manager, "os-r", supervisor.StateFailed, time.Second)

	time.Sleep(100 * time.Millisecond)
	if pending := clock.pendingTimers(); pending != 0 {
		t.Fatalf("oneshot 不应调度退避定时器，实际 %d 个", pending)
	}
	if retries := filterAudit(rec.snapshot(), supervisor.AuditRestart); len(retries) != 0 {
		t.Fatalf("oneshot 不应产生 plugin.retry 事件，实际 %+v", retries)
	}
}

// TestLazyCrashUsesSameBackoff 证明 lazy 崩溃同样按 1s 退避自动重拉，且重拉成功
// 后重新进入空闲计时（不因重试路径漏掉 rearm 而常驻）。
func TestLazyCrashUsesSameBackoff(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	var pidFile string
	env := newOneshotEnvWith(t, map[string]string{"lz-b": "lazy"}, func(root string) map[string]string {
		pidFile = filepath.Join(root, "lazy.pid")
		return map[string]string{"pid_file": pidFile}
	}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
	})
	ctx := context.Background()

	conn, err := env.manager.Ensure(ctx, "lz-b")
	if err != nil {
		t.Fatalf("lazy 首次 invoke 失败: %v", err)
	}
	_ = conn
	first := readPID(t, pidFile)

	killPlugin(t, first)
	if crash := waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second); crash.Detail["next_delay"] != "1s" {
		t.Fatalf("lazy 崩溃应调度 1s 退避，实际 %v", crash.Detail)
	}
	timer := clock.takeTimer(t)
	if timer.delay != time.Second {
		t.Fatalf("lazy 首次退避间隔应为 1s，实际 %s", timer.delay)
	}
	timer.fire()

	view := waitViewState(t, env.manager, "lz-b", supervisor.StateReady, 3*time.Second)
	if view.PID <= 0 || view.PID == first {
		t.Fatalf("lazy 重试应拉起新进程：%d → %d", first, view.PID)
	}
	waitAuditCount(t, rec, supervisor.AuditRestart, 1, 3*time.Second)
}

// TestLazyExhaustedWaitsForExplicitCall 覆盖 lazy 的耗尽语义：
// 3 次重试失败 → failed 且不再调度；下一次显式 invoke 才重新拉起并重新计数。
func TestLazyExhaustedWaitsForExplicitCall(t *testing.T) {
	clock := newFakeClock()
	rec := &recordingAuditor{}
	var pidFile string
	env := newOneshotEnvWith(t, map[string]string{"lz-q": "lazy"}, func(root string) map[string]string {
		pidFile = filepath.Join(root, "lazy.pid")
		return map[string]string{"pid_file": pidFile}
	}, func(o *supervisor.Options) {
		o.Clock = clock
		o.Auditor = rec
	})
	ctx := context.Background()

	conn, err := env.manager.Ensure(ctx, "lz-q")
	if err != nil {
		t.Fatalf("lazy 首次 invoke 失败: %v", err)
	}
	_ = conn
	stateDir := filepath.Join(env.root, "lz-q")
	writeFakeConfig(t, stateDir, map[string]string{"pid_file": pidFile, "hello_bad": "1"})

	killPlugin(t, readPID(t, pidFile))
	waitAuditCount(t, rec, supervisor.AuditCrash, 1, 3*time.Second)
	for i, want := range []time.Duration{time.Second, 2 * time.Second, 4 * time.Second} {
		timer := clock.takeTimer(t)
		if timer.delay != want {
			t.Fatalf("第 %d 次退避间隔应为 %s，实际 %s（其余待执行 %v）", i+1, want, timer.delay, clock.pendingDelays())
		}
		timer.fire()
		if i < 2 {
			waitAuditCount(t, rec, supervisor.AuditRestart, i+1, 3*time.Second)
		}
	}
	exhausted := waitAuditCount(t, rec, supervisor.AuditRetryExhausted, 1, 3*time.Second)
	if exhausted.Detail["attempts"] != "3" || exhausted.Detail["next_delay"] != "0s" {
		t.Fatalf("lazy 耗尽审计 detail 应为 attempts=3 next_delay=0s，实际 %v", exhausted.Detail)
	}
	waitViewState(t, env.manager, "lz-q", supervisor.StateFailed, time.Second)

	// 显式 invoke 可再试：去掉故障注入后应立即冷启成功。
	writeFakeConfig(t, stateDir, map[string]string{"pid_file": pidFile})
	conn2, err := env.manager.Ensure(ctx, "lz-q")
	if err != nil {
		t.Fatalf("lazy 耗尽后显式 invoke 应可重试成功: %v", err)
	}
	_ = conn2
	waitViewState(t, env.manager, "lz-q", supervisor.StateReady, 3*time.Second)
}
