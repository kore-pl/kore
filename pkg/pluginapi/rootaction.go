package pluginapi

import (
	"fmt"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"
)

// RootAction 是 info.json 的 root_actions 元素（ADR-0018）。
//
// 协议口径：argv 是**固定数组**，不经 shell；内核不认识 ufw/nginx 等业务语义，
// 只按本文件定义的 schema 校验——命令白名单是协议的一部分，不是内核的业务词表
// （G-01：内核不判断"这是防火墙动作"）。
type RootAction struct {
	// ID 动作标识，匹配 ^[a-z][a-z0-9-]*$，同一插件内唯一。
	ID string `json:"id"`
	// Argv 固定命令数组，argv[0] 必须是绝对路径或 RootCommandAllowlist 中的命令名。
	Argv []string `json:"argv"`
	// TimeoutS 单次执行上限（秒），范围 1–300。
	TimeoutS int `json:"timeout_s"`
	// Description 面向用户的说明，启用时展示确认；写宿主动作同时作为变更账本的人话摘要。
	Description string `json:"description,omitempty"`
	// Irreversible 为 true 时必须携带一次性 confirm 令牌才能执行。
	Irreversible bool `json:"irreversible,omitempty"`
	// WritesHost 声明本动作会修改安装目录之外的宿主状态（ADR-0023 §3.5 #3）。
	// 为 true 时：Target 必填；成功后内核必须追加一条 changes.jsonl；未带 PurgeOp
	// 的写宿主动作按不可逆处理（需一次性 confirm 令牌）。
	WritesHost bool `json:"writes_host,omitempty"`
	// Target 是影响对象（人话，如 `/etc/nginx/conf.d/kore-a.conf` / `22/tcp`）；
	// WritesHost 为 true 时必填，写进变更账本供用户看懂"改了什么"。
	Target string `json:"target,omitempty"`
	// PurgeOp 是**结构化**回滚操作；账本不存 shell 命令字符串（ADR-0023 §3.4）。
	// 为 nil 时动作不可回滚：只能作为 confirmation 后的不可逆动作执行。
	PurgeOp *PurgeOp `json:"purge_op,omitempty"`
	// PurgeKind 声明回滚操作**在运行时由追加参数生成**（与静态 PurgeOp 互斥）。
	//
	// 适用场景：安装软件包的回滚目标是「卸载运行期选定的那个包」，包名只能来自
	// 追加参数，声明里写不出来。内核在动作成功后用 args 构造 PurgeOp 写入账本；
	// 由于回滚信息确定，NeedsConfirm 不会把它当成不可逆动作。
	PurgeKind string `json:"purge_kind,omitempty"`
	// FileWrite 声明本动作是**受控文件写**而不是执行外部命令（ADR-0052 裁决 A）。
	//
	// 与 Argv 互斥：file_write 动作不声明 argv，请求体改用 `args[0]`（文件名）+
	// `content`（正文）。非 nil 时 WritesHost 必须为 true、Target 必须等于类别目录。
	FileWrite *FileWrite `json:"file_write,omitempty"`
	// FileDelete 声明本动作是**受控删除**（ADR-0053），与 FileWrite 对称但不可同时声明。
	//
	// 请求体只用 `args[0]`（单层文件名），不带 content。删除前内核**强制备份**，
	// 失败即中止——回滚信息（备份路径）由内核运行时生成，声明里不得有静态 purge_op。
	FileDelete *FileDelete `json:"file_delete,omitempty"`
	// FileBlockWrite 声明本动作是**单文件受控块写**（ADR-0028 §12）。
	//
	// 与 argv / file_write / file_delete 互斥：只替换目标主配置文件里属于本插件的
	// `# kore:begin/end <plugin>` 标记块，其余字节逐字保留。请求体用 `content`
	// （块体），不带 args。
	FileBlockWrite *FileBlockWrite `json:"block_write,omitempty"`
	// DirProvision 声明本动作是**受控目录预置**（ADR-0079 方案 A，R1）。
	//
	// 与 argv / file_write / file_delete / block_write 互斥：内核以安装用户身份预置
	// <install>/sites/<domain> 目录，属主从当前插件身份派生 kore-<id>（0755）。
	// 请求体只用 args[0]（单层 domain 段，不透明参数），不接受属主名——防越权指定 root。
	// 写在安装目录 A 圈内：writes_host 必须为 false，不进 changes.jsonl。
	DirProvision *DirProvision `json:"dir_provision,omitempty"`
}

