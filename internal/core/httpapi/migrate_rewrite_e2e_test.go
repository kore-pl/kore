package httpapi

// 伪静态迁移的隔离真 nginx 端到端（task-194）：
//
//	真 site 插件进程（兄弟仓构建）→ site.create 建站 → 迁移预览 → 迁移 apply
//	→ curl 断言 301 / rewrite 命中真实文件 → 再 apply 幂等（up_to_date）
//
// 隔离口径：nginx:alpine 容器 + 临时 conf.d/站点根（宿主目录按原路径挂进容器），
// 端口由内核临时分配，不碰宿主真实 nginx，也不碰主实例（G-29）。
// 依赖不可用时一律 skip 并打印具体原因，绝不把「没跑通」记成 PASS。
//
// 显式开启：KORE_E2E_NGINX=1 go test -count=1 -run TestMigrateRewriteNginxE2E -v ./internal/core/httpapi/

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// rpcBackend 把 Backend.Invoke 直接转发给真 site 插件进程（UDS + kore.plugin.v1 帧）。
// 只实现本 E2E 用得到的方法；插件生命周期方法给固定值，测试不经过 supervisor。
type rpcBackend struct {
	mu   sync.Mutex
	conn net.Conn
	seq  int
}

func (b *rpcBackend) Plugins(context.Context) ([]PluginStatus, error) { return nil, nil }
func (b *rpcBackend) Plugin(context.Context, string) (PluginStatus, bool, error) {
	return PluginStatus{ID: "site", State: "ready", Desired: "enabled", Enabled: true}, true, nil
}
func (b *rpcBackend) Enable(context.Context, string) error  { return nil }
func (b *rpcBackend) Disable(context.Context, string) error { return nil }
func (b *rpcBackend) Stats(context.Context) (SupervisorStats, error) {
	return SupervisorStats{}, nil
}

