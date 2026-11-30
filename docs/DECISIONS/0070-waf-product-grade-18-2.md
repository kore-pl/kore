> 状态: accepted · 归属: architect（task-69；scribe 落账）· 更新: 2026-12-01 · 里程碑: M5
> ADR 状态: accepted（2026-12-01：产品分级由 17/3 重定为 18/2——`waf` 升生产级，附 B1–B3 非阻断技术债；supersede [ADR-0064](./0064-product-grading-17-3.md) §2.1 中 `waf` 一行与 §7 复审条件 #1 的计数口径，§1–§7 其余原文不动，见其 §8 追加注记）· 关联: [ADR-0064](./0064-product-grading-17-3.md)、[ADR-0062](./0062-nginx-waf-conf-d-category.md)、[ADR-0068](./0068-nginx-waf-v2-p1-rules.md)、[PLUGIN-CATALOG](../PLUGIN-CATALOG.md) §6.1、[PARITY-GAP](../PARITY-GAP.md) G02、[V1-GOALS](../V1-GOALS.md) §1、[G-06 / G-18 / G-20 / G-23](../../AGENTS.md)
> 纪律: 只登记证据、裁决、被否项与复审条件；不改代码 / 测试 / 边界用例 / 门禁判据 / 索引仓 / 插件仓；不 push、不改写历史。分级计数唯一来源仍是 `PLUGIN-CATALOG` §6.1，本 ADR 不改判据、只改名单与计数。`file:line` 相对 `kore` 仓根，兄弟仓路径相对 `/home/pt/Work/GolandProjects/kore-pl`。

# ADR-0070：WAF 产品分级 17/3 → 18/2（`waf` 升生产级，附条件）

## 0. 问题

`PLUGIN-CATALOG` §6.1 的升级判据（`:90` 原文）要求两条同时满足：① 边界用例覆盖（异常输入、并发、权限不足、资源耗尽各 ≥1 例并进 CI）；② 故障注入通过（`kill -9`、超时、磁盘满、cgroup 超限四类各 1 次，行为符合 `PLUGIN-CATALOG` §8 DoD）。

ADR-0064 把 `waf` 留在基础级的唯一理由是「HTTP L7 流量层（CC / UA 黑白名单 / URL 白名单）未做」（其 §1.4 waf 行）。2026-12-01 现场该理由已被关闭：

- ADR-0062（CC 限流，P0，waf 0.7.2）与 ADR-0068（P1：UA / 目录扫描 / 防盗链，waf 0.8.1）均 accepted，且都有真实 nginx 上的 E2E 通过（`92b6db1` / `85ba5a9`）；
- `docs/PARITY-GAP.md` G02 已标「已闭环（2026-12-01）」；
- task-68 独立审计（`[agent:waf-grade-audit]`，kore `5551d70`，`.agents/verify/waf-grading-audit.md`）对 ①② 做了逐用例复核，并给出「建议升级、附条件」的结论。

于是只剩一个问题：**按项目现行门禁口径，`waf` 是否满足升生产级的条件？** 本 ADR 回答这一条，并显式登记 ② 的执行口径、被否项与技术债；不重定判据，也不代替能力裁决。

## 1. 证据

> 取证现场：`kore-plugin-waf` HEAD `5d395ec`（`develop`，工作树干净）；索引 `../kore-plugins/index/plugins.json` 的 `waf` 为 0.8.1 / `depth_level=production`；仓库 `info.json` 同为 0.8.1 / `production` / `requires_kore >=0.1.15 <0.2.0`。逐用例映射全文见审计报告 §2/§3，本节只登记可复核的计数与判据归属。

### 1.1 ① 边界用例（四类齐备、实跑通过、进 CI）

测试文件在 `kore-plugin-waf/tests/boundary/`（`invalid_input_test.go` / `concurrency_test.go` / `permission_test.go` / `resource_test.go`，helper 同目录 `helper_test.go`）。

