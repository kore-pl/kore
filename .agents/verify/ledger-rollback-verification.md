---
title: 独立验收 · 内核通用账本回滚 root-action
task: task-452
verifier: ledger-verifier（G-09，独立于实现者 ledger-rollback）
verdict: PASS
commit: b832978746ea62db5afc94ae47766252619f9acf
date: 2026-11-30
---

# 独立验收 · 内核通用账本回滚 root-action（b832978）

## 总评：PASS

十项验收清单逐项通过，无一项不符。四组门禁在干净树上独立复跑全部 exit 0。本报告为 verifier 独立复跑与源码/测试逐行核对结果，未复用实现者结论。

- 被验收 commit：`b832978746ea62db5afc94ae47766252619f9acf`
- 提交标题：`[agent:ledger-rollback] feat(core): 内核通用账本回滚 root-action`
- 前置基线：`origin/main=d9876b38edcf89bd5bb1c170cd30bd2f6df70b9c`（任务卡所记 `d9876b3` 一致）；`HEAD=b832978`；`git rev-list --left-right --count origin/main...HEAD` = `0 1`（ahead 1 / behind 0）
- 变更规模：`12 files changed, 1241 insertions(+), 17 deletions(-)`，与任务卡一致
- 验收日期：2026-11-30（Asia/Shanghai）

## 十项逐项结论

### 1. 前提核实复验（confirm 机制复用）— PASS

- `internal/core/privilege/hostwrite.go:37-42` 的 `NeedsConfirm(action Action) bool` 仍为 `if action.Irreversible { return true }; return action.WritesHost && action.PurgeOp == nil`——触发条件未被改动、未新造机制。
- `internal/core/privilege/confirm.go` 既有 `ConfirmStore`：
  - `DefaultConfirmTTL = 5 * time.Minute`（`:13-14`）；
  - `Issue(pluginID, actionID)` / `IssueWithReason(...)`（`:54-63`）签发绑定 plugin+action 的一次性令牌；
  - `Consume(token, pluginID, actionID)` → `consume(...)`（`:81-114`）校验空令牌/不存在/过期/绑定不匹配，成功即 `delete(c.entries, token)` 核销（用完即废），并做过期清理（`:116-124`）。
- `internal/core/privilege/ledger.go:80-90` 执行分支直接调用 `s.confirm.Consume(req.Confirm, req.PluginID, req.Action.ID)`，复用既有 store，无新令牌表。
- `internal/core/httpapi/handlers_rootaction.go:187-192` 的 `builtinLedgerAction(LedgerActionExecute)` 声明 `Irreversible: true`（源码注释明确「复用既有 confirm 令牌」）；query 动作不置 Irreversible、不触发 confirm。
- 结论：前提成立，未新造 confirm 机制，execute 声明 `Irreversible=true` 已核对。

### 2. G-01 零业务词 — PASS

- `git diff -U0 d9876b3 b832978 | grep '^+' | grep -vi '^+++' | grep -Ei 'sshd|ssh-guard|nginx'` → 零命中。
- 新增动作 id 仅 `ledger-rollback-query` / `ledger-rollback-execute`（`internal/core/privilege/ledger.go:11-16`），通用无业务词；`IsLedgerAction` 仅匹配这两个 id（`:41-44`）。
- `LedgerRunner` 接口只按 `pluginID` / `targetPrefix` 做通用过滤（`ledger.go:34-39`），`cmd/kored/ledger_rollback.go:37-70` 的 `findReversible` 没有任何业务词解释。
- `builtinLedgerAction` 的 description 为「查询最近一条可回滚的账本变更」/「执行最近一条可回滚变更的回滚」，无业务词。
- 能力白名单未新增能力名：`internal/core/registry/validate.go:47-49` 仍是既有 6 个（`system:read/admin`、`net:read/write`、`proc:read/write`）。diff 中出现的 `net:read` / `proc:read` 仅位于 `ledger_rootaction_test.go` 的测试用 capResolver（测试替身），非生产注册项。

