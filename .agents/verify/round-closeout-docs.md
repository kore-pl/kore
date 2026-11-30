> 状态: 实测 · 归属: scribe（round-closeout / task-15）· 更新: 2026-11-30 · 里程碑: M5

# 本轮收口文档终对齐验收（task-15 / round-closeout-docs）

- 执行者：scribe `round-closeout`；角色：文档收口（不写代码、不改测试、不改判定真源之外的文件）。
- 写域：`docs/PARITY-GAP.md`、`docs/FEATURE-PARITY.md`、`docs/PLUGIN-MATURITY.md`、`docs/PLUGIN-CATALOG.md`、`.agents/HANDOFF.md`、`.agents/LOG/DECISIONS.md`、`.agents/verify/{repo-prep.md,round-closeout-docs.md}`、`kore-plugin-dns/{README.md,CONTRIBUTING.md}`。
- 明确未碰：`docs/SECURITY.md`、`docs/ROADMAP.md`、`docs/DECISIONS/**`、`web/**`（并发轨道写域）；`docs/COMPATIBILITY.md`（lead 另派小卡）；任何测试 / 评分 / CI 资产；未 push、未 amend、未 `git add .`。
- 结论：**文档已按 2026-11-30 现场事实重算并落账**；`docs-check` exit 0；kore / dns 各自精确提交（见 §4）。

## 1. 现场对账（先跑后写）

### 1.1 索引 24 条 ↔ 各仓 `info.json`（版本 / depth_level）

命令（PARITY-GAP §4 原文，cwd=`/home/pt/Work/GolandProjects/kore-pl`）：

```bash
python3 - <<'PY'
import json, glob, os
idx = {p["id"]: p for p in json.load(open("kore-plugins/index/plugins.json"))["plugins"]}
for f in sorted(glob.glob("kore-plugin-*/info.json")):
    r = os.path.dirname(f)[len("kore-plugin-"):]
    d = json.load(open(f))
    e = idx.get(r, {})
    print(r, d["version"], d.get("depth_level"), e.get("version"), e.get("depth_level"),
          "OK" if (d["version"] == e.get("version") and d.get("depth_level") == e.get("depth_level")) else "MISMATCH")
PY
```

输出（exit 0，24 行全 `OK`；索引 `23 production / 1 basic`，basic 仅 `integrity`）：

```text
index total: 24
app-deploy 0.4.2 production 0.4.2 production OK
backup 0.6.0 production 0.6.0 production OK
container 0.6.2 production 0.6.2 production OK
cron 0.9.1 production 0.9.1 production OK
db-mysql 0.5.3 production 0.5.3 production OK
db-postgres 0.6.1 production 0.6.1 production OK
discover 0.3.2 production 0.3.2 production OK
dns 0.5.4 production 0.5.4 production OK
echo 0.1.7 production 0.1.7 production OK
file 0.3.7 production 0.3.7 production OK
firewall 0.3.2 production 0.3.2 production OK
integrity 0.6.1 basic 0.6.1 basic OK
logs 0.5.5 production 0.5.5 production OK
monitor 0.6.0 production 0.6.0 production OK
process 0.3.1 production 0.3.1 production OK
redis 0.6.1 production 0.6.1 production OK
runtime-node 0.4.2 production 0.4.2 production OK
runtime-php 0.4.0 production 0.4.0 production OK
runtime-python 0.5.1 production 0.5.1 production OK
site 0.9.0 production 0.9.0 production OK
ssh-guard 0.6.0 production 0.6.0 production OK
ssl 0.8.1 production 0.8.1 production OK
terminal 0.2.2 production 0.2.2 production OK
waf 0.6.0 production 0.6.0 production OK
```

### 1.2 `tests/boundary/` 与 `tests/fault/` 覆盖

命令与输出（exit 0）：

