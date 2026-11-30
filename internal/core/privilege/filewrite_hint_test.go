package privilege

import (
	"strings"
	"testing"

	"github.com/pengtang1024/kore/internal/core/filewrite"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件是 task-61 P2-2 的回归测试：受控写/删的响应 hint 必须按动作声明的类目后缀
// 生成。`.inc` 类目被拒时 hint 若仍写 `.conf`，排障会被引向错误方向。

// wafServerAction 是 server 类目（声明 `.inc` 后缀）的合法 file_write 声明。
func wafServerAction() pluginapi.RootAction {
	definition := pluginapi.FileWritePrefixClasses["nginx.waf.server.d"]
	return pluginapi.RootAction{
		ID: "waf-p1-server-write", WritesHost: true,
		Target: definition.Dir, Description: "写 WAF P1 执行面片段",
		FileWrite: &pluginapi.FileWrite{
			PrefixClass:   definition.PrefixClass,
			Mode:          definition.Mode,
			ContentPolicy: definition.ContentPolicy,
		},
	}
}

// TestFileWriteHintUsesClassSuffix 覆盖请求校验（E2E 真实返回 hint 的路径）与
// 错误映射两条路径：server 类目的 hint 必须含 `.inc`、不得含误导性的 `.conf`，
// 并保留「检查文件名」引导；未声明类目回退 `.conf`。
func TestFileWriteHintUsesClassSuffix(t *testing.T) {
	service := New(Options{FileWrite: &FileWriteOptions{Policy: pluginapi.DefaultFileWriteOptions()}})
	perr := service.validateFileWriteRequest(Request{
		PluginID: "waf", Action: wafServerAction(),
		Args: []string{"kore-waf-p1-server.conf"},
	})
	if perr == nil {
		t.Fatalf("server 类目写 .conf 必须被拒")
	}
	if perr.Code != pluginapi.E_INVALID {
		t.Fatalf("错误码 = %s，期望 E_INVALID", perr.Code)
	}
	hint := hintOf(t, perr)
	if !strings.Contains(hint, ".inc") {
		t.Fatalf("server 类目的 hint 必须包含类目后缀 .inc：%s", hint)
	}
	if strings.Contains(hint, ".conf") {
		t.Fatalf("server 类目的 hint 不得包含误导性的 .conf：%s", hint)
	}
	if !strings.Contains(hint, "检查文件名") {
		t.Fatalf("hint 必须保留「检查文件名」引导：%s", hint)
	}

	// 错误映射路径（写盘阶段被拒）同样按类目后缀生成。
	mapped := hintOf(t, fileWriteProtocolError(
		&filewrite.Error{Code: filewrite.CodeDeniedPath, Message: "x"}, wafServerAction().FileWrite))
	if !strings.Contains(mapped, ".inc") || strings.Contains(mapped, ".conf") {
		t.Fatalf("错误映射 hint 必须给 .inc 且不得含 .conf：%s", mapped)
	}

	// 未声明类目（nil 声明）回退 .conf：与内核 filewrite 的 DefaultSuffix 同口径。
	fallback := hintOf(t, fileWriteProtocolError(
		&filewrite.Error{Code: filewrite.CodeDeniedPath, Message: "x"}, nil))
	if !strings.Contains(fallback, ".conf") {
		t.Fatalf("未声明类目时 hint 应回退 .conf：%s", fallback)
	}
}

// TestFileDeleteHintUsesClassSuffix 覆盖删除侧：server 类目删除被拒同样给 `.inc`，
// 不得出现 `.conf`。
func TestFileDeleteHintUsesClassSuffix(t *testing.T) {
	definition := pluginapi.FileWritePrefixClasses["nginx.waf.server.d"]
	decl := &pluginapi.FileDelete{PrefixClass: definition.PrefixClass}
	hint := hintOf(t, fileDeleteProtocolError(
		&filewrite.Error{Code: filewrite.CodeDeniedPath, Message: "x"}, decl))
	if !strings.Contains(hint, ".inc") {
		t.Fatalf("server 类目删除 hint 必须包含 .inc：%s", hint)
	}
	if strings.Contains(hint, ".conf") {
		t.Fatalf("server 类目删除 hint 不得包含 .conf：%s", hint)
	}
	if !strings.Contains(hint, "检查文件名") {
		t.Fatalf("删除 hint 必须保留「检查文件名」引导：%s", hint)
	}
}
