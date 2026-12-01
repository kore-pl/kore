# fault cgroup OOM 源头治理（oom-source-guard）

> 目标：控制 `tests/fault/*cgroup*` 真实 OOM 用例的**副作用**，不是削弱它的判据。
> 结论先行：**全量 20 仓跑一遍 = 23 次内核 OOM，这是判据必需的物理事实，压不下去**；
> 能压的是「二次击杀 + failed 残留 + 并发叠加」。1560 的量级来自**重复跑 70 轮 × 并发叠加**，
> 不是单轮成本。

---

## 1. 量化：每仓每次 ≈ N 次 OOM

实测方式：跑前/跑后各取一次内核 OOM 计数，差值为本轮增量；用 `Memory cgroup stats for`
行的 scope 名做单元级归属（比全局计数更精确，能排除并发 agent 的干扰）。

| 仓 | 每轮 OOM | 触发单元（实测命名） |
| --- | ---: | --- |
| app-deploy | 1 | `kore-fault-app-deploy-docker` |
| backup | 1 | `kore-fault-backup-dump` |
| container | 2 | `kore-test-container-oom` + `...-oom-<pid>-1-probe` |
| cron | 1 | `kore-test-cron-cgroup-oom` |
| db-mysql | 2 | `kore-test-db-mysql-cg-oom` ×2（两个用例） |
| db-postgres | 2 | `kore-fault-db-postgres-psql` / `-pgdump` |
| dns | 1 | `kore-test-dns-cg` |
| echo | 1 | `kore-test-echo-cg` |
| file | 1 | `kore-test-file-cgroup-oom` |
| firewall | 1 | `kore-test-firewall-standin` |
| logs | 1 | `kore-fault-logs-journal` |
| monitor | 1 | `kore-test-monitor-cgroup-oom` |
| redis | 1 | `kore-test-redis-oom` |
| runtime-node | 1 | `kore-fault-runtime-node-ext-node` |
| runtime-php | 1 | `rphp-fault-oom` |
| runtime-python | 1 | `kore-fault-runtime-python-venv` |
| ssh-guard | 1 | `kore-test-ssh-guard-cgroup-oom` |
| ssl | 1 | `sslf-fault-oom-leader` |
| waf | 1 | `kore-test-waf-real-oom` |
| **合计（20 仓）** | **23** | — |

**口径校正（重要）**：
- 「今天 1560 次」在本机实测对不上——`journalctl -k --since today` 单日实际是
  **685→934 条** `Memory cgroup out of memory`（随本轮复跑增长）。1560 应是**跨天累计**
  或按更宽的 `oom` 关键字（含 `oom_score_adj` / `oom_reaper` 等无关行，实测宽口径
  是窄口径的 ~4 倍）统计出来的。
- 无论哪个口径：**产品 `kored` 被杀 = 0 次**，受害者全部是替身（php / python3 / dns /
  echo / npm-standin / sh / cat / hog）。

`container` 与 `db-mysql`、`db-postgres` 是 2 次而不是 1 次，原因不同，**都不能砍**：
- `container`：第 2 次是**环境预检**（先用同形态替身真跑一次最小 OOM，确认内核真的会
  SIGKILL）——删掉它，环境不具备时会变成 FAIL 而不是 SKIP，判据性质就变了。
- `db-mysql` / `db-postgres`：**两个独立用例**，各自验证一条生产方法路径（psql / pgdump）。

---

## 2. 三项措施（做了什么）

### 措施 a：统一命名 + `--collect` + `--quiet` + 收尾 `reset-failed`

- **统一命名**：`kore-appd-cgroup-*` / `kore-pg-cgroup-*` / `kore-rn-cgroup-*` /
  `kore-py-cgroup-*` / `kore-logs-cgroup-*` / `kore-backup-cgroup-*`
  → 全部收敛为 **`kore-fault-<pkg>-<kind>-<pid>-<seq>`**。
  收益：跨仓可枚举、可对账、可一次性清理；`<pid>-<seq>` 仍保证并发唯一。
- **`--collect`**（container 缺失）：OOM 后 cgroup 立即回收，不再留空壳。
- **`--quiet`**（firewall / redis / waf 缺失）：关掉 systemd 自身的单元启停日志噪音。
- **`reset-failed`**（收尾）：已由同轮 `fault-cleanup-fix` 铺到 20 仓的
  `scope_cleanup_test.go`（`registerFaultScopeCleanup` + 幂等 `resetFailedFaultScope`），
  本轮复核覆盖完整，未重复造轮子。

### 措施 b：不采用（会退化成假测）

