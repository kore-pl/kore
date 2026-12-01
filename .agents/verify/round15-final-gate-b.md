# Round 15b 最终门禁 · 独立验收报告（task-129 / final-gate-r15b）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: `[agent:final-gate-r15b]`（task-129）· 更新: 2026-12-01 09:10 +08 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD 均为 `db1ce046b59abd690869d98f6b374ea5297c5908`（前后未变）
> 依据: 用户级 `AGENTS.md` §0（本仓 `AGENTS.md` 无 §0，DoD 以用户级 §0 为准）+ 本仓硬门禁 G-01…G-33 + 四份必读报告（`dbm-timeout-cg.md` / `redis-timeout-cg.md` / `pg-cgroup.md` / `fault-pending-r16.md`，只作对照、不替代复跑）
> 执行契约: 独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产；只提交本文件；不 push / 不 amend / 不 `git add .`。

## 0. 总评

**代码、门禁、回归面全部 PASS；发布链仍未闭环（P1，与 Round 15 同项同证据面）。**

- `make check` **21/21 段全部执行、退出码 0**，全日志 **0 行 `[FAIL]`**，末行 `[OK] 门禁全部通过`；墙钟 **328s**（08:58:05 – 09:03:33 +08）；起止 HEAD 均为 `db1ce04`，期间 tracked 工作树 0 改动。
- 重点第 15 段 `presets-check`：**`8 pass, 20 warn, 0 fail`**；depth_level 不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；判据② 实跑 **23/23（32.9s）**、判据① 实跑 **23/23（33.9s）**。独立复跑同脚本 **rc=0 / 50s / 8 pass, 20 warn, 0 fail**。
- 独立门禁 **docs / store / copy / presets 四条全部 exit 0**：docs `5 pass,1 warn,0 fail`；store `24 pass,0 fail,0 warn`；copy `23 pass,0 warn,0 skip,0 fail`；presets `8 pass,20 warn,0 fail`。
- 回归：db-mysql / redis / db-postgres **默认门控 3/3 exit 0 且明确 SKIP**，`KORE_REAL_FAULT=1` **真跑 3/3 exit 0**；100ms 超时、1s 超时、cgroup OOM（db-mysql/redis 替身；db-postgres psql+pg_dump）均有内核/进程级原文证据。
- pending：**39 行 / 数据行 20 / id 唯一 20 / 四字段全合法**；`954c14c` 只改第 24/25/32 行（**3 `-` / 3 `+`**），其余 **17 行逐字未变**；三行理由与三份实测报告 §建议行逐字一致；工作区与 `954c14c` 无漂移。
- 跨仓：kore `002703a..HEAD` **14 条提交**；db-mysql / redis / db-postgres 三条实现提交 sha 与报告一致、父提交与文件数对得上；其余 21 个插件仓 + 索引仓 **tracked 0 改动**。
- 未闭环：发布链（P1，9 个索引包 404 + kore release 404 + 未推提交）；20 条合成故障债（v1.1）、G14 真写宿主待授权、SDK `pkg/pluginapi/v0.5.0` 未打 tag（P2）；logs `v0.5.5` 落后 11 提交等（P3）。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：9/24 `download_url` 404 + kore `v0.1.15`/`v0.1.14` Gitea/GitHub release 404 + 本地目标 tag 缺失 + 243 条 checked-out 分支未推（§6.1） |
| P2 | 3 | 20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag |
| P3 | 5 | logs `v0.5.5` 落后 HEAD 11 提交；2 个本轮前遗留的 failed scope；kore 51 / 索引仓 2 个 untracked；既有 WARN（docs 1 / case 1 / secret 5 / usability 502+195）；段级退出码为聚合推导 |