```text
kore-plugin-app-deploy/      boundary=Y fault=Y
kore-plugin-backup/          boundary=Y fault=Y
kore-plugin-container/       boundary=Y fault=Y
kore-plugin-cron/            boundary=Y fault=Y
kore-plugin-db-mysql/        boundary=Y fault=Y
kore-plugin-db-postgres/     boundary=Y fault=Y
kore-plugin-discover/        boundary=Y fault=Y
kore-plugin-dns/             boundary=Y fault=Y
kore-plugin-echo/            boundary=Y fault=Y
kore-plugin-file/            boundary=Y fault=Y
kore-plugin-firewall/        boundary=Y fault=Y
kore-plugin-integrity/       boundary=Y fault=Y
kore-plugin-logs/            boundary=Y fault=Y
kore-plugin-monitor/         boundary=Y fault=Y
kore-plugin-process/         boundary=Y fault=Y
kore-plugin-redis/           boundary=Y fault=Y
kore-plugin-runtime-node/    boundary=Y fault=Y
kore-plugin-runtime-php/     boundary=Y fault=Y
kore-plugin-runtime-python/  boundary=Y fault=Y
kore-plugin-site/            boundary=Y fault=Y
kore-plugin-ssh-guard/       boundary=Y fault=Y
kore-plugin-ssl/             boundary=Y fault=Y
kore-plugin-terminal/        boundary=Y fault=Y
kore-plugin-waf/             boundary=Y fault=Y
```

### 1.3 门禁与静态检查

| 命令（cwd=`kore`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；1 WARN = 既有 11 份 docs 行数越界（与本卡无关） |
| `bash scripts/secret-check.sh` | **0** | `0 FAIL / 48 处匹配`（5 WARN 为 grep 正则模式，非凭据） |
| `GOCACHE=<workspace>/.verify-gocache-p2 bash scripts/presets-check.sh` | **0** | `depth_level 核对: 24 个已收录插件 · 不一致 0 条`；`production 声明核对: 23 条 · 判据①②全满足 23 条`；`判据① 实跑 PASS 23 / 不通过 0`；`presets-check: 8 pass, 0 warn, 0 fail` |
| `bash scripts/store-check.sh` | **0** | `store-check: 24 pass, 0 fail, 29 warn`；`[OK] kore-plugin-dns`（dns README 版本漂移已消除） |
| `git diff --check`（kore / dns） | **0** | 无输出 |

## 2. 逐条 before / after

### 2.1 `docs/PARITY-GAP.md`

