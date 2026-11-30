# Round 12 最终门禁 · 独立验收报告（task-111 / final-gate-r12）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: final-gate-r12（verifier，task-111）· 更新: 2026-12-01 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · 起止 HEAD `6c5ddfb0c3594ddb8260d5b2ab0e81a90c71ef61`（`make check` 前后未变）· 不 push / 不 amend / 不 `git add .`
> 依据: `AGENTS.md`（本仓 AGENTS.md 无 §0 章节，DoD 以用户级 `AGENTS.md` §0 与本卡「只认命令 + 退出码」为准）+ 本轮 4 份报告（`b1-doc-fix.md` / `waf-timeout-real.md` / `log-window.md`（在 `kore-plugin-logs/.agents/verify/`）/ `log-since.md`，只作对照、不替代复跑）
> 执行契约: 独立复跑；不修改 tests / evals / 评分资产（fault 套件只读取并执行）；只提交本文件。

## 0. 总评

**代码与门禁面 PASS（独立复跑）**：`make check` **21/21 段、exit 0**，墙钟 **328s**（`GOCACHE=/tmp/gocache-r12final GOTMPDIR=/tmp/gotmp-r12final`，起止 HEAD 同为 `6c5ddfb`）；全段零 `[FAIL]`，末行 `[OK] 门禁全部通过`。独立门禁 **9 条 + 7 个 `--self-test`（16 次调用）全部 exit 0**。回归复跑：waf 默认 **4 个真实用例全 SKIP** 且 exit 0、`KORE_REAL_FAULT=1` **四类真跑 4 PASS / 0 FAIL**（kill / timeout / disk / cgroup）；logs 定向 **9 用例全 PASS**（默认 168h、env 1h/720h 边界、9 个非法值回落、协议 since 三例、超时文案）；B1 活文档（`AGENTS.md` / `README.md` / `docs/` 排除 `DECISIONS`）「没有真实 SIGKILL」**0 命中**，`RELEASE-NOTES:102` 已是「四类真实 + 四方法合成」口径；`presets-check` **8 pass / 20 warn / 0 fail**、pending **20/20 格式合法**。

**但发布面仍不可签收（P1 未闭环）**：kore `v0.1.15`（含 `v0.1.14`）、waf `v0.9.0`、site `v0.10.2`、dns `v0.5.4`、ssh-guard `v0.6.0` 的 tag 在本地与 origin **均不存在**（origin 最高分别 `v0.1.13` / `v0.6.0` / `v0.9.0` / `v0.5.3` / `v0.5.3`）；kore `v0.1.15` 的 Gitea / GitHub release **均 404**；索引 24 个 `download_url` 实测 **16×200 / 8×404**——除 Round 11 已记录的 4 个外，本轮新增发现 **container@0.6.2 / db-postgres@0.6.1 / runtime-node@0.4.2 / runtime-python@0.5.1** 也 404（对应 tag 本地与 origin 均无）；多仓未推（kore main **184** / develop **3**、waf **20**、索引 **9**、logs **8**、ssh-guard **8**、site **7**、echo **5**、dns **4**、ssl **3**，checked-out 分支合计 **287**）。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：5 个目标 tag 缺失 + 索引 8/24 `download_url` 404 + 287（+kore develop 3）提交未推 + release 404（§5.1） |
| P2 | 4 | 19 条非 waf 合成故障债（+ waf 方法级矩阵仍合成，v1.1）；G14 ssh-guard 真写宿主未执行；SDK `pkg/pluginapi/v0.5.0` 未裁决；logs `v0.5.5` 落后 HEAD 11 提交（since 特性未发布）（§5.2–5.5） |
| P3 | 4 | kore 43 untracked / 索引仓 2 untracked；既有 WARN（docs 行数 11 / case URL owner 2 / 首屏漂移 91092 > 90000 / secret 5 WARN / usability 502 WARN+195 unverified）；b1 报告对 verify 目录 grep 计数为落笔时点值（现 3 文件 5 行，含自身引用）；Round 11 的 64 MiB 运行点残余本轮未复测（不在本卡范围） |

