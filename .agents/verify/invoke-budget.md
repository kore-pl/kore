# /invoke 在途字节预算：64M cgroup OOM 复现与修复（task-89）

> 执行者：`[agent:invoke-budget]`（实现 + 自验，独立 verifier 另行复跑）· 2026-12-01 03:40–04:05 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；修复提交 **`3d8476f`**（父 `847a653`）
> 契约：**先在 64M cgroup 复现 OOM → 再修 → 再复验「不 OOM + 413」**；隔离实例 `127.0.0.1:18971`，state/run/log 全在 `/tmp/invoke-budget-e2e`；未读写 8787 主实例与其 `.kore-local-*` 运行态资产。
> 缺陷来源：`.agents/verify/b1-real-faults.md` §4 P1（64 MiB 下 2 × 7.34 MB invoke → `Result=oom-kill`，客户端只看到连接中断）。

## 0. 结论（先给结果）

| 项 | 结论 | 一句话证据 |
| --- | --- | --- |
| 修复前 OOM 复现 | **PASS（缺陷真实存在）** | 2 并发 7.34 MB → scope `Result=oom-kill`、`MemoryPeak=67108864`、两个 curl 均 exit 52、kored 进程消失、healthz 不可达 |
| 预算公式 / 来源 / 启动日志 | **PASS** | 64 MiB scope 启动日志 `budget_bytes=16777216`、`budget_source="cgroup(memory.max=67108864 的 1/4)"`、`charge_factor=2` |
| 413 语义（`E_LIMIT` + `Retry-After: 1`） | **PASS** | 并发第二个请求 **1.257 ms** 返回 413，未读 body、未转发插件；文案含「请降低并发…」与 `KORE_INVOKE_BUDGET` |
| 64M cgroup E2E（修复后） | **PASS** | 2 并发 7.34 MB：**1×413 + 1×200**；`oom_kill=0`、scope `active`、pid 338447 存活、healthz 200、随后小 invoke 200 |
| 预算释放 | **PASS（单测 + E2E）** | 并发结束后再串行发 7.34 MB → 200（预算未泄漏）；单测连续两次同尺寸请求均 200 |
| 构建 / 单测 / race / docs-check | **PASS** | `go build ./...` exit 0；`go test -count=1 ./internal/core/httpapi/...` exit 0（9.219 s）；`go test -race ./internal/core/httpapi/` exit 0（55.370 s）；`docs-check` exit 0 |
| 残余风险 | **有（已披露）** | 2 倍计价是**准入下限**不是 RSS 估算：单个 7.34 MB 在 64 MiB 下峰值 62.65–63.7 MiB（97–99.5%），8 MiB 顶格 body 仍可能 OOM；见 §6 |

## 1. 预算公式与实现

```
limit = KORE_INVOKE_BUDGET（正整数，字节，>64 MiB 截断到 64 MiB）
      > cgroup v2 memory.max / 4（上限 16 MiB）
      > 默认 16 MiB（无 cgroup 限额 / 不可读）
charge(请求) = Content-Length × 2
准入：inFlight + charge ≤ limit；否则立即 413，不排队、不读 body
释放：handler defer（成功、失败、panic 恢复路径都归还）
```

| 决策点 | 取值 | 理由 |
| --- | --- | --- |
| 预算上限 | 16 MiB | 任务卡口径；64 MiB cgroup /4 同为 16 MiB |
| 在途放大系数 | **2** | 内核侧同时持有「已读 body」与「经 bus 转发给插件的 params」两份；1:1 计价时 2 × 7.34 MB = 14.0 MiB 仍会双双准入，无法复现出 413 |
| cgroup 归属 | `/proc/self/cgroup` 的 `0::<path>` + `<path>/memory.max` | 进程可能落在 systemd scope 的嵌套 cgroup，不能假设根 cgroup；实测 scope 路径解析到 `67108864` |
| 无 cgroup / `memory.max=max` | 16 MiB | 无外部限额时按默认预算保护内核自身 |
| env 非法（非正整数） | WARN + 回退 cgroup/default | 不因一个环境变量阻断启动 |
| env 超 64 MiB | 截断 64 MiB + 来源标注「超过上限已截断」 | 上限是硬约束，不静默放大 |
| 缺 `Content-Length` | **411** `E_INVALID` | 读前无法预留；先读后申请等于峰值已经发生（替代路径 MaxBytesReader 只能事后兜底，故不选） |
| `Content-Length > 8 MiB` | 413 `E_INVALID` | 与 docs/CORE.md §3 的 `body_limit` 口径一致，且比读满后再由 `MaxBytesReader` 拒绝更早 |
| 预算耗尽 | 413 + `Retry-After: 1` + `Connection: close` | 立即拒绝不排队；断连避免服务端替客户端丢弃 7 MiB 级残留 body |

