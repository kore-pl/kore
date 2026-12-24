# 只读核实：一开始就应该是一个独立的 kore root 权限用户吗？

- 角色：architect（run-user-model） · 日期：2026-11-25 · 工作区：`/home/pt/Work/GolandProjects/kore-pl`
- 纪律：全程只读；未执行 useradd / usermod / chown / chmod，未改 /etc，未用 dsh-root 真执行，未重启服务，未打印凭据。
- 唯一写入：本报告 `kore/.agents/verify/run-user-model.md`。
- 结论先行：**仓库里没有"独立 kore root 用户"的设计**。设计是「`kored` 以 root（uid=0）运行；插件降到 `kore-<id>` 低权用户；共享组 `kore` 是组、不是用户」。用户问题里的"独立 kore 用户"在豁免清单里只有两种形态：`kore-<id>` 插件用户（非 root）和共享组 `kore`（无同名用户）；一个"跑 `kored` 的独立 kore 用户"落在 ADR-0023 §3.5 清单外，属需改 ADR 的不可逆系统变更。

---

## 一、必读文档原文（path:line）

### 1. ADR-0018 特权模型 — `kore/docs/DECISIONS/0018-privilege-model.md`

| 行 | 原文要点 |
| --- | --- |
| :8 | 「kore 以启动用户身份运行，插件继承同一身份」——这是被识别的结构性缺口，不是目标形态 |
| :19 | 实测表：`kored 进程身份 | ps -o user= -C kored | pt（**非 root**）` |
| :94 | 决策 1：**Linux GA 下 `kored` 以 root 启动，插件一律降到 `kore-<id>` 运行**；`kored` 以非 root 启动是**显式降级形态**（开发/预览/容器），此时插件与内核同 uid，需要 root 的动作只能返回不可用。**不采纳"全 root 运行"**：插件不得与内核同权 |
| :95 | 决策 2：需要 root 的动作**只能**由内核经 `systemd-run --uid=0 --collect`（transient unit，`kore-root-<plugin>-<action>-<rand>`）拉起，插件自身永不获得 root；插件不得自行 exec sudo / setuid / 直接写 `/etc` |
| :118 | v1.0 落地件：`deploy/systemd/kore.service`（**当前仓库尚无此文件**）：`User=root`（**或用户显式选择 `User=kore` + `Delegate=yes`，后者需同步重划 `/run/kore`、`/etc/kore`、`/var/lib/kore` 的属主**） |
| :120 | 插件独立 uid `kore-<id>` 已落地（2026-11-23），实现记录在 :124–:163 |
| :132–:141 | `useradd --system --home-dir /nonexistent --shell <nologin> --user-group <name>`，固定绝对路径候选、不查 PATH；代价是 `/etc/passwd` + `/etc/group` 各一条持久记录，清理 `userdel kore-<id>` |
| :154–:163 | 被否决：批量建全部用户 / `systemd-sysusers` / 部署脚本预创建 / 全部插件共用 `kore-plugin` 用户 / 直接改写 `/etc/passwd` / 失败回退同 uid |
| :194 | 插件通道三方案裁决：新增 `<run>/kore-channel.sock`（`0660 root:kore`），只开 root-action 一条路由；主 `kore.sock` 保持 0600；身份靠 bearer + `SO_PEERCRED(uid,pid)` 双校验 |
| :268 | 复审条件 3：`kored` 非 root 部署成为默认 → 插件 uid 隔离与提权同时失效，**必须新开 ADR 重划权限模型** |
| :281 | 实施注记：落地形态已定为 kored 以系统级 root 服务运行（见 ADR-0042），运行期不经过任何 polkit 授权判定 |
| :283 | 追加注记（2026-11-24，ADR-0049）：执行机制已由 `systemd-run --uid=0` transient unit 改为**内核直接 `exec`**；授权模型（插件低权、内核持有 root、root 动作经内核代理、形状校验 + confirm + 审计 fail-closed）**一条未变** |

### 2. ADR-0023 零侵入 — `kore/docs/DECISIONS/0023-zero-intrusion.md`

