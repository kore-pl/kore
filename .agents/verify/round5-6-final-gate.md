# task-70 · Round5-6 独立终验报告（final-gate-r6）

> 状态: 实测（独立 verifier，不复用实现者/其它 verifier 结论）· 归属: `[agent:final-gate-r6]` · 时间: 2026-12-01 01:14–01:35 +08
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore`（被验收仓）+ 兄弟仓 `kore-plugins` / `kore-plugin-site` / `kore-plugin-waf` / 其余 21 个插件仓（只读）
> 被测 HEAD: `kore` `9ef29dd06e1510dc064c1dbfcb80f8bd45bfa082`（跑前跑后一致）· Go `go1.26.8 linux/amd64` · 24 核
> 执行契约: 只认命令 + 退出码；失败区分真/环境；只写本文件并只提交本文件；不 push / 不 amend / 不 `git add .`；不碰 8787 主实例与 `.kore-local*` 运行态。

## 0. 总评（先给结果）

**门禁层 PASS；发布链未闭环，不构成“可发布”裁定。**

| 维度 | 结论 | 一句话证据 |
| --- | --- | --- |
| `make check` 21 段 | **PASS（第 20 段 WARN 折算）** | 21/21 段 `rc=0`、最终 `EXIT=0`、总耗时 **307.5s**，起止 HEAD 均 `9ef29dd`；第 20 段有 5 个 `[FAIL]` 行按 G-33 WARN 级不阻断（见 P2-1） |
| 独立门禁（9 条 / 13 次命令） | **PASS** | 全部 `rc=0`（9 个门禁目标 + 4 个 `--self-test`） |
| 回归抽查 | **PASS** | 6 组回归全绿：内核 `.inc`/同秒备份、waf P1 四道门、site roots、`node --check`、`make frontend`、`ui-shot` |
| waf 生产级判据①② | **PASS（门禁口径）** | boundary+fault 独立复跑 18 顶层 / 47 子用例 / 65 RUN / 0 FAIL，与 `waf-prod-18` 声明逐数一致 |
| 跨仓对账 | **一致** | kore `272a496..HEAD` = 24 提交；26 仓（kore + 索引 + 24 插件）HEAD/status 与报告一致，插件的 `replace` 跨仓零命中 |
| 未闭环 | **存在** | 内核 0.1.15 / pluginapi 未 tag 未推、索引 7 提交未推、B1–B3、多 IP/TLS/负载未测 |
| 新发现 | **P2 ×1（本轮引入）** | waf `internal/wafop/p1.go` 新增 4 条 A3 文案违规 → `make check` 第 20 段 5 个 `[FAIL]`（WARN 级不阻断）；无 P0/P1 缺陷 |

> 一句话：**代码与门禁这一层可以过；但 0.1.15 内核链（含 pluginapi SDK tag）与索引都没有推出去，谁现在宣布“可发布”都是在拿 v0.1.13 的已发布内核去装 `requires_kore >=0.1.15` 的 site 0.10.1 / waf 0.8.1——装不上。**

## 1. 环境与基线

| 项 | 值 |
| --- | --- |
| 缓存约定（按任务卡） | `GOCACHE=/tmp/gocache-r6final`、`GOTMPDIR=/tmp/gotmp-r6final`（`make check`、内核/waf/site 回归统一使用） |
| 起止 HEAD | `9ef29dd06e1510dc064c1dbfcb80f8bd45bfa082` / 同一 SHA（跑期间无并发提交） |
| 起止时刻 | 01:15:42.83 → 01:20:50.36（`make check` 本体 307.5s；不含本报告写作与跨仓对账） |
| 主实例 | 全程未登录、未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`；`ui-shot` 用独立 `--config` + 随机端口 + `/tmp` state |
| 工作树写前状态 | `git status --porcelain` = 42 项未跟踪、0 项已修改 tracked（均为既有 `dist/*.tar.gz`、`data/`、旧 verify 报告等，非本轮产生） |

