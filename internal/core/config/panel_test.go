package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestPanelWebPluginIDsParse 验证 panel.web_plugin_ids 按序解析。
func TestPanelWebPluginIDsParse(t *testing.T) {
	path := writeConfig(t, t.TempDir(), "panel:\n  web_plugin_ids:\n    - panel-web\n    - panel-desktop\n")
	snap, _, err := loadFile(t, path)
	if err != nil {
		t.Fatalf("加载失败: %v", err)
	}
	got := snap.Panel.WebPluginIDs
	if len(got) != 2 || got[0] != "panel-web" || got[1] != "panel-desktop" {
		t.Fatalf("panel.web_plugin_ids = %v，期望 [panel-web panel-desktop]", got)
	}
}

// TestPanelWebPluginIDsDefaultEmpty 验证默认空列表：不配置时 /plugin-assets/ 不开放。
func TestPanelWebPluginIDsDefaultEmpty(t *testing.T) {
	snap, _, err := loadFile(t, filepath.Join(t.TempDir(), "absent.yaml"))
	if err != nil {
		t.Fatalf("加载失败: %v", err)
	}
	if len(snap.Panel.WebPluginIDs) != 0 {
		t.Fatalf("默认应为空列表，实际 %v", snap.Panel.WebPluginIDs)
	}
}

// TestPanelWebPluginIDsInvalid 验证允许列表元素的硬边界校验。
func TestPanelWebPluginIDsInvalid(t *testing.T) {
	tests := []struct {
		name string
		yaml string
		want string
	}{
		{name: "空元素", yaml: "panel:\n  web_plugin_ids: [\"\"]\n", want: "不能为空"},
		{name: "路径分隔符", yaml: "panel:\n  web_plugin_ids: [\"../panel-web\"]\n", want: "路径分隔符"},
		{name: "反斜杠", yaml: "panel:\n  web_plugin_ids: [\"..\\\\panel-web\"]\n", want: "路径分隔符"},
		{name: "双点", yaml: "panel:\n  web_plugin_ids: [\"..\"]\n", want: ".."},
		{name: "首尾空白", yaml: "panel:\n  web_plugin_ids: [\" panel-web\"]\n", want: "首尾空白"},
		{name: "重复", yaml: "panel:\n  web_plugin_ids: [panel-web, panel-web]\n", want: "重复"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, _, err := loadFile(t, writeConfig(t, t.TempDir(), tt.yaml))
			if err == nil {
				t.Fatalf("期望校验失败（%s），实际通过", tt.want)
			}
			if !strings.Contains(err.Error(), tt.want) {
				t.Fatalf("错误信息 %q 未包含 %q", err.Error(), tt.want)
			}
		})
	}
}

// TestReloadPanelWebPluginIDsIsCold 验证允许列表是信任边界开关：SIGHUP 不热更、
// 保留旧值并 WARN 需重启（httpapi 构造时固化）。
func TestReloadPanelWebPluginIDsIsCold(t *testing.T) {
	dir := t.TempDir()
	path := writeConfig(t, dir, "panel:\n  web_plugin_ids: [panel-web]\n")
	old, _, err := loadFile(t, path)
	if err != nil {
		t.Fatalf("初始加载失败: %v", err)
	}
	if err := os.WriteFile(path, []byte("panel:\n  web_plugin_ids: [panel-desktop]\n"), 0o600); err != nil {
		t.Fatalf("改写配置失败: %v", err)
	}
	next, warnings, err := old.Reload(Options{FlagPath: path, Logger: testLogger()})
	if err != nil {
		t.Fatalf("重载失败: %v", err)
	}
	if len(next.Panel.WebPluginIDs) != 1 || next.Panel.WebPluginIDs[0] != "panel-web" {
		t.Fatalf("冷字段应保留旧值 [panel-web]，实际 %v", next.Panel.WebPluginIDs)
	}
	found := false
	for _, w := range warnings {
		if w.Key == "panel.web_plugin_ids" && strings.Contains(w.Message, "不可热更") {
			found = true
		}
	}
	if !found {
		t.Fatalf("缺少 panel.web_plugin_ids 的不可热更 WARN: %v", warnings)
	}
}