| 项 | before | after |
| --- | --- | --- |
| §0 快照基线 | `kore` HEAD `f14b502`（2026-11-30） | `kore` HEAD `3441c8c`（本轮采集基线；注明并发轨道会使 HEAD 前进，数字以 §4 复跑为准） |
| §0 总账 | 22 域 = 14 生产级 + 8 基础级 + 6 不做 | 22 域 = **19 生产级 + 3 基础级** + 6 不做 |
| §0 域/仓对应 | 14 域由 12 生产级插件承载；8 基础级插件一一对应 | 19 域由 17 生产级插件承载；3 基础级插件 = `waf` / `ssh-guard` / `integrity` |
| §0 分级口径 | 索引 18/6、仓库 21/3；三仓待收录；presets-check 会 FAIL | 索引 **23/1**、仓库 **23/1**（basic 仅 `integrity`）；24/24 一致；presets-check 0 条不一致、判据①② 23/23 |
| §1.1 五仓行 | runtime-node 0.4.1 基础级 / runtime-python 0.5.0 基础级 / db-postgres 基础级 / dns 基础级 / container 基础级 | runtime-node **0.4.2 生产级** / runtime-python **0.5.1 生产级** / db-postgres **0.6.1 生产级** / dns **0.5.4 生产级** / container **0.6.2 生产级**；各补边界用例证据 |
| §1.1 合计 | 生产级 14、基础级 8；边界仅两仓缺；G10 索引 18/6、仓库 21/3 | 生产级 **19**、基础级 **3**；**boundary 24/24**；G10 索引 **23/1**、仓库 **23/1**（仅 `integrity`） |
| §1.2 索引版本 | 21 一致 / 3 在途（dns / container / db-postgres） | **24 一致 / 0 在途**（现场 24 行全 OK） |
| §1.2 depth | 索引 18/6、仓库 21/3 | 两镜头同值 **23/1 / 23/1**，仅 `integrity` basic |
| §1.2 G-20 判据物 | boundary 22/24，缺 runtime-node / runtime-python | boundary **24/24**（G03 闭环） |
| §1.2 内核侧 | 空载 13.18 MiB、二进制 9.99 MiB、首屏 59,709 B（写法像当前值） | 空载 **14.50 MiB（14,852 KiB，60s 中位）**、满载 **14.70 MiB（15,052 KiB）**、二进制 **12.90 MiB（13,525,154 B，构建自 `aea2404`，固定 sha256 `343373ba…`）**；首屏 **59,709 B 标注为 2026-11-23 时点、未复测** |
| §1.2 发布态 | 直接写 24 条下载 URL 全 200 | 保留历史快照，并注明「早于本轮索引收录，域名/资产状态未在本轮重测」 |
| §2 头部计数 | 共 14 条：待推进 6、受阻 2、不排期/不做 3、不可比 1、文档回写 1、已闭环 1 | 共 14 条：待推进 2、部分闭环/部分取证 2、受阻 2、不排期/不做 3、不可比 1、文档回写 1、**已闭环 3** |
| §2 G03 | 2 仓缺 boundary，计划 v1.1 补 | **已闭环（2026-11-30）**：24/24；runtime-node 0.4.2（22 Test / 243 RUN）、runtime-python 0.5.1（19 Test / 74 RUN）、dns 0.5.4（19 用例 / 802 行） |
| §2 G06 | 无矩阵报告，10 发行版只能标设计目标 | **部分取证**：4/10 容器冒烟，debian:12 / ubuntu:24.04 / rockylinux:9 PASS；alpine:3.19 `serve` exit 6（缺 `groupadd`/shadow-utils），补 `shadow` 后 healthz 200；列明未测 6 行、arm64 未测、容器≠真机；Alpine 处置保留待 architect 裁决 |
| §2 G07 | 空载 13.18，满载/goroutine 未测，17.8 口径未统一 | **已闭环**：空载 14.50 / 满载 14.70 MiB、goroutine 11、fd 15、CPU 0–10 ms/60s；满载 = 唯一 resident 组合 2 个（site+terminal），第 3 个受 `resident_max=2` 限制未验证；无 cgroup 限额；17.8 无命令/中位数/窗口、当前最高 15.20 MiB，**弃用** |
| §2 G10 | 索引 18/6、仓库 21/3，6/3 个待升 | **部分闭环**：索引/仓库 **23/1**，五仓已收录；剩 `integrity` basic，升级属另一裁决、不在本轮 |
| §2 G15 | 三份对标文档四处漂移（含 18/6、21/3） | **部分闭环**：本轮已回写三份文档的 5 仓版本/depth 与计数；长尾历史口径按各文件既有快照保留 |
| §3 诚实边界 4 | 基础级 8 域边界延 v1.1；生产 CA、Linux 全矩阵、资源满载三项未取证 | 基础级 **3 域**；资源满载 G07 已闭环，未取证项改为「生产 CA、Linux 全矩阵、三处文案一致」 |
| §3 诚实边界 5 | 结论只在 `f14b502` 成立 | 基线改为 `3441c8c`；换 HEAD 先重跑 §4 |
| §4 复跑命令 | 只列版本/depth、boundary、docs-check | 追加现场结果注释，并加入 `presets-check`（G-20 depth + 判据①②） |

### 2.2 `docs/FEATURE-PARITY.md`

| 项 | before | after |
| --- | --- | --- |
| §0 口径 | 14 项生产级 / 8 项基础级 | **19 / 3**；并注明插件仓 `depth_level` 口径 23 production / 1 basic（仅 `integrity`） |
| §1 原则 5 | 生产级（12）/ 基础级（8） | **生产级（17）/ 基础级（3：waf / ssh-guard / integrity）** |
| 矩阵 Node 行 | 基础级；`runtime-node` 0.4.1；边界用例延 v1.1 | **生产级**；0.4.2（22 Test / 243 RUN，`9b44aa9`，`rn-prod.md`） |
| 矩阵 Python 行 | 基础级；`runtime-python` 0.5.0；边界用例延 v1.1 | **生产级**；0.5.1（19 Test / 74 RUN，`76ac4c1`，`rp-prod.md`） |
| 矩阵 PostgreSQL 行 | 基础级 | **生产级**；0.6.1（边界 + G-33 A1 回归，`repo-prep.md`） |
| 矩阵 DNS 行 | 基础级 | **生产级**；0.5.4（19 用例 / 802 行，`repo-prep.md`） |
| 矩阵容器行 | 基础级 | **生产级**；0.6.2（边界 + G-33 A1 回归，`repo-prep.md`） |
| §4 数据口径收口句 | 22 域 / 14 生产级 + 8 基础级 | 22 域 / **19 生产级 + 3 基础级** |