## 2. `make check` 21 段（逐段退出码 + 耗时）

命令（工作区 `kore/`，整段 recipe 自带 `fail=0` 聚合，任一段非 0 即整体 `exit 1`）：

```text
$ GOCACHE=/tmp/gocache-r6final GOTMPDIR=/tmp/gotmp-r6final make check
```

**最终 `EXIT=0`，总耗时 307.5s，`START_HEAD == END_HEAD == 9ef29dd`。**
耗时口径：对逐行打时间戳的日志按 `[RUN ] N/21` 标记求差（行缓冲），非 make 内建计时；21 段合计 307.5s，与总耗时一致。

| 段 | 内容 | 关键结果 | rc | 耗时 |
| --- | --- | --- | --- | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`（WARN=11 份文档行数越界，存量） | 0 | 11.7s |
| 2 | 依赖白名单 + 兼容基线（文本层） | 兼容基线钉死通过；第三方 `2/3`（bbolt/yaml.v3）；同仓 module `replace => ./pkg/pluginapi` | 0 | 0.0s |
| 3 | 薄壳边界 | `4 pass`；业务域词 0 命中 / 业务动作词 0 命中；无同进程动态库 | 0 | 0.4s |
| 4 | repo-check | `5 pass`；无插件代码 / 无插件 import / 无索引 / 无 submodule | 0 | 0.3s |
| **5** | **canonical-check（口径唯一）** | **`15 pass, 0 warn, 0 fail`**；规则 1/1b/1c、2/2b、3、4、5、6 全 OK；内嵌 `copy-consistency` `23 pass`；`GOGC=50` / `GOMEMLIMIT=6MiB` / `GOMAXPROCS=8` 与 ADR-0015 一致；预算声明 `24 MiB`/`12 MiB`/`推荐 ≤2` 各 3/3 份命中 | 0 | 0.2s |
| 6 | log-check（台账） | `8 pass, 0 warn`；DECISIONS 130 条 / DISPATCH 98 条 / sessions 3/3 | 0 | 0.0s |
| 7 | wt-check（worktree） | `4 pass, 0 warn`；工作树 1、无 `wt-*`/`tmp-*` 分支 | 0 | 0.0s |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`；根九件套 + CI + MIT 头 | 0 | 1.5s |
| **9** | **case-check（大小写）** | **`27 pass, 1 warn, 0 fail`**；唯一 WARN = 2 个文档 URL owner 段大写（`1Panel-dev` / `Microsoft`，竞品参考链接，非本项目仓）；module 路径全小写、同目录无大小写冲突、插件 id 合规 | 0 | 45.7s（静态段最慢，全仓遍历） |
| 10 | frontend 首屏 | `91092 B ≤ 307200 B`（余量 216108）；i18n 增量 `2941 ≤ 3072`；无 map/.vite/字体；首屏漂移 WARN（存量，见 §7 P2-3） | 0 | 0.1s |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根下安装目录外零新增 | 0 | 9.7s |
| 12 | secret-check | `0 FAIL / 49 处匹配`（占位/grep 正则均合规，5 WARN 存量） | 0 | 0.0s |
| **13** | **plugin-oss-check（25 仓）** | **`25 pass / 0 warn / 0 fail`**（24 插件仓 + 索引仓九件套/CI 模板） | 0 | 3.5s |
| **14** | **store-check（G-17）** | **`24 pass, 0 fail, 0 warn`**；DIST 检查 `236 一致 / 0 缺件 / 27 索引未收录跳过`；info.json 14 必填字段、id/目录、info/manifest 版本一致、`replace` 跨仓零命中 | 0 | 0.3s |
| **15** | **presets-check（G-18/G-20）** | **`8 pass, 0 warn, 0 fail`**；8 预设 RSS/常驻/体积全过；`depth_level` 24 仓 **0 条不一致**；判据① **23/23 production 仓 `go test` PASS（25.4s）** | 0 | 40.9s |
| 16 | 公钥单一真源 + market | 两处公钥 `3e461a07…df1c0` 一致；`market/plugins.js` 与索引逐字节一致（24 插件） | 0 | 0.0s |
| 17 | 交叉编译（G-16） | 五目标全仓 `go build ./...` + `kored` 五产物真编译 `exit 0`（18383ms） | 0 | 18.4s |
| 18 | race 门禁（跨仓 boundary） | 本仓 SKIP（无 tests/boundary）；25 仓接线完整 + `-race` 真跑全绿 | 0 | 84.2s |
| 19 | 全仓 `-race` | `17 个包，79s，零 DATA RACE` | 0 | 78.7s |
| 20 | usability-check（G-33） | `0 pass / 502 warn / 4 fail / 195 unverified`；**5 个 `[FAIL]` 行 → 聚合为 WARN 不阻断**（详见 §7 P2-1） | 0 | 10.8s |
| 21 | `pkg/pluginapi` 全量 `-race` | `2 个包，2s，零 DATA RACE` | 0 | 1.0s |

