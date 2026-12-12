package supervisor

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"

	"github.com/pengtang1024/kore/internal/platform"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// start 执行一次冷启动（显式路径）：不取消、不校验退避代次。
func (m *Manager) start(ctx context.Context, inst *instance) error {
	return m.startGuarded(ctx, inst, nil)
}

// startGuarded 是冷启动的唯一入口：opMu 串行本次启动与 Stop，guard 在持锁后复核
// 一次（退避重试用它确认代次仍有效，避免在 Stop 之后又把进程拉起来）。
//
// M3-C：从 failed 状态恢复的启动在发生时直接落审计（plugin.retry）；
// 正常首次启动的 plugin.enable 由 Start 层记录，两处不重复。
func (m *Manager) startGuarded(ctx context.Context, inst *instance, guard func() bool) error {
	inst.opMu.Lock()
	defer inst.opMu.Unlock()
	if guard != nil && !guard() {
		return errf(pluginapi.E_CONFLICT, "插件 %s 的自动重试已被取消", inst.manifest.ID)
	}
	recovering := inst.currentState() == StateFailed
	err := m.startOnce(ctx, inst)
	if !recovering {
		return err
	}
	// 成功与失败的重试都带 from / restarts / crashes：失败事件不能再只剩一条
	// err，否则单条审计无法自证是第几次尝试（task-81 P2-1，ADR-0071 §7.1）。
	event := AuditEvent{
		Subject: AuditSubjectSystem, Action: AuditRestart, Plugin: inst.manifest.ID,
		Result: AuditResultOK,
		Detail: restartDetail(string(StateFailed), inst.snapshot()),
	}
	if err != nil {
		event.Result = AuditResultError
		putDetail(event.Detail, "err", err.Error())
	}
	m.record(ctx, event)
	if recovering && err != nil {
		// failed → failed 是真实失败事件：一条事件一条告警（ADR-0077 §1.1 B）。
		// 耗尽事件在退避出口单独发，不在这里重复。
		m.recordAlert(ctx, alertStartFailed(inst.manifest.ID, err.Error()))
	}
	return err
}

// startOnce 是冷启动主体：bind → exec → hello 握手，失败走 failStart 收尾。
func (m *Manager) startOnce(ctx context.Context, inst *instance) error {
	inst.beginStart()
	// 降权在 bind / exec 之前完成：用户不存在即本次启动失败（G-16 禁止静默降级）。
	// outcome.Demoted=false 是合法的「显式未降权」（非 root 内核），Reason 必有值；
	// 这里不做静默处理：把结论落到日志，并继续以同 uid 运行（同 uid 是声明过的形态）。
	dem, err := m.prepareDemotion(inst)
	if err != nil {
		return m.failStart(inst, err)
	}
	if !dem.Demoted {
		m.logger.Debug("插件以未降权身份启动（显式降级形态）",
			"plugin_id", inst.manifest.ID, "reason", dem.Reason)
	}
	acct := dem.Account
	dataDir, err := m.preparePluginData(inst, acct)
	if err != nil {
		return m.failStart(inst, err)
	}
	listener, err := m.listen(inst, acct)
	if err != nil {
		return m.failStart(inst, err)
	}
	inst.attachListener(listener)
	if err := m.spawn(inst, acct, dataDir); err != nil {
		return m.failStart(inst, err)
	}
	conn, err := m.handshake(ctx, inst)
	if err != nil {
		m.logger.Warn("插件握手失败", "plugin_id", inst.manifest.ID, "err", err)
		return m.failStart(inst, err)
	}
	inst.markReady(conn)
	m.logger.Info("插件就绪", "plugin_id", inst.manifest.ID, "socket", inst.socket)
	return nil
}

