# task-95 · 调度器 next_run_at 03:55–04:00 窗口 flake 修复验收

- 任务：task-95（agent: sched-flake）
- 日期：2026-12-01
- 写域：`internal/core/httpapi/handlers_scheduler_test.go`、`.agents/verify/sched-flake.md`
- 测试修复 commit：`c4b6915`（`[agent:sched-flake] test(core/httpapi): 固定时钟修 03:55–04:00 窗口 next_run_at flake`）
- 结论：**PASS**。旧断言在每天 03:55–04:00 是**假不变量**；已改为注入固定 now 的精确期望，并新增固定 now=03:57 的窗口反例回归。生产代码零改动，断言只增强未放宽。

## 1. 根因（before）

旧版 `TestSchedulerUpdateInPlace`（`handlers_scheduler_test.go:139-158`）用真实时间：

1. 创建 `*/5 * * * *`，记下 `firstNext = created.NextRunAt`；
2. 原地改成 `0 4 * * *` 后断言 `updated.NextRunAt != firstNext`（"改表达式后必须重算"）。

每天 **03:55:00–03:59:59** 建任务时，`*/5` 的下次执行是当天 04:00；改成 `0 4 * * *` 后仍是当天 04:00。两者相等，断言必然假失败——这是测试把"表达式变了 next_run_at 必须变"误当不变量，不是调度器缺陷。

固定 03:57 时钟复现（把旧测试文件复制到 `/tmp`，**只**注入 `scheduler.Options.Now` 固定为 2026-11-23 03:57，断言原样不动，用 `go test -overlay` 运行）：

```bash
GOCACHE=/tmp/gocache-sched10 GOTMPDIR=/tmp/gotmp-sched10 \
  go test -count=1 -overlay "$TMP/overlay.json" ./internal/core/httpapi/ \
  -run 'TestSchedulerUpdateInPlace' -v
```

退出码 **1**，原文：

```text
--- FAIL: TestSchedulerUpdateInPlace (0.02s)
    handlers_scheduler_test.go:158: 改表达式后下次执行时间应重算，实际仍为 2026-11-23 04:00:00 +0800 CST
FAIL
FAIL	github.com/pengtang1024/kore/internal/core/httpapi	0.026s
```

（当前真实时间 04:2x 已过窗口，无法自然复现；固定时钟把窗口语义原样摆出来，overlay 未改任何断言。）

## 2. 修法（after）

- 新增 `newSchedulerServerWithNow(t, now func() time.Time)`：把测试时钟注入**已有**的 `scheduler.Options.Now`（`internal/core/scheduler/scheduler.go:38`），生产代码零改动；`newSchedulerServer` 仍传 `time.Now`，其他端点用例不受影响。
- `TestSchedulerUpdateInPlace`：固定 `now = 2026-11-23 10:00`（本地时区，窗口外），断言精确时刻：
  - 创建 `*/5 * * * *` → `2026-11-23 10:05:00`；
  - 改成 `0 4 * * *` → `2026-11-24 04:00:00`；
  - 原 id / created_at 断言与"重算"断言全部保留（固定 now 后确定可复现）。
- 新增 `TestSchedulerUpdateNextRunWindow`：固定 `now = 2026-11-23 03:57` 的反例断言：
  - `*/5 * * * *` 的下次执行 = 当天 `04:00:00`；
  - `0 4 * * *` 的下次执行 = 当天 `04:00:00`；
  - 两者精确相等——窗口内相等是**正确语义**，把旧断言"必须变化"不成立的窗口钉进回归。
- 断言强度：从"不相等"弱代理改为**精确时刻相等**断言，原检查保留；没有删除、放宽或跳过任何断言。

## 3. 验收命令与退出码（after）

环境：`GOCACHE=/tmp/gocache-sched10 GOTMPDIR=/tmp/gotmp-sched10`（每次运行前 `mkdir -p`）。

| # | 命令 | 退出码 | 关键输出 |
|---|---|---|---|
| 1 | `go test -count=1 ./internal/core/httpapi/ -run 'Scheduler'`（第 1 次） | 0 | `ok ... 0.141s` |
| 2 | 同上（第 2 次） | 0 | `ok ... 0.139s` |
| 3 | 同上（第 3 次） | 0 | `ok ... 0.211s` |
| 4 | `go test ./internal/core/httpapi/...` | 0 | `ok ... 9.327s` |
| 5 | `go test -count=1 ./internal/core/scheduler/`（关联回归） | 0 | `ok ... 2.268s` |
| 6 | `go vet ./internal/core/httpapi/ ./internal/core/scheduler/` | 0 | 无输出 |

第 1–3 次均包含 `TestSchedulerUpdateNextRunWindow` 通过；`-run 'Scheduler'` 三次全覆盖 `TestSchedulerUpdateInPlace`。

## 4. 改动范围与提交

- `git show --stat c4b6915`：仅 `internal/core/httpapi/handlers_scheduler_test.go`，`+64 / -2`（测试文件）。
- 本报告作为同一任务的验收文档单独提交：`.agents/verify/sched-flake.md`。
- 未改生产代码；**未 push、未 amend、未 `git add .`**；提交用精确路径。

## 5. 剩余风险

- 固定日期 2026-11-23 按 `time.Local` 构造；`Expression.Next` 按 `after.Location()` 解释表达式，与生产语义一致，CI 时区变化不影响断言（期望值同样用 `time.Local`）。
- 其他调度器端点用例（创建 / 立即执行 / 列表 / 历史）仍用真实时间，但它们不断言 `next_run_at`，不落入该窗口。
- 后续新增"next_run_at 精确值"用例应继续走 `newSchedulerServerWithNow`，勿用真实时间赌运气。
