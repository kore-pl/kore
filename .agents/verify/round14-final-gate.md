# Round 14 最终门禁 · 独立验收报告（task-121 / final-gate-r14）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: `[agent:final-gate-r14]`（task-121）· 更新: 2026-12-01 08:05 +08 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD 均为 `7a930d0bf36d358913533b845dcfa1e3c9934e3a`（前后未变）
> 依据: 用户级 `AGENTS.md` §0（本仓 `AGENTS.md` 无 §0，DoD 以用户级 §0 为准）+ 本仓硬门禁 G-01…G-33 + 本轮 2 份报告（`release-dryrun.md` / `redis-real.md`，只作对照、不替代复跑）
> 执行契约: 独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产（redis `tests/fault/` 只执行不改动，仓库全局 `git status` 0 tracked）；只提交本文件；不 push / 不 amend / 不 `git add .`。

## 0. 总评

**代码、门禁与回归面全部 PASS；发布面仍未闭环（与 Round 13 同一 P1，证据面不变）。**

- `make check` **21/21 段全部执行、exit 0**，全日志 **0 行 `[FAIL]`**，末行 `[OK] 门禁全部通过`；墙钟 **329.0s**（07:52:35 – 07:58:04 +08）；起止 HEAD 均为 `7a930d0`，期间无他人提交。
- 独立门禁 **9 条 + 7 个 `--self-test`（16 次调用）全部 `rc=0`**；补 1 次索引仓 `validate-index.sh`（`rc=0`，含 ed25519 验签）。
- 回归全过：`release.sh --dry-run` **rc=0 / 24 项预检 / 32 条规划 / 0 写操作**，两次运行前后四仓 HEAD、tag 数、tag 集合哈希、tracked/untracked 完全一致（**零写入独立复核通过**），3 个失败模拟 **1/1/1**、`bash -n` **0**；redis 默认 **3 个真实用例 SKIP（另 1 个替身用例如设计 skip）+ exit 0**、`KORE_REAL_FAULT=1` **3 PASS + exit 0**（SIGKILL / 容器停机 / 真实 ENOSPC），无残留容器；`presets-check` **8 pass / 20 warn / 0 fail**，pending 清单 **20 条格式全部合法**。
- **Round 13 的 P1（`docs-check` 断链）已关闭**：`docs-check` 由 `1 fail` → **0 fail**，1727 条相对链接全部可达（修复提交 `ff29b06`，task-117）。
- 发布链仍是空白：9 个索引包 tag 本地/远端均缺失、9 个 `download_url` 实测 **404**；kore `v0.1.15`/`v0.1.14` Gitea + GitHub release **404**；checked-out 分支 **314 条未推**（另 kore develop 3 条）。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：9 包 tag 缺失 + 9 个 `download_url` 404 + kore release 404 + 314 条未推 + `--yes` 真实链路未验证（§6.1） |
| P2 | 4 | 20 条合成故障债（v1.1，§6.2）；G14 ssh-guard 真写宿主待授权（§6.3）；SDK `pkg/pluginapi/v0.5.0` 未打 tag（§6.4）；logs `v0.5.5` 落后 HEAD 11 提交（§6.5） |
| P3 | 5 | kore 49 / 索引仓 2 个 untracked；既有 WARN（docs 行数 11 / case URL owner 2 / secret 5 / usability 502+195）；dry-run 摘要「32 条」与字面 31 条 `[PLAN]` 的口径差（构建组计 1）；404 探测只验 HTTP 状态不验资产内容；本轮未重跑 `--skip-push` 分段（非本卡要求） |

