# task-40 · 机制债收口（uninstall stopped / store-check 漂移 / oss-check prune / scenario 重复索引）

- 任务：team task-40（执行 agent `mech-debts`）
- 日期：2026-11-30
- 基线 HEAD：`f4f412d39c68f9d191ed1b4d7cf284efc5818ebb`
- 实现提交：`78c4042`（6 文件，只在写域内；本报告为后续独立 docs 提交）
- 验收环境：`GOCACHE=/tmp/gocache-mech2`、`GOTMPDIR=/tmp/gotmp-mech2`（目录预建）
- 写域：`internal/core/installer/uninstall.go`、`uninstall_test.go`、`scripts/store-check.sh`、`scripts/oss-check.sh`、`cmd/kored/install_scenario.go`、`install_scenario_test.go`、本报告

## 0. 结论

四项机制债全部落地并有独立证据：卸载 `stopped` 不再恒真；`store-check` 的文档漂移覆盖 CONTRIBUTING.md 且带 `file:line`；`oss-check` 对验证缓存目录显式 prune 且自测证明"造缓存目录不触发"；`install_scenario` 对重复 `id@version` 解析期 fail-closed。验收四件套全部 exit 0，提交只含写域。

## 1. uninstall `stopped` 语义（P2-4）

**Before**：`internal/core/installer/uninstall.go:152-159` 的 `stop()` 只要注入的 Stop 回调返回 nil 就 `return true`；`supervisor.Manager.Stop` 对已 stopped 实例直接返回 nil，因此 24 条卸载响应全部 `stopped=true`，包括卸载前已 disable / stopped 的插件。

**After**：`Uninstall` 在停进程**之前**调用 `wasRunning(id)` 回读 `plugin_state.actual`；只有 `starting` / `ready` / `draining`（supervisor 五态里的活进程态）且本次确实注入了停止器并执行成功，`UninstallResult.Stopped` 才为 true。`stopped` / `failed` / 记录缺失 / actual 为空一律 false；记录解析失败只 WARN（不影响删除，也不谎报 stopped）。`stop()` 退回只返回 error，不再携带"是否发生过停止"的假语义。

**测试覆盖**（`internal/core/installer/uninstall_test.go`，新增，未改旧断言）：

| 测试 | 断言 |
| --- | --- |
| `TestUninstallStoppedTrueForRunningPlugin` | 调用前 `actual=ready` → `stopped=true`，且 Stop 回调被调用 |
| `TestUninstallStoppedFalseForAlreadyStoppedPlugin` | 调用前 `actual=stopped` → `stopped=false`，Stop 仍被幂等调用，目录与两条记录照常删除 |

```text
$ GOCACHE=/tmp/gocache-mech2 GOTMPDIR=/tmp/gotmp-mech2 go test -count=1 -v -run 'TestUninstallStopped' ./internal/core/installer/
--- PASS: TestUninstallStoppedTrueForRunningPlugin (0.02s)
--- PASS: TestUninstallStoppedFalseForAlreadyStoppedPlugin (0.02s)
ok  github.com/pengtang1024/kore/internal/core/installer  0.048s   exit=0
```

诚实边界：installer 按设计不 import supervisor，回读的是装配层（`cmd/kored/serve_daemon.go` 的 `update`）从 `manager.Snapshot` 回写的 `plugin_state.actual` 镜像，不是内存直读。若运行态在"最后一次回写"之后发生变化（例如未轮询即崩溃），`stopped` 可能低报（代价方向安全：不会把已停止的插件谎报成停过）。HTTP 端到端未复跑 24 仓矩阵（本轮只做单元级验证）。

## 2. store-check 版本漂移扩展到 CONTRIBUTING.md（repo-audit-r2 P2-6）

**Before**：`scripts/store-check.sh` 第 7 项只扫 `README.md`，输出 `README_VERSION_DRIFT <id> info=<ver> readme=<ver> (line N)`；CONTRIBUTING.md 里同样手写的 `dist/<id>-<ver>.tar.gz` 全程无告警（审计实测 22/24 仓漂移）。

**After**：`DOC_FILES = ("README.md", "CONTRIBUTING.md")`，同一正则、同一 WARN 口径逐行扫描；输出统一为

```text
DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)
```

带 `file:line`、两份文档的多处漂移全部列出（同一文档同一行去重），仍只 WARN 不 FAIL；某文档没有本仓 `dist/<id>-<ver>.tar.gz` 引用时逐文档 `[SKIP]` 说明原因，不猜。新增 `--self-test`：临时夹具跑正例 + 两条反例，不进默认门禁路径。

```text
$ bash scripts/store-check.sh --self-test
[PASS] self-test 正例：README + CONTRIBUTING 一致，无 DOC_VERSION_DRIFT
[PASS] self-test 反例①：CONTRIBUTING 漂移 → DOC_VERSION_DRIFT + file:line
[PASS] self-test 反例②：README 漂移 → DOC_VERSION_DRIFT + file:line
store-check self-test: 3 pass, 0 fail   exit=0
```

真实仓库全量跑：

```text
$ bash scripts/store-check.sh
store-check: 24 pass, 0 fail, 0 warn   exit=0
DIST 检查(按 dist 文件计): 234 一致 / 0 缺件跳过 / 25 索引未收录跳过
```

