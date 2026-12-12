package store

import (
	"errors"
	"fmt"
	"testing"
	"time"
)

// newAlertStore 打开测试状态库并返回可注入时间源的句柄。
func newAlertStore(t *testing.T) (*Store, *time.Time) {
	t.Helper()
	s, err := Open(t.TempDir(), testLogger())
	if err != nil {
		t.Fatalf("打开失败: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	cur := time.Now()
	s.now = func() time.Time { return cur }
	return s, &cur
}

// TestPutAlertAndListDesc 验证写入后按时间倒序返回（最新在前），id/ts 回填。
func TestPutAlertAndListDesc(t *testing.T) {
	s, cur := newAlertStore(t)
	first, err := s.PutAlert(AlertSeverityWarning, AlertSourceSlot, "常驻槽位已满（3 / 3）", "上限")
	if err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if first.Key == "" || first.TsNs <= 0 || first.Count != 1 || first.Seen {
		t.Fatalf("首条记录字段异常: %+v", first)
	}
	*cur = cur.Add(time.Minute)
	second, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "能力校验被拒绝", "subject=admin")
	if err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{})
	if err != nil {
		t.Fatalf("查询失败: %v", err)
	}
	if len(rows) != 2 || unread != 2 {
		t.Fatalf("应 2 条 / 未读 2，实际 %d / %d", len(rows), unread)
	}
	if rows[0].Key != second.Key || rows[1].Key != first.Key {
		t.Fatalf("倒序错误: %s, %s", rows[0].Key, rows[1].Key)
	}
}

// TestPutAlertDedupMerge 验证同 title+source 5 分钟内合并：count+1、时刻改写为
// 本次、detail 取最新、**保留原 Seen**（ADR-0077 §1.4）、不新增条目。
func TestPutAlertDedupMerge(t *testing.T) {
	s, cur := newAlertStore(t)
	first, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "能力校验被拒绝", "第一次")
	if err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if err := s.MarkAlertSeen(first.Key); err != nil {
		t.Fatalf("标记已读失败: %v", err)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 1 || unread != 0 {
		t.Fatalf("已读后应 1 条 / 未读 0，实际 %d / %d（err=%v）", len(rows), unread, err)
	}
	// 窗口内再次发生：合并进同一条，count+1、Seen 保持 true（ADR-0077 §1.4）、detail 取最新。
	*cur = cur.Add(2 * time.Minute)
	merged, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "能力校验被拒绝", "第二次")
	if err != nil {
		t.Fatalf("合并写入失败: %v", err)
	}
	if merged.Count != 2 || !merged.Seen || merged.Key == first.Key || merged.Detail != "第二次" {
		t.Fatalf("合并结果异常（ADR-0077 §1.4 应保留已读）: %+v", merged)
	}
	rows, unread, err = s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 1 || unread != 0 {
		t.Fatalf("合并后应仍 1 条 / 未读 0（已读不回弹），实际 %d / %d（err=%v）", len(rows), unread, err)
	}
}

