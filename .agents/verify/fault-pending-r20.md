# task-155 验收报告：ssl / logs / backup 三行合成债登记更新（r20）

> 状态: 已提交（数据提交 `1d959d4`）· 日期: 2026-12-01 · 执行: `[agent:fault-pending-r20]`
> 写域: `scripts/fault-synthetic-pending.txt`（仅 3 行）+ 本报告
> 依据: task-155、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/e / §1.3 / §7、`.agents/verify/ssl-kill-disk.md` §5、`.agents/verify/logs-real.md` §4、`.agents/verify/backup-timeout.md` §6、`scripts/presets-check.sh` 的 `FAULT_SYNTHETIC_RE` 与 `load_fault_synthetic_pending`
> 纪律: 单写者；只改 ssl / logs / backup 三行；其它 17 行逐字不变；不 push / 不 amend / 不 `git add .`

## 0. 结论

- **三行理由已按报告事实更新**：backup 逐字采用报告 §6 建议行；logs 补「替身」边界；ssl 的「残留合成」枚举按仓库现场收紧（详见 §1）。四段格式（`id|日期|v1.1|理由`）不变，理由内无 `|`。
- **数据校验全绿**：20 行数据、20 个唯一 id、四段格式 0 异常；除这三行外其余 17 行逐字一致（行号与内容都不变），文件仍 39 行。
- **presets-check 前后同为 8 pass / 20 warn / 0 fail（exit 0）**，且三行新理由在 WARN 回显中原样出现（§3）。
- **未删登记行**：三仓合成命中仍在（ssl 25 处 / logs 18 处 / backup 13 处，含 helper 与四类矩阵），按 ADR-0072 §7「真实注入补齐且合成用例可移除」未满足，故只更新理由、保留期限 `v1.1`。
- 提交：`1d959d4906a3016049ad4456c30e44f59ccdee20`（`1d959d4`，1 file / +3 −3，`[agent:fault-pending-r20]`），未 push。

## 1. 三行 before / after

> 落库口径：task-155 的「建议行」是三份验收报告 §5/§4/§6 的建议原文（r19 同口径）。逐行与报告事实核对后落库；有出入的两处（logs 替身、ssl 残留枚举）按报告事实收紧，理由见各小节。

### 1.1 backup（第 21 行）

事实来源：`.agents/verify/backup-timeout.md` §1「真伪矩阵」/ §2「生产最小超时预算与 `-overlay` 边界」/ §5「真跑取证」/ §6「建议 pending 行」/ §8「残余」。

before：

```text
backup|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明超时真实性
```

after：

```text
backup|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM）；timeout 真实注入已落地（真实子进程 sleep 5 由生产 exec.CommandContext 以生产最小预算 1s 终止并回收，因生产硬超时 30m 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 TestTimeoutFault 与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明物理真实性
```

与建议原文的出入（按报告修正）：

- 报告 §6 建议行与报告事实逐项一致，本次**逐字采用、未改写**。
- 复核锚点：仓库 `tests/fault/` 现有 5 个 `TestReal*`（`TestRealKill9MysqldumpReadableFailure` / `TestRealENOSPCNoHalfWrite` / `TestRealCgroupOOMMysqldumpReadableFailure` / `TestRealTimeoutMysqldumpMinimalBudget` 父 + `...Child`）；`helper_test.go` 的 `methodsFor` 表 **12 个方法**、`NewFaultError(kind)` 11 处 + `FaultKind` 2 处；`timeout_test.go` 的 `TestTimeoutFault` 仍在。
- 诚实边界按报告 §2：**1s 只在测试构建经 `-overlay` 注入**，生产 `dbDumpTimeout` 仍是 30m 常量、仓库生产代码零改动；不得读成「生产已支持 1s 超时」。

### 1.2 logs（第 29 行）

事实来源：`.agents/verify/logs-real.md` §1「真伪对照」/ §4「建议 pending 行」/ §7「残余与诚实边界」。

before：

```text
logs|2026-12-01|v1.1|四类方法级断言用 logic.Fault* 合成旗标；同文件真实 SIGKILL(sleep)、/dev/full、context 仅旁证，不命中插件
```

after：

```text
logs|2026-12-01|v1.1|kill/disk/cgroup 已真实注入（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC 打导出与自动切割历史、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为 timeout 用例与四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性
```

与建议原文的出入（按报告修正）：