> 重点段小结：**5/9/13/14/15 全部 `rc=0`**。其中 5 段是口径唯一性总闸（含 23 条文案一致性断言），9 段唯一的 WARN 是外部竞品 URL 大小写，13/14 段覆盖 25 仓与 24 仓规范（0 fail），15 段把 23 个 production 仓的边界用例真跑了一遍（23/23 PASS）。

## 3. 独立门禁（12 次执行，逐条退出码）

命令均在 `kore/` 下逐条执行，`bash .tmp/r6f-gates.sh` 顺序采集（脚本只读，self-test 自带 `/tmp` 夹具并在退出时删除）：

| # | 门禁 | 命令 | rc | 关键输出 |
| --- | --- | --- | --- | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；WARN=11 份文档行数越界 |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配`，5 WARN（既有报告中的 grep 正则片段，非凭据） |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail`（内嵌 copy-consistency `23 pass`） |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail`；真源解析 `18/2/20`、域 `22`、预设 `8`、插件仓 `24` |
| 5 | copy-consistency `--self-test` | `… --self-test` | **0** | 15 用例全过（干净 copy exit 0；12 类漂移 exit 1；历史排除 exit 0；真源缺失 exit 1；目标缺失 SKIP） |
| 6 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 0 warn, 0 fail`；判据① `23/23 PASS（25.4s）`；depth 24 仓 0 不一致 |
| 7 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；236 dist 一致 / 27 索引未收录跳过 |
| 8 | store-check `--self-test` | `… --self-test` | **0** | `6 pass, 0 fail` |
| 9 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 10 | oss-check `--self-test` | `… --self-test` | **0** | `1 pass, 0 fail` |
| 11 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`；WARN=2 个外部 URL owner 大写 |
| 12 | case-check `--self-test` | `… --self-test` | **0** | `7 pass, 0 fail` |
| 13 | market-check | `make market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |

> 注：表中 13 行为 12 次门禁脚本执行 + 1 个 make 目标，合 13 条命令，全部 `rc=0`。`docs-check --self-test` 未在任务清单内，未单跑（第 1 段已覆盖主判据）。

## 4. 回归抽查（6 组，命令 + 退出码 + 证据）

