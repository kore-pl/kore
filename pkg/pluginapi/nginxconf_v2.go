package pluginapi

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// 本文件是内容策略 nginx.vhost.v2 的**唯一实现**（ADR-0068 §3.2 / §8 P1-K2）。
//
// 为什么需要 v2：site 的 vhost 走内核受控写 + `nginx.vhost.v1`，而 v1 **无条件拒绝
// include**（那是正确的：任意 include 可读任意 root 可读文件）。P1 需要 site 在每个
// `server {}` 内引入固定执行面文件，因此只能新增一个「v1 + 唯一固定 include」的策略
// 版本——而不是原地放宽已 accepted 的 v1（ADR-0068 §3.2 A3 否决理由）。
//
// 实现形状（ADR-0068 §3.2 末段）：**先做唯一固定 include 的提取与结构校验**，把该行
// 替换为空行后**委托 `ValidateNginxVHostFragment`**。v1 仍是其余全部规则（结构 / 指令
// allowlist / 参数形状无）的唯一真源；本文件只多一条契约：
//
//	include /etc/nginx/conf.d/kore-waf-*.inc;
//
//  1. 必须是 `server` 块的**直接子级**（depth 1）：顶层 / location / if 内一律不由本契约
//     剥离，交给 v1 以「无条件拒绝 include」拒掉；
//  2. 每个 server 块**恰好一次**（ADR-0068 §3.2 第 1 条：每个渲染出的 server，含
//     force_https 的 80→443 跳转 server，都必须引入执行面；§3.9 第 3 道门的覆盖度判据
//     「`.inc` dump 段数 == site vhost 的 `server {` 块数」只有在「每 server 一次」时成立，
//     所以「每文件一次」的另一种读法与覆盖度门自相矛盾——本实现取「每 server 一次」）；
//  3. 位置：在 listen / server_name / TLS 指令之后、root 之前，且早于该 server 内任何
//     return / rewrite（§3.2 第 2 条：nginx rewrite 模块按配置顺序执行，位置错了会出现
//     「跳转 server 不执行 WAF」）；
//  4. 字面量固定：三个 token 逐字等于 `include` / `/etc/nginx/conf.d/kore-waf-*.inc` / `;`，
//     无变量、无引号、无其它路径、独占一行（§3.2 第 3 条）。
//
// 不新增指令面：v2 的接受面 = v1 的接受面 + 这一行固定 include。任何「比 v1 更宽」的
// 改动（例如允许变量路径、允许第二条 include）都必须新开 ADR（§7#2 / §13.5#3）。

// NginxWAFP1IncludePath 是 WAF P1 执行面文件的固定 glob（ADR-0068 §3.2 / §13.1）。
//
// 导出是刻意的：site 插件（P1-S1）要渲染逐字相同的行，waf 插件（P1-W1）要按同一
// glob 写 `.inc` 文件——三处共用同一个字面量来源，避免「文档写 A、渲染写 B」。
const NginxWAFP1IncludePath = "/etc/nginx/conf.d/kore-waf-*.inc"

// NginxWAFP1IncludeDirective 是固定 include 行去掉缩进后的逐字形式。
const NginxWAFP1IncludeDirective = "include " + NginxWAFP1IncludePath + ";"

// nginxVHostV2Include 是一条已切分、等待判定是否属于固定契约的 include 指令。
type nginxVHostV2Include struct {
	line      int
	position  int
	depth     int
	server    int
	arguments []string
}

// nginxVHostV2Server 是一个 server 块的 include 与顺序锚点状态。
type nginxVHostV2Server struct {
	startLine       int
	includeLine     int
	includeCount    int
	includePosition int
	// lastHeaderPos 是 listen / server_name / ssl_* 指令中最靠后的 token 位置（-1 = 未出现）。
	lastHeaderPos int
	// firstRootPos / firstReturnPos / firstRewritePos 是最靠前的对应指令 token 位置（-1 = 未出现）。
	firstRootPos    int
	firstReturnPos  int
	firstRewritePos int
}

// nginxVHostV2Scan 是一次扫描的结果。
type nginxVHostV2Scan struct {
	servers  []nginxVHostV2Server
	includes []nginxVHostV2Include
}

// nginxVHostV2Scanner 持有 token 流与扫描结果。
type nginxVHostV2Scanner struct {
	tokens   []nginxToken
	position int
	scan     nginxVHostV2Scan
}

