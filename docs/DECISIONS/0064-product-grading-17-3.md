> 状态: accepted · 归属: architect（task-16 / adr-0064，只做裁决与全链同步，不改代码 / 测试 / 门禁判据）· 更新: 2026-11-30 · 里程碑: M5
> ADR 状态: accepted（2026-11-30：产品分级口径由 12/8 重定为 17/3，supersede [ADR-0045](./0045-depth-level-convergence.md) §2 的「8 仓回 `basic`」裁决；ADR-0045 §1–§7 原文不动，见其 §8 追加注记）· 关联: [ADR-0045](./0045-depth-level-convergence.md)、[ADR-0014](./0014-v1-scope-and-depth-tiers.md)、[PLUGIN-CATALOG](../PLUGIN-CATALOG.md) §6.1、[V1-GOALS](../V1-GOALS.md) §1/§2/§4.2、[PARITY-GAP](../PARITY-GAP.md) §0/G02/G14、[G-18 / G-20 / G-23](../../AGENTS.md)、[presets-check](../../scripts/presets-check.sh)
> 纪律: 只登记证据、裁决、被否项与复审条件；不改代码 / 测试 / 边界用例 / 门禁脚本 / 索引仓 / 插件仓；不 push、不改写历史。所有 `file:line` 均相对 `kore` 仓根，兄弟仓路径相对 `/home/pt/Work/GolandProjects/kore-pl`。

# ADR-0064：产品分级 12/8 → 17/3（supersede ADR-0045 §2 的 8 仓回 `basic` 裁决）

## 0. 问题

ADR-0045（2026-11-24）裁定：**以 `PLUGIN-CATALOG` §6.1 的 12/8（12 生产 / 8 基础）为唯一分级口径**，8 个仓（`container`、`db-postgres`、`dns`、`echo`、`integrity`、`runtime-node`、`runtime-python`、`waf`）的 `info.json.depth_level` 应回 `basic`，随各仓下次自然发版收敛。

该裁决的前提写在它的 §0 / §1.2：**「8 个仓尚未补边界用例」**，所以回 `basic` 的成本只是元数据，不丢已交付能力。2026-11-30 现场把这个前提证伪了：

- `tests/boundary/` 与 `tests/fault/` 已 **24/24 仓齐备**（G03 闭环），不再是「8 仓缺边界用例」的状态；
- 其中 **5 个仓已按 G-20 升级判据①（边界用例）+ ②（故障注入）升为 `production` 并发版、被索引收录**（版本与提交见 §1.2）；
- `scripts/depth-level-pending.txt` 已清空，`presets-check` 的 depth 不一致 **0 条**、判据①② **23/23** 满足（判据① 23 仓真跑 PASS）。

于是出现两条互斥的口径：

1. **产品分级**（20 个产品插件的能力深度）：`PLUGIN-CATALOG` §6.1 已是 **17 生产级 / 3 基础级**（round-closeout 2026-11-30 回写）；
2. **旧口径**：ADR-0045 §2 的 **12/8** 与「8 仓回 `basic`」，仍被 V1-GOALS / ROADMAP / AGENTS / README 引用。

同一份文档树里两套分级数字并存，违反 V1-GOALS §4.3「数字唯一来源」与 G-06。V1-GOALS §4.2 规定**改判据必须走 ADR**，因此本 ADR 只做三件事：**重定产品分级口径、明确 supersede 范围、留下可核对的证据**。

## 1. 证据（2026-11-30 现场复核，先跑后写）

### 1.1 两个 `depth_level` 镜头已同值：23 production / 1 basic

命令（cwd=`/home/pt/Work/GolandProjects/kore-pl`）：

```bash
python3 - <<'PY'
import json, glob, os
idx = {p["id"]: p for p in json.load(open("kore-plugins/index/plugins.json"))["plugins"]}
basic = [i for i, p in idx.items() if p["depth_level"] != "production"]
print("index:", len(idx), "production", len(idx)-len(basic), "basic", basic)
for f in sorted(glob.glob("kore-plugin-*/info.json")):
    r = os.path.dirname(f)[len("kore-plugin-"):]
    d = json.load(open(f)); e = idx.get(r, {})
    if d["version"] != e.get("version") or d.get("depth_level") != e.get("depth_level"):
        print("MISMATCH", r)
PY
```

