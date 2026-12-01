# task-195 验收报告：迁移/导入后端文案去内部术语「实例」→「连接」

> 执行 agent：`[agent:ux-wording-go]` · 日期：2026-12-01 · 仓：`kore`（`main`）
> 写域：`internal/core/httpapi/handlers_migrate_db.go`、`internal/core/httpapi/siteimport_db.go`、本报告
> 口径来源：[docs/USABILITY.md](../../docs/USABILITY.md) §4 原则 4 + §4.1 术语对照（「实例 / instance」→「连接」）
> 约束：只改面向用户的 `reason`/`hint` 字符串，不改逻辑、不改错误码、不放宽判据、不改 JSON 字段名（`instance` 仍是协议字段）

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 改动处数 | 9 处（7+2） | §1 逐处表 |
| 面向用户的「实例」清零 | ✅ 0 处 | §2 grep 2，`EXIT=1`（无匹配） |
| 测试期望同步 | 无需改（无测试断言旧串） | §3 grep，`EXIT=0` 仅命中测试自身「隔离实例」日志 |
| `go build ./...` | ✅ exit 0 | §4 |
| `go test -count=1 ./internal/core/httpapi/...` | ✅ exit 0（24.156s） | §4 |
| `bash scripts/usability-check.sh --no-run-tests` | ✅ exit 0（0 fail / 502 warn / 195 unverified，全部为存量 WARN） | §4 |
| 提交 | `[agent:ux-wording-go]` 精确路径提交，未 push / 未 amend / 未 `git add .` | §5 |

## 1. 逐处 before / after

### 1.1 `internal/core/httpapi/handlers_migrate_db.go`（7 处）

| 行 | 位置/场景 | before | after |
| --- | --- | --- | --- |
| 144 | 预览入口：元数据库路径校验失败的 hint | `…1Panel 也可在「数据库」页先确认实例已配置` | `…1Panel 也可在「数据库」页先确认连接已配好` |
| 251 | 预览：读取目标插件连接列表失败的 reason | `读取 <plugin> 实例失败` | `读取 <plugin> 的连接失败` |
| 252 | 同上 hint | `到「数据库」页确认插件能正常连上实例` | `到「数据库」页确认插件里的连接能正常连上（默认用第一条可用连接）` |
| 257 | 目标引擎没有任何连接时的 reason | `<MySQL> 没有可用实例` | `<MySQL> 还没有可用的连接` |
| 264 | 显式指定的连接名不存在（reason） | `实例 <name> 不存在` | `连接 <name> 不存在` |
| 265 | 同上 hint（给可选对象） | `可选实例：default、…` | `可选连接：default、…` |
| 269 | 连接不可达时的 reason | `实例 <name> 连不上` | `连接 <name> 连不上` |

### 1.2 `internal/core/httpapi/siteimport_db.go`（2 处）

| 行 | 位置/场景 | before | after |
| --- | --- | --- | --- |
| 1164 | 站点导入预览：目标端库列表读不到时的 hint | `先到「数据库」页确认能正常连上目标实例，再回来预览（预览必须先知道哪些库已存在）` | `先到「数据库」页确认能正常连上目标连接（默认用第一条可用连接），再回来预览（预览必须先知道哪些库已存在）` |
| 1304 | 应用阶段：目标端未解析的 error message | `<MySQL> 目标端未解析（插件未安装或实例不可用）` | `<MySQL> 目标端未解析（插件未安装或连接不可用）` |

### 1.3 同类文件核查

| 文件 | 是否含面向用户「实例」 | 处理 |
| --- | --- | --- |
| `internal/core/httpapi/handlers_migrate_cron.go` | 无 | 不改 |
| `internal/core/httpapi/siteimport_cron.go` | 无 | 不改 |
| `internal/core/httpapi/siteimport_rewrite.go` | 无（该文件由并发轨道新增，非本卡写域） | 不改 |
| `internal/core/httpapi/handlers_migrate_rewrite.go` | 文件不存在 | — |

## 2. grep 复核（命令 + 原文）

### 2.1 写域文件剩余「实例」（全部为内部注释/协议字段，非用户可见）

```console
$ grep -n "实例" internal/core/httpapi/handlers_migrate_db.go internal/core/httpapi/siteimport_db.go \
    internal/core/httpapi/handlers_migrate_cron.go internal/core/httpapi/siteimport_cron.go
internal/core/httpapi/handlers_migrate_db.go:9://   - 两个端点都要求 system:admin（预览会读目标实例的库列表，应用会写库与账号）。
internal/core/httpapi/handlers_migrate_db.go:39:	// migrateDBPreviewTimeout 覆盖「读源库 + 探测目标实例 + 列现有库」。
internal/core/httpapi/handlers_migrate_db.go:51:	Instance string `json:"instance"` // 目标实例名；空 = 取插件里的 default 或第一个可用实例
internal/core/httpapi/handlers_migrate_db.go:70:// authorizeMigrateDB 要求 system:admin：预览暴露目标实例库清单，应用会写库与账号。
internal/core/httpapi/handlers_migrate_db.go:202:// resolveMigrateDBTargets 解析源库里出现的每个引擎：插件是否可用、用哪个实例、现有库清单。
internal/core/httpapi/handlers_migrate_db.go:284:// pickMigrateDBInstance 选实例：显式名字优先，其次 default，其次第一个可达实例。
internal/core/httpapi/handlers_migrate_db.go:310:// migrateDBInstanceNames 拼接实例名列表（给「怎么办」文案）。
internal/core/httpapi/handlers_migrate_db.go:351:// instancesParams 是 <plugin>.instances 的入参（空对象 = 列全部实例）。
internal/core/httpapi/handlers_migrate_db.go:447:// Instances 列目标插件的实例与连通性。
internal/core/httpapi/siteimport_db.go:1025:// migrateDBTarget 是一个目标引擎的可用性状态（插件 / 实例 / 已存在库）。
internal/core/httpapi/siteimport_db.go:1225:// migrateDBInstance 是目标插件里的实例视图。
EXIT=0
```

