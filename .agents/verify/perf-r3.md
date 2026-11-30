# v0.1.14 性能刷新实测（p95 / 启动 / 吞吐，同口径对比 r74）

- 编号：r3（任务卡 task-41，owner=perf-r3）
- 日期：2026-11-30（实测窗口 20:22–20:27 +0800）
- 被测：当前 HEAD `f4f412d`（`kored 0.1.14`，最近 tag 为 `v0.1.13`）
- 基线：`.agents/verify/perf-guard-r74.md`（v0.1.11，HEAD `c6cea2e`；p95 0.5252 / 0.5625 / 0.6757 / 0.7280 ms、就绪 51.95 ms、吞吐 2754.8 / 3942.1 / 3445.4 / 2742.5 req/s）
- 结论：**PASS（无回归）**。3 次独立重跑的中位 p95 全部 ≤ 0.7337 ms（V1-GOALS §1.4 的 50 ms 红线余量约 68×）；启动就绪 p95 23.60 ms（≤1 s）；吞吐与 r74 差 −4.5% ~ +0.9%；单次出现的 +73.5% 离群用同二进制重跑证伪，归因为主机负载，非代码。

## 1. 前置与方法（逐字对齐 r74 §1.1）

| 项 | r74 §1.1 口径 | 本轮 r3 |
| --- | --- | --- |
| 端点集 | `GET /-/healthz`；`GET /api/v1/system/info`（带/不带会话）；`GET /api/v1/auth/session`（带会话）；未带会话 `system/info` 401；`POST /api/v1/auth/login`×5 | **一致**（另加 20 次启动到就绪、20 次 `kore ready` 日志口径启动） |
| 测量方法 | Python `http.client`，每请求**新建 TCP 连接**（非 keep-alive），`perf_counter` 包围 request→read（含建连）；稳态序列弃 30 预热，n=200；nearest-rank 分位（`ceil(q·n)`） | **一致**（Python 3.14.4 内置 `http.client`）；每端点 230 次 = 30 预热 + 200 计量 |
| 吞吐 | `GET /-/healthz`，每档独立 3 s，单/4/8/16 并发，错误=非 200 | **一致** |
| 隔离 | 独立 config/state/run/log，`KORE_HOME` + `--config`/`--state-dir` 指隔离路径；TCP 非 8787 | **一致**（`/tmp/perf-r3`，端口 **18993**） |
| 会话凭据 | 24 字符随机口令，仅内存；`admin-password --set --stdin` 写隔离 0600 配置；`must_change_password=false` 内置隔离配置 | **一致**（口令不进 argv、不进 stdout、不进本报告） |
| 被测二进制 | 当前 HEAD 源码现场编译（仓外 GOCACHE/GOMODCACHE，`GOPROXY=off`），不覆盖宿主 `bin/kored` | **一致**（`GOCACHE=/tmp/gocache-perf3`，按任务卡指定） |
| 复测策略 | r74 单次投递 + 受控 A/B | **本轮 3 次独立全量重跑**（同二进制、同时段），p95 取 3 次中位数，单次离群另有证伪证据（§2.3） |

### 1.1 被测二进制身份

| 项 | 值 |
| --- | --- |
| 现场编译 sha256 | `21f9275b294b36da4797365f7d640a5075b2bc285638e481d86f82f614591039` |
| 体积 | 13,562,018 B |
| `kored version` | `kored 0.1.14` / `协议 kore.plugin.v1` |
| `go version -m` | `go1.26.8`；`-trimpath=true`、`CGO_ENABLED=0`、`GOARCH=amd64`、`GOAMD64=v1`；依赖 `bbolt v1.5.0` / `yaml.v3 v3.0.1` / `x/sys v0.45.0` / `pluginapi v0.1.3`（`replace => ./pkg/pluginapi`） |
| 与宿主 `bin/kored-linux-amd64` | 体积相同（13,562,018 B），sha 不同（`835ba184…` vs `21f9275b…`）——r74 §1.1 已记录同类现象（构建环境/缓存路径差异）；版本、依赖清单与 build 参数逐项一致，源码同源 |
| 宿主 `bin/kored`（运行态资产） | sha256 `751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8`，13,521,058 B，mtime 2026-11-30 14:16:46——**测前=测后，未被覆盖** |

