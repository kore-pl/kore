package filewrite

// 本文件是环境门控的**真故障**集成测试（task-90/91）：
//
//  1. ENOSPC：在 unshare -Ur -m 的用户命名空间里挂 1 MiB tmpfs，把受控写的
//     备份复制/原子写压到真实 ENOSPC，断言 errno 文本、目标 sha 不变、
//     无 .kore-write-* 残留、无孤儿备份（P2-1 的真实复现）。
//  2. cgroup：用 systemd-run --user --scope -p MemoryMax=64M 起**真实 kored**，
//     安装一个会 os.Exit(7) 的崩溃插件，断言客户端拿到可读 502 E_UPSTREAM、
//     插件在约 1s 退避后重启（restarts 水位 +1），并核对 scope 的 memory.max。
//
// 门控口径：环境变量 KORE_REAL_FAULT=1（不是 build tag integration）。理由：
//   - 仓内既有真实环境用例（privilege/rootaction_e2e_test.go 等）都用运行时
//     t.Skip 门控；env 门控让默认 go test 仍编译该文件并打印 skip 原文，
//     不至于让集成测试在 CI 里"隐身"到编译错误都没人发现；
//   - 这些用例依赖 unshare / tmpfs / systemd --user，普通 go test 与 make check
//     不应触碰；make test-real-faults 显式设置 KORE_REAL_FAULT=1 才真跑。
//
// ENOSPC 用例把**断言体**放在 unshare 子进程里执行（子进程再次执行本测试二进制
// 的 TestRealFaultENOSPCInNamespace），因为挂 tmpfs 需要 CAP_SYS_ADMIN；父进程
// 只负责门控、探测与转发子进程输出。cgroup 用例直接在本进程驱动真实 kored。

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	// realFaultEnv 是真实故障套件的总门控（make test-real-faults 设置）。
	realFaultEnv = "KORE_REAL_FAULT"
	// realFaultInnerEnv 标记"当前进程已是 unshare 命名空间内的内层执行"。
	realFaultInnerEnv = "KORE_REAL_FAULT_INNER"
	// csrfCookieName / csrfHeaderName 与 httpapi 的双提交口径一致（脚本侧只认这两个字面量）。
	csrfCookieName = "kore_csrf"
	csrfHeaderName = "X-Kore-CSRF"
	// cgroupMemoryMax 是 task-85/90 指定的 64 MiB 限额（systemd MemoryMax）。
	cgroupMemoryMax = 67108864
)

// requireRealFault 是总门控：未设置 KORE_REAL_FAULT=1 时打印原因并 skip。
func requireRealFault(t *testing.T) {
	t.Helper()
	if os.Getenv(realFaultEnv) != "1" {
		t.Skipf("跳过真实故障集成测试：未设置 %s=1（默认 go test 只跑单元测试；真实 ENOSPC 需 unshare/tmpfs，cgroup 需 systemd --user；用 make test-real-faults 显式开启）", realFaultEnv)
	}
}

// TestRealFaultENOSPC 在 unshare -Ur -m 子进程中执行真实 tmpfs ENOSPC 用例。
func TestRealFaultENOSPC(t *testing.T) {
	requireRealFault(t)
	if os.Getenv(realFaultInnerEnv) == "1" {
		t.Skip("内层用例只在父进程重入的 unshare 子进程中执行")
	}
	if runtime.GOOS != "linux" {
		t.Skipf("跳过 ENOSPC 真故障：用户命名空间与 tmpfs 用例仅支持 Linux（当前 %s）", runtime.GOOS)
	}
	for _, tool := range []string{"unshare", "mount", "umount", "stat"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skipf("跳过 ENOSPC 真故障：%s 不在 PATH（原文：%v）", tool, err)
		}
	}
	if out, err := exec.Command("unshare", "-Ur", "-m", "true").CombinedOutput(); err != nil {
		t.Skipf("跳过 ENOSPC 真故障：unshare -Ur -m 不可用（原文：%v；输出：%s）", err, strings.TrimSpace(string(out)))
	}
	self, err := os.Executable()
	if err != nil {
		t.Fatalf("定位测试二进制失败：%v", err)
	}
	cmd := exec.Command("unshare", "-Ur", "-m", "--", self,
		"-test.run", "^TestRealFaultENOSPCInNamespace$", "-test.v", "-test.timeout", "120s")
	cmd.Env = append(os.Environ(), realFaultEnv+"=1", realFaultInnerEnv+"=1")
	output, err := cmd.CombinedOutput()
	t.Logf("内层 unshare ENOSPC 用例输出：\n%s", output)
	if err != nil {
		t.Fatalf("ENOSPC 真故障内层用例失败：%v", err)
	}
	if !strings.Contains(string(output), "--- PASS: TestRealFaultENOSPCInNamespace") {
		t.Fatalf("内层用例未报告 PASS（输出见上）")
	}
}

