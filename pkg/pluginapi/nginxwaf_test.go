package pluginapi_test

import (
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// wafDecl 返回一条合法的 nginx WAF file_write 声明（ADR-0062 §3.1）。
func wafDecl() pluginapi.FileWrite {
	return pluginapi.FileWrite{
		PrefixClass:   "nginx.waf.conf.d",
		Mode:          pluginapi.FileWriteModeRoot0644,
		ContentPolicy: pluginapi.ContentPolicyNginxWAF,
	}
}

// wafADR84Fragment 是 ADR-0062 §8.4 的基准正例，**逐字**复制（含中文 marker 注释）。
// 该片段已在 nginx:alpine 1.31.9 容器内 `nginx -t` exit 0（ADR §7 V1）。
const wafADR84Fragment = `# kore-waf-cc v1 — 由 kore-plugin-waf 生成（受控写 nginx.waf.conf.d / nginx.waf.v1）
limit_req_zone  $binary_remote_addr zone=kore_waf_cc:10m  rate=10r/s;
limit_conn_zone $binary_remote_addr zone=kore_waf_conn:10m;
limit_req  zone=kore_waf_cc burst=20 nodelay;
limit_conn kore_waf_conn 50;
limit_req_status  429;
limit_conn_status 503;
`

const (
	wafReqZoneLine  = "limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=10r/s;"
	wafConnZoneLine = "limit_conn_zone $binary_remote_addr zone=kore_waf_conn:10m;"
	wafReqLine      = "limit_req zone=kore_waf_cc;"
	wafConnLine     = "limit_conn kore_waf_conn 50;"
)

// wafFragment 用换行拼接指令并补结尾换行（片段形态与插件渲染一致）。
func wafFragment(lines ...string) string {
	return strings.Join(lines, "\n") + "\n"
}

// wafRateFragment 构造 rate 边界用例：zone 定义 + 一条引用它的 limit_req。
func wafRateFragment(rate string) string {
	return wafFragment("limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate="+rate+";", wafReqLine)
}

// wafBurstFragment 构造 burst 边界用例。
func wafBurstFragment(burst string) string {
	return wafFragment(wafReqZoneLine, "limit_req zone=kore_waf_cc burst="+burst+";")
}

// wafConnLimitFragment 构造 limit_conn 数量边界用例。
func wafConnLimitFragment(limit string) string {
	return wafFragment(wafReqZoneLine, wafReqLine, wafConnZoneLine, "limit_conn kore_waf_conn "+limit+";")
}

// wafZoneSizeFragment 构造 zone 大小边界用例。
func wafZoneSizeFragment(size string) string {
	return wafFragment(
		"limit_req_zone $binary_remote_addr zone=kore_waf_cc:"+size+" rate=10r/s;",
		wafReqLine,
	)
}

// TestNginxWAFADR84Positive 锁定 ADR-0062 §8.4 正例：协议层 + 请求层都必须通过。
func TestNginxWAFADR84Positive(t *testing.T) {
	if err := pluginapi.ValidateNginxWAFFragment([]byte(wafADR84Fragment)); err != nil {
		t.Fatalf("ADR-0062 §8.4 正例应通过：%v", err)
	}
	decl := wafDecl()
	opts := pluginapi.DefaultFileWriteOptions()
	if err := pluginapi.ValidateFileWriteContent(&decl, []byte(wafADR84Fragment), opts); err != nil {
		t.Fatalf("ADR-0062 §8.4 正例在统一入口应通过：%v", err)
	}
	action := pluginapi.RootAction{
		ID: "waf-conf-write", FileWrite: &decl, WritesHost: true,
		Target: "/etc/nginx/conf.d/", Description: "写 nginx WAF 限流片段",
	}
	if err := pluginapi.ValidateFileWriteRequest("waf", action, "kore-waf-cc.conf", []byte(wafADR84Fragment), opts); err != nil {
		t.Fatalf("ADR-0062 §8.4 正例在请求层应通过：%v", err)
	}
}

// TestNginxWAFClassRegistration 锁定 nginx.waf.conf.d 类目（ADR-0062 §3.1）：
// 目录 / 后缀 / 权限 / 属主 / 插件前缀 / 策略 / 上限，以及「声明与类别强绑定」。
func TestNginxWAFClassRegistration(t *testing.T) {
	class, ok := pluginapi.FileWritePrefixClasses["nginx.waf.conf.d"]
	if !ok {
		t.Fatal("缺少 nginx.waf.conf.d 类目（ADR-0062 §3.1）")
	}
	if class.Dir != "/etc/nginx/conf.d/" {
		t.Fatalf("Dir = %q，期望 /etc/nginx/conf.d/", class.Dir)
	}
	if class.Suffix != ".conf" {
		t.Fatalf("Suffix = %q，期望 .conf", class.Suffix)
	}
	if class.Mode != pluginapi.FileWriteModeRoot0644 {
		t.Fatalf("Mode = %q，期望 %q", class.Mode, pluginapi.FileWriteModeRoot0644)
	}
	if class.Owner != "root:root" {
		t.Fatalf("Owner = %q，期望 root:root", class.Owner)
	}
	if !class.PluginNamePrefix {
		t.Fatal("PluginNamePrefix 必须为 true（强制 kore-waf-*.conf）")
	}
	if class.ContentPolicy != pluginapi.ContentPolicyNginxWAF {
		t.Fatalf("ContentPolicy = %q，期望 %q", class.ContentPolicy, pluginapi.ContentPolicyNginxWAF)
	}
	if class.MaxBytes != 32*1024 {
		t.Fatalf("MaxBytes = %d，期望 %d", class.MaxBytes, 32*1024)
	}
	if pluginapi.ContentPolicyNginxWAF != "nginx.waf.v1" {
		t.Fatalf("策略名 = %q，期望 nginx.waf.v1", pluginapi.ContentPolicyNginxWAF)
	}

	decl := wafDecl()
	if err := pluginapi.ValidateFileWrite(&decl); err != nil {
		t.Fatalf("合法声明被拒：%v", err)
	}
	// 声明与类别强绑定：content_policy 不一致必须直接拒绝，不静默取类别值。
	mismatch := decl
	mismatch.ContentPolicy = pluginapi.ContentPolicyNginxVHost
	if err := pluginapi.ValidateFileWrite(&mismatch); err == nil || !strings.Contains(err.Error(), "content_policy") {
		t.Fatalf("content_policy 与类别不一致应被拒，实际 err=%v", err)
	}
	// 拿 site 的类目配 waf 的声明同样要被「强绑定」拦住。
	wrongClass := wafDecl()
	wrongClass.PrefixClass = "nginx.conf.d"
	if err := pluginapi.ValidateFileWrite(&wrongClass); err == nil || !strings.Contains(err.Error(), "content_policy") {
		t.Fatalf("site 类目 + waf 策略应被拒，实际 err=%v", err)
	}
	// max_bytes 只能收紧，不能放大（类别默认 32 KiB）。
	oversize := decl
	oversize.MaxBytes = class.MaxBytes + 1
	if err := pluginapi.ValidateFileWrite(&oversize); err == nil || !strings.Contains(err.Error(), "max_bytes") {
		t.Fatalf("max_bytes 放大应被拒，实际 err=%v", err)
	}
	tightened := decl
	tightened.MaxBytes = class.MaxBytes
	if err := pluginapi.ValidateFileWrite(&tightened); err != nil {
		t.Fatalf("max_bytes 等于类别上限应通过：%v", err)
	}

	// target 必须逐字等于类别目录。
	action := pluginapi.RootAction{
		ID: "waf-conf-write", FileWrite: &decl, WritesHost: true,
		Target: "/etc/nginx/conf.d/", Description: "写 nginx WAF 限流片段",
	}
	if err := pluginapi.ValidateRootAction(action); err != nil {
		t.Fatalf("合法动作声明被拒：%v", err)
	}
	if err := pluginapi.ValidateFileWriteTarget(&decl, "/etc/nginx/conf.d/kore-waf-cc.conf"); err == nil {
		t.Fatal("target 必须是类别目录本身")
	}
	got, err := pluginapi.FileWritePath("waf", &decl, "kore-waf-cc.conf")
	if err != nil || got != "/etc/nginx/conf.d/kore-waf-cc.conf" {
		t.Fatalf("路径拼接错误：got=%q err=%v", got, err)
	}
	// 文件名越界：目录穿越 / 绝对路径 / 别的插件前缀 / 非 .conf / 缺中间标识 / 超长。
	for _, name := range []string{
		"../evil.conf", "/etc/passwd", "evil.conf", "kore-site-x.conf",
		"kore-waf-x.sh", "kore-waf-.conf", strings.Repeat("a", 129) + ".conf",
	} {
		name := name
		t.Run("bad-name:"+name, func(t *testing.T) {
			if _, err := pluginapi.FileWritePath("waf", &decl, name); err == nil {
				t.Fatalf("非法文件名被放行：%q", name)
			}
		})
	}
}

// TestNginxWAFRejectMatrix 逐条覆盖 ADR-0062 §8.3 的 N-01..15 / B-01..15 / I-01..08
// 以及 §3.2 通用拒绝的补充构造。用例名保留 ADR 编号，便于验收核对覆盖率。
func TestNginxWAFRejectMatrix(t *testing.T) {
	longZoneName := "kore_waf_" + strings.Repeat("a", 33)
	tests := []struct {
		name    string
		content string
		want    string
	}{
		// ---- 必需 15 条基础反例（§8.3）----
		{"N-01 map 块", "map $http_host $x { default 1; }", "不允许任何块"},
		{"N-02 if 块", "if ($http_user_agent ~ bad) { return 403; }", "不允许任何块"},
		{"N-03 server 块", "server { listen 80; }", "不允许任何块"},
		{"N-04 location 块", "location / { return 403; }", "不允许任何块"},
		{"N-05 upstream 块", "upstream u { server 127.0.0.1:8080; }", "不允许任何块"},
		{"N-06 zone 无 kore_waf_ 前缀", "limit_req_zone $binary_remote_addr zone=foo:10m rate=10r/s;\nlimit_req zone=foo;\n", "zone 名"},
		{"N-07 引用未定义 zone", "limit_req zone=kore_waf_undefined;", "未在本片段内定义"},
		{"N-08 access_log 显式拒绝", "access_log /etc/shadow;", "无条件拒绝"},
		{"N-09 include 显式拒绝", "include /etc/nginx/conf.d/other.conf;", "无条件拒绝"},
		{"N-10 load_module 显式拒绝", "load_module modules/ngx_http_x.so;", "无条件拒绝"},
		{"N-11 key 非 binary_remote_addr", wafFragment("limit_req_zone $request_uri zone=kore_waf_cc:10m rate=10r/s;", wafReqLine), "key 只允许"},
		{"N-12 状态码 200", wafFragment(wafReqZoneLine, wafReqLine, "limit_req_status 200;"), "只允许 429 / 503"},
		{"N-13 一行两指令", "limit_req zone=kore_waf_cc; limit_req zone=kore_waf_cc;", "分号只允许"},
		{"N-14 行内注释", wafFragment(wafReqZoneLine, wafReqLine, "limit_req_status 429; # 注释"), "行内 #"},
		{"N-15 limit_conn 写成 zone=", wafFragment(wafConnZoneLine, "limit_conn zone=kore_waf_conn 50;"), "不得写 zone="},

		// ---- 边界值（§8.3）----
		{"B-01 rate=0r/s", wafRateFragment("0r/s"), "rate 必须在 1..1000"},
		{"B-04 rate=1001r/s", wafRateFragment("1001r/s"), "rate 必须在 1..1000"},
		{"B-05 burst=0", wafBurstFragment("0"), "burst 必须在 1..1000"},
		{"B-08 burst=1001", wafBurstFragment("1001"), "burst 必须在 1..1000"},
		{"B-09 limit_conn 0", wafConnLimitFragment("0"), "连接数必须在 1..10000"},
		{"B-11 limit_conn 10001", wafConnLimitFragment("10001"), "连接数必须在 1..10000"},
		{"B-12 zone 17m", wafZoneSizeFragment("17m"), "1..16m"},
		{"B-14 指令数 9 条", wafFragment(
			wafReqZoneLine, wafConnZoneLine, wafReqLine,
			"limit_req zone=kore_waf_cc burst=1;",
			"limit_req zone=kore_waf_cc nodelay;",
			wafConnLine, "limit_req_status 429;", "limit_conn_status 503;",
			"limit_req_status 503;",
		), "指令数超过上限"},
		{"B-15 无 limit_req", wafFragment(wafReqZoneLine, wafConnZoneLine, wafConnLine, "limit_req_status 429;"), "至少需要一条 limit_req"},

		// ---- 注入 / 编码类（§8.3）----
		{"I-01 反斜杠续行", "limit_req zone=kore_waf_cc\\\n", "反斜杠"},
		{"I-02 引号", "limit_req \"zone=kore_waf_cc\";", "引号"},
		{"I-03 缺分号", "limit_req zone=kore_waf_cc", "必须以 ; 结尾"},
		{"I-04 两个分号", "limit_req zone=kore_waf_cc;;", "分号只允许"},
		{"I-06 CRLF", wafReqZoneLine + "\r\n" + wafReqLine + "\r\n", "不允许 CR"},
		{"I-07 nodelay 重复", wafFragment(wafReqZoneLine, "limit_req zone=kore_waf_cc burst=20 nodelay nodelay;"), "参数只允许"},
		{"I-08 rate 用 r/h", wafFragment("limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=10r/h;", wafReqLine), "rate 必须"},

		// ---- §3.2 通用拒绝的补充构造 ----
		{"百分号变量", "limit_req zone=kore_waf_cc%h;", "不允许 % 变量"},
		{"非 ASCII 指令行", "limit_req zone=kore_waf_ccé;", "非 ASCII"},
		{"key 位置以外的 $", "limit_req zone=kore_waf_cc$;", "$ 只允许"},
		{"不在 allowlist", "worker_processes 1;", "不在 allowlist"},
		{"指令名大小写变体", "Limit_Req zone=kore_waf_cc;", "不在 allowlist"},
		{"proxy_pass 默认拒绝", "proxy_pass http://127.0.0.1:3000;", "不在 allowlist"},
		{"ssl_certificate 默认拒绝", "ssl_certificate /tmp/x.pem;", "不在 allowlist"},
		{"root 默认拒绝", "root /var/www/x;", "不在 allowlist"},
		{"alias 默认拒绝", "alias /var/www/x;", "不在 allowlist"},
		{"error_log 显式拒绝", "error_log /tmp/x;", "无条件拒绝"},

		// ---- 逐指令参数形状的其它边界 ----
		{"limit_req_zone 缺 rate（2 参数）", wafFragment("limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m;", wafReqLine), "恰好 3 个参数"},
		{"limit_conn_zone 多 rate（3 参数）", wafFragment("limit_conn_zone $binary_remote_addr zone=kore_waf_conn:10m rate=1r/s;", wafReqZoneLine, wafReqLine), "恰好 2 个参数"},
		{"limit_req 参数顺序非法", wafFragment(wafReqZoneLine, "limit_req nodelay zone=kore_waf_cc;"), "必须以 zone="},
		{"limit_req 参数过多", wafFragment(wafReqZoneLine, "limit_req zone=kore_waf_cc burst=1 nodelay extra;"), "只允许 zone="},
		{"limit_req burst 重复", wafFragment(wafReqZoneLine, "limit_req zone=kore_waf_cc burst=1 burst=2;"), "只允许 zone="},
		{"limit_conn 引用未定义 zone", wafFragment(wafReqZoneLine, wafReqLine, wafConnLine), "未在本片段内定义"},
		{"命名空间不互通（conn 用 req 名）", wafFragment(wafReqZoneLine, wafReqLine, "limit_conn kore_waf_cc 50;"), "未在本片段内定义"},
		{"命名空间不互通（req 用 conn 名）", wafFragment(wafConnZoneLine, "limit_req zone=kore_waf_conn;"), "未在本片段内定义"},
		{"zone 重复定义", wafFragment(wafReqZoneLine, wafReqZoneLine, wafReqLine), "重复定义"},
		{"conn zone 重复定义", wafFragment(wafReqZoneLine, wafReqLine, wafConnZoneLine, wafConnZoneLine), "重复定义"},
		{"limit_conn 小数", wafFragment(wafReqZoneLine, wafReqLine, wafConnZoneLine, "limit_conn kore_waf_conn 1.5;"), "十进制整数"},
		{"limit_conn 负数", wafFragment(wafReqZoneLine, wafReqLine, wafConnZoneLine, "limit_conn kore_waf_conn -1;"), "十进制整数"},
		{"状态码带两个参数", "limit_req_status 429 503;", "恰好 1 个参数"},
		{"状态码 404", "limit_req_status 404;", "只允许 429 / 503"},
		{"zone 大小 16mb 写法非法", wafZoneSizeFragment("16mb"), "不是合法 size"},
		{"zone 大小 0m", wafZoneSizeFragment("0m"), "1..16m"},
		{"zone 大小 16g", wafZoneSizeFragment("16g"), "不是合法 size"},
		{"zone 名超长", wafFragment(
			"limit_req_zone $binary_remote_addr zone="+longZoneName+":10m rate=1r/s;",
			wafReqLine,
		), "zone 名"},
		{"仅注释", "# nothing here\n\n", "至少需要一条指令"},
		{"空片段", "", "至少需要一条指令"},
		{"超长 token", "limit_req_zone " + strings.Repeat("a", 129) + " zone=kore_waf_cc:10m rate=1r/s;", "token 超过"},
		{"超长行", "# " + strings.Repeat("a", 511) + "\n", "单行超过"},
	}
	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			err := pluginapi.ValidateNginxWAFFragment([]byte(tc.content))
			if err == nil {
				t.Fatalf("期望拒绝（%s），实际通过：%q", tc.name, tc.content)
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("错误信息 %q 不含 %q", err.Error(), tc.want)
			}
		})
	}
}

