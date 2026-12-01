# db-postgres cgroup 故障转真（task-127）验收报告

> 执行 agent：`[agent:pg-cgroup]` · 日期：2026-12-01 · 类型：实现 + 真跑取证（非只读审计）
> 写域：`kore-plugin-db-postgres/tests/fault/**`、本文件；**未改** `kore/scripts/fault-synthetic-pending.txt`（并发冲突，建议行见 §5）
> 取证现场：db-postgres `develop` 提交 `e743fe4e54953cc7c488ef30d7fd7467c1f52e39`（父 `0a6a525`）；kore 报告提交见 §8
> 纪律：**未改生产代码**（`internal/pgop/**` 零改动）、未改门禁脚本、未删/未放宽任何既有断言、未 push、未 amend、未 `git add .`
> 判据：`docs/PLUGIN-CATALOG.md:90`「kill -9 / 超时 / 磁盘满 / cgroup 超限四类各 1 次」；执行口径 [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1（四类硬检查 + 合成登记 + 实跑）

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 真实 cgroup 超限（psql） | ✅ 生产 `db-postgres.query` 的 psql 替身在瞬时 scope 内被内核 OOM 杀 | `memory.max=33554432`、`hog_status=137`、`memory.events oom=1 oom_kill=1`；返回 `E_UPSTREAM`「psql 失败: Killed」、结果体为空 |
| 真实 cgroup 超限（pg_dump） | ✅ 生产 `db-postgres.backup` 的 pg_dump 替身同样被 OOM 杀 | 同上内核证据；失败后目标文件已删、备份目录零残留 |
| SIGKILL 取证 | ✅ 内核事实，不是 Go 侧文案自证 | `hog_status=137`（128+9）、`memory.events oom_kill=1`、内核 `oom-kill:...task=python3,pid=…`、systemd「The kernel OOM killer killed some processes in this unit」 |
| 无残留 scope | ✅ 单元 not-found + list-units 无记录 + cgroup 目录消失 | 临时 scope 用 `--collect`；断言见 `assertCgroupScopeGone`；实跑后锚定枚举零残留 |
| 默认门控 | ✅ 未设 `KORE_REAL_FAULT=1` 时 5 个真实用例带原因 skip | 默认 12 RUN / 7 PASS / 5 SKIP，exit 0；`[SKIP]` 原文见 §4 |
| 真跑 | ✅ 默认 / 真实 / 全仓三条验收命令全 exit 0 | 见 §7 |
| pending 登记 | 行保留，理由建议更新为「kill/disk/cgroup 真实」；**未写入**（写域禁止） | 建议行见 §5；合成用例 `TestCgroupLimitFault` 仍在，按 ADR-0072 §1.3 不移出清单 |
| 门禁 | ✅ `presets-check` exit 0：`8 pass / 20 warn / 0 fail`，判据② 23/23 PASS | db-postgres 仍 WARN（合成登记），理由文案过期由 pending 行更新收口 |

**一句话**：cgroup 类从 `inject_test.go` 的 `NewFaultError(FaultCgroup)` 协议码映射，升级为「systemd 用户瞬时 scope 施加 `MemoryMax=32M` → 内核 OOM killer SIGKILL → 生产 psql / pg_dump 执行路径返回可读 `E_UPSTREAM`」的真实注入，并用内核日志 + `memory.events` + 替身退出状态三层取证；scope 无残留，默认门控与全仓测试全绿。

## 1. 真伪对照

| 类别 | 改造前 | 改造后（本卡） | 关键证据 |
| --- | --- | --- | --- |
| cgroup 超限 | `inject_test.go:115 TestCgroupLimitFault` 用 `NewFaultError(FaultCgroup)`，只验 12 个方法 → `E_UNSUPPORTED` 映射 | 新增 `real_cgroup_test.go` 两条真实用例：生产 Client 经 wrapper 在瞬时 scope 内拉起替身 | 见 §3 |
| psql 执行路径 | kill 用例覆盖「runner 被外部 SIGKILL」；cgroup 无真实覆盖 | `db-postgres.query` → 真实 psql 替身在 scope 内被 OOM 杀 | `E_UPSTREAM`「psql 失败: Killed」；无结果体；不落超时分支 |
| pg_dump 执行路径 | ENOSPC 用例覆盖「备份写满」；cgroup 无真实覆盖 | `db-postgres.backup` → 真实 pg_dump 替身在 scope 内被 OOM 杀 | 同上；半成品删除、目录零残留 |
| 合成映射 | `TestCgroupLimitFault` 保留 | **未删未改**：它继续覆盖 12 方法协议码矩阵，真实用例覆盖物理故障 → 生产路径 | 12 RUN 中包含该用例 |

覆盖口径差异（如实披露）：真实用例按**执行路径**取证（query 走 `Client.run/Query`、backup 走 `Client.Backup`），不把同一物理故障在 12 个方法上重复制造；协议码矩阵仍由既有合成用例覆盖。

## 2. 实现与参数

新增 `tests/fault/real_cgroup_test.go`（`//go:build linux`，398 行）：

1. `requireCgroupSupport`：门控 → `systemd-run`/`systemctl`/`python3` → `XDG_RUNTIME_DIR`/`DBUS_SESSION_BUS_ADDRESS` → `/sys/fs/cgroup` 是 cgroup v2（magic `0x63677270`）→ 预检 scope 的 `memory.max` 确实等于 `33554432`。缺任一项 `skip` 并打印复现命令与原文，**不把 skip 当通过**。
2. `writeCgroupWrapper` 把生产 `PsqlBin` / `DumpBin` 指到 wrapper，由 wrapper 执行：
   `systemd-run --user --quiet --collect --scope --unit=<unique> -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue -- <替身>`
   生产子进程环境是白名单（`client.go:437 psqlEnv` / `:456 minimalEnv`），D-Bus 变量不会自动透传，因此 wrapper 自行 export。
3. 替身先记录自身 cgroup、`memory.max`、`memory.swap.max`、PID，再起 `python3` 触碰 128 MiB（`b"x" * 134217728`），`wait` 后记录子进程退出状态与 `memory.events`，并以该状态退出——生产路径必须看到失败。
4. 断言内核事实：scope 内 `memory.max=32M`、`memory.swap.max=0`、`hog_status=137`、`oom/oom_kill≥1`、`kill(pid,0)=ESRCH`；再断言 scope 无残留；备份用例额外断言半成品已删。

参数为什么必须多于任务原文的 `-p MemoryMax=32M`（均为取证正确性，不是放宽判据）：

- `MemorySwapMax=0`：本机有 8 GiB swap。只设 `MemoryMax=32M` 时，cgroup 先把匿名页换出而不是 OOM——实测 200 MiB 分配**成功**、`memory.events oom_kill=0`，用例会变成假绿；禁用 swap 后同一条命令 137 退出、`oom_kill=1`。
- `OOMPolicy=continue`：systemd 259 在 scope 发生 OOM 后把单元置 `failed` 并向剩余进程发 SIGTERM，替身可能在写完 `memory.events` 前被打断。30 轮对照：不设该参数 **4/30** 轮被 SIGTERM 打断（rc=143、取证缺失）；设置后 **30/30** 轮完整（rc=137、`oom_kill=1`、stderr `Killed`）。这是稳定性必需项，不是降低断言。

## 3. 真跑证据（2026-12-01，本机 systemd 259 / cgroup v2）

### 3.1 psql（`db-postgres.query`）

```text
=== RUN   TestRealCgroupOOMPsqlReadableFailure
    real_cgroup_test.go:333: 真实 cgroup OOM 证据（psql）：scope=/user.slice/user-1000.slice/user@1000.service/app.slice/kore-pg-cgroup-psql-237345-1796085928890063493.scope memory.max=33554432 memory.swap.max=0；hog pid=237375 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；db-postgres.query 返回 E_UPSTREAM（"psql 失败: Killed"）；结果体为空；scope 无残留
--- PASS: TestRealCgroupOOMPsqlReadableFailure (0.15s)
```

### 3.2 pg_dump（`db-postgres.backup`）

```text
=== RUN   TestRealCgroupOOMPgDumpReadableFailure
    real_cgroup_test.go:392: 真实 cgroup OOM 证据（pg_dump）：scope=/user.slice/user-1000.slice/user@1000.service/app.slice/kore-pg-cgroup-pgdump-237345-1796085928977348068.scope memory.max=33554432 memory.swap.max=0；hog pid=237398 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；db-postgres.backup 返回 E_UPSTREAM（"psql 失败: Killed"）；半成品已删除、目录零残留；scope 无残留
--- PASS: TestRealCgroupOOMPgDumpReadableFailure (0.07s)
```

### 3.3 内核与 systemd 侧证（同一轮的 scope 名 / PID 对得上）

```text
kernel: oom-kill:constraint=CONSTRAINT_MEMCG,...oom_memcg=/user.slice/.../kore-pg-cgroup-psql-237345-...scope,task_memcg=...same...,task=python3,pid=237375,uid=1000
kernel: oom-kill:constraint=CONSTRAINT_MEMCG,...oom_memcg=/user.slice/.../kore-pg-cgroup-pgdump-237345-...scope,task_memcg=...same...,task=python3,pid=237398,uid=1000
systemd[1866]: kore-pg-cgroup-psql-237345-...scope: The kernel OOM killer killed some processes in this unit.
systemd[1866]: kore-pg-cgroup-pgdump-237345-...scope: The kernel OOM killer killed some processes in this unit.
```

判读：内核日志里的 `pid=237375/237398` 与用例记录的 `hog pid` 完全一致，`oom_memcg` 就是用例的瞬时 scope——OOM 发生在被测 scope 内，不是宿主全局 OOM 的旁证。

### 3.4 无残留 scope

- `systemctl --user show <unit>.scope -p LoadState` → `not-found`
- `systemctl --user list-units --all --type=scope`（按单元名锚定）→ 无残留
- `/sys/fs/cgroup<scope 路径>` → `No such file or directory`
- 30 轮机制验证全部 `--collect` 卸载，无 failed 单元残留

### 3.5 稳定性

```text
KORE_REAL_FAULT=1 go test -count=10 -run 'TestRealCgroup' ./tests/fault/...
ok  …/tests/fault  1.466s   （10 轮 20 次 OOM，exit 0）
```

## 4. 门控与默认运行

- 门控变量：`KORE_REAL_FAULT=1`（与 kill / ENOSPC / 容器停机同源口径）；未设置时 `requireRealFault` 打印原因并 `t.Skip`。
- 本次同步更新 `real_fault_helper_test.go` 的头注释与 skip 文案（原「三类」→「四类」，默认不碰的真实故障面补 `cgroup OOM`），**不改任何断言**。

默认运行原文（`go test -count=1 -v`）：

```text
[SKIP] TestRealCgroupOOMPsqlReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/容器/cgroup OOM）
--- SKIP: TestRealCgroupOOMPsqlReadableFailure (0.00s)
[SKIP] TestRealCgroupOOMPgDumpReadableFailure: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/容器/cgroup OOM）
--- SKIP: TestRealCgroupOOMPgDumpReadableFailure (0.00s)
```

用例计数：默认 **12 RUN / 7 PASS / 5 SKIP**；`KORE_REAL_FAULT=1` 下 **12 RUN / 0 SKIP / 12 PASS**。

## 5. 建议 pending 行（**未写入** `kore/scripts/fault-synthetic-pending.txt`）

现文件第 25 行原文：

```text
db-postgres|2026-12-01|v1.1|kill/disk 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机，新增三类由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；cgroup 与四方法级注入仍为 pgop.NewFaultError(kind)
```

建议替换为（字段口径不变：id|登记日期|期限|理由；理由内无 `|`）：

```text
db-postgres|2026-12-01|v1.1|kill/disk/cgroup 真实（真实子进程 kill -9、64 KiB tmpfs 真实 ENOSPC、docker postgres:16 停机、systemd-run --user --scope MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控；fault_test.go 的 SIGKILL/不回 hello 真超时本就真实）；四方法级注入仍为 pgop.NewFaultError(kind)，inject_test.go 的 TestCgroupLimitFault 保留协议码映射
```

理由：`inject_test.go` 仍有 `NewFaultError` 合成注入（cgroup 协议码映射 + 四方法级），按 ADR-0072 §1.3「清单里 → WARN，移出 = 转硬判据」，本卡**不移除**该行，只把理由改成事实；补齐真实注入的是新的 `real_cgroup_test.go`，不是删掉合成矩阵。

## 6. 门禁（kore `presets-check`，2026-12-01 实跑）

```text
命令: cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
退出码: 0
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.9s（单仓上限 180s）
presets-check: 8 pass, 20 warn, 0 fail
```

db-postgres 行（原文，理由仍是旧文案——因为本卡不能改 pending 文件）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: db-postgres: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：…；cgroup 与四方法级注入仍为 pgop.NewFaultError(kind)）: inject_test.go:13 FaultKind；inject_test.go:16 NewFaultError；inject_test.go:20 NewFaultError（fault-synthetic-pending.txt）
```

说明：

- 四类静态面不再缺类：cgroup 类由 `real_cgroup_test.go` 的文件名 / 测试函数名 / 内容（`cgroup`、`memory.max`）命中；
- 合成检测对新增文件零命中（未引入 `NewFaultError` / `FaultKind` / 合成标注等）；db-postgres 的 WARN 仍来自既有 `inject_test.go`，与改造前一致；
- 判据② 实跑 23/23 PASS，未把 WARN 洗成 PASS。

## 7. 退出码

统一环境前缀：`GOWORK=off GOCACHE=/tmp/gocache-pgt GOTMPDIR=/tmp/gotmp-pgt`。

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 2.016s`；5 个真实用例带原因 skip |
| 2 | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` | **0** | `ok …/tests/fault 4.014s`；12 RUN / 12 PASS |
| 3 | `go test ./...`（另跑 `-count=1` 同结果） | **0** | 6 个包全 ok（根 / pgop / plugincfg / boundary / e2e / fault） |
| 4 | `KORE_REAL_FAULT=1 go test -count=10 -run TestRealCgroup ./tests/fault/...` | **0** | `ok … 1.466s`（稳定性） |
| 5 | `go vet ./...` | **0** | 无输出 |
| 6 | `gofmt -l tests/fault/` | 0（无输出） | 已格式化 |
| 7 | `bash scripts/presets-check.sh`（kore） | **0** | `8 pass, 20 warn, 0 fail`；判据② 23/23 PASS |

## 8. commit

| 仓 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-db-postgres` | `e743fe4e54953cc7c488ef30d7fd7467c1f52e39` | `[agent:pg-cgroup] test(db-postgres): 补真实 cgroup OOM 故障注入（psql/pg_dump）`，2 文件 +402/-3（新增 `real_cgroup_test.go` 398 行 + 既有 helper 的注释/skip 文案） |
| `kore` | 本文件首次提交（sha 见 `git log --diff-filter=A --format=%H -- .agents/verify/pg-cgroup.md`） | `[agent:pg-cgroup] docs(verify): db-postgres cgroup 故障转真（OOM 真实注入）` |
| `kore` | 回填提交（sha 见 `git log -1 --format=%H -- .agents/verify/pg-cgroup.md`） | 仅回填上一行的落库 commit sha，不改结论 |

均未 push、未 amend、未 `git add .`；db-postgres 仓按 `AGENTS.md` 用 `git commit -s` 签 DCO。

## 9. 残余与后续（不藏）

1. **错误文案不含信号号 / OOM 字样**：生产 `execError` 把 exit 137 + stderr `Killed` 压成「psql 失败: Killed」。可读（点名执行组件与失败、带 shell 的 `Killed` 事实），但不告诉运维「被信号 9 / cgroup OOM 杀死」。与 task-123 残余 #1 同源；本轮写域不含生产代码，**未改**。真实用例已把该行为固化（未来改文案需同步更新断言片段）。
2. **环境依赖**：需要 systemd 用户管理器、cgroup v2、`python3`、`MemorySwapMax` 与 `OOMPolicy` 属性支持（本机 systemd 259 实测支持）。缺项时 skip 并打印复现命令——是「环境不具备」而非「故障不存在」，默认门控实跑不受影响。
3. **OOMPolicy=continue 是稳定性条件**：不设时 30 轮中 4 轮被 systemd 的 OOM 后 SIGTERM 打断（取证缺失）。若未来 systemd 版本改变 scope 的 OOM 处理语义，需按新的 `systemctl`/journal 原文复核本参数。
4. **`TestCgroupLimitFault` 保留**：合成协议码矩阵仍在，pending 行不能移出清单；真实用例与合成用例互补，不是替换关系。
5. **pending 行未落库**：本卡写域禁止触碰并发文件，门禁 WARN 理由因此仍是旧文案（把 cgroup 写成纯合成）；建议行见 §5，需由持有该文件写域的卡落库。
6. **`GOTMPDIR=/tmp/gotmp-pgt` 需预先存在**（`go test` 不会自动创建该目录）；本机已建，验收命令可直接复跑。
7. **未跑 `make check` 全量 21 段**：超出本卡验收范围；`presets-check`（判据①② 阻断段）已单独真跑并通过。