// TestRealFaultENOSPCInNamespace 是 unshare 子进程内的断言体：真实 tmpfs（1 MiB）
// 上分别触发「备份复制 ENOSPC」与「原子写 ENOSPC」。
func TestRealFaultENOSPCInNamespace(t *testing.T) {
	if os.Getenv(realFaultInnerEnv) != "1" {
		t.Skip("外层门控：本用例只在 unshare -Ur -m 子进程中执行")
	}
	t.Run("备份复制ENOSPC", func(t *testing.T) {
		root, unmount := mountTmpfs(t)
		defer unmount()
		assertBackupENOSPC(t, root)
	})
	t.Run("原子写ENOSPC", func(t *testing.T) {
		root, unmount := mountTmpfs(t)
		defer unmount()
		assertAtomicENOSPC(t, root)
	})
}

// mountTmpfs 在临时目录上挂一个 1 MiB tmpfs；返回卸载函数。
//
// 用 mount/umount 命令而不是 syscall：G-16 要求 internal/core 不直接调用平台专有
// API（平台分支收在 internal/platform），测试代码同样守这条边界。
func mountTmpfs(t *testing.T) (string, func()) {
	t.Helper()
	root := t.TempDir()
	out, err := exec.Command("mount", "-t", "tmpfs", "-o", "size=1m,mode=0755", "tmpfs", root).CombinedOutput()
	if err != nil {
		t.Fatalf("挂载 1 MiB tmpfs 失败：%v（原文：%s）", err, strings.TrimSpace(string(out)))
	}
	unmount := func() {
		if out, err := exec.Command("umount", root).CombinedOutput(); err != nil {
			t.Logf("卸载 tmpfs 失败（进程退出后命名空间整体释放）：%v（原文：%s）", err, strings.TrimSpace(string(out)))
		}
	}
	return root, unmount
}

// tmpfsFreeBytes 用 stat 读 tmpfs 可用字节（%a 可用块 × %S 块大小）。
func tmpfsFreeBytes(t *testing.T, dir string) int64 {
	t.Helper()
	out, err := exec.Command("stat", "-f", "-c", "%a %S", dir).Output()
	if err != nil {
		t.Fatalf("读取 tmpfs 可用空间失败：%v", err)
	}
	fields := strings.Fields(string(out))
	if len(fields) != 2 {
		t.Fatalf("stat 输出不符合预期：%q", out)
	}
	blocks, err := strconv.ParseInt(fields[0], 10, 64)
	if err != nil {
		t.Fatalf("解析可用块失败：%v（%q）", err, fields[0])
	}
	size, err := strconv.ParseInt(fields[1], 10, 64)
	if err != nil {
		t.Fatalf("解析块大小失败：%v（%q）", err, fields[1])
	}
	return blocks * size
}

// fillTmpfs 写入填充文件，把 tmpfs 压到仅剩约 leave 字节可用（retain 8 KiB 对齐余量）。
func fillTmpfs(t *testing.T, dir string, leave int64) string {
	t.Helper()
	path := filepath.Join(dir, "filler.bin")
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatalf("创建填充文件失败：%v", err)
	}
	defer func() { _ = file.Close() }()
	buf := make([]byte, 32*1024)
	for index := 0; index < 4096; index++ {
		free := tmpfsFreeBytes(t, dir)
		if free <= leave+8*1024 {
			break
		}
		chunk := int64(len(buf))
		if room := free - leave - 8*1024; room < chunk {
			chunk = room
		}
		if chunk <= 0 {
			break
		}
		if _, err := file.Write(buf[:int(chunk)]); err != nil {
			t.Fatalf("填充 tmpfs 失败（可用 %d，本次 %d）：%v", free, chunk, err)
		}
	}
	free := tmpfsFreeBytes(t, dir)
	if free > leave+64*1024 {
		t.Fatalf("填充后 tmpfs 可用 %d 字节，仍高于目标 %d 字节", free, leave)
	}
	t.Logf("tmpfs 填充完成：可用 %d 字节（目标 ≤%d）", free, leave+8*1024)
	return path
}

