# C3 卡 F2 修复证据（存量迁移新库审计噪声）

## 1. 范围与前提

- 角色：implementer `alert-migrate-fix`；回到已完成的 C3 卡（原 commit `54dc6b6`）只修 C5 独立验收发现的 **F2**，C5 真机 C 面 4/4 PASS（含存量清理幂等）的设计方向**不回退**。
- 写域严格限定：`internal/core/store/alert_migrate.go`、`internal/core/store/alert_migrate_test.go`、本证据文件。未碰 `cmd/kored/**`、`supervisor/**`、`internal/core/store/{store.go,alerts.go}`、`httpapi/**`、`docs/**`、`Makefile`、运行态或他人未跟踪文件。F1/F3 由 alert-embed-fix 并行修；F5（embed 清单）另案已由 `9c81a9a` / `374a95d` 修复，均不在本卡写域。
- 运行态声明（G-29）：**未碰主实例**。未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未重启或操作 8787 上运行的 `kored`；测试仅使用 `t.TempDir()` 隔离状态目录。

## 2. 改动 file:line

| 文件 | 行 | 改动 |
| --- | --- | --- |
| `internal/core/store/alert_migrate.go` | 16–18（文件头注释） | 迁移语义改为「发现旧签名记录时」才删除/写审计/写标记，并声明新库零副作用 |
| 同上 | 64–65（函数语义注释） | 新增「无旧记录且无标记：不写审计、不写标记」分支说明 |
| 同上 | **96–100** | 扫完事件桶、收集 `keys` 后，`if len(keys) == 0 { return nil }` —— 无旧记录时在事务内直接返回，**不调 `writeAlertMigrateAudit`、不写 meta 幂等标记** |
| 同上 | 107–116（未改动，仅确认） | `deleted > 0` 时仍按原顺序：删除 → 审计 → 写标记，保持同一写事务 |
| `internal/core/store/alert_migrate_test.go` | **111–138**（新增 `TestMigrateFreshStoreHasNoAuditOrMarker`） | 全新库两次 `Open`：审计桶全量为空、`store.alert_migrate` 审计 0 条、meta 标记不存在 |
| 同上 | 34–109 / 143–172 / 221–244（未改动，仅确认） | 原「5 条旧签名一次删净 + 审计 1 条 + 标记值含 deleted=5」、幂等重开恒 1 条审计、审计写失败整笔回滚三条断言保持原样 |

`writeAlertMigrateAudit` 函数本体（`alert_migrate.go:126` 起）未改，签名与审计记录形状不变。

## 3. `deleted == 0`（无旧记录/新库）为何不写审计、不写标记

- **根因**：C3 原实现把 `writeAlertMigrateAudit(tx, deleted)` 无条件放在删除循环之后，全新库第一次 `Open` 也会写一条 `{action=store.alert_migrate, deleted=0}` 审计；`TestAuditPutAndListRoundTrip` 等 11+ 条既有审计计数测试按「审计桶初始为空」计数，因此全部打红。C5 对照实验：C3 前 `79ce6fd` 同样测试 exit 0，当前 HEAD FAIL，归因确凿是 C3。
- **修法**：在收集完待删 `keys` 后立即判断 `len(keys) == 0` 并返回。此时没有任何删除发生，写一条「deleted=0」的迁移审计只是噪声，不能表达任何已完成的工作；写幂等标记则会把「没清理过」误记为「已清理」。
- **不写标记**：保证下次 `Open` 仍会扫一遍事件桶，若届时存在旧记录仍可正常清理（标记只应在确有删除时产生）；重复扫描开销可忽略（一次 bbolt cursor 遍历）。
- **不回退设计**：`deleted > 0` 的删除、审计、标记三步与顺序完全保留，C5 C 面 4/4 判据（含幂等）不受影响。

## 4. fail-closed 语义保持（ADR-0053 口径）

- `deleted > 0` 分支仍在**同一个 `Store.Update` 写事务**内执行「删旧记录 → `writeAlertMigrateAudit` → `tx.Put(meta, marker)`」；审计校验/序列化/桶写任一步失败，事务整笔回滚：删除不提交、标记不写入，`MigrateLegacyAlerts` 返回错误。
- `store.Open`（未改动）仍只在错误时 `logger.Warn` 并继续启动，下次 `Open` 重试，不阻断启动；进程级 WARN 语义不变。
- `TestMigrateLegacyAlertsAuditFailureRollsBack` 保持原样，继续守护「删了却没审计」不发生。
- 新分支是只读后提前返回，不引入新事务、不改变错误传播路径。

## 5. 测试断言变化

- **新增** `TestMigrateFreshStoreHasNoAuditOrMarker`（`alert_migrate_test.go:114`）：对同一全新库目录连续两次 `Open`（第二次覆盖「无标记、无旧记录但库已存在」的路径），每次断言：① `ListAudit(AuditFilter{})` 为 0 条（审计桶不含任何 `store.alert_migrate` 记录）；② `ListAudit(AuditFilter{Action: AlertMigrateAction})` 为 0 条；③ `tx.Get(bucketMeta, alertMigrateMarkerKey)` 返回 not-found。
- **未改**既有三条 C3 断言：删 5 留 7 + 审计恰好 1 条（`deleted=5`、`marker_key` 正确）+ 标记值 `Deleted=5`；同实例/跨重开幂等且审计恒 1 条；审计桶缺失时整笔回滚。
- 该新增测试正是 F2 的回归守卫：修复前会失败（首次 Open 已写 1 条 `deleted=0` 审计 + 标记），修复后应通过。

## 6. 验证状态

- **未跑**：遵循 VM 规则与卡面要求，**未在宿主机执行 `go test` / `go vet` / `go build` / `make`**；本证据只记录静态核对（源码 diff + 测试断言逐字复核）。
- **待 VM verifier 复跑**（建议命令，在 VM 内隔离环境执行）：
  - `go test -count=1 -timeout 200s -run '^(TestMigrateFreshStoreHasNoAuditOrMarker|TestMigrateLegacyAlertsDeletesOnlyLegacySignatures|TestMigrateLegacyAlertsIdempotentAcrossReopen|TestIsLegacyAlertSignatures|TestMigrateLegacyAlertsAuditFailureRollsBack)$' ./internal/core/store/...`
  - `go test -count=1 -timeout 200s ./internal/core/store/...`（含 `TestAuditPutAndListRoundTrip` 等既有审计计数测试，应恢复绿）
  - 全量 `go vet ./...` / `go test -count=1 -timeout 200s ./...` 由 verifier 在 VM 内判定；F1/F3 由并行卡修复后复跑。
- 预期：新测试 PASS；11+ 条既有审计计数测试恢复；C 面四项判据无需回退。

## 7. 提交

- 提交信息：`[agent:alert-migrate-fix] fix(core): 存量迁移仅在确有删除时写审计消除新库噪声`
- 精确 pathspec 提交，包含上述三个文件；不 push / amend / reset。提交 sha 以本次 `git log -1` 为准。
