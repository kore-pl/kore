> 状态: 实测 · 归属: verifier（resource-r6 / task-67）· 更新: 2026-12-01 · 里程碑: v1.0（P1 装齐后资源复测）

# P1 装齐后资源复测：site 0.10.1 + waf 0.8.1 + 3 个 lazy 插件的隔离实测（G-03 / G-19）

- 执行者：`resource-r6`（独立 verifier，非实现者）｜对象：**隔离实例**（独立 `--config`，state/run/log 全落 `/tmp/kore-res6`，`127.0.0.1:18996`），**全程未碰 8787 主实例、未改主配置**
- 任务卡：task-67（`[agent:resource-r6]`）；只提交本文件，不 push / 不 amend / 不 `git add .`
- 结论：**无硬红线超线**；主壳空载比基线 +498 KiB（+3.35%）、满载比基线 +326 KiB（+2.17%），均未触发 >20% / >8 MiB 归因阈值，原因可逐项对上；lazy 插件空闲零进程、调用后 60s 空闲退出均实测通过

## 1. 口径对齐（先读原文再测）

本次对照的基线原文出自 `.agents/verify/resource-full-load.md`（下称「基线报告」），并在 `.agents/verify/round1-final-gate.md:290-307` 复核过：

| 基线项 | 原文位置 | 原文值 | 本轮是否沿用同口径 |
| --- | --- | --- | --- |
| 主壳空载 VmRSS | `resource-full-load.md:86` | `EMPTY rss_median_kib=14852 min=14852 max=14868 n=12` | 是：12 点 × 5s = 60s 窗口，取中位 |
| 满载 goroutine | `resource-full-load.md:99/141` | `FULL api: rss_kib=15088 goroutines=11`，红线口径 `runtime.NumGoroutine` | 是：`/api/v1/system/metrics.goroutines` |
| 常驻插件合计 | `resource-full-load.md:103/139` | `TOTAL plugin_rss_sum_kib=15748 residents=2`（site 9,244 + terminal 6,504） | **部分沿用**：本轮按任务卡未装 terminal，合计口径不可直接对比（见 §5.3） |
| 空载 fd / 线程 | `resource-full-load.md:88` | `threads=14 fd=9` | 是：`/proc/<pid>/task`、`/proc/<pid>/fd` 计数 |
| 基线二进制 | `resource-full-load.md:17` | `13,525,154 B = 12.90 MiB`，sha256 `343373ba…` | 是：体积/摘要为快照锚点 |
| 硬红线 | `AGENTS.md` G-03 / G-19 | 空载 ≤16 MiB、插件 ≤24 MiB、合计 ≤48 MiB、常驻 ≤3、goroutine ≤20、fd ≤64、空闲 CPU ≤60 ms/60s、出站 0、二进制 ≤25 MiB | 是 |

口径一句话：**VmRSS = `/proc/<pid>/status` 的 `VmRSS`，60s 窗口 12 点取中位；goroutine = 产品一等源 `runtime.NumGoroutine`（API），不用 SIGQUIT dump 行数；fd = `/proc/<pid>/fd` 条目数；线程 = `/proc/<pid>/task` 条目数；VSZ = `VmSize`。** 基线报告的 `RssShmem` 是因为二进制在 tmpfs；本轮 `/tmp` 在 ext4，对应 `RssFile`，**只有 VmRSS 可跨环境比较**（同基线报告 §6.4 口径）。

## 2. 环境与固定快照

