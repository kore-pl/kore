package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 站点伪静态（自定义 rewrite）的 REST 面：/api/v1/sites/{domain}/rewrite
//
//	GET    → site.rewrite.get     读回当前文本（只读）
//	PUT    → site.rewrite.set     写入文本（四次门 + 失败回滚都在插件侧）
//	DELETE → site.rewrite.remove  清空（连同 plugin-data 的 .inc 一起撤）
//
// 为什么在 /invoke 之外还有这一层（不重复插件职责）：
//  1. REST 形状：域名进路径、正文就是伪静态文本，前端与外部消费者不必拼方法名；
//  2. 服务端先把**能便宜判死的**部分判死（64 KiB 上限 / 域名形状 / 必须是 JSON 对象），
//     不让畸形请求穿过插件边界、也不把插件内部错误暴露成 500；
//  3. 复用与 /invoke 同一条 Backend.Invoke 通道与同一套鉴权口径，不新开绕过点。
//
// 校验与写盘**都仍在插件侧**：本层不复制白名单（第二份真源必然漂移），
// 只做形状与权限；插件回什么错误码就原样透什么（statusFor 统一映射）。
//
// 挂点（并行写域，不改既有 handlers_site*.go、不改 handlers.go 的路由段）：
// 在 server.go 的 New() 里 registerSiteImportRoutes() 之后加一行
//
//	server.registerSiteRewrite()
//
// 与 registerRestartRoutes / registerLogAlertRoutes / registerSiteImportRoutes 同策略。

const (
	// siteRewritePath 是路由 pattern（Go 1.22 ServeMux 的 {domain} 占位）。
	siteRewritePath = "/api/v1/sites/{domain}/rewrite"
	// maxSiteRewriteBody 是请求体硬顶：插件类目上限 32 KiB，这里留一倍余量，
	// 让「略超一点」的文本由插件给出**带具体字节数**的错误，而不是内核先拍死。
	maxSiteRewriteBody = 64 << 10
	// siteRewritePluginID 是伪静态能力的提供方（站点插件）。
	siteRewritePluginID = "site"
)

// siteRewriteDomainPattern 与插件侧 validateDomain 同口径的小写域名形状。
// 这里再判一次是防「拿域名当路径用」：插件最终仍会校验，本层先把穿越形态挡在路由入口。
var siteRewriteDomainPattern = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)

// siteRewriteBody 是 PUT 的请求体；text 是正名，rewrite 作为兼容别名。
type siteRewriteBody struct {
	Text    string `json:"text"`
	Rewrite string `json:"rewrite"`
}

// registerSiteRewrite 注册三个方法。调用点见文件头（server.go New() 一行）。
func (s *Server) registerSiteRewrite() {
	s.mux.HandleFunc("GET "+siteRewritePath, s.handleSiteRewriteGet)
	s.mux.HandleFunc("PUT "+siteRewritePath, s.handleSiteRewriteSet)
	s.mux.HandleFunc("DELETE "+siteRewritePath, s.handleSiteRewriteRemove)
}

// handleSiteRewriteGet 读回伪静态文本（只读，任何已认证身份可调）。
func (s *Server) handleSiteRewriteGet(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeSiteRewrite(w, r, "site.rewrite.get", false) {
		return
	}
	domain, ok := siteRewriteDomain(w, r)
	if !ok {
		return
	}
	params, err := json.Marshal(map[string]string{"domain": domain})
	if err != nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "构造请求失败", "")
		return
	}
	s.invokeSiteRewrite(w, r, "site.rewrite.get", params)
}

// handleSiteRewriteSet 写入伪静态文本（要求 system:admin，与插件声明一致）。
func (s *Server) handleSiteRewriteSet(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeSiteRewrite(w, r, "site.rewrite.set", true) {
		return
	}
	domain, ok := siteRewriteDomain(w, r)
	if !ok {
		return
	}
	body, err := readSiteRewriteBody(w, r)
	if err != nil {
		writeFailure(w, err)
		return
	}
	text := strings.TrimSpace(body.Text)
	if text == "" {
		text = body.Rewrite
	}
	if strings.TrimSpace(text) == "" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"缺少 rewrite 文本", "正文形如 {\"text\": \"location / {\\n    try_files $uri $uri/ /index.html;\\n}\"}；要清空请用 DELETE")
		return
	}
	params, err := json.Marshal(map[string]string{"domain": domain, "text": text})
	if err != nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "构造请求失败", "")
		return
	}
	s.invokeSiteRewrite(w, r, "site.rewrite.set", params)
}

