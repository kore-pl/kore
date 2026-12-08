package pluginapi

import (
	"strings"
	"testing"
)

// 本文件是 ADR-0073 宿主机管理面的判据锁定。
//
// 纪律：判据随 ADR 更新，不是放宽。旧口径「systemctl 全部写动词拒绝」只有一个断言
// （restart sshd 必拒），无法区分「保护名单生效」与「写动词根本没开」。新口径把它
// 拆成两侧：合法非保护 unit 必须放行（证明 service 插件真能用）+ 保护 unit 必须拒绝
// （证明保护名单真生效）。任何一侧失效都会红。

// TestSystemctlWriteVerbsPairedJudgement 是 ADR-0073 §3.5 的成对判据。
func TestSystemctlWriteVerbsPairedJudgement(t *testing.T) {
	writeVerbs := []string{"start", "stop", "restart", "reload", "enable", "disable"}

	// ① 非保护 unit：六个写动词全部必须放行。
	for _, verb := range writeVerbs {
		verb := verb
		t.Run("非保护_unit_放行_"+verb, func(t *testing.T) {
			mustValidate(t, "systemctl", verb, "nginx.service")
		})
	}

	// ② 保护名单：即使 unit 形状合法，也必须拒绝。
	protected := []string{
		"kore.service",
		"systemd-journald.service",
		"dbus.service",
		"ssh.service",
		"sshd.service",
		"ssh.socket",
	}
	for _, unit := range protected {
		unit := unit
		t.Run("保护_unit_拒绝_"+unit, func(t *testing.T) {
			mustReject(t, "不在受控形状内", "systemctl", "restart", unit)
		})
	}

	// ③ unit 形状越界：路径分隔符 / glob / 无后缀 / 危险字符。
	for _, unit := range []string{
		"../../etc/passwd.service",
		"*.service",
		"nginx",
		"nginx.service;rm",
		"nginx.service\nrm",
		"nginx@.service/extra", // 路径分隔符不是合法 unit 形状
	} {
		unit := unit
		t.Run("unit_形状越界_"+strings.ReplaceAll(unit, "/", "_"), func(t *testing.T) {
			mustReject(t, "不在受控形状内", "systemctl", "restart", unit)
		})
	}
}

// TestHostAdminLegalShapes 覆盖 ADR-0073 九个新命令的合法形状（每个命令至少一条）。
func TestHostAdminLegalShapes(t *testing.T) {
	cases := [][]string{
		// hostnamectl：单标签 + FQDN + 显式 --static
		{"hostnamectl", "status"},
		{"hostnamectl", "set-hostname", "kore-host"},
		{"hostnamectl", "set-hostname", "node01.example.com"},
		{"hostnamectl", "set-hostname", "--static", "kore-host"},
		// timedatectl：IANA 闭集顶层区域
		{"timedatectl", "status"},
		{"timedatectl", "set-timezone", "UTC"},
		{"timedatectl", "set-timezone", "Asia/Shanghai"},
		{"timedatectl", "set-timezone", "Etc/GMT-8"},
		// sysctl：白名单键 + 数值区间 + 端口范围对
		{"sysctl", "-w", "net.core.somaxconn=1024"},
		{"sysctl", "-w", "vm.swappiness=10"},
		{"sysctl", "-w", "fs.file-max=102400"},
		{"sysctl", "-w", "net.ipv4.ip_local_port_range=1024 65535"},
		// mount / umount：受控设备 + 受控挂载点
		{"mount", "/dev/sdb1", "/mnt"},
		{"mount", "-o", "ro,nosuid", "/dev/sdb1", "/mnt/data"},
		{"umount", "/mnt/data"},
		// swapon / swapoff：kore 自有数据路径
		{"swapon", "/var/lib/kore/data/swapfile"},
		{"swapoff", "/var/lib/kore/data/swapfile"},
		// ip：读 + 写
		{"ip", "-j", "addr", "show"},
		{"ip", "-j", "addr", "show", "dev", "eth0"},
		{"ip", "-j", "-6", "route", "show"},
		{"ip", "route", "show", "default"},
		{"ip", "addr", "replace", "192.168.1.50/24", "dev", "eth0"},
		{"ip", "route", "add", "10.0.0.0/8", "via", "192.168.1.1", "dev", "eth0"},
		{"ip", "route", "del", "default"},
		// nmcli：读 + 封闭写属性
		{"nmcli", "-t", "-f", "NAME,DEVICE", "connection", "show"},
		{"nmcli", "connection", "show", "Wired connection 1"},
		{"nmcli", "-t", "-f", "ipv4.addresses,ipv4.gateway,ipv4.dns", "device", "show", "eth0"},
		{"nmcli", "connection", "up", "Wired connection 1"},
		{"nmcli", "connection", "modify", "Wired connection 1", "connection.autoconnect", "yes"},
	}
	for _, argv := range cases {
		t.Run(strings.Join(argv, "_"), func(t *testing.T) {
			mustValidate(t, argv...)
		})
	}
}