| 类别 | 判据要求的 ≥1 例 | 本仓证据（审计 §2 逐用例映射） |
| --- | --- | --- |
| 异常输入 | 有 | `TestInvalidInputBoundary`（24 表例：空 / `null` / 非法 JSON / 未知字段 / 注入分号 / 非法 action / 非法 ip / 超长 reason / 越界 limit / 非法 engine 等）、`TestInvalidBanTTLBoundary`（TTL 上下界 2 例）、`TestInvalidInputReachesNoExecution`（4 种畸形参数下 root-action 计数必须为 0） |
| 并发 | 有 | `TestConcurrentRuleOps`（24 goroutine × 12 迭代：只读恒成功、写恒 `E_UNAUTHORIZED`、无写放大）、`TestConcurrentStatusSnapshot`（16 worker × 20 次快照零错误、无撕裂） |
| 权限不足 | 有 | `TestPermissionDeniedSensitiveMethods`（5 个敏感方法 `E_NEED_ROOT` + `kored` hint）、`TestToggleOffRequiresConfirm`、`TestDetectionReadsAllowedWithoutRoot`、`TestBansReadNeedsRoot` |
| 资源耗尽 | 有 | `TestResourceExhaustionOversizedRuleFile`（`MaxRuleFileBytes+1` 被跳过、不整件读入）、`TestResourceExhaustionBansLimit`（1001 拒绝 / 1000 放行）、`TestResourceExhaustionDuplicateRuleEntries`（幂等、不重复下发） |

**实测计数**（本 ADR 作者复跑，命令见 §5）：boundary **12 顶层 Test / 31 子用例 / 43 RUN，全 PASS**。

**诚实边界**（审计 §2 已记录，本 ADR 采信）：全部为内存 mock（`helper_test.go:1-9`），断言的是插件参数校验、协议码、错误体与调用编排；并发只覆盖「只读 + 拒绝路径」，不并发触发真写入（`concurrency_test.go:4-8` 自述单写者契约）；资源耗尽用 mock `Stat` 尺寸模拟，不是真实 `ulimit` / 磁盘满。

### 1.2 ② 故障注入（四类齐备；按现行门禁口径满足，按字面物理口径不满足）

测试文件在 `kore-plugin-waf/tests/fault/`：`kill_test.go` / `timeout_test.go` / `disk_test.go` / `cgroup_test.go`，helper 同目录。四类共用 `runtimeFor`（按方法注入）+ `assertFault`（对 4 个方法逐一断言错误码、错误体、无结果体）+ `sanityNoFault`（无故障反证）。

| 类别 | 文件 | 期望协议码 | 注入方式 |
| --- | --- | --- | --- |
| kill -9 | `tests/fault/kill_test.go` | `E_UPSTREAM` | status / rules / logs / toggle 四方法分别注入执行面故障 |
| 超时 | `tests/fault/timeout_test.go` | `E_UPSTREAM` | 同上四方法的超时类注入 |
| 磁盘满 | `tests/fault/disk_test.go` | `E_INTERNAL` | 同上四方法的磁盘类注入 |
| cgroup 超限 | `tests/fault/cgroup_test.go` | `E_UNSUPPORTED` | 同上四方法的 cgroup 类注入 |

**实测计数**：fault **6 顶层 Test / 16 子用例 / 22 RUN，全 PASS**（含 `TestKillFaultContract` 错误体契约与 `TestSanityNoFault` 反证）。

**必须写明的口径差异**（本 ADR 的附条件之一，见 §2.4）：四类用的是同一个合成错误 `wafop.NewFaultError(kind, "执行面故障")`（`kore-plugin-waf/tests/fault/helper_test.go:39`；定义 `internal/wafop/types.go:229-253`），`Kind` 只是标签，`classify()` 按标签映射协议码（`internal/wafop/call.go:433-445`）。**没有真实 SIGKILL / 真实超时等待 / `ENOSPC` / cgroup 写入**；`PLUGIN-CATALOG` §8 DoD 的「`kill -9` 后按退避重启；`failed` 不无限重拉」在 kore supervisor 尚未实现（`internal/core/supervisor/view.go:30`「M1 只计数，不做退避」、`manager.go:8-9`、`instance.go:27` 的 `StateFailed` 需人工 enable、`docs/MILESTONE-M1.md:106`），fault 套件也没有重启 / 退避 / `failed` 断言。

因此本 ADR 给双口径结论：

