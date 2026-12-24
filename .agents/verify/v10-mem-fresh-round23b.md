# v1.0 gate 当轮证据：空载内存（fresh 隔离实例 + 主实例 smaps 拆解，round 23b）

- 日期：2026-12-08（21:44–21:53 +08:00）
- 验证者：v10-mem-fresh（verifier 子 agent）
- 工作区：/home/pt/Work/GolandProjects/kore-pl（内核仓 kore/）
- 口径：V1-GOALS §1.3「主壳空载 红线 ≤16 MiB / 目标 ≤8 MiB」、ADR-0016、`make mem`
- 结论摘要：**全新空载实例同样越过 16 MiB 红线**（两次 60 点采样中位 16424 / 16712 KiB）。因此主实例 round23 的 16480 KiB 不能归因于「长跑增长」；它是当前二进制的正常工作集。**红线本身在当前二进制下不成立。**
- 未改代码 / 配置 / 运行态；未提交、未 push；未重启 8787 的 kore.service；未改 .kore-local*；未跑 KORE_REAL_FAULT。

## 0. 版本与现场

| 项 | 值 |
| --- | --- |
| kored 版本 | kored 0.1.16（协议 kore.plugin.v1） |
| bin/kored sha256 | b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88 |
| bin/kored 体积 | 14,721,186 B（14.04 MiB） |
| 主实例 MainPID | 1827289（ActiveState=active，NRestarts=0，ExecMainStartTimestamp=Tue 2026-12-08 19:25:43 CST，前后未变） |
| 主实例 healthz | 200（http://127.0.0.1:8787/-/healthz） |
| 主机 | Linux 7.0.0-44-generic x86_64（go1.26.8 linux/amd64） |
| 权限 | /proc 为 hidepid 形态：普通用户读不到 root 主实例的 /proc；主实例拆解经 dsh-root 只读执行（其审计日志因只读文件系统无法落盘，只告警，不影响命令） |

## 1. 全新隔离实例（无插件，60 点 × 1s）

### 1.1 方法

- 端口 127.0.0.1:18895（未被占用）；config/state/run/log/index 全在 `/home/pt/Work/GolandProjects/kore-pl/.tmp/kore-v10-mem/`。
- `paths.index_dir` 指向空的 index 目录 → **不装任何插件**（实测常驻 kore-plugin 进程数 0）。
- 管理员口令由 `head -c 24 /dev/urandom | base64` 生成，只写 0600 文件，经 `kored admin-password --set --stdin` 写入配置；全程未打印。配置与口令文件在收尾时已删除。
- 启动：`env -i PATH=... HOME=/home/pt bin/kored serve --config <tmp>/config.yaml`，healthz 200 后固定稳定 5s，再按 `make mem` 同口径采样：`ps -o rss= -p <pid>` 60 点 × 1s，统计用 Makefile 里同一段 awk（中位/min/max/p95）。
- 同一实例第 2 次复跑（run2）用于确认可复现性；两次都完整 60/60 点。
- 注意：本沙箱每次 bash 调用互不保留后台进程，因此「启动 → 采样 → 停止」在同一次调用内完成；采样结束后显式 kill 并确认端口释放。

### 1.2 命令与退出码

| # | 命令（要点） | 退出码 |
| --- | --- | --- |
| 1 | 启动 18895 + healthz + 稳定 5s + 60 点采样 + 读 status/smaps_rollup + kill | 0 |
| 2 | 第 2 次复跑（同上）+ 本实例 smaps 聚合 | 0 |

关键输出原文（run1）：

~~~text
[INFO] started pid=3 ready_probes=4
healthz http=200
[INFO] pre-sample status:
VmSize:	 1275748 kB
VmHWM:	   16404 kB
VmRSS:	   16404 kB
RssAnon:	    6428 kB
RssFile:	    9976 kB
Threads:	14
[INFO] 采样档：收口(60点) · 点数 60/60 · 间隔 1s · 稳定期 5s · 主值来源 VmRSS(ps -o rss=)
[INFO] 主壳 VmRSS：中位数 16424 KiB · min 16404 · max 16424 · p95 16424（目标 8192 / 红线 16384 KiB）
[INFO] post-sample status:
VmRSS:	   16424 kB
RssAnon:	    6448 kB
RssFile:	    9976 kB
Threads:	14
[INFO] smaps_rollup:
Rss:               16424 kB
Pss:               11798 kB
Anonymous:          6448 kB
Swap:                  0 kB
Locked:                0 kB
[INFO] resident kore-plugin processes: 0
[OK] 18895 no longer listening
~~~

关键输出原文（run2）：

~~~text
healthz http=200
[INFO] run2 VmRSS：中位数 16712 KiB · min 16712 · max 16712 · p95 16712（红线 16384）
VmRSS:	   16712 kB
RssAnon:	    6736 kB
RssFile:	    9976 kB
Threads:	13
~~~

### 1.3 60 点原始数据

run1（60/60，单位 KiB；24×16404 后 36×16424）：

