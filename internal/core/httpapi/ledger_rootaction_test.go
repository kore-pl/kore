package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/internal/core/auth"
	"github.com/pengtang1024/kore/internal/core/envprobe"
	"github.com/pengtang1024/kore/internal/core/privilege"
	"github.com/pengtang1024/kore/internal/core/store"
	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// ledgerTestRunner 是 LedgerRunner 的测试替身：记录调用参数，返回预置结果。
type ledgerTestRunner struct {
	queries  []string
	executes []string
	result   privilege.LedgerResult
	err      error
}

func (l *ledgerTestRunner) Query(_ context.Context, pluginID, targetPrefix string) (privilege.LedgerResult, error) {
	l.queries = append(l.queries, pluginID+"|"+targetPrefix)
	return l.result, l.err
}

func (l *ledgerTestRunner) Execute(_ context.Context, pluginID, targetPrefix string) (privilege.LedgerResult, error) {
	l.executes = append(l.executes, pluginID+"|"+targetPrefix)
	return l.result, l.err
}

// newLedgerServer 启动带账本执行出口与可控能力集的测试服务器。
// caps 由请求头 X-Test-Caps 决定（逗号分隔），便于逐请求切换 system:read / system:admin。
func newLedgerServer(t *testing.T, ledger privilege.LedgerRunner, pluginAuth PluginTokenAuth) (*httptest.Server, string, string) {
	t.Helper()
	db, err := store.Open(t.TempDir(), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("打开状态库失败: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	priv := privilege.New(privilege.Options{
		Auditor:      discardPrivilegeAuditor{},
		TempDir:      t.TempDir(),
		Root:         func() bool { return true }, // 内核以系统服务形态运行
		LedgerRunner: ledger,
	})
	capResolver := func(r *http.Request) (string, []string) {
		if actor, ok := r.Context().Value(apiTokenKey{}).(*apiTokenActor); ok {
			if actor.scope == "admin" {
				return "token:" + actor.id, append([]string{}, adminCapabilities...)
			}
			return "token:" + actor.id, []string{"system:read", "net:read", "proc:read"}
		}
		raw := r.Header.Get("X-Test-Caps")
		if raw == "" {
			return "admin", append([]string{}, adminCapabilities...)
		}
		return "admin", strings.Split(raw, ",")
	}
	srv := New(Options{
		Version: "0.1.0-ledger", Report: envprobe.Report{OS: "linux", Arch: "amd64"},
		Backend: rootActionBackend{}, Auth: auth.NewManager(db, auditHash(t), 0, false),
		Privilege: priv, PluginAuth: pluginAuth, CapabilityResolver: capResolver,
	}, nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost,
		"/api/v1/auth/login", strings.NewReader(`{"username":"admin","password":"audit-password"}`)))
	var session, csrf string
	for _, c := range rec.Result().Cookies() {
		switch c.Name {
		case auth.CookieName:
			session = c.Value
		case csrfCookieName:
			csrf = c.Value
		}
	}
	if session == "" || csrf == "" {
		t.Fatalf("登录应下发 session 与 csrf（状态 %d）", rec.Code)
	}
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)
	return ts, session, csrf
}

