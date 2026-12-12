package httpapi

import (
	"fmt"
	"log/slog"
	"strconv"
)

// 告警中心（alerts bucket + /api/v1/alerts 端点）的 httpapi 侧：
//   - AlertSink 是持久层最小接口（cmd/kored 以 store 适配器注入，本包不 import store，G-01）；
//   - recordAlert 是内核各检查点的统一写入口（失败只 WARN，不打断请求路径）；
//   - 事件埋点（docs/DATA-MODEL.md §5 / docs/CORE.md §2.4 / ADR-0077 §1.1）：
//     ① login.failed 连续 ≥3 次合并一条（登录成功清零计数，防暴力破解刷库）；
//     ② capability.denied / root.action 拒绝（统一走 auditDenied 出口）；
//     ③ 插件真实失败（retry_exhausted / crash / failed 转态）由 supervisor 产生事件，
//        经 cmd/kored 装配的适配器调用本包 RecordAlert 写入——读端点不再产生告警；
//   - 全部埋点在事件发生点同步完成，不引入任何轮询/ticker（G-19）；
//     重复场景由持久层 5 分钟同 title+source 去重合并收敛（store.PutAlert）。

// 告警严重级（与 store 同口径的受控词表；本包不 import store，故在此声明）。
const (
	alertSeverityCritical = "critical"
	alertSeverityWarning  = "warning"
	alertSeverityInfo     = "info"
)

// 告警来源（与 store 同口径的受控词表）。
const (
	alertSourceAudit    = "audit"
	alertSourcePlugin   = "plugin"
	alertSourceResource = "resource"
	alertSourceSlot     = "slot"
)

// 登录连续失败触发线（连续 ≥3 次合并一条，防暴力破解刷库）。
const alertLoginStreakMin = 3

// AlertView 是一条告警的对外视图（显式字段，G-24）。ID 即存储键
// （`%020d-%06d`），Ts 由键纳秒段派生（RFC3339Nano，仅响应字段、不落库）。
type AlertView struct {
	ID       string `json:"id"`
	Ts       string `json:"ts"`
	Severity string `json:"severity"`
	Source   string `json:"source"`
	Title    string `json:"title"`
	Detail   string `json:"detail,omitempty"`
	Seen     bool   `json:"seen"`
	Count    int    `json:"count"`
}

// AlertQuery 是列表查询入参（显式字段）；Severity 空表示不限。
type AlertQuery struct {
	Severity string
	Limit    int
}

// AlertSink 是告警持久层的最小接口；未装配（nil）时端点回 501、埋点静默跳过，
// 保证零服务路径（测试/探活骨架）不受影响。
type AlertSink interface {
	// PutAlert 记录一条告警（去重合并/裁剪由实现方负责），返回落库后的记录。
	PutAlert(severity, source, title, detail string) (AlertView, error)
	// ListAlerts 按时间倒序返回记录；第二个返回值是全库未读总数（不受过滤影响）。
	ListAlerts(q AlertQuery) ([]AlertView, int, error)
	// MarkAlertSeen 标记一条已读；不存在返回含 E_NOTFOUND 的协议错误。
	MarkAlertSeen(id string) error
}

// AlertSinkCounted 是支持一次写入累加 n 次计数的扩展接口（deny 突发聚合用）。
// store 适配器实现之：一次 PutAlertCounted(n) 对应一个写事务，替代 n 次
// PutAlert 读改写事务，消掉每拒绝一次一次 fsync 的写放大（方案候选②）。
// 未实现的 sink 由 emitDeniedAlert 退化为循环 n 次 PutAlert，行为等价。
type AlertSinkCounted interface {
	PutAlertCounted(severity, source, title, detail string, n int) (AlertView, error)
}

// recordAlert 是各检查点的统一写入口；写失败只记 WARN（告警是旁路，不阻断主流程）。
func (s *Server) recordAlert(severity, source, title, detail string) {
	if s.alerts == nil {
		return
	}
	// recordAlertView 已记 WARN，并按 ADR-0054 统一派发通知通道。
	_, _ = s.recordAlertView(severity, source, title, detail)
}

