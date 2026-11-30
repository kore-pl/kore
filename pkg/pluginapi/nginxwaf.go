package pluginapi

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// 本文件是 nginx WAF 片段的内容策略 nginx.waf.v1 的**唯一实现**（ADR-0062 §3.2 / 附录 A）。
//
// 为什么需要独立策略：L7 CC 限速只需要 http 上下文的 `limit_req_zone` / `limit_req` /
// `limit_req_status`，而 `nginx.vhost.v1` 把 `limit_req_zone` / `limit_conn_zone` 当作
// 「共享内存 / 全局状态」无条件拒绝（nginxconf.go 的 DeniedNginxDirectives）；ADR-0052
// §7#2 又明令禁止直接放开 site 的 allowlist。因此新类目 `nginx.waf.conf.d` + 新策略
// `nginx.waf.v1` 是唯一合规路径，与 ADR-0060 给 sshd 加 drop-in 类目完全同构。
//
// 与 `nginx.vhost.v1` 的关键差异（ADR-0062 §3.2）：
//  1. 不允许任何块——片段只允许顶层叶子指令（没有 server / location / if）；
//  2. allowlist 只有 6 条限流指令，参数形状是本策略自己的收窄（nginx 本身接受更宽形态，
//     见 ADR-0062 §9.2「语法面 ≠ 策略面」——`nginx -t` 兜不住，必须在文本层判）；
//  3. 片段必须自包含：`limit_req` / `limit_conn` 引用的 zone 必须在同一片段内定义
//     （判存在性，不判行号先后——nginx 对同文件后定义实测 exit 0）。
//
// 安全论证（ADR-0062 §3.2）：本策略不引入任何「能在 root 进程内产生副作用」的指令——
// `limit_*_zone` 只是有界（≤16m）共享内存区声明；`limit_req` / `limit_conn` 只对已有
// 请求计数做判定；`*_status` 只改返回码。与 `access_log`（root 打开任意文件）/
// `perl_*`、`lua_*`（root 执行代码）/ `dav_*`（worker 任意写盘）是完全不同的危害类。
//
// 残余风险（必须披露，不宣称消灭）：allowlist 的 token 化若与 nginx 实际解析存在差一
// 即可能绕过；本策略用「分号只允许行尾 + 拒绝引号/续行/块/注入」把差异面压到最小，
// 但不宣称 zero risk（ADR-0062 §5 #4）。`nginx -t` 只是语法门，不是安全门。

// MaxNginxWAFDirectives 是单片段指令数上限（ADR-0062 R-LEX-07；改值属协议变更）。
const MaxNginxWAFDirectives = 8

// 解析器结构上限（协议常量；改值须新开 ADR 复审，ADR-0062 §6）。
const (
	// maxNginxWAFLineRunes 是单行字符数上限（R-LEX-05）。
	maxNginxWAFLineRunes = 512
	// maxNginxWAFTokenRunes 是单个 token 字符数上限（R-LEX-05）。
	maxNginxWAFTokenRunes = 128
	// nginxWAFMaxZoneBytes 是 zone 共享内存大小上限 16m（R-DIR-01）。
	nginxWAFMaxZoneBytes = 16 * 1024 * 1024
	// nginxWAFMinRate / nginxWAFMaxRate 是 limit_req_zone 的 rate 范围（r/s 或 r/m）。
	nginxWAFMinRate = 1
	nginxWAFMaxRate = 1000
	// nginxWAFMaxBurst 是 limit_req 的 burst 上限。
	nginxWAFMaxBurst = 1000
	// nginxWAFMaxConn 是 limit_conn 的并发数上限。
	nginxWAFMaxConn = 10000
)

// nginxWAFAllowlistText 是错误信息里的允许清单（与 nginxWAFDirectiveSet 同源维护）。
const nginxWAFAllowlistText = "limit_req_zone / limit_conn_zone / limit_req / limit_conn / limit_req_status / limit_conn_status"

