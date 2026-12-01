package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件是 task-190「site-rewrite 内联生效」的内核侧真验证：
//
//  1. **正向**：site 插件渲染出的含内联伪静态块的 vhost（testdata/*.conf）必须通过
//     内核自己的内容策略校验器 `pluginapi.ValidateNginxVHostV2Fragment`；
//  2. **反向**：旧方案（vhost include 一个 rewrite `.inc`）必须被内核拒绝——这就是
//     0.11.0 结构性妥协「规则写了但不生效」的根因，本文件把它钉成回归断言；
//  3. **危险面**：内联块里混入 include / access_log / 越界 root / 本机 8787 反代 /
//     非法 if 条件，内核校验器必须逐条拒绝；
//  4. **接线**：New() 里 `registerSiteRewrite()` 真的把 3 条 REST 路由注册进了主 mux。
//
// fixture 与插件渲染同源：kore-plugin-site 的
// TestRenderVHostMatchesKernelGoldens 断言 renderVHost(state) 逐字节等于这些文件；
// 本文件断言这些文件逐条通过内核校验器。两端合起来才是「渲染出来的东西一定能过内核」，
// 而不是各测各的人肉副本。

const (
	siteRewriteTestdataDir = "testdata"
	// inlineRewriteBegin / End 是插件渲染的受管块标记（与 kore-plugin-site/render.go 逐字一致）。
	inlineRewriteBegin = "# >>> kore-site:rewrite-custom >>>"
	inlineRewriteEnd   = "# <<< kore-site:rewrite-custom <<<"
)

// siteRewriteKernelPolicy 是测试用内容策略：站点根 /var/www/、证书目录取 fixture 的
// 前缀 /etc/kore-test/ssl/（只是形状校验，不读文件）。
func siteRewriteKernelPolicy() pluginapi.NginxPolicy {
	policy := pluginapi.DefaultNginxPolicy()
	policy.SiteRootPrefixes = []string{"/var/www/"}
	policy.CertPrefixes = []string{"/etc/kore-test/ssl/"}
	return policy
}

// readSiteRewriteGolden 读一个 golden fixture。
func readSiteRewriteGolden(t *testing.T, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(siteRewriteTestdataDir, name))
	if err != nil {
		t.Fatalf("读取 fixture %s 失败: %v", name, err)
	}
	return string(data)
}

// replaceInlineRewriteBlock 把 golden 里的内联伪静态块体替换成 given（保留标记行）。
// 用于构造「同一位置、不同内容」的反例，证明失败确实由块内规则触发。
func replaceInlineRewriteBlock(t *testing.T, content, given string) string {
	t.Helper()
	begin := strings.Index(content, inlineRewriteBegin)
	end := strings.Index(content, inlineRewriteEnd)
	if begin < 0 || end < begin {
		t.Fatalf("fixture 缺少内联伪静态块标记")
	}
	return content[:begin] + inlineRewriteBegin + "\n" + given + "\n" +
		strings.TrimLeft(content[end:], " \t")
}

// TestSiteRewriteInlineVHostPassesKernelValidator 是 task-190 的核心正向证据。
func TestSiteRewriteInlineVHostPassesKernelValidator(t *testing.T) {
	cases := []string{
		// 常规迁移向规则（location = /old-path/ + location /news/ 的 rewrite + redirect）。
		"site-rewrite-inline-vhost.conf",
		// 自带 location /：if (!-e $request_filename) + rewrite + try_files。
		"site-rewrite-inline-vhost-root.conf",
		// force_https：两个 server 块各一条固定 WAF include，自定义块仍在 root 之前。
		"site-rewrite-inline-vhost-tls.conf",
	}
	policy := siteRewriteKernelPolicy()
	for _, name := range cases {
		t.Run(name, func(t *testing.T) {
			content := readSiteRewriteGolden(t, name)
			// 先确认 fixture 确实含内联规则，避免「校验器通过了一个空壳」的假绿。
			if !strings.Contains(content, inlineRewriteBegin) {
				t.Fatalf("fixture 缺少内联伪静态受管块标记，不能证明内联方案：\n%s", content)
			}
			if err := pluginapi.ValidateNginxVHostV2Fragment([]byte(content), policy); err != nil {
				t.Fatalf("内核校验器拒绝了 site 渲染的 vhost：%v\n--- fixture ---\n%s", err, content)
			}
		})
	}
}

