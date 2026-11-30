# task-83：WAF P1 / L7 故障语义用例（fault 套件补 B3 缺口）

> owner：`waf-fault-p1`（执行 agent）
> 日期：2026-12-01
> 被测仓：`kore-plugin-waf` 分支 `develop`，提交 `34e10990f72242a42f3489b39d47fddb523b2608`（`[agent:waf-fault-p1]`，3 文件，+749）
> 依据：任务卡 task-83；审计 `.agents/verify/waf-grading-audit.md` §7.1 B3（fault 套件只覆盖 status/rules/logs/toggle，L7/P1 失败面不在判据 ①② 套件内）
> 执行契约：断言失败语义（错误码 + reverted/config_valid/verified + 文件还原 + reload 次数 + 调用尾部），不写只跑通的空壳；用例在 `tests/fault/` 包内，随 `go test ./...` 执行。
> 边界：只改 `kore-plugin-waf/tests/fault/**` 与本文件；未改实现、未改评分/CI；未 push、未 amend、未 `git add .`。

## 0. 总评

| 项 | 结论 |
| --- | --- |
| 总评 | **PASS**——B3 点名的 P1/L7 故障面已进入 fault 套件，失败语义全部有断言 |
| 新增用例 | 5 个顶层 Test / 12 个子用例 / **17 RUN** |
| 套件总量 | **39 RUN**（既有 22 + 新增 17），0 FAIL、0 SKIP |
| 关键命令 | fault 包 exit 0；`go test ./...` exit 0；`make check` exit 0 |
| 代码提交 | `kore-plugin-waf` `34e10990f72242a42f3489b39d47fddb523b2608` |
| 写域 | `kore-plugin-waf/tests/fault/{p1_l7_helper_test.go,p1_fault_test.go,l7_fault_test.go}` + 本文件 |

> 一句话：P1 启用五类故障（runner 崩溃 / 通道断开 / 写盘失败 / `nginx -t` 失败 / `nginx -T` 覆盖度失败）都验证「两文件逐字还原 + reverted/config_valid/verified 正确 + 不 reload」；P1 关闭失败验证写回；L7 启用 reload 失败验证还原旧片段；P1 状态通道故障验证降级不崩。

## 1. B3 缺口与本次闭环

`waf-grading-audit.md` §7.1 B3 原文事实：`tests/fault/helper_test.go:107-116` 的 `methods` 只含 `waf.status` / `waf.rules` / `waf.logs` / `waf.toggle`；`assertFault` 只对这 4 个方法注入错误码，L7/P1 的失败面仅靠 `internal/wafop/l7_test.go` / `p1_test.go` 单测与真机 E2E，不在判据 ① ② 的套件里。

本次不复制单测：fault 套件新增的是**端到端失败语义**——有状态宿主环境（受控写/删真实落内存文件系统）+ 可注入的门失败，断言的是「失败后宿主处于什么状态」，而不是单个函数的返回值。

## 2. L7 / P1 故障面映射

文件与行号均指 `kore-plugin-waf` 提交 `34e1099`。

