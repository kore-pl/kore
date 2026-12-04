package main

import (
	"context"
	"os"
	"strings"

	"github.com/pengtang1024/kore/internal/core/privilege"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// ledgerRollbackRunner 是通用账本回滚的 root 侧执行出口（DESIGN-LEDGER-ROLLBACK §2.2）。
//
// 全部复用既有出口：readChanges / executePurgeOp / appendChange（changes.go）与
// pluginapi.ValidatePurgeOp / ValidatePurgePath；不新增落盘路径（G-31），不解释
// 任何业务词（G-01），只按调用方 plugin_id 与可选 target_prefix 做通用过滤。
// 响应只含状态与中文提示，不返回账本原文 / 备份路径 / purge_op.args 原值（最小披露）。
type ledgerRollbackRunner struct {
	path string
}

// newLedgerRollbackRunner 构造账本回滚出口（path = <state>/changes.jsonl，复用既有路径）。
func newLedgerRollbackRunner(stateDir string) *ledgerRollbackRunner {
	return &ledgerRollbackRunner{path: changesPath(stateDir)}
}

// findReversible 返回最近一条匹配的可回滚账本条目（entries 按追加顺序，末尾最新）。
//
// 过滤口径与 §2.2 一致：Plugin == 调用方 && Reversible && PurgeOp != nil
// &&（可选）Target 以 target_prefix 开头。entryCount 是扫描过的账本行数（含坏行）。
//
// 墓碑抑制（§2.5 ①②「下一次 query 不再命中旧条目」「避免回滚→再回滚循环」）：
// 自后向前扫描，遇到本插件 earlier 的回滚记录（Action=ledger-rollback-execute、
// Reversible=false）就把它的 Target 记入已回滚集合；其前面对同一 Target 的可回滚
// 条目已被回滚，跳过。因为回滚记录只抑制「排在它之前」的条目，回滚之后对同一
// Target 的新写入仍可被回滚（先被扫到、此时集合里还没有该 Target）。
func (r *ledgerRollbackRunner) findReversible(pluginID, targetPrefix string) (changeEntry, int, bool, error) {
	entries, skipped, err := readChanges(r.path)
	if err != nil {
		return changeEntry{}, 0, false, err
	}
	entryCount := len(entries) + skipped
	rolledBack := make(map[string]struct{})
	for index := len(entries) - 1; index >= 0; index-- {
		entry := entries[index]
		if entry.Plugin != pluginID {
			continue
		}
		if !entry.Reversible {
			if entry.Action == privilege.LedgerActionExecute {
				rolledBack[entry.Target] = struct{}{}
			}
			continue
		}
		if entry.PurgeOp == nil {
			continue
		}
		if targetPrefix != "" && !strings.HasPrefix(entry.Target, targetPrefix) {
			continue
		}
		if _, done := rolledBack[entry.Target]; done {
			continue
		}
		return entry, entryCount, true, nil
	}
	return changeEntry{}, entryCount, false, nil
}

// ledgerSnapshot 把命中的账本条目映射成最小披露的具名结果。
// PurgeKind 由调用方在校验通过后填充（不安全条目不披露 kind）。
func ledgerSnapshot(entry changeEntry, entryCount int) privilege.LedgerResult {
	summary := entry.Summary
	if summary == "" {
		summary = entry.Action
	}
	return privilege.LedgerResult{
		Found: true, EntryCount: entryCount, TS: entry.TS,
		Summary: summary, Target: entry.Target,
	}
}

// purgeTarget 返回本次回滚影响的目标路径（file.remove 取 path，file.restore 取目标 dst）。
func purgeTarget(op *pluginapi.PurgeOp) string {
	if op == nil {
		return ""
	}
	switch op.Kind {
	case pluginapi.PurgeKindFileRemove:
		if len(op.Args) == 1 {
			return op.Args[0]
		}
	case pluginapi.PurgeKindFileRestore:
		if len(op.Args) == 2 {
			return op.Args[1]
		}
	case pluginapi.PurgeKindPackageRemove:
		if len(op.Args) == 1 {
			return op.Args[0]
		}
	}
	return ""
}

// Query 只读查询最近一条可回滚变更（纯读，零副作用，不改账本、不改宿主文件）。
//
// 未命中返回 outcome=not_found（不带错误——查询未命中是正常结果）；命中但回滚信息
// 不安全返回 outcome=rejected_unsafe（同样不带错误，让用户在视图里看到原因）。
func (r *ledgerRollbackRunner) Query(_ context.Context, pluginID, targetPrefix string) (privilege.LedgerResult, error) {
	entry, count, found, err := r.findReversible(pluginID, targetPrefix)
	if err != nil {
		return privilege.LedgerResult{EntryCount: count, Outcome: privilege.LedgerOutcomeFailed},
			privilege.ProtocolError(pluginapi.E_UPSTREAM, "读取变更记录失败："+err.Error(),
				"请稍后重试；若反复出现，请联系管理员检查变更记录文件")
	}
	if !found {
		return privilege.LedgerResult{EntryCount: count, Outcome: privilege.LedgerOutcomeNotFound,
			Hint: "没有找到可回滚的变更。请先完成一次宿主变更，再回来回滚。"}, nil
	}
	result := ledgerSnapshot(entry, count)
	if err := pluginapi.ValidatePurgeOp(entry.PurgeOp); err != nil {
		result.Outcome = privilege.LedgerOutcomeRejectedUnsafe
		result.Hint = "最近的变更包含不安全的回滚信息，已阻止回滚。请联系管理员处理。"
		return result, nil
	}
	result.PurgeKind = entry.PurgeOp.Kind
	result.Hint = "已找到最近一次可回滚的变更，确认无误后可以执行回滚。"
	return result, nil
}

// Execute 执行最近一条可回滚变更并追加一条 Reversible=false 的新账本条目。
//
// 失败闭门：未命中 → E_NOTFOUND；回滚信息非法 → E_INVALID；执行 / 记账失败 →
// E_UPSTREAM，均不产生部分写入（原子写由 filewrite.Restore 保证）。
// 幂等：file.remove 对目标已不存在返回 already_absent；file.restore 备份读后保留，
// 重复执行结果一致；新账本条目 Reversible=false，下一次查询不再命中旧条目。
func (r *ledgerRollbackRunner) Execute(_ context.Context, pluginID, targetPrefix string) (privilege.LedgerResult, error) {
	entry, count, found, err := r.findReversible(pluginID, targetPrefix)
	if err != nil {
		return privilege.LedgerResult{EntryCount: count, Outcome: privilege.LedgerOutcomeFailed},
			privilege.ProtocolError(pluginapi.E_UPSTREAM, "读取变更记录失败："+err.Error(),
				"请稍后重试；若反复出现，请联系管理员检查变更记录文件")
	}
	if !found {
		return privilege.LedgerResult{EntryCount: count, Outcome: privilege.LedgerOutcomeNotFound,
				Hint: "没有找到可回滚的变更，未做任何改动。"},
			privilege.ProtocolError(pluginapi.E_NOTFOUND, "没有找到可回滚的变更",
				"请先完成一次宿主变更，再回来回滚")
	}
	result := ledgerSnapshot(entry, count)
	if err := pluginapi.ValidatePurgeOp(entry.PurgeOp); err != nil {
		result.Outcome = privilege.LedgerOutcomeRejectedUnsafe
		result.Hint = "回滚信息不安全，未做任何改动。请联系管理员处理。"
		return result, privilege.ProtocolError(pluginapi.E_INVALID, "回滚信息非法，已拒绝执行："+err.Error(),
			"请联系管理员核对变更记录后重试")
	}
	result.PurgeKind = entry.PurgeOp.Kind

	// file.remove 目标已不存在 → 幂等跳过实际删除，但仍记一条回滚账本。
	alreadyAbsent := false
	if entry.PurgeOp.Kind == pluginapi.PurgeKindFileRemove {
		if _, statErr := os.Stat(purgeTarget(entry.PurgeOp)); os.IsNotExist(statErr) {
			alreadyAbsent = true
		}
	}
	if !alreadyAbsent {
		if err := executePurgeOp(*entry.PurgeOp); err != nil {
			result.Outcome = privilege.LedgerOutcomeFailed
			result.Hint = "回滚失败，目标可能仍保持原样。请联系管理员处理。"
			return result, privilege.ProtocolError(pluginapi.E_UPSTREAM, "回滚执行失败："+err.Error(),
				"请检查目标文件与备份是否可访问，再联系管理员重试")
		}
	}

	// 回滚本身不可再自动回滚：新条目 Reversible=false + PurgeOp=nil（§2.5）。
	if err := appendChange(r.path, changeEntry{
		Summary:    "回滚：" + result.Summary,
		Plugin:     pluginID,
		Action:     privilege.LedgerActionExecute,
		Target:     entry.Target,
		Reversible: false,
		PurgeOp:    nil,
	}); err != nil {
		result.Outcome = privilege.LedgerOutcomeFailed
		result.Hint = "回滚已执行，但变更记录写入失败。请联系管理员核对。"
		return result, privilege.ProtocolError(pluginapi.E_UPSTREAM, "回滚记录写入失败："+err.Error(),
			"请检查状态目录可写后联系管理员核对变更记录")
	}

	if alreadyAbsent {
		result.Outcome = privilege.LedgerOutcomeAlreadyAbsent
		result.Hint = "目标已经不存在，无需重复回滚。"
	} else {
		result.Outcome = privilege.LedgerOutcomeApplied
		result.Hint = "回滚已完成。"
	}
	return result, nil
}
