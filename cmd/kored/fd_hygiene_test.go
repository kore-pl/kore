//go:build linux

package main

import (
	"bytes"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"testing"
	"time"
)

// TestCloseInheritedFDsSubprocess 在独立子进程里验证 fd 卫生：
// 打开若干无关 fd（模拟继承，清掉 CLOEXEC）与一个带 CLOEXEC 的 fd（模拟
// runtime 自建 fd）→ 调 closeInheritedFDs → 断言继承 fd 被关闭、CLOEXEC fd
// 保留、0/1/2 仍在、之后 net.Listen 仍可用（Go netpoll 不被误伤）。
//
// 不能在 go test 进程内直接调用 closeInheritedFDs：测试进程自己的 netpoll
// epoll fd 在测试执行时已就绪，旧实现会把它关掉并导致 runtime netpoll failed
// （实测）。子进程用 os.Executable + 特殊环境变量进入 helper 模式，隔离于
// 测试 runtime。
func TestCloseInheritedFDsSubprocess(t *testing.T) {
	if fdHygieneTestSkipReason != "" {
		t.Skip(fdHygieneTestSkipReason)
	}
	if os.Getenv("KORE_FD_HYGIENE_HELPER") == "1" {
		fdHygieneHelper()
		return
	}

	exe, err := os.Executable()
	if err != nil {
		t.Fatalf("取测试二进制失败: %v", err)
	}
	cmd := exec.Command(exe, "-test.run=^TestCloseInheritedFDsSubprocess$")
	cmd.Env = append(os.Environ(), "KORE_FD_HYGIENE_HELPER=1")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("fd 卫生子进程失败: %v\n%s", err, out)
	}
	t.Logf("helper 输出:\n%s", out)
}

// TestServeStartupUnderAggressiveGC 是启动崩溃的集成回归：以子进程方式启动
// 真实 kored serve，并设置极小 GOGC / GOMEMLIMIT（会让 runtime 在 main 之前
// 就 GC 并提前创建 netpoll epoll fd），断言 healthz 返回 200。
//
// 修复前该用例必现「fatal error: runtime: netpoll failed」（证据见
// kore/.agents/verify/v10-mem-ab-round23c.md）；隔离实例使用临时目录与随机
// 空闲端口，不触碰主实例运行态，也不打印任何凭据。
func TestServeStartupUnderAggressiveGC(t *testing.T) {
	if fdHygieneTestSkipReason != "" {
		t.Skip(fdHygieneTestSkipReason)
	}
	bin := buildKoredBinary(t)
	for _, knob := range []string{"GOGC=30", "GOMEMLIMIT=8MiB"} {
		t.Run(knob, func(t *testing.T) {
			runServeUnderGC(t, bin, knob)
		})
	}
}

// fdHygieneHelper 仅在子进程中执行；用 t 风格输出供父测试核对。
func fdHygieneHelper() {
	ok := true
	check := func(cond bool, msg string) {
		if !cond {
			ok = false
			os.Stderr.WriteString("FAIL " + msg + "\n")
		}
	}

	// 3 个「继承 fd」替身：os.Open 默认带 CLOEXEC，这里清掉以模拟 execve 继承。
	var inherited []int
	for i := 0; i < 3; i++ {
		f, err := os.Open(os.DevNull)
		if err != nil {
			os.Exit(11)
		}
		fd := int(f.Fd())
		if err := clearCloseOnExec(fd); err != nil {
			os.Exit(12)
		}
		inherited = append(inherited, fd)
	}
	// 1 个带 CLOEXEC 的 fd：与 Go runtime 自建 fd 同性质，必须保留。
	runtimeLike, err := os.Open(os.DevNull)
	if err != nil {
		os.Exit(13)
	}
	runtimeLikeFD := int(runtimeLike.Fd())

	before := countOpenFDs()
	closed := closeInheritedFDs()
	after := countOpenFDs()
	closedAgain := closeInheritedFDs()
	afterAgain := countOpenFDs()

	check(closed >= 3, "关闭数 >= 3 (closed="+strconv.Itoa(closed)+")")
	check(after <= before-3, "计数至少降 3 (before="+strconv.Itoa(before)+" after="+strconv.Itoa(after)+")")
	check(closedAgain == 0, "第二次调用不再关闭任何 fd (closedAgain="+strconv.Itoa(closedAgain)+")")
	check(afterAgain == after, "重复调用幂等 (after="+strconv.Itoa(after)+" afterAgain="+strconv.Itoa(afterAgain)+")")

	for _, fd := range inherited {
		if _, errno := fdGetFlags(fd); errno != syscall.EBADF {
			check(false, "继承 fd "+strconv.Itoa(fd)+" 应已关闭 (errno="+errno.Error()+")")
		}
	}
	if flags, errno := fdGetFlags(runtimeLikeFD); errno != 0 {
		check(false, "CLOEXEC fd "+strconv.Itoa(runtimeLikeFD)+" 不应被关闭 (errno="+errno.Error()+")")
	} else {
		check(flags&syscall.FD_CLOEXEC != 0, "CLOEXEC fd 仍带 FD_CLOEXEC (flags="+strconv.Itoa(flags)+")")
	}

	// 0/1/2 保留：fcntl 可读且 stdout 可写。
	for fd := 0; fd < 3; fd++ {
		if _, errno := fdGetFlags(fd); errno != 0 {
			check(false, "标准 fd "+strconv.Itoa(fd)+" 不应被关闭 (errno="+errno.Error()+")")
		}
	}
	if _, err := os.Stdout.WriteString("STDOUT_OK\n"); err != nil {
		check(false, "stdout 不可写")
	}

	// netpoll 未被误伤：测试进程的 netpoll fd 是 CLOEXEC，应被保留。
	if ln, err := net.Listen("tcp", "127.0.0.1:0"); err != nil {
		check(false, "closeInheritedFDs 后 net.Listen 失败: "+err.Error())
	} else {
		ln.Close()
	}

	if !ok {
		os.Exit(1)
	}
	os.Stdout.WriteString("FD_HYGIENE_OK before=" + strconv.Itoa(before) +
		" closed=" + strconv.Itoa(closed) + " after=" + strconv.Itoa(after) + "\n")
}