| P1/L7 故障面 | 用例（文件:行） | 注入方式 | 断言要点 |
| --- | --- | --- | --- |
| P1 启用 runner 崩溃（`nginx -t` 被信号 9 终止） | `tests/fault/p1_fault_test.go:38` | `crashFirst[nginx-test] = FaultKill`（单次，回滚复核可恢复） | `E_UPSTREAM`、message 含「信号 9」；两文件逐字还原旧内容；`reverted=true / config_valid=true / verified=false`；reload 0 次 |
| P1 启用通道断开（写执行面时内核通道拒绝） | `tests/fault/p1_fault_test.go:47` | `writeFirstErrs[waf-p1-server-write] = ChannelError{E_NEED_ROOT}` | `E_NEED_ROOT`、message 含「root-action 通道已断开」；两文件逐字还原；三字段正确；reload 0 次 |
| P1 启用写盘失败（执行面落盘磁盘满） | `tests/fault/p1_fault_test.go:59` | `writeFirstErrs[waf-p1-server-write] = FaultDisk` | `E_INTERNAL`、message 含「磁盘满」；两文件逐字还原；三字段正确；reload 0 次 |
| P1 启用 `nginx -t` 失败 | `tests/fault/p1_fault_test.go:68` | `failFirst[nginx-test] = exit 1` + stderr `unknown directive` | `E_UPSTREAM`、message 含 stderr 首行；两文件逐字还原；`config_valid=true`（回滚后 `-t` 通过）；reload 0 次 |
| P1 启用 `nginx -T` 覆盖度失败（2 个 server 仅 1 个 include） | `tests/fault/p1_fault_test.go:77` | dump fixture `2/1`（两 marker 在位、map 唯一） | `E_UNSUPPORTED`、message 含「覆盖度不足」；coverage 明细 `expected=2 actual=1 matched=false`；两文件逐字还原；三字段正确；reload 0 次 |
| P1 关闭失败（删两文件后 `nginx -t` 失败） | `tests/fault/p1_fault_test.go:157` | `failFirst[nginx-test] = exit 1` | `E_UPSTREAM`；两文件写回旧内容（步骤含「写回操作前的」）；`reverted=true / config_valid=true / verified=false`；reload 0 次 |
| P1 关闭失败（`nginx -s reload` 失败） | `tests/fault/p1_fault_test.go:166` | dump 两 marker 已消失 + `failFirst[nginx-reload] = exit 1` | `E_UPSTREAM`；两文件写回旧内容；三字段正确；只允许第 4 道门那 1 次 reload 尝试 |
| L7 CC 启用中 reload 失败 | `tests/fault/l7_fault_test.go:16` | 预置旧片段 + `failFirst[nginx-reload] = exit 1` | `E_UPSTREAM`、message 含「reload 失败」；`rolled_back=true`；片段逐字还原旧内容（首次写新、回滚写旧，共 2 次写）；reload 1 次 |
| P1 状态根通道执行失败 | `tests/fault/p1_fault_test.go:235` | `runErr = FaultKill`（runner 崩溃） | 不返回协议错误；`error_code=E_NEED_ROOT`；`enabled=false / config_valid=false`；`available=true`；summary 含「nginx -T 无法执行」 |
| P1 状态片段读取失败 | `tests/fault/p1_fault_test.go:260` | `statErrs[P1MapsPath] = fs.ErrPermission` | 不返回协议错误；`rules_error` 含「声明面读取失败」；hint 非空；`enabled=false` |
| P1 状态根通道缺失 | `tests/fault/p1_fault_test.go:284` | 不注入 `L7Channel` | 不返回协议错误；`error_code=E_NEED_ROOT`；`available=false`；summary 含「缺少 root-action 通道」 |
| 反证：无故障正例 | `tests/fault/p1_fault_test.go:308` / `:334` | 无注入 | P1 / L7 启用均成功：`applied/enabled/verified/config_valid=true`、`reverted/rolled_back=false`、文件含 marker——防止「把启用改坏」让失败断言假通过 |

公共夹具：`tests/fault/p1_l7_helper_test.go`（有状态 `p1FaultEnv:30`、通道 `p1FaultChannel:105`、dump fixture `p1FaultDump:180`、失败三字段解码 `decodeP1Failure:266`、reload 计数 `requireReloadCount:282`、调用尾部断言 `requireCallTail:296`、文件逐字比对 `requireFileContent:310`）。

## 3. 用例数与 RUN

| 顶层 Test | 子用例 | RUN |
| --- | ---: | ---: |
| `TestP1EnableFaultRollback` | 5 | 6 |
| `TestP1DisableFaultWritesBack` | 2 | 3 |
| `TestP1StatusChannelFailureDegraded` | 3 | 4 |
| `TestL7EnableReloadFaultRestoresPreviousFragment` | 0 | 1 |
| `TestP1L7FaultSanityNoFault` | 2 | 3 |
| **新增合计** | **12** | **17** |

套件 `-v` 实测 `^=== RUN` 共 **39** 行（既有 22 + 新增 17），`--- FAIL` 0 行，无 `t.Skip`。

