package supervisor

import (
	"context"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// Snapshot 返回插件运行时视图；未登记返回 false。
func (m *Manager) Snapshot(id string) (View, bool) {
	inst, ok := m.lookup(id)
	if !ok {
		return View{}, false
	}
	return inst.snapshot(), true
}

// View 是插件运行时视图（供 /system/info 与前端展示）。
type View struct {
	// ID 插件 id。
	ID string
	// State 当前运行状态。
	State State
	// PID 插件进程号；无进程时为 0。
	PID int
	// Restarts 启动失败累计次数（显式启动失败 + 自动重试失败；ADR-0071）。
	// 不因后续启动成功清零——连续失败计数由内部 retryAttempts 承担（§7.3）。
	Restarts int
	// Crashes 崩溃累计次数：仅 ready 状态下的进程意外退出经 reap 计入；
	// 主动 Stop、启动期失败均不计（与 Restarts 分开，ADR-0071 §7.3）。
	Crashes int
	// LastError 最近一次失败原文。
	LastError string
	// Socket 插件 UDS 路径。
	Socket string
	// StartedAt 最近一次冷启动开始时间。
	StartedAt time.Time
}

// errf 构造带协议错误码的统一错误体。
func errf(code, format string, args ...any) *pluginapi.Error {
	return &pluginapi.Error{Code: code, Message: fmt.Sprintf(format, args...)}
}

// waitChan 等 channel 关闭或超时；超时返回 false，nil channel 视为已结束。
func waitChan(ctx context.Context, ch <-chan struct{}, timeout time.Duration) bool {
	if ch == nil {
		return true
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-ch:
		return true
	case <-timer.C:
		return false
	case <-ctx.Done():
		return false
	}
}

// isProcessDone 判断 kill 失败是否只是「进程已退出」。
func isProcessDone(err error) bool {
	return err == nil || errors.Is(err, os.ErrProcessDone)
}