| # | 项 | 命令 | rc | 证据 |
| --- | --- | --- | --- | --- |
| R1 | 内核 `.inc` 类目后缀 + 同秒备份 | `go test -count=1 -v -run 'TestServerClassIncAcceptedEndToEnd\|TestServerClassRejectsOtherSuffixes\|TestIncSuffixOnlyForServerClass\|TestWAFClassConfAcceptedEndToEnd\|TestSameSecondDoubleWriteBackupUniqueAndRollback\|TestWriteDeclaredSameSecondDoubleWriteRollback' ./internal/core/filewrite/` | **0** | 6 顶层 / 8 RUN 全 PASS（0.178s）：`.inc` 在 server 类目真实落盘；`.conf`/`.sh` 仍拒且不落盘；`.inc` 在 `.conf` 类目仍拒；固定时钟同秒两次写备份目录唯一 + 回滚链 v1→v0 可用 |
| R2 | waf P1 定向（含四道门失败用例） | `cd ../kore-plugin-waf && GOWORK=off go test -count=1 -v ./internal/wafop/` | **0** | `175 RUN / 175 PASS 行（顶层 115 + 子用例 60）/ 0 FAIL`；38 个 P1 测试函数；`TestP1EnableGateFailures` 9 个子用例全 PASS：门1×2、门2×2（含回滚后 `-t` 仍失败）、门3×4（`-T` 失败 / marker 缺失 / 重复 map / 覆盖度 2:1）、门4 reload 失败 |
| R3 | waf 判据①②（boundary+fault） | `GOWORK=off go test -count=1 -v ./tests/boundary/... ./tests/fault/...` | **0** | **18 顶层 PASS / 47 子用例 / 65 RUN / 0 FAIL**，与 `waf-prod-18.md` §4.5 与 `waf-grading-audit.md` §2/§3 计数逐数一致 |
| R4 | site roots（默认根 `/var/www`） | `cd ../kore-plugin-site && GOWORK=off go test -count=1 -v -run 'TestDefaultSiteRoot\|TestPluginDataNotice\|TestCreateUsesDefaultRoot\|TestExplicitRootWins\|TestDefaultRootPassesV2Policy\|TestExistingSiteRootNotMigrated\|TestOutsideInstallMarked' .` | **0** | 9 顶层全 PASS：注入 `KORE_PLUGIN_DATA` 默认根仍 `/var/www/<domain>`；`default_root_base=/var/www`；显式 root 优先；既有站点不迁移；默认根过 v2 前缀判据 |
| R5 | `node --check` + `make frontend` | `node --check web/waf.js`；`make frontend` | **0 / 0** | `web/waf.js` 语法通过（node v24.21.0）；首屏 gzip `91092 ≤ 307200`，i18n 增量 `2941 ≤ 3072`，dist 无 map/.vite/字体 |
| R6 | `ui-shot waf-p1`（隔离实例 + 真实 Chromium） | `bash scripts/ui-shot.sh --scene waf-p1 --route 'security/network?section=waf' --desktop --mobile --mock /tmp/waf-p1-r6/mock.json --expect-text '流量规则（P1）' --settle 1800 --out-dir /tmp/waf-p1-r6/shots2` | **0** | 桌面 `1440×4127`、手机 `390×844`；截图可见「流量规则（P1）」面板、`P1 已生效`、`配对：两文件齐备（声明面+执行面）`、`覆盖 2/2（完整）`、`nginx 配置可解析`；隔离实例 `port=48679`，结束即停 |

R6 过程说明（如实记录）：第一次执行（`shots/`）mock 路由顺序写反（通配 `**/api/v1/invoke/waf/**` 最后注册 → Playwright 后注册优先，覆盖了具体方法），截图落在空状态（`覆盖 0/0`），但脚本仍 `exit 0`。修正 mock 顺序后重跑（`shots2/`）得到上述“已生效”态。**`ui-shot` 的退出码只证明渲染与截图链路，不证明 mock 内容为真**——真机 nginx 结论见 §8 边界 1。

### 4.1 活文档 18 生产级 / 2 基础级一致性（grep）

```text
$ grep -rnE "17 ?(项|个)? ?生产级|3 ?(项|个)? ?基础级|17/3|19/3" AGENTS.md README.md docs --include='*.md' \
  | grep -vE '^docs/(DECISIONS|MILESTONE-[^/]+|PLAN)'
（无输出，grep rc=1 → 0 命中）
```

