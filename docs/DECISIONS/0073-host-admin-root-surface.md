> 状态: accepted · 归属: architect（rootpolicy-ext2 落地；rootpolicy-tail 补 §2.3 Tail）· 更新: 2026-12-02 · 里程碑: M5
> ADR 状态: accepted（2026-12-01：lead 裁决「按形状白名单扩」；否决「全放开」与「不做」）
> 关联: [ADR-0022](./0022-root-command-shapes.md)、[ADR-0018](./0018-privilege-model.md)、[ADR-0028](./0028-controlled-file-write.md)、[ADR-0052](./0052-nginx-vhost-controlled-write.md)、[ADR-0023](./0023-zero-intrusion.md)、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md) §3.1.3、[SECURITY](../SECURITY.md) §15
> 纪律: 本 ADR 只登记证据、裁决、被否项与复审条件；不改三个插件仓（各仓 owner 跟进）。`file:line` 相对 `kore` 仓根，兄弟仓路径相对 `kore-pl`。

# ADR-0073：宿主机管理面——把受控命令形状表扩到服务器管理三插件所需

## 0. 问题

服务器管理三插件（`service` / `sysconfig` / `network`）的全部**写能力**当前只能返回 `E_UNSUPPORTED`。原因不是插件没实现，而是内核协议层的受控命令形状表（`pkg/pluginapi/rootpolicy.go` 的 `RootCommandPolicies`，ADR-0022）只有 **13 条命令**，且 `systemctl` **只开放只读子命令**。插件按 ADR-0018 永不具备 root，写动作只能声明成 `info.json` 的 `root_actions` 并由内核按形状代理执行；形状表里没有的语句在**安装期 schema 校验**就会被拒（`ValidateRootAction`），因此插件连声明都过不了，只能诚实返回 `E_UNSUPPORTED`。

缺口由**插件自己**列全（不是本 ADR 推测）：

| 来源 | 自述需要的通道 |
| --- | --- |
| `kore-plugin-sysconfig/internal/sysconfig/gate.go:52-103` | `hostnamectl set-hostname <name>`、`timedatectl set-timezone <tz>`、`sysctl -w <k=v>`、`mount`/`umount`、`swapon`/`swapoff`，以及写 `/etc/hosts`、`/etc/sysctl.d/`、`/etc/fstab` 的 file_write 类别 |
| `kore-plugin-service/methods.go:30-38`、`internal/svcop/systemd.go:170` | `systemctl` 写子命令 `start`/`stop`/`restart`/`reload`/`enable`/`disable` + `<unit>` |
| `kore-plugin-network/internal/netop/plan.go:12-23`、`read.go:24-27` | `ip`（`addr`/`route` 读写）、`nmcli`（连接级查询与激活） |

三个插件现状的诚实披露可复核：`network` 的 `planBlockedReason` 明写「形状表不含 ip / nmcli / netplan / networkctl」，`service` 的 `ControlReason` 明写「只开放只读子命令，start/stop/… 无法被声明为受控动作」，且两端都写「我们不会伪造成功」。

## 1. 备选方案

| 方案 | 内容 | 为什么被否 |
| --- | --- | --- |
| A 不扩 | 三插件继续保持写能力不可用，UI 只做只读 | 宿主机管理产品域做不成：改主机名/时区/内核参数/挂载/启停服务是服务器管理的第一性需求。且「读得到、改不了」会把用户推向手工 SSH，反而绕开全部审计 |
| B 全放开 | 把 `hostnamectl`/`timedatectl`/`sysctl`/`mount`/`umount`/`swapon`/`swapoff`/`ip`/`nmcli` 按**命令名**放进白名单，参数不锁 | 等于把提权通道变成通用 root 执行口：`sysctl -w kernel.core_pattern=/tmp/x` 是经典本地提权，`mount` 可覆盖任意目录，`umount /` 直接 DoS，`ip link set down` 断网。ADR-0022 已把白名单单位从「命令名」升级为「语句形状」，本方案是回退 |
| **C 按形状白名单扩（采纳）** | 每条命令只开放**固定子命令 + 强形状参数**，语义危险面在形状层拒绝 | 与 ADR-0022 同一设计语言，风险可逐条列出、可测试锁定，且不引入新执行机制 |
| D 特权 helper | 做一个 root 的 `kore-helper` 二进制造型化接口，插件经它改宿主机 | 新增一个**常驻 root 攻击面**（比形状表大一档），且 helper 的每个子命令仍要逐条论证安全——论证成本不降、攻击面反而增加。还要处理 helper 自身的签名/升级/权限，与零侵入安装（ADR-0023）冲突 |

