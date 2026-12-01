package httpapi

// 网络管理的前端权威校验端点（network 插件配套）。
//
// 背景：网络插件的写动作（改地址 / 改路由 / 改 DNS）在当前版本只产出执行计划，
// 但**参数校验必须由后端先给出权威结论**——前端各自用正则猜 CIDR、网关同网段、
// 网卡名合法性，猜不准就会出现"界面说 OK、计划里报错"或反过来。
//
// 边界（G-01 薄壳）：本文件只用 net 标准库做字符串与地址校验，
// 不读插件状态、不 exec 命令、不 import 插件代码（插件仓与主仓隔离）。
//
// 与 firewall 的 IPv6 校验端点（handlers_firewall_v6.go）同一套模式：
// 独立 register 函数 + 在 New() 内一行接线，不改 handlers.go 的既有路由段。

import (
	"encoding/json"
	"net"
	"net/http"
	"strconv"
	"strings"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// networkValidatePath 是网络参数校验端点；web/network.js 在提交前调用。
const networkValidatePath = "/api/v1/network/validate"

// 校验类型（前端按字段选）。
const (
	// NetworkCheckCIDR 校验一个地址/网段。
	NetworkCheckCIDR = "cidr"
	// NetworkCheckIface 校验网卡名。
	NetworkCheckIface = "iface"
	// NetworkCheckDNS 校验 DNS 上游列表。
	NetworkCheckDNS = "dns"
	// NetworkCheckGateway 校验网关与给定地址的同网段关系。
	NetworkCheckGateway = "gateway"
)

// networkValidateRequest 是 POST 请求体（显式形状，G-24）。
type networkValidateRequest struct {
	// Kind 是校验类型：cidr / iface / dns / gateway。
	Kind string `json:"kind"`
	// Value 是被校验的单个值（cidr / iface / gateway 用）。
	Value string `json:"value"`
	// Values 是批量值（dns 用）。
	Values []string `json:"values"`
	// Address 是 gateway 校验的参照地址（必须带前缀，如 192.168.1.50/24）。
	Address string `json:"address"`
}

// networkValidateResult 是校验通过后的结构化结果。
//
// Valid 恒为 true：非法输入走 400 E_INVALID，保持错误口径单一
// （与 firewall/ip/validate 同约定——不返回 valid=false 的双口径）。
type networkValidateResult struct {
	Valid bool `json:"valid"`
	// Kind 回显校验类型。
	Kind string `json:"kind"`
	// Normalized 是归一化值（CIDR 压缩/主机位保留、网卡名 trim、DNS 去重）。
	Normalized string `json:"normalized"`
	// Family 是地址族（cidr / gateway 时有值）。
	Family string `json:"family"`
	// PrefixLen 是前缀长度（cidr 时有值）。
	PrefixLen int `json:"prefix_len"`
	// SameSubnet 表示网关与参照地址同网段（gateway 时有值）。
	SameSubnet bool `json:"same_subnet"`
	// Servers 是归一化后的 DNS 列表（dns 时有值）。
	Servers []string `json:"servers"`
}

// registerNetwork 注册网络参数校验端点。
//
// 接线：在 server.go 的 New() 内、registerFirewallV6() 之后加一行
// `server.registerNetwork()`（与既有独立注册组同策略）。
func (s *Server) registerNetwork() {
	s.mux.HandleFunc("POST "+networkValidatePath, s.handleNetworkValidate)
}

// handleNetworkValidate 校验网络参数并返回归一化结果。
//
// 只读端点：不改变任何状态，因此只要求已登录会话，不要求 system:admin。
func (s *Server) handleNetworkValidate(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeNetworkRead(w, r) {
		return
	}
	var request networkValidateRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&request); err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, "请求体解析失败", err.Error())
		return
	}
	result, message := validateNetworkRequest(request)
	if message != "" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, message, request.Kind)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// authorizeNetworkRead 校验只读访问（要求已登录会话）。
//
// 复用既有授权口径：auth 未装配（测试/骨架）时放行；否则必须有有效会话。
// 不引入新的能力名（G-01：内核只认 6 个特权能力）。
func (s *Server) authorizeNetworkRead(w http.ResponseWriter, r *http.Request) bool {
	if s.auth == nil {
		return true // 探活骨架（测试）未装配鉴权
	}
	subject, _ := s.capResolver(r)
	if subject == "" {
		writeError(w, http.StatusUnauthorized, pluginapi.E_UNAUTHORIZED, "未授权", "")
		return false
	}
	return true
}

