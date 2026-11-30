# Round 7 最终门禁 · 独立验收报告（task-82 / final-gate-r7）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: final-gate-r7（verifier，task-82）· 更新: 2026-12-01 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · 起止 HEAD `a9c0df6`（全程未变）· 不 push / 不 amend / 不 `git add .`
> 依据：`AGENTS.md` §0/G-07/G-12/G-29、`.agents/QUALITY-GATES.md`、本轮 8 份 `.agents/verify/*.md` 报告（只作对照，不替代复跑）。
> 执行契约：只认命令 + 退出码；失败区分真/环境；只提交本文件。

## 0. 总评

**PASS（独立复跑）**：`make check` 21/21 段无 `[FAIL]`、汇总 **exit 0**（冷缓存 **299s**）；13 条独立门禁调用全部 **exit 0**；回归抽查（supervisor -race / 审计四类事件 / site TLS 端口 / waf P1 rules / 前端 / 索引三处一致）全绿；跨仓账目无脏改动。

**但发布链未闭环**：`waf v0.9.0`、`site v0.10.2` 的 tag 均未创建，`kore` / `kore-plugins` / `waf` / `site` 均有本地提交未推送；索引 `download_url` 指向尚不存在的 release 资产。**本轮结论只覆盖“代码与门禁”，不构成发版放行。**

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：tag 缺失 + 四仓未 push（§6.1） |
| P2 | 3 | B1 真实故障注入未自动化；B3 L7 未进 `tests/fault`；`crashes` 未进 HTTP 面板（§6.2–§6.4） |
| 记录 | 与门禁无关的既存 WARN / 1 字节口径 / 文档漂移（§6.5） |

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `GOCACHE=/tmp/gocache-r7final GOTMPDIR=/tmp/gotmp-r7final make check`（cwd=`kore`） |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`；全日志 `grep '\[FAIL\]'` 零命中） |
| 耗时 | **299s** 墙钟（02:54:11 → 02:59:10 +08:00）；冷缓存（`/tmp/gocache-r7final` 为空） |
| 起始 HEAD | `a9c0df63d0521257fab6f3e23bc5240ebd4ce28d` |
| 结束 HEAD | `a9c0df63d0521257fab6f3e23bc5240ebd4ce28d`（未变） |
| 工具链 | `go version go1.26.8 linux/amd64`；`gcc` 存在（`CGO_ENABLED=1` 的 -race 段可用） |
| 工作树前后 | 前/后均 `42 ??`、`0` 个已跟踪文件改动、`0` 个暂存；HEAD 不变 |
| 说明 | AGENTS.md 记录的 163s 为热缓存口径；本次为冷缓存首跑，299s 属环境差异，不是回归。日志内自报耗时：第 17 段 17242ms、第 19 段 77s、第 21 段 2s。 |

> 运行产生的临时目录（`.zero-intrusion-tmp.*`）已由脚本自行清理，验收后 `ls` 无残留；未改 `.kore-local*` / `bin/kored` / 主实例 8787。

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 结果 |
| ---: | --- | --- | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；1677 条相对链接可达；11 份文档行数越界（既有 WARN） | 通过 |
| 2 | 依赖白名单 + 兼容基线 | 兼容基线通过；第三方依赖 **2/3**（bbolt、yaml.v3）；同仓 `pkg/pluginapi` `replace => ./pkg/pluginapi` 不计配额 | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 210 个可执行 `.go`）；无业务域词/动作词命中 | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码/import/索引/submodule） | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check` 23 pass | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树，无 `wt-*`/`tmp-*` 残留分支 | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT 头、占位符、CI 齐备） | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`（2 个文档 URL owner 大写，既有 WARN） | 通过 |
| 10 | frontend 首屏 | 66 文件；首屏 gzip **91092 B / 307200 B**；i18n 增量 2941 B ≤ 3072 B | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根内构建/运行/健康检查全过 | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（WARN 均为 grep 正则片段，非凭据） | 通过 |
| 13 | 插件仓开源资产 | 25 仓（24 插件 + kore-plugins）`PASS` → `25 pass / 0 warn / 0 fail` | 通过 |
| 14 | store-check（G-17，WARN 级） | `24 pass, 0 fail, 0 warn`；`DIST 239 一致 / 0 缺件 / 27 索引未收录跳过`；无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT` | 通过 |
| 15 | presets-check（G-18/G-20，阻断） | `8 pass, 0 warn, 0 fail`；23 个 production 判据①②（含 `tests/boundary` 真跑）全满足 | 通过 |
| 16 | 公钥单一真源 + market | 两端公钥逐字一致 `3e461a07…`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过，`exit 0，耗时 17242ms` | 通过 |
| 18 | race 门禁（boundary 面） | kore 本仓无 `tests/boundary` → `[SKIP]`；跨仓接线完整，**24 仓 `-race` 真跑全绿** | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，77s，零 DATA RACE）` | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（存量豁免清单，WARN 级不阻断） | 通过 |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 通过 |

**汇总：21/21 段无阻断失败，`make check` exit 0。**

## 3. 独立门禁（逐条退出码）

全部在 `kore/` 下执行，`GOCACHE=/tmp/gocache-r7final GOTMPDIR=/tmp/gotmp-r7final`。

| # | 命令 | 退出码 | 关键输出 |
| ---: | --- | ---: | --- |
| 1 | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` → 门禁通过（1 WARN 不阻断） |
| 2 | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配`，5 WARN 为 grep 正则片段 |
| 3 | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| 5 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0、漂移/真源缺失非 0、历史文档排除 exit 0；`self-test 全部通过` |
| 6 | `bash scripts/presets-check.sh` | **0** | `8 pass, 0 warn, 0 fail`（最高常驻 1 个 = 8 MiB；最高包体积 security 12.85 MiB） |
| 7 | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 239 一致 |
| 8 | `bash scripts/store-check.sh --self-test` | **0** | `6 pass, 0 fail`（DOC_VERSION_DRIFT 正反例） |
| 9 | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 10 | `bash scripts/oss-check.sh --self-test` | **0** | 10 类缓存/临时目录不触发，只命中根 `bad.go`；`1 pass, 0 fail` |
| 11 | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（1 WARN 不阻断） |
| 12 | `bash scripts/case-check.sh --self-test` | **0** | `7 pass, 0 fail`（5 个缓存目录 prune 生效） |
| 13 | `make --no-print-directory market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |

