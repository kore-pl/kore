# R1 检查点：精确 commit 证据（round23，仅提交不推送）

> 执行 agent：`r1-checkpoint-push`　日期：2026-12-12（Asia/Shanghai）
> 内核仓：`/home/pt/Work/GolandProjects/kore-pl/kore`（根工作区 `kore-pl/` 无 `.git`，真实 git 仓在 `kore/` 子目录；任务路径均相对此仓）
> 交付口径更正：lead 于本轮明确「多提交少推送、一批推完」——**本检查点只精确 commit，不执行 git push**；origin 推送由 lead 在 R2 commit 后统一一批推一次。本报告按更正记录，文件名亦由 `r1-checkpoint-push-round23.md` 改为 `r1-checkpoint-commit-round23.md`。

## 1. 提交结果

| 项 | 值 |
| --- | --- |
| commit sha（全） | `e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b` |
| commit sha（短） | `e2723ca` |
| commit message | `[agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）` |
| 父提交 | `127e474`（lead C5） |
| 变更规模 | `3 files changed, 597 insertions(+), 1 deletion(-)` |
| 推送 | **未执行**（无 `git push` 命令） |
| origin/main | 仍为 `b91e13ae2dad277e692483dd2aef53bfcf630751`（未变） |
| 提交后分叉 | `git rev-list --left-right --count origin/main...HEAD` = `0  2`（origin 落后 2：C5 + 本 R1） |

## 2. 前置勘察（只读）

### 2.1 仓库定位

宿主根目录 `kore-pl/` 无 `.git`：`ls -ld /home/pt/Work/GolandProjects/kore-pl/.git` → `No such file or directory`。
`find <root> -maxdepth 3 -name .git` 命中 `kore/.git` 及各插件仓；确认内核仓为 `kore-pl/kore`，后续命令均在该目录执行（`pwd` = `/home/pt/Work/GolandProjects/kore-pl/kore`）。

### 2.2 提交前状态

命令：`git status --short --branch`，exit 0，原文（节选）：
```
## main...origin/main [领先 1]
 M .agents/LOG/DECISIONS.md
 M cmd/kored/serve_runtime.go
 M internal/core/privilege/service.go
 M pkg/pluginapi/rootaction.go
 M scripts/thin-shell-check.sh
 M web/shell.js
?? .agents/verify/site-root-r1-sdk-round23.md
?? pkg/pluginapi/rootdirprovision_test.go
（另有大量无关未跟踪证据/规格目录，略）
```

命令：`git log --oneline -8 --decorate`，exit 0，原文（前 3 行）：
```
127e474 (HEAD -> main) [agent:lead] docs(core): 落 C5 复验 PASS 报告与证据并回填台账
b91e13a (origin/main, origin/HEAD) [agent:site-root-d2] feat(core): 站点根策略内核装配 K1 与 thin-shell 精确豁免（ADR-0076 D2）
346558d [agent:alert-migrate-fix] fix(core): 存量迁移仅在确有删除时写审计消除新库噪声
```

命令：`git rev-parse HEAD origin/main`，exit 0：
```
127e4748c7d929bcc0599686553039c9b4410439
b91e13ae2dad277e692483dd2aef53bfcf630751
```
命令：`git rev-list --left-right --count origin/main...HEAD`，exit 0，原文：`0	1`（本地领先 1，与任务描述一致）。
命令：`git remote -v`，exit 0：`origin` = `https://gitea.iouf.cn/kore-pl/kore.git`（Gitea 权威源）；另有 `gitea` / `github` / `gitee`。
命令：`git merge-base --is-ancestor origin/main HEAD; echo FF_EXIT=$?`，exit 0，原文 `FF_EXIT=0` —— FF 前置成立（本轮不发 push，仍记录）。

### 2.3 提交前逐文件核对（R1 写域）

- `git diff -- pkg/pluginapi/rootaction.go`，exit 0：全文仅 R1 的 `DirProvision` 类型 + 第五种声明字段 + 协议常量 + `ValidateRootAction` 互斥分支 + `validateDirProvisionAction` / `ValidateDirProvision` / `ValidateDirProvisionDomain` 校验；旧声明互斥与文案零改动。
- `wc -l pkg/pluginapi/rootdirprovision_test.go .agents/verify/site-root-r1-sdk-round23.md`，exit 0：`252` / `209` 行，与任务描述一致。
- 回读 `rootdirprovision_test.go`（`package pluginapi_test`，表驱动正/反例 + `TestDirProvisionNoOwnerField` 尾部 252 行）与 `site-root-r1-sdk-round23.md`（标题「R1 SDK 报告：ADR-0079 方案 A 的受控目录预置声明（round23）」，含 VM 四门禁与正反例证据），内容符合预期。
- `git diff --cached --name-only`，exit 0，输出为空 —— 暂存区干净，无他人暂存内容。
- `git status --short <3 R1 路径>`：` M pkg/pluginapi/rootaction.go`、`?? .agents/verify/site-root-r1-sdk-round23.md`、`?? pkg/pluginapi/rootdirprovision_test.go` —— 三文件独占，无他人并发改动。

### 2.4 关键前置探针：`git commit -- <未跟踪路径>` 不可行

