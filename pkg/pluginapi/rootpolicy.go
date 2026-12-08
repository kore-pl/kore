package pluginapi

import (
	"fmt"
	"net"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// 本文件是 root_actions 的**受控命令策略**（ADR-0022）：把「命令名白名单」升级为
// 「命令 + 子命令 + 参数形状」三级约束。
//
// 为什么必须锁形状：root-action 通道以 uid=0 执行 argv，argv 不经 shell，所以注入
// 面不是 shell 元字符而是**程序自己的语义**——`nft add rule … drop` 能锁死宿主、
// `sed -i <表达式> <文件>` 能写任意文件、`-f <脚本>` 能让程序读任意脚本。只校验
// argv[0] 的「命令名白名单」等于把通道变成通用提权口子。策略因此分两层：
//
//  1. **声明 argv**（来自插件 info.json，启用时由用户确认）必须匹配某个
//     CommandPattern.Tokens：逐位 Literal 或 ArgShape；
//  2. **追加参数**（运行时由插件进程给出，视为不可信）必须逐位匹配该 pattern 的
//     Tail 形状，长度也要对上；Tail 为空表示该动作**禁止任何追加参数**。
//
// 两层是**同一形状体系的两半**，不是「先松后紧」：Tail 的每一项都是一个具名
// ArgShape（与 Tokens 里用的完全同一批，含结构化 Check），因此放行的是「已经
// 定义过合法形状的那个位置」，不是「任意值」。典型的错口径是把 Tail 当成
// 「允许追加」开关——那会把 `systemctl start <任意 unit>` 变成通用提权（ADR-0022
// 红线）。ADR-0073 增补（2026-12-02）为宿主机管理面补 Tail 的判据即：
// 声明部分只保留**动词固定头**，用户值全部落在带形状的 Tail 上；受保护 unit、
// hostname 正则、CIDR 复核、sysctl 键白名单等既有语义校验在 Tail 上**原样复用**。
//
// 分隔符：声明 argv 里独立的 `;` 元素把语句切成多段（nft 一条命令可含多条语句），
// 每段都要匹配某个语句 pattern，**只有最后一段**可携带追加参数。这样
// `nft flush chain … ; add rule … drop` 这类批处理不会被追加参数改写。
//
// G-01 边界：本表只描述「程序参数形状」（inet/ip 族、kore_ 前缀表名、IP/CIDR、
// 端口、单元名…），不出现任何业务语义（「这是 waf 的封禁集合」这类知识留在插件）。

// maxNftStatements 是单条 nft 动作允许的语句数上限（一次 systemd-run 内的批处理）。
const maxNftStatements = 8

// sysBinaryDirs 是 argv[0] 用绝对路径时允许的目录（顺序无意义）。
//
// 绝对路径不是为了绕过形状校验，而是解决「同一命令在 /sbin 与 /usr/bin」的发行版
// 差异。**必须限定目录**：否则插件可以把可执行文件放进自己的 state 目录（或 /tmp）
// 并声明 `/tmp/evil/nft`，形状校验全部通过、实际执行的是攻击者的二进制。
var sysBinaryDirs = map[string]struct{}{
	"/bin":            {},
	"/sbin":           {},
	"/usr/bin":        {},
	"/usr/sbin":       {},
	"/usr/local/bin":  {},
	"/usr/local/sbin": {},
}

// ArgShape 是一个 argv 元素允许的**形状**：正则 + 可选的结构化复核。
//
// 正则可以拦住字符集（`;` / 引号 / 换行 …），但拦不住语义（`99999` 是合法端口写法
// 吗），所以复杂形状再挂一个 Check 做数值/地址族复核。
type ArgShape struct {
	// Name 是形状的语义名，出现在错误提示与 ADR/文档里。
	Name string
	// Pattern 是 **`^…$` 锚定**的正则。
	Pattern *regexp.Regexp
	// Check 可空；非空时在正则命中后再做一次结构化校验。
	Check func(value string) bool
}

// Match 报告 value 是否满足形状。
func (s ArgShape) Match(value string) bool {
	if s.Pattern == nil || !s.Pattern.MatchString(value) {
		return false
	}
	if s.Check != nil {
		return s.Check(value)
	}
	return true
}

// TokenSpec 是声明 argv 某一位置的约束：Literal 与 Shape 二选一（Literal 优先）。
type TokenSpec struct {
	// Literal 非空时要求逐字相等。
	Literal string
	// Shape 非零值时要求匹配该形状。
	Shape ArgShape
}

// lit 构造「逐字相等」约束。
func lit(value string) TokenSpec { return TokenSpec{Literal: value} }

// shp 构造「匹配形状」约束。
func shp(shape ArgShape) TokenSpec { return TokenSpec{Shape: shape} }

// kwShape 返回「逐字等于 word」的 ArgShape。
//
// 用于 Tail：Tail 的元素类型是 ArgShape 而非 TokenSpec，而 `ip route add <dst> via <ip>
// dev <iface>` 这类语句的关键字（via / dev / -o）落在追加段里，必须同样被锁成字面量——
// 否则追加段里能塞任意 token，形状就形同虚设。
func kwShape(word string) ArgShape {
	return ArgShape{Name: "keyword:" + word, Pattern: regexp.MustCompile(`^` + regexp.QuoteMeta(word) + `$`)}
}

// matches 报告 token 是否满足本约束。
func (s TokenSpec) matches(token string) bool {
	if s.Literal != "" {
		return token == s.Literal
	}
	return s.Shape.Match(token)
}

// describe 返回人类可读的约束描述（错误提示用）。
func (s TokenSpec) describe() string {
	if s.Literal != "" {
		return s.Literal
	}
	return "<" + s.Shape.Name + ">"
}

// CommandPattern 是一条**受控语句形状**。
//
// Tokens 描述声明 argv 的逐位约束（不含 argv[0]）；Tail 描述追加参数的逐位形状。
type CommandPattern struct {
	// Tokens 是声明部分的逐位约束（不含 argv[0]）。
	Tokens []TokenSpec
	// Tail 是追加参数的逐位形状；空表示禁止追加。
	Tail []ArgShape
	// TailRepeat 为 true 时 Tail 的最后一项可重复（0..N）；否则追加个数必须等于 len(Tail)。
	TailRepeat bool
	// Note 是这条形状的用途说明（错误提示与文档引用）。
	Note string
}

// CommandPolicy 是一个命令的全部受控形状。
type CommandPolicy struct {
	// Patterns 是允许的语句形状（任选其一，逐条匹配）。
	Patterns []CommandPattern
	// MaxStatements 是单条动作允许的语句数（以独立 `;` 元素分隔）；0 表示 1。
	MaxStatements int
	// FlattenArgs 为 true 时按空白把 argv 元素再切成 token 后校验。
	//
	// 只对**自己把 argv 拼成一行再解析**的程序开启：nft 就是把 argv 以空格连接后
	// 统一词法分析的（`nft "flush chain inet t c" ";" "add rule …"` 与逐 token 传入
	// 等价），所以它的安全单位是 token 序列而不是 argv 边界。不开启的程序（ufw 等）
	// 逐个 argv 校验，避免出现「内核按空格切开、程序按 argv 边界看」的口径分裂。
	FlattenArgs bool
}

// RootCommandPolicies 是 argv[0] 命令名 → 受控形状的**唯一实现**。
//
// 增删命令或放宽形状属安全边界调整：必须同步 docs/PLUGIN-PROTOCOL §3.1.3 并新增 ADR。
var RootCommandPolicies = map[string]CommandPolicy{
	// nginx：只读自检 + reload（不提供 stop/quit：停服等于 Denial of Service）。
	"nginx": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("-s"), lit("reload")}, Note: "重载配置"},
		{Tokens: []TokenSpec{lit("-t")}, Note: "配置语法检查"},
		{Tokens: []TokenSpec{lit("-T")}, Note: "打印配置并检查语法"},
		{Tokens: []TokenSpec{lit("-v")}, Note: "版本"},
		{Tokens: []TokenSpec{lit("-V")}, Note: "版本与编译参数"},
	}},

	// ufw：状态/规则查看只读；allow/deny/delete 的目标只能是端口、端口/协议或应用配置名。
	"ufw": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("status")}, Note: "状态概要"},
		{Tokens: []TokenSpec{lit("status"), lit("verbose")}, Note: "状态明细"},
		{Tokens: []TokenSpec{lit("status"), lit("numbered")}, Note: "带编号规则"},
		{Tokens: []TokenSpec{lit("show"), lit("added")}, Note: "本工具添加的规则"},
		{Tokens: []TokenSpec{lit("show"), lit("raw")}, Note: "底层规则"},
		{Tokens: []TokenSpec{lit("--version")}, Note: "版本"},
		{Tokens: []TokenSpec{lit("reload")}, Note: "重载规则"},
		{Tokens: []TokenSpec{lit("enable")}, Note: "启用防火墙"},
		{Tokens: []TokenSpec{lit("disable")}, Note: "停用防火墙"},
		{Tokens: []TokenSpec{lit("allow")}, Tail: []ArgShape{shapeUFWTarget}, TailRepeat: true, Note: "放行目标"},
		{Tokens: []TokenSpec{lit("deny")}, Tail: []ArgShape{shapeUFWTarget}, TailRepeat: true, Note: "拒绝目标"},
		{Tokens: []TokenSpec{lit("delete")}, Tail: []ArgShape{shapeUFWTarget}, TailRepeat: true, Note: "删除目标规则"},
	}},

	// iptables：**只读**。写规则（-A/-I/-D/-F）不外露：那等于任意改宿主防火墙。
	"iptables": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("-S")}, Note: "列出规则"},
		{Tokens: []TokenSpec{lit("-S"), shp(shapeChainName)}, Note: "列出链规则"},
		{Tokens: []TokenSpec{lit("-L")}, Note: "列出链"},
		{Tokens: []TokenSpec{lit("-L"), shp(shapeChainName)}, Note: "列出指定链"},
		{Tokens: []TokenSpec{lit("-L"), lit("-n")}, Note: "列出链（数字）"},
		{Tokens: []TokenSpec{lit("-L"), lit("-n"), lit("-v")}, Note: "列出链（数字+计数）"},
		{Tokens: []TokenSpec{lit("-L"), shp(shapeChainName), lit("-n")}, Note: "列出指定链（数字）"},
		{Tokens: []TokenSpec{lit("-L"), shp(shapeChainName), lit("-n"), lit("-v")}, Note: "列出指定链（数字+计数）"},
		{Tokens: []TokenSpec{lit("-t"), shp(shapeIPTables), lit("-S")}, Note: "列出表规则"},
		{Tokens: []TokenSpec{lit("-t"), shp(shapeIPTables), lit("-S"), shp(shapeChainName)}, Note: "列出表内链规则"},
		{Tokens: []TokenSpec{lit("-t"), shp(shapeIPTables), lit("-L"), lit("-n"), lit("-v")}, Note: "列出表链（数字+计数）"},
	}},

	// systemctl：只读 + 受控写动词（ADR-0073）。
	//
	// 写动词的分层：形状层只拒绝「绝不该由插件碰」的单元（kore 自身、systemd 核心族、
	// dbus、ssh/sshd），其余单元放行——业务级危险单元（nginx/数据库/网络管理）由插件做
	// danger_ack 二次确认与逐动作授权。这不是放宽：旧口径「全部写动词拒绝」收窄为
	// 「受保护单元拒绝」，同时新增「合法非保护 unit 必须放行」断言，两侧都有测试锁定。
	"systemctl": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("is-active"), shp(shapeUnitName)}, Note: "单元是否活跃"},
		{Tokens: []TokenSpec{lit("is-enabled"), shp(shapeUnitName)}, Note: "单元是否自启"},
		{Tokens: []TokenSpec{lit("status"), shp(shapeUnitName)}, Note: "单元状态"},
		{Tokens: []TokenSpec{lit("status"), shp(shapeUnitName), lit("--no-pager")}, Note: "单元状态（不分页）"},
		{Tokens: []TokenSpec{lit("show"), shp(shapeUnitName)}, Note: "单元属性"},
		{Tokens: []TokenSpec{lit("cat"), shp(shapeUnitName)}, Note: "单元定义"},
		{Tokens: []TokenSpec{lit("list-units")}, Note: "单元列表"},
		{Tokens: []TokenSpec{lit("list-unit-files")}, Note: "单元文件列表"},
		{Tokens: []TokenSpec{lit("--version")}, Note: "版本"},

		// 写动词：<unit> 必须过 shapeWritableServiceUnit（含受保护单元拒绝）。
		{Tokens: []TokenSpec{lit("start"), shp(shapeWritableServiceUnit)}, Note: "启动单元"},
		{Tokens: []TokenSpec{lit("stop"), shp(shapeWritableServiceUnit)}, Note: "停止单元"},
		{Tokens: []TokenSpec{lit("restart"), shp(shapeWritableServiceUnit)}, Note: "重启单元"},
		{Tokens: []TokenSpec{lit("reload"), shp(shapeWritableServiceUnit)}, Note: "重载单元"},
		{Tokens: []TokenSpec{lit("enable"), shp(shapeWritableServiceUnit)}, Note: "开启开机自启"},
		{Tokens: []TokenSpec{lit("disable"), shp(shapeWritableServiceUnit)}, Note: "关闭开机自启"},

		// 写动词（ADR-0073 增补 2026-12-02）：**声明固定头 + unit 走 Tail**。
		//
		// 为什么必须有这一组：内核执行路径是「声明 argv + 运行期追加参数」
		// （internal/core/privilege/service.go 的 ValidateRootAppendedArgv），插件在
		// info.json 里只能写死声明部分，unit 由用户/插件在运行期决定。只有上面那组
		// 「unit 在声明里」的形状时，插件要么把 unit 写死（不是实现），要么只能声明
		// `systemctl start`——而它不匹配任何形状、安装期就被拒。结果就是写能力名义
		// 开放、实际不可用。
		//
		// 安全面不放松：Tail 复用**同一个** shapeWritableServiceUnit，受保护 unit
		// （kore.service / systemd-* / dbus* / ssh* / sshd*）在形状层照样拒绝。
		// 这不是「允许追加」，是「给追加的那个位置定义了合法形状」。
		{Tokens: []TokenSpec{lit("start")}, Tail: []ArgShape{shapeWritableServiceUnit},
			Note: "启动单元（unit 走追加参数）"},
		{Tokens: []TokenSpec{lit("stop")}, Tail: []ArgShape{shapeWritableServiceUnit},
			Note: "停止单元（unit 走追加参数）"},
		{Tokens: []TokenSpec{lit("restart")}, Tail: []ArgShape{shapeWritableServiceUnit},
			Note: "重启单元（unit 走追加参数）"},
		{Tokens: []TokenSpec{lit("reload")}, Tail: []ArgShape{shapeWritableServiceUnit},
			Note: "重载单元（unit 走追加参数）"},
		{Tokens: []TokenSpec{lit("enable")}, Tail: []ArgShape{shapeWritableServiceUnit},
			Note: "开启开机自启（unit 走追加参数）"},
		{Tokens: []TokenSpec{lit("disable")}, Tail: []ArgShape{shapeWritableServiceUnit},
			Note: "关闭开机自启（unit 走追加参数）"},
	}},

	// crontab：只读列表。写入（`crontab -` / 文件参数）不外露：那等于任意定时执行。
	"crontab": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("-l")}, Note: "当前用户任务"},
		{Tokens: []TokenSpec{lit("-l"), lit("-u"), shp(shapeUserName)}, Note: "指定用户任务"},
		{Tokens: []TokenSpec{lit("-u"), shp(shapeUserName), lit("-l")}, Note: "指定用户任务"},
	}},

	// chmod：只允许三位八进制（无 setuid/setgid/sticky 位）且路径限定在 kore 自有目录。
	"chmod": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{shp(shapeOctalMode), shp(shapeKorePath)}, Note: "调整 kore 自有文件权限"},
	}},

	// chown：属主/属组限定语法，路径限定在 kore 自有目录。
	"chown": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{shp(shapeUserGroup), shp(shapeKorePath)}, Note: "调整 kore 自有文件属主"},
	}},

	// docker：**只读**。run/exec 不外露（等价 root shell）；start/stop/restart 待有真实
	// 消费者时按受控形状补齐并更新 ADR。
	"docker": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("ps")}, Note: "容器列表"},
		{Tokens: []TokenSpec{lit("ps"), lit("-a")}, Note: "容器列表（含停止）"},
		{Tokens: []TokenSpec{lit("inspect"), shp(shapeContainerRef)}, Note: "容器详情"},
		{Tokens: []TokenSpec{lit("logs"), shp(shapeContainerRef)}, Note: "容器日志"},
		{Tokens: []TokenSpec{lit("stats"), lit("--no-stream"), shp(shapeContainerRef)}, Note: "容器资源"},
		{Tokens: []TokenSpec{lit("images")}, Note: "镜像列表"},
		{Tokens: []TokenSpec{lit("version")}, Note: "版本"},
		{Tokens: []TokenSpec{lit("info")}, Note: "运行信息"},
	}},

	// nft：kore 自有 netfilter 表（表名必须 `kore_` 前缀），语句级白名单。
	// 一条动作可含多条语句（独立 `;` 元素分隔，≤8 句），只有最后一句可带追加参数。
	"nft": {MaxStatements: maxNftStatements, FlattenArgs: true, Patterns: nftPatterns()},

	// resolvectl：只读查询 + 缓存刷新；不改 resolv.conf / 不改每链路 DNS。
	"resolvectl": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("status")}, Note: "解析器状态"},
		{Tokens: []TokenSpec{lit("status"), shp(shapeIfaceName)}, Note: "指定链路状态"},
		{Tokens: []TokenSpec{lit("statistics")}, Note: "缓存统计"},
		{Tokens: []TokenSpec{lit("query"), shp(shapeDNSName)}, Note: "域名解析"},
		{Tokens: []TokenSpec{lit("query"), shp(shapeDNSName), shp(shapeDNSType)}, Note: "指定类型解析"},
		{Tokens: []TokenSpec{lit("resolve"), shp(shapeDNSName)}, Note: "解析（含链路信息）"},
		{Tokens: []TokenSpec{lit("flush-caches")}, Note: "刷新缓存"},
		{Tokens: []TokenSpec{lit("dns"), shp(shapeIfaceName)}, Note: "链路 DNS"},
		{Tokens: []TokenSpec{lit("domain"), shp(shapeIfaceName)}, Note: "链路域"},

		// ADR-0073 增补（2026-12-02）：`resolvectl dns <iface> <server...>` 的
		// 服务器列表由用户在运行期给（network 插件 dns.set 的每链路形态）。
		// 服务器走 shapeDNSServerList（仅 IP/CIDR 列表），无法写入任意主机名；
		// 网卡走 shapeIfaceName。
		{Tokens: []TokenSpec{lit("dns"), shp(shapeIfaceName)},
			Tail: []ArgShape{shapeDNSServerList}, Note: "设置链路 DNS 上游（server 走追加）"},

		// 2026-12-04：iface 也走追加。原形状的 iface 在声明段，插件在 info.json 里
		// 只能写死网卡，运行期无法按用户选择改链路；这里把 iface 与 server 都放到 Tail。
		// 安全性不降低：iface 复用 shapeIfaceName，server 复用 shapeDNSServerList。
		{Tokens: []TokenSpec{lit("dns")},
			Tail: []ArgShape{shapeDNSLink, shapeDNSServerList}, TailRepeat: true,
			Note: "设置链路 DNS 上游（iface 与 server 均走追加）"},
	}},

	// apt-get：只开放元数据刷新、安装与「仅升级」三类语句（ADR-0074）。
	//
	// 包名必须走 Tail 且限定受控闭集（shapeManagedDBPackage / shapeContainerEnginePackage，
	// ADR-0074 / ADR-0075）：安装任意包等价于任意 root 代码执行（postinst / 仓库内新版本），
	// 不是「装个软件」这种低危动作。安装与仅升级认两个闭集；remove 只认数据库闭集，
	// 不开放引擎卸载。同一声明段用两条 Tail 不同的形状并列，由 matchStatements +
	// checkTail 逐位择一命中：不改原闭集、不放宽通用包名、命令名数量不变。
	"apt-get": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("update")}, Note: "刷新包索引"},
		{Tokens: []TokenSpec{lit("install"), lit("-y"), lit("--no-install-recommends")},
			Tail: []ArgShape{shapeManagedDBPackage}, Note: "安装数据库软件包（包名走追加）"},
		{Tokens: []TokenSpec{lit("install"), lit("-y"), lit("--no-install-recommends")},
			Tail: []ArgShape{shapeContainerEnginePackage}, Note: "安装容器引擎包（包名走追加；ADR-0075）"},
		{Tokens: []TokenSpec{lit("install"), lit("-y"), lit("--only-upgrade"), lit("--no-install-recommends")},
			Tail: []ArgShape{shapeManagedDBPackage}, Note: "仅升级已安装的数据库软件包（包名走追加）"},
		{Tokens: []TokenSpec{lit("install"), lit("-y"), lit("--only-upgrade"), lit("--no-install-recommends")},
			Tail: []ArgShape{shapeContainerEnginePackage}, Note: "仅升级容器引擎包（包名走追加；ADR-0075）"},
		{Tokens: []TokenSpec{lit("remove"), lit("-y")},
			Tail: []ArgShape{shapeManagedDBPackage}, Note: "卸载数据库软件包（保留数据目录；包名走追加）"},
	}},

	// dnf：与 apt-get 同口径（RHEL 系）。
	"dnf": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("makecache")}, Note: "刷新包索引"},
		{Tokens: []TokenSpec{lit("install"), lit("-y")},
			Tail: []ArgShape{shapeManagedDBPackage}, Note: "安装数据库软件包（包名走追加）"},
		{Tokens: []TokenSpec{lit("install"), lit("-y")},
			Tail: []ArgShape{shapeContainerEnginePackage}, Note: "安装容器引擎包（包名走追加；ADR-0075）"},
		{Tokens: []TokenSpec{lit("upgrade"), lit("-y")},
			Tail: []ArgShape{shapeManagedDBPackage}, Note: "升级数据库软件包（包名走追加）"},
		{Tokens: []TokenSpec{lit("upgrade"), lit("-y")},
			Tail: []ArgShape{shapeContainerEnginePackage}, Note: "升级容器引擎包（包名走追加；ADR-0075）"},
		{Tokens: []TokenSpec{lit("remove"), lit("-y")},
			Tail: []ArgShape{shapeManagedDBPackage}, Note: "卸载数据库软件包（保留数据目录；包名走追加）"},
	}},

	// PostgreSQL 集群工具（Debian/Ubuntu 的 postgresql-common）：跨大版本升级与回退。
	//
	// 此类动作会迁移/删除数据库集群，属高风险面：版本限 10–19，集群名强形状，
	// 每个动词单独一条形状；不开放 --link / --method / 任意选项。
	"pg_upgradecluster": {Patterns: []CommandPattern{
		{Tokens: nil, Tail: []ArgShape{shapePGMajor, shapePGCluster, shapePGMajor},
			Note: "跨大版本升级集群（旧主版本 集群名 新主版本）"},
	}},
	"pg_dropcluster": {Patterns: []CommandPattern{
		{Tokens: nil, Tail: []ArgShape{shapePGMajor, shapePGCluster, kwShape("--stop")},
			Note: "停止并删除指定主版本集群（失败回退用）"},
	}},
	"pg_ctlcluster": {Patterns: []CommandPattern{
		{Tokens: nil, Tail: []ArgShape{shapePGMajor, shapePGCluster, kwShape("start")}, Note: "启动集群"},
		{Tokens: nil, Tail: []ArgShape{shapePGMajor, shapePGCluster, kwShape("stop")}, Note: "停止集群"},
		{Tokens: nil, Tail: []ArgShape{shapePGMajor, shapePGCluster, kwShape("restart")}, Note: "重启集群"},
	}},

	// unbound-control：只读统计 + 区域/缓存刷新；不改配置（set_option 不外露）。
	"unbound-control": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("status")}, Note: "状态"},
		{Tokens: []TokenSpec{lit("stats")}, Note: "统计（清零）"},
		{Tokens: []TokenSpec{lit("stats_noreset")}, Note: "统计（不清零）"},
		{Tokens: []TokenSpec{lit("list_forwards")}, Note: "转发区"},
		{Tokens: []TokenSpec{lit("list_local_zones")}, Note: "本地区"},
		{Tokens: []TokenSpec{lit("get_option"), shp(shapeUnboundOption)}, Note: "读取选项"},
		{Tokens: []TokenSpec{lit("flush_zone"), shp(shapeDNSName)}, Note: "刷新区域缓存"},
		{Tokens: []TokenSpec{lit("flush_bogus")}, Note: "刷新 bogus 缓存"},
		{Tokens: []TokenSpec{lit("flush_negative")}, Note: "刷新否定缓存"},
	}},

	// dig：只读 DNS 查询。查询名/类型/@服务器/+选项都锁形状（拒绝 `-f`、`-k` 等读文件开关）。
	"dig": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{shp(shapeDNSName)}},
		{Tokens: []TokenSpec{shp(shapeDNSName), shp(shapeDNSType)}},
		{Tokens: []TokenSpec{shp(shapeDNSName), shp(shapeDigOption)}},
		{Tokens: []TokenSpec{shp(shapeDNSName), shp(shapeDNSType), shp(shapeDigOption)}},
		{Tokens: []TokenSpec{shp(shapeDigServer), shp(shapeDNSName)}},
		{Tokens: []TokenSpec{shp(shapeDigServer), shp(shapeDNSName), shp(shapeDNSType)}},
		{Tokens: []TokenSpec{shp(shapeDigServer), shp(shapeDNSName), shp(shapeDNSType), shp(shapeDigOption)}},
	}},

	// fail2ban-client：现有 ssh-guard 0.2.x 的三条动作。只允许对**已配置 jail** 做
	// status/banip/unbanip；不允许 reload/unban --all 这类全局操作。
	"fail2ban-client": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("status")}, Note: "总状态"},
		{Tokens: []TokenSpec{lit("status"), shp(shapeJailName)}, Note: "jail 状态"},
		{Tokens: []TokenSpec{lit("set"), shp(shapeJailName), lit("banip")}, Tail: []ArgShape{shapeIPOrCIDR},
			Note: "封禁 IP"},
		{Tokens: []TokenSpec{lit("set"), shp(shapeJailName), lit("unbanip")}, Tail: []ArgShape{shapeIPOrCIDR},
			Note: "解封 IP"},
	}},

	// ---- 宿主机管理面（ADR-0073）----
	//
	// 以下形状服务于服务器管理三插件（service / sysconfig / network）。共同设计口径：
	//   - 每条只有**固定子命令 + 强形状参数**，不接受任意参数透传（无 Tail 追加面）；
	//   - 参数形状把「程序自己的语义」也锁住：sysctl 只允许白名单键、mount 排除关键挂载点、
	//     systemctl 写动词在**形状层**就拒绝受保护单元；
	//   - 只开放消费者（插件代码）真实需要的语句，没有消费者的子命令不进表。

	// hostnamectl：只读状态 + set-hostname（合法域名形状的静态主机名）。
	// 不允许 `--pretty` / `--transient`：那会写与内核记账不一致的第二份主机名。
	"hostnamectl": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("status")}, Note: "主机名状态"},
		{Tokens: []TokenSpec{lit("hostname")}, Note: "当前主机名"},
		{Tokens: []TokenSpec{lit("set-hostname"), shp(shapeStaticHostname)}, Note: "设置静态主机名"},
		{Tokens: []TokenSpec{lit("set-hostname"), lit("--static"), shp(shapeStaticHostname)},
			Note: "设置静态主机名（显式 --static）"},

		// ADR-0073 增补：声明 `hostnamectl set-hostname`，hostname 走 Tail。
		// 复用 shapeStaticHostname（域名形状 + 长度/.. 复核），不放宽。
		{Tokens: []TokenSpec{lit("set-hostname")}, Tail: []ArgShape{shapeStaticHostname},
			Note: "设置静态主机名（hostname 走追加参数）"},
	}},

	// timedatectl：只读状态 + set-timezone（IANA 时区，顶层区域是闭集）。
	// 不允许 set-time / set-ntp：改系统时钟会让证书校验、账本时序、审计时间全部失真。
	"timedatectl": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("status")}, Note: "时间与时间同步状态"},
		{Tokens: []TokenSpec{lit("show")}, Note: "时间属性"},
		{Tokens: []TokenSpec{lit("set-timezone"), shp(shapeIANATimezone)}, Note: "设置时区"},

		// ADR-0073 增补：声明固定头，时区走 Tail（复用 shapeIANATimezone，闭集顶层区域）。
		{Tokens: []TokenSpec{lit("set-timezone")}, Tail: []ArgShape{shapeIANATimezone},
			Note: "设置时区（tz 走追加参数）"},
	}},

	// sysctl：只允许 `-w` 写白名单键。kernel.* 整族（含 core_pattern 提权面）与
	// vm.overcommit* / net.ipv4.ip_forward 不在白名单 ⇒ 形状校验直接拒绝。
	"sysctl": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("-w"), shp(shapeSysctlAssignment)}, Note: "写入白名单内核参数"},

		// ADR-0073 增补：声明 `sysctl -w`，`<key>=<value>` 走 Tail。
		// 复用 shapeSysctlAssignment ⇒ 键白名单与逐键数值区间在追加路径上同样生效。
		{Tokens: []TokenSpec{lit("-w")}, Tail: []ArgShape{shapeSysctlAssignment},
			Note: "写入白名单内核参数（k=v 走追加参数）"},
	}},

	// swapon / swapoff：路径只允许 kore 自有数据根下的交换文件。
	// 不接受设备名与 `-a`：swapoff -a 会关掉宿主的全部 swap（含别处配置的）。
	"swapon": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{shp(shapeKoreSwapPath)}, Note: "启用 kore 自有交换文件"},
		// ADR-0073 增补：声明零参数，路径走 Tail（仍是 kore 数据根闭集）。
		{Tokens: nil, Tail: []ArgShape{shapeKoreSwapPath}, Note: "启用 kore 自有交换文件（路径走追加参数）"},
	}},
	"swapoff": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{shp(shapeKoreSwapPath)}, Note: "停用 kore 自有交换文件"},
		{Tokens: nil, Tail: []ArgShape{shapeKoreSwapPath}, Note: "停用 kore 自有交换文件（路径走追加参数）"},
	}},

	// mount / umount：设备限定 /dev/*，挂载点排除关键系统目录（见 shapeMountPoint）。
	// 不接受单参数形式（mount /dev/sdb1 会按 fstab 挂到任意既有挂载点）。
	"mount": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{shp(shapeDevicePath), shp(shapeMountPoint)}, Note: "挂载设备到受控挂载点"},
		{Tokens: []TokenSpec{lit("-o"), shp(shapeMountOptions), shp(shapeDevicePath), shp(shapeMountPoint)},
			Note: "带受控挂载选项挂载"},

		// ADR-0073 增补：设备/挂载点由用户在运行期选择，声明段只留固定头。
		// 形状与声明版**完全同一批**（/dev/* 与挂载点闭集前缀），末尾 `..` 复核照旧。
		{Tokens: nil, Tail: []ArgShape{shapeDevicePath, shapeMountPoint},
			Note: "挂载设备到受控挂载点（参数走追加）"},
		{Tokens: []TokenSpec{lit("-o")}, Tail: []ArgShape{shapeMountOptions, shapeDevicePath, shapeMountPoint},
			Note: "带受控挂载选项挂载（参数走追加）"},
	}},
	"umount": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{shp(shapeMountPoint)}, Note: "卸载受控挂载点"},
		// ADR-0073 增补：挂载点走 Tail（仍是同一 shapeMountPoint，-a/-R 依旧无形状可匹配）。
		{Tokens: nil, Tail: []ArgShape{shapeMountPoint}, Note: "卸载受控挂载点（路径走追加）"},
	}},

	// ip：读面 addr/route；写面 addr replace/add/del/flush、route add/replace/del。
	// 不接受 -f（读脚本）、exec、netns、tuntap、rule（都是「命令名合法但语义是通用提权」）。
	"ip": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("-j"), lit("addr"), lit("show")}, Note: "地址列表（JSON）"},
		{Tokens: []TokenSpec{lit("-j"), lit("addr"), lit("show"), lit("dev"), shp(shapeIfaceName)},
			Note: "网卡地址（JSON）"},
		{Tokens: []TokenSpec{lit("-j"), lit("route"), lit("show")}, Note: "路由表（JSON）"},
		{Tokens: []TokenSpec{lit("-j"), lit("-6"), lit("route"), lit("show")}, Note: "IPv6 路由表（JSON）"},
		{Tokens: []TokenSpec{lit("route"), lit("show"), lit("default")}, Note: "默认路由"},
		{Tokens: []TokenSpec{lit("addr"), lit("replace"), shp(shapeCIDRBits), lit("dev"), shp(shapeIfaceName)},
			Note: "替换网卡地址"},
		{Tokens: []TokenSpec{lit("addr"), lit("add"), shp(shapeCIDRBits), lit("dev"), shp(shapeIfaceName)},
			Note: "增加网卡地址"},
		{Tokens: []TokenSpec{lit("addr"), lit("del"), shp(shapeCIDRBits), lit("dev"), shp(shapeIfaceName)},
			Note: "删除网卡地址"},
		{Tokens: []TokenSpec{lit("addr"), lit("flush"), lit("dev"), shp(shapeIfaceName)},
			Note: "清空网卡地址（回滚用，限定单网卡）"},
		{Tokens: []TokenSpec{lit("route"), lit("add"), shp(shapeRouteDst), lit("via"), shp(shapeIPAddress),
			lit("dev"), shp(shapeIfaceName)}, Note: "加路由"},
		{Tokens: []TokenSpec{lit("route"), lit("replace"), shp(shapeRouteDst), lit("via"), shp(shapeIPAddress),
			lit("dev"), shp(shapeIfaceName)}, Note: "替换路由"},
		{Tokens: []TokenSpec{lit("route"), lit("del"), shp(shapeRouteDst)}, Note: "删路由"},
		{Tokens: []TokenSpec{lit("route"), lit("del"), shp(shapeRouteDst), lit("dev"), shp(shapeIfaceName)},
			Note: "删指定出接口的路由"},

		// ADR-0073 增补（2026-12-02）：读写两面的用户值（CIDR / 网关 / 网卡）走 Tail。
		//
		// 声明段只保留「子命令 + 固定关键字」，关键字（dev / via / up / down）用
		// kwShape 锁成字面量——追加段因此不能改写语义，也不能塞进 `-f` 之类开关。
		// 形状复用 shapeCIDRBits / shapeIPAddress / shapeIfaceName（含前缀长度复核）。
		{Tokens: []TokenSpec{lit("addr"), lit("replace")},
			Tail: []ArgShape{shapeCIDRBits, kwShape("dev"), shapeIfaceName},
			Note: "替换网卡地址（CIDR/网卡走追加）"},
		{Tokens: []TokenSpec{lit("addr"), lit("add")},
			Tail: []ArgShape{shapeCIDRBits, kwShape("dev"), shapeIfaceName},
			Note: "增加网卡地址（CIDR/网卡走追加）"},
		{Tokens: []TokenSpec{lit("addr"), lit("del")},
			Tail: []ArgShape{shapeCIDRBits, kwShape("dev"), shapeIfaceName},
			Note: "删除网卡地址（CIDR/网卡走追加）"},
		{Tokens: []TokenSpec{lit("addr"), lit("flush"), lit("dev")},
			Tail: []ArgShape{shapeIfaceName}, Note: "清空网卡地址（网卡走追加）"},
		{Tokens: []TokenSpec{lit("route"), lit("add")},
			Tail: []ArgShape{shapeRouteDst, kwShape("via"), shapeIPAddress, kwShape("dev"), shapeIfaceName},
			Note: "加路由（目标/网关/网卡走追加）"},
		{Tokens: []TokenSpec{lit("route"), lit("replace")},
			Tail: []ArgShape{shapeRouteDst, kwShape("via"), shapeIPAddress, kwShape("dev"), shapeIfaceName},
			Note: "替换路由（目标/网关/网卡走追加）"},
		{Tokens: []TokenSpec{lit("route"), lit("del")}, Tail: []ArgShape{shapeRouteDst},
			Note: "删路由（目标走追加）"},
		{Tokens: []TokenSpec{lit("route"), lit("del")},
			Tail: []ArgShape{shapeRouteDst, kwShape("dev"), shapeIfaceName},
			Note: "删指定出接口的路由（目标/网卡走追加）"},

		// `ip link set <dev> up|down`：ADR-0073 §2.2 原口径「拒 link set down（断网 DoS
		// 且无消费者）」，但 network 插件确有消费者（write.go:253-274 的网卡启停与回滚），
		// 且它的语义是「受控网卡启停」而非「任意断网」：网卡名走 shapeIfaceName 且
		// up/down 用 kwShape 锁成闭集，无法表达 `ip link set dev x type ...` 之类的
		// 拓扑改写。ADR-0073 §6 复审条件 2 要求开放此项时必须重开 ADR——已在本轮
		// ADR 增补节登记（§2.3）。
		{Tokens: []TokenSpec{lit("link"), lit("set"), lit("dev")},
			Tail: []ArgShape{shapeIfaceName, shapeLinkState},
			Note: "网卡启停（网卡/up|down 走追加）"},
	}},

	// nmcli：只开放连接级只读与两条封闭写语句。connection modify 的通用 key value
	// 对无法用扁平 argv 形状表达（属性名开放、值类型各异），因此只允许单一已闭合
	// 属性 connection.autoconnect yes|no——其余属性留给后续结构化形状（ADR-0073 §6）。
	"nmcli": {Patterns: []CommandPattern{
		{Tokens: []TokenSpec{lit("-t"), lit("-f"), lit("NAME,DEVICE"), lit("connection"), lit("show")},
			Note: "连接列表（含设备）"},
		{Tokens: []TokenSpec{lit("-t"), lit("-f"), lit("NAME"), lit("connection"), lit("show")},
			Note: "连接名列表"},
		{Tokens: []TokenSpec{lit("connection"), lit("show"), shp(shapeNmcliConn)}, Note: "连接详情"},
		{Tokens: []TokenSpec{lit("device"), lit("show"), shp(shapeIfaceName)}, Note: "设备详情"},
		{Tokens: []TokenSpec{lit("-t"), lit("-f"), lit("ipv4.addresses,ipv4.gateway,ipv4.dns"),
			lit("device"), lit("show"), shp(shapeIfaceName)}, Note: "设备 IPv4 详情"},
		{Tokens: []TokenSpec{lit("connection"), lit("up"), shp(shapeNmcliConn)}, Note: "激活连接"},
		{Tokens: []TokenSpec{lit("connection"), lit("reload")}, Note: "重载连接配置"},
		{Tokens: []TokenSpec{lit("connection"), lit("modify"), shp(shapeNmcliConn),
			lit("connection.autoconnect"), shp(shapeNmcliBool)}, Note: "设置是否自动连接"},

		// ADR-0073 增补（2026-12-02）：连接名 / 设备名 / 已闭合属性值走 Tail。
		// 属性名仍是字面量（kwShape）——封闭属性集不变，只是值改由运行期给。
		{Tokens: []TokenSpec{lit("connection"), lit("up")}, Tail: []ArgShape{shapeNmcliConn},
			Note: "激活连接（连接名走追加）"},
		{Tokens: []TokenSpec{lit("connection"), lit("show")}, Tail: []ArgShape{shapeNmcliConn},
			Note: "连接详情（连接名走追加）"},
		{Tokens: []TokenSpec{lit("device"), lit("show")}, Tail: []ArgShape{shapeIfaceName},
			Note: "设备详情（网卡走追加）"},
		{Tokens: []TokenSpec{lit("connection"), lit("modify")},
			Tail: []ArgShape{shapeNmcliConn, kwShape("connection.autoconnect"), shapeNmcliBool},
			Note: "设置是否自动连接（连接名/值走追加）"},
		{Tokens: []TokenSpec{lit("connection"), lit("modify")},
			Tail: []ArgShape{shapeNmcliConn, kwShape("ipv4.method"), shapeNmcliMethod},
			Note: "设置 IPv4 方法（auto|manual|disabled）"},
		{Tokens: []TokenSpec{lit("connection"), lit("modify")},
			Tail: []ArgShape{shapeNmcliConn, kwShape("ipv4.addresses"), shapeCIDRBits},
			Note: "设置 IPv4 地址（单 CIDR）"},
		{Tokens: []TokenSpec{lit("connection"), lit("modify")},
			Tail: []ArgShape{shapeNmcliConn, kwShape("ipv4.gateway"), shapeIPAddress},
			Note: "设置 IPv4 网关"},
		{Tokens: []TokenSpec{lit("connection"), lit("modify")},
			Tail: []ArgShape{shapeNmcliConn, kwShape("ipv4.dns"), shapeDNSServerList},
			Note: "设置 IPv4 DNS（逗号分隔的 IP 列表）"},
	}},
}

