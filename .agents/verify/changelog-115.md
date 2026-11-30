> 状态: pass · 归属: scribe（changelog-115 / task-87）· 更新: 2026-12-01 · 写域: `CHANGELOG.md`、`.agents/verify/changelog-115.md`

# task-87 · CHANGELOG 0.1.15 条目缺口补齐

## 1. 结论

0.1.15 段已补齐 ADR-0071 / `root_actions` 16→20 / ADR-0070 18/2 / G02 闭环 / site 0.10.2、waf 0.9.0
配套 / `crashes` 字段，并保留既有门禁条目不重复；`docs-check` 与 `copy-consistency-check` 均 exit 0。
主提交 `c88fbef` 只含 `CHANGELOG.md`；未 push、未 amend、未 `git add .`、未打 tag。

## 2. before

- 任务开始 HEAD：`dc86323`；主提交父提交：`dc06cde`（并行 verify 提交，未触碰 `CHANGELOG.md`）。
- 0.1.15 段：47 行，仅覆盖 R4 批次（ADR-0068 P1-K1/K2、WAF CC 前端、门禁/机制改进、版本元数据）。
- 缺口取证：`grep -nE '0071|root_actions|18/2|G02|0\.9\.0|0\.10\.2|crashes' CHANGELOG.md` 全部 0 命中；
  `.agents/verify/release-prep-r8.md` 风险表把该缺口列为 **P0**（ADR-0071 / root_actions 20 / ADR-0070 未收录）。

## 3. after

0.1.15 段 47 → 95 行；本提交 `53 insertions(+), 5 deletions(-)`，新增 7 条：

| 分类 | 条目 | 证据 |
| --- | --- | --- |
| Added | WAF P1 状态回读前端（`p1Status.rules` 回填 / `rules_error` 只提示） | `e32d5d3` |
| Added | ADR-0071 supervisor 崩溃自动退避重试（3 次 / 1s·2s·4s / 成功清零 / 耗尽 `failed`） | `dc793f5` / `28d6ea5` / E2E `8686ed2` |
| Added | 插件视图 `crashes` 字段（与 `restarts` 分开、纯追加） | `4c110eb` |
| Changed | `root_actions` 上限 16→20（三处实现同改，waf 20/20） | `c7da730` |
| Changed | ADR-0070 产品分级 17/3→18/2（附 B1–B3 技术债） | `2289f98` |
| Changed | G02 流量层闭环（CC + P1 真机 E2E） | `ff76d59` / `b2253c8` |
| 版本元数据 | site 0.10.2 / waf 0.9.0 配套（`requires_kore >=0.1.15 <0.2.0`） | `b2253c8` / 两仓 `info.json` |

去重与格式：

- 「门禁/机制改进」条目在 0.1.15 原段已存在，本轮**未重复新增**，仅保留原文；
- 「文档同步」条目保留原文，未改写；
- 段首 intro 由「R4 批次（task-49/52/55）」更新为整版收口口径，与新增条目一致；
- 条目沿用既有格式：`### Added` / `### Changed` / `### 版本元数据`、加粗主题 + 细节 + 实现 commit。

## 4. 验证（命令 + 退出码）

| 检查 | 命令（cwd=`kore`） | 退出码 / 关键输出 |
| --- | --- | --- |
| 文档门禁 | `bash scripts/docs-check.sh` | **0** · `docs-check: 5 pass, 1 warn, 0 fail`（WARN 为既有 11 份 docs 行数越界，与本轮无关） |
| 文案一致性 | `bash scripts/copy-consistency-check.sh` | **0** · `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |
| 提交范围 | `git show --stat --format='%h %s' c88fbef` | **1 file changed** · `CHANGELOG.md`（+53 / −5） |
| 提交 diff | `git diff --name-only c88fbef^ c88fbef` | **`CHANGELOG.md`**（唯一路径） |
| 工作树 | `git status --short CHANGELOG.md`（commit 后） | **空** |
| 推送状态 | `git status -sb \| head -1` | `## main...origin/main [领先 147]`（本地未推；本会话未执行 push） |

## 5. 提交

- 主提交（CHANGELOG）：`c88fbef` `[agent:changelog-115] docs(changelog): 补 0.1.15 条目缺口（ADR-0071/root_actions 20/ADR-0070/G02/配套/crashes）`
- 本报告提交：见 `git log -1 -- .agents/verify/changelog-115.md`（文件不能自包含自身 sha；未用 amend 回填）
- 提交使用临时索引（`GIT_INDEX_FILE`）只装写域路径，未触碰共享暂存区；提交后按路径同步真实索引，
  `git status --short CHANGELOG.md` 为空。

## 6. 约束核对

- 写域：仅 `CHANGELOG.md`（主提交）与本报告（验收物），无源码 / 配置 / 协议改动；
- 未 push、未 amend、未 rebase、未 `git add .`、未打 tag；
- 未改动 `docs/`、插件仓、索引仓，也未触碰运行态资产；
- 两仓 `info.json` 实测：site `0.10.2` / waf `0.9.0`，`requires_kore` 均为 `>=0.1.15 <0.2.0`，waf `root_actions` 恰 20 条。

## 7. 残余风险

- `docs-check` 的 1 个 WARN 是既有 docs 行数越界，不阻断，与本轮无关；
- 0.1.15 版本行日期仍为 `2026-11-30`（既有条目未改）；若发版日按 `2026-12-01` 记录，应由发版卡统一处理，
  本轮不擅自改版本行；
- 本报告只核 `CHANGELOG` 与两条门禁，不替代发版卡的完整 `make check` 与三仓发布验收。
