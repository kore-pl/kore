# scenario-sha · task-22 验收报告

> 任务：收紧 `kored install --scenario` 的包摘要校验（ADR-0063 §13 遗留安全债）· 设计：lead 定稿（索引 → 包旁 `.sha256` → 缺失 fail-closed）· 实现/验收：scenario-sha（implementer）· 日期：2026-11-30

## 1. 结论

- `--scenario` 的每条包在调用单装之前必须先解析出非空摘要：① 索引 `id@version` 的 `sha256`；② 包旁 `<pkg>.sha256` / `<pkg 去 .tar.gz>.sha256` 的首字段；③ 两者都无 → 该条失败、不调用安装、计入汇总。
- 摘要经 `installOptions.sha256` → `installer.Options.ExpectedSHA256` 交给 installer 比对；`--scenario` 不再流入 installer 的「空期望值 → 无 sidecar 就跳过」分支。
- 摘要不符由 installer 返回 `ErrChecksum`（退出码 2），该条失败并计入汇总；批量继续后续项、已成功项不回滚。
- `--package` 行为未改：仍强制显式 `--sha256`、缺失/非法退出码 2、不回退包旁 `.sha256`。
- 未改索引仓、未改运行态（G-29），未 push / 未 amend。

## 2. 实现要点

| 文件 | 改动 |
| --- | --- |
| `cmd/kored/install_scenario.go` | `scenarioIndexItem` 增加 `version`/`sha256`；新增 `scenarioIndexData`（依赖图 + `id@version → sha256`）；`loadScenarioIndex` 替代 `loadScenarioDependencies`；`scenarioIndexDir` 增加 `--index-dir` > `KORE_INDEX_DIR` > 配置 `paths.index_dir` 的默认索引解析；新增 `resolveScenarioDigest` 三档优先级与 fail-closed 文案；`runScenarioBatch` 规划期解析摘要，成功项把 `sha256` 传入单装，逐条输出摘要来源 |
| `cmd/kored/install_scenario_test.go` | 新增 6 个摘要用例；老用例假包补与内容一致的 sidecar（只修正夹具前置，不改任何原断言） |
| `cmd/kored/install.go` | `--scenario` / `--index-dir` 帮助文案、usage、`runPackageInstall` 注释同步 |
| `internal/core/installer/installer.go` | `ExpectedSHA256` 注释同步（三条 CLI/商店入口均传非空；空值兜底只服务直接调用方） |
| `internal/core/installer/checksum.go` | `declaredSHA256` 注释同步（CLI 两条入口先解析显式值） |
| `docs/DECISIONS/0067-scenario-offline-package-digest.md` | 新 ADR（accepted）：问题、三档优先级、被否项、复审条件、测试映射 |
| `docs/DECISIONS/0063-package-signature-verification.md` | §14 append-only 一句指向 0067，声明 §13 第 2 条旧行为不再适用 |
| `docs/CORE.md` / `docs/RUNBOOK-INSTALL.md` / `.agents/LOG/DECISIONS.md` | CLI 表、§6 实现状态、离线批量摘要段、G-23 裁决行同步 |

## 3. 用例覆盖

| 用例 | 覆盖点 | 结果 |
| --- | --- | --- |
| `TestScenarioResolveDigest` | 索引命中 / 索引条目形态非法 / 两种 sidecar 命名 / 两者都缺 | PASS |
| `TestScenarioDigestFromIndexTakesPriority` | 索引命中优先于错误 sidecar；真实 installer 落位成功 | PASS |
| `TestScenarioDigestFromSidecar` | `<pkg>.sha256` 与 `<pkg 去 .tar.gz>.sha256` 两种命名均接受，真实安装成功 | PASS |
| `TestScenarioDigestDefaultIndexFromConfig` | 未给 `--index-dir` 时回退配置 `paths.index_dir`，索引命中后真实安装成功 | PASS |
| `TestScenarioDigestMissingFailsClosed` | 两者都缺 → exit 2 + 可操作错误、不调用安装、不创建状态目录；空/大写 sidecar 同样拒绝 | PASS |
| `TestScenarioDigestMismatchRejected` | 索引摘要与包实算值不符 → `包 sha256 不符`、exit 2、不落位、计入汇总 | PASS |
| `TestScenarioDigestPartialFailureSummary` | 3 包 1 成功 2 失败（缺摘要 + 摘要不符），继续执行、不回滚、汇总正确 | PASS |
| 既有 Scenario 用例（依赖序 / 部分失败 / 缺包 / 成环 / 路径穿越 / 路由 / 停服提示） | 原断言全部保留并通过 | PASS |

摘要用例均在 `t.TempDir()` 内构造真实最小插件包与独立 `--config` / `--state-dir`，走真实 `runPackageInstall`；不碰共享运行态（G-29）。

## 4. 门禁命令与退出码

环境：`export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-scen GOTMPDIR=/tmp/gotmp-scen`（已 `mkdir -p`）。

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `go build ./...` | 0 | 无输出 |
| `go test -count=1 -timeout 300s ./cmd/kored/... ./internal/core/installer/...` | 0 | `ok github.com/pengtang1024/kore/cmd/kored 13.075s`；`ok github.com/pengtang1024/kore/internal/core/installer 0.827s` |
| `go vet ./cmd/kored/... ./internal/core/installer/...` | 0 | 无输出（附加检查） |
| `bash scripts/docs-check.sh` | 0（见 §4.1） | 执行结果回填如下 |

