# 发版文档口径对齐验收报告（2026-12-08）

执行者：doc-fixer（implementer）｜写域：`docs/RELEASE.md`、`CHANGELOG.md` + 本报告（`.agents/verify/`，按惯例不提交）。
真源：`scripts/release.sh:34` 的 `TARGETS_ALL` = 20 项（kore + 18 插件 + index；19 代码仓 × 三端 = 57 URL）。
边界：未改 `scripts/release.sh` 或其它文件；未 git add / commit / push / tag；未碰 `.kore-local*` / `bin/kored` / `dist`。

## 1. 改动前后原文

### 1.1 RELEASE.md §6.0 覆盖表（原 207–208 → 现 207–208）

改前：

```markdown
| 18 | `service` / `sysconfig` | `kore-plugin-<id>` | `origin` | 仓内 `info.json.version` | 前置 → tag → push → release（2026-12-08 新增插件纳入） |
| 19 | `index` | `kore-plugins` | `origin` | static（推 `main`） | 仅推索引（恒最后） |
```

改后：

```markdown
| 18–19 | `service` / `sysconfig` | `kore-plugin-<id>` | `origin` | 仓内 `info.json.version` | 前置 → tag → push → release（2026-12-08 新增插件纳入） |
| 20 | `index` | `kore-plugins` | `origin` | static（推 `main`） | 仅推索引（恒最后） |
```

（描述文字逐字保留，只修序号与 index 行号。§6.0 开头「20 个 target = kore + 18 个插件仓 + index」无需改。）

### 1.2 RELEASE.md §6.1 第 218 行注释

改前：`bash scripts/release.sh --dry-run                # 全量预演（kore + 16 插件 + index，18 target）`
改后：`bash scripts/release.sh --dry-run                # 全量预演（kore + 18 插件 + index，20 target）`

### 1.3 RELEASE.md §6.1 第 222–223 行 `--version` 示例与注释

改前：

```bash
bash scripts/release.sh --yes --version=0.1.15,0.11.1,0.9.0,0.6.1,0.7.0,0.7.0,0.9.0,0.7.0,0.2.0,0.6.6,0.11.0,0.4.2,0.5.1,0.10.0,0.8.0,0.4.3,0.5.0
#                              17 个值按 §6.0 覆盖表顺序对应 kore + 16 插件（--only 选中的代码仓按 canonical 序取值）
```

改后（19 值，按 `TARGETS_ALL` canonical 序：kore + 18 插件）：

```bash
bash scripts/release.sh --yes --version=0.1.16,0.11.1,0.9.0,0.6.1,0.7.0,0.7.0,0.9.0,0.7.0,0.2.1,0.6.6,0.11.0,0.4.2,0.5.1,0.10.0,0.8.0,0.4.3,0.5.0,0.2.2,0.3.1
#                              19 个值按 §6.0 覆盖表顺序对应 kore + 18 插件（--only 选中的代码仓按 canonical 序取值）
```

逐值：kore 0.1.16 / site 0.11.1 / waf 0.9.0 / dns 0.6.1 / ssh-guard 0.7.0 / monitor 0.7.0 / ssl 0.9.0 / backup 0.7.0 / network 0.2.1 / container 0.6.6 / db-postgres 0.11.0 / runtime-node 0.4.2 / runtime-python 0.5.1 / db-mysql 0.10.0 / redis 0.8.0 / app-deploy 0.4.3 / firewall 0.5.0 / service 0.2.2 / sysconfig 0.3.1。示例仅说明、不执行发版。

### 1.4 RELEASE.md §6.2 第 236 行

改前片段：`（全量 16 仓 = 48 个；kore 权威 `gitea`、插件权威 `origin`，镜像 `github` / `gitee`）`
改后片段：`（全量 19 代码仓 = 57 个；kore 权威 `gitea`、插件权威 `origin`，镜像 `github` / `gitee`）`

### 1.5 CHANGELOG.md `## [Unreleased]` 新增 `### Fixed`

改前：

```markdown
## [Unreleased]

## [0.1.16] - 2026-12-06
```

改后：

```markdown
## [Unreleased]

### Fixed

- **发版文档口径与 20 target 脚本真源对齐**：`docs/RELEASE.md` §6.0–6.2 的覆盖表序号、`--version` 示例与 URL 预检数量此前停留在「16 插件 / 18 target / 17 个值 / 48 URL」，与 `scripts/release.sh` 的 `TARGETS_ALL`（kore + 18 插件 + index 共 20 target；19 代码仓 × 三端 = 57 URL）不符；已按脚本真源纠正，示例版本同步为各仓当前版本。示例仅作说明、不执行发版。

## [0.1.16] - 2026-12-06
```

历史版本条目一字未动。

## 2. 验证命令 + 退出码 + 关键输出

### 2.1 `cd /home/pt/Work/GolandProjects/kore-pl/kore && make docs-check`

退出码 **0**。关键输出：

```
[RUN ] docs-check
[INFO] 文档计数: 154 份（docs/**.md + .agents/**.md，不含 verify）· 证据计数: 705 份（.agents/verify/，仅参与链接检查）
[PASS] 必需文件齐全：16 项 + docs/DECISIONS 66 篇
[PASS] 全部 154 份文档元信息合规
[PASS] 检查 1909 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）
[PASS] 占位词密度合规（全部 ≤ 2 次）
[WARN] 行数越界 11 份（WARN，不阻断）
[PASS] 关键口径 '8 MiB' / 'kore.plugin.v1' / '/run/kore' 覆盖达标
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
```