// recordAlertView 是 recordAlert 的带返回值版本：唯一落库入口仍是 AlertSink.PutAlert，
// 落库成功后统一走 dispatchAlert。供 POST /api/v1/alerts（如插件阈值告警桥接）复用，
// 保证显式写入也经过同一通知出口，不被绕过（ADR-0054 §2 判据 3）。
func (s *Server) recordAlertView(severity, source, title, detail string) (AlertView, error) {
	if s.alerts == nil {
		return AlertView{}, fmt.Errorf("告警中心后端未装配")
	}
	rec, err := s.alerts.PutAlert(severity, source, title, detail)
	if err != nil {
		slog.Warn("告警写入失败", "title", title, "err", err)
		return AlertView{}, err
	}
	// 通知通道（ADR-0054）：只在告警落库成功后派发，事件驱动、零常驻轮询；
	// 按「来源 + 级别」路由（通道可分别订阅），未配置/未启用任何通道时立即返回，
	// 出站恒 0（G-10/G-19）。
	s.webhooks.dispatchAlert(severity, source, title, detail)
	return rec, nil
}

// RecordAlert 是供装配层（supervisor 告警适配器）使用的导出薄方法：落库与通知派发
// 全部委托 recordAlertView，即「唯一出口」语义；不新开写入路径，不绕过 ADR-0054
// 的「落库成功才派发」。severity/source 必须取受控词表，由调用方保证。
func (s *Server) RecordAlert(severity, source, title, detail string) error {
	_, err := s.recordAlertView(severity, source, title, detail)
	return err
}

// noteDeniedAlert 保留为「能力校验被拒绝」告警的写入口：一次落库携带 n 次
// 拒绝计数（n>1 走扩展接口，仅一次写事务/一次 fsync）。它不再自己推进突发
// 窗口——计数由 auditDenied 的同一份 DenyBurstOutcome 提供，两个出口同源同窗。
// 其它调用点（若有）以 n=1 走原路径，行为与合并前一致。
func (s *Server) noteDeniedAlert(subject, plugin, target, reason string) {
	s.emitDeniedAlert(1, denyAlertDetail(subject, plugin, target, reason))
}

// emitDeniedAlert 把一批 n 次拒绝合并为一次告警落库 + 一次通知派发。
// 明细取窗口内最新一次（与 store.mergeAlert 同口径），count 由 n 累加。
func (s *Server) emitDeniedAlert(n int, detail string) {
	if n <= 0 || s.alerts == nil {
		return
	}
	if counted, ok := s.alerts.(AlertSinkCounted); ok {
		if _, err := counted.PutAlertCounted(alertSeverityCritical, alertSourceAudit,
			"能力校验被拒绝", detail, n); err != nil {
			slog.Warn("告警写入失败", "title", "能力校验被拒绝", "err", err)
			return
		}
		s.webhooks.dispatchAlert(alertSeverityCritical, alertSourceAudit, "能力校验被拒绝", detail)
		return
	}
	// 未实现扩展接口的 sink：循环写 n 次（行为等价，仍由 sink 自身去重合并）。
	for i := 0; i < n; i++ {
		s.recordAlert(alertSeverityCritical, alertSourceAudit, "能力校验被拒绝", detail)
	}
}

// alertDash 空串显示为 "-"（detail 可读性；与日志口径一致）。
func alertDash(v string) string {
	if v == "" {
		return "-"
	}
	return v
}

// noteLoginFailure 是 recordLoginFailed 的告警埋点：「连续 ≥3 次合并一条」复用
// 审计突发合并思路——第 3 次触发一条告警后计数归零重新累计，窗口内的再次触发由
// 持久层 5 分钟去重合并为 count+1，不会刷库。计数纯内存，重启清零。
func (s *Server) noteLoginFailure() {
	s.loginStreakMu.Lock()
	defer s.loginStreakMu.Unlock()
	s.loginFailStreak++
	if s.loginFailStreak < alertLoginStreakMin {
		return
	}
	streak := s.loginFailStreak
	s.loginFailStreak = 0
	s.recordAlert(alertSeverityCritical, alertSourceAudit,
		"登录连续失败 3 次，疑似暴力破解",
		"连续失败 "+strconv.Itoa(streak)+" 次；明细见 GET /api/v1/audit?action=login.failed")
}

// resetLoginStreak 在登录成功时清零连续失败计数。
func (s *Server) resetLoginStreak() {
	s.loginStreakMu.Lock()
	s.loginFailStreak = 0
	s.loginStreakMu.Unlock()
}
