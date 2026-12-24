# kore v0.1.17 发版执行证据（round23 / release-0117）

> 结论：**未完成发布**。bump / 构建 / 提交 / dry-run 全部通过；真实执行在预检 5/7 被脚本拒绝，
> 未创建任何 tag / push / release。按指令「失败贴原文，不重试、不绕过」停止，等待 lead 处置。
> 时间：2026-12-11（Asia/Shanghai）。工作区：/home/pt/Work/GolandProjects/kore-pl。

## 0. 版本判定依据

- 基线 tag v0.1.16 peeled = `88f9c7173e8d3d91cb852fb5fbf5f0b2e0eebe28`，与任务书一致。
- `git log v0.1.16..HEAD`：41 个提交（fix / docs 为主，含少量早前 feat，已在 `[Unreleased]` 段累积）。
- 按用户裁决与 docs/RELEASE.md §1：**patch 0.1.16 → 0.1.17**；**不打 v1.0.0**（v1.0 gate 兼容 / 安全 / 运维闭环三类卡外部条件，见 `.agents/verify/v10-gate-status-round23.md`）。

## 1. 前置检查

| 项 | 结果 |
| --- | --- |
| `git status -sb` | `## main...origin/main`；tracked 干净（仅 `??` 证据 / dist / data 未跟踪） |
| HEAD | `2e91fa06449eebe6d1a25f9bb9c5eec7ccdad1b4` |
| 本地 v0.1.17 tag | 不存在（仅 v0.1.16） |
| 远端 v0.1.17 tag | origin / github / gitee / gitea 均不存在（dry-run 预检 5 全部确认） |
| 8787 / `/-/healthz` | HTTP 200（执行前后各一次） |
| kore.service MainPID | 1885（执行前后各一次，未变） |
| 可写 GOCACHE | `kore/.tmp/gocache-deps-container` 存在且可写 |

## 2. bump 与提交

- `kore/Makefile`：`VERSION   ?= 0.1.16` → `VERSION   ?= 0.1.17`（仅此一行）。
- `kore/CHANGELOG.md`：`[Unreleased]` 内容提升为 `## [0.1.17] - 2026-12-11`，按 Added / Changed / Fixed 分类，补入 round23 的 fd-hygiene、--offline-dir、race/make check 缓存回退；`[Unreleased]` 留空。
- `kore/docs/RELEASE-NOTES-0.1.17.md`：新建，含版本判定、变更摘要、升级兼容、验证证据、资产表（构建后回填）。
- 提交（一步到位，精确路径）：
  ```
  git add -- docs/RELEASE-NOTES-0.1.17.md
  git commit -m "[agent:release-r23] chore(release): 版本 0.1.16 → 0.1.17" -- Makefile CHANGELOG.md docs/RELEASE-NOTES-0.1.17.md
  → [main 32a8086] ... 3 files changed, 88 insertions(+), 9 deletions(-)
  ```