**一句话结论**：**代码与门禁面可以签收（`make check` 21/21 全绿 + 四门禁独立 exit 0 + 三仓默认/真跑全绿 + pending 三行精确更新），但发布链 9 个包 404 / kore release 404 / 243 条未推仍未闭环，本轮不能对外宣称已发布。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gotmp-r15b /tmp/gocache-r15b && cd kore && GOCACHE=/tmp/gocache-r15b GOTMPDIR=/tmp/gotmp-r15b GOWORK=off make check`（仓库无 `go.work`，`GOWORK=off` 不改变行为） |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`） |
| 耗时 | **328s**（2026-12-01 08:58:05 – 09:03:33 +08；逐段由行首时间戳差分，±1s） |
| 起始 HEAD | `db1ce046b59abd690869d98f6b374ea5297c5908`（main） |
| 结束 HEAD | `db1ce046b59abd690869d98f6b374ea5297c5908`（未变） |
| 工作树前后 | 前/后均 **0 个 tracked 改动、0 个暂存**；untracked **51 → 51**；tag 数 **22 → 22** |
| 工具链 | `go version go1.26.8 linux/amd64`；systemd 259（259.9-0ubuntu0.1）；cgroup v2；docker 本机有 `mysql:8` / `postgres:16` / `redis:7` 镜像 |
| 并发状态 | `make check` 期间 HEAD 未移动；结束复核 tracked 0、tag 集未变 |

> **段级退出码口径（诚实边界）**：`make check` 是单条 shell recipe 聚合 21 段，不逐段输出独立退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 计数为 **0**，故 21/21 段通过；下表「结果」为逐段原文判定，不是独立进程退出码。

---

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；**1731 条相对链接全部可达**（兄弟仓豁免 SKIP 0 条）；WARN = 11 份文档行数越界（既有，2 份登记豁免） | 12s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；第三方依赖 **2/3**（bbolt、yaml.v3）；同仓 module `pkg/pluginapi` `replace => ./pkg/pluginapi`；`dep-check: 2 pass, 0 fail` | 0s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 211 个 `.go`）；业务域/动作词 0 命中 | 0s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 0s | 通过 |
| **5** | **canonical-check** | **`15 pass, 0 warn, 0 fail`**；规则 1/1b/1c/2/2b/3/4/5 全过；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0s | **通过** |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | 0s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | 0s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT / 根文档 / CI / 无占位符 / 协议头） | 2s | 通过 |
| **9** | **case-check** | **`27 pass, 1 warn, 0 fail`**；5/5 子检查通过；1 WARN = 2 个 GitHub URL owner 段含大写（既有） | 43s | 通过（1 WARN） |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **84974 B / 307200 B**（余量 222226）；i18n 增量 **2941 / 3072 B**；dist 无 map/.vite/字体 | 0s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 状态文件 0600 / 账本回滚全过 | 9s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则模式片段，非凭据） | 0s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 4s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`**；DIST **240 一致 / 0 缺件跳过 / 27 索引未收录跳过**；描述类四选一全过 | 0s | 通过（0 WARN） |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；判据② 实跑 **PASS 23 / 0（32.9s）**、判据① 实跑 **PASS 23 / 0（33.9s）**；20 WARN 全为已登记合成债（期限 v1.1） | 67s | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 0s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64（exit 0，16718ms） | 17s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑通过 24 仓** | 84s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，80s，零 DATA RACE）` | 80s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 8s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 2s | 通过 |

**汇总：21/21 段执行完毕；0 行 `[FAIL]`；总耗时 328s。**

### 2.1 重点段 15 展开（presets-check）

| 判据 | 本轮原文 | 判读 |
| --- | --- | --- |
| 汇总 | `presets-check: 8 pass, 20 warn, 0 fail` | exit 0；WARN 是带期限债务登记，不是放行 |
| depth_level（G-20） | `24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）` | 索引 ↔ 仓库一致，`depth-level-pending.txt` 0 条 |
| production 声明 | `23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）` | 无未登记合成、无缺类 FAIL |
| 判据② 实跑 | `23 个仓 → go test PASS 23 / 不通过 0 · 累计 32.9s` | 23/23 真跑 |
| 判据① 实跑 | `23 个仓 → go test PASS 23 / 不通过 0 · 累计 33.9s` | 23/23 真跑 |
| 8 个预设 | db-only 5 引用/0 常驻；dev 3/0；full 21/1（8 MiB）；gateway 4/1；minimal 0/0；security 5/0；web-lite 3/1；web-pro 6/1 | 常驻 ≤48 MiB 红线、包体积全过 |
| 三行新理由回显 | db-mysql / db-postgres / redis 三条 WARN 的理由与 `fault-pending-r16.md` §2 逐字一致 | 理由更新已生效，债务未洗成 PASS |
| 独立复跑 | `bash scripts/presets-check.sh` → `rc=0 / 50s / 8 pass, 20 warn, 0 fail`；判据② 24.5s、判据① 25.2s | 与 `make check` 内结果一致（热缓存更快） |