// TestNginxWAFAcceptMatrix 覆盖边界值的接受侧（B-02/03/06/07/10/13 及更多合法形态）。
func TestNginxWAFAcceptMatrix(t *testing.T) {
	tests := []struct {
		name    string
		content string
	}{
		{"ADR-0062 §8.4 正例", wafADR84Fragment},
		{"最小片段（zone 定义 + limit_req）", wafFragment(wafReqZoneLine, wafReqLine)},
		{"B-02 rate=1r/s", wafRateFragment("1r/s")},
		{"B-03 rate=1000r/s", wafRateFragment("1000r/s")},
		{"rate=1r/m", wafRateFragment("1r/m")},
		{"rate=1000r/m", wafRateFragment("1000r/m")},
		{"B-06 burst=1", wafBurstFragment("1")},
		{"B-07 burst=1000", wafBurstFragment("1000")},
		{"B-10 limit_conn=1", wafConnLimitFragment("1")},
		{"B-10 limit_conn=10000", wafConnLimitFragment("10000")},
		{"B-13 zone=16m", wafZoneSizeFragment("16m")},
		{"zone=16M 大写单位", wafZoneSizeFragment("16M")},
		{"zone=16384k 等价 16m", wafZoneSizeFragment("16384k")},
		{"zone=1048576 纯字节写法", wafZoneSizeFragment("1048576")},
		{"limit_req 带 nodelay 无 burst", wafFragment(wafReqZoneLine, "limit_req zone=kore_waf_cc nodelay;")},
		{"8 条指令上限内", wafFragment(
			wafReqZoneLine, wafConnZoneLine, wafReqLine,
			"limit_req zone=kore_waf_cc burst=1;",
			"limit_req zone=kore_waf_cc nodelay;",
			wafConnLine, "limit_req_status 429;", "limit_conn_status 503;",
		)},
		{"注释与空行混排", "# marker — 中文注释\n\n" + wafReqZoneLine + "\n# 中间注释\n" + wafReqLine + "\n"},
		{"Tab 与多空格分隔", "limit_req_zone\t$binary_remote_addr  zone=kore_waf_cc:10m\t rate=10r/s;\nlimit_req\tzone=kore_waf_cc\tburst=20\tnodelay;\n"},
		{"行尾空白", wafReqZoneLine + "  \n" + wafReqLine + "\t\n"},
		{"跨族同名 zone", wafFragment(
			"limit_req_zone $binary_remote_addr zone=kore_waf_shared:10m rate=10r/s;",
			"limit_conn_zone $binary_remote_addr zone=kore_waf_shared:10m;",
			"limit_req zone=kore_waf_shared;",
			"limit_conn kore_waf_shared 10;",
		)},
	}
	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			if err := pluginapi.ValidateNginxWAFFragment([]byte(tc.content)); err != nil {
				t.Fatalf("期望通过，实际报错：%v\n片段：\n%s", err, tc.content)
			}
		})
	}
}

