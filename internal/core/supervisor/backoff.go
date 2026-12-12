package supervisor

import (
	"context"
	"strconv"
	"time"
)

// 崩溃自动退避重试（ADR-0071）。
//
// 崩溃（非主动 Stop 的进程退出）只触发一次单次定时器等待，不使用 ticker / 轮询
// （G-19）：默认最多连续 3 次尝试，间隔 1s → 2s → 4s（指数、封顶 4s）。成功启动
// 即清零计数；3 次耗尽后保持 failed，不再自动拉起，等下一次显式 enable / invoke。
// lazy 同策略（重试成功后重置空闲计时）；oneshot 每次调用本就是全新进程，不自动重试。

const (
	// defaultRetryMax 是崩溃后连续自动重试上限（ADR-0071）。
	defaultRetryMax = 3
	// defaultRetryBase 是首次退避间隔；后续按 2 倍递增。
	defaultRetryBase = time.Second
	// defaultRetryMaxDelay 是单次退避间隔上限（默认第 3 次即 4s）。
	defaultRetryMaxDelay = 4 * time.Second
	// zeroDelay 是审计 detail 中「不再重试」的 next_delay 取值。
	zeroDelay = "0s"
)

// Clock 是退避等待的时间源（ADR-0071）：生产实现用单次 time.Timer；测试注入假
// 时钟后可精确断言 1s / 2s / 4s 而不必真实等待。调用方必须 Stop 返回的 Timer（G-19）。
type Clock interface {
	// NewTimer 返回在 d 之后触发的单次定时器。
	NewTimer(d time.Duration) Timer
}

// Timer 是 Clock 返回的单次定时器（与 time.Timer 同形，便于替换）。
type Timer interface {
	// C 返回触发通道。
	C() <-chan time.Time
	// Stop 停止定时器；已触发或已停止返回 false。
	Stop() bool
}

// systemClock 是生产时间源：单次 time.Timer，用完即 Stop。
type systemClock struct{}

// NewTimer 实现 Clock。
func (systemClock) NewTimer(d time.Duration) Timer {
	return &systemTimer{timer: time.NewTimer(d)}
}

// systemTimer 包装 time.Timer，暴露与 Timer 一致的方法集。
type systemTimer struct{ timer *time.Timer }

// C 实现 Timer。
func (t *systemTimer) C() <-chan time.Time { return t.timer.C }

// Stop 实现 Timer。
func (t *systemTimer) Stop() bool { return t.timer.Stop() }

// retryOutcome 是一次退避重试尝试结束后的状态机结论。
type retryOutcome int

const (
	// retrySettled 本次重试已结束：启动成功，或已被 Stop / 显式启动取消。
	retrySettled retryOutcome = iota
	// retryAgain 本次尝试失败且仍有配额：按下一次退避继续。
	retryAgain
	// retryExhausted 连续失败达到上限：保持 failed，不再自动拉起。
	retryExhausted
)

// planCrashRetry 计算崩溃后的退避决策：返回将要执行的尝试序号（1-based）与等待时长；
// 不自动重试（oneshot / 配额已满）时返回 (0, 0)。attempts 只在连续启动失败时累加，
// 成功启动（markReady）清零，因此常规崩溃后的第一次尝试恒为 1、间隔恒为 RetryBase。
func (m *Manager) planCrashRetry(inst *instance) (attempt int, delay time.Duration) {
	if inst.isOneshot() {
		return 0, 0
	}
	attempts := inst.retryAttemptsValue()
	if attempts >= m.opts.RetryMax {
		return 0, 0
	}
	return attempts + 1, m.retryDelay(attempts)
}

// retryDelay 返回第 attempts+1 次尝试前的退避间隔（attempts 从 0 计）：
// base · 2^attempts，封顶 RetryMaxDelay。
func (m *Manager) retryDelay(attempts int) time.Duration {
	delay := m.opts.RetryBase
	for i := 0; i < attempts && delay < m.opts.RetryMaxDelay; i++ {
		delay *= 2
	}
	if delay > m.opts.RetryMaxDelay {
		delay = m.opts.RetryMaxDelay
	}
	return delay
}

// startRetry 调度一次退避重试：先登记代次并在当前协程同步创建单次定时器，再起等待
// 协程。定时器同步创建便于测试在崩溃审计后立即观察 / 推进假时钟，不存在「审计已
// 可见但定时器还没建」的窗口。
func (m *Manager) startRetry(inst *instance, delay time.Duration) {
	gen, cancel := inst.beginRetry()
	timer := m.opts.Clock.NewTimer(delay)
	go m.runRetry(inst, gen, cancel, timer)
}

