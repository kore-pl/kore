# Round 17 最终门禁 · 独立验收报告（task-140 / final-gate-r17）

> 状态：verified（独立 verifier，非本轮任一 implementer）· 归属：`[agent:final-gate-r17]`（task-140）· 更新：2026-12-01 10:25 +08 · 里程碑：M5
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD 均为 `be8e9544898eebaa9e24333ac3be8b303f5090dc`（前后未变）
> 依据：用户级 `AGENTS.md` §0 + 本仓硬门禁 G-01…G-33 + 四份本轮报告（`redis-doc.md` / `appd-real.md` / `container-real.md` / `fault-pending-r17.md`，只作对照，不替代复跑）
> 执行契约：只认命令 + 退出码；独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产；只提交本文件；不 push / 不 amend / 不 `git add .`。

## 0. 总评

**代码、门禁、回归面 PASS；发布链仍未闭环（P1），另有 5 项 P2、4 项 P3。**

- `make check` **21/21 段执行、整体退出码 0**，全日志 **0 行 `[FAIL]`**，末行 `[OK] 门禁全部通过`；墙钟 **330s**（10:10:15 – 10:15:45 +08；逐段耗时合计 329.2s）；起止 HEAD 均为 `be8e954`，期间 tracked 工作树 0 改动。
- 重点 **第 14 段 store-check**：`24 pass, 0 fail, 0 warn`；DIST **241 一致 / 0 缺件 / 27 索引未收录**；**redis 的 3 条 `DOC_VERSION_DRIFT` 已清零**（本轮 `1f5a59a` 的实际效果）。
- 重点 **第 15 段 presets-check**：`8 pass, 20 warn, 0 fail`；`depth_level` 不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；判据② 实跑 **23/23 PASS（33.2s）**、判据① 实跑 **23/23 PASS（34.1s）**；WARN 回显中 app-deploy / container 两行理由已是本轮新文本。
- 独立门禁 **9 条 ×（`--self-test` + 实跑）= 18/18 `rc=0`**。
- 回归：redis 文档引用 0.6.1 → 0 处、0.6.2 → 3 处，store 0 warn；app-deploy 默认 **12 PASS / 4 SKIP / 0 FAIL（rc=0）**、`KORE_REAL_FAULT=1` **16 PASS / 0 SKIP / 0 FAIL（rc=0）**；container 默认 **6 PASS / 3 SKIP / 0 FAIL（rc=0）**、真跑 **9 PASS / 0 SKIP / 0 FAIL（rc=0，11.0s）**。
- pending：**39 行 / 数据行 20 / id 唯一 20 / 四段格式 0 违例**；`00e4f26` 精确 2 增 2 删，只动 app-deploy 第 20 行与 container 第 22 行，**其余 18 行逐字未变**；当前工作区 blob 与 `00e4f26` diff=0；presets **8 pass / 20 warn / 0 fail**。
- 跨仓：kore `058fce6..HEAD` **5 条提交**、tracked 0 / untracked 52；redis `1f5a59a`、app-deploy `411beed`、container `31e1b18` 与任务卡一致；其余 21 个插件仓 tracked 0 / untracked 0。
- 未闭环：发布链（**10/24** 索引包 `download_url` 404，含 redis 0.6.2；kore `v0.1.15`/`v0.1.14` release 404；本地/远端 tag 均止于 `v0.1.13`；kore main 领先 origin **234**）；container classify 缺口；app-deploy ENOSPC→`E_INVALID`；20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：10/24 索引包 404（含 redis 0.6.2）+ kore `v0.1.15`/`v0.1.14` release 404 + tag 缺失 + 234 条未推提交（§6.1） |
| P2 | 5 | 20 条合成故障债（v1.1）；container classify 缺口（docker 29 新文案落 `E_UPSTREAM`）；app-deploy ENOSPC 映射 `E_INVALID`；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag（§6.2–6.6） |
| P3 | 4 | kore 52 / kore-plugins 2 个 untracked；既有 WARN（docs 1 / case 1 / secret 5 / usability 502+195）；段级退出码为聚合推导；404 探测为时间点结论（§6.7） |

