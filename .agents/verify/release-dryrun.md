# task-119 · 发布一键化 dry-run 执行证据（release-dryrun）

> 执行者：`release-dryrun`（发版执行 worker）· 时间 2026-12-01 07:44–07:52 +08 · 任务 `task-119`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`（多仓 workspace；kore / kore-plugin-waf / kore-plugin-site / kore-plugins）
> 写域：`scripts/release.sh`（新建）、`Makefile`（仅 `release-dry-run` 目标）、`docs/RELEASE.md`（§6）、本报告
> 口径：命令原文 + 退出码 + 关键输出全部实跑，未伪造；**未 push、未打 tag、未建 release、未推索引、未 amend、未 `git add .`**；未触碰运行态（8787 / `.kore-local-*` / `bin/kored`）；token 未出现。
> 一句话：**默认 dry-run 零写入**（预检 24 项 + 规划 32 条命令，`exit 0`），三类前置失败均 `exit 1`；真实执行（tag/push/release/索引）**本轮未验证**，见 §7。

## 1. 结论摘要

| 项 | 结果 |
| --- | --- |
| `bash -n scripts/release.sh` | **0** |
| `bash scripts/release.sh --dry-run` | **0**（预检 24 项通过，规划 32 条命令，0 写操作） |
| `make release-dry-run` | **0**（与上一行同源） |
| `bash scripts/release.sh --dry-run --only=waf` | **0**（3 个 URL；分段生效） |
| `bash scripts/release.sh --dry-run --skip-push` | **0**（tag-only 规划，跳过推送/release/索引） |
| 失败模拟（非法 `--only` / `--yes` 缺 `--version` / `--version` 不符） | **1 / 1 / 1** |
| `bash scripts/docs-check.sh` | **0**（`5 pass, 1 warn, 0 fail`；WARN 为存量行数越界） |
| 提交 | `42cc232`（脚本+Makefile+RELEASE.md）、`72328dd`（dry-run 口径修正）、本报告提交（§6） |
| 真实执行路径 | **未验证**（§7 明确声明） |

## 2. 脚本结构与零写入设计

`scripts/release.sh`（508 行）分四段：

| 段 | 内容 |
| --- | --- |
| 参数层 | 默认 dry-run；`--yes` 真实执行（与 `--dry-run` 互斥）；`--only=kore,waf,site,index`（canonical 顺序 kore→waf→site→index）；`--skip-push`；`--version=a,b,c` 显式版本断言（`--yes` 且选代码仓时必填，逐项与 `Makefile VERSION` / `info.json.version` 比对）；未知参数直接 `exit 1` |
| 预检层 | 7 段只读检查（见 §3），任一失败 `exit 1`，不做写操作 |
| 序列层 | A kore 包（仅缺包时）→ B annotated tag（显式钉 HEAD sha）→ C 三端 push（权威源失败中止、镜像 WARN）→ D `gh release create --verify-tag`（tar.gz + .sha256）→ E 回读 release URL 与资产 digest → F 推索引 + 回读 `origin/main` |
| 摘要层 | target/version/tag/HEAD/mode 表 + `[RESULT]` 计数 + 真实执行命令回显（`--yes --version=…`） |

**零写入机制**：所有写操作统一走 `act()` / `act_soft()`；dry-run 下这两个函数只 `[PLAN]` 打印完整命令并 `return 0`，不执行。预检只用只读命令：`git status` / `git rev-parse` / `git ls-remote` / `sha256sum` / `gh release view` / `kore-plugins/scripts/validate-index.sh`（其临时 `.validate-pub.der` 由脚本 trap 删除）。`--skip-push` 只建本地 tag，推送/Release/索引全跳过，并在摘要区打印后续手工推送命令。

## 3. dry-run 实跑（exit 0）

命令：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
bash scripts/release.sh --dry-run
```

退出码 **0**，关键输出（原文摘录）：