**一句话结论**：**代码与门禁面可以签收（`make check` 全绿 + 零写入 dry-run + 真实故障注入复跑通过），但发布链 9 个包 404 / kore release 404 / 317 条未推仍未闭环，本轮不能对外宣称已发布。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `cd kore && mkdir -p /tmp/gocache-r14final /tmp/gotmp-r14final && GOCACHE=/tmp/gocache-r14final GOTMPDIR=/tmp/gotmp-r14final make check` |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`） |
| 耗时 | **329.0s**（2026-12-01 07:52:35 – 07:58:04 +08；`[PRE]` 行到 `[POST]` 行） |
| 起始 HEAD | `7a930d0bf36d358913533b845dcfa1e3c9934e3a`（main） |
| 结束 HEAD | `7a930d0bf36d358913533b845dcfa1e3c9934e3a`（未变） |
| 工作树前后 | 前/后均 **0 个 tracked 改动、0 个暂存**；untracked **49 → 49**；tag 数 **22 → 22**（`taghash` 前后一致） |
| 工具链 | `go version go1.26.8 linux/amd64`；GNU Make 4.4.1；`/tmp` 下两个缓存目录在同一次调用内创建并使用（与本轮 gates 复用） |
| 并发状态 | `make check` 期间无人提交；HEAD 与 tag 集在运行前后逐字一致 |

> **段级退出码口径**：`make check` 是单条 shell recipe 聚合 21 段，不逐段输出独立退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 计数为 **0**，故 21/21 段通过。段耗时由逐行到达时间戳差分（±0.1s）。

---

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；**1727 条相对链接全部可达**（兄弟仓豁免 SKIP 0 条）；WARN = 11 份文档行数越界（既有，2 份登记豁免 `PLUGIN-PROTOCOL.md` / `SIGNING-KEY-SOP.md`） | 11.3s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | 兼容基线通过（GOAMD64/GOARM64/-buildvcs 已钉死）；第三方依赖 **2/3**（bbolt、yaml.v3）；同仓 module `pkg/pluginapi` `replace => ./pkg/pluginapi`；`dep-check: 2 pass, 0 fail` | 0.0s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 211 个可执行 `.go`） | 0.3s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 0.1s | 通过 |
| **5** | **canonical-check** | **`15 pass, 0 warn, 0 fail`**；规则 1/1b/1c/2/2b/3/4/5 全过；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0.2s | **通过** |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DISPATCH 98 条、sessions 3/3 | 0.0s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | 0.0s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT / 根文档 / CI / 无占位符 / 协议头） | 1.4s | 通过 |
| **9** | **case-check** | **`27 pass, 1 warn, 0 fail`**；5/5 子检查全过；1 WARN = 2 个 GitHub URL owner 段含大写（`1Panel-dev` / `Microsoft`，既有） | 43.4s | **通过（1 WARN）** |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **84974 B / 307200 B**（余量 222226）；无漂移 WARN（≤89222）；i18n 2941 ≤ 3072；dist 无 map/.vite/字体 | 0.1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 状态文件 0600 / 账本回滚全过（临时目录已清理） | 9.4s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则模式片段，非凭据） | 0.0s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3.3s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`**；DIST **240 一致 / 0 缺件跳过 / 27 索引未收录跳过**；**Round 13 的 4 条 `DOC_VERSION_DRIFT db-mysql` 已清零** | 0.2s | **通过（0 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 24 插件不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；判据② 实跑 **PASS 23 / 0（32.4s）**、判据① 实跑 **PASS 23 / 0（34.2s）**；20 WARN 全为已登记合成债（期限 v1.1） | 66.7s | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 0.0s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过（**16,852ms**） | 16.8s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑通过 24 仓** | 83.9s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，81s，零 DATA RACE）` | 81.1s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 10.0s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1.0s | 通过 |

**汇总：21/21 段执行完毕；0 行 `[FAIL]`；总耗时 329.0s。**

### 2.1 重点段 5 / 9 / 14 / 15 展开

| 重点段 | 独立判读 |
| --- | --- |
| **5 canonical** | `15 pass, 0 warn, 0 fail`：48 MiB 红线命中 17 行全部与「红线」同行；目标语境未把 24 MiB 写成红线；GOGC=50 / GOMEMLIMIT=6MiB / GOMAXPROCS=8 与 ADR-0015 一致；旧字段 `type: resident|oneshot` 与幽灵 id 零命中；预算声明 3/3 份一致。规则 6 的 `copy-consistency-check` 23 pass / 0 skip / 0 fail（真源 CATALOG 18 生产 / 2 基础 / 20 产品 + 22 能力域 + 8 预设 + 24 仓；漂移注入 12 类自测在独立门禁另证）。 |
| **9 case** | `27 pass, 1 warn, 0 fail`；5 个子检查：module 全小写、无同目录大小写冲突（prune `.git` 与缓存目录生效）、旧仓库名零残留（历史 ADR/LOG 豁免 10 行）、24 个插件 id 全合法、文档 GitHub URL owner 仅 2 处大写 WARN。 |
| **14 store** | `24 pass, 0 fail, 0 warn`；DIST 按文件计 **240 一致 / 0 缺件跳过 / 27 索引未收录跳过**；三件套 + 14 必填字段 + id/目录一致 + info/manifest 版本一致 + 跨仓 replace 拦截全过。**db-mysql 的 4 条 `DOC_VERSION_DRIFT` 已被 `b5d7c73`（task-117）清零**，从 Round 13 的 4 WARN 变为 0 WARN。 |
| **15 presets** | `8 pass, 20 warn, 0 fail`；`depth_level 核对: 24 个已收录插件 · 不一致 0`；`production 声明核对: 23 条 · 判据①②硬判据通过 23 条（合成登记 WARN 20）`；判据② 23 仓实跑 PASS 23 / 0（32.4s）、判据① 23 仓实跑 PASS 23 / 0（34.2s）。20 WARN **全部**是 `fault-synthetic-pending.txt` 已登记合成债（v1.1 期限），不是放行；redis 理由已按本轮真实覆盖更新（§4.2）。独立复跑同脚本：`rc=0`、`8 pass / 20 warn / 0 fail`，判据② **24.5s**、判据① **25.1s**（热缓存）。 |

---

## 3. 独立门禁 9 条（16 次调用，逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r14final GOTMPDIR=/tmp/gotmp-r14final`。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；1727 链接全部可达 |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `5 pass, 0 fail`（兄弟仓链接识别 / 本仓不误判） |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配 / 5 WARN` |
| 2s | secret-check 自测 | `bash scripts/secret-check.sh --self-test` | **0** | `6 pass, 0 fail` |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| 4s | copy-consistency 自测 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0；12 类漂移均非 0；目标缺失 SKIP；历史文档排除仍 0 |
| 5 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 240 一致 |
| 5s | store-check 自测 | `bash scripts/store-check.sh --self-test` | **0** | `6 pass, 0 fail`（DOC_VERSION_DRIFT 正反例 + file:line） |
| 6 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 6s | oss-check 自测 | `bash scripts/oss-check.sh --self-test` | **0** | `1 pass, 0 fail`（10 类缓存/临时目录不触发） |
| 7 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（既有 WARN） |
| 7s | case-check 自测 | `bash scripts/case-check.sh --self-test` | **0** | `7 pass, 0 fail`（5 个缓存目录 prune 生效） |
| 8 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 20 warn, 0 fail`；判据② 23/23（24.5s）、判据① 23/23（25.1s） |
| 8s | presets-check 自测 | `bash scripts/presets-check.sh --self-test` | **0** | `presets-check --self-test: 0 fail`（含 9 类非法版本写法拒绝） |
| 9 | market-check | `make --no-print-directory market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |
| 9+ | 索引自校验（补充） | `bash ../kore-plugins/scripts/validate-index.sh` | **0** | 24 条 schema/必填；账本单调递增 + 同版本唯一 sha；预设 47 条引用可解析；market 逐字节一致；**ed25519 验签通过** |

> 16 次主/自测调用：**16/16 `rc=0`**；另补 1 次索引自校验 `rc=0`。

---

## 4. 回归复跑

### 4.1 `release.sh`：dry-run 零写入 + 失败模拟 + `bash -n`

| 项 | 命令 | 退出码 | 关键结果 |
| --- | --- | ---: | --- |
| 语法 | `bash -n scripts/release.sh` | **0** | 无输出 |
| dry-run #1 | `bash scripts/release.sh --dry-run` | **0** | `预检 24 项通过，规划 32 条命令，0 个写操作`（08:02:41） |
| dry-run #2 | `bash scripts/release.sh --dry-run` | **0** | 同上；**11s**，用于紧贴式前后快照（08:03:43–08:03:54） |
| 失败模拟 1 | `bash scripts/release.sh --dry-run --only=dns` | **1** | `[FAIL] 非法 --only 值: dns（合法值 kore|waf|site|index）` |
| 失败模拟 2 | `bash scripts/release.sh --yes --only=kore` | **1** | `[FAIL] --yes 需要显式版本断言: --version=0.1.15` |
| 失败模拟 3 | `bash scripts/release.sh --yes --only=kore --version=9.9.9` | **1** | `[FAIL] --version 第 1 项 9.9.9 与 kore 声明版本 0.1.15 不一致` |

**24 项预检**（原文计数 `[ OK ]` = 24）：工具链与 4 仓就位；四仓 HEAD/tracked clean（kore untracked 49 / index 2）；索引 `validate-index.sh` 6 项通过；waf/site dist sha/size 与索引逐字一致；9 个 target URL 可达且目标 tag 不存在（kore/waf/site × gitea|origin/github|gitee）；3 个 GitHub release 不存在；索引待推送 10 提交 + GitHub/Gitee 可达。

**零写入独立核对**（不采信脚本自述，按四仓状态逐字比对）：

| 仓 | PRE（07:55:13） | POST（08:03:54） | 判定 |
| --- | --- | --- | --- |
| kore | HEAD `7a930d0b` · tags **22** · taghash `f4bf1b0f…` · tracked 0 · untracked 49 | 同左 | 不变 |
| waf | HEAD `0032c415` · tags **15** · taghash `3c6c7b71…` · tracked 0 · untracked 0 | 同左 | 不变 |
| site | HEAD `f3243520` · tags **17** · taghash `58ec0198…` · tracked 0 · untracked 0 | 同左 | 不变 |
| kore-plugins | HEAD `22150316` · tags **2** · taghash `4eae31ca…` · tracked 0 · untracked 2 | 同左 | 不变 |
| 目标 tag 本地存在数 | kore `v0.1.15`=0 / waf `v0.9.0`=0 / site `v0.10.2`=0 | 同左 | 未创建 |

- dry-run #2 在快照前后 **11s** 内完成，PRE/POST `diff` 输出 `IDENTICAL=YES`；dry-run 日志仅 `[PLAN]` / `[CMD ]`（不执行）与只读预检，无 `[FAIL]`；kore-plugins 的 `.validate-pub.der` 临时文件未残留（untracked 仍 2 项：`dist/`、`.tmp-validate-out.txt`）。
- **零写入结论成立**：四个仓的 HEAD、tag 集合哈希、tracked/untracked 在两次 dry-run 前后逐字一致，目标 tag 未创建。

### 4.2 redis：默认 skip + `KORE_REAL_FAULT=1` 真跑 + pending 行

cwd=`kore-plugin-redis`；`GOWORK=off GOCACHE=/tmp/gocache-r14final GOTMPDIR=/tmp/gotmp-r14final`。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（门控关闭） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | **8 PASS / 4 SKIP / 0 FAIL**，`ok … 0.006s`；4 个 SKIP 中 3 个是真实用例并打印 `KORE_REAL_FAULT=""` 门控原因，另 1 个是替身子进程 `TestRealFaultRespStubProcess`（按设计 skip）；skip 未被当成通过 |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v -run 'TestReal' ./tests/fault/...` | **0** | **3 PASS / 1 SKIP / 0 FAIL**，`ok … 0.574s`；替身子进程用例按设计 SKIP |