**一句话结论**：代码与门禁面可签收（21 段 + 16 次门禁 + 回归全绿、零 P0）；发布面仍是空白——tag 未打、8 个包资产 404、287 条提交未推，**不能对外宣称 Round 12 已发布**。

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `cd kore && GOCACHE=/tmp/gocache-r12final GOTMPDIR=/tmp/gotmp-r12final make check` |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`；段内 `[FAIL]` 零命中） |
| 耗时 | **328s** 墙钟（`T+0000s` → `T+0328s`；2026-12-01 06:23:18 – 06:28:46 +08） |
| 起始 HEAD | `6c5ddfb0c3594ddb8260d5b2ab0e81a90c71ef61` |
| 结束 HEAD | `6c5ddfb0c3594ddb8260d5b2ab0e81a90c71ef61`（未变） |
| 工具链 | `go version go1.26.8 linux/amd64`；`nproc=24`；61 GiB RAM |
| 工作树前后 | 前/后均 **0 个已跟踪改动、0 个暂存**；`43` 个 untracked（24 `dist/` + 18 `.agents/` + 1 `data/`，非本卡写域，未触碰） |

> **口径说明**：`make check` 在单条 shell 里顺序执行 21 段，**不逐段输出独立退出码**；段级结果由段内 `[FAIL]` 标记与聚合 `fail` 标志承载。本轮全段零 `[FAIL]` 且终态 exit 0，故 21/21 段均通过；下表耗时由日志 `T+NNNs` 相邻 `[RUN ]` 差分（±1s）。

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；144 份文档 / 585 份证据参与链接检查；WARN = 11 份文档行数越界（既有） | 12s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过`；第三方依赖 **2/3**（bbolt、yaml.v3）；同仓 module `pkg/pluginapi` `replace => ./pkg/pluginapi`；`dep-check: 2 pass, 0 fail` | <1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 **211** 个可执行 `.go`） | <1s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | <1s | 通过 |
| **5** | **canonical-check** | **`15 pass, 0 warn, 0 fail`；规则 6 复跑 copy-consistency `23 pass, 0 warn, 0 skip, 0 fail`（exit 0）；安装器 / README / AGENTS / web 视图等扫描完成** | **<1s** | **通过** |
| 6 | log-check（WARN 级） | `8 pass, 0 warn` | <1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留分支 | <1s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT LICENSE / 根文档 / CI / 无占位符） | 2s | 通过 |
| **9** | **case-check** | **`27 pass, 1 warn, 0 fail`；1 WARN = 2 个 GitHub URL 的 owner 段含大写（既有，不阻断）** | **42s** | **通过** |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **91092 B / 307200 B**；无 map/.vite/字体；`[WARN] 首屏体积漂移 91092 > 90000`（既有 WARN，非阻断） | <1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 状态文件 0600 / 账本回滚全过 | 10s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为正则片段 WARN） | <1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`；DIST **239 一致 / 0 缺件 / 27 索引未收录跳过**；无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT`** | **1s** | **通过** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`；8 个预设；depth_level 24 插件不一致 **0**；production 声明 **23 条**；判据② 实跑 **PASS 23 / 0**（24.5s）、判据① 实跑 **PASS 23 / 0**（25.2s）；20 WARN 全为已登记合成债** | **66s** | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过（**16744ms**） | 17s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑全部通过** | 84s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，80s，零 DATA RACE）` | 80s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 10s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1s | 通过 |

**汇总：21/21 段通过，`make check` exit 0；段耗时合计 328s，与墙钟一致；`[FAIL]` 0 行。**

### 2.1 重点段 5 / 9 / 14 / 15 展开

