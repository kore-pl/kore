# task-163 验收报告：六行合成债登记理由按真实注入事实更新（r20b）

> 状态: 已提交（数据提交 `c74a858`）· 日期: 2026-12-01 · 执行: `[agent:fault-pending-r20b]`
> 写域: `scripts/fault-synthetic-pending.txt`（仅 6 行）+ 本报告
> 依据: task-163、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/e / §1.3 / §7、六份验收报告（[logs-timeout](./logs-timeout.md) / [fw-cgroup](./fw-cgroup.md) / [mon-timeout](./mon-timeout.md) / [appd-timeout](./appd-timeout.md) / [cnt-tcg](./cnt-tcg.md) / [cron-real](./cron-real.md)）、`scripts/presets-check.sh` 的 `FAULT_SYNTHETIC_RE` 与 `load_fault_synthetic_pending`
> 纪律: 单写者；只改六行；其它 14 行逐字不变；不 push / 不 amend / 不 `git add .`

## 0. 结论

- **六行理由已按报告事实更新**：app-deploy / container / cron / firewall / logs / monitor，建议行分别取自六份验收报告的建议原文，逐行与报告事实核对后落库，未发现建议行与报告事实的出入，全部逐字采用；container 行经 lead 确认按 cnt-tcg 报告 §5 建议行落库（比任务卡原文多 timeout / cgroup 两条精确口径）。四段格式（`id|日期|v1.1|理由`）不变，理由内无 `|`。
- **数据校验全绿**：20 行数据、20 个唯一 id、四段格式 0 异常；除六行外其余 14 行逐字一致（行号与内容都不变），文件仍 39 行（19 注释 + 20 数据）。
- **presets-check 前后同为 8 pass / 20 warn / 0 fail（exit 0）**，且六行新理由在 WARN 回显中原样出现（§3）。
- **未删登记行**：六仓合成命中仍在（app-deploy 3 方法×四类 `apop.NewFaultError(kind)` 矩阵 / container 四类方法级矩阵 + disk 未落地 / cron 四类 `Store.InjectFault` 方法级矩阵 / firewall 四方法级 `assertFault`/`NewFaultError` 矩阵 / logs 四类×方法级 `logic.Fault*` 旗标映射 / monitor 2 方法×四类 `monitor.NewFaultError(kind)` 矩阵），按 ADR-0072 §7 条件 1「合成用例可移除」未满足，故只更新理由、保留期限 `v1.1`。
- 提交：`c74a8584390349575f84c588e917e2cccdda3b89`（`c74a858`，1 file / +6 −6，`[agent:fault-pending-r20b]`），未 push。

## 1. 六行 before / after

> 落库口径：六行建议行分别取自六份验收报告的建议原文（logs-timeout §4 / fw-cgroup §5 / mon-timeout §4 / appd-timeout §6 / cnt-tcg §5 / cron-real §5）。逐行与报告事实核对后落库；六行均逐字采用建议原文（见 §5 边界 2 的 container 口径说明）。行号固定取数据提交父提交 `267807d` 的文件（改动前工作区与 HEAD 一致，`git status` 该文件无改动）。

### 1.1 app-deploy（第 20 行）

事实来源：`.agents/verify/appd-timeout.md`（task-160）§1 真伪矩阵 / §2 `-overlay` 边界 / §5 真跑证据 / §6 建议 pending 行。插件仓提交 `f9ee28b`。

before：

```text
app-deploy|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

after：

```text
app-deploy|2026-12-01|v1.1|kill/disk/cgroup/timeout 四类真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实 docker run 替身 exec sleep 5 由生产 exec.CommandContext 以生产最小预算 1s（=协议 MinTimeoutMS）终止并由生产 Wait 回收，docker ps 快照先成功、预算耗尽落在部署命令 docker run 上；DefaultTimeout 300s 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

要点：超时转真（真实 docker run 替身 `exec sleep 5` + 生产 `exec.CommandContext` 最小预算 1s = 协议 `MinTimeoutMS`）；诚实边界按报告 §2 写入行内（`DefaultTimeout 300s` 为常量、1s 仅测试构建 `-overlay` 注入、生产代码零改动）；残留枚举去掉「超时用例」（已转真）、保留 3 方法×四类矩阵。