### 1.2 关键命令 + 退出码（原文）

```text
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ git rev-parse HEAD
  f4f412d39c68f9d191ed1b4d7cf284efc5818ebb
$ env GOCACHE=/tmp/gocache-perf3 GOMODCACHE=/tmp/perf-r3/gomodcache GOWORK=off \
      GOPROXY=off GOSUMDB=off CGO_ENABLED=0 GOAMD64=v1 \
      go build -trimpath -buildvcs=false -ldflags='-s -w' -o /tmp/perf-r3/bin/kored ./cmd/kored
  exit=0
$ sha256sum /tmp/perf-r3/bin/kored && stat -c '%s' /tmp/perf-r3/bin/kored
  21f9275b…039  13562018
$ /tmp/perf-r3/bin/kored version
  kored 0.1.14 / 协议 kore.plugin.v1
$ python3 /tmp/perf-r3/harness.py smoke
  exit=0  ready_ms=33.11  first_healthz=0.7664ms  login=84.94ms
           healthz=200 / unauth_info=401 / session=200 / auth_info=200（4/4 符合预期）
$ python3 /tmp/perf-r3/harness.py full     # ×3 次独立全量
  exit=0 / exit=0 / exit=0
$ python3 /tmp/perf-r3/startup-probe2.py   # V1-GOALS 的 `kore ready` 口径，20 次启动
  exit=0  kore_ready p50=17.64 / p95=20.57 / max=25.31 ms
$ python3 - <<'PY'  # 会话体复核（一次）
  session 200 {"authenticated":true,…}   auth_info 200（838 B 真载荷）   unauth_info 401
```

设置迭代（如实记录）：首次 smoke 因隔离配置把 `auth.cookie_secure` 写成 bool `false` 被配置校验以 `exit=2` 拒绝（DATA-MODEL §3 规定该键为 string `auto|true|false`）；改为 `"auto"` 后 4/4 端点通过。属隔离配置书写问题，**不是产品缺陷**——校验按显式键类型 fail-closed，行为正确。

## 2. 稳态延迟（n=200 弃 30，nearest-rank；单位 ms）

3 次独立全量重跑（同二进制、同时段），下表为各次 **p95** 与中位数：

| 端点 | r1 p95 | r2 p95 | r3 p95 | **中位 p95** | r74 p95 | vs r74 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `GET /-/healthz`（200） | 0.5889 | 0.6009 | 0.6433 | **0.6009** | 0.5252 | +14.4% |
| `GET /api/v1/system/info` 未认证（401×230） | 0.9761 | 0.5747 | 0.5885 | **0.5885** | 0.5625 | +4.6% |
| `GET /api/v1/auth/session` 带会话（200） | 0.7318 | 0.7067 | 0.6206 | **0.7067** | 0.6757 | +4.6% |
| `GET /api/v1/system/info` 带会话（200） | 0.7337 | 0.8200 | 0.6779 | **0.7337** | 0.7280 | +0.8% |
| `GET /api/v1/system/info` 未认证 50 次（401） | 0.5528 | 0.5522 | 0.5661 | **0.5528** | 0.6209 | −11.0% |
| `POST /api/v1/auth/login` ×5（mean） | 80.64 | 81.92 | 81.44 | **81.44** | 71.14 | +14.5% |

分布细节（p50 / p99 / max，ms）：

| 端点 | r1 p50 / p99 / max | r2 p50 / p99 / max | r3 p50 / p99 / max |
| --- | --- | --- | --- |
| healthz | 0.4593 / 0.6516 / 1.0816 | 0.4891 / 0.6515 / 1.2138 | 0.4715 / 0.7789 / 1.0974 |
| 未认证 401 | 0.5032 / 4.0377 / **8.3501** | 0.4812 / 0.7114 / 1.1834 | 0.3914 / 0.6756 / 0.8488 |
| auth/session | 0.5348 / 0.9391 / 1.1973 | 0.5371 / 0.8115 / 0.8663 | 0.5172 / 0.7706 / 1.1627 |
| 带会话 system/info | 0.5489 / 0.8000 / 0.9115 | 0.5576 / 1.3218 / 1.3564 | 0.5260 / 0.8327 / 1.3946 |

