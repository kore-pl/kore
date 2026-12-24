# task-165 验收报告：两份报告入库 + CHANGELOG Unreleased 补条 + docs-check 复跑（r20-scribe）

> 执行 agent：`[agent:r20-scribe]` · 日期：2026-12-01 · 类型：scribe 收口（报告入库 + 变更日志 + 门禁复跑）
> 写域：`.agents/verify/cnt-tcg.md`、`.agents/verify/cron-real.md`、`CHANGELOG.md`、本报告
> 纪律：未 push、未 amend、未 `git add .`、未改写历史；一次提交 `[agent:r20-scribe]`

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| ① 两份未入库验收报告提交 | ✅ `cnt-tcg.md` / `cron-real.md` 精确 add 后入库 | §2.1 提交 stat |
| ② CHANGELOG Unreleased/Fixed 补条 | ✅ 顶部新增 `## [Unreleased]` + `### Fixed`，商店批量升级条目指向 `530e171` | §3 diff |
| ③ docs-check 复跑 exit 0 | ✅ before / after 均 `5 pass, 1 warn, 0 fail`，门禁通过 | §4 |
| 提交 | `a1f8edf3ceb3faedea7d64f6ee4c260b05e65b2f`（3 files，185 insertions，全在写域） | §2 |
| 残余 | 无；其余 untracked 文件（52 个）均属其他任务写域，未触碰 | §5 |

**一句话结论**：两份真实故障注入验收报告（container timeout+cgroup / cron 四类真实注入）随 `a1f8edf` 入库、CHANGELOG 顶部补上商店批量升级过期 `latest_version` 的修复条目（实现 `530e171`）、docs-check before/after 双跑均 exit 0，跟踪文件 diff 严格为零。

## 1. 三件交付逐项

### 1.1 两份未入库验收报告

- `.agents/verify/cnt-tcg.md`（11511 B，task-161：container timeout + cgroup 故障转真，真跑 11/11 PASS）
- `.agents/verify/cron-real.md`（8418 B，task-162：cron 四类真实故障注入全落地，真跑全绿）
- 入库前自检：G-30 明文凭据模式（`MYSQL_*` / `REDIS_*` / `ADMIN_PASSWORD=` / `"password"` / `"secret"` / `"token"`）两文件 grep 零命中（exit 1）。

### 1.2 CHANGELOG.md

顶部（`## [0.1.15]` 之前）按 Keep a Changelog 规范新增：

```markdown
## [Unreleased]

### Fixed

- **商店批量升级用过期 `latest_version` 整批失败**：商店页批量升级沿用打开面板时的旧
  `latest_version`，索引刷新后与当前版本不一致，逐项报「索引版本为 X，请求 Y」整批失败；
  已改为先刷新索引/插件列表并按当前 `latest_version` 重试。实现 `530e171`。
```

口径核对：`530e171` 存在于本仓 log，原提交 `fix(web/plugins-view): 批量升级先刷新索引/插件列表并按当前 latest_version 重试`，仅动 `web/plugins-view.js`（+282/-44），与条目内容一致。

### 1.3 docs-check 复跑

`bash scripts/docs-check.sh`：**before exit 0、after exit 0**，两轮均 `docs-check: 5 pass, 1 warn, 0 fail / 结果: 门禁通过（1 WARN 不阻断）`。1 WARN 为 `docs/DESIGN-REDUCTION.md` 等 9 个文档行数越界（期望 100–400），属既有告警，与本任务改动无关（CHANGELOG.md 与 `.agents/verify/` 均不在 docs-check 扫描面）。

## 2. 提交

```
a1f8edf3ceb3faedea7d64f6ee4c260b05e65b2f
[agent:r20-scribe] docs(verify): 收录 cnt-tcg/cron-real 真实故障注入验收报告并补 CHANGELOG 商店批量升级修复条目

 .agents/verify/cnt-tcg.md   | 116 +++++++++++++++++++
 .agents/verify/cron-real.md |  61 +++++++++++
 CHANGELOG.md                |   8 +++
 3 files changed, 185 insertions(+)
```

- HEAD 父提交：`34d8cf1`（round20 §9 勘误）。仅本地 commit，未 push / 未 amend。
- 竞态防护：共享工作树按 AGENTS.md §3 提交原子性④走 **`GIT_INDEX_FILE` 临时索引**提交——提交内容恒等于我的 3 个写域路径，不经过共享暂存区，不受并发 agent 的 add/commit 竞态影响；提交后回同步真实索引（三路径工作区内容 == 新 HEAD），真实暂存区零残留。
- 过程记录：首次尝试因 `mktemp` 预建空索引文件被 git 拒读（`fatal: 索引文件比预期的小`，exit 128）失败 1 次；改为路径不预建由 git 自建后一次通过。失败前后工作区改动核对无缺损（`M CHANGELOG.md` + 两 `??` 原样保留）。

## 3. CHANGELOG diff（提交内实测）

```
@@ -3,6 +3,14 @@
 本项目的所有重要变更都记录在这里。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
 版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

+## [Unreleased]
+
+### Fixed
+
+- **商店批量升级用过期 `latest_version` 整批失败**：商店页批量升级沿用打开面板时的旧
+  `latest_version`，索引刷新后与当前版本不一致，逐项报「索引版本为 X，请求 Y」整批失败；
+  已改为先刷新索引/插件列表并按当前 `latest_version` 重试。实现 `530e171`。
+
 ## [0.1.15] - 2026-12-01
```

## 4. docs-check before / after

| 轮次 | 命令 | 退出码 | 汇总 |
| --- | --- | --- | --- |
| before（改动前基线） | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` · 门禁通过（1 WARN 不阻断） |
| after（提交 `a1f8edf` 后） | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` · 门禁通过（1 WARN 不阻断） |

## 5. 写域核对（after 快照）

- 跟踪文件改动：`git status --porcelain | grep -v '^??'` → **空**（除本次提交外，全仓跟踪文件零未提交改动；`git diff` 为空）。
- untracked：52 个，全部为其他任务写域（`dist/`、`data/`、其他 verify 报告与截图等），本轮零触碰；本轮提交后新增 untracked 仅本报告 `.agents/verify/r20-scribe.md`（写域内）。
- 三条写域路径 `git status --short` 提交后全部干净（无输出）。

## 6. 复盘

- 临时索引提交路径在此环境有一条硬事实：**索引文件路径必须不存在、由 git 自建**，预建空文件必触发 `索引文件比预期的小`——共享树竞态防护的固定姿势应写成「唯一路径 + rm 确保不存在」，而非 mktemp。
- CHANGELOG 无既有 `[Unreleased]` 段，本次按 Keep a Changelog 在文件头与最新版本段之间新建；后续 agent 补 Unreleased 条目时沿用该段，勿再各起一段。