```text
kore release · DRY-RUN · targets: kore waf site index

== 预检 1/7 · 工具链与仓目录 ==
[ OK ] 工具链与 4 个仓目录就位

== 预检 2/7 · tracked 干净树与 HEAD 记录 ==
[ OK ] kore HEAD=72328dd8 branch=main tracked=clean untracked=49
[ OK ] waf HEAD=0032c415 branch=develop tracked=clean untracked=0
[ OK ] site HEAD=f3243520 branch=develop tracked=clean untracked=0
[ OK ] index HEAD=22150316 branch=main tracked=clean untracked=2

== 预检 3/7 · 索引验签（kore-plugins/scripts/validate-index.sh） ==
[ OK ] validate-index.sh exit 0（6 项通过）

== 预检 4/7 · 版本 / dist / 索引一致性 ==
[WARN] kore dist 缺失: dist/kore-0.1.15.tar.gz → 真实执行时在序列 A 构建（dry-run 不写盘）
[ OK ] waf v0.9.0 dist sha/size 与索引逐字一致（sha=5dc7bca4 size=3012615）
[ OK ] site v0.10.2 dist sha/size 与索引逐字一致（sha=5a8e3aa9 size=2973597）

== 预检 5/7 · 目标 tag 不存在 + push target URL 预检 ==
[ OK ] URL kore/gitea 可达 · tag v0.1.15 不存在 · remote_head=acdd6cbd
[ OK ] URL kore/github 可达 · tag v0.1.15 不存在 · remote_head=acdd6cbd
[ OK ] URL kore/gitee 可达 · tag v0.1.15 不存在 · remote_head=acdd6cbd
[ OK ] URL waf/origin 可达 · tag v0.9.0 不存在 · remote_head=63b7b895
[ OK ] URL waf/github 可达 · tag v0.9.0 不存在 · remote_head=63b7b895
[ OK ] URL waf/gitee 可达 · tag v0.9.0 不存在 · remote_head=63b7b895
[ OK ] URL site/origin 可达 · tag v0.10.2 不存在 · remote_head=3f6f1f17
[ OK ] URL site/github 可达 · tag v0.10.2 不存在 · remote_head=3f6f1f17
[ OK ] URL site/gitee 可达 · tag v0.10.2 不存在 · remote_head=3f6f1f17
[ OK ] 9 个 target URL 预检通过（kore/waf/site × gitea|origin/github/gitee）

== 预检 6/7 · GitHub release 状态 ==
[ OK ] kore GitHub release v0.1.15 不存在（kore-pl/kore）
[ OK ] waf GitHub release v0.9.0 不存在（kore-pl/kore-plugin-waf）
[ OK ] site GitHub release v0.10.2 不存在（kore-pl/kore-plugin-site）

== 预检 7/7 · 索引推送状态 ==
[ OK ] 索引待推送 10 个提交（b4741b38eb596ce727f36d03415e997d12b35969…22150316）
[ OK ] 索引 github 可达
[ OK ] 索引 gitee 可达
```

序列段打印的完整命令（摘录 kore；waf/site/index 同构）：

```text
[WARN] kore 包缺失 → 真实执行时构建（dry-run 仅打印）
  [CMD ] rm -rf -- /home/pt/Work/GolandProjects/kore-pl/kore/dist/kore-0.1.15
  [CMD ] make -C /home/pt/Work/GolandProjects/kore-pl/kore build BIN=dist/kore-0.1.15/kored
  [CMD ] ( cd .../dist/kore-0.1.15 && sha256sum kored > checksums.txt )
  [CMD ] tar -czf .../dist/kore-0.1.15.tar.gz -C .../dist kore-0.1.15
  [CMD ] ( cd .../dist && sha256sum kore-0.1.15.tar.gz > kore-0.1.15.tar.gz.sha256 )
  [PLAN] git -C '.../kore' tag -a 'v0.1.15' '72328dd8…' -m 'kore v0.1.15: release via scripts/release.sh'
  [PLAN] git -C '.../kore' push 'gitea' refs/heads/main:refs/heads/main refs/tags/v0.1.15:refs/tags/v0.1.15
  [PLAN] gh release create 'v0.1.15' -R 'kore-pl/kore' --verify-tag --notes-file '.../docs/RELEASE-NOTES-0.1.15.md' -t 'v0.1.15' '.../dist/kore-0.1.15.tar.gz' '.../dist/kore-0.1.15.tar.gz.sha256'
```