- 代码落点：`internal/core/httpapi/invoke_budget.go`（预算解析/加减/纯函数）、`handlers_invoke.go`（`admitInvoke` 在读 body 前准入）、`middleware.go`（`E_LIMIT → 413` 映射）、`server.go`（每 Server 一个预算实例，`New` 时打启动日志）。
- 启动日志实测（64 MiB scope）：

```json
{"level":"INFO","msg":"invoke 在途字节预算","budget_bytes":16777216,"budget_source":"cgroup(memory.max=67108864 的 1/4)","charge_factor":2}
```

- 413 响应实测（冲突请求）：

```http
HTTP/1.1 413 Request Entity Too Large
Retry-After: 1
Connection: close
Content-Type: application/json; charset=utf-8

{"code":"E_LIMIT","message":"在途请求体预算已用尽（上限 16 MiB，本次需 14.0 MiB）；请降低并发或减小请求体后按 Retry-After 重试，也可调大 KORE_INVOKE_BUDGET（≤ 64 MiB）或提高部署内存限额","detail":""}
```

## 2. 修复前：64M cgroup 复现 OOM

| 项 | 值 |
| --- | --- |
| 二进制 | `/tmp/invoke-budget-e2e/bin/kored-before`，03:43 由工作区 HEAD `8d206e9`（本卡改动前）构建 |
| cgroup | `systemd-run --user --scope -p MemoryMax=64M -p MemorySwapMax=0 --unit=kore-invoke-budget-before`；`memory.max=67108864`、`cgroup2fs` |
| 插件 | `echo 0.1.7`（dist sha 与索引一致，离线安装到隔离 state），已 enable |
| 请求体 | 7,340,044 B（JSON，`{"text":"…"}` 填充到精确字节数） |
| 客户端 | 登录会话 + `X-Kore-CSRF` 双提交，`curl --data-binary @body` |

**2 并发结果（缺陷复现）**：

| 请求 | HTTP | curl exit | 说明 |
| --- | --- | --- | --- |
| 1 | 100（仅 Continue） | 52 Empty reply | 服务端未回最终状态 |
| 2 | 100（仅 Continue） | 52 Empty reply | 同上 |

- `systemctl --user show kore-invoke-budget-before.scope` → `ActiveState=failed`、**`Result=oom-kill`**、`MemoryPeak=67108864`；
- kored 进程消失，`/-/healthz` 连接失败（curl exit 7）；kored 日志无应用层可读错误；
- 与 B1 §3.3 一致：2 个协议上限级并发请求把 64 MiB 打满，应用层没有 413/503/排队。

**对照：单个 7.34 MB（同一 64 MiB scope）** → 200、响应 7,340,044 B、进程存活、healthz 200；`memory.peak=66,772,992`（**99.5%** of 64 MiB）、`oom_kill=0`。说明：一个 7.34 MB 请求已在 OOM 边缘，预算必须让第二个请求在**读 body 前**被拒绝，而不能只做并发计数。

## 3. 修复后：64M cgroup E2E（提交 `3d8476f` 的干净树）

- 构建：`git archive 3d8476f | tar -x -C /tmp/kore-httpapi-committed`（+ `web/dist`）→ `CGO_ENABLED=0 go build -trimpath -buildvcs=false -o kored-final ./cmd/kored`，exit 0；
- 启动：`systemd-run --user --scope -p MemoryMax=64M -p MemorySwapMax=0 --unit=kore-invoke-budget-final kored-final serve --config <隔离配置>`；启动日志见 §1；
- 同一隔离实例（echo 已 enable），两个 7.34 MB 请求并发发出：

