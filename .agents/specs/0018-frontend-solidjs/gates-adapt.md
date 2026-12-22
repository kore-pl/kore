# 0018 · G-33 可用性门禁换源（ADR-0080 阶段1）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：完成（脚本自测全绿；完整门禁的 2 条 A1 FAIL 为宿主沙箱限制，见 §5）
> 任务：gates-adapt（Timeline `tree-55511702ab6ffe3f` / `tasks=gates-adapt`）· implementer：gates-adapt2
> 写域：`scripts/usability-check.sh`、`web/usability.yaml`、`scripts/usability-pending.txt`、
> `.agents/QUALITY-GATES.md`（G-33 段落）、本报告
> 源码未改：`web/src/**`、`Makefile`、旧 `web/*.js`、ADR、BOARD、LOG 均未触碰。

## 1. 结论

`scripts/usability-check.sh` 的判定真源已从旧 `web/*.js` 切到 SolidJS 主壳 `web/src/**`：
一级菜单取 `Shell.tsx` 的 `HUB_DEFS`，视图全集取 `views/registry.tsx` 的 `VIEW_KEYS`，
术语扫描取 `web/src` 的用户可见文案。旧布局不再参与任何判定；新结构缺失或格式漂移一律显式 FAIL。
判据原文未改，覆盖面只增不减（§3）。`--self-test` exit 0；`--no-run-tests` exit 0（0 fail）；
完整运行 exit 1，仅 2 条 A1 因宿主沙箱无法真跑（§5）。

## 2. 新解析口径

| 判据 | 新口径 |
| --- | --- |
| A1 | 不变：插件仓必须有 `func Test*ZeroParam` in-process 用例，并 `GOWORK=off go test -run ZeroParam -count=1 ./...` 真跑。代码逐字节未改（已 diff 核对）。 |
| A2 | 不变：`info.json.presets` 必填且为数组；create 类插件不得为空。代码逐字节未改。 |
| A3 | 不变：`invalid("...")` 字面量 ≥8 字且含「请/应/需/例/如」；变量入参计入 `unverified`。代码逐字节未改。 |
| A4 | 主壳扫 `web/src/**/*.ts|*.tsx`：① 字符串字面量（含模板串），命中条件 = 含中文 **或** 含术语，且不是 `nav.dashboard` 形态的 i18n key；② JSX 文本节点（`>文案<`，先剥掉 `{...}` 表达式，避免 `row.capability` 这类标识符误报）。注释（`//`、`/* */`）先剥离，行号不漂。插件 `web/*.js|*.html` 旧口径原样保留。 |
| A5 | 遍历 `registry.tsx` 的 `VIEW_KEYS`，逐个查 `web/src/views/<key>/index.tsx`：文件必须存在，且含 `<EmptyState` / `empty-state`，并含 `button(` / `<button` / `navigate(` / `scrollIntoView` / `href=` / `onAction=` 之一。未迁移 stub 同样逐个过检，不因「只是占位」跳过。 |
| A6 | 解析 `Shell.tsx` 的 `HUB_DEFS`：只数对象深度 1 的 `id:`（tab 的 `sub:`、分区的 `view:`、嵌套对象里的 id 都不算）。≤10 项；`store` 与 `plugins` 不得同时是一级 id。注册表解析失败 → 显式 FAIL。tab 推荐提示改为数每个 hub 的 `tabs: [...]` 里的 `sub:`（单 hub ≤6 / 全站 ≤24，只 INFO/WARN）。 |
| A7 | 仍读 `web/usability.yaml` 的 `views.<id>.main_flow`；id 全集改为 `VIEW_KEYS`（45 个），缺标注 / >3 步即违规。yaml 里多出不在全集内的条目只打 INFO，不改 exit code。 |

解析目标（路径常量，均可用环境变量覆盖以支撑自测）：

```text
web/src/Shell.tsx                 ← A6 一级菜单 + tab 计数提示
web/src/views/registry.tsx        ← A5/A7 视图 key 全集
web/src/views/<key>/index.tsx     ← A5 逐视图空状态
web/src/**/*.ts|*.tsx             ← A4 主壳术语扫描
web/usability.yaml               ← A7 主流程标注
```

