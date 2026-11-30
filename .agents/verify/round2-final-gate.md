> 状态: done · 归属: verifier（`final-gate-r2`，独立于 round2 实现者） · 更新: 2026-11-30 · 里程碑: R2

# round2-final-gate · task-29 独立终验

- 任务卡：task-29（独立 verifier；不与 round2 任何 implementer / 前序 verifier 同人，G-09 成立）
- 验证窗口：2026-11-30 19:05–20:00 +08:00；全量 `make check` 终轮 19:52:20–19:59:20，**起止 HEAD 相同**
- 终验快照：`kore` `1e003a55c0cca7ba0a094489c14973b8a8302375`（branch `main`）；`kore-plugins` `6430111b0757fb2141d435a1a0f560477177fc6d`（`main`）；`kore-plugin-waf` `50f1fc3b904f146ec94f39e66868c6129d236c5e`（`develop`）
- 口径：只认命令 + 退出码 + 关键输出；WARN 不冒充 FAIL；exit 1 的 grep 先判语义（无匹配 = 期望）再定性；失败区分真失败 / 环境 / 在途并发
- 输入：`AGENTS.md` 读前必知段（事实上的 §0）+ §2 硬门禁；7 份 round2 报告；lead 19:17 / 19:35 / 19:59 三次并发变更通知

## 0. 结论先行

**总评：PASS（round2 交付面）；发布面仍受 2 项 P1 gated（内核 0.1.14 未切 tag、索引 `requires_kore` 未同步）。**

| 维度 | 结果 |
| --- | --- |
| 六类门禁（docs / secret / canonical / copy + self-test / presets / store） | **7/7 命令 exit 0**（19:50:57 末次运行，HEAD `1e003a5` / 索引 `6430111` / waf `50f1fc3`） |
| `make check` 21 段 | **21/21 段无 FAIL，最终 exit 0**（19:52:20–19:59:20，起止 HEAD 均 `1e003a5`，420s） |
| 跨仓对账 | 三仓 HEAD 可对账；`kore` 非 untracked 为空；`8920c9d..HEAD` 共 **23 条**（round2 原始 13 + 收尾 10），可逐条列出 |
| 反证抽查 | **4/4 成立**（copy self-test 15/15；ADR-0067 fail-closed 6/6；WAF 类目相关 9/9；当前文档旧口径零命中） |
| P0 / P1 / P2 | **0 / 2 / 5** |
| 真实 nginx E2E | **已由并发任务 `92b6db1` 闭环**（报告 313 行，P0/P1=0；本终验未独立复跑，只做报告与残留抽查） |
| G02 | **部分闭环**（waf-index `1e003a5` 回写：CC 后端 + E2E 已交付；CC 前端面板 / UA / 目录扫描 / 防盗链仍缺） |
| 唯一门禁外红点 | `kore-plugins/index/plugins.json` 的 waf `requires_kore` 仍为 `>=0.1.0 <0.2.0`，与 waf 仓 `>=0.1.14 <0.2.0` 不一致（见 §7 P1-2 / §9） |

一句话：**round2 的代码、门禁、文档、WAF L7 后端与真实 nginx E2E 均可收；waf 0.7.2 也已进索引并通过全部 21 段门禁。剩余两个发布阻塞点是「内核 0.1.14 未切 tag/release」和「索引兼容区间仍是旧下界」，后者不在任何 `make check` 判据覆盖内，必须人工修。**

## 1. 环境、口径与并发时间线

```bash
mkdir -p /tmp/gocache-r2final /tmp/gotmp-r2final
export GOCACHE=/tmp/gocache-r2final GOTMPDIR=/tmp/gotmp-r2final
```

- **GOMODCACHE 未改**：`~/go/pkg/mod` 属主 `pt:pt`、可写，全程无模块下载失败；不需要 `/tmp/gomod-r2final` 兜底。
- 全量 `make check` 三次：① 首轮冷缓存 19:08:11–19:15:57（466s）；② 19:26:44–19:33:43（419s，窗口内 HEAD 移动）；③ **终轮 19:52:20–19:59:20（420s，起止 HEAD 均 `1e003a5`，稳定快照）**。三次均 `exit 0`；文档热缓存基线约 163s，差异来自本机缓存与 24 仓 `-race`，**不是失败**。
- **收尾时间线**（同工作区多 agent 并发；只记录，不并入门禁结论）：

