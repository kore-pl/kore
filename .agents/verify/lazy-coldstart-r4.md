# lazy 冷启动 p95 实测（隔离实例 · 单插件 vs 3 插件 · r4）

- 编号：r4（任务卡 task-51，owner=`lazy-coldstart`）
- 日期：2026-11-30（实测窗口 21:35–21:40 +0800）
- 被测：当前 HEAD `ede8f68`（`kored 0.1.14`）
- 判据：V1-GOALS §1.4 第 45 行——lazy 冷启动 **p95 ≤300 ms**（SLO，超了不失败但要记录），口径「冷启动连打 20 次取 p95」
- 结论：**PASS（未超 SLO，无调参）**。单插件 20 次冷启 p95 **9.0506 ms**（余量约 33×）；3 插件并发首次调用 60 个样本 p95 **18.3699 ms**、20 轮轮级 p95 **19.357 ms**（余量约 16×）；补充口径（三插件并发、其中 monitor 首调改用 `monitor.system`）合并 p95 **223.0852 ms**、monitor 单插件 p95 **225.0362 ms**，仍 ≤300 ms——其 ~200 ms 来自该插件自身 CPU 采样窗口（代码证据见 §3.1），不是内核 lazy 冷启动。

## 1. 方法与口径

| 项 | 本轮口径 |
| --- | --- |
| 冷启动状态 | 插件处于 lazy stopped：**每个样本前重启 kored**（SIGTERM → wait → 重新 `serve`），重启后未做任何插件调用 |
| 冷启前置断言 | 每次计时前 `GET /api/v1/plugins/{id}` 断言 `state != ready` 且 `pid == 0`（20/20 通过） |
| 冷启后置断言 | 计时后再次读取，断言 `pid > 0`（20/20 通过；进程号为重启后新进程） |
| 计时点 | 发出 `POST /api/v1/invoke/{plugin}/{method}` 到读完 200 响应体；含 TCP 建连、内核 lazy 冷启、协议握手、方法执行 |
| 客户端 | Python 3 stdlib `http.client`，每请求新建 TCP 连接，`time.perf_counter` 包围 request→read（与 perf-r3 §1.1 同口径） |
| 样本量 | 单插件场景 20 次独立冷启；3 插件场景 20 轮 × 3 个并发首调 = 60 个单调用样本 + 20 个轮级 wall 样本 |
| 分位 | nearest-rank（`ceil(q·n)`）：n=20 时 p50=第 10、p95=第 19、max=第 20；n=60 时 p50=第 30、p95=第 57 |
| 预热 | **不弃样本**；每轮重启后第一个调用即样本，20 个全部计入 |
| 隔离 | `/tmp/lazy-r4/a`（单插件）、`/tmp/lazy-r4/b`（3 插件），config/state/run/log 全部隔离；端口 **18994**；全部通过 `--config`/`--state-dir` 指定，未使用 8787 实例 |
| 凭据 | 每实例 24 字符随机口令；经 `admin-password --set --stdin` 写入隔离 0600 配置；口令不进 argv、不进 stdout、不进本报告；测后随 `/tmp/lazy-r4` 一并删除 |
| 二进制 | 现场编译（`GOCACHE=/tmp/gocache-lazy`），不覆盖宿主 `bin/kored` |
| 主机负载 | 采样期间 1 min loadavg **5.79–8.14**（24 vCPU）；未调参、未绑核、未清缓存 |
| 复位路径边界 | 本轮只测「restart 后未调用」路径；未测 `idle_timeout_s=60s` 自然回收路径（见 §7） |

### 1.1 被测二进制身份

| 项 | 值 |
| --- | --- |
| 编译源码 HEAD | `ede8f684d4be407bf6ecc0fa008e34ff5c7634bb` |
| 现场编译 sha256 | `a02265dee7170c37bbf7344d71b803c8b82c9f0d3dddf1060fe674517b9e4b87` |
| 体积 | 13,582,498 B |
| `kored version` | `kored 0.1.14` / `协议 kore.plugin.v1` |
| `go version -m` | `go1.26.8`；`-trimpath=true`、`CGO_ENABLED=0`、`GOARCH=amd64`、`GOAMD64=v1`；依赖 `bbolt v1.5.0` / `yaml.v3 v3.0.1` / `x/sys v0.45.0` / `pluginapi v0.1.3`（`replace => ./pkg/pluginapi`） |
| 宿主 `bin/kored` | sha256 `751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8`，13,521,058 B，mtime 2026-11-30 14:16:46——**测前=测后，未被覆盖** |

