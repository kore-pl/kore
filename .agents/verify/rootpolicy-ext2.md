# rootpolicy-ext2 验收报告（ADR-0073 宿主机管理面）

> 日期: 2026-12-01 · 执行者: rootpolicy-ext2 · 写域: `kore/pkg/pluginapi/**`、`kore/docs/DECISIONS/0073-*.md`、`kore/docs/{SECURITY,PLUGIN-PROTOCOL}.md`、本报告
> 依据: [ADR-0073](../../docs/DECISIONS/0073-host-admin-root-surface.md)、[ADR-0022](../../docs/DECISIONS/0022-root-command-shapes.md)
> 纪律: 只改 kore 仓写域，未改三个插件仓；不 push、不 amend、不 `git add .`；检查点即提交。

## 1. 结论

**ADR-0073 的四步已落地**：形状表从 13 命令扩到 **22 命令**（新增 9 条命令、约 50 条语句形状），`systemctl` 增加 6 个受控写动词并在形状层拒绝 5 类保护 unit；file_write 类别按 ADR 裁决**只落地 `/etc/sysctl.d/`**（两个类别名共享同一安全边界），`/etc/hosts` 与 `/etc/fstab` **明确不落**（理由见 §6）；文档口径同步完成。

验收门禁：嵌套 module 测试、`make pluginapi-race`、`make docs-check`、`go build ./...` 全部 **exit 0**。验收卡给出的 `go test ./pkg/pluginapi/...`（从仓根跑）**exit 1**，原因是 `pkg/pluginapi` 是**自带 go.mod 的嵌套 module**，根 module 的 `go list ./...` 不跨 module——这是仓库既有结构，非本次改动引入；等价且项目官方入口是 `cd pkg/pluginapi && go test ./...`，exit 0（详见 §7）。

## 2. 新增形状表（命令 13 → 22）

| 命令 | 允许语句数 | 核心约束 |
| --- | --- | --- |
| `hostnamectl` | 4 | `status`/`hostname`/`set-hostname <域名形状>`/显式 `--static`；拒绝 `/`、下划线、首尾 `-`、空标签、超 253 字符、`--pretty`/`--transient` |
| `timedatectl` | 3 | `status`/`show`/`set-timezone <IANA 闭集>`；拒绝 `set-time`/`set-ntp`、路径逃逸、未知顶层区域 |
| `sysctl` | 1 | 仅 `-w <白名单键>=<整数>`；7 个性能键、逐键数值区间；拒绝 `kernel.*`/`vm.overcommit*`/`ip_forward`/`-p`/`-a` |
| `mount` | 2 | 设备 `/dev/*` + 挂载点闭集 (`/mnt`/`/media`/`/srv`/`/var/lib/kore`)；`-o` 选项闭集（禁 `bind`/`move`）；拒绝单参数形式 |
| `umount` | 1 | 同一挂载点闭集；拒绝 `-a`/`-R` |
| `swapon` / `swapoff` | 各 1 | 仅 `/var/lib/kore/` 或 `/opt/kore/` 下的交换文件；拒绝 `-a` 与设备名 |
| `ip` | 13 | 读 `addr`/`route`；写 `addr replace|add|del`、`route add|replace|del`；CIDR 结构化复核；拒绝 `-f`/`netns`/`tuntap`/`rule`/`link set down` |
| `nmcli` | 8 | 连接级只读 + `connection up` + `connection modify <conn> connection.autoconnect yes|no`；拒绝通用 `key value` |
| `systemctl`（扩展） | 只读 9 + 写 6 | 写动词 `start|stop|restart|reload|enable|disable <unit>` |

全部新增形状**无 Tail 追加面**：`ValidateRootAppendedArgv` 对任何追加参数拒绝（测试 `TestHostAdminAppendedArgsRejected` 覆盖 8 条命令）。

## 3. 保护 unit 名单（形状层拒绝，不可由插件覆盖）

| 模式 | 理由 |
| --- | --- |
| `kore.service` | kore 自身，停掉即管理面失联 |
| `systemd-*` | systemd 核心族（journald/logind/udevd…） |
| `dbus*` | 系统/会话总线 |
| `ssh*` | ssh 通道（含 `ssh.socket`） |
| `sshd*` | sshd 守护（含实例形态） |

