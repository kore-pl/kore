# Round 19 最终门禁 · 独立验收报告（task-149 / final-gate-r19）

> 状态：**NOT PASS（1 条阻断）** · 归属：`[agent:final-gate-r19]`（task-149）· 完成时间：2026-12-01 12:09 +08 · 里程碑：M5
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD 均为 `d9f4cf1c9d9aa081cd47d7496041451ff3b7d930`（前后未变）
> 依据：AGENTS.md §0 / §2 硬门禁、`.agents/QUALITY-GATES.md`、任务卡 task-149、四份本轮报告（`doc-drift-r19.md` / `firewall-real.md` / `monitor-real.md` / `fault-pending-r19.md`，只作对照，不替代复跑）
> 执行契约：只认命令 + 退出码；独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产；只提交本文件；不 push / 不 amend / 不 `git add .`。
> 评分邻近资产声明：本轮运行了 `kore-plugin-firewall/tests/fault/**` 与 `kore-plugin-monitor/tests/fault/**`（评分邻近资产），**只读运行、零改动**；两仓核验后 `git status --porcelain` 均为 0 行。

## 0. 总评

**不可签收：`make check` 21/21 段全部执行，但整体不通过（make 退出码 2 / recipe 退出码 1），唯一阻断是第 1 段 docs-check 的 1 条相对链接断链，由本轮提交 `6c9d600` 新增的 `.agents/verify/monitor-real.md:5` 引入。** 其余 20 段全部通过；9 条独立门禁 17/18 rc=0；store-check 0 warn；firewall / monitor 真实注入回归全绿；pending 数据校验通过；跨仓 HEAD 全部对得上。发布链仍未闭环。

- `make check`：**21/21 段执行、20 段通过、1 段失败**；`[FAIL]` 共 2 行（断链明细 + 汇总结论），末行 `[FAIL] 门禁未通过 — 见上方明细` + `make: *** [Makefile:530：check] 错误 1`；`make` 退出码 **2**；墙钟 **354s**（11:58:07 – 12:04:01 +08；逐段耗时合计 354s；`GOCACHE=/tmp/gocache-r19final` 为新建冷缓存）。
- 重点 **第 14 段 store-check**：`24 pass, 0 fail, 0 warn`；`DIST 检查: 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`；`DOC_VERSION_DRIFT` / `DIST_SHA_DIFF` 实际 WARN **0 条**（日志里两处关键词仅出现在"检查范围"说明行）。**期望 0 warn 达成。**
- 重点 **第 15 段 presets-check**：`8 pass, 20 warn, 0 fail`；depth_level 不一致 **0**；production **23 条 / 硬判据通过 23**；判据② 实跑 **23/23 PASS（34.5s）**、判据① 实跑 **23/23 PASS（35.6s）**；firewall / monitor 两条新理由在 WARN 回显中原样出现。
- 独立门禁 **9 条 ×（`--self-test` + 实跑）= 18 次调用：17 次 `rc=0`，1 次 `rc=1`**（docs-check 实跑，与第 1 段同因）。
- 回归：store 0 warn；firewall 默认 **7 PASS / 5 SKIP / 0 FAIL（rc=0）**、`KORE_REAL_FAULT=1` **12 PASS / 0 SKIP / 0 FAIL（rc=0）**、`go test ./...` rc=0；monitor 默认 **8 PASS / 3 SKIP / 0 FAIL（rc=0）**、真跑 **11 PASS / 0 SKIP / 0 FAIL（rc=0，5.761s）**、`go test ./...` rc=0。
- pending：20 数据行 / 20 唯一 id / 四段格式全合规 / 仅第 28、30 行变化 / 其余 18 行逐字不变 / 工作区与 HEAD 一致。
- 跨仓：kore `9c4a14b..HEAD` **5 条提交**（4 份 verify 报告 + 1 个 scripts 数据文件，**零代码改动**）；container `9c46517`、app-deploy `4056c73`、firewall `89a1d74`、monitor `dada66f` 与任务卡逐一一致；其余 20 个插件仓 HEAD 与 R18 基线逐一相同、tracked 全 0。
- 未闭环：发布链（**11/24** 索引包 404；kore `v0.1.15`/`v0.1.14` release 三端 404；本地/远端 tag 止于 `v0.1.13`；kore main 领先 origin **244**）；20 条合成故障债；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 2 | ① kore `make check` 被 docs-check 1 条断链阻断（本轮 `6c9d600` 引入，`monitor-real.md:5` 的 `../docs/` 应为 `../../docs/`，§2.1）；② 发布链未闭环：11/24 索引包 404 + kore `v0.1.15`/`v0.1.14` release 三端 404 + tag 缺失 + 244 条未推（§6.2） |
| P2 | 3 | 20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag（§6.3–6.5） |
| P3 | 4 | kore 52 / kore-plugins 2 个 untracked；既有 WARN（docs 1 / case 1 / secret 5 / usability 502+195）；make 退出码语义（recipe 1 → make 2）；404 探测为时间点结论（§6.6） |