var (
	// nginxWAFZoneNamePattern 是 zone 名的唯一形状：kore_waf_ 前缀 + 小写字母/数字/下划线。
	nginxWAFZoneNamePattern = regexp.MustCompile(`^kore_waf_[a-z0-9_]{1,32}$`)
	// nginxWAFSizePattern 是 nginx size 写法（十进制 + 可选 k/m 单位）。
	nginxWAFSizePattern = regexp.MustCompile(`^([0-9]{1,10})([kKmM]?)$`)
	// nginxWAFRatePattern 是 rate 写法：只允许 r/s 与 r/m（r/h 被 nginx 拒绝，本策略同向）。
	nginxWAFRatePattern = regexp.MustCompile(`^([0-9]{1,4})r/[sm]$`)
	// nginxWAFCountPattern 是 burst / limit_conn 数量的 ASCII 十进制写法（拒 +、-、小数）。
	nginxWAFCountPattern = regexp.MustCompile(`^[0-9]{1,5}$`)
)

// nginxWAFDirectiveSet 是 allowlist 的**唯一真源**（ADR-0062 §8.2 的 6 条指令）。
//
// 注意：共享的 DeniedNginxDirectives 里仍有 `limit_req_zone` / `limit_conn_zone`
// （那是 nginx.vhost.v1 的口径：site 不需要共享内存）。本策略先按 allowlist 放行这
// 6 条，只对 allowlist 之外的指令套用显式拒绝清单——不能反过来先查共享拒绝清单。
var nginxWAFDirectiveSet = map[string]struct{}{
	"limit_req_zone":    {},
	"limit_conn_zone":   {},
	"limit_req":         {},
	"limit_conn":        {},
	"limit_req_status":  {},
	"limit_conn_status": {},
}

// nginxWAFDirective 是一条已切分、尚未做逐指令规则校验的指令（line 用于错误定位）。
type nginxWAFDirective struct {
	name string
	args []string
	line int
}

// ValidateNginxWAFFragment 是内容策略 nginx.waf.v1 的唯一实现。
//
// 校验顺序：词法/结构（parseNginxWAFDirectives）→ 逐指令参数形状（含 zone 定义收集
// 与重名检测）→ 至少一条 limit_req → 引用存在性（自包含）。公共前置（大小 / UTF-8 /
// NUL / 控制字）由 ValidateFileWriteContent 负责，本函数不重复实现（ADR-0062 §3.2）。
func ValidateNginxWAFFragment(content []byte) error {
	if !utf8.Valid(content) {
		return fmt.Errorf("nginx WAF 片段必须是合法 UTF-8")
	}
	directives, err := parseNginxWAFDirectives(string(content))
	if err != nil {
		return err
	}
	if len(directives) == 0 {
		return fmt.Errorf("nginx WAF 片段至少需要一条指令（当前只有空行或注释）")
	}
	reqZones := make(map[string]int, 2)
	connZones := make(map[string]int, 2)
	limitReqCount := 0
	for _, directive := range directives {
		switch directive.name {
		case "limit_req_zone":
			name, err := validateNginxWAFReqZone(directive)
			if err != nil {
				return err
			}
			if first, duplicate := reqZones[name]; duplicate {
				return fmt.Errorf("nginx WAF 片段第 %d 行：zone %q 重复定义（首次定义在第 %d 行）",
					directive.line, name, first)
			}
			reqZones[name] = directive.line
		case "limit_conn_zone":
			name, err := validateNginxWAFConnZone(directive)
			if err != nil {
				return err
			}
			if first, duplicate := connZones[name]; duplicate {
				return fmt.Errorf("nginx WAF 片段第 %d 行：zone %q 重复定义（首次定义在第 %d 行）",
					directive.line, name, first)
			}
			connZones[name] = directive.line
		case "limit_req":
			if err := validateNginxWAFReq(directive); err != nil {
				return err
			}
			limitReqCount++
		case "limit_conn":
			if err := validateNginxWAFConn(directive); err != nil {
				return err
			}
		case "limit_req_status", "limit_conn_status":
			if err := validateNginxWAFStatus(directive); err != nil {
				return err
			}
		}
	}
	if limitReqCount == 0 {
		return fmt.Errorf("nginx WAF 片段至少需要一条 limit_req 指令（只有 zone 定义或 limit_conn 的片段没有意义）")
	}
	// 引用校验放在所有定义收集之后：ADR-0062 R-DIR-03 明确「先后顺序不是 nginx 要求」
	// （同文件后定义实测 exit 0），本策略只要求片段自包含（存在性）。
	for _, directive := range directives {
		switch directive.name {
		case "limit_req":
			name, err := parseNginxWAFZoneRef(directive.args[0], directive.line)
			if err != nil {
				return err
			}
			if _, defined := reqZones[name]; !defined {
				return fmt.Errorf("nginx WAF 片段第 %d 行：limit_req 引用的 zone %q 未在本片段内定义（本策略要求片段自包含）",
					directive.line, name)
			}
		case "limit_conn":
			name := directive.args[0]
			if _, defined := connZones[name]; !defined {
				return fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn 引用的 zone %q 未在本片段内定义（本策略要求片段自包含）",
					directive.line, name)
			}
		}
	}
	return nil
}