摘要：

```text
  target   version   tag        HEAD      mode
  kore     0.1.15    v0.1.15    72328dd8  tag+push+release
  waf      0.9.0     v0.9.0     0032c415  tag+push+release
  site     0.10.2    v0.10.2    f3243520  tag+push+release
  index    static    -          2215031   push-only

[RESULT] dry-run 完成：预检 24 项通过，规划 32 条命令，0 个写操作。
[NEXT] bash scripts/release.sh --yes --version=0.1.15,0.9.0,0.10.2
```

### 3.1 零写入证据

| 证据 | dry-run 前 | dry-run 后 |
| --- | --- | --- |
| kore 本地 tag 数 | 22 | 22 |
| waf 本地 tag 数 | 15 | 15 |
| site 本地 tag 数 | 17 | 17 |
| 目标 tag 本地存在数（v0.1.15 / v0.9.0 / v0.10.2） | 0 / 0 / 0 | 0 / 0 / 0 |
| 目标 tag 远端存在数（kore gitea+github、waf origin、site origin 探针） | 0 | 0 |
| kore-plugins 工作树 | `?? .tmp-validate-out.txt` + `?? dist/` | 同左（未改索引、未提交） |

## 4. 失败模拟（不真改文件）

| # | 命令 | 退出码 | 输出 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | `bash scripts/release.sh --dry-run --only=dns` | **1** | `[FAIL] 非法 --only 值: dns（合法值 kore|waf|site|index）` | 参数层拒绝，未进入预检 |
| 2 | `bash scripts/release.sh --yes --only=kore` | **1** | `[FAIL] --yes 需要显式版本断言: --version=0.1.15` | `--yes` 缺版本参数，在任何写操作前退出 |
| 3 | `bash scripts/release.sh --yes --only=kore --version=9.9.9` | **1** | `[FAIL] --version 第 1 项 9.9.9 与 kore 声明版本 0.1.15 不一致` | 版本断言防止在未 bump 树上误发 |

三例均在参数/预检层退出，**没有 tag / push / release / 索引写入**，也未临时改动任何文件。

## 5. 分段与 `--skip-push`

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/release.sh --dry-run --only=waf` | 0 | 3 个 URL 预检通过；`RESULT 预检 10 项通过，规划 9 条命令` |
| `bash scripts/release.sh --dry-run --skip-push` | 0 | 序列只打印 tag 段，`--skip-push：跳过 … 三端推送、GitHub release 与回读`；摘要含后续手工推送命令 |
| `make release-dry-run` | 0 | 与 §3 同源输出，末行 `[RESULT] … 0 个写操作` |

## 6. 提交与写域核对

| commit | 内容 | 文件 |
| --- | --- | --- |
| `42cc23274b8e6b8ec16fe17b13d68cff21f5feb9` | `feat(release): 新增发布一键化 dry-run 脚本与 release-dry-run 入口（task-119）` | `scripts/release.sh`(497 行新增) / `Makefile`(+8) / `docs/RELEASE.md`(+60/−1) |
| `72328dd820e9312691f54ecb8817355496281302` | `fix(release): validate-index 可执行位判定与 dry-run 脏树口径（task-119）` | `scripts/release.sh`(+21/−6) / `docs/RELEASE.md`(+1/−1) |
| `bd9557a99d5225118a73441a891228d26beb0b1c` | `docs(verify): task-119 发布一键化 dry-run 证据（结构/输出/失败模拟/退出码）` | `.agents/verify/release-dryrun.md`(209 行新增) |

核对命令与结果：

```text
$ git show --stat --format='%H %s' 42cc232
42cc232… [agent:release-dryrun] feat(release): 新增发布一键化 dry-run 脚本与 release-dry-run 入口（task-119）
 Makefile           |   8 +
 docs/RELEASE.md    |  60 +-
 scripts/release.sh | 497 +++++
 3 files changed, 564 insertions(+), 1 deletion(-)

