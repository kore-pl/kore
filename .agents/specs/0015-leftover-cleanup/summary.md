# 0015 · 三处本机残留清理（kore 工作区；未碰 systemd / 用户 / 组 / 端口）

> 状态: 完成（用户授权的三处残留已清理；`dist/` 下 2 个 git 跟踪归档按「删 tracked 需先问」规则保留未删） · 里程碑: R23 · 角色: implementer（cleanup-leftovers）
> 写域: 仅 `.tmp/portable-migration-backup/`（整目录）、`web/dist/`（整目录）、`dist/` 内 34 个未跟踪文件、新建 `.agents/specs/0015-leftover-cleanup/` 证据；未碰 systemd / 用户 / 组 / 端口 / VM / libvirt / qemu / 源码 / `.git` / 他人未提交改动 / 运行态资产；未 `git add` / `commit` / `push`。
> 证据目录: `evidence/`（35 条，每条一个 `.cmd` + `.log` + `.exit`，编号 01–35）。
> 时间 / 授权: 2026-12-12 16:17–16:20 +0800；用户 2026-12-12 16:17 对上一轮清单明确回复「清理」；lead 16:18 追加澄清 `dist/` 内 2 个 tracked 文件不删。

## 1. 执行摘要

用户明确要求清理三处残留。前置只读检查发现 `dist/` 内有 **2 个被 git 跟踪的文件**（`dist/kore-0.1.11.tar.gz`、`dist/kore-0.1.11.tar.gz.sha256`），按「删 tracked 文件属不可回滚、需先问」的硬规则**保留未删**；`dist/` 目录本身也保留。其余按授权清理：两个整目录删除、`dist/` 内 34 个未跟踪文件删除（删前逐个 `git ls-files --error-unmatch` 复核均失败，删时再次逐个复核）。

三处清理后：`git status --short` 与开工前基线相比**只少了 32 行 `?? dist/...`**（30 个未跟踪文件 + 2 个空目录行），无任何 ` D`（tracked 文件被删）状态，其余 tracked 改动与 `.agents/verify/`、`.agents/specs/` 证据目录原样保留。`web/shell.js` 两行改动与开工前**逐字节一致**（证据 16 vs 28，blob 索引同为 `55bb9b8..39d44ba`）。

## 2. 删除清单、大小与复核

| 目标 | 删除前大小 | 实际删除 | 删除后复核 |
| --- | --- | --- | --- |
| `.tmp/portable-migration-backup/` | **642M**（root 视角 `du -sh`，证据 07；pt 视角仅 170M，因 `state/plugins`、`state/plugin-data` 子目录属已删除的 `kore-*` 用户而 Permission denied，证据 06） | 整目录 `rm -rf`（pt 用户先失败 exit 1 → `dsh-root` 重试 exit 0，证据 18 / 19） | GONE（证据 22） |
| `dist/` 内 34 个未跟踪文件（30 个顶层 `kore-*.tar.gz` / `.sha256` + `kore-0.1.16/`、`kore-0.1.17/` 各 2 个文件） | **103M**（证据 13，对 34 个未跟踪文件逐个 `du -ch` 合计） | 逐文件先 `git ls-files --error-unmatch` 验证非 tracked（证据 14，34/34 全部 `UNTRACKED-DELETE`），删除时再验证一次（证据 20，无 `SKIP-TRACKED` / `RM-FAIL`）；两个空目录 `find -type d -empty -delete`（证据 21） | `dist/` 保留，只剩 2 个 tracked 文件，目录 4.9M（证据 23 / 29 / 30） |
| `web/dist/` | **3.4M**（证据 06） | 整目录 `rm -rf`（pt 用户 exit 0，证据 17） | GONE（证据 22） |

**释放空间合计约 748M**（642M + 103M + 3.4M；按 root 视角实测值，未计目录项开销）。

## 3. `dist/` 中保留的 tracked 文件

`git ls-files -- dist` 开工前（证据 03）与完成后（证据 30）均为且仅为：

