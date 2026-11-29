# v0.1.11 性能守护实测（p95 / 吞吐，同口径对比 r48 / r34）

- 编号：r74（性能守护，照 r73 资源守护模式）
- 日期：2026-11-30
- 任务：task-416（owner=perf-guard）
- 被测：当前 HEAD `c6cea2e`（`e880efc` v0.1.11 发版后仅 4 笔文档提交，代码零 diff）
- 基线 A：`.agents/verify/perf-regression-r48.md`（v0.1.4，HEAD `0cfc11f`）
- 基线 B：`.agents/verify/perf-baseline-r34.md`（v0.1.2，HEAD `ecd66ac`）
- 结论：**PASS** — 全端点 p95 ≤ 0.728ms（G-03 50ms 红线余量约 69×），受控 A/B 证伪代码回归，不派优化卡。

## 1. 前置与方法（逐字对齐 r48 §1.1）

| 项 | r48 §1.1 口径 | 本轮 r74 |
| --- | --- | --- |
| 端点集 | `GET /-/healthz`；`GET /api/v1/system/info`（带/不带会话）；`GET /api/v1/auth/session`（带会话）；未带会话 `system/info` 401×50；`POST /api/v1/auth/login`×5 | **完全一致** |
| 测量方法 | Python `http.client`，每请求**新建 TCP 连接**（非 keep-alive），`perf_counter` 包围 request→read（含建连）；稳态序列弃 30 预热；nearest-rank 分位（`ceil(q·n)`，n=200 第 190 位=p95） | **完全一致**（Python 3 内置 http.client） |
| 吞吐 | `GET /-/healthz`，每档独立 3 秒，单/4/8/16 并发，错误=非 200 | **完全一致** |
| 隔离 | 独立 config/state/run/log，`KORE_HOME`/`--config` 指隔离路径；TCP 非 8787（本轮端口 55331；A/B 55333） | **完全一致** |
| 会话凭据 | 首启随机 24 字符口令，仅内存读，经 `admin-password --set --stdin` 写隔离 0600 配置，不进 argv/报告；`must_change_password` 隔离配置内置 false（与 r48 同口径） | **完全一致** |
| 被测二进制 | 当前 HEAD 源码现场编译（仓外 GOCACHE/GOMODCACHE，`GOPROXY=off`），不覆盖宿主 `bin/kored` | **更严格**：同工具链同缓存额外编译 v0.1.4 快照做受控 A/B |

### 1.1 被测二进制身份（sha256 / 体积 / version）

| 项 | 值 |
| --- | --- |
| 现场编译 v0.1.11 sha256 | `471346934cff4407edddf35a71736439248f456c188625adc1843cdc45e90544` |
| 现场编译 v0.1.11 体积 | 13,496,482 B（与宿主 bin/kored 同字节数） |
| `kored version` | `kored 0.1.11` / `协议 kore.plugin.v1` |
| 宿主 `bin/kored` sha256（测前=测后） | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c` |
| 编译命令（exit=0） | `env GOCACHE=$ISO/gocache GOMODCACHE=$ISO/gomodcache GOWORK=off GOPROXY=off GOSUMDB=off CGO_ENABLED=0 GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags='-s -w' -o $ISO/bin/kored ./cmd/kored` |

> 现场 sha 与宿主 bin/kored 不同（构建环境/缓存路径差异，r73 已记录同类现象：r73 现场 sha 前缀 `47134693` 与宿主不同但体积相同）；版本一致、代码同源（HEAD 与 e880efc 代码零 diff），宿主 bin/kored 全程未被覆盖。

### 1.2 关键命令 + 退出码（原文）

```
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ git rev-parse HEAD
  c6cea2e6b3a420987bd07bc419f86d63eafdd15b
$ git diff --stat e880efc HEAD
  （仅 .agents/verify/ 文档 4 笔，无代码改动）
$ bin/kored version
  kored 0.1.11 / 协议 kore.plugin.v1
$ cp -a <工作区>/.tmp/gomodcache $ISO/gomodcache && env ... go build ... -o $ISO/bin/kored ./cmd/kored
  exit=0
$ sha256sum $ISO/bin/kored
  471346934cff4407edddf35a71736439248f456c188625adc1843cdc45e90544
