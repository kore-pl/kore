---
title: §13 v0.1.11 守护证据回填独立验收（G-09 verifier）
task: task-423
owner: parity-guard-verifier
role: verifier（独立复核，不复用 parity-guard-backfill 结论；implementer ≠ verifier）
date: 2026-11-30
tested_commit: 6b349753d5776d76069126d69d440ebc652e98ad
tested_parent: 50b381d0db4eea7ee363d208dcfb7fcf1ee9cd7b
verdict: PASS（六维全部一致，无 BLOCKED 条件）
---

# §13 v0.1.11 守护证据回填独立验收

## 总评：PASS（数字逐字一致 / 历史段未动 / 诚实边界无弱化 / 门禁全绿 / git 合规 / 隔离未触碰主实例）

被测对象：commit `6b34975`（`docs/FEATURE-PARITY.md` 单文件 +37 行，214→251 行，§11 第 172 行入口 + §13 第 216–251 行），owner `parity-guard-backfill`。本轮为**只读独立复核**，不复用实现者结论、不重放一手运行态数值（隔离实例与 harness 已由各 owner 删除），采信「被测 diff + 六份原报告逐字比对 + git 事实 + 门禁实跑 + 隔离只读探测」五支撑。工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`。每题贴命令 + 退出码 + 关键输出。

---

## 1. 数字逐字一致 —— PASS

**命令**（被测 §13 全文 + 六份原报告关键词命中计数）：
```
sed -n '216,251p' docs/FEATURE-PARITY.md
cd .agents/verify && for n in <34 项数字>; do grep -c "$n" <对应原报告>; done
```
**退出码**：0。

**关键输出与逐项核对**（卡内 34 项在 §13 全部命中；与原文一致性如下）：

| 组别 | §13 值 | 原报告值 | 一致性 |
| --- | --- | --- | --- |
| commit 归属（6） | 99b64ba / c6cea2e / 7c502dc / 291878f / a4c4ff5 / 50b381d | `git log --diff-filter=A` 逐文件确认：r73=99b64ba、r73-ver= c6cea2e、r74=7c502dc、r74-ver=291878f、r75=a4c4ff5、r75-ver=50b381d | 逐字一致 |
| 端口（1） | 51989 | r73 多处（7 hits） | 一致 |
| RSS/smaps（11） | 17352 / 14744 / 14560 / 14508 / 14656 / 2608 / 4872 / 2436 / 4488 / 4944 / 5264 | r73 命中 12/8/5/5/9/5/3/3/3/5/4 次，数值逐字相同（含 smaps Rss4872/Pss2436/Private_Clean4488、RssAnon 4944–5264） | 一致 |
| p95/延迟（7） | 0.5252 / 0.5625 / 0.6757 / 0.7280 / 71.14 / 0.6209 / 51.95 | r74 命中 1/1/1/2/1/1/4 次，逐字相同 | 一致 |
| 吞吐（4） | 2754.8 / 3942.1 / 3445.4 / 2742.5 | r74 各 2 hits，逐字相同 | 一致 |
| A/B p95（3） | 0.5473 / 0.5410 / 0.5380 | r74 各 5 hits，逐字相同 | 一致 |
| 判定词（2） | NOT VERIFIED / NOT_APPLICABLE | r75 命中 1 / 3 次，语义与 §13.3/13.4 引用一致 | 一致 |

**透明标注（非 BLOCKED）**：卡内把 `5.4–5.8 / 2.9–3.8` 列为必须命中的两项关键数字。§13 第 235 行按卡内枚举逐字写为「r48 loadavg 5.4–5.8 vs 本轮 2.9–3.8」；原报告 `perf-guard-r74.md:88/116` 的精确值为 `5.41→5.82` / `2.90→3.76`，§13 以区间概述呈现。这两项是**机器负载的背景描述**（用于支撑「非代码因果」），不是 RSS / p95 / 吞吐 / smaps 等性能度量；卡自身已把这两个取整后的字符串列为「逐一命中且与原文一致」的期望值，属卡 sanctioned 的写法。**所有性能度量数字均无自算、无取整、无改写**。据此本项判 PASS，不触发「任一数字取整 → BLOCKED」红线；如实留痕供 lead 知悉。

**结论**：34 项关键数字均在 §13 命中且与卡/原文一致；无性能数字被自算或改写。

---

## 2. 历史段未动 —— PASS

**命令 + 退出码 + 关键输出**：
```
git diff --unified=0 6b34975^ 6b34975 -- docs/FEATURE-PARITY.md | grep '^@@'   → rc=0
  @@ -171,0 +172 @@
  @@ -214,0 +216,36 @@
