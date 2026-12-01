# task-133 验收报告：backup / ssl 两行合成债登记更新

> 执行 agent：`[agent:fault-pending-r16b]` · 日期：2026-12-01 · 类型：合成债登记更新 + 门禁复核
> 写域：`kore/scripts/fault-synthetic-pending.txt`、`kore/.agents/verify/fault-pending-r16b.md`（本报告）
> 依据：task-133、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1/§1.3/§7、[backup-real](backup-real.md) §5、[sslf-real](sslf-real.md) §5
> 纪律：单写者；只改 backup/ssl 两行（redis 行已是最新，未动）；其它行逐字不变；未 push / 未 amend / 未 `git add .`；未改插件代码、测试、门禁脚本、预设与索引。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| backup 行更新 | ✅ 按 [backup-real](backup-real.md) §5 事实落库 | 真实 SIGKILL / ENOSPC / cgroup 已落地 + 残留合成（超时 + 12 方法×四类映射）；行仍保留（不满足移出条件） |
| ssl 行更新 | ✅ 按 [sslf-real](sslf-real.md) §5 事实落库 | cgroup / timeout 真实注入 + kill / disk 仍构造注入；行仍保留 |
| redis 行 | 未动（已是最新） | 第 32 行仍为「五类真实 + 19 方法级合成」，与本轮任务卡核对一致 |
| 数据校验 | ✅ 20 数据行 / id 唯一 / 四段格式 / 其它行逐字不变 | §2（脚本一次性执行，未落盘） |
| presets-check | ✅ **8 pass, 20 warn, 0 fail**，exit 0 | §3；两行理由均在 WARN 中回显 |
| 提交 | `bfbfc52`（`bfbfc52bafbb02ef840f46846377e3f709051f6e`） | 仅 `scripts/fault-synthetic-pending.txt`，2 insertions / 2 deletions |

**一句话结论**：backup / ssl 两行从「四类全合成」旧理由更新为「哪些类已真实、哪些仍合成」的可核对事实，清单结构（20 行、id 唯一、四段）与其它 18 行逐字未变，`presets-check` 8/20/0 且两条新理由原样回显；两仓仍留在清单（backup 超时与 12 方法矩阵、ssl kill/disk 仍合成，未满足 ADR-0072 §7 的移出条件）。

## 1. 两行 before / after（逐字）

### 1.1 backup（第 21 行）

before：

```text
backup|2026-12-01|v1.1|四类共用 backupop.NewFaultError(kind)，只验证 classify() 映射，无真实 SIGKILL/ENOSPC/cgroup 写入
```

after：

```text
backup|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明超时真实性
```

事实来源（[backup-real](backup-real.md)）：kill/disk/cgroup 三类真实用例落在生产执行路径（`dumpDatabase` / `realFS.Create`），默认 `go test` skip 并打印 `KORE_REAL_FAULT=""`，`KORE_REAL_FAULT=1` 真跑 exit 0；超时仍为 `faultExecutor.kind=FaultTimeout` 合成。与任务卡建议原文的差异按报告修正：补「均由」与「只证明 classify() 映射、不证明超时真实性」——两处均为报告原文中的事实表述，不改变四段格式与 id。

### 1.2 ssl（第 37 行）

before：

```text
ssl|2026-12-01|v1.1|四类通过 certs.FaultKind 构造注入（KORE_FAULT 同源）；仅 timeout_test.go 真实 TLS 握手超时为旁证
```

after：

```text
ssl|2026-12-01|v1.1|kill/disk 仍为 certs.FaultKind 构造注入；cgroup 已真实注入（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内跑真实 SelfSign，内核 OOM killer SIGKILL 内存子进程，memory.events oom_kill=1，scope 无残留）；timeout 已真实注入（真实 TLS 握手超时 + 真实慢上游 10s 生产预算），两类均由 KORE_REAL_FAULT=1 门控
```

事实来源（[sslf-real](sslf-real.md)）：cgroup 真实内核 OOM（`memory.events oom_kill=1`、scope `LoadState=not-found` 无残留）、timeout 真实（200ms 握手超时 + 慢上游 10.009s 生产预算）；kill / disk 仍走 `certs.FaultKind`。与任务卡建议原文的差异按报告修正：补「内存子进程」「`memory.events`」「两类均由」——把被 SIGKILL 的对象与门控范围写实，不改变四段格式与 id。

## 2. 结构校验（数据 20 行 / id 唯一 / 四段格式 / 其它行不变）

一次性校验（同一 shell 内执行，不落盘、不留脚本）：

```bash
python3 - <<'PY'
import re, subprocess
p='scripts/fault-synthetic-pending.txt'
lines=open(p,encoding='utf-8').read().splitlines()
data=[(i+1,l) for i,l in enumerate(lines) if l.strip() and not l.lstrip().startswith('#')]
# 四段 + 日期 + 期限 + 理由不含 | / #
...
PY
```

输出：

