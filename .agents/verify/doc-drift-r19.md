# task-145 验收报告：container 0.6.3 / app-deploy 0.4.3 文档版本漂移 8 处收口

> 执行 agent：`[agent:doc-drift-r19]` · 日期：2026-12-01 · 任务卡：task-145
> 仓/分支：`kore-plugin-container`（`develop`）、`kore-plugin-app-deploy`（`main`）
> 提交：container `9c465177398b9f6dc1b260ddfad3bf27922e9dd5`、app-deploy `4056c732bc52b3f5b1d38d17917c6937e7b7827a`
> 写域：`kore-plugin-container/{README.md,CONTRIBUTING.md}`、`kore-plugin-app-deploy/{README.md,CONTRIBUTING.md}`、本文件
> 纪律：未 push / 未 amend / 未 `git add .`；只改 8 处版本串，未删除任何内容。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 版本真源 | ✅ `info.json` / `manifest.json` 均 `0.6.3`（container）、`0.4.3`（app-deploy） | §1 |
| 8 处引用 | ✅ container README:174/201 + CONTRIBUTING:29/47、app-deploy README:118/144 + CONTRIBUTING:29/47，`0.6.2/0.4.2` → `0.6.3/0.4.3` | §2 |
| store-check | ✅ exit 0；`DOC_VERSION_DRIFT` 由 8 条降为 **0**；`24 pass, 0 fail, 0 warn` | §3 |
| 改动范围 | ✅ 两仓各 `2 files changed, 4 insertions(+), 4 deletions(-)`，全部落在写域 | §4 |
| 提交 | ✅ 两仓各一次提交 `[agent:doc-drift-r19]`，均含 DCO `Signed-off-by` | §4 |
| 纪律 | ✅ 未 push / 未 amend / 未 `git add .`；两仓提交后工作区 clean | §4 |

**一句话**：两仓 `info.json` 真源已是 0.6.3 / 0.4.3，8 处 `dist/<id>-<旧版本>.tar.gz` 文档示例同步到真源版本后，store-check 的文档漂移 WARN 由 8 条清零，两仓各落一次带 DCO 的本地提交。

## 1. 版本真源核对（改前）

| 文件 | 行 | 内容 |
| --- | --- | --- |
| `kore-plugin-container/info.json` | 4 | `"version": "0.6.3"` |
| `kore-plugin-container/manifest.json` | 3 | `"version": "0.6.3"` |
| `kore-plugin-container/dist/container-0.6.3.tar.gz` | — | 存在（文档示例不是空指） |
| `kore-plugin-app-deploy/info.json` | 4 | `"version": "0.4.3"` |
| `kore-plugin-app-deploy/manifest.json` | 3 | `"version": "0.4.3"` |
| `kore-plugin-app-deploy/dist/app-deploy-0.4.3.tar.gz` | — | 存在（文档示例不是空指） |

结论：文档应对齐 `0.6.3` / `0.4.3`，而不是旧的 `0.6.2` / `0.4.2`。

## 2. 8 处 before / after

| # | 文件:行 | before 关键串 | after 关键串 |
| --- | --- | --- | --- |
| 1 | `container/README.md:174` | `dist/container-0.6.2.tar.gz` | `dist/container-0.6.3.tar.gz` |
| 2 | `container/README.md:201` | `dist/container-0.6.2.tar.gz` | `dist/container-0.6.3.tar.gz` |
| 3 | `container/CONTRIBUTING.md:29` | `dist/container-0.6.2.tar.gz` | `dist/container-0.6.3.tar.gz` |
| 4 | `container/CONTRIBUTING.md:47` | `dist/container-0.6.2.tar.gz` | `dist/container-0.6.3.tar.gz` |
| 5 | `app-deploy/README.md:118` | `dist/app-deploy-0.4.2.tar.gz` | `dist/app-deploy-0.4.3.tar.gz` |
| 6 | `app-deploy/README.md:144` | `dist/app-deploy-0.4.2.tar.gz` | `dist/app-deploy-0.4.3.tar.gz` |
| 7 | `app-deploy/CONTRIBUTING.md:29` | `dist/app-deploy-0.4.2.tar.gz` | `dist/app-deploy-0.4.3.tar.gz` |
| 8 | `app-deploy/CONTRIBUTING.md:47` | `dist/app-deploy-0.4.2.tar.gz` | `dist/app-deploy-0.4.3.tar.gz` |