| 请求 | HTTP | 耗时 | 关键响应 |
| --- | --- | --- | --- |
| 预算冲突方 | **413** | **0.001257 s** | `E_LIMIT`、`Retry-After: 1`、`Connection: close` |
| 获准方 | **200** | 0.199978 s | 回显 7,340,044 B 结果 |

**存活与闭环**：

| 检查 | 实测 |
| --- | --- |
| kored 进程 | pid 338447 存活 |
| `/-/healthz` | **200** |
| 随后小 invoke（`{"after":"health"}`） | **200** |
| cgroup `memory.events` | `oom 0` / **`oom_kill 0`** / `oom_group_kill 0` |
| cgroup `memory.peak` | 65,687,552（62.65 MiB，97.9% of 64 MiB） |
| scope | `ActiveState=active`、`Result=success`、`MemoryPeak=65687552` |
| 预算释放 E2E | 并发结束后再**串行**发 7.34 MB → **200**（0.194 s）；若未释放，此处应 413 |

> 判定：**不 OOM + 有 413 + 进程存活 + 随后健康请求 200** 四项全部成立；与修复前「双双 100/52 + oom-kill」形成对照。

## 4. 测试（新增用例 + 验收命令）

新增 `internal/core/httpapi/invoke_budget_test.go`，覆盖：

| 用例 | 覆盖点 |
| --- | --- |
| `TestResolveInvokeBudgetFormula` | 预算公式：默认 16 MiB / cgroup 64 MiB→16 MiB / 128 MiB 封顶 / 8 MiB→2 MiB / env 覆盖优先 / env 超 64 MiB 截断 / 非法值回退 / 0 回退 |
| `TestParseCgroupV2Path` | cgroup v2 `0::<path>` 解析：systemd scope、多行、根 cgroup、v1、空值、`..`、空格容错 |
| `TestParseCgroupMemoryMax` | `memory.max`：数字 / `max` / 空 / 非法 / 0 |
| `TestInvokeBudgetAcquireRelease` | 加减边界、超预算单请求立即拒绝、释放后可重新准入 |
| `TestInvokeBudget413DoesNotReadBody` | 413 `E_LIMIT` + `Retry-After: 1` + 文案可操作 + **body 读取 0 字节** + 不转发插件 + 在途归零 |
| `TestInvokeBudgetReleaseAfterSuccess` | 成功后释放：连续两次同尺寸请求均 200 |
| `TestInvokeBudgetExhaustedImmediate413` | 并发：第一个阻塞在途时第二个**同步立即** 413（不排队）；gate 放开后第一个 200；释放后第三次 200 |
| `TestInvokeMissingContentLength411` | 缺 `Content-Length`（chunked）→ 411，文案含 `Content-Length`，不读 body、不转发 |
| `TestInvokeOverProtocolLimit413` | `Content-Length > 8 MiB` → 413 `E_INVALID`，不读 body、不转发 |
| `TestNewInvokeBudgetLogsEffectiveSource` | 启动日志含 `budget_bytes`、`budget_source`、`charge_factor` |
| `TestFormatBudget` | 413 文案的 MiB 格式化 |

**验收命令与退出码**（`GOCACHE=/tmp/gocache-oom GOTMPDIR=/tmp/gotmp-oom`，工作区 `3d8476f`）：