~~~text
16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16404,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424,16424
~~~

run2：60 点全部 16712 KiB（60 × 16712，无抖动）。

### 1.4 与红线 / 目标对照

| 实例 | 中位 KiB | min | max | p95 | 对红线 16384 | 对目标 8192 | RssAnon | RssFile | Threads |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fresh run1 | **16424** | 16404 | 16424 | 16424 | **超 +40 KiB** | 超 +8232 KiB（2.004×） | 6448 | 9976 | 14 |
| fresh run2 | **16712** | 16712 | 16712 | 16712 | **超 +328 KiB** | 超 +8520 KiB（2.04×） | 6736 | 9976 | 13 |
| 主实例 round23（60 点中位，前轮） | 16480 | 16480 | 16484 | 16484 | 超 +96 KiB | 超 +8288 KiB | 7104 | 9380 | 15 |
| 主实例本轮单点（smaps 时） | 16520 | — | — | — | 超 +136 KiB | — | 7140 | 9380 | 15 |
| 红线 | 16384 | | | | | | | | |
| 目标 | 8192 | | | | | | | | |

判读：两次全新空载实例都越红线，且主实例落在两次 fresh 之间（16480 < 16520 < 16712），**没有任何证据显示主实例比全新实例更大**。

## 2. 主实例只读拆解（MainPID 1827289，smaps 聚合）

命令：`dsh-root bash .tmp/kore-v10-mem/main-smaps-full.sh`（退出码 0；脚本已删除）。
/proc/status：VmRSS 16520 / VmHWM 16520 / VmSize 1280356 kB / RssAnon 7140 / RssFile 9380 / RssShmem 0 / Threads 15。
smaps_rollup：Rss 16520 · Pss 16512 · Shared_Clean 8 · Shared_Dirty 0 · Private_Clean 9372 · Private_Dirty 7140 · Anonymous 7140 · Swap 0。

按映射名聚合（Rss，降序；前 15 项）：

| # | 映射名 | Rss (MiB) | Rss (kB) | maps | 分类 |
| --- | --- | --- | --- | --- | --- |
| 1 | /home/pt/Work/GolandProjects/kore-pl/kore/bin/kored | 9.13 | 9352 | 3 | file-backed 代码/rodata/data（静态二进制） |
| 2 | [anon: Go: heap] | 4.54 | 4652 | 1 | anon heap（Go 堆） |
| 3 | [anon: Go: immortal metadata] | 1.96 | 2012 | 6 | anon（Go 运行时持久元数据） |
| 4 | [anon: Go: gc bits] | 0.19 | 192 | 3 | anon（GC 位图） |
| 5 | …/.kore-local-state/state.db | 0.10 | 104 | 1 | file-backed 状态库 |
| 6 | [anon] | 0.10 | 100 | 1 | anon（未命名） |
| 7 | [anon: Go: GC span queue] | 0.04 | 36 | 3 | anon（运行时） |
| 8 | [anon: Go: page alloc] | 0.02 | 20 | 5 | anon（运行时） |
| 9 | [stack] | 0.02 | 16 | 1 | anon 栈 |
| 10 | [vdso] | 0.01 | 8 | 1 | 内核伪映射 |
| 11 | [anon: Go: allspans array] | 0.01 | 8 | 1 | anon（运行时） |
| 12 | [anon: Go: scavenge index] | 0.00 | 4 | 3 | anon（运行时） |
| 13 | [anon: Go: profiler hash buckets] | 0.00 | 4 | 1 | anon（运行时） |
| 14 | [anon: Go: page alloc index] | 0.00 | 4 | 1 | anon（运行时） |
| 15 | [anon: Go: heap index] | 0.00 | 4 | 1 | anon（运行时） |

其余：heap index / getrandom states 各 4 kB，page summary / heap reservation / vvar / vvar_vclock / vsyscall 均 0 kB。合计 44 个映射、16520 kB。

分类汇总：

| 类别 | kB | MiB | 占 VmRSS |
| --- | --- | --- | --- |
| file-backed 二进制（代码/rodata/data） | 9352 | 9.13 | 56.6% |
| anon：Go 堆 | 4652 | 4.54 | 28.2% |
| anon：Go 运行时元数据（immortal metadata / gc bits / span queue / page alloc 等） | 2288 | 2.23 | 13.8% |
| anon：其它（[anon] + [stack]） | 116 | 0.11 | 0.7% |
| file-backed：state.db | 104 | 0.10 | 0.6% |
| vdso | 8 | 0.01 | 0.05% |
| **共享库** | **0** | **0** | 静态链接（CGO_ENABLED=0），无 .so |

（status 的 RssAnon=7140 与上表 anon 分组之和 7056 相差 84 KiB：RssAnon 还计入二进制 data 段里的匿名页，status 是 anon/file 拆分的权威口径。）

## 3. 对照结论

### 3.1 能证到什么