**一句话结论**：**代码与门禁面可以签收（`make check` 21/21 全绿 + 9 门禁 18/18 rc=0 + app-deploy/container 真实故障注入全绿 + pending 两行精确更新 + redis 文档漂移清零），但发布链 10 个包 404 / kore release 与 tag 缺失 / 234 条未推提交仍未闭环，本轮不能对外宣称已发布。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gotmp-r17final && cd kore && GOCACHE=/tmp/gocache-r17final GOTMPDIR=/tmp/gotmp-r17final make check`（仓库无 `go.work`，未注入 `GOWORK`） |
| 最终退出码 | **0**（`MAKE_PIPE_EXIT 0`；末行 `[OK] 门禁全部通过`） |
| 耗时 | **330s** 墙钟（10:10:15 – 10:15:45 +08；逐段合计 **329.2s**，与上一轮 330s 同量级；GOCACHE 为新建冷缓存） |
| 起始 HEAD | `be8e9544898eebaa9e24333ac3be8b303f5090dc`（main） |
| 结束 HEAD | `be8e9544898eebaa9e24333ac3be8b303f5090dc`（未变） |
| 工作树前后 | tracked 改动 **0 / 0**、暂存 **0 / 0**、untracked **52 / 52**；HEAD 未移动；无 `.zero-intrusion-tmp.*` / `.verify-gocache-*` 残留 |
| 工具链 | `go version go1.26.8 linux/amd64`；systemd 259（259.9-0ubuntu0.1）；Docker 29.7.2；内核 `7.0.0-44-generic`；24 vCPU |
| 并发状态 | `make check` 全程与结束后复查 HEAD 未变；其它仓 tracked 改动 0 |

> **段级退出码口径（诚实边界）**：`make check` 是**单条 shell recipe** 聚合 21 段，段内不产生独立进程退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 计数 **0**、整体 `rc=0`，故判定 21/21 段通过；下表「结果」为逐段原文判定，不是独立进程 rc。可单跑的 9 条门禁已在 §3 给出独立 `rc`，回归命令在 §4 给出独立 `rc`。

---

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；**1744 条相对链接全部可达**；WARN = 11 份文档行数越界（既有） | 11.4s | 通过（1 WARN） |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方 **2/3**（bbolt、yaml.v3） | 0.0s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）` | 0.3s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 0.1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0.2s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | 0.0s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | 0.0s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT / 根文档 / CI / 无占位符 / 协议头） | 1.4s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`；1 WARN = 2 个 URL owner 段含大写（既有） | 43.4s | 通过（1 WARN） |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **84974 B / 307200 B**（余量 222226）；**无 ≥5% 漂移**；i18n 增量 2941 B / 3072 B | 0.0s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 0600 状态文件 / 账本回滚全过 | 9.5s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则模式片段，非凭据） | 0.0s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3.4s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`**；`DIST 检查: 241 一致 / 0 缺件跳过 / 27 索引未收录跳过`；**无 redis `DOC_VERSION_DRIFT`** | 0.3s | **通过** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 不一致 **0**；production **23/23**；判据② 实跑 **PASS 23 / 0（33.2s）**；判据① 实跑 **PASS 23 / 0（34.1s）** | 67.5s | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 0.0s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64（`exit 0，耗时 16648ms`） | 16.6s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → SKIP；`有边界用例 24 仓 · -race 真跑通过 24 仓` | 84.0s | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，80s，零 DATA RACE）` | 80.1s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 10.0s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `[OK] 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1.0s | 通过 |

**汇总**：21/21 段执行完毕；`[FAIL]` 行 **0**；分段合计 **329.2s** ≈ 墙钟 330s；聚合退出码 **0**。

### 2.1 重点第 14 段（store-check）展开