### 1.2 container（第 22 行）

事实来源：`.agents/verify/cnt-tcg.md`（task-161）§1 真伪判定 / §3 真跑证据 / §5 建议 pending 行。插件仓提交 `f395d2e`。lead 已确认按该报告 §5 建议行落库。

before：

```text
container|2026-12-01|v1.1|真实注入已补：daemon 不可达（错误 DOCKER_HOST：tcp 不可达/陈旧 unix socket → E_UNSUPPORTED+docker_missing；缺失 socket 因 docker 29 新文案落 E_UPSTREAM，待生产 classify 补关键词）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed），均由 KORE_REAL_FAULT=1 门控；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵，timeout/disk/cgroup 真实注入未落地（ENOSPC 无插件自有落盘面，cgroup 未建真实 scope）
```

after：

```text
container|2026-12-01|v1.1|真实注入已补：daemon 不可达（错误 DOCKER_HOST tcp 不可达/陈旧/缺失 unix socket → E_UNSUPPORTED+docker_missing）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed）、真实 docker CLI 超时（替身 exec sleep 30 + 生产 Options.Timeout=1s 生产预算，生产 context 到点 SIGKILL 并回收子进程 → E_UPSTREAM「docker 命令超时（1s），已终止」，调用耗时与 /proc 双重回收取证）、真实 cgroup OOM（systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 真实内核 memcg OOM SIGKILL → E_UPSTREAM 保留 stderr 原文，journal OOM killer 归因行 + scope LoadState=not-found 零残留，均由 KORE_REAL_FAULT=1 门控）；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵与 disk 真实注入未落地（ENOSPC 无插件自有落盘面）
```

要点：timeout 与 cgroup 两类转真（真慢替身 + 生产 `Options.Timeout=1s` 预算到点 SIGKILL 回收；systemd 用户 scope 真实内核 memcg OOM SIGKILL + journal 归因行 + scope 零残留）；残留里 disk 真实注入未落地（ENOSPC 无插件自有落盘面）如实保留；四类方法级 `containerop.NewFaultError(kind)` 矩阵仍为合成残留。

### 1.3 cron（第 23 行）

事实来源：`.agents/verify/cron-real.md`（task-162）§2 用例真伪表 / §5 建议 pending 行。插件仓提交 `9c8d81c`。

before：

```text
cron|2026-12-01|v1.1|四类共用 Store.InjectFault(croncore.Fault*) 测试钩子，无真实 SIGKILL/ENOSPC/cgroup 写入
```

after：

```text
cron|2026-12-01|v1.1|kill/ENOSPC/cgroup/timeout 真实注入均已落地（真实子进程 kill -9 经 /bin/sh 上报 137 双路径、64 KiB tmpfs 真实内核 ENOSPC 打备份与 runlog 双落盘面、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢命令经调用方 context 预算与 -overlay 1s 生产 taskRunTimeout 终止并回收，均由 KORE_REAL_FAULT=1 门控）；残留合成为四类 Store.InjectFault 方法级矩阵，只证明 preflight 错误映射、不证明物理真实性
```

要点：原行「无真实 SIGKILL/ENOSPC/cgroup 写入」不再成立，四类真实注入全部落地（kill 137 双路径 / ENOSPC 双落盘面 / 真实内核 OOM / 双路径真超时，手动路径=调用方 context 预算、定时路径=`-overlay` 1s 生产 `taskRunTimeout`）；残留收窄为四类 `Store.InjectFault` 方法级矩阵。

### 1.4 firewall（第 28 行）

事实来源：`.agents/verify/fw-cgroup.md`（task-158）§1 真伪矩阵 / §3 真跑取证 / §5 建议 pending 行。插件仓提交 `4753935`。

before：

```text
firewall|2026-12-01|v1.1|kill/disk 已真实注入（生产 execRunner 启动 ufw 替身被外部真实 SIGKILL、64 KiB tmpfs 打满后生产 iplist 持久化写触发内核 ENOSPC），EPERM 已真实注入（非特权真实 iptables 内核拒绝 + 只读执行文件 EACCES，均 E_NEED_ROOT），三类均由 KORE_REAL_FAULT=1 门控；timeout/cgroup 仍为 fwop.NewFaultError(kind)，四方法级协议码矩阵仍合成
```

