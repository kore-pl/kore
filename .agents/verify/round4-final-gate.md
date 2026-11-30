> 状态: done · 归属: verifier（final-gate-r4） · 更新: 2026-11-30 · 里程碑: R4

# round4 终验（task-55）：make check 21 段 + 独立门禁 + 回归抽查 + 跨仓对账

- 执行者：`final-gate-r4`（独立 verifier，≠ 本轮任何 implementer，G-09）
- 任务卡：team task-55（revision 1）
- 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；分支 `main`
- 验证起止 HEAD：`231a81a0cfa7c21cd56d18c2b03ece8b0caf28e8`（起 = 止，验证窗口内无新提交）
- 环境：`go version go1.26.8 linux/amd64`；`GOCACHE=/tmp/gocache-r4final`、`GOTMPDIR=/tmp/gotmp-r4final`（任务卡指定；冷缓存首跑）
- 纪律：未改任何被验文件；只新增本报告；未 push / 未 amend / 未 `git add .`；未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例

## 0. 总评

**PASS（门禁与回归范围）**。`make check` 21/21 段全部通过、最终 exit 0；独立门禁 8 项 + 4 个 `--self-test` 全部 exit 0；6 组回归抽查全部通过；跨仓状态与任务卡预期一致。**P0 = 0，P1 = 0**。未发现本轮代码/门禁层面的阻断问题。

**耗时结论**：`make check` 总耗时 **302s**，对比 round3 的 **496s** 减少 **194s（−39.1%）**；其中第 9 段 `case-check` **43s**（round3 该段是总耗时主因之一），本次独立单跑同为 **43s**，与 `mech-p2-r4.md` 记录的改造后 44.87s 一致、改造前 251.01s 相比约 **5.8×**。prune 对门禁判决零影响（仍 `27 pass, 1 warn, 0 fail`）。

但必须写清：**本次 PASS 只覆盖「门禁与回归」**，不等于 round4 全部工作收口。任务卡点名的 4 项未闭环仍在：P1-S1/W1/V1 未开工、内核 0.1.14 tag/release 未切、`pkg/pluginapi` 未 bump、WAF P1 未实现（见 §5）。P1 生产代码零行，对外不得宣称 UA / 目录扫描 / 防盗链已交付。

## 1. make check 21 段（最终 exit 0）

- 命令：`GOCACHE=/tmp/gocache-r4final GOTMPDIR=/tmp/gotmp-r4final make check`
- 起止：`2026-11-30T22:39:30+08:00` → `2026-11-30T22:44:32+08:00`
- **总耗时 302s（5m02s）**；`[FAIL]` 计数 **0**；最终 `[MAKE_CHECK_EXIT] 0`
- 起止 HEAD 均为 `231a81a0cfa7c21cd56d18c2b03ece8b0caf28e8`