// DirProvision 是 root_actions[] 的第五种声明：受控目录预置（ADR-0079 方案 A）。
//
// 与 argv / file_write / file_delete / block_write 互斥：不执行外部命令，请求体只用
// args[0]（单层 domain 段，内核按不透明参数处理，不进业务域名词表，G-01）。内核以安装
// 用户身份预置 <install>/sites/<domain>，属主从当前插件身份派生 kore-<id>（0755）；
// 已存在且契约一致按 no-op 接受，属主/权限不符或含未知内容一律拒绝（绝不静默 chown）。
//
// 字段刻意只有三个具体类型：路径模板、权限、属主来源都由协议固定，插件没有任何可调
// 自由度——尤其没有 owner 字段（属主不接受插件指定，防越权指定 root），没有 domain
// 字段（domain 只在请求期传入），没有 any / object（G-24）。
type DirProvision struct {
	// TargetTemplate 是目标路径模板，必须逐字等于 "<install>/sites/<domain>"。
	// 占位符由内核在 R2 按 InstallRoot 与请求 args[0] 展开；插件不得提供绝对路径、
	// ..、软链特征或控制字符——路径收口（逐段 Lstat + realpath）属 R2 执行器。
	TargetTemplate string `json:"target_template"`
	// Mode 是目录落盘权限，只接受 "0" + 三位八进制（即 0755）：拒绝 setuid(4xxx) /
	// setgid(2xxx) / sticky(1xxx) 四位模式与任何其它位（沿用 shapeOctalMode 的纪律）。
	Mode string `json:"mode"`
	// OwnerSource 是属主来源，只接受 "plugin_identity"：内核从当前插件身份派生
	// kore-<plugin-id>，不接受 owner=root 等任何外部指定。
	OwnerSource string `json:"owner_source"`
}

// 目录预置声明的协议常量（改值属安全边界调整，须同步 ADR-0079）。
const (
	// DirProvisionTargetTemplate 是唯一允许的目标路径模板（安装根/sites/domain）。
	DirProvisionTargetTemplate = "<install>/sites/<domain>"
	// DirProvisionMode 是唯一允许的目录权限（无 setuid / setgid / sticky）。
	DirProvisionMode = "0755"
	// DirProvisionOwnerSourcePluginIdentity 是唯一允许的属主来源。
	DirProvisionOwnerSourcePluginIdentity = "plugin_identity"
)

// PurgeOp 是结构化回滚操作：白名单 kind + 参数，由内核分派执行，永不拼 shell。
//
// 为什么结构化：以 root 执行账本里的任意字符串等于把 RCE 面写进文件；结构化 op
// 只允许已知 kind + 受校验参数，未知 kind 一律拒绝（不猜、不兜底）。
type PurgeOp struct {
	// Kind 是白名单操作类型：file.remove / file.restore。
	Kind string `json:"kind"`
	// Args 是操作参数（file.remove: [path]；file.restore: [原文件, 目标]）。
	Args []string `json:"args"`
}

// 结构化回滚操作的白名单 kind（新增 kind 属安全边界调整，须同步 ADR-0023）。
const (
	// PurgeKindFileRemove 删除单个文件。
	PurgeKindFileRemove = "file.remove"
	// PurgeKindFileRestore 用备份覆盖目标文件（rename）。
	PurgeKindFileRestore = "file.restore"
	// PurgeKindPackageRemove 卸载单个受控软件包（args: [package]）。
	// 只用于运行时生成的回滚：包名来自动作的追加参数，且必须在受控闭集内。
	PurgeKindPackageRemove = "package.remove"
)

// ValidatePurgeOp 校验结构化回滚操作：kind 白名单 + 参数个数 + 绝对路径（非根、无 ..）。
//
// 导出供内核 root 侧账本回滚执行器复用（通用能力，不含业务语义）；校验口径与
// root_actions 清单里的 purge_op 完全一致，避免两处规则漂移。
func ValidatePurgeOp(op *PurgeOp) error {
	return validatePurgeOp(op)
}

// ValidatePurgePath 校验单个回滚路径：拒绝空路径 / 相对路径 / 根目录 / 含 .. 的路径。
//
// 导出供内核 root 侧账本回滚的目标前缀校验复用（与 PurgeOp 参数同口径）。
func ValidatePurgePath(path string) error {
	return validatePurgePath(path)
}

