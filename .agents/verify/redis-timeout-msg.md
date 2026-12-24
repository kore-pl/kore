# task-130 验收报告：redis 超时路径统一接线 timeoutError

> 执行 agent：`[agent:redis-timeout-msg]` · 日期：2026-12-01 · 仓：`kore-plugin-redis`（`develop`）
> 提交：`bb6a714ee6366cc6a3802783ff7bfc7aef530fcc`（父 `13d25b9`）· 未 push / 未 amend / 未 `git add .`
> 写域：`internal/redisop/**`、`info.json`、`manifest.json`、`CHANGELOG.md`、`tests/fault/**`（仅文案断言）、本报告（`kore/.agents/verify/`，协调仓未跟踪产物）
> 执行契约：`E_UPSTREAM` 不变、不吞底错、文案含实际时长。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 超时统一接线 | ✅ | 命令读写 deadline（`resp.go:90/93`）、建连超时（`resp.go:236`）、`AUTH`/`SELECT` 超时（`resp.go:250/264`）全部经 `timeoutError(d, cause)`（`errors.go:34`）产出 |
| 文案 | ✅ | `操作超时（1s），已断开 Redis 连接；请检查网络连通性与 Redis 负载，或调大实例配置项 timeout_s 后重试（底层错误: read tcp …: i/o timeout）` |
| 错误码 | ✅ | 仍为 `E_UPSTREAM`（`timeoutError` 固定码）；`upstreamError` 对已是 `*OpError` 的错误原样透传，不二次加工 |
| 不吞底错 | ✅ | `OpError` 新增 `cause` + `Unwrap()`（`errors.go:25`），真实 deadline 下 `errors.Is(err, os.ErrDeadlineExceeded)==true`；文案尾部保留原生超时原文 |
| 普通连接失败文案 | ✅ | 拒绝/不可达仍为「连接 Redis <addr> 失败: …」；认证/选库失败文案未变（`client_test.go:510` 回归断言） |
| 单测 | ✅ | `go test -count=1 ./...` exit 0（6 包全 ok）；新增 2 条超时用例 + 1 条连接失败文案回归 |
| 真实故障 | ✅ | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` exit 0；真实超时 1.02s PASS，文案如上 |
| go vet / gofmt | ✅ | `go vet ./...` exit 0；`gofmt -l .` 无输出 |
| 版本 | ✅ | 0.6.2（`info.json` / `manifest.json` 同步，CHANGELOG 置顶） |
| dist 可复现 | ✅ | 连跑两次 `make dist`：`08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254` 完全一致；`sha256sum -c` OK |
| 写域 | ✅ | `git show --name-only` 仅 9 个文件，全部落在写域；提交后工作区 clean |

**一句话**：`timeoutError` 从「只有定义、无调用点」变为全部真实超时路径的唯一出口，`E_UPSTREAM` 与普通连接失败文案零漂移，底层超时错误可 `errors.Is` 追溯。

## 1. 接线点（before → after）

| 路径 | before | after |
| --- | --- | --- |
| 命令读写 deadline | `readLine/readBulk` 裸 `i/o timeout` → `upstreamError` 拼「INFO 失败: …」，`timeoutError` 无调用点 | `respConn` 携带实际生效 `timeout`（`resp.go:44/48`），`send`/`flush`/`readReply` 统一过 `classifyTimeout`（`resp.go:62`）→ `timeoutError` |
| TCP 建连超时 | 落入「连接 Redis %s 失败: dial tcp … i/o timeout」 | `isTimeoutError(err)` 命中 → `timeoutError(connectTimeout, err)`（`resp.go:236`）；非超时失败文案不变 |
| `AUTH` / `SELECT` 超时 | 被「Redis 认证失败: …」「选择数据库 N 失败: …」包掉超时归因 | 超时错误原样透传 `timeoutError`（`resp.go:250/264`）；协议/权限错误文案不变 |
| 错误结构 | `OpError{Code, Message}` 无 Unwrap | 新增未导出 `cause` + `Unwrap()`（`errors.go:25`），`errors.Is/As` 可穿透 |
| 文案 | `操作超时（%s），已断开 Redis 连接`（无调用者） | 同上 + 可操作提示（网络 / Redis 负载 / 调大实例 `timeout_s`）+ 底层错误原文 |

## 2. before / after 实测文案

before（父提交真实超时实测，task-126 报告）：

```text
INFO 失败: read tcp 127.0.0.1:44704->127.0.0.1:38011: i/o timeout
```

after（本提交真实超时实测）：

```text
操作超时（1s），已断开 Redis 连接；请检查网络连通性与 Redis 负载，或调大实例配置项 timeout_s 后重试（底层错误: read tcp 127.0.0.1:55180->127.0.0.1:43135: i/o timeout）
```

- 时长取自**实际生效**的实例 `timeout_s`（本次 `1s`），不是客户端默认 5s。
- 文案保留原生 `i/o timeout`（不吞底错），同时 `errors.Is` 可检底层 `os.ErrDeadlineExceeded`。

## 3. 测试

新增 `internal/redisop/timeout_error_test.go`：

| 用例 | 覆盖 | 断言 |
| --- | --- | --- |
| `TestTimeoutErrorUnifiedMessage` | 假连接固定返回 `os.ErrDeadlineExceeded`，`conn.do("INFO")` | `*OpError` + `E_UPSTREAM` + `操作超时（2s）` + `已断开 Redis 连接` + `timeout_s` + `errors.Is(os.ErrDeadlineExceeded)` |
| `TestClientInfoTimeoutMessage` | 真实 TCP 静默上游（收 INFO 不回复），实例 `timeout_s=1` | 真实 deadline 到点返回统一文案（`操作超时（1s）`）；耗时 ∈ [1s, 3s]；底错可 `errors.Is` |
| `TestClientConnectionRefused`（扩充） | 关闭端口的普通连接失败 | 文案仍含「连接 Redis」「失败」，不含「操作超时」 |

`tests/fault/real_timeout_test.go`（仅文案断言，其余取证一条未动）：把旧的「INFO 失败」断言替换为 `操作超时（1s）` + `已断开 Redis 连接` + `timeout_s` 三条更严断言，保留原生 `i/o timeout`、无结果体、1s≤耗时<5s、替身存活、上游读到 EOF、`Kill+Wait` 后 `ESRCH` 全部断言。

命令与退出码（均带 `GOWORK=off GOCACHE=/tmp/gocache-redis2 GOTMPDIR=/tmp/gotmp-redis2`）：

| 命令 | 退出码 | 结果摘要 |
| --- | --- | --- |
| `gofmt -l .` | 0（无输出） | 格式 clean |
| `go vet ./...` | 0 | 无告警 |
| `go test -count=1 ./...` | 0 | 6 包全 `ok`（根 / plugincfg / redisop / boundary / e2e / fault） |
| `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | 0 | 5 个真实用例 PASS（timeout / cgroup / container / ENOSPC / SIGKILL）；2 个替身用例按设计 SKIP |