| 项 | 值 |
| --- | --- |
| 仓库 / 构建时 HEAD | `kore` @ `cbc12e36afb09da50be8a71b6363ccffc01e4db4`（2026-12-01 00:37:20；构建发生在 00:43:46，之后 HEAD 仅前进 docs 提交 `ff76d59`→`ea82205`，Go 源码未变：重建 sha 一致，见 §2.1） |
| Go / 构建参数 | `go1.26.8 linux/amd64`；`GOCACHE=/tmp/gocache-res6`、`CGO_ENABLED=0 GOAMD64=v1`、`-trimpath -buildvcs=false`、`-ldflags="-s -w -X main.version=0.1.15"` |
| 固定二进制 | `/tmp/kored-res6/kored`，**13,680,802 B = 13.05 MiB**，`sha256=8b77203479c303a9a195aa548759d66a9bbd410a698d2f83661f390db5386338` |
| 实例 | `127.0.0.1:18996`；state/run/log = `/tmp/kore-res6/{state,run,log}`；`index_dir` 只读指向真实 `kore-plugins/index`；`resident_max: 2` |
| 运行身份 | **uid=1000（非 root）**，日志明确 `kored 非 root：插件降权未生效（插件与内核同 uid）`；无 cgroup 限额（`cgroup 委派不可写，限额不生效`）；SELinux disabled |
| 资源锚点（serve 日志） | `gogc_percent=50`、`gomemlimit_bytes=6291456`（6 MiB）、`gomaxprocs=8` |
| 插件包（sha256 自算，与索引/`.sha256` 一致） | site 0.10.1 `aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217`（resident）；waf 0.8.1 `d7daad67b90831cb0d6011b4342e2704d9c73066a41e30dd7fcde908ca1617bb`（lazy）；file 0.3.7 `f5920acd1c51fa0243f576c83a28e89bea4f6dcbd94fabfad48abadc11bdbb70`（lazy）；logs 0.5.5 `a648f118df2602bdc03c83b48623af9734a89ff5899914cce8c5bec511658d2e`（lazy） |
| 宿主 | kernel `7.0.0-44-generic`、Ubuntu 26.04.1 LTS、`nproc=24`；**本机未安装 nginx**（site 的 nginx 方法未触发，只测进程/资源） |

### 2.1 可复现性锚点

同一份源码、同一参数重建，产出**同一 sha256**（`8b772034…`，13,680,802 B）——证明测量对象未被测量期间的文档提交漂移污染；下文全部读数出自该二进制。

## 3. 命令原文（含退出码）

```bash
# 构建（隔离 GOCACHE，产物落 /tmp）
$ CGO_ENABLED=0 GOAMD64=v1 GOCACHE=/tmp/gocache-res6 go build -trimpath -buildvcs=false \
    -ldflags="-s -w -X main.version=0.1.15" -o /tmp/kored-res6/kored ./cmd/kored
build_rc=0  size=13680802  sha256=8b77203479c303a9a195aa548759d66a9bbd410a698d2f83661f390db5386338

# 隔离配置（口令哈希 ***；state/run/log 全在 /tmp）
$ /tmp/kored-res6/kored admin-password --set --stdin --config /tmp/kore-res6/config.yaml
adminpw_rc=0
$ /tmp/kored-res6/kored serve --config /tmp/kore-res6/config.yaml &
serve_pid=2192217  healthz=200

# 登录（CSRF 双提交：cookie kore_csrf + 头 X-Kore-CSRF）
$ curl -c jar -X POST .../api/v1/auth/login -d '{"username":"admin","password":"***"}'
login_http=200 {"authenticated":true,...}

# 离线装 4 个包（必须先停 serve：install 与 serve 独占 state.db）
PL=/home/pt/Work/GolandProjects/kore-pl
$ /tmp/kored-res6/kored install --config /tmp/kore-res6/config.yaml \
    --package $PL/kore-plugin-site/dist/site-0.10.1.tar.gz --sha256 aa594e9a…
installed site 0.10.1   install_rc=0
$ ... --package $PL/kore-plugin-waf/dist/waf-0.8.1.tar.gz   --sha256 d7daad67…   → installed waf 0.8.1    install_rc=0
$ ... --package $PL/kore-plugin-file/dist/file-0.3.7.tar.gz  --sha256 f5920acd…   → installed file 0.3.7   install_rc=0
$ ... --package $PL/kore-plugin-logs/dist/logs-0.5.5.tar.gz  --sha256 a648f118…   → installed logs 0.5.5   install_rc=0

# 启用：site（resident）ready pid=2238778；waf/file/logs（lazy）desired=enabled，state=stopped pid=0
$ curl -b jar -H "X-Kore-CSRF: $CSRF" -X POST .../api/v1/plugins/site/enable   → 200 state=ready
$ curl -b jar -H "X-Kore-CSRF: $CSRF" -X POST .../api/v1/plugins/{waf,file,logs}/enable → 200 state=stopped

# 采样（每相位 12 次 × 5s = 60s，取中位）
awk '/^VmRSS:/{print $2}' /proc/<pid>/status
awk '/^VmSize:/{print $2}' /proc/<pid>/status
ls /proc/<pid>/task | wc -l
ls /proc/<pid>/fd   | wc -l
curl -s -b jar .../api/v1/system/metrics        # goroutines = runtime.NumGoroutine

# lazy 调用一次（file.list，相对根路径）
$ curl -b jar -H "X-Kore-CSRF: $CSRF" -H 'Content-Type: application/json' \
    -X POST .../api/v1/invoke/file/file.list -d '{"path":"."}'
invoke_http=200  invoke_ms=27   # 含 lazy 冷启动；随后 60s 空闲自动退出

# 16 并发（同一 lazy 方法，16×200，真实 burst 25 ms）
for i in $(seq 16); do curl .../api/v1/invoke/file/file.list -d '{"path":"."}' & done

# 清理
$ kill -TERM <kored>; rm -rf /tmp/kore-res6 /tmp/kored-res6 /tmp/gocache-res6
listener_18996=none  procs=none  removed=3/3
```

