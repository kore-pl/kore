package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// migRewriteFakeBackend 是 site 插件的进程内替身：只实现本页签用到的方法。
type migRewriteFakeBackend struct {
	mu       sync.Mutex
	sites    map[string]migrateRewriteTargetSite
	texts    map[string]string
	setCalls int
	getCalls int
	removes  int
	listErr  error
	failSet  map[string]error
	// afterSet 在 set 成功后覆盖一次读取结果，用来模拟「写进去但回读不一致」。
	afterSet map[string]string
}

func newRewriteFakeBackend() *migRewriteFakeBackend {
	return &migRewriteFakeBackend{
		sites: map[string]migrateRewriteTargetSite{},
		texts: map[string]string{}, failSet: map[string]error{}, afterSet: map[string]string{},
	}
}

func (b *migRewriteFakeBackend) Plugins(context.Context) ([]PluginStatus, error) { return nil, nil }
func (b *migRewriteFakeBackend) Plugin(context.Context, string) (PluginStatus, bool, error) {
	return PluginStatus{ID: "site", State: "ready", Desired: "enabled", Enabled: true}, true, nil
}
func (b *migRewriteFakeBackend) Enable(context.Context, string) error  { return nil }
func (b *migRewriteFakeBackend) Disable(context.Context, string) error { return nil }
func (b *migRewriteFakeBackend) Stats(context.Context) (SupervisorStats, error) {
	return SupervisorStats{}, nil
}

func (b *migRewriteFakeBackend) Invoke(_ context.Context, plugin, method string, params json.RawMessage, _ string) (json.RawMessage, error) {
	if plugin != migrateRewritePluginID {
		return nil, &pluginapi.Error{Code: pluginapi.E_NOTFOUND, Message: "未知插件: " + plugin}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	switch method {
	case "site.list":
		if b.listErr != nil {
			return nil, b.listErr
		}
		list := migrateRewriteSiteList{Count: len(b.sites)}
		for _, site := range b.sites {
			list.Sites = append(list.Sites, site)
		}
		raw, err := json.Marshal(list)
		return raw, err
	case "site.rewrite.get":
		var p migrateRewriteDomainParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "参数解析失败"}
		}
		b.getCalls++
		text := b.texts[p.Domain]
		state := migrateRewriteTargetState{
			Domain: p.Domain, Text: text, Lines: countRewriteLines(text),
			Bytes: len(text), Present: text != "", VHostPath: "/etc/nginx/conf.d/kore-site-" + p.Domain + ".conf",
		}
		raw, err := json.Marshal(state)
		return raw, err
	case "site.rewrite.set":
		var p migrateRewriteSetParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "参数解析失败"}
		}
		if err := b.failSet[p.Domain]; err != nil {
			return nil, err
		}
		b.setCalls++
		b.texts[p.Domain] = p.Text
		if override, ok := b.afterSet[p.Domain]; ok {
			delete(b.afterSet, p.Domain)
			b.texts[p.Domain] = override
		}
		out := migrateRewriteSetResult{
			Domain: p.Domain, VHostPath: "/etc/nginx/conf.d/kore-site-" + p.Domain + ".conf",
			Changed: true, Applied: true, TestPassed: true, Reloaded: true, Lines: countRewriteLines(p.Text),
		}
		raw, err := json.Marshal(out)
		return raw, err
	case "site.rewrite.remove":
		var p migrateRewriteDomainParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "参数解析失败"}
		}
		b.removes++
		delete(b.texts, p.Domain)
		return json.RawMessage(`{"removed":true}`), nil
	case "site.import.rewriteParse":
		// 进程内替身：只区分「含 include 的危险规则」与「白名单规则」，
		// 真正的白名单语义由 kore-plugin-site 的单测覆盖。
		var p rewriteParseParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "参数解析失败"}
		}
		out := rewriteParseResult{Files: make([]rewriteParseParsed, 0, len(p.Files))}
		for _, f := range p.Files {
			text := normalizeRewriteNewlines(f.Text)
			item := rewriteParseParsed{
				Path: f.Path, Domain: f.Domain, Text: text,
				Lines: countRewriteLines(text), Bytes: len(text),
				Issues: []migrateRewriteIssue{},
			}
			if strings.Contains(text, "include") {
				item.Issues = []migrateRewriteIssue{{Line: 1, Reason: "第 1 行：拒绝 include"}}
			} else {
				item.Valid = true
			}
			out.Files = append(out.Files, item)
		}
		raw, err := json.Marshal(out)
		return raw, err
	}
	return nil, &pluginapi.Error{Code: pluginapi.E_NOTFOUND, Message: "未知方法: " + method}
}

