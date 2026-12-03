package filewrite

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 本文件是 ADR-0028 §12 的**单文件受控块写**原语。
//
// 与 declared.go 的差别：drop-in 是「类别目录 + 文件名」整文件替换；块写面对的是
// /etc/hosts、/etc/fstab 这类**主配置文件**——ADR-0028 §7#1 禁止整文件覆盖，因此
// 只改 `# kore:begin <plugin>` / `# kore:end <plugin>` 之间的内容，其余字节逐字保留。

// BlockMarkerPrefix 是受控块标记行的前缀。
const BlockMarkerPrefix = "# kore:"

// blockMarkerPattern 是所有合法标记行的形状；不匹配却带前缀的行视为「标记变形」。
var blockMarkerPattern = regexp.MustCompile(`^# kore:(begin|end) [a-z0-9-]+$`)

// BlockBegin 返回插件的块起始标记行。
func BlockBegin(plugin string) string { return BlockMarkerPrefix + "begin " + plugin }

// BlockEnd 返回插件的块结束标记行。
func BlockEnd(plugin string) string { return BlockMarkerPrefix + "end " + plugin }

// blockConflict 报告块结构冲突（多块 / 未闭合 / 标记变形）。
func blockConflict(format string, args ...any) error {
	return newErr(CodeConflict, format, args...)
}

// MergeBlock 把 body 合并进 existing 里属于 plugin 的受控块（纯函数，不碰磁盘）。
//
// 规则：
//   - 没有本插件的标记 → 在文件末尾追加一个新块；
//   - 恰好一对标记 → 只替换标记之间的行，标记行与标记外的字节逐字保留；
//   - 多对 / 未闭合 / 标记行变形 → E_CONFLICT，不猜、不自动修复；
//   - body 内不得出现标记前缀（防止伪造嵌套块）。
func MergeBlock(existing []byte, plugin string, body []byte) ([]byte, error) {
	if perr := ValidatePlugin(plugin); perr != nil {
		return nil, perr
	}
	if len(body) == 0 {
		return nil, newErr(CodeBadContent, "块体不能为空")
	}
	if strings.Contains(string(body), BlockMarkerPrefix) {
		return nil, newErr(CodeBadContent, "块体不得包含标记前缀 %q（防止伪造嵌套块）", BlockMarkerPrefix)
	}

	text := string(existing)
	lines := strings.Split(text, "\n")
	trailingNewline := strings.HasSuffix(text, "\n") || text == ""
	// 末尾换行会在 Split 里产生一个空尾元素；它由 trailingNewline 单独表达。
	if trailingNewline && len(lines) > 0 {
		lines = lines[:len(lines)-1]
	}

	beginLine, endLine := -1, -1
	beginCount, endCount := 0, 0
	beginMarker, endMarker := BlockBegin(plugin), BlockEnd(plugin)
	for index, raw := range lines {
		trimmed := strings.TrimSpace(strings.TrimSuffix(raw, "\r"))
		if strings.HasPrefix(trimmed, BlockMarkerPrefix) && !blockMarkerPattern.MatchString(trimmed) {
			return nil, blockConflict("第 %d 行块标记变形：%q", index+1, trimmed)
		}
		switch trimmed {
		case beginMarker:
			beginCount++
			beginLine = index
		case endMarker:
			endCount++
			endLine = index
		}
	}
	if beginCount > 1 || endCount > 1 {
		return nil, blockConflict("插件 %s 的块标记出现多次（begin=%d, end=%d）", plugin, beginCount, endCount)
	}
	if beginCount != endCount {
		return nil, blockConflict("插件 %s 的块标记未闭合（begin=%d, end=%d）", plugin, beginCount, endCount)
	}

	bodyLines := splitBodyLines(body)
	switch beginCount {
	case 0:
		// 追加：Join 会用 \n 把已有末行与新标记自然分开，标记始终独占一行。
		lines = append(lines, beginMarker)
		lines = append(lines, bodyLines...)
		lines = append(lines, endMarker)
		trailingNewline = true
	case 1:
		if endLine < beginLine {
			return nil, blockConflict("插件 %s 的 end 标记位于 begin 之前", plugin)
		}
		// 标记行本身保留原样；只替换两者之间的行。
		merged := make([]string, 0, len(lines)-(endLine-beginLine-1)+len(bodyLines))
		merged = append(merged, lines[:beginLine+1]...)
		merged = append(merged, bodyLines...)
		merged = append(merged, lines[endLine:]...)
		lines = merged
	}

	out := strings.Join(lines, "\n")
	if trailingNewline {
		out += "\n"
	}
	return []byte(out), nil
}

