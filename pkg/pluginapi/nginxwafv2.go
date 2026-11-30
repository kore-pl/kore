package pluginapi

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// 本文件是内容策略 nginx.waf.v2 的**唯一实现**（ADR-0068 §3.3 / 附录 A 的 R2-*）。
//
// 上下文依据（ADR-0068 §1.2 F1/F6，2026-11-30 nginx:alpine 1.31.9 实测）：conf.d 的
// http include 是 `*.conf`，所以本策略的文件落在 http 上下文、`map` 合法，而
// `if` / `valid_referers` 在 http 非法（T2/T3）。P1 因此把「声明面」（本策略：受限
// map，把攻击者可控输入折叠成 0/1 布尔变量）与「执行面」（nginx.waf.server.v1：
// 裸布尔 if + 固定状态码）拆成两个策略、两个文件。
//
// 安全论证（§4.1 / §4.3 / §4.5）：
//  1. `map` 在配置期只在 master 内存建表——不做 I/O、不建共享内存、不加载代码；
//     唯一文件面是 map 的 `include` 子指令，已显式拒绝（§9 T6 证明 nginx 接受）。
//  2. 攻击者可控字符串（UA / Referer / URI）只作为 map 的**键输入被匹配**，永远不进入
//     任何指令参数；map 的输出只有字面量 0/1，没有字符串拼接点，因此不存在
//     「UA 注入 return/rewrite」的路径（§4.4）。
//  3. 匹配语法收窄到 K-RE（§3.5）：纯字面量 + 可选前导 `^` + 至多一个 `.*`。没有
//     反向引用 / 前后瞻 / 字符类 / alternation / 嵌套量词，**灾难性回溯不可构造**。
//     数量与长度都有界（≤4 map / ≤128 条 / 每条 ≤128B / 无锚定 ≤8 条）。
//  4. 不提供任何「命中即放行」分支：map 只产出 1（命中）或 0（未命中），放行是
//     「不命中」的默认语义，不是一条可配置规则。
//
// 残余风险（披露，不宣称 zero risk）：校验器与 nginx 词法若存在差一即可能绕过。本策略
// 用「逐行 + 单空格分隔 + 分号只在行尾 + 拒绝引号/续行/行内 #/块内空行」把差异面压到
// 最小；`nginx -t` 只是语法门（ADR-0068 §3.9 第 2 道门），不是安全门。

// MaxNginxWAFV2Maps 是单片段 map 块数上限（ADR-0068 §3.3 / §3.8；改值属协议变更）。
const MaxNginxWAFV2Maps = 4

// MaxNginxWAFV2Entries 是跨所有 map 的 pattern 条目总数上限（§3.8：128 条）。
const MaxNginxWAFV2Entries = 128

// MaxNginxWAFV2Unanchored 是无 `^` 的 pattern 上限（§3.8：无锚定是唯一「扫完整个输入」
// 的形态，8 条 × 8 KiB 输入 = 64 KiB 最坏字节扫描/请求，是**有界**成本）。
const MaxNginxWAFV2Unanchored = 8

// MaxNginxWAFV2PatternBytes 是单条 pattern 的字节上限（§3.5 K-06：≤128 字节）。
const MaxNginxWAFV2PatternBytes = 128

// nginxWAFV2MarkerPrefix 是首行 marker 的前缀（R2-LEX-08）。
//
// 只钉前缀而不钉整行：marker 是人读的生成标记，后缀（生成器名/版本说明）允许变化，
// 但它必须存在且必须在第 1 行——没有 marker 的片段无法证明由受控生成器产出。
const nginxWAFV2MarkerPrefix = "# kore-waf-p1-maps v1"

// nginxWAFV2TargetPattern 是目标变量形状（R2-MAP-02）：前缀 + 小写字母/数字/下划线。
var nginxWAFV2TargetPattern = regexp.MustCompile(`^\$kore_waf_[a-z0-9_]{1,32}$`)

// nginxWAFV2Map 是一段正在解析的 map 块状态。
type nginxWAFV2Map struct {
	line       int
	source     string
	target     string
	patterns   map[string]int
	entries    int
	hasDefault bool
}

