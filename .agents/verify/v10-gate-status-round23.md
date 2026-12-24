# v1.0 gate 九类状态报告 · round23（独立 verifier 审计）

> 生成时间：2026-12-11T23:08:34+08:00 CST｜审计者：gate-status-r23（lead 派发的 verifier 子 agent，**不复用实现者结论**）
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`，内核仓 `kore/`
> **当前 HEAD**：`c66ab3df325b29c8808474eb5638379f11bff515`（`c66ab3d [agent:offline-dir-doc] docs(docs): --offline-dir 表述改为已实现入口与 ADR 引用`，纯文档提交）。**代码基线**：其父 `8a7a303`（`fix(core/fd): 只关闭无 CLOEXEC 的继承 fd，避免误关 runtime netpoll`），本轮资源与 `make check` 证据均采自该代码；**性能证据基线**：`53e34a5`（fd 修复之前，二进制 `b2365f42…`）。索引仓工作树 27 条，本轮 `validate-index.sh` exit 0（g18 报告基线 `01dc8bc`）。
> **并行写域注记（按任务卡口径保留）**：V1-GOALS:69 / SCENARIOS.md 的 `--offline-dir` 表述**正在并行回写为已实现入口 + ADR 引用**；审计期间回写已落盘并提交 `c66ab3d`，回写报告见 `kore/.agents/verify/offline-dir-doc-drift-round23.md:1-105`（**已落盘，非 in-flight**）。本 verifier **未读取** V1-GOALS:69 与 SCENARIOS.md 的相关行；开放类判定仅依据 round17 开放行 + `kore/docs/SECURITY.md:356` + `kore/docs/DECISIONS/0063-package-signature-verification.md` §2.4 / :217 / :230 + `0067-scenario-offline-package-digest.md:49,74` + 上述回写报告。
> 判据真源：`kore/docs/V1-GOALS.md:79-91`（§2 九类必需证据表）；`docs/DECISIONS/0016-resource-budget-final.md:14-27,56-58`（只有硬红线判未完成，8 MiB 是目标）；`AGENTS.md` G-01…G-33；`kore/.agents/QUALITY-GATES.md:1-62,307-329`。参照上一版 `v10-gate-status-round17.md`（HEAD 基线 `c3e3746`，已过时）。
> **判定口径**：`已证` = §2 该行每条判据都有可复核命令 + 退出码 + 输出；`部分` = 有关键证据但至少一条判据缺输出 / 口径漂移 / 当前 HEAD 未复跑 / 门禁失败；`未证` = 无任何可复核输出。**已证不写「约等于」；失败项不重试同一命令。**

## 1. 结论先行（九类逐行）

| # | 类 | 判定 | 一句话理由 | 是否阻断 v1.0 |
| --- | --- | --- | --- | --- |
| 1 | 功能 | **已证** | 24/24 仓安装→注册→启用→禁用→卸载全 exit 0 / HTTP 200（`install-uninstall-smoke.md:14-20,78-90`），22/22 域逐行 file:line 且无空单元格 / 无「规划中」（`PARITY-GAP.md:23-48`），本轮索引 27 条 `validate-index.sh` exit 0；口径漂移 24（安装证据）→27（当前索引）如实保留。 | 否 |
| 2 | 质量 | **部分** | 可写 GOCACHE 下 `presets-check: 8 pass, 21 warn, 0 fail`、判据①② 26/26（`g18-presets-round23.md:12-19,43-63`）；但当前 `make check` 第 18 段 race 阻断 FAIL **环境性**（共享 GOMODCACHE 只读 + 缺 pluginapi v0.6.2，[setup failed]，26/27 仓 -race 真跑通过），**修法在途（race-gate-check.sh 缓存回退）**；CI 链接未接。 | 是（环境性修法在途，非代码失败） |
| 3 | 资源 | **部分** | 修复后 11/11 启动成功、零 netpoll fatal；仅 `GOMEMLIMIT=8MiB`（最差余量 +580 KiB）与 `GOGC=30`（+254 KiB）3/3 低于红线，默认档 1/3 越线（16816 KiB）；`RssFile 9.2–10.0 MiB` 单项已超 8 MiB 目标，调参不可达；主实例 cgroup 无限额。 | 是（红线稳健性 + 目标未达） |
| 4 | 性能 | **部分** | 三项 p95 = 83 / 43 / 0.506 ms 全达标（`v10-measure-round23.md:130-159`）；但采样二进制 `b2365f42` 属 `53e34a5`，当前代码 HEAD 含 fd-hygiene 变更（`c2b8d2a8`）未同版复测；「kore ready」用 healthz 替代。 | 否（同版复测即可闭合） |
| 5 | 兼容 | **部分** | 10 发行版容器冒烟 10/10 + arm64 QEMU 仿真 PASS（`compat-matrix-smoke-r3.md:13-32`）；10 发行版真机 / arm64 真机 / CI 矩阵未证（`v10-host-evidence.md:301,314-316`）。 | 是 |
| 6 | 安全 | **部分** | 红队 6 项 PASS 有独立验收（`api-security-redteam-verification.md:14-19,113-121`）、`ss -tnp` 快照 kored ESTAB=0（`v10-host-evidence.md:242-263`）；SELinux/AppArmor 拦截用例缺、主实例 state.db 独占导致审计记录未取证（同文件 :307-310,317）。 | 是 |
| 7 | 运维闭环 | **部分** | 五步链真跑但装运行时跳过、证书自签替代非 ACME（`e2e-golden.md:9-14,223-227`）；生产 CA 受阻（`PARITY-GAP.md:80`）；DR 45/45 另有证据（`backup-dr-live.md:8,151-157`）。 | 是 |
| 8 | 开放 | **已证（回写已闭合）** | 干净 clone `make check` exit 0（`clean-clone-gate-fix-verification.md:8,60-113`）、断网 sha 一致安装 HTTP 200（`g28-appdeploy-discover-maturity.md:24-32`）、篡改包 sha 不符 exit 2 拒装（`sig-retire-verification.md:33-47`）三项均有命令 + 退出码 + 输出；`--offline-dir` 旧表述已按 ADR-0063/0067 回写（`offline-dir-doc-drift-round23.md:1-105`，commit `c66ab3d`）。 | 否 |
| 9 | 不做 | **已证** | `g11-nongoal-gate-round23.md:22-41` 给出「6/6 无例外批准」gate 输出 + 真实拦截记录；`PARITY-GAP.md:91-102` 六项清单与理由齐。文档核查口径，非运行期。 | 否 |

> 合计：**已证 3 类（功能 / 开放 / 不做）、部分 6 类、未证 0 类**。无「未证」不等于可打 v1.0.0：`V1-GOALS.md:79` 要求「全部取证项通过且无 P0 未关」，质量 / 资源 / 兼容 / 安全 / 运维五类仍有可复核缺口（其中质量阻断为环境性且修法在途）。

## 2. 逐类证据表（§2 必需证据 → 当前证据 → 缺口 → 判定）

| # | 类 | §2 必需证据 | 当前证据路径 + line（命令 / 退出码 / 输出） | 缺口 / 注记 | 判定 |
| --- | --- | --- | --- | --- | --- |
| 1 | 功能 | 21 仓库商店安装/卸载记录 + FEATURE-PARITY 每行状态，无空行 / 无「规划中」 | `.agents/verify/install-uninstall-smoke.md:14-20,41-70,74-90`：24×`install --package --sha256` exit 0、GET/enable/disable/uninstall 24×200、重启后 count=0；`store-e2e-2026-11-24.md:8-13,81-104,164-176`：登录态 `POST /store/install` HTTP 200 + 独立 sha256 一致；`docs/PARITY-GAP.md:23-48`：22/22 能力域逐行 file:line；`g28-appdeploy-discover-maturity.md:24-32` / `g28-dns-container-engine-ui.md:21-22`：离线 sha 一致后安装 200；本轮 `bash scripts/validate-index.sh` exit 0（27 条 schema/sha/版本唯一 + ed25519 验签，见 §2.1） | 口径漂移：目标书「21 仓」→ 证据 24 仓 → 当前索引 27 条；27 条全量安装/卸载未按当前 HEAD 复跑。FEATURE-PARITY 122 行表无空单元格，「规划中」仅出现在 :18 的规则说明而非状态单元格（本轮只读解析）。覆盖为超集，gate 文本未回写。 | 已证 |
| 2 | 质量 | 18 个生产级仓 `tests/fault/` 四类用例 + CI 链接；18/18 绿 | `g18-presets-round23.md:12-19,43-63`：`presets-check: 8 pass, 21 warn, 0 fail`，exit 0，判据② PASS 26 / 不通过 0（40.2s）、判据① PASS 26 / 0（26.7s）、depth 27 条 0 不一致；`store-check: 27 pass, 0 fail, 28 warn` exit 0；`docs/PARITY-GAP.md:53-54`：24/24 双目录 + 判据①② 23/23；`scripts/fault-synthetic-pending.txt:1-13,22-42`：合成债登记（期限 v1.1）；`post-fix-gate-mem-round23d.md:15-16,53-59,61-77`：`make check` 21 段 19 PASS / 第 18 段 FAIL / 第 20 段 WARN，原文 `open …/@v/v0.6.2.lock: read-only file system`、`[setup failed]`、`-race 真跑通过 26 仓` | **第 18 段 race FAIL = 环境性**（共享 GOMODCACHE 只读 + 缺 pluginapi v0.6.2；非数据竞争 / 非编译错误 / 非代码失败），**修法在途（race-gate-check.sh 缓存回退，可照 `scripts/presets-check.sh:84-119` 的 GOCACHE/GOPATH/GOMODCACHE 可写回退模式）**；第 20 段 A1 `waf` 的 e2e 失败根因未定性（WARN 级）；合成注入 21 条仍挂 v1.1；CI 链接未接（`QUALITY-GATES.md:327-329` / `v10-host-evidence.md:316`）。不以环境性 FAIL 判为代码失败。 | 部分 |
| 3 | 资源 | `make mem` / `idle` / `budget-check` 输出，全部在阈值内、60s 中位 | `v10-measure-round23.md:29-51`（mem exit 2，16480 > 红线 16384；idle exit 0，CPU 0ms/60s、线程 15、fd 16、出站 0；budget-check exit 2）；`v10-mem-fresh-round23b.md:7,42-99,131-143`（fresh 16424 / 16712 双越线；smaps：二进制 file-backed 9.13 MiB + Go 堆 4.54 MiB + 运行时元数据 2.23 MiB）；`v10-mem-ab-round23c.md:12-20,88-99,125-136`（A/B 全表，最优单跑 15480，无配置 ≥1 MiB 余量）；`post-fix-gate-mem-round23d.md:17-20,106-134,150-158`（修复后 11/11 启动；m8 3/3 最差 +580、g30 3/3 最差 +254、默认 1/3 越线；`RssFile 9784–10040`）；`fd-hygiene-gogc-round23.md:11-18,153-170`（20/20 启动修复）；`ADR-0016:14-27,56-58`；`v10-host-evidence.md:305-306`（cgroup 无限额） | 红线「全部在阈值内」不成立：默认档 16816 越线，m8/g30 的最差余量仅 +580/+254 KiB（跨运行波动 58–864 KiB）；`RssFile` 单项 > 8192 KiB → 8 MiB 目标数学上不可由 GC 调参达到，属设计层（G-22）；主实例 cgroup memory.max=max；第 3 常驻插件 / 合计预算未证。按 ADR-0016 目标不判未完成，但 §2「全部在阈值内」未满足。 | 部分 |
| 4 | 性能 | 冷启动 20 次 p95 + 启动到就绪 + API p95；300/1000/50 ms，SLO 超时须记录 | `v10-measure-round23.md:130-159,161-171`：20 次冷启原始值 → p95 **83 ms**（≤300）；21 样本启动→healthz 200 → p95 **43 ms**（≤1000）；API 200 连打 → p95 **0.506 ms**（≤50）；三项 20/20、21/21、200/200 HTTP 200，原始数据在 `.tmp/kore-v10-measure/artifacts/` | 数值达标但基线为 `53e34a5` / `b2365f42`；当前代码 HEAD `8a7a303` 含 fd-hygiene 变更，修复后二进制 `c2b8d2a8`（`post-fix-gate-mem-round23d.md:7`）未同版复测；`kore ready` 子命令不存在，改测进程启动→healthz（`v10-measure-round23.md:179`）。 | 部分 |
| 5 | 兼容 | CI 发行版矩阵 10 行 + `make compat-info`；10/10，amd64 必过、arm64 按 M2 门禁 | `compat-matrix-smoke-r3.md:13-32,194-416,445-510`：10 发行版 `version` + `serve/healthz` 10/10 PASS（alpine 需 `apk add shadow` 前置，默认镜像 exit 6），arm64 QEMU 仿真 PASS（非真机）；`post-fix-gate-mem-round23d.md:55`：交叉编译五目标全通过 exit 0（18557ms）；`v10-host-evidence.md:301-305`：systemd / 自启 / cgroup2 已证；`QUALITY-GATES.md:35`：G-16 真编译口径 | 10 行跨两个二进制 sha、基线 0.1.14（当前 0.1.16）；真机 10 行 / arm64 真机 / CI 接入未证（`v10-host-evidence.md:314-316`）；`make compat-info` 本轮未重跑（既有 exit 0 证据）。 | 部分 |
| 6 | 安全 | 审计报告 + `ss -tnp` 空 + 策略拦截用例；三项无例外 | `api-security-redteam-verification.md:14-19,44-59,113-121`（6 项 PASS，三条红线未触发，14 个只读重放吻合）；`security-redteam-r26.md:196-221` + `security-r26-verification.md:13-33,65-76`（六场景 0 可利用缺陷，5 条边界如实登记）；`v10-host-evidence.md:242-263`（`ss -tnp` exit 0 / grep kored exit 1，kored 及插件 ESTAB=0，8787 LISTEN 归属 kored反证快照有效）；`docs/SECURITY.md:351-357`（出站约束） | `ss` 是瞬时快照，非 60s `make idle` 口径；SELinux disabled / AppArmor 无 kore profile，拦截用例未验（`v10-host-evidence.md:307-308,317`）；主实例 state.db 独占 → `kored audit` exit 4，审计记录未取证（:288-293,310）。 | 部分 |
| 7 | 运维闭环 | 端到端五步脚本输出，一次跑通 + 失败错误可读性 | `e2e-golden.md:9-14,28-46,223-227`：装插件 PASS / 装运行时跳过 / 建站 PASS / 签证书自签替代 / 真实 curl 200 + HTML body + `Server: nginx/1.31.9`；`backup-dr-live.md:8,151-157`：DR 45/45 PASS（create→毁状态→restore→重启→逐字节）；`PARITY-GAP.md:80`：mock CA PASS / 生产 CA 受阻 | 五步中两步为跳过或替代，非原文「一次跑通」；生产 CA 需真实域名 + DNS 控制 + provider token + 公网 IPv4/80（当前 198.18.x 代理层）；DR 是隔离实例模拟状态丢失，非真实硬件故障。 | 部分 |
| 8 | 开放 | 干净目录构建日志 + 断网安装日志 + 篡改拒绝日志，三项均有输出 | `clean-clone-gate-fix-verification.md:8,47-55,60-113`：`git clone --no-local file://…` + `GOWORK=off GOPROXY=off make check` exit 0 / `[OK] 门禁全部通过`；`sig-retire-verification.md:33-47,49-60`：黑盒 A–G 7/7，缺/非法 `--sha256` exit 2、摘要不符 exit 2（`ErrChecksum`）；`g28-appdeploy-discover-maturity.md:24-32` / `g28-engine-install-ui.md:20-24`：离线 sha 一致后 `POST /store/install` HTTP 200；`docs/SECURITY.md:356` + `ADR-0063:69-96,217,230` + `ADR-0067:49,74` + `offline-dir-doc-drift-round23.md:1-105`：实际入口 = `--package --sha256` / `--scenario` 离线批量，`--offline-dir` 未实现且已回写 | 旧表述漂移已闭合（回写报告落盘 + commit c66ab3d；本 verifier 未读被并行回写行）。三条判据均有命令 + 退出码 + 输出；干净 clone / 篡改证据快照早于当前代码 HEAD，当前 HEAD 只复跑了索引校验（见 A 组第 5 项，非阻断）。 | 已证 |
| 9 | 不做 | G-11 拦截记录，6 项均无例外批准 | `g11-nongoal-gate-round23.md:22-41`：grep 与台账核查 → **6/6 无例外批准**，无特批 / 豁免；反向拦截 `ADR-0057:25,59,107,178`、`0056:50,66`、`0043:109,175,205`、LOG 2026-11-28 DB 主从 / 2026-11-24 i18n；`PARITY-GAP.md:91-102`：6 项清单 + 理由 + 延伸不做 | 文档核查口径，非运行期拦截；若存在未提 G-11 而实质绕过非目标的提案，该 grep 方法发现不了。建议打 tag 前重跑一次归档（gate 输出已补齐，round17 缺口已闭合）。 | 已证 |