| 行 | 原文要点 |
| --- | --- |
| :8–:10 | 用户原话判据：「0 浸入……保证删除目录可以删除所有 Kore 相关功能」；可执行判据：`rm -rf <install>` 后宿主回到安装前状态，额外清理项**必须列进 §3.5 豁免清单** |
| :18 | 系统用户：root 内核降权时 `useradd --system kore-<id>`，永久写 `/etc/passwd` + `/etc/group`，**永久侵入**，ADR-0018 安全成果 |
| :25 | 本机实测：`getent passwd | grep '^kore-'` 为空——"安装目录内自包含"当时就能跑 |
| :32 | 三圈模型：B 豁免集成 = systemd unit + `kore-<id> 系统用户`，**列进 §3.5，`kore uninstall` 一键清** |
| :56–:72 | §3.2 决策：**保留 per-plugin uid `kore-<id>`（方案 A）**，登记豁免 #2；配套三项：uninstall 按前缀 `userdel`、按需创建、名字可枚举（前缀 `kore-`） |
| :63 | 被否决：user namespace（要 `/etc/subuid` + `/etc/subgid`，**新的 /etc 侵入**，且 `SO_PEERCRED` 语义要重写） |
| :64 | 被否决：放弃 per-plugin uid（插件与内核同 uid、可读彼此 state、可 ptrace） |
| :73–:81 | §3.3：**只允许一个 unit** `/etc/systemd/system/kore.service` + enable 软链；不用 `systemd-run --user`；不写 drop-in / `/usr/lib/systemd/` |
| :104–:113 | **§3.5 豁免清单（极短，新增需改本 ADR）**，四项原文：<br>#1 systemd unit + enable 软链<br>#2 插件系统用户 `kore-<id> + 共享通道组 `kore`（`/etc/group` 一条，**无同名用户**）<br>#3 用户批准的宿主变更（须有 `<install>/data/changes.jsonl`）<br>#4 显式安装的二进制 `/usr/local/bin/kored`<br>**清单外一切写入 = 违规**，包括 `/etc/kore`、`/var/lib/kore`、`/run/kore`、`/etc/sudoers*`、`/usr/lib/systemd/*` |

### 3. 插件协议 — `kore/docs/PLUGIN-PROTOCOL.md`

- :71–:72：`requires_root`（bool）、`root_actions`（object[]，上限 16 条）为 `info.json` 可选字段。
- :158–:160：`root_actions` 声明——「需要宿主 root 的动作**不在插件进程里执行**：插件只声明固定 argv，由内核经 systemd transient unit 代理执行；插件自身永不获得 root，也不得自行 exec sudo / setuid / 直接写 `/etc`」（此句为机制旧口径，见下条）。
- :165–:175：`argv` 固定数组、不经 shell；受控命令形状 13 个（nginx / ufw / iptables / systemctl / crontab / chmod / chown / docker / nft / resolvectl / unbound-control / dig / fail2ban-client），白名单单位是**语句形状**不是命令名。
- :243：**现行口径**——「其余 exec 动作仍走：内核 `POST /api/v1/plugins/<id>/root-action` → **`os/exec` 直接执行固定 argv**（不经 shell、不经 `systemd-run`、不依赖 polkit / systemd）：新进程组（`Setpgid`）+ 超时 / 取消时 `kill(-pgid, SIGKILL)` 回收整棵进程树；`exit_code` 是**被调命令的真实退出码**……响应里的 `unit`（`kore-root-<plugin>-<action>-<rand>`）只是审计关联标识」。同段：「反例：非 root 启动 → `E_NEED_ROOT`」。
- :239：验证示例仍以 `User=root` 系统服务形态为基准。

### 4. root 执行通道（章节归属勘误）