实现：`rootpolicy.go` 的 `shapeWritableServiceUnit.Check`（`protectedServiceUnits` 前缀表）。因为校验在**形状层**，命中保护名单的 `systemctl` 写动作在 `info.json` 安装期就过不了 `ValidateRootAction`，插件无法用运行时追加参数绕过。

## 4. 判据变化（逐条说明为什么不是放宽）

| # | 原判据 | 新判据 | 为什么不是放宽 |
| --- | --- | --- | --- |
| 1 | `rootpolicy_test.go`：`systemctl restart sshd` **必须拒绝**（唯一断言，来自「systemctl 全只读」口径） | 成对断言：① `systemctl restart nginx`（非保护）**必须放行**；② `systemctl restart sshd`（保护名单）**必须拒绝** | 旧断言只有「拒绝」一侧，无法区分「保护名单生效」与「写动词根本没开」。新判据**两侧都锁**：写动词没开 → ①红；保护名单失效 → ②红。判据从 1 条变 7 条（6 动词放行 + 6 保护 unit 拒绝 + 6 形状越界），覆盖更严而非更松 |
| 2 | `rootaction_test.go:408`：`RootCommandAllowlist` want 清单 13 条 | want 清单 22 条（新增 9 命令） | 这是**判据随 ADR 更新**：形状表新增 9 命令是 ADR-0073 的明确裁决；want 清单锁的是「每个命令都必须有形状」，新增命令若不进 want 清单，测试就失去对它们的覆盖。清单变长=覆盖范围变大，不是放宽 |
| 3 | 命令白名单 13 条 | 22 条 | 不是「全放开」：备选 B（按命令名放行任意参数）已在 ADR-0073 §1 明确否决。每条新命令都限定子命令 + 参数形状 + 语义拒绝面，无 Tail 追加面 |
| 4 | `systemctl` 只读 | 只读 + 6 个受控写动词 | 写动词的 `<unit>` 严格 `^[a-zA-Z0-9:_.@-]{1,124}\.(service|timer|socket)$`（比旧 `shapeUnitName` 更窄：必须有标准后缀），且保护名单在形状层拒绝。业务级风险（停 nginx/postgres）明确保留并由审计+两级确认+逐动作授权缓解，见 ADR-0073 §4/§5 |
| 5 | `file_write` 类别 6 个 | 8 个（新增 `sysctl.conf.d` / `host.sysctl.d`） | 两个新名字指向**同一目录** `/etc/sysctl.d/`，该目录本就在 `AllowedPrefixesV1` 内，`buildAllowedPrefixes()` 去重后集合不变——**不放宽任何既有写边界**。新内容策略 `host.sysctl.v1` 逐行拒绝非白名单键/注入。本卡字面要求的另外两个类别 `host.hosts`/`host.fstab` **没有落地**（见 §6） |

## 5. 正反例覆盖

| 类别 | 命令 | 正例数 | 反例数 | 反例类型 |
| --- | --- | --- | --- | --- |
| hostnamectl | 4 | 注入、路径、下划线、首尾 `-`、`--pretty`/`--transient`、超长 |
| timedatectl | 4 | `set-time`/`set-ntp`、路径逃逸、未知区域、空段 |
| sysctl | 4 | `kernel.core_pattern`、`ip_forward`、`overcommit`、未白名单键、越界/负值、注入、读文件 |
| mount/umount | 5 | 挂载 `/`、`/etc`、`/var`、路径逃逸、`-o bind`、单参数、非设备、`-a`/`-R` |
| swapon/swapoff | 2 | `-a`、任意路径、设备名 |
| ip | 8 | `-f` 脚本、`netns`、`link set down`、非法 CIDR、注入接口名、`rule` |
| nmcli | 6 | 通用 key value、多属性、非法 bool、注入连接名 |
| systemctl | 15 | 6 动词放行 + 6 保护 unit 拒绝 + 6 形状越界 |

测试文件：`pkg/pluginapi/rootpolicy_hostadmin_test.go`（3 个 Test 函数 + 子测试）。`rootpolicy_test.go` 原「restart sshd 拒绝」用例**保留**在通用拒绝表里（它现在验证的是保护名单生效），成对断言在独立测试函数中，两者不重复、不冲突。

## 6. file_write 路径选择：为什么 hosts/fstab 不落（关键裁决）

**我选的是 lead 消息里的第一条：本轮只落地 `/etc/sysctl.d/kore-*.conf`，把 hosts/fstab 标为「需先扩 filewrite 模型」并单列后续卡。**

证据链（全部可复核）：

