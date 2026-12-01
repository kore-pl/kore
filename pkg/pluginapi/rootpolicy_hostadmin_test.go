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

// TestHostAdminAppendedArgsRejected 确认新增形状全部无 Tail 追加面（ADR-0073 §2.1）。
func TestHostAdminAppendedArgsRejected(t *testing.T) {
	declared := [][]string{
		{"hostnamectl", "set-hostname", "kore-host"},
		{"timedatectl", "set-timezone", "Asia/Shanghai"},
		{"sysctl", "-w", "vm.swappiness=10"},
		{"mount", "/dev/sdb1", "/mnt"},
		{"swapon", "/var/lib/kore/data/swapfile"},
		{"ip", "-j", "addr", "show"},
		{"nmcli", "connection", "up", "Wired"},
		{"systemctl", "restart", "nginx.service"},
	}
	for _, argv := range declared {
		argv := argv
		t.Run(strings.Join(argv, "_"), func(t *testing.T) {
			if err := ValidateRootAppendedArgv(argv, []string{"--extra"}); err == nil {
				t.Fatalf("新增形状禁止任何追加参数，声明=%v 却接受了 --extra", argv)
			}
		})
	}
}
