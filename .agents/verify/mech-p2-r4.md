# task-52 残余机制 P2 批量：case-check prune / scenario 空版本 / uninstall 窄高报 / semver 2 段

- 任务卡：team task-52（owner=`mech-p2`，revision 1）
- 实现：`mech-p2`；日期：2026-11-30
- 基线：开工时 HEAD `ede8f68`；提交前 HEAD `6111cc9`（期间他人检查点，本卡提交未夹带）
- 环境：`go version go1.26.8 linux/amd64`；`GOCACHE=/tmp/gocache-mech4`、`GOTMPDIR=/tmp/gotmp-mech4`（预建、真跑）
- 纪律：未 push / 未 amend / 未 `git add .`；提交只用精确路径。工作区存在他人未提交改动 `pkg/pluginapi/filewrite.go`（task-23 WAF 协议在途，72+/0-），**未纳入本卡提交**。
- 写域：卡片 7 个文件 + **lead 裁决 A 授权的 `cmd/kored/serve_plugin_uninstall.go`**（仅 Stop 装配与 import）。

## 0. 总评

四项全部落地，四道门禁 + `go build/vet/test` 全 exit 0。每条新增判定都用「旧实现变异 → 新测试/自测红 → 还原字节一致」反证，不是只贴自身绿灯。

| # | 项 | 判定 | 关键证据 |
| --- | --- | --- | --- |
| 1 | case-check prune + 自测 | PASS | `--self-test` 7 pass；prune 变异 2 FAIL；全量 251.01s → 54.51s/44.87s，判决不变 |
| 2 | scenario 空版本查重 | PASS | 新增 2 用例；变异（空版本不查重）→ 新用例红 |
| 3 | uninstall 窄高报 | PASS | `StopFunc` 改「确认值」；`TestUninstallStopped*` 9/9 PASS；变异忽略确认值 → 2 用例红 |
| 4 | store-check 2–3 段 semver | PASS | `--self-test` 6 pass；退回三段正则 → 反例③红；真实 24 仓仍 0 warn |

## 1. 逐条 before / after

### 1.1 case-check prune（round3 终验 P2-7）

**Before**（`scripts/case-check.sh` 原第 72-74 行 / 第 109 行 / 第 160 行）：

- 第 2/5 段：`find . -path ./.git -prune -o \( -type f -o -type d \) -print0`——只排 `.git`；
- 第 3/5 段：`grep -rnI -F "$OLD_NAME" . --exclude-dir=.git`——只排 `.git`；
- 第 5/5 段非 git 回退：`find . -type f -name '*.md' -not -path './.git/*' ...`——只排 `.git` 文件；
- 无 `--self-test`。

后果（round3 终验实测）：工作区 `.tmp` **1.2G / 18014 文件**被 find + grep 全量扫入，第 9 段是 `make check` 最慢段之一。

**After**：

- 抽出 `case_collisions <root>`（`scripts/case-check.sh:46`），find 显式 prune（`:51`）：
  `\( -name .git -o -name '.verify-gocache-*' -o -name '.verify-modcache-*' -o -name '.tmp-gotmp' -o -name '.tmp*' \) -prune -o ...`
- 第 2/5 段改调函数（`:184`），第 3/5 段 grep 同步 `--exclude-dir` 同名 5 项，第 5/5 段回退 find 同步 prune（`:257`）；
- 新增 `--self-test`（`:79` 解析、`:91-140` 自测）：/tmp 夹具在 `.git` / `.verify-gocache-*` / `.verify-modcache-*` / `.tmp-gotmp` / `.tmp-scratch` 各造一对仅大小写不同的文件，另在 `src/` 造真实冲突；断言「缓存目录 0 误报、真实冲突必命中、命中组数恰 1」。
- 判据不变：仍按 `dirname`+`basename` 小写化比同一目录冲突，缓存目录本就不是受控源码（与 `oss-check.sh` 同口径）。

**耗时对比（同机、真实工作区，`.tmp` 1.2G/18014 文件保持原样）**：

```text
Before: ELAPSED=251.01 s   case-check: 27 pass, 1 warn, 0 fail   exit 0
After : ELAPSED=54.51 s    case-check: 27 pass, 1 warn, 0 fail   exit 0   （改动后首跑）
        ELAPSED=44.87 s    case-check: 27 pass, 1 warn, 0 fail   exit 0   （暖缓存复跑）
```

