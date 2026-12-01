# monitor ADR-0072 链接修复验收（task-150）

> 状态: 已提交（`kore` `2a18aa6`）· 日期: 2026-12-01 · 执行: agent `monitor-link`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore`（写域：`.agents/verify/monitor-real.md`、本报告）
> 依据: task-150 任务卡——只改 `.agents/verify/monitor-real.md:5` 的 ADR-0072 链接；验收 `bash scripts/docs-check.sh` exit 0；不 push / 不 amend / 不 `git add .`

## 0. 结论

- 单行修复：`../docs/...` → `../../docs/...`；目标实体 `docs/DECISIONS/0072-fault-gate-b.md`（14975 B）真实存在且可达。
- `bash scripts/docs-check.sh` 复跑 **exit 0**：1752 条相对链接全部可达、断链 **0**（修复前断链 1 条、exit 1）。
- 修复提交只含 `.agents/verify/monitor-real.md` 1 个文件（1 insertion / 1 deletion）；未 push、未 amend、未 `git add .`。

## 1. before / after

| 项 | 修复前 | 修复后 |
| --- | --- | --- |
| 位置 | `.agents/verify/monitor-real.md:5` | 同左（行号不变） |
| 链接目标 | `../docs/DECISIONS/0072-fault-gate-b.md` | `../../docs/DECISIONS/0072-fault-gate-b.md` |
| 解析结果 | `.agents/docs/DECISIONS/0072-fault-gate-b.md`（不存在 → 断链） | `docs/DECISIONS/0072-fault-gate-b.md`（存在，14975 B） |
| docs-check 3/6 | `[FAIL] 相对链接断链 1 条（共检查 1752 条…）` | `[PASS] 检查 1752 条相对链接，全部可达` |
| docs-check 退出码 | **1**（`4 pass, 1 warn, 1 fail`） | **0**（`5 pass, 1 warn, 0 fail`） |

根因：该文件位于 `.agents/verify/`，相对 `docs/` 需退两层（`.agents/verify` → `.agents` → 仓根）；原链接只退一层，落在 `.agents/docs/`。

## 2. 改动 diff（`git show 2a18aa6`）

```diff
diff --git a/.agents/verify/monitor-real.md b/.agents/verify/monitor-real.md
--- a/.agents/verify/monitor-real.md
+++ b/.agents/verify/monitor-real.md
@@ -2,7 +2,7 @@
 
 > 状态: 已提交（`kore-plugin-monitor` `dada66f`）· 日期: 2026-12-01 · 执行: agent `monitor-real`
 > 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-monitor`（只改 `tests/fault/**`）
-> 依据: [ADR-0072](../docs/DECISIONS/0072-fault-gate-b.md) §1.1 d / §6、`docs/PLUGIN-CATALOG.md:90` 四类口径、`scripts/fault-synthetic-pending.txt` 的 monitor 行
+> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 d / §6、`docs/PLUGIN-CATALOG.md:90` 四类口径、`scripts/fault-synthetic-pending.txt` 的 monitor 行
 > 环境: Linux `7.0.0-44-generic` · systemd 259（用户会话可达，`XDG_RUNTIME_DIR` / `DBUS_SESSION_BUS_ADDRESS` 齐）· cgroup v2 · Go 1.26.8 · `unshare -rm` + 64 KiB tmpfs 可用 · python3 可用
 
 ## 0. 结论
```

`git show --stat 2a18aa6`：`1 file changed, 1 insertion(+), 1 deletion(-)`，仅 `.agents/verify/monitor-real.md`。

## 3. docs-check 输出与退出码

### 3.1 修复前（基线，节选；同一命令 exit 1）

```text
-- 3/6 相对链接可达性（文档 + 冻结证据） --
[FAIL] 相对链接断链 1 条（共检查 1752 条；兄弟仓缺失豁免 0 条）
       断链: .agents/verify/monitor-real.md → ../docs/DECISIONS/0072-fault-gate-b.md

docs-check: 4 pass, 1 warn, 1 fail
结果: 门禁未通过（1 FAIL）
EXIT=1
```

### 3.2 修复后（全文；exit 0）

```text
[INFO] 已排除 .agents/verify/（冻结证据，按证据规范而非文档模板）
[INFO] 文档计数: 144 份（docs/**.md + .agents/**.md，不含 verify）· 证据计数: 623 份（.agents/verify/，仅参与链接检查）

-- 1/6 必需文件 --
[PASS] 必需文件齐全：16 项 + docs/DECISIONS 63 篇

-- 2/6 元信息（前 5 行含 '> 状态:' 且含 '里程碑: M0–M5 / R<序号>'） --
[PASS] 全部 144 份文档元信息合规

-- 3/6 相对链接可达性（文档 + 冻结证据） --
[PASS] 检查 1752 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）

-- 4/6 占位词（每份文档 TODO / 待补充 / 待定 合计 ≤ 2 次） --
[PASS] 占位词密度合规（全部 ≤ 2 次）

-- 5/6 行数（docs/*.md 期望 100-400；MILESTONE-M0.md 放宽到 60-400；豁免逐条登记并打印理由） --
[EXEMPT] docs/PLUGIN-PROTOCOL.md:611 行（登记区间 100-400，文档判据 100-400）— 理由: 真源类（插件协议 kore.plugin.v1）：§3.1 是 info.json 必填字段的唯一真源（AGENTS.md G-17 与 scripts/store-check.sh 均按节号引用），§4–§17 的帧格式 / 握手 / 状态机 / 错误码 / 事件类型互相引用，拆分会切断跨节不变量；AGENTS.md §7 明文允许真源类（协议/规格/append 型台账）超长
[EXEMPT] docs/SIGNING-KEY-SOP.md:88 行（登记区间 100-400，文档判据 100-400）— 理由: 下限豁免（SOP 类）：§1–§7 已覆盖生成 / 备份 / 日常重签 / 轮换 / 泄漏应急 / 复核周期 / 机制自测，命令可直接执行；88 行低于 100 下限是信息密度高而非内容缺失，为凑下限加行即注水
[WARN] 行数越界 11 份（WARN，不阻断）
       行数越界: docs/CORE.md:455（期望 100-400）
       行数越界: docs/DATA-MODEL.md:444（期望 100-400）
       行数越界: docs/DESIGN-REDUCTION.md:461（期望 100-400）
       行数越界: docs/DETAIL.de.md:58（期望 100-400）
       行数越界: docs/DETAIL.en.md:58（期望 100-400）
       行数越界: docs/DETAIL.es.md:58（期望 100-400）
       行数越界: docs/DETAIL.fr.md:58（期望 100-400）
       行数越界: docs/DETAIL.md:58（期望 100-400）
       行数越界: docs/DETAIL.pt.md:58（期望 100-400）
       行数越界: docs/DETAIL.ru.md:58（期望 100-400）
       行数越界: docs/SECURITY.md:550（期望 100-400）

-- 6/6 关键口径（docs/ 内每项至少 2 个文件命中） --
[PASS] 关键口径 '8 MiB' / 'kore.plugin.v1' / '/run/kore' 覆盖达标

docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
```

退出码：**0**。唯一 WARN 是 `docs/*.md` 行数越界 11 份（存量，门禁明文 WARN 不阻断），与本次改动无关。

本报告落盘后复跑（证据计数 624 份）：仍为 `5 pass, 1 warn, 0 fail`、1752 条链接 0 断链、exit 0。

## 4. Commit SHA

- 链接修复提交：**`2a18aa6a2bf14fa9fae7b390d0ed40f3760ec6fc`**（短 sha `2a18aa6`）
  `[agent:monitor-link] fix(agents): monitor-real ADR-0072 链接补一层相对路径`
  1 file changed, 1 insertion(+), 1 deletion(-)。
- 本报告另以 `[agent:monitor-link]` 单独提交（报告无法自引用自身 sha；修复提交已可独立核对）。
- 未 push、未 amend、未 `git add .`；两个文件均逐个精确路径提交。

## 5. 范围核对

- `git show --stat 2a18aa6` 仅 `.agents/verify/monitor-real.md`；其余 129 行逐字未动（diff 只有 1 行替换）。
- 未改 `scripts/docs-check.sh`、未改 `docs/DECISIONS/0072-fault-gate-b.md`（只读引用）。
- 工作区其它 untracked 文件（dist/、data/、他人验收报告等）属并行任务，未纳入本次任何提交。
