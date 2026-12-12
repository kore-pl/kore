package supervisor

import (
	"context"
	"strconv"
)

// 告警严重级 / 来源取值（受控词表；与 store/httpapi 同口径，但 supervisor 不 import
// 它们，G-01）。title 不含易变数字，数值一律进 detail，便于持久层同签名合并
// （ADR-0077 §1.4）。
const (
	AlertSeverityCritical = "critical"
	AlertSourcePlugin     = "plugin"
)

// AlertEvent 是 supervisor 在真实失败出口产生的一条告警事件。字段全为标量
// （G-24：无 any / object / map[string]any），由装配层适配器转成对外 schema。
type AlertEvent struct {
	Severity string // critical / warning
	Source   string // plugin
	Title    string // 稳定签名，不含易变数字
	Detail   string // 易变数值放这里
	Plugin   string // 插件 id，供日志关联
}

// AlertRecorder 是告警出口，由装配层注入实现（cmd/kored 适配器持有 store sink +
// httpapi 的统一派发出口）。supervisor 自身不 import config / store / httpapi
// （G-01），只依赖此单方法窄接口；未注入（nil）表示不发告警，静默返回。
type AlertRecorder interface {
	RecordAlert(ctx context.Context, ev AlertEvent) error
}

// recordAlert 在事件发生点同步发一条告警：未注入直接返回；写失败只 WARN，
// 不打断事件路径。不起 goroutine / ticker（G-19）。
func (m *Manager) recordAlert(ctx context.Context, ev AlertEvent) {
	if m.opts.AlertRecorder == nil {
		return
	}
	if err := m.opts.AlertRecorder.RecordAlert(ctx, ev); err != nil {
		m.logger.Warn("告警写入失败", "plugin_id", ev.Plugin, "title", ev.Title, "err", err)
	}
}

// alertRetryExhausted 构造连续重试耗尽告警（detail 带 attempts 与最后错误）。
func alertRetryExhausted(id string, attempts int, lastErr string) AlertEvent {
	return AlertEvent{
		Severity: AlertSeverityCritical,
		Source:   AlertSourcePlugin,
		Plugin:   id,
		Title:    "插件 " + id + " 连续启动失败已达上限",
		Detail: "id=" + id + "；attempts=" + strconv.Itoa(attempts) +
			"；next_delay=" + zeroDelay + "；err=" + trimDetail(lastErr),
	}
}

// alertCrash 构造 ready 态进程意外退出告警。
func alertCrash(id string, crashes int, errText string) AlertEvent {
	return AlertEvent{
		Severity: AlertSeverityCritical,
		Source:   AlertSourcePlugin,
		Plugin:   id,
		Title:    "插件 " + id + " 意外退出",
		Detail:   "id=" + id + "；crashes=" + strconv.Itoa(crashes) + "；err=" + trimDetail(errText),
	}
}

// alertStartFailed 构造「从 failed 态再次启动仍失败」告警。
func alertStartFailed(id string, errText string) AlertEvent {
	return AlertEvent{
		Severity: AlertSeverityCritical,
		Source:   AlertSourcePlugin,
		Plugin:   id,
		Title:    "插件 " + id + " 启动失败",
		Detail:   "id=" + id + "；from=failed；err=" + trimDetail(errText),
	}
}
