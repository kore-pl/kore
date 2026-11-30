# sig-residual 验收报告（ADR-0063 协议 / 注释口径收口）

> 状态: PASS · 归属: implementer sig-residual · 日期: 2026-11-30 · 任务: task-9
> 依据: `docs/DECISIONS/0063-package-signature-verification.md`（accepted，B 案 + B1/B2/B3）
> 写域: `docs/PLUGIN-PROTOCOL.md`、`docs/CORE.md`、`internal/core/installer/installer.go`、本文件
> 行为变更: **无**——只改文档与 Go 注释，未改任何逻辑、未碰运行态资产。

## 1. 结论

- **协议侧**：`docs/PLUGIN-PROTOCOL.md` 已把「包级 signature 为 base64 Ed25519 / M4 起强制」的承诺改为事实——**索引级 ed25519 是信任根；包摘要 sha256 锚定已验签索引；包级签名按 ADR-0063 退役，安装不读取、不要求包内 `signature`；CLI `kored install --package` 必须显式 `--sha256`**。同文件其余 3 处「签名策略 / 签名来源不符」表述一并收口。
- **注释侧**：`internal/core/installer/installer.go` 包注释不再写「不验签（M4）」，改为「不做包级验签（ADR-0063 已退役；包摘要与调用方期望值比对，商店路径的期望值锚定已验签索引）」；`ExpectedSHA256` 字段注释同步去掉「只信包旁 .sha256」的虚假弱认证措辞。
- **CORE 侧**：`docs/CORE.md` 的 `--scenario` 状态按代码事实改为**已实现（M9）**——离线批量可用、需停服、不要求 `--sha256`；同文件 2 处包级签名残留承诺一并收口。
- **未实现项如实保留**：`--offline-dir` / `--yes` 在 Go 代码中仍不存在，继续标「M2 未实现」。

## 2. 逐条 before → after

### 2.1 `docs/PLUGIN-PROTOCOL.md`

**P-1 §2.1 来源与产物（:27）**

- before：`每个 release 固定三类产物：…、同名 .sha256（sha256sum -c 校验，安装强制比对）、可选 signature（Ed25519 base64，M4 起强制，见 §2.3）。`
- after：`每个 release 固定两类产物：…、同名 .sha256（供 sha256sum -c 手工核对；安装时的比对基准是已 ed25519 验签索引声明的摘要或 CLI 显式 --sha256，不采信包旁 .sha256 作为认证来源）。包内 signature 已按 ADR-0063 退役：安装不读取、也不要求包内签名，见 §2.3。`

**P-2 §2.1 包内结构（:29）**

- before：`… + 可选 web/（…）与 signature，不含源码。`
- after：`… + 可选 web/（…），不含源码、不含 signature（包级签名已退役，见 §2.3）。`

**P-3 §2.3 标题（:42）**

- before：`### 2.3 校验和与 signature`
- after：`### 2.3 校验和与包摘要锚定（包级签名已退役）`

**P-4 §2.3 正文（:44）**

- before：`安装时…与 release 的 .sha256 比对…。signature 为 base64 Ed25519，签名对象是清单摘要…。MVP（M0–M2）由 plugins.allow_unsigned: true 允许无签名安装并记 signed:false；M4 起 allow_unsigned:false 时无签名包一律 E_UNAUTHORIZED。`
- after：`安装时…与调用方期望值比对…。信任根是索引级 ed25519 验签（internal/core/market/verify.go 用内置公钥校验 plugins.json.sig）：商店两条安装路径…期望摘要都取自已验签索引的 sha256，包摘要 sha256 锚定已验签索引，不符即拒（ErrChecksum）。CLI 单包安装 kored install --package <tar.gz> 必须显式 --sha256 <64位小写hex>，缺失或非法退出码 2，不回退包旁 .sha256。包级 ed25519 签名已按 ADR-0063 退役：安装不读取包内 signature、不要求包内 signature，也没有 allow_unsigned / signed 配置与 signature.* 审计事件。--scenario 离线批量复用单装链路（…需停服），不要求 --sha256。`

**P-5 §6 生命周期状态机（:394）**

- before：`校验 info.json、capabilities 声明合法（§3.1.2）、签名策略，写 plugin_state.desired=enabled`
- after：`校验 info.json、capabilities 声明合法（§3.1.2），写 plugin_state.desired=enabled`（删除不存在的「签名策略」校验）

**P-6 §9 错误码（:479）**

- before：`E_UNAUTHORIZED … 未登录、session 失效、capability 不足、签名/来源不符`
- after：`… 未登录、session 失效、capability 不足、索引验签失败`

**P-7 §12 热升级时序（:510）**

