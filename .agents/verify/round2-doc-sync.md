> 状态: done · 归属: scribe（round2-docs） · 更新: 2026-11-30 · 里程碑: R2

# round2-doc-sync · G06/G08 文档口径同步（10/10 矩阵 + 24 插件仓 + 门禁扩面）

- 任务卡：task-26（执行 agent：`round2-docs`，role=scribe）
- 时间：2026-11-30 18:38–18:5x +08:00
- 仓库：`kore`（branch `main`），工作区 `/home/pt/Work/GolandProjects/kore-pl/kore`
- 实现提交：`6776436edc1be2aa886487a33c43a5db65ef4b98`（`[agent:round2-docs] docs(round2): G06/G08 文档口径同步（10/10 矩阵 + 24 插件仓 + 门禁扩面）`）
- 依据：`AGENTS.md` §0（G-06 文档同步 / G-23 判断留痕）、[round2-gates-verification.md](./round2-gates-verification.md) 的 R2-P2-1 / R2-P2-2 / G08-P2-1、[compat-matrix-smoke.md](./compat-matrix-smoke.md)（R1）、[compat-matrix-smoke-r2.md](./compat-matrix-smoke-r2.md)（R2）
- 口径：**只按证据改口径**；历史文档（MILESTONE-* / PLAN / ADR）默认不改，改为门禁显式排除并注明；唯一例外是 lead 明确授权的 ADR-0062 单括注事实订正（§6）与安全验收报告的 3 处链接前缀（§7）。

## 0. 结论先行

| 维度 | 结果 |
| --- | --- |
| 任务卡 6 条文档同步 | **6/6 完成**（COMPATIBILITY / PARITY-GAP / AGENTS / DETAIL 七语种 + RESOURCE-MODEL / settings.js / 门禁扩面） |
| lead 追加项 | **3/3 完成**（ADR-0062 §3.2 单括注订正；安全验收报告 3 处链接前缀修正，未改结论；PARITY-GAP G08 行回写 + §2 计数重算，见 §11） |
| 四道验收门禁 | **4/4 exit 0**（copy 23 pass / self-test 15/15 / canonical 15 pass / docs-check 5 pass·1 warn·0 fail） |
| 未改项 | MILESTONE-M0 / PLAN / 其余 ADR / `.agents` 台账旧口径（§8 逐条给原因） |
| 写域 | 15 个文件，全部在任务卡 + lead 临时授权范围内；未 push / 未 amend / 未 `git add .` |

## 1. COMPATIBILITY §4 / §4.1 → 10/10 + 逐行绑定产物 sha

**Before**（`docs/COMPATIBILITY.md` 旧文）：§4 矩阵 9 行「验证状态」全为 `M1 待验`（Alpine 为 `M1 待验（容器冒烟与 shadow 前置见 §4.1）`）；§4.1 写「已取证 **4/10**」「**未测 6 行**」「**arm64 未测**」，证据只链 R1（`3441c8c`）。

**After**：

| 位置 | 改动 |
| --- | --- |
| `docs/COMPATIBILITY.md:73-87`（§4 矩阵 9 行） | 9 行状态改为 `已验证（容器冒烟，非真机）`；Alma 8.x / Rocky 9.x 标注「`almalinux:8` / `rockylinux:9` 代表」；Alpine 标注「需 `shadow` 前置」 |
| `docs/COMPATIBILITY.md:90`（状态口径） | 增补：`已验证（容器冒烟，非真机）` 是「已验证」的**范围限定**，不是第四种状态；只覆盖容器冒烟，真机 / systemd / cgroup / SELinux 不外推 |
| `docs/COMPATIBILITY.md:93-110`（§4.1 重写） | 10/10 行、逐行绑定 sha 表、完整 sha + 大小 + mtime、arm64 QEMU 非真机、容器 ≠ 真机边界、Alpine 前置保留、architect 裁决边界、**R1 + R2 + 独立验收三份证据链** |

逐行绑定（10 行跨两个二进制，不是同一产物）：

