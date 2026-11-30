package privilege

import (
	"context"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 通用账本回滚动作 id（内核内建，不属于任何插件；不含业务词，G-01）。
const (
	LedgerActionQuery   = "ledger-rollback-query"
	LedgerActionExecute = "ledger-rollback-execute"
	LedgerOpQuery       = "query"
	LedgerOpExecute     = "execute"
)

// 账本回滚结果枚举（与 DESIGN-LEDGER-ROLLBACK §2.3 响应契约一致）。
const (
	LedgerOutcomeNotFound       = "not_found"
	LedgerOutcomeRejectedUnsafe = "rejected_unsafe"
	LedgerOutcomeApplied        = "applied"
	LedgerOutcomeAlreadyAbsent  = "already_absent"
	LedgerOutcomeFailed         = "failed"
)

// LedgerRunner 是通用账本回滚的执行出口，由装配层（cmd/kored）实现。
//
// 设计约束（DESIGN-LEDGER-ROLLBACK §2.2 / G-01 / G-31）：
//   - 账本读取、purge_op 校验、file.restore / file.remove 全在内核 root 侧复用既有出口；
//   - 内核只按 plugin_id / target_prefix 做通用过滤，不解释任何业务词；
//   - 全部为具名类型，不使用无类型容器（G-24）；
//   - 不新增安装目录外写路径（复用 changes.jsonl，G-31）。
type LedgerRunner interface {
	// Query 只读查询最近一条可回滚账本条目（纯读，零副作用）。
	Query(ctx context.Context, pluginID, targetPrefix string) (LedgerResult, error)
	// Execute 执行回滚并追加一条 Reversible=false 的新账本条目。
	Execute(ctx context.Context, pluginID, targetPrefix string) (LedgerResult, error)
}

// IsLedgerAction 判断动作 id 是否为内核内建的通用账本回滚动作。
func IsLedgerAction(actionID string) bool {
	return actionID == LedgerActionQuery || actionID == LedgerActionExecute
}

// ProtocolError 构造带 hint 的协议错误（导出给装配层复用同一编码口径，
// 避免 cmd/kored 另起一套错误结构导致 detail.hint 漂移）。
func ProtocolError(code, message, hint string) *pluginapi.Error {
	return errCode(code, message, hint)
}

// executeLedger 执行账本回滚分支：confirm 核销 → root 判定 → 先审计后执行 → 补 end 审计。
//
// 与 exec/file_write 分支的差异：内建动作没有 argv / file_write 声明，
// 因此不走 validateRequest；schema（op / target_prefix / plugin_id）在 HTTP 层
// 与这里各校验一次（这里复核防绕过，HTTP 层负责给出面向用户的错误）。
func (s *Service) executeLedger(ctx context.Context, req Request) (Result, error) {
	if s.opts.LedgerRunner == nil {
		return Result{}, errCode(pluginapi.E_UNSUPPORTED,
			"账本回滚执行面未装配，动作已拒绝",
			"按 ADR-0023 以系统服务形态运行内核（装配 changes.jsonl 账本）后重试")
	}
	if !pluginIDPattern.MatchString(req.PluginID) {
		return Result{}, s.deny(ctx, req, "", "schema: plugin_id 不合法",
			errCode(pluginapi.E_INVALID, "plugin_id 不合法："+req.PluginID, ""))
	}
	wantOp := LedgerOpQuery
	if req.Action.ID == LedgerActionExecute {
		wantOp = LedgerOpExecute
	}
	if req.LedgerOp != wantOp {
		return Result{}, s.deny(ctx, req, "", "schema: op 与 action_id 不匹配",
			errCode(pluginapi.E_INVALID, "op 必须与 action_id 后缀一致（query / execute）",
				"查询用 ledger-rollback-query + op=query；执行用 ledger-rollback-execute + op=execute"))
	}
	if req.TargetPrefix != "" {
		if err := pluginapi.ValidatePurgePath(req.TargetPrefix); err != nil {
			return Result{}, s.deny(ctx, req, "", "schema: target_prefix 非法",
				errCode(pluginapi.E_INVALID, "target_prefix 非法："+err.Error(),
					"传规范化绝对路径（非根、不含 ..），或省略该字段查询全部可回滚条目"))
		}
	}

	isExecute := req.Action.ID == LedgerActionExecute
	if isExecute {
		// 一次性令牌绑定 (plugin_id, action_id)；缺失 / 重用 / 绑定不符一律拒绝，
		// 且在任何账本读取与文件操作之前完成（§2.5）。
		if err := s.confirm.Consume(req.Confirm, req.PluginID, req.Action.ID); err != nil {
			return Result{}, s.deny(ctx, req, "", "confirm 校验失败", asProtocolError(err))
		}
	}
	if !s.opts.Root() {
		return Result{}, s.deny(ctx, req, "", "not_root",
			errCode(pluginapi.E_NEED_ROOT,
				"需要 root 权限：内核需以系统服务形态运行",
				"按 ADR-0042 以系统服务形态运行内核（systemd unit 内 User=root，`systemctl enable --now kore`）后重试；插件进程自身永不提权"))
	}

	unit := unitName(req.PluginID, req.Action.ID)
	begin := Event{Actor: req.Actor, PluginID: req.PluginID, ActionID: req.Action.ID,
		Unit: unit, Decision: DecisionAllow, Phase: PhaseBegin, ExitCode: -1}
	if err := s.record(ctx, begin); err != nil {
		return Result{}, errCode(pluginapi.E_INTERNAL, "提权审计写入失败，动作未执行："+err.Error(),
			"检查状态库（state.db）可写后重试")
	}

	start := time.Now()
	var snapshot LedgerResult
	var runErr error
	if isExecute {
		snapshot, runErr = s.opts.LedgerRunner.Execute(ctx, req.PluginID, req.TargetPrefix)
	} else {
		snapshot, runErr = s.opts.LedgerRunner.Query(ctx, req.PluginID, req.TargetPrefix)
	}
	durMS := time.Since(start).Milliseconds()

	end := Event{Actor: req.Actor, PluginID: req.PluginID, ActionID: req.Action.ID,
		Unit: unit, Decision: DecisionAllow, Phase: PhaseEnd,
		ExitCode: 0, DurMS: durMS}
	if err := s.record(ctx, end); err != nil {
		// 动作已执行，无法回滚；begin 记录已保证 fail-closed，这里只告警。
		s.logger.Warn("提权结果审计写入失败（账本回滚已执行）", "plugin_id", req.PluginID,
			"action_id", req.Action.ID, "unit", unit, "err", err)
	}

	result := Result{
		Executed: isExecute && !isNotExecutedOutcome(snapshot.Outcome),
		ExitCode: 0,
		DurMS:    durMS,
		Unit:     unit,
		Ledger:   &snapshot,
	}
	if runErr != nil {
		return result, asProtocolError(runErr)
	}
	return result, nil
}

// isNotExecutedOutcome 列出「未产生实际副作用」的结果（查询未命中 / 安全拒绝 / 失败）。
func isNotExecutedOutcome(outcome string) bool {
	switch outcome {
	case LedgerOutcomeNotFound, LedgerOutcomeRejectedUnsafe, LedgerOutcomeFailed:
		return true
	default:
		return false
	}
}