| 重点段 | 独立判读 |
| --- | --- |
| **5 canonical-check** | `15 pass, 0 warn, 0 fail`；规则 6（README / 商店首屏 / 安装器三处文案）复跑 `copy-consistency-check`：`23 pass, 0 warn, 0 skip, 0 fail`、exit 0；扫描对象含 `README.md`(253) / `AGENTS.md`(161) / `docs/RESOURCE-MODEL.md`(377) / `web/store.js`(1314) / `web/plugins-view.js`(1341) / `web/settings.js`(1416) / `kore-plugins/market/index.html`(109) / 安装器 5 文件。 |
| **9 case-check** | `27 pass, 1 warn, 0 fail`；WARN 为 2 个 GitHub URL 的 owner 段含大写（clone 命令误导级，既有）；旧仓库名检查 PASS（10 行历史指称已豁免）；插件 `info.json.id` 合法、目录名一致。 |
| **14 store-check** | `24 pass, 0 fail, 0 warn`；DIST 按 dist 文件计 **239 一致 / 0 缺件跳过 / 27 索引未收录跳过**；无 `DIST_SHA_DIFF`（本地 dist sha ↔ 索引账本）、无 `DOC_VERSION_DRIFT`（README / CONTRIBUTING 全文版本引用）。**注意：本段不检查 release 资产是否存在**（见 §5.1 的 8×404）。 |
| **15 presets-check** | `8 pass, 20 warn, 0 fail`；8 个预设的 id / 区间全部可解析，常驻 RSS / 包体积达标；`depth_level` 24 插件不一致 **0**；23 条 production 四类硬检查 + 合成登记 + 实跑全过（23/23 PASS）；20 条 WARN 全部是「已登记合成债（期限 v1.1）」，不是放行。 |

---

## 3. 独立门禁 9 条（16 次调用，逐条退出码）

全部在 `kore/` 下执行；全部 **exit 0**。Go 类命令复用 `GOCACHE=/tmp/gocache-r12final GOTMPDIR=/tmp/gotmp-r12final`。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `5 pass, 0 fail`（文件名含 `kore-plugin` 不误判等） |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配 / 5 WARN`（正则片段，非凭据） |
| 2s | secret-check 自测 | `bash scripts/secret-check.sh --self-test` | **0** | `6 pass, 0 fail` |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| 4s | copy-consistency 自测 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0；漂移 / 真源缺失非 0；目标缺失 SKIP；历史文档排除仍 0 |
| 5 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 239 一致 |
| 5s | store-check 自测 | `bash scripts/store-check.sh --self-test` | **0** | `6 pass, 0 fail`（DOC_VERSION_DRIFT 正反例） |
| 6 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 6s | oss-check 自测 | `bash scripts/oss-check.sh --self-test` | **0** | `1 pass, 0 fail`（10 类缓存/临时目录不触发） |
| 7 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（既有 WARN） |
| 7s | case-check 自测 | `bash scripts/case-check.sh --self-test` | **0** | `7 pass, 0 fail`（5 个缓存目录 prune 生效） |
| 8 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 20 warn, 0 fail`；判据②/① 各 PASS 23 |
| 8s | presets-check 自测 | `bash scripts/presets-check.sh --self-test` | **0** | `0 fail`（非法区间写法按预期拒绝） |
| 9 | market-check | `make --no-print-directory market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |

> 16 次调用全部 rc=0；`presets-check` 主跑约 50–66s（23 仓两轮实跑），其余 <1s–42s。

---

## 4. 回归复跑

### 4.1 waf：默认 skip 与 `KORE_REAL_FAULT=1` 四类真跑

cwd=`kore-plugin-waf`；`GOWORK=off GOCACHE=/tmp/gocache-r12final GOTMPDIR=/tmp/gotmp-r12final`。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（门控关闭） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | 4 个真实用例全部 `--- SKIP`：`TestRealCgroupOOMRollback` / `TestRealENOSPCWriteRollback` / `TestRealKill9NginxTestRollback` / `TestRealTimeoutRunnerCleanup`；`ok … 0.006s`；**skip 不冒充通过** |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v -run 'TestReal' ./tests/fault/...` | **0** | **4 PASS / 0 FAIL**，`ok … 0.177s` |

真跑证据（每类一行原文）：

- `TestRealKill9NginxTestRollback`：`真实 SIGKILL 证据：真实子进程 pid=2465267 终止信号=killed；nginx -t 调用 2 次`；
- `TestRealTimeoutRunnerCleanup`：`真实超时证据：pid=2465269 存活 100.881377ms 后收到 killed（context.DeadlineExceeded）；kill(pid,0)=ESRCH；nginx -t 调用 2 次`；
- `TestRealENOSPCWriteRollback`：`真实 ENOSPC 证据：写 /dev/full 返回 write /dev/full: no space left on device（errors.Is(err, ENOSPC)=true）`；
- `TestRealCgroupOOMRollback`：`真实 cgroup OOM 证据：终止信号=killed memory.max=33554432 memory.swap.max=0`（`systemd-run --user --scope --collect -p MemoryMax=32M ...`）。

