# logs.search 协议入参 since（task-110）

> 首行归属：`[agent:log-since]`｜插件仓：`kore-plugin-logs`｜代码提交：`5e473483d6d92547c3f792c833f8e7b024129e97`
> 结论先行：`logs.search` 新增协议入参 `since`（RFC3339，可空）并透传 `logic.SearchRequest`；
> 显式 `since` 优先于 `KORE_LOG_SEARCH_WINDOW` 与默认 7 天窗口，非法值返回可读 `E_INVALID`，
> 不传沿用默认窗口；`tail` / `aggregate` 未改动。全量 `go test ./...` 与 `go vet ./...` 全绿。

## 1. 契约

| 维度 | 值 | 位置 |
| --- | --- | --- |
| 协议入参 | `searchParams.since`（string，可空，JSON `since`） | `kore-plugin-logs/methods.go:232-240`（`Since` 在 239） |
| 透传 | `parseSearchParams` 原样写入 `logic.SearchRequest.Since` | `methods.go:319-335`（透传在 327） |
| 类型 | `SearchRequest.Since string`（与 `TailRequest` / `AggregateRequest` 同形，替换原包内 `since time.Time`） | `internal/logic/types.go:91-102` |
| 校验 | `logic.parseSince`：`time.Parse(time.RFC3339Nano)`；非法返回 `E_INVALID` + `since 必须是 RFC3339 时间，例如 2026-11-22T10:00:00Z` | `internal/logic/search.go:36-40`、`internal/logic/types.go:377-387` |
| 优先级 | 显式 `since` > `KORE_LOG_SEARCH_WINDOW`（1h–720h）> 默认 `168h`（最近 7 天） | `internal/logic/searchwindow.go:85-126`（逻辑未改，接入口改用解析后的值） |
| 生效范围 | 仅 journal 来源把 `since` 作为 `journalctl --since` 下界；file 来源忽略该时间过滤，仍整文件分块扫描 | `internal/logic/search.go:50-54` |
| 响应披露 | journal 来源带 `window` / `window_source`（`default`/`env`/`since`）/ `since`（UTC RFC3339）/ `note` | `internal/logic/searchwindow.go:154-159` |
| 未改动 | `logs.tail` / `logs.aggregate` / `journalSearchArgs` 语义与参数级断言未改 | 本提交 diff 不包含相关文件 |

- 空串 = 未显式给下界：走 `KORE_LOG_SEARCH_WINDOW`，未配置则默认 168h；不产生 WARN。
- 非法值先于来源查找校验：即使 journalctl 不可用也能拿到可读 `E_INVALID`（用例断言不启动 journalctl）。
- 文件来源收到合法 `since` 时只校验合法性、不做时间过滤——保持 task-108 的「file 来源整文件扫描」口径不变。

## 2. info.json 参数声明

**无声明可同步，故 `info.json` 未改。** 依据：`kore/docs/PLUGIN-PROTOCOL.md` §3.1 的 info.json 字段表只声明
`id`/`name`/`version`/`protocol`/`requires_kore`/`lifecycle`/`entry`/`capabilities`/`method_capabilities`/
`resources`/`triggers`/`depends_on`/`conflicts`/`scenario_tags`/`size_bytes`/`depth_level` 等元数据，
**不存在按方法声明入参 params 的字段**；`logs.search` 的调用能力已在 `info.json:25` 以
`"logs.search": "system:read"` 声明，本次入参新增不改变能力要求。

## 3. 测试

| 用例 | 锁定的行为 | 位置 |
| --- | --- | --- |
| `TestLogsSearchSincePassThrough` | 合法 `since` 原样透传进 `logic.SearchRequest.Since`；不传时为空串（默认窗口入口） | `methods_test.go:134-155` |
| `TestLogsInvalidParams/search since 非法` | 协议调用 `logs.search` + `since:"yesterday"` → `E_INVALID`，message 含 `since 必须是 RFC3339` | `methods_test.go:168` |
| `TestSearchJournalSinceWins` | 环境变量 `KORE_LOG_SEARCH_WINDOW=24h` 时显式 `since` 仍优先：`window_source=since`、`window=""`、响应 `since` 等于入参，且替身 journalctl 实收 `--since=<显式值>` | `internal/logic/searchwindow_test.go:334-349` |
| `TestSearchJournalDefaultWindowFromProtocol` | 不传 `since`：`window=168h0m0s`、`window_source=default`、响应下界非空且 ≈ now-168h，journalctl 参数带 `--since` | `internal/logic/searchwindow_test.go:351-372` |
| `TestSearchSinceInvalidProtocol` | journal 来源 + 非法 `since` → `E_INVALID`，且 journalctl 未被启动（无参数记录文件） | `internal/logic/searchwindow_test.go:374-385` |
| `TestSearchFileSourceIgnoresSince` | file 来源 + 合法 `since`：照常命中、无窗口字段，整文件扫描语义不变 | `internal/logic/searchwindow_test.go:387-394` |
| 既有 `TestJournalSource` | 测试注入窗口从 `since time.Time` 改为 `Since` RFC3339 文本，断言未放宽 | `internal/logic/journal_test.go:81` |

说明：