- 正向命中：活文档 `18/2` 相关表述 15 处（`AGENTS.md:4`、`README.md:62/65`、`PLUGIN-CATALOG §6.1`、`V1-GOALS`、`ROADMAP`、`FEATURE-PARITY`、`PARITY-GAP`、`PLUGIN-MATURITY`）。
- 真源解析：`copy-consistency` 从 `PLUGIN-CATALOG §6.1` 解析出 `生产级 18 / 基础级 2 / 产品插件 20`，常量交叉断言 `22/18/2/20/8/24` 一致。
- 历史文档（`docs/DECISIONS/0064`、`0045`）仍含 17/3 原文——按 append-only 纪律保留，被 copy-consistency 显式排除，不判漂移。

### 4.2 制品 / 索引独立对账

| 项 | 结果 |
| --- | --- |
| 索引条目 ↔ 24 仓 `info.json.version` | **24/24 一致，0 不一致** |
| `site@0.10.1` 本地 dist ↔ 索引 | sha256 `aa594e9a8af88418…` 与 size `2969481` **逐值一致** |
| `waf@0.8.1` 本地 dist ↔ 索引 | sha256 `d7daad67b90831cb…` 与 size `3001674` **逐值一致** |

## 5. 跨仓对账

| 仓库 | HEAD | 分支 | 工作树 | 备注 |
| --- | --- | --- | --- | --- |
| `kore` | `9ef29dd` | main | 42 未跟踪 / 0 tracked 修改 | `272a496..HEAD` **24 提交**；核验时领先 `origin/main` **111 提交（未推）**，本报告 2 次提交后为 113，仍未推；最新 tag `v0.1.13` |
| `kore-plugins` | `579c35c` | main | 2 未跟踪（`.tmp-validate-out.txt`、`dist/`） | 领先 `origin/main` **7 提交（未推）** |
| `kore-plugin-waf` | `5d395ec` | develop | 干净 | 0.8.1 已收录；`5d395ec`=docs 同步 |
| `kore-plugin-site` | `68949ca` | develop | 干净 | 0.10.1 默认根修复 |
| 其余 21 插件仓 | 见下表 | — | 全部干净 | 无未提交改动 |

其余插件仓（只读）：

| 仓库 | HEAD | 仓库 | HEAD |
| --- | --- | --- | --- |
| kore-plugin-app-deploy | `b1a6e0b` | kore-plugin-logs | `514f6ab` |
| kore-plugin-backup | `60f9e08` | kore-plugin-monitor | `633ec11` |
| kore-plugin-container | `1bde146` | kore-plugin-process | `c50b8e9` |
| kore-plugin-cron | `7305ee3` | kore-plugin-redis | `2138242` |
| kore-plugin-db-mysql | `6566658` | kore-plugin-runtime-node | `a526b7b` |
| kore-plugin-db-postgres | `666ae6b` | kore-plugin-runtime-php | `ae38b11` |
| kore-plugin-discover | `c06da79` | kore-plugin-runtime-python | `37e35c3` |
| kore-plugin-dns | `6c21e72` | kore-plugin-ssh-guard | `62642f4` |
| kore-plugin-echo | `dcf12f2` | kore-plugin-ssl | `8d5ff5e` |
| kore-plugin-file | `6bec464` | kore-plugin-terminal | `11db053` |
| kore-plugin-firewall | `7614bd3` | — | — |
| kore-plugin-integrity | `351e89d` | — | — |

### 5.1 `kore` 提交清单（`272a496..HEAD`，24 条，旧→新）

