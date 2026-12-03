package filewrite

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// blockTestAction 构造一条 hosts 块写动作声明。
func blockTestAction() pluginapi.RootAction {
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

// TestMergeBlockAppend 覆盖无既有块时的追加。
func TestMergeBlockAppend(t *testing.T) {
	merged, err := MergeBlock(nil, "sysconfig", []byte("10.0.0.1 web1\n"))
	if err != nil {
		t.Fatalf("追加失败：%v", err)
	}
	want := "# kore:begin sysconfig\n10.0.0.1 web1\n# kore:end sysconfig\n"
	if string(merged) != want {
		t.Fatalf("追加结果不符：\n got %q\nwant %q", merged, want)
	}

	// 已有内容无尾换行：Join 会补分隔符，标记仍独占一行。
	merged, err = MergeBlock([]byte("127.0.0.1 localhost"), "sysconfig", []byte("10.0.0.1 web1"))
	if err != nil {
		t.Fatalf("追加到无尾换行文件失败：%v", err)
	}
	want = "127.0.0.1 localhost\n# kore:begin sysconfig\n10.0.0.1 web1\n# kore:end sysconfig\n"
	if string(merged) != want {
		t.Fatalf("无尾换行追加结果不符：\n got %q\nwant %q", merged, want)
	}
}

// TestMergeBlockReplacePreservesOutside 覆盖替换：标记外字节逐字保留。
func TestMergeBlockReplacePreservesOutside(t *testing.T) {
	existing := "127.0.0.1 localhost\n# kore:begin sysconfig\nOLD LINE\n# kore:end sysconfig\n10.0.0.9 keep\n"
	merged, err := MergeBlock([]byte(existing), "sysconfig", []byte("10.0.0.1 new1\n10.0.0.2 new2\n"))
	if err != nil {
		t.Fatalf("替换失败：%v", err)
	}
	want := "127.0.0.1 localhost\n# kore:begin sysconfig\n10.0.0.1 new1\n10.0.0.2 new2\n# kore:end sysconfig\n10.0.0.9 keep\n"
	if string(merged) != want {
		t.Fatalf("替换结果不符：\n got %q\nwant %q", merged, want)
	}

	// 另一个插件的块逐字保留。
	other := "# kore:begin ssh-guard\nX\n# kore:end ssh-guard\n"
	merged, err = MergeBlock([]byte(other), "sysconfig", []byte("10.0.0.1 web1\n"))
	if err != nil {
		t.Fatalf("追加到含他人块的文件失败：%v", err)
	}
	if !strings.HasPrefix(string(merged), other) {
		t.Fatalf("他人块被改动：%q", merged)
	}
}

// TestMergeBlockConflicts 覆盖多块 / 未闭合 / 标记变形 / 伪造嵌套。
func TestMergeBlockConflicts(t *testing.T) {
	cases := map[string]string{
		"多块":   "# kore:begin sysconfig\nA\n# kore:end sysconfig\n# kore:begin sysconfig\nB\n# kore:end sysconfig\n",
		"未闭合":  "# kore:begin sysconfig\nA\n",
		"顺序颠倒": "# kore:end sysconfig\nA\n# kore:begin sysconfig\n",
		"标记变形": "# kore:begin Sysconfig\nA\n# kore:end Sysconfig\n",
	}
	for name, existing := range cases {
		if _, err := MergeBlock([]byte(existing), "sysconfig", []byte("10.0.0.1 web1\n")); err == nil {
			t.Fatalf("%s：应报冲突", name)
		} else if perr, ok := err.(*Error); !ok || perr.Code != CodeConflict {
			t.Fatalf("%s：应为 E_CONFLICT，实际 %v", name, err)
		}
	}
	// 块体伪造嵌套标记必须拒绝。
	if _, err := MergeBlock(nil, "sysconfig", []byte("# kore:begin x\n")); err == nil {
		t.Fatalf("块体含标记前缀应被拒绝")
	}
}

// blockWriteOpts 组装一次写入临时路径的块写参数。
func blockWriteOpts(t *testing.T, target string, content string) BlockWriteOptions {
	t.Helper()
	return BlockWriteOptions{
		PluginID:     "sysconfig",
		Actor:        "admin",
		Action:       blockTestAction(),
		Content:      []byte(content),
		CopyRoot:     filepath.Join(t.TempDir(), "backups"),
		PathOverride: target,
		Auditor:      func(AuditEvent) error { return nil },
		OwnerCheck:   func(string, os.FileMode) error { return nil },
	}
}

// TestWriteBlockCreatesAndReplaces 覆盖落盘、二次替换、整文件备份与原子写。
func TestWriteBlockCreatesAndReplaces(t *testing.T) {
	target := filepath.Join(t.TempDir(), "hosts")
	first, err := WriteBlock(blockWriteOpts(t, target, "10.0.0.1 web1\n"))
	if err != nil {
		t.Fatalf("首次块写失败：%v", err)
	}
	if first.PreviousExists || first.CopyPath != "" {
		t.Fatalf("新文件不应有备份：%+v", first)
	}
	info, statErr := os.Stat(target)
	if statErr != nil {
		t.Fatalf("目标未落盘：%v", statErr)
	}
	if info.Mode().Perm() != 0o644 {
		t.Fatalf("权限应为 0644，实际 %#o", info.Mode().Perm())
	}
	content, _ := os.ReadFile(target)
	if !strings.Contains(string(content), "# kore:begin sysconfig\n10.0.0.1 web1\n# kore:end sysconfig\n") {
		t.Fatalf("块内容不符：%q", content)
	}

	second, err := WriteBlock(blockWriteOpts(t, target, "10.0.0.2 web2\n"))
	if err != nil {
		t.Fatalf("二次块写失败：%v", err)
	}
	if !second.PreviousExists || second.CopyPath == "" {
		t.Fatalf("覆盖写必须备份：%+v", second)
	}
	if _, statErr := os.Stat(second.CopyPath); statErr != nil {
		t.Fatalf("备份不存在：%v", statErr)
	}
	content, _ = os.ReadFile(target)
	if strings.Contains(string(content), "web1") || !strings.Contains(string(content), "web2") {
		t.Fatalf("替换后内容不符：%q", content)
	}
	if strings.Count(string(content), "# kore:begin sysconfig") != 1 {
		t.Fatalf("替换后标记应唯一：%q", content)
	}
}

// TestWriteBlockRejectsSymlink 覆盖符号链接目标拒绝。
func TestWriteBlockRejectsSymlink(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "hosts")
	if err := os.Symlink(filepath.Join(dir, "other"), target); err != nil {
		t.Skipf("创建符号链接失败：%v", err)
	}
	_, err := WriteBlock(blockWriteOpts(t, target, "10.0.0.1 web1\n"))
	perr, ok := err.(*Error)
	if !ok || perr.Code != CodeSymlink {
		t.Fatalf("符号链接目标应为 E_SYMLINK，实际 %v", err)
	}
}

// TestWriteBlockSerializesSameTarget 覆盖同一目标并发写：最终只有一个块且内容完整。
func TestWriteBlockSerializesSameTarget(t *testing.T) {
	target := filepath.Join(t.TempDir(), "hosts")
	var wg sync.WaitGroup
	errs := make(chan error, 16)
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			body := "10.0.0." + string(rune('1'+index%9)) + " web" + string(rune('a'+index)) + "\n"
			if _, err := WriteBlock(blockWriteOpts(t, target, body)); err != nil {
				errs <- err
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("并发块写失败：%v", err)
	}
	content, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("读取目标失败：%v", err)
	}
	if strings.Count(string(content), "# kore:begin sysconfig") != 1 ||
		strings.Count(string(content), "# kore:end sysconfig") != 1 {
		t.Fatalf("并发后标记应唯一且闭合：%q", content)
	}
}
