package pluginapi_test

import (
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件锁定 ADR-0068 §3.1 的三个类目与三个策略常量：目录 / 后缀 / 权限 / 属主 /
// 文件名前缀 / 内容策略 / 上限逐项断言，并用「声明与类别强绑定」防止错配。
//
// 为什么必须逐项断言：类目是**安全边界数据**（目录 + 后缀 + 策略三元组）。少断言一项，
// 后续有人把 `nginx.waf.server.d` 的后缀从 `.inc` 改成 `.conf` 时，测试仍会绿——
// 而那一改会让执行面被 http 上下文自动 include（`if` 在那里非法，`nginx -t` 直接 exit 1）。

// p1ClassSpec 是一个 ADR-0068 类目的期望值。
type p1ClassSpec struct {
	prefixClass   string
	dir           string
	suffix        string
	contentPolicy string
	maxBytes      int
	pluginID      string
	fileName      string
}

// p1ClassSpecs 是 ADR-0068 §3.1 的三行类目表（唯一真源在 pluginapi.FileWritePrefixClasses）。
func p1ClassSpecs() []p1ClassSpec {
	return []p1ClassSpec{
		{
			prefixClass:   "nginx.waf.p1.d",
			dir:           "/etc/nginx/conf.d/",
			suffix:        ".conf",
			contentPolicy: pluginapi.ContentPolicyNginxWAFV2,
			maxBytes:      32 * 1024,
			pluginID:      "waf",
			fileName:      "kore-waf-p1-maps.conf",
		},
		{
			prefixClass:   "nginx.waf.server.d",
			dir:           "/etc/nginx/conf.d/",
			suffix:        ".inc",
			contentPolicy: pluginapi.ContentPolicyNginxWAFServer,
			maxBytes:      8 * 1024,
			pluginID:      "waf",
			fileName:      "kore-waf-p1-server.inc",
		},
		{
			prefixClass:   "nginx.site.v2.conf.d",
			dir:           "/etc/nginx/conf.d/",
			suffix:        ".conf",
			contentPolicy: pluginapi.ContentPolicyNginxVHostV2,
			maxBytes:      pluginapi.MaxFileWriteContentBytes,
			pluginID:      "site",
			fileName:      "kore-site-demo.example.com.conf",
		},
	}
}

// TestNginxP1PolicyConstants 锁定三个策略名字面量（策略名进 info.json，是跨仓契约）。
func TestNginxP1PolicyConstants(t *testing.T) {
	cases := []struct {
		name string
		got  string
		want string
	}{
		{"ContentPolicyNginxWAFV2", pluginapi.ContentPolicyNginxWAFV2, "nginx.waf.v2"},
		{"ContentPolicyNginxWAFServer", pluginapi.ContentPolicyNginxWAFServer, "nginx.waf.server.v1"},
		{"ContentPolicyNginxVHostV2", pluginapi.ContentPolicyNginxVHostV2, "nginx.vhost.v2"},
	}
	for _, tc := range cases {
		if tc.got != tc.want {
			t.Fatalf("%s = %q，期望 %q", tc.name, tc.got, tc.want)
		}
	}
	// P0 的两个策略一行不改（ADR-0068 §3.1「一行不改」）。
	if pluginapi.ContentPolicyNginxVHost != "nginx.vhost.v1" {
		t.Fatalf("nginx.vhost.v1 被改动：%q", pluginapi.ContentPolicyNginxVHost)
	}
	if pluginapi.ContentPolicyNginxWAF != "nginx.waf.v1" {
		t.Fatalf("nginx.waf.v1 被改动：%q", pluginapi.ContentPolicyNginxWAF)
	}
}

// TestNginxP1ClassRegistration 逐项锁定三个类目的字段与路径拼接。
func TestNginxP1ClassRegistration(t *testing.T) {
	siteClass := pluginapi.FileWritePrefixClasses["nginx.conf.d"]
	for _, spec := range p1ClassSpecs() {
		spec := spec
		t.Run(spec.prefixClass, func(t *testing.T) {
			class, ok := pluginapi.FileWritePrefixClasses[spec.prefixClass]
			if !ok {
				t.Fatalf("缺少类目 %q（ADR-0068 §3.1）", spec.prefixClass)
			}
			if class.PrefixClass != spec.prefixClass {
				t.Fatalf("PrefixClass = %q，期望 %q", class.PrefixClass, spec.prefixClass)
			}
			if class.Dir != spec.dir {
				t.Fatalf("Dir = %q，期望 %q", class.Dir, spec.dir)
			}
			if !strings.HasSuffix(class.Dir, "/") {
				t.Fatalf("Dir 必须带尾斜杠：%q", class.Dir)
			}
			if class.Suffix != spec.suffix {
				t.Fatalf("Suffix = %q，期望 %q", class.Suffix, spec.suffix)
			}
			if class.Mode != pluginapi.FileWriteModeRoot0644 {
				t.Fatalf("Mode = %q，期望 %q", class.Mode, pluginapi.FileWriteModeRoot0644)
			}
			if class.Owner != "root:root" {
				t.Fatalf("Owner = %q，期望 root:root", class.Owner)
			}
			if !class.PluginNamePrefix {
				t.Fatalf("%s 的 PluginNamePrefix 必须为 true（waf 只能写 kore-waf-*，site 只能写 kore-site-*）", spec.prefixClass)
			}
			if class.ContentPolicy != spec.contentPolicy {
				t.Fatalf("ContentPolicy = %q，期望 %q", class.ContentPolicy, spec.contentPolicy)
			}
			if class.MaxBytes != spec.maxBytes {
				t.Fatalf("MaxBytes = %d，期望 %d", class.MaxBytes, spec.maxBytes)
			}
			// 目录与既有 site 类目逐字相同 = 内核 AllowedPrefixes 不需要扩（ADR-0068 §3.1）。
			if class.Dir != siteClass.Dir {
				t.Fatalf("Dir 与 nginx.conf.d 不一致（会要求扩内核 AllowedPrefixes）：%q vs %q", class.Dir, siteClass.Dir)
			}
			// 路径拼接：目录 + 单层文件名，且必须是规范形式。
			full, err := pluginapi.FileWritePath(spec.pluginID, &pluginapi.FileWrite{
				PrefixClass: spec.prefixClass, Mode: pluginapi.FileWriteModeRoot0644,
				ContentPolicy: spec.contentPolicy,
			}, spec.fileName)
			if err != nil {
				t.Fatalf("合法文件名被拒：%v", err)
			}
			if want := spec.dir + spec.fileName; full != want {
				t.Fatalf("拼出的路径 = %q，期望 %q", full, want)
			}
		})
	}
}

// TestNginxP1ClassDeclarationBinding 锁定「声明与类别强绑定」：错配直接拒绝，不静默取类别值。
func TestNginxP1ClassDeclarationBinding(t *testing.T) {
	for _, spec := range p1ClassSpecs() {
		spec := spec
		t.Run(spec.prefixClass, func(t *testing.T) {
			decl := pluginapi.FileWrite{
				PrefixClass: spec.prefixClass, Mode: pluginapi.FileWriteModeRoot0644,
				ContentPolicy: spec.contentPolicy,
			}
			if err := pluginapi.ValidateFileWrite(&decl); err != nil {
				t.Fatalf("合法声明被拒：%v", err)
			}
			action := pluginapi.RootAction{
				ID: "p1-write", FileWrite: &decl, WritesHost: true,
				Target: spec.dir, Description: "写 P1 片段",
			}
			if err := pluginapi.ValidateRootAction(action); err != nil {
				t.Fatalf("合法动作声明被拒：%v", err)
			}
			// 交叉错配：拿别的类目的策略。
			for _, other := range p1ClassSpecs() {
				if other.contentPolicy == spec.contentPolicy {
					continue
				}
				mismatch := decl
				mismatch.ContentPolicy = other.contentPolicy
				if err := pluginapi.ValidateFileWrite(&mismatch); err == nil || !strings.Contains(err.Error(), "content_policy") {
					t.Fatalf("content_policy 错配应被拒（%s + %s），实际 err=%v",
						spec.prefixClass, other.contentPolicy, err)
				}
			}
			// max_bytes 只能收紧。
			oversize := decl
			oversize.MaxBytes = spec.maxBytes + 1
			if err := pluginapi.ValidateFileWrite(&oversize); err == nil || !strings.Contains(err.Error(), "max_bytes") {
				t.Fatalf("max_bytes 放大应被拒，实际 err=%v", err)
			}
			tightened := decl
			tightened.MaxBytes = spec.maxBytes
			if err := pluginapi.ValidateFileWrite(&tightened); err != nil {
				t.Fatalf("max_bytes 等于类别上限应通过：%v", err)
			}
			// target 必须逐字等于类别目录。
			if err := pluginapi.ValidateFileWriteTarget(&decl, spec.dir+spec.fileName); err == nil {
				t.Fatal("target 必须是类别目录本身")
			}
		})
	}
}

// TestNginxP1FileNameSuffixEnforced 锁定后缀是类别属性：
// 执行面 `.inc` 文件不能写成 `.conf`（否则会被 http 上下文自动 include），反之亦然。
func TestNginxP1FileNameSuffixEnforced(t *testing.T) {
	decl := func(spec p1ClassSpec) pluginapi.FileWrite {
		return pluginapi.FileWrite{PrefixClass: spec.prefixClass, Mode: pluginapi.FileWriteModeRoot0644, ContentPolicy: spec.contentPolicy}
	}
	specs := p1ClassSpecs()
	wafMaps, wafServer, siteV2 := specs[0], specs[1], specs[2]

	// 执行面类目只接受 .inc：写成 .conf 必须拒绝。
	for _, name := range []string{"kore-waf-p1-server.conf", "kore-waf-p1-server.inc.conf", "kore-waf-p1-server"} {
		declaration := decl(wafServer)
		name := name
		if _, err := pluginapi.FileWritePath("waf", &declaration, name); err == nil {
			t.Fatalf("nginx.waf.server.d 必须只接受 .inc：%q 被放行", name)
		}
	}
	// 声明面与 vhost 类目只接受 .conf。
	for _, spec := range []p1ClassSpec{wafMaps, siteV2} {
		for _, name := range []string{"kore-waf-p1-maps.inc", "kore-site-demo.inc"} {
			declaration := decl(spec)
			name := name
			if _, err := pluginapi.FileWritePath(spec.pluginID, &declaration, name); err == nil {
				t.Fatalf("%s 必须只接受 .conf：%q 被放行", spec.prefixClass, name)
			}
		}
	}
	// 归属前缀：waf 不能写 site 的文件名，反之亦然。
	wafMapsDecl := decl(wafMaps)
	if _, err := pluginapi.FileWritePath("waf", &wafMapsDecl, "kore-site-x.conf"); err == nil {
		t.Fatal("waf 不得写 kore-site-* 文件名（横向覆盖 site vhost）")
	}
	siteDecl := decl(siteV2)
	if _, err := pluginapi.FileWritePath("site", &siteDecl, "kore-waf-p1-maps.conf"); err == nil {
		t.Fatal("site 不得写 kore-waf-* 文件名（横向覆盖 WAF 片段）")
	}
}

// TestNginxP1ContentPolicyDispatch 通过统一入口验证三条新策略的 fail-closed 分派：
// 合法正文过、策略错配被拒、公共前置（NUL / 超限）在策略之前生效。
func TestNginxP1ContentPolicyDispatch(t *testing.T) {
	opts := pluginapi.DefaultFileWriteOptions()
	opts.Nginx = testNginxPolicy()
	cases := []struct {
		name          string
		prefixClass   string
		contentPolicy string
		content       string
		maxBytes      int
	}{
		{"nginx.waf.v2", "nginx.waf.p1.d", pluginapi.ContentPolicyNginxWAFV2, wafV2Canonical, 0},
		{"nginx.waf.server.v1", "nginx.waf.server.d", pluginapi.ContentPolicyNginxWAFServer, wafServerCanonical, 0},
		{"nginx.vhost.v2", "nginx.site.v2.conf.d", pluginapi.ContentPolicyNginxVHostV2, vhostV2SingleServer, 0},
	}
	for _, testCase := range cases {
		testCase := testCase
		t.Run(testCase.name, func(t *testing.T) {
			decl := pluginapi.FileWrite{
				PrefixClass: testCase.prefixClass, Mode: pluginapi.FileWriteModeRoot0644,
				ContentPolicy: testCase.contentPolicy, MaxBytes: testCase.maxBytes,
			}
			if err := pluginapi.ValidateFileWriteContent(&decl, []byte(testCase.content), opts); err != nil {
				t.Fatalf("合法正文应通过统一入口：%v", err)
			}
			// NUL 由公共前置拒绝（在任何策略之前）。
			if err := pluginapi.ValidateFileWriteContent(&decl, []byte(testCase.content+"\x00\n"), opts); err == nil || !strings.Contains(err.Error(), "NUL") {
				t.Fatalf("NUL 应被公共前置拒绝，实际 err=%v", err)
			}
			// 未知策略名 fail-closed（不能静默放行）。
			unknown := decl
			unknown.ContentPolicy = testCase.contentPolicy + ".unknown"
			if err := pluginapi.ValidateFileWriteContent(&unknown, []byte(testCase.content), opts); err == nil || !strings.Contains(err.Error(), "没有校验实现") {
				t.Fatalf("未知策略应 fail-closed，实际 err=%v", err)
			}
		})
	}
	// 类目上限：nginx.waf.server.d 是 8 KiB（最小），超限必须拒绝。
	serverDecl := pluginapi.FileWrite{
		PrefixClass: "nginx.waf.server.d", Mode: pluginapi.FileWriteModeRoot0644,
		ContentPolicy: pluginapi.ContentPolicyNginxWAFServer,
	}
	oversize := []byte(strings.Repeat("# padding line\n", 700))
	if len(oversize) <= 8*1024 {
		t.Fatalf("测试夹具不足 8 KiB：%d", len(oversize))
	}
	if err := pluginapi.ValidateFileWriteContent(&serverDecl, oversize, opts); err == nil || !strings.Contains(err.Error(), "上限") {
		t.Fatalf("超过 8 KiB 应被拒绝，实际 err=%v", err)
	}
}