```text
0aea424 [agent:release-prep-115] chore(release): 内核 0.1.15 版本元数据与变更记录
adbade0 [agent:release-prep-115] docs(verify): task-58 0.1.15 版本链预执行报告
c7da730 [agent:rootcap-20] feat(registry): root_actions 上限 16→20（ADR-0068 P1 前置）
892a644 [agent:rootcap-20] docs(verify): 回填 rootcap-20 提交 sha
49bf426 [agent:p1-s1] docs(verify): task-56 ADR-0068 WAF P1-S1 site 侧验收（034ccd2）
f8e771a [agent:p1-w1] docs(verify): task-57 WAF P1-W1（后端）验收报告（1e8096c）
1274742 [agent:p1-w1] docs(verify): 补记 task-57 make check 证据
e2b7545 [agent:waf-p1-ui] feat(web): WAF 流量规则 P1 面板（状态/表单/二次确认/四类错误下一步）
a001bb0 [agent:waf-p1-e2e] docs(verify): task-61 WAF P1 真机 E2E（P0×2 阻断）
7444ace [agent:waf-p1-ui] docs(verify): task-60 流量规则 P1 前端验收（e2b7545）
8ca5eeb [agent:waf-p1-ui] docs(verify): 修正 task-60 报告行号引用
1ca18e6 [agent:wfix-coverage] docs(verify): task-63 WAF P1 覆盖度/P2 修复验收（f7f84c8）
ba62bee [agent:sfix-root] docs(adr): ADR-0069 站点默认根回归 /var/www
850b913 [agent:kfix-inc] fix(core/filewrite): 类目后缀放行 .inc 与备份目录唯一化（task-62）
bf881fb [agent:kfix-inc] docs(verify): 回填 kfix-inc 提交 sha
c87e59f [agent:p1-doc-sync] docs: 同步类目后缀/覆盖度/默认根口径（task-65）
85ba5a9 [agent:waf-p1-e2e] docs(verify): task-61 P1-V1 修复后复跑（P0/P1 关闭）
cbc12e3 [agent:p1-doc-sync] docs(verify): task-65 验收报告
ff76d59 [agent:p1-index] docs(parity): G02 闭环（WAF P1 流量层 + site 0.10.1/waf 0.8.1 收录）并重算 §2 计数
ea82205 [agent:p1-index] docs(parity): 清理 G02 闭环后 §3 的残留指代
5551d70 [agent:waf-grade-audit] docs(verify): WAF 产品分级 17/3→18/2 独立审计（task-68）
a6565e8 [agent:resource-r6] docs(verify): P1 装齐后资源复测（site 0.10.1 + waf 0.8.1 + 3 lazy）
2289f98 [agent:waf-prod-18] docs(decisions): WAF 产品分级 17/3→18/2（ADR-0070，附 B1–B3 技术债）
9ef29dd [agent:waf-prod-18] docs(verify): 回填主提交 sha（2289f98）
```

## 6. 未闭环清单（与任务卡第 5 项逐条核对）

| # | 未闭环项 | 本轮核实事实 |
| --- | --- | --- |
| 1 | **内核 0.1.15 未 tag、未推** | `Makefile VERSION ?= 0.1.15`；最新 tag **`v0.1.13`**；HEAD 领先 `origin/main` **111 提交**；`git describe --tags --contains HEAD` 无 tag |
| 2 | **`pkg/pluginapi` 未发 tag** | 最新 tag `pkg/pluginapi/v0.4.0` = `4aafdfe`（2026-11-28），**不含** `c37f319`（v2 三类目三策略/三校验器）；`site` 钉 `pluginapi v0.3.0`、`waf` 钉 `v0.1.5`，故 site 只能用「字面量钉 + 剥 include 后走 v1」验证 v2 渲染（`sfix-root.md` §2 已声明） |
| 3 | **索引未推** | `kore-plugins` HEAD `579c35c`，领先 `origin/main` **7 提交**；含 site 0.10.1 / waf 0.8.1 收录与重签 |
| 4 | **B1–B3 技术债** | 见 ADR-0070 §3：B1 ② 是 `NewFaultError(kind)` 合成错误标签（无真实 SIGKILL/超时/ENOSPC/cgroup）；B2 supervisor 未实现 `kill -9` 退避重启、`failed` 需人工 enable；B3 `waf.l7.*`/`p1*` 未进 boundary/fault 四类套件。ADR §2.4 明确禁止下游写成“真实 kill -9 已通过” |
| 5 | **多 IP / TLS / 负载未测** | `waf-l7-p1-e2e.md` §9 边界 6：只建 2 个 HTTP 站点（8080/8081），未测 TLS/force_https、PHP-FPM、反代、停用站点副本、v1→v2 升级重渲染、IPv6、代理头、多客户端 IP、并发/长稳 |