在一次性临时仓（已删除）测试 `git commit -m msg -- tracked.txt newfile.txt`（newfile 未跟踪），exit 1，原文：
```
error: 路径规格 'newfile.txt' 未匹配任何 Git 已知文件
```
因此两新文件必须先以**精确 pathspec** `git add -- <两路径>` 使其为 Git 已知，再一步到位提交；未使用 `git add .` / `-A` / 裸 `git commit`。

## 3. 提交执行（add 与 commit 紧邻，无中间命令）

命令 1：`git add -- pkg/pluginapi/rootdirprovision_test.go .agents/verify/site-root-r1-sdk-round23.md`，exit 0，原文：`ADD_EXIT=0`。

命令 2（一步到位、精确 pathspec）：
```
git commit -m '[agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）' -- pkg/pluginapi/rootaction.go pkg/pluginapi/rootdirprovision_test.go .agents/verify/site-root-r1-sdk-round23.md
```
exit 0，原文：
```
[main e2723ca] [agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）
 3 files changed, 597 insertions(+), 1 deletion(-)
 create mode 100644 .agents/verify/site-root-r1-sdk-round23.md
 create mode 100644 pkg/pluginapi/rootdirprovision_test.go
COMMIT_EXIT=0
```

## 4. 提交后核对

### 4.1 `git show --stat --format='%H%n%h %s%nAuthor: %an <%ae>' HEAD`，exit 0，原文：
```
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b
e2723ca [agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）
Author: pengtang1024 <pengtang1024@qq.com>

 .agents/verify/site-root-r1-sdk-round23.md | 209 ++++++++++++++++++++++++
 pkg/pluginapi/rootaction.go                | 137 +++++++++++++++-
 pkg/pluginapi/rootdirprovision_test.go     | 252 +++++++++++++++++++++++++++++
 3 files changed, 597 insertions(+), 1 deletion(-)
SHOW_EXIT=0
```
→ 只含 3 个预期 R1 文件。

### 4.2 零卷入核对

命令：`git show --pretty=format: --name-only HEAD`，exit 0，原文恰好三行：
```
.agents/verify/site-root-r1-sdk-round23.md
pkg/pluginapi/rootaction.go
pkg/pluginapi/rootdirprovision_test.go
```
命令：`git show --pretty=format: --name-only HEAD | grep -E '^(cmd/kored/|internal/core/privilege/|scripts/thin-shell-check.sh$|web/shell.js$|.agents/LOG/DECISIONS.md$|docs/DECISIONS/0079)'`，**exit 1（零命中）** —— R2 写域与并发轨道文件零卷入。

提交后 `git status --short -- <R1+R2+并发路径>`，exit 0，原文：
```
 M .agents/LOG/DECISIONS.md
 M cmd/kored/serve_runtime.go
 M internal/core/privilege/service.go
 M scripts/thin-shell-check.sh
 M web/shell.js
?? docs/DECISIONS/0079-site-root-controlled-dir-action.md
?? internal/core/privilege/dirprovision.go
?? internal/core/privilege/dirprovision_test.go
```
→ R1 三文件已清在工作树中消失（已提交）；R2（privilege / cmd / thin-shell）与并发文件（web/shell.js、DECISIONS.md、0079 ADR）保持原未提交状态，未被触碰。

命令：`git diff --name-only HEAD -- <3 R1 路径>`，exit 0，输出为空 —— 提交内容与工作区一致。
命令：`git status --short | grep -E '...R1 三路径...'`，exit 1（无残留）。

### 4.3 未推送核对

- `git rev-parse HEAD origin/main`，exit 0：`e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b` / `b91e13ae2dad277e692483dd2aef53bfcf630751`（origin/main 未变）。
- `git rev-list --left-right --count origin/main...HEAD`，exit 0：`0	2`。
- `git log --oneline -3`，exit 0：`e2723ca` → `127e474` → `b91e13a`，R1 直接叠在 lead C5 之上。
- 全程未执行 `git push`、`--tags`、`--all`、`--force`；未推 github / gitee。

## 5. 结论与交接

- **完成**：R1 检查点已精确提交（`e2723ca`），仅含 3 个预期文件，R2 与并发文件零卷入。
- **未推送**（按 lead 更正）：origin/main 仍为 `b91e13a`，本地领先 2（`127e474` + `e2723ca`）。请 lead 在 R2 也 commit 后统一一批 `git push origin main` 一次。
- 本证据文件为未跟踪文件，未纳入提交。

### 5.1 事后并发观察（报告落盘时补记）

- 回读证据时 HEAD 已前移为 `871207f [agent:r2-checkpoint-commit] feat(core/privilege): 落 ADR-0079 R2 受控目录预置执行器/分派/thin-shell 精确豁免检查点`（R2 agent 在我提交后自行 commit，符合并发轨道预期）。
- 历史链：`b91e13a` → `127e474`（C5）→ `e2723ca`（本 R1）→ `871207f`（R2）；R1 commit 未被改写/卷走，`git show --stat e2723ca` 仍为 3 文件 597+/1-。
- `git show --pretty=format: --name-only 871207f | grep -E 'rootaction.go|rootdirprovision_test.go|site-root-r1-sdk-round23.md'` → exit 1（R2 未卷入 R1 路径）；`git status --short -- <3 R1 路径>` 输出为空（R1 文件持续干净）。
- 分叉现为 `git rev-list --left-right --count origin/main...HEAD` = `0	3`（C5 + R1 + R2），仍未 push；origin/main 保持 `b91e13a`。供 lead 一批推送。