### 1.2 关键命令 + 退出码（原文）

```text
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ git rev-parse HEAD
  ede8f684d4be407bf6ecc0fa008e34ff5c7634bb
$ env GOCACHE=/tmp/gocache-lazy CGO_ENABLED=0 GOAMD64=v1 \
      go build -trimpath -buildvcs=false -ldflags='-s -w' -o /tmp/lazy-r4/bin/kored ./cmd/kored
  exit=0
$ sha256sum /tmp/lazy-r4/bin/kored && stat -c '%s' /tmp/lazy-r4/bin/kored
  a02265de…4b87  13582498
$ /tmp/lazy-r4/bin/kored version
  kored 0.1.14 / 协议 kore.plugin.v1
$ /tmp/lazy-r4/bin/kored install --config /tmp/lazy-r4/a/config.yaml \
      --state-dir /tmp/lazy-r4/a/state --package kore-plugin-echo/dist/echo-0.1.7.tar.gz \
      --sha256 1d6478fb…4903
  installed echo 0.1.7   exit=0
$ /tmp/lazy-r4/bin/kored install --config /tmp/lazy-r4/b/config.yaml \
      --state-dir /tmp/lazy-r4/b/state --package <echo|monitor|logs 包> --sha256 <对应摘要>
  installed echo 0.1.7 / monitor 0.6.0 / logs 0.5.5   三条均 exit=0
$ python3 /tmp/lazy-r4/measure.py a
  exit=0  20 轮 restart+login+首次 invoke(echo.ping)
$ python3 /tmp/lazy-r4/measure.py b
  exit=0  20 轮 restart+login+3 并发首调(echo.ping/monitor.disks/logs.sources)
$ python3 /tmp/lazy-r4/measure_system.py b
  exit=0  补充：20 轮，其中 monitor 首调改用 monitor.system（含 200 ms 采样窗口）
$ python3 /tmp/lazy-r4/probe.py
  exit=0  冷/热对照：monitor.system 与 monitor.disks
```

### 1.3 插件与版本（`lifecycle=lazy` 已逐仓核对 `info.json`）

| 插件 | 版本 | lifecycle | capabilities | 包 sha256 | 本轮首调方法 |
| --- | --- | --- | --- | --- | --- |
| `echo` | 0.1.7 | lazy | `system:read` | `1d6478fbe019e972903c56604f181895ce3f0fde7ca0c33b2d532242580d4903` | `echo.ping` |
| `monitor` | 0.6.0 | lazy | `system:read`、`system:admin` | `d3c8c1542540ef1694d64d165e1d70a688c49f8c97923e71f086c93ddd0b738e` | 主口径 `monitor.disks`；补充口径 `monitor.system` |
| `logs` | 0.5.5 | lazy | `system:read`、`system:admin` | `a648f118df2602bdc03c83b48623af9734a89ff5899914cce8c5bec511658d2e` | `logs.sources` |

- 安装走 CLI 本地包路径（离线、显式 `--sha256`），不依赖商店索引；安装后经 `POST /api/v1/plugins/{id}/enable` 置为启用（lazy 的 enable 不拉起进程，返回 `state=stopped, pid=0`）。
- 方法选择原则：3 插件场景的主口径选**自身成本可忽略的只读方法**（`monitor.disks` 单次读 `/proc/mounts`+`statfs`，无采样 sleep），以隔离「内核 lazy 冷启动」；`monitor.system` 自带 200 ms CPU 采样窗口，单列为补充口径（§3.1），避免把插件内部方法成本算成冷启动。

## 2. 单插件场景（仅 `echo` 0.1.7，20 次独立冷启）

原始 20 次耗时（ms，按采样顺序）：

```text
[6.8944, 7.0158, 8.9127, 9.2136, 7.0761, 8.9298, 9.0343, 8.6528, 8.7693, 8.3769,
 9.0506, 8.2241, 8.7273, 8.7468, 8.4242, 8.8816, 8.7868, 8.9148, 8.9694, 7.0705]
```

| 统计 | p50 | p95 | max | min | mean |
| --- | ---: | ---: | ---: | ---: | ---: |
| `echo.ping` 冷启（n=20） | **8.7468** | **9.0506** | 9.2136 | 6.8944 | 8.4336 |

- 每轮前置断言：`state=stopped, pid=0`（20/20）；调用后 `pid>0`（20/20，pid 由 0 变为新进程）。
- 同轮 kored 启动到 healthz 200：31.165–41.959 ms（**不计入**样本，仅记录环境）；loadavg 全程 8.14。
- 单样本最大 9.2136 ms，min/max 摆幅 1.34×，无离群。