## 2. 决策

采纳 **C**：在 `pkg/pluginapi/rootpolicy.go` 按形状白名单扩展 **9 个命令**（13 → 22），并给 `systemctl` 增加**受控写动词**。全部约束只加在协议层（`pkg/pluginapi`），不改三个插件仓、不改内核执行面。

### 2.1 设计红线（与 ADR-0022 一致，不放宽）

1. **无 Tail 追加面**：本节新增的所有形状都不声明 `Tail`，即「追加参数 = 直接拒绝」。参数全部在声明 argv 里定死形状，插件无法在执行期把动作改写。

   > **2026-12-02 增补（推翻本条第 1 项，见 §2.3）**：本条第 1 项与内核执行模型冲突，导致写能力**名义开放、实际不可用**。§2.3 改为「用户值位置必须有强形状 Tail」，安全判据与 §2.1 其余四项一致、不放松。第 2–4 项继续有效。
2. **语义级拒绝优先于字符集**：argv 不经 shell，所以真正的注入面是**程序自己的语义**。因此 `sysctl` 锁键白名单、`mount` 锁挂载点前缀、`systemctl` 在形状层拒绝受保护 unit、`swapon` 锁 kore 数据目录——这些不是正则能替代的。
3. **只开放有真实消费者的语句**：`netplan` / `networkctl` / `ipset` 不进表（无消费者或已按裁决移除），沿用「未使用的命令不进表」。
4. **写动词必须成对锁定**：受保护 unit 名单在形状层拒绝（见 §3.3）。

### 2.2 逐命令形状约束表

