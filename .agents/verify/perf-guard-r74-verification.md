# perf-guard-r74 独立验收报告（G-09 verifier）

- 编号：r74-verification｜任务：task-417｜owner：perf-guard-verifier（独立于 perf-guard，不复用其结论）
- 日期：2026-11-30｜工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`（git 根）
- 被测报告：`.agents/verify/perf-guard-r74.md`（167 行，commit `7c502dc`，父提交 `c6cea2e`）
- 被测版本：v0.1.11（发版 `e880efc` 后仅 4 笔文档提交，代码零 diff）
- **总评：PASS** — 八项逐项核对无 BLOCKED 项；数字自洽、基线逐字、A/B 归因成立、吞吐一致、诚实边界到位、git 合规、清理干净。
- **非阻断提醒**：§4/§5 的「彼此差 ≤1.7%」是四舍五入边界的近似表述（按较大值为分母 1.70%、按较小值为分母 1.73%），不影响等价结论；建议（非强制）改成「约 1.7%」或「≤1.8%」，是否回派订正由 lead 裁决。详见第 3 项。

> 纪律声明：全程只读（read/grep/glob/git 只读查询 + curl healthz），未 pull / 装包 / 编译 / 跑容器 / 联网业务 / 改生产代码。唯一可写产物为本文件。**运行态数值未独立重放**（隔离实例与二进制已按报告删除），本报告采信原始一手证据 + 逻辑自洽复核 + 只读 git/源码复核，不伪造重放。

---

## 逐项结论（命令 + 退出码 + 关键输出）

### 1. 数字自洽 — PASS

- `read .agents/verify/perf-guard-r74.md` → 167 行；§1–§5 各表数字逐字一致，无同数异写。
- 最慢 p95 `0.728ms` 出现在 §2 表 `GET /api/v1/system/info` 带会话（200）行、§2.3 红线表、§5 判据①，三处一致。
- 69× 余量：`python3 -c "print(50/0.7280)"` → **68.6813** ≈ 69×，算对（exit=0）。
- 端点集/方法与 r48 §1.1 一致：`read perf-regression-r48.md` §1.1 表 + 报告 §1 表逐行对照——端点集（healthz / system-info 带&不带会话 / auth/session / 未鉴权 401×50 / login×5）、Python `http.client` 每请求新建 TCP、`perf_counter` 包围 request→read、n=200 弃 30 预热、nearest-rank（`ceil(q·n)`，第 190 位=p95）、3s×1/4/8/16 并发——完全一致。
- `wc -l` → 167；`git hash-object` 工作区 = `git rev-parse 7c502dc:...` = `9cd0427a...`，`git diff 7c502dc -- 报告` 空（提交后无漂移）。

### 2. 基线逐字 — PASS

对照 r48 §2/§3 与 r34 原文（read 逐字核对，全部吻合）：

| 报告引用 | 基线原文 | 结果 |
| --- | --- | --- |
| healthz r48 p95 1.7521 / min 0.1164 / p50 0.8338 / p99 2.2924 / max 2.5101 | r48 §2.1 同值 | 一致 |
| sysinfo 未鉴权 401 r48 p95 1.1627 | r48 §2.1 同值 | 一致 |
| auth/session 带会话 r48 p95 1.7980 | r48 §2.1 同值 | 一致 |
| system-info 带会话 r48 p95 1.5882 | r48 §2.1 同值 | 一致 |
| r34 四端点 p50/p95/p99（0.4675/0.5748/0.6756 等） | r34 §2 同值 | 一致 |
| login r48 mean 72.60 / p50 69.65 / p95 84.41；r34 mean 76.41 | r48 §2.2（mean 72.60）、r34 §3（mean 76.4088） | 一致 |
| 单并发 r48 1883.2 req/s、r34 2590.1；4/8/16 档 2918.8/2725.8/2305.2 与 3759.0/3354.3/2583.3 | r48 §3、r34 §4 同值 | 一致 |
| r48 同二进制 A/B 摆动 2.18×（0.7972→1.7358） | r48 §4 结论1 同值 | 一致 |

命令：`read perf-regression-r48.md`、`read perf-baseline-r34.md`（exit=0）；逐格人工对照，无一处数字被改写或夸大。

### 3. A/B 归因逻辑 — PASS（附非阻断精度提醒）

- §4 表：BASE 0.5410 / H1 0.5473 / H2 0.5380，`HEAD→BASE→HEAD` 同工具链同缓存同端口 55333。等价结论成立：HEAD 两值相对 BASE 分别 +1.16% / −0.55%，均在噪声内；无代码可归因回归，`不派优化卡` 结论有据。
- 精度核对（`python3` 实算，exit=0）：
  - H1 vs BASE = (0.5473−0.5410)/0.5410 = **+1.16%**
  - H2 vs BASE = (0.5380−0.5410)/0.5410 = **−0.55%**
  - H1 vs H2：以较大值 0.5473 为分母 = **1.70%**；以较小值 0.5380 为分母 = **1.73%**（任务卡指出的边界值）
  - 最大两两差 ≈1.7%（按较大值为分母）/ 1.73%（按较小值为分母）
- **判断**：属可接受的四舍五入近似；无论取哪个分母，两版 p95 都 <2% 分散，等价结论稳健，不构成数字不自洽或口径误判。按任务卡第 3 项口径 **不因此 BLOCKED**。
- **订正建议（可选，lead 裁决）**：报告第 **116 行**（§4 结论 1「彼此差 ≤1.7%」）与第 **126 行**（§5 判据②「p95 统计等价（≤1.7%）」），若采严格上界口径，改为「彼此差 **约 1.7%**」或「**≤1.8%**」即可消除第二位小数的边界瑕疵；等价结论与总评均不受影响。

### 4. 吞吐一致性 — PASS

- §3 四档 req/s 2754.8 / 3942.1 / 3445.4 / 2742.5；req 数 8266/11831/10345/8244。`python3` 实算 req/req/s = 3.0006/3.0012/3.0026/3.0060s（exit=0），与「每档 3 秒」自洽。
- 峰值在 4 并发、8/16 回落，曲线形态与 r48/r34 一致。
- vs r48/r34 的百分比（+46%/+35%/+26%/+19% 与 +6%/+5%/+3%/+6%）复算吻合（exit=0）。
- §4 A/B H1→H2 单并发 2399→2818，`python3` 实算摆动 **+17.5%**（exit=0），报告第 117 行写「单并发 +17.5%」一致；H1→BASE→H2 单调上升归因预热/客户端抖动，与 r48 §4 同类现象，逻辑自洽。
- 报告第 99 行明确「req/s 是端到端保守观测值 / 服务端容量的保守下界，**不可解读为 kored 极限吞吐**」，未夸大。

### 5. 诚实边界 — PASS

- `read` §5 判据表 + §8 交付 + r48 诚实边界，逐条核对：单机单实例、Python GIL + 每请求新建 TCP 保守口径、隔离端口 55331/55333（非 8787）、无 pprof/CPU profile、未测 write、sub-ms 单次采样不作代码回归证据——均已声明。
- 判据④「不作超越竞品断言」：报告第 128 行明确「无竞品同口径实测数据、架构不可比、不含任何超越竞品表述」；全文 grep 无超越竞品措辞。
- 与 r48 差异归因：报告第 88/116 行归因为机器负载噪声（r48 loadavg 5.41→5.82 vs 本轮 2.90→3.76），明确「不构成回归证据」「不是 v0.1.7–v0.1.11 代码带来的加速或劣化」，**未把本轮更快包装成优化成果**（第 119 行「如实记录但不判代码因果」）。

### 6. 只读可复跑 — PASS（明确标注未重放运行态）

- 隔离实例与二进制已删，`/tmp/perf-guard-r74.*`、`/tmp/perf-guard-ab2.*` 均 GONE（见第 8 项）——**运行态数值无法逐字重放，本报告不伪造重放**。
- 只读 git 对象复核：
  - `git rev-parse HEAD` → `7c502dc...`（报告提交本身）；`git rev-parse 7c502dc^` → `c6cea2e6b3a420987bd07bc419f86d63eafdd15b`（被测 HEAD，exit=0）。
  - `git diff --stat e880efc c6cea2e` → 仅 4 个 `.agents/verify/` 文档、498 insertions、零代码 diff（exit=0）；`git diff --stat e880efc HEAD` → 再加本报告 167 行，5 文件零代码 diff，印证报告第 6 行「e880efc 后仅文档提交、代码零 diff」。
  - `git cat-file -t e880efc` → commit（exit=0）。
- 源码口径复核（路由存在）：`grep -rn '/-/healthz\|system/info\|auth/session\|auth/login' --include='*.go' internal/ cmd/` → healthz 注册在 `internal/core/httpapi/handlers.go:68`，auth/session 在 `internal/core/httpapi/handlers.go:106`，system-info/auth/login 路由与中间件放行均有命中（exit=0）。
- 报告内部逻辑自洽（§1–§5 数字互证）见第 1–4 项。**采信原始一手证据 + 逻辑自洽复核**，不声称独立重放延迟/吞吐数值。

### 7. git 合规 — PASS

- `git show --stat --format='%H%n%an%n%s%n%b' 7c502dc`（exit=0）：
  - 单文件 `.agents/verify/perf-guard-r74.md`，**167 insertions(+)**，1 file changed。
  - 消息 `[agent:perf-guard] docs(verify): v0.1.11 性能守护实测（p95/吞吐，同口径对比基线）`，`[agent:perf-guard]` 前缀正确。
  - `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（DCO 齐备）。
