# G08 三处文案口径一致 · 可执行门禁与校正（task-21）

> 日期：2026-11-30 · 执行者：`g08-copy`（implementer）· 类型：门禁新增 + 文案校正（G-06 / G-08）
> 实现提交：`ec1dbac93afe4f2e2bd65a4ff10ee7d68bb599a9`（首行 `[agent:g08-copy] feat(gates): ...`）
> 结论：**PASS**——四道验收命令退出码全 0；自测证明漂移 / 真源缺失必红、目标缺失只 SKIP；canonical 第 5 段已聚合该门禁。

## 0. 交付物

| 文件 | 变更 |
| --- | --- |
| `scripts/copy-consistency-check.sh` | 新增（755）：真源解析 + 目标扫描 + `--self-test` + `--root` 夹具入口 |
| `scripts/canonical-check.sh` | 末尾新增「规则6」调用子脚本，明细缩进打印、`bad()` 聚合失败、汇总计数不被冲掉 |
| `README.md` | `:62` 18–22 → 24 并写清构成；`:205` 22 个插件 → 24 个插件 |
| `.agents/verify/g08-copy-check.md` | 本报告 |

## 1. 真源解析（只读，fail-closed）

门禁每次都从真源解析，解析失败即 FAIL 并点名文档，**不使用硬编码兜底**；`EXPECT = {22,17,3,20,8,24}` 仅做交叉断言。

| 真源 | 解析方式 | 解析值 | 独立复核命令与结果 |
| --- | --- | --- | --- |
| `docs/PLUGIN-CATALOG.md` §6.1 生产级名单 | 取 `**生产级**` 行第 3 列（插件列）数 id | 17 | `awk -F'\|' '/\*\*生产级\*\*/ {print $4}' docs/PLUGIN-CATALOG.md \| grep -o '`[a-z][a-z0-9-]*`' \| wc -l` → **17** |
| 同上 基础级名单 | 取 `**基础级**` 行第 3 列数 id | 3 | 同法 → **3** |
| 同上 §6.1 标题 | `（17 生产级 / 3 基础级）` 与名单行、数量列互校 | 17 / 3 | `grep -m1 '^### 6.1'` → `### 6.1 深度等级（17 生产级 / 3 基础级）` |
| 同上口径澄清句 | `17/3 统计只数 N 个产品插件` | 20 = 17 + 3 | 句内 `20 个产品插件` 与名单行相加自洽 |
| `docs/FEATURE-PARITY.md` 口径行 | `覆盖 N 项能力域` + 分项 `19+3` 自洽 | 22 | `grep -m1 '项能力域'` → `**覆盖 22 项能力域：19 项由生产级插件承载 / 3 项由基础级插件承载…**` |
| `../kore-plugins/presets/*.json` | glob 计数 + 每个 JSON 可解析且有 `id` | 8 | `ls ../kore-plugins/presets/*.json \| wc -l` → **8** |
| `../kore-plugin-*` 仓 | 目录 glob 计数 | 24 | `ls -d ../kore-plugin-* \| wc -l` → **24** |

门禁自述输出：

```text
[OK] 真源 CATALOG §6.1：生产级 17 / 基础级 3 / 产品插件 20（标题、名单行、澄清句自洽）
[OK] 真源 FEATURE-PARITY 口径行：覆盖 22 项能力域
[OK] 真源 presets：8 类场景预设（../kore-plugins/presets/*.json）
[OK] 真源插件仓：24 个 kore-plugin-* 目录
[OK] 常量交叉断言：22/17/3/20/8/24 与真源一致（常量仅交叉核对，不参与兜底）
```

fail-closed 反例（临时夹具删除 FEATURE-PARITY，退出码 1）：

```text
[FAIL] 真源解析失败：docs/FEATURE-PARITY.md 不存在（…/kore/docs/FEATURE-PARITY.md）（fail-closed，不使用硬编码兜底）
copy-consistency-check: 0 pass, 0 warn, 0 skip, 1 fail
```

## 2. 扫描目标与命中

扫描目标 8 份（`web/store.js` 1314 行 / `plugins-view.js` 1299 行 / market 109 行 / 4 份 install 脚本均逐行扫描）：

| 目标 | 修正前命中 | 修正后 |
| --- | --- | --- |
| `README.md` | `:62 「18–22 个插件仓库」区间端点必须都等于真源 24` → **FAIL** | `:62` 24 个插件仓库（20 个产品插件：17 项生产级 + 3 项基础级；另有 echo 验证件与 terminal/process/discover 3 个通用能力插件）；`:63` 8 类场景预设；`:65` 22 项能力域 / 17 项生产级 / 3 项基础级；`:205` 24 个插件全装——全绿 |
| `web/store.js` | 无数字口径（仅「场景预设」标题与等级标签；预设数为运行时 `S.presets.length` 动态派生） | 扫描 1314 行，0 命中 |
| `web/plugins-view.js` | 仅 `DEPTH_LABELS` 文本标签，无数字口径 | 扫描 1299 行，0 命中 |
| `../kore-plugins/market/index.html` | 仅按 `depth_level` 渲染标签，无数字口径 | 扫描 109 行，0 命中 |
| `scripts/install-polkit-rule.sh` / `install-root-once.sh` / `install-service.sh` / `install.sh` | 无计数口径（`0022` 是 umask，不误报） | 251 / 657 / 127 / 291 行，0 命中 |

