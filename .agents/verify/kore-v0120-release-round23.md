# kore v0.1.20 发版执行证据（round23 / kore-v0120-release）

> 结论：**完成**。R2 四位 mode 修复已精确提交、v0.1.20 bump 已精确提交、annotated tag 已推 origin、origin/main 一次 FF 后 0/0、dist 三棵干净树 sha 逐字一致、GitHub release 资产 digest 与本地一致、运行态健康（healthz 200 / MainPID 2469315 未变）。
> 执行者：`[agent:kore-v0120-release]`。时间：2026-12-12（Asia/Shanghai）。工作区 `/home/pt/Work/GolandProjects/kore-pl`，git top = `kore/`。
> 依据：lead G-23 裁决（R5 缺陷可缓释：Perm() 剥位，重审形状而非回退 B）；ADR-0079 §4 #2；R2 原 owner 报告 `.agents/verify/site-root-r2-mode-fix-round23.md`（VM 四门禁全绿）。
> 硬红线：全程精确 pathspec，无 `git add .` / `-A` / 裸 commit / amend / reset / force push；旧 tag 零改动；未碰运行态；未推 github/gitee 仓库 ref。

## 0. 前置只读复核

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| `git status --short` | 0 | tracked：`M .agents/BOARD.md`、`M .agents/LOG/DECISIONS.md`、`M internal/core/privilege/dirprovision.go`、`M internal/core/privilege/dirprovision_test.go`、`M web/shell.js`；报告 `?? .agents/verify/site-root-r2-mode-fix-round23.md` |
| `git rev-parse HEAD` / `git rev-parse origin/main` | 0 | 均 `4d41c7129a98bbfde7e2f7c852bea2fa546df6ac`；divergence `0 0` |
| `grep -n "^VERSION" Makefile` | 0 | `29:VERSION   ?= 0.1.19` |
| `git tag -l v0.1.*` / `git cat-file -t v0.1.20` | 0 / 128 | 最大 tag `v0.1.19`；`fatal: Not a valid object name v0.1.20`（可安全新建） |
| `ls -la dist/` | 0 | `kore-0.1.11` 与并发的 `kore-0.1.19`，无 0.1.20（须新打） |
| `sha256sum internal/core/privilege/dirprovision.go internal/core/privilege/dirprovision_test.go` | 0 | `773615d275f0313097a897986ab41ae8dc08e371df614aa987f0d3cdc4563b8e` / `d533358bebda1943cf6b28c075e8f2a7c101dda1ab31e8bfb94a3412259bad94`，与 R2 报告 §4 逐字一致 → 无并发改动 |
| `git diff --stat -- <两文件>` | 0 | `2 files changed, 171 insertions(+), 11 deletions(-)`；特殊位判定与审计回显均在 diff 内 |
| `curl -s -o /dev/null -w HTTP %{http_code} http://127.0.0.1:8787/-/healthz` | 0 | `HTTP 200` |
| `systemctl show -p MainPID -p ActiveState -p SubState kore.service` | 0 | `MainPID=2469315` / `active` / `running` |
| `ls -ld .tmp/gocache-deps-container` / `go version` | 0 | 可写；`go version go1.26.8 linux/amd64` |

## 1. 步骤 ① · 精确提交 R2 四位 mode 修复

```bash
git add -- .agents/verify/site-root-r2-mode-fix-round23.md && git commit -m "[agent:kore-v0120-release] fix(core/privilege): 拒绝四位 mode 特殊位绕过（ADR-0079 R5 缺陷）" -- internal/core/privilege/dirprovision.go internal/core/privilege/dirprovision_test.go .agents/verify/site-root-r2-mode-fix-round23.md
```

- 报告为 untracked，按 lead 指示先精确 `git add --` 报告，再 `&&` 串联一步提交。`COMMIT_EXIT=0`。
- 原文：`[main f16fcfb] ... / 3 files changed, 334 insertions(+), 11 deletions(-) / create mode 100644 .agents/verify/site-root-r2-mode-fix-round23.md`。
- `git show --stat` 回读仅三文件：报告(163) / `dirprovision.go`(78 +-) / `dirprovision_test.go`(104 +)；BOARD / DECISIONS / web-shell 零命中。
- **commit 1 = `f16fcfb9d9f0a5b5fc4ac5b2e26d27b55a752427`**。

