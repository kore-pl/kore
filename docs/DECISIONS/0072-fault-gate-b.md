> 状态: accepted · 归属: architect（task-99；scribe 落账）· 更新: 2026-12-01 · 里程碑: M5
> ADR 状态: accepted（2026-12-01：lead 裁决方案 B——判据② 升级为「四类硬检查 + 合成登记 + 实跑」，缺类/实跑红 FAIL，合成登记 WARN 带 v1.1 期限）
> 关联: [ADR-0064](./0064-product-grading-17-3.md)、[ADR-0070](./0070-waf-product-grade-18-2.md)、[PLUGIN-CATALOG](../PLUGIN-CATALOG.md) §6.1、[QUALITY-GATES](../../.agents/QUALITY-GATES.md)、[AGENTS](../../AGENTS.md) G-18/G-20、task-97 审计 [fault-coverage-audit](../../.agents/verify/fault-coverage-audit.md)
> 纪律: 只登记证据、裁决、被否项与复审条件；不改插件业务代码 / 索引仓 / 产品分级计数；不 push、不改写历史。`file:line` 相对 `kore` 仓根，兄弟仓路径相对 `/home/pt/Work/GolandProjects/kore-pl`。

# ADR-0072：G-20 判据② 方案 B 整改（四类硬检查 + 合成登记 + 实跑）

## 0. 问题

task-97 审计（`09513b8`，[fault-coverage-audit](../../.agents/verify/fault-coverage-audit.md)）证明：`scripts/presets-check.sh` 的判据② 只核对「`tests/fault/` 存在 + 一个 `func Test`」，不查四类、不辨真实/合成、不跑测试。结果是：

- 18 个产品生产级仓里，四类**不齐** 1 仓（`dns` 缺 cgroup），门禁无感；
- 四类**零真实注入** 15 仓（12 纯合成 + 3 仅物理旁证），四类真实只有 3 仓（`site` / `db-postgres` / `dns`，其中 site 的 cgroup 是 `ulimit` 近似）；
- `dns` 在长 `GOTMPDIR` 下实跑 **exit 1**（UDS 路径 109 B > `sun_path` 108 B），门禁仍 23/23 全绿。

即：判据② 的检查强度低于它声称的判据（`PLUGIN-CATALOG.md:90`「kill -9、超时、磁盘满、cgroup 超限四类各 1 次」），也低于同脚本的判据①（静态 + 真跑）。本 ADR 裁决按审计建议的**方案 B** 整改判据②：把缺口可见化、可追踪，同时不把 15 仓的真实性债一夜打红、不推翻 ADR-0070 的 18/2 分级。

## 1. 裁决

### 1.1 判据② 的新执行口径（五条，缺一不满足）

| # | 规则 | 失败级别 |
| --- | --- | --- |
| a | `../kore-plugin-<id>/tests/fault/` 存在，且含 `func Test` 的 `*_test.go` | 缺失/空目录 → `[FAIL]` |
| b | **四类硬检查**：`kill -9` / `超时` / `磁盘满` / `cgroup 超限` 各 ≥1；取证面 = 文件名 + 测试函数名 + 内容关键词（逐类规则写死在 `scripts/presets-check.sh` 的 `FAULT_CATEGORIES` 注释里） | 缺类 → `[FAIL]`（**无清单豁免**） |
| c | **合成检测**：`NewFaultError` / `InjectFault` / `KORE_FAULT` / `FaultKind` / `faultError(` / `certs.Fault*` / `logic.Fault*` / `FaultKilled` / 「合成故障 / 合成桩 / 不是真实」标注命中 | 已登记 `scripts/fault-synthetic-pending.txt` → `[WARN]`；未登记 → `[FAIL]`；条目陈旧 → `[WARN]` |
| d | **实跑**：`GOWORK=off go test -count=1 -timeout <FAULT_TEST_TIMEOUT>s ./tests/fault/...`（单仓上限默认 180s，超时杀进程组；短 `GOTMPDIR` 隔离 UDS 108 B 上限） | 红 / 编译失败 / 超时 → `[FAIL]` |
| e | 合成登记字段与期限：`id|登记日期(YYYY-MM-DD)|期限(v1.1)|理由`；逾期未补真实注入即技术债未清 | 清单只做 `[WARN]`，不是放行名单 |