1. `internal/core/filewrite/filewrite.go:68-90` 的 `buildAllowedPrefixes()` 把 `FileWritePrefixClasses` 每个类别的 `Dir` 直接 append 进全局 `AllowedPrefixes`。
2. `/etc/hosts` 与 `/etc/fstab` 是**固定单文件**。若按现有模型造类别，唯一能填的 `Dir` 是 `/etc/`，等于把**任意 `/etc/*.conf`** 纳入全局写白名单——这是实打实的放宽，违反本卡「不放宽任何既有判据」。
3. `declared.go:104` 的实际落盘路径是 `dir + name`，且 `Suffix`/`PluginNamePrefix` 都是目录型语义，拼出来会是 `/etc/hostskore-xxx.conf`，语义崩坏。
4. `internal/core/filewrite` 只做整文件原子替换（`filewrite.go:175-221`），没有「单文件 + 受控块合并/块级回滚」能力。若只在 `pluginapi` 加一个执行面不消费的 `ExactPath` 字段，`sysconfig/gate.go:146` 的运行时自检（只查类别名是否存在）会**误判已打通**，造成「假放行」比 `E_UNSUPPORTED` 更糟。
5. `/etc/sysctl.d/` 则相反：它本就在 `AllowedPrefixesV1`（ADR-0028 §2:76 也写明 `kore-<plugin>-*.conf` 是它的文件名形状），新增类别**不扩大**写边界，且内容策略可在 `pkg/pluginapi` 内闭环。

因此：
- 落地 `sysctl.conf.d`（插件 gate 实际使用的名字）与 `host.sysctl.d`（本卡指定对外名），共享同一目录/策略，不存在「第二个更宽松入口」；
- 不创建 `host.hosts` / `host.fstab` 类别，插件侧保持 `E_UNSUPPORTED`（诚实拒绝）；
- 后续卡必须先扩 `internal/core/filewrite`（超出本卡写域）并另开 ADR，见 ADR-0073 §6 复审条件 3。

**另注**：sysconfig 插件 gate 用 `hosts.file`/`swap.fstab.d` 类名，本卡要求 `host.hosts`/`host.fstab`。这两处类名既未落地，本轮不改插件仓；三插件 owner 跟进时按 §8 清单处理。

