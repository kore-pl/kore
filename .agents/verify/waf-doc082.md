# waf 文档版本漂移修复（task-73）

- 执行者：`waf-doc082`（执行 agent），工作区 `/home/pt/Work/GolandProjects/kore-pl`
- 写域（只碰这些）：`kore-plugin-waf/README.md`、`kore-plugin-waf/CONTRIBUTING.md`、`kore/.agents/verify/waf-doc082.md`
- 执行契约：只改版本串；门禁真跑并贴退出码；不 push / 不 amend / 不 `git add .`
- 背景：task-72（`waf-082`）登记了 waf 仓 `README.md:237`、`CONTRIBUTING.md:29`、`CONTRIBUTING.md:47` 三处 `dist/waf-0.8.1.tar.gz` 与 `info.json.version=0.8.2` 漂移（`store-check` 的 `DOC_VERSION_DRIFT` WARN），本卡定向清零。

## 1. 改动前后（waf 仓）

任务指定的 3 处 `waf-0.8.1.tar.gz` → `waf-0.8.2.tar.gz`：

| 文件:行 | 改前 | 改后 |
|---|---|---|
| `README.md:237` | 发布产物行：`make dist` → `dist/waf-0.8.1.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同） | 同句 `dist/waf-0.8.2.tar.gz` |
| `CONTRIBUTING.md:29` | 命令表行：打包 `dist/waf-0.8.1.tar.gz` 与同名 `.sha256` | 同表 `dist/waf-0.8.2.tar.gz` |
| `CONTRIBUTING.md:47` | 发版第 4 步：`make dist` 产出 `dist/waf-0.8.1.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件 | 同句 `dist/waf-0.8.2.tar.gz` |

同一发布节的 tag 示例同步 1 处（保持同文件版本串一致，避免 grep 残留活文档旧版本；本仓历次 bump 均同步此两行）：

| 文件:行 | 改前 | 改后 |
|---|---|---|
| `CONTRIBUTING.md:46` | 第 3 步 tag 示例：打 tag `v0.8.1`（形如 `vX.Y.Z`），推 tag 触发 release 产物 | 同句 tag 示例改为 `v0.8.2` |

```text
$ git -C kore-plugin-waf diff --stat
 CONTRIBUTING.md | 6 +++---
 README.md       | 2 +-
 2 files changed, 4 insertions(+), 4 deletions(-)
```

- 3 处 `waf-0.8.1.tar.gz` 是任务卡明确要求；第 4 行 `v0.8.1` tag 示例是同一发布节内的版本串，不改则 `grep '0\.8\.1'` 仍在活文档命中，故一并同步（未改任何非版本串内容）。

## 2. grep 核验（改后）

```text
$ git -C kore-plugin-waf grep -n '0\.8\.1' HEAD -- README.md CONTRIBUTING.md
（无输出，0 命中）

$ git -C kore-plugin-waf grep -n 'waf-0\.8\.1\.tar\.gz'
（无输出，0 命中）
```

工作树内剩余 `0.8.1`（非活文档，未改）：

- `CHANGELOG.md:20` `## 0.8.1 — 2026-12-01` 及条目正文 —— 版本历史，按惯例保留。
- `dist/waf-0.8.1.tar.gz.sha256` —— 旧版打包产物 sidecar（构建产物，`.gitignore` 的 `/dist/` 已忽略，非文档）。
- 全工作区 26 个仓库 tracked grep：`waf-0.8.1.tar.gz` 仅命中 `kore/.agents/verify/*.md` 历史验收证据（`p1-doc-sync.md` / `p1-index.md` / `resource-r6.md` / `waf-082.md` / `waf-l7-p1-e2e.md` / `wfix-coverage.md`，属冻结验收记录，不是活文档）；`waf 0.8.1` 另命中 `kore/docs/DECISIONS/0070-waf-product-grade-18-2.md`、`kore/.agents/LOG/DECISIONS.md`（ADR / 台账历史记录，append-only，按 G-23 不重写）；`docs/PLUGIN-MATURITY.md:85` 的 `waf 0.5.4（HEAD 0.8.1）` 已明示为历史快照。以上均不在本卡写域，未改。
- 活文档口径（README / CONTRIBUTING / 首页 / 安装器 / kore `docs/` 非 DECISIONS）：`waf-0.8.1.tar.gz` 零命中。

## 3. 门禁（定向执行 `make check` 第 5/14/15/20 段）

说明：本次仅文档版本串改动，按任务卡「能定向就跑定向」执行；未跑全量 21 段 `make check`，四个目标段按其配方原文命令单独真跑，耗时由 `/usr/bin/time -f 'TIME=%es EXIT=%x'` 实测。