// TestHostAdminRejectsDangerousShapes 覆盖九个新命令的反例：危险参数、注入、越界。
func TestHostAdminRejectsDangerousShapes(t *testing.T) {
	cases := []struct {
		name string
		argv []string
	}{
		// hostnamectl：注入 / 路径 / 非法字符 / 越长
		{"hostname_分号", []string{"hostnamectl", "set-hostname", "x;rm -rf /"}},
		{"hostname_路径", []string{"hostnamectl", "set-hostname", "../../etc/passwd"}},
		{"hostname_下划线", []string{"hostnamectl", "set-hostname", "bad_host"}},
		{"hostname_首尾连字符", []string{"hostnamectl", "set-hostname", "-bad"}},
		{"hostname_pretty", []string{"hostnamectl", "set-hostname", "--pretty", "Pretty Name"}},
		{"hostname_transient", []string{"hostnamectl", "set-hostname", "--transient", "tmp"}},
		{"hostname_超长", []string{"hostnamectl", "set-hostname", strings.Repeat("a", 254)}},
		// timedatectl：改时钟 / 路径逃逸 / 未知区域
		{"tz_set_time", []string{"timedatectl", "set-time", "2026-01-01"}},
		{"tz_set_ntp", []string{"timedatectl", "set-ntp", "true"}},
		{"tz_路径逃逸", []string{"timedatectl", "set-timezone", "Etc/../../passwd"}},
		{"tz_未知区域", []string{"timedatectl", "set-timezone", "Mars/Olympus"}},
		{"tz_空段", []string{"timedatectl", "set-timezone", "Asia//Shanghai"}},
		// sysctl：提权键 / 未白名单键 / 越界值 / 注入
		{"sysctl_core_pattern", []string{"sysctl", "-w", "kernel.core_pattern=/tmp/%e"}},
		{"sysctl_ip_forward", []string{"sysctl", "-w", "net.ipv4.ip_forward=1"}},
		{"sysctl_overcommit", []string{"sysctl", "-w", "vm.overcommit_memory=1"}},
		{"sysctl_unknown_key", []string{"sysctl", "-w", "net.core.unknown=1"}},
		{"sysctl_out_of_range", []string{"sysctl", "-w", "vm.swappiness=101"}},
		{"sysctl_negative", []string{"sysctl", "-w", "net.core.somaxconn=-1"}},
		{"sysctl_injection", []string{"sysctl", "-w", "fs.file-max=1;rm -rf /"}},
		{"sysctl_read_file", []string{"sysctl", "-p", "/etc/sysctl.conf"}},
		{"sysctl_all", []string{"sysctl", "-a"}},
		// mount：关键挂载点 / bind 绕过 / 单参数 / 非设备
		{"mount_根", []string{"mount", "/dev/sdb1", "/"}},
		{"mount_etc", []string{"mount", "/dev/sdb1", "/etc"}},
		{"mount_var", []string{"mount", "/dev/sdb1", "/var"}},
		{"mount_路径逃逸", []string{"mount", "/dev/sdb1", "/mnt/../../etc"}},
		{"mount_bind", []string{"mount", "-o", "bind", "/dev/sdb1", "/mnt"}},
		{"mount_single_arg", []string{"mount", "/dev/sdb1"}},
		{"mount_non_device", []string{"mount", "/tmp/evil", "/mnt"}},
		{"umount_all", []string{"umount", "-a"}},
		{"umount_recursive", []string{"umount", "-R", "/mnt"}},
		// swap：-a 全关 / 非 kore 路径 / 设备名
		{"swapon_all", []string{"swapon", "-a"}},
		{"swapoff_all", []string{"swapoff", "-a"}},
		{"swapon_arbitrary_path", []string{"swapon", "/tmp/evil-swap"}},
		{"swapon_device", []string{"swapon", "/dev/sdb2"}},
		// ip：脚本 / netns / 断网 / 非法 CIDR / 非法接口名
		{"ip_batch", []string{"ip", "-f", "/tmp/script"}},
		{"ip_netns", []string{"ip", "netns", "del", "ns1"}},
		{"ip_link_down", []string{"ip", "link", "set", "dev", "eth0", "down"}},
		{"ip_bad_cidr", []string{"ip", "addr", "replace", "192.168.1.1/33", "dev", "eth0"}},
		{"ip_bad_iface", []string{"ip", "addr", "replace", "192.168.1.1/24", "dev", "eth0;rm"}},
		{"ip_rule", []string{"ip", "rule", "add", "fwmark", "1"}},
		// nmcli：通用 key value / 越界属性 / 注入连接名
		{"nmcli_global_key", []string{"nmcli", "connection", "modify", "Wired", "ipv4.method", "manual"}},
		{"nmcli_multiple_attrs", []string{"nmcli", "connection", "modify", "Wired", "connection.autoconnect", "yes", "ipv4.gateway", "1.1.1.1"}},
		{"nmcli_invalid_bool", []string{"nmcli", "connection", "modify", "Wired", "connection.autoconnect", "maybe"}},
		{"nmcli_injected_conn", []string{"nmcli", "connection", "up", "Wired;rm -rf /"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mustReject(t, "", tc.argv...)
		})
	}
}

