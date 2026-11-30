package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/internal/core/filewrite"
	"github.com/pengtang1024/kore/internal/core/privilege"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// ledgerErrCode 从执行结果里取协议错误码（不是 *pluginapi.Error 就判失败）。
func ledgerErrCode(t *testing.T, err error) string {
	t.Helper()
	var perr *pluginapi.Error
	if !errors.As(err, &perr) {
		t.Fatalf("期望 *pluginapi.Error，实际 %T: %v", err, err)
	}
	return perr.Code
}

// newTestLedger 在临时状态目录里造一个账本回滚出口，并预置若干账本条目。
func newTestLedger(t *testing.T, entries ...changeEntry) (*ledgerRollbackRunner, string) {
	t.Helper()
	stateDir := t.TempDir()
	path := changesPath(stateDir)
	for _, entry := range entries {
		if err := appendChange(path, entry); err != nil {
			t.Fatalf("预置账本条目失败: %v", err)
		}
	}
	return newLedgerRollbackRunner(stateDir), path
}

// TestLedgerQueryFiltersByPluginAndLatest 覆盖 §4.2：按调用方 plugin_id 过滤、
// 只取最近一条 Reversible、target_prefix 过滤、未命中返回 not_found（非错误）。
func TestLedgerQueryFiltersByPluginAndLatest(t *testing.T) {
	old := changeEntry{
		TS: "2026-11-30T09:00:00+08:00", Plugin: "site", Action: "vhost.write",
		Summary: "旧的站点变更", Target: "/srv/site/old.conf", Reversible: true,
		PurgeOp: &purgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{"/srv/site/old.conf"}},
	}
	other := changeEntry{
		TS: "2026-11-30T09:05:00+08:00", Plugin: "other", Action: "other.write",
		Target: "/srv/other/one.conf", Reversible: true,
		PurgeOp: &purgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{"/srv/other/one.conf"}},
	}
	latest := changeEntry{
		TS: "2026-11-30T09:10:00+08:00", Plugin: "site", Action: "vhost.write",
		Summary: "最近的站点变更", Target: "/srv/site/new.conf", Reversible: true,
		PurgeOp: &purgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{"/srv/site/new.conf"}},
	}
	runner, _ := newTestLedger(t, old, other, latest)

	// 最近一条可回滚（跳过更旧的条目，也跳过别的插件）。
	got, err := runner.Query(context.Background(), "site", "")
	if err != nil {
		t.Fatalf("查询失败: %v", err)
	}
	if !got.Found {
		t.Fatalf("应命中 site 的最近可回滚条目，实际 %+v", got)
	}
	if got.TS != latest.TS || got.Summary != latest.Summary || got.Target != latest.Target {
		t.Fatalf("命中的不是最近条目: %+v", got)
	}
	if got.PurgeKind != pluginapi.PurgeKindFileRemove || got.EntryCount != 3 {
		t.Fatalf("PurgeKind / EntryCount 不对: %+v", got)
	}

	// 其它插件只查到自己的条目（plugin_id 过滤）。
	got, err = runner.Query(context.Background(), "other", "")
	if err != nil || !got.Found || got.Target != other.Target {
		t.Fatalf("其它插件过滤不对: %+v err=%v", got, err)
	}

	// target_prefix 过滤：命中 site 前缀，不匹配的前缀不命中。
	got, err = runner.Query(context.Background(), "site", "/srv/site/")
	if err != nil || !got.Found || got.Target != latest.Target {
		t.Fatalf("前缀过滤命中不对: %+v err=%v", got, err)
	}
	got, err = runner.Query(context.Background(), "site", "/srv/other/")
	if err != nil || got.Found || got.Outcome != privilege.LedgerOutcomeNotFound {
		t.Fatalf("不匹配前缀应 not_found: %+v err=%v", got, err)
	}

	// 完全未命中：not_found，无错误（查询未命中是正常结果）。
	got, err = runner.Query(context.Background(), "missing", "")
	if err != nil || got.Found || got.Outcome != privilege.LedgerOutcomeNotFound {
		t.Fatalf("未命中应 not_found 且无错: %+v err=%v", got, err)
	}
	if !strings.Contains(got.Hint, "可回滚") {
		t.Fatalf("not_found 应给中文 hint，实际 %q", got.Hint)
	}
}