判决（pass/warn/fail 计数与 WARN 内容）完全一致，纯耗时收益；WARN 仍为既有的第三方 URL owner 大写。

### 1.2 scenario 空版本查重（round3 验收 P2-3）

**Before**（`cmd/kored/install_scenario.go` 旧第 517-525 行）：重复判据整体包在 `if item.Version != ""` 内——两条 `{id:"echo", version:""}` 不进摘要表、也永不报重复；两条的 `depends_on` 还按 `out.deps[id]` last-wins。

**After**（同文件 `:513-532`）：新增 `seen` 集合覆盖**全部**条目（key 仍是 `id@version`，空版本 key=`echo@`），重复即 `E_INVALID`；错误文案对空版本显示 `echo@（空版本）`；摘要表仍只收 `item.Version != ""` 的条目（保持解析语义不变）。

**为什么选「空版本也参与查重」而不是「显式拒绝空版本」**：

1. 空版本条目在现有形态中是合法的「只有依赖、没有摘要声明」条目——测试夹具（`install_scenario_test.go:32-35`）就依赖这一形态，`--index-dir` 是宽松输入；显式拒绝会把「无摘要声明」扩大成硬失败，属于卡外行为面扩大。
2. 空版本永远不会被 `resolveScenarioDigest` 命中（key 由非空解析版本拼出，`id@""` 不可达），所以让它们参与查重只增加身份判据、不制造不可达摘要键。
3. 重复本身是索引损坏：两条空版本带不同 sha256 时同样无从判权威，与有版本条目是同一判据。

**测试**：

- `TestLoadScenarioIndexRejectsDuplicateEmptyVersion`：两条 `echo` + 空版本（depends_on 不同）→ `E_INVALID`，文案含 `重复条目` / `echo@（空版本）` / `sha256 无法确定`；
- `TestLoadScenarioIndexAllowsSingleEmptyVersion`：单条空版本 + `echo@0.1.0` + `site@0.1.0` 仍合法；断言 `digests["echo@"]` 不存在、两条非空摘要原样在表。

### 1.3 uninstall 窄高报（round3 验收 P2-2，lead 裁决 A）

**Before**（`internal/core/installer/uninstall.go` 旧第 95/132/168-210 行）：`Stopped = wasRunning(mirror) && stopPlugin != nil`；`wasRunning` 读 `plugin_state.actual`（starting/ready/draining）。但 `supervisor.Manager.Stop` 对未登记实例直接 `return nil`（`stop.go:34-41`），`error` 通道不含「实例是否存在」——serve 重启/崩溃后实例表已空、镜像仍 `ready` 时会把「没停任何进程」报成 `stopped=true`。

**After**：

- `StopFunc` 改为 `func(ctx, id) (stopped bool, err error)`（`uninstall.go:55`，契约注释写清「只认调用方确认值」）；
- `Uninstall` 不再读镜像：`stopConfirmed, err := in.stop(...)`（`:109`），结果 `Stopped: stopConfirmed`（`:143`）；删除 `wasRunning` / `runningActualStates` / `encoding/json` import；
- 未注入停止器（CLI 本地路径）→ `stop` 返回 `false`（`:173`），与旧语义一致；
- 装配层 `cmd/kored/serve_plugin_uninstall.go:47-57`：先 `manager.Snapshot(pluginID)` 判实例存在且 `State` 不是 `stopped`/`failed`（即活态 starting/ready/draining），再 `manager.Stop`（幂等，仍执行以清残留 socket / 记审计），返回该活态布尔作为确认值。

**API 变更影响面**：`installer.Options.Stop` 仅 `cmd/kored/serve_plugin_uninstall.go` 一处生产注入（`serve_boot.go` / `install.go` 不注入 Stop）+ installer 测试两处；HTTP JSON 字段 `stopped`（`handlers_plugins_uninstall.go:40`）形状不变，其注释「卸载前该插件在运行、已被优雅停止」在新语义下仍准确。`go build ./...` 证明全部调用方已改齐。

**测试**（`uninstall_test.go`）：

