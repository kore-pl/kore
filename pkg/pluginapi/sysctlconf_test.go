package pluginapi

import (
	"strings"
	"testing"
)

// TestHostSysctlClassTargets 锁定 ADR-0073 §3.4 的类别形状：
// 两个对外名共享同一目录/后缀/策略，且目录本就在既有 AllowedPrefixesV1 内。
func TestHostSysctlClassTargets(t *testing.T) {
	for _, name := range []string{"sysctl.conf.d", "host.sysctl.d"} {
		t.Run(name, func(t *testing.T) {
			class, ok := FileWritePrefixClasses[name]
			if !ok {
				t.Fatalf("类别 %q 不在 FileWritePrefixClasses 内", name)
			}
			if class.Dir != "/etc/sysctl.d/" {
				t.Fatalf("类别 %q 的 Dir = %q，期望 /etc/sysctl.d/", name, class.Dir)
			}
			if class.Suffix != ".conf" {
				t.Fatalf("类别 %q 的 Suffix = %q，期望 .conf", name, class.Suffix)
			}
			if class.ContentPolicy != ContentPolicyHostSysctl {
				t.Fatalf("类别 %q 的 ContentPolicy = %q，期望 %q", name, class.ContentPolicy, ContentPolicyHostSysctl)
			}
			if !class.PluginNamePrefix {
				t.Fatalf("类别 %q 必须要求 kore-<plugin>- 前缀", name)
			}
		})
	}
	// /etc/sysctl.d/ 本就在内核 AllowedPrefixesV1 内（见 internal/core/filewrite/filewrite.go:53）
	// → 新增类别不会扩大全局白名单。这里断言 Dir 是那个既有目录（字面量锁定），
	// 不 import internal/core/filewrite（那会造成 pluginapi → 内核的反向依赖）。
	if class := FileWritePrefixClasses["sysctl.conf.d"]; class.Dir != "/etc/sysctl.d/" {
		t.Fatalf("sysctl.conf.d 必须指向既有白名单目录 /etc/sysctl.d/，当前 %q", class.Dir)
	}
}

// TestHostSysctlFragmentLegal 覆盖合法内容：注释、空行、多个白名单键。
func TestHostSysctlFragmentLegal(t *testing.T) {
	content := []byte("# kore sysconfig managed; do not edit\n\n" +
		"net.core.somaxconn = 1024\n" +
		"vm.swappiness=10\n" +
		"fs.file-max = 102400\n")
	if err := ValidateHostSysctlFragment(content); err != nil {
		t.Fatalf("合法 sysctl 片段应通过：%v", err)
	}
	decl := &FileWrite{PrefixClass: "host.sysctl.d", ContentPolicy: ContentPolicyHostSysctl}
	if err := ValidateFileWriteContent(decl, content, DefaultFileWriteOptions()); err != nil {
		t.Fatalf("file_write 分派应通过：%v", err)
	}
}

// TestHostSysctlFragmentRejects 覆盖拒绝面：提权键、注入、越界、路径、空内容。
func TestHostSysctlFragmentRejects(t *testing.T) {
	cases := []struct {
		name    string
		content string
	}{
		{"提权键 core_pattern", "kernel.core_pattern=/tmp/%e\n"},
		{"转发开关", "net.ipv4.ip_forward=1\n"},
		{"未白名单键", "net.core.unknown=1\n"},
		{"越界值", "vm.swappiness=101\n"},
		{"负值", "net.core.somaxconn=-1\n"},
		{"shell 注入", "fs.file-max=1;rm -rf /\n"},
		{"反引号", "fs.file-max=`id`\n"},
		{"路径值", "fs.file-max=/etc/passwd\n"},
		{"多行中夹带危险键", "# ok\nvm.swappiness=10\nkernel.core_pattern=/tmp/x\n"},
		{"只有注释", "# nothing here\n"},
		{"空内容", ""},
		{"超多有效行", strings.Repeat("vm.swappiness=10\n", maxHostSysctlLines+1)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if err := ValidateHostSysctlFragment([]byte(tc.content)); err == nil {
				t.Fatalf("应拒绝 sysctl 片段：%q", tc.content)
			}
		})
	}
}