（WARN 为既存 11 份长/短文档，与本次改动无关；`RELEASE.md`、`CHANGELOG.md` 不在越界名单。）

### 2.2 `cd /home/pt/Work/GolandProjects/kore-pl/kore && timeout 180 bash scripts/release.sh --dry-run --skip-push`

退出码 **1**（未超时：外层 `timeout 180` 未触发，无 124）。完整报错原文：

```
== 预检 5/7 · 目标 tag 不存在 + push target URL 预检 ==
[FAIL] kore 本地已存在 tag v0.1.16（不改写历史 tag；请 bump 版本）
```

其余关键输出（预检 1–4 全过，未进入 URL 预检）：

```
kore release · DRY-RUN · targets: kore site waf dns ssh-guard monitor ssl backup network container db-postgres runtime-node runtime-python db-mysql redis app-deploy firewall service sysconfig index · skip-push
[ OK ] 工具链与 20 个仓目录就位
[WARN] kore tracked 改动 2 项：dry-run 继续（--yes 会拒绝）， M CHANGELOG.md  M docs/RELEASE.md
[ OK ] validate-index.sh exit 0（6 项通过）
[ OK ] kore dist 已就绪 sha=dc7368ae size=5457309（sidecar 自洽；内核不进索引，无索引对照）
[ OK ] site v0.11.1 / waf v0.9.0 / dns v0.6.1 / ssh-guard v0.7.0 / monitor v0.7.0 / ssl v0.9.0 / backup v0.7.0 / network v0.2.1 / container v0.6.6 / db-postgres v0.11.0 / runtime-node v0.4.2 / runtime-python v0.5.1 / db-mysql v0.10.0 / redis v0.8.0 / app-deploy v0.4.3 / firewall v0.5.0 / service v0.2.2 / sysconfig v0.3.1 安装期校验通过（kored verify-package）
```

（上面逐仓版本为原文逐行归并展示；脚本逐行输出见运行日志。此输出与 `--version` 示例的 19 个值逐一吻合。失败因工作区既有本地 tag，按禁改写历史口径不删 tag、不绕过；非网络/远端不可达失败，未做重试。）

### 2.3 `cd /home/pt/Work/GolandProjects/kore-pl/kore && timeout 90 bash scripts/release.sh --dry-run --skip-push --only=kore`

退出码 **1**（窄面补证，同一失败点）：

```
kore release · DRY-RUN · targets: kore · skip-push
[ OK ] 工具链与 1 个仓目录就位
[WARN] kore tracked 改动 2 项：dry-run 继续（--yes 会拒绝）， M CHANGELOG.md  M docs/RELEASE.md
[ OK ] kore HEAD=641728da branch=main tracked=dirty(2) untracked=70
[ OK ] validate-index.sh exit 0（6 项通过）
[ OK ] kore dist 已就绪 sha=dc7368ae size=5457309（sidecar 自洽；内核不进索引，无索引对照）
== 预检 5/7 · 目标 tag 不存在 + push target URL 预检 ==
[FAIL] kore 本地已存在 tag v0.1.16（不改写历史 tag；请 bump 版本）
```

### 2.4 `cd /home/pt/Work/GolandProjects/kore-pl && git -C kore diff --stat`

退出码 **0**：

```
 CHANGELOG.md    |  4 ++++
 docs/RELEASE.md | 12 ++++++------
 2 files changed, 10 insertions(+), 6 deletions(-)
```

### 2.5 `cd /home/pt/Work/GolandProjects/kore-pl && git -C kore diff -- docs/RELEASE.md CHANGELOG.md`

退出码 **0**。逐 hunk 回读：CHANGELOG 仅 `## [Unreleased]` 下新增 4 行（Fixed 标题 + 1 条）；RELEASE.md 仅 4 处 hunk——第 207–208 行序号、第 218 行注释、第 222–223 行 `--version` 与注释、第 236 行 URL 数。无夹带其它改动。

## 3. 残留 grep 结果

命令：`cd /home/pt/Work/GolandProjects/kore-pl/kore && sed -n '192,240p' docs/RELEASE.md | grep -nE '16 插件|18 target|17 个值|48 URL|全量 16|16 仓'`
结果：**无输出，grep 退出码 1（无匹配）**，即 §6.0–§6.2 已无旧口径残留。
另用 `tools.grep` 宽模式（含新词「18 插件」）复核，命中的仅第 218、223 行两句新文案，无旧值。第 213 行「原 13 target」是历史实跑记录，按任务要求未改。

## 4. 未验证 / 失败项

- **全量 dry-run 未通过**：exit 1，预检 5 因 `kore` 本地已存在 `v0.1.16` tag 中止（原文见 §2.2）；未进入 57 个 URL 的 `git ls-remote` 预检，故 **57 这个数未由实跑 URL 计数验证**，仅由 `TARGETS_ALL` 静态核得（19 × 3）并与文档对齐。不删 tag、不 bump 版本、不重跑绕过。
- 三端 push / `gh release create` / 索引推送 / tag 创建：均未执行（dry-run 默认零写入，且前置已失败）。
- `--version` 示例未真正执行发版；19 个值的正确性来自脚本预检 4 的逐仓 `kored verify-package` 输出交叉印证。
- 网络 / 远端可达性未验证（预检 5 未进入 URL 探测阶段），无网络类报错可记录。
- 本报告及两份文档均未 git add / commit；按 `.agents/verify/` 惯例本报告不提交。
