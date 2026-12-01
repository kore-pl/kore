package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// networkValidateCall 直接调纯校验函数（不需要起服务器）。
func networkValidateCall(t *testing.T, request networkValidateRequest) (networkValidateResult, string) {
	t.Helper()
	return validateNetworkRequest(request)
}

// TestNetworkValidateCIDR 验证 CIDR 归一化与族/前缀判定。
func TestNetworkValidateCIDR(t *testing.T) {
	cases := []struct {
		value      string
		wantCIDR   string
		wantFamily string
		wantPrefix int
	}{
		{"192.168.1.50/24", "192.168.1.50/24", "ipv4", 24},
		// 不带前缀 → 按主机地址（/32），不猜 /24。
		{"192.168.1.50", "192.168.1.50/32", "ipv4", 32},
		// IPv6 压缩成规范写法。
		{"2001:0db8:0000:0000:0000:0000:0000:0001/64", "2001:db8::1/64", "ipv6", 64},
		{"10.0.0.0/8", "10.0.0.0/8", "ipv4", 8},
	}
	for _, tc := range cases {
		result, message := networkValidateCall(t, networkValidateRequest{Kind: NetworkCheckCIDR, Value: tc.value})
		if message != "" {
			t.Fatalf("%q 校验失败: %s", tc.value, message)
		}
		if !result.Valid {
			t.Fatalf("%q valid=false", tc.value)
		}
		if result.Normalized != tc.wantCIDR {
			t.Fatalf("%q 归一化=%q，期望 %q", tc.value, result.Normalized, tc.wantCIDR)
		}
		if result.Family != tc.wantFamily {
			t.Fatalf("%q 族=%q，期望 %q", tc.value, result.Family, tc.wantFamily)
		}
		if result.PrefixLen != tc.wantPrefix {
			t.Fatalf("%q 前缀=%d，期望 %d", tc.value, result.PrefixLen, tc.wantPrefix)
		}
	}
}

// TestNetworkValidateCIDRRejects 验证非法 CIDR 被拒绝。
func TestNetworkValidateCIDRRejects(t *testing.T) {
	bad := []string{
		"", "192.168.1.999/24", "999.1.1.1/24", "192.168.1.1/33",
		"192.168.1.1/-1", "not-an-ip/24", "2001:db8::1/129",
	}
	for _, value := range bad {
		_, message := networkValidateCall(t, networkValidateRequest{Kind: NetworkCheckCIDR, Value: value})
		if message == "" {
			t.Fatalf("非法 CIDR %q 未被拒绝", value)
		}
	}
}

// TestNetworkValidateIface 验证网卡名校验。
func TestNetworkValidateIface(t *testing.T) {
	good := []string{"eth0", "enp5s0", "wlo1", "br-eddffeb46942", "lo", "veth1a2b3c@if5"}
	for _, name := range good {
		result, message := networkValidateCall(t, networkValidateRequest{Kind: NetworkCheckIface, Value: name})
		if message != "" {
			t.Fatalf("合法网卡名 %q 被拒: %s", name, message)
		}
		if result.Normalized != name {
			t.Fatalf("归一化=%q，期望 %q", result.Normalized, name)
		}
	}
	bad := []string{"", "a b", "eth0:1", "../etc", "名字", "this-is-too-long-interface-name"}
	for _, name := range bad {
		_, message := networkValidateCall(t, networkValidateRequest{Kind: NetworkCheckIface, Value: name})
		if message == "" {
			t.Fatalf("非法网卡名 %q 未被拒绝", name)
		}
	}
}

// TestNetworkValidateDNS 验证 DNS 上游校验与去重。
func TestNetworkValidateDNS(t *testing.T) {
	result, message := networkValidateCall(t, networkValidateRequest{
		Kind: NetworkCheckDNS, Values: []string{"223.5.5.5", "223.6.6.6"},
	})
	if message != "" {
		t.Fatalf("合法 DNS 被拒: %s", message)
	}
	if len(result.Servers) != 2 {
		t.Fatalf("服务器数=%d", len(result.Servers))
	}
	// 去重。
	result, message = networkValidateCall(t, networkValidateRequest{
		Kind: NetworkCheckDNS, Values: []string{"223.5.5.5", "223.5.5.5"},
	})
	if message != "" {
		t.Fatalf("去重用例失败: %s", message)
	}
	if len(result.Servers) != 1 {
		t.Fatalf("去重后=%d 条，期望 1", len(result.Servers))
	}
	// 反例：主机名 / 回环 / 空 / 超量。
	bad := [][]string{
		{"dns.google"},
		{"127.0.0.1"},
		{"::1"},
		{},
		{"1.1.1.1", "2.2.2.2", "3.3.3.3", "4.4.4.4", "5.5.5.5"},
	}
	for _, values := range bad {
		_, message := networkValidateCall(t, networkValidateRequest{Kind: NetworkCheckDNS, Values: values})
		if message == "" {
			t.Fatalf("非法 DNS 列表 %v 未被拒绝", values)
		}
	}
}

