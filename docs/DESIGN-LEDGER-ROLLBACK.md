# DESIGN-LEDGER-ROLLBACK（doc-first 方案）

> 状态: 方案待 lead 审阅（doc-first，本轮只出设计 + 新 ADR，不写生产代码）｜里程碑: R52
> owner: d2-design｜task-447｜依据: task-443 分诊结论 + C12 真机证据 `../.agents/verify/c12-sshd-live-r79.md`
> 关联 ADR: [0018 权限模型](DECISIONS/0018-privilege-model.md) / [0028 受控写](DECISIONS/0028-controlled-file-write.md) / [0049 特权直执](DECISIONS/0049-privilege-direct-execution.md) / [0060 sshd drop-in](DECISIONS/0060-sshd-dropin-controlled-write.md) / [0023 零侵入](DECISIONS/0023-zero-intrusion.md)；新 ADR: [0061 ledger-rollback-agent](DECISIONS/0061-ledger-rollback-agent.md)

## 0. 本文档的范围与证据分级

- **本轮产出**：本设计文档 + 新 ADR-0061。不写生产代码、不改 `validate.go`、不改插件实现、不碰运行实例 / 8787 / `.kore-local-*` / 宿主。
- **证据分级**（全文每处结论都按此标注，不混用）：
  - **【实证】**：可由 `file:line` 或已归档验收报告直接复核的代码 / 日志事实。
  - **【ADR 原文】**：引用既有 ADR 的原文判断（引用处给出文件名 + 行号或章节）。
  - **【推断】**：基于上述两者的设计推论，未经真机验证，落地前须复验。
- **里程碑口径**：R52 是紧接 R51（C12）的设计轮号；ADR 与本设计的实际归属以提交时 `git show` 为准。

## 1. 问题重述与根因（必答①）

### 1.1 双缺陷的实证锚点

C12 隔离容器真机报告 `.agents/verify/c12-sshd-live-r79.md:211` 的 D2 行记录了两件事：supervisor 注入的 `KORE_STATE_DIR` 是插件安装目录，ssh-guard 回滚读 `$KORE_STATE_DIR/changes.jsonl` 找不到；worker 靠「同一份账本硬链接到插件读取路径」绕过，真实回滚链路在未绕过时是断的。task-443 把它定性为「路径错 + 权限不匹配」双缺陷，本设计沿用该结论。

**根因 A：路径语义被误读（不是 bug，是刻意设计）**【实证】

- `kore/internal/core/supervisor/start.go:83`：`stateDir := filepath.Dir(inst.manifest.Dir)`，取的是**插件安装目录的父目录**（即该插件的私有 state 根），不是内核 `<state>/` 根。
- `kore/internal/core/supervisor/start.go:100`：`cmd.Dir = stateDir`；`:169`：`"KORE_STATE_DIR=" + stateDir`。即插件进程拿到的 `KORE_STATE_DIR` 始终是「插件私有 state」。
- `kore/internal/core/config/config.go:22,135` 与 `cmd/kored/flags.go:23` 显示同名环境变量在**内核侧**另有含义（`paths.state_dir` 覆盖），但注入插件的那一版由 supervisor 重新赋值为插件私有目录——**同名不同义**是这个缺陷的语义根源，不是拼写错误。
- 涟漪实测（本轮只读 grep，`KORE_STATE_DIR` 在 Go 源码中的引用）：内核 7 个文件、18 个插件仓共 70 个文件（含 `kore-plugin-ssl` 7、`kore-plugin-site` 7、`kore-plugin-logs` 7、`kore-plugin-dns` 6 等）。task-443 卡面记为「129 文件 / 17 仓」；本轮按 Go 非测试文件口径复数为 **77 文件 / 18 仓**，按含文档/脚本口径为 **206 文件 / 20 仓**（排除 `.git/`、`dist/`、`.agents/verify/`）。**两种口径都指向同一结论：这个环境变量是大量插件的私有 state 根，改其语义会造成大范围涟漪，属于刻意设计而非可随手改的错位。**（计数差异来自口径，不作为定论；落地卡须按同一口径复核。）