## 3. 3 插件场景（`echo`+`monitor`+`logs`，20 轮 × 3 并发首调）

每轮：重启 kored → 登录 → 断言三插件均 `stopped, pid=0` → 三线程同时发出各自首个 invoke → 全部 200 且 `pid>0` 后收轮。每插件各 20 个首调样本，合计 60 个；另有 20 个「三调用全部返回」的轮级 wall 样本。

原始耗时（ms，按轮次顺序；列 = 该轮该插件首调）：

| 轮 | echo.ping | monitor.disks | logs.sources |
| ---: | ---: | ---: | ---: |
| 1 | 12.6259 | 16.8537 | 22.6326 |
| 2 | 13.0769 | 8.9847 | 16.7403 |
| 3 | 13.9192 | 17.6044 | 9.6558 |
| 4 | 8.8369 | 14.6126 | 18.3699 |
| 5 | 9.5129 | 13.4908 | 17.2158 |
| 6 | 17.8410 | 10.0496 | 14.2628 |
| 7 | 9.5971 | 17.4342 | 13.4677 |
| 8 | 18.4809 | 14.5313 | 10.8513 |
| 9 | 13.1986 | 9.1422 | 17.0466 |
| 10 | 13.8656 | 17.6034 | 9.6254 |
| 11 | 16.9715 | 9.4470 | 12.7351 |
| 12 | 12.4550 | 8.6056 | 16.1573 |
| 13 | 9.7421 | 13.7403 | 17.3033 |
| 14 | 9.8633 | 13.8738 | 17.2832 |
| 15 | 9.7296 | 17.5913 | 13.6015 |
| 16 | 7.7983 | 15.4534 | 11.4578 |
| 17 | 13.4376 | 17.4461 | 9.1494 |
| 18 | 9.8110 | 16.9130 | 12.8968 |
| 19 | 15.1891 | 18.9839 | 10.8521 |
| 20 | 10.4175 | 14.2775 | 18.1286 |

| 统计口径 | n | p50 | p95 | max | mean |
| --- | ---: | ---: | ---: | ---: | ---: |
| 三插件合并（逐调用） | 60 | **13.6015** | **18.3699** | 22.6326 | 13.7074 |
| `echo.ping` | 20 | 12.4550 | 17.8410 | 18.4809 | 12.3185 |
| `monitor.disks` | 20 | 14.5313 | 17.6044 | 18.9839 | 14.3319 |
| `logs.sources` | 20 | 13.6015 | 18.3699 | 22.6326 | 14.4717 |
| 轮级 wall（三调用全部返回） | 20 | 17.7040 | **19.3570** | 23.2370 | — |

- 每轮三插件前置断言 `stopped, pid=0` 共 60/60；调用后 60/60 `pid>0`；60/60 响应 200。
- 同轮 kored 启动到 healthz 200：42.143–63.121 ms（不计入样本）；loadavg 6.09–6.24。
- 并发首调未触发槽位拒绝（`MaxSlots` 默认 3，三 lazy 恰好占满；未发生 resident 混合与 LRU 驱逐）。

### 3.1 方法成本归因（为什么补充口径的 `monitor.system` 是 ~215 ms）

`monitor.system` 需要两次读 `/proc/stat` 求 CPU 差分，中间 **固定 sleep 200 ms**；这是插件的测量窗口，不是内核冷启动。冷/热对照（同实例、重启后先冷调再热调）：

| 场景 | 冷启（重启后首调，ms） | 热调（同进程第二次起，ms） | 冷启增量（ms） |
| --- | ---: | ---: | ---: |
| `monitor.system` | 215.997 | 203.455 / 203.597 | ≈ 12.5 |
| `monitor.disks` | 8.117 | 1.583 / 1.286 | ≈ 6.5 |

- 代码证据：`kore-plugin-monitor/internal/monitor/collector.go:15` `DefaultSampleInterval = 200 * time.Millisecond`；`collector.go:57` `System()` 内 `collector.go:110` `c.sleep(interval)` 后二次采样；`internal/monitor/call.go:21` 的 `monitor.system` 分支直接走 `exec.System`。
- 结论：`monitor.system` 首调 ≈ 200 ms 方法窗口 + 约 10–15 ms 冷启与 HTTP 开销。因此 3 插件主口径改用无采样 sleep 的 `monitor.disks`，SLO 判定针对**内核 lazy 冷启动**本身。

