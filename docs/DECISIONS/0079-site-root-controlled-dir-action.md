> 状态: accepted（分阶段，2026-12-12 lead 裁决）· 归属: architect（site-root-k2-adr / round23）· 日期: 2026-12-12 · 里程碑: M5
> ADR 状态: **accepted（R5 门禁全绿，2026-12-12 lead 放行默认根切换）**：R5 首轮发现四位 mode 绕过（info.Mode().Perm() 剥特殊位）→ kore v0.1.20 修复（dpSpecialBits/dpModeBits 完整 FileMode 判定）→ R5 修复后独立复验全绿（spec 0017 / site-root-r5-reverify-round23.md：四位 mode 反例全 REJECT + 审计回显真实 mode、真 nginx curl 读到安装内站点、F5/零回归 PASS）。**放行 site 默认根切到 `<install>/sites/<domain>`**；生效前提是 site v0.12.1（requires_kore>=0.1.20）+ 索引收口落地。ADR-0069 §2 #1 由本 ADR 覆盖，其 accepted 原文不动。
> 关联: [ADR-0076](./0076-site-root-unified-dir-review.md) §3 P1–P5 / §4 F1–F7 / §5 D / §9 / §10、[ADR-0069](./0069-site-default-root-var-www.md) §2 / §5 R1、[ADR-0023](./0023-zero-intrusion.md) §3.4 C / §3.5、[ADR-0028](./0028-controlled-file-write.md) §2–§5、[ADR-0052](./0052-nginx-vhost-controlled-write.md) §3.2–§3.3、[ADR-0053](./0053-controlled-file-delete.md)、[ADR-0018](./0018-privilege-model.md)、[V1-GOALS](../V1-GOALS.md) G-01 / G-14 / G-15 / G-22 / G-31
> 纪律: 本卡只写本 ADR 与一份评审报告；不改任何现有 ADR（含 ADR-0076 / 0069 / 0023 原文）、不改源码 / 测试 / 门禁 / 配置 / 索引 / 运行态、不提交 / push / tag。命令只读；失败项记录原文不重试；不打印凭据。`file:line` 相对 `kore` 仓根，插件仓路径显式带仓名。

# ADR-0079（草案）：站点根属主契约落地——新增强控目录预置 root-action（K2 复审）

## 0. 结论

**proposed，推荐方案 A（新增强控目录预置 root-action，把 domain 目录预置纳入受控闭集），但本卡不构成放行。**

- D2 K2 的属主契约（docroot `<install>/sites/<domain>` 属主 `kore-site`、`0755`、文件 `0644`、父目录 `<install>/sites` 安装用户 `0755` 且插件不可写）**已被真实系统用户实测证明形状可行**（`k2-contract.log:5-18` TEST-2/3/4/5/6/7）。
- 但在 D2 写域内**无法合法落地**：G-01（内核不得维护 domain 词表）/ G-14（新 root-action 是协议变更，须 `pkg/pluginapi` + site `info.json` + `requires_kore` 抬版）/ 零侵入（既有 `chown`/`chmod` 受控闭集只覆盖宿主 `/etc` / `/var/lib` / `/var/log` / `/run/kore`，扩到 `<install>/sites` 会混淆 A 圈与宿主写）/ F6（父目录 group-writable 可被同组用户劫持，TEST-8）四重约束同时封死 D2 内的所有实现路径（D2 报告 `site-root-d2-round23.md:55-64` §3.2 四种设计层路径穷尽）。
- 本 ADR 若被 lead **accepted**，ADR-0076 的 D2 K2 目标由本 ADR 承载；在此之前 site 默认根继续 `/var/www/<domain>`，ADR-0069 accepted 原文不动，ADR-0023 §3.5 五项豁免一字不改。

## 1. 问题重述：为什么 D2 K2 不可在现写域落地

### 1.1 四重约束逐条判定

