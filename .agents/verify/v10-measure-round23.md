# v1.0 gate 当轮证据：资源 / 性能（round 23）

- 日期：2026-12-08
- 验证者：v10-measure（verifier 子 agent）
- 工作区：/home/pt/Work/GolandProjects/kore-pl（内核仓 kore/）
- 口径：当前 HEAD（0.1.16）；判据真源 kore/docs/V1-GOALS.md §1.3 / §1.4 与 §2 第 3/4 行
- 结论摘要：**资源红线被越过**（主壳 60 点中位 VmRSS 16480 KiB > 红线 16384 KiB）；**性能三项全部达标**（冷启 p95 83 ms、启动到就绪 p95 43 ms、API p95 0.506 ms）
- 未改任何代码 / 配置 / 运行态；未提交、未 push；8787 主实例全程未重启（MainPID 与 healthz 前后一致）

## 0. 现场与版本

| 项 | 值 |
| --- | --- |
| kore HEAD | 53e34a5352157302faaa9dee0d16595930a78d5f（53e34a5 [agent:lead] fix(dnsui): 安装预览读取后端 package_manager 键） |
| git describe | pkg/pluginapi/v0.6.2-3-g53e34a5 |
| kored 版本 | kored 0.1.16（bin/kored version）；协议 kore.plugin.v1 |
| bin/kored sha256 | b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88 |
| bin/kored 体积 | 14,721,186 字节（14.04 MiB；阈值 ≤25 MiB） |
| MainPID | 1827289（systemctl show kore；ActiveState=active，NRestarts=0，ExecMainStartTimestamp=Tue 2026-12-08 19:25:43 CST） |
| VmRSS（现场） | 16480 KiB；VmHWM 16480 KiB；VmSize 1280356 kB；Threads 15 |
| cgroup | /system.slice/kore.service；memory.max=max（无限额）、memory.current=21159936 B、memory.peak=64581632 B；MemoryMax=infinity |
| 主实例 healthz | 200（http://127.0.0.1:8787/-/healthz；注意 /healthz 是 404，正确端点是 /-/healthz） |
| 主机 | Linux kore-host 7.0.0-44-generic #44-Ubuntu SMP PREEMPT_DYNAMIC x86_64；go1.26.8 linux/amd64 |

权限说明：本机 /proc 为 hidepid 形态，普通用户 pt **读不到** root 运行的 kored 的 /proc/1827289/{stat,status,smaps_rollup,fd,environ}（逐项实测 NOT readable），因此资源采样用 dsh-root 只读执行（systemd-run --user 提权；dsh-root 的审计日志因只读文件系统无法写入，只告警，不影响被测命令）。

## 1. 资源类（主实例只读采样）

### 1.1 make mem MEM_POINTS=60（60 点 / 60 s，V1-GOALS 要求的收口中位数）

命令（经 dsh-root 只读）：

~~~
dsh-root --shell 'cd /home/pt/Work/GolandProjects/kore-pl/kore && make --no-print-directory mem MEM_POINTS=60'
~~~

退出码：**2**（make: *** [Makefile:244：mem] 错误 1，红线越线）。

关键输出原文：

~~~text
[INFO] 采样规格（G-03）：稳定期 5s → 60 点 × 1s 间隔；主值 VmRSS（ps -o rss=，等价 /proc/<pid>/status 的 VmRSS）
[INFO] kored PID: 1827289 2628385
[INFO] 采样档：收口(60点) · 点数 60/60 · 间隔 1s · 稳定期 5s · 总时长约 65s · 主值来源 VmRSS(ps -o rss=)
[INFO] 主壳 VmRSS：中位数 16480 KiB · min 16480 · max 16484 · p95 16484（中位数目标 8192 / 红线 16384 KiB）
[INFO] 诊断拆分（来源 /proc/1827289/status；仅诊断，不设绝对上限）：RssAnon=7104 KiB · RssFile=9380 KiB
[INFO] 常驻插件进程数: 0（阈值 ≤3）· 合计 RSS=0 KiB（目标 24576 / 红线 49152）· 单进程最大=0 KiB（目标 12288 / 红线 24576）
[FAIL] 主壳 VmRSS 16480 KiB > 红线 16384 KiB（判未完成）
~~~

对照：中位 16480 KiB > **红线 16384 KiB（超 96 KiB）**，也远高于目标 8192 KiB。V1-GOALS §1.3 的口径是「红线超即判未完成」，故资源类本轮**未完成**。参考：V1-GOALS 记载的 M1 基线为 7688 KiB（commit 02d0154）。

