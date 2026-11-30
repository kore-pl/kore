package pluginapi

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// 本文件是内容策略 nginx.waf.server.v1 的**唯一实现**（ADR-0068 §3.4 / 附录 B 的 RS-*）。
//
// 上下文依据（ADR-0068 §1.2 F2/F3，实测）：`if` 与 `valid_referers` 只在 server/location
// 上下文合法，放在 conf.d（http）会让 `nginx -t` 直接 exit 1。本策略的文件因此是
// **执行面**：由 site 在每个 `server {}` 内用固定 include 引入（`kore-waf-*.inc`，
// 后缀刻意不是 `.conf`，避免被 http 的 `*.conf` 自动 include，见 ADR-0068 §9 T15）。
//
// 安全论证（§4.1 / §4.2）：
//  1. `if` 只测**裸布尔变量**：`$kore_waf_*`（由 nginx.waf.v2 的 map 产出）或
//     `$invalid_referer`（由 `valid_referers` 设置）。攻击者数据全部在 map 里被消化成
//     0/1，`if` 看到的只有两个常量——没有「把 UA 送进每请求正则」的面（§9 T10 证明
//     nginx 接受 `if ($http_user_agent ~ ...)`，必须由策略拒绝）。
//  2. `return` 只允许字面状态码 403 / 444：没有 URL（开放重定向面）也没有文本
//     （反射面）。`444` 是 nginx 特有的「不回包直接关连接」。
//  3. `if` 体内只允许一条 `return`：`rewrite` / `set` / `break` / `add_header` /
//     `try_files` / `proxy_pass` / 任何嵌套块一律拒绝（§9 T11 证明 nginx 接受 `if{rewrite}`）。
//  4. `valid_referers` 只接受主机名形（含 `*.` 通配），拒绝 `~` 正则（§9 T9 证明 nginx
//     接受）、IP、端口、scheme、路径、引号、变量——它只解析 Referer 的 host 部分并设置
//     `$invalid_referer`，不把 Referer 写回任何指令参数或响应。
//
// 语义（披露）：server 级 `if` 处于 server rewrite 阶段、location 选择之前，`return`
// 会短路所有 location——规则对该 server 的**全部请求**生效，且无法被 location 里的配置
// 撤销。这也是「ACME 路径在 P1 无法豁免」的原因（ADR-0068 §4.6）。

// MaxNginxWAFServerIfs 是 if 块上限（ADR-0068 §3.4 / §3.8；改值属协议变更）。
const MaxNginxWAFServerIfs = 8

// MaxNginxWAFServerDirectives 是顶层指令数上限：1 条 valid_referers + 8 个 if。
const MaxNginxWAFServerDirectives = 9

// MaxNginxWAFServerRefererDomains 是 valid_referers 的域名上限（§3.6：≤32 个）。
const MaxNginxWAFServerRefererDomains = 32

// nginxWAFServerMarkerPrefix 是首行 marker 的前缀（RS-LEX-05）。
const nginxWAFServerMarkerPrefix = "# kore-waf-p1-server v1"

// nginxWAFServerReturnPrefix 是 if 体内 `return` 的规范前缀（4 空格缩进，RS-IF-02）。
const nginxWAFServerReturnPrefix = "    return "

