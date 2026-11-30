# 索引 waf `requires_kore` 对齐（index-fix）

> 执行者：`index-fix`（发布侧执行 agent）· 时间 2026-11-30 20:07–20:13 +08 · 任务 `task-38`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`；索引仓 `kore-plugins`（起始 HEAD `6430111`）
> 写域：`kore-plugins/index/plugins.json`、`index/plugins.json.sig`、`market/plugins.js`、`kore/.agents/verify/index-fix.md`
> 口径：只改 waf 条目的 `requires_kore` 一个字段；未 push、未 amend、未 `git add .`、未动其它索引条目与 `versions.lock.json`。

## 1. 前值 / 后值

| 位置 | 前 | 后 |
| --- | --- | --- |
| `kore-plugins/index/plugins.json` waf@0.7.2 | `">=0.1.0 <0.2.0"` | `">=0.1.14 <0.2.0"` |
| `kore-plugin-waf/info.json`（对照源，未改） | `">=0.1.14 <0.2.0"` | `">=0.1.14 <0.2.0"` |

- 依据：`kore/docs/DATA-MODEL.md:172`（索引仓库用同一 `requires_kore` 做兼容过滤）+ `kore/.agents/verify/round2-final-gate.md` §7 P1-2。
- `git diff -- index/plugins.json` 仅 1 行：`-">=0.1.0 <0.2.0"` → `+">=0.1.14 <0.2.0"`；`version` / `sha256` / `size_bytes` / `download_url` 等其余字段零改动；`versions.lock.json` 未动（同版本仅修正兼容区间，不改变账本版本→sha 映射）。

## 2. 索引仓门禁（`kore-plugins`，命令 + 退出码）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh` | 0 | 生成 `market/plugins.js`：24 个插件（3805 字节），六字段齐全、无外链 |
| 2 | `bash scripts/sign-index.sh` | 0 | 长期密钥重签 `index/plugins.json` → `index/plugins.json.sig`（公钥常量不变） |
| 3 | `bash scripts/validate-index.sh` | 0 | `[INFO] 签名校验：开启（ed25519 全量验签）`；schema 24 条、版本账本 24 条、预设引用 47 条、market 逐字节一致；`[OK] ed25519 签名验证通过（内置公钥）` |
| 4 | `bash scripts/build-market.sh --check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 5 | `bash scripts/validate-presets.sh` | 0 | 8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN |

`market/plugins.js` 重建后与索引逐字节一致：`requires_kore` 不在市场页白名单六字段（`id/name/version/depth_level/description/scenario_tags`）内，故该文件相对 HEAD 无 diff（已显式 `git add` 复核，不在提交文件清单中）。

## 3. kore 门禁（命令 + 退出码）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| A | `bash scripts/store-check.sh` | 0 | 24 pass / 0 fail / 0 warn；`DIST 检查: 234 一致 / 0 缺件跳过 / 25 索引未收录跳过` |
| B | `GOCACHE=/tmp/gocache-idxfix bash scripts/presets-check.sh` | 0 | 8 pass / 0 warn / 0 fail；深度一致性 24 条 0 不一致；production 判据①实跑 `go test PASS 23 / 不通过 0`（48.7s） |
| C | `make market-check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |

## 4. 提交

- `kore-plugins`：**`2534baedc0250b1c08d0113610e5351a7cb2317b`** `[agent:index-fix] chore(index): 修正 waf requires_kore 下界为 0.1.14`（`git commit -s`）。
  - 提交文件：`index/plugins.json`、`index/plugins.json.sig`（各 1 行改动）。
  - `market/plugins.js` 已显式纳入 `git add`，因逐字节不变未形成 diff；提交后 `git status` 仅剩既有未跟踪物 `?? .tmp-validate-out.txt`、`?? dist/`（未触碰）。
- `kore`：本文件单独提交（未夹带其它改动）。

## 5. 结论与边界

- **P1-2 闭环**：索引 waf 条目兼容下界已与 waf 仓 `info.json` 对齐为 `>=0.1.14 <0.2.0`，带旧内核 0.1.0–0.1.13 的兼容过滤不再把 0.7.2 误报为可用。
- 边界：仅验证「索引条目与仓声明一致 + 索引/门禁自洽」；未运行 0.1.13 旧内核安装负例（归属 release 流程），未 push、未发布。
- 未改：`versions.lock.json`、预设文件、其它 23 个插件条目、任何插件实现仓与 kore 代码/文档。