// TestNginxWAFReferenceBeforeDefinition 锁定 ADR-0062 R-DIR-03 的口径：
// 「先引用后定义」合法（nginx 同文件后定义实测 exit 0），判的是存在性而不是行号先后。
func TestNginxWAFReferenceBeforeDefinition(t *testing.T) {
	content := wafFragment(
		"limit_req zone=kore_waf_cc;",
		wafConnLine,
		wafReqZoneLine,
		wafConnZoneLine,
	)
	if err := pluginapi.ValidateNginxWAFFragment([]byte(content)); err != nil {
		t.Fatalf("先引用后定义应通过（判存在性，不判行号先后）：%v", err)
	}
}

// TestNginxWAFDeniedDirectivesEachRejected 逐条断言共享显式拒绝清单：
// 清单新增一条，本测试自动覆盖。limit_*_zone 是本策略 allowlist，按 ADR-0062 例外跳过。
func TestNginxWAFDeniedDirectivesEachRejected(t *testing.T) {
	if len(pluginapi.DeniedNginxDirectives) == 0 {
		t.Fatal("拒绝清单为空")
	}
	wafAllowed := map[string]bool{"limit_req_zone": true, "limit_conn_zone": true}
	for _, denied := range pluginapi.DeniedNginxDirectives {
		if wafAllowed[denied.Name] {
			continue
		}
		denied := denied
		t.Run(denied.Name, func(t *testing.T) {
			err := pluginapi.ValidateNginxWAFFragment([]byte(denied.Name + " /tmp/x;\n"))
			if err == nil {
				t.Fatalf("禁用指令 %s 未被拒绝", denied.Name)
			}
			if !strings.Contains(err.Error(), "无条件拒绝") {
				t.Fatalf("拒绝理由应显式（含「无条件拒绝」），实际：%v", err)
			}
			if !strings.Contains(err.Error(), denied.Name) {
				t.Fatalf("错误信息应点名指令 %s，实际：%v", denied.Name, err)
			}
		})
	}
}