- `TestUninstallStoppedTrueForRunningPlugin`：镜像 ready + 确认 true → `stopped=true`（实例存在且运行）；
- `TestUninstallStoppedFalseWhenStopConfirmsNoInstance`：**镜像 ready + 确认 false**（模拟实例不存在）→ `stopped=false`，且卸载照常完成（目录与两条记录都删、Stop 仍被调用）；
- `TestUninstallStoppedFalseForAlreadyStoppedPlugin`：镜像 stopped + 确认 false → false；
- `TestUninstallStoppedFalseWithoutStopHook`：不注入 Stop（CLI 路径）→ false，且不产生 stop 事件；
- 既有 5 个卸载用例（happy path / 顺序 / 路径穿越 / 幂等 / 审计回滚 / 停止失败）全绿。

**残余窗口（诚实写明）**：

- `Snapshot` 与 `Stop` 之间若并发发生 `Forget`（`reloadOne` 或另一次卸载同 id），确认值可能为 true 而 Stop 命中无实例；窗口极窄、Stop 幂等、不产生数据损失，但严格说确认值仍不是原子快照。
- 装配层「Snapshot.State → live 布尔」这段映射没有单测 seam（要覆盖需 service 级 harness：`manager` + 状态库 + catalog）；本卡在 installer 契约层覆盖两向语义，装配实现靠代码评审 + `go build` 保证，**不宣称已被单测锁死**。

### 1.4 store-check DOC_VER_RE 2–3 段 semver（round3 验收 P2-4）

**Before**（`scripts/store-check.sh` 旧第 223-227 行）：`(?P<ver>\d+\.\d+\.\d+(?:-…)?(?:\+…)?)`——只匹配三段。文档写 `dist/<id>-1.2.tar.gz` 时整条引用不可见：该文档要么 `[SKIP] 未找到引用`、要么只报其它三段行，2 段写法的漂移永远漏检。

**After**（`:271-276`）：`(?P<ver>\d+\.\d+(?:\.\d+)?(?:-…)?(?:\+…)?)`——2–3 段；注释写明「只服务文档版本串，不用于判 dist 文件名合法性」。比较仍是**逐字**（不归一化：`1.2` ≠ `1.2.0`），避免把「文档事实」改写成猜测。

**`--self-test` 从 3 例扩到 6 例**（`:141-223`）：

| 用例 | 夹具 | 期望 |
| --- | --- | --- |
| 正例① | info=0.1.2，两文档 0.1.2 | 0 warn |
| 反例① | CONTRIBUTING 漂移 0.1.1 | `DOC_VERSION_DRIFT … (file CONTRIBUTING.md:1)` |
| 反例② | README 漂移 0.1.1 | `… (file README.md:1)` |
| **反例③（新）** | info=0.1.2，README 写 **0.1** | 必须报 `doc=0.1 (file README.md:1)` |
| **正例②（新）** | info 真源=**1.2**，两文档 1.2 | 0 warn（证明 2 段被识别且逐字相等） |
| **反例④（新）** | info=1.2，README 写 1.2.0 | 必须报 `doc=1.2.0`（2/3 段是不同文档事实） |

真实 24 仓复跑 `bash scripts/store-check.sh` → `24 pass, 0 fail, 0 warn` 与改动前一致（2 段扩展未引入假 WARN）。

## 2. 命令与退出码（全部真跑）

```text
命令: GOCACHE=/tmp/gocache-mech4 GOTMPDIR=/tmp/gotmp-mech4 go build ./...
退出码: 0

命令: GOCACHE=/tmp/gocache-mech4 GOTMPDIR=/tmp/gotmp-mech4 go vet ./cmd/kored/... ./internal/core/installer/...
退出码: 0

命令: GOCACHE=/tmp/gocache-mech4 GOTMPDIR=/tmp/gotmp-mech4 go test -count=1 -timeout 300s ./cmd/kored/... ./internal/core/installer/...
退出码: 0
输出: ok github.com/pengtang1024/kore/cmd/kored 12.972s
      ok github.com/pengtang1024/kore/internal/core/installer 0.929s

命令: bash scripts/case-check.sh --self-test
退出码: 0
输出: case-check self-test: 7 pass, 0 fail

命令: bash scripts/case-check.sh
退出码: 0
输出: case-check: 27 pass, 1 warn, 0 fail

命令: bash scripts/store-check.sh --self-test
退出码: 0
输出: store-check self-test: 6 pass, 0 fail

命令: bash scripts/store-check.sh
退出码: 0
输出: store-check: 24 pass, 0 fail, 0 warn

命令: bash scripts/docs-check.sh
退出码: 0
输出: docs-check: 5 pass, 1 warn, 0 fail（WARN=既有「行数越界」类，不阻断）

命令: gofmt -l <6 个改动 .go>
退出码: 0（无输出）
```