**根因 B：权限硬坎**【实证 + 推断】

- 账本写方 `kore/cmd/kored/changes.go:119`：`os.OpenFile(..., os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)`，创建mode 0600；账本路径来自 `changesPath(stateDir)`（`:80`），`stateDir` 是内核侧 `<state>/`。
- 【ADR 原文】[0018](DECISIONS/0018-privilege-model.md) 与 [0049](DECISIONS/0049-privilege-direct-execution.md)（`:18`）的底线：「`kore 有 root` ≠ `插件有 root`。插件必须降到 `kore-<id>`」。低权插件 `kore-ssh-guard` 在 uid/gid 不匹配时**不可读** root 持有的 0600 账本——这不是路径补全能解决的。
- 【推断】即使把 `changes.jsonl` 硬链接或复制到插件私有目录，0600 属主仍是 root，低权插件依然读不到；C12 真机之所以靠硬链接能过，是因为该次验证的实测环境里插件进程与账本的 uid/gid 关系并未真正落到降权后的 `kore-<id>`（或未启用降权）。**诚实边界**：目标环境的账本 mode 与插件 uid 必须以 `stat` + `id` 实测为准，本设计不把「必然 0600 不可读」当作跨环境定论；但「插件不应有能力读内核账本」作为安全目标是 ADR 原文支持的。

**根因 C：插件侧主动拼错路径**【实证】

- `kore-plugin-ssh-guard/hardening.go:154`：`stateDir := strings.TrimSpace(os.Getenv("KORE_STATE_DIR"))`；`:155`：`ledger := filepath.Join(stateDir, changesFileName)`。它把内核注入的**插件私有 state**直接当内核账本根，得到 `<state>/plugins/<id>/changes.jsonl`，而真实账本在 `<state>/changes.jsonl`。
- `:156-161` 读失败即返回 `E_INTERNAL` 并提示「账本存在且当前插件用户可读」，恰好把路径错与权限错混成一条给人看的报错。
- 【ADR 原文】[0060](DECISIONS/0060-sshd-dropin-controlled-write.md)（`:9,17-21`）已明确：受控写机制本体（备份 / 审计 / 账本 / 结构化回滚）已在 C12 验证，缺口在协议 / 插件接线；且它否决了「新开端点」「目录授权」「`sshd -t` 当安全门」等方案。本设计是这条接线缺口的延续，不重开已否决项。

### 1.2 结论

**D2 不是「把路径拼对」的小修复，而是「低权插件没有合法途径、也没有权限读内核账本」的架构缺口**【推断，基于 1.1 实证/ADR 原文】。所以修复必须把账本读取 + 回滚决策 + 回滚执行一并放到内核 root 侧，插件只发请求、不读文件。

## 2. 方案 d 详细设计（必答②）

### 2.1 总体形状

新增一类**通用** root-action（与 `file_write` / `file_delete` 同层的声明式动作，不执行外部命令）：「按 plugin_id 查询 / 执行最近一次宿主写入回滚」。

- **命名不含业务词**（G-01）：动作 id 用 `ledger-rollback-query` / `ledger-rollback-execute`（满足 `^[a-z][a-z0-9-]*$`，与 `kore/internal/core/httpapi/handlers_rootaction.go:24` 的 `rootActionIDPattern` 一致）。内核侧不出现 `sshd` / `ssh-guard` / `nginx` 等词；这些词只存在于插件自己声明的数据里，作为调用方提供的**数据**，不是内核的名词表。
- **plugin_id 不进请求**：由内核从已认证的插件 bearer token 推导（`handlers_rootaction.go` 的 `authorizeRootAction` 与 `server.go:302`「插件只能调用自己的 root-action」已保证）。请求里若出现 `plugin_id` 且与调用方不一致 → 拒绝（防越权重放）。「按 plugin_id」的语义 = **按调用方身份绑定**，而非让插件传任意 id。
- **范围**：内核知道的是「该插件最近一条 Reversible 且带合法 purge_op 的宿主写入」，具体业务动作名（如 `sshd-dropin-write`）由插件在 info.json 声明为通用 selector（例如 `target_prefix`），内核只按字符串匹配，不解释语义。