// ValidateNginxVHostV2Fragment 是内容策略 nginx.vhost.v2 的唯一实现。
//
// 顺序：UTF-8 → 词法（复用 nginxconf.go 的 tokenizer）→ 扫描 server/include 结构 →
// 剥离固定 include 行 → **委托 v1**（其余全部规则的唯一真源）→ v1 通过后再判 include
// 专属契约。先委托再判 include，是为了让 v1 的基础错误（缺分号 / 禁止指令 / 参数形状）
// 不被 include 检查掩盖。
func ValidateNginxVHostV2Fragment(content []byte, policy NginxPolicy) error {
	if !utf8.Valid(content) {
		return fmt.Errorf("nginx 片段必须是合法 UTF-8")
	}
	text := string(content)
	tokens, err := tokenizeNginx(text)
	if err != nil {
		return err
	}
	lines := strings.Split(text, "\n")
	scanner := &nginxVHostV2Scanner{tokens: tokens}
	if err := scanner.parseBlock(0, -1); err != nil {
		return err
	}
	stripped := make([]string, len(lines))
	copy(stripped, lines)
	for _, include := range scanner.scan.includes {
		if !isNginxWAFP1FixedInclude(include, lines) {
			// 非固定形态的 include 不剥离：交给 v1 以「无条件拒绝 include」拒掉，
			// 这样「任意 include」仍是 v1 的绝对真话，v2 没有放宽它。
			continue
		}
		server := &scanner.scan.servers[include.server]
		server.includeCount++
		if server.includeCount == 1 {
			server.includeLine = include.line
			server.includePosition = include.position
		}
		stripped[include.line-1] = ""
	}
	if err := ValidateNginxVHostFragment([]byte(strings.Join(stripped, "\n")), policy); err != nil {
		return err
	}
	for index := range scanner.scan.servers {
		if err := validateNginxVHostV2ServerInclude(&scanner.scan.servers[index]); err != nil {
			return err
		}
	}
	return nil
}

// isNginxWAFP1FixedInclude 判定一条 include 是否属于固定契约（三个 token 逐字 + 独占一行）。
func isNginxWAFP1FixedInclude(include nginxVHostV2Include, lines []string) bool {
	if include.depth != 1 || include.server < 0 {
		return false
	}
	if len(include.arguments) != 1 || include.arguments[0] != NginxWAFP1IncludePath {
		return false
	}
	if include.line < 1 || include.line > len(lines) {
		return false
	}
	return strings.Trim(lines[include.line-1], " \t") == NginxWAFP1IncludeDirective
}

// validateNginxVHostV2ServerInclude 判定单个 server 块的固定 include 契约（存在性 + 唯一性 + 位置）。
func validateNginxVHostV2ServerInclude(server *nginxVHostV2Server) error {
	if server.includeCount == 0 {
		return fmt.Errorf("nginx 片段第 %d 行的 server 块缺少固定 include `%s`（ADR-0068 §3.2：每个 server 块必须恰好一行，否则该 server 不受 WAF P1 保护）",
			server.startLine, NginxWAFP1IncludeDirective)
	}
	if server.includeCount > 1 {
		return fmt.Errorf("nginx 片段第 %d 行的 server 块出现 %d 次固定 include（首个在第 %d 行；每个 server 块恰好一次）",
			server.startLine, server.includeCount, server.includeLine)
	}
	// 第 2 条：listen / server_name / TLS 之后。
	if server.lastHeaderPos >= 0 && server.lastHeaderPos > server.includePosition {
		return fmt.Errorf("nginx 片段第 %d 行：固定 include 必须出现在 listen / server_name / TLS 指令之后（ADR-0068 §3.2 第 2 条）",
			server.includeLine)
	}
	// 第 2 条：root 之前。
	if server.firstRootPos >= 0 && server.firstRootPos < server.includePosition {
		return fmt.Errorf("nginx 片段第 %d 行：固定 include 必须在 root 之前（位置契约：server_name/TLS 之后、root 之前）",
			server.includeLine)
	}
	// 第 2 条：早于任何 return —— 否则跳转 server 的 return 会先短路，WAF 不执行。
	if server.firstReturnPos >= 0 && server.firstReturnPos < server.includePosition {
		return fmt.Errorf("nginx 片段第 %d 行：固定 include 必须早于该 server 内任何 return（否则 80→443 跳转 server 会短路 WAF）",
			server.includeLine)
	}
	// 第 2 条：早于任何 rewrite —— nginx rewrite 模块按配置顺序执行。
	if server.firstRewritePos >= 0 && server.firstRewritePos < server.includePosition {
		return fmt.Errorf("nginx 片段第 %d 行：固定 include 必须早于该 server 内任何 rewrite（nginx 按配置顺序执行 rewrite）",
			server.includeLine)
	}
	return nil
}

