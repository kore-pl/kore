package installer_test

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/pengtang1024/kore/internal/core/installer"
)

// 冲突声明（conflicts）的回归测试。
//
// 背景：`docs/PLUGIN-PROTOCOL.md` §3.1 与 §11 早已规定「conflicts 与已装集合求交，
// 有交集即拒绝安装并回 E_CONFLICT」，但内核实现里该字段只被用来校验 id 合法性，
// 安装路径从未检查——两个互斥插件（db-mysql / db-postgres）可以被同时装上。
// 这些用例锁住修复后的行为，防止被后来者当作死代码删掉。

// pkgEntries 构造一份 id / entry / capabilities 自洽的包内容。
//
// 不能用通用 validEntries：它把可执行文件写死成 bin/site，而 registry 要求
// entry == bin/<id>、capability 的能力域也必须是 <id>，否则安装期就被拒。
func pkgEntries(t *testing.T, id, version string, conflicts []string) []tarEntry {
	t.Helper()
	overrides := map[string]any{
		"id":           id,
		"version":      version,
		"entry":        "bin/" + id,
		"capabilities": []string{id + ":read"},
	}
	if conflicts != nil {
		overrides["conflicts"] = conflicts
	}
	return []tarEntry{
		fileEntry("info.json", string(manifestJSON(t, overrides))),
		execEntry("bin/"+id, "#!/bin/sh\nexit 0\n"),
	}
}

// installPlugin 打包并安装一个自洽的插件；失败即 Fatal。
func installPlugin(t *testing.T, f *fixture, id, version string, conflicts []string) {
	t.Helper()
	pkg := writePackage(t, t.TempDir(), id+"-"+version+".tar.gz", pkgEntries(t, id, version, conflicts))
	if _, err := f.inst.Install(pkg); err != nil {
		t.Fatalf("安装 %s@%s 失败: %v", id, version, err)
	}
}

// tryInstall 打包并安装，返回错误（不 Fatal）。
func tryInstall(t *testing.T, f *fixture, id, version string, conflicts []string) error {
	t.Helper()
	pkg := writePackage(t, t.TempDir(), id+"-"+version+".tar.gz", pkgEntries(t, id, version, conflicts))
	_, err := f.inst.Install(pkg)
	return err
}

// TestInstallRejectsConflictWithInstalled 验证待装包的 conflicts 命中已装插件时被拒。
func TestInstallRejectsConflictWithInstalled(t *testing.T) {
	f := newFixture(t, installer.Limits{})
	installPlugin(t, f, "alpha", "0.1.0", nil)

	err := tryInstall(t, f, "beta", "0.1.0", []string{"alpha"})
	if err == nil {
		t.Fatal("与已装插件冲突的包应被拒绝，实际安装成功")
	}
	if !errors.Is(err, installer.ErrConflict) {
		t.Fatalf("应返回 ErrConflict，实际: %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(f.pluginRoot(), "beta")); statErr == nil {
		t.Fatal("被拒绝的安装不应留下 beta 目录")
	}
}

// TestInstallRejectsReverseConflict 验证已装插件单方面声明冲突时也能拦住。
//
// 现实场景：老版本插件不会回填 conflicts，只能靠反向扫描兜住。
func TestInstallRejectsReverseConflict(t *testing.T) {
	f := newFixture(t, installer.Limits{})
	// alpha 单方面声明与 gamma 冲突（gamma 此时还没装）。
	installPlugin(t, f, "alpha", "0.1.0", []string{"gamma"})

	err := tryInstall(t, f, "gamma", "0.1.0", nil)
	if err == nil {
		t.Fatal("已装插件声明冲突时，新装插件应被拒绝")
	}
	if !errors.Is(err, installer.ErrConflict) {
		t.Fatalf("应返回 ErrConflict，实际: %v", err)
	}
}

// TestInstallAllowsNonConflicting 验证无冲突的插件照常可装（别把护栏做成墙）。
func TestInstallAllowsNonConflicting(t *testing.T) {
	f := newFixture(t, installer.Limits{})
	installPlugin(t, f, "alpha", "0.1.0", []string{"something-else"})

	if err := tryInstall(t, f, "beta", "0.1.0", nil); err != nil {
		t.Fatalf("不冲突的插件应可安装，实际: %v", err)
	}
}

// TestInstallAllowsSameIDConflictDecl 验证「声明与自己冲突」不阻断自身安装。
//
// 这种写法没有语义（自己不会和自己同时存在），跳过而不是误拒。
func TestInstallAllowsSameIDConflictDecl(t *testing.T) {
	f := newFixture(t, installer.Limits{})
	if err := tryInstall(t, f, "alpha", "0.1.0", []string{"alpha"}); err != nil {
		t.Fatalf("自己声明与自己冲突不应阻断安装，实际: %v", err)
	}
}
