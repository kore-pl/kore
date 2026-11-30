> 状态: 实测 · 归属: verifier（resource-load / task-3）· 更新: 2026-11-30 · 里程碑: v1.0（补 G07）

# G07 补齐：常驻插件满载 + 主壳 goroutine 实测（G-03 / G-19）

- 执行者：`resource-load`（verifier 角色，非实现者）｜对象：**隔离实例**（`/tmp` 独立 config/state/run/log，`127.0.0.1:18891`），**未碰 8787 主实例、未改主配置**
- 结论：**无硬红线超线**；本轮补齐「满载 + goroutine」两项缺口；13.18 / 17.8 两处口径已按可核对证据拆解（见 §7）
- 边界速览：满载 = **2 个 resident**（索引内唯一可常驻组合）；**无 cgroup 限额**（portable 形态，日志明示限额不生效）

## 1. 环境与固定快照

| 项 | 值 |
| --- | --- |
| 仓库 / HEAD（构建时） | `kore` @ `aea2404ef4dd80b71880cfe96e8ad4d18f845f05` |
| 构建时工作树 | dirty：50 个未跟踪/改动条目，`git diff --stat` = `4 files changed, 18 insertions(+), 32 deletions(-)`（**其它轨道的未提交改动，不在本任务写域**） |
| Go | `go1.26.8 linux/amd64`；`CGO_ENABLED=0 GOAMD64=v1`；`CLK_TCK=100`；`nproc=24`；kernel `7.0.0-44-generic` |
| 固定二进制 | `/tmp/kored-res-load/kored`，**13,525,154 B = 12.90 MiB**，`sha256=343373ba3aaa57401cc2a1ebf2882d755a048fb2928fe814a026af4aa8c38983` |
| 插件包 | `site-0.9.0.tar.gz`（2,959,443 B，sha256 `781ffe8b9976…850f3`）、`terminal-0.2.2.tar.gz`（1,522,789 B，sha256 `7b9013f42df1…30ec2`） |
| 运行参数（serve 日志实测） | `gogc_percent=50`、`gomemlimit_bytes=6291456`（6 MiB）、`gomaxprocs=8` |

**快照锚点以二进制 sha256 为准，不以 HEAD 为准**：本轮 16:04→16:13 期间其它轨道连续提交，HEAD 依次变为 `aea2404e` → `8099bf56` → `2865edc3`，但同一工作树内容重复构建产出**同一 sha256 `343373ba…`**（本任务 4 次构建全部一致），证明测量对象未被源码漂移污染。以下全部读数出自该二进制，单次运行内不重建。

## 2. 隔离环境与命令原文（含退出码）

```bash
# 构建（固定快照）
$ CGO_ENABLED=0 GOAMD64=v1 go build -trimpath -buildvcs=false \
    -ldflags="-s -w -X main.version=0.1.1" -o /tmp/kored-res-load/kored ./cmd/kored
build_rc=0  size=13525154  sha256=343373ba3aaa57401cc2a1ebf2882d755a048fb2928fe814a026af4aa8c38983

# 隔离配置（state/run/log 全落 /tmp，index_dir 只读指向真实索引）
$ cat /tmp/kore-res-load/config-full.yaml
server: {addr: "127.0.0.1:18891"}   # 非 8787
auth: {admin_username: "admin", ..., initialized: true, must_change_password: false}   # 口令 ***
paths: {state_dir: "/tmp/kore-res-load/state", run_dir: "/tmp/kore-res-load/run",
        log_dir: "/tmp/kore-res-load/log", index_dir: ".../kore-plugins/index"}
resources: {resident_max: 2}

# 离线装包（**必须先停 serve**：install 与 serve 独占 state.db）
$ /tmp/kored-res-load/kored install --config .../config-full.yaml \
    --package .../kore-plugin-site/dist/site-0.9.0.tar.gz --sha256 781ffe8b…
installed site 0.9.0
install_site_rc=0
$ ... --package .../kore-plugin-terminal/dist/terminal-0.2.2.tar.gz --sha256 7b9013f4…
installed terminal 0.2.2
install_term_rc=0
# 注：当前 CLI 的 `install --package` 已强制 `--sha256`（不传则 rc=2，原文提示
#     "必须提供 --sha256 <64位小写hex>"）；本报告所有 install 均带该参数。

# 起服务（GOTRACEBACK=all 供后续 SIGQUIT dump）
$ GOTRACEBACK=all /tmp/kored-res-load/kored serve --config .../config-full.yaml &
serve_pid=152  health=200  plugin_procs=0        # 装好但 desired=disabled → 0 个插件进程（空载定义）

# 登录 + 启用（CSRF 双提交：cookie kore_csrf + 头 X-Kore-CSRF）
$ curl -c jar -X POST .../api/v1/auth/login -d '{"username":"admin","password":"***"}'
login_http=200
$ curl -b jar -H "X-Kore-CSRF: $CSRF" -X POST .../api/v1/plugins/site/enable
site enable_http=200  state=ready lifecycle=resident pid=314 version=0.9.0
$ curl -b jar -H "X-Kore-CSRF: $CSRF" -X POST .../api/v1/plugins/terminal/enable
terminal enable_http=200  state=ready lifecycle=resident pid=321 version=0.2.2
```