- **门禁口径：满足**——四类文件齐备、实跑 PASS、随 `make check` 的 `go test ./...` 进 waf CI；与项目既有先例一致（`docs/.agents/verify/production-claim-audit.md` 的判据写法、`.agents/verify/waf-prod-verification.md:49-60` 对 waf 四类的 PASS 判定）。
- **字面物理口径：不满足**——缺口如实登记为 B1 / B2（§3），不写成「已满足」。

### 1.3 执行面：不是「只写了用例」

| 门禁 / 载体 | 实际命令 | 覆盖 |
| --- | --- | --- |
| waf `make check` | `gofmt` → `go vet ./...` → `GOWORK=off go test -timeout 200s ./...` → `make race`（`kore-plugin-waf/Makefile:93-99`） | `./...` 含 `tests/boundary` 与 `tests/fault`；race 段只跑 boundary（`:118-121`） |
| waf GitHub CI | `make check`；`if: always()` 再 `make race`（`.github/workflows/ci.yml:33-43`） | 真执行；触发面仅 `workflow_dispatch`（`:6-7`） |
| waf Gitea CI | `make check` + `make race`（`.gitea/workflows/ci.yml:36-41`） | 真执行；触发面 `push: tags: v*` + `workflow_dispatch`（`:7-11`） |
| kore `presets-check` 判据① | 对 23 个 production 仓 `GOWORK=off go test ./tests/boundary/ -count=1`（`scripts/presets-check.sh:502-536`） | waf 在内；判据② 只做 `tests/fault/` 静态存在性核对（`:560-565`，实跑由各仓 CI / `make check` 承担） |

本轮实测（waf 仓根）：`go test -count=1 -v ./tests/boundary/... ./tests/fault/...` → **18 顶层 Test / 47 子用例 / 65 RUN / 0 FAIL，exit 0**；分布 boundary 12/31/43、fault 6/16/22。

### 1.4 能力面（升级的真正理由，不是测试面）

- **ADR-0062（CC 限流）**：`nginx.waf.conf.d` 类目 + `nginx.waf.v1` 纯文本 allowlist，受控写 / 备份 / 回滚；真机 E2E `92b6db1`（`.agents/verify/waf-l7-e2e.md`）——rate=2/burst=1 串行 2×200 + 8×503、并发 10×503、`nginx -T` 含片段与 marker、disable 后恢复 200、两负例回滚完整，P0/P1 = 0。
- **ADR-0068（P1：UA / 目录扫描 / 防盗链）**：`nginx.waf.v2`（http 声明面受限 `map`）+ `nginx.waf.server.v1`（server 执行面 `valid_referers` + `if/return`）+ `nginx.vhost.v2`（唯一固定 include）；真机 E2E `85ba5a9`（`.agents/verify/waf-l7-p1-e2e.md` §10 R2，waf 0.8.1 + site 0.10.1）——`p1Enable` 200 / coverage 2/2、sqlmap / Nikto / evil referer 403、`/.git/` `/.svn/` 444、good / 无 Referer 200、四道门负例 `E_INVALID` / `E_UPSTREAM` / `E_CONFLICT` / `E_UNSUPPORTED` 真返回零残留、`p1Disable` 恢复 200、幂等成立，P0-1 / P0-2 / P1-1 / P1-2 全关。
- **G02**：`docs/PARITY-GAP.md:77` 标「已闭环（2026-12-01）」；`:39` 的 WAF 行已记录 0.8.1 能力面。
- **fuzz 与前端**：`pkg/pluginapi` 有 3 个 WAF 内容策略 fuzz target（seed corpus 含畸形样本），CI 只跑种子不跑主动 campaign；前端 CC + P1 面板与双端截图齐备（审计 §6.3/§6.4）。二者是能力佐证，不作为 ①② 的判据。

### 1.5 两个轴不要混

本次变的是**产品分级**（20 个产品插件的能力深度），不是 `depth_level` 元数据：waf 的索引与仓库 `info.json` 本来就是 `production`。索引 / 仓库的 depth 口径仍是 **23 production / 1 basic（仅 `integrity`）**，本 ADR 不改它，也不拿它当 18/2 的依据。

## 2. 裁决

### 2.1 产品分级：18 生产级 / 2 基础级

