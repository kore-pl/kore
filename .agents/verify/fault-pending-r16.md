# task-128 验收报告：fault-synthetic-pending 三行统一更新（round16）

> 执行 agent：`[agent:fault-pending-r16]` · 日期：2026-12-01 · 类型：单写者精确替换 + 门禁复跑
> 写域：`kore/scripts/fault-synthetic-pending.txt`、`kore/.agents/verify/fault-pending-r16.md`（未碰其它文件）
> 依据：task-128、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1/§1.3、三份实现报告
> `.agents/verify/dbm-timeout-cg.md` / `redis-timeout-cg.md` / `pg-cgroup.md` 的 §5–§7 建议行
> 纪律：只改三行、其它 17 行逐字不动；未 push / 未 amend / 未 `git add .`

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 三行替换 | ✅ 完成（db-mysql / db-postgres / redis） | 改动前 `HEAD=f0e30f6`，diff 行号 24 / 25 / 32 |
| 行数与唯一性 | ✅ 数据行 20 · id 唯一 20 · 每行 4 字段 | Python 断言 + 文件 39 行（19 注释 + 20 数据） |
| 其它 17 行 | ✅ 逐字不变 | 与 `git show HEAD:scripts/fault-synthetic-pending.txt` 逐行比对，仅 3 行不同 |
| presets-check | ✅ exit 0 · `8 pass, 20 warn, 0 fail` | 判据② 实跑 23/23 PASS；三行 WARN 理由按新行回显 |
| 提交 | 改动提交 `954c14c805c4a307e93a5da576845305c57487a6`（短 `954c14c`） | 报告提交紧随其后（见 §5） |
| 一句话 | 三条合成债的理由已与三份实测报告对齐，门禁状态不变（仍 WARN），未把债务洗成 PASS。 |  |

## 1. 任务卡建议 vs 报告事实（有出入处以报告为准）

> 任务卡要求「用任务卡给出的建议原文，先核对报告事实；若报告与建议有出入按报告修正并在报告说明」。
> 三条建议原文均**没有直接照抄**，逐条差异如下（报告为证据源）：

| id | 任务卡建议原文 | 三份报告的实测/建议（事实源） | 落库采用 | 差异说明 |
| --- | --- | --- | --- | --- |
| `db-mysql` | 止于「残留合成为 13 方法×四类的 mysqlop.NewFaultError(kind) 方法级映射用例」 | `dbm-timeout-cg.md` §5 建议行追加「，只证明协议码映射、不证明四类真实性」；§2 明确 13 方法合成矩阵只是协议码映射 | 报告版（含追加分句） | 追加分句把「合成残留 ≠ 四类真实性」写死，避免 WARN 被误读为放行；旧行里的 0.6.2 契约句（信号号 N / ENOSPC→E_INTERNAL）任务卡与报告建议行都已不再保留，属理由收敛，不是事实被否 |
| `redis` | 「磁盘满（真实 64 KiB tmpfs ENOSPC）、超时（真实慢上游 5s 延迟 vs 生产 timeout_s=1 到点 i/o timeout）、cgroup（systemd scope MemoryMax=32M 真实内核 OOM，--collect 无残留）」 | `redis-timeout-cg.md` §7 建议行：磁盘满补「，目标为 plugincfg 配置写入路径」；超时写「真实慢上游**子进程** 5s 延迟**回复**」；cgroup 写「systemd-run --user --scope -p MemoryMax=32M 真实内核 OOM **SIGKILL**，--collect 无残留 **scope**」 | 报告版 §7 原文 | 任务卡是压缩摘写，丢了「plugincfg 写入路径」「子进程/回复」「SIGKILL/scope」四个可核验限定词；按报告补全。另：卡面「context 100ms」在 redis 生产契约不可表达（报告 §2：`minTimeoutS=1`，整秒），落库行按生产事实写 `timeout_s=1`，与报告一致 |
| `db-postgres` | 「systemd scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM……四方法级注入仍为 pgop.NewFaultError(kind)」 | `pg-cgroup.md` §5 建议行：`systemd-run --user --scope MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue`；结尾补「，inject_test.go 的 TestCgroupLimitFault 保留协议码映射」 | 报告版 §5 原文 | 保留 `TestCgroupLimitFault` 说明，避免读者以为合成矩阵已删除（该行仍应留在清单，ADR-0072 §1.3） |

其余事实核对：三条理由均对应报告「真实注入已落地」结论，且三仓 `tests/fault/` 仍命中 `FAULT_SYNTHETIC_RE`（db-mysql：`errcontract_test.go` / `helper_test.go`；db-postgres：`inject_test.go`；redis：`helper_test.go`），**行不能删也不能移出清单**——本轮只更新理由，不移出。