**一句话结论**：**本轮四张卡的功能与数据改动本身可以签收——文档漂移 8 处清零（store 0 warn）、firewall/monitor 真实注入默认 skip + 真跑全绿、pending 两行理由正确且其余 18 行未动、跨仓提交与任务卡一致；但 kore 的聚合门禁 `make check` 被本轮新增报告的一条相对链接打断，整体门禁不绿，因此本轮不能记 PASS。** 修掉 `monitor-real.md:5` 的 `../docs/` → `../../docs/` 并重跑 docs-check 即可解除；发布链与其余 3 项 P2 仍需发版人 / 授权方收口。

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gotmp-r19final && cd kore && GOCACHE=/tmp/gocache-r19final GOTMPDIR=/tmp/gotmp-r19final make check`（仓库无 `go.work`，未注入 `GOWORK`；`/tmp/gocache-r19final` 事先不存在，等价冷缓存） |
| 最终退出码 | **make = 2**（recipe `[FAIL] 门禁未通过` → `Makefile:530` 错误 1；make 对 recipe 失败统一返回 2） |
| 耗时 | **354s** 墙钟（11:58:07 – 12:04:01 +08；逐段耗时合计 **354s**） |
| 起始 HEAD | `d9f4cf1c9d9aa081cd47d7496041451ff3b7d930`（`main`） |
| 结束 HEAD | `d9f4cf1c9d9aa081cd47d7496041451ff3b7d930`（未变） |
| 工作树前后 | tracked 改动 **0 / 0**、暂存 **0 / 0**、untracked **52 / 52**（`git status --porcelain` 前后 sha256 均为 `6ff5bef7cb3b19cbaded31627fccd15c0bbb7b96a3ab05684786aec1f090571f`）；HEAD 未移动；无 `.zero-intrusion-tmp.*` 残留；`git worktree list` 仅主工作树 1 行 |
| 工具链 | `go version go1.26.8 linux/amd64`；内核 `7.0.0-44-generic`；24 vCPU |
| 角色独立性 | verifier = `final-gate-r19`，非本轮任一 implementer（G-09）；四份报告只作对照，全部结论以本轮复跑输出为准 |

> **段级退出码口径（诚实边界）**：`make check` 是**单条 shell recipe** 聚合 21 段，段内不产生独立进程退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 计数 2（1 条断链明细 + 1 条汇总结论），整体 rc≠0，故判定 **20/21 段通过、第 1 段失败**。可单跑的 9 条门禁已在 §3 给出独立 `rc`，回归命令在 §4 给出独立 `rc`。

---

## 2. `make check` 21 段逐段摘要

采集方式：`make check` 输出逐行打 Unix 时间戳，按 `[RUN ] N/21` 标记切段计算耗时；耗时取整到秒。

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `4 pass, 1 warn, 1 fail`；**1752 条相对链接、1 条断链**：`.agents/verify/monitor-real.md → ../docs/DECISIONS/0072-fault-gate-b.md`；`结果: 门禁未通过（1 FAIL）` | 13s | **FAIL** |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail` | <1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）`；`[OK] 薄壳边界通过` | <1s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | <1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | <1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn` | <1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | <1s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail` | 2s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`；1 WARN = 2 个文档 URL owner 段含大写（既有） | 51s | 通过（1 WARN） |
| 10 | frontend 首屏（阻断） | 首屏 gzip **84974 B / 307200 B**（余量 222226）；无 ≥5% 漂移 | <1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`（隔离根 `.zero-intrusion-tmp.hBI6SG`，跑完已清理） | 11s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（均为 grep 正则模式片段，非凭据） | <1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`**；`DIST 检查: 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`；**0 条 `DOC_VERSION_DRIFT`、0 条 `DIST_SHA_DIFF`** | 1s | **通过（0 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth 不一致 **0**；production **23/23**；判据② 实跑 **PASS 23 / 0（34.5s）**；判据① 实跑 **PASS 23 / 0（35.6s）**；firewall / monitor 新理由原样回显 | 70s | **通过（20 WARN）** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64（`exit 0，耗时 19764ms`） | 20s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → SKIP；`race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓` | 87s | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，84s，零 DATA RACE）` | 84s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 11s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1s | 通过 |

**汇总**：21/21 段执行完毕；**20 段通过、1 段失败（第 1 段）**；`[FAIL]` 计数 2（明细 + 结论）；分段合计 **354s** = 墙钟 354s；聚合 `make` 退出码 **2**。

### 2.1 第 1 段失败展开（本轮唯一阻断，新发现）

**结论**：`.agents/verify/monitor-real.md:5`（由本轮提交 `6c9d600` 新增并已入库）把 ADR-0072 的相对链接写成 `../docs/DECISIONS/0072-fault-gate-b.md`。该文件位于 `.agents/verify/`，`../docs` 解析为 `.agents/docs/`（不存在），正确写法是 `../../docs/DECISIONS/0072-fault-gate-b.md`（同轮 `firewall-real.md:5`、`fault-pending-r19.md:5` 均用 `../../docs/`）。

命令与退出码：

```text
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ bash scripts/docs-check.sh              # exit 1
...
[FAIL] 相对链接断链 1 条（共检查 1752 条；兄弟仓缺失豁免 0 条）
       断链: .agents/verify/monitor-real.md → ../docs/DECISIONS/0072-fault-gate-b.md