// TestLedgerQueryRejectsUnsafe 覆盖 §4.2：非法 kind / 含 .. 的路径在查询时返回
// rejected_unsafe，且不泄露 kind，目标文件不被改动。
func TestLedgerQueryRejectsUnsafe(t *testing.T) {
	target := filepath.Join(t.TempDir(), "inplace.conf")
	original := []byte("original\n")
	if err := os.WriteFile(target, original, 0o644); err != nil {
		t.Fatalf("预置目标失败: %v", err)
	}

	for _, tc := range []struct {
		name string
		op   *purgeOp
	}{
		{"unknown_kind", &purgeOp{Kind: "shell.exec", Args: []string{target}}},
		{"dotdot_path", &purgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{"/srv/site/../escape.conf"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			runner, _ := newTestLedger(t, changeEntry{
				Plugin: "site", Action: "vhost.write", Target: target, Reversible: true, PurgeOp: tc.op,
			})
			got, err := runner.Query(context.Background(), "site", "")
			if err != nil || got.Outcome != privilege.LedgerOutcomeRejectedUnsafe {
				t.Fatalf("不安全条目应 rejected_unsafe: %+v err=%v", got, err)
			}
			if got.PurgeKind != "" {
				t.Fatalf("不安全条目不得披露 purge_kind: %+v", got)
			}
			body, readErr := os.ReadFile(target)
			if readErr != nil || !bytes.Equal(body, original) {
				t.Fatalf("查询不得改动目标: got=%q err=%v", body, readErr)
			}
		})
	}
}

// TestLedgerExecuteFileRemoveIdempotent 覆盖 §4.2：file.remove 回滚成功追加
// Reversible=false 记录，再查不再命中；目标已不存在时 already_absent 幂等。
func TestLedgerExecuteFileRemoveIdempotent(t *testing.T) {
	target := filepath.Join(t.TempDir(), "generated.conf")
	if err := os.WriteFile(target, []byte("generated\n"), 0o600); err != nil {
		t.Fatalf("预置目标失败: %v", err)
	}
	runner, ledgerPath := newTestLedger(t, changeEntry{
		Plugin: "site", Action: "vhost.write", Target: target, Reversible: true,
		PurgeOp: &purgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{target}},
	})

	got, err := runner.Execute(context.Background(), "site", "")
	if err != nil || got.Outcome != privilege.LedgerOutcomeApplied {
		t.Fatalf("首次回滚应 applied: %+v err=%v", got, err)
	}
	if _, statErr := os.Stat(target); !os.IsNotExist(statErr) {
		t.Fatalf("目标应已删除: %v", statErr)
	}

	// 新账本条目 Reversible=false，回滚本身不可再自动回滚。
	entries, skipped, err := readChanges(ledgerPath)
	if err != nil || skipped != 0 || len(entries) != 2 {
		t.Fatalf("账本应有 2 条: %d 条 / 跳过 %d / err=%v", len(entries), skipped, err)
	}
	if entries[1].Action != privilege.LedgerActionExecute || entries[1].Reversible || entries[1].PurgeOp != nil {
		t.Fatalf("回滚记录应为不可逆: %+v", entries[1])
	}
	if !strings.HasPrefix(entries[1].Summary, "回滚：") {
		t.Fatalf("回滚记录摘要应有前缀: %+v", entries[1])
	}

	// 再查 / 再执行都不命中旧条目（幂等语义）。
	if q, qerr := runner.Query(context.Background(), "site", ""); qerr != nil || q.Found {
		t.Fatalf("回滚后查询应不命中: %+v err=%v", q, qerr)
	}
	if _, err := runner.Execute(context.Background(), "site", ""); ledgerErrCode(t, err) != pluginapi.E_NOTFOUND {
		t.Fatalf("重复执行应 E_NOTFOUND，实际 %v", err)
	}

	// 目标已不存在的场景（新账本条目）→ already_absent，不再触碰文件。
	if err := appendChange(ledgerPath, changeEntry{
		Plugin: "site", Action: "vhost.write", Target: target, Reversible: true,
		PurgeOp: &purgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{target}},
	}); err != nil {
		t.Fatalf("追加账本条目失败: %v", err)
	}
	got, err = runner.Execute(context.Background(), "site", "")
	if err != nil || got.Outcome != privilege.LedgerOutcomeAlreadyAbsent {
		t.Fatalf("目标不存在应 already_absent: %+v err=%v", got, err)
	}
}