**以 `PLUGIN-CATALOG` §6.1 为唯一计数来源，产品分级由 17/3 重定为 18/2**：

- 生产级 **18**：`site` `ssl` `runtime-php` `db-mysql` `file` `backup` `cron` `logs` `monitor` `firewall` `redis` `app-deploy` `runtime-node` `runtime-python` `db-postgres` `dns` `container` `waf`；
- 基础级 **2**：`ssh-guard` `integrity`；
- 产品插件合计仍 **20**（18 + 2），`echo` 验证件不参与评级。

域计数随之重算：**22 能力域 = 20 生产级 + 2 基础级 + 6 项明确不做**（waf 的 WAF 域由基础级转生产级；`site` 仍一仓覆盖 3 域）。

### 2.2 附条件（缺一不可）

1. **同轮全链同步**：`PLUGIN-CATALOG` §6.1 与本表 waf 行、`V1-GOALS`、`ROADMAP`、`AGENTS.md`、`README.md`、`FEATURE-PARITY`、`PARITY-GAP`、`PLUGIN-MATURITY`、`scripts/copy-consistency-check.sh` 的 `EXPECT` 必须一起改；只改一处按 G-06 判不合入。本轮执行清单见 §4。
2. **② 的执行口径必须显式**：按 §2.4 写死在 ADR 里，后续审计按同一口径复跑；不得用「测试已齐」替代「真实故障注入」的字面表述。
3. **技术债显式登记**：B1–B3 作为 v1.1 前的**非阻断**项登记（§3），不得静默消失；若下一轮要把它们升为阻断项，须同时复审 `runtime-node` / `container` 等已升级仓的 fault 成色，不能只卡 waf。
4. **回退条件**：若评审坚持 §6.1 字面物理口径，本裁决暂缓——先补真实四类注入 + supervisor 退避重启，再重走本卡；已同步的文档需按新裁决回滚，不能留两套口径。

### 2.3 与 ADR-0064 的关系（supersede 的最小范围）

- **被 supersede 的只有两处**：ADR-0064 §2.1 的 17/3 名单中 `waf` 一行（移入生产级），以及 §7 复审条件 #1「剩余 3 个基础级」的计数口径（现为剩余 2 个）。
- **不 supersede**：ADR-0064 §1–§7 的其余内容（12/8 → 17/3 的裁决过程、`depth_level` 两轴区分、被否方案、其余复审条件）继续有效；ADR-0045 §2 的 supersede 关系不变。
- ADR-0064 采用 **append-only 注记**（其 §8），不改原文——这既符合该文件 `:3` 的纪律，也符合 `:194`「后续再改分级名单或计数，必须新开 ADR」的要求。

### 2.4 ② 的执行口径（本项目先例，不是本 ADR 新造）

判据写法与执行沿用两条既有先例：

- `.agents/verify/production-claim-audit.md:56`：② 判定 = 每仓 `go test ./tests/fault/ -count=1 -v` 实跑，退出码 0 且无 FAIL 即 PASS；同文件 `:17` 如实记录「13 条是进程内故障旗标……物理上不可能是真实 kill -9 / 磁盘满 / cgroup 超限」。
- `.agents/verify/waf-prod-verification.md:49-60`（G-09 独立 verifier）：对 waf 四类 fault 判 **PASS（已齐、未补造）**，`:36` 明写「四类均为内存 mock 环境，不写真机、不依赖真实权限 / 磁盘 / cgroup」。

**本 ADR 的口径**：② 的「满足」指**判据四类齐备 + 实跑 PASS + 进 CI**，并**同时**披露其为合成故障、§8 DoD 崩溃行为未实现（B1/B2）。凡是引用本 ADR 的下游文档，不得把 ② 写成「真实 kill -9 已通过」。若未来补上真实注入，按 §8 复审条件 #1 重跑并把口径升级为字面口径。

## 3. 技术债（非阻断，但必须带 owner 与复审条件）

### 3.1 B1 ② 是合成错误标签，不是真实故障注入