| 命令 | 退出码 | 输出摘要 |
| --- | --- | --- |
| `go build ./...` | **0** | 无输出 |
| `go test -count=1 -timeout 300s ./internal/core/httpapi/...` | **0** | `ok … 9.219s` |
| `go test -race -count=1 -timeout 600s ./internal/core/httpapi/` | **0** | `ok … 55.370s`（无 `DATA RACE`） |
| `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（WARN 为既有 docs 行数越界，不阻断） |

## 5. 提交与写域

- 提交：**`3d8476f34aa51edd359f0b36ed10a8d6b3801131`** `[agent:invoke-budget] fix(core/httpapi): /invoke 在途字节预算，64M cgroup 下 413 替代 OOM`；父 `847a653`。
- 变更文件（全部在写域内，6 个）：
  - `internal/core/httpapi/invoke_budget.go`（新增）
  - `internal/core/httpapi/invoke_budget_test.go`（新增）
  - `internal/core/httpapi/handlers_invoke.go`
  - `internal/core/httpapi/middleware.go`
  - `internal/core/httpapi/server.go`
  - `docs/CORE.md`（§2.4 仅预算/413 语义）
- 未 push / 未 amend / 未 `git add .`；`git show --stat 3d8476f` 无写域外文件。

## 6. 残余风险与诚实边界

1. **2 倍计价是准入下限，不是 RSS 估算**：B1 与本轮实测单个 7.34 MB 请求在 64 MiB cgroup 下峰值 **62.65–63.7 MiB（97–99.5%）**；一个获准请求本身就贴着上限，若插件侧 GC 抖动或并发小请求叠加，仍可能在 64 MiB 下 OOM。预算只能保证「2 个 7.34 MB 不同时进入」，不能保证「单请求绝对安全」。
2. **8 MiB 顶格 body 的边界**：默认预算 16 MiB、2 倍计价时 8 MiB body 恰好占满预算（`inFlight + charge ≤ limit` 成立），因此会被准入；在 64 MiB cgroup 下该请求可能比 7.34 MB 更接近/越过上限。需要更严保护时用 `KORE_INVOKE_BUDGET=12582912`（12 MiB）之类显式降低，或提高 cgroup 限额——两者都是运行期选择，不在本次代码里硬编码。
3. **chunked 请求被 411 拒绝**：这是为了「读前预留」而做的取舍；带 `Content-Length` 的普通客户端（curl `--data-binary`、fetch string body）不受影响；流式上传/分片客户端需改为带长度或走插件声明的分片接口。
4. **413 不写审计**：预算拒绝是资源保护而非授权拒绝，未接入 `capability.denied`/告警合并，避免大流量下刷爆审计库；若产品要求「所有拒绝可审计」，需另立卡（会引入写入放大）。
5. **预算为进程级**：多实例部署各自 16 MiB，不是集群共享额度；cgroup `memory.max` 只在启动时读取一次，运行期调整 cgroup 限额需重启 kored 才反映到预算。
6. **慢 body 占用预算**：已登录客户端可发 `Content-Length` 后慢速/不发送 body，预算在 handler 返回前不释放；当前 `http.Server` 未设 body 读超时，存在单会话拖住预算的 DoS 面（与既有慢速请求风险同源，未在本次扩大处理）。
7. **生产默认不是 64 MiB**：生产 unit 无 `MemoryMax`、有 `Restart=on-failure`；64 MiB 是任务指定的压力值。本报告只证明该压力值下行为改善，不改变生产 unit 建议。
8. **一次时钟窗口内的既有测试抖动（非本卡引入）**：03:56 首次跑验收命令时，`TestSchedulerUpdateInPlace` 失败——`*/5 * * * *` 与 `0 4 * * *` 在 03:55–03:59 的下一次执行时间同为 04:00，断言「改表达式后 NextRunAt 必须变化」在该窗口不成立；04:00:09 重跑同一命令 exit 0。该用例属既有测试的时钟窗口缺陷，未在本卡修改（不在写域授权内），建议另立卡把断言改为比较表达式或换用不冲突的 cron。

## 7. 环境与清理（G-29）

- 隔离实例：`127.0.0.1:18971`，config/state/run/log/binary 全在 `/tmp/invoke-budget-e2e`；`memory.max=67108864`、`MemorySwapMax=0`；主实例 8787 **零请求零写入**。
- 二进制来源：before = 工作区 HEAD `8d206e9`（03:43，本卡改动前）；after/final = `git archive 3d8476f` 干净树；`kored --version` 均为 `0.1.15`。
- 临时资产：`/tmp/invoke-budget-e2e`、`/tmp/kore-httpapi-verify`、`/tmp/kore-httpapi-committed` 在报告落盘后删除；工作区无临时脚本/临时二进制。