| 约束 | 原文口径（`file:line`） | 与 K2 的冲突 | 判定 |
| --- | --- | --- | --- |
| **G-01 薄壳红线** | `kore/AGENTS.md` G-01：内核只认 6 个特权能力与 `<plugin-id>:<action>` 语法，**不得维护业务域名词表**；`scripts/thin-shell-check.sh:112-127` 对 K1 只精确中性化 5 个 token（`installRootSitesSubdir`、`"/sites"`、`policy.Nginx.SiteRootPrefixes`、`pluginapi.NginxPolicyWithSiteRoots`、`SiteRootPrefixes`），红线 1/2 独立扫描不放宽 | F1 要求内核**预置 domain 目录**，但 domain 是 site 插件的业务概念；内核一旦枚举/缓存域名表即违 G-01，thin-shell 词表也会命中 | D2 §3.2 路径 A 否决；domain 只能作为**运行时不透明参数**流入 |
| **G-14 协议兼容** | `kore/AGENTS.md` G-14：`info.json` 必须声明 `requires_kore`，破坏性协议改动须 `kore` 主版本递增 + ADR；`pkg/pluginapi/rootaction.go:18-61` 的 `RootAction` 只有 `argv` / `file_write` / `file_delete` / `file_block_write` 四种声明，`ValidateRootAction`（`rootaction.go:214`）会拒绝未知字段；严格解码先例见 `internal/core/httpapi/handlers_rootaction.go:162` `DisallowUnknownFields` | 新增目录预置动作 = 新声明字段 + 新请求形状 + 内核执行器，必须改 `pkg/pluginapi`（D2 已锁定）+ site `info.json` + `requires_kore` 下界；D2 写域明确排除 `pkg/pluginapi` / site / backup（D2 报告 `:2`） | 属 D3/D4 + 新 ADR，D2 顺序与写域均不允许 |
| **零侵入（ADR-0023）** | `0023-zero-intrusion.md:87` §3.4 C：站点根默认 `<install>/sites/<domain>` = A 圈自管；`0023-zero-intrusion.md:104-116` §3.5 五项豁免「清单外一切写入 = 违规」；`rootpolicy.go:680-682` `shapeKorePath` 只认 `^/(?:etc|var/lib|var/log|run)/kore(...)$` | 顺手把 `shapeKorePath` 扩到 `<install>/sites` 会让插件对安装根内任意路径（`config/`、`data/ssl`）获得 `chmod`/`chown`，把 A 圈自管目录混进宿主受控闭集；属 ADR-0023 口径变更，不能由实现者顺手做 | 新动作必须独立形状、限定 `<install>/sites/<domain>`、`writes_host=false`、**不进 `changes.jsonl`**（ADR-0076 §4 F4） |
| **F6 跨用户写** | ADR-0076 `:63` §4 F6：拒绝 `0777` / group-writable docroot；父目录必须安装用户 `0755`、不可被 `kore-site` 或同组用户改写；`k2-contract.log:19-20` TEST-8 `OBSERVE group-writable parent hijackable: kore-site created child` | 把父目录交给 `kore-site` 或设 group-writable「让插件自己建 domain」直接违 F6，且实测可劫持 | D2 §3.2 路径 C 否决；只能由**内核（安装用户身份）**预置 domain 目录 |

### 1.2 D2 VM 实测原文（真实系统用户 / 权限，`k2-contract.log`）

~~~text
parent=755 kore:kore /tmp/k2-install/sites
TEST-1 kore-site mkdir under install-owned 0755 parent
REJECT mkdir: cannot create directory '/tmp/k2-install/sites/example.com': Permission denied
TEST-2 install user provisions domain dir for kore-site
docroot=755 kore-site:kore-site /tmp/k2-install/sites/example.com
index=644 kore-site:kore-site /tmp/k2-install/sites/example.com/index.html
TEST-3 kore-site writes inside own domain dir
ACCEPT kore-site write in own docroot
TEST-4 nginx-equivalent user reads 0644 file through 0755 dirs
read=hello
TEST-5 nginx-equivalent user cannot write docroot
REJECT touch: cannot touch '/tmp/k2-install/sites/example.com/nope.txt': Permission denied
TEST-6 kore-site cannot rename/delete parent sites dir
REJECT mv: cannot move '/tmp/k2-install/sites' to '/tmp/k2-install/sites-stolen': Permission denied
TEST-7 group-writable docroot rejected by contract check
ACCEPT mode=/tmp/k2-install/sites/example.com 755
REJECT group/other-writable /tmp/k2-install/sites/example.com mode=775
TEST-8 group-writable parent hijack observation (why F6 forbids)
OBSERVE group-writable parent hijackable: kore-site created child
~~~

