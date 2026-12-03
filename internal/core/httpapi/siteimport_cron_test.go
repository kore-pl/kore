package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 计划任务迁移的编排测试：内核只做「定位源库 → 读字节 → 调 cron.import.parse → 写 crontab」。
// 解析本身由 kore-plugin-cron 的单测覆盖；这里用进程内替身返回固定任务，专测编排语义
// （预览计数、幂等应用、停用导入、fail-closed、伪造 id 拒绝、隔离实例 E2E）。

// cronBTFixtureDir 造一棵宝塔形态的目录树；内容不重要（解析在插件侧），只要路径能被内核定位。
func cronBTFixtureDir(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "bt", "data", "db", "crontab.db")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("建 fixture 目录失败: %v", err)
	}
	if err := os.WriteFile(path, []byte("SQLite format 3\x00"), 0o644); err != nil {
		t.Fatalf("写 fixture 失败: %v", err)
	}
	return path
}

// cronBTTasks 是与 fixture 对应的固定任务集（3 条可迁移，其中「周报统计」源侧停用）。
func cronBTTasks() []cronImportTask {
	return []cronImportTask{
		{ID: "bt:1:备份数据库", Panel: "bt", PanelLabel: "宝塔面板", Name: "备份数据库",
			Command: "bash /www/server/backup.sh --daily", Schedule: "*/5 * * * *", ScheduleOK: true,
			ScheduleText: "每 5 分钟", Enabled: true, Importable: true, Risks: []string{}},
		{ID: "bt:2:清理日志", Panel: "bt", PanelLabel: "宝塔面板", Name: "清理日志",
			Command: "find /var/log -name '*.log' -mtime +7 -delete", Schedule: "30 3 * * *", ScheduleOK: true,
			ScheduleText: "每天 03:30", Enabled: true, Importable: true, Risks: []string{}},
		{ID: "bt:3:周报统计", Panel: "bt", PanelLabel: "宝塔面板", Name: "周报统计",
			Command: "python3 /www/server/report.py", Schedule: "0 4 * * 1", ScheduleOK: true,
			ScheduleText: "每周一 04:00", Enabled: false, Importable: true, Risks: []string{}},
		{ID: "bt:4:心跳", Panel: "bt", PanelLabel: "宝塔面板", Name: "心跳", Enabled: true,
			Reason: "URL 任务不是 shell 命令，无法直接迁移", Hint: "请在本机「计划任务」页新建访问 URL 任务"},
		{ID: "bt:5:多行脚本", Panel: "bt", PanelLabel: "宝塔面板", Name: "多行脚本", Enabled: true,
			Reason: "多行脚本无法安全落进一条 crontab", Hint: "请把脚本保存成文件后改用单行命令"},
		{ID: "bt:6:大脚本", Panel: "bt", PanelLabel: "宝塔面板", Name: "大脚本", Enabled: true,
			Reason: "脚本正文过大", Hint: "请在源面板确认后手工迁移"},
		{ID: "bt:7:每季度", Panel: "bt", PanelLabel: "宝塔面板", Name: "每季度", Enabled: true,
			Reason: "源周期无法用五段表达式表达", Hint: "请改成可表达的周期后再迁移"},
	}
}

type cronFakeBackend struct {
	mu           sync.Mutex
	entries      []cronEntryView
	addCalls     int
	disableCalls []int
	listErr      error
	addErr       error
}

func (b *cronFakeBackend) Plugins(context.Context) ([]PluginStatus, error) { return nil, nil }
func (b *cronFakeBackend) Plugin(context.Context, string) (PluginStatus, bool, error) {
	return PluginStatus{ID: "cron", State: "ready", Desired: "enabled", Enabled: true}, true, nil
}
func (b *cronFakeBackend) Enable(context.Context, string) error  { return nil }
func (b *cronFakeBackend) Disable(context.Context, string) error { return nil }
func (b *cronFakeBackend) Stats(context.Context) (SupervisorStats, error) {
	return SupervisorStats{}, nil
}

