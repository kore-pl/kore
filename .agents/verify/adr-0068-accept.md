# ADR-0068 WAF P1 方案 A 裁决落账验收（task-45 / lead 裁决 2026-11-30）

> owner：`adr-0068`（scribe/architect）· 时间：2026-11-30 20:45–21:10 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；写域仅 §2 列出的 5 个文件。
> 依据：[ADR-0068](../../docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md) §0–§12（设计原文）与 §13（本次追加裁决）；`AGENTS.md` G-06 / G-23；[`.agents/LOG/README.md`](../LOG/README.md) §5.1（裁决台账格式）。
> 边界：**只改文档**；不改代码 / 类目表 / site / waf / 门禁脚本 / 运行态；不 push、不 amend、不 `git add .`。

## 0. 结论

| 项 | 结果 |
| --- | --- |
| ADR-0068 状态 | `proposed` → **`accepted`**（文首元信息更新 + 文末追加「lead 裁决（2026-11-30）」；§0–§12 设计正文保留） |
| 裁决 | **接受方案 A**：`nginx.waf.v2`（http 声明面受限 `map`）+ `nginx.waf.server.v1`（server 执行面 `valid_referers` + `if/return`）+ `nginx.vhost.v2`（`v1` + 唯一固定 include） |
| site 契约 | 每个 `server {}` 固定 include，位置在 `listen`/`server_name`/TLS 之后、`root` 之前、**早于任何 `return`/`rewrite`**；site 升级**重渲染全部 vhost**，失败回退到 `nginx.conf.d` + `nginx.vhost.v1` |
| 实施顺序 | **P1-K1/K2 → P1-S1 → P1-W1 → P1-V1**（硬约束） |
| 门禁 | `bash scripts/docs-check.sh` **exit 0**；`bash scripts/copy-consistency-check.sh` **exit 0** |
| 提交 | 主提交 `b1faa9698fbbb8f37bd8c4b29d7141ac904164c0`；sha 回填与台账复审条件补充提交见 §5（追加提交、不 amend） |

## 1. 裁决摘要

### 1.1 接受面与生效前提

- 接受 **A**：三个新类目（`nginx.waf.p1.d` / `nginx.waf.server.d` / `nginx.site.v2.conf.d`）与三个策略（`nginx.waf.v2` / `nginx.waf.server.v1` / `nginx.vhost.v2`）同批落地；已 accepted 的 `nginx.waf.v1` / `nginx.vhost.v1` 一行不改。
- 固定 include：`include /etc/nginx/conf.d/kore-waf-*.inc;`，每 vhost 恰好一次、无变量/引号/其它路径；**必须早于该 server 内任何 `return`/`rewrite`**，否则跳转 server 不执行 WAF。
- site 升级：`0.9.0 → 0.10.0`，切 `nginx.site.v2.conf.d` / `nginx.vhost.v2` 后**必须重渲染全部已管理 vhost**；只渲染一部分会留下覆盖缺口，由 P1-W1 的 `nginx -T` 覆盖度门拦截。
- 失败回退：升级/重渲染任一步失败 → 回退到 `nginx.conf.d` / `nginx.vhost.v1` 与旧内容，`nginx -t` 通过才 reload；不保留半升级态，P1 不生效。
- 实施顺序：**K1/K2（内核）→ S1（site）→ W1（waf）→ V1（独立 verifier）**；顺序颠倒得到「类目/策略不存在」的 fail-closed，不静默但不可交付。
- **生效前提**：本裁决只解除设计闸门，不等于 P1 已交付；四张实施卡全部验收前，对外仍按「P0 CC + nft」表述，UA/目录扫描/防盗链不得宣称可用。

### 1.2 代价（写清，不掩盖）

