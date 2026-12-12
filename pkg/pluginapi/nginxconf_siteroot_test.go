package pluginapi_test

import (
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// siteRootPolicy 模拟 D2 接线：把 <install>/sites 注入运行时策略（ADR-0076 §3 P1）。
func siteRootPolicy(install string) pluginapi.NginxPolicy {
	return pluginapi.NginxPolicyWithSiteRoots([]string{filepath.Join(install, "sites")})
}

func siteRootVHost(root string) string {
	return `server {
    listen 80;
    server_name d.example.com;
    root ` + root + `;
}
`
}

func siteAliasVHost(alias string) string {
	return `server {
    listen 80;
    server_name d.example.com;
    location / {
        alias ` + alias + `;
    }
}
`
}

func assertSiteRootAccepted(t *testing.T, fragment string, policy pluginapi.NginxPolicy) {
	t.Helper()
	if err := pluginapi.ValidateNginxVHostFragment([]byte(fragment), policy); err != nil {
		t.Fatalf("期望通过，实际拒绝：%v；配置：%s", err, fragment)
	}
}

// assertSiteRootRejected 同时断言「确实拒绝」与「拒绝理由命中所测收口」，
// 并在通过时打 REJECT 行，便于验收时逐条贴证据（不是只跑一个汇总 PASS）。
func assertSiteRootRejected(t *testing.T, name, fragment string, policy pluginapi.NginxPolicy, want string) {
	t.Helper()
	err := pluginapi.ValidateNginxVHostFragment([]byte(fragment), policy)
	if err == nil {
		t.Fatalf("REJECT 缺失：%s 期望被拒，实际通过", name)
	}
	if !strings.Contains(err.Error(), want) {
		t.Fatalf("REJECT 理由不符：%s，错误 %q 不含 %q", name, err.Error(), want)
	}
	t.Logf("REJECT %s: %v", name, err)
}

// TestNginxPolicyWithSiteRootsKeepsDefaults 锁定 P1 的两条不变量：
// DefaultNginxPolicy 默认仍是 /var/www/；helper 除 SiteRootPrefixes 外不清空任何字段。
func TestNginxPolicyWithSiteRootsKeepsDefaults(t *testing.T) {
	defaults := pluginapi.DefaultNginxPolicy()
	if want := []string{"/var/www/"}; !reflect.DeepEqual(defaults.SiteRootPrefixes, want) {
		t.Fatalf("默认站点根 = %#v，期望 %#v", defaults.SiteRootPrefixes, want)
	}

	policy := pluginapi.NginxPolicyWithSiteRoots([]string{"/opt/kore/sites"})
	wantPrefixes := []string{"/var/www/", "/opt/kore/sites/"}
	if !reflect.DeepEqual(policy.SiteRootPrefixes, wantPrefixes) {
		t.Fatalf("注入后站点根 = %#v，期望 %#v", policy.SiteRootPrefixes, wantPrefixes)
	}
	// 把注入字段换回默认值后，整结构必须与 DefaultNginxPolicy() 逐字段相同。
	policy.SiteRootPrefixes = defaults.SiteRootPrefixes
	if !reflect.DeepEqual(policy, defaults) {
		t.Fatalf("helper 改动了其它默认字段：helper=%#v defaults=%#v", policy, defaults)
	}

	// 与 FileWriteOptionsWithDirs 同口径：补尾斜杠 / 规范化 / 去重 / 非法逐条丢弃，
	// 且默认 /var/www/ 始终保留（ADR-0076 §8「扩大而非替换」）。
	got := pluginapi.NginxPolicyWithSiteRoots([]string{
		"/opt/kore/sites", "/opt/kore//sites/", "relative", "/", "/opt/$install/sites",
	}).SiteRootPrefixes
	if !reflect.DeepEqual(got, wantPrefixes) {
		t.Fatalf("规范化/去重/丢弃结果 = %#v，期望 %#v", got, wantPrefixes)
	}
}

// TestSiteRootInstallDirRootAndAliasAccepted 是 P2 的正例：安装内 root/alias 真目录
// 注入后通过；尚未创建的站点目录按「存在的最长前缀」解析，也不得被误拒。
func TestSiteRootInstallDirRootAndAliasAccepted(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows 路径与符号链接语义不同，本用例只取类 Unix 证据")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	domainRoot := filepath.Join(sites, "d.example.com")
	if err := os.MkdirAll(domainRoot, 0o755); err != nil {
		t.Fatalf("建站点目录失败：%v", err)
	}
	policy := siteRootPolicy(install)

	assertSiteRootAccepted(t, siteRootVHost(domainRoot), policy)
	assertSiteRootAccepted(t, siteAliasVHost(domainRoot), policy)

	pending := filepath.Join(sites, "pending.example.com")
	if _, err := os.Lstat(pending); !os.IsNotExist(err) {
		t.Fatalf("待测目录应不存在：%v", err)
	}
	assertSiteRootAccepted(t, siteRootVHost(pending), policy)
	assertSiteRootAccepted(t, siteAliasVHost(pending), policy)

	// 前缀内的真软链（目标仍在前缀内）照常通过：收口不是「见软链就拒」。
	realDir := filepath.Join(sites, "real.example.com")
	if err := os.Mkdir(realDir, 0o755); err != nil {
		t.Fatalf("建真实目录失败：%v", err)
	}
	link := filepath.Join(sites, "link.example.com")
	if err := os.Symlink(realDir, link); err != nil {
		t.Skipf("当前环境不支持创建符号链接：%v", err)
	}
	assertSiteRootAccepted(t, siteRootVHost(link), policy)
	assertSiteRootAccepted(t, siteAliasVHost(link), policy)
}

// TestSiteRootDefaultVarWWWStillAccepted 锁定「既有站点不迁移」：未注入时 /var/www/ 仍过；
// 注入安装根后集合只扩大，旧默认继续合法（ADR-0069 §2 #4 / ADR-0076 §8）。
func TestSiteRootDefaultVarWWWStillAccepted(t *testing.T) {
	rootFragment := siteRootVHost("/var/www/d.example.com")
	aliasFragment := siteAliasVHost("/var/www/d.example.com")
	assertSiteRootAccepted(t, rootFragment, pluginapi.DefaultNginxPolicy())
	assertSiteRootAccepted(t, aliasFragment, pluginapi.DefaultNginxPolicy())

	policy := siteRootPolicy(t.TempDir())
	assertSiteRootAccepted(t, rootFragment, policy)
	assertSiteRootAccepted(t, aliasFragment, policy)
}

// TestSiteRootSymlinkEscapeRejected 是 P2 的核心反例：真软链指向 config / data /
// 兄弟目录 / /etc / / 时，root 与 alias 都必须 REJECT，错误带原文与解析后路径。
func TestSiteRootSymlinkEscapeRejected(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows 符号链接需要特权，语义不同，本用例只取类 Unix 证据")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	if err := os.MkdirAll(sites, 0o755); err != nil {
		t.Fatalf("建 sites 目录失败：%v", err)
	}
	config := filepath.Join(install, "config")
	data := filepath.Join(install, "data")
	sibling := filepath.Join(install, "sites-evil")
	for _, dir := range []string{config, data, sibling} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("建受控目录失败：%v", err)
		}
	}
	// 真写两个哨兵文件，证明拒绝依据是实际解析到敏感目录，不是字符串 mock。
	for _, file := range []string{filepath.Join(config, "admin.hash"), filepath.Join(data, "state.db")} {
		if err := os.WriteFile(file, []byte("sentinel"), 0o600); err != nil {
			t.Fatalf("写哨兵文件失败：%v", err)
		}
	}
	policy := siteRootPolicy(install)
	dangling := filepath.Join(install, "config-missing")
	if _, err := os.Lstat(dangling); !os.IsNotExist(err) {
		t.Fatalf("悬空软链的目标应不存在：%v", err)
	}

	cases := []struct {
		name   string
		target string
	}{
		{"软链到 <install>/config", config},
		{"软链到 <install>/data", data},
		{"软链到兄弟目录 <install>/sites-evil", sibling},
		{"软链到 /etc", "/etc"},
		{"软链到 /", "/"},
		{"悬空软链到尚不存在的 <install>/config-missing", filepath.Join(install, "config-missing")},
	}
	for index, tc := range cases {
		link := filepath.Join(sites, "escape-"+strconv.Itoa(index)+".example.com")
		if err := os.Symlink(tc.target, link); err != nil {
			t.Skipf("当前环境不支持创建符号链接：%v", err)
		}
		for _, directive := range []string{"root", "alias"} {
			fragment := siteRootVHost(link)
			if directive == "alias" {
				fragment = siteAliasVHost(link)
			}
			t.Run(tc.name+"/"+directive, func(t *testing.T) {
				err := pluginapi.ValidateNginxVHostFragment([]byte(fragment), policy)
				if err == nil {
					t.Fatalf("REJECT 缺失：%s 的 %s 期望被拒，实际通过", tc.name, directive)
				}
				message := err.Error()
				if !strings.Contains(message, "解析符号链接后落在允许前缀外") {
					t.Fatalf("REJECT 理由应来自 realpath 收口：%q", message)
				}
				if !strings.Contains(message, link) {
					t.Fatalf("REJECT 错误应带原文路径 %q：%q", link, message)
				}
				if !strings.Contains(message, tc.target) {
					t.Fatalf("REJECT 错误应带解析后路径 %q：%q", tc.target, message)
				}
				t.Logf("REJECT %s/%s: %v", tc.name, directive, err)
			})
		}
	}
}