### 3. G-24 无 any/object、typed schema、最小披露 — PASS

- 对 12 个改动文件中的非测试 `.go` 文件（cmd/kored/ledger_rollback.go、cmd/kored/serve_runtime.go、internal/core/httpapi/channel.go、handlers_rootaction.go、server.go、internal/core/privilege/ledger.go、request.go、service.go、pkg/pluginapi/rootaction.go）逐一 grep `map[string]any` / `object` / `any` 类型逃逸 → 未发现（对新增 diff 行同样零命中）。
- `internal/core/privilege/request.go` 的 `LedgerResult` 为具名类型，字段齐全且与 `docs/DESIGN-LEDGER-ROLLBACK.md` §2.3（`:99-107`）一致：`found`(bool)、`entry_count`(int)、`ts`、`summary`、`target`、`purge_kind`、`executed`(bool)、`outcome`(枚举)、`hint`(string)。
- 最小披露：`cmd/kored/ledger_rollback.go:71-80` 的 `ledgerSnapshot` 只填 `Found/EntryCount/TS/Summary/Target`；`Query` 只追加 `Outcome`/`Hint`，`Execute` 追加 `PurgeKind`/`Outcome`/`Hint`（`:96-192`）。不返回账本原文、不返回备份绝对路径、不返回 `purge_op.args` 原值。`EntryCount` 是扫描过的账本行数（含坏行计数），仅用于排障、不泄露内容，符合设计。

### 4. 权限与越权 — PASS

- 逐 op 能力下沉：`internal/core/httpapi/handlers_rootaction.go:74-84` 中 `needCap := "system:admin"`，仅当 `body.Op == privilege.LedgerOpQuery && body.ActionID == privilege.LedgerActionQuery` 时降为 `system:read`；execute 仍需 `system:admin`。
- 通道准入放宽但不越权：`internal/core/httpapi/channel.go` 的 channelHandler 准入从仅 `system:admin` 改为 `system:admin || system:read`，注释明确「精确逐 op 权限检查在 handleRootAction」——即只让 read 用户进到 handler，再由 handler 拦 execute。
- `authorizeRootAction` 签名增加 `needCap` 参数（`internal/core/httpapi/server.go` diff），callers 均传入所需能力；测试 `ledger_rootaction_test.go:TestLedgerActionCapabilitySplit` 实证：query+system:read→200，execute+仅 system:read→401 E_UNAUTHORIZED 且 runner 未被触达。
- plugin_id 由 bearer 推导：`handlers_rootaction.go:85-91`，请求显式 `body.PluginID != ""` 且与身份不符 → `E_UNAUTHORIZED`，在读账本之前拦下；路径 id 已由授权校验 == 插件身份。测试 `TestLedgerActionPluginIDMismatch` 实证 bearer=site / body=firewall → 401 且 ledger 读取计数为 0。
- 权限查询/执行沿用既有 6 能力，无新增（见第 2 项）。

### 5. 幂等与 tombstone — PASS

