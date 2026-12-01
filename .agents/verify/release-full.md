# task-177 · release-full 验收报告（scripts/release.sh --only 逐插件扩展 + RELEASE.md §6 覆盖面）

- agent: release-full（发布侧执行）｜日期: 2026-12-01
- 写域: `scripts/release.sh`、`docs/RELEASE.md`、`.agents/verify/release-full.md`（git diff 已核对只含写域）
- 关联: 任务卡 task-177；索引侧缺陷修复 task-179（sshguard size_bytes）

## 1. 覆盖面（脚本改动摘要）

`scripts/release.sh` 从 4 target（kore/waf/site/index）扩展为 **13 target = kore + 11 插件仓 + index（恒最后）**：

- target 集：`kore site waf dns ssh-guard container db-postgres runtime-node runtime-python db-mysql redis app-deploy index`，canonical 顺序如上（与 `--only` 书写顺序无关）；
- 泛化映射：`repo_of` → `../kore-plugin-<id>`、`ghrepo_of` → `kore-pl/kore-plugin-<id>`、`derive_version` → 插件仓 `info.json.version`（kore 仍读根 `Makefile` 的 `VERSION ?=`）；删除死代码 `branch_of`（全脚本无调用点，分支一律取预检 2 记录的 `BRANCH[<t>]` 实测值）；
- 每仓步骤：前置（tracked 干净树 / HEAD+分支 / 本地+三端 tag 不存在 / dist sha+size 与索引逐字一致 / URL 预检）→ annotated tag（显式钉 HEAD sha）→ 三端 push（权威源先、`github`/`gitee` 镜像后）→ `gh release create` 挂 `dist/<id>-<ver>.tar.gz` + `.sha256` → **打印** Gitee 补建引用 `bash scripts/gitee-release-fill.sh --dir <仓> --require-dist`（不代跑；GITEE_TOKEN 经环境注入，幂等补建见 docs/GITEE-MIRROR.md §8.4）；skip-push 分支同样打印该引用；
- URL 预检汇总行泛化为「n 仓 × 三端」（全量 12 仓 = 36 个 URL）；
- 未纳入 target 集的插件（echo/file/ssl/integrity/cron/monitor/logs/runtime-php/backup/firewall/terminal/process/discover）按 docs/RELEASE.md §6.0 明确为脚本范围外。

`docs/RELEASE.md` §6 同步：新增 §6.0 覆盖面表（13 target / 权威 remote / 版本声明来源 / 序列形态）、§6.1 用法更新（--only 逐插件 id、--version 12 值示例）、§6.2 第 5 条改 n 仓口径、§6.3 序列表新增 E2 行（Gitee 补建引用）、§6.5 更新 Gitee 口径。

## 2. 静态与用法检查

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 语法 | `bash -n scripts/release.sh` | exit 0 |
| usage 自检 | `bash scripts/release.sh --help` | exit 0，头部 25 行完整打印（usage 范围 `sed -n '2,25p'` 已同步） |

## 3. dry-run 分段实跑（12 target：kore + 10 插件 + index，排除 ssh-guard）

```
bash scripts/release.sh --dry-run --only=kore,site,waf,dns,container,db-postgres,runtime-node,runtime-python,db-mysql,redis,app-deploy,index
```

- 退出码 **0**；`[RESULT] dry-run 完成：预检 74 项通过，规划 114 条命令，0 个写操作。`
- 7 段预检全过：索引验签 exit 0（6 项）、kore dist sha=b525448f size=5194805（sidecar + RELEASE-NOTES-0.1.15.md 资产表逐字一致）、10 插件 dist sha/size 与索引逐字一致、36 URL 预检（12 仓 × 三端）全过、GitHub release 状态确认不存在、索引推送状态确认；
- 序列输出样例（redis v0.6.2）：完整打印 annotated tag 命令（显式钉 sha `1f5a59a496fb…`）、`cat-file -t` / `rev-parse ^{}` 回读规划、`gh release create 'v0.6.2' -R 'kore-pl/kore-plugin-redis' --verify-tag -t 'v0.6.2' -n 'redis v0.6.2' '<dist>/redis-0.6.2.tar.gz' '<dist>/redis-0.6.2.tar.gz.sha256'`、以及 `[PLAN] Gitee 补建引用: bash scripts/gitee-release-fill.sh --dir '…/kore-plugin-redis' --require-dist`；
- 单 id 分段冒烟：`--dry-run --only=redis` → exit 0（预检 10 项 / 规划 10 条）。