// nftPatterns 返回 nft 的语句形状表。
//
// 设计取舍：语句头（add/delete/flush/list + 族 + kore_ 表 + 链/集合名）全部锁死，
// 表达式部分用「单 token 字符集」约束——禁 `;`、引号、反引号、`$`、换行，因此不能
// 用追加参数拼接出第二条语句；允许 `|` `&` `(` `)` `{` `}` `,` 是因为 nft 表达式
// 合法需要它们，且 argv 不经 shell，这些字符没有 shell 语义。
func nftPatterns() []CommandPattern {
	fam := shp(shapeNftFamily)
	table := shp(shapeKoreNftTable)
	chain := shp(shapeNftName)
	expr := shp(shapeNftExpr)

	patterns := []CommandPattern{
		{Tokens: []TokenSpec{lit("add"), lit("table"), fam, table}, Note: "建 kore 表"},
		{Tokens: []TokenSpec{lit("delete"), lit("table"), fam, table}, Note: "删 kore 表"},
		{Tokens: []TokenSpec{lit("add"), lit("set"), fam, table, chain, lit("{"), lit("type"), shp(shapeNftSetType),
			lit(";"), lit("flags"), shp(shapeNftSetFlags), lit(";"), lit("}")}, Note: "建集合"},
		{Tokens: []TokenSpec{lit("add"), lit("chain"), fam, table, chain, lit("{"), lit("type"), lit("filter"),
			lit("hook"), shp(shapeNftHook), lit("priority"), shp(shapeNftPriority), lit(";"),
			lit("policy"), shp(shapeNftPolicy), lit(";"), lit("}")}, Note: "建 base chain"},
		{Tokens: []TokenSpec{lit("flush"), lit("chain"), fam, table, chain}, Note: "清空链"},
		{Tokens: []TokenSpec{lit("add"), lit("element"), fam, table, chain},
			Tail: []ArgShape{{Name: "nft-set-open", Pattern: regexp.MustCompile(`^\{$`)},
				shapeIPOrCIDR,
				{Name: "nft-set-close", Pattern: regexp.MustCompile(`^\}$`)}},
			Note: "加集合元素"},
		{Tokens: []TokenSpec{lit("add"), lit("element"), fam, table, chain},
			Tail: []ArgShape{{Name: "nft-set-open", Pattern: regexp.MustCompile(`^\{$`)},
				shapeIPOrCIDR,
				{Name: "nft-timeout-kw", Pattern: regexp.MustCompile(`^timeout$`)},
				shapeNftTimeout,
				{Name: "nft-set-close", Pattern: regexp.MustCompile(`^\}$`)}},
			Note: "加带超时的集合元素"},
		{Tokens: []TokenSpec{lit("delete"), lit("element"), fam, table, chain},
			Tail: []ArgShape{{Name: "nft-set-open", Pattern: regexp.MustCompile(`^\{$`)},
				shapeIPOrCIDR,
				{Name: "nft-set-close", Pattern: regexp.MustCompile(`^\}$`)}},
			Note: "删集合元素"},
		{Tokens: []TokenSpec{lit("list"), lit("table"), fam, table}, Note: "列出 kore 表"},
		{Tokens: []TokenSpec{lit("-j"), lit("list"), lit("table"), fam, table}, Note: "列出 kore 表（JSON）"},
		{Tokens: []TokenSpec{lit("-a"), lit("-j"), lit("list"), lit("table"), fam, table}, Note: "列出 kore 表（句柄+JSON）"},
		{Tokens: []TokenSpec{lit("list"), lit("set"), fam, table, chain}, Note: "列出集合"},
		{Tokens: []TokenSpec{lit("-j"), lit("list"), lit("set"), fam, table, chain}, Note: "列出集合（JSON）"},
		{Tokens: []TokenSpec{lit("list"), lit("ruleset")}, Note: "列出全部规则"},
		{Tokens: []TokenSpec{lit("list"), lit("tables")}, Note: "列出全部表"},
	}

	// add rule：语句头后接 1..28 个表达式 token。表达式 token 形状统一，
	// 因此这里按「表达式 token 数」枚举，保证追加参数无法延长成另一条语句。
	for count := 1; count <= 28; count++ {
		tokens := []TokenSpec{lit("add"), lit("rule"), fam, table, chain}
		for index := 0; index < count; index++ {
			tokens = append(tokens, expr)
		}
		patterns = append(patterns, CommandPattern{Tokens: tokens, Note: "加链规则"})
	}

	// 受控追加形态（ADR-0022 增补，2026-11-23）：固定语句头 + 运行时追加表达式 token。
	// 红线：追加 token 必须逐位是 nft 表达式形状（shapeNftExpr 已禁 `;`/引号/反引号/`$`/换行
	// 与 include/define），且最多 28 个 ⇒ 只能拼成**一条**规则，不能拼出第二条语句。
	patterns = append(patterns, CommandPattern{
		Tokens:     []TokenSpec{lit("add"), lit("rule"), fam, table, chain},
		Tail:       []ArgShape{shapeNftExpr},
		TailRepeat: true,
		Note:       "加链规则（固定头 + 追加表达式 token，单语句）",
	})
	patterns = append(patterns, CommandPattern{
		Tokens: []TokenSpec{lit("delete"), lit("rule"), fam, table, chain, lit("handle")},
		Tail:   []ArgShape{shapeNftHandle},
		Note:   "按 handle 删链规则",
	})
	return patterns
}

