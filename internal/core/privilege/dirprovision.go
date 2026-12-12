package privilege

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/pengtang1024/kore/internal/platform"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// dirProvisionLayoutSubdir 是 ADR-0079 方案 A 的 portable 安装布局子目录，
// 由协议常量 pluginapi.DirProvisionTargetTemplate 固定。它不是业务域名词表：
// 内核只把 args[0] 当不透明单层段拼进通用安装布局，不解释、不缓存任何业务域名（G-01）。
const dirProvisionLayoutSubdir = "/sites"

// DirProvisionOptions 是 dir_provision 动作执行面的装配参数（ADR-0079 方案 A）。
//
// nil 表示未装配：所有 dir_provision 动作一律 E_UNSUPPORTED（fail-closed），
// 绝不退化成「走 exec 用 mkdir / chown 假装预置」——两条执行语义混在一起会让
// 路径收口、幂等契约与审计口径一次性失效。
type DirProvisionOptions struct {
	// InstallRoot 是 portable 安装根 <install>，由装配层从 coreconfig.InstallRoot() 注入。
	// 空串 → fail-closed：内核不猜安装路径，也不在运行时改猜 fhs 布局。
	InstallRoot string
	// Identity 解析插件系统账户 kore-<id>；默认 platform.SystemIdentity()。
	Identity platform.Identity
	// Access 把目标目录属主/权限设为插件账户与 0755；默认 platform.SystemAccess()。
	// 平台专有 API（syscall / os/user）全部收在 internal/platform（G-16）。
	Access platform.Access
	// VerifyOwner 复核既有目录（及其内容）的属主/权限；默认 platform.VerifyOwner。
	VerifyOwner func(path, owner, group string, mode os.FileMode) error
}

// NewDirProvisionOptions 用宿主平台实现装配执行面；installRoot 为空时执行期 fail-closed。
func NewDirProvisionOptions(installRoot string) *DirProvisionOptions {
	return &DirProvisionOptions{
		InstallRoot: installRoot,
		Identity:    platform.SystemIdentity(),
		Access:      platform.SystemAccess(),
		VerifyOwner: platform.VerifyOwner,
	}
}

// dirProvisionError 的三类来源：输入/契约冲突 → E_INVALID；装配/系统问题 → E_INTERNAL。
// 系统问题绝不伪装成「用户输入非法」，否则排障会被引向错误方向。
const (
	dpKindInvalid  = "invalid"
	dpKindConflict = "conflict"
	dpKindSystem   = "system"
)

type dirProvisionError struct {
	kind string
	msg  string
	// modeSeen 只在「既有目标/内容的 mode 不符」时填充：让 end 审计如实回显
	// 实际看到的四位 mode，而不是恒定写 0755（R5-b 审计谎报缺陷）。
	modeSeen *os.FileMode
}

func (e *dirProvisionError) Error() string { return e.msg }

func dpErr(kind, format string, args ...interface{}) error {
	return &dirProvisionError{kind: kind, msg: fmt.Sprintf(format, args...)}
}

// dpModeErr 与 dpErr 同源，但额外记住冲突时实际看到的完整 mode，
// 供 executeDirProvision 的 end 审计按真实值回显。
func dpModeErr(seen os.FileMode, format string, args ...interface{}) error {
	return &dirProvisionError{kind: dpKindConflict, msg: fmt.Sprintf(format, args...), modeSeen: &seen}
}

// dirProvisionOutcome 是通用层结果：只有路径/属主/权限/是否新建，不含任何内容正文。
type dirProvisionOutcome struct {
	Path    string
	Owner   string
	Mode    os.FileMode
	Created bool
}