### 2.3 `docs/PLUGIN-MATURITY.md`

| 项 | before | after |
| --- | --- | --- |
| §0 盘点时刻 | 索引 18/6、仓库 HEAD 20/4（含 dns 未提交说明） | 索引 **23/1**、仓库 HEAD **23/1**（basic 仅 `integrity`）；五仓已收录 |
| §0 分级口径 | 12 生产级 / 8 基础级 | **17 生产级 / 3 基础级** |
| §0 当前结论一句话 | 索引 18/6、仓库 20/4；12/8；索引对齐 22/24、两仓待入 | 索引 **23/1**、仓库 **23/1**；**17/3**；**24/24 版本与 depth 一致** |
| §0.1 收口注 | 22/24 一致；container/db-postgres 待收录 | **24/24 一致**；补 dns 0.5.4 / container 0.6.2 / db-postgres 0.6.1 / runtime-node 0.4.2 / runtime-python 0.5.1 |
| §2 版本列口径 | 索引 db-postgres 0.6.0 / dns 0.5.3 / container 0.6.1 / runtime-python 0.5.0 / runtime-node 0.4.1 | 索引 **0.6.1 / 0.5.4 / 0.6.2 / 0.5.1 / 0.4.2** |
| §2 depth 复核段 | 索引 6 个 basic、仓库 4 个；12/8 | 索引 **23/1**、仓库 **23/1**（仅 `integrity`）；**17/3** |
| §2 Node / Python 行 | 「索引已同步 0.4.1 / 0.5.0；HEAD 升级中，收录后回写」 | 「索引已同步 **0.4.2 / 0.5.1（production）**，boundary 22 Test·243 RUN / 19 Test·74 RUN」 |
| §5 汇总 | 索引对齐 22/24 | **24/24 版本与 depth 一致** |
| §6 版本比对注释 | 22/24 一致、两仓待收录 | **24/24 一致** |

### 2.4 `docs/PLUGIN-CATALOG.md`

| 项 | before | after |
| --- | --- | --- |
| web / data / ops 表五仓等级 | runtime-node / runtime-python / db-postgres / dns / container 均基础级 | 五仓均 **生产级** |
| §6.1 标题与统计 | 12 生产级 / 8 基础级 | **17 生产级 / 3 基础级**（生产级名单加五仓；基础级名单只剩 waf / ssh-guard / integrity） |
| §6.1 echo 口径 | 不参与 12/8；12/8 统计只数 20 个产品插件 | 不参与 **17/3**；并注明 24 仓 depth 口径 **23 production / 1 basic** |
| 升级判据尾句 | v1.1 把 8 个基础级全部升生产级 | v1.1 把**剩余 3 个**基础级升生产级 |
| echo 单列段 | 12 生产级 / 8 基础级 | **17 生产级 / 3 基础级** |

### 2.5 `.agents/HANDOFF.md`

在 §0.0.10「内存 17.8 MiB」条下追加复核标注：**17.8 MiB 已被 `resource-full-load.md` 复核取代——当前满载 14.70 MiB（空载 14.50、请求风暴后最高 15.20）；17.8 无原始命令 / 中位数 / 采样窗口，按 G-03 不再引用（弃用）。**

### 2.6 `.agents/LOG/DECISIONS.md`

追加一行（2026-11-30）本轮收口裁决（G-23）：记录 G03/G07 闭环、G10 部分闭环（剩 `integrity`）、G06 部分取证（4/10 容器冒烟、Alpine 缺 shadow-utils）、索引三批收录、echo 边界根因修复、ADR-0063 B 案落地；列 6 组被否项 + Alpine 保留项（先文档前置、行为降级留 architect 裁决）+ 4 条复审条件；证据列同 §1.3。

### 2.7 `.agents/verify/repo-prep.md`

原为未跟踪文件（task-4 产出），本卡按任务卡补提交；内容未改（逐行复核为三仓升级 / 边界 / dist / commit 原文证据）。

### 2.8 `kore-plugin-dns` README / CONTRIBUTING

