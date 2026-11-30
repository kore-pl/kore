# depth 等级文案修正 · r2 验收报告（task-35）

- 执行者：`agent depth-doc`
- 时间：2026-11-30
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`
- 范围：`kore-plugin-container` / `kore-plugin-db-postgres` / `kore-plugin-echo` / `kore-plugin-runtime-node` / `kore-plugin-ssh-guard`
- 目标：把 README / CONTRIBUTING / docs 里陈旧的 `basic` / `基础级` 等级表述，按各仓 `info.json` 现值统一为 `production` / 生产级；历史 CHANGELOG 不改。

## 0. 基线事实（改前复核）

| 仓库 | 当前分支 | info.json version | info.json depth_level | kore-plugins/index depth_level |
| --- | --- | --- | --- | --- |
| kore-plugin-container | develop | 0.6.2 | production | production |
| kore-plugin-db-postgres | develop | 0.6.1 | production | production |
| kore-plugin-echo | main | 0.1.7 | production | production |
| kore-plugin-runtime-node | develop | 0.4.2 | production | production |
| kore-plugin-ssh-guard | develop | 0.6.0 | production | production |

依据：各仓 `info.json` 与 `kore-plugins/index/plugins.json` 逐项读取；五仓 `info.json` / 索引均为 `production`，与各仓 CHANGELOG 的 0.6.2 / 0.6.1 / 0.1.7 / 0.4.2 / 0.6.0 升级记录一致（均已补 `tests/fault/` 与 `tests/boundary/`）。

口径：

- 只改 `README.md`、`CONTRIBUTING.md`、`docs/**` 的等级文案；不动版本号、`dist/`、`info.json`、`manifest.json`、`CHANGELOG.md`。
- 统一表述为「已升生产级（含边界用例 + 故障注入）」；多语 DETAIL 同步对齐。
- 每仓精确路径提交；不 push、不 amend、不 `git add .`。

## 1. 逐仓 before / after 与提交

### 1.1 kore-plugin-container（0.6.2）

改前 grep：23 处 / 12 文件（README 2、CONTRIBUTING 3、DETAIL 七语各 2、wiki 3）。

| 文件:行 | 改前 | 改后 |
| --- | --- | --- |
| README.md:15 | `` `depth_level=basic`（核心路径可用；边界用例延 v1.1，非功能降级） `` | `` `depth_level=production`（已升生产级，含边界用例 + 故障注入） `` |
| README.md:199 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:3 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:56 | G-20 行含 `` `basic` 不得被预设标为"开箱可用" `` | 改为「非 production 等级不得被预设标为"开箱可用"」 |
| docs/DETAIL.md 等七语:9 | `` `depth_level=basic` `` | `` `depth_level=production` `` |
| docs/DETAIL.md 等七语:21 | 「核心路径可用，边界用例与故障注入延 v1.1，属定位而非功能降级」 | 「核心路径与边界用例、故障注入均达生产判据（G-20 判据①/②已满足）」 |
| docs/wiki/Usage.md:5 | `` `depth_level=basic` `` | `` `depth_level=production` `` |
| docs/wiki/FAQ.md:19 | 「深度等级 `` `basic` `` / `` `production` `` 是什么意思？」 | 「深度等级是什么意思？」（正文仍解释两档定义，不改语义） |

- 变更：11 文件，+20 / −20；`docs/wiki/Configuration.md` 原本就是「见 info.json」，未动。
- 提交：`1bde1468ffe6b4f761acb0e51c96208476a52a3e`（develop）
- 提交后 `git status --short`：空。

### 1.2 kore-plugin-db-postgres（0.6.1）

改前 grep：16 处 / 12 文件（README 2、CONTRIBUTING 3、DETAIL 七语各 1、wiki 3）。

| 文件:行 | 改前 | 改后 |
| --- | --- | --- |
| README.md:7 | 「深度等级 `` `basic` ``（核心路径可用；边界用例与 G-20 要求的四类故障注入尚未全量覆盖，按升级判据计 basic 并延 v1.1——不是功能降级）」 | 「深度等级 `` `production` ``（已升生产级，含边界用例 + 故障注入；G-20 判据①/②均满足）」 |
| README.md:146 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:3 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:56 | G-20 行含 `` `basic` 不得被预设标为"开箱可用" `` | 改为「非 production 等级不得被预设标为"开箱可用"」 |
| docs/DETAIL.md 等七语:17 | 「深度等级 `` `basic` ``：边界用例与故障注入延 v1.1」 | 「深度等级 `` `production` ``：边界用例与故障注入均已覆盖，达生产判据（G-20 判据①/②）」 |
| docs/wiki/Usage.md:20 | 同上旧句 | 同上新句 |
| docs/wiki/FAQ.md:19 | 「深度等级 `` `basic` `` / `` `production` `` 是什么意思？」 | 「深度等级是什么意思？」 |

- 变更：11 文件，+13 / −13。
- 提交：`666ae6b85557e010cba4dcd725e1c443d729bce8`（develop）
- 提交后 `git status --short`：空。

### 1.3 kore-plugin-echo（0.1.7）

改前 grep：14 处 / 11 文件；其中 README.md、docs/DETAIL.md、docs/wiki/FAQ.md 已是 `production`，实际陈旧项集中在 CONTRIBUTING 与六语 DETAIL。

| 文件:行 | 改前 | 改后 |
| --- | --- | --- |
| CONTRIBUTING.md:3 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:56 | G-20 行含 `` `basic` 不得被预设标为"开箱可用" `` | 改为「非 production 等级不得被预设标为"开箱可用"」 |
| docs/DETAIL.{en,es,fr,de,pt,ru}.md:3 | 「不提供运维能力，且 **不是生产插件**（`` `depth_level=basic` ``）」 | 「不提供运维能力，但已含边界用例 + 故障注入，声明 `` `depth_level=production` ``（质量门禁达标，不代表提供业务能力）」 |

- 变更：7 文件，+8 / −8（README.md / DETAIL.md / wiki 已是正确值，未产生 diff）。
- 提交：`dcf12f22a36807b0f71cc1af15cfbfcb1ebdcdde`（main）
- 提交后 `git status --short`：空。

### 1.4 kore-plugin-runtime-node（0.4.2）

改前 grep：13 处 / 9 文件（README 3、CONTRIBUTING 3、DETAIL 七语各 1）。

| 文件:行 | 改前 | 改后 |
| --- | --- | --- |
| README.md:5 | 「Node.js 运行时插件（**基础级**）」 | 「Node.js 运行时插件（**生产级**）」 |
| README.md:13 | `` `depth_level=basic`（核心路径可用；边界用例延 v1.1，非功能降级） `` | `` `depth_level=production`（已升生产级，含边界用例 + 故障注入） `` |
| README.md:240 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:3 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:56 | G-20 行含 `` `basic` 不得被预设标为"开箱可用" `` | 改为「非 production 等级不得被预设标为"开箱可用"」 |
| docs/DETAIL.md 等七语:11 | `` `depth_level=basic` `` | `` `depth_level=production` `` |

- 变更：9 文件，+12 / −12。
- 提交：`a526b7b9f806621955a8e869182cd5340c47f9f5`（develop）
- 提交后 `git status --short`：空。

### 1.5 kore-plugin-ssh-guard（0.6.0）

改前 grep：15 处 / 10 文件（README 4、CONTRIBUTING 3、DESIGN 1、DETAIL 七语各 1）。

| 文件:行 | 改前 | 改后 |
| --- | --- | --- |
| README.md:5 | `` `info.json.depth_level = "basic"` `` | `` `info.json.depth_level = "production"` `` |
| README.md:228-236 | fault 段称「磁盘满 / cgroup 超限等故障延 v1.1（基础级边界用例延后）」；等级段称「深度等级 `` `basic` ``（0.3.1 起）……升级为 `` `production` `` 需补齐方法级覆盖，见 v1.1 计划」 | 改为「0.6.0 起补齐受控写失败 / 非法输入 / 权限 / 内核账本错误类，G-20 判据②达标」；「深度等级 `` `production` ``（0.6.0 起）……已升生产级（含边界用例 + 故障注入）：fault 覆盖四类故障注入，boundary 覆盖并发 / 资源耗尽 / 异常输入 / 权限四类边界」 |
| CONTRIBUTING.md:3 | 深度等级 `` `basic` `` | 深度等级 `` `production` `` |
| CONTRIBUTING.md:56 | G-20 行含 `` `basic` 不得被预设标为"开箱可用" `` | 改为「非 production 等级不得被预设标为"开箱可用"」 |
| docs/DESIGN-SSH-DROPIN.md:36 | `` `depth_level=basic` `` | `` `depth_level=production` ``（同行的 `version=0.4.1` 等历史快照未动） |
| docs/DETAIL.md 等七语:9 | `` `depth_level=basic` `` | `` `depth_level=production` `` |

- 变更：10 文件，+17 / −19。
- 提交：`62642f4be25c7f1dc13a9f41912b66c427d63fe6`（develop）
- 提交后 `git status --short`：空。

## 2. 复核 grep（改后，docs 写域）

命令（逐仓执行，`git grep` 无命中时退出码 1）：

```sh
git -C <repo> grep -n -E "depth_level.*basic|深度等级.*basic" -- README.md CONTRIBUTING.md 'docs/**'
git -C <repo> grep -n "基础级" -- README.md CONTRIBUTING.md 'docs/**'
```

结果（五仓一致）：

```text
kore-plugin-container    : NO MATCH (exit 1)
kore-plugin-db-postgres  : NO MATCH (exit 1)
kore-plugin-echo         : NO MATCH (exit 1)
kore-plugin-runtime-node : NO MATCH (exit 1)
kore-plugin-ssh-guard    : NO MATCH (exit 1)
```

- `docs/wiki/FAQ.md` 正文仍保留「`basic` 表示核心路径可用……」的**通用定义**（不含 `depth_level` / `深度等级` 前缀），属两档定义说明，不是本仓等级声明；不匹配验收 grep。
- CHANGELOG 内的历史 `basic` 记录全部保留、未改。

## 3. 约束核对

| 约束 | 证据 |
| --- | --- |
| 不动版本号 | 五仓 `info.json` 的 `version` 仍为 0.6.2 / 0.6.1 / 0.1.7 / 0.4.2 / 0.6.0 |
| 不动 info.json / dist / CHANGELOG | 逐仓 `git diff HEAD^ HEAD -- info.json CHANGELOG.md dist` 输出为空 |
| 只改文档 | 各仓提交文件清单仅含 README.md / CONTRIBUTING.md / docs/** |
| 精确提交 | 每仓单次 `git commit -- <精确路径>`；无 `git add .` |
| 不 push / 不 amend | 未执行 push / amend；提交为本地检查点 |
| 提交后干净 | 五仓 `git status --short` 均为空 |
| 提交归属 | 五仓提交首行均为 `[agent:depth-doc] docs(depth): 修正深度等级文案为 production` |

## 4. 范围外观察（未改，供后续决定）

- `kore-plugin-db-postgres/tests/fault/fault_test.go:1` 与 `helpers_test.go:1` 注释仍写「基础级故障注入用例 / 基础级故障注入测试」；`kore-plugin-ssh-guard/audit.go:12` 注释写「基础级审计规则集」。
- 上述均为测试/代码注释，不是 `depth_level` 文档声明，且本卡写域仅 README / CONTRIBUTING / docs，故未改动；如需统一措辞，建议另开「测试注释等级措辞清理」任务（避免动测试资产）。

## 5. 结论

五仓文档中的陈旧 `basic` / `基础级` 等级表述已全部对齐 `info.json` 现值 `production` / 生产级，并统一为「已升生产级（含边界用例 + 故障注入）」；历史 CHANGELOG、版本号、`dist/`、`info.json` 均未动，五仓提交后工作树干净，docs 写域验收 grep 零命中。