// provisionDir 执行目录预置通用层：展开 → 逐段 Lstat + realpath 收口 →
// 幂等 no-op 或新建并落属主 → 结果。
//
// audit 是 begin 审计回调，在**任何目录写入之前**调用（fail-closed）：
// 审计写不进去就不动文件系统。调用方用 began 标志决定是否补 end 审计。
func provisionDir(opts *DirProvisionOptions, pluginID string, action pluginapi.RootAction, domain string,
	audit func(path, owner string, mode os.FileMode) error) (dirProvisionOutcome, error) {
	var zero dirProvisionOutcome
	if opts == nil || opts.InstallRoot == "" || opts.Identity == nil || opts.Access == nil || opts.VerifyOwner == nil {
		return zero, dpErr(dpKindSystem, "受控目录预置执行面未完整装配（安装根/身份/属主操作/复核缺一不可）")
	}
	if err := pluginapi.ValidateDirProvision(action.DirProvision); err != nil {
		return zero, dpErr(dpKindInvalid, "%v", err)
	}
	if err := pluginapi.ValidateDirProvisionDomain(domain); err != nil {
		return zero, dpErr(dpKindInvalid, "%v", err)
	}
	value, err := strconv.ParseUint(action.DirProvision.Mode, 8, 32)
	if err != nil || os.FileMode(value) != 0o755 {
		return zero, dpErr(dpKindInvalid, "目录权限必须是 0755（声明为 %q）", action.DirProvision.Mode)
	}
	mode := os.FileMode(value)

	root := filepath.Clean(opts.InstallRoot)
	if !filepath.IsAbs(root) || root == string(filepath.Separator) {
		return zero, dpErr(dpKindSystem, "安装根必须是绝对路径且不是根路径（装配问题）")
	}
	layoutDir := filepath.Join(root, dirProvisionLayoutSubdir)
	target := filepath.Join(layoutDir, domain)
	if rel, relErr := filepath.Rel(layoutDir, target); relErr != nil || rel != domain {
		return zero, dpErr(dpKindInvalid, "domain 拼出的目标不在安装布局目录内")
	}
	// 父目录必须已由安装流程预置 0755、不可被插件/同组改写；本动作不创建、不接管父目录。
	if err := checkProvisionAncestors(layoutDir); err != nil {
		return zero, err
	}
	if err := checkProvisionTarget(target); err != nil {
		return zero, err
	}

	ownerName := "kore-" + pluginID
	acct, ok, err := opts.Identity.Lookup(ownerName)
	if err != nil {
		return zero, dpErr(dpKindSystem, "查询插件身份 %s 失败：%v", ownerName, err)
	}
	if !ok {
		return zero, dpErr(dpKindSystem, "插件系统账户 %s 不存在（属主只能来自当前插件身份）", ownerName)
	}
	if acct.Name != ownerName || acct.UID < 0 || acct.GID < 0 {
		return zero, dpErr(dpKindSystem, "插件账户 %+v 不合法（期望 %s）", acct, ownerName)
	}

	// begin 审计在收口/幂等判定之前落盘（fail-closed）：审计写不进去就不动文件系统；
	// 同时保证四位 mode 等冲突被拒时仍有一对 begin/end，end 可如实回显真实 mode。
	if err := audit(target, acct.Name, mode); err != nil {
		return zero, dpErr(dpKindSystem, "审计写入失败（fail-closed，目录未改动）：%v", err)
	}

	info, statErr := os.Lstat(target)
	exists := statErr == nil
	if statErr != nil && !errors.Is(statErr, os.ErrNotExist) {
		return zero, dpErr(dpKindSystem, "Lstat 目标失败：%v", statErr)
	}
	if exists {
		// 建前同样做 realpath 收口：既有目录若被软链接替换，一律拒绝。
		resolved, resolveErr := filepath.EvalSymlinks(target)
		if resolveErr != nil || resolved != target {
			return zero, dpErr(dpKindInvalid, "既有目标 realpath 收口失败（%q → %q）", target, resolved)
		}
		if err := verifyExistingDir(opts, target, info, acct, mode); err != nil {
			return zero, err
		}
	}

	if exists {
		// 幂等：契约一致即 no-op，绝不重复 chown / chmod 用户已有的内容。
		// Mode 取实际判定看到的四位 mode（此时必为 0755，无特殊位），不用请求的
		// mode 常量回显，避免审计与真实落盘形状脱节。
		return dirProvisionOutcome{Path: target, Owner: acct.Name, Mode: dpModeBits(info.Mode()), Created: false}, nil
	}

	if err := os.MkdirAll(target, mode); err != nil {
		return zero, dpErr(dpKindSystem, "创建目录失败：%v", err)
	}
	// 建后 realpath 必须仍等于拼出的目标；不符即软链/竞态逃逸，清理本次新建目录后拒绝。
	resolved, err := filepath.EvalSymlinks(target)
	if err != nil || resolved != target {
		_ = os.Remove(target)
		return zero, dpErr(dpKindInvalid, "建后 realpath 收口失败（%q → %q），新建目录已清理", target, resolved)
	}
	if err := opts.Access.Own(target, acct, mode); err != nil {
		_ = os.Remove(target)
		return zero, dpErr(dpKindSystem, "设置目录属主/权限失败（新建目录已清理）：%v", err)
	}
	if err := opts.VerifyOwner(target, acct.Name, acct.Name, mode); err != nil {
		_ = os.Remove(target)
		return zero, dpErr(dpKindSystem, "落盘后属主/权限复核失败（新建目录已清理）：%v", err)
	}
	return dirProvisionOutcome{Path: target, Owner: acct.Name, Mode: mode, Created: true}, nil
}

