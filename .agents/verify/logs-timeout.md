# logs 超时故障转真实注入验收（task-157）

> 状态: 已提交（`kore-plugin-logs` `18c3484`）· 日期: 2026-12-01 · 执行: agent `logs-timeout`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-logs`（只改 `tests/fault/**`；本报告单独提交到 `kore` 仓）
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §3 logs 行（超时残留合成）与 §7 复审条件 1（v1.1 真实注入落地）；`scripts/fault-synthetic-pending.txt` 第 29 行 logs 行；[logs-real.md](./logs-real.md)（task-154，kill/disk/cgroup 三类已转真）
> 环境: Linux `7.0.0-44-generic` · Go 1.26.8 · `journalctl` PATH 慢上游替身可用

## 0. 结论

- **超时类已由合成转真实注入**，由 `KORE_REAL_FAULT=1` 门控；默认 `go test` 打印 skip 原文后跳过，skip 不是通过。
- 新增 **1 个文件 3 条真实用例**（`tests/fault/real_timeout_test.go`）：慢上游 journalctl 替身每秒吐命中行、存活 ≥120s，**生产超时预算真实到期**（`journalSearchTimeout=15s` / `journalTailTimeout=10s`，常量未动、生产代码零改动、未用 -overlay）由 `exec.CommandContext` 真实 SIGKILL 并 Wait 回收。
- 三条用例覆盖 journal 读取全部三条生产路径：`logs.search`（searchJournal 15s）、`logs.tail`（tailJournal 10s）、`logs.download` 导出（exportLines → tailJournal 10s）。
- 三条验收命令 + 重复性 `-count=2` 真跑均 **exit 0**（见 §5）；默认门控 24 RUN / 15 PASS / 9 SKIP / 0 FAIL，真跑 24 RUN / 24 PASS / 0 SKIP / 0 FAIL（35.26s）。
- 唯一提交 `18c3484` **只含 `tests/fault/real_timeout_test.go`**（186 行），未 push、未 amend、未 `git add .`；生产代码、`timeout_test.go`、pending 文件、ADR、门禁脚本均未改。
- pending 清单第 29 行 logs 行**未改**（任务约束），建议行见 §4。

## 1. 真伪对照（本次新增 vs 存量）

| 类别 | 用例 | 真伪 | 物理证据（断言的进程/时间事实） |
| --- | --- | --- | --- |
| 超时 | `real_timeout_test.go` · `TestRealTimeoutJournalSearchProduction15s` | **真实** | 生产 `searchJournal` 真实拉起 PATH 慢上游替身（每秒吐命中行、`$$` 登记 PID）；生产 `journalSearchTimeout=15s` 预算真实等满后 `exec.CommandContext` SIGKILL 子进程；`logs.search` 耗时 15.048s，返回 `E_UPSTREAM`「journalctl 查询超时（窗口 默认 168h0m0s（7 天），已扫描 1070 字节）：建议把 KORE_LOG_SEARCH_WINDOW 调小（1h–720h）…」；**超时前已读入的 1070 字节命中行不作为结果返回（无半写）**；`kill(pid,0)=ESRCH` |
| 超时 | 同上 · `TestRealTimeoutJournalTailProduction10s` | **真实** | 生产 `tailJournal` 拉起同一慢替身；`journalTailTimeout=10s` 到期后真实终止；`logs.tail` 耗时 10.027s，返回 `E_UPSTREAM`「journalctl 读取超时」；结果体为空；PID 已回收 |
| 超时 | 同上 · `TestRealTimeoutJournalDownloadNoHalfWrite` | **真实** | 生产 `Download → exportLines → tailJournal` 拉起慢替身；10s 预算到期后终止；`logs.download` 耗时 10.03s，返回 `E_UPSTREAM`「journalctl 读取超时」；**导出目录不存在、零残留文件（零半写）**；PID 已回收 |
| 超时 | `timeout_test.go`（存量未改）· `TestFaultTimeout` | 合成（如实登记） | `logic.FaultTimeout` 旗标 → `checkFault()` 秒回「方法执行超时（timeout）」；只证明协议码映射 |

真伪判别依据（文案即判别器）：合成路径唯一产出「方法执行超时（timeout）」（`internal/logic/fault.go:13`）；真实路径产出「journalctl 查询超时（窗口 …，已扫描 …）：建议把 KORE_LOG_SEARCH_WINDOW 调小…」/「journalctl 读取超时」（`internal/logic/journal.go:100/184-189/199-203`）。用例同时断言耗时落在生产预算区间（search ≥13s、tail/download ≥8s），秒回错误不可能通过。

真实注入的边界（不夸大）：

- 慢替身是 PATH 上的受控脚本（真实 journalctl 无法被稳定地控制为慢上游）；生产调用链——`exec.CommandContext` 进程创建、`context.WithTimeout` 预算、到期 SIGKILL、`Wait` 回收、错误映射——全部是真实生产代码路径。
- 「无半写」的三层证据：① search/tail 超时前真实读入的命中行不返回结果体（`requireReadableFailure` 断言 `hasResult=false`）；② download 的 exportLines 超时发生在导出目录创建之前，`<state>` 目录不存在；③ 导出目录 glob 零残留。

## 2. 门控与默认 skip

- 门控变量：`KORE_REAL_FAULT`，只有 `=1` 才真正注入；未开启时用例开头 `t.Skip`。
- skip 原因用 `fmt.Printf("[SKIP] …")` 主动打印；默认路径下 3 条新用例原文（`-v` 可见）：

```text
[SKIP] TestRealTimeoutJournalSearchProduction15s: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealTimeoutJournalTailProduction10s: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
[SKIP] TestRealTimeoutJournalDownloadNoHalfWrite: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""（默认 go test 不碰真实子进程/内核 ENOSPC/cgroup OOM）
```

- Go 非 `-v` 且包内全部通过/跳过时不展示测试输出，这是 Go 测试框架行为，不是门控静默；`go test -count=1 ./tests/fault/...` 的包级 `ok` 不等于真跑。

## 3. 真跑证据（2026-12-01 本机）

`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` 原文（3 条新真实用例）：

```text
真实超时证据（journal search）：慢上游替身 pid=3411247 每秒吐行，生产 journalSearchTimeout=15s 到期后 exec.CommandContext 终止；logs.search 耗时 15.048s，返回 E_UPSTREAM（"journalctl 查询超时（窗口 默认 168h0m0s（7 天），已扫描 1070 字节）：建议把 KORE_LOG_SEARCH_WINDOW 调小（1h–720h），或改用更精确的关键词"）；结果体为空（已读入的命中行不返回）；kill(pid,0)=ESRCH
真实超时证据（journal tail）：慢上游替身 pid=3414874 每秒吐行，生产 journalTailTimeout=10s 到期后 exec.CommandContext 终止；logs.tail 耗时 10.027s，返回 E_UPSTREAM（"journalctl 读取超时"）；结果体为空；kill(pid,0)=ESRCH
真实超时证据（journal download）：生产 exportLines 拉起慢上游替身 pid=3415899，生产 10s 预算到期后 exec.CommandContext 终止；logs.download 耗时 10.03s，返回 E_UPSTREAM（"journalctl 读取超时"）；结果体为空；kill(pid,0)=ESRCH；导出目录不存在（零半写）
```

用例计数（`-v` 顶层）：

| 运行 | RUN | PASS | SKIP | FAIL | 耗时 |
| --- | --- | --- | --- | --- | --- |
| 默认（门控关闭） | 24 | 15 | 9（6 条既有真实用例 + 本卡 3 条，共 9 条真实用例） | 0 | — |
| `KORE_REAL_FAULT=1` | 24 | 24 | 0 | 0 | 35.26s |

> 注：默认 SKIP 共 9 条（task-154 的 6 条 real_* + 本卡 3 条 real_timeout），全部为真实用例的预期跳过，不是失败；真跑 SKIP 为 0。

重复性：`KORE_REAL_FAULT=1 … -count=2 ./tests/fault/...` → **exit 0**（两轮全部 PASS，70.5s），超时预算类用例两轮均无 flake。

## 4. 建议 pending 行（**未改文件**，按任务约束只给建议）

`kore/scripts/fault-synthetic-pending.txt` 第 29 行当前为：

```text
logs|2026-12-01|v1.1|kill/disk/cgroup 已真实注入（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC 打导出与自动切割历史、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为 timeout 用例与四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性
```

建议下一轮（有写域归属的卡）替换为（四段格式不变，理由内无 `|`）：

```text
logs|2026-12-01|v1.1|kill/timeout/disk/cgroup 四类真实注入均已落地（生产 exec.CommandContext 拉起的 journalctl 替身子进程被外部真实 SIGKILL、慢上游替身由生产预算 search 15s 与 tail/download 10s 真实到期 SIGKILL 并回收、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM），均由 KORE_REAL_FAULT=1 门控；残留合成为四类×方法级 logic.Fault* 旗标映射，只证明 checkFault() 映射、不证明物理真实性
```

说明：

- 四类真实注入已齐，但方法级合成矩阵（四类 × 方法的 `logic.Fault*` 映射用例）仍在且命中 `FAULT_SYNTHETIC_RE` 的 `logic.Fault*` 关键词，所以该行**不能删、只能更新理由**；删行需等合成用例移除（转硬判据后按 ADR-0072 §7 复审条件 1 同轮更新本 ADR §2 与门禁实测）。
- 本报告未改 `scripts/fault-synthetic-pending.txt`、未改 `scripts/presets-check.sh`（写域仅 `kore-plugin-logs/tests/fault/**` 与本文件）。

## 5. 退出码与命令

```text
[1] cd kore-plugin-logs
    GOWORK=off GOCACHE=/tmp/gocache-logt GOTMPDIR=/tmp/gotmp-logt \
      go test -count=1 ./tests/fault/...
    → exit 0（24 RUN / 15 PASS / 9 SKIP 全为真实用例 / 0 FAIL）

[2] KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-logt GOTMPDIR=/tmp/gotmp-logt \
      go test -count=1 ./tests/fault/...
    → exit 0（24 RUN / 24 PASS / 0 SKIP / 0 FAIL，35.26s）

[3] GOWORK=off GOCACHE=/tmp/gocache-logt GOTMPDIR=/tmp/gotmp-logt \
      go test -count=1 ./...
    → exit 0（6 包：根 / internal/logic / internal/plugincfg / tests/boundary / tests/e2e / tests/fault）

[附加 1] KORE_REAL_FAULT=1 … -count=2 ./tests/fault/...   → exit 0（70.5s，无 flake）
[附加 2] gofmt -l tests/fault/                            → 空
[附加 3] GOWORK=off … go vet ./tests/fault/               → exit 0
```

工作区范围核对：提交前 `git status --short` 仅 `?? tests/fault/real_timeout_test.go`；`git show --stat HEAD` 仅 1 个文件（186 insertions），全部在 `tests/fault/`。

## 6. Commit SHA

- `kore-plugin-logs`：`18c3484c36ea5f2dc5d390960055d53783caaf41`
  `[agent:logs-timeout] test(fault): logs 超时故障转真实注入（慢上游 journalctl 替身 + 生产 15s/10s 预算）`
  1 file changed, 186 insertions(+)；`git show --stat` 只含 `tests/fault/real_timeout_test.go`；父提交 `24c7ccc`（task-154）。
- `kore`：本报告单独提交（`[agent:logs-timeout]`），仅 `.agents/verify/logs-timeout.md`；因报告引用第 1 笔 sha，故单独提交（沿用本仓既定惯例）；未 amend、未 `git add .`。

## 7. 残余与诚实边界

1. **方法级合成矩阵仍在**：四类 × 方法的 `logic.Fault*` 映射用例保留（不删、不放宽），只证明 `checkFault()` 映射；pending 第 29 行因此**继续保留**（建议行见 §4），G-20 仍按 WARN（已登记）。
2. **替身边界**：慢上游替身是 PATH 上的受控脚本（真实 journalctl 无法稳定控制为慢上游）；生产超时预算是常量（15s/10s），本卡**未用 -overlay 缩预算、未改生产代码**，真跑直接消耗生产预算（单用例 10–15s 是该方案的真实成本，套件真跑 35.26s，远低于门禁单仓 180s 上限）。
3. **孤儿 sleep 的 ≤1s 尾巴**：慢替身被 SIGKILL 后，在途的 `sleep 1` 子进程成为孤儿并继承 stdout ≤1s，EOF 因此最多延迟 1s 到达（`Wait` 仍由生产代码完成，`requireProcessReaped` 断言替身 PID 已回收）；替身存活 ≥120s 远超预算，不存在「提前退出伪装成功」路径——若替身提前退出，方法会返回成功，用例按失败处理。
4. **窗口断言可复现性**：search 用例用 `t.Setenv("KORE_LOG_SEARCH_WINDOW", "")` 把窗口来源钉在 default（「默认 168h0m0s（7 天）」），消除宿主环境变量漂移；这是测试环境钉桩，不是生产行为改动。
5. **未改**：`timeout_test.go` 与全部既有用例断言、生产代码、pending 文件、ADR、QUALITY-GATES、AGENTS、`PLUGIN-CATALOG`、kore 索引/预设；未 push、未 amend、未 `git add .`。
6. **skip 可见性**：Go 非 `-v` 不展示跳过测试输出；本报告 §2 原文来自 `-v` 运行。