- 现象：四类共用 `NewFaultError(kind)`，只验证 `classify()` 的 switch；无 SIGKILL / 真实超时 / `ENOSPC` / cgroup 写入（依据同 §1.2）。
- 影响：② 的「四类各 1 次」在字面上不成立；协议码映射正确但物理故障面未取证。
- 处置：列为 **v1.1 前非阻断**；补齐真实注入后按 §8 #1 复审。不得在本 ADR 或下游文档里写成已满足。

### 3.2 B2 §8 DoD 崩溃行为未实现、未断言（内核级，非 waf 单仓可补）

- 现象：`PLUGIN-CATALOG` §8 要求「`kill -9` 后按退避重启；`failed` 不无限重拉」；kore supervisor 当前只计数、不退避，`StateFailed` 需人工 enable（`internal/core/supervisor/view.go:30`、`manager.go:8-9`、`instance.go:27`），`docs/MILESTONE-M1.md:106` 记录未做。
- 影响：即使把「kill -9」理解为对插件进程发信号，§8 的行为面也没有证据；waf fault 的 kill 用例只断言 `E_UPSTREAM`。
- 处置：**不阻断 waf 分级**（它不在 waf 写域，属内核 M1-12/13）；作为独立技术债跟踪，实现后补 fault 断言并按 §8 #2 复审。

### 3.3 B3 新 L7/P1 能力面不在 boundary/fault 四类套件内

- 现象：`assertFault` 只覆盖 status / rules / logs / toggle 四个旧方法（`tests/fault/helper_test.go:107-116`）；boundary 也只覆盖旧 nft / 规则面。`waf.l7.*` 与 `waf.l7.p1*` 的失败路径由 `internal/wafop/l7_test.go` / `p1_test.go` 单测与真机 E2E 覆盖，不在判据 ①② 的套件里。
- 影响：升级依据的「新能力」没有被四类套件直接压住；若按「升级能力必须进四类」读，属覆盖缺口。
- 处置：非阻断；把 L7/P1 纳入 boundary/fault 套件后按 §8 #3 复审。

## 4. 全链同步（本轮执行）

| # | 文件 / 位置 | 改动 |
| --- | --- | --- |
| 1 | `docs/PLUGIN-CATALOG.md` §6.1 标题、等级表、口径澄清、升级判据句、`:233` echo 注；§1 的 waf 行 | 17/3 → 18/2；生产级名单加 `waf`，基础级名单剩 `ssh-guard` / `integrity`；waf 行等级改「生产级」；「剩余 3 个」→「剩余 2 个」 |
| 2 | `docs/DECISIONS/0064-product-grading-17-3.md` | **仅 append** §8 注记：waf 已按本 ADR 升 production，§2.1 waf 行与 §7 #1 计数口径被 supersede；原文不动 |
| 3 | `docs/DECISIONS/0070-waf-product-grade-18-2.md` | 本 ADR（新） |
| 4 | `docs/V1-GOALS.md` §1.1 / §1.2 / §2 / §3 | 产品插件 18+2；名单加 waf；「18 个生产级全部过故障注入」；M3 覆盖数 18 |
| 5 | `docs/ROADMAP.md` §1 / §4 / §5 / §6 / §7.5 / §7.6 / §8 质量表 / 风险表 / §14 | 范围口径与 v1.0 gate 18/2；M5 目标改「剩余 2 个」；深度分级名单与历史表 M5 列；三处文案句；v1.1 路径 |
| 6 | `AGENTS.md:4` | v1 定位 18 项生产级 / 2 项基础级，waf 移出能力边界列表并链 ADR-0070 |
| 7 | `README.md:62` / `:65` | 两处产品插件计数与能力域分级 → 18/2 |
| 8 | `docs/FEATURE-PARITY.md` §0 口径行 / §1 原则 5 / §2 WAF 行 / §4 计数句 | 域分级 20+2；插件分级 18+2；WAF 行等级改生产级、删「升级需另卡」；「22 域 / 20 生产级 + 2 基础级」 |
| 9 | `docs/PARITY-GAP.md` §0 / §1.1 WAF 行与合计 / G02 / G15 / §3 第 4 条 | 域计数 20/2；WAF 行等级；G02 补「已按 ADR-0070 升 production」；「基础级 3 域」→ 2 域 |
| 10 | `docs/PLUGIN-MATURITY.md` §0 盘点时刻 / 分级口径 / 当前结论 / §0.1 / §2 WAF 行 | 产品分级 18/2；WAF「真缺 CC/UA/HTTP 层」改为 CC + P1 已交付；版本快照按历史口径保留、就地标注 HEAD 0.8.1 |
| 11 | `scripts/copy-consistency-check.sh` 头注释 / `EXPECT` / 常量交叉断言文案 | `22/17/3/20/8/24` → `22/18/2/20/8/24`；生产级 18 / 基础级 2 |
| 12 | `.agents/LOG/DECISIONS.md` | 追加本裁决行（G-23） |
| 13 | `.agents/verify/waf-prod-18.md` | 执行验收报告：ADR、同步清单、grep、退出码、commit sha、技术债登记 |