// RuntimePurgeOp 用动作的追加参数生成结构化回滚操作。
//
// 只有显式声明了 purge_kind 的动作可以调用；kind 与参数都按 ValidatePurgeOp 的
// 同一口径校验，非法时返回错误（调用方必须拒绝执行，不能静默降级为不可回滚）。
func RuntimePurgeOp(kind string, args []string) (*PurgeOp, error) {
	switch kind {
	case PurgeKindPackageRemove:
		op := &PurgeOp{Kind: kind, Args: []string{}}
		if len(args) == 1 {
			op.Args = []string{args[0]}
		}
		if err := validatePurgeOp(op); err != nil {
			return nil, err
		}
		return op, nil
	default:
		return nil, fmt.Errorf("purge_kind=%q 不能由运行时参数生成", kind)
	}
}

// validatePurgeOp 校验结构化回滚操作：kind 白名单 + 参数个数 + 绝对路径（非根、无 ..）。
func validatePurgeOp(op *PurgeOp) error {
	if op == nil {
		return fmt.Errorf("purge_op 为空")
	}
	var args []string
	switch op.Kind {
	case PurgeKindFileRemove:
		args = op.Args
		if len(args) != 1 {
			return fmt.Errorf("purge_op kind=file.remove 需要 1 个参数（path），当前 %d 个", len(args))
		}
	case PurgeKindFileRestore:
		args = op.Args
		if len(args) != 2 {
			return fmt.Errorf("purge_op kind=file.restore 需要 2 个参数（原文件, 目标），当前 %d 个", len(args))
		}
	case PurgeKindPackageRemove:
		if len(op.Args) != 1 {
			return fmt.Errorf("purge_op kind=package.remove 需要 1 个参数（包名），当前 %d 个", len(op.Args))
		}
		if !IsManagedPackage(op.Args[0]) {
			return fmt.Errorf("purge_op kind=package.remove 的包名 %q 不在受控闭集内", op.Args[0])
		}
		return nil
	default:
		return fmt.Errorf("purge_op kind=%q 不在白名单内（允许：%s / %s / %s）",
			op.Kind, PurgeKindFileRemove, PurgeKindFileRestore, PurgeKindPackageRemove)
	}
	for index, arg := range args {
		if err := validatePurgePath(arg); err != nil {
			return fmt.Errorf("purge_op args[%d]: %w", index, err)
		}
	}
	return nil
}

// validatePurgePath 拒绝空路径 / 相对路径 / 根目录 / 含 .. 的路径，避免误删。
func validatePurgePath(path string) error {
	if strings.TrimSpace(path) == "" {
		return fmt.Errorf("路径为空")
	}
	if !filepath.IsAbs(path) {
		return fmt.Errorf("路径必须是绝对路径: %s", path)
	}
	cleaned := filepath.Clean(path)
	if cleaned == "/" || cleaned == "." {
		return fmt.Errorf("拒绝操作根路径: %s", path)
	}
	// Clean 会把 `..` 折叠掉（`/etc/../passwd` → `/passwd`），因此必须比对原串：
	// 非规范化路径一律拒绝，否则「含 ..」的路径能绕过字符串检查。
	if cleaned != path {
		return fmt.Errorf("路径必须是规范化绝对路径（不得含 .. 或重复分隔符）: %s", path)
	}
	return nil
}

// root_actions schema 上限（协议常量；改值属协议变更，走 ADR）。
const (
	// MaxRootArgs 是单条动作 argv 的元素上限（含 argv[0]）。
	MaxRootArgs = 32
	// MaxRootArgRunes 是单个参数的最大字符数。
	MaxRootArgRunes = 256
	// MaxRootArgvRunes 是 argv 拼接后的总字符上限。
	MaxRootArgvRunes = 4096
	// MaxRootActionDescriptionRunes 是 description 的最大字符数。
	MaxRootActionDescriptionRunes = 200
	// MinRootTimeoutS / MaxRootTimeoutS 是 timeout_s 的协议区间。
	MinRootTimeoutS = 1
	MaxRootTimeoutS = 300
)

// rootActionIDPattern 是 root_actions[].id 的协议正则。
var rootActionIDPattern = regexp.MustCompile(`^[a-z][a-z0-9-]*$`)

// RootCommandAllowlist 是 argv[0] 允许的**命令名集合**（协议数据，由
// RootCommandPolicies 派生，保持向后兼容的只读视图）。
//
// 只回答"允许执行哪些程序"已不够：真正的安全边界在 rootpolicy.go 的**形状**表
// （子命令 + 参数形状 + 追加参数形状）。新增命令必须同时给出形状，否则不放行。
var RootCommandAllowlist = derivedCommandAllowlist()

