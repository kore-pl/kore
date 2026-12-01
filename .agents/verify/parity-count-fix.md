# task-198 验收报告：PARITY-GAP 端点计数 73 → 94（双源收敛）

> 执行 agent：`[agent:parity-count-fix]` · 日期：2026-12-01 · 仓：`kore`（`main`）
> 写域：`docs/**`（仅计数相关行）、`.agents/verify/parity-count-fix.md`（本报告）
> 触发：task-197 / `docs-fix-r24` 已把端点真值定为 **94（87 业务 + 7 store，含 UDS-only 1 条）** 并同步 `CORE.md` / `README.md` / `AGENTS.md`，但 `docs/PARITY-GAP.md:55` 仍写 **73（66 业务 + 7 store）**，形成「94 vs 73」双源。
> 约束：只改计数相关行；不动 `.agents/verify/` 内既有冻结证据；不改代码 / 路由 / 门禁判据；不 push / 不 amend / 不 `git add .`。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 现口径双源 | ✅ 已收敛：`PARITY-GAP` 改为 **94 = 87 业务 + 7 store**（含 UDS-only 1 条） | §1.1、§2 |
| 设计文档旧计数 | ✅ 2 份设计文档的现值断言改为 94；R27 的「72 → 73」作为历史 +1 记录保留并就地标注现真值 | §1.2、§1.3 |
| 历史递进记录 | ✅ 保留未改（`CORE.md` §2.4/§12.2、`AGENTS.md` §6 的 73→76→81→94 递进是口径沿革，不是现值） | §3.1、§3.2 |
| `bash scripts/docs-check.sh` | ✅ `exit 0`（5 pass / 1 warn / 0 fail，WARN 为存量 11 份行数越界） | §4.1 |
| `bash scripts/store-check.sh` | ✅ `exit 0`（24 pass / 0 fail / 0 warn） | §4.2 |
| `git diff` 写域 | ✅ 仅 3 份文档 + 本报告，无越界；未碰冻结证据 | §5 |
| 提交 | `[agent:parity-count-fix]`，精确路径 + `--`，未 push / 未 amend / 未 `git add .` | §6 |

## 1. 逐处 before / after

### 1.1 `docs/PARITY-GAP.md:55`（本次主目标，唯一直述 73 的现值）

- before：

```text
- **内核侧**：`internal/core/` 15 个包、HTTP API 73 端点（66 业务 + 7 store）、8 个场景预设；……
```

- after：