```text
total_lines= 39 data_lines= 20
ids_unique= True dup= []
bad= []
id_list= app-deploy,backup,container,cron,db-mysql,db-postgres,discover,file,firewall,logs,monitor,process,redis,runtime-node,runtime-php,runtime-python,ssh-guard,ssl,terminal,waf
head_lines= 39 now_lines= 39 changed_line_numbers= [21, 37]
only_21_37_changed= True
non_target_identical= True
```

逐项：

| 校验项 | 结果 |
| --- | --- |
| 数据行数 | 20（注释/空行 19 行，合计 39 行，与 HEAD 一致） |
| id 唯一 | ✅ 20 个 id 无重复 |
| 四段格式 | ✅ 无 `字段数≠4` / 空段 / 日期非 `YYYY-MM-DD` / 期限非 `v1.1` / 理由含 `|` 或 `#` |
| 其它行逐字不变 | ✅ 与 `HEAD` 逐行对比，仅第 21、37 行变化，其余 37 行 byte 相同 |
| 提交内容 | `git show --numstat` = 2 insertions / 2 deletions，仅 `scripts/fault-synthetic-pending.txt` |

## 3. presets-check 复核（8 pass / 20 warn / 0 fail，两行理由回显）

命令与退出码：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
# EXIT=0
```

关键输出（原文）：

```text
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.9s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.6s（单仓上限 120s；静态已不满足的仓不跑）
presets-check: 8 pass, 20 warn, 0 fail
```

两行理由回显（WARN 行原文，理由段与本轮写入逐字一致）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: backup: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明超时真实性）: helper_test.go:18 FaultKind；helper_test.go:22 NewFaultError；helper_test.go:26 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: ssl: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk 仍为 certs.FaultKind 构造注入；cgroup 已真实注入（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内跑真实 SelfSign，内核 OOM killer SIGKILL 内存子进程，memory.events oom_kill=1，scope 无残留）；timeout 已真实注入（真实 TLS 握手超时 + 真实慢上游 10s 生产预算），两类均由 KORE_REAL_FAULT=1 门控）: cgroup_test.go:13 certs.FaultC；disk_test.go:13 certs.FaultD；disk_test.go:24 certs.FaultD（fault-synthetic-pending.txt）
```

基线说明（诚实记录，非本轮改动引起）：开工基线（约 09:29）曾出现 `6 pass, 20 warn, 2 fail`，两条 FAIL 为 `db-only.json` / `full.json` 的 `redis 0.6.2` 区间不被索引实际版本 `0.6.1` 满足；同一时刻 `../kore-plugins` 有在途未提交发布（`index/plugins.json`、`index/plugins.json.sig`、`index/versions.lock.json`、`market/plugins.js`、`presets/db-only.json`、`presets/full.json` 均为 `M`，mtime `2026-12-01 09:29:27`）。索引更新落盘后复核即为 8/20/0。本轮两行改动只影响 WARN 理由文本，不触碰预设、索引、版本与插件代码；8/20/0 的达成不归因于本轮改动。

## 4. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore` | `bfbfc52`（`bfbfc52bafbb02ef840f46846377e3f709051f6e`）`[agent:fault-pending-r16b] chore(scripts): 更新 backup/ssl 两行合成债登记（转真事实）` | 仅 `scripts/fault-synthetic-pending.txt`；2 insertions / 2 deletions；父提交 `1bf2cc0` |
| 2 | `kore` | 本报告单独提交（sha 由 `git log -1 --format=%H -- .agents/verify/fault-pending-r16b.md` 回读） | 仅 `.agents/verify/fault-pending-r16b.md`；因报告需引用第 1 笔 sha，沿用本仓既定惯例（同 task-128 `954c14c` + `db1ce04` 形态） |

- 边界：提交后 `git status --short -- scripts/fault-synthetic-pending.txt` 为空；`git show --stat bfbfc52` 只含该文件。
- 未 push、未 amend、未 `git add .`；未改 redis 行（第 32 行逐字不变）。

## 5. 残余与诚实边界

1. **两仓仍留在清单**：backup 的超时用例与 12 方法×四类 `NewFaultError(kind)` 矩阵仍为合成；ssl 的 kill / disk 仍为 `certs.FaultKind` 构造注入。按 ADR-0072 §7 条件 1，未满足「逐仓删除」条件，本章只更新理由、不删行。
2. **理由文本较长**：清单解析按 `#` 与 `|` 分段，本轮两行均不含这两个字符（§2 已校验）；WARN 回显因此完整。
3. **基线 2 FAIL 属在途发布竞态**：证据见 §3；若后续复核再遇 redis 版本不一致，应先核对 `../kore-plugins` 的在途发布状态，不把该 FAIL 记到本卡。
4. **检测面不变**：`presets-check` 的合成检测仍是关键词辅助面；两行命中的 `FaultKind` / `NewFaultError` / `certs.Fault*` 证据未减少，故 WARN 数保持 20，未发生「陈旧条目」误报。
5. **未改**：插件代码、`tests/fault/` 任何文件、门禁脚本、ADR、预设、索引、市场页；本轮未触碰 `kore-plugins` 工作树。