真跑三类物理故障证据（原文摘要）：

- 真实容器停机：`redis:7 容器 kore-redis-real-<pid>-<ns> 已停、127.0.0.1:32772 拒绝 TCP；停机前 redis.info 读到版本 7.4.12；停机后返回 E_UPSTREAM（连接失败: connection refused）`；
- 真实 ENOSPC：`tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；plugincfg.Store.Write 返回 "写临时配置文件: … no space left on device"`；父进程核对子用例 `exit 0` 且带证据标记；
- 真实 SIGKILL：`真实子进程 pid=3856446 被 kill -9（WaitStatus.Signaled=true）；redis.info 返回 E_UPSTREAM（"INFO 失败: EOF"）；结果体为空；后置调用返回连接拒绝`。

- 复跑后 `docker ps -a` 无 `kore-redis-real-*` 残留（0 行）；redis 仓 `git status` 0 tracked / 0 untracked（提交 `71156f2`）。
- pending 第 **32** 行已按真实覆盖更新：`redis|2026-12-01|v1.1|kill（真实子进程 SIGKILL）、容器停机（docker redis:7 stop）、磁盘满（真实 64 KiB tmpfs ENOSPC，目标为 plugincfg 配置写入路径）已由 KORE_REAL_FAULT=1 门控用例覆盖；timeout/cgroup 与方法级 NewFaultError 矩阵仍为合成`。**保留登记不回退**：timeout/cgroup 与方法级矩阵仍合成，未到删除条件。

