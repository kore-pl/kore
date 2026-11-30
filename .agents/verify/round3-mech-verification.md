# G-09 独立验收：机制小债四连（task-44）

- 任务卡：team task-44（claim 后 revision 2，owner=`verifier-r3-mech`）
- 被验交付：task-40 / 实现提交 `78c4042`（6 文件，397+/71-）+ 证据报告 `e2d9075`（1 文件，118+）
- 基线：HEAD `696b820`；`git diff --stat 78c4042..HEAD -- <被验 6 文件>` 为空——被验文件在工作区与 `78c4042` 完全一致
- 验证者：`verifier-r3-mech`（≠ 实现者 `mech-debts`，G-09）
- 日期：2026-11-30
- 环境：`go version go1.26.8 linux/amd64`；`GOCACHE=/tmp/gocache-vmech`、`GOTMPDIR=/tmp/gotmp-vmech`（预建、真跑）
- 纪律：未改被验代码；全部反证在 `/tmp/vmech/` 的 `git archive` 副本内完成，不写仓库；未 push / 未 amend / 未 `git add .`

## 0. 总评

**PASS**。四项机制债均经「实现 diff 复核 + 独立复跑 + 自造反证」三层验证，行为与 `mech-debts.md` 描述一致；四道门禁全部 exit 0。未发现 P0/P1；4 条 P2（1 条 G-06 文档同步遗留 + 3 条低风险边界/口径）建议后续卡处理，不阻断本次收口。

关键反证（不复用实现者结论）：

- **uninstall**：把 `wasRunning` 改回旧语义（恒 `true`）后，新增的 `actual=stopped→false` 用例立刻红；把 `stopped` 纳入运行态、或恒 `false`，两个方向的断言分别红——两向断言真实生效，且旧 bug 会被新测试抓住。
- **store-check**：同一漂移副本，旧脚本（`78c4042^`）只报 README 2 处、CONTRIBUTING 完全隐形；新脚本 4 处全部带 `file:line`。
- **oss-check**：同一缓存夹具，旧脚本 2 FAIL（`exit 1`）；新脚本 0 FAIL（`exit 0`），但根目录真非 MIT 文件仍 1 FAIL（`exit 1`）。
- **scenario**：旧代码对重复 `echo@0.1.0` last-wins（`digests[echo@0.1.0]=bbbb…`，无错误）；新代码解析期 `E_INVALID`，CLI 端到端同样 `exit 2` 且错误可读。

## 1. 逐项判定表

| # | 验收项 | 判定 | 证据摘要 |
| --- | --- | --- | --- |
| 1 | uninstall `stopped` 双向语义 | PASS | `TestUninstallStopped*` 2/2 PASS；3 组变异分别打红对应方向；生产代码 `uninstall.go` 60+/10- 新增 `wasRunning`，测试仅新增 61 行、0 删除 |
| 2 | store-check CONTRIBUTING 漂移 | PASS | `--self-test` 3/3；/tmp 副本造漂移后 4 条 `DOC_VERSION_DRIFT ... (file X:N)` 精确命中、WARN 不阻断；干净副本 0 warn；旧脚本漏 CONTRIBUTING |
| 3 | oss-check 缓存目录 prune | PASS | `--self-test` 1/1；`.verify-gocache-xxx` / `.tmp-gotmp` 内非 MIT 文件不触发；根 `zz-bad.go` 触发 `[FAIL]` + `exit 1`；旧脚本对同夹具 2 FAIL |
| 4 | scenario 重复 `id@version` | PASS | 单测 + CLI 双路径 `E_INVALID` 可读、`exit 2`、不进入安装；同 id 不同版本不误伤；旧代码 last-wins 被反证 |
| 5 | 门禁复跑 | PASS | `go test` / `store-check` / `oss-check` / `docs-check` 全部 exit 0；`docs-check` 唯一 WARN 为既有「行数越界 11 份」 |

## 2. 命令与退出码

### 2.1 uninstall `stopped`（P2-4）