// TestPutAlertStableTitleNumericDetailMerge 验证 ADR-0077 §1.4 前半：title 是不含易变数字的
// 稳定签名，数值只进 detail；数值变化（restarts=17 → 18）仍命中 5 分钟合并，count 累加、
// detail 取最新、Seen 保持已读不回弹（数值变化不新建记录）。
func TestPutAlertStableTitleNumericDetailMerge(t *testing.T) {
	s, cur := newAlertStore(t)
	const title = "插件连续启动失败" // 稳定签名：不含易变数值（数值由 C1 调用方移入 detail）
	first, err := s.PutAlert(AlertSeverityWarning, AlertSourcePlugin, title, "restarts=17")
	if err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if err := s.MarkAlertSeen(first.Key); err != nil {
		t.Fatalf("标记已读失败: %v", err)
	}
	*cur = cur.Add(2 * time.Minute)
	merged, err := s.PutAlert(AlertSeverityWarning, AlertSourcePlugin, title, "restarts=18")
	if err != nil {
		t.Fatalf("合并写入失败: %v", err)
	}
	if merged.Count != 2 || !merged.Seen || merged.Title != title || merged.Detail != "restarts=18" {
		t.Fatalf("数值变化应命中合并、保留已读、detail 取最新: %+v", merged)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 1 || unread != 0 {
		t.Fatalf("数值变化不应新建记录，应仍 1 条 / 未读 0，实际 %d / %d（err=%v）", len(rows), unread, err)
	}
}

// TestPutAlertCountedDenyBurstKeepsSeen 验证 capability.denied 突发合并
// （cmd/kored/serve_alerts.go 的 alertSinkFromStore.PutAlertCounted 走同一 mergeAlertCounted）：
// 已读后同类拒绝在窗口内只累加 count 且保留 Seen，不再点亮红点——ADR-0077 §1.4 / §4 登记的
// 预期语义变化（审计逐条 / 通知派发不变，本卡只覆盖 store 层）。
func TestPutAlertCountedDenyBurstKeepsSeen(t *testing.T) {
	s, cur := newAlertStore(t)
	const title = "能力校验被拒绝" // C1 调用方负责把 subject 等易变值放进 detail
	first, err := s.PutAlertCounted(AlertSeverityCritical, AlertSourceAudit, title, "subject=admin", 10)
	if err != nil {
		t.Fatalf("突发写入失败: %v", err)
	}
	if first.Count != 10 || first.Seen {
		t.Fatalf("新建突发记录应 count=10 且未读: %+v", first)
	}
	if err := s.MarkAlertSeen(first.Key); err != nil {
		t.Fatalf("标记已读失败: %v", err)
	}
	*cur = cur.Add(2 * time.Minute)
	second, err := s.PutAlertCounted(AlertSeverityCritical, AlertSourceAudit, title, "subject=admin (latest)", 5)
	if err != nil {
		t.Fatalf("二次突发合并失败: %v", err)
	}
	if second.Count != 15 || !second.Seen || second.Detail != "subject=admin (latest)" {
		t.Fatalf("已读后同类拒绝合并应 count=15 且 Seen 保持 true: %+v", second)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 1 || unread != 0 {
		t.Fatalf("合并后应仍 1 条 / 未读 0（红点不回弹），实际 %d / %d（err=%v）", len(rows), unread, err)
	}
	// 窗口外同类拒绝是新事件：新记录未读，红点回归。
	*cur = cur.Add(5 * time.Minute)
	third, err := s.PutAlertCounted(AlertSeverityCritical, AlertSourceAudit, title, "subject=admin (new window)", 2)
	if err != nil {
		t.Fatalf("窗口外突发写入失败: %v", err)
	}
	if third.Count != 2 || third.Seen {
		t.Fatalf("窗口外新记录应 count=2 且未读: %+v", third)
	}
	rows, unread, err = s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 2 || unread != 1 {
		t.Fatalf("窗口外应 2 条 / 未读 1，实际 %d / %d（err=%v）", len(rows), unread, err)
	}
}

// TestPutAlertMergeWindowExpiry 验证同 title+source 超过 5 分钟后不再合并，新起一条；
// ADR-0077 §1.4：窗口外是新事件，即使旧记录已读，新记录也必须 Seen=false（红点回归）。
func TestPutAlertMergeWindowExpiry(t *testing.T) {
	s, cur := newAlertStore(t)
	first, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "能力校验被拒绝", "a")
	if err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if err := s.MarkAlertSeen(first.Key); err != nil {
		t.Fatalf("标记已读失败: %v", err)
	}
	*cur = cur.Add(5 * time.Minute)
	second, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "能力校验被拒绝", "b")
	if err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if second.Seen || second.Count != 1 {
		t.Fatalf("窗口外新记录应未读且 count=1: %+v", second)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{})
	if err != nil {
		t.Fatalf("查询失败: %v", err)
	}
	if len(rows) != 2 || rows[0].Count != 1 || rows[1].Count != 1 {
		t.Fatalf("窗口过期应 2 条各自 count=1，实际 %+v", rows)
	}
	if rows[0].Seen || !rows[1].Seen || unread != 1 {
		t.Fatalf("窗口外新记录未读、旧记录保持已读，未读数应为 1: rows=%+v unread=%d", rows, unread)
	}
}

// TestPutAlertDifferentTitleOrSource 验证去重键是 title+source：任一不同不合并；
// ADR-0077 §1.4：不命中即新记录，三条均应为未读。
func TestPutAlertDifferentTitleOrSource(t *testing.T) {
	s, _ := newAlertStore(t)
	if _, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "能力校验被拒绝", "a"); err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if _, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "root 提权动作被拒绝", "b"); err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if _, err := s.PutAlert(AlertSeverityWarning, AlertSourcePlugin, "能力校验被拒绝", "c"); err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 3 || unread != 3 {
		t.Fatalf("不同 title/source 应各成一条且均未读，实际 %d 条 / 未读 %d（err=%v）", len(rows), unread, err)
	}
}