清理核对：运行后无 `waf-real-oom-*` scope 残留、无 `sleep 5` / `nginx -t` 桩进程残留（`pgrep` 仅命中本次检查命令自身）。

> 口径：四类均真实；`tests/fault/helper_test.go:39` 的四方法级 `NewFaultError` 矩阵仍为合成，见 §5.2。

### 4.2 logs：默认 168h / env 边界 / 非法回落 / 协议 since 三例 / 超时文案

cwd=`kore-plugin-logs`；命令：

```text
GOWORK=off GOCACHE=/tmp/gocache-r12final GOTMPDIR=/tmp/gotmp-r12final \
go test -count=1 -v -run 'TestResolveSearchWindowDefault|TestResolveSearchWindowEnv|TestResolveSearchWindowInvalidFallsBack|TestJournalSearchTimeoutMessage|TestSearchJournalSinceWins|TestSearchJournalDefaultWindowFromProtocol|TestSearchSinceInvalidProtocol|TestLogsSearchSincePassThrough|TestLogsInvalidParams' ./ ./internal/logic
```

**退出码 0**；9 个用例全 PASS（`ok … 0.007s` × 2 包）：

| 用例 | 锁定的行为（源码断言） |
| --- | --- |
| `TestResolveSearchWindowDefault` | 未配置 → `168h` / `source=default` / `since=now-168h` / `journalctl --since=…` 真的落参 / 无 WARN |
| `TestResolveSearchWindowEnv` | `1h` / `24h` / `168h` / `720h` / `" 24h "` 合法，width/source/since 正确 |
| `TestResolveSearchWindowInvalidFallsBack` | `abc` / `30m` / `59m59s` / `721h` / `0s` / `-1h` / `168` / `7d` / `1H` 全部回落 168h，WARN 恰好 1 次 |
| `TestSearchJournalSinceWins` | 协议显式 `since` 压过合法 `KORE_LOG_SEARCH_WINDOW=24h`：`window_source=since`、响应 `since` 等于入参、journalctl 参数含 `--since=<显式值>` |
| `TestSearchJournalDefaultWindowFromProtocol` | 不传 `since`：`window=168h0m0s`、`window_source=default`、下界 ≈ now-168h（2 分钟容差）、journalctl 带 `--since` |
| `TestSearchSinceInvalidProtocol` | 非法 `since:"yesterday"` → `E_INVALID` + `since 必须是 RFC3339`，且 journalctl 未被启动（无参数记录文件） |
| `TestLogsSearchSincePassThrough` / `TestLogsInvalidParams` | 协议解析层 `since` 原样透传；非法入参 `E_INVALID` |
| `TestJournalSearchTimeoutMessage` | 默认 / env / 显式 since 三种来源的超时文案断言全 PASS（含「默认 168h0m0s（7 天）」「已扫描 4096 字节」「建议把 KORE_LOG_SEARCH_WINDOW 调小」「更精确的关键词」等片段） |

超时文案源码（`internal/logic/journal.go:196-204`，测试断言而非运行期打印）：

```text
journalctl 查询超时（窗口 <来源描述>，已扫描 <N> 字节）：<收窄建议>，或改用更精确的关键词
```

> 说明：超时文案用例只断言字符串、**不真等 15s**；运行期不单独 dump，原文取自源码，测试 PASS 证明断言片段齐全。

