# v1.0 gate 状态审计 · round17（只读盘点 + 快门禁补跑）

> 时间：2026-12-08 18:20–18:35 CST · 执行者：v10-gate-audit（lead 派发） · 工作区：`/home/pt/Work/GolandProjects/kore-pl`
> **全程只读**：未改代码 / 配置 / 运行态，未重启服务，未装包，未提交；唯一写入为本文件（按惯例 untracked）。所有命令均为有界快命令，失败项**未重试**。
> 判据真源：`kore/docs/V1-GOALS.md:77-91`（§2 九类必需证据表）；参照 `PARITY-GAP.md:70-102`、`PARITY-MATRIX-2026-12.md:1-50`、`ROADMAP.md:9-16`。
> 现场基线：`kore` HEAD = `c3e3746`（= `docs/PLUGIN-MATURITY.md` 当轮成熟度提交，`git log -1 c3e3746`：docs(maturity): app-deploy/discover 按 G-28 双端证据升 L2）；`kore-plugins` HEAD = `01dc8bc`。

## 0. 结论先行（九类各一行）

| # | 类 | 判定 | 一句话 |
| --- | --- | --- | --- |
| 1 | 功能 | **已证** | 24/24 仓安装→注册→启停→卸载全通（`install-uninstall-smoke.md:14-20`），22/22 能力域逐行有状态（`PARITY-GAP.md:23-48`），当前索引 27 条校验全绿；但 V1-GOALS「21 仓」口径已漂移为 24→27。 |
| 2 | 质量 | **部分** | `tests/fault/`+`tests/boundary/` 24/24 齐备、23/23 真跑 PASS 有据（`PARITY-GAP.md:53-54`），合成注入 20 条登记到 v1.1（`fault-synthetic-pending.txt`）；**本轮 `make presets-check` exit 2 / 10 fail**，且 CI 链接未接入。 |
| 3 | 资源 | **部分** | 空载 14.50 MiB / 满载 14.70 MiB / 60s 中位有独立报告（`resource-full-load.md:65-75`，`PARITY-GAP.md:55`），`make idle` 60s 口径本轮未跑，主实例 cgroup 无限额（`v10-host-evidence.md:306`）。 |
| 4 | 性能 | **部分** | lazy 冷启 p95 2.87/3.68 ms、启动到就绪 152.29 ms、API 稳态 p95 ≤0.623 ms 三项数值均达标（`m3-lazy-p95.md:24-37`、`perf-baseline-r34.md:50-64`），但非 0.1.16 同版「冷启动连打 20 次」复测。 |
| 5 | 兼容 | **部分** | 容器冒烟 10/10 + arm64 QEMU 仿真 PASS（`compat-matrix-smoke-r3.md:15-30`）；10 发行版**真机** / arm64 真机 / CI 矩阵均未证（`v10-host-evidence.md:301,314-316`）。 |
| 6 | 安全 | **部分** | 红队 6 项 PASS 独立验收（`api-security-redteam-verification.md:7,14,113-117`），`ss -tnp` 快照 kored ESTAB=0（`v10-host-evidence.md:242-263`）；SELinux/AppArmor 拦截用例与审计记录未证（同文件 :293,307-308）。 |
| 7 | 运维闭环 | **部分** | 五步链真跑但两步被替代：装运行时跳过、签证书用自签非 ACME（`e2e-golden.md:9-14`）；生产 CA 受阻（`PARITY-GAP.md:80`），备份 DR 45/45 另有证据（`backup-dr-live.md:8`）。 |
| 8 | 开放 | **部分** | 干净 clone 构建 + 三门禁修复可复现（`clean-clone-gate-fix-verification.md:8`）、sha256 篡改拒装（`sig-retire.md:9`）、离线安装真跑（`g28-*.md`）；但 V1-GOALS §1.8 点名的 `--offline-dir` 已被 ADR-0063 退役、无对应日志（`sig-retire-verification.md:111`）。 |
| 9 | 不做 | **部分** | 6 项清单与理由齐（`PARITY-GAP.md:91-102`），多用户 RBAC / 集群 / 按人分权有真实拦截记录（`DECISIONS/0057:25`、`0055:60`、`0056:66`）；缺一份「6/6 无例外批准」的 gate 输出。 |

