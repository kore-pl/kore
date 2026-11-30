> 状态: done · 归属: scribe（round3-docs） · 更新: 2026-11-30 · 里程碑: R3

# round3-doc-sync · P2-1 判据名同步 + `--scenario` 事实 + ui-shot 深链用法（task-47）

- 执行者：`round3-docs`（scribe）· 任务卡 task-47 · 2026-11-30
- 依据：AGENTS.md §0（G-06 同检查点文档同步）、[round3-mech-verification.md](./round3-mech-verification.md) P2-1、[ui-shot-fix.md](./ui-shot-fix.md) §2/§7-2、[install.go](../../cmd/kored/install.go) 的 `printInstallUsage`、[store-check.sh](../../scripts/store-check.sh) 的 `DOC_FILES` / `DOC_VERSION_DRIFT`
- 口径：**只改文案 / 注释，不改行为**；历史 ADR 不动；未 push / 未 amend / 未 `git add .`

## 0. 结论先行

| 项 | 结果 |
| --- | --- |
| 判据名同步 5 处 | **5/5**（`AGENTS.md:53`、`.agents/QUALITY-GATES.md:50/:71`、`Makefile:410/:573`） |
| `--scenario` 旧文案 | **清零**：`install.go:225` usage 补事实 + `main.go:93` 顶层帮助同步 |
| RUNBOOK §8 | 补 `--scroll-to` 与 `?section=` 深链：2 条示例 + 选项表 3 行 + 行为说明 + exit 6 文案 |
| PARITY-GAP | **无冲突，未改**（全文无该判据描述） |
| 验收门禁 | build / docs-check / copy-consistency 全 **exit 0**；store-check `--self-test` 3/3 |
| 旧名 grep | 活文档 / 代码 **0 命中**；仅历史台账 / ADR / 冻结证据 / 测试反断言保留（§5） |
| 变更提交 | `798dbd69209870b8f07ff26ee64b465f7b1ea8ff`（6 files, +19/−10） |

## 1. 判据名：`README_VERSION_DRIFT` → `DOC_VERSION_DRIFT`（README + CONTRIBUTING）

**事实来源**：[store-check.sh](../../scripts/store-check.sh) `:222` `DOC_FILES = ("README.md", "CONTRIBUTING.md")`；`:474-499` 逐文档逐行扫描并输出 `DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)`；`:139-171` 为 `--self-test` 正/反例。`78c4042` 已改脚本，P2-1 指出 5 处判据文档仍是旧口径。

| # | 位置 | Before | After |
| --- | --- | --- | --- |
| 1 | [AGENTS.md](../../AGENTS.md):53（G-17 检查方式） | README **全文** … WARN `README_VERSION_DRIFT` 带行号 | README / CONTRIBUTING **全文** … WARN `DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)` |
| 2 | [QUALITY-GATES.md](../QUALITY-GATES.md):50（G-17 判据 ⑦） | README **全文** … `README_VERSION_DRIFT <id> info=<ver> readme=<ver> (line N)`；README 内解析不出…SKIP | README / CONTRIBUTING **全文** … `DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)`；某文档解析不出…该文档 SKIP |
| 3 | [QUALITY-GATES.md](../QUALITY-GATES.md):71（严重级别裁决） | 2026-11-24 快照 `1 warn` = `README_VERSION_DRIFT logs` | 同一快照事实改写为「`logs` 的文档版本漂移（现判决码 `DOC_VERSION_DRIFT`）」，历史数值不变 |
| 4 | [Makefile](../../Makefile):410（`make help` 说明） | README 全文 … WARN，README_VERSION_DRIFT，带行号 | README / CONTRIBUTING 全文 … WARN，DOC_VERSION_DRIFT，带 file:line |
| 5 | [Makefile](../../Makefile):573（`make check` 14/21 回显） | README 全文 … WARN，README_VERSION_DRIFT，带行号 | README / CONTRIBUTING 全文 … WARN，DOC_VERSION_DRIFT，带 file:line |

**未改**：`.agents/HANDOFF.md:624` 属历史台账（P2-1 明示「可保留」）；ADR 与 `.agents/verify/` 冻结证据按「历史文档不改」留痕；`scripts/store-check.sh` 行为零改动。

## 2. `--scenario` usage / 注释 → 事实

**事实来源**：`cmd/kored/install_scenario.go`（离线批量、需停服、摘要三档 fail-closed，ADR-0067）；[install.go](../../cmd/kored/install.go)`:63` flag 说明与 `:89` 注释已表述「不要求 --sha256」。