采样命令（原文）：

```bash
# VmRSS：12 次 × 5s = 60s 窗口，取中位数（G-03 口径：稳定 60s 后取中位数）
awk '/^VmRSS:/{print $2}' /proc/<pid>/status
# 线程 / fd
ls /proc/<pid>/task | wc -l      #  → 线程数
ls /proc/<pid>/fd   | wc -l      #  → 打开 fd
# 60s 空闲 CPU：/proc/<pid>/stat 的 utime(14)+stime(15) 差值，ticks × 1000 / CLK_TCK
awk '{print $14+$15}' /proc/<pid>/stat
# 出站连接
ss -tnp | grep -c "pid=<pid>,"
# goroutine（red-line 口径，产品一等源）
curl -b jar .../api/v1/system/metrics      # → goroutines = runtime.NumGoroutine
# goroutine（原始 dump）
kill -QUIT <pid>                           # GOTRACEBACK=all；进程随之退出（隔离实例）
grep -cE '^goroutine [0-9]+ ' serve.out
```

## 3. 原始读数

### 3.1 主壳空载（2 插件已装、desired=disabled，serve 已起 60s 稳定）

```text
EMPTY rss_median_kib=14852  min=14852  max=14868  n=12
EMPTY series=14868 14868 14868 14868 14868 14868 14852 14852 14852 14852 14852 14852
EMPTY threads=14  fd=9  cpu_ticks=1  cpu_ms_60s=10  outbound=0
EMPTY api: rss_kib=14896  goroutines=9
```

### 3.2 满载（site + terminal 同时 resident，启用后 60s 稳定）

```text
residents_pids=314 321   count=2
FULL kored_rss_median_kib=15052  min=15052  max=15068  n=12
FULL kored_series=15052 15052 15052 15052 15052 15052 15068 15068 15068 15068 15068 15068
FULL kored_threads=15  kored_fd=15  cpu_ticks=0  cpu_ms_60s=0  outbound=0
FULL api: rss_kib=15088  goroutines=11

PLUGIN name=site      pid=314 rss_median_kib=9244  series=9244×12（12 点全部 9244）threads=5 fd=6 cpu_ms_60s=0
PLUGIN name=terminal  pid=321 rss_median_kib=6504  series=6504×12                    threads=5 fd=6 cpu_ms_60s=0
TOTAL plugin_rss_sum_kib=15748  residents=2
```

进程形态（`ps` 实测）：`site` 的可执行文件为 `/tmp/kore-res-load/state/plugins/site/0.9.0/bin/site`、`terminal` 同理（独立进程 + 独立 UDS，符合 G-04）。

### 3.3 主壳 goroutine（SIGQUIT dump + NumGoroutine 双读数）

```text
dump_total_goroutine_lines=25   dump_has_goroutine0=1     # 含 goroutine 0（m0 伪条目）
dump_sigquit_line=SIGQUIT: quit
dump_first_stacks（节选）:
  goroutine 1  [select]                     ← 主 goroutine（waitForExit 退出信号 select）
  goroutine 17 [select, locked to thread]   ← os/signal 接收
  goroutine 33 [syscall]
  goroutine 18 [select]                     ← internal/core/scheduler（唯一 ticker）
  goroutine 19/49/65 [select]               ← net/http.(*Server).Serve ×3（accept 循环）
  goroutine 2..15: force gc / GC sweep / GC scavenge / GOMAXPROCS updater / finalizer / cleanup / GC worker ×8
```