| 时间 | 事件 |
| --- | --- |
| 19:05–19:18 | 第一轮：`kore` `b8d3838`、`waf` `e9cefa1`、`plugins` `b65ea71`；六类门禁 + `make check` 首轮全绿 |
| 19:19–19:39 | `integ-sdk` `50b5ae2`；`release-prep` `cdf41b4`（kore 0.1.14）；`repo-audit` `be2416c`；`verifier-waf-p0` `4bb170a`；`install-smoke` `1cf6a94`；`waf-l7-e2e` `92b6db1`；`waf-072` `1c68ec4` + waf `70a4ef7`（0.7.2）；`compat-r3` `5d40877`；`depth-doc` `cf82dec` + 5 仓等级文档修正 |
| 19:46:27 | `waf-index` `6430111`：索引收录 waf 0.7.2、`versions.lock` 追加、presets 对齐、重签、market 重派生 |
| 19:48 | `waf-index` `1e003a5`：G02 部分闭环 + 对标 / 目录 / 验收报告回写（kore） |
| 19:49 | waf `50f1fc3`：深度等级改 production、tag 示例对齐 0.7.2 |
| 19:52:20–19:59:20 | **全量 `make check` 终轮**，起止 HEAD 均 `1e003a5`，exit 0 |
| 19:59 | lead 确认收尾全部落地；本报告按该快照收口 |

- 代码面：最后一次业务代码提交是 `c8d6df2` / `09f8f2c` / `ec1dbac`，最后一次版本元数据是 `cdf41b4`（0.1.14）；19:19 之后全部为 docs-only 报告与版本 / 索引收尾。
- 5 仓等级文档修正（并发，lead 通知并核对 HEAD）：`container 1bde146`、`db-postgres 666ae6b`、`echo dcf12f2`、`runtime-node a526b7b`、`ssh-guard 62642f4`。

## 2. 六类门禁（末次运行）

运行时间 19:50:57，HEAD `1e003a5` / 索引 `6430111` / waf `50f1fc3`：

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；138 份文档 + 1561 条链接全可达；1 WARN = 存量 11 份 `docs/*.md` 行数越界 |
| 2 | `bash scripts/secret-check.sh` | **0** | `secret-check: 0 FAIL / 48 处匹配（占位写法 / grep 正则模式均合规，5 WARN）`；5 WARN 均为「键名 + grep 正则片段」，非凭据 |
| 3 | `bash scripts/canonical-check.sh` | **0** | `canonical-check: 15 pass, 0 warn, 0 fail`；规则 6 `[OK] 三处文案口径一致（copy-consistency-check exit 0）` |
| 4 | `bash scripts/copy-consistency-check.sh` | **0** | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail`；18 份目标全扫描 |
| 5 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 15/15 OK：`clean=0`、`excluded-history=0`、`missing-target=0`；11 个 drift 用例全 `exit=1`；`parse-fail=1` |
| 6 | `bash scripts/presets-check.sh` | **0** | `presets-check: 8 pass, 0 warn, 0 fail`；索引 24 插件 / 8 预设；`depth_level` 不一致 0；production 判据①② 23/23；8 个预设常驻均 ≤8 MiB、包体积均 ≤39.66 MiB |
| 7 | `bash scripts/store-check.sh` | **0** | `store-check: 24 pass, 0 fail, 0 warn`；`DIST 检查: 234 一致 / 0 缺件跳过 / 25 索引未收录跳过`（waf 0.7.2 已进索引；0.7.0 / 0.7.1 旧包仍为未收录） |

> 波动说明：19:07 首轮 `store-check` 为 `24 pass / 0 fail / 29 warn`（插件 README 版本漂移）；19:25 `repo-audit` 批量修正 22 仓后降为 1 WARN；19:35 waf 0.7.2 同步 README 后降为 **0 WARN**。这是并发修复，不是门禁口径变化。

## 3. `make check` 21/21 段（终轮，稳定快照）

命令：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/tmp/gocache-r2final GOTMPDIR=/tmp/gotmp-r2final
make check; echo "MAKE_CHECK_EXIT=$?"
```

最终输出：`[OK] 门禁全部通过`，**`MAKE_CHECK_EXIT=0`**；21/21 段均出现，`[FAIL]` 计数 **0**；WARN 行 523（其中 usability 502），均为脚本设计内的不阻断级。