| 位置 | Before | After |
| --- | --- | --- |
| [install.go](../../cmd/kored/install.go):225（`printInstallUsage`） | `--scenario` 场景预设离线批量安装：读 `presets/<id>.json`，按依赖序安装；摘要优先取索引 `id@version`，其次包旁 `.sha256`，缺失即拒绝；需先停服（CLI 独占 `state.db`） | `--scenario` 场景预设离线批量安装（**已实现**）：…缺失即拒绝（**不要求显式 `--sha256`**）；需先停服（CLI 独占 `state.db`） |
| [main.go](../../cmd/kored/main.go):93（`printUsage` → `kored help`） | `install 安装插件（--package 单包安装；--scenario 场景预设未实现，M2）` | `install 安装插件（--package 单包安装；--scenario 场景预设离线批量，需先停服）` |

**写域边界说明**：任务卡第 2 条点名 `cmd/kored/install.go`，该文件在 `78c4042` 后已无「未实现，M2」；唯一残留旧文案在 `cmd/kored/main.go:93` 顶层 `kored help` 子命令摘要（同一 usage 面，但不在 `install.go`）。为满足验收「grep 旧名零命中」，**最小改这一行帮助字符串**（零行为变更）；`cmd/kored/install_test.go:363/387/388` 的旧字符串是**反断言**（断言帮助文案不得包含旧桩文案），不改。

## 3. RUNBOOK §8：`--scroll-to` 与 `?section=` 深链

**事实来源**：[ui-shot.sh](../../scripts/ui-shot.sh)`:34`（`--scroll-to` 帮助）、`:298-332`（路由断言按 `?` 前路由键、从查询串取 `section=`、等 tab 激活 + 面板渲染、移动端未给 `--scroll-to` 时自动滚到含 `--expect-text` 的 `section.panel`）；[ui-shot-fix.md](./ui-shot-fix.md) §2 修复点 2/3。

**Before**：[RUNBOOK.md](../../docs/RUNBOOK.md) §8 只有 `--route <hash id>` 与 `--expect-text`；无分区深链、无滚动选项；exit 6 仅写「路由不存在、落到登录页」。

**After**（`docs/RUNBOOK.md:259-284`）：

- 新增 2 条示例：`--route 'security/network?section=waf'`（分区深链）与 `--scroll-to '.waf-l7-status'`（移动端显式滚动）；
- 选项表：`--route` 补深链写法与两个等待条件；`--expect-text` 补移动端自动滚面板；新增 `--scroll-to <sel>` 行（优先级高于自动定位）；
- 新增「分区深链与滚动」段：查询串不参与路由键比较、`.kore-section-tabs [data-sub="<id>"][aria-selected="true"]` + `.kore-sections .kore-hub-body` 就绪、exit 6 语义、手机 390×844 非 full-page 必须滚动；
- exit 6 文案补「分区未激活 / 面板未渲染」。

## 4. PARITY-GAP / QUALITY-GATES 冲突核对

- `.agents/QUALITY-GATES.md`：2 处冲突按 §1 最小修正（仅该 2 行，未改判据本身）。
- `docs/PARITY-GAP.md`：`grep -n 'G-17\|store-check\|README_VERSION_DRIFT\|DOC_VERSION_DRIFT' docs/PARITY-GAP.md` **无命中**，不含该判据描述 → **未改**（最小修正原则）。
- 无新增 / 删除门禁，无 WARN 级别变化（store-check 仍 WARN 级、单跑 FAIL 才 exit 1）。

## 5. 验收证据（命令 + 退出码）