修正前真实失败原文（未修 README 时）：

```text
[FAIL] README.md:62 「18–22 个插件仓库」区间端点必须都等于真源 24（插件仓库）
copy-consistency-check: 13 pass, 1 warn, 0 skip, 1 fail
```

门禁覆盖的表述类：`N 项能力域` / `N 项生产级` / `N 项基础级` / `N 个产品插件` / `N 类场景预设` / `N–M 个插件仓库`（含 `N 个插件仓` 简称）；旧口径按值比对即红并给 `file:line`。

## 3. 自测：证明「漂移会红」

`bash scripts/copy-consistency-check.sh --self-test`（临时目录复制真源与目标，10 个用例，退出码 0）：

| 用例 | 注入 | 期望 | 实测 |
| --- | --- | --- | --- |
| clean | 无（干净副本） | exit 0 | **exit=0** |
| drift-prod | README 加「12 项生产级」 | 非 0 | **exit=1** |
| drift-basic | README 加「8 项基础级」 | 非 0 | **exit=1** |
| drift-repo-range | README 加「18–22 个插件仓库」 | 非 0 | **exit=1** |
| drift-domains-legacy | README 加「22 项能力域——12 项生产级」 | 非 0 | **exit=1** |
| drift-product | README 加「23 个产品插件」 | 非 0 | **exit=1** |
| drift-presets | README 加「9 类场景预设」 | 非 0 | **exit=1** |
| drift-store | store.js 加「22 项能力域——12 项生产级」 | 非 0 | **exit=1**（证明非 README 目标也扫） |
| parse-fail | 删 docs/FEATURE-PARITY.md | 非 0 | **exit=1** |
| missing-target | 删 web/store.js | 0 + SKIP | **exit=0，[SKIP] 目标缺失：web/store.js** |

多旧口径同行为例（临时夹具一次注入三处，退出码 1，逐项 `file:line`）：

```text
[FAIL] README.md:255 「18–22 个插件仓库」区间端点必须都等于真源 24（插件仓库）
[FAIL] README.md:255 「12 项生产级」= 12 != 真源 17（生产级）
[FAIL] README.md:255 「8 项基础级」= 8 != 真源 3（基础级）
```

canonical 聚合反例（隔离副本，不碰共享工作区）：干净副本 `exit=0 / canonical-check: 15 pass, 0 warn, 0 fail`；README 注入「12 项生产级」后 `exit=1`，且同时出现：

```text
[FAIL] 规则6 三处文案口径不一致（copy-consistency-check exit 1）
canonical-check: 14 pass, 0 warn, 1 fail
```

即：子脚本红 → canonical 红；canonical 自己的 pass/warn/fail 汇总仍是本脚本计数，未被冲掉。

## 4. 验收命令与退出码

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/copy-consistency-check.sh` | **0** | `copy-consistency-check: 13 pass, 0 warn, 0 skip, 0 fail` |
| `bash scripts/copy-consistency-check.sh --self-test` | **0** | `[OK] self-test 全部通过：干净副本 exit 0；漂移 / 真源缺失均非 0；目标缺失 SKIP 不阻断` |
| `bash scripts/canonical-check.sh` | **0** | `[OK] 规则6 三处文案口径一致：README / 商店首屏 / 安装器（copy-consistency-check exit 0）`；`canonical-check: 15 pass, 0 warn, 0 fail` |
| `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`（1 WARN 为存量 11 份文档超长，非本卡引入） |

## 5. 提交与写域

| 项 | 值 |
| --- | --- |
| 实现提交 | `ec1dbac93afe4f2e2bd65a4ff10ee7d68bb599a9` |
| 提交首行 | `[agent:g08-copy] feat(gates): G08 三处文案口径一致性门禁（真源解析 + 漂移自测 + canonical 第 5 段聚合）` |
| 变更文件 | `README.md` / `scripts/canonical-check.sh` / `scripts/copy-consistency-check.sh`（`git show --stat`：3 files changed, 599 insertions(+), 2 deletions(-)） |
| 本报告提交 | 紧随实现提交的 `docs(verify)` 提交（`git log -1 -- .agents/verify/g08-copy-check.md`） |

边界核对：

- `docs/PLUGIN-CATALOG.md`、`docs/FEATURE-PARITY.md` **零改动**（只读解析）；`../kore-plugins`（索引仓）**零改动**；未改任何代码逻辑。
- 未 push、未 amend、未 `git add .`；提交按精确路径落盘，未夹带工作区其他 agent 的 Go 改动（`cmd/kored/install*.go` 等保持未提交）。
- 扫描目标缺失只 `SKIP` 计数并打印路径（自测 `missing-target` 用例证明 exit 0 不阻断），不会静默全绿。

## 6. 遗留观察（不在本卡写域，建议后续卡片处理）

1. `AGENTS.md:1` 仍有「18–22 个插件仓库」旧口径——该文件不在本卡扫描目标（README / store / plugins-view / market / install*.sh），未改；建议同步为 24 并纳入下一版扫描目标。
2. `web/settings.js:43` 的「24 个插件仓库（23 产品 + echo 验证件）」用的是另一种「产品」口径（把 `terminal` / `process` / `discover` 计入产品），与 CATALOG「20 个产品插件」术语不一致——同为非本卡扫描目标，建议统一术语后再纳入门禁。