### 2.1 本轮 verifier 亲自执行的只读命令（失败不重试）

| 命令 | 退出码 | 关键输出 | 用途 |
| --- | --- | --- | --- |
| `cd kore-pl/kore-plugins && bash scripts/validate-index.sh` | **0** | `[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（27 条）`；`[OK] ed25519 签名验证通过（内置公钥）`；`[OK] 索引校验全部通过` | 功能 / 开放：当前工作树索引信任根有效 |
| `cd kore-pl/kore && git rev-parse HEAD && git log -3 --oneline` | 0 | `c66ab3d… / 8a7a303… / 53e34a5…` | 钉住报告 HEAD 与证据基线 |
| `cd kore-pl/kore && python3 <FEATURE-PARITY 表格解析>` | 0 | `table rows: 122 rows with empty cells: 0`；「规划中」仅 :18 规则行 | 功能：无空行 / 无规划中状态 |
| `cd kore-pl/kore && git status --short -- docs/V1-GOALS.md docs/SCENARIOS.md` | 0 | 空（并行回写已提交，两份文档干净） | 开放：回写已落盘佐证 |

> 本轮未跑耗时门禁、未跑 `KORE_REAL_FAULT`、未写除本报告外任何文件；所有判定来自逐份读证据文件 + 上表只读复跑。