// assertBackupENOSPC 复现 P2-1：目标已存在 → 备份复制到一半 ENOSPC。
func assertBackupENOSPC(t *testing.T, root string) {
	t.Helper()
	prefix := filepath.Join(root, "conf.d") + "/"
	if err := os.MkdirAll(prefix, 0o755); err != nil {
		t.Fatalf("建白名单目录失败：%v", err)
	}
	target := filepath.Join(prefix, "kore-realfault.conf")
	old := bytes.Repeat([]byte("old-line\n"), 20*1024) // ≈ 180 KiB，远大于剩余空间
	if err := os.WriteFile(target, old, 0o644); err != nil {
		t.Fatalf("预置目标失败：%v", err)
	}
	copyRoot := filepath.Join(root, "backups")
	filler := fillTmpfs(t, root, 96*1024)

	_, perr := Write(Options{
		Plugin: "ssh-guard", Actor: "real-fault", Path: target,
		Content: []byte("new content\n"), Mode: 0o644,
		CopyRoot: copyRoot, Auditor: func(AuditEvent) error { return nil },
		AllowedPrefixes: []string{prefix},
	})
	if perr == nil {
		t.Fatalf("tmpfs 写满后受控写应失败（备份复制真实 ENOSPC）")
	}
	// 失败必须发生在 copyFile 阶段（而不是建目录/校验阶段），否则没测到 P2-1。
	if !strings.Contains(perr.Message, "备份原文件失败（已中止）") {
		t.Fatalf("失败阶段不是备份复制（可能提前在目录创建失败）：%s", perr.Message)
	}
	if perr.Code != CodeCopyFailed {
		t.Fatalf("备份 ENOSPC 失败码应为 %s，实际 %s（%s）", CodeCopyFailed, perr.Code, perr.Message)
	}
	if !strings.Contains(perr.Message, "no space left on device") {
		t.Fatalf("错误必须含底层 errno 文本 no space left on device：%q", perr.Message)
	}
	if !strings.Contains(perr.Message, "已删除本次半成品副本") {
		t.Fatalf("错误必须附半成品副本已清理说明：%q", perr.Message)
	}

	// 目标 sha 不变。
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("读取目标失败：%v", err)
	}
	if gotSHA, wantSHA := sha256Hex(got), sha256Hex(old); gotSHA != wantSHA {
		t.Fatalf("ENOSPC 下目标被改写：sha=%s，期望 %s", gotSHA, wantSHA)
	}
	// 无 .kore-write-* 临时文件残留。
	assertNoWriteTemp(t, prefix)
	// 无孤儿备份（本次新建的文件与目录链都必须清掉）。
	assertNoOrphanBackup(t, copyRoot, "备份复制ENOSPC")

	// 释放空间后同一路径可恢复：真实错误没有破坏后续写入。
	if err := os.Remove(filler); err != nil {
		t.Fatalf("释放填充文件失败：%v", err)
	}
	if _, perr := Write(Options{
		Plugin: "ssh-guard", Actor: "real-fault", Path: target,
		Content: []byte("recovered\n"), Mode: 0o644,
		CopyRoot: copyRoot, Auditor: func(AuditEvent) error { return nil },
		AllowedPrefixes: []string{prefix},
	}); perr != nil {
		t.Fatalf("释放空间后重试写仍失败：%v（%s）", perr, perr.Message)
	}
	got, err = os.ReadFile(target)
	if err != nil || string(got) != "recovered\n" {
		t.Fatalf("恢复后目标内容不符：%q err=%v", got, err)
	}
	assertBackupContains(t, copyRoot, old)
	t.Logf("PASS 备份复制 ENOSPC：err=%q；目标 sha 不变、无临时文件、无孤儿备份、释放后可恢复", perr.Message)
}