```text
- **内核侧**：`internal/core/` 15 个包、HTTP API 94 端点（87 业务 + 7 store；主 mux 93 条 = 86 业务 + 7 store，另 ADR-0058 的 UDS-only `POST /api/v1/system/self-update` 1 条不进主 mux，按既有口径计入总数；task-197 按 `internal/core/httpapi/*.go` 实际注册重算，逐条见 [CORE.md](./CORE.md) §12.2）、8 个场景预设；……
```

口径与 `CORE.md` §12.2 / `README.md:105` / `AGENTS.md:152` 完全一致：**94 总数 = 主 mux 93（86 业务 + 7 store）+ 主 mux 外 UDS-only 1 → 87 业务 + 7 store**。

### 1.2 `docs/DESIGN-AUDIT-DENY-OPT.md:101`（设计文档里的现值断言）

- before：

```text
- **不新增 HTTP 端点**：无新路由（`/api/v1/audit` 等不变），内核端点计数仍 73（`AGENTS.md` §6 / `CORE.md` §2.4）。
```

- after：

```text
- **不新增 HTTP 端点**：无新路由（`/api/v1/audit` 等不变），内核端点计数不变（当前真值 **94 = 87 业务 + 7 store**，task-197 按实际注册重算；`AGENTS.md` §6 / `CORE.md` §2.4 与 §12.2）。
```

为什么不直接写「仍 73」改成「仍 94」：该句的语义是「本方案不新增端点 ⇒ 计数不变」，把它改成「不变（当前真值 94）」既保住方案意图，也不留下一个会被二次引用的旧现值。

### 1.3 `docs/DESIGN-TOKEN-IP-BIND.md:137` / `:169`（R27 历史 +1 记录）

两处都是 R27 设计期的「72 → 73」增量记录，**不是现值断言**。若把 `72 → 73` 改写成 `72 → 94`，会把「新增 1 条路由」这个史实改成「新增 22 条」，属于伪造历史。处理方式：保留 R27 增量，就地标注现真值，使任何按 73 检索的人立即落到 94。

- `:137` before：

```text
……新增路由使 CORE.md 端点计数 72 → 73（实施时同步，见 §6.1）。
```

- `:137` after：

```text
……新增路由使 CORE.md 端点计数 72 → 73（R27 实施时口径，实施时同步，见 §6.1；端点真值已于 task-197 按 `internal/core/httpapi/*.go` 实际注册重算为 **94 = 87 业务 + 7 store**，见 [CORE.md](./CORE.md) §12.2）。
```

- `:169` before：

```text
| [CORE.md](./CORE.md) §2.6（auth 模块，约 59 行）与 §2.4 端点清单（约 64 行） | 增token 绑定规则与新 `PUT /security/tokens/{id}`；端点计数 72 → 73，同步两处数字，避免再次出现「70/63」漂移 |
```

- `:169` after：

```text
| [CORE.md](./CORE.md) §2.6（auth 模块，约 59 行）与 §2.4 端点清单（约 64 行） | 增token 绑定规则与新 `PUT /security/tokens/{id}`；端点计数 72 → 73（R27 实施时 +1；现真值为 94 = 87 业务 + 7 store，task-197 重算），同步两处数字，避免再次出现「70/63」漂移 |
```

## 2. 真值独立复核（不照抄 task-197 结论）

按 `CORE.md` §12.2 同口径在**本卡现场重数**（只数具体「方法 + 路径」，不数 catch-all / healthz / 静态前缀）：

```console
$ grep -rn "HandleFunc(" internal/core/httpapi/*.go | grep -v _test.go | wc -l
109
$ grep -c "store/"  # 7 条 store 具体路由 + 1 条 /api/v1/store/ 兜底
...
```

| 类别 | 条数 | 计算 |
| --- | --- | --- |
| `HandleFunc` 总数（非测试） | 109 | 分文件：handlers 75 / logalerts 6 / migrate_cron 3 / migrate_db 4 / migrate_rewrite 4 / restart 3 / sessions 5 / site_import 2 / site_rewrite 3 / firewall_v6 1 / server 3 |
| catch-all / 前缀兜底 | 13 | `routes()` 6 + 独立注册组 7（与 §12.2 一致） |
| 具体路由 | 96 | 109 − 13 |
| 静态前缀 / healthz | 2 + 1 | `GET /{$}`、`GET /assets/*`、`GET /-/healthz` |
| **主 mux 端点** | **93** | 96 − 2 − 1；其中 store 7 → 业务 **86** |
| 主 mux 外 UDS-only | 1 | `POST /api/v1/system/self-update`（`internal/core/httpapi/selfupdate_local.go:36`，独立 socket + 独立 `http.Server`，不进主 mux） |
| **端点总数** | **94** | 86 + 7 + 1 = **87 业务 + 7 store** |

复核结论：**94 = 87 业务 + 7 store** 成立，与 task-197 / `CORE.md` §12.2 一致，故本次按 94 收敛而非发明新数。

## 3. grep 复核

### 3.1 旧现值表述已清零（A 组，期望「无输出 + exit 1」）

```console
$ grep -rnE "HTTP API[^0-9]{0,6}(73|76|81)[ ]*(个)?[ ]*端点|(73|76|81)[ ]*端点|端点计数仍[ ]*(73|76|81)\b|66[ ]*业务" docs README.md AGENTS.md
（无输出）
A_EXIT=1
```

覆盖 `docs/`（递归，含 `docs/DECISIONS/`、`docs/site/`）、根 `README.md`、根 `AGENTS.md`；即「73/76/81 作为**现值端点总数**」的表述已全部清零。

### 3.2 保留项（历史递进 / R27 增量，均为 B/C 组命中，**故意不改**）

| 文件:行 | 形态 | 定性 |
| --- | --- | --- |
| `docs/CORE.md:418` | `70 → 71 → 72 → 73 → 76 → 81 → 94` + 「81 少算 12 条」 | 端点口径沿革与旧值错因，是 94 的来源说明，删了就断链 |
| `docs/CORE.md:64` | 路由清单内「task-190，端点计数 73→76」「端点计数 76→81」 | 各 task 的**历史增量**注记（相邻正文已有 94 现值与 §12.2 指引） |
| `AGENTS.md:152` | 「由 72→73、task-190 由 73→76、task-192 由 76→81，task-197 … 重算为 94」 | 同上，且已明确 81 为少算 |
| `docs/DESIGN-TOKEN-IP-BIND.md:137,169` | 「72 → 73」R27 实施时 +1 | 历史增量；已就地标注现真值 94（§1.3） |

判定标准：`73/76/81` 只允许出现在**带时间/任务锚点的历史递进**里；任何「现在是多少」的句式必须是 94。C 组现场输出：

```console
$ grep -rnE "(73→76|76→81|81 少算|70 → 71 → 72 → 73 → 76 → 81 → 94)" docs README.md AGENTS.md
docs/CORE.md:64: …（task-190，端点计数 73→76）…
docs/CORE.md:418: **端点计数变化**：§2.4 的 **70 → 71 → 72 → 73 → 76 → 81 → 94** …
AGENTS.md:152: … 由 72→73、task-190 由 73→76、task-192 由 76→81，task-197 … 重算为 94 …
C_EXIT=0
```

### 3.3 现值 94 覆盖（D 组）

```console
$ grep -rnE "94[ ]*端点|94[ ]*个端点" docs README.md AGENTS.md
docs/PARITY-GAP.md:55: … HTTP API 94 端点（87 业务 + 7 store；…）
docs/CORE.md:64: … 共 **94 个端点**（87 业务 + 7 store；…）
README.md:105: … **94 个端点**（87 业务 + 7 store；…）
AGENTS.md:152: … HTTP API **94 个端点**：87 业务 + 7 store（…）
D_EXIT=0
```

四份文档（含本次修的 `PARITY-GAP`）均为 94，双源消除。

## 4. 门禁

### 4.1 `docs-check`

修前（基线，`git stash` 不需要：改动前先跑过一次）：

```console
$ bash scripts/docs-check.sh; echo "EXIT=$?"
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
EXIT=0
```

修后：

```console
$ bash scripts/docs-check.sh; echo "EXIT=$?"
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
EXIT=0
```

WARN 为存量「11 份文档行数越界」（`docs/DETAIL.*`、`docs/SECURITY.md` 等），修前修后同值，与本次改动无关。

### 4.2 `store-check`

修前 / 修后同值：

```console
$ bash scripts/store-check.sh; echo "EXIT=$?"
DIST 检查(按 dist 文件计): 245 一致 / 0 缺件跳过 / 27 索引未收录跳过
store-check: 24 pass, 0 fail, 0 warn
EXIT=0
```

## 5. 写域核对

```console
$ git status --short
 M docs/DESIGN-AUDIT-DENY-OPT.md
 M docs/DESIGN-TOKEN-IP-BIND.md
 M docs/PARITY-GAP.md
?? .agents/verify/parity-count-fix.md
（其余为并发轨道既有 untracked，未触碰）
```

- 只改 3 份 `docs/` 的计数相关行 + 本报告；`README.md` / `AGENTS.md` / `CORE.md` 本轮**无需再改**（task-197 已对齐 94）。
- `.agents/verify/` 内既有冻结证据未改动（本报告是新增文件，不是改写）。
- 未改代码、路由、脚本、门禁判据。

## 6. 提交

| 项 | 值 |
| --- | --- |
| 提交 | `b70412a` `[agent:parity-count-fix] docs(parity,design): PARITY-GAP 端点计数 73→94 并收敛设计文档旧现值（task-198）` |
| 回填提交 | 本报告所在提交（`git log -1 --format=%h -- .agents/verify/parity-count-fix.md`；不回填自身 sha，避免自引用） |
| 路径 | `docs/PARITY-GAP.md`、`docs/DESIGN-AUDIT-DENY-OPT.md`、`docs/DESIGN-TOKEN-IP-BIND.md`、`.agents/verify/parity-count-fix.md`（精确 `git commit -- <paths>`） |
| 边界 | 未 push、未 amend、未 `git add .` |

## 7. 残余风险（如实披露）

1. **历史递进里仍有 73/76/81**：按 §3.2 保留（`CORE.md` §2.4/§12.2、`AGENTS.md` §6、R27 设计文档增量注记）。任何人 grep 旧数会命中这些行，但每行都有时间/任务锚点或现真值指引，不会读成现值。若后续要求「grep 零命中」，需同时改写 `CORE.md` §12.2 的口径沿革段——那会毁掉 94 的推导链，不建议。
2. **`PARITY-GAP` 其他数字未复测**：本卡只收敛端点计数，文件内的资源 / 索引 / 发布态数字仍是 2026-11-30 快照，未在本轮重测（原文已标时点，不在本卡写域）。
3. **并发写域**：`docs/PARITY-GAP.md` 属多轨共用文档，本卡仅动 1 行；提交用精确路径 + `--`，若发现被他人提交带走，按 G-12 追加留痕提交、不改写历史。
