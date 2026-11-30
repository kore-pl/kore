# task-99 验收报告：G-20 判据② 方案 B 整改（四类硬检查 + 合成登记 + 实跑）

> 执行 agent：`[agent:fault-gate]` · 日期：2026-12-01 · 类型：门禁整改 + 文档同步 + dns 测试修复（未 push / 未 amend / 未 `git add .`）
> 写域：`kore/{scripts/presets-check.sh,scripts/fault-synthetic-pending.txt,docs/DECISIONS/{0072-fault-gate-b,0064-product-grading-17-3,0070-waf-product-grade-18-2}.md,.agents/{QUALITY-GATES.md,verify/fault-gate.md},AGENTS.md}`、`kore-plugin-dns/tests/fault/**`
> 依据：task-97 审计 [fault-coverage-audit.md](fault-coverage-audit.md)（`09513b8`）、`docs/PLUGIN-CATALOG.md:90`、ADR-0064 / ADR-0070、`AGENTS.md` G-18/G-20
> 判据：只收紧不放宽；合成登记带 v1.1 期限；缺类 / 实跑红 FAIL，不得静默绿。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 判据② 新规则 | 四类硬检查 + 合成检测/登记 + `go test ./tests/fault/...` 实跑；缺类/实跑红 FAIL | `scripts/presets-check.sh` 头部注释与 `FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE` |
| production 声明核对 | **23 条**：硬判据通过 21 / 缺类 FAIL 2 / 合成登记 WARN 20 | 门禁输出 §3.1 |
| 18 产品仓 | 四类齐 17/18（`dns` 缺 cgroup）；合成 16 仓登记；实跑 **673 RUN / 0 FAIL** | §2 矩阵 |
| 合成登记 | **20 仓**（16 产品 + `discover`/`process`/`terminal`/`ssh-guard`），期限统一 v1.1 | `scripts/fault-synthetic-pending.txt` |
| dns UDS 修复 | 109 B → 短路径；长 `GOTMPDIR` 下 **16 RUN / 0 FAIL** | §4 |
| `presets-check` | **exit 1**，FAIL 清单明确：`dns` 缺 cgroup、`echo` 缺磁盘/cgroup | §3.1 |
| `docs-check` / `copy-consistency` | **exit 0** / **exit 0**（5 pass / 1 warn / 0 fail；23 pass / 0 fail） | §5 |
| 提交 | `kore` `e4bfcb2` · `kore-plugin-dns` `977cfd4`（本报告随 `e4bfcb2` 落库，sha 由后续 docs 提交补入） | §7 |

**一句话结论**：判据② 从「有目录就算过」升级为「四类硬检查 + 合成登记 + 实跑」，18 产品仓的实跑红（dns UDS 长度）已修绿、16 仓合成债带 v1.1 期限登记；`dns` 缺 cgroup 与 `echo` 缺两类以明确 FAIL 暴露，不再假绿。

## 1. 新判据规则（写死在脚本注释，不放宽）

| # | 规则 | 失败级别 |
| --- | --- | --- |
| a | `tests/fault/` 存在且含 `func Test` 的 `*_test.go` | 缺失/空目录 `[FAIL]` |
| b | 四类硬检查：kill -9 / 超时 / 磁盘满 / cgroup 超限 各 ≥1；取证面 = 文件名 + 测试函数名 + 内容关键词 | 缺类 `[FAIL]`，无清单豁免 |
| c | 合成检测：`NewFaultError` / `InjectFault` / `KORE_FAULT` / `FaultKind` / `faultError(` / `certs.Fault*` / `logic.Fault*` / `FaultKilled` / 「合成故障/合成桩/不是真实」 | 已登记 `[WARN]`；未登记 `[FAIL]`；陈旧 `[WARN]` |
| d | 实跑：`GOWORK=off go test -count=1 -timeout <FAULT_TEST_TIMEOUT>s ./tests/fault/...`（默认 180s，超时杀进程组；短 `GOTMPDIR`） | 红/编译失败/超时 `[FAIL]` |
| e | 合成登记格式：`id|登记日期(YYYY-MM-DD)|期限(v1.1)|理由`；清单不是放行名单 | 格式错误 `[FAIL]` |

逐类关键词（`FAULT_CATEGORIES` 注释原文摘要）：