- 24 仓逐仓 `[OK]`，含 `[OK] kore-plugin-redis (desc-source: name)`；redis 本地 dist sha/大小与索引记录一致（DIST 241 一致）。
- 全局 **0 WARN**：上一轮 3 条 `DOC_VERSION_DRIFT redis info=0.6.2 doc=0.6.1` 已因 `1f5a59a` 同步 README/CONTRIBUTING 而清零；本轮独立实跑复现 `24 pass, 0 fail, 0 warn`（§3 #6、§4.1）。
- 判读：这是**本轮相对 Round 16 的实际收敛项**，不是门禁放宽——store-check 判据文本未改，0 warn 来自 3 处 0.6.1 引用被改为 0.6.2。

### 2.2 重点第 15 段（presets-check）展开

| 判据 | 本轮原文 | 判读 |
| --- | --- | --- |
| 汇总 | `presets-check: 8 pass, 20 warn, 0 fail` | exit 0；WARN 是带期限债务登记，不是放行 |
| 预设解析 | 8 个预设逐项 `[OK]`；`full.json` 21 引用 / 常驻 1 个 = 8 MiB / 包体积 39.74 MiB | 8 个预设全部通过资源与版本区间校验 |
| depth_level | `24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）` | G-20 ① 无新增不一致 |
| production | `23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）` | 20 条债务仍登记在 `scripts/fault-synthetic-pending.txt` |
| 判据② 实跑 | `go test PASS 23 / 不通过 0 · 累计 33.2s` | 真跑，不是静态 |
| 判据① 实跑 | `go test PASS 23 / 不通过 0 · 累计 34.1s` | 真跑，不是静态 |
| app-deploy / container 回显 | WARN 理由含「kill/disk/cgroup 真实注入已落地」「真实注入已补：daemon 不可达…」 | 与 `fault-pending-r17` 落库后的新文本一致（§4.4） |

### 2.3 race 三段（18/19/21）

- 第 18 段：24 仓 boundary `-race` 真跑通过（逐仓 `ok`，含 app-deploy 4.236s、container 1.022s），kore 本仓恒 SKIP（无 `tests/boundary`），接线完整。
- 第 19 段：`GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...` → 17 包 / 80s / 零 DATA RACE。
- 第 21 段：`pkg/pluginapi`（嵌套 module）2 包 / 2s / 零 DATA RACE。

---

## 3. 独立门禁 9 条（逐条退出码）

口径：本仓支持 `--self-test` 的脚本共 10 个，其中 `install-root-once.sh` 是安装器而非门禁；其余 **9 条**逐一跑 `--self-test` 与实跑，各自独立进程取 `rc`。

| # | 门禁 | `--self-test` rc | 实跑 rc | 实跑耗时 | 实跑关键输出 |
| ---: | --- | ---: | ---: | ---: | --- |
| 1 | docs-check | 0 | 0 | 11.7s | `5 pass, 1 warn, 0 fail`；1744 条链接可达；1 WARN = 11 份文档行数越界 |
| 2 | oss-check | 0 | 0 | 1.5s | `8 pass, 0 warn, 0 fail` |
| 3 | case-check | 0 | 0 | 43.6s | `27 pass, 1 warn, 0 fail`（2 个 URL owner 大写，既有） |
| 4 | pubkey-sync-check | 0（3 用例） | 0 | 0.0s | 两端公钥一致 `3e461a07…d2df1c0` |
| 5 | secret-check | 0（6 用例） | 0 | 0.0s | `0 FAIL / 49 处匹配 / 5 WARN`（均为正则模式片段） |
| 6 | store-check | 0（6 用例） | 0 | 0.3s | `24 pass, 0 fail, 0 warn`；DIST 241 一致 |
| 7 | copy-consistency-check | 0（全过） | 0 | 0.1s | `23 pass, 0 warn, 0 skip, 0 fail` |
| 8 | presets-check | 0（`0 fail`） | 0 | 50.2s | `8 pass, 20 warn, 0 fail`；判据①② 23/23 真跑 |
| 9 | usability-check | 0（5 断言） | 0 | 4.9s | `0 pass, 502 warn, 0 fail, 195 unverified` |