### 2.2 数据流（全在内核 root 侧）

```
插件（低权 kore-<id>）
  │ POST /api/v1/plugins/{id}/root-action
  │   { action_id: ledger-rollback-query|ledger-rollback-execute, ... }
  ▼
内核 HTTP 层：鉴权（插件 token + capability）→ body 形状校验 → 动作存在性
  ▼
内核 root 执行器（新增，属 internal/core/privilege + cmd/kored 账本出口）：
  1. readChanges(<state>/changes.jsonl)          // 既有 cmd/kored/changes.go:117-147
  2. 过滤：Plugin == 调用方 plugin_id && Reversible && PurgeOp != nil
     &&（可选）Target 匹配声明的 target_prefix
  3. 取最后一条（最近一次）；逐条 validatePurgeOp   // 既有 pkg/pluginapi/rootaction.go:82-111
     + validatePurgePath                          // 既有 cmd/kored/changes.go:193-210
  4. executePurgeOp                              // 既有 cmd/kored/changes.go:154-191
     → file.restore: filewrite.Restore(dst, src)  // 既有 internal/core/filewrite/filewrite.go:517
     → file.remove : os.Remove（ErrNotExist 幂等）// 既有 changes.go:160-166
  5. 追加一条新的账本记录（Reversible=false, PurgeOp=nil）
  6. Auditor.Record(root.action)                  // ADR-0049:146，落 bbolt → GET /api/v1/audit
  ▼
插件收到结构化响应（只含状态与给用户的中文提示，不含文件路径、不含账本原文）
```

复用点全部指向既有出口：`kore/internal/core/filewrite/filewrite.go:506-513`（`Restore` 的 mode 守恒与 fail-closed 校验）、`kore/cmd/kored/changes.go:80-115`（账本出口与 append）、`:117-147`（read）、`:154-191`（purge 分派）、`:193-210`（路径白名单）。**不新开提权端点、不新开写路径**（G-31 复用 ADR-0023 §3.5 #3「用户批准的宿主变更」）。

### 2.3 显式请求 / 响应 schema（G-24：无 any / object / map[string]any）

> 下列结构体是**给实现卡的形状契约**，本轮不落代码。所有字段为具名 typed 标量或字符串枚举；内核解析时不得用 `any` 兜底。

**请求体**（复用 `POST /api/v1/plugins/{id}/root-action`，扩展既有 `rootActionBody`）：

| 字段 | 类型 | 必填 | 语义 / 校验 |
| --- | --- | --- | --- |
| `action_id` | string | 是 | `ledger-rollback-query` 或 `ledger-rollback-execute`；`^[a-z][a-z0-9-]*$` |
| `op` | string 枚举 | 是 | `query` / `execute`，须与 `action_id` 后缀一致（防混淆） |
| `target_prefix` | string | 否 | 调用方声明的账本 `target` 前缀；须为规范化绝对路径且非根（复用 `validatePurgePath`） |
| `plugin_id` | string | 否 | 若出现必须 == 调用方 id；不等即 `E_UNAUTHORIZED`（不执行） |
| `confirm` | string | execute 必填 | 一次性令牌（不可逆写宿主），由既有 confirm-token 端点签发，绑定 (plugin_id, action_id) |

**响应体**（扩展 `privilege.Result`，新增具名字段，不复用 `Stdout` 传结构化数据）：

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `found` | bool | 是否找到匹配的可回滚条目 |
| `entry_count` | int | 扫描过的账本行数（便于排障，不泄露内容） |
| `ts` | string | 命中条目的时间戳（RFC3339，可空） |
| `summary` | string | 命中条目的人话摘要（来自账本既有 `summary` 字段） |
| `target` | string | 命中条目的影响对象（人话路径，已脱敏到规范化绝对路径） |
| `purge_kind` | string | `file.restore` / `file.remove` / 空 |
| `executed` | bool | 是否真的执行了回滚 |
| `outcome` | string 枚举 | `not_found` / `rejected_unsafe` / `applied` / `already_absent` / `failed` |
| `hint` | string | 面向用户的中文下一步提示（不出现内部术语） |

