# task-63 · WAF P1 覆盖度与 P2 收敛验收（wfix-coverage）

- **仓**：`kore-plugin-waf`（分支 `develop`）；报告落 `kore/.agents/verify/`。
- **基线**：`1e8096c1e755552bcaf6904586486b8d978f4473`（`[agent:p1-w1] feat(waf): ADR-0068 WAF P1 后端`）。
- **本卡提交**：`f7f84c8d78b625257e55a930ca1f149943010ae8`（`[agent:wfix-coverage] fix(l7-p1): 覆盖度按 include 行数 + P2 状态码/回滚语义（0.8.1）`）。
- **日期**：2026-12-01。
- **依据**：`kore/.agents/verify/waf-l7-p1-e2e.md` §8 的 P0-2 / P2-1 / P2-3 / P2-4；ADR-0068 §3.9 / §3.10 / §9 T15；`kore-plugin-site/render.go` 的固定 include 行。

## 0. 结论

| 项 | 结果 |
| --- | --- |
| P0-2 覆盖度判据 | **已修**：`actual` 改为 site vhost 段内固定 include 行数；`.inc` 段数降为辅助字段 `coverage.inc_sections` |
| ≥2 server 用例 | **已覆盖**：2/2 PASS（启用 + 状态各一条端到端正例）、2/1 FAIL、0/2 FAIL |
| P2-1 重复 map | **已修**：`p1Status.error_code = E_CONFLICT` |
| P2-3 坏配置错误码 | **已统一**：`p1Status` 由 `E_UNSUPPORTED` 改为 `E_UPSTREAM`，与 `p1Enable` 第 2 道门同码 |
| P2-4 从未存在文件回滚 | **已修**：先探测存在性，不存在即 `reverted=true`，步骤 detail 标 `never_existed`，不再发删除 |
| 版本 / dist | 0.8.0 → 0.8.1；两次 `make dist` 同 sha `d7daad67…7bb`，size 3001674 B |
| 验收命令 | `go test` exit 0、`go vet` exit 0、`make check` exit 0、`make dist` 两次 exit 0 |
| 写域 | 只改 `internal/wafop/**`、`info.json`、`manifest.json`、`CHANGELOG.md`；`dist/` 未提交；本报告在 `kore` 仓单独提交 |

## 1. P0-2 覆盖度修法（真机事实重写）

**真机事实**（来自 task-61 E2E §5.1 / §8 P0-2）：nginx 1.22.1 的 `nginx -T` 对同一被 include 文件只输出 **1 段**；2 个 site server 各 include 一次时，dump 里是 2 行 `include /etc/nginx/conf.d/kore-waf-*.inc;` + **1 个** `.inc` 文件段。旧判据把 `.inc` 段数当 include 次数，得到 `{expected:2, actual:1, matched:false}` 并在第 3 道门返回 `E_UNSUPPORTED`，P1 在 ≥2 vhost 部署上不可启用。

**新判据**（`internal/wafop/p1dump.go`）：

| 字段 | 来源 | 用途 |
| --- | --- | --- |
| `coverage.expected` | `kore-site-*.conf` 段内 `^[ \t]*server[ \t]*\{` 行数 | 期望覆盖的 server 块数 |
| `coverage.actual` | 同一批 site vhost 段内匹配 `include /etc/nginx/conf.d/kore-waf-*.inc;` 的行数 | 实际写了固定 include 的 server 块数 |
| `coverage.inc_sections` | `kore-waf-p1-server.inc` 的文件段数 | **仅辅助字段**，不参与 `matched` |
| `coverage.matched` | `expected > 0 && actual == expected` | 第 3 道门判据 |

语义边界：

1. “site vhost 段”仍按 `kore-site-*.conf` 文件名识别（与旧实现一致）；手写 vhost 的 include 不计入，避免把非 site 管理的 server 算进覆盖度（新增用例断言）。
2. include 行按整行匹配（允许前导空白 / 制表符、行尾仅要求 `;`），注释行以 `#` 开头不会命中。
3. `expected == 0` 时无论 include 行多少一律 FAIL（fail-closed，`E_UNSUPPORTED`）。
4. 失败消息同时回传 include 行数与 `.inc` 段数，排障时能直接看到“段数 1 不是覆盖度 1”。

