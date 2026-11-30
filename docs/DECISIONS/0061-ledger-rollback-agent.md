> 状态: accepted · 归属: d2-design（task-447，doc-first 方案；设计正文见 [DESIGN-LEDGER-ROLLBACK](../DESIGN-LEDGER-ROLLBACK.md)）· 更新: 2026-11-30 · 里程碑: R52
> ADR 状态: accepted（方案 d「回滚逻辑下沉内核」经 lead 审阅采纳；本 ADR 只登记决策 + 被否选项，不代表实现已完成）· 关联: [0018-privilege-model](./0018-privilege-model.md)、[0028-controlled-file-write](./0028-controlled-file-write.md)、[0049-privilege-direct-execution](./0049-privilege-direct-execution.md)、[0060-sshd-dropin-controlled-write](./0060-sshd-dropin-controlled-write.md)、[0023-zero-intrusion](./0023-zero-intrusion.md)、[G-01/G-24/G-31](../../AGENTS.md)
> 纪律: 本 ADR 只登记「D2 回滚链路修复」的方案裁决与边界。不写生产代码、不改 `validate.go`、不碰运行实例 / 8787 / `.kore-local-*` / 宿主；实现、发版与真机去 workaround 复验属后续卡，未在本 ADR 宣称完成。

# ADR-0061：宿主变更回滚由内核 root 侧代理——低权插件只发通用 root-action 请求

## 1. 背景与问题陈述

C12 隔离容器真机验收报告 `.agents/verify/c12-sshd-live-r79.md:211` 的 D2 行记录：supervisor 注入给插件的 `KORE_STATE_DIR` 是插件私有 state 根（`kore/internal/core/supervisor/start.go:83,100,169`），而内核宿主变更账本在 `<state>/changes.jsonl`；ssh-guard 回滚读 `$KORE_STATE_DIR/changes.jsonl`（`kore-plugin-ssh-guard/hardening.go:155`）拼错路径，真机只能靠「把账本硬链接到插件读取路径」绕过，真实回滚链路在未绕过时是断的。

task-443 分诊把它定性为「路径错 + 权限不匹配」双缺陷。本 ADR 决议修复路线，完整设计、schema、测试计划与诚实边界见 [DESIGN-LEDGER-ROLLBACK](../DESIGN-LEDGER-ROLLBACK.md)。

约束锚点（均为既有实证 / ADR 原文，不重复论证）：

- `KORE_STATE_DIR` 在插件侧是私有 state（内核 7 个 Go 文件 + 18 插件仓共 70 个文件引用；task-443 口径 129 文件 / 17 仓），属刻意设计，不是可随手改的错位。
- 账本由 root 内核以 `0600` 追加（`kore/cmd/kored/changes.go:119`）;插件按 [ADR-0018](./0018-privilege-model.md) / [ADR-0049](./0049-privilege-direct-execution.md) 降权到 `kore-<id>`，不应被授予读内核账本的权限——「`kore 有 root` ≠ `插件有 root`」（ADR-0049:18）。
- [ADR-0060](./0060-sshd-dropin-controlled-write.md) 已确认受控写机制本体可用，缺口在协议 / 插件接线；它否决的「新开端点」「目录授权」「`sshd -t` 当安全门」不在本 ADR 重开。

## 2. 决议：采纳方案 d —— 回滚逻辑下沉内核 root 侧

新增一类**通用** root-action：「按调用方身份查询 / 执行最近一次宿主写入回滚」。

- 动作 id 用 `ledger-rollback-query` / `ledger-rollback-execute`，**不含 sshd / nginx 等业务词**（G-01：内核只认通用能力名与通用动作，不维护业务名词表）。
- 账本读取（`changes.go:117-147`）、`purge_op` 校验（`pkg/pluginapi/rootaction.go:82-111` + `changes.go:193-210`）、`file.restore` / `file.remove` 执行（`changes.go:154-191` → `filewrite.go:506-513`）**全部在内核 root 侧完成**；插件只发 invoke 请求，不读文件、不拿权限。
- 请求 / 响应 schema 全部为具名 typed 字段与字符串枚举（G-24：无 `any` / `object` / `map[string]any`）；`plugin_id` 由 token 身份推导，请求出现且与身份不符即拒绝。
- 权限：query 需 `system:read`，execute 需 `system:admin`——均为既有 6 项特权能力，不新增 capability 名。不可逆 execute 沿用一次性 confirm 令牌。
- 幂等：query 纯读；execute 重复调用不产生二次副作用（`file.remove` 对 `ErrNotExist` 幂等、`file.restore` 备份读后保留不消费、新账本条目 `Reversible=false`）。执行结果记入 `root.action` 审计（bbolt → `GET /api/v1/audit`，ADR-0049:146）并向 `changes.jsonl` 追加一条 `Reversible=false` 的回滚记录。
- 不新增安装目录外写入、不扩 ADR-0023 §3.5 豁免清单——复用其 #3「用户批准的宿主变更」（G-31）。

