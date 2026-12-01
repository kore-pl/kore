package pluginapi

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// 本文件是 ADR-0073 §3.4 的 sysctl drop-in 内容策略（ContentPolicyHostSysctl）。
//
// 为什么必须有独立的内容校验器：file_write 把「写哪一类文件」（目录/后缀/插件前缀）
// 与「写什么内容」分开。/etc/sysctl.d/kore-*.conf 会被 systemd-sysctl 在启动时以 root
// 读取，任意 `kernel.core_pattern=...` 之类的键等于给宿主开本地提权后门——因此不能只看
// 路径，必须逐行校验键与值。

// maxHostSysctlLines 是单份 sysctl drop-in 的最大有效行数（16 KiB 上限下的保守值）。
const maxHostSysctlLines = 256

// hostSysctlLinePattern 是一行 `key = value` 的形状。
//
// 键字符集与 rootpolicy.shapeSysctlAssignment 同口径（小写字母/数字/点/下划线/连字符），
// 值只允许十进制整数——sysctl 调优参数不需要字符串/路径/表达式，任何这类值都拒绝。
var hostSysctlLinePattern = regexp.MustCompile(`^([a-z][a-z0-9._-]{2,63})[ \t]*=[ \t]*([0-9]{1,10})[ \t]*$`)

// ValidateHostSysctlFragment 校验 /etc/sysctl.d/kore-*.conf 的正文。
//
// 规则：
//   - 合法 UTF-8、无 NUL/控制字符（validateFileWriteContent 通用层已做，这里再防直接调用）；
//   - 空行与 `#` 开头的注释行允许；
//   - 每条有效行必须匹配 hostSysctlLinePattern；
//   - 键必须在 rootpolicy 的 hostSysctlKeys 白名单内（复用同一份真源，不复制键表）；
//   - 值必须落在白名单键的数值区间内（复用 shapeSysctlAssignment 的 Check）。
func ValidateHostSysctlFragment(content []byte) error {
	if len(content) == 0 {
		return fmt.Errorf("sysctl 片段不能为空")
	}
	if len(content) > 16*1024 {
		return fmt.Errorf("sysctl 片段 %d 字节超过上限 %d", len(content), 16*1024)
	}
	if !utf8.Valid(content) {
		return fmt.Errorf("sysctl 片段必须是合法 UTF-8")
	}
	lines := strings.Split(string(content), "\n")
	effective := 0
	for index, raw := range lines {
		lineNo := index + 1
		line := strings.TrimSuffix(raw, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if strings.HasPrefix(trimmed, "#") {
			continue
		}
		effective++
		if effective > maxHostSysctlLines {
			return fmt.Errorf("sysctl 片段第 %d 行：有效行数超过 %d", lineNo, maxHostSysctlLines)
		}
		// 先挡 shell/路径注入字符：虽然 sysctl 文件不经 shell，但这些字符在 sysctl
		// 语法里没有合法用途，留着只会方便其它解析器误读。
		if strings.ContainsAny(trimmed, ";`$'\"\\|&<>(){}[]") {
			return fmt.Errorf("sysctl 片段第 %d 行含非法字符", lineNo)
		}
		matches := hostSysctlLinePattern.FindStringSubmatch(trimmed)
		if matches == nil {
			return fmt.Errorf("sysctl 片段第 %d 行不是合法的 `<白名单键> = <整数>` 形状：%q", lineNo, trimmed)
		}
		key, value := matches[1], matches[2]
		assignment := key + "=" + value
		if !shapeSysctlAssignment.Match(assignment) {
			return fmt.Errorf("sysctl 片段第 %d 行的键 %q 不在白名单内或值越界：%q", lineNo, key, value)
		}
	}
	if effective == 0 {
		return fmt.Errorf("sysctl 片段没有有效配置项（只有注释或空行）")
	}
	return nil
}
