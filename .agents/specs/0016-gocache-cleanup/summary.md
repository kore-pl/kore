# 0016 · 9 个隔离 Go 缓存目录清理（kore-pl 工作区根；未碰全局缓存 / `kore/.tmp` / 源码）

> 状态: 完成（用户授权的 9 个隔离缓存目录已全部清除；pt 用户普通 `rm -rf` 一次成功，未动用 dsh-root） · 里程碑: R23 · 角色: implementer（cleanup-gocache）
> 写域: 仅工作区根下 9 个 `.gocache-*` 目录（整目录删除）、新建 `.agents/specs/0016-gocache-cleanup/` 证据；未碰 `~/.cache/go-build` / `kore/.tmp` / `kore/` 源码与 `.git` / 他人未提交改动 / 运行态资产 / VM / libvirt / qemu / 系统配置；未 `git add` / `commit` / `push`。
> 证据目录: `evidence/`（22 条，每条一个 `.cmd` + `.log` + `.exit`，编号 01–22）。
> 时间 / 授权: 2026-12-12 17:43–17:47 +0800；用户 2026-12-12 17:40 回复「清理啊」，是对「清掉那 9 个旧隔离缓存目录」提议的明确回答；lead 派发任务卡并复述硬边界。

## 1. 执行摘要

按用户口径「Go 项目优先使用全局缓存 `~/.cache/go-build`，不再给每个项目建隔离缓存目录」，清理历史遗留的 9 个隔离缓存目录。前置只读检查（证据 01–09）确认：9 个目录全部存在、属 pt 用户、`du -sh` 可读（无 Permission denied）、内部无嵌套 `.git`，且全部位于**唯一 git 工作树 `kore/` 之外**（工作区根本身不是 git 仓库，证据 04；`git ls-files --error-unmatch` / `git check-ignore` 对这 9 个绝对路径均以 128 退出并报「在仓库之外」，证据 05 / 06），因此不可能含任何被 git 跟踪的文件。

删除用一条精确 `rm -rf -- <9 个绝对路径>`（证据 10），pt 用户直接成功（exit 0），无需 root；复核 9 个目录全部不存在（证据 11 / 12），工作区根再无任何 `.gocache*`（证据 21）。全局缓存 `~/.cache/go-build` 删除前后均存在、均 2.6G（证据 08 / 14 / 15），写测试文件后立即删除的四步全部 exit 0（证据 13）。`git status --short` 前后逐字节一致（证据 03 vs 16，证据 17 的 `diff -u` exit 0），`web/shell.js` 两行改动逐字节一致（证据 07 vs 18，证据 19 的 `diff -u` exit 0）。

## 2. 删除清单、大小与复核

| 目标（工作区根下绝对路径） | 删除前大小（`du -sh`，证据 02） | 实际删除 | 删除后复核 |
| --- | --- | --- | --- |
| `.gocache-audit-deny-verify` | 1.6G | 整目录 `rm -rf`（证据 10，随 9 路径一条命令） | GONE（证据 11 / 12） |
| `.gocache-c13-php-verify` | 508M | 同上 | GONE（证据 11 / 12） |
| `.gocache-cred` | 116M | 同上 | GONE（证据 11 / 12） |
| `.gocache-final-gate` | 237M | 同上 | GONE（证据 11 / 12） |
| `.gocache-p1-status-index` | 374M | 同上 | GONE（证据 11 / 12） |
| `.gocache-pg-dbselect` | 502M | 同上 | GONE（证据 11 / 12） |
| `.gocache-pyext` | 481M | 同上 | GONE（证据 11 / 12） |
| `.gocache-release-b` | 444M | 同上 | GONE（证据 11 / 12） |
| `.gocache-release-r79` | 335M | 同上 | GONE（证据 11 / 12） |

**释放空间合计约 4.6G**（按 9 个 `du -sh` 读数相加 ≈ 4635 MiB；未计目录项开销）。