1. 三项协议前提必须同批；只落一半是 fail-closed 不可用态。
2. 声明面 + 执行面是两文件事务，非原子，靠内核写前备份 + 逆序回滚；崩溃窗口需 status 收敛。
3. server 级 `if` 必须长期守住「只测裸布尔 + 只 return 403/444」；放宽即新 ADR。
4. P1 只覆盖 site 渲染的 `server`；手写 vhost、非 site 管理 server、`nginx.conf` 自带 default server 不在覆盖内。
5. server 级 `return` 先于 location，ACME 路径无法按 location 豁免；默认规则集不得含 ACME，UI 须警告。
6. 全站语义（一个站点设置影响所有 site vhost）、UA pattern 无空白限制、满配规则有可测但有限的 CPU 成本——均已在 ADR §3.5 / §3.8 / §4.5 / §4.6 披露。

### 1.3 回退

- **P1 关闭**：先删执行面 `.inc` → 再删声明面 `.conf` → `nginx -t` + `-T` 复核 marker 归零 → reload；glob 零匹配合法，site v2 的 include 行保留也不报错。
- **site 升级失败**：回退 `nginx.conf.d` + `nginx.vhost.v1`，重渲染全部 vhost，`-t` 通过后才 reload；用 `reverted` / `config_valid` / `verified` 三字段报告。
- **P1 不交付**：回到 ADR §2 选项 C 降级（仅 P0 CC + nft），能力缺口如实登记。
- **内核增量不回收**：新增类目/策略发布后保留（未引用即惰性）；删除已发布类目/策略须新 ADR。

### 1.4 被否项与复审

- 被否：B（扩 `nginx.waf.v1`，http 上下文非法且污染 P0）、C 作为主案、新目录（内核无 mkdir）、改 `nginx.vhost.v1`、site 渲染规则 C4、`if` 内联正则/`rewrite`/`return <URL>`/`geo`/IP allowlist 旁路——理由沿用 ADR §2 / §6。
- 复审：ADR §7 的 7 条继续有效；补充 site 拒绝 v2 / 重渲染失败 / `nginx -T` 门不可用 / 真机业务误伤 / 实现与设计差一五类触发条件（ADR §13.5）。

## 2. 改动清单（只含写域 5 文件）

| # | 文件 | 改动 |
| --- | --- | --- |
| 1 | `docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md` | 文首 `状态`/`ADR 状态` 由 proposed 改 accepted；文末追加 §13「lead 裁决（2026-11-30）」= 裁决 / 代价 / 回退 / 被否项 / 复审条件 / 证据。§0–§12 原文未改 |
| 2 | `.agents/LOG/DECISIONS.md` | 追加 2026-11-30 裁决行（议题 / 提出者 / 6 个选项含被否理由 / 裁决 / 依据 / 影响文件 / 证据），G-23 留痕 |
| 3 | `docs/PARITY-GAP.md` | G02 行：记录 P1 设计已裁决、实施顺序与「代码未实现」，剩余项收敛为 CC 前端面板 + P1 实施四卡 + 多 IP/TLS/生产负载；产品分级不动 |
| 4 | `docs/FEATURE-PARITY.md` | WAF 行追加一句 P1 已裁决 / 实施顺序 / 代码未实现；产品分级仍基础级（升级需另卡）不变 |
| 5 | `.agents/verify/adr-0068-accept.md` | 本验收报告（裁决摘要 / 改动 / 退出码 / commit sha） |

**明确未碰**：`pkg/pluginapi/**`、`internal/**`、`cmd/**`、`web/**`、`scripts/**`、任何插件仓、`docs/PLUGIN-CATALOG.md`（产品分级真源）、运行态 `.kore-local-*` / `bin/kored`；VERSION / tag / 索引未动。

## 3. 门禁证据（命令 + 退出码）

### 3.1 改前基线（HEAD `696b820`）

```text
$ bash scripts/docs-check.sh
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
exit=0

$ bash scripts/copy-consistency-check.sh
copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail
exit=0
```

### 3.2 改后（本报告落盘后）