## 2. 步骤 ② · VERSION bump + 变更记录

- `Makefile:29`：`VERSION   ?= 0.1.19` → `VERSION   ?= 0.1.20`（仅一行）。
- `CHANGELOG.md`：`## [Unreleased]` 下新增 `## [0.1.20] - 2026-12-12` / `### Fixed` 条目（拒绝四位 mode 特殊位绕过，`f16fcfb`，ADR-0079 R5；fix → patch，协议与 requires_kore 不变，v0.1.19 不含修复，证据索引）。
- 新建 `docs/RELEASE-NOTES-0.1.20.md`（版本判定 / Fixed / 升级兼容 / 证据 / 资产表 / 相关文档），资产表写入最终 dist sha 与 size。
- 回读 `grep -n "^VERSION" Makefile` → `29:VERSION   ?= 0.1.20`。

## 3. 步骤 ③ · dist 重打与可复现

工作树 `web/shell.js` 有并发 WIP（2+/2-），`web/dist/` 不存在；`make build` 依赖 `web-dist` 会把 WIP 拷进 embed。故全部构建从 `git archive` 干净树取源码（fix 树 f16fcfb 与 bump/tag 树 75c175a 各验一次），不碰 web 并发轨道、不覆盖运行态 `bin/kored`（G-29）。

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
K=$PWD
git archive f16fcfb9d9f0a5b5fc4ac5b2e26d27b55a752427 | tar -x -C .tmp --one-top-level=release-0.1.20-src
cd .tmp/release-0.1.20-src
export GOCACHE=$K/.tmp/gocache-deps-container GOTMPDIR=$K/.tmp GOFLAGS="" GOWORK=off CGO_ENABLED=0
make build BIN=dist/kore-0.1.20/kored VERSION=0.1.20
( cd dist/kore-0.1.20 && sha256sum kored > checksums.txt )
( cd dist && tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode="u+rwX,go+rX" -cf - kore-0.1.20 | gzip -9n > kore-0.1.20.tar.gz )
( cd dist && sha256sum kore-0.1.20.tar.gz > kore-0.1.20.tar.gz.sha256 )
cp dist/kore-0.1.20.tar.gz dist/kore-0.1.20.tar.gz.sha256 $K/dist/
```

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| 第一棵干净树 `git archive f16fcfb...`（`PRE_EXISTING=NONE`） | 0 | `ARCHIVE_EXIT=0`；`[OK] 构建完成: dist/kore-0.1.20/kored`；`BUILD_EXIT=0` |
| `sha256sum kored` | 0 | `2b471a52af02007270320e2e26f9ac8173074a93ecc4153724b22a1aa23ad323  kored` |
| `sha256sum kore-0.1.20.tar.gz` / `stat -c %s` | 0 | `8f0bd6db2d05a8e4ec94d2c080f62b7918fdca10531e0dae8480ddc9aaa74cf9` / `SIZE=5357318` |
| `./dist/kore-0.1.20/kored version` | 0 | `kored 0.1.20` / `协议 kore.plugin.v1` |
| 第二棵独立树（`.tmp/release-0.1.20-src2`，同 fix 提交） | 0 | 首次 tar 得 `ecbf6ff1...`、`CMP_EXIT=1`，原因：该树漏建 `checksums.txt`（二进制 sha 同为 `2b471a52...`）；补建后重打 → `8f0bd6db...`、`CMP_EXIT=0`、`sha256sum -c ... = OK`（失败如实记录，未抹平） |
| 第三棵干净树 = 后续 tag 的 bump 提交树（`git archive 75c175a...`，`Makefile:29:VERSION ?= 0.1.20`） | 0 | `[OK] 构建完成` / kored `2b471a52...` / tar `8f0bd6db...` / `CMP_TAGGED_TREE_EXIT=0` / `kored 0.1.20` |
| 本地 sidecar `sha256sum -c` | 0 | `kore-0.1.20.tar.gz: OK` |

- 三棵树二进制 sha 与 tar sha 逐字一致：`2b471a52…ad323` / `8f0bd6db…74cf9`。
- dist 产物留磁盘、未 `git add`（按 v0.1.19 先例不入库）。
- 说明：本步为宿主**打包可复现性构建**；源码门禁由 R2 原 owner 在 VM 内跑全绿（报告 §4），本 agent 未在宿主跑项目测试。

## 4. 步骤 ④ · 精确提交版本 bump

```bash
git add -- docs/RELEASE-NOTES-0.1.20.md && git commit -m "[agent:kore-v0120-release] chore(release): 版本 0.1.19 → 0.1.20" -- Makefile CHANGELOG.md docs/RELEASE-NOTES-0.1.20.md
```

- `COMMIT_EXIT=0`；原文：`[main 75c175a] ... / 3 files changed, 54 insertions(+), 1 deletion(-) / create mode 100644 docs/RELEASE-NOTES-0.1.20.md`。
- `git show --stat` 回读仅 `CHANGELOG.md`(10) / `Makefile`(2) / `docs/RELEASE-NOTES-0.1.20.md`(43)。
- **commit 2 = `75c175af3303e7f3e608d943961bd1c433b3e424`**。
- 提交前后 `git status --short -- .agents/BOARD.md .agents/LOG/DECISIONS.md web/shell.js` 均为 ` M`（并发轨道未被卷入）。

## 5. 步骤 ⑤ · tag + 推 origin

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| `git cat-file -t v0.1.20`（建前） | 128 | `fatal: Not a valid object name v0.1.20` |
| `GIT_TERMINAL_PROMPT=0 git ls-remote origin refs/heads/main refs/tags/v0.1.20*`（推前） | 0 | `4d41c7129a98bbfde7e2f7c852bea2fa546df6ac refs/heads/main`，tag 空 |
| `git rev-list --left-right --count origin/main...HEAD`（推前） | 0 | `0 2` |
| `git tag -a v0.1.20 75c175af3303e7f3e608d943961bd1c433b3e424 -m "kore v0.1.20: 拒绝 dir_provision 四位 mode 特殊位绕过（ADR-0079 R5 修复）"` | 0 | `TAG_EXIT=0`；`cat-file -t = tag`；tag object `914873095be06f3ef0f0b34528229095dc04e9aa`；peeled `75c175af3303e7f3e608d943961bd1c433b3e424` |
| `GIT_TERMINAL_PROMPT=0 git push origin main` | 0 | `To https://gitea.iouf.cn/kore-pl/kore.git` / `4d41c71..75c175a  main -> main`（**一次 FF**）；无害告警 `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统` |
| `GIT_TERMINAL_PROMPT=0 git push origin v0.1.20` | 0 | `* [new tag] v0.1.20 -> v0.1.20`（同上告警） |
| `git fetch -q origin` + `git rev-list --left-right --count origin/main...HEAD` | 0 | `FETCH_EXIT=0`；divergence `0 0` |
| `git ls-remote origin refs/heads/main refs/tags/v0.1.20*`（推后） | 0 | `75c175af... refs/heads/main` / `91487309... refs/tags/v0.1.20` / `75c175af... refs/tags/v0.1.20^{}` —— 本地 tag object 与 peeled 与远端逐字一致 |