## 3. 相对 round17 的变化清单

| 类 | round17 判定 | round23 判定 | 变化 |
| --- | --- | --- | --- |
| 功能 | 已证 | 已证 | 保持；新增缺口：当前索引 27 条 vs 安装证据 24 仓（本轮 `validate-index.sh` exit 0 只证索引，不证 27 仓全量安装）。 |
| 质量 | 部分 | 部分 | **阻断点转移**：round17 `presets-check` 只读 GOCACHE 10 fail → 本轮可写 GOCACHE 0 fail / 判据①② 26/26；当前 `make check` 唯一阻断 FAIL 转到第 18 段 race（共享 `GOMODCACHE` 只读 + 缺 pluginapi v0.6.2，**环境性、修法在途：race-gate-check.sh 缓存回退**）。**新增缺口**：第 20 段 A1 `waf` e2e FAIL 未定性；CI 链接仍未接。 |
| 资源 | 部分 | 部分 | 证据量级显著提升：round17 未跑 `make idle` → 本轮 idle exit 0（CPU 0ms/60s）；fresh 双实例、A/B 全表、修复后 11/11 启动齐备。**新增缺口**：修复后默认档 1/3 越线；m8/g30 最差余量仅 +580/+254 KiB；`RssFile` 证明 8 MiB 目标不可由调参达到（round17 未定位到这一结构原因）。 |
| 性能 | 部分 | 部分 | round17 三项来自 2026-11-22/28 旧口径 → 本轮 `0.1.16` 同版 20 次冷启 + 就绪 + API p95 三项达标。**新增缺口**：fd-hygiene 修复在性能采样之后，当前代码 HEAD 未同版复测。 |
| 兼容 | 部分 | 部分 | 无实质变化；10 发行版真机 / arm64 真机 / CI 三项外部阻断未动。 |
| 安全 | 部分 | 部分 | 红队证据更新到 round26 + 独立验收；ss 快照仍有，SELinux/AppArmor 与审计记录缺口未动。 |
| 运维闭环 | 部分 | 部分 | DR 从 round17 的「45/45 另有证据」补到本报告逐条闭环；生产 CA 与五步中两步替代未动。 |
| 开放 | 部分 | **已证（回写已闭合）** | round17 缺口「V1-GOALS:69 点名的 `--offline-dir` 不存在且无对应日志」已闭环：回写报告落盘（commit c66ab3d），ADR-0063 §2.4 / :217 / :230 + ADR-0067 :49 / :74 + `SECURITY.md:356` 给出真实入口与复审条件；LOG 已有裁决留痕（`offline-dir-doc-drift-round23.md:17`）。 |
| 不做 | 部分 | **已证** | round17「缺一份 6/6 无例外批准 gate 输出」已由 `g11-nongoal-gate-round23.md` 补齐。 |

