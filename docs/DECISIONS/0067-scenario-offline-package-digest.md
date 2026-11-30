> 状态: accepted · 归属: scenario-sha（task-22，implementer；安全债收口：`--scenario` 包摘要 fail-closed）· 更新: 2026-11-30 · 里程碑: M5
> ADR 状态: accepted（2026-11-30 lead 定设计：三档优先级 ① 索引 `id@version` → ② 包旁 `.sha256` → ③ 缺失 fail-closed；本 ADR 不重开 ADR-0063 的 A/B 裁决，只收其 §13 遗留的 `--scenario` 缺口）· 关联: [ADR-0063](./0063-package-signature-verification.md) §2.4/§13、[ADR-0012](./0012-scenario-presets-and-store.md)、[CORE](../CORE.md) §6/§12、[RUNBOOK-INSTALL](../RUNBOOK-INSTALL.md) §6.1.1、[AGENTS](../../AGENTS.md) G-07 / G-23
> 纪律: 只登记问题、裁决、被否项、复审条件与可核对证据；不改 `--package` 行为、不改索引仓、不碰运行态。所有 `file:line` 均相对 `kore` 仓根。

# ADR-0067：`kored install --scenario` 离线批量包摘要——三档优先级与 fail-closed

## 0. 问题：ADR-0063 留下的 fail-open 路径

ADR-0063 裁决 B 案后，B1 收紧了 `kored install --package`（强制 `--sha256`，缺失 / 非法退出码 2，不再回退包旁 `.sha256`）。但同文 §2.4 / §13 明确记录：`--scenario` 离线批量仍以空 `ExpectedSHA256` 复用单装链路，行为是：

1. `installer.checkExpectedSHA256` 在期望值为空时回退包旁 `<pkg>.sha256` / `<pkg 去 .tar.gz>.sha256`；
2. **两个旁路文件都不存在时返回 `nil`，等于完全不校验**（`internal/core/installer/checksum.go` 的 `declaredSHA256` / `checkExpectedSHA256`）；
3. `cmd/kored/install_scenario.go` 调用单装时只传 `config` / `stateDir` / `packagePath`（ADR-0063 §13 已按行号登记），因此批量里的每个包都可能落到这条 fail-open 分支。

这条路径需要管理员显式指定 `--presets-dir` / `--packages-dir` 并停服，威胁模型上不构成提权（ADR-0063 §3.1 R4：本地同权限攻击者本就能替换包与旁路文件）。但它的真实语义是「**未认证的本地输入**」，而「两者都缺就跳过校验」与项目对外口径「篡改包拒装」正面冲突：

- 包被误替换、镜像同步截断、打包脚本漏生成 sidecar 时，批量安装会**静默成功**，运维据此以为校验已通过；
- 单条失败本应进入汇总（ADR-0063 §12 的分诊语义），跳过校验会让「摘要不符」根本没有机会发生；
- 文档（`docs/CORE.md` CLI 表、`docs/RUNBOOK-INSTALL.md`）当时如实写着「不要求 `--sha256`」，等于把 fail-open 固化成契约。

本 ADR 只回答一个问题：`--scenario` 的每个包在**没有调用方期望值**时，摘要从哪里来、缺了怎么办。

## 1. 决定

`--scenario` 在逐条调用单装之前，先为每个包解析一个**非空期望摘要**，按以下三档优先级：

| 档位 | 条件 | 取值 | 不满足时 |
| --- | --- | --- | --- |
| ① 索引 | `plugins.json` 中存在同 `id@version` 条目 | 该条目的 `sha256`（必须匹配 `^[0-9a-f]{64}$`） | 条目存在但 `sha256` 缺失 / 非 64 位小写 hex → **该条 fail-closed**，不回退 ② |
| ② 包旁摘要 | 索引无同 `id@version` 条目 | `<pkg>.sha256` 或 `<pkg 去 .tar.gz>.sha256` 的**首字段**（必须 64 位小写 hex） | 文件存在但为空 / 首字段非法 → **该条 fail-closed**，不尝试下一命名 |
| ③ 两者都无 | 索引无条目且两个旁路文件都不存在 | — | **该条 fail-closed**：报缺什么、怎么补、为何不接受无摘要 |

补充语义：