// shapeChainName 是 iptables 链名（含内建链与用户链）。
var shapeChainName = ArgShape{Name: "chain-name",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9_-]{1,32}$`)}

// shapeIPTables 是 iptables 表名。
var shapeIPTables = ArgShape{Name: "iptables-table",
	Pattern: regexp.MustCompile(`^(?:filter|nat|mangle|raw|security)$`)}

// shapeUnitName 是 systemd 单元名（拒绝 glob 与路径分隔符）。
var shapeUnitName = ArgShape{Name: "unit-name",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9@][A-Za-z0-9@._:\\-]{0,127}$`)}

// shapeUserName 是 passwd 用户名（crontab -u 用）。
var shapeUserName = ArgShape{Name: "user-name",
	Pattern: regexp.MustCompile(`^[a-z_][a-z0-9_-]{0,31}$`)}

// shapeUserGroup 是 chown 的属主[:属组]。
var shapeUserGroup = ArgShape{Name: "user[:group]",
	Pattern: regexp.MustCompile(`^[a-z_][a-z0-9_-]{0,31}(?::[a-z_][a-z0-9_-]{0,31})?$`)}

// shapeOctalMode 是三位八进制权限位。
//
// **刻意只允许三位**：四位八进制（如 4755）会带 setuid/setgid/sticky 位，
// 那正是「把插件自己的二进制变成 root 后门」的最短路径。
var shapeOctalMode = ArgShape{Name: "octal-mode",
	Pattern: regexp.MustCompile(`^[0-7]{3}$`)}