## 4. 回归抽查（命令 + 退出码 + 证据）

| 项 | 命令（cwd） | 退出码 | 结果 |
| --- | --- | ---: | --- |
| supervisor 全包 `-race` | `GOWORK=off CGO_ENABLED=1 go test -count=1 -race ./internal/core/supervisor/...`（kore） | **0** | `ok … 10.369s`，零 `DATA RACE` |
| backoff 6 用例定向 `-race` | `go test -count=1 -race -run '^(TestCrashBackoff…\|TestActiveStop…\|TestOneshot…\|TestLazy…)$' -v ./internal/core/supervisor/` | **0** | 6/6 PASS（1.594s）：成功清零、1s/2s/4s 耗尽、Stop 取消、oneshot 不重试、lazy 同策略/耗尽 |
| 审计四类事件 detail | `go test -count=1 -run '^TestAuditLifecycleEvents$' -v ./internal/core/supervisor/` | **0** | PASS（0.02s）：恰 4 条事件；crash `pid/attempts=1/next_delay=1s/crashes=1`；retry `from=failed/restarts=0/crashes=1`；enable/disable `state=ready`；未耗尽恢复不重复 admin enable（断言见 `audit_test.go:56`） |
| site l2_tlsport 定向 | `GOWORK=off go test -count=1 -run '^(TestBindSSL.*\|TestForceHTTPS…\|TestTLSPort…\|TestV2Upgrade…\|TestCustomTLSPort…\|TestPrivilegedTLSPort…)$' -v .`（site） | **0** | 11/11 PASS（0.189s）：既有 bindSSL 回滚/幂等/非法参数 3 例 + 默认 443 / 自定义 8443 / 省略保持 / 301 带端口 / 三类重渲染保持 8443 / v1→v2 保持 / v2 策略 / 特权端口文案 |
| waf `p1Status.rules` 定向 | `GOWORK=off go test -count=1 -run '^(TestP1StatusRules.*\|TestParseP1Rules.*)$' -v ./internal/wafop/`（waf） | **0** | 7/7 PASS（0.005s）：round-trip、单规则集、9 类解析错误、启用后回读、缺件/半份、解析失败只降级、无 root 通道仍回读 |
| waf `internal/wafop` 全包 | `GOWORK=off go test -count=1 ./internal/wafop/` | **0** | `ok … 0.015s` |
| 前端语法与产物 | `node --check web/waf.js`；`make --no-print-directory frontend`（kore） | **0 / 0** | `node --check` 无输出；首屏 gzip **91092 B ≤ 307200 B**，i18n 2941 B ≤ 3072 B，66 文件 |
| 补充静态检查 | `make --no-print-directory vet`（kore） | **0** | `[OK] go vet 通过`（非 make check 段，补位） |
| 索引 ↔ dist ↔ lock | `python3` 自算 sha256/size + 读 `index/plugins.json` 与 `versions.lock.json`（kore-pl 根） | **0** | 见下表 |

