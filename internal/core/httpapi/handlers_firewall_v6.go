package httpapi

// 防火墙 IPv6 名单的地址校验端点（task-188）。
//
// 背景：防火墙插件的 IP 白/黑名单（firewall.ipAllow / ipDeny）在插件内接受
// IPv4/IPv6 地址与 CIDR，IPv6 走 nft 的 allow6/deny6 集合 + `ip6 saddr` 规则。
// 主壳需要在「预览命令之前」给前端一个权威校验口径：地址族判定、归一化值、
// 以及「是不是 v6」，避免前端各自用正则猜（v6 的压缩写法/前缀边界前端猜不准）。
//
// 边界（G-01 薄壳）：本文件只做字符串与 net 标准库校验，不读插件状态、不下发
// nft、不 import 插件代码；真正的规则写入仍由插件经 ADR-0018 root-action 通道完成。
// 路由注册由 `registerFirewallV6()` 承担——handlers.go 的既有路由段不动，
// 由主壳负责人补一行 `s.registerFirewallV6()`（并发写域规避，见交付报告）。

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strings"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// firewallIPValidatePath 是 IPv6/IPv4 名单地址校验端点；web/firewall.js 在预览前调用。
const firewallIPValidatePath = "/api/v1/firewall/ip/validate"

// firewallIPCheck 是校验通过后的结构化结果（字段显式，G-24）。
type firewallIPCheck struct {
	// Valid 恒为 true：非法输入走 400 E_INVALID，不返回 valid=false，保持错误口径单一。
	Valid bool `json:"valid"`
	// Family 是地址族：ipv4 / ipv6。
	Family string `json:"family"`
	// Normalized 是归一化后的地址/网段（CIDR 归到网络地址，v6 压缩成规范写法）。
	Normalized string `json:"normalized"`
	// CIDR 表示输入是网段而不是单地址。
	CIDR bool `json:"cidr"`
}

// firewallIPValidateRequest 是 POST 请求体。
type firewallIPValidateRequest struct {
	IP string `json:"ip"`
}

// registerFirewallV6 注册防火墙 IPv6 校验端点。
//
// 接线（由 handlers.go 负责人补，本卡不改既存路由段）：在 s.routes() 内、
// 安全设置那组路由之后加一行 `s.registerFirewallV6()`。
func (s *Server) registerFirewallV6() {
	s.mux.HandleFunc("POST "+firewallIPValidatePath, s.handleFirewallIPValidate)
}

// handleFirewallIPValidate 校验一个 IPv4/IPv6 地址或 CIDR 并返回地址族与归一化值。
//
// 只读端点：要求已登录会话（目标动作校验），不要求 system:admin——它不改变任何状态。
func (s *Server) handleFirewallIPValidate(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeFirewallRead(w, r) {
		return
	}
	var request firewallIPValidateRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&request); err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"请求格式错误：需要 {\"ip\":\"203.0.113.7\"} 或 {\"ip\":\"2001:db8::1\"}", err.Error())
		return
	}
	check, err := validateFirewallIP(request.IP)
	if err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, err.Error(), "")
		return
	}
	writeJSON(w, http.StatusOK, check)
}

// authorizeFirewallRead 是只读端点的准入：已登录会话 + system:read 能力（与其它只读端点同口径）。
func (s *Server) authorizeFirewallRead(w http.ResponseWriter, r *http.Request) bool {
	if !s.authorizeTargetAction(w, r) {
		return false
	}
	if s.auth == nil {
		return true // 探活骨架未装配鉴权
	}
	subject, granted := s.capResolver(r)
	if !hasCapability(granted, "system:read") {
		s.auditDenied(subject, "firewall", "ip.validate", "", "需要 system:read 能力")
		writeError(w, http.StatusUnauthorized, pluginapi.E_UNAUTHORIZED,
			"越权：IP 名单校验需要 system:read 能力", "system:read")
		return false
	}
	return true
}

// validateFirewallIP 是 IPv4/IPv6 地址与 CIDR 的唯一校验实现（主壳侧权威口径）。
//
// 口径与插件 internal/fwop/iplist.go 的 normalizeIP 对齐：
//   - 字符集只允许 0-9 a-f A-F . : /——拒绝主机名、IPv6 zone id（`%eth0`）与注入字符；
//   - 单地址：net.ParseIP 必须成功；IPv4 归一成点分十进制，IPv6 归一成压缩写法；
//     IPv4-mapped IPv6（`::ffff:203.0.113.7`）按 IPv4 处理，与 nft 的 `ip saddr` 一致；
//   - 网段：net.ParseCIDR 必须成功；IPv6 的 mask 必须是 128 位且前缀 ≤128，
//     IPv4-mapped 网段（`::ffff:10.0.0.0/104`）显式拒绝（nft 上没有对应集合语义）；
//     返回的 normalized 一律是网络地址（`10.1.2.3/8` → `10.0.0.0/8`）。
//
// 关键判据是 `To4() == nil`：只有解析成功且 To4() 为 nil 的地址才被认作 IPv6，
// 因此 `192.0.2.1`、`::ffff:192.0.2.1` 不会被标成 v6，`2001:db8::1` 也不会被标成 v4。
func validateFirewallIP(raw string) (firewallIPCheck, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		return firewallIPCheck{}, errors.New("IP 不能为空：请填写 IPv4/IPv6 地址或网段（如 203.0.113.7 / 2001:db8::1）")
	}
	if len(value) > 64 {
		return firewallIPCheck{}, errors.New("IP 不能超过 64 个字符：请检查是否误把备注填进了地址栏")
	}
	for _, r := range value {
		if (r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F') || r == '.' || r == ':' || r == '/' {
			continue
		}
		return firewallIPCheck{}, errors.New("IP 只能包含数字、字母 a-f、点、冒号与斜杠：不支持主机名、IPv6 zone id（如 fe80::1%eth0）或其它字符")
	}
	if strings.Contains(value, "/") {
		_, network, err := net.ParseCIDR(value)
		if err != nil {
			return firewallIPCheck{}, errors.New("网段不合法（如 10.0.0.0/8 / 2001:db8::/32）：" + value)
		}
		ones, bits := network.Mask.Size()
		if network.IP.To4() != nil {
			if bits != 32 || ones > 32 {
				return firewallIPCheck{}, errors.New("IPv4-mapped IPv6 网段请改写为 IPv4 网段（如 10.0.0.0/8）")
			}
			return firewallIPCheck{Valid: true, Family: "ipv4", Normalized: network.String(), CIDR: true}, nil
		}
		if bits != 128 || ones > 128 {
			return firewallIPCheck{}, errors.New("IPv6 网段前缀不合法（0-128）：" + value)
		}
		return firewallIPCheck{Valid: true, Family: "ipv6", Normalized: network.String(), CIDR: true}, nil
	}
	parsed := net.ParseIP(value)
	if parsed == nil {
		return firewallIPCheck{}, errors.New("IP 必须是合法 IPv4/IPv6 地址（如 203.0.113.7 / 2001:db8::1）")
	}
	if v4 := parsed.To4(); v4 != nil {
		return firewallIPCheck{Valid: true, Family: "ipv4", Normalized: v4.String()}, nil
	}
	return firewallIPCheck{Valid: true, Family: "ipv6", Normalized: parsed.String()}, nil
}
