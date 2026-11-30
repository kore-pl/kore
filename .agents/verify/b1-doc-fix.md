> 状态: verified · 归属: scribe（task-107 / b1-doc-fix）· 更新: 2026-12-01 · 里程碑: M5
> 关联: [RELEASE-NOTES](../../docs/RELEASE-NOTES-0.1.15.md) · [ADR-0070](../../docs/DECISIONS/0070-waf-product-grade-18-2.md) · [ADR-0064](../../docs/DECISIONS/0064-product-grading-17-3.md) · `kore-plugin-waf` `d06998b` + `0032c41`
> 纪律: 只改写域；不改测试、不改 ADR 历史正文、不抢改 pending（归 task-109）；不 push、不 amend、不 `git add .`。

# task-107 · B1 文档纠偏验收（kill / 超时 / ENOSPC / cgroup 四类真实）

## 1. 结论

PASS（文档侧）。B1 最终口径：**kill / 超时 / 磁盘满 / cgroup 四类均有真实故障用例**（`KORE_REAL_FAULT=1` 门控；`d06998b` + `0032c41`）；**仍为合成的是四方法级 `NewFaultError` 注入矩阵**（v1.1 债务，pending 保留 waf 行）。历史 ADR 正文未改写，状态以 §10（三类时点）与 §11（四类终态）append 注记承载。两项门禁 exit 0。

执行中有一次并发事实推进：首笔提交 `52298a6` 按卡片时点（`d06998b` 三类）落笔；task-109 随后提交 `0032c41`（真实超时）与 `ad095f2`（pending 四类），按 lead 紧急口径更新为四类，见 §8。

## 2. 改动（before / after，终态）

### 2.1 `docs/RELEASE-NOTES-0.1.15.md:102`

Before（原文）：

> `- **B1 · 故障注入是合成错误标签**：waf fault 四类共用 NewFaultError(kind)，只验证 classify() 的映射，没有真实 SIGKILL / 真实超时 / ENOSPC / cgroup 写入。v1.1 前非阻断，下游文案不得写成「真实故障注入已通过」。`

After（终态，`57d5e42`）：

> `- **B1 · 故障注入部分真实（v1.1 前非阻断）**：kill -9 / 超时（真实子进程 sleep 5 + context 100ms 到点杀进程并回收）/ ENOSPC（/dev/full）/ cgroup OOM 四类已有真实故障用例（kore-plugin-waf/tests/fault/real_*.go，KORE_REAL_FAULT=1 门控、默认 skip；证据 d06998b + 0032c41）；**四方法（status / rules / logs / toggle）合成矩阵仍为合成**（NewFaultError(kind) 只验证 classify() 映射），登记 v1.1（scripts/fault-synthetic-pending.txt）。下游文案不得把四方法合成矩阵写成「真实故障注入已通过」。`

### 2.2 `docs/DECISIONS/0070-waf-product-grade-18-2.md`（append §10 + §11，共 +18 行）

- §10（`52298a6`，三类时点）：记录 `d06998b` 的 kill / ENOSPC / cgroup 真实化、pending 归 task-109；超时项观测已由 §11 按后落地事实更新。
- §11（`57d5e42`，四类终态）：记录 `0032c41` 真实超时也已落地；四类真实、仅四方法矩阵合成；§8 #1「四类真实」满足，但 ADR-0072 §7 #1「移出合成清单」未满足，故不宣布完全字面口径。
- §0–§9 历史正文零改动。

### 2.3 `docs/DECISIONS/0064-product-grading-17-3.md`（append §10 + §11，共 +12 行）

- §10（`52298a6`）：三类一致性注记。
- §11（`57d5e42`）：四类一致性注记，指向 ADR-0070 §11。
- §0–§9 历史正文零改动。

## 3. 事实依据（只读）

- `kore-plugin-waf` `d06998b`（`[agent:waf-real-faults]`，task-103）：4 files / +712。
  - `tests/fault/real_kill_test.go`：真实子进程 + `kill -9` → `signal: killed`；断言 `E_UPSTREAM` / 双文件回滚 / 不 reload；
  - `tests/fault/real_disk_test.go`：真实写 `/dev/full` → `syscall.ENOSPC`；断言 `E_INTERNAL` / 无半写；
  - `tests/fault/real_cgroup_test.go`：`systemd-run --user --scope -p MemoryMax=32M` 真 OOM（SIGKILL）；断言 `memory.max` / swap 0 / 回滚；
  - `tests/fault/real_fault_helper_test.go`：`KORE_REAL_FAULT=1` 门控，默认 skip 并打印原因。