**不改**：`kore-plugins` 索引 / 预设 / 市场页（`depth_level` 与产品分级无关，waf 已是 production；预设无产品分级字段，`presets-check` 已 8 pass / 0 fail）；任何插件仓代码 / 测试（含 `kore-plugin-waf/tests/**`，本卡只读复跑）；`scripts/presets-check.sh` 判据；历史 ADR 原文与 `.agents/verify/` 既有证据。

## 5. 检查方法（可复核）

```bash
# 1) 文档门禁（元信息 / 相对链接 / 占位词 / 关键口径）
bash scripts/docs-check.sh; echo "docs-check=$?"

# 2) 文案一致性 + 自测（真源解析 + 漂移注入）
bash scripts/copy-consistency-check.sh; echo "copy-consistency=$?"
bash scripts/copy-consistency-check.sh --self-test; echo "self-test=$?"

# 3) 预设 / depth 一致性 + 判据① 跨仓实跑
bash scripts/presets-check.sh; echo "presets-check=$?"

# 4) waf 判据①②：直接复跑（只读）
cd ../kore-plugin-waf && GOWORK=off go test -count=1 -v ./tests/boundary/... ./tests/fault/...

# 5) 旧口径残留（活文档应为零命中；历史 ADR / verify / 台账历史行允许保留）
grep -rnE "17 ?(项|个)? ?生产级|3 ?(项|个)? ?基础级|17/3|19/3" \
  AGENTS.md README.md docs --include='*.md' \
  | grep -vE '^docs/(DECISIONS|MILESTONE-[^/]+|PLAN)'
```

判定：三项门禁 exit 0；第 4 项 18 顶层 / 47 子用例 / 65 RUN / 0 FAIL；第 5 项零命中。残留若出现，必须逐条归入「历史 ADR / 冻结证据 / 台账历史行」并写进验收报告，不得靠改口径消失。

## 6. 被否方案

| 方案 | 否决理由 |
| --- | --- |
| A. 维持 17/3 不动，等下一轮再说 | 能力面 G02 已闭环、测试面在现行门禁口径下满足、CI 真跑；继续用 ADR-0064 的「L7 未做」理由压着，是用旧结论覆盖新证据（与 ADR-0064 否决「维持 12/8」同构） |
| B. 等 B1–B3 全补齐再升 | B2 是内核 supervisor 缺口（`view.go:30` / `manager.go:8-9`），不在 waf 写域；把内核级能力当成单仓升级前置，等于让 18/2 无限期挂起，并把「测试/内核缺实现」与「waf 能力不足」混为一谈 |
| C. 只改 CATALOG §6.1，其它文档与 EXPECT 不动 | `copy-consistency-check.sh` 的 EXPECT 与 README / AGENTS 会立刻红（审计 §4.4 已预检）；违反 G-06 与「计数唯一来源」，会同时存在 18/2 与 17/3 两套口径 |
| D. 用 `depth_level` 的 23/1 直接宣布 waf 早已生产级 | 两轴不同：`depth_level` 是 24 仓声明元数据，产品分级是 20 个产品插件的能力深度；混用会把 `echo` 与 3 个支撑件算进评级，也会把元数据 production 误读成产品生产级（ADR-0064 §1.5 已裁决） |
| E. 把 ② 写成「真实 kill -9 已通过」以让结论干净 | 虚报字面缺口，违反证据纪律与 G-07；审计与 G-09 报告都明确记录了「内存 mock、非真实故障」，本 ADR 必须与之一致 |
| F. 借本次顺带把 `ssh-guard` / `integrity` 一起升 | 能力缺口未解：`ssh-guard` 真写宿主待授权（G14）、`integrity` 病毒库属设计边界（明确不做）；升级判据不是「测试已齐」而是能力面，越权顺带升会造成假生产级 |

