# task-191 验收报告：usability-check A4 清零（web/migrate-db.js）

> 执行 agent：`[agent:usability-fix]` · 日期：2026-12-01 · 仓：`kore`（`main`）
> 代码提交：`daaacb9`（`fix(web): 数据库迁移页用户文案去内部术语「实例」改称「连接」并补连接名指引`）；本报告为随后追加的文档提交
> 未 push / 未 amend / 未 `git add .`；写域 = `web/migrate-db.js` + 本报告
> 上下文：`wire-routes` 报告 §7.2 记录 task-185 引入的 5 条 A4 FAIL（非本轮引入，但门禁红需清）

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| A4 FAIL 数 | ✅ 5 → 0 | 修改前日志 5 条 `[FAIL] A4 web/migrate-db.js`；修改后 `0 pass, 502 warn, 0 fail, 195 unverified` |
| `usability-check --no-run-tests` 退出码 | ✅ 1 → 0 | 修改前 `EXIT_BEFORE=1`（含 G-33 收敛 FAIL）；修改后 `EXIT_AFTER=0` |
| 用户可见文案 | ✅ 零「实例」等内部术语 | `grep -n "实例" web/migrate-db.js` 零命中（改动前 6 处，5 处字符串 + 1 处头注释） |
| 可操作指引 | ✅ 补 | 标签/占位符/ARIA/帮助各给「对象 + 默认行为 + 到哪看已有值」，未删原功能 |
| 语法 | ✅ | `node --check web/migrate-db.js` exit 0 |
| 写域 | ✅ | 代码提交 `git show --stat` 仅 `web/migrate-db.js`（9+/6-） |

**一句话**：A4 判据未放宽、脚本未改、未登记豁免，仅把 `web/migrate-db.js` 的 5 处内部术语改写成「连接」口径并补齐取值指引，门禁由 5 fail/exit 1 收敛到 0 fail/exit 0。

## 1. 规则依据（原文，不改判据）

| 来源 | 原文 | 对本次改动的约束 |
| --- | --- | --- |
| `scripts/usability-check.sh:15` | `A4 用户可见字符串零内部术语（实例 / 生命周期 / capability / revision）` | 这 4 个词不得出现在用户可见字符串里 |
| `scripts/usability-check.sh:71` | `JARGON = ["实例", "生命周期", "capability", "revision"]` | 禁词表固定，脚本未改 |
| `scripts/usability-check.sh:183-201` | `scan_jargon()`：JS/HTML 只扫**字符串字面量**；整行 `//` / `*` / `/*` / `<!--` 注释跳过 | 变量名/JSON 字段名 `instance` 不必改，只改展示文案 |
| `scripts/usability-check.sh:204-213` | `a4()` / `a4_shell()` 覆盖 `web/*.js` | 本页属于该扫描面 |
| `docs/USABILITY.md:53` | 不用「实例」等内部术语，用「数据库连接」这类白话 | 选用「连接 / 数据库连接」而非新造词 |
| `docs/USABILITY.md:62` | 术语对照：`实例 / instance → 数据库连接` | 与主壳数据库页既有 UI 用词一致（`web/db.js` / `web/db-mysql.js` 也用「连接」） |
| `kore/AGENTS.md` 产品易用性四原则 ④ | 小白能看懂：配置项有中文标签 + 一行帮助；禁用「实例 / 生命周期 / capability / revision」 | 每处改写都给出「是什么 / 留空怎样 / 去哪看」 |

**未做的事（防作弊口径）**：未修改 `scripts/usability-check.sh`、未往 `scripts/usability-pending.txt` 加豁免、未删功能、未把 FAIL 改成 WARN。

## 2. 5 条 before / after（行号为改动后文件）

| # | 位置（改后） | before（用户可见原文） | after（用户可见原文） | 补的对象 / 下一步 |
| --- | --- | --- | --- | --- |
| 1 | `web/migrate-db.js:186` 表单标签 | `目标实例（可留空）` | `目标连接名（可留空，默认用 default 连接）` | 对象=目标数据库连接；留空语义写进标签 |
| 2 | `web/migrate-db.js:189` 输入占位符 | `留空 = 插件里的 default 或第一个可用实例` | `留空 = 使用插件里的 default 连接或第一个可用连接` | 明确「留空」的实际选择顺序 |
| 3 | `web/migrate-db.js:190` ARIA 标签（读屏） | `目标数据库实例名` | `目标数据库连接名（插件内的连接标识）` | 读屏用户同样拿到对象与来源 |
| 4 | `web/migrate-db.js:242` 目标端面板副标题 | `插件 / 实例 / 连通性` | `插件 / 连接 / 连通性` | 面板三列与行标签同口径，不再中途换词 |
| 5 | `web/migrate-db.js:253` 目标端键值行标签 | `实例` | `连接` | 单个键值标签也要能让小白对上「数据库页里的连接」 |

**额外补强（同一写域，未新增功能）**：`web/migrate-db.js:191-193` 在输入框下补一行帮助文案——