| 矩阵行 | 轮次 | 镜像 | sha256（前 8 位） | 大小 |
| --- | --- | --- | --- | --- |
| Ubuntu 20.04 LTS | R2 | `ubuntu:20.04` | `7c63b70a…` | 13,525,154 B |
| Ubuntu 22.04 LTS | R2 | `ubuntu:22.04` | `7c63b70a…` | 13,525,154 B |
| Ubuntu 24.04 LTS | R1 | `ubuntu:24.04` | `751207ad…` | 13,521,058 B |
| Debian 11 | R2 | `debian:11` | `7c63b70a…` | 13,525,154 B |
| Debian 12 | R1 | `debian:12` | `751207ad…` | 13,521,058 B |
| RHEL / Rocky / Alma 8.x | R2 | `almalinux:8` | `7c63b70a…` | 13,525,154 B |
| RHEL / Rocky / Alma 9.x | R1 | `rockylinux:9` | `751207ad…` | 13,521,058 B |
| Fedora 38+ | R2 | `fedora:41` | `7c63b70a…` | 13,525,154 B |
| openSUSE Leap 15.5+ | R2 | `opensuse/leap:15.6` | `7c63b70a…` | 13,525,154 B |
| Alpine 3.19+ | R1 | `alpine:3.19` | `751207ad…` | 13,521,058 B（`shadow` 前置后 PASS） |
| arm64（QEMU 仿真，非真机） | R2 | `debian:12` `linux/arm64` | `ebdc8f4c…` | 12,714,146 B |

完整 sha256：R1 `751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8`；R2 amd64 `7c63b70aa1a9481622082b429f18e1d67d70f53c7aece9ff5f4aa11c8b416cb1`；R2 arm64 `ebdc8f4cc71abbf5043bf6a61b17aa7484e6c18e0926787def68f9e6358478f0`。arm64 在 `debian:12` `linux/arm64` 下 `version` exit 0、`serve + healthz` 200（1410 ms / 6 次探测），`ARCH=aarch64` 来自 qemu-aarch64 用户态翻译，**非真机**、1410 ms 不代表真机性能；宿主 binfmt 已还原（负对照 `exec format error` / exit 255）。

证据链：R1 [compat-matrix-smoke.md](./compat-matrix-smoke.md)（`3441c8c`，4 行）+ R2 [compat-matrix-smoke-r2.md](./compat-matrix-smoke-r2.md)（`aa4722f`，6 行 + arm64）+ 独立验收 [round2-gates-verification.md](./round2-gates-verification.md)（`a4bd8c2`：两产物 sha256 / 9 枚 digest / arm64 child manifest / binfmt 还原逐项复核）。

## 2. PARITY-GAP G06 → 10/10 + arm64 仿真 PASS（非真机）

**Before**（`docs/PARITY-GAP.md:81`）：「部分取证（2026-11-30）：**4/10** 发行版容器冒烟……**未测 6 行**……**arm64 未测**……证据 `compat-matrix-smoke.md`（`3441c8c`）」；「是否计划推进 = 补剩余 6 行 + arm64 + 真机」。

**After**（同一行替换）：

- 「容器冒烟已取证 **10/10 行** + **arm64 仿真 PASS（非真机）**」；R1 4 行绑 `751207ad…` / 13,521,058 B，R2 6 行绑 `7c63b70a…` / 13,525,154 B，**明写「10 行跨两个二进制 sha，不是同一产物」**。
- arm64：`ebdc8f4c…` / 12,714,146 B，`debian:12` `linux/arm64` 下 `version` exit 0、healthz 200（1410 ms），QEMU 用户态仿真。
- **保留边界**：真机 / arm64 真机 / systemd / 开机自启 / cgroup 硬限额 / SELinux · AppArmor / CI 均未验证（10 个容器共享宿主内核、无 systemd；手动冒烟未接 CI）。
- 证据链改为 R1 + R2 + 独立验收三份；推进项改为「补真机 / arm64 真机 / systemd 取证」。

## 3. AGENTS.md:4 → 24 个插件仓库（正确构成）