after：

```text
firewall|2026-12-01|v1.1|四类真实注入已齐（kill=外部真实 SIGKILL 杀生产 execRunner 启动的 ufw 替身；disk=64 KiB tmpfs 打满后生产 iplist 持久化写内核 ENOSPC；timeout=真慢子进程 exec sleep 30 被生产 commandTimeout=10s context SIGKILL；cgroup=systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 内 64 MiB 工作负载被内核 OOM killer SIGKILL、systemd-run 退出 137、scope 无残留），EPERM 亦真实（非特权 iptables + 只读 EACCES），全部由 KORE_REAL_FAULT=1 门控；仅四方法级合成矩阵（assertFault/NewFaultError 协议码映射回归面）仍保留
```

要点：timeout 与 cgroup 转真（真慢子进程 `exec sleep 30` 被生产 `commandTimeout=10s` context SIGKILL；真实 systemd scope 内 64 MiB 工作负载被内核 OOM killer SIGKILL、systemd-run 退出 137、scope 无残留）；行内措辞改用报告 §5 的 kill=/disk=/timeout=/cgroup= 枚举式；EPERM 事实保留；残留收窄为四方法级合成矩阵。

### 1.5 logs（第 29 行）

事实来源：`.agents/verify/logs-timeout.md`（task-157）§1 真伪对照 / §3 真跑证据 / §4 建议 pending 行。插件仓提交 `18c3484`。

before：

```text
logs|2026-12-01|v1.1|kill/disk/cgroup 已真实注入（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC 打导出与自动切割历史、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为 timeout 用例与四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性
```

after：

```text
logs|2026-12-01|v1.1|kill/timeout/disk/cgroup 四类真实注入均已落地（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、慢上游替身由生产预算 search 15s 与 tail/download 10s 真实到期 SIGKILL 并回收、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性
```

要点：超时转真（慢上游替身由生产预算 `journalSearchTimeout=15s` / `journalTailTimeout=10s` 真实到期 SIGKILL 并回收，覆盖 search / tail / download 三条生产路径）；残留枚举去掉「timeout 用例」（`TestFaultTimeout` 属四类×方法级 `logic.Fault*` 旗标映射的一部分）。

### 1.6 monitor（第 30 行）

事实来源：`.agents/verify/mon-timeout.md`（task-159）§1 真伪对照 / §3 真跑证据 / §4 建议 pending 行。插件仓提交 `3f4cd41`。

before：

```text
monitor|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

after：

```text
monitor|2026-12-01|v1.1|kill/disk/cgroup/timeout 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢数据源 FIFO 替身 /proc/stat + 真实 sh 慢写端子进程（首份 400ms）把生产最小请求预算（timeout_ms 语义）真实耗尽后由生产采样窗口入口拒绝（errCallTimeout → E_UPSTREAM，system/processes 双路径），KORE_STATE_DIR 隔离状态目录证明超时零落盘与 .history-*.tmp 残留 0，慢上游进程组 Wait 回收 ESRCH，均由 KORE_REAL_FAULT=1 门控）；残留合成为 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

要点：超时转真（真实 FIFO 替身 `/proc/stat` + 真实 sh 慢写端把生产最小请求预算真实耗尽，生产采样窗口入口拒绝 → `E_UPSTREAM`，system/processes 双路径；`KORE_STATE_DIR` 隔离状态目录证明零落盘）；残留枚举去掉「超时用例」、保留 2 方法×四类矩阵。

## 2. 校验：20 行 / id 唯一 / 四段 / 其它 14 行逐字不变

命令（exit 0；before 固定取数据提交父提交 `267807d` 的 `git show 267807d:scripts/fault-synthetic-pending.txt`，after 取工作区——用固定 sha 而非 `HEAD^`，避免后续提交让「改动前」变成「改动后」）：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
python3 - <<'PY'
import subprocess
p = 'scripts/fault-synthetic-pending.txt'
before = subprocess.check_output(['git','show','267807d:' + p]).decode('utf-8').splitlines()
after = open(p, encoding='utf-8').read().splitlines()