## 4. 阻断 v1.0 的精确缺口清单

### A. 本机可自主完成（后续检查点可做，本 verifier 未做；不触碰主实例运行态）

1. **关闭第 18 段 race 阻断**：等 lead 的 `scripts/race-gate-check.sh` 缓存回退修法（照 `scripts/presets-check.sh:84-119` 的 GOCACHE / GOPATH / GOMODCACHE 可写回退模式）落盘后复跑 `make check`，贴命令 + 退出码 + 全部 PASS/FAIL 原文；若仍 FAIL 再按剩余原文定位真实缺类并回派原 owner。**当前失败定性为环境性，不是代码失败**（`post-fix-gate-mem-round23d.md:61-79`）。
2. **第 20 段 A1 `waf` 根因**：`tests/e2e` FAIL 只有 `FAIL … 0.196s` 聚合行，需在插件仓复跑取用例原文并定性（`post-fix-gate-mem-round23d.md:84-92,164`）。
3. **性能同版复测**：用 fd 修复后二进制（`c2b8d2a8`）在隔离实例重跑 20 次冷启 p95 + 启动→就绪 + API p95，替代 `53e34a5` / `b2365f42` 口径。
4. **功能口径对齐**：对当前 27 条索引做一次全量安装→注册→启停→卸载复跑，或写一份「24 仓证据 + 3 仓新增」的覆盖说明，消除 21→24→27 漂移。
5. **开放证据同版复核**：当前 HEAD 上重跑一次干净 clone `make check` 与篡改包拒装黑盒（既有证据分别在 `80c08bd` / `06a94ac` 快照）。
6. **G-11 tag 前重跑**：按 `g11-nongoal-gate-round23.md:41` 的自述，在打 `v1.0.0` tag 前重跑一次 6/6 核查并归档。
7. **红线稳健性补采**：若要把「低于 16 MiB」升级为「≥1 MiB 余量」，需固定分布（多轮 60 点）并走设计层（二进制 / embed / 运行时结构）或新 ADR；按 ADR-0016 目标不阻断，属目标项而非 gate 硬阻断点。