$ python3 <一次性 harness>（内联 heredoc，随调用删除）
  exit=0  port=55331  load_before=2.90 4.18 4.41 / load_after=3.76 4.29 4.43
  admin-password rc=0  config_mode=0600  plaintext_pw_in_config=no
  pid 启动成功  ready_ms=51.95  cold_healthz=0.9008ms  login_first=69.3177ms(200)
$ 受控 A/B（同工具链同缓存，HEAD→BASE→HEAD，端口 55333）
  exit=0  BUILD_HEAD_RC=0  BUILD_BASE_RC=0  AB_PY_RC=0
```

## 2. 稳态延迟（n=200 弃 30，nearest-rank；单位 ms）

格式：min / p50 / p95 / p99 / max（r48 同格）

| 端点 | v0.1.11 本轮 | r48（v0.1.4） | r34（v0.1.2） | vs r48 判定 |
| --- | --- | --- | --- | --- |
| `GET /-/healthz`（200） | 0.1179 / **0.4373** / **0.5252** / 0.6040 / 0.6809 | 0.1164 / 0.8338 / **1.7521** / 2.2924 / 2.5101 | p50 0.4675 / p95 0.5748 / p99 0.6756 | 比 r48 快 ~3.3×，与 r34 基本持平 |
| `GET /api/v1/system/info` 未认证 401×230 | 0.1415 / **0.4413** / **0.5625** / 0.8336 / 1.2206 | 0.2137 / 0.7241 / **1.1627** / 1.3883 / 1.5406 | p50 0.4516 / p95 0.5665 / p99 0.6263 | 比 r48 快 ~2.1×，与 r34 持平 |
| `GET /api/v1/auth/session` 带会话（200） | 0.2792 / **0.4983** / **0.6757** / 0.7598 / 0.7815 | 0.1846 / 0.7931 / **1.7980** / 2.4437 / 2.9832 | p50 0.5032 / p95 0.5954 / p99 0.6885 | 比 r48 快 ~2.7× |
| `GET /api/v1/system/info` 带会话（200） | 0.1588 / **0.5185** / **0.7280** / 0.8443 / 1.4941 | 0.1463 / 0.7146 / **1.5882** / 2.5027 / 2.9885 | p50 0.5070 / p95 0.6228 / p99 0.8187 | 比 r48 快 ~2.2× |

状态核对：healthz 200×230（含 30 预热）、system-info 未鉴权 401×230、auth/session 200×230、system-info 带会话 200×230、login 200×5、unauth 401×50——**全序列无 5xx、无状态漂移**。

### 2.1 认证 / 拒绝路径

| 序列 | v0.1.11 本轮 | r48 | r34 | 判定 |
| --- | --- | --- | --- | --- |
| `POST /api/v1/auth/login` ×5 | mean 71.14 / p50 70.33 / p95 74.75 / max 74.75（全 200） | mean 72.60 / p50 69.65 / p95 84.41 | mean 76.41 / p50 76.06 / p95 77.80 | 持平/略快（PBKDF2 600k 主导，安全成本，非缺陷） |
| 未带会话 `system/info` ×50（401） | p50 0.4993 / p95 0.6209 / p99 0.7246 | p50 1.1145 / p95 2.3842 / p99 2.4503 | p50 0.3219 / p95 0.5038 / max 0.7585 | 比 r48 快 ~3.8× |

### 2.2 启动到就绪

本轮 first healthz 200 = **51.95ms**（cold healthz 单次 0.9008ms 不进 p95 序列）；r48 = 106.21ms；r34 = 152.29ms。判定 **优于两个基线**（同机不同负载，单次值仅作旁证）。红线 ≤1000ms（V1-GOALS）PASS。

### 2.3 G-03 红线核对

| 判据 | 红线 | 本轮最慢序列 | 结论 |
| --- | --- | --- | --- |
| API p95（本地 200 次） | ≤50ms | system/info 带会话 p95=0.728ms | **PASS**（余量约 69×） |
| 启动到就绪 | ≤1000ms | 51.95ms | **PASS** |
| 5xx / 拒绝放大 | 无 | 全序列 5xx=0，401 路径正常 fail-closed | **PASS** |

> r48 因机器更忙（loadavg 5.41→5.82）最慢 p95=2.501ms、余量 20–28×；本轮机器明显更闲（loadavg 2.90→3.76），余量约 69×。两者绝对值都远低于红线，**不构成回归证据**。

## 3. 吞吐（GET /-/healthz，每档独立 3s，错误=非 200）

| 并发 | v0.1.11 req | v0.1.11 req/s | r48 req/s | r34 req/s | 判定 |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 | 8266 | **2754.8** | 1883.2 | 2590.1 | 高于 r48 ~46%、高于 r34 ~6% |
| 4 | 11831 | **3942.1** | 2918.8 | 3759.0 | 峰值档，高于 r48 ~35%、高于 r34 ~5% |
| 8 | 10345 | **3445.4** | 2725.8 | 3354.3 | 高于 r48 ~26%、高于 r34 ~3% |
| 16 | 8244 | **2742.5** | 2305.2 | 2583.3 | 高于 r48 ~19%、高于 r34 ~6% |

四档错误数全 0；峰值仍在 4 并发、8/16 回落的曲线形态与 r48/r34 一致。读法同 r48：客户端为单进程 Python（GIL 约束）+ 每请求新建 TCP（connect/close 计入客户端），req/s 是端到端保守观测值 / 服务端容量的保守下界，**不可解读为 kored 极限吞吐**。

## 4. 受控 A/B：v0.1.4 vs v0.1.11 性能等价（判定②的核心证据）

任务卡规则 4 要求「较 r48 回弹 >2× 才必须做 A/B」。本轮 v0.1.11 各端点 p95 反而**低于** r48（未触发 >2× 回弹），但为严谨验证「与 r48 数字差异是否合理抖动」而非代码变化，仍在同一 bash 会话内用**同一工具链 + 同一缓存**编译两版二进制、同一端口 55333 按 `HEAD → BASE → HEAD` 顺序各跑一次相同序列（每次清 state 重新首启）：

- HEAD = 当前 HEAD `c6cea2e`（v0.1.11 代码），sha 前缀 `47134693`
- BASE = r48 精确被测 HEAD `0cfc11f`（tag v0.1.4），sha 前缀 `40ec4b44`（`git archive 0cfc11f` + 工作区 `web/dist` 补齐 embed 依赖，同工具链同缓存编译），`kored version` → 0.1.4

| 运行 | 被测 | ready ms | healthz p50 / p95 | 单并发 req/s | 4 并发 req/s | loadavg |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| H1 | v0.1.11（`47134693`） | 52.03 | 0.4524 / **0.5473** | 2399.0 | 3800.7 | 3.66 4.18 4.38 |
| BASE | v0.1.4（`40ec4b44`） | 51.06 | 0.4482 / **0.5410** | 2685.0 | 3891.7 | 4.25 4.29 4.41 |
| H2 | v0.1.11（同一二进制） | 51.06 | 0.4290 / **0.5380** | 2818.0 | 3942.0 | 4.31 4.30 4.42 |

**结论**：

1. **v0.1.4 与 v0.1.11 的 healthz p95 统计上等价**（BASE 0.5410ms，HEAD 0.5380/0.5473ms，彼此差 ≤1.7%）。两版代码间不存在可归因的延迟回归——r48→r74 观察到的 p95 下降（r48 为 1.16–2.50ms）来自机器负载差异（r48 loadavg 5.41→5.82，本轮 2.90→3.76 / A/B 期间 3.55→4.31）与客户端调度噪声，不是 v0.1.7–v0.1.11 代码带来的加速或劣化。
2. **吞吐 H1→BASE→H2 单调上升**（单并发 2399→2685→2818 req/s），随 loadavg 上升而升，说明这段差异由进程预热/客户端抖动主导；同一 HEAD 二进制 H1→H2 单并发 +17.5%，与 r48 §4「同二进制自身吞吐摆动」同类现象，不构成任何版本的容量结论。
3. r48 §4 已证同二进制 p95 可摆动 2.18×（0.7972→1.7358ms）；本轮 A/B 中 BASE 甚至略慢于 HEAD（但差在噪声内），进一步印证 sub-ms 单次采样**不足以判定代码回归**。
4. 因此「本轮全面快于 r48」与 r48「全面慢于 r34」是同一类环境噪声的两面，均**如实记录但不判代码因果**。

## 5. 五项判定

| # | 判据 | 结论 |
| --- | --- | --- |
| ① | 全端点 p95 ≤50ms（G-03 硬判据） | **PASS**：最慢 system/info 带会话 0.728ms，余量约 69×；5xx=0、401 fail-closed 正常、就绪 51.95ms ≤1000ms |
| ② | 与 r48 数字差异是否合理抖动 | **是**：本轮 p95 低于 r48（机器更闲），A/B 中 v0.1.4 与 v0.1.11 p95 统计等价（≤1.7%），r48 §4 同二进制自身可摆动 2.18×；数字差异落在环境/GIL/建连噪声范围，无代码可归因 |
| ③ | 是否另派优化卡（G-22） | **不派**：无代码可归因瓶颈；改动都在非热路径且 A/B 证伪回归，不满足「设计/架构层已穷尽才动代码」的派卡前提。若需服务端容量上限，属另一类卡（原生并发客户端 + keep-alive + 空载机 + 多次取中位数），本卡不复做 |
| ④ | 不作超越竞品断言 | **遵守**：无竞品同口径实测数据，且架构（薄壳调度内核 vs 面板类）不可比；本报告不含任何「超越竞品」表述 |
| ⑤ | 诚实边界 | **已声明**：单机单实例；Python GIL + 每请求新建 TCP 的保守端到端口径（req/s 不是服务端上限）；测试期 loadavg 已逐项记录；隔离端口 55331/55333（非 8787）；无 pprof/CPU profile；未测 write 路径；sub-ms 数字受调度噪声影响，单次采样不作代码回归证据 |

## 6. 隔离 / 纪律 / 安全

- 隔离实例：独立 config/state/run/log/index 全落一次性 `/tmp/perf-guard-r74.*` 与 `/tmp/perf-guard-ab2.*` 目录；`KORE_HOME` 指隔离路径；`Popen(..., close_fds=True, start_new_session=True, stdin=DEVNULL)`；healthz 200 才计入序列。
- 随机口令：24 字符随机串仅在 harness 内存；经 `admin-password --set --stdin` 写入隔离 0600 配置；`must_change_password: false` 在隔离配置内设置（与 r48 同口径）；口令不进 argv、不进 stdout、不进本报告（G-30）。
- 运行态资产：未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 8787 主实例 / 宿主 `bin/kored`（§7 回读）；他人 dirty 原样未动。
- 生产代码：零改动；未 bump、未发版、未 push/tag。
- 一次性 harness：全部内联 heredoc，随 bash 调用结束即消失；隔离目录 trap `chmod -R u+w && rm -rf` 清理；无临时脚本/二进制/凭据残留工作区。

## 7. 清理回读（命令 + 退出码 + 关键输出）

```
$ for d in /tmp/perf-guard-ab2.* /tmp/perf-guard-ab.* /tmp/perf-guard-r74.* /tmp/perf-r48*; do
    test -e "$d" && echo "$d STILL_EXISTS" || echo "$d GONE"; done
  → 全部 GONE（隔离目录含二进制/缓存/state/run/log/config/快照源码均删净）