// parseNginxWAFDirectives 按行切分并做词法/结构校验（R-LEX-02..07）。
//
// 显式选择：CR（CRLF）一律拒绝而不是静默归一（ADR-0062 I-06 要求「归一化或拒，且必须
// 显式选择并断言」）——拒绝比归一化少一处「校验器看到的字节 ≠ nginx 看到的字节」。
func parseNginxWAFDirectives(text string) ([]nginxWAFDirective, error) {
	directives := make([]nginxWAFDirective, 0, MaxNginxWAFDirectives)
	for index, rawLine := range strings.Split(text, "\n") {
		lineNo := index + 1
		if strings.Contains(rawLine, "\r") {
			return nil, fmt.Errorf("nginx WAF 片段第 %d 行：不允许 CR（CRLF 请改为 LF）", lineNo)
		}
		if utf8.RuneCountInString(rawLine) > maxNginxWAFLineRunes {
			return nil, fmt.Errorf("nginx WAF 片段第 %d 行：单行超过 %d 个字符", lineNo, maxNginxWAFLineRunes)
		}
		line := strings.Trim(rawLine, " \t")
		// 空行与整行注释不计数（R-LEX-02）。注释是 nginx 不参与解析的终端文本，
		// 允许 UTF-8 中文标记（ADR-0062 §8.4 正例的 marker 注释即为中文）。
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		directive, err := parseNginxWAFDirectiveLine(line, lineNo)
		if err != nil {
			return nil, err
		}
		directives = append(directives, directive)
		if len(directives) > MaxNginxWAFDirectives {
			return nil, fmt.Errorf("nginx WAF 片段第 %d 行：指令数超过上限 %d 条", lineNo, MaxNginxWAFDirectives)
		}
	}
	return directives, nil
}

// parseNginxWAFDirectiveLine 解析单条指令行：先拒绝注入面，再锁定指令名与 token 形状。
func parseNginxWAFDirectiveLine(line string, lineNo int) (nginxWAFDirective, error) {
	// 拒绝顺序即诊断优先级：先给最贴近输入的构造类原因，再落到「不在 allowlist」。
	if strings.Contains(line, "#") {
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：行内 # 不允许（注释必须独占整行）", lineNo)
	}
	if strings.ContainsAny(line, "{}") {
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令", lineNo)
	}
	if strings.ContainsAny(line, "\"'\\") {
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：不允许引号或反斜杠续行", lineNo)
	}
	if strings.Contains(line, "%") {
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：不允许 %% 变量", lineNo)
	}
	for _, value := range line {
		if value > 0x7f {
			return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：指令行不允许非 ASCII 字符", lineNo)
		}
	}
	if !strings.HasSuffix(line, ";") {
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：指令必须以 ; 结尾", lineNo)
	}
	if strings.Count(line, ";") != 1 {
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：分号只允许出现在行尾且恰好一个", lineNo)
	}
	tokens := splitNginxWAFFields(strings.TrimSuffix(line, ";"))
	if len(tokens) == 0 {
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：空指令", lineNo)
	}
	for _, token := range tokens {
		if utf8.RuneCountInString(token) > maxNginxWAFTokenRunes {
			return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：token 超过 %d 个字符", lineNo, maxNginxWAFTokenRunes)
		}
	}
	name := tokens[0]
	args := tokens[1:]
	if _, allowed := nginxWAFDirectiveSet[name]; !allowed {
		if reason := validateNginxDenied(name); reason != "" {
			return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：无条件拒绝 %s —— %s", lineNo, name, reason)
		}
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：指令 %q 不在 allowlist 内（%s 只允许 %s）",
			lineNo, name, ContentPolicyNginxWAF, nginxWAFAllowlistText)
	}
	// `$` 只允许出现在 zone 定义的 key 位置；key 的取值由逐指令规则精确校验为
	// $binary_remote_addr（R-LEX-04 / R-DIR-01）。
	for index, arg := range args {
		if !strings.Contains(arg, "$") {
			continue
		}
		keyPosition := index == 0 && (name == "limit_req_zone" || name == "limit_conn_zone")
		if keyPosition {
			continue
		}
		return nginxWAFDirective{}, fmt.Errorf("nginx WAF 片段第 %d 行：$ 只允许出现在 zone key 位置（取值为 $binary_remote_addr）", lineNo)
	}
	return nginxWAFDirective{name: name, args: args, line: lineNo}, nil
}