精确整行（`-` 改前 / `+` 改后；行号改前后不变）：

```text
# container/README.md:174
-tar -tzf dist/container-0.6.2.tar.gz
+tar -tzf dist/container-0.6.3.tar.gz

# container/README.md:201
-- **发布产物**：`make dist` → `dist/container-0.6.2.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。
+- **发布产物**：`make dist` → `dist/container-0.6.3.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。

# container/CONTRIBUTING.md:29
-| `make dist` | 打包 `dist/container-0.6.2.tar.gz` 与同名 `.sha256` |
+| `make dist` | 打包 `dist/container-0.6.3.tar.gz` 与同名 `.sha256` |

# container/CONTRIBUTING.md:47
-4. `make dist` 产出 `dist/container-0.6.2.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。
+4. `make dist` 产出 `dist/container-0.6.3.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。

# app-deploy/README.md:118
-tar -tzf dist/app-deploy-0.4.2.tar.gz | head -1   # info.json
+tar -tzf dist/app-deploy-0.4.3.tar.gz | head -1   # info.json

# app-deploy/README.md:144
-- **发布产物**：`make dist` → `dist/app-deploy-0.4.2.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。
+- **发布产物**：`make dist` → `dist/app-deploy-0.4.3.tar.gz` + `.sha256`（位级可复现，连跑两次 sha 相同）。

# app-deploy/CONTRIBUTING.md:29
-| `make dist` | 打包 `dist/app-deploy-0.4.2.tar.gz` 与同名 `.sha256` |
+| `make dist` | 打包 `dist/app-deploy-0.4.3.tar.gz` 与同名 `.sha256` |

# app-deploy/CONTRIBUTING.md:47
-4. `make dist` 产出 `dist/app-deploy-0.4.2.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。
+4. `make dist` 产出 `dist/app-deploy-0.4.3.tar.gz` + `.sha256`；tag 的 release 附件就是这两个文件。
```

## 3. store-check 证据（`kore` 仓根执行）

### 3.1 改前基线

```text
$ cd kore && bash scripts/store-check.sh
[OK] kore-plugin-app-deploy (desc-source: name)
[WARN] kore-plugin-app-deploy: DOC_VERSION_DRIFT app-deploy info=0.4.3 doc=0.4.2 (file README.md:118)
[WARN] kore-plugin-app-deploy: DOC_VERSION_DRIFT app-deploy info=0.4.3 doc=0.4.2 (file README.md:144)
[WARN] kore-plugin-app-deploy: DOC_VERSION_DRIFT app-deploy info=0.4.3 doc=0.4.2 (file CONTRIBUTING.md:29)
[WARN] kore-plugin-app-deploy: DOC_VERSION_DRIFT app-deploy info=0.4.3 doc=0.4.2 (file CONTRIBUTING.md:47)
[OK] kore-plugin-container (desc-source: name)
[WARN] kore-plugin-container: DOC_VERSION_DRIFT container info=0.6.3 doc=0.6.2 (file README.md:174)
[WARN] kore-plugin-container: DOC_VERSION_DRIFT container info=0.6.3 doc=0.6.2 (file README.md:201)
[WARN] kore-plugin-container: DOC_VERSION_DRIFT container info=0.6.3 doc=0.6.2 (file CONTRIBUTING.md:29)
[WARN] kore-plugin-container: DOC_VERSION_DRIFT container info=0.6.3 doc=0.6.2 (file CONTRIBUTING.md:47)
...
DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过
store-check: 24 pass, 0 fail, 8 warn
EXIT=0
```

### 3.2 改后复跑（两仓提交后）