- before：`校验包 sha256 与签名策略，不符 E_CONFLICT / E_UNAUTHORIZED`
- after：`校验包 sha256 与期望值（已验签索引声明 / 调用方 --sha256），不符回 E_CONFLICT`

**§3.1 字段表**：逐行核对 + `grep -n -i "signature\|签名\|验签"` 核实，**无 signature 表述**，14 项必填字段清单也不含 signature，无需改动（非遗漏）。

### 2.2 `internal/core/installer/installer.go`（仅注释）

**I-1 包注释（:5）**

- before：`不做依赖拓扑安装（M2）、不验签（M4）、不拉起插件进程（supervisor）。`
- after：`不做依赖拓扑安装（M2）、不做包级验签（ADR-0063 已退役；包摘要与调用方期望值比对，商店路径的期望值锚定已验签索引）、不拉起插件进程（supervisor）。`

**I-2 `Options.ExpectedSHA256` 字段注释（:33）**

- before：`ExpectedSHA256 是调用方给出的包 sha256；空表示只信包旁 .sha256（若有）。`
- after：`ExpectedSHA256 是调用方给出的包 sha256；空表示回退包旁 .sha256（若有）。旁路文件与包同源、可被同时替换，不构成认证：商店路径恒传索引声明值，CLI --package 恒传显式 --sha256，仅 --scenario 离线批量复用空值行为。`

> 注释只描述现状，代码路径零改动（`declaredSHA256` / `checkExpectedSHA256` 原样保留）。

### 2.3 `docs/CORE.md`

**C-1 §2.5「明确不做什么」（:73）**

- before：`不做签名密钥管理（M4 才强校验，MVP 只存 signature 文件不验）`
- after：`不做包级签名与密钥管理（ADR-0063 已退役包级验签；索引级 ed25519 信任根在 internal/core/market）`

**C-2 §2.12 实现状态（:122）**

- before：`实现状态（2026-11-23 核实）：单包安装链路已落地；预设解析与 --scenario / --offline-dir / --yes 属 M2 未实现——CLI 对 --scenario 直接返回 E_UNSUPPORTED 并列出替代路径…`
- after：`实现状态（2026-11-30 核实）：单包安装链路与 --scenario 离线批量均已落地（后者见 cmd/kored/install_scenario.go：读 <presets-dir>/<id>.json、按索引 depends_on 排依赖序、逐条复用单装链路并汇总失败分诊）；它只作离线/演练补充——需先停服（bbolt 独占锁）、不要求 --sha256、单条失败不整批回滚。--offline-dir 本地目录优先与 --yes 仍属 M2 未实现（Go 代码中不存在这两个参数），不要按历史文案宣称可用。`

**C-3 §2.12「明确不做什么」（:126）**

- before：`不做包签名校验（M4 由 market 负责 ed25519）`
- after：`不做包级签名校验（ADR-0063 已退役；market 只负责索引级 ed25519 验签，包摘要锚定该索引）`

**C-4 §2.12 运行期安装约束（:127）**

- before：`CLI kored install --package（--scenario 未实现，M2）同为独立进程`
- after：`CLI kored install --package（需显式 --sha256）与 --scenario 离线批量（已实现，M9）同为独立进程`

**C-5 §11 CLI 子命令表（:378）**

- before：``| `install --scenario <id>` | **未实现（M2）**：当前返回 E_UNSUPPORTED 并列出替代路径（--package 单包 / 面板商店逐插件安装；无批量预设一键装） | 否 |``
- after：``| `install --scenario <id>` | **已实现（M9）**：离线批量——读 <presets-dir>/<id>.json，按索引 depends_on 排依赖序逐条复用单装链路，单条失败不整批回滚；**需先停服**（bbolt 独占锁），**不要求 --sha256**；--offline-dir / --yes 仍未实现 | 否 |``

## 3. 证据：命令 + 退出码

环境（按任务卡）：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-resid
export GOTMPDIR=/tmp/gotmp-resid
mkdir -p "$GOTMPDIR"
```

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `go build ./...` | **0** | 无输出（全仓编译通过） |
| 2 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）` |
| 3 | `grep -rn "M4 起强制" docs internal cmd \| grep -v '^docs/DECISIONS/0063-'` | **1**（零命中） | 无输出；退出码 1 = grep 未匹配，符合「ADR-0063 历史记录除外」的零命中判据 |
| 4 | `go test ./cmd/kored -run 'TestScenario\|TestRunInstallScenarioRouting\|TestRunScenarioInstallOfflineBatch' -count=1 -v` | **0** | `PASS` / `ok github.com/pengtang1024/kore/cmd/kored 0.010s`，10 个用例全过（见 §4） |

### 3.1 `grep` 全量口径（含 ADR 历史）