输出（exit 0）：

```text
index: 24 production 23 basic ['integrity']
（无 MISMATCH：24/24 版本与 depth 两侧一致）
```

- 索引 HEAD `b65ea71`（`kore-plugins`），收录三批提交：`1ce552f`（container 0.6.2 + db-postgres 0.6.1）、`5828fe1`（dns 0.5.4）、`b65ea71`（runtime-node 0.4.2 + runtime-python 0.5.1）。
- 两侧 `basic` 均只剩 `integrity`；`waf` / `ssh-guard` / `echo` 的 `depth_level` 为 `production`——**元数据等级 ≠ 产品分级**，见 §1.5。

### 1.2 五仓升级：提交、版本、索引收录

| 仓 | HEAD（现场） | 版本 bump 提交 | 版本 | 边界 / 故障证据 | 索引收录 |
| --- | --- | --- | --- | --- | --- |
| `runtime-node` | `9b44aa9` | `9b44aa9` | 0.4.2 | `tests/boundary/` 5 个 `_test.go`；`tests/fault/` 5 个文件；22 Test / 243 RUN（`.agents/verify/rn-prod.md`） | `b65ea71` |
| `runtime-python` | `76ac4c1` | `76ac4c1` | 0.5.1 | `tests/boundary/` 5 个；`tests/fault/` 6 个；19 Test / 74 RUN（`.agents/verify/rp-prod.md`） | `b65ea71` |
| `dns` | `6c21e72`（其后文档提交） | `69cd03b` | 0.5.4 | `tests/boundary/` 5 个；`tests/fault/` 5 个；19 用例 / 802 行（`.agents/verify/repo-prep.md`） | `5828fe1` |
| `container` | `7bc61e1`（其后 G-33 A1 回归） | `2b96840` | 0.6.2 | `tests/boundary/` 5 个；`tests/fault/` 5 个；`.agents/verify/repo-prep.md` | `1ce552f` |
| `db-postgres` | `d41485d`（其后 G-33 A1 回归） | `ba181d7` | 0.6.1 | `tests/boundary/` 5 个；`tests/fault/` 3 个；`.agents/verify/repo-prep.md` | `1ce552f` |

> 口径说明：任务卡按「升级提交」引用 `7bc61e1` / `d41485d`，本文按证据拆成两列——**版本 bump 提交**（`2b96840` / `ba181d7`）与该提交之后的 HEAD（G-33 A1 回归修复，版本不变）。`dns` 的 HEAD `6c21e72` 是 `69cd03b` 之后的 README/CONTRIBUTING 同步提交，版本仍 0.5.4。两列都保留，避免把「HEAD」与「升版本动作」混为一谈。

- 五个仓的 `info.json` 与索引 `depth_level` 均为 `production`，版本逐字一致（§1.1 脚本 24/24 无 MISMATCH）。
- 五仓全部满足 `PLUGIN-CATALOG` §6.1 的升级判据①（边界用例四类进 CI）与②（故障注入四类），故升级**不是**「把字段改成 production」，而是判据实体达标。

### 1.3 `tests/boundary` / `tests/fault` 与门禁

- 24 个插件仓 `tests/boundary/` 与 `tests/fault/` 均存在（`both=24 / 24`），G03 已闭环。
- `bash scripts/presets-check.sh`（2026-11-30 实跑，exit 0）：

```text
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 23 条 · 判据①②全满足 23 条
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 26.4s
presets-check: 8 pass, 0 warn, 0 fail
```

- `scripts/depth-level-pending.txt` 仅剩注释、零条目；ADR-0045 §4.4 的 M5 收口条件（pending 清零 + `已知待裁决 0`）**已满足**，不是被豁免。
- `bash scripts/docs-check.sh` 基线 exit 0（5 pass / 1 warn / 0 fail；1 WARN 为既有 11 份文档行数越界，与本次无关）。

