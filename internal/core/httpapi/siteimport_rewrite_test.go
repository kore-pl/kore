package httpapi

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// writeRewriteFixture 写一个 rewrite 文件（自动建父目录）。
func writeRewriteFixture(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("建目录 %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("写文件 %s: %v", path, err)
	}
}

// btRewriteRoot 造一棵宝塔面板目录树：vhost/rewrite/<domain>.conf。
func btRewriteRoot(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	dir := filepath.Join(root, "vhost", "rewrite")
	writeRewriteFixture(t, filepath.Join(dir, "demo.kore.test.conf"),
		"location / {\n    try_files $uri $uri/ /index.html;\n}\n")
	writeRewriteFixture(t, filepath.Join(dir, "php.kore.test.conf"),
		"location / {\n    if (!-e $request_filename) {\n        rewrite ^/news/(.*)$ /articles/$1.html last;\n    }\n}\n")
	writeRewriteFixture(t, filepath.Join(dir, "broken.kore.test.conf"),
		"location /x/ {\n    include /etc/passwd;\n}\n")
	writeRewriteFixture(t, filepath.Join(dir, "empty.kore.test.conf"), "  \n")
	writeRewriteFixture(t, filepath.Join(dir, "bad_domain.conf"), "location / {\n}\n")
	return root
}

// TestScanRewriteImportBTPanel 覆盖宝塔目录定位、域名映射、校验状态与跳过原因。
func TestScanRewriteImportBTPanel(t *testing.T) {
	root := btRewriteRoot(t)
	body, err := scanRewriteImport(context.Background(), root, "bt")
	if err != nil {
		t.Fatalf("扫描失败: %v", err)
	}
	if body.Panel != "bt" || body.PanelLabel != "宝塔面板" {
		t.Fatalf("面板识别错误: %+v", body)
	}
	if body.Scanned != 4 || body.Total != 4 {
		t.Fatalf("scanned=%d total=%d，期望 4 / 4（%+v）", body.Scanned, body.Total, body.Skipped)
	}
	byDomain := map[string]rewriteImportSite{}
	for _, site := range body.Sites {
		byDomain[site.Domain] = site
	}
	demo, ok := byDomain["demo.kore.test"]
	if !ok || !demo.Valid || demo.Status != "can" || demo.Lines != 3 {
		t.Fatalf("demo 站点解析不符合预期: %+v", demo)
	}
	broken, ok := byDomain["broken.kore.test"]
	if !ok || broken.Valid || broken.Status != "danger" || len(broken.Issues) == 0 {
		t.Fatalf("含 include 的站点应标记为危险: %+v", broken)
	}
	if !strings.Contains(broken.Issues[0].Reason, "include") {
		t.Fatalf("危险原因应点名 include: %+v", broken.Issues)
	}
	empty, ok := byDomain["empty.kore.test"]
	if !ok || empty.Status != "empty" || empty.Importable {
		t.Fatalf("空规则文件应标记为 empty 且不可迁移: %+v", empty)
	}
	if len(body.Skipped) != 1 || !strings.Contains(body.Skipped[0].Path, "bad_domain.conf") {
		t.Fatalf("非法域名文件应跳过: %+v", body.Skipped)
	}
	if body.Importable != 2 {
		t.Fatalf("importable=%d，期望 2（demo / php）", body.Importable)
	}
}

// TestScanRewriteImportOnePanelV2 覆盖 1Panel v2 的 www/sites/<domain>/rewrite 布局。
func TestScanRewriteImportOnePanelV2(t *testing.T) {
	root := t.TempDir()
	writeRewriteFixture(t, filepath.Join(root, "www", "sites", "panel.kore.test", "rewrite", "panel.kore.test.conf"),
		"location / {\n    try_files $uri $uri/ /index.html;\n}\n")
	body, err := scanRewriteImport(context.Background(), root, "1panel")
	if err != nil {
		t.Fatalf("扫描失败: %v", err)
	}
	if body.Panel != "1panel" || body.Total != 1 {
		t.Fatalf("1Panel 扫描结果不符合预期: panel=%s total=%d skipped=%+v", body.Panel, body.Total, body.Skipped)
	}
	if body.Sites[0].Domain != "panel.kore.test" || !body.Sites[0].Valid {
		t.Fatalf("1Panel 站点映射错误: %+v", body.Sites[0])
	}
}

