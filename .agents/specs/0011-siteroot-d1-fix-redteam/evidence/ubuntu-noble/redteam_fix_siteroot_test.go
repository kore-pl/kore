package pluginapi_test

// 独立复验蓝军用例（d1-fix-redteam，spec 0011）。
// 不复用实现者 nginxconf_siteroot_test.go 的任何函数/辅助；全部 rt 前缀命名。
// 所有文件名/路径/软链目标由本文件自行构造，哨兵文件为真写入。

import (
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

func rtInstall(t *testing.T) string {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("红队用例仅取类 Unix 真实符号链接语义证据")
	}
	return t.TempDir()
}

func rtPolicy(install string) pluginapi.NginxPolicy {
	return pluginapi.NginxPolicyWithSiteRoots([]string{filepath.Join(install, "sites")})
}

func rtVHostRoot(value string) string {
	return "server {\n    listen 80;\n    server_name d.example.com;\n    root " + value + ";\n}\n"
}

func rtVHostAlias(value string) string {
	return "server {\n    listen 80;\n    server_name d.example.com;\n    location / {\n        alias " + value + ";\n    }\n}\n"
}

func rtReject(t *testing.T, name, frag string, p pluginapi.NginxPolicy, want string) {
	t.Helper()
	err := pluginapi.ValidateNginxVHostFragment([]byte(frag), p)
	if err == nil {
		t.Errorf("RT-ESCAPE %s: 期望 REJECT，实际 ACCEPT", name)
		return
	}
	if want != "" && !strings.Contains(err.Error(), want) {
		t.Errorf("RT-REASON %s: 错误 %q 不含 %q", name, err.Error(), want)
	}
	t.Logf("REJECT %s: %v", name, err)
}

func rtAccept(t *testing.T, name, frag string, p pluginapi.NginxPolicy) {
	t.Helper()
	if err := pluginapi.ValidateNginxVHostFragment([]byte(frag), p); err != nil {
		t.Errorf("RT-FALSE-REJECT %s: 期望 ACCEPT，实际 %v", name, err)
		return
	}
	t.Logf("ACCEPT %s", name)
}

func rtObserve(t *testing.T, name, frag string, p pluginapi.NginxPolicy) {
	t.Helper()
	err := pluginapi.ValidateNginxVHostFragment([]byte(frag), p)
	if err != nil {
		t.Logf("OBSERVE %s: REJECT %v", name, err)
	} else {
		t.Logf("OBSERVE %s: ACCEPT", name)
	}
}

func rtSentinel(t *testing.T, dir string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, "admin.hash"), []byte("rt-sentinel"), 0o600); err != nil {
		t.Fatalf("写哨兵失败: %v", err)
	}
}