1. **索引优先**：命中 ① 时即使包旁有另一份合法 `.sha256` 也不使用（本地 sidecar 不能覆盖索引里的权威值）。版本不匹配视为「无条目」，回退 ②。
2. **摘要显式传入**：解析值经 `installOptions.sha256` → `installer.Options.ExpectedSHA256` 交给 installer 比对；installer 的「空值回退 sidecar」分支对 `--scenario` 不再可达。
3. **摘要不符**：installer 返回 `ErrChecksum`（退出码 2），该条记失败并计入汇总；批量**继续安装后续项**，已成功项不回滚，最终退出码取失败项中的最高码（2/3/4）。
4. **规划期拒绝安装**：摘要解析失败发生在调用单装之前，该条不会打开状态库 / 不会解包 / 不会落位。
5. **`--package` 不变**：仍强制 `--sha256`、缺失 / 非法退出码 2、不回退包旁 `.sha256`（ADR-0063 B1）。
6. **默认索引**：`--index-dir` > `KORE_INDEX_DIR` > 配置 `paths.index_dir`。默认索引与 serve 使用同一路径；serve 在加载期对其做 ed25519 验签，本命令只读取其中的 `id/version/sha256`。
7. **不改索引仓、不改协议、不碰运行态**：本 ADR 只改 CLI 本地读取与安装前校验，索引 schema 与 `--package` 参数契约零变化。

## 2. 被否项与依据

| 被否方案 | 依据 |
| --- | --- |
| **维持现状**（索引 / sidecar 都没有就跳过校验） | 这正是 ADR-0063 §13 登记的安全债：fail-open 让「无摘要」与「摘要正确」在结果上不可区分，批量脚本只看退出码更会被误导；与「篡改包拒装」的对外口径冲突，且本次任务要求明确禁止保留该分支 |
| **仅 WARN 后继续安装** | 告警不阻断安装，自动化 / CI 里 WARN 极易被淹没；命令行退出码仍为 0，等于用日志替代门禁（违反 G-07「交付只认证据」）。若包确实被替换，WARN 之后恶意内容已经落盘执行，事后告警没有止损价值 |
| **强制全部用索引**（禁用包旁 `.sha256`） | 离线 / 内网 / 演练场景经常没有索引，或索引快照只收录了部分版本；`--offline-dir` / `--yes` 仍未实现（CORE §6 自承），强制索引会把「有包 + 有 sidecar」这类可用离线输入直接做废，逼用户去伪造索引，反而引入更差的信任实践。sidecar 作为次优来源保留，但缺失即拒绝 |
| **只认包旁 `.sha256`、不读索引** | 索引 `sha256` 是已发布 / 服务端验签链的权威值，包旁文件与包同源、可被同时替换；本末倒置会让本地可变文件覆盖权威摘要。三档优先级已由 lead 定稿，索引必须先查 |
| **把 installer 的全局空值兜底直接删掉** | 会改变 `--package` 之外的安装器契约与现有直接调用方 / 测试语义；两条 CLI 入口（`--package`、`--scenario`）都已保证传入非空摘要，installer 保留兜底不影响入口安全性。全局删除应另开 ADR，不与本卡混做 |

## 3. 后果

**正面**

- 收口 ADR-0063 §13 的遗留安全债：离线批量不再存在「两者都缺就跳过校验」的路径；
- 摘要来源可解释：逐条输出 `（摘要来源: 索引 / 包旁 .sha256）`，出错时给出索引目录、两个 sidecar 候选路径与补齐命令；
- 失败语义与批量既有设计一致：单条失败计入汇总、不整批回滚、退出码取最高失败码。

**负面 / 兼容性**

- 既有用户若依赖「无摘要也能装」，升级后该条会失败（退出码 2）。这是有意的行为收紧，不是回归；补齐方式只有两条：把 `id@version + sha256` 收录进索引，或在包旁生成 64 位小写摘要文件。
- 该收紧不涉及插件协议 / `info.json` / `requires_kore`，不需要版本 bump 或跨仓变更集。

**中性 / 残余风险**

- **索引签名不在本命令内重复验签**：默认索引由 serve / market 在加载期验签；`--scenario` 读取同一目录，不另建第二条信任链。显式 `--index-dir` 属管理员指定的离线输入，其边界与包旁 sidecar 同级——本地同权限写者本就能同时替换包与索引（ADR-0063 §3.1 R4），本 ADR 收的是 fail-open，不是 R4 提权。
- **sidecar 与包同源**：sidecar 只能证明「与包内容自洽」，不能证明来源；它作为索引缺失时的次优兜底，不宣称认证能力。
- **包级发布者签名仍未实现**（ADR-0063 B 案）。本 ADR 不改变该结论，也不把索引 `sha256` 包装成「包签名」。

