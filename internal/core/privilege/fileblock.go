package privilege

import (
	"context"
	"fmt"
	"time"

	"github.com/pengtang1024/kore/internal/core/filewrite"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// executeFileBlockWrite 执行 block_write 动作：**不走 os/exec**（ADR-0028 §12）。
//
// 顺序与 executeFileWrite 同构：schema → 协议内容策略 → confirm → root → 账本可用 →
// 审计 begin（fail-closed）→ 块合并 + 整文件备份 + 原子写 → 审计 end → changes.jsonl。
func (s *Service) executeFileBlockWrite(ctx context.Context, req Request) (Result, error) {
	argvText := fileBlockArgvText(req)
	if s.opts.FileWrite == nil {
		return Result{}, s.deny(ctx, req, argvText, "block_write_unavailable",
			errCode(pluginapi.E_UNSUPPORTED, "受控块写执行面未装配",
				"以系统服务形态运行内核（systemd unit 内 User=root）后重试；插件进程自身永不提权"))
	}
	if perr := s.validateFileBlockWriteRequest(req); perr != nil {
		return Result{}, s.deny(ctx, req, argvText, "schema: "+perr.Message, perr)
	}
	// 块写与 file_write 同口径：回滚信息由运行时备份生成，只有显式 irreversible 才要 confirm。
	if NeedsConfirmFileWrite(req.Action) {
		if err := s.confirm.Consume(req.Confirm, req.PluginID, req.Action.ID); err != nil {
			return Result{}, s.deny(ctx, req, argvText, "confirm 校验失败", asProtocolError(err))
		}
	}
	if !s.opts.Root() {
		return Result{}, s.deny(ctx, req, argvText, "not_root", errCode(pluginapi.E_NEED_ROOT,
			"需要 root 权限：内核需以系统服务形态运行",
			"按 ADR-0042 以系统服务形态运行内核（systemd unit 内 User=root）后重试；插件进程自身永不提权"))
	}
	// 写宿主必须能落账：账本未装配时拒绝（不能「改了宿主但查无此事」）。
	if s.opts.ChangeRecorder == nil {
		return Result{}, s.deny(ctx, req, argvText, "change_ledger_unavailable", errCode(pluginapi.E_INTERNAL,
			"宿主变更账本未装配，写宿主动作已拒绝",
			"按 ADR-0023 以系统服务形态运行内核（装配 changes.jsonl 账本）后重试"))
	}

	unit := unitName(req.PluginID, req.Action.ID)
	start := time.Now()
	began := false
	auditSink := func(ev filewrite.AuditEvent) error {
		err := s.record(ctx, Event{
			Actor: req.Actor, PluginID: req.PluginID, ActionID: req.Action.ID,
			Argv: argvText, Unit: unit, Decision: DecisionAllow, Phase: PhaseBegin, ExitCode: -1,
			FileWrite: &FileWriteAudit{
				Path: ev.Path, SHA256: ev.SHA256, Size: ev.Size,
				Mode: ev.Mode, CopyPath: ev.CopyPath,
			},
		})
		if err != nil {
			return err
		}
		began = true
		return nil
	}
	written, ferr := filewrite.WriteBlock(filewrite.BlockWriteOptions{
		PluginID:   req.PluginID,
		Actor:      req.Actor,
		Action:     req.Action,
		Content:    []byte(req.Content),
		CopyRoot:   s.opts.FileWrite.CopyRoot,
		Auditor:    auditSink,
		OwnerCheck: s.opts.FileWrite.OwnerCheck,
		Now:        s.opts.FileWrite.Now,
	})
	durMS := time.Since(start).Milliseconds()
	if ferr != nil {
		if began {
			s.recordFileWriteEnd(ctx, req, argvText, unit, -1, durMS, nil)
		}
		return Result{}, fileWriteProtocolError(toFileWriteError(ferr), nil)
	}

	result := Result{
		Executed: true, ExitCode: 0, Unit: unit, DurMS: durMS,
		FileWrite: &FileWriteResult{
			Path: written.Path, Size: written.Size, Mode: written.Mode,
			SHA256: written.SHA256, CopyPath: written.CopyPath,
		},
	}
	s.recordFileWriteEnd(ctx, req, argvText, unit, 0, durMS, result.FileWrite)

	change := HostChange{
		PluginID: req.PluginID, ActionID: req.Action.ID,
		Summary: req.Action.Description, Target: req.Action.Target,
		PurgeOp: blockWritePurgeOp(written),
	}
	if err := s.opts.ChangeRecorder.RecordHostChange(ctx, change); err != nil {
		s.logger.Warn("宿主变更账本写入失败（文件已写入）", "plugin_id", req.PluginID,
			"action_id", req.Action.ID, "target", written.Path, "err", err)
	} else {
		result.HostChangeRecorded = true
	}
	return result, nil
}

// validateFileBlockWriteRequest 复核 block_write 请求：插件 id、动作声明与块体。
func (s *Service) validateFileBlockWriteRequest(req Request) *pluginapi.Error {
	if !pluginIDPattern.MatchString(req.PluginID) {
		return errCode(pluginapi.E_INVALID, "plugin_id 不合法： "+req.PluginID, "")
	}
	if err := ValidateAction(req.Action); err != nil {
		return errCode(pluginapi.E_INVALID, "root_action schema 非法："+err.Error(), "")
	}
	// 块写只接受 content（块体），不接受 args：目标文件由类别决定，插件不能指路径。
	if len(req.Args) != 0 {
		return errCode(pluginapi.E_INVALID,
			fmt.Sprintf("block_write 动作不接受 args（目标文件由 path_class 决定），当前 %d 个", len(req.Args)), "")
	}
	if err := pluginapi.ValidateFileBlockWriteRequest(req.Action, []byte(req.Content)); err != nil {
		return errCode(pluginapi.E_INVALID, "受控块写请求非法："+err.Error(), blockWriteHint(req.Action.FileBlockWrite))
	}
	return nil
}

// fileBlockArgvText 是审计里的动作描述（只含目标类别，不含块体）。
func fileBlockArgvText(req Request) string {
	if req.Action.FileBlockWrite != nil {
		return "block_write " + req.Action.FileBlockWrite.PathClass
	}
	return "block_write"
}

// blockWritePurgeOp 把块写结果映射为**结构化**回滚操作（不新增 PurgeOp kind）。
func blockWritePurgeOp(result filewrite.BlockWriteResult) *pluginapi.PurgeOp {
	if result.PreviousExists && result.CopyPath != "" {
		return &pluginapi.PurgeOp{
			Kind: pluginapi.PurgeKindFileRestore,
			Args: []string{result.CopyPath, result.Path},
		}
	}
	return &pluginapi.PurgeOp{
		Kind: pluginapi.PurgeKindFileRemove,
		Args: []string{result.Path},
	}
}

// blockWriteHint 按类别给出可操作的修正提示。
func blockWriteHint(decl *pluginapi.FileBlockWrite) string {
	if decl == nil {
		return "检查 block_write 声明（path_class / mode / content_policy）后重试"
	}
	class, ok := pluginapi.FileBlockClasses[decl.PathClass]
	if !ok {
		return "检查 block_write.path_class 是否在白名单类别内"
	}
	return fmt.Sprintf("检查块体行格式（类别 %s 的 content_policy=%s），并确认文件由内核服务以 root 身份写入",
		class.PathClass, class.ContentPolicy)
}

// toFileWriteError 把块写错误适配为 filewrite.Error，复用统一错误码映射。
//
// MergeBlock 返回的是 *filewrite.Error，WriteBlock 全程同样返回 *filewrite.Error；
// 适配层只为让「将来若有非结构化错误」也走同一条映射，不改变现有错误文本。
func toFileWriteError(err error) *filewrite.Error {
	if perr, ok := err.(*filewrite.Error); ok {
		return perr
	}
	return &filewrite.Error{Code: filewrite.CodeIO, Message: err.Error()}
}