// ValidateNginxWAFV2Fragment 是内容策略 nginx.waf.v2 的唯一实现。
//
// 校验顺序：marker → 逐行词法/结构（R2-LEX）→ map 头与目标变量唯一性（R2-MAP-01/02/05）
// → 条目文法与 K-RE（R2-MAP-03/04/06、R2-RE）→ 计数上限（R2-LEX-07、R2-RE-05）。
// 公共前置（大小 / UTF-8 / NUL / 控制字）由 ValidateFileWriteContent 负责，本函数不重复。
func ValidateNginxWAFV2Fragment(content []byte) error {
	if !utf8.Valid(content) {
		return fmt.Errorf("nginx.waf.v2 片段必须是合法 UTF-8")
	}
	lines := splitNginxP1Lines(string(content))
	if len(lines) == 0 {
		return fmt.Errorf("nginx.waf.v2 片段为空：第 1 行必须是 marker %q", nginxWAFV2MarkerPrefix)
	}
	if err := validateNginxP1Line(lines[0], 1, ContentPolicyNginxWAFV2); err != nil {
		return err
	}
	if !strings.HasPrefix(lines[0], nginxWAFV2MarkerPrefix) {
		return fmt.Errorf("nginx.waf.v2 片段第 1 行：必须是 marker %q（当前 %q）",
			nginxWAFV2MarkerPrefix+" ...", lines[0])
	}

	targets := make(map[string]int, MaxNginxWAFV2Maps)
	var current *nginxWAFV2Map
	maps := 0
	entries := 0
	unanchored := 0
	for index := 1; index < len(lines); index++ {
		lineNo := index + 1
		raw := lines[index]
		if err := validateNginxP1Line(raw, lineNo, ContentPolicyNginxWAFV2); err != nil {
			return err
		}
		// `}` 必须独占一行且列 0（R2-LEX-04）：先按「去掉行尾空白」判，保留列 0 要求。
		trimmedRight := strings.TrimRight(raw, " \t")
		trimmed := strings.Trim(trimmedRight, " \t")
		if current == nil {
			if trimmed == "" {
				continue
			}
			if strings.HasPrefix(trimmed, "#") {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：注释只允许首行的 marker（行内 # 与额外注释一律拒绝）", lineNo)
			}
			if maps >= MaxNginxWAFV2Maps {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：map 块数超过上限 %d", lineNo, MaxNginxWAFV2Maps)
			}
			block, err := parseNginxWAFV2Header(trimmed, lineNo)
			if err != nil {
				return err
			}
			// R2-MAP-05：目标变量同文件唯一。nginx 接受重复 map 且**后者覆盖前者**
			// （ADR-0068 §9 T12：-t exit 0、dump 两条定义、运行时后者生效），
			// 所以唯一性只能在内容层判——漏判会出现「文件写成功、规则被覆盖」的静默失效。
			if first, duplicate := targets[block.target]; duplicate {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：目标变量 %s 重复定义（首次定义在第 %d 行）——nginx 接受重复 map 且后者覆盖前者，必须在此拒绝",
					lineNo, block.target, first)
			}
			targets[block.target] = lineNo
			maps++
			current = block
			continue
		}
		if trimmed == "" {
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：map 块内不允许空行（空行只允许出现在块之间）", lineNo)
		}
		if trimmedRight == "}" {
			if current.entries == 0 {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：map 块 %s 至少需要一条 `~*<pattern> 1;` 条目（只有 default 的 map 无意义）",
					lineNo, current.target)
			}
			current = nil
			continue
		}
		if !current.hasDefault {
			// R2-MAP-03：default 0; 必须存在、恰好一次、且是第一条。
			if trimmed != "default 0;" {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：map 块的第一条必须是 `default 0;`（当前 %q）", lineNo, trimmed)
			}
			current.hasDefault = true
			continue
		}
		if strings.HasPrefix(trimmed, "default") {
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：`default 0;` 只允许出现一次且必须是第一条", lineNo)
		}
		pattern, err := parseNginxWAFV2Entry(trimmed, lineNo)
		if err != nil {
			return err
		}
		if first, duplicate := current.patterns[pattern]; duplicate {
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：同一 map 内 pattern %q 重复（首次在第 %d 行）", lineNo, pattern, first)
		}
		current.patterns[pattern] = lineNo
		current.entries++
		entries++
		if entries > MaxNginxWAFV2Entries {
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：条目总数超过上限 %d 条", lineNo, MaxNginxWAFV2Entries)
		}
		if !strings.HasPrefix(pattern, "^") {
			unanchored++
			if unanchored > MaxNginxWAFV2Unanchored {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：无 `^` 的 pattern 超过上限 %d 条（无锚定 pattern 会扫描整个输入）", lineNo, MaxNginxWAFV2Unanchored)
			}
		}
	}
	if current != nil {
		return fmt.Errorf("nginx.waf.v2 片段第 %d 行：map 块未闭合（缺少 }）", current.line)
	}
	if maps == 0 {
		return fmt.Errorf("nginx.waf.v2 片段至少需要一个 map 块")
	}
	return nil
}