状态核对（3 次完全一致，无 5xx、无状态漂移）：healthz 200×230、未认证 401×230、auth/session 200×230、带会话 system/info 200×230、未认证 50 次 401×50；`session` 响应体 `authenticated=true`，带会话 `system/info` 返回 838 B 真载荷。

### 2.1 认证 / 拒绝路径

- `login` ×5（每次独立登录，全 200）：r1 `[87.319, 78.033, 78.163, 81.738, 77.946]` mean 80.64；r2 mean 81.92；r3 mean 81.44。与 r74（71.14）差 +14.5%，主因是 PBKDF2 600k 的**纯 CPU 成本**在 loadavg 9.68–15.51 下变慢（r74 期间 loadavg 2.90–3.76），非缺陷、非可优化项（安全成本）。
- 未认证 `system/info` ×50：p50/p95/p99 = 0.3252/0.5528/0.6114（r74 0.4993/0.6209/0.7246），路径正常 fail-closed，无拒绝放大。

### 2.2 启动到就绪（20 次）

| 口径 | r1 | r2 | r3 | 中位 p95 |
| --- | ---: | ---: | ---: | ---: |
| 20 次启动 p50（ms） | 20.36 | 18.91 | 19.03 | — |
| 20 次启动 **p95**（ms） | 26.43 | 21.25 | 23.60 | **23.60** |
| 20 次启动 max（ms） | 31.24 | 32.87 | 30.09 | — |
| 单次会话首就绪 | 20.88 | 18.90 | 18.44 | — |

- r1 的 20 个样本：`[31.24, 19.63, 20.36, 18.35, 24.04, 21.20, 20.96, 16.15, 18.30, 18.69, 18.17, 18.31, 19.45, 21.26, 21.09, 26.43, 16.67, 20.89, 20.57, 21.04]`；首次（冷）31.24 ms 单列，其余为重复启动。
- V1-GOALS §1.4 的「`kore ready` 与进程启动时间差」口径另做 20 次探针：**p50 17.64 / p95 20.57 / max 25.31 ms**（同批 healthz 200 口径 p95 23.11 ms）。
- r74 记录 51.95 ms 为**单次冷启动**；本轮是 20 次重复启动 + 独立 20 次日志口径探针，**不做「快 2×」的倍数断言**，只判 ≤1 s 红线：两者都通过（余量约 37×–42×）。

### 2.3 差异 >20% 的原因（任务卡硬要求；负载 / 代码 / GC 三分法，不臆造）

唯一超过 20% 的观测：**r1 的未认证 401 p95 = 0.9761 ms，对比 r74 0.5625 ms = +73.5%**。

1. **负载（有直接证据，判为主因）**：
   - r1 该序列 p99 = 4.0377 ms、max = **8.3501 ms**；r2/r3 同序列 max 仅 1.1834/0.8488 ms——r1 出现成簇的调度停顿，不是逐请求均匀变慢；
   - r1 运行窗口 loadavg `15.51 / 9.05 / 6.68`（1/5/15 min，期间 14.99→14.27），r2/r3 为 `9.68/8.62/6.68` 与 `9.94/8.72/6.75`；r74 全程仅 2.90–3.76；
   - **同二进制证伪**：r2/r3 同端点 p95 = 0.5747/0.5885（对 r74 +2.2%/+4.6%），不满足「可复现」；3 次 p95 摆动 1.70×，与 r48 §4「同二进制 p95 可摆动 2.18×」量级一致，属 sub-ms 采样的已知噪声。
2. **代码（有 diff 证据，排除）**：`c6cea2e`(v0.1.11) → `f4f412d`(v0.1.14) 之间**热路径文件零改动**——`internal/core/httpapi/middleware.go` / `handlers.go` / `handlers_auth.go` / `handlers_sessions.go` / `audit_http.go`、`internal/core/auth/` 均不在 diff 中；`httpapi` 侧改动仅 `server.go`（root-action 授权签名与能力文案）、`channel.go`（插件 bearer 通道准入）、`handlers_rootaction.go` / `handlers_migrate.go`，**不在被测四个端点**；`internal/core/config/*` 改动只在启动/SIGHUP 解析层，请求热路径不重读配置。→ 不存在可归因的代码级回归（同样**不宣称代码级加速**）。
3. **GC（无证据，不归因）**：未采 pprof/CPU profile，只有启动日志的资源锚点（`GOGC=50` / `GOMEMLIMIT=6MiB` / `GOMAXPROCS=8`）；单点 8.35 ms 不足以判定 GC 停顿，故**不把该点归因到 GC**，按主机调度抖动记录。
4. 其余端点/吞吐与 r74 的差异全部 ≤14.5%，方向与负载升高一致（本轮 loadavg 显著更高），落在观测噪声区间。