符号命中（同一 dump 上逐栈 grep，`stacks` = 命中的 goroutine 数）：

| 符号 | 命中 | 含义 |
| --- | --- | --- |
| `os/signal` | **1** | 信号接收 goroutine（计入 NumGoroutine） |
| `net/http.(*conn).serve` | **0** | **无在途请求处理**（dump 前 45s 静置，无业务请求） |
| `net/http.(*Server).Serve` | 3 | HTTP / UDS accept 循环（TCP 管理面 + 2 个 UDS） |
| `internal/core/scheduler` | 1 | 唯一允许的周期来源（G-19 白名单），单实例单 ticker |
| `supervisor` | 2 | 插件监管侧常驻 goroutine |

## 4. 判定表（实测 vs 红线）

| 指标 | 实测 | 红线 | 判定 |
| --- | --- | --- | --- |
| 主壳空载 VmRSS | **14,852 KiB = 14.50 MiB**（中位，min 14,852 / max 14,868，n=12） | ≤16 MiB（16,384 KiB） | **达标**（余量 1,532 KiB）；超目标 8 MiB，按 G-03 记 WARN + 趋势 |
| 主壳满载 VmRSS | **15,052 KiB = 14.70 MiB**（中位，min 15,052 / max 15,068） | ≤16 MiB | **达标**（余量 1,332 KiB） |
| 单常驻插件 RSS | site **9,244 KiB = 9.03 MiB**；terminal **6,504 KiB = 6.35 MiB** | ≤24 MiB / 个 | **达标**（余量 14.97 / 17.65 MiB） |
| 常驻合计 RSS | **15,748 KiB = 15.38 MiB** | ≤48 MiB（49,152 KiB） | **达标**（余量 33,404 KiB） |
| 同时常驻数 | **2** | ≤3（推荐 ≤2） | **达标** |
| goroutine | **11**（`runtime.NumGoroutine`，满载；空载 9） | ≤20 | **达标**（余量 9） |
| 主壳线程数 | 空载 14 / 满载 **15** | （≤20 旁证） | **达标** |
| 主壳 fd | 空载 9 / 满载 **15** | ≤64 | **达标**（余量 49） |
| 插件 fd | site 6 / terminal 6 | ≤64 | **达标** |
| 空闲 CPU（60s） | 主壳 空载 **10 ms** / 满载 **0 ms**；site 0 ms；terminal 0 ms | ≤60 ms/60s | **达标** |
| 出站连接 | 主壳 0 | 0 | **达标** |
| 单二进制 | 13,525,154 B = **12.90 MiB** | ≤25 MiB | **达标**（>目标 15 MiB，WARN 级，非本任务判据） |

**结论：0 项超红线，0 项需返工。**

## 5. goroutine 口径说明（为什么 dump 与红线数不一样）

1. **红线口径是 `runtime.NumGoroutine`**（`/system/info.goroutines`、`/system/metrics.goroutines`），本任务满载读数 **11**。
2. **SIGQUIT dump 打印 24–25 条 `goroutine N` 头**（两次独立采样：25 条含 `goroutine 0`、24 条不含），其中 `goroutine 0` 是 m0 伪条目、不是可调度 goroutine；其余 24 个里 **13 个是 Go 运行时系统 goroutine**（GC worker ×8 / GC sweep / GC scavenge / force gc / GOMAXPROCS updater / finalizer / cleanup 等，Go 以 `ngsys` 单列，`NumGoroutine` 不计入）。
3. 因此 **dump 行数与「goroutine ≤20」红线不可直接比较**；用 dump 行数判红线会虚高约 2 倍。历史报告用线程数（16）作代理指标，同样不等价。
4. **是否含运行中请求**：否。`net/http.(*conn).serve` 在 dump 中**命中 0 栈**（dump 前静置 45s、无业务请求），说明 11 个 goroutine 中没有在途 handler。
5. **是否含信号处理**：是。`os/signal` 命中 1 栈（信号接收，常驻），主 goroutine 亦阻塞在退出信号的 `select` 上——这是常驻成本的一部分，不是泄漏。