...
docs-check: 4 pass, 1 warn, 1 fail
结果: 门禁未通过（1 FAIL）
```

独立复核：

```text
$ sed -n '5p' .agents/verify/monitor-real.md
> 依据: [ADR-0072](../docs/DECISIONS/0072-fault-gate-b.md) §1.1 d / §6、...
$ ls .agents/docs
ls: cannot access '.agents/docs': No such file or directory
$ git show 6c9d600:.agents/verify/monitor-real.md | sed -n '5p'   # 确认断链已入库
> 依据: [ADR-0072](../docs/DECISIONS/0072-fault-gate-b.md) ...
```

影响与修复口径：

- **阻断面**：`make check` 第 1 段是阻断级（`Makefile:532` `if ! bash scripts/docs-check.sh; then fail=1; fi`），第 1 段失败 → 整体 `[FAIL] 门禁未通过`，这是本轮唯一使 `make check` 不绿的项；Round 18 同段为 `5 pass, 1 warn, 0 fail`（1748 条链接全可达），本轮 +4 条链接（四份新报告）后出现 1 条断链，属**本轮新增回归**。
- **修复**：仅需把 `monitor-real.md:5` 的 `../docs/` 改为 `../../docs/`（1 个字符级修正），再跑 `bash scripts/docs-check.sh` 应回到 `5 pass, 1 warn, 0 fail`。按本卡写域约束，verifier **不代改**该文件，交由 lead 派发原 owner（`[agent:monitor-real]`）追加修正提交。
- **为什么没被实现者发现**：`monitor-real.md` §5 的 `make check` 是**插件仓**（`kore-plugin-monitor`）的 Makefile，不是 kore 的 21 段聚合门禁；四张卡均未在 `kore` 仓跑 `make check`，报告里也没有"kore make check 通过"的声明——这是漏跑，不是虚报。

### 2.2 重点第 14 段（store-check）展开

- 24 仓逐仓 `[OK]`（`desc-source`：ssh-guard 为 `description`，其余为 `name`）。
- `DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`（与 R18 相同）。
- **0 条 `[WARN]`**：`grep -c '^\[WARN\]'` = 0。日志中 `DOC_VERSION_DRIFT` / `DIST_SHA_DIFF` 各 1 次命中，均来自"检查范围"说明行，不是发现项。
- 判读：R18 的 8 条 `DOC_VERSION_DRIFT`（app-deploy 4 + container 4）已清零——`doc-drift-r19` 的 8 处版本串改动（container `9c46517` / app-deploy `4056c73`）与索引 / info 真源对齐，**Round 18 P2「两仓 README 漂移」闭环**。

### 2.3 重点第 15 段（presets-check）展开

| 判据 | 本轮原文 | 判读 |
| --- | --- | --- |
| 汇总 | `presets-check: 8 pass, 20 warn, 0 fail` | exit 0；20 WARN 是带期限债务登记，不是放行 |
| 预设解析 | 8 个预设逐项 `[OK]`；`full.json` 引用 container `0.6.3` / app-deploy `0.4.3` | 与索引 + 包内版本一致 |
| depth_level | `24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）` | G-20 ① 无新增不一致 |
| production | `23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）` | 20 条债务仍登记在 `scripts/fault-synthetic-pending.txt` |
| 判据② 实跑 | `go test PASS 23 / 不通过 0 · 累计 34.5s` | 真跑，不是静态 |
| 判据① 实跑 | `go test PASS 23 / 不通过 0 · 累计 35.6s` | 真跑，不是静态 |
| firewall / monitor | 两条 `[WARN] ... 合成故障登记` 回显理由与新 pending 行逐字一致 | 两行新理由生效（§4.5） |

判读：WARN 数 20 与数据行数 20 一一对应；`firewall` / `monitor` 两行虽已登记真实注入事实，但合成用例仍在（两仓 `helper_test.go` 各 3 处命中），按 ADR-0072 §7 行**不能删**，只能更新理由——本卡口径正确。

---

## 3. 独立门禁 9 条（逐条退出码）

口径：本仓支持 `--self-test` 的脚本共 10 个，其中 `install-root-once.sh` 是安装器而非门禁；其余 **9 条**逐一跑 `--self-test` 与实跑，各自独立进程取 `rc`（`bash scripts/<name>.sh [--self-test]`）。

| # | 门禁 | `--self-test` rc | 自测耗时 | 实跑 rc | 实跑耗时 | 实跑关键输出 |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | docs-check | 0 | 18ms | **1** | 11.764s | `4 pass, 1 warn, 1 fail`；1752 条链接、1 条断链（同 §2.1） |
| 2 | oss-check | 0 | 26ms | 0 | 1.909s | `8 pass, 0 warn, 0 fail` |
| 3 | case-check | 0 | 46ms | 0 | 45.402s | `27 pass, 1 warn, 0 fail`（既有 1 WARN） |
| 4 | pubkey-sync-check | 0 | 32ms | 0 | 0.157s | 两端公钥一致 `3e461a07…d2df1c0` |
| 5 | secret-check | 0 | 62ms | 0 | 0.040s | `0 FAIL / 49 处匹配 / 5 WARN`（正则模式片段） |
| 6 | store-check | 0 | 148ms | 0 | 0.308s | `24 pass, 0 fail, 0 warn`；DIST 243 一致 |
| 7 | copy-consistency-check | 0 | 1.118s | 0 | 0.073s | `23 pass, 0 warn, 0 skip, 0 fail` |
| 8 | presets-check | 0 | 21ms | 0 | 51.267s | `8 pass, 20 warn, 0 fail`；判据①② 23/23 真跑（25.5s / 25.7s，暖缓存） |
| 9 | usability-check | 0 | 35ms | 0 | 5.546s | `0 pass, 502 warn, 0 fail, 195 unverified` |

**统计：9 条 × 2 = 18 次调用，17 次 `rc=0`、1 次 `rc=1`（docs-check 实跑）。** 自测 9/9 全绿，说明 9 个门禁脚本自身逻辑未退化；docs-check 实跑失败是数据面（新增报告断链），不是脚本缺陷——这正是独立复跑相对段内判定的增量价值。

---

## 4. 回归面

### 4.1 store-check：0 warn（期望达成）

```text
$ cd kore && bash scripts/store-check.sh        # exit 0
store-check: 24 pass, 0 fail, 0 warn
DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过
```

### 4.2 两仓文档漂移 8 处（task-145）独立核对

| 仓 | 提交 | 新版本引用 | 旧版本引用 | 提交范围 |
| --- | --- | ---: | ---: | --- |
| container | `9c46517` | README 2 + CONTRIBUTING 2 = **4 处 `container-0.6.3.tar.gz`** | `0.6.2` 命中 **0** | `2 files changed, 4 insertions(+), 4 deletions(-)` |
| app-deploy | `4056c73` | README 2 + CONTRIBUTING 2 = **4 处 `app-deploy-0.4.3.tar.gz`** | `0.4.2` 命中 **0** | `2 files changed, 4 insertions(+), 4 deletions(-)` |

命令：`grep -rn "container-0\.6\.2\.tar\.gz" ...` / `grep -c "container-0\.6\.3\.tar\.gz" ...`（两仓同法）。判读：8 处全部对齐 info 真源，store-check 的 8 条 WARN 同步清零（§2.2）。

### 4.3 firewall（task-146，`89a1d74`）

环境：`GOWORK=off GOCACHE=/tmp/gocache-r19reg GOTMPDIR=/tmp/gotmp-r19reg`。

| 检查 | 命令 | rc | 结果 |
| --- | --- | ---: | --- |
| 默认 fault | `go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **7 PASS / 5 SKIP / 0 FAIL**；5 条 `[SKIP]` 原文含 `当前 KORE_REAL_FAULT=""` |
| 真实 fault | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **12 PASS / 0 SKIP / 0 FAIL**（`ok ... 0.022s`） |
| 全量单测 | `go test -count=1 ./...` | **0** | 5 个包 `ok`（root / fwop / boundary / e2e / fault）+ `plugincfg [no test files]` |