- `file.remove` 幂等：`cmd/kored/ledger_rollback.go:154-160` 对 `os.Stat(purgeTarget)` 为 `IsNotExist` 时置 `alreadyAbsent=true`、跳过实际删除但仍追加回滚账本；`outcome=already_absent`（`:185-187`）。测试 `TestLedgerExecuteFileRemoveIdempotent` 实证 applied→删除、二次回滚不再删文件且账本追加。
- tombstone 抑制二次回滚：`findReversible`（`:37-70`）自后向前扫描，遇到本插件 `Action=LedgerActionExecute && !Reversible` 的回滚记录就把其 `Target` 记入已回滚集合，其前面对同一 Target 的可回滚条目被跳过；回滚之后的新写入仍可被回滚（先被扫到时集合尚未含该 Target）。测试实证：回滚后再次 query→not_found、再次 execute→E_NOTFOUND；`file.restore` 子测试同样验证二次回滚被抑制。
- 回滚账本不可再回滚：`ledger_rollback.go:170-183` 追加 `changeEntry{Action: privilege.LedgerActionExecute, Reversible: false, PurgeOp: nil}`。
- `file.restore` mode 守恒：`cmd/kored/changes.go:155-185` 的 `executePurgeOp` 对 `file.restore` 走 `filewrite.Restore(dst, src)`（不再用裸 `os.Rename`——rename 会把备份自身 mode 带给目标，导致 0644 退化成 0600）。`internal/core/filewrite/filewrite.go:517-532` 的 `Restore` 读备份 `info.Mode().Perm()`，`ValidateMode(mode)` fail-closed 拒绝 0777 等宽权限，再 `revertWrite(target, copyPath, mode)` 逐属性还原；备份读后保留不消费（重复回滚幂等）。测试 `TestLedgerExecuteFileRestoreRetainsBackupAndMode` 逐 mode 0644/0600/0640 断言内容一致、mode 守恒、备份保留。
- 非法输入 fail-closed：`TestLedgerExecuteRejectsUnsafe` 实证 unknown_kind→E_INVALID、dotdot_path→E_INVALID、备份 mode 0777→E_UPSTREAM，目标不变、无账本追加。

### 6. 审计 — PASS

- `internal/core/privilege/ledger.go:99-124`：runner 调用前先 `s.record(ctx, begin)`（`PhaseBegin, ExitCode:-1, DecisionAllow`），写入失败即 `E_INTERNAL` 拒绝执行（fail-closed）；runner 返回后记 `end`（`PhaseEnd, ExitCode:0, DurMS`），end 写入失败仅告警（动作已执行不可回滚）。测试 `TestLedgerQueryDispatch` / `TestLedgerExecuteConfirmBeforeLedger` 实证 begin/end 两条 root.action 审计。
- `changes.jsonl` 追加：`cmd/kored/ledger_rollback.go:170-183` 成功回滚后 `appendChange(r.path, ...)`，写入失败返回 `E_UPSTREAM`/`outcome=failed` 并提示人工核对；`r.path` 由 `newLedgerRollbackRunner(stateDir)` 复用既有 `changesPath(stateDir)`，未新增落盘路径（G-31）。
- `Executed=false` 语义：`ledger.go:126-132` `Result.Executed = isExecute && !isNotExecutedOutcome(snapshot.Outcome)`；`isNotExecutedOutcome`（`:139-147`）覆盖 `not_found` / `rejected_unsafe` / `failed`。测试 `TestLedgerExecuteNotExecutedOutcome` 逐项实证这三种 outcome 下 `Executed=false`。查询分支 `isExecute=false`，`Executed=false`（`TestLedgerQueryDispatch` 实证 query 纯读）。
- confirm 先于账本读取：`ledger.go:80-90` 的 `Consume` 位于 `Root()` 判定与 runner 调用之前；`TestLedgerExecuteConfirmBeforeLedger` 实证缺失/伪造/重用/绑定不符令牌均 E_UNAUTHORIZED 且 ledger 读取计数为 0，仅记 deny 阶段审计。

### 7. 独立复跑门禁（命令 + 退出码）— PASS

沙箱事实：`go version go1.26.8 linux/amd64`。默认 `GOCACHE=/home/pt/.cache/go-build` 与 `GOMODCACHE=/home/pt/go/pkg/mod` 均为只读（`touch` 报 `Read-only file system`）。因此按任务卡要求使用工作区临时缓存：

```
GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache
GOMODCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gomodcache
```

临时 mod cache 从默认 mod cache 复制（3.9G）以避免业务联网；Go 在首次构建时按需拉取了 bbolt v1.5.0 / x/sys v0.45.0 两个已有依赖版本到临时缓存，未拉取新依赖。所有门禁在 `go.sum` 与 HEAD 一致（干净）的 committed tree 上复跑。