| # | 命令 | exit | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOCACHE=/tmp/gocache-docs3 go build ./...` | **0** | 无输出 |
| 2 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`（1 WARN 为既有 11 份文档行数越界，与本卡无关；改动前后一致） |
| 3 | `bash scripts/copy-consistency-check.sh` | **0** | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |
| 4 | `bash scripts/store-check.sh --self-test`（附加） | **0** | `[PASS]` 正例 + CONTRIBUTING 反例 + README 反例；`store-check self-test: 3 pass, 0 fail` |
| 5 | `bash scripts/store-check.sh`（附加，24 仓） | **0** | `store-check: 24 pass, 0 fail, 0 warn`；输出 1 处 `DOC_VERSION_DRIFT`（帮助文本）、**0 处** `README_VERSION_DRIFT` |
| 6 | `make -n store-check`（Makefile 解析） | **0** | 无输出 |
| 7 | `gofmt -l cmd/kored/install.go cmd/kored/main.go` | **0** | 无输出（无格式漂移） |
| 8 | `GOCACHE=/tmp/gocache-docs3 go test ./cmd/kored -run 'TestInstallUsageMarksScenarioOfflineBatch\|TestRunScenarioInstallOfflineBatch' -count=1` | **0** | `ok github.com/pengtang1024/kore/cmd/kored` |
| 9 | `git diff --check` | **0** | 无输出 |

### 旧名 grep（零命中判据）

活文档 / 代码范围 = `AGENTS.md`、`.agents/QUALITY-GATES.md`、`Makefile`、`cmd/kored/install.go`、`cmd/kored/main.go`、`docs/`：

```text
$ grep -rn 'README_VERSION_DRIFT' AGENTS.md .agents/QUALITY-GATES.md Makefile cmd/kored/install.go cmd/kored/main.go docs/
（无输出，rc=1）
$ grep -rn '场景预设未实现\|--scenario 未实现' AGENTS.md .agents/QUALITY-GATES.md Makefile cmd/kored/install.go cmd/kored/main.go docs/
（无输出，rc=1）
```

全仓剩余命中（历史 / 反断言，按任务卡「历史 ADR 允许」保留，逐条说明）：

| 文件 / 行 | 命中 | 处置 |
| --- | --- | --- |
| `.agents/HANDOFF.md:624` | `README_VERSION_DRIFT` | 历史交接台账，P2-1 明示可保留；不改写 |
| `.agents/verify/*.md`（release-exec / repo-audit-r2 / round3-mech-verification / mech-debts 等） | `README_VERSION_DRIFT` 或旧 `--scenario` 文案 | 冻结证据，记录当次事实；不改写 |
| `docs/DECISIONS/0040-plugin-ui-distribution.md:40`、`0063-package-signature-verification.md:96` | `--scenario` 未实现（历史时点陈述） | ADR 只追加不重写，「历史 ADR 不动」；本轮未改 |
| `cmd/kored/install_test.go:363/387/388` | `--scenario 未实现，M2` 等 | **测试反断言**（断言帮助文案不得包含旧桩文案），保留才有回归价值 |

## 6. 提交与工作区

- 实现提交：`798dbd69209870b8f07ff26ee64b465f7b1ea8ff`（`798dbd6`），首行 `[agent:round3-docs] docs(quality): 同步 DOC_VERSION_DRIFT 判据名与 --scenario 事实（task-47）`；6 files, +19/−10。
- 文件清单：`AGENTS.md`、`.agents/QUALITY-GATES.md`、`Makefile`、`cmd/kored/install.go`、`cmd/kored/main.go`（usage 字符串，写域边界见 §2）、`docs/RUNBOOK.md`。`docs/PARITY-GAP.md` 经核对无冲突、未改；`.agents/verify/round3-doc-sync.md` 为本报告。
- 提交方式：`git commit -m … -- <6 个精确路径>`（一步到位，未 `git add .`）；提交前 `git diff --cached` 为空、`git status --short` 仅本卡 6 个 tracked 修改。
- 本报告提交：紧随其后的 `docs(verify)` 提交（`git log -1 -- .agents/verify/round3-doc-sync.md`）。
- 未执行：`git push`、`git commit --amend`、`git reset`、`rebase`、`git add .`。
- G-29：未碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未重启、未访问 8787；本轮**未改动主实例运行态配置**。

## 7. 诚实边界

1. 本轮只按指定门禁复跑（build / docs-check / copy-consistency），**未跑 `make check` 全量 21 段**；`store-check` 全量 24 仓与 `--self-test` 为附加证据，未跑 `presets-check` / `-race`。
2. `docs-check` 的 1 个 WARN（11 份文档行数越界）是既有状态，本轮改动未新增越界文件；本报告位于 `.agents/verify/`，按 docs-check 口径只参与链接检查。
3. `main.go:93` 不在任务卡写域字面清单内，属为满足验收 grep 的最小必要修改（仅帮助字符串），已在 §2 显式声明，供 lead 复核。
4. `install_test.go` 的旧字符串未改（反断言用途）；若验收要求「全仓 grep 零命中」，需在判据中显式排除测试反断言与历史文档，而不是删除反断言。
