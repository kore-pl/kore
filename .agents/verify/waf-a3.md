# waf A3 文案修复 + 0.8.2 版本 bump（task-71）

- 仓：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-waf`（分支 `develop`）
- 门禁来源：`/home/pt/Work/GolandProjects/kore-pl/kore/scripts/usability-check.sh`（未改脚本）
- 判据（A3 原文，不放宽）：`invalid("…")` 字面量 **≥8 字且含「请/应/需/例/如」**；未登记 = `[FAIL]`，
  登记在 `usability-pending.txt` 的存量 = `[WARN]`
- 执行契约：只改文案与测试期望；**不加 pending 豁免**；版本必须 bump

## 1. 4 条文案 before / after

| # | 位置 | before（A3 判 FAIL） | after（可操作、含「请」） |
|---|---|---|---|
| 1 | `internal/wafop/validate.go:113` | `params 必须是 JSON 对象` | `请把 params 写成 JSON 对象，不要传数组、字符串或数字` |
| 2 | `internal/wafop/validate.go:118` | `params 解析失败: <原因>` | `请检查 params 的字段名与取值（解析失败: <原因>）` |
| 3 | `internal/wafop/validate.go:78` | `rule_id 不得包含控制字符` | `请去掉 rule_id 中的换行、制表符等控制字符后重试` |
| 4 | `internal/wafop/validate.go:47` | `缺少必填参数 mode，可选：on / detection / off` | `缺少必填参数 mode，请传 on / detection / off 之一` |

只动文案：校验分支、错误码（`E_INVALID`）、参数语义、调用顺序均未变；未改
`internal/wafop/toggle.go`（`observe / enforce / off` 变体属存量 WARN）、未改 pending 清单。

配套测试期望：`internal/wafop/validate_test.go` 新增 `TestInvalidMessagesActionable`，
对这 4 条运行时 message 断言「≥8 字且含 请/应/需/例/如 + `E_INVALID`」，把门禁判据锁进单测，
文案被改回不可操作时先红。

## 2. usability-check before / after

### before（修复前，`bash scripts/usability-check.sh`）

```text
[FAIL] A3 waf: internal/wafop/validate.go 文案不合格（<8字或缺请/应/需/例/如）: params 必须是 JSON 对象（超出登记条数 23，新增违规）
[FAIL] A3 waf: internal/wafop/validate.go 文案不合格（<8字或缺请/应/需/例/如）: params 解析失败: （超出登记条数 23，新增违规）
[FAIL] A3 waf: internal/wafop/validate.go 文案不合格（<8字或缺请/应/需/例/如）: rule_id 不得包含控制字符（超出登记条数 23，新增违规）
[FAIL] A3 waf: internal/wafop/validate.go 文案不合格（<8字或缺请/应/需/例/如）: 缺少必填参数 mode，可选：on / detection / off（超出登记条数 23，新增违规）
usability-check: 0 pass, 502 warn, 4 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）
[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限
EXIT=1
```

### after（修复后，同一脚本同机重跑）

```text
usability-check: 0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）
tab 计数（推荐提示，不影响判定）：8 hub / 20 tab，单 hub ≤6 / 全站 ≤24
EXIT=0
```

- `A3 waf` 共 23 行，**全部为 `[WARN] …（usability-pending.txt 存量豁免）`**，0 条 `[FAIL]`；
  `grep` 目标四条旧文案（`params 必须是 JSON 对象` / `params 解析失败: ` /
  `rule_id 不得包含控制字符` / `缺少必填参数 mode，可选：on / detection / off`）在 `A3 waf` 面**零命中**。
- 存量 WARN 未动：warn 总数 502 → 502 完全不变（`call.go` / `level.go` / `p1.go` / `ruleadmin.go` /
  `rulecalls.go` / `toggle.go` 的 22 条 + `validate.go:61` 的 `limit 不能为负数` 保持 WARN）。
- 未新增 pending 豁免：`A3 waf 23` 的登记数与修复后实测 23 条恰好相等，脚本未再提示下调。

## 3. Go 测试（退出码 0）

```text
$ mkdir -p /tmp/gocache-wa3 /tmp/gotmp-wa3
$ GOWORK=off GOCACHE=/tmp/gocache-wa3 GOTMPDIR=/tmp/gotmp-wa3 go test -count=1 ./...
ok  	github.com/pengtang1024/kore-plugin-waf	0.028s
ok  	github.com/pengtang1024/kore-plugin-waf/internal/plugincfg	0.015s
ok  	github.com/pengtang1024/kore-plugin-waf/internal/wafop	0.020s
ok  	github.com/pengtang1024/kore-plugin-waf/tests/boundary	0.012s
ok  	github.com/pengtang1024/kore-plugin-waf/tests/e2e	3.630s
ok  	github.com/pengtang1024/kore-plugin-waf/tests/fault	0.003s
EXIT=0
```

本仓门禁 `make check`（gofmt → vet → test → race）同样 EXIT=0：

```text
gofmt: clean
GOWORK=off go vet ./...
GOWORK=off go test -timeout 200s ./...      → 6 包全 ok
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
ok  	github.com/pengtang1024/kore-plugin-waf/tests/boundary	1.044s
EXIT=0
```

## 4. 版本与 dist 可复现

- `info.json` / `manifest.json`：`"version": "0.8.1"` → `"0.8.2"`（patch；`make dist` 的 manifest
  一致性检查通过）；`CHANGELOG.md` 新增 `## 0.8.2 — 2026-12-01`。
- `make dist` 连跑两次：

```text
RUN1 sha256=531bbc5bcc351c2edbbff106f690a1ea77e329b669373af5a27bea82189ba71f size=3002035
RUN2 sha256=531bbc5bcc351c2edbbff106f690a1ea77e329b669373af5a27bea82189ba71f size=3002035
BYTE-IDENTICAL: yes   sha_equal=yes size_equal=yes info_equal=yes
```

- 提交后（工作树 == HEAD）再跑一次 `make dist`，仍是
  `531bbc5bcc351c2edbbff106f690a1ea77e329b669373af5a27bea82189ba71f` / `3002035` 字节，
  且 `git status` 干净（`size_bytes` 已收敛成 `info.json` 里的固定点 3002035，dist 幂等）。
- 产物：`dist/waf-0.8.2.tar.gz` + `.sha256`（`dist/` 已 gitignore，不入库）。

## 5. 提交

```text
commit 1656db747f7e5ee1400d45a7eb253ccf1d296b81
[agent:waf-a3] fix(waf): 4 条 A3 文案可操作化 + 版本 0.8.2（task-71）
Signed-off-by: pengtang1024 <pengtang1024@qq.com>

 CHANGELOG.md                    | 19 +++++++++++++++++++
 info.json                       |  4 ++--
 internal/wafop/validate.go      |  8 ++++----
 internal/wafop/validate_test.go | 26 ++++++++++++++++++++++++++
 manifest.json                   |  2 +-
 5 files changed, 52 insertions(+), 7 deletions(-)
```

精确 `git add` 上述 5 个文件；**未 push、未 amend、未 `git add .`**，提后 `git status` 干净。

## 6. 说明与残留

1. `internal/wafop/toggle.go:74` 的 `缺少必填参数 mode，可选：observe / enforce / off` 与
   `call.go` / `p1.go` / `ruleadmin.go` 等 22 条同字母面文案**仍为存量 WARN，按契约未动**
   （本任务只修指定的 4 条）。
2. 本仓根 `config_methods.go:82` 的 `params 解析失败: ` 走 `invalidError()`，不在 A3 的 `invalid("…)`
   扫描面内，未受影响也未改动。
3. 本文件（`kore/.agents/verify/waf-a3.md`）写在 kore 仓，按 lead 指示以**精确路径单独提交**
   （提交信息 `[agent:waf-a3] docs(verify): task-71 A3 文案修复验收（1656db7）`；只加本文件、
   不 push、不 amend、不 `git add .`）。上文 `1656db7` 是 waf 仓的代码提交，本文件是 kore 仓的
   验收文档提交，两者分开。