- `kore-plugin-waf` `0032c41`（`[agent:waf-timeout-real]`，task-109）：2 files / +135。`tests/fault/real_timeout_test.go` 用真实 `sleep 5` 子进程 + `context` 100ms 到点，断言 `context.DeadlineExceeded`、替身 SIGKILL、存活时间与 PID 回收；默认 skip。
- 仍合成：`tests/fault/timeout_test.go` 的快速合成用例保留（不删）；`tests/fault/helper_test.go:39` 的 `NewFaultError(kind)` 覆盖 status / rules / logs / toggle 四方法矩阵。
- pending：`ad095f2` 把 waf 行更新为「四类均真实覆盖；只剩四方法级 NewFaultError 合成」，与终态一致（`git show HEAD:scripts/fault-synthetic-pending.txt`）。

## 4. 门禁（命令 + 退出码）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`（WARN = 行数越界 11 份，既有） |
| `bash scripts/copy-consistency-check.sh` | 0 | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |
| 首笔提交 `52298a6` | 0 | `3 files changed, 16 insertions(+), 1 deletion(-)` |
| 四类更新提交 `57d5e42` | 0 | `3 files changed, 16 insertions(+), 1 deletion(-)` |

两项门禁在首笔与四类更新后各复跑一次（含本报告存在时），均 exit 0。

## 5. grep「没有真实 SIGKILL」

| 范围 | 结果 |
| --- | --- |
| 活文档（`AGENTS.md` / `README.md` / `docs` 排除 `docs/DECISIONS`） | **0 命中**（exit 1） |
| 全 `docs/` | 1 命中：`docs/DECISIONS/0070-waf-product-grade-18-2.md:51`（§1.2 历史取证原文） |
| `.agents/verify/` | 2 命中：`round11-final-gate.md` / `waf-grading-audit.md`（冻结证据，允许） |

说明：ADR-0070:51 属历史正文，按「历史正文不重写、ADR 用 append 注记」契约未改写；其结论已由 §10 / §11 注记更新（注记未复述该字符串）。若把「活文档」定义为 `docs/` 全域，唯一命中就是这条被 §11 覆盖的历史取证行，不能通过改写历史消除。

## 6. Git 证据

- 首笔（三类时点）：`52298a65836bac9cd2ff6611d535f93a68e70678`（`52298a6`）。
- 四类终态：`57d5e42ce6373e56bf52d2d1034b96c6f0563788`（`57d5e42`）。
- 报告首落库：`cf90e6d48852939b959754850583bdf81c40c9d7`（`cf90e6d`）。
- 报告四类口径更新：`f8b9b9b4373f74eff7e01fc724a52c64ae19bd0d`（`f8b9b9b`）；本条 sha 补记提交见 `git log -- .agents/verify/b1-doc-fix.md`。
- 以上提交均只含写域文件；不 push / 不 amend / 不 `git add .`。

## 7. 剩余风险

1. 四方法级 `NewFaultError` 矩阵仍是合成（v1.1 债务，pending 保留 waf 行）；改造后按 ADR-0070 §8 #1 / ADR-0072 §7 #1 复审。
2. ADR-0070:51 历史字符串保留是 append-only 契约的直接结果；若要求 `docs/` 全域 grep 零命中，只能改判据或接受历史行。
3. 门禁结果为 2026-12-01 本次执行时点值；并发任务后续提交可能改变文档树。

## 8. 并发口径更新（2026-12-01）

- 06:05:54，`kore-plugin-waf` `0032c41`（`[agent:waf-timeout-real]`，task-109）提交真实超时用例；随后 kore `ad095f2` 把 pending waf 行更新为「四类均真实覆盖，只剩四方法级 NewFaultError 合成」。
- lead 下达紧急口径：B1 写「四类真实（kill / 超时 / 磁盘满 / cgroup 均有 `KORE_REAL_FAULT=1` 门控真跑用例，`d06998b` + `0032c41`）」+「仍为合成：四方法级 `NewFaultError` 注入矩阵，v1.1 债务」；超时不得再列为合成项。
- 依此追加提交 `57d5e42`（RELEASE-NOTES + ADR-0070 §11 + ADR-0064 §11），本报告同步更新；首笔 `52298a6` 的三类时点注记保留为历史。