// shapeKorePath 是 kore 自有运行路径（/etc/kore、/var/lib/kore、/var/log/kore、/run/kore）。
var shapeKorePath = ArgShape{Name: "kore-path",
	Pattern: regexp.MustCompile(`^/(?:etc|var/lib|var/log|run)/kore(?:/[A-Za-z0-9._@+-]+)+$`)}

// shapeContainerRef 是 docker 容器引用（名称或 12/64 位 id）。
var shapeContainerRef = ArgShape{Name: "container-ref",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$`)}

// shapeUFWTarget 是 ufw 的目标：端口、端口/协议、端口列表或应用配置名。
var shapeUFWTarget = ArgShape{Name: "ufw-target",
	Pattern: regexp.MustCompile(`^(?:[A-Za-z][A-Za-z0-9._+-]{0,63}|[1-9][0-9]{0,4}(?:,[1-9][0-9]{0,4})*(?:/(?:tcp|udp))?)$`),
	Check: func(value string) bool {
		head := value
		if index := strings.IndexByte(value, '/'); index >= 0 {
			head = value[:index]
		}
		for _, part := range strings.Split(head, ",") {
			if part == "" || part[0] < '0' || part[0] > '9' {
				return true // 应用配置名，不按端口校验
			}
			port, err := strconv.Atoi(part)
			if err != nil || port < 1 || port > 65535 {
				return false
			}
		}
		return true
	},
}

// shapeNftFamily 是 nft 地址族。
var shapeNftFamily = ArgShape{Name: "nft-family",
	Pattern: regexp.MustCompile(`^(?:inet|ip|ip6|arp|bridge)$`)}

// shapeKoreNftTable 是 kore 自有 nft 表名：**必须 kore_ 前缀**，防插件操作别的表。
var shapeKoreNftTable = ArgShape{Name: "kore-nft-table",
	Pattern: regexp.MustCompile(`^kore_[a-z0-9_]{1,24}$`)}

// shapeNftName 是表内的集合/链名。
var shapeNftName = ArgShape{Name: "nft-name",
	Pattern: regexp.MustCompile(`^[a-z][a-z0-9_]{0,31}$`)}

// shapeNftSetType 是集合元素类型。
var shapeNftSetType = ArgShape{Name: "nft-set-type",
	Pattern: regexp.MustCompile(`^(?:ipv4_addr|ipv6_addr|inet_service|ether_addr)$`)}

// shapeNftSetFlags 是集合 flags（interval/timeout 的逗号组合）。
var shapeNftSetFlags = ArgShape{Name: "nft-set-flags",
	Pattern: regexp.MustCompile(`^(?:interval|timeout)(?:,(?:interval|timeout))?$`)}

// shapeNftHook 是 base chain 的 hook 点。
var shapeNftHook = ArgShape{Name: "nft-hook",
	Pattern: regexp.MustCompile(`^(?:prerouting|input|forward|output|postrouting)$`)}

// shapeNftPriority 是链优先级（数值或标准优先级名）。
var shapeNftPriority = ArgShape{Name: "nft-priority",
	Pattern: regexp.MustCompile(`^(?:-?[0-9]{1,4}|raw|mangle|dstnat|filter|security|srcnat|conntrack|first|last)$`)}

// shapeNftPolicy 是链策略。
var shapeNftPolicy = ArgShape{Name: "nft-policy",
	Pattern: regexp.MustCompile(`^(?:accept|drop)$`)}

// shapeNftExpr 是 nft 表达式的单个 token。
//
// 允许：字母数字、`_.:@/[]{}()!<>=&|+,*~-`；禁止：空白、`;`、引号、反引号、`$`、
// 换行（这些是「把追加参数拼成第二语句」的唯一通道）。首字符不得是 `-`，否则会被
// nft 当成自己的选项（如 `-f` 读脚本文件）。
var shapeNftExpr = ArgShape{Name: "nft-expr-token",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9_.:@/\[\]{}()!<>=&|+,*~][A-Za-z0-9_.:@/\[\]{}()!<>=&|+,*~-]{0,63}$`),
	Check: func(value string) bool {
		// `include` / `define` 是 nft 的**指令**关键字，不是规则表达式：放进规则里会读文件/展开宏。
		switch value {
		case "include", "define":
			return false
		}
		return true
	}}