### 4.3 presets：8 / 20 / 0 + pending 20 条格式

| 项 | 结果 |
| --- | --- |
| `bash scripts/presets-check.sh`（独立门禁） | **rc=0**；`8 pass, 20 warn, 0 fail`；depth 不一致 0；production 23 条硬判据通过 23；判据② 23/23（24.5s）、判据① 23/23（25.1s） |
| `make check` 第 15 段（同脚本） | 通过；`8 pass, 20 warn, 0 fail`；判据② 23/23（32.4s）、判据① 23/23（34.2s） |
| `scripts/fault-synthetic-pending.txt` | **数据行 20 条**（总 39 行，含 19 行注释/空行）；逐行 `id|日期|期限|理由` 4 字段全合法：日期均为 `2026-12-01`、期限均为 `v1.1`、理由非空且无 `|`；无未登记、无陈旧条目 |
| 20 条构成 | 19 条非 waf + waf 1 条；redis 为“3 类真实 + timeout/cgroup/方法级合成”，db-mysql/waf/db-postgres 等按仓部分真实，其余为方法级合成 |

---

## 5. 跨仓对账

### 5.1 本轮提交清单

窗口定义：`kore` 自 Round 13 报告最终提交 `08c7b58`（07:37:58）起算（`08c7b58..HEAD`）；其余仓同一时点 `--since='2026-12-01 07:37:58 +0800'`。