不返回账本原文、不返回备份绝对路径、不返回 `purge_op.args` 原始值（最小披露：只暴露已校验过的 target 与 kind）。错误走既有 `pluginapi.Error` + `errCode(code, message, hint)`，`hint` 放 `detail.hint`。

### 2.4 权限 / capability

- **不引入新 capability 名**。`ledger-rollback-query` 需 `system:read`，`ledger-rollback-execute` 需 `system:admin`——两者都在既有 6 项特权能力白名单内（真源 `kore/internal/core/registry/validate.go:47,231`）。G-01 满足：内核只认通用能力名，不认业务词。
- root-action 的授权仍走既有 `authorizeRootAction`（插件 bearer token + 已授予能力 + 目标插件 id 绑定），不放宽主 socket `0600 root`（`server.go:138-140` 的独立 UDS 通道保持不变）。

### 2.5 幂等与失败语义

| 场景 | 语义 | 依据 |
| --- | --- | --- |
| query 重复调用 | 纯读，零副作用；返回同一命中条目 | `readChanges` 只读 |
| execute 重复调用 | ① 首次成功后新账本条目 `Reversible=false`，下一次 query 不再命中旧条目；② 即便并发重复命中，`file.remove` 对 `ErrNotExist` 幂等、`file.restore` 备份读后保留不消费 → 重复执行结果一致 | `changes.go:160-166`、`filewrite.go:516` 注释与 `restore` 实现 |
| 无可回滚条目 | `E_NOTFOUND` / `outcome=not_found`，不写账本、不删文件 | fail-closed |
| purge_op kind 非白名单 / 路径非规范化 / 参数个数错 | `E_INVALID` / `outcome=rejected_unsafe`，不写账本、不删文件 | `validatePurgeOp` + `validatePurgePath` |
| 备份缺失 / mode 不在允许集 {0644,0600,0640} | 执行器返回错误 → `E_UPSTREAM` / `outcome=failed`；`file.restore` 走 `atomicWrite`，失败不留下半写文件 | `filewrite.go:526-532` + `atomicWrite` |
| confirm 缺失 / 重用 / 绑定不匹配 | `E_UNAUTHORIZED`，不执行 | 既有 confirm 机制 |

**回滚本身不可再被自动回滚**：新账本条目 `Reversible=false` + `PurgeOp=nil`，避免「回滚→再回滚」循环。若确需撤销回滚，走人工按 `changes.jsonl` 的 `target` 处理（与 ADR-0023 #3 的「默认不自动回滚」一致）。

### 2.6 审计落点

1. `root.action` 事件：`privilege.Auditor.Record` 落 bbolt（ADR-0049:146），字段含 actor / plugin / action / decision / exit_code / dur_ms；经 `GET /api/v1/audit` 可查。
2. `changes.jsonl` 追加一条 `action=ledger-rollback-execute` 的记录（含 `target` / `summary`），保持「宿主变更必有账本」不变量。
3. 不新增审计存储、不新增落盘路径（G-31 不扩 ADR-0023 §3.5 豁免清单）。

## 3. 多选一对比（必答③，G-23 含被否决项与依据）

四方案逐条对比。**判定口径**：可行性 / 涟漪 / 兼容 / G-31 零侵入 / ADR-0018 降权 / 工作量 / 结论。