- **未推 github / gitee 任何 ref**；未 force push；未改写 / 删除旧 tag。

## 6. 步骤 ⑥ · GitHub release（可选，成功）

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| `gh release view v0.1.20 -R kore-pl/kore`（建前） | 1 | `release not found` |
| `gh release create v0.1.20 dist/kore-0.1.20.tar.gz dist/kore-0.1.20.tar.gz.sha256 --notes-file docs/RELEASE-NOTES-0.1.20.md --title "kore v0.1.20" -R kore-pl/kore` | 0 | `https://github.com/kore-pl/kore/releases/tag/v0.1.20` |
| `gh release view ... --json tagName,name,url,targetCommitish,assets` | 0 | `tagName=v0.1.20` / `name=kore v0.1.20` / `targetCommitish=main`；tar.gz `size=5357318` / `digest=sha256:8f0bd6db2d05a8e4ec94d2c080f62b7918fdca10531e0dae8480ddc9aaa74cf9` / `state=uploaded`；`.sha256` `size=85` / `digest=sha256:6525984616cbb7b406010583d03a5bf3f4cae34971277efa0480bd4c0ed69ef4` |
| `curl -sSL .../download/v0.1.20/kore-0.1.20.tar.gz -o .tmp/release-0120-asset.tar.gz && sha256sum ...` | 0 | `CURL_EXIT=0`；下载与本地 dist 均 `8f0bd6db...74cf9` |