**9 条 × 2 = 18 次调用全部 `rc=0`；无 SKIP 兜底、无新增 FAIL。** 9 条均与 `make check` 段存在重叠（copy 经第 5 段规则 6、pubkey 经第 16 段、usability 经第 20 段，其余与同名段对应），独立复跑结论与段内一致。

---

## 4. 回归面

### 4.1 redis（文档版本示例对齐 0.6.2）

| 检查 | 命令 / 证据 | 结果 |
| --- | --- | --- |
| 提交 | `git show --stat 1f5a59a` | CONTRIBUTING.md 4 处（2+/2−）、README.md 2 处（1+/1−），合计 2 files / 3 insertions / 3 deletions |
| 版本真源 | `info.json` / `manifest.json` | 均 `0.6.2` |
| 旧引用 | `grep -rn "redis-0\.6\.1\.tar\.gz" README.md CONTRIBUTING.md` | **0 命中**（上轮 3 处） |
| 新引用 | `grep -rc "redis-0\.6\.2\.tar\.gz" README.md CONTRIBUTING.md` | README 1 / CONTRIBUTING 2 = **3 处** |
| store-check | §3 #6 独立实跑 | `24 pass, 0 fail, 0 warn`；含 `[OK] kore-plugin-redis`，**redis DOC_VERSION_DRIFT 0** |
| 需求判据 | 任务卡「redis 文档 store 0 warn」 | **满足** |

### 4.2 app-deploy（默认 skip + 真跑）

| 运行 | 命令 | rc | 耗时 | 计数（-v 行统计；PASS/SKIP/FAIL 为顶层） | 证据 |
| --- | --- | ---: | ---: | --- | --- |
| 默认 | `GOWORK=off GOCACHE=/tmp/gocache-r17final GOTMPDIR=/tmp/gotmp-r17final go test -count=1 -v ./tests/fault/...` | **0** | 0.1s | RUN 28（含子测试）/ PASS 12 / SKIP 4 / FAIL 0（顶层） | 4 条 `[SKIP] ... KORE_REAL_FAULT=""` 原文逐条打印，`ok … 0.015s` |
| 真跑 | 同上 + `KORE_REAL_FAULT=1` | **0** | 0.2s | RUN 28（含子测试）/ PASS 16 / SKIP 0 / FAIL 0（顶层） | 4 条真实证据全 PASS，`ok … 0.115s` |

真跑关键证据原文（摘录）：

```text
真实 cgroup OOM 证据：memory.max=33554432 memory.swap.max=0；hog pid=… 被 SIGKILL（退出状态 137，memory.events oom=1 oom_kill=1）；app-deploy.list 返回 E_UPSTREAM（"docker 命令失败：Killed"）；结果体为空；scope 无残留
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；app-deploy.upload 返回 E_INVALID（"…no space left on device"）；应用目录未创建、暂存残留 0 项
真实 SIGKILL 证据（方法级）：真实替身 pid=… 被 kill -9；app-deploy.deploy 返回 E_UPSTREAM（"docker 命令失败：signal: killed"）；结果体为空；kill(pid,0)=ESRCH
```

判读：默认 4 SKIP 是**真实用例未运行**，不是通过；`KORE_REAL_FAULT=1` 后 0 SKIP、三条内核/进程事实可核对。与 `appd-real.md` §3 的 28 RUN / 12 PASS / 4 SKIP 与 16 PASS 计数一致。

### 4.3 container（默认 skip + 真跑）