// runRetry 等待退避到期后执行一次重试；取消信号与到期同时就绪时由代次校验兜底。
func (m *Manager) runRetry(inst *instance, gen uint64, cancel <-chan struct{}, timer Timer) {
	defer timer.Stop()
	select {
	case <-timer.C():
	case <-cancel:
		return
	}
	if !inst.retryCurrent(gen) {
		return
	}
	err := m.retryOnce(inst, gen)
	outcome, attempts := inst.settleRetry(gen, err, m.opts.RetryMax)
	switch outcome {
	case retryAgain:
		m.startRetry(inst, m.retryDelay(attempts))
	case retryExhausted:
		m.logger.Warn("插件连续启动失败，停止自动重试",
			"plugin_id", inst.manifest.ID, "attempts", attempts)
		lastErr := inst.snapshot().LastError
		m.record(context.Background(), AuditEvent{
			Subject: AuditSubjectSystem, Action: AuditRetryExhausted, Plugin: inst.manifest.ID,
			Result: AuditResultError,
			Detail: detail("attempts", strconv.Itoa(attempts), "next_delay", zeroDelay,
				"err", lastErr),
		})
		// 耗尽是独立的真实事件：只在此发一条告警，不在 start 失败出口重复发。
		m.recordAlert(context.Background(), alertRetryExhausted(inst.manifest.ID, attempts, lastErr))
	}
}

// retryOnce 按 lifecycle 走与显式启动相同的准入 + 冷启动闸门，但带代次守卫：
// 若等待或尝试期间被 Stop / 显式启动取消，守卫在启动锁内复核失败，不再拉起。
// lazy 成功重拉后重置空闲计时——重试路径没有 Ensure 调用方来重新计时。
func (m *Manager) retryOnce(inst *instance, gen uint64) error {
	guard := func() bool { return inst.retryCurrent(gen) }
	if inst.isLazy() {
		err := m.ensureLazyGuarded(context.Background(), inst, guard)
		if err != nil {
			return err
		}
		inst.mu.Lock()
		m.rearmIdleLocked(inst)
		inst.mu.Unlock()
		return nil
	}
	return m.startResidentGuarded(context.Background(), inst, guard)
}

// beginRetry 登记一次待执行的重试并返回代次与取消信号；旧代次就此失效。
func (i *instance) beginRetry() (uint64, <-chan struct{}) {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.retryGen++
	if i.retryCancel != nil {
		close(i.retryCancel)
	}
	cancel := make(chan struct{})
	i.retryCancel = cancel
	return i.retryGen, cancel
}

// cancelRetry 取消待执行 / 执行中的重试（Stop 使用）。
func (i *instance) cancelRetry() {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.cancelRetryLocked()
}

// resetRetry 取消重试并清零连续失败计数：显式 enable / invoke 是新的用户意图，
// 不能让上一轮崩溃循环的计数与定时器继续生效（ADR-0071 §1.4）。
func (i *instance) resetRetry() {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.retryAttempts = 0
	i.cancelRetryLocked()
}

// cancelRetryLocked 使当前代次失效并关闭取消信号；调用方必须持有 i.mu。
func (i *instance) cancelRetryLocked() {
	i.retryGen++
	if i.retryCancel != nil {
		close(i.retryCancel)
		i.retryCancel = nil
	}
}

// retryAttemptsValue 读当前连续失败的重试计数。
func (i *instance) retryAttemptsValue() int {
	i.mu.Lock()
	defer i.mu.Unlock()
	return i.retryAttempts
}

// retryCurrent 判断代次是否仍有效且插件仍在 failed（未被停止或显式恢复）。
func (i *instance) retryCurrent(gen uint64) bool {
	i.mu.Lock()
	defer i.mu.Unlock()
	return i.retryGen == gen && i.retryCancel != nil && i.state == StateFailed
}

// settleRetry 在尝试结束后校验代次并推进计数，返回下一步结论。
//
// 成功（startErr=nil）时计数由 markReady 清零，这里只释放取消信号；失败时累加，
// 达到上限即转 retryExhausted。代次不匹配（被 Stop / 显式启动接管）时不做任何推进。
func (i *instance) settleRetry(gen uint64, startErr error, max int) (retryOutcome, int) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.retryGen != gen {
		return retrySettled, i.retryAttempts
	}
	if startErr == nil {
		i.retryAttempts = 0
		i.retryCancel = nil
		return retrySettled, 0
	}
	i.retryAttempts++
	if i.retryAttempts >= max {
		i.retryCancel = nil
		return retryExhausted, i.retryAttempts
	}
	return retryAgain, i.retryAttempts
}