// fdGetFlags 返回 fd 的 FD 标志（fcntl F_GETFD）。
func fdGetFlags(fd int) (int, syscall.Errno) {
	flags, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(fd), uintptr(syscall.F_GETFD), 0)
	return int(flags), errno
}

// clearCloseOnExec 清除 fd 的 FD_CLOEXEC（fcntl F_SETFD）。
func clearCloseOnExec(fd int) error {
	if _, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(fd), uintptr(syscall.F_SETFD), 0); errno != 0 {
		return errno
	}
	return nil
}

// buildKoredBinary 用当前源码构建真实 kored 可执行文件（测试临时目录，不碰
// 运行态的 bin/kored）。
func buildKoredBinary(t *testing.T) string {
	t.Helper()
	bin := filepath.Join(t.TempDir(), "kored")
	out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput()
	if err != nil {
		t.Fatalf("构建 kored 失败: %v\n%s", err, out)
	}
	return bin
}

// runServeUnderGC 起一个隔离 kored serve 实例并断言 healthz=200。
func runServeUnderGC(t *testing.T, bin, knob string) {
	t.Helper()
	dir, err := os.MkdirTemp("", "kore-gc-")
	if err != nil {
		t.Fatalf("创建临时目录失败: %v", err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	for _, sub := range []string{"state", "log", "run", "index"} {
		if err := os.MkdirAll(filepath.Join(dir, sub), 0o700); err != nil {
			t.Fatalf("创建 %s 失败: %v", sub, err)
		}
	}
	port := freeTCPPort(t)
	cfgPath := filepath.Join(dir, "config.yaml")
	cfg := fmt.Sprintf("server:\n  addr: \"127.0.0.1:%d\"\n  socket: %q\nauth:\n  initialized: false\npaths:\n  state_dir: %q\n  log_dir: %q\n  run_dir: %q\n  index_dir: %q\nlog:\n  level: \"info\"\n",
		port, filepath.Join(dir, "run", "kore.sock"),
		filepath.Join(dir, "state"), filepath.Join(dir, "log"),
		filepath.Join(dir, "run"), filepath.Join(dir, "index"))
	if err := os.WriteFile(cfgPath, []byte(cfg), 0o600); err != nil {
		t.Fatalf("写配置失败: %v", err)
	}

	var out bytes.Buffer
	cmd := exec.Command(bin, "serve", "--config", cfgPath)
	cmd.Env = append(os.Environ(), knob)
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Start(); err != nil {
		t.Fatalf("启动 kored 失败: %v", err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	exited := false
	stop := func() {
		if exited {
			return
		}
		_ = cmd.Process.Signal(syscall.SIGTERM)
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			_ = cmd.Process.Kill()
			<-done
		}
		exited = true
	}
	t.Cleanup(stop)

	client := &http.Client{Timeout: 500 * time.Millisecond}
	healthURL := fmt.Sprintf("http://127.0.0.1:%d/-/healthz", port)
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		select {
		case err := <-done:
			exited = true
			t.Fatalf("kored 在 healthz 就绪前退出（%s）: %v\n%s", knob, err, out.String())
		default:
		}
		resp, err := client.Get(healthURL)
		if err == nil {
			io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	stop()
	t.Fatalf("healthz 5s 内未返回 200（%s）\n%s", knob, out.String())
}

// freeTCPPort 取一个当前空闲的本机 TCP 端口。
func freeTCPPort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("取空闲端口失败: %v", err)
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port
}