| 运行 | 命令 | rc | 耗时 | 计数（-v 行统计；PASS/SKIP/FAIL 为顶层） | 证据 |
| --- | --- | ---: | ---: | --- | --- |
| 默认 | `GOWORK=off GOCACHE=/tmp/gocache-r17final GOTMPDIR=/tmp/gotmp-r17final go test -count=1 -v ./tests/fault/...` | **0** | 0.1s | RUN 57（含子测试）/ PASS 6 / SKIP 3 / FAIL 0（顶层） | 3 条 `[SKIP] ... KORE_REAL_FAULT=""` 原文逐条打印，`ok … 0.005s` |
| 真跑 | 同上 + `KORE_REAL_FAULT=1` | **0** | 11.0s | RUN 60（含子测试）/ PASS 9 / SKIP 0 / FAIL 0（顶层） | 3 条真实证据全 PASS，`ok … 10.848s` |

真跑关键证据原文（摘录）：

```text
真实容器停机证据：alpine 容器 … 外部 stop 后 health=exited running=false、stats.pids=0；插件 start 后真实 running；插件 stop 后真实 exited
真实 daemon 不可达证据（tcp://127.0.0.1:…）：container.list 返回 E_UNSUPPORTED（"Docker daemon 不可达…"），结果体为空
真实 daemon 不可达证据（陈旧 socket …）：container.images 返回 E_UNSUPPORTED…；缺失 socket：E_UPSTREAM（见 §6.2）
真实 SIGKILL 证据：docker 替身执行后自毁，container.list 返回 E_UPSTREAM（"docker 命令失败：signal: killed"），结果体为空
```

判读：默认 3 SKIP 是真实用例未运行；真跑 10.848s 由 alpine `sleep` 两次 `docker stop` 各等满 5s 宽限解释（`container-real.md` §7 R5 已披露），不是卡死。与 `container-real.md` §4 的 rc=0 一致。

### 4.4 pending 登记（20 条 / 两行新理由 / 其它 18 行未变）

| 校验项 | 结果 | 证据 |
| --- | --- | --- |
| 数据行数 = 20 | ✅ | 39 行文件（19 行注释 + 20 行数据）；`data_rows: 20` |
| id 唯一 | ✅ | `unique_ids: 20` |
| 四段格式（id / 日期 / v1.1 / 理由） | ✅ | `bad_four_segment_rows: []`；`reason_has_pipe: False` |
| 仅两行变化 | ✅ | `changed_rows: [(20,'app-deploy'), (22,'container')]`；`missing_before_ids: []` |
| 其它 18 行逐字不变 | ✅ | `other_18_rows_identical: True (18 rows)`（含行号一致，无增删行） |
| 提交精确性 | ✅ | `00e4f26`：`1 file changed, 2 insertions(+), 2 deletions(-)`，numstat `2 2` |
| 无后续漂移 | ✅ | `git diff 00e4f26 -- scripts/fault-synthetic-pending.txt` 为空；当前 sha256 `842fc675…168390`（与报告 §2 一致） |
| 两行 after 与报告逐字一致 | ✅ | 脚本比对 `fault-pending-r17.md` 的 after 代码块：两条均 `current match index=[1]`（第 2 条候选，即 after） |
| presets 回显 | ✅ | 独立 presets 实跑 WARN 中原样出现 app-deploy / container 新理由（`8 pass, 20 warn, 0 fail`） |
| 登记行未删除 | ✅ | 两行仍为 `v1.1`、登记日期 `2026-12-01`；合成用例未移除（§6.4） |

---

## 5. 跨仓对账

### 5.1 kore（基线 `058fce6`）

- `git rev-list --count 058fce6..HEAD` = **5**：

| sha | 提交 |
| --- | --- |
| `bf5b43f` | `[agent:redis-doc] docs(verify): task-136 redis 文档版本示例对齐 0.6.2 验收报告` |
| `8847a0b` | `[agent:appd-real] docs(verify): task-137 app-deploy 真实故障注入验收报告` |
| `2e81c52` | `[agent:container-real] docs(verify): container 故障转真验收报告` |
| `00e4f26` | `[agent:fault-pending-r17] chore(scripts): app-deploy/container 合成债登记理由按真实注入事实更新`（2+/2-） |
| `be8e954` | `[agent:fault-pending-r17] docs(verify): task-139 两行合成债登记更新验收报告` |