| # | 段 | 结果 | 关键证据 |
| --- | --- | --- | --- |
| 1 | docs-check | PASS | 5 pass / 1 warn / 0 fail |
| 2 | 依赖白名单 + 兼容基线（文本层） | PASS | 兼容基线 `[OK]`；第三方依赖 **2/3**（bbolt / yaml.v3）；同仓 module `pkg/pluginapi` `replace => ./`；`dep-check: 2 pass, 0 fail` |
| 3 | 薄壳边界 | PASS | `thin-shell-check: 4 pass, 0 fail`（209 个 .go）；业务域词 / 动作词 0 命中 |
| 4 | repo-check | PASS | `repo-check: 5 pass, 0 fail`（无插件代码 / import / 索引 / submodule） |
| 5 | canonical-check | PASS | `canonical-check: 15 pass, 0 warn, 0 fail`；内嵌 copy `23 pass` |
| 6 | log-check | PASS（WARN 级） | `8 pass, 0 warn`；DECISIONS 126 条 / DISPATCH 98 条 |
| 7 | wt-check | PASS（WARN 级） | `4 pass, 0 warn`；仅 1 个主工作树；无 `wt-*` / `tmp-*` 分支 |
| 8 | oss-check | PASS | `8 pass, 0 warn, 0 fail` |
| 9 | case-check | PASS（1 WARN） | `27 pass, 1 warn, 0 fail`；2 个文档 URL owner 大写（WARN） |
| 10 | frontend 首屏 | PASS（体积 WARN） | 66 文件；首屏 **91,092 B ≤ 307,200 B**；dist 无 map/.vite/全量字体；WARN：91,092 > 基线+5%（87,341）/绝对线 90,000 |
| 11 | 零侵入 | PASS | `17 pass, 2 info, 0 fail`（隔离安装根，无宿主写入） |
| 12 | secret-check | PASS | `0 FAIL / 48 匹配 / 5 WARN` |
| 13 | 插件仓开源资产 | PASS | `汇总: 25 pass / 0 warn / 0 fail` |
| 14 | store-check | PASS（WARN 级） | `24 pass, 0 fail, 0 warn`；DIST 234 一致 / 25 索引未收录跳过 |
| 15 | presets-check | PASS | `8 pass, 0 warn, 0 fail`；判据① 23 仓真跑 PASS |
| 16 | 公钥单一真源 + market | PASS | 两端公钥同为 `3e461a07…f1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` |
| 17 | 交叉编译（G-16） | PASS | 五目标全仓 `go build ./...` + 5 产物；热缓存 `耗时 1954ms` |
| 18 | race 门禁（跨仓 boundary） | PASS | 本仓无 boundary → `[SKIP]`；**24 仓 `-race` 真跑全通过** |
| 19 | 全仓 `-race` | PASS | `17 个包，74s，零 DATA RACE` |
| 20 | usability-check | PASS（WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`；均为 `usability-pending.txt` 存量豁免 |
| 21 | 嵌套 module `pkg/pluginapi` 全量 `-race` | PASS | `2 个包，2s，零 DATA RACE` |

判读：第 6/7/9/10/14/20 段的 WARN 是脚本设计内的不阻断级；第 18 段对本仓恒 `[SKIP]` 属预期（本仓无 `tests/boundary`），由第 19/21 段补位。终轮起止 HEAD 相同，未再出现「门禁跑一半 HEAD 变了」的问题。

## 4. 跨仓对账与 round2 提交清单

### 4.1 三仓快照（19:59，终验快照）

| 仓库 | branch | HEAD（full） | 非 untracked | untracked | 判定 |
| --- | --- | --- | --- | --- | --- |
| `kore` | `main` | `1e003a55c0cca7ba0a094489c14973b8a8302375` | **0** | 43（历史报告 / dist / data 等） | 非 untracked 为空；`8920c9d..HEAD` 共 23 条 |
| `kore-plugins` | `main` | `6430111b0757fb2141d435a1a0f560477177fc6d` | **0** | 2（`.tmp-validate-out.txt`、`dist/`） | waf 0.7.2 已收录；索引签名 / market / presets 同提交 |
| `kore-plugin-waf` | `develop` | `50f1fc3b904f146ec94f39e66868c6129d236c5e` | **0** | 0 | 任务卡初始 `e9cefa1` → `e5623cc`（0.7.1）→ `70a4ef7`（0.7.2）→ `50f1fc3`（文档），工作树干净 |

### 4.2 `git log --oneline 8920c9d..HEAD`（23 条）

**A. round2 原始提交 13 条**（18:21–19:03；task-29 要核的 round2 清单）：

| # | sha | 时间 | 提交 | 文件变更 |
| --- | --- | --- | --- | --- |
| 1 | `b8d3838` | 19:03 | `[agent:waf-l7-plugin] docs(verify): 补记 l7.* 能力查找的 fullMethodName 归一` | 1 file, +1/−1 |
| 2 | `0e17e31` | 19:03 | `[agent:waf-l7-plugin] docs(verify): WAF L7 插件后端 P0 验收报告` | 1 file, +163 |
| 3 | `e004c6d` | 18:54 | `[agent:round2-docs] docs(round2): G08 收尾（门禁已取证 + §2 计数重算）` | 2 files, +18/−4 |
| 4 | `3666753` | 18:51 | `[agent:round2-docs] docs(verify): round2 文档口径同步验收报告` | 1 file, +157 |
| 5 | `6776436` | 18:49 | `[agent:round2-docs] docs(round2): G06/G08 文档口径同步（10/10 矩阵 + 24 插件仓 + 门禁扩面）` | 15 files, +195/−52 |
| 6 | `f0f278e` | 18:41 | `[agent:verifier-r2-security] docs(verify): WAF 协议层与 scenario 摘要独立复验（task-24）` | 1 file, +296 |
| 7 | `a4bd8c2` | 18:37 | `[agent:verifier-r2-gates] docs(verify): G-09 独立验收（G08 文案门禁反证 + G06 R2 矩阵证据）` | 1 file, +259 |
| 8 | `d1da4cf` | 18:31 | `[agent:waf-l7-proto] docs(verify): waf-l7-proto 验收报告` | 1 file, +136 |
| 9 | `aa4722f` | 18:28 | `[agent:compat-matrix-r2] docs(verify): G06 矩阵 R2 六发行版与 arm64` | 1 file, +437 |
| 10 | `09f8f2c` | 18:27 | `[agent:scenario-sha] fix(kored): --scenario 包摘要 fail-closed（ADR-0067）` | 11 files, +701/−49 |
| 11 | `c8d6df2` | 18:26 | `[agent:waf-l7-proto] feat(pluginapi): nginx.waf.conf.d 类目 + nginx.waf.v1 内容策略（ADR-0062）` | 5 files, +959 |
| 12 | `caf6a9c` | 18:23 | `[agent:g08-copy] docs(verify): G08 三处文案口径门禁验收报告` | 1 file, +129 |
| 13 | `ec1dbac` | 18:21 | `[agent:g08-copy] feat(gates): G08 三处文案口径一致性门禁` | 3 files, +599/−2 |

**B. 收尾新增 10 条**（19:19–19:48；并发收尾，进入同一 HEAD，必须对账）：

| # | sha | 时间 | 提交 | 文件变更 |
| --- | --- | --- | --- | --- |
| 14 | `50b5ae2` | 19:19 | `[agent:integ-sdk] docs(verify): 补 integrity pluginapi v0.4.0 升级验收` | 1 file, +114 |
| 15 | `cdf41b4` | 19:23 | `[agent:release-prep] chore(release): 内核 0.1.14 版本元数据与变更记录` | 3 files, +45/−2 |
| 16 | `be2416c` | 19:25 | `[agent:repo-audit] docs(verify): 24 仓体检报告 repo-audit-r2` | 1 file, +160 |
| 17 | `4bb170a` | 19:26 | `[agent:verifier-waf-p0] docs(verify): WAF L7 插件后端 P0 独立验收（task-28 / G-09）` | 1 file, +211 |
| 18 | `1cf6a94` | 19:28 | `[agent:install-smoke] docs(verify): 24 仓安装/注册/启停/卸载冒烟矩阵` | 1 file, +140 |
| 19 | `92b6db1` | 19:30 | `[agent:waf-l7-e2e] docs(verify): WAF L7 CC 真实 nginx E2E（task-34）` | 1 file, +313 |
| 20 | `1c68ec4` | 19:34 | `[agent:waf-072] docs(release): 内核版本基线 0.1.14 + waf 0.7.2 验收记录` | 3 files, +127/−2 |
| 21 | `5d40877` | 19:36 | `[agent:compat-matrix-r3] docs(verify): G06 矩阵 0.1.14 全量重跑（10 发行版 + arm64 仿真）` | 1 file, +541 |
| 22 | `cf82dec` | 19:39 | `[agent:depth-doc] docs(verify): 落盘 depth 等级文案修正 r2 验收报告` | 1 file |
| 23 | `1e003a5` | 19:48 | `[agent:waf-index] docs(parity): G02 部分闭环 + waf 0.7.2 文档回写与验收报告` | 4 files, +112/−5 |

> 13 + 10 = 23，与 `git log --oneline 8920c9d..HEAD | wc -l` 一致。另：5 仓等级文档修正提交在各自插件仓（`container` / `db-postgres` / `echo` / `runtime-node` / `ssh-guard`），不在 `kore` log 内。

### 4.3 waf 仓版本链与 E2E

- `kore-plugin-waf`：`e9cefa1`（L7 后端 P0）→ `e5623cc`（0.7.1，`>=0.1.14 <0.5.0`）→ `70a4ef7`（0.7.2，上界收回 `<0.2.0`）→ `50f1fc3`（文档：深度等级改 production、tag 示例）。
- `dist/waf-0.7.2.tar.gz`：sha256 `1a65e5801a705238e3673067a50e161c1808284599c4b510b055eb34dec82543`，2,965,518 B；索引 `6430111` 已收录同 sha。
- 真实 nginx E2E：`92b6db1`（`.agents/verify/waf-l7-e2e.md`，313 行）绑定 kored `50b5ae2` + waf 0.7.0；容器 `debian:12` / `nginx 1.22.1`；串行 2×200+8×503、并发 10×503；`l7.disable` 后片段消失、排空后 10/10 200；负例 A/B 无残留；P0/P1=0、P2=3；容器已删。
- 本终验只抽查 E2E 报告与残留（`docker ps -a` 无 `kore-waf-l7-e2e`；宿主 8787 仍在监听；宿主无 nginx），**未独立复跑该 E2E**。

## 5. 反证抽查（4 项 + E2E 残留）

### 5.1 `copy-consistency-check --self-test`（15/15）

```bash
bash scripts/copy-consistency-check.sh --self-test; echo "EXIT=$?"
```

- 退出码 **0**；`clean` / `excluded-history` / `missing-target` 均 exit 0（后两者证明历史文档排除、目标缺失只 SKIP）。
- 11 个 drift 用例全 exit 1：`drift-prod` / `drift-basic` / `drift-repo-range` / `drift-domains-legacy` / `drift-product` / `drift-presets` / `drift-store` / `drift-agents-repos` / `drift-detail-lang` / `drift-resource-model` / `drift-settings-product`。
- `parse-fail` exit 1，证明真源删除即 fail-closed，不会用硬编码兜底继续扫。

### 5.2 ADR-0067 fail-closed 定向单测

```bash
go test -count=1 -run 'TestScenarioDigest' -v ./cmd/kored/
```

- 退出码 **0**；6 个函数全 PASS：`FromIndexTakesPriority` / `FromSidecar` / `MissingFailsClosed` / `MismatchRejected` / `PartialFailureSummary` / `DefaultIndexFromConfig`。
- 断言不是「只编译」：`install_scenario_test.go:506-536` 对缺摘要用例断言 exitConfig、错误文案含「缺少摘要 / 不接受无摘要安装 / 不会跳过校验」、stdout **无 `installed`**、汇总「成功 0 项，失败 1 项」、`state` 目录未被创建；空摘要 / 大写摘要两个子例同样拒绝。
- 代码路径：`cmd/kored/install_scenario.go:532-567` 三档解析，索引命中但非法 → 立即错误且不回退 sidecar；sidecar 空/大写 → 立即错误；两者皆无 → 返回可操作 fail-closed 错误。与 ADR-0067 accepted 口径一致。

### 5.3 WAF 类目注册单测

```bash
cd pkg/pluginapi
GOWORK=off go test -count=1 -run 'NginxWAF' -v .
```

- 退出码 **0**；9 个测试全 PASS：`TestNginxWAFClassRegistration`（含 7 个非法文件名子例）、`TestNginxWAFADR84Positive`、`RejectMatrix`、`AcceptMatrix`、`ReferenceBeforeDefinition`、`DeniedDirectivesEachRejected`、`DeniedDirectiveFamiliesRejected`、`ContentPolicyDispatch`、`FuzzValidateNginxWAFFragment`。
- 类目字段（`pkg/pluginapi/filewrite.go:107-116`）：`Dir=/etc/nginx/conf.d/`、`Suffix=.conf`、`Mode=0644`、`Owner=root:root`、`PluginNamePrefix=true`、`ContentPolicy=nginx.waf.v1`、`MaxBytes=32768`，与 ADR-0062 §3.1 逐项一致。
- 注意：仓库内测试名为 `TestNginxWAF*`；`round2-security-verification.md` 的 `TestWAFClassFieldsMatchADR` / `TestWAFClassPolicyStrongBinding` 来自其 `/tmp` 对抗模块（该报告 §3.3/§7.1 已注明），**不是本仓测试名**。

### 5.4 当前文档旧口径零命中（历史文档排除）

```bash
grep -rnP --include='*.md' '(?<![0-9])4/10|(?<![0-9])18[–-]22(?![0-9])|18 à 22' \
  README.md AGENTS.md docs/ \
  | grep -vE 'docs/(MILESTONE-|PLAN\.md|DECISIONS/)'