**发布链后果（本轮新增判断）**：`site 0.10.1` / `waf 0.8.1` 的 `requires_kore = >=0.1.15 <0.2.0`，而已发布内核最新 tag 是 `v0.1.13` → **已发布内核装不上本轮收录的 site/waf**；在内核 0.1.15 打 tag 并推送前，本轮的“商店可装”只在本地兄弟仓 + 本地索引成立。

## 7. P0 / P1 / P2

### P0（发布阻断缺陷）：无

`make check` 21/21、9 条独立门禁、6 组回归、跨仓对账均未发现 P0 级代码缺陷；`waf-l7-p1-e2e.md` §10 的 P0-1/P0-2 已在 `850b913` + `f7f84c8` 关闭，本轮 R1/R2/R3 独立复跑支持该结论。

### P1（发布/口径阻断，非代码缺陷）

| # | 问题 | 证据 | 建议 |
| --- | --- | --- | --- |
| P1-1 | 发布链未闭环：内核 0.1.15 无 tag、111 提交未推；pluginapi 最新 tag 不含 v2 校验器；索引 7 提交未推 | §6 第 1–3 条 | 打 `v0.1.15` + `pkg/pluginapi/v0.5.0`（或下一可用号）→ 三端推送 → 索引推送；之后才能对外声明“可安装 site 0.10.1 / waf 0.8.1” |
| P1-2 | 「waf 已升生产级」的 ② 只在项目现行「合成故障」口径成立，字面物理口径不成立 | ADR-0070 §2.4/§3.1；`waf-grading-audit.md` §7.1 B1 | 保持 ADR 的显式披露，任何汇总材料不得写“真实 kill -9 已通过”；v1.1 前补真实注入（复审触发 #1） |

### P2（WARN 级/卫生项）

| # | 问题 | 归因与影响 | 证据 |
| --- | --- | --- | --- |
| P2-1 | **G-33 A3 新增 4 条 waf 文案违规**：`internal/wafop/p1.go` 4 条 user-facing 文案不满足「≥8 字且含请/应/需/例/如」；使 A3 waf 总数 23→27，超出 `usability-pending.txt` 登记上限 23，4 条旧 `validate.go` 条目被挤成 `[FAIL]`。`make check` 第 20 段因此打印 5 个 `[FAIL]`（WARN 级不阻断，整体仍 exit 0）；单跑 `bash scripts/usability-check.sh` 为 **exit 1** | **本轮 272a496..HEAD 引入**（p1.go 为 P1 新文件；旧 4 条 validate.go 文案早在 `58b86a6`/`8dc0c27`）；无任何报告登记 | 第 20 段日志 `[FAIL] A3 waf: internal/wafop/validate.go …（超出登记条数 23，新增违规）`；`A3 waf` 共 27 条（23 WARN + 4 FAIL），按文件 `call.go 5 / level.go 1 / p1.go 4 / ruleadmin.go 7 / rulecalls.go 3 / toggle.go 2 / validate.go 5` |
| P2-2 | kore 工作区 42 项未跟踪产物（`dist/kore-0.1.{1..13}.tar.gz` + sidecar、`data/`、多份旧 verify 报告、`.agents/.agents/`） | G-12 风险：任何 `git add .` 都会把它们带走；本轮未新增 | `git status --porcelain` |
| P2-3 | 首屏体积漂移 WARN：`91092 > 基线+5%(87341)` 且 `> 90000` 绝对线（红线 300 KiB 未破） | 存量（app.js +5763 / style.css +894 / shell.js +1253 由更早提交引入）；本轮 waf.js 不在首屏六件套 | 第 10 段 / `make frontend` |
| P2-4 | 门禁存量 WARN：docs-check 11 份文档行数越界；secret-check 5 条 grep 正则片段；case-check 2 个外部 URL owner 大写（1Panel/Microsoft） | 均非本轮引入、均不阻断；建议清理但不必在本轮 | 第 1/12/9 段 |
| P2-5 | B2/B3（supervisor 退避重启未实现；L7/P1 未进四类套件） | 内核级/覆盖增强项，ADR-0070 §3.2/§3.3 已登记 | ADR-0070 |
| P2-6 | `ui-shot` 桌面截图高度 `4127` 与 task-60 报告的 `3928` 不同 | 因 mock 数据形状与页面内容差异，**不是回归**；截图不可当字节级基线，只作双端可见性证据 | 本轮 R6 vs `waf-p1-ui.md` §3 |

