package privilege

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/internal/platform"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件的测试替身只用普通临时目录与内存账本：不依赖 root、不创建系统账户，
// 但把「属主」显式建模，因此可以逐条验证「属主不符 REJECT / 绝不静默 chown」。

type dpCollectAuditor struct {
	events []Event
	fail   bool
}

func (a *dpCollectAuditor) Record(_ context.Context, ev Event) error {
	if a.fail {
		return errors.New("审计库不可写")
	}
	a.events = append(a.events, ev)
	return nil
}

type dpCollectChanges struct{ changes []HostChange }

func (c *dpCollectChanges) RecordHostChange(_ context.Context, change HostChange) error {
	c.changes = append(c.changes, change)
	return nil
}

type dpFailRunner struct{ called bool }

func (r *dpFailRunner) Run(context.Context, []string, string, string) (int, error) {
	r.called = true
	return -1, errors.New("dir_provision 不应走 exec")
}

type dpIdentity struct {
	accounts map[string]platform.Account
	err      error
}

func (i *dpIdentity) Current() (platform.Account, error) {
	return platform.Account{}, platform.ErrUnsupported
}
func (i *dpIdentity) Lookup(name string) (platform.Account, bool, error) {
	if i.err != nil {
		return platform.Account{}, false, i.err
	}
	acct, ok := i.accounts[name]
	return acct, ok, nil
}
func (i *dpIdentity) Ensure(string, []string) (platform.Account, error) {
	return platform.Account{}, platform.ErrUnsupported
}
func (i *dpIdentity) Apply(*exec.Cmd, platform.Account) error { return platform.ErrUnsupported }

type dpAccess struct {
	owners map[string]string
	calls  []string
	fail   bool
}

func (a *dpAccess) Own(path string, acct platform.Account, mode os.FileMode) error {
	a.calls = append(a.calls, path)
	if a.fail {
		return errors.New("chown 失败")
	}
	if old, ok := a.owners[path]; ok && old != acct.Name {
		return fmt.Errorf("属主已被 %s 占用，不能改为 %s", old, acct.Name)
	}
	a.owners[path] = acct.Name
	return os.Chmod(path, mode)
}
func (a *dpAccess) Take(string, platform.Account) error { return platform.ErrUnsupported }
func (a *dpAccess) Traversable(string) error            { return platform.ErrUnsupported }

// dpVerify 用内存账本模拟 platform.VerifyOwner：同时比对属主/属组名与实际 mode。
func dpVerify(owners map[string]string) func(string, string, string, os.FileMode) error {
	return func(path, owner, group string, mode os.FileMode) error {
		got, ok := owners[path]
		if !ok || got != owner || group != owner {
			return fmt.Errorf("属主/属组 %q/%q 不符（期望 %q）", got, group, owner)
		}
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if perm := info.Mode().Perm(); perm != mode.Perm() {
			return fmt.Errorf("权限 %04o 不符（期望 %04o）", perm, mode.Perm())
		}
		return nil
	}
}

func dpAction() pluginapi.RootAction {
	return pluginapi.RootAction{
		ID:          "site-provision-dir",
		Description: "预置站点根目录",
		DirProvision: &pluginapi.DirProvision{
			TargetTemplate: pluginapi.DirProvisionTargetTemplate,
			Mode:           pluginapi.DirProvisionMode,
			OwnerSource:    pluginapi.DirProvisionOwnerSourcePluginIdentity,
		},
	}
}

func dpSetup(t *testing.T, root string) string {
	t.Helper()
	layout := filepath.Join(root, "sites")
	if err := os.MkdirAll(layout, 0o755); err != nil {
		t.Fatalf("预置安装布局失败：%v", err)
	}
	return layout
}

func dpOptions(root string, owners map[string]string) (*DirProvisionOptions, *dpAccess) {
	access := &dpAccess{owners: owners}
	identity := &dpIdentity{accounts: map[string]platform.Account{
		"kore-site":  {Name: "kore-site", UID: 1001, GID: 1001},
		"kore-other": {Name: "kore-other", UID: 1002, GID: 1002},
	}}
	return &DirProvisionOptions{
		InstallRoot: root,
		Identity:    identity,
		Access:      access,
		VerifyOwner: dpVerify(owners),
	}, access
}