实现审查（`internal/core/installer/uninstall.go`）：

- `uninstall.go:95` 先 `running, err := in.wasRunning(id)`，再 `stop()`；`uninstall.go:132` 返回 `Stopped: running && in.stopPlugin != nil`。
- `uninstall.go:172-176` 运行态白名单 = `starting` / `ready` / `draining`（与 `internal/core/supervisor/instance.go:18-27` 五态一致）；`uninstall.go:185-209` 从 `plugin_state.actual` 回读；缺失/损坏按未运行处理。
- 旧 `stop()` 返回 `(bool,error)` 且注入停止器成功即 `true`——这是「已停止也报 stopped=true」的根因；新实现把该假语义拆掉。

```text
命令: GOCACHE=/tmp/gocache-vmech GOTMPDIR=/tmp/gotmp-vmech go test -count=1 -run 'TestUninstallStopped' -v ./internal/core/installer/
退出码: 0
输出: --- PASS: TestUninstallStoppedTrueForRunningPlugin (0.02s)
      --- PASS: TestUninstallStoppedFalseForAlreadyStoppedPlugin (0.02s)
      ok github.com/pengtang1024/kore/internal/core/installer 0.047s
```

两向断言位置：`uninstall_test.go:154-167`（调用前 `actual=ready` → `stopped=true` 且 Stop 被调用）、`uninstall_test.go:170-186`（调用前 `actual=stopped` → `stopped=false`，幂等 Stop 仍执行，目录与两条记录照常删除）。旧断言未删除：`git show --numstat 78c4042` 显示两个测试文件均为纯新增（61+/0-、59+/0-）。

### 2.2 store-check CONTRIBUTING 漂移

实现：`scripts/store-check.sh:222` `DOC_FILES = ("README.md","CONTRIBUTING.md")`；`:223-227` 同一正则；`:464-498` 逐文档逐行扫描，输出 `DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)`，只 WARN；`:108-180` 为 `--self-test`。

```text
命令: bash scripts/store-check.sh --self-test
退出码: 0
输出: [PASS] 正例：README + CONTRIBUTING 一致，无 DOC_VERSION_DRIFT
      [PASS] 反例①：CONTRIBUTING 漂移 → DOC_VERSION_DRIFT + file:line
      [PASS] 反例②：README 漂移 → DOC_VERSION_DRIFT + file:line
      store-check self-test: 3 pass, 0 fail
```

独立 /tmp 副本（`cp -a ../kore-plugin-echo /tmp/vmech/kore-plugin-echo`）：

```text
命令: bash scripts/store-check.sh /tmp/vmech/kore-plugin-echo   # 漂移前
退出码: 0
输出: [OK] kore-plugin-echo (desc-source: name)
      DIST 检查(按 dist 文件计): 3 一致 / 0 缺件跳过
      store-check: 1 pass, 0 fail, 0 warn
```

向副本注入漂移：README:43/74 → `0.1.5`，CONTRIBUTING:29/47 → `0.1.6`（info.json=`0.1.7`）：

```text
命令: bash scripts/store-check.sh /tmp/vmech/kore-plugin-echo
退出码: 0
输出: [WARN] kore-plugin-echo: DOC_VERSION_DRIFT echo info=0.1.7 doc=0.1.5 (file README.md:43)
      [WARN] kore-plugin-echo: DOC_VERSION_DRIFT echo info=0.1.7 doc=0.1.5 (file README.md:74)
      [WARN] kore-plugin-echo: DOC_VERSION_DRIFT echo info=0.1.7 doc=0.1.6 (file CONTRIBUTING.md:29)
      [WARN] kore-plugin-echo: DOC_VERSION_DRIFT echo info=0.1.7 doc=0.1.6 (file CONTRIBUTING.md:47)
      store-check: 1 pass, 0 fail, 4 warn
```