| 位置 | before | after |
| --- | --- | --- |
| README 顶部 | `info.json.depth_level = "basic"`；故障注入未覆盖四类 | `"production"`；0.5.4 补 `tests/boundary/` 四类后升 production；故障注入边界指向「未完成项」 |
| README 构建段 / 发布产物段 | `dist/dns-0.5.2.tar.gz`（2 处） | `dist/dns-0.5.4.tar.gz` |
| README 未完成项 | 「`depth_level` 仍是 `basic`…不冒充 production」 | 「`depth_level` = `production`（0.5.4 起）」；保留如实边界：`tests/fault/` 已覆盖 kill -9 / 握手超时 / 状态目录 / 配置损坏 / 依赖缺失，「磁盘满 / cgroup 超限」两类仍未见专门用例（不写成已覆盖） |
| README 兼容性段 | 深度等级 `basic` | 深度等级 `production` |
| CONTRIBUTING 顶部 | 深度等级 `basic` | 深度等级 `production` |
| CONTRIBUTING 命令 / 发版段 | `dns-0.5.2.tar.gz`、tag `v0.5.2`（3 处） | `dns-0.5.4.tar.gz`、tag `v0.5.4` |

## 3. 提交

| 仓库 | 提交 | 主题 | 精确路径 |
| --- | --- | --- | --- |
| `kore-plugin-dns` | `6c21e72275d9bec4f65b29997e1c7e2640e5f603` | `[agent:dns-readme] docs: 同步 0.5.4 / production 口径（README/CONTRIBUTING）` | `README.md`、`CONTRIBUTING.md` |
| `kore` | `[agent:round-closeout]`（主提交；后续一条 `[agent:round-closeout]` 补记本报告中的 kore sha，见 §3.1） | `docs: 本轮收口——G03/G07 关账、G10 收敛与索引/资源口径回写` | `docs/PARITY-GAP.md`、`docs/FEATURE-PARITY.md`、`docs/PLUGIN-MATURITY.md`、`docs/PLUGIN-CATALOG.md`、`.agents/HANDOFF.md`、`.agents/LOG/DECISIONS.md`、`.agents/verify/repo-prep.md`、`.agents/verify/round-closeout-docs.md` |

### 3.1 kore 提交 sha

- 本报告随 kore 主提交入库；该提交 sha 由随后的 `[agent:round-closeout]` 补记提交写入（不 amend、不改历史）：
  - kore 主提交：`a34e8a93c5ef0a6366e83441873b1a3644b34bce`
  - kore 补记提交：``git log -1 --format=%H -- .agents/verify/round-closeout-docs.md`（本条补记提交）`
- 提交前 `/home/pt/Work/GolandProjects/kore-pl/kore` 的 `git status --short` 对上述路径逐条核对，只含本卡改动；未 `git add .`、未 push、未 amend。

## 4. 未改项与原因

1. `docs/SECURITY.md`、`docs/ROADMAP.md`、`docs/DECISIONS/**`、`web/**`：并发轨道写域，任务卡明令不碰。
2. `docs/COMPATIBILITY.md`：lead 明确另派小卡（避免写域冲突）；本卡只在 PARITY-GAP G06 记录「先文档前置 `shadow-utils`」的处置建议，不改该文件。
3. `kore-plugins/`：索引三批已由 task-8 / task-11 / task-13 分别提交（当前 HEAD `b65ea71`），本卡写域不含索引仓。
4. 其它未跟踪 `.agents/verify/` 报告（`deploy-d2.md`、`release-*.md`、`e2e-*.md` 等）：属更早轮次或其它轨道，不在本卡写域；本卡只补提交 `repo-prep.md`，并新增 `round-closeout-docs.md`。
5. 测试 / 边界 / CI / 评分资产：本卡零改动（只读引用各卡验收报告与现场目录探测）。
6. 未 push、未打 tag、未改主实例运行态（G-29）；本轮未读写 `.kore-local*` / `bin/kored`。

## 5. 一句话结论

现场 24/24 版本与 depth 一致、boundary/fault 24/24、presets-check 0 不一致；G03/G07 已按证据关账，G10 记「部分闭环（剩 integrity）」，G06 记「部分取证（4/10 + Alpine 前置）」；三份对标文档与 HANDOFF / DECISIONS 已按同一口径回写，docs-check exit 0。
