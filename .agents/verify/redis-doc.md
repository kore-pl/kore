# task-136 验收报告：redis 文档版本示例对齐 0.6.2

> 执行 agent：`[agent:redis-doc]` · 日期：2026-12-01 · 仓：`kore-plugin-redis`（`develop`）
> 插件仓提交：`1f5a59a496fb0f75ad35fdbf103fb05b67205e3d`（父 `bb6a714`）· 未 push / 未 amend / 未 `git add .`
> 写域：`kore-plugin-redis/{README.md,CONTRIBUTING.md}`、本文件（`kore/.agents/verify/`）
> 前置来源：task-134 报告 §8 已登记「README.md:139、CONTRIBUTING.md:29/68 仍引用 `dist/redis-0.6.1.tar.gz`，建议插件仓 owner 下个检查点同步」——本卡即该登记项收口。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 版本真源 | ✅ `info.json:4` / `manifest.json:3` 均为 `0.6.2` | §1 |
| 3 处引用 | ✅ README:139、CONTRIBUTING:29、CONTRIBUTING:68 的 `0.6.1` → `0.6.2` | §2 |
| store-check | ✅ exit 0；redis `DOC_VERSION_DRIFT` 由 3 条降为 **0**；`24 pass, 0 fail, 0 warn` | §3 |
| 改动范围 | ✅ `2 files changed, 3 insertions(+), 3 deletions(-)`，全部落在写域 | §4 |
| DCO | ✅ `Signed-off-by: pengtang1024 <pengtang1024@qq.com>` | §4 |
| 纪律 | ✅ 未 push / 未 amend / 未 `git add .`；插件仓工作区提交后 clean | §4 |

**一句话**：`info.json` 已 bump 到 0.6.2，三处 `dist/redis-0.6.1.tar.gz` 示例同步为 0.6.2（且 `dist/redis-0.6.2.tar.gz` 真实存在，sha 与 0.6.2 制品一致），store-check 的 redis 文档漂移从 3 条 WARN 清零。

## 1. 版本真源核对（改前）

| 文件 | 行 | 内容 |
| --- | --- | --- |
| `kore-plugin-redis/info.json` | 4 | `"version": "0.6.2"` |
| `kore-plugin-redis/manifest.json` | 3 | `"version": "0.6.2"` |
| `kore-plugin-redis/dist/redis-0.6.2.tar.gz` | — | 1521307 bytes；`.sha256` = `08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254` |

结论：文档应对齐 0.6.2，而非 0.6.1；0.6.2 dist 制品已存在，示例不是空指。

## 2. 3 处 before / after

| # | 文件:行 | before 关键串 | after 关键串 |
| --- | --- | --- | --- |
| 1 | `README.md:139` | `dist/redis-0.6.1.tar.gz` | `dist/redis-0.6.2.tar.gz` |
| 2 | `CONTRIBUTING.md:29` | `dist/redis-0.6.1.tar.gz` | `dist/redis-0.6.2.tar.gz` |
| 3 | `CONTRIBUTING.md:68` | `dist/redis-0.6.1.tar.gz` | `dist/redis-0.6.2.tar.gz` |

精确整行（`-` 改前 / `+` 改后）：

```text
# README.md:139
- **发布产物**：`make dist` → `dist/redis-0.6.1.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。
+ **发布产物**：`make dist` → `dist/redis-0.6.2.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。

# CONTRIBUTING.md:29
- | `make dist` | 打包 `dist/redis-0.6.1.tar.gz` 与同名 `.sha256` |
+ | `make dist` | 打包 `dist/redis-0.6.2.tar.gz` 与同名 `.sha256` |

# CONTRIBUTING.md:68
- 4. `make dist` 产出 `dist/redis-0.6.1.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。
+ 4. `make dist` 产出 `dist/redis-0.6.2.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。
```

## 3. store-check 证据（`kore` 仓根执行）

### 3.1 改前基线

```text
$ cd kore && bash scripts/store-check.sh
EXIT: 0
[WARN] kore-plugin-redis: DOC_VERSION_DRIFT redis info=0.6.2 doc=0.6.1 (file README.md:139)
[WARN] kore-plugin-redis: DOC_VERSION_DRIFT redis info=0.6.2 doc=0.6.1 (file CONTRIBUTING.md:29)
[WARN] kore-plugin-redis: DOC_VERSION_DRIFT redis info=0.6.2 doc=0.6.1 (file CONTRIBUTING.md:68)
DIST 检查(按 dist 文件计): 241 一致 / 0 缺件跳过 / 27 索引未收录跳过
store-check: 24 pass, 0 fail, 3 warn
```

### 3.2 改后复跑

```text
$ cd kore && bash scripts/store-check.sh
EXIT: 0
（无 redis DOC_VERSION_DRIFT / 无 kore-plugin-redis WARN 行）
DIST 检查(按 dist 文件计): 241 一致 / 0 缺件跳过 / 27 索引未收录跳过
store-check: 24 pass, 0 fail, 0 warn
```

- redis `DOC_VERSION_DRIFT`：3 → 0；
- 全局 WARN：3 → 0（改前的 3 条 WARN 全部来自本卡这 3 处，无新增/掩盖其他告警）；
- 退出码：改前 0 / 改后 0（该门禁对文档漂移只 WARN 不 FAIL，本卡验收按「exit 0 且 redis 漂移 0」双条件核对）。

## 4. 提交与改动范围

| 项 | 内容 |
| --- | --- |
| 插件仓提交 | `1f5a59a496fb0f75ad35fdbf103fb05b67205e3d` |
| 提交信息 | `[agent:redis-doc] docs(redis): 同步 README/CONTRIBUTING 发布版本示例至 0.6.2`（含 DCO Signed-off-by） |
| 父提交 | `bb6a714ee6366cc6a3802783ff7bfc7aef530fcc` |
| `git show --stat` | `CONTRIBUTING.md \| 4 ++--`、`README.md \| 2 +-`，合计 `2 files changed, 3 insertions(+), 3 deletions(-)` |
| `git show --name-only` | `CONTRIBUTING.md`、`README.md`（无第三文件） |
| 暂存方式 | `git add README.md CONTRIBUTING.md`（精确路径，未 `git add .`） |
| 提交后工作区 | `git status --porcelain` 输出 0 行（clean） |
| kore 报告提交 | 本文件随 kore 仓一次提交（`[agent:redis-doc] docs(verify): …`）；自引用无法预写 sha，取 `cd kore && git log -1 --format=%H -- .agents/verify/redis-doc.md` |

## 5. 残余风险与边界

- **`CONTRIBUTING.md:67` 的 `打 tag v0.6.1` 未改**：本卡明确「只改 3 处版本引用」，且 `DOC_VERSION_DRIFT` 正则只匹配 `dist/<id>-<ver>.tar.gz`，该 tag 示例行不在门禁覆盖内。若发版章节要求与当前版本完全一致，建议另开检查点处理，本卡未越权扩大改动。
- **未 push**：按任务卡要求，提交仅落本地 `develop`。
- **未跑 `make check`**：本卡为零代码改动的纯文档修正，验收命令由任务卡指定为 `store-check.sh`；无构建产物 / 代码路径变化需要复验。
- **G-15 跨仓变更集登记**：本卡涉及 `kore-plugin-redis` + `kore` 两仓，`.agents/BOARD.md` 不在本卡写域，留给 lead / scribe 收口登记（沿用 task-134 同口径）。
- **自证口径**：本报告为实现侧证据（命令 + 退出码 + 关键输出）；独立 verifier 可按 §3 命令幂等复跑。