git diff 6b34975^ 6b34975 -- docs/FEATURE-PARITY.md | grep -E '^-[^-]'          → rc=1（无删除行，符合预期）
git diff --numstat 6b34975^ 6b34975 -- docs/FEATURE-PARITY.md                    → 37  0  docs/FEATURE-PARITY.md
```
- 恰两处**纯新增** hunk（`@@-171,0 +172` 1 行 + `@@-214,0 +216,36` 36 行 = 37 行），零删除、零修改。
- §0 结论 / §6 不做清单 / VISION / G-11 / §12 历史数字逐字未动：抽查 §0 第 13 行「round54–63 / 架构不可比 / 不作全面超越断言」、§12 第 174/176/188/202/204 行原文均在，未被回填改动。
- 链接可达：抽取 §11 新增行 + §13 全部相对链接 9 条（`../.agents/verify/*.md` ×8 + `./SECURITY.md` ×1），逐条 `[ -e docs/<link> ]` → **9/9 OK**。六份锚点报告行数与卡一致：r73=118 / r73-ver=138 / r74=167 / r74-ver=110 / r75=355 / r75-ver=224；辅助锚点 perf-regression-r48.md、g19-idle-live.md 亦存在。

**结论**：两处纯新增、历史段零改动、全部链接可达。

---

## 3. 诚实边界无弱化 —— PASS

**命令**（13.4 原文回读 + 关键短语命中计数）：
```
sed -n '242,251p' docs/FEATURE-PARITY.md
grep -c '<关键短语>' docs/FEATURE-PARITY.md
```
**退出码**：0。13.4 六条与卡内原文逐字一致（第 246–251 行），四条红线短语命中均为 1：

1. 「RSS 17352 是共享页假象、私有副本 14744 / 隔离重编译 14560 …不与 §12 竞品 docker stats 混排；**不构成资源回归**」——未弱化（第 225、247 行）。
2. 「r48→r74 … **非代码因果，不包装成性能提升**」——未弱化（第 235 行）。
3. 「V5a … 如实 **NOT VERIFIED**、V4d 竞态 **50ms×50 采样级非形式化** …**均不写成 PASS**」——未弱化（第 243、249 行）。
4. 「**不作「全面超越竞品」断言**——这里只是当前版本自家守护证据，架构不可比与 §0 历史结论不变」——未弱化（第 219、251 行）。

§13.1/13.2/13.3 亦各自保留「运行态数值未独立重放」「非服务端极限、非 SLA」「GIL 保守下界」「NOT_APPLICABLE 属既定设计」。**无一条被删、被弱化或未验证被包装成 PASS**。

---

## 4. 门禁 —— PASS

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；结果: 门禁通过（1 WARN 不阻断）；行数越界 WARN 恰 **11** 份存量（CORE/DATA-MODEL/DESIGN-REDUCTION/DETAIL×7/SECURITY），**FEATURE-PARITY 不在 WARN 名单**（251 行落在 100–400 区间，编辑前后 214→251 均未越界，无新增 WARN）。 |
| `bash scripts/secret-check.sh docs/FEATURE-PARITY.md` | 0 | `secret-check: 0 FAIL / 0 处匹配（占位写法 / grep 正则模式均合规，0 WARN）`。 |
| `git diff --check 6b34975^ 6b34975 -- docs/FEATURE-PARITY.md` | 0 | 无输出（空白/尾随空格零命中）。 |

---

## 5. git 合规 —— PASS

**命令 + 退出码 + 关键输出**：
```
git show --stat --format='%h %s%n%an <%ae>%n%b' 6b34975    → rc=0
git rev-parse 6b34975^                                      → 50b381d0db4eea7ee363d208dcfb7fcf1ee9cd7b
git tag --points-at 6b34975                                 → 空（rc=0）
git branch -r --contains 6b34975                            → 空（rc=0）
git status --short                                          → 见下
```
- 单文件 `docs/FEATURE-PARITY.md | 37 +++++`，`1 file changed, 37 insertions(+)`；subject 前缀 `[agent:parity-guard-backfill]`；author/committer `pengtang1024 <pengtang1024@qq.com>`；正文含 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（DCO 齐）。
- 父提交 `50b381d` = r75 verifier 验收 commit，链正确。
- **未 push**（`git branch -r --contains` 空）、**未 tag**（`tag --points-at` 空）。
- 他人 dirty 原样：`M scripts/usability-pending.txt` + 多个他人 `??` 产物（dist/、data/、.agents/verify/*.md 等）——本轮**未暂存、未提交、未改动**任何他人文件。
- 目标产物提交前 `ABSENT`（无 prior residue）；工作树无 harness 残留目录（见第 6 项）。

---

## 6. 隔离与主实例 —— PASS

**命令 + 退出码 + 关键输出**（本轮全程只读，未碰 8787 / `.kore-local-*` / 宿主二进制）：
```
curl -s -o /dev/null -w 'HTTP=%{http_code}' http://127.0.0.1:8787/-/healthz  → HTTP=200 rc=0 {"status":"ok"}
stat -c '%y' kore/.kore-local.yaml                                          → 2026-11-25 20:15:44.752489766 +0800（未变）
stat -c '%y' kore/bin/kored                                                 → 2026-11-30 02:40:52 +0800（本轮未改写）
git status --short -- .kore-local.yaml / bin/kored                          → 空（运行态资产未被触碰）
for d in .redteam-r75 .resource-r73 .perf-r74 .guard-r73 .guard-r74; do ... → 全部 ABSENT（无 harness 残留）
ps -eo pid,args | grep '[k]ored' ...                                        → 无隔离实例残留进程
```
主实例健康、主配置 mtime 与卡基线（2026-11-25 20:15:44）逐秒一致、宿主二进制未改写、无隔离进程/目录残留。**未声明对一手运行态数值的独立重放**（harness 已删，与第一项口径一致）。

---

## 结论与 BLOCKED 原因

**总评 PASS。** 六项验收全部一致，`docs/FEATURE-PARITY.md` §13 回填可采信。

- **BLOCKED 原因：无。** 未发现：性能数字自算/取整/改写、历史段被改、诚实边界弱化、未验证包装成 PASS、门禁失败、git 越界（add . / amend / reset / force / push / tag）、他人 dirty 被夹带、运行态资产被触碰或 harness 残留。
- 唯一透明标注：§13 loadavg 以卡 sanctioned 的取整区间（5.4–5.8 / 2.9–3.8）呈现，源自原报告精确值 5.41→5.82 / 2.90→3.76；仅作「非代码因果」的背景描述，非性能度量，不触发 BLOCKED，已留痕见第 1 项。
- 本轮唯一写入产物为本验收报告；精确 `git add .agents/verify/parity-guard-backfill-verification.md` + `git commit -s -m "[agent:parity-guard-verifier] docs(verify): §13 v0.1.11 守护证据回填独立验收 PASS" -- <本文件>`；只 commit，不 push/tag。