---

## 3. 独立门禁 4 条（逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r15b GOTMPDIR=/tmp/gotmp-r15b`。

| # | 门禁 | 命令 | 退出码 | 耗时 | 关键输出 |
| ---: | --- | --- | ---: | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | 11.55s | `5 pass, 1 warn, 0 fail`；1731 链接全部可达 |
| 2 | store-check | `bash scripts/store-check.sh` | **0** | 0.30s | `24 pass, 0 fail, 0 warn`；DIST 240 一致 / 0 缺件 / 27 索引未收录 |
| 3 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | 0.07s | `23 pass, 0 warn, 0 skip, 0 fail` |
| 4 | presets-check | `bash scripts/presets-check.sh` | **0** | 50s | `8 pass, 20 warn, 0 fail`；判据② 23/23、判据① 23/23 |

> 四条独立门禁 **4/4 `rc=0`**；docs 的 1 WARN 为既有行数越界，copy 的 0 skip 说明三处文案目标全部实际比对，不是 SKIP 兜底。

---

## 4. 回归复跑

### 4.1 db-mysql：默认 skip + 真跑（timeout 100ms / cgroup OOM）

cwd=`kore-plugin-db-mysql`；`GOWORK=off GOCACHE=/tmp/gocache-r15b GOTMPDIR=/tmp/gotmp-r15b`。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（门控关闭） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | **9 PASS / 8 SKIP / 0 FAIL**，`ok … 0.010s`；8 条 `[SKIP]` 均打印 `KORE_REAL_FAULT=""` 门控原因 |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v -timeout 180s ./tests/fault/...` | **0** | **17 PASS / 0 SKIP / 0 FAIL**，`ok … 14.356s` |

真实故障证据（原文摘要，独立复跑现场）：

- **100ms 超时**：`真实超时证据：真实子进程 pid=537233（exec sleep 5）在 100ms context 到期后被终止；db-mysql.query 返回 E_UPSTREAM…`；`TestRealTimeoutTerminatesClient` **0.10s**、`TestRealTimeoutDeadlineAttribution` **0.10s**（若未终止须拖到 5s）。
- **cgroup OOM**：`真实 cgroup OOM 证据：unit=kore-dbm-cg-oom-… memory.max=33554432 memory.swap.max=0 …`；`TestRealCgroupOOMNoSilentSuccess` **0.10s**、`TestRealCgroupOOMPidKilledBySignal` **0.16s**。
- **容器停机**：`TestRealContainerStopReadableFailure` **13.86s**（真实 `mysql:8`），为总耗时主项。

### 4.2 redis：默认 skip + 真跑（1s timeout / cgroup OOM）

cwd=`kore-plugin-redis`；同一 Go 缓存。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（门控关闭） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | **8 PASS / 7 SKIP / 0 FAIL**，`ok … 0.006s`；`[SKIP]` 带 `KORE_REAL_FAULT=""` 原因 |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v -timeout 180s ./tests/fault/...` | **0** | **14 PASS / 2 SKIP / 0 FAIL**，`ok … 1.727s` |

真实故障证据（原文摘要）：

- **真实超时（生产 1s 契约）**：`真实超时证据：慢上游真实子进程 pid=538115，读完 INFO 后延迟 5s 回复；生产 timeout_s=1s 在 1.001s 到点返回 E_UPSTREAM（"…i/o timeout"）；返回时上游仍存活且未回复…`；`TestRealTimeoutReadableFailure` **1.02s**。
- **真实 cgroup OOM**：`scope kore-redis-cg-… memory.max=33554432 memory.swap.max=0；替身 pid=537748 在 128 MiB 分配时被内核 SIGKILL；生产 redis.info 在 13ms 返回 E_UPSTREAM（"INFO 失败: EOF"）；transient scope 无残留；kill(pid,0)=ESRCH`；`TestRealCgroupOOMReadableFailure` **0.09s**。
- **2 个 SKIP 不是真实故障用例**：`TestRealFaultRespStubProcess` / `TestRealSlowUpstreamStubProcess` 是子进程替身入口（原文「本用例仅作为…替身；普通 go test 不执行」），不计入真实覆盖缺失。