// shapeNftTimeout 是 nft 集合元素超时（1s..999999d）。
var shapeNftTimeout = ArgShape{Name: "nft-timeout",
	Pattern: regexp.MustCompile(`^[1-9][0-9]{0,5}(?:s|m|h|d)$`)}

// shapeNftHandle 是 nft 规则的 handle（`nft -a list` 里的编号），正整数。
var shapeNftHandle = ArgShape{Name: "nft-handle",
	Pattern: regexp.MustCompile(`^[1-9][0-9]{0,9}$`)}

// shapeIfaceName 是网络接口名。
var shapeIfaceName = ArgShape{Name: "iface-name",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9_.@-]{1,15}$`)}

// shapeDNSLink 是 resolvectl 追加段里的链路名。
//
// 在 shapeIfaceName 之上拒绝「看起来像 IP」的值：`resolvectl dns 1.1.1.1` 会被
// 程序解释成链路名 1.1.1.1，而调用方通常想传的是上游服务器——首值位置必须
// 明确是网卡，避免「少写一个 iface 就静默写错链路」。
var shapeDNSLink = ArgShape{Name: "dns-link",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9_.@-]{1,15}$`),
	Check:   func(value string) bool { return net.ParseIP(value) == nil }}

// shapeDNSName 是 DNS 域名 / FQDN（端点允许尾点，标签允许下划线）。
var shapeDNSName = ArgShape{Name: "dns-name",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,251}[A-Za-z0-9_])?\.?$`),
	Check: func(value string) bool {
		return !strings.Contains(value, "..")
	},
}

// shapeDNSType 是 DNS 记录类型。
var shapeDNSType = ArgShape{Name: "dns-type",
	Pattern: regexp.MustCompile(`^(?:A|AAAA|CAA|CNAME|DNSKEY|DS|HTTPS|MX|NAPTR|NS|PTR|SOA|SRV|SSHFP|SVCB|TLSA|TXT|ANY)$`)}

// shapeDigServer 是 dig 的 `@server` 参数（IP 或主机名）。
var shapeDigServer = ArgShape{Name: "@server",
	Pattern: regexp.MustCompile(`^@(?:[0-9A-Fa-f:.]{2,45}|[A-Za-z0-9_][A-Za-z0-9_.-]{0,251})$`),
	Check: func(value string) bool {
		host := strings.TrimPrefix(value, "@")
		if strings.Contains(host, ":") || net.ParseIP(host) != nil {
			return true
		}
		return !strings.Contains(host, "..")
	},
}

// shapeDigOption 是 dig 的 `+option` 白名单（不提供 `+trace` 之外的写/读文件开关）。
var shapeDigOption = ArgShape{Name: "dig-option",
	Pattern: regexp.MustCompile(`^\+(?:short|noall|answer|authority|additional|tcp|notcp|dnssec|norecurse|recurse|besteffort|time=[1-9][0-9]?|tries=[1-9][0-9]?)$`)}

// shapeUnboundOption 是 unbound-control get_option 的配置键。
var shapeUnboundOption = ArgShape{Name: "unbound-option",
	Pattern: regexp.MustCompile(`^[a-z][a-z0-9_.:-]{0,63}$`)}

// shapeJailName 是 fail2ban jail 名。
var shapeJailName = ArgShape{Name: "fail2ban-jail",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$`)}