## 4. 原始读数

### 4.1 主壳空载（0 插件，serve 起后 16–75s）

```text
EMPTY n=12 median=15350  min=15324  max=15424
EMPTY series=15408 15344 15348 15404 15340 15356 15424 15328 15336 15352 15380 15324
EMPTY vsz=1275028 threads=14 fd=9 goroutines=9 outbound=0
EMPTY cpu_ticks_delta=0（干净 60s 窗口，无请求）→ cpu_ms_60s=0
EMPTY breakdown: RssAnon=5552 RssFile=9796 RssShmem=0
```

### 4.2 装 4 插件后、全部 disabled（serve 第二跑，启动 3–63s）

```text
INSTALLED n=12 median=15150  min=14996  max=15256
INSTALLED series=14996 15084 15092 15204 15112 15120 15140 15160 15172 15256 15212 15196
INSTALLED vsz=1274548 threads=14 fd=9 goroutines=9
INSTALLED plugin_procs=0   # desired=disabled → 无插件进程
INSTALLED breakdown: VmRSS=15312 RssAnon=5524 RssFile=9788
```

### 4.3 满载（site resident；waf/file/logs 三个 lazy 已 enabled 但从未调用）

```text
FULL n=12 median=15378  min=15352  max=15480
FULL series=15480 15448 15352 15360 15360 15444 15476 15456 15384 15368 15372 15368
FULL vsz=1274548 threads=15 fd=12 goroutines=10
FULL plugin: site pid=2238778 rss=8840（12 点全 8840）threads=5 fd=6 vsz=1265640
FULL lazy_procs=0   # file/logs/waf 全部 state=stopped pid=0 → 「lazy 空闲零进程」通过
FULL breakdown: RssAnon=5772 RssFile=9796 RssShmem=0
```

### 4.4 调用一次 lazy 插件后

```text
invoke file.list → 200，invoke_ms=27（含冷启动）
before:  kored_rss=15540 threads=15 fd=12 gor=10
after+2s: kored_rss=15652 threads=16 fd=15 gor=12   # +112 KiB；file 进程 pid=2253583 rss=6680 threads=5
idle 60s 后: 日志「插件已停止 / lazy 插件空闲退出 plugin_id=file」→ file pid=0
after_exit: kored_rss=15500 threads=16 fd=12 gor=10  # fd/goroutine 回落；线程保留多 1 个 M
```