| # | 分段 | 判定 | 耗时 | 关键摘要 |
| --- | --- | --- | --- | --- |
| 1 | docs-check | PASS | 11s | `5 pass, 1 warn, 0 fail`；139 文档 / 531 证据 / 1591 相对链接可达；WARN=11 份文档行数越界（存量） |
| 2 | 依赖白名单 + 兼容基线 | PASS | <1s | 第三方 2/3（bbolt、yaml.v3）；同仓 `pluginapi` `replace => ./`；GOAMD64/GOARM64/buildflags 文本全部钉死 |
| 3 | 薄壳边界 | PASS | <1s | `thin-shell-check: 4 pass, 0 fail`（209 个可执行 .go），业务域/动作词 0 命中 |
| 4 | repo-check | PASS | <1s | `5 pass, 0 fail`（无插件代码/import/索引/submodule） |
| 5 | canonical-check | PASS | 1s | `15 pass, 0 warn, 0 fail`；内嵌 copy-consistency `23 pass, 0/0/0` |
| 6 | log-check（WARN 级） | PASS | <1s | `8 pass, 0 warn`；DECISIONS 127 条 / DISPATCH 98 条 |
| 7 | wt-check（WARN 级） | PASS | <1s | `4 pass, 0 warn`；工作树 1（仅主树）、无 wt/tmp 分支 |
| 8 | oss-check | PASS | 1s | `8 pass, 0 warn, 0 fail`；MIT/根文档/CI/占位符/协议头全过 |
| 9 | case-check | PASS | **43s** | `27 pass, 1 warn, 0 fail`；WARN=2 个第三方 URL owner 大写；prune 生效（`.git` / `.verify-gocache-*` / `.verify-modcache-*` / `.tmp-gotmp` / `.tmp*`） |
| 10 | frontend 首屏体积 | PASS | <1s | 首屏 `91092 B / 307200 B`；i18n 增量 `2941 B / 3072 B`；有存量体积漂移 WARN（未超红线） |
| 11 | 零侵入门禁 | PASS | 10s | `17 pass, 2 info, 0 fail`；隔离根内 portable 目录，系统路径零新增 |
| 12 | secret-check | PASS | <1s | `0 FAIL / 48 处匹配`；5 WARN 均为 grep 正则片段，非凭据 |
| 13 | 插件仓开源资产 | PASS | 4s | `25 pass / 0 warn / 0 fail`（24 插件 + kore-plugins） |
| 14 | store-check（WARN 级） | PASS | <1s | `24 pass, 0 fail, 0 warn`；DIST `234 一致 / 0 缺件 / 25 索引未收录跳过` |
| 15 | presets-check | PASS | 42s | `8 pass, 0 warn, 0 fail`；23 个 production 仓 `tests/boundary` 真跑 PASS（41.1s） |
| 16 | 公钥单一真源 + market | PASS | <1s | 两端公钥同为 `3e461a07…d2df1c0`；`market/plugins.js` 与索引逐字节一致（24 插件） |
| 17 | 交叉编译（G-16） | PASS | 17s | 五目标全仓 `go build ./...` + kored 五产物全过，`17584ms` |
| 18 | race 门禁 | PASS | 84s | kore 本仓无 `tests/boundary` → SKIP；24 仓有边界用例、`-race` 真跑 24 仓全过 |
| 19 | 全仓 -race | PASS | 77s | `17 个包，77s，零 DATA RACE` |
| 20 | usability-check（WARN 级） | PASS | 11s | `0 pass, 502 warn, 0 fail, 195 unverified`（`usability-pending.txt` 存量，WARN 不阻断） |
| 21 | pkg/pluginapi 全量 -race | PASS | 1s | `2 个包，2s，零 DATA RACE` |

**耗时归因与对比**：

- 总 302s 明显低于 round3 的 496s（round3 同为冷缓存首跑）。差额 −194s 与 `case-check` prune 的预期收益（251.01s → 43s，−208s）同量级；其余段与 round3 基本同阶（17 段 17s vs 21s、19 段 77s vs 83s），差异属共享工作区噪声。
- 第 9 段在 `make check` 内为 13s→56s（43s），独立单跑同为 43s；`251.01s` 的改造前基线引自 `.agents/verify/mech-p2-r4.md §1.1`（实现者自报，我未回滚旧脚本复跑），本报告不把它当作我独立测得的旧值。
- 302s 仍高于 AGENTS.md 记录的暖缓存 163s，主因是任务卡指定的全新 `GOCACHE/GOTMPDIR`（第 17/19/21 段冷编译）与 24 仓 race/boundary 真跑；不是产品失败。

## 2. 独立门禁（逐条退出码）

| 门禁 | 命令（原文） | exit | 耗时 | 关键输出 |
| --- | --- | --- | --- | --- |
| docs-check | `bash scripts/docs-check.sh` | **0** | 11s | `5 pass, 1 warn, 0 fail` |
| secret-check | `bash scripts/secret-check.sh` | **0** | <1s | `0 FAIL / 48 处匹配`（5 WARN 正则片段） |
| canonical-check | `bash scripts/canonical-check.sh` | **0** | 1s | `15 pass, 0 warn, 0 fail` |
| copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | <1s | `23 pass, 0 warn, 0 skip, 0 fail` |
| copy-consistency `--self-test` | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 1s | 5 组正反例全过（干净副本 0；漂移/真源缺失非 0；目标缺失 SKIP；历史文档排除仍 0） |
| presets-check | `bash scripts/presets-check.sh` | **0** | 25s | `8 pass, 0 warn, 0 fail`；23 仓 boundary 真跑 PASS |
| store-check | `bash scripts/store-check.sh` | **0** | 1s | `24 pass, 0 fail, 0 warn`；DIST `234 一致 / 0 缺件 / 25 未收录跳过` |
| store-check `--self-test` | `bash scripts/store-check.sh --self-test` | **0** | <1s | `6 pass, 0 fail`（含 2–3 段 semver 反例③④与正例②） |
| oss-check | `bash scripts/oss-check.sh` | **0** | 1s | `8 pass, 0 warn, 0 fail` |
| oss-check `--self-test` | `bash scripts/oss-check.sh --self-test` | **0** | <1s | `1 pass, 0 fail`（10 类缓存/临时目录不触发，根 bad.go 仍命中） |
| case-check | `bash scripts/case-check.sh` | **0** | **43s** | `27 pass, 1 warn, 0 fail`；WARN=2 个第三方 URL owner 大写 |
| case-check `--self-test` | `bash scripts/case-check.sh --self-test` | **0** | 1s | `7 pass, 0 fail`；5 个缓存目录全 prune、真实冲突恰 1 组 |

