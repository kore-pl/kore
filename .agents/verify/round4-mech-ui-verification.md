# task-54 · Round4 独立复核：mech-p2 四项 + WAF UI 三 P2

- 角色：G-09 verifier（独立于实现者；未复用实现者结论，未运行实现者 harness）
- 任务卡：task-54；日期：2026-11-30；工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`
- 被验 HEAD：`bb911ca`；被验代码提交：`c0720c6`（mech-p2，父 `6111cc9`）、`b94f174`（WAF UI，父 `ede8f68`）；配套证据提交：`e46d766`、`74ea2aa`
- 写域：仅本文件。未 push / 未 amend / 未 `git add .`；被验代码零改动（见 §7）。

## 0. 总评

**PASS。未发现新增 P0/P1/P2 阻断级问题；2 条 P2 观察均为实现者已披露的边界，不改变本次验收。**

- mech-p2 四项全部独立复跑通过：case-check 7 例自测与 prune 生效、scenario 空版本 fail-closed 且不误伤同 id 不同版本、uninstall `Stopped` 只认停止确认值、store-check 2–3 段 semver 漂移命中。
- WAF UI 三条 P2 的「代码四点半 + 行为反证」全部成立：修复后 harness **18 PASS / 0 FAIL**；同一 harness 跑修复前二进制 `ede8f68` 为 **9 PASS / 9 FAIL**，失败点精确落在三条 P2 上（幂等提示、确认快照、UNSUPPORTED 回滚/步骤、hint 去重）。
- 四道门禁（`go test` / `case-check` / `store-check` / `docs-check`）与 `node --check` / `make frontend` 全部 exit 0。
- 我自造的 4 个 mech 变异全部被对应测试/自测抓红；所有变异都在 `/tmp` 的 `c0720c6` 解包副本内完成，工作树零改动，还原后与提交 blob `cmp` 一致。

## 1. 逐项判定

| 项 | 验收点 | 独立实测 | 判定 |
| --- | --- | --- | --- |
| A1 | case-check `--self-test` 7 例；/tmp 副本缓存不误报；实际耗时对比 251s 基线 | self-test `7 pass, 0 fail` exit 0；全量 **42.91s**（干净复跑）/ 45.12s（首次与 go test 并发）→ `27 pass, 1 warn, 0 fail` exit 0；`.tmp` 实测 **1.2G / 18014 文件**且被 prune（自测 5 个缓存目录 0 误报 + `src/` 真实冲突恰 1 组） | PASS |
| A2 | scenario 空版本重复 fail-closed；同 id 不同版本不误伤 | `TestLoadScenarioIndexRejectsDuplicateEmptyVersion`、`...AllowsSingleEmptyVersion` 均 PASS（exit 0）；错误文案含 `E_INVALID`/`重复条目`/`echo@（空版本）`/`sha256 无法确定`；单条空版本 + 同 id `0.1.0` 仍合法、摘要表无 `echo@` | PASS |
| A3 | uninstall `Stopped` 确认值；`TestUninstallStopped*`；读装配代码；变异反证；API 变更面 | 4 个 `TestUninstallStopped*` 全 PASS；全量 `TestUninstall*` **10/10 PASS**；`uninstall.go:109,143` 只认 `stopConfirmed`；装配 `serve_plugin_uninstall.go:47-56` 先 Snapshot 判活态再 Stop；变异「忽略确认值」→ 2 用例 FAIL；`Stop` 生产注入仅该文件 1 处，HTTP `stopped` 字段形状未变 | PASS |
| A4 | store-check 2 段 semver 漂移命中；`--self-test` 6 例 | self-test `6 pass, 0 fail` exit 0；全量 `24 pass, 0 fail, 0 warn`，`DIST 234 一致 / 0 缺件 / 25 未收录`；独立夹具（非其 self-test）`info=0.1.2 + README doc=0.1` 命中 `DOC_VERSION_DRIFT … doc=0.1 (file README.md:1)`；`info=1.2 + docs=1.2` 0 warn；变异回三段 → 反例③红 | PASS |
| A5 | 门禁：go test 指定包；case/store/docs-check 退出码 | `go test ./cmd/kored/... ./internal/core/installer/...` exit 0（19.13s；13.872s + 0.906s）；case-check/store-check/docs-check 均 exit 0 | PASS |
| B1 | WAF 代码四点半：幂等分支、参数快照、UNSUPPORTED steps、hint 去重 | 逐点代码核对成立（见 §4）；行号与语义一致，未见旁路 | PASS |
| B2 | 独立行为反证（自写 /tmp harness） | 修复后 **18 PASS / 0 FAIL** exit 0；修复前 `ede8f68` 二进制 **9 PASS / 9 FAIL** exit 1，失败恰好覆盖三条 P2（含提交体 `rate=777,status=429` 反例） | PASS |
| B3 | `node --check`；`make frontend` 退出码 | `node --check web/waf.js` exit 0；`make frontend` exit 0（首屏 91092 B / 307200 B；i18n 增量 2941 B / 3072 B；首屏漂移 WARN 为存量） | PASS |

## 2. 命令与退出码（全部真跑）

```text
$ bash scripts/case-check.sh --self-test
case-check self-test: 7 pass, 0 fail
exit 0