// TestSiteRootRealpathResolveErrorFailClosed 验证非 ENOENT 错误（软链环）按拒绝处理，
// 不静默放行；错误带原文且指名 fail-closed。
func TestSiteRootRealpathResolveErrorFailClosed(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows 符号链接需要特权，语义不同，本用例只取类 Unix 证据")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	if err := os.MkdirAll(sites, 0o755); err != nil {
		t.Fatalf("建 sites 目录失败：%v", err)
	}
	loop := filepath.Join(sites, "loop.example.com")
	if err := os.Symlink(loop, loop); err != nil {
		t.Skipf("当前环境不支持创建符号链接：%v", err)
	}
	err := pluginapi.ValidateNginxVHostFragment([]byte(siteRootVHost(loop)), siteRootPolicy(install))
	if err == nil {
		t.Fatal("REJECT 缺失：软链环应被拒绝")
	}
	if !strings.Contains(err.Error(), "realpath 解析失败（fail-closed）") || !strings.Contains(err.Error(), loop) {
		t.Fatalf("软链环应 fail-closed 并带原文路径：%v", err)
	}
	t.Logf("REJECT 软链环/fail-closed: %v", err)
}

// TestSiteRootLexicalRejects 覆盖词法收口反例：变量 / 相对 / .. / 非规范 / 根 /
// 前缀本身 / 前缀边界兄弟目录 / 宿主目录，确保 realpath 收口没有取代原有词法门。
func TestSiteRootLexicalRejects(t *testing.T) {
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	if err := os.MkdirAll(sites, 0o755); err != nil {
		t.Fatalf("建 sites 目录失败：%v", err)
	}
	policy := siteRootPolicy(install)
	cases := []struct {
		name, root, want string
	}{
		{"变量", sites + "/$domain", "不接受变量"},
		{"相对路径", "var/www/x", "绝对路径"},
		{"点点逃逸", sites + "/../config", "规范路径"},
		{"尾斜杠", sites + "/d.example.com/", "规范路径"},
		{"重复分隔符", sites + "//d.example.com", "规范路径"},
		{"根目录", "/", "拒绝 /"},
		{"前缀本身", sites, "不在允许前缀内"},
		{"前缀边界兄弟目录", filepath.Join(install, "sites-evil", "d.example.com"), "不在允许前缀内"},
		{"宿主 /etc", "/etc", "不在允许前缀内"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assertSiteRootRejected(t, tc.name, siteRootVHost(tc.root), policy, tc.want)
		})
	}
}

