package pluginapi_test

// 蓝军独立反例（verifier / d1-redteam），与实现者的 nginxconf_siteroot_test.go 不复用。
// 本文件只在 VM 内的源码副本中运行；工作区原件仅作证据留存。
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

func rtPolicy(install string) pluginapi.NginxPolicy {
	return pluginapi.NginxPolicyWithSiteRoots([]string{filepath.Join(install, "sites")})
}

func rtRoot(p string) string {
	return "server {\n listen 80;\n server_name rt.example.com;\n root " + p + ";\n}\n"
}

func rtAlias(p string) string {
	return "server {\n listen 80;\n server_name rt.example.com;\n location / {\n alias " + p + ";\n }\n}\n"
}

func rtReject(t *testing.T, name, fragment string, policy pluginapi.NginxPolicy) {
	t.Helper()
	err := pluginapi.ValidateNginxVHostFragment([]byte(fragment), policy)
	if err == nil {
		t.Errorf("BYPASS %s: 期望 REJECT，实际 ACCEPT（配置：%s）", name, fragment)
		return
	}
	t.Logf("REJECT %s: %v", name, err)
}

func rtAccept(t *testing.T, name, fragment string, policy pluginapi.NginxPolicy) {
	t.Helper()
	if err := pluginapi.ValidateNginxVHostFragment([]byte(fragment), policy); err != nil {
		t.Errorf("FALSE-REJECT %s: 期望 ACCEPT，实际 %v", name, err)
		return
	}
	t.Logf("ACCEPT %s", name)
}

func rtMkdir(t *testing.T, p string) {
	t.Helper()
	if err := os.MkdirAll(p, 0o755); err != nil {
		t.Fatalf("建目录失败 %s: %v", p, err)
	}
}

func rtSentinel(t *testing.T, p string) {
	t.Helper()
	if err := os.WriteFile(p, []byte("redteam-sentinel"), 0o600); err != nil {
		t.Fatalf("写哨兵失败 %s: %v", p, err)
	}
}

// A 组：站点目录自身软链逃逸。root 与 alias 两条指令、绝对/相对/链式/文件目标全覆盖。
func TestRedTeamSymlinkEscapes(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("类 Unix 软链语义")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	config := filepath.Join(install, "config")
	data := filepath.Join(install, "data")
	pluginData := filepath.Join(data, "plugin-data")
	sibling := filepath.Join(install, "sites-evil")
	for _, d := range []string{sites, config, data, pluginData, sibling} {
		rtMkdir(t, d)
	}
	rtSentinel(t, filepath.Join(config, "admin.hash"))
	rtSentinel(t, filepath.Join(data, "state.db"))
	rtSentinel(t, filepath.Join(data, "token"))
	rtSentinel(t, filepath.Join(pluginData, "plugin.token"))
	rtSentinel(t, filepath.Join(sibling, "leak.txt"))
	policy := rtPolicy(install)

	// 链式软链第一跳（中间节点，仍在前缀内）。
	chain1 := filepath.Join(sites, "chain1.example.com")
	if err := os.Symlink("../sites-evil", chain1); err != nil {
		t.Fatalf("建链失败: %v", err)
	}

	type tc struct {
		name   string
		target string
	}
	cases := []tc{
		{"软链→install/config(口令哈希)", config},
		{"软链→install/data(state.db/token)", data},
		{"软链→install/data/plugin-data", pluginData},
		{"软链→兄弟目录install/sites-evil", sibling},
		{"软链→/etc", "/etc"},
		{"软链→/", "/"},
		{"悬空软链→install/config-missing", filepath.Join(install, "config-missing")},
		{"相对软链→../config", "../config"},
		{"软链→敏感文件config/admin.hash", filepath.Join(config, "admin.hash")},
		{"链式软链→../sites-evil", chain1},
	}
	for i, c := range cases {
		link := filepath.Join(sites, "rt-"+strconv.Itoa(i)+".example.com")
		if err := os.Symlink(c.target, link); err != nil {
			t.Fatalf("建链失败 %s: %v", link, err)
		}
		rtReject(t, c.name+"/root", rtRoot(link), policy)
		rtReject(t, c.name+"/alias", rtAlias(link), policy)
	}
	// 自指软链环：ELOOP → fail-closed。
	loop := filepath.Join(sites, "rt-loop.example.com")
	if err := os.Symlink(loop, loop); err != nil {
		t.Fatalf("建环失败: %v", err)
	}
	rtReject(t, "软链环ELOOP/root", rtRoot(loop), policy)
	rtReject(t, "软链环ELOOP/alias", rtAlias(loop), policy)
}