| 仓 | 分支 / HEAD | 窗口提交数 | 提交清单 |
| --- | --- | ---: | --- |
| `kore` | `main` / `7a930d0` | **7** | `42cc232` 发布一键化 dry-run 脚本与入口；`72328dd` validate-index 可执行位 / dry-run 脏树口径；`1c617d6` redis 报告与合成登记；`813931f` 回填 redis kore sha；`0a4388f` 补 redis 并发披露；`bd9557a` task-119 证据；`7a930d0` 回填 task-119 sha |
| `kore-plugins` | `main` / `2215031` | **0** | HEAD 仍为 `2215031 [agent:dbmysql-index] 收录 db-mysql 0.6.2 并重签`（07:02，窗口前） |
| `kore-plugin-redis` | `develop` / `71156f2` | **1** | `71156f2 [agent:redis-real] test(fault): 新增真实故障注入（SIGKILL/容器停机/ENOSPC）与 KORE_REAL_FAULT 门控` |
| `kore-plugin-db-mysql` | `develop` / `b5d7c73` | **0** | HEAD `b5d7c73 [agent:r13-fix] docs(db-mysql): README/CONTRIBUTING 版本示例对齐 0.6.2`（07:21，窗口前；**该提交把 store-check 的 4 条 `DOC_VERSION_DRIFT` 清零**） |
| `kore-plugin-waf` | `develop` / `0032c41` | **0** | HEAD `0032c41 [agent:waf-timeout-real] test(fault): 真实 context 超时用例`（06:05） |
| `kore-plugin-site` | `develop` / `f324352` | **0** | HEAD `f324352 [agent:b2-doc-sync] docs(site): 权限表补 vhost-write-v1`（02:26） |
| `kore-plugin-logs` | `develop` / `5e47348` | **0** | HEAD `5e47348 [agent:log-since] feat(logs): logs.search 新增 since 入参`（06:13） |
| 其余 23 个插件仓 | 各自分支 | **0** | 逐仓 `git log --since='2026-12-01 07:37:58 +0800'` 均为 0；工作树全部 0 tracked |

### 5.2 工作树与未推送

| 仓 | HEAD | 未推送（`origin/<branch>..HEAD`） | 工作树 |
| --- | --- | ---: | --- |
| `kore` | `7a930d0`（main） | **206**（另 develop **3**） | 0 tracked / **49 untracked**（24 `dist/` 文件项、16 `.agents/verify/*.md`、7 截图、1 `data/`、1 `.agents/.agents/`；均非本卡写域） |
| `kore-plugins` | `2215031`（main） | **10** | 0 tracked / 2 untracked（`dist/`、`.tmp-validate-out.txt`） |
| `kore-plugin-redis` | `71156f2`（develop） | **3** | 干净（0/0） |
| `kore-plugin-db-mysql` | `b5d7c73`（develop） | **5** | 干净 |
| `kore-plugin-waf` | `0032c41`（develop） | **20** | 干净 |
| `kore-plugin-site` | `f324352`（develop） | **7** | 干净 |
| `kore-plugin-logs` | `5e47348`（develop） | **8** | 干净 |
| 其余 19 个插件仓 | 各自分支 | 各 1–8（合计 **55**） | 干净 |

