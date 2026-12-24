# R4 检查点精确提交报告（round23）

> 角色：r4-commit（执行子 agent）。仓库：`kore-plugin-backup/`（分支 `main`）。
> 结论：**R4 检查点已精确 commit（未 push）**，仅含 7 个预期 git 可跟踪文件；CONTRIBUTING.md / 旧 dist / 其它并发轨道零卷入。本报告为 `kore` 仓未跟踪证据，故意不提交、不 push。
> 依据：ADR-0079 §3.2 R4-a / §3.3 第 4 行 / §9 #3；ADR-0076 §4 F5；G-12 / G-15。

## 1. 提交结果

| 项 | 值 |
| --- | --- |
| commit sha（短 / 全） | `e7755a8` / `e7755a8601120f8ee92ed901afbfae26439f036f` |
| commit message | `[agent:r4-commit] feat(backup): 安装内 sites 加入备份白名单（ADR-0079 R4，0.7.1）` |
| 父提交 | `c9cd0c9`（`[agent:a3-backup] fix(ux): 补齐 A3 invalid 文案的可操作引导`） |
| push | **未执行**（按任务要求，origin 由 lead 统一一批推；`git status -sb` 显示 `[领先 1]`，origin/main 仍在 `c9cd0c93…`） |

## 2. git show --stat（提交原文核对）

```text
e7755a8601120f8ee92ed901afbfae26439f036f
[agent:r4-commit] feat(backup): 安装内 sites 加入备份白名单（ADR-0079 R4，0.7.1）

 CHANGELOG.md                  |   9 ++
 README.md                     |   8 +-
 config.go                     |  24 +++-
 config_install_sites_test.go  | 216 ++++++++++++++++++++++++++++++++++++++++++
 info.json                     |   4 +-
 internal/backupop/validate.go |   4 +-
 manifest.json                 |   2 +-
 7 files changed, 253 insertions(+), 14 deletions(-)
 create mode 100644 config_install_sites_test.go
```

## 3. 零卷入核对

提交文件清单（`git show --name-only --format='' HEAD`，共 7 行，逐条精确匹配写域内 git 可跟踪文件）：

```text
CHANGELOG.md
README.md
config.go
config_install_sites_test.go
info.json
internal/backupop/validate.go
manifest.json
```

- 文件数：`git show --name-only --format='' HEAD | grep -c .` = **7**（与预期一致）。
- 禁入模式扫描：`git show --name-only --format='' HEAD | grep -E 'CONTRIBUTING|dist/|0\.7\.0|/home|RELEASE-EVIDENCE|\.agents/verify|config_test\.go|Makefile|SECURITY'` → **ZERO MATCH**。
- 明确未卷入：`CONTRIBUTING.md`（G-17 `DOC_VERSION_DRIFT` WARN，写域外）、`dist/` 全部产物（含旧 0.4.2–0.7.0）、`kore` 内核 / site 插件 / 索引仓 / 运行态、`kore/.agents/verify/**` 报告、`config_test.go`、`Makefile`、`SECURITY.*`。
- 父提交核对：`git log -2 --oneline` 显示 `e7755a8` 直接接在 `c9cd0c9` 之后，未改写历史。

## 4. 提交前逐文件核对（原文摘要）

| 文件 | 提交前状态 | 核对内容 |
| --- | --- | --- |
| `config.go` | ` M` | 新增 `defaultAllowRoots()`（运行时读 `KORE_INSTALL_DIR` 只追加 `<install>/sites`）；表单默认值 / Help / Placeholder 同源切换（+19/-5） |
| `internal/backupop/validate.go` | ` M` | `ResolveBackupPath` / `ResolveTargetDir` 文案同步安装内 sites、删掉误导的 `/home`（+2/-2） |
| `config_install_sites_test.go` | `??` | 新文件，216 行，5 个测试函数：注入/未注入白名单形状、尾斜杠归一、安装内 targets→create 正例、安装根/config/data/sites-evil/state.db 反例、表单默认值与文案同步；完整回读确认 R4 实现 |
| `CHANGELOG.md` | ` M` | 新增 0.7.1 条目（feat / fix / test / build 四条） |
| `README.md` | ` M` | 配置表 / 安全边界 / 测试命令 / 发布产物四处 0.7.0→0.7.1 与安装内 sites 文案（+4/-4） |
| `info.json` | ` M` | version 0.7.0→0.7.1；size_bytes 3080050→3081092（+2/-2） |
| `manifest.json` | ` M` | version 0.7.0→0.7.1（+1/-1） |

