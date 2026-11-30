# task-62 验收报告：`.inc` 类目后缀 + 备份目录唯一化（kfix-inc）

> owner：`kfix-inc` · 时间：2026-12-01 00:07–00:25 +08 · 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（基线 HEAD `8ca5eeb`）。
> 依据：[`waf-l7-p1-e2e.md`](waf-l7-p1-e2e.md) §8 P0-1/P1-2/P2-2、`internal/core/filewrite/filewrite.go`、`pkg/pluginapi/filewrite.go` 的三类目声明、`AGENTS.md` §0 / G-01 / G-06 / G-12。
> 执行契约：先复现再修；不放宽其它后缀校验；测试覆盖类目后缀正反例；不 push / 不 amend / 不 `git add .`。

## 0. 结论

**PASS（本卡范围）**。P0-1：`nginx.waf.server.d` 的 `.inc` 由协议请求层到真实受控写落盘全链路打通，`.conf` / `.sh` 在 server 类目仍拒绝，`.inc` 在 `.conf` 类目仍拒绝；P1-2：同一秒（含固定注入时钟）对同一文件两次写各自产生唯一备份，回滚链可用；P2-2：写/删的响应 `hint` 按动作声明的类目后缀生成。

未由本卡闭环：waf 插件覆盖度门（P0-2）属 `wfix-coverage` 卡；真实 nginx 端到端需插件重打包后由 P1-V1 复验。本卡只对内核层与单元/集成测试负责。

## 1. 先复现（修复前，exit 1）

命令（`GOCACHE=/tmp/gocache-kfix GOTMPDIR=/tmp/gotmp-kfix`）：

```text
go test -count=1 -run "TestServerClassIncAcceptedEndToEnd|TestSameSecondDoubleWriteBackupUniqueAndRollback|TestWriteDeclaredSameSecondDoubleWriteRollback|..." -v ./internal/core/filewrite/
# REPRO_EXIT=1
```

失败原文（逐字）：

```text
classsuffix_test.go:81: server 类目 .inc 必须真实落盘（旧实现 P0-1 会拒绝）：E_DENIED_PATH: 只允许写 .conf 片段，拒绝扩展名 ".inc"（如 .sh 可执行脚本）
backupcollision_test.go:38: 同一秒写 "v2\n" 失败（P1-2：第二次备份命中了同一路径）：E_BACKUP_FAILED: 备份原文件失败（已中止）：open .../backups/ssh-guard/20261130T154719Z/kore-ssh-test.conf: file exists
backupcollision_test.go:89: 同一秒声明写失败（P1-2：回滚写备份碰撞）：E_BACKUP_FAILED: 备份原文件失败（已中止）：open .../backups/site/20261130T154719Z/kore-site-x.conf: file exists
```

两条与 E2E 报告 §4/§7.1/§8 的失败形态逐字对应（`.conf` 硬编码拒绝 `.inc`、秒级备份目录 `file exists`）。

## 2. P0-1：文件后缀按类目声明校验

### 2.1 修法

- `internal/core/filewrite/filewrite.go`
  - 新增 `const DefaultSuffix = ".conf"`：**未声明类目后缀时的唯一默认值**。
  - `Options.Suffix` / `DeleteOptions.Suffix`：由声明写入口注入类目后缀；直接 `Write` / `Delete` / `ValidatePath` 仍只认 `.conf`。
  - `ValidatePath` 保留原签名（语义 = 默认 `.conf`）；内部拆出 `validatePath(path, prefixes, suffix)`，按 `strings.EqualFold(ext, wantSuffix)` 精确匹配**单一后缀**，不做后缀白名单扩容，`.sh` 等仍拒绝。
  - `normalizeSuffix` 拒绝非法后缀形状（非 `.` 开头、含路径分隔符/控制字符）→ `E_BAD_DECL`，防止导出结构被任意拼接。
  - 拒绝文案按 `wantSuffix` 生成：`.inc` 类目被拒时提示 `.inc`，不再写死 `.conf`（P2-2 的内核侧根因）。
- `internal/core/filewrite/declared.go` / `delete.go`：`WriteDeclared` / `DeleteDeclared` 把 `class.Suffix` 传给原语；这是 `.inc` 唯一入口（`nginx.waf.server.d`），其它 `.conf` 类目不受影响。

### 2.2 测试（`internal/core/filewrite/classsuffix_test.go`，均从 `ValidateFileWriteRequest` 到 `WriteDeclared` 真实落盘）

| 用例 | 覆盖 |
| --- | --- |
| `TestServerClassIncAcceptedEndToEnd` | server 类目 `.inc` 协议层通过 → 真实落盘（内容/路径/权限/审计） |
| `TestServerClassRejectsOtherSuffixes` | server 类目 `.conf`、`.sh` 均拒绝且**不落盘**；拒绝信息含 `.inc` |
| `TestIncSuffixOnlyForServerClass` | `.conf` 类目（`nginx.conf.d`）写 `.inc` 仍拒绝 |
| `TestWAFClassConfAcceptedEndToEnd` | waf 类目 `.conf` 不被后缀改造误伤 |
| `TestRejectPaths` 新增行 | 原语默认口径 `ValidatePath` 仍拒绝 `.inc`（不放宽直接写） |