> 判定口径：**已证** = 判据原文要求的每条都有可复核输出；**部分** = 有关键证据但至少一条判据缺输出 / 口径漂移 / 本轮门禁失败；**未证** = 无任何可复核输出。本轮无「未证」类，但不代表九类已可打 v1.0.0：§2 要求「全部取证项通过且无 P0 未关」。

## 1. 逐类证据表

| # | 类 | §2 必需证据 / 判定 | 判定 | 证据路径与 line 引用 | 缺口 / 注记 |
| --- | --- | --- | --- | --- | --- |
| 1 | 功能 | 21 仓库商店安装/卸载 + `FEATURE-PARITY` 每行状态；无空行、无「规划中」 | 已证 | `.agents/verify/install-uninstall-smoke.md:14-20`（安装/注册/enable/disable/卸载 24/24，索引 commit `b65ea71`）；`.agents/verify/store-e2e-2026-11-24.md:11,87,119`；`.agents/verify/g28-dns-container-engine-ui.md:21`、`g28-appdeploy-discover-maturity.md:31`（隔离实例离线安装 HTTP 200）；`docs/PARITY-GAP.md:23-48`（22/22 域逐行状态）；`kore-plugins/scripts/validate-index.sh` 本轮 exit 0（27 条 schema/sha/版本唯一） | 口径漂移：V1-GOALS:22 的「20+1=21 仓」vs 当前 24→27 仓；g28 报告也指出任务卡旧版本号（:23）。覆盖是超集，但 gate 文本未回写。 |
| 2 | 质量 | 18 生产级仓 `tests/fault/` 四类用例 + CI 链接；18/18 绿 | 部分 | `docs/PARITY-GAP.md:53-54`（24/24 双目录、判据①② 23/23）、AGENTS.md G-20 行；`scripts/fault-synthetic-pending.txt:1-42`（21 仓合成登记、期限 v1.1）；`.tmp/g33-*`（本轮前已采）；`PLUGIN-MATURITY.md:19,48`（23 仓 L2） | 本轮 `make presets-check` exit 2 / 10 fail（见 §2 原文），主因为默认 `/home/pt/.cache/go-build` 只读；CI 链接未接（`v10-host-evidence.md:316`）。 |
| 3 | 资源 | `make mem`/`idle`/`budget-check` 输出；全在阈值内、60s 中位 | 部分 | `.agents/verify/resource-full-load.md:3,16,65-75`（空载 14.50 MiB/满载 14.70 MiB、60s 12 次取中位、二进制 12.90 MiB）；`docs/V1-GOALS.md:37-39`；`docs/PARITY-GAP.md:55,82` | 本轮未跑三条 make（`idle` 约 65s 超本轮有界口径）；主实例无 cgroup memory.max（`v10-host-evidence.md:306`），第 3 常驻未验（`PARITY-GAP.md:82`）。 |
| 4 | 性能 | 冷启动 20 次 p95 + 启动到就绪 + API p95；300/1000/50 ms | 部分 | `.agents/verify/m3-lazy-p95.md:4,24,30,37`（20/20 全冷启，p95 2.87/3.68 ms ≤300）；`perf-baseline-r34.md:50,55-64`（就绪 152.29 ms ≤1000；API 稳态 p95 ≤0.623 ms ≤50） | 三项数值达标但来自 2026-11-22/28、不同口径（lazy 冷启 + HTTP 稳态），当前 `0.1.16` 未复测；SLO 超时记录纪律见 `V1-GOALS.md:45,86`。 |
| 5 | 兼容 | CI 发行版矩阵 10 行 + `make compat-info`；10/10、amd64 必过、arm64 按 M2 门禁 | 部分 | `.agents/verify/compat-matrix-smoke-r3.md:15-30`（10/10 PASS version+healthz；alpine 需 `apk add shadow`；arm64 QEMU 仿真 PASS 非真机）；`compat-matrix-smoke.md:17-22`、`compat-matrix-smoke-r2.md:15-26`；`v10-host-evidence.md:301-302,303-305`（systemd / 开机自启 / cgroup2 已证） | 真机 10 行 / arm64 真机 / CI 接入未证：`v10-host-evidence.md:314-316`；`PARITY-GAP.md:81`（10 行跨两个二进制 sha，非同一产物）。 |
| 6 | 安全 | 审计报告 + `ss -tnp` 空 + 策略拦截用例；三项无例外 | 部分 | `.agents/verify/api-security-redteam-verification.md:7,14,113-117`（6 项 PASS、三红线未触发）；`v10-host-evidence.md:242-263`（kored 及插件 ESTAB=0，瞬时快照）、:39（SELinux disabled WARN） | `v10-host-evidence.md:307-308` AppArmor 无 kore profile / SELinux 未强制，拦截用例未验证；:293,310 主实例 state.db 独占 → 审计记录未取证。 |
| 7 | 运维闭环 | 端到端脚本输出（五步），一次跑通 + 失败错误可读性 | 部分 | `.agents/verify/e2e-golden.md:9-14`（五步：装插件 PASS / 装运行时跳过 / 建站 PASS / 签证书自签替代 / curl 200）；`backup-dr-live.md:8`（DR 45/45）；`ssl-acme-local-live.md:4`（仅 mock CA）；`golden-journey.md:50-52`（首装点击链） | 五步中两步为跳过/替代，非原文「一次跑通」；生产 CA 受阻 `PARITY-GAP.md:80`；可读性检查分散在 `e2e-system-write.md:11-13` 等报告。 |
| 8 | 开放 | 干净目录构建日志 + 断网安装日志 + 篡改拒绝日志；三项均有输出 | 部分 | `.agents/verify/clean-clone-reproducibility.md:11-19`（干净 clone build 可复现）、`clean-clone-gate-fix-verification.md:8,57-75`（三门禁修后 exit 0）；`sig-retire.md:9,36-37`（无/非法 `--sha256` → exit 2，摘要不符 ErrChecksum 拒装）；`g28-*.md:21,31`（离线 sha 比对 + 安装）；`validate-index.sh` exit 0（ed25519 全量验签） | V1-GOALS:69 点名的 `--offline-dir` 不存在（`sig-retire-verification.md:64,111`，ADR-0063 退役包级签名）；干净 clone 曾 3 段 FAIL，修复后需以 0.1.16 再复核。 |
| 9 | 不做 | G-11 拦截记录；6 项均无例外批准 | 部分 | `docs/PARITY-GAP.md:91-102`（6 项清单 + 理由 + 延伸不做）；`docs/DECISIONS/0057-login-account-model.md:25,100`、`0055-initial-admin-credential.md:60,76`、`0056-self-restart.md:66`、`0043-login-gate-vs-passwordless-ops.md:74`（真实拦截/复审条件）；`docs/DESIGN-REDUCTION.md:259` | 有清单与个案拦截，但无一份逐项「6/6 无例外批准」的 gate 输出；本轮未新增提案，故无新违规可证。 |