判读（D2 报告 `:74-100` §3.4）：契约形状 **WORKS**（TEST-2/3/4/5）+ 父目录 0755 不可被插件改写（TEST-6）+ group-writable 既有拒绝依据又有真实劫持（TEST-7/8）；**但 `kore-site` 自己建不进 domain 目录（TEST-1）**。因此不是「改个默认值」或「调个 mode」能解决，必须有一个由内核 root 身份执行、domain 作为不透明参数的受控目录预置动作。

## 2. 多选一决策（含被否决项与依据）

### 方案 A（推荐）：新增强控目录预置 root-action（`file.mkdir` + `chown` 组合语义），纳入受控闭集

**核心**：内核在站点 create 时经**通用 root-action invoke** 调用一个 domain-agnostic 的目录预置动作；内核只从 `coreconfig.InstallRoot()`（D2 报告 `:23` `serve_runtime.go` 已解析同一 installDir）拼 `<install>/sites/<domain>`，**不维护业务域名词表**。

#### 2.1 动作形状

| 项 | 约束 |
| --- | --- |
| 声明位置 | `pkg/pluginapi/rootaction.go:18-61` `RootAction` 增加与 `FileWrite` / `FileDelete` / `FileBlockWrite` **互斥**的新指针字段（建议名 `DirProvision`，`json:"dir_provision,omitempty"`），复用 `ValidateRootAction`（`rootaction.go:214`）的 schema 校验与 confirm 令牌模型；**不开第二条提权端点**（ADR-0052 §3.2 A2 已否决） |
| 请求参数 | `args[0]` = 单层 domain 段（不透明数据），内核不解释、不缓存；domain 正则 `^[A-Za-z0-9._-]+$` 且**显式拒绝 `..` / `.` / 尾斜杠 / `/` / 控制字符**；最终 target 必须精确匹配 `^<install>/sites/<domain>$` |
| 目标路径 | 逐段 `Lstat` 收口：父 `<install>/sites` 必须存在、常规目录、安装用户属主 `0755`、无软链；建后 realpath 解析结果必须仍等于 `<install>/sites/<domain>`，否则 fail-closed（复用 D1 realpath 收口能力，ADR-0076 §3 P2） |
| mode | 目录仅 `0755`；**无 setuid / setgid / sticky**——沿用 `shapeOctalMode` 三位八进制纪律（`rootpolicy.go:673-678`，注释明说四位是「插件二进制变 root 后门」最短路径）；普通文件 `0644` 由 `kore-site` 在自己域内后续创建，不由本动作赋予 |
| owner | 固定 `kore-<plugin-id>`（即 `kore-site`），由内核从当前插件身份派生，**不接受插件传入 uid**；沿用 `shapeUserGroup` 语法约束（`rootpolicy.go:669-671`），但取值只能来自运行时插件身份 |
| 幂等 / 冲突 | 已存在且 owner+mode 一致 → ACCEPT no-op；已存在但 owner/mode 不符或含未知内容 → REJECT（绝不静默 `chown` 用户三个月的内容，ADR-0023 §3.4 被否决项同理） |
| 父目录 | `<install>/sites` 在安装时由安装用户预置 `0755`，**不由本动作创建、不交给 `kore-site`**（F6 / TEST-6/8） |

#### 2.2 属主契约

