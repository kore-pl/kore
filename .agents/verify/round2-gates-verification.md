# round2-gates-verification · G-09 独立验收（G08 文案门禁 + G06 R2 矩阵）

- 任务卡：task-25（独立 verifier：`verifier-r2-gates`，与两个实现者均不同人 → G-09 角色不可兼任成立）
- 时间：2026-11-30 18:29–18:5x +08:00
- 仓库：`kore`（branch `main`），工作区 `/home/pt/Work/GolandProjects/kore-pl/kore`
- 被验提交：
  - G08 门禁 `ec1dbac`（feat：`copy-consistency-check.sh` + canonical 规则 6）／报告 `caf6a9c`
  - G06 R2 报告 `aa4722f`（`.agents/verify/compat-matrix-smoke-r2.md`）
- 被测产物：`bin/kored-linux-amd64` / `bin/kored-linux-arm64`（mtime `2026-11-30 17:47:55`）
- 口径：**只认命令 + 退出码 + 关键输出**；独立反证自建夹具，不复用实现者自测结论；不修任何被验文件
- 参照：`AGENTS.md`（读前必知段 = 事实上的 §0；本文件无 `## 0.` 标题，开篇第 1–20 行为「职责/读前必知/交付只认证据」，本报告按该段执行）、`.agents/QUALITY-GATES.md`

## 0. 结论先行

**总评：PASS（可收）**——G08 四项门禁全绿且反证真做（注入漂移必红、删真源必红、干净副本必绿）；G06 R2 的 digest / 二进制指纹 / arm64 非真机标注 / 宿主 binfmt 还原全部与实测一致，抽查复跑通过。

| 维度 | 结果 |
| --- | --- |
| A. G08 门禁（4 条命令） | 4/4 exit **0** |
| A. 独立反证（3 类漂移） | 3/3 exit **1**（非 0）；干净副本 exit **0** |
| A. 真源 fail-closed（3 类删除） | 3/3 exit **1**，且 `0 pass`（无兜底扫描） |
| B. R2 证据核对 | digest 9/9 sha256 形；二进制 sha256 **2/2 一致**；arm64 标注「非真机」4 处；binfmt **已还原** |
| B. 抽查复跑 | `debian:12` → `kored version` exit **0** |
| B. R1↔R2 口径 | 10 行覆盖**无重复无遗漏**；alpine 根因表述**一致** |
| P0 / P1 / P2 | **0 / 0 / 3**（3 条均为文档同步与门禁范围类，不推翻验收结论） |

## 1. A · G08 文案门禁（命令 + 退出码）