## 7. 后果与遗留

- 产品分级唯一真源仍是 `PLUGIN-CATALOG` §6.1，当前 **18 生产级 / 2 基础级 = 20 个产品插件**；域计数 **20 生产级 + 2 基础级 = 22 域**。`depth_level` 23/1 只作元数据轴，引用时必须注明轴。
- v1.1 的 **20/0** 目标不变，剩余 2 仓（`ssh-guard` / `integrity`）的能力边界与升级前置仍按 ADR-0064 §2.4 与 `PARITY-GAP` G14 跟踪。
- B1–B3 是本裁决的**已知成本**：本轮以门禁口径升级，字面物理口径未满足。任何下游文案（README / 商店 / 安装器 / 对标矩阵）引用 waf 时必须带「附条件」，不得宣称「真实故障注入已通过」。
- 历史文档保留旧数字（ADR-0064 原文、`MILESTONE-*`、`PLAN.md`、`.agents/verify/` 冻结证据、台账历史行），不构成当前口径。
- `PLUGIN-MATURITY` 的 WAF 行版本列是 11-23 快照（0.5.4），本轮只就地标注 HEAD 0.8.1 与能力交付，不逐条回填历史快照。

## 8. 复审条件

1. **B1 补齐真实故障注入**（SIGKILL / 真实超时 / `ENOSPC` / cgroup 写入进入 `tests/fault/`）→ 重跑 §1.2 与 §5 #4，把 ② 从「门禁口径」升为「字面口径」，并在本 ADR 追加注记。
2. **supervisor 退避重启落地**（M1-12/13：`kill -9` 后按退避重启、`failed` 不无限重拉）+ fault 套件补重启 / 退避 / `failed` 断言 → 关闭 B2，重评 §8 DoD 的 ② 判据。
3. **L7 / P1 能力进入 `tests/boundary` 或 `tests/fault` 四类套件** → 关闭 B3，重跑判据 ①②。
4. **`ssh-guard` / `integrity` 任一升生产级** → 重算 18/2 与 20/2，同轮改 CATALOG §6.1、V1-GOALS、ROADMAP、AGENTS、README 与本 ADR，并新开 ADR（ADR-0064 §7 #1 的机制继续有效）。
5. **`presets-check` 的 depth 判据 / `copy-consistency` EXPECT 变更** → 本 ADR §4/§5 的检查方法失效，须同轮更新。
6. **任一 production 仓失去 `tests/fault/` 或 `tests/boundary/`** → 按 G-20 降级或补测，分级数字随之重算，不得静默保留。

## 9. 追加注记（2026-12-01，append-only：② 执行口径按 ADR-0072 收紧）

> 本节只追加，不改 §0–§8 原文。

- **触发**：task-97 审计（`09513b8`）证明判据② 旧门禁只查目录；[ADR-0072](./0072-fault-gate-b.md)（accepted）按方案 B 把 ② 升级为「四类硬检查 + 合成登记 + 实跑」。
- **waf 的 ② 仍按 §2.4 双口径披露**：四类文件齐 + 实跑 PASS 成立（39 RUN / 0 FAIL），但四类共用 `wafop.NewFaultError(kind)`（§3.1 B1），已登记 `scripts/fault-synthetic-pending.txt`（2026-12-01 / v1.1 / 理由同 B1）；门禁输出为 `[WARN]`，不得写成「真实故障注入已通过」。
- **不变**：§1–§8 的 18/2 裁决、B1–B3 技术债与复审条件；补齐真实注入后按 §8 #1 复审，并从合成登记清单删除 waf。
- **同步**：`QUALITY-GATES`、`AGENTS.md`、ADR-0064 §9 已同轮更新；明细见 `.agents/verify/fault-gate.md`。

## 10. 追加注记（2026-12-01，append-only：B1 状态更新——kill / ENOSPC / cgroup 已转真实用例）