// derivedCommandAllowlist 从 RootCommandPolicies 派生命令名集合。
func derivedCommandAllowlist() map[string]struct{} {
	names := make(map[string]struct{}, len(RootCommandPolicies))
	for name := range RootCommandPolicies {
		names[name] = struct{}{}
	}
	return names
}

// ValidateRootAction 校验单条 root_actions 的 schema；错误信息面向插件作者。
//
// 本函数不查重（跨条目 id 唯一性由清单解析层负责），也不判断业务含义。
func ValidateRootAction(action RootAction) error {
	if !rootActionIDPattern.MatchString(action.ID) {
		return fmt.Errorf("id=%q 必须匹配 ^[a-z][a-z0-9-]*$", action.ID)
	}
	// file_write 动作与 exec 动作是**互斥的两种形状**：前者不执行外部命令（无 argv），
	// 后者必须有 argv。混在一起会让审计/confirm 口径分叉，因此逐字段拒绝。
	if action.FileWrite != nil && action.FileDelete != nil {
		return fmt.Errorf("file_write 与 file_delete 不能同时声明：一个动作只能有一种文件语义")
	}
	// block_write 是第三种文件语义：与前面两种、与 exec argv 都互斥。
	fileSemantics := 0
	for _, declared := range []bool{action.FileWrite != nil, action.FileDelete != nil, action.FileBlockWrite != nil} {
		if declared {
			fileSemantics++
		}
	}
	if fileSemantics > 1 {
		return fmt.Errorf("file_write / file_delete / block_write 不能同时声明：一个动作只能有一种文件语义")
	}
	// dir_provision 是第五种声明：与四种旧声明全部互斥（ADR-0079 §2.1）。
	if action.DirProvision != nil && (action.FileWrite != nil || action.FileDelete != nil || action.FileBlockWrite != nil) {
		return fmt.Errorf("dir_provision 与 file_write / file_delete / block_write 不能同时声明：一个动作只能有一种语义")
	}
	if action.DirProvision != nil {
		if err := validateDirProvisionAction(action); err != nil {
			return err
		}
		// 目录预置不跑子进程，timeout_s 无意义；允许缺省 0，填了就必须合法。
		if action.TimeoutS != 0 && (action.TimeoutS < MinRootTimeoutS || action.TimeoutS > MaxRootTimeoutS) {
			return fmt.Errorf("timeout_s=%d 超出 %d–%d", action.TimeoutS, MinRootTimeoutS, MaxRootTimeoutS)
		}
	} else if action.FileBlockWrite != nil {
		if err := validateFileBlockAction(action); err != nil {
			return err
		}
		// 块写不跑子进程，timeout_s 无意义；允许缺省 0，填了就必须合法。
		if action.TimeoutS != 0 && (action.TimeoutS < MinRootTimeoutS || action.TimeoutS > MaxRootTimeoutS) {
			return fmt.Errorf("timeout_s=%d 超出 %d–%d", action.TimeoutS, MinRootTimeoutS, MaxRootTimeoutS)
		}
	} else if action.FileWrite != nil {
		if err := validateFileWriteAction(action); err != nil {
			return err
		}
		// 写文件不跑子进程，timeout_s 无意义；允许缺省 0，填了就必须合法。
		if action.TimeoutS != 0 && (action.TimeoutS < MinRootTimeoutS || action.TimeoutS > MaxRootTimeoutS) {
			return fmt.Errorf("timeout_s=%d 超出 %d–%d", action.TimeoutS, MinRootTimeoutS, MaxRootTimeoutS)
		}
	} else if action.FileDelete != nil {
		if err := validateFileDeleteAction(action); err != nil {
			return err
		}
		// 删除同样不跑子进程，timeout_s 口径与 file_write 一致。
		if action.TimeoutS != 0 && (action.TimeoutS < MinRootTimeoutS || action.TimeoutS > MaxRootTimeoutS) {
			return fmt.Errorf("timeout_s=%d 超出 %d–%d", action.TimeoutS, MinRootTimeoutS, MaxRootTimeoutS)
		}
	} else {
		if len(action.Argv) == 0 {
			return fmt.Errorf("argv 不能为空")
		}
		if err := validateArgvSchema(action.Argv); err != nil {
			return err
		}
		if action.TimeoutS < MinRootTimeoutS || action.TimeoutS > MaxRootTimeoutS {
			return fmt.Errorf("timeout_s=%d 超出 %d–%d", action.TimeoutS, MinRootTimeoutS, MaxRootTimeoutS)
		}
	}
	if utf8.RuneCountInString(action.Description) > MaxRootActionDescriptionRunes {
		return fmt.Errorf("description 超过 %d 个字符", MaxRootActionDescriptionRunes)
	}
	// 写宿主动作必须能让用户看懂「改了什么」：target 是必填项，不是可选装饰。
	if action.WritesHost {
		if strings.TrimSpace(action.Target) == "" {
			return fmt.Errorf("writes_host=true 时 target 必填（影响对象，如 /etc/nginx/conf.d/x.conf）")
		}
		if utf8.RuneCountInString(action.Target) > MaxRootActionDescriptionRunes {
			return fmt.Errorf("target 超过 %d 个字符", MaxRootActionDescriptionRunes)
		}
	}
	if action.PurgeOp != nil {
		if !action.WritesHost {
			return fmt.Errorf("purge_op 仅在 writes_host=true 时有效（回滚信息必须绑定写宿主动作）")
		}
		if err := validatePurgeOp(action.PurgeOp); err != nil {
			return err
		}
	}
	if action.PurgeKind != "" {
		if !action.WritesHost {
			return fmt.Errorf("purge_kind 仅在 writes_host=true 时有效（回滚信息必须绑定写宿主动作）")
		}
		if action.PurgeOp != nil {
			return fmt.Errorf("purge_kind 与 purge_op 互斥：一个动作只能有一种回滚来源")
		}
		if action.PurgeKind != PurgeKindPackageRemove {
			return fmt.Errorf("purge_kind=%q 不在允许的运行时回滚类型内（允许：%s）",
				action.PurgeKind, PurgeKindPackageRemove)
		}
	}
	return nil
}