// newMigrateRewriteServer 装配只含迁移路由的测试实例（鉴权未装配，走 admin 口径）。
func newMigrateRewriteServer(t *testing.T, backend Backend) (*Server, func(method, path string, body any) (int, []byte)) {
	t.Helper()
	srv := New(Options{Version: "0.1.0-test", Backend: backend}, nil)
	return srv, func(method, path string, body any) (int, []byte) {
		var reader *bytes.Reader
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatalf("请求体序列化失败: %v", err)
			}
			reader = bytes.NewReader(raw)
		} else {
			reader = bytes.NewReader(nil)
		}
		req := httptest.NewRequest(method, path, reader)
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec.Code, rec.Body.Bytes()
	}
}

// rewritePreviewFixture 在宝塔目录树基础上补一个目标端不存在的站点。
func rewritePreviewFixture(t *testing.T) string {
	t.Helper()
	root := btRewriteRoot(t)
	writeRewriteFixture(t, filepath.Join(root, "vhost", "rewrite", "missing.kore.test.conf"),
		"location / {\n    try_files $uri $uri/ /index.html;\n}\n")
	return root
}

// TestMigrateRewritePreviewStatuses 覆盖四种状态：可搬 / 覆盖确认 / 站点不存在 / 危险指令。
func TestMigrateRewritePreviewStatuses(t *testing.T) {
	root := rewritePreviewFixture(t)
	backend := newRewriteFakeBackend()
	backend.sites["demo.kore.test"] = migrateRewriteTargetSite{Domain: "demo.kore.test", Exists: true,
		VHostPath: "/etc/nginx/conf.d/kore-site-demo.kore.test.conf"}
	backend.sites["php.kore.test"] = migrateRewriteTargetSite{Domain: "php.kore.test", Exists: true,
		VHostPath: "/etc/nginx/conf.d/kore-site-php.kore.test.conf"}
	backend.texts["php.kore.test"] = "location = /a/ {\n    return 301 /b/;\n}"
	_, do := newMigrateRewriteServer(t, backend)

	code, raw := do("GET", migrateRewritePreviewPath+"?panel=bt&root="+root, nil)
	if code != 200 {
		t.Fatalf("预览状态码 = %d：%s", code, raw)
	}
	var body rewriteImportPreviewBody
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v", err)
	}
	if !body.PluginReady {
		t.Fatalf("site 插件可用时 plugin_ready 应为 true（%s）", body.PluginNote)
	}
	status := map[string]string{}
	for _, site := range body.Sites {
		status[site.Domain] = site.Status
	}
	want := map[string]string{
		"demo.kore.test":    "can",
		"php.kore.test":     "overwrite",
		"missing.kore.test": "site_missing",
		"broken.kore.test":  "danger",
		"empty.kore.test":   "empty",
	}
	for domain, wantStatus := range want {
		if status[domain] != wantStatus {
			t.Fatalf("%s 状态 = %q，期望 %q（全部：%+v）", domain, status[domain], wantStatus, status)
		}
	}
	if body.Importable != 2 || body.OverwriteCount != 1 || body.SiteMissing != 1 || body.DangerCount != 1 {
		t.Fatalf("汇总计数不符合预期: importable=%d overwrite=%d missing=%d danger=%d",
			body.Importable, body.OverwriteCount, body.SiteMissing, body.DangerCount)
	}
}

