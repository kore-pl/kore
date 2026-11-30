> 状态: 实测 · 归属: architect / scribe（task-16 / adr-0064）· 更新: 2026-11-30 · 里程碑: M5

# ADR-0064 产品分级 12/8 → 17/3 全链同步验收（task-16）

- 执行者：`adr-0064`（architect/scribe）；角色：口径裁决 + 文档全链同步。**不改代码 / 测试 / 边界用例 / 门禁脚本 / 索引仓 / 插件仓**。
- 写域：`docs/DECISIONS/0064-product-grading-17-3.md`（新）、`docs/DECISIONS/0045-depth-level-convergence.md`（§8 append-only）、`docs/V1-GOALS.md`、`docs/ROADMAP.md`、`AGENTS.md`、`README.md`、`.agents/LOG/DECISIONS.md`、本报告。
- 明确未碰：`scripts/**`（含 `depth-level-pending.txt`）、`docs/PLUGIN-CATALOG.md`（已是 17/3）、`docs/FEATURE-PARITY.md` / `docs/PLUGIN-MATURITY.md` / `docs/PARITY-GAP.md`（round-closeout 已回写）、`internal/**` / `cmd/**` / `web/**` / 任何 `tests/**`、`../kore-plugins/**`、任何插件仓；未 push、未 amend、未 `git add .`、未改主实例运行态（G-29）。
- 结论：**产品分级口径已由 12/8 重定为 17/3，ADR-0045 §2 的「8 仓回 basic」被 ADR-0064 supersede（原文保留）**；`docs-check` exit 0、`presets-check` exit 0（8 pass / 0 warn / 0 fail）；旧口径残留逐条有理由（§5）。

## 1. 现场复核（先跑后写）

### 1.1 索引 ↔ 仓库深度：23 production / 1 basic，24/24 一致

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

输出（exit 0）：`index: 24 production 23 basic ['integrity']`，无 `MISMATCH`。索引仓 HEAD `b65ea71`。

### 1.2 五仓升级（版本 / 提交 / 索引批次）

| 仓 | HEAD | 版本 bump 提交 | 版本 | 索引批次 |
| --- | --- | --- | --- | --- |
| `runtime-node` | `9b44aa9` | `9b44aa9` | 0.4.2 | `b65ea71`（index-batch-c） |
| `runtime-python` | `76ac4c1` | `76ac4c1` | 0.5.1 | `b65ea71`（index-batch-c） |
| `dns` | `6c21e72`（其后 README 同步） | `69cd03b` | 0.5.4 | `5828fe1`（index-batch-b） |
| `container` | `7bc61e1`（其后 G-33 A1 回归） | `2b96840` | 0.6.2 | `1ce552f`（index-batch-a） |
| `db-postgres` | `d41485d`（其后 G-33 A1 回归） | `ba181d7` | 0.6.1 | `1ce552f`（index-batch-a） |

> 任务卡按 HEAD 引用 `7bc61e1` / `d41485d`；版本 bump 分别是其前一条 `2b96840` / `ba181d7`。`dns` HEAD `6c21e72` 是 `69cd03b` 之后的文档提交。两列都记录，避免把「HEAD」与「升版本动作」混为一谈。

### 1.3 门禁与测试覆盖（实跑）

