package pluginapi

import (
	"strings"
	"testing"
)

// hostsAction 构造一条合法的 hosts 块写动作。
func hostsAction() RootAction {
	return RootAction{
		ID:          "hosts-block-write",
		WritesHost:  true,
		Target:      "/etc/hosts",
		Description: "写 /etc/hosts 受控块",
		FileBlockWrite: &FileBlockWrite{
			PathClass:     "hosts",
			Mode:          FileBlockModeRoot0644,
			ContentPolicy: ContentPolicyHostsLines,
		},
	}
}

// fstabAction 构造一条合法的 fstab 块写动作。
func fstabAction() RootAction {
	return RootAction{
		ID:          "fstab-block-write",
		WritesHost:  true,
		Target:      "/etc/fstab",
		Description: "写 /etc/fstab 受控块",
		FileBlockWrite: &FileBlockWrite{
			PathClass:     "fstab",
			Mode:          FileBlockModeRoot0644,
			ContentPolicy: ContentPolicyFstabLines,
		},
	}
}

// TestValidateRootActionBlockWrite 覆盖 block_write 的跨字段一致性与互斥。
func TestValidateRootActionBlockWrite(t *testing.T) {
	if err := ValidateRootAction(hostsAction()); err != nil {
		t.Fatalf("合法 hosts 动作被拒：%v", err)
	}
	if err := ValidateRootAction(fstabAction()); err != nil {
		t.Fatalf("合法 fstab 动作被拒：%v", err)
	}

	cases := []struct {
		name   string
		mutate func(*RootAction)
		want   string
	}{
		{"未知类别", func(a *RootAction) { a.FileBlockWrite.PathClass = "passwd" }, "path_class"},
		{"模式不符", func(a *RootAction) { a.FileBlockWrite.Mode = "0600" }, "mode"},
		{"策略不符", func(a *RootAction) { a.FileBlockWrite.ContentPolicy = ContentPolicySSHDropin }, "content_policy"},
		{"max_bytes 放大", func(a *RootAction) { a.FileBlockWrite.MaxBytes = 64 * 1024 }, "max_bytes"},
		{"max_bytes 为负", func(a *RootAction) { a.FileBlockWrite.MaxBytes = -1 }, "不能为负"},
		{"target 非目标文件", func(a *RootAction) { a.Target = "/etc/hosts.d" }, "target"},
		{"缺 writes_host", func(a *RootAction) { a.WritesHost = false }, "writes_host"},
		{"声明 argv", func(a *RootAction) { a.Argv = []string{"/bin/true"} }, "不得声明 argv"},
		{"超时越界", func(a *RootAction) { a.TimeoutS = 999 }, "timeout_s"},
		{"与 file_write 同声明", func(a *RootAction) {
			a.FileWrite = &FileWrite{PrefixClass: "nginx.conf.d", Mode: FileWriteModeRoot0644, ContentPolicy: ContentPolicyNginxVHost}
		}, "只能有一种文件语义"},
		{"与 file_delete 同声明", func(a *RootAction) {
			a.FileDelete = &FileDelete{PrefixClass: "nginx.conf.d"}
		}, "只能有一种文件语义"},
	}
	for _, tc := range cases {
		action := hostsAction()
		tc.mutate(&action)
		err := ValidateRootAction(action)
		if err == nil {
			t.Fatalf("%s：应被拒绝", tc.name)
		}
		if !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("%s：错误未包含 %q：%v", tc.name, tc.want, err)
		}
	}
}

// TestBlockWriteContentPolicyHosts 覆盖 hosts.lines.v1 的正反例。
func TestBlockWriteContentPolicyHosts(t *testing.T) {
	decl := hostsAction().FileBlockWrite
	good := []string{
		"10.0.0.1 web1\n",
		"10.0.0.1 web1 db1", // 末尾无换行也合法
		"127.0.0.1 localhost\n::1 localhost6\n",
	}
	for _, content := range good {
		if err := ValidateFileBlockWriteContent(decl, []byte(content)); err != nil {
			t.Fatalf("合法 hosts 块体被拒 %q：%v", content, err)
		}
	}
	bad := map[string]string{
		"空块":      "",
		"空行":      "10.0.0.1 web1\n\n10.0.0.2 web2\n",
		"IP 非法":   "999.1.1.1 web1\n",
		"缺主机名":    "10.0.0.1\n",
		"行内注释":    "10.0.0.1 web1 # note\n",
		"主机名字符非法": "10.0.0.1 web_1\n",
		"控制字符":    "10.0.0.1 web1\x01\n",
	}
	for name, content := range bad {
		if err := ValidateFileBlockWriteContent(decl, []byte(content)); err == nil {
			t.Fatalf("%s：应被拒绝 %q", name, content)
		}
	}
}

// TestBlockWriteContentPolicyFstab 覆盖 fstab.lines.v1 的正反例。
func TestBlockWriteContentPolicyFstab(t *testing.T) {
	decl := fstabAction().FileBlockWrite
	good := []string{
		"/dev/sdb1 /data ext4 defaults,noatime 0 2\n",
		"UUID=1234-abcd /mnt/disk xfs rw,nofail 0 0\n",
		"/swapfile none swap defaults 0 0\n",
	}
	for _, content := range good {
		if err := ValidateFileBlockWriteContent(decl, []byte(content)); err != nil {
			t.Fatalf("合法 fstab 块体被拒 %q：%v", content, err)
		}
	}
	bad := map[string]string{
		"字段不足":      "/dev/sdb1 /data ext4 defaults 0\n",
		"挂载根目录":     "/dev/sdb1 / ext4 defaults 0 1\n",
		"未知 fstype": "/dev/sdb1 /data ntfs defaults 0 2\n",
		"未知选项":      "/dev/sdb1 /data ext4 defaults,exec 0 2\n",
		"dump 非 0":  "/dev/sdb1 /data ext4 defaults 1 2\n",
		"pass 越界":   "/dev/sdb1 /data ext4 defaults 0 3\n",
		"相对挂载点":     "/dev/sdb1 data ext4 defaults 0 2\n",
		"device 非法": "/dev/../sdb1 /data ext4 defaults 0 2\n",
		"空行":        "/dev/sdb1 /data ext4 defaults 0 2\n\n",
	}
	for name, content := range bad {
		if err := ValidateFileBlockWriteContent(decl, []byte(content)); err == nil {
			t.Fatalf("%s：应被拒绝 %q", name, content)
		}
	}
}

// TestFileBlockPath 锁定目标文件来自类别定义，不接受插件输入。
func TestFileBlockPath(t *testing.T) {
	path, err := FileBlockPath(hostsAction().FileBlockWrite)
	if err != nil {
		t.Fatalf("解析 hosts 路径失败：%v", err)
	}
	if path != "/etc/hosts" {
		t.Fatalf("hosts 路径不符：%q", path)
	}
	if _, err := FileBlockPath(&FileBlockWrite{PathClass: "shadow", Mode: FileBlockModeRoot0644, ContentPolicy: ContentPolicyHostsLines}); err == nil {
		t.Fatalf("未知 path_class 应被拒绝")
	}
}