### B. 需用户授权 / 外部条件（本 verifier 一律未执行）

| # | 缺口 | 依据 | 需要什么 |
| --- | --- | --- | --- |
| 1 | **6 个缺 tag 补推** | `release-backfill-round23.md:63-76`：firewall v0.5.0 / service v0.2.0 / ssh-guard v0.7.0 / sysconfig v0.3.0（Gitea 4）+ site v0.7.0 / v0.8.0（GitHub 2），远端无 tag 故未建 release | 对端 tag 推送授权（远端写）；本次不改 tag |
| 2 | **Gitee release 补齐 + prune** | 同报告 :86-122：3 仓 HTTP 404、release 数落后；`prune 属破坏性，需另行授权`（`gitee-release-prune.md` / `docs/GITEE-MIRROR.md`） | GITEA_TOKEN / Gitee token + 破坏性 prune 授权（先 `--dry-run`） |
| 3 | **生产 CA / 公网域名** | `PARITY-GAP.md:80`：仅独立 mock CA 真签发 PASS，生产 CA 受四类外部资源限制（真实域名 + DNS 控制、provider token、公网 IPv4 + 80 入站、非代理层出网） | 域名 / DNS 控制权 / provider token / 公网入站；当前 198.18.x 代理层 |
| 4 | **10 发行版真机** | `v10-host-evidence.md:314` / `compat-matrix-smoke-r3.md:501-503`：容器共享宿主内核，PID 1 为 sh、无 systemd，不可外推 | 每发行版自带内核 + systemd + 真文件系统 |
| 5 | **arm64 真机** | `v10-host-evidence.md:315` / `compat-matrix-smoke-r3.md:445-482`：现有 PASS 是 qemu-aarch64 用户态仿真 | arm64 真机（含 systemd / cgroup / MAC 行为） |
| 6 | **CI 接入** | `v10-host-evidence.md:316` / `QUALITY-GATES.md:327-329`：手动冒烟未接 CI，Gitea Actions 服务端启用 / act_runner 注册未验证 | Gitea Actions 启用 + act_runner 注册 + 仓库 workflow 权限 |
| 7 | **生产 cgroup 限额** | `v10-host-evidence.md:306,318`：`memory.max=max`，无 `/sys/fs/cgroup/kore`；已有 OOM 证据均为隔离 scope | 受委派环境创建 `kore.slice/<id>.slice` 并实测 `memory.max/high` |
| 8 | **MAC 拦截用例** | `v10-host-evidence.md:307-308,317`：本机 SELinux disabled、AppArmor 无 kore profile；拦截用例与可读错误未验 | SELinux enforcing 真机 + AppArmor profile 下发 + 审计记录 |
| 9 | **ssh-guard 真写宿主** | `PARITY-GAP.md:88`：`apply-hardening` / `rollback-hardening` 有隔离验收，真写 `/etc/ssh` + reload 未执行 | 用户明确授权写宿主 `/etc/ssh` 并 reload |
| 10 | **初始管理员口令是否轮换** | `ADR-0055:126`：凭据是一次性交付载体，「升级重装不该让它复活或轮换」；是否需要主动轮换属运行态变更 | 用户裁决 + 运行态写授权（本轮未碰 `.kore-local*`） |
| 11 | **主实例审计记录 / 60s idle 完整取证** | `v10-host-evidence.md:288-293,310,319`：state.db 被运行进程独占，`kored audit` exit 4；60s idle 在本机未跑 | 不占用主实例 state.db 的隔离实例运行环境（本轮写域禁止） |