### 4.3 B1 文档表述与 grep

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 活文档（`AGENTS.md` / `README.md` / `docs/` 排除 `docs/DECISIONS`） | `grep -rn "没有真实 SIGKILL" --include='*.md' AGENTS.md README.md docs/ \| grep -v 'docs/DECISIONS'` | **0 命中**（rc=1） |
| 全 `docs/` | 同上，不排除 DECISIONS | **1 命中**：`docs/DECISIONS/0070-waf-product-grade-18-2.md:51`（§0–§9 历史正文，按 append-only 契约未改写；结论已由 §11 覆盖） |
| `.agents/verify/` | `grep -rn "没有真实 SIGKILL" --include='*.md' .agents/verify/` | **3 文件 / 5 行**：`b1-doc-fix.md:19,59`（报告自身引用）+ `round11-final-gate.md:18,279` + `waf-grading-audit.md:14`（冻结证据，允许） |
| RELEASE-NOTES 口径 | `docs/RELEASE-NOTES-0.1.15.md:102` | 「故障注入部分真实」：kill -9 / 超时 / ENOSPC / cgroup **四类真实**（`d06998b` + `0032c41`，`KORE_REAL_FAULT=1`、默认 skip）；**四方法矩阵仍为合成**（v1.1 登记） |
| ADR append-only | `docs/DECISIONS/0070-waf-product-grade-18-2.md:224`（§11）、`docs/DECISIONS/0064-product-grading-17-3.md:230`（§11） | 均已追加「四类真实 + 仅四方法合成」注记；§10 的「三类」保留为历史时点 |
| B1 报告两项门禁 | `bash scripts/docs-check.sh` / `bash scripts/copy-consistency-check.sh` | 均 **exit 0**（本报告 §3） |

> 精度更正（非缺陷）：`b1-doc-fix.md` §5 写「`.agents/verify/` 2 命中」为落笔时点口径；报告自身正文含该字符串后，实测为 **3 文件 / 5 行**（自指 2 行）。若按下限口径，排除 `b1-doc-fix.md` 后仍是 2 文件。

### 4.4 presets 8/20/0 与 pending 格式

| 检查 | 结果 |
| --- | --- |
| `bash scripts/presets-check.sh` | **exit 0**；`8 pass, 20 warn, 0 fail`；`[FAIL]` 0 行 |
| 判据② 实跑 | 23 仓 `go test ./tests/fault/...` **PASS 23 / 不通过 0**（24.5s） |
| 判据① 实跑 | 23 仓 `go test ./tests/boundary/...` **PASS 23 / 不通过 0**（25.2s） |
| depth_level | 24 个已收录插件 · 不一致 **0**（已知待裁决 0 / 新增 0） |
| pending 条目数 | **20**（`scripts/fault-synthetic-pending.txt`，非注释行） |
| 字段格式 | **20/20 合法**：`id\|登记日期\|期限\|理由` 四段；id 唯一且匹配 `^[a-z][a-z0-9-]*$`；日期均 `2026-12-01`；期限均 `v1.1`；理由非空；无重复 id |
| 登记 ↔ 实际 | 20 条 id 均在索引 `depth_level=production`；未登记合成 0；陈旧 0 |
| 覆盖关系 | production 23 条 = pending 20 + `echo` / `site` / `dns`（无合成命中，不进清单） |

---

## 5. 跨仓对账

### 5.1 本轮提交（kore 自 `9001a86`（Round 11 报告）起算；插件仓自 Round 11 报告 HEAD 起算）

| 仓 | 分支 / HEAD | 本轮提交数 | 提交清单 |
| --- | --- | ---: | --- |
| `kore` | `main` / `6c5ddfb` | **7** | `52298a6` B1 三类真实 + timeout/四方法合成；`cf90e6d` task-107 报告；`ad095f2` waf 真实超时 + pending 四类；`57d5e42` B1 四类真实 + 四方法合成；`f8b9b9b` task-107 报告更新四类；`810702b` 报告 sha 补记；`6c5ddfb` logs.search since 验收证据 |
| `kore-plugin-waf` | `develop` / `0032c41` | **1** | `0032c41` 新增真实 context 超时用例（真子进程 sleep 5，task-109） |
| `kore-plugin-logs` | `develop` / `5e47348` | **3** | `2cb3f1f` journal 搜索默认 168h 窗口；`c8bd576` log-window 验收证据；`5e47348` logs.search since 入参 |
| `kore-plugin-ssl` | `develop` / `52f5280` | **0** | 最后提交 05:38（Round 11 起点前） |
| `kore-plugin-site` | `develop` / `f324352` | **0** | 最后提交 02:26 |
| `kore-plugin-dns` | `develop` / `1a0aa7b` | **0** | 最后提交 05:12 |
| `kore-plugin-echo` | `main` / `cf5a2ca` | **0** | 最后提交 05:12 |
| `kore-plugin-ssh-guard` | `develop` / `1555bd8` | **0** | 最后提交 04:41 |
| `kore-plugins` | `main` / `eae9c9f` | **0** | 最后提交 02:42（收录 waf 0.9.0 + site 0.10.2 并重签） |
| 其余 17 个插件仓 | 各自分支 | **0** | 最后提交均 2026-11-30 19:19–19:36（`app-deploy` / `backup` / `container` / `cron` / `db-mysql` / `db-postgres` / `discover` / `file` / `firewall` / `integrity` / `monitor` / `process` / `redis` / `runtime-node` / `runtime-php` / `runtime-python` / `terminal`）；工作树全部干净 |