```text
$ grep -rn "M4 起强制" docs internal cmd
docs/DECISIONS/0063-package-signature-verification.md:127:…「可选 signature（Ed25519 base64，M4 起强制）」
```

仅剩 ADR-0063 引用历史原文的那一条（任务卡明确豁免）；`docs/PLUGIN-PROTOCOL.md` / `internal` / `cmd` 已零命中。

### 3.2 docs-check WARN 归属

唯一 WARN 是既有的 11 份行数越界（`docs/CORE.md:449`、`docs/DATA-MODEL.md:440`、`docs/SECURITY.md:550` 等，与本轮改动前基线一致；本报告提交前 `docs/CORE.md` 亦为 449 行），非本次引入，判据本身不阻断。

## 4. 场景实现证据（CORE 事实口径的依据）

```text
=== RUN   TestScenarioBatchDependencyOrder          --- PASS
=== RUN   TestScenarioBatchPartialFailureSummary    --- PASS
=== RUN   TestScenarioStopHintMeetsG33A3            --- PASS
=== RUN   TestScenarioVersionSpec                   --- PASS
=== RUN   TestScenarioResolvesHighestSatisfyingVersion --- PASS
=== RUN   TestScenarioMissingPackageFailsItemOnly   --- PASS
=== RUN   TestScenarioCycleFailsBeforeInstalling    --- PASS
=== RUN   TestScenarioRejectsPathTraversal          --- PASS
=== RUN   TestRunInstallScenarioRouting             --- PASS
=== RUN   TestRunScenarioInstallOfflineBatch        --- PASS
PASS
ok  github.com/pengtang1024/kore/cmd/kored  0.010s
```

代码事实来源：`cmd/kored/install.go:72-95`（`--scenario` 路由到 `runScenarioInstall`）、`cmd/kored/install_scenario.go:3`（`M9 · 离线 B 路径 CLI`）、`:35-38`（停服提示）、`:147-170`（逐条复用单装、单条失败不整批回滚）；`cmd/kored/install.go:110-112` 注释明确「--scenario 复用单装链路时保持不要求 --sha256」。

## 5. 未改项与原因（如实披露）

1. **`--offline-dir` / `--yes`**：`grep -rn "offline-dir\|--yes" cmd/ internal/` 无实现；仅保留为「M2 未实现」，未按已可用改写。
2. **`docs/CORE.md` §2.12 职责条（:121）**：仍描述完整预设设计（`//go:embed presets/`、按序 enable、整预设回滚），属设计意图而非已交付实现；本卡写域只覆盖 `--scenario` 状态口径，已在 :122 用「已落地子集 / 未实现设计」分隔，未整段重写（避免超出 task-9 目标）。
3. **`docs/SECURITY.md` / `docs/DATA-MODEL.md` / `docs/ROADMAP.md` / `docs/PARITY-GAP.md`**：ADR-0063 B2 已由 `sig-retire` 提交（`300bf61` / `aea2404`）改齐，且不在本卡写域，未重复改动。
4. **§2.1 `web/`「可选」表述**：ADR §2.1 实测 24 仓 dist 均无 `web/`，属发布物事实偏差而非签名口径，超出本卡（task-9）目标，未改。
5. **`.agents/LOG/DECISIONS.md` / `DISPATCH.md`（G-23）**：不在 task-9 写域；本卡判断与派发由 lead 汇总留痕。
6. **运行态资产**：本轮未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未触碰 8787 主实例；构建缓存落在工作区外 `.verify-gocache-resid`。

## 6. 残余风险

- 本卡只收 ADR-0063 相关口径与 `--scenario` 状态，未做全量「文档承诺 vs 代码事实」审计；其它历史承诺（如 `POST /plugins` 501 占位等）不在本卡范围。
- `--scenario` 路径在 `ExpectedSHA256` 为空时仍会回退包旁 `.sha256`（若存在）；这是既有行为，ADR-0063 B1 只收紧 `--package`，本卡不改逻辑，已在协议 §2.3 与 `installer.go` 注释如实标注。
- 未 push（按任务卡要求）；提交哈希见汇报正文。

## 7. 复核命令（可复跑）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-resid GOTMPDIR=/tmp/gotmp-resid
mkdir -p "$GOTMPDIR"

go build ./...                                                        # 期望 0
bash scripts/docs-check.sh                                            # 期望 0
grep -rn "M4 起强制" docs internal cmd | grep -v '^docs/DECISIONS/0063-'  # 期望 1（零命中）
go test ./cmd/kored -run 'TestScenario|TestRunInstallScenarioRouting|TestRunScenarioInstallOfflineBatch' -count=1  # 期望 0
git status --short docs/PLUGIN-PROTOCOL.md docs/CORE.md internal/core/installer/installer.go .agents/verify/sig-residual.md
```