// parseBlock 解析一个块，serverIndex = -1 表示不在 server 块内。
//
// 只做**结构扫描**（块边界 / 指令 / server 归属 / 位置锚点），不判语义：允许/拒绝由
// v1 委托负责。这里唯一可能返回错误的结构问题是「块未闭合 / 多余 } / 缺 ;」——那同时
// 也是 v1 会报的错，提前返回只是让错误信息与本扫描器一致。
func (s *nginxVHostV2Scanner) parseBlock(depth int, serverIndex int) error {
	for {
		position := s.position
		token := s.next()
		switch token.kind {
		case nginxTokenEOF:
			if depth > 0 {
				return fmt.Errorf("nginx 片段第 %d 行：块未闭合（缺少 }）", token.line)
			}
			return nil
		case nginxTokenCloseBrace:
			if depth == 0 {
				return fmt.Errorf("nginx 片段第 %d 行：多余的 }", token.line)
			}
			return nil
		case nginxTokenSemicolon:
			return fmt.Errorf("nginx 片段第 %d 行：多余的 ;", token.line)
		case nginxTokenOpenBrace:
			return fmt.Errorf("nginx 片段第 %d 行：缺少块名", token.line)
		}
		name := token.value
		arguments := make([]string, 0, 4)
		for s.peek().kind == nginxTokenWord {
			if len(arguments) >= maxNginxArgs {
				// 参数过多的块/指令同样由 v1 报错；这里只防解析放大。
				return fmt.Errorf("nginx 片段第 %d 行：%s 的参数过多（最多 %d 项）", token.line, name, maxNginxArgs)
			}
			arguments = append(arguments, s.next().value)
		}
		switch s.peek().kind {
		case nginxTokenSemicolon:
			s.next()
			s.recordLeaf(depth, serverIndex, position, name, arguments, token.line)
		case nginxTokenOpenBrace:
			s.next()
			childServer := serverIndex
			if name == "server" && depth == 0 {
				s.scan.servers = append(s.scan.servers, nginxVHostV2Server{
					startLine:       token.line,
					lastHeaderPos:   -1,
					firstRootPos:    -1,
					firstReturnPos:  -1,
					firstRewritePos: -1,
				})
				childServer = len(s.scan.servers) - 1
			}
			if err := s.parseBlock(depth+1, childServer); err != nil {
				return err
			}
		case nginxTokenCloseBrace:
			return fmt.Errorf("nginx 片段第 %d 行：指令 %s 缺少 ;", token.line, name)
		case nginxTokenEOF:
			return fmt.Errorf("nginx 片段第 %d 行：指令 %s 未以 ; 或 { 结尾", token.line, name)
		}
	}
}

// recordLeaf 记录一条叶子指令：include 单列，其余按 server 归属记录位置锚点。
func (s *nginxVHostV2Scanner) recordLeaf(depth int, serverIndex int, position int, name string, arguments []string, line int) {
	if name == "include" {
		s.scan.includes = append(s.scan.includes, nginxVHostV2Include{
			line:      line,
			position:  position,
			depth:     depth,
			server:    serverIndex,
			arguments: append([]string(nil), arguments...),
		})
		return
	}
	if serverIndex < 0 {
		return
	}
	server := &s.scan.servers[serverIndex]
	switch name {
	case "listen", "server_name",
		"ssl_certificate", "ssl_certificate_key", "ssl_protocols", "ssl_ciphers",
		"ssl_prefer_server_ciphers", "ssl_session_cache", "ssl_session_timeout":
		server.lastHeaderPos = max(server.lastHeaderPos, position)
	case "root":
		server.firstRootPos = firstNginxVHostV2Position(server.firstRootPos, position)
	case "return":
		server.firstReturnPos = firstNginxVHostV2Position(server.firstReturnPos, position)
	case "rewrite":
		server.firstRewritePos = firstNginxVHostV2Position(server.firstRewritePos, position)
	}
}

// firstNginxVHostV2Position 维护「最靠前的位置」：-1 表示尚未出现。
func firstNginxVHostV2Position(current, position int) int {
	if current < 0 {
		return position
	}
	return min(current, position)
}

// next / peek 是带边界安全的位置推进（与 nginxconf.go 的 parser 同口径）。
func (s *nginxVHostV2Scanner) next() nginxToken {
	if s.position >= len(s.tokens) {
		return nginxToken{kind: nginxTokenEOF}
	}
	token := s.tokens[s.position]
	s.position++
	return token
}

func (s *nginxVHostV2Scanner) peek() nginxToken {
	if s.position >= len(s.tokens) {
		return nginxToken{kind: nginxTokenEOF}
	}
	return s.tokens[s.position]
}