### 5.2 工作树与未推送（`origin/<branch>` 跟踪引用口径）

| 仓 | HEAD | 未推送 | 工作树 |
| --- | --- | ---: | --- |
| `kore` | `6c5ddfb`（main） | **184**（develop **3**） | 0 tracked / **43 untracked** |
| `kore-plugins` | `eae9c9f`（main） | **9** | 0 tracked / 2 untracked（`dist/`、`.tmp-validate-out.txt`） |
| `kore-plugin-waf` | `0032c41`（develop） | **20** | 干净 |
| `kore-plugin-logs` | `5e47348`（develop） | **8** | 干净 |
| `kore-plugin-ssh-guard` | `1555bd8`（develop） | **8** | 干净 |
| `kore-plugin-site` | `f324352`（develop） | **7** | 干净 |
| `kore-plugin-echo` | `cf5a2ca`（main） | **5** | 干净 |
| `kore-plugin-dns` | `1a0aa7b`（develop） | **4** | 干净 |
| `kore-plugin-ssl` | `52f5280`（develop） | **3** | 干净 |
| 其余 17 个插件仓 | 见 §5.1 | 1–4 不等 | 全部干净 |

> checked-out 分支合计 **287** 条未推（另 kore develop 3 条）；kore `main` 184 条 vs Round 11 报告时点（`c589e4d`）176 条，其后共 8 条提交（`9001a86` Round 11 报告提交 + 本轮 7 条）。

### 5.3 tag / release / download_url 现状

| 目标版本 | 本地最高 tag | origin 最高 tag | 目标 tag | release 页面 | 索引 `download_url` |
| --- | --- | --- | --- | --- | --- |
| kore `v0.1.15`（`v0.1.14`） | `v0.1.13` | `v0.1.13` | **缺失** | Gitea / GitHub **404** | — |
| waf `v0.9.0` | `v0.6.0` | `v0.6.0` | **缺失** | GitHub release **404** | **404** |
| site `v0.10.2` | `v0.9.0` | `v0.9.0` | **缺失** | 未单独探测（download 404） | **404** |
| dns `v0.5.4` | `v0.5.3` | `v0.5.3` | **缺失** | 未单独探测 | **404** |
| ssh-guard `v0.6.0` | `v0.5.3` | `v0.5.3` | **缺失** | 未单独探测 | **404** |
| logs `v0.5.5` | `v0.5.5` | `v0.5.5` | 已存在 | download **200** | **200**（tag 落后 HEAD **11** 提交） |
| ssl `v0.8.1` / echo `v0.1.7` | 同 origin | 同左 | 已存在 | download **200** | **200** |

**索引 24 个 `download_url` 全量实测（两次探测一致）：16×200 / 8×404**。404 清单：

```text
container@0.6.2   db-postgres@0.6.1   dns@0.5.4        runtime-node@0.4.2
runtime-python@0.5.1   site@0.10.2    ssh-guard@0.6.0  waf@0.9.0
```

其中 `container@0.6.2` / `db-postgres@0.6.1` / `runtime-node@0.4.2` / `runtime-python@0.5.1` 四个包**本地与 origin 均无对应 tag**——Round 11 只探测了 waf / site / dns / ssh-guard 四项，本轮新增发现。影响：商店安装 / 更新这 8 个包会直接指向不存在的资产；`store-check` / `presets-check` 只能看到索引内 sha 与版本可解析，**看不到资产未发布**。