补充口径的 20 轮原始数据（`monitor.system` 首调，ms）：

```text
[218.8099, 224.2513, 223.0852, 218.5350, 218.8880, 219.0436, 220.2380, 218.6618,
 215.4474, 218.2660, 215.5815, 225.1869, 222.2127, 215.0309, 214.9833, 225.0362,
 219.5326, 219.5659, 218.5674, 219.7454]
```

| 统计口径 | n | p50 | p95 | max |
| --- | ---: | ---: | ---: | ---: |
| `monitor.system` 首调 | 20 | 218.8880 | 225.0362 | 225.1869 |
| 三插件合并（含 system） | 60 | 15.1900 | 223.0852 | 225.1869 |
| 轮级 wall（含 system） | 20 | 219.1850 | 225.3400 | 225.7240 |

- 同批次 `echo.ping` p95 14.4880 ms、`logs.sources` p95 17.5318 ms，说明 223 ms 的抬升只来自 `monitor.system` 方法本身，而非三插件并发或内核冷启。
- 本补充口径合并 p95 仍 **≤300 ms**（余量 1.34×；monitor 单插件 p95 225.0362 ms，余量 1.33×），即使用户首屏直接调用 `monitor.system`，SLO 也未超。

## 4. V1-GOALS §1.4 判定

| 场景 | 统计口径 | 实测 p95（ms） | 阈值（ms） | 判定 | 余量 |
| --- | --- | ---: | ---: | --- | ---: |
| 单插件（echo 0.1.7） | n=20 逐次冷启 | **9.0506** | 300 | **PASS** | ≈33× |
| 3 插件并发首调（主口径） | n=60 逐调用 | **18.3699** | 300 | **PASS** | ≈16× |
| 3 插件并发首调（主口径，轮级） | n=20 wall | **19.3570** | 300 | **PASS** | ≈15× |
| 3 插件并发首调（补充：monitor.system） | n=60 逐调用 | **223.0852** | 300 | **PASS** | ≈1.34× |

- 单插件与 3 插件场景的 p95 均远低于 300 ms；SLO 口径为「超了不失败但要记录」，本轮**没有超阈样本**（主口径 80 个单调用样本全部 ≤22.6326 ms；补充口径 60 个样本全部 ≤225.1869 ms）。
- 不将「PASS」外推为「任意插件、任意机器都 ≤300 ms」：本轮只覆盖 3 个代表性 lazy 插件与单机（§7）。

## 5. 分布与原因（进程启动 / 插件 init / loadavg）

1. **进程启动主导**：冷启增量约 6.5–12.5 ms（§3.1 热/冷对照），量级与 `fork/exec` + UDS 握手 + 首个协议往返一致；`echo` 的 6.89–9.21 ms 是三者中最小的二进制/初始化路径。
2. **插件 init 不是原因**：`monitor` 的 ~200 ms 来自方法内固定采样窗口（代码见 §3.1），热调同样 203 ms；`logs`/`echo` 冷热差仅数 ms，未观察到重初始化或配置加载放大。
3. **loadavg**：采样期 5.79–8.14（24 vCPU）；样本随轮次波动 ±2–5 ms，未随 loadavg 单调变化，也未出现成簇离群。**不把 ms 级差异归因到负载**，只作为环境记录。
4. **无调参**：本轮未改 `GOGC`/`GOMEMLIMIT`/`idle_timeout_s`/`sample_interval_ms`/槽位配置；未清 page cache、未绑核。
5. **未超 SLO，故不进入「原因分析 → 优化卡（G-22）」流程**；如后续要压 `monitor.system` 首屏延迟，那是插件方法成本问题（可显式传 `sample_interval_ms` 或改用 `monitor.disks`/缓存的 `monitor.sample`），不属于内核 lazy 冷启动。

## 6. 隔离 / 纪律 / 安全

- 隔离实例：`/tmp/lazy-r4/a` 与 `/tmp/lazy-r4/b`（bin/config/state/run/log 全落该目录），`--config` + `--state-dir` 显式指定，端口 **18994**；`Popen(..., stdin=DEVNULL, start_new_session=True)`，每轮 SIGTERM 等待退出。
- 凭据：24 字符随机口令，仅存在于隔离 0600 临时文件与 harness 内存；经 `admin-password --set --stdin` 写入隔离配置；口令不进 argv / stdout / 本报告（G-30）；目录删除后复验 `GONE`。
- 运行态资产：未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 8787 主实例 / 宿主 `bin/kored`（sha 与 mtime 测前测后一致）。**本轮未改动主实例的运行态配置**（G-29 声明）。
- 生产代码零改动；未 bump、未发版、未 push/tag；未改任何测试 / 评测 / E2E 资产（本轮唯一产物是本报告）。
- 一次性 harness（`measure.py` / `measure_system.py` / `probe.py` / `smoke*.py`）全部写在隔离目录内，随目录一并删除；**未落工作区**。