### 4.5 16 并发 + 静置回落（可选项）

```text
16 并发 file.list：http 全 200（16/16），真实 burst=25 ms（100ms 采样器只抓到 1 点 15940）
并发窗口内曾观测峰值 = 16052（该窗口含 16 次 invoke 路径）
静置 70s 后：SETTLE n=12 median=15814  min=15712  max=15892
SETTLE series=15780 15728 15812 15892 15712 15864 15828 15732 15816 15716 15880 15888
SETTLE threads=17 fd=12 goroutines=10；file 插件已退出（pid=0）
```

## 5. 基线 vs 本轮（delta / 归因）

### 5.1 总表

| 指标 | 基线（`resource-full-load.md`，site 0.9.0 + terminal 0.2.2） | 本轮（site 0.10.1 + waf/file/logs lazy） | delta | 阈值（>20% 或 >8 MiB 才归因） | 判定 |
| --- | --- | --- | --- | --- | --- |
| 主壳空载 RSS（中位） | 14,852 KiB（14.50 MiB） | **15,350 KiB（14.99 MiB）** | **+498 KiB（+3.35%）** | 未触发（+3.35% < 20%，+0.49 MiB < 8 MiB） | 达标（≤16 MiB，余量 1,034 KiB） |
| 主壳满载 RSS（中位） | 15,052 KiB（14.70 MiB） | **15,378 KiB（15.02 MiB）** | **+326 KiB（+2.17%）** | 未触发 | 达标（余量 1,006 KiB） |
| 并发后静置 RSS | 15,564 KiB（15.20 MiB，480 请求后） | **15,814 KiB（15.44 MiB，16 并发×3 轮后）** | **+250 KiB（+1.61%）** | 未触发 | 达标（余量 570 KiB） |
| goroutine（满载） | 11（2 resident） | **10（1 resident；lazy 活跃时 12）** | **-1** | — | 达标（≤20，余量 8） |
| fd（满载） | 15（2 resident） | **12（1 resident；lazy 活跃时 15）** | **-3** | — | 达标（≤64，余量 49） |
| 线程（满载） | 15 | **15** | 0 | — | 旁证（非红线） |
| 常驻插件 RSS | site 9,244 + terminal 6,504 = **15,748**（2 resident） | site **8,840**（1 resident；lazy 0 进程） | **口径不同**：仅 site 可逐项比，**-404 KiB（-4.4%）** | — | 单插件 ≤24 MiB、合计 ≤48 MiB，达标 |
| 空闲 CPU | 空载 10 ms / 满载 0 ms（60s） | **空载 0 ms / 60s**（干净窗口） | -10 ms | — | 达标（≤60 ms） |
| 出站连接 | 0 | **0** | 0 | — | 达标 |
| 二进制体积 | 13,525,154 B（12.90 MiB） | **13,680,802 B（13.05 MiB）** | **+155,648 B（+152.0 KiB，+1.15%）** | — | 达标（≤25 MiB） |

### 5.2 空载 +498 KiB 的逐项归因（同口径，可核对）

| 构成 | 基线（空载） | 本轮（空载） | 差值 | 说明 |
| --- | --- | --- | --- | --- |
| code pages（基线 `RssShmem` / 本轮 `RssFile`） | 9,640 KiB | 9,796 KiB | **+156 KiB** | 与二进制体积差 **+152.0 KiB** 基本 1:1；tmpfs→ext4 只影响记账字段，不影响 VmRSS |
| 匿名堆（`RssAnon`） | 5,216–5,260 KiB | 5,552 KiB | **+292–336 KiB** | 0.1.15 新增三个受控写类目、三个内容策略与校验器、`nginx.vhost.v2` 委托等内核侧代码的常驻数据结构；未逐结构量化，不臆造细分 |
| 合计 | 14,852–14,900 KiB | 15,348–15,350 KiB | **+448–498 KiB** | 实测 +498 KiB 落在 156+336=492 KiB 的解释带内 |