// handleSiteRewriteRemove 清空伪静态（要求 system:admin）。
func (s *Server) handleSiteRewriteRemove(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeSiteRewrite(w, r, "site.rewrite.remove", true) {
		return
	}
	domain, ok := siteRewriteDomain(w, r)
	if !ok {
		return
	}
	params, err := json.Marshal(map[string]string{"domain": domain})
	if err != nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "构造请求失败", "")
		return
	}
	s.invokeSiteRewrite(w, r, "site.rewrite.remove", params)
}

// siteRewriteDomain 从路径取域名并做形状校验；失败时已写出错误响应。
func siteRewriteDomain(w http.ResponseWriter, r *http.Request) (string, bool) {
	domain := r.PathValue("domain")
	if !siteRewriteDomainPattern.MatchString(domain) {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"域名不合法", "只允许小写字母数字、连字符与点，且至少两个标签（例：example.com）")
		return "", false
	}
	return domain, true
}

// readSiteRewriteBody 读取并校验 PUT 正文（64 KiB 硬顶 + 必须是 JSON 对象）。
func readSiteRewriteBody(w http.ResponseWriter, r *http.Request) (siteRewriteBody, error) {
	var body siteRewriteBody
	limited := http.MaxBytesReader(w, r.Body, maxSiteRewriteBody)
	data, err := io.ReadAll(limited)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return body, errf(pluginapi.E_INVALID, "伪静态正文超过 %d 字节上限；请拆分或精简规则", maxSiteRewriteBody)
		}
		return body, errf(pluginapi.E_INVALID, "读取请求体失败：%v", err)
	}
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return body, errf(pluginapi.E_INVALID, "请求体为空：需要 JSON 对象 {\"text\": \"...\"}")
	}
	if trimmed[0] != '{' {
		return body, errf(pluginapi.E_INVALID, "请求体必须是 JSON 对象（{\"text\": \"...\"}），不接受裸文本")
	}
	if err := json.Unmarshal(trimmed, &body); err != nil {
		return body, errf(pluginapi.E_INVALID, "请求体解析失败：%v", err)
	}
	return body, nil
}

// authorizeSiteRewrite 复用本机既有的能力口径：写（set/remove）要 system:admin，
// 读只要已认证。失败时已写出 401 并（写路径）落一条越权审计。
func (s *Server) authorizeSiteRewrite(w http.ResponseWriter, r *http.Request, target string, needAdmin bool) bool {
	if s.auth == nil {
		return true // M0 探活骨架未装配鉴权
	}
	subject, granted := s.capResolver(r)
	if subject == "" {
		writeError(w, http.StatusUnauthorized, pluginapi.E_UNAUTHORIZED, "未授权，请先登录", "")
		return false
	}
	if needAdmin && !hasCapability(granted, "system:admin") {
		s.auditDenied(subject, siteRewritePluginID, target, "", "缺少 system:admin 特权能力")
		writeError(w, http.StatusUnauthorized, pluginapi.E_UNAUTHORIZED,
			"越权：伪静态写入需要 system:admin 能力", "system:admin")
		return false
	}
	return true
}

// invokeSiteRewrite 把一次调用转发给站点插件，结果与错误原样透传。
func (s *Server) invokeSiteRewrite(w http.ResponseWriter, r *http.Request, method string, params json.RawMessage) {
	if s.opts.Backend == nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "后端未装配", "")
		return
	}
	result, err := s.opts.Backend.Invoke(r.Context(), siteRewritePluginID, method, params,
		requestIDFrom(r.Context()))
	if err != nil {
		writeFailure(w, err)
		return
	}
	if len(result) == 0 {
		result = json.RawMessage(`{}`)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	if _, writeErr := w.Write(result); writeErr != nil {
		// 状态码已经写出，写失败只影响本次连接：不吞错，留一条可诊断日志
		//（与 handlers_invoke 的「错误原样透传 + 边界处记录」同口径）。
		slog.Warn("伪静态响应写出失败", "plugin", siteRewritePluginID, "method", method, "err", writeErr)
	}
}
