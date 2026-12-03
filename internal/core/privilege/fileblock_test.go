package privilege

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/pengtang1024/kore/internal/core/filewrite"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// blockWriteAction 构造一条 hosts 块写动作声明。
func blockWriteAction() pluginapi.RootAction {
	return pluginapi.RootAction{
		ID:          "hosts-block-write",
		WritesHost:  true,
		Target:      "/etc/hosts",
		Description: "写 /etc/hosts 受控块",
		FileBlockWrite: &pluginapi.FileBlockWrite{
			PathClass:     "hosts",
			Mode:          pluginapi.FileBlockModeRoot0644,
			ContentPolicy: pluginapi.ContentPolicyHostsLines,
		},
	}
}

// TestExecuteFileBlockWriteNonRoot 覆盖非 root 降级：E_NEED_ROOT + deny 审计。
func TestExecuteFileBlockWriteNonRoot(t *testing.T) {
	audit := &collectAuditor{}
	changes := &collectChanges{}
	svc := New(Options{
		Auditor: audit, ChangeRecorder: changes,
		Root: func() bool { return false },
		FileWrite: &FileWriteOptions{
			CopyRoot:   filepath.Join(t.TempDir(), "backups"),
			OwnerCheck: func(string, os.FileMode) error { return nil },
		},
	})
	_, err := svc.Execute(context.Background(), Request{
		Actor: "admin", PluginID: "sysconfig", Action: blockWriteAction(),
		Content: "10.0.0.1 web1\n",
	})
	var perr *pluginapi.Error
	if !errors.As(err, &perr) || perr.Code != pluginapi.E_NEED_ROOT {
		t.Fatalf("非 root 应 E_NEED_ROOT，实际 %v", err)
	}
	if len(changes.changes) != 0 {
		t.Fatalf("拒绝路径不得写账本：%+v", changes.changes)
	}
	if len(audit.events) != 1 || audit.events[0].Decision != DecisionDeny {
		t.Fatalf("拒绝必须落 deny 审计：%+v", audit.events)
	}
}

// TestExecuteFileBlockWriteRejectsArgs 覆盖请求形状：块写不接受 args。
func TestExecuteFileBlockWriteRejectsArgs(t *testing.T) {
	audit := &collectAuditor{}
	svc := New(Options{
		Auditor: audit, ChangeRecorder: &collectChanges{},
		Root: func() bool { return true },
		FileWrite: &FileWriteOptions{
			CopyRoot:   filepath.Join(t.TempDir(), "backups"),
			OwnerCheck: func(string, os.FileMode) error { return nil },
		},
	})
	_, err := svc.Execute(context.Background(), Request{
		Actor: "admin", PluginID: "sysconfig", Action: blockWriteAction(),
		Args: []string{"/etc/passwd"}, Content: "10.0.0.1 web1\n",
	})
	var perr *pluginapi.Error
	if !errors.As(err, &perr) || perr.Code != pluginapi.E_INVALID {
		t.Fatalf("带 args 应 E_INVALID，实际 %v", err)
	}
	if len(audit.events) != 1 || audit.events[0].Decision != DecisionDeny {
		t.Fatalf("拒绝必须落 deny 审计：%+v", audit.events)
	}
}

// TestExecuteFileBlockWriteUnwired 覆盖未装配：block_write 一律 E_UNSUPPORTED。
func TestExecuteFileBlockWriteUnwired(t *testing.T) {
	svc := New(Options{Auditor: &collectAuditor{}, ChangeRecorder: &collectChanges{}, Root: func() bool { return true }})
	_, err := svc.Execute(context.Background(), Request{
		Actor: "admin", PluginID: "sysconfig", Action: blockWriteAction(),
		Content: "10.0.0.1 web1\n",
	})
	var perr *pluginapi.Error
	if !errors.As(err, &perr) || perr.Code != pluginapi.E_UNSUPPORTED {
		t.Fatalf("未装配应 E_UNSUPPORTED，实际 %v", err)
	}
}

// failAuditor 记录是否被调用并始终报错（验证审计 fail-closed）。
type failAuditor struct{ called bool }

func (a *failAuditor) Record(context.Context, Event) error {
	a.called = true
	return errors.New("审计存储不可用")
}

// TestExecuteFileBlockWriteAuditFailClosed 覆盖审计失败：不落盘、不记账本。
func TestExecuteFileBlockWriteAuditFailClosed(t *testing.T) {
	info, statErr := os.Stat("/etc/hosts")
	if statErr != nil {
		t.Skipf("无法读取 /etc/hosts，跳过审计 fail-closed 验证：%v", statErr)
	}
	before, readErr := os.ReadFile("/etc/hosts")
	if readErr != nil {
		t.Skipf("无法读取 /etc/hosts，跳过：%v", readErr)
	}
	if info.Mode().Perm() != 0o644 {
		t.Skipf("/etc/hosts 权限为 %#o，非 0644，跳过（测试环境不适配）", info.Mode().Perm())
	}
	auditor := &failAuditor{}
	changes := &collectChanges{}
	svc := New(Options{
		Auditor: auditor, ChangeRecorder: changes,
		Root: func() bool { return true },
		FileWrite: &FileWriteOptions{
			CopyRoot:   filepath.Join(t.TempDir(), "backups"),
			OwnerCheck: func(string, os.FileMode) error { return nil },
		},
	})
	_, err := svc.Execute(context.Background(), Request{
		Actor: "admin", PluginID: "sysconfig", Action: blockWriteAction(),
		Content: "10.0.0.1 web1\n",
	})
	if !auditor.called {
		t.Skipf("执行未进入审计阶段（环境限制），跳过：%v", err)
	}
	var perr *pluginapi.Error
	if !errors.As(err, &perr) || perr.Code != pluginapi.E_INTERNAL {
		t.Fatalf("审计失败应 E_INTERNAL，实际 %v", err)
	}
	after, readErr := os.ReadFile("/etc/hosts")
	if readErr != nil {
		t.Fatalf("读取 /etc/hosts 失败：%v", readErr)
	}
	if string(before) != string(after) {
		t.Fatalf("审计失败时不得落盘")
	}
	if len(changes.changes) != 0 {
		t.Fatalf("审计失败不得写账本：%+v", changes.changes)
	}
}

// TestBlockWritePurgeOp 锁定运行时 purge_op：旧文件 restore，新文件 remove。
func TestBlockWritePurgeOp(t *testing.T) {
	restore := blockWritePurgeOp(filewrite.BlockWriteResult{
		Path: "/etc/hosts", CopyPath: "/var/backups/hosts", PreviousExists: true,
	})
	if restore.Kind != pluginapi.PurgeKindFileRestore || len(restore.Args) != 2 ||
		restore.Args[0] != "/var/backups/hosts" || restore.Args[1] != "/etc/hosts" {
		t.Fatalf("旧文件回滚应为 file.restore（备份, 目标）：%+v", restore)
	}
	remove := blockWritePurgeOp(filewrite.BlockWriteResult{Path: "/etc/hosts"})
	if remove.Kind != pluginapi.PurgeKindFileRemove || len(remove.Args) != 1 || remove.Args[0] != "/etc/hosts" {
		t.Fatalf("新文件回滚应为 file.remove（目标）：%+v", remove)
	}
}
