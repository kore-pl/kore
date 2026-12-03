package pluginapi

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// 本文件是 ADR-0028 §12 的**单文件受控块写**协议层（`block_write`）。
//
// 与 file_write 的差别：
//   - file_write 写「白名单目录下的某个 drop-in 文件」，整文件替换；
//   - block_write 只改**一个固定主配置文件**里属于本插件的标记块，其余字节逐字保留。
//
// 为什么必须新增语义而不是复用 file_write：/etc/hosts、/etc/fstab 是宿主主配置，
// ADR-0028 §7#1 明确禁止整文件覆盖；用目录类别表达不了「同一文件里多插件共存」。
// 因此 block_write 的类别是**唯一目标文件**，而不是目录。

// FileBlockModeRoot0644 是 block_write 唯一允许的落盘权限。
//
// 主配置文件必须是 0644：放宽会让非 root 进程篡改 hosts 解析与开机挂载。
const FileBlockModeRoot0644 = "0644"

// 内容策略名（块体校验，见 hostsconf.go / fstabconf.go）。
const (
	// ContentPolicyHostsLines 是 /etc/hosts 受控块的内容策略名。
	ContentPolicyHostsLines = "hosts.lines.v1"
	// ContentPolicyFstabLines 是 /etc/fstab 受控块的内容策略名。
	ContentPolicyFstabLines = "fstab.lines.v1"
)

// FileBlockWrite 是 root_actions[] 的可选声明（ADR-0028 §12）。
//
// 形状与 FileWrite 同构，但 PathClass 指向**唯一目标文件**而不是目录。
type FileBlockWrite struct {
	// PathClass 是白名单类别名（hosts | fstab），必须存在于 FileBlockClasses。
	PathClass string `json:"path_class"`
	// Mode 是落盘权限，目前只接受 "0644"。
	Mode string `json:"mode"`
	// ContentPolicy 是块体内容策略名；必须与类别定义一致。
	ContentPolicy string `json:"content_policy"`
	// MaxBytes 是本动作块体的字节上限；0 表示用类别默认值。
	MaxBytes int `json:"max_bytes,omitempty"`
}

// FileBlockClass 是一个块写类别的内核侧定义。
//
// Path 是**唯一目标文件**：插件不能指定路径，也不能指定目录。新增类别 = 扩内核
// 写面，必须先改 ADR-0028 §12（与 FileWriteClass 同口径）。
type FileBlockClass struct {
	// PathClass 是类别名（与声明里的 path_class 对应）。
	PathClass string
	// Path 是唯一目标文件的绝对路径。
	Path string
	// Mode 是唯一允许的权限位。
	Mode string
	// ContentPolicy 是本类别必须使用的块体内容策略。
	ContentPolicy string
	// MaxBytes 是类别默认块体上限。
	MaxBytes int
}

// FileBlockClasses 是受控块写类别的**唯一实现**（协议数据）。
//
// 只放当前有消费者的类别：/etc/hosts 与 /etc/fstab 是 ADR-0028 §12 明确允许的
// 两个主配置文件；新增第三个必须新开 ADR 复审。
var FileBlockClasses = map[string]FileBlockClass{
	"hosts": {
		PathClass:     "hosts",
		Path:          "/etc/hosts",
		Mode:          FileBlockModeRoot0644,
		ContentPolicy: ContentPolicyHostsLines,
		MaxBytes:      8 * 1024,
	},
	"fstab": {
		PathClass:     "fstab",
		Path:          "/etc/fstab",
		Mode:          FileBlockModeRoot0644,
		ContentPolicy: ContentPolicyFstabLines,
		MaxBytes:      8 * 1024,
	},
}

// ValidateFileBlockWrite 校验 block_write 声明本身（不含 target 的跨字段一致性）。
func ValidateFileBlockWrite(decl *FileBlockWrite) error {
	if decl == nil {
		return fmt.Errorf("block_write 为空")
	}
	class, ok := FileBlockClasses[decl.PathClass]
	if !ok {
		return fmt.Errorf("block_write.path_class=%q 不在白名单类别内（允许：%s）",
			decl.PathClass, fileBlockClassNames())
	}
	if decl.Mode != class.Mode {
		return fmt.Errorf("block_write.mode=%q 非法（类别 %s 只允许 %q）",
			decl.Mode, class.PathClass, class.Mode)
	}
	if decl.ContentPolicy != class.ContentPolicy {
		return fmt.Errorf("block_write.content_policy=%q 与类别 %s 的策略 %q 不一致（不允许静默取类别值）",
			decl.ContentPolicy, class.PathClass, class.ContentPolicy)
	}
	if decl.MaxBytes < 0 {
		return fmt.Errorf("block_write.max_bytes=%d 不能为负", decl.MaxBytes)
	}
	if decl.MaxBytes > class.MaxBytes {
		return fmt.Errorf("block_write.max_bytes=%d 超过类别上限 %d（只能收紧，不能放大）",
			decl.MaxBytes, class.MaxBytes)
	}
	return nil
}