## 2. 三行 before / after

### 2.1 `db-mysql`（第 24 行）

```text
- db-mysql|2026-12-01|v1.1|kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC + docker mysql:8 停机，均由 KORE_REAL_FAULT=1 门控）且合成与真实断言已统一到新契约（0.6.2：信号号 N / ENOSPC→E_INTERNAL「磁盘空间不足」+ 操作提示）；timeout/cgroup 与四方法级注入仍为 mysqlop.NewFaultError(kind)
+ db-mysql|2026-12-01|v1.1|kill/disk/timeout/cgroup 四类真实注入均已落地（真实子进程 kill -9、100ms context 超时+SIGKILL 回收、64 KiB tmpfs 真实 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为 13 方法×四类的 mysqlop.NewFaultError(kind) 方法级映射用例，只证明协议码映射、不证明四类真实性
```

事实依据（`dbm-timeout-cg.md`）：§2 真伪矩阵四类全真实；§4.2 超时 100ms context → 子进程回收（101ms、ESRCH）；§4.3 cgroup `MemoryMax=32M` + `MemorySwapMax=0`（swap 未压住时 200 MiB 分配成功、`oom_kill=0`，压住后内核 OOM kill）；§3 `KORE_REAL_FAULT=1` 门控、默认 8 条真实用例带原因 skip。

### 2.2 `db-postgres`（第 25 行）

```text
- db-postgres|2026-12-01|v1.1|kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机，新增三类由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；cgroup 与四方法级注入仍为 pgop.NewFaultError(kind)
+ db-postgres|2026-12-01|v1.1|kill/disk/cgroup 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机、systemd-run --user --scope MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；四方法级注入仍为 pgop.NewFaultError(kind)，inject_test.go 的 TestCgroupLimitFault 保留协议码映射
```

事实依据（`pg-cgroup.md`）：§3.1/§3.2 psql 与 pg_dump 两条生产路径在 scope 内被内核 OOM（`hog_status=137`、`memory.events oom_kill=1`、scope 无残留）；§2 参数必要性（`MemorySwapMax=0` 防假绿、`OOMPolicy=continue` 30/30 完整）；§4 默认 5 真实用例带原因 skip。

### 2.3 `redis`（第 32 行）

```text
- redis|2026-12-01|v1.1|kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）已由 KORE_REAL_FAULT=1 门控用例覆盖；timeout/cgroup 与方法级 NewFaultError 矩阵仍为合成
+ redis|2026-12-01|v1.1|kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）、超时（真实慢上游子进程 5s 延迟回复 vs 生产 timeout_s=1 到点 i/o timeout）、cgroup（systemd-run --user --scope -p MemoryMax=32M 真实内核 OOM SIGKILL，--collect 无残留 scope）均已由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩 19 方法级 NewFaultError 矩阵
```

事实依据（`redis-timeout-cg.md`）：§4.1 慢上游真实子进程 5s 延迟、生产 `timeout_s=1` 在 1.001s 到点 `i/o timeout`、返回时上游仍存活；§4.2 scope 内 `memory.max=33554432`/`swap.max=0`、替身被 SIGKILL、`--collect` 后 `LoadState=not-found`；§3 默认 5 条真实用例带原因 skip。

## 3. 结构校验（行数 / 唯一性 / 四段格式 / 17 行不变）

改动前后均用同一脚本断言，关键输出：

```text
changed line numbers: [(24, 'db-mysql'), (25, 'db-postgres'), (32, 'redis')]
total lines: 39 | data lines: 20 | unique ids: 20
md5 before: 3f17d5429d6091a2aefb7db029ddbb29
md5 after:  27073a831587729c9243bf001088b378
replaced ids: ['db-mysql', 'db-postgres', 'redis']
```

校验项与结果：

| # | 校验 | 结果 |
| --- | --- | --- |
| 1 | 文件总行数不变（19 注释 + 20 数据 = 39） | ✅ |
| 2 | 数据行仍 20（task-128「总行数仍 20」按数据行口径） | ✅ |
| 3 | id 唯一（20 个不同 id，顺序与改前一致） | ✅ |
| 4 | 每行 `id|日期|期限|理由` 四段、无空段；日期 `YYYY-MM-DD`；期限 `v1.1`；理由内无多余 `|`（恰好 4 段即证明） | ✅ |
| 5 | 其它 17 行逐字不变：与 `git show HEAD:scripts/fault-synthetic-pending.txt` 逐行比对，仅第 24/25/32 行不同 | ✅ |
| 6 | `git diff --unified=0` 仅 3 行 `-` / 3 行 `+`，无它处改动 | ✅ |