补充反证：同一副本追加他仓示例 `dist/other-plugin-9.9.9.tar.gz` → 不产生新 WARN（只比 `<id> == info.json.id`）。旧脚本 `78c4042^:scripts/store-check.sh` 跑同一漂移副本 → 只有 2 条 `README_VERSION_DRIFT ... (line 43/74)`、`1 pass, 0 fail, 2 warn`，CONTRIBUTING 漂移不可见。

### 2.3 oss-check 缓存目录 prune

实现：`scripts/oss-check.sh:28-44` `non_mit_go_files` 显式 prune `.git` / `.verify-gocache-*` / `.verify-modcache-*` / `.tmp-gotmp` / `.tmp*` / `.gocache-*` / `.verify-tmp` / `.kore-local-*` / web 构建目录；`:46-78` 自测复用同一条 `find`。

```text
命令: bash scripts/oss-check.sh --self-test
退出码: 0
输出: [PASS] oss-check self-test 造 10 类缓存/临时目录（.git / .gocache-* / .verify-gocache-* / .verify-modcache-* / .tmp* / web 构建目录）均不触发，只命中根 bad.go
      oss-check self-test: 1 pass, 0 fail
```

独立 /tmp 副本（`git archive HEAD` 到 `/tmp/vmech/oss-copy`）：

```text
命令: bash scripts/oss-check.sh                      # 基线
退出码: 0
输出: oss-check: 8 pass, 0 warn, 0 fail

命令: bash scripts/oss-check.sh                      # 造 .verify-gocache-xxx/bad.go + .tmp-gotmp/bad.go（非 MIT）
退出码: 0
输出: oss-check: 8 pass, 0 warn, 0 fail

命令: bash scripts/oss-check.sh                      # 再加根目录 zz-bad.go（非 MIT）
退出码: 1
输出: [FAIL] Go 文件头部含 Copyright 但非 MIT: ./zz-bad.go
      oss-check: 7 pass, 0 warn, 1 fail
```

旧脚本反证（`78c4042^:scripts/oss-check.sh`，同一缓存夹具）：`[FAIL] ./.tmp-gotmp/bad.go` + `[FAIL] ./.verify-gocache-xxx/bad.go`，`7 pass, 0 warn, 2 fail`、`exit 1`——prune 改动是实质性的，不是「当前恰好没扫到」。

### 2.4 scenario 重复 `id@version`

实现：`cmd/kored/install_scenario.go:519-525` 建摘要表前查同 key，命中即返回 `E_INVALID` 可读错误；同 id 不同版本仍写入。CLI 入口 `install.go:84`（`--scenario`）→ `runScenarioBatch`（`install_scenario.go:110`），索引解析失败在安装前返回 `exitConfig=2`。

```text
命令: GOCACHE=/tmp/gocache-vmech GOTMPDIR=/tmp/gotmp-vmech go test -count=1 -run 'TestVmech|TestLoadScenarioIndex' -v ./cmd/kored/
退出码: 0
输出: PASS: TestLoadScenarioIndexRejectsDuplicateIDVersion
      PASS: TestLoadScenarioIndexKeepsDistinctIDVersions
      PASS: TestVmechDupDifferentSHA / TestVmechDupSameSHA / TestVmechDistinctNotHarmed / TestVmechEmptyVersionNotInDigests
```

自造单测（仅存在于 `/tmp/vmech/scen-copy`，不进仓库）关键输出：

```text
error = E_INVALID: 索引 plugins.json 含重复条目 echo@0.1.0（同一 id@version 出现多次，sha256 无法确定）。请删除重复条目后重试
```

CLI 端到端（隔离 state，未碰主实例）：

```text
命令: /tmp/vmech/kored-vmech install --scenario dup --presets-dir /tmp/vmech/cli/presets \
        --packages-dir /tmp/vmech/cli/pkgs --index-dir /tmp/vmech/cli/index --state-dir /tmp/vmech/cli/state
退出码: 2
输出: 场景预设安装失败: E_INVALID: 索引 plugins.json 含重复条目 echo@0.1.0（同一 id@version 出现多次，sha256 无法确定）。请删除重复条目后重试
```

