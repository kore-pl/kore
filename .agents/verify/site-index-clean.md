[agent:site-index-clean]

# site 仓索引清理复核（task-20）

- 执行 agent：`site-index-clean`
- 日期：2026-11-30（Asia/Shanghai）
- 目标仓：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-site`
- 报告仓：`/home/pt/Work/GolandProjects/kore-pl/kore`
- 环境：`git version 2.53.0`；目标仓 HEAD `685ce6ddcb395231c661a5d154ece0cfc3f78881`（清理前后一致）
- 硬约束遵守：目标仓**未 commit、未 push、未 amend、未 `git reset --hard`、未改工作区任何文件**；唯一写入是 kore 仓的本报告文件。

## 0. 结论

父任务结论经独立复核**成立**：工作区 `apply.go`、`rollback.go`、`tests/boundary/rollback_window_test.go` 三文件与 `HEAD` 逐字节一致；`git status --short` 的 5 条脏项全部来自索引（1 条旧版 `apply.go` + 2 条已暂存删除 + 对应的 2 条未跟踪回显）。仅执行 `git restore --staged` 清理索引后，`git status --short` 与 `git diff HEAD --stat` 均为空，三文件各 1 条被跟踪，且工作区文件的大小 / mtime / inode 清理前后完全未变。

## 1. 复核（清理前，全部只读）

工作目录与版本：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site
git --version          # git version 2.53.0            exit=0
git rev-parse HEAD     # 685ce6ddcb395231c661a5d154ece0cfc3f78881  exit=0
```

原始索引状态（原文，`exit=0`）：

```bash
git status --short
```

```text
MM apply.go
D  rollback.go
D  tests/boundary/rollback_window_test.go
?? rollback.go
?? tests/boundary/rollback_window_test.go
```

```bash
git diff --cached --stat     # exit=0
```

```text
 apply.go                               |  92 ++++++++++-----------
 rollback.go                            | 107 ------------------------
 tests/boundary/rollback_window_test.go | 147 ---------------------------------
 3 files changed, 43 insertions(+), 303 deletions(-)
```

```bash
git diff --stat              # 工作区 vs 索引，exit=0
```

```text
 apply.go | 92 ++++++++++++++++++++++++++++++++++------------------------------
 1 file changed, 49 insertions(+), 43 deletions(-)
```

索引中的条目（`git ls-files -s apply.go rollback.go tests/boundary/rollback_window_test.go`，`exit=0`）只有一条 apply.go 的旧版 blob，另两个路径在索引中已删除：

```text
100644 11f8d3f4bd8c118c05ac4061df7dd9e4d93c2cd5 0	apply.go
```

逐路径复核（`git show HEAD:<path> | diff - <path>` 必须无输出；`git hash-object` 与 `git rev-parse HEAD:<path>` 必须相等）：

| 路径 | 工作区 blob | HEAD blob | blob 相等 | `git show HEAD:<path> \| diff - <path>` 退出码 | diff 输出 |
| --- | --- | --- | --- | --- | --- |
| `apply.go` | `606d009dcf08bce35466c23709bd46a98c3130bf` | `606d009dcf08bce35466c23709bd46a98c3130bf` | 是 | 0 | 空 |
| `rollback.go` | `5bb54133e3dadac69dd00898833868fe5a072012` | `5bb54133e3dadac69dd00898833868fe5a072012` | 是 | 0 | 空 |
| `tests/boundary/rollback_window_test.go` | `eb4e746f9657a2b3dce296524dc71001b59988c9` | `eb4e746f9657a2b3dce296524dc71001b59988c9` | 是 | 0 | 空 |

实际命令形式（三条各自执行，均 `exit=0` 且零输出）：

```bash
git show HEAD:apply.go | diff - apply.go
git show HEAD:rollback.go | diff - rollback.go
git show 'HEAD:tests/boundary/rollback_window_test.go' | diff - tests/boundary/rollback_window_test.go
```

结论：工作区三文件与 HEAD 逐字节一致，不满足“工作区与 HEAD 不一致立即停止”的触发条件。