| 命令 | 允许的语句形状 | 关键拒绝面 |
| --- | --- | --- |
| `hostnamectl` | `status`、`hostname`、`set-hostname <fqdn-hostname>`、`set-hostname --static <fqdn-hostname>` | 拒绝非主机名字符（`/`、空格、`;`、引号、`$`）；拒绝 `--pretty`/`--transient`（写与内核记账不一致的第二份主机名）；拒绝 63 字符以上的单标签、首尾 `-`、`..` |
| `timedatectl` | `status`、`show`、`set-timezone <iana-tz>` | 拒绝 `set-time`/`set-ntp`（改系统时钟会让证书校验、账本时序、审计时间全部失真）；时区必须匹配 IANA 顶层区域闭集，拒绝 `.`/`..` 段与超长 |
| `sysctl` | 仅 `-w <key>=<value>`，key 必须在**内核白名单**内 | 拒绝 `-p`/`--system`/`-a`（读文件/全量写改变信任边界）；拒绝整族 `kernel.*`（`core_pattern` 是提权面）；拒绝 `vm.overcommit*`、`net.ipv4.ip_forward`（改转发拓扑）；值必须是整数或「整数 整数」对，且落在该键的数值区间 |
| `mount` | `<dev> <dir>`、`-o <opts> <dev> <dir>` | 设备必须 `/dev/...`；挂载点只允许 `/mnt/`、`/media/`、`/srv/`、`/var/lib/kore/` 前缀（因此 `/`、`/boot`、`/etc`、`/usr`、`/var`、`/home` 全被拒）；拒绝单参数形式（`mount /dev/sdb1` 会按 fstab 挂到任意既有挂载点）；`-o` 只接受封闭选项集（禁 `bind`/`rbind`/`move`——它们能把挂载点挪到任意目录） |
| `umount` | `<dir>`（同一挂载点形状） | 只允许上述受控前缀；拒绝 `-a`/`-R`/`--all`（一次卸载宿主全部挂载） |
| `swapon` | `<path>`（`/var/lib/kore/` 下） | 拒绝 `-a`/`--all`（启用 fstab 里全部 swap）；拒绝设备名与任意路径 |
| `swapoff` | `<path>`（`/var/lib/kore/` 下） | 拒绝 `-a`（关掉宿主全部 swap，含别处配置的） |
| `ip` | 读：`-j addr show`、`-j addr show dev <iface>`、`-j route show`、`-j -6 route show`、`route show default`；写：`addr replace|add|del <cidr> dev <iface>`、`route add|replace <dst> via <ip> dev <iface>`、`route del <dst>` | 拒绝 `-f`/`-batch`（读脚本 = 任意命令序列）、`exec`、`netns`、`tuntap`、`rule`、`link set down`（断网 DoS 且无消费者）；`<cidr>` 结构化复核前缀长度；`<iface>` 限 15 字符字符集 |
| `nmcli` | 读：`-t -f NAME,DEVICE connection show`、`-t -f NAME connection show`、`connection show <conn>`、`device show <iface>`、`-t -f ipv4.addresses,ipv4.gateway,ipv4.dns device show <iface>`；写：`connection up <conn>`、`connection modify <conn> <单一已闭合属性> <值>` | 只开放 5 个已闭合属性（`ipv4.method`、`ipv4.addresses`、`ipv4.gateway`、`ipv4.dns`、`connection.autoconnect`），每条语句只改**一个**属性；不开放通用 `key value`（属性名开放、值类型各异，扁平 argv 无法表达安全形状） |
| `systemctl` | 只读（原有 9 条）+ 写：`start|stop|restart|reload|enable|disable <unit>` | `<unit>` 严格 `^[a-zA-Z0-9:_.@-]+\.(service|timer|socket)$`；**受保护 unit 在形状层拒绝**（见 §3.3） |

### 2.3 Tail 增补（2026-12-02）：让写能力真正可用，且不放松安全面

#### 问题（实测，不是推测）

ADR-0073 首版把 9 条命令加进形状表时，全部 `Tail` 为空。而内核执行路径是
**「声明 argv（来自 info.json，安装期校验）+ 运行期追加参数（来自插件进程，执行期校验）」**
（`internal/core/privilege/service.go:208` 调 `pluginapi.ValidateRootAppendedArgv`）。
插件在 `info.json` 里只能写死声明部分；用户要改的主机名、时区、unit、CIDR 只能在运行期给。
于是：

```
ValidateRootArgv(["systemctl","start","nginx.service"])            → nil      （值写死才行）
ValidateRootArgv(["systemctl","start"])                            → 拒绝     （"start" 后无 unit，不匹配形状）
ValidateRootAppendedArgv(["systemctl","start"], ["nginx.service"]) → 拒绝     （Tail 为空）
```

结论：**服务器管理写能力名义开放、实际不可用**。三个插件只能继续诚实返回 `E_UNSUPPORTED`
（`kore-plugin-sysconfig/internal/sysconfig/gate.go` 的 `tailGapNextStep` 已把这个缺口写进代码）。

#### 决策

对「用户值必须在运行期决定」的动词，声明段只保留**固定头**，用户值全部落在带形状的 `Tail` 上：