// TestScanRewriteImportCustomDir 覆盖用户直接填 rewrite 目录（自定义目录）。
func TestScanRewriteImportCustomDir(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "my-rewrites")
	writeRewriteFixture(t, filepath.Join(dir, "custom.kore.test.conf"),
		"location = /old/ {\n    return 301 /new/;\n}\n")
	body, err := scanRewriteImport(context.Background(), dir, "")
	if err != nil {
		t.Fatalf("扫描失败: %v", err)
	}
	if body.Panel != "generic" || body.Total != 1 || body.Sites[0].Domain != "custom.kore.test" {
		t.Fatalf("自定义目录扫描错误: %+v", body)
	}
}

// TestValidateMigrateRewriteAcceptsWhitelist 覆盖白名单正例（与 site 插件同口径）。
func TestValidateMigrateRewriteAcceptsWhitelist(t *testing.T) {
	cases := []string{
		"location / {\n    try_files $uri $uri/ /index.html;\n}\n",
		"location = /old-path/ {\n    return 301 /new-path/;\n}\n",
		"location /news/ {\n    rewrite ^/news/(.*)$ /articles/$1.html last;\n}\n",
		"location / {\n    if (!-e $request_filename) {\n        rewrite ^/(.*)$ /index.php?$1 last;\n    }\n}\n",
		"# 注释\nlocation /x/ {\n    return 404;\n}\n",
		"location /x/ {\n    return 301 \"/a#b\";\n}\n",
	}
	for _, text := range cases {
		lines, issues := validateMigrateRewrite(text)
		if len(issues) != 0 {
			t.Fatalf("白名单正例被拒: %q\nissues=%+v", text, issues)
		}
		if len(lines) == 0 {
			t.Fatalf("白名单正例返回空行: %q", text)
		}
	}
}

// TestValidateMigrateRewriteRejectsDanger 覆盖危险指令 / 词法边界 / 结构错误的拒绝面。
func TestValidateMigrateRewriteRejectsDanger(t *testing.T) {
	cases := []struct {
		name string
		text string
		want string
	}{
		{"include", "location /x/ {\n    include /etc/passwd;\n}\n", "include"},
		{"proxy_pass", "location / {\n    proxy_pass http://127.0.0.1:8787;\n}\n", "proxy_pass"},
		{"root", "location / {\n    root /etc;\n}\n", "root"},
		{"absolute-path", "location /x/ {\n    return 301 /etc/passwd;\n}\n", "绝对文件系统路径"},
		{"traversal", "location /../etc/ {\n    return 404;\n}\n", "路径穿越"},
		{"compound-var", "location / {\n    rewrite ^/(.*)$ /index.php?x=${host} last;\n}\n", "${}"},
		{"hash-mid-token", "location /x/#frag {\n    return 404;\n}\n", "# 只能出现在 token 起点"},
		{"quote-mid-token", "location /x/ {\n    rewrite ^/a\"b$ /c last;\n}\n", "未加引号的 token 中出现引号"},
		{"brace-mid-token", "location ~ ^/a{2,3}$ {\n    return 404;\n}\n", "块符号"},
		{"if-arg", "location / {\n    if ($arg_x) {\n        return 404;\n    }\n}\n", "if 条件只允许"},
		{"unclosed", "location / {\n    try_files $uri =404;\n", "块未闭合"},
		{"bad-context", "rewrite ^/a /b last;\n", "不允许出现在 server 内"},
		{"bad-return", "location /x/ {\n    return 200 /ok;\n}\n", "带目标的 return 只允许"},
		{"bad-try-files", "location / {\n    try_files $uri /x =200;\n}\n", "4xx/5xx"},
		{"too-many-lines", strings.Repeat("# x\n", 101), "行超过上限"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, issues := validateMigrateRewrite(tc.text)
			if len(issues) == 0 {
				t.Fatalf("危险文本未被拒: %q", tc.text)
			}
			for _, issue := range issues {
				if strings.Contains(issue.Reason, tc.want) {
					return
				}
			}
			t.Fatalf("拒绝原因不含 %q: %+v", tc.want, issues)
		})
	}
}

// TestNormalizeRewriteTextIdempotent 验证回读比对的规范化口径（重复应用是幂等的）。
func TestNormalizeRewriteTextIdempotent(t *testing.T) {
	in := "\r\n  \r\nlocation / {   \r\n    try_files $uri $uri/ /index.html;  \r\n}\r\n\r\n"
	got := normalizeRewriteText(in)
	want := "location / {\n    try_files $uri $uri/ /index.html;\n}"
	if got != want {
		t.Fatalf("规范化结果 = %q，期望 %q", got, want)
	}
	if normalizeRewriteText(got) != got {
		t.Fatal("规范化必须幂等")
	}
}