> 失败区分：以上 12 条均为真跑 exit 0，无环境性 FAIL。`docs-check` 的 1 WARN（11 份文档行数越界）与 `frontend` 的首屏漂移 WARN 为既有状态，按门禁设计不阻断。

## 3. 回归抽查（6 组，全部符合预期）

| # | 项 | 命令（原文） | exit | 关键输出 |
| --- | --- | --- | --- | --- |
| R1 | `pkg/pluginapi -race` | `cd pkg/pluginapi && GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...` | **0** | `ok …/pkg/pluginapi 1.132s`、`ok …/pluginapitest 1.022s`；零 `DATA RACE` |
| R2 | K1/K2 三策略定向 | `cd pkg/pluginapi && go test -count=1 -v -run 'TestNginxP1\|TestNginxWAFV2\|TestNginxWAFServer\|TestNginxVHostV2' .` | **0** | 顶层 `PASS 22`、`RUN 268`（含子用例）、`SKIP 0`、`FAIL 0`；覆盖 `nginx.waf.v2` / `nginx.waf.server.v1` / `nginx.vhost.v2` 三策略 |
| R3 | uninstall StopFunc 定向 | `go test -count=1 -v -run 'TestUninstallStopped' ./internal/core/installer/` | **0** | 4/4 PASS（`…TrueForRunningPlugin` / `…FalseWhenStopConfirmsNoInstance` / `…FalseForAlreadyStoppedPlugin` / `…FalseWithoutStopHook`） |
| R4 | scenario 空版本定向 | `go test -count=1 -v -run 'TestLoadScenarioIndexRejectsDuplicateEmptyVersion\|TestLoadScenarioIndexAllowsSingleEmptyVersion' ./cmd/kored/` | **0** | 2/2 PASS；重复空版本 fail-closed，单条空版本不误伤 |
| R5 | 前端语法 + 构建 | `node --check web/waf.js`；`make frontend` | **0 / 0** | `node --check` 无输出；首屏 `91092 B / 307200 B`、i18n `2941 B / 3072 B`；有存量漂移 WARN |
| R6 | ui-shot dashboard | `bash scripts/ui-shot.sh --scene dashboard --route dashboard --desktop --mobile --out-dir /tmp/ui-r4final-dash` | **0** | desktop `1440x900 141797B`；mobile `390x844 70034B`；`identify` 均 exit 0 |

## 4. 跨仓对账

### 4.1 仓库 HEAD / status

| 仓 | HEAD | `git status --porcelain` | 判定 |
| --- | --- | --- | --- |
| `kore` | `231a81a0cfa7c21cd56d18c2b03ece8b0caf28e8` | 非 untracked **0 条**；`??` 42 条（17 份验证报告 + 24 份 `dist/` 发布产物 + `data/`） | 符合「tracked 干净、untracked 均为证据/产物」 |
| `kore-plugins` | `2534baedc0250b1c08d0113610e5351a7cb2317b` | `?? .tmp-validate-out.txt`、`?? dist/`（2 条 untracked，0 条 tracked 改动）；`2534bae..HEAD` = **0** | 记录在案；与 round3 P2-8 相同，仍未清 |
| `kore-plugin-waf` | `1731a36442d0c1823e13ee166a9b86865b7e2279` | 空（干净） | 干净；`info.json`/`manifest.json` = 0.7.2 |
| 24 个 `kore-plugin-*` | 逐仓 `git status --porcelain` | **24/24 干净，0 dirty** | 干净 |

### 4.2 本轮提交清单（`kore`，`ede8f68..HEAD` 共 **9** 条）