- HEAD 未被覆盖：`git log --oneline -8` 显示 7c502dc 追加在 c6cea2e 之上（`git rev-parse 7c502dc^` = c6cea2e），非 amend/reset。
- 未 push：`git status -sb` → `## main...origin/main [领先 1]`（报告提交领先远端 1 笔，未推送）。
- 未 tag：`git tag --contains 7c502dc` 空（exit=0）。
- 他人 dirty 原样：`git status --short` 显示 `M scripts/usability-pending.txt` + 多个 `??` 存量，verifier 未改动其中任何一项。
- `git worktree list` → 仅主工作树 `...kore 7c502dc [main]`，无 wt-*/tmp-* 残留。

### 8. 清理 — PASS

只读回读（命令 + 退出码 + 关键输出）：

- `/tmp` 隔离目录：`for d in /tmp/perf-guard-ab2.* /tmp/perf-guard-ab.* /tmp/perf-guard-r74.* /tmp/perf-r48*; do test -e ...; done` → 全部 **GONE**（exit=0）。
- `ls /tmp/*.py` → `No such file or directory`（exit=2，即无匹配，符合预期）；工作区 `ls .tmp/*.py .agents/verify/*.py` → 同无匹配，无一次性 .py 残留。
- 测试端口：`ss -ltn | grep -E ':55331|:55332|:55333'` → **TEST_PORTS_FREE**（exit=0，无匹配）。
- 主实例：`ss -ltn | grep ':8787'` → `LISTEN 127.0.0.1:8787`；`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz` → **HTTP 200**（curl exit=0），主实例全程未动。
- 宿主二进制：`sha256sum bin/kored` → `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（与报告第 29/152 行测前=测后值一致，未被覆盖）；`bin/kored version` → `kored 0.1.11` / `协议 kore.plugin.v1`。
- `.kore-local.yaml`：`stat` → mtime `2026-11-25 20:15:44`，`git status --short .kore-local.yaml bin/kored` 空（exit=0），未改。
- G-30：`grep -nE 'MYSQL_ROOT_PASSWORD=|...|"password":|"secret":|"token":' 报告` → 无匹配（grep exit=1），无明文凭据。

---

## 总评

**PASS**。八项逐项核对全部通过：数字自洽、基线逐字、A/B 归因成立、吞吐一致、诚实边界到位、只读可复跑（运行态数值未独立重放，已明确标注）、git 合规、清理干净。未发现数字不自洽、口径误判、夸大超越竞品、git 越界或清理遗漏，不触发 BLOCKED。

- 唯一非阻断提醒：第 116/126 行「≤1.7%」为四舍五入边界近似（真值 1.70%–1.73%），建议但不要求订正为「约 1.7%」或「≤1.8%」，由 lead 决定是否回派；不影响等价结论与总评。

## 提交

唯一新增文件：`.agents/verify/perf-guard-r74-verification.md`（本文件）。精确 `git commit -s -m "[agent:perf-guard-verifier] docs(verify): 性能守护 r74 独立验收 PASS" -- .agents/verify/perf-guard-r74-verification.md`；只 commit，不 push / tag；禁 add . / amend / reset / force。