// splitNginxWAFFields 只按 ASCII 空格/制表符切分（不用 strings.Fields——它认 Unicode
// 空白，与 nginx 的词法存在差一风险）。本策略自带分词器，避免与其它策略共享词法后
// 一处放宽在另一处变成绕过。
func splitNginxWAFFields(line string) []string {
	tokens := make([]string, 0, 4)
	start := -1
	for index := 0; index <= len(line); index++ {
		if index < len(line) && line[index] != ' ' && line[index] != '\t' {
			if start < 0 {
				start = index
			}
			continue
		}
		if start >= 0 {
			tokens = append(tokens, line[start:index])
			start = -1
		}
	}
	return tokens
}

// validateNginxWAFReqZone 校验 `limit_req_zone <key> zone=<名>:<大小> rate=<n>r/s|r/m`（R-DIR-01）。
func validateNginxWAFReqZone(directive nginxWAFDirective) (string, error) {
	if len(directive.args) != 3 {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：limit_req_zone 必须恰好 3 个参数 <key> zone=<名>:<大小> rate=<n>r/s|r/m（当前 %d 项）",
			directive.line, len(directive.args))
	}
	if directive.args[0] != "$binary_remote_addr" {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：limit_req_zone 的 key 只允许 $binary_remote_addr（当前 %q）",
			directive.line, directive.args[0])
	}
	name, err := parseNginxWAFZoneSpec(directive.args[1], directive.line)
	if err != nil {
		return "", err
	}
	if err := validateNginxWAFLimitRate(directive.args[2], directive.line); err != nil {
		return "", err
	}
	return name, nil
}

// validateNginxWAFConnZone 校验 `limit_conn_zone <key> zone=<名>:<大小>`（R-DIR-02）。
func validateNginxWAFConnZone(directive nginxWAFDirective) (string, error) {
	if len(directive.args) != 2 {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn_zone 必须恰好 2 个参数 <key> zone=<名>:<大小>（当前 %d 项）",
			directive.line, len(directive.args))
	}
	if directive.args[0] != "$binary_remote_addr" {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn_zone 的 key 只允许 $binary_remote_addr（当前 %q）",
			directive.line, directive.args[0])
	}
	return parseNginxWAFZoneSpec(directive.args[1], directive.line)
}

