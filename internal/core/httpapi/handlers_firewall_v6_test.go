package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// TestRegisterFirewallV6Route 验证接线函数把端点注册到预期路径（handlers.go 补一行
// s.registerFirewallV6() 后，测试通过 mux 直接命中，不需要真鉴权中间件）。
func TestRegisterFirewallV6Route(t *testing.T) {
	server := newTestServer()
	server.registerFirewallV6()
	request := httptest.NewRequest(http.MethodPost, firewallIPValidatePath, strings.NewReader(`{"ip":"2001:db8::1"}`))
	_, pattern := server.mux.Handler(request)
	if pattern != "POST "+firewallIPValidatePath {
		t.Fatalf("路由未注册到预期 pattern：%q（期望 %q）", pattern, "POST "+firewallIPValidatePath)
	}
}

// TestHandleFirewallIPValidateIPv6 是端点主用例：IPv6 地址与网段返回 family=ipv6 +
// 归一化值；IPv4 仍按 ipv4 返回，不会被误标成 v6。
func TestHandleFirewallIPValidateIPv6(t *testing.T) {
	server := newTestServer()
	server.registerFirewallV6()
	cases := []struct {
		name       string
		ip         string
		wantStatus int
		wantFamily string
		wantNormal string
		wantCIDR   bool
	}{
		{"IPv6 地址", "2001:DB8:0:0::1", http.StatusOK, "ipv6", "2001:db8::1", false},
		{"IPv6 环回", "::1", http.StatusOK, "ipv6", "::1", false},
		{"IPv6 网段", "2001:db8:0:1::/64", http.StatusOK, "ipv6", "2001:db8:0:1::/64", true},
		{"IPv4 地址", "203.0.113.7", http.StatusOK, "ipv4", "203.0.113.7", false},
		{"IPv4 网段归一化", "10.1.2.3/8", http.StatusOK, "ipv4", "10.0.0.0/8", true},
		{"IPv4-mapped 按 v4 处理", "::ffff:203.0.113.7", http.StatusOK, "ipv4", "203.0.113.7", false},
		{"空值", "", http.StatusBadRequest, "", "", false},
		{"主机名", "example.com", http.StatusBadRequest, "", "", false},
		{"注入字符", "1.2.3.4;rm -rf /", http.StatusBadRequest, "", "", false},
		{"IPv4 前缀越界", "0.0.0.0/33", http.StatusBadRequest, "", "", false},
		{"IPv6 前缀越界", "2001:db8::/129", http.StatusBadRequest, "", "", false},
		{"IPv6 zone id", "fe80::1%eth0", http.StatusBadRequest, "", "", false},
		{"IPv4-mapped 网段", "::ffff:10.0.0.0/104", http.StatusBadRequest, "", "", false},
		{"IPv6 双压缩", "::1::2", http.StatusBadRequest, "", "", false},
		{"超长", strings.Repeat("1", 65), http.StatusBadRequest, "", "", false},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			body, err := json.Marshal(firewallIPValidateRequest{IP: testCase.ip})
			if err != nil {
				t.Fatal(err)
			}
			recorder := httptest.NewRecorder()
			server.mux.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, firewallIPValidatePath, strings.NewReader(string(body))))
			if recorder.Code != testCase.wantStatus {
				t.Fatalf("状态码 = %d，期望 %d；body=%s", recorder.Code, testCase.wantStatus, recorder.Body.String())
			}
			if testCase.wantStatus != http.StatusOK {
				var errBody errorBody
				if err := json.Unmarshal(recorder.Body.Bytes(), &errBody); err != nil {
					t.Fatalf("错误体不是 JSON: %v", err)
				}
				if errBody.Code != "E_INVALID" || len([]rune(errBody.Message)) < 8 {
					t.Fatalf("错误体不符合 {code:E_INVALID,message≥8 字}: %+v", errBody)
				}
				return
			}
			var check firewallIPCheck
			if err := json.Unmarshal(recorder.Body.Bytes(), &check); err != nil {
				t.Fatalf("结果不是 JSON: %v", err)
			}
			if !check.Valid || check.Family != testCase.wantFamily ||
				check.Normalized != testCase.wantNormal || check.CIDR != testCase.wantCIDR {
				t.Fatalf("校验结果不符：%+v（期望 family=%s normalized=%s cidr=%v）",
					check, testCase.wantFamily, testCase.wantNormal, testCase.wantCIDR)
			}
		})
	}
}

// TestValidateFirewallIPFamily 单独锁死地址族判据：只有 ParseIP 成功且 To4()==nil
// 才算 IPv6——这是前端 v6 标识与插件 allow6/deny6 选择的共同依据。
func TestValidateFirewallIPFamily(t *testing.T) {
	mustIPv6 := []string{"2001:db8::1", "fe80::1", "::", "::1", "2001:db8::/32"}
	for _, ip := range mustIPv6 {
		check, err := validateFirewallIP(ip)
		if err != nil {
			t.Fatalf("%s 应通过校验: %v", ip, err)
		}
		if check.Family != "ipv6" {
			t.Fatalf("%s 应判定为 ipv6，实际 %q", ip, check.Family)
		}
	}
	mustIPv4 := []string{"203.0.113.7", "10.0.0.0/8", "::ffff:203.0.113.7", "0.0.0.0/0"}
	for _, ip := range mustIPv4 {
		check, err := validateFirewallIP(ip)
		if err != nil {
			t.Fatalf("%s 应通过校验: %v", ip, err)
		}
		if check.Family != "ipv4" {
			t.Fatalf("%s 应判定为 ipv4，实际 %q", ip, check.Family)
		}
	}
}

// TestHandleFirewallIPValidateRejectsBadJSON 请求体不是 JSON 时回 400 E_INVALID，不 panic。
func TestHandleFirewallIPValidateRejectsBadJSON(t *testing.T) {
	server := newTestServer()
	server.registerFirewallV6()
	recorder := httptest.NewRecorder()
	server.mux.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, firewallIPValidatePath, strings.NewReader("not-json")))
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("状态码 = %d，期望 400；body=%s", recorder.Code, recorder.Body.String())
	}
	var errBody errorBody
	if err := json.Unmarshal(recorder.Body.Bytes(), &errBody); err != nil || errBody.Code != "E_INVALID" {
		t.Fatalf("错误体不符: %s", recorder.Body.String())
	}
}