## 5. 诚实边界

### 5.1 文档核查口径，不是运行期

- 不做类「6/6 无例外批准」是 grep + 决策台账核查（`g11-nongoal-gate-round23.md:41` 自述），**不代表运行期真的拦截了每个提案**；未提 G-11 而实质绕过的提案该方法发现不了。
- 开放类的「已回写」是文档事实（`offline-dir-doc-drift-round23.md:1-105` + commit c66ab3d）；本 verifier 按任务约束未读取 V1-GOALS:69 / SCENARIOS.md 相关行，判定依据为 round17 开放行 + `SECURITY.md:356` + ADR-0063 / 0067 + 回写报告。
- 功能域表 22/22 与 FEATURE-PARITY 无空单元格是 file:line / 表格解析口径；24 仓安装卸载是 2026-11-30 隔离实例真跑，不是本轮当前 HEAD 重跑。
- 兼容 / 安全 / 运维的多数结论来自既有报告（本轮逐份读，未重跑）；只有 §2.1 四条只读命令是本轮亲跑。

### 5.2 单轮采样与噪声

- 内存：60 点中位数受跨运行波动影响（修复后默认档跨运行极差 864 KiB，m8 仅 128 KiB、g30 58 KiB，`post-fix-gate-mem-round23d.md:127-134`）；+580 / +254 KiB 的「最差余量」只代表本轮样本，不能外推为长期稳健。
- 性能：83 / 43 / 0.506 ms 是单轮 p95（20 / 21 / 200 样本），`curl %{time_total}` 与容器启动计时受宿主负载影响；原报告已记录「SLO 超时须记录」，本轮无超时样本。
- `ss -tnp` ESTAB=0 是 16:20 CST 瞬时快照，不是 60s 采样；宿主其余 450 条 ESTAB 属其它服务（`v10-host-evidence.md:263`）。
- 容器冒烟 199–210 ms / arm64 仿真 1500 ms 是容器与 QEMU 口径，**不能当作发行版真机性能**。
- 发版 / Gitee 盘点数字是 2026-12-08 快照（`release-backfill-round23.md:3,86-122`），未在本轮重新查询远端。