// TestHostAdminAppendedArgsJudgement 是 ADR-0073 §2.3（Tail 增补）的三段判据。
//
// 判据演进（**不是放宽**）：
//   - 旧口径：宿主机管理面 9 条命令「全部无 Tail」，断言「任何追加都必拒」。
//   - 新口径：**先给每个用户值位置定义了合法形状**，再按形状放行。
//
// 因此判据拆成三条，缺一条就会掩盖一类缺陷：
//
//	① 未声明 Tail 的形状：追加仍然**必拒**（保留旧保障，防止「顺手全放开」）；
//	② 声明了 Tail 的形状 + 合法值：**必须放行**（证明插件真能在运行期传用户值，
//	   否则写能力名义开放、实际不可用——这正是本卡要修的结构性缺陷）；
//	③ 声明了 Tail 的形状 + 非法值：**必须拒绝**（证明 Tail 是形状而不是开关）。
//
// ① 单独存在时无法区分「安全」与「不可用」；② 单独存在时无法区分「形状放行」
// 与「无条件放行」。三条一起才能同时锁住「可用」与「不放松」。
func TestHostAdminAppendedArgsJudgement(t *testing.T) {
	// ① 未声明 Tail 的形状：任何追加都必拒。
	noTail := [][]string{
		{"hostnamectl", "status"},
		{"timedatectl", "status"},
		{"ip", "-j", "addr", "show"},
		{"ip", "route", "show", "default"},
		{"nmcli", "-t", "-f", "NAME,DEVICE", "connection", "show"},
		{"systemctl", "status", "nginx.service"},
		{"systemctl", "is-active", "nginx.service"},
		{"mount", "/dev/sdb1", "/mnt"}, // 声明版（参数已在声明里）
		{"swapon", "/var/lib/kore/data/swapfile"},
	}
	for _, argv := range noTail {
		argv := argv
		t.Run("无Tail_追加必拒_"+strings.Join(argv, "_"), func(t *testing.T) {
			if err := ValidateRootAppendedArgv(argv, []string{"--extra"}); err == nil {
				t.Fatalf("未声明 Tail 的形状禁止任何追加参数，声明=%v 却接受了 --extra", argv)
			}
		})
	}

	// ② 声明了 Tail 的形状 + 合法值：必须放行（插件运行期传用户值的唯一通道）。
	legal := []struct {
		name     string
		declared []string
		appended []string
	}{
		// systemctl 6 写动词（service 插件解冻的关键路径）
		{"systemctl_start", []string{"systemctl", "start"}, []string{"nginx.service"}},
		{"systemctl_stop", []string{"systemctl", "stop"}, []string{"nginx.service"}},
		{"systemctl_restart", []string{"systemctl", "restart"}, []string{"postgresql.service"}},
		{"systemctl_reload", []string{"systemctl", "reload"}, []string{"nginx.service"}},
		{"systemctl_enable", []string{"systemctl", "enable"}, []string{"nginx.service"}},
		{"systemctl_disable", []string{"systemctl", "disable"}, []string{"nginx.timer"}},
		{"systemctl_start_socket", []string{"systemctl", "start"}, []string{"app.socket"}},
		// hostnamectl / timedatectl / sysctl（sysconfig 插件解冻的关键路径）
		{"hostnamectl_set", []string{"hostnamectl", "set-hostname"}, []string{"kore-host"}},
		{"hostnamectl_set_fqdn", []string{"hostnamectl", "set-hostname"}, []string{"node01.example.com"}},
		{"timedatectl_set", []string{"timedatectl", "set-timezone"}, []string{"Asia/Shanghai"}},
		{"timedatectl_set_utc", []string{"timedatectl", "set-timezone"}, []string{"UTC"}},
		{"sysctl_w", []string{"sysctl", "-w"}, []string{"vm.swappiness=10"}},
		{"sysctl_w_portrange", []string{"sysctl", "-w"}, []string{"net.ipv4.ip_local_port_range=1024 65535"}},
		// mount / umount / swap
		{"mount_two", []string{"mount"}, []string{"/dev/sdb1", "/mnt/data"}},
		{"mount_options", []string{"mount", "-o"}, []string{"ro,nosuid", "/dev/sdb1", "/mnt"}},
		{"umount", []string{"umount"}, []string{"/mnt/data"}},
		{"swapon", []string{"swapon"}, []string{"/var/lib/kore/data/swapfile"}},
		{"swapoff", []string{"swapoff"}, []string{"/var/lib/kore/data/swapfile"}},
		// ip 写面
		{"ip_addr_replace", []string{"ip", "addr", "replace"},
			[]string{"192.168.1.50/24", "dev", "eth0"}},
		{"ip_route_add", []string{"ip", "route", "add"},
			[]string{"10.0.0.0/8", "via", "192.168.1.1", "dev", "eth0"}},
		{"ip_link_down", []string{"ip", "link", "set", "dev"}, []string{"eth1", "down"}},
		{"ip_link_up", []string{"ip", "link", "set", "dev"}, []string{"eth1", "up"}},
		// nmcli 写面
		{"nmcli_up", []string{"nmcli", "connection", "up"}, []string{"Wired connection 1"}},
		{"nmcli_modify_autoconnect", []string{"nmcli", "connection", "modify"},
			[]string{"Wired connection 1", "connection.autoconnect", "no"}},
		{"nmcli_modify_addr", []string{"nmcli", "connection", "modify"},
			[]string{"Wired connection 1", "ipv4.addresses", "192.168.1.50/24"}},
		{"nmcli_modify_gw", []string{"nmcli", "connection", "modify"},
			[]string{"Wired connection 1", "ipv4.gateway", "192.168.1.1"}},
		// resolvectl 每链路 DNS
		{"resolvectl_dns", []string{"resolvectl", "dns", "eth0"}, []string{"1.1.1.1"}},
		{"resolvectl_dns_multi", []string{"resolvectl", "dns", "eth0"}, []string{"1.1.1.1,8.8.8.8"}},
	}
	for _, tc := range legal {
		tc := tc
		t.Run("有Tail_合法值放行_"+tc.name, func(t *testing.T) {
			// 声明段必须合法：插件 info.json 里只能写这一段（固定头）。
			if err := ValidateRootArgv(tc.declared); err != nil {
				t.Fatalf("声明段应合法（插件要能声明固定头）：%v", err)
			}
			if err := ValidateRootAppendedArgv(tc.declared, tc.appended); err != nil {
				t.Fatalf("合法追加应放行：%v（declared=%v appended=%v）", err, tc.declared, tc.appended)
			}
		})
	}

	// ③ 声明了 Tail 的形状 + 非法值：仍然必须拒绝。
	illegal := []struct {
		name     string
		declared []string
		appended []string
	}{
		// 受保护 unit：形状层拒绝，追加路径不得绕过
		{"危险unit_sshd", []string{"systemctl", "start"}, []string{"sshd.service"}},
		{"危险unit_kore", []string{"systemctl", "restart"}, []string{"kore.service"}},
		{"危险unit_systemd", []string{"systemctl", "stop"}, []string{"systemd-journald.service"}},
		{"危险unit_dbus", []string{"systemctl", "stop"}, []string{"dbus.service"}},
		{"危险unit_ssh_socket", []string{"systemctl", "disable"}, []string{"ssh.socket"}},
		{"unit_glob", []string{"systemctl", "start"}, []string{"*.service"}},
		{"unit_无后缀", []string{"systemctl", "start"}, []string{"nginx"}},
		{"unit_路径", []string{"systemctl", "start"}, []string{"../../etc/passwd.service"}},
		{"unit_注入", []string{"systemctl", "start"}, []string{"nginx.service;rm -rf /"}},
		// hostname 畸形
		{"hostname_注入", []string{"hostnamectl", "set-hostname"}, []string{"x;rm -rf /"}},
		{"hostname_下划线", []string{"hostnamectl", "set-hostname"}, []string{"bad_host"}},
		{"hostname_首连字符", []string{"hostnamectl", "set-hostname"}, []string{"-bad"}},
		{"hostname_路径", []string{"hostnamectl", "set-hostname"}, []string{"../../etc/passwd"}},
		{"hostname_超长", []string{"hostnamectl", "set-hostname"}, []string{strings.Repeat("a", 254)}},
		// 时区畸��
		{"tz_未知区域", []string{"timedatectl", "set-timezone"}, []string{"Mars/Olympus"}},
		{"tz_路径逃逸", []string{"timedatectl", "set-timezone"}, []string{"Etc/../../passwd"}},
		// sysctl 键白名单 / 区间
		{"sysctl_listed_kernel", []string{"sysctl", "-w"}, []string{"kernel.core_pattern=/tmp/%e"}},
		{"sysctl_ip_forward", []string{"sysctl", "-w"}, []string{"net.ipv4.ip_forward=1"}},
		{"sysctl_越界", []string{"sysctl", "-w"}, []string{"vm.swappiness=101"}},
		{"sysctl_未白名单", []string{"sysctl", "-w"}, []string{"net.core.unknown=1"}},
		{"sysctl_注入", []string{"sysctl", "-w"}, []string{"fs.file-max=1;rm -rf /"}},
		// mount / swap 越界
		{"mount_根", []string{"mount"}, []string{"/dev/sdb1", "/"}},
		{"mount_etc", []string{"mount"}, []string{"/dev/sdb1", "/etc"}},
		{"mount_逃逸", []string{"mount"}, []string{"/dev/sdb1", "/mnt/../../etc"}},
		{"mount_非设备", []string{"mount"}, []string{"/tmp/evil", "/mnt"}},
		{"mount_bind", []string{"mount", "-o"}, []string{"bind", "/dev/sdb1", "/mnt"}},
		{"swapon_任意路径", []string{"swapon"}, []string{"/tmp/evil-swap"}},
		{"swapon_设备", []string{"swapon"}, []string{"/dev/sdb2"}},
		{"umount_根", []string{"umount"}, []string{"/"}},
		// ip 非法值 / 关键字改写
		{"ip_坏CIDR", []string{"ip", "addr", "replace"}, []string{"192.168.1.1/33", "dev", "eth0"}},
		{"ip_坏网卡", []string{"ip", "addr", "replace"}, []string{"192.168.1.1/24", "dev", "eth0;rm"}},
		{"ip_关键字改写", []string{"ip", "addr", "replace"},
			[]string{"192.168.1.1/24", "label", "eth0"}},
		{"ip_link_非法状态", []string{"ip", "link", "set", "dev"}, []string{"eth0", "promisc"}},
		{"ip_link_拓扑改写", []string{"ip", "link", "set", "dev"},
			[]string{"eth0", "type", "dummy"}},
		// nmcli 属性名 / 值
		{"nmcli_未闭合属性", []string{"nmcli", "connection", "modify"},
			[]string{"Wired", "ipv4.routes", "10.0.0.0/8"}},
		{"nmcli_坏bool", []string{"nmcli", "connection", "modify"},
			[]string{"Wired", "connection.autoconnect", "maybe"}},
		{"nmcli_注入连接名", []string{"nmcli", "connection", "up"}, []string{"Wired;rm -rf /"}},
		// resolvectl DNS 上游
		{"resolvectl_dns_主机名", []string{"resolvectl", "dns", "eth0"}, []string{"evil.example.com"}},
		{"resolvectl_dns_过多", []string{"resolvectl", "dns", "eth0"},
			[]string{"1.1.1.1,8.8.8.8,9.9.9.9,4.4.4.4,5.5.5.5"}},
		{"resolvectl_dns_注入", []string{"resolvectl", "dns", "eth0"}, []string{"1.1.1.1;reboot"}},
	}
	for _, tc := range illegal {
		tc := tc
		t.Run("有Tail_非法值仍拒_"+tc.name, func(t *testing.T) {
			if err := ValidateRootAppendedArgv(tc.declared, tc.appended); err == nil {
				t.Fatalf("非法追加应拒绝：declared=%v appended=%v", tc.declared, tc.appended)
			}
		})
	}
}

