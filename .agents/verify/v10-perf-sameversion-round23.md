# v1.0 性能三项同版本复测（round 23，fd-hygiene 修复后）

- 日期：2026-12-11（Asia/Shanghai）
- 角色：verifier 子 agent perf-retest-r23；独立，不复用实现者结论；本报告全部数字来自本轮亲自执行的命令与留存原始值
- 工作区：/home/pt/Work/GolandProjects/kore-pl（内核仓 kore/）
- 写域：仅本报告 + kore/.tmp/kore-perf-r23/**；未改代码 / 文档 / 配置 / 索引 / 版本；未提交、未 push；未碰 8787 运行态（.kore-local*、kore.service、bin/kored）
- 判据原文：.agents/verify/v10-measure-round23.md §2.1 / §2.2 / §2.3（冷启 p95 ≤300 ms、启动→就绪 p95 ≤1000 ms、API p95 ≤50 ms）
- 未跑 KORE_REAL_FAULT；未打印任何凭据（口令 / cookie / CSRF / token 均未出现在命令输出或本报告）

## 0. 结论摘要

| 判据 | 样本数 | 本轮 p95 | 阈值 | 判定 | 旧证据 p95（修复前二进制） |
| --- | --- | --- | --- | --- | --- |
| lazy 冷启动（首次 invoke） | 20 | 85.036 ms | ≤300 ms | 达标 | 83 ms |
| 进程启动 → /-/healthz 200 | 21 | 42 ms | ≤1000 ms | 达标 | 43 ms |
| API GET /api/v1/system/info | 200 | 0.825 ms | ≤50 ms | 达标 | 0.506 ms |

三项全部达标（p95 均远低于阈值）。本轮使用与 fd-hygiene 修复证据相同的二进制（sha256 c2b8d2a8…），样本量均满足 ≥20（API 200）。

## 1. 被测二进制、HEAD 与构建

| 项 | 值 |
| --- | --- |
| kore HEAD | c66ab3df325b29c8808474eb5638379f11bff515（2026-12-11 23:05:42 +0800，docs(docs): --offline-dir 表述改为已实现入口与 ADR 引用） |
| fd-hygiene 修复代码基线 | 8a7a303（fix(core/fd): 只关闭无 CLOEXEC 的继承 fd，避免误关 runtime netpoll） |
| 8a7a303..HEAD 差异 | 仅 docs/SCENARIOS.md、docs/V1-GOALS.md（7 插入 / 5 删除），Go 源码零变更 → 当前源码二进制含同一修复 |
| 本轮实测二进制（kored-postfix）sha256 | c2b8d2a8f128ff97c34d46c745ff9a37cc9d594b5c29a56082001d1bbfda4ea0（14,721,186 B；与 post-fix-gate-mem-round23d.md:7 逐字一致） |
| 任务指定命令所得二进制（kored）sha256 | 417a15d09eb88fd7cfd87d78da35192825509e4609d19ba2fc628655f4c5489c（19,526,736 B） |
| 两 sha 不一致的原因 | 任务指定的是裸 go build；修复证据的二进制带 CGO_ENABLED=0 GOAMD64=v1 -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.16"。裸构建未 strip、含 VCS stamping（HEAD c66ab3d / dirty），体积与摘要必然不同；版本输出仍是 kored 0.1.16 / 协议 kore.plugin.v1。为保证同版本对比，三项测量统一使用与修复证据 sha 一致的 kored-postfix。 |

命令与退出码（原文关键输出）：

~~~text
GOCACHE=/home/pt/.cache/go-build go build -o .tmp/kore-perf-r23/kored ./cmd/kored
-> BUILD1_EXIT:1；open /home/pt/.cache/go-build/ed/ed575380fb88a9c06794993e95cbd27a363ac4f4da00fdcd0181d1d5affebb97-d: read-only file system
（按纪律未原样重试：改 GOCACHE 为 .tmp/kore-perf-r23/gocache 后重跑）
GOCACHE=<.../.tmp/kore-perf-r23/gocache> go build -o .tmp/kore-perf-r23/kored ./cmd/kored
-> BUILD1_EXIT:0；非致命告警 go: writing stat cache: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/@v/v0.1.17-0.20261211151236-c0f69f57d483.info853948280.tmp: read-only file system
sha256sum .tmp/kore-perf-r23/kored -> 417a15d09eb88fd7cfd87d78da35192825509e4609d19ba2fc628655f4c5489c
GOCACHE=<...> CGO_ENABLED=0 GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.16" -o .tmp/kore-perf-r23/kored-postfix ./cmd/kored
-> BUILD2_EXIT:0；sha256sum -> c2b8d2a8f128ff97c34d46c745ff9a37cc9d594b5c29a56082001d1bbfda4ea0
kored version -> kored 0.1.16 / 协议 kore.plugin.v1
~~~

## 2. 方法、口径与隔离

- 隔离实例：随机空闲端口 59363（python socket bind(0) 取得）；独立 --config + 独立 state/run/log/index，全部落在 kore/.tmp/kore-perf-r23/instance/；未改主配置、主 state、bin/kored 或 8787，符合 G-29。
- 配置：server.addr=127.0.0.1:59363、server.socket=<instance>/run/kore.sock、paths.{state,log,run,index}_dir 均指向 instance 内；auth 初始 initialized:false，随后用 kored admin-password --set --stdin 写入随机口令（/dev/urandom，0600 文件）完成首启初始化——这一步只为复刻旧证据的登录口径，未采用任务允许的“initialized:false 直连 / 仅健康端点”捷径。
- 插件：kore-plugin-container 0.6.7 离线包（sha256 34db2bed0dbb53d9a0cd0923b0197558cc6e3feb6cd4765c14229df547b46b85，与索引一致）经 kored install 落隔离 state，r00 经 POST /api/v1/plugins/container/enable 启用（HTTP 200，enabled:true，lifecycle=lazy）；口令经 --stdin 写入，全程未打印。
- 认证口径：每轮 POST /api/v1/auth/login（admin + 随机口令，0600 body 文件，cookie jar 0600），POST 带 X-Kore-CSRF，GET 带 cookie；与旧证据“登录后连打”口径一致。凭据文件在收尾时删除。
- 冷启：每轮启动全新 kored 进程 → 密集轮询 /-/healthz 到 200 → 登录 → 首次 POST /api/v1/invoke/container/container.list 计时（lazy 插件进程在该次调用时才 spawn）→ 停实例。STOP 记录 children_before=[插件 pid]、leftover_after=0、port_listen=0，证明每轮确为冷启且插件进程干净退出。
- 启动→就绪：date +%s%N 取进程启动前时刻 → 密集轮询 curl /-/healthz 到 200（无固定 sleep）→ 再取时刻，差值即就绪耗时；共 21 样本（r00 建实例 + r01..r20 冷启轮），与旧证据 21 样本同口径。
- API p95：登录后 GET /api/v1/system/info 连打 200 次，取 curl %{time_total}；200/200 HTTP 200。
- p95 算法：nearest-rank ceil(0.95×n)，n=20 取第 19、n=21 取第 20、n=200 取第 190，与旧证据 awk 逐字同法；中位数为偶样本取中间两值均值。
- 口径差异如实说明：本仓没有 kore ready 子命令，旧证据已用“进程启动 → /-/healthz 200”替代，本轮沿用同一替代口径；冷启耗时记录为 3 位小数毫秒（curl time_total×1000），旧证据为整数毫秒，跨轮比较含取整噪声。

## 3. 三项原始值与判定

### 3.1 lazy 冷启动 p95（20 次，每次新进程）

20 次原始值（ms，r01..r20）：

~~~text
85.036, 59.692, 121.836, 80.062, 52.959, 46.153, 43.061, 44.720, 42.762, 54.411
50.541, 45.449, 50.568, 51.579, 45.764, 51.763, 58.186, 52.367, 45.706, 52.613
~~~

- n=20；中位 51.671 ms，p95 85.036 ms（第 19 位），min 42.762 ms，max 121.836 ms；20/20 invoke HTTP 200。
- 阈值 ≤300 ms → 达标。最大单次 121.836 ms（r03）离阈值仍有 178 ms 余量。

### 3.2 进程启动 → /-/healthz 200（21 样本）

21 个原始值（ms，r00..r20）：

~~~text
42, 42, 42, 34, 37, 36, 35, 35, 37, 37
38, 34, 34, 34, 31, 35, 37, 37, 36, 42
39
~~~

- n=21；中位 37 ms，p95 42 ms（第 20 位），min 31 ms，max 42 ms；21/21 healthz 200。
- 阈值 ≤1000 ms → 达标。

### 3.3 API p95（200 次 GET /api/v1/system/info）

200 次原始值（ms）：

~~~text
0.857, 0.493, 0.647, 0.339, 0.202, 0.403, 0.315, 0.538, 0.612, 0.697
0.786, 1.400, 0.798, 0.519, 0.999, 0.818, 0.762, 0.605, 0.569, 0.695
0.293, 0.323, 0.528, 0.518, 0.357, 0.529, 0.563, 0.614, 0.640, 0.295
0.382, 0.441, 0.689, 0.658, 0.848, 0.491, 0.548, 0.399, 0.700, 0.480
0.317, 0.452, 0.443, 0.453, 0.367, 0.378, 0.363, 0.300, 0.433, 0.277
0.307, 0.303, 0.453, 0.478, 0.512, 0.250, 0.366, 0.367, 0.786, 0.400
0.372, 0.820, 0.388, 0.346, 0.219, 0.334, 0.303, 0.520, 0.316, 0.485
0.332, 0.693, 0.528, 0.399, 0.400, 0.311, 0.215, 0.253, 0.319, 0.535
0.352, 0.283, 0.488, 0.378, 0.406, 0.313, 0.265, 0.409, 0.457, 0.620
0.291, 0.392, 0.239, 0.375, 0.361, 0.287, 0.360, 0.365, 0.639, 0.452
0.393, 0.332, 0.383, 0.272, 0.413, 0.339, 0.369, 0.360, 0.419, 0.482
0.643, 0.556, 0.396, 0.515, 0.432, 0.559, 0.517, 1.312, 0.422, 0.472
0.825, 0.730, 0.655, 0.405, 0.479, 0.534, 0.345, 0.552, 0.370, 0.360
0.359, 0.338, 0.304, 0.384, 0.309, 0.270, 0.371, 0.390, 0.315, 0.611
0.866, 0.551, 0.808, 0.600, 0.699, 0.600, 0.888, 0.358, 0.609, 0.485
0.548, 0.577, 0.426, 0.524, 0.559, 0.461, 0.676, 0.534, 0.734, 0.732
0.569, 0.438, 0.634, 0.494, 0.491, 0.918, 0.721, 0.692, 0.784, 0.404
0.343, 0.369, 0.463, 0.258, 0.424, 0.369, 0.545, 0.840, 0.572, 0.937
0.429, 0.270, 0.339, 0.290, 0.400, 0.425, 0.516, 0.272, 0.389, 0.273
0.341, 0.356, 0.469, 0.371, 0.369, 0.458, 0.437, 0.407, 0.562, 0.377
~~~

- n=200；中位 0.435 ms，p95 0.825 ms（第 190 位），min 0.202 ms，max 1.400 ms；200/200 HTTP 200（api-codes.txt 全为 200）。
- 阈值 ≤50 ms → 达标。

## 4. 与旧证据（修复前二进制）的数值差异

| 指标 | 旧 p95 / 中位 / min / max | 本轮 p95 / 中位 / min / max | p95 差异 |
| --- | --- | --- | --- |
| 冷启 | 83 / 71 / 67 / 88 ms | 85.036 / 51.671 / 42.762 / 121.836 ms | +2.036 ms（+2.5%），仍远低于 300 |
| 启动→就绪 | 43 / 35 / 29 / 44 ms | 42 / 37 / 31 / 42 ms | -1 ms，基本持平 |
| API | 0.506 / 0.289 / 0.149 / 0.848 ms | 0.825 / 0.435 / 0.202 / 1.400 ms | +0.319 ms，绝对量级不变，仍远低于 50 |

说明：旧基线为 HEAD 53e34a5 / 二进制 b2365f42（fd 修复前）；本轮为 HEAD c66ab3d（相对修复基线 8a7a303 仅文档差异）/ 二进制 c2b8d2a8（修复后）。冷启中位下降约 19 ms、max 上抬约 34 ms，来自本机负载抖动与测量精度差异（旧为整数 ms，本轮 3 位小数）；三项判定均未改变。

## 5. 失败记录（原文 + 处理，未原样重试同一命令）

1. 默认 GOCACHE 只读：命令 go build -o .tmp/kore-perf-r23/kored ./cmd/kored 退出码 1，原文 open /home/pt/.cache/go-build/ed/ed575380fb88a9c06794993e95cbd27a363ac4f4da00fdcd0181d1d5affebb97-d: read-only file system。处理：改 GOCACHE 到 .tmp/kore-perf-r23/gocache 后重新构建，成功。
2. 裸构建非致命告警：go: writing stat cache: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/@v/v0.1.17-0.20261211151236-c0f69f57d483.info853948280.tmp: read-only file system，但 BUILD1_EXIT:0、二进制正常产出并记录 sha。
3. 首轮 harness（run1）脚本缺陷：do_login 在命令替换 $(...) 的子 shell 中设置 CSRF，父 shell 取不到，set -u 报原文 .tmp/kore-perf-r23/full.sh: 行 75: CSRF: 未绑定的变量；导致 r00 的 enable 未执行、20 个冷启样本全为 0.000（无效）。处理：原文保留在 artifacts-run1-invalid/ 与 full-console-run1-invalid.log；改为 do_login 直接调用并回传 LOGIN_CODE/CSRF，再完整重跑一次（有效结果见 §3）。未原样重试失败命令。

## 6. 清理复核

| 检查 | 命令 / 证据 | 结果 |
| --- | --- | --- |
| 隔离实例已停 | 21 轮 STOP 全部记录 leftover_after=0、port_listen=0；rounds.txt | 通过 |
| 插件进程无残留 | pgrep -f '[k]ore-perf-r23/kored' → 空；pgrep -f '[s]tate/plugins/container/0.6.7/bin/container' → 空 | 通过 |
| 端口无监听 | ss -ltn 过滤 59363 / 32895 / 37325 → (none) | 通过 |
| 8787 健康 | curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz → 200 | 通过 |
| 主实例未重启 | systemctl show kore → ActiveState=active, MainPID=1885, NRestarts=0, ExecMainStartTimestamp=Thu 2026-12-10 22:55:44 CST（与测量前一致） | 通过 |
| 一次性脚本无遗留 | full.sh / smoke.sh / smoke/ 已删除（删除前 realpath 校验均在本写域内）；find .tmp/kore-perf-r23 -name '*.sh' → 空 | 通过 |
| 凭据无遗留 / 未打印 | instance/pw、instance/login-body.json、instance/jar 已删除；报告与日志无口令、cookie、CSRF、token 明文 | 通过 |
| 写域外无改动 | git status --short -- .agents/verify/v10-perf-sameversion-round23.md .tmp/kore-perf-r23 仅本报告（.tmp 被忽略） | 通过 |

## 7. 原始证据路径（均在写域内）

- .tmp/kore-perf-r23/kored（任务指定命令产物）、.tmp/kore-perf-r23/kored-postfix（实测二进制）
- .tmp/kore-perf-r23/artifacts/cold-start-ms.txt（20 行）
- .tmp/kore-perf-r23/artifacts/ready-ms.txt（21 行）
- .tmp/kore-perf-r23/artifacts/api-times.txt（200 行）、api-codes.txt（200 行，全 200）
- .tmp/kore-perf-r23/artifacts/rounds.txt（逐轮 login / invoke / STOP 原文）、stats.txt（p95 计算）、meta.txt（端口）
- .tmp/kore-perf-r23/artifacts/bootstrap.out、install.out、serve-r*.log（实例日志）
- .tmp/kore-perf-r23/full-console.log（有效轮完整控制台）；.tmp/kore-perf-r23/full-console-run1-invalid.log 与 artifacts-run1-invalid/（失败轮原文留存）

