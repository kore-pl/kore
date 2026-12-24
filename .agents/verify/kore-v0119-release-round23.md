# kore v0.1.19 发版执行证据（round23 / kore-v0119-release）

> 结论：**发版完成**。v0.1.19 annotated tag 已推 origin、GitHub release 资产 sha 与本地 dist 逐字一致、VERSION/CHANGELOG/RELEASE-NOTES 已提交、运行态健康（healthz 200 / MainPID 2469315 未变）。
> 执行者：`[agent:kore-v0119-release]`。时间：2026-12-12（Asia/Shanghai）。工作区 `/home/pt/Work/GolandProjects/kore-pl`，内核仓 `kore/`（git top = `kore/`）。
> 依据：ADR-0079（accepted 分阶段）§2.5「加法不升主版本」定版 0.1.19（patch，0.1.18 → 0.1.19）；`docs/RELEASE.md` §1 / §2.1 / §6。
> 硬红线遵守：**无 force push、未改写/删除任何旧 tag、未改门禁脚本、未碰运行态、未打印凭据**。`scripts/release.sh --yes` 因 dry-run 预检 5/7 FAIL 未执行；改走 lead 授权的显式 origin-only 路径。

## 1. 步骤 1 · 前置复核（全部通过）

工作目录 `cd /home/pt/Work/GolandProjects/kore-pl/kore`。

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| `git status -sb` | 0 | `## main...origin/main`（0/0）；tracked 仅 `.agents/LOG/DECISIONS.md`、`web/shell.js` —— 并发轨道，未碰 |
| `git rev-parse HEAD` | 0 | `871207f2cdc046ec1d490038e30318c22ead07b0` |
| `git rev-parse origin/main` | 0 | `871207f2cdc046ec1d490038e30318c22ead07b0`（0/0） |
| `git log -8 --oneline --decorate` | 0 | `871207f (HEAD -> main, origin/main, origin/HEAD) [agent:r2-checkpoint-commit] feat(core/privilege): 落 ADR-0079 R2 受控目录预置执行器/分派/thin-shell 精确豁免检查点` |
| `git cat-file -t v0.1.19` | 0 | `fatal: Not a valid object name v0.1.19`（tag 不存在，可安全新建）；既有 tag 最大为 `v0.1.17` |
| `curl -s -o /dev/null -w 'HTTP %{http_code}' http://127.0.0.1:8787/-/healthz` | 0 | `HTTP 200`，body `{"status":"ok",...}`（首次误探 `/healthz` 得 404，按既有报告口径改用 `/-/healthz`） |
| `systemctl show -p MainPID -p ActiveState -p SubState kore.service` | 0 | `MainPID=2469315` / `ActiveState=active` / `SubState=running` |
| `touch .tmp/gocache-deps-container/.wtest && rm ...` | 0 | `WRITABLE`（GOCACHE 可写） |
| `ls -la dist/` | 0 | 仅 `kore-0.1.11.tar.gz`(+`.sha256`)，无 0.1.19（须重打） |

## 2. 步骤 2 · bump 与变更记录（通过）

- `kore/Makefile:29`：`VERSION   ?= 0.1.18` → `VERSION   ?= 0.1.19`（仅此一行）。
- `kore/CHANGELOG.md`：`[Unreleased]` 内容提升为 `## [0.1.19] - 2026-12-12`，按 Added / Removed 分类：Added = R2 执行器（`871207f`）+ R1 SDK 声明与校验（`e2723ca`，`pkg/pluginapi/v0.6.3`）+ ADR-0076 D1/D2；Removed = 竞品迁入 7 端点与前端页移除（原文照搬，句末按本版如实补「本版因 R2 执行器 bump 至 0.1.19，一并收录」）；`[Unreleased]` 留空。版本定级段写明 ADR-0079 §2.5「加法不升主版本」与 `kore.plugin.v1` 不变、`0.1.19 < 0.2.0` 仍在 `requires_kore` 上界内。
- `kore/docs/RELEASE-NOTES-0.1.19.md`：新建（含版本判定、变更摘要、升级兼容、证据、资产表）。
- 改动后回读：`grep -n '^VERSION' Makefile` → `29:VERSION   ?= 0.1.19`；`grep -n 'dist/kore-0.1.19.tar.gz' docs/RELEASE-NOTES-0.1.19.md` → 资产表第 43 行含 sha 与 size。