判据② 的 **a/b/d 是硬判据**；**c 的分层只针对「合成」**，不针对缺类与实跑红。清单里的一行 = 一笔带 v1.1 期限的债务，不是「已满足真实故障注入」的证明。

### 1.2 适用范围：depth 轴 23 仓，不硬编码 18 产品名单

门禁按 `depth_level=production`（索引或仓库任一侧声明）核对，当前 **23 仓**。18 产品级仓是这个集合的子集，**不把产品分级名单复制进脚本**：

- 产品分级（18/2）与 `depth_level`（23/1）是两轴，混用会重演 ADR-0064 §1.5 / ADR-0070 §1.5 的计数错误；
- 脚本内不存在第二份「18 产品名单」，新增/降级只改索引与 `info.json`，门禁自动跟随；
- 代价是 `echo`（验证件，不参与产品评级）也受四类硬检查约束：2026-12-01 实测缺磁盘满/cgroup 两类 → `[FAIL]`。这是本裁决**主动暴露**的既有缺口，不是新引入（详见 §2.4 / §6）。

### 1.3 合成登记（方案 B 的分层，不是豁免）

`scripts/fault-synthetic-pending.txt` 与 `scripts/boundary-pending.txt` / `scripts/depth-level-pending.txt` 同构：

- 在清单里 → `[WARN]`，不阻断 `make check`；每行必须写清日期、v1.1 期限与理由；
- 不在清单里（新增合成）→ `[FAIL]`，阻断；
- 条目已无合成迹象 / 已非 production / 已不在索引 → `[WARN]` 提示移除；移出清单 = 转硬判据。

## 2. 证据（2026-12-01 实跑）

### 2.1 门禁实测

```text
命令: cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
退出码: 1
关键输出:
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 21 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.6s（单仓上限 180s）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.2s
presets-check: 8 pass, 20 warn, 2 fail
```

- 2 fail = `dns` 缺 cgroup、`echo` 缺磁盘满/cgroup（均为缺类硬 FAIL；明确列出，不静默绿）。
- 20 warn = 合成登记（16 个产品仓 + `discover` / `process` / `terminal` / `ssh-guard` 4 个 production 声明仓）。
- 23/23 实跑 PASS，含 `dns` 的 16 RUN（修复后）。

### 2.2 18 产品仓结果（四类 / 合成 / 实跑）

| # | 插件 | kill | 超时 | 磁盘满 | cgroup | 合成 | 实跑 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `site` | ✅ | ✅ | ✅ | ✅（ulimit 近似） | 无 | 46 RUN / 0 FAIL | 硬判据通过 |
| 2 | `ssl` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 44 RUN / 0 FAIL | WARN |
| 3 | `runtime-php` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 26 RUN / 0 FAIL | WARN |
| 4 | `db-mysql` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 58 RUN / 0 FAIL | WARN |
| 5 | `file` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 68 RUN / 0 FAIL | WARN |
| 6 | `backup` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 54 RUN / 0 FAIL | WARN |
| 7 | `cron` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 26 RUN / 0 FAIL | WARN |
| 8 | `logs` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 15 RUN / 0 FAIL | WARN |
| 9 | `monitor` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 16 RUN / 0 FAIL | WARN |
| 10 | `firewall` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 23 RUN / 0 FAIL | WARN |
| 11 | `redis` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 84 RUN / 0 FAIL | WARN |
| 12 | `app-deploy` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 24 RUN / 0 FAIL | WARN |
| 13 | `runtime-node` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 28 RUN / 0 FAIL | WARN |
| 14 | `runtime-python` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 45 RUN / 0 FAIL | WARN |
| 15 | `db-postgres` | ✅ | ✅ | ✅ | ✅ | 有（登记，kill/timeout 真实 / disk/cgroup 合成） | 7 RUN / 0 FAIL | WARN |
| 16 | `dns` | ✅ | ✅ | ✅（只读状态目录，EACCES 旁证） | ❌ **缺** | 无 | 16 RUN / 0 FAIL | **FAIL（缺 cgroup）** |
| 17 | `container` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 54 RUN / 0 FAIL | WARN |
| 18 | `waf` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 39 RUN / 0 FAIL | WARN |

> 18 仓实跑合计 **673 RUN / 0 FAIL**（与 task-97 审计的 673 相同，差异是 dns 由 1 FAIL 变 0）。四类取证面：`site` 等 15 仓为独立四文件；`db-postgres` 为 `fault_test.go` 的 `TestKill9` / `TestTimeout` + `inject_test.go` 的 `TestDiskFullFault` / `TestCgroupLimitFault`；`dns` 为 `TestKill9` / `TestTimeout` + `degrade_test.go` 的只读状态目录（磁盘类物理旁证）——cgroup 无任何文件/测试名/关键词命中。