真实超时原始证据（`-v` 输出节选）：

```text
--- PASS: TestRealTimeoutReadableFailure (1.02s)
real_timeout_test.go:190: 真实超时证据：慢上游真实子进程 pid=612465，读完 INFO 后延迟 5s 回复；生产 timeout_s=1s 在 1s 到点返回 E_UPSTREAM（"操作超时（1s），已断开 Redis 连接；请检查网络连通性与 Redis 负载，或调大实例配置项 timeout_s 后重试（底层错误: read tcp 127.0.0.1:55180->127.0.0.1:43135: i/o timeout）"）；返回时上游仍存活且未回复；替身随后观察到客户端断开（read-returned: EOF）；Kill+Wait 后 kill(pid,0)=ESRCH

ok  github.com/pengtang1024/kore-plugin-redis/tests/fault  1.690s
```

## 4. dist（两次同 sha）

```text
DIST1_EXIT=0 SHA1=08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254
DIST2_EXIT=0 SHA2=08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254
DIST_SHA_EQUAL=YES
```

- 产物：`dist/redis-0.6.2.tar.gz`（1521307 字节）+ `.sha256`；包内 `info.json`：`version=0.6.2`、`size_bytes=1521309`（与包体偏差 2 字节，`make dist` 收敛口径 ≤2）。
- `cd dist && sha256sum -c redis-0.6.2.tar.gz.sha256` → `redis-0.6.2.tar.gz: OK`。
- `bin/`、`dist/` 在 `.gitignore` 中，dist 产物不入库（写域也不含它们）。

## 5. 提交与写域

```text
bb6a714ee6366cc6a3802783ff7bfc7aef530fcc  [agent:redis-timeout-msg] fix(redisop): 统一超时文案并接线 timeoutError
  CHANGELOG.md
  info.json
  internal/redisop/client_test.go
  internal/redisop/errors.go
  internal/redisop/resp.go
  internal/redisop/resp_test.go
  internal/redisop/timeout_error_test.go   (new)
  manifest.json
  tests/fault/real_timeout_test.go
```

`git status --short` 提交后为空；未 push、未 amend、未 `git add .`（逐文件显式 add）、`git commit -s` 带 DCO。

## 6. 残余（如实披露）

1. **消息层不再区分「建连超时」与「命令超时」**：两者同为统一文案（任务要求统一出口）。真实用例靠「命令已到达上游（`received` 标志）+ 1s≤耗时<5s + 返还时上游存活 + 上游读到 EOF」证明命令级超时，断言强度未降低；但运维仅看文案无法区分这两类，需结合实例地址与现象判断。
2. **合成故障 `FaultTimeout` 未接线**：`classify()` 仍返回「调用超时: …」（`call.go:183`）。它是测试注入的 `FaultError`，无真实生效时长可填；本次只统一真实 RESP/网络超时路径，未改合成注入语义（既有合成用例与断言未放宽）。
3. **超时文案含底层原文**：网络错误原文（`read tcp <local>-><remote>: i/o timeout`）会进入对外 message。已确认不含口令（口令只走 `AUTH` 且失败文案经 `sanitizeSecrets`）；如后续要求「文案不得含内网地址」需另立卡脱敏。
4. **deadline 仍是连接级绝对截止**（既有行为）：一次短连接上的多轮 SCAN/pipeline 共享同一 `SetDeadline`，未改为每命令刷新；本次未触碰该语义。
5. **README / CONTRIBUTING / docs/wiki 仍写 0.6.1**：不在本卡写域，未改；版本一致性以 `info.json` / `manifest.json` 为准（`capability_consistency_test` 已断言二者同步）。
6. **本报告在 `kore` 协调仓为未跟踪文件**（`.agents/verify/` 整体未入库），不进入 `kore-plugin-redis` 提交。