// TestSiteRootEmptyPrefixesFailClosed 锁定白名单为空时的既有 fail-closed 口径未被 P2 改动。
func TestSiteRootEmptyPrefixesFailClosed(t *testing.T) {
	policy := pluginapi.DefaultNginxPolicy()
	policy.SiteRootPrefixes = nil
	assertSiteRootRejected(t, "白名单为空", siteRootVHost("/var/www/d.example.com"), policy, "白名单为空")
}

// TestSiteRootPrefixItselfSymlinkRejected 覆盖蓝军 P0 #1：整个允许前缀是软链时，
// root/alias 与未创建站点都必须 REJECT（错误点名「允许前缀自身是符号链接」）。
func TestSiteRootPrefixItselfSymlinkRejected(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows 符号链接需要特权，语义不同，本用例只取类 Unix 证据")
	}
	install := t.TempDir()
	config := filepath.Join(install, "config")
	sentinelDir := filepath.Join(config, "d.example.com")
	if err := os.MkdirAll(sentinelDir, 0o755); err != nil {
		t.Fatalf("建哨兵目录失败：%v", err)
	}
	if err := os.WriteFile(filepath.Join(sentinelDir, "admin.hash"), []byte("sentinel"), 0o600); err != nil {
		t.Fatalf("写哨兵文件失败：%v", err)
	}
	sites := filepath.Join(install, "sites")
	if err := os.Symlink(config, sites); err != nil {
		t.Skipf("当前环境不支持创建符号链接：%v", err)
	}
	policy := siteRootPolicy(install)
	value := filepath.Join(sites, "d.example.com")
	assertSiteRootRejected(t, "前缀自身软链/root", siteRootVHost(value), policy, "允许前缀自身是符号链接")
	assertSiteRootRejected(t, "前缀自身软链/alias", siteAliasVHost(value), policy, "允许前缀自身是符号链接")
	assertSiteRootRejected(t, "前缀自身软链/未创建站点", siteRootVHost(filepath.Join(sites, "pending.example.com")), policy, "允许前缀自身是符号链接")
}

