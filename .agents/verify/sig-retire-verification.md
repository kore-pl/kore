# ADR-0063 B 案落地独立验收（task-5 · verifier）

> 状态: PASS（B1/B3 硬判据全过；B2 列明节事实成立；P0=0 / P1=0 / P2=5，见 §8）· 归属: verifier-sig（G-09：不复用实现者结论、不修改被验收代码）· 更新: 2026-11-30 · 里程碑: M5
> 被验提交: `8684af9`（B1/B3 代码）、`300bf61`（B2 文档）、`aea2404`（DATA-MODEL signed 形状）；基线 `f14b502`。验收期间并发提交推进到 `06a94ac`（sig-residual），本报告已在 `06a94ac` 之上复核：该提交收口 CORE `--scenario` 与 PLUGIN-PROTOCOL 包签名描述，并把 `installer.go` 注释改为退役口径（仅注释、无运行逻辑变更）。报告初版提交 `e0bbca1`；本终稿按当前树修订，门禁见 §4 最新一轮。
> 独立复跑环境: `GOCACHE=/tmp/gocache-verif-sig`、`GOTMPDIR=/tmp/gotmp-verif-sig`（按任务卡；本机 `/tmp` 跨调用持久已实测）。`~/go/pkg/mod` 默认可写，构建期出现 `go: downloading go.etcd.io/bbolt v1.5.0 / golang.org/x/sys v0.45.0`，`go.mod` / `go.sum` 无改动。

## 1. 总评

**PASS**。三提交在写域内、B1（CLI `--sha256` 必填）与 B3（死代码 / `signed` 字段 / `plugins.allow_unsigned` 退役）经独立黑盒复跑成立；B2 的 SECURITY §10/§11/§12.1/§13、CORE（allow_unsigned + CLI 表）、DATA-MODEL（signed / allow_unsigned）、ROADMAP M5 退出条件、PARITY-GAP G04 与计数均已按代码事实改写。验收期间并发 `06a94ac` 已收口 CORE `--scenario` 旧文案与 PLUGIN-PROTOCOL 包签名描述，本报告已在最新树复核。剩余 5 项均为文档/注释级残留（P2，不改运行行为），其中 SECURITY 威胁模型与 ROADMAP M5 交付物两处属「同一文档内新事实与旧承诺并存」，建议在 M5 收口前顺手清掉。

- 判据通过：6 / 6（详见 §3）。
- 黑盒用例：7 / 7 符合预期（A–G，详见 §5）。
- 反证断言：退役标识零生效消费者、零 emit 点（详见 §6）。
- 被验代码零改动；本报告为唯一新增文件。

## 2. 验收对象与事实基线

| 项 | 值 |
| --- | --- |
| ADR | `docs/DECISIONS/0063-package-signature-verification.md`（accepted；§12 lead 裁决记录：B + B1/B2/B3） |
| 代码检查点 | `8684af9`：`cmd/kored/install.go`、`install_test.go`、`internal/core/installer/{record.go, signature.go 删除}`、`internal/core/config/{types.go,parse_nested.go,reload.go}`、`internal/core/httpapi/handlers_migrate.go` |
| 文档检查点 | `300bf61`：SECURITY / CORE / DATA-MODEL / ROADMAP / PARITY-GAP / RUNBOOK-INSTALL / ADR-0063 / DECISIONS 台账 / 实现者报告；`aea2404`：DATA-MODEL 插件记录形状 |
| 二进制 | 本机 `go build -o /tmp/cli-verify-sig/bin/kored ./cmd/kored`；`kored version` = `kored 0.1.13`，协议 `kore.plugin.v1` |
| 测试包 | 自造 `verifycli-0.1.0.tar.gz`：`info.json`（9 必填字段齐全）+ `bin/verifycli`（0755）+ `web/index.js`；sha256 `4c37e8ad611dcf1209231cd9ad02c61a2548498a6709cb044d941faf2f14af0e` |
| 隔离运行态 | 配置 `paths.state_dir=/tmp/cli-verify-sig/state`；不碰主实例 `.kore-local-*` / 8787 / 宿主 |