```text
连接名来自目标数据库插件的连接配置，通常是 default；留空时自动用 default，
没有 default 时用第一个可用连接。已有连接名可在「数据库」页查看。
```

这行同时补了「从哪来（插件连接配置）+ 默认行为 + 去哪查看（数据库页）」，对应四原则 ④ 的「一行帮助」。
另把文件头注释（`web/migrate-db.js:8`，非用户可见）的「插件/实例状态」同步为「插件/连接状态」，避免后续扫描口径变化时再踩同一坑。

**未改的**：`instance` 变量名、`{path,panel,instance}` 请求字段、CSS 类名 `migdb-*`、接口调用路径、预览/应用/回读逻辑全部保持原样（`git diff` 仅 9+/6-）。

## 3. 复跑证据（命令 + 退出码 + 关键输出）

### 3.1 修改前基线

```console
$ bash scripts/usability-check.sh --no-run-tests > /tmp/usability-before.log 2>&1; echo $?
1
$ grep '^\[FAIL\]' /tmp/usability-before.log
[FAIL] A4 web/migrate-db.js: 第 186 行用户可见字符串含「实例」: 目标实例（可留空）
[FAIL] A4 web/migrate-db.js: 第 189 行用户可见字符串含「实例」: 留空 = 插件里的 default 或第一个可用实例
[FAIL] A4 web/migrate-db.js: 第 190 行用户可见字符串含「实例」: 目标数据库实例名
[FAIL] A4 web/migrate-db.js: 第 239 行用户可见字符串含「实例」: 插件 / 实例 / 连通性
[FAIL] A4 web/migrate-db.js: 第 250 行用户可见字符串含「实例」: 实例
[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限
```

### 3.2 修改后复跑（验收命令）

```console
$ bash scripts/usability-check.sh --no-run-tests > /tmp/usability-after2.log 2>&1; echo $?
0
$ grep -E "usability-check: .*(pass|fail)" /tmp/usability-after2.log
usability-check: 0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）
$ grep -c '^\[FAIL\]' /tmp/usability-after2.log
0
$ grep -c "migrate-db" /tmp/usability-after2.log
0
```

### 3.3 语法与残留

```console
$ node --check web/migrate-db.js; echo $?
0
$ grep -n "实例" web/migrate-db.js; echo $?
（无输出，退出码 1 = 零命中）
```

### 3.4 为什么没跑「不带 --no-run-tests」的全量门禁

`--no-run-tests` 只跳过 A1 的 `GOWORK=off go test -run ZeroParam` 真跑（`scripts/usability-check.sh:124-140`），其余 A2–A7 与 G-33 判定完全一致。本次改动是纯前端字符串字面量，**零 Go 文件变更**，A1 的 ZeroParam 用例不受影响；本卡验收命令即任务卡指定的 `--no-run-tests`。若需要全量（含 A1 真跑）证据，可在 CI 或后续卡补跑，不阻塞本卡判定。

## 4. 写域与提交

```console
$ git show --stat --format="%h %s" daaacb9
daaacb9 [agent:usability-fix] fix(web): 数据库迁移页用户文案去内部术语「实例」改称「连接」并补连接名指引 (task-191)
 web/migrate-db.js | 15 +++++++++------
 1 file changed, 9 insertions(+), 6 deletions(-)
```

- 提交前 `git status --short web/migrate-db.js`：只有本 agent 的 `M`，无他人未提交改动夹带。
- 精确路径提交（`git commit -m ... -- web/migrate-db.js`），未 `git add .`、未 amend、未 push。
- 工作区其余 `??` 文件为其它 agent 的未跟踪产物，未纳入本次提交。

## 5. 残余风险与后续建议（如实披露，未在本卡处理）

1. **后端错误/提示文案仍含「实例」**：页面「状态：」「怎么办：」区域直接渲染后端 `reason` / `hint`，其中仍有内部术语——
   `internal/core/httpapi/handlers_migrate_db.go:251,252,257,264,265,269`（如「读取 <plugin> 实例失败」「实例 <name> 不存在」「可选实例：…」）与
   `internal/core/httpapi/siteimport_db.go:1164,1304`。A4 只扫 `web/*.js` 字符串字面量，所以门禁为绿；但用户在实际报错态仍可能看到「实例」。
   建议另开卡把 Go 侧用户可见文案统一改「连接」，本卡写域不含 Go，未越界修改。
2. **G-28 双端截图未产出**：本次是纯文案替换 + 一行帮助，未改布局/交互；本卡写域只允许两个文件，故未产出 PC/手机截图。若按 G-28 需视觉验收，请由 lead 另派截图卡（页面路径：配置迁移 hub → 数据库迁移页签）。
3. **无自动化测试覆盖该文案**：A4 即该文案的自动化判据（已由红转绿）；未新增 JS 测试，避免为一次文案改动引入测试框架。

## 6. 一句话

5 条 A4 FAIL 全部清零、门禁退出码 0、语法通过、提交只含写域；内部术语禁词表与判据零放宽，剩余同类风险在后端 Go 文案（已定位行号，留作后续）。