同 id 不同版本（`echo@0.1.0` + `echo@0.1.1`）同一 CLI：不报重复，继续进入包解析（因离线包缺失而失败，`exit 2`），证明判据只拦同一 `id@version`。

旧代码反证（`78c4042^:cmd/kored/install_scenario.go`）：同一重复索引无错误返回，`digests = map[echo@0.1.0:bbbb…]`（后值覆盖前值），自造两条重复用例 FAIL——修复确有行为差异。

### 2.5 门禁复跑

```text
命令: GOCACHE=/tmp/gocache-vmech GOTMPDIR=/tmp/gotmp-vmech go test -count=1 -timeout 300s ./cmd/kored/... ./internal/core/installer/...
退出码: 0
输出: ok github.com/pengtang1024/kore/cmd/kored 17.293s
      ok github.com/pengtang1024/kore/internal/core/installer 0.901s

命令: bash scripts/store-check.sh
退出码: 0
输出: DIST 检查(按 dist 文件计): 234 一致 / 0 缺件跳过 / 25 索引未收录跳过
      store-check: 24 pass, 0 fail, 0 warn

命令: bash scripts/oss-check.sh
退出码: 0
输出: oss-check: 8 pass, 0 warn, 0 fail
      结果: 门禁通过

命令: bash scripts/docs-check.sh
退出码: 0
输出: [WARN] 行数越界 11 份（WARN，不阻断）
      docs-check: 5 pass, 1 warn, 0 fail
```

附加（非必跑）：`go vet ./cmd/kored/... ./internal/core/installer/...` → 退出码 0。

## 3. 反证矩阵（uninstall，`/tmp/vmech/mut`）

基线：`git archive HEAD` + `web/dist`（embed 需要），未变异时两测试 PASS。

| 变异 | 内容 | 预期 | 实测 |
| --- | --- | --- | --- |
| A | `runningActualStates` 增补 `"stopped": true` | 已停止方向必须红 | `TestUninstallStoppedFalseForAlreadyStoppedPlugin` FAIL，exit 1 |
| B | `wasRunning` 恒 `return true`（= 旧 `stop()` 语义） | 已停止方向必须红 | `TestUninstallStoppedFalseForAlreadyStoppedPlugin` FAIL，exit 1 |
| C | `wasRunning` 恒 `return false` | 运行中方向必须红 | `TestUninstallStoppedTrueForRunningPlugin` FAIL，exit 1 |

变异后均用 `cp` 还原并 `diff -q` 核对与原始文件一致。另自造边界用例（仅 /tmp 副本）全部 PASS：`starting/ready/draining → true`；`stopped/failed/空值/degraded → false`；`plugin_state` 记录缺失 → false 且卸载继续；记录损坏 → false 且卸载继续；`actual=ready` 但未注入停止器（CLI 路径）→ false。

## 4. 发现的问题（P0 / P1 / P2）

**P0：无。P1：无。**

- **P2-1（G-06 文档同步遗留）**：`78c4042` 把判决码 `README_VERSION_DRIFT` 改为 `DOC_VERSION_DRIFT` 并扩展到 CONTRIBUTING，但判据文档仍是旧口径：
  - `AGENTS.md:53`（G-17 行：README only + `README_VERSION_DRIFT`）
  - `.agents/QUALITY-GATES.md:50`、`:71`
  - `Makefile:410`、`:573`（store-check 目标说明）
  实现者在 `mech-debts.md` §2 已声明「不在本卡写域、由后续文档卡同步」，但按 G-06「同一检查点内同步」仍属未闭环；**不影响脚本行为，不阻断本次收口**。建议后续文档卡同步 5 处（`.agents/HANDOFF.md:624` 属历史台账，可保留）。
