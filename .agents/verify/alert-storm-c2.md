# ADR-0077 C2 证据：稳定告警 title + 合并保留 seen

> 执行者：alert-dedup-impl（implementer）· 日期：2026-12-12 · 写域：`internal/core/store/{alerts.go,alerts_test.go}`、本证据文件
> 裁决依据：`docs/DECISIONS/0077-alert-storm-design.md` §1.4（选 B：title 去数值 + 合并不重置 seen）；
> 任务卡：`.agents/LOG/DISPATCH.md` 2026-12-12 C2 行；`docs/DESIGN-ALERT-STORM.md` §1 C2 行 / §6 C2 行。

## 1. 代码改动（file:line）

| 位置 | 改动 |
| --- | --- |
| `internal/core/store/alerts.go:151-154` | `mergeAlertCounted` 命中分支删掉 `rec.Seen = false`，改为 `count+=n` + `detail` 取最新 + 保留原 `rec.Seen`；仅写入新键（`:156-158`）时 `Seen=false` |
| `internal/core/store/alerts.go:16-17,82-84,120-128` | 三处注释同步新语义（ADR-0077 §1.4），并注明 capability.denied 突发合并同走此路径 |

稳定 title 的生产侧（数值移入 detail）属 C1 写域，本卡未碰 `internal/core/httpapi/**` / `internal/core/supervisor/**` / `cmd/**`。

## 2. 测试清单与关键断言（file:line）

| 测试 | 关键断言 |
| --- | --- |
| `TestPutAlertDedupMerge`（`alerts_test.go:52-78`） | 改写旧语义：先 `MarkAlertSeen`，窗口内同签名再写 → `count=2`、`Seen` 保持 true、detail 取最新、key 改写（`:71`）；未读数仍为 0（`:75`，原来断言 1，按 ADR-0077 §1.4 改） |
| `TestPutAlertStableTitleNumericDetailMerge`（`:83-105`，新增） | 稳定 title（`"插件连续启动失败"`，不含易变数字）下 detail 从 `restarts=17` 变 `restarts=18` → 仍命中 5 分钟合并、`count=2`、`Seen` 保持 true、detail 取最新、不新建记录（`:98,:102`） |
| `TestPutAlertCountedDenyBurstKeepsSeen`（`:111-149`，新增） | `capability.denied` 突发合并同走 `PutAlertCounted` / `mergeAlertCounted`：新建 n=10 未读（`:118`）→ 标记已读 → 窗口内 n=5 合并为 `count=15`、`Seen` 保持 true（`:129`）→ 未读仍 0（`:133`）→ 窗口外 n=2 新记录未读、红点回归（`:142,:146`）。ADR-0077 §1.4 / §4 登记的预期语义变化 |
| `TestPutAlertMergeWindowExpiry`（`:153-180`） | 旧记录已读后，窗口外同签名新记录 `Seen=false`、count=1（`:167`）；列表首条未读、次条保持已读、未读总数 1（`:177`） |
| `TestPutAlertDifferentTitleOrSource`（`:184-199`） | 不同 title/source 各成一条且三条均未读（`:196`） |
| `TestAlertsTrimToMax`（`:203-230`） | 原逻辑未改：500 条上限裁剪回归面保持不红（`:221`）；编号只为制造不同签名，稳定 title 口径由 C1 调用方负责（注释 `:201-202`） |
| `TestMarkAlertSeen`（`:233-249`）、`TestPutAlertInvalid`（`:252-270`）、`TestPutAlertAndListDesc`（`:24-48`）、`TestListAlertsSeverityFilter`（`:273-288`） | 未改断言，保持原回归面 |

## 3. 验证状态（按 lead 2026-12-12 纠正指令）

**本卡未执行构建/测试（遵循工作区 AGENTS.md 测试须在 VM 内执行的规则），代码与测试用例已就位，待 C5 verifier 在 VM 内复验。**

原任务卡的「本机 go 工具链可用则跑」已被 lead 明确作废；本卡不在宿主机跑任何 `go test` / `go build` / `go vet` / `make`。下列命令仅为**待复验命令原文**，本卡未执行、故无退出码与关键输出，verifier 须在 VM 内实跑后填入：

```bash
go test -count=1 ./internal/core/store/...
go test -count=1 -run 'Alert' ./internal/core/store/...
```

期望覆盖：①同签名 `count+=n` 且 `Seen` 保持 true；②窗口外新记录 `Seen=false`；③数值变化（不同 detail、稳定 title）命中合并；④500 条裁剪回归不红；⑤`capability.denied` 合并语义变化有测试。

### 已实际执行过的命令（均非构建/测试/门禁，如实披露）

| 命令原文 | 退出码 | 关键输出 |
| --- | --- | --- |
| `go version 2>&1` | 0 | `go version go1.26.8 linux/amd64`（收到 lead 纠正前的工具链探测，**未**执行任何 go test/build/vet/make） |
| `git status --short -- internal/core/store/alerts.go internal/core/store/alerts_test.go .agents/verify/alert-storm-c2.md` | 0 | 空输出：开工前三个目标文件均无他人未提交改动（证据文件当时尚不存在） |
| `virsh list --all 2>&1 \| head -10` | 0 | `tiny10-live` / `win11-live` 两台 VM 均「关闭」——供 lead/verifier 安排 VM 复验参考 |

## 4. 运行态声明

**本轮是否改动过主实例的运行态配置：否。** 未碰 `.kore-local*` / `bin/kored` / 8787 / 主实例 state.db / 宿主；无隔离实例启动、无服务重启。

## 5. 不确定点

- 本卡未实跑测试，测试是否全绿与是否存在编译错误均**未验证**，由 C5 verifier 在 VM 内独立复验；实现者只做了静态回读复核（大括号配平、断言方向、import 未变）。
- `internal/core/store/deny_opt_test.go::TestPutAlertCountedSingleTransaction` 已有 count/detail 断言但不含 Seen 断言；该文件不在本卡写域，未改，由 C5 复跑确认其仍绿。
- `docs/DATA-MODEL.md:179` 的「合并即 seen 归 false」契约由 C4 同步（本卡按写域未碰文档）。