// ---- 宿主机管理面形状（ADR-0073）----

// protectedServiceUnits 是 systemctl 写动词在**形状层**拒绝的 unit 前缀/名字。
//
// 理由逐条见 ADR-0073 §3.3：kore 自身（管理面失联）、systemd 核心族、dbus、
// ssh/sshd（把管理员锁在门外）。注意这里用前缀匹配，因此 `sshd@eth0.service`
// 这类带实例后缀的写法同样被拒。
var protectedServiceUnits = []string{
	"kore.service",
	"systemd-",
	"dbus",
	"ssh",
	"sshd",
}

// shapeWritableServiceUnit 是 systemctl 写动词的 unit 名。
//
// 严格 `^[a-zA-Z0-9:_.@-]+\.(service|timer|socket)$`：拒绝 glob、路径分隔符、空白、
// 引号、`$` 等；再由 Check 拒绝受保护名单。unit 名最长 128 字符与 shapeUnitName 同口径。
var shapeWritableServiceUnit = ArgShape{Name: "writable-service-unit",
	Pattern: regexp.MustCompile(`^[a-zA-Z0-9:_.@-]{1,124}\.(?:service|timer|socket)$`),
	Check: func(value string) bool {
		for _, prefix := range protectedServiceUnits {
			if strings.HasPrefix(value, prefix) {
				return false
			}
		}
		return true
	},
}