- `kore/AGENTS.md` **没有第 9 节**——该文件只有 §1–§7（`grep -n '^##' kore/AGENTS.md` → 21,33,71,93,115,143,157 行）。"§9 root 执行通道"实际位于用户级 `~/.dsh/AGENTS.md` §9（会话已注入），细则在 `~/.agents/rules/root-exec.md`（已读全文 :1–:83）。
- `~/.agents/rules/root-exec.md` 关键原文：:4「唯一入口是 `dsh-root`」；:8–:19 Electron `NoNewPrivs=1` 导致 `sudo` 必失败；`systemd --user` NNP=0；`--scope` 无效、`--unit=... --wait --pipe --collect` 有效；:44–:59 禁止事项（不得喂密码、不得交互、不得写密码进命令行、**没有用户明确要求时不做破坏性操作**：`rm -rf`、`dpkg --purge`、改 `/etc/...`、生成 setuid、重启关键服务等；不得另找提权路子；不得当持久 root shell）；:61–:67 前置探测失败以 78 退出、退出码透传；:68–:74 汇报要求。
- 这是 **DSH agent 工具层**的提权通道，与 kore 产品自身的 root-action 通道（内核 root → 插件代理）是两条不同的链，不要混为一谈。

### 5. Makefile — `kore/Makefile`

- :610–:617 `install: build`：「安装二进制 + systemd unit（写安装目录外：ADR-0023 豁免 #1/#4）」；WARN 明写 `#1 systemd unit $(UNITDIR)/$(UNITNAME) + enable 软链`、`#4 二进制 $(BINDIR)/kored`；调用 `scripts/install-service.sh`。
- :619–:626 `uninstall`：调 `kored uninstall`（ARGS 可 `--dry-run`）。
- systemd unit 模板（仓库内，原名 `scripts/install-system-service.sh`，已由 rename-install-script 经 git mv 改为 `kore/scripts/install.sh`，逻辑未变；下列行号为 2026-11-25 19:08 回读快照，并发编辑可能使其漂移，以引用内容为准）：`kore/scripts/install.sh:38`「方案 B：`kore.service` 装在 `/etc/systemd/system/`、以 `User=root` 运行」；:138 `Description=kore 内核（kored，root 服务；特权动作零交互）`；:147 `User=root`；:160 `Delegate=yes`。`kore/scripts/verify-root-service.sh`、`kore/scripts/install-service.sh` 亦存在。

---

## 二、只读调查（命令 + 退出码 + 关键输出）

> 沙箱私有 PID namespace 看不到宿主进程（`pgrep -x kored` 返回空/exit 1），故按题设改用只读文件证据。

### 1. 当前 kored 以谁运行

```
$ cat /etc/systemd/system/kore.service 2>&1; echo "EXIT=$?"
cat: /etc/systemd/system/kore.service: No such file or directory
EXIT=1

$ ls -ld /etc/systemd/system/kore.service /etc/systemd/system/multi-user.target.wants/kore.service /etc/kore /var/lib/kore /run/kore /var/log/kore 2>&1; echo "EXIT=$?"
ls: cannot access '/etc/systemd/system/kore.service': No such file or directory
ls: cannot access '/etc/systemd/system/multi-user.target.wants/kore.service': No such file or directory
ls: cannot access '/etc/kore': No such file or directory
ls: cannot access '/var/lib/kore': No such file or directory
ls: cannot access '/run/kore': No such file or directory
ls: cannot access '/var/log/kore': No such file or directory
EXIT=2

$ pgrep -a -x kored 2>&1; echo "EXIT=$?"
（无输出）
EXIT=1

$ stat -c '%U:%G %a %n' kore/.kore-local-state kore/.kore-local-state/plugins kore/.kore-local-run 2>&1; echo "EXIT=$?"
pt:pt 700 kore/.kore-local-state
pt:pt 755 kore/.kore-local-state/plugins
pt:pt 700 kore/.kore-local-run
EXIT=0

$ ls -ld kore/.kore-local-run/* 2>&1; echo "EXIT=$?"
srw------- 1 pt pt    0 Nov 24 20:08 kore/.kore-local-run/kore.sock
drwx------ 2 pt pt 4096 Nov 24 20:08 kore/.kore-local-run/plugins
EXIT=0
```