def rows(lines):
    return [(n, s.strip()) for n, s in enumerate(lines, 1)
            if s.strip() and not s.strip().startswith('#')]

b, a = rows(before), rows(after)
bd = {s.split('|')[0]: s for _, s in b}
ad = {s.split('|')[0]: s for _, s in a}
changed = [i + 1 for i in range(len(after)) if before[i] != after[i]]
targets = ('app-deploy','container','cron','firewall','logs','monitor')
others = [k for k in ad if k not in targets]
print('file_lines_before_after:', len(before), len(after))
print('rows:', len(a), 'unique:', len(ad))
print('diff_file_lines:', changed)
print('changed_ids:', [k for k in ad if ad[k] != bd.get(k)])
print('other14_identical:', all(ad[k] == bd[k] for k in others), '| compared:', len(others))
print('fields4_all:', all(len(s.split('|')) == 4 for _, s in a))
print('date_deadline_ok:', all(s.split('|')[1] == '2026-12-01' and s.split('|')[2] == 'v1.1' for _, s in a))
print('line_numbers_unchanged:', [n for n, _ in a] == [n for n, _ in b])
print('six_line_numbers:', {k: [n for n, s in a if s.split('|')[0] == k][0] for k in targets})
PY
```

输出原文：

```text
file_lines_before_after: 39 39
rows: 20 unique: 20
diff_file_lines: [20, 22, 23, 28, 29, 30]
changed_ids: ['app-deploy', 'container', 'cron', 'firewall', 'logs', 'monitor']
other14_identical: True | compared: 14
fields4_all: True
date_deadline_ok: True
line_numbers_unchanged: True
six_line_numbers: {'app-deploy': 20, 'container': 22, 'cron': 23, 'firewall': 28, 'logs': 29, 'monitor': 30}
```

文件级：改动前 39 行、改动后 39 行；`sha256` `16de4ee57e0a3d31d9e322b9029964ec24edcb3d0330722ba5b2a282adb36782` → `6abba4f1652991b416e88b9b53f7339b79b11db031a86f8bb530d1350fd05ea7`（before sha 即 r20 数据提交后的收尾 sha，链路连续）。

对照项：

| 校验项 | 结果 | 证据 |
| --- | --- | --- |
| 数据行数 = 20 | ✅ | `rows: 20`（39 行文件中 19 行注释 + 20 行数据） |
| id 唯一 | ✅ | `unique: 20`（20 行 20 个 id） |
| 四段格式（`id\|日期\|v1.1\|理由`） | ✅ | `fields4_all: True`；与 `load_fault_synthetic_pending` 同口径（4 段全非空 / 日期 `YYYY-MM-DD` / 期限 `v1.1`） |
| 理由内不含 `\|` | ✅ | 逐行 `split('\|')` 恰 4 段；门禁解析未报「字段数≠4」 |
| 登记日期 / 期限不变 | ✅ | 六行仍为 `2026-12-01` / `v1.1` |
| 仅六行变化 | ✅ | `diff_file_lines: [20, 22, 23, 28, 29, 30]`；`changed_ids` 恰为六目标 |
| 其它 14 行逐字不变 | ✅ | `other14_identical: True`（比对 14 行，含行号一致） |
| 行数不增删 | ✅ | 39 → 39；`line_numbers_unchanged: True` |

补充：`git diff --numstat` 为 `6 6 scripts/fault-synthetic-pending.txt`；数据提交 `git show --stat` 为 `6 insertions(+), 6 deletions(-)`，diff 内 `-` 行恰为六条 before 原文、`+` 行恰为六条 after 原文，上下文行未动。

## 3. presets-check（更新前后实跑）

命令（两次均 exit 0）：

```bash
mkdir -p /tmp/gotmp-fpr20b /tmp/gocache-fpr20b
cd /home/pt/Work/GolandProjects/kore-pl/kore
GOCACHE=/tmp/gocache-fpr20b GOTMPDIR=/tmp/gotmp-fpr20b bash scripts/presets-check.sh   # 改动前 → /tmp/presets-before-r20b.log
# …六行替换、校验…
GOCACHE=/tmp/gocache-fpr20b GOTMPDIR=/tmp/gotmp-fpr20b bash scripts/presets-check.sh   # 改动后 → /tmp/presets-after-r20b.log
```

汇总行原文（改动后）：

```text
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.8s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.3s（单仓上限 120s；静态已不满足的仓不跑）
presets-check: 8 pass, 20 warn, 0 fail
```

基线对照：改动前同命令同为 `presets-check: 8 pass, 20 warn, 0 fail`（exit 0）；改动后 `[FAIL]` 行数 = **0**、`[WARN]` 行数 = **20**。本卡只改理由文本，不改变 WARN/FAIL 计数，符合预期。

六行理由回显原文（`[WARN] production 判据② 合成故障登记`，理由段即新内容，六行全部命中）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: app-deploy: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup/timeout 四类真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实 docker run 替身 exec sleep 5 由生产 exec.CommandContext 以生产最小预算 1s（=协议 MinTimeoutMS）终止并由生产 Wait 回收，docker ps 快照先成功、预算耗尽落在部署命令 docker run 上；DefaultTimeout 300s 为常量，1s 仅在测试构建以 -overlay 注入、仓库生产代码零改动）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:17 FaultKind；helper_test.go:21 NewFaultError；helper_test.go:25 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: container: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：真实注入已补：daemon 不可达（错误 DOCKER_HOST tcp 不可达/陈旧/缺失 unix socket → E_UNSUPPORTED+docker_missing）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed）、真实 docker CLI 超时（替身 exec sleep 30 + 生产 Options.Timeout=1s 生产预算，生产 context 到点 SIGKILL 并回收子进程 → E_UPSTREAM「docker 命令超时（1s），已终止」，调用耗时与 /proc 双重回收取证）、真实 cgroup OOM（systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 真实内核 memcg OOM SIGKILL → E_UPSTREAM 保留 stderr 原文，journal OOM killer 归因行 + scope LoadState=not-found 零残留，均由 KORE_REAL_FAULT=1 门控）；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵与 disk 真实注入未落地（ENOSPC 无插件自有落盘面））: helper_test.go:20 FaultKind；helper_test.go:24 NewFaultError；helper_test.go:28 NewFaultError（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: cron: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/ENOSPC/cgroup/timeout 真实注入均已落地（真实子进程 kill -9 经 /bin/sh 上报 137 双路径、64 KiB tmpfs 真实内核 ENOSPC 打备份与 runlog 双落盘面、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢命令经调用方 context 预算与 -overlay 1s 生产 taskRunTimeout 终止并回收，均由 KORE_REAL_FAULT=1 门控）；残留合成为四类 Store.InjectFault 方法级矩阵，只证明 preflight 错误映射、不证明物理真实性）: cgroup_test.go:17 InjectFault；cgroup_test.go:24 InjectFault；cgroup_test.go:33 InjectFault（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: firewall: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：四类真实注入已齐（kill=外部真实 SIGKILL 杀生产 execRunner 启动的 ufw 替身；disk=64 KiB tmpfs 打满后生产 iplist 持久化写内核 ENOSPC；timeout=真慢子进程 exec sleep 30 被生产 commandTimeout=10s context SIGKILL；cgroup=systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue 内 64 MiB 工作负载被内核 OOM killer SIGKILL、systemd-run 退出 137、scope 无残留），EPERM 亦真实（非特权 iptables + 只读 EACCES），全部由 KORE_REAL_FAULT=1 门控；仅四方法级合成矩阵（assertFault/NewFaultError 协议码映射回归面）仍保留）: helper_test.go:16 FaultKind；helper_test.go:20 NewFaultError；helper_test.go:71 FaultKind（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: logs: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/timeout/disk/cgroup 四类真实注入均已落地（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、慢上游替身由生产预算 search 15s 与 tail/download 10s 真实到期 SIGKILL 并回收、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性）: cgroup_test.go:31 logic.FaultC；cgroup_test.go:39 logic.FaultC；clean_test.go:177 logic.FaultD（fault-synthetic-pending.txt）
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: monitor: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup/timeout 真实注入已落地（真实 sh 替身被外部 kill -9、64 KiB tmpfs 真实内核 ENOSPC 打历史落盘、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM、真实慢数据源 FIFO 替身 /proc/stat + 真实 sh 慢写端子进程（首份 400ms）把生产最小请求预算（timeout_ms 语义）真实耗尽后由生产采样窗口入口拒绝（errCallTimeout → E_UPSTREAM，system/processes 双路径），KORE_STATE_DIR 隔离状态目录证明超时零落盘与 .history-*.tmp 残留 0，慢上游进程组 Wait 回收 ESRCH，均由 KORE_REAL_FAULT=1 门控）；残留合成为 2 方法（system/processes）×四类 monitor.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:27 FaultKind；helper_test.go:32 NewFaultError；helper_test.go:36 NewFaultError（fault-synthetic-pending.txt）
```