## 3. 吞吐（`GET /-/healthz`，每档独立 3 s，错误=非 200）

| 并发 | r1 req/s | r2 req/s | r3 req/s | **中位 req/s** | r74 req/s | vs r74 | 错误（3 次） |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2663.8 | 2524.0 | 2956.4 | **2663.8** | 2754.8 | −3.3% | 0 / 0 / 0 |
| 4 | 3763.1 | 3655.8 | 4026.3 | **3763.1** | 3942.1 | −4.5% | 0 / 0 / 0 |
| 8 | 3427.2 | 3307.0 | 3327.9 | **3327.9** | 3445.4 | −3.4% | 0 / 0 / 0 |
| 16 | 2905.2 | 2669.0 | 2768.3 | **2768.3** | 2742.5 | +0.9% | 0 / 0 / 0 |

- 请求数（r1/r2/r3）：1 并发 7992/7573/8870；4 并发 11294/10971/12083；8 并发 10288/9928/9991；16 并发 8731/8021/8323；每档 elapsed 3.000–3.005 s。
- 曲线形态与 r74/r48/r34 一致：峰值在 4 并发，8/16 回落；四档错误数全 0。
- 读法同 r74：客户端为单进程 Python（GIL 约束）+ 每请求新建 TCP，req/s 是**端到端保守观测值**，不是 kored 服务端容量上限。

## 4. V1-GOALS §1.4 判据对照

| 判据 | 阈值 | 本轮实测 | 结论 |
| --- | --- | --- | --- |
| 启动到就绪（不含插件 ready） | ≤1 s | 20 次 p95 中位 **23.60 ms**（3 次 26.43/21.25/23.60）；`kore ready` 日志口径 p95 20.57 ms | **PASS**（余量约 42×） |
| API p95（本地） | ≤50 ms | 最慢端点中位 p95 **0.7337 ms**（带会话 `system/info`）；三次全样本单点最大 8.3501 ms | **PASS**（余量约 68×） |
| lazy 冷启动 p95 | ≤300 ms（SLO，超了记录不失败） | **未测** | **N/A（不计 PASS）**：隔离实例未安装插件，本轮未走「安装 lazy 插件→调用→冷启」链路；内核已有 `internal/core/supervisor/lazy.go`/`idle.go` 实现、21 个兄弟插件仓声明 `lifecycle=lazy`，属下一张卡可测（见 §7） |
| 5xx / 拒绝放大 | 无 5xx；401 正常 fail-closed | 3 次全量共 0 个 5xx；401 精确 230+50 次 | **PASS** |

## 5. 与 r74 的回归判定

| # | 判据 | 结论 |
| --- | --- | --- |
| ① | 是否有回归 | **无**：3 次重跑中位 p95 较 r74 为 +0.8%~+14.5%，吞吐 −4.5%~+0.9%，错误 0，启动 p95 23.60 ms；全部在噪声/负载区间 |
| ② | >20% 差异是否给原因 | **已给**（§2.3）：负载有直接证据（成簇离群 + loadavg + 同二进制重跑不复现），代码有 diff 证据（热路径零改动），GC 无证据不归因 |
| ③ | 是否派优化卡（G-22） | **不派**：无可归因的代码级瓶颈；被测四端点热路径零 diff；若需服务端容量上限，属另一类卡（原生并发客户端 + keep-alive + 空载机 + 多次取中位数） |
| ④ | 不做超越竞品断言 | **遵守**：无竞品同口径实测；本报告不含「超越竞品」表述 |
| ⑤ | 诚实边界 | **已声明**（§7） |

## 6. 隔离 / 纪律 / 安全