注：采样时 pgrep -x kored 同时看到 1827289（主实例）与 2628385（另一个 agent 的隔离 e2e 实例，kore/bin/kored serve --config .tmp/kore-appdeploy-tpl-e2e/config.yaml，21:15:28 启动）。mem 取首行 PID=1827289，测量对象是主实例；未触碰另一个实例。

### 1.2 make idle（60 s 窗口）

命令：dsh-root --shell 'cd …/kore && make --no-print-directory idle'

退出码：**0**（idle: 5 pass, 0 fail, 0 n/a）。

输出原文：

~~~text
[INFO] kored PID=1827289 · CLK_TCK=100
[OK] 空闲 CPU: 0 ms/60s（阈值 ≤60 ms）
[OK] 线程数(Threads(/proc/status)): 15（≤20）
[INFO] 线程数稳定：15 → 15（差 0，≤2）
[OK] 打开 fd: 16（≤64）
[OK] 出站连接: 0（禁止主动外连）
[OK] 周期性定时器零命中（Ticker/AfterFunc；白名单：internal/core/scheduler/ 目录与 cert_renew）
idle: 5 pass, 0 fail, 0 n/a
~~~

| 指标 | 实测 | 阈值 | 判定 |
| --- | --- | --- | --- |
| 空闲 CPU | 0 ms/60s | ≤60 ms | OK |
| 线程（goroutine 代理口径） | 15 | ≤20 | OK |
| fd | 16 | ≤64 | OK |
| 空载出站 | 0 | =0 | OK |

### 1.3 make budget-check

命令：dsh-root --shell 'cd …/kore && make --no-print-directory budget-check'

退出码：**2**（budget-check: 3 pass, 0 warn, 0 skip, 2 fail）。

输出原文（关键行）：

~~~text
[RUN ] 1/4 mem（VmRSS / RssAnon+RssFile 拆分 / 插件预算）
[INFO] 采样档：日常(5点) · 点数 5/5 · 间隔 1s · 稳定期 5s · 总时长约 10s · 主值来源 VmRSS(ps -o rss=)
[INFO] 主壳 VmRSS：中位数 16516 KiB · min 16516 · max 16516 · p95 16516（中位数目标 8192 / 红线 16384 KiB）
[INFO] 诊断拆分（来源 /proc/1827289/status）：RssAnon=7136 KiB · RssFile=9380 KiB
[FAIL] 主壳 VmRSS 16516 KiB > 红线 16384 KiB（判未完成）
[OK] 常驻插件数 0 ≤ 3
[OK] 插件合计 RSS 0 KiB ≤ 目标 24576 KiB
[OK] 单插件最大 RSS 0 KiB ≤ 目标 12288 KiB
[FAIL] mem 越硬红线（已判未完成）

[RUN ] 2/4 idle（空闲 CPU / 线程 / fd / 出站连接 / 定时器）
…（同 §1.2，全 OK）
[OK] idle 达标

[RUN ] 3/4 进程数（kored 1 个 + 常驻插件 ≤3）
[FAIL] kored 进程数 2 > 1（不允许双主壳）
[OK] 常驻插件进程数: 0（≤3）

[RUN ] 4/4 二进制体积（./bin/kored ≤ 25 MiB = 26214400 字节）
[OK] ./bin/kored: 14721186 字节（≤ 25 MiB）
~~~

判读：
- mem 一项是**真越红线**（16516 KiB > 16384）。
- 进程数一项是**环境干扰**：第二个 kored 是并发 agent 的隔离实例（PID 2628385，.tmp/kore-appdeploy-tpl-e2e/），不是双主壳；主实例 kore.service 仍只有 MainPID 1827289。该项不应算主实例缺陷，但原始判据输出照录。
- 二进制体积 14721186 B 达标。

## 2. 性能类（隔离实例，未触碰 8787）

隔离实例：127.0.0.1:18894，config/state/run/log 全在 .tmp/kore-v10-measure/，paths.index_dir 指向 kore-plugins/index；管理员口令由 /dev/urandom 生成、只写 0600 文件、经 admin-password --set --stdin 写入，全程未打印。插件包 kore-plugin-container/dist/container-0.6.7.tar.gz，sha256 34db2bed0dbb53d9a0cd0923b0197558cc6e3feb6cd4765c14229df547b46b85（与索引一致）。