- `git status`：tracked **0**、staged **0**、untracked **52**（24 个 `.agents/verify` 条目 + 26 个 `dist/` 归档 + 1 个 `data/` + 1 个 `.agents/.agents`）；HEAD = `be8e954`。
- 推送：`main...origin/main` = behind 0 / **ahead 234**（未推，P1）。

### 5.2 任务卡目标仓

| 仓 | HEAD | 期望 | 一致 | tracked | untracked | 上游差值（`origin/<branch>`） |
| --- | --- | --- | :---: | ---: | ---: | --- |
| kore | `be8e954` | 起点 HEAD | ✅ | 0 | 52 | origin/main +234 |
| kore-plugin-redis | `1f5a59a` | `1f5a59a` | ✅ | 0 | 0 | origin/develop +6 |
| kore-plugin-app-deploy | `411beed` | `411beed` | ✅ | 0 | 0 | origin/main +3 |
| kore-plugin-container | `31e1b18` | `31e1b18` | ✅ | 0 | 0 | origin/develop +5 |
| kore-plugins | `8ff907a` | 参照 | ✅ | 0 | 2（`.tmp-validate-out.txt`、`dist/`） | origin/main +11 |

### 5.3 其它 21 个插件仓

- 全部 tracked **0 改动**、untracked **0**；HEAD 与任务卡基线一致，未受本轮改动影响：

| 仓 | HEAD | 仓 | HEAD |
| --- | --- | --- | --- |
| backup | `ffd9afa`（origin/main +2） | cron | `7305ee3` |
| db-mysql | `b5870c2` | db-postgres | `e743fe4` |
| discover | `c06da79` | dns | `1a0aa7b` |
| echo | `cf5a2ca`（origin/main +5） | file | `6bec464` |
| firewall | `7614bd3`（origin/main +1） | integrity | `351e89d` |
| logs | `5e47348` | monitor | `633ec11` |
| process | `c50b8e9` | runtime-node | `a526b7b` |
| runtime-php | `ae38b11` | runtime-python | `37e35c3`（origin/main +2） |
| site | `f324352` | ssh-guard | `1555bd8` |
| ssl | `767779f` | terminal | `11db053` |
| waf | `0032c41` | — | — |

- 远程结构：插件仓普遍有 `gitee` / `github` / `origin` 三远端；`develop` 分支未配置 upstream 跟踪的仓，上表不写推送差值（`@{u}` 为空不等于未推送），仅记录已显式测得的 `origin/<branch>` 差值。

---

## 6. 未闭环项（如实记录，不冒充闭环）

### 6.1 P1 · 发布链未闭环

- 索引 **24 条 `download_url` 中 10 条 404**（curl HEAD，2026-12-01 10:12 左右，GitHub release 资产）：

| # | 插件 | 版本 | URL 结果 |
| ---: | --- | --- | --- |
| 1 | site | 0.10.2 | 404 |
| 2 | ssh-guard | 0.6.0 | 404 |
| 3 | dns | 0.5.4 | 404 |
| 4 | runtime-node | 0.4.2 | 404 |
| 5 | runtime-python | 0.5.1 | 404 |
| 6 | db-mysql | 0.6.2 | 404 |
| 7 | db-postgres | 0.6.1 | 404 |
| 8 | **redis** | **0.6.2** | **404** |
| 9 | waf | 0.9.0 | 404 |
| 10 | container | 0.6.2 | 404 |

- 其余 14 条为 200（app-deploy / backup / cron / discover / echo / file / firewall / integrity / logs / monitor / process / runtime-php / ssl / terminal）。
- kore `v0.1.15` / `v0.1.14`：Gitea 与 GitHub release 页面 **均 404**（`v0.1.13` 为 200 对照；探测时间同上）。
- 本地 tag 止于 `v0.1.13`（22 个 tag = 13 个 `v0.1.x` + 9 个 `pkg/pluginapi/*`），远端 `v0.1.*` tag 同样止于 `v0.1.13`；而 `Makefile VERSION = 0.1.15`。
- 未推提交：kore main **+234**；kore-plugins +11；redis +6；container +5；app-deploy +3；backup +2；echo +5；firewall +1；runtime-python +2。
- **判定**：代码/构建/包资产可复现，但「已发布」不成立；与 Round 16 同项，10 个 404 数量未变（redis 0.6.2 仍 404）。