```text
$ bash scripts/docs-check.sh
[INFO] 文档计数: 139 份（docs/**.md + .agents/**.md，不含 verify）· 证据计数: 520 份
[PASS] 必需文件齐全：16 项 + docs/DECISIONS 59 篇
[PASS] 全部 139 份文档元信息合规
[PASS] 检查 1570 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）
[PASS] 占位词密度合规（全部 ≤ 2 次）
[WARN] 行数越界 11 份（WARN，不阻断；既有存量，非本次引入）
[PASS] 关键口径 '8 MiB' / 'kore.plugin.v1' / '/run/kore' 覆盖达标

docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
exit=0

$ bash scripts/copy-consistency-check.sh
[OK] 真源 CATALOG §6.1：生产级 17 / 基础级 3 / 产品插件 20（标题、名单行、澄清句自洽）
[OK] 真源 FEATURE-PARITY 口径行：覆盖 22 项能力域
[OK] 真源 presets：8 类场景预设（../kore-plugins/presets/*.json）
[OK] 真源插件仓：24 个 kore-plugin-* 目录
[OK] 常量交叉断言：22/17/3/20/8/24 与真源一致（常量仅交叉核对，不参与兜底）
[OK] 扫描完成：18 个目标（README / AGENTS / RESOURCE-MODEL / store / plugins-view / settings / market index / 7 份 DETAIL / 4 个 install 脚本）

copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail
exit=0
```

### 3.3 写域与提交核对

```text
$ git status --short -- <5 个写域路径>
 M .agents/LOG/DECISIONS.md
 M docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md
 M docs/FEATURE-PARITY.md
 M docs/PARITY-GAP.md
?? .agents/verify/adr-0068-accept.md

$ git diff --check -- <4 个已跟踪写域文件>
exit=0（无输出）
```

- 未跟踪 `??` 仅本报告；4 个已跟踪文件之外无改动（`git status --short` 其它条目属并发轨道 / 既有未跟踪产物，不纳入本提交）。

- 提交方式：`git commit -s -m "[agent:adr-0068] docs(adr): ..." -- <5 个精确路径>`；无 `git add .`、无 amend、无 push。
- 提交后 `git show --stat --oneline HEAD` 核对只含上表 5 文件。

## 4. 边界与未做

- **P1 未实现**：本卡只做裁决落账；内核类目/策略、site 渲染、waf 两文件事务、E2E 均未开工，属 P1-K1/K2 / S1 / W1 / V1。
- **产品分级未变**：WAF 仍基础级；`docs/PLUGIN-CATALOG.md` 17/3 分级未动。
- **未改设计原文**：ADR §0–§12 保留；本次只更新状态元信息 + append §13。决策台账 / PARITY-GAP / FEATURE-PARITY 均为追加或最小同步。
- **A/B/C 取舍与代价可复核**：见 ADR §2 / §6 原文与 §13.2–§13.5。
- **未 push / 未 amend / 未联网**：符合任务卡与仓库并发纪律。

## 5. 提交记录

| 序 | 提交 | sha | 内容 |
| --- | --- | --- | --- |
| 1 | `[agent:adr-0068] docs(adr): ADR-0068 状态转 accepted + lead 裁决追加与差距账同步` | `b1faa9698fbbb8f37bd8c4b29d7141ac904164c0` | 上表 5 文件（主交付） |
| 2 | `[agent:adr-0068] docs(verify): 回填 ADR-0068 主提交 sha` | 以 `git log -1 --format=%H -- .agents/verify/adr-0068-accept.md` 定位（不嵌入自身 sha） | 只改本报告 §0/§5 的 sha 占位（自指限制，追加提交、不 amend） |
| 3 | `[agent:adr-0068] docs(adr): 台账行补写复审条件` | 以 `git log -1 --format=%H -- .agents/LOG/DECISIONS.md` 定位（不嵌入自身 sha） | 台账 ADR-0068 行证据列补复审条件，本报告 §0/§5 同步 |

> 回填提交 sha 可用 `git log -1 --format=%H -- .agents/verify/adr-0068-accept.md` 定位。

## 6. 一句话结论

ADR-0068 已由 lead 裁决接受方案 A（`nginx.waf.v2` + `nginx.waf.server.v1` + `nginx.vhost.v2` 固定 include），三项协议前提、site 升级重渲染与失败回退 v1、四卡实施顺序已写入 ADR §13 与台账；两道门禁 exit 0，P1 代码仍未开始，对外不得宣称已交付。