### 4.1 docs-check

- 执行结果：`docs-check: 5 pass, 1 warn, 0 fail`，`结果: 门禁通过（1 WARN 不阻断）`，退出码 0。
- WARN 为 11 份 `docs/*.md` 行数越界（CORE 449 / DATA-MODEL 440 / DESIGN-REDUCTION 461 / DETAIL 7 语言 58 / SECURITY 550），均为存量；`docs/RUNBOOK-INSTALL.md` 插入本节后已压缩回 399 行，未新增行数 WARN。
- 说明：ADR-0067 的元信息（`> 状态: accepted` / `里程碑: M5`）在前 5 行；相对链接（CORE / RUNBOOK / ADR-0063 / 本报告）均可达；`git diff --check` 无输出（exit 0）。

## 5. 黑盒三条（CLI 真跑，隔离临时目录）

构造：`mktemp -d` 下生成 `presets/bb.json`、索引空目录 `index/`、真实最小包 `packages/echo-0.1.0.tar.gz`（`info.json` + `bin/echo`），`config.yaml` 的 `paths.state_dir` 指向临时目录；`kored` 由 `go build -o <tmp>/kored ./cmd/kored` 生成；三条用例各用独立 `--state-dir`。命令结束 `trap rm -rf` 清理临时目录。

| 用例 | 退出码 | 关键输出 |
| --- | --- | --- |
| ① 无 sidecar、无索引 | **2**（非 0） | `包 echo-0.1.0.tar.gz 缺少摘要：索引（<tmp>/index）中没有 echo@0.1.0 的条目，包旁也没有 <tmp>/packages/echo-0.1.0.tar.gz.sha256 或 <tmp>/packages/echo-0.1.0.sha256。请任选一种补齐：① … --index-dir / KORE_INDEX_DIR … ② sha256sum … 不接受无摘要安装…不会跳过校验。`；`installed_lines=0` |
| ② sidecar 正确 | **0** | `[1/1] echo 0.1.0（摘要来源: 包旁 .sha256）`；`installed echo 0.1.0`；`离线批量汇总: 共 1 项，成功 1 项，失败 0 项`；`plugin_landed=yes` |
| ③ sidecar 错误（64 位合法但错误） | **2** | `安装失败: installer: sha256 校验失败: 包 sha256 不符：声明 000…000，实际 a65cbe21…93f9f3`；`[1/1] … 失败（退出码 2）`；`installed_lines=0`；`plugin_landed=no` |

## 6. 硬约束核对

- `--package` 行为：`TestInstallPackageRequiresSHA256`（缺失 / 短 / 大写均 exit 2）、`TestInstallPackageSHA256MatchInstalls`、`TestInstallPackageSHA256MismatchRejected` 全绿；`runInstall` 的 `--package` 分支未改动。
- 索引仓：未修改（`git status --short ../kore-plugins` 由 lead/verifier 复核，本卡写域仅 `kore`）。
- 运行态：未启动 / 停止任何 `kored` 实例，未改 `.kore-local*` / `bin/kored` / 宿主配置；全部测试与黑盒在 `t.TempDir()` / `mktemp -d` 内完成并清理。
- 提交纪律：`[agent:scenario-sha]` 前缀、精确路径提交、不 push / 不 amend / 不 `git add .`。

## 7. 残余风险

1. **索引签名不在本命令内重复验签**：默认索引与 serve 同路径（serve 加载期验签），`--scenario` 只读取 `id/version/sha256`；显式 `--index-dir` 属管理员指定的离线输入，其本地写权限边界与 sidecar 同级。若未来 `--scenario` 升为在线/自动链，须复用 market 验签门（ADR-0067 §4.2）。
2. **sidecar 与包同源**：只能证明摘要与包内容自洽，不能证明来源；ADR-0063 B 案（包级发布者签名退役）结论不变。
3. **R4 本地同权限攻击者**：仍可同时替换包与索引/sidecar，本卡收的是 fail-open，不提权（ADR-0063 §3.1 结论不变）。
4. **升级行为变化**：依赖「无摘要也能装」的既有离线批量会在升级后该条失败（退出码 2），属有意收紧；ADR-0067 §3 已登记补齐方式。

## 8. 复跑命令

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-scen GOTMPDIR=/tmp/gotmp-scen
mkdir -p "$GOCACHE" "$GOTMPDIR"
go build ./...
go test -count=1 ./cmd/kored/... ./internal/core/installer/...
bash scripts/docs-check.sh
go test -count=1 -run 'Scenario' ./cmd/kored/ -v   # 单测细节
```

黑盒可参照 §5 在 `mktemp -d` 内重建；判据：① exit 2 且含「缺少摘要 / 不会跳过校验」；② exit 0 且含 `installed`；③ exit 2 且含「包 sha256 不符」、无 `installed`、无插件目录。

## 9. 提交

- 提交首行：`[agent:scenario-sha] …`（代码 + 测试 + 文档同一检查点；精确路径提交，不 push / 不 amend）。
- 本报告与提交同批入库；commit sha 以 `git log -1 --format=%H --grep='\[agent:scenario-sha\]'` 为准（报告无法自指自身 sha，故不写死）。