```

- 过滤历史文档后**零命中**（脚本回退打印 `NO_HITS_OUTSIDE_HISTORY`）；grep 无匹配 exit 1 是**期望结果**，不是失败。
- 全量命中仅 2 处，均在门禁显式排除的历史文件：`docs/MILESTONE-M0.md:19`（时点快照「总数 18–22」）、`docs/DECISIONS/0013-extreme-resource-frugality.md:8`（ADR 历史「18–22 个插件」）。
- 当前口径核对：`docs/COMPATIBILITY.md:95` 写「已取证（10/10 行）」+ 逐行绑定两个 amd64 sha + arm64 QEMU 非真机；`docs/PARITY-GAP.md:81` 写「容器冒烟已取证 10/10 行 + arm64 仿真 PASS（非真机）」；`AGENTS.md:4`、`docs/DETAIL.md:5`、`docs/RESOURCE-MODEL.md:92` 均为「24 个插件仓库 / 24 个插件」。
- 方法说明：首轮裸 `18[–-]22` 会把 `218-226` 这类行号区间误判为命中；改用数字边界断言后零假阳性。

### 5.5 真实 nginx E2E 残留抽查（非独立复跑）

- `92b6db1` 报告已入库（313 行），绑定 kored `50b5ae2` + waf 0.7.0（sha `24b270f…`）；正向 `l7.enable(rate=2,burst=1,status=503)` 串行 2×200+8×503、并发 10×503，`nginx -T` 含 marker；`l7.disable` 后片段消失、排空后 10/10 200；负例 A/B 均无残留且如实报告；P0/P1=0、P2=3。
- 残留抽查：`docker ps -a` 无 `kore-waf-l7-e2e`；宿主 8787 仍在监听；宿主无 nginx（E2E 只在容器内跑，与报告一致）。
- 限制：这是**对报告的抽查**，不是本终验独立重跑；报告中「单容器 / 非真机 / 无 systemd / 单一 IP / 单一参数档」的边界原样保留。

## 6. 未闭环项（任务卡第 5 项，逐项核到终验快照）

| # | 未闭环项 | 状态 | 当前证据 | 影响 / 下一步 |
| --- | --- | --- | --- | --- |
| 1 | waf `requires_kore` 下界 / 内核 tag | **部分闭环（P1）** | waf 0.7.2 仓内 `requires_kore` = `>=0.1.14 <0.2.0`（`70a4ef7`）；kore `VERSION` / `cmd/kored/main.go` = `0.1.14`（`cdf41b4`）；但 `git describe --tags --long` = `v0.1.13-59-g1e003a5`，`git tag --contains c8d6df2` = **0** 条 | 仓内区间已修；缺的是 0.1.14 切 tag + release。已发布内核 ≤v0.1.13 仍不认 `nginx.waf.conf.d`，安装 fail-closed。tag/release 后复跑安装负例 |
| 2 | 索引收录 waf 0.7.2 / 兼容区间 | **收录已闭环；兼容区间仍 OPEN（P1）** | `6430111` 已收录 0.7.2 / sha `1a65e580…` / 2,965,518 B，`versions.lock` 追加 0.7.2，presets 对齐 0.7.2，market 重派生；**但索引条目 `requires_kore` 仍 `>=0.1.0 <0.2.0`，与 waf 仓 `>=0.1.14 <0.2.0` 不一致** | 索引兼容过滤（`docs/DATA-MODEL.md:172`「索引仓库用同一 requires_kore 做兼容过滤」）会把 0.7.2 对 0.1.0–0.1.13 显示为兼容，实际安装会被插件清单拒绝。需把索引条目改为 `>=0.1.14 <0.2.0` + 重签 + 重派生 market，再复跑 presets/store/market |
| 3 | 真实 nginx E2E | **CLOSED（并发闭环，未复跑）** | `92b6db1` 报告 313 行，P0/P1=0、P2=3；容器已删；宿主 8787 在监听；报告绑定 `50b5ae2` + waf 0.7.0 | 本终验不再把它列为 open；若要提升为发布证据，需在 0.1.14 + waf 0.7.2 产物上补一次同拓扑复跑 |
| 4 | 前端未做 | **OPEN（P2）** | `grep -c 'l7' kore/web/waf.js` = **0**；`kore-plugin-waf/web/` 目录不存在；waf 已注册 `waf.l7.status` / `enable` / `disable`，但主壳无视图 / 按钮 | 用户无法从 UI 启用 / 关闭 L7 CC；后续前端检查点需按 G-28 交 PC + 手机截图 |
| 5 | PARITY-GAP G02 仍为 L7 未闭环 | **部分闭环（P2，已回写）** | `1e003a5` 已回写：`docs/PARITY-GAP.md:39` 改为 waf 0.7.2 / L7 CC 已交付；`:77` G02 标「部分闭环（2026-11-30）」，剩余 = CC 前端面板、UA / 目录扫描 / 防盗链、多 IP / TLS / 生产负载 | 回写口径与真实状态一致（L7 后端 + E2E 已交，前端 / UA 等未做）；不能据此写「完整 WAF 已交付」 |

## 7. P0 / P1 / P2

### P0（0）

无。未发现可绕过内容门、可导致 fail-open、可让未校验包落位、或本轮门禁造假通过的路径。

### P1（2）

| 编号 | 问题 | 证据（原文 / 归属） | 建议 |
| --- | --- | --- | --- |
| P1-1 | 内核 0.1.14 未切 tag / 未发布，waf 0.7.2 仍不可被已发布内核安装 | `kore/Makefile:29` / `cmd/kored/main.go:17` = `0.1.14`；`git describe --tags --long` = `v0.1.13-59-g1e003a5`；`git tag --contains c8d6df2` = 0。归属：release 流程（`cdf41b4` 只做版本元数据，tag/release 未做） | 切 0.1.14 tag + release；用发布产物复跑安装（含旧内核拒绝负例）；本轮不据此判 round2 FAIL |
| P1-2 | 索引 `requires_kore` 未同步，兼容过滤会误报 0.7.2 可用于 0.1.0–0.1.13 | `kore-plugins/index/plugins.json` waf 条目：`"version": "0.7.2"` / `"requires_kore": ">=0.1.0 <0.2.0"`；waf 仓 `info.json`：`">=0.1.14 <0.2.0"`。提交 `6430111`（`[agent:waf-index]`）；`docs/DATA-MODEL.md:172` 明确索引用同一 `requires_kore` 做兼容过滤 | 改索引条目为 `>=0.1.14 <0.2.0` → 重签 `index/plugins.json.sig` → 重派生 `market/plugins.js` → 复跑 `presets-check` / `store-check` / `make market-check` / `pubkey-sync-check` |

### P2（5）

| 编号 | 问题 | 证据 | 影响 / 建议 |
| --- | --- | --- | --- |
| P2-1 | L7 前端未做 | 见 §6.4；`kore/web/waf.js` 无 `l7`、插件仓无 `web/` | 后端方法已具名，UI 属后续检查点；补 UI 时按 G-28 交双端截图 |
| P2-2 | G02 仍为部分闭环（CC 前端 / UA / 目录扫描 / 防盗链未做） | `docs/PARITY-GAP.md:39/77`（`1e003a5` 回写） | 文档口径已准确；完整 WAF 能力不能对用户承诺，需另卡补前端与 UA/目录扫描/防盗链 |
| P2-3 | 前端首屏体积 WARN：91,092 B > 绝对线 90,000 / 基线+5% 87,341 | `make check` 第 10 段；硬预算 307,200 B 仍达标 | 若增长属已评审的首屏必需功能，更新 `BASE_FILES` 快照并写来源；否则拆回懒加载视图 |
| P2-4 | 既有告警：docs 11 份超长、case 2 个 URL owner 大写、secret 5 个 grep 正则片段、usability 502 warn | 各自门禁输出；均为存量、WARN 级、不阻断 | 里程碑收口时清理；不属 round2 引入 |
| P2-5 | 工作区未跟踪物：`kore` 43 项、`kore-plugins` 2 项 | `git status --porcelain`；非 untracked 均为 0 | 不影响本轮提交；收口前确认无应在册产物遗漏（`kore-plugins/dist/`、`.tmp-validate-out.txt`） |

## 8. 诚实边界（未验证 / 不可外推）

1. **快照边界**：本报告对 `kore` `1e003a5` / `kore-plugins` `6430111` / `waf` `50f1fc3` 负责；`make check` 终轮起止 HEAD 相同。若之后有新的代码 / 索引提交，需重跑。
2. **真实 nginx E2E**：只抽查 `92b6db1` 报告与容器残留，**未独立复跑**；该报告自身边界为「单容器 / 非真机 / 无 systemd / 单一客户端 IP / 单一参数档 / nginx 1.22.1」。
3. **索引兼容区间不一致不在门禁覆盖内**：`presets-check` / `store-check` / `market-check` 均不比较索引 `requires_kore` 与仓 `info.json`，所以全绿仍可能带 P1-2；本报告已人工找出并单列。
4. **前端**：L7 无 UI，也无 G-28 PC / 手机双端截图；主壳 WAF 视图仍是旧功能。
5. **WARN 未逐条复核**：11 份 docs 超长、2 个 URL owner、5 个 secret 假阳性、502 个 usability WARN 只做计数与代表性抽查；均为存量 WARN 级。
6. **未重跑前序验收全量实验**：未重跑 G06 全部容器矩阵、未重跑 WAF 62+15 对抗矩阵、未重跑 scenario 14 条黑盒；本轮用定向单测 + self-test + 全量门禁 + 文档口径抽查，不替代前序报告。
7. **未推送 / 未 amend / 未 `git add .`**：本轮只新增本文件；未改代码、测试、文档、索引仓或运行态配置，未启动 / 停止 `kored`，未访问 8787。
8. **`make check` 冷/热差异**：首轮 466s（空 GOCACHE）/ 终轮 420s（热）与文档 163s 的差异来自本机缓存与 24 仓 `-race`，不是门禁变慢或失败。

## 9. 收尾后复跑（lead 19:59 通知后）

已按 lead 要求，在 waf-index / depth-doc / compat-r3 全部落地后复跑：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/presets-check.sh` | **0** | `8 pass, 0 warn, 0 fail`；presets waf = 0.7.2 |
| `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 234 一致 / 25 索引未收录 |
| `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` |
| `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| `bash scripts/copy-consistency-check.sh --self-test` | **0** | 15/15 |
| `bash scripts/secret-check.sh` | **0** | `0 FAIL / 48 匹配 / 5 WARN` |
| `bash scripts/plugin-oss-check.sh`（第 13 段） | **0** | `汇总: 25 pass / 0 warn / 0 fail` |
| `make market-check`（第 16 段） | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |
| `bash scripts/pubkey-sync-check.sh`（第 16 段） | **0** | 两端公钥一致 |
| `make check`（21/21 全量） | **0** | 19:52:20–19:59:20，起止 HEAD `1e003a5`，`[OK] 门禁全部通过` |