// parseNginxWAFZoneSpec 解析 `zone=<名>:<大小>` 并返回 zone 名。
func parseNginxWAFZoneSpec(raw string, lineNo int) (string, error) {
	rest, ok := strings.CutPrefix(raw, "zone=")
	if !ok {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：参数必须是 zone=<名>:<大小>（当前 %q）", lineNo, raw)
	}
	// zone 名形状不含 ':'，因此最后一个 ':' 就是名与大小的分界。
	separator := strings.LastIndex(rest, ":")
	if separator <= 0 || separator == len(rest)-1 {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：zone 参数必须是 <名>:<大小>（当前 %q）", lineNo, raw)
	}
	name := rest[:separator]
	size := rest[separator+1:]
	if !nginxWAFZoneNamePattern.MatchString(name) {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：zone 名 %q 形状非法（必须匹配 ^kore_waf_[a-z0-9_]{1,32}$）", lineNo, name)
	}
	if err := validateNginxWAFZoneSize(size, lineNo); err != nil {
		return "", err
	}
	return name, nil
}

// validateNginxWAFZoneSize 校验 zone 共享内存大小：合法 size 写法且 1..16m（R-DIR-01）。
func validateNginxWAFZoneSize(raw string, lineNo int) error {
	matches := nginxWAFSizePattern.FindStringSubmatch(raw)
	if matches == nil {
		return fmt.Errorf("nginx WAF 片段第 %d 行：zone 大小 %q 不是合法 size 写法（例：10m / 512k）", lineNo, raw)
	}
	value, err := strconv.ParseInt(matches[1], 10, 64)
	if err != nil {
		return fmt.Errorf("nginx WAF 片段第 %d 行：zone 大小 %q 无法解析", lineNo, raw)
	}
	switch matches[2] {
	case "k", "K":
		value *= 1024
	case "m", "M":
		value *= 1024 * 1024
	}
	if value < 1 || value > nginxWAFMaxZoneBytes {
		return fmt.Errorf("nginx WAF 片段第 %d 行：zone 大小必须在 1..16m 之间（当前 %q）", lineNo, raw)
	}
	return nil
}

// validateNginxWAFLimitRate 校验 `rate=<n>r/s|r/m`，n 为 1..1000（R-DIR-01）。
func validateNginxWAFLimitRate(raw string, lineNo int) error {
	rest, ok := strings.CutPrefix(raw, "rate=")
	if !ok {
		return fmt.Errorf("nginx WAF 片段第 %d 行：参数必须是 rate=<n>r/s 或 rate=<n>r/m（当前 %q）", lineNo, raw)
	}
	matches := nginxWAFRatePattern.FindStringSubmatch(rest)
	if matches == nil {
		return fmt.Errorf("nginx WAF 片段第 %d 行：rate 必须是 <1..1000>r/s 或 <1..1000>r/m（只允许 r/s、r/m，当前 %q）", lineNo, raw)
	}
	value, err := strconv.Atoi(matches[1])
	if err != nil {
		return fmt.Errorf("nginx WAF 片段第 %d 行：rate 数值 %q 无法解析", lineNo, matches[1])
	}
	if value < nginxWAFMinRate || value > nginxWAFMaxRate {
		return fmt.Errorf("nginx WAF 片段第 %d 行：rate 必须在 1..1000 之间（当前 %d）", lineNo, value)
	}
	return nil
}

// validateNginxWAFReq 校验 `limit_req zone=<名> [burst=<1..1000>] [nodelay]`（R-DIR-03）。
//
// 参数顺序固定（ADR-0062 §9.2：nginx 接受更宽顺序，规范化顺序是本策略的收窄），
// `nodelay` 至多一次；zone 的存在性由调用方在所有定义收集后统一校验。
func validateNginxWAFReq(directive nginxWAFDirective) error {
	if len(directive.args) < 1 || len(directive.args) > 3 {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_req 参数只允许 zone=<名> [burst=<1..1000>] [nodelay]（当前 %d 项）",
			directive.line, len(directive.args))
	}
	if _, err := parseNginxWAFZoneRef(directive.args[0], directive.line); err != nil {
		return err
	}
	position := 1
	if position < len(directive.args) && strings.HasPrefix(directive.args[position], "burst=") {
		if err := validateNginxWAFBurst(directive.args[position], directive.line); err != nil {
			return err
		}
		position++
	}
	if position < len(directive.args) && directive.args[position] == "nodelay" {
		position++
	}
	if position != len(directive.args) {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_req 参数只允许 zone=<名> [burst=<1..1000>] [nodelay]（顺序固定，当前 %q）",
			directive.line, directive.args)
	}
	return nil
}