### 4.3 db-postgres：默认 skip + 真跑（cgroup psql / pg_dump）

cwd=`kore-plugin-db-postgres`；同一 Go 缓存。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（门控关闭） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | **7 PASS / 5 SKIP / 0 FAIL**，`ok … 2.017s`；skip 原文含 `KORE_REAL_FAULT=""` |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v -timeout 180s ./tests/fault/...` | **0** | **12 PASS / 0 SKIP / 0 FAIL**，`ok … 3.935s` |

真实故障证据（原文摘要）：

- **psql 路径**：`scope … kore-pg-cgroup-psql-… memory.max=33554432 memory.swap.max=0；hog pid=538973 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；db-postgres.query 返回 E_UPSTREAM（"psql 失败: Killed"）；结果体为空；scope 无残留`；用例 **0.10s**。
- **pg_dump 路径**：`scope … kore-pg-cgroup-pgdump-…；hog pid=538991 被 SIGKILL（退出状态 137，oom=1 oom_kill=1）；db-postgres.backup 返回 E_UPSTREAM（"psql 失败: Killed"）；半成品已删除、目录零残留；scope 无残留`；用例 **0.07s**。
- 跑后 `docker ps -a` 中 `kore-pg*` 残留 **0**；三仓 `git status --porcelain` 均为 **0**。

### 4.4 pending：20 条 / 三行更新 / 其它 17 行未变

| 校验项 | 结果 | 证据 |
| --- | --- | --- |
| 总行数 | **39 行**（19 注释/空行 + 20 数据行） | `wc -l`；数据行过滤计数 20 |
| id 唯一 | **20/20** | Python 断言：`unique ids 20` |
| 四字段 | 20 行全部 `id|日期|期限|理由` 且理由非空、无多余 `|` | `all 4 fields True` |
| 变更范围 | 仅第 **24 / 25 / 32** 行（db-mysql / db-postgres / redis） | 与 `954c14c^` 逐行比对，`changed line numbers: [24, 25, 32]` |
| diff 规模 | **3 行 `-` / 3 行 `+`** | `git diff 954c14c^ 954c14c -- scripts/fault-synthetic-pending.txt` 计数均为 3 |
| 其它 17 行 | **逐字未变** | 39↔39 行逐行比对仅 3 行不同 |
| 三行理由 | 与 `fault-pending-r16.md` §2 落库原文**逐字一致** | `db-mysql / db-postgres / redis report==current: True` |
| 工作区漂移 | 当前文件与 `954c14c` **无差异** | `git diff 954c14c -- <file>` 为空 |
| 期限 | 20 条全部 `v1.1`；均仍在清单（WARN，不是放行） | pending 清单与 presets 回显一致 |

### 4.5 presets：8 / 20 / 0（双证据）

| 入口 | 结果 |
| --- | --- |
| `make check` 第 15 段 | `8 pass, 20 warn, 0 fail`；判据② 23/23（32.9s）、判据① 23/23（33.9s） |
| 独立 `bash scripts/presets-check.sh` | **rc=0 / 50s**；`8 pass, 20 warn, 0 fail`；判据② 23/23（24.5s）、判据① 23/23（25.2s） |
| `scripts/depth-level-pending.txt` | 0 条数据行（当前 0 条不一致） |
| `scripts/boundary-pending.txt` | 0 条数据行（清单为空） |

### 4.6 残留检查（测试是否真的收干净）

| 项 | 结果 |
| --- | --- |
| docker `kore-*` 残留 | **0** |
| tmpfs `kore-*` 挂载残留 | **0** |
| 本轮真实用例的 systemd scope（`kore-pg-cgroup-*` / `kore-redis-cg-*` / `kore-dbm-cg-*`） | **0**（逐条断言 `LoadState=not-found` 生效） |
| 其它 failed scope | **2 个本轮前遗留**：`kore-pg-oomA2-163617.scope` / `kore-pg-oomB2-163617.scope`（08:36:31 创建、Result=oom-kill，非本轮产物；本轮未清理，不冒充 PASS） |
| 三仓工作树 | db-mysql / redis / db-postgres 均 **0** |

---

## 5. 跨仓对账

### 5.1 kore 窗口 `002703a..HEAD`

| 项 | 值 |
| --- | --- |
| 提交数 | **14**（`git rev-list --count 002703a..HEAD`） |
| 分支 / HEAD | `main` / `db1ce046b59abd690869d98f6b374ea5297c5908` |
| tracked 状态 | **0** |
| untracked | **51**（`dist/`、`data/`、`.agents/verify/` 报告与截图、`.agents/.agents/`；均为既有/本轮报告面） |
| 提交清单（新→旧） | `db1ce04` pending 报告；`954c14c` pending 三行更新；`f0e30f6` db-mysql 报告；`681b0b5` pg 报告回填 sha；`8cf0bb1` db-postgres cgroup 报告；`75d4dc5` redis 报告补录门禁实跑；`440c484` redis 报告回填 sha；`88ce0a9` redis 报告；`4cdef27` Round 15 报告；`05f6add` kore-dist 表述修正；`253f169` kore-dist 回填；`21145b0` 0.1.15 资产与 release.sh；`0c33ddc` pg-real 回填；`963008e` pg-real 报告 |

### 5.2 三仓实现提交（与报告对账）

| 仓 | HEAD / 提交 | 父提交 | 改动 | 工作树 |
| --- | --- | --- | --- | --- |
| `kore-plugin-db-mysql` | `b5870c29d70a59d20f7a7044da22670624611ae0`（`b5870c2`）`[agent:dbm-timeout-cg] test(db-mysql): 补真实 100ms 超时与 cgroup OOM…` | `b5d7c73` | 4 files, **+511 / −3**（`tests/fault/**`） | 0 |
| `kore-plugin-redis` | `13d25b9ea4b301055c90114fbe21ac7c11b1ba0a`（`13d25b9`）`[agent:redis-timeout-cg] test(fault): 补真实超时与真实 cgroup OOM…` | `71156f2` | 2 files, **+532**（`tests/fault/**`） | 0 |
| `kore-plugin-db-postgres` | `e743fe4e54953cc7c488ef30d7fd7467c1f52e39`（`e743fe4`）`[agent:pg-cgroup] test(db-postgres): 补真实 cgroup OOM 故障注入（psql/pg_dump）` | `0a6a525` | 2 files, **+402 / −3**（`tests/fault/**`） | 0 |

> 三条 sha / 父提交 / 文件数均与 `dbm-timeout-cg.md`、`redis-timeout-cg.md`、`pg-cgroup.md` 一致；均未 push、未 amend。

### 5.3 其它仓（同窗口）

| 项 | 结果 |
| --- | --- |
| 其余 21 个插件仓 + `kore-plugins` | tracked **0** 改动；HEAD 与 Round 15 报告时一致（除三仓外无新提交） |
| `kore-plugins` | HEAD `2215031`；untracked **2**（`dist/`、`.tmp-validate-out.txt`）；索引 24 插件 / 8 预设 |
| 远端未推（checked-out 分支） | 合计 **243**：kore **222**、kore-plugins **10**、app-deploy 2、backup 1、echo 5、firewall 1、runtime-python 2；其余 19 仓未配置 upstream（不计） |
| 远端未推（全部分支 `--branches --not --remotes`） | 合计 **332** |

### 5.4 发布链现场（P1 证据）

| 探测 | 结果 |
| --- | --- |
| kore 本地 tag | 最新 `v0.1.13`；**`v0.1.15` / `v0.1.14` 均不存在**（22 个 tag） |
| kore 远端 tag（`git ls-remote --tags origin`） | `v0.1.15` / `v0.1.14` **无匹配** |
| kore release（权威 Gitea `gitea.iouf.cn` API） | `v0.1.15` **404**、`v0.1.14` **404** |
| kore release（GitHub API） | `v0.1.15` **404**、`v0.1.14` **404** |
| kore release（Gitee API） | `v0.1.15` **200**、`v0.1.14` **200**（镜像侧已有；不替代权威 Gitea / GitHub） |
| 索引 24 个 `download_url` | **15 可达**（GitHub 302 跳转，未跟随）+ **9 个 404**：`site` `ssh-guard` `dns` `runtime-node` `runtime-python` `db-mysql` `db-postgres` `waf` `container` |
| kore 0.1.15 资产 | `dist/kore-0.1.15.tar.gz` 存在，**5,194,805 B**，sha `b525448f39e3a5a4…`；release notes sha `73ca580e8b67ab9a…` |
| 目标 tag 本地存在数 | kore `v0.1.15` = 0；waf `v0.9.0` = 0；site `v0.10.2` = 0 |

---

## 6. 未闭环项（本轮如实记录，不冒充闭环）

### 6.1 P1 · 发布链未闭环

- 9 个索引包 `download_url` 404（名单见 §5.4）；kore `v0.1.15`/`v0.1.14` 的权威 Gitea 与 GitHub release 均 404。
- 本地目标 tag 未创建、origin 远端 tag 不存在；`release.sh --dry-run` 的零写入只证明预演安全，不等于真实发布。
- 243 条 checked-out 分支提交未推（全部分支口径 332 条）。
- **判定**：代码/构建/包资产可复现，但「已发布」不成立。

### 6.2 P2 · 20 条合成故障债（v1.1）

- `scripts/fault-synthetic-pending.txt` 数据行 **20**，`make presets-check` 仍报 **20 WARN**。
- 三行本轮只更新理由（db-mysql / db-postgres / redis 四类已转真，残留方法级 `NewFaultError` 矩阵如实披露）；其余 17 行未变。
- WARN 是**带期限债务登记**，不是放行；移出清单即转硬判据（ADR-0072 §1.3），当前不具备移除条件。

### 6.3 P2 · G14 ssh-guard 真写宿主待授权

- `docs/PARITY-GAP.md:88`：`apply-hardening` / `rollback-hardening` 已有隔离验收（C12），真写宿主 `/etc/ssh` + reload **未执行**，状态「受阻：等用户授权后跑一次，不自动执行」。
- 本轮未改、未执行宿主写操作。

### 6.4 P2 · SDK `pkg/pluginapi/v0.5.0` 未打 tag

- 本地 SDK tag 最新为 `pkg/pluginapi/v0.4.0`；`v0.5.0` 不存在；`git ls-remote --tags origin refs/tags/pkg/pluginapi/v0.5.0` 无匹配。
- `docs/RELEASE-NOTES-0.1.15.md:98` §7：导出面本版有新增（三个策略常量、`ValidateNginxVHostV2Fragment`、`MaxRootActions=20`），应由发版人裁决是否补 `pkg/pluginapi/v0.5.0` 并做干净目录消费验证；本轮不代打。

### 6.5 P3 · logs `v0.5.5` 落后 HEAD 11 提交

- `git -C kore-plugin-logs rev-list --count v0.5.5..HEAD` = **11**；与 Round 13–15 报告同项，未变化。

---

## 7. 分级汇总

| 分级 | 数量 | 条目 | 本轮处置 |
| --- | ---: | --- | --- |
| **P0** | 0 | — | — |
| **P1** | 1 | 发布链未闭环（9 包 404 / kore release 404 / 目标 tag 缺失 / 243 条未推） | 只取证，未 push / 未 tag / 未建 release |
| **P2** | 3 | 20 条合成故障债；G14 真写宿主待授权；SDK `v0.5.0` 未打 tag | 只记录；本卡写域不含 |
| **P3** | 5 | logs tag 落后 11 提交；2 个遗留 failed scope；kore 51 / 索引仓 2 个 untracked；既有 WARN；段级退出码为聚合推导 | 只记录；不清理他人资产 |

---

## 8. 诚实边界（不藏）

1. **段级退出码是聚合推导**：`make check` 单条 recipe 不逐段 `exit`；本轮依据「0 行 `[FAIL]` + 末行 `[OK] 门禁全部通过` + 整体 rc=0」判定 21/21，逐段耗时来自行首时间戳差分（±1s）。
2. **`make check` 用冷缓存**：本轮 `GOCACHE=/tmp/gocache-r15b` 首次构建，328s 与 Round 15 的 329.8s 基本一致；第 19 段 80s（热态基线约 52s），属冷缓存正常波动。
3. **真跑各只跑 1 轮**：三仓 `KORE_REAL_FAULT=1` 各跑 1 次，未做 10 轮稳定性压测；容器停机耗时波动（db-mysql 13.86s）会带动总耗时，不影响 PASS 判定。
4. **redis 2 个 SKIP 不是缺口**：`TestRealFaultRespStubProcess` / `TestRealSlowUpstreamStubProcess` 是替身入口，原文声明「普通 go test 不执行」；默认门控的 SKIP 一律未计为通过。
5. **HTTP 探测口径**：24 个 `download_url` 用 `curl -I` 探测，302 计为「可达（未跟随跳转）」，404 为确定缺失；未下载包体、未校验内容。
6. **release 探测只验 API 状态码**：Gitea `gitea.iouf.cn`、GitHub API 404 未再逐页复核资产内容；Gitee 200 只说明镜像侧存在，未验证其资产与 index 账本一致。
7. **tag 探测以本地 + `git ls-remote origin` 为准**：未逐一探测 github/gitee 的 tag 引用；本地目标 tag 确实不存在，远端 `origin` 无匹配。
8. **本轮未改运行态**：未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`；未起隔离实例、未触碰 8787 主实例；真实故障用例使用各自独立 scope / 容器，跑后自清理（遗留 2 个 failed scope 为 08:36 旧物）。
9. **未修改评分资产**：只执行既有 `tests/fault/**` 与门禁脚本，未改 test / eval / 门禁 / 评分器；未用「改测试/放宽判据」换取绿色。
10. **提交边界**：只提交本文件，未 push / 未 amend / 未 `git add .`；本文件 sha 见 `git log -1 --format=%H -- .agents/verify/round15-final-gate-b.md`。

---

## 9. 命令与退出码总表（可复现）

| # | 命令（cwd） | 退出码 |
| ---: | --- | ---: |
| 1 | `GOCACHE=/tmp/gocache-r15b GOTMPDIR=/tmp/gotmp-r15b GOWORK=off make check`（kore） | **0**（328s） |
| 2 | `bash scripts/docs-check.sh`（kore） | **0** |
| 3 | `bash scripts/store-check.sh`（kore） | **0** |
| 4 | `bash scripts/copy-consistency-check.sh`（kore） | **0** |
| 5 | `bash scripts/presets-check.sh`（kore） | **0**（50s，8/20/0） |
| 6 | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...`（db-mysql） | **0**（9 PASS / 8 SKIP） |
| 7 | `KORE_REAL_FAULT=1 go test -count=1 -v -timeout 180s ./tests/fault/...`（db-mysql） | **0**（17 PASS / 0 SKIP） |
| 8 | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...`（redis） | **0**（8 PASS / 7 SKIP） |
| 9 | `KORE_REAL_FAULT=1 go test -count=1 -v -timeout 180s ./tests/fault/...`（redis） | **0**（14 PASS / 2 SKIP） |
| 10 | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...`（db-postgres） | **0**（7 PASS / 5 SKIP） |
| 11 | `KORE_REAL_FAULT=1 go test -count=1 -v -timeout 180s ./tests/fault/...`（db-postgres） | **0**（12 PASS / 0 SKIP） |
| 12 | `git diff 954c14c^ 954c14c -- scripts/fault-synthetic-pending.txt`（kore） | 0（3 `-` / 3 `+`，非门禁） |

---

## 10. 提交

| # | 提交 | 内容 |
| --- | --- | --- |
| 1 | 本文件提交（`git log -1 --format=%H -- .agents/verify/round15-final-gate-b.md`） | 仅 `.agents/verify/round15-final-gate-b.md`；未 push / 未 amend / 未 `git add .` |

- 提交后 `git show --stat` 应仅本文件；`git status --porcelain --untracked-files=no` 仍为 0（除本文件已入库）。
- 本轮未改任何插件仓、未改 pending、未改 tests / scripts / docs 其它文件。
