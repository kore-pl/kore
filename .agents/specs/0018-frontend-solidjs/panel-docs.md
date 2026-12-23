# 0018 · 面板双端文档同步报告（panel-docs）

> 状态: 已完成 · 里程碑: M5 · 依据 [ADR-0078](../../../docs/DECISIONS/0078-server-management-panel-is-a-plugin.md) §3.4 与 [ADR-0081](../../../docs/DECISIONS/0081-panel-ui-contract.md)
> 执行者: scribe（agent 名 `panel-docs`）· 日期: 2026-12-23 · Timeline: tree `tree-55511702ab6ffe3f`
> 写域: `docs/{PLUGIN-CATALOG,REPOS,ROADMAP,FRONTEND}.md`、`README.md`、`AGENTS.md`（仅计数行）、本报告
> 纪律: 未 commit / push；未碰运行态；未进插件仓 / 索引仓；未改 ADR 正文；未装包。

## 1. 结论

按 G-06 口径把两个面板仓从「规划未建」改为如实状态：**仓库已在本地建立并完成实现，但未进索引、未发版、未推远端**，因此仍属未交付层，不计入已交付的 27 个插件仓 / 22 个产品插件。已交付层的数值全部不变，只把依据从「工作区 27 个目录」改为「索引 27 条」——工作区现有 29 个 `kore-plugin-*` 目录，多出的两个正是面板仓。内核侧端点 84 已在 `AGENTS.md` §6 与 `README.md` 文档导航登记，本次无需再改。

## 2. 改动清单

| 文件 | 改动 |
| --- | --- |
| `docs/PLUGIN-CATALOG.md` §6.0 | 两层计数表：已交付行改为索引口径并补「29 目录 = 27 + 2」；规划行改为「未交付」并写明两仓现状；口径纪律由「未建仓」改为「未进索引 / 未发版」 |
| `docs/REPOS.md` §1 | 新增 `kore-plugin-panel-web` / `kore-plugin-panel-desktop` 两行（定位 / module / 内容 / 发布物 / 开源资产 / CI）与一段状态注记（本地路径、无 tag、无远端） |
| `docs/ROADMAP.md` | 3 处「均未建」改为「本地已建并完成实现，未进索引 / 未发版」；新增 §7.8「面板双端」当前状态与下一步 |
| `docs/FRONTEND.md` §4.8 | 新增「面板前端：主壳与双端面板并存」：panel-web 复用 SolidJS + Vite，panel-desktop 用 Rust + Slint + Material 3，桌面 v1 子集，主壳不删除 |
| `README.md` / `AGENTS.md` | **未改**（见 §4） |

## 3. 计数改动逐条（旧值 → 新值 + 依据）

1. **已交付 · 插件仓**：`27 → 27`（不变）。依据：`kore-plugins/index/plugins.json` 的 `plugins` 数组实测 **27 条**；面板两仓不在索引。
2. **已交付 · 产品插件**：`22 → 22`（不变）；**生产级 / 基础级**：`19 / 3 → 19 / 3`（不变）。依据：22 = 19 + 3（`PLUGIN-CATALOG` §6.1），不含 4 个支撑件（`echo` / `terminal` / `process` / `discover`）与 `network`。
3. **已交付 · 依据表述**：`../kore-plugin-* 27 个目录` → `索引 27 条；工作区 29 个目录 = 27 已交付 + 2 面板仓`。依据：`ls ../kore-plugin-*` 实测 29 个目录，`git -C ../kore-plugin-panel-{web,desktop} remote` 为空、`git tag` 为空。
4. **规划层数值**：`29 / 24 / 19 / 3 → 29 / 24 / 19 / 3`（目标值不变，标注「目标」）。依据：目标 = 已交付 27 + 面板两仓；产品目标 24 = 22 + 2。
5. **规划层状态**：`规划（未建仓）→ 规划（未交付）`；`两仓均未建：无目录、无 tag、无索引条目 → 两仓本地已建并完成实现（main 分支，无 tag、无远端），未进索引、未发版、未推远端`。依据：两仓目录与 `main` 分支存在；`kore-plugins/index/plugins.json`、`versions.lock.json`、`presets/` 均无 panel 条目；`panel-web` 有本地 `dist/panel-web-0.1.0.tar.gz`，`panel-desktop` 无 dist。
6. **ROADMAP 状态**：3 处 `均未建 / 未建 → 本地已建并完成实现（未进索引 / 未发版）`；新增 §7.8 记录 S5 索引、打包发版、G-28 下一步。
7. **REPOS 仓库数表述**：不新增计数，只加两条目录行；注记明确「不计入已交付的 27 个插件仓」。

## 4. README / AGENTS 为什么未改

- `README.md` 与 `AGENTS.md` 的已交付口径是 27 个插件仓 / 22 个产品插件，与本次两层计数一致，没有数字需要变。
- 端点 **84** 已在 `AGENTS.md` §6（`docs/CORE.md` 行）与 `README.md` 文档导航写明，本次不重复改。
- 按 `PLUGIN-CATALOG` §6.0 口径，未发版的面板仓不得进入 README / 商店首屏 / 安装器三处文案，故 README 不加面板条目。

## 5. 自检（`bash scripts/docs-check.sh`，在 `kore/` 内执行）

```text
[PASS] 必需文件齐全：16 项 + docs/DECISIONS 73 篇
[PASS] 全部 233 份文档元信息合规
[PASS] 检查 2120 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）
[PASS] 占位词密度合规（全部 ≤ 2 次）
[WARN] 行数越界 15 份（WARN，不阻断）
[PASS] 关键口径 '8 MiB' / 'kore.plugin.v1' / '/run/kore' 覆盖达标

docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
exit code: 0
```

- 行数 WARN 是既有的 15 份超 400 行文档，其中 `docs/FRONTEND.md` 由 407 行增至 420 行（新增 §4.8），仍是 WARN、不阻断。
- 本报告尚未 `git add`，属 docs-check 打印的「未跟踪草稿」，不参与本轮校验；入库后自动进入同一判据。

## 6. 边界

- 未改任何 `.go` / `web/**` / 索引仓 / 插件仓 / 运行态配置。
- 未改 ADR 正文（ADR-0081 的实施记录由其它任务卡追加）。
- 未 commit / push。
