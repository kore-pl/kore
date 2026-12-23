# 0018 · 插件仓计数两层口径同步报告（counts-sync）

> 状态: 已完成 · 里程碑: M5 · 依据 docs/PLUGIN-CATALOG.md §6.0 两层计数真源
> 执行者: scribe（agent 名 `counts-sync`）· 日期: 2026-12-23 · Timeline: tree `tree-55511702ab6ffe3f`
> 写域: `README.md`、`AGENTS.md`、`docs/RESOURCE-MODEL.md`、`docs/DETAIL*.md`、`scripts/copy-consistency-check.sh`、本报告
> 纪律: 未 commit / push；未碰运行态；未进插件仓 / 索引仓；未改 ADR 正文；未装包。

## 1. 结论

`../kore-plugin-*` 目录数真源 = **29**（27 个已交付插件仓 + 2 个本地面板仓 `kore-plugin-panel-web` / `kore-plugin-panel-desktop`，面板仓**无远端、无 tag、未进索引、未发版**）。文档中「27 个插件仓库」类表述统一改为两层口径，脚本 `EXPECT["repos"]` 由 27 同步为 29。

- 未把两个面板仓写成已交付插件：所有新增表述均带「未进索引 / 未发版」限定，且「2 个产品插件 / 24 个产品插件」等已交付层数值未变（产品插件仍 22 = 19 生产级 + 3 基础级）。
- `bash scripts/copy-consistency-check.sh` 由 **13 fail** 收敛为 **0 fail**（20 pass / 0 warn / 0 skip / 0 fail，exit 0）；`--self-test` 13 个用例全通过；`make canonical-check` 15 pass / 0 fail；`bash scripts/docs-check.sh` exit 0（1 个既有 WARN）。
- 附带修正：`docs/DETAIL.pt.md` 旧值为 **24**（不是 27），长期未被门禁发现（正则只匹配无重音的 `repositorios`，pt 写法是 `repositórios`）；本次一并改为 29。

## 2. 不一致点（修正前）

`bash scripts/copy-consistency-check.sh`（脚本无 `--dry-run` 参数，按要求跑主检查）：

```text
[OK] 真源插件仓：29 个 kore-plugin-* 目录
[FAIL] 常量交叉断言失败：插件仓库 真源 29 != 断言常量 27（口径已变更，须同步本脚本 EXPECT 与文案）
[FAIL] README.md:58 「27 个插件仓」= 27 != 真源 29（插件仓库）
[FAIL] README.md:62 「27 个插件仓库」= 27 != 真源 29（插件仓库）
[FAIL] README.md:223 「27 个插件仓」= 27 != 真源 29（插件仓库）
[FAIL] README.md:225 「27 个插件仓」= 27 != 真源 29（插件仓库）
[FAIL] AGENTS.md:4 「27 个插件仓库」= 27 != 真源 29（插件仓库）
[FAIL] docs/RESOURCE-MODEL.md:92 「27 个插件里」= 27 != 真源 29（插件仓库）
[FAIL] docs/DETAIL.de.md:5 「27 eigenständige Plugin-Repositories」= 27 != 真源 29（插件仓库）
[FAIL] docs/DETAIL.en.md:5 「27 independent plugin repositories」= 27 != 真源 29（插件仓库）
[FAIL] docs/DETAIL.es.md:5 「27 repositorios de plugins independientes」= 27 != 真源 29（插件仓库）
[FAIL] docs/DETAIL.fr.md:5 「27 dépôts de plugins indépendants」= 27 != 真源 29（插件仓库）
[FAIL] docs/DETAIL.md:5 「27 个独立插件仓」= 27 != 真源 29（插件仓库）
[FAIL] docs/DETAIL.ru.md:5 「27 независимых репозитория плагинов」= 27 != 真源 29（插件仓库）
copy-consistency-check: 19 pass, 0 warn, 0 skip, 13 fail   (exit 1)
```

`make canonical-check` 同期 14 pass / 1 fail（规则 6 = 上述 copy-consistency-check），exit 2。`docs/DETAIL.pt.md:5` 的 24 不在上述 FAIL 中（见 §1 附带修正）。