// parseNginxWAFZoneRef 解析 `zone=<名>` 并返回 zone 名（R-DIR-03 / R-DIR-04 的引用侧）。
func parseNginxWAFZoneRef(raw string, lineNo int) (string, error) {
	rest, ok := strings.CutPrefix(raw, "zone=")
	if !ok {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：参数必须以 zone=<名> 开头（当前 %q）", lineNo, raw)
	}
	if !nginxWAFZoneNamePattern.MatchString(rest) {
		return "", fmt.Errorf("nginx WAF 片段第 %d 行：zone 名 %q 形状非法（必须匹配 ^kore_waf_[a-z0-9_]{1,32}$）", lineNo, rest)
	}
	return rest, nil
}

// validateNginxWAFBurst 校验 `burst=<n>`，n 为 1..1000（R-DIR-03）。
func validateNginxWAFBurst(raw string, lineNo int) error {
	rest, _ := strings.CutPrefix(raw, "burst=")
	if !nginxWAFCountPattern.MatchString(rest) {
		return fmt.Errorf("nginx WAF 片段第 %d 行：burst 必须是 1..1000 的十进制整数（当前 %q）", lineNo, raw)
	}
	value, err := strconv.Atoi(rest)
	if err != nil {
		return fmt.Errorf("nginx WAF 片段第 %d 行：burst 数值 %q 无法解析", lineNo, rest)
	}
	if value < 1 || value > nginxWAFMaxBurst {
		return fmt.Errorf("nginx WAF 片段第 %d 行：burst 必须在 1..1000 之间（当前 %d）", lineNo, value)
	}
	return nil
}

// validateNginxWAFConn 校验 `limit_conn <名> <1..10000>`（R-DIR-04）。
//
// nginx 的语法是 `<zone名> <数量>`；`zone=<名> <数量>` 会被 nginx 当成 zone 名
// `zone=<名>` 查找并报 `zero size shared memory zone`（ADR-0062 §7 实测），本策略显式拒绝。
func validateNginxWAFConn(directive nginxWAFDirective) error {
	if len(directive.args) != 2 {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn 必须恰好 2 个参数 <zone名> <1..10000>（当前 %d 项）",
			directive.line, len(directive.args))
	}
	if strings.HasPrefix(directive.args[0], "zone=") {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn 的语法是 <zone名> <数量>，不得写 zone=<名>（nginx 会把 zone=... 当成 zone 名）",
			directive.line)
	}
	if !nginxWAFZoneNamePattern.MatchString(directive.args[0]) {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn 的 zone 名 %q 形状非法（必须匹配 ^kore_waf_[a-z0-9_]{1,32}$）",
			directive.line, directive.args[0])
	}
	if !nginxWAFCountPattern.MatchString(directive.args[1]) {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn 的连接数必须是 1..10000 的十进制整数（当前 %q）",
			directive.line, directive.args[1])
	}
	value, err := strconv.Atoi(directive.args[1])
	if err != nil {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn 的连接数 %q 无法解析", directive.line, directive.args[1])
	}
	if value < 1 || value > nginxWAFMaxConn {
		return fmt.Errorf("nginx WAF 片段第 %d 行：limit_conn 的连接数必须在 1..10000 之间（当前 %d）", directive.line, value)
	}
	return nil
}

// validateNginxWAFStatus 校验 `limit_req_status` / `limit_conn_status` 只接受 429 / 503（R-DIR-05/06）。
func validateNginxWAFStatus(directive nginxWAFDirective) error {
	if len(directive.args) != 1 {
		return fmt.Errorf("nginx WAF 片段第 %d 行：%s 必须恰好 1 个参数（当前 %d 项）",
			directive.line, directive.name, len(directive.args))
	}
	switch directive.args[0] {
	case "429", "503":
		return nil
	default:
		return fmt.Errorf("nginx WAF 片段第 %d 行：%s 只允许 429 / 503（默认 503；nginx 本身接受 400–599，本策略收窄，当前 %q）",
			directive.line, directive.name, directive.args[0])
	}
}