### 6.2 P2 · container classify 缺口（docker 29 新文案）

- 代码事实：`internal/containerop/docker.go:286-288` 的 daemon 不可达分支只匹配 `cannot connect to the docker daemon` / `is the docker daemon running` / `docker daemon is not running`；**未包含 docker 29 的** `failed to connect to the docker API`（对 `internal/containerop/` 全目录 grep 该串：0 命中）。
- 后果链：缺失 unix socket 时 CLI 输出新文案 → `execError` 落默认 `E_UPSTREAM`；`internal/containerop/call.go:365-368` 只在 `E_UNSUPPORTED` 时补 `detail.reason=docker_missing`，故前端拿不到「去启动 docker」的判别字段，只看到通用 upstream 错误。
- 本轮实测证据：`TestRealDockerDaemonUnavailable/unix_socket_missing` 返回 `E_UPSTREAM`（真实日志原文见 §4.3），测试接受 `E_UNSUPPORTED` / `E_UPSTREAM` 两码，缺口未被真实用例掩盖。
- 建议：生产侧把 `failed to connect to the docker api` 加入 daemon 不可达分支；修完后把 `unix_socket_missing` 收紧为硬 `E_UNSUPPORTED`。本卡写域不含生产代码，未改。

### 6.3 P2 · app-deploy ENOSPC 映射 `E_INVALID`（错误码语义）

- 代码事实：`internal/apop/artifact.go:490` 对解压错误统一 `invalid(err.Error())`；ENOSPC 属 I/O/宿主资源失败，语义上更接近 `E_INTERNAL`。
- 本轮实测证据：真实 64 KiB tmpfs 写入 → `app-deploy.upload` 返回 `E_INVALID`（含 `no space left on device`），应用目录未创建、暂存残留 0 项（§4.2）。
- 判读：**消息可读、无半成品**（真实用例已证明）；不足是错误码分类，可能误导前端/上层重试策略。`appd-real.md` §7 第 3 条已如实登记；修码属生产写域，本卡未改。

### 6.4 P2 · 20 条合成故障债（v1.1）

- `scripts/fault-synthetic-pending.txt` 数据行 **20**；`presets-check` 仍报 **20 WARN**。
- 本轮 app-deploy / container 两行只把理由从「四类全合成」更新为「哪些类已真实、哪些仍合成」：app-deploy 残留超时 + 3 方法×四类方法级矩阵；container 残留 timeout/disk/cgroup + 四类方法级矩阵（ENOSPC 无插件自有落盘面）。
- WARN 是**带期限债务登记**，不是放行；移出清单即转硬判据（ADR-0072 §1.3），当前不具备移除条件（合成用例未删、真实类未全覆盖）。

### 6.5 P2 · G14 ssh-guard 真写宿主待授权

- `docs/PARITY-GAP.md:88`：`apply-hardening` / `rollback-hardening` 已交付并有隔离验收，真写宿主 `/etc/ssh` + reload **未执行**；状态「受阻：等用户授权后跑一次，不自动执行」。
- 协议兼容面本轮独立跑 `make version-check` → **rc=0**：`内核 VERSION=0.1.15 覆盖 24 个插件，全部落在 requires_kore 区间内`。
- 本轮未执行宿主写操作、未改该台账行。

### 6.6 P2 · SDK `pkg/pluginapi/v0.5.0` 未打 tag

- 本地 `git tag -l 'pkg/pluginapi/v0.5.0'` = 0；`git ls-remote --tags origin 'pkg/pluginapi/v0.5.0'` = 0；最新 SDK tag 为 `pkg/pluginapi/v0.4.0`。
- kore `VERSION = 0.1.15` 对应 `docs/RELEASE-NOTES-0.1.15.md` 的导出面新增；是否补 tag 与做干净目录消费验证由发版人裁决，本卡不代打。