| 项 | 内容 |
| --- | --- |
| Before | `能力由 **18–22 个插件仓库**提供，内核只做调度与商店 / 预设机制。` |
| After | `能力由 **24 个插件仓库**提供（**20 个产品插件** + `echo` 验证件 + `terminal` / `process` / `discover` 3 个通用能力插件），内核只做调度与商店 / 预设机制。` |

构成口径与 [README.md](../../README.md):62、`docs/PLUGIN-CATALOG.md` §6.1（17 生产级 / 3 基础级 = 20 产品插件）一致；24 − 20 = `echo` / `terminal` / `process` / `discover` 4 个通用件（与独立验收 `round2-gates-verification.md` §1.5 的 24 仓核对一致）。

## 4. DETAIL 七语种 + RESOURCE-MODEL:92 → 24（最小改动）

| 文件 | Before | After |
| --- | --- | --- |
| `docs/DETAIL.md:5` | `18–22 个独立插件仓提供` | `24 个独立插件仓提供` |
| `docs/DETAIL.de.md:5` | `18–22 eigenständige Plugin-Repositories` | `24 eigenständige Plugin-Repositories` |
| `docs/DETAIL.en.md:5` | `18–22 independent plugin repositories` | `24 independent plugin repositories` |
| `docs/DETAIL.es.md:5` | `18–22 repositorios de plugins independientes` | `24 repositorios de plugins independientes` |
| `docs/DETAIL.fr.md:5` | `18 à 22 dépôts de plugins indépendants` | `24 dépôts de plugins indépendants` |
| `docs/DETAIL.pt.md:5` | `18–22 repositórios de plugins independentes` | `24 repositórios de plugins independentes` |
| `docs/DETAIL.ru.md:5` | `18–22 независимых репозитория плагинов` | `24 независимых репозитория плагинов` |
| `docs/RESOURCE-MODEL.md:92` | `` `lazy` 是默认：18–22 个插件里大多数不应常驻 `` | `` `lazy` 是默认：24 个插件里大多数不应常驻 `` |

只改数字与头部 `更新:` 日期（DETAIL 七份 2026-11-25 → 2026-11-30；RESOURCE-MODEL 2026-11-23 → 2026-11-30），其余正文未动。

## 5. web/settings.js ABOUT.plugins → 正确构成

| 项 | 内容 |
| --- | --- |
| Before（`:43`） | `plugins: '24 个插件仓库（23 产品 + echo 验证件，按需安装）',` |
| After（`:43`） | `plugins: '24 个插件仓库（20 产品 + echo 验证件 + terminal/process/discover 3 个通用能力插件，按需安装）',` |

只改前端文案字符串；`web/dist/settings.js` 是 gitignored 构建产物（`.gitignore:13`），未 track、未手改，重建即从源生效。另：`docs/DETAIL.*` 与本行同处门禁新扫描目标，改后由 `copy-consistency-check.sh` 守护。

## 6. ADR-0062 §3.2 `limit_req` 括注（lead 授权的唯一 ADR 改动）

| 项 | 内容 |
| --- | --- |
| Before（`:58`） | `` `<名>` 必须**已在本片段定义**（自包含：先定义后引用） `` |
| After（`:58`） | `` `<名>` 必须**已在本片段定义**（只校验片段内存在同名 zone，不要求定义在前（§8.2 R-DIR-03 / §9.4；nginx 允许前向引用）） `` |

只改这一处括注，§1–§9 其余原文与文末 append-only 注记一字未动。依据：同文 §8.2 R-DIR-03 明写「存在性校验；**先后顺序不是 nginx 要求**」、§9.4 明写「要判存在性而非顺序：同文件 / 跨文件后定义都 exit 0」，且实现按该口径放行（lead 转述安全验收结论）。

## 7. 门禁扩面（scripts/copy-consistency-check.sh）

**Before**：扫描目标 = README / `web/store.js` / `web/plugins-view.js` / `../kore-plugins/market/index.html` / `scripts/install*.sh`（8 份）；仓库计数只认中文「N 个插件仓库」；`--self-test` 10 例。