```text
$ cd kore && bash scripts/store-check.sh
EXIT=0
[WARN] 行数: 0
[OK] kore-plugin-app-deploy (desc-source: name)
[OK] kore-plugin-container (desc-source: name)
...（其余 22 仓均 [OK]，无 DOC_VERSION_DRIFT）
DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过
store-check: 24 pass, 0 fail, 0 warn
```

- `DOC_VERSION_DRIFT`：8 → 0（改前 8 条 WARN 全部来自本卡这 8 处，无其他仓/其他判据的 WARN 被掩盖）；
- 全局 WARN：8 → 0；退出码：改前 0 / 改后 0（该门禁对文档漂移只 WARN 不 FAIL，本卡按 `exit 0` 且 `0 warn` 双条件验收）；
- `DIST 检查` 计数改前改后一致（243 一致 / 0 缺件 / 27 未收录），纯文档改动未影响 dist sha 比对面。

## 4. 提交与改动范围

| 项 | `kore-plugin-container` | `kore-plugin-app-deploy` |
| --- | --- | --- |
| 提交 sha | `9c465177398b9f6dc1b260ddfad3bf27922e9dd5` | `4056c732bc52b3f5b1d38d17917c6937e7b7827a` |
| 父提交 | `c4de0e51df428e1dcb4387cee2fa76512d80f506` | `7a033634bbd0d918f8d6101fa884ab08e74fb9e7` |
| 分支 | `develop` | `main` |
| 提交信息 | `[agent:doc-drift-r19] docs(container): README/CONTRIBUTING dist 版本示例对齐 0.6.3` | `[agent:doc-drift-r19] docs(app-deploy): README/CONTRIBUTING dist 版本示例对齐 0.4.3` |
| DCO | ✅ `Signed-off-by: pengtang1024 <pengtang1024@qq.com>` | ✅ `Signed-off-by: pengtang1024 <pengtang1024@users.noreply.github.com>` |
| `git show --stat` | `2 files changed, 4 insertions(+), 4 deletions(-)`（CONTRIBUTING.md / README.md） | `2 files changed, 4 insertions(+), 4 deletions(-)`（CONTRIBUTING.md / README.md） |
| `git show --name-only` | `CONTRIBUTING.md`、`README.md`（无第三文件） | `CONTRIBUTING.md`、`README.md`（无第三文件） |
| 暂存方式 | `git add README.md CONTRIBUTING.md`（精确路径，未 `git add .`） | `git add README.md CONTRIBUTING.md`（精确路径，未 `git add .`） |
| 提交后 `git status --porcelain` | 0 行（clean） | 0 行（clean） |

## 5. 残余风险与边界

- **`CONTRIBUTING.md:46` 的 `打 tag v0.6.2` / `v0.4.2` 未改**：本卡明确「只改 8 处」，且 `DOC_VERSION_DRIFT` 正则只匹配 `dist/<id>-<ver>.tar.gz`，该 tag 示例行不在门禁判据内；如需与当前版本完全一致，建议另开检查点处理，本卡未越权扩大改动。
- **未 push**：按任务卡要求，两仓提交仅落本地分支（container `develop`、app-deploy `main`）。
- **未跑 `make check`**：本卡为零代码改动的纯文档修正，验收命令由任务卡指定为 `store-check.sh`；无构建产物 / 代码路径变化需要复验。
- **`kore` 本报告未提交**：任务卡验收口径为「两仓各一次提交」，本文件作为 `kore` 工作区产出物（未跟踪）留在 `kore/.agents/verify/doc-drift-r19.md`，是否入 `kore` 仓由 lead / scribe 决定。
- **G-15 跨仓变更集登记**：本卡涉及 `kore-plugin-container` + `kore-plugin-app-deploy`（本报告在 `kore` 工作区）；`.agents/BOARD.md` 不在本卡写域，变更集登记留给 lead / scribe 收口（沿用 task-134 / task-136 同口径）。
- **自证口径**：本报告为实现侧证据（命令 + 退出码 + 关键输出）；独立 verifier 可按 §3 命令幂等复跑。