// 三个形状：
var (
	// nginxWAFServerIfHeaderPattern 是 if 头：`if ($<var>) {`（裸变量、单空格、`{` 在行尾）。
	// 任何 `=` / `!=` / `~` / `~*` / `!~` / 字面量 / 括号运算 / `-f` `-e` 文件测试都
	// 不会被这个形状匹配到（RS-IF-03）。
	nginxWAFServerIfHeaderPattern = regexp.MustCompile(`^if \(\$([A-Za-z0-9_]+)\) \{$`)
	// nginxWAFServerVariablePattern 是允许出现在 if 条件里的自定义变量形状：
	// 与 nginx.waf.v2 的目标变量同形（`^kore_waf_[a-z0-9_]{1,32}$`，不含 `$`）。
	nginxWAFServerVariablePattern = regexp.MustCompile(`^kore_waf_[a-z0-9_]{1,32}$`)
	// nginxWAFServerHostPattern 是 §3.6 的主机名文法（全小写 ASCII、标签 1..63、
	// 不以 `-` 开头/结尾、至少两级）。
	nginxWAFServerHostPattern = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$`)
)

// nginxWAFServerIf 是正在解析的 if 块状态。
type nginxWAFServerIf struct {
	variable  string
	line      int
	sawReturn bool
}

// ValidateNginxWAFServerFragment 是内容策略 nginx.waf.server.v1 的唯一实现。
//
// 校验顺序：marker → 逐行词法/结构（RS-LEX）→ if 形态与体（RS-IF）→ valid_referers
// （RS-REF）→ 配对与总数（RS-IF-05/06、RS-STR-01）。公共前置（大小 / UTF-8 / NUL /
// 控制字）由 ValidateFileWriteContent 负责，本函数不重复。
func ValidateNginxWAFServerFragment(content []byte) error {
	if !utf8.Valid(content) {
		return fmt.Errorf("nginx.waf.server.v1 片段必须是合法 UTF-8")
	}
	lines := splitNginxP1Lines(string(content))
	if len(lines) == 0 {
		return fmt.Errorf("nginx.waf.server.v1 片段为空：第 1 行必须是 marker %q", nginxWAFServerMarkerPrefix)
	}
	if err := validateNginxP1Line(lines[0], 1, ContentPolicyNginxWAFServer); err != nil {
		return err
	}
	if !strings.HasPrefix(lines[0], nginxWAFServerMarkerPrefix) {
		return fmt.Errorf("nginx.waf.server.v1 片段第 1 行：必须是 marker %q（当前 %q）",
			nginxWAFServerMarkerPrefix+" ...", lines[0])
	}

	var current *nginxWAFServerIf
	variables := make(map[string]int, MaxNginxWAFServerIfs)
	refererLine := 0
	directives := 0
	for index := 1; index < len(lines); index++ {
		lineNo := index + 1
		raw := lines[index]
		if err := validateNginxP1Line(raw, lineNo, ContentPolicyNginxWAFServer); err != nil {
			return err
		}
		// `}` 必须独占一行且列 0（RS-IF-02）：按「去掉行尾空白」判，保留列 0 要求。
		trimmedRight := strings.TrimRight(raw, " \t")
		trimmed := strings.Trim(trimmedRight, " \t")
		if current != nil {
			if trimmedRight == "}" {
				if !current.sawReturn {
					return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 块（第 %d 行）缺少体指令 `    return 403|444;`",
						lineNo, current.line)
				}
				current = nil
				continue
			}
			if trimmed == "" {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 块内不允许空行（空行只允许出现在块之间）", lineNo)
			}
			if current.sawReturn {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 体内只允许一条 `return`（禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块）", lineNo)
			}
			if !strings.HasPrefix(trimmedRight, nginxWAFServerReturnPrefix) {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 体内只允许 `    return <403|444>;`（4 空格缩进；禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块，当前 %q）",
					lineNo, trimmed)
			}
			status := strings.TrimPrefix(trimmedRight, nginxWAFServerReturnPrefix)
			if !strings.HasSuffix(status, ";") || strings.Count(status, ";") != 1 {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：`return` 必须以单个 `;` 结尾（当前 %q）", lineNo, trimmed)
			}
			status = strings.TrimSuffix(status, ";")
			switch status {
			case "403", "444":
			default:
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：`return` 只允许 403 / 444 且不得带参数（URL 形式是开放重定向面、文本形式是反射面，当前 %q）",
					lineNo, status)
			}
			current.sawReturn = true
			continue
		}

		if trimmed == "" {
			continue
		}
		if trimmedRight == "}" {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：多余的 }", lineNo)
		}
		if strings.HasPrefix(trimmed, "#") {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：注释只允许首行的 marker（行内 # 与额外注释一律拒绝）", lineNo)
		}
		if strings.HasPrefix(trimmedRight, "if ") {
			if len(variables) >= MaxNginxWAFServerIfs {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 块数超过上限 %d", lineNo, MaxNginxWAFServerIfs)
			}
			matches := nginxWAFServerIfHeaderPattern.FindStringSubmatch(trimmedRight)
			if matches == nil {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 %q）",
					lineNo, trimmed)
			}
			variable := matches[1]
			if err := validateNginxWAFServerVariable(variable, lineNo); err != nil {
				return err
			}
			// RS-IF-05：同一变量至多一个 if（重复变量意味着其中一条永远不可达）。
			if first, duplicate := variables[variable]; duplicate {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：变量 $%s 重复出现在多个 if 中（首次在第 %d 行）",
					lineNo, variable, first)
			}
			variables[variable] = lineNo
			directives++
			if directives > MaxNginxWAFServerDirectives {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：顶层指令数超过上限 %d", lineNo, MaxNginxWAFServerDirectives)
			}
			current = &nginxWAFServerIf{variable: variable, line: lineNo}
			continue
		}
		if strings.HasPrefix(trimmedRight, "valid_referers ") {
			if refererLine != 0 {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 至多 1 条（首次在第 %d 行）", lineNo, refererLine)
			}
			if err := validateNginxWAFServerReferers(trimmedRight, lineNo); err != nil {
				return err
			}
			refererLine = lineNo
			directives++
			if directives > MaxNginxWAFServerDirectives {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：顶层指令数超过上限 %d", lineNo, MaxNginxWAFServerDirectives)
			}
			continue
		}
		name := firstNginxP1Field(trimmed)
		if name == "return" {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：return 只允许出现在 if 块内（顶层 return 会无条件短路，不属于 P1 执行面）", lineNo)
		}
		if reason := validateNginxDenied(name); reason != "" {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：无条件拒绝 %s —— %s", lineNo, name, reason)
		}
		return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：指令 %q 不在 allowlist 内（只允许 valid_referers 与 if）", lineNo, name)
	}
	if current != nil {
		return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 块未闭合（缺少 }）", current.line)
	}
	if len(variables) == 0 {
		return fmt.Errorf("nginx.waf.server.v1 片段至少需要一个 if 块（只有 valid_referers 的片段没有执行面）")
	}
	// RS-IF-06 配对：`$invalid_referer` 与 `valid_referers` 必须成对出现。
	// 反向缺 consumer 属生成器 bug（写了白名单却没有 if 消费），也必须拒绝而不是静默。
	invalidLine := variables["invalid_referer"]
	if invalidLine != 0 && refererLine == 0 {
		return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if ($invalid_referer) 必须与 valid_referers 配对（当前没有 valid_referers）", invalidLine)
	}
	if refererLine != 0 && invalidLine == 0 {
		return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 存在但缺少 `if ($invalid_referer)` consumer（指令无消费者属生成器 bug）", refererLine)
	}
	return nil
}

// validateNginxWAFServerVariable 校验 if 条件里的变量名（RS-IF-03）。
//
// 只允许两种：map 产出的 `kore_waf_*` 布尔变量，或 nginx 内建的 `$invalid_referer`。
// 其它变量（`$http_user_agent` / `$request_uri` / `$host` …）一律拒绝——它们是「把攻击者
// 数据送进指令条件」的入口，P1 的设计前提是「匹配只在 map 里发生」。
func validateNginxWAFServerVariable(variable string, lineNo int) error {
	if variable == "invalid_referer" {
		return nil
	}
	if nginxWAFServerVariablePattern.MatchString(variable) {
		return nil
	}
	return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：if 条件只允许裸变量 $kore_waf_<...> 或 $invalid_referer（当前 $%s）",
		lineNo, variable)
}

// validateNginxWAFServerReferers 校验 `valid_referers [none] [blocked] [server_names] <域名>...;`
// （RS-REF-01..05 / ADR-0068 §3.6）。
//
// 关键字顺序固定 none → blocked → server_names，各至多一次；域名只允许主机名形或
// `*.` 前缀的主机名形，全小写 ASCII、至少两级、去重、≤32 个。拒绝 `~` 正则、IP、端口、
// scheme、路径、引号与变量。
func validateNginxWAFServerReferers(trimmedRight string, lineNo int) error {
	if !strings.HasSuffix(trimmedRight, ";") || strings.Count(trimmedRight, ";") != 1 {
		return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 必须以单个 `;` 结尾", lineNo)
	}
	body := strings.TrimSuffix(strings.TrimPrefix(trimmedRight, "valid_referers "), ";")
	if body == "" {
		return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 至少需要 1 个参数（none / blocked / server_names / 域名）", lineNo)
	}
	keywordPhase := map[string]int{"none": 1, "blocked": 2, "server_names": 3}
	phase := 0
	domains := make(map[string]int, 8)
	for _, field := range strings.Split(body, " ") {
		if field == "" {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 的参数之间必须是单个空格", lineNo)
		}
		if want, isKeyword := keywordPhase[field]; isKeyword {
			if phase >= 4 {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：关键字 %q 必须出现在域名之前", lineNo, field)
			}
			if want <= phase {
				return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：关键字顺序固定 none → blocked → server_names 且各至多一次（当前 %q 重复或乱序）", lineNo, field)
			}
			phase = want
			continue
		}
		phase = 4
		if strings.HasPrefix(field, "~") {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 不接受正则形式 %q（§9 T9 证明 nginx 接受，必须由策略拒绝）", lineNo, field)
		}
		host := field
		if strings.HasPrefix(host, "*.") {
			host = host[2:]
		}
		if !nginxWAFServerHostPattern.MatchString(host) {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：域名 %q 形状非法（只允许全小写主机名或 `*.` 前缀的主机名；禁止裸 * / IP / 端口 / scheme / 路径 / 引号 / 变量）",
				lineNo, field)
		}
		// host 文法本身接受纯数字标签（`1.2.3.4` 也满足「≥2 级 + 标签形」），
		// 但 RS-REF-04 明确禁止 IP：全数字标签的「域名」按 IP 拒绝。
		if isNginxWAFServerNumericLabels(host) {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 不接受 IP 地址 %q（只允许主机名）", lineNo, field)
		}
		if first, duplicate := domains[field]; duplicate {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：域名 %q 重复（首次在第 %d 行）", lineNo, field, first)
		}
		domains[field] = lineNo
		if len(domains) > MaxNginxWAFServerRefererDomains {
			return fmt.Errorf("nginx.waf.server.v1 片段第 %d 行：valid_referers 域名数超过上限 %d", lineNo, MaxNginxWAFServerRefererDomains)
		}
	}
	return nil
}

// isNginxWAFServerNumericLabels 判定「所有标签都是纯数字」——即 IPv4 字面量（RS-REF-04）。
func isNginxWAFServerNumericLabels(host string) bool {
	for _, label := range strings.Split(host, ".") {
		if label == "" {
			return false
		}
		for _, char := range label {
			if char < '0' || char > '9' {
				return false
			}
		}
	}
	return true
}

// firstNginxP1Field 返回一行里第一个空白分隔的 token（仅用于错误信息点名指令）。
func firstNginxP1Field(line string) string {
	if index := strings.IndexAny(line, " \t"); index >= 0 {
		return line[:index]
	}
	return line
}