旧 `web/*.js` 的注册表搜索（`SHELL_ROUTES|HUB_DEFS|HUB_ROUTES|FIRST_LEVEL_ROUTES`）已整段移除，
不做补充解析，也不作为 fallback——旧布局无法再决定任何结果。

## 3. 判据前后对照与「不放宽」的证明

| 判据 | 旧口径 | 新口径 | 强度 |
| --- | --- | --- | --- |
| A4 | 旧 `web/*.js` 字符串字面量 + 插件 web | `web/src` 字面量 + JSX 文本节点 + 插件 web | **不宽**：新增 TSX 文本节点覆盖；唯一的「少扫」是显式排除 i18n key（`nav.x` 这类 key 不是用户文案），含术语的非 key 字符串仍扫 |
| A5 | 注册表引用到的懒加载模块 + 内联视图（实测仅 3 个文件） | `VIEW_KEYS` 全集 45 个 `index.tsx` | **不宽**：3 → 45，每个都必须有空状态 + 跳转；文件缺失直接 FAIL |
| A6 | 任意 `web/*.js` 里 4 种注册表名，数 `id:` | `Shell.tsx` 的 `HUB_DEFS`，数深度 1 的 `id:` | **持平**：两条硬判据（≤10、store/plugins 不并存）与 FAIL-on-unparsable 完全保留；只是真源从「可能多处漂移的旧文件」收窄到唯一主壳文件 |
| A7 | 一级菜单 id（10 个） | `VIEW_KEYS`（45 个） | **不宽**：需要标注的 id 从 10 扩到 45 |
| A1/A2/A3 | 插件仓 | 插件仓 | **持平**：代码逐字节相同（`diff` 验证 `A1-A3 IDENTICAL`） |

硬判据代码本身没有放宽：A6 的两个 `add()` 条件、A7 的 `>3` 与缺标注、A5 的「空状态 + 跳转」两项要求都原样保留；
`report()` 的分层（未登记 = FAIL、登记 N 条只豁免前 N 条）也未改。

## 4. 自测结果

### 4.1 `bash scripts/usability-check.sh --self-test` → exit 0

7 个 fixture 全过（原 6 个保留，新增反例⑤）：

```text
[OK] 正例（backup 式：预设+好文案+无术语+≤10 导航+标注完整）: 违规 0 条
[OK] 反例① 去掉 presets: 违规 1 条        （A2）
[OK] 反例② message 改成纯错误码: 违规 1 条  （A3）
[OK] 反例③ UI 字符串加「实例」: 违规 2 条    （A4 ×2：插件 web/index.html + web/src/bad-copy.ts）
[OK] 反例④ 导航加到 11 项（并让 store/plugins 并存）: 违规 2 条  （A6 ×2）
[OK] 反例⑤ 视图缺空状态与跳转: 违规 2 条     （A5 ×2，新增）
[OK] tab 超推荐值（单 hub 7 个）仍 INFO/WARN 且 exit 0
[OK] self-test 全部通过：正例 PASS、5 个反例均被拦下、tab 超推荐值仍 exit 0
```

### 4.2 `bash scripts/usability-check.sh --no-run-tests` → exit 0

（`--no-run-tests` 跳过 A1 的 go test，用于看静态判据；完整运行见 4.3）

```text
[WARN] A4 web/src/api/client.ts: 第 260 行用户可见字符串含「实例」: 当前实例不支持该功能（存量豁免）
[WARN] A5 web/src/views/dashboard/index.tsx: 无空状态（EmptyState / empty-state）（存量豁免）
[WARN] A5 web/src/views/runtimes/index.tsx: 无空状态（EmptyState / empty-state）（存量豁免）
[WARN] A5 web/src/views/settings/index.tsx: 无空状态（EmptyState / empty-state）（存量豁免）
usability-check: 0 pass, 280 warn, 0 fail, 274 unverified（27 插件 / 10 一级菜单 / 45 视图）
tab 计数（推荐提示，不影响判定）：10 hub / 24 tab，单 hub ≤6 / 全站 ≤24
```

A6/A7 已零违规：10 个一级菜单（≤10，`plugins` 只是 store hub 内的 tab）；45 个视图全部有 `main_flow`。

### 4.3 `bash scripts/usability-check.sh`（完整，含 A1 真跑）→ exit 1

