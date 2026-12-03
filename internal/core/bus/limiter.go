package bus

import (
	"context"
	"sync"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// pluginLimiter 是单插件的并发闸门：最多 max 个调用同时执行，最多 waitMax 个等待。
//
// 只做计数与排队，不做业务优先级；排队者被释放时直接继承槽位（inflight 不变），
// 因此正常路径上 inflight 只在「无等待者」时递减。
type pluginLimiter struct {
	mu       sync.Mutex
	max      int
	waitMax  int
	inflight int
	waiting  int
	queue    []chan struct{}
}

// newPluginLimiter 构造限流器；非正数按 1 处理，避免死锁。
func newPluginLimiter(max, waitMax int) *pluginLimiter {
	if max <= 0 {
		max = 1
	}
	if waitMax < 0 {
		waitMax = 0
	}
	return &pluginLimiter{max: max, waitMax: waitMax}
}

// acquire 获取一个执行槽位；队列满返回 E_RATELIMIT，ctx 取消返回 ctx.Err()。
func (l *pluginLimiter) acquire(ctx context.Context) error {
	l.mu.Lock()
	if l.inflight < l.max {
		l.inflight++
		l.mu.Unlock()
		return nil
	}
	if l.waiting >= l.waitMax {
		inflight, waiting := l.inflight, l.waiting
		l.mu.Unlock()
		return errf(pluginapi.E_RATELIMIT,
			"并发调用已满（在途 %d，等待 %d），请按 Retry-After 退避后重试", inflight, waiting)
	}
	waiter := make(chan struct{})
	l.queue = append(l.queue, waiter)
	l.waiting++
	l.mu.Unlock()

	select {
	case <-waiter:
		return nil
	case <-ctx.Done():
	}

	// 取消与发放竞争：若仍在队列中则摘除自己；若已被 release 摘走并关闭，
	// 说明槽位已经发给自己，必须调用 release 归还，避免槽位泄漏。
	l.mu.Lock()
	queued := false
	for index, entry := range l.queue {
		if entry == waiter {
			l.queue = append(l.queue[:index], l.queue[index+1:]...)
			l.waiting--
			queued = true
			break
		}
	}
	l.mu.Unlock()
	if !queued {
		l.release()
	}
	return ctx.Err()
}

// release 结束一次执行。若有等待者，把槽位直接交给队首；否则递减计数。
func (l *pluginLimiter) release() {
	l.mu.Lock()
	if len(l.queue) > 0 {
		waiter := l.queue[0]
		l.queue = l.queue[1:]
		l.waiting--
		l.mu.Unlock()
		close(waiter)
		return
	}
	if l.inflight > 0 {
		l.inflight--
	}
	l.mu.Unlock()
}