$ /usr/bin/time -f 'ELAPSED=%e' bash scripts/case-check.sh      # 干净复跑
case-check: 27 pass, 1 warn, 0 fail
ELAPSED=42.91
exit 0
# 改动前基线 251.01s 引自 mech-p2-r4.md §1.1（实现者自报，我未复跑旧脚本）；
# 同机同工作区口径（.tmp 1.2G / 18014 文件），约 5.85x。

$ go test -count=1 -timeout 300s ./cmd/kored/... ./internal/core/installer/...
ok   github.com/pengtang1024/kore/cmd/kored                       13.872s
ok   github.com/pengtang1024/kore/internal/core/installer         0.906s
exit 0   # 墙钟 19.13s

$ go test -count=1 -v -run 'TestUninstallStopped' ./internal/core/installer/
--- PASS: TestUninstallStoppedTrueForRunningPlugin
--- PASS: TestUninstallStoppedFalseWhenStopConfirmsNoInstance
--- PASS: TestUninstallStoppedFalseForAlreadyStoppedPlugin
--- PASS: TestUninstallStoppedFalseWithoutStopHook
exit 0

$ go test -count=1 -v -run 'TestUninstall' ./internal/core/installer/
10/10 PASS（含既有 happy path / 顺序 / 路径穿越 / 幂等 / 审计回滚 / 停止失败）
exit 0

$ go test -count=1 -v -run 'TestLoadScenarioIndexRejectsDuplicateEmptyVersion|TestLoadScenarioIndexAllowsSingleEmptyVersion' ./cmd/kored/
--- PASS: TestLoadScenarioIndexRejectsDuplicateEmptyVersion
--- PASS: TestLoadScenarioIndexAllowsSingleEmptyVersion
exit 0

$ bash scripts/store-check.sh --self-test
store-check self-test: 6 pass, 0 fail
exit 0

$ bash scripts/store-check.sh
store-check: 24 pass, 0 fail, 0 warn
DIST 检查(按 dist 文件计): 234 一致 / 0 缺件跳过 / 25 索引未收录跳过
exit 0

$ bash scripts/docs-check.sh
docs-check: 5 pass, 1 warn, 0 fail
exit 0   # WARN=既有「行数越界 11 份」，不阻断

$ node --check web/waf.js
exit 0