| 段 | 命令 | 关键输出 | 耗时 | 退出码 |
|---|---|---|---|---|
| 5/21 | `bash scripts/canonical-check.sh` | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` → `canonical-check: 15 pass, 0 warn, 0 fail` | 0.12s | 0 |
| 14/21 | `make --no-print-directory store-check` | `store-check: 24 pass, 0 fail, 0 warn`；`DIST 检查(按 dist 文件计): 237 一致 / 0 缺件跳过 / 27 索引未收录跳过` | 0.24s | 0 |
| 15/21 | `make --no-print-directory presets-check` | `presets-check: 8 pass, 0 warn, 0 fail`；`判据① 实跑: … go test PASS 23 / 不通过 0 · 累计 25.8s` | 25.88s | 0 |
| 20/21 | `bash scripts/usability-check.sh` | `usability-check: 0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）` | 5.05s | 0 |
| （补充） | `bash scripts/copy-consistency-check.sh` | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0.07s | 0 |

改前基线（同一文件、同一命令，先留证）：

```text
$ make --no-print-directory store-check   # 改前
[WARN] kore-plugin-waf: DOC_VERSION_DRIFT waf info=0.8.2 doc=0.8.1 (file README.md:237)
[WARN] kore-plugin-waf: DOC_VERSION_DRIFT waf info=0.8.2 doc=0.8.1 (file CONTRIBUTING.md:29)
[WARN] kore-plugin-waf: DOC_VERSION_DRIFT waf info=0.8.2 doc=0.8.1 (file CONTRIBUTING.md:47)
store-check: 24 pass, 0 fail, 3 warn
TIME=0.45s EXIT=0
```

改后：`3 warn → 0 warn`，24 pass / 0 fail，退出码 0。

`usability-check` 的 502 warn 均为存量 `scripts/usability-pending.txt` 豁免项与「清单条目已不再违规」提示（A1/A3/A4 等既有条目），0 fail 是验收判据；本次文档改动未新增/减少 warn 面。

## 4. waf 仓提交（一次提交，未 push / 未 amend）

```text
$ git -C kore-plugin-waf log -1 --format='%H%n%s'
b98626e420f4e90c6075eb212027fdb34d974bd5
[agent:waf-doc082] docs(waf): README/CONTRIBUTING 同步 dist 示例到 0.8.2（task-73）

$ git -C kore-plugin-waf show --stat --format=''
 CONTRIBUTING.md | 6 +++---
 README.md       | 2 +-
 2 files changed, 4 insertions(+), 4 deletions(-)
```

- 分支 `develop`；`git commit -s` 带 DCO（`Signed-off-by: pengtang1024 <pengtang1024@qq.com>`）；精确 `git commit -- README.md CONTRIBUTING.md`，未用 `git add .`。
- 提交后 `git status --short --branch` 仅 `## develop`（工作树干净）。
- 未 push。

## 5. kore 报告提交（一次提交，未 push / 未 amend）

- 本文件 `.agents/verify/waf-doc082.md` 所在提交即本卡 kore 侧报告提交；因禁用 amend，提交内无法自指其 sha，可用下式回查：
  `git -C /home/pt/Work/GolandProjects/kore-pl/kore log -1 --format='%H %s' -- .agents/verify/waf-doc082.md`
- 提交信息：`[agent:waf-doc082] docs(verify): task-73 waf 文档版本漂移修复验收`
- 精确路径提交（`git commit -s -m "<msg>" -- .agents/verify/waf-doc082.md`），不包含工作区里其他 agent 的未跟踪文件（`dist/`、其他 `.agents/verify/*.md` 等均未纳入）。

## 6. 残余风险

1. **改动行数 4 行 vs 任务卡「3 处」**：3 处为 `waf-0.8.1.tar.gz`，另 1 处为 `CONTRIBUTING.md:46` 的 tag 示例 `v0.8.1`（同节版本串）。若验收严格限定「只改 3 行 dist 引用」，则该行为唯一额外行，删回即可，不影响门禁（`store-check` 只看 `dist/<id>-<ver>.tar.gz`）。
2. **未重打 dist**：`dist/waf-0.8.2.tar.gz` 为 task-71 产物（sha256 `531bbc5b…`、size `3002035`，task-72 已核），本卡仅改文档，未 `make dist`；`store-check` 的 `DIST` 汇总 237 一致 / 0 缺件、0 warn，说明本地 dist 与索引账本仍一致。若后续改代码需按 G-17 重新打包并 bump。
3. **usability warn 存量**：502 warn / 195 unverified 为既有基线（pending 清单），本次未处置；验收只看 0 fail。
4. **门禁覆盖面**：未跑全量 21 段 `make check`（任务允许定向）；第 17/18/19/21 段（交叉编译 / race / -race）与本次纯文档改动无关，未纳入本轮证据。
5. **工作区并发**：kore 仓存在大量其他 agent 的未跟踪产物与 `ahead 117` 提交，本次提交只含本报告文件；未 push，未动他人文件/暂存区。
6. **文档外的历史引用**：`kore/docs/DECISIONS/0070…`、`.agents/LOG/DECISIONS.md`、`.agents/verify/*.md`、`docs/PLUGIN-MATURITY.md` 仍含 0.8.1 历史表述，按 ADR / 冻结证据 / 历史快照口径保留，未修改。

## 7. 一句话结论

**waf README/CONTRIBUTING 的 3 处 `dist/waf-0.8.1.tar.gz`（+ 同节 1 处 tag 示例）已同步为 0.8.2，waf 仓一次提交 `b98626e`、工作树干净；kore `make check` 第 5/14/15/20 段定向真跑全部 exit 0（store-check 24 pass / 0 warn、presets-check 8 pass、copy-consistency 23 pass、usability-check 0 fail），未 push、未 amend。**