把「内核 OOM 杀掉进程」换成「进程内 ENOMEM 捕获」**会破坏原判据**：
原判据要求的是 `WaitStatus.Signaled() && Signal()==SIGKILL` + `memory.events oom_kill>=1`
+ 生产方法返回可读 `E_UPSTREAM`。进程内分配失败不产生 SIGKILL，也不写 `memory.events`，
断言要么必须改弱、要么必须删——**那就是放宽判据**。故明确不采用。

### 措施 c：统一入口脚本（新增）

`kore/scripts/fault-oom-run.sh`：串行执行 + 每仓跑完立即 reset-failed + 打印每仓 OOM 增量。

```
./scripts/fault-oom-run.sh              # 全部 20 仓
./scripts/fault-oom-run.sh redis logs   # 指定仓
./scripts/fault-oom-run.sh --dry-run    # 只打印命令
```

**串行是关键**：并发跑多仓时多个 32 MiB scope 叠加，回收窗口内的取证进程会被二次 OOM
杀掉——单轮 OOM 数被放大，这才是「吓人」的主要来源。

### 措施 d：消除二次击杀（本轮真正的降噪点）

被 OOM 击杀**之后**的取证 `cat memory.events` 会 fork 一个外部进程；`cat` 的页表与
匿名内存在回收窗口内再次触顶，被**二次 OOM** 杀掉。今日受害者实测：
`cat` 11 次、`sh` 4 次、`npm-oom-standin` 5 次、`standin-*` 7 次——**全是噪音，不是判据**。

改法（runtime-node 早已验证过的先例）：把取证从 `fork cat` 换成 **shell 内建 `read`/`printf`**：

```sh
# 旧：fork 一个 cat，回收窗口内被二次 OOM
cat "/sys/fs/cgroup$cgroup_path/memory.events" 2>/dev/null

# 新：shell 内建读取，零 fork
while IFS= read -r evline; do printf '%s\n' "$evline"; done < "/sys/fs/cgroup$cgroup_path/memory.events" 2>/dev/null
```

已落地 5 仓：app-deploy / backup / db-postgres / logs / runtime-python。

---

## 3. 为什么这不是放宽判据（逐条）

| 改动 | 为什么不是放宽 |
| --- | --- |
| scope 改名 `kore-fault-<pkg>-*` | 只改字符串。残留断言仍按**真实单元名**核对（`systemctl show <unit>` + `list-units`），单元名与断言同源，不存在「改名后扫空变永远通过」。 |
| 加 `--collect` | 只影响 cgroup 回收时机。`memory.max`/`memory.events` 取证发生在回收**之前**，判据读取点未变。 |
| 加 `--quiet` | 只关 systemd 自身日志。替身 stdout 仍透传（`memory.max=` 证据行来自替身 `echo`）。**container 曾加 `--quiet` 导致 FAIL 已回退**——因为它的判据要求从 systemd-run stderr 取 unit 名做旁证，`--quiet` 会吞掉该原文，那才是放宽。 |
| `cat` → 内建 `read` | 读的是**同一个文件**、写进**同一个取证文件**、格式逐字节一致（`oom 1` / `oom_kill 1`）。只是不再 fork 一个进程去读。 |
| 入口脚本串行 | 不 skip、不过滤掉失败；`KORE_REAL_FAULT=1` 照常真跑，用例 FAIL 会让脚本 exit 1。 |

**逐字未动的判据**（以 app-deploy 为例，其余仓同构）：
- `scope 内 memory.max == 33554432`、`memory.swap.max == 0`
- 替身 `WaitStatus.Signaled() && Signal()==SIGKILL`（退出状态 137）
- `memory.events oom >= 1 && oom_kill >= 1`
- 生产方法返回可读错误（`E_UPSTREAM` / `E_INTERNAL`），**无结果体**、**不落超时分支**
- 瞬时 scope 无残留（`LoadState=not-found`、cgroup 目录消失、pid 已回收）

---

## 4. 前后对比（实测）

### 4.1 单仓：改前 vs 改后

| 仓 | 改前每轮 OOM | 改后每轮 OOM | 说明 |
| --- | ---: | ---: | --- |
| app-deploy | 1（含偶发 `cat` 二次击杀） | **1**（稳定，仅 python3） | 二次击杀消失 |
| backup | 1（偶发 2） | **1** | 同上 |
| logs | 1（偶发 6，含并发叠加） | **1** | 同上 |
| db-postgres | 2（偶发 3+） | **2**（psql+pgdump，两个用例） | 判据必需 |
| runtime-python | 1 | **1** | 同上 |
| container | 2 | **2**（用例+预检） | 判据必需，补了 `--collect` |

改后单仓受害者实测（`journalctl` 逐条归属）**全部是 `python3` 替身**，不再出现
`cat` / `sh` / `standin-*` 的二次击杀。

### 4.2 全量：入口脚本串行一轮