// TestPackageManagerAndResolvectlAppendedShapes 锁定 ADR-0074 的包管理窄形状，
// 以及 resolvectl dns 的「iface 与 server 均走追加」形状。
//
// 判据两侧：闭集内的包名必须放行（db 插件真的能装/升级），闭集外的一律拒绝
// （安装任意包 = 任意 root 代码执行）。
func TestPackageManagerAndResolvectlAppendedShapes(t *testing.T) {
	legal := []struct {
		name     string
		declared []string
		appended []string
	}{
		{"apt_update", []string{"apt-get", "update"}, nil},
		{"apt_install_mysql", []string{"apt-get", "install", "-y", "--no-install-recommends"},
			[]string{"mysql-server"}},
		{"apt_install_mariadb", []string{"apt-get", "install", "-y", "--no-install-recommends"},
			[]string{"mariadb-server"}},
		{"apt_upgrade_postgres", []string{"apt-get", "install", "-y", "--only-upgrade", "--no-install-recommends"},
			[]string{"postgresql-16"}},
		{"dnf_makecache", []string{"dnf", "makecache"}, nil},
		{"dnf_install_mariadb", []string{"dnf", "install", "-y"}, []string{"mariadb-server"}},
		{"dnf_upgrade_postgres", []string{"dnf", "upgrade", "-y"}, []string{"postgresql-server"}},
		{"resolvectl_dns_iface_and_servers", []string{"resolvectl", "dns"},
			[]string{"eth0", "1.1.1.1"}},
		{"resolvectl_dns_iface_multi_servers", []string{"resolvectl", "dns"},
			[]string{"eth0", "1.1.1.1", "8.8.8.8"}},
		{"apt_remove_mysql", []string{"apt-get", "remove", "-y"}, []string{"mysql-server"}},
		{"dnf_remove_mariadb", []string{"dnf", "remove", "-y"}, []string{"mariadb-server"}},
		{"pg_upgradecluster", []string{"pg_upgradecluster"}, []string{"16", "main", "17"}},
		{"pg_dropcluster", []string{"pg_dropcluster"}, []string{"17", "main", "--stop"}},
		{"pg_ctlcluster_start", []string{"pg_ctlcluster"}, []string{"16", "main", "start"}},
		{"pg_ctlcluster_restart", []string{"pg_ctlcluster"}, []string{"16", "main", "restart"}},
	}
	for _, tc := range legal {
		tc := tc
		t.Run("合法_"+tc.name, func(t *testing.T) {
			if err := ValidateRootArgv(tc.declared); err != nil {
				t.Fatalf("声明段应合法：%v", err)
			}
			if err := ValidateRootAppendedArgv(tc.declared, tc.appended); err != nil {
				t.Fatalf("合法追加应放行：%v", err)
			}
		})
	}

	illegalDeclared := [][]string{
		{"apt-get", "install", "-y", "--no-install-recommends", "openssh-server"},
		{"apt-get", "install", "-y", "--no-install-recommends", "mysql-server=8.0"},
		{"apt-get", "install", "-y", "--no-install-recommends", "mysql-*"},
		{"apt-get", "install", "-y"},
		{"apt-get", "-o", "APT::Get::AllowUnauthenticated=true", "install", "-y", "mysql-server"},
		{"apt-get", "remove", "-y", "mysql-server"},
		{"apt-get", "dist-upgrade", "-y"},
		{"apt-get", "upgrade", "-y"},
		{"apt-get", "remove", "-y", "openssh-server"},
		{"dnf", "remove", "-y", "kernel"},
		{"pg_upgradecluster", "16", "main", "9.6"},
		{"pg_upgradecluster", "16", "main", "17", "extra"},
		{"pg_dropcluster", "17", "main"},
		{"pg_dropcluster", "17", "main", "--force"},
		{"pg_ctlcluster", "16", "main", "kill"},
		{"pg_ctlcluster", "16", "main;rm", "start"},
	}
	for _, argv := range illegalDeclared {
		argv := argv
		t.Run("声明拒绝_"+strings.Join(argv, "_"), func(t *testing.T) {
			mustReject(t, "不在受控形状内", argv...)
		})
	}

	illegalAppended := []struct {
		name     string
		declared []string
		appended []string
	}{
		{"包名不在闭集", []string{"apt-get", "install", "-y", "--no-install-recommends"},
			[]string{"openssh-server"}},
		{"版本钉", []string{"apt-get", "install", "-y", "--no-install-recommends"},
			[]string{"mysql-server=8.0"}},
		{"通配符", []string{"apt-get", "install", "-y", "--no-install-recommends"},
			[]string{"mysql-*"}},
		{"架构后缀", []string{"apt-get", "install", "-y", "--no-install-recommends"},
			[]string{"mysql-server:amd64"}},
		{"多包", []string{"apt-get", "install", "-y", "--no-install-recommends"},
			[]string{"mysql-server", "mariadb-server"}},
		{"dnf_任意包", []string{"dnf", "upgrade", "-y"}, []string{"kernel"}},
		{"dns_首值不是网卡", []string{"resolvectl", "dns"}, []string{"1.1.1.1"}},
		{"dns_非法服务地址", []string{"resolvectl", "dns"}, []string{"eth0", "--bad"}},
		{"dns_网卡注入", []string{"resolvectl", "dns"}, []string{"eth0;rm", "1.1.1.1"}},
		{"dns_过多", []string{"resolvectl", "dns"},
			[]string{"eth0", "1.1.1.1,8.8.8.8,9.9.9.9,4.4.4.4,5.5.5.5"}},
	}
	for _, tc := range illegalAppended {
		tc := tc
		t.Run("追加拒绝_"+tc.name, func(t *testing.T) {
			if err := ValidateRootAppendedArgv(tc.declared, tc.appended); err == nil {
				t.Fatalf("非法追加应拒绝：declared=%v appended=%v", tc.declared, tc.appended)
			}
		})
	}
}