// assertAtomicENOSPC 覆盖原子写 ENOSPC：目标不存在（无备份），临时文件写入失败后必须清理。
func assertAtomicENOSPC(t *testing.T, root string) {
	t.Helper()
	prefix := filepath.Join(root, "direct.d") + "/"
	if err := os.MkdirAll(prefix, 0o755); err != nil {
		t.Fatalf("建白名单目录失败：%v", err)
	}
	target := filepath.Join(prefix, "kore-direct.conf")
	copyRoot := filepath.Join(root, "backups")
	filler := fillTmpfs(t, root, 48*1024)
	content := bytes.Repeat([]byte("x"), 128*1024)

	_, perr := Write(Options{
		Plugin: "ssh-guard", Actor: "real-fault", Path: target,
		Content: content, Mode: 0o644,
		CopyRoot: copyRoot, Auditor: func(AuditEvent) error { return nil },
		AllowedPrefixes: []string{prefix},
	})
	if perr == nil {
		t.Fatalf("tmpfs 写满后原子写应失败")
	}
	if perr.Code != CodeIO {
		t.Fatalf("原子写 ENOSPC 失败码应为 %s，实际 %s（%s）", CodeIO, perr.Code, perr.Message)
	}
	if !strings.Contains(perr.Message, "no space left on device") {
		t.Fatalf("错误必须含底层 errno 文本 no space left on device：%q", perr.Message)
	}
	if _, err := os.Stat(target); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("原子写失败后目标不得出现：stat err=%v", err)
	}
	assertNoWriteTemp(t, prefix)
	// 目标原本不存在 → 不应产生任何备份目录/文件。
	assertNoOrphanBackup(t, copyRoot, "原子写ENOSPC")

	if err := os.Remove(filler); err != nil {
		t.Fatalf("释放填充文件失败：%v", err)
	}
	if _, perr := Write(Options{
		Plugin: "ssh-guard", Actor: "real-fault", Path: target,
		Content: []byte("ok\n"), Mode: 0o644,
		CopyRoot: copyRoot, Auditor: func(AuditEvent) error { return nil },
		AllowedPrefixes: []string{prefix},
	}); perr != nil {
		t.Fatalf("释放空间后重试写失败：%v（%s）", perr, perr.Message)
	}
	got, err := os.ReadFile(target)
	if err != nil || string(got) != "ok\n" {
		t.Fatalf("恢复后目标内容不符：%q err=%v", got, err)
	}
	t.Logf("PASS 原子写 ENOSPC：err=%q；目标未出现、无 .kore-write-* 残留、无孤儿备份、释放后可恢复", perr.Message)
}

// assertNoWriteTemp 断言目录里没有原子写的 .kore-write-* 临时文件残留。
func assertNoWriteTemp(t *testing.T, dir string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("读取目录 %s 失败：%v", dir, err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".kore-write-") {
			t.Fatalf("残留原子写临时文件：%s", entry.Name())
		}
	}
}

// assertNoOrphanBackup 断言备份根目录不存在或为空（无孤儿目录/0 字节文件）。
func assertNoOrphanBackup(t *testing.T, copyRoot, scenario string) {
	t.Helper()
	var leftovers []string
	walkErr := filepath.Walk(copyRoot, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				return nil
			}
			return err
		}
		if path == copyRoot {
			return nil
		}
		rel, relErr := filepath.Rel(copyRoot, path)
		if relErr != nil {
			return relErr
		}
		leftovers = append(leftovers, rel)
		return nil
	})
	if walkErr != nil && !errors.Is(walkErr, os.ErrNotExist) {
		t.Fatalf("%s：遍历备份根目录失败：%v", scenario, walkErr)
	}
	if len(leftovers) != 0 {
		t.Fatalf("%s：存在孤儿备份残留：%v", scenario, leftovers)
	}
}

// assertBackupContains 断言备份树里存在内容等于 want 的文件（失败前原文已落备份）。
func assertBackupContains(t *testing.T, copyRoot string, want []byte) {
	t.Helper()
	found := false
	walkErr := filepath.Walk(copyRoot, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return err
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		if bytes.Equal(data, want) {
			found = true
		}
		return nil
	})
	if walkErr != nil {
		t.Fatalf("遍历备份根目录失败：%v", walkErr)
	}
	if !found {
		t.Fatalf("恢复写成功后未找到失败前原文的备份（copyRoot=%s）", copyRoot)
	}
}