> checked-out 分支合计 **314** 条未推（206 + 108），另 kore develop **3** 条 → **317**。Round 13 为 299+3；本轮增量来自 kore main +13、redis +1、db-mysql +1（相对 Round 13 的 origin 引用口径）。**本轮未做任何 push / tag / release**。

### 5.3 tag / release / `download_url` 现状（独立探测）

索引 24 个 `download_url` 全量实测：**15×200 / 9×404**，与 9 条本地缺 tag 精确对应：

| 包 | 索引版本 | 本地 tag | origin tag | `download_url` |
| --- | --- | --- | --- | --- |
| site | 0.10.2 | **缺失** | **缺失** | **404** |
| waf | 0.9.0 | **缺失** | **缺失** | **404** |
| dns | 0.5.4 | **缺失** | **缺失** | **404** |
| ssh-guard | 0.6.0 | **缺失** | **缺失** | **404** |
| container | 0.6.2 | **缺失** | **缺失** | **404** |
| db-postgres | 0.6.1 | **缺失** | **缺失** | **404** |
| runtime-node | 0.4.2 | **缺失** | **缺失** | **404** |
| runtime-python | 0.5.1 | **缺失** | **缺失** | **404** |
| db-mysql | 0.6.2 | **缺失** | **缺失** | **404** |
| kore | `VERSION=0.1.15`（最高 tag `v0.1.13`） | `v0.1.15`/`v0.1.14` **缺失** | **缺失** | Gitea + GitHub release **404** |

- 索引 ↔ 资产错位口径不变：`index/plugins.json` 已收录 9 个包的 sha256 / `download_url`，但对应 tag / release / 资产不存在；`store-check` / `presets-check` / `validate-index.sh` 只校验索引内部一致与签名，**不校验资产存在性**，因此门禁全绿仍可能 404。
- SDK：`pkg/pluginapi` 本地 9 个 tag、最高 **`v0.4.0`**；origin 最高同为 `v0.4.0`；`v0.5.0` 未打 tag（导出面新增仍未裁决）。

---

## 6. 未闭环项

### 6.1 P1 · 发布链未闭环（与 Round 13 同项，未扩大）

- 9 个索引包 tag 本地/远端均缺失，9 个 `download_url` 404（§5.3）；kore `v0.1.15`/`v0.1.14` 的 Gitea + GitHub release 均 404。
- checked-out 分支 **314** 条未推 + kore develop **3** 条。
- `--yes` 真实执行链路（构建 kore 包 / `git tag -a` / 三端 push / `gh release create` / 资产回读 / 推索引）**本轮仍未实跑**，只有 dry-run 与失败路径证据（task-119 报告 §7 已声明；本卡未改变）。
- 建议：按 `docs/RELEASE-NOTES-0.1.15.md` 顺序执行内核 tag → 各包 tag/dist/release → 索引收口；发布窗口冻结后重跑 dry-run，再 `--yes`。verifier 不代打 tag、不 push。

### 6.2 P2 · 20 条合成故障债（v1.1 期限）

- `scripts/fault-synthetic-pending.txt` **20 条**、格式合法、无未登记 / 无陈旧；门禁如实记 WARN（§4.3）。
- 本轮 redis 把 kill / 容器停机 / 磁盘满转为真实（`KORE_REAL_FAULT=1`，§4.2），但 timeout / cgroup 与方法级 `NewFaultError` 矩阵仍为合成；db-postgres / ssh-guard 等为部分真实；其余仓全合成。对外文案必须保持「按仓部分真实 + 方法级合成」。

### 6.3 P2 · G14 真写宿主未执行

- `docs/PARITY-GAP.md:88` G14：ssh-guard `apply-hardening` / `rollback-hardening` 只有隔离容器验收（C12），真写宿主 `/etc/ssh` + reload **未执行**，状态「受阻：等用户授权后跑一次，不自动执行」。本轮未改。

### 6.4 P2 · SDK `pkg/pluginapi/v0.5.0` 未裁决

