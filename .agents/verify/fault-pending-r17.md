# task-139 验收报告：app-deploy / container 两行合成债登记更新（r17）

> 状态: 已提交（数据提交 `00e4f26`）· 日期: 2026-12-01 · 执行: `[agent:fault-pending-r17]`
> 写域: `scripts/fault-synthetic-pending.txt`（仅 2 行 + 本报告）
> 依据: task-139、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/e / §1.3 / §7、`.agents/verify/appd-real.md` §1/§4、`.agents/verify/container-real.md` §1/§5、`scripts/presets-check.sh` 的 `FAULT_SYNTHETIC_RE` 与 `load_fault_synthetic_pending`
> 纪律: 单写者；只改 app-deploy / container 两行；其它 18 行逐字不变；不 push / 不 amend / 不 `git add .`

## 0. 结论

- **两行理由已按报告事实更新**：app-deploy 写「kill/disk/cgroup 真实已落地 + 超时/方法级矩阵残留」；container 写「daemon 不可达 / 真容器停机 / CLI SIGKILL 真实已补 + timeout/disk/cgroup 未落地」。四段格式（`id|日期|v1.1|理由`）不变，理由内无 `|`。
- **数据校验全绿**：20 行数据、20 个唯一 id、四段格式 0 异常；除这两行外其余 18 行逐字一致（行号与内容都不变）。
- **presets-check 前后同为 8 pass / 20 warn / 0 fail**，且两行新理由在 WARN 回显中原样出现（§3）。
- **未删登记行**：两仓合成命中仍在（app-deploy `helper_test.go` 3 处、container `helper_test.go` 3 处），按 ADR-0072 §7 只有「真实注入补齐且合成用例可移除」才删行；本卡只更新债务理由，不动期限与登记日期。
- 提交：`00e4f26`（`[agent:fault-pending-r17] chore(scripts): ...`），1 file / +2 −2，未 push。

## 1. 两行 before / after

### 1.1 app-deploy（第 20 行）

事实来源：`.agents/verify/appd-real.md` §1「真伪对照」表与 §4「建议 pending 行」。

before：

```text
app-deploy|2026-12-01|v1.1|四类方法级注入共用 apop.NewFaultError(kind)；artifact_test.go 的真实只读数据根仅旁证，不覆盖四类命名用例
```

after：

```text
app-deploy|2026-12-01|v1.1|kill/disk/cgroup 真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性
```

与任务卡建议原文的出入（按报告修正）：

- 补「均由 KORE_REAL_FAULT=1 门控」：报告 §2 明确只有 `=1` 才真跑，其余 skip，属关键事实。
- 补「只证明 classify() 映射、不证明物理真实性」：报告 §4/§7 明确合成矩阵的真实性边界，任务卡建议未写。
- 用「3 方法×四类」而非泛称：报告 §4 按现场 3 个方法（`deploy` / `list` / `remove`）实测。

### 1.2 container（第 22 行）

事实来源：`.agents/verify/container-real.md` §1.1–§1.4 与 §5「建议 pending 行」。

before：

```text
container|2026-12-01|v1.1|四类共用 containerop.NewFaultError(kind)，无真实物理故障
```

after：

```text
container|2026-12-01|v1.1|真实注入已补：daemon 不可达（错误 DOCKER_HOST：tcp 不可达/陈旧 unix socket → E_UNSUPPORTED+docker_missing；缺失 socket 因 docker 29 新文案落 E_UPSTREAM，待生产 classify 补关键词）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed），均由 KORE_REAL_FAULT=1 门控；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵，timeout/disk/cgroup 真实注入未落地（ENOSPC 无插件自有落盘面，cgroup 未建真实 scope）
```

与任务卡建议原文的出入（按报告修正）：

- 补「缺失 socket 因 docker 29 新文案落 E_UPSTREAM」的归因（报告 §1.1 R1），这是真实注入的已知缺口，不能省略。
- 补「stats pids=0」与「插件 start/stop 真实往返」（报告 §1.2 第 5–7 步）。
- 补「ENOSPC 无插件自有落盘面，cgroup 未建真实 scope」的未落地依据（报告 §1.4 / §7 R2），避免把「未落地」写成原因不明。

## 2. 校验：20 行 / id 唯一 / 四段 / 其它 18 行逐字不变

命令（exit 0）：

```bash
python3 - <<'PY'
# 统计非注释数据行；按 | 拆 4 段；比对改动前快照
# 快照 = 改动前用同一解析器导出的 20 行（行号<TAB>原文）
PY
```

输出原文：

```text
total_lines: 39
data_rows: 20
unique_ids: 20 unique
bad_four_segment_rows: []
file_sha256: 842fc6756395eb138ab1c397c8445eaa25b1ed2a8f034bce4fca423235168390
changed_rows: [(20, 'app-deploy'), (22, 'container')]
missing_before_rows: []
other_18_rows_identical: True
reason_has_pipe: False
```

对照项：

