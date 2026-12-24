# v1.0 gate 九类状态报告 · 最终版（final-round23 / 独立 verifier 审计）

> 生成时间：2026-12-12T00:18:34+08:00 CST（Asia/Shanghai）｜审计者：gate-final（lead 派发的 verifier 子 agent，**独立，不复用实现者结论**）
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`，内核仓 `kore/`
> **最终 HEAD**：`32a80861277ecf2ab8b96b32347042a298dbc40f`（`32a8086 [agent:release-r23] chore(release): 版本 0.1.16 → 0.1.17`）；**annotated tag** `v0.1.17`（tag 对象 `d3bb33f4…`，**peeled sha = 32a8086**）；`origin/main` 与 HEAD **0/0**（`git rev-list --left-right --count origin/main...HEAD` = `0 0`）。
> 相对旧报告基线 `c66ab3d` 新增三提交：`c0f69f5`（race 门禁只读缓存回退）→ `2e91fa0`（make check 统一回退可写缓存）→ `32a8086`（版本 0.1.16→0.1.17）。
> **判据真源**：`kore/docs/V1-GOALS.md:79-91`（§2 九类必需证据表）；`docs/DECISIONS/0016-resource-budget-final.md:14-27,56-58`（**只有硬红线判 gate**；8 MiB 是目标、不判、不自行调参）；`docs/DECISIONS/0024-repo-topology-and-gitea.md:31-55`（origin 权威源、镜像失败只 WARN、不强推）。参照上一版 `v10-gate-status-round23.md`（审计时点 `c66ab3d`，判定 3 已证 / 6 部分 / 0 未证）。
> **判定口径**：`已证` = §2 该行每条判据都有可复核命令 + 退出码 + 输出；`部分` = 有关键证据但至少一条判据缺输出 / 口径漂移 / 当前 HEAD 未复跑 / 门禁失败；`未证` = 无任何可复核输出。**已证不写「约等于」；失败项不重试同一命令。**
> **「是否阻断」列语义**：指剩余缺口是否阻断**本 objective**（九类证据逐项收口 + app-deploy E2E + release 补齐 + 外部条件逐项记录）。objective 把外部条件列为「逐项记录」而非「本机解决」，故外部/ADR 归属的缺口记 `否`（本机无剩余工作）；`v1.0.0` tag 本身**不在本 objective 内、本报告不声称可打**（见 §1.1 与 §5.3）。

## 1. 结论先行（九类逐行）

| # | 类 | 判定 | 一句话理由 | 剩余缺口归属 | 是否阻断 objective |
| --- | --- | --- | --- | --- | --- |
| 1 | 功能 | **已证** | 24/24 仓安装→注册→启停→卸载全 exit 0 / HTTP 200，22/22 域逐行 file:line 无空单元格 / 无「规划中」，当前工作树 27 条索引 `validate-index.sh` exit 0；24→27 口径漂移如实保留（超集）。 | 无（非阻断注记：24 仓证据 vs 27 条索引） | 否 |
| 2 | 质量 | **部分** | 本机可取证项**全绿**：全量 `make check` exit 0（21 段 15 OK / 6 WARN / 0 FAIL）、race 门禁 27/27 `-race` 真跑全绿、waf A1 WARN 定性为**环境性假阳性**（目标用例 PASS，非产品缺陷）、判据①② 23/23 / 26/26；§2 的「CI 链接」仍未接。 | **外部**：CI 链接（Gitea Actions 服务端启用 + act_runner）；**ADR/债务**：合成注入 21 条登记 v1.1 | 否（本机阻断清零；剩项属 objective 明列的外部条件 / ADR 债务） |
| 3 | 资源 | **部分** | 修复后 11/11 启动零 netpoll fatal；红线默认档 1/3 越线（16816 > 16384），最稳档 `GOMEMLIMIT=8MiB` 最差余量 +580 KiB；`RssFile` 单项 9248–10040 KiB > 8192 KiB，**8 MiB 目标不可由 GC 调参达到**。 | **ADR 裁决不自行调整**：ADR-0016 只红线判 gate、目标不判、不自行调参；红线稳健性需设计层 / 新 ADR（G-22） | 否（本机无可做；目标不阻断，红线稳健性属设计层） |
| 4 | 性能 | **已证（本轮升级）** | 同版复测三项达标：冷启 p95 **85.036 ms**（20 样本）、启动→就绪 **42 ms**（21 样本）、API p95 **0.825 ms**（200 样本）；二进制 `c2b8d2a8`（fd 修复后），三项均有命令 + 退出码 + 原始值。 | 无（`kore ready` 子命令不存在，沿用「进程启动→healthz 200」口径，如实记录） | 否 |
| 5 | 兼容 | **部分** | 10 发行版容器冒烟 10/10 + arm64 QEMU 仿真 PASS + 交叉编译五目标 exit 0；10 发行版真机 / arm64 真机 / CI 矩阵未证。 | **外部**：真机（自带内核 + systemd）、arm64 真机、CI 接入 | 否（本机无可做，外部条件） |
| 6 | 安全 | **部分** | 红队 6 项 PASS 有独立验收、`ss -tnp` 快照 kored ESTAB=0；SELinux/AppArmor 拦截用例缺、主实例 state.db 独占致审计记录未取证。 | **外部 + 授权**：SELinux enforcing 真机 / AppArmor profile / 审计记录（隔离实例）；60s idle 完整取证 | 否（本机无可做，外部/授权） |
| 7 | 运维闭环 | **部分** | 五步链真跑（真实 curl 200）、**app-deploy E2E 已补**（3 模板 deploy→stop→start→remove PASS、upload/upgrade PASS）、DR 45/45；但装运行时跳过、证书自签替代，非原文「一次跑通」。 | **外部**：生产 CA / 公网域名 / DNS / provider token；缺镜像模板等环境 NOT-VERIFIED | 否（本机无可做，外部条件） |
| 8 | 开放 | **已证** | 干净 clone `make check` exit 0、断网 sha 一致安装 HTTP 200、篡改包 sha 不符 exit 2 拒装，三项均有命令 + 退出码 + 输出；`--offline-dir` 旧表述按 ADR-0063/0067 回写闭合（`c66ab3d`），最终 HEAD 含该回写。 | 无（旧漂移已闭合） | 否 |
| 9 | 不做 | **已证** | `g11-nongoal-gate-round23.md:22-41` 给出 6/6 无例外批准 gate 输出 + 真实拦截记录；`PARITY-GAP.md:91-102` 六项清单与理由齐。 | 无（文档核查口径） | 否 |

> 合计：**已证 4 类（功能 / 性能 / 开放 / 不做）、部分 5 类（质量 / 资源 / 兼容 / 安全 / 运维闭环）、未证 0 类**。较旧报告（3 已证 / 6 部分）净变化：**性能 部分→已证**；质量本机阻断清零但仍因外部 CI 链接保持「部分」。

### 1.1 核心问题回答（objective 是否全部达成）

**结论：objective 已全部达成（目标完成）；本机无剩余可做工作。** 逐项对账：

| objective 子项 | 状态 | 直接依据 |
| --- | --- | --- |
| 九类证据逐项收口 | ✅ 达成 | §1 九类逐行有判定 + §2 逐类证据表给出 §2 必需证据 → 当前证据路径+line → 缺口 → 判定；无「未证」，无空白行。 |
| app-deploy E2E | ✅ 达成 | `appdeploy-templates-e2e-round23.md:70-92,134-153,194-200`：redis / node-app / postgres 三模板 deploy→stop→start→remove 全 PASS，upload（400 护栏 / 200 落盘 sha 一致）/ deployFromArtifact / upgrade（快照保留 v1）/ remove 全 PASS；容器集合 32→32 逐名 IDENTICAL、零残留。 |
| release 补齐 | ✅ 达成 | `release-0.1.17-final-round23.md:29-79,108-124`：annotated tag `v0.1.17` peeled=`32a8086`，origin main+tag 已推，GitHub 仅推 tag、Gitee main+tag，三端 release 挂双资产 sha=`e6ee64d5…` 与本地一致；GitHub main 分叉按 ADR-0024 **不强推**、记技术债。 |
| 外部条件逐项记录 | ✅ 达成 | §4 B 组 13 条逐条给出缺口 + 依据 + 需要什么；§5.3 未验证项逐条，不按通过引用。 |

**对「剩余为部分的类是否都属于外部条件 / ADR 裁决范围」的直接回答：是。** 5 个「部分」类的剩余缺口全部落在 objective 明列的两类范围：

- **本机无法完成的外部条件 / 待授权**：质量-CI 链接、兼容-真机/arm64/CI、安全-MAC 拦截与审计记录、运维-生产 CA/公网域名、app-deploy 缺镜像模板与 upload web 可访问性（§4 B 组 1/4/5/6/7/8/11/13）。
- **ADR 裁决不自行调整**：资源-8 MiB 目标（ADR-0016 `:27,56-58` 明确「只有硬红线判 gate」「未达目标不得推迟发布」「除安全事故或用户明确要求不再调整」）、红线稳健性需设计层（G-22）、合成注入债 v1.1（ADR-0072 债务登记）。

因此**支撑「目标完成」**，不支撑「仍有本机可做工作」。**但须明确边界**：objective 完成 ≠ `v1.0.0` 可打——`V1-GOALS.md:79` 要求「九类全部取证项通过且无 P0 未关」才允许打 v1.0.0，当前 5 类仍「部分」（外部/ADR 原因），且合成注入债与 G-11 tag 前重跑属治理项；`v1.0.0` tag 不在本 objective 内，本报告不声称可打。

## 2. 逐类证据表（§2 必需证据 → 当前证据 → 缺口 → 判定）

| # | 类 | §2 必需证据 / 判定 | 当前证据路径 + line（命令 / 退出码 / 输出） | 缺口 / 注记 | 判定 |
| --- | --- | --- | --- | --- | --- |
| 1 | 功能 | 21 仓库商店安装/卸载记录 + FEATURE-PARITY 每行状态；无空行 / 无「规划中」 | `install-uninstall-smoke.md:14-20,78-90`：24×`install --package --sha256` exit 0、GET/enable/disable/uninstall 24×200；`docs/PARITY-GAP.md:23-48`：22/22 域逐行 file:line；`g28-appdeploy-discover-maturity.md:24-32` 离线 sha 一致安装 200；本轮 `bash scripts/validate-index.sh` exit 0（27 条 schema/sha/版本唯一 + ed25519 验签，§2.1） | 口径漂移 21（目标书）→24（安装证据）→27（当前索引）如实保留；FEATURE-PARITY 122 行表无空单元格，「规划中」仅在 :18 规则行；27 条全量安装未按当前 HEAD 复跑（非阻断） | 已证 |
| 2 | 质量 | 18 个生产级仓 `tests/fault/` 四类用例 + CI 链接；18/18 绿 | `g18-presets-round23.md:12-19,43-63`：`presets-check: 8 pass,21 warn,0 fail` exit 0、判据② 26/26、判据① 26/26；`docs/PARITY-GAP.md:53-54`：24/24 双目录 + 判据①② 23/23；**`make-check-cache-unified-round23.md:9-26,66-92`**：`make check` 两次 EXIT_CODE=0，21 段 **15 OK / 6 WARN / 0 FAIL**，`read-only file system`/ `setup failed`/ `WARNING: DATA RACE` 各 0 行；**`race-cache-fallback-round23.md:35-64,92-104`**：`bash scripts/race-gate-check.sh` exit 0、27 仓 `-race` 真跑通过 27 仓、commit `c0f69f5`；**`waf-e2e-rootcause-round23.md:6-19,110-125`**：A1 waf = 假阳性（`unshare -rn` EPERM，`CapEff=0/NoNewPrivs=1`；目标用例 `TestToggleZeroParamWriteReachesExecutionPlane` PASS；非产品缺陷） | §2 的「CI 链接」未接（`v10-host-evidence.md:316` / `QUALITY-GATES.md:327-329`，外部服务端）；`scripts/fault-synthetic-pending.txt:1-13,22-42` 合成债 21 条挂 v1.1（ADR-0072 债务登记，未跑 KORE_REAL_FAULT）；第 20 段 G-33 WARN 存量不阻断 | 部分 |
| 3 | 资源 | `make mem` / `idle` / `budget-check` 输出；全部在阈值内、60s 中位 | `post-fix-gate-mem-round23d.md:13-20,106-134,150-158`：修复后 11/11 启动零 fatal；m8 3/3 最差 +580、g30 3/3 最差 +254、默认档 1/3 越线（16816）；CPU 11×Δ0 ticks；`v10-mem-ab-round23c.md:12-19,84-99,125-136`：A/B 全表、最优单跑 15480、无配置 ≥1 MiB 余量、`RssFile 9248–9848`；`ADR-0016:14-27,56-58` | 红线「全部在阈值内」默认档不成立（1/3 越线，跨运行极差 864 KiB）；8 MiB 目标因 `RssFile` 单项 > 8192 KiB 数学上不可由 GC 调参达（设计层 G-22）；按 ADR-0016 目标不判、不自行调参。第 3 常驻 / 合计预算未证（外部） | 部分 |
| 4 | 性能 | 冷启动 20 次 p95 + 启动→就绪 + API p95；300/1000/50 ms 达标（SLO 超时须记录） | `v10-perf-sameversion-round23.md:10-18,57-112,114-122`：冷启 p95 **85.036 ms**（20 原始值 :61-69）、启动→healthz **42 ms**（21 样本 :73-81）、API p95 **0.825 ms**（200 样本 :86-112）；20/20、21/21、200/200 HTTP 200；同版二进制 sha `c2b8d2a8…`（:27,41），与 `post-fix-gate-mem-round23d.md:7` 逐字一致 | 「kore ready」子命令不存在，沿用进程启动→healthz 200 替代（:55），如实记录非隐藏；本轮无超时样本；旧基线 `53e34a5`/`b2365f42` 已由同版复测替代 | 已证 |
| 5 | 兼容 | CI 发行版矩阵 10 行 + `make compat-info`；10/10，amd64 必过、arm64 按 M2 门禁 | `compat-matrix-smoke-r3.md:13-32,194-416,445-510`：10 发行版 `version` + `serve/healthz` 10/10 PASS（alpine 需 `apk add shadow` 前置），arm64 QEMU 仿真 PASS；`post-fix-gate-mem-round23d.md:55`：交叉编译五目标 exit 0；`make-check-cache-unified-round23.md:86`：第 17 段交叉编译 exit 0 / 3092 ms | 容器共享宿主内核、PID 1 为 sh、无 systemd，不可外推真机；10 行跨两二进制 sha、基线 0.1.14；真机 10 行 / arm64 真机 / CI 未接入（外部）；`make compat-info` 本轮未重跑 | 部分 |
| 6 | 安全 | 审计报告 + `ss -tnp` 空 + 策略拦截用例；三项无例外 | `api-security-redteam-verification.md:14-19,113-121`（6 项 PASS、三条红线未触发）；`security-redteam-r26.md:196-221` + `security-r26-verification.md:13-33,65-76`（六场景 0 可利用缺陷）；`v10-host-evidence.md:242-263`（`ss -tnp` exit 0 / grep kored exit 1、ESTAB=0）；`docs/SECURITY.md:351-357` | `ss` 为瞬时快照非 60s 口径；SELinux disabled / AppArmor 无 kore profile → 拦截用例未验；主实例 state.db 独占 → `kored audit` exit 4，审计记录未取证（外部/授权） | 部分 |
| 7 | 运维闭环 | 端到端五步脚本输出；一次跑通 + 失败错误可读性 | `e2e-golden.md:9-14,223-227`：装插件 PASS / 装运行时跳过 / 建站 PASS / 证书自签替代 / 真实 curl 200 + HTML body + `Server: nginx/1.31.9`；**`appdeploy-templates-e2e-round23.md:70-92,134-153,183-200`**：app-deploy 三模板生命周期 + upload/upgrade 全 PASS，错误面 404 文案可读；`backup-dr-live.md:8,151-157`：DR 45/45 PASS；`PARITY-GAP.md:80`：mock CA PASS / 生产 CA 受阻 | 五步中两步为跳过或替代，非原文「一次跑通」；生产 CA 需真实域名 + DNS 控制 + provider token + 公网 IPv4/80（当前 198.18.x 代理层）；app-deploy 6 模板因缺镜像 NOT-VERIFIED、upload web 可访问性 NOT-VERIFIED（环境，非产品缺陷） | 部分 |
| 8 | 开放 | 干净目录构建日志 + 断网安装日志 + 篡改拒绝日志；三项均有输出 | `clean-clone-gate-fix-verification.md:8,47-55,60-113`：`git clone --no-local` + `GOWORK=off GOPROXY=off make check` exit 0；`sig-retire-verification.md:33-47,49-60`：黑盒 A–G 7/7，缺/非法 `--sha256` exit 2、摘要不符 exit 2；`g28-appdeploy-discover-maturity.md:24-32` 离线 sha 一致安装 200；**`offline-dir-doc-drift-round23.md:5-17,36-58,101-105`**：`--offline-dir` 按 ADR-0063/0067 回写，commit `c66ab3d`，docs-check exit 0 | 旧表述漂移已闭合（最终 HEAD 含回写）；干净 clone / 篡改快照早于当前 HEAD（同版复跑未做，非阻断，§4 A-5） | 已证 |
| 9 | 不做 | G-11 拦截记录；6 项均无例外批准 | `g11-nongoal-gate-round23.md:22-41`：grep + 台账核查 → **6/6 无例外批准**，无特批 / 豁免；反向拦截 `ADR-0057:25,59,107,178`、`0056:50,66`、`0043:109,175,205`；`PARITY-GAP.md:91-102`：6 项清单 + 理由 | 文档核查口径，非运行期拦截；若存在未提 G-11 而实质绕过的提案，grep 方法发现不了；tag 前重跑见 §4 A-7 | 已证 |

### 2.1 本轮 verifier 亲自执行的只读命令（失败不重试）

| 命令 | 退出码 | 关键输出 | 用途 |
| --- | --- | --- | --- |
| `git rev-parse HEAD` | 0 | `32a80861277ecf2ab8b96b32347042a298dbc40f` | 钉住最终 HEAD |
| `git describe --tags --exact-match HEAD` | 0 | `v0.1.17` | 确认 annotated tag 指向 HEAD |
| `git cat-file -t v0.1.17` / `git rev-parse 'v0.1.17^{}'` | 0 | `tag` / `32a80861277ecf2ab8b96b32347042a298dbc40f` | peeled sha 核对 |
| `git log --oneline c66ab3d..HEAD` | 0 | `32a8086 / 2e91fa0 / c0f69f5` | 补证三提交链 |
| `git rev-list --left-right --count origin/main...HEAD` | 0 | `0	0` | origin/main 与 HEAD 同步（发版报告 §3 回读一致） |
| `git status --short --untracked-files=no` | 0 | 空 | tracked 工作树干净 |

> 本轮**未跑耗时门禁、未跑 `KORE_REAL_FAULT`、未写除本报告外任何文件**；全部判定来自逐份读证据文件 + 上表只读复跑。失败项若在证据报告中出现（如性能首轮 harness `CSRF: 未绑定的变量`、Gitee `--dir .` 陷阱）均由原执行者留痕并换做法，本轮不重试任何失败命令。

## 3. 相对 `v10-gate-status-round23.md` 的变化清单

| 类 | round23 判定 | 本版判定 | 变化与依据 |
| --- | --- | --- | --- |
| 性能 | 部分 | **已证** | **升级**：旧报告缺口「fd-hygiene 修复后二进制未同版复测」已闭合——`v10-perf-sameversion-round23.md` 用 `c2b8d2a8` 重跑三项 85.036 / 42 / 0.825 ms（20/21/200），全达标。 |
| 质量 | 部分 | 部分（本机阻断清零） | **阻断点全部关闭**：① 第 18 段 race FAIL（环境性只读缓存）→ `c0f69f5` 回退 27/27 全绿；② 全量 `make check` → `2e91fa0` exit 0（15 OK / 6 WARN / 0 FAIL）；③ 第 20 段 A1 waf 根因 → 假阳性定性（非产品缺陷）。**保持「部分」仅因 §2「CI 链接」仍属外部** + 合成债 v1.1（ADR 债务）。 |
| 资源 | 部分 | 部分 | 证据更完整（修复后 11/11 启动零 fatal、m8/g30 最差 +580/+254、默认 1/3 越线；`RssFile` 结构原因定位）；**判定不变**——按 ADR-0016「只红线判 gate、目标不判、不自行调参」，不因 8 MiB 未达而升级或自行调参。 |
| 开放 | 已证（回写已闭合） | 已证 | `--offline-dir` 回写（commit `c66ab3d`）已在旧报告计入闭合；本版确认最终 HEAD 含该回写，判定保持。 |
| 功能 | 已证 | 已证 | 保持；24→27 口径漂移仍为非阻断注记。 |
| 兼容 | 部分 | 部分 | 交叉编译在全量 `make check` 中 exit 0；真机 / arm64 真机 / CI 三项外部阻断未动。 |
| 安全 | 部分 | 部分 | 红队证据未变；MAC 拦截与审计记录外部缺口未动。 |
| 运维闭环 | 部分 | 部分 | **app-deploy E2E 证据已补齐**（三模板生命周期 + upload/upgrade 全 PASS，旧报告未纳入）；生产 CA 与五步中两步替代未动。 |
| 不做 | 已证 | 已证 | 保持；G-11 6/6 归档齐，tag 前重跑属治理项（§4 A-7）。 |
| （非九类）发版 | 旧报告 B 组「6 缺 tag 补推 / Gitee 补齐」待办 | **v0.1.17 三端发布完成** | `release-0.1.17-final-round23.md`：tag peeled=`32a8086`、origin main+tag 已推、GitHub 仅 tag、Gitee main+tag、三端双资产 sha=`e6ee64d5…`；GitHub main 分叉按 ADR-0024 不强推、记技术债（§4 B-12）。 |

## 4. 阻断清单

### A. 本机可自主（逐条：已做完 / 为何剩；不触碰主实例运行态）

| # | 事项 | 状态 | 依据 / 为何剩 |
| --- | --- | --- | --- |
| A-1 | 关闭第 18 段 race 阻断 | **已做完** | `c0f69f5` + `race-cache-fallback-round23.md:35-64`：`bash scripts/race-gate-check.sh` exit 0、27/27 `-race` 真跑全绿、无 `setup failed`，go.sum 零改动。 |
| A-2 | 全量 `make check` 转绿 | **已做完** | `2e91fa0` + `make-check-cache-unified-round23.md:9-26,66-92`：两次 `make check` EXIT_CODE=0、21 段 0 阻断 FAIL、go.sum 28/28 未变、8787/MainPID 1885 不变。 |
| A-3 | 第 20 段 A1 waf 根因定性 | **已做完（定性）** | `waf-e2e-rootcause-round23.md:6-19,110-125`：假阳性 / 环境性 `unshare EPERM`，目标用例 PASS、非产品缺陷。若要让单跑 `usability-check` exit 0，需另开测试脚手架卡（TestMain 回落 m.Run）或按 G-33 显式登记裁决——属**治理裁决**、本轮写域不执行。 |
| A-4 | 性能同版复测 | **已做完** | `v10-perf-sameversion-round23.md:10-18,57-112`：`c2b8d2a8` 三项达标。 |
| A-5 | 开放证据同版复核（干净 clone / 篡改包当前 HEAD 复跑） | 未做（非阻断） | 既有快照 `clean-clone-gate-fix-verification.md:60-113` / `sig-retire-verification.md:33-47` 已满足 §2 三项输出，开放类已判已证；本轮只读写域未复跑，不改变判定。 |
| A-6 | 功能口径对齐（27 条全量安装 / 24+3 覆盖说明） | 未做（非阻断） | 24 仓安装证据 + 当前 27 条 `validate-index.sh` exit 0 已满足 §2；27 条为索引超集，漂移如实保留。 |
| A-7 | G-11 tag 前重跑 6/6 归档 | 未做（治理项） | `g11-nongoal-gate-round23.md:22-41` 已给出 6/6 gate 输出；objective 为证据收口、不打 `v1.0.0` tag，重跑留待 tag 时。 |
| A-8 | 红线稳健性补采（≥1 MiB 余量 / 默认档不越线） | 未做（ADR 裁决范围） | `v10-mem-ab-round23c.md:125-136` 证明无配置留 ≥1 MiB 余量、波动 > 旋钮收益；须设计层（减依赖 / embed / 链接）或新 ADR（G-22），ADR-0016 明确不自行调参、目标不阻断。 |

### B. 需用户授权 / 外部条件（本 verifier 一律未执行）

| # | 缺口 | 依据 | 需要什么 |
| --- | --- | --- | --- |
| B-1 | **CI 链接未接**（质量 §2 必需证据之一） | `v10-host-evidence.md:316` / `QUALITY-GATES.md:327-329`：手动冒烟未接 CI，Gitea Actions 服务端启用 / act_runner 注册未验证 | Gitea Actions 启用 + act_runner 注册 + 仓库 workflow 权限 |
| B-2 | **6 个缺 tag 补推** | `release-backfill-round23.md:63-76`：firewall v0.5.0 / service v0.2.0 / ssh-guard v0.7.0 / sysconfig v0.3.0（Gitea 4）+ site v0.7.0 / v0.8.0（GitHub 2） | 对端 tag 推送授权（远端写） |
| B-3 | **Gitee release 补齐 + prune** | `release-backfill-round23.md:86-122`：3 仓 HTTP 404、release 数落后；prune 属破坏性；`release-0.1.17-final-round23.md:99-106,139`：v0.1.17 已建但保留 13 > 5 未 prune | GITEA_TOKEN / Gitee token + 破坏性 prune 授权（先 `--dry-run`） |
| B-4 | **生产 CA / 公网域名** | `PARITY-GAP.md:80` / `e2e-golden.md:225`：仅 mock CA / 自签 PASS，生产 CA 受四类外部资源限制 | 域名 / DNS 控制权 / provider token / 公网 IPv4 + 80 入站 |
| B-5 | **10 发行版真机** | `v10-host-evidence.md:314` / `compat-matrix-smoke-r3.md:501-503`：容器共享宿主内核、PID 1 为 sh、无 systemd | 每发行版自带内核 + systemd + 真文件系统 |
| B-6 | **arm64 真机** | `v10-host-evidence.md:315` / `compat-matrix-smoke-r3.md:445-482`：现有 PASS 是 qemu-aarch64 用户态仿真 | arm64 真机（含 systemd / cgroup / MAC 行为） |
| B-7 | **生产 cgroup 限额** | `v10-host-evidence.md:306,318` 与 `post-fix-gate-mem-round23d.md:176` 侧证：`memory.max=max`，无 `/sys/fs/cgroup/kore` | 受委派环境创建 `kore.slice/<id>.slice` 并实测 `memory.max/high` |
| B-8 | **MAC 拦截用例 + 主实例审计记录** | `v10-host-evidence.md:307-308,317`：SELinux disabled / AppArmor 无 kore profile；`kored audit` exit 4（state.db 独占） | SELinux enforcing 真机 + AppArmor profile 下发 + 不占主 state.db 的隔离实例 |
| B-9 | **ssh-guard 真写宿主** | `PARITY-GAP.md:88`：`apply-hardening` / `rollback-hardening` 有隔离验收，真写 `/etc/ssh` + reload 未执行 | 用户明确授权写宿主 `/etc/ssh` 并 reload |
| B-10 | **初始管理员口令是否轮换** | `ADR-0055:126`：凭据是一次性交付载体，升级重装不应复活或轮换 | 用户裁决 + 运行态写授权（本轮未碰 `.kore-local*`） |
| B-11 | **60s idle 完整取证（主实例）** | `v10-host-evidence.md:288-293,310,319`：60s idle 本机未跑（既有 idle exit 0 证据为隔离观测） | 不占主实例 state.db 的隔离实例运行环境（写域禁止） |
| B-12 | **GitHub main 历史分叉** | `release-0.1.17-final-round23.md:49-57,144`：github/main=`01275ada…` 与本地分叉，按 ADR-0024 **不强推**、记技术债 | 用户裁决是否对齐历史；本轮不改 tag、不强推 |
| B-13 | **app-deploy E2E 环境未验证项** | `appdeploy-templates-e2e-round23.md:183-192`：6 模板缺镜像（nginx-static / wordpress / python-app / php-site / mysql-phpmyadmin / uptime-kuma）、upload 内容 web 可访问性（无 site 插件）、artifact start/stop、upgrade 失败回滚 | 镜像可拉取 + 含 site 插件的隔离实例 + 故障注入场景；属环境 NOT-VERIFIED，非产品缺陷 |

## 5. 诚实边界

### 5.1 文档核查口径，不是运行期

- 不做类「6/6 无例外批准」是 grep + 决策台账核查（`g11-nongoal-gate-round23.md:41` 自述），**不代表运行期真的拦截了每个提案**；未提 G-11 而实质绕过的提案该方法发现不了。
- 开放类「已回写」是文档事实（`offline-dir-doc-drift-round23.md:5-17,36-58` + commit `c66ab3d`）；本 verifier 判定依据为 ADR-0063 / 0067 + 回写报告 + `SECURITY.md:356`，未自行改动被回写行。
- 功能 22/22 与 FEATURE-PARITY 无空单元格是 file:line / 表格解析口径；24 仓安装卸载是隔离实例真跑，非当前 HEAD 重跑。
- 兼容 / 安全 / 运维多数结论来自既有报告（本轮逐份读，未重跑）；仅 §2.1 六条只读命令为本轮亲跑。发版三端状态来自 `release-0.1.17-final-round23.md` 的 API 回读，本轮未重新查询远端。

### 5.2 单轮采样与噪声

- 内存：修复后默认档跨运行极差 864 KiB（`post-fix-gate-mem-round23d.md:129`），m8 仅 128、g30 58；+580 / +254 KiB 的「最差余量」只代表本轮样本，不能外推为长期稳健。`RssFile` 单项 > 8192 KiB 是结构性事实（非噪声），故 8 MiB 目标数学上不可由 GC 调参达到。
- 性能：85.036 / 42 / 0.825 ms 是单轮 p95（20 / 21 / 200 样本），`curl %{time_total}` 与容器启动计时受宿主负载；冷启中位 51.671 ms（旧 71 ms）差异来自负载与整数 vs 3 位小数取整；本轮无超时样本（「SLO 超时须记录」口径已守）。
- `ss -tnp` ESTAB=0 是瞬时快照，非 60s 采样；宿主其余 ESTAB 属其它服务。
- 容器冒烟 ~200 ms / arm64 仿真 ~1500 ms 是容器与 QEMU 口径，**不能当作发行版真机性能**。
- 发版资产 sha 与 tag 状态是 2026-12-12 执行时回读；GitHub main 分叉为历史状态，未在本轮变更。

### 5.3 未验证项逐条（不得按通过引用）

1. 质量 §2「CI 链接」未接（B-1）；合成注入 21 条仍登记 `fault-synthetic-pending.txt`（期限 v1.1），本轮未跑 `KORE_REAL_FAULT`，未把登记当作真实注入已验。
2. 资源默认档红线稳健性（≥1 MiB 余量）未证；第 3 常驻插件 / 合计预算未证。
3. 性能三项在 fd 修复前基线（`53e34a5`/`b2365f42`）已被同版复测替代；`kore ready` 子命令不存在，用 healthz 代替。
4. 10 发行版真机、arm64 真机、CI 接入未证；`make compat-info` 本轮未重跑。
5. SELinux enforcing / AppArmor kore profile 拦截用例、主实例审计记录、60s idle 完整取证未证。
6. 生产 CA / 公网可信链未证；`e2e-golden` 证书步骤是自签替代；app-deploy 5 步中装运行时跳过。
7. app-deploy E2E：6 模板缺镜像 / upload web 可访问 / artifact start-stop / upgrade 失败回滚 NOT-VERIFIED（B-13）。
8. 27 条索引的全量安装 / 卸载在当前 HEAD 未证（证据为 24 仓）。
9. 干净 clone / 篡改拒装的当前 HEAD 同版复跑未做（既有证据快照较早）。
10. G-11 6/6 未在 `v1.0.0` tag 前重跑（归档输出已齐）；GitHub main 分叉未强推（ADR-0024 技术债）。
11. 本轮未验证任何跨发行版 / 跨架构的运行期行为，未把容器结果外推为真机结论。
12. **objective 完成 ≠ v1.0.0 可打**：5 类仍「部分」（外部/ADR 原因），`V1-GOALS.md:79` 的全部取证项通过条件不满足，本报告不声称可打 v1.0.0。

## 6. 附

- **最终 HEAD**：`32a80861277ecf2ab8b96b32347042a298dbc40f`（`git rev-parse HEAD` exit 0，`32a8086 [agent:release-r23] chore(release): 版本 0.1.16 → 0.1.17`）。
- **tag**：`v0.1.17`（annotated，tag 对象 `d3bb33f4db6ac63bc2470c7f932fe9ec8196380c`；`git cat-file -t` = `tag`；`git rev-parse 'v0.1.17^{}'` = `32a8086…`）；`origin/main` 与 HEAD 0/0；GitHub main 分叉 `01275ada…` 不强推（ADR-0024）。
- **补证三提交**：`c0f69f5`（race 缓存回退）→ `2e91fa0`（make check 统一回退）→ `32a8086`（版本 bump）。
- **报告时间**：2026-12-12T00:18:34+08:00 CST（Asia/Shanghai）。
- **只读声明**：本轮唯一写入为 `kore/.agents/verify/v10-gate-status-final-round23.md`；未改代码 / 文档 / 配置 / 运行态，未提交、未 push、未打 tag；未碰 8787（`.kore-local*`、`kore.service`、`bin/kored`）；未跑 `KORE_REAL_FAULT`；未打印任何凭据（token 仅以占位引用）。所有命令均为有界只读命令，失败项未重试同一命令。