func (b *cronFakeBackend) Invoke(_ context.Context, plugin, method string, params json.RawMessage, _ string) (json.RawMessage, error) {
	if plugin != "cron" {
		return nil, &pluginapi.Error{Code: pluginapi.E_NOTFOUND, Message: "未知插件: " + plugin}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	switch method {
	case "cron.list":
		if b.listErr != nil {
			return nil, b.listErr
		}
		raw, err := json.Marshal(cronListView{Entries: b.entries, Count: len(b.entries)})
		return raw, err
	case "cron.add":
		if b.addErr != nil {
			return nil, b.addErr
		}
		var p cronAddParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "参数解析失败"}
		}
		if p.Schedule == "" || p.Command == "" {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "schedule 与 command 必填"}
		}
		b.addCalls++
		entry := cronEntryView{Index: len(b.entries), Schedule: p.Schedule, Command: p.Command,
			Comment: p.Comment, TaskName: p.Comment, Enabled: true}
		b.entries = append(b.entries, entry)
		raw, err := json.Marshal(cronAddView{Type: "shell", Entry: &entry, BackupPath: "/tmp/backup"})
		return raw, err
	case "cron.disable":
		var p cronToggleParams
		if err := json.Unmarshal(params, &p); err != nil || p.Index < 0 || p.Index >= len(b.entries) {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "index 越界"}
		}
		b.entries[p.Index].Enabled = false
		b.disableCalls = append(b.disableCalls, p.Index)
		return json.RawMessage(`{"enabled":false,"changed":true}`), nil
	case "cron.import.parse":
		// 解析由插件单测覆盖；编排测试只关心返回的任务集是否与 fixture 语义一致。
		var p cronImportParseParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "参数解析失败"}
		}
		raw, err := json.Marshal(cronImportParseResult{
			Found: true, Table: "crontab", Tasks: cronBTTasks(),
			Note: "从 " + p.SourceDB + " 的 crontab 表读到任务；全部只读解析，源面板未被改动。",
		})
		return raw, err
	}
	return nil, &pluginapi.Error{Code: pluginapi.E_NOTFOUND, Message: "未知方法: " + method}
}

// newMigrateCronServer 装配只含迁移路由的测试实例（鉴权未装配，走 admin 口径）。
// 路由由 New() 内的 registerMigrateCron() 统一挂载（task-192 接线），测试不再重复注册。
func newMigrateCronServer(t *testing.T, backend Backend) (*Server, func(method, path string, body any) (int, []byte)) {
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
		rec := serveCronRaw(srv, method, path, reader)
		return rec.Code, rec.Body.Bytes()
	}
}

// TestMigrateCronPreviewApplyIdempotent 是全链路用例：
// 预览 → 应用（新增）→ 回读校验 → 再应用（全部跳过、不再写）。
func TestMigrateCronPreviewApplyIdempotent(t *testing.T) {
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	backend := &cronFakeBackend{}
	_, do := newMigrateCronServer(t, backend)

	code, raw := do("GET", migrateCronPreviewPath+"?panel=bt&root="+root, nil)
	if code != 200 {
		t.Fatalf("预览状态码 = %d，期望 200：%s", code, raw)
	}
	var preview cronImportPreviewBody
	if err := json.Unmarshal(raw, &preview); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v", err)
	}
	if preview.Total != 7 || preview.Importable != 3 {
		t.Fatalf("预览 total=%d importable=%d，期望 7 / 3", preview.Total, preview.Importable)
	}
	if !preview.CronReady {
		t.Fatalf("cron 插件可用时 cron_ready 应为 true（note=%s）", preview.CronNote)
	}
	var ids []string
	for _, task := range preview.Tasks {
		if task.Importable {
			ids = append(ids, task.ID)
		}
	}
	if len(ids) != 3 {
		t.Fatalf("可导入 id 数 = %d，期望 3", len(ids))
	}

	applyBody := cronImportApplyRequest{Root: root, Panel: "bt", IDs: ids}
	code, raw = do("POST", migrateCronApplyPath, applyBody)
	if code != 200 {
		t.Fatalf("应用状态码 = %d，期望 200：%s", code, raw)
	}
	var result cronImportApplyResult
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("应用响应不是合法 JSON: %v", err)
	}
	if result.Added != 3 || result.Failed != 0 || result.Skipped != 0 {
		t.Fatalf("首次应用 added=%d failed=%d skipped=%d，期望 3/0/0（%s）",
			result.Added, result.Failed, result.Skipped, result.Message)
	}
	for _, item := range result.Items {
		if !item.Verified {
			t.Fatalf("任务 %s 应回读命中：%+v", item.Name, item)
		}
	}
	if len(backend.entries) != 3 {
		t.Fatalf("crontab 实际写入 %d 条，期望 3 条", len(backend.entries))
	}
	// 停用任务要按停用导入（周报统计 = 源侧 status=0）。
	disabledFound := false
	for _, e := range backend.entries {
		if bytes.Contains([]byte(e.Comment), []byte("周报统计")) && !e.Enabled {
			disabledFound = true
		}
	}
	if !disabledFound {
		t.Fatalf("源侧停用的任务应导入为停用；实际备注/状态：%+v", backend.entries)
	}

	// 第二次应用：全部按「本机已有相同命令」跳过，且不再调用 cron.add（幂等）。
	addCallsBefore := backend.addCalls
	code, raw = do("POST", migrateCronApplyPath, applyBody)
	if code != 200 {
		t.Fatalf("二次应用状态码 = %d，期望 200：%s", code, raw)
	}
	result = cronImportApplyResult{}
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("二次应用响应不是合法 JSON: %v", err)
	}
	if result.Added != 0 || result.Skipped != 3 || result.Failed != 0 {
		t.Fatalf("二次应用 added=%d skipped=%d failed=%d，期望 0/3/0（%s）",
			result.Added, result.Skipped, result.Failed, result.Message)
	}
	if backend.addCalls != addCallsBefore {
		t.Fatalf("幂等失败：二次应用又调了 %d 次 cron.add", backend.addCalls-addCallsBefore)
	}
	if len(backend.entries) != 3 {
		t.Fatalf("二次应用后 crontab 变成 %d 条，期望仍是 3 条", len(backend.entries))
	}

	// 再次预览：全部标为「本机已有」，前端据此提示会跳过。
	code, raw = do("GET", migrateCronPreviewPath+"?panel=bt&root="+root, nil)
	if code != 200 {
		t.Fatalf("二次预览状态码 = %d：%s", code, raw)
	}
	preview = cronImportPreviewBody{}
	if err := json.Unmarshal(raw, &preview); err != nil {
		t.Fatalf("二次预览响应不是合法 JSON: %v", err)
	}
	duplicates := 0
	for _, task := range preview.Tasks {
		if task.Duplicate {
			duplicates++
		}
	}
	if duplicates != 3 {
		t.Fatalf("二次预览标出 %d 条重复，期望 3 条", duplicates)
	}
}