// TestMigrateRewriteApplyOverwriteGateAndReadback 覆盖覆盖确认门、写入与回读、幂等。
func TestMigrateRewriteApplyOverwriteGateAndReadback(t *testing.T) {
	root := rewritePreviewFixture(t)
	backend := newRewriteFakeBackend()
	for _, domain := range []string{"demo.kore.test", "php.kore.test"} {
		backend.sites[domain] = migrateRewriteTargetSite{Domain: domain, Exists: true}
	}
	backend.texts["php.kore.test"] = "location = /a/ {\n    return 301 /b/;\n}"
	_, do := newMigrateRewriteServer(t, backend)

	domains := []string{"demo.kore.test", "php.kore.test"}
	code, raw := do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: domains})
	if code != http.StatusConflict {
		t.Fatalf("未确认覆盖时状态码 = %d，期望 409：%s", code, raw)
	}
	if backend.setCalls != 0 {
		t.Fatalf("未确认覆盖时不允许写入，实际调了 %d 次 set", backend.setCalls)
	}

	code, raw = do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: domains, Overwrite: true})
	if code != 200 {
		t.Fatalf("应用状态码 = %d，期望 200：%s", code, raw)
	}
	var result migrateRewriteApplyResult
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("应用响应不是合法 JSON: %v", err)
	}
	if !result.Applied || result.Succeeded != 2 || result.Overwritten != 1 || result.Failed != 0 {
		t.Fatalf("应用结果不符合预期: %+v", result)
	}
	for _, item := range result.Items {
		if !item.Verified {
			t.Fatalf("%s 应回读命中：%+v", item.Domain, item)
		}
	}
	if got := normalizeRewriteText(backend.texts["demo.kore.test"]); got == "" {
		t.Fatal("demo 站点的规则没有写入")
	}
	if backend.setCalls != 2 {
		t.Fatalf("set 调用次数 = %d，期望 2", backend.setCalls)
	}

	// 再应用一次：规则已一致 → 全部跳过，不再写。
	code, raw = do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: domains, Overwrite: true})
	if code != 200 {
		t.Fatalf("二次应用状态码 = %d：%s", code, raw)
	}
	result = migrateRewriteApplyResult{}
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("二次应用响应不是合法 JSON: %v", err)
	}
	if result.UpToDate != 2 || result.Succeeded != 0 || backend.setCalls != 2 {
		t.Fatalf("幂等失败：up_to_date=%d succeeded=%d setCalls=%d", result.UpToDate, result.Succeeded, backend.setCalls)
	}
}

// TestMigrateRewriteRollbackOnReadbackMismatch 覆盖「回读不一致 → 回滚原规则」两条分支。
func TestMigrateRewriteRollbackOnReadbackMismatch(t *testing.T) {
	root := rewritePreviewFixture(t)

	t.Run("原规则为空", func(t *testing.T) {
		backend := newRewriteFakeBackend()
		backend.sites["demo.kore.test"] = migrateRewriteTargetSite{Domain: "demo.kore.test", Exists: true}
		backend.afterSet["demo.kore.test"] = "location / {\n    try_files $uri =404;\n}"
		_, do := newMigrateRewriteServer(t, backend)
		code, raw := do("POST", migrateRewriteApplyPath,
			migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: []string{"demo.kore.test"}})
		if code != 200 {
			t.Fatalf("状态码 = %d，期望 200（逐站点失败仍返回结果）：%s", code, raw)
		}
		var result migrateRewriteApplyResult
		if err := json.Unmarshal(raw, &result); err != nil {
			t.Fatalf("响应不是合法 JSON: %v", err)
		}
		if result.Applied || result.RolledBack != 1 || result.Failed != 0 {
			t.Fatalf("回滚结果不符合预期: %+v", result)
		}
		if item := result.Items[0]; !item.RolledBack || item.Verified {
			t.Fatalf("回滚项字段不符合预期: %+v", item)
		}
		if backend.texts["demo.kore.test"] != "" || backend.removes != 1 {
			t.Fatalf("原规则为空应走 remove 回滚，texts=%q removes=%d", backend.texts["demo.kore.test"], backend.removes)
		}
	})

	t.Run("原规则非空", func(t *testing.T) {
		original := "location = /a/ {\n    return 301 /b/;\n}"
		backend := newRewriteFakeBackend()
		backend.sites["php.kore.test"] = migrateRewriteTargetSite{Domain: "php.kore.test", Exists: true}
		backend.texts["php.kore.test"] = original
		backend.afterSet["php.kore.test"] = "location /corrupted/ {\n    return 500;\n}"
		_, do := newMigrateRewriteServer(t, backend)
		code, raw := do("POST", migrateRewriteApplyPath,
			migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: []string{"php.kore.test"}, Overwrite: true})
		if code != 200 {
			t.Fatalf("状态码 = %d，期望 200：%s", code, raw)
		}
		var result migrateRewriteApplyResult
		if err := json.Unmarshal(raw, &result); err != nil {
			t.Fatalf("响应不是合法 JSON: %v", err)
		}
		if result.RolledBack != 1 || result.Applied {
			t.Fatalf("回滚结果不符合预期: %+v", result)
		}
		if normalizeRewriteText(backend.texts["php.kore.test"]) != normalizeRewriteText(original) {
			t.Fatalf("回滚未恢复原规则：%q", backend.texts["php.kore.test"])
		}
	})
}