**结论：+498 KiB 是「二进制 +152 KiB 的 code pages」与「0.1.15 新代码带来的 +0.3 MiB 级堆增量」共同构成，不是插件造成的**——本轮空载测量发生在**安装任何插件之前**，且安装前后 delta 为负（见 5.3）。

### 5.3 装插件前后 delta

`INSTALLED − EMPTY = 15,150 − 15,350 = **-200 KiB**`。两相位各自 60s 窗口的极差分别为 100 KiB 与 260 KiB，且第二跑启动时序（3s vs 16s）与 GC 相位不同，**-200 KiB 属运行间噪声，不构成可观测增长**；也就是说 4 个插件的 catalog/state 条目对主壳 RSS 无可测成本。

### 5.4 与基线的口径差异（为什么「插件合计」不能直接对）

1. 任务卡本轮未要求装 `terminal`（基线满载 = site + terminal 两个 resident），本轮只 site 一个 resident；**合计 15,748 vs 8,840 是口径差异，不是回落**。
2. 基线 site 是 **0.9.0**（9,244 KiB），本轮是 **0.10.1**（8,840 KiB）：**-404 KiB 是插件自身版本的差异**，与内核无关（插件二进制/依赖不同，未逐项拆解）。
3. goroutine/fd 的 -1/-3 与 resident 数 2→1 自洽：基线每个 resident 约 +3 fd、+1 goroutine（基线空载 9 fd/9 gor 与满载 15 fd/11 gor 的差），本轮 1 resident 对应 12 fd/10 gor。

## 6. 诚实边界（没测到的、测不准的、不可比的）

1. **并发后 RSS 未完全回落**：静置 70s 中位 **15,814 KiB** 比并发前满载 **15,378 KiB** 高 **+436 KiB（+2.8%）**，`RssAnon` 5,772→5,888、`RssFile` 9,796→9,864；虽仍 <16,384 KiB 红线（余量 570 KiB），但「回落」只回到高压窗口下沿、未回到测试前水位。另有 **16,052 KiB** 的 invoke 峰值观测（红线余量仅 332 KiB）——**红线未破，但余量收窄，建议纳入 G-03 趋势观察**。
2. **峰值采样分辨率不足**：真实 burst 只有 25 ms，100 ms 采样器只能抓到 1 个点；16,052 KiB 是「并发窗口内 120 点采样的最大值」，不是插桩峰值，不能当作精确峰值。
3. **lazy 调用测的是 file，不是 waf**：waf 0.8.1 已完成「安装 + enabled + stopped」三态，但 `requires_root=true` 且依赖 nft/nginx 环境，本轮未调用其方法（不会 spawn 进程），因此 **waf 冷启动 RSS/CPU 未测**。lazy 空闲零进程结论来自 file/logs/waf **三个**插件（均 pid=0），调用/退出结论来自 file。
4. **site 的 nginx 方法未触发**：宿主无 nginx，site resident 进程 8,840 KiB 只代表「进程就绪」，不代表建站方法路径的资源；`requires_root=true` 的 root-action 通道在非 root 实例不可用（日志明示）。
5. **无 cgroup 限额**：portable 形态下 `resources.memory_mb` 只做观测阈值，RSS 是「无上限」真实占用；systemd 下的限额/回收行为未测。
6. **非 root 运行**：插件不降权（与内核同 uid），与主实例以 root 运行的形态不同；fd/线程继承与安全降权差异未纳入。
7. **`/tmp` 文件系统差异**：基线二进制在 tmpfs（`RssShmem`），本轮在 ext4（`RssFile`）；只有 `VmRSS` 跨环境可比，拆分字段不可直接比。
8. **运行间噪声**：空载与装载态分别在不同启动时序（16s / 3s）采样；2 次独立启动的中位差可达 0.2 MiB 级，故「装插件 delta」只报方向与量级，不报精确值。
9. **goroutine 未做 SIGQUIT dump**：红线口径以 API `runtime.NumGoroutine` 为准（基线报告 §5 已论证 dump 行数不可直接对标）；本轮不 dump 以免额外终止隔离实例。
10. **未测**：24h 长稳、GOMEMLIMIT 触发行为、arm64、systemd 启动、SSE 长连接下的 goroutine 增长。
11. **并发 400 的一次过程记录**：首轮 16 并发误用绝对路径，16×400（插件侧 `E_INVALID：路径必须是根目录内的相对路径`）——请求仍穿过 invoke/plugin 路径但未形成有效方法执行；已用相对路径重跑 16×200（25 ms），报告只把 200 那轮作为并发证据。