| 文件 | 大小 | 状态 |
| --- | --- | --- |
| `dist/kore-0.1.11.tar.gz` | 5,123,637 B | tracked，保留，`git ls-files --error-unmatch` exit 0（证据 15 / 24） |
| `dist/kore-0.1.11.tar.gz.sha256` | 90 B | tracked，保留，同上 |

这两个文件是已提交的版本历史产物；用户虽口头说「清理」这三处，但删 tracked 文件不可回滚且需先问，故**未删**，留待 lead 向用户说明。

## 4. git status 前后对比

- 开工前基线：证据 05（`git status --short | grep -v '0015-leftover-cleanup'`，排除本任务新建证据目录自身的那一行；首次侦察在证据目录创建前已做过同样检查，结果一致）。
- 完成后：证据 25（同一过滤条件）。
- 逐行 diff：证据 26，exit 1 表示「有差异」，差异内容**仅**为 32 行 `?? dist/kore-0.1.*`：

```
-?? dist/kore-0.1.1.tar.gz            -?? dist/kore-0.1.1.tar.gz.sha256
-?? dist/kore-0.1.10.tar.gz           -?? dist/kore-0.1.10.tar.gz.sha256
-?? dist/kore-0.1.12.tar.gz           -?? dist/kore-0.1.12.tar.gz.sha256
-?? dist/kore-0.1.13.tar.gz           -?? dist/kore-0.1.13.tar.gz.sha256
-?? dist/kore-0.1.15.tar.gz           -?? dist/kore-0.1.15.tar.gz.sha256
-?? dist/kore-0.1.16.tar.gz           -?? dist/kore-0.1.16.tar.gz.sha256
-?? dist/kore-0.1.16/                 -?? dist/kore-0.1.17.tar.gz
-?? dist/kore-0.1.17.tar.gz.sha256    -?? dist/kore-0.1.17/
-?? dist/kore-0.1.2.tar.gz            -?? dist/kore-0.1.2.tar.gz.sha256
-?? dist/kore-0.1.3.tar.gz            -?? dist/kore-0.1.3.tar.gz.sha256
-?? dist/kore-0.1.4.tar.gz            -?? dist/kore-0.1.4.tar.gz.sha256
-?? dist/kore-0.1.5.tar.gz            -?? dist/kore-0.1.5.tar.gz.sha256
-?? dist/kore-0.1.6.tar.gz            -?? dist/kore-0.1.6.tar.gz.sha256
-?? dist/kore-0.1.7.tar.gz            -?? dist/kore-0.1.7.tar.gz.sha256
-?? dist/kore-0.1.8.tar.gz            -?? dist/kore-0.1.8.tar.gz.sha256
-?? dist/kore-0.1.9.tar.gz            -?? dist/kore-0.1.9.tar.gz.sha256
```

- 无 tracked 文件被删：`git status --porcelain | grep -E '(^D| D)'` → `NO-DELETED-TRACKED-FILES`（证据 27）。
- 6 个他人未提交的 tracked 改动原样：`.agents/LOG/DECISIONS.md`、`cmd/kored/serve_runtime.go`、`internal/core/privilege/service.go`、`pkg/pluginapi/rootaction.go`、`scripts/thin-shell-check.sh`、`web/shell.js`（证据 05 / 25 / 33）。
- `.agents/verify/*` 与 `.agents/specs/*` 证据目录全部保留；新增的只有本任务证据目录 `?? .agents/specs/0015-leftover-cleanup/`（证据 33）。

## 5. `web/shell.js` 两行复核

证据 16（删前）与证据 28（删后）的 `git diff -- web/shell.js` 完全一致，均为同一 hunk（blob `55bb9b8..39d44ba`，`@@ -972,10 +972,10 @@`）：

- `width:44px;height:44px` → `width:32px;height:32px`
- `.status-ico-pip{position:absolute;right:8px;bottom:8px` → `right:3px;bottom:3px`

除这两行外无其它改动。

## 6. 命令与退出码索引

完整原文见 `evidence/NN.cmd`，输出见 `evidence/NN.log`，退出码见 `evidence/NN.exit`。关键项：