## 4. 提交

```text
[main c74a858] [agent:fault-pending-r20b] chore(scripts): 六仓合成债登记理由按真实注入事实更新（logs/firewall/monitor/app-deploy/container/cron 超时·cgroup 转真）
 1 file changed, 6 insertions(+), 6 deletions(-)
```

- 数据提交 sha：`c74a8584390349575f84c588e917e2cccdda3b89`（`c74a858`）；父提交 `267807d`。
- 精确路径一步提交：`git commit -s -m "..." -- scripts/fault-synthetic-pending.txt`（未 `git add .`）；提交前 `git status --short` 该文件仅 ` M`、`git diff --cached` 为空，未夹带他人改动；DCO `-s` 已签。
- `git show --stat c74a858` 仅 `scripts/fault-synthetic-pending.txt`（1 file / 6+ / 6−）；提交后该文件 `git status --short` 为空。
- 未 push、未 amend。
- 本报告按 r19/r20 惯例单独提交（同一 `[agent:fault-pending-r20b]` 归属）；报告自身 sha 可用 `git log -1 --format=%H -- .agents/verify/fault-pending-r20b.md` 回读（报告不能自引用自身 sha）。

## 5. 诚实边界与残余

1. **只更新登记理由，不补真实注入**：六条登记行继续保留，期限仍 `v1.1`；按 ADR-0072 §1.3，清单是带期限债务、不是放行名单。移出清单（转硬判据）的前提是各仓四类方法级合成矩阵用例移除，须 lead 裁决后另行处理（fw-cgroup / logs-timeout / mon-timeout 等报告 §7-8 已各自留复审触发记录）。
2. **container 行的口径取舍（lead 已确认）**：按 cnt-tcg 报告 §5 建议行落库，较旧行少了「缺失 socket 因 docker 29 新文案落 E_UPSTREAM，待生产 classify 补关键词」一句——该事实仍完整记载于 `.agents/verify/container-classify.md` 与插件仓现状，不随本行更新丢失；若后续轮次要求补回该句，可在下一轮更新时追加。
3. **未重跑 `KORE_REAL_FAULT=1` 真实注入**：真实证据引用六份验收报告与各自插件仓提交（logs `18c3484` / firewall `4753935` / monitor `3f4cd41` / app-deploy `f9ee28b` / container `f395d2e` / cron `9c8d81c`）；本卡写域不覆盖插件仓，不重复执行真实故障注入。
4. **登记日期保持 2026-12-01**：该字段是首登日，本次只刷新理由，不改字段口径，避免同一仓出现「两个登记日」歧义。
5. **未跑 `make check` 全量 21 段**：本卡写域仅清单文件与报告，`presets-check` 已是 G-18 对应门禁且前后基线一致；其余段落与本次改动无关。
6. **合成检测是关键词辅助面**：理由更新不改变检测面（六仓命中仍存在，门禁回显只列前 3 条）；未命中不等于真实注入，人工审计仍是第二道闸（ADR-0072 §6）。
7. **单写者与并发纪律**：改前/改后 `git status --short` 该文件仅本 agent 的 ` M`，无他人暂存或反相改动；数据提交与报告提交分两次、均精确路径；工作区内其他 agent 的未跟踪文件一律未触碰。
