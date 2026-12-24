# R3 检查点精确提交报告（round23）

> 角色：r3-commit（执行子 agent）。仓库：`kore-plugin-site`（分支 `develop`）。
> 结论：**R3 检查点已精确 commit（未 push）**，仅含 14 个预期文件；CONTRIBUTING.md / 旧 dist / 并发文件零卷入。本报告写在 `kore` 仓 `.agents/verify/`，为未跟踪证据，故意不提交、不 push。

## 1. 提交结果

| 项 | 值 |
| --- | --- |
| commit sha（短 / 全） | `be1857c` / `be1857c5c378484c3b83a5ccf19384bd7b7dd800` |
| commit message | `[agent:r3-commit] feat(site): 受控目录预置声明与默认根动态化（ADR-0079 R3，0.12.0）` |
| 父提交 | `54db0bb460176f74164ebbc5fb116063e32fe63b`（`[agent:imp-site] refactor(import): 移除竞品迁入解析方法（对标≠替代）`） |
| 文件数 | 14（`git show --name-only --format= HEAD | grep -c .` = 14，与预期一致） |
| push | **未执行**（按任务要求，origin 由 lead 在 R3/R4 都 commit 后统一一批推；不 force push、不改旧 tag） |

## 2. git show --stat（提交原文核对）

```text
be1857c5c378484c3b83a5ccf19384bd7b7dd800
[agent:r3-commit] feat(site): 受控目录预置声明与默认根动态化（ADR-0079 R3，0.12.0）

 CHANGELOG.md                   |  21 ++++++
 README.md                      |  10 +--
 apply.go                       |   8 ++-
 dist/site-0.12.0.tar.gz        | Bin 0 -> 3026247 bytes
 dist/site-0.12.0.tar.gz.sha256 |   1 +
 go.mod                         |   2 +-
 go.sum                         |   4 +-
 info.json                      |  16 ++++-
 manifest.json                  |   4 +-
 rootactions.go                 |   8 +++
 rootactions_test.go            |  42 ++++++++---
 roots.go                       |  97 ++++++++++++++++++++++--------
 roots_test.go                  | 155 +++++++++++++++++++++++++++++++++++++----
 sites.go                       |   8 +-
 14 files changed, 309 insertions(+), 67 deletions(-)
 create mode 100644 dist/site-0.12.0.tar.gz
 create mode 100644 dist/site-0.12.0.tar.gz.sha256
```

## 3. 零卷入核对

提交文件清单（`git show --name-only --format= HEAD`，共 14 行，逐条精确匹配写域）：

```text
CHANGELOG.md
README.md
apply.go
dist/site-0.12.0.tar.gz
dist/site-0.12.0.tar.gz.sha256
go.mod
go.sum
info.json
manifest.json
rootactions.go
rootactions_test.go
roots.go
roots_test.go
sites.go
```

- `CONTRIBUTING.md`：`git show --name-only --format= HEAD | grep -i CONTRIBUTING` → **ZERO**（仍写 0.11.1，属写域外，G-17 WARN 不阻断，R6 收口）。
- 旧 dist：`git show --name-only --format= HEAD | grep -E "site-0\.(11|10|9|8|7|6|5|4|3|2|1|0)\."` → **ZERO**（本次仅新增 0.12.0 两件，未碰任何旧版本产物）。
- 其他仓 / 并发文件：kore 内核（`kore` 仓）、backup 仓、索引仓、运行态、`kore/.agents/verify/**` 报告均不在本仓写域，零卷入；未执行 `git tag` / `push` / `revert` / `reset` / `rebase` / `amend`。
- 提交时 `.git/index.lock` 不存在，无并发提交持有锁。

## 4. 提交前逐文件核对（原文摘要）

| 文件 | 提交前 `git status --short` | 提交前核对内容 |
| --- | --- | --- |
| `info.json` | ` M` | version 0.11.1→0.12.0；新增 `site-dir-provision` dir_provision 声明（`<install>/sites/<domain>` / 0755 / plugin_identity / writes_host=false）；requires_kore 下界 0.1.15→0.1.19；size_bytes 对齐 3026247 |
| `manifest.json` | ` M` | version 与 requires_kore 同步抬版 |
| `go.mod` / `go.sum` | ` M` | pkg/pluginapi v0.3.0→v0.6.3（requires_kore 抬版配套） |
| `roots.go` | ` M` | defaultSiteRoot 动态化：合法 KORE_INSTALL_DIR → `<install>/sites/<domain>`，否则回退 `/var/www/<domain>`（ADR-0079 R3） |
| `sites.go` | ` M` | 新增 `installSiteRoot = "%s/sites/%s"` 与 doc 注释同步 |
| `apply.go` | ` M` | 回显 default_root 改用 computedDefaultRoot（显式 root 优先） |
| `rootactions.go` | ` M` | 新增 `rootActionDirProvision` 与 `declaredOnlyRootActionIDs` |
| `rootactions_test.go` / `roots_test.go` | ` M` | 正/反例双向守护：注入取安装内根、非法值安全回退、显式 root 优先 |
| `CHANGELOG.md` / `README.md` | ` M` | 0.12.0 条目与文档版本/权限模型/构建命令对齐 |
| `dist/site-0.12.0.tar.gz` / `.sha256` | 已忽略（未跟踪） | 文件存在；`.sha256` 与 `sha256sum` 实测一致（`2e13d9a0…4d6556`）；tarball 含 info.json / bin/site / SHA256SUMS |

## 5. 提交手法与并发安全说明

- 十二个 tracked 文件提交前均为 ` M`（工作区修改、未暂存）；`git diff --cached --stat` 为空；`CONTRIBUTING.md` 状态为空（未触碰）。提交前已逐文件 `git status --short <path>` + `git diff` 核对，只含 R3 预期内容。
- `dist/` 被 `.gitignore:7:dist/` 忽略且历史上从未入库（`git ls-files dist/` 为空、旧 0.11.1 发版提交仅含 CHANGELOG/README/info），故两件 0.12.0 产物需精确 `git add -f -- dist/site-0.12.0.tar.gz dist/site-0.12.0.tar.gz.sha256` 才能让 `commit -- <path>` 识别；`-f` 仅作用于这两个精确路径，未改 `.gitignore`。
- 在**单条** bash 调用内以 `git add -f -- <2 个 dist 路径> && git commit -m "<msg>" -- <14 精确路径>` 串联，加完立即提交、中间不插任何命令，不开 add→commit 跨调用窗口。严格未用 `git add .` / `git add -A` / 裸 `git commit`。
- 提交后立即 `git show --stat` + `--name-only` 核对（见 §2 / §3）；全程未执行 `git push` / `git tag` / `git revert` / `reset` / `rebase` / `amend`。

## 6. 提交后工作树状态

- `kore-plugin-site`：`git status --short --untracked-files=all` → **空**（干净树）；分支 `develop`，HEAD = `be1857c`（R3 检查点，位于 `54db0bb` 之后）；`git branch -r --contains HEAD` 为空 → 未 push。
- 本报告 `.agents/verify/r3-checkpoint-commit-round23.md` 写在 `kore` 仓，状态 `??`（未跟踪证据，故意不提交）。

> 复现命令：`git show --stat --format="%H%n%s" HEAD`；`git show --name-only --format= HEAD | grep -c .`；`git show --name-only --format= HEAD | grep -i CONTRIBUTING`；`git show --name-only --format= HEAD | grep -E "site-0\.(11|10|9|8|7|6|5|4|3|2|1|0)\."`；`git status --short --untracked-files=all`；`git branch -r --contains HEAD`。
