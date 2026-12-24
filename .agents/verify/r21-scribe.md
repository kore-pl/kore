# task-173 验收报告：本轮 4 份真实故障注入验收报告入库（r21-scribe）

> 执行 agent：`[agent:r21-scribe]` · 日期：2026-12-01 · 类型：scribe 收录（报告入库 + 门禁复跑）
> 写域：`.agents/verify/{rnode-real.md, file-real.md, sshg-real2.md, support-real.md, 本报告}`（实际集合与预计不同，按任务卡「先回报再按实际调整」执行，已先回报 lead）
> 纪律：未 push、未 amend、未 `git add .`、未改写历史；一次提交 `[agent:r21-scribe]`

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| ① 收录清单 | ✅ 4 份精确 add 后一次入库（预计 3 份，实际多出 `sshg-real2.md`，先回报后按实际收录） | §1 |
| ② secret-check（G-30） | ✅ 4 份逐份 exit 0、0 FAIL / 0 匹配；断链修复后复核仍 exit 0 | §2 |
| ③ docs-check（G-06 门禁） | ✅ 修复 sshg-real2 一条断链后 exit 0（`5 pass, 1 warn, 0 fail`，WARN 不阻断） | §3 |
| ④ 一次提交 | ✅ `d9227fd7b79adba08cd65556dd5e541573f06c65`，4 文件 402 行，`git show --stat` 核对零夹带 | §4 |
| ⑤ 本报告 | ✅ `.agents/verify/r21-scribe.md`（按历史惯例 scribe 报告不入库，与 r20-scribe 口径一致） | — |

## 1. 收录清单（实际 vs 预计）

| # | 文件 | 任务 | 执行 agent | mtime | 状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | `.agents/verify/rnode-real.md` | task-167 runtime-node 四类故障转真 | rnode-real | 14:38 | 已入库 |
| 2 | `.agents/verify/file-real.md` | task-166 file 仓真实故障注入 | file-real | 14:39 | 已入库 |
| 3 | `.agents/verify/sshg-real2.md` | task-170 ssh-guard disk/cgroup 转真 | sshg-real2 | 14:46 | 已入库（附链接勘误，见 §3） |
| 4 | `.agents/verify/support-real.md` | task-171 discover/process/terminal 三仓真实注入 | support-real | 14:48 | 已入库 |

- 集合判定口径：本轮 = r20-scribe 收口提交（`a1f8edf`，14:10:46）之后产生、且尚未入库的验收报告。
- 差异说明：任务卡预计 3 份，实际本轮未收报告为 4 份——多出 `sshg-real2.md`（task-170，14:46 产出，与前三份同属 ADR-0072 故障转真批次）。已按任务卡「若实际 untracked 集合不同，先回报再按实际调整」回报 lead 后收录。
- 不在收录范围：`rpy-real.md` / `rphp-real.md` 已由各自 agent 自提交（`269214d` / `4872312`）；18 份历史遗留 md 与 r20-scribe.md 非本轮产物（见 §5）。

## 2. secret-check（G-30，逐份）

逐份执行 `bash scripts/secret-check.sh .agents/verify/<file>.md`：

| 文件 | 结果 |
| --- | --- |
| rnode-real.md | exit 0 · `0 FAIL / 0 处匹配` |
| file-real.md | exit 0 · `0 FAIL / 0 处匹配` |
| sshg-real2.md | exit 0 · `0 FAIL / 0 处匹配`（链接勘误后复核仍 exit 0） |
| support-real.md | exit 0 · `0 FAIL / 0 处匹配` |

全仓默认口径（docs/ + .agents/verify/）`bash scripts/secret-check.sh` exit 0。

## 3. docs-check（修复 1 条断链后通过）

- 初跑 FAIL 1 条：`.agents/verify/sshg-real2.md → ../docs/DECISIONS/0072-fault-gate-b.md` 断链——从 `.agents/verify/` 出发少一级 `../`；同批 rnode-real / file-real / support-real 均正确使用 `../../docs/…`。
- 修复：sshg-real2.md 第 2 行 ADR-0072 链接 `../docs/…` → `../../docs/…`；仅动链接、零内容改动；目标 `docs/DECISIONS/0072-fault-gate-b.md` 已在仓内核对存在（14975 字节）。
- 复跑：`docs-check: 5 pass, 1 warn, 0 fail` → **exit 0**（1 WARN 为既有 docs 行数越界清单，不阻断；初跑同批四份报告无其它新增 FAIL/WARN）。

## 4. 提交

- commit：`d9227fd7b79adba08cd65556dd5e541573f06c65`（`main`，未 push / 未 amend）
- message：`[agent:r21-scribe] docs(verify): 收录 rnode/file/sshg-real2/support 四份真实故障注入验收报告（sshg-real2 附 ADR-0072 链接勘误）`
- stat（`git show --stat` 原文）：

```
 .agents/verify/file-real.md    |  71 +++++++++++++++++++++++
 .agents/verify/rnode-real.md   |  98 ++++++++++++++++++++++++++++++++
 .agents/verify/sshg-real2.md   | 107 ++++++++++++++++++++++++++++++++++
 .agents/verify/support-real.md | 126 +++++++++++++++++++++++++++++++++++++++++
 4 files changed, 402 insertions(+)
```

- 方式：提交前 `git status --short <4 路径>` 核对仅含本轮 4 份 → 精确 `git add <4 路径>` → 立刻 `git commit -m … -- <4 路径>`（G-12 提交原子性①②，两步零间隔 + `--` 路径限定双保险）→ `git show --stat` 核对：自己的 4 个文件都在、无夹带；未 `git add .`、未 push、未 amend、未改写历史。

## 5. 未收录遗留（非本轮范围，本卡未动）

- 18 份历史遗留 md（Nov24–Dec1 上午产生，此前各轮 scribe 均未收录）：`deploy-d2` / `deploy-r67` / `e2e-content-write` / `e2e-deploy-write` / `e2e-system-write` / `local-update-plan` / `redis-timeout-msg` / `rel-doc-fix` / `release-batch-plan` / `release-batch-prep` / `release-d2-r80` / `release-inject-verify` / `release-prep-r2` / `release-r67` / `release-r79` / `release-v0112` / `run-user-model`；以及 `r20-scribe.md`（14:11，上一轮 scribe 自身报告——历史 scribe 报告均未入库，沿用惯例不入库）。
- `.agents/verify/screenshots/*.png` 7 份（G-28 截图资产，非本轮 `*.md` 收录范围）。
- 遗留 18 份是否收录/清理属 lead 裁决项，本卡不越界。

## 6. 一句话结论

本轮 4 份真实故障注入验收报告（rnode-real / file-real / sshg-real2 / support-real）逐份 secret-check 零命中、docs-check 修复 1 条断链后 exit 0，一次提交 `d9227fd` 精确入库——4 文件 402 行、零夹带、未 push、未 amend。