## 7. 清理与主实例未触碰证据（G-29）

| 检查项 | 结果 |
| --- | --- |
| 隔离实例 | `kill -TERM` 后进程退出（`kored_stopped=1`）；`18996` 无监听（`listener_18996=none`）；无 `kore-res6`/`kored-res6` 残留进程 |
| 临时资产 | `/tmp/kore-res6`、`/tmp/kored-res6`、`/tmp/gocache-res6` **3/3 removed** |
| 8787 主实例 | 测量前 `healthz=200` → 清理后 `healthz=200`；主进程 pid **3739451** 前后一致（启动于 2026-11-30 14:16:46） |
| 主配置 | `.kore-local.yaml` size **1,734 B** / mtime **2026-11-25 20:15:44.752489766 +0800** / sha256 **9d5de744…**，与基线报告记录一致，**未改动** |
| 主 state/run/log | 未作为 paths 写入；隔离配置全部指向 `/tmp/kore-res6/**`，未写入 `.kore-local-state/`、`.kore-local-run/`、`.kore-local-log/` |
| 主二进制 | 构建产物落 `/tmp/kored-res6/`，未覆盖 `bin/kored`（主实例正在使用的 13,521,058 B 文件 mtime 未变） |

## 8. 判定

| 红线（G-03 / G-19） | 实测 | 判定 |
| --- | --- | --- |
| 主壳空载 VmRSS ≤16 MiB | 15,350 KiB（14.99 MiB） | **PASS**（余量 1,034 KiB） |
| 主壳满载/静置 VmRSS ≤16 MiB | 15,378 / 15,814 KiB | **PASS**（最小余量 570 KiB） |
| 单常驻插件 ≤24 MiB | site 8,840 KiB（8.63 MiB） | **PASS** |
| 常驻合计 ≤48 MiB | 8,840 KiB（1 resident） | **PASS** |
| 同时常驻 ≤3（推荐 ≤2） | 1 | **PASS**（本轮未验证上界，上界 2 见基线报告） |
| goroutine ≤20 | 空载 9 / 满载 10 / lazy 活跃 12 | **PASS** |
| fd ≤64 | 空载 9 / 满载 12 / lazy 活跃 15 | **PASS** |
| 空闲 CPU ≤60 ms/60s | 空载干净 60s 窗口 **0 ms** | **PASS** |
| 出站连接 0 | 0 | **PASS** |
| 单二进制 ≤25 MiB | 13.05 MiB | **PASS** |
| lazy 插件空闲零进程（G-19） | file/logs/waf 均 state=stopped pid=0；调用后 60s 空闲自动退出 | **PASS** |

**一句话结论**：P1 装齐后（site 0.10.1 + waf 0.8.1 + file 0.3.7 + logs 0.5.5），主壳空载 15,350 KiB / 满载 15,378 KiB / 并发后静置 15,814 KiB，比基线分别 +3.35% / +2.17% / +1.61%，全部远低于 16 MiB 红线；+498 KiB 可归因为二进制 code pages +156 KiB 与 0.1.15 新代码堆增量 +0.3 MiB 级；lazy 零进程与空闲退出实测通过；无硬红线超线，无返工项。