$ git show --stat --format='%H %s' 72328dd
72328dd… [agent:release-dryrun] fix(release): validate-index 可执行位判定与 dry-run 脏树口径（task-119）
 docs/RELEASE.md    |  2 +-
 scripts/release.sh | 21 +++++-----
 2 files changed, 17 insertions(+), 6 deletions(-)
```

- 精确 pathspec 提交（`git commit -- <paths>`），未 `git add .`、未 amend、未 push；本报告落库为 `bd9557a`（其后的「回填 commit sha」小提交只改本文件该行，不改实现）；
- 提交后 `git status --porcelain --untracked-files=no` 为空（除并发 agent 的在途改动，见 §8）；
- 未改 `kore-plugins`（索引校验只读）、未改 waf/site 仓、未触碰 `bin/kored` / `.kore-local-*` / 8787。

## 7. 真实执行未验证声明（硬口径）

**本轮只验证了 dry-run 与失败路径；`--yes` 的真实执行链路未跑**，以下动作全部**未发生**，也没有端到端证据：

1. `make -C kore build BIN=dist/kore-<ver>/kored` + kore 打包（`checksums.txt` / tar / sidecar）未实跑；
2. `git tag -a` 未执行（目标 tag 本地/远端均不存在，§3.1）；
3. 三端 `git push`（分支 + tag）未执行；
4. `gh release create` / 资产上传 / `--notes-file` 未执行；
5. release 资产 `digest` 回读、索引 `origin/main` 回读未执行；
6. 镜像端失败 WARN 语义、`--verify-tag` 行为、真实 `gh` 权限仅做了 `gh auth status`（0）与 `gh release view`（不存在）只读探测。

真实执行前必须：用户当次授权 + 发版窗口冻结 + 重跑本 dry-run（并发工作区 HEAD 可能变化）+ `--version` 与各仓声明版本一致。

## 8. 已知边界与残余风险

- **9 个 URL 口径**：`kore / waf / site × 三端`（kore 权威 `gitea`，waf/site 权威 `origin`；镜像均 `github` / `gitee`）。`--only` 分段时按选中仓 × 三端计（`--only=waf` 为 3 个）；索引仓 3 端另在预检 7 检查、不计入 9。
- **kore 包缺失是当前事实**：`dist/kore-0.1.15.tar.gz` 尚未构建，dry-run 标记 `[WARN]` 并在序列 A 打印构建命令；插件包不做代打（必须与索引 sha/size 一致），缺失直接 `exit 1`。
- **dry-run 脏树口径**：tracked 改动在 dry-run 只 WARN（共享工作区常有其他 agent 在途提交），`--yes` 直接拒绝；untracked 只计数（发布产物与验收报告属正常）。
- **`--skip-push` 后本地 tag 已存在**：不要重跑脚本（预检按 tag 已存在拒绝），按摘要区命令手工推送；已推送 tag 不允许 force push 移动（RELEASE.md §2.1）。
- **范围外**：Gitee release 仍由 `scripts/gitee-release-fill.sh` 补建；`pkg/pluginapi` SDK tag 仍按 RELEASE.md §4 单独发版；索引条目内容本身由索引任务维护，本脚本只做一致性校验与推送。
- **并发工作区**：执行期间 kore HEAD 从 `813931fa` 推进到 `72328dd`（本任务提交 + 其他 agent 提交），dry-run 摘要的 HEAD 以运行时刻为准；真实执行前应重跑。

## 9. 附：全部验证命令与退出码

| 命令 | 退出码 |
| --- | --- |
| `bash -n scripts/release.sh` | 0 |
| `bash scripts/release.sh --dry-run` | 0 |
| `make release-dry-run` | 0 |
| `bash scripts/release.sh --dry-run --only=waf` | 0 |
| `bash scripts/release.sh --dry-run --skip-push` | 0 |
| `bash scripts/release.sh --dry-run --only=dns` | 1 |
| `bash scripts/release.sh --yes --only=kore` | 1 |
| `bash scripts/release.sh --yes --only=kore --version=9.9.9` | 1 |
| `bash scripts/docs-check.sh` | 0（`5 pass, 1 warn, 0 fail`） |