### 1.1 四条命令实测

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| A1 | `bash scripts/copy-consistency-check.sh` | **0** | `13 pass, 0 warn, 0 skip, 0 fail`；真源 `17/3/20`、`22 项能力域`、`8 类预设`、`24 个 kore-plugin-* 目录`；扫描 8 份目标（README 253 行 / store.js 1314 / plugins-view.js 1299 / market 109 / 4 份 install 脚本） |
| A2 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 10/10 用例 OK：`clean=0`；`drift-prod/basic/repo-range/domains-legacy/product/presets/store` 均 `exit=1`；`parse-fail=1`；`missing-target=0 + [SKIP]` |
| A3 | `bash scripts/canonical-check.sh` | **0** | `canonical-check: 15 pass, 0 warn, 0 fail`；规则 6 `[OK] ... （copy-consistency-check exit 0）` |
| A4 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`（1 WARN = 存量 11 份文档超长，非本卡引入；`grep -c "行数越界: docs/" = 11` 与报告一致） |

### 1.2 规则 6「输出 + 计数聚合」核对（正反双向，非只读脚本）

**静态读码**：`scripts/canonical-check.sh` 规则 6 用 `COPY_OUT=$(bash ...) 2>&1 || COPY_RC=$?`，子脚本输出经 `sed 's/^/       /'` 缩进后原样打印，canonical 自身只 `ok`/`bad` **一条**结论；子脚本的 pass/warn/fail 明细只作为文本，不进 `PASS/WARN/FAIL` 计数器。

**运行时反证**（`/tmp` 隔离副本，`git` 干净副本 + 注入漂移各跑一次）：

| 场景 | canonical 退出码 | 顶层 `[OK]` 行数 | 顶层 `[FAIL]` 行数 | 缩进子脚本 `[OK]` 行数 | 脚本自报 |
| --- | --- | --- | --- | --- | --- |
| 干净副本 | **0** | 15 | 0 | 13 | `15 pass, 0 warn, 0 fail` |
| README 注入「12 项生产级 / 18–22 个插件仓库」 | **1** | 14 | 1 | 13 | `14 pass, 0 warn, 1 fail` |

判读：`15 = 14 + 1`、子脚本的 13 条 `[OK]` 未被计入 canonical（否则会是 28）；子脚本失败只折算 **1** 条 canonical FAIL（否则 fail 会是 3）且 `exit=1`。**聚合口径正确，未把子脚本计数冲进汇总。** 另核对：该门禁已接入 `make check` **第 5/21 段**（`Makefile:543-544`，`if ! bash scripts/canonical-check.sh; then fail=1`）→ 是阻断级，不是仅供展示。

### 1.3 真源解析 fail-closed（静态 + 动态）

静态（`scripts/copy-consistency-check.sh`）：

- `EXPECT = {22,17,3,20,8,24}` 全仓仅出现在 **第 332–333 行**的交叉断言里（`grep -n EXPECT` 5 处：注释 2 + 定义 1 + 使用 2），**从不写入 `truth[]`**；`truth` 只由 `parse_catalog / parse_parity / parse_presets / parse_repos` 产出。
- 4 个 parser 任一抛 `TruthError` → 收集进 `parse_errors` → 逐条 `bad("真源解析失败：…（fail-closed，不使用硬编码兜底）")` → **在扫描目标之前 `return 1`**。因此不存在「解析失败但继续用常量扫」的路径，也不存在 KeyError 掩盖。
- `parse_presets` / `parse_repos` 的路径是 `dirname(ROOT)` 下的兄弟仓，缺失同样抛 `TruthError`（不是「0 个也算过」）。

动态（自建 `/tmp` 夹具，逐项删除真源；每例独立副本）：

| 用例 | 操作 | 退出码 | 输出摘要 |
| --- | --- | --- | --- |
| A3-a | 删 `docs/FEATURE-PARITY.md` | **1** | `[FAIL] 真源解析失败：docs/FEATURE-PARITY.md 不存在（…）（fail-closed，不使用硬编码兜底）`；`0 pass, 0 warn, 0 skip, 1 fail` |
| A3-b | 删 `docs/PLUGIN-CATALOG.md` | **1** | 同上形态，点名 `docs/PLUGIN-CATALOG.md`；`0 pass … 1 fail` |
| A3-c | 清空兄弟仓目录（无 `kore-plugin-*`） | **1** | `[FAIL] 真源解析失败：../kore-plugin-* 仓目录不存在或为空（…）`；`0 pass … 1 fail` |

`0 pass` 是三例的共同特征——证明失败即返回，**没有退化成「用硬编码 17/3/24 继续扫」**。

### 1.4 独立反证：注入漂移必须非 0（自建夹具，不复用 `--self-test`）

夹具构造（每例 `cp -a` 独立副本，跑完连根删除；不触碰工作区、不影响真源）：

```text
BASE=/tmp/g08v-XXXXXX
BASE/clean/kore/{docs/PLUGIN-CATALOG.md,docs/FEATURE-PARITY.md,README.md,
                 web/store.js,web/plugins-view.js,scripts/install*.sh}
