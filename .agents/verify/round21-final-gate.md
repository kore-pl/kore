# Round 21 最终门禁 · 独立验收报告（task-174 / final-gate-r21b）

> 状态：**部分通过**——kore 聚合门禁与 9 条独立门禁全绿、八仓回归 **7/8** 绿；**runtime-node 真跑 1 条 FAIL（P1，flaky 断言，非生产回归）** · 归属：`[agent:final-gate-r21b]`（task-174；前次 `final-gate-r21` 空手失败、无残留后重派，提交署名以本 agent 实名 `final-gate-r21b` 为准）
> 完成时间：2026-12-01 16:06–16:40 +08 · 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main`
> 依据：AGENTS.md §0/§2 硬门禁、`.agents/QUALITY-GATES.md`、任务卡 task-174、七份本轮报告（`file-real` / `rnode-real` / `rphp-real` / `rpy-real` / `sshg-real2` / `support-real` / `fault-pending-r21`，只作对照，不替代复跑）
> 执行契约：只认命令 + 退出码；独立复跑；**`tests/fault/**` 只运行零改动**（八仓复跑后 `git status --porcelain` 全 0）；未修改 tests / evals / 门禁脚本 / 评分资产 / pending 文件（§4.3 校验为只读比对）；只提交本文件；不 push / 不 amend / 不 `git add .`

## 0. 总评

**聚合门禁面 PASS：`make check` 两次全量实跑（A 冷 337s / B 打戳 282s）21/21 段全过、整体退出码 0、全日志 `[FAIL]` 计数 0；9 条独立门禁 ×（`--self-test` + 实跑）= 18 次调用全部 rc=0；pending 八行新理由与七份报告建议行逐字一致（8/8）、其余 12 行逐字未变、presets 8 pass / 20 warn / 0 fail、第 15 段八行回显逐字命中 8/8。**

**回归面 7/8 绿 + 1 个 P1：八仓 fault 套件默认 skip 模式全 exit 0、`[SKIP]`/skip 原文逐一可见；`KORE_REAL_FAULT=1` 真跑 7 仓 exit 0（RUN/PASS/SKIP 与报告一致），**runtime-node 真跑 rc=1、FAIL=1**（`TestRealCgroupOOMExtNodeReadableFailure`：断言要求错误含 `137`，实测 `signal: killed`；单测复跑 6 次 2 过 4 败；journal 证明内核 OOM 每轮真实发生，变的是 OOM killer 受害者与死亡形态传播）。生产代码零改动（HEAD `f62ab32` 与报告一致、porcelain=0），属**测试断言脆弱性**：同源先例 runtime-php 用 `oom_score_adj=1000` 钉死受害者（rphp-real §3），runtime-python 同形用例明确同时接受两种形态（rpy-real §6.5）；runtime-node 两者皆无。**修复归原 owner（rnode-real），本卡不改他人仓文件。**

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 2 | ① runtime-node 真跑门禁未达 exit 0（flaky OOM 断言，§4.2）；② 发布链未闭环：11/24 索引包 404 + kore `v0.1.15`/`v0.1.14` release 三端 404 + tag 止于 `v0.1.13` + 271 条未推（§6.1） |
| P2 | 3 | 20 条方法级合成矩阵（v1.1 债务，§6.2）；G14 ssh-guard 真写宿主待授权（§6.3）；SDK `pkg/pluginapi/v0.5.0` 未打 tag（§6.4） |
| P3 | 5 | 提交本报告后遗留 untracked **54** 项（实测口径：dist 26 + `.agents` 26 + `data` 1；其中 19 份未收录验收 md，含 `r20-scribe.md`/`r21-scribe.md`）；既有 WARN 面（docs 1 / case 1 / secret 5 / usability 502+195，与 R18–R20 基线一致）；`runtime-php`/`runtime-python` 真跑模式的 2+1 条 SKIP 为防递归/父用例拉起设计（§4.1 注）；404/ahead/耗时均为本轮时间点口径；本轮 kore 零代码提交（4 docs + 1 data） |

**一句话结论**：本轮八仓真实注入转真（file 四类、runtime-node 四类、runtime-php 四类、runtime-python 四类、ssh-guard disk/cgroup、discover kill/timeout、process kill/disk、terminal kill/disk/timeout）与八行 pending 落账，经独立复跑：聚合门禁 21/21、独立门禁 18/18、pending 八行逐字闭环、**七仓真跑全绿**；唯 runtime-node cgroup OOM 用例在本环境 6 次复跑 4 败（死亡形态断言单选）——**回归门禁按任务卡口径未全达，P1 回派原 owner 修复后需复验该仓；发布链与三项技术债照旧顺延。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令（主判） | `mkdir -p /tmp/gotmp-r21final && GOCACHE=/tmp/gocache-r21final GOTMPDIR=/tmp/gotmp-r21final make check`（`GOWORK` 未设、仓库无 `go.work`；GOCACHE 事先不存在 → Run A 冷缓存） |
| 工具链 | `go1.26.8 linux/amd64` · 内核 `7.0.0-44-generic` · 24 vCPU · systemd 259 · cgroup v2 |
| Run A（冷，主判） | 16:06:31 – 16:12:08，**337s**，EXIT=0，21/21 段标记齐、`[FAIL]`=0；起止 HEAD 均 `8674a83` |
| Run B（暖 + 逐行打戳） | 16:12:33 – 16:17:15，**282s**（段级耗时合计 282s = 墙钟，逐行 `while read + date` 打戳），EXIT=0，`[FAIL]`=0；起止 HEAD 均 `8674a83` |
| 工作树 | 全程 tracked=0 / staged=0；untracked 54（26 dist 归档 + 27 `.agents` 项[26 verify 项含 screenshots/ 与 `.agents/.agents/`] + `data/`）；两跑期间无并发提交（起止 HEAD 一致） |
| 角色独立性 | verifier = `final-gate-r21b`，非本轮任一 implementer（G-09；七份报告执行者为 file-real / rnode-real / rphp-real / rpy-real / sshg-real2 / support-real / fault-pending-r21）；报告只作对照，结论以本轮复跑输出为准 |

> **段级退出码口径**：`make check` 是单条 shell recipe 聚合 21 段，段内不产生独立进程退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志 + 整体 `EXIT=0` 承载（两次跑 `[FAIL]` 均 0）。可单跑的 9 条门禁在 §3 给独立 rc，回归命令在 §4 给独立 rc。

---

## 2. `make check` 21 段逐段摘要（Run B 打戳耗时；内容与 Run A 逐段一致）

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；`结果: 门禁通过（1 WARN 不阻断）`（WARN=行数越界 11 份，既有） | 12s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方 2/3（bbolt / yaml.v3）+ 同仓 module `pkg/pluginapi`（replace => ./） | <1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）`；业务域/动作词 0 命中 | <1s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | <1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | <1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn` | <1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | <1s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail` | 1s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`；1 WARN = 文档 URL owner 段含大写（既有） | 45s | 通过（1 WARN） |
| **10** | **frontend 首屏（阻断）** | **首屏 gzip 84974 B / 307200 B（余量 222226）**；`无漂移告警：84974 ≤ 基线+5%（89222）`；i18n 增量 2941 / 3072 B（余量 131）；`dist 无 source map / .vite / 全量字体` | <1s | **通过** |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`（隔离根 `.zero-intrusion-tmp.TrzZ08`） | 6s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` | <1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`**；`DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`；**`DOC_VERSION_DRIFT` / `DIST_SHA_DIFF` 发现 0 条** | 1s | **通过（0 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 不一致 **0 条（已知待裁决 0 / 新增 0）**；production **23 条 · 判据①②硬判据通过 23**（其中合成登记 WARN 20）；判据② 实跑 **PASS 23 / 0（25.9s）**；判据① 实跑 **PASS 23 / 0（26.1s）**；**八行新理由在 WARN 回显中原样出现（脚本比对 8/8 ECHO-EXACT，§2.3）** | 51s | **通过（20 WARN）** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64（`exit 0，耗时 6895ms`） | 3s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → 接线核对；`race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓` | 70s | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，83s，零 DATA RACE）` | 82s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）`（与 R18/R19/R20 基线一致） | 7s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | <1s | 通过 |

**汇总（Run A/B 两跑一致）**：21/21 段执行完毕、21 段通过、`[FAIL]` 计数 **0**、整体 `EXIT=0`、末行 `[OK] 门禁全部通过`；段级耗时合计 282s（Run B）= 墙钟 282s；冷缓存总墙钟 337s（Run A）。

### 2.3 重点第 15 段（presets-check）八行回显展开

独立脚本比对（非目测）：对八仓各取 pending 行理由，以正则在第 15 段输出中匹配 `）: {id}: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：{reason}）: ` 完整片段：

```text
file: ECHO-EXACT=True          runtime-node: ECHO-EXACT=True
runtime-php: ECHO-EXACT=True   runtime-python: ECHO-EXACT=True
ssh-guard: ECHO-EXACT=True     discover: ECHO-EXACT=True
process: ECHO-EXACT=True       terminal: ECHO-EXACT=True
```

20 条 WARN 中八条目标仓回显理由与 `scripts/fault-synthetic-pending.txt` 对应行**逐字一致**；其余 12 条（app-deploy/backup/container/cron/db-mysql/db-postgres/firewall/logs/monitor/redis/ssl/waf）为 R20 前段落账的既有理由，本轮回显照常。

---

## 3. 独立门禁 9 条（×2 = 18 次调用，逐条退出码）

口径与 R19/R20 一致：除 `install-root-once.sh`（安装器非门禁）外 9 条逐一跑 `--self-test` 与实跑，独立进程取 rc。

| # | 门禁 | `--self-test` rc | 实跑 rc | 实跑耗时 | 实跑关键输出 |
| ---: | --- | ---: | ---: | ---: | --- |
| 1 | docs-check | **0** (16ms) | **0** | 12s | `5 pass, 1 warn, 0 fail`（1 WARN 既有） |
| 2 | oss-check | **0** (32ms) | **0** | 1s | `8 pass, 0 warn, 0 fail` |
| 3 | case-check | **0** (48ms) | **0** | 45s | `27 pass, 1 warn, 0 fail`（既有 1 WARN） |
| 4 | pubkey-sync-check | **0** (33ms) | **0** | <1s | 两端公钥一致 `3e461a07…d2df1c0` |
| 5 | secret-check | **0** (64ms) | **0** | <1s | `0 FAIL / 49 处匹配 / 5 WARN`（正则模式片段） |
| 6 | store-check | **0** (156ms) | **0** | 1s | `24 pass, 0 fail, 0 warn`；DIST 243 一致 / 0 缺件 / 27 未收录 |
| 7 | copy-consistency-check | **0** (1222ms) | **0** | <1s | `23 pass, 0 warn, 0 skip, 0 fail` |
| 8 | presets-check | **0** (21ms) | **0** | 51s | `8 pass, 20 warn, 0 fail`；depth 不一致 0；判据①② 23/23 真跑 |
| 9 | usability-check | **0** (37ms) | **0** | 5s | `0 pass, 502 warn, 0 fail, 195 unverified` |

**统计：18/18 次调用 rc=0**；9 个自测全绿 = 门禁脚本自身逻辑无退化；实跑数字与第 21 段所在 `make check` 对应段逐一一致。

---

## 4. 回归面

### 4.1 八仓 fault 套件：默认 skip + `KORE_REAL_FAULT=1` 真跑（16 条命令）

环境：`GOWORK=off GOCACHE=/tmp/gocache-r21reg GOTMPDIR=/tmp/gotmp-r21reg`；每仓两模式各一次 `-v` 真跑（rc/耗时/计数同源于单次运行，`-v` 不改变测试语义）。RUN=`=== RUN` 行计数（含子测试），PASS/SKIP/FAIL=`---` 行计数（顶层用例）。

| 仓 | HEAD | 默认 rc / PASS / SKIP / FAIL | 真跑 rc / PASS / SKIP / FAIL | 真跑耗时 | 与报告对照 |
| --- | --- | --- | --- | ---: | --- |
| file | `d78df04` | 0 / 8 / 6 / 0（RUN 74） | **0 / 14 / 0 / 0**（RUN 74） | 3.16s | 报告「六个真实用例 skip」↔ 默认 6 SKIP；真跑 3.065s ↔ 3.16s ✅ |
| runtime-node | `f62ab32` | 0 / 8 / 4 / 0（RUN 32） | **1 / 11 / 0 / 1**（RUN 32） | 122s | ⚠ **P1，见 §4.2**；默认 4 SKIP ↔ 报告 4 条真实用例 ✅ |
| runtime-php | `1c4d336` | 0 / 6 / 8 / 0（RUN 34） | **0 / 12 / 2 / 0**（RUN 34） | 5.99s | 真跑 2 SKIP = 2 条 ENOSPC 子用例按设计仅由父用例在 `unshare -rm` 内拉起（rphp-real §2）；报告 6.1s ↔ 5.99s ✅ |
| runtime-python | `d950a6d` | 0 / 9 / 6 / 0（RUN 51） | **0 / 14 / 1 / 0**（RUN 51） | 7.68s | 真跑唯一 SKIP = 超时子用例（父用例以 -overlay 拉起，rpy-real §2）；报告 6.0s（-count=1）/ 51 RUN ↔ 51 ✅ |
| ssh-guard | `ef8deb3` | 0 / 20 / 1 / 0（RUN 39） | **0 / 21 / 0 / 0**（RUN 39） | 2.98s | 默认 SKIP 原文实捕：`KORE_REAL_FAULT≠1：真实磁盘 ENOSPC 注入默认跳过…` + `real_memory_oom` 子用例 SKIP；报告 3.197s ↔ 2.98s ✅ |
| discover | `604c15e` | 0 / 6 / 3 / 0（RUN 21） | **0 / 9 / 0 / 0**（RUN 21） | 3.95s | 报告 3 real PASS ↔ 真跑 9=6 合成+3 真实 ✅ |
| process | `2ba89a2` | 0 / 6 / 2 / 0（RUN 28） | **0 / 8 / 0 / 0**（RUN 28） | 0.07s | 报告 2 real PASS ✅ |
| terminal | `40bdfee` | 0 / 17 / 3 / 0（RUN 23） | **0 / 20 / 0 / 0**（RUN 23） | 0.32s | 报告 3 real PASS ✅ |

- **默认 skip 不是静默通过**：`[SKIP]`/skip 原文在 `-v` 日志逐一实捕（file 6 / runtime-node 4 / runtime-php 8 / runtime-python 6 / discover 3 / process 2 / terminal 3 条 `[SKIP]` printf；ssh-guard 走 `t.Skipf` → `--- SKIP` 2 条 + 门控原文 `KORE_REAL_FAULT≠1：…` 逐字命中）。
- **真跑证据行（本轮 -v 实捕，节选）**：
  - file：`真实 ENOSPC 证据：tmpfs 容量 1048576 字节；控制组新建文件写入 → ENOSPC；file.write 2 MiB → E_INTERNAL（…no space left on device…）；目标零半写`；
  - runtime-node：`真实超时证据（ext.install）：真实 node 子进程 pid=… 存活超过生产预算 2m0s，由生产 context.WithTimeout SIGKILL 终止…耗时 2m0.002s`（此条 PASS，120s 真预算全程真跑）；
  - runtime-php：`真实 SIGKILL 证据：…` / `真实超时证据：…耗时 5.113s（≥5s 且 <11s）`；
  - runtime-python：`真实 cgroup OOM 证据（venv.create）：scope=… memory.max=33554432 … memory.events oom=1 oom_kill=1`；
  - ssh-guard：`真实 memory.max OOM：内核 OOM killer SIGKILL 命中 · err=signal: killed`（见 §4.2 同款形态注）；
  - discover/process/terminal：三仓 real 用例 `--- PASS` 全数在册。
- **评分邻近资产只读**：八仓复跑后 `git status --porcelain` 全 0 行；生产代码 / pending / 门禁脚本零改动。

### 4.2 P1-① · runtime-node 真跑 FAIL（独立取证全文）

**现象**：`KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` → **rc=1，`--- FAIL: TestRealCgroupOOMExtNodeReadableFailure (0.07s)`**，其余 3 条真实用例（kill / 超时 120s 全程 / ENOSPC）全 PASS；错误原文：

```text
real_cgroup_test.go:335: 错误信息 "执行面失败: 命令执行失败（npm）: signal: killed" 未含 "137"
```

**flaky 定性（6 次独立复跑）**：单测 `-run '^TestRealCgroupOOMExtNodeReadableFailure$' -count=1` 五连跑 = **F P F F F**，随后一次 `-v` 复跑 = **P**（137 形态证据行：`scope=…kore-rn-cgroup-ext-node-… memory.max=33554432 … 退出状态 137，memory.events oom=1 oom_kill=1`）。**共 6 跑 2 过 4 败。**

**物理事实核对（journal，用户实例）**：失败与通过各轮均出现 `kore-rn-cgroup-ext-node-*.scope: The kernel OOM killer killed some processes in this unit.`——**内核 OOM 每轮真实发生，不缺物理证据；变的是 OOM killer 选中的受害者**：

- **形态 A（通过）**：受害者 = node hog 子进程 → 替身 sh `wait` 得 137 → `exit 137` 传播 → Go 报 `exit status 137` → 断言（要求含 `137`，`real_cgroup_test.go:46 realCgroupKilledStatus=137`、`:335`）通过；
- **形态 B（失败）**：受害者 = 直接子进程链（systemd-run/sh，`exec` 链后即 Go 的直接子进程）→ Go 报 `signal: killed` → 断言无 `137` → FAIL。

**根因（对照同源先例）**：runtime-node 替身脚本**未做受害者钉死**（替身脚本无 `oom_score_adj` 任何行），且断言**只接受 137 单一形态**。而：

- runtime-php 同形用例以 `hog 自升 oom_score_adj=1000 钉死 victim`（rphp-real §3）+ `-count=40` 三轮修复后稳定（rphp-real §4）；
- runtime-python 同形用例明确「同时接受 137（python 本体被 OOM），两种形态的内核事实不变」（rpy-real §6.5）；
- ssh-guard 真跑本轮实测亦为 `err=signal: killed` 形态（其断言锚定 SIGKILL 语义而非退出码数值，故通过）。

**判定**：**非生产回归**（生产代码自 `f62ab32` 零改动、porcelain=0、默认模式 exit 0）；**属测试断言脆弱性**——真实故障注入的「死亡形态」存在两种同源的内核事实，断言单选其一。**修复归原 owner（rnode-real）**：① 替身 hog 自升 `oom_score_adj=1000`（rphp 先例）或 ② 断言同时接受 `exit status 137` 与 `signal: killed` 两形态（rpy 口径），修复后按 `-count≥40` 稳定性复跑再收口。本卡不改他人仓文件（G-08 写域 / G-04 角色）。

### 4.3 pending 20 行（基线 `d9227fd` = `8674a83^`）与 presets 8/20/0

独立 python 复算（before = `git show d9227fd:scripts/fault-synthetic-pending.txt`，after = 工作区，工作区与 HEAD 零 diff）：

```text
file_lines_before_after: 39 39
rows: 20 unique: 20
diff_line_idx(1-based): [26, 27, 31, 33, 34, 35, 36, 38]
changed_ids: ['discover', 'file', 'process', 'runtime-node', 'runtime-php', 'runtime-python', 'ssh-guard', 'terminal']
other_rows_identical: 12
fields4_all: True | deadline_v1.1_all: True | workdir_vs_HEAD_clean: True
八行 vs 七份报告建议行（各报告内该 id 最后一次匹配）：8/8 match_vs_pending=True
（file←file-real §6、runtime-node←rnode-real §5、runtime-php←rphp-real §5、runtime-python←rpy-real §4、
  ssh-guard←sshg-real2 §5、discover/process/terminal←support-real §4）
```

- 仅 8 行数据行变化（八目标 id），**其余 12 行逐字不变（含行号）**；四段格式 `id|登记日期|v1.1|理由` 全合规、理由内无 `|`。
- `bash scripts/presets-check.sh` 独立实跑 → **rc=0**、`8 pass, 20 warn, 0 fail`；WARN 数 = pending 数据行数 = 20（一一对应，无未登记合成命中、无陈旧条目）；与第 15 段（8/20/0）一致。
- **3ee175d 提交范围核对**：`git show --stat 3ee175d` 仅 `scripts/fault-synthetic-pending.txt`（8+/8−）。

---

## 5. 跨仓对账

### 5.1 kore（基线 `a1f8edf` = r20-scribe 收口）

- `git rev-list --count a1f8edf..HEAD` = **5**；`origin/main..a1f8edf` = 266、`origin/main..HEAD` = **271**（266+5 自洽；R20 报告时点 ahead 263，其后 a1f8edf 附近 3 笔 + 本轮 5 笔）。

| sha | 提交 | 改动文件 |
| --- | --- | --- |
| `269214d` | rpy-real 报告 | `.agents/verify/rpy-real.md`（+104） |
| `4872312` | rphp-real 报告 | `.agents/verify/rphp-real.md`（+143） |
| `d9227fd` | r21-scribe 收录四报告 | `.agents/verify/{file-real,rnode-real,sshg-real2,support-real}.md`（+402） |
| `3ee175d` | pending 数据（八行） | `scripts/fault-synthetic-pending.txt`（8+/8−） |
| `8674a83` | fault-pending-r21 报告 | `.agents/verify/fault-pending-r21.md`（+58） |

- 分类：**data=1（仅 pending 文件）/ docs=4，零代码、零门禁脚本、零测试改动**。
- `git status`（本报告落盘前实测）：tracked **0**、staged **0**、untracked **54**（AWK 聚合：`.agents` 27 项[19 份未收录验收 md 含 `r20-scribe.md`/`r21-scribe.md` + `screenshots/` + `iso-*` + `.agents/.agents/`] + 26 dist 归档 + `data/`；提交本报告后为 54 项 = 55−1）。
- 推送：`main...origin/main` = behind 0 / **ahead 271**。

### 5.2 八仓 HEAD（本轮目标仓；ahead/behind 以 origin/<当前分支> 计）

| 仓 | HEAD | 报告对应 | 分支 | tracked | ahead | behind |
| --- | --- | --- | --- | ---: | ---: | ---: |
| kore-plugin-file | `d78df04` | file-real §提交 | develop | 0 | +3 | 0 |
| kore-plugin-runtime-node | `f62ab32` | rnode-real §4 | develop | 0 | +4 | 0 |
| kore-plugin-runtime-php | `1c4d336` | rphp-real §6（`e88b048` 父 + `1c4d336` 证据行修正） | develop | 0 | +4 | 0 |
| kore-plugin-runtime-python | `d950a6d` | rpy-real §6 | main | 0 | +3 | 0 |
| kore-plugin-ssh-guard | `ef8deb3` | sshg-real2 §7 | develop | 0 | +9 | 0 |
| kore-plugin-discover | `604c15e` | support-real §6 | develop | 0 | +3 | 0 |
| kore-plugin-process | `2ba89a2` | support-real §6 | develop | 0 | +3 | 0 |
| kore-plugin-terminal | `40bdfee` | support-real §6 | develop | 0 | +3 | 0 |

- 八仓 ahead = R20 基线值 + 本轮新提交数，**逐仓自洽**（file 2+1、runtime-node 3+1、runtime-php 2+2、runtime-python 2+1、ssh-guard 8+1、discover/process/terminal 各 2+1）；全部 behind=0；未 push（任务卡要求）。
- 八仓提交内容与报告逐一核对：改动全部在 `tests/fault/`（file 5 文件 1171+；runtime-node 5 文件 932+；runtime-php 6 文件 1338+/2−；runtime-python 5 文件 1290+；ssh-guard 2 文件 521+/1−；discover 3 文件 463+；process 3 文件 491+；terminal 4 文件 621+）——生产代码 / `info.json` / dist 零改动。

### 5.3 其余 17 仓

全部 tracked=0 / behind=0；HEAD 与 R20 基线逐一相同（app-deploy `f9ee28b`、backup `83b81e1`、container `f395d2e`、cron `9c8d81c`、db-mysql `b5870c2`、db-postgres `e743fe4`、dns `1a0aa7b`、echo `cf5a2ca`、firewall `4753935`、integrity `351e89d`、logs `18c3484`、monitor `3f4cd41`、redis `1f5a59a`、site `f324352`、ssl `b1842cc`、waf `0032c41`、kore-plugins `c0eecfc`）。kore-plugins untracked 2（`.tmp-validate-out.txt`、`dist/`，既有）。

---

## 6. 未闭环项（如实记录，不冒充闭环）

### 6.1 P1-② · 发布链未闭环（11 个 404，顺延 R19/R20）

- 索引 24 条 `download_url` 探测（本轮 16:2x 时点，`-L` 跟随重定向）：**13×200 / 11×404**，404 集合与 R19/R20 **完全相同**：site 0.10.2、ssh-guard 0.6.0、dns 0.5.4、runtime-node 0.4.2、runtime-python 0.5.1、db-mysql 0.6.2、db-postgres 0.6.1、redis 0.6.2、waf 0.9.0、container 0.6.3、app-deploy 0.4.3。
- kore release：`v0.1.15` / `v0.1.14` GitHub **404**、Gitee **404**；对照 GitHub `v0.1.13` **200**（Gitee `v0.1.13` 本轮亦 404，镜像滞后口径，如实记录）。
- tag：本地与 origin 均 `v0.1.1…v0.1.13` 存在、`v0.1.14` / `v0.1.15` **0**；kore main 领先 origin/main **271**。
- **判定**：本轮无发版动作，P1 结构与 R19/R20 相同、顺延；需发版人执行，本卡不代推。

### 6.2 P2 · 20 条方法级合成矩阵（v1.1 债务）

- `scripts/fault-synthetic-pending.txt` 数据行 **20**、presets WARN **20**，一一对应；八行理由本轮已更新为「真实注入已落地 + 残留合成仅映射层」（§4.3），但**行不能删**——各仓方法级 `NewFaultError` / `InjectFault` / `logic.Fault*` 合成矩阵用例仍在（presets 检测面持续命中，第 15 段 20 条 WARN 即证），移出清单须 lead 裁决 + 合成用例退役后按 ADR-0072 §7 同轮处理。
- 本轮八仓真实注入面已到「目标仓可达类全真（无生产面类如实登记：discover disk/cgroup、process cgroup/timeout、terminal cgroup、file 方法级 cgroup）」；残留债务全部集中在方法级协议码映射矩阵。

### 6.3 P2 · G14 ssh-guard 真写宿主待授权

`docs/PARITY-GAP.md:88` 原文：`apply-hardening` / `rollback-hardening` 已交付并有隔离验收；真写宿主 `/etc/ssh` + reload **未执行**；状态「**受阻：等用户授权后跑一次，不自动执行**」。本轮未执行任何宿主写操作、未改该台账行。

### 6.4 P2 · SDK `pkg/pluginapi/v0.5.0` 未打 tag

本地 `git tag -l 'pkg/pluginapi/*'` 最高 **v0.4.0**；`git ls-remote --tags origin` 同项最高 **v0.4.0**——v0.5.0 本地/远端均 0。是否补 tag 由发版人裁决。

---

## 7. 分级汇总与前轮闭环核对

| 级别 | 数量 | 条目 | 处置 |
| --- | ---: | --- | --- |
| P0 | 0 | — | — |
| P1 | 2 | ① runtime-node 真跑门禁未达 exit 0（flaky OOM 断言；生产零回归；修复归 rnode-real，修后需复验该仓）；② 发布链未闭环（11/24 404；release 三端 404；tag 止于 v0.1.13；271 条未推） | ① 失败回派原 owner（G-04）；② 需发版人执行，本卡不代推 |
| P2 | 3 | 20 条方法级合成矩阵（v1.1）；G14 真写宿主待授权；SDK v0.5.0 未打 tag | 只记录；本卡写域不含插件仓测试 / 发版 / 宿主写 |
| P3 | 5 | 见 §0 表 | 记录，不阻断 |

**Round 20 P1/P2 闭环核对**：

- R20 P1「发布链」→ 仍 11 个 404，**未闭环**（顺延）。
- R20 P2「20 条合成债」→ 本轮八行理由更新（R20 为六行）、行数仍 20、矩阵仍在，**未闭环**（按设计顺延 v1.1）。
- R20 P2「G14」「SDK v0.5.0」→ 均未动，**未闭环**。
- R20 P3-①「cnt-tcg / cron-real 报告未入库」→ 本轮实测 `git status --porcelain | grep -cE 'cnt-tcg|cron-real'` = **0**——两份报告已不在 untracked 集合（视为已收口；收口提交属其他轮次，本轮不深究、如实记录）。

---

## 8. 诚实边界

1. **段级退出码与时间戳**：`make check` 单 recipe 聚合，段内无独立 rc；段耗时取自 Run B 逐行 `while read + date` 打戳（段级合计 282s = 墙钟，自洽）；Run A 无打戳、仅整体退出码 / 段标记 / `[FAIL]` 计数。两次跑的段级汇总行逐段一致。
2. **runtime-node flaky 的环境相关性**：本环境 6 次（1 全套 + 5 单测 + 1 -v 单测）2 过 4 败；implementer 报告为其环境单次通过（69ms，137 形态）。不能排除宿主内存压力 / 调度差异影响 victim 选择，但 journal 证明**内核 OOM 每轮都真实发生**——判「物理证据不缺、断言形态单选」有据；不据此断言「用例永远失败」。
3. **评分邻近资产只读**：`tests/fault/**` 只运行零改动；八仓 `git status --porcelain` 复跑后全 0；未改 tests / evals / 门禁脚本 / 评分资产 / pending 文件（§4.3 校验为只读比对）；本报告亦不代 rnode-real 修改其用例。
4. **真跑 SKIP 口径**：runtime-php 真跑 2 SKIP（ENOSPC 子用例由父用例在 `unshare -rm` 内拉起）与 runtime-python 真跑 1 SKIP（超时子用例由父用例 -overlay 拉起）均为防递归设计（各自报告 §2 已载），不是门控未开；其余六仓真跑零 SKIP。
5. **未运行项**：`make cross-vet`（信息入口）、`make budget-check` / `make mem` / `make idle`（资源收口项，不在 21 段口径）、`make release-dry-run`、八仓 `-count=2/3` 重复性复跑（runtime-node 的 6 连复跑即为本卡针对其 FAIL 的额外定性，其余七仓以单轮复跑 + 报告对照为准）、Gitea/GitHub release API 级深查（仅 HTTP 探测）——均未跑或不深究，不据此下结论。
6. **对照而非采信**：七份报告只用于核对「声称 vs 实测」，逐项对上（八仓 HEAD/提交范围/默认 SKIP 数/真跑计数/耗时、pending 八行逐字、presets 8/20/0）；唯一新增事实是 runtime-node 真跑 flaky（P1-①），属回归门禁未达而非门禁脚本或生产代码问题。
7. **ahead 计数口径**：§5.2 的 ahead/behind 以 `origin/<当前分支>` 显式计算；R20 报告的个别仓数值（container +8 / ssh-guard +8）与上游引用选择有关，本卡以显式 origin/<branch> 口径为准（八仓全部 = R20 基线 + 本轮新提交，自洽）。
8. **本文件的提交**：仅新增本文件；提交会令 kore HEAD 前移 1，内容只含本文件（§9）；本文件无法写入自身提交 sha，sha 由任务回报给出。

---

## 9. 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round21-final-gate.md`（仅此一个） |
| 提交信息 | `[agent:final-gate-r21b] docs(verify): task-174 round21 最终门禁独立验收（聚合门禁全绿 + 八仓七绿/runtime-node P1 + pending 八行逐字闭环）` |
| 方式 | `git add .agents/verify/round21-final-gate.md` 后**同一次调用内零间隔** `git commit -m "…" -- .agents/verify/round21-final-gate.md`（G-12 规则②；untracked 文件不被路径限定 commit 接受，R20 §9 已实证） |

---

## 10. §修复后复跑（task-176 / r21-reverify · 2026-12-01）

> 状态：**修复后 PASS（代码与门禁面）** · 归属：`[agent:r21-reverify]`（独立 verifier，非 rnode-real / 非 final-gate-r21b，G-09）
> 修复面引用：`[rnode-fix.md](./rnode-fix.md)`（task-175）——修复提交 `55928df`（kore-plugin-runtime-node develop，仅 `tests/fault/real_cgroup_test.go`）；修前 P1 flaky 6 跑 4 败（§4.2）→ 修后 **46 连跑（`-count=6` 6/6 + `-count=40` 40/40）零失败**（rnode-fix §3）。
> 执行契约：`tests/fault/**` 只运行零改动；本节为**追加**，原文 §0–§9 零改动；不 push / 不 amend / 不 `git add .`。

### 10.1 复跑环境与起止

| 项 | 值 |
| --- | --- |
| 命令（主判） | `mkdir -p /tmp/gotmp-r21b && GOCACHE=/tmp/gocache-r21b GOTMPDIR=/tmp/gotmp-r21b make check`（GOCACHE 事先不存在 → 冷缓存单跑） |
| 起止 | 2026-12-01 17:07:52 – 17:13:56 +08，**364s**；起止 HEAD 均 `432e7c4`（复跑窗口内零代码改动、无并发提交） |
| 工具链 | `go1.26.8 linux/amd64` · 内核 `7.0.0-44-generic` · cgroup v2 |
| 证据口径 | 以本轮独立输出为准；rnode-fix 报告只作对照（对照结果见 §10.4/§10.6） |

### 10.2 make check 21 段逐段摘要（EXIT=0、`[FAIL]`=0、末行 `[OK] 门禁全部通过`）

| # | 段 | 关键输出 | 结果 |
| ---: | --- | --- | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`（行数越界 11 份，既有 WARN） | 通过 |
| 2 | 依赖白名单+兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方 2/3（bbolt / yaml.v3）+ 同仓 `pkg/pluginapi`（replace => ./） | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）`；业务域/动作词 0 命中 | 通过 |
| 4 | repo-check | 5 pass（无插件代码 / import / 旧 SDK / 索引 / submodule） | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 copy-consistency exit 0 | 通过 |
| 6 | log-check | 台账存在；DECISIONS 131 / DISPATCH 98 条 ≥10 | 通过 |
| 7 | wt-check | `4 pass, 0 warn` | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail` | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`（URL owner 大写既有 WARN） | 通过 |
| 10 | frontend 首屏（阻断） | 首屏 84974/307200 B（余量 222226）；无漂移（≤基线+5% 89222）；i18n 增量 2941/3072（余量 131）；dist 无 map/.vite/字体 | 通过 |
| 11 | 零侵入（ADR-0023） | 隔离根实测，FAIL=0 | 通过 |
| 12 | secret-check | 0 FAIL / 5 WARN（grep 正则模式片段，既有） | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 通过 |
| 14 | store-check（WARN 级） | `24 pass, 0 fail, 0 warn`；DIST 243 一致 / 0 缺件跳过 / 27 未收录跳过；`DIST_SHA_DIFF` / `DOC_VERSION_DRIFT` = 0 | 通过（0 WARN） |
| **15** | **presets-check（阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 不一致 0；判据② 实跑 23 仓 **PASS 23 / 0（32.6s）**；判据① 实跑 23 仓 **PASS 23 / 0（35.5s）** | **通过（20 WARN）** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 通过 |
| 17 | 交叉编译（G-16 阻断） | 五目标全仓 `go build ./...` + kored 五产物全过（exit 0，17314ms） | 通过 |
| 18 | race 门禁（阻断） | 有边界用例 24 仓 · `-race` 真跑通过 24 仓 | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，84s，零 DATA RACE）` | 通过 |
| 20 | usability-check（WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）`（与 R18–R20 基线一致） | 通过（WARN） |
| 21 | `pkg/pluginapi` `-race`（阻断） | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 通过 |

### 10.3 重点第 15 段（presets 8/20/0）

- `make check` 第 15 段与独立复跑 `bash scripts/presets-check.sh`（**rc=0，54s**）均为 `8 pass, 20 warn, 0 fail`，一致。
- WARN 数 20 = pending 数据行数 20，一一对应；八目标仓（file / runtime-node / runtime-php / runtime-python / ssh-guard / discover / process / terminal）的理由回显与 `scripts/fault-synthetic-pending.txt` 对应行**逐字一致**（本轮独立 python 比对：`ECHO-EXACT` 8/8 = True，含 `）: {id}: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：{reason}）: ` 完整片段匹配）；其余 12 条为既有段落账照常回显。

### 10.4 runtime-node 复跑（修复后）

环境 `GOWORK=off GOCACHE=/tmp/gocache-r21b GOTMPDIR=/tmp/gotmp-r21b`，仓 HEAD = `55928df`（修复提交在位）：

| 模式 | 命令 | rc | 计数 | 耗时 |
| --- | --- | ---: | --- | ---: |
| 默认 skip | `go test ./tests/fault/...`（KORE_REAL_FAULT 未设） | **0** | 包级 `ok … 1.246s` | 1.2s |
| 全量真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | **RUN 32 / PASS 12 / SKIP 0 / FAIL 0** | 121s |

- 对照修前（§4.1/§4.2）：真跑 rc=1 / PASS 11 / FAIL 1（RUN 同为 32）→ **修后 PASS 12 / FAIL 0，P1 flaky 未复现**；RUN 数 32 两轮一致（用例面无增减）。
- 稳定性证据链：rnode-fix §3 的 46 连跑（6+40）零失败 + rnode-fix 全量真跑（12/12）+ 本轮独立复跑全量真跑（12 PASS）——修后该用例累计 **48 次执行零失败**（46 + 2 次全量真跑中各执行 1 次），形态 B 零复现。

### 10.5 独立门禁 4 条（独立进程逐条 rc）

| # | 门禁 | rc | 关键输出 | 耗时 |
| ---: | --- | ---: | --- | ---: |
| 1 | docs-check | **0** | `5 pass, 1 warn, 0 fail`；`结果: 门禁通过（1 WARN 不阻断）` | 12s |
| 2 | store-check | **0** | `24 pass, 0 fail, 0 warn`；DIST 243 一致 / 0 缺件跳过 / 27 索引未收录跳过 | 1s |
| 3 | copy-consistency-check | **0** | `23 pass, 0 warn, 0 skip, 0 fail` | <1s |
| 4 | presets-check | **0** | `8 pass, 20 warn, 0 fail`；判据①② 23/23 真跑 | 54s |

### 10.6 修前 → 修后总评变化

| 项 | 修前（§0/§4.2） | 修后（本轮复跑） |
| --- | --- | --- |
| runtime-node 真跑 | rc=1 / FAIL 1（P1 flaky，6 跑 4 败） | **rc=0 / PASS 12 / FAIL 0**（+ rnode-fix 46 连跑零失败） |
| P1-① | 未闭环（回派 rnode-real） | **闭环**：修复提交 `55928df` + 独立复验 rc=0 |
| P1-②（发布链） | 未闭环（11/24 404、tag 止于 v0.1.13、271 未推） | **顺延**（本轮无发版动作；kore 当前 ahead 273，含本轮报告提交） |
| make check | 21/21 EXIT=0（337s/282s） | 21/21 EXIT=0（364s 冷缓存） |
| 独立门禁 | 9 条 ×2 = 18 调用 rc=0 | 本轮 4 条（docs/store/copy/presets）逐条 rc=0 |

**最终总评（改为）：修复后 PASS（代码与门禁面）**——kore 聚合门禁 21/21 全绿（EXIT=0）、独立门禁 4 条逐条 rc=0、回归面修后全绿（runtime-node P1 flaky 由 `55928df` 修复并经独立复跑验证 rc=0，RUN 32 / PASS 12 / FAIL 0）；发布链 P1-② 与 P2/P3 技术债照旧顺延，不影响本判定。

### 10.7 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round21-final-gate.md`（仅追加本节 §10，原文 §0–§9 零改动） |
| 提交信息 | `[agent:r21-reverify] docs(verify): task-176 round21 修复后复验（make check 21/21 EXIT=0 364s + 第15段 presets 8/20/0 + runtime-node 真跑 rc=0 RUN32/PASS12 + 独立门禁 4 条 rc=0；总评改修复后 PASS）` |
| 方式 | 文件已 tracked，`git commit -m "…" -- .agents/verify/round21-final-gate.md` 一步到位（G-12 规则①）；不 push / 不 amend / 不 `git add .` |
| 提交后核对 | `git show --name-only` 仅本文件；HEAD 前移 1；未 push、未 amend、未 reset/rebase |