- 采用报告 §4 建议行；**一处收紧**：建议行写「生产 journalctl 子进程被外部真实 SIGKILL」，报告 §1「真实注入的边界」与 §7.3 明确那是 PATH 上的 `journalctl` **替身**（真实 journalctl 无法稳定挂住以注入 SIGKILL），故落库改为「生产 `exec.CommandContext` 拉起的 journalctl 替身子进程」——不把替身写成真实 journalctl。
- 复核锚点：6 个 `TestReal*`（3 条 SIGKILL：tail / search / download；2 条 ENOSPC：导出 / 自动切割历史；1 条 cgroup OOM）；合成命中 `cgroup_test.go:31/39`、`clean_test.go:177/347–362`、`disk_test.go:17/25`、`kill_test.go:18/26`、`timeout_test.go:16/24`，与「四类×方法级 `logic.Fault*` 旗标映射」表述一致。
- 超时仍为合成（报告 §7.1），行不能删，只更新理由。

### 1.3 ssl（第 37 行）

事实来源：`.agents/verify/ssl-kill-disk.md` §1「真伪矩阵」/ §5「建议 pending 行」/ §8「残余与诚实边界」。

before：

```text
ssl|2026-12-01|v1.1|kill/disk 仍为 certs.FaultKind 构造注入；cgroup 已真实注入（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内跑真实 SelfSign，内核 OOM killer SIGKILL 内存子进程，memory.events oom_kill=1，scope 无残留）；timeout 已真实注入（真实 TLS 握手超时 + 真实慢上游 10s 生产预算），两类均由 KORE_REAL_FAULT=1 门控
```

after：

```text
ssl|2026-12-01|v1.1|kill/disk/cgroup/timeout 四类真实注入均已落地（kill：生产 ACMEIssue 拉起的签发命令替身被外部 SIGKILL → E_UPSTREAM signal:killed，既有证书零改动/零落盘；disk：64 KiB tmpfs 真实内核 ENOSPC → 私钥/证书写入失败并回滚，目录零残留；cgroup：systemd 用户 scope MemoryMax=32M 内真实 SelfSign + 内核 OOM SIGKILL；timeout：真实 TLS 握手超时 + 真实慢上游 10s 生产预算），均由 KORE_REAL_FAULT=1 门控；残留合成为 certs.FaultKind 构造注入用例（kill/disk/timeout/cgroup 四类、new_methods_test.go 新方法入口）与 remaining_gaps_test.go 的方法级协议码矩阵，只证明 faultError 映射、不证明物理真实性
```

与建议原文的出入（按报告修正）：

- 采用报告 §5 建议行；**残留枚举按仓库现场收紧**：建议行写「残留合成为 kill/disk/timeout 的 `certs.FaultKind` 构造注入用例」，但现场 `cgroup_test.go:13/24`（`certs.FaultCgroupLimit`）与 `new_methods_test.go`（新方法 × 四类矩阵）仍在命中 `certs.FaultKind`；报告 §8 也确认「`remaining_gaps_test.go` 的方法级矩阵仍是合成」「合成映射用例未删除」。若照抄会让读者误以为 cgroup 合成用例已随真实 cgroup 用例删除。落库改为「四类 `certs.FaultKind` 构造注入用例（kill/disk/timeout/cgroup 四类、`new_methods_test.go` 新方法入口）与 `remaining_gaps_test.go` 的方法级协议码矩阵」。
- 复核锚点：6 个 `TestReal*`（cgroup 2 / disk / kill / timeout 2）；合成命中 25 处（`kill_test.go` / `disk_test.go` / `timeout_test.go` / `cgroup_test.go` / `new_methods_test.go` / `remaining_gaps_test.go` / `helper_test.go`）。
- 四类真实证据引用报告 §1（kill 走生产 ACME 签发通道拉起签发命令替身；disk 走 64 KiB tmpfs 真实内核 ENOSPC + 回滚；cgroup 走 systemd 用户 scope 32M 真实 OOM；timeout 走真实 TLS 握手超时 + 慢上游 10s 生产预算）；本卡不重跑真实注入（写域外）。

## 2. 校验：20 行 / id 唯一 / 四段 / 其它 17 行逐字不变