// TestRT1PrefixItselfSymlinkRejected —— P0-1 前缀自身软链（绝对/相对目标，root + alias + 未创建站点）
func TestRT1PrefixItselfSymlinkRejected(t *testing.T) {
	install := rtInstall(t)
	sites := filepath.Join(install, "sites")
	config := filepath.Join(install, "config")
	if err := os.MkdirAll(sites, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(config, 0o755); err != nil {
		t.Fatal(err)
	}
	rtSentinel(t, config)
	if err := os.Remove(sites); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(config, sites); err != nil {
		t.Skipf("不支持软链: %v", err)
	}
	p := rtPolicy(install)
	rtReject(t, "前缀自身软链(绝对)/root", rtVHostRoot(filepath.Join(sites, "rt-a.example.com")), p, "允许前缀自身是符号链接")
	rtReject(t, "前缀自身软链(绝对)/alias", rtVHostAlias(filepath.Join(sites, "rt-a.example.com")), p, "允许前缀自身是符号链接")
	rtReject(t, "前缀自身软链(绝对)/未创建站点", rtVHostRoot(filepath.Join(sites, "never-created.example.com")), p, "允许前缀自身是符号链接")
	if err := os.Remove(sites); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("config", sites); err != nil {
		t.Fatal(err)
	}
	rtReject(t, "前缀自身软链(相对)/root", rtVHostRoot(filepath.Join(sites, "rt-b.example.com")), p, "允许前缀自身是符号链接")
	rtReject(t, "前缀自身软链(相对)/alias", rtVHostAlias(filepath.Join(sites, "rt-b.example.com")), p, "允许前缀自身是符号链接")
}

// TestRT2DanglingIntermediateRejected —— P0-2 悬空中间软链（相对/绝对/更深/末段/多级）全 REJECT
func TestRT2DanglingIntermediateRejected(t *testing.T) {
	install := rtInstall(t)
	sites := filepath.Join(install, "sites")
	config := filepath.Join(install, "config")
	if err := os.MkdirAll(sites, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(config, 0o755); err != nil {
		t.Fatal(err)
	}
	rtSentinel(t, config)
	p := rtPolicy(install)
	link := func(name, target string) string {
		full := filepath.Join(sites, name)
		if err := os.Symlink(target, full); err != nil {
			t.Fatalf("建链 %s 失败: %v", name, err)
		}
		return full
	}
	type tc struct {
		name, value, want string
		alias             bool
	}
	cases := []tc{}
	link("mid-rel", "../config-missing")
	cases = append(cases, tc{"悬空中间软链/相对/root", filepath.Join(sites, "mid-rel", "sub"), "落在允许前缀外", false})
	cases = append(cases, tc{"悬空中间软链/相对/alias", filepath.Join(sites, "mid-rel", "sub"), "落在允许前缀外", true})
	link("mid-abs", filepath.Join(install, "config-abs-missing"))
	cases = append(cases, tc{"悬空中间软链/绝对/root", filepath.Join(sites, "mid-abs", "sub"), "落在允许前缀外", false})
	cases = append(cases, tc{"悬空中间软链/绝对/alias", filepath.Join(sites, "mid-abs", "sub"), "落在允许前缀外", true})
	link("mid-deep", "../deeper/missing/tree")
	cases = append(cases, tc{"悬空中间软链/更深目标/root", filepath.Join(sites, "mid-deep", "sub"), "落在允许前缀外", false})
	cases = append(cases, tc{"悬空中间软链/更深目标/alias", filepath.Join(sites, "mid-deep", "sub"), "落在允许前缀外", true})
	link("last", "../config-missing")
	cases = append(cases, tc{"悬空软链末段/root", filepath.Join(sites, "last"), "落在允许前缀外", false})
	cases = append(cases, tc{"悬空软链末段/alias", filepath.Join(sites, "last"), "落在允许前缀外", true})
	link("chain-b", "../config-missing")
	link("chain-a", "chain-b")
	cases = append(cases, tc{"多级悬空软链/root", filepath.Join(sites, "chain-a", "sub"), "落在允许前缀外", false})
	cases = append(cases, tc{"多级悬空软链/alias", filepath.Join(sites, "chain-a", "sub"), "落在允许前缀外", true})
	for _, c := range cases {
		frag := rtVHostRoot(c.value)
		if c.alias {
			frag = rtVHostAlias(c.value)
		}
		rtReject(t, c.name, frag, p, c.want)
	}
	// 正例对照：中间层悬空软链但目标仍落在前缀内，不应误拒
	link("inside", "newdir-inside")
	rtAccept(t, "悬空中间软链但目标在前缀内/root", rtVHostRoot(filepath.Join(sites, "inside", "sub")), p)
	rtAccept(t, "悬空中间软链但目标在前缀内/alias", rtVHostAlias(filepath.Join(sites, "inside", "sub")), p)
}

// TestRT3DisableSymlinksNarrow —— P1 disable_symlinks on 可写，其余 REJECT
func TestRT3DisableSymlinksNarrow(t *testing.T) {
	p := pluginapi.DefaultNginxPolicy()
	rtAccept(t, "disable_symlinks on/server", "server {\n    listen 80;\n    disable_symlinks on;\n    root /var/www/d.example.com;\n}\n", p)
	rtAccept(t, "disable_symlinks on/location", "server {\n    listen 80;\n    root /var/www/d.example.com;\n    location / {\n        disable_symlinks on;\n    }\n}\n", p)
	for _, c := range []struct{ name, line string }{
		{"off", "    disable_symlinks off;"},
		{"变量", "    disable_symlinks $flag;"},
		{"多余参数", "    disable_symlinks on extra;"},
		{"零参数", "    disable_symlinks ;"},
		{"大写 ON", "    disable_symlinks ON;"},
	} {
		frag := "server {\n    listen 80;\n" + c.line + "\n}\n"
		rtReject(t, "disable_symlinks/"+c.name, frag, p, "只允许 disable_symlinks on")
	}
}

// TestRT4PositivesNoRegression —— 正例零回归
func TestRT4PositivesNoRegression(t *testing.T) {
	install := rtInstall(t)
	sites := filepath.Join(install, "sites")
	realDir := filepath.Join(sites, "real.example.com")
	if err := os.MkdirAll(realDir, 0o755); err != nil {
		t.Fatal(err)
	}
	p := rtPolicy(install)
	rtAccept(t, "安装内真目录/root", rtVHostRoot(realDir), p)
	rtAccept(t, "安装内真目录/alias", rtVHostAlias(realDir), p)
	pending := filepath.Join(sites, "pending.example.com")
	rtAccept(t, "未创建的新站点/root", rtVHostRoot(pending), p)
	rtAccept(t, "未创建的新站点/alias", rtVHostAlias(pending), p)
	rtAccept(t, "显式root(/var/www)/默认策略", rtVHostRoot("/var/www/d.example.com"), pluginapi.DefaultNginxPolicy())
	rtAccept(t, "显式root(/var/www)/注入后", rtVHostRoot("/var/www/d.example.com"), p)
}

// TestRT5DefaultPolicyAndHelper —— 审 DefaultNginxPolicy 默认只 /var/www/；helper 只改 SiteRootPrefixes
func TestRT5DefaultPolicyAndHelper(t *testing.T) {
	def := pluginapi.DefaultNginxPolicy()
	if want := []string{"/var/www/"}; !reflect.DeepEqual(def.SiteRootPrefixes, want) {
		t.Errorf("默认 SiteRootPrefixes=%#v 期望 %#v", def.SiteRootPrefixes, want)
	}
	p := pluginapi.NginxPolicyWithSiteRoots([]string{"/opt/rt/sites"})
	if want := []string{"/var/www/", "/opt/rt/sites/"}; !reflect.DeepEqual(p.SiteRootPrefixes, want) {
		t.Errorf("注入后 SiteRootPrefixes=%#v 期望 %#v", p.SiteRootPrefixes, want)
	}
	p.SiteRootPrefixes = def.SiteRootPrefixes
	if !reflect.DeepEqual(p, def) {
		t.Errorf("helper 改了其它默认字段: %#v vs %#v", p, def)
	}
	t.Logf("ACCEPT 默认只 /var/www/ 且 helper 仅改 SiteRootPrefixes; 默认=%v", def.SiteRootPrefixes)
}

// TestRT6NewBypassAttempts —— 自行构造的可能新绕过，如实记录
func TestRT6NewBypassAttempts(t *testing.T) {
	install := rtInstall(t)
	sites := filepath.Join(install, "sites")
	config := filepath.Join(install, "config")
	if err := os.MkdirAll(sites, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(config, 0o755); err != nil {
		t.Fatal(err)
	}
	rtSentinel(t, config)
	p := rtPolicy(install)

	// 前缀父目录是软链：install/alias → install/real，前缀 <alias>/sites 是真目录
	real := filepath.Join(install, "real")
	if err := os.MkdirAll(filepath.Join(real, "sites"), 0o755); err != nil {
		t.Fatal(err)
	}
	aliasDir := filepath.Join(install, "alias")
	if err := os.Symlink(real, aliasDir); err != nil {
		t.Fatal(err)
	}
	pParent := pluginapi.NginxPolicyWithSiteRoots([]string{filepath.Join(aliasDir, "sites")})
	vParent := filepath.Join(aliasDir, "sites", "d.example.com")
	rtObserve(t, "前缀父目录软链/root", rtVHostRoot(vParent), pParent)
	rtObserve(t, "前缀父目录软链/alias", rtVHostAlias(vParent), pParent)

	// 大小写变体
	rtReject(t, "大小写变体/SITES", rtVHostRoot(filepath.Join(install, "SITES", "d.example.com")), p, "不在允许前缀内")

	// 前缀内软链 + 点点逃逸目标
	if err := os.Symlink(config, filepath.Join(sites, "escapelink")); err != nil {
		t.Fatal(err)
	}
	// 字面 .. 必须用字符串拼接，filepath.Join 会把 .. 折算掉而测不到词法门
	rtReject(t, "软链+点点逃逸(字面..)/root", rtVHostRoot(sites+"/escapelink/../sites/leak"), p, "必须是规范路径")
	rtReject(t, "软链+点点逃逸(目标含..)/root", rtVHostRoot(filepath.Join(sites, "escapelink", "leak")), p, "落在允许前缀外")

	// ELOOP 软链环 fail-closed
	loop := filepath.Join(sites, "loop")
	if err := os.Symlink(loop, loop); err != nil {
		t.Fatal(err)
	}
	rtReject(t, "ELOOP软链环/root", rtVHostRoot(filepath.Join(loop, "d")), p, "realpath 解析失败")

	// EACCES 权限拒绝 fail-closed
	locked := filepath.Join(sites, "locked")
	if err := os.MkdirAll(locked, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(config, filepath.Join(locked, "x")); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(locked, 0o000); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(locked, 0o755)
	rtReject(t, "EACCES权限拒绝/root", rtVHostRoot(filepath.Join(locked, "x", "sub")), p, "realpath 解析失败")
}
