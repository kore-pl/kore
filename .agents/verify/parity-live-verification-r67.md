> 任务: `task-384`（revision 2）｜角色: G-09 独立 verifier（**非** implementer `parity-backfill`）｜日期: 2026-11-29（Asia/Shanghai）
> 被验收对象: implementer commit `7d6e54b5dcba251a71a294ab4859c5640e83127e`（`[agent:parity-backfill] docs(parity): 回填 round54-63 竞品一手同口径实测证据`，2 files changed 162+/4-），改动 `docs/FEATURE-PARITY.md` + 新建 `.agents/verify/parity-live-evidence-r67.md`
> 性质: **全程只读复核**——`read` / `grep` / git 只读查询 / `make docs-check` / `make secret-check`；不联网、不碰 8787 / `.kore-local-*` / 宿主、不改任何源文件、不重启服务。
> 唯一写产物: 本文件（`kore/.agents/verify/parity-live-verification-r67.md`），精确 `git add` + `commit -s`，只 commit 不 push。

# 竞品一手证据回填口径一致性独立验收（round54–63 → r67）

## 总评：PASS

七项判据全部 PASS，未发现数字不自洽、口径混排、夸大断言、越界改动或门禁失败。**总评 PASS**。

| 维度 | 判定 | 一句话结论 |
| --- | --- | --- |
| ① 数字逐字一致 | PASS | 5 份原始报告所有一手数字逐字吻合，18 个 commit 锚点真实 |
| ② 双口径分列 / 声明级标注 | PASS | `/proc VmRSS` 与 `docker stats` 分列；官方声明数字标【声明级】不混排 |
| ③ 架构不可比单列 | PASS | 薄壳 vs 单体单列；RSS 比「各自主进程」；裁决37 保留 |
| ④ 诚实边界齐全 | PASS | 隔离/单机/非生产、不同天不横比、不超越、BT BLOCKED 修复与 fd79 快照如实记 |
| ⑤ 未改 §6 / VISION / G-11 | PASS | diff 仅 §0/§2/§12；无代码/配置/测试/其它文档改动 |
| ⑥ git 合规 | PASS | 精确两文件、DCO `-s`、正确前缀、未 push、他人 dirty 原样 |
| ⑦ docs-check + diff --check | PASS | `make docs-check` exit 0；`git diff --check`/`git show --check` exit 0 无输出 |

---

## 0. 被验收 commit 与仓库基线

```
$ git show --stat --format='%H%n%an <%ae>%n%s%n%b' 7d6e54b
7d6e54b5dcba251a71a294ab4859c5640e83127e
pengtang1024 <pengtang1024@qq.com>
[agent:parity-backfill] docs(parity): 回填 round54-63 竞品一手同口径实测证据
（正文含 DCO）
 .agents/verify/parity-live-evidence-r67.md | 118 +++++++++++++++++++++++++++++
 docs/FEATURE-PARITY.md                     |  48 +++++++++++-
 2 files changed, 162 insertions(+), 4 deletions(-)
Signed-off-by: pengtang1024 <pengtang1024@qq.com>
```
exit 0；`git log --grep '\[agent:parity-backfill\]'` 唯一命中 `7d6e54b`。

---

## ① 数字逐字一致（PASS）

逐项回读 5 份原始报告（`.agents/verify/` 下），回填文件的每个一手数字与原文逐字相符，无四舍五入、无脑补：

