package pluginapi_test

import (
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件覆盖内容策略 nginx.vhost.v2 的**可测规格**（ADR-0068 §3.2 / §8 P1-K2）：
// 唯一固定 include 的存在性/唯一性/位置，以及「提取后委托 v1」的等价性。

// vhostV2SingleServer 是 v2 的最小正例：TLS 之后、root 之前、任何 return/rewrite 之前的固定 include。
const vhostV2SingleServer = `server {
    listen 443 ssl;
    server_name a.example.com;
    ssl_certificate /var/lib/kore/ssl/a.pem;
    ssl_certificate_key /var/lib/kore/ssl/a.key;
    include /etc/nginx/conf.d/kore-waf-*.inc;
    root /var/www/a.example.com;
    index index.html;
}
`

// vhostV2MultiServer 是 v2 的多 server 正例：force_https 场景（80→443 跳转 server + 443 server）
// 每个 server 都必须各自引入一次固定 include（ADR-0068 §3.2 第 1 条 / §3.9 覆盖度门）。
const vhostV2MultiServer = `server {
    listen 80;
    server_name a.example.com;
    include /etc/nginx/conf.d/kore-waf-*.inc;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl;
    server_name a.example.com;
    ssl_certificate /var/lib/kore/ssl/a.pem;
    ssl_certificate_key /var/lib/kore/ssl/a.key;
    include /etc/nginx/conf.d/kore-waf-*.inc;
    root /var/www/a.example.com;
}
`

// vhostV2Include 是固定 include 行（测试内复用，语义与 pluginapi.NginxWAFP1IncludeDirective 一致）。
const vhostV2Include = "    include /etc/nginx/conf.d/kore-waf-*.inc;"

// TestNginxVHostV2CanonicalPositive 锁定 v2 正例：策略层 + 统一入口 + 请求层都必须通过。
func TestNginxVHostV2CanonicalPositive(t *testing.T) {
	policy := testNginxPolicy()
	for name, content := range map[string]string{
		"单 server":    vhostV2SingleServer,
		"多 server":    vhostV2MultiServer,
		"无 TLS":       "server {\n    listen 80;\n    server_name a.example.com;\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n    root /var/www/a.example.com;\n}\n",
		"零缩进 include": "server {\n    listen 80;\n    server_name a.example.com;\ninclude /etc/nginx/conf.d/kore-waf-*.inc;\n    root /var/www/a.example.com;\n}\n",
	} {
		if err := pluginapi.ValidateNginxVHostV2Fragment([]byte(content), policy); err != nil {
			t.Fatalf("%s 应通过：%v", name, err)
		}
	}
	decl := pluginapi.FileWrite{
		PrefixClass:   "nginx.site.v2.conf.d",
		Mode:          pluginapi.FileWriteModeRoot0644,
		ContentPolicy: pluginapi.ContentPolicyNginxVHostV2,
	}
	opts := pluginapi.DefaultFileWriteOptions()
	opts.Nginx = policy
	if err := pluginapi.ValidateFileWriteContent(&decl, []byte(vhostV2SingleServer), opts); err != nil {
		t.Fatalf("v2 正例在统一入口应通过：%v", err)
	}
	action := pluginapi.RootAction{
		ID: "site-v2-vhost-write", FileWrite: &decl, WritesHost: true,
		Target: "/etc/nginx/conf.d/", Description: "写站点 vhost 片段（含 WAF P1 固定 include）",
	}
	if err := pluginapi.ValidateFileWriteRequest("site", action, "kore-site-a.example.com.conf", []byte(vhostV2SingleServer), opts); err != nil {
		t.Fatalf("v2 正例在请求层应通过：%v", err)
	}
}

// TestNginxVHostV2RejectMatrix 覆盖 include 契约的拒绝侧：缺失 / 重复 / 变形 / 位置错。
func TestNginxVHostV2RejectMatrix(t *testing.T) {
	policy := testNginxPolicy()
	tests := []struct {
		name    string
		content string
		want    string
	}{
		{"缺 include", "server {\n    listen 80;\n    server_name a.example.com;\n    root /var/www/a.example.com;\n}\n", "缺少固定 include"},
		{"重复 include", "server {\n" + vhostV2Include + "\n" + vhostV2Include + "\n    listen 80;\n    server_name a.example.com;\n    root /var/www/a.example.com;\n}\n", "固定 include"},
		{"多 server 中一个缺 include", strings.Replace(vhostV2MultiServer, vhostV2Include+"\n", "", 1), "缺少固定 include"},
		{"路径非固定", "server {\n    listen 80;\n    server_name a.example.com;\n    include /etc/nginx/conf.d/kore-waf-p1.inc;\n    root /var/www/a.example.com;\n}\n", "无条件拒绝"},
		{"带引号", "server {\n    listen 80;\n    server_name a.example.com;\n    include \"/etc/nginx/conf.d/kore-waf-*.inc\";\n    root /var/www/a.example.com;\n}\n", "无条件拒绝"},
		{"与其它指令同行", "server {\n    listen 80; include /etc/nginx/conf.d/kore-waf-*.inc;\n    server_name a.example.com;\n    root /var/www/a.example.com;\n}\n", "无条件拒绝"},
		{"多一个参数", "server {\n    listen 80;\n    server_name a.example.com;\n    include /etc/nginx/conf.d/kore-waf-*.inc /tmp/x;\n    root /var/www/a.example.com;\n}\n", "无条件拒绝"},
		{"变量路径", "server {\n    listen 80;\n    server_name a.example.com;\n    include /etc/nginx/conf.d/$x.inc;\n    root /var/www/a.example.com;\n}\n", "无条件拒绝"},
		{"顶层 include", "include /etc/nginx/conf.d/kore-waf-*.inc;\nserver {\n    listen 80;\n}\n", "无条件拒绝"},
		{"location 内 include", "server {\n    listen 80;\n    server_name a.example.com;\n    location / {\n        include /etc/nginx/conf.d/kore-waf-*.inc;\n    }\n    root /var/www/a.example.com;\n}\n", "无条件拒绝"},
		{"include 在 root 之后", "server {\n    listen 80;\n    server_name a.example.com;\n    root /var/www/a.example.com;\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n}\n", "必须在 root 之前"},
		{"include 在 server_name 之前", "server {\n    listen 80;\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n    server_name a.example.com;\n    root /var/www/a.example.com;\n}\n", "listen / server_name / TLS 指令之后"},
		{"include 在 TLS 之前", "server {\n    listen 443 ssl;\n    server_name a.example.com;\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n    ssl_certificate /var/lib/kore/ssl/a.pem;\n    ssl_certificate_key /var/lib/kore/ssl/a.key;\n    root /var/www/a.example.com;\n}\n", "listen / server_name / TLS 指令之后"},
		{"include 在 return 之后", "server {\n    listen 80;\n    server_name a.example.com;\n    return 301 https://$host$request_uri;\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n}\n", "必须早于该 server 内任何 return"},
		{"include 在 rewrite 之后", "server {\n    listen 80;\n    server_name a.example.com;\n    location / {\n        if (!-e $request_filename) {\n            rewrite ^ /index.php last;\n        }\n    }\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n    root /var/www/a.example.com;\n}\n", "必须早于该 server 内任何 rewrite"},
		{"v1 规则仍生效（access_log）", "server {\n    listen 80;\n    server_name a.example.com;\n" + vhostV2Include + "\n    access_log /tmp/x;\n    root /var/www/a.example.com;\n}\n", "无条件拒绝"},
		{"v1 规则仍生效（root /）", "server {\n    listen 80;\n    server_name a.example.com;\n" + vhostV2Include + "\n    root /;\n}\n", "拒绝 /"},
		{"v1 结构仍生效（http 块）", "http {\n    server {\n        listen 80;\n" + vhostV2Include + "\n    }\n}\n", "不支持的块指令"},
		{"空片段", "", "至少需要一个 server"},
	}
	for _, testCase := range tests {
		testCase := testCase
		t.Run(testCase.name, func(t *testing.T) {
			err := pluginapi.ValidateNginxVHostV2Fragment([]byte(testCase.content), policy)
			if err == nil {
				t.Fatalf("期望拒绝（%s），实际通过：%q", testCase.name, testCase.content)
			}
			if !strings.Contains(err.Error(), testCase.want) {
				t.Fatalf("错误信息 %q 不含 %q", err.Error(), testCase.want)
			}
		})
	}
}

// TestNginxVHostV2DelegatesToV1 锁定「v2 = v1 + 唯一固定 include」：
// 同一份内容去掉固定 include 行后，v1 的结论与 v2 完全一致（接受↔接受、拒绝↔拒绝），
// 且剥离 include 不改变错误行号（行数守恒）。
func TestNginxVHostV2DelegatesToV1(t *testing.T) {
	policy := testNginxPolicy()
	base := "server {\n    listen 80;\n    server_name a.example.com;\n    " + strings.TrimSpace(vhostV2Include) + "\n    root /var/www/a.example.com;\n"
	cases := []struct {
		name      string
		tail      string
		wantError string
	}{
		{"合法", "}\n", ""},
		{"缺分号", "}\n    listen 81\n", "缺少 ;"},
		{"禁止指令", "    access_log /tmp/x;\n}\n", "无条件拒绝"},
		{"root 越界", "}\n    root /;\n", "拒绝 /"},
		{"if 在 server 内", "    if (!-e $request_filename) {\n    }\n}\n", "只允许出现在 location 内"},
	}
	for _, testCase := range cases {
		testCase := testCase
		t.Run(testCase.name, func(t *testing.T) {
			content := base + testCase.tail
			v2Err := pluginapi.ValidateNginxVHostV2Fragment([]byte(content), policy)
			// 用空行替换（不是删除）：行数守恒，才能比较「含行号」的错误串是否完全一致。
			stripped := strings.Replace(content, "    "+strings.TrimSpace(vhostV2Include)+"\n", "\n", 1)
			v1Err := pluginapi.ValidateNginxVHostFragment([]byte(stripped), policy)
			if testCase.wantError == "" {
				if v2Err != nil || v1Err != nil {
					t.Fatalf("期望两侧都通过：v2=%v v1=%v", v2Err, v1Err)
				}
				return
			}
			if v2Err == nil || v1Err == nil {
				t.Fatalf("期望两侧都拒绝：v2=%v v1=%v", v2Err, v1Err)
			}
			if v2Err.Error() != v1Err.Error() {
				t.Fatalf("v2 必须原样透传 v1 的结论（含行号）：\nv2=%v\nv1=%v", v2Err, v1Err)
			}
		})
	}
}

// TestNginxVHostV2LineNumbersPreserved 锁定「把 include 行替换为空行」而不是删除行：
// 委托后错误的行号必须仍是原始文件里的行号（删行会让报告行号整体上移）。
func TestNginxVHostV2LineNumbersPreserved(t *testing.T) {
	content := "server {\n    listen 80;\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n    server_name a.example.com;\n    root /;\n}\n"
	err := pluginapi.ValidateNginxVHostV2Fragment([]byte(content), testNginxPolicy())
	if err == nil {
		t.Fatal("root / 必须被拒")
	}
	if !strings.Contains(err.Error(), "第 5 行") {
		t.Fatalf("错误行号必须是原始文件的第 5 行（include 行被替换为空行而不是删除），实际：%v", err)
	}
}

// TestNginxVHostV2IncludeLiteral 锁定固定 include 的字面量（site 渲染与内核校验共用同一来源）。
func TestNginxVHostV2IncludeLiteral(t *testing.T) {
	if pluginapi.NginxWAFP1IncludePath != "/etc/nginx/conf.d/kore-waf-*.inc" {
		t.Fatalf("NginxWAFP1IncludePath = %q", pluginapi.NginxWAFP1IncludePath)
	}
	if pluginapi.NginxWAFP1IncludeDirective != "include /etc/nginx/conf.d/kore-waf-*.inc;" {
		t.Fatalf("NginxWAFP1IncludeDirective = %q", pluginapi.NginxWAFP1IncludeDirective)
	}
	// `.inc` 后缀是承重设计：conf.d 的 http include 只匹配 `*.conf`（ADR-0068 §9 T15），
	// 因此执行面文件不会被 http 上下文自动加载（那里 `if` 非法、会 exit 1）。
	if !strings.HasSuffix(pluginapi.NginxWAFP1IncludePath, ".inc") {
		t.Fatalf("固定 include 的 glob 必须以 .inc 结尾：%q", pluginapi.NginxWAFP1IncludePath)
	}
}

// FuzzValidateNginxVHostV2 断言解析器对任意输入都不 panic（ADR-0068 §3.11）。
func FuzzValidateNginxVHostV2(f *testing.F) {
	for _, seed := range []string{
		vhostV2SingleServer,
		vhostV2MultiServer,
		"",
		"server {\n    include /etc/nginx/conf.d/kore-waf-*.inc;\n}\n",
		"server {\n    listen 80;\n}\n",
		"}}};;;{{{",
		"\x00\xff\xfe",
		"include /etc/nginx/conf.d/kore-waf-*.inc;\nserver {\n}\n",
	} {
		f.Add([]byte(seed))
	}
	policy := testNginxPolicy()
	f.Fuzz(func(t *testing.T, data []byte) {
		_ = pluginapi.ValidateNginxVHostV2Fragment(data, policy)
	})
}