| 命令 | 声明段（info.json 固定） | Tail 形状（运行期，逐位） | 复用/新增 |
| --- | --- | --- | --- |
| `systemctl` | `start` / `stop` / `restart` / `reload` / `enable` / `disable` | `shapeWritableServiceUnit` | 复用（**含受保护 unit 拒绝**） |
| `hostnamectl` | `set-hostname` | `shapeStaticHostname` | 复用 |
| `timedatectl` | `set-timezone` | `shapeIANATimezone` | 复用 |
| `sysctl` | `-w` | `shapeSysctlAssignment` | 复用（键白名单 + 逐键区间） |
| `mount` | 零参数 / `-o` | `shapeDevicePath`, `shapeMountPoint` / + `shapeMountOptions` 在前 | 复用 |
| `umount` | 零参数 | `shapeMountPoint` | 复用 |
| `swapon` / `swapoff` | 零参数 | `shapeKoreSwapPath` | 复用 |
| `ip` | `addr replace|add|del` / `addr flush dev` / `route add|replace` / `route del` / `link set dev` | `shapeCIDRBits`, `kwShape("dev")`, `shapeIfaceName` / `shapeRouteDst`, `kwShape("via")`, `shapeIPAddress` / `shapeIfaceName`, `shapeLinkState` | 复用 + `kwShape` + 新增 `shapeLinkState` |
| `nmcli` | `connection up` / `connection show` / `device show` / `connection modify` | `shapeNmcliConn` / `shapeIfaceName` / `shapeNmcliConn` + 已闭合属性名（`kwShape`）+ `shapeNmcliBool` / `shapeNmcliMethod` / `shapeCIDRBits` / `shapeIPAddress` / `shapeDNSServerList` | 复用 + 新增 `shapeNmcliMethod`、`shapeDNSServerList` |
| `resolvectl` | `dns <iface>` | `shapeDNSServerList` | 新增 |

配套机制：`kwShape(word)` 把**追加段里的关键字**（`dev` / `via` / `up` / `down` /
`connection.autoconnect` / `ipv4.addresses` …）锁成字面量。没有它，追加段可以塞任意 token，
形状形同虚设——这是 Tail 设计的关键一环，不是细节。

#### 为什么这不是放宽（逐条对照）

| 维度 | 首版（Tail 全空） | 本增补 | 是否放宽 |
| --- | --- | --- | --- |
| 放行条件 | 任何追加都拒 | 追加必须**逐位匹配已定义 ArgShape** | 否：放行的是「已定义合法形状的位置」，不是「任意值」 |
| 形状来源 | — | 与声明段**同一批** `ArgShape`（含结构化 `Check`） | 否：没有为 Tail 造更弱的形状 |
| 受保护 unit | 形状层拒绝（但追加路径走不到） | 追加路径**同样**走 `shapeWritableServiceUnit` ⇒ `sshd.service` 追加仍拒 | 否：保护名单在两条路径都生效 |
| sysctl 键白名单 | 声明期校验 | 追加路径复用 `shapeSysctlAssignment` ⇒ `kernel.core_pattern` 仍拒 | 否 |
| hostname / CIDR / 挂载点 | 声明期校验 | 追加路径复用同一正则 + `Check` | 否 |
| 条数 | 追加=0（隐式上限 0） | 非 `TailRepeat` 时**个数必须精确等于** `len(Tail)`；`TailRepeat` 仍 ≤28 | 否：新增了显式条数判据与反例测试 |
| 判据 | 「全部追加必拒」单侧 | 三段：无 Tail 必拒（保留）+ 有 Tail 合法放行 + 有 Tail 非法仍拒 | 否：从单侧变双侧，覆盖面只增不减 |

一句话：**从「全部拒绝」到「按形状放行」，前提是先给每个值定义了合法形状**。
这与 ADR-0022「命令名白名单 → 语句形状」是同一设计语言，不是回退到命令名白名单。

#### 判据（`pkg/pluginapi/rootpolicy_hostadmin_test.go`）

