# task-105 journal 搜索 flake 修复验收（kore-plugin-logs）

- 日期：2026-12-01
- 任务：修 `TestJournalSource` 环境性 flake（3.9 GiB 系统 journal × 15s 搜索超时）
- 写域：`kore-plugin-logs/internal/logic/**`、`kore/.agents/verify/journal-flake.md`
- 口径：不改生产默认行为、不放宽断言、不把超时常量当解

## 1. 根因

`TestJournalSource` 的 search 步骤经 `Registry.Search` → `searchJournal` 调用
`journalctl -q --no-pager --output=short-iso --case-sensitive=no --grep=<token>`，
**未限定时间窗口**，会从 journal 起点全量扫描。本机 journal 已达 3.9 GiB
（`journalctl --disk-usage`），全量 `--grep` 实测 14.54s / 14.77s / 15.91s，
与代码内的 `journalSearchTimeout = 15s` 正面相撞，是否超时取决于 journal 缓存与机器负载。

修复前同一验收命令的基线（本任务实测）：

```
$ GOWORK=off GOCACHE=/tmp/gocache-journal GOTMPDIR=/tmp/gotmp-journal \
    go test -count=1 -run '^TestJournalSource$' -v ./internal/logic
    journal_test.go:71: Search 意外错误: E_UPSTREAM: journalctl 查询超时
--- FAIL: TestJournalSource (15.02s)
```

tail 步骤（`journalctl -n 5`）本身很快，不是 flake 来源；只有 search 的全量扫描相撞。

## 2. 修法

只加**测试侧**注入点，生产默认路径零改动：

1. `logic.SearchRequest` 增加非导出字段 `since time.Time`（`internal/logic/types.go`）：
   仅同包测试可设置；生产入口 `parseSearchParams`（package main）不设置，JSON 入参不可达。
2. `searchJournal(keyword, limit, since)`（`internal/logic/journal.go`）把参数构造抽成
   `journalSearchArgs(keyword, since)`：`since` 为零值时**不追加** `--since`，参数序列与
   修复前完全一致；非零（测试注入）时在最前追加 `--since=<RFC3339>`。
3. `TestJournalSource` 用最新 tail 条目的行首时间回推 2 分钟作为 `since` 下界，只扫描
   该窗口；`Count > 0`、`Matches[0].LineNo/Text` 断言原样保留，未放宽。
4. 新增 `TestJournalSearchArgs` 锁定参数契约：生产默认（零值）不得带 `--since`，
   注入时追加 `--since`，关键词仍按字面 `QuoteMeta` 转义。

未修改：`journalSearchTimeout = 15s`、其他超时常量、任何生产默认参数、任何门禁/评分资产。

## 3. 验证结果

### 3.1 `TestJournalSource` 连跑 5 次

命令（每次独立 `-count=1`）：

```
GOWORK=off GOCACHE=/tmp/gocache-journal GOTMPDIR=/tmp/gotmp-journal \
  go test -count=1 -run '^TestJournalSource$' -v ./internal/logic
```

| 轮次 | 退出码 | 结果 |
| --- | --- | --- |
| run1 | 0 | PASS 0.04s |
| run2 | 0 | PASS 0.06s |
| run3 | 0 | PASS 0.04s |
| run4 | 0 | PASS 0.05s |
| run5 | 0 | PASS 0.09s |

修复前 15.02s 超时 → 修复后窗口扫描 0.04–0.09s，5/5 exit 0。

### 3.2 全量门禁

```
$ GOWORK=off GOCACHE=/tmp/gocache-journal GOTMPDIR=/tmp/gotmp-journal go test -count=1 ./...
ok  github.com/pengtang1024/kore-plugin-logs                     0.026s
ok  github.com/pengtang1024/kore-plugin-logs/internal/logic      0.754s
ok  github.com/pengtang1024/kore-plugin-logs/internal/plugincfg  0.015s
ok  github.com/pengtang1024/kore-plugin-logs/tests/boundary      0.120s
ok  github.com/pengtang1024/kore-plugin-logs/tests/e2e           0.245s
ok  github.com/pengtang1024/kore-plugin-logs/tests/fault         0.044s
full-test-rc=0

$ go vet ./...                                    # rc=0
$ gofmt -l .                                      # 无输出
```

## 4. 提交

| 仓 | 分支 | commit | 文件 | 说明 |
| --- | --- | --- | --- | --- |
| kore-plugin-logs | `develop` | `9c67bbd6167c122e44e1d49206525862b3cd52f7` | internal/logic/{journal.go,journal_test.go,search.go,types.go} | `[agent:journal-flake] fix(logic): journal 搜索用例注入 since 窗口，消除全量扫描 flake`（`-s` DCO） |

- 精确 `git add` 4 个文件；未 push / 未 amend / 未 `git add .`；提交后工作区 clean。
- kore 仓本报告：`[agent:journal-flake] docs(verify): task-105 journal 搜索 flake 验收报告`（仅本文件）。

## 5. 残余风险

1. **仍是 Tier B 环境依赖用例**：无 `journalctl`、journal 不可读/为空、最新条目时间戳不可解析时
   跳过 search 断言（沿用既有 skip 语义，新增一条时间解析 skip，附原因）。
2. **关键词口径**：token 取自整行最长 ASCII 词，而 `journalctl --grep` 只匹配 MESSAGE 字段；
   若最长词只出现在 hostname/unit 字段会无命中。对最近 30 条 journal 行抽样 0 未命中，
   属既有测试口径，本任务未扩大改动。
3. **生产默认行为按要求不变**：`logs.search` 对 journal 仍是无 `--since` 的全量扫描 + 15s 超时；
   3.9 GiB journal 下生产搜索仍可能超时，属产品层待单独评估，不在本任务范围。
4. 测试注入点是 `SearchRequest` 的非导出字段，只有 `package logic` 内测试可设置；
   生产 JSON 入参与 package main 均不可达。