### 2.3 dns UDS 路径长度修复

- 复现（修复前，`GOTMPDIR=/tmp/gotmp-faultaudit`）：`TestReloadDegradesExplicitly/bind9_缺_rndc_时显式要求_root` 的 socket 路径 109 B > 108 B，`bind: invalid argument`，exit 1。
- 修法（`kore-plugin-dns/tests/fault/helpers_test.go` 新增 `shortSocketDir`）：UDS 目录改用不拼测试名的短前缀（`os.MkdirTemp("", "kd")`，测试结束 `RemoveAll`），`startPlugin` / `startPluginEnv` / `TestCorruptConfigFailsFast` 三处监听点统一改用它；断言一条未动、测试未删。
- 验证：同一长 `GOTMPDIR` 复跑 `go test -count=1 -v ./tests/fault/...` → **16 RUN / 0 FAIL，exit 0**。
- 门禁侧再加一层短 `GOTMPDIR` 隔离（`FAULT_TEST_TIMEOUT` 可覆盖），门禁判测试逻辑而不是宿主 `TMPDIR` 长度。

### 2.4 额外覆盖的 5 个 production 声明仓

| 插件 | 四类 | 合成 | 实跑 | 判定 |
| --- | --- | --- | --- | --- |
| `discover` | 齐 | 有（登记） | 18 RUN / 0 FAIL | WARN |
| `process` | 齐 | 有（登记） | 26 RUN / 0 FAIL | WARN |
| `terminal` | 齐 | 有（登记） | 20 RUN / 0 FAIL | WARN |
| `ssh-guard` | 齐（cgroup 真实 pids.max + synthetic OOM；disk 为 UDS 507 合成） | 有（登记） | 37 RUN / 0 FAIL | WARN |
| `echo` | **缺磁盘满、cgroup** | 无 | 18 RUN / 0 FAIL | **FAIL（缺 2 类）** |

`echo` 是 M1 验证件（不参与 18 产品评级），但其索引与仓库 `depth_level` 均为 `production`；本裁决按 depth 轴统一核对，缺类如实 FAIL，不另开豁免口子。

## 3. 合成登记清单（20 条，v1.1 期限）

`scripts/fault-synthetic-pending.txt` 首登 20 仓：18 产品级 16 条（`site` / `dns` 无合成）+ `discover` / `process` / `terminal` / `ssh-guard` 4 条。逐条理由（摘要）见清单原文；分类：

- **纯合成（四类共用 `NewFaultError(kind)` / `InjectFault` / `certs.Fault*` / `logic.Fault*`）**：15 条（含 `db-postgres` 为部分合成：kill/timeout 真实、disk/cgroup 合成）。
- **合成 + 真实旁证**：`ssl`（TLS 握手超时）、`logs`（SIGKILL `sleep` / `/dev/full` / context）、`app-deploy`（只读数据根）、`terminal`（SIGKILL 杀 shell）、`ssh-guard`（pids.max 真实 + UDS 507 合成）。
- 期限统一 **v1.1**；补齐真实注入后从清单删除，移出即转硬判据。

## 4. 全链同步（本轮执行）

| # | 文件 / 位置 | 改动 |
| --- | --- | --- |
| 1 | `scripts/presets-check.sh` | 判据② 改为 a–e 五条；新增 `FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE` / 登记清单解析 / 实跑 runner；头部注释写死四类规则（不放宽） |
| 2 | `scripts/fault-synthetic-pending.txt` | 新建：20 仓合成登记（id / 日期 / v1.1 / 理由） |
| 3 | `docs/DECISIONS/0072-fault-gate-b.md` | 本 ADR（新，accepted） |
| 4 | `docs/DECISIONS/0064-product-grading-17-3.md` | **仅 append** §9 注记：判据② 执行口径按本 ADR，产品 18/2 与 depth 23/1 不变 |
| 5 | `docs/DECISIONS/0070-waf-product-grade-18-2.md` | **仅 append** §9 注记：waf ② 的合成登记按本 ADR 披露（B1 继续有效），不改 18/2 |
| 6 | `.agents/QUALITY-GATES.md` | G-18 ⑦ / G-20 判据②段 / 严重级别表同步新口径与 2026-12-01 实测 |
| 7 | `AGENTS.md` | G-18 / G-20 / `make presets-check` 速查行同步；链本 ADR |
| 8 | `.agents/verify/fault-gate.md` | task-99 验收报告：规则、18 仓结果、登记、dns、退出码、commit sha、残余 |
| 9 | `kore-plugin-dns/tests/fault/helpers_test.go` / `degrade_test.go` | UDS 短路径修复（断言未动） |