| 维度 | **d 回滚逻辑下沉内核（首选）** | **c 新增 `KORE_LEDGER_DIR` / 只读 API（次选）** | **a 改 `KORE_STATE_DIR` 语义（否决）** | **b 改 ssh-guard 读正确路径（否决）** |
| --- | --- | --- | --- | --- |
| 可行性 | 高：账本读取 / 校验 / 执行全有既有出口可复用（§2.2） | 中高：注入只读账本路径或暴露只读 API，仍需解决「谁执行 purge_op」 | 高（技术上可行，但语义破坏面不可接受） | **低**：无合法途径拿到内核 `<state>/`；即便拿到也读不到 0600 root 账本 |
| 涟漪 | 内核新增 1 类能力 + ssh-guard 改调用 + 索引重签（3 仓，G-15 变更集） | 内核新增 env/API + ssh-guard 改调用 + 索引重签；额外引入一个跨仓 env 契约 | **77 Go 文件 / 18 仓（含文档/脚本 206 文件 / 20 仓）全部私有 state 语义被改写**，不可控 | 仅 ssh-guard 一仓，但只修路径、不修权限 |
| 兼容性 | 新增能力，非破坏性；老插件不受影响（G-14 不触发主版本递增） | 新增 env/API，非破坏性；但多一条 env 真源，长期易漂移 | **破坏性**：所有依赖私有 state 语义的插件行为改变 | 不改协议；但对未降权环境「碰巧可读」有隐性依赖 |
| G-31 零侵入 | 不新增安装目录外写入；复用 ADR-0023 §3.5 #3 | 不新增写入，但新增**只读**路径暴露，不扩豁免清单 | 不涉写入，但改语义本身违反「插件私有 state」既有契约 | 不涉写入 |
| ADR-0018 降权 | **契合**：插件保持低权，root 动作经内核代理，权限边界不松动 | 契合（只读暴露不提权），但把账本内容暴露给低权插件，违背最小披露 | 不直接破坏降权，但把内核路径语义交给插件，边界模糊 | **违背**：要么给插件读 root 账本的权限，要么靠不降权「碰巧可读」 |
| 工作量 | 中：内核执行器 + 2 个动作声明 + ssh-guard 改造 + 隔离复验（估 4 张实现卡，见 §5） | 中：多一个 env/API 契约与真源维护，长期成本高于 d | 大：跨 18 仓逐个复核 state 语义 + 发版 + 索引重签 | 小但不闭环：修完仍卡权限硬坎，必然二次返工 |
| 结论 | **采纳**（首选） | **次选保留**：仅当 d 的内核执行器被判定为超出本里程碑预算时启用，且须另开 ADR 评估只读暴露的安全边界 | **否决**：涟漪不可控 + 破坏既有插件契约，代价远超收益 | **否决**：无合法途径 + 0600 权限硬坎，只修路径无法闭环 |

**否决依据补记（G-23 要求逐项写明理由）**：

- **a 被否**：`KORE_STATE_DIR` 是 77 Go 文件 / 18 仓（含文档更多）依赖的插件私有 state 根，task-443 记为 129 文件 / 17 仓；改语义等于让所有插件的 state 位置发生语义漂移，且无法保证每个插件都只读私有文件。**涟漪不可控 = 直接否决**。
- **b 被否**：插件是 `kore-<id>` 低权进程（ADR-0018/0049），内核账本 0600 root；让它读正确内容需要①给权限（违背降权底线）或②复制/硬链接一份（C12 workaround，非产品形态、无过期条件即技术债）。**无合法途径 = 直接否决**。
- **c 次选而非首选**：它比 b 安全（不提权），但仍把「内核账本路径」变成插件可见契约，且 purge_op 的执行仍要回到内核，等于把 d 拆成两半、多一个 env 真源。只在 d 预算不足时启用。
- **d 首选**：一次把读、判、执行收口在内核 root 侧，复用既有账本 / 校验 / 执行出口，插件零权限扩张；与 ADR-0049「内核有 root ≠ 插件有 root」及 ADR-0028「受控写 + 可回滚账本」同构。

## 4. 涟漪与门禁（必答④）

### 4.1 需改哪些仓

| 仓 | 改动内容 | 是否本轮 |
| --- | --- | --- |
| `kore` | 新增通用 ledger-rollback root-action（声明 schema、鉴权、执行器复用 changes.go / filewrite.go）+ 本设计 + ADR-0061 + 协议文档口径（如需要） | 文档本轮；代码后续实现卡 |
| `kore-plugin-ssh-guard` | `hardening.go:148-209` 的 `handleRollbackHardening` 改为 invoke 通用 root-action，不再读 `KORE_STATE_DIR/changes.jsonl`；bump 0.5.1 + CHANGELOG + dist | 否（后续卡） |
| `kore-plugins` | ssh-guard 0.5.1 入索引 + `versions.lock` + 预设同步 + 重签 | 否（后续卡） |