// checkProvisionAncestors 从根到父目录逐段 Lstat：任一为软链/非目录即拒绝；
// 父目录还必须是 0755 且不可被同组/其他人写（F6：group-writable 父目录可劫持）。
func checkProvisionAncestors(layoutDir string) error {
	chain := make([]string, 0, 6)
	for cur := filepath.Clean(layoutDir); ; cur = filepath.Dir(cur) {
		chain = append([]string{cur}, chain...)
		if parent := filepath.Dir(cur); parent == cur {
			break
		}
	}
	for _, path := range chain {
		info, err := os.Lstat(path)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				return dpErr(dpKindInvalid, "父目录未预置（本动作不创建父目录）：%s", path)
			}
			return dpErr(dpKindSystem, "Lstat 父目录 %s 失败：%v", path, err)
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return dpErr(dpKindInvalid, "父目录是符号链接（拒绝逃逸）：%s", path)
		}
		if !info.IsDir() {
			return dpErr(dpKindInvalid, "父路径不是目录：%s", path)
		}
	}
	info, err := os.Lstat(layoutDir)
	if err != nil {
		return dpErr(dpKindSystem, "复核父目录 %s 失败：%v", layoutDir, err)
	}
	if info.Mode().Perm()&0o022 != 0 {
		return dpErr(dpKindInvalid, "父目录可被同组/其他人写（拒绝劫持）：%s", layoutDir)
	}
	return nil
}

// checkProvisionTarget 检查目标自身：软链/非目录一律拒绝，不存在则允许新建。
func checkProvisionTarget(target string) error {
	info, err := os.Lstat(target)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return dpErr(dpKindSystem, "Lstat 目标 %s 失败：%v", target, err)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return dpErr(dpKindInvalid, "目标是符号链接（拒绝逃逸）：%s", target)
	}
	if !info.IsDir() {
		return dpErr(dpKindInvalid, "目标已存在但不是目录：%s", target)
	}
	return nil
}

// dpSpecialBits 是 ADR-0079 §2.1 明令禁止的 setuid / setgid / sticky 三类特殊位。
const dpSpecialBits = os.ModeSetuid | os.ModeSetgid | os.ModeSticky

// dpModeBits 取 os.FileMode 的四位 mode（三位 rwx + 三类特殊位），剥掉 Go 的
// 文件类型位（ModeDir 等），使 4755 能与 0755 直接比较。
// 绝不能用 Perm()：它只返回 0777 位，会把 setuid 目录伪装成 0755（R5-b 根因）。
func dpModeBits(mode os.FileMode) os.FileMode {
	return mode & (os.ModePerm | dpSpecialBits)
}

// dpModeText 用传统四位八进制文本回显 mode（0755 / 4755 / 6755 ...），
// 避免 %#o 暴露 Go 内部高位，也避免 Perm() 把 4755 显示成 0755 误导审计。
func dpModeText(mode os.FileMode) string {
	special := 0
	if mode&os.ModeSetuid != 0 {
		special |= 4
	}
	if mode&os.ModeSetgid != 0 {
		special |= 2
	}
	if mode&os.ModeSticky != 0 {
		special |= 1
	}
	return fmt.Sprintf("%d%03o", special, mode.Perm())
}

