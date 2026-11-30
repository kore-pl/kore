# task-94 · E_LIMIT 进协议单一真源 + /invoke 内存边界提示

> 执行者：`[agent:proto-limit]`（实现 + 自验，独立 verifier 另行复跑）· 2026-12-01 04:23–05:05 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`
> 代码 / 文档提交：**`0ca162ad0fa526d1a067736c8636a24893bf87d6`**（`[agent:proto-limit] fix(protocol): E_LIMIT 进错误码单一真源并补 /invoke 内存边界提示`）
> 本报告提交：紧随其后的 `[agent:proto-limit] docs(verify): task-94 ...`（sha 用 `git log -1 -- .agents/verify/proto-limit.md` 取）
> 契约：**8 MiB 上限不降**；只加错误码 / 文档 / 日志 / 健康只读字段与测试。未 push、未 amend、未 `git add .`。

## 0. 结论

| 项 | 结论 | 一句话证据 |
| --- | --- | --- |
| E_LIMIT 进协议单一真源 | **PASS** | `pkg/pluginapi/errors.go:25` 常量 + `PLUGIN-PROTOCOL.md:521` §9 表行；文档一致性测试双向断言 errors.go ↔ §9 |
| E_LIMIT → HTTP 413 映射 | **PASS** | `statusFor(pluginapi.E_LIMIT)==413`；`/invoke` 预算耗尽实际响应经同一 `writeFailure` 路径 |
| 413 / 411 区分 | **PASS** | 预算耗尽 413 `E_LIMIT`+`Retry-After:1`；超 8 MiB 413 `E_INVALID`；缺 `Content-Length` 411 `E_INVALID`，三路径均不读 body、不转发 |
| 内存边界建议 | **PASS** | CORE §7 写明 64 MiB 下单 8 MiB 峰值≈100%、建议 ≥128 MiB / 调低 `KORE_INVOKE_BUDGET` / 分片 |
| 启动日志只读提示 | **PASS** | 增 `memory_limit_bytes`、`memory_hint`；原 `budget_bytes`/`budget_source`/`charge_factor` 不变 |
| 健康信息只读提示 | **PASS** | `/-/healthz` 增 `invoke_budget`/`memory_limit`/`memory_advice` 字符串字段；`status` 语义不变，additive |
| 验收命令 | **PASS** | build / httpapi test / pkgapi test / docs-check / copy-consistency 全部 exit 0（见 §5） |
| 残余风险 | **有（已披露）** | 64 MiB 仍是 8 MiB 顶格请求的不安全运行点；本卡只给提示不硬拦，见 §7 |

## 1. 错误码映射

| code | HTTP | 语义 | 调用方处置 |
| --- | --- | --- | --- |
| `E_LIMIT` | **413** | 并发在途字节预算耗尽（当前仅内核 `POST /invoke` 的请求体预算；不是插件方法错误） | 按 `Retry-After` 退避后重试；降低并发 / 请求体，或调大 `KORE_INVOKE_BUDGET`（≤64 MiB）/部署内存限额 |
| `E_INVALID`（超限分支） | 413 | 请求体超过 8 MiB 协议上限 | 改小或拆分后再发；不要当资源竞争重试 |
| `E_INVALID`（缺长度分支） | 411 | 请求缺 `Content-Length`（chunked），内核无法在读 body 前预留预算 | 改用带 `Content-Length` 的请求（如 `curl --data-binary @body.json`） |

- 单一真源落点：`pkg/pluginapi/errors.go`（SDK 常量）+ `docs/PLUGIN-PROTOCOL.md` §9（HTTP 映射与处置）；`docs/CORE.md` §2.4 / §8 同步引用，不另造第二套码表。
- `internal/core/httpapi/handlers_invoke.go` 原本地常量 `codeLimit` 已删除，统一引用 `pluginapi.E_LIMIT`；`middleware.go` 的 `statusFor` 是唯一 413 映射点，`admitInvoke` 改走 `writeFailure`，避免状态码在两处各写一份。

## 2. 413 / 411 契约（/invoke）

| 触发条件 | HTTP | 错误码 | 关键行为 |
| --- | --- | --- | --- |
| 在途字节预算不足（`invokeCharge(Content-Length) > 剩余预算`） | 413 | `E_LIMIT` | `Retry-After: 1` + `Connection: close`；不排队、不读 body、不转发插件；请求结束释放预留 |
| `Content-Length > 8 MiB`（`maxInvokeBody`） | 413 | `E_INVALID` | `Connection: close`；不读 body、不转发；语义是「请求非法」，不是「稍后重试」 |
| `Content-Length < 0`（chunked / 无长度） | 411 | `E_INVALID` | `Connection: close`；读前无法预留，先读再申请等于峰值已经发生；文案指引用带长度的请求 |

- 8 MiB 上限与预算公式均未改动：`limit = KORE_INVOKE_BUDGET > min(16 MiB, cgroup memory.max/4) > 默认 16 MiB`，计价 `Content-Length × 2`。
- 文档落点：`docs/CORE.md` §2.4 新增「413 与 411 是两种不同失败」段落；`docs/PLUGIN-PROTOCOL.md` §9 增 `E_LIMIT` 行并注明「当前仅 /invoke，不是插件方法错误」。
- `docs/DATA-MODEL.md` **没有 `/invoke` 契约节**（grep `413|411|body_limit|请求体|/invoke` 零命中），按任务卡「有该节则补」的条件未触发；本卡只同步了该文件 §10 恢复流程里 `/-/healthz` 的期望响应注释（原写死 `{"status":"ok"}`，已改为 `status=ok` + 三个只读提示字段）。

## 3. 内存边界建议与只读提示

**建议（写入 `docs/CORE.md` §7）**：`/invoke` 单请求 8 MiB 顶格 body 在 64 MiB cgroup 下实测峰值约 **62–64 MiB（≈100%）**，没有给内核和插件留余量。因此 **64 MiB 不应作为 8 MiB 级 `/invoke` 的受支持运行点**；最低建议 cgroup `memory.max` **≥128 MiB**，或显式调低 `KORE_INVOKE_BUDGET`（如 12 MiB，使 8 MiB body 的 16 MiB 计价在读前即 413），或让客户端改用插件声明的分片 / 下载方法。生产 unit 未设 `MemoryMax` 时不受此限。

**启动日志**（`newInvokeBudget`，仍为单条 INFO、零后台任务）：

```text
INFO invoke 在途字节预算 budget_bytes=16777216 budget_source="default(无 cgroup 限额)" charge_factor=2 memory_limit_bytes=0 memory_hint="未检测到 cgroup memory.max（无限额或不可读）：按默认/环境变量预算运行，无额外内存限制建议"
```

- cgroup 64 MiB 时 `memory_limit_bytes=67108864`，`memory_hint` 包含「64 MiB」「128 MiB」「约 100%」「KORE_INVOKE_BUDGET」。
- `memoryLimit` 只在启动读一次 cgroup（同时供预算公式与提示），请求路径不读文件、不加锁。

**健康信息**（`GET /-/healthz`，字段全部为字符串，保持扁平形状）：

```json
{"status":"ok","invoke_budget":"16 MiB","memory_limit":"64 MiB","memory_advice":"cgroup memory.max=64 MiB 低于建议下限 128 MiB：单次 8 MiB 请求体峰值可达限额约 100%；建议提高内存限额至 ≥128 MiB，或调低 KORE_INVOKE_BUDGET（当前 16 MiB），或改用插件声明的分片接口"}
```

- 未探测到 cgroup 限额时 `memory_limit="unknown"`、建议写明「未检测到」，不伪装成 0 MiB。
- `status` 仍固定 `ok`；新字段 additive，既有只读取 `status` 的探活方不受影响。不参与准入、不改变任何运行时状态（G-21）。

## 4. 测试

新增 / 修改的用例（均在 `internal/core/httpapi/`）：

| 用例 | 覆盖点 |
| --- | --- |
| `TestErrorCodeSingleSourceConsistency` | 扫描 `pkg/pluginapi/errors.go` 的 `E_*` 常量与 `PLUGIN-PROTOCOL.md` §9 表**双向**一致；每个码经 `statusFor` 映射出的 HTTP 状态与文档逐项相等 |
| `TestELimitContract` | `statusFor(pluginapi.E_LIMIT) == 413`；§9 行 HTTP=413 且处置含 `Retry-After` |
| `TestInvokeBudget413DoesNotReadBody` | 预算耗尽：413 `E_LIMIT` + `Retry-After: 1` + 文案可操作 + **body 读取 0 字节** + 不转发 + 在途归零（改用 `pluginapi.E_LIMIT` 断言） |
| `TestInvokeBudgetExhaustedImmediate413` | 并发第二个请求立即 413（不排队），错误码 `pluginapi.E_LIMIT` |
| `TestInvokeMissingContentLength411` | 既有用例：缺 `Content-Length` → 411，不读 body、不转发（本卡未改，回归运行） |
| `TestInvokeOverProtocolLimit413` | 既有用例：`Content-Length > 8 MiB` → 413 `E_INVALID`（本卡未改，回归运行） |
| `TestNewInvokeBudgetLogsEffectiveSource` | 启动日志含 `budget_bytes`、`budget_source`、`charge_factor`、`memory_limit_bytes=`、`memory_hint=` |
| `TestInvokeMemoryHint` | 64 MiB（含 64/128 MiB、100%、`KORE_INVOKE_BUDGET`）/ 128 MiB 达标 / 无 cgroup 限额三条分支 |
| `TestHealthzExposesInvokeMemoryHint` | `/-/healthz` 返回 `status=ok` + `invoke_budget=16 MiB` + `memory_limit=64 MiB` + 建议含 128 MiB/100%/`KORE_INVOKE_BUDGET`；未探测到限额时 `unknown` |

## 5. 验收命令与退出码

环境：`GOCACHE=/tmp/gocache-proto10`、`GOTMPDIR=/tmp/gotmp-proto10`（`mkdir -p` 后执行）。

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `go build ./...` | **0** | 无输出 |
| `go test -count=1 ./internal/core/httpapi/...` | **0** | `ok github.com/pengtang1024/kore/internal/core/httpapi 9.241s` |
| `cd pkg/pluginapi && GOWORK=off go test ./...` | **0** | `ok .../pluginapi`、`ok .../pluginapi/pluginapitest` |
| `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（WARN 为既有 11 份文档行数越界；CORE 本卡 452→455 行，改动前已越界） |
| `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| `go vet ./internal/core/httpapi/`（补充） | **0** | 无输出 |

## 6. 写域与提交

- 提交：**`0ca162ad0fa526d1a067736c8636a24893bf87d6`**；`git show --stat` 10 个文件，全部在写域内：
  - `pkg/pluginapi/errors.go`
  - `docs/PLUGIN-PROTOCOL.md`、`docs/CORE.md`、`docs/DATA-MODEL.md`
  - `internal/core/httpapi/handlers.go`、`handlers_invoke.go`、`invoke_budget.go`、`middleware.go`
  - `internal/core/httpapi/invoke_budget_test.go`（改）、`internal/core/httpapi/error_contract_test.go`（新增）
  - 本报告 `.agents/verify/proto-limit.md` 随第二条提交入库
- 未改 `git add .`；未 push；未 amend / rebase / reset；`git diff` 无写域外文件。

## 7. 残余风险与诚实边界

1. **64 MiB 仍然不是 8 MiB 顶格请求的安全运行点**：本卡只把结论写进 CORE、启动日志与 healthz，不在代码里硬拦单请求。预算公式与 2 倍计价未动；「准入通过」不等于「RSS 可控」，8 MiB body 在 64 MiB cgroup 下仍可能 OOM。要真正兜住需提高 cgroup 限额或调低 `KORE_INVOKE_BUDGET`（运行期选择）。
2. **cgroup 限额只在启动读一次**：运行期调整 `memory.max` 不会自动刷新预算或提示，需重启 kored；这是 task-89 既有口径，本卡未改。
3. **healthz 新增字段扩大未认证信息面**：`/-/healthz` 公开可访问，现在会暴露 cgroup 内存限额与建议。信息敏感度低（本机/内网部署），但若安全评审不接受，可把这些字段迁到需登录的 `/api/v1/system/info`，属独立小卡。
4. **文档一致性测试依赖仓库工作树**：`error_contract_test.go` 从仓库根读取 `errors.go` 与 `PLUGIN-PROTOCOL.md`，是「单一真源」护栏而非运行时逻辑；若未来移动文档路径或把测试拷出仓库，需要同步测试里的相对路径常量。
5. **`E_LIMIT` 的约束只在文档层**：协议 §9 写明「当前仅内核 /invoke，不是插件方法错误」，但没有代码禁止插件返回该码；插件若误用仍会经 `statusFor` 映射成 413。
6. **DATA-MODEL 没有 `/invoke` 契约节**：本卡按「有该节则补」条件未新增章节，413/411 落在 CORE §2.4 + PLUGIN-PROTOCOL §9。若产品要求 DATA-MODEL 也承载 HTTP 契约，需另立卡并先定该文件的职责边界（当前它只写配置/状态/日志/审计，不写 HTTP 语义）。
7. **128 MiB 建议是推导值不是实测承诺**：依据是 task-89 在 64 MiB 下 7.34 MB 峰值 62.65–63.7 MiB（97–99.5%）与 2 倍计价余量；本卡未在 128 MiB cgroup 重跑 8 MiB 顶格 E2E。需要发布级承诺时应补一次 128 MiB 隔离实例实测。
8. **未覆盖的验证**：本卡未重跑 `make check` 21 段全量、未跑 `-race`（task-89 已跑过 httpapi 的 `-race`，本卡只加常量/字符串字段/文档测试，风险面小）；如需发布签收，按项目门禁另行复跑。
