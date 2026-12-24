# v10 内存 A/B · 第 23c 轮验证报告

- 日期：2026-12-10（Asia/Shanghai）
- 角色：verifier 子 agent（`v10-mem-ab2`），不复用实现者结论
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`，内核仓 `kore/`
- 代码基线：`kore` HEAD `53e34a5`；被测二进制 `bin/kored` sha256 `b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88`，14721186 B
- 主机：24 vCPU，Linux 7.0.0-44-generic，cgroup v2，24 P 上限收敛为 8
- 判据：**红线 16384 KiB（16 MiB）**，**目标 8192 KiB（8 MiB）**；余量 = 16384 − 实测中位（正 = 低于红线）
- 写域：本报告 + `kore/.tmp/kore-v10-mem-ab/**`；未改仓库代码/配置，未碰 8787 运行态，未提交、未推送
- 未跑 `KORE_REAL_FAULT`，未打印任何凭据

## 0. 结论摘要

1. **没有任何配置能「稳健低于红线并留 ≥1 MiB 余量」**。该判据要求最差一次中位 ≤ 15360 KiB；全部运行中最好的一次单跑也只有 15480 KiB（默认档 `baser2`），仍差 120 KiB。
2. **稳健低于红线（最差一次 < 16384）只有两个配置**：`GOMEMLIMIT=64MiB`（4/4 次，最差 16092，余量 292 KiB）与 `GOGC=30`（3/3 次，最差 16368，余量仅 16 KiB）。后者 16 KiB 远小于跨运行波动（约 1.2 MiB），且 23 次尝试才成功 3 次（见 §3），不能当作稳健。
3. 默认档**不稳健**：5 次里 1 次 16628 KiB，超红线 244 KiB；其余 4 次在 15480–16336。
4. 距 8 MiB 目标：最好的单次 15480 → 差 7288 KiB（约 7.1 MiB）；`GOMEMLIMIT=64MiB` 中位 16010 → 差 7818 KiB（约 7.6 MiB）。
5. **8 MiB 目标不是 GC 调参可达的**：仅 `RssFile`（文件页，9248–9848 KiB）一项就已超过 8192 KiB。GC 旋钮只影响 anon 堆的几百 KiB。
6. **启动期 fd 卫生竞态**（本轮新发现，见 §3）：`GOGC=30` / `GOMEMLIMIT=8MiB` 多数启动直接 fatal，这是本轮两个配置采不到数据的直接原因。

## 1. 方法

复用上一轮 A/B 留下的 `kore/.tmp/kore-v10-mem-ab/run-instance.sh` 与 `run-floor.sh`（未改动）：

- 每个 label 独立目录，独立 `config.yaml`（独立 `state_dir` / `log_dir` / `run_dir` / `index_dir` / UDS / 端口），互不干扰。
- 先 `kored admin-password --set --stdin` 引导，再用 `env -i PATH=… HOME=… LANG=C.UTF-8 <knobs> kored serve --config …` 启动；`<knobs>` 即 `GOGC=` / `GOMEMLIMIT=` 环境变量。
- 等 `/-/healthz` = 200，静置 5 s，然后每 1 s 采一次 `ps -o rss=`，共 **60 点**；同时记录 `/proc/<pid>/status`（VmRSS / VmHWM / RssAnon / RssFile / Threads）与 `/proc/<pid>/stat` 的 utime+stime 前后差。
- 采完 `SIGTERM`（必要时 `SIGKILL`），确认端口释放。
- 端口：18961–18971，均无监听；同一时刻只跑一个实例，避免互相干扰。
- floor 对照：`floor/` 是一个最小 Go 程序，`run-floor.sh` 同口径采样，用于估计运行时地板。

**数据口径修正**：`run-instance.sh` 的 `stats.txt` 直接取 `a[NR]`（第 NR 个样本）当 min/max，隐含「RSS 单调不减」假设。实测并非总是单调，例如 `gogc30r1/stats.txt` 写成「中位数 16148 · min 16156 · max 16152」，min > max 自相矛盾。本报告的 min/max/中位一律**先排序再计算**，`stats.txt` 只作为原始审计记录保留。

**数据来源**：`baseline1-3` / `gogc50` / `gogc100` / `memlimit64b` / `memlimit64c` / `floor-*` 为上一轮 A/B 的已有采样（第 0 步，本轮未重跑）；本轮新增 `baser1/r2`、`ml64r1/r2`、`gogc30r1-3`。`ml8r1-3` 与 `combo1` 未能采到数据（§3）。

## 2. 第 0 步数据保全

采样前先把 9 个有效目录的 `samples.txt` / `stats.txt` / `status-pre.txt` / `status-post.txt` 复制到 `.tmp/kore-v10-mem-ab/preserved-20261210/`，事后逐文件 `diff`，全部一致（`diff` 退出码 0）。原有数据未被任何运行覆盖。

## 3. 启动崩溃：fd 卫生竞态（本轮新发现）

### 症状（原文）

```
runtime: epollwait on fd 3 failed with 9
fatal error: runtime: netpoll failed
```

（另有一次 `failed with 22`，见 `gogc30c/serve.out`。）崩溃栈落在：

```
main.setRuntimeLimits()
	github.com/pengtang1024/kore/cmd/kored/serve_limits.go:54
main.runServe(...)
```

### 机制与证据

- `cmd/kored/main.go:40` 在 `main()` 第一行调用 `closeInheritedFDs()`；`cmd/kored/fd_hygiene_linux.go:32-44` 读 `/proc/self/fd`，对**所有 fd ≥ 3** 执行 `syscall.Close(fd)`。
- 源码注释假设「Go netpoll epoll/eventfd 在首次网络 I/O 才创建」，但实测：当 `GOGC` 很小或 `GOMEMLIMIT` 很小时，Go runtime 在 `main` 之前就发生 GC，`startTheWorld` 会调 `netpoll(0)`，从而提前创建 epoll fd（通常是 fd 3）；随后 fd 卫生把它关掉，下一次 `startTheWorld`（例如 `runtime.GOMAXPROCS(8)`）`epoll_wait` 就 EBADF / EINVAL。
- `GODEBUG=gctrace=1` 探针（`GOGC=30 GOMAXPROCS=8`）在崩溃前打印：
  ```
  gc 1 @0.001s 7%: ... 1->1->0 MB, 1 MB goal, ... 8 P
  gc 2 @0.003s 5%: ...
  gc 3 @0.004s 6%: ...
  gc 4 @0.004s 6%: ...
  ```
  即 main 之前已 GC 4 次。
- 对照探针：`GOGC=30 GOMAXPROCS=1` 能正常 healthz=200（仅诊断用，未用于采样数据）——P 数改变后 netpoll 初始化时机不同，进一步印证是「epoll fd 已被关」而非配置本身非法。
- 该现象不是本轮独有：上一轮遗留的 `gogc30` / `gogc30b` / `gogc30c` / `gogc40` / `memlimit8` / `memlimit8b` / `memlimit64` 目录的 `serve.out` 都是同一签名（`gogc30c` 为 EINVAL）。

### 影响与尝试次数

| 配置 | 成功 / 尝试 | 说明 |
| --- | --- | --- |
| `GOGC=30` | 3 / 23 | r1、r2、r3 各在多次失败后成功一次 |
| `GOMEMLIMIT=8MiB` | 0 / 27 | 全部同一签名失败，无数据 |
| `GOGC=30+GOMEMLIMIT=8MiB` | 0 / 9 | 全部失败，无数据 |
| `GOMEMLIMIT=64MiB` | 4 / 5 | 唯一失败是上一轮 `memlimit64` 首跑 |
| 默认档 / `GOGC=50` / `GOGC=100` | 全部成功 | — |

失败原文逐条保存在 `run-logs/*.log` 与各目录 `serve.out`。按任务要求，失败只记录、不中断整轮。

## 4. 全表

### 4.1 按配置汇总（KiB）

| 配置 | 成功次数 | 每次中位 | 全样本 min..max | 总体中位 | RssAnon | RssFile | CPU ticks/60s | 红线余量（最差..最好） | 稳健 < 16384 | ≥1 MiB 余量 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 默认（GOGC=50 / ML=512MiB） | 5 | 15480, 16120, 16140, 16336, 16628 | 15424..16628 | 16140 | 6072–6844 | 9348–9848 | 0 | −244..+904 | 否 | 否 |
| GOGC=50（显式） | 1 | 16816 | 16816..16816 | 16816 | 7096 | 9720 | 0 | −432 | 否 | 否 |
| GOGC=100 | 1 | 17068 | 17044..17068 | 17068 | 7284 | 9784 | 0 | −684 | 否 | 否 |
| GOGC=30 | 3 | 15792, 16148, 16368 | 15792..16368 | 16148 | 6344–6856 | 9448–9512 | 0 | +16..+592 | 是（仅 16 KiB） | 否 |
| GOMEMLIMIT=64MiB | 4 | 15844, 16000, 16020, 16092 | 15816..16092 | 16010 | 6152–6620 | 9248–9848 | 0–1 | +292..+540 | 是 | 否 |
| GOMEMLIMIT=8MiB | 0 | — | — | — | — | — | — | — | 无数据 | 无数据 |
| GOGC=30 + ML=8MiB | 0 | — | — | — | — | — | — | — | 无数据 | 无数据 |
| floor（默认，最小 Go 程序） | 1 | 5968 | 5968..5968 | 5968 | 1220 | 4748 | 0 | +10416 | 是 | 是 |
| floor（GOGC=30） | 1 | 6048 | 6048..6048 | 6048 | 1300 | 4748 | 0 | +10336 | 是 | 是 |

> 任务书写默认档「与已有 5 次合计 7 次」。实际无 knob 的既有运行只有 `baseline1-3`（3 次）；`gogc50` / `gogc100` 是显式 knob 的另一档，单列。本轮补 `baser1/r2` 后默认档共 5 次，如实列出，不凑 7。

### 4.2 逐次明细（KiB，60 点/次）

| label | 配置 | n | 中位 | min | max | RssAnon | RssFile | CPU Δticks | 红线余量 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline1 | 默认 | 60 | 16628 | 16624 | 16628 | 6844 | 9784 | 0 | −244 |
| baseline2 | 默认 | 60 | 16140 | 15868 | 16140 | 6292 | 9848 | 0 | +244 |
| baseline3 | 默认 | 60 | 16336 | 16336 | 16336 | 6488 | 9848 | 0 | +48 |
| baser1 | 默认 | 60 | 16120 | 15860 | 16120 | 6772 | 9348 | 0 | +264 |
| baser2 | 默认 | 60 | 15480 | 15424 | 15480 | 6072 | 9408 | 0 | +904 |
| gogc50 | GOGC=50 | 60 | 16816 | 16816 | 16816 | 7096 | 9720 | 0 | −432 |
| gogc100 | GOGC=100 | 60 | 17068 | 17044 | 17068 | 7284 | 9784 | 0 | −684 |
| gogc30r1 | GOGC=30 | 60 | 16148 | 16128 | 16156 | 6688 | 9464 | 0 | +236 |
| gogc30r2 | GOGC=30 | 60 | 15792 | 15792 | 15792 | 6344 | 9448 | 0 | +592 |
| gogc30r3 | GOGC=30 | 60 | 16368 | 16244 | 16368 | 6856 | 9512 | 0 | +16 |
| memlimit64b | ML=64MiB | 60 | 16092 | 15892 | 16092 | 6244 | 9848 | 0 | +292 |
| memlimit64c | ML=64MiB | 60 | 16000 | 15996 | 16000 | 6152 | 9848 | 1 | +384 |
| ml64r1 | ML=64MiB | 60 | 15844 | 15816 | 15844 | 6596 | 9248 | 0 | +540 |
| ml64r2 | ML=64MiB | 60 | 16020 | 16020 | 16028 | 6620 | 9408 | 0 | +364 |
| ml8r1-3 | ML=8MiB | 0 | 启动失败（§3） | — | — | — | — | — | — |
| combo1 | GOGC=30+ML=8MiB | 0 | 启动失败（§3） | — | — | — | — | — | — |
| floor-default | floor | 60 | 5968 | 5968 | 5968 | 1220 | 4748 | 0 | +10416 |
| floor-gogc30 | floor | 60 | 6048 | 6048 | 6048 | 1300 | 4748 | 0 | +10336 |

## 5. 结论

**5.1 最小代价地稳健低于红线：`GOMEMLIMIT=64MiB`。** 4 次全部低于红线，最差 16092（余量 292 KiB），中位 16010；启动成功率 4/5，CPU 0–1 ticks/60 s。`GOGC=30` 虽然 3/3 都在红线下，但最差一次只剩 16 KiB，且需要 23 次尝试才拿到 3 个样本，实际不可用。默认档不稳健（1/5 超红线）。

**5.2 没有任何配置达到 ≥1 MiB 余量。** 要满足，最差一次中位须 ≤ 15360；历史最好单跑 15480 仍差 120 KiB。GC 旋钮能挪动的只是 anon 堆的几百 KiB，而跨运行波动约 1.2 MiB（RssFile 9248–9848 + RssAnon 6072–7284），波动本身大于旋钮收益。

**5.3 距 8 MiB 目标由什么构成。**

- `RssFile`（kored 二进制 + Go runtime/共享库的文件页）：**9248–9848 KiB**，单项就 > 8192 KiB 目标 → 只要还是这个二进制/链接方式，8 MiB 目标在数学上不可达。
- `RssAnon`：6072–7284 KiB。其中最小 Go 程序的运行时地板是 floor-default 的 1220 KiB anon（整机 5968 KiB，含 4748 KiB 文件页；floor-gogc30 为 1300 / 6048）。
- 即 kore 自身的堆 / goroutine / bbolt 等约占 anon 的 **约 4.8–6.0 MiB**。
- 合计约 **15.5–17.1 MiB**，与任务书的框架「二进制 file-backed ~9.8 MiB + 运行时地板 ~5.9 MiB + kore 堆」一致（地板 5.9 MiB 含其 4.7 MiB 文件页，与 9.8 有重叠，故按实测拆分列示）。结论：要接近 8 MiB 必须走设计层（减依赖 / 减 embed / 减常驻结构 / 改链接与二进制形态），GC 调参不是功臣（G-22）。

**5.4 CPU 与 GC 频率。** 全部 16 次有效运行 CPU Δ 都是 0–1 ticks（≤10 ms / 60 s，≤0.02% 单核），在 100 Hz 计时精度下无法区分配置优劣。GC 次数本轮**未在采样运行中测量**（未设 gctrace）；只有启动期探针的旁证（§3）。

## 6. 未验证项

- **pprof 对象级归因**：本轮未采集 heap pprof，未做「哪个对象/包占多少 anon」的归因；§5.3 只是 RSS 层面的拆分。
- **GC 频率 / GC 次数对比**：采样运行未开 `gctrace`，无法给出各配置的 GC 次数与停顿；「最小 GC 代价」只能按内存与可启动性间接判断。
- **GOMEMLIMIT=8MiB、GOGC=30+8MiB**：0 个有效样本（启动竞态），完全未验证。
- **GOGC=30 的 3 次样本**：全部来自反复重试后的成功启动，最差 16368 距红线仅 16 KiB，统计上不足以判定稳健。
- **样本量**：GOGC=50 / GOGC=100 各只有 1 次；ML=64MiB 4 次；默认档 5 次。跨运行的约 1.2 MiB 波动意味着这些中位数仍有 ±0.5 MiB 级别的不确定度。
- **启动竞态本身**：只定位到「fd 卫生关闭 runtime netpoll fd」这一层，未做修复（写域仅限本报告与 .tmp），也未验证修复方案。

## 7. 清理复核

- kored 进程：`pgrep -a kored` 无输出（exit 1）→ 无残留。
- 18961–18975 端口：`ss -ltn` 无匹配（grep exit 1）→ 无监听。
- pw 文件：`find … -name pw` 原有 12 个（含上一轮遗留），已全部删除，复查 0 个（`find … -name pw | wc -l` = 0）。
- 一次性脚本（`batch-round23c.sh` / `retry-round23c.sh` / `retry2-round23c.sh` / `agg-round23c.sh` / `agg2-round23c.sh`）已删除；保留可复用的 `run-instance.sh` / `run-floor.sh` 与全部 `samples.txt` / `stats.txt` / `status-*` / `serve.out` 审计数据。
- 8787 运行态：`curl http://127.0.0.1:8787/-/healthz` = **200**；`kore.service` **Main PID 1898**，与开始时一致（未触碰）。
- 未改仓库代码/配置，`git status` 无本轮代码改动；未提交、未推送。

## 8. 命令与退出码

| 命令 | 退出码 / 结果 |
| --- | --- |
| `bash batch-round23c.sh`（11 个实例串行） | 作业 exit 0；每条 `run-instance.sh` 的 rc 见 `run-logs/exit-codes.txt`（成功 4，失败 7） |
| `bash retry-round23c.sh`（7 个 label × ≤3 次） | exit 0；`gogc30r1` 第 2 次成功，其余失败（`run-logs/retry-exit-codes.txt`） |
| `bash retry2-round23c.sh`（6 个 label × ≤5 次） | exit 0；`gogc30r2` 第 5 次成功，其余失败（`run-logs/retry2-exit-codes.txt`） |
| `for attempt in 1..6; do bash run-instance.sh gogc30r3 18963 GOGC=30; done` | 第 2 次 rc=0（`run-logs/retry3-exit-codes.txt`） |
| `bash agg-round23c.sh …` / `bash agg2-round23c.sh` | 0 |
| `diff -q preserved-20261210/<d>/samples.txt <d>/samples.txt`（9 个目录） | 0（全部一致） |
| `find .tmp/kore-v10-mem-ab -name pw -delete` | 0（复查剩余 0） |
| `pgrep -a kored` | 1（无匹配 = 无残留进程） |
| `ss -ltn \| grep -E ':189[0-9][0-9]\b'` | 1（无匹配 = 无监听） |
| `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz` | 200 |
| `systemctl status kore`（Main PID 核对） | 0；Main PID 1898 |

## 9. 审计数据位置

`kore/.tmp/kore-v10-mem-ab/`：每个 label 的 `samples.txt`（60 行原始 RSS）、`stats.txt`（原始统计，含 §1 所述单调性假设缺陷）、`status-pre/post.txt`、`serve.out`、`config.yaml`；`run-logs/` 为每轮尝试的日志与退出码；`preserved-20261210/` 为第 0 步的原始副本。