- 契约本体照 ADR-0076 §4 F1/F3 与 VM 实测：docroot `0755 kore-site:kore-site`、index `0644`；`kore-site` 可在自己域内写（TEST-3），nginx 等价用户可穿透 0755 读 0644（TEST-4 `read=hello`），nginx 等价用户不可写 docroot（TEST-5）；父目录插件不可改名/删除（TEST-6）。
- **不复用 plugin-data 的 `0700`**（`kore/internal/core/supervisor/start.go:146-174`）——那是插件私有数据隔离模型，套到 docroot 只会把「可服务」换成 403（ADR-0076 §3 路径选择 / §4 F3）。

#### 2.3 审计 / 回滚 / `changes.jsonl`

- **审计**：每次动作保留 root-action `begin` / `end` 两条（复用 `root.action` 审计字段与 `systemd-run --collect` 瞬时 unit，ADR-0018 / `internal/core/privilege/systemd.go:95-140`）；审计记 target / owner / mode / decision，**无正文可记**（mkdir 不含内容，与 ADR-0028 §4「存哈希不存全文」立意一致）；审计失败 fail-closed，不建目录。
- **`changes.jsonl` 不登记**：目标在安装目录内 = A 圈自管（ADR-0076 §4 F4 / ADR-0023 §3.4 C），不是 §3.5 #3 的宿主变更；`writes_host=false`，不新增安装外写入，§3.5 五项豁免不动。vhost 写 `/etc/nginx/conf.d` 仍按 #3 保留原有清单条目。
- **回滚**：`rm -rf <install>` 即删干净（用户规范）；本动作**不提供删除 domain 目录的反向原语**（删非空站根会误删用户数据，与 ADR-0023 §3.4「插件卸载不自动回滚用户内容」同理）。若蓝军要求显式单站回滚，须另开 ADR 增结构化 `purge_op` kind——本卡不预设。

#### 2.4 与 ADR-0028 / ADR-0052 受控写原语的关系

| 维度 | ADR-0028 `file.write` / ADR-0052 vhost 写 | 本方案 A（目录预置） |
| --- | --- | --- |
| 放置 | 策略/形状在 `pkg/pluginapi`，内核只通用调用（ADR-0052 §3.3「G-01 关键」） | **同一放置原则**：正则 / mode / owner 形状在 `pkg/pluginapi`，内核不写 site 业务词 |
| 通道 | 复用 root-action 的 schema 校验 / confirm / 审计 / 账本，一条提权面 | **同一通道**，不开独立端点；无 `content`，无 256 KiB 正文 |
| 安全闸 | 白名单前缀 / `Clean` / 逐级 `Lstat` / 软链拒 / 原子写 / 审计哈希 / fail-closed | 同一套形状纪律：精确 target 正则 / 逐段 `Lstat` / realpath 收口 / 三位 mode / 审计 fail-closed |
| 差异 | 宿主路径（`writes_host=true`、`root:root`、`changes.jsonl` #3、`purge_op`） | 安装内 A 圈（`writes_host=false`、owner=`kore-<id>`、**不进 `changes.jsonl`**、回滚靠 `rm -rf <install>`） |

一句话：A 是 ADR-0028/0052 **受控写原语家族的同层兄弟**（目录维度的受控预置），不是新的提权哲学，也不放宽既有 `chown`/`chmod` 闭集。

#### 2.5 G-14 `requires_kore` 抬版幅度

- 当前：内核 `Makefile:28` `VERSION ?= 0.1.18`（仓库最高 tag `v0.1.17`）；site `kore-plugin-site/info.json:4` `version=0.11.1`、`:107` `requires_kore=">=0.1.15 <0.2.0"`。
- **推荐幅度**：新原语是**加法**（不删字段、不改既有字段类型、旧 `info.json` 仍合法），按 G-14 不强制主版本递增；内核 `0.1.18 → 0.1.19`（首个含新原语版本），`pkg/pluginapi` 另打嵌套 module 新 tag（沿用 `pkg/pluginapi/v*` 序列）；site `requires_kore` 下界 `>=0.1.15` → **`>=0.1.19`，上界 `<0.2.0` 不变**；site 版本 `0.11.1 → 0.12.0`（默认路径变更按 minor，ADR-0076 §4 F7）。
- **为何下界必须抬**：旧内核的 `RootAction` 结构（`rootaction.go:18-61`）不认识新声明字段；严格解码先例见 `handlers_rootaction.go:162`，旧内核收到新字段可能 `E_INVALID`——这正是 G-14 要求 `requires_kore` 区间收窄的原因。
- **蓝军必查分支**：若蓝军判定新字段对 `info.json` 解码是破坏性变更（旧内核直接拒绝加载插件），则按 G-14 走内核**主版本递增 `0.2.0`** 并把 site 上界放宽到 `<0.3.0`；该分支由 lead 裁决，本卡不预断。