// TestSiteRewriteOldIncludeApproachRejected 钉死 0.11.0 结构性妥协的根因。
//
// 「规则写进 .inc、vhost include 它」在内核 v2 策略下必然失败：v2 只剥离唯一固定的
// WAF include，其余 include 交给 v1 的「无条件拒绝 include」。因此 site 只能内联，
// 这条测试就是那个结论的可执行证据。
func TestSiteRewriteOldIncludeApproachRejected(t *testing.T) {
	content := readSiteRewriteGolden(t, "site-rewrite-inline-vhost.conf")
	old := replaceInlineRewriteBlock(t, content,
		"    include /etc/nginx/conf.d/kore-site-inline.example.com.rewrite.inc;")
	err := pluginapi.ValidateNginxVHostV2Fragment([]byte(old), siteRewriteKernelPolicy())
	if err == nil {
		t.Fatalf("旧方案（vhost include rewrite .inc）竟然过了内核校验：\n%s", old)
	}
	if !strings.Contains(err.Error(), "include") {
		t.Fatalf("错误应点名 include 被拒，实际: %v", err)
	}
}

// TestSiteRewriteDangerousInlineRulesRejected 逐条证明危险规则过不了内核闸门。
func TestSiteRewriteDangerousInlineRulesRejected(t *testing.T) {
	base := readSiteRewriteGolden(t, "site-rewrite-inline-vhost.conf")
	cases := []struct {
		name string
		body string
		want string
	}{
		{
			name: "include 任意文件",
			body: "    location /evil/ {\n        include /etc/passwd;\n    }",
			want: "include",
		},
		{
			name: "access_log 任意写",
			body: "    access_log /etc/cron.d/kore;",
			want: "access_log",
		},
		{
			name: "load_module 代码注入",
			body: "    load_module modules/x.so;",
			want: "load_module",
		},
		{
			name: "root 越界",
			body: "    location /evil/ {\n        root /etc;\n    }",
			want: "站点根",
		},
		{
			name: "反代到 kore 本机端口",
			body: "    location /evil/ {\n        proxy_pass http://127.0.0.1:8787;\n    }",
			want: "8787",
		},
		{
			name: "if 条件非白名单形态",
			body: "    location /evil/ {\n        if ($arg_x) {\n            return 404;\n        }\n    }",
			want: "if 条件只允许",
		},
	}
	policy := siteRewriteKernelPolicy()
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			content := replaceInlineRewriteBlock(t, base, tc.body)
			err := pluginapi.ValidateNginxVHostV2Fragment([]byte(content), policy)
			if err == nil {
				t.Fatalf("危险规则未被内核拒绝：%s\n%s", tc.name, content)
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("错误未点名 %q，实际: %v", tc.want, err)
			}
		})
	}
}

// TestSiteRewriteRouteRegisteredByNew 证明接线真的生效（不是只有 handler 文件）。
//
// 用 ServeMux.Handler 取匹配到的 pattern：空 pattern = 没有这条路由。
func TestSiteRewriteRouteRegisteredByNew(t *testing.T) {
	srv := newTestServer()
	cases := []struct {
		method  string
		path    string
		pattern string
	}{
		{http.MethodGet, "/api/v1/sites/example.com/rewrite", "GET /api/v1/sites/{domain}/rewrite"},
		{http.MethodPut, "/api/v1/sites/example.com/rewrite", "PUT /api/v1/sites/{domain}/rewrite"},
		{http.MethodDelete, "/api/v1/sites/example.com/rewrite", "DELETE /api/v1/sites/{domain}/rewrite"},
	}
	for _, tc := range cases {
		request := httptest.NewRequest(tc.method, tc.path, nil)
		_, pattern := srv.mux.Handler(request)
		if pattern != tc.pattern {
			t.Fatalf("%s %s 路由未注册：匹配 pattern=%q，期望 %q（检查 New() 里 registerSiteRewrite() 是否在位）",
				tc.method, tc.path, pattern, tc.pattern)
		}
	}
}