**索引一致性明细（三处逐字一致）：**

| 插件 | 索引条目 | 本地 dist | `versions.lock.json` | 判定 |
| --- | --- | --- | --- | --- |
| waf | `0.9.0` / sha `5dc7bca4…784fc8` / size `3012615` | 同 sha / 同 size | `{"version":"0.9.0","sha256":"5dc7bca4…784fc8"}` | 一致 |
| site | `0.10.2` / sha `5a8e3aa9…f5a8d4` / size `2973597` | 同 sha / 同 size | `{"version":"0.10.2","sha256":"5a8e3aa9…f5a8d4"}` | 一致 |

> `site` 包内 `info.json.size_bytes=2973598` 为自指估算值（实测包体 2973597），索引按 `validate-index.sh` 的「release 资产实测 size」口径取 2973597；`p1-status-index.md` §1.1 已披露，非本轮新增偏差。

## 5. 跨仓对账

### 5.1 kore

- `HEAD=a9c0df6`，分支 `main`，`origin/main` 之上 **132** 个提交；工作树 `42` 个 untracked、**0** 个已跟踪改动、**0** 个暂存。
- `b8608c1..HEAD` 计数：**14**（`git rev-list --count b8608c1..HEAD`）。

| # | commit | 时间 | 主题 |
| ---: | --- | --- | --- |
| 1 | `a9c0df6` | 12-01 02:51 | `[agent:b2-audit-p2] docs(verify): 修正 task-81 写域核对命令范围` |
| 2 | `aa08455` | 12-01 02:50 | `[agent:b2-audit-p2] docs(verify): task-81 B2 审计 P2 修复与自验报告（28d6ea5）` |
| 3 | `968f0ef` | 12-01 02:48 | `[agent:b2-audit-p2] test(core/supervisor): 补 disable 事件 detail 断言（task-81）` |
| 4 | `28d6ea5` | 12-01 02:48 | `[agent:b2-audit-p2] fix(core/supervisor): 审计重试 detail 与 restarts/crashes 口径（task-81）` |
| 5 | `b2253c8` | 12-01 02:43 | `[agent:p1-status-index] docs(status-index): 收录 waf 0.9.0 / site 0.10.2 并回写活文档版本（task-80）` |
| 6 | `8686ed2` | 12-01 02:36 | `[agent:kill9-e2e] docs(verify): task-78 kill -9 退避重试真机 E2E 验收` |
| 7 | `f500c6b` | 12-01 02:30 | `[agent:b2-doc-sync] docs(verify): task-79 B2 文档同步验收报告` |
| 8 | `5ae224f` | 12-01 02:27 | `[agent:b2-doc-sync] docs(core): 重启退避口径对齐 ADR-0071 并补 plugin.retry_exhausted（task-79）` |
| 9 | `163d775` | 12-01 02:24 | `[agent:site-tlsport] docs(verify): task-77 site TLS 端口配置与重渲染保持（0.10.2）` |
| 10 | `b9b2a4d` | 12-01 02:18 | `[agent:supervisor-backoff] docs(core/supervisor): 修正 ADR-0071 章节引用（§1.4/§1.5）` |
| 11 | `cb6a0ae` | 12-01 02:17 | `[agent:supervisor-backoff] docs(verify): task-74 退避重试验收报告（dc793f5）` |
| 12 | `dc793f5` | 12-01 02:16 | `[agent:supervisor-backoff] feat(core/supervisor): 崩溃自动退避重试 3 次 1s/2s/4s（ADR-0071）` |
| 13 | `e32d5d3` | 12-01 02:12 | `[agent:p1-status-rules] feat(web): WAF P1 状态按 rules 回填表单 + rules_error 提示（task-76）` |
| 14 | `b1bbb4e` | 12-01 02:10 | `[agent:waf-tls-e2e] docs(verify): task-75 WAF P1 TLS 多 IP 真机 E2E` |

### 5.2 kore-plugins

- `HEAD=eae9c9f`（`[agent:p1-status-index] chore(index): 收录 waf 0.9.0 + site 0.10.2 并重签（task-80）`），分支 `main`，`origin/main` 之上 **9** 个提交。
- `git status`：仅 2 个 untracked（`.tmp-validate-out.txt`、`dist/`），无已跟踪改动；与 `p1-status-index.md` §5 声明一致。