## 3. git 边界与 tracked 文件确认

- 工作区根 `/home/pt/Work/GolandProjects/kore-pl` **不是 git 仓库**（证据 04：`fatal: 不是 Git 仓库（或者任何父目录）：.git`，exit 128）；唯一工作树是 `kore/`（前置探测 `git rev-parse --show-toplevel` 返回该路径，exit 0）。
- 9 个目录是 `kore/` 的**兄弟目录**，不在任何 git 工作树内；`git -C kore ls-files --error-unmatch -- <9 绝对路径>`（证据 05）与 `git -C kore check-ignore -v -- <9 绝对路径>`（证据 06）均 exit 128，原文为「在位于 …/kore 的仓库之外」。即：**没有任何被 git 跟踪的文件**，与任务卡预期（0）一致。
- `find <9 目录> -maxdepth 2 -name .git -print`（证据 09）无输出、exit 0，9 个目录内无嵌套 git 仓库。
- 全程无 ` D` / `^D` 状态（证据 20：grep exit 1 = 无匹配），无任何 tracked 文件被删。

## 4. git status 前后对比

- 开工前基线：证据 03；完成后：证据 16。两者 `diff -u`（证据 17）**exit 0、输出为空**，即逐字节一致——9 个目录位于仓库外，删除不影响 `git status` 任何一行。
- 基线中的他人未提交改动原样保留：`M .agents/BOARD.md`、`M .agents/LOG/DECISIONS.md`、`M internal/core/privilege/dirprovision.go`、`M internal/core/privilege/dirprovision_test.go`、`M web/shell.js`，以及全部 `?? .agents/verify/`、`?? dist/kore-0.1.19.tar.gz*`、`?? config/`、`?? data/`、`?? docs/prototypes/` 等。
- 基线里已含 `?? .agents/specs/0016-gocache-cleanup/`（本任务证据目录在跑基线命令前已创建），完成后仍在；除本任务证据目录外，本任务没有新增任何 git 状态行。

## 5. 全局缓存 `~/.cache/go-build` 完好可写

| 检查 | 命令要点 | 结果 |
| --- | --- | --- |
| 删除前存在 + 大小 | `du -sh -- /home/pt/.cache/go-build`（证据 08） | 2.6G，exit 0 |
| 删除后存在 + 大小 | `ls -ld`（证据 14）、`du -sh`（证据 15） | `drwxrwxr-x` 仍存在（目录项因写入探针变为 259），仍 2.6G，exit 0 |
| 可写 + 探针已清理 | 写 `.dsh-write-probe-0016` → 读回 → `rm -f` → 确认不存在（证据 13） | `write_exit=0`、`test_exit=0`、`rm_exit=0`、`gone_exit=0`，探针未遗留 |

## 6. `web/shell.js` 两行复核

证据 07（删前）与证据 18（删后）的 `git diff -- web/shell.js` 经 `diff -u`（证据 19）比对 **exit 0、输出为空**，均为同一 hunk（blob `55bb9b8..39d44ba`，`@@ -972,10 +972,10 @@`）：

- `width:44px;height:44px` → `width:32px;height:32px`
- `.status-ico-pip{...right:8px;bottom:8px` → `right:3px;bottom:3px`

除这两行外无其它改动。

## 7. 命令与退出码索引

完整原文见 `evidence/NN.cmd`，输出见 `evidence/NN.log`，退出码见 `evidence/NN.exit`。