| 动作 | HTTP | 关键响应 |
| --- | --- | --- |
| 登录 | 200 | 会话 cookie 落 jar |
| POST /api/v1/store/install（package_path 离线安装） | 200 | 安装成功 |
| POST /api/v1/plugins/container/enable | 200 | enabled:true，granted_capabilities:["system:read","system:admin"] |
| GET /api/v1/plugins | 200 | PLUGIN_VIEW {"id":"container","version":"0.6.7","lifecycle":"lazy","state":"stopped","enabled":true,...} |

lifecycle=**lazy** 已确认（enable 后 state=stopped，首次调用才拉起进程）。

### 2.1 lazy 冷启动 p95（20 次，每次重启隔离实例制造冷启）

方法：每轮重启隔离 kored → healthz 200 → 首次调用 POST /api/v1/invoke/container/container.list 计时（插件进程在首次调用时才 spawn）→ 停实例。每轮 STOP 记录里 children_before=[<plugin pid>]、leftover_after=[]，证明每轮确实是冷启且插件进程干净退出。

20 次原始值（ms）：

~~~text
67, 70, 68, 76, 77, 71, 76, 88, 73, 72, 71, 70, 69, 68, 83, 75, 73, 69, 69, 70
~~~

- 中位 **71.0 ms**，p95 **83 ms**，max 88 ms，min 67 ms；20/20 HTTP 200
- 阈值（V1-GOALS §1.4）：p95 **≤300 ms** → **达标**（SLO，超时不失败但要记录；本轮未超）

### 2.2 启动到就绪

方法：date +%s%N 取进程启动前时刻 → 循环 curl /-/healthz 到 200 → 再取时刻（密集轮询、无固定 sleep）。共 21 个样本（首轮建实例 + 20 轮冷启循环）：

~~~text
43, 39, 32, 32, 44, 40, 32, 35, 37, 35, 36, 35, 33, 35, 32, 37, 35, 36, 37, 29, 34
~~~

- 中位 **35 ms**，p95 **43 ms**，max 44 ms
- 阈值：**≤1000 ms** → **达标**

### 2.3 API p95

方法：登录后对 GET /api/v1/system/info 连打 200 次，取 curl %{time_total}。

- 200/200 HTTP 200；中位 **0.289 ms**，p95 **0.506 ms**，min 0.149 ms，max 0.848 ms
- 阈值：**≤50 ms** → **达标**

## 3. 命令与退出码汇总

| # | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 1 | git rev-parse HEAD / bin/kored version / sha256sum bin/kored | 0 | §0 |
| 2 | dsh-root --shell '… make mem MEM_POINTS=60' | 2 | FAIL 红线（16480 KiB） |
| 3 | dsh-root --shell '… make idle' | 0 | 5 pass |
| 4 | dsh-root --shell '… make budget-check' | 2 | 3 pass / 2 fail（mem 红线 + 进程数干扰） |
| 5 | .tmp/kore-v10-measure/perf.sh（隔离实例安装 + 冷启 20 次 + API 200 次） | 0 | §2 |

原始数据留存：.tmp/kore-v10-measure/artifacts/perf-raw.txt、.tmp/kore-v10-measure/artifacts/api-times.txt、.tmp/kore-v10-measure/artifacts/serve.log。

## 4. 未验证项与原因

- **cgroup 限额证据**：/system.slice/kore.service 的 memory.max=max（无限额），无法给出「cgroup 超限」类证据；按实测记录为无限额。
- **arm64**：本机为 x86_64 单架构，未验证 arm64 资源门禁。
- **常驻插件 / 合计预算**：本轮只装一个 lazy 插件，且不承担常驻；单常驻插件 ≤24 MiB / 合计 ≤48 MiB 未取得证据（主实例上 0 个 kore-plugin-* 进程）。
- **「空载」口径**：主实例已加载生产插件集，16.4 MiB 是整进程 RSS，不等于严格「主壳空载」；V1-GOALS 的 M1 空载基线是 7688 KiB，二者不可直接混比。
- **kore ready**：V1-GOALS 写的是 kore ready 与进程启动的时间差；本轮没有该子命令，改用「进程启动 → /-/healthz 200」直接测量。
- **首屏 ≤300 KiB gzip**、二进制之外的其它预算项：不在本任务范围，未测。
- **KORE_REAL_FAULT**：按约束未跑。
- 每次调用 dsh-root 时其审计日志因 ~/.local/state/dsh 只读无法落盘（只告警），不影响命令执行与结果。