命令（exit 0；before 固定取数据提交父提交 `0d4533b` 的 `git show 0d4533b:scripts/fault-synthetic-pending.txt`，after 取工作区——用固定 sha 而非 `HEAD^`，避免后续提交让「改动前」变成「改动后」）：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
python3 - <<'PY'
import subprocess
p = 'scripts/fault-synthetic-pending.txt'
before = subprocess.check_output(['git', 'show', '0d4533b:' + p]).decode('utf-8').splitlines()
after = open(p, encoding='utf-8').read().splitlines()

def rows(lines):
    return [(n, s.strip()) for n, s in enumerate(lines, 1)
            if s.strip() and not s.strip().startswith('#')]

b, a = rows(before), rows(after)
bd = {s.split('|')[0]: s for _, s in b}
ad = {s.split('|')[0]: s for _, s in a}
changed = [i + 1 for i in range(len(after)) if before[i] != after[i]]
others = [k for k in ad if k not in ('ssl', 'logs', 'backup')]
print('file_lines_before_after:', len(before), len(after))
print('rows:', len(a), 'unique:', len(ad))
print('diff_file_lines:', changed)
print('changed_ids:', [k for k in ad if ad[k] != bd.get(k)])
print('other17_identical:', all(ad[k] == bd[k] for k in others), '| compared:', len(others))
print('fields4_all:', all(len(s.split('|')) == 4 for _, s in a))
print('date_deadline_ok:', all(s.split('|')[1] == '2026-12-01' and s.split('|')[2] == 'v1.1' for _, s in a))
print('line_numbers_unchanged:', [n for n, _ in a] == [n for n, _ in b])
PY
```

输出原文：

```text
file_lines_before_after: 39 39
rows: 20 unique: 20
diff_file_lines: [21, 29, 37]
changed_ids: ['backup', 'logs', 'ssl']
other17_identical: True | compared: 17
fields4_all: True
date_deadline_ok: True
line_numbers_unchanged: True
```

文件级：改动前 39 行、改动后 39 行；`sha256` `8834d57e1e8fde238b702ede976f3f0717b33091c2fcd3d47976d37e60e4658f` → `16de4ee57e0a3d31d9e322b9029964ec24edcb3d0330722ba5b2a282adb36782`。

对照项：

| 校验项 | 结果 | 证据 |
| --- | --- | --- |
| 数据行数 = 20 | ✅ | `rows: 20`（39 行文件中 19 行注释 + 20 行数据） |
| id 唯一 | ✅ | `unique: 20`（20 行 20 个 id） |
| 四段格式（`id\|日期\|v1.1\|理由`） | ✅ | `fields4_all: True`；与 `load_fault_synthetic_pending` 同口径（4 段全非空 / 日期 `YYYY-MM-DD` / 期限 `v1.1`） |
| 理由内不含 `\|` | ✅ | 逐行 `split('|')` 恰 4 段；门禁解析未报「字段数≠4」 |
| 登记日期 / 期限不变 | ✅ | 三行仍为 `2026-12-01` / `v1.1` |
| 仅三行变化 | ✅ | `diff_file_lines: [21, 29, 37]`；`changed_ids: ['backup','logs','ssl']` |
| 其它 17 行逐字不变 | ✅ | `other17_identical: True`（比对 17 行，含行号一致） |
| 行数不增删 | ✅ | 39 → 39；`line_numbers_unchanged: True` |

补充：`git diff --numstat` 为 `3 3 scripts/fault-synthetic-pending.txt`；diff 内 `-` 行恰为三条 before 原文，`+` 行恰为三条 after 原文，上下文行未动。

## 3. presets-check（更新后实跑）

命令（exit 0）：

```bash
mkdir -p /tmp/gotmp-fpr20 /tmp/gocache-fpr20
cd /home/pt/Work/GolandProjects/kore-pl/kore
GOCACHE=/tmp/gocache-fpr20 GOTMPDIR=/tmp/gotmp-fpr20 bash scripts/presets-check.sh
```

汇总行原文：

```text
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.5s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.8s（单仓上限 120s；静态已不满足的仓不跑）
presets-check: 8 pass, 20 warn, 0 fail
```

三行理由回显原文（`[WARN] production 判据② 合成故障登记`，理由段即新内容）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: ssl: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup/timeout 四类真实注入均已落地（kill：生产 ACMEIssue 拉起的签发命令替身被外部 SIGKILL → E_UPSTREAM signal:killed，既有证书零改动/零落盘；disk：64 KiB tmpfs 真实内核 ENOSPC → 私钥/证书写入失败并回滚，目录零残留；cgroup：systemd 用户 scope MemoryMax=32M 内真实 SelfSign + 内核 OOM SIGKILL；timeout：真实 TLS 握手超时 + 真实慢上游 10s 生产预算），均由 KORE_REAL_FAULT=1 门控；残留合成为 certs.FaultKind 构造注入用例（kill/disk/timeout/cgroup 四类、new_methods_test.go 新方法入口）与 remaining_gaps_test.go 的方法级协议码矩阵，只证明 faultError 映射、不证明物理真实性）: cgroup_test.go:13 certs.FaultC；disk_test.go:13 certs.FaultD；disk_test.go:24 certs.FaultD（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: logs: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 已真实注入（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC 打导出与自动切割历史、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为 timeout 用例与四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性）: cgroup_test.go:31 logic.FaultC；cgroup_test.go:39 logic.FaultC；clean_test.go:177 logic.FaultD（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: backup: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 真实注入已落地（真实子进程 kill -9、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM）；timeout 真实注入已落地（真实子进程 sleep 5 由生产 exec.CommandContext 以生产最小预算 1s 终止并回收，因生产硬超时 30m 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 TestTimeoutFault 与 12 方法×四类 backupop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:18 FaultKind；helper_test.go:22 NewFaultError；helper_test.go:26 NewFaultError（fault-synthetic-pending.txt）
```