## 6. 边界（口径与不可比项）

1. **「满载」定义 = 2 个 resident**，不是"插件全装"。索引 `kore-plugins/index/plugins.json` 当前 24 个插件中 **只有 `site` 与 `terminal` 的 `lifecycle=resident`**（其余 22 个为 `lazy`）；且 supervisor 的 `defaultResidentMaxSlots=2`，第 3 个 resident 会被槽位保护以 `E_RATELIMIT` 拒绝（`cmd/kored/serve_runtime.go:240` 只 WARN 不阻断启动）。**同时常驻 3 个在当前产品配置下不可达**，故「≤3」只验证到上界 2。
2. **任务卡假设 file/backup 为 resident，与事实不符**：`kore-plugin-file/info.json`、`kore-plugin-backup/info.json` 均为 `lifecycle=lazy`（索引同值），serve 启动不会拉起，故未纳入满载；未加载插件原因即"非 resident"，不是加载失败。
3. **无 cgroup 限额**：serve 启动日志 `WARN 环境降级 detail="cgroup 委派不可写，限额不生效"` → 本机为 portable 形态，`resources.memory_mb` 只做观测阈值，不 cgroup 限杀；所以本轮 RSS 是「无上限」真实占用，不因限额被动回收。
4. **`RssFile` / `RssShmem` 拆分不可跨环境比较**：本轮二进制与插件二进制位于 `/tmp`（tmpfs），代码页计入 **`RssShmem=9,640 KiB`、`RssFile=8 KiB`**；历史 13.18 那次二进制在工作区磁盘，同口径字段为 `RssFile=8,564 KiB`。**只有 `VmRSS` 可比**，拆分字段取决于文件系统类型（见 §7）。
5. 未测：lazy 插件活跃态 RSS（本轮只测 resident）；SSE 长连接下的 goroutine 增长（`/events` 无客户端接入）；systemd 干净环境下的 fd 继承差异（本实例由 shell 启动，fd 9/15 含继承，但余量 49 充足，不影响判定）。
6. **未改动主实例运行态**：`.kore-local.yaml` 前后 `mtime/size` 完全一致（`2026-11-25 20:15:44.752489766 / 1734 B`），`127.0.0.1:8787/-/healthz` 前后均 `200`；本次只用 `--config` 指向 `/tmp` 隔离配置，未起 systemd，未写主 state/run/log。
7. 清理已回读确认：隔离目录已删（`dir_exists=no`）、`18891/18892/18893/18894` 均无监听（`listener=0`）、无残留 `kore-res-*` 进程（`procs=0`）。
8. **可复现性前提**：本机 bash 沙箱每次调用为独立 mount namespace，`/tmp` 挂载为 per-call tmpfs（`bwrap --tmpfs /tmp`），跨调用不可见。因此"构建 → 装包 → serve → 60s 采样 → SIGQUIT → 清理"必须在**同一次调用**内完成；上文的 pid（152/314/321）属于该次运行的命名空间，重跑会变。

## 7. 口径对比：13.18 MiB vs 17.8 MiB vs 本轮

| 来源 | 值 | 采样条件（可核对） | 与当前可比性 |
| --- | --- | --- | --- |
| `.agents/verify/v1-budget-measure.md`（2026-11-23，主实例 pid 608004） | **13,496 KiB = 13.18 MiB** | `make mem` 60s 中位数；**空载 0 插件**；二进制 **10,477,730 B = 9.99 MiB**；shell 启动（非 systemd） | 口径同源（60s 中位），**可比** |
| `.agents/HANDOFF.md:334` / `:404`（2026-11-24 R17 终验）与 `.agents/verify/ui-p1-verification.md:89`（监控卡渲染值） | **≈17.8 MiB**（一位小数近似） | **无原始命令、无中位数、无采样窗口**；来源是交接摘要的近似值 + 前端监控卡上的一次点采样 | **不可比**（缺采样条件，只能标注"历史近似值"） |
| 本轮（2026-11-30，隔离实例） | **空载 14,852 KiB = 14.50 MiB；满载 15,052 KiB = 14.70 MiB；请求风暴后静置 60s = 15,564 KiB = 15.20 MiB** | 60s 中位（12 点）；二进制 **13,525,154 B = 12.90 MiB**；隔离实例；无 cgroup 限额 | 基准值 |

