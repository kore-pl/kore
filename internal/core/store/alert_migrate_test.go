package store

import (
	"encoding/json"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	bolt "go.etcd.io/bbolt"
)

// openPreMigrationStore 模拟升级前的库：建齐 bucket，但不跑 Open 里的迁移与安装标记。
// 这样测试数据就是「首次执行迁移」的真实输入，不必事后删标记。
func openPreMigrationStore(t *testing.T, dir string) *Store {
	t.Helper()
	path := filepath.Join(dir, DBName)
	db, err := bolt.Open(path, 0o600, &bolt.Options{Timeout: lockTimeout})
	if err != nil {
		t.Fatalf("打开隔离状态库失败: %v", err)
	}
	s := &Store{db: db, path: path, now: time.Now}
	if err := s.prepare(); err != nil {
		_ = db.Close()
		t.Fatalf("建库失败: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() }) // Close 幂等，手动 Close 后再调用无副作用
	return s
}

// TestMigrateLegacyAlertsDeletesOnlyLegacySignatures 断言：①五类旧签名全删；
// audit 类 / login 类 / 显式写入 / C1 新签名 / source 不同 / 非数字 N 全部保留；
// ③审计有对应记录（含删除条数与标记键）；④标记写入且值含删除条数。
func TestMigrateLegacyAlertsDeletesOnlyLegacySignatures(t *testing.T) {
	s := openPreMigrationStore(t, t.TempDir())
	legacy := []struct{ severity, source, title string }{
		{AlertSeverityCritical, AlertSourcePlugin, "插件 alpha 运行失败"},
		{AlertSeverityWarning, AlertSourcePlugin, "插件 beta 反复重启（7 次）"},
		{AlertSeverityCritical, AlertSourceResource, "主壳内存超红线"},
		{AlertSeverityCritical, AlertSourceResource, "goroutine 数超红线（31）"},
		{AlertSeverityWarning, AlertSourceSlot, "常驻槽位已满（3 / 3）"},
	}
	for _, item := range legacy {
		if _, err := s.PutAlert(item.severity, item.source, item.title, "旧埋点"); err != nil {
			t.Fatalf("写入旧签名告警 %q 失败: %v", item.title, err)
		}
	}
	keepers := []struct{ severity, source, title string }{
		{AlertSeverityWarning, AlertSourceAudit, "登录失败 3 次"},
		{AlertSeverityCritical, AlertSourceAudit, "插件 alpha 运行失败"}, // source 收口
		{AlertSeverityCritical, AlertSourcePlugin, "插件 alpha 连续启动失败已达上限"},
		{AlertSeverityCritical, AlertSourcePlugin, "插件 alpha 意外退出"},
		{AlertSeverityWarning, AlertSourcePlugin, "插件 alpha 启动失败"},
		{AlertSeverityInfo, AlertSourcePlugin, "自定义告警"},
		{AlertSeverityCritical, AlertSourceResource, "goroutine 数超红线（abc）"},
	}
	for _, item := range keepers {
		if _, err := s.PutAlert(item.severity, item.source, item.title, "应保留"); err != nil {
			t.Fatalf("写入保留告警 %q 失败: %v", item.title, err)
		}
	}

	deleted, err := s.MigrateLegacyAlerts()
	if err != nil || deleted != len(legacy) {
		t.Fatalf("删除条数应 %d，实际 %d（err=%v）", len(legacy), deleted, err)
	}
	rows, _, err := s.ListAlerts(AlertFilter{})
	if err != nil {
		t.Fatalf("查询告警失败: %v", err)
	}
	if len(rows) != len(keepers) {
		t.Fatalf("应剩 %d 条，实际 %d 条: %+v", len(keepers), len(rows), rows)
	}
	got := make(map[string]bool, len(rows))
	for _, row := range rows {
		got[row.Source+"/"+row.Title] = true
	}
	for _, item := range keepers {
		if !got[item.source+"/"+item.title] {
			t.Errorf("误删保留告警 %s/%s", item.source, item.title)
		}
	}

	audits, err := s.ListAudit(AuditFilter{Action: AlertMigrateAction})
	if err != nil || len(audits) != 1 {
		t.Fatalf("审计应恰好 1 条，实际 %d（err=%v）", len(audits), err)
	}
	a := audits[0]
	if a.Result != AuditResultOK || a.Subject != "system" ||
		a.Detail["deleted"] != strconv.Itoa(len(legacy)) || a.Detail["marker_key"] != alertMigrateMarkerKey {
		t.Fatalf("审计内容不符: %+v", a)
	}

	var raw []byte
	if err := s.View(func(tx *Tx) error {
		var e error
		raw, e = tx.Get(bucketMeta, alertMigrateMarkerKey)
		return e
	}); err != nil {
		t.Fatalf("幂等标记未写入: %v", err)
	}
	var marker alertMigrateMarker
	if err := json.Unmarshal(raw, &marker); err != nil {
		t.Fatalf("幂等标记值无法解析: %v", err)
	}
	if marker.CleanedAt == "" || marker.Deleted != len(legacy) {
		t.Fatalf("幂等标记内容不符: %+v", marker)
	}
}

// TestMigrateFreshStoreHasNoAuditOrMarker 断言全新库（无旧记录）零副作用：Open 不写
// deleted=0 的 store.alert_migrate 审计、不写幂等标记；重复 Open 也不产生噪声。
// 对应 C5 F2：deleted=0 仍写审计会打红 11+ 条既有审计计数测试。
func TestMigrateFreshStoreHasNoAuditOrMarker(t *testing.T) {
	dir := t.TempDir()
	for i := 0; i < 2; i++ {
		s, err := Open(dir, testLogger())
		if err != nil {
			t.Fatalf("第 %d 次 Open 新库失败: %v", i+1, err)
		}
		all, err := s.ListAudit(AuditFilter{})
		if err != nil || len(all) != 0 {
			t.Errorf("第 %d 次 Open 后审计桶应为空，实际 %d 条（err=%v）", i+1, len(all), err)
		}
		audits, err := s.ListAudit(AuditFilter{Action: AlertMigrateAction})
		if err != nil || len(audits) != 0 {
			t.Errorf("第 %d 次 Open 后不应有迁移审计，实际 %d 条（err=%v）", i+1, len(audits), err)
		}
		if err := s.View(func(tx *Tx) error {
			_, e := tx.Get(bucketMeta, alertMigrateMarkerKey)
			return e
		}); !isNotFound(err) {
			t.Errorf("第 %d 次 Open 后不应写幂等标记，实际 err=%v", i+1, err)
		}
		if err := s.Close(); err != nil {
			t.Fatalf("第 %d 次 Close 失败: %v", i+1, err)
		}
	}
}

// TestMigrateLegacyAlertsIdempotentAcrossReopen 断言②：同实例重复调用 0 删除；
// 两次重新 Open（内部自动迁移）仍 0 删除、不重复写审计、保留记录不丢。
func TestMigrateLegacyAlertsIdempotentAcrossReopen(t *testing.T) {
	dir := t.TempDir()
	s := openPreMigrationStore(t, dir)
	if _, err := s.PutAlert(AlertSeverityCritical, AlertSourcePlugin, "插件 alpha 运行失败", "旧"); err != nil {
		t.Fatalf("写入旧告警失败: %v", err)
	}
	if _, err := s.PutAlert(AlertSeverityWarning, AlertSourceAudit, "登录失败 3 次", "保留"); err != nil {
		t.Fatalf("写入保留告警失败: %v", err)
	}
	deleted, err := s.MigrateLegacyAlerts()
	if err != nil || deleted != 1 {
		t.Fatalf("首次应删 1 条，实际 %d（err=%v）", deleted, err)
	}
	again, err := s.MigrateLegacyAlerts()
	if err != nil || again != 0 {
		t.Fatalf("重复调用应删 0 条，实际 %d（err=%v）", again, err)
	}
	if err := s.Close(); err != nil {
		t.Fatalf("关闭失败: %v", err)
	}

	for i := 0; i < 2; i++ {
		reopened, err := Open(dir, testLogger())
		if err != nil {
			t.Fatalf("第 %d 次重新 Open 失败: %v", i+1, err)
		}
		manual, err := reopened.MigrateLegacyAlerts()
		if err != nil || manual != 0 {
			t.Errorf("第 %d 次重开后手动调用应删 0 条，实际 %d（err=%v）", i+1, manual, err)
		}
		rows, _, err := reopened.ListAlerts(AlertFilter{})
		if err != nil || len(rows) != 1 || rows[0].Source != AlertSourceAudit {
			t.Errorf("第 %d 次重开后保留记录异常: %+v（err=%v）", i+1, rows, err)
		}
		audits, err := reopened.ListAudit(AuditFilter{Action: AlertMigrateAction})
		if err != nil || len(audits) != 1 {
			t.Errorf("第 %d 次重开后审计应仍为 1 条，实际 %d（err=%v）", i+1, len(audits), err)
		}
		if err := reopened.Close(); err != nil {
			t.Fatalf("关闭重开实例失败: %v", err)
		}
	}
}

// TestIsLegacyAlertSignatures 是精确匹配规则的表格验证：易变数字吸收、前缀/后缀
// 收口、source 收口，C1 新签名与非数字变体均不命中。
func TestIsLegacyAlertSignatures(t *testing.T) {
	cases := []struct {
		source, title string
		want          bool
	}{
		{AlertSourcePlugin, "插件 alpha 运行失败", true},
		{AlertSourcePlugin, "插件 nginx 运行失败", true},
		{AlertSourcePlugin, "插件 beta 反复重启（12 次）", true},
		{AlertSourcePlugin, "插件 alpha 运行失败（2 次）", false},
		{AlertSourcePlugin, "插件 alpha 反复重启（abc 次）", false},
		{AlertSourcePlugin, "插件 alpha 连续启动失败已达上限", false},
		{AlertSourcePlugin, "插件 alpha 意外退出", false},
		{AlertSourcePlugin, "插件 alpha 启动失败", false},
		{AlertSourceResource, "主壳内存超红线", true},
		{AlertSourceResource, "主壳内存超红线（16）", false},
		{AlertSourceResource, "goroutine 数超红线（31）", true},
		{AlertSourceResource, "goroutine 数超红线（abc）", false},
		{AlertSourceSlot, "常驻槽位已满（3 / 3）", true},
		{AlertSourceSlot, "常驻槽位已满（2 / 3）", true},
		{AlertSourceSlot, "常驻槽位已满（3 / 4）", false},
		{AlertSourceAudit, "插件 alpha 运行失败", false},
		{AlertSourceAudit, "登录失败 3 次", false},
	}
	for _, c := range cases {
		if got := isLegacyAlert(c.source, c.title); got != c.want {
			t.Errorf("isLegacyAlert(%q, %q)=%v，期望 %v", c.source, c.title, got, c.want)
		}
	}
}

// TestMigrateLegacyAlertsAuditFailureRollsBack 证明 fail-closed：审计写失败时整笔
// 回滚，旧记录与幂等标记都不变，下次启动可重试（不产生「删了却没审计」）。
func TestMigrateLegacyAlertsAuditFailureRollsBack(t *testing.T) {
	s := openPreMigrationStore(t, t.TempDir())
	if _, err := s.PutAlert(AlertSeverityCritical, AlertSourcePlugin, "插件 alpha 运行失败", "旧"); err != nil {
		t.Fatalf("写入旧告警失败: %v", err)
	}
	if err := s.Update(func(tx *Tx) error {
		return tx.tx.DeleteBucket([]byte(bucketAudit))
	}); err != nil {
		t.Fatalf("模拟审计桶缺失失败: %v", err)
	}
	if _, err := s.MigrateLegacyAlerts(); err == nil {
		t.Fatal("审计桶缺失时应返回错误（不提交删除）")
	}
	rows, _, err := s.ListAlerts(AlertFilter{})
	if err != nil || len(rows) != 1 || rows[0].Title != "插件 alpha 运行失败" {
		t.Fatalf("审计失败后旧告警须保留，实际 %+v（err=%v）", rows, err)
	}
	if err := s.View(func(tx *Tx) error {
		_, e := tx.Get(bucketMeta, alertMigrateMarkerKey)
		return e
	}); !isNotFound(err) {
		t.Fatalf("审计失败后不应写幂等标记，实际 err=%v", err)
	}
}