// TestRealFaultCgroupPluginCrash 起真实 kored（64 MiB scope），验证：
// 插件崩溃 → 客户端可读 502 E_UPSTREAM；约 1s 退避后自动重启且 restarts 水位 +1；
// 同时核对 scope 的 memory.max=67108864（限额真实生效）。
func TestRealFaultCgroupPluginCrash(t *testing.T) {
	requireRealFault(t)
	if os.Getenv(realFaultInnerEnv) == "1" {
		t.Skip("内层 ENOSPC 子进程不执行 cgroup 用例")
	}
	if runtime.GOOS != "linux" {
		t.Skipf("跳过 cgroup 真故障：systemd --user scope 用例仅支持 Linux（当前 %s）", runtime.GOOS)
	}
	for _, tool := range []string{"systemd-run", "systemctl", "go"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skipf("跳过 cgroup 真故障：%s 不在 PATH（原文：%v）", tool, err)
		}
	}
	if out, err := exec.Command("systemd-run", "--user", "--scope", "-p", "MemoryMax=64M", "true").CombinedOutput(); err != nil {
		t.Skipf("跳过 cgroup 真故障：systemd-run --user --scope 不可用（原文：%v；输出：%s）", err, strings.TrimSpace(string(out)))
	}

	repoRoot := realFaultRepoRoot(t)
	work := t.TempDir()
	kored := filepath.Join(work, "kored")
	buildKored(t, repoRoot, kored)
	pkg := buildCrashPluginPackage(t, repoRoot, work)

	port := freeTCPPort(t)
	stateDir := filepath.Join(work, "state")
	runDir := filepath.Join(work, "run")
	logDir := filepath.Join(work, "log")
	cfgPath := filepath.Join(work, "config.yaml")
	if err := os.WriteFile(cfgPath, []byte(fmt.Sprintf(`server:
  addr: "127.0.0.1:%d"
  socket: %q
auth:
  admin_username: "admin"
  session_ttl: "1h"
  cookie_secure: "false"
paths:
  state_dir: %q
  run_dir: %q
  log_dir: %q
  plugin_dir: %q
log:
  level: "warn"
resources:
  enforce: false
`, port, filepath.Join(runDir, "kore.sock"), stateDir, runDir, logDir,
		filepath.Join(stateDir, "plugins"))), 0o600); err != nil {
		t.Fatalf("写隔离实例配置失败：%v", err)
	}
	sum := sha256HexFile(t, pkg)
	install := exec.Command(kored, "install", "--package", pkg, "--sha256", sum, "--config", cfgPath)
	install.Dir = work
	if out, err := install.CombinedOutput(); err != nil {
		t.Fatalf("安装崩溃测试插件失败：%v\n%s", err, out)
	}
	username, password := readInitialCredential(t, filepath.Join(stateDir, "initial-admin-credential"))

	unit := fmt.Sprintf("kore-realfault-%d-%d", os.Getpid(), time.Now().UnixNano()%1_000_000_000)
	scope := exec.Command("systemd-run", "--user", "--scope",
		"-p", "MemoryMax=64M", "-p", "MemorySwapMax=0", "--unit="+unit,
		kored, "serve", "--config", cfgPath)
	var scopeLog lockedBuffer
	scope.Stdout = &scopeLog
	scope.Stderr = &scopeLog
	if err := scope.Start(); err != nil {
		t.Fatalf("systemd-run 启动 kored 失败：%v", err)
	}
	stopped := false
	stopScope := func() {
		if stopped {
			return
		}
		stopped = true
		killScopeProcesses(unit)
		if scope.Process != nil {
			_ = scope.Process.Kill()
		}
		done := make(chan struct{})
		go func() { _ = scope.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Logf("systemd-run 进程未在 10s 内退出（scope 已按 cgroup 全杀）")
		}
		_, _ = exec.Command("systemctl", "--user", "reset-failed", unit+".scope").CombinedOutput()
	}
	defer stopScope()

	base := fmt.Sprintf("http://127.0.0.1:%d", port)
	httpDevice := newRealFaultHTTP(t, base)
	waitHealth(t, httpDevice, &scopeLog, stopScope)

	// 限额真实性：kored 的 cgroup 必须是本次 transient scope，memory.max=64 MiB。
	cg := strings.TrimSpace(string(mustOutput(t, "systemctl", "--user", "show", unit+".scope", "-p", "ControlGroup", "--value")))
	if cg == "" {
		t.Fatalf("未找到 scope %s 的 ControlGroup（systemd-run 未按 --unit 落地？）", unit+".scope")
	}
	memMax, err := os.ReadFile("/sys/fs/cgroup" + cg + "/memory.max")
	if err != nil {
		t.Skipf("跳过 cgroup 真故障：读取 scope memory.max 失败（原文：%v）", err)
	}
	if got := strings.TrimSpace(string(memMax)); got != strconv.Itoa(cgroupMemoryMax) {
		t.Fatalf("scope memory.max = %q，期望 %d（64 MiB 限额未生效）", got, cgroupMemoryMax)
	}
	t.Logf("cgroup 限额生效：unit=%s memory.max=%s", unit+".scope", strings.TrimSpace(string(memMax)))

	status, body := httpDevice.do(t, http.MethodPost, "/api/v1/auth/login",
		[]byte(fmt.Sprintf(`{"username":%q,"password":%q}`, username, password)), nil)
	if status != http.StatusOK {
		t.Fatalf("登录失败：HTTP %d %s", status, body)
	}
	csrf := httpDevice.csrfCookie(t)

	status, body = httpDevice.do(t, http.MethodPost, "/api/v1/plugins/echo/enable", nil, csrf)
	if status != http.StatusOK {
		t.Fatalf("启用插件失败：HTTP %d %s", status, body)
	}
	waitPluginReady(t, httpDevice, 10*time.Second)

	// 触发真实崩溃：插件进程 os.Exit(7)。
	crashAt := time.Now()
	status, body = httpDevice.do(t, http.MethodPost, "/api/v1/invoke/echo/crash", []byte(`{}`), csrf)
	if status != http.StatusBadGateway {
		t.Fatalf("插件崩溃后调用应返回 502，实际 HTTP %d %s", status, body)
	}
	var invokeErr struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(body, &invokeErr); err != nil {
		t.Fatalf("崩溃错误不是可读 JSON：%v（body=%s）", err, body)
	}
	if invokeErr.Code != "E_UPSTREAM" || strings.TrimSpace(invokeErr.Message) == "" {
		t.Fatalf("崩溃错误不可读或码不符：%+v（body=%s）", invokeErr, body)
	}
	t.Logf("插件崩溃可读错误：HTTP 502 code=%s message=%q", invokeErr.Code, invokeErr.Message)

	// 退避重启：failed → ready，restarts 水位 +1，耗时≈1s（ADR-0071 首次退避）。
	failedSeen := false
	var restarts, crashes int
	var readyAt time.Time
	deadline := crashAt.Add(20 * time.Second)
	for time.Now().Before(deadline) {
		plugin, ok := pluginStatus(t, httpDevice, "echo")
		if !ok {
			time.Sleep(20 * time.Millisecond)
			continue
		}
		if plugin.State == "failed" {
			failedSeen = true
		}
		if failedSeen && plugin.State == "ready" {
			restarts, crashes, readyAt = plugin.Restarts, plugin.Crashes, time.Now()
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if readyAt.IsZero() {
		t.Fatalf("插件未在 20s 内从 failed 回到 ready（crash=%v，scope 输出：%s）", failedSeen, scopeLog.String())
	}
	backoff := readyAt.Sub(crashAt)
	if restarts < 1 {
		t.Fatalf("崩溃后 restarts 水位应 ≥1，实际 %d（crashes=%d）", restarts, crashes)
	}
	if crashes < 1 {
		t.Fatalf("崩溃后 crashes 应 ≥1，实际 %d", crashes)
	}
	if backoff < 700*time.Millisecond || backoff > 15*time.Second {
		t.Fatalf("退避重启耗时 %v 不符合 ADR-0071 首次退避≈1s（允许 0.7–15s）", backoff)
	}
	t.Logf("PASS 插件崩溃可读 + 退避重启：crash→ready=%v restarts=%d crashes=%d", backoff, restarts, crashes)
}

// lockedBuffer 是并发安全的输出缓冲：systemd-run 子进程持续写入，测试在失败时读取。
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// realFaultHTTP 是隔离实例的 HTTP 客户端（带 cookie jar，模拟浏览器会话）。
type realFaultHTTP struct {
	t      *testing.T
	base   string
	client *http.Client
}

func newRealFaultHTTP(t *testing.T, base string) *realFaultHTTP {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatalf("创建 cookie jar 失败：%v", err)
	}
	return &realFaultHTTP{t: t, base: base, client: &http.Client{Jar: jar, Timeout: 15 * time.Second}}
}

