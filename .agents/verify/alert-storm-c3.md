# ADR-0077 C3 · 存量 102 条噪声告警一次性清理（实现证据）

- 实现者：`alert-migrate-impl`（implementer；lead 拍板走启动期受控迁移，不做管理员端点）
- 依赖：C1 `b05129f`（旧 title 已删）、C2 `12830d7`（稳定 title + 保留 seen）
- 状态：**代码已写，未跑任何 go / make / 门禁**；按项目 AGENTS「测试与验证默认在 VM 内执行」，待 C5 verifier 在 VM 内复验。**不得据本文件声称「已通过 / 已修复」**。

## 1. 改动 file:line

| 文件 | 位置 | 内容 |
| --- | --- | --- |
| `internal/core/store/alert_migrate.go`（新，143 行） | `:21-25` | 幂等标记键 `meta.alert_legacy_noise_cleaned_v1` + 审计 action `store.alert_migrate` |
| 同上 | `:28-37` | 5 条旧签名「source + 正则」清单，易变数字用 `[0-9]+` 吸收 |
| 同上 | `:44-47` | `isLegacyAlert(source, title)`：先按 source 收口，再匹配 title |
| 同上 | `:49-52` | 标记值显式结构 `{cleaned_at, deleted}`（无 any/object，G-24） |
| 同上 | `:67-115` | `MigrateLegacyAlerts()`：读标记 → 扫描 `alerts/events` → 删旧签名 → 写审计 → 写标记，**同一写事务** |
| 同上 | `:119-143` | `writeAlertMigrateAudit()`：在迁移事务内直接写 audit bucket（避开嵌套 Update），含 `deleted` / `marker_key` |
| `internal/core/store/store.go` | `:122-129` | `Open` 在 `prepare()`（`:106`）、`EnsureInstallMarker`（`:111`）、`writePID`（`:115`）之后、返回之前调用迁移；失败只 WARN、下次 Open 重试 |
| `internal/core/store/alert_migrate_test.go`（新，214 行） | `:13-26` | `openPreMigrationStore`：建齐 bucket 但不跑迁移，模拟升级前库（隔离实例，t.TempDir） |
| 同上 | `:34-111` | 测试①+③+④ |
| 同上 | `:113-157` | 测试② |
| 同上 | `:159-189` | 匹配规则表格验证 |
| 同上 | `:191-214` | 审计失败回滚（fail-closed）验证 |

`internal/core/store/alerts.go` **零改动**：复用其既有 `alertEvents(tx)`（`:69-80`）取嵌套 `events` 桶，C2 的 `Seen` / 合并语义未被覆盖。`internal/core/store/audit.go` 零改动：复用 `validateAudit` / `nextAuditKey`。

## 2. 旧签名识别规则（`git show b05129f^:internal/core/httpapi/alerts.go` 逐字回读）

| source | 旧 title 字面 | 迁移匹配式 |
| --- | --- | --- |
| `plugin` | `"插件 "+name+" 运行失败"` | `^插件 .+ 运行失败$` |
| `plugin` | `"插件 "+name+" 反复重启（"+N+" 次）"` | `^插件 .+ 反复重启（[0-9]+ 次）$` |
| `resource` | `"主壳内存超红线"` | `^主壳内存超红线$` |
| `resource` | `"goroutine 数超红线（"+N+"）"` | `^goroutine 数超红线（[0-9]+）$` |
| `slot` | `"常驻槽位已满（"+N+" / "+3+"）"` | `^常驻槽位已满（[0-9]+ / 3）$` |

- 不做含易变数字的全等匹配；source 先收口，避免 audit 类 / 显式 POST 写入的同名 title 被误删。
- C1 新签名 `插件 <id> 连续启动失败已达上限 / 意外退出 / 启动失败` 均不匹配。
- 损坏的告警记录 WARN 跳过（宁可留下、不猜）；槽位上限固定 3（旧埋点常量 `alertResidentMax`），不与后续可能的新上限混淆。

## 3. 幂等标记与审计口径