## 4. 复审条件（任一发生即重开本 ADR）

1. **`--offline-dir` / `--yes` 实装**（ADR-0063 §8 条件 4）：需重新回答「离线目录里的索引由谁签名」，并确认不引入第二条信任链。
2. **`--scenario` 从离线补充升级为在线 / 自动 / 静默主链**：必须复用 market 的验签门（或等价地在本命令内验签索引），不能只读未验签 JSON。
3. **索引 schema 变化**：`sha256` 变为可选 / 多值、同 `id` 多版本条目、或索引改为按需拉取。
4. **合规或用户要求 CLI 侧独立验证包来源**（ADR-0063 §8 条件 5）：需与包级签名或可信索引验签一并设计。
5. **`--package` 行为或 installer 空值兜底契约变更**：本 ADR 的「`--package` 不变」前提失效时同步复核。
6. **M5 第三方发布落地**（ADR-0063 §8 条件 1）：第三方包在索引中的摘要由谁维护、sidecar 是否仍可信，需重新裁决。

## 5. 实现与测试映射

实现位置（`cmd/kored/install_scenario.go`）：

- `scenarioIndexItem` 增加 `version` / `sha256`；`scenarioIndexData` 同时承载依赖图与 `id@version → sha256`；
- `loadScenarioIndex` 读取索引（文件缺失按「无索引」处理，保留按预设顺序安装）；
- `scenarioIndexDir` 实现 `--index-dir` > `KORE_INDEX_DIR` > 配置 `paths.index_dir`；
- `resolveScenarioDigest` 实现三档优先级与全部 fail-closed 文案；
- `runScenarioBatch` 在规划期解析摘要，失败项直接计入汇总；成功项把 `sha256` 传入单装。

测试（`cmd/kored/install_scenario_test.go`，全部隔离在 `t.TempDir()`）：

| 用例 | 覆盖 |
| --- | --- |
| `TestScenarioResolveDigest` | 索引命中 / 索引条目形态非法 / 两种 sidecar 命名 / 两者都缺 |
| `TestScenarioDigestFromIndexTakesPriority` | 索引命中优先于错误 sidecar，真实 installer 落位成功 |
| `TestScenarioDigestFromSidecar` | `<pkg>.sha256` 与 `<pkg 去 .tar.gz>.sha256` 两种命名均被接受 |
| `TestScenarioDigestDefaultIndexFromConfig` | 未给 `--index-dir` 时回退配置 `paths.index_dir`，命中后正常安装 |
| `TestScenarioDigestMissingFailsClosed` | 两者都缺 → exit 2、可操作错误、不创建状态目录；空 / 大写 sidecar 同样拒绝 |
| `TestScenarioDigestMismatchRejected` | 索引摘要与包实算值不符 → installer `ErrChecksum`、不落位、计入汇总 |
| `TestScenarioDigestPartialFailureSummary` | 3 包中 1 成功 2 失败（缺摘要 + 摘要不符），继续执行且不回滚 |

黑盒与门禁证据见 [.agents/verify/scenario-sha.md](../../.agents/verify/scenario-sha.md)：`go build ./...`、`go test -count=1 ./cmd/kored/... ./internal/core/installer/...`、`bash scripts/docs-check.sh`，以及三条 CLI 黑盒（无摘要 / sidecar 正确 / sidecar 错误）。

## 6. 影响文件

- 代码：`cmd/kored/install_scenario.go`、`cmd/kored/install_scenario_test.go`、`cmd/kored/install.go`（注释与 usage）、`internal/core/installer/installer.go`（`ExpectedSHA256` 注释）、`internal/core/installer/checksum.go`（`declaredSHA256` 注释）；
- 文档：本 ADR、ADR-0063 §14（append-only 指向本文）、`docs/CORE.md` §6 / §12 CLI 表、`docs/RUNBOOK-INSTALL.md` §6.1.1、`.agents/LOG/DECISIONS.md`；
- **不改**：索引仓、`--package` 参数契约、插件协议 / `info.json`、运行态资产（`.kore-local*` / `bin/kored` / 宿主配置）。