// do 发一次请求并读完整响应体；headers 为额外请求头（如 X-Kore-CSRF）。
func (c *realFaultHTTP) do(t *testing.T, method, path string, body []byte, headers map[string]string) (int, []byte) {
	t.Helper()
	req, err := http.NewRequest(method, c.base+path, bytes.NewReader(body))
	if err != nil {
		t.Fatalf("构造请求 %s %s 失败：%v", method, path, err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		t.Fatalf("请求 %s %s 失败：%v", method, path, err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("读取 %s %s 响应失败：%v", method, path, err)
	}
	return resp.StatusCode, data
}

// csrfCookie 从登录后的 cookie jar 取 kore_csrf（双提交的 cookie 半边）。
func (c *realFaultHTTP) csrfCookie(t *testing.T) map[string]string {
	t.Helper()
	u, err := url.Parse(c.base)
	if err != nil {
		t.Fatalf("解析实例地址失败：%v", err)
	}
	for _, cookie := range c.client.Jar.Cookies(u) {
		if cookie.Name == csrfCookieName && cookie.Value != "" {
			return map[string]string{csrfHeaderName: cookie.Value}
		}
	}
	t.Fatalf("登录响应未下发 %s cookie", csrfCookieName)
	return nil
}

// waitHealth 轮询 /-/healthz 直到 200；失败时打印 scope 输出。
func waitHealth(t *testing.T, c *realFaultHTTP, scopeLog *lockedBuffer, stop func()) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		resp, err := c.client.Get(c.base + "/-/healthz")
		if err == nil {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return
			}
		}
		time.Sleep(100 * time.Millisecond)
	}
	stop()
	t.Fatalf("kored 未在 20s 内就绪（scope 输出：%s）", scopeLog.String())
}

