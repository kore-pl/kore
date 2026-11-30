# ADR-0063 P2 文档残留清理（task-12 · p2-cleanup）

> 状态: DONE（5 条 P2 全部落地；验收命令见 §4）· 归属: p2-cleanup（implementer）· 更新: 2026-11-30 · 里程碑: M5
> 依据: `docs/DECISIONS/0063-package-signature-verification.md`（accepted）与 `.agents/verify/sig-retire-verification.md` §8（P2-1…P2-5 原文）。
> 纪律: 只改文本 / 注释，不改运行行为；每条先核代码再落笔。写域仅 `docs/SECURITY.md`、`docs/ROADMAP.md`、`docs/DECISIONS/0063-package-signature-verification.md`、`web/migrate.js`、本报告。

## 1. 逐条结果

| # | P2 | 文件 | 结果 |
| --- | --- | --- | --- |
| 1 | P2-1 | `docs/SECURITY.md` §1.2 / §1.3 / §14（原 :23/:34/:35/:397/:399） | 已改：删除「未签名期」「M4 起强制包签名」旧承诺，改为事实表述 |
| 2 | P2-2 | `docs/SECURITY.md` §10（原 :305） | 已改：下载安装 = `E_UPSTREAM`；本地包安装 = `E_INVALID`；`ErrChecksum` 拒绝语义不变 |
| 3 | P2-3 | `docs/DECISIONS/0063-package-signature-verification.md` | 已追加 §13「实施后订正（append-only）」；§2.4 原句与证据未动 |
| 4 | P2-4 | `docs/ROADMAP.md`（:54/:81/:108/:167/:172-173/:359） | 已改：ed25519 只指索引验签（M2 已交付）；包级签名退役、不在 M5 交付物，仅 ADR-0063 §8 触发重开 |
| 5 | P2-5 | `web/migrate.js:16` | 已改：注释 schema 删去 `plugins.allow_unsigned(bool)`（仅注释，无运行时读取） |

## 2. 逐条 before / after

### 2.1 P2-1 · SECURITY 威胁模型 / 供应链面 / §14

**Before（原 :23）**

> 供应链面：插件包（未签名期）、npm 依赖（仅构建期）。

**After**

> 供应链面：插件包（篡改检测 = 已验签索引声明的 sha256（商店）或显式 `--sha256`（CLI）；包级签名已退役，见 ADR-0063）、npm 依赖（仅构建期）。

**Before（原 :34）**

> | 恶意插件包 | … | M4 起 ed25519 强制签名；独立 uid + cgroup | M0–M3 未签名期无法证明来源 |

**After**

> | 恶意插件包 | … | 包 sha256 必须与已 ed25519 验签的索引声明一致（商店）或由 CLI 显式 `--sha256` 给出；独立 uid + cgroup | 包级签名已按 ADR-0063 退役（仅 §8 条件触发才重开 A 案）；索引发布者或本地操作者被攻陷时摘要链无能为力 |

**Before（原 :35）**

> | 索引仓库被篡改 | … | 索引只是**发现渠道，不是信任源**：kore 只信安装时计算并记录的 `plugins.package_sha256`，M4 起以 ed25519 验包 | 首次安装前索引与包同时被篡改且用户未核对来源时，sha256 自洽但包仍恶意（M4 签名后消失） |

**After**

> | 索引仓库被篡改 | … | 索引是**发现渠道 + 签名锚点**：索引本体 ed25519 验签（M2 已交付），包 sha256 必须与验签后的索引声明一致，不一致以 `ErrChecksum` 拒绝；包级签名已退役（ADR-0063） | 索引签名私钥泄漏时攻击者可重签索引指向恶意包（ADR-0063 §3.1 R3）；包级签名仅 §8 条件触发时才重开 |

**Before（原 :397 / :399，§14 加固路线）**

> **M3**：…、签名校验预研与试运行（不强制）、内存压力下的降级路径。
> **M4**：ed25519 强制签名 + 公钥轮换流程、主密钥信封加密 …

**After**

> **M3**：…、内存压力下的降级路径。包级签名已按 ADR-0063 退役，不再安排「签名校验预研」；索引级 ed25519 验签已在 M2 交付。
> **M4**：主密钥信封加密 …。包级 ed25519 签名已按 ADR-0063 退役（索引级 ed25519 验签已在 M2 交付，索引公钥轮换见 SIGNING-KEY-SOP）；仅 ADR-0063 §8 条件触发时重开 A 案。

**代码证据**

- `internal/core/installer/signature.go` 已删除；`grep -rn "ReadSignature\|hasSignature" internal/ cmd/` 零命中（sig-retire-verification §4 第 8 行）。
- 24 仓 dist `signature` 条目 24/24 为 0（sig-retire-verification §6）。
- 索引验签实现在 `internal/core/market/verify.go:16`（内置公钥）/ `:39-62`（verifySignature / verifyWithKey），M2 已交付。

### 2.2 P2-2 · SECURITY §10 商店两路径错误码

**Before（原 :305 片段）**

> …要求该摘要与**已 ed25519 验签的索引**声明一致，不一致以 `ErrChecksum` 拒绝、返回 `E_UPSTREAM`；…