## 4. 全量 11 插件 dry-run —— 首轮被索引数据缺陷阻断（详见 §5）

```
bash scripts/release.sh --dry-run
```

- 首轮退出码 **1**，失败点：`[FAIL] ssh-guard dist size 与索引不一致: dist=2888389 索引=2888388`——前置门禁按设计工作（dist sha+size 与索引逐字比对在 site/waf/dns 已各验证通过后才在 ssh-guard 拦下）。

## 5. 跨写域数据缺陷与修复闭环（task-179）

- 取证（只读）：`kore-plugin-ssh-guard/dist/ssh-guard-0.6.0.tar.gz` 实测 2888389 字节、sha256 `950cc2ddef66…573`，sidecar 一致；索引 `index/plugins.json` 的 ssh-guard 条目 sha256 与 dist **完全一致**、仅 `size_bytes` 少记 1 字节（2888388）。即索引 sha 正确、size 为收录侧记账错误；收录 commit：kore-plugins `ea7130a [agent:sshguard-prod] chore(index): 收录 ssh-guard 0.6.0（production）并重签索引`。
- 其余 10 包 dist × 索引逐项复核（python 独立计算 sha/size）：site/waf/dns/container/db-postgres/runtime-node/runtime-python/db-mysql/redis/app-deploy 全部 OK，无第二处不一致；
- 处置：该修复在 kore-plugins 索引仓（改 `size_bytes` → 2888389 + `versions.lock.json` + 重签 + market 重建），**不在本任务写域**，报 lead 后派发 task-179（sshg-size-fix）；已落地：kore-plugins commit `74ae8ad`（ssh-guard size_bytes=2888389 + 重签），validate-index 全量验签恢复通过（由 §6 全量 dry-run 预检 3 复核）。

## 6. 全量 11 包 dry-run —— 索引修复后复跑（最终）

```
bash scripts/release.sh --dry-run
```

- 退出码 **0**；`[RESULT] dry-run 完成：预检 80 项通过，规划 124 条命令，0 个写操作。`
- 13 target 摘要（全量）：kore 0.1.15（HEAD 113b0c5c）/ site 0.10.2 / waf 0.9.0 / dns 0.5.4 / ssh-guard 0.6.0 / container 0.6.3 / db-postgres 0.6.1 / runtime-node 0.4.2 / runtime-python 0.5.1 / db-mysql 0.6.2 / redis 0.6.2 / app-deploy 0.4.3（均 tag+push+release）+ index（HEAD 74ae8ad，push-only，恒最后）；
- ssh-guard 条目修复后预检 4 通过：`ssh-guard v0.6.0 dist sha/size 与索引逐字一致（sha=950cc2dd size=2888389）`；
- 真实执行命令规划（[NEXT] 原文）：`bash scripts/release.sh --yes --version=0.1.15,0.10.2,0.9.0,0.5.4,0.6.0,0.6.3,0.6.1,0.4.2,0.5.1,0.6.2,0.6.2,0.4.3`（12 值按 §6.0 canonical 序）。

### 6.1 索引单选与 skip-push 复跑（确认瞬态验签失败消失）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/release.sh --dry-run --only=index` | 0 | 预检 8 项 / 规划 4 条（validate-index 验签恢复通过） |
| `bash scripts/release.sh --dry-run --only=redis --skip-push` | 0 | 预检 9 项 / 规划 7 条；skip 分支同样打印 Gitee 补建引用 |

## 7. 零写操作独立复核（脚本外证据）