// TestSiteRootDanglingIntermediateSymlinkRejected 覆盖蓝军 P0 #2：中间层悬空软链
// （sites/link → ../config-missing）+ 更下一层不存在的 /sub 两级回退时，
// root/alias 都必须 REJECT，错误带原文与解析后真实路径。
func TestSiteRootDanglingIntermediateSymlinkRejected(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows 符号链接需要特权，语义不同，本用例只取类 Unix 证据")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	if err := os.MkdirAll(sites, 0o755); err != nil {
		t.Fatalf("建 sites 目录失败：%v", err)
	}
	missing := filepath.Join(install, "config-missing")
	if _, err := os.Lstat(missing); !os.IsNotExist(err) {
		t.Fatalf("悬空目标应不存在：%v", err)
	}
	cases := []struct {
		name   string
		target string
	}{
		{"相对悬空链", "../config-missing"},
		{"相对悬空链+更深目标", "../config-missing/deep"},
		{"绝对悬空链", missing},
	}
	policy := siteRootPolicy(install)
	for index, tc := range cases {
		link := filepath.Join(sites, "mid-"+strconv.Itoa(index))
		if err := os.Symlink(tc.target, link); err != nil {
			t.Skipf("当前环境不支持创建符号链接：%v", err)
		}
		value := filepath.Join(link, "sub")
		for _, directive := range []string{"root", "alias"} {
			fragment := siteRootVHost(value)
			if directive == "alias" {
				fragment = siteAliasVHost(value)
			}
			t.Run(tc.name+"/"+directive, func(t *testing.T) {
				err := pluginapi.ValidateNginxVHostFragment([]byte(fragment), policy)
				if err == nil {
					t.Fatalf("REJECT 缺失：悬空中间软链 %s 的 %s 实际通过", tc.name, directive)
				}
				message := err.Error()
				if !strings.Contains(message, "解析符号链接后落在允许前缀外") {
					t.Fatalf("REJECT 理由应来自 realpath 落点复核：%q", message)
				}
				if !strings.Contains(message, value) || !strings.Contains(message, "config-missing") {
					t.Fatalf("REJECT 错误应带原文与解析后路径：%q", message)
				}
				t.Logf("REJECT %s/%s: %v", tc.name, directive, err)
			})
		}
	}
}

// TestDisableSymlinksNarrowValidation 覆盖蓝军 P1：disable_symlinks on 可写，
// off / 变量 / 多余参数 / 空参数 / 错大小写一律拒绝。
func TestDisableSymlinksNarrowValidation(t *testing.T) {
	policy := pluginapi.DefaultNginxPolicy()
	assertSiteRootAccepted(t, `server {
    listen 80;
    disable_symlinks on;
    root /var/www/d.example.com;
}
`, policy)
	assertSiteRootAccepted(t, `server {
    listen 80;
    root /var/www/d.example.com;
    location / {
        disable_symlinks on;
    }
}
`, policy)
	cases := []struct {
		name string
		line string
		want string
	}{
		{"off", "    disable_symlinks off;", "只允许 disable_symlinks on"},
		{"变量", "    disable_symlinks $flag;", "只允许 disable_symlinks on"},
		{"多余参数", "    disable_symlinks on extra;", "只允许 disable_symlinks on"},
		{"零参数", "    disable_symlinks ;", "只允许 disable_symlinks on"},
		{"大写 ON", "    disable_symlinks ON;", "只允许 disable_symlinks on"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fragment := "server {\n    listen 80;\n" + tc.line + "\n}\n"
			assertSiteRootRejected(t, tc.name, fragment, policy, tc.want)
		})
	}
}

// TestSiteRootFixPositivesKept 锁定修复没有误拒原正例：安装内新站点（含尚未创建的
// 目录）、未注入/注入后的 /var/www 显式 root 均继续 ACCEPT。
func TestSiteRootFixPositivesKept(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows 路径语义不同，本用例只取类 Unix 证据")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	real := filepath.Join(sites, "d.example.com")
	if err := os.MkdirAll(real, 0o755); err != nil {
		t.Fatalf("建站点目录失败：%v", err)
	}
	policy := siteRootPolicy(install)
	for _, tc := range []struct {
		name   string
		value  string
		policy pluginapi.NginxPolicy
	}{
		{"安装内真目录/root", real, policy},
		{"安装内真目录/alias", real, policy},
		{"未创建的新站点", filepath.Join(sites, "pending.example.com"), policy},
		{"显式 root 默认策略", "/var/www/d.example.com", pluginapi.DefaultNginxPolicy()},
		{"显式 root 注入后", "/var/www/d.example.com", policy},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fragment := siteRootVHost(tc.value)
			if strings.Contains(tc.name, "alias") {
				fragment = siteAliasVHost(tc.value)
			}
			assertSiteRootAccepted(t, fragment, tc.policy)
			t.Logf("ACCEPT %s: %s", tc.name, tc.value)
		})
	}
}