// splitBodyLines 把块体切成行，去掉末尾换行产生的空元素。
func splitBodyLines(body []byte) []string {
	lines := strings.Split(string(body), "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

// BlockWriteOptions 是一次受控块写的输入。
type BlockWriteOptions struct {
	// PluginID 是声明动作的插件 id（同时用于块标记、备份目录与审计）。
	PluginID string
	// Actor 是调用方主体（admin / 插件 id）。
	Actor string
	// Action 是通过 schema 校验的动作声明；FileBlockWrite 必须非 nil。
	Action pluginapi.RootAction
	// Content 是块体（不含标记行）。
	Content []byte
	// CopyRoot 是写前备份根目录（<install>/data/backups）。
	CopyRoot string
	// Auditor 是审计出口；nil → 拒绝写入（fail-closed）。
	Auditor Auditor
	// OwnerCheck 写入后复核属主/权限位；nil → 拒绝（fail-closed）。
	OwnerCheck func(path string, mode os.FileMode) error
	// PathOverride 覆盖类别目标文件，仅用于测试与本机非 root e2e；生产留空。
	PathOverride string
	// Now 可注入时钟（备份目录名）；nil 用 time.Now。
	Now func() time.Time
}

// BlockWriteResult 是一次块写的观测结果。
type BlockWriteResult struct {
	Path string `json:"path"`
	Size int    `json:"size"`
	Mode uint32 `json:"mode"`
	// SHA256 是**合并后整文件**的哈希（审计对象是宿主真实状态，不是块体）。
	SHA256 string `json:"sha256"`
	// CopyPath 是写前整文件备份路径；空表示目标原先不存在。
	CopyPath string `json:"backup_path,omitempty"`
	// PreviousExists 报告目标在本次写入前是否已存在（决定 purge_op 形状）。
	PreviousExists bool `json:"previous_exists"`
	// PreviousSHA256 是写前整文件哈希。
	PreviousSHA256 string `json:"previous_sha256,omitempty"`
}

// WriteBlock 执行一次受控块写：校验 → 合并 → 整文件备份 → 审计 → 原子替换。
func WriteBlock(opts BlockWriteOptions) (BlockWriteResult, error) {
	if opts.Action.FileBlockWrite == nil {
		return BlockWriteResult{}, newErr(CodeBadDecl, "动作 %q 没有 block_write 声明", opts.Action.ID)
	}
	if perr := ValidatePlugin(opts.PluginID); perr != nil {
		return BlockWriteResult{}, perr
	}
	decl := opts.Action.FileBlockWrite
	if err := pluginapi.ValidateFileBlockWrite(decl); err != nil {
		return BlockWriteResult{}, newErr(CodeBadDecl, "block_write 声明非法：%v", err)
	}
	class := pluginapi.FileBlockClasses[decl.PathClass]
	if err := pluginapi.ValidateFileBlockWriteContent(decl, opts.Content); err != nil {
		return BlockWriteResult{}, newErr(CodeBadContent, "块体未通过内容策略 %q：%v", decl.ContentPolicy, err)
	}
	target := class.Path
	if opts.PathOverride != "" {
		if !filepath.IsAbs(opts.PathOverride) || filepath.Clean(opts.PathOverride) != opts.PathOverride {
			return BlockWriteResult{}, newErr(CodeBadDecl, "目标覆盖值必须是规范化绝对路径：%q", opts.PathOverride)
		}
		target = opts.PathOverride
	}
	if opts.OwnerCheck == nil {
		return BlockWriteResult{}, newErr(CodeOwnerDenied, "属主复核未装配（fail-closed，拒绝写文件）")
	}
	if opts.CopyRoot == "" {
		return BlockWriteResult{}, newErr(CodeCopyFailed, "缺少副本根目录（<install>/data/backups）")
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}

	// 同一目标文件的并发块写必须串行：块合并是「读 → 改 → 写」，交错会丢块。
	unlock := lockPath(target)
	defer unlock()

	if perr := checkNoSymlink(target); perr != nil {
		return BlockWriteResult{}, perr
	}
	oldContent := []byte(nil)
	previousExists := false
	previousSHA := ""
	previousMode := Mode0644
	if info, err := os.Lstat(target); err == nil {
		previousExists = true
		previousMode = info.Mode().Perm()
		content, readErr := os.ReadFile(target)
		if readErr != nil {
			return BlockWriteResult{}, newErr(CodeIO, "读取原文件失败：%v", readErr)
		}
		oldContent = content
		sum := sha256.Sum256(content)
		previousSHA = hex.EncodeToString(sum[:])
	} else if !errors.Is(err, os.ErrNotExist) {
		return BlockWriteResult{}, newErr(CodeIO, "Lstat %s 失败：%v", target, err)
	}

	merged, mergeErr := MergeBlock(oldContent, opts.PluginID, opts.Content)
	if mergeErr != nil {
		return BlockWriteResult{}, mergeErr
	}
	if len(merged) > MaxContentBytes {
		return BlockWriteResult{}, newErr(CodeTooLarge, "合并后文件 %d 字节超过上限 %d", len(merged), MaxContentBytes)
	}

	// 写前整文件备份（目标存在时）；失败即中止。
	copyPath := ""
	if previousExists {
		dir := backupDir(opts.CopyRoot, opts.PluginID, opts.Now())
		createdDirs, mkErr := makeBackupDir(dir)
		if mkErr != nil {
			_ = removeCreatedDirs(createdDirs)
			return BlockWriteResult{}, newErr(CodeCopyFailed, "建备份目录失败：%v", mkErr)
		}
		copyPath = filepath.Join(dir, filepath.Base(target))
		if err := copyFile(target, copyPath, previousMode); err != nil {
			_ = removeCreatedDirs(createdDirs)
			return BlockWriteResult{}, newErr(CodeCopyFailed, "备份原文件失败（已中止）：%v", err)
		}
	}

	sum := sha256.Sum256(merged)
	digest := hex.EncodeToString(sum[:])
	event := AuditEvent{
		Plugin: opts.PluginID, Actor: opts.Actor, Path: target,
		Size: len(merged), Mode: uint32(Mode0644), SHA256: digest,
		PreviousSHA256: previousSHA, CopyPath: copyPath,
		Decision: "allow", Result: "written",
	}
	if opts.Auditor == nil {
		return BlockWriteResult{}, newErr(CodeAuditDenied, "审计未注入（fail-closed，拒绝写文件）")
	}
	if err := opts.Auditor(event); err != nil {
		return BlockWriteResult{}, newErr(CodeAuditDenied, "审计写入失败（fail-closed，拒绝写文件）：%v", err)
	}

	if err := atomicWrite(target, merged, Mode0644); err != nil {
		return BlockWriteResult{}, newErr(CodeIO, "原子写失败：%v", err)
	}
	if err := opts.OwnerCheck(target, Mode0644); err != nil {
		if rollbackErr := revertWrite(target, copyPath, previousMode); rollbackErr != nil {
			return BlockWriteResult{}, newErr(CodeOwnerDenied,
				"写入后属主/权限复核失败（%v），且回滚失败：%v", err, rollbackErr)
		}
		return BlockWriteResult{}, newErr(CodeOwnerDenied, "写入后属主/权限复核失败，已回滚：%v", err)
	}
	return BlockWriteResult{
		Path: target, Size: len(merged), Mode: uint32(Mode0644),
		SHA256: digest, CopyPath: copyPath,
		PreviousExists: previousExists, PreviousSHA256: previousSHA,
	}, nil
}