基线对照：更新前同命令同为 `8 pass, 20 warn, 0 fail`（`/tmp/presets-before-r20.log`，exit 0）；更新后日志 `/tmp/presets-after-r20.log` 的 `[FAIL]` 行数 = **0**。本卡只改理由文本，不改变 WARN/FAIL 计数，符合预期。

## 4. 提交

```text
[main 1d959d4] [agent:fault-pending-r20] chore(scripts): ssl/logs/backup 合成债登记理由按真实注入事实更新
 1 file changed, 3 insertions(+), 3 deletions(-)
```

- 数据提交 sha：`1d959d4906a3016049ad4456c30e44f59ccdee20`（`1d959d4`）；父提交 `0d4533b`。
- 精确路径一步提交：`git commit -s -m "..." -- scripts/fault-synthetic-pending.txt`（未 `git add`，未 `git add .`）；提交前 `git status --short` 仅该文件为 `M`、`git diff --cached` 为空，未夹带他人改动；DCO `-s` 已签。
- `git show --name-only 1d959d4` 仅 `scripts/fault-synthetic-pending.txt`；提交后该文件 `git status --short` 为空。
- 未 push、未 amend。
- 本报告按 r19 惯例单独提交（同一 `[agent:fault-pending-r20]` 归属）；报告自身 sha 可用 `git log -1 --format=%H -- .agents/verify/fault-pending-r20.md` 回读（报告不能自引用自身 sha）。

## 5. 诚实边界与残余

1. **只更新登记理由，不补真实注入**：三条登记行继续保留，期限仍 `v1.1`；按 ADR-0072 §1.3，清单是带期限债务、不是放行名单。
2. **两处按仓库现场对报告建议行的收紧已记录**：logs 的「journalctl 替身」、ssl 的「残留四类 + new_methods 入口」；两处都只改「表述精度」，不放宽也不删除任何债务。若 lead 要求与报告建议行逐字一致，可回改（回改会让 ssl 表述误示 cgroup 合成用例已删除，不建议）。
3. **未重跑 `KORE_REAL_FAULT=1` 真实注入**：真实证据引用三份验收报告（ssl `b1842cc`、logs `24c7ccc`、backup `83b81e1`）；本卡写域不覆盖插件仓，不重复执行真实故障注入。
4. **登记日期保持 2026-12-01**：该字段是首登日，本次只刷新理由，不改字段口径，避免同一仓出现「两个登记日」歧义。
5. **未跑 `make check` 全量 21 段**：本卡写域仅清单文件与报告，`presets-check` 已是 G-18 对应门禁；其余段落与本次改动无关。
6. **合成检测是关键词辅助面**：理由更新不改变检测面（三仓命中仍分别为 25 / 18 / 13 处，门禁回显只列前 3 条）；未命中不等于真实注入，人工审计仍是第二道闸（ADR-0072 §6）。
7. **单写者与并发纪律**：改前/改后 `git status --short` 该文件仅本 agent 的 `M`，无他人暂存或反相改动；数据提交与报告提交分两次、均精确路径。