// pluginStatus 读取 GET /api/v1/plugins 中目标插件的运行态。
func pluginStatus(t *testing.T, c *realFaultHTTP, id string) (realFaultPlugin, bool) {
	t.Helper()
	status, body := c.do(t, http.MethodGet, "/api/v1/plugins", nil, nil)
	if status != http.StatusOK {
		return realFaultPlugin{}, false
	}
	var payload struct {
		Plugins []realFaultPlugin `json:"plugins"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return realFaultPlugin{}, false
	}
	for _, plugin := range payload.Plugins {
		if plugin.ID == id {
			return plugin, true
		}
	}
	return realFaultPlugin{}, false
}

// realFaultPlugin 只取本用例断言需要的运行态字段。
type realFaultPlugin struct {
	ID       string `json:"id"`
	State    string `json:"state"`
	Restarts int    `json:"restarts"`
	Crashes  int    `json:"crashes"`
}

// waitPluginReady 等待插件进入 ready。
func waitPluginReady(t *testing.T, c *realFaultHTTP, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if plugin, ok := pluginStatus(t, c, "echo"); ok && plugin.State == "ready" {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("插件 echo 未在 %v 内进入 ready", timeout)
}

// killScopeProcesses 按 scope 的 cgroup 路径杀光成员（kored + 插件），避免测试残留进程。
func killScopeProcesses(unit string) {
	out, err := exec.Command("systemctl", "--user", "show", unit+".scope", "-p", "ControlGroup", "--value").Output()
	if err != nil {
		return
	}
	cgroup := strings.TrimSpace(string(out))
	if cgroup == "" {
		return
	}
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return
	}
	for _, entry := range entries {
		pid, convErr := strconv.Atoi(entry.Name())
		if convErr != nil {
			continue
		}
		data, readErr := os.ReadFile(filepath.Join("/proc", entry.Name(), "cgroup"))
		if readErr != nil || !strings.Contains(string(data), cgroup) {
			continue
		}
		if process, findErr := os.FindProcess(pid); findErr == nil {
			_ = process.Kill()
		}
	}
}

// realFaultRepoRoot 定位 module 根（本文件在 internal/core/filewrite/）。
func realFaultRepoRoot(t *testing.T) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatalf("无法定位测试源码路径")
	}
	root := filepath.Clean(filepath.Join(filepath.Dir(file), "..", "..", ".."))
	if _, err := os.Stat(filepath.Join(root, "go.mod")); err != nil {
		t.Fatalf("module 根定位失败（%s）：%v", root, err)
	}
	return root
}

// buildKored 构建真实 kored 二进制。
func buildKored(t *testing.T, repoRoot, output string) {
	t.Helper()
	cmd := exec.Command("go", "build", "-trimpath", "-buildvcs=false", "-o", output, "./cmd/kored")
	cmd.Dir = repoRoot
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("构建 kored 失败：%v\n%s", err, out)
	}
}

// buildCrashPluginPackage 用仓内测试插件源码构造「真实崩溃」插件包：
// 在 serve 分发的 default 分支前注入 crash 分支（os.Exit(7)，与产品 echo.crash 同语义）。
func buildCrashPluginPackage(t *testing.T, repoRoot, work string) string {
	t.Helper()
	sourcePath := filepath.Join(repoRoot, "cmd", "kored", "testdata", "echoplugin", "main.go")
	raw, err := os.ReadFile(sourcePath)
	if err != nil {
		t.Skipf("跳过 cgroup 真故障：测试插件源码不可用（原文：%v）", err)
	}
	const crashCase = "\t\tcase \"crash\", \"echo.crash\":\n\t\t\tos.Exit(7)\n"
	const anchor = "\t\tdefault:\n"
	if !bytes.Contains(raw, []byte(anchor)) {
		t.Fatalf("测试插件源码缺少 switch 默认分支锚点，无法注入 crash 方法")
	}
	patched := bytes.Replace(raw, []byte(anchor), []byte(crashCase+anchor), 1)
	srcDir := filepath.Join(work, "plugin-src")
	if err := os.MkdirAll(srcDir, 0o755); err != nil {
		t.Fatalf("建插件源码目录失败：%v", err)
	}
	srcPath := filepath.Join(srcDir, "main.go")
	if err := os.WriteFile(srcPath, patched, 0o644); err != nil {
		t.Fatalf("写崩溃插件源码失败：%v", err)
	}
	stage := filepath.Join(work, "plugin-stage")
	binDir := filepath.Join(stage, "bin")
	if err := os.MkdirAll(binDir, 0o755); err != nil {
		t.Fatalf("建插件包目录失败：%v", err)
	}
	build := exec.Command("go", "build", "-o", filepath.Join(binDir, "echo"), srcPath)
	build.Dir = repoRoot
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("构建崩溃测试插件失败：%v\n%s", err, out)
	}
	info := map[string]any{
		"id": "echo", "name": "真故障测试插件", "version": "0.1.0",
		"protocol": "kore.plugin.v1", "lifecycle": "resident", "depth_level": "basic",
		"entry": "bin/echo", "capabilities": []string{"system:read"},
		"resources":     map[string]any{"memory_mb": 6, "cpu_quota": "20%", "pids_max": 32},
		"requires_kore": ">=0.1.0 <0.2.0", "triggers": []string{},
		"depends_on": []string{}, "conflicts": []string{},
		"scenario_tags": []string{"ops"}, "size_bytes": 0,
	}
	data, err := json.Marshal(info)
	if err != nil {
		t.Fatalf("序列化 info.json 失败：%v", err)
	}
	if err := os.WriteFile(filepath.Join(stage, "info.json"), data, 0o644); err != nil {
		t.Fatalf("写 info.json 失败：%v", err)
	}
	pkg := filepath.Join(work, "echo-0.1.0.tar.gz")
	writeTarGz(t, pkg, stage)
	return pkg
}

// writeTarGz 把 stage 目录打成 tar.gz（普通文件，保留权限位）。
func writeTarGz(t *testing.T, dst, srcDir string) {
	t.Helper()
	file, err := os.Create(dst)
	if err != nil {
		t.Fatalf("创建插件包失败：%v", err)
	}
	gz := gzip.NewWriter(file)
	tw := tar.NewWriter(gz)
	walkErr := filepath.Walk(srcDir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return err
		}
		rel, relErr := filepath.Rel(srcDir, path)
		if relErr != nil {
			return relErr
		}
		header := &tar.Header{
			Name: filepath.ToSlash(rel), Mode: int64(info.Mode().Perm()),
			Size: info.Size(), Typeflag: tar.TypeReg,
		}
		if err := tw.WriteHeader(header); err != nil {
			return err
		}
		data, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		_, writeErr := tw.Write(data)
		return writeErr
	})
	closeErr := tw.Close()
	gzErr := gz.Close()
	fileErr := file.Close()
	if walkErr != nil || closeErr != nil || gzErr != nil || fileErr != nil {
		t.Fatalf("打包失败：walk=%v tar=%v gzip=%v file=%v", walkErr, closeErr, gzErr, fileErr)
	}
}

// readInitialCredential 读 kored install 生成的一次性管理员凭据（两行 username/password）。
func readInitialCredential(t *testing.T, path string) (username, password string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读取初始管理员凭据失败：%v", err)
	}
	for _, line := range strings.Split(string(data), "\n") {
		if value, ok := strings.CutPrefix(line, "username: "); ok {
			username = strings.TrimSpace(value)
		}
		if value, ok := strings.CutPrefix(line, "password: "); ok {
			password = strings.TrimSpace(value)
		}
	}
	if username == "" || password == "" {
		t.Fatalf("初始管理员凭据格式非法：%q", data)
	}
	return username, password
}

// freeTCPPort 借 listen :0 取一个空闲回环端口。
func freeTCPPort(t *testing.T) int {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("分配空闲端口失败：%v", err)
	}
	defer func() { _ = listener.Close() }()
	return listener.Addr().(*net.TCPAddr).Port
}

// sha256Hex 返回字节内容的小写 hex sha256。
func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// sha256HexFile 返回文件内容的小写 hex sha256。
func sha256HexFile(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读取 %s 失败：%v", path, err)
	}
	return sha256Hex(data)
}

// mustOutput 执行命令并返回 stdout；失败即终止用例。
func mustOutput(t *testing.T, name string, args ...string) []byte {
	t.Helper()
	out, err := exec.Command(name, args...).Output()
	if err != nil {
		t.Fatalf("执行 %s %v 失败：%v", name, args, err)
	}
	return out
}