- `TestHostAdminAppendedArgsJudgement`（取代 `TestHostAdminAppendedArgsRejected`）三段式，
  覆盖合法放行（systemctl 6 动词 / hostnamectl / timedatectl / sysctl / mount / umount /
  swapon / swapoff / ip / nmcli / resolvectl）与非法拒绝（受保护 unit、畸形 hostname、
  越界 CIDR、非白名单 sysctl 键、关键字改写、属性名越界、DNS 上游主机名/超条数）。
- `TestHostAdminAppendedArgsCountLimit` 锁定「追加超出条数必拒」。
- `TestRootCommandPoliciesWellFormed` 的「空语句」判据精确化为「`Tokens` 与 `Tail` 同时为空」——
  `mount`/`umount`/`swapon`/`swapoff` 没有子命令关键字，第一个参数就是设备/路径，
  只能靠 Tail 承载，这是合法形态。

#### 新增风险与缓解

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| R6 | Tail 让「参数由插件定」成为常态，形状表的每一处弱化都会被直接利用 | 所有 Tail 元素必须复用既有 `ArgShape`；新增形状（`shapeLinkState` / `shapeNmcliMethod` / `shapeDNSServerList`）都是**闭集**，每个都有反例测试 |
| R7 | `ip link set <dev> up|down` 属 §2.2 原口径明确拒绝的面（断网 DoS） | 本轮开放是因为 `kore-plugin-network/internal/netop/write.go:253-274` 有真实消费者（网卡启停 + 回滚），且形状只允许 `up|down` 闭集，无法表达拓扑改写（`type`/`master`/`mtu`）。按 §6 复审条件 2 在此登记，残余风险与 R5 同级（形状层无法判断「这块网卡是不是你正在用的那条」） |
| R8 | `nmcli` 写属性从 1 个扩到 4 个（`ipv4.method`/`addresses`/`gateway`/`dns`） | 每个仍是**单一已闭合属性名 + 强形状值**（`kwShape` 锁属性名），不是通用 `key value`；`ipv4.method` 只有 `auto|manual|disabled` 三值（排除 `shared`，它会起 dnsmasq） |

### 3.3 受保护 unit 名单（形状层拒绝，不可由插件覆盖）
`systemctl` 写动词的 `<unit>` 即使形状合法，命中下列前缀也直接拒绝：

| 模式 | 保护理由 |
| --- | --- |
| `kore.service` | kore 自身：重启/停止自己会让管理面失联，且属于「插件改内核」越权 |
| `systemd-*` | systemd 核心族（`systemd-journald` / `systemd-logind` / `systemd-udevd`…）：停掉等于破坏宿主基础 |
| `dbus*` | 会话/系统总线：停掉会让大量服务失联 |
| `ssh*` | ssh 通道：停掉/禁用会把管理员锁在门外（含 `ssh.socket`） |
| `sshd*` | 同上，显式单列（`sshd.service` 不含 `ssh` 前缀的 socket 形态） |

名单在**形状层**（`shapeWritableServiceUnit`）实现，不是执行期附加检查——因此 `info.json` 在安装期就装不上受保护 unit 的动作，插件无法用「运行时追加参数」绕过。

### 3.4 file_write 类别：本轮只落 `sysctl.conf.d`，hosts/fstab 明确不落

这是本 ADR 唯一**收窄**卡面要求的地方，必须说清原因（不是没做，是不能这样硬做）：

现有 `FileWriteClass` 的模型是「**目录** + 强制后缀 + 插件名前缀」，落盘路径由执行面拼成 `dir + name`（`internal/core/filewrite/declared.go:104`、`filewrite.go:175-221`），且只做**整文件原子替换**。它**无法表达**「固定单文件 `/etc/hosts`」或「对 `/etc/fstab` 受控块合并」。`/etc/sysctl.d/` 则完全落在这个模型内——它本来就是 ADR-0028 §2 表第 76 行的既有目录（`kore-<plugin>-*.conf`）。

更关键的三条硬约束（可复核）：