| 编号 | 命令要点 | 退出码 |
| --- | --- | --- |
| 02 / 03 / 04 | `git ls-files` 三路径前置检查（0 / 2 / 0 行） | 0 / 0 / 0 |
| 05 / 25 | `git status --short` 开工前 / 完成后 | 0 / 0 |
| 06 / 07 | `du -sh`（pt 视角 / dsh-root 视角） | 1 / 0 |
| 09 / 10 / 14 | dist 未跟踪文件枚举、计数 34、逐个 tracked 校验 | 0 / 0 / 0 |
| 17 | `rm -rf -- web/dist` | 0 |
| 18 / 19 | `rm -rf -- .tmp/portable-migration-backup`（pt 失败 → dsh-root 成功） | 1 / 0 |
| 20 / 21 | dist 逐文件校验后删除 / 空目录删除 | 0 / 0 |
| 22 / 23 / 24 | 路径消失复核 / dist 残留枚举 / tracked 文件复核 | 0 / 0 / 0 |
| 26 | `diff -u 05.log 25.log`（仅有 dist 未跟踪行被删） | 1（有差异，预期） |
| 27 | 无 ` D` tracked 删除 | 0 |
| 28 | `git diff -- web/shell.js`（两行完好） | 0 |
| 30 | `git ls-files -- dist`（仍为 2 个 tracked 文件） | 0 |
| 34 | `make docs-check`（4 pass / 1 warn / 1 fail；FAIL 为存量 0010 / 0011 元信息问题，与本任务无关） | 2 |
| 35 | 确认上述 FAIL 文件为已跟踪存量（mtime 13:14 / 14:01，早于本任务 16:17 开工），输出中无 0015 命中 | 0 |

## 7. 异常与边界说明

1. **`.tmp/portable-migration-backup/` 权限**：目录内 `state/plugins/*`、`state/plugin-data/*` 属已删除的 `kore-*` 系统用户，pt 用户 `du` 报 Permission denied、`rm -rf` exit 1（证据 06 / 18）；按任务卡回退 `dsh-root --shell 'rm -rf -- …'` exit 0（证据 19）。除该路径外未对任何路径使用 root。
2. **`config/` 与 `data/` 并发出现**：首次侦察（16:17:48）的 `git status` 没有这两行，证据 05（16:19:07）开始出现。`stat` 显示 mtime 分别为 2026-12-12 16:18:42 / 16:18:53（证据 32），落在我执行期间，判断为共享工作区其它并发 agent 新建。本任务**未创建、未修改、未删除**这两个目录，已在前后状态中如实保留。
3. **`.tmp/` 剩余约 9.8G**：主要为 `gocache-*`、`gomodcache*`、历史日志与 `portable-unified/` 等（证据 29 / 31），不在本任务三处删除目标内，按硬边界未触碰。
4. **`make docs-check`（证据 34 / 35）**：exit 2，结果 `4 pass, 1 warn, 1 fail`。唯一 FAIL 是元信息不合规 3 处，全部位于**存量已跟踪文件** `.agents/specs/0010-siteroot-d1-verification/spec.md`（缺里程碑）与 `.agents/specs/0011-siteroot-d1-fix-redteam/spec.md`（缺状态、缺里程碑）；两者 mtime 分别为 13:14:44 / 14:01:11，早于本任务 16:17 开工，本任务未触碰。链接可达性、占位词密度、关键口径三项 PASS；`docs-check` 输出中**无任何 0015 命中**，即本次新增 `summary.md` 未引入新 FAIL（其元信息按 0014 已验证格式填写：`> 状态:` + `里程碑: R23` + `角色:` + 写域 + 时间 / 授权）。
5. **未做的事**：未改 systemd / 用户 / 组 / 端口，未碰 VM / libvirt / qemu，未改源码 / `.git` / 运行态资产，未 `git add` / `commit` / `push`，未用 X11，未装包，无一次性脚本遗留（中间产物全部落在本次证据目录内）。

## 8. 结论

三处目标中：`.tmp/portable-migration-backup/` 与 `web/dist/` **已整目录清除**；`dist/` **仅清除 34 个未跟踪文件、保留 2 个 tracked 归档**。共释放约 **748M**。`git status` 除这 32 行 `?? dist/...` 消失外与基线完全一致，无任何 tracked 删除，`web/shell.js` 两行改动完好。