**补充锚点**（任务点名项均定位到）：
- G-28 双端证据：`.agents/verify/g28-appdeploy-discover-maturity.md:7-9,34-38`、`g28-dns-container-engine-ui.md:7-8,24-31`；成熟度重判 `PLUGIN-MATURITY.md:19,48`（commit `c3e3746`）。
- G-33 证据：`kore/.tmp/g33-*.log`（`docs-check` 5 pass/1 warn；`log-check` 8 pass/0 warn；`chown` 仅 dsh-root 审计日志只读告警；`firewall/sysconfig-zeroparam` 全绿）+ `scripts/usability-pending.txt:1-62`（A1 已逐仓移出，A2 存量仍在清单）。
- 发版：`docs/RELEASE.md:76,87-102`（tag 钉 sha + 三端回读口径）、`.agents/verify/delivery-final-r80.md:43-73`（v0.1.13 三端 main/tag/peeled 回读一致）；本轮未重打 tag / 未发版。

## 2. 本次补跑命令表（全部只读、有界 60s；失败项不重试）

| 命令 | 退出码 | 关键输出原文（摘要） | 判定影响 |
| --- | --- | --- | --- |
| `cd kore && make version-check` | **0** | `[ OK ] version-check: 内核 VERSION=0.1.16 覆盖 27 个插件，全部落在 requires_kore 区间内` | 兼容/功能：当前版本契约一致（27 仓）。 |
| `cd kore && make store-check` | **0** | `store-check: 27 pass, 0 fail, 28 warn`；`DIST 检查: 273 一致 / 0 缺件跳过 / 28 索引未收录跳过`；`27 个本地 dist 包通过安装期校验`。WARN 为 DOC_VERSION_DRIFT（network 0.2.1 / redis 0.8.0 / ssh-guard 0.7.0 / sysconfig 0.3.1 / terminal 0.2.3 的 README/CONTRIBUTING 旧版本号） | 功能/开放：三件套与必填字段全绿；文档版本漂移为非阻断 WARN。 |
| `cd kore && make presets-check` | **2** | `presets-check: 8 pass, 21 warn, 10 fail`；`make: *** [Makefile:423：presets-check] 错误 1`。失败原文（逐字）：`[FAIL] production 判据②不满足（硬判据，清单不豁免）: sysconfig: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/helper_test.go:9:2: open /home/pt/.cache/go-build/40/405423993a238097609d1ec2407d27f9196b965924211f2bb069131b3e0698ba-a: read-only file system`；`[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: sysconfig: ... tests/boundary/helper_test.go:9:2: open .../read-only file system`；`[INFO] 判据②实跑: 26 个仓 → go test PASS 18 / 不通过 8 · 累计 21.6s`；`[INFO] 判据①实跑: 静态核对通过 26 个仓 → go test PASS 16 / 不通过 10 · 累计 23.6s`。八个预设 `[OK]`（常驻 0–8 MiB，红线 48/目标 24） | **质量类当前阻断**；可见 FAIL 的直接原因是只读 GOCACHE（同现象见 `ssl-acme-local-live.md:16`），其余 FAIL 行因输出截断未逐条核实，**不写成「全部为环境问题」**。未重试。 |
| `cd kore && make market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（27 个插件）` | 功能/开放：市场页与索引派生一致。 |
| `cd kore && bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；`结果: 门禁通过（1 WARN 不阻断）`；1927 条相对链接全可达；11 份行数越界 WARN | 文档口径无阻断缺陷。 |
| `cd kore && bash scripts/log-check.sh` | **0** | `log-check: 8 pass, 0 warn`；DECISIONS 132 ≥10、DISPATCH 98 ≥10、sessions 3/3 | 判断留痕（G-23）达标。 |
| `cd kore-plugins && bash scripts/validate-index.sh` | **0** | `[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（27 条）`；`[OK] ed25519 签名验证通过（内置公钥）`；`[OK] 索引校验全部通过` | 开放/功能：索引信任根有效。 |

> 本轮无命令 >60s、无后台遗留 job；所有输出均为退出码 + 原文，未把「应该没问题」写成通过。

## 3. 缺口分层

### 3.1 本会话可闭合 / 下一轮无需外部条件即可闭合
1. **报告缺失本身**：本文件即闭合「无 round17 九类状态盘点」这一缺口（唯一写入，untracked，不提交）。
2. `presets-check` 的 GOCACHE 只读因素：可用工作区内隔离 `GOCACHE`/`GOMODCACHE` 复跑（既有口径 `ssl-acme-local-live.md:16`），把 10 个 FAIL 中环境性失败与真实缺口分离；本会话受「失败不重试」约束未做。
3. **第 9 类 gate 输出**：一份「6/6 无例外批准」的逐项拦截汇总可由只读 grep/文档核对产出（个案已在 DECISIONS/0055/0056/0057/0043）。
4. **第 4 类同版复测**：`0.1.16` 上按 20 次冷启动 + 就绪 + API p95 的口径补一轮（有界、可用隔离实例）。
5. **口径漂移回写**：V1-GOALS「21 仓」→ 现 27 仓、`--offline-dir` 已被 ADR-0063 退役、成熟度分级 L2 23 —— 属文档同步；按 V1-GOALS §4 需 ADR + 全链同步，**不是随手改数字**，列为需裁决项而非可无条件闭合项。

### 3.2 外部条件阻断（本会话不可闭合）

| 阻断 | 依据 | 需要什么 |
| --- | --- | --- |
| 10 发行版**真机** | `v10-host-evidence.md:314`、`PARITY-GAP.md:81` | 每发行版独立内核 + systemd + 真文件系统；容器共享宿主内核不可外推 |
| arm64 **真机** | `v10-host-evidence.md:315`、`compat-matrix-smoke-r3.md:25` | arm64 真机；现有仅 QEMU 用户态仿真 |
| CI 接入 | `v10-host-evidence.md:316`、`PARITY-GAP.md:81` | act_runner 服务端注册 / Gitea Actions 启用（服务端前置未验） |
| 生产 CA / 公网域名 | `PARITY-GAP.md:80`、`ssl-acme-local-live.md:4` | 真实域名 + DNS 控制权 + provider token + 公网 IPv4/80 入站；当前 198.18.x 代理层 |
| ssh-guard 真写宿主 | `PARITY-GAP.md:88` | 用户明确授权写 `/etc/ssh` + reload（隔离验收已有，真机最后一跳未做） |
| 容器中旧插件安装缺有效凭据 | lead 给定口径；本轮未在证据文件中定位到独立行引用；最近相关为 `compat-matrix-smoke.md:215`（容器内首启一次性管理员凭据） | 有效安装凭据 / 已验签索引与 dist 的可达通道；**标注未直接取证** |
| cgroup 硬限额 / SELinux enforcing / AppArmor profile | `v10-host-evidence.md:306-308,317-318` | 受委派环境创建 `kore.slice/<id>.slice`；enforcing 真机 + profile 下发 |
| 主实例审计记录 / 完整 60s idle | `v10-host-evidence.md:293,310,319` | 不占用主实例 state.db 的隔离实例；本轮禁改运行态故不取 |

## 4. 建议下一轮单一落点

**落点：隔离 GOCACHE 下重跑 `make presets-check` 并把结果落成独立验收报告。**

- 理由：它是 `make check` 的**阻断级**段（AGENTS.md G-18），同时决定第 2 类质量与第 3 类资源/阈值口径；本轮 10 个 FAIL 的可见原文直指默认 GOCACHE 只读，是九类中唯一「高收益 + 无外部依赖 + 一轮可闭合」的落点。
- 建议执行口径（**本报告未执行**）：`cd kore && GOCACHE=<工作区>/.tmp/<隔离目录> GOMODCACHE=<工作区>/.tmp/<隔离目录> make presets-check`，单仓上限 180s、整体有界；证据须贴命令 + 退出码 + 全部 FAIL/WARN 原文。
- 判据：若隔离 cache 后 `presets-check` 全绿 → 第 2 类可上修为「已证（CI 链接仍缺）」；若仍 FAIL → 按剩余 FAIL 原文定位真实代码缺口，回派原 owner，**不得用「环境问题」概括**。
- 不选的落点：跨发行版真机 / arm64 真机 / CI / 生产 CA 均为外部阻断，单轮无法闭合；G-11 6/6 汇总收益低于 presets-check。

> 边界复述：本审计只读；未验证的一律写未验证，未把容器冒烟外推为真机结论，未把 `ss` 瞬时快照外推为 60s idle，未把既有 23/23 PASS 外推为当前 `presets-check` 通过。