// shapeStaticHostname 是 hostnamectl set-hostname 的静态主机名。
//
// 允许单标签或点分域名（FQDN）——ADR-0073 §2.2 要求「合法域名形状」，但拒绝下划线、
// 首尾连字符、空标签、超 253 字符，也拒绝路径分隔符与 shell 元字符（虽然 argv 不经
// shell，仍不让 hostname 携带会被其它工具解释的字符）。
var shapeStaticHostname = ArgShape{Name: "static-hostname",
	Pattern: regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$`),
	Check: func(value string) bool {
		return len(value) <= 253 && !strings.Contains(value, "..")
	},
}

// shapeIANATimezone 是 IANA 时区名（顶层区域闭集 + 子集段）。
//
// 校验的是「不会把任意路径片段交给一个会去 /usr/share/zoneinfo 拼路径的程序」：
// 顶层是闭集，段字符集禁 `.` 与 `/..`（后者已由字符集挡住，Check 再显式拒绝）。
var shapeIANATimezone = ArgShape{Name: "iana-timezone",
	// 顶层区域后**允许 0 段**：`UTC` / `GMT` / `Factory` 本身就是完整时区名（不带斜杠），
	// `Asia/Shanghai` 这类才带子段。此前强制 `{1,3}` 会把合法 `UTC` 判非法。
	Pattern: regexp.MustCompile(`^(?:UTC|GMT|Zulu|Universal|Factory)(?:/[A-Za-z0-9_+-]+){0,1}$|^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)(?:/[A-Za-z0-9_+-]+){1,3}$`),
	Check: func(value string) bool {
		if len(value) > 64 {
			return false
		}
		for _, segment := range strings.Split(value, "/") {
			if segment == "" || segment == "." || segment == ".." {
				return false
			}
		}
		return true
	},
}

// hostSysctlKey 是一个可写 sysctl 键的数值区间（白名单）。
type hostSysctlKey struct {
	min  int
	max  int
	pair bool // true = 允许「整数 整数」对（端口范围）
}

// hostSysctlKeys 是 `sysctl -w` 允许写入的键与区间。
//
// 刻意只有性能调优键：不含 kernel.*（core_pattern 是提权面）、
// 不含 net.ipv4.ip_forward（改转发拓扑）、不含 vm.overcommit*（改内存承诺语义）。
var hostSysctlKeys = map[string]hostSysctlKey{
	"net.core.somaxconn":           {min: 1, max: 65535},
	"net.core.netdev_max_backlog":  {min: 1, max: 100000},
	"net.ipv4.ip_local_port_range": {min: 1, max: 65535, pair: true},
	"vm.swappiness":                {min: 0, max: 100},
	"vm.dirty_ratio":               {min: 1, max: 99},
	"vm.dirty_background_ratio":    {min: 0, max: 99},
	"fs.file-max":                  {min: 1024, max: 2147483647},
}

// shapeSysctlAssignment 是 `sysctl -w` 的单个 `key=value` 参数。
var shapeSysctlAssignment = ArgShape{Name: "sysctl-key=value",
	Pattern: regexp.MustCompile(`^[a-z][a-z0-9._-]{2,63}=(?:[0-9]{1,10}|[0-9]{1,5} [0-9]{1,5})$`),
	Check: func(value string) bool {
		key, raw, ok := strings.Cut(value, "=")
		if !ok {
			return false
		}
		spec, ok := hostSysctlKeys[key]
		if !ok {
			return false
		}
		if spec.pair {
			fields := strings.Fields(raw)
			if len(fields) != 2 {
				return false
			}
			low, errLow := strconv.Atoi(fields[0])
			high, errHigh := strconv.Atoi(fields[1])
			if errLow != nil || errHigh != nil {
				return false
			}
			return low >= spec.min && low <= spec.max && high >= spec.min && high <= spec.max && low < high
		}
		number, err := strconv.Atoi(raw)
		if err != nil {
			return false
		}
		return number >= spec.min && number <= spec.max
	},
}

// shapeKoreSwapPath 是 swapon/swapoff 允许的路径：kore 自有数据根下的交换文件。
var shapeKoreSwapPath = ArgShape{Name: "kore-swap-path",
	Pattern: regexp.MustCompile(`^/(?:var/lib/kore|opt/kore)/[A-Za-z0-9._@+-]+(?:/[A-Za-z0-9._@+-]+)*$`)}

// shapeDevicePath 是 mount 的设备路径（仅 /dev/* 下的块设备/标签）。
var shapeDevicePath = ArgShape{Name: "device-path",
	Pattern: regexp.MustCompile(`^/dev/[A-Za-z0-9._-]{1,64}$`)}

// shapeMountPoint 是 mount/umount 的受控挂载点前缀。
//
// 闭集前缀排除了 `/`、`/etc`、`/usr`、`/var`、`/boot`、`/home` 等所有关键系统目录；
// 拒绝 `..` 段与超长路径，避免用 `/mnt/../../etc` 绕过前缀检查。
var shapeMountPoint = ArgShape{Name: "mount-point",
	Pattern: regexp.MustCompile(`^/(?:mnt|media|srv|var/lib/kore)(?:/[A-Za-z0-9._@+-]+){0,16}/?$`),
	Check: func(value string) bool {
		return !strings.Contains(value, "..")
	},
}

// shapeMountOptions 是 mount -o 的受控选项（逗号分隔，闭集）。
//
// 刻意不含 bind/rbind/move：它们能把挂载点挪到任意目录，等价于绕过挂载点白名单。
var shapeMountOptions = ArgShape{Name: "mount-options",
	Pattern: regexp.MustCompile(`^(?:ro|rw|nosuid|nodev|noexec|relatime|noatime|defaults)(?:,(?:ro|rw|nosuid|nodev|noexec|relatime|noatime|defaults))*$`)}

// shapeIPAddress 是纯 IP（无 CIDR），用于 ip route via 与 neigh show。
var shapeIPAddress = ArgShape{Name: "ip-address",
	Pattern: regexp.MustCompile(`^[0-9A-Fa-f:.]{2,45}$`),
	Check: func(value string) bool {
		return net.ParseIP(value) != nil
	},
}

// shapeCIDRBits 是带前缀长度的 IPv4/IPv6 CIDR（`ip addr replace` 用）。
var shapeCIDRBits = ArgShape{Name: "cidr",
	Pattern: regexp.MustCompile(`^[0-9A-Fa-f:.]{2,45}/(?:12[0-8]|1[01][0-9]|[1-9]?[0-9]|3[0-2])$`),
	Check: func(value string) bool {
		address, bits, ok := strings.Cut(value, "/")
		if !ok {
			return false
		}
		ip := net.ParseIP(address)
		if ip == nil {
			return false
		}
		prefix, err := strconv.Atoi(bits)
		if err != nil {
			return false
		}
		width := 32
		if ip.To4() == nil {
			width = 128
		}
		return prefix >= 0 && prefix <= width
	},
}

// shapeRouteDst 是 ip route 的目标（CIDR 或 default）。
var shapeRouteDst = ArgShape{Name: "route-destination",
	Pattern: regexp.MustCompile(`^default$|^[0-9A-Fa-f:.]{2,45}/(?:12[0-8]|1[01][0-9]|[1-9]?[0-9]|3[0-2])$`),
	Check: func(value string) bool {
		if value == "default" {
			return true
		}
		return shapeCIDRBits.Match(value)
	},
}

// shapeNmcliConn 是 nmcli 连接名（不等于网卡名，字符集与接口名同口径但允许更长）。
var shapeNmcliConn = ArgShape{Name: "nmcli-connection",
	// nmcli 连接名（如 `Wired connection 1`）天然含空格；argv[0..] 不经 shell，
	// 单个 argv 元素里的空格不会被拆成新参数，因此允许它，但仍拒绝 shell 元字符
	// 与控制字符（防止交给别的解析器时出现语义分裂）。
	Pattern: regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 _.@-]{0,63}$`),
	Check: func(value string) bool {
		return !strings.ContainsAny(value, "\n\r\t;$`'\"\\|&<>")
	},
}

// shapeNmcliBool 是 nmcli 的 yes/no 值。
var shapeNmcliBool = ArgShape{Name: "nmcli-bool",
	Pattern: regexp.MustCompile(`^(?:yes|no)$`)}

// shapeNmcliMethod 是 nmcli 的 ipv4.method 闭集。
//
// 只允许三值：`link-local` / `shared` / `auto` 之外的取值会改写 NM 的连接语义
// （shared 会起 dnsmasq 开热点），因此按 ADR-0073「只开放已闭合属性」的口径封闭。
var shapeNmcliMethod = ArgShape{Name: "nmcli-ipv4-method",
	Pattern: regexp.MustCompile(`^(?:auto|manual|disabled)$`)}

// shapeLinkState 是 `ip link set` 允许的链路状态（闭集，只有 up / down）。
//
// 刻意只有这两个：`ip link set` 的其余形态（`type ...` / `master ...` / `mtu ...`）
// 能改写网络拓扑，属 ADR-0073 §2.2 明确拒绝的面。
var shapeLinkState = ArgShape{Name: "link-state",
	Pattern: regexp.MustCompile(`^(?:up|down)$`)}

// shapeDNSServerList 是 DNS 上游列表：单个 IP 或逗号分隔的 1..4 个 IP。
//
// 上限 4 与 network 插件的 maxDNSUpstreams 一致（types.go:102）；只接受 IP（不是
// 主机名）——DNS 上游写主机名会让解析形成自依赖，且主机名形状远宽于 IP。
var shapeDNSServerList = ArgShape{Name: "dns-server-list",
	Pattern: regexp.MustCompile(`^[0-9A-Fa-f:.]{2,45}(?:,[0-9A-Fa-f:.]{2,45}){0,3}$`),
	Check: func(value string) bool {
		parts := strings.Split(value, ",")
		if len(parts) == 0 || len(parts) > 4 {
			return false
		}
		for _, part := range parts {
			if net.ParseIP(part) == nil {
				return false
			}
		}
		return true
	}}

// shapeManagedDBPackage 是 kore 允许安装/升级的数据库软件包闭集（ADR-0074）。
//
// 刻意不是通用包名形状：apt-get/dnf 的 postinst 以 root 执行，安装任意包等价于
// 任意 root 代码执行。闭集也是「未使用的包不进表」的延续：新增软件包属安全边界
// 调整，必须改本表并走 ADR。
var shapeManagedDBPackage = ArgShape{Name: "managed-db-package",
	Pattern: regexp.MustCompile(`^(?:mysql-server|default-mysql-server|mariadb-server|postgresql|postgresql-1[0-9]|postgresql-server)$`)}

// shapeContainerEnginePackage 是 ADR-0075 新增的容器引擎包闭集（docker.io / docker-ce /
// containerd.io）；podman 与任何闭集外包名都不进表。与数据库闭集并列、互不放宽：
// 只挂在 apt-get / dnf 的安装与仅升级语句 Tail 上，remove 语句不挂（不开放引擎卸载）。
var shapeContainerEnginePackage = ArgShape{Name: "container-engine-package",
	Pattern: regexp.MustCompile(`^(?:docker\.io|docker-ce|containerd\.io)$`)}

// IsManagedPackage 报告包名是否在受控闭集内（账本回滚与运行时 purge op 复用）。
//
// 必须同时覆盖数据库与容器引擎两个闭集：ADR-0075 §2.2 第 4 条要求引擎安装动作
// writes_host=true + purge_kind=package.remove 在 changes.jsonl 落可回滚记录，而
// purge_op 的包名门禁正是本函数（rootaction.go:141 的 validatePurgeOp、
// cmd/kored/changes.go:195 的回滚执行路径）。若这里仍只认数据库包，引擎安装就
// 无法回滚，与该裁决不一致。
// 「remove 语句不认引擎包」只约束插件声明的 apt-get/dnf remove 形状（Tail 仍为
// shapeManagedDBPackage）；package.remove 只能由已声明 purge_kind 的动作在运行时
// 用其追加参数生成（rootaction.go:81/104），不构成独立开放引擎卸载的入口。
func IsManagedPackage(pkg string) bool {
	return shapeManagedDBPackage.Match(pkg) || shapeContainerEnginePackage.Match(pkg)
}

// shapePGMajor 是 PostgreSQL 主版本号（10–19）。
var shapePGMajor = ArgShape{Name: "pg-major", Pattern: regexp.MustCompile(`^1[0-9]$`)}