| 原始报告 | 关键数字（回填值） | 原报告行 | 一致 |
| --- | --- | --- | --- |
| `competitor-bt-live.md` | pull `61.339` s / 镜像 `2.56GB` / run→HTTP200 `3.941` s / 首屏 `bytes=30569` / TTFB `0.058982`/`0.057579`/`0.024618` s / 主进程 `81292 kB`(≈79.39MiB) / 容器 `149.65MiB`(149.1–150.7) / fd 7 / 线程 1 / `242.5MiB` 冲高回落 | :43,:58,:66,:85-87,:119,:121-126 | ✓ |
| `competitor-bt-live.md` kore 同口径 | 主壳 `1551 B`/`0.000780–0.001526s`/`14,460 KiB`/0 ticks/120s/fd 79/线程 14；主壳+插件 `0.000803–0.002264s`/`14,840+6,456 KiB`/1 tick/fd 82+76 | :98-104,:130-151 | ✓ |
| `competitor-1panel-live.md` | v1.10.34-lts / pull `11.5s` / 包 `SIZE=47176637 WALL=1.142s` / sha256 `c22b1daf…` / `CONTAINER_START_WALL=0.267s` / `INSTALL_SH_WALL=3.638s` / 首屏 `bytes=3449` TTFB `0.002718`/`0.001290`/`0.001638` s / 主进程第二批 `133592 KiB`(≈130.46MiB，第一批 134164) / 容器 `165.7`/`174.9MiB` / fd 13–14 / 线程 26 / `25 ticks/60s` | :28-35,:81,:87,:105-107,:126-143,:156 | ✓ |
| `competitor-site-db-r59.md` | `:lnmp` pull `104.615510152s`/ID `ba30ddc7`/4.22GB；BT 建站 `0.285871s`、建库 `0.112444s`；1Panel 建站 `0.254226s`、建库 `0.189857s`；OpenResty `1.21.4.3-3-3-focal`(id 65)、MySQL `8.0.46`(id 2082)、vfs | :50-54,:110,:130,:191-199,:220,:241 | ✓ |
| `competitor-bt-write.md` | `bt 5` `BT5_WALL=0.191811351` / 用户名 `btpanel`（`21232f29` 为历史哈希）/ `LOGIN_POST=0.07235s` / 计划任务 `SECONDS=0.141979` / 失败建站 `0.008402s` / 失败建库 `0.096938s` | :77-86,:101,:151,:120,:135 | ✓ |
| `competitor-1p-write.md` | cron `WALL=0.0051s`/`0.0081s`、group `0.0083s`；AES 32 hex 字符 UTF-8（AES-256）+ `EntranceCode`；错误序列 `406 ErrAuth`→`406 ErrCaptchaCode`→`500 安全入口信息错误`→`200`；站点/DB `500 record not found` | :29-33,:54-57,:89-105,:116-128 | ✓ |

**commit 锚点真实性**：回填文件引用的 18 个 commit 全部经 `git cat-file -t <sha>` 验证为 `commit`（exit 0）——
`e3f5337` `6d0e5e3` `65571d4` `36f3b80` `1e228d5` `fbb093f` `2a1ddde` `b55f9e8` `8bf2424` `2c3f54b` `4ed4160` `13d701c` `024abf2` `b077bcb` `2b56a6b` `7a19416` `3ad7cf5` `3fb0754`。
无任一数字「带证据文件但无 commit 锚点」的情况。

---

## ② RSS 双口径分列 / 官方声明级标注（PASS）

- 回填文件 §1 开头明确定义 `A`（面板主进程 `/proc/<pid>/status VmRSS`）与 `B`（宿主 `docker stats` 整容器）为两个口径，「**严禁跨口径相比或只报其一**」；§1.1/§1.2 表格「口径」列逐行标 A/B；§1.3 kore 对照表宿主列填「—（非容器口径）」。
- FEATURE-PARITY §12.1 表头分设「面板主进程 `/proc VmRSS`」与「宿主整容器 `docker stats`」两列，并附「两个口径严禁跨口径相比或只报其一」注记。
- 官方声明级数字（BT「2000 万装机」、1Panel「188→94MB」）在两文件均标【声明级】并注明「不与一手实测混排，亦不作超越证据」（evidence :113 / FEATURE-PARITY :208）。

---

## ③ 架构不可比单列（PASS）

- 回填文件 §3「架构不可比（单列，不拿主壳比整包）」独立成节；FEATURE-PARITY §12.3 同。
- RSS 对比对象明确为「各自主进程」：kore 主壳单进程 vs BT `BT-Panel` 主进程 / 1Panel `/usr/bin/1panel` 主进程；整容器 `docker stats` 另列仅供参照，明确「不是 kore 主壳 vs 竞品整包」。
- **裁决37 保留**：两文件均写「无内置 web server（裁决37），nginx/caddy 跟随站点插件、可选多实现」；FEATURE-PARITY 全文 `裁决37` 命中 2 次（§0 新增纪律 + §12.3），未被删除或改写。

---

## ④ 诚实边界齐全（PASS）