**判读**：仓库内 unit 模板是 `User=root`（`install.sh:147`，旧名 `install-system-service.sh`，已 git mv 改名），但**系统级 unit 从未在本机安装**；state / run / socket 全部 `pt:pt`，没有任何 `kore-<id>` 属主目录——本机处于 ADR-0018:94 所说的**非 root 降级形态**（开发 portable 实例）。文档同步记载现网事实：`kore/docs/DECISIONS/0049-privilege-direct-execution.md:41` → `ps -o pid,user,uid,comm -C kored` 得 `809422 pt 1000 kored`。ADR-0042:19 同样记载 `/etc/systemd/system/kore.service` 不存在。

### 2. 系统里是否已有 kore 相关用户/组

```
$ getent passwd | grep -i kore; echo "EXIT=$?"
（无输出）
EXIT=1

$ getent group | grep -i kore; echo "EXIT=$?"
kore:x:971:
EXIT=0

$ getent group kore; echo "EXIT=$?"
kore:x:971:
EXIT=0

$ id pt; echo "EXIT=$?"
uid=1000(pt) gid=1000(pt) groups=1000(pt),4(adm),24(cdrom),27(sudo),30(dip),46(plugdev),100(users),994(input),991(kvm),111(lpadmin),114(lxd),973(docker),970(libvirt)
EXIT=0
```

**判读**：**没有任何 kore 用户**（既无 `kore-<id>` 插件用户，也无独立 `kore` 系统用户）；只有共享组 `kore`（gid 971，无同名用户）——正好对应 §3.5 #2 的「共享通道组 `kore`（无同名用户）」。当前用户 `pt` 在 `sudo`(27) 与 `docker`(973) 组；ADR-0018:28、:244 明确 `docker` 组等价 root，必须计入威胁模型。

### 3. root 动作代理机制（现行）

1. **身份**：ADR-0018:94 root 内核 + 插件 `kore-<id>`；非 root 内核 → 插件同 uid 降级（:134 `manager.go`：uid=0 才降权；ADR-0049:38–:41），失败不静默（ADR-0018:136）。
2. **申请**：插件 `info.json` 声明 `root_actions`（PLUGIN-PROTOCOL:158–:175），用户启用时逐条确认（ADR-0018:96）；经独立通道 `<run>/kore-channel.sock`（0660 root:kore）调 `POST /api/v1/plugins/<id>/root-action`，四关校验 bearer + `SO_PEERCRED(uid,pid)` + `system:admin` + 路径一致（ADR-0018:194；`docs/SECURITY.md:366`）。
3. **执行（现行，已迭代两次）**：ADR-0018:95 原方案 systemd transient unit → ADR-0018:283 / ADR-0049:84 / `PLUGIN-PROTOCOL.md:243` 改为**内核直接 `os/exec` 固定 argv**：`Setpgid=true` + 超时 `kill(-pgid,SIGKILL)`、`LC_ALL=C`、不经 shell、真实退出码、stdout/stderr 各截断 1 MiB；`unit` 字段只作审计标识（`kore-root-<plugin>-<action>-<rand>`），不再是真 systemd unit。ADR-0049:3 标题即「移除 systemd-run / polkit 提权中间层」；:88「安全边界在『kore 是 root / 插件不是』，不在『kore 经 systemd-run 执行』」。
4. **审计**：`root.action` begin/end，含 actor / plugin / action / argv（脱敏）/ decision / exit_code / dur_ms，fail-closed（ADR-0018:220–:224）。
5. 用户问题里"经 systemd transient unit 代理"是 ADR-0018 的**历史机制口径**，已被 ADR-0049 取代；授权模型未变。

### 4. 是否存在"独立 kore root 用户"的设计（全仓 grep）

```
$ grep -rn 'kore-root|root 用户|kore.*user|useradd|系统用户|独立.*用户' kore/docs
```

命中项逐条归类（无一条支持"独立 kore root 用户"）：