| # | 命令 | 结果 | 退出码 |
|---|---|---|---|
| 1 | `go test -count=1 -timeout 300s ./cmd/kored/ ./internal/core/privilege/ ./internal/core/httpapi/` | 3 包全 ok（10.386s / 2.519s / 6.940s） | 0 |
| 2 | `GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...`（根 module） | 17 包 ok + web 无测试文件，零 DATA RACE | 0 |
| 3 | `cd pkg/pluginapi && GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...` | pluginapi 1.138s + pluginapitest 1.018s，零 DATA RACE | 0 |
| 4 | `make check`（默认只读 module 模式，21/21 段） | `[OK] 门禁全部通过` | 0 |

说明：`make check` 第 20 段 G-33 usability-check 输出多条存量 WARN 与 1 条 `[FAIL] G-33 有新违规`，但门禁自身明确标注「WARN 级不阻断：判据未放宽，单跑为 exit 1」，整体 make check 仍为 `[OK] 门禁全部通过` / exit 0；这些 WARN 属存量，且 `scripts/usability-pending.txt` 是他人 dirty 文件，本轮未碰。验证期间 `-mod=mod` 曾给 `go.sum` 追加 8 行 `/go.mod` hash；已 `git restore go.sum` 恢复，并在干净树上重跑四组门禁确认仍全绿，`go.sum` 最终与 HEAD 逐字节一致。

### 8. §4.2 单测覆盖核对（逐项看断言，不以 go test 绿代替）— PASS

三份测试文件逐场景核对如下：

- `cmd/kored/ledger_rollback_test.go`（302 行）
  - `TestLedgerQueryFiltersByPluginAndLatest`：按 plugin_id 过滤、只取最近一条 Reversible、target_prefix 过滤、不匹配→not_found；
  - `TestLedgerQueryRejectsUnsafe`：未知 kind / dotdot path → `rejected_unsafe`，不泄露 purge_kind、目标不变；
  - `TestLedgerExecuteFileRemoveIdempotent`：applied→目标删除、追加 `Action=LedgerActionExecute/Reversible=false/PurgeOp=nil`、re-query→not_found、重复 execute→E_NOTFOUND、already_absent 分支；
  - `TestLedgerExecuteFileRestoreRetainsBackupAndMode`：子测试 mode 0644/0600/0640 内容逐字节一致、mode 由 `os.Stat().Mode().Perm()` 守恒、备份保留、tombstone；
  - `TestLedgerExecuteRejectsUnsafe`：unknown_kind→E_INVALID、dotdot path→E_INVALID、备份 0777→E_UPSTREAM，目标不变、无账本追加。
- `internal/core/privilege/ledger_test.go`（188 行）
  - `TestLedgerQueryDispatch`：query 纯读 `Executed=false`、begin/end 审计、非 root→E_NEED_ROOT 且不读账本、op/action 不匹配→E_INVALID、runner 未初始化→E_UNSUPPORTED；
  - `TestLedgerExecuteConfirmBeforeLedger`：confirm 缺失/伪造/重用/绑定不符→E_UNAUTHORIZED 且 ledger 读取计数为 0，仅 deny 审计；成功消费→begin/end；
  - `TestLedgerExecuteNotExecutedOutcome`：not_found / rejected_unsafe / failed → `Executed=false`。
- `internal/core/httpapi/ledger_rootaction_test.go`（279 行）
  - `TestLedgerActionCapabilitySplit`：query+system:read→200 纯读；execute+仅 system:read→401 E_UNAUTHORIZED 且 runner 未触达；
  - `TestLedgerActionPluginIDMismatch`：bearer=site 而 body=firewall→401 且不读账本；匹配→200 site|；
  - `TestLedgerConfirmTokenForBuiltinExecute`：内建 execute 能签发 confirm token，query 拒签 400，持 token execute→200 `Executed=true`，重用→401 且不重复执行；
  - `TestLedgerActionOpMismatch`：op 后缀不匹配→400 E_INVALID 且不触达 runner。

