package main

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	"github.com/pengtang1024/kore/internal/core/store"
	"github.com/pengtang1024/kore/internal/core/supervisor"
)

// testAlertDB 在临时目录开一个独立状态库（不碰主实例运行态，G-29）。
func testAlertDB(t *testing.T) *store.Store {
	t.Helper()
	db, err := store.Open(t.TempDir(), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("打开状态库失败: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func alertCount(t *testing.T, db *store.Store) int {
	t.Helper()
	rows, _, err := db.ListAlerts(store.AlertFilter{})
	if err != nil {
		t.Fatalf("读取告警失败: %v", err)
	}
	return len(rows)
}

func alertEvent(title string) supervisor.AlertEvent {
	return supervisor.AlertEvent{
		Severity: supervisor.AlertSeverityCritical,
		Source:   supervisor.AlertSourcePlugin,
		Title:    title,
		Detail:   "id=echo",
		Plugin:   "echo",
	}
}

// TestAlertRecorderPersistsBeforeBinding 验证分段绑定第一段：httpapi 尚未装配时，
// 启动期事件照常经 PutAlertCounted 落库，且不会派发 webhook。
func TestAlertRecorderPersistsBeforeBinding(t *testing.T) {
	db := testAlertDB(t)
	rec := newAlertRecorder(db)
	ctx := context.Background()

	if err := rec.RecordAlert(ctx, alertEvent("启动期失败一")); err != nil {
		t.Fatalf("回填前落库失败: %v", err)
	}
	if err := rec.RecordAlert(ctx, alertEvent("启动期失败二")); err != nil {
		t.Fatalf("回填前落库失败: %v", err)
	}
	if got := alertCount(t, db); got != 2 {
		t.Fatalf("回填前两条事件应都落库，实际 %d", got)
	}

	// 回填只影响后续事件，不追溯补派已落库的启动期告警。
	dispatched := 0
	rec.bind(func(string, string, string, string) error { dispatched++; return nil })
	if dispatched != 0 {
		t.Fatalf("回填不应补派历史事件，实际派发 %d 次", dispatched)
	}
}

// TestAlertRecorderFirstEventDispatchesAfterBinding 验证「首条事件不丢」：
// 回填前那条已在库里；回填后的第一条事件恰好派发一次，两条都不丢。
func TestAlertRecorderFirstEventDispatchesAfterBinding(t *testing.T) {
	db := testAlertDB(t)
	rec := newAlertRecorder(db)
	ctx := context.Background()

	if err := rec.RecordAlert(ctx, alertEvent("回填前落库")); err != nil {
		t.Fatalf("回填前落库失败: %v", err)
	}
	if got := alertCount(t, db); got != 1 {
		t.Fatalf("回填前应落 1 条，实际 %d", got)
	}

	// 模拟 server.RecordAlert：经同一个 store 适配器落库，成功才计一次派发。
	dispatched := 0
	rec.bind(func(severity, source, title, detail string) error {
		if _, err := rec.sink.PutAlertCounted(severity, source, title, detail, 1); err != nil {
			return err
		}
		dispatched++
		return nil
	})

	if err := rec.RecordAlert(ctx, alertEvent("回填后首条")); err != nil {
		t.Fatalf("回填后首条写入失败: %v", err)
	}
	if dispatched != 1 {
		t.Fatalf("回填后首条应恰好派发 1 次，实际 %d", dispatched)
	}
	if got := alertCount(t, db); got != 2 {
		t.Fatalf("回填前后各一条都应保留，实际 %d", got)
	}
}

// TestAlertRecorderBoundErrorPropagates 验证统一出口的错误原样上抛，由 supervisor
// 记 WARN 而不打断事件路径；失败不产生派发（ADR-0054 不变量）。
func TestAlertRecorderBoundErrorPropagates(t *testing.T) {
	db := testAlertDB(t)
	rec := newAlertRecorder(db)
	sentinel := errors.New("落库失败")
	dispatched := 0
	rec.bind(func(string, string, string, string) error { dispatched++; return sentinel })

	err := rec.RecordAlert(context.Background(), alertEvent("失败事件"))
	if !errors.Is(err, sentinel) {
		t.Fatalf("应上抛统一出口的错误，实际 %v", err)
	}
	if dispatched != 1 || alertCount(t, db) != 0 {
		t.Fatalf("失败事件不应落库/派发，dispatched=%d", dispatched)
	}
}

// TestAlertRecorderNilDBSilent 验证未装配 store 时静默返回（与 Auditor nil 口径一致）。
func TestAlertRecorderNilDBSilent(t *testing.T) {
	rec := newAlertRecorder(nil)
	if err := rec.RecordAlert(context.Background(), alertEvent("无后端")); err != nil {
		t.Fatalf("未装配 store 应静默跳过，实际 %v", err)
	}
}