1. **类别 `Dir` 会被并入全局写白名单**：`internal/core/filewrite/filewrite.go:68-90` 的 `buildAllowedPrefixes()` 把每个类别的 `Dir` 直接 append 进 `AllowedPrefixes`。若为 `/etc/hosts` 造一个 `Dir="/etc/"` 的类别，等于**顺便放开任意 `/etc/*.conf`** 的通用写——这是实打实的放宽，本 ADR 明令禁止。
2. **`Dir` 必须带尾斜杠且被当作目录拼接**：`declared_test.go:57-65`、`nginxp1_category_test.go:102` 都断言尾斜杠；拼出来会是 `/etc/hostskore-xxx.conf`，语义崩坏。
3. **加一个执行面不认的字段 = 假放行**：若给 `FileWriteClass` 加 `ExactPath` 之类的字段而 `internal/core/filewrite` 不消费它，插件侧的运行时自检（`gate.go:146` 只查 `FileWritePrefixClasses` 是否有该类名）会**误判已打通**，而真实写入仍失败——这比保持 `E_UNSUPPORTED` 更糟（伪能力）。

因此本轮裁决：

- **落地** `sysctl.conf.d`（`Dir=/etc/sysctl.d/`、`Suffix=.conf`、`kore-<plugin>-*.conf`），目录本就在 `AllowedPrefixesV1` 内，**不放宽任何既有写边界**；
- **不落** `host.hosts`（`/etc/hosts`）与 `host.fstab`（`/etc/fstab`），标为「需先扩 `internal/core/filewrite` 的文件模型」（单文件语义 / 受控块合并 + 块级回滚），单列后续卡；
- 二者在插件侧继续返回 `E_UNSUPPORTED`（`gate.go` 查不到类名即为阻塞），**不会**出现「声称能写、实际写不成」。

### 3.5 判据随 ADR 更新（不是放宽）

`rootpolicy_test.go` 原有断言「`systemctl restart sshd` 必须被拒绝」是 ADR-0022 时代「`systemctl` 全只读」的代理判据。本 ADR 后该口径变为「写动词开放，但受保护 unit 拒绝」，因此判据必须**精确化**为成对断言：

1. `systemctl restart nginx`（非保护 unit）→ **必须放行**（证明写动词真的开了，否则 service 插件仍不可用）；
2. `systemctl restart sshd`（保护名单）→ **必须拒绝**（证明保护名单真的生效）。

这不是放宽：旧断言只有「拒绝」一侧，无法区分「保护名单生效」与「写动词根本没开」两种实现。新判据两侧都锁——任何一侧失效都会红。详见验收报告 `.agents/verify/rootpolicy-ext2.md` 的逐条对照表。

## 4. 风险

| # | 风险 | 说明 |
| --- | --- | --- |
| R1 | **插件被攻破可停宿主任意非保护服务** | 这是本 ADR 引入的**主要**新增风险。写动词开放后，一个被攻破的插件可 `systemctl stop postgresql`/`nginx`/`docker` 等业务服务，造成业务中断。保护名单只挡住「基础设施与 kore 自身」，不挡业务服务 |
| R2 | 恶意改主机名/时区做钓鱼或掩盖取证 | `set-hostname`/`set-timezone` 属「看起来无害」的篡改；改时区还能让日志时间线与真实时间错位 |
| R3 | `sysctl -w` 的性能参数可被用来做资源耗尽 | 白名单键本身是调优参数，但极端值（如把 `net.core.somaxconn` 拉满）可放大内存/连接压力 |
| R4 | `mount` 受控前缀仍可被用来掩盖数据 | 在 `/mnt` 下挂载可遮挡原目录内容（虽是受控前缀，非 `/etc` 类关键目录） |
| R5 | `ip addr`/`nmcli` 写错地址导致失联 | `network` 插件已有「管理网卡判定 + 强确认 + 回读校验」，但形状层无法判断「这块网卡是不是你正在用的那条」 |