### 方案 B：保持 `/var/www` 默认 + 用户显式 `root` 逃生口（ADR-0076 §5 D 回退分支）

- **内容**：site 默认根继续 `/var/www/<domain>`（ADR-0069 accepted 原文），需要零侵入的用户自行显式传 `root`，并把「站点内容不在统一目录」登记为已知例外。
- **优点**：零跨仓改动、零协议变更、零新攻击面；今天是已验证可用状态（ADR-0069 §6）。
- **否决为推荐项的理由**：违反用户规范「删目录即删干净」与 ADR-0023 §3.4 C 的既定目标；ADR-0069 §3 被否方案 B 已否决「默认值必须可用」，只是把转嫁给用户的方式从「填 root 才能建站」变成「填 root 才算零侵入」。
- **保留地位**：作为 §4 复审条件触发时的**回退分支**，不是被永久废弃。

### 方案 C：其它路径（逐条论证可行性）

| # | 路径 | 可行性判定 | 依据 |
| --- | --- | --- | --- |
| C1 | 内核只预置父 `<install>/sites`（`0755` 安装用户），domain 子目录由 site 插件自建 | **不可行** | VM TEST-1 原文明证 `Permission denied`；`internal/core/filewrite` 只有受控单文件写（内部 `MkdirAll` 仅用于自身备份目录 `filewrite.go:500`），插件侧无 `mkdir` root-action；D2 §3.2 B |
| C2 | 把父 `<install>/sites` 交给 `kore-site` 或改 group-writable，让插件自建 | **不可行且有害** | F6 明令拒绝；TEST-8 实测 group-writable 父目录可劫持，同组用户可改名/删除整个 sites（TEST-6 对照）；D2 §3.2 C |
| C3 | 安装时由内核读取 site 配置**枚举 domain 列表**并预置 | **不可行** | G-01：domain 词表进内核；`thin-shell-check.sh` 词表会命中；`PLUGIN-PROTOCOL` 内核只认 6 特权能力 + `<plugin-id>:<action>`；D2 §3.2 A |
| C4 | 用 `setfacl` / ACL 给 `kore-site` 在父目录上建子目录权限 | **不可行且有害** | `setfacl` 不在 `rootpolicy.go` 受控命令闭集；语义等价于 group-writable，F6 / TEST-8 同样命中；新增宿主写须先改 ADR-0023 §3.5 |
| C5 | 用软链 / bind mount 把 `<install>/sites/<domain>` 指到 plugin-data 或别处 | **不可行且有害** | F2 符号链接逃逸：站点根一进安装目录，软链即可把 `config/`（admin 口令哈希）或 `data/`（state.db / token）经 HTTP 暴露；ADR-0076 §4 F2 / §9 #1 |
| C6 | **不新增动作**，把现有 `chmod`/`chown` root-action 的 `shapeKorePath` 顺手扩到 `<install>/sites` | **不可行且有害** | `rootpolicy.go:680-682` 的 `shapeKorePath` 是宿主 kore 自有目录闭集；扩到安装根等于让插件对 `config/`、`data/ssl` 等任意安装内路径 `chown`/`chmod`，混淆 A 圈与受控写闭集，属 ADR-0023 / ADR-0028 口径变更；且仍**没有 `mkdir` 动作**，解决不了 TEST-1 |
| C7 | 保持 plugin-data `0700`，让 nginx worker 以 `kore-site` 身份读各站 docroot | **不可行（代价过大）** | 需为每个 domain 派生 worker 身份，推翻 ADR-0018 / ADR-0023 §3.2 的 per-plugin uid 模型与 nginx 降权模型；跨面远超目录预置本身 |
| C8 | 取消 domain 子目录、全站共用一个 docroot 靠路径路由 | **不可行** | vhost `root` 是站点语义本身（ADR-0052 §3.3 `root` 参数形状）；共享根打破站点隔离与每站独立属主，且 backup `siteRootFromVHost` 无法逐站解析（ADR-0076 §4 F5） |