// spawn 以插件低权身份 exec 插件二进制，注入 5 个唯一环境变量（CORE §4.1，禁止别名）。
//
// acct 为零值表示未启用降权（kored 非 root 的显式降级形态）；非零值时必须由
// 平台层写入 SysProcAttr.Credential，写入失败即拒绝启动（不允许退回同 uid）。
func (m *Manager) spawn(inst *instance, acct platform.Account, dataDir string) error {
	stateDir := filepath.Dir(inst.manifest.Dir)
	if err := os.MkdirAll(stateDir, 0o700); err != nil {
		return errf(pluginapi.E_INTERNAL, "创建插件状态目录 %s 失败：%v", stateDir, err)
	}
	writer, err := m.openLog(inst.manifest.ID)
	if err != nil {
		return err
	}
	if closer, ok := writer.(io.Closer); ok {
		defer func() { _ = closer.Close() }() // 子进程已复制 fd，父进程不保留句柄
	}
	token, err := randomToken()
	if err != nil {
		return err
	}
	cmd, err := m.command(inst)
	if err != nil {
		return err
	}
	cmd.Dir = stateDir
	env := m.pluginEnv(inst, stateDir, dataDir, token)
	if m.opts.Credentials != nil {
		credEnv, err := m.opts.Credentials.EnvFor(context.Background(), inst.manifest.ID)
		if err != nil {
			return errf(pluginapi.E_INTERNAL, "注入插件 %s 的凭据环境失败：%v", inst.manifest.ID, err)
		}
		env = append(env, credEnv...)
	}
	cmd.Env = append(os.Environ(), env...)
	cmd.Stdout, cmd.Stderr = writer, writer
	if acct.UID > 0 {
		if err := m.identity.Apply(cmd, acct); err != nil {
			return errf(pluginapi.E_INTERNAL, "设置插件 %s 的低权身份 %s 失败：%v", inst.manifest.ID, describeAccount(acct), err)
		}
	}
	if err := cmd.Start(); err != nil {
		return errf(pluginapi.E_UPSTREAM, "拉起插件 %s 失败：%v", inst.manifest.ID, err)
	}
	if acct.UID > 0 {
		m.logger.Info("以低权身份拉起插件进程", "plugin_id", inst.manifest.ID,
			"pid", cmd.Process.Pid, "user", describeAccount(acct))
	}
	inst.setToken(token)
	inst.attachProcess(cmd)
	go m.reap(inst, cmd, inst.exitedRef())
	return nil
}

// preparePluginData 创建插件数据根并收口属主，返回 KORE_PLUGIN_DATA 的值。
//
// 数据根与安装树分离（安装树只读）：降权后必须属主 kore-<id> 且 0700，
// 否则插件写不进自己的数据目录（例如 site 的 www 根、ssl 的证书目录）。
// 移交是**整棵**的：上一轮以 root / 运维身份运行留下的文件若只交顶层，
// 插件降权后照样读不到（P0）。父目录 <state>/plugin-data 保持内核所有，
// 只补 o+x 让插件能穿越到自己的数据根（不可列举其它插件的数据）。
func (m *Manager) preparePluginData(inst *instance, acct platform.Account) (string, error) {
	if m.opts.PluginDataRoot == "" {
		return "", nil
	}
	dir := filepath.Join(m.opts.PluginDataRoot, inst.manifest.ID)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", errf(pluginapi.E_INTERNAL, "创建插件数据根 %s 失败：%v", dir, err)
	}
	if acct.UID > 0 {
		if err := m.handOverDataDir(dir, acct); err != nil {
			return "", err
		}
		if err := m.access.Traversable(m.opts.PluginDataRoot); err != nil {
			return "", errf(pluginapi.E_INTERNAL,
				"设置插件数据根父目录 %s 可穿越失败（插件用户 %s 需要经它到达自己的数据根）：%v",
				m.opts.PluginDataRoot, acct.Name, err)
		}
		return dir, nil
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		return "", errf(pluginapi.E_INTERNAL, "设置插件数据根 %s 权限失败：%v", dir, err)
	}
	return dir, nil
}

// pluginEnv 返回注入插件的环境变量（唯一名，不设协议/capabilities 变量）。
//
// 5 个固定变量 + KORE_KERNEL_SOCK（root-action 通道，装配后才有）+
// KORE_PLUGIN_DATA（插件数据根，装配后才有）+ KORE_INSTALL_DIR（安装根，装配后才有）。
func (m *Manager) pluginEnv(inst *instance, stateDir, dataDir, token string) []string {
	env := []string{
		"KORE_PLUGIN_ID=" + inst.manifest.ID,
		"KORE_PLUGIN_SOCK=" + inst.socket,
		"KORE_PLUGIN_TOKEN=" + token,
		"KORE_STATE_DIR=" + stateDir,
		"KORE_LOG_DIR=" + m.opts.LogDir,
	}
	if m.opts.KernelSocket != "" {
		env = append(env, "KORE_KERNEL_SOCK="+m.opts.KernelSocket)
	}
	if dataDir != "" {
		env = append(env, "KORE_PLUGIN_DATA="+dataDir)
	}
	if m.opts.InstallDir != "" {
		env = append(env, "KORE_INSTALL_DIR="+m.opts.InstallDir)
	}
	return env
}