### 1.4 剩余 3 个基础级：是能力边界，不是测试缺口

| 插件 | `depth_level`（索引/仓库） | 产品分级 | 真实边界（证据） | 为什么不是测试缺口 |
| --- | --- | --- | --- | --- |
| `waf` | production / production | 基础级 | 规则引擎 / 拦截日志 / 封禁已交付；HTTP L7 流量层（CC / UA 黑白名单 / URL 白名单）未做，`web/waf.js` 明示需宿主 ModSecurity / Naxsi（`docs/PARITY-GAP.md:39`、G02 行 `:77`） | `tests/boundary` / `tests/fault` 已在；缺的是**未实现的能力面**，补测试不会让 L7 规则存在。补齐需新 ADR 越过 ADR-0023 零侵入边界，G02 明列「不排期，先提案」 |
| `ssh-guard` | production / production | 基础级 | 审计 / 失败封禁 / `apply-hardening` / `rollback-hardening` 已交付并有隔离 VM 验收（`.agents/verify/c12-sshdropin-vm.md`，五项 PASS）；真写宿主 `/etc/ssh` + reload 未执行（`docs/PARITY-GAP.md:40`、G14 行 `:88`） | 隔离验证已覆盖协议与回滚；剩余是**用户授权与真机执行**前置（G14「受阻：等用户授权后跑一次」），不是用例缺失 |
| `integrity` | basic / basic | 基础级 | 哈希基线 / 校验 / 恢复 / 周期检查已交付；**不做病毒特征库**是明确设计边界（`docs/PARITY-GAP.md:41`） | 边界用例与故障注入已 24/24 齐备；缺的是产品是否要把「病毒库」纳入能力面的**设计裁决**，不是测试覆盖 |

结论：**24/24 的测试覆盖不能把这三个仓推成生产级，因为它们的缺口在能力面（未实现 / 待授权 / 明确不做），不在验证面。** 反过来，也不能因为测试齐备就把它们标成生产级——G-20 要求的是等级与真实能力一致。

### 1.5 两条计数轴（不要在文档里混用）

| 轴 | 口径 | 数值 | 范围 | 真源 |
| --- | --- | --- | --- | --- |
| **产品分级** | 20 个产品插件的能力深度 | **17 生产级 / 3 基础级** | 不含 `echo`、`discover`、`process`、`terminal` | `PLUGIN-CATALOG` §6.1:81-90 |
| **`depth_level` 元数据** | 24 个已收录插件仓的声明值 | **23 production / 1 basic** | 含 `echo` 与 3 个支撑件；`basic` 仅 `integrity` | `kore-plugins/index/plugins.json` ↔ 各仓 `info.json`（`presets-check` G-20） |

算式核对：17（产品生产级）+ `waf` + `ssh-guard`（产品基础级但元数据 production）+ `echo` + `discover` / `process` / `terminal` = **23 production**；`integrity` = **1 basic**；合计 **24 仓**。17 + 3 + 4 = 24。两轴不同值不是矛盾，是统计对象不同；任何文档引用时必须写明是哪一轴。

## 2. 裁决

### 2.1 产品分级：17 生产级 / 3 基础级

**以 `PLUGIN-CATALOG` §6.1 的 17 生产级 / 3 基础级为唯一产品分级口径**（round-closeout 已于 2026-11-30 回写该表，本 ADR 予以确认并把它提升为可追溯的裁决，而不是一次文档编辑）。

- **生产级 17**：`site` `ssl` `runtime-php` `db-mysql` `file` `backup` `cron` `logs` `monitor` `firewall` `redis` `app-deploy` `runtime-node` `runtime-python` `db-postgres` `dns` `container`。
- **基础级 3**：`waf` `ssh-guard` `integrity`（能力边界见 §1.4）。
- **验证件 `echo`**：`depth_level=production`（0.1.7，与仓库一致），但**不参与产品评级**；17/3 只数 20 个产品插件。
- 升级判据不变：仍按 CATALOG §6.1 的①边界用例 +②故障注入两条；本次没有放宽任何判据。