| 命中 | 实际含义 |
| --- | --- |
| `0018:95,119,281,283`、`0042:31,54`、`PLUGIN-PROTOCOL:243`、`VERIFY-ROOT.md:85,147`、`RUNBOOK.md:227` 的 `kore-root-*` | 审计关联标识 / 历史 transient unit 名，**不是用户** |
| `0018:94,118,132–141`、`0023:18,56–72,109,151`、`ARCHITECTURE.md:104,112`、`SECURITY.md:195,366`、`GLOSSARY.md:83` 的 `kore-<id>` | **插件低权用户**，每插件一个，非 root，无 home / nologin |
| `0023:109`、`SECURITY.md:366,442`、`0018:190,194` 的共享组 `kore` | **组**，无同名用户（用于 root-action 通道 connect 权限） |
| `0018:118` | 唯一提到 `User=kore`：作为**显式可选降级形态**（需 `Delegate=yes` + 重划三处属主），不是默认，也不是 ADR-0042 的决策 |
| `0041-passwordless-server-admin.md:181` | 威胁模型一句话「要更强就把 kored 跑成独立系统用户（root 或 kore），socket 归它」——讨论项，未成为设计，且与 ADR-0042 决策 B 冲突（后者选 root 服务） |
| `0042:26–46` | 明确的二选一裁决：A 普通用户 kored + polkit 免密 vs **B 系统级 root 服务**，**选 B**；A 保留为降级路径 |
| `0050-db-and-runtime-aggregation.md:128` | 装包写 `/etc/alternatives` 属 ADR-0023 #3「用户批准的宿主变更」，**先改 ADR-0023 才能做**——印证清单外需改 ADR 的口径 |

**结论**：没有"一开始就创建独立 kore root 用户"的设计；也没有任何脚本/ADR 预创建这种用户。系统的身份设计只有三层：`kored` = root（uid=0，走到 ADR-0049 的直接 exec）、插件 = `kore-<id>`（uid>0）、共享组 = `kore`（无用户）。

---

## 三、回答用户问题：三种选项的利弊与依据

### A. 保持现状（kored 以当前用户 pt 跑，root 动作降级不可用）

- **利**：完全零侵入，无宿主写入，符合用户「删目录即卸载」判据；无需任何授权；本机 state/run/socket 已是 pt 属主，改动量为 0。
- **弊**：root 类插件（firewall 写规则、site 写 `/etc/nginx`、container、waf/dns/runtime 装包等）只能 `available=false` + `E_NEED_ROOT`（`PLUGIN-PROTOCOL.md:243` 反例原文），与用户裁决「root 管理本来也是咱们软件能力的一部分」（ADR-0049:7–:10）不符；ADR-0042:22 明确这是**降级形态**，不是目标安装形态。
- **依据**：`0018:94`、`0042:22`、`0049:41`、`PLUGIN-PROTOCOL.md:243`。
- **判断**：作为"今天本机事实"成立，作为"产品设计目标"不成立。

### B. 新增独立 kore 系统用户跑 kored（需改 unit / 目录属主，不可逆）

- **零侵入判定：不允许（现状下）**。ADR-0023 §3.5 只有 4 项豁免：unit / `kore-<id>` 插件用户 + 共享组 `kore` / 用户批准宿主变更 / `make install` 二进制。一个"跑 `kored` 的独立 `kore` 用户"既非 `kore-<id>` 插件用户，也非共享组（组不是用户），落在**清单外**。G-31（`kore/AGENTS.md`）原文：「新增任何安装目录外写入必须先改 ADR-0023，新增路径/用户/unit 一律退回」。
- **结构性障碍**：ADR-0018:85 明确「**内核非 root 与插件独立 uid 不可同时成立**」——把 kored 降到非 root 的 `kore` 用户后，`useradd kore-<id>` / socket chown / cgroup 写入都需要 `CAP_SETUID`/`CAP_SETGID`/`CAP_SYS_ADMIN`；要补这些 capability 或 sudoers/polkit 规则，又分别撞 ADR-0018:56 的 C 方案缺点、ADR-0042 被否决的 A 方案（`docs/SECURITY.md:456–467`：polkit 规则等价于该用户可免密以任意 uid 起 `kore-root-*` 单元，本身是提权，且需新增豁免）。
- **与用户裁决冲突**：ADR-0042:7–:8 用户原话「任何时候都不应该有本机账号密码的输入，这是绝对的，没有任何商量的余地」；:37–:43 选 B（root 服务）的四条理由逐条否决普通用户 + polkit 路线。
- **必须的用户单独授权（不可逆）**：新增系统用户（写 `/etc/passwd` / `/etc/group`）、改 `/etc/systemd/system/kore.service` 的 `User=` 并 `daemon-reload` / `enable`、`chown -R` state/run/log 目录属主、可能的新增 `/etc/sudoers.d/*` 或 `/etc/polkit-1/rules.d/`。这些都不在"用户当次没要求就做"的范围，**不提此建议**。
- **依据**：`0023:104–113`、`AGENTS.md` G-31、`0018:85,118`、`0042:26–46`、`SECURITY.md:456–467`。