- **G-15 跨仓变更集**：是。三仓必须登记为一个变更集（含各仓 commit / tag 与合并顺序：内核 → ssh-guard → 索引重签），否则不算完成。
- **G-14 版本判定**：新增通用能力属**非破坏性协议扩展**（`requires_kore` 区间 `>=0.1.6 <0.2.0` 已覆盖 0.1.11/0.1.12），**不触发 kore 主版本递增**；建议 kore `0.1.11 → 0.1.12`（patch/feature 口径由 lead 定），ssh-guard `0.5.0 → 0.5.1`。落地前用 `make version-check` 复核 24 仓区间。
- **doc-first**：本设计 + ADR-0061 即为文档先行产物，满足 doc-first；实现卡必须引用本文与 ADR 编号。
- **G-28 UI 双端证据**：**不触发**。本方案只改插件内部调用与内核能力，不改页面 / 视图 / 样式 / 交互 / 文案（按钮名「一键回滚」与提示文案保持）。若实现时变更了任何 UI 文案或交互，则 G-28 立即触发，必须补 PC + 手机截图与产品自评。
- **G-24**：§2.3 的请求 / 响应全部为具名 typed 字段与字符串枚举，无 `any` / `object` / `map[string]any`；实现卡须跑 `grep -rn "map[string]any" --include='*.go' internal/ cmd/`（排除 `_test.go` / `testdata/`）核对。
- **G-31**：不新增安装目录外写入路径；不扩 ADR-0023 §3.5 豁免清单（复用 #3）。

### 4.2 测试计划

1. **内核单测**（后续实现卡）：
   - 账本查询：按调用方 plugin_id 过滤 + 只取最近一条 Reversible 条目 + 不匹配返回 `not_found`。
   - 越权拒绝：请求 `plugin_id` ≠ token 身份 → `E_UNAUTHORIZED` 且不读账本。
   - 失败闭门：purge_op kind 非白名单 / 路径含 `..` / mode 0777 非法 → 拒绝且目标文件不变。
   - 幂等：execute 两次结果一致；`file.remove` 对不存在文件不报错；`file.restore` 重复调用保留备份、mode 守恒（复用 `TestRestorePreservesModeAndContent` 口径，见 `.agents/verify/ledger-mode-fix-verification.md` §2）。
   - 审计：每次 execute 都有 `root.action` 记录 + `changes.jsonl` 新条目 `Reversible=false`。
   - 门禁：`go vet ./...` + `go test -timeout 200s ./...` + `make docs-check` + `make secret-check` + `make version-check` + `bash scripts/thin-shell-check.sh`。
2. **隔离实例真机复验（C12 链去 workaround）**：
   - 起独立 `--config` + 独立 state/run/log（全落 `/tmp`），**不碰 8787 / `.kore-local-*` / 主实例**（G-29）。
   - 去掉 D2 的 workaround：**不硬链接账本到插件目录**，直接走新 root-action 回滚；断言回滚成功、目标 drop-in 内容 / mode 恢复、账本追加回滚记录、审计可查。
   - 说明：D1 的 repack 删键 workaround 属 task-443 另一条轨（D1），不在本卡移除范围；真机报告须明确本轮只去 D2 workaround，D1 workaround 状态如实标注。
   - 复验前用 `stat` 核实目标环境账本 mode 与插件 uid/gid，并把结果写入验收报告（诚实边界 §6）。

## 5. 分阶段落地建议（必答⑤）

本卡只出文档。后续实现建议拆为 **4 张实现卡 + 1 张变更集登记卡**，依赖关系如下：