func (b *rpcBackend) Invoke(_ context.Context, plugin, method string, params json.RawMessage, reqID string) (json.RawMessage, error) {
	if plugin != migrateRewritePluginID {
		return nil, &pluginapi.Error{Code: pluginapi.E_NOTFOUND, Message: "E2E 只代理 site 插件"}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.seq++
	request := &pluginapi.Request{
		Type: pluginapi.TypeRequest, ID: fmt.Sprintf("e2e-%d", b.seq), ReqID: reqID,
		Method: method, Params: params, TimeoutMS: 30000,
	}
	if err := pluginapi.WriteJSON(b.conn, request); err != nil {
		return nil, fmt.Errorf("写插件请求失败：%w", err)
	}
	payload, err := pluginapi.ReadFrame(b.conn, pluginapi.MaxFrameSize)
	if err != nil {
		return nil, fmt.Errorf("读插件响应失败：%w", err)
	}
	frame, err := pluginapi.DecodeFrame(payload)
	if err != nil {
		return nil, fmt.Errorf("解码插件响应失败：%w", err)
	}
	response, ok := frame.(*pluginapi.Response)
	if !ok {
		return nil, fmt.Errorf("插件响应帧类型异常：%T", frame)
	}
	if response.Error != nil {
		return nil, response.Error
	}
	return response.Result, nil
}

// TestMigrateRewriteNginxE2E 用真 nginx 验证「预览 → 迁移 → 规则生效 → 幂等」全链路。
func TestMigrateRewriteNginxE2E(t *testing.T) {
	if os.Getenv("KORE_E2E_NGINX") != "1" {
		t.Skip("跳过：隔离真 nginx E2E 需要 docker 与兄弟仓 site 插件；设置 KORE_E2E_NGINX=1 开启")
	}
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skipf("跳过：本机没有 docker（%v）", err)
	}
	if out, err := exec.Command("docker", "info").CombinedOutput(); err != nil {
		t.Skipf("跳过：docker daemon 不可用（%v）；输出尾部：%.400s", err, out)
	}
	if out, err := exec.Command("docker", "image", "inspect", "nginx:alpine").CombinedOutput(); err != nil {
		t.Skipf("跳过：本机没有 nginx:alpine 镜像且不自动联网拉取；可先 docker pull nginx:alpine。输出：%.400s", out)
	}

	repo := locateSitePluginRepo(t)
	work := t.TempDir()
	pluginBin := filepath.Join(work, "kore-plugin-site")
	build := exec.Command("go", "build", "-o", pluginBin, ".")
	build.Dir = repo
	build.Env = append(filteredEnv("KORE_"), "GOWORK=off")
	if out, err := build.CombinedOutput(); err != nil {
		t.Skipf("跳过：兄弟仓 site 插件构建失败（%v）；输出尾部：%.600s", err, out)
	}

	const domain = "mig-rw-e2e.kore.test"
	confDir := filepath.Join(work, "conf.d")
	wwwDir := filepath.Join(work, "www")
	siteRoot := filepath.Join(wwwDir, domain)
	stateDir := filepath.Join(work, "state")
	for _, dir := range []string{confDir, siteRoot, filepath.Join(siteRoot, "articles"), stateDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("建目录 %s: %v", dir, err)
		}
	}
	if err := os.Chmod(work, 0o755); err != nil {
		t.Fatalf("放开工作区权限: %v", err)
	}
	if err := os.WriteFile(filepath.Join(siteRoot, "index.html"), []byte("mig-rewrite-e2e-home\n"), 0o644); err != nil {
		t.Fatalf("写首页: %v", err)
	}
	if err := os.WriteFile(filepath.Join(siteRoot, "articles", "x.html"), []byte("mig-rewrite-e2e-article\n"), 0o644); err != nil {
		t.Fatalf("写文章页: %v", err)
	}

	port := freeTCPPort(t)
	container := fmt.Sprintf("kore-mig-rewrite-e2e-%d", os.Getpid())
	_ = exec.Command("docker", "rm", "-f", container).Run()
	args := []string{
		"run", "-d", "--name", container,
		"-p", fmt.Sprintf("127.0.0.1:%d:80", port),
		"-v", confDir + ":/etc/nginx/conf.d:ro",
		"-v", wwwDir + ":" + wwwDir + ":ro",
		"nginx:alpine",
	}
	if out, err := exec.Command("docker", args...).CombinedOutput(); err != nil {
		t.Fatalf("docker run 失败: %v %s", err, out)
	}
	t.Cleanup(func() { _ = exec.Command("docker", "rm", "-f", container).Run() })
	waitContainerNginx(t, container)

	proc := startSitePlugin(t, pluginBin, stateDir, map[string]string{
		"KORE_SITE_CONF_DIR":    confDir,
		"KORE_NGINX_TEST_CMD":   "docker exec " + container + " nginx -t",
		"KORE_NGINX_RELOAD_CMD": "docker exec " + container + " nginx -s reload",
		"KORE_NGINX_DUMP_CMD":   "docker exec " + container + " nginx -T",
	})
	defer proc.stop(t)
	backend := &rpcBackend{conn: proc.conn}

	// 目标站点由真 site 插件创建（listen 80；宿主端口映射到容器 80）。
	createParams, _ := json.Marshal(map[string]any{"domain": domain, "root": siteRoot, "port": 80})
	if _, err := backend.Invoke(context.Background(), "site", "site.create", createParams, "e2e-create"); err != nil {
		t.Fatalf("site.create 失败: %v", err)
	}
	waitHTTP(t, port, domain, "/", func(code int, body string) bool {
		return code == http.StatusOK && strings.Contains(body, "mig-rewrite-e2e-home")
	})
	t.Logf("基线: curl -H Host:%s http://127.0.0.1:%d/ -> 200", domain, port)

	// 源面板目录：宝塔形态 vhost/rewrite/<domain>.conf。
	panelRoot := filepath.Join(work, "panel")
	srcDir := filepath.Join(panelRoot, "vhost", "rewrite")
	if err := os.MkdirAll(srcDir, 0o755); err != nil {
		t.Fatalf("建源目录: %v", err)
	}
	srcRules := "location = /old-path/ {\n    return 301 /new-path/;\n}\n" +
		"location /news/ {\n    rewrite ^/news/(.*)$ /articles/$1.html last;\n}\n"
	if err := os.WriteFile(filepath.Join(srcDir, domain+".conf"), []byte(srcRules), 0o644); err != nil {
		t.Fatalf("写源规则: %v", err)
	}

	srv := New(Options{Version: "0.1.0-e2e", Backend: backend}, nil)
	do := func(method, path string, body any) (int, []byte) {
		var reader io.Reader = http.NoBody
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatalf("序列化请求: %v", err)
			}
			reader = bytes.NewReader(raw)
		}
		req, err := http.NewRequest(method, path, reader)
		if err != nil {
			t.Fatalf("构造请求: %v", err)
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		return rec.Code, rec.Body.Bytes()
	}

	code, raw := do("GET", migrateRewritePreviewPath+"?panel=bt&root="+panelRoot, nil)
	if code != 200 {
		t.Fatalf("预览状态码 = %d：%s", code, raw)
	}
	var preview rewriteImportPreviewBody
	if err := json.Unmarshal(raw, &preview); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v", err)
	}
	if !preview.PluginReady || preview.Importable != 1 {
		t.Fatalf("预览应识别 1 个可迁移站点且插件可用: %+v", preview)
	}
	if preview.Sites[0].Status != "can" || !preview.Sites[0].TargetExists {
		t.Fatalf("站点状态应为 can 且目标存在: %+v", preview.Sites[0])
	}

	code, raw = do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: panelRoot, Panel: "bt", Domains: []string{domain}})
	if code != 200 {
		t.Fatalf("迁移状态码 = %d：%s", code, raw)
	}
	var result migrateRewriteApplyResult
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("迁移响应不是合法 JSON: %v", err)
	}
	if !result.Applied || result.Succeeded != 1 || result.Failed != 0 {
		t.Fatalf("迁移结果不符合预期: %+v", result)
	}
	if item := result.Items[0]; !item.Verified || item.VHostPath == "" {
		t.Fatalf("迁移项应回读命中并给出落点: %+v", item)
	}

	// 真 nginx 行为断言：精确跳转 301 + 前缀 rewrite 命中真实文件。
	waitHTTP(t, port, domain, "/old-path/", func(code int, body string) bool {
		return code == http.StatusMovedPermanently || code == http.StatusOK
	})
	resp := httpGet(t, port, domain, "/old-path/")
	if resp.status != http.StatusMovedPermanently || !strings.HasSuffix(resp.location, "/new-path/") {
		t.Fatalf("/old-path/ 应为 301 到 /new-path/，实际 code=%d location=%q", resp.status, resp.location)
	}
	waitHTTP(t, port, domain, "/news/x", func(code int, body string) bool {
		return code == http.StatusOK && strings.Contains(body, "mig-rewrite-e2e-article")
	})
	t.Logf("真 nginx 生效: /old-path/ -> 301 %s；/news/x -> 200 article", resp.location)

	// nginx -T 里必须出现迁移写入的内联规则（证明不是「写进文件但没加载」）。
	dump, err := exec.Command("docker", "exec", container, "nginx", "-T").CombinedOutput()
	if err != nil {
		t.Fatalf("容器内 nginx -T 失败: %v %s", err, dump)
	}
	if !strings.Contains(string(dump), "rewrite ^/news/(.*)$ /articles/$1.html last;") {
		t.Fatalf("nginx -T 未包含迁移写入的规则，说明规则没生效")
	}

	// 再迁移一次：规则已一致 → up_to_date，不重复写。
	code, raw = do("POST", migrateRewriteApplyPath,
		migrateRewriteApplyRequest{Root: panelRoot, Panel: "bt", Domains: []string{domain}})
	if code != 200 {
		t.Fatalf("二次迁移状态码 = %d：%s", code, raw)
	}
	result = migrateRewriteApplyResult{}
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("二次迁移响应不是合法 JSON: %v", err)
	}
	if result.UpToDate != 1 || result.Succeeded != 0 {
		t.Fatalf("幂等失败：up_to_date=%d succeeded=%d", result.UpToDate, result.Succeeded)
	}
}