### C. 其它：仓库证据指向的更合适方案 ——「按设计装系统级 `User=root` 服务，不新增用户」

- **内容**：`kore/scripts/install.sh`（旧名 `install-system-service.sh`，已 git mv 改名）已经会生成 `User=root`、`Delegate=yes` 的 `/etc/systemd/system/kore.service`（当前回读 :38,138,147,160），root 动作由内核直接 exec（ADR-0049），插件按需降权到 `kore-<id>`（ADR-0018:120 / ADR-0023 §3.2），共享组 `kore` 供通道使用。这一形态**全部落在既有豁免 #1 / #2 内**，不需要新增豁免、不需要"独立 kore root 用户"。
- **利**：与用户两条硬裁决一致（root 管理是产品能力、零口令零交互）；root 面收敛为"内核 + 声明过的 `root_actions`"（ADR-0018:237）；审计链完整；`kore uninstall` 可清 unit + `kore-<id>` 用户。
- **弊/代价**：`kored` 以 uid=0 长跑，被攻破即宿主 root（ADR-0042:59，缓解靠薄壳、插件低权、管理面鉴权、audit fail-closed）；一次性目录属主迁移（ADR-0042:60 `chown -R root:root <install>/data <run> <logs>`）；两个实例不能并存（:61）；**安装 unit / enable 仍是豁免 #1 的宿主写入，需用户明确授权**——本报告不执行、不代授权。
- **若用户真正在意的是"`kored` 不该长期 root"**：那是 ADR-0041:181 记录的威胁模型收敛点，但代价是放弃插件 uid 隔离（ADR-0018:85）与零口令（ADR-0042），按 ADR-0018:268「必须新开 ADR 重划权限模型，不得在本 ADR 上打补丁」处理，而不是私下加一个用户。

---

## 四、边界声明

- **用户明确说过"不做"的六项（G-11，`kore/AGENTS.md`）**：多用户 RBAC、集群/多机、模板市场、厂商云存储深度集成、拖拽建站、多语言全量框架（i18n；"中文为主 + 英文可选"UI 骨架例外，见 ADR-0021）；另不做容器编排、多租户 SaaS、移动 App、重型主题。**"给 kore 建独立登录/管理用户"若演变成多用户 RBAC，即命中 G-11，需求退回提案阶段。**
- **需要用户单独授权的不可逆系统变更**：装/改 `/etc/systemd/system/kore.service` + enable、`useradd`（任何 `kore-*` 插件用户或新独立用户）、`chown -R` 目录属主、写 `/etc/sudoers*` 或 `/etc/polkit-1/rules.d/`、写 ADR-0023 §3.5 清单外路径（`/etc/kore`、`/var/lib/kore`、`/run/kore`、`/etc/alternatives` 等）、`make install` 写 `/usr/local/bin/kored`。本报告**一项都没做**，也不建议"用户当次没要求就创建用户"。
- **未证明项（不掩盖）**：宿主真实 kored 进程身份无法在本沙箱用 `ps` 复核（私有 PID namespace），只能通过文件属主 + 文档记载的 `ps` 证据推断；`/etc/passwd` / `/etc/group` 已用 `getent` 只读核对，结论是无 kore 用户、只有 `kore` 组。
- 本报告全程只读调查 + 仅写此文件；`docs-check` 等门禁未跑（无代码/文档口径改动，且任务限定只读）。
