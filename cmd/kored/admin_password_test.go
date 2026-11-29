package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/internal/core/auth"
	coreconfig "github.com/pengtang1024/kore/internal/core/config"
)

// withAdminFakes 替换终端/管道/rename 依赖，测试结束自动还原（避免全局泄漏）。
func withAdminFakes(t *testing.T, tty bool, answers ...string) {
	t.Helper()
	oldTTY, oldPrompt, oldStdin, oldRename, oldFirstRun := adminTTY, adminPrompt, adminStdin, adminRenameFile, firstRunTerminal
	queue := append([]string(nil), answers...)
	adminTTY = func() bool { return tty }
	firstRunTerminal = func() bool { return tty }
	adminPrompt = func(_ string, _ io.Writer) (string, error) {
		if len(queue) == 0 {
			return "", errors.New("测试没有更多预置口令")
		}
		answer := queue[0]
		queue = queue[1:]
		return answer, nil
	}
	t.Cleanup(func() {
		adminTTY, adminPrompt, adminStdin, adminRenameFile, firstRunTerminal = oldTTY, oldPrompt, oldStdin, oldRename, oldFirstRun
	})
}

// generatedPassword 从 stdout 里取出唯一一次打印的口令。
func generatedPassword(t *testing.T, stdout string) string {
	t.Helper()
	const marker = "请立即保存）："
	idx := strings.Index(stdout, marker)
	if idx < 0 {
		t.Fatalf("stdout 未包含口令打印行:\n%s", stdout)
	}
	rest := stdout[idx+len(marker):]
	end := strings.Index(rest, "\n")
	if end < 0 {
		end = len(rest)
	}
	plain := strings.TrimSpace(rest[:end])
	if plain == "" {
		t.Fatal("打印的口令为空")
	}
	return plain
}

// loadAdminHash 从配置文件里读出 auth.admin_password_hash。
func loadAdminHash(t *testing.T, path string) string {
	t.Helper()
	snap, _, err := coreconfig.Load(coreconfig.Options{FlagPath: path})
	if err != nil {
		t.Fatalf("写入后的配置无法加载: %v", err)
	}
	return snap.Auth.AdminPasswordHash
}