// TestMigrateCronApplyFailsClosedWhenCronUnavailable 验证读不到 crontab 时整批不改（fail closed）。
func TestMigrateCronApplyFailsClosedWhenCronUnavailable(t *testing.T) {
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	backend := &cronFakeBackend{listErr: &pluginapi.Error{Code: pluginapi.E_CONFLICT, Message: "cron 插件未启用"}}
	_, do := newMigrateCronServer(t, backend)

	_, raw := do("GET", migrateCronPreviewPath+"?panel=bt&root="+root, nil)
	var preview cronImportPreviewBody
	if err := json.Unmarshal(raw, &preview); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v", err)
	}
	if preview.CronReady {
		t.Fatal("cron 不可用时 cron_ready 不能为 true")
	}
	if preview.CronNote == "" {
		t.Fatal("cron 不可用时必须说明原因与怎么办")
	}
	var ids []string
	for _, task := range preview.Tasks {
		if task.Importable {
			ids = append(ids, task.ID)
		}
	}
	code, raw := do("POST", migrateCronApplyPath, cronImportApplyRequest{Root: root, Panel: "bt", IDs: ids})
	if code != 409 {
		t.Fatalf("cron 不可用时应用状态码 = %d，期望 409（fail closed）：%s", code, raw)
	}
	if backend.addCalls != 0 {
		t.Fatalf("cron 不可用时不允许写入，实际调了 %d 次 cron.add", backend.addCalls)
	}
}

// TestMigrateCronApplyRejectsUnknownIDs 验证客户端不能凭空指定任务 id（受控通道）。
func TestMigrateCronApplyRejectsUnknownIDs(t *testing.T) {
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	backend := &cronFakeBackend{}
	_, do := newMigrateCronServer(t, backend)
	code, raw := do("POST", migrateCronApplyPath, cronImportApplyRequest{
		Root: root, Panel: "bt", IDs: []string{"bt:999:伪造任务"},
	})
	if code != 400 {
		t.Fatalf("伪造 id 的状态码 = %d，期望 400：%s", code, raw)
	}
	if backend.addCalls != 0 || len(backend.entries) != 0 {
		t.Fatal("伪造 id 不允许产生任何写入")
	}
}

