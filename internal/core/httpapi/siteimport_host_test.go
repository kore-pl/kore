package httpapi

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

// 内核侧只保留「特权只读宿主适配」的测试：面板目录探测、自定义目录、
// 以及插件后端未装配时的失败口径。nginx 解析本身已迁到 site 插件（见该仓单测）。

func TestPickSiteImportTargetCustomDir(t *testing.T) {
	root := t.TempDir()
	confDir := filepath.Join(root, "vhost", "nginx")
	if err := os.MkdirAll(confDir, 0o755); err != nil {
		t.Fatalf("建目录失败: %v", err)
	}
	def, dir := pickSiteImportTarget(root, "bt")
	if def.ID != "bt" || dir != confDir {
		t.Fatalf("宝塔目录探测 = %s/%s，期望 bt/%s", def.ID, dir, confDir)
	}

	// 自动探测：给定 root 下没有面板标准目录时返回空，由 scanSiteImport 回落为「自定义目录」。
	empty := t.TempDir()
	def, dir = pickSiteImportTarget(empty, "")
	if def.ID != "" || dir != "" {
		t.Fatalf("无面板目录时应返回空，实际 %s/%s", def.ID, dir)
	}
}

func TestDetectSiteImportSourcesShape(t *testing.T) {
	got := detectSiteImportSources(t.TempDir())
	if len(got) != len(siteImportPanels) {
		t.Fatalf("detected = %d 条，期望 %d 条（宝塔 + 1Panel）", len(got), len(siteImportPanels))
	}
	for _, src := range got {
		if src.Panel == "" || src.Label == "" {
			t.Fatalf("探测结果字段缺失: %+v", src)
		}
	}
}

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

func TestSiteImportScanRequiresBackend(t *testing.T) {
	srv := newTestServer()
	rec := serve(t, srv, http.MethodGet, siteImportScanPath+"?root="+t.TempDir())
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("插件后端未装配时状态码 = %d，期望 500；body=%s", rec.Code, rec.Body.String())
	}
}