// TestNetworkValidateGatewaySubnet 验证网关同网段判定（正反两例）。
func TestNetworkValidateGatewaySubnet(t *testing.T) {
	result, message := networkValidateCall(t, networkValidateRequest{
		Kind: NetworkCheckGateway, Value: "192.168.1.1", Address: "192.168.1.50/24",
	})
	if message != "" {
		t.Fatalf("同网段网关被拒: %s", message)
	}
	if !result.SameSubnet {
		t.Fatal("192.168.1.1 与 192.168.1.50/24 应同网段")
	}
	// 反例：不同网段 → 200 但 same_subnet=false（可判定的结论，不是 400）。
	result, message = networkValidateCall(t, networkValidateRequest{
		Kind: NetworkCheckGateway, Value: "10.0.0.1", Address: "192.168.1.50/24",
	})
	if message != "" {
		t.Fatalf("跨网段不该报参数错误（应由 same_subnet 表达）: %s", message)
	}
	if result.SameSubnet {
		t.Fatal("10.0.0.1 与 192.168.1.50/24 不该判同网段")
	}
	// 反例：跨族 → 明确错误。
	_, message = networkValidateCall(t, networkValidateRequest{
		Kind: NetworkCheckGateway, Value: "fe80::1", Address: "192.168.1.50/24",
	})
	if message == "" {
		t.Fatal("跨族网关未被拒绝")
	}
}

// TestNetworkValidateUnknownKind 验证未知校验类型被拒绝。
func TestNetworkValidateUnknownKind(t *testing.T) {
	_, message := networkValidateCall(t, networkValidateRequest{Kind: "bogus", Value: "x"})
	if message == "" {
		t.Fatal("未知校验类型未被拒绝")
	}
	if !strings.Contains(message, "cidr") {
		t.Fatalf("错误提示未列出支持的类型: %s", message)
	}
}

// TestNetworkValidateHTTP 用 httptest 覆盖 HTTP 层（未装配鉴权时放行）。
func TestNetworkValidateHTTP(t *testing.T) {
	server := New(Options{}, nil)
	handler := server.Handler()

	body, _ := json.Marshal(networkValidateRequest{Kind: NetworkCheckCIDR, Value: "192.168.1.50/24"})
	request := httptest.NewRequest(http.MethodPost, networkValidatePath, bytes.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("HTTP 状态=%d，期望 200（body=%s）", recorder.Code, recorder.Body.String())
	}
	var result networkValidateResult
	if err := json.Unmarshal(recorder.Body.Bytes(), &result); err != nil {
		t.Fatalf("响应不是 networkValidateResult: %v（body=%s）", err, recorder.Body.String())
	}
	if !result.Valid || result.Normalized != "192.168.1.50/24" {
		t.Fatalf("结果=%+v", result)
	}

	// 反例：非法输入 → 400 + E_INVALID。
	body, _ = json.Marshal(networkValidateRequest{Kind: NetworkCheckCIDR, Value: "not-an-ip"})
	request = httptest.NewRequest(http.MethodPost, networkValidatePath, bytes.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	recorder = httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("非法输入状态=%d，期望 400", recorder.Code)
	}
	if !strings.Contains(recorder.Body.String(), "E_INVALID") {
		t.Fatalf("错误体缺 E_INVALID: %s", recorder.Body.String())
	}
}

// TestNetworkValidateRejectsGET 验证只接受 POST。
func TestNetworkValidateRejectsGET(t *testing.T) {
	server := New(Options{}, nil)
	request := httptest.NewRequest(http.MethodGet, networkValidatePath, nil)
	recorder := httptest.NewRecorder()
	server.Handler().ServeHTTP(recorder, request)
	if recorder.Code == http.StatusOK {
		t.Fatal("GET 不该成功（端点只接受 POST）")
	}
}
