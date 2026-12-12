package pluginapi_test

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// dirProvisionAction 是合法的第五种声明基线（ADR-0079 方案 A）。
// 无 argv、writes_host=false，三个字段都取协议常量。
func dirProvisionAction() pluginapi.RootAction {
	return pluginapi.RootAction{
		ID:          "site-dir-provision",
		Description: "预置站点目录",
		DirProvision: &pluginapi.DirProvision{
			TargetTemplate: pluginapi.DirProvisionTargetTemplate,
			Mode:           pluginapi.DirProvisionMode,
			OwnerSource:    pluginapi.DirProvisionOwnerSourcePluginIdentity,
		},
	}
}

// dirProvisionFileWriteAction 是合法的 file_write 基线（用于互斥反例）。
func dirProvisionFileWriteAction() pluginapi.RootAction {
	return pluginapi.RootAction{
		ID:         "vhost-write",
		WritesHost: true,
		Target:     "/etc/nginx/conf.d/",
		FileWrite: &pluginapi.FileWrite{
			PrefixClass:   "nginx.conf.d",
			Mode:          pluginapi.FileWriteModeRoot0644,
			ContentPolicy: pluginapi.ContentPolicyNginxVHost,
		},
	}
}

// dirProvisionBlockWriteAction 是合法的 block_write 基线（用于互斥反例）。
func dirProvisionBlockWriteAction() pluginapi.RootAction {
	return pluginapi.RootAction{
		ID:         "hosts-block-write",
		WritesHost: true,
		Target:     "/etc/hosts",
		FileBlockWrite: &pluginapi.FileBlockWrite{
			PathClass:     "hosts",
			Mode:          pluginapi.FileBlockModeRoot0644,
			ContentPolicy: pluginapi.ContentPolicyHostsLines,
		},
	}
}

// TestValidateRootActionDirProvision 表驱动锁定第五种声明的接受/拒绝口径。
// 每条用例在 -v 下输出 ACCEPT / REJECT 原文，供验收报告逐条引用。
func TestValidateRootActionDirProvision(t *testing.T) {
	cases := []struct {
		name    string
		action  pluginapi.RootAction
		wantErr string // 空串表示期望通过
	}{
		{name: "合法 dir_provision 声明通过", action: dirProvisionAction()},
		{name: "合法 dir_provision 带合法 timeout 通过", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.TimeoutS = pluginapi.MaxRootTimeoutS
			return a
		}()},
		// ---- 与四种旧声明互斥：旧声明单独存在时不误伤 ----
		{name: "旧声明 argv 单独存在不误伤", action: minimalRootAction()},
		{name: "旧声明 file_write 单独存在不误伤", action: dirProvisionFileWriteAction()},
		{name: "旧声明 file_delete 单独存在不误伤", action: fileDeleteAction()},
		{name: "旧声明 block_write 单独存在不误伤", action: dirProvisionBlockWriteAction()},
		// ---- target 模板逃逸 ----
		{name: "target 含 ..", wantErr: "不得含 ..", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.TargetTemplate = "<install>/sites/../config"
			return a
		}()},
		{name: "target 指向 /var/www", wantErr: "不得是绝对路径", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.TargetTemplate = "/var/www/<domain>"
			return a
		}()},
		{name: "target 指向 /etc", wantErr: "不得是绝对路径", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.TargetTemplate = "/etc/<domain>"
			return a
		}()},
		{name: "target 指向 /tmp 逃逸", wantErr: "不得是绝对路径", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.TargetTemplate = "/tmp/<domain>"
			return a
		}()},
		{name: "target 含软链特征", wantErr: "软链特征", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.TargetTemplate = "<install>/sites/<domain>->/etc"
			return a
		}()},
		{name: "target 含控制字符", wantErr: "含控制字符", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.TargetTemplate = "<install>/sites/<dom\nain>"
			return a
		}()},
		// ---- mode 位 ----
		{name: "mode setuid 4755", wantErr: "三位八进制", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.Mode = "4755"
			return a
		}()},
		{name: "mode setgid 2755", wantErr: "三位八进制", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.Mode = "2755"
			return a
		}()},
		{name: "mode sticky 1755", wantErr: "三位八进制", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.Mode = "1755"
			return a
		}()},
		{name: "mode 非三位八进制 0888", wantErr: "三位八进制", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.Mode = "0888"
			return a
		}()},
		{name: "mode 三位但非 0755（0777）", wantErr: "固定 0755", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.Mode = "0777"
			return a
		}()},
		// ---- 跨字段互斥 / 属主 / 账本 ----
		{name: "writes_host=true 拒绝", wantErr: "writes_host=false", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.WritesHost = true
			a.Target = "<install>/sites/<domain>"
			return a
		}()},
		{name: "同时声明 argv 拒绝", wantErr: "不得声明 argv", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.Argv = []string{"mkdir", "-p", "/tmp/x"}
			return a
		}()},
		{name: "同时声明 file_write 拒绝", wantErr: "不能同时声明", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.FileWrite = dirProvisionFileWriteAction().FileWrite
			a.WritesHost = true
			return a
		}()},
		{name: "owner_source=root 拒绝", wantErr: "只接受", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.DirProvision.OwnerSource = "root"
			return a
		}()},
		{name: "声明 purge_op 拒绝", wantErr: "不得声明 purge_op", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.PurgeOp = &pluginapi.PurgeOp{Kind: pluginapi.PurgeKindFileRemove, Args: []string{"/etc/x"}}
			return a
		}()},
		{name: "timeout 越界拒绝", wantErr: "超出", action: func() pluginapi.RootAction {
			a := dirProvisionAction()
			a.TimeoutS = 301
			return a
		}()},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := pluginapi.ValidateRootAction(tc.action)
			switch {
			case tc.wantErr == "" && err != nil:
				t.Fatalf("ACCEPT %s: 期望通过，实际被拒: %v", tc.name, err)
			case tc.wantErr != "" && err == nil:
				t.Fatalf("REJECT %s: 期望拒绝(%q)，实际通过", tc.name, tc.wantErr)
			case tc.wantErr != "" && !strings.Contains(err.Error(), tc.wantErr):
				t.Fatalf("REJECT %s: 错误 %q 不含 %q", tc.name, err.Error(), tc.wantErr)
			}
			if tc.wantErr == "" {
				t.Logf("ACCEPT %s", tc.name)
				return
			}
			t.Logf("REJECT %s: %s", tc.name, err.Error())
		})
	}
}