$ ls /tmp/*.py
  → no .py in /tmp（一次性 harness 全部用完即删）
$ ss -ltn | grep -E ':55331|:55332|:55333'
  → TEST_PORTS_FREE（测试端口全释放）
$ ss -ltn | grep ':8787'
  → LISTEN 127.0.0.1:8787（主实例全程未动、未重启）
$ sha256sum bin/kored
  → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c（宿主 bin 未覆盖，与测前一致）
$ bin/kored version
  → kored 0.1.11 / 协议 kore.plugin.v1
$ git status --short
  → 仅原有他人 dirty（scripts/usability-pending.txt + 多个 ?? 存量）+ 本报告（提交后入库）
$ git worktree list
  → 仅主工作树 /home/pt/Work/GolandProjects/kore-pl/kore c6cea2e [main]（无 wt-*/tmp-* 残留）
$ bash scripts/secret-check.sh
  → exit 0（报告无明文凭据；占位写法合规）
```

> 注：本机 bash 每次调用独立沙箱，`/tmp` 跨调用自动清空；harness 内部 `shutil.rmtree` + 本轮 trap 双重确保删净；工作区无任何临时脚本/二进制/凭据残留。

## 8. 交付

唯一新增文件：`.agents/verify/perf-guard-r74.md`（本文件）。不改生产代码、不 bump、不发版、不 push/tag。提交：`[agent:perf-guard] docs(verify): v0.1.11 性能守护实测（p95/吞吐，同口径对比基线）`（精确 `git commit -s -m ... -- .agents/verify/perf-guard-r74.md`，`-s`）。verifier 另派（G-09）。