- `git show --stat`：`CHANGELOG.md | 36`、`Makefile | 2`、`docs/RELEASE-NOTES-0.1.17.md | 59**（新增）。commit sha `32a80861277ecf2ab8b96b32347042a298dbc40f`。
- dist 被 gitignore，未提交但产物在场；未改运行态（bin/kored / .kore-local* / kore.service / 8787）。

## 3. 构建与打包

kore 仓**没有 `make dist` 目标**（Makefile target 清单已核对）；按 release.sh 序列 A 的规范流程构建：

```
cd kore
export GOCACHE=.tmp/gocache-deps-container GOTMPDIR=.tmp GOFLAGS="" GOWORK=off CGO_ENABLED=0
make build BIN=dist/kore-0.1.17/kored          → exit 0，[OK] 构建完成
( cd dist/kore-0.1.17 && sha256sum kored > checksums.txt )
( cd dist && tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go+rX' -cf - kore-0.1.17 | gzip -9n > kore-0.1.17.tar.gz )
( cd dist && sha256sum kore-0.1.17.tar.gz > kore-0.1.17.tar.gz.sha256 )
```

- sha256：`e6ee64d54bc24481e07db39404b6dcd1c4f325c2bb67bacf062cf3a51b5aca08`
- size_bytes：`5482138`
- sidecar `sha256sum -c` = OK；包内仅 `kore-0.1.17/checksums.txt` 与 `kore-0.1.17/kored`。
- 内嵌版本：`kored version` → `kored 0.1.17 / 协议 kore.plugin.v1`（未触碰 `bin/kored`）。
- **可复现**：同树二次 tar+gzip sha 逐字一致（FIRST=SECOND=`e6ee64d5…`，REPRO=OK）。
- sha/size 已回填 RELEASE-NOTES 资产表第 53 行。

## 4. dry-run 预检（7 段全过，exit 0）

```
bash scripts/release.sh --dry-run --only=kore --version=0.1.17
```
- 1/7 工具链与仓目录：[ OK ]
- 2/7 tracked 干净树 / HEAD：`HEAD=32a80861 branch=main tracked=clean untracked=119` [ OK ]
- 3/7 索引验签：validate-index.sh exit 0（6 项通过）[ OK ]
- 4/7 版本 / dist / notes 一致：`sha=e6ee64d5 size=5482138`（sidecar + 资产表逐字一致）[ OK ]
- 5/7 tag 不存在 + 3 URL 预检：gitea/github/gitee 均可达、tag 不存在、`3 个 target URL 预检通过` [ OK ]；
  **WARN**：`kore/github 远端 main=01275ada 本地不可见，无法离线确认 FF；实执行前建议 fetch`
- 6/7 GitHub release 不存在（kore-pl/kore）[ OK ]
- 7/7 未选中 index，跳过 [ OK ]
- 汇总：`[RESULT] dry-run 完成：预检 11 项通过，规划 10 条命令，0 个写操作。`

## 5. 真实执行原文（exit 1，未写入）

```
kore release · REAL · targets: kore
== 预检 1/7 · 工具链与仓目录 ==
[ OK ] 工具链与 1 个仓目录就位
== 预检 2/7 · tracked 干净树与 HEAD 记录 ==
[ OK ] kore HEAD=32a80861 branch=main tracked=clean untracked=119
== 预检 3/7 · 索引验签（kore-plugins/scripts/validate-index.sh） ==
[ OK ] validate-index.sh exit 0（6 项通过）
== 预检 4/7 · 版本 / dist / 索引一致性 ==
[ OK ] kore dist 已就绪 sha=e6ee64d5 size=5482138（sidecar + release notes 资产表逐字一致）
== 预检 5/7 · 目标 tag 不存在 + push target URL 预检 ==
[ OK ] URL kore/gitea 可达 · tag v0.1.17 不存在 · remote_head=2e91fa06
[FAIL] kore/github 远端 main 不是本地 HEAD 祖先（存在分叉，禁止 force push）
REALEXEC_EXIT=1
```

**根因**：dry-run 阶段 GitHub main=`01275ada` 本地不可见，脚本只 WARN；为核实 FF，我执行了一次只读 `git fetch github refs/heads/main`（`FETCH_EXIT=0`，`88f9c71..01275ad main -> github/main`），该 tip 随后本地可见。`git merge-base` 显示 `REMOTE_IS_ANCESTOR=no / LOCAL_IS_ANCESTOR=no`——本地 main（`32a8086`）与 GitHub main（`01275ad`）**真分叉**（类似提交但 sha 不同，疑为并行轨道历史），非 Fast-Forward。脚本因此按设计在打 tag 前 hard-fail，避免 force push。**没有重试、没有绕过、没有 force push。**

### 沙箱网络适配（未改任何文件 / 配置）

- 本沙箱 `~/.cache/ssh-mux` 只读，`core.sshcommand=ssh -F ~/.ssh/config` 无法绑定 mux；system ssh config include 属主异常。
- 只读探测用 `GIT_SSH_COMMAND='ssh -F ~/.ssh/config -o ControlMaster=no -o ControlPath=none -o ConnectTimeout=12'`（gitea SSH 可用；github/gitee SSH 被代理拦截超时）。
- dry-run / 真实执行用 `GIT_CONFIG_*` 注入 `url.https://github.com/.insteadOf=git@github.com:` 与 `url.https://gitee.com/.insteadOf=git@gitee.com:`，让三端 `ls-remote` 走 HTTPS；未改 `.git/config`，release.sh 的 `remote get-url github` 校验仍通过（返回 `kore-pl/kore`）。
- Gitee token 文件 `~/.config/environment.d/10-api-tokens.conf` 含 GITEE_TOKEN（仅确认存在，未打印）；因未走到 Gitee 补建步骤，未使用。

## 6. 发布后回读 / 三条自查

| 项 | 结果 |
| --- | --- |
| `git cat-file -t v0.1.17` | 未执行——本地 tag 不存在（`git tag -l v0.1.17` 输出 0 行） |
| `git rev-parse v0.1.17^{}` | 未执行——无 tag |
| curl 下载资产 sha256 == 本地 dist sha | 未执行——无 release；本地 dist sha 仍 `e6ee64d5…` |
| `git show v0.1.17:Makefile` VERSION | 未执行——无 tag |
| 三端 `git ls-remote --tags v0.1.17^{}` 一致 | 未创建；origin/github/gitee 复查均无该 tag |
| `gh release view v0.1.17 -R kore-pl/kore` | `release not found`（exit 1） |
| 8787 healthz / MainPID | HTTP 200 / 1885（未变） |

## 7. 零副作用复核

`HEAD=32a80861277ecf2ab8b96b32347042a298dbc40f`；`LOCAL_TAG=0`；`TRACKED_AMEND=0`；
`DIST_SHA=e6ee64d5…`、`DIST_SIZE=5482138`；`git log -1` 仍为 `32a8086`。
未创建 tag / 未 push / 未建 release；未改写旧 tag、未 force push、未 prune Gitee release、未改运行态。

## 8. 未完成项与待裁决

1. **阻塞**：GitHub main 与本地 main 真分叉。脚本禁止 force push，真实执行停在预检 5。需 lead 裁决：
   - (a) 先由上游把 GitHub main 与本地历史对齐（合入 / 重置需用户明确授权，且属历史改写，本 agent 不做）；
   - (b) 或确认「镜像分支不强求 FF、仅 tag 三端可达」的发布口径后，另行授权单独推 tag 的路径（本轮不自行绕过）。
2. 未建 annotated tag v0.1.17；未三端 push；未建 GitHub release；未建 Gitee release（步骤 6–8 全部未执行）。
3. 三条发布后自查未执行（无发布物可查）。
4. bump 提交 `32a8086` 已在本地；若最终放弃本轮发版，需按项目口径处理该提交（不改写历史）。