## 7. 诚实边界

1. **只测 restart 路径**：复位靠重启 kored 回到 lazy stopped；未测 `idle_timeout_s=60s` 自然回收后的冷启（每样本需等 ≥60 s，20 样本 >20 min），两条路径的冷启实现同源（`ensureLazy`→`startIfNeeded`），但本报告不对 idle 路径的数值做外推。
2. **进程级冷启，不是机器级冷启**：首轮之后插件二进制已在 OS page cache；测的是「新进程 exec + 握手」，不是「刚开机、二进制不在 cache」的最坏情况。
3. **单机单实例**：24 vCPU / Linux 7.0.0-44；客户端单进程 Python、每请求新建 TCP（connect/close 计入），数值是端到端保守观测，不是内核冷启的内部耗时。
4. **3 插件主口径的方法选择**：为隔离内核冷启动，选用自身成本可忽略的 `monitor.disks`；`monitor.system`（含 200 ms 采样窗口）单列为补充口径并给出代码证据，两者不混算。若评审要求「用户首屏实际调用的方法」才算数，以补充口径 p95 223.0852 ms 为准，仍 PASS。
5. 未测：4+ lazy 并发、`MaxSlots`/`resident_max` 驱逐与 LRU、resident+lazy 混合、oneshot、arm64 与其它发行版、商店安装路径（本轮用 CLI 本地包 + 显式 sha256）。
6. loadavg 5.79–8.14 高于空载；未做空载对照与跨时段重复全量（单插件 20 样本 1 组；3 插件主口径/补充口径各 20 轮，互为独立批次）。
7. 未采 pprof / CPU profile / 内存曲线；不将 ms 级差异归因 GC。
8. **8787 前值未单独打点**：开工首查发生在采样结束后的 21:40（healthz=200）；等价证据是主实例 pid `3739451` 自 14:16:46 起持续运行、测后 lstart 未变，且本轮只写 `/tmp`——如实记录，不补造「测前 200」时间戳。

## 8. 清理回读（命令 + 退出码 + 关键输出）

```text
$ ls -d /tmp/lazy-r4 /tmp/gocache-lazy
  /tmp/gocache-lazy
  /tmp/lazy-r4
$ du -sh /tmp/lazy-r4 /tmp/gocache-lazy
  28M	/tmp/lazy-r4
  126M	/tmp/gocache-lazy
$ chmod -R u+w /tmp/lazy-r4
$ rm -rf /tmp/lazy-r4 /tmp/gocache-lazy
  exit=0
$ for d in /tmp/lazy-r4 /tmp/gocache-lazy; do test -e "$d" && echo "$d STILL_EXISTS" || echo "$d GONE"; done
  /tmp/lazy-r4 GONE
  /tmp/gocache-lazy GONE
$ pgrep -af '/tmp/lazy-r4/bin/kored' | grep -v pgrep
  → NO_LAZY_R4_PROCESS（无残留进程）
$ ss -ltn | grep ':18994'
  → PORT_18994_FREE
$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz
  → 200
$ ss -ltn | grep ':8787'
  → LISTEN 127.0.0.1:8787（主实例全程未动、未重启）
$ ps -o pid,lstart -p 3739451
  → 3739451 一 11月 30 14:16:46 2026（测后不变）
$ sha256sum bin/kored
  → 751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8（与测前一致，mtime 未变）
```

> 注：`/tmp` 下另有他人遗留文件（如 `casecheck-before.*`），非本卡产物，未删除（不越权动他人文件）。

## 9. 交付

- 唯一新增文件：`.agents/verify/lazy-coldstart-r4.md`（本文件）。不改生产代码、不 bump、不发版、不 push/tag、不改测试/评测资产。
- 提交：`[agent:lazy-coldstart] docs(verify): lazy 冷启动 p95 隔离实测（单插件/3 插件，300ms SLO）`（精确 `git commit -m ... -- .agents/verify/lazy-coldstart-r4.md`）。
- 独立复核另派（G-09），不复用本报告结论。