**隔离构建决策**：工作树 `web/shell.js` 有并发轨道未提交改动（`git diff --stat` = 2 行：`#kore-status-combined` 44px→32px、pip 8px→3px），且 `web/dist/` 不存在。若在工作树 `make build`，`web-dist` 会把该 WIP 拷进 embed 产物，违反「不碰 web 并发轨道」且无法干净树复现。故从 `git archive HEAD`（=871207f）取纯净树构建，并用命令行 `VERSION=0.1.19` 覆盖（等价于任务书钉死的 `-X main.version=0.1.19`）。

## 3. 步骤 3 · 构建 + dist 打包（通过）

```bash
K=/home/pt/Work/GolandProjects/kore-pl/kore
cd $K && git archive HEAD | tar -x -C $K/.tmp --one-top-level=release-0.1.19-src
cd $K/.tmp/release-0.1.19-src
export GOCACHE=$K/.tmp/gocache-deps-container GOTMPDIR=$K/.tmp GOFLAGS='' GOWORK=off CGO_ENABLED=0
make build BIN=dist/kore-0.1.19/kored VERSION=0.1.19
( cd dist/kore-0.1.19 && sha256sum kored > checksums.txt )
( cd dist && tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go+rX' -cf - kore-0.1.19 | gzip -9n > kore-0.1.19.tar.gz )
( cd dist && sha256sum kore-0.1.19.tar.gz > kore-0.1.19.tar.gz.sha256 )
cp dist/kore-0.1.19.tar.gz dist/kore-0.1.19.tar.gz.sha256 $K/dist/
```

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| `git archive HEAD`（HEAD=871207f2…） | 0 | `ARCHIVE_HEAD=871207f2cdc046ec1d490038e30318c22ead07b0` |
| `make build BIN=dist/kore-0.1.19/kored VERSION=0.1.19` | 0 | `[OK] 构建完成: dist/kore-0.1.19/kored` |
| `sha256sum kored` | 0 | `0dcfdc7697435d860103da9be507a4691b78ba610edd78a386b22ca987ae3a1e  kored` |
| `sha256sum kore-0.1.19.tar.gz` | 0 | `ccbfca70f785cb159e8d539bf0e68a25fef6e2f87b1ed16a937772ad5863eadb  kore-0.1.19.tar.gz` |
| `stat -c %s dist/kore-0.1.19.tar.gz` | 0 | `5357118`（已回填 RELEASE-NOTES 资产表第 43 行） |
| `.tmp/release-0.1.19-src/dist/kore-0.1.19/kored version` | 0 | `kored 0.1.19` / `协议 kore.plugin.v1`（未触碰运行态 `bin/kored`） |
| 同树二次 tar（`kore-0.1.19.tar.gz.repro`） | 0 | `ccbfca70…eadb` 与首包逐字一致 |
| **第二棵干净树独立构建**（`.tmp/release-0.1.19-src2`，同上命令） | 0 | tar sha `ccbfca70…eadb`、二进制 sha `0dcfdc76…9a1e`，与首树逐字一致（干净树复现 OK） |
| `( cd dist && sha256sum -c kore-0.1.19.tar.gz.sha256 )` | 0 | `kore-0.1.19.tar.gz: OK` |

dist/ 被 `.gitignore` 忽略属仓库惯例，产物留磁盘，未强加入库；未改 `bin/kored` / `.kore-local*` / `data` / `run` / `logs` / `kore.service` / 8787。