**结论**：C 类全部否决；A 是唯一同时满足用户规范、G-01、零侵入与 F6 的设计层方案。

## 3. 推荐方案与理由

### 3.1 四维评估

| 维度 | A（新受控目录预置） | B（保持 /var/www） | C1–C8 |
| --- | --- | --- | --- |
| **删目录即删干净** | ✔ 站点内容在安装内，`rm -rf <install>` 闭合 | ✘ `/var/www` 残留，须额外清理 | C5/C8 同样破坏隔离或引入逃逸 |
| **零侵入（ADR-0023）** | ✔ A 圈自管，§3.5 五项豁免不动，不进 `changes.jsonl` | ✘ 宿主路径残留（注册为已知例外） | C2/C4 新增宿主写攻击面 |
| **薄壳红线（G-01 / thin-shell）** | ✔ 形状在 `pkg/pluginapi`，内核只通用 invoke + 精确豁免（沿用 K1 先例 `thin-shell-check.sh:116-127`），domain 为不透明参数 | ✔ 不涉及 | C1/C3/C6 违 G-01 或扩闭集 |
| **跨仓代价** | ✘ 最高：`kore`（SDK + 内核）+ site + backup + 索引四仓、协议变更、`requires_kore` 抬版 | ✔ 零 | C1/C2 表面低但**不可行**，无代价可比 |

**推荐 A**：用户规范是最高约束，A 是唯一在不放宽薄壳红线、不新增零侵入豁免、不违 F6 的前提下兑现「站点内容进统一目录」的路径；跨仓代价是**显性、可审计、一次性**的（G-15 变更集），而 B / C 的代价是**长期违反产品承诺或留下安全暗门**。代价高不是否决理由，G-22 要求的是先穷尽设计层——四种 D2 内路径已穷尽并实测否决。

### 3.2 实施任务图（本卡不执行，供 lead 裁决后拆卡）

~~~text
R1 SDK / 策略（kore/pkg/pluginapi）        ← 前置：lead 裁决本 ADR accepted
   R1-a RootAction 增 DirProvision 声明（与 argv/file_write/file_delete/block_write 互斥）
   R1-b ValidateRootAction 分支 + target 正则 / mode 三位八进制 / owner 派生契约
   R1-c realpath + Lstat 收口策略（复用 D1 能力）；发 pkg/pluginapi 新 tag
         ↓（SDK 发版）
R2 内核装配（kore/cmd/kored + internal/core）
   R2-a 从 InstallRoot 拼 <install>/sites/<domain>，经通用 invoke 调用，不缓存域名表
   R2-b root-action begin/end 审计；writes_host=false，不进 changes.jsonl
   R2-c thin-shell-check 精确豁免（同 K1 先例：只对装配层精确 token 中性化，红线 1/2 不动）
         ↓（内核发版 v0.1.19）
R3 site 插件（kore-plugin-site）
   R3-a info.json 声明新动作 + requires_kore >=0.1.19 + version 0.12.0（minor）
   R3-b defaultRoot 动态化（ADR-0076 P3/P4：KORE_INSTALL_DIR 注入取 <install>/sites/<domain>，否则回退 /var/www）
   R3-c dist 两打 + sha 同步 + 文档（README / CHANGELOG / DESIGN-CLEAN-SITE）
         ↓
R4 backup 插件（kore-plugin-backup）      ← 可与 R3 并行
   R4-a 允许根加 <install>/sites + 文案（ADR-0076 F5：config.go:112 / 447-448、validate.go:112/157）
         ↓
