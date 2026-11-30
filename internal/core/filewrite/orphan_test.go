package filewrite

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

// injectCopyFailure 把 copyStream 替换成「先落半截内容、再报 ENOSPC」的替身，
// 复现 tmpfs 写满时 io.Copy 中途失败、副本文件已经被 O_EXCL 创建的现场。
//
// 返回 restore：用例可提前恢复生产实现（例如失败后又验证成功路径）。
func injectCopyFailure(t *testing.T, partial string) (restore func()) {
	t.Helper()
	original := copyStream
	copyStream = func(dst io.Writer, src io.Reader) (int64, error) {
		n, _ := io.WriteString(dst, partial)
		return int64(n), errors.New("write backup: no space left on device")
	}
	restore = func() { copyStream = original }
	t.Cleanup(restore)
	return restore
}

// listTree 返回 root 下的全部目录与文件（相对路径，便于断言树形结构）。
func listTree(t *testing.T, root string) (dirs, files []string) {
	t.Helper()
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		if rel == "." {
			dirs = append(dirs, ".")
			return nil
		}
		if info.IsDir() {
			dirs = append(dirs, rel)
			return nil
		}
		files = append(files, rel)
		return nil
	})
	if err != nil {
		t.Fatalf("遍历 %s 失败：%v", root, err)
	}
	sort.Strings(dirs)
	sort.Strings(files)
	return dirs, files
}

// TestCopyFileFailureRemovesPartialCopy 是 P2-1 的最小复现：复制中途失败时，
// 本次创建的半成品副本必须被删除，不能留成 0 字节/半截孤儿。
func TestCopyFileFailureRemovesPartialCopy(t *testing.T) {
	dir := t.TempDir()
	source := filepath.Join(dir, "source.conf")
	if err := os.WriteFile(source, []byte("original content\n"), 0o644); err != nil {
		t.Fatalf("造源文件失败：%v", err)
	}
	target := filepath.Join(dir, "backup.conf")
	restore := injectCopyFailure(t, "partial")
	defer restore()

	err := copyFile(source, target, 0o640)
	if err == nil {
		t.Fatalf("复制中途失败必须返回错误")
	}
	if !strings.Contains(err.Error(), "no space left on device") {
		t.Fatalf("错误必须保留原始原因（errno 文本），实际 %q", err)
	}
	if !strings.Contains(err.Error(), "已删除本次半成品副本") {
		t.Fatalf("错误必须附「已清理」说明，实际 %q", err)
	}
	if _, statErr := os.Stat(target); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("失败后不得留下半成品副本，stat err=%v", statErr)
	}
}