BASE/clean/kore-plugins/presets/*.json            # 真源：8 份
BASE/clean/kore-plugins/market/index.html         # 目标：商店首屏
BASE/clean/kore-plugin-*（24 个目录，取自真实兄弟仓目录名）
# 运行：bash <real>/scripts/copy-consistency-check.sh --root <副本>/kore
# 说明：--root 只换仓库根；presets / 插件仓按 dirname(root) 解析，故必须同构铺兄弟仓
```

| 用例 | 注入内容（追加到副本 README.md 第 255 行） | 退出码 | 命中原文 |
| --- | --- | --- | --- |
| clean | 无 | **0** | `13 pass, 0 warn, 0 skip, 0 fail` |
| drift-1 | `12 项生产级` | **1** | `[FAIL] README.md:255 「12 项生产级」= 12 != 真源 17（生产级）` |
| drift-2 | `8 项基础级` | **1** | `[FAIL] README.md:255 「8 项基础级」= 8 != 真源 3（基础级）` |
| drift-3 | `18–22 个插件仓库` | **1** | `[FAIL] README.md:255 「18–22 个插件仓库」区间端点必须都等于真源 24（插件仓库）` |

结论：三类旧口径（生产级数 / 基础级数 / 仓数区间）**逐类独立命中且带 file:line**，不是「任一红就整体红」的粗判；干净副本 exit 0 证明夹具本身没制造假阳性。反证为**真做**（自建夹具 + 三类分别注入），与实现者 `--self-test` 是两条独立路径。

### 1.5 README 的 24 仓表述 vs 真源构成

`README.md:62`：`功能由 **24 个插件仓库**提供（20 个产品插件：17 项生产级 + 3 项基础级；另有 echo 验证件与 terminal / process / discover 3 个通用能力插件）`

独立核对（Python 解析 CATALOG §6.1 名单 + 枚举兄弟仓目录）：

| 核对项 | 结果 |
| --- | --- |
| CATALOG §6.1 名单 | 生产级 **17** / 基础级 **3** / 产品插件 **20**，无重叠 |
| 兄弟仓目录 | **24** 个 `kore-plugin-*`，且 **24/24 都有 `.git`**（不是空目录凑数） |
| 产品插件 id 是否有仓 | **无缺失**（20 个 id 全部能对上仓名） |
| 24 − 20 = 4 是哪四个 | `discover` / `echo` / `process` / `terminal` —— 与 README 点名的 4 个通用件**逐字一致** |
| `20 + 4 == 24` | **True** |

即 README 的「24 仓」不是把 20 个产品插件拍成 24，而是「20 产品 + 4 通用」，与真源构成自洽。

## 2. B · G06 R2 证据核对

### 2.1 六发行版 digest 形态（含 arm64 两枚）

`grep -oE 'sha256:[0-9a-f]+' … | sort -u` 得 **9 枚唯一 digest，9/9 为 `sha256:` + 64 位小写 hex**（长度 64，无 `md5:`/`sha1:` 残留）：

| digest（节选） | 归属 |
| --- | --- |
| `b000e69a…e18cdb` / `8feb4d8c…388214` | ubuntu:22.04 / ubuntu:20.04 |
| `6f519a81…7fabe9` / `768bedc3…590342` | debian:11 / almalinux:8 |
| `f1a3fab4…957f3d` / `79be7751…b58f421` | fedora:41 / opensuse/leap:15.6 |
| `1d04200c…953e75` | debian:12 **index** digest |
| `4184f9eb…9d31dc` | debian:12 **linux/arm64 child manifest** |
| `400a4873…1166f0` | `tonistiigi/binfmt`（工具镜像，报告已注明） |

**独立复核（比「形态对」更强）**：

1. `docker images --format '{{.Repository}}:{{.Tag}} {{.Digest}}'` —— 本地 6 个发行版镜像的 RepoDigest 与报告 §0/§2.1 的 **6/6 逐字相等**（说明六个 pull 确实拉到了报告写的那些镜像，不是事后编 digest）。
2. `docker buildx imagetools inspect debian:12` —— index `sha256:1d04200c…`；platform `linux/arm64/v8` 的 child manifest **`sha256:4184f9eb21de4caff3f5437c44cabdd00732da98610ea65135159cba2d9d31dc`**，与报告 §0/§5.3 arm64 行**逐字相等**（exit 0）。

### 2.2 二进制 sha256 与实测对比

| 二进制 | 报告 §1.1 声明 | 本轮实测（`sha256sum` + `stat -c '%s %y'`） | 判定 |
| --- | --- | --- | --- |
| `bin/kored-linux-amd64` | `7c63b70aa1a9481622082b429f18e1d67d70f53c7aece9ff5f4aa11c8b416cb1` / `13525154` / `17:47:55.682909992` | 同左（逐字一致） | **一致** |
| `bin/kored-linux-arm64` | `ebdc8f4cc71abbf5043bf6a61b17aa7484e6c18e0926787def68f9e6358478f0` / `12714146` / `17:47:55.732812707` | 同左（逐字一致） | **一致** |

`file bin/kored-linux-arm64` → `ELF 64-bit LSB executable, ARM aarch64, … statically linked, … stripped`，与报告 §1.2 的架构 / 静态链接 / stripped 表述一致。

### 2.3 arm64 是否明确标注「QEMU 非真机」

**是，4 处显式标注**：§0 表格判定列 `PASS（非真机）` + 备注「qemu-aarch64 用户态仿真」；§5 标题「arm64（QEMU 用户态仿真，非真机）」；§5.3 粗体「**标注：非真机。**」并解释 `ARCH=aarch64` 来自 qemu 模拟、1410 ms 不代表真机；§7.4 诚实边界重申。无「真机 arm64 已验证」类越界表述。

### 2.4 宿主 binfmt 是否已还原

| 检查 | 结果 |
| --- | --- |
| `ls /proc/sys/fs/binfmt_misc/qemu-aarch64` | `No such file or directory`（**不存在 = 已还原**） |
| 负对照 `docker run --rm --platform linux/arm64 debian:12 uname -m` | `exec /usr/bin/uname: exec format error`，退出码 **255** |

负对照是关键：当前跑不了 arm64 容器，恰好证明报告里那次 arm64 结果是**靠临时装 qemu 仿真跑出来的**，且宿主已回到测试前状态（否则该命令会返回 `aarch64`）。

### 2.5 抽查一发行版复跑 `kored version`（不重跑全部）

```bash
docker run --rm -v "$PWD/bin/kored-linux-amd64:/kored:ro" debian:12 /kored version
```

| 项 | 实测 |
| --- | --- |
| 退出码 | **0**（`DOCKER_RUN_EXIT=0`） |
| 输出 | `kored 0.1.13` / `协议 kore.plugin.v1` |
| 与报告 §0 debian:12 行对照 | 报告：`exit 0，kored 0.1.13` → **一致** |

附带抽查（报告 §4 的前置探测结论）：`docker run --rm almalinux:8 sh -c 'command -v groupadd; command -v useradd; command -v curl'` → `/usr/sbin/groupadd` / `/usr/sbin/useradd` / `/usr/bin/curl`，exit 0，与 §4 表一致（「六镜像自带 groupadd，故未触发 R1 alpine 的 exit 6」成立，本轮抽 1/6）。

### 2.6 清理与残留

`docker ps -a --format '{{.Image}}' | grep -Ei 'ubuntu|debian|almalinux|fedora|opensuse|binfmt'` → **NONE**（无 `--rm` 漏网容器）；兄弟目录 `/home/pt/Work/GolandProjects/kore-pl/bin` → **不存在**（报告 §6 所述误建目录已清理）；`git show --numstat aa4722f` → 仅 `.agents/verify/compat-matrix-smoke-r2.md`（437 行新增），无源码 / 运行态改动。

### 2.7 对照 R1：10 发行版覆盖口径与 alpine 根因

`COMPATIBILITY.md §4` 矩阵按「发行版 × 主版本」拆出 10 行，与 R1（4 行）+ R2（6 行）逐行对账：

| # | 矩阵行 | 取证轮次 | 实测镜像 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | Ubuntu 20.04 LTS | R2 | ubuntu:20.04 | PASS |
| 2 | Ubuntu 22.04 LTS | R2 | ubuntu:22.04 | PASS |
| 3 | Ubuntu 24.04 LTS | R1 | ubuntu:24.04 | PASS |
| 4 | Debian 11 | R2 | debian:11 | PASS |
| 5 | Debian 12 | R1 | debian:12 | PASS（本轮抽查复跑一致） |
| 6 | RHEL / Rocky / Alma 8.x | R2 | almalinux:8 | PASS |
| 7 | RHEL / Rocky / Alma 9.x | R1 | rockylinux:9 | PASS |
| 8 | Fedora 38+ | R2 | fedora:41 | PASS |
| 9 | openSUSE Leap 15.5+ | R2 | opensuse/leap:15.6 | PASS |
| 10 | Alpine 3.19+ | R1 | alpine:3.19 | version PASS；serve **exit 6**，`apk add shadow` 后 PASS |

- **覆盖口径一致**：10 个镜像两轮**无重复、无遗漏**，`4 + 6 = 10` 与「矩阵 10 行均有至少一个容器冒烟证据」严格成立；Alma 8 / Rocky 9 分别代表 8.x / 9.x 两行，与 R1 §6.1「RHEL 9 / Alma 9 仅用 Rocky 9 代表」口径一致（未把 Rocky 9 当成 Alma 9 已验）。
- **alpine 根因表述一致**：R1 §3.1/§4（`EnsureGroup("kore")` 找不到 `groupadd`（shadow-utils）→ 退出码 **6**，ERROR「创建插件通道共享组失败（root-action 通道不可用）」；同镜像 `apk add --no-cache shadow` 后 healthz **200**）↔ R2 §4（「未触发 R1 alpine 的 `exit 6`」「Alpine 的 `apk add --no-cache shadow` 前置结论仍按 R1 §4，本轮未重测」）。**两处表述同一根因、同一处置、同一豁免口径**，R2 没有把 alpine 混进「6/6 PASS」的分子。

## 3. 问题清单（P0 / P1 / P2）

| 级别 | 编号 | 问题 | 证据 | 影响 / 建议 |
| --- | --- | --- | --- | --- |
| **P0** | — | 无 | — | — |
| **P1** | — | 无 | — | — |
| P2 | R2-P2-1 | `docs/COMPATIBILITY.md §4.1` 未随 R2 同步：仍写「**4/10**」、「**arm64 未测**（无 arm64 runner / qemu）」、证据只链 R1（commit `3441c8c`）；§4 矩阵「验证状态」列 9 行仍全为 `M1 待验` | `COMPATIBILITY.md:95`（4/10）、`:96`（arm64 未测）、`:99`（证据仅 R1） | G-06 文档同步缺口。R2 报告 §7.8 已自认「本任务限定只提交本报告」。**不推翻本卡验收**（本卡交付物是报告，不是文档同步），但需另起检查点补：改 10/10 口径 + arm64「仿真已验证（非真机）」+ 矩阵状态列 |
| P2 | R2-P2-2 | 10 行证据跨**两个二进制产物**：R1 4 行绑定 `751207ad…`（13521058 B，13:28:55），R2 6 行绑定 `7c63b70a…`（13525154 B，17:47:55） | R1 §1 表 vs R2 §1.1 表；本轮实测当前产物为 `7c63b70a` | 结论「10 行均有证据」成立，但**不是同一产物的 10 行**。文档若统一写「10/10 已验证」必须注明每行绑定的 sha，否则属超证据表述。建议 R1 4 行在下次发版时用当前产物补跑或明确标注「旧产物」 |
| P2 | G08-P2-1 | 门禁扫描范围（`collect_targets`）只含 README / store / plugins-view / market / `install*.sh`；**活文档仍有 10 处旧口径「18–22 个插件仓库」**（真源 24）：`AGENTS.md:4`、`docs/DETAIL.md:5` 与 `de/en/es/fr/pt/ru` 六个语言版（fr 写作「18 à 22」）、`docs/RESOURCE-MODEL.md:92`、`docs/MILESTONE-M0.md:19` | 逐文件 `grep -n "18[–-]22\|18 à 22"`；门禁对这 10 处**零命中**（不在目标内） | 属 G-06 口径残留，且是本卡「三处文案」范围**之外**，不阻断本卡；但门禁若长期只扫三处，这类漂移不会被拦。建议：把 `AGENTS.md` / `docs/DETAIL*.md` / `RESOURCE-MODEL.md` 纳入 `collect_targets`（或单独立一条「仓内旧口径清零」规则），并同步这 10 处 |

> 说明：P2 三条都不影响「G08 门禁有效」与「G06 R2 证据成立」两个结论；它们是**文档同步 / 证据边界**类，按任务卡口径记 P2。

## 4. 诚实边界（未验证 / 不可外推）

1. **容器 ≠ 真机**：R2 的 6 个容器共享宿主内核 `7.0.0-44-generic`，容器内无 systemd。systemd 集成 / 开机自启 / cgroup v2 硬限额 / 真机 SELinux·AppArmor / 真实发行版内核行为**本轮同样未验证**，本报告不为 R2 也未为自己做任何真机外推。
2. **只抽查了 `version`，没重跑 `serve + healthz`**：按任务卡「不用重跑全部」，本轮只复跑 `debian:12` 的 `kored version`（exit 0）。R2 报告 §3 的 6 组 `HEALTH_CODE=200` / 计时 / 日志尾行**未逐字复核**（未重跑）。
3. **六个 `docker pull` 未重跑**：改用「本地 6 个镜像的 RepoDigest == 报告 digest」作为代理证据（6/6 相等）+ 本地镜像均在场。这是强代理但不是重放；tag 可变性（同 tag 未来指向新 digest）不在本轮结论内。
4. **arm64 仿真矩阵未重跑**：重跑须再次 `--install arm64` 改宿主 binfmt，与「已还原」前提冲突，故**故意不做**；替代证据是负对照（无 `qemu-aarch64` → arm64 容器 `exec format error` exit 255）+ `bin/kored-linux-arm64` 的 `file` 架构 + digest 与 registry child manifest 相等。
5. **`groupadd` 前置只抽 1/6 镜像**（almalinux:8 命中）；ubuntu:22.04 / 20.04 / debian:11 / fedora:41 / opensuse/leap:15.6 的 `command -v groupadd` 未逐个复核。
6. **alpine 的 `apk add --no-cache shadow` 补充实验未重跑**，沿用 R1 结论（本轮只做表述一致性核对，未复现 exit 6 → shadow → 200 全链路）。
7. **R2 §1.4 `go version -m` 的构建参数未逐项复核**（`CGO_ENABLED=0` / `-trimpath` / `GOAMD64=v1` / `GOARM64=v8.0`）：本轮只核了 `file` 的「statically linked + stripped」与 sha256；buildinfo 未重跑 `go version -m`。
8. **未验证 `bin/kored` 与 `bin/kored-linux-amd64` 是否同一产物**（R1 曾声明一致，R2 未声明）——与本次两个结论无关，仅记为未覆盖项。
9. **本报告不对 `--self-test` 的内部用例设计做价值判断**（是否覆盖所有旧口径形状）；我另建夹具做了 3 类独立注入，二者互补而非互相替代。

## 5. G-29 运行态声明

- **本轮未改动主实例运行态配置**：未碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未重启服务、未访问 8787。
- 所有反证夹具建在 `/tmp/g08v-*` / `/tmp/canonv-*`，**每例跑完 `rm -rf` 并复核 `exists=no`**；工作区不留临时脚本 / 临时目录。
- Docker 侧只做只读运行（`--rm`、`-v …:ro`）与只读查询（`docker images` / `buildx imagetools inspect` / `ps -a`），**未安装任何东西、未改宿主 binfmt**。
- **不修被验文件**：`ec1dbac` / `caf6a9c` / `aa4722f` 涉及的脚本、报告、README、docs 一行未改；`git status --porcelain scripts/ README.md docs/ web/` 为空即可证明。
- 仓库侧本轮**只新增本文件一个**。

## 6. 复现清单

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore

# A1 四项门禁
bash scripts/copy-consistency-check.sh;            echo "rc=$?"   # 0
bash scripts/copy-consistency-check.sh --self-test; echo "rc=$?"  # 0
bash scripts/canonical-check.sh;                   echo "rc=$?"   # 0（15 pass）
bash scripts/docs-check.sh;                        echo "rc=$?"   # 0（5 pass, 1 warn）

# A2/A3 独立反证（自建 /tmp 夹具；真源与目标文件清单见 §1.4）
BASE=$(mktemp -d /tmp/g08v-XXXXXX)
# …铺 kore/{docs,web,scripts} + kore-plugins/{presets,market} + 24 个 kore-plugin-* 目录…
bash scripts/copy-consistency-check.sh --root "$BASE/clean/kore"; echo "rc=$?"   # 0
# 各副本追加漂移后重跑：12 项生产级 / 8 项基础级 / 18–22 个插件仓库 → rc=1
# 各副本删除 docs/FEATURE-PARITY.md、docs/PLUGIN-CATALOG.md、kore-plugin-* → rc=1
rm -rf "$BASE"

# B1 指纹 / binfmt / 残留
sha256sum bin/kored-linux-amd64 bin/kored-linux-arm64
stat -c '%n %s %y' bin/kored-linux-amd64 bin/kored-linux-arm64
ls /proc/sys/fs/binfmt_misc/qemu-aarch64 && echo "未还原" || echo "已还原"
docker run --rm --platform linux/arm64 debian:12 uname -m   # 期望 exec format error / 255
docker images --format '{{.Repository}}:{{.Tag}} {{.Digest}}' | grep -Ei '^(ubuntu|debian|almalinux|fedora|opensuse)'
docker buildx imagetools inspect debian:12 | grep -A1 'linux/arm64'   # 4184f9eb…
docker ps -a --format '{{.Image}}' | grep -Ei 'ubuntu|debian|almalinux|fedora|opensuse|binfmt' || echo NONE

# B2 抽查复跑
docker run --rm -v "$PWD/bin/kored-linux-amd64:/kored:ro" debian:12 /kored version; echo "rc=$?"   # 0

# B3 文档口径
sed -n '93,100p' docs/COMPATIBILITY.md      # §4.1 仍写 4/10（P2）
grep -n "18[–-]22\|18 à 22" AGENTS.md docs/DETAIL*.md docs/RESOURCE-MODEL.md docs/MILESTONE-M0.md
```

## 7. 结论

G08 三处文案门禁**成立且是阻断级**：真源解析 fail-closed（删 CATALOG / FEATURE-PARITY / 兄弟仓均 exit 1 且 `0 pass`，无硬编码兜底）、三类旧口径漂移逐类命中并带 `file:line`（exit 1）、干净副本 exit 0、规则 6 子脚本与 canonical 的计数聚合经正反两向实测未串数。G06 R2 证据**可复核**：9 枚 digest 全为 sha256 形、6/6 与本地镜像 RepoDigests 相等、arm64 child manifest 由 registry 独立取出且逐字相等、两个二进制 sha256 与报告 2/2 一致、arm64 四处标注「非真机」、binfmt 已还原（负对照 exit 255）、抽查 `debian:12` 复跑 `version` exit 0、10 行矩阵覆盖与 alpine 根因表述与 R1 一致。**3 条 P2 均为文档同步 / 证据边界类，不影响两个验收结论**。