- journal 用例使用临时目录里的 `journalctl` 替身脚本（置 PATH 最前，记录 argv 后输出一行固定内容），
  **不读取真实 journal、不依赖宿主是否安装 journalctl**；Windows 下该用例显式 `t.Skip`（仓库 CI 为 Linux）。
- 未改动 `tests/e2e/`、`tests/boundary/`、`tests/fault/` 任何断言；未为过关放宽既有断言。
- 三条任务要求分别由：`TestSearchJournalSinceWins`（since 优先）、`TestSearchSinceInvalidProtocol` +
  `TestLogsInvalidParams`（非法 E_INVALID）、`TestSearchJournalDefaultWindowFromProtocol`（不传默认窗口）锁定。

## 4. 验收命令与退出码（HEAD=5e47348）

```text
$ GOWORK=off GOCACHE=/tmp/gocache-logsince GOTMPDIR=/tmp/gotmp-logsince go test -count=1 ./...
ok  	github.com/pengtang1024/kore-plugin-logs	0.023s
ok  	github.com/pengtang1024/kore-plugin-logs/internal/logic	0.714s
ok  	github.com/pengtang1024/kore-plugin-logs/internal/plugincfg	0.008s
ok  	github.com/pengtang1024/kore-plugin-logs/tests/boundary	0.118s
ok  	github.com/pengtang1024/kore-plugin-logs/tests/e2e	0.239s
ok  	github.com/pengtang1024/kore-plugin-logs/tests/fault	0.036s
TEST_EXIT=0

$ GOWORK=off GOCACHE=/tmp/gocache-logsince GOTMPDIR=/tmp/gotmp-logsince go vet ./...
VET_EXIT=0

$ gofmt -l methods.go internal/logic/
（无输出，0 个文件需要格式化）

$ go test -count=1 -v -run 'TestSearchJournalSinceWins|TestSearchJournalDefaultWindowFromProtocol|TestSearchSinceInvalidProtocol|TestSearchFileSourceIgnoresSince|TestLogsSearchSincePassThrough|TestLogsInvalidParams' ./internal/logic/ ./
--- PASS: TestSearchJournalSinceWins (0.00s)
--- PASS: TestSearchJournalDefaultWindowFromProtocol (0.00s)
--- PASS: TestSearchSinceInvalidProtocol (0.00s)
--- PASS: TestSearchFileSourceIgnoresSince (0.00s)
--- PASS: TestLogsSearchSincePassThrough (0.00s)
--- PASS: TestLogsInvalidParams (0.00s)
```

## 5. 提交与写域

- 代码 + 测试 + README + CHANGELOG：`5e473483d6d92547c3f792c833f8e7b024129e97`
  `[agent:log-since] feat(logs): logs.search 新增 since 入参并透传 journal 搜索窗口`（8 文件，+144/−8）。
- 本验证文档提交：紧随其后的 `[agent:log-since]` 提交（`git log -1 --format=%H -- .agents/verify/log-since.md` 可查）。
- 未 push、未 amend、未 `git add .`；两个仓各只精确 add 本次文件。
- 写域核对与增补（**如实挂账**）：任务卡原始写域为 `methods.go` / `info.json（若需）` / `README.md` /
  `CHANGELOG.md` / 本报告。实现「since 透传」必须让 `logic.SearchRequest.since` 可被 `package main` 赋值，
  经 lead 明确授权（2026-12-01 消息）增补生产文件 `internal/logic/types.go`（`since time.Time` →
  `Since string`）与 `internal/logic/search.go`（`parseSince` 接入）；测试文件按被测对象就近增补
  `methods_test.go`、`internal/logic/searchwindow_test.go`、`internal/logic/journal_test.go`（仅一处字段名字面量）。
  除上述文件外无任何改动；`tail` / `aggregate` / `searchwindow.go` / `journal.go` 零改动。

## 6. 残余（如实挂账）

1. **file 来源的 `since` 只校验不过滤**：`logs.search` 对 file 来源保持整文件分块扫描，显式 `since` 不缩小扫描范围；
   若未来需要 file 级时间过滤，应另开任务并在 README 明确语义（避免与 journal 窗口混用）。
2. **`since` 解析口径**：复用 `parseSince` 的 `RFC3339Nano`（如 `2026-11-22T10:00:00Z`、可带小数秒），
   与 `logs.tail` 一致；纯日期 `2026-11-22` 判非法并返回 `E_INVALID`。
3. **显式 since 时响应 `window` 为空**：`window` 表示配置的窗口宽度，显式下界没有固定宽度，以下界字段
   `since` 披露，不虚构宽度（沿 task-108 口径）。
4. **默认窗口下界依赖进程时钟**：不传 `since` 时下界为 `now-168h`，测试以 2 分钟容差断言；
   跨机器时钟漂移不影响本仓行为（journalctl 由宿主时钟解释下界）。
5. **`info.json` 无参数声明字段**：协议 §3.1 不承载方法入参 schema，本次无需同步；参数文档以 README 为单一入口。
6. **写域增补**：`internal/logic/{types,search}.go` 两个生产文件超出任务卡原始写域，已获 lead 授权并在此记录；
   不存在未披露的越界改动。