> 说明：`fault-synthetic-pending.txt` 在改动前 `git status` 干净、`git diff` 为空，改前基线即 `HEAD`（`f0e30f6`）内容；因此第 5 项的 HEAD 比对等价于「改前 17 行逐字保留」。

## 4. presets-check 复跑（改动后）

命令（工作区共享，缓存/临时目录隔离；未改门禁脚本）：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
GOCACHE=<mktemp -d /tmp/gocache-fpr16b.XXXX> \
GOTMPDIR=<mktemp -d /tmp/gotmp-fpr16b.XXXX> \
bash scripts/presets-check.sh
# exit=0
```

关键输出（原文）：

```text
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 32.7s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 36.9s（单仓上限 120s；静态已不满足的仓不跑）
presets-check: 8 pass, 20 warn, 0 fail
```

三行理由按新行回显（节选理由段，完整行含命中文件清单）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: db-mysql: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/timeout/cgroup 四类真实注入均已落地（真实子进程 kill -9、100ms context 超时+SIGKILL 回收、64 KiB tmpfs 真实 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为 13 方法×四类的 mysqlop.NewFaultError(kind) 方法级映射用例，只证明协议码映射、不证明四类真实性）: errcontract_test.go:7 FaultKind；helper_test.go:49 FaultKind；helper_test.go:53 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: db-postgres: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机、systemd-run --user --scope MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；四方法级注入仍为 pgop.NewFaultError(kind)，inject_test.go 的 TestCgroupLimitFault 保留协议码映射）: inject_test.go:13 FaultKind；inject_test.go:16 NewFaultError；inject_test.go:20 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: redis: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）、超时（真实慢上游子进程 5s 延迟回复 vs 生产 timeout_s=1 到点 i/o timeout）、cgroup（systemd-run --user --scope -p MemoryMax=32M 真实内核 OOM SIGKILL，--collect 无残留 scope）均已由 KORE_REAL_FAULT=1 门控用例覆盖；仍为合成的只剩 19 方法级 NewFaultError 矩阵）: helper_test.go:19 FaultKind；helper_test.go:23 NewFaultError；helper_test.go:185 FaultKind（fault-synthetic-pending.txt）
```

- 无「合成登记清单陈旧条目」告警（三行均被 `fault_pending_seen` 命中，理由按新行输出）。
- 改动前基线同样为 `8 pass, 20 warn, 0 fail`（理由为旧文案），改动后状态不变、仅理由更新——符合「WARN 不是放行，只是带期限债务登记」。

## 5. 提交

| # | 提交 | 内容 |
| --- | --- | --- |
| 1 | `954c14c805c4a307e93a5da576845305c57487a6`（`954c14c`）`[agent:fault-pending-r16] chore(scripts): 更新合成故障登记三行（db-mysql/db-postgres/redis 四类已转真）` | 仅 `scripts/fault-synthetic-pending.txt`（3 insertions / 3 deletions）；`git show --stat` 无夹带 |
| 2 | 本报告的落库提交（`git log -1 --format=%H -- .agents/verify/fault-pending-r16.md`） | 仅本文件；因报告必须引用第 1 笔的 sha，无法自引用，故按本仓既定「sha 回填/报告单独提交」惯例（参见 `440c484`、`681b0b5`）分两笔，未 amend |

- 均未 push、未 amend、未 `git add .`；提交后 `git status --short scripts/fault-synthetic-pending.txt` 为空。
- 改动提交的父提交为 `f0e30f6`（改前 HEAD）。

## 6. 残余与诚实边界

1. **三行仍留在清单（仍 WARN）**：三仓方法级 `NewFaultError` 合成矩阵仍在（13 / 19 / 4 方法），按 ADR-0072 §1.3「移出 = 转硬判据」不具备移除条件；本轮只把理由改成事实，不用真实注入替合成矩阵背书。
2. **真实用例默认 skip**：`KORE_REAL_FAULT=1` 是门控设计（报告 §3），默认 `go test` 不碰真实子进程/容器/systemd scope；presets-check 的判据② 实跑只判 exit 0，不展开真实套件——理由行已写明门控。
3. **redis 卡面 100ms 与生产契约差异**：redis 生产 `timeout_s` 整秒最小 1s（报告 §2），100ms 无法经生产契约表达；落库行写生产事实 `timeout_s=1`，未沿用卡面 100ms。
4. **presets-check 依赖跨仓工作区现状**：23 个 production 仓的 `go test` 为真跑（共享工作树，各插件仓当前提交）；本轮 `PASS 23 / 不通过 0`，未改动任何插件仓。
5. **未改门禁脚本/其它文档**：`scripts/presets-check.sh`、ADR-0072、其余 17 行均未动；本轮无新增 ADR（理由更新不改变判据口径）。