// TestLedgerExecuteFileRestoreRetainsBackupAndMode 覆盖 §4.2：file.restore
// 回滚后内容逐字节一致、mode 保持写前值、备份保留，重复执行幂等。
func TestLedgerExecuteFileRestoreRetainsBackupAndMode(t *testing.T) {
	for _, tc := range []struct {
		name string
		mode os.FileMode
	}{
		{"0644", 0o644},
		{"0600", 0o600},
		{"0640", 0o640},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			prefix := filepath.Join(root, "srv") + "/"
			if err := os.MkdirAll(prefix, 0o755); err != nil {
				t.Fatalf("建目录失败: %v", err)
			}
			target := filepath.Join(prefix, "app.conf")
			original := []byte("before\nsecond line\n")
			if err := os.WriteFile(target, original, tc.mode); err != nil {
				t.Fatalf("预置原文件失败: %v", err)
			}
			written, perr := filewrite.Write(filewrite.Options{
				Plugin: "site", Actor: "admin", Path: target, Content: []byte("after\n"), Mode: 0o644,
				CopyRoot:        filepath.Join(root, "backups"),
				Auditor:         func(filewrite.AuditEvent) error { return nil },
				AllowedPrefixes: []string{prefix},
			})
			if perr != nil || written.CopyPath == "" {
				t.Fatalf("受控写应产生备份: %+v err=%v", written, perr)
			}
			backup := written.CopyPath
			runner, ledgerPath := newTestLedger(t, changeEntry{
				Plugin: "site", Action: "vhost.write", Target: target, Reversible: true,
				PurgeOp: &purgeOp{Kind: pluginapi.PurgeKindFileRestore, Args: []string{backup, target}},
			})

			got, err := runner.Execute(context.Background(), "site", "")
			if err != nil || got.Outcome != privilege.LedgerOutcomeApplied {
				t.Fatalf("回滚应 applied: %+v err=%v", got, err)
			}
			body, readErr := os.ReadFile(target)
			if readErr != nil || !bytes.Equal(body, original) {
				t.Fatalf("内容不一致: got=%q err=%v want=%q", body, readErr, original)
			}
			info, statErr := os.Stat(target)
			if statErr != nil || info.Mode().Perm() != tc.mode {
				t.Fatalf("mode 应保持 %#o: err=%v", tc.mode, statErr)
			}
			if _, statErr := os.Stat(backup); statErr != nil {
				t.Fatalf("备份应保留（幂等依据）: %v", statErr)
			}
			entries, _, err := readChanges(ledgerPath)
			if err != nil || len(entries) != 2 || entries[1].Reversible {
				t.Fatalf("应追加不可逆回滚记录: %d 条 err=%v", len(entries), err)
			}
			// 重复执行不命中旧条目（幂等）。
			if _, err := runner.Execute(context.Background(), "site", ""); ledgerErrCode(t, err) != pluginapi.E_NOTFOUND {
				t.Fatalf("重复执行应 E_NOTFOUND，实际 %v", err)
			}
		})
	}
}

// TestLedgerExecuteRejectsUnsafe 覆盖 §4.2：不安全回滚信息（未知 kind / 含 .. /
// 备份 mode 0777）执行时被拒，目标文件保持不变且不追加回滚账本。
func TestLedgerExecuteRejectsUnsafe(t *testing.T) {
	for _, tc := range []struct {
		name string
		op   func(t *testing.T, target string) *purgeOp
		code string
	}{
		{"unknown_kind", func(_ *testing.T, target string) *purgeOp {
			return &purgeOp{Kind: "shell.exec", Args: []string{target}}
		}, pluginapi.E_INVALID},
		{"dotdot_path", func(_ *testing.T, _ string) *purgeOp {
			return &purgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{"/srv/site/../escape.conf"}}
		}, pluginapi.E_INVALID},
		{"unsafe_mode_0777", func(t *testing.T, target string) *purgeOp {
			backup := filepath.Join(t.TempDir(), "world-writable.bak")
			if err := os.WriteFile(backup, []byte("evil\n"), 0o777); err != nil {
				t.Fatalf("造 0777 备份失败: %v", err)
			}
			return &purgeOp{Kind: pluginapi.PurgeKindFileRestore, Args: []string{backup, target}}
		}, pluginapi.E_UPSTREAM},
	} {
		t.Run(tc.name, func(t *testing.T) {
			target := filepath.Join(t.TempDir(), "keep.conf")
			original := []byte("keep-me\n")
			if err := os.WriteFile(target, original, 0o644); err != nil {
				t.Fatalf("预置目标失败: %v", err)
			}
			runner, ledgerPath := newTestLedger(t, changeEntry{
				Plugin: "site", Action: "vhost.write", Target: target, Reversible: true,
				PurgeOp: tc.op(t, target),
			})
			got, err := runner.Execute(context.Background(), "site", "")
			if got.Outcome != privilege.LedgerOutcomeRejectedUnsafe && got.Outcome != privilege.LedgerOutcomeFailed {
				t.Fatalf("不安全执行应拒绝: %+v err=%v", got, err)
			}
			if ledgerErrCode(t, err) != tc.code {
				t.Fatalf("错误码应对 %s，实际 %v", tc.code, err)
			}
			body, readErr := os.ReadFile(target)
			if readErr != nil || !bytes.Equal(body, original) {
				t.Fatalf("目标不应改动: got=%q err=%v", body, readErr)
			}
			entries, _, err := readChanges(ledgerPath)
			if err != nil || len(entries) != 1 {
				t.Fatalf("不应追加回滚记录: %d 条 err=%v", len(entries), err)
			}
		})
	}
}