### 5.3 waf / site

| 仓 | 分支 | HEAD | 工作树 | 最新 tag | 目标版本 tag | 相对远端 develop |
| --- | --- | --- | --- | --- | --- | --- |
| `kore-plugin-waf` | develop | `983cf2b` | clean | `v0.6.0` | **`v0.9.0` 缺失** | origin/gitee/github 均 **17** ahead |
| `kore-plugin-site` | develop | `f324352` | clean | `v0.9.0` | **`v0.10.2` 缺失** | origin **7** / gitee **8** / github **8** ahead |

本轮关键提交：waf `8511970`（P1 rules 回读，0.9.0）、`983cf2b`（文档 dist/tag 同步 0.9.0）；site `23238d9`（bindSSL 自定义 TLS 端口）、`031a528`（force_https 带端口）、`f324352`（权限表文档）。三仓均未 push。

### 5.4 其它插件仓（24 仓）

`dirty=0` 为工作树干净；`ahead` 为相对各自 upstream 的未推送提交数，`-` 表示该倉未设置 upstream 跟踪。

| 仓 | 分支 | HEAD | upstream | ahead |
| --- | --- | --- | --- | ---: |
| `kore-plugin-app-deploy` | main | `b1a6e0b` | origin/main | 2 |
| `kore-plugin-backup` | main | `60f9e08` | origin/main | 1 |
| `kore-plugin-container` | develop | `1bde146` | - | — |
| `kore-plugin-cron` | develop | `7305ee3` | - | — |
| `kore-plugin-db-mysql` | develop | `6566658` | - | — |
| `kore-plugin-db-postgres` | develop | `666ae6b` | - | — |
| `kore-plugin-discover` | develop | `c06da79` | - | — |
| `kore-plugin-dns` | develop | `6c21e72` | - | — |
| `kore-plugin-echo` | main | `dcf12f2` | origin/main | 4 |
| `kore-plugin-file` | develop | `6bec464` | - | — |
| `kore-plugin-firewall` | main | `7614bd3` | origin/main | 1 |
| `kore-plugin-integrity` | develop | `351e89d` | - | — |
| `kore-plugin-logs` | develop | `514f6ab` | - | — |
| `kore-plugin-monitor` | develop | `633ec11` | - | — |
| `kore-plugin-process` | develop | `c50b8e9` | - | — |
| `kore-plugin-redis` | develop | `2138242` | - | — |
| `kore-plugin-runtime-node` | develop | `a526b7b` | - | — |
| `kore-plugin-runtime-php` | develop | `ae38b11` | - | — |
| `kore-plugin-runtime-python` | main | `37e35c3` | origin/main | 2 |
| `kore-plugin-site` | develop | `f324352` | -（对 origin/develop 7） | — |
| `kore-plugin-ssh-guard` | develop | `62642f4` | - | — |
| `kore-plugin-ssl` | develop | `8d5ff5e` | - | — |
| `kore-plugin-terminal` | develop | `11db053` | - | — |
| `kore-plugin-waf` | develop | `983cf2b` | -（对 origin/develop 17） | — |

> 24 仓工作树全部干净（无 `M`/`??`）；未推送提交是发布链未闭环的组成部分，不是本轮代码缺陷。

## 6. 未闭环项与分级

### 6.1 P1 · 发布链未闭环（阻断“已发布/可升级”声明）

| 证据 | 实测 |
| --- | --- |
| `git -C kore-plugin-waf tag --list 'v0.9.0' \| wc -l` | **0**（最新 tag `v0.6.0`） |
| `git -C kore-plugin-site tag --list 'v0.10.2' \| wc -l` | **0**（最新 tag `v0.9.0`） |
| `kore` / `kore-plugins` 未推送 | `origin/main` 之上 **132** / **9** |
| `waf` / `site` 未推送 | 对 `origin/develop` **17** / **7**（gitee/github 分别 17 / 8） |
| 索引 `download_url` | `…/releases/download/v0.9.0/waf-0.9.0.tar.gz`、`…/v0.10.2/site-0.10.2.tar.gz`——release 资产尚不存在 |

影响：索引已指向未发布的 tag/资产，商店拉取升级会 404；`p1-status-index.md` §6 也自述“下载 URL 未实测 200、未 push、未打 tag”。**处置：先打 annotated tag 并按 origin → github → gitee 顺序推送 + 上传 release 资产，再复跑 `validate-index.sh` 与商店下载探针。**

