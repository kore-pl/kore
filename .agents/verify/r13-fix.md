# r13 修补验收报告（task-117）

> 执行 agent：`[agent:r13-fix]` · 日期：2026-12-01 · 类型：文档修补 + 门禁复核（非只读审计）
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`（`kore` 分支 `main`；`kore-plugin-db-mysql` 分支 `develop`）
> 写域：`kore/.agents/verify/dbmysql-real.md`、`kore/.agents/verify/r13-fix.md`、`kore-plugin-db-mysql/README.md`、`kore-plugin-db-mysql/CONTRIBUTING.md`
> 纪律：未 push、未 amend、未 `git add .`；未改门禁脚本、未放宽任何断言、未删证据；db-mysql 1 次任务提交，kore 侧任务提交 + 仅限本文件的证据修正提交（清单 `git log --oneline 65e7276..HEAD`，§6 如实披露）。

## 0. 结论

| 项 | 结论 | 证据 |
| --- | --- | --- |
| 5 处修改 | ✅ 全部落地，无扩面 | §1 |
| docs-check | ✅ exit 0，断链 0 | 1,725 条相对链接全部可达；0 fail / 1 既有 WARN（§3） |
| store-check | ✅ exit 0，**0 warn** | 24 pass / 0 fail / 0 warn（修改前 4 warn） |
| copy-consistency | ✅ exit 0 | 23 pass / 0 warn / 0 skip / 0 fail（修改前后同） |
| git diff 写域 | ✅ 仅 4 个写域文件 | §4 |
| 提交 | ⚠️ db-mysql 1 次；kore 任务提交 + 证据修正提交（清单 `git log --oneline 65e7276..HEAD`；未 amend / 未 reset，§6） | §4、§6 |

**一句话**：证据文件断链与 db-mysql 4 条 `DOC_VERSION_DRIFT` 同轮清零，三门禁全绿；5 处之外零改动。

## 1. 5 处 before / after

1. `kore/.agents/verify/dbmysql-real.md:7`（ADR-0072 链接补一层 `../../`）
   - before：链接目标 `docs/DECISIONS/0072-fault-gate-b.md`（相对 `.agents/verify/` 少一层上跳）
   - after：链接目标 `../../docs/DECISIONS/0072-fault-gate-b.md`

2. `kore-plugin-db-mysql/README.md:159`（构建验收代码块中的 dist 示例）
   - before：``tar -tzf dist/db-mysql-0.5.3.tar.gz | head -1   # info.json``
   - after：``tar -tzf dist/db-mysql-0.6.2.tar.gz | head -1   # info.json``

3. `kore-plugin-db-mysql/README.md:203`（发布产物行）
   - before：``- **发布产物**：`make dist` → `dist/db-mysql-0.5.3.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。``
   - after：``- **发布产物**：`make dist` → `dist/db-mysql-0.6.2.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。``

4. `kore-plugin-db-mysql/CONTRIBUTING.md:29`（构建与验证表 `make dist` 行）
   - before：``| `make dist` | 打包 `dist/db-mysql-0.5.3.tar.gz` 与同名 `.sha256` |``
   - after：``| `make dist` | 打包 `dist/db-mysql-0.6.2.tar.gz` 与同名 `.sha256` |``

5. `kore-plugin-db-mysql/CONTRIBUTING.md:47`（发版步骤第 4 条 dist 产物）
   - before：``4. `make dist` 产出 `dist/db-mysql-0.5.3.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。``
   - after：``4. `make dist` 产出 `dist/db-mysql-0.6.2.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。``

**真源核对**：`kore-plugin-db-mysql/info.json` 与 `manifest.json` 版本均为 `0.6.2`，`dist/db-mysql-0.6.2.tar.gz` 已在库（2026-12-01 06:52），本次只改文档示例、未动制品。

## 2. grep 证据（修改后）

```text
$ grep -n "docs/DECISIONS/0072" kore/.agents/verify/dbmysql-real.md
7:> 判据：... 执行口径 [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1（四类硬检查 + 合成登记 + 实跑）。

$ grep -n "dist/db-mysql-0\.6\.2\.tar\.gz" kore-plugin-db-mysql/README.md kore-plugin-db-mysql/CONTRIBUTING.md
README.md:159:tar -tzf dist/db-mysql-0.6.2.tar.gz | head -1   # info.json
README.md:203:- **发布产物**：`make dist` → `dist/db-mysql-0.6.2.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。
CONTRIBUTING.md:29:| `make dist` | 打包 `dist/db-mysql-0.6.2.tar.gz` 与同名 `.sha256` |
CONTRIBUTING.md:47:4. `make dist` 产出 `dist/db-mysql-0.6.2.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。
```

`dist/<id>-<ver>.tar.gz` 漂移引用已清零（store-check 口径），见 §5 关于 `CONTRIBUTING.md:46` tag 示例的范围说明。

## 3. 门禁实跑（修改前 → 修改后）

| 门禁 | 命令 | 修改前 | 修改后 | 结论 |
| --- | --- | --- | --- | --- |
| docs-check | `bash scripts/docs-check.sh`（在 `kore`） | **exit 1**：`[FAIL] 相对链接断链 1 条（共检查 1725 条）`，断链 `.agents/verify/dbmysql-real.md → docs/DECISIONS/0072-fault-gate-b.md` | **exit 0**：`[PASS] 检查 1725 条相对链接，全部可达`；`结果: 门禁通过（1 WARN 不阻断）` | ✅ |
| store-check | `bash scripts/store-check.sh`（在 `kore`） | **exit 0**：`24 pass, 0 fail, 4 warn`，4 条 `DOC_VERSION_DRIFT db-mysql info=0.6.2 doc=0.5.3`（README:159/203、CONTRIBUTING:29/47） | **exit 0**：`24 pass, 0 fail, 0 warn`；DIST `240 一致 / 0 缺件跳过 / 27 索引未收录跳过` | ✅ |
| copy-consistency | `bash scripts/copy-consistency-check.sh`（在 `kore`） | **exit 0**：`23 pass, 0 warn, 0 skip, 0 fail` | **exit 0**：`23 pass, 0 warn, 0 skip, 0 fail` | ✅ |

修改后关键原文：

```text
[PASS] 检查 1725 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）
[WARN] 行数越界 11 份（WARN，不阻断）
结果: 门禁通过（1 WARN 不阻断）          # docs-check，exit 0

store-check: 24 pass, 0 fail, 0 warn      # exit 0
DIST 检查(按 dist 文件计): 240 一致 / 0 缺件跳过 / 27 索引未收录跳过

copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail   # exit 0
```

docs-check 的 1 条 WARN 为 11 份 `docs/*.md` 行数越界（既有，修改前同样存在），非本轮引入；本卡验收口径为「exit 0 + 断链 0」，已满足。

## 4. 提交（db-mysql 1 次；kore 任务提交 + 证据修正提交；均未 push / 未 amend / 未 `git add .`）

| 仓 | 分支 | commit | message | 提交文件 |
| --- | --- | --- | --- | --- |
| `kore-plugin-db-mysql` | `develop` | `b5d7c73b60678f9931c28c4d73dca1d503d8126c`（父 `808df5e`） | `[agent:r13-fix] docs(db-mysql): README/CONTRIBUTING 版本示例对齐 0.6.2（task-117）` | `README.md`、`CONTRIBUTING.md`（2 files, 4 insertions / 4 deletions） |
| `kore` | `main` | `ff29b06`（任务提交：断链修复 + 报告初版）之后追加仅限本文件的证据修正提交（`2989fb7`、`e80fc14` 及本文件所在提交；完整清单 `git log --oneline 65e7276..HEAD`） | 均以 `[agent:r13-fix]` 开头；原因见 §6 | 任务提交：`.agents/verify/dbmysql-real.md` + `.agents/verify/r13-fix.md`；证据修正提交：仅 `.agents/verify/r13-fix.md` |

- db-mysql 提交后 `git status --short` 为空；`git show --name-only` 仅 `CONTRIBUTING.md` / `README.md`，未夹带他人改动。
- kore 提交采用临时索引（`GIT_INDEX_FILE` + `read-tree HEAD` + `update-index --add <两个写域文件>`），不碰共享暂存区；提交后以 `git show --name-only` 核对仅含上述 2 个文件。
- 两仓均未 push；未使用 `--amend` / `reset` / `rebase`；未执行 `git add .`。

## 5. 边界与残余

- **`CONTRIBUTING.md:46` 的 `打 tag v0.5.3`（tag 示例）保持未改**：store-check 的 `DOC_VERSION_DRIFT` 正则只扫 `dist/<id>-<ver>.tar.gz`，该行不在判据内；同时任务卡明确「只改 5 处」且未枚举该行，按范围纪律不扩面。若需与 dist 示例一并对齐为 `v0.6.2`，建议另开卡处理。
- 本卡未跑 `make check` 全量（21 段、约 320s）：验收清单只要求上述三门禁；如需全量回归，另行派发 verifier 执行。
- 未修改任何门禁脚本、测试、评分资产；未写长期 memory；未 push。

## 6. kore 第二次提交的原因（如实披露）

报告初版（`ff29b06`）有两处缺陷，均在 `r13-fix.md` 内，故只能追加**仅限本文件**的证据修正提交（未 amend / 未 reset / 未改写历史，符合仓库 `AGENTS.md` 与任务卡「不 amend」）：

1. **链接扫描误判**：初版把 before 的完整链接字面串放进行内代码；`docs-check` 的链接提取只跳过 ``` / ~~~ 围栏代码块、不跳过行内代码，把历史证据当成活链接检查，导致 `断链: .agents/verify/r13-fix.md → docs/DECISIONS/0072-fault-gate-b.md`（1,727 条中 1 条，exit 1）。修正（`2989fb7`）：before / after 改为纯目标路径，断链归零。
2. **提交次数表述与实际不符**：初版写「两仓各一次提交」，而实际 kore 已追加提交。修正（`e80fc14` 及本文件所在提交）：改为可复核的 `git log --oneline 65e7276..HEAD` 清单，不再硬编码次数。

两处修正均不涉及 5 处之外的产品 / 文档内容。**任务卡「两仓各一次提交」在 kore 侧未达成**（db-mysql 侧达成）：为保持证据准确追加了仅限本文件的修正提交，且未用 amend / reset 掩盖；特此披露。