// ValidateFileBlockWriteTarget 校验 writes_host 的 target：必须逐字等于类别目标文件。
//
// 与 file_write 的 target 规则同构：target 是变更账本里的人话影响对象，写错对象
// 会让用户按账本回滚到无关文件。
func ValidateFileBlockWriteTarget(decl *FileBlockWrite, target string) error {
	if decl == nil {
		return fmt.Errorf("block_write 为空")
	}
	class, ok := FileBlockClasses[decl.PathClass]
	if !ok {
		return fmt.Errorf("block_write.path_class=%q 不在白名单类别内", decl.PathClass)
	}
	if target != class.Path {
		return fmt.Errorf("block_write 动作的 target 必须是目标文件 %q（当前 %q）", class.Path, target)
	}
	return nil
}

// FileBlockPath 返回最终目标文件路径（唯一来自类别定义）。
func FileBlockPath(decl *FileBlockWrite) (string, error) {
	if err := ValidateFileBlockWrite(decl); err != nil {
		return "", err
	}
	return FileBlockClasses[decl.PathClass].Path, nil
}

// ValidateFileBlockWriteContent 按声明的 content_policy 校验块体。
func ValidateFileBlockWriteContent(decl *FileBlockWrite, content []byte) error {
	if err := ValidateFileBlockWrite(decl); err != nil {
		return err
	}
	class := FileBlockClasses[decl.PathClass]
	limit := class.MaxBytes
	if decl.MaxBytes > 0 && decl.MaxBytes < limit {
		limit = decl.MaxBytes
	}
	if len(content) > limit {
		return fmt.Errorf("块体 %d 字节超过本动作上限 %d", len(content), limit)
	}
	if len(content) == 0 {
		return fmt.Errorf("块体不能为空")
	}
	if !utf8.Valid(content) {
		return fmt.Errorf("块体必须是合法 UTF-8")
	}
	for index, value := range content {
		if value == 0 {
			return fmt.Errorf("块体第 %d 字节是 NUL", index+1)
		}
		if value < 0x20 && value != '\n' && value != '\r' && value != '\t' {
			return fmt.Errorf("块体第 %d 字节是控制字符 %#x", index+1, value)
		}
		if value == 0x7f {
			return fmt.Errorf("块体第 %d 字节是 DEL", index+1)
		}
	}
	switch decl.ContentPolicy {
	case ContentPolicyHostsLines:
		return ValidateHostsLinesFragment(content)
	case ContentPolicyFstabLines:
		return ValidateFstabLinesFragment(content)
	default:
		return fmt.Errorf("content_policy=%q 没有校验实现（fail-closed）", decl.ContentPolicy)
	}
}

// ValidateFileBlockWriteRequest 是执行期的单一校验入口：声明 + 块体。
func ValidateFileBlockWriteRequest(action RootAction, content []byte) error {
	if action.FileBlockWrite == nil {
		return fmt.Errorf("动作 %q 没有 block_write 声明，不能做块写", action.ID)
	}
	if err := ValidateFileBlockWrite(action.FileBlockWrite); err != nil {
		return err
	}
	return ValidateFileBlockWriteContent(action.FileBlockWrite, content)
}

// validateFileBlockAction 校验 block_write 动作的跨字段一致性（供 ValidateRootAction 调用）。
func validateFileBlockAction(action RootAction) error {
	if err := ValidateFileBlockWrite(action.FileBlockWrite); err != nil {
		return err
	}
	// 块写不执行外部命令：声明 argv 一律拒绝（与 file_write 同口径）。
	if len(action.Argv) != 0 {
		return fmt.Errorf("block_write 动作不得声明 argv（块写不执行外部命令，当前 %d 项）", len(action.Argv))
	}
	if !action.WritesHost {
		return fmt.Errorf("block_write 动作必须 writes_host=true（写宿主机主配置要进变更账本）")
	}
	return ValidateFileBlockWriteTarget(action.FileBlockWrite, action.Target)
}

// fileBlockClassNames 返回排序后的类别名，用于错误提示。
func fileBlockClassNames() string {
	names := make([]string, 0, len(FileBlockClasses))
	for name := range FileBlockClasses {
		names = append(names, name)
	}
	for i := 1; i < len(names); i++ {
		for j := i; j > 0 && names[j] < names[j-1]; j-- {
			names[j], names[j-1] = names[j-1], names[j]
		}
	}
	return strings.Join(names, "/")
}
