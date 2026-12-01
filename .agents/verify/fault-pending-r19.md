# task-148 验收报告：firewall / monitor 两行合成债登记更新（r19）

> 状态: 已提交（数据提交 `eb67f11`）· 日期: 2026-12-01 · 执行: `[agent:fault-pending-r19]`
> 写域: `scripts/fault-synthetic-pending.txt`（仅 2 行）+ 本报告
> 依据: task-148、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/e / §1.3 / §7、`.agents/verify/firewall-real.md` §5、`.agents/verify/monitor-real.md` §4、`scripts/presets-check.sh` 的 `FAULT_SYNTHETIC_RE` 与 `load_fault_synthetic_pending`
> 纪律: 单写者；只改 firewall / monitor 两行；其它 18 行逐字不变；不 push / 不 amend / 不 `git add .`

## 0. 结论

- **两行理由已按报告事实更新**：firewall 写「kill/disk/EPERM 三类真实已注入 + timeout/cgroup 与四方法级矩阵残留」；monitor 写「kill/disk/cgroup 三类真实已注入 + 超时与 2 方法×四类矩阵残留」。四段格式（`id|日期|v1.1|理由`）不变，理由内无 `|`。
- **数据校验全绿**：20 行数据、20 个唯一 id、四段格式 0 异常；除这两行外其余 18 行逐字一致（行号与内容都不变）。
- **presets-check 前后同为 8 pass / 20 warn / 0 fail**（exit 0），且两行新理由在 WARN 回显中原样出现（§3）。
- **未删登记行**：两仓合成命中仍在（firewall `helper_test.go` 3 处、monitor `helper_test.go` 3 处），按 ADR-0072 §7 只有「真实注入补齐且合成用例可移除」才删行；本卡只更新债务理由，不动期限与登记日期。
- 提交：`eb67f1197c2c9d97cf2838550d593ca9c4c086de`（`eb67f11`，`[agent:fault-pending-r19] chore(scripts): ...`），1 file / +2 −2，未 push。

## 1. 两行 before / after

### 1.1 firewall（第 28 行）

事实来源：`.agents/verify/firewall-real.md` §1「真伪矩阵」/ §2「门控与 skip 原文」/ §5「建议 pending 行」。

before：

```text
firewall|2026-12-01|v1.1|四类共用 fwop.NewFaultError(kind)，无真实物理故障
```

after：

```text
firewall|2026-12-01|v1.1|kill/disk 已真实注入（生产 execRunner 启动 ufw 替身被外部真实 SIGKILL、64 KiB tmpfs 打满后生产 iplist 持久化写触发内核 ENOSPC），EPERM 已真实注入（非特权真实 iptables 内核拒绝 + 只读执行文件 EACCES，均 E_NEED_ROOT），三类均由 KORE_REAL_FAULT=1 门控；timeout/cgroup 仍为 fwop.NewFaultError(kind)，四方法级协议码矩阵仍合成
```

与任务卡建议原文的出入（按报告修正）：

- 建议原文（= 报告 §5 建议行）与报告事实逐项一致，本次**未改写**；逐字比对无差异。
- 复核锚点：报告 §1 的 kill（真实子进程 SIGKILL → `E_UPSTREAM signal: killed`）、disk（64 KiB tmpfs ENOSPC → `firewall.bruteSet`/`iplistStore.saveLocked` → `E_INTERNAL`）、EPERM（非特权 `iptables -S` 内核拒绝 + 0644 替身 `fork/exec permission denied` → 均 `E_NEED_ROOT` + `detail.hint`）与 §2 门控（`KORE_REAL_FAULT=1` 才真跑）全部对得上；仓库现场 `grep '^func TestReal' tests/fault/` 计 **5** 条真实用例、`methods` 表 **4** 个方法（`firewall.rules` / `allowPort` / `denyPort` / `deleteRule`），与「四方法级协议码矩阵」表述一致。

### 1.2 monitor（第 30 行）

事实来源：`.agents/verify/monitor-real.md` §1「真伪对照」/ §2「门控与默认 skip」/ §4「建议 pending 行」。

before：

```text
monitor|2026-12-01|v1.1|四类共用 monitor.NewFaultError(kind)，无真实物理故障
```

after：