| 校验项 | 结果 | 证据 |
| --- | --- | --- |
| 数据行数 = 20 | ✅ | `data_rows: 20`（39 行文件中 19 行注释 + 20 行数据） |
| id 唯一 | ✅ | `unique_ids: 20 unique` |
| 四段格式（`id\|日期\|v1.1\|理由`） | ✅ | `bad_four_segment_rows: []`；`load_fault_synthetic_pending` 同口径要求 4 段全非空 |
| 理由内不含 `\|` | ✅ | `reason_has_pipe: False` |
| 仅两行变化 | ✅ | `changed_rows: [(20,'app-deploy'), (22,'container')]` |
| 其它 18 行逐字不变 | ✅ | `other_18_rows_identical: True`（含行号一致，无增删行） |
| 文件 sha256（before → after） | 变更符合预期 | `1b868356…82dbb` → `842fc675…168390` |

补充：`git diff --stat` 为 `1 file changed, 2 insertions(+), 2 deletions(-)`；diff 内 `-` 行恰为两条 before 原文，`+` 行恰为两条 after 原文，上下文行未动。

## 3. presets-check（更新后实跑）

命令（exit 0）：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
GOCACHE=/tmp/gocache-fp17 GOTMPDIR=/tmp/gotmp-fp17 bash scripts/presets-check.sh
```

汇总行原文：

```text
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.0s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.2s（单仓上限 120s；静态已不满足的仓不跑）
presets-check: 8 pass, 20 warn, 0 fail
```

两行理由回显原文（`[WARN] production 判据② 合成故障登记`，为便于阅读按行摘录，理由段为新内容）：

```text
[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: app-deploy: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：kill/disk/cgroup 真实注入已落地（真实 docker CLI 替身被 SIGKILL、64 KiB tmpfs 真实内核 ENOSPC、systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 真实内核 OOM，均由 KORE_REAL_FAULT=1 门控）；残留合成为超时用例与 3 方法×四类 apop.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性）: helper_test.go:17 FaultKind；helper_test.go:21 NewFaultError；helper_test.go:25 NewFaultError（fault-synthetic-pending.txt）

[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）: container: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：真实注入已补：daemon 不可达（错误 DOCKER_HOST：tcp 不可达/陈旧 unix socket → E_UNSUPPORTED+docker_missing；缺失 socket 因 docker 29 新文案落 E_UPSTREAM，待生产 classify 补关键词）、真实容器停机（alpine sleep 30 外部 stop → health exited/stats pids=0；插件 start/stop 真实往返）、真实 docker CLI 子进程 SIGKILL（E_UPSTREAM signal: killed），均由 KORE_REAL_FAULT=1 门控；残留为四类方法级 containerop.NewFaultError(kind) 协议码矩阵，timeout/disk/cgroup 真实注入未落地（ENOSPC 无插件自有落盘面，cgroup 未建真实 scope））: helper_test.go:19 FaultKind；helper_test.go:23 NewFaultError；helper_test.go:27 NewFaultError（fault-synthetic-pending.txt）
```

基线对照：更新前同一命令同为 `8 pass, 20 warn, 0 fail`（`/tmp/presets-before.log`）；本卡只改理由文本，不改变 WARN/FAIL 计数，符合预期。

## 4. 提交

```text
[main 00e4f26] [agent:fault-pending-r17] chore(scripts): app-deploy/container 合成债登记理由按真实注入事实更新
 1 file changed, 2 insertions(+), 2 deletions(-)
```

- 数据提交 sha：`00e4f264559badddd1a963001f3855f1eaac2ff7`（`00e4f26`）。
- 精确路径提交：`git commit -s -m "..." -- scripts/fault-synthetic-pending.txt`（一步到位，未 `git add`）；提交前 `git status --short` 仅该文件为 `M`、`git diff --cached` 为空，未夹带他人改动。
- 未 push、未 amend、未 `git add .`。
- 本报告单独提交（同一 `[agent:fault-pending-r17]` 归属），因此报告无法自引用自身 sha；数据提交 sha 如上。

## 5. 诚实边界与残余

1. **只更新登记理由，不补真实注入**：app-deploy 的超时用例、container 的 timeout/disk/cgroup 仍为合成；两行继续保留，期限仍 `v1.1`，符合 ADR-0072 §1.3「清单是带期限债务，不是放行名单」。
2. **登记日期保持 2026-12-01**：该字段是首登日，本次只刷新理由；不因理由修订改动字段口径，避免同一仓出现「两个登记日」歧义。
3. **presets-check 基线本来已是 8/20/0**：dns/echo 的缺类 FAIL 已在此前轮次转绿；本卡未触碰这两仓，也未触碰 `scripts/presets-check.sh` 判据。
4. **合成命中数未变**：app-deploy 命中 `helper_test.go:17/21/25`，container 命中 `helper_test.go:19/23/27`（各 3 处，报告截断上限），与改动前一致——理由更新不改变检测面。
5. **未做的校验**：未跑 `make check` 全量 21 段（本卡写域仅清单文件与报告，`presets-check` 已是 G-18 对应门禁）；未跑插件仓 `KORE_REAL_FAULT=1` 真跑（真跑证据引用 `appd-real.md` §3 / `container-real.md` §3，本卡不重复执行真实故障注入）。