### 2.2 `depth_level` 元数据：23/1，不再作为产品分级代理

`depth_level` 是**插件仓的声明元数据**，覆盖 24 仓（含验证件与支撑件），因此 23/1 **不能**拿来当 17/3 使用。G-20 继续校验「索引 == 仓库」一致性（当前 0 条不一致）与 production 判据①②，但产品对外分级一律读 CATALOG §6.1。

### 2.3 supersede 范围（ADR-0045 §2）

**本 ADR supersede ADR-0045 §2 的「8 个仓 `info.json.depth_level` 回 `basic`」裁决**，并连带停止以下执行项对已升级 5 仓的适用性：

| ADR-0045 条款 | 处置 |
| --- | --- |
| §2 「8 仓回 `basic`、索引保持 `basic`」 | **停止适用**。5 仓已按判据升 `production` 并被索引收录；`echo` 已是 `production`；剩余 `waf` / `ssh-guard` / `integrity` 的产品分级是基础级，但前两者元数据为 production（见 §1.5） |
| §3 每条发版的同批动作（改 `basic` + 删 pending 行 + 记台账） | **对已升级 5 仓停止适用**；pending 文件已清空，无需再删行 |
| §4.1 逐仓收敛判据（`info.json` 是 `basic` 且不在 pending） | **对已升级 5 仓停止适用**（该判据把 `basic` 当目标；现在目标是 production + 判据①②） |
| §4.2 「已知待裁决 N 只降不升」 | **继续有效**（当前 N=0；回升仍视为违规） |
| §4.3 收敛台账 | 原文保留，不回溯补写；历史事实见 §8 注记 |
| §4.4「M5 收口 pending 未清零则不得收口」 | **继续有效，且已满足**（pending 0 条、门禁 `已知待裁决 0`）；M5 不再被该条阻断 |
| §5 被否方案 | 理由继续有效（尤其禁止「改索引迁就仓库」「只删 pending 行」） |
| §7.3「CATALOG §6.1 的 12/8 名单被上级裁决修改 → 须新开 ADR 重定口径」 | **本条即该复审条件要求的新 ADR** |

ADR-0045 的标题、§1.1 的「12/8」名单、§2 的「12/8 唯一口径」等原文按 **append-only** 保留为 2026-11-24 的历史裁决，不再代表当前口径；其 §8 已追加注记指向本 ADR。

### 2.4 剩余 3 个基础级的升级路径（不变）

v1.1 目标仍按 CATALOG §6.1：**把剩余 3 个基础级升到生产级**。但升级前置是能力面，不是补测试：

- `waf`：先由新 ADR 裁决 L7 流量层能力与零侵入边界（G02），再谈升级；
- `ssh-guard`：先取得用户授权并完成一次真机宿主写入 + reload（G14），再谈升级；
- `integrity`：先由产品裁决「病毒特征库是否纳入能力面」（当前设计边界为不做），再谈升级。

三条任一未解前，不得用「测试已齐」当作升级依据，也不得把三个仓标成生产级。

## 3. 全链同步（本次执行）

