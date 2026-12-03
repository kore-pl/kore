package pluginapi

import (
	"fmt"
	"net"
	"regexp"
	"strings"
	"unicode/utf8"
)

// 本文件是 ADR-0028 §12 的 `hosts.lines.v1` 内容策略（受控块写的块体校验）。
//
// 为什么需要独立校验器：块写只替换 `# kore:begin/end <plugin>` 标记之间的内容，
// 不覆盖整份 /etc/hosts，但块体仍会被 resolv 使用。块体里出现注释、空行或非 IP
// 形状的行，会让「内核负责标记、插件负责语义」的分工分裂——因此块体只接受
// 纯 `IP hostname...` 行，注释与空行由内核标记承担。

const (
	// maxHostsLines 是单个受控块的最大行数（8 KiB 上限下的保守值）。
	maxHostsLines = 32
	// maxHostnameRunes 是单个主机名的最大字符数（DNS 规范 253）。
	maxHostnameRunes = 253
)

// hostnamePattern 是主机名允许的字符集（字母数字、点、连字符）。
var hostnamePattern = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$`)

// ValidateHostsLinesFragment 校验 `hosts.lines.v1` 的块体。
//
// 规则：
//   - 合法 UTF-8、无 NUL/控制字符；
//   - 1..32 行，空行拒绝；
//   - 每行 `IP whitespace hostname [hostname…]`，IP 用 net.ParseIP 复核；
//   - hostname 仅 `[A-Za-z0-9.-]`、长度 ≤253；
//   - 行内不得出现 `#`（注释由内核标记承担）。
func ValidateHostsLinesFragment(content []byte) error {
	if len(content) == 0 {
		return fmt.Errorf("hosts 块体不能为空")
	}
	if len(content) > 8*1024 {
		return fmt.Errorf("hosts 块体 %d 字节超过上限 %d", len(content), 8*1024)
	}
	if !utf8.Valid(content) {
		return fmt.Errorf("hosts 块体必须是合法 UTF-8")
	}
	lines := splitBlockLines(string(content))
	if len(lines) == 0 {
		return fmt.Errorf("hosts 块体不能为空")
	}
	if len(lines) > maxHostsLines {
		return fmt.Errorf("hosts 块体 %d 行超过上限 %d", len(lines), maxHostsLines)
	}
	for index, raw := range lines {
		lineNo := index + 1
		line := strings.TrimSpace(strings.TrimSuffix(raw, "\r"))
		if line == "" {
			return fmt.Errorf("hosts 块体第 %d 行是空行（块体不允许空行）", lineNo)
		}
		if strings.ContainsRune(line, '#') {
			return fmt.Errorf("hosts 块体第 %d 行含 #（注释由内核标记承担）", lineNo)
		}
		if hasControlRune(line) {
			return fmt.Errorf("hosts 块体第 %d 行含控制字符", lineNo)
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			return fmt.Errorf("hosts 块体第 %d 行必须是 `IP hostname [hostname…]` 形状：%q", lineNo, line)
		}
		ip := net.ParseIP(fields[0])
		if ip == nil {
			return fmt.Errorf("hosts 块体第 %d 行的 IP 非法：%q", lineNo, fields[0])
		}
		for _, host := range fields[1:] {
			if utf8.RuneCountInString(host) > maxHostnameRunes {
				return fmt.Errorf("hosts 块体第 %d 行主机名超过 %d 个字符：%q", lineNo, maxHostnameRunes, host)
			}
			if !hostnamePattern.MatchString(host) {
				return fmt.Errorf("hosts 块体第 %d 行主机名含非法字符（只允许字母数字 . -）：%q", lineNo, host)
			}
		}
	}
	return nil
}

// splitBlockLines 按换行切分块体，并丢弃末尾换行产生的空尾元素。
func splitBlockLines(text string) []string {
	if text == "" {
		return nil
	}
	lines := strings.Split(text, "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}