$ make frontend
[OK] 前端静态产物已打包: web/dist（66 文件，零依赖；…）
[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节
[WARN] 首屏体积漂移：91092 字节 > 基线+5%（87341）或绝对线（90000）
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节，余量 131 字节
exit 0
```

独立 semver 夹具（不复用 self-test）：

```text
$ bash scripts/store-check.sh /tmp/r4-mech-ui/fixture-store/kore-plugin-selftest-drift
[WARN] kore-plugin-selftest-drift: DOC_VERSION_DRIFT selftest-drift info=0.1.2 doc=0.1 (file README.md:1)
store-check: 1 pass, 0 fail, 1 warn
exit 0

# 同夹具改 info=1.2、两文档均 1.2（2 段真源 + 2 段文档逐字一致）
store-check: 1 pass, 0 fail, 0 warn
exit 0
```

## 3. 变异 / 反证矩阵

### 3.1 mech-p2（在 `/tmp` 的 `c0720c6` 解包副本内变异；工作树未改）

| # | 变异 | 目标用例 | 实测 | 还原 |
| --- | --- | --- | --- | --- |
| U | `Stopped: in.stopPlugin != nil`（忽略 `stopConfirmed`，等价旧「有停止器即 true」） | `TestUninstallStoppedFalseWhenStopConfirmsNoInstance` / `...FalseForAlreadyStoppedPlugin` | 2 FAIL，exit 1，实际 `Stopped:true` | `cmp` 与提交 blob 一致（RESTORE_U_OK） |
| S | 重复判据加回 `item.Version != "" && duplicated`（等价旧空版本盲区） | `TestLoadScenarioIndexRejectsDuplicateEmptyVersion` | 1 FAIL，exit 1 | RESTORE_S_OK |
| C | `case_collisions` prune 去掉 `.tmp*`（只留 `.tmp-gotmp`） | `case-check --self-test` | 2 FAIL：`.tmp-scratch/Case.go` 误报 + 命中组数 2；exit 1 | RESTORE_C_OK |
| D | `DOC_VER_RE` 退回只匹配 3 段 | `store-check --self-test` 反例③ | 1 FAIL（`doc=0.1` 未命中），exit 1 | RESTORE_D_OK |

补充说明：变异 C 首次替换模式命中 2 处（`case_collisions` 与 5/5 非 git 回退各一处），Python 断言失败导致该步未写入文件、变异未真正施加（随后跑的是未变异脚本，7 pass）；改为同时替换两处后重跑得到上表 2 FAIL 结果并记录。整个过程仅在 `/tmp` 副本内，未对工作树产生任何影响。

### 3.2 WAF UI：同一自写 harness 跑「修复前 / 修复后」

- 修复后二进制：由当前工作树 `make -s web-dist` + `go build ./cmd/kored` 构建（`cmp web/dist/waf.js web/waf.js` 一致，embedded 代码即被验代码）。
- 修复前二进制：由 `git archive ede8f68`（即 `b94f174^`）构建；其 `web/waf.js` 无 `l7Pending`（grep 0 命中）。
- harness 自写，只桩 `waf.*` 方法响应，真实 kored + 真实 Chromium；未运行实现者 `/tmp/wafp2` 脚本。

| 断言组 | 修复后 | 修复前 `ede8f68` | 说明 |
| --- | --- | --- | --- |
| A1/A2 幂等关闭提示 + 刷新 | PASS | FAIL | 旧实现报「没有确认到 CC 限流状态改变」；两边均自动刷新（A3 PASS） |
| B3/B4 确认快照 / 表单锁定 | PASS | FAIL | 旧实现确认期间表单未锁；强制改表单后提交 `{"rate":777,"burst":20,"status":429}`，而文案仍 503 |
| C1/C2/C2b UNSUPPORTED 回滚文案 + steps | PASS | FAIL | 旧实现无 `rolled_back` 文案、无步骤块（对象与字符串两种 `detail` 线形都测） |
| D E_UNSUPPORTED/E_NEED_ROOT hint 去重 | PASS（各 1 次） | FAIL（各 2 次） | 状态侧 `message===hint` 同源重复 |
| E/F 对照（普通关闭成功 / applied=true+verified=false 仍失败） | PASS | PASS | 证明没有放宽成功判定 |
| **合计** | **18 PASS / 0 FAIL，exit 0** | **9 PASS / 9 FAIL，exit 1** | 失败点与三条 P2 一一对应 |

## 4. 代码核对（B1 四点半 + mech 关键点）

WAF（`web/waf.js`，被验提交 `b94f174`）：

1. **幂等分支**：`:871` 成功判定为 `data.verified && (data.applied || (disable && data.already_disabled))`；`:875` 幂等关闭单独成功文案；`applied=true, verified=false` 仍落到「没有通过最终校验」分支，未放宽。
2. **参数快照**：`:838-840` `beginL7` 冻结 `S.l7Pending={step,params}`；`:778` 确认期间 `editable=can && !S.l7Step` 锁表单；`:825-826` 确认按钮只取快照；`:845-865` `applyL7(action)` 不再 `readL7Params()`，请求体与确认文案同源。
3. **UNSUPPORTED steps**：`:582-592` 抽出 `l7StepsBlock`；`:612-629` E_UNSUPPORTED 补 `rolled_back=true/false` 文案并追加步骤块；`:631-641` E_UPSTREAM 复用同一函数，无重复实现。
4. **hint 去重**：`:599-600` `message===hint` 时清空 hint，`guideFor` 只渲染一处；状态侧 E_NEED_ROOT/E_UNSUPPORTED 两条路径共用。

mech：

1. **scenario**：`cmd/kored/install_scenario.go:525-532` 对全部条目（含空版本）用 `id@version` 查重，重复即 `E_INVALID`；`:534-536` 摘要表仍只收非空版本，空版本不会产生不可达摘要键。
2. **uninstall**：`internal/core/installer/uninstall.go:109,143` `Stopped` 只取 `stopConfirmed`，不再读 `plugin_state.actual`；`:173-177` 未注入停止器返回 `false`。装配 `cmd/kored/serve_plugin_uninstall.go:47-56` 用 `Snapshot` 判 `starting/ready/draining` 为活态，再执行幂等 `Stop`，返回活态布尔。
3. **API 变更面**：`git grep "Stop:" c0720c6 -- '*.go'` 生产代码仅 `cmd/kored/serve_plugin_uninstall.go:47` 一处注入（其余为 installer 测试）；`cmd/kored/install.go`、`serve_boot.go` 不注入；`httpapi` 的 `stopped` JSON 字段与注释未变。
4. **store-check**：`scripts/store-check.sh:271-275` `DOC_VER_RE` 为 2–3 段、比较仍逐字；`:180-217` 扩到 6 例自测。
5. **case-check**：`scripts/case-check.sh:46-73` 统一 `case_collisions`；`:50-53` prune 名单；`:119-138` 自测断言；`:184`、`:202-204`、`:256-261` 三处扫描同步同一 prune 口径。

## 5. P0 / P1 / P2

- **P0：0**
- **P1：0**
- **P2（2 条观察，均为实现者已披露的残余边界，不阻断；非本次新发现缺陷）**
  1. **uninstall 确认值非原子**：`serve_plugin_uninstall.go:49-55` 的 `Snapshot` 与 `Stop` 之间若并发 `Forget`，`live` 可能为 true 而实际无实例可停。窗口极窄、`Stop` 幂等、无数据损失；实现者已在 `mech-p2-r4.md §1.3` 主动披露。
  2. **装配层映射无单测 seam**：`cmd/kored` 测试中无 `uninstallPlugin` 引用（grep 零命中），「Snapshot.State → live 布尔」只有代码评审 + `go build` 保障；installer 契约层两向语义已由测试锁住。
- **P3 记录（不计入 P0-P2）**：`internal/core/installer/uninstall.go:43-45` 注释称「supervisor.Manager.Stop 直接满足」StopFunc，实际 `Manager.Stop` 只返回 `error`，由装配层包装成 `(bool,error)`；属注释口径不精确，编译期会拦住误用，无运行时影响。
- WAF UI 未发现新增 P0/P1/P2；其真实 root/nginx 写片段与 reload 不在本轮范围（见 §6）。

## 6. 诚实边界

1. **251.01s 基线未独立复跑**：该数字引自 `mech-p2-r4.md §1.1`（实现者自报的改动前测量）；我独立测的是改动后 42.91s（干净）/45.12s（与 go test 并发），判决 `27 pass, 1 warn, 0 fail` 与基线一致。未为对比耗时去回滚脚本。
2. **未跑 `make check` 21 段 / `-race` / `make race-full`**：按任务卡只跑指定 `go test`、case-check、store-check、docs-check 与前端两项；并发窗口（P2-1）未用 `-race` 压测。
3. **WAF 行为 harness 的桩边界**：真实 kored + 真实 Chromium + 真实前端代码，但 `waf.*` 响应为桩；真实 root + nginx 的写片段 / `nginx -t` / `-T` / reload 未在本轮复跑，也未重跑 `ui-shot` 截图（任务卡只要求 `node --check` 与 `make frontend`）。
4. **首屏 WARN 是存量**：`make frontend` 的 `91092 > 90000` 漂移来自首屏 6 件套；`waf.js` 是懒加载视图，不在首屏集合内，本卡未改首屏文件，数字与 round3 基线一致。
5. **harness 首轮 1 条 FAIL 是我方断言问题**：最初 C2 把 hint 的 `<details>` 与步骤 `<details>` 一起计数，误判为「steps 未渲染」；改为按「查看回滚步骤」定位后 18/18 PASS。该失败是 verifier 测试代码缺陷，不是被验产品缺陷，如实记录。
6. **变异全部在 `/tmp`**：`c0720c6` 解包副本内改动，还原后与提交 blob `cmp` 全部一致；工作树被验文件 `git status --short` 为空、`git diff c0720c6..HEAD -- <7 文件>` 与 `git diff b94f174..HEAD -- web/waf.js` 均为空。
7. **G-29/G-30**：WAF harness 起隔离 kored（config/state/run/log 全落 `/tmp/r4-mech-ui/inst`，随机端口，结束 TERM 清理）；未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例。报告不含任何口令/密钥（隔离实例口令运行时随机生成，未落盘到仓库）。
8. **前端产物**：`make frontend` 重新生成 gitignored 的 `web/dist`，被跟踪文件零改动；`web/dist/waf.js` 与 `web/waf.js` 逐字节一致。

## 7. 提交

- 本文件单独提交：`[agent:verifier-r4-mech] docs(verify): task-54 round4 mech+WAF UI 独立复核（c0720c6/b94f174）`
- 仅精确路径 `.agents/verify/round4-mech-ui-verification.md`；未 push、未 amend、未 `git add .`。
- 提交 sha 见交付回报（本文件不写自身 sha，避免二次提交）。