## 3. P1-2：备份目录唯一化

### 3.1 修法

- `internal/core/filewrite/filewrite.go` 新增 `backupDirName(now)`：`<UTC 20060102T150405Z>-<纳秒9位>-<进程内序号>`；`backupDir` 供写/删共用。
- 写与删除的备份目录都改走 `backupDir`；`copyFile` 的 `O_EXCL` 保持不变（唯一目录 + 排他创建双保险）。
- 序号用 `atomic.Uint64`：即使 `Now` 被注入为固定时刻（测试/同秒），两次备份目录也不同；纳秒覆盖正常路径。

### 3.2 测试（`internal/core/filewrite/backupcollision_test.go`）

| 用例 | 覆盖 |
| --- | --- |
| `TestSameSecondDoubleWriteBackupUniqueAndRollback` | 原语层固定时钟两次覆盖写：备份路径不同、内容分别为 v0/v1、`Restore` 先回 v1 再回 v0 |
| `TestWriteDeclaredSameSecondDoubleWriteRollback` | 声明层（E2E 真实链路）固定时钟两次 `WriteDeclared`：不再 `E_BACKUP_FAILED`，第二条备份可回滚到第一次写入内容 |

## 4. P2-2：hint 按类目后缀生成（lead 授权写域扩展）

lead 裁决原文要点：授权扩展写域到 `internal/core/privilege/filewrite.go` 与 `filedelete.go`，**只改 hint 文案生成**（按 `action.PrefixClass` 取 `FileWritePrefixClasses[class].Suffix`，未声明回退 `.conf`），不动其它逻辑；补测试要求 server 类目被拒时 hint 含 `.inc`、不含误导性 `.conf`。

修法：

- `fileWriteNameHint(*pluginapi.FileWrite)` / `fileDeleteNameHint(*pluginapi.FileDelete)`：命中类目时输出「检查文件名是否以类别 `<class>` 声明的后缀 `<suffix>` 结尾（如 `kore-<插件>-<标识><suffix>`）…」；nil/未知类目回退 `.conf`。
- 四条静态 hint 全部接入：请求校验（`validateFileWriteRequest` / `validateFileDeleteRequest`，即 E2E 实际返回 hint 的路径）与错误映射（`fileWriteProtocolError` / `fileDeleteProtocolError`）。
- 错误映射函数多收一个声明参数；`filewrite_dispatch_test.go` 仅机械更新调用点（`nil` 回退 `.conf`），未改断言。

测试（`internal/core/privilege/filewrite_hint_test.go`）：

| 用例 | 覆盖 |
| --- | --- |
| `TestFileWriteHintUsesClassSuffix` | server 类目 `.conf` 被拒：经 `validateFileWriteRequest` 拿到的 hint 含 `.inc`、不含 `.conf`、保留「检查文件名」；错误映射同口径；nil 回退 `.conf` |
| `TestFileDeleteHintUsesClassSuffix` | 删除侧 server 类目 hint 含 `.inc`、不含 `.conf` |

## 5. ADR-0068 §9 T15 假设更正（append-only）

`docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md` 追加 §15（§0–§14 一字未改）：

- §15.1 更正：真机 nginx `1.22.1` 对同一被 include 文件在 `nginx -T` 只输出 **1 段**（2 个 server 各 include 一次），不是「按 include 次数重复」；§9 T15 其余两条仍成立。
- §15.2 约束：覆盖度门不得数 `.inc` 文件段，应数 site vhost `server {}` 内的 include 行；唯一性门与覆盖度门不能混；E2E 必须 ≥2 server。
- §15.3 边界与复审；§15.4 登记本卡 P0-1/P1-2 实现变更（非设计变更）；§15.5 落账（E2E 报告 task-61 / commit `a001bb0`）。

## 6. 验收命令与退出码（最终）

环境：`GOCACHE=/tmp/gocache-kfix GOTMPDIR=/tmp/gotmp-kfix`，仓库根目录。

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `go build ./...` | **0** | 无输出 |
| 2 | `go test -count=1 ./internal/core/filewrite/...` | **0** | `ok ... 0.236s` |
| 3 | `cd pkg/pluginapi && go test -count=1 ./...` | **0** | `ok pluginapi 0.032s` / `ok pluginapi/pluginapitest 0.006s` |
| 4 | `go test -count=1 ./internal/core/privilege/... ./cmd/kored/...` | **0** | `ok privilege 2.592s` / `ok cmd/kored 12.555s`（hint 改动的涟漪回归） |
| 5 | 卡片原文 `go test -count=1 ./internal/core/filewrite/... ./pkg/pluginapi/...` | **1** | `pattern ./pkg/pluginapi/...: main module (github.com/pengtang1024/kore) does not contain package ... [setup failed]`；**嵌套 module 布局导致根 module 的 `./pkg/pluginapi/...` 不可遍历，属既有事实**，按第 3 行拆分执行通过 |
| 6 | `go vet ./internal/core/filewrite/...` 与 `cd pkg/pluginapi && go vet ./...` | **0 / 0** | 无输出（额外门禁） |
| 7 | `bash scripts/thin-shell-check.sh` | **0** | `4 pass, 0 fail`（G-01 额外门禁） |
| 8 | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（WARN 为既有行数越界，不阻断） |