> 并发收口：`06a94ac`（agent:sig-residual）不在本三提交内，但在验收窗口内把 CORE `--scenario`、PLUGIN-PROTOCOL 包签名描述及 `installer.go` 的“M4 验签”注释改为退役口径；本报告已在 `06a94ac` 之上复核并重跑构建/测试（§4 最新一轮）。

## 3. 逐项判据表

| # | 判据 | 结论 | 关键证据 |
| --- | --- | --- | --- |
| 1 | `go build ./...` / `go vet` / 目标 `go test` 全绿 | **PASS** | 退出码 0 / 0 / 0；`cmd/kored` 12.078s、installer 0.831s、config 0.020s（`06a94ac` 之上最终一轮），见 §4 |
| 2 | `docs-check.sh` / `secret-check.sh` | **PASS** | 均退出码 0；`5 pass, 1 warn, 0 fail`；`0 FAIL / 48 处匹配（5 WARN）`，见 §4 |
| 3 | CLI 缺 `--sha256` → exit 2 | **PASS** | 黑盒 A：exit 2 + 可操作中文原因 |
| 4 | CLI 非法 hex → exit 2 | **PASS** | 黑盒 B（`ABCDEF`）与 F（64 位大写）均 exit 2，错误点名「不是 64 位小写 hex」 |
| 5 | 合法但摘要不符 → 非 0 且语义为摘要不符 | **PASS** | 黑盒 C / G：exit 2，原文「包 sha256 不符：声明 … 实际 …」，无「文件不存在」 |
| 6 | 合法且匹配 → 不因摘要被拒 | **PASS** | 黑盒 D：exit 0，`installed verifycli 0.1.0`；`plugins` 记录写入 `package_sha256` |
| 7 | `ReadSignature` / `hasSignature` / `signed` 删除 | **PASS** | grep 零命中；`signature.go` 不存在；state.db 中 `"signed"` 计数 0 |
| 8 | `plugins.allow_unsigned` 退役、无生效消费者、无热更、不导出 | **PASS** | `Plugins.AllowUnsigned` 零命中；`reload.go` / `handlers_migrate.go` 已删；旧键加载发 WARN（黑盒实测）；`store.allow_unsigned` 为另一对象且 market 测试绿 |
| 9 | `signature.absent` / `signature.reject` 与 SECURITY 文案一致 | **PASS** | Go 代码零命中；SECURITY §11 明确「事件不存在、不要再引用」 |
| 10 | SECURITY §10/§11/§12.1/§13 事实 | **PASS（附 P2-2）** | 包级签名退役、索引 sha256 信任根、CLI `--sha256`、离线边界均与代码一致；§10 对本地包路径错误码表述偏了一档 |
| 11 | CORE allow_unsigned / CLI 表 | **PASS** | 退役行、`--package --sha256` 行与 `--scenario` 行（已实现 M9）在 `06a94ac` 后均与实现一致；初稿发现的 `--scenario` 旧文案已由该并发提交收口（残留仅剩 ADR-0063 §2.4 表述，见 P2-3） |
| 12 | DATA-MODEL signed / allow_unsigned | **PASS** | 记录 schema 无 `signed`；`plugins.allow_unsigned` 标已退役；`store.allow_unsigned` 保留且语义区分清楚 |
| 13 | ROADMAP M5 退出条件 | **PASS（附 P2-4）** | 退出条件改成「商店 sha256 对已验签索引 + CLI `--sha256`」；交付物列仍留 `ed25519 校验/签名` |
| 14 | PARITY-GAP G04 已闭环声明与计数 | **PASS** | 14 行 = 待推进 6 + 受阻 2 + 不排期/不做 3 + 不可比 1 + 文档回写 1 + 已闭环 1；G04 描述与三提交事实一致 |
| 15 | 三提交只含写域内文件、无未提交残留 | **PASS** | 文件清单与 DECISIONS 台账写域逐项一致；三提交涉及路径 `git status --short` 为空；未碰 market / web / FEATURE-PARITY / PLUGIN-MATURITY / PLUGIN-CATALOG |