// validateArgvSchema 校验 argv 的通用 schema 与受控形状（exec 动作专用）。
func validateArgvSchema(argv []string) error {
	if len(argv) > MaxRootArgs {
		return fmt.Errorf("argv 最多 %d 个元素（当前 %d）", MaxRootArgs, len(argv))
	}
	total := 0
	for index, arg := range argv {
		if arg == "" {
			return fmt.Errorf("argv[%d] 不能为空", index)
		}
		if utf8.RuneCountInString(arg) > MaxRootArgRunes {
			return fmt.Errorf("argv[%d] 超过 %d 个字符", index, MaxRootArgRunes)
		}
		if strings.ContainsRune(arg, 0) || hasControlRune(arg) {
			return fmt.Errorf("argv[%d] 含 NUL/控制字符", index)
		}
		total += utf8.RuneCountInString(arg)
	}
	if total > MaxRootArgvRunes {
		return fmt.Errorf("argv 总长度超过 %d 个字符", MaxRootArgvRunes)
	}
	if err := validateArgv0(argv[0]); err != nil {
		return err
	}
	// 形状校验：声明 argv 必须整体落在受控命令形状内（子命令 + 参数形状）。
	// 追加参数在执行期由 privilege 用 ValidateRootAppendedArgv 另行校验。
	return ValidateRootArgv(argv)
}