```text
monitor|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

与任务卡建议原文的出入（按报告修正）：

- 建议原文（= 报告 §4 建议行）与报告事实逐项一致，本次**未改写**；逐字比对无差异。
- 复核锚点：报告 §1 的 kill（真实 `sh` 替身外部 `kill -9`、`monitor.processes` 无幽灵行）、disk（64 KiB tmpfs ENOSPC 打 `history.json` 落盘 → warning）、cgroup（`systemd-run --user --scope MemoryMax=32M + MemorySwapMax=0 + OOMPolicy=continue` 真实内核 OOM、`memory.events oom_kill=1`）与 §2 门控全部对得上；仓库现场 `grep '^func TestReal' tests/fault/` 计 **3** 条真实用例、`methods` 表 **2** 个方法（`monitor.system` / `monitor.processes`），与「2 方法×四类」表述一致。
- 合成命中未变：monitor `helper_test.go:27/32/36`（3 处，报告截断上限），所以该行必须保留、只能改理由。

## 2. 校验：20 行 / id 唯一 / 四段 / 其它 18 行逐字不变

命令（exit 0；快照取 `git show HEAD:scripts/fault-synthetic-pending.txt`，改动后取工作区）：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
git show HEAD:scripts/fault-synthetic-pending.txt > /tmp/fsp-before-r19.txt
python3 - <<'PY'
before = open('/tmp/fsp-before-r19.txt', encoding='utf-8').read().splitlines()
after = open('scripts/fault-synthetic-pending.txt', encoding='utf-8').read().splitlines()

def rows(lines):
    out = []
    for n, line in enumerate(lines, 1):
        s = line.strip()
        if s and not s.startswith('#'):
            out.append((n, s))
    return out

b, a = rows(before), rows(after)
bd = dict((s.split('|')[0], s) for _, s in b)
ad = dict((s.split('|')[0], s) for _, s in a)
print('rows:', len(a), 'unique:', len(ad))
print('diff_file_lines:', [i+1 for i in range(len(after)) if before[i] != after[i]])
print('changed_ids:', [k for k in ad if ad[k] != bd.get(k)])
print('other18_identical:', all(ad[k] == bd[k] for k in ad if k not in ('firewall', 'monitor')),
      '| compared:', len([k for k in ad if k not in ('firewall','monitor')]))
print('fields4_all:', all(len(s.split('|')) == 4 for _, s in a))
print('line_numbers_unchanged:', [a[i][0] for i in range(len(a))] == [b[i][0] for i in range(len(b))])
PY
```

输出原文：

```text
rows: 20 unique: 20
diff_file_lines: [28, 30]
changed_ids: ['firewall', 'monitor']
other18_identical: True | compared: 18
fields4_all: True
line_numbers_unchanged: True
```

文件级：改动前 39 行、改动后 39 行；`sha256` `842fc6756395eb138ab1c397c8445eaa25b1ed2a8f034bce4fca423235168390` → `8834d57e1e8fde238b702ede976f3f0717b33091c2fcd3d47976d37e60e4658f`。

对照项：

| 校验项 | 结果 | 证据 |
| --- | --- | --- |
| 数据行数 = 20 | ✅ | `rows: 20`（39 行文件中 19 行注释 + 20 行数据） |
| id 唯一 | ✅ | `unique: 20`（20 行 20 个 id） |
| 四段格式（`id\|日期\|v1.1\|理由`） | ✅ | `fields4_all: True`；与 `load_fault_synthetic_pending` 同口径（4 段全非空 / 日期 `YYYY-MM-DD` / 期限 `v1.1`） |
| 理由内不含 `\|` | ✅ | 逐行 `split('|', 3)` 后第 4 段无 `|`；门禁解析未报 `字段数≠4` |
| 仅两行变化 | ✅ | `diff_file_lines: [28, 30]`；`changed_ids: ['firewall','monitor']` |
| 其它 18 行逐字不变 | ✅ | `other18_identical: True`（比对 18 行，含行号一致） |
| 行数不增删 | ✅ | 39 → 39；`line_numbers_unchanged: True` |

补充：`git diff --stat` 为 `1 file changed, 2 insertions(+), 2 deletions(-)`；diff 内 `-` 行恰为两条 before 原文，`+` 行恰为两条 after 原文，上下文行未动。提交 `eb67f11` 只含该文件（`git show --name-only` 仅 `scripts/fault-synthetic-pending.txt`）。

## 3. presets-check（更新后实跑）

命令（exit 0）：