真跑证据原文（节选）：

```text
真实 ENOSPC 证据：tmpfs 容量 65536 字节；200 KiB 填充 → 内核 ENOSPC；
firewall.bruteSet → E_INTERNAL（"...no space left on device"）；状态目录无 .iplist-* 半写残留
真实 SIGKILL 证据：生产 execRunner 启动 ufw 替身 pid=...；外部发送 SIGKILL 后 0.2ms 返回
E_UPSTREAM（"...失败: signal: killed"）；子进程已回收（kill(pid,0)=ESRCH）
真实 EPERM 证据：非 root 执行 /usr/sbin/iptables -S，内核拒绝（exit 4；"Permission denied
(you must be root)"）；firewall.rules → E_NEED_ROOT（带 detail.hint）
真实 EACCES 证据：只读替身 mode=-rw-r--r--，fork/exec 拒绝；firewall.allowPort → E_NEED_ROOT
```

判读：默认路径的 5 条真实用例全部 skip 且打印门控原文（不是静默通过）；真跑 5 条全部 PASS 且错误来自内核 wait status / errno。与报告 §1/§3 一致。

### 4.4 monitor（task-147，`dada66f`）

| 检查 | 命令 | rc | 结果 |
| --- | --- | ---: | --- |
| 默认 fault | `go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **8 PASS / 3 SKIP / 0 FAIL**；3 条 `[SKIP]` 原文含 `当前 KORE_REAL_FAULT=""` |
| 真实 fault | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **11 PASS / 0 SKIP / 0 FAIL**（`ok ... 5.761s`） |
| 全量单测 | `go test -count=1 ./...` | **0** | 5 个包 `ok`（root / monitor / boundary / e2e / fault）+ `plugincfg [no test files]` |

真跑证据原文（节选）：

```text
真实 cgroup OOM 证据：scope=... memory.max=33554432 memory.swap.max=0；hog pid=... 被 SIGKILL
（退出状态 137，memory.events oom_kill=1）；monitor.processes 采样前含替身、scope 结束后替身与
hog 均不再返回且 kill(pid,0)=ESRCH；scope 无残留
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；monitor.system 成功
返回且 warning 含 errno 原文「no space left on device」；history.json 未落地、.history-*.tmp 残留 0
真实 SIGKILL 证据：替身 pid=... comm="sh" 外部 kill -9；内核 Wait 状态 signaled=SIGKILL；
kill(pid,0)=ESRCH；monitor.processes 采样前含该 PID、SIGKILL 后不再返回（无幽灵行）
```

判读：默认 3 条真实用例 skip 并打印门控；真跑 3 条全部 PASS。与报告 §1/§3 一致（R 次数 11 顶层 = 8 合成 + 3 真实）。

### 4.5 pending 20 行（task-148，`eb67f11` + 报告 `d9f4cf1`）

基线取改动前（`eb67f11^`）与工作区对比，命令与输出：

```text
$ wc -l scripts/fault-synthetic-pending.txt            # 39 行（19 注释 + 20 数据）
$ grep -c '^[^#]' scripts/fault-synthetic-pending.txt  # 20
$ diff <(git show eb67f11^:scripts/fault-synthetic-pending.txt) scripts/fault-synthetic-pending.txt
28c28   <- firewall 行（旧理由 → 新理由）
30c30   <- monitor 行（旧理由 → 新理由）
（无其它 hunk）
```

结构化校验（独立 python 复算）：

```text
rows= 20 unique= 20
changed_ids= ['firewall', 'monitor']
other18_identical= True compared= 18
fields4_all= True
line_numbers_same= True
cjk_pipe_in_reason= []
```

- 仅第 **28、30** 行变化，其余 **18 行逐字一致**（含行号）；四段格式 `id\|日期\|v1.1\|理由` 全合规，理由内无 `|`；工作区文件与 `HEAD` 完全一致（`git diff HEAD --` 为空）。
- 两行新理由与 `firewall-real.md` §5 / `monitor-real.md` §4 的建议行逐字一致，并在 §2.3 的 presets WARN 回显中原样出现。
- **未删登记行**：两仓合成用例仍在（`helper_test.go` 各 3 处命中），行必须保留、只能改理由——本卡口径正确。

### 4.6 presets 8 / 20 / 0（期望达成）

独立实跑 `bash scripts/presets-check.sh` → `rc=0`、`presets-check: 8 pass, 20 warn, 0 fail`；depth 不一致 0；production 23 条硬判据通过 23；判据② 23/23 PASS（25.5s）、判据① 23/23 PASS（25.7s，暖缓存比段内 34.5s/35.6s 快）。WARN 数 = pending 数据行数 = 20，无未登记合成命中（无 FAIL）。

---

## 5. 跨仓对账

### 5.1 kore（基线 `9c4a14b`）

- `git rev-list --count 9c4a14b..HEAD` = **5**（`d92010c ^ = 9c4a14b` 已核对）；**全部为 docs / 数据文件，零代码、零门禁脚本、零测试改动**：

| sha | 提交 | 改动文件 |
| --- | --- | --- |
| `d92010c` | `[agent:doc-drift-r19] docs(verify): task-145 两仓 8 处文档漂移清零验收` | `.agents/verify/doc-drift-r19.md`（+144） |
| `6c9d600` | `[agent:monitor-real] docs(verify): task-147 monitor 真实故障注入验收（kill/ENOSPC/cgroup）` | `.agents/verify/monitor-real.md`（+130，**含 §2.1 断链**） |
| `73afcaf` | `[agent:firewall-real] docs(verify): task-146 firewall 故障转真验收报告（SIGKILL/EPERM/ENOSPC）` | `.agents/verify/firewall-real.md`（+151） |
| `eb67f11` | `[agent:fault-pending-r19] chore(scripts): firewall/monitor 合成债登记理由按真实注入事实更新` | `scripts/fault-synthetic-pending.txt`（+2 −2） |
| `d9f4cf1` | `[agent:fault-pending-r19] docs(verify): task-148 ... 验收报告` | `.agents/verify/fault-pending-r19.md`（+167） |

- `git status`：tracked **0**、staged **0**、untracked **52**（24 个 `.agents/verify` 条目 + 26 个 `dist/` 归档 + `data/` + `.agents/.agents/`，均为既有/他卡产物）；HEAD = `d9f4cf1`。
- 推送：`main...origin/main` = behind 0 / **ahead 244**（未推，P1）。

### 5.2 任务卡目标仓

| 仓 | HEAD | 期望 | 一致 | 分支 | tracked 改动 | 上游差值 |
| --- | --- | --- | :---: | --- | ---: | --- |
| kore | `d9f4cf1` | 起点 HEAD | ✅ | `main` | 0 | origin/main **+244** |
| kore-plugins | `c0eecfc` | 未变 | ✅ | `main` | 0（untracked 2：`.tmp-validate-out.txt`、`dist/`） | origin/main **+12** |
| kore-plugin-container | `9c46517` | `9c46517` | ✅ | `develop` | 0（untracked 0） | origin/develop **+7** |
| kore-plugin-app-deploy | `4056c73` | `4056c73` | ✅ | `main` | 0（untracked 0） | origin/main **+5** |
| kore-plugin-firewall | `89a1d74` | `89a1d74` | ✅ | `main` | 0（untracked 0） | origin/main **+2** |
| kore-plugin-monitor | `dada66f` | `dada66f` | ✅ | `develop` | 0（untracked 0） | origin/develop **+3** |

- 四个目标仓提交内容与任务卡一致：container / app-deploy 各 `2 files changed, 4 insertions(+), 4 deletions(-)`；firewall `4 files changed, 555 insertions(+)`（仅 `tests/fault/real_*`）；monitor `4 files changed, 670 insertions(+)`（仅 `tests/fault/real_*`）。
- 四仓提交后工作区均 clean；未 push（任务卡要求）。

### 5.3 其余 20 个插件仓

全部 tracked **0 改动**、untracked **0**，HEAD 与 Round 18 基线逐一相同（本轮未受影响）：

| 仓 | HEAD | 仓 | HEAD |
| --- | --- | --- | --- |
| backup | `ffd9afa`（origin/main +2） | cron | `7305ee3`（+2） |
| db-mysql | `b5870c2`（+6） | db-postgres | `e743fe4`（+6） |
| discover | `c06da79`（+2） | dns | `1a0aa7b`（+4） |
| echo | `cf5a2ca`（+5） | file | `6bec464`（+2） |
| integrity | `351e89d`（+4） | logs | `5e47348`（+8） |
| process | `c50b8e9`（+2） | redis | `1f5a59a`（+6） |
| runtime-node | `a526b7b`（+3） | runtime-php | `ae38b11`（+2） |
| runtime-python | `37e35c3`（+2） | site | `f324352`（+7） |
| ssh-guard | `1555bd8`（+8） | ssl | `767779f`（+4） |
| terminal | `11db053`（+2） | waf | `0032c41`（+20） |

- 26 个仓（kore + kore-plugins + 24 插件）全部 `behind=0`；除变更的 5 个仓外，其余仓 ahead 计数与 R18 一致。

### 5.4 发布链 / tag（`curl -sIL`，2026-12-01 11:59 前后）

- 索引 **24 条 `download_url`：13 条 200 / 11 条 404**（与 R18 相同的 11 个对象）：

| # | 插件 | 版本 | 结果 |
| ---: | --- | --- | --- |
| 1 | site | 0.10.2 | 404 |
| 2 | ssh-guard | 0.6.0 | 404 |
| 3 | dns | 0.5.4 | 404 |
| 4 | runtime-node | 0.4.2 | 404 |
| 5 | runtime-python | 0.5.1 | 404 |
| 6 | db-mysql | 0.6.2 | 404 |
| 7 | db-postgres | 0.6.1 | 404 |
| 8 | redis | 0.6.2 | 404 |
| 9 | waf | 0.9.0 | 404 |
| 10 | container | 0.6.3 | 404 |
| 11 | app-deploy | 0.4.3 | 404 |

- kore release 页面：`v0.1.15` / `v0.1.14` 在 **Gitea / GitHub / Gitee 三端全部 404**；GitHub `v0.1.13` = 200（对照）。
- tag：本地与 origin 均 `v0.1.13` 存在、`v0.1.14` / `v0.1.15` **0**；SDK `pkg/pluginapi/v0.4.0` 存在、`pkg/pluginapi/v0.5.0` **0**（本地 + origin）。

---

## 6. 未闭环项（如实记录，不冒充闭环）

### 6.1 P1（本轮新增）· kore `make check` 被 1 条断链阻断

- 事实见 §2.1：`docs-check: 4 pass, 1 warn, 1 fail`，唯一断链 `.agents/verify/monitor-real.md → ../docs/DECISIONS/0072-fault-gate-b.md`；整体 `make` 退出码 2。
- 归属：`6c9d600`（`[agent:monitor-real]`）新增文件；同轮其它三份报告链接写法正确。
- 修复：`monitor-real.md:5` `../docs/` → `../../docs/`，重跑 `bash scripts/docs-check.sh` 应回 `5 pass, 1 warn, 0 fail`；修复提交后建议重跑 `make check` 全量或至少第 1 段。
- **本卡不代改**：任务卡写域为"只提交本文件"；该修正应派回原 owner 追加提交（G-09 / 失败回派原 owner）。

### 6.2 P1 · 发布链未闭环（11 个 404）

- 结构与 R18 相同：11/24 插件包 404（列表见 §5.4），kore `v0.1.15` / `v0.1.14` release 三端 404、tag 缺失、kore main 领先 origin **244**（R18 为 238）。
- **判定**：代码 / 构建 / 包资产可复现，但"已发布"不成立；本轮无发版动作，P1 顺延。

### 6.3 P2 · 20 条合成故障债（v1.1）

- `scripts/fault-synthetic-pending.txt` 数据行 **20**；`presets-check` WARN **20**。WARN 是**带期限债务登记**，不是放行；移出清单即转硬判据（ADR-0072 §1.3）。
- 本轮 firewall / monitor 两行理由已按真实注入事实更新（§4.5），但 timeout（firewall/monitor）与 firewall 四方法级矩阵、monitor 2 方法×四类矩阵仍为合成，行不能删。

### 6.4 P2 · G14 ssh-guard 真写宿主待授权

- `docs/PARITY-GAP.md` G14 行原文：`apply-hardening` / `rollback-hardening` 已交付并有隔离验收；真写宿主 `/etc/ssh` + reload **未执行**；状态「**受阻：等用户授权后跑一次，不自动执行**」。
- 本轮未执行任何宿主写操作、未改该台账行。

### 6.5 P2 · SDK `pkg/pluginapi/v0.5.0` 未打 tag

- 本地 `git tag -l 'pkg/pluginapi/v0.5.0'` = 0；`git ls-remote --tags origin` 同项 = 0；最新 SDK tag 为 `pkg/pluginapi/v0.4.0`。
- 是否补 tag 与干净目录消费验证由发版人裁决，本卡不代打。

### 6.6 P3 · 卫生与既有 WARN

- kore 52 个 untracked（24 个 `.agents/verify` 条目、26 个 `dist/` 归档、`data/`、`.agents/.agents/`）；kore-plugins 2 个 untracked（`.tmp-validate-out.txt`、`dist/`）——均为既有/他卡产物，本轮不改。
- 既有 WARN：docs 1（11 份文档行数越界）、case 1（2 个 URL owner 大写）、secret 5（正则模式片段）、usability 502 WARN + 195 unverified（与 R18 基线一致）。
- `make` 退出码语义：recipe 失败 → make 返回 2（recipe 自身为 1），报告已按两层口径记录。
- 404 / release 探测为 2026-12-01 11:59 前后时间点结论，不对未来发布状态作推断。

---

## 7. 分级汇总与 Round 18 闭环核对

| 级别 | 数量 | 条目 | 处置 |
| --- | ---: | --- | --- |
| P0 | 0 | — | — |
| P1 | 2 | ① docs-check 断链致 `make check` 不绿（本轮引入，§6.1）；② 发布链未闭环（11/24 404；kore `v0.1.15`/`v0.1.14` 三端 404；tag 止于 `v0.1.13`；244 条未推） | ① 派回 `[agent:monitor-real]` 改 1 处链接并重跑；② 需发版人执行，本轮不代推 |
| P2 | 3 | 20 条合成故障债；G14 真写宿主待授权；SDK v0.5.0 未打 tag | 只记录；本卡写域不含插件仓测试 / 发版 / 宿主写 |
| P3 | 4 | kore/kore-plugins untracked；既有 WARN 面；make 退出码口径；404 时间点 | 记录，不阻断 |

**Round 18 P2 闭环核对**：

- 「两仓 README / CONTRIBUTING 漂移 8 处」→ `9c46517` + `4056c73`，store-check `24 pass, 0 fail, 0 warn`，**闭环**。
- 「20 条合成故障债」→ 本轮只更新 firewall / monitor 两行理由，行数仍 20、合成用例仍在，**未闭环**（按设计顺延 v1.1）。
- 「G14 ssh-guard 真写宿主」→ 未授权、未执行，**未闭环**。
- 「SDK v0.5.0 未打 tag」→ 仍未打，**未闭环**。
- Round 18 P1（发布链）→ 仍 11 个 404，**未闭环**；新增本轮 P1（docs-check 断链），属回归而非顺延。

---

## 8. 诚实边界

1. **段级退出码**：`make check` 是单条 shell recipe，段内不输出独立 rc；本轮以「逐段 `[FAIL]`/`[OK]` 原文 + 整体 make 退出码 2」判定 20/21 通过、第 1 段失败；可单跑的 9 条门禁已在 §3 给出独立 rc，回归命令在 §4 给出独立 rc。
2. **默认 skip 不等于通过**：firewall 默认 5 SKIP、monitor 默认 3 SKIP 均明确记录；只有 `KORE_REAL_FAULT=1` 的真实运行计入"真跑"证据。
3. **评分邻近资产只读**：`tests/fault/**` 只运行、零改动；firewall / monitor 两仓 `git status --porcelain` 均为 0 行。未改 tests / evals / 门禁脚本 / 评分资产。
4. **未运行项**：`make cross-vet`（信息入口，不入第 17 段）、`make budget-check` / `make mem`（资源收口项，不在本卡 21 段口径）、`make release-dry-run`（零写入预演，不替代真实发布）、`make dist` 重打包（未触碰插件仓 dist 资产；本轮以「索引 sha == 账面 sha」的既有门禁结果为准，未复跑二次打包）均未跑，不据此下结论。
5. **对照而非采信**：四份报告只用于核对"声称 vs 实测"；逐项对上（firewall 默认 7/5、真跑 12/0；monitor 默认 8/3、真跑 11/0；pending 20 行仅两行变化；8 处文档引用；container/app-deploy 提交范围），**唯一不一致是本轮新增的 `monitor-real.md` 断链**——报告自身未声明"kore make check 通过"，但该报告已入库并直接导致聚合门禁失败。
6. **并发与工作树**：`make check` 起止 HEAD 未变，`git status --porcelain` 前后 sha256 相同；结束后复查 26 仓 tracked 改动均为 0；无 `.zero-intrusion-tmp.*` 残留；`git worktree list` 仅主工作树。
7. **本文件的提交**：仅新增本文件；提交会令 kore HEAD 前移 1，内容只含本文件（§9）。
8. **未做修复**：本卡只验收、不改任何被验对象；§6.1 的修复建议未执行，`make check` 失败结论保持现场。

---

## 9. 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round19-final-gate.md`（仅此一个） |
| 提交信息 | `[agent:final-gate-r19] docs(verify): round19 最终门禁独立验收（task-149）` |
| 暂存方式 | 精确路径 `git commit -m "…" -- .agents/verify/round19-final-gate.md`（未 `git add`、未 `git add .`） |
| 推送 | **未 push**（按任务卡） |
| 提交后复核 | `git show --stat` 仅含本文件；HEAD 前移 1；未 amend |
| 自引用限制 | 本文件无法写入自身提交 sha，sha 由任务回报给出 |

---

## §修复后复跑（task-151 / r19-reverify）

> 状态：**修复后 PASS（代码与门禁面）** · 归属：`[agent:r19-reverify]`（task-151）· 复跑时间：2026-12-01 12:20:21 – 12:26:01 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · 起止 HEAD 均为 `c8ba33dfa74eb8198d1cd8b063d8df214b743157`（前后未变）
> 本段为**追加**，原文（§0–§9，408 行）未改；§0/§7 的「NOT PASS」是修复前现场，**最终总评以本段为准：修复后 PASS（代码与门禁面）**。
> 规则：只认命令 + 退出码；独立复跑；未修改 tests / evals / 门禁脚本 / 评分资产；只提交本文件；不 push / 不 amend / 不 `git add .`。

### A. 修复前 → 修复后对账

| 项 | 修复前（原文 §2.1，HEAD `d9f4cf1`） | 修复后（本段，HEAD `c8ba33d`） |
| --- | --- | --- |
| docs-check | `4 pass, 1 warn, 1 fail`；exit 1；1752 条链接、1 条断链 | `5 pass, 1 warn, 0 fail`；exit 0；1752 条链接全部可达、0 断链 |
| 断链 | `.agents/verify/monitor-real.md → ../docs/DECISIONS/0072-fault-gate-b.md` | **0 条** |
| `make check` | 退出码 2、354s、20/21 段通过 | 退出码 **0**、340s、**21/21 段通过** |
| 全日志 `[FAIL]` | 2 行（断链明细 + 汇总结论） | **0 行** |

修复提交（`git show --stat` 原文）：

```text
2a18aa6a2bf14fa9fae7b390d0ed40f3760ec6fc [agent:monitor-link] fix(agents): monitor-real ADR-0072 链接补一层相对路径
 .agents/verify/monitor-real.md | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
```

独立核对（本段实跑）：

```text
$ git merge-base --is-ancestor 2a18aa6 HEAD; echo $?
0
$ git show --name-only --format='' 2a18aa6
.agents/verify/monitor-real.md
$ sed -n '5p' .agents/verify/monitor-real.md
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) ...
$ git show 2a18aa6^:.agents/verify/monitor-real.md | sed -n '5p'
> 依据: [ADR-0072](../docs/DECISIONS/0072-fault-gate-b.md) ...
```

判读：修复恰为 `monitor-real.md:5` 的 `../docs/` → `../../docs/`（1 文件 1 行），在本轮 HEAD 祖先链上；docs-check 的断链项随之清零。

### B. `make check` 复跑（21/21 段）

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gotmp-r19b && cd kore && GOCACHE=/tmp/gocache-r19b GOTMPDIR=/tmp/gotmp-r19b make check`（`/tmp/gocache-r19b`、`/tmp/gotmp-r19b` 事先均不存在 = 冷缓存） |
| 退出码 | **0**（末行 `[OK] 门禁全部通过`；recipe 无 `[FAIL]`） |
| 耗时 | **340s** 墙钟（12:20:21 – 12:26:01 +08）；日志首末时间戳差 **339.905s**，分段耗时合计 **339.7s** |
| 起始/结束 HEAD | `c8ba33dfa74eb8198d1cd8b063d8df214b743157` / 同左（未变） |
| 工作树前后 | tracked **0 / 0**、untracked **52 / 52**，`git status --porcelain` sha256 前后均 `3a828d87c5af411a298634f0a2f55315be65f9b0e97017df8cc3634e275c6afc` |
| 汇总计数 | `[FAIL]` **0** 行；`[WARN]` **533** 行（全部 WARN 级 / 既有债务登记，不阻断） |
| 工具链 | Go `go1.26.8 linux/amd64`；内核 `7.0.0-44-generic`；24 vCPU |

逐段摘要（关键输出为日志原文摘要；耗时为该段起点到下一段起点的墙钟差，末段取日志末行）：

| # | 段 | 关键输出 | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `docs-check: 5 pass, 1 warn, 0 fail`；`检查 1752 条相对链接，全部可达（0 条豁免 SKIP）`；唯一 WARN 为 11 份文档行数越界（WARN 级） | 12.2s | **通过（1 WARN）** |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方依赖 `2/3`（bbolt / yaml.v3） | <0.1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）`；`[OK] 薄壳边界通过` | 0.3s | 通过 |
| 4 | repo-check | `repo-check: 5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 0.2s | 通过 |
| 5 | canonical-check | `canonical-check: 15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0.1s | 通过 |
| 6 | log-check（WARN 级） | `log-check: 8 pass, 0 warn` | <0.1s | 通过 |
| 7 | wt-check（WARN 级） | `wt-check: 4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | <0.1s | 通过 |
| 8 | oss-check | `oss-check: 8 pass, 0 warn, 0 fail` | 1.6s | 通过 |
| 9 | case-check | `case-check: 27 pass, 1 warn, 0 fail`；1 WARN = 2 个文档 URL owner 段含大写（既有） | 48.3s | 通过（1 WARN） |
| 10 | frontend 首屏（阻断） | 首屏 gzip **84974 B / 307200 B**（余量 222226）；无 ≥5% 漂移；i18n 增量 2941 / 3072 B | 0.1s | 通过 |
| 11 | 零侵入（ADR-0023） | `zero-intrusion-check: 17 pass, 2 info, 0 fail`（隔离根 `.zero-intrusion-tmp.p1ay6l`） | 10.4s | 通过 |
| 12 | secret-check（G-30） | `secret-check: 0 FAIL / 49 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` | <0.1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3.5s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`store-check: 24 pass, 0 fail, 0 warn`**；`DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`；**0 条 `DOC_VERSION_DRIFT`、0 条 `DIST_SHA_DIFF`** | 0.5s | **通过（0 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`presets-check: 8 pass, 20 warn, 0 fail`**；`depth_level 不一致 0 条`；`production 23 条 · 判据①②硬判据通过 23 条（合成登记 WARN 20 条）`；判据② 实跑 **PASS 23 / 不通过 0（33.4s）**；判据① 实跑 **PASS 23 / 不通过 0（34.3s）** | 67.8s | **通过（20 WARN）** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <0.1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标全仓编译 + kored 五产物全过：`linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64`；`[OK] 全仓交叉编译五目标全通过（exit 0，耗时 17308ms）` | 17.3s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → SKIP；`race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓` | 84.6s | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，81s，零 DATA RACE）` | 81.8s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `usability-check: 0 pass, 502 warn, 0 fail, 195 unverified`（既有基线） | 9.1s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）`；随后 `[OK] 门禁全部通过` | 1.9s | 通过 |

**汇总**：21/21 段执行完毕，**21/21 段通过、0 段失败**；`[FAIL]` 0 行；末行 `[OK] 门禁全部通过`；`make` 退出码 **0**；分段合计 **339.7s** = 墙钟 340s（日志首末差 339.905s）。

### C. 重点三段展开（本轮期望值逐项核对）

| 期望 | 实测原文 | 判定 |
| --- | --- | --- |
| 第 1 段 docs **断链 0** | `检查 1752 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）`；`docs-check: 5 pass, 1 warn, 0 fail` | **达成** |
| 第 14 段 store **0 warn** | `store-check: 24 pass, 0 fail, 0 warn`；DIST `243 一致 / 0 缺件 / 27 未收录` | **达成** |
| 第 15 段 presets **8/20/0** | `presets-check: 8 pass, 20 warn, 0 fail`；WARN 20 = `fault-synthetic-pending.txt` 数据行 20；depth 不一致 0 | **达成** |

docs-check 独立复核：修复后全文仅剩 1 条 WARN（11 份文档行数越界，WARN 级不阻断），断链项为 **0**；修前 §2.1 记录的 `monitor-real.md → ../docs/...` 已不可复现。

### D. 独立门禁（逐条独立进程取 rc）

| # | 门禁 | 命令 | rc | 耗时 | 关键输出 |
| ---: | --- | --- | ---: | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | 11.702s | `docs-check: 5 pass, 1 warn, 0 fail`；`结果: 门禁通过（1 WARN 不阻断）` |
| 2 | store-check | `bash scripts/store-check.sh` | **0** | 0.507s | `store-check: 24 pass, 0 fail, 0 warn` |
| 3 | copy-consistency-check | `bash scripts/copy-consistency-check.sh` | **0** | 0.072s | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |

三条独立门禁均 `rc=0`，与 `make check` 第 1 / 5 / 14 段结论一致；非复用段内结论。

### E. 结论与诚实边界

- **最终总评：修复后 PASS（代码与门禁面）。** 修复提交 `2a18aa6` 把 `monitor-real.md:5` 的相对链接补一层，docs-check 由 exit 1 → exit 0，`make check` 由退出码 2 → 0，21/21 段全绿、`[FAIL]` 0 行；docs 断链 0、store 0 warn、presets 8/20/0 三项期望全部达成。
- **本段只证明「代码与门禁面」通过，不改变原文未闭环项**：§5.4 / §6.2 发布链（11/24 索引包 404、kore `v0.1.15`/`v0.1.14` release 三端 404、tag 止于 `v0.1.13`、main 领先 origin 244）、§6.3 20 条合成故障债、§6.4 G14 ssh-guard 真写待授权、§6.5 SDK `pkg/pluginapi/v0.5.0` 未打 tag 均维持原判——PASS 不等于发布闭环。
- 本轮**未复跑**：插件仓 firewall / monitor 的 fault 回归（原文 §4.3 / §4.4 结论保持，不以本轮结论覆盖）、`make cross-vet` / `budget-check` / `mem` / `release-dry-run` / 重新 `dist`；未据此下新结论。
- 本轮**未修改** tests / evals / 门禁脚本 / 评分资产；仅追加本文件（写域仅本文件）。
- 报告自引用限制：本段所在提交的 sha 由任务回报给出，不写回本文件。

### F. 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round19-final-gate.md`（仅此一个，追加段） |
| 提交信息 | `[agent:r19-reverify] docs(verify): round19 修复后复跑 make check 21/21 + 三独立门禁 rc=0` |
| 暂存方式 | 精确路径 `git commit -m "…" -- .agents/verify/round19-final-gate.md`（未 `git add`、未 `git add .`、未 amend） |
| 推送 | **未 push**（按任务卡） |
| 原文完整性 | 追加前 408 行逐字节保留，`head -408` 与 `git show HEAD:` 同 sha256 |
