# WAF 产品分级 17/3 → 18/2 执行验收（task-69）

> 状态: draft · 归属: scribe · 更新: 2026-12-01 · 里程碑: M5
> 执行者：`[agent:waf-prod-18]`（architect / scribe，task-69）· 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`
> 判据真源：`docs/PLUGIN-CATALOG.md` §6.1（升级判据原文 `:90`）；裁决：[ADR-0070](../../docs/DECISIONS/0070-waf-product-grade-18-2.md)；审计依据：task-68 `.agents/verify/waf-grading-audit.md`（kore `5551d70`）。
> 契约：只动任务卡声明写域；不改代码 / 测试 / 判据 / 索引仓 / 预设 / 插件仓；不 push、不 amend、不 `git add .`。`kore-plugin-waf/tests/**` 只读复跑，未做任何修改。

## 0. 结论（先给结果）

| 项 | 结果 | 证据 |
| --- | --- | --- |
| ADR | ✅ 新增 `docs/DECISIONS/0070-waf-product-grade-18-2.md`（accepted） | §1；ADR-0064 仅 append §8 注记 |
| 计数 | ✅ 产品分级 18 生产级 / 2 基础级；域计数 20 生产级 + 2 基础级 = 22 | `PLUGIN-CATALOG` §6.1 真源被 `copy-consistency` 解析为 18/2/20 |
| 全链同步 | ✅ 11 个文件（CATALOG / V1-GOALS / ROADMAP / AGENTS / README / FEATURE-PARITY / PARITY-GAP / PLUGIN-MATURITY / EXPECT / ADR / 台账） | §2 逐项 |
| `docs-check` | ✅ exit 0（5 pass / 1 warn / 0 fail；warn 是既有 11 份行数越界，非本次引入） | §4.1 |
| `copy-consistency` | ✅ exit 0（23 pass / 0 warn / 0 skip / 0 fail） | §4.2 |
| `copy-consistency --self-test` | ✅ exit 0（15 个用例全通过，含漂移注入非 0、历史文档排除仍 0） | §4.3 |
| `presets-check` | ✅ exit 0（8 pass / 0 warn / 0 fail） | §4.4 |
| waf 判据①② 复跑 | ✅ 18 顶层 Test / 47 子用例 / 65 RUN / 0 FAIL，exit 0 | §4.5 |
| 活文档旧口径 grep | ✅ 零命中（`17 生产级` / `3 基础级` / `17/3` / `19/3`） | §3 |
| 技术债 | ✅ B1–B3 非阻断登记，附复审触发 | §5 |
| 提交 | 主提交见 §6（`[agent:waf-prod-18]`；不 push / 不 amend / 不 `git add .`） | §6 |

## 1. ADR 要点

**文件**：`docs/DECISIONS/0070-waf-product-grade-18-2.md`（状态 accepted，里程碑 M5）。

- **裁决**：产品分级由 17/3 重定为 **18/2**——生产级 18（原 17 + `waf`）/ 基础级 2（`ssh-guard` / `integrity`），产品插件合计仍 20，`echo` 不参与评级；域计数 **20 生产级 + 2 基础级 = 22 域**。`depth_level` 元数据轴不变（23 production / 1 basic，仅 `integrity`）。
- **① 边界用例**：四类齐备（异常输入 / 并发 / 权限不足 / 资源耗尽），boundary **12 顶层 Test / 31 子用例 / 43 RUN**；在 waf `make check` 的 `go test ./...`、`make race` 与 GitHub/Gitea CI 内执行；kore `presets-check` 判据①对 23 个 production 仓真跑（waf 在内）。
- **② 故障注入**：四类文件齐备（kill / timeout / disk / cgroup），**6 顶层 / 16 子用例 / 22 RUN**；**按项目现行门禁口径满足**（`production-claim-audit.md:56`、`waf-prod-verification.md:49-60` 的先例），**按字面物理口径不满足**——四类共用 `NewFaultError(kind)` 合成错误，无真实 SIGKILL / 超时 / ENOSPC / cgroup 写入；§8 DoD 退避重启未实现。ADR §2.4 把该口径写死，禁止下游写成「真实 kill -9 已通过」。
- **能力面**：ADR-0062 CC 真机 E2E `92b6db1`（rate=2/burst=1，2×200 + 8×503、并发 10×503、disable 恢复 200）；ADR-0068 P1 真机 E2E `85ba5a9`（`p1Enable` 200 / coverage 2/2、sqlmap/Nikto/evil referer 403、`/.git/` `/.svn/` 444、四道门负例零残留、`p1Disable` 恢复 200）；`PARITY-GAP` G02 已闭环（2026-12-01）。
- **supersede 最小范围**：仅 ADR-0064 §2.1 的 waf 行与 §7 复审条件 #1 的「剩余 3 个」计数口径；ADR-0064 §1–§7 其余内容与 ADR-0045 的 supersede 关系不变。
- **被否方案 6 项**：维持 17/3（用旧理由覆盖新证据）、等 B1–B3 全补齐（B2 是内核缺口）、只改 CATALOG（文案门禁必红 / 双口径）、用 depth_level 23/1 替代（两轴不同）、把 ② 写成真实已通过（虚报缺口）、顺带升 ssh-guard / integrity（能力缺口未解）。
- **复审触发 6 条**：B1 真实注入补齐、B2 supervisor 退避落地、B3 L7/P1 进四类套件、其余任一基础级升级、presets/copy 门禁判据变更、production 仓失去 fault/boundary。

## 2. 同步清单（逐文件）

| # | 文件 | 改动 | 复核点 |
| --- | --- | --- | --- |
| 1 | `docs/PLUGIN-CATALOG.md` | §6.1 标题与两张名单表改 18/2（生产级加 `waf`、基础级剩 `ssh-guard`/`integrity`）；口径澄清改 18/2；升级判据句改「剩余 2 个（`ssh-guard` / `integrity`）+ waf 已升（ADR-0070）」；`§1` waf 行等级改「生产级」；`:233` echo 单列改 18/2 | 被 `copy-consistency` 解析为 prod=18 / basic=2 / product=20，标题与名单行自洽 |
| 2 | `docs/DECISIONS/0064-product-grading-17-3.md` | **仅 append §8 追加注记**（不改 §0–§7）：waf 已按 ADR-0070 升 production、§2.1 waf 行与 §7 #1 计数被 supersede、depth 轴不变、下游已同步 | `grep -c '^## 8'` 从 0 → 1；§0–§7 行号与内容未动 |
| 3 | `docs/DECISIONS/0070-waf-product-grade-18-2.md` | 新增 ADR（§0 问题 / §1 证据 / §2 裁决与附条件 / §3 B1–B3 / §4 全链 / §5 检查方法 / §6 被否 / §7 后果 / §8 复审） | `docs-check` 元信息与链接通过 |
| 4 | `docs/V1-GOALS.md` | §1.1 插件计数与名单 18/2、验证列（18+2+1=21）；口径澄清 18/2 与剩余 2 仓；§1.2「18 个生产级全部过故障注入」；§2 gate 表 18/18 绿；§3 覆盖数 18（ADR-0070） | grep 零残留 |
| 5 | `docs/ROADMAP.md` | §1 范围口径与 v1.0 gate 18/2；M4 行 gate；§5 产品插件 20（18+2）与生产/基础级名单、v1.1 目标改剩余 2 个；§6 分级 18/2；§7.5 退出条件；§7.6 目标/交付/退出（18/2 → 20/0）；§8 M5 质量列；风险表「剩余 2 个」；§14 口径、§14.2 三处文案句、§14.3 路径 | grep 零残留 |
| 6 | `AGENTS.md:4` | v1 定位 18 项生产级 / 2 项基础级；能力边界列表删 `waf` L7、保留 `ssh-guard` / `integrity`，链 ADR-0070 + ADR-0064 §8 | `copy-consistency` 扫描 AGENTS.md 通过 |
| 7 | `README.md:62` / `:65` | 两处「17 项生产级 + 3 项基础级」→ 18/2；能力域句补能力边界（`ssh-guard` / `integrity`）与 ADR-0070 链接 | `copy-consistency` 扫描 README 通过 |
| 8 | `docs/FEATURE-PARITY.md` | §0 口径行 20 生产 / 2 基础；§1 原则 5 插件分级 18/2；§2 WAF 行等级改「生产级」并补 ADR-0070（删「升级需另卡」）；§4 计数句 20/2 | `copy-consistency` 以它为能力域真源，覆盖 22 解析通过 |
| 9 | `docs/PARITY-GAP.md` | §0 域计数 20/2、域 vs 插件数、（三处差异）① 真源 18/2 + ADR-0070；§1.1 WAF 行等级「生产级」+ 附条件；§1.1 合计 20/2；G02 补「已按 ADR-0070 升生产级」；G15 历史计数就地注明现为 18/2 / 20/2；§3 第 4 条「基础级 2 域」 | grep 零残留 |
| 10 | `docs/PLUGIN-MATURITY.md` | §0 盘点时刻 / 分级口径 / 当前结论改 18/2；§0.1「真缺」改 CC + P1 已交付；§2 WAF 行版本标「HEAD 0.8.1」、「真缺」改已交付并链 ADR-0070 | grep 零残留 |
| 11 | `scripts/copy-consistency-check.sh` | 头注释（生产级 18 / 基础级 2）；`EXPECT` 的 `prod` 17→18、`basic` 3→2；常量交叉断言文案 22/18/2/20/8/24 | 实跑真源解析 18/2/20，常量断言通过 |
| 12 | `.agents/LOG/DECISIONS.md` | 追加 2026-12-01 裁决行（议题 / 6 个选项 / 裁决 / 5 条依据 / 写域 / 证据），G-23 | 追加 1 行，历史行未改 |
| 13 | `.agents/verify/waf-prod-18.md` | 本报告 | 本文件 |

**未改**（与任务卡一致）：`../kore-plugins/index/plugins.json`（waf 已是 0.8.1 / production）、`presets/*.json`、`market/plugins.js`、任何插件仓代码 / 测试（含 `kore-plugin-waf/tests/**`）、`scripts/presets-check.sh` 判据、历史 ADR 原文、既有 `.agents/verify/` 证据。

## 3. 旧口径 grep 复核

```text
$ grep -rnE "17 ?(项|个)? ?生产级|3 ?(项|个)? ?基础级|17/3|19/3" \
    AGENTS.md README.md docs --include='*.md' \
  | grep -vE '^docs/(DECISIONS|MILESTONE-[^/]+|PLAN)'
ZERO
```

- 范围口径：活文档 = `AGENTS.md` + `README.md` + `docs/**.md`；显式排除 `docs/DECISIONS/*`（ADR append-only，ADR-0064 §8 需引用旧值说明 supersede）、`docs/MILESTONE-*`（时点快照）、`docs/PLAN.md`（历史规划）。
- 被排除的命中均可解释：`docs/DECISIONS/0064-...` 是历史裁决原文 + 本轮 append 注记；`.agents/verify/waf-grading-audit.md` 等是冻结证据；`.agents/LOG/DECISIONS.md` 的 2026-11-30 行是历史裁决记录（按台账 append 纪律不重写）。
- 另核对：`scripts/copy-consistency-check.sh` 内 `17/3` / `生产级 17` / `基础级 3` 零命中；动态「旧口径」字样只出现在脚本头注释的漂移检测说明里（`12 生产级 / 8 基础级`），那是判据描述不是当前计数。

## 4. 门禁命令与退出码

### 4.1 文档门禁

```text
$ bash scripts/docs-check.sh
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
DOCS_EXIT=0
```

WARN 为既有 11 份文档行数越界（`CORE.md` / `DATA-MODEL.md` / `DESIGN-REDUCTION.md` / 7 份 `DETAIL*.md` / `SECURITY.md`），非本次引入。

### 4.2 文案一致性

```text
$ bash scripts/copy-consistency-check.sh
[OK] 真源 CATALOG §6.1：生产级 18 / 基础级 2 / 产品插件 20（标题、名单行、澄清句自洽）
[OK] 真源 FEATURE-PARITY 口径行：覆盖 22 项能力域
[OK] 常量交叉断言：22/18/2/20/8/24 与真源一致（常量仅交叉核对，不参与兜底）
copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail
COPY_EXIT=0
```

### 4.3 文案门禁自测

```text
$ bash scripts/copy-consistency-check.sh --self-test
[OK] self-test clean: exit=0（期望 0）
[OK] self-test drift-prod / drift-basic / drift-domains-legacy / drift-product /
     drift-presets / drift-store / drift-agents-repos / drift-detail-lang /
     drift-resource-model / drift-settings-product: exit=1（期望 非 0）
[OK] self-test excluded-history: exit=0（期望 0）
[OK] self-test parse-fail: exit=1（期望 非 0）
[OK] self-test missing-target: exit=0（期望 0）
[OK] self-test 全部通过：干净副本 exit 0；漂移 / 真源缺失均非 0；目标缺失 SKIP 不阻断；历史文档（MILESTONE/PLAN/ADR）显式排除仍 exit 0
SELFTEST_EXIT=0
```

### 4.4 预设一致性

```text
$ bash scripts/presets-check.sh
presets-check: 8 pass, 0 warn, 0 fail
PRESETS_EXIT=0
```

含 8 个预设逐项 + 索引↔仓库 depth 一致（0 条不一致）+ 判据① 23 个 production 仓 `go test ./tests/boundary/` 真跑。

### 4.5 waf 判据①② 直接复跑（只读）

```text
$ cd ../kore-plugin-waf && GOWORK=off GOCACHE=/tmp/gc18 GOTMPDIR=/tmp/gt18 \
    go test -count=1 -v ./tests/boundary/... ./tests/fault/...
top-level PASS = 18
subtest RUN    = 47
RUN total      = 65
FAIL           = 0
EXIT=0
```

分布：boundary 12 顶层 / 31 子用例 / 43 RUN；fault 6 顶层 / 16 子用例 / 22 RUN。与 task-68 审计 §2/§3 的计数一致。**未修改任何测试文件**（只读执行）。

## 5. 技术债登记（B1–B3，非阻断）

| 编号 | 内容 | 为什么不阻断本次 | 复审触发 |
| --- | --- | --- | --- |
| B1 | ② 是合成错误标签（四类共用 `NewFaultError(kind)`），无真实 SIGKILL / 超时 / ENOSPC / cgroup 写入 | 项目现行门禁口径为「四类齐备 + 实跑 PASS + 进 CI」，且已有 `production-claim-audit.md` / `waf-prod-verification.md` 先例；字面缺口已在 ADR §2.4 / §3.1 如实披露 | 真实注入进入 `tests/fault/` → ADR §8 #1 |
| B2 | `PLUGIN-CATALOG` §8 DoD「kill -9 后按退避重启；`failed` 不无限重拉」在 kore supervisor 未实现、fault 未断言（`view.go:30` / `manager.go:8-9` / `instance.go:27` / `MILESTONE-M1.md:106`） | 内核级缺口，不在 waf 写域；不能作为单仓升级前置 | supervisor M1-12/13 落地 + fault 补断言 → ADR §8 #2 |
| B3 | `waf.l7.*` / `waf.l7.p1*` 未纳入 boundary/fault 四类套件（`tests/fault/helper_test.go:107-116` 只覆盖 status/rules/logs/toggle） | 新能力面由 `l7_test.go` / `p1_test.go` 单测 + 真机 E2E 覆盖，属覆盖增强而非判据造假 | L7/P1 进四类套件 → ADR §8 #3 |

另记非阻断观察（不改变门禁结论）：① 并发只覆盖读 / 拒绝路径（单写者契约）；② 资源耗尽用 mock `Stat` 尺寸；③ waf CI 触发面为 tag / 手动；④ fuzz 只跑 seed corpus；⑤ 前端无自动化单测（靠截图与行为脚本）；⑥ `PLUGIN-MATURITY` WAF 行版本列为 11-23 历史快照（0.5.4），本轮只就地标注 HEAD 0.8.1，不逐条回填。

## 6. 提交

- 主提交：**`2289f983f09cfe0f35864a7f7444306ad45f0df1`** — `[agent:waf-prod-18] docs(decisions): WAF 产品分级 17/3→18/2（ADR-0070，附 B1–B3 技术债）`（13 files changed, 425 insertions(+), 56 deletions(-)）。
- 本报告与主提交同批落盘；紧随的 `[agent:waf-prod-18] docs(verify): 回填主提交 sha` 只回填本节 sha，不动其它文件（按 ADR-0064 同款做法，不用 `--amend` 改写历史）。
- 未 push、未 amend、未 `git add .`；提交用临时索引（`GIT_INDEX_FILE`）只含本卡声明文件，未夹带工作区其它未跟踪产物（`dist/`、其它 `.agents/verify/*.md`、`data/` 等）。

## 7. 边界与未做

- 未改任何代码 / 测试 / 判据 / 索引仓 / 预设 / 插件仓；未触碰 `.kore-local*` 运行态（G-29 未触发：本轮无运行实例操作）。
- 未跑完整 `make check`（21 段，含 24 仓 race、交叉编译等，超出本卡范围）；本卡只跑与本次改动直接相关的 4 个门禁 + waf 判据①② 复跑。
- 未做真实故障注入实验（B1 是「测试缺实现」的事实，不是跑一次就能补）。
- 未 push / 未开 PR / 未动远端。