// TestContainerEnginePackageShapesADR0075 锁定 ADR-0075 的容器引擎包闭集扩展。
//
// ① 三个引擎包在 apt-get/dnf 的安装与仅升级语句上放行；
// ② remove 语句只认数据库闭集，引擎包必须拒绝（不开放引擎卸载）；
// ③ podman / 通用包名 / 版本钉 / 通配符 / 多包仍拒绝；
// ④ ADR-0074 的数据库闭集 6 个包在所有原有语句上继续放行；
// ⑤ IsManagedPackage 覆盖两个闭集：账本回滚 purge_kind=package.remove 可回滚引擎安装。
func TestContainerEnginePackageShapesADR0075(t *testing.T) {
	engines := []string{"docker.io", "docker-ce", "containerd.io"}
	dbPackages := []string{"mysql-server", "default-mysql-server", "mariadb-server",
		"postgresql", "postgresql-16", "postgresql-server"}
	installStatements := [][]string{
		{"apt-get", "install", "-y", "--no-install-recommends"},
		{"apt-get", "install", "-y", "--only-upgrade", "--no-install-recommends"},
		{"dnf", "install", "-y"},
		{"dnf", "upgrade", "-y"},
	}
	removeStatements := [][]string{{"apt-get", "remove", "-y"}, {"dnf", "remove", "-y"}}

	// ① 引擎包 × 四条安装/仅升级语句：全部放行。
	for _, declared := range installStatements {
		for _, pkg := range engines {
			pkg := pkg
			t.Run("引擎包放行_"+strings.Join(declared, "_")+"_"+pkg, func(t *testing.T) {
				if err := ValidateRootAppendedArgv(declared, []string{pkg}); err != nil {
					t.Fatalf("引擎包应放行：declared=%v pkg=%s err=%v", declared, pkg, err)
				}
			})
		}
	}

	// ④ 数据库闭集 × 四条安装/仅升级 + 两条 remove：全部放行（旧闭集不得回退）。
	for _, declared := range append(append([][]string{}, installStatements...), removeStatements...) {
		for _, pkg := range dbPackages {
			pkg := pkg
			t.Run("数据库包仍放行_"+strings.Join(declared, "_")+"_"+pkg, func(t *testing.T) {
				if err := ValidateRootAppendedArgv(declared, []string{pkg}); err != nil {
					t.Fatalf("数据库包应放行：declared=%v pkg=%s err=%v", declared, pkg, err)
				}
			})
		}
	}

	// ② 引擎包到 remove：必须拒绝（不开放引擎卸载）。
	for _, declared := range removeStatements {
		for _, pkg := range engines {
			pkg := pkg
			t.Run("引擎包装卸拒绝_"+strings.Join(declared, "_")+"_"+pkg, func(t *testing.T) {
				if err := ValidateRootAppendedArgv(declared, []string{pkg}); err == nil {
					t.Fatalf("引擎包装卸应拒绝：declared=%v pkg=%s", declared, pkg)
				}
			})
		}
	}

	// ③ 闭集外：podman / 通用包名 / 版本钉 / 通配符 / 多包，安装与仅升级语句全拒。
	illegal := []struct {
		name     string
		appended []string
	}{
		{"podman", []string{"podman"}},
		{"通用包名", []string{"openssh-server"}},
		{"版本钉", []string{"docker-ce=5:24.0"}},
		{"通配符", []string{"docker-*"}},
		{"多包", []string{"docker.io", "containerd.io"}},
	}
	for _, declared := range installStatements {
		for _, tc := range illegal {
			tc := tc
			t.Run("闭集外拒绝_"+strings.Join(declared, "_")+"_"+tc.name, func(t *testing.T) {
				if err := ValidateRootAppendedArgv(declared, tc.appended); err == nil {
					t.Fatalf("闭集外追加应拒绝：declared=%v appended=%v", declared, tc.appended)
				}
			})
		}
	}

	// ⑤ IsManagedPackage 是账本回滚与 purge_op 的包名门禁（rootaction.go:141 /
	// changes.go:195）：引擎安装要按 ADR-0075 §2.2 第 4 条 writes_host +
	// purge_kind=package.remove 落可回滚记录，故引擎包必须在该函数内。
	for _, pkg := range append(append([]string{}, dbPackages...), engines...) {
		if !IsManagedPackage(pkg) {
			t.Errorf("IsManagedPackage(%q) 应为 true（受控闭集 / 可回滚）", pkg)
		}
	}
	for _, pkg := range []string{"podman", "openssh-server", "docker-ce=5:24.0", "docker-*", "docker.io:amd64"} {
		if IsManagedPackage(pkg) {
			t.Errorf("IsManagedPackage(%q) 应为 false（闭集外）", pkg)
		}
	}
}

