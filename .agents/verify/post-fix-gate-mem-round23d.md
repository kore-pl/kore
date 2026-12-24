# 修复后全量门禁 + 空载 RSS 复测（round 23d）

- 日期：2026-12-10（Asia/Shanghai）
- 角色：verifier 子 agent `post-fix-gate`，独立于实现者 `fd-hygiene-fix`；本报告全部数字来自本轮亲自执行的命令，不引用实现者结论
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`，内核仓 `kore/`
- 代码基线：`kore` HEAD `8a7a303`（`fix(core/fd): 只关闭无 CLOEXEC 的继承 fd，避免误关 runtime netpoll`）
- 被测二进制：`kore/.tmp/kore-post-fix/kored-fixed`，14,721,186 B，sha256 `c2b8d2a8f128ff97c34d46c745ff9a37cc9d594b5c29a56082001d1bbfda4ea0`（`kored 0.1.16`，协议 `kore.plugin.v1`）
- 主机：Linux 7.0.0-44-generic x86_64，24 vCPU，go1.26.8；cgroup v2
- 判据：**红线 16384 KiB（16 MiB）**，**目标 8192 KiB（8 MiB）**；余量 = 16384 − 实测中位（正 = 低于红线）
- 写域：本报告 + `kore/.tmp/kore-post-fix/**`；未改代码、未提交、未推送；未碰 8787 运行态（`.kore-local*`、`kore.service`、`bin/kored`）
- 未跑 `KORE_REAL_FAULT`；未打印任何凭据；所有 go 命令使用 `GOCACHE=kore/.tmp/gocache-deps-container`

## 0. 结论摘要

1. **`make check` 退出码 2（`make: *** [Makefile:530：check] 错误 1`）**。21 段中唯一的**阻断级**失败是第 18 段 `race 门禁`：`kore-plugin-container` 的 `make race` 未通过。原文是 Go module cache 只读（`read-only file system`），不是数据竞争、不是编译错误、不是超时；同段其余 26/27 仓 `-race` 真跑通过。**定性：环境性失败，非代码失败。**
2. 第 20 段 `usability-check` 是 **WARN 级**（不置 `fail=1`），脚本自报 3 处新违规；日志里逐条可见的是 A1 `container`（同一只读 module cache 原因）与 A1 `waf`（该插件自己的 e2e 测试失败）。
3. **修复后 11 次启动全部成功、零 netpoll fatal**：默认 3/3、`GOMEMLIMIT=8MiB` 3/3、`GOGC=30` 3/3、`GOMEMLIMIT=64MiB` 2/2。历史上 `GOMEMLIMIT=8MiB` 是 0/27、`GOGC=30` 是 3/23（见 §4 的既有 A/B 采样），本轮无一次重试。
4. **稳健低于红线**：本轮 3 次全部 < 16384 的只有 `GOMEMLIMIT=8MiB`（最差 15804，余量 +580 KiB）与 `GOGC=30`（最差 16130，余量 +254 KiB）。默认档与 `GOMEMLIMIT=64MiB` 各出现一次越线（16816 / 16624）。
5. **没有任何配置达到 ≥1024 KiB 余量**：本轮全部 11 次里最好的单次是 15676（余量 +708），即使按最好一次也不够 1024；按「各配置最差一次」算是 +580。
6. **8 MiB 目标仍不可达**：最好一次 15676，距 8192 差 7484 KiB。其中仅 `RssFile`（文件页）一项 9784–10040 KiB 就已超过 8192，最好的那次 `RssFile=9976` 也超目标 1784 KiB。GC 旋钮只动 `RssAnon`（5652–6904），无法把总 RSS 压到目标。

## 1. 命令与退出码

| # | 命令（要点） | 退出码 | 证据 |
| --- | --- | --- | --- |
| 1 | `cd kore && GOCACHE=$PWD/.tmp/gocache-deps-container make check` | **2**（make 错误 1） | 全文 `.tmp/kore-post-fix/make-check.log`（840 行，19:41:33 → 19:50:42） |
| 2 | `GOCACHE=… CGO_ENABLED=0 GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.16" -o .tmp/kore-post-fix/kored-fixed ./cmd/kored` | 0 | `BUILD_EXIT:0`；`kored-fixed version` → `kored 0.1.16 / 协议 kore.plugin.v1` |
| 3 | `sha256sum .tmp/kore-post-fix/kored-fixed` | 0 | `c2b8d2a8f128ff97c34d46c745ff9a37cc9d594b5c29a56082001d1bbfda4ea0` |
| 4 | `.tmp/kore-post-fix/run-fixed.sh <label> <port> [GOGC=… / GOMEMLIMIT=…]` × 11（每次 = 引导 + 启动 + healthz + 稳定 5s + 60 点 × 1s + 停止 + 端口释放） | 11×0 | 各 label 目录的 `samples.txt` / `stats.txt` / `status-pre.txt` / `status-post.txt` / `serve.out` |

> 按约束，第 1 条失败后**没有重试同一命令**。第 18 段的定性来自日志原文与 Go module cache 的只读事实，见 §2.2。

## 2. `make check` 21 段结果

### 2.1 分段表

| # | 段 | 结果 | 备注（原文摘要） |
| --- | --- | --- | --- |
| 1 | docs-check | PASS（1 WARN） | `docs-check: 5 pass, 1 warn, 0 fail`；11 份文档行数越界（WARN 不阻断） |
| 2 | 依赖白名单 + 兼容基线（参数文本层） | PASS | 第三方依赖 2/3（bbolt、yaml.v3）；同仓 pluginapi `replace => ./pkg/pluginapi` |
| 3 | 薄壳边界 | PASS | `[OK] 薄壳边界通过` |
| 4 | repo-check（跨仓库边界） | PASS | 无插件代码 / import / 索引 / submodule |
| 5 | canonical-check（口径唯一性） | PASS | 15 OK / 0 FAIL |
| 6 | log-check（台账，WARN 级） | PASS | 8 OK |
| 7 | wt-check（worktree，WARN 级） | PASS | 4 OK |
| 8 | oss-check（开源资产） | PASS | `8 pass, 0 warn, 0 fail` |
| 9 | case-check（大小写） | PASS（1 WARN） | `30 pass, 1 warn, 0 fail`（2 个文档 URL owner 段大写） |
| 10 | frontend 首屏体积 | PASS | 首屏 88385 B ≤ 基线+5%；i18n 3028 B ≤ 3072 B |
| 11 | 零侵入门禁（ADR-0023） | PASS | `17 pass, 2 info, 0 fail` |
| 12 | secret-check（G-30） | PASS（5 WARN） | `0 FAIL / 56 处匹配`，5 处为 grep 正则片段 |
| 13 | 插件仓开源资产 | PASS | `28 pass / 0 warn / 0 fail` |
| 14 | store-check（G-17，WARN 级） | PASS（WARN 级） | 27 OK / 28 WARN / 2 SKIP；不阻断 |
| 15 | presets-check（G-18，阻断级） | PASS | `8 pass / 21 warn / 0 fail` |
| 16 | 公钥单一真源 + market 派生一致 | PASS | 公钥一致；`market/plugins.js` 与索引逐字节一致（27 插件） |
| 17 | 交叉编译（G-16，阻断级） | PASS | `[OK] 全仓交叉编译五目标全通过（exit 0，耗时 18557ms）` |
| 18 | race 门禁（第 18 段） | **FAIL（阻断）** | `kore-plugin-container: make race 未通过`；26/27 仓通过 |
| 19 | 全仓 `-race`（阻断级） | PASS | `[OK] 全仓 -race 通过（17 个包，77s，零 DATA RACE）` |
| 20 | usability-check（WARN 级） | WARN（不阻断） | 自报 3 处新违规；A1 `container` / A1 `waf` 明细见 §2.3 |
| 21 | 嵌套 module `pkg/pluginapi` 全量 `-race` | PASS | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` |

### 2.2 阻断失败原文（第 18 段，`kore-plugin-container`）

~~~text
[RUN ] kore-plugin-container: make race（5 个边界测试文件，-race 真跑）
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
go: downloading github.com/pengtang1024/kore/pkg/pluginapi v0.6.2
go: writing go.mod cache: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/pkg/pluginapi/@v/v0.6.2.mod273808186.tmp: read-only file system
# github.com/pengtang1024/kore-plugin-container/tests/boundary
internal/containerop/call.go:13:2: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/pkg/pluginapi/@v/v0.6.2.lock: read-only file system
FAIL	github.com/pengtang1024/kore-plugin-container/tests/boundary [setup failed]
FAIL
make[1]: *** [Makefile:119：race] 错误 1
[FAIL] kore-plugin-container: make race 未通过（数据竞争 / 编译 / 超时，见上方原文）
...
[INFO] race 门禁：有边界用例 27 仓 · -race 真跑通过 26 仓
[FAIL] race 门禁未通过
~~~

**定性：环境性失败。** 证据：错误是 `open …/@v/v0.6.2.lock: read-only file system` 与 `writing go.mod cache … read-only file system`，发生在 `[setup failed]`，即依赖解析/下载阶段，测试根本没有被编译执行；同段 26 个仓 `-race` 真跑全绿（其它插件仓同样 `require` pluginapi，只是所需版本已在本地 module cache）。本地 cache 里 pluginapi 只有到 `v0.6.1`，`v0.6.2` 的文件数为 0，所以必须下载并写缓存，而缓存对普通进程只读。本机 `/home/pt/go/pkg/mod` 对普通进程只读是既知环境约束；本会话的权限在启动时固定、无法申请放宽，故按约束不重试。

### 2.3 第 20 段（WARN 级）明细

~~~text
[FAIL] A1 container: ZeroParam 真跑失败: internal/containerop/call.go:13:2: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/pkg/pluginapi/@v/v0.6.2.lock: read-only file system / ...
[FAIL] A1 waf: ZeroParam 真跑失败: FAIL	github.com/pengtang1024/kore-plugin-waf/tests/e2e	0.196s / ok  	github.com/pengtang1024/kore-plugin-waf/tests/fault	0.002s [no tests to run] / FAIL
[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限
[WARN] usability-check 有 3 处新违规（WARN 级不阻断：判据未放宽，单跑 bash scripts/usability-check.sh 为 exit 1；转阻断条件见 .agents/QUALITY-GATES.md §G-33）
~~~

- A1 `container`：同上只读 module cache，环境性。
- A1 `waf`：`tests/e2e` 失败（聚合日志只给 `FAIL … 0.196s`，无失败用例原文）。这是 `kore-plugin-waf` 自己的测试，不在本轮内核写域内，且该段为 WARN 级；**未复跑，未定性为真失败或环境性**（§6）。
- 脚本的汇总计数是 3 处新违规，而日志中逐条 `[FAIL]` 明细只有上面两条（`G-33` 那条是汇总行），计数与明细的对应关系未进一步核对。

## 3. 空载 RSS 复测（修复后二进制）

### 3.1 方法

复用 `kore/.tmp/kore-v10-mem-ab/run-instance.sh` 的做法，改用 `kored-fixed` 与独立目录/端口（`kore/.tmp/kore-post-fix/<label>/`，端口 18981–18991，同一时刻只跑一个实例）：

- 独立 `config.yaml`（独立 `state_dir` / `log_dir` / `run_dir` / `index_dir` / UDS / 端口），index 为空目录 → **不装任何插件**。
- 口令随机生成、写 0600 文件，经 `kored admin-password --set --stdin` 引导；全程未打印，采完删除。
- 启动 `env -i PATH=… HOME=/home/pt LANG=C.UTF-8 <knobs> kored-fixed serve --config …`；等 `/-/healthz` = 200，稳定 5 s，然后每 1 s 采 `ps -o rss=`，共 **60 点**；同时取 `/proc/<pid>/status`（VmRSS / RssAnon / RssFile / Threads）与 `/proc/<pid>/stat` 的 utime+stime 前后差。
- 采完 `SIGTERM`（必要时 `SIGKILL`），每次均确认端口释放。
- **数据口径**：min/max/中位一律先排序再计算（`samples.sorted`）；`stats.txt` 保留为审计记录。

### 3.2 全表（KiB；每次 60/60 点）

| label | 配置 | n | 中位 | min | max | p95 | RssAnon | RssFile | 红线余量 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| postfix-default1 | 默认 | 60 | 16816 | 16792 | 16816 | 16816 | 6904 | 9912 | **−432** |
| postfix-default2 | 默认 | 60 | 15952 | 15936 | 15952 | 15952 | 6168 | 9784 | +432 |
| postfix-default3 | 默认 | 60 | 16100 | 16076 | 16100 | 16100 | 6316 | 9784 | +284 |
| postfix-m8-1 | GOMEMLIMIT=8MiB | 60 | 15796 | 15704 | 15808 | 15808 | 5664 | 10040 | +588 |
| postfix-m8-2 | GOMEMLIMIT=8MiB | 60 | 15676 | 15628 | 15700 | 15700 | 5676 | 9976 | +708 |
| postfix-m8-3 | GOMEMLIMIT=8MiB | 60 | 15804 | 15764 | 15828 | 15828 | 5788 | 9976 | +580 |
| postfix-g30-1 | GOGC=30 | 60 | 16130 | 16124 | 16320 | 16320 | 6352 | 9784 | +254 |
| postfix-g30-2 | GOGC=30 | 60 | 16072 | 16060 | 16080 | 16080 | 6296 | 9784 | +312 |
| postfix-g30-3 | GOGC=30 | 60 | 16104 | 16100 | 16104 | 16104 | 6256 | 9848 | +280 |
| postfix-m64-1 | GOMEMLIMIT=64MiB | 60 | 16232 | 16144 | 16236 | 16236 | 6388 | 9828 | +152 |
| postfix-m64-2 | GOMEMLIMIT=64MiB | 60 | 16624 | 16624 | 16624 | 16624 | 6840 | 9784 | **−240** |

**CPU**：11 次全部 Δticks = 0（CLK_TCK=100）→ 60 s 内 < 10 ms，空闲 CPU ≈ 0%。
**启动**：11/11 healthz=200；对 11 份 `serve.out` 执行 `grep 'fatal error'` → **零命中**（无 netpoll fatal）。

### 3.3 按配置汇总

| 配置 | 次数 | 各次中位 | 最差 | 最好 | 跨运行极差 | 最差余量 | 最好余量 | 3 次全 < 红线 | ≥1024 KiB 余量 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 默认（不传 GC 变量） | 3 | 16816, 15952, 16100 | 16816 | 15952 | 864 | **−432** | +432 | 否 | 否 |
| GOMEMLIMIT=8MiB | 3 | 15796, 15676, 15804 | 15804 | 15676 | 128 | +580 | +708 | **是** | 否 |
| GOGC=30 | 3 | 16130, 16072, 16104 | 16130 | 16072 | 58 | +254 | +312 | **是** | 否 |
| GOMEMLIMIT=64MiB | 2 | 16232, 16624 | 16624 | 16232 | 392 | **−240** | +152 | 否 | 否 |

> 「3 次全 < 红线」只代表本轮样本；跨运行波动最大到 864 KiB（默认档），单次余量小于该波动时不能称为稳健。

## 4. 与修复前历史采样对照

历史数据来自 `.tmp/kore-v10-mem-ab/` 下既有 `samples.txt`（旧 `bin/kored`，sha256 `b2365f42…`），按同样方法重算：

| 配置 | 修复前（旧二进制）中位范围 | 修复前样本数 | 修复后中位范围 | 修复后样本数 |
| --- | --- | --- | --- | --- |
| 默认 | 15480–16628 | 5（含 prior 文档汇总的 baser1/2） | 15952–16816 | 3 |
| GOGC=30 | 15792–16368 | 3（23 次尝试才成功 3 次） | 16072–16130 | 3（3/3 一次成功） |
| GOMEMLIMIT=64MiB | 15844–16092 | 4 | 16232–16624 | 2 |
| GOMEMLIMIT=8MiB | 无数据（27 次全部启动失败） | 0 | 15676–15804 | 3 |
| GOGC=30 + ML=8MiB | 无数据（9 次全部失败） | 0 | （本轮未测） | — |

判读：RSS 量级与修复前同一包络，差异落在跨运行波动内（默认档波动约 0.8–1.1 MiB）。**修复解决的是「激进 GC 下启动崩溃」，不是内存占用**；本轮没有证据表明占用变好或变坏。`GOMEMLIMIT=8MiB` 从「不可测」变为「可测且最低」，是本轮唯一确定的变化。

## 5. 结论：红线余量与 8 MiB 差距构成

1. **红线（16384）余量**：本轮最差的一次是默认档 16816（−432 KiB）；按配置最差一次排序，`GOMEMLIMIT=8MiB` +580 > `GOGC=30` +254 > `GOMEMLIMIT=64MiB` −240 > 默认 −432。**没有任何配置的最差一次达到 ≥1024 KiB 余量**，也没有任何单次达到（最好 15676，+708）。
2. **能否稳健低于红线**：本轮只有 `GOMEMLIMIT=8MiB` 与 `GOGC=30` 的 3 次全部低于红线；考虑跨运行波动，前者（极差 128 KiB、最差余量 580 KiB）是本轮最可信的档位，仍不足以宣称「≥1 MiB 余量」。
3. **8 MiB 目标差距构成**（以最好一次 `postfix-m8-2`：RSS 15676 = RssFile 9976 + RssAnon 5676 为例）：
   - **二进制 file-backed**：`RssFile` 9976 KiB，单独就是目标的 121.8%，超目标 1784 KiB。它主要是静态单二进制常驻的文本页 + 只读数据页（`.text`/`.rodata`/`.gopclntab`/embed 前端），外加上 state.db 等少量文件映射。
   - **Go 运行时 + 堆**：`RssAnon` 5676 KiB（其中 Go heap、运行时元数据、GC 结构、栈）。在本轮 `GOMEMLIMIT=8MiB` 下它已经压到 5652–5788。
   - 因此差距 **由 file-backed 主导**：即使堆压到 0，仅文件页也超过 8 MiB。GC 调参只能影响那 5.6–6.9 MiB 的 anon 部分，最多把总 RSS 压到约 15.5 MiB 量级，**不可能到 8 MiB**；要到 8 MiB 必须削减二进制驻留（去 embed / 减代码 / 外置资源）或换运行时，属设计/架构层，不是参数层（G-22）。
4. **红线层面**：本轮最差 16816 仍越过 16 MiB。这是既有设计代价（静态单二进制 + embed 前端 + Go 运行时），不是本轮 fd 修复引入的。

## 6. 未验证项

- `KORE_REAL_FAULT`：按约束未跑。
- 第 18 段 `kore-plugin-container` 的 `make race`：因只读 module cache 失败，**未取得「可写缓存下能通过」的证据**；按约束未重试。
- 第 20 段 A1 `waf` 的失败用例原文与根因：聚合日志没有细节，未在该插件仓复跑，**未定性**。
- 主实例（8787，root 进程）自身 RSS：本轮未测（不作为本轮目标）。
- `GOGC=30 + GOMEMLIMIT=8MiB` 组合：任务未要求，本轮未测。
- 「MainPID 不变」：本轮没有在开工前快照 MainPID，只能以 `ExecMainStartTimestamp`（2026-12-09 16:56:29，早于本会话）与 `NRestarts=0` 间接证明未重启；结束时的 MainPID=1898。

## 7. 清理复核

| 项 | 结果 |
| --- | --- |
| 全部采样实例 | 11/11 已在采样脚本内 `SIGTERM`（必要时 `SIGKILL`）并确认端口释放 |
| 端口 18981–18991 | `ss -ltn` 无监听 |
| 残留进程 | `pgrep -a -x kored`（pt 身份）→ 无；主实例以 root 运行，受 hidepid 影响不可见，改用 8787 探活核对 |
| 8787 主实例 | `curl http://127.0.0.1:8787/-/healthz` → **200**；`systemctl show kore.service`：ActiveState=active / SubState=running / **MainPID=1898** / **NRestarts=0** / ExecMainStartTimestamp=2026-12-09 16:56:29 CST |
| `bin/kored` | 未改动：sha256 `b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88`，mtime 仍为 Dec 8 17:53 |
| `.kore-local*` | 未改动：`.kore-local.yaml` 2026-11-25 20:15、`.kore-local-state` 2026-11-23 20:08、`.kore-local-run` 2026-12-09 16:56（服务启动时间，非本轮） |
| 一次性脚本 / 口令 | `run-fixed.sh` 已删除；11 份 `pw` 已在各次采样结束时删除；`config.yaml` / `state` / `run` / `index` / `log` 已删除（config 含引导后的口令哈希） |
| 保留的审计数据 | 各 label 的 `samples.txt` / `samples.sorted` / `stats.txt` / `status-pre.txt` / `status-post.txt` / `serve.out` / `bootstrap.out`；`make-check.log`；`kored-fixed` |
| 仓库改动 | `git status` 中 tracked 修改数 = 0（`make check` 只重生成 gitignored 的 `web/dist` 与 `bin/kored-*` 交叉产物；`bin/kored` 未变） |