| 文件 | 改动 | 依据 |
| --- | --- | --- |
| `docs/V1-GOALS.md` | §1.1 数量与名单 12/8 → 17/3；§1.1 echo 口径改为 `production` 元数据 + 不参与 17/3；§1.2 / §2 gate / §3 的「12 个生产级」→ 17；文末口径句同步 | §2.1 |
| `docs/ROADMAP.md` | §1 范围口径与 v1.0 gate；§5 名单与深度分级；§6 估算前 sentence 标注历史 12/8 基线；§7.5 v1.0 gate；§7.6 M5 目标/交付/退出条件；§8 M4/M5 深度行；§14.1 表、§14.2 三处文案、§14.3 v1.1 路径；风险表 v1.1 升级行 | §2.1 / §2.4 |
| `AGENTS.md` | §0 v1 定位 12/8 → 17/3 并写明 3 个基础级的能力边界；G-18 / G-20 的「存量 8 条 pending」改为「清单内记 WARN；2026-11-30 已清空、0 条不一致」 | §2.1 / §1.3 |
| `README.md` | 对外能力来源段 12/8 → 17/3（ROADMAP §14.2 三处文案之一的 README 落点；商店首屏 / 安装器当前无数字命中） | §2.1 |
| `docs/DECISIONS/0045-depth-level-convergence.md` | §8 append-only 追加注记（不改 §1–§7） | §2.3 |
| `.agents/LOG/DECISIONS.md` | 追加本裁决行（G-23） | G-23 |
| `.agents/verify/adr-0064-sync.md` | 验收报告：证据、逐文件 before/after、grep 残留、退出码、commit sha | G-07 / G-23 |

**不改**：`PLUGIN-CATALOG`（已是 17/3，本次只确认）、`FEATURE-PARITY` / `PLUGIN-MATURITY` / `PARITY-GAP`（round-closeout 已按 19/3 域、23/1 元数据回写）、`scripts/depth-level-pending.txt`（机制与注释是 2026-11-24 裁决记录，非当前口径真源）、ADB-0014 与 ADR-0045 §1–§7 历史原文。

## 4. 检查方法（可复核）

```bash
# 1) 文档门禁
bash scripts/docs-check.sh; echo "docs-check=$?"

# 2) 旧口径残留：只允许历史 ADR / 被引原文上下文
grep -rnE "12( 项)? ?生产级|8( 项)? ?基础级" docs AGENTS.md

# 3) depth 两镜头一致与 production 判据
bash scripts/presets-check.sh; echo "presets-check=$?"

# 4) 写域核对（只含本卡声明文件）
git status --short
```

判定：`docs-check` exit 0；`presets-check` 8 pass / 0 warn / 0 fail 且 `已知待裁决 0 / 新增 0`；残留 grep 的每一条都能归入「历史 ADR 原文」或「被引原文 / 历史规划快照」（逐条登记在 `.agents/verify/adr-0064-sync.md`）；`git diff` 只含 §3 声明文件。

## 5. 被否决的方案

| 方案 | 否决理由 |
| --- | --- |
| A. 维持 12/8 不动，只把 CATALOG 改回 12/8 | 与 2026-11-30 现场冲突：五仓已按判据①②升 production 并被索引收录、24/24 boundary 齐备；改 CATALOG 等于把 17 个真实生产级中的 5 个降级，且要把已满足判据的仓强行回 `basic`，是用旧结论覆盖新证据 |
| B. 只改文档数字，不写 ADR | 违反 V1-GOALS §4.2「改判据必须走 ADR」；数字改了但裁决依据、被否项、复审条件都没留痕，下一轮又会漂移（ADR-0045 的 pending 无期限豁免就是前车之鉴） |
| C. 直接改写 ADR-0045 §2 原文 | 违反 append-only 与「禁改写历史」；ADR-0045 是 2026-11-24 的真实裁决，必须保留原文，用新 ADR + 追加注记表达 supersede |
| D. 给剩余 3 个基础级补测试后升 production | 测试不是缺口：24/24 已齐备；三仓缺的是 L7 能力（waf）、宿主授权（ssh-guard）、病毒库设计裁决（integrity）。补测试无法把未实现 / 待授权 / 明确不做的能力变成生产级，属「改尺子凑绿灯」 |
| E. 用 `depth_level` 的 23/1 直接替代 17/3 | 两轴范围不同（24 仓 vs 20 个产品插件，含 echo 与 3 个支撑件）；23/1 会把 `waf` / `ssh-guard` 的元数据 production 误读成产品生产级，也会把 `echo` 算进产品评级 |
| F. 保持双口径（CATALOG 17/3、其余 12/8）等下一轮 | 违反 V1-GOALS §4.3「数字唯一来源」与 G-06；对外文案（README / 商店 / 安装器）会各说各话，验收时无法判定哪个数是真的 |