R5 测试 + 独立蓝军（verifier / red-team，G-09 不复用实现者）
   R5-a 正例：安装内 root 过 v2 策略 + kore-site 建站 + nginx 真机 curl 读权限（F3）
   R5-b 反例：.. / 软链到 config、data / sites-evil 兄弟目录 / group-writable / 四位 mode / 非 kore-site owner / 已存在内容冲突
   R5-c 存量 site 升级路径（requires_kore 抬版）+ zero-intrusion-check 新断言（D5）
         ↓（蓝军反例全过）
R6 文档 / 收口（G-06 / G-23）
   R6-a PLUGIN-PROTOCOL §3.1.3 新声明字段；DESIGN-CLEAN-SITE 默认根
   R6-b .agents/LOG/DECISIONS.md 记本 ADR 与被否项；Gitea 发布说明 / 升级注意事项
   R6-c lead 裁决后把本 ADR 状态 proposed → accepted（本卡不改）
~~~

**顺序硬约束**：R1 → R2 → R3/R4 → R5 → R6；**R5 蓝军反例未全过、R2 内核未发版前，site 默认根不得切换**（否则重演 ADR-0069 F4「产品默认 100% 失败」）。

### 3.3 四仓 commit / tag 顺序（G-15 变更集）

变更集 id 建议 `site-root-k2-controlled-dir`，由 R6 在 `.agents/BOARD.md`「变更集登记区」登记（本卡不改 BOARD）：

| 序 | 仓 | 提交内容 | tag |
| --- | --- | --- | --- |
| 1 | `kore`（SDK） | `pkg/pluginapi` `RootAction` / `ValidateRootAction` / 形状 | `pkg/pluginapi/v*`（按现有嵌套 module 序列顺延） |
| 2 | `kore`（内核） | `cmd/kored` + `internal/core` 通用装配 + 审计 + thin-shell 豁免 | `v0.1.19`（当前 `Makefile:28` `VERSION=0.1.18`；实际以实现卡发版序列为准） |
| 3 | `kore-plugin-site` | `info.json` 新动作 + `requires_kore>=0.1.19` + `defaultRoot` 动态化 + `0.12.0` | `v0.12.0` |
| 4 | `kore-plugin-backup` | 允许根 + 文案 | `v0.7.1`（按语义化判定，本卡不预断） |
| 5 | `kore-plugins`（索引） | site 新版本 / sha / presets 同步 | 索引仓 tag（**永远最后**，`WORKFLOW.md:169`） |

- 同仓 checkpoint 提交按 `AGENTS.md` §3：精确 `git add <file>`、`git commit -m "..." -- <精确路径>` 一步到位、`[agent:<name>]` 前缀。
- 推送顺序：`origin`（Gitea，权威源）先，`github` / `gitee` 镜像后（ADR-0024）。
- **本卡不提交、不 push、不打 tag、不改 BOARD**；以上仅为裁决后的执行顺序草案。

## 4. 复审条件（触发即回退 B 或重审）

1. **真 nginx E2E 否证属主契约**：真 nginx + `curl` 证明 `0755/0644` + `kore-site` 属主下 worker 仍无法读取，且唯一解法是放宽跨用户写 → **转 §2 方案 B**（对应 ADR-0076 §9 #2）。
2. **蓝军证明攻击面扩大**：反例绕过 target 正则（`..` / 软链 / 兄弟目录 / 尾斜杠）、可 `chown`/`chmod` 到 `<install>/config` 或 `data`、可建 setuid 位、或可经新动作让同组用户劫持 domain 目录 → **重审形状；不可缓释则转 B**。
3. **backup 白名单无法安全包含安装根**（把整个 `<install>` 纳入会导致 `state.db` 外泄，ADR-0076 §9 #3）→ 重审 F5，需更窄白名单或转 B。
4. **`requires_kore` 抬版造成存量 site 升级不可解**（ADR-0076 §9 #4）→ 改「新安装用新默认、升级保持旧默认」，不硬切。
5. **用户规范变化**（允许站点内容留在宿主，ADR-0076 §9 #5）→ 本 ADR 自动失效，回 ADR-0069 现状。
6. **G-22 设计层出现更低成本方案**（无需协议变更即可让内核预置 domain）→ 重开本 ADR，优先低成本路径。