**After**

> …要求该摘要与**已 ed25519 验签的索引**声明一致，不一致以 `ErrChecksum` 拒绝——**下载安装返回 `E_UPSTREAM`**（`internal/core/market/download.go:89`），**本地包安装返回 `E_INVALID`**（`internal/core/market/download.go:92-93`、`internal/core/httpapi/handlers_store.go:217`），拒绝语义（`ErrChecksum`）不变；…

**代码证据（改前逐行读过）**

- `internal/core/market/download.go:86-96` `installError`：`errors.Is(err, installer.ErrUpstream)` → `E_UPSTREAM`（`:88-89`）；`errors.Is(err, installer.ErrChecksum)` → `E_INVALID`（`:92-93`）。
- 下载链在 `internal/core/installer/download.go:82-87` 同时包装 `ErrUpstream` + `ErrChecksum`，`errors.Is(ErrUpstream)` 先命中 → 下载安装为 `E_UPSTREAM`。
- 本地包安装（`market.Install` → `installer.Install`）返回纯 `ErrChecksum` → `E_INVALID`；`internal/core/httpapi/handlers_store.go:217` 注释原文即「目标版本、摘要不符等失败由 market/installer 映射成 E_UPSTREAM / E_INVALID」。
- `ErrChecksum` 拒绝语义未改（本次仅改文档措辞，无 Go 改动）。

### 2.3 P2-3 · ADR-0063 追加订正（append-only）

**Before**：§2.4 :94 原句「空值兜底路径**唯一可达调用方是 CLI 单包安装**」及 :96「`--scenario` 直接返回 `E_UNSUPPORTED`」保持原文不动（可追溯）。

**After**：文末新增 `## 13. 实施后订正（append-only，2026-11-30）`，明确：

1. 应表述为**两条本地输入路径**：
   - CLI `--package`：B1 后强制 `--sha256`（`cmd/kored/install.go:155` 传入 `installer.Options.ExpectedSHA256`），不再回退包旁 `.sha256`；
   - `--scenario` 离线批量：已实现（`cae416b`），`cmd/kored/install_scenario.go:89` `scenarioSingleInstall = runPackageInstall`，`:152-156` 只传 `config` / `stateDir` / `packagePath`，仍以空 `ExpectedSHA256` 依赖包旁 `.sha256`；`cmd/kored/install.go:108-111` 注释明写两者语义差异只在调用方；SECURITY §12.1 已披露为既有边界。
2. §2.4「`--scenario` 直接返回 `E_UNSUPPORTED`」已过时：当前为规划期 fail-closed（未提供预设 / 包目录时退出码 2）。
3. 不变项：旁路 `.sha256` 与包体同源、可同时替换的判断对批量路径仍成立；R4 威胁结论不变。

**代码证据**

- `cmd/kored/install_scenario.go:87-89`：`// scenarioSingleInstall 是单条安装的注入点；生产恒为 runPackageInstall。` + `var scenarioSingleInstall = runPackageInstall`。
- `cmd/kored/install_scenario.go:151-156`：`scenarioSingleInstall(installOptions{config: opts.config, stateDir: opts.stateDir, packagePath: item.PackagePath}, …)`。
- `cmd/kored/install.go:108-111`：注释原文「sha256 由 CLI `--package` 入口（runInstall）强制校验非空；`--scenario` 离线批量复用本函数时保持旧行为（不要求摘要），两者语义差异只在调用方。」
- `cmd/kored/install.go:149-155`：`installer.New(installer.Options{… ExpectedSHA256: opts.sha256 …})`。
- `git log --oneline -1 cae416b` → `cae416b [agent:m9-impl] feat(cmd/kored): --scenario 补齐离线批量预设安装`。

### 2.4 P2-4 · ROADMAP M5 相关行

| 位置 | Before | After |
| --- | --- | --- |
| :54 目标列 | 签名、静态市场页、第三方 SDK、文档站 | 静态市场页、第三方 SDK、文档站；包级签名已退役（ADR-0063，仅 §8 条件触发才重开 A 案） |
| :54 交付物列 | `kore`：ed25519 校验 + 三平台分发 | `kore`：ed25519 索引验签（M2 已交付，M5 不新增包级签名）+ 三平台分发 |
| :54 资源 / 风险列 | 新增公钥与文档站体积；…签名矩阵爆炸 | 文档站体积；…三平台分发矩阵 |
| :81 依赖图 | M5 生态开放（签名 / 市场页 / SDK / 文档站） | M5 生态开放（市场页 / SDK / 文档站；包级签名已退役，ADR-0063 §8 触发才重开） |
| :108 分布 | M5 不减不增（只做签名与分发、基础级升生产级） | M5 不减不增（只做三平台分发、基础级升生产级；包级签名已退役，ADR-0063 §8 触发才重开） |
| :167 M4 明确不做 | 签名、市场页、SDK（留 M5） | 包级签名（ADR-0063 已退役）、市场页、SDK（市场页 / SDK 留 M5） |
| :172 M5 目标 | …：签名、静态市场页、SDK、文档站 | …：静态市场页、SDK、文档站；包级签名已按 ADR-0063 退役，仅 §8 条件触发时重开 A 案 |
| :173 M5 交付物 | `kore` 的 ed25519 校验与三平台分发 | `kore` 的 ed25519 索引验签（M2 已交付，M5 不新增包级签名）与三平台分发 |
| :359 v1.1 路径 | → 签名 / 市场页 / SDK | → 市场页 / SDK（包级签名已退役，ADR-0063 §8 触发才重开） |