**After**：

| 维度 | 改动 |
| --- | --- |
| 扫描目标 | 新增 `AGENTS.md`、`docs/RESOURCE-MODEL.md`、`web/settings.js`、`docs/DETAIL*.md`（7 份）→ 实扫 **18 份**（含原 8 份） |
| 仓库名词 | 新增 7 形态：中文「个插件仓库 / 个插件仓 / 个独立插件仓 / 个插件里」+ DETAIL 六语种（de/en/es/fr/pt/ru）；区间支持 `18–22` 与 `18 à 22`，端点必须都等于真源 |
| 产品计数 | 兼容「N 产品」与「N 个产品插件」两种写法（`settings.js:43` 属前者） |
| 显式排除 | `EXCLUDED_RE` + 注释 + 运行期 `[INFO]`：`docs/MILESTONE-*.md`（时点验收快照）/ `docs/PLAN.md`（历史规划）/ `docs/DECISIONS/*.md`（ADR 只追加不重写），不参与判定；若未来误加进 targets 直接剥离并 `[SKIP]` |
| 自测 | 10 → **15 例**：新增 `drift-agents-repos` / `drift-detail-lang` / `drift-resource-model` / `drift-settings-product`（均 exit 1）+ `excluded-history`（MILESTONE/PLAN/ADR 注入旧口径仍 exit 0） |

自测 15/15 明细：clean=0；drift-prod / drift-basic / drift-repo-range / drift-domains-legacy / drift-product / drift-presets / drift-store / drift-agents-repos / drift-detail-lang / drift-resource-model / drift-settings-product = 1；excluded-history=0；parse-fail=1；missing-target=0（SKIP 不阻断）。

## 8. 门禁退出码（本卡实测）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/copy-consistency-check.sh` | **0** | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail`；18 份目标全扫描（含 7 份 DETAIL） |
| 2 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 15/15 用例 OK（明细见 §7） |
| 3 | `bash scripts/canonical-check.sh` | **0** | `canonical-check: 15 pass, 0 warn, 0 fail`；规则 6 `[OK]`（子脚本 exit 0） |
| 4 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；1 WARN = 存量 11 份文档行数越界（CORE / DATA-MODEL / DESIGN-REDUCTION / SECURITY / DETAIL 七份，均非本卡引入，DETAIL 改动前后同为 58 行） |
| 5 | `bash scripts/secret-check.sh`（附加，G-30） | **0** | `secret-check: 0 FAIL / 48 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` |

`git diff --check` 无输出（exit 0）。**本报告落盘后四道门禁已复跑**，退出码与上表一致（docs-check 链接检查覆盖本报告，`5 pass, 1 warn, 0 fail` / exit 0）。

**docs-check 曾被他人提交打红的处置**：`f0f278e`（`[agent:verifier-r2-security]`）的 `.agents/verify/round2-security-verification.md` 把 ADR 链接写成 `../DECISIONS/0062-…` / `../DECISIONS/0067-…`，从 `.agents/verify/` 解析到不存在的 `.agents/DECISIONS/`，docs-check exit 1。经 lead 授权后只改链接前缀为 `../../docs/DECISIONS/…`（2 行 / 3 条链接），**报告结论、正文、证据一字未改**；提交信息已注明「未改结论」。

## 9. 写域、提交与边界