// TestMigrateRewriteFailsClosedWhenPluginUnavailable 验证读不到 site 插件时整批不改。
func TestMigrateRewriteFailsClosedWhenPluginUnavailable(t *testing.T) {
	root := rewritePreviewFixture(t)
	backend := newRewriteFakeBackend()
	backend.listErr = &pluginapi.Error{Code: pluginapi.E_CONFLICT, Message: "site 插件未启用"}
	_, do := newMigrateRewriteServer(t, backend)

	code, raw := do("GET", migrateRewritePreviewPath+"?panel=bt&root="+root, nil)
	if code != 200 {
		t.Fatalf("预览状态码 = %d：%s", code, raw)
	}
	var body rewriteImportPreviewBody
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v", err)
	}
	if body.PluginReady || body.PluginNote == "" {
		t.Fatalf("插件不可用时必须标 plugin_ready=false 并给原因: %+v", body)
	}
	if body.Importable != 0 {
		t.Fatalf("插件不可用时不应有可迁移站点: %d", body.Importable)
	}
	code, raw = do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: []string{"demo.kore.test"}})
	if code != http.StatusConflict {
		t.Fatalf("插件不可用时状态码 = %d，期望 409（fail closed）：%s", code, raw)
	}
	if backend.setCalls != 0 {
		t.Fatalf("插件不可用时不允许写入，实际 set=%d", backend.setCalls)
	}
}

// TestMigrateRewriteRejectsUnknownAndDangerousDomains 验证客户端不能凭空指定域名、危险规则不写。
func TestMigrateRewriteRejectsUnknownAndDangerousDomains(t *testing.T) {
	root := rewritePreviewFixture(t)
	backend := newRewriteFakeBackend()
	backend.sites["demo.kore.test"] = migrateRewriteTargetSite{Domain: "demo.kore.test", Exists: true}
	_, do := newMigrateRewriteServer(t, backend)

	code, raw := do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: []string{"forged.kore.test"}})
	if code != http.StatusBadRequest {
		t.Fatalf("伪造域名状态码 = %d，期望 400：%s", code, raw)
	}
	if !strings.Contains(string(raw), "不在本次源目录扫描结果") {
		t.Fatalf("伪造域名应说明原因：%s", raw)
	}
	if backend.setCalls != 0 {
		t.Fatal("伪造域名不允许产生写入")
	}

	code, raw = do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: root, Panel: "bt", Domains: []string{"broken.kore.test"}})
	if code != http.StatusBadRequest {
		t.Fatalf("危险规则状态码 = %d，期望 400：%s", code, raw)
	}
	if backend.setCalls != 0 {
		t.Fatal("危险规则不允许产生写入")
	}
}