// TestWriteBackupFailureLeavesNoOrphanAndKeepsTarget 覆盖写路径的完整失败现场：
// 半成品副本 + 本次新建的空备份目录都被清理，目标文件一个字节不变，
// 既有备份（旧目录里的文件）不被误删，且恢复生产 copyStream 后写路径仍然可用。
func TestWriteBackupFailureLeavesNoOrphanAndKeepsTarget(t *testing.T) {
	prefix, copyRoot := testEnv(t)
	target := filepath.Join(prefix, "kore-orphan.conf")
	old := []byte("before write\nsecond line\n")
	if err := os.WriteFile(target, old, 0o644); err != nil {
		t.Fatalf("预置目标失败：%v", err)
	}
	// 既有备份：失败清理只能删「本次新建」的东西，这条必须原样保留。
	existingDir := filepath.Join(copyRoot, "ssh-guard", "20260101T000000Z-0-1")
	if err := os.MkdirAll(existingDir, 0o700); err != nil {
		t.Fatalf("预置既有备份目录失败：%v", err)
	}
	existingBackup := filepath.Join(existingDir, "kore-existing.conf")
	if err := os.WriteFile(existingBackup, []byte("existing backup\n"), 0o600); err != nil {
		t.Fatalf("预置既有备份失败：%v", err)
	}

	restore := injectCopyFailure(t, "half-written")
	_, perr := Write(Options{
		Plugin: "ssh-guard", Actor: "admin", Path: target,
		Content: []byte("after\n"), Mode: 0o644,
		CopyRoot: copyRoot, Auditor: func(AuditEvent) error { return nil },
		AllowedPrefixes: []string{prefix},
	})
	restore()
	if perr == nil {
		t.Fatalf("备份失败必须中止写入")
	}
	if perr.Code != CodeCopyFailed {
		t.Fatalf("失败码应为 %s，实际 %s（%s）", CodeCopyFailed, perr.Code, perr.Message)
	}
	if !strings.Contains(perr.Message, "no space left on device") {
		t.Fatalf("错误必须保留 errno 原文，实际 %q", perr.Message)
	}
	if !strings.Contains(perr.Message, "已删除本次半成品副本") {
		t.Fatalf("错误必须附清理说明，实际 %q", perr.Message)
	}

	// 目标不变。
	got, err := os.ReadFile(target)
	if err != nil || !bytes.Equal(got, old) {
		t.Fatalf("失败后目标不得变化：got=%q err=%v", got, err)
	}
	// 无 .kore-write-* 临时文件。
	entries, err := os.ReadDir(prefix)
	if err != nil {
		t.Fatalf("读目标目录失败：%v", err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".kore-write-") {
			t.Fatalf("失败后残留临时文件：%s", entry.Name())
		}
	}
	// 无孤儿：备份树 = 预置的两级目录 + 既有备份文件，本次目录/副本不残留。
	dirs, files := listTree(t, copyRoot)
	wantDirs := []string{".", "ssh-guard", filepath.Join("ssh-guard", "20260101T000000Z-0-1")}
	wantFiles := []string{filepath.Join("ssh-guard", "20260101T000000Z-0-1", "kore-existing.conf")}
	sort.Strings(wantDirs)
	sort.Strings(wantFiles)
	if !equalStrings(dirs, wantDirs) || !equalStrings(files, wantFiles) {
		t.Fatalf("失败后备份树不符合预期（不碰既有备份、不留孤儿）：dirs=%v files=%v", dirs, files)
	}
	kept, err := os.ReadFile(existingBackup)
	if err != nil || string(kept) != "existing backup\n" {
		t.Fatalf("既有备份被破坏：%q err=%v", kept, err)
	}

	// 恢复生产实现后同一路径仍可写：新备份落盘且内容为失败前的目标原文。
	if _, perr := Write(Options{
		Plugin: "ssh-guard", Actor: "admin", Path: target,
		Content: []byte("after\n"), Mode: 0o644,
		CopyRoot: copyRoot, Auditor: func(AuditEvent) error { return nil },
		AllowedPrefixes: []string{prefix},
	}); perr != nil {
		t.Fatalf("恢复后重试写失败：%v", perr)
	}
	got, err = os.ReadFile(target)
	if err != nil || string(got) != "after\n" {
		t.Fatalf("重试后目标内容不符：%q err=%v", got, err)
	}
	_, files = listTree(t, copyRoot)
	if len(files) != 2 {
		t.Fatalf("重试成功应新增 1 份备份（既有 1 + 新增 1），实际 %v", files)
	}
	var newBackup string
	for _, file := range files {
		if file != filepath.Join("ssh-guard", "20260101T000000Z-0-1", "kore-existing.conf") {
			newBackup = filepath.Join(copyRoot, file)
		}
	}
	if newBackup == "" {
		t.Fatalf("未找到新备份：%v", files)
	}
	backupContent, err := os.ReadFile(newBackup)
	if err != nil || !bytes.Equal(backupContent, old) {
		t.Fatalf("新备份内容应为失败前目标原文：%q err=%v", backupContent, err)
	}
}

// TestDeleteBackupFailureLeavesTargetAndNoOrphan 覆盖删除路径的同类缺陷：
// 备份待删文件失败时目标不得被删除，且本次新建的副本与空目录一并清理。
func TestDeleteBackupFailureLeavesTargetAndNoOrphan(t *testing.T) {
	prefix, copyRoot := testEnv(t)
	target := filepath.Join(prefix, "kore-del.conf")
	old := []byte("keep me\n")
	if err := os.WriteFile(target, old, 0o644); err != nil {
		t.Fatalf("预置目标失败：%v", err)
	}
	restore := injectCopyFailure(t, "half-written")
	_, perr := Delete(DeleteOptions{
		Plugin: "ssh-guard", Actor: "admin", Path: target, CopyRoot: copyRoot,
		Auditor: func(AuditEvent) error { return nil }, AllowedPrefixes: []string{prefix},
		OwnerCheck: func(string, os.FileMode) error { return nil },
	})
	restore()
	if perr == nil {
		t.Fatalf("备份失败必须中止删除")
	}
	if perr.Code != CodeCopyFailed {
		t.Fatalf("失败码应为 %s，实际 %s（%s）", CodeCopyFailed, perr.Code, perr.Message)
	}
	if !strings.Contains(perr.Message, "no space left on device") {
		t.Fatalf("错误必须保留 errno 原文，实际 %q", perr.Message)
	}
	got, err := os.ReadFile(target)
	if err != nil || !bytes.Equal(got, old) {
		t.Fatalf("备份失败时目标不得被删除：got=%q err=%v", got, err)
	}
	if _, statErr := os.Stat(copyRoot); !errors.Is(statErr, os.ErrNotExist) {
		dirs, files := listTree(t, copyRoot)
		t.Fatalf("删除路径失败后不得留下空备份目录或孤儿：dirs=%v files=%v", dirs, files)
	}
}

func equalStrings(got, want []string) bool {
	if len(got) != len(want) {
		return false
	}
	for index := range got {
		if got[index] != want[index] {
			return false
		}
	}
	return true
}