- **隔离/单机/非生产**：evidence §4.1「本机单机、单容器、非生产」+ 高位端口（18881/18888/18890/18891），未碰 8787 / `.kore-local-*` / 宿主端口与凭据，凭据 `[REDACTED]`（:112）。
- **不同天不横比**：evidence :70,:95,:114 及 FEATURE-PARITY §12.2 均写「业务动作不同、同硬件不同日，耗时不横向比」。
- **不作超越断言**：evidence §4.6、FEATURE-PARITY §12.4.5 均写「仅事实并列，不作全面超越竞品断言」，整体判断回指 §0 历史结论（功能全面超越=弱/不成立）。全文「全面超越」仅出现在否定语境，无肯定式超越断言。
- **BT BLOCKED 已定点修复**：evidence §0 表明确记 `fbb093f`（初判 BLOCKED：TTFB 汇总 `0.000492` 与样本 `0.000803` 不一致）→ `2a1ddde`（改数解 BLOCKED）。独立回读 `fbb093f` 验收报告确认 BLOCKED 原文与两个数字；`git show 2a1ddde` 确认单行修复（`0.000492`→`0.000803`）。
- **fd79 是修复前快照**：evidence :68-69、FEATURE-PARITY §12.1 ※注均写「fd=79/82 是 round54 修复前快照，已由 `024abf2` 修到 9，独立验收 `b077bcb` PASS」，未拿旧数字当现状。回读两 commit subject 与描述一致。

---

## ⑤ 未改 §6 / VISION / G-11（PASS）

```
$ git show 7d6e54b -- docs/FEATURE-PARITY.md | grep -E '^@@'
@@ -10,7 +10,7 @@      # §0 证据等级行
@@ -24,18 +24,18 @@    # §2 网站/MySQL/cron 三行锚点
@@ -170,4 +170,44 @@   # 文末新增 §12
```
三个 hunk 仅涉及 §0、§2、§12；未触 §6「不做」清单、VISION 五锚点、G-11 非目标保护。`git show --stat` 确认只含两文件，无代码/配置/测试/其它文档改动。

---

## ⑥ git 合规（PASS）

```
$ git show --stat 7d6e54b                      # 精确两文件（见 §0）        exit 0
$ git show -s --format='%H%n%s%n%b' 7d6e54b
  subject: [agent:parity-backfill] docs(parity): 回填 round54-63 竞品一手同口径实测证据
  body 尾: Signed-off-by: pengtang1024 <pengtang1024@qq.com>              exit 0
$ git status -sb
  ## main...origin/main [领先 1]        # 7d6e54b 未 push
$ for r in gitea gitee github origin; do git branch -r --contains 7d6e54b ... done
  NOT pushed to gitea / gitee / github / origin                          exit 0
```
- DCO：`-s` 签名存在（Signed-off-by 行完整）。
- 前缀：`[agent:parity-backfill]` 正确（`git log --grep` 唯一命中）。
- 他人 dirty 原样：`git status --short` 显示 `M scripts/usability-pending.txt` + 大量 untracked（含 `.agents/verify/release-r67.md`、`deploy-r67.md` 等），均未被本次 commit 夹带（commit stat 只两文件）。

---

## ⑦ 门禁独立复跑（PASS）

```
$ make docs-check
[RUN ] docs-check
[PASS] 必需文件齐全 / 元信息合规 / 1396 条相对链接全可达 / 占位词密度合规
[WARN] 行数越界 11 份（WARN，不阻断）——均为既有文档（CORE.md/DATA-MODEL.md/DESIGN-REDUCTION.md/DETAIL.*.md/SECURITY.md），非本次引入
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
make docs-check EXIT=0

$ make secret-check
secret-check: 0 FAIL / 37 处匹配（占位写法 / grep 正则模式均合规，1 WARN）
make secret-check EXIT=0

$ git diff --check          # 无输出
git diff --check exit=0
$ git show --check --format='' 7d6e54b   # 无输出
git show --check exit=0
```
WARN 说明：docs-check 的 11 份行数越界均为既有文档，本次未改动；secret-check 的 1 WARN 是 `backup-download-verification.md` 的 grep 正则模式片段（非凭据、非本次引入），如实标注、不阻断。

---

## 验收边界声明

本轮全程只读复核，未联网、未 pull/install/运行任何容器、未碰 8787 / `.kore-local-*` / 宿主、未改任何源文件、未重启服务。唯一写入为本验收报告。所有数字与 commit 锚点均由 `read`/`grep`/git 只读查询与独立门禁复跑得出，未复用 implementer 的自述结论。