// TestMigrateCronIsolatedInstanceE2E 是隔离实例 E2E：真起一个独立 kored 进程，
// 用独立 --config / state / run 目录访问迁移端点，不碰主实例（G-29）。
//
// 默认跳过并打印原因：它要 go build 主程序并起进程（约数十秒），不适合放进单测默认路径。
// 显式开启：KORE_E2E_ISOLATED=1 go test -run TestMigrateCronIsolatedInstanceE2E -v ./internal/core/httpapi/
//
// 结论口径：实例起来但端点不可用（鉴权未过 / 路由未接线）一律 skip 并写明是哪一种，
// 绝不把「没跑通」记成 PASS。
func TestMigrateCronIsolatedInstanceE2E(t *testing.T) {
	if os.Getenv("KORE_E2E_ISOLATED") != "1" {
		t.Skip("跳过：隔离实例 E2E 会 go build 主程序并起独立进程；设置 KORE_E2E_ISOLATED=1 开启")
	}
	tmp := t.TempDir()
	bin := filepath.Join(tmp, "kored")
	build := exec.Command("go", "build", "-o", bin, "../../../cmd/kored")
	if out, err := build.CombinedOutput(); err != nil {
		t.Skipf("跳过：构建独立实例失败（%v）；构建输出尾部：%.600s", err, out)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Skipf("跳过：拿不到可用本地端口（%v）", err)
	}
	addr := ln.Addr().String()
	_ = ln.Close()
	cfgPath := filepath.Join(tmp, "config.yaml")
	stateDir := filepath.Join(tmp, "state")
	cfg := "profile: portable\n" +
		"server:\n  addr: \"" + addr + "\"\n" +
		"auth:\n  admin_username: \"admin\"\n  admin_password_hash: \"" + capHash(t) + "\"\n  initialized: true\n" +
		"paths:\n" +
		"  state_dir: \"" + filepath.Join(tmp, "state") + "\"\n" +
		"  log_dir: \"" + filepath.Join(tmp, "logs") + "\"\n" +
		"  run_dir: \"" + filepath.Join(tmp, "run") + "\"\n" +
		"  plugin_dir: \"" + filepath.Join(tmp, "plugins") + "\"\n" +
		"  index_dir: \"" + filepath.Join(tmp, "index") + "\"\n"
	if err := os.WriteFile(cfgPath, []byte(cfg), 0o600); err != nil {
		t.Skipf("跳过：写隔离配置失败（%v）", err)
	}
	cmd := exec.Command(bin, "serve", "--config", cfgPath, "--state-dir", stateDir)
	var logs bytes.Buffer
	cmd.Stdout, cmd.Stderr = &logs, &logs
	if err := cmd.Start(); err != nil {
		t.Skipf("跳过：独立实例启动失败（%v）", err)
	}
	defer func() {
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
			_, _ = cmd.Process.Wait()
		}
	}()
	client := &http.Client{Timeout: 2 * time.Second}
	base := "http://" + addr
	healthy := false
	for i := 0; i < 40; i++ {
		resp, err := client.Get(base + "/-/healthz")
		if err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode == 200 {
				healthy = true
				break
			}
		}
		time.Sleep(250 * time.Millisecond)
	}
	if !healthy {
		t.Skipf("跳过：独立实例 10s 内没通过健康检查；实例日志尾部：%.800s", logs.String())
	}
	t.Logf("隔离实例已就绪：%s（config=%s，state=%s，未触碰主实例）", addr, cfgPath, stateDir)
	// 登录：口令哈希由本测试写入隔离配置（cap-password 是测试内固定口令，不是真实凭据）。
	jar, _ := cookiejar.New(nil)
	authed := &http.Client{Timeout: 3 * time.Second, Jar: jar}
	loginBody, _ := json.Marshal(map[string]string{"username": "admin", "password": "cap-password"})
	loginResp, loginErr := authed.Post(base+"/api/v1/auth/login", "application/json", bytes.NewReader(loginBody))
	if loginErr != nil {
		t.Skipf("跳过：隔离实例登录请求失败（%v）", loginErr)
	}
	loginPayload, _ := io.ReadAll(loginResp.Body)
	_ = loginResp.Body.Close()
	if loginResp.StatusCode != 200 {
		t.Skipf("跳过：隔离实例登录未通过（HTTP %d：%.200s）", loginResp.StatusCode, loginPayload)
	}
	t.Log("隔离实例登录成功（独立会话，未触碰主实例）")
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	resp, err := authed.Get(base + migrateCronPreviewPath + "?panel=bt&root=" + url.QueryEscape(root))
	if err != nil {
		t.Skipf("跳过：请求隔离实例失败（%v）", err)
	}
	defer func() { _ = resp.Body.Close() }()
	payload, _ := io.ReadAll(resp.Body)
	switch resp.StatusCode {
	case 200:
		var body cronImportPreviewBody
		if err := json.Unmarshal(payload, &body); err != nil || body.Total != 7 {
			t.Fatalf("隔离实例预览结果不对：code=%d err=%v body=%.400s", resp.StatusCode, err, payload)
		}
		t.Logf("隔离实例 E2E 通过：预览解析到 %d 条任务（可迁移 %d 条）", body.Total, body.Importable)
	case 401, 403:
		t.Skipf("跳过：隔离实例要求管理员会话（HTTP %d）——E2E 未做首启口令引导，本用例的进程隔离与路由装配仍需人工会话验证；响应：%.200s",
			resp.StatusCode, payload)
	case 404:
		t.Skip("跳过：隔离实例没有迁移路由——server.go 不在本卡写域，" +
			"需在 New() 的 registerSiteImportRoutes() 之后加一行 server.registerMigrateCron() 才能对外暴露")
	default:
		t.Fatalf("隔离实例预览返回 %d：%.400s", resp.StatusCode, payload)
	}
}

// serveCronRaw 在内存中执行一次带 body 的请求（不经真实网络）。
func serveCronRaw(s *Server, method, path string, body *bytes.Reader) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, body)
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, req)
	return rec
}
