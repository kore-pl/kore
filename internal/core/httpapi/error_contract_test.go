package httpapi

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 协议错误码单一真源路径（相对仓库根）：文档在 docs/，常量在嵌套 module pkg/pluginapi。
// 用源码扫描而不是手写清单，新增错误码漏登记会直接变红。
const (
	protocolDocRel     = "docs/PLUGIN-PROTOCOL.md"
	pluginapiErrorsRel = "pkg/pluginapi/errors.go"
)

var (
	// errorConstPattern 匹配 errors.go 的 `E_XXX = "E_XXX"` 常量声明行（跳过注释）。
	errorConstPattern = regexp.MustCompile(`(?m)^\s*(E_[A-Z0-9_]+)\s*=\s*"E_[A-Z0-9_]+"`)
	// docErrorRowPattern 匹配 §9 表格行：| E_XXX | 400 | 含义 | 处置 |。
	docErrorRowPattern = regexp.MustCompile(`^\|\s*(E_[A-Z0-9_]+)\s*\|\s*(\d{3})\s*\|`)
)

// TestErrorCodeSingleSourceConsistency 断言 errors.go 与 PLUGIN-PROTOCOL §9 双向一致，
// 且每个错误码经 statusFor 映射出的 HTTP 状态与文档表格逐项相等。
func TestErrorCodeSingleSourceConsistency(t *testing.T) {
	root := repoRoot(t)
	source, err := os.ReadFile(filepath.Join(root, pluginapiErrorsRel))
	if err != nil {
		t.Fatalf("读 errors.go 失败: %v", err)
	}
	doc, err := os.ReadFile(filepath.Join(root, protocolDocRel))
	if err != nil {
		t.Fatalf("读 PLUGIN-PROTOCOL.md 失败: %v", err)
	}

	constants := map[string]bool{}
	for _, m := range errorConstPattern.FindAllStringSubmatch(string(source), -1) {
		constants[m[1]] = true
	}
	if len(constants) == 0 {
		t.Fatal("errors.go 未解析出任何 E_* 常量，测试本身失效")
	}

	rows := docErrorRows(t, string(doc))
	for code := range constants {
		status, ok := rows[code]
		if !ok {
			t.Fatalf("errors.go 的 %s 未登记到 PLUGIN-PROTOCOL §9 错误码表（单一真源缺口）", code)
		}
		if got := strconv.Itoa(statusFor(code)); got != status {
			t.Fatalf("%s 的 HTTP 映射 = %s，文档 §9 = %s（statusFor 与协议不一致）", code, got, status)
		}
	}
	// 反向：文档先行的码也必须在 SDK 常量表里，客户端才能引用。
	for code := range rows {
		if !constants[code] {
			t.Fatalf("PLUGIN-PROTOCOL §9 的 %s 未在 pkg/pluginapi/errors.go 定义", code)
		}
	}
}

// TestELimitContract 锁定 E_LIMIT 的语义：413 + Retry-After 退避重试，且必须进协议表。
func TestELimitContract(t *testing.T) {
	if got := statusFor(pluginapi.E_LIMIT); got != http.StatusRequestEntityTooLarge {
		t.Fatalf("statusFor(E_LIMIT) = %d，期望 413", got)
	}
	root := repoRoot(t)
	doc, err := os.ReadFile(filepath.Join(root, protocolDocRel))
	if err != nil {
		t.Fatalf("读 PLUGIN-PROTOCOL.md 失败: %v", err)
	}
	rows := docErrorRows(t, string(doc))
	status, ok := rows[pluginapi.E_LIMIT]
	if !ok {
		t.Fatal("PLUGIN-PROTOCOL §9 缺少 E_LIMIT 行")
	}
	if status != "413" {
		t.Fatalf("E_LIMIT 的 HTTP 映射 = %s，期望 413", status)
	}
	if !strings.Contains(rowText(t, string(doc), pluginapi.E_LIMIT), "Retry-After") {
		t.Fatal("E_LIMIT 的调用方处置未给出 Retry-After 退避重试")
	}
}

// repoRoot 从测试进程工作目录向上定位仓库根（含 go.mod 与 pkg/pluginapi/errors.go），
// 避免依赖 go test 的启动目录口径。
func repoRoot(t *testing.T) string {
	t.Helper()
	dir, err := os.Getwd()
	if err != nil {
		t.Fatalf("取工作目录失败: %v", err)
	}
	for {
		_, goModErr := os.Stat(filepath.Join(dir, "go.mod"))
		_, sdkErr := os.Stat(filepath.Join(dir, pluginapiErrorsRel))
		if goModErr == nil && sdkErr == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			t.Fatalf("从 %s 向上未找到仓库根（go.mod + %s）", dir, pluginapiErrorsRel)
		}
		dir = parent
	}
}

// docErrorRows 解析 §9 错误码表，返回 code → HTTP 状态码。
func docErrorRows(t *testing.T, doc string) map[string]string {
	t.Helper()
	rows := map[string]string{}
	for _, line := range strings.Split(protocolErrorSection(t, doc), "\n") {
		m := docErrorRowPattern.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		rows[m[1]] = m[2]
	}
	if len(rows) == 0 {
		t.Fatal("PLUGIN-PROTOCOL §9 未解析出错误码行，测试本身失效")
	}
	return rows
}

// protocolErrorSection 截取 `## 9. 错误码` 到下一个二级标题之间的正文。
func protocolErrorSection(t *testing.T, doc string) string {
	t.Helper()
	const marker = "\n## 9. 错误码"
	start := strings.Index(doc, marker)
	if start < 0 {
		t.Fatal("PLUGIN-PROTOCOL 未找到 §9 错误码章节")
	}
	rest := doc[start+len(marker):]
	if end := strings.Index(rest, "\n## "); end >= 0 {
		rest = rest[:end]
	}
	return rest
}

// rowText 返回 §9 中包含指定错误码的表格行原文。
func rowText(t *testing.T, doc, code string) string {
	t.Helper()
	for _, line := range strings.Split(protocolErrorSection(t, doc), "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "| "+code+" ") {
			return line
		}
	}
	t.Fatalf("PLUGIN-PROTOCOL §9 未找到 %s 行", code)
	return ""
}