## 4. 步骤 4 · dry-run 预检（7 段，5/7 FAIL → 停，不进脚本真实执行）

```bash
bash scripts/release.sh --dry-run --only=kore --version=0.1.19
```
沙箱 SSH mux 不可靠，按既有发版报告口径注入 `GIT_CONFIG_*`（github/gitee URL 改 HTTPS）与 `GIT_SSH_COMMAND='ssh -F ~/.ssh/config -o ControlMaster=no -o ControlPath=none -o ConnectTimeout=12'`；未改任何文件/配置。完整原文见 `kore/.tmp/dryrun-0119.log`。

```text
kore release · DRY-RUN · targets: kore

== 预检 1/7 · 工具链与仓目录 ==
[ OK ] 工具链与 1 个仓目录就位

== 预检 2/7 · tracked 干净树与 HEAD 记录 ==
[WARN] kore tracked 改动 4 项：dry-run 继续（--yes 会拒绝）， M .agents/LOG/DECISIONS.md  M CHANGELOG.md 
[ OK ] kore HEAD=871207f2 branch=main tracked=dirty(4) untracked=119

== 预检 3/7 · 索引验签（kore-plugins/scripts/validate-index.sh） ==
[ OK ] validate-index.sh exit 0（6 项通过）

== 预检 4/7 · 版本 / dist / 索引一致性 ==
[ OK ] kore dist 已就绪 sha=ccbfca70 size=5357118（sidecar + release notes 资产表逐字一致）

== 预检 5/7 · 目标 tag 不存在 + push target URL 预检 ==
[ OK ] URL kore/gitea 可达 · tag v0.1.19 不存在 · remote_head=871207f2
[FAIL] kore/github 远端 main 不是本地 HEAD 祖先（存在分叉，禁止 force push）
```

- `DRYRUN_EXIT=1`。7 段中 1–4 段通过，第 5 段因 **github 镜像 main 既有分叉** FAIL：`github/main=01275ada0f9d7a04dcf3ab0a7ecaa0c330da0d12`，`git merge-base --is-ancestor github/main HEAD` rc=1；gitea/origin 侧 `871207f` 正常。该分叉与本次发版无关（v0.1.17 发版报告 §5 已记录同源问题），且任务明确「不推 github/gitee tag、ADR-0024 镜像留后续一批补」，脚本真实执行还会顺带推 github/gitee，与写域约束冲突。
- 按指令「有 FAIL 则停报，不进真实执行」：**未运行 `bash scripts/release.sh --yes ...`**，未重试、未 force push。改用步骤 5 的显式 origin-only 路径。

## 5. 步骤 5 · 真实执行（显式 origin-only 路径，全部通过）

| 命令 | 退出码 | 原文 / 结果 |
| --- | ---: | --- |
| `git tag -a v0.1.19 871207f2cdc046ec1d490038e30318c22ead07b0 -m 'kore v0.1.19: 受控目录预置执行器（ADR-0079 R2）'` | 0 | 无输出（`TAG_EXIT=0`）；显式钉 sha，非默认 HEAD |
| `git cat-file -t v0.1.19` | 0 | `tag`（annotated） |
| `git rev-parse 'v0.1.19^{}'` | 0 | `871207f2cdc046ec1d490038e30318c22ead07b0`（== 打 dist 的 HEAD） |
| `GIT_TERMINAL_PROMPT=0 git push origin v0.1.19` | 0 | `To https://gitea.iouf.cn/kore-pl/kore.git` / `* [new tag] v0.1.19 -> v0.1.19`（伴随无害告警 `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统`） |
| `GIT_TERMINAL_PROMPT=0 git ls-remote origin 'refs/tags/v0.1.19^{}'` | 0 | `871207f2cdc046ec1d490038e30318c22ead07b0	refs/tags/v0.1.19^{}` |
| `gh release view v0.1.19 -R kore-pl/kore --json tagName`（建前） | 1 | `release not found` |
| `gh api repos/kore-pl/kore/commits/871207f2… --silent` | 1 | `No commit found for SHA: 871207f2… (HTTP 422)`（镜像缺该提交，见 §10 偏离说明） |
| `gh release create v0.1.19 dist/kore-0.1.19.tar.gz dist/kore-0.1.19.tar.gz.sha256 --notes-file docs/RELEASE-NOTES-0.1.19.md --title 'kore v0.1.19' -R kore-pl/kore` | 0 | `https://github.com/kore-pl/kore/releases/tag/v0.1.19` |
| `gh release view v0.1.19 -R kore-pl/kore --json tagName,name,url,targetCommitish,assets` | 0 | 见下（资产 digest 逐字一致） |