## 4. 命令原文与退出码

| # | 命令（工作目录 `kore`） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `export GOCACHE=/tmp/gocache-verif-sig GOTMPDIR=/tmp/gotmp-verif-sig; go build ./...` | **0** | 无输出（全部包编译通过） |
| 2 | `go vet ./cmd/kored/... ./internal/core/installer/...` | **0** | 无输出 |
| 3 | `go test -count=1 ./cmd/kored/... ./internal/core/installer/... ./internal/core/config/...` | **0** | `ok cmd/kored 12.078s` / `ok installer 0.831s` / `ok config 0.020s`（`06a94ac` 之上最终一轮） |
| 4 | `go test -count=1 ./internal/core/market/...`（补跑：确认 `store.allow_unsigned` 未被误伤） | **0** | `ok internal/core/market 0.013s` |
| 5 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）` |
| 6 | `bash scripts/secret-check.sh` | **0** | `secret-check: 0 FAIL / 48 处匹配（占位写法 / grep 正则模式均合规，5 WARN）`；本报告自身对扫描器 0 命中 |
| 7 | `go build -o /tmp/cli-verify-sig/bin/kored ./cmd/kored` | **0** | 二进制可执行；`kored version` 退出 0 |
| 8 | `grep -rn "ReadSignature\|hasSignature" internal/ cmd/` | **1**（零命中） | 无输出；`internal/core/installer/signature.go` 不存在（`ls` 退出 2） |
| 9 | `grep -rn "Plugins\.AllowUnsigned" internal/ cmd/` | **1**（零命中） | 无输出（执行侧消费者为零） |
| 10 | `grep -rn "signature.absent\|signature.reject" internal/ cmd/` | **1**（零命中） | 无输出（零 emit 点） |
| 11 | `grep -rn "ReadSignature\|hasSignature\|AllowUnsigned\|allow_unsigned" internal/ cmd/` | **0**（有命中，须分类） | 50 处：45 处为 `store.allow_unsigned` 索引签名链路（合法保留），5 处为退役键识别 / WARN / 注释；无 `plugins.allow_unsigned` 值读取、无热更、无迁移导出 |
| 12 | `grep -rn "offline-dir\|offline_dir\|store\.mirror\|\"mirror\"\|Mirror " internal/ cmd/ --include='*.go'` | **1**（零命中） | 佐证 SECURITY §12.1「`--offline-dir` / `store.mirror` 在 Go 代码中不存在」 |
| 13 | `git show --check` × 三提交 | **0 / 0 / 0** | 无空白错误 |
| 14 | `git status --short -- <三提交涉及路径>` | **0**（空输出） | 三提交文件无未提交残留 |

### 4.1 docs-check WARN 归属

`1 warn` 为 11 份文档行数越界（`docs/CORE.md:449`、`docs/DATA-MODEL.md:440`、`docs/SECURITY.md:550` 等）。三份被本次修改的文档在基线 `f14b502` 与 HEAD 行数完全相同（449 / 440 / 550），**不是这三提交引入**，属存量 WARN。

## 5. 黑盒 CLI 用例（真实 tar.gz，非单测复用）

统一命令形态：`/tmp/cli-verify-sig/bin/kored install --config /tmp/cli-verify-sig/cfg/config.yaml --package /tmp/cli-verify-sig/verifycli-0.1.0.tar.gz [--sha256 <值>]`

| 用例 | 输入 | 退出码 | 关键输出 / 判断 |
| --- | --- | --- | --- |
| A 缺 `--sha256` | 无摘要 | **2** | `install: 必须提供 --sha256 <64位小写hex>，用于校验本地包摘要（取得：sha256sum <包>）`；未打开状态库 |
| B 非法 hex | `--sha256 ABCDEF` | **2** | `--sha256 非法："ABCDEF" 不是 64 位小写 hex（0-9a-f）…` |
| C 合法格式、摘要不符 | `--sha256 0000…0000`（64 个 0） | **2** | `安装失败: installer: sha256 校验失败: 包 sha256 不符：声明 000…，实际 4c37…`；stdout 无 `installed` |
| D 合法且匹配 | `--sha256 4c37e8ad…f14af0e` | **0** | `installed verifycli 0.1.0`；状态库记录 `package_sha256=4c37e8ad…f14af0e` |
| E 旁路 `.sha256` 正确但不给参数 | 包旁同名 `.sha256` 内容正确，省略 `--sha256` | **2** | 仍报「必须提供 `--sha256`」——证明 `--package` 路径**不再回退包旁 `.sha256`** |
| F 64 位大写 hex | `--sha256 4C37E8AD…F14AF0E` | **2** | 「不是 64 位小写 hex」——小写契约在 CLI 入口硬校验 |
| G 摘要不符 + 全新状态目录 | 同 C，`state_dir` 为全新目录 | **2** | 无 `plugins/verifycli/0.1.0`、无 `.staging` 残留；仅 `state.db` / `state.lock` / 首次凭据文件（后者为既有安装前置行为，非摘要路径引入） |

补充事实：
- 包内 5 个 tar 条目：`info.json`、`bin/`、`bin/verifycli`、`web/`、`web/index.js`；二进制 `kored 0.1.13` 与 `requires_kore >=0.1.0 <0.2.0` 兼容。
- `--scenario` 参数契约未被 B1 改变：`kored install --scenario web --presets-dir <空目录>` 退出 **2**，报「未提供离线包目录」，**不是**「缺 `--sha256`」，也不是 `E_UNSUPPORTED`。

## 6. 反证断言（零消费者 / 零 emit / 无「看起来能开关」）

| 断言 | 结果 |
| --- | --- |
| `ReadSignature` / `hasSignature` 定义与调用 | 零命中；`signature.go` 已删除 |
| `plugins.allow_unsigned` 生效消费者（`Plugins.AllowUnsigned`） | 零命中；配置结构已无该字段 |
| `plugins.allow_unsigned` 热更 | `mergeMisc` 已删该字段分支（`reload.go`），只剩注释与退役 WARN |
| `plugins.allow_unsigned` 迁移导出 | `migratePluginConfig` 仅剩 `Autostart`；`configToMigrate` 不再写该键 |
| 旧配置保留该键 | 黑盒实测：`kored install` 加载含 `plugins.allow_unsigned: true` 的配置 → stderr 输出 `WARN 配置告警 … plugins.allow_unsigned 已退役（ADR-0063），不生效；请删除该键`；配置结构不含该值 |
| `signature.absent` / `signature.reject` emit | Go 代码零命中；SECURITY §11 已同步说明「不存在」 |
| 插件 dist 是否仍产 `signature` | 24 个插件仓最新 dist 实测 `signature` 条目 **24/24 全为 0** |
| 新装插件记录是否带 `signed` | state.db `strings | grep -c '"signed"'` = **0**；`package_sha256` 正常落库 |
| 残留「看起来能开关」 | `web/migrate.js:16` 导出 schema **注释**仍写 `plugins{allow_unsigned(bool),...}`（无运行时读取，见 P2-5）；除此之外无开关残留 |

## 7. 文档事实逐条核对

| 文档 / 位置 | 声明 | 代码事实 | 判定 |
| --- | --- | --- | --- |
| SECURITY §10（:305） | 商店两条路径摘要不符 `ErrChecksum` + `E_UPSTREAM`；CLI `--package` 必须 `--sha256`，缺失/非法 exit 2；`signed` 删除；`allow_unsigned` 只 WARN | CLI 行为已黑盒验证；下载路径 `download.go:89` 映射 `E_UPSTREAM`；本地包路径 `installError` 对 `ErrChecksum` 映射 `E_INVALID`（`download.go:92-93`）；`handlers_store.go:217` 注释亦写「E_UPSTREAM / E_INVALID」 | **基本成立，附 P2-2** |
| SECURITY §10（校验顺序） | 包名/存在性/大小 → 摘要 → 解包 → SHA256SUMS → info.json → requires_kore → id/version → rename | `installer.go:151-202`：stat/包名 → sha256/comparison → extract → SHA256SUMS → manifest → `checkManifest`（先 id/version，再 requires_kore，再 `bin/<id>`）→ commit | 成立；仅 requires_kore 与 id/version 的子顺序文案反了（观察项，不单列问题） |
| SECURITY §11（:314） | `signature.absent` / `signature.reject` 零 emit，已移除 | grep 零命中 | **PASS** |
| SECURITY §12.1（:354-357） | 索引 ed25519 是信任根；包级签名退役；`--offline-dir` / `store.mirror` 不存在；`--scenario` 既有行为 | 索引验签代码在 `market/verify.go`；包签名删除；grep 两者零命中；`--scenario` 实测进入批量规划 | **PASS** |
| SECURITY §13（:380） | 插件签名 =「包级签名已退役 / 不支持 / 靠索引 sha256 + CLI `--sha256`」 | 与实现一致 | **PASS** |
| SECURITY 威胁模型 / 供应链面 / §14（:23、:34、:35、:397、:399） | 仍写「插件包（未签名期）」「M4 起 ed25519 强制签名」「M0–M3 未签名期」「M4 ed25519 强制签名 + 公钥轮换」 | 同文件 §10/§13 已写「已退役」；代码不验包签名 | **P2-1** |
| CORE（:279） | `plugins.allow_unsigned` 不生效、不热更、不导出，旧键 WARN | 与实现一致（黑盒 WARN） | **PASS** |
| CORE（:379） | `install --package --sha256` 必填，缺失/非法 exit 2，摘要不符拒绝，不再回退旁路 | 黑盒 A–F 一致 | **PASS** |
| CORE（:122、:127、:378） | `--scenario` 未实现 / 返回 `E_UNSUPPORTED` | 初稿基于 `2865edc` 时为旧文案；`06a94ac` 已改为「已实现（M9）/ 不要求 `--sha256` / `--offline-dir`、`--yes` 仍未实现」，与代码 `cae416b` 及黑盒行为一致 | **PASS（并发收口）** |
| PLUGIN-PROTOCOL §2.1 / §2.3 / §12（:26-44、:391、:476、:507） | 曾写 `signature` 为 M4 强制产物、`allow_unsigned` / `signed` 生效、`E_UNAUTHORIZED` 含签名不符 | `06a94ac` 已改为「包级签名退役 / 两类产物 / 摘要锚定已验签索引或 CLI `--sha256` / 索引验签失败」；不在本三提交写域，但属同源残留，已并发收口 | **PASS（并发收口，非本三提交交付项）** |
| DATA-MODEL（:61、:63、:78、:122、:126、:172） | `plugins.allow_unsigned` 已退役；`store.allow_unsigned` 为索引签名另一对象；插件记录无 `signed` | 与实现 / state.db 实测一致 | **PASS** |
| ROADMAP M5 退出条件（:54、:174） | 商店包 sha256 必须对已验签索引；CLI 单包必须 `--sha256` | 与实现一致 | **PASS** |
| ROADMAP M5 目标 / 交付物（:54、:81、:108、:172-173、:359） | 仍列「签名」「`ed25519` 校验」为 M5 交付 | ADR-0063 在 v1.0/v1.1 范围内退役包签名；索引验签是 M2 已交付 | **P2-4** |
| PARITY-GAP G04 与计数（:6、:69、:78） | 14 条 = 待推进 6 + 受阻 2 + 不排期/不做 3 + 不可比 1 + 文档回写 1 + 已闭环 1；G04 已闭环 | 逐行统计 14 行且分类一致；G04 描述与三提交事实一致 | **PASS**（证据指针为实现者报告；本报告提供独立证据） |
| ADR-0063 §2.4（:94、:96） | 空值兜底路径「唯一可达调用方是 CLI 单包安装」；`--scenario` 直接 `E_UNSUPPORTED` | `--scenario` 已实现且以空 `ExpectedSHA256` 复用 `runPackageInstall`（`install_scenario.go:158-162`），依赖旁路 `.sha256`；CORE 已由 `06a94ac` 修正，ADR 证据段仍过时；SECURITY §12.1 已把该路径披露为既有边界 | **P2-3（仅 ADR）** |

## 8. 问题清单

### P0（阻断 / 安全漏洞）

无。

### P1（必须在合并前修复）

无。

### P2（文档 / 注释残留，不改运行行为；建议随下一文档检查点清理）

| # | 位置 | 问题 | 建议 |
| --- | --- | --- | --- |
| P2-1 | `docs/SECURITY.md:23`、`:34`、`:35`、`:397`、`:399` | 威胁模型、供应链面与 §14 仍承诺「未签名期」「M4 起 ed25519 强制签名 / 公钥轮换」，与同文件 §10:305、§13:380「包级签名已退役（ADR-0063）」直接矛盾。300bf61 未触及这些行，属同文件残留；按 G-06「文档与代码不一致不得合并」的严格口径可升级为 P1 | 改成「包级签名已退役；篡改检测 = 已验签索引 sha256（商店）+ 显式 `--sha256`（CLI）」；§14 把 M4 签名项标为已裁决退役 / 待 §8 条件重开 |
| P2-2 | `docs/SECURITY.md:305` | 把「商店两条安装路径」摘要不符统一写成 `E_UPSTREAM`。实际下载路径才是 `E_UPSTREAM`（`market/download.go:89`，ErrUpstream 包装）；本地包路径 `installError` 对纯 `ErrChecksum` 返回 `E_INVALID`（`market/download.go:92-93`），`handlers_store.go:217` 注释也写「E_UPSTREAM / E_INVALID」 | 按路径分开写：下载安装 = `E_UPSTREAM`；本地包安装 = `E_INVALID`；拒绝语义（`ErrChecksum`）不变 |
| P2-3 | `docs/DECISIONS/0063-…md:94`、`:96` | ADR-0063 §2.4 仍称空值兜底路径「唯一可达调用方是 CLI 单包安装」、`--scenario` 直接 `E_UNSUPPORTED`；实际 `--scenario` 已实现（`cae416b`）并以空 `ExpectedSHA256` 复用单装链路、依赖旁路 `.sha256`。CORE 的对应旧文案已由并发 `06a94ac` 修正，本项只剩 ADR 证据段过时；SECURITY §12.1 已把该批量路径披露为既有边界（非提权：本地管理员输入） | 在 ADR §2.4 注明「另有 `--scenario` 批量路径复用单装链路，仍回退旁路 `.sha256`（见 SECURITY §12.1）」，并把「唯一」改准；不要求本轮改码 |
| P2-4 | `docs/ROADMAP.md:54`、`:81`、`:108`、`:172-173`、`:359` | M5 目标 / 交付物仍写「签名」「`ed25519` 校验」，与 ADR-0063（v1.0/v1.1 范围内退役包签名；A 案仅在 §8 条件触发时重开）及 M5 新退出条件不一致；若指索引验签，则它是 M2 已交付，不应作为 M5 新交付 | 明确 M5 的 ed25519 只指「索引验签（M2 已交付）」，包级签名不在 M5 交付物；或将「若 §8 触发则重开 A」写成括号条件 |
| P2-5 | `web/migrate.js:16` | 导出 schema 注释仍含 `plugins{allow_unsigned(bool),autostart:string[]}`；Go 侧 300bf61 已从 `migratePluginConfig` / `configToMigrate` 移除该键（`handlers_migrate.go`）。无运行时消费者（仅注释），但属「看起来还留着旧开关」的残留 | 从注释中删除 `allow_unsigned(bool)`，与 Go 导出形状对齐 |

## 9. 提交范围与工作树

### 9.1 三提交范围

| 提交 | 文件数 | 文件 | 写域判定 |
| --- | --- | --- | --- |
| `8684af9` | 8 | `cmd/kored/install.go`、`install_test.go`、`internal/core/installer/{record.go, signature.go}`、`internal/core/config/{types.go, parse_nested.go, reload.go}`、`internal/core/httpapi/handlers_migrate.go` | B1/B3 写域内 |
| `300bf61` | 9 | `docs/{SECURITY,CORE,DATA-MODEL,ROADMAP,PARITY-GAP,RUNBOOK-INSTALL}.md`、`docs/DECISIONS/0063-package-signature-verification.md`、`.agents/LOG/DECISIONS.md`、`.agents/verify/sig-retire.md` | B2 + 台账 + 实现者证据，写域内 |
| `aea2404` | 1 | `docs/DATA-MODEL.md` | 写域内 |

- **未触碰**台账明示的禁区：`internal/core/market/`、`web/`、`docs/FEATURE-PARITY.md`、`docs/PLUGIN-MATURITY.md`、`docs/PLUGIN-CATALOG.md`。
- `git status --short -- <上述全部路径>`：空输出（三提交文件无未提交残留）。
- `git diff --stat aea2404..HEAD -- '*.go'`：**非空但仅注释**——并发 `06a94ac` 改了 `internal/core/installer/installer.go` 的 7 行注释（退役口径），无运行逻辑；在该提交之上已重跑 `go build` / `go vet` / 目标测试，退出码 0/0/0（§4 为最新一轮），黑盒结论对当前树仍有效。
- `git show --check` 三提交：退出码均 0。

### 9.2 并发 dirty 文件（已排除，不属本任务）

- 跟踪文件：`M scripts/usability-pending.txt`（他人在途）。
- 未跟踪：`.agents/verify/` 下其他任务报告、`dist/`、`data/`、`.verify-gocache-*` 等构建/运行产物。
- 处置：本轮只新增并提交 `.agents/verify/sig-retire-verification.md`；不 `git add .`、不 push、不 amend、不改写历史。

## 10. 诚实边界（未测 / 未覆盖）

1. 未跑 `make check` 全量门禁（本轮按任务卡只跑 build / vet / 目标 test / docs-check / secret-check + 黑盒）。
2. 未启动 `kored serve` 实测 HTTP 商店两条安装路径的响应码；`E_UPSTREAM` vs `E_INVALID` 的 P2-2 结论来自代码路径与既有单测映射，不是本轮 HTTP 实测。
3. 未实测 SIGHUP 热重载确认 `plugins.allow_unsigned` 不热更；依据为 `reload.go` 删码 + `config` 包单测 + grep 零消费者。
4. 未构造「旧 state JSON 带 `signed` 字段」的兼容导入实测；依据为 `encoding/json` 对未声明字段的默认忽略语义 + 字段已删 + 新记录零 `signed`。
5. 未跑通 `--scenario` 批量**成功**安装（只验证规划期 fail-closed 与参数契约）；该路径的空摘要边界见 P2-3 / SECURITY §12.1。
6. 未复验索引 ed25519 验签与 24/24 索引 sha256 链（ADR-0063 §2.6 已做）；本轮只独立抽验 24/24 插件 dist 无 `signature`。
7. 验收期间 HEAD 因并发提交推进到 `06a94ac`（并在其上提交本报告初版 `e0bbca1`）；三提交本身的内容未变，`06a94ac` 的 Go 改动仅 `installer.go` 注释，已在其上重跑构建/测试（§4）。
8. 本报告不修改任何被验收代码、测试、评分或门禁脚本；未对实现者报告内容做任何复用性引用（仅在其作为证据指针时标注）。

## 11. 一句话结论

**B 案按 ADR-0063 落地：CLI 单包安装的未认证摘要缺口已由强制 `--sha256` 关闭，包级签名死代码 / `signed` 字段 / `plugins.allow_unsigned` 已退役且无生效消费者；文档主节已改成事实。总评 PASS，附 5 项 P2 文档残留（SECURITY 威胁模型与 ROADMAP M5 交付物两处建议优先清理），交回 lead 决定是否随本检查点补文档。**