// TestAlertsTrimToMax 验证超过 500 条时裁掉最旧、保留最近 500 条（ADR-0077 §1.4 回归面：
// 这里的编号只为制造互不相同的签名以避开合并；稳定 title 的生产口径由 C1 调用方负责）。
func TestAlertsTrimToMax(t *testing.T) {
	s, cur := newAlertStore(t)
	oldestKey := ""
	for i := 0; i < AlertMaxRecords+5; i++ {
		rec, err := s.PutAlert(AlertSeverityInfo, AlertSourceResource,
			fmt.Sprintf("裁剪测试（第 %03d 条）", i), "")
		if err != nil {
			t.Fatalf("第 %d 条写入失败: %v", i, err)
		}
		if i == 0 {
			oldestKey = rec.Key
		}
		*cur = cur.Add(10 * time.Second)
	}
	rows, _, err := s.ListAlerts(AlertFilter{})
	if err != nil {
		t.Fatalf("查询失败: %v", err)
	}
	if len(rows) != AlertMaxRecords {
		t.Fatalf("裁剪后应 %d 条，实际 %d", AlertMaxRecords, len(rows))
	}
	// 最旧的 5 条被裁掉：首条键不应再出现。
	for _, r := range rows {
		if r.Key == oldestKey {
			t.Fatalf("最旧记录 %s 未被裁剪", oldestKey)
		}
	}
}

// TestMarkAlertSeen 验证已读标记与未知 id 报错。
func TestMarkAlertSeen(t *testing.T) {
	s, _ := newAlertStore(t)
	rec, err := s.PutAlert(AlertSeverityWarning, AlertSourcePlugin, "插件 failed 运行失败", "")
	if err != nil {
		t.Fatalf("写入失败: %v", err)
	}
	if err := s.MarkAlertSeen(rec.Key); err != nil {
		t.Fatalf("标记失败: %v", err)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 1 || !rows[0].Seen || unread != 0 {
		t.Fatalf("标记后 seen 应为 true 且未读 0: %+v unread=%d err=%v", rows, unread, err)
	}
	if err := s.MarkAlertSeen("00000000000000000000-000000"); err == nil || !errors.Is(err, ErrNotFound) {
		t.Fatalf("未知 id 应 ErrNotFound，实际 %v", err)
	}
}

// TestPutAlertInvalid 验证 severity/source/title/detail 的写入前校验（不落库）。
func TestPutAlertInvalid(t *testing.T) {
	s, _ := newAlertStore(t)
	cases := []struct{ name, sev, src, title, detail string }{
		{"severity 非法", "high", AlertSourceAudit, "t", ""},
		{"source 非法", AlertSeverityInfo, "frontend", "t", ""},
		{"title 为空", AlertSeverityInfo, AlertSourceAudit, "", ""},
		{"title 超长", AlertSeverityInfo, AlertSourceAudit, string(make([]rune, alertTitleMaxRunes+1)), ""},
		{"detail 超长", AlertSeverityInfo, AlertSourceAudit, "t", string(make([]rune, alertDetailMaxRunes+1))},
	}
	for _, c := range cases {
		if _, err := s.PutAlert(c.sev, c.src, c.title, c.detail); err == nil {
			t.Errorf("%s：应拒绝写入", c.name)
		}
	}
	rows, _, err := s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 0 {
		t.Fatalf("非法记录不应落库，实际 %d（err=%v）", len(rows), err)
	}
}

// TestListAlertsSeverityFilter 验证 severity 过滤与未读总数不受过滤影响。
func TestListAlertsSeverityFilter(t *testing.T) {
	s, _ := newAlertStore(t)
	if _, err := s.PutAlert(AlertSeverityCritical, AlertSourceAudit, "critical 一", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := s.PutAlert(AlertSeverityInfo, AlertSourceResource, "info 一", ""); err != nil {
		t.Fatal(err)
	}
	rows, unread, err := s.ListAlerts(AlertFilter{Severity: AlertSeverityCritical})
	if err != nil || len(rows) != 1 || rows[0].Severity != AlertSeverityCritical {
		t.Fatalf("severity 过滤异常: %+v err=%v", rows, err)
	}
	if unread != 2 {
		t.Fatalf("未读总数应不受过滤影响（2），实际 %d", unread)
	}
}