```text
231a81a [agent:verifier-k1k2] docs(verify): task-53 ADR-0068 WAF P1-K1/K2 独立验证（c37f319）
f753573 [agent:verifier-r4-mech] docs(verify): task-54 round4 mech+WAF UI 独立复核（c0720c6/b94f174）
bb911ca [agent:waf-p1-k1k2] docs(verify): task-49 ADR-0068 WAF P1-K1/K2 验收报告（c37f319）
c37f319 [agent:waf-p1-k1k2] feat(pluginapi): ADR-0068 WAF P1 三类目三策略 + 三个校验器 + vhost.v2 委托（task-49）
e46d766 [agent:mech-p2] docs(verify): task-52 机制 P2 四连验收报告（代码提交 c0720c6）
c0720c6 [agent:mech-p2] fix(quality): 收口机制 P2 四连（case-check prune / scenario 空版本 / uninstall 窄高报 / semver 2 段）
6111cc9 [agent:lazy-coldstart] docs(verify): lazy 冷启动 p95 隔离实测（单插件/3 插件，300ms SLO）
74ea2aa [agent:waf-ui-p2] docs(verify): task-50 WAF CC 限流三条 P2 修复证据与 before/after
b94f174 [agent:waf-ui-p2] fix(web): 修复 WAF CC 限流三条 P2（幂等关闭 / 确认快照 / 错误提示）
```

### 4.3 本轮动过仓

- **仅 `kore`**：上述 9 条提交全部落在 `kore`。
- 索引仓与 24 个插件仓在本轮窗口（`ede8f68` 的 2026-11-30 21:28:24 之后）**均无新提交**：`kore-plugins` HEAD `2534bae`（20:12:05）、`kore-plugin-waf` HEAD `1731a36`（20:42:53）均早于轮次基线；24 仓最后一次提交均 ≤ 20:42:53，且 status 全干净。
- `kore` 工作区的 42 条 untracked 是并发验证报告与发布产物，不属于本轮被验代码改动。

## 5. 未闭环项（任务卡点名，逐项复核）

| 项 | 复核方法与证据 | 状态 |
| --- | --- | --- |
| **P1-S1 未开工** | `kore-plugin-site` 内 `nginx.site.v2.conf.d` / `NginxWAFP1Include` / `nginx.vhost.v2` 命中 **0 文件**；site 未切 v2 类目与固定 include 渲染 | **OPEN（未开工）** |
| **P1-W1 未开工** | `kore-plugin-waf` 的 `*.go` / `*.json` 内 `nginx.waf.server` / `nginx.vhost.v2` / `kore-waf-p1` 命中 **0 文件**；仅 `docs/DESIGN-L7-P1.md` 命中（1 文件，设计 only）。W1 四道门（`nginx -T` 唯一性/覆盖度/回滚/reload）无代码可跑 | **OPEN（未开工）** |
| **P1-V1 未开工** | W1 代码面为零，无 P1 运行时用例；`tests/e2e` 无 P1 UA/目录扫描/防盗链断言 | **OPEN（未开工）** |
| **内核 tag/release 未切** | `Makefile:29 VERSION ?= 0.1.14`、`cmd/kored/main.go:17 var version = "0.1.14"`；本地 `git tag --list 'v0.1.14*'` 为空，最新 tag `v0.1.13`；`git ls-remote --tags origin` 无 `v0.1.14` / `v0.1.15`（rc=0，输出为空）。ADR-0068 要求 S1 `requires_kore >= 0.1.15`，0.1.15 更未切 | **OPEN** |
| **pluginapi 未 bump** | `git describe --tags --match 'pkg/pluginapi/*' --long c37f319` = `pkg/pluginapi/v0.4.0-165-gc37f319`；`git tag --contains c37f319 --list 'pkg/pluginapi/*'` 为空；origin 最新 SDK tag = `pkg/pluginapi/v0.4.0`。`docs/RELEASE.md §4.1` 明写导出 API 变化必须发 SDK 版本 | **OPEN** |
| **WAF P1 未实现** | 内核侧仅 K1/K2（三类目/三策略已合入 `c37f319`）；插件侧 site/waf P1 代码命中 0；P1 整体（S1+W1+V1）未交付 | **OPEN（设计 + K1/K2 only）** |

## 6. P0 / P1 / P2

**P0：0。P1：0。**