（本树 24 仓当前 README/CONTRIBUTING 均已对齐，故全量为 0 warn；漂移检测能力由自测反例证明，不靠"当前恰好没有漂移"充数。旧判决码 `README_VERSION_DRIFT` 由 `DOC_VERSION_DRIFT` 取代；`Makefile` / `AGENTS.md` 的说明文字不在本卡写域，按同一判据由后续文档卡同步。）

## 3. oss-check 显式 prune + 缓存目录自测

**Before**：`scripts/oss-check.sh` 的 `find` 只 prune `.git` / `.tmp` / `tmp` / `.gocache-*` / `.verify-tmp` / `.kore-local-*` / web 构建目录；`GOCACHE=.verify-gocache-*`、`GOMODCACHE=.verify-modcache-*`、`.tmp-gotmp/` 这类验证缓存里的第三方非 MIT Go 文件会被扫进来误报（`.gitignore` 第 91–93 行已登记这些目录，门禁却没对齐）。

**After**：扫描抽成 `non_mit_go_files <root>`，显式 prune `.git`、`.verify-gocache-*`、`.verify-modcache-*`、`.tmp-gotmp`、`.tmp*`（另保留 `.gocache-*` / `.verify-tmp` / `.kore-local-*` / `web/{node_modules,dist,.cache}`）；新增 `--self-test` 复用同一条 find：临时目录里同时放根目录非 MIT 文件与 10 类缓存目录内的非 MIT 文件，断言**只命中根文件**；MIT 头文件不误报。

```text
$ bash scripts/oss-check.sh --self-test
[PASS] oss-check self-test 造 10 类缓存/临时目录（.git / .gocache-* / .verify-gocache-* / .verify-modcache-* / .tmp* / web 构建目录）均不触发，只命中根 bad.go
oss-check self-test: 1 pass, 0 fail   exit=0

$ bash scripts/oss-check.sh
oss-check: 8 pass, 0 warn, 0 fail   exit=0
```

## 4. install_scenario 索引重复 `id@version`（round2-security P2-2）

**Before**：`cmd/kored/install_scenario.go` 的 `loadScenarioIndex` 用 `out.digests[item.ID+"@"+item.Version] = item.SHA256` 建表；同一 `plugins.json` 重复 `id@version` 时后值覆盖前值（静默 last-wins），实际安装的 sha256 取决于索引行序，与预设侧重复 id 显式拒绝的口径不一致。

**After**：建表前查询同 key，已存在即 `return scenarioIndexData{}, fmt.Errorf("%s: 索引 plugins.json 含重复条目 %s（同一 id@version 出现多次，sha256 无法确定）。请删除重复条目后重试", E_INVALID, key)`——解析期 fail-closed，错误可读且带 `E_INVALID`。同 id 不同版本仍合法（判据只拦同一 `id@version`）。

**测试覆盖**（`cmd/kored/install_scenario_test.go`，新增）：

| 测试 | 断言 |
| --- | --- |
| `TestLoadScenarioIndexRejectsDuplicateIDVersion` | 重复 `echo@0.1.0` → 返回错误，含 `E_INVALID` / `重复条目` / `echo@0.1.0` / `sha256 无法确定` |
| `TestLoadScenarioIndexKeepsDistinctIDVersions` | `echo@0.1.0` / `echo@0.1.1` / `site@0.1.0` 共存不误伤，三条摘要值正确 |

```text
$ GOCACHE=/tmp/gocache-mech2 GOTMPDIR=/tmp/gotmp-mech2 go test -count=1 -v -run 'TestLoadScenarioIndex' ./cmd/kored/
--- PASS: TestLoadScenarioIndexRejectsDuplicateIDVersion (0.00s)
--- PASS: TestLoadScenarioIndexKeepsDistinctIDVersions (0.00s)
ok  github.com/pengtang1024/kore/cmd/kored  0.005s   exit=0
```

## 5. 验收命令与退出码（task-40 原文）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOCACHE=/tmp/gocache-mech2 GOTMPDIR=/tmp/gotmp-mech2 go build ./...` | **0** | 无输出 |
| 2 | `GOCACHE=... GOTMPDIR=... go test -count=1 ./cmd/kored/... ./internal/core/installer/...` | **0** | `ok cmd/kored 13.055s` / `ok internal/core/installer 0.867s` |
| 3 | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn` |
| 4 | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 5 | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（WARN = 既有「行数越界 11 份」，非本轮引入） |
| 6 | `bash scripts/store-check.sh --self-test` | **0** | `3 pass, 0 fail` |
| 7 | `bash scripts/oss-check.sh --self-test` | **0** | `1 pass, 0 fail` |

## 6. 提交与工作区

- 实现提交 `78c4042`：`git show --stat` 仅含 6 个写域文件（397 insertions / 71 deletions），无他人文件、无 `git add .`、未 amend / 未 push。
- 本报告为同一 agent 的独立 docs 提交（`docs(verify)`），只含本文件。
- 提交前 `git status --short -- <写域路径>` 仅列本卡 6 文件；工作区另有并发 agent 的 `web/waf.js` 未提交改动（非本卡写域，未触碰、未带入提交）。
- 未执行：`git push`、`make check` 全量 21 段、HTTP 端到端卸载矩阵、真实发布脚本回写 README/CONTRIBUTING（后两项非本卡写域/范围）。
