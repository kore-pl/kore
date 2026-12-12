> 状态: accepted（条件性，2026-12-12 lead 裁决）· 归属: architect（site-root-unified-dir-review / round23）· 更新: 2026-12-12 · 里程碑: M5
> ADR 状态: **accepted（条件性）**（2026-12-12 lead 裁决：D1 SDK 技术门禁经独立蓝军复验解除，放行 D2；**K2 属主契约落地前 site 默认根继续 /var/www/**，不替代 ADR-0069 accepted 原文）· 日期: 2026-12-12 · 决策者: lead 裁决 + 蓝军反例通过（site-root-d1-fix-redteam-round23.md / spec 0011）· 关联: [ADR-0069](./0069-site-default-root-var-www.md) §5 R1、[ADR-0023](./0023-zero-intrusion.md) §3.4 C / §3.5、[ADR-0068](./0068-nginx-waf-v2-p1-rules.md) §3.2、[ADR-0052](./0052-nginx-vhost-controlled-write.md) §3.3、[ADR-0018](./0018-privilege-model.md)、[V1-GOALS](../V1-GOALS.md) G-06 / G-14 / G-22
> 纪律: 本卡只写本 ADR 与一份评审报告；不改任何现有 ADR（尤其 ADR-0069 accepted 原文）、不改源码 / 策略 / 索引 / 门禁脚本、不碰运行态、不提交、不 push；未获裁决前不得据此改默认值。`file:line` 相对 `kore` 仓根，插件仓路径显式带仓名。

# ADR-0076（草案）：站点根进统一目录——ADR-0069 §5 R1 复审与条件性采纳

## 0. 结论

**proposed，建议「条件性采纳」：方向采纳，当前不放行。**

- 用户规范「kore 所有内容（配置 / state / 站点等）必须在一个统一目录，删掉该目录即删干净」与 [ADR-0023](./0023-zero-intrusion.md) §3.4 C 的既定目标一致；站点根进 `<install>/sites/<domain>` 是**兑现**该目标，不是新需求，因此不建议判「不应采纳」。
- 但 ADR-0069 §5 R1 的**三个子项一个都未闭环**（策略未放行、安全评审此前未成文、新 ADR 此前不存在），本页本身只是草案，**不构成放行**。在策略与安全前置全部落地并经 lead + 蓝军复核前，site 默认根必须继续维持 `/var/www/<domain>`。
- 因此本 ADR 的裁决语义是：**批准推进实施前置**（策略注入 + 属主/权限契约 + 符号链接收口 + 备份白名单），**不批准立即改 site 默认值**。任一前置做不到（尤其符号链接无法在受控写内收口、或 nginx 读权限只能靠放开跨用户写换取），则回退到「保持现状 + 固化 ADR-0069」分支（§5 D）。

## 1. 背景与问题

1. 用户规范统一目录；但现状站点内容落 `/var/www/<domain>`，`rm -rf <install>` 删不到它（[ADR-0069](./0069-site-default-root-var-www.md) §1.2 F3、[portable-unified-dir-isolated-round23.md](../../.agents/verify/portable-unified-dir-isolated-round23.md) §4 / §6）。
2. [ADR-0023](./0023-zero-intrusion.md) §3.4 C 原文（`docs/DECISIONS/0023-zero-intrusion.md:87`）要求「站点根默认 `<install>/sites/<domain>`…能用自管目录表达的一律不写宿主路径」；该目标与 ADR-0069 已 accepted 的默认值互斥，ADR-0069 §1.2 已明文承认冲突并把重开入口收在 §5 R1。
3. 2026-12-01 真机证伪记录：site 0.10.0 零侵入默认根 `<plugin-data>/site/sites/defaultroot.test` 被内核 v2 受控写拒绝（HTTP 400 E_INVALID，允许前缀仅 `/var/www/`）；用内核 HEAD 复跑同构片段同样 REJECT（ADR-0069 §1.1 F4/F5、§6.1）。所以「改个默认值」不是可行路径。

## 2. ADR-0069 §5 R1 逐条核对

R1 原文：「内核给出受控放行的新策略/版本（例如在 `SiteRootPrefixes` 中限定加入 `<install>/data/plugin-data/site/sites/`，或新增独立 v3 策略），且完成安全评审（属主/权限/符号链接/暴露面/清单外写入口径）并新开 ADR。」

| 子项 | 要求 | 当前事实（file:line） | 判定 |
| --- | --- | --- | --- |
| R1-a 策略放行 | 受控放行新策略 / 版本 | `kore/pkg/pluginapi/nginxconf.go:61-67` `DefaultNginxPolicy().SiteRootPrefixes = []string{"/var/www/"}`；`:616-623` `checkSiteRoot` → `:635-657` `checkPathInPrefixes` 只认该前缀；无 v3 策略；ADR-0069 §6.1 复跑 `root=/tmp/plugin-data/site/sites/x.test -> REJECT` | **未满足** |
| R1-b 安全评审 | 属主 / 权限 / 符号链接 / 暴露面 / 清单外写入口径全部评审完成 | 本报告 §4 与本草案 §4 首次成文，尚未经 lead / 蓝军接受；红队反例未跑 | **草案已产出，未完成** |
| R1-c 新 ADR | 新开 ADR | 本文件 0076，状态 `proposed` | **形式满足，裁决未满足** |

**结论：R1 未闭环，不放行。** 安全评审的「完成」以 lead 裁决 + 蓝军反例通过为准，不以 architect 单方成文为准。

### 2.1 为何 ADR-0069 当初否决

| 依据 | 原文要点 |
| --- | --- |
| v2 策略只放行 `/var/www/` | ADR-0069 §1.1 F3（`nginxconf.go:61-63`、`:621`），F4 真机 400，F5 内核复跑 REJECT |
| WAF P1 E2E 真实拒绝 | `.agents/verify/waf-l7-p1-e2e.md` §8 P1-1（真 nginx + 真 kored 0.1.15） |
| 放宽必须独立论证 | ADR-0069 §3 被否方案 A：allowlist 是 ADR-0052/0068 承重安全门；放宽须重新论证 worker 读权限与属主、符号链接/挂载绕过、备份与配置是否一并暴露、前缀边界（如 `<install>/data/plugin-data/site-evil/`）、清单外写入口径；「需要独立 ADR + 安全评审 + 红队反例」 |
| 同类驳回先例 | ADR-0068 §7#2 / §13.5#3；ADR-0069 §3 E 把 v3 列为 R1 条件而非本卡落地 |

## 3. 放行 `<install>/sites/<domain>` 必须改的策略与代码

| # | 落点 | 必改内容 | 约束 |
| --- | --- | --- | --- |
| P1 | `kore/pkg/pluginapi/nginxconf.go:61-67` `DefaultNginxPolicy.SiteRootPrefixes` | 让 `SiteRootPrefixes` 可**运行时注入** `<install>/sites/`（与 `CertPrefixes` / `AuthFilePrefixes` 同一注入模式）；`DefaultNginxPolicy()` 默认**保留** `{/var/www/}` | `<install>` 编译期不可知，不能硬编码进 SDK 默认值；保留 /var/www 默认即不触发 ADR-0069 §5 R2，既有站点不迁移 |
| P2 | `kore/pkg/pluginapi/nginxconf.go:616-623` `checkSiteRoot`、`:625-632` `checkAlias`、`:635-657` `checkPathInPrefixes` | 在词法前缀校验（`$` / 绝对 / `path.Clean` / 前缀 + `len(value)>len(prefix)`）之外，增加 **realpath / 逐段符号链接收口**：解析后仍须落在 `<install>/sites/` 内 | `alias` 与 `root` 同一套约束；不能只校验字符串就让挂载/软链把服务面指到 `config/` `data/` |
| P3 | `kore-plugin-site/sites.go:190-191` `defaultRoot = "/var/www/%s"` | 默认模板动态化：注入 `KORE_INSTALL_DIR` 时取 `<install>/sites/<domain>`，未注入时回退 `/var/www/<domain>` | 回退分支保证脱离内核单跑仍可用；显式 `root` 永远优先（ADR-0069 §2 #2 保留） |
| P4 | `kore-plugin-site/roots.go:41-55` `defaultSiteRoot` / `defaultSiteRootBase`、`:63-79` `siteRootOutsideInstall` / `outsideInstallHint` | 默认落点改为安装根内；`KORE_PLUGIN_DATA` 提示与「当前只允许 /var/www/」文案同步改写；默认站点不再触发 outside-install hint | 只改默认与提示，不动 `apply.go` 的显式 `root` 优先级 |
| P5 | `kore-plugin-site/apply.go:95-106` | `Root` / `DefaultRoot` 回报语义保持，值随新默认变化；前端 `site.list.default_root_base` 与后端同源 | 不改协议字段形状（G-14） |

**路径选择说明**：采纳 `<install>/sites/<domain>`（ADR-0023 §3.4 C 字面）而**不**采用 ADR-0069 §5 R1 举例的 `<install>/data/plugin-data/site/sites/`。原因见 §4 F1：plugin-data 根是 `0700`（`kore/internal/core/supervisor/start.go:151-174`），nginx worker 无法穿越；把 docroot 塞进插件私有数据根只会把「可服务」换成「403」，除非放宽 0700——那又破坏插件间隔离。两个路径若日后要互换，必须另开 ADR，不得静默漂移。

## 4. 安全评审

| # | 暴露面 | 证据 / 现状 | 风险 | 可缓释措施 |
| --- | --- | --- | --- | --- |
| F1 | **属主可写性** | `kore/internal/core/supervisor/start.go:146-174` 注释与实现：插件数据根 `0700` 且 `acct.UID>0` 时整棵 `chown` 给 `kore-<id>`；`KORE_INSTALL_DIR` 在 `:194-195` 注入；隔离实测 `<install>` 为 `drwxrwxr-x pt:pt`（portable 报告 §2.4） | 降权的 `kore-site` **今天写不进** `<install>/sites`（父目录属主是安装用户）；若图省事把父目录改成 group/other 可写即引入跨用户写 | 内核**预置** `<install>/sites/<domain>`：`chown kore-site:kore-site`、目录 `0755`、文件 `0644`；父 `<install>/sites` 保持安装用户 `0755`、不可被 `kore-site` 写；建目录属 A 圈安装内写入，不进 `changes.jsonl`，但 root 动作保留 begin/end 审计 |
| F2 | **符号链接逃逸** | `checkPathInPrefixes` 只做词法校验（`nginxconf.go:635-657`：`$` / 绝对 / `Clean` / 前缀），**不解析符号链接**；`<install>/sites/x` 若为指向 `<install>/config`（admin 口令哈希）或 `<install>/data`（state.db / 插件 token）的软链，字符串照过 | 站点根一进安装目录，软链即可把 `config/` `data/` 经 HTTP 暴露——这是**新增**暴露面，`/var/www` 时代不存在 | P2 的 realpath 收口 + vhost 加 `disable_symlinks on`（须先确认该指令在受控指令白名单内，否则一并补策略）；拒绝任何指向 `<install>/sites` 外的解析结果；`alias` 同约束 |
| F3 | **nginx 读权限** | 插件数据根 `0700` 模型（F1）与 docroot 需求相反；nginx worker 通常非 `kore-site` | 照搬 0700 → 站点 403；为让它可读而 `chmod o+rx` 插件数据根 → 插件间互读（违反 ADR-0018） | docroot 独立契约 `0755/0644`，**不复用** plugin-data 的 0700；须真 nginx + `curl` E2E 证明可读，不以 `nginx -t` 代替（ADR-0052 §3.3） |
| F4 | **changes.jsonl 口径** | ADR-0023 §3.4 B/C：宿主变更（nginx vhost → `/etc/nginx/conf.d`）走 `#3` 清单；安装内自管目录属 A 圈 | 新 docroot 若被误登记为宿主变更，卸载会提示删除用户三个月的内容；若不登记又忘掉 vhost 那条，清单失真 | docroot 在安装内 = A 圈，**不新增**清单条目；vhost 写 `/etc/nginx/conf.d` 仍按 `#3` 保留原有条目；ADR-0023 §3.5 不新增项 |
| F5 | **备份 / 证书是否随之收口** | `kore-plugin-backup/config.go:112` `configDefaultAllowRoots = []string{"/var/www", "/etc/kore"}`；`:447-448` 文案；`internal/backupop/validate.go:112,157` 明确拒绝白名单外路径；`:240-241` `siteRootFromVHost` 从 vhost 解析 root 再入计划（`:457-459`）。ssl 已合规：`kore-plugin-ssl/internal/certs/paths.go:13-25` 默认 `<KORE_INSTALL_DIR>/data/ssl` | 站点根改到 `<install>/sites` 后，backup 解析出的 `SiteRoot` 会被自己的白名单拒绝 → 建站能成、备份静默失败 | 实现卡把 `<install>/sites`（运行时注入的安装根）加入 backup 允许根，并同步 Help/Placeholder 文案与 validate 提示；ssl 无需改；须补「建站后备份该站」E2E |
| F6 | **跨用户写** | `<install>` 实测 `drwxrwxr-x`（组可写）；`<install>/sites` 若仅 `0755` 且父目录组可写，同组用户仍可**重命名/删除 `sites` 目录本身** | 本地同组用户可劫持或清空整站根；其它 `kore-<id>` 插件也可借组权限干扰 | 生产口径建议 `<install>` `0755`；至少对 `<install>/sites` 的父目录收紧并声明「安装目录属本地可信用户」边界；`kore-site` 只拥有单个 domain 子目录，不拥有 `sites` 父目录；拒绝任何 `0777` / group-writable docroot |
| F7 | **协议 / 门禁副作用** | G-14（`docs/V1-GOALS.md:47-51` 兼容、`kore/AGENTS.md` G-14）：破坏性协议改动须主版本递增 + ADR；G-22（优化层级）：设计层未穷尽不得代码调参；G-06（文档同步） | 只 bump site 版本而不动 `requires_kore`，旧内核会拒绝新默认；把策略放宽当「改个常量」属代码层投机 | 走 P1/P2 设计层方案；site 版本 bump（默认路径变更按 minor）+ `requires_kore` 抬到注入策略的最低内核版本；`PLUGIN-PROTOCOL` §3.1.3 与 `DESIGN-CLEAN-SITE.md` 由实现卡同步（本卡不改） |

## 5. 被否决选项与依据

| # | 选项 | 否决 / 保留理由 |
| --- | --- | --- |
| A | **立即改 `defaultRoot` 为 `<install>/sites/<domain>` 并放行** | R1 未闭环；v2 策略必拒（ADR-0069 §6.1 原文），会把 F4 的「产品默认 100% 失败」重演一遍 |
| B | **维持现状、文档要求显式 `root`** | 违反用户统一目录规范与 ADR-0023 §3.4 C；ADR-0069 §3 被否方案 B 已否决（默认值必须可用） |
| C | **放宽 `SiteRootPrefixes` 为任意安装内路径 / 通用前缀** | 词法前缀会连带接受 `<install>/config` `<install>/data` 与 `site-evil` 类兄弟目录；ADR-0052/0068 承重安全门，须逐条论证 + 红队，不能顺手放宽 |
| D | **保持现状并固化 ADR-0069（回退分支）** | 仅在 §4 任一前置不可达时启用：写明符号链接/属主/权限矛盾无法在受控写内收口，维持 `/var/www` 默认，把「站点内容不在统一目录」登记为已知例外并给用户显式 `root` 逃生口，避免为达标制造更坏的安全面 |
| E | **新增 `nginx.vhost.v3` 策略** | 本轮不采用：P1/P2 在 v2 语义内注入前缀 + realpath 即可覆盖，v3 带来跨仓协议与发版成本；若蓝军证明 v2 无法承载 realpath 收口，按 ADR-0069 §3 E 另开（属 §9 复审条件） |
| F | **把 docroot 放 `<install>/data/plugin-data/site/sites/`（R1 举例）** | 见 §3 路径选择：`0700` 属主模型与 nginx 读权限冲突，除非放宽插件隔离（F1/F3） |

## 6. 采纳方案（proposed）

条件性采纳方向：**目标路径 `<install>/sites/<domain>`； nginx vhost 仍写 `/etc/nginx/conf.d`（ADR-0023 §3.4 B 的 C 圈宿主变更，清单登记）。** 采纳的前提是 §3 P1–P5 + §4 F1–F7 全部落地并过蓝军反例；在此之前不改 site 默认值。

明确不承诺：既有 `/var/www` 站点**不迁移**（ADR-0069 §2 #2 / #4 保留）；`kore-<id>` 用户与 systemd unit 仍属 ADR-0023 §3.5 豁免，不因本 ADR 变化；站点 vhost 文件不在安装目录内，因此「全部文件在一个目录」的规范边界是**站点内容 / 状态 / 配置**，宿主集成仍按 §3.4 B 留账可回滚。

## 7. 后果

**正面**：站点内容与内核 state / config / ssl / backup 同落安装根，`rm -rf <install>` 语义闭合（ADR-0023 §3.4 C 兑现）；不再依赖宿主 `/var/www` 写权限（ADR-0069 §5 R4 场景受益）。

**负面 / 代价**：一次跨仓协议与安全边界改动（SDK 策略 + 内核装配 + 三仓插件 + 测试）；安装根必须收紧属主/权限，本地组用户信任边界变窄；backup 允许根与文案必须同步，否则静默失效。

**风险**：符号链接 realpath 收口若在受控写外做，存在 TOCTOU；`disable_symlinks` 须确认在受控指令白名单内；`requires_kore` 抬版会影响存量 site 升级路径——三者都是蓝军必查项。

## 8. 与 ADR-0023 §3.4 C / ADR-0069 的关系（覆盖 vs 修订）

| 关系 | 对象 | 说明 |
| --- | --- | --- |
| **重申 / 兑现（非改写）** | ADR-0023 §3.4 C（`0023-zero-intrusion.md:87`） | 本 ADR 把 C 的「站点根默认 `<install>/sites/<domain>`」从目标变为可执行路径；§3.4 B/C 组合、§3.5 豁免清单**一字不改**（不新增安装外写入）。注意 C 在 §3.4，不在 §5（§5 是「被否决方案汇总」） |
| **条件性修订（获裁决后生效）** | ADR-0069 §2 #1 与 §1.2 #3 | #1「默认根 = `/var/www/<domain>`（唯一默认）」由本 ADR 替换；§1.2 #3 把站点根归类为 C 圈「用户授权变更」的论断，改为「站点内容 = A 圈自管、vhost 仍 = C 圈」。**ADR-0069 accepted 原文不动**，以本 ADR 裁决结果为准，实现卡做全链同步 |
| **保留（不修订）** | ADR-0069 §2 #2 / #3 / #4 / #6 | 显式 `root` 永远优先、`KORE_PLUGIN_DATA` 降级提示、既有站点不迁移、协议零变更（前者在本路径下仍成立） |
| **写域约束，非永久冻结** | ADR-0069 §2 #5「内核策略一行不改」 | 该条是 task-64 的写域声明，不是对内核策略的永久禁令；§5 R1 已预置策略变化入口。本 ADR 若被接受，由**新实现卡**改策略，不回写 ADR-0069 原文，不构成矛盾 ADR |
| **不触发** | ADR-0069 §5 R2 | `/var/www/` 仍合法（未注入 `KORE_INSTALL_DIR` 时的回退默认），site 合法默认集合是扩大而非替换 |

## 9. 复审条件（任一触发即重审）

1. 蓝军证明 `checkPathInPrefixes` + realpath 无法在 v2 受控写内阻止软链逃逸 → 重审 P2 / 转 E（v3）。
2. 真 nginx E2E 证明 `0755/0644` 属主契约下 worker 仍无法读取，且唯一解法是放宽跨用户写 → 转 §5 D 回退分支。
3. backup 允许根无法安全包含安装根（例如把整个 `<install>` 纳入白名单导致 state.db 可被备份外泄）→ 重审 F5，需更窄的白名单形状。
4. `requires_kore` 抬版造成存量 site 升级不可解 → 重审 §7 代价，可能改为「新安装用新默认、升级保持旧默认」。
5. 用户规范变化（允许站点内容留在宿主）→ 本 ADR 自动失效，回到 ADR-0069 现状。

## 10. 实施任务图前置（代码 / 策略 / 测试 / 文档）

```text
D1 策略与 SDK（kore/pkg/pluginapi）            ← 前置：lead 裁决本 ADR
  P1 SiteRootPrefixes 运行时注入（默认仍 /var/www/）
  P2 root/alias realpath 收口 + disable_symlinks 白名单核对
        ↓（D1 发版）
D2 内核装配与属主（kore/cmd/kored、internal/core/supervisor）
  K1 注入 <install>/sites/ 前缀（仅 KORE_INSTALL_DIR 存在时）
  K2 预置 <domain> 目录属主 kore-site / 0755，父目录 0755 不可被插件写
        ↓（D2 发版 + requires_kore 抬版）
D3 site 插件（kore-plugin-site）
  S1 defaultRoot 动态化 + notice / hint 文案（sites.go / roots.go / apply.go）
  S2 版本 bump（minor）+ requires_kore + dist 重打 + sha 同步
        ↓
D4 配套插件    B1 backup 允许根加 <install>/sites + 文案（config.go:112,447-448 / validate.go:112,157）
        ↓
D5 测试        T1 正例（安装内 root 过 v2）/ 反例（软链到 config、data、兄弟目录被拒）
               T2 真 nginx curl 读权限 / 显式 root 优先 / 既有站点不迁移
               T3 zero-intrusion-check 增「新站点内容在安装根内、无 /var/www 新增」断言
        ↓
D6 文档（G-06）DOC1 PLUGIN-PROTOCOL §3.1.3 注入口径
               DOC2 docs/DESIGN-CLEAN-SITE.md 默认根同步
               DOC3 .agents/LOG/DECISIONS.md 记本 ADR 与被否项（G-23）
               DOC4 Gitea 发布说明 / 升级注意事项
```

**顺序硬约束**：D1 → D2 → D3 → D4 → D5 → D6；D1 未落地前 D3 不得改默认值（否则重演 ADR-0069 F4）。本卡只到 D0（评审与草案），D1–D6 全部未执行。

## 11. 验证记录（只读）

本卡为文档评审，不改代码、不跑构建/测试/真机；只读核对见 [`.agents/verify/site-root-adr-review-round23.md`](../../.agents/verify/site-root-adr-review-round23.md)。状态门禁命令由后续实现卡按 G-07 贴「命令 + 退出码 + 关键输出」，本卡不代跑、不宣称通过。