// validateArgv0 校验 argv[0]：绝对路径（无 ..、非根）或白名单命令名。
func validateArgv0(program string) error {
	if strings.HasPrefix(program, "/") {
		cleaned := path.Clean(program)
		if cleaned == "/" || cleaned != program || strings.Contains(cleaned, "..") {
			return fmt.Errorf("argv[0]=%q 不是规范化的绝对路径", program)
		}
		return nil
	}
	if strings.ContainsAny(program, `/\`) {
		return fmt.Errorf("argv[0]=%q 既不是绝对路径也不是命令名", program)
	}
	if _, ok := RootCommandAllowlist[program]; !ok {
		return fmt.Errorf("argv[0]=%q 不在命令白名单内（允许：%s）", program, allowedCommandNames())
	}
	return nil
}

// hasControlRune 报告字符串是否含 ASCII 控制字符（含 \n、\t）。
func hasControlRune(value string) bool {
	for _, r := range value {
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

// allowedCommandNames 返回排序后的白名单命令名，用于错误提示。
func allowedCommandNames() string {
	names := make([]string, 0, len(RootCommandAllowlist))
	for name := range RootCommandAllowlist {
		names = append(names, name)
	}
	sort.Strings(names)
	return strings.Join(names, "/")
}

// validateDirProvisionAction 校验 dir_provision 动作的跨字段一致性（供 ValidateRootAction 调用）。
func validateDirProvisionAction(action RootAction) error {
	if err := ValidateDirProvision(action.DirProvision); err != nil {
		return err
	}
	if len(action.Argv) != 0 {
		return fmt.Errorf("dir_provision 动作不得声明 argv（目录预置不执行外部命令，当前 %d 项）", len(action.Argv))
	}
	if action.WritesHost {
		return fmt.Errorf("dir_provision 动作必须 writes_host=false（安装内 A 圈，不进 changes.jsonl）")
	}
	if action.PurgeOp != nil || action.PurgeKind != "" {
		return fmt.Errorf("dir_provision 动作不得声明 purge_op / purge_kind（无反向原语，回滚靠 rm -rf <install>）")
	}
	return nil
}

// dirProvisionModePattern 只认 "0" + 三位八进制（0755）：前导 0 表示无特殊位，
// 4xxx / 2xxx / 1xxx 这类四位模式会带 setuid / setgid / sticky 位，必须拒绝。
var dirProvisionModePattern = regexp.MustCompile(`^0[0-7]{3}$`)

// dirProvisionDomainPattern 是 args[0] 的单层 domain 段（内核不解释、不缓存，G-01）。
var dirProvisionDomainPattern = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)

// ValidateDirProvision 校验目录预置声明的形状：目标模板 / 权限 / 属主来源都必须是协议常量。
//
// 路径收口（逐段 Lstat + realpath）由 R2 执行器在展开 install root 后完成；本函数只保证
// 声明里没有任何可被展开成逃逸路径的自由度。
func ValidateDirProvision(decl *DirProvision) error {
	if decl == nil {
		return fmt.Errorf("dir_provision 为空")
	}
	target := decl.TargetTemplate
	switch {
	case target == "":
		return fmt.Errorf("dir_provision.target_template 必填（必须为 %q）", DirProvisionTargetTemplate)
	case hasControlRune(target):
		return fmt.Errorf("dir_provision.target_template 含控制字符")
	case strings.Contains(target, ".."):
		return fmt.Errorf("dir_provision.target_template 不得含 ..（%q）", target)
	case strings.HasPrefix(target, "/"):
		return fmt.Errorf("dir_provision.target_template 不得是绝对路径（%q；install root 只能由内核展开）", target)
	case strings.ContainsAny(target, `\@`) || strings.Contains(target, "->"):
		return fmt.Errorf("dir_provision.target_template 含软链特征（%q）", target)
	case target != DirProvisionTargetTemplate:
		return fmt.Errorf("dir_provision.target_template=%q 必须精确为 %q", target, DirProvisionTargetTemplate)
	}
	if !dirProvisionModePattern.MatchString(decl.Mode) {
		return fmt.Errorf("dir_provision.mode=%q 必须是 0 + 三位八进制（如 0755；拒 setuid/setgid/sticky 四位模式）", decl.Mode)
	}
	if decl.Mode != DirProvisionMode {
		return fmt.Errorf("dir_provision.mode=%q 必须为 %q（目录契约固定 0755）", decl.Mode, DirProvisionMode)
	}
	if decl.OwnerSource != DirProvisionOwnerSourcePluginIdentity {
		return fmt.Errorf("dir_provision.owner_source=%q 只接受 %q（属主从当前插件身份派生，不接受 owner=root）",
			decl.OwnerSource, DirProvisionOwnerSourcePluginIdentity)
	}
	return nil
}

// ValidateDirProvisionDomain 校验请求 args[0] 的单层 domain 段（R2 执行器入口复用）。
//
// domain 是不透明参数：只校验形状，不查词表、不缓存（G-01）。拒绝空 / 控制字符 /
// 斜杠（含反斜杠）/ `.` / `..` 及其变体，避免拼出 <install>/sites 之外的路径。
func ValidateDirProvisionDomain(domain string) error {
	if domain == "" {
		return fmt.Errorf("domain（args[0]）不能为空")
	}
	if hasControlRune(domain) {
		return fmt.Errorf("domain（args[0]）含控制字符")
	}
	if strings.ContainsAny(domain, `/\`) {
		return fmt.Errorf("domain（args[0]）%q 必须是单层段，不得含斜杠", domain)
	}
	if domain == "." || domain == ".." || strings.Contains(domain, "..") {
		return fmt.Errorf("domain（args[0]）%q 不得为 . / .. 或含 ..", domain)
	}
	if !dirProvisionDomainPattern.MatchString(domain) {
		return fmt.Errorf("domain（args[0]）%q 必须匹配 ^[A-Za-z0-9._-]+$", domain)
	}
	return nil
}