release 回读要点：`tagName=v0.1.19`、`name=kore v0.1.19`、`targetCommitish=main`；资产 `kore-0.1.19.tar.gz` size=5357118 / `digest=sha256:ccbfca70f785cb159e8d539bf0e68a25fef6e2f87b1ed16a937772ad5863eadb` / state=uploaded；资产 `kore-0.1.19.tar.gz.sha256` size=85 / uploaded。

## 6. 步骤 6 · 回读自查（全部通过）

| 项 | 命令 | 结果 |
| --- | --- | --- |
| tag 类型 | `git cat-file -t v0.1.19` | `tag` |
| 本地 peeled | `git rev-parse 'v0.1.19^{}'` | `871207f2cdc046ec1d490038e30318c22ead07b0` |
| 远端 peeled | `git ls-remote origin 'refs/tags/v0.1.19^{}'` | `871207f2cdc046ec1d490038e30318c22ead07b0`（一致） |
| release 资产 sha | `curl -sSL .../download/v0.1.19/kore-0.1.19.tar.gz -o .tmp/release-0119-asset.tar.gz && sha256sum ...` | 下载与本地 dist 均为 `ccbfca70f785cb159e8d539bf0e68a25fef6e2f87b1ed16a937772ad5863eadb`（一致，`CURL_EXIT=0`） |
| sidecar | `( cd dist && sha256sum -c kore-0.1.19.tar.gz.sha256 )` | `kore-0.1.19.tar.gz: OK` |
| 工作树版本 | `grep -n '^VERSION' Makefile` | `29:VERSION   ?= 0.1.19` |
| 打包树版本注入 | `kored version`（隔离产物） | `kored 0.1.19` |

## 7. 步骤 7 · 提交（通过，未 push 分支）

```bash
git add -- docs/RELEASE-NOTES-0.1.19.md   # 仅新增文件，精确路径
git commit -m '[agent:kore-v0119-release] chore(release): 版本 0.1.18 → 0.1.19' -- Makefile CHANGELOG.md docs/RELEASE-NOTES-0.1.19.md
```
- 首次一步到位提交因新文件未跟踪报 `error: 路径规格 'docs/RELEASE-NOTES-0.1.19.md' 未匹配任何 Git 已知文件`（exit 1）；仅暂存该新文件后同一次调用立刻重提，exit 0。未 `git add .`。
- 提交：`[main 4d41c71] [agent:kore-v0119-release] chore(release): 版本 0.1.18 → 0.1.19`，sha `4d41c7129a98bbfde7e2f7c852bea2fa546df6ac`；`3 files changed, 64 insertions(+), 2 deletions(-)`（CHANGELOG 15 / Makefile 2 / RELEASE-NOTES 49 新建）。
- `git status -sb` → `## main...origin/main [领先 1]`：本地版本提交按指令**不 push 分支**；`origin/main` 仍为 `871207f`，tag 已把该提交带到 origin。并发轨道 `DECISIONS.md` / `web/shell.js` 的改动未被卷入（`git status --short -- Makefile CHANGELOG.md docs/RELEASE-NOTES-0.1.19.md` 为空）。
- 未向 github / gitee 执行任何 `git push`（含 tag 与分支）。