| 级别 | 编号 | 问题 | 证据 / 影响 | 归属 |
| --- | --- | --- | --- | --- |
| P2 | P2-1 | K1/K2 已合入导出 API，但 `pkg/pluginapi` 未 bump/tag：消费者无法按 semver 锁定新能力，与 `docs/RELEASE.md §4.1` 冲突 | `git describe … c37f319` = `v0.4.0-165-gc37f319`；无 tag 包含 `c37f319`；origin 最新 SDK tag `v0.4.0` | OPEN（发版流程） |
| P2 | P2-2 | 内核 `0.1.14` 未 tag/release；ADR-0068 要求的 `0.1.15` 亦未切 | 本地最新 tag `v0.1.13`；origin 无 `v0.1.14` / `v0.1.15` | OPEN（发版流程） |
| P2 | P2-3 | WAF P1 只有 K1/K2 内核侧：S1（site 写盘）/ W1（四道门）/ V1（运行时）零代码 | site/waf 仓 P1 标记 0 文件；waf 仅设计文档 | OPEN（范围） |
| P2 | P2-4 | 存量发布追溯观察（非本轮引入）：7/24 插件仓 `info.json.version` 无同名本地 tag——`container 0.6.2`（最新 v0.6.1）、`db-postgres 0.6.1`（v0.6.0）、`dns 0.5.4`（v0.5.3）、`runtime-node 0.4.2`（v0.4.1）、`runtime-python 0.5.1`（v0.5.0）、`ssh-guard 0.6.0`（v0.5.3）、`waf 0.7.2`（v0.6.0）；抽查 waf/container 的 origin 亦无对应 tag | 本报告版本↔tag 扫描；不影响门禁与索引（store/presets 均 PASS），但 `docs/RELEASE.md §1` 要求 tag 钉 sha 发布 | OPEN（发布 owner 复核） |
| P2 | P2-5 | `kore-plugins` 仍有 2 条 untracked 构建/校验产物（`.tmp-validate-out.txt`、`dist/`） | `git status`；0 条 tracked 改动，不影响索引 | OPEN（卫生，round3 P2-8 未清） |
| P2 | P2-6 | 存量 WARN 未清零：`docs-check` 11 份文档行数越界；`frontend` 首屏漂移 `91092 > 90000`（仍 ≤307200 红线）；`usability-check` 502 WARN / 195 unverified | 均为门禁设计内的 WARN 级，`0 FAIL` | 存量，WARN |

## 7. 诚实边界

1. **单次真跑，非重复测量**：`make check` 只跑 1 次；302s 含冷缓存与共享工作区噪声，不能当作稳定基线，也不能用 302s vs 496s 推导代码性能。
2. **第 9 段对比口径**：43s 是我本轮在 `make check` 内与独立单跑两次实测；`251.01s` 改造前基线引自 `.agents/verify/mech-p2-r4.md §1.1`（实现者自报），我**没有回滚旧脚本复跑**；round3 的 496s 引自 `.agents/verify/round3-final-gate.md`。三者 HEAD/工作区负载不完全相同，比较只用于「prune 生效且判决不变」的定性结论。
3. **逐段耗时来自逐行时间戳**（±1s），不是 make 自身计时；段边界按 `[RUN ] N/21` 行计。
4. **回归是定向抽查**：只复跑任务卡点名的 6 组；未额外跑非 `-race` 全量 `go test ./...`（全量 `-race` 由第 19/21 段覆盖，口径不同，不宣称等同）。
5. **首次 R1/R3/R4 的红色是 verifier harness 错误**：首次把 `pkg/pluginapi` 当根 module 路径、且 `cd ..` 少退一层，导致 `setup failed`（rc=1）；修正 cwd 后重跑全绿。该失败不计产品失败，但如实留痕。
6. **ui-shot 范围**：只跑 dashboard；隔离实例（`/tmp` 配置/状态/端口 39503）、图落 `/tmp`、未覆盖仓库截图；未复跑 waf-l7 截图（task-50 已覆盖）。
7. **跨仓是快照**：HEAD/status 于 22:45–22:50 采集；共享工作树无写锁，不排除采集后他人写入。
8. **tag/release 只核到 git tag 与 origin `ls-remote`**：未调用 Gitea/GitHub/Gitee API 核对 release 页面；P2-4 只抽查 origin（waf/container），未核 github/gitee 镜像 tag，也未评估 7 个版本是否处于「待发版批次」。
9. **pluginapi bump 判定基于 tag 事实**：未评估应 bump minor 还是 patch（由发版 owner 按 semver 裁决）。
10. **运行态**：未触碰 8787 / `.kore-local-*` / `bin/kored`；`bin/kored` mtime 仍为 `2026-11-30 14:16:46`；ui-shot 隔离实例退出后端口 39503 未监听。**本轮未改动主实例运行态配置。**
11. **本报告为唯一提交文件**：精确路径提交，提交信息首行 `[agent:final-gate-r4]`；不 push、不 amend、不 `git add .`。报告自指 sha 不在文内回填（单提交，不改写历史）。