## 3. 变异反证矩阵（证明新断言能抓住旧实现）

| # | 变异 | 目标用例 | 实测 | 还原 |
| --- | --- | --- | --- | --- |
| A | `loadScenarioIndex` 的重复判据加回 `item.Version != "" &&`（等价旧盲区） | `TestLoadScenarioIndexRejectsDuplicateEmptyVersion` | `--- FAIL` + exit 1 | `cmp` 字节一致 |
| B | `Stopped: stopConfirmed` 改为 `stopConfirmed \|\| in.stopPlugin != nil`（等价旧「有停止器即 true」） | `TestUninstallStoppedFalseWhenStopConfirmsNoInstance` / `…ForAlreadyStoppedPlugin` | 两用例 `--- FAIL` + exit 1 | `cmp` 字节一致 |
| C | `case_collisions` 去掉 `-name '.tmp*'`（只留 `.tmp-gotmp`） | `case-check --self-test` | `2 FAIL`（`.tmp-scratch/Case.go` 误报 + 命中组数 2）+ exit 1 | `cmp` 字节一致 |
| D | `DOC_VER_RE` 退回 `\d+\.\d+\.\d+` | `store-check --self-test` 反例③ | `1 FAIL` + exit 1 | `cmp` 字节一致 |

首次 uninstall 变异因「忽略 `stopConfirmed` 导致变量未使用」编译失败（不是行为红），已改用 B 的等价写法重跑；此处如实记录。

## 4. 写域与提交

代码提交（7 文件，精确路径）：

- `scripts/case-check.sh`
- `cmd/kored/install_scenario.go` / `cmd/kored/install_scenario_test.go`
- `cmd/kored/serve_plugin_uninstall.go`（lead 裁决 A 授权）
- `internal/core/installer/uninstall.go` / `internal/core/installer/uninstall_test.go`
- `scripts/store-check.sh`

本报告单独提交。提交 sha 见文末「提交记录」。

提交前核对：`git status --porcelain` 的非 untracked 项除本卡 7 文件外只有他人未提交的 `pkg/pluginapi/filewrite.go`（未纳入提交）；untracked 仅本报告与仓库既有产物。

## 5. 诚实边界

- 未跑 `make check` 21 段 / `-race` / `make race-full`：按卡片验收只指定 `go build ./...`、`go test ./cmd/kored/... ./internal/core/installer/...`、`case-check`、`store-check`、`docs-check`；四项门禁已全跑。并发场景（item 3 的 Snapshot→Stop 窗口）未用 `-race` 压测。
- case-check 的 prune 只按卡片名单（`.git` / `.verify-gocache-*` / `.verify-modcache-*` / `.tmp-gotmp` / `.tmp*`）；`web/node_modules` 等目录未 prune（不在名单内，第 2/5 段仍会扫其文件，但第 5/5 段 git 路径本就只扫受控 `*.md`）。
- store-check 的 2 段扩展会把「两段数字命名的产物」一律当版本文档串比对（正则只服务 `dist/<id>-<ver>.tar.gz` 形态）；4 段及以上引用仍不匹配（该文档按 `[SKIP]` 处理，不产生假 WARN）。24 仓实测 0 warn，未发现新假阳性。
- uninstall 只做单元级 + `go build` 全仓调用方核对；**未**起隔离实例跑真实 HTTP 卸载（HTTP 层字段形状未变、handler 测试仍绿）。装配层状态映射无单测（见 §1.3 残余窗口）。
- 未触碰主实例运行态（G-29）：未改 `.kore-local.yaml` / `.kore-local-state/` / 8787，未起任何 serve。
- G-23 留痕：lead 裁决 A（扩写域 + 停止确认值语义）属「多选一」决定，但 `.agents/LOG/DECISIONS.md` 不在本卡写域，**未写入**；请 lead 决定是否补记。
- 工作区并发：`pkg/pluginapi/filewrite.go` 的 72 行新增属他人（task-23）在途改动；本卡构建/测试跑在含该改动的工作区上，未提交、未修改它。

## 6. 提交记录

- 代码提交：`c0720c6`（7 文件，373+/115-）
- 本报告提交：紧随 `c0720c6` 的 `docs(verify)` 提交（即本文件所在提交，可用 `git log -- .agents/verify/mech-p2-r4.md` 复核）