| 命令（cwd=`kore`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`（1 WARN = 既有 11 份文档行数越界，非本次引入） |
| `bash scripts/presets-check.sh` | **0** | `depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）`；`production 声明核对: 23 条 · 判据①②全满足 23 条`；`判据① 实跑: … go test PASS 23 / 不通过 0 · 累计 26.4s`；`presets-check: 8 pass, 0 warn, 0 fail` |
| `bash scripts/log-check.sh` | **0** | `DECISIONS 条目 125 ≥ 10`（+1 本卡）、8 pass / 0 warn |
| `git diff --check` | **0** | 无输出 |

- `tests/boundary/` 与 `tests/fault/`：24 个插件仓均存在（`both=24 / 24`）；五仓目录与文件数见任务卡证据，边界真跑由 `presets-check` 判据① 23/23 PASS 覆盖。
- `scripts/depth-level-pending.txt`：仅注释、零条目；ADR-0045 §4.4 的 M5 收口条件（pending 清零 + `已知待裁决 0`）已满足。

### 1.4 剩余 3 个基础级：能力边界而非测试缺口

| 插件 | 产品分级 | 真实边界 | 为什么不是测试缺口 |
| --- | --- | --- | --- |
| `waf` | 基础级 | 规则引擎 / 拦截日志 / 封禁已交付；HTTP L7（CC / UA / URL 白名单）缺（`docs/PARITY-GAP.md` G02 行） | 边界与故障用例已在；缺的是没实现的能力面，补测试不产生 L7 规则 |
| `ssh-guard` | 基础级 | 审计 / 封禁 / apply-hardening / rollback 已交付并有隔离 VM 验收；真写宿主 `/etc/ssh` + reload 待用户授权（G14） | 隔离验证已覆盖协议与回滚；剩余是授权 + 真机执行前置 |
| `integrity` | 基础级 | 哈希基线 / 校验 / 恢复 / 周期检查已交付；不做病毒特征库是设计边界 | 测试已 24/24 齐备；缺的是产品是否把病毒库纳入能力面的设计裁决 |

### 1.5 两条计数轴

- 产品分级：20 个产品插件 = **17 生产级 / 3 基础级**，不含 `echo` / `discover` / `process` / `terminal`；真源 `docs/PLUGIN-CATALOG.md` §6.1:81-90。
- `depth_level` 元数据：24 仓 = **23 production / 1 basic**（`basic` 仅 `integrity`），含 `echo` 与 3 个支撑件。
- 算式：17 + `waf` + `ssh-guard` + `echo` + `discover` + `process` + `terminal` = 23 production；`integrity` = 1 basic；17 + 3 + 4 = 24。两轴不同值不是矛盾。

## 2. 逐文件 before / after

### 2.1 `docs/DECISIONS/0064-product-grading-17-3.md`（新增）

- 新增 accepted ADR：记录 ADR-0045 前提失效、17/3 裁决、supersede 范围、两轴区别、剩余 3 仓能力边界、全链同步清单、6 个被否方案、复审条件。
- 关键结构：§0 问题 / §1 证据（1.1 索引↔仓库、1.2 五仓、1.3 门禁、1.4 三仓、1.5 两轴）/ §2 裁决（2.1 17/3、2.2 元数据轴、2.3 supersede 范围、2.4 剩余三仓路径）/ §3 全链同步 / §4 检查方法 / §5 被否方案 / §6 后果与遗留 / §7 复审条件。

### 2.2 `docs/DECISIONS/0045-depth-level-convergence.md`（§8 追加，append-only）

| 项 | before | after |
| --- | --- | --- |
| 文件长度 | 159 行 | 169 行（§1–§7 原文零改动） |
| 裁决状态 | §2「12/8 唯一口径 + 8 仓回 basic」 | §8 注记：ADR-0064 重定 17/3，supersede §2（连带 §3 / §4.1 对 5 仓的适用性）；标题 / §1.1 / §2 原文保留为历史 |
| 机制 | §4.2 / §4.4 | 明确仍有效且已满足（pending 0）；§4.3 台账不回溯补写 |
| 新 ADR 落点 | — | 指向 `0064-product-grading-17-3.md` |

### 2.3 `docs/V1-GOALS.md`

| 位置 | before | after |
| --- | --- | --- |
| §1.1 功能 | `20 个产品插件（12 生产级 + 8 基础级）` | `20 个产品插件（17 生产级 + 3 基础级）` |
| §1.1 名单 | 生产级 12 / 基础级 8；`12 + 8 + 1 = 21` | 生产级 17（加 runtime-node / runtime-python / db-postgres / dns / container）/ 基础级 3（waf / ssh-guard / integrity）；`17 + 3 + 1 = 21` |
| §1.1 echo 口径 | `depth_level=basic` 占位、不参与 12/8 | `depth_level=production`（0.1.7）、不参与 17/3；注明 24 仓元数据轴 23/1 |
| §1.2 质量 | `12 个生产级插件全部过故障注入` | `17 个` + 2026-11-30 现场 24/24 覆盖、判据① 23/23 真跑 PASS |
| §2 gate 第 2 行 | `12 个生产级仓…` / `12/12 绿` | `17 个生产级仓…` / `17/17 绿` |
| §3 质量映射 | `M3（12 生产级故障注入）` | `M3（故障注入起步；2026-11-30 已覆盖 17 个生产级）` |
| 文末口径句 | `12 插件过故障注入` | `17 插件过故障注入` |

### 2.4 `docs/ROADMAP.md`

| 位置 | before | after |
| --- | --- | --- |
| §1 范围口径 | `12 个生产级 / 8 个基础级` | `17 个 / 3 个`，指向 CATALOG §6.1 + ADR-0064 |
| §1 v1.0 gate | `（12 生产级 + 8 基础级）` / `12 个生产级…故障注入` | `（17 + 3）` / `17 个` |
| §3 M4 行 | `12 生产级过故障注入` | `17 生产级` |
| §5 总述 / 名单 | 12/8；生产级 12、基础级 8（含 5 仓）；`12/8 任何一档` | 17/3；生产级 17、基础级 3（waf / ssh-guard / integrity）并写明三仓能力边界；`17/3 任何一档` |
| §5 分布 | `基础级升生产级` | `剩余 3 个基础级升生产级` |
| §6 分级 | `12 生产级 + 8 基础级`；`基础级边界用例延 v1.1` | `17 + 3`；注明人日表仍按 2026-11-21 初始 12/8 估算（历史规划基线，不重算） |
| §7.5 M4 退出条件 | `（12 + 8）` / `12 个生产级` | `（17 + 3）` / `17 个` |
| §7.6 M5 目标 / 交付 / 退出 | `8 个基础级升生产级` / `8 个基础级生产级改造（边界用例 + 故障注入）` / `8 基础级全部过故障注入` | 剩余 3 个能力补齐（测试已 24/24，堵点在能力面）/ 全部升生产级（届时 17/3 → 20/0，须同轮全链更新） |
| §8 深度等级行 | M4 `12 生产 / 8 基础验收`；M5 `8 基础升生产` | M4 `12 / 8（M4 时点验收）`；M5 `17 / 3（ADR-0064，5 仓已升，余 3 仓能力边界）` |
| 风险表 v1.1 行 | `8 个基础级…>4 个未升` | 剩余 3 个；失败信号改为「M5 收口仍未升且无复审裁决」 |
| §14 口径 / 表 / 文案 / 路径 | 12/8；基础级 8 仓；`8 个基础级补边界用例` | 17/3；表内 5 仓移入生产级、基础级 3 仓；文案句 17/3；v1.1 路径改为「先补能力边界再升，测试已齐备」 |

### 2.5 `AGENTS.md`

| 位置 | before | after |
| --- | --- | --- |
| §0 v1 定位 | `12 项生产级 / 8 项基础级（边界用例延 v1.1）` | `17 项生产级 / 3 项基础级（能力边界延 v1.1：waf L7 / ssh-guard 宿主授权 / integrity 病毒库，ADR-0064）` |
| G-18 | `存量 8 条按 pending 记 WARN 待裁决` | 清单内已核实存量记 WARN；2026-11-30 已清空、当前 0 条不一致 |
| G-20 | `既有已核实的计数条按 pending 计 WARN 待裁决` | 同上 + 判据①② 23/23 满足（判据① 23 仓真跑 PASS） |

### 2.6 `README.md`（对外文案之一）

| 位置 | before | after |
| --- | --- | --- |
| 「和宝塔 / 1Panel 的关系」段 | `12 项生产级 / 8 项基础级（边界用例延 v1.1）` | `17 项生产级 / 3 项基础级（能力边界延 v1.1）` + ADR-0064 链接 |

> 说明：ROADMAP §14.2 要求 README / 商店首屏 / 安装器三处文案一致；商店首屏与安装器当前无「22 项能力域 / 12 生产级」数字命中（`grep` 于 `web/ internal/ cmd/ config/` 仅命中 `生产级`/`基础级` 标签字典，无计数），本卡只需改 README 这一处文案落点；不新增 UI 变更（G-28 不触发）。

### 2.7 `.agents/LOG/DECISIONS.md`

| 项 | before | after |
| --- | --- | --- |
| 条目数 | 124（`log-check` 实测） | 125；追加 2026-11-30 行：议题 / 6 个选项 / 17/3 裁决 / 5 条依据 / 写域 / 证据 |

## 3. 验收命令与退出码

| # | 命令（cwd=`kore`） | 退出码 | 结果 |
| --- | --- | ---: | --- |
| 1 | `bash scripts/docs-check.sh` | **0** | 5 pass / 1 warn / 0 fail（WARN 为既有行数越界） |
| 2 | `bash scripts/presets-check.sh` | **0** | 8 pass / 0 warn / 0 fail；depth 0 条不一致；判据① 23/23 真跑 PASS |
| 3 | `bash scripts/log-check.sh` | **0** | 8 pass / 0 warn；DECISIONS 125 条 |
| 4 | `git diff --check` | **0** | 无输出 |
| 5 | 残留 grep（见 §5） | 0（有匹配） | 9 行，逐条列理由 |

## 4. `git diff` 范围（只含写域）

```text
docs/DECISIONS/0064-product-grading-17-3.md     新增
docs/DECISIONS/0045-depth-level-convergence.md  §8 追加（+10 行）
docs/V1-GOALS.md                                 口径 / 名单 / gate / 映射
docs/ROADMAP.md                                  口径 / 名单 / gate / M5 / §14 / 风险
AGENTS.md                                        §0 + G-18 + G-20
README.md                                        对外文案一处
.agents/LOG/DECISIONS.md                         追加 1 行
.agents/verify/adr-0064-sync.md                  本报告
```

- 无代码 / 测试 / 边界用例 / 门禁脚本 / 索引仓 / 插件仓改动；`scripts/usability-pending.txt` 的既有 dirty 属他人、未触碰、未提交。
- 未改 `docs/PLUGIN-CATALOG.md`（已是 17/3）、未改 `docs/FEATURE-PARITY.md` / `PLUGIN-MATURITY.md` / `PARITY-GAP.md`（round-closeout 已回写）。

## 5. 旧口径残留 grep（每处理由）

命令：

```bash
grep -rn "12 生产级\|8 基础级\|12 项生产级\|8 项基础级" docs AGENTS.md
```

结果 9 行，全部属「历史 ADR 原文」或「被引原文 / 历史规划快照」，无当前口径文档残留：

| # | 位置 | 文本性质 | 保留理由 |
| ---: | --- | --- | --- |
| 1 | `docs/DECISIONS/0014-v1-scope-and-depth-tiers.md:16` | 2026-11-21 历史 ADR 原文 | **历史 ADR**；ADR-0014 是 12/8 的原始裁决，按 append-only 不改，ADR-0064 已 supersede 其分级前提 |
| 2 | 同上 `:30` | 历史 ADR 原文 | 同上（ADR-0014 正面论证段） |
| 3 | 同上 `:47` | 历史 ADR 内的校验命令示例 | 同上（记录当时的验收命令） |
| 4 | `docs/DECISIONS/0045-depth-level-convergence.md:11` | 2026-11-24 历史 ADR §1.1 标题 | **历史 ADR**；ADR-0045 §8 已追加注记说明被 ADR-0064 supersede，原文按 append-only 保留 |
| 5 | 同上 `:13` | 历史 ADR §1.1 引用 | 同上（引用 CATALOG 当时的 12/8 标题） |
| 6 | 同上 `:67` | 历史 ADR §2 裁决原文 | 同上（「12/8 唯一口径」被 §8 注记明确标为历史） |
| 7 | `docs/PLAN.md:114` | 2026-11-21 Sprint 12 计划快照 | **历史规划快照**；PLAN 是 M0 期（`状态: draft`，更新 2026-11-21）的执行计划，Sprint 12 的 gate 数字属计划时点原文；当前 gate 真源为 ROADMAP §1 / V1-GOALS §2（已 17/3），ADR-0064 §6 已列其为历史上下文 |
| 8 | `docs/MILESTONE-M0.md:95` | M0 里程碑验收记录原文 | **历史里程碑记录**；M0 交付时点的 scope 口径原文，改写会篡改已完成里程碑的验收条件；当前口径见 ADR-0064 / V1-GOALS |
| 9 | `docs/FEATURE-GAP-BACKLOG.md:17` | 引用 `FEATURE-PARITY.md:12` 旧 draft 口径的证据分级注记 | **被引原文上下文**；该行用 2026-11-21 的 draft 矩阵口径说明「是规划，不是实测结果」，不是当前真源；保留以维持证据分级记录的可追溯性 |

- 当前口径文档（V1-GOALS / ROADMAP / AGENTS / README / PLUGIN-CATALOG / FEATURE-PARITY / PLUGIN-MATURITY / PARITY-GAP）**零残留**。
- 若未来要清理历史快照（PLAN / MILESTONE-M0 / BACKLOG），须按「不改写里程碑与历史计划」的纪律另立卡，不在本次 ADR 写域内。

## 6. 提交

| 序 | 提交 | 首行 | 精确路径 |
| ---: | --- | --- | --- |
| 1 | 主提交 `1f4579b03a314346d7df723777435a04cd70535c` | `[agent:adr-0064] docs(decisions): 新增 ADR-0064 产品分级 17/3 并全链同步` | `docs/DECISIONS/0064-product-grading-17-3.md`、`docs/DECISIONS/0045-depth-level-convergence.md`、`docs/V1-GOALS.md`、`docs/ROADMAP.md`、`AGENTS.md`、`README.md`、`.agents/LOG/DECISIONS.md`、`.agents/verify/adr-0064-sync.md` |
| 2 | 回填提交（不 amend） | `[agent:adr-0064] docs(verify): 回填 ADR-0064 主提交 sha` | 本报告 |

- 主提交 sha：`1f4579b03a314346d7df723777435a04cd70535c`（`git show --stat` 核对：8 files changed, 448 insertions(+), 31 deletions(-)，无代码 / 测试 / 脚本 / 索引仓文件）。
- 第 2 条回填提交只改本报告，用于写入第 1 条 sha（自指限制，不 amend、不改历史）；回填提交 sha 用 `git log -1 --format=%H -- .agents/verify/adr-0064-sync.md` 定位。
- 未 push、未打 tag、未 `git add .`；提交前后 `git status --short` 逐条核对只含上述路径。

## 7. 未做项与边界

1. **未改 `PLUGIN-CATALOG`**：其 §6.1 已是 17/3（round-closeout 2026-11-30 回写），本 ADR 只确认并把它升格为可追溯裁决；重复改会造成双写。
2. **未改 `scripts/depth-level-pending.txt`**：头部「8 条裁决落定（8/8 判 basic）」是 2026-11-24 裁决当时的记录，非当前状态；机制（清单内 WARN / 清单外 FAIL）未变、清单已空。脚本属另一写域，是否把它改成历史注记由脚本 owner 另案处理。
3. **未改 PLAN / MILESTONE-M0 / BACKLOG**：历史规划、里程碑记录与证据分级注记，按「不改写历史」保留，理由见 §5。
4. **未改能力面**：`waf` L7、`ssh-guard` 真写宿主、`integrity` 病毒库均属能力裁决，不在本 ADR 范围；本 ADR 只回答「为什么它们不是测试缺口」。
5. **未 push / 未触发 CI**：按任务卡与 G-09 验收分工，推送由 lead 统一处理。