func dpNewService(opts *DirProvisionOptions, audit *dpCollectAuditor, changes *dpCollectChanges, root bool) (*Service, *dpFailRunner) {
	runner := &dpFailRunner{}
	svc := New(Options{
		Auditor:        audit,
		ChangeRecorder: changes,
		Runner:         runner,
		Root:           func() bool { return root },
		DirProvision:   opts,
	})
	return svc, runner
}

func dpExecute(t *testing.T, svc *Service, domain, content string, args ...string) *pluginapi.Error {
	t.Helper()
	req := Request{Actor: "admin", PluginID: "site", Action: dpAction(), Args: args}
	req.Content = content
	_, err := svc.Execute(context.Background(), req)
	if err == nil {
		return nil
	}
	var perr *pluginapi.Error
	if !errors.As(err, &perr) {
		t.Fatalf("期望协议错误，实际 %T: %v", err, err)
	}
	return perr
}

// 正例：合法预置 + 幂等 no-op。审计 begin/end 各一对，不写 changes.jsonl，不走 exec。
func TestDirProvisionProvisionAndIdempotent(t *testing.T) {
	root := t.TempDir()
	layout := dpSetup(t, root)
	owners := map[string]string{}
	opts, access := dpOptions(root, owners)
	audit, changes := &dpCollectAuditor{}, &dpCollectChanges{}
	svc, runner := dpNewService(opts, audit, changes, true)

	if perr := dpExecute(t, svc, "example.com", "", "example.com"); perr != nil {
		t.Fatalf("合法预置应 ACCEPT，实际 %s: %s", perr.Code, perr.Message)
	}
	target := filepath.Join(layout, "example.com")
	info, err := os.Lstat(target)
	if err != nil || !info.IsDir() {
		t.Fatalf("目标目录未建成：%v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o755 {
		t.Fatalf("目录权限应为 0755，实际 %04o", perm)
	}
	if owners[target] != "kore-site" || len(access.calls) != 1 {
		t.Fatalf("属主应派生为 kore-site 且只设置一次：%v / %v", owners, access.calls)
	}
	if runner.called {
		t.Fatal("dir_provision 不得走 os/exec")
	}
	if len(changes.changes) != 0 {
		t.Fatalf("安装内 A 圈不得写 changes.jsonl：%+v", changes.changes)
	}
	if len(audit.events) != 2 || audit.events[0].Phase != PhaseBegin || audit.events[1].Phase != PhaseEnd {
		t.Fatalf("审计应 begin+end 两条：%+v", audit.events)
	}
	if !strings.Contains(audit.events[1].Argv, target) || !strings.Contains(audit.events[1].Argv, "kore-site") ||
		!strings.Contains(audit.events[1].Argv, "0755") {
		t.Fatalf("end 审计应记 target/owner/mode：%q", audit.events[1].Argv)
	}
	for _, ev := range audit.events {
		if ev.Decision != DecisionAllow || ev.FileWrite != nil {
			t.Fatalf("审计形状不符：%+v", ev)
		}
	}

	// 站点在自己的目录里建了内容后再次预置：契约一致 → no-op，不重复 chown。
	file := filepath.Join(target, "index.html")
	if err := os.WriteFile(file, []byte("hello"), 0o644); err != nil {
		t.Fatalf("模拟站点写入失败：%v", err)
	}
	owners[file] = "kore-site"
	if perr := dpExecute(t, svc, "example.com", "", "example.com"); perr != nil {
		t.Fatalf("幂等预置应 ACCEPT no-op，实际 %s: %s", perr.Code, perr.Message)
	}
	if len(access.calls) != 1 {
		t.Fatalf("幂等路径不得再 chmod/chown：%+v", access.calls)
	}
	if len(changes.changes) != 0 || len(audit.events) != 4 {
		t.Fatalf("幂等也不得写账本，且仍需 begin/end：changes=%+v audit=%+v", changes.changes, audit.events)
	}

	// idempotent 的 end 审计应标记 created=false。
	if !strings.Contains(audit.events[3].Argv, "created=false") {
		t.Fatalf("幂等 end 审计应标 created=false：%q", audit.events[3].Argv)
	}
}

// 反例表：每条都应 E_INVALID，且不产生任何新的属主设置（绝不静默 chown）。
func TestDirProvisionRejects(t *testing.T) {
	cases := []struct {
		name    string
		args    []string
		content string
		prepare func(t *testing.T, root, layout string, owners map[string]string)
	}{
		{name: "domain 含 .. 拒绝", args: []string{"a..b"}},
		{name: "domain 含 ..// 逃逸拒绝", args: []string{"a/../b"}},
		{name: "domain 含反斜杠拒绝", args: []string{"a\\b"}},
		{name: "domain 为空拒绝", args: []string{""}},
		{name: "args 数量不为 1 拒绝", args: []string{"a", "b"}},
		{name: "请求带正文拒绝", args: []string{"example.com"}, content: "hello"},
		{name: "软链目标逃逸到兄弟目录拒绝", args: []string{"evil"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			sibling := filepath.Join(root, "sites-evil")
			if err := os.MkdirAll(sibling, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(sibling, filepath.Join(layout, "evil")); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "软链目标逃逸到 config 拒绝", args: []string{"cfg"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			if err := os.MkdirAll(filepath.Join(root, "config"), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(filepath.Join(root, "config"), filepath.Join(layout, "cfg")); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "父目录是软链拒绝", args: []string{"example.com"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			if err := os.Remove(layout); err != nil {
				t.Fatal(err)
			}
			if err := os.MkdirAll(filepath.Join(root, "data"), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(filepath.Join(root, "data"), layout); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "父目录缺失拒绝", args: []string{"example.com"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			if err := os.Remove(layout); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "父目录 group-writable 拒绝", args: []string{"example.com"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			if err := os.Chmod(layout, 0o775); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "属主不符冲突 REJECT", args: []string{"example.com"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			target := filepath.Join(layout, "example.com")
			if err := os.MkdirAll(target, 0o755); err != nil {
				t.Fatal(err)
			}
			owners[target] = "kore-other"
		}},
		{name: "非 0755 冲突 REJECT", args: []string{"example.com"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			target := filepath.Join(layout, "example.com")
			if err := os.MkdirAll(target, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Chmod(target, 0o777); err != nil {
				t.Fatal(err)
			}
			owners[target] = "kore-site"
		}},
		{name: "含未知内容（内嵌软链）REJECT", args: []string{"example.com"}, prepare: func(t *testing.T, root, layout string, owners map[string]string) {
			target := filepath.Join(layout, "example.com")
			if err := os.MkdirAll(target, 0o755); err != nil {
				t.Fatal(err)
			}
			owners[target] = "kore-site"
			if err := os.MkdirAll(filepath.Join(root, "config"), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(filepath.Join(root, "config"), filepath.Join(target, "leak")); err != nil {
				t.Fatal(err)
			}
		}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			layout := dpSetup(t, root)
			owners := map[string]string{}
			opts, access := dpOptions(root, owners)
			audit, changes := &dpCollectAuditor{}, &dpCollectChanges{}
			svc, runner := dpNewService(opts, audit, changes, true)
			if tc.prepare != nil {
				tc.prepare(t, root, layout, owners)
			}
			perr := dpExecute(t, svc, tc.args[0], tc.content, tc.args...)
			if perr == nil {
				t.Fatal("反例应 REJECT，实际 ACCEPT")
			}
			if perr.Code != pluginapi.E_INVALID {
				t.Fatalf("应 E_INVALID，实际 %s: %s", perr.Code, perr.Message)
			}
			t.Logf("REJECT %s: %s", tc.name, perr.Message)
			if len(access.calls) != 0 {
				t.Fatalf("拒绝路径不得设置属主/权限：%+v", access.calls)
			}
			if runner.called || len(changes.changes) != 0 {
				t.Fatalf("拒绝路径不得走 exec 或写账本：runner=%t changes=%+v", runner.called, changes.changes)
			}
		})
	}
}

// 审计 fail-closed：审计写不进去就不建目录；服务未装配 / 非 root 也一律拒绝。
func TestDirProvisionServiceGates(t *testing.T) {
	root := t.TempDir()
	layout := dpSetup(t, root)
	target := filepath.Join(layout, "example.com")

	// begin 审计失败 → fail-closed，目录不存在。
	audit := &dpCollectAuditor{fail: true}
	opts, _ := dpOptions(root, map[string]string{})
	svc, _ := dpNewService(opts, audit, &dpCollectChanges{}, true)
	perr := dpExecute(t, svc, "example.com", "", "example.com")
	if perr == nil || perr.Code != pluginapi.E_INTERNAL {
		t.Fatalf("审计失败应 E_INTERNAL，实际 %+v", perr)
	}
	if _, err := os.Lstat(target); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("审计失败不得建目录：%v", err)
	}

	// 执行面未装配 → E_UNSUPPORTED。
	svc2, _ := dpNewService(nil, &dpCollectAuditor{}, &dpCollectChanges{}, true)
	perr = dpExecute(t, svc2, "example.com", "", "example.com")
	if perr == nil || perr.Code != pluginapi.E_UNSUPPORTED {
		t.Fatalf("未装配应 E_UNSUPPORTED，实际 %+v", perr)
	}

	// 非 root → E_NEED_ROOT。
	svc3, _ := dpNewService(opts, &dpCollectAuditor{}, &dpCollectChanges{}, false)
	perr = dpExecute(t, svc3, "example.com", "", "example.com")
	if perr == nil || perr.Code != pluginapi.E_NEED_ROOT {
		t.Fatalf("非 root 应 E_NEED_ROOT，实际 %+v", perr)
	}
	if _, err := os.Lstat(target); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("门控拒绝不得建目录：%v", err)
	}

	// writes_host=true 的声明应被 schema 拒绝（安装内 A 圈）。
	bad := dpAction()
	bad.WritesHost = true
	bad.Target = "/etc/somewhere"
	svc4, _ := dpNewService(opts, &dpCollectAuditor{}, &dpCollectChanges{}, true)
	_, err := svc4.Execute(context.Background(), Request{Actor: "admin", PluginID: "site", Action: bad, Args: []string{"example.com"}})
	var perr2 *pluginapi.Error
	if !errors.As(err, &perr2) || perr2.Code != pluginapi.E_INVALID {
		t.Fatalf("writes_host=true 应 E_INVALID，实际 %v", err)
	}
}

// R5-b 回归（G-08 回派）：Perm() 会剥掉 setuid/setgid/sticky 位，把四位 mode
// 伪装成 0755 幂等 no-op。本表逐条验证完整 mode 判定：四位目录 / 内嵌文件全 REJECT，
// end 审计回显真实四位 mode；0755 仍幂等 ACCEPT，0777 / 0775 仍 REJECT。
func TestDirProvisionFourDigitModeBits(t *testing.T) {
	cases := []struct {
		name     string
		dirMode  os.FileMode
		fileMode os.FileMode // 非 0 → 在 docroot 内嵌一个该 mode 的文件
		accept   bool
		wantMode string
	}{
		{name: "正常 0755 幂等 ACCEPT", dirMode: 0o755, accept: true, wantMode: "0755"},
		{name: "目录 0777 group/other-writable REJECT", dirMode: 0o777, wantMode: "0777"},
		{name: "目录 0775 group-writable REJECT", dirMode: 0o775, wantMode: "0775"},
		{name: "目录 setuid 4755 REJECT", dirMode: os.ModeSetuid | 0o755, wantMode: "4755"},
		{name: "目录 setgid 2755 REJECT", dirMode: os.ModeSetgid | 0o755, wantMode: "2755"},
		{name: "目录 sticky 1755 REJECT", dirMode: os.ModeSticky | 0o755, wantMode: "1755"},
		{name: "目录 setuid+setgid 6755 REJECT", dirMode: os.ModeSetuid | os.ModeSetgid | 0o755, wantMode: "6755"},
		{name: "docroot 内嵌 setuid 4755 文件 REJECT", dirMode: 0o755, fileMode: os.ModeSetuid | 0o755, wantMode: "4755"},
		{name: "docroot 内嵌 setgid 2755 文件 REJECT", dirMode: 0o755, fileMode: os.ModeSetgid | 0o755, wantMode: "2755"},
		{name: "docroot 内嵌 sticky 1755 文件 REJECT", dirMode: 0o755, fileMode: os.ModeSticky | 0o755, wantMode: "1755"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			layout := dpSetup(t, root)
			owners := map[string]string{}
			opts, access := dpOptions(root, owners)
			audit, changes := &dpCollectAuditor{}, &dpCollectChanges{}
			svc, runner := dpNewService(opts, audit, changes, true)

			target := filepath.Join(layout, "example.com")
			if err := os.MkdirAll(target, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.Chmod(target, tc.dirMode); err != nil {
				t.Fatal(err)
			}
			info, err := os.Lstat(target)
			if err != nil {
				t.Fatal(err)
			}
			if got := dpModeBits(info.Mode()); got != dpModeBits(tc.dirMode) {
				t.Fatalf("环境未能落上目录 mode %s（实际 %s），本用例无证明力", dpModeText(tc.dirMode), dpModeText(got))
			}
			owners[target] = "kore-site"

			if tc.fileMode != 0 {
				file := filepath.Join(target, "tool")
				if err := os.WriteFile(file, []byte("tool"), 0o644); err != nil {
					t.Fatal(err)
				}
				if err := os.Chmod(file, tc.fileMode); err != nil {
					t.Fatal(err)
				}
				finfo, err := os.Lstat(file)
				if err != nil {
					t.Fatal(err)
				}
				if got := dpModeBits(finfo.Mode()); got != dpModeBits(tc.fileMode) {
					t.Fatalf("环境未能落上文件 mode %s（实际 %s），本用例无证明力", dpModeText(tc.fileMode), dpModeText(got))
				}
				owners[file] = "kore-site"
			}

			perr := dpExecute(t, svc, "example.com", "", "example.com")
			if len(audit.events) != 2 {
				t.Fatalf("审计应 begin+end 两条：%+v", audit.events)
			}
			endArgv := audit.events[1].Argv
			if !strings.Contains(endArgv, "mode="+tc.wantMode) {
				t.Fatalf("end 审计应回显真实 mode=%s：%q", tc.wantMode, endArgv)
			}

			if tc.accept {
				if perr != nil {
					t.Fatalf("0755 幂等应 ACCEPT，实际 %s: %s", perr.Code, perr.Message)
				}
				if !strings.Contains(endArgv, "created=false") {
					t.Fatalf("幂等 end 审计应标 created=false：%q", endArgv)
				}
				if len(access.calls) != 0 {
					t.Fatalf("幂等路径不得再 chmod/chown：%+v", access.calls)
				}
				t.Logf("ACCEPT %s | end=%s", tc.name, endArgv)
				return
			}

			if perr == nil || perr.Code != pluginapi.E_INVALID {
				t.Fatalf("四位 mode 反例应 E_INVALID，实际 %+v", perr)
			}
			if !strings.Contains(perr.Message, tc.wantMode) {
				t.Fatalf("拒绝文案应含真实 mode %s：%q", tc.wantMode, perr.Message)
			}
			if len(access.calls) != 0 || runner.called || len(changes.changes) != 0 {
				t.Fatalf("拒绝路径不得 chmod/chown、走 exec 或写账本：access=%v runner=%t changes=%+v",
					access.calls, runner.called, changes.changes)
			}
			t.Logf("REJECT %s: %s | end=%s", tc.name, perr.Message, endArgv)
		})
	}
}
