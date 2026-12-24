# 0013 批次 VM 可用性探测与宿主机回退说明

> 状态: 已完成（2026-12-12 15:52 +0800） · 里程碑: R23 · 角色: implementer（impl-status-size）
> 写域: 仅本批次 `.agents/specs/0013-status-combined-size-fix/`；未改源码 / 文档 / 配置 / 运行态；未重启 kored；未提交。
> 结论: 本轮**无可用 Linux VM 实例**，依任务卡例外在宿主机跑 4 条快验证（`node --check` / `make web-dist` / `make frontend` / `make docs-check`），原因与证据如下。

## 1. 探测命令、退出码与关键输出

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `virsh list --all`（宿主 / dsh-root 两视角各一次） | 0 | 仅 `tiny10-live 关闭`、`win11-live 关闭`；**无任何 Linux 域** |
| `virsh -c qemu:///session list --all` | 1 | `无法连接到 hypervisor` / `无法创建用户运行时目录 '/run/user/1000/libvirt': 只读文件系统` |
| `virsh dominfo kore-r1-sdk` | 1 | `错误：无法获得域 'kore-r1-sdk'` |
| `virsh domifaddr kore-r1-sdk --source lease` | 1 | 同上（域已被 owner 清理） |
| `ssh -F /dev/null kore@192.168.122.248 ...` | 255 | `connect to host 192.168.122.248 port 22: No route to host` |
| `ping -c 1 -W 2 192.168.122.248` | 1 | `1 packets transmitted, 0 received, 100% packet loss`（DHCP 租约是**陈旧残留**，非存活 VM） |
| `dsh-root virsh net-dhcp-leases default` | 0 | `kore-r1-sdk` 租约到期时间 16:47:34，但对应域已不存在 |
| `dsh-root ls -la /var/lib/libvirt/images/` | 0 | 仅 Windows 镜像 `win11-live.qcow2` + 工具 ISO；`kore-evidence/noble.img` 是**未挂载的裸云镜像**（15:34 落盘），无 domain 引用它 |
| `ps aux \| grep -E 'virt-install\|qemu-system\|cloud-localds'` | 1 | 无匹配行（无人正在创建 VM） |

补充事实（来自仓库既有只读探测 `.agents/verify/alert-storm-vm-feasibility.md`）：KVM 在 root 命名空间真实可用（`/dev/kvm` 10:232、`kvm_intel` 已加载），但项目惯例是**每个批次自建临时 Linux VM、用完即 `destroy + undefine --remove-all-storage`**。本轮开工时上一批的临时域（`kore-d1-fix` / `kore-d2` / `kore-r1-sdk`）均已被各自 owner 清理。

## 2. 为何不在本轮新建 VM

1. **无现成实例**：任务卡要求"在虚拟机内跑"的前提是存在可用实例；当前系统域只有两台关闭的 Windows VM，用户会话 hypervisor 连接失败（只读 `/run/user/1000`），SSH 目标无路由。
2. **代价与改动不匹配**：本轮只改 CSS 两行，验证是 4 条秒级静态命令（`node --check` 纯语法、`make` 静态拷贝与 gzip 门禁、shell 脚本文档门禁），不产生编译产物污染、不需要 root、不需要隔离运行态；为它们从裸云镜像重写 seed / virt-install / cloud-init / 装 node / scp 源码再销毁，属于明显 disproportionate 的开销。
3. **并发写冲突风险**：`kore-evidence/noble.img` 落盘时间（15:34）距本轮开工（15:46）仅 12 分钟，极可能是兄弟 agent 正在准备的同批 VM 资产。擅自占用或删除会破坏他人证据链；本轮不碰它。
4. **任务卡明文例外**："若 VM 不可用需在证据里写明原因并说明为何在宿主机跑"——本文件即该原因与说明。

## 3. 宿主机环境（可复现）

```
PRETTY_NAME=Ubuntu 26.04.1 LTS
node: v24.21.0   make: GNU Make 4.4.1
执行时间: 2026-12-12 15:51:59 +0800
```

四条命令的实际输出、退出码逐项见同目录 `node-check.*` / `web-dist.*` / `dist-verify.log` / `frontend.*` / `docs-check.*` / `docs-check-baseline.*` 文件与批次根 `summary.md`。