定向新测试命令（修复后）：

```text
go test -count=1 -run "TestServerClassIncAcceptedEndToEnd|TestServerClassRejectsOtherSuffixes|TestIncSuffixOnlyForServerClass|TestWAFClassConfAcceptedEndToEnd|TestSameSecondDoubleWriteBackupUniqueAndRollback|TestWriteDeclaredSameSecondDoubleWriteRollback" -v ./internal/core/filewrite/
# exit 0

go test -count=1 -run "TestFileWriteHintUsesClassSuffix|TestFileDeleteHintUsesClassSuffix" -v ./internal/core/privilege/
# exit 0
```

## 7. 写域与提交

改动文件（全部在授权写域内）：

| 文件 | 性质 |
| --- | --- |
| `internal/core/filewrite/filewrite.go` | P0-1 类目后缀 + P1-2 备份目录 |
| `internal/core/filewrite/delete.go` | P0-1/P1-2 对称面（删除） |
| `internal/core/filewrite/declared.go` | 声明入口注入 `class.Suffix` |
| `internal/core/filewrite/classsuffix_test.go` | 新增（P0-1） |
| `internal/core/filewrite/backupcollision_test.go` | 新增（P1-2） |
| `internal/core/filewrite/filewrite_test.go` | 仅新增 1 条默认口径反例 |
| `pkg/pluginapi/filewrite.go` | 类目后缀报错/注释（提示按类目生成） |
| `internal/core/privilege/filewrite.go` | lead 授权：hint 仅按类目后缀生成 |
| `internal/core/privilege/filedelete.go` | lead 授权：hint 仅按类目后缀生成 |
| `internal/core/privilege/filewrite_hint_test.go` | 新增（P2-2） |
| `internal/core/privilege/filewrite_dispatch_test.go` | 仅机械更新 `fileWriteProtocolError` 调用点 |
| `docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md` | 仅 append §15 |
| `.agents/verify/kfix-inc.md` | 本报告 |

`git diff` 核对：不含 `internal/core/privilege` 之外的新增逻辑改动；未改其它包、未改运行态资产、未动他人未提交文件。

提交（`[agent:kfix-inc]`，不 push / 不 amend / 不 `git add .`）：

- 本卡提交 sha：`850b913`（代码 + 测试 + ADR + 报告初稿，`git show --stat 850b913`：13 文件 / +699 / -23）。
- 回填提交：`docs(verify): 回填 kfix-inc 提交 sha`（仅本报告）。

## 8. 残余风险与诚实边界

1. **验收命令原样不可执行**：`go test ./pkg/pluginapi/...` 在根 module 下是嵌套 module（`pkg/pluginapi/go.mod`），Go 报 `main module does not contain package`；本卡按仓库既有口径拆成「根 module filewrite + 子 module pluginapi」两条（均 exit 0）。建议后续任务卡把验收命令改为拆分形式。
2. **ADR-0028 §2 文档未同步（G-06）**：该节仍描述「仅 `.conf`」与 `<CopyRoot>/<plugin>/<秒级时间戳>/<basename>` 备份形状；ADR-0028 不在本卡写域，已在本卡包注释与 ADR-0068 §15.4 登记实现变更。需后续文档卡把 §2 更新为「按类目后缀（默认 `.conf`）」与「纳秒+序号目录」，或由裁决确认冻结历史文档。删除侧 ADR-0053 同理。
3. **仅内核层闭环**：waf 插件的覆盖度门（P0-2）由 `wfix-coverage` 卡处理；`.inc` 落盘能否让 `p1Enable` 真机通过，需插件重打包 + nginx E2E 复验（本卡未起容器）。
4. **备份唯一性边界**：进程内用「纳秒 + 原子序号」；跨进程同时写同一 `CopyRoot` 且时钟落在同一纳秒理论上仍可能碰撞（`kored` 为单进程多 goroutine 模型，且按路径锁串行；不构成当前部署风险）。备份清理策略未变（不在本卡范围）。
5. **后缀大小写**：原语层用 `EqualFold`（沿用旧 `.conf` 的大小写不敏感行为）；协议层仍是大小写敏感 `HasSuffix`，声明写入口不会把 `.INC` 放进来。直接 `Write` 的 `.CONF` 行为与旧实现一致，未放宽/收紧。
6. **未改运行态**：本卡未碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未起 8787 实例；所有测试写均落 `t.TempDir()`。

## 9. 一句话结论

P0-1（`.inc` 按类目后缀放行、其它后缀仍拒）与 P1-2（同秒写备份碰撞）已先复现后修复并有正反例；P2-2 hint 在 lead 授权的 2 个 privilege 文件内按类目后缀生成；ADR-0068 §9 T15 的「按 include 次数重复」假设已 append 更正为「同一文件只 1 段」，覆盖度门应按 include 行计数。