- 隔离实例：`/tmp/perf-r3`（bin/config/state/run/log/index 全部落该目录），`KORE_HOME=/tmp/perf-r3`，`Popen(..., close_fds=True, start_new_session=True, stdin=DEVNULL)`；端口 **18993**（非 8787）。
- 凭据：24 字符随机口令只存在于 harness 内存；经 `admin-password --set --stdin` 写入隔离 0600 配置；`must_change_password=false` 设在隔离配置内（与 r74 同口径）；口令不进 argv / stdout / 本报告（G-30）。
- 运行态资产：未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 8787 主实例 / 宿主 `bin/kored`（§7 回读）；他人 dirty 原样未动。
- 生产代码零改动；未 bump、未发版、未 push/tag；**未改任何测试 / 评测 / E2E 资产**（本轮唯一产物是本报告）。
- 一次性 harness（`harness.py` / `startup-probe*.py`）全部写在隔离目录内，随目录一并删除；一次性探针脚本**未**落工作区。

## 7. 诚实边界

1. 单机单实例；客户端为单进程 Python（GIL）+ 每请求新建 TCP（connect/close 计入端到端），req/s 是保守观测值，**不是 kored 的吞吐上限**。
2. 主机负载显著高于 r74（本轮 loadavg 5.66–15.51，r74 2.90–3.76），故只判「方向与量级」，**不做 r74→r3 的绝对快慢结论**。
3. 20 次启动为重复启动（首次 31.24 ms 单列），与 r74 的单次冷启动不同口径；只判红线，不做倍数断言。
4. 未采 pprof / CPU profile / 内存曲线；未测写路径（POST/PUT 业务端点）、未测 keep-alive 与原生客户端吞吐、未测 lazy 冷启动、未测 arm64 / 其它发行版。
5. 三次重跑集中在同一时段（20:22–20:27），未做跨时段/跨机器对照；sub-ms 数字受调度噪声影响，单次采样不作代码回归证据。
6. lazy 冷启动未测即未测，报告不给「PASS」也不给「FAIL」；建议下一张卡：隔离实例安装 `echo`（或任一 `lifecycle=lazy` 插件）→ 调一次插件方法 → 计时到首次响应，按 n=20 取 p95。

## 8. 清理回读（命令 + 退出码 + 关键输出）

```text
$ chmod -R u+w /tmp/perf-r3 && rm -rf /tmp/perf-r3 /tmp/gocache-perf3 /tmp/_perf3_persist_test
  exit=0
$ for d in /tmp/perf-r3 /tmp/gocache-perf3 /tmp/_perf3_persist_test; do
    test -e "$d" && echo "$d STILL_EXISTS" || echo "$d GONE"; done
  → 三项全 GONE（二进制 / 隔离配置 / state / 日志 / 结果 JSON / 一次性 harness 一并删除）
$ ss -ltn | grep ':18993'
  → PORT_18993_FREE
$ pgrep -af '/tmp/perf-r3/bin/kored' | grep -v pgrep
  → 无残留进程
$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz
  → 200（测前 20:18 与测后 20:27 均为 200；`/api/v1/system/info` 未认证两次均 401，行为未漂移）
$ ss -ltn | grep ':8787'
  → LISTEN 127.0.0.1:8787（主实例全程未动、未重启）
$ sha256sum bin/kored
  → 751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8（与测前一致，mtime 未变）
$ git status --short
  → 仅原有他人 dirty（M cmd/kored/install_scenario.go 等 6 项 + ?? 存量 verify 文档）+ 本报告
```

> 注：`/tmp` 下另存在他人遗留的一次性脚本（`bench-controller-fixed.py` / `extract.py` / `rpcprobe.py`），非本卡产物，未删除（不越权动他人文件）。

## 9. 交付

- 唯一新增文件：`.agents/verify/perf-r3.md`（本文件）。不改生产代码、不 bump、不发版、不 push/tag、不改测试/评测资产。
- 提交：`[agent:perf-r3] docs(verify): v0.1.14 性能刷新（p95/启动/吞吐，对比 r74）`（精确 `git commit -s -m ... -- .agents/verify/perf-r3.md`）。
- verifier 另派（G-09），不复用本报告的结论。
