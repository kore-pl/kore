package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

const (
	// maxInvokeBody 是 /invoke 的请求体上限（8 MiB，与协议单帧上限一致）。
	maxInvokeBody = 8 << 20
	// codeLimit 是 /invoke 在途字节预算耗尽时的拒绝码（HTTP 413）。
	// 协议错误码表在 pkg/pluginapi（不在本卡写域），故先在本包落常量并登记
	// docs/CORE.md §2.4；待协议层收录后迁移，响应语义不变。
	codeLimit = "E_LIMIT"
	// invokeRetryAfter 是 413 的 Retry-After 秒数：预算随在途请求结束释放，
	// 1s 足够让客户端退避一轮重新竞争，不需要长退避。
	invokeRetryAfter = "1"
	// reservedMethodPrefix 是协议保留方法前缀，业务入口禁止调用。
	reservedMethodPrefix = "kore."
)

// methodPattern 是业务方法名语法：单段动词或点分多段（PLUGIN-PROTOCOL §7.2）。
// 段首必须小写；段内允许字母（含大写，camelCase）、数字、下划线与连字符——
// 插件按自身命名声明 site.bindSSL / site.setRewrite 这类方法，入口必须与
// 插件方法注册表同口径，否则声明了却调不到。
var methodPattern = regexp.MustCompile(`^[a-z][A-Za-z0-9_-]*(\.[a-z][A-Za-z0-9_-]*)*$`)

// handleInvoke 把 HTTP body 当作插件方法参数转发给 bus，成功时直接返回业务 result。
//
// 目标操作校验见 authorizeInvoke：会话有效性 + 按目标插件声明的能力做调用校验
// （内核只认 system:/net:/proc: 前缀与 read/write/admin 动作分级，不维护业务词表）。
func (s *Server) handleInvoke(w http.ResponseWriter, r *http.Request) {
	auth, ok := s.authorizeInvoke(w, r)
	if !ok {
		return
	}
	if s.opts.Backend == nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "后端未装配", "")
		return
	}
	plugin, method := r.PathValue("plugin"), r.PathValue("method")
	if err := validateMethod(plugin, method); err != nil {
		writeFailure(w, err)
		return
	}
	// 在途字节预算准入必须在读 body 之前：budget 的作用是让 64 MiB cgroup 下的
	// 第二个大请求在分配内存前就被拒绝，而不是读完之后再统计。
	charge, ok := s.admitInvoke(w, r)
	if !ok {
		return
	}
	// 请求结束（含 invoke 转发、响应写出、panic 内 recover）统一释放。
	defer s.invokeBudget.release(charge)
	params, err := readParams(w, r)
	if err != nil {
		writeFailure(w, err)
		return
	}
	start := time.Now()
	result, err := s.opts.Backend.Invoke(r.Context(), plugin, method, params, requestIDFrom(r.Context()))
	// 审计口径与授权口径一致：needAdmin（写/管理类）才落 invoke.*，只读默认不审计；
	// audit.invoke_all=true 时全量审计；同一方法 1s 内超阈值合并成 invoke.burst。
	s.recordInvokeAudit(plugin, method, auth, time.Since(start), err)
	if err != nil {
		writeFailure(w, err)
		return
	}
	if len(result) == 0 {
		result = json.RawMessage(`{}`)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(result)
}

// admitInvoke 在读取请求体前做在途字节预算准入，返回需在请求结束归还的计价字节。
//
// 口径：
//   - 有 Content-Length：按 invokeCharge(Content-Length) 预留；预算不足立即 413
//     E_LIMIT + Retry-After: 1（不排队、不读 body，并断开连接避免服务端代为丢弃
//     7 MiB 级残留 body）；
//   - 缺 Content-Length（chunked）：411 E_INVALID。理由：预算保护的前提是"读之前
//     知道要预留多少"，chunked 只能边读边知，先读再申请等于峰值已经发生；
//   - Content-Length 超 8 MiB 协议上限：413 E_INVALID（与 docs/CORE.md §3 的
//     body_limit 口径一致，比读满后再由 MaxBytesReader 拒绝更早）。
func (s *Server) admitInvoke(w http.ResponseWriter, r *http.Request) (int64, bool) {
	size := r.ContentLength
	if size < 0 {
		w.Header().Set("Connection", "close")
		writeError(w, http.StatusLengthRequired, pluginapi.E_INVALID,
			"请求必须带 Content-Length：内核要先按声明长度预留在途内存预算，再读取请求体；请改用带 Content-Length 的请求（如 curl --data-binary @body.json，或让客户端发送 string body）重试", "")
		return 0, false
	}
	if size > maxInvokeBody {
		w.Header().Set("Connection", "close")
		writeError(w, http.StatusRequestEntityTooLarge, pluginapi.E_INVALID,
			fmt.Sprintf("请求体 %d 字节超过 %d 字节上限；请拆分为多次调用，或改用插件声明的大文件分片/下载方法", size, maxInvokeBody), "")
		return 0, false
	}
	charge := invokeCharge(size)
	if !s.invokeBudget.acquire(charge) {
		w.Header().Set("Retry-After", invokeRetryAfter)
		w.Header().Set("Connection", "close")
		writeError(w, http.StatusRequestEntityTooLarge, codeLimit,
			fmt.Sprintf("在途请求体预算已用尽（上限 %s，本次需 %s）；请降低并发或减小请求体后按 Retry-After 重试，也可调大 %s（≤ 64 MiB）或提高部署内存限额",
				formatBudget(s.invokeBudget.limitBytes()), formatBudget(charge), invokeBudgetEnv), "")
		return 0, false
	}
	return charge, true
}

// validateMethod 校验方法名语法与保留前缀；点分方法的域必须等于路径里的插件 id。
//
// capability 校验不在方法名层做：内核不维护「方法 → 业务能力」映射表（G-01），
// 只按目标插件声明的宿主前缀在 authorizeInvoke 里做调用校验。
func validateMethod(plugin, method string) error {
	if plugin == "" || !methodPattern.MatchString(method) {
		return errf(pluginapi.E_INVALID, "方法名 %q 不合法", method)
	}
	if strings.HasPrefix(method, reservedMethodPrefix) {
		return errf(pluginapi.E_INVALID, "协议保留方法 %q 不能经业务入口调用", method)
	}
	if domain, _, ok := strings.Cut(method, "."); ok && domain != plugin {
		return errf(pluginapi.E_INVALID, "方法 %q 的域与插件 %q 不一致", method, plugin)
	}
	return nil
}

// readParams 读取并校验 params：空 body / null 归一为 {}，其余必须是 JSON 对象。
func readParams(w http.ResponseWriter, r *http.Request) (json.RawMessage, error) {
	limited := http.MaxBytesReader(w, r.Body, maxInvokeBody)
	data, err := io.ReadAll(limited)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return nil, errf(pluginapi.E_INVALID, "请求体超过 %d 字节上限", maxInvokeBody)
		}
		return nil, errf(pluginapi.E_INVALID, "读取请求体失败：%v", err)
	}
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return json.RawMessage(`{}`), nil
	}
	if trimmed[0] != '{' || !json.Valid(trimmed) {
		return nil, errf(pluginapi.E_INVALID, "请求体必须是 JSON 对象")
	}
	return json.RawMessage(trimmed), nil
}

// errf 构造带协议错误码的统一错误体。
func errf(code, format string, args ...any) *pluginapi.Error {
	return &pluginapi.Error{Code: code, Message: fmt.Sprintf(format, args...)}
}