以上 11 条均为**代码注释或内部类型/协议字段说明**，不会出现在 API 返回给用户的文案里；`json:"instance"` 为既有协议字段，按「不改逻辑/不放宽协议」保留。

### 2.2 面向用户的字符串复核（排除注释行/结构体 tag）：0 命中

```console
$ grep -n "实例" internal/core/httpapi/handlers_migrate_db.go internal/core/httpapi/siteimport_db.go \
    | grep -v ":\s*//" | grep -v '`json'
EXIT=1        # 无匹配 = 面向用户的「实例」已清零
```

### 2.3 A4 门禁口径

`scripts/usability-check.sh` 的 A4 只扫描 `web/*.js` 与插件 `web/`，不覆盖后端 Go 文案；本卡按 docs/USABILITY.md §4.1 人工口径自查，grep 结果如上。

## 3. 测试期望同步核对

```console
$ grep -rn "没有可用实例\|可选实例\|连上实例\|连上目标实例\|实例不可用\|实例失败" --include=*_test.go internal/
internal/core/httpapi/siteimport_cron_test.go:843:		t.Skipf("跳过：构建独立实例失败（%v）；构建输出尾部：%.600s", err, out)
internal/core/httpapi/siteimport_cron_test.go:912:		t.Skipf("跳过：请求隔离实例失败（%v）", err, out)
EXIT=0
```

两条命中是**测试自身**关于「隔离实例（独立 kored 进程）构建/请求失败」的 skip 日志，与被改的产品文案无关；其余迁移/导入测试（`siteimport_db_test.go`、`handlers_migrate_test.go`）对 `Reason`/`Hint` 只断言非空或 fixtures 自带原因串，不含本次旧文案。**结论：无需修改任何测试期望，断言强度未变；`go test` 全绿证明无隐藏引用。**

## 4. 门禁命令与退出码

```console
$ mkdir -p /tmp/gocache-uxgo /tmp/gotmp-uxgo
$ export GOCACHE=/tmp/gocache-uxgo GOTMPDIR=/tmp/gotmp-uxgo
$ go build ./...
BUILD_EXIT=0

$ go test -count=1 ./internal/core/httpapi/...
ok  	github.com/pengtang1024/kore/internal/core/httpapi	24.156s
TEST_EXIT=0

$ bash scripts/usability-check.sh --no-run-tests
usability-check: 0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）
tab 计数（推荐提示，不影响判定）：8 hub / 20 tab，单 hub ≤6 / 全站 ≤24
UX_EXIT=0
```

- usability 的 502 条 WARN 均为 `usability-pending.txt` 存量豁免（A3 文案/A4 capability 等），本卡未新增违规、未动 pending 清单。
- 期间 `go build` 先失败于并发轨道正在编写的 `siteimport_rewrite.go:400 declared and not used: lines`（非本卡改动）；待其定稿后重跑，exit 0。该文件不在本卡提交内。

## 5. 提交

- 代码提交：`5ca1536a7d6d0670853852bcb9f4719acc47ff82`（`[agent:ux-wording-go]`，精确路径 `internal/core/httpapi/handlers_migrate_db.go`、`internal/core/httpapi/siteimport_db.go`）
- 未 push、未 amend、未 `git add .`；`git diff` 只含上述两个文件（`server.go` 的并发改动未纳入本提交）。

## 6. 残余与边界

1. **代码注释仍写「实例」**（11 处，见 §2.1）：不在用户可见面，且 `json:"instance"` 协议字段名保留，故未动；若后续统一内部术语可单独开「注释/代码标识符」清理卡（属重构，不在本卡「只改文案」范围）。
2. **`scripts/usability-check.sh` A4 不覆盖后端 Go 文案**：本卡清理无法被现有自动门禁防回归。若要防回退，需扩展 A4 扫 `internal/core/httpapi/*.go` 用户文案（会与「变量入参无法静态核对」及注释混淆），建议单独评估，不在本卡擅自改门禁。
3. **其他模块仍面向用户使用「实例」**（如 `handlers_sessions.go`「当前实例未启用登录」、`handlers_security.go`、`handlers_restart.go`、`handlers_captcha.go`、`handlers_password.go`）：语义是「kore 自身这个运行实例」，不是「插件里的数据库连接」，按术语表是否要改需产品裁决；`web/db-mysql.js:78` 已在前端把 `实例|instance` 统一转成「连接不存在…」。这些均不在本卡写域。
4. `siteimport_rewrite.go` 为并发轨道在途新增文件，本卡仅按任务要求 grep 复核其无同类用户文案，未编辑、未提交。