### 5.4 索引 ↔ release 错位

`kore-plugins/index/plugins.json` 收录 24 个插件（含 site 0.10.2 / waf 0.9.0 / dns 0.5.4 / ssh-guard 0.6.0 / container 0.6.2 / db-postgres 0.6.1 / runtime-node 0.4.2 / runtime-python 0.5.1 的 sha256 与 `download_url`），但上述 8 个 `download_url` 实测 404；索引本身通过 `market-check`（逐字节一致）与 `presets-check`（版本可解析），**门禁不覆盖资产存在性**，只能由发布链核对暴露。

---

## 6. 未闭环项（逐项对账）

### 6.1 P1 · 发布链未闭环（与 Round 11 同一项，未推进且证据面扩大）

- 5 个目标 tag 缺失：kore `v0.1.15`（`v0.1.14` 亦无）、waf `v0.9.0`、site `v0.10.2`、dns `v0.5.4`、ssh-guard `v0.6.0`；origin 最高分别 `v0.1.13` / `v0.6.0` / `v0.9.0` / `v0.5.3` / `v0.5.3`。
- release 404：kore `v0.1.15`（Gitea + GitHub）、waf `v0.9.0`（GitHub release 页面）；8 个 `download_url` 404 见 §5.3。
- 未推：kore main **184**（develop 3）、索引 **9**、waf **20**、logs **8**、ssh-guard **8**、site **7**、echo **5**、dns **4**、ssl **3**，其余 17 仓 1–4；checked-out 分支合计 **287**。
- 本轮**未**做任何 tag / push / release（不在 verifier 授权内），只取证。

### 6.2 P2 · 19 条非 waf 合成故障债 + waf 方法级残余（v1.1 期限）

- `scripts/fault-synthetic-pending.txt` **20 条**：19 条非 waf + waf 1 条；期限统一 `v1.1`，格式 20/20 合法，无未登记、无陈旧。
- 19 条非 waf 中：17 条为方法级 `NewFaultError` / `InjectFault` 全合成；`db-postgres`（kill/timeout 真实、disk/cgroup 合成）与 `ssh-guard`（kill/timeout 真实、disk/cgroup 合成）为部分真实。
- waf：**四类真实**（kill / timeout / disk / cgroup，`0032c41` + `d06998b`）但 `tests/fault/helper_test.go:39` 的四方法级 `NewFaultError` 矩阵仍为合成，pending 保留 waf 行；ADR-0072 §7 #1 的「逐仓移出合成清单」未满足，不得对外称「四类全部字面通过」。

### 6.3 P2 · G14 真写宿主未执行

- `docs/PARITY-GAP.md:88` G14：ssh-guard `apply-hardening` / `rollback-hardening` 只有隔离容器验收（C12），真写宿主 `/etc/ssh` + reload **未执行**，等用户授权；不影响插件功能判定，但真机结论缺最后一跳。

### 6.4 P2 · SDK `pkg/pluginapi/v0.5.0` 未裁决

- 本地 / origin tag 最高均为 `pkg/pluginapi/v0.4.0`；自 v0.4.0 起导出面已有新增（`E_LIMIT`、WAF P1 三策略三校验器 + `ValidateNginxVHostV2Fragment`、`nginx.waf.v1` 类目、`MaxRootActions=20`）。
- `docs/RELEASE-NOTES-0.1.15.md:98` 明写「应由发版人裁决是否补 `pkg/pluginapi/v0.5.0`，并完成干净目录消费验证；本轮不代打」——仍**未裁决**。

### 6.5 P2 · logs `v0.5.5` 落后 HEAD 11 提交（since 特性未发布）

- logs 的 `v0.5.5` tag 与 release 均存在（download 200），但 `git describe` 显示 tag 落后 HEAD **11** 个提交；`5e47348`（since 入参）与 `2cb3f1f`（默认 168h 窗口）均不在该 release 资产内。索引 `logs@0.5.5` 因此会安装到旧行为包；需要下一版 bump / tag / release 才能发布本轮能力。

---

## 7. P0 / P1 / P2 / P3 汇总