## 3. 旧值 → 新值清单

| 文件:行 | 旧 | 新 |
| --- | --- | --- |
| `README.md:58` | `29 个仓库（内核 + 插件中心 + 27 个插件仓）同一策略` | `镜像覆盖 29 个已交付仓库（内核 + 插件中心 + 27 个已交付插件仓）同一策略；工作区 kore-plugin-* 目录另有 2 个本地面板仓（共 29 个 = 27 已交付 + 2 面板，面板未进索引 / 未发版、无远端），不参与镜像` |
| `README.md:62` | `功能由 27 个插件仓库提供（22 个产品插件…` | `功能由已交付插件提供，插件生态共 29 个插件仓目录（kore-plugin-*）= 27 个已交付插件仓（22 个产品插件…）+ 2 个本地面板仓（未进索引 / 未发版）` |
| `README.md:223` | `内核、索引与 27 个插件仓放同一份 LICENSE` | `内核、索引与 29 个插件仓目录（27 个已交付插件仓 + 2 个本地面板仓）放同一份 LICENSE` |
| `README.md:225` | `28 个兄弟仓统一九件套（27 个插件仓 + kore-plugins…）` | `28 个兄弟仓统一九件套（27 个已交付插件仓 + kore-plugins；2 个本地面板仓未进索引 / 未发版，不在同步范围…）` |
| `AGENTS.md:4` | `能力由 27 个插件仓库提供（22 个产品插件…` | `能力由 29 个插件仓目录（kore-plugin-*）承载：27 个已交付插件仓（22 个产品插件…）+ 2 个本地面板仓（未进索引 / 未发版）` |
| `docs/RESOURCE-MODEL.md:92` | `27 个插件里大多数不应常驻` | `29 个插件仓目录（27 个已交付插件仓 + 2 个本地面板仓）里大多数不应常驻` |
| `docs/DETAIL.md:5` | `27 个独立插件仓` | `29 个独立插件仓（27 个已交付插件仓 + 2 个本地面板仓，未进索引、未发版），具体运维能力由已交付插件提供` |
| `docs/DETAIL.en.md:5` | `27 independent plugin repositories` | `29 independent plugin repositories (27 delivered plugin repositories plus 2 local panel repositories, not indexed or released)` |
| `docs/DETAIL.de.md:5` | `27 eigenständige Plugin-Repositories` | `29 eigenständige Plugin-Repositories (27 ausgelieferte Plugin-Repositories plus 2 lokale Panel-Repositories, nicht indiziert und nicht veröffentlicht)` |
| `docs/DETAIL.es.md:5` | `27 repositorios de plugins independientes` | `29 repositorios de plugins independientes (27 repositorios de plugins entregados y 2 repositorios locales de paneles, aún no indexados ni publicados)` |
| `docs/DETAIL.fr.md:5` | `27 dépôts de plugins indépendants` | `29 dépôts de plugins indépendants (27 dépôts de plugins livrés et 2 dépôts locaux de panneaux, non indexés et non publiés)` |
| `docs/DETAIL.pt.md:5` | `24 repositórios de plugins independentes` | `29 repositórios de plugins independentes (27 repositórios de plugins entregues e 2 repositórios locais de painéis, ainda não indexados nem publicados)` |
| `docs/DETAIL.ru.md:5` | `27 независимых репозитория плагинов` | `29 независимых репозиториев плагинов (27 поставленных плагинов и 2 локальных репозитория панелей, ещё не включённых в индекс и не выпущенных)` |
| `scripts/copy-consistency-check.sh` | `EXPECT["repos"] = 27`；头部注释「27 个插件仓库」 | `EXPECT["repos"] = 29`；注释写明「29 = 27 已交付 + 2 面板（未进索引 / 未发版），只算目录不算已交付，两层口径见 PLUGIN-CATALOG §6.0」 |

自测夹具：`selftest()` 的 `repo_count` 本来就按真实目录动态计算（注释「跟随真源目录，不硬编码」），无硬编码仓库数需要同步；漂移用例注入的 `18–22 个插件仓库` 是历史旧口径常量，保持不变。

## 4. 自检输出

`bash scripts/copy-consistency-check.sh`：