## 3. 选项对比（多选一，含被否决项与依据）

| 选项 | 描述 | 可行性 / 涟漪 / 兼容 | G-31 / ADR-0018 | 工作量 | 裁决 |
| --- | --- | --- | --- | --- | --- |
| **d** | 回滚下沉内核 root 侧，插件只发通用 root-action | 高 / 3 仓（内核 + ssh-guard + 索引）/ 非破坏性扩展，G-14 不强制主版本递增 | 不增写入路径；插件保持低权 | 中（内核执行器 + 插件改调用 + 索引 + 真机复验，约 4 张实现卡） | **采纳（首选）** |
| **c** | 新增 `KORE_LEDGER_DIR` env 或只读账本 API | 中高 / 3 仓 + 多一条 env 真源 / 非破坏性，但账本内容对低权插件可见 | 不增写入；只读暴露不提权，但违背最小披露 | 中高（比 d 多一个跨仓契约，且 purge 执行仍须回内核） | **次选保留**：仅当 d 超出本里程碑预算时启用，且须另开 ADR 评估只读暴露边界 |
| **a** | 改 `KORE_STATE_DIR` 语义指向内核 `<state>/` | 技术可行 / **77 Go 文件 / 18 仓（含文档 206 文件 / 20 仓）涟漪不可控**（task-443 口径 129 / 17）/ 破坏所有插件私有 state 契约 | 不直接违反降权，但把内核路径语义交给插件，边界模糊 | 大（逐仓复核 + 发版 + 重签） | **否决**：涟漪不可控 + 破坏既有契约 |
| **b** | 只改 ssh-guard 读正确路径 | **低**：无合法途径拿内核 `<state>/`；即使拿到也读不到 0600 root 账本 / 仅 1 仓 / 不闭环 | 要么给权限违背 ADR-0018/0049，要么靠硬链接（C12 workaround，非产品形态） | 小但必然二次返工 | **否决**：无合法途径 + 权限硬坎 |

被否依据补记（G-23 要求）：a 的否决纯粹来自涟漪与契约破坏，不因技术不可行；b 的否决来自权限模型闭环缺失——C12 真机硬链接能过只说明当次环境 uid/gid 关系特殊，不构成产品形态；c 保留为次选是因为它比 b 安全，但仍把内核账本路径变成插件可见契约，且没有减少总工作量。

## 4. 后果（Consequences）

**正面**

- 低权插件零权限扩张即可完成回滚；路径错与权限错一次性同时消除。
- 复用既有账本 / 校验 / 执行出口，不新增提权端点与落盘路径（G-31 / ADR-0023）。
- 能力通用化：任何需要回滚宿主写入的插件都可用，无需内核认识其业务动作名（G-01）。

**代价 / 约束**

- 内核新增一类 root-action 的执行面，须严格限定 selector（调用方身份 + 可选 `target_prefix`）与结构化 `purge_op` 白名单，不得执行任意路径或任意命令。
- 三仓需登记为 G-15 跨仓变更集（合并顺序：内核 → ssh-guard → 索引重签）。
- G-14 判定：新增通用能力属**非破坏性协议扩展**，`requires_kore` 区间 `>=0.1.6 <0.2.0` 已覆盖；**不强制 kore 主版本递增**（建议 0.1.11 → 0.1.12，ssh-guard 0.5.0 → 0.5.1，以落地卡 version-check 为准）。
- G-28：无 UI 变化不触发；若实现变更任何 UI 文案 / 交互则立即触发双端截图与产品自评。
- 本轮不移除 C12 的 D1 repack 删键 workaround（属 task-443 另一轨），真机报告须如实标注其状态。

## 5. 复审条件（触发即重开）

1. 目标环境 `stat` 实测账本 mode 与插件 uid/gid 后，证明插件在降权形态下**可以**合法读账本且安全边界不变——则 b 的那条障碍消失，需重评 b/c。
2. 内核通用回滚执行器被判定超出本里程碑预算——切换到 c 并另开 ADR。
3. 真机去 D2 workaround 复验失败（回滚不恢复 mode / 审计缺失 / 越权命中）——暂停发版，回到实现卡修，不宣称完成。
4. `KORE_STATE_DIR` 语义在其它 ADR 中被正式重定义——本 ADR 的根因 A 失效，需重开评估。

## 6. 诚实边界

- 本 ADR 的「插件读不到 0600 账本」是**权限模型推断**，非本次实测；目标环境须以 `stat` + `id` 核实后定论，不把「必然不可读」当跨环境事实。
- 计数口径差异（task-443 的 129/17 与本轮 77 Go 文件/18 仓、206 文件/20 仓）并列记录，结论只依赖「涟漪大」这一定性判断。
- 本 ADR 复述的 ADR-0018/0028/0049/0060/0023 判断均为原文引用，未替它们增加未声明的结论；不宣称已修复、不宣称真机通过、不宣称与竞品对等。