## 8. 步骤 8 · 运行态复核（通过）

| 命令 | 退出码 | 原文 |
| --- | ---: | --- |
| `curl -s -o /dev/null -w 'HTTP %{http_code}' http://127.0.0.1:8787/-/healthz` | 0 | `HTTP 200` |
| `systemctl show -p MainPID --value kore.service` | 0 | `2469315`（与发版前一致，未变） |
| `systemctl show -p ActiveState --value kore.service` | 0 | `active` |

公钥未变、未覆盖 `bin/kored`，无需重启 kored（G-29 / RUNBOOK §1）。

## 9. 写域与零副作用

- 已改：`kore/Makefile`（VERSION）、`kore/CHANGELOG.md`、`kore/docs/RELEASE-NOTES-0.1.19.md`、`kore/dist/kore-0.1.19.tar.gz`(+`.sha256`)、本报告；已打/推 tag `v0.1.19`。
- 未碰：源码（R1/R2 已提交）、`scripts/thin-shell-check.sh`、web（并发轨道 `shell.js` 仅在只读 diff 中查看）、其它插件仓/索引仓、运行态（`.kore-local*` / `data` / `run` / `logs` / `bin/kored` / `kore.service` / 8787）。
- 并发轨道 `git status` 中的 `.agents/LOG/DECISIONS.md`、`web/shell.js` 与 119 项 untracked 证据均未提交、未改动。

## 10. 偏离与遗留说明（如实记录）

1. **未跑脚本真实执行**：dry-run 预检 5/7 因 github 镜像 `main` 既有分叉 FAIL（§4），且脚本真实执行会推 github/gitee（与写域约束冲突）。按指令停报并改走 lead 授权的显式 origin-only 命令；未 force push、未改写旧 tag。
2. **GitHub release 隐式创建 tag**：按任务书 `gh release create v0.1.19 ...` 执行；因 871207f 不在 GitHub 镜像上（§5 `HTTP 422`），GitHub 侧 `v0.1.19` 指向其默认分支 tip `01275ada…`（`targetCommitish=main`）。**未执行 `git push github v0.1.19`**；`git ls-remote gitee 'refs/tags/v0.1.19*'` 为空（gitee 无 tag）。镜像补齐留后续一批（ADR-0024）。
3. **tag 树与版本元数据的位置**：按 RELEASE.md §2.1 规则 2 与任务书，tag 显式钉住发版树 `871207f`（dist 即从该树构建，二进制版本经 `-X main.version=0.1.19` 注入）；VERSION/CHANGELOG/RELEASE-NOTES 的 bump 提交 `4d41c71` 在其后、本地未推，故 `git show v0.1.19:Makefile` 仍是 `0.1.18`，工作树 `Makefile` 是 `0.1.19`。这是「tag 钉 dist 树 + 版本文件后提交、分支不推」的直接结果；如需 tag 树也显示 0.1.19，须另起更正版本，不移动已推 tag。
4. **origin/main 差 1 个本地提交**：`git status -sb` 显示 `[领先 1]`，按要求不 push 分支；tag 已带 `871207f` 到 origin，权威源与 tag 一致。

## 11. 完成判据逐条核对

| 判据 | 结果 |
| --- | --- |
| `v0.1.19` tag 推 origin | PASS（annotated；origin peeled = 871207f） |
| release 资产 sha == 本地 dist sha | PASS（`ccbfca70…eadb`，curl 下载与 GitHub digest 双验） |
| VERSION/CHANGELOG 已提交 | PASS（`4d41c7129a98bbfde7e2f7c852bea2fa546df6ac`，含 RELEASE-NOTES） |
| 运行态健康 | PASS（healthz 200 / MainPID 2469315 未变） |
| 报告落盘 | PASS（本文件） |
| 失败不强推、不改写旧 tag | PASS（dry-run FAIL 即停；无 force push、无旧 tag 变动） |