**复跑发现的红点（逐条，含原文与归属）：**

1. **索引 `requires_kore` 与仓不一致（P1）**
   - 原文：`kore-plugins/index/plugins.json` waf 条目 `"version": "0.7.2"`, `"requires_kore": ">=0.1.0 <0.2.0"`。
   - 对照：`kore-plugin-waf/info.json` `"requires_kore": ">=0.1.14 <0.2.0"`；`docs/DATA-MODEL.md:172`「索引仓库用同一 `requires_kore` 做兼容过滤」。
   - 归属：`[agent:waf-index]` 提交 `6430111b0757fb2141d435a1a0f560477177fc6d`（索引收录时只改了 version/sha/download_url/versions.lock/presets/market/sig，未同步 requires_kore）。
   - 影响：索引兼容过滤会把 waf 0.7.2 对 0.1.0–0.1.13 显示为兼容；实际安装会被插件清单的 `requires_kore` 拒绝（fail-closed，不写坏宿主），但兼容契约是错的。
   - 建议：改索引条目 `requires_kore` 为 `>=0.1.14 <0.2.0` → 重签 → 重派生 market → 复跑 §9 中 presets/store/market/pubkey。
2. **内核 0.1.14 未切 tag / 未 release（P1）**
   - 原文：`kore/Makefile:29` / `cmd/kored/main.go:17` 已 `0.1.14`；`git describe --tags --long` = `v0.1.13-59-g1e003a5`；`git tag --contains c8d6df2` 为空。
   - 归属：release 流程（`cdf41b4` 只做版本元数据，tag/release 未做）。
   - 影响：waf 0.7.2 的 `requires_kore >=0.1.14` 没有已发布内核可满足；已发布 ≤0.1.13 安装 fail-closed。