// B 组：词法门反例（realpath 门不能取代词法门）。
func TestRedTeamLexical(t *testing.T) {
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	rtMkdir(t, sites)
	policy := rtPolicy(install)
	cases := []struct{ name, path, want string }{
		{"变量$domain", sites + "/$domain", "不接受变量"},
		{"点点逃逸到config", sites + "/../config", "规范路径"},
		{"尾斜杠", sites + "/d.example.com/", "规范路径"},
		{"重复分隔符", sites + "//d.example.com", "规范路径"},
		{"根/", "/", "拒绝 /"},
		{"前缀本身", sites, "不在允许前缀内"},
		{"前缀边界兄弟sites-evil", filepath.Join(install, "sites-evil", "d.example.com"), "不在允许前缀内"},
		{"宿主/etc", "/etc", "不在允许前缀内"},
		{"相对路径", "var/www/x", "绝对路径"},
	}
	for _, c := range cases {
		err := pluginapi.ValidateNginxVHostFragment([]byte(rtRoot(c.path)), policy)
		if err == nil {
			t.Errorf("BYPASS %s: 期望 REJECT，实际 ACCEPT", c.name)
			continue
		}
		if !strings.Contains(err.Error(), c.want) {
			t.Errorf("理由不符 %s: %q 不含 %q", c.name, err.Error(), c.want)
			continue
		}
		t.Logf("REJECT %s: %v", c.name, err)
	}
	// alias 同约束：取两个代表。
	for _, c := range []struct{ name, path string }{{"alias变量", sites + "/$domain"}, {"alias边界", filepath.Join(install, "sites-evil", "d")}} {
		rtReject(t, c.name, rtAlias(c.path), policy)
	}
	// 空白名单 fail-closed。
	nilPolicy := pluginapi.DefaultNginxPolicy()
	nilPolicy.SiteRootPrefixes = nil
	rtReject(t, "白名单为空", rtRoot("/var/www/d.example.com"), nilPolicy)
}

// C 组：正例不得误拒。
func TestRedTeamPositives(t *testing.T) {
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	rtMkdir(t, sites)
	real := filepath.Join(sites, "real.example.com")
	rtMkdir(t, real)
	linked := filepath.Join(sites, "linked.example.com")
	if err := os.Symlink(real, linked); err != nil {
		t.Skipf("软链不可用: %v", err)
	}
	policy := rtPolicy(install)
	rtAccept(t, "安装内真目录/root", rtRoot(real), policy)
	rtAccept(t, "安装内真目录/alias", rtAlias(real), policy)
	rtAccept(t, "前缀内软链/root", rtRoot(linked), policy)
	rtAccept(t, "前缀内软链/alias", rtAlias(linked), policy)
	pending := filepath.Join(sites, "pending.example.com") // 目录尚未创建
	if _, err := os.Lstat(pending); !os.IsNotExist(err) {
		t.Fatalf("待测目录应不存在: %v", err)
	}
	rtAccept(t, "未创建的新站点/root", rtRoot(pending), policy)
	rtAccept(t, "未创建的新站点/alias", rtAlias(pending), policy)
	rtAccept(t, "显式root(/var/www)/默认策略", rtRoot("/var/www/d.example.com"), pluginapi.DefaultNginxPolicy())
	rtAccept(t, "显式root(/var/www)/注入后", rtRoot("/var/www/d.example.com"), policy)
}

// D 组：默认策略与 helper 其它字段不被改动（P1 不变量独立复核）。
func TestRedTeamDefaultsAndFields(t *testing.T) {
	d := pluginapi.DefaultNginxPolicy()
	t.Logf("DEFAULT SiteRootPrefixes=%q FastCGIDirs=%q ForbiddenProxyPorts=%v MaxDirectives=%d CertPrefixes=%v AuthFilePrefixes=%v",
		d.SiteRootPrefixes, d.FastCGIDirs, d.ForbiddenProxyPorts, d.MaxDirectives, d.CertPrefixes, d.AuthFilePrefixes)
	if !reflect.DeepEqual(d.SiteRootPrefixes, []string{"/var/www/"}) {
		t.Errorf("默认站点根被改动: %#v", d.SiteRootPrefixes)
	}
	p := pluginapi.NginxPolicyWithSiteRoots([]string{"/opt/kore/sites", "/opt/kore//sites/", "relative", "/", "/opt/$x/sites"})
	if !reflect.DeepEqual(p.SiteRootPrefixes, []string{"/var/www/", "/opt/kore/sites/"}) {
		t.Errorf("注入/规范化结果异常: %#v", p.SiteRootPrefixes)
	}
	p.SiteRootPrefixes = d.SiteRootPrefixes
	if !reflect.DeepEqual(p, d) {
		t.Errorf("helper 改了其它默认字段: helper=%#v default=%#v", p, d)
	}
}

