# task-92 rel-doc-fix · 0.1.15 两处口径修正执行证据

> 执行者：`rel-doc-fix`（scribe）· 时间 2026-12-01 03:40–03:50 +08 · 任务 `task-92`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`（git 根，分支 `main`，基线 HEAD `8d206e9`）
> 写域：`CHANGELOG.md`、`docs/RELEASE-NOTES-0.1.15.md`、`.agents/verify/rel-doc-fix.md`
> 口径：只改两处文案，命令 + 退出码 + 精确文件清单全部实跑；未 push、未 amend、未 `git add .`、未碰运行态资产与他人未提交改动。

## 1. 两处改动（before → after）

| # | 文件:行 | before | after |
| --- | --- | --- | --- |
| 1 | `CHANGELOG.md:6` | `## [0.1.15] - 2026-11-30` | `## [0.1.15] - 2026-12-01` |
| 2 | `docs/RELEASE-NOTES-0.1.15.md:22` | 三个插件（site / waf）的 `root_actions` 与 `requires_kore` 强绑定 | 两个插件（site 0.10.2 / waf 0.9.0）的 `root_actions` 与 `requires_kore` 强绑定 |

改动依据：

- 日期按实际发版日 2026-12-01（本报告生成时点为 2026-12-01，发布说明元信息 `更新: 2026-12-01`、ADR-0070 accepted 亦为 2026-12-01）。
- 插件数量以发布说明 §2 版本矩阵为真源：本窗口只有 `kore-plugin-site 0.10.2` 与 `kore-plugin-waf 0.9.0` 两个插件发版；`kore-plugins` 只是静态索引（不发插件 tag）、`pkg/pluginapi` 是 SDK，均非插件。原「三个插件」多算一个，且未写版本。
- 同文件其余「三」均指内容策略 / 受控写类目 / 校验器 / 策略常量（§3.1、§3.2、§5.7），与插件数量无关，未改；全文无第二处插件数量错写（`grep -n "三个插件"` 改后 0 命中，且无「三插件」「site / waf / xxx」类表述）。

## 2. 验收命令（真实执行 + 退出码）

改前基线（未改动时，用于排除既有失败）：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail` |
| `bash scripts/copy-consistency-check.sh` | 0 | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |

改动后（提交前工作区，即提交内容本身）：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）` |
| `bash scripts/copy-consistency-check.sh` | 0 | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |

## 3. 提交（精确路径，一步到位）

- 提交前 `git diff --cached --stat` 为空、`git status --short` 仅 `M CHANGELOG.md` / `M docs/RELEASE-NOTES-0.1.15.md`。
- 命令（`-- <精确路径>` 即 `--only`，不经过 `git add`）：

  ```
  git commit -m "[agent:rel-doc-fix] docs(release): 修正 0.1.15 发版日期与发布说明插件口径" \
    -- CHANGELOG.md docs/RELEASE-NOTES-0.1.15.md
  ```

- EXIT=0 → `[main 4fc53c5] ... 2 files changed, 2 insertions(+), 2 deletions(-)`
- commit sha：`4fc53c5da4eac1eaac51a03ab70a025c5be7617c`（短 sha `4fc53c5`，父 `8d206e92c6a996c64f48f626877209e46623ae60`）
- `git diff-tree --no-commit-id --name-only -r HEAD` → 仅两行：`CHANGELOG.md`、`docs/RELEASE-NOTES-0.1.15.md`
- 提交后 `git diff --stat` 为空（工作区与 HEAD 一致，无散落改动）。

## 4. 边界与状态

| 项 | 实测 |
| --- | --- |
| push | 未 push：本地 `main` 相对 `origin/main` 的 ahead 由 150（`8d206e9` 时）变为 151（本提交 +1）；`origin/main` 停在 `acdd6cb`，本任务未产生任何推送 |
| amend / reset / rebase | 未执行（历史未改写） |
| `git add .` | 未执行；提交用 `git commit -- <两路径>` |
| 运行态资产（`.kore-local*` / `bin/kored` / 8787） | 未触碰 |
| 他人未提交改动 | 基线中既有 `??`（`.agents/verify/*.md`、`dist/*.tar.gz` 等）与 `M scripts/usability-pending.txt` 原样保留，未被本次提交带走 |
| 本报告 | 保留为未跟踪文件，**未 commit**——保证 `4fc53c5` 的 diff 严格只含上述两文件 |

## 5. 最终状态复跑（本报告落盘后）

`.agents/verify/rel-doc-fix.md` 会被 `docs-check` 纳入「证据相对链接」检查（scripts/docs-check.sh 3/6 段证据范围），故在本报告落盘后对最终工作区状态再跑一次：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；证据计数 566 份（协作树含其他 agent 的 verify 文件，此为本次运行快照），`检查 1702 条相对链接，全部可达` |
| `bash scripts/copy-consistency-check.sh` | 0 | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |

本条追加仅为文字记录，不含 markdown 链接；`grep -oE '!?\[[^]]*\]\([^)]*\)' .agents/verify/rel-doc-fix.md` 0 命中，故上述链接检查结论对追加后的文件仍成立。两个改动的目标文件自 `4fc53c5` 提交后未再改写。

## 6. 结论

两处口径已按实际事实修正：CHANGELOG 0.1.15 日期 = 2026-12-01；发布说明插件数量 = 两个（site 0.10.2 / waf 0.9.0）。两条验收命令在改前与改后均 `exit 0`，提交 `4fc53c5` 只含 `CHANGELOG.md` 与 `docs/RELEASE-NOTES-0.1.15.md`。