**改动文件**：`internal/wafop/p1dump.go`（解析 + 判据 + 注释）、`internal/wafop/p1.go`（`P1Coverage` 增 `inc_sections`，状态 summary 文案）。

## 2. 2 server 用例（验收要求 ≥2）

`internal/wafop/p1_test.go` 的 fixture 已改为四个独立参数：`p1DumpFixture(sites, includes, incSections, maps, mapsMarker, serverMarker)`，可以构造“2 个 server 但只有 1 个写 include”和“2 个 server 各写 1 行、`.inc` 只有 1 段”两种真实形态。

| 用例 | 输入 | 断言 |
| --- | --- | --- |
| `TestP1CoverageJudgment/2/2-PASS` | sites=2, includes=2, incSections=1 | `coverage{2,2,1,matched}`，覆盖度门通过 |
| `TestP1CoverageJudgment/2/1-FAIL` | sites=2, includes=1, incSections=1 | `matched=false`，`E_UNSUPPORTED` |
| `TestP1CoverageJudgment/0/2-FAIL` | sites=0, includes=2, incSections=2 | `matched=false`，`E_UNSUPPORTED`（无 site vhost 时 fail-closed） |
| `TestParseP1DumpCountsIncludeLinesNotIncSections` | 2 server + 2 include 行 + 1 个 `.inc` 段 | `SiteServers=2 / IncIncludes=2 / IncSections=1`；旧判据会误报 2/1，此用例是 P0-2 核心回归 |
| `TestP1EnableTwoServersPassesCoverage` | 同一 dump，走完整 `p1Enable` | `applied/enabled/verified/config_valid=true`、`reverted=false`、coverage 2/2（`inc_sections=1`）、两文件落盘 |
| `TestP1StatusPairs/both_two_servers` | 同一 dump，走 `p1Status` | `enabled=true`、coverage matched |
| `TestParseP1DumpIgnoresNonSiteIncludeLines` | 2 site server + 手写 vhost 也 include | `SiteServers=2 / IncIncludes=2`，手写 vhost 不计入 |

旧的“第 3 道门-覆盖度不足”用例已改为 `(2,1,1,…)`：2 个 server 中 1 个没有 include，仍按原意 FAIL。

## 3. P2-1 / P2-3 / P2-4

| 编号 | 修法 | 用例 |
| --- | --- | --- |
| P2-1 | `p1Status` 在 `uniqueOK=false` 时设置 `error_code=E_CONFLICT`；只读查询仍返回 200，不升级协议错误 | `TestP1StatusPairs/both_duplicate_maps` 断言 `E_CONFLICT`；另新增 `TestP1BadConfigCodeUnifiedAcrossStatusAndGate` 只覆盖坏配置码 |
| P2-3 | `p1Status` 的“`nginx -T` exit≠0”分支由 `E_UNSUPPORTED` 改为 `E_UPSTREAM`，与 `p1Enable` 第 2 道门（`nginx -t` exit≠0 → `E_UPSTREAM`）一致；summary 明写“与第 2 道门同判据”。site 未升级/未重渲染仍是 `E_UNSUPPORTED` | `TestP1StatusPairs/both_nginx_t_failed` 期望 `E_UPSTREAM`；`TestP1BadConfigCodeUnifiedAcrossStatusAndGate` 同时断言 status 与 enable 第 2 道门都是 `E_UPSTREAM` |
| P2-4 | `p1RestoreFile` 对“操作前不存在”的片段先 `Stat`：不存在 → 视为已还原，detail `从未存在（never_existed）…`，不发删除；存在才走删除。避免 `.inc` 删除被扩展名校验拒绝导致 `reverted=false` | `TestP1RollbackNeverExistedFileIsReverted`：执行面写被拒 + 注入“删除 `.inc` 必失败”，断言 `reverted=true/config_valid=true`、**没有** `delete:waf-p1-server-delete` 调用、步骤含 `never_existed` |

`p1FileState` 增加 `Path` 字段，由 `loadP1Fragment` 回填，供回滚探测使用。