- **标记**：`meta.alert_legacy_noise_cleaned_v1`，值 `{"cleaned_at":"<RFC3339>","deleted":N}`。存在即整段跳过（不读事件桶、不写第二条审计）；只写一次，永不覆盖。与 `meta.installed_at`（`onboarding.go:46`）同形态，additive，schema 版本不变。
- **审计**：一条 `AuditRecord{Subject:"system", Action:"store.alert_migrate", Plugin:"kore", Target:"alerts/events", Result:"ok", Detail:{deleted, marker_key}}`，可用 `ListAudit(AuditFilter{Action:"store.alert_migrate"})` 复核。
- **失败处理选择：fail-closed 于动作、WARN 于进程**。删除 / 审计 / 标记同一写事务：审计写失败 → 整笔回滚 → 旧告警与标记都保留 → `Open` 记 WARN 后继续启动、下次 Open 重试。依据：ADR-0053「审计失败不提交」用于不可逆动作（`store/audit.go` 的 `PutAudit` 自身也拒绝非法审计而非静默跳过）；同时遵循 `scheduler/auditclean.go:199-223`「清理审计写失败只 WARN、不破坏主流程」的进程级口径。这样既不会出现「删了却没审计」，也不会让审计问题挡住服务启动。

## 4. 测试清单与断言（写入 `alert_migrate_test.go`，本轮未执行）

| 测试 | 断言 |
| --- | --- |
| `TestMigrateLegacyAlertsDeletesOnlyLegacySignatures`（`:34`） | ① 五类旧签名各写一条 → 迁移返回 `deleted=5`、事件桶只剩 7 条保留记录：audit 登录类 / source=audit 的同名 title / C1 三种新签名 / 显式写入 `自定义告警` / 非数字 `goroutine 数超红线（abc）`；③ `ListAudit(Action=store.alert_migrate)` 恰好 1 条且 `Result=ok`、`Detail.deleted=5`、`Detail.marker_key` 正确；④ 标记键存在、值可解析、`cleaned_at` 非空、`deleted=5` |
| `TestMigrateLegacyAlertsIdempotentAcrossReopen`（`:113`） | ② 首次删 1 条；同实例再调用返回 0；`Close` 后连续两次 `Open`（内部自动迁移）均不报错、手动再调用仍 0 删除、保留记录仍 1 条、审计仍恰好 1 条 |
| `TestIsLegacyAlertSignatures`（`:159`） | 17 条表格用例：5 类正例、插件名变化 / N 变化仍命中；新签名 / 后缀不符 / 非数字 / `/4` / source=audit 全不命中 |
| `TestMigrateLegacyAlertsAuditFailureRollsBack`（`:191`） | 删掉隔离库的 audit bucket 模拟审计写失败 → 迁移返回错误、旧告警仍在、标记未写（证明「审计失败不提交删除」） |

## 5. 验证状态（未跑，待 C5 VM 复验）

- 本轮**未执行** `go` / `make` / 任何门禁（工作区 AGENTS.md：测试与验证在 VM 内，宿主机只读）。无命令、退出码可贴；G-07 证据由 C5 补齐。
- C5 在 VM 内建议复跑（DESIGN §6 C3）：`go test -count=1 -run 'Migrate\|Cleanup' ./internal/core/store/...`；隔离实例重启两次核对幂等与审计；真机四项判据见 DESIGN §2「存量清理前后 total 差 = 旧噪声条数，审计有对应记录」。
- 未验证风险点（供 verifier 重点看）：`t.TempDir()` 隔离库上 `Open` 重开时 bbolt 锁释放；审计桶缺失时的回滚断言；正则中全角括号与 Go `regexp` 的字面一致性。

## 6. 运行态声明（G-29）

- 本轮**未碰** `.kore-local.yaml` / `.kore-local-state/state.db` / `.kore-local-run/` / `bin/kored` / 8787 主实例 / 宿主 / 其它仓库；所有测试代码只操作 `t.TempDir()` 下的隔离库，且本轮未执行。
- 迁移逻辑只在代码中，不手改任何运行态数据库；主实例上的 102 条存量告警将在**下次真实启动**（部署新二进制后）由 `Open` 受控清理，不在本卡执行。