- **P2-2（uninstall 高报窄窗口）**：`Stopped=true` 的判据是持久层镜像 + `stopPlugin != nil`。若镜像仍为 `ready` 但 supervisor 实例已不存在（重启/崩溃后未再触发 `daemon.update`），`Manager.Stop` 对未知实例直接 `return nil`（`internal/core/supervisor/stop.go:39-41`），会报 `stopped=true` 而实际没有进程被停。实现者的诚实边界只写了「低报」方向，未覆盖这个反方向。窗口窄、无数据损失；建议装配层用 `manager.Snapshot` 复核或让 StopFunc 返回「是否真实停止」，至少把该方向补进注释/文档。
- **P2-3（scenario 空版本重复不受保护）**：重复判据包在 `if item.Version != ""` 内（`install_scenario.go:517-525`），两条 `version:""` 的同 id 条目不会进摘要表、也不报重复。当前索引 24/24 版本均为三段非空（脚本核对 `non-3part: []`），无现实风险；建议拒绝空 version 或把空版本纳入重复 key。
- **P2-4（扫描器低风险边界）**：① `store-check.sh:223-227` 的 `DOC_VER_RE` 只匹配三段 semver，两段式 `dist/<id>-0.1.tar.gz` 会漏检（当前 24 仓均为三段，理论风险）；② `oss-check.sh:39-42` 的 `-name '.tmp*'` 会 prune 任意深度下以 `.tmp` 开头的真实文件/目录（如 `.tmpfoo.go`），属可接受的 gitignore 对齐副作用。

## 5. 诚实边界

- 本轮**未复跑** HTTP 卸载 24 仓矩阵：uninstall 只做单元级 + `/tmp` 隔离 CLI/测试级验证；`mech-debts.md` 的「24 条响应全部 stopped=true」的 Before 统计未独立重放，我用「旧 `stop()` 语义」变异（B）等价复现，证明新测试能抓住旧 bug。
- scenario 的 `--scenario` 在 `cmd/kored/main.go:93` 帮助文本里仍写「未实现，M2」（与 `install.go:84` 的真实实现不一致，属既有文档漂移、不在本卡写域）；本轮按任务卡允许的「单测」路径验证，并额外用真实 `kored install --scenario` 做了隔离 CLI 复跑。
- store-check 的 24 仓 0 warn 是当前树事实；漂移检测能力由 /tmp 副本反例 + 旧脚本对照证明，不是「碰巧没有漂移」。
- 变异/自造测试只存在于 `/tmp/vmech/*`（ephemeral），**未向仓库添加任何测试文件**；`/tmp` 副本上对 `uninstall.go` / `install_scenario.go` / 脚本的旧版本替换仅用于反证。
- 本轮未跑 `make check` 21 段、`-race`、`make pluginapi-race` 等全量门禁；按任务卡只复跑 5 项指定门禁 + `go vet`。
- 未触碰主实例运行态（G-29）：CLI 复跑使用 `--state-dir /tmp/vmech/cli/state` 与独立 `--index-dir`，未改 `.kore-local.yaml` / `.kore-local-state/`，未访问 8787。
- `docs-check` 的 1 WARN（行数越界 11 份）为既有状态，与本轮改动无关。

## 6. 提交与工作区

- 本报告为唯一提交文件；提交信息首行 `[agent:verifier-r3-mech] docs(verify): task-44 机制债四连独立验收（78c4042/e2d9075）`。
- 提交前核对：工作区存在他人 5 处 tracked 修改（`.agents/LOG/DECISIONS.md`、`docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md`、`docs/FEATURE-PARITY.md`、`docs/PARITY-GAP.md`、`scripts/ui-shot.sh`），均非本卡写域，提交只用精确路径、不带入。
- 未执行：`git push`、`git commit --amend`、`git add .`、`git reset`、`rebase`。
- 被验提交核对：`git show --stat 78c4042` 仅 6 个写域文件（`internal/core/installer/uninstall.go`/`_test.go`、`cmd/kored/install_scenario.go`/`_test.go`、`scripts/store-check.sh`、`scripts/oss-check.sh`）；`e2d9075` 仅 `mech-debts.md`。