> 本节只追加，不改 §0–§9 原文。

- **触发**：`kore-plugin-waf` `d06998b`（`[agent:waf-real-faults]`，task-103）新增 `tests/fault/real_kill_test.go` / `real_disk_test.go` / `real_cgroup_test.go` / `real_fault_helper_test.go`（4 文件 / +712 行）：真实 SIGKILL 终止 nginx 替身子进程、真实 `/dev/full` 写入返回 `ENOSPC`、真实 cgroup（`systemd-run --user --scope -p MemoryMax=32M`）OOM；三类均由 `KORE_REAL_FAULT=1` 门控，默认 `go test` skip 并打印原因，有环境时真跑。
- **B1 现状（更新 §3.1 的时点口径）**：kill -9 / `ENOSPC` / cgroup 三类**已从合成标签转为真实故障用例**（仍断言 `E_UPSTREAM` / `E_INTERNAL`、两文件回滚、不 reload，并额外取证真实 PID / errno / `memory.max`）；**timeout 与四方法（status / rules / logs / toggle）合成矩阵仍是合成**（`tests/fault/timeout_test.go` 仍走 `wafop.FaultTimeout`，`tests/fault/helper_test.go:39` 的 `NewFaultError(kind)` 仍覆盖四方法契约）。故 B1 由「四类全合成」降为「部分真实」，字面口径仍未全满足，保持 v1.1 非阻断登记；`scripts/fault-synthetic-pending.txt` 的 waf 行归 task-109（waf-timeout-real）维护，本卡只读核对（截至本节落笔，该行内容与本节一致：三类真实 + timeout/四方法合成），不抢改。
- **复审口径**：ADR-0072 §7 #1 的完整复审条件（四类真实 + 逐仓移出合成清单）**尚未满足**，本次仅做 B1 状态更新；待 timeout 真实注入落地并改造四方法合成矩阵后，再按 §8 #1 把 ② 升为字面口径，并从合成登记清单移除 waf。
- **不变**：§1–§9 的 18/2 裁决、§2.4 双口径、§3.2 B2、§3.3 B3 与 §8 复审条件均不变；`docs/RELEASE-NOTES-0.1.15.md:102` 已同轮改写。明细见 `.agents/verify/b1-doc-fix.md`。

## 11. 追加注记（2026-12-01，append-only：B1 状态再更新——真实超时也已落地）

> 本节只追加，不改 §0–§10 原文。

- **触发**：`kore-plugin-waf` `0032c41`（`[agent:waf-timeout-real]`，task-109）新增 `tests/fault/real_timeout_test.go` 并扩展 `real_fault_helper_test.go`（+135 行）：真实子进程 `sleep 5` + `context` 100ms 到点由 `os/exec` 杀掉并回收，断言 `E_UPSTREAM` / 超时文案 / 两文件回滚 / 不 reload，并取证 `context.DeadlineExceeded`、替身 SIGKILL、存活时间与 PID 回收；`KORE_REAL_FAULT=1` 门控，默认 skip。
- **B1 现状（更新 §10 的时点口径）**：kill -9 / 超时 / `ENOSPC` / cgroup **四类均有真实故障用例**（`d06998b` 三类 + `0032c41` 超时）；仍为合成的只剩四方法（status / rules / logs / toggle）`NewFaultError(kind)` 矩阵。`scripts/fault-synthetic-pending.txt` 的 waf 行已由 task-109 `ad095f2` 同步为「四类均真实 + 仅四方法合成」，与本注记一致。
- **复审口径**：§8 #1 的「四类真实」条件已满足；但 ADR-0072 §7 #1 的「逐仓移出合成清单」未满足（四方法矩阵仍为合成，pending 保留 waf 行）。故本 ADR 仍按 §2.4 双口径披露，**不宣布 ② 已升为完全字面口径**；待四方法矩阵改造并移出清单后，再按 §8 #1 复审。
- **不变**：§1–§9 的 18/2 裁决、§2.4 双口径、§3.2 B2、§3.3 B3 与 §8 复审条件均不变；`docs/RELEASE-NOTES-0.1.15.md:102` 已同轮更新为四类口径。