| 项 | 值 |
| --- | --- |
| 实现提交 | `6776436edc1be2aa886487a33c43a5db65ef4b98`（首行 `[agent:round2-docs] docs(round2): …`；15 files, +195/−52） |
| 变更文件 | `AGENTS.md` / `docs/COMPATIBILITY.md` / `docs/PARITY-GAP.md` / `docs/RESOURCE-MODEL.md` / `docs/DETAIL*.md`（7）/ `docs/DECISIONS/0062-nginx-waf-conf-d-category.md` / `web/settings.js` / `scripts/copy-consistency-check.sh` / `.agents/verify/round2-security-verification.md`（lead 临时授权） |
| 本报告提交 | 紧随实现提交的 `docs(verify)` 提交（`git log -1 -- .agents/verify/round2-doc-sync.md`） |
| 未 push / 未 amend / 未 `git add .` | 是；精确路径提交（`git commit -m … -- <15 路径>`） |
| 索引仓 / 代码 | `../kore-plugins` 零改动；未改 Go 代码（`web/settings.js` 仅文案字符串） |
| G-29 运行态 | 未碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`；未重启、未访问 8787 |
| CI / systemd / cgroup / SELinux 环境 | **零改动**；文档中「未验证」的表述保持（本轮只写文档，未接 CI、未改宿主能力） |

## 10. 未改项与原因（诚实边界）

| 未改项 | 原因 |
| --- | --- |
| `docs/MILESTONE-M0.md:19`「总数 18–22」 | 任务卡硬约束「不改 MILESTONE-M0」；该文件是时点快照，门禁 `EXCLUDED_RE` 显式排除并在脚本注释与运行期 `[INFO]` 注明 |
| `docs/PLAN.md`、`docs/DECISIONS/*.md`（除 0062 授权单括注） | 历史规划 / ADR「只追加不重写」，同属显式排除；0062 例外是 lead 明确授权的事实订正（§6） |
| `.agents/BOARD.md:98/191`、`.agents/JOURNAL.md:734`、`.agents/proposals/0001:56`、`docs/DECISIONS/0013:8` 等旧「18–22」表述 | 不在本卡扫描目标与写域（`.agents` 台账 / ADR 历史）；本卡只处理任务卡点名的活文档与门禁扩面，未做全仓 sweep，避免越界改他人台账 |
| （已处理）`docs/PARITY-GAP.md` G08 行旧口径 | lead 追加指示后已回写为「已取证（2026-11-30）…」并重算 §2 分类计数，见 §11；其它差距行零改动 |
| `web/dist/settings.js` | gitignored 构建产物（`.gitignore:13`），不 track；源改后重建即生效 |

## 11. lead 追加收尾：PARITY-GAP G08 行回写（2026-11-30）

**Before**（`docs/PARITY-GAP.md:83`）：`三处文案一致未取证`；现状与证据列写「`scripts/` 无对应检查，`.agents/verify/` 无验收报告」；推进列「是（低成本：加一条 grep / 脚本检查）」。§2 头部计数：「待推进 2（G08 / G09）……已闭环 3（G03 / G04 / G07）」。

**After**：

- G08 现状与证据列改为「**已取证（2026-11-30）**：`scripts/copy-consistency-check.sh` 接入 `canonical-check` 规则 6（`make check` 第 5 段），**18 份目标 + 15 例自测**；漂移注入 3 类均 exit 1；独立验收 `a4bd8c2` PASS」；证据链链接 [g08-copy-check.md](./g08-copy-check.md)（实现 `ec1dbac` / 报告 `caf6a9c`）+ [round2-gates-verification.md](./round2-gates-verification.md)（`a4bd8c2`）；推进列改「已闭环（2026-11-30）」。
- §2 头部计数重算：待推进 **1**（G09）、部分闭环/部分取证 **2**（G06 / G10）、外部资源/授权受阻 **2**（G05 / G14）、不排期/不做 **3**（G02 / G12 / G13）、不可比项 **1**（G01）、文档回写 **1**（G15）、**已闭环 4（G03 / G04 / G07 / G08）**；总数仍 **14** 条。
- **只改 G08 行与 §2 头部计数**，其它差距行零改动（`git diff` 仅 2 处）。

**门禁复跑（本追加改动后）**：`copy-consistency-check` exit **0**（23 pass）、`--self-test` exit **0**（15/15）、`canonical-check` exit **0**（15 pass）、`docs-check` exit **0**（5 pass / 1 warn / 0 fail）。

**追加提交**：`[agent:round2-docs] docs(round2): G08 收尾（门禁已取证 + §2 计数重算）`（sha 见 `git log -1 -- docs/PARITY-GAP.md`）。
