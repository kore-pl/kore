package main

import (
	"context"
	"log/slog"
	"sync"

	"github.com/pengtang1024/kore/internal/core/httpapi"
	"github.com/pengtang1024/kore/internal/core/store"
	"github.com/pengtang1024/kore/internal/core/supervisor"
)

// recordAlertFunc 是 httpapi 的统一出口签名（Server.RecordAlert）。
type recordAlertFunc func(severity, source, title, detail string) error

// 编译期守卫：确保导出薄方法的签名与 late-bound 回填点一致。
// 用方法值（绑定 receiver）而非方法表达式——后者首参是 *Server，签名不等于 recordAlertFunc。
var _ recordAlertFunc = (&httpapi.Server{}).RecordAlert

// alertRecorderFromStore 实现 supervisor.AlertRecorder，采用分段绑定：
//   - 落库：构造时即复用 serve_alerts.go 的 alertSinkFromStore（→ PutAlertCounted），
//     因此 buildService 阶段（早于 httpapi.New）产生的事件照常落库，不丢首条；
//   - 通知：webhook 派发依赖 httpapi.Server，用 late-bound 函数指针在 httpapi.New
//     成功后回填 server.RecordAlert；回填前只落库、不派发。
//
// 回填后统一走 Server.RecordAlert → recordAlertView → PutAlert + dispatchAlert，
// 保持 ADR-0054「落库成功才派发」的唯一出口；不让 supervisor 自己写 store 后派发。
type alertRecorderFromStore struct {
	sink   alertSinkFromStore
	mu     sync.RWMutex
	record recordAlertFunc
}

// newAlertRecorder 构造适配器；db 为 nil 时静默跳过（测试/骨架路径）。
func newAlertRecorder(db *store.Store) *alertRecorderFromStore {
	if db == nil {
		return &alertRecorderFromStore{}
	}
	return &alertRecorderFromStore{sink: alertSinkFromStore{db: db}}
}

// bind 在 httpapi.New 成功后回填统一出口；只写一次，读侧全程 RLock 无数据竞争。
func (a *alertRecorderFromStore) bind(record recordAlertFunc) {
	if a == nil || record == nil {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.record = record
}

// RecordAlert 实现 supervisor.AlertRecorder：一条事件恰好一次落库、最多一次派发。
func (a *alertRecorderFromStore) RecordAlert(_ context.Context, ev supervisor.AlertEvent) error {
	if a == nil || a.sink.db == nil {
		return nil
	}
	a.mu.RLock()
	record := a.record
	a.mu.RUnlock()

	if record != nil {
		return record(ev.Severity, ev.Source, ev.Title, ev.Detail)
	}
	// 启动期（httpapi 未装配）：只落库，不派发——告警库不丢首条事件。
	if _, err := a.sink.PutAlertCounted(ev.Severity, ev.Source, ev.Title, ev.Detail, 1); err != nil {
		slog.Warn("告警写入失败（通知出口未装配）", "title", ev.Title, "err", err)
		return err
	}
	return nil
}