// TestNginxWAFDeniedDirectiveFamiliesRejected 覆盖按前缀/后缀拒绝的指令族。
func TestNginxWAFDeniedDirectiveFamiliesRejected(t *testing.T) {
	families := []string{
		"lua_shared_dict", "lua_package_path",
		"js_import", "js_content",
		"dav_methods", "dav_access", "dav_ext_methods",
		"client_body_temp_path", "proxy_temp_path", "fastcgi_temp_path",
	}
	for _, name := range families {
		name := name
		t.Run(name, func(t *testing.T) {
			err := pluginapi.ValidateNginxWAFFragment([]byte(name + " /tmp/x;\n"))
			if err == nil || !strings.Contains(err.Error(), "无条件拒绝") {
				t.Fatalf("指令族成员 %s 未被显式拒绝：%v", name, err)
			}
		})
	}
}

// TestNginxWAFContentPolicyDispatch 通过统一入口验证 fail-closed 分派与公共前置：
// 合法正文过、NUL / 非法 UTF-8 / 超类目上限被拒、未知策略被拒。
func TestNginxWAFContentPolicyDispatch(t *testing.T) {
	decl := wafDecl()
	opts := pluginapi.DefaultFileWriteOptions()
	if err := pluginapi.ValidateFileWriteContent(&decl, []byte(wafADR84Fragment), opts); err != nil {
		t.Fatalf("合法 WAF 正文应通过统一入口：%v", err)
	}
	// I-05：NUL 在 UTF-8 / 策略之前就被公共前置拒绝（ADR-0062 R-LEX-01）。
	if err := pluginapi.ValidateFileWriteContent(&decl, []byte(wafReqLine+"\x00\n"), opts); err == nil || !strings.Contains(err.Error(), "NUL") {
		t.Fatalf("NUL 应被公共前置拒绝，实际 err=%v", err)
	}
	if err := pluginapi.ValidateFileWriteContent(&decl, []byte{0x73, 0x65, 0xff, 0xfe}, opts); err == nil || !strings.Contains(err.Error(), "UTF-8") {
		t.Fatalf("非法 UTF-8 应被拒绝，实际 err=%v", err)
	}
	// 类目默认上限 32 KiB：超过即拒绝（动作 max_bytes 只能收紧）。
	oversize := []byte(strings.Repeat("# padding line\n", 2600))
	if len(oversize) <= 32*1024 {
		t.Fatalf("测试夹具不足 32 KiB：%d", len(oversize))
	}
	if err := pluginapi.ValidateFileWriteContent(&decl, oversize, opts); err == nil || !strings.Contains(err.Error(), "上限") {
		t.Fatalf("超过 32 KiB 应被拒绝，实际 err=%v", err)
	}
	// 未知策略 fail-closed（不能静默放行）。
	// 注意：`nginx.waf.v2` 自 ADR-0068 / task-49 起已是真实策略，这里改用真正不存在的名字，
	// 继续锁定「未知策略 → 没有校验实现」的 fail-closed 分派。
	unknown := decl
	unknown.ContentPolicy = "nginx.waf.v9"
	if err := pluginapi.ValidateFileWriteContent(&unknown, []byte(wafADR84Fragment), opts); err == nil || !strings.Contains(err.Error(), "没有校验实现") {
		t.Fatalf("未知策略应 fail-closed，实际 err=%v", err)
	}
}

// FuzzValidateNginxWAFFragment 断言解析器对任意输入都不 panic（ADR-0062 §5 #4 / §6）。
//
// 失败标准只有 panic / 无限循环——「接受」不是错误（内容策略允许的指令本就该接受）。
func FuzzValidateNginxWAFFragment(f *testing.F) {
	for _, seed := range []string{
		wafADR84Fragment,
		wafFragment(wafReqZoneLine, wafReqLine),
		"limit_req zone=kore_waf_cc;",
		"server {\n    listen 80;\n}\n",
		"limit_req zone=kore_waf_cc\";\n",
		"limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=10r/s;\nlimit_req zone=kore_waf_cc;\n",
		"}}};;;{{{",
		"\x00\xff\xfe",
		"# 注释 — 中文\n" + wafReqZoneLine + "\n" + wafReqLine + "\n",
	} {
		f.Add([]byte(seed))
	}
	f.Fuzz(func(t *testing.T, data []byte) {
		_ = pluginapi.ValidateNginxWAFFragment(data)
	})
}