### 6.7 P3 · 卫生与既有 WARN

- kore 52 个 untracked（24 个 `.agents/verify` 证据条目、26 个 `dist/` 归档、1 个 `data/`、1 个 `.agents/.agents`）；kore-plugins 2 个 untracked（含 `.tmp-validate-out.txt` 临时文件与 `dist/`）——均为既有/他卡产物，本轮不改。
- 既有 WARN：docs 1（11 份行数越界）、case 1（2 个 URL owner 大写）、secret 5（正则模式片段）、usability 502 WARN + 195 unverified（与 Round 16 基线一致）。
- 段级退出码为聚合推导（§1 口径），非逐段独立进程 rc。
- 404 探测结果为 2026-12-01 10:12 左右时间点事实，不对未来发布状态作推断。

---

## 7. 分级汇总

| 级别 | 数量 | 条目 | 处置 |
| --- | ---: | --- | --- |
| P0 | 0 | — | — |
| P1 | 1 | 发布链未闭环（10/24 404 含 redis 0.6.2；kore `v0.1.15`/`v0.1.14` release 404；tag 止于 `v0.1.13`；234 条未推） | 需发版人执行；本轮不代推 |
| P2 | 5 | 20 条合成债；container classify 缺口；app-deploy ENOSPC→`E_INVALID`；G14 真写宿主待授权；SDK v0.5.0 未打 tag | 只记录；本卡写域不含生产代码 / 宿主写 / 发版 |
| P3 | 4 | kore/kore-plugins untracked；既有 WARN 面；段级 rc 口径；404 时间点 | 记录，不阻断 |

---

## 8. 诚实边界

1. **段级退出码**：`make check` 是单条 shell recipe，段内不输出独立 rc；本轮以「全日志 0 `[FAIL]` + 整体 rc=0」判定 21/21 通过；可单跑的 9 条门禁已在 §3 给出独立 rc，回归命令在 §4 给出独立 rc。
2. **默认 skip 不等于通过**：app-deploy 默认 4 SKIP、container 默认 3 SKIP 均明确记录；只有 `KORE_REAL_FAULT=1` 的真实运行计入「真跑」证据。
3. **404 探测**：curl HEAD（GitHub release 资产、Gitea/GitHub release 页面）为时间点结果，仅代表 2026-12-01 10:12 左右；不对未来发布状态作推断。
4. **未运行项**：`make cross-vet`（信息入口，不入第 17 段）、`make budget-check` / `make mem`（资源收口项，不在本卡 21 段口径）、`make release-dry-run`（零写入预演，不替代真实发布）均未跑，不据此下结论。
5. **写域**：本轮只新增本报告；未改 tests / evals / 门禁脚本 / 评分资产 / 插件代码 / 插件仓；未改 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/` 等运行态资产。
6. **对照而非采信**：四份报告只用于核对「声称 vs 实测」，所有结论以本轮命令输出为准；未发现报告与实测不一致（app-deploy / container 计数、pending 两行、redis 3 处引用均逐项对上）。
7. **并发**：`make check` 起止 HEAD 未变；结束后复查 26 仓 tracked 改动均为 0；本报告提交会令 kore HEAD 前移 1（提交内容仅本文件）。

---

## 9. 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round17-final-gate.md`（仅此一个） |
| 提交信息 | `[agent:final-gate-r17] docs(verify): round17 最终门禁独立验收（task-140）` |
| 暂存方式 | 精确路径 `git commit -m "…" -- .agents/verify/round17-final-gate.md`（未 `git add .`） |
| 推送 | **未 push**（按任务卡） |
| 提交后复核 | `git show --stat` 仅含本文件；HEAD 前移 1；未 amend |
| 自引用限制 | 本文件无法写入自身提交 sha，sha 由任务回报给出 |
