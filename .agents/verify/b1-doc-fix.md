> 状态: verified · 归属: scribe（task-107 / b1-doc-fix）· 更新: 2026-12-01 · 里程碑: M5
> 关联: [RELEASE-NOTES](../../docs/RELEASE-NOTES-0.1.15.md) · [ADR-0070](../../docs/DECISIONS/0070-waf-product-grade-18-2.md) · [ADR-0064](../../docs/DECISIONS/0064-product-grading-17-3.md) · `kore-plugin-waf` `d06998b`
> 纪律: 只改写域；不改测试、不改 ADR 历史正文、不抢改 pending（归 task-109）；不 push、不 amend、不 `git add .`。

# task-107 · B1 文档纠偏验收（kill / ENOSPC / cgroup 三类真实）

## 1. 结论

PASS（文档侧）。`RELEASE-NOTES-0.1.15.md:102` 与 ADR-0070 / ADR-0064 的 B1 状态已从「四类全合成」改为「三类真实 + timeout / 四方法合成」；ADR 仅 append §10，历史正文未改写。两项门禁 exit 0。

## 2. 改动（before / after）

### 2.1 `docs/RELEASE-NOTES-0.1.15.md:102`

Before（原文）：

> `- **B1 · 故障注入是合成错误标签**：waf fault 四类共用 NewFaultError(kind)，只验证 classify() 的映射，没有真实 SIGKILL / 真实超时 / ENOSPC / cgroup 写入。v1.1 前非阻断，下游文案不得写成「真实故障注入已通过」。`

After（现文）：

> `- **B1 · 故障注入部分真实（v1.1 前非阻断）**：kill -9 / ENOSPC（/dev/full）/ cgroup OOM 三类已有真实故障用例（kore-plugin-waf/tests/fault/real_*.go，KORE_REAL_FAULT=1 门控、默认 skip；证据 d06998b）；**timeout 与四方法（status / rules / logs / toggle）合成矩阵仍为合成**（NewFaultError(kind) 只验证 classify() 映射），登记 v1.1（scripts/fault-synthetic-pending.txt）。下游文案不得把 timeout / 合成矩阵写成「真实故障注入已通过」。`

### 2.2 `docs/DECISIONS/0070-waf-product-grade-18-2.md`（append §10，+9 行）

Before：文件止于 §9（213 行）；§3.1 / §8 #1 仍是「四类全合成、B1 未补齐」口径。

After：追加 §10「B1 状态更新——kill / ENOSPC / cgroup 已转真实用例」（222 行），写明 `d06998b` 三类真实、timeout / 四方法仍合成、ADR-0072 §7 #1 完整复审未满足、pending 归 task-109 只读核对。§0–§9 零改动。

### 2.3 `docs/DECISIONS/0064-product-grading-17-3.md`（append §10，+6 行）

Before：文件止于 §9；§8 / §9 写「B1（合成）」。

After：追加 §10 一致性注记一行，指向 ADR-0070 §10；§0–§9 零改动。

## 3. 事实依据（只读）

- `kore-plugin-waf` `d06998b`（`[agent:waf-real-faults]`，task-103）`git show --stat`：4 files changed, 712 insertions(+)。
  - `tests/fault/real_kill_test.go`：真实子进程 + `kill -9` → `signal: killed`；断言 `E_UPSTREAM` / 双文件回滚 / 不 reload；
  - `tests/fault/real_disk_test.go`：真实写 `/dev/full` → `syscall.ENOSPC`；断言 `E_INTERNAL` / 无半写；
  - `tests/fault/real_cgroup_test.go`：`systemd-run --user --scope -p MemoryMax=32M` 真 OOM（SIGKILL）；断言 `memory.max` / swap 0 / 回滚；
  - `tests/fault/real_fault_helper_test.go`：`KORE_REAL_FAULT=1` 门控，默认 skip 并打印原因。
- 仍合成：`tests/fault/timeout_test.go` 走 `wafop.FaultTimeout`；`tests/fault/helper_test.go:39` 的 `NewFaultError(kind)` 覆盖 status / rules / logs / toggle 四方法矩阵。

## 4. pending waf 行核对（写域外，只读）

- **提交 52298a6 时点**：`git show HEAD:scripts/fault-synthetic-pending.txt` 的 waf 行为「kill / 磁盘满 / cgroup 真实 + 四方法 NewFaultError 与 timeout 仍合成」（blob `c37d4298`），与本次文档口径一致，未改动。
- **并发提示**：执行期间 task-109（waf-timeout-real）于 2026-12-01 06:04:46 在共享工作树把该行改为「四类均真实 + 仅四方法 NewFaultError 合成」（未提交，工作树 sha256 `5516a3fc…`）。按卡纪律 pending 归 task-109，本卡不抢改；若该卡提交，RELEASE-NOTES / ADR 的 timeout 表述需再补一次（本卡按 `d06998b` 时点落笔）。

## 5. 门禁（命令 + 退出码）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`（WARN = 行数越界 11 份，既有） |
| `bash scripts/copy-consistency-check.sh` | 0 | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |
| `git commit -m "[agent:b1-doc-fix] …" -- <3 paths>` | 0 | `3 files changed, 16 insertions(+), 1 deletion(-)` |

## 6. grep「没有真实 SIGKILL」

| 范围 | 结果 |
| --- | --- |
| 活文档（`AGENTS.md` / `README.md` / `docs` 排除 `docs/DECISIONS`） | **0 命中**（exit 1） |
| 全 `docs/` | 1 命中：`docs/DECISIONS/0070-waf-product-grade-18-2.md:51`（§1.2 历史取证原文） |
| `.agents/verify/` | 2 命中：`round11-final-gate.md` / `waf-grading-audit.md`（冻结证据，允许） |

说明：ADR-0070:51 属历史正文，按「历史正文不重写、ADR 用 append 注记」契约未改写；其结论已由新增 §10 注记更新（§10 未复述该字符串）。若把「活文档」定义为 `docs/` 全域，唯一命中就是这条被 §10 覆盖的历史取证行，不能通过改写历史消除。

## 7. Git 证据

- 文档提交：`52298a65836bac9cd2ff6611d535f93a68e70678`（`52298a6`），`[agent:b1-doc-fix] docs(task-107): …`；`git show --stat` 仅 3 份写域文档。
- 本报告单独提交（`docs(verify)`，`[agent:b1-doc-fix]`）；不 push / 不 amend / 不 `git add .`。
- 本卡提交仅含写域文档；工作树中其它未跟踪 / 在途修改（含 task-109 的 pending）非本卡改动。

## 8. 剩余风险

1. task-109 落地后 timeout 转真实，本卡文档会有一处需同步（见 §4）；建议在其提交后新增 append 注记，不改本次历史注记。
2. ADR-0070:51 历史字符串保留是 append-only 契约的直接结果；若要求 `docs/` 全域 grep 零命中，只能改判据或接受历史行。
3. 门禁结果为 2026-12-01 本次执行时点值；并发任务后续提交可能改变文档树。