### 6.2 P2-1 · B1 真实故障注入未自动化

- 现有证据是「单测（假时钟）+ 一次性真机 E2E」：`kill9-backoff-e2e.md` 的耗尽路径通过 `chmod 0644` 去掉插件执行位制造启动失败（§10.2），不是独立故障注入框架；`supervisor-backoff.md` §5.1 明确“waf `tests/fault` 仍没有 kill -9 后按退避重启 / failed 不无限重拉的断言，B2 只关闭内核侧”。
- 结论：行为已被单测/E2E 覆盖，但“production 插件的崩溃退避故障注入”未进仓内自动化套件，属覆盖缺口（不阻断本轮代码签收）。

### 6.3 P2-2 · B3 L7 未进 `tests/fault`

- `grep -rn -E 'p1Status|p1Enable|l7\.' kore-plugin-waf/tests/fault` → **0 命中**；该目录只有 `cgroup/disk/kill/timeout` 四类，`kill_test.go` 仅断言 `wafop.FaultKill` 的错误体契约，不覆盖 supervisor 崩溃退避。
- 结论：L7/P1 新能力没有对应故障注入用例；`presets-check` 的判据① 仍按仓级/四类通过（G-20 门禁未放宽），但“L7 fault 覆盖已完备”不成立。

### 6.4 P2-3 · `crashes` 未进 HTTP 面板

- `grep -rn 'Crashes' internal/core/httpapi/` → **0 命中**；`PluginStatus`（`types.go:25`）只有 `Restarts`，无 `Crashes`。
- supervisor 层已有 `View.Crashes`（`view.go:35`）与审计 detail `crashes=…`，但未进 `/api/v1/plugins` 响应；`b2-audit-p2.md` §6.1 已自述“需另开卡按 ADR §7.4 追加口径做”。面板目前只能看到合并后的 `restarts`。

### 6.5 记录（不升级为 P2，不影响本轮签收）

1. **既有 WARN 基线**：docs 11 份超长、case 2 个 URL owner 大写、secret 5 条 grep 正则片段、usability 502 WARN / 195 unverified——均 WARN 级，`make check` 判据未放宽，本轮无新增 FAIL。
2. **site `docs/DETAIL.*.md` 文档漂移**：7 语 DETAIL 未提自定义 TLS 端口（`site-tlsport.md` §10.5 已登记），不在 G-17 的 dist 版本检查范围。
3. **site 包内 `size_bytes` 自指差 1 字节**（2973598 vs 实测 2973597）：索引按实测取数，属既有口径（§4 注）。
4. **kore 工作树 42 个 untracked**：均为历次验收报告/`data/`/`dist/` 等未跟踪物，无已跟踪改动、无暂存；不属本轮写域，未清理。
5. `make check` 第 18 段按当前仓面统计为 **24 仓** `-race`（AGENTS.md 旧文写的 15 仓为历史数字），以实跑为准。

## 7. 诚实边界

1. 本报告只对本地 `kore` HEAD `a9c0df6` 及同一工作树下的 `kore-plugins`/`waf`/`site` 当前 HEAD 负责；未验证远端已推送代码。
2. **未触碰主实例 8787**：未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未重启 kored，G-29 运行态零改动。
3. **未重跑运行态 E2E**：`kill9-backoff-e2e.md`（真 kill -9）与 `waf-l7-p1-tls-multiip.md`（debian:12 容器 + 真 nginx/TLS）的结论只作对照，本轮未复跑容器/真机；本轮复跑的是单测/静态门禁/索引账目。
4. **未联网验证 release**：未请求 GitHub 资产、未验证 `download_url` 200；发布链结论基于本地 tag 缺失与远端跟踪 ref 的 ahead 计数。
5. **未修改任何 tests/evals/评分资产**：`tests/fault` 仅只读检查，未改判据、未放宽阈值。
6. **耗时受环境影响**：299s 为冷缓存；分段耗时仅第 17/19/21 段由脚本自报，其余段未单独计时。
7. **提交边界**：只提交本文件；不 push、不 amend、不 `git add .`；文件内不写自身 commit sha（避免 amend）。提交 sha 见本轮回报与 `git log -1 -- .agents/verify/round7-final-gate.md`。

## 8. 一句话结论

`make check` 21/21 段与 13 项独立门禁全绿（exit 0）、回归与索引三处一致通过，**代码面可签收**；但 waf/site 目标 tag 缺失、四仓未 push，B1/B3 故障注入与 `crashes` 面板仍未闭环——**离“可发布”还差发布链与三项技术债**。