## 4. 命令与退出码（实跑）

工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-waf`；`go version go1.26.8 linux/amd64`。

| # | 命令 | 退出码 |
| --- | --- | ---: |
| 1 | `mkdir -p /tmp/gotmp-b3 /tmp/gocache-b3`（GOTMPDIR 不存在时 go 会先报 `creating work dir`，不是测试失败） | 0 |
| 2 | `GOWORK=off GOCACHE=/tmp/gocache-b3 GOTMPDIR=/tmp/gotmp-b3 go test -count=1 ./tests/fault/...` | **0** |
| 3 | `GOWORK=off GOCACHE=/tmp/gocache-b3 GOTMPDIR=/tmp/gotmp-b3 go test -count=1 -v ./tests/fault/...`（计数用） | **0** |
| 4 | `go test ./...` | **0** |
| 5 | `make check`（gofmt → `GOWORK=off go vet ./...` → `GOWORK=off go test -timeout 200s ./...` → race 段） | **0** |

命令 2 实际输出：`ok github.com/pengtang1024/kore-plugin-waf/tests/fault 0.004s`；命令 4 六个包全 `ok`（含 `tests/e2e` 0.469s）。

## 5. 写域与提交

| 仓 | 文件 | 状态 |
| --- | --- | --- |
| `kore-plugin-waf` | `tests/fault/p1_l7_helper_test.go`（新增） | 已提交 |
| `kore-plugin-waf` | `tests/fault/p1_fault_test.go`（新增） | 已提交 |
| `kore-plugin-waf` | `tests/fault/l7_fault_test.go`（新增） | 已提交 |
| `kore` | `.agents/verify/waf-fault-p1.md`（本文件） | 单独一笔提交，仅本文件 |

- 代码提交：`34e10990f72242a42f3489b39d47fddb523b2608`，message `[agent:waf-fault-p1] test(fault): 新增 P1/L7 故障语义用例（task-83）`，`Signed-off-by` 已附。
- 提交前 `git status --porcelain` 只有上述 3 个新文件；提交后工作区干净；未 push。
- 测试未依赖 `kore` 仓改动：只 import `kore/pkg/pluginapi`（既有依赖 `v0.1.5`）。

## 6. 残余风险与观察（非阻断）

1. **合成注入，不是物理故障**：与既有 fault 套件同口径（`production-claim-audit.md:17` / B1），`FaultKill`/`FaultDisk` 是内存错误注入，不产生真实 SIGKILL / ENOSPC / supervisor 退避重启证据。本条不改变 ② 的既有「门禁口径满足 / 字面口径不满足」结论。
2. **写失败注入是单次**（`writeFirstErrs`）：为了让「回滚写回旧内容」可观察，注入只在第一次写失败、回滚重试成功；**持续通道故障导致 `reverted=false`** 的路径本次未在 fault 套件断言（实现里由 `p1RestoreFile` 返回 false 表达），如需门禁级覆盖应另卡补「回滚自身失败」用例。
3. **`p1Status` 的 hint 会被覆盖**：当 `pair=none` 且 `nginx -T` 可执行时，读取失败的具体 hint 会被 `p1StatusHint` 的通用下一步覆盖，失败原因保留在 `rules_error`（本报告 §2 第 10 行按实际行为断言，未掩盖）。若产品要求 hint 也保留读取失败，需改 `p1Status`（属实现写域，本卡未动）。
4. **L7 其它失败面未新增**：本卡按任务只覆盖 L7 启用中 reload 失败；L7 启用的 `-t`/`-T`/marker 失败仍由 `internal/wafop/l7_test.go` 覆盖（`TestL7EnableNginxTestFailureRollsBackNoPrevious`、`TestL7EnableReloadFailureRollsBack` 等），L7 关闭失败写回与 L7 status 通道降级未纳入 fault 套件。
5. **dump 是 fixture**：`p1FaultDump` 复刻 `nginx -T` 的段头 / map / include 行形态（含 task-63 真机事实「同一 .inc 只输出一段」），但不替代真机 nginx 验证；真机侧证据仍以既有 E2E 报告为准。