### 5.3 未验证项逐条（不得按通过引用）

1. 当前代码 HEAD（`8a7a303` / 文档 HEAD `c66ab3d`）的 `make check` 全量未由本 verifier 复跑；19 PASS / 18 FAIL / 20 WARN 分段来自 `post-fix-gate-mem-round23d.md`。
2. 第 18 段在缓存可写后是否真绿未证（修法在途）；第 20 段 A1 `waf` 根因未证。
3. 27 条索引的全量安装 / 卸载在当前 HEAD 未证（证据为 24 仓）。
4. 性能三项在 fd-hygiene 修复后二进制未复测；`kore ready` 子命令不存在，用 healthz 代替。
5. 10 发行版真机、arm64 真机、CI 接入未证；`make compat-info` 本轮未重跑。
6. SELinux enforcing / AppArmor kore profile 拦截用例与审计记录未证。
7. 生产 CA / 公网可信链未证；`e2e-golden` 的证书步骤是自签替代。
8. 生产 cgroup 硬限额、第 3 常驻插件 / 合计预算未证。
9. ssh-guard 真写宿主、初始管理员口令是否轮换、6 个缺 tag 补推、Gitee prune 均未执行。
10. 合成注入 21 条仍登记在 `fault-synthetic-pending.txt`（期限 v1.1）；本轮未跑 `KORE_REAL_FAULT`，未把登记当成真实注入已验。
11. 干净 clone / 篡改拒装的当前 HEAD 同版复跑未做（既有证据快照较早）。
12. 本轮未验证任何跨发行版 / 跨架构的运行期行为，未把容器结果外推为真机结论。

## 6. 附

- **本轮 HEAD**：`c66ab3df325b29c8808474eb5638379f11bff515`（`git rev-parse HEAD` exit 0）；代码基线 `8a7a303b4f77ddc247f838f8281347a37c7d4944`；性能证据基线 `53e34a5352157302faaa9dee0d16595930a78d5f`。索引仓工作树 27 条，本轮 `validate-index.sh` exit 0；索引仓 HEAD 未在报告里重新钉（g18 报告基线 `01dc8bc`）。
- **报告生成时间**：2026-12-11T23:08:34+08:00 CST（Asia/Shanghai）。
- **只读声明**：本轮唯一写入为 `kore/.agents/verify/v10-gate-status-round23.md`；未改代码 / 文档 / 配置 / 运行态，未提交、未 push；未碰 8787（`.kore-local*`、`kore.service`、`bin/kored`）；未跑 `KORE_REAL_FAULT`；未打印任何凭据。所有命令均为有界只读命令，失败项未重试同一命令。