// shapePGCluster 是 PostgreSQL 集群名（postgresql-common 的命名约束）。
var shapePGCluster = ArgShape{Name: "pg-cluster", Pattern: regexp.MustCompile(`^[a-z][a-z0-9_-]{0,31}$`)}

// shapeIPOrCIDR 是 IPv4/IPv6 地址或 CIDR（集合元素与封禁参数用）。
var shapeIPOrCIDR = ArgShape{Name: "ipv4-or-ipv6[/cidr]",
	Pattern: regexp.MustCompile(`^[0-9A-Fa-f:.]{2,45}(?:/(?:12[0-8]|[1-9]?[0-9]|3[0-2])?)?$`),
	Check: func(value string) bool {
		address, bits, hasBits := strings.Cut(value, "/")
		ip := net.ParseIP(address)
		if ip == nil {
			return false
		}
		if !hasBits {
			return true
		}
		prefix, err := strconv.Atoi(bits)
		if err != nil {
			return false
		}
		width := 32
		if ip.To4() == nil {
			width = 128
		}
		return prefix >= 0 && prefix <= width
	},
}

// ValidateRootArgv 校验一条 root 动作的**声明 argv** 是否落在受控形状内。
//
// 追加参数（运行时由插件进程给出）请用 ValidateRootAppendedArgv 单独校验。
func ValidateRootArgv(declared []string) error {
	return validateRootArgv(declared, nil)
}

// ValidateRootAppendedArgv 校验「声明 argv + 运行时追加参数」的合成结果。
//
// 这是提权通道的**执行期**校验点：声明 argv 来自 info.json（用户确认过），追加参数
// 来自插件进程（可能已被攻破），因此追加部分只能落在该动作命中形状的 Tail 上。
func ValidateRootAppendedArgv(declared, appended []string) error {
	return validateRootArgv(declared, appended)
}

// validateRootArgv 是声明/追加两层的唯一实现。
func validateRootArgv(declared, appended []string) error {
	if len(declared) == 0 {
		return fmt.Errorf("argv 不能为空")
	}
	name, err := resolveCommandName(declared[0])
	if err != nil {
		return err
	}
	policy, ok := RootCommandPolicies[name]
	if !ok {
		return fmt.Errorf("argv[0]=%q 不在受控命令白名单内（允许：%s）", declared[0], allowedCommandNames())
	}
	// 追加参数先做控制字符拒绝：FlattenArgs 会把换行/制表按空白切开，
	// 否则看似一个参数、实际被展开成多个 token。含控制字符的一律拒绝。
	for _, value := range appended {
		if strings.ContainsAny(value, "\n\r\t") {
			return fmt.Errorf("追加参数含控制字符（换行/制表）被拒绝：%q", value)
		}
	}
	declaredTokens := declared[1:]
	appendedTokens := appended
	if policy.FlattenArgs {
		declaredTokens = flattenTokens(declaredTokens)
		appendedTokens = flattenTokens(appended)
	}
	segments := splitStatements(declaredTokens)
	maxStatements := policy.MaxStatements
	if maxStatements <= 0 {
		maxStatements = 1
	}
	if len(segments) == 0 {
		segments = [][]string{{}}
	}
	if len(segments) > maxStatements {
		return fmt.Errorf("%s 单条动作最多 %d 条语句（当前 %d，以独立 \";\" 元素分隔）",
			name, maxStatements, len(segments))
	}
	var tailErr error
	for index, segment := range segments {
		candidates := matchStatements(policy.Patterns, segment)
		if len(candidates) == 0 {
			return fmt.Errorf("%s 的语句 %q 不在受控形状内（允许：%s）", name,
				strings.Join(segment, " "), describePatterns(policy.Patterns))
		}
		isLast := index == len(segments)-1
		if !isLast {
			if len(appendedTokens) > 0 {
				return fmt.Errorf("%s：追加参数只能附在**最后一条语句**之后（当前语句 %q）", name,
					strings.Join(segment, " "))
			}
			continue
		}
		// 同一段 token 可能命中多个形状（如「加元素」与「加带超时元素」），
		// 以**追加参数也匹配**的那个为准；全不匹配时返回最接近的错误。
		matched := false
		for _, pattern := range candidates {
			if err := checkTail(name, pattern, appendedTokens); err != nil {
				if tailErr == nil {
					tailErr = err
				}
				continue
			}
			matched = true
			break
		}
		if !matched {
			if tailErr == nil {
				tailErr = fmt.Errorf("%s 的该形状不接受追加参数（收到 %q）", name, appended)
			}
			return tailErr
		}
	}
	return nil
}

// checkTail 校验追加参数是否匹配命中的 pattern 的 Tail。
// maxTailRepeat 是 TailRepeat 形状允许的追加参数上限（nft 表达式 token 至多 28 个）。
const maxTailRepeat = 28

func checkTail(name string, pattern CommandPattern, appended []string) error {
	if len(appended) == 0 {
		return nil
	}
	if len(pattern.Tail) == 0 {
		return fmt.Errorf("%s 的该形状不接受追加参数（收到 %q）", name, appended)
	}
	if pattern.TailRepeat && len(appended) > maxTailRepeat {
		return fmt.Errorf("%s 的该形状最多 %d 个追加参数（收到 %d 个）", name, maxTailRepeat, len(appended))
	}
	if !pattern.TailRepeat && len(appended) != len(pattern.Tail) {
		return fmt.Errorf("%s 的该形状要求 %d 个追加参数（收到 %d 个：%q）",
			name, len(pattern.Tail), len(appended), appended)
	}
	for index, value := range appended {
		shape := pattern.Tail[len(pattern.Tail)-1]
		if index < len(pattern.Tail) {
			shape = pattern.Tail[index]
		}
		if !shape.Match(value) {
			return fmt.Errorf("%s 追加参数[%d]=%q 不满足形状 <%s>", name, index, value, shape.Name)
		}
	}
	return nil
}

// flattenTokens 按空白把 argv 元素再切成 token（仅对 FlattenArgs 的命令生效）。
func flattenTokens(tokens []string) []string {
	flat := make([]string, 0, len(tokens))
	for _, token := range tokens {
		flat = append(flat, strings.Fields(token)...)
	}
	return flat
}

// splitStatements 按**顶层**独立 `;` 元素切分语句。
//
// 花括号内的 `;` 是集合/链定义的一部分（`{ type ipv4_addr; flags interval; }`），
// 不切分；连续/首尾分隔符保留为空语句，由形状匹配拒绝——不静默忽略 `; ;`。
func splitStatements(tokens []string) [][]string {
	segments := make([][]string, 0, 1)
	current := make([]string, 0, len(tokens))
	depth := 0
	for _, token := range tokens {
		switch token {
		case "{":
			depth++
		case "}":
			if depth > 0 {
				depth--
			}
		case ";":
			if depth == 0 {
				segments = append(segments, current)
				current = make([]string, 0, len(tokens))
				continue
			}
		}
		current = append(current, token)
	}
	segments = append(segments, current)
	return segments
}

// matchStatements 返回所有逐位匹配该语句的形状（可能多条：同一 token 序列的
// 不同追加参数形状）。
func matchStatements(patterns []CommandPattern, segment []string) []CommandPattern {
	matches := make([]CommandPattern, 0, 2)
	for _, pattern := range patterns {
		if len(pattern.Tokens) != len(segment) {
			continue
		}
		matched := true
		for index, spec := range pattern.Tokens {
			if !spec.matches(segment[index]) {
				matched = false
				break
			}
		}
		if matched {
			matches = append(matches, pattern)
		}
	}
	return matches
}

// resolveCommandName 把 argv[0] 归一为白名单键：命令名原样，绝对路径取 basename
// 并限定在系统二进制目录内。
func resolveCommandName(program string) (string, error) {
	if !strings.HasPrefix(program, "/") {
		if strings.ContainsAny(program, `/\`) {
			return "", fmt.Errorf("argv[0]=%q 既不是绝对路径也不是命令名", program)
		}
		return program, nil
	}
	cleaned := pathClean(program)
	if cleaned == "/" || cleaned != program {
		return "", fmt.Errorf("argv[0]=%q 不是规范化的绝对路径", program)
	}
	dir := cleaned[:strings.LastIndexByte(cleaned, '/')]
	if dir == "" {
		dir = "/"
	}
	if _, ok := sysBinaryDirs[dir]; !ok {
		return "", fmt.Errorf("argv[0]=%q 所在目录不在系统二进制目录内（允许：%s）",
			program, strings.Join(sortedKeys(sysBinaryDirs), "/"))
	}
	return cleaned[strings.LastIndexByte(cleaned, '/')+1:], nil
}

// pathClean 是 path.Clean 的薄包装（此文件不 import path，避免与 URL 语义混淆）。
func pathClean(value string) string {
	parts := strings.Split(value, "/")
	stack := make([]string, 0, len(parts))
	for _, part := range parts {
		switch part {
		case "", ".":
			continue
		case "..":
			if len(stack) > 0 {
				stack = stack[:len(stack)-1]
			}
		default:
			stack = append(stack, part)
		}
	}
	return "/" + strings.Join(stack, "/")
}

// sortedKeys 返回有序 key 列表（错误提示稳定）。
func sortedKeys(values map[string]struct{}) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// describePatterns 把形状表压成一行提示（最多 6 条，避免错误体膨胀）。
func describePatterns(patterns []CommandPattern) string {
	parts := make([]string, 0, len(patterns))
	for _, pattern := range patterns {
		if len(parts) >= 6 {
			parts = append(parts, "…")
			break
		}
		tokens := make([]string, 0, len(pattern.Tokens))
		for _, spec := range pattern.Tokens {
			tokens = append(tokens, spec.describe())
		}
		text := strings.Join(tokens, " ")
		if len(pattern.Tail) > 0 {
			tail := make([]string, 0, len(pattern.Tail))
			for _, shape := range pattern.Tail {
				tail = append(tail, "<"+shape.Name+">")
			}
			text += " + " + strings.Join(tail, " ")
		}
		parts = append(parts, strings.TrimSpace(text))
	}
	return strings.Join(parts, " | ")
}