// locateSitePluginRepo 向上找兄弟仓 kore-plugin-site（不在则 skip）。
func locateSitePluginRepo(t *testing.T) string {
	t.Helper()
	candidates := []string{
		filepath.Join("..", "..", "..", "..", "kore-plugin-site"),
		filepath.Join("..", "..", "..", "..", "..", "kore-plugin-site"),
	}
	if wd, err := os.Getwd(); err == nil {
		dir := wd
		for i := 0; i < 8; i++ {
			candidates = append(candidates, filepath.Join(dir, "kore-plugin-site"))
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}
	}
	for _, cand := range candidates {
		mod, err := os.ReadFile(filepath.Join(cand, "go.mod"))
		if err == nil && strings.Contains(string(mod), "module github.com/pengtang1024/kore-plugin-site") {
			abs, _ := filepath.Abs(cand)
			return abs
		}
	}
	t.Skip("跳过：找不到兄弟仓 kore-plugin-site（隔离 E2E 需要真 site 插件进程）")
	return ""
}

// startSitePlugin 在临时 UDS 上拉起真插件并完成 kore.hello 握手。
func startSitePlugin(t *testing.T, binary, stateDir string, extraEnv map[string]string) *pluginProc {
	t.Helper()
	sock := filepath.Join(t.TempDir(), "kore.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatalf("监听 UDS: %v", err)
	}
	proc := &pluginProc{logs: &bytes.Buffer{}}
	cmd := exec.Command(binary)
	cmd.Env = append(filteredEnv("KORE_"), "KORE_PLUGIN_SOCK="+sock, "KORE_LOG_LEVEL=error",
		"KORE_STATE_DIR="+stateDir)
	for k, v := range extraEnv {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	cmd.Stderr = proc.logs
	if err := cmd.Start(); err != nil {
		_ = ln.Close()
		t.Fatalf("启动 site 插件: %v", err)
	}
	proc.cmd = cmd
	t.Cleanup(func() { proc.stop(t) })
	if unixLn, ok := ln.(*net.UnixListener); ok {
		_ = unixLn.SetDeadline(time.Now().Add(10 * time.Second))
	}
	conn, err := ln.Accept()
	if err != nil {
		t.Fatalf("接受插件连接: %v\n%s", err, proc.logs.String())
	}
	proc.conn = conn
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	payload, err := pluginapi.ReadFrame(conn, pluginapi.MaxFrameSize)
	if err != nil {
		t.Fatalf("读 kore.hello: %v", err)
	}
	frame, err := pluginapi.DecodeFrame(payload)
	if err != nil {
		t.Fatalf("解码 kore.hello: %v", err)
	}
	hello, ok := frame.(*pluginapi.Request)
	if !ok || hello.Method != "kore.hello" {
		t.Fatalf("首帧不是 kore.hello: %T", frame)
	}
	response := &pluginapi.Response{Type: pluginapi.TypeResponse, ID: hello.ID, ReqID: hello.ReqID,
		Result: json.RawMessage(`{"ok":true,"protocol":"` + pluginapi.Protocol + `"}`)}
	if err := pluginapi.WriteJSON(conn, response); err != nil {
		t.Fatalf("回 kore.hello: %v", err)
	}
	_ = conn.SetDeadline(time.Time{})
	return proc
}

// pluginProc 是真插件进程 + 已完成的 hello 会话。
type pluginProc struct {
	conn    net.Conn
	cmd     *exec.Cmd
	logs    *bytes.Buffer
	stopped bool
}

func (p *pluginProc) stop(t *testing.T) {
	if p == nil || p.stopped {
		return
	}
	p.stopped = true
	if p.conn != nil {
		request := &pluginapi.Request{Type: pluginapi.TypeRequest, ID: "e2e-shutdown",
			ReqID: "r-shutdown", Method: "kore.shutdown"}
		_ = p.conn.SetDeadline(time.Now().Add(3 * time.Second))
		if err := pluginapi.WriteJSON(p.conn, request); err == nil {
			_, _ = pluginapi.ReadFrame(p.conn, pluginapi.MaxFrameSize)
		}
		_ = p.conn.Close()
	}
	if p.cmd != nil && p.cmd.Process != nil {
		_ = p.cmd.Process.Kill()
		_, _ = p.cmd.Process.Wait()
	}
}

// filteredEnv 过滤掉指定前缀的环境变量（避免把主实例的 KORE_* 带进隔离进程）。
func filteredEnv(prefix string) []string {
	out := make([]string, 0, len(os.Environ()))
	for _, kv := range os.Environ() {
		if strings.HasPrefix(kv, prefix) {
			continue
		}
		out = append(out, kv)
	}
	return out
}

// freeTCPPort 拿一个当前可用的本地端口。
func freeTCPPort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("拿不到本地端口: %v", err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	return port
}

// waitContainerNginx 等容器内 nginx -t 通过（最多 20s）。
func waitContainerNginx(t *testing.T, container string) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	var last []byte
	for {
		out, err := exec.Command("docker", "exec", container, "nginx", "-t").CombinedOutput()
		last = out
		if err == nil {
			t.Logf("容器就绪: %s", strings.TrimSpace(string(out)))
			return
		}
		if time.Now().After(deadline) {
			logs, _ := exec.Command("docker", "logs", container).CombinedOutput()
			t.Fatalf("容器 20s 内未就绪；nginx -t: %s；logs: %.600s", last, logs)
		}
		time.Sleep(200 * time.Millisecond)
	}
}

// httpResult 是一次 curl 的断言字段。
type httpResult struct {
	status   int
	location string
	body     string
}

// httpGet 发一次带 Host 的 GET（不走代理、不跟随跳转）。
func httpGet(t *testing.T, port int, host, path string) httpResult {
	t.Helper()
	client := &http.Client{
		Timeout:   5 * time.Second,
		Transport: &http.Transport{Proxy: nil},
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	req, err := http.NewRequest(http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d%s", port, path), nil)
	if err != nil {
		t.Fatalf("构造请求: %v", err)
	}
	req.Host = host
	resp, err := client.Do(req)
	if err != nil {
		return httpResult{body: err.Error()}
	}
	defer func() { _ = resp.Body.Close() }()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
	return httpResult{status: resp.StatusCode, location: resp.Header.Get("Location"), body: string(body)}
}

// waitHTTP 轮询直到断言成立（reload 是异步生效的）。
func waitHTTP(t *testing.T, port int, host, path string, ok func(int, string) bool) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	var last httpResult
	for {
		last = httpGet(t, port, host, path)
		if ok(last.status, last.body) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("等待 %s 超时：最后 code=%d body=%q", path, last.status, last.body)
		}
		time.Sleep(200 * time.Millisecond)
	}
}