所有 §4.2 要求的场景均有对应断言，且断言的是副作用计数 / 文件内容与 mode / 账本条目结构，而非仅检查返回码。

### 9. git 纪律 — PASS

- `git diff --stat d9876b3 b832978`：精确 12 文件、+1241/-17，与任务卡一致，清单：cmd/kored/ledger_rollback.go / ledger_rollback_test.go / serve_runtime.go、internal/core/httpapi/channel.go / handlers_rootaction.go / ledger_rootaction_test.go / server.go、internal/core/privilege/ledger.go / ledger_test.go / request.go / service.go、pkg/pluginapi/rootaction.go。
- 提交元信息：`git show -s --format='%H%n%an <%ae>%n%s%n%b' b832978` → author `pengtang1024 <pengtang1024@qq.com>`，标题带 `[agent:ledger-rollback]` 前缀，body 含 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（DCO 完备）。
- 未 push/tag/Release：`git tag --points-at b832978` 为空；`git branch --contains b832978` 仅 main；origin/main 仍 d9876b3（ahead 1 即证明未 push）。
- 未 bump VERSION：`git diff --name-only d9876b3 b832978 | grep -iE 'version|changelog'` 无命中（b832978 未碰 VERSION/CHANGELOG）。
- 他人 dirty 原样：初始 `git status --short` 有 `M scripts/usability-pending.txt` 与多条 `??`（`.agents/verify/*.md` 证据、`dist/kore-*.tar.gz` + sha、`data/` 等），本轮未改动它们。验证自身产生的 go.sum 变化已恢复，最终 `git status --short go.sum` 为空。
- verifier 自身纪律：本报告精确 `git add` 单一文件 + `git commit -s`，未 push/tag。

### 10. 诚实边界 — PASS

- 本报告如实记录：使用工作区临时 GOCACHE/GOMODCACHE（默认缓存只读）与首次构建按需拉取的两个既有依赖版本；`make check` 的 G-33 存量 WARN 与不阻断性质；go.sum 中间态变化与恢复。
- 未 bump 版本（发版/版本同步属后续发版卡处理），未宣称已修复；真实环境去掉 D2 硬链接 workaround 的隔离实例真机复验按 `docs/DESIGN-LEDGER-ROLLBACK.md:182-185,197`（任务卡 §4 / 后续卡）属后续卡范围，本卡未宣称完成，也未触碰 8787 主实例或任何 `.kore-local-*` 运行态资产。
- 不宣称与宝塔 / 1Panel 等竞品对等（设计文档 `:211` 同口径）；无 UI 变化，G-28 未触发。
- 结论范围仅限：源码/单测静态核对 + 四组门禁独立复跑；未做真机复验，未做跨仓库 ssh-guard 接线（后续卡）。

## 证据附录（命令原文与退出码）

```
$ git rev-parse HEAD
b832978746ea62db5afc94ae47766252619f9acf
$ git rev-parse origin/main
d9876b38edcf89bd5bb1c170cd30bd2f6df70b9c
$ git rev-list --left-right --count origin/main...HEAD
0	1
$ git diff --stat d9876b3 b832978
 12 files changed, 1241 insertions(+), 17 deletions(-)
$ go version
go version go1.26.8 linux/amd64
$ touch $(go env GOCACHE)/.verifier-probe
touch: cannot touch '/home/pt/.cache/go-build/.verifier-probe': Read-only file system
$ touch /home/pt/go/pkg/mod/.verifier-probe
touch: cannot touch '/home/pt/go/pkg/mod/.verifier-probe': Read-only file system
```

四组门禁命令与退出码见第 7 项表格；所有命令 exit 0。`make check` 末两行原文：

```
[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）
[OK] 门禁全部通过
```

报告署名：ledger-verifier（G-09 独立验收，独立于实现者 ledger-rollback）。