| # | 卡（建议） | 写域 | 依赖 | 验收要点 |
| --- | --- | --- | --- | --- |
| 1 | 内核通用 ledger-rollback root-action | `kore/pkg/pluginapi/rootaction.go`（声明字段）、`kore/internal/core/privilege/*`、`kore/cmd/kored/changes.go`（或新增独立执行器包）、`kore/internal/core/httpapi/handlers_rootaction.go`、`kore/docs/PLUGIN-PROTOCOL.md`（如需）、单测 | 本设计 + ADR-0061 经 lead 审阅 | §4.2 内核单测全绿；G-01/G-24 零命中；G-15 登记变更集 id |
| 2 | ssh-guard 改调用 + 发版 | `kore-plugin-ssh-guard/hardening.go`、`info.json`、`CHANGELOG.md`、`Makefile`、`dist/`、`manifest.json` | 卡 1 合入且内核 VERSION 覆盖 | 回滚走通用 root-action；`make check` / `make dist` 绿；0.5.1 二进制 sha 复现一致 |
| 3 | 索引入账 + 重签 | `kore-plugins/index/plugins.json`、`versions.lock.json`、`presets/*.json`、签名产物 | 卡 2 | `make store-check` / `make presets-check` / `market-check` / `validate-index.sh` 绿 |
| 4 | 隔离实例真机复验（去 D2 workaround） | `kore/.agents/verify/` 新增报告（只写验收报告） | 卡 1+2+3 | §4.2 真机步骤全过；报告含 `stat`/`id` 实测与 D1 workaround 状态 |
| 5 | 变更集登记与收口 | `kore/.agents/BOARD.md`、`kore/.agents/LOG/DISPATCH.md`、`kore/.agents/LOG/DECISIONS.md` | 卡 1–4 | G-15 变更集行齐备（repo / commit / tag / 顺序）；G-23 决策条目含被否项 |

**写域不相交**：卡 1 只写 `kore` 内核，卡 2 只在 `kore-plugin-ssh-guard`，卡 3 只在 `kore-plugins`，卡 4 只写验收报告，卡 5 只写台账；同层可并行的只有卡 2 与卡 3 的准备阶段（索引正式重签必须等卡 2 的 dist sha 确定）。

## 6. 诚实边界（必答⑥）

1. **代码实证**：§1.1 的 `file:line`、§2.2 的复用出口、§4 的门禁命令均来自本轮只读 grep / read，可复核。证据报告 `.agents/verify/c12-sshd-live-r79.md:211`、`.agents/verify/ledger-mode-fix-verification.md` 是已归档事实。
2. **ADR 原文**：ADR-0018/0028/0049/0060/0023 的判断按原文引用，未替 ADR 增加它没说的结论；尤其 ADR-0049:18「kore 有 root ≠ 插件有 root」、ADR-0060:9-21「受控写机制已验、接线缺口」是方案的直接依据。
3. **推断（明确标注，未经真机验证）**：
   - 「插件读不到 0600 账本」是权限模型推论；**目标环境必须以 `stat` 核实账本 mode、以 `id` 核实插件 uid/gid 后定论**，本设计不把「必然不可读」当跨环境事实。
   - C12 真机用硬链接能读到账本，说明当次验证环境的 uid/gid 关系与「降权后的 kore-<id>」不完全一致；具体原因未在 task-443 中定性，本文只记录现象，不脑补根因。
   - 工作量估算（4 张实现卡）与 0.1.12 / 0.5.1 版本号是规划建议，不是已定事实。
4. **计数口径差异**：task-443 的「129 文件 / 17 仓」与本轮不同口径的「77 Go 文件 / 18 仓」「206 文件 / 20 仓」并列记录；结论只依赖「涟漪大」这一定性判断，不依赖某个精确数字。
5. **不作超越断言**：本设计不宣称与宝塔 / 1Panel 等竞品的对等能力，不宣称「已修复」（代码未写、真机未复验），不宣称 G-28 通过（无 UI 变化即不触发）。
6. **不改他人 dirty / 运行态**：本轮 `git status` 显示 `scripts/usability-pending.txt` 为他人修改、另有大量 `??` 证据与 `dist` 产物，本设计不触碰；不碰 8787 / `.kore-local-*` / 宿主。