// validateNetworkRequest 是校验主逻辑（纯函数，便于表驱动测试）。
// 返回 (结果, 空串) 表示通过；(空结果, 错误消息) 表示失败。
func validateNetworkRequest(request networkValidateRequest) (networkValidateResult, string) {
	switch strings.TrimSpace(request.Kind) {
	case NetworkCheckCIDR:
		cidr, _, prefixLen, family, message := normalizeNetCIDR(request.Value)
		if message != "" {
			return networkValidateResult{}, message
		}
		return networkValidateResult{
			Valid: true, Kind: NetworkCheckCIDR, Normalized: cidr,
			Family: family, PrefixLen: prefixLen,
		}, ""
	case NetworkCheckIface:
		name, message := validateNetIfaceName(request.Value)
		if message != "" {
			return networkValidateResult{}, message
		}
		return networkValidateResult{Valid: true, Kind: NetworkCheckIface, Normalized: name}, ""
	case NetworkCheckDNS:
		servers, message := validateNetDNS(request.Values)
		if message != "" {
			return networkValidateResult{}, message
		}
		return networkValidateResult{
			Valid: true, Kind: NetworkCheckDNS, Servers: servers,
			Normalized: strings.Join(servers, " "),
		}, ""
	case NetworkCheckGateway:
		gateway := strings.TrimSpace(request.Value)
		if net.ParseIP(gateway) == nil {
			return networkValidateResult{}, "网关 " + gateway + " 不是合法 IP 地址"
		}
		_, address, prefixLen, family, message := normalizeNetCIDR(request.Address)
		if message != "" {
			return networkValidateResult{}, "参照地址无效：" + message
		}
		gatewayIP := net.ParseIP(gateway)
		addressIP := net.ParseIP(address)
		if (gatewayIP.To4() == nil) != (addressIP.To4() == nil) {
			return networkValidateResult{}, "网关与地址不属于同一地址族（" + gateway + " vs " + address + "）"
		}
		// 不同网段不是"校验失败"，而是"可判定的确定结论"：前端要能显示
		// 「网关不在同网段」这条具体提示，而不是一个笼统 400——所以照样返回 200，
		// 由 same_subnet=false 表达结论。
		return networkValidateResult{
			Valid: true, Kind: NetworkCheckGateway, Normalized: gateway,
			Family: family, PrefixLen: prefixLen, SameSubnet: netSameSubnet(addressIP, prefixLen, gatewayIP),
		}, ""
	}
	return networkValidateResult{}, "未知校验类型 " + request.Kind + "（支持 cidr / iface / dns / gateway）"
}

// normalizeNetCIDR 归一化地址/网段：地址按族压缩、前缀裁剪到合法区间。
func normalizeNetCIDR(input string) (cidr, address string, prefixLen int, family, message string) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", "", 0, "", "CIDR 不能为空"
	}
	addressText, bitsText, hasBits := strings.Cut(trimmed, "/")
	ip := net.ParseIP(addressText)
	if ip == nil {
		return "", "", 0, "", addressText + " 不是合法 IP 地址"
	}
	if ip.To4() != nil {
		family = "ipv4"
		addressIP := ip.To4()
		address = addressIP.String()
	} else {
		family = "ipv6"
		address = ip.String()
	}
	width := 32
	if family == "ipv6" {
		width = 128
	}
	if !hasBits {
		prefixLen = width
	} else {
		parsed, err := strconv.Atoi(strings.TrimSpace(bitsText))
		if err != nil {
			return "", "", 0, "", "前缀长度 " + bitsText + " 不是整数"
		}
		if parsed < 0 || parsed > width {
			return "", "", 0, "", "前缀长度 " + bitsText + " 超出 " + family + " 的 0–" + strconv.Itoa(width) + " 范围"
		}
		prefixLen = parsed
	}
	return address + "/" + strconv.Itoa(prefixLen), address, prefixLen, family, ""
}

// validateNetIfaceName 校验网卡名（Linux IFNAMSIZ-1 = 15 字符）。
func validateNetIfaceName(name string) (string, string) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return "", "网卡名不能为空"
	}
	if len(trimmed) > 15 {
		return "", "网卡名 " + trimmed + " 超过 15 字符（Linux IFNAMSIZ 限制）"
	}
	if trimmed == "." || trimmed == ".." {
		return "", "网卡名 " + trimmed + " 非法"
	}
	for _, r := range trimmed {
		isLower := r >= 'a' && r <= 'z'
		isUpper := r >= 'A' && r <= 'Z'
		isDigit := r >= '0' && r <= '9'
		if isLower || isUpper || isDigit || r == '.' || r == '_' || r == '-' || r == '@' {
			continue
		}
		return "", "网卡名 " + trimmed + " 含非法字符 " + strconv.QuoteRune(r) + "（只允许字母数字与 . _ - @）"
	}
	return trimmed, ""
}

// validateNetDNS 校验 DNS 上游：必须是 IP、非回环、去重、1–4 个。
func validateNetDNS(values []string) ([]string, string) {
	if len(values) == 0 {
		return nil, "至少需要一个 DNS 服务器地址"
	}
	if len(values) > 4 {
		return nil, "DNS 服务器最多 4 个（当前 " + strconv.Itoa(len(values)) + " 个）"
	}
	seen := make(map[string]struct{}, len(values))
	servers := make([]string, 0, len(values))
	for _, value := range values {
		trimmed := strings.TrimSpace(value)
		if trimmed == "" {
			return nil, "DNS 服务器地址不能为空"
		}
		base, _, _ := strings.Cut(trimmed, "%")
		ip := net.ParseIP(base)
		if ip == nil {
			return nil, trimmed + " 不是合法 IP 地址：DNS 上游只接受 IPv4/IPv6 字面量（主机名解析依赖 DNS，会形成循环）"
		}
		if ip.IsLoopback() {
			return nil, trimmed + " 是回环地址：把它配成 DNS 会让所有解析打到本机 stub"
		}
		normalized := ip.String()
		if _, exists := seen[normalized]; exists {
			continue
		}
		seen[normalized] = struct{}{}
		servers = append(servers, normalized)
	}
	return servers, ""
}

// netSameSubnet 判断两个 IP 是否在同一网段。
func netSameSubnet(address net.IP, prefixLen int, other net.IP) bool {
	addressV4 := address.To4()
	otherV4 := other.To4()
	if (addressV4 == nil) != (otherV4 == nil) {
		return false
	}
	width := 32
	if addressV4 == nil {
		width = 128
	} else {
		address, other = addressV4, otherV4
	}
	mask := net.CIDRMask(prefixLen, width)
	network := &net.IPNet{IP: address.Mask(mask), Mask: mask}
	return network.Contains(other)
}