- 镜像 ref **只读探测**（非 push）：`git ls-remote github/gitee refs/tags/v0.1.20*` 因 SSH mux 只读文件系统报 `unix_listener: cannot bind to path ... Read-only file system` / `fatal: 无法读取远程仓库`（exit 128）；改用 `GIT_SSH_COMMAND='ssh -F /home/pt/.ssh/config -o ControlMaster=no -o ControlPath=none -o ConnectTimeout=12'` 再探超时（120s，无后台 job 残留）。故**无法确认 GitHub / Gitee 的 tag ref 状态**；本 agent 未向二者执行任何 push，符合写域（v0.1.19 先例 §10 同类遗留）。
- `gh release create` 在 GitHub 侧按默认分支建 tag（`targetCommitish=main`），与 v0.1.19 先例一致；权威源仍是 origin(Gitea) 的 annotated tag。

## 7. 步骤 ⑦ · 最终回读

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| `git log -3 --format="%H %s"` | 0 | `75c175a...` bump / `f16fcfb...` fix / `4d41c71...` v0.1.19 |
| `git rev-parse origin/main` + `git rev-list --left-right --count origin/main...HEAD` | 0 | `75c175af3303e7f3e608d943961bd1c433b3e424` / `0 0` |
| `git cat-file -t v0.1.20` / `git rev-parse v0.1.20^{}` / `git ls-remote origin` | 0 | `tag` / peeled `75c175a...` / 远端一致 |
| `git show --name-only HEAD~1 HEAD` | 0 | fix commit 仅三文件；bump commit 仅三文件；BOARD / DECISIONS / web-shell 零命中 |
| `git status --short -- .agents/BOARD.md .agents/LOG/DECISIONS.md web/shell.js` | 0 | 仍 ` M` × 3，未提交、未改动 |
| `curl .../healthz` + `systemctl show ... kore.service` | 0 | `HTTP 200` / `MainPID=2469315` / `active` / `running`（未变） |
| `sha256sum -c dist/kore-0.1.20.tar.gz.sha256` + `stat -c %s` | 0 | `OK` / `5357318` |

## 8. 完成判据逐条核对

| 判据 | 结果 |
| --- | --- |
| mode fix 已精确提交 | PASS（`f16fcfb9d9f0a5b5fc4ac5b2e26d27b55a752427`，三文件，并发轨道零命中） |
| v0.1.20 annotated tag 推 origin | PASS（tag object `914873095be06f3ef0f0b34528229095dc04e9aa`，peeled `75c175af3303e7f3e608d943961bd1c433b3e424`；origin/main 一次 FF、0/0） |
| dist sha 一致 | PASS（三棵干净树 `8f0bd6db2d05a8e4ec94d2c080f62b7918fdca10531e0dae8480ddc9aaa74cf9`，GitHub 资产 digest 同值） |
| `kored version=0.1.20` | PASS |
| 运行态健康 | PASS（healthz 200 / MainPID 2469315 未变） |
| 报告落盘 | PASS（本文件；按先例留在 `.agents/verify/`，未入库） |
| 失败不强推 / 不改写旧 tag / 不推镜像 | PASS |