// verifyExistingDir 实现幂等契约：属主 + 完整四位 mode 一致才 no-op；
// 不符（含 setuid/setgid/sticky 特殊位）或含未知内容（软链 / 非本插件属主的条目）
// → REJECT，绝不静默 chown。
func verifyExistingDir(opts *DirProvisionOptions, target string, info os.FileInfo, acct platform.Account, mode os.FileMode) error {
	actual := dpModeBits(info.Mode())
	if actual != dpModeBits(mode) {
		return dpModeErr(actual, "目录已存在但权限是 %s（要求 %s，且不得含 setuid/setgid/sticky 位），拒绝静默 chown",
			dpModeText(actual), dpModeText(mode))
	}
	if err := opts.VerifyOwner(target, acct.Name, acct.Name, mode); err != nil {
		return dpErr(dpKindConflict, "目录已存在但属主/权限不符（%v），拒绝静默 chown", err)
	}
	entries, err := os.ReadDir(target)
	if err != nil {
		return dpErr(dpKindSystem, "读取既有目录内容失败：%v", err)
	}
	for _, entry := range entries {
		entryPath := filepath.Join(target, entry.Name())
		entryInfo, err := os.Lstat(entryPath)
		if err != nil {
			return dpErr(dpKindSystem, "Lstat 目录项 %s 失败：%v", entryPath, err)
		}
		if entryInfo.Mode()&os.ModeSymlink != 0 {
			return dpErr(dpKindConflict, "目录含符号链接（拒绝软链逃逸）：%s", entryPath)
		}
		// 内嵌文件同样禁止特殊位：Perm() 会剥掉它们，必须在 VerifyOwner 之前
		// 显式判定，否则 docroot 里的 4755 工具会被当成普通内容幂等接受。
		entryBits := dpModeBits(entryInfo.Mode())
		if entryBits&dpSpecialBits != 0 {
			return dpModeErr(entryBits, "目录含 setuid/setgid/sticky 位的内容（拒绝接管）：%s（mode=%s）",
				entryPath, dpModeText(entryBits))
		}
		if err := opts.VerifyOwner(entryPath, acct.Name, acct.Name, entryInfo.Mode().Perm()); err != nil {
			return dpErr(dpKindConflict, "目录含非本插件属主的内容（拒绝接管）：%s（%v）", entryPath, err)
		}
	}
	return nil
}

// executeDirProvision 执行 dir_provision 动作：**不走 os/exec**（ADR-0079 §2.4）。
//
// 顺序与 executeFileWrite 同构：schema → 协议形状 → confirm → root → 审计 begin
// （fail-closed）→ 收口 + 幂等/新建 → 审计 end。
// writes_host=false：安装内 A 圈，不写 changes.jsonl（ADR-0076 §4 F4）。
func (s *Service) executeDirProvision(ctx context.Context, req Request) (Result, error) {
	argvText := dirProvisionArgvText(req)
	if s.opts.DirProvision == nil {
		return Result{}, s.deny(ctx, req, argvText, "dir_provision_unavailable",
			errCode(pluginapi.E_UNSUPPORTED, "受控目录预置执行面未装配",
				"以系统服务形态运行内核并装配 portable 安装根后重试；插件进程自身永不提权"))
	}
	if perr := s.validateDirProvisionRequest(req); perr != nil {
		return Result{}, s.deny(ctx, req, argvText, "schema: "+perr.Message, perr)
	}
	if NeedsConfirm(req.Action) {
		if err := s.confirm.Consume(req.Confirm, req.PluginID, req.Action.ID); err != nil {
			return Result{}, s.deny(ctx, req, argvText, "confirm 校验失败", asProtocolError(err))
		}
	}
	if !s.opts.Root() {
		return Result{}, s.deny(ctx, req, argvText, "not_root", errCode(pluginapi.E_NEED_ROOT,
			"需要 root 权限：内核需以系统服务形态运行",
			"按 ADR-0042 以系统服务形态运行内核（systemd unit 内 User=root）后重试；插件进程自身永不提权"))
	}

	unit := unitName(req.PluginID, req.Action.ID)
	start := time.Now()
	began := false
	auditSink := func(path, owner string, mode os.FileMode) error {
		err := s.record(ctx, Event{
			Actor: req.Actor, PluginID: req.PluginID, ActionID: req.Action.ID,
			Argv: argvText, Unit: unit, Decision: DecisionAllow, Phase: PhaseBegin, ExitCode: -1,
		})
		if err != nil {
			return err
		}
		began = true
		return nil
	}
	outcome, perr := provisionDir(s.opts.DirProvision, req.PluginID, req.Action, req.Args[0], auditSink)
	durMS := time.Since(start).Milliseconds()
	if perr != nil {
		if began {
			// 拒绝路径同样如实回显判定看到的四位 mode：不能写 0755 掩盖 4755。
			endArgv := argvText
			var modeErr *dirProvisionError
			if errors.As(perr, &modeErr) && modeErr.modeSeen != nil {
				endArgv = fmt.Sprintf("%s (mode=%s 拒绝)", argvText, dpModeText(*modeErr.modeSeen))
			}
			s.recordDirProvisionEnd(ctx, req, endArgv, unit, -1, durMS)
		}
		return Result{}, dirProvisionProtocolError(perr)
	}
	endArgv := fmt.Sprintf("%s → %s (owner=%s mode=%s created=%t)",
		argvText, outcome.Path, outcome.Owner, dpModeText(outcome.Mode), outcome.Created)
	result := Result{Executed: true, ExitCode: 0, Unit: unit, DurMS: durMS}
	s.recordDirProvisionEnd(ctx, req, endArgv, unit, 0, durMS)
	return result, nil
}