// splitNginxP1Lines 按 `\n` 切行并去掉「文件末尾换行」造成的空尾元素。
//
// 显式选择：只去掉恰好一个尾部空元素（即最后一个 `\n` 之后的位置），不是 TrimRight——
// 末尾多出的空行仍按「块外空行」参与规则判定，校验器看到的行号与编辑器一致。
func splitNginxP1Lines(text string) []string {
	lines := strings.Split(text, "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

// validateNginxP1Line 是两种 P1 片段共用的行级前置（ADR-0068 §3.3 / §3.4 同口径）：
// CR 显式拒绝（不静默归一，沿用 ADR-0062 I-06）、单行 ≤512 字符。
func validateNginxP1Line(rawLine string, lineNo int, policy string) error {
	if strings.Contains(rawLine, "\r") {
		return fmt.Errorf("%s 片段第 %d 行：不允许 CR（CRLF 请改为 LF）", policy, lineNo)
	}
	if utf8.RuneCountInString(rawLine) > maxNginxWAFLineRunes {
		return fmt.Errorf("%s 片段第 %d 行：单行超过 %d 个字符", policy, lineNo, maxNginxWAFLineRunes)
	}
	return nil
}

// parseNginxWAFV2Header 解析 `map $<源变量> $<目标变量> {`（R2-LEX-04 / R2-MAP-01 / 02）。
//
// 用**单空格** split 而不是通用分词：canonical 头恰好 4 段，多一个空格就会多出空段
// 而报错——这让「校验器看到的 token 边界」与「nginx 看到的」保持同一形状。
func parseNginxWAFV2Header(trimmed string, lineNo int) (*nginxWAFV2Map, error) {
	fields := strings.Split(trimmed, " ")
	if len(fields) != 4 || fields[0] != "map" || fields[3] != "{" {
		return nil, fmt.Errorf("nginx.waf.v2 片段第 %d 行：map 头必须是 `map $<源变量> $<目标变量> {`（单空格分隔、`{` 在行尾，当前 %q）",
			lineNo, trimmed)
	}
	if !isNginxWAFV2SourceVar(fields[1]) {
		return nil, fmt.Errorf("nginx.waf.v2 片段第 %d 行：源变量 %q 不在白名单 {$http_user_agent, $http_referer, $request_uri} 内（R2-MAP-01）",
			lineNo, fields[1])
	}
	if !nginxWAFV2TargetPattern.MatchString(fields[2]) {
		return nil, fmt.Errorf("nginx.waf.v2 片段第 %d 行：目标变量 %q 形状非法（必须匹配 ^\\$kore_waf_[a-z0-9_]{1,32}$，R2-MAP-02）",
			lineNo, fields[2])
	}
	return &nginxWAFV2Map{
		line:     lineNo,
		source:   fields[1],
		target:   fields[2],
		patterns: make(map[string]int, 8),
	}, nil
}

// isNginxWAFV2SourceVar 是源变量白名单（逐字，R2-MAP-01）。
//
// 只放三个「内容型」请求输入：UA / Referer / URI。它们都不可能被用来选择 server 或
// 改变请求去向，只能被折叠成布尔值。`$host` / `$remote_addr` 等刻意不在内：UA/Referer 的
// 攻击者可控性最强，而地址类变量属 P0/nft 面（ADR-0068 §4.3 拒绝 geo 的同一理由）。
func isNginxWAFV2SourceVar(token string) bool {
	switch token {
	case "$http_user_agent", "$http_referer", "$request_uri":
		return true
	default:
		return false
	}
}

// parseNginxWAFV2Entry 解析 `~*<pattern> 1;` 并校验 K-RE（R2-MAP-04 / R2-RE）。
//
// 只允许 `~*`（大小写不敏感）：`~`（区分大小写）与精确匹配（无前缀）都被拒绝——
// 前者会让规则随 UA 大小写漏匹配，后者会把「子串扫描」变成「整值相等」，语义漂移。
func parseNginxWAFV2Entry(trimmed string, lineNo int) (string, error) {
	fields := strings.Split(trimmed, " ")
	if len(fields) != 2 || !strings.HasPrefix(fields[0], "~*") || fields[1] != "1;" {
		return "", fmt.Errorf("nginx.waf.v2 片段第 %d 行：条目必须是 `~*<pattern> 1;`（单空格分隔、值只允许字面量 1、分号在行尾；当前 %q）",
			lineNo, trimmed)
	}
	pattern := strings.TrimPrefix(fields[0], "~*")
	if err := validateNginxWAFV2Pattern(pattern, lineNo); err != nil {
		return "", err
	}
	return pattern, nil
}

// validateNginxWAFV2Pattern 校验 K-RE（ADR-0068 §3.5 / R2-RE-01..08）。
//
// 判据（逐字节线性扫描，无回溯、无编译）：
//   - 只允许 ASCII 可打印字符（0x21..0x7e），因此空白/非 ASCII/控制字一律拒绝（K-01/R2-RE-07）；
//   - 禁用 `"` `'` `#` `;` `{` `}` `%`（注入面，§3.7(b)）；
//   - 可选的前导 `^` 是唯一允许的未转义锚点，其余 `^` 一律拒（K-02/R2-RE-08）；
//   - 元字符必须转义，转义白名单限定 `\. \^ \$ \| \? \* \+ \( \) \[ \] \{ \} \\`（K-03/K-04）；
//   - 裸 `.` 只允许作为 `.*` 的一部分（单独出现等于「任意字符」，会破坏字面量语义，§10.3 注）；
//   - `.*` 至多一个，且它**前后每一段连续字面量都 ≥4 字符**（K-05/K-06）：
//     「≥4」是「pattern 必须有实际特征」的量化判据，`a` / `ab` 这类无意义 pattern 被拒；
//     同时也让 `^.*x` 这种「假锚定」形态被拒（锚定前缀不能为空）。
func validateNginxWAFV2Pattern(pattern string, lineNo int) error {
	if pattern == "" {
		return fmt.Errorf("nginx.waf.v2 片段第 %d 行：pattern 不能为空", lineNo)
	}
	if len(pattern) > MaxNginxWAFV2PatternBytes {
		return fmt.Errorf("nginx.waf.v2 片段第 %d 行：pattern 超过 %d 字节（当前 %d）",
			lineNo, MaxNginxWAFV2PatternBytes, len(pattern))
	}
	start := 0
	if strings.HasPrefix(pattern, "^") {
		start = 1
	}
	// literal 是「自上一个 `.*`（或 pattern 开头）以来累积的连续字面量长度」。
	literal := 0
	starSeen := false
	for index := start; index < len(pattern); {
		char := pattern[index]
		if char < 0x21 || char > 0x7e {
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：pattern 第 %d 个字节 %#x 不是 ASCII 可打印字符（禁止空白/控制字/非 ASCII）",
				lineNo, index+1, char)
		}
		switch char {
		case '"', '\'', '#', ';', '{', '}', '%':
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：pattern 禁止出现 %q（引号/行内 #/分号/块字符/百分号属注入面）",
				lineNo, string(char))
		}
		if char == '\\' {
			if index+1 >= len(pattern) {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：pattern 以裸转义符结尾", lineNo)
			}
			escaped := pattern[index+1]
			if !isNginxWAFV2Escapable(escaped) {
				return fmt.Errorf("nginx.waf.v2 片段第 %d 行：转义 %q 不在白名单内（只允许 \\. \\^ \\$ \\| \\? \\* \\+ \\( \\) \\[ \\] \\{ \\} \\\\，K-04）",
					lineNo, string(pattern[index:index+2]))
			}
			literal++
			index += 2
			continue
		}
		if char == '.' {
			if index+1 < len(pattern) && pattern[index+1] == '*' {
				if starSeen {
					return fmt.Errorf("nginx.waf.v2 片段第 %d 行：pattern 至多允许一个 `.*`（K-05）", lineNo)
				}
				if literal < 4 {
					return fmt.Errorf("nginx.waf.v2 片段第 %d 行：`.*` 之前的连续字面量只有 %d 个字符（要求 ≥4，K-06）",
						lineNo, literal)
				}
				starSeen = true
				literal = 0
				index += 2
				continue
			}
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：裸 `.` 是正则元字符（任意字符），必须写成 `\\.`——只有 `.*` 里的 `.*` 合法",
				lineNo)
		}
		if isNginxWAFV2Metachar(char) {
			return fmt.Errorf("nginx.waf.v2 片段第 %d 行：正则元字符 %q 不允许（K-RE 只允许字面量 + 可选前导 ^ + 至多一个 .*；元字符需按白名单转义）",
				lineNo, string(char))
		}
		literal++
		index++
	}
	if literal < 4 {
		return fmt.Errorf("nginx.waf.v2 片段第 %d 行：pattern 末尾的连续字面量只有 %d 个字符（要求 ≥4，K-06）", lineNo, literal)
	}
	return nil
}

// isNginxWAFV2Escapable 是转义白名单（K-04）：只有正则元字符与自己可被转义成字面量。
func isNginxWAFV2Escapable(char byte) bool {
	switch char {
	case '.', '^', '$', '|', '?', '*', '+', '(', ')', '[', ']', '{', '}', '\\':
		return true
	default:
		return false
	}
}

// isNginxWAFV2Metachar 判定「未转义的正则元字符」（`^ . *` 与转义符在调用点单独处理）。
func isNginxWAFV2Metachar(char byte) bool {
	switch char {
	case '^', '$', '|', '?', '*', '+', '(', ')', '[', ']':
		return true
	default:
		return false
	}
}