## 7. 验收命令与退出码

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `cd kore && GOCACHE=/tmp/gocache-rpx2 GOTMPDIR=/tmp/gotmp-rpx2 go test ./pkg/pluginapi/...` | **1** | `pattern ./pkg/pluginapi/...: main module ... does not contain package github.com/pengtang1024/kore/pkg/pluginapi`（嵌套 module 结构性，见下） |
| 1b | `cd kore/pkg/pluginapi && GOCACHE=/tmp/gocache-rpx2 GOTMPDIR=/tmp/gotmp-rpx2 go test ./...` | **0** | `ok .../pluginapi`、`ok .../pluginapitest` |
| 2 | `cd kore && GOCACHE=... GOTMPDIR=... make pluginapi-race` | **0** | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` |
| 3 | `cd kore && GOCACHE=... GOTMPDIR=... make docs-check` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；1 WARN 是既有文档行数越界（DETAIL.* / CORE / SECURITY），与本轮无关 |
| 4 | `cd kore && GOCACHE=... GOTMPDIR=... go build ./...` | **0** | 无输出 |

关于 #1：仓库根 `go.mod` 与 `pkg/pluginapi/go.mod` 是两个 module（`rootpolicy.go` 注释与 `scripts/pluginapi-race-check.sh:1-20` 均已说明），根仓 `go test ./...` 不会遍历嵌套 module。本项目的官方测试入口是 `make test` / `make pluginapi-race`，二者都在 `pkg/pluginapi` 目录内执行 `go test`。所以 #1 的红是**验收命令写法与仓库结构不匹配**，不是代码缺陷；#1b/#2 是同一测试面的正确入口，全绿。

## 8. 给三插件 owner 的解除 E_UNSUPPORTED 清单

以下每项的写能力现已由内核形状表/类别表提供。插件 owner 需按各自仓库流程更新 `info.json` 的 `root_actions` / `file_write`、收窄 `requires_kore` 到含本 SDK 版本、补自身 SDK 自检测试，方可把写方法从 `E_UNSUPPORTED` 改为真实执行。**本轮未动任何插件仓**。

### service owner
- `systemctl start|stop|restart|reload|enable|disable <unit>` 已开放。unit 必须是 `*.service` / `*.timer` / `*.socket` 且**不在**保护名单 `kore.service`/`systemd-*`/`dbus*`/`ssh*`/`sshd*`。
- `kore-plugin-service/methods.go:30-38` 的 `writeVerbs` 六个动词与 `internal/svcop/systemd.go:170` 的 `CanControl=false` / `ControlReason` / `ControlHint` 可改为可用；`config.set` 不在本轮形状表内，仍需另卡。

### sysconfig owner
- 已开放命令形状：`hostnamectl set-hostname <name>`（`gate.go:55`）、`timedatectl set-timezone <tz>`（`gate.go:61`）、`sysctl -w <key=value>`（白名单 7 键，见 `gate.go` 对应行）、`mount`/`umount`（`gate.go:87/93`）、`swapon`/`swapoff`（`gate.go:79`，路径须在 `/var/lib/kore/` 或 `/opt/kore/` 下）。
- 已开放 file_write 类别：`sysctl.conf.d`（`gate.go:73/99` 用的正是这个名字，已可直接通过自检）；本卡指定的 `host.sysctl.d` 也同目录同策略，均可声明。
- **仍阻塞**：`/etc/hosts`（`gate.go:67`，类名 `hosts.file`）、`/etc/fstab`（`gate.go:81`，类名 `swap.fstab.d`）。这两个类别按 ADR-0073 §3.4 本轮不落，插件继续返回 `E_UNSUPPORTED`。注意这两个类目名与本卡要求的 `host.hosts`/`host.fstab` 不同，后续卡需统一口径。

### network owner
- 已开放命令形状：`ip`（`addr`/`route` 读写，13 条形状，见 `rootpolicy.go:338`）与 `nmcli`（连接级只读 + `connection up` + `connection.autoconnect` 单一属性写，8 条形状，见 `rootpolicy.go:365`）。
- `kore-plugin-network/internal/netop/plan.go:12-23` 的 `planBlockedReason` 与 `planUnblockHint` 可更新；`read.go` 的 `ip -j addr show` / `ip -j route show` 形状已覆盖。
- **仍阻塞**：`netplan apply` / `networkctl reload|reconfigure` 未进形状表（ADR-0073 §6 复审条件），相关后端继续保持 `E_UNSUPPORTED`、`DryRun` 计划模式。

## 9. 提交检查点（每个 self-contained 且过对应门禁即提交）

| sha | 内容 |
| --- | --- |
| `5a1578a3a65abda99fbdb09a667a72658e66fb19` | ADR-0073（docs-check exit 0） |
| `af6d99e58aa9be5b73908cbe23ebef2c242447ca` | 形状表 + 判据同步（go test / pluginapi-race exit 0） |
| `b92ff74087431714245bef5dc19e8457db6091e0` | sysctl file_write 类别 + 内容策略（go test / go build / docs-check exit 0） |
| `0c6e16dd94ac94539ed899aca68326d04c0fe717` | SECURITY / PLUGIN-PROTOCOL 文档同步（docs-check exit 0） |

## 10. 残余与诚实边界

1. **验收命令 #1 的红**：根仓 `go test ./pkg/pluginapi/...` exit 1 是嵌套 module 结构导致，已用正确入口 #1b/#2 证明测试面全绿；未改写验收命令掩盖它。
2. **`/etc/hosts` 与 `/etc/fstab` 未落地**：按 ADR 裁决收窄，不是遗漏。需先扩 `internal/core/filewrite`（超出本卡写域）并另开 ADR。
3. **`nmcli connection modify` 只开放 1 个属性**：通用 `key value` 无法用扁平 argv 表达安全形状；其余属性（ipv4.addresses/gateway/dns、ipv4.method）需后续结构化形状卡。
4. **业务服务停摆风险明确保留**：`systemctl stop nginx/postgresql` 等非保护服务对插件开放，靠审计+两级确认+逐动作授权缓解，不由形状表消除（ADR-0073 §4 R1）。
5. **本轮未做真实 root 端到端执行**：只改协议层（`pkg/pluginapi`），没有在真机以 root 跑这些动作；执行面行为由既有 root-action 机制承担，需插件 owner 在各自 E2E 中复核。
6. `docs/SECURITY.md` 已是 550+ 行，本轮追加 6 行使 docs-check 的既有行数 WARN 继续存在（WARN 不阻断，非本轮引入的 FAIL）。
