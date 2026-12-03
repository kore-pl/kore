package pluginapi

import (
	"fmt"
	"path"
	"regexp"
	"strings"
	"unicode/utf8"
)

// 本文件是 ADR-0028 §12 的 `fstab.lines.v1` 内容策略（受控块写的块体校验）。
//
// /etc/fstab 是启动期由 systemd 读取的挂载表：一条格式正确但语义危险的记录
// （例如 mountpoint=/、未知 fstype、带 `x-systemd.*` 之外的选项）会让宿主下次
// 启动直接失败。因此块体逐字段校验，不做「看起来像 fstab」的宽松判断。

const (
	// maxFstabLines 是单个受控块的最大行数（8 KiB 上限下的保守值）。
	maxFstabLines = 8
	// fstabFieldCount 是 fstab 每条记录的固定字段数。
	fstabFieldCount = 6
)

// fstabDevicePattern 是 UUID=/LABEL=/PARTUUID= 设备标识的安全字符集。
var fstabDevicePattern = regexp.MustCompile(`^(UUID|LABEL|PARTUUID)=[A-Za-z0-9._:/+-]+$`)

// fstabAllowedFSTypes 是块写允许的文件系统类型。
var fstabAllowedFSTypes = map[string]struct{}{
	"ext4": {}, "xfs": {}, "btrfs": {}, "swap": {}, "none": {},
}

// fstabAllowedOptions 是块写允许的挂载选项集合。
var fstabAllowedOptions = map[string]struct{}{
	"defaults": {}, "noatime": {}, "nodiratime": {}, "ro": {}, "rw": {},
	"nosuid": {}, "nodev": {}, "noexec": {}, "_netdev": {}, "nofail": {},
}

// ValidateFstabLinesFragment 校验 `fstab.lines.v1` 的块体。
//
// 规则：
//   - 合法 UTF-8、无 NUL/控制字符；
//   - 1..8 行，空行拒绝；
//   - 每行恰好 6 个字段：device mountpoint fstype options dump pass；
//   - device：绝对路径，或 `UUID=` / `LABEL=` / `PARTUUID=` + 安全字符集；
//   - mountpoint：绝对路径且不得为 `/`；
//   - fstype ∈ {ext4,xfs,btrfs,swap,none}；
//   - options ∈ 安全集合，可逗号组合；
//   - dump=0，pass=0|1|2。
func ValidateFstabLinesFragment(content []byte) error {
	if len(content) == 0 {
		return fmt.Errorf("fstab 块体不能为空")
	}
	if len(content) > 8*1024 {
		return fmt.Errorf("fstab 块体 %d 字节超过上限 %d", len(content), 8*1024)
	}
	if !utf8.Valid(content) {
		return fmt.Errorf("fstab 块体必须是合法 UTF-8")
	}
	lines := splitBlockLines(string(content))
	if len(lines) == 0 {
		return fmt.Errorf("fstab 块体不能为空")
	}
	if len(lines) > maxFstabLines {
		return fmt.Errorf("fstab 块体 %d 行超过上限 %d", len(lines), maxFstabLines)
	}
	for index, raw := range lines {
		lineNo := index + 1
		line := strings.TrimSpace(strings.TrimSuffix(raw, "\r"))
		if line == "" {
			return fmt.Errorf("fstab 块体第 %d 行是空行（块体不允许空行）", lineNo)
		}
		if hasControlRune(line) {
			return fmt.Errorf("fstab 块体第 %d 行含控制字符", lineNo)
		}
		fields := strings.Fields(line)
		if len(fields) != fstabFieldCount {
			return fmt.Errorf("fstab 块体第 %d 行必须是 6 个字段，当前 %d 个：%q", lineNo, len(fields), line)
		}
		if err := validateFstabDevice(fields[0]); err != nil {
			return fmt.Errorf("fstab 块体第 %d 行 device 非法：%v", lineNo, err)
		}
		if err := validateFstabMountpoint(fields[1], fields[2]); err != nil {
			return fmt.Errorf("fstab 块体第 %d 行 mountpoint 非法：%v", lineNo, err)
		}
		if _, ok := fstabAllowedFSTypes[fields[2]]; !ok {
			return fmt.Errorf("fstab 块体第 %d 行 fstype=%q 不在允许集 {ext4,xfs,btrfs,swap,none}", lineNo, fields[2])
		}
		if err := validateFstabOptions(fields[3]); err != nil {
			return fmt.Errorf("fstab 块体第 %d 行 options 非法：%v", lineNo, err)
		}
		if fields[4] != "0" {
			return fmt.Errorf("fstab 块体第 %d 行 dump=%q 必须为 0", lineNo, fields[4])
		}
		if fields[5] != "0" && fields[5] != "1" && fields[5] != "2" {
			return fmt.Errorf("fstab 块体第 %d 行 pass=%q 必须是 0/1/2", lineNo, fields[5])
		}
	}
	return nil
}

// validateFstabDevice 校验 device 字段：绝对路径或受控标识。
func validateFstabDevice(device string) error {
	if strings.HasPrefix(device, "UUID=") || strings.HasPrefix(device, "LABEL=") ||
		strings.HasPrefix(device, "PARTUUID=") {
		if !fstabDevicePattern.MatchString(device) {
			return fmt.Errorf("标识符含非法字符：%q", device)
		}
		return nil
	}
	if !path.IsAbs(device) || path.Clean(device) != device || device == "/" {
		return fmt.Errorf("必须是规范绝对路径或 UUID=/LABEL=/PARTUUID= 标识：%q", device)
	}
	return nil
}

// validateFstabMountpoint 校验挂载点：规范绝对路径且不得为根。
//
// swap 条目约定用 `none` 作挂载点（/etc/fstab 的标准写法），只有该组合放行。
func validateFstabMountpoint(mountpoint, fstype string) error {
	if fstype == "swap" && mountpoint == "none" {
		return nil
	}
	if !path.IsAbs(mountpoint) || path.Clean(mountpoint) != mountpoint {
		return fmt.Errorf("必须是规范绝对路径：%q", mountpoint)
	}
	if mountpoint == "/" {
		return fmt.Errorf("不得挂载到根目录：%q", mountpoint)
	}
	return nil
}

// validateFstabOptions 校验逗号分隔的挂载选项全部在安全集合内。
func validateFstabOptions(options string) error {
	if options == "" {
		return fmt.Errorf("options 不能为空")
	}
	for _, option := range strings.Split(options, ",") {
		if option == "" {
			return fmt.Errorf("options 含空项：%q", options)
		}
		if _, ok := fstabAllowedOptions[option]; !ok {
			return fmt.Errorf("选项 %q 不在允许集", option)
		}
	}
	return nil
}
