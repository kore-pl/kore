package privilege

import (
	"context"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// scriptedLedgerRunner 是通用账本回滚出口的替身，记录调用方与前缀并返回预设结果/错误。
type scriptedLedgerRunner struct {
	queries  []string
	executes []string
	result   LedgerResult
	err      error
}

func (r *scriptedLedgerRunner) Query(_ context.Context, pluginID, prefix string) (LedgerResult, error) {
	r.queries = append(r.queries, pluginID+"|"+prefix)
	return r.result, r.err
}

func (r *scriptedLedgerRunner) Execute(_ context.Context, pluginID, prefix string) (LedgerResult, error) {
	r.executes = append(r.executes, pluginID+"|"+prefix)
	return r.result, r.err
}

func ledgerService(t *testing.T, ledger *scriptedLedgerRunner, auditor *fakeAuditor, root bool) *Service {
	t.Helper()
	return New(Options{
		Auditor: auditor, Runner: &fakeRunner{}, TempDir: t.TempDir(),
		Root: func() bool { return root }, LedgerRunner: ledger,
	})
}

func ledgerAction(op string) Action {
	id := LedgerActionQuery
	if op == LedgerOpExecute {
		id = LedgerActionExecute
	}
	return Action{ID: id, Description: "通用账本回滚", Irreversible: op == LedgerOpExecute}
}

func ledgerRequest(op, pluginID string) Request {
	return Request{Actor: "admin", PluginID: pluginID, Action: ledgerAction(op), LedgerOp: op}
}

// TestLedgerQueryDispatch 覆盖 §4.2 查询分支：纯读、root 必须、begin/end 审计、
// op 与 action_id 必须匹配、未装配 Runner 时 E_UNSUPPORTED。
func TestLedgerQueryDispatch(t *testing.T) {
	ledger := &scriptedLedgerRunner{result: LedgerResult{Found: true, Outcome: LedgerOutcomeApplied, PurgeKind: pluginapi.PurgeKindFileRemove}}
	auditor := &fakeAuditor{}
	svc := ledgerService(t, ledger, auditor, true)

	result, err := svc.Execute(context.Background(), ledgerRequest(LedgerOpQuery, "firewall"))
	if err != nil {
		t.Fatalf("查询执行失败: %v", err)
	}
	if result.Ledger == nil || !result.Ledger.Found || result.Executed {
		t.Fatalf("查询应只读返回账本快照、Executed=false: %+v", result)
	}
	if len(ledger.queries) != 1 || ledger.queries[0] != "firewall|" {
		t.Fatalf("应把调用方 plugin_id 传给 Runner: %+v", ledger.queries)
	}
	if len(ledger.executes) != 0 {
		t.Fatalf("查询不应执行回滚: %+v", ledger.executes)
	}
	if len(auditor.events) != 2 || auditor.events[0].Phase != PhaseBegin || auditor.events[1].Phase != PhaseEnd ||
		auditor.events[0].ActionID != LedgerActionQuery || auditor.events[1].ExitCode != 0 {
		t.Fatalf("应有 begin/end 两条 root.action 审计: %+v", auditor.events)
	}

	// 非 root 环境：E_NEED_ROOT，Runner 与审计不得触碰。
	denied := ledgerService(t, ledger, &fakeAuditor{}, false)
	_, err = denied.Execute(context.Background(), ledgerRequest(LedgerOpQuery, "firewall"))
	if codeOf(t, err) != pluginapi.E_NEED_ROOT {
		t.Fatalf("非 root 查询应 E_NEED_ROOT，实际 %v", err)
	}
	if len(ledger.queries) != 1 {
		t.Fatalf("非 root 不得读取账本: %+v", ledger.queries)
	}

	// op 与 action_id 不匹配：E_INVALID，零账本读取。
	_, err = svc.Execute(context.Background(), Request{
		Actor: "admin", PluginID: "firewall", Action: ledgerAction(LedgerOpQuery), LedgerOp: LedgerOpExecute,
	})
	if codeOf(t, err) != pluginapi.E_INVALID {
		t.Fatalf("op 不匹配应 E_INVALID，实际 %v", err)
	}
	if len(ledger.queries) != 1 {
		t.Fatalf("op 不匹配不得读账本: %+v", ledger.queries)
	}

	// 未装配 LedgerRunner：E_UNSUPPORTED。
	bare := New(Options{Auditor: &fakeAuditor{}, Runner: &fakeRunner{}, TempDir: t.TempDir(), Root: func() bool { return true }})
	_, err = bare.Execute(context.Background(), ledgerRequest(LedgerOpQuery, "firewall"))
	if codeOf(t, err) != pluginapi.E_UNSUPPORTED {
		t.Fatalf("未装配应 E_UNSUPPORTED，实际 %v", err)
	}
}

// TestLedgerExecuteConfirmBeforeLedger 覆盖 §4.2 / §2.5：confirm 缺失、重用、
// plugin_id 绑定不符一律在任何账本读取/文件操作之前 E_UNAUTHORIZED；成功核销后
// 才调用 Runner.Execute 并写 begin/end 审计。
func TestLedgerExecuteConfirmBeforeLedger(t *testing.T) {
	ledger := &scriptedLedgerRunner{result: LedgerResult{Found: true, Outcome: LedgerOutcomeApplied}}
	auditor := &fakeAuditor{}
	svc := ledgerService(t, ledger, auditor, true)

	// 缺失 confirm。
	_, err := svc.Execute(context.Background(), ledgerRequest(LedgerOpExecute, "firewall"))
	if codeOf(t, err) != pluginapi.E_UNAUTHORIZED {
		t.Fatalf("缺 confirm 应 E_UNAUTHORIZED，实际 %v", err)
	}
	// 伪造 token。
	_, err = svc.Execute(context.Background(), Request{
		Actor: "admin", PluginID: "firewall", Action: ledgerAction(LedgerOpExecute),
		LedgerOp: LedgerOpExecute, Confirm: "not-a-token",
	})
	if codeOf(t, err) != pluginapi.E_UNAUTHORIZED {
		t.Fatalf("伪 token 应 E_UNAUTHORIZED，实际 %v", err)
	}
	if len(ledger.executes) != 0 || len(ledger.queries) != 0 {
		t.Fatalf("confirm 失败不得触碰账本: %+v / %+v", ledger.executes, ledger.queries)
	}
	// confirm 失败走 fail-closed 拒绝审计（DecisionDeny），但没有执行/结束事件。
	for _, event := range auditor.events {
		if event.Decision != DecisionDeny || event.Phase != "deny" {
			t.Fatalf("confirm 失败的审计只能是 deny 事件: %+v", auditor.events)
		}
	}

	// 正确核销 → 执行；随后重用同一 token → 拒绝（一次性）。
	grant, err := svc.Confirm().Issue("firewall", LedgerActionExecute)
	if err != nil {
		t.Fatalf("签发 confirm 失败: %v", err)
	}
	req := ledgerRequest(LedgerOpExecute, "firewall")
	req.Confirm = grant.Token
	result, err := svc.Execute(context.Background(), req)
	if err != nil || !result.Executed || result.Ledger == nil || result.Ledger.Outcome != LedgerOutcomeApplied {
		t.Fatalf("成功执行应 Executed=true: %+v err=%v", result, err)
	}
	if len(ledger.executes) != 1 || ledger.executes[0] != "firewall|" {
		t.Fatalf("应调用一次 Runner.Execute: %+v", ledger.executes)
	}
	// 前两条是 confirm 失败的 deny；成功执行追加 begin/end 两条 allow。
	if len(auditor.events) != 4 || auditor.events[2].ActionID != LedgerActionExecute ||
		auditor.events[2].Phase != PhaseBegin || auditor.events[3].Phase != PhaseEnd {
		t.Fatalf("执行应在 deny 之后追加两条 root.action 审计: %+v", auditor.events)
	}
	_, err = svc.Execute(context.Background(), req)
	if codeOf(t, err) != pluginapi.E_UNAUTHORIZED || len(ledger.executes) != 1 {
		t.Fatalf("重用 token 应拒绝且不执行: err=%v calls=%+v", err, ledger.executes)
	}

	// 绑定不符：另签一个给别的 plugin_id 的 token，不能用于当前调用方。
	grant2, err := svc.Confirm().Issue("other", LedgerActionExecute)
	if err != nil {
		t.Fatalf("签发 confirm 失败: %v", err)
	}
	req.Confirm = grant2.Token
	_, err = svc.Execute(context.Background(), req)
	if codeOf(t, err) != pluginapi.E_UNAUTHORIZED || len(ledger.executes) != 1 {
		t.Fatalf("绑定不符应拒绝且不执行: err=%v calls=%+v", err, ledger.executes)
	}
}

// TestLedgerExecuteNotExecutedOutcome 覆盖 §2.5：not_found / rejected_unsafe
// 等未实际执行的 outcome 在 Result.Executed 上必须为 false。
func TestLedgerExecuteNotExecutedOutcome(t *testing.T) {
	for _, outcome := range []string{LedgerOutcomeNotFound, LedgerOutcomeRejectedUnsafe, LedgerOutcomeFailed} {
		t.Run(outcome, func(t *testing.T) {
			ledger := &scriptedLedgerRunner{result: LedgerResult{Outcome: outcome}}
			svc := ledgerService(t, ledger, &fakeAuditor{}, true)
			grant, err := svc.Confirm().Issue("firewall", LedgerActionExecute)
			if err != nil {
				t.Fatalf("签发 confirm 失败: %v", err)
			}
			req := ledgerRequest(LedgerOpExecute, "firewall")
			req.Confirm = grant.Token
			result, err := svc.Execute(context.Background(), req)
			if err != nil || result.Executed || result.Ledger == nil || result.Ledger.Outcome != outcome {
				t.Fatalf("%s 应 Executed=false: %+v err=%v", outcome, result, err)
			}
		})
	}
}