| 级别 | 条目 | 证据 | 建议 |
| --- | --- | --- | --- |
| **P0** | 无 | 21 段 + 16 次门禁 + 回归全绿；无越权 / 无数据损坏 / 无红线命中 | — |
| **P1** | 发布链未闭环 | §5.3 / §5.4 / §6.1（5 tag 缺失、8 download_url 404、287+3 未推、release 404） | 按 `RELEASE-NOTES-0.1.15` §4 顺序执行：内核 tag → site 0.10.2 → waf 0.9.0 → 索引收口 → 三端 release；8 个 404 包按 tag → dist → release → 索引顺序补齐；由发版人执行，verifier 只复验资产与 sha |
| **P2** | 19 条合成故障债 + waf 方法级残余 | §4.1 / §4.4 / §6.2 | v1.1 前逐仓补真实注入并删行；对外文案保持「四类真实 + 四方法合成」 |
| **P2** | G14 真写宿主未执行 | `docs/PARITY-GAP.md:88`；§6.3 | 等用户授权后跑一次真机 `/etc/ssh` + reload，再议 ssh-guard 产品分级 |
| **P2** | SDK `v0.5.0` 未裁决 | `pkg/pluginapi` tag 列表；§6.4 | 发版人裁决并做干净目录 `go get` 消费验证 |
| **P2** | logs `v0.5.5` 落后 HEAD 11 提交 | `git describe` / §6.5 | 下一版 bump 后 tag + release，使 since / 窗口特性可被商店安装 |
| **P3** | 工作区 / 清单卫生 | §5.2；既有 WARN（docs 11 / case 2 / 首屏漂移 / secret 5 / usability 502+195） | 下轮收口清理；不阻断 |
| **P3** | b1 报告 grep 计数自指 | §4.3 | 报告自身引用该字符串后由 2 文件变 3 文件，属自指；无需改判据 |

---

## 8. 诚实边界

1. **段级退出码不可得**：`make check` 是单进程聚合，没有逐段独立退出码；本报告以每段 `[FAIL]` 零命中 + 聚合 exit 0 判定 21/21。段耗时由 `T+NNNs` 差分，±1s。
2. **make check 使用指定缓存**：`GOCACHE=/tmp/gocache-r12final`、`GOTMPDIR=/tmp/gotmp-r12final` 为本轮实际生效值；起止 HEAD 均为 `6c5ddfb`，运行期间无其他人提交。
3. **waf 真跑依赖宿主**：需要 user systemd（`systemd-run --user --scope`）、cgroup v2 memory 控制器、`/dev/full`、`sleep`；本机四类均真实执行 PASS，运行后 scope / 进程已清理；换环境不具备时用例显式 Skip（打印原因），不会伪装通过。
4. **logs 超时文案是断言不是 dump**：`TestJournalSearchTimeoutMessage` 只校验字符串片段、不真等 15s；报告引用的文案原文来自源码，运行期未单独打印。
5. **B1 grep 为运行时点值**：`.agents/verify/` 的命中含 `b1-doc-fix.md` 自身引用的 2 行，因此为 3 文件 5 行；报告中的「2 文件」是排除自身后的口径。
6. **release / download 探测只验 HTTP 状态**：只探了 URL 状态码（重复两次），未核对资产内容、sha 与可下载性——404 的资产本就不存在；logs 200 的资产未解包核对。
7. **跨仓只读**：本轮未对任何插件仓做写操作；fault 套件只执行不改动；pending 清单只校验不增删；未 push / tag / release。
8. **未触碰运行态**：未重启 8787 主实例、未改 `.kore-local*` 运行态配置；所有 gate 与测试均按仓库脚本原样执行。
9. **本轮未复测项**：Round 11 的 64 MiB invoke E2E、invoke 预算 11 用例、httpapi `-race` 单项未在本卡范围复跑（`make check` 第 19 段已覆盖全仓 `-race`，但不含 64 MiB cgroup E2E）；不引用为本轮已验。
10. **报告只提交本文件**：精确路径 + `[agent:final-gate-r12]` 前缀，未 push、未 amend、未 `git add .`；工作区其余 43 项未跟踪文件保持原状。