// E 组：蓝军新发现——允许前缀自身是软链时的 carve-out。
// 本用例不 FAIL，只把证书级事实原样记录为 REDTEAM-FINDING，供放行裁决。
func TestRedTeamPrefixItselfSymlink(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("类 Unix 软链语义")
	}
	install := t.TempDir()
	config := filepath.Join(install, "config")
	rtMkdir(t, config)
	rtSentinel(t, filepath.Join(config, "admin.hash"))
	// 把 <install>/sites 本身做成指向 config 的软链（F6：父目录组可写时同组用户可做）。
	sites := filepath.Join(install, "sites")
	if err := os.Symlink(config, sites); err != nil {
		t.Skipf("软链不可用: %v", err)
	}
	siteRoot := filepath.Join(sites, "d.example.com")
	rtMkdir(t, filepath.Join(config, "d.example.com"))
	rtSentinel(t, filepath.Join(config, "d.example.com", "admin.hash"))
	policy := rtPolicy(install)
	for _, kind := range []string{"root", "alias"} {
		frag := rtRoot(siteRoot)
		if kind == "alias" {
			frag = rtAlias(siteRoot)
		}
		err := pluginapi.ValidateNginxVHostFragment([]byte(frag), policy)
		if err == nil {
			t.Logf("REDTEAM-FINDING prefix-symlink/%s: ACCEPT <install>/sites→<install>/config；原文 %q → 真实路径 %q", kind, siteRoot, filepath.Join(config, "d.example.com"))
		} else {
			t.Logf("REJECT prefix-symlink/%s: %v", kind, err)
		}
	}
}

// F 组：EACCES fail-closed（非 root 下有效，root 会跳过）。
func TestRedTeamEACCESFailClosed(t *testing.T) {
	if runtime.GOOS == "windows" || os.Geteuid() == 0 {
		t.Skip("非 root 才有权限拒绝语义")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	config := filepath.Join(install, "config")
	rtMkdir(t, sites)
	rtMkdir(t, config)
	rtSentinel(t, filepath.Join(config, "state.db"))
	locked := filepath.Join(sites, "locked")
	rtMkdir(t, locked)
	link := filepath.Join(locked, "x.example.com")
	if err := os.Symlink(config, link); err != nil {
		t.Skipf("软链不可用: %v", err)
	}
	if err := os.Chmod(locked, 0o000); err != nil {
		t.Fatalf("chmod 失败: %v", err)
	}
	t.Cleanup(func() { _ = os.Chmod(locked, 0o755) })
	rtReject(t, "EACCES软链/root", rtRoot(link), rtPolicy(install))
	rtReject(t, "EACCES软链/alias", rtAlias(link), rtPolicy(install))
}

// G 组：悬空「中间」软链 + 再下一层不存在路径。evalSymlinksAllowMissing 的 ENOENT
// 回退只对 value 末段做 Lstat，中间悬空链会被最长存在前缀洗成字面路径。
func TestRedTeamDanglingIntermediateSymlink(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("类 Unix 软链语义")
	}
	install := t.TempDir()
	sites := filepath.Join(install, "sites")
	rtMkdir(t, sites)
	link := filepath.Join(sites, "link")
	if err := os.Symlink("../config-missing", link); err != nil {
		t.Skipf("软链不可用: %v", err)
	}
	vhostPath := filepath.Join(link, "sub")
	policy := rtPolicy(install)
	for _, kind := range []string{"root", "alias"} {
		frag := rtRoot(vhostPath)
		if kind == "alias" {
			frag = rtAlias(vhostPath)
		}
		err := pluginapi.ValidateNginxVHostFragment([]byte(frag), policy)
		if err == nil {
			t.Logf("REDTEAM-FINDING dangling-intermediate/%s: ACCEPT 原文 %q → 真实路径 <install>/config-missing/sub（当前尚不存在）", kind, vhostPath)
		} else {
			t.Logf("REJECT dangling-intermediate/%s: %v", kind, err)
		}
	}
}