**代码证据**：与 P2-1 同源——包级签名已删除（`signature.go` 不存在、grep 零命中）；索引验签在 `internal/core/market/verify.go`。M5 新退出条件（`:174`，`300bf61` 已改）为「商店 sha256 对已验签索引 + CLI `--sha256`」，本次目标 / 交付物与其一致。

### 2.5 P2-5 · `web/migrate.js` 导出 schema 注释

**Before（:16）**

```text
plugins{allow_unsigned(bool),autostart:string[]},
```

**After**

```text
plugins{autostart:string[]},
```

**代码证据**

- `internal/core/httpapi/handlers_migrate.go:92-94`：`type migratePluginConfig struct { Autostart []string \`json:"autostart"\` }`——Go 导出形状已无 `allow_unsigned`。
- `:252`：`out.Plugins = migratePluginConfig{Autostart: autostart}`。
- `grep -rn "allow_unsigned" web/migrate.js` 改后仅剩 `:17` 的 `store{allow_unsigned(bool)}`（`store.allow_unsigned` 是索引签名对象，合法保留，ADR-0063 §5.2 B3 明确区分）。
- 该行在 `/* … */` 注释块内，无运行时读取（sig-retire-verification §6 已断言）。

## 3. 写域与工作树

- 本次改动文件（4 个）：`docs/SECURITY.md`、`docs/ROADMAP.md`、`docs/DECISIONS/0063-package-signature-verification.md`、`web/migrate.js`；另新增本报告 `.agents/verify/p2-cleanup.md`。
- 提交前 `git status --short -- <上述 5 路径>` 只显示本任务改动；提交用精确路径（`git commit -m … -- <paths>`），未 `git add .`、未 amend、未 push。
- 工作树存在**他人**在途改动 `M scripts/usability-pending.txt`（任务开始前已存在，见 §5）；本任务不触碰、不提交，`git diff --stat` 中的该行不是本任务产物；本提交的 `git show --stat` 只含写域文件。

## 4. 验收命令与退出码

| # | 命令（工作目录 `kore`） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-p2 GOTMPDIR=/tmp/gotmp-p2; go build ./...` | **0** | 无输出（全部包编译通过） |
| 2 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`；WARN 为 11 份文档行数越界（存量，含 `docs/SECURITY.md` 551 行，非本次引入） |
| 3 | `grep -n "M4 起 ed25519 强制签名\|未签名期" docs/SECURITY.md` | **1**（零命中） | 无输出（验收要求零命中） |
| 4 | `git diff --stat`（提交前） | 0 | 本任务 4 文件 + 他人 `scripts/usability-pending.txt`（既有 dirty，未纳入提交） |
| 5 | `git show --stat --format="%h %s" <commit>` | 0 | 提交后核对，只含 5 个写域路径（sha 见回报） |

## 5. 未改项与边界（如实）

1. **`scripts/usability-pending.txt`**：任务开始前即为 `M`（他人未完成改动，sig-retire-verification §9.2 已记录同一文件）。不在本卡写域，不触碰、不提交、不回滚。
2. **ROADMAP :273 风险行「签名密钥管理失控 / 未签名包被放行」**：不在任务卡枚举的 M5 行（:54/:81/:108/:172-173/:359）内，且该行「签名」可指索引签名密钥管理，改写需单独裁决；本次未动，留待 M5 收口评审。
3. **`docs/PARITY-GAP.md` G04 / `docs/CORE.md`**：P2-3 的 CORE 部分已由 `06a94ac` 收口；PARITY-GAP G04 在 `300bf61` 已闭环（sig-retire-verification §7 判 PASS）。不在本卡写域，未动。
4. **未跑 `make check` 全量门禁**：按任务卡只跑 `go build ./...` + `docs-check` + 验收 grep；`web/migrate.js` 仅注释改动，不改变构建产物。
5. 本轮未改动任何 Go 代码、运行态配置、8787 主实例或 `.kore-local-*`。
6. **ADR-0063 §2.5 逐字引用**：`未签名期` / `M4 起 ed25519 强制签名` 作为旧承诺的**历史证据**原文保留在 §2.5（:116-117），按 append-only 纪律不改；对外事实以 §10 / §12 / §13 与 SECURITY 新表述为准。

## 6. 一句话结论

5 条 P2 全部按 ADR-0063 裁决改成事实：SECURITY 威胁模型 / §10 / §14 与 ROADMAP M5 不再承诺包级签名，ADR 以 append-only 订正补上 `--scenario` 第二条本地输入路径，`migrate.js` 注释与 Go 导出形状对齐；`go build` 与 `docs-check` 均 exit 0，验收 grep 零命中。