## 6. 后果与遗留

- 产品分级只有一个真源：`PLUGIN-CATALOG` §6.1 的 17/3；`depth_level` 23/1 只作元数据轴，引用时必须注明轴。
- M5 不再被 ADR-0045 §4.4 阻断（pending 已清零），但**剩余 3 个基础级的升级仍是 v1.1 目标**，不因本次口径重定而消失。
- 历史文档保留原文，接受「旧数字仍在历史上下文出现」：ADR-0014、ADR-0045 §1–§7、`docs/PLAN.md`（2026-11-21 Sprint 计划快照）、`docs/MILESTONE-M0.md:95`（M0 验收记录）、`docs/FEATURE-GAP-BACKLOG.md:17`（引用 FEATURE-PARITY 旧 draft 口径的证据分级注记）。这些不是当前口径真源，逐条理由见 `.agents/verify/adr-0064-sync.md`。
- `scripts/depth-level-pending.txt` 的头部注释「8 条裁决落定（8/8 判 basic）」是 2026-11-24 裁决当时的记录，**不是当前状态**；机制（清单内 WARN / 清单外 FAIL）不变，清单已空。是否把该注释改成历史注记由脚本 owner 另案处理，本 ADR 不动脚本。
- 若后续再改分级名单或计数，必须新开 ADR 并同轮同步 V1-GOALS / ROADMAP / AGENTS / README / CATALOG，禁止只改一处。

## 7. 复审条件

1. **剩余 3 个基础级中任一升 production** → 重算 17/3 与 19/3 域计数，同轮改 CATALOG §6.1、V1-GOALS、ROADMAP、AGENTS、README 与本 ADR；不得只改 CATALOG。
2. **`waf` L7 / `ssh-guard` 真写宿主 / `integrity` 病毒库的边界裁决变化** → 属能力面新裁决，须新 ADR；本 ADR 只定分级口径，不代替能力裁决。
3. **任一 production 仓失去 `tests/fault/` 或 `tests/boundary/`** → G-20 判为不满足，须降级或补测试；分级数字随之重算，不得静默保留 17。
4. **`presets-check` 的 depth 判据或 pending 机制被改动** → 本 ADR §1.3 / §4 的检查方法随之失效，须同轮更新本节与 §4。
5. **CATALOG §6.1 的 17/3 名单本身被上级裁决修改** → 本 ADR 的分级前提失效，须新开 ADR 重定口径，并按 V1-GOALS §4.2 全链同步。

## 8. 追加注记（2026-12-01，append-only）

> 本节只追加，不改 §0–§7 原文（纪律见 `:3`；`:194` 要求「后续再改分级名单或计数，必须新开 ADR」）。

- **触发**：本 ADR §7 复审条件 #1「剩余 3 个基础级中任一升 production」命中——`waf` 按新裁决升生产级。
- **新裁决**：[ADR-0070](./0070-waf-product-grade-18-2.md)（accepted，2026-12-01）把产品分级由 **17/3 重定为 18/2**：生产级 18（在 §2.1 名单上加 `waf`），基础级 2（`ssh-guard` / `integrity`）；产品插件合计仍 20，`echo` 仍不参与评级。域计数由 19/3 重算为 **20 生产级 + 2 基础级 = 22 域**。
- **被 supersede 的范围（最小）**：本节上方 §2.1 的 17/3 名单中 `waf` 一行、§7 复审条件 #1「剩余 3 个」的计数口径。**其余内容继续有效**：12/8 → 17/3 的裁决过程、`depth_level` 两轴区分（§1.5）、被否方案（§5）、§2.4 剩余仓能力边界、§7 的 #2–#5 复审条件。
- **升级依据与附条件**：`waf` 的 ① 边界用例（12 顶层 / 31 子用例 / 43 RUN）与 ② 故障注入（6 顶层 / 16 子用例 / 22 RUN，按门禁口径）实跑通过并进 CI；能力面由 ADR-0062（CC，真机 E2E `92b6db1`）与 ADR-0068（P1，真机 E2E `85ba5a9`）支撑；② 为合成故障、§8 DoD 退避重启未实现、L7/P1 未进四类套件三项作为 B1–B3 非阻断技术债登记于 ADR-0070 §3，字面物理口径**未满足**，不得写成已满足。
- **不变**：`depth_level` 元数据轴仍为 **23 production / 1 basic（仅 `integrity`）**；本 ADR 不因此重新解释该轴，也不把 waf 的元数据 production 当作本次升级的依据。
- **下游**：`PLUGIN-CATALOG` §6.1、`V1-GOALS`、`ROADMAP`、`AGENTS.md`、`README.md`、`FEATURE-PARITY`、`PARITY-GAP`、`PLUGIN-MATURITY`、`scripts/copy-consistency-check.sh` 已在同一轮同步（清单见 ADR-0070 §4）；`.agents/LOG/DECISIONS.md` 已按 G-23 追加裁决行。