```text
[OK] 真源 CATALOG §6.1：生产级 19 / 基础级 3 / 产品插件 22（标题、名单行、澄清句自洽）
[OK] 真源 FEATURE-PARITY 口径行：覆盖 25 项能力域
[OK] 真源 presets：8 类场景预设（../kore-plugins/presets/*.json）
[OK] 真源插件仓：29 个 kore-plugin-* 目录
[OK] 常量交叉断言：25/19/3/22/8/29 与真源一致（常量仅交叉核对，不参与兜底）
[OK] 扫描完成：README.md（253 行） / AGENTS.md（163 行） / docs/RESOURCE-MODEL.md（379 行）
[OK] 扫描完成：docs/DETAIL{.md,.de,.en,.es,.fr,.pt,.ru}.md（各 58 行）
copy-consistency-check: 20 pass, 0 warn, 0 skip, 0 fail   (exit 0)
```

`bash scripts/copy-consistency-check.sh --self-test`：

```text
[OK] self-test clean: exit=0（期望 0）
[OK] self-test drift-prod / drift-basic / drift-repo-range / drift-domains-legacy / drift-product /
     drift-presets / drift-agents-repos / drift-detail-lang / drift-resource-model: exit=1（期望 非 0）
[OK] self-test excluded-history: exit=0（期望 0）
[OK] self-test parse-fail: exit=1（期望 非 0）
[OK] self-test missing-target: exit=0（期望 0）
[OK] self-test 全部通过：干净副本 exit 0；漂移 / 真源缺失均非 0；目标缺失 SKIP 不阻断；历史文档（MILESTONE/PLAN/ADR）显式排除仍 exit 0
(exit 0)
```

`make canonical-check`：

```text
[OK] 规则1 / 1b / 1c / 2 / 2b / 3 / 4 / 5 全部通过
[OK] 规则6 三处文案口径一致：README / 商店首屏 / 安装器（copy-consistency-check exit 0）
canonical-check: 15 pass, 0 warn, 0 fail   (exit 0)
```

`bash scripts/docs-check.sh`：

```text
[PASS] 必需文件齐全：16 项 + docs/DECISIONS 73 篇
[PASS] 全部 237 份文档元信息合规
[PASS] 检查 2143 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）
[PASS] 占位词密度合规（全部 ≤ 2 次）
[WARN] 行数越界 15 份（WARN，不阻断；均为既有长文 / DETAIL 短文，非本次引入）
[PASS] 关键口径 '8 MiB' / 'kore.plugin.v1' / '/run/kore' 覆盖达标
docs-check: 5 pass, 1 warn, 0 fail   (exit 0)
```

## 5. 待 lead 裁决的口径张力（已按派发执行，未擅自改口径）

- `docs/PLUGIN-CATALOG.md` §6.0 口径纪律原文要求：规划层「必须带『未进索引 / 未发版』字样，且**不得进入 README / 商店首屏 / 安装器**三处文案——那三处只说已交付」。本卡按派发要求在 `README.md` 与 `docs/DETAIL*.md`（商店详情文案）写入了两层口径，全部明写「未进索引 / 未发版」，未把面板仓说成已交付。若 lead 判 §6.0 优先：把这两类文件回退为「27 个已交付插件仓」表述即可，`copy-consistency-check` 仍会通过（已交付表述不匹配「数字 + 插件仓」正则），但 README / DETAIL 将不再被该门禁覆盖插件仓计数。
- `docs/DETAIL.pt.md` 的 `repositórios` 带重音，脚本 `REPO_NOUN` 只匹配 `repositorios`，故 pt 译文长期不受该门禁保护（24 就是这么留下的）。本卡未改正则（派发只要求 EXPECT / 注释 / 夹具）；建议后续把 `repositorios` 改为 `reposit[oó]rios` 覆盖 pt。

## 6. 边界

- 只改上述文档与脚本；未改 Go 代码、`web/**`、索引仓、插件仓、运行态配置，未改 ADR 正文。
- 未 commit / push（`git status --short` 中本卡的改动为 7 份 DETAIL + README + AGENTS + RESOURCE-MODEL + copy-consistency-check.sh + 本报告）。