// TestHostAdminAppendedArgsCountLimit 锁定「追加超出条数必须拒」。
func TestHostAdminAppendedArgsCountLimit(t *testing.T) {
	// 单参数 Tail：多给一个就超条数。
	cases := []struct {
		name     string
		declared []string
		appended []string
	}{
		{"systemctl_start_两个unit", []string{"systemctl", "start"},
			[]string{"nginx.service", "redis.service"}},
		{"hostnamectl_两个hostname", []string{"hostnamectl", "set-hostname"},
			[]string{"a-host", "b-host"}},
		{"timedatectl_两个tz", []string{"timedatectl", "set-timezone"},
			[]string{"UTC", "Asia/Shanghai"}},
		{"sysctl_两个kv", []string{"sysctl", "-w"},
			[]string{"vm.swappiness=10", "vm.dirty_ratio=20"}},
		{"umount_两个路径", []string{"umount"}, []string{"/mnt/a", "/mnt/b"}},
		{"mount_少参数", []string{"mount"}, []string{"/dev/sdb1"}},
		{"ip_addr_少参数", []string{"ip", "addr", "replace"}, []string{"192.168.1.1/24"}},
		{"resolvectl_dns_两个token", []string{"resolvectl", "dns", "eth0"},
			[]string{"1.1.1.1", "8.8.8.8"}},
	}
	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			if err := ValidateRootAppendedArgv(tc.declared, tc.appended); err == nil {
				t.Fatalf("追加条数不符应拒绝：declared=%v appended=%v", tc.declared, tc.appended)
			}
		})
	}
}
