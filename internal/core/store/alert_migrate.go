package store

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"regexp"
	"strconv"
	"time"
)

// 存量告警噪声一次性清理（ADR-0077 §1.5）。
//
// C1/C2 之前三个读端点写入的旧签名告警不会自然过期（500 条上限对 102 条不触发、
// 无 TTL），title 改版后又不再与新签名合并，会永久留在面板。本迁移在 Open 之后
// 发现旧签名记录时一次性删除、写一条审计，并用 meta 里的键作幂等标记：之后再 Open
// 见标记即整段跳过，不重复删、不误删新告警。无旧记录（如全新库）时不写审计、不写
// 标记，保证新库 Open 零副作用。
//
// 删除 / 审计 / 标记在同一写事务内：审计写失败则整笔回滚（审计失败不提交删除，
// 与 ADR-0053 root 动作口径一致），日志 WARN 后由下次 Open 重试，不阻断启动。
const (
	// alertMigrateMarkerKey 是 meta bucket 的幂等标记键；只存在性有意义，永不覆盖。
	alertMigrateMarkerKey = "alert_legacy_noise_cleaned_v1"
	// AlertMigrateAction 是本次清理的审计 action，供 ListAudit 过滤复核。
	AlertMigrateAction = "store.alert_migrate"
)

// legacyAlertSignatures 是「source + title 正则」的旧签名清单（C1 改动前
// internal/core/httpapi/alerts.go 的三个读端点埋点）。易变数字用 [0-9]+ 吸收，
// 不用含数字的全等匹配；source 先收口，audit / 显式写入的同名 title 不命中。
// supervisor 的新签名（「连续启动失败已达上限 / 意外退出 / 启动失败」）均不匹配。
var legacyAlertSignatures = []struct {
	source string
	title  *regexp.Regexp
}{
	{AlertSourcePlugin, regexp.MustCompile(`^插件 .+ 运行失败$`)},
	{AlertSourcePlugin, regexp.MustCompile(`^插件 .+ 反复重启（[0-9]+ 次）$`)},
	{AlertSourceResource, regexp.MustCompile(`^主壳内存超红线$`)},
	{AlertSourceResource, regexp.MustCompile(`^goroutine 数超红线（[0-9]+）$`)},
	{AlertSourceSlot, regexp.MustCompile(`^常驻槽位已满（[0-9]+ / 3）$`)},
}

// isLegacyAlert 判断一条记录是否属于待清理的旧签名。
func isLegacyAlert(source, title string) bool {
	for _, sig := range legacyAlertSignatures {
		if sig.source == source && sig.title.MatchString(title) {
			return true
		}
	}
	return false
}

// alertMigrateMarker 是幂等标记的值形状（显式字段，不用 object/any）。
type alertMigrateMarker struct {
	CleanedAt string `json:"cleaned_at"`
	Deleted   int    `json:"deleted"`
}

// MigrateLegacyAlerts 执行一次性清理，返回本次删除条数。
//
// 语义：
//   - meta 已有标记：整段跳过，返回 (0, nil)，不读事件桶、不写第二条审计。
//   - 无旧记录且无标记：不写审计、不写标记，返回 (0, nil)；下次 Open 仍会扫一遍。
//   - 首次发现旧记录：删旧签名记录 → 写审计 → 写标记，同一写事务；返回删除条数。
//   - 事务失败：整笔回滚（含标记），返回错误由 Open WARN，下次 Open 重试。
//
// 仅由 Store.Open 调用；测试可在隔离实例上重复调用验证幂等。
func (s *Store) MigrateLegacyAlerts() (int, error) {
	deleted := 0
	err := s.Update(func(tx *Tx) error {
		raw, err := tx.Get(bucketMeta, alertMigrateMarkerKey)
		if err != nil && !isNotFound(err) {
			return fmt.Errorf("读取清理标记失败: %w", err)
		}
		if raw != nil {
			return nil // 已清理过：不重复删、不写第二条审计
		}
		events, err := alertEvents(tx)
		if err != nil {
			return err
		}
		// 先收集键再删，不在游标遍历中改桶；损坏记录 WARN 跳过（宁可留下）。
		var keys [][]byte
		c := events.Cursor()
		for k, v := c.First(); k != nil; k, v = c.Next() {
			var rec AlertRecord
			if err := json.Unmarshal(v, &rec); err != nil {
				slog.Warn("存量告警清理：记录损坏，跳过", "key", string(k), "err", err)
				continue
			}
			if isLegacyAlert(rec.Source, rec.Title) {
				keys = append(keys, append([]byte(nil), k...))
			}
		}
		// 无旧记录（新库或存量已清净）：不写 deleted=0 的噪声审计、不写标记，
		// 保证新库零副作用；下次 Open 仍会扫一遍，开销可忽略。
		if len(keys) == 0 {
			return nil
		}
		for _, key := range keys {
			if err := events.Delete(key); err != nil {
				return fmt.Errorf("删除旧签名告警 %s 失败: %w", key, err)
			}
		}
		deleted = len(keys)
		if err := writeAlertMigrateAudit(tx, deleted); err != nil {
			return err
		}
		marker, err := json.Marshal(alertMigrateMarker{
			CleanedAt: time.Now().UTC().Format(time.RFC3339), Deleted: deleted,
		})
		if err != nil {
			return fmt.Errorf("序列化清理标记失败: %w", err)
		}
		return tx.Put(bucketMeta, alertMigrateMarkerKey, marker)
	})
	if err != nil {
		return 0, fmt.Errorf("存量告警一次性清理失败: %w", err)
	}
	return deleted, nil
}

// writeAlertMigrateAudit 在迁移事务内写审计；不调 s.PutAudit（那是另一个写事务，
// bbolt 不支持嵌套 Update）。失败即回滚删除与标记。
func writeAlertMigrateAudit(tx *Tx, deleted int) error {
	rec := AuditRecord{
		Subject: "system",
		Action:  AlertMigrateAction,
		Plugin:  "kore",
		Target:  "alerts/events",
		Result:  AuditResultOK,
		Detail: map[string]string{
			"deleted":    strconv.Itoa(deleted),
			"marker_key": alertMigrateMarkerKey,
		},
	}
	if err := validateAudit(rec); err != nil {
		return fmt.Errorf("清理审计记录非法: %w", err)
	}
	value, err := json.Marshal(rec)
	if err != nil {
		return fmt.Errorf("序列化清理审计失败: %w", err)
	}
	b, err := tx.bucket(bucketAudit)
	if err != nil {
		return err
	}
	return tx.Put(bucketAudit, nextAuditKey(b, time.Now()), value)
}