**不改**：`PLUGIN-CATALOG` 的 18/2 计数、`V1-GOALS` / `ROADMAP` / `README`、`kore-plugins` 索引 / 预设 / 市场页、任何插件业务代码（`dns` 仅测试目录）、ADR-0064/0070 原文。

## 5. 被否方案

| 方案 | 否决理由 |
| --- | --- |
| A. 立即把「真实注入」升为 FAIL | 17/18 仓要一夜打红，等于推翻 ADR-0070 的分级裁决；且真实 harness（SIGKILL/ENOSPC/cgroup v2）成本极高，不是本卡能闭环 |
| C. 只做 `KORE_REAL_FAULT` 环境门控套件 | 默认不跑 = 默认未验证；先要有四类静态面与实跑面，才谈真实套件（v1.1 路径） |
| D. 只加实跑、不查四类 | dns 缺 cgroup 仍会绿；「有测试在跑」不等于「四类齐」，假绿灯换一层皮 |
| E. 硬编码 18 产品名单 / 让 echo 免检 | 制造第二份产品名单，违反计数唯一来源；且「depth=production 但不查」会让商店继续把 echo 标成生产级 |
| F. 把 dns 的缺 cgroup 记 pending 豁免 | 缺类不是合成，清单只登记合成债；给缺类开口子等于放宽判据 |
| G. 只修 dns 测试、不改门禁 | 门禁仍看不见四类缺口与实跑红，task-97 的问题原样保留 |

## 6. 后果与遗留

- **判据② 由静态存在性变为「四类 + 合成披露 + 实跑」**；合成债 20 条带 v1.1 期限，缺类 2 仓（`dns` / `echo`）为明确 FAIL。
- **dns**：UDS 路径长度已修，实跑 16/16 PASS；缺 cgroup 未补——本卡不伪造 cgroup 用例，需后续补真实 cgroup 用例（或按产品裁决降级，另开 ADR）。
- **echo**：缺磁盘满 / cgroup 两类；它是验证件、非 18 产品，但 depth=production 受同一门禁约束。可选路径：补测试 / 降 depth 元数据 / 单独 ADR 说明；本卡不越权改 echo 仓或索引。
- **合成登记的真实性边界**：检测是关键词辅助面（`NewFaultError` 等强特征 + 测试作者自述「合成/不是真实」），不做语义判定；未命中不等于真实注入，命中必须登记。`ssh-guard` 的 UDS 507 合成磁盘故障靠其自述标注命中；若未来去掉标注，检测会漏——人工审计仍是第二道闸。
- **判据① 未变**：boundary 四类/并发/真跑仍按原口径；本轮 23 仓真跑 PASS。
- **退出码**：`presets-check` 当前 exit 1（2 条缺类 FAIL，符合验收「或明确 FAIL 清单」）；`docs-check` / `copy-consistency-check` 需 exit 0（见验收报告）。

## 7. 复审条件

1. **v1.1 真实故障注入落地**（SIGKILL / 真实超时 / ENOSPC / cgroup 写入）→ 逐仓从 `fault-synthetic-pending.txt` 删除并重跑本 ADR §2，把合成 WARN 升为硬判据；同步更新 ADR-0070 §3.1 B1。
2. **`dns` 补 cgroup 用例** → 重跑门禁，dns 转 PASS；若决定降级，另开 ADR，不得只改门禁或清单。
3. **`echo` 缺类处理**（补测试 / 降 depth / 单列豁免）→ 必须先有裁决；不得把「验证件」当默认免检理由。
4. **`presets-check` 判据② 规则变更**（四类关键词、合成正则、超时、清单字段）→ 同轮更新本 ADR、QUALITY-GATES、AGENTS 与验收报告；判据只收紧不放宽。
5. **新增 production 声明** → 必须四类齐 + 合成登记或真实注入 + 实跑 PASS；缺一 FAIL。