// openLog 打开插件日志文件；LogDir 为空时丢弃输出（前台调试与单测）。
func (m *Manager) openLog(id string) (io.Writer, error) {
	if m.opts.LogDir == "" {
		return io.Discard, nil
	}
	if err := os.MkdirAll(m.opts.LogDir, 0o700); err != nil {
		return nil, errf(pluginapi.E_INTERNAL, "创建插件日志目录 %s 失败：%v", m.opts.LogDir, err)
	}
	path := filepath.Join(m.opts.LogDir, id+".log")
	file, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o640)
	if err != nil {
		return nil, errf(pluginapi.E_INTERNAL, "打开插件日志 %s 失败：%v", path, err)
	}
	return file, nil
}

// command 构造插件进程句柄：默认 exec.Command(清单入口)，测试可经 Options.Command
// 替换 / 包装启动器（仍由 spawn 统一设置 Dir / Env / 凭据）。
func (m *Manager) command(inst *instance) (*exec.Cmd, error) {
	name := filepath.Join(inst.manifest.Dir, inst.manifest.Entry)
	if m.opts.Command == nil {
		return exec.Command(name), nil
	}
	cmd := m.opts.Command(name)
	if cmd == nil {
		return nil, errf(pluginapi.E_INTERNAL, "插件 %s 的进程启动器返回空命令", inst.manifest.ID)
	}
	return cmd, nil
}

// reap 回收子进程：关闭连接与监听器，把 ready 状态下的意外退出记为 failed。
func (m *Manager) reap(inst *instance, cmd *exec.Cmd, exited chan struct{}) {
	waitErr := cmd.Wait()
	listener, conn, _ := inst.takeRuntime()
	if conn != nil {
		_ = conn.Close()
	}
	if listener != nil {
		_ = listener.Close()
	}
	inst.mu.Lock()
	crashed := inst.state == StateReady
	crashes := inst.crashes
	if crashed {
		inst.state = StateFailed
		inst.crashes++
		crashes = inst.crashes
		inst.lastErr = "插件进程意外退出：" + errorText(waitErr)
	}
	inst.mu.Unlock()
	inst.clearToken()
	if crashed {
		m.removeSocket(inst.socket)
		m.logger.Warn("插件进程意外退出", "plugin_id", inst.manifest.ID, "err", waitErr)
		// 崩溃（非主动 Stop）即调度一次退避重试；oneshot 不自动重试（attempt=0）。
		// 定时器在审计前同步创建，保证「崩溃审计可见」时「重试已登记」。
		attempt, delay := m.planCrashRetry(inst)
		if attempt > 0 {
			m.startRetry(inst, delay)
		}
		// M3-C：crash 在发生时直接落审计（plugin.crash），不等下次请求对账。
		pid := 0
		if cmd.Process != nil {
			pid = cmd.Process.Pid
		}
		m.record(context.Background(), AuditEvent{
			Subject: AuditSubjectSystem, Action: AuditCrash, Plugin: inst.manifest.ID,
			Result: AuditResultError,
			Detail: detail("err", errorText(waitErr), "pid", strconv.Itoa(pid),
				"attempts", strconv.Itoa(attempt), "next_delay", delay.String(),
				"crashes", strconv.Itoa(crashes)),
		})
		// 崩溃是真实事件：一条事件一条告警（ADR-0077 §1.1 B）。
		m.recordAlert(context.Background(), alertCrash(inst.manifest.ID, crashes, errorText(waitErr)))
	}
	close(exited)
}

// failStart 收尾一次失败启动：杀进程 → 等回收 → 关监听器 → 清 socket → 置 failed 并计数。
func (m *Manager) failStart(inst *instance, cause error) error {
	listener, conn, cmd := inst.takeRuntime()
	if conn != nil {
		_ = conn.Close()
	}
	if cmd != nil && cmd.Process != nil {
		if err := cmd.Process.Kill(); !isProcessDone(err) {
			m.logger.Warn("SIGKILL 插件失败", "plugin_id", inst.manifest.ID, "err", err)
		}
		waitChan(context.Background(), inst.exitedRef(), defaultKillWait)
	}
	if listener != nil {
		_ = listener.Close()
	}
	m.removeSocket(inst.socket)
	inst.clearToken()
	inst.markFailed(cause)
	return cause
}

// randomToken 生成 32 字节随机 hex token（Tier B hello HMAC 预置，Linux 仅审计关联）。
func randomToken() (string, error) {
	return randomHex(32)
}

// randomHex 生成 n 字节随机数的 hex 串（请求 id 用 16 字节 = 32 位小写 hex）。
func randomHex(n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", errf(pluginapi.E_INTERNAL, "生成随机标识失败：%v", err)
	}
	return hex.EncodeToString(buf), nil
}

// errorText 把 Wait 错误转成可读文本（正常退出记 exit 0）。
func errorText(err error) string {
	if err == nil {
		return "exit 0"
	}
	return fmt.Sprint(err)
}