## 8. 诚实边界（本报告不覆盖什么）

1. **未重跑真机 nginx 容器 E2E**：本轮只复跑单测/内核写入测试（R1–R3），未起 debian:12 + nginx 容器重跑 `p1Enable` 真机链路；P1 的「真机 200 / 403 / 444 / 四道门负例」结论引用 `waf-l7-p1-e2e.md` §10（`85ba5a9`），本轮**不复核其原始证据、不重新裁决**。
2. **未跑运行态资源门禁**：`make budget-check` / `make idle` / `make mem` 不在本任务清单，未执行；资源结论引用 `resource-r6.md`（隔离实例 18996）。
3. **`ui-shot` 的 WAF 响应是 mock**：真实 Chromium + 真实登录 + 隔离 kored，但 `p1Status` 等为桩数据；截图只证明前端渲染/双端适配，不证明真机 nginx 状态。
4. **未验证 8787 主实例**：全程未登录、未读主 state；`ui-shot` 使用独立 config/state/run/log 与随机端口，结束即停。
5. **未验证 CI 实际执行**：只验证本地门禁；GitHub/Gitea workflow 的实际触发面（waf 仅 tag/手动、跨仓门禁在 CI 中 SKIP）沿用审计报告 B6，本轮未触发。
6. **插件仓测试的 SDK 版本**：`GOWORK=off` 下 `site` 用 pluginapi v0.3.0、`waf` 用 v0.1.5（非 HEAD 的未发版 pluginapi）；因此 R2/R3 验证的是「插件代码 + 已发布 SDK」，与真机 kored 的集成面由 E2E 报告覆盖。
7. **未验证 Tier B**：macOS / Windows（preview）未构建/未跑。
8. **本轮未改任何测试/判据/CI**：仅运行既有门禁与测试；唯一的仓库写入是本文件。

## 9. 提交与声明

- 只提交本文件：核验基线 HEAD `9ef29dd`；主提交 `2ebd7aead6c2c604a376922ee7a17a87a16b37b9`（`[agent:final-gate-r6] docs(verify): Round5-6 终验（task-70，make check 21 段 + 9 门禁 + 跨仓对账）`，1 file / +235）；随后以 `[agent:final-gate-r6] docs(verify): 回填本报告 sha` 追加本次 sha 回填（自身 sha 无法自指）。不 push、不 amend、不 `git add .`。
- 未改动代码 / 测试 / 门禁 / 索引 / 预设 / 插件仓；未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`。
- 本文件不含明文凭据；第 12 段 secret-check 在提交前复跑通过（见 §3 行 2）。

**一句话结论**：门禁与回归这一层 `9ef29dd` 是干净的（21/21 段 + 12 次独立门禁 + 6 组回归全绿）；但它还不是一个可发布版本——内核 0.1.15 / pluginapi / 索引三处都没推出去，且 waf P1 新增的 4 条 A3 文案违规是唯一由本轮引入的新增告警（WARN 级，不阻断）。