1. **全新、无插件、稳定 60s 的空载实例已经越过 16 MiB 红线**：两次独立启动分别 16424 KiB（+40）与 16712 KiB（+328）。V1-GOALS §1.3 的口径是「红线超即判未完成」，所以**空载口径本身就是红的**，不是主实例长跑造成的。
2. **主实例与全新实例是同一量级、同一构成**：主 16520（本轮单点）/16480（前轮 60 点中位），fresh 16424–16712。三者相差 ≤ 300 KiB，落在 fresh 的 run-to-run 波动内。**不能把 16.48 MiB 说成「长跑增长」**；反过来，也没有证据说主实例跑了几小时后有明显增长。
3. **构成**：RSS 的 ~56–60% 是 kored 二进制自身的 file-backed 代码/rodata/data（9.13–9.79 MiB），其余几乎全是 Go 运行时匿名页（堆 4.54 MiB + 运行时元数据 ~2.2 MiB）。共享库为 0（静态链接）。
4. **目标 8 MiB 完全达不到**：空载已是目标的 2.0 倍。V1-GOALS 的 M1 基线 7688 KiB 是 commit 02d0154、二进制 6.0 MiB 时的观测；当前二进制 14.04 MiB，基线不可直接比。
5. **红线在结构上很紧**：仅二进制常驻页（~9.5 MiB）+ Go 运行时匿名页（~6.4 MiB）就接近/超过 16 MiB，留给堆与业务的开销几乎为零。

### 3.2 不能证到什么

- **不能断言堆内具体对象**：没有 pprof/heap profile，只有 smaps 的「Go heap 4.54 MiB」聚合；无法区分是业务对象、GC 未回收还是运行时保留。
- **不能证明是否存在小时级泄漏**：本轮只有 fresh 两次 60 点和主实例单点；主实例的历史增长曲线没有同二进制基线可对比。只能说「fresh 已越线，主实例不比 fresh 差」。
- **不能证明二进制体积与 RSS 的因果**：需要同源 A/B 构建（例如裁剪依赖后的二进制）才能量化；本轮只做了同一二进制的实例对照。
- **不能外推到 arm64 / 有 cgroup 限额的环境**：本机仅 x86_64，主实例 cgroup memory.max=max（无限额）。
- fresh 以 uid 1000 运行、主实例以 root 运行，这个差异对 RSS 的影响未测量（通常可忽略，但未验证）。

### 3.3 最小、可复核的下一步建议（未实施改码）

1. **先固定分布**：同一二进制、同一空载配置再跑 3 次 60 点（约 3 × 65s），确认中位稳定在 16.4–16.7 MiB 区间；当前 40–328 KiB 的越线幅度接近噪声，单次结论不够硬。
2. **零改码的运行时 A/B**：用 `GODEBUG=gctrace=1` 启动 fresh 实例，从 stderr 直接读 GC 后的 live heap 与 heap goal（不需要 pprof、不改代码）；再分别以 `GOGC=100`、`GOMEMLIMIT=64MiB` 各跑一次 60 点，看 RssAnon 是否随 GC 档位变化。若不变，说明 ~6.4 MiB 是运行时/元数据地板而非可回收堆。
3. **量化二进制的份额**：用同机一个最小 Go 程序（同 Go 版本、同纯静态构建）测空载 RSS 作为运行时地板，与 kored 的差值即可归给「二进制代码/依赖」；这是可复现、无需改 kore 的对照。
4. **若红线必须成立**：杠杆只有两个——二进制体积（14.04 MiB，直接影响 ~9.5 MiB file-backed）与 Go 运行时匿名页。前者需要裁剪依赖/构建选项，后者需要运行时参数调优；都不是一行改动，应先有第 1–3 步的数据再定。
5. **不要**用「主实例重启后再测」来判定：本轮已证明全新实例同样越线，重启不会改变结论。

## 4. 清理与运行态复核

- 隔离实例已停止：`ps -u pt` 无 kored / kore-plugin 残留；`ss -ltn` 中无 :18895 监听。
- 已删除：admin-pw（0600 随机口令）、admin-password.out、config.yaml（含口令哈希）、pid、两个一次性 smaps 脚本；state/run/log/index 目录已删除。
- 保留的审计数据：.tmp/kore-v10-mem/{samples.txt, samples-run2.txt, serve.out, main-smaps-agg.txt, main-smaps-full.txt}。
- 8787 主实例：MainPID 1827289（前后一致）、ActiveState=active、NRestarts=0、ExecMainStartTimestamp 不变、healthz 200。未重启、未改配置、未改 .kore-local*。

## 5. 未验证项

- 主实例本轮未做 60 点采样（只做单点 smaps + 引用前轮 60 点中位），因为任务只要求只读拆解。
- 无 pprof：堆内对象级归因未验证。
- arm64 与其它发行版未测；本机仅 x86_64。
- 主实例 cgroup memory.max=max，无法给出 cgroup 限额类证据。
- uid 差异（fresh=1000 / main=root）对 RSS 的影响未测。
- KORE_REAL_FAULT 按约束未跑。