// TestValidateDirProvisionDomain 锁定请求 args[0] 的 domain 段形状。
// domain 是不透明参数：只校验形状，不进内核词表（G-01）。
func TestValidateDirProvisionDomain(t *testing.T) {
	cases := []struct {
		name    string
		domain  string
		wantErr string
	}{
		{name: "合法域名", domain: "example.com"},
		{name: "合法单标签", domain: "site01"},
		{name: "合法下划线与连字符", domain: "my_site-1"},
		{name: "空 domain 拒绝", domain: "", wantErr: "不能为空"},
		{name: "domain 含斜杠拒绝", domain: "a/b", wantErr: "不得含斜杠"},
		{name: "domain 含反斜杠拒绝", domain: "a\\b", wantErr: "不得含斜杠"},
		{name: "domain 为 .. 拒绝", domain: "..", wantErr: "不得为"},
		{name: "domain 为 . 拒绝", domain: ".", wantErr: "不得为"},
		{name: "domain 含 .. 拒绝", domain: "a..b", wantErr: "不得为"},
		{name: "domain 含控制字符拒绝", domain: "a\nb", wantErr: "含控制字符"},
		{name: "domain 含中文拒绝", domain: "站点", wantErr: "必须匹配"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := pluginapi.ValidateDirProvisionDomain(tc.domain)
			switch {
			case tc.wantErr == "" && err != nil:
				t.Fatalf("ACCEPT domain=%q: %v", tc.domain, err)
			case tc.wantErr != "" && err == nil:
				t.Fatalf("REJECT domain=%q: 期望拒绝(%q)，实际通过", tc.domain, tc.wantErr)
			case tc.wantErr != "" && !strings.Contains(err.Error(), tc.wantErr):
				t.Fatalf("REJECT domain=%q: 错误 %q 不含 %q", tc.domain, err.Error(), tc.wantErr)
			}
			if tc.wantErr == "" {
				t.Logf("ACCEPT domain=%q", tc.domain)
				return
			}
			t.Logf("REJECT domain=%q: %s", tc.domain, err.Error())
		})
	}
}

// TestDirProvisionNoOwnerField 锁定「不接受属主名」：JSON 里试图写 owner=root 时
// 该键被结构体丢弃（encoding/json 默认忽略未知字段），可控的只有 owner_source，
// 而它只接受 plugin_identity。属主由内核按当前插件身份派生（R2）。
func TestDirProvisionNoOwnerField(t *testing.T) {
	const raw = "{\"id\":\"site-dir-provision\",\"writes_host\":false," +
		"\"dir_provision\":{\"target_template\":\"<install>/sites/<domain>\"," +
		"\"mode\":\"0755\",\"owner_source\":\"plugin_identity\",\"owner\":\"root\"}}"
	var action pluginapi.RootAction
	if err := json.Unmarshal([]byte(raw), &action); err != nil {
		t.Fatalf("json.Unmarshal: %v", err)
	}
	if err := pluginapi.ValidateRootAction(action); err != nil {
		t.Fatalf("合法声明被拒（owner 键应被丢弃）: %v", err)
	}
	blob, err := json.Marshal(action.DirProvision)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	if strings.Contains(string(blob), "\"owner\"") {
		t.Fatalf("dir_provision 不应有 owner 字段: %s", blob)
	}
	for _, key := range []string{"target_template", "mode", "owner_source"} {
		if !strings.Contains(string(blob), "\""+key+"\"") {
			t.Fatalf("dir_provision JSON 缺少字段 %q: %s", key, blob)
		}
	}
	t.Logf("ACCEPT owner 键被丢弃；实际字段: %s", blob)
}