// TestAdminPasswordGenerateWrites0600AndVerifies 覆盖 P0：--generate 写 0600 配置且口令可校验。
func TestAdminPasswordGenerateWrites0600AndVerifies(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.yaml")
	original := "server:\n  addr: \"127.0.0.1:8787\"\n"
	if err := os.WriteFile(path, []byte(original), 0o644); err != nil {
		t.Fatalf("准备配置失败: %v", err)
	}
	withAdminFakes(t, false)

	var stdout, stderr bytes.Buffer
	code := runAdminPassword([]string{"--generate", "--config", path}, &stdout, &stderr)
	if code != exitOK {
		t.Fatalf("--generate 应退出 0，实际 %d，stderr=%s", code, stderr.String())
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("配置文件不存在: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("配置权限必须 0600，实际 %04o", perm)
	}
	plain := generatedPassword(t, stdout.String())
	if got := strings.Count(stdout.String(), plain); got != 1 {
		t.Fatalf("口令应只打印一次，实际 %d 次", got)
	}
	if strings.Contains(stderr.String(), plain) {
		t.Fatal("stderr 出现了口令明文")
	}
	hash := loadAdminHash(t, path)
	ok, err := auth.VerifyPassword(hash, plain)
	if err != nil || !ok {
		t.Fatalf("生成的口令未通过 auth.VerifyPassword: ok=%v err=%v", ok, err)
	}
	snap, _, err := coreconfig.Load(coreconfig.Options{FlagPath: path})
	if err != nil {
		t.Fatalf("配置加载失败: %v", err)
	}
	if snap.Server.Addr != "127.0.0.1:8787" {
		t.Fatalf("原有键丢失: server.addr=%q", snap.Server.Addr)
	}
}

// TestAdminPasswordSetMismatchErrors 覆盖 --set 两次输入不一致必须报错且不写配置。
func TestAdminPasswordSetMismatchErrors(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.yaml")
	withAdminFakes(t, true, "first-secret", "second-secret")

	var stdout, stderr bytes.Buffer
	code := runAdminPassword([]string{"--set", "--config", path}, &stdout, &stderr)
	if code == exitOK {
		t.Fatal("两次输入不一致时不应退出 0")
	}
	if !strings.Contains(stderr.String(), "不一致") {
		t.Fatalf("stderr 未提示两次输入不一致:\n%s", stderr.String())
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("校验失败时不应写配置，stat err=%v", err)
	}
	combined := stdout.String() + stderr.String()
	for _, secret := range []string{"first-secret", "second-secret"} {
		if strings.Contains(combined, secret) {
			t.Fatalf("输出泄露了口令明文 %q", secret)
		}
	}
}

// TestAdminPasswordSetNonTTYNeedsStdin 覆盖非 TTY 无 --stdin 报错并给 hint。
func TestAdminPasswordSetNonTTYNeedsStdin(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.yaml")
	withAdminFakes(t, false)

	var stdout, stderr bytes.Buffer
	code := runAdminPassword([]string{"--set", "--config", path}, &stdout, &stderr)
	if code == exitOK {
		t.Fatal("非 TTY 且无 --stdin 应报错退出")
	}
	if !strings.Contains(stderr.String(), "--stdin") {
		t.Fatalf("错误信息必须给出 --stdin 提示:\n%s", stderr.String())
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("报错时不应写配置，stat err=%v", err)
	}
}

// TestAdminPasswordSetStdinWritesConfigAndNoLeak 覆盖 --stdin 路径且输出不含口令明文。
func TestAdminPasswordSetStdinWritesConfigAndNoLeak(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.yaml")
	withAdminFakes(t, false)
	const secret = "stdin-secret-pass"
	adminStdin = strings.NewReader(secret + "\n")

	var stdout, stderr bytes.Buffer
	code := runAdminPassword([]string{"--set", "--stdin", "--config", path}, &stdout, &stderr)
	if code != exitOK {
		t.Fatalf("--set --stdin 应退出 0，实际 %d，stderr=%s", code, stderr.String())
	}
	if strings.Contains(stdout.String()+stderr.String(), secret) {
		t.Fatal("stdout/stderr 泄露了口令明文")
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("配置文件不存在: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("配置权限必须 0600，实际 %04o", perm)
	}
	ok, err := auth.VerifyPassword(loadAdminHash(t, path), secret)
	if err != nil || !ok {
		t.Fatalf("--stdin 写入的口令未通过校验: ok=%v err=%v", ok, err)
	}
}

// TestAdminPasswordAtomicRenameFailureKeepsOriginal 覆盖原子写：rename 失败不留坏文件、不打印口令。
func TestAdminPasswordAtomicRenameFailureKeepsOriginal(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.yaml")
	original := "auth:\n  session_ttl: \"12h\"\n"
	if err := os.WriteFile(path, []byte(original), 0o600); err != nil {
		t.Fatalf("准备配置失败: %v", err)
	}
	withAdminFakes(t, false)
	adminRenameFile = func(_, _ string) error { return errors.New("注入的 rename 失败") }

	var stdout, stderr bytes.Buffer
	code := runAdminPassword([]string{"--generate", "--config", path}, &stdout, &stderr)
	if code == exitOK {
		t.Fatal("rename 失败时应返回非 0")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("原配置应保留: %v", err)
	}
	if string(data) != original {
		t.Fatalf("原配置被破坏: %q", string(data))
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("读目录失败: %v", err)
	}
	if len(entries) != 1 {
		names := make([]string, 0, len(entries))
		for _, e := range entries {
			names = append(names, e.Name())
		}
		t.Fatalf("失败后不应残留临时文件，实际 %v", names)
	}
	if strings.Contains(stdout.String(), "只显示这一次") {
		t.Fatal("写入失败时不应打印口令")
	}
}

// TestAdminPasswordHashWritesGivenString 覆盖 --hash 兼容手工/自动化路径。
func TestAdminPasswordHashWritesGivenString(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.yaml")
	hash, err := auth.HashPassword("given-pass")
	if err != nil {
		t.Fatalf("生成哈希失败: %v", err)
	}
	withAdminFakes(t, false)

	var stdout, stderr bytes.Buffer
	code := runAdminPassword([]string{"--hash", hash, "--config", path}, &stdout, &stderr)
	if code != exitOK {
		t.Fatalf("--hash 应退出 0，实际 %d，stderr=%s", code, stderr.String())
	}
	if got := loadAdminHash(t, path); got != hash {
		t.Fatalf("写入的哈希不一致: %q", got)
	}
	ok, err := auth.VerifyPassword(loadAdminHash(t, path), "given-pass")
	if err != nil || !ok {
		t.Fatalf("--hash 写入后校验失败: ok=%v err=%v", ok, err)
	}
}

// TestAdminPasswordRequiresExactlyOneMode 覆盖参数互斥校验。
func TestAdminPasswordRequiresExactlyOneMode(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.yaml")
	withAdminFakes(t, false)
	cases := [][]string{
		{"--config", path},
		{"--generate", "--set", "--config", path},
		{"--hash", "not-a-hash", "--config", path},
	}
	for _, args := range cases {
		var stdout, stderr bytes.Buffer
		if code := runAdminPassword(args, &stdout, &stderr); code == exitOK {
			t.Fatalf("参数 %v 应被拒绝", args)
		}
	}
}

// TestUpsertAdminHashKeepsCommentsAndOtherKeys 覆盖就地改写不重排用户文件。
func TestUpsertAdminHashKeepsCommentsAndOtherKeys(t *testing.T) {
	doc := "server:\n  addr: \"127.0.0.1:8787\"\n\nauth:\n  # 这是用户的注释\n  session_ttl: \"12h\"\n  admin_password_hash: \"old-value\"\n"
	got := upsertAdminHash(doc, "pbkdf2-sha256$600000$YQ==$Yg==")
	for _, want := range []string{"127.0.0.1:8787", "# 这是用户的注释", "session_ttl", "pbkdf2-sha256$600000$YQ==$Yg=="} {
		if !strings.Contains(got, want) {
			t.Fatalf("改写后丢失 %q:\n%s", want, got)
		}
	}
	if strings.Contains(got, "old-value") {
		t.Fatalf("旧哈希未被替换:\n%s", got)
	}
}

// TestFirstRunBootstrapGeneratesOneTimeCredential 覆盖首启凭据主路径：TTY 下生成
// 24 字符随机口令、只打印一次、写回哈希 + initialized=true，本次启动即可登录；
// 重启（哈希已存在）不再打印，配置文件里没有明文。
func TestFirstRunBootstrapGeneratesOneTimeCredential(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	credPath := filepath.Join(t.TempDir(), "initial-admin-credential")
	oldPathFn := initialAdminCredentialPathFn
	initialAdminCredentialPathFn = func(string) string { return credPath }
	defer func() { initialAdminCredentialPathFn = oldPathFn }()
	cfg := bootstrapConfigForTest(t, path)
	withAdminFakes(t, true)

	var stderr bytes.Buffer
	firstRunBootstrap(&cfg, &stderr)
	out := stderr.String()
	if !strings.Contains(out, "Kore 初始管理员凭据（只显示这一次）") {
		t.Fatalf("首启未打印一次性凭据块:\n%s", out)
	}
	plain := bootstrapPassword(t, out)
	if len(plain) != adminPasswordLength {
		t.Fatalf("首启口令长度应为 %d，实际 %d: %q", adminPasswordLength, len(plain), plain)
	}
	if n := strings.Count(out, plain); n != 1 {
		t.Fatalf("TTY 明文应只打印一次，实际 %d 次", n)
	}
	if !strings.Contains(out, credPath) {
		t.Fatalf("TTY 应同时打印凭据文件路径: %s", out)
	}
	if _, err := os.Stat(credPath); err != nil {
		t.Fatalf("TTY 也应生成凭据文件: %v", err)
	}

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("首启应写入配置文件: %v", err)
	}
	if strings.Contains(string(raw), plain) {
		t.Fatalf("配置文件里不得出现明文口令:\n%s", raw)
	}
	if !strings.Contains(string(raw), "initialized: true") {
		t.Fatalf("首启应写 auth.initialized=true:\n%s", raw)
	}
	if cfg.snapshot.Auth.AdminPasswordHash == "" || !cfg.snapshot.Auth.Initialized {
		t.Fatal("内存快照未同步首启哈希，本次启动将无法登录")
	}
	if !cfg.snapshot.Auth.MustChangePassword || !snapHasMustChange(t, path) {
		t.Fatal("首启应设置 must_change_password=true")
	}

	snap, _, err := coreconfig.Load(coreconfig.Options{FlagPath: path})
	if err != nil {
		t.Fatalf("首启后配置无法解析: %v", err)
	}
	ok, err := auth.VerifyPassword(snap.Auth.AdminPasswordHash, plain)
	if err != nil || !ok {
		t.Fatalf("配置里的哈希无法校验首启口令: ok=%v err=%v", ok, err)
	}

	// 重启：哈希已存在 → 一行都不打（一次性凭据不再可得）。
	cfg2 := buildConfig(snap, serveOptions{config: path})
	var restart bytes.Buffer
	firstRunBootstrap(&cfg2, &restart)
	if restart.Len() != 0 {
		t.Fatalf("已有哈希后重启不应再打印凭据:\n%s", restart.String())
	}
}

// TestFirstRunBootstrapNonTTYPrintsNoSecret 覆盖 systemd / 重定向场景（ADR-0055 §3）：
// 也生成哈希与一次性凭据文件，但绝不打印明文，只打印文件路径提示（G-30）。
func TestFirstRunBootstrapNonTTYPrintsNoSecret(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	credPath := filepath.Join(t.TempDir(), "initial-admin-credential")
	oldPathFn := initialAdminCredentialPathFn
	initialAdminCredentialPathFn = func(string) string { return credPath }
	defer func() { initialAdminCredentialPathFn = oldPathFn }()
	cfg := bootstrapConfigForTest(t, path)
	withAdminFakes(t, false)

	var stderr bytes.Buffer
	firstRunBootstrap(&cfg, &stderr)
	out := stderr.String()
	if strings.Contains(out, "管理员口令: ") {
		t.Fatalf("非 TTY 不得打印明文口令:\n%s", out)
	}
	if !strings.Contains(out, "初始管理员凭据已生成") || !strings.Contains(out, credPath) {
		t.Fatalf("非 TTY 应打印凭据文件路径提示:\n%s", out)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("非 TTY 也应写配置哈希，stat err=%v", err)
	}
	if cfg.snapshot.Auth.AdminPasswordHash == "" || !cfg.snapshot.Auth.MustChangePassword {
		t.Fatal("非 TTY 也应写哈希并设置 must_change 标志")
	}
	// ADR-0057 T2：凭据文件两行 username/password、0600；明文不出现在 stderr。
	info, err := os.Stat(credPath)
	if err != nil {
		t.Fatalf("凭据文件未生成: %v", err)
	}
	if got := info.Mode().Perm(); got != 0o600 {
		t.Fatalf("凭据文件权限应为 0600，实际 %04o", got)
	}
	data, err := os.ReadFile(credPath)
	if err != nil {
		t.Fatalf("读凭据文件失败: %v", err)
	}
	if !strings.HasPrefix(string(data), credentialUsernamePrefix+auth.DefaultAdminUsername+"\n"+credentialPasswordPrefix) {
		t.Fatalf("凭据文件不是两行账号/口令格式: %q", string(data))
	}
	plain := strings.TrimSpace(strings.TrimPrefix(string(data), credentialUsernamePrefix+auth.DefaultAdminUsername+"\n"+credentialPasswordPrefix))
	if len(plain) != adminPasswordLength || strings.Contains(out, plain) {
		t.Fatalf("凭据文件内容/交付异常: len=%d, stderr 含明文=%v", len(plain), strings.Contains(out, plain))
	}
	// 首登改密消费后删除（G-30）。
	ConsumeInitialAdminCredential()
	if _, err := os.Stat(credPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("凭据文件消费后应删除，stat err=%v", err)
	}
}

// TestConsumeInitialAdminCredentialUsesStateDir 覆盖 6a31b34 落点：
// 凭据文件写在 <state_dir>/initial-admin-credential，消费钩子绑定同一 state_dir 时
// 必须删到该文件；旧的无参实现解析到安装根会漏删（反例证明绑定 state_dir 必要）。
func TestConsumeInitialAdminCredentialUsesStateDir(t *testing.T) {
	stateDir := t.TempDir()
	cred := filepath.Join(stateDir, "initial-admin-credential")
	if err := os.WriteFile(cred, []byte("username: admin\npassword: <REDACTED>\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	oldPathFn := initialAdminCredentialPathFn
	initialAdminCredentialPathFn = func(base string) string {
		if strings.TrimSpace(base) == "" {
			return filepath.Join(t.TempDir(), "initial-admin-credential") // 安装根另指一处
		}
		return filepath.Join(base, "initial-admin-credential")
	}
	defer func() { initialAdminCredentialPathFn = oldPathFn }()

	consumeInitialAdminCredential(stateDir)
	if _, err := os.Stat(cred); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("绑定 state_dir 后凭据文件应删除，stat err=%v", err)
	}

	// 反例（证明绑定 state_dir 是必要的）：旧的无参消费按安装根解析，
	// 漏删 state_dir 凭据文件。
	if err := os.WriteFile(cred, []byte("username: admin\npassword: <REDACTED>\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	ConsumeInitialAdminCredential()
	if _, err := os.Stat(cred); err != nil {
		t.Fatalf("无参消费不应删到 state_dir 凭据文件（应解析安装根），stat err=%v", err)
	}
}

// TestFirstRunBootstrapKeepsExistingHashSilent 覆盖「已有凭据实例行为不变」：
// 不打印、不写文件、哈希一个字节都不变。
func TestFirstRunBootstrapKeepsExistingHashSilent(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	hash, err := auth.HashPassword("existing-pass")
	if err != nil {
		t.Fatalf("生成哈希失败: %v", err)
	}
	if err := writeAdminPasswordHash(path, hash); err != nil {
		t.Fatalf("写配置失败: %v", err)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读配置失败: %v", err)
	}
	cfg := bootstrapConfigForTest(t, path)
	withAdminFakes(t, true)

	var stderr bytes.Buffer
	firstRunBootstrap(&cfg, &stderr)
	if stderr.Len() != 0 {
		t.Fatalf("已有口令时不应输出任何首启提示:\n%s", stderr.String())
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读配置失败: %v", err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("已有凭据的配置文件被改动")
	}
	if cfg.snapshot.Auth.AdminPasswordHash != hash {
		t.Fatal("已有哈希被改动")
	}
}

// TestFirstRunBootstrapWriteFailureKeepsSecretOut 覆盖写入失败：不打印明文
// （打印了也登不上），只给 CLI 兜底。
func TestFirstRunBootstrapWriteFailureKeepsSecretOut(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	cfg := bootstrapConfigForTest(t, path)
	withAdminFakes(t, true)
	adminRenameFile = func(_, _ string) error { return errors.New("模拟 rename 失败") }

	var stderr bytes.Buffer
	firstRunBootstrap(&cfg, &stderr)
	out := stderr.String()
	if strings.Contains(out, "管理员口令: ") {
		t.Fatalf("写入失败时不得打印无法使用的明文:\n%s", out)
	}
	if !strings.Contains(out, "写入配置失败") || !strings.Contains(out, "admin-password --generate") {
		t.Fatalf("写入失败应给出兜底指引:\n%s", out)
	}
}

// snapHasMustChange 从配置文件确认 must_change_password=true 已落盘。
func snapHasMustChange(t *testing.T, path string) bool {
	t.Helper()
	snap, _, err := coreconfig.Load(coreconfig.Options{FlagPath: path})
	if err != nil {
		t.Fatalf("加载配置失败: %v", err)
	}
	return snap.Auth.MustChangePassword
}

// bootstrapConfigForTest 按 serve 同款语义加载配置（文件不存在 → 默认快照 + Source）。
func bootstrapConfigForTest(t *testing.T, path string) config {
	t.Helper()
	snap, _, err := coreconfig.Load(coreconfig.Options{FlagPath: path})
	if err != nil {
		t.Fatalf("加载配置失败: %v", err)
	}
	return buildConfig(snap, serveOptions{config: path})
}

// bootstrapPassword 从首启输出里取出唯一一次打印的口令。
func bootstrapPassword(t *testing.T, out string) string {
	t.Helper()
	const marker = "管理员口令: "
	idx := strings.Index(out, marker)
	if idx < 0 {
		t.Fatalf("首启输出里没有口令:\n%s", out)
	}
	rest := out[idx+len(marker):]
	if nl := strings.IndexByte(rest, '\n'); nl >= 0 {
		rest = rest[:nl]
	}
	return strings.TrimSpace(rest)
}

// TestAdminPasswordAndServeResolveSameConfig 覆盖「文档路径不自洽」的硬缺口：
// --generate 写的文件必须与 `serve --config` 解析到的是同一个（相对路径按 cwd 归一）。
func TestAdminPasswordAndServeResolveSameConfig(t *testing.T) {
	dir := t.TempDir()
	oldwd, err := os.Getwd()
	if err != nil {
		t.Fatalf("取当前目录失败: %v", err)
	}
	if err := os.Chdir(dir); err != nil {
		t.Fatalf("切换工作目录失败: %v", err)
	}
	t.Cleanup(func() { _ = os.Chdir(oldwd) })

	const rel = "kore-quickstart.yaml"
	withAdminFakes(t, false)
	var stdout, stderr bytes.Buffer
	if code := runAdminPassword([]string{"--generate", "--config", rel}, &stdout, &stderr); code != exitOK {
		t.Fatalf("--generate 应退出 0，实际 %d，stderr=%s", code, stderr.String())
	}
	plain := generatedPassword(t, stdout.String())
	abs := filepath.Join(dir, rel)
	if !strings.Contains(stdout.String(), abs) {
		t.Fatalf("提示必须打印实际写入的绝对路径 %s:\n%s", abs, stdout.String())
	}
	// serve 用完全相同的 --config 语义解析：必须读到刚写的哈希且口令可校验。
	cfg, code := loadConfig(serveOptions{config: rel}, io.Discard)
	if code != exitOK {
		t.Fatalf("serve 用同一 --config 加载配置失败（退出码 %d）", code)
	}
	hash := cfg.snapshot.Auth.AdminPasswordHash
	if hash == "" {
		t.Fatal("serve 解析到的配置里没有 admin_password_hash —— 两边不是同一个文件")
	}
	ok, err := auth.VerifyPassword(hash, plain)
	if err != nil || !ok {
		t.Fatalf("serve 解析到的哈希无法校验生成的口令: ok=%v err=%v", ok, err)
	}
	data, err := os.ReadFile(abs)
	if err != nil {
		t.Fatalf("读配置文件失败: %v", err)
	}
	if !strings.Contains(string(data), hash) {
		t.Fatal("serve 解析到的哈希不在 admin-password 写入的文件里")
	}
}

// TestCredentialLifecycleGuard 覆盖凭据生命周期守门三判据：已有哈希 / initialized=true /
// 本实例凭据文件已存在，任一为真都必须完全跳过（不写哈希、不写凭据文件、不打印）。
func TestCredentialLifecycleGuard(t *testing.T) {
	cases := []struct {
		name     string
		config   string
		credFile bool
	}{
		{"hash_present", "auth:\n  admin_password_hash: \"pbkdf2-sha256$600000$YQ==$Yg==\"\n", false},
		{"initialized_true", "auth:\n  initialized: true\n", false},
		{"credential_file_present", "server:\n  addr: \"127.0.0.1:1\"\n", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			cfg := filepath.Join(root, "config.yaml")
			if err := os.WriteFile(cfg, []byte(tc.config), 0o600); err != nil {
				t.Fatalf("写配置失败: %v", err)
			}
			cred := filepath.Join(root, "state", "initial-admin-credential")
			if err := os.MkdirAll(filepath.Dir(cred), 0o700); err != nil {
				t.Fatalf("建状态目录失败: %v", err)
			}
			if tc.credFile {
				if err := os.WriteFile(cred, []byte("existing-credential"), 0o600); err != nil {
					t.Fatalf("写凭据文件失败: %v", err)
				}
			}
			beforeCfg, _ := os.ReadFile(cfg)
			var beforeCred []byte
			if tc.credFile {
				beforeCred, _ = os.ReadFile(cred)
			}
			withAdminFakes(t, false)
			var stderr bytes.Buffer
			ensureInitialAdminCredential(cfg, filepath.Join(root, "state"), &stderr)
			afterCfg, _ := os.ReadFile(cfg)
			if !bytes.Equal(beforeCfg, afterCfg) {
				t.Fatalf("更新安装不得改动配置哈希/must_change: before=%q after=%q", beforeCfg, afterCfg)
			}
			if stderr.Len() != 0 {
				t.Fatalf("更新安装不得打印任何字节: %q", stderr.String())
			}
			if tc.credFile {
				afterCred, _ := os.ReadFile(cred)
				// ADR-0057 T2：老单行凭据升级为两行格式，口令不变（不重新生成、不丢数据）。
				want := credentialFileContent(auth.DefaultAdminUsername, strings.TrimSpace(string(beforeCred)))
				if string(afterCred) != want {
					t.Fatalf("更新安装应把老凭据包装为两行且口令不变: before=%q after=%q", beforeCred, afterCred)
				}
			} else if fileExists(cred) {
				t.Fatal("更新安装不得新建凭据文件")
			}
		})
	}
}

// setupResetWithStateDir 准备一份 paths.state_dir 指向独立目录的配置与本实例的旧明文
// 凭据（明文代号化 P1/P2，不落文档；G-30）。注入的凭据路径函数与生产同源：非空
// state_dir → <state_dir>/initial-admin-credential，空串 → 安装根（供反例用）。
func setupResetWithStateDir(t *testing.T, installRootDecoy string) (configPath, stateDir, credPath string) {
	t.Helper()
	dir := t.TempDir()
	stateDir = filepath.Join(dir, "state")
	if err := os.MkdirAll(stateDir, 0o700); err != nil {
		t.Fatal(err)
	}
	configPath = filepath.Join(dir, "config.yaml")
	cfg := fmt.Sprintf("server:\n  addr: \"127.0.0.1:1\"\npaths:\n  state_dir: %q\n", stateDir)
	if err := os.WriteFile(configPath, []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	credPath = filepath.Join(stateDir, "initial-admin-credential")
	if err := os.WriteFile(credPath, []byte("username: admin\npassword: P1-legacy-plaintext\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	old := initialAdminCredentialPathFn
	initialAdminCredentialPathFn = func(base string) string {
		if strings.TrimSpace(base) == "" {
			if installRootDecoy != "" {
				return filepath.Join(installRootDecoy, "initial-admin-credential")
			}
			return filepath.Join(dir, "install-root", "initial-admin-credential")
		}
		return filepath.Join(base, "initial-admin-credential")
	}
	t.Cleanup(func() { initialAdminCredentialPathFn = old })
	return configPath, stateDir, credPath
}

// assertCredentialGone 断言一次性凭据文件已不存在。
func assertCredentialGone(t *testing.T, credPath string) {
	t.Helper()
	if _, err := os.Stat(credPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("重置后旧明文凭据文件应已删除，stat err=%v", err)
	}
}

// assertHashMatches 断言配置里的新哈希只认新口令、不认旧明文 P1。
func assertHashMatches(t *testing.T, configPath, want string) {
	t.Helper()
	hash := loadAdminHash(t, configPath)
	ok, err := auth.VerifyPassword(hash, want)
	if err != nil || !ok {
		t.Fatalf("新哈希应校验新口令 %q: ok=%v err=%v", want, ok, err)
	}
	ok, err = auth.VerifyPassword(hash, "P1-legacy-plaintext")
	if err != nil || ok {
		t.Fatalf("新哈希不应认旧明文 P1: ok=%v err=%v", ok, err)
	}
}

// TestAdminPasswordResetConsumesCredentialAllModes 覆盖任务卡核心缺口：
// --generate / --set --stdin / --hash 三种模式写新哈希成功后都必须消费一次性凭据
// 文件（旧明文 P1），避免残留失效明文滞留磁盘（ADR-0055 §5 / ADR-0057）。
func TestAdminPasswordResetConsumesCredentialAllModes(t *testing.T) {
	const newPlain = "P2-new-plaintext"
	hashP2, err := auth.HashPassword(newPlain)
	if err != nil {
		t.Fatal(err)
	}

	t.Run("generate", func(t *testing.T) {
		configPath, _, credPath := setupResetWithStateDir(t, "")
		withAdminFakes(t, false)
		var stdout, stderr bytes.Buffer
		code := runAdminPassword([]string{"--generate", "--config", configPath}, &stdout, &stderr)
		if code != exitOK {
			t.Fatalf("--generate 应退出 0，实际 %d，stderr=%s", code, stderr.String())
		}
		assertCredentialGone(t, credPath)
		assertHashMatches(t, configPath, generatedPassword(t, stdout.String()))
		if strings.Contains(stderr.String(), "警告") {
			t.Fatalf("正常消费不应告警: %s", stderr.String())
		}
	})

	t.Run("set-stdin", func(t *testing.T) {
		configPath, _, credPath := setupResetWithStateDir(t, "")
		withAdminFakes(t, false)
		adminStdin = strings.NewReader(newPlain + "\n")
		var stdout, stderr bytes.Buffer
		code := runAdminPassword([]string{"--set", "--stdin", "--config", configPath}, &stdout, &stderr)
		if code != exitOK {
			t.Fatalf("--set --stdin 应退出 0，实际 %d，stderr=%s", code, stderr.String())
		}
		assertCredentialGone(t, credPath)
		assertHashMatches(t, configPath, newPlain)
	})

	t.Run("hash", func(t *testing.T) {
		configPath, _, credPath := setupResetWithStateDir(t, "")
		withAdminFakes(t, false)
		var stdout, stderr bytes.Buffer
		code := runAdminPassword([]string{"--hash", hashP2, "--config", configPath}, &stdout, &stderr)
		if code != exitOK {
			t.Fatalf("--hash 应退出 0，实际 %d，stderr=%s", code, stderr.String())
		}
		assertCredentialGone(t, credPath)
		assertHashMatches(t, configPath, newPlain)
	})
}

// TestAdminPasswordResetConsumeIdempotent 覆盖幂等：凭据已被消费 / 根本不存在时
// 再次重置仍成功，不报错、不阻断（消费侧把 os.ErrNotExist 当成功）。
func TestAdminPasswordResetConsumeIdempotent(t *testing.T) {
	configPath, _, credPath := setupResetWithStateDir(t, "")
	hash, err := auth.HashPassword("P2-new-plaintext")
	if err != nil {
		t.Fatal(err)
	}
	withAdminFakes(t, false)
	for i := 0; i < 2; i++ {
		var stdout, stderr bytes.Buffer
		if code := runAdminPassword([]string{"--hash", hash, "--config", configPath}, &stdout, &stderr); code != exitOK {
			t.Fatalf("第 %d 次重置应成功，退出码 %d，stderr=%s", i+1, code, stderr.String())
		}
		assertCredentialGone(t, credPath)
	}
}

// TestAdminPasswordResetUsesStateDirNotInstallRoot 覆盖隔离实例路径绑定：
// state_dir 与安装根不同时，只删本实例 state_dir 下的凭据，不误删安装根的；
// 旧实现若按空串走 InstallRoot() 会删错文件、留着本实例的旧明文（反例）。
func TestAdminPasswordResetUsesStateDirNotInstallRoot(t *testing.T) {
	decoyRoot := t.TempDir()
	configPath, _, credPath := setupResetWithStateDir(t, decoyRoot)
	decoy := filepath.Join(decoyRoot, "initial-admin-credential")
	if err := os.WriteFile(decoy, []byte("username: admin\npassword: P1-decoy\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	hash, err := auth.HashPassword("P2-new-plaintext")
	if err != nil {
		t.Fatal(err)
	}
	withAdminFakes(t, false)
	var stdout, stderr bytes.Buffer
	if code := runAdminPassword([]string{"--hash", hash, "--config", configPath}, &stdout, &stderr); code != exitOK {
		t.Fatalf("重置应退出 0，实际 %d，stderr=%s", code, stderr.String())
	}
	assertCredentialGone(t, credPath)
	if _, err := os.Stat(decoy); err != nil {
		t.Fatalf("安装根的凭据不应被误删，stat err=%v", err)
	}
}

// TestAdminPasswordResetKeepsLegacyBackup 覆盖迁移备份保护：消费只删主凭据文件，
// 老单行格式升级留下的 <cred>.legacy 备份必须原样保留（不误删数据）。
func TestAdminPasswordResetKeepsLegacyBackup(t *testing.T) {
	configPath, _, credPath := setupResetWithStateDir(t, "")
	backup := credPath + ".legacy"
	if err := os.WriteFile(backup, []byte("P1-legacy-backup\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	hash, err := auth.HashPassword("P2-new-plaintext")
	if err != nil {
		t.Fatal(err)
	}
	withAdminFakes(t, false)
	var stdout, stderr bytes.Buffer
	if code := runAdminPassword([]string{"--hash", hash, "--config", configPath}, &stdout, &stderr); code != exitOK {
		t.Fatalf("重置应退出 0，实际 %d，stderr=%s", code, stderr.String())
	}
	assertCredentialGone(t, credPath)
	data, err := os.ReadFile(backup)
	if err != nil || string(data) != "P1-legacy-backup\n" {
		t.Fatalf(".legacy 备份不得被删除或改动: data=%q err=%v", data, err)
	}
}

// TestAdminPasswordResetConsumeFailureOnlyWarns 覆盖删除失败语义：凭据落点不可删
// （非空目录）时重置仍返回成功、新哈希落盘，仅打一条告警，不让用户以为口令没改。
func TestAdminPasswordResetConsumeFailureOnlyWarns(t *testing.T) {
	configPath, _, _ := setupResetWithStateDir(t, "")
	blockedDir := filepath.Join(t.TempDir(), "initial-admin-credential")
	if err := os.MkdirAll(blockedDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(blockedDir, "keep"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	initialAdminCredentialPathFn = func(string) string { return blockedDir }

	hash, err := auth.HashPassword("P2-new-plaintext")
	if err != nil {
		t.Fatal(err)
	}
	oldStderr := os.Stderr
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stderr = w
	var stdout, stderr bytes.Buffer
	code := runAdminPassword([]string{"--hash", hash, "--config", configPath}, &stdout, &stderr)
	_ = w.Close()
	os.Stderr = oldStderr
	warn, _ := io.ReadAll(r)
	_ = r.Close()

	if code != exitOK {
		t.Fatalf("删除失败不应阻断重置，退出码 %d，stderr=%s", code, stderr.String())
	}
	assertHashMatches(t, configPath, "P2-new-plaintext")
	if !strings.Contains(string(warn), "警告: 删除一次性凭据文件失败") {
		t.Fatalf("删除失败应打告警，实际 stderr=%q", warn)
	}
}

// TestFirstInstallWritesCredentialUnderStateDir 覆盖首次安装：无哈希配置生成 0600 凭据文件，
// 落点在本次 state_dir 下（不碰共享 InstallRoot/data），配置哈希与 must_change 落盘。
func TestFirstInstallWritesCredentialUnderStateDir(t *testing.T) {
	root := t.TempDir()
	cfg := filepath.Join(root, "config.yaml")
	if err := os.WriteFile(cfg, []byte("server:\n  addr: \"127.0.0.1:1\"\n"), 0o600); err != nil {
		t.Fatalf("写配置失败: %v", err)
	}
	stateDir := filepath.Join(root, "state")
	withAdminFakes(t, false)
	var stderr bytes.Buffer
	ensureInitialAdminCredential(cfg, stateDir, &stderr)
	cred := filepath.Join(stateDir, "initial-admin-credential")
	info, err := os.Stat(cred)
	if err != nil {
		t.Fatalf("首次安装应在 state_dir 下生成凭据文件: %v", err)
	}
	if got := info.Mode().Perm(); got != 0o600 {
		t.Fatalf("凭据文件权限应为 0600，实际 %04o", got)
	}
	snap, _, err := coreconfig.Load(coreconfig.Options{FlagPath: cfg})
	if err != nil {
		t.Fatalf("加载配置失败: %v", err)
	}
	if snap.Auth.AdminPasswordHash == "" || !snap.Auth.MustChangePassword || !snap.Auth.Initialized {
		t.Fatal("首次安装应写哈希 + initialized + must_change_password")
	}
	credData, err := os.ReadFile(cred)
	if err != nil {
		t.Fatalf("读凭据文件失败: %v", err)
	}
	wantPrefix := credentialUsernamePrefix + auth.DefaultAdminUsername + "\n" + credentialPasswordPrefix
	if !strings.HasPrefix(string(credData), wantPrefix) {
		t.Fatalf("凭据文件不是两行格式: %q", string(credData))
	}
	plain := strings.TrimSpace(strings.TrimPrefix(string(credData), wantPrefix))
	ok, err := auth.VerifyPassword(snap.Auth.AdminPasswordHash, plain)
	if err != nil || !ok {
		t.Fatalf("凭据文件口令与配置哈希不匹配: ok=%v err=%v", ok, err)
	}
	if strings.Contains(stderr.String(), plain) {
		t.Fatal("非 TTY 输出泄露了明文口令")
	}
}