## 5. 与 ADR-0076 等现有 ADR 的关系

| 关系 | 对象 | 说明 |
| --- | --- | --- |
| **复审产物（本卡来源）** | ADR-0076 §9 | D2 报告 `site-root-d2-round23.md:49-72` §3 经 G-22 判定 K2 在 D2 写域不可落地，触发 §9 复审；本卡是复审产物，状态 `proposed`，不预断 lead 裁决 |
| **目标承载（获裁决后）** | ADR-0076 D2 K2 | 若本 ADR accepted，K2 的「目录预置 + 属主契约 + 审计/回滚 + 协议抬版」目标由本 ADR 承载；ADR-0076 accepted 原文**不回写**，由实现卡与索引交叉引用 |
| **accepted 原文不动** | ADR-0069 | 其 §5 R1 的策略放行已由 D1 + D2 K1 完成；但 site 默认根切换仍须本 ADR accepted + R1–R6 全绿才触发；ADR-0069 §2/§5 原文一字不改 |
| **兑现（非改写）** | ADR-0023 §3.4 C / §3.5 | 站点根 `<install>/sites/<domain>` 是 C 的目标落地；安装内属 A 圈，**不新增 §3.5 豁免项**、不新增安装外写入 |
| **被否方案留痕（G-23）** | `.agents/LOG/DECISIONS.md` | 本卡 §2 的 A/B/C 多选一与依据，由 R6 记入台账；本卡不改 LOG |
| **不改动** | ADR-0028 / 0052 / 0053 / 0018 / 0022 | 本方案复用其受控写原语与审计模型，**不修改这些 ADR 原文**，也不放宽 `chown`/`chmod` 既有闭集 |

## 6. 证据索引与未验证项

### 6.1 证据索引

- 本 ADR：`kore/docs/DECISIONS/0079-site-root-controlled-dir-action.md`。
- 评审报告：`kore/.agents/verify/site-root-k2-adr-round23.md`。
- D2 判定与实测：`kore/.agents/verify/site-root-d2-round23.md` §3（`:49-72`）/ §3.4（`:74-100`）；`kore/.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k2-contract.log`（`:2-20`）。
- 源码：`kore/pkg/pluginapi/rootpolicy.go:251-259,669-682`；`kore/pkg/pluginapi/rootaction.go:18-61,214`；`kore/internal/core/httpapi/handlers_rootaction.go:162`；`kore/internal/core/filewrite/filewrite.go:500`；`kore/scripts/thin-shell-check.sh:112-127`；`kore/Makefile:28`；`kore-plugin-site/info.json:4,13-75,107`；`kore-plugin-site/sites.go:190-191`。
- ADR：`0076`（`:42-50,54-64,66-75,101-136`）、`0069`（`:29-36,57-62`）、`0023`（`:83-116`）、`0028`（`:32-110`）、`0052`（`:82-111`）。

### 6.2 未验证项（本卡为文档评审，一律未跑、不宣称通过）

- 未跑 `gofmt` / `go vet` / `go test` / `-race` / `make check`；未起 VM；未做真 nginx + `curl` E2E（F3）。
- `k2-contract.log` TEST-2–8 是**契约形状验证**（真实系统用户 + 权限），**不是任何 K2 生产代码路径的测试**（D2 刻意未写 K2 生产代码）。
- 新原语的攻击面**未做蓝军反例**（§4 #2 尚未被证伪或被确认）；`disable_symlinks on` 在 vhost 渲染中的落位（D1 只验 SDK）未验证。
- backup 允许根（F5）与 `requires_kore` 抬版后的存量升级路径（ADR-0076 §9 #3/#4）未验证。
- TOCTOU（D1 SDK 校验先于原子写）与 macOS 祖先软链 fail-closed 代价未验证。
- 状态门禁命令由 R1–R6 实现卡按 G-07 贴「命令 + 退出码 + 关键输出」，本卡不代跑。
