package filewrite

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件是 P1-2 的回归测试：备份目录若只用秒级时间戳，同一秒内对同一文件写两次
// （例如 enable 写旧内容 → 失败 → 回滚再写）会命中同一备份路径，第二次 copyFile
// 的 O_EXCL 报 "file exists"，回滚因此失败。修复后备份目录必须逐次唯一。

// fixedClock 返回同一个含纳秒的时刻，模拟「同一秒两次写」。
func fixedClock() func() time.Time {
	stamp := time.Date(2026, 11, 30, 15, 47, 19, 123456789, time.UTC)
	return func() time.Time { return stamp }
}

// TestSameSecondDoubleWriteBackupUniqueAndRollback 覆盖原语层：同一秒两次覆盖写
// 必须各自产生备份，且两条备份都能按账本回滚（先回滚到第二次、再回滚到第一次）。
func TestSameSecondDoubleWriteBackupUniqueAndRollback(t *testing.T) {
	prefix, copyRoot := testEnv(t)
	target := filepath.Join(prefix, "kore-ssh-test.conf")
	if err := os.WriteFile(target, []byte("v0\n"), 0o644); err != nil {
		t.Fatalf("预置旧文件失败：%v", err)
	}
	clock := fixedClock()
	write := func(content string) Result {
		result, perr := Write(Options{
			Plugin: "ssh-guard", Actor: "admin", Path: target, Content: []byte(content), Mode: 0o644,
			CopyRoot: copyRoot, Auditor: func(AuditEvent) error { return nil },
			AllowedPrefixes: []string{prefix}, Now: clock,
		})
		if perr != nil {
			t.Fatalf("同一秒写 %q 失败（P1-2：第二次备份命中了同一路径）：%+v", content, perr)
		}
		return result
	}
	first := write("v1\n")
	second := write("v2\n")
	if first.CopyPath == "" || second.CopyPath == "" {
		t.Fatalf("覆盖写必须产生备份：first=%q second=%q", first.CopyPath, second.CopyPath)
	}
	if first.CopyPath == second.CopyPath {
		t.Fatalf("同一秒两次写的备份路径不得相同：%q", first.CopyPath)
	}
	for path, want := range map[string]string{first.CopyPath: "v0\n", second.CopyPath: "v1\n"} {
		got, err := os.ReadFile(path)
		if err != nil || string(got) != want {
			t.Fatalf("备份 %q 内容不符：got=%q want=%q err=%v", path, string(got), want, err)
		}
	}
	// 回滚链：第二次写的备份是 v1，第一次写的备份是 v0。
	if err := Restore(target, second.CopyPath); err != nil {
		t.Fatalf("回滚到第二次备份失败：%v", err)
	}
	if got, _ := os.ReadFile(target); string(got) != "v1\n" {
		t.Fatalf("回滚到第二次备份后内容 = %q，期望 v1", string(got))
	}
	if err := Restore(target, first.CopyPath); err != nil {
		t.Fatalf("回滚到第一次备份失败：%v", err)
	}
	if got, _ := os.ReadFile(target); string(got) != "v0\n" {
		t.Fatalf("回滚到第一次备份后内容 = %q，期望 v0", string(got))
	}
}

// TestWriteDeclaredSameSecondDoubleWriteRollback 覆盖声明层（E2E 的真实链路）：
// 同一秒两次 WriteDeclared 同一路径不得碰撞，且第二条备份可回滚到第一次写入的内容。
func TestWriteDeclaredSameSecondDoubleWriteRollback(t *testing.T) {
	decl, dir, events := declaredEnv(t)
	target := dir + "kore-site-x.conf"
	if err := os.WriteFile(target, []byte("v0\n"), 0o644); err != nil {
		t.Fatalf("预置旧文件失败：%v", err)
	}
	copyRoot := filepath.Join(t.TempDir(), "backups")
	clock := fixedClock()
	write := func(content string) Result {
		result, perr := WriteDeclared(DeclaredOptions{
			PluginID: "site", Actor: "admin", Action: decl, Name: "kore-site-x.conf",
			Content: []byte(content), CopyRoot: copyRoot, Auditor: okAuditor(events),
			Policy: pluginapi.DefaultFileWriteOptions(), DirOverride: dir,
			OwnerCheck: okOwnerCheck(nil), Now: clock,
		})
		if perr != nil {
			t.Fatalf("同一秒声明写失败（P1-2：回滚写备份碰撞）：%+v", perr)
		}
		return result
	}
	first := write(validVHost)
	second := write(secondVHost)
	if first.CopyPath == "" || second.CopyPath == "" {
		t.Fatalf("覆盖写必须产生备份：first=%q second=%q", first.CopyPath, second.CopyPath)
	}
	if first.CopyPath == second.CopyPath {
		t.Fatalf("同一秒两次声明写的备份路径不得相同：%q", first.CopyPath)
	}
	if got, err := os.ReadFile(first.CopyPath); err != nil || string(got) != "v0\n" {
		t.Fatalf("第一次写的备份内容不符：got=%q err=%v", string(got), err)
	}
	if got, err := os.ReadFile(second.CopyPath); err != nil || string(got) != validVHost {
		t.Fatalf("第二次写的备份内容不符：got=%q err=%v", string(got), err)
	}
	if err := Restore(target, second.CopyPath); err != nil {
		t.Fatalf("回滚到第二次备份失败：%v", err)
	}
	if got, _ := os.ReadFile(target); string(got) != validVHost {
		t.Fatalf("回滚到第二次备份后内容不符：%q", string(got))
	}
	if err := Restore(target, first.CopyPath); err != nil {
		t.Fatalf("回滚到第一次备份失败：%v", err)
	}
	if got, _ := os.ReadFile(target); string(got) != "v0\n" {
		t.Fatalf("回滚到第一次备份后内容不符：%q", string(got))
	}
}

// secondVHost 是第二份合法的 nginx.vhost.v1 片段（用于同秒第二次写）。
const secondVHost = "server {\n    listen 80;\n    server_name second.example.com;\n    root /var/www/second;\n}\n"