## 9. 追加注记（2026-12-01，append-only：判据② 执行口径）

> 本节只追加，不改 §0–§8 原文（纪律见 `:3`；`:194` 要求「后续再改分级名单或计数，必须新开 ADR」）。

- **触发**：task-97 审计（`09513b8`）证明旧门禁 ② 只查「`tests/fault/` 存在 + `func Test`」，四类不齐 / 合成 / 实跑红均不可见；[ADR-0072](./0072-fault-gate-b.md)（accepted）按方案 B 整改判据②。
- **口径变更**：判据② 从「目录存在」升级为「四类硬检查（kill -9 / 超时 / 磁盘满 / cgroup，缺类 FAIL）+ 合成检测（登记 `scripts/fault-synthetic-pending.txt`，v1.1 期限；未登记 FAIL）+ `go test ./tests/fault/...` 实跑（红/超时 FAIL）」。本 ADR §0–§8 中「判据② 满足」的表述，自本注记起按 ADR-0072 口径解释；不得再把「有目录/有测试」写成「故障注入已通过」。
- **不变**：产品分级 **18 生产级 / 2 基础级 = 20 个产品插件**与 `depth_level` **23 production / 1 basic** 两轴计数均不变；§1–§8 的裁决过程、被否方案与复审条件继续有效。`waf` 的 B1（合成）在 ADR-0070 §3.1 继续登记，并同步出现在 `scripts/fault-synthetic-pending.txt`。
- **下游**：`QUALITY-GATES`、`AGENTS.md`、`scripts/presets-check.sh`、ADR-0070 §9 已同轮更新；明细见 `.agents/verify/fault-gate.md`。

## 10. 追加注记（2026-12-01，append-only：B1 状态更新）

> 本节只追加，不改 §0–§9 原文。

- `waf` 的 B1 已按 [ADR-0070](./0070-waf-product-grade-18-2.md) §10 更新：kill -9 / `ENOSPC` / cgroup 三类已有真实故障用例（`kore-plugin-waf` `d06998b`，`KORE_REAL_FAULT=1` 门控），timeout 与四方法合成矩阵仍为合成并保持 v1.1 登记；§8 / §9 中「B1（合成）」的表述按此注记解释。

## 11. 追加注记（2026-12-01，append-only：B1 状态再更新——四类真实）

> 本节只追加，不改 §0–§10 原文。

- `waf` 的 B1 已按 [ADR-0070](./0070-waf-product-grade-18-2.md) §11 再次更新：kill / 超时 / 磁盘满 / cgroup 四类均有 `KORE_REAL_FAULT=1` 门控真跑用例（`d06998b` 三类 + `0032c41` 真实超时）；仍为合成的是四方法级 `NewFaultError` 注入矩阵（v1.1 债务，`scripts/fault-synthetic-pending.txt` 保留 waf 行）；§8–§10 中关于超时的旧口径按本节更新，以四类真实为准。