- **kill -9**：文件名 `kill`；测试名 `Kill`；内容 `SIGKILL` / `Process.Kill` / `Process.Signal` / `kill -9` / `Kill9`。
- **超时**：文件名 `timeout`；测试名 `Timeout`；内容 `DeadlineExceeded` / `ETIMEDOUT` / `timed out` / `context deadline` / `超时`。
- **磁盘满**：文件名 `disk|full|enospc`；测试名 `Disk|Full|ENOSPC`；内容 `ENOSPC` / `no space left` / `/dev/full` / `磁盘满` / `DiskFull` / `只读状态` / `chmod 0[45]xx`（只读目录是真实 EACCES 写失败旁证，按磁盘类计入，报告须注明不是 ENOSPC）。
- **cgroup 超限**：文件名 `cgroup`；测试名 `Cgroup`；内容 `cgroup` / `memory.max` / `memory_max` / `ulimit` / `TasksMax` / `pids.max`。

关键词只证明「有该类测试/代码」，不证明「真实注入」；真实性由合成检测单独披露。合成检测是辅助面，命中必须登记，未命中不等于真实（见 §8）。

## 2. 18 产品仓结果（四类 / 合成 / 实跑）

| # | 插件 | kill | 超时 | 磁盘满 | cgroup | 合成 | 实跑 RUN/FAIL | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `site` | ✅ | ✅ | ✅ | ✅（ulimit 近似） | 无 | 46/0 | 硬判据通过 |
| 2 | `ssl` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 44/0 | WARN |
| 3 | `runtime-php` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 26/0 | WARN |
| 4 | `db-mysql` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 58/0 | WARN |
| 5 | `file` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 68/0 | WARN |
| 6 | `backup` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 54/0 | WARN |
| 7 | `cron` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 26/0 | WARN |
| 8 | `logs` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 15/0 | WARN |
| 9 | `monitor` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 16/0 | WARN |
| 10 | `firewall` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 23/0 | WARN |
| 11 | `redis` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 84/0 | WARN |
| 12 | `app-deploy` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 24/0 | WARN |
| 13 | `runtime-node` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 28/0 | WARN |
| 14 | `runtime-python` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 45/0 | WARN |
| 15 | `db-postgres` | ✅ | ✅ | ✅ | ✅ | 有（登记；kill/timeout 真实，disk/cgroup 合成） | 7/0 | WARN |
| 16 | `dns` | ✅ | ✅ | ✅（只读状态目录，EACCES 旁证） | ❌ **缺** | 无 | 16/0 | **FAIL（缺 cgroup）** |
| 17 | `container` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 54/0 | WARN |
| 18 | `waf` | ✅ | ✅ | ✅ | ✅ | 有（登记） | 39/0 | WARN |

- 18 仓实跑合计 **673 RUN / 0 FAIL**；与 task-97 审计的 673 RUN 一致，差异是 dns 由 1 FAIL 变 0。
- 真实性分层不因本门禁改变：`site` 4 类真实（cgroup 为 `ulimit -v` 近似）；`db-postgres` 2 真实 + 2 合成；`dns` 2 真实 + 1 磁盘旁证 + 1 缺类；其余 15 仓含合成注入（详见 task-97 审计 §2/§5）。门禁的 WARN 输出不得被写成「真实故障注入已通过」。

## 3. 门禁实测与 5 个额外 production 声明仓

### 3.1 `presets-check`（exit 1，FAIL 清单明确）

```text
命令: cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
退出码: 1
关键输出:
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 21 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.6s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.2s
presets-check: 8 pass, 20 warn, 2 fail
FAIL 清单:
- dns: 判据②不满足：故障注入四类缺 cgroup 超限
- echo: 判据②不满足：故障注入四类缺 磁盘满、cgroup 超限
```

按验收口径「exit 0 或明确 FAIL 清单」，本卡的 FAIL 清单就是上述 2 条：`dns` 属 18 产品仓，`echo` 属 depth=production 的验证件（非 18 产品）。两者都未用清单豁免，符合「缺类 FAIL」。

### 3.3 负例自证（实跑红 → FAIL，不静默绿）

在 `/tmp` 隔离副本（`kore-plugin-monitor` 拷贝 + 一条故意失败的 `TestNegativeRed` + 最小索引/预设，不触碰任何插件仓）上跑同一门禁：

```text
命令: INDEX_FILE=/tmp/kf-negative/index/plugins.json PLUGIN_REPOS_DIR=/tmp/kf-negative \
      PRESETS_DIR=/tmp/kf-negative/presets bash scripts/presets-check.sh
退出码: 1
输出:
[FAIL] production 判据②不满足（硬判据，清单不豁免）: monitor: 判据②不满足：
  go test ./tests/fault/... -count=1 未通过（2.0s，单仓上限 180s）：--- FAIL: TestNegativeRed (0.00s)
[INFO] 判据② 实跑: 1 个仓 → go test PASS 0 / 不通过 1 · 累计 2.0s
```

临时副本已删除。另两条负例是天然存在的：首次接入、尚未建登记清单时 20 仓合成全部 `[FAIL]`（未登记合成 → FAIL）；`dns` / `echo` 的缺类 `[FAIL]`（缺类 → FAIL）。三条合起来证明门禁不是「只写不跑」。