// validateDirProvisionRequest 复核 dir_provision 请求：插件 id、声明、单层 domain、无正文。
func (s *Service) validateDirProvisionRequest(req Request) *pluginapi.Error {
	if !pluginIDPattern.MatchString(req.PluginID) {
		return errCode(pluginapi.E_INVALID, "plugin_id 不合法： "+req.PluginID, "")
	}
	if err := ValidateAction(req.Action); err != nil {
		return errCode(pluginapi.E_INVALID, "root_action schema 非法："+err.Error(), "")
	}
	if len(req.Args) != 1 {
		return errCode(pluginapi.E_INVALID,
			fmt.Sprintf("dir_provision 动作必须且只能提供 args[0]（单层 domain 段），当前 %d 个", len(req.Args)), "")
	}
	if req.Content != "" {
		return errCode(pluginapi.E_INVALID, "dir_provision 动作不得携带正文（目录预置无内容）", "")
	}
	if err := pluginapi.ValidateDirProvisionDomain(req.Args[0]); err != nil {
		return errCode(pluginapi.E_INVALID, "目录预置 domain 非法："+err.Error(),
			"domain 必须是单层段（字母/数字/._-），不得含 ..、斜杠或控制字符")
	}
	return nil
}

// recordDirProvisionEnd 补一条 end 审计；end 写失败只 WARN：
// 目录已按 begin 的事前凭证处理，不能因为第二条审计失败就谎称「没建」。
func (s *Service) recordDirProvisionEnd(ctx context.Context, req Request, argv, unit string,
	exitCode int, durMS int64) {
	ev := Event{
		Actor: req.Actor, PluginID: req.PluginID, ActionID: req.Action.ID,
		Argv: argv, Unit: unit, Decision: DecisionAllow, Phase: PhaseEnd,
		ExitCode: exitCode, DurMS: durMS,
	}
	if err := s.record(ctx, ev); err != nil {
		s.logger.Warn("目录预置结果审计写入失败（目录已处理）", "plugin_id", req.PluginID,
			"action_id", req.Action.ID, "unit", unit, "err", err)
	}
}

// dirProvisionArgvText 是审计里的动作描述（只有单层 domain，不含正文）。
func dirProvisionArgvText(req Request) string {
	if len(req.Args) > 0 {
		return "dir_provision " + req.Args[0]
	}
	return "dir_provision"
}

// dirProvisionProtocolError 把通用层错误映射为协议错误：
// 输入/冲突 → E_INVALID；装配/IO/账户 → E_INTERNAL。
func dirProvisionProtocolError(err error) *pluginapi.Error {
	var perr *dirProvisionError
	if errors.As(err, &perr) {
		switch perr.kind {
		case dpKindInvalid, dpKindConflict:
			return errCode(pluginapi.E_INVALID, "受控目录预置被拒绝："+perr.msg,
				"检查 domain 是否为单层合法段、目标是否已存在且属主/权限为 kore-<插件id>/0755；内核不接管属主不符的既有目录")
		case dpKindSystem:
			return errCode(pluginapi.E_INTERNAL, "受控目录预置失败："+perr.msg,
				"确认内核以系统服务形态运行、安装布局已预置且审计可写后重试")
		}
	}
	return errCode(pluginapi.E_INTERNAL, "受控目录预置失败："+err.Error(), "")
}