3. **G02 仍为部分闭环（P2，非红）**：`1e003a5` 已回写「CC 后端 + E2E 已交付；CC 前端面板 / UA / 目录扫描 / 防盗链未做」，与真实状态一致，不属门禁失败；完整 WAF 不能对外承诺。

其余复跑无红点：上述 11 条命令全部 exit 0；`make check` 21/21 段 `[FAIL]` 计数 0。

## 10. 最终结论

**PASS（round2 交付面）：** 六类门禁 7/7 exit 0；`make check` 21/21 段无 FAIL、终轮 exit 0 且起止 HEAD 相同；round2 原始 13 条 + 收尾 10 条全部可对账；ADR-0062 类目 / ADR-0067 fail-closed / G08 文案门禁 / G06 10/10 文档口径均有可复跑证据，当前活文档无 `4/10` / `18–22` 残留；waf 0.7.2 已进索引并通过 presets/store/market；真实 nginx E2E 已由并发 `92b6db1` 补齐（P0/P1=0，本终验未复跑）；G02 已回写为「部分闭环」。

**发布面不通过（P1 x2）：** ① 内核 0.1.14 尚未切 tag/release；② 索引 `requires_kore` 仍 `>=0.1.0`，与 waf 仓 `>=0.1.14` 不一致。这两项修完并复跑 §9 后，才可签「waf L7 CC 可发布」；在此之前只能签「round2 代码 + 门禁 + 文档可收」。前端 L7 面板、UA / 目录扫描 / 防盗链仍是 P2/后续卡，不影响本轮 round2 结论。