### 3.2 额外覆盖的 5 仓

| 插件 | 四类 | 合成 | 实跑 RUN/FAIL | 判定 |
| --- | --- | --- | --- | --- |
| `discover` | 齐 | 有（登记） | 18/0 | WARN |
| `process` | 齐 | 有（登记） | 26/0 | WARN |
| `terminal` | 齐 | 有（登记） | 20/0 | WARN |
| `ssh-guard` | 齐（cgroup 真实 pids.max + synthetic OOM；disk 为 UDS 507 合成） | 有（登记） | 37/0 | WARN |
| `echo` | **缺磁盘满、cgroup** | 无 | 18/0 | **FAIL（缺 2 类）** |

说明：门禁按 `depth_level=production` 核对（23 仓），不硬编码 18 产品名单；18 产品是 depth 23 的子集。`echo` 索引与仓库 `info.json` 均为 `production`，缺类在 depth 轴上一视同仁，不用「验证件」身份开豁免口子（见 ADR-0072 §1.2）。

## 4. dns UDS 路径长度：修复与验证

- **复现**（修复前，`GOTMPDIR=/tmp/gotmp-faultaudit`）：
  `TestReloadDegradesExplicitly/bind9_缺_rndc_时显式要求_root` 的 `kore.sock` 路径 **109 B** > Linux `sockaddr_un.sun_path` 上限 **108 B**（含 NUL），`bind(2)` 返回 `EINVAL`，测试打印 `invalid argument`，exit 1。
- **修法**（只改测试目录，断言一条未动、测试未删）：
  - `kore-plugin-dns/tests/fault/helpers_test.go` 新增 `shortSocketDir(t)`：`os.MkdirTemp("", "kd")` + `t.Cleanup(RemoveAll)`，目录名不拼测试名；
  - `startPlugin` / `startPluginEnv` / `TestCorruptConfigFailsFast` 三处 UDS 监听点改用 `shortSocketDir(t)`；
  - 门禁侧再加一层短 `GOTMPDIR` 隔离（`FAULT_TEST_TIMEOUT` 可覆盖），避免把宿主 `TMPDIR` 长度当测试结果。
- **验证**（同一长 `GOTMPDIR` 复跑）：

```text
命令: cd kore-plugin-dns && GOWORK=off GOTMPDIR=/tmp/gotmp-faultaudit go test -count=1 -v ./tests/fault/...
退出码: 0
输出: 16 RUN / 0 FAIL；ok github.com/pengtang1024/kore-plugin-dns/tests/fault 2.797s
```

- 附加验证：`gofmt -l tests/fault/` 空输出、`go vet ./tests/fault/` exit 0。

## 5. 合成登记清单（20 条）

文件：`scripts/fault-synthetic-pending.txt`（字段 `id|登记日期|期限|理由`）。产品仓 16 条：

`app-deploy`、`backup`、`container`、`cron`、`db-mysql`、`db-postgres`、`file`、`firewall`、`logs`、`monitor`、`redis`、`runtime-node`、`runtime-php`、`runtime-python`、`ssl`、`waf`。

额外 4 条（depth=production，非 18 产品）：`discover`、`process`、`terminal`、`ssh-guard`。

逐条理由摘要：

- 12 仓四类共用 `<op>.NewFaultError(kind)`（app-deploy / backup / container / db-mysql / file / firewall / monitor / redis / runtime-node / runtime-php / runtime-python / waf）。
- `cron` / `terminal` 用 `InjectFault` 测试钩子；`ssl` 用 `certs.FaultKind`；`logs` 用 `logic.Fault*` 合成旗标。
- `db-postgres` kill/timeout 真实，disk/cgroup 合成；`app-deploy`/`logs`/`ssl` 另有真实旁证但不命中四类命名用例；`ssh-guard` disk 为 UDS 507 合成、cgroup 为 pids.max 真实 + synthetic OOM。
- 期限统一 **v1.1**；补齐真实注入后删除对应行，移出清单 = 转硬判据；条目未补真实注入即逾期技术债。

## 6. 文档与门禁同步