| 编号 | 命令要点 | 退出码 |
| --- | --- | --- |
| 01 / 02 | `ls -ld` / `du -sh`（9 个绝对路径） | 0 / 0 |
| 03 | `git status --short` 开工前基线 | 0 |
| 04 | `git rev-parse --show-toplevel`（工作区根，确认非仓库） | 128（预期） |
| 05 / 06 | `git ls-files --error-unmatch` / `git check-ignore -v`（9 路径，报仓库外） | 128 / 128（预期，证明无 tracked 文件） |
| 07 / 08 | `git diff -- web/shell.js` 基线 / 全局缓存 `du -sh` 基线 | 0 / 0 |
| 09 | `find <9目录> -maxdepth 2 -name .git -print`（无嵌套仓库） | 0（日志为空） |
| 10 | `rm -rf -- <9 个绝对路径>`（唯一删除命令） | 0 |
| 11 / 12 | `ls -ld` / 逐路径 `GONE|PRESENT` 复核 | 2（全部不存在，预期）/ 0（9×GONE） |
| 13 | 全局缓存写探针 + 立即删除 | 0（四步均 0） |
| 14 / 15 | 全局缓存 `ls -ld` / `du -sh` 复核 | 0 / 0 |
| 16 | `git status --short` 完成后 | 0 |
| 17 / 19 | `diff -u` 前后 status / shell.js diff | 0 / 0（均无差异） |
| 18 | `git diff -- web/shell.js` 完成后 | 0 |
| 20 | `grep -E '^D\| D' 16.log`（无 tracked 删除） | 1（无匹配，预期） |
| 21 | `ls -d <工作区根>/.gocache*`（无残留隔离缓存） | 2（无匹配，预期） |
| 22 | `make docs-check`（4 pass / 1 warn / 1 fail；5 处 FAIL 均为存量/他人在途文件，无本任务命中） | 2 |

## 8. 异常与边界说明

1. **未用 root**：任务卡预估部分子目录属已删除的 `kore-*` 用户会导致 Permission denied，需要 dsh-root 兜底；本次 `du -sh`（证据 02）与 `rm -rf`（证据 10）均以 pt 用户成功，**没有出现权限错误，因此没有调用 dsh-root**，也没有任何其它 root 操作。
2. **预期非零退出码**：04 / 05 / 06 的 128 是「路径不在仓库内」的 git 报错，正是「无 tracked 文件」的证据；11 的 2 与 21 的 2 是「路径不存在」的 `ls` 报错，正是清理成功的证据；20 的 1 是 `grep` 无匹配。均非失败。
3. **空日志**：09 / 10 / 17 / 19 / 20 的 `.log` 为空，分别表示「无嵌套 .git」「rm 静默成功」「前后 status 无差异」「前后 shell.js diff 无差异」「无 tracked 删除」，与各自退出码一致。
4. **`make docs-check`（证据 22）**：exit 2，结果 `4 pass, 1 warn, 1 fail`。5 处元信息 FAIL 为 `.agents/specs/0010-siteroot-d1-verification/spec.md`（缺里程碑）、`.agents/specs/0011-siteroot-d1-fix-redteam/spec.md`（缺状态 / 里程碑，两者均为 0015 已记录的存量）与 `.agents/specs/0016-r5-siteroot-e2e/spec.md`（缺状态 / 里程碑，**并发 agent 的在途文件，本任务未创建未修改**）。证据 22 的 `grep '0016-gocache-cleanup' 22.log` 输出 `NO-0016-HIT`，即本次新增 `summary.md` 未引入新 FAIL（其元信息按 0015 已验证格式填写）；相对链接 2010 条全通，占位词与关键口径 PASS。
5. **未做的事**：未碰 `~/.cache/go-build` 内容（只写并立即删除一个探针文件）、未碰 `kore/.tmp` 下约 9.8G 其它缓存、未碰 `kore/` 源码 / `.git` / 运行态资产、未碰 VM / libvirt / qemu / 系统配置、未装包 / 未重启服务、未 `git add` / `commit` / `push`、未用 X11、无一次性脚本遗留（中间产物只在本次证据目录内）。

## 9. 结论

9 个隔离缓存目录**全部清除**，共释放约 **4.6G**；全局缓存 `~/.cache/go-build` 完好且实测可写，写探针已删除；`git status --short` 与基线逐字节一致（除本任务证据目录外无任何状态变化）；`web/shell.js` 的两行改动（44→32、pip 8→3）完好无损。