```text
usability-check: 0 pass, 280 warn, 2 fail, 274 unverified（27 插件 / 10 一级菜单 / 45 视图）
tab 计数（推荐提示，不影响判定）：10 hub / 24 tab，单 hub ≤6 / 全站 ≤24
[FAIL] A1 site: ZeroParam 真跑失败: ... @v/v0.6.3.lock: read-only file system
[FAIL] A1 waf:  ZeroParam 真跑失败: ... FAIL github.com/pengtang1024/kore-plugin-waf/tests/e2e
[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限
```

除这 2 条 A1 外全部为 WARN（已登记存量）；A4/A5/A6/A7 无未登记 FAIL。

## 5. FAIL 逐条分析

| FAIL | 是真问题还是 pending 未登记 | 结论 |
| --- | --- | --- |
| `A1 site` | 都不是：宿主沙箱把 Go 模块缓存挂成只读（`/home/pt/go/pkg/mod/cache/download/.../@v/v0.6.3.lock: read-only file system`）。用例存在，是运行环境被拦。 | 不登记 pending（A1 的 pending 语义是「没有 ZeroParam 用例」，登记会掩盖真实失败）。需在有可写模块缓存的 VM / 宿主复跑。 |
| `A1 waf` | 都不是：`tests/e2e` 的 TestMain 调 `unshare`，本沙箱不允许（`unshare: unshare 失败: 不允许的操作`）；`internal/wafop` 的 ZeroParam 用例本身 `ok`。 | 同上，不登记 pending；需在允许 unshare 的环境复跑。 |

这两条与 BOARD 历史记录里的同类沙箱拦截一致（只读 Go 缓存 / 模块下载拦截），不是本轮脚本改动引入的。

## 6. 改动文件

| 文件 | 改动 |
| --- | --- |
| `scripts/usability-check.sh` | A4/A5/A6/A7 解析换源到 `web/src`；A1–A3 与插件 A4 逻辑未变；新增一个 A5 自测 fixture；注释与判据说明同步。 |
| `web/usability.yaml` | 45 条 `views.<VIEW_KEYS>.main_flow`：已迁移视图写真实主流程，占位 stub 如实写「打开页面 → 返回概览」并注明迁移后必须更新。 |
| `scripts/usability-pending.txt` | 新增 `A4 web/src/api/client.ts 1`、`A5 web/src/views/dashboard/index.tsx 1`、`A5 web/src/views/runtimes/index.tsx 1`、`A5 web/src/views/settings/index.tsx 1`（均带原因与移除条件）；移除旧 `A4 web/alerts.js 2` / `A4 web/app.js 1`（旧文件不再被解析，属于「不再检查」而非「已修好」，已注释说明）。runtimes 是并发迁移卡 20:31 刚落地的真实视图，缺空状态属真实缺口，由该卡 owner 补齐。 |
| `.agents/QUALITY-GATES.md` | G-33 行与 §7.1 的 A4–A7 实现口径、解析口径说明、§7.5 自证 fixture 计数同步。 |
| `AGENTS.md` | **未改**：G-33 行只写判据，不含解析目标，无需改动。 |

## 7. 未验证项

1. **完整门禁的 A1 全绿**：本宿主只能得到 2 条沙箱性 FAIL（§5），需在 VM 或可写 Go 缓存 + 允许 unshare 的环境复跑；本次未在 VM 验证。
2. **`make check` 第 20 段**：本次只按要求跑脚本自测，没有跑整个 `make check`（项目构建/聚合门禁不在本卡范围）。
3. **并发写入**：`web/src/**` 正被其它迁移卡实时改写。A5 的三条 pending 条目是 2026-12-22 20:3x 的快照（期间 runtimes 从 stub 变成真实视图并新增了一条 A5）；相关视图补齐空状态后，门禁会提示「清单条目已不再违规」，届时删除对应行即可（本卡不改 `web/src`）。
4. **G-28 双端截图 / 真浏览器 E2E**：与门禁换源无关，本卡未做。
5. **A4 静态扫描的已知局限**：正则字面量里若含引号可能使注释剥离失步（当前 `web/src` 无此写法）；模板串 `${...}` 内的注释不会被剥离。属于静态解析的边界，不影响当前判定。