## 5. 缓解

| 风险 | 缓解措施（分层，逐层可独立失效） |
| --- | --- |
| R1 | ① **保护名单**（形状层，§3.3）；② **审计**：每次 root-action 记 begin/end + 真实 argv + 退出码（既有机制）；③ **两级确认**：`writes_host=true` 动作在 UI 上二次确认，`irreversible` 动作另需一次性 confirm 令牌（既有协议）；④ **逐动作授权**：`root_actions` 在插件启用时由用户逐条确认，内核按动作 id 授权，不是「插件获得 systemctl 权限」 |
| R2 | 同上 R1 的 ②③④；另：主机名/时区动作在 UI 显示「改前值 → 改后值」，变更账本留痕可回滚 |
| R3 | `sysctl` 值有**逐键数值区间**（不是只校验「是整数」），且白名单不含可放大攻击面的键族（`kernel.*`、`vm.overcommit*` 全拒） |
| R4 | 挂载点前缀闭集（`/mnt`/`/media`/`/srv`/`/var/lib/kore`）+ `-o` 选项闭集（禁 `bind`/`move`）；`umount` 不接受 `-a` |
| R5 | 形状层无法解决，依赖 `network` 插件的管理网卡判定 + 强确认 + 回读校验（插件侧已实现）；残余风险明确保留 |
| 全部 | **零新增提权机制**：仍走 ADR-0018 的 `systemd-run --uid=0` 固定 argv，不经 shell、不经 polkit；形状表是唯一新增面，且每条都有测试锁定 |

## 6. 复审条件

出现下列任一情形必须重开本 ADR：

1. 任一新增命令出现**真实安全事故**（含插件被攻破后滥用写动词），或审计发现无法归因的 root-action；
2. 需要开放**当前被拒**的语义：`sysctl` 白名单之外的键（尤其 `kernel.*`）、`mount -o bind`、`ip link set down`、`nmcli` 的通用 `key value` 写、`systemctl` 的 `mask`/`unmask`/`isolate`；
3. 需要把 `hosts`/`fstab` 落地——必须先扩 `internal/core/filewrite` 的文件模型（单文件 / 受控块合并 + 块级回滚），并单独出 ADR，不得借本 ADR 顺带放开；
4. 受保护 unit 名单需要增删（尤其出现新的「停掉即失联」单元，或名单误伤真实业务单元被投诉）；
5. 三个插件任一改为**常驻 root**或引入 helper 进程（回到备选 D），本 ADR 的形状表口径需重评；
6. `RootCommandPolicies` 命令数超过 22 时，需重新评估「未使用的命令不进表」是否仍成立。

## 7. 落地清单（本 ADR 的验收对象）

| 项 | 落点 |
| --- | --- |
| 9 个新命令形状 | `pkg/pluginapi/rootpolicy.go`（`RootCommandPolicies`） |
| `systemctl` 写动词 + 保护名单 | 同上（`shapeWritableServiceUnit`） |
| 判据成对化 + 各命令正反例 | `pkg/pluginapi/rootpolicy_test.go`、`rootaction_test.go:408`（want 13 → 22） |
| **Tail 增补 + 三段判据** | `pkg/pluginapi/rootpolicy.go`（§2.3 表）、`rootpolicy_hostadmin_test.go`（`TestHostAdminAppendedArgsJudgement` / `...CountLimit`） |
| `sysctl.conf.d` 类别 + 内容策略 | `pkg/pluginapi/filewrite.go`、`sysctlconf.go` |
| 文档同步 | `docs/PLUGIN-PROTOCOL.md` §3.1.3、`docs/SECURITY.md` §15 |
| 验证证据 | `.agents/verify/rootpolicy-ext2.md`（首版）、`.agents/verify/rootpolicy-tail.md`（§2.3 Tail 增补） |