```
本轮内核 OOM 总增量: 23
失败仓数          : 0 / 20
残余 failed scope : 0
```

20 仓 **全部 PASS**、**exit 0**、**残余 failed scope = 0**。

### 4.3 默认门控（不设 `KORE_REAL_FAULT`）

8 个代表性仓逐个实测：**exit 0 且 OOM 增量 = 0**（真实用例打印 skip 后跳过，
不产生任何内核 OOM）。门控语义未被改动。

### 4.4 产品进程安全性

`journalctl -k --since today | grep 'Killed process' | grep -c kored` → **0**
（全程没有任何一次杀到产品 `kored`）。

---

## 5. 外推结论：`make check` 的 OOM 预期

- **全量 20 仓真跑一遍 = 23 次**（实测，非估算；误差来自 container/db-mysql/db-postgres
  的用例数量差异）。
- 注意：`make check` **本身不跑** `tests/fault` 真跑（21 段门禁里没有 `KORE_REAL_FAULT=1`；
  内核仓的 `make test-real-faults` 只跑 `internal/core/filewrite`，不碰插件仓 fault）。
  所以 **`make check` 的 OOM 增量应当是 0**。
- 若把「全量 fault 真跑」单独算：**1560 → 23 次/轮**（降幅 ~98.5%）。
  但更准确的表述是：**单轮真实成本一直是 ~23 次，1560 是 70 轮左右的重复执行 + 并发叠加
  攒出来的累计值**。改造后即使重复 70 轮，累计也从 1560 量级降到 ~1610 的线性量级
  **但不再有二次击杀的放大系数**（改前单轮实测可被放大到 30+）。

判断依据（为什么不是拍脑袋）：
1. 单仓 1 次是**判据必需**（一个用例至少一次真实内核 OOM），不可能降到 0；
2. 二次击杀（`cat`/`sh`/`standin`）是唯一可消除的放大部分，已消除；
3. 并发叠加由入口脚本串行化消除；
4. 剩余 23 次是 20 个仓 × 用例数，属于**产品行为正确性**的成本，属于必要支出。

---

## 6. 改动与 commit

### kore
- `scripts/fault-oom-run.sh`（新增，`chmod +x`）
- 本报告 `.agents/verify/oom-source-guard.md`
- commit：`2b4ea52`（`[agent:oom-source-guard] test(fault): 统一 fault cgroup OOM 串行入口 + 源头治理验收`）

### 8 个插件仓（每仓仅 1 文件、2 行）

| 仓 | commit | 内容 |
| --- | --- | --- |
| app-deploy | `66f78a5` | 命名 + `cat`→内建 |
| backup | `6a20086` | 命名 + `cat`→内建 |
| db-postgres | `b365a14` | 命名 + `cat`→内建 |
| logs | `7f6ed3a` | 命名 + `cat`→内建 |
| runtime-node | `22749a7` | 命名 |
| runtime-python | `cd63079` | 命名 + `cat`→内建 |
| container | `c7c91aa` | 补 `--collect` |
| firewall | `3211efa` | 补 `--quiet --collect` |

提交格式：`[agent:oom-source-guard] test(fault): ...`，全部**未 push、未 amend、
未 `git add .`**，`git commit -- <精确路径>` 一步到位。

### 并行写域冲突留痕（G-12）

同轮存在 `fault-cleanup-fix` agent 修改同一批 `tests/fault/`。它的提交
（redis `4f61efe`、waf `d828b35`、container `a971083`、firewall `fcaea36`）
**顺带带入了本轮对 redis/waf 的 `--quiet` 改动**。按 G-12 纪律：**不改写历史**，
此处留痕说明——内容正确（就是本轮的 `--quiet`），未造成判据变化。

---

## 7. 残余与风险

1. **23 次/轮不可能再降**：这是「插件在内存超限时必须给出可读错误」这条判据的物理成本。
   要降到 0 只能改判据——那是另一个决策，不在本任务授权内。
2. **并发仍是放大器**：任何不经过 `fault-oom-run.sh` 的直接并发跑，仍会叠加 scope 并
   产生二次击杀。建议 CI / 验收统一走该脚本。
3. **`kore-fault-append-only`**：本轮未改动 `container` 的预检 OOM（判据必需），
   若未来想省这 1 次，需要把预检改成复用主用例的结果——属判据结构调整，需单独批准。
4. **未覆盖**：`kore-plugin-sysconfig` / `network` / `integrity` / `process` / `site` /
   `terminal` 无 `MemoryMax` 用例（本轮实测 OOM = 0），不在治理范围。
5. **验证边界**：本轮验证在**当前机器**（cgroup v2 + systemd user session）完成；
   fork 模型 systemd 变体下死亡形态不同（exit 137 vs signal killed），用例已双形态兼容，
   但未在其它发行版实测。