- tag 最高 `v0.4.0`；`docs/RELEASE-NOTES-0.1.15.md` §4.7 明写由发版人裁决是否补 `v0.5.0` 并做干净目录消费验证；仍未裁决。

### 6.5 P2 · logs `v0.5.5` 落后 HEAD 11 提交

- `v0.5.5` tag / release 存在且下载 200，但 `since` 入参与默认 168h 窗口等 11 个提交不在该 release 资产内；索引 `logs@0.5.5` 安装到的是旧行为包。需下一版 bump / tag / release。

### 6.6 P3 · 取证与卫生

- kore 49 / 索引仓 2 个 untracked（非本卡写域）；既有 WARN：docs 行数 11、case URL owner 2、secret 5（正则模式）、usability 502 warn + 195 unverified。
- dry-run 摘要「规划 **32** 条命令」与日志字面 **31** 条 `[PLAN]` 差 1：kore 包构建组（5 条 `[CMD ]`）在计数器里记 1 条；不影响零写入结论，但摘要口径可再精确。
- 404 探测只验 HTTP 状态（HEAD），不验 200 资产内容；`--skip-push` 分段本轮未重跑（非本卡要求，Round 13 已验）。

---

## 7. 诚实边界与残余风险

1. **段级退出码**：`make check` 不逐段输出独立退出码，本报告的「21/21 通过」由「全日志 0 行 `[FAIL]` + 聚合 exit 0 + 每段 `[OK]`/汇总行」三重证据判定；未把段内 WARN 当失败，也未把 WARN 当通过。
2. **未修改评分资产**：redis `tests/fault/`、各仓 `tests/`、门禁脚本与 `scripts/` 本轮**只读/只执行**；redis 仓提交 `71156f2` 与本轮验证批次无关，验证后 `git status` 0 tracked。所有证据来自复跑，不复用 implementer 自述。
3. **零写入证据窗口**：dry-run #2 的前后快照在 **11s** 内紧贴采集（PRE/POST 逐字一致），另有一次 07:55:13 → 08:03:54 的宽窗口快照同样一致；期间 HEAD/tag/status 未变，可排除「dry-run 暗中写入」。若其他 agent 在窗口外写入，不在本结论范围内。
4. **缓存口径**：`/tmp/gocache-r14final`、`/tmp/gotmp-r14final` 在同一次工具调用内创建与使用（本机 `/tmp` 不跨调用持久），gates 与 make check 复用同一缓存目录；热缓存时间（presets 24.5/25.1s）与 make check 内（32.4/34.2s）不可直接横比。
5. **网络探测**：404 / 200 判定基于 GitHub release `HEAD` 跟随重定向后的状态码，受镜像与限流影响；只证明「当前时刻不可下载 / 可下载」，不证明资产内容与 sha 一致。
6. **自引用**：本报告不写自身 commit sha（提交后无法在文件内自引用且不改写历史）；落库提交由 `[agent:final-gate-r14]` 在汇报中给出，未 amend / 未 push。
7. **发布面**：本轮 verifier 无 push / tag / release 授权，未执行任何发布动作；P1 的关闭需要发版人按 RELEASE-NOTES 执行并另开验收。

---

## 8. 附：全部命令与退出码

| 命令 | 退出码 |
| --- | ---: |
| `GOCACHE=/tmp/gocache-r14final GOTMPDIR=/tmp/gotmp-r14final make check` | **0**（21/21 段，329.0s） |
| `bash scripts/docs-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/secret-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/canonical-check.sh` | 0 |
| `bash scripts/copy-consistency-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/store-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/oss-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/case-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/presets-check.sh` / `--self-test` | 0 / 0 |
| `make --no-print-directory market-check` | 0 |
| `bash ../kore-plugins/scripts/validate-index.sh` | 0 |
| `bash -n scripts/release.sh` | 0 |
| `bash scripts/release.sh --dry-run`（×2） | 0 / 0 |
| `bash scripts/release.sh --dry-run --only=dns` | 1（预期） |
| `bash scripts/release.sh --yes --only=kore` | 1（预期） |
| `bash scripts/release.sh --yes --only=kore --version=9.9.9` | 1（预期） |
| `go test -count=1 -v ./tests/fault/...`（redis，默认） | 0 |
| `KORE_REAL_FAULT=1 go test -count=1 -v -run 'TestReal' ./tests/fault/...`（redis） | 0 |