## 5. dist 产物未入库说明（需 lead 裁决）

任务下发时把 `dist/backup-0.7.1.tar.gz` 与 `.sha256` 列入提交范围；实际未提交，理由如下（证据确凿，非遗漏）：

- `kore-plugin-backup/.gitignore` 第 2 行为 `/dist/`；`git check-ignore -v` 对两个文件均返回 `.gitignore:2:/dist/`；`git ls-files dist/` 为空。
- 全仓 41 次提交 `git log --all -- dist/` **零命中**——含 0.4.2 / 0.5.x / 0.6.0 / 0.7.0 在内的所有历史归档都只在磁盘、从未入库。dist 是通过 `make dist` 生成、由发版流程作 release 资产分发，不是版本控制对象。
- R4 实现报告 `site-root-r4-round23.md:99` 原文：「产物已落 `kore-plugin-backup/dist/backup-0.7.1.tar.gz` 与 `.sha256`（`dist/` 被 `.gitignore` 忽略，**符合仓库既有口径**）」。lead 下发的 9 文件清单来自该实现报告的「写域」行，写域含生成物但生成物按仓库口径不入库。
- 下发手法「新文件先精确 `git add -- <路径>`」对 gitignored 文件不成立（需 `git add -f`，会引入 3 MiB 二进制并首次打破 41 次提交惯例）。按完成判据「不确定则不提交并报告阻塞」，此处按仓库既有口径处理，未 force-add。
- 产物本身已核验有效、留在磁盘：`sha256sum dist/backup-0.7.1.tar.gz` = `da7cd0dc71e55370c2d7ed42737252622451181ee5e8f58cb8ef7ecdb8cc8669`，与 `.sha256` 逐字一致；包内 `info.json` 的 `version=0.7.1` / `size_bytes=3081092` 与已提交的 `info.json` 一致。
- **若 lead 确认要把 dist 归档入库**，需明确授权 `git add -f` 并追加一个独立提交（不改写本提交），本 agent 可在下一轮执行。

## 6. 提交手法与并发安全说明

- 提交前 `ls .git/index.lock` 不存在（无并发提交持锁）；`git status --short` 仅显示上述 6 个 ` M` + 1 个 `??`，无他人未完成改动混在这些路径中。
- 在以 `&&` 串联的**单条** bash 调用内先 `git add -- config_install_sites_test.go`（唯一新文件），紧接 `git commit -m '...' -- <7 个精确路径>`，中间不插任何命令，不开 add→commit 跨调用窗口。严格未用 `git add .` / `git add -A` / 裸 `git commit`。
- 提交后立即 `git show --stat` + `--name-only` 核对（见 §2 / §3）；全程未执行 `git push` / `git tag` / `git revert` / `reset` / `rebase` / `amend`。

## 7. 提交后工作树状态

```text
$ git status --short
（空 —— 7 个目标文件均已入库，工作树干净）

$ git status -sb
## main...origin/main [领先 1]

$ git rev-parse origin/main
c9cd0c93ae305aa45662a46b54cddfe9ebd9e2b9
$ git rev-parse HEAD
e7755a8601120f8ee92ed901afbfae26439f036f
```

- 当前 HEAD `e7755a8`（R4 检查点），领先 origin/main 1 个提交，**未 push**，等 lead 一批推。
- dist 产物（0.4.2–0.7.1 全套）仍以 gitignored 文件形式留在磁盘，未出现在 `git status`。
- 本报告位于 `kore/.agents/verify/r4-checkpoint-commit-round23.md`，属 kore 仓未跟踪证据，故意未提交。

> 复现命令：`git show --stat --format='%H%n%s' HEAD`；`git show --name-only --format='' HEAD | grep -c .`；`git show --name-only --format='' HEAD | grep -E 'CONTRIBUTING|dist/|0\.7\.0|/home|RELEASE-EVIDENCE|\.agents/verify'`；`git status -sb`；`git rev-parse origin/main HEAD`。