| 文件 | 改动 |
| --- | --- |
| `scripts/presets-check.sh` | 判据② a–e；`FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE` / 清单解析 / 实跑 runner；头部注释写死规则 |
| `scripts/fault-synthetic-pending.txt` | 新建：20 仓登记（v1.1 期限） |
| `docs/DECISIONS/0072-fault-gate-b.md` | 新 ADR（accepted）：问题、五条规则、18 仓证据、dns 修复、登记、被否方案、复审条件 |
| `docs/DECISIONS/0064-product-grading-17-3.md` | append §9：判据② 口径按 ADR-0072；18/2 与 23/1 计数不变 |
| `docs/DECISIONS/0070-waf-product-grade-18-2.md` | append §9：waf ② 合成登记（B1 继续有效）；不得写成真实注入 |
| `.agents/QUALITY-GATES.md` | G-18 ⑦ / G-20 判据② / 严重级别表现状同步（8 pass / 20 warn / 2 fail） |
| `AGENTS.md` | G-18 / G-20 / `make presets-check` 速查行同步；链 ADR-0072 |
| `kore-plugin-dns/tests/fault/{helpers,degrade}_test.go` | UDS 短路径；断言未动 |

## 7. 提交与退出码

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `bash scripts/presets-check.sh` | **1** | 8 pass / 20 warn / 2 fail（FAIL 清单见 §3.1） |
| `bash scripts/docs-check.sh` | **0** | 5 pass / 1 warn / 0 fail |
| `bash scripts/copy-consistency-check.sh` | **0** | 23 pass / 0 warn / 0 skip / 0 fail |
| `bash -n scripts/presets-check.sh` | 0 | 语法通过 |
| `gofmt -l kore-plugin-dns/tests/fault/` | 0 | 空输出 |
| `go vet ./tests/fault/`（dns） | 0 | 无诊断 |
| `go test -count=1 -v ./tests/fault/...`（18 仓） | 0 | 673 RUN / 0 FAIL |
| `go test -count=1 -v ./tests/fault/...`（5 支撑仓） | 0 | 119 RUN / 0 FAIL |

提交（均未 push / 未 amend / 未 `git add .`；kore 用 `git commit -m ... -- <精确路径>`）：

- `kore`：`e4bfcb2` — `[agent:fault-gate] feat(presets-check): 判据② 四类硬检查 + 合成登记 + 实跑 + ADR-0072`
- `kore-plugin-dns`：`977cfd4` — `[agent:fault-gate] test(fault): UDS 短路径修复（sun_path 108B 上限）`
- 本报告：随 `kore` docs 提交带入；sha 见 `git log -1 -- .agents/verify/fault-gate.md`。

## 8. 残余与诚实边界

| 级别 | 项 | 证据 | 建议 |
| --- | --- | --- | --- |
| P1 | `dns` 缺 cgroup 类 | 门禁 FAIL；`grep -rni cgroup kore-plugin-dns/tests/fault` 0 命中 | 后续卡补真实 cgroup 用例（pids/memory.max），或按产品裁决降级；本卡不伪造 |
| P1 | `echo` 缺磁盘满/cgroup 类 | 门禁 FAIL；`tests/fault/` 仅 fault/budget/helper | 补两类测试或另开 ADR 处理 depth 元数据；本卡不越权改 echo 仓/索引 |
| P2 | 19 仓合成注入未真实化 | `scripts/fault-synthetic-pending.txt` 20 条（含 ssh-guard 混合） | v1.1 前逐仓补真实 SIGKILL/ENOSPC/cgroup；移出清单 |
| P2 | 合成检测是关键词辅助面 | `FAULT_SYNTHETIC_RE`；ssh-guard 靠自述「合成桩/不是真实」命中 | 未命中不等于真实；人工审计仍是第二道闸；新增合成必须登记 |
| P3 | `site` cgroup 是 `ulimit -v` 近似 | task-97 审计 §2 注 | 与 dns cgroup 补齐一并评估是否升级为 cgroup v2 字面口径 |
| P3 | 判据② 实跑默认 180s/仓；23 仓约 25s | 门禁输出 | 若后续某仓变慢，可用 `FAULT_TEST_TIMEOUT` 覆盖并在证据中写明 |

**没有做的事**：未改任何插件业务代码；未删/弱化任何测试断言；未把 dns 的缺 cgroup 或 echo 的缺类塞进清单豁免；未把 20 条合成 WARN 写成「真实故障注入已通过」；未 push / 未 amend / 未 `git add .`。

## 9. 复现命令

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
bash scripts/presets-check.sh; echo "presets-check=$?"          # 期望 exit 1 + 2 条 FAIL 清单（dns/echo）
bash scripts/docs-check.sh; echo "docs-check=$?"                # 期望 0
bash scripts/copy-consistency-check.sh; echo "copy=$?"          # 期望 0

# dns UDS 修复复跑（长 GOTMPDIR 下）
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-dns
GOWORK=off GOTMPDIR=/tmp/gotmp-faultaudit go test -count=1 -v ./tests/fault/...; echo "dns-fault=$?"

# 18 产品仓逐仓（门禁内部同命令；-v 仅用于计数）
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-<id>
GOWORK=off go test -count=1 -v ./tests/fault/...
```