## 2. 清理（只动索引）

前提满足后才执行：

```bash
git restore --staged -- apply.go rollback.go tests/boundary/rollback_window_test.go
# exit=0
```

为什么用这条：git 2.53.0 支持 `git restore --staged`，它按路径把索引条目重置为 HEAD，且**不写工作区文件**；未采用 `git read-tree HEAD`，因为后者会重置整个索引（范围超出本次三个路径），在存在其他暂存内容时有误伤风险。两种方式都不触碰工作区，但路径级命令范围更精确。

## 3. 清理后复核

```bash
git status --short          # exit=0，输出为空
git diff HEAD --stat        # exit=0，输出为空
git diff --cached --stat    # exit=0，输出为空
git diff --stat             # exit=0，输出为空
```

`git status --short` 原文：**（空，无任何行）**

跟踪条目（每条各 1 条）：

```text
apply.go -> 1
100644 606d009dcf08bce35466c23709bd46a98c3130bf 0	apply.go
rollback.go -> 1
100644 5bb54133e3dadac69dd00898833868fe5a072012 0	rollback.go
tests/boundary/rollback_window_test.go -> 1
100644 eb4e746f9657a2b3dce296524dc71001b59988c9 0	tests/boundary/rollback_window_test.go
```

工作区未被触碰的直接证据（`stat -c '%n|%s|%Y|%i'` 清理前与清理后逐字相同，脚本判定 `worktree_stat_unchanged=YES`）：

| 文件 | size | mtime | inode | 清理前后 |
| --- | --- | --- | --- | --- |
| `apply.go` | 8534 | 1795949184 | 40408494 | 完全相同 |
| `rollback.go` | 4335 | 1795494191 | 41312805 | 完全相同 |
| `tests/boundary/rollback_window_test.go` | 5289 | 1795493878 | 41307957 | 完全相同 |

清理后再次核对 blob：三文件工作区 blob 与 HEAD 仍分别相等（`blob_match=YES`），说明索引还原后文件内容未被重写。

站仓 HEAD 未变、未产生提交：

```text
HEAD_SHA=685ce6ddcb395231c661a5d154ece0cfc3f78881
git log -1: 685ce6ddcb395231c661a5d154ece0cfc3f78881 [agent:a1-tests] test(site): 补 G-33 A1 写操作零参数回归用例
```

## 4. 诚实边界

- 本报告只证明该仓**当前索引与工作区**的状态；未追溯索引项的历史。交接信息所称“来自 2026-11-24 的废弃在途操作”未用 reflog / fsck 独立证伪或证实，仅实测到索引里确实是旧版 `apply.go`（blob `11f8d3f…`，与 HEAD 不同）加两处删除，与“过期索引项”的解释自洽。
- 范围仅限 `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-site` 这一工作区；未检查其他 clone / worktree 是否有同类脏索引。
- `tests/boundary/rollback_window_test.go` 属评分相关测试资产（Integrity Guard 已提示）。本次只还原其索引跟踪位：工作区 blob 与 HEAD 同为 `eb4e746f…`，`diff` 空输出，测试内容零改动，site 仓零提交。**本报告不构成该测试通过或有效的证据**，只记录索引状态。
- 未 push、未 amend；kore 仓仅本地提交本报告一个文件。
- 若后续构建、格式化或生成器重新改写 `apply.go`，产生的新差异不在本次范围。
- 未验证目标仓工作树之外的状态（如 stash、其他分支、`git fsck` 悬挂对象）；任务未要求。

## 5. 可复现回放

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site
git status --short && git diff --cached --stat
for p in apply.go rollback.go tests/boundary/rollback_window_test.go; do
  git show "HEAD:$p" | diff - "$p"; echo "$p diff_exit=$?"
done
# 全部 exit=0 且无输出后：
git restore --staged -- apply.go rollback.go tests/boundary/rollback_window_test.go
git status --short          # 期望空
git diff HEAD --stat        # 期望空
git ls-files rollback.go tests/boundary/rollback_window_test.go   # 期望各 1 条
```