### 7.1 13.18 → 14.50 MiB 的 +1,356 KiB 可以逐项对上（同口径实测量化）

| 构成 | 2026-11-23 | 本轮空载 | 差值 |
| --- | --- | --- | --- |
| code pages（历史 `RssFile` / 本轮 `RssShmem`，tmpfs 计账差异） | 8,564 KiB | 9,640 KiB | **+1,076 KiB** |
| 匿名堆（`RssAnon`） | 4,932–4,988 KiB | 5,216–5,260 KiB | **+284 KiB** |
| 合计 | 13,496–13,552 KiB | 14,852–14,900 KiB | **+1,356 KiB（与实测差值 1,356 KiB 一致）** |

- 主因是**二进制从 9.99 MiB 涨到 12.90 MiB**（+2.91 MiB 磁盘体积，按需分页后常驻 +1.05 MiB），不是堆膨胀（堆仅 +284 KiB）——符合 G-03「防膨胀按增量判」的判据。
- 口径差异还有两条次要项：本轮实例**装了 2 个插件但未启用**（catalog +2 条目、state.db 多 2 条记录，带来约数十 KiB 堆增量）；启动方式为 shell 直启（与历史主实例同类）。
- 结论：**13.18 与 14.50 不是"两处口径打架"，而是同一 60s 中位口径下、二进制体积增长 3 MiB 造成的可解释增量**；两者都在 16 MiB 红线内。

### 7.2 17.8 MiB 在当前 HEAD **无法复现**（不编造条件）

- 本轮尝试了三种形态，**最高只到 15.20 MiB**：空载 14.50 → 满载 14.70 → **480 次真实 API 请求（metrics/plugins/info/store，2,576 ms）× 静置 60s = 15.20 MiB**（`RssAnon` 5,260→5,732 KiB 后回落至 5,732，`immediate_after_burst=15,660 KiB`，settle 后 15,564–15,600 KiB）。
- 即：**请求期分配只带来约 +0.5 MiB 且静置后大部分回落**，不足以解释 17.8（差 2.6 MiB）。17.8 的唯一来源是交接摘要的 `≈` 近似 + 前端监控卡的一次点采样，**没有原始命令、没有中位数、没有采样窗口**，因此无法判定其形态（是否含插件、是否 systemd 启动、是否 `ps` 而非 `VmRSS`、是否更早的二进制）。
- 诚实结论：**当前 HEAD 的可复现区间是 14.50–15.20 MiB；17.8 MiB 不可复现，且按现有证据不能归因到任何单一条件**。若后续要以 17.8 作历史基线，必须补原始采样命令与窗口，否则按 G-03 应**弃用该数值**（同 7832 / 8472 / 6408 已作废的处理方式）。

## 8. 结论

1. **G07 的两项缺口（满载、goroutine）已补齐并用当前 HEAD 重测**：满载 14.70 MiB、常驻合计 15.38 MiB、2 个 resident、goroutine 11、fd 15、空闲 CPU 0–10 ms/60s，**全部在硬红线内，无超线、无需返工**。
2. **goroutine 红线应以 `runtime.NumGoroutine` 判定（11）**；SIGQUIT dump 的 24–25 行含 13 个运行时系统 goroutine 与 1 个 m0 伪条目，**不能直接对标 ≤20**。dump 同时证明：无在途请求、含 1 个信号接收 goroutine、1 个 scheduler ticker（G-19 白名单）。
3. **13.18 / 17.8 口径已分开**：13.18 与 14.50 同口径、可解释（二进制 +3 MiB 导致 code pages +1,076 KiB、堆 +284 KiB）；17.8 缺原始证据且当前不可复现，**按 G-03 建议弃用**。
4. 未改动主实例与主配置；隔离环境已按 trap 清理并回读确认无残留。