## 4. 版本与 dist

- `info.json` / `manifest.json`：`0.8.0` → `0.8.1`；`size_bytes` 由 `make dist` 收敛为 `3001674`。
- `CHANGELOG.md`：新增 `## 0.8.1 — 2026-12-01`（P0-2 / P2-1 / P2-3 / P2-4 + 测试说明 + bump 原因）。
- `make dist` 两次（同一工作树，命令与结果）：

| 轮次 | 产物 | sha256 | 字节 |
| --- | --- | --- | --- |
| 第 1 次 | `dist/waf-0.8.1.tar.gz` | `d7daad67b90831cb0d6011b4342e2704d9c73066a41e30dd7fcde908ca1617bb` | 3001674 |
| 第 2 次 | `dist/waf-0.8.1.tar.gz` | `d7daad67b90831cb0d6011b4342e2704d9c73066a41e30dd7fcde908ca1617bb` | 3001674 |

两轮 sha 相同；`dist/` 在 `.gitignore` 内，**未提交**。

## 5. 验收命令与退出码

```text
# 1) go test（任务卡指定环境）
GOWORK=off GOCACHE=/tmp/gocache-wfix GOTMPDIR=/tmp/gotmp-wfix go test -count=1 ./...
→ 6 个包全部 ok，exit 0

# 2) go vet
go vet ./...
→ 无输出，exit 0

# 3) 仓库门禁（额外）
make check
→ gofmt: clean；vet/test 通过；race（tests/boundary）通过，exit 0

# 4) 可复现打包
make dist   # 两次
→ 两次 exit 0，sha256 一致（见 §4）
```

`git status --short` 在提交后为空（`bin/`、`dist/` 均被忽略）；本卡提交只含 6 个写域文件：

```text
CHANGELOG.md
info.json
manifest.json
internal/wafop/p1.go
internal/wafop/p1_test.go
internal/wafop/p1dump.go
```

## 6. 残余风险（本卡不覆盖）

1. **文档漂移（需另派 doc-sync）**：ADR-0068 §3.9 第 3 道门、§9 T15 仍写“`.inc` 的 dump 段数 == site vhost `server {` 块数”，F5/§9 仍假设“同一文件 include 多次就出现多段”；`kore-plugin-waf/docs/DESIGN-L7-P1.md:105,115` 同口径。本卡写域不含 `docs/` 与 `kore/docs/DECISIONS/`，代码已按真机事实改，文档待同步。
2. **未在本卡重跑真机 E2E**：2/2 判据的 fixture 按 task-61 真机 dump 形态（2 include 行 + 1 `.inc` 段）构造；本卡只跑单元 / 包内 E2E（假 runner），没有再次起 nginx 容器复验。建议后续在隔离容器补一条 `p1Enable` 真机 2 vhost 正例。
3. **`p1Status` 覆盖度不足仍无 error_code**：本卡按 P2-1 只给“重复 map”补 `E_CONFLICT`；coverage 不匹配仍只有 `summary` / `hint`（P2-1 原报告也只点名重复 map）。若 UI 需要按码渲染覆盖缺口，需另立卡补 `problem`/错误码。
4. **0/2 是判据层用例**：有效 `nginx -T` dump 里没有 site vhost 时，include 行统计为 0（0/0），仍由 `expected==0` 分支 fail-closed；`0/2` 用于锁住“include 行数不能替代 server 块计数”的判定逻辑。
5. **dist 可复现只验本机同工作树两轮**：未验证跨机器 / 跨 umask / 干净 clone；打包脚本本身的归一化参数未改。
6. **include 行匹配依赖 site 渲染逐字契约**：正则允许空白差异但 glob 必须逐字 `kore-waf-*.inc`；site 若改 include 路径，覆盖度会读 0 并 fail-closed（安全方向），需要同步本仓与 site 仓的契约测试。
7. **P2-4 语义**：`reverted=true` 现在的含义是“操作前状态已恢复（包括本就不存在）”，不是“执行过删除”；detail 用 `never_existed` 区分。若调用方需要“是否发生过回滚动作”，仍要看 `steps`。