同一 bash 调用内前后快照夹 dry-run 实跑，共两轮独立复核：

- 第一轮：夹「全量 11 包 dry-run（exit 1，索引缺陷期）+ 12 分段 dry-run（exit 0）」——13 仓逐仓 `git tag -l` 列表 sha + tag 数、`git status --porcelain -uall` sha、HEAD sha，A/B 完全一致（diff 零差异）；`kore-plugins/index/plugins.json` sha256 与 12 个目标版本 dist（11 插件 + kore-0.1.15 + RELEASE-NOTES-0.1.15.md）mtime/size 前后一致；
- 第二轮（索引修复后）：夹「全量 11 包 dry-run（exit 0）+ index 单选 + redis skip-push」——同口径快照 diff 零差异；
- 结论：**多轮 dry-run 全程 0 写操作**（独立于脚本自身 `[RESULT]` 声明的复核）。

## 8. 失败模拟（exit 1 × 5，全部零写）

| # | 命令 | 退出码 | FAIL 行原文 |
| --- | --- | --- | --- |
| FS1 | `bash scripts/release.sh --dry-run --only=bogus` | 1 | `非法 --only 值: bogus（合法值 kore\|site\|waf\|dns\|ssh-guard\|container\|db-postgres\|runtime-node\|runtime-python\|db-mysql\|redis\|app-deploy\|index）` |
| FS2 | `bash scripts/release.sh --dry-run --only=kore,waf --version=0.1.15` | 1 | `--version 需要 2 个值（按 kore waf 顺序），实际 1 个` |
| FS3 | `bash scripts/release.sh --dry-run --only=kore --version=0.1.14` | 1 | `--version 第 1 项 0.1.14 与 kore 声明版本 0.1.15 不一致` |
| FS4 | `bash scripts/release.sh --yes --only=kore` | 1 | `--yes 需要显式版本断言: --version=0.1.15` |
| FS5（前置失败实跑） | `bash scripts/release.sh --dry-run`（ssh-guard 索引 size 未修时） | 1 | `ssh-guard dist size 与索引不一致: dist=2888389 索引=2888388` |

## 9. docs-check

`make docs-check` → `docs-check: 5 pass, 1 warn, 0 fail`，门禁通过（1 WARN 不阻断），exit 0。

## 10. 提交

- 单次提交（lead 指定口径）：`[agent:release-full] feat(release): --only 扩展 11 插件仓逐仓序列与 Gitee 补建引用，RELEASE.md §6 补覆盖面（task-177）`，含写域三文件 `scripts/release.sh` / `docs/RELEASE.md` / `.agents/verify/release-full.md`；sha 见交付回报与 `git log --grep='release-full'`（本文件与代码同一提交，无法内置自身 sha）。
- 未 push / 未 amend / 未 `git add .`（精确路径提交；提交前 `git status --short` 与 `git diff --stat` 核对只含写域三文件）。

## 11. 真实执行未验证声明

本轮只做 dry-run、分段 dry-run 与失败模拟；**真实执行路径（`--yes` 下的 tag 创建、三端 push、`gh release create`、索引推送与回读）未做端到端验证**——按脚本契约需用户当次授权 + 发版窗口冻结 + tracked 干净树后才可运行。dry-run 已覆盖预检逻辑与全部命令生成（最终轮 124 条规划命令逐条打印），但「命令真实跑通」与「远端状态」属未验证范围。

## 12. 残余风险与边界

- kore 包构建分支（dist 缺失时 `make build` + 打包路径）仅打印未真跑：本轮 kore-0.1.15 包已就绪，走「已就绪」分支；
- `gitee-release-fill.sh` 引用为打印不执行，Gitee 侧 release 补建属后续人工动作（token 注入见 GITEE-MIRROR §8.3）；
- 全量 11 包 dry-run 的 exit 0 以索引修复（task-179，kore-plugins 74ae8ad）为前置：索引侧再次出现 sha/size 记账不一致时，预检 4 会按设计再次拦截（§5 为实例）。