```bash
mkdir -p /tmp/gotmp-fpr19 /tmp/gocache-fpr19
cd /home/pt/Work/GolandProjects/kore-pl/kore
GOCACHE=/tmp/gocache-fpr19 GOTMPDIR=/tmp/gotmp-fpr19 bash scripts/presets-check.sh
```

汇总行原文：

```text
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.5s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.6s（单仓上限 120s；静态已不满足的仓不跑）
presets-check: 8 pass, 20 warn, 0 fail
```

两行理由回显原文（`[WARN] production 判据② 合成故障登记`，理由段为新内容）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: firewall: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk 已真实注入（生产 execRunner 启动 ufw 替身被外部真实 SIGKILL、64 KiB tmpfs 打满后生产 iplist 持久化写触发内核 ENOSPC），EPERM 已真实注入（非特权真实 iptables 内核拒绝 + 只读执行文件 EACCES，均 E_NEED_ROOT），三类均由 KORE_REAL_FAULT=1 门控；timeout/cgroup 仍为 fwop.NewFaultError(kind)，四方法级协议码矩阵仍合成）: helper_test.go:16 FaultKind；helper_test.go:20 NewFaultError；helper_test.go:71 FaultKind（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: monitor: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:27 FaultKind；helper_test.go:32 NewFaultError；helper_test.go:36 NewFaultError（fault-synthetic-pending.txt）
```

基线对照：更新前同命令同为 `8 pass, 20 warn, 0 fail`（`/tmp/presets-before-r19b.log`）；本卡只改理由文本，不改变 WARN/FAIL 计数，符合预期。更新后日志 `[FAIL]` 行数 = **0**。

## 4. 提交

```text
[main eb67f11] [agent:fault-pending-r19] chore(scripts): firewall/monitor 合成债登记理由按真实注入事实更新
 1 file changed, 2 insertions(+), 2 deletions(-)
```

- 数据提交 sha：`eb67f1197c2c9d97cf2838550d593ca9c4c086de`（`eb67f11`）。
- 精确路径一步提交：`git commit -s -m "..." -- scripts/fault-synthetic-pending.txt`（未 `git add`，未 `git add .`）；提交前 `git status --short` 仅该文件为 `M`、`git diff --cached` 为空，未夹带他人改动；DCO `-s` 已签。
- 未 push、未 amend。
- 本报告按 r17 惯例单独提交（同一 `[agent:fault-pending-r19]` 归属），因此报告无法自引用自身 sha；自身 sha 可用 `git log -1 --format=%H -- .agents/verify/fault-pending-r19.md` 回读。

## 5. 诚实边界与残余

1. **只更新登记理由，不补真实注入**：firewall 的 timeout/cgroup（及四方法级协议码矩阵）、monitor 的超时与 2 方法×四类矩阵仍为合成；两行继续保留，期限仍 `v1.1`，符合 ADR-0072 §1.3「清单是带期限债务，不是放行名单」。
2. **登记日期保持 2026-12-01**：该字段是首登日，本次只刷新理由；不因理由修订改动字段口径，避免同一仓出现「两个登记日」歧义。
3. **未重跑 `KORE_REAL_FAULT=1` 真跑**：真实注入证据引用 `firewall-real.md` §3（5 条真实用例 PASS）与 `monitor-real.md` §3（真跑 19 RUN / 0 SKIP / 0 FAIL）；本卡写域不覆盖插件仓，不重复执行真实故障注入。
4. **门禁环境准备的一次失误（如实记录）**：首次基线跑 `presets-check` 时 `/tmp/gotmp-fpr19` 未预先创建，`go test` 报 `go: creating work dir: stat /tmp/gotmp-fpr19: no such file or directory`，导致判据① boundary 实跑 23 条全 FAIL（`8 pass, 20 warn, 23 fail`）；`mkdir -p` 后同命令恢复 `8 pass, 20 warn, 0 fail`。这是本机环境准备问题，不是门禁或数据缺陷；两次日志分别为 `/tmp/presets-before-r19.log`（失败）与 `/tmp/presets-before-r19b.log`（通过）。
5. **未跑 `make check` 全量 21 段**：本卡写域仅清单文件与报告，`presets-check` 已是 G-18 对应门禁；其余段落与本次改动无关。
6. **合成检测是关键词辅助面**：理由更新不改变检测面（两仓命中仍为各 3 处，报告截断上限）；未命中不等于真实注入，人工审计仍是第二道闸（ADR-0072 §6）。