// postLedger 发一次账本回滚请求：可指定插件路径、body、会话、CSRF、能力头与 bearer。
func postLedger(t *testing.T, ts *httptest.Server, pluginID, body, session, csrf, caps, bearer string) (int, []byte) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost,
		ts.URL+"/api/v1/plugins/"+pluginID+"/root-action", strings.NewReader(body))
	if err != nil {
		t.Fatalf("构造请求失败: %v", err)
	}
	if session != "" {
		req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: session})
		req.AddCookie(&http.Cookie{Name: csrfCookieName, Value: csrf})
		req.Header.Set(csrfHeaderName, csrf)
	}
	if caps != "" {
		req.Header.Set("X-Test-Caps", caps)
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := ts.Client().Do(req)
	if err != nil {
		t.Fatalf("发请求失败: %v", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, raw
}

// ledgerResponse 解析 root-action 的响应（只取关心的字段）。
type ledgerResponse struct {
	Code     string `json:"code"`
	Executed bool   `json:"executed"`
	Ledger   *struct {
		Found   bool   `json:"found"`
		Outcome string `json:"outcome"`
		Target  string `json:"target"`
	} `json:"ledger"`
}

func parseLedgerResponse(t *testing.T, raw []byte) ledgerResponse {
	t.Helper()
	var got ledgerResponse
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatalf("响应不是合法 JSON: %v body=%s", err, raw)
	}
	return got
}

// TestLedgerActionCapabilitySplit 查询只需 system:read，执行需 system:admin（既有能力，G-01）。
func TestLedgerActionCapabilitySplit(t *testing.T) {
	ledger := &ledgerTestRunner{result: privilege.LedgerResult{
		Found: false, Outcome: privilege.LedgerOutcomeNotFound, Hint: "没有可回滚的变更",
	}}
	ts, session, csrf := newLedgerServer(t, ledger, nil)

	// 只读 query 持 system:read 即可：200、纯读、未执行。
	status, raw := postLedger(t, ts, "firewall",
		`{"action_id":"ledger-rollback-query","op":"query"}`, session, csrf, "system:read", "")
	if status != http.StatusOK {
		t.Fatalf("query + system:read 应 200，实际 %d body=%s", status, raw)
	}
	got := parseLedgerResponse(t, raw)
	if got.Executed || got.Ledger == nil || got.Ledger.Outcome != privilege.LedgerOutcomeNotFound {
		t.Fatalf("query 应纯读且返回 not_found，实际 %+v", got)
	}
	if len(ledger.queries) != 1 || len(ledger.executes) != 0 {
		t.Fatalf("query 应只走 Query，实际 queries=%v executes=%v", ledger.queries, ledger.executes)
	}

	// execute 仅持 system:read 应 401，且在读账本前拦下（能力不足 → 不触达 runner）。
	status, raw = postLedger(t, ts, "firewall",
		`{"action_id":"ledger-rollback-execute","op":"execute"}`, session, csrf, "system:read", "")
	if status != http.StatusUnauthorized || !strings.Contains(string(raw), pluginapi.E_UNAUTHORIZED) {
		t.Fatalf("execute + 仅 system:read 应 401 E_UNAUTHORIZED，实际 %d body=%s", status, raw)
	}
	if len(ledger.executes) != 0 {
		t.Fatalf("能力不足不得触达账本执行出口，实际 executes=%v", ledger.executes)
	}
}

// TestLedgerActionPluginIDMismatch 请求显式声明的 plugin_id 与 bearer 身份不符 → 401，不读账本。
func TestLedgerActionPluginIDMismatch(t *testing.T) {
	ledger := &ledgerTestRunner{result: privilege.LedgerResult{Outcome: privilege.LedgerOutcomeNotFound}}
	pluginAuth := func(token string) (string, []string, bool) {
		if token == "site-token" {
			return "site", []string{"system:admin", "system:read"}, true
		}
		return "", nil, false
	}
	ts, _, _ := newLedgerServer(t, ledger, pluginAuth)

	// 路径 id=site 与 bearer 身份一致，但 body 声明 firewall → 不符，401。
	status, raw := postLedger(t, ts, "site",
		`{"action_id":"ledger-rollback-query","op":"query","plugin_id":"firewall"}`, "", "", "", "site-token")
	if status != http.StatusUnauthorized || !strings.Contains(string(raw), "plugin_id") {
		t.Fatalf("plugin_id 不符应 401，实际 %d body=%s", status, raw)
	}
	if len(ledger.queries) != 0 || len(ledger.executes) != 0 {
		t.Fatalf("plugin_id 不符不得读账本，实际 queries=%v executes=%v", ledger.queries, ledger.executes)
	}

	// 声明与身份一致（site）：放行，正常查询。
	status, raw = postLedger(t, ts, "site",
		`{"action_id":"ledger-rollback-query","op":"query","plugin_id":"site"}`, "", "", "", "site-token")
	if status != http.StatusOK {
		t.Fatalf("plugin_id 一致应 200，实际 %d body=%s", status, raw)
	}
	if len(ledger.queries) != 1 || ledger.queries[0] != "site|" {
		t.Fatalf("应以 bearer 推导出的 site 查询，实际 queries=%v", ledger.queries)
	}
}

// TestLedgerConfirmTokenForBuiltinExecute 复用既有 confirm-token：execute 可签发、query 拒绝签发。
func TestLedgerConfirmTokenForBuiltinExecute(t *testing.T) {
	ledger := &ledgerTestRunner{result: privilege.LedgerResult{
		Found: true, Outcome: privilege.LedgerOutcomeApplied, PurgeKind: pluginapi.PurgeKindFileRemove,
		Target: "/srv/site/generated.conf",
	}}
	ts, session, csrf := newLedgerServer(t, ledger, nil)

	getToken := func(actionID string) (int, []byte) {
		req, _ := http.NewRequest(http.MethodGet,
			ts.URL+"/api/v1/plugins/firewall/root-action/"+actionID+"/confirm-token", nil)
		req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: session})
		resp, err := ts.Client().Do(req)
		if err != nil {
			t.Fatalf("签发请求失败: %v", err)
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, raw
	}

	// execute 声明 Irreversible=true → 可签发一次性令牌。
	status, raw := getToken(privilege.LedgerActionExecute)
	if status != http.StatusOK {
		t.Fatalf("execute 应可签发 confirm，实际 %d body=%s", status, raw)
	}
	var grant confirmTokenBody
	if err := json.Unmarshal(raw, &grant); err != nil || grant.Token == "" ||
		grant.ActionID != privilege.LedgerActionExecute || grant.PluginID != "firewall" {
		t.Fatalf("签发响应不完整: %v body=%s", err, raw)
	}
	// query 非不可逆 → 拒绝签发（既有 NeedsConfirm 门禁）。
	status, raw = getToken(privilege.LedgerActionQuery)
	if status != http.StatusBadRequest {
		t.Fatalf("query 不应签发 confirm，实际 %d body=%s", status, raw)
	}

	// 带令牌执行（system:admin）→ 200、Executed=true。
	status, raw = postLedger(t, ts, "firewall",
		`{"action_id":"ledger-rollback-execute","op":"execute","confirm":"`+grant.Token+`"}`,
		session, csrf, "system:admin", "")
	if status != http.StatusOK {
		t.Fatalf("带令牌 execute 应 200，实际 %d body=%s", status, raw)
	}
	got := parseLedgerResponse(t, raw)
	if !got.Executed || got.Ledger == nil || got.Ledger.Outcome != privilege.LedgerOutcomeApplied {
		t.Fatalf("execute 应 Executed=true 且 applied，实际 %+v", got)
	}
	if len(ledger.executes) != 1 || ledger.executes[0] != "firewall|" {
		t.Fatalf("应执行一次回滚，实际 executes=%v", ledger.executes)
	}
	// 令牌一次性：复用应 401，且不重复执行。
	status, raw = postLedger(t, ts, "firewall",
		`{"action_id":"ledger-rollback-execute","op":"execute","confirm":"`+grant.Token+`"}`,
		session, csrf, "system:admin", "")
	if status != http.StatusUnauthorized {
		t.Fatalf("令牌复用应 401，实际 %d body=%s", status, raw)
	}
	if len(ledger.executes) != 1 {
		t.Fatalf("令牌复用不得重复执行，实际 executes=%v", ledger.executes)
	}
}

// TestLedgerActionOpMismatch op 与 action_id 后缀不符 → 400 E_INVALID，不透传执行出口。
func TestLedgerActionOpMismatch(t *testing.T) {
	ledger := &ledgerTestRunner{result: privilege.LedgerResult{Outcome: privilege.LedgerOutcomeNotFound}}
	ts, session, csrf := newLedgerServer(t, ledger, nil)

	status, raw := postLedger(t, ts, "firewall",
		`{"action_id":"ledger-rollback-query","op":"execute"}`, session, csrf, "system:admin", "")
	if status != http.StatusBadRequest || !strings.Contains(string(raw), pluginapi.E_INVALID) {
		t.Fatalf("op 不匹配应 400 E_INVALID，实际 %d body=%s", status, raw)
	}
	if len(ledger.queries) != 0 || len(ledger.executes) != 0 {
		t.Fatalf("op 不匹配不得触达账本，实际 queries=%v executes=%v", ledger.queries, ledger.executes)
	}
}
