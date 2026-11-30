# 索引收录 db-mysql 0.6.2 并重签（task-115）验收报告

> 执行 agent：`[agent:dbmysql-index]` · 日期：2026-12-01 · 类型：发布侧执行（索引收录 + 重签 + 门禁 + 活文档）
> 写域：`kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/**`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、本文件。
> 取证现场：kore-plugins `main` 基线 `eae9c9f`；kore `main` 基线 `ad115a5`；插件仓 `kore-plugin-db-mysql` HEAD `808df5e`（dist `0.6.2` 产出提交）。
> 纪律：未 push、未 `amend`、未 `git add .`；门禁脚本 / 插件仓 / 他人写域文件零改动；未改主实例运行态配置、未碰 8787 与 `.kore-local-*`。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| dist 自算 | ✅ sha256 = `c7966d3e…371e`，size = `1583090`，与 `.sha256` 伴生文件、包内 `SHA256SUMS` 一致 | §1 |
| 包内 info | ✅ `version=0.6.2`、`lifecycle=lazy`、`depth_level=production`、`requires_kore=>=0.1.0 <0.2.0`、`conflicts=[db-postgres]`、`scenario_tags=[data]` | §1 |
| 索引条目 | ✅ db-mysql 0.6.2：version / sha256 / size_bytes(实测) / download_url 与 dist 逐字一致 | §2 |
| 版本账本 | ✅ `versions.lock.json` 追加 0.6.2；严格递增、同版本唯一 sha | §3 |
| 预设 | ✅ 3 个引用文件（db-only / full / web-pro）精确版本 0.5.3→0.6.2；8 预设 / 24 索引插件 0 FAIL / 0 WARN | §3 |
| 重签 | ✅ 长期私钥重签，**内置公钥全量验签通过**（公钥常量未变） | §4 |
| 门禁 | ✅ kore-plugins 5 项 + kore 3 项全部 exit 0 | §4 |
| 活文档 | ✅ PARITY-GAP / FEATURE-PARITY 回写 0.6.2；PLUGIN-CATALOG 无「当前版本」字段（仅首次入库历史 v0.3.0），不动 | §5 |
| 提交 | ✅ kore-plugins 一次 + kore 一次（本文件与文档同提交） | §7 |

**一句话**：db-mysql 0.6.2 已按「实测 sha/size → 索引 + 账本 + 预设 → 市场页重建 → 长期钥重签 → 全量验签」闭环收录，kore 侧 3 道发布门禁全绿。

## 1. dist 复核（自算，不采信任务卡与伴生文件）

```console
$ cd kore-plugin-db-mysql
$ sha256sum dist/db-mysql-0.6.2.tar.gz
c7966d3ecaed278e3f060e15a473b26206cea4682a66d67e9c4e608a62e2371e  dist/db-mysql-0.6.2.tar.gz
$ stat -c '%s' dist/db-mysql-0.6.2.tar.gz
1583090
$ cat dist/db-mysql-0.6.2.tar.gz.sha256
c7966d3ecaed278e3f060e15a473b26206cea4682a66d67e9c4e608a62e2371e  db-mysql-0.6.2.tar.gz
$ tar -tzf dist/db-mysql-0.6.2.tar.gz
info.json
bin/
bin/db-mysql
SHA256SUMS
```

包内 `info.json` 关键字段（`tar -xzOf … info.json` 原文解析）：

| 字段 | 值 |
| --- | --- |
| `id` / `version` | `db-mysql` / `0.6.2` |
| `protocol` | `kore.plugin.v1` |
| `lifecycle` / `depth_level` | `lazy` / `production` |
| `entry` | `bin/db-mysql` |
| `requires_kore` | `>=0.1.0 <0.2.0` |
| `depends_on` / `conflicts` | `[]` / `["db-postgres"]` |
| `scenario_tags` | `["data"]` |
| `resources` | memory 8 MB / cpu 20% / pids_max 32 |
| `size_bytes`（包内自指估算） | `1583092` |

包内摘要自洽（`SHA256SUMS` 逐条 `sha256sum` 复核）：

| 文件 | 实测 sha256 | 与包内 `SHA256SUMS` |
| --- | --- | --- |
| `info.json` | `464421670499035db11dac90e8c0a48b6955bb9405240217ed38f91469a6752b` | ✅ 一致 |
| `bin/db-mysql` | `2c430ae396960da18f2ba92b17b3cb76e13ef363a41337b61dcdfd9c3c87e6fb` | ✅ 一致 |

**口径说明**：包内 `size_bytes=1583092` 与实际包体 `1583090` 差 +2，属 `validate-index.sh` 文件头定义的「自指估算值」正常区间（info.json 自身入包，改数字会改包体）。索引 `size_bytes` 按**发布资产实测**填 `1583090`，与 `kore-plugins/AGENTS.md`「值必须来自插件仓产物」一致。

## 2. 索引条目 ↔ dist 对照

`index/plugins.json` 的 db-mysql 条目（改动后原文）：

| 字段 | 索引值 | dist / 包内现场 | 判定 |
| --- | --- | --- | --- |
| `version` | `0.6.2` | 包内 `info.json.version=0.6.2` | ✅ |
| `sha256` | `c7966d3ecaed278e3f060e15a473b26206cea4682a66d67e9c4e608a62e2371e` | `sha256sum dist/db-mysql-0.6.2.tar.gz` 同值 | ✅ |
| `size_bytes` | `1583090` | `stat -c %s` 同值 | ✅ |
| `download_url` | `https://github.com/kore-pl/kore-plugin-db-mysql/releases/download/v0.6.2/db-mysql-0.6.2.tar.gz` | 仓库 / tag / 文件名与 dist 命名一致 | ✅ |
| `depth_level` / `lifecycle` | `production` / `lazy` | 包内 `info.json` 同值 | ✅ |
| `requires_kore` | `>=0.1.0 <0.2.0` | 包内 `info.json` 同值 | ✅ |
| `depends_on` / `conflicts` / `scenario_tags` | `[]` / `["db-postgres"]` / `["data"]` | 包内 `info.json` 同值 | ✅ |

其余字段（`name` / `id`）未动；24 条索引总数不变。

## 3. 版本账本与预设

**versions.lock.json**：`db-mysql` 历史尾部由 `0.5.3` 追加为 `…, 0.5.3, 0.6.2`（只追加，不删历史）：

| 版本 | sha256 |
| --- | --- |
| `0.5.3`（既有） | `ad2cf520054b12c5d7eaea440029e6b36db1d406926da4a3ec11a69b56fbbe1e` |
| `0.6.2`（本轮追加） | `c7966d3ecaed278e3f060e15a473b26206cea4682a66d67e9c4e608a62e2371e` |

`validate-index.sh` 判据：版本严格递增、同 `id@version` 唯一 sha、索引与账本最新一条逐字一致——均通过（§4）。

**presets**：`grep -n '"0.5.3"' presets/*.json` 仅 3 处且全部归属 db-mysql，逐文件改精确版本（`id` / `desired` / 描述不动）：

| 文件 | 引用位置 | before | after | desired |
| --- | --- | --- | --- | --- |
| `presets/db-only.json` | 第 9 行 | `0.5.3` | `0.6.2` | `enabled` |
| `presets/full.json` | 第 74 行 | `0.5.3` | `0.6.2` | `disabled` |
| `presets/web-pro.json` | 第 34 行 | `0.5.3` | `0.6.2` | `enabled` |

`validate-presets.sh`：8 个预设 / 24 个索引插件 / **0 FAIL / 0 WARN**（各预设常驻数 ≤1、合计体积代理均 ≤12.85 MiB，远低于 48 MiB 红线）。

## 4. 门禁（命令 + 退出码 + 关键输出）

### 4.1 kore-plugins（发版侧）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh` | **0** | `[OK] 生成 …/market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| 2 | `bash scripts/sign-index.sh` | **0** | `[OK] 已用长期密钥签名（公钥常量不变…）` |
| 3 | `bash scripts/validate-index.sh` | **0** | `[INFO] 签名校验：开启（ed25519 全量验签）` → schema 24 条 OK → 账本 24 条 OK → 预设 47 条引用 OK → market 逐字节一致 → `[OK] ed25519 签名验证通过（内置公钥）` → `[OK] 索引校验全部通过` |
| 4 | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 5 | `bash scripts/validate-presets.sh` | **0** | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

市场页 db-mysql 行已随索引重建：`"id":"db-mysql", …, "version":"0.6.2", "depth_level":"production"`。
签名物：`index/plugins.json` sha256 `e41b0377…7238`，`index/plugins.json.sig` sha256 `b94fd47f…a05c`，`market/plugins.js` sha256 `ecb26ab8…0b1`。

### 4.2 kore（消费侧）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/store-check.sh` | **0** | `store-check: 24 pass, 0 fail, 4 warn`；`DIST 检查: 240 一致 / 0 缺件跳过 / 27 索引未收录跳过`（db-mysql 0.6.2 已由「未收录跳过」转为「一致」） |
| 2 | `bash scripts/presets-check.sh`（`GOCACHE`/`GOTMPDIR` 指向工作区隔离缓存） | **0** | `depth 不一致 0 条`；`production 声明核对: 23 条 · 判据①②硬判据通过 23 条`；`判据② 实跑 23/23 PASS（32.4s）`；`判据① 实跑 23/23 PASS（37.2s）`；`presets-check: 8 pass, 20 warn, 0 fail` |
| 3 | `make market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |

说明：presets-check 的 20 条 WARN 全部是既有「合成故障已登记（期限 v1.1）」登记行（含 db-mysql 一行，其理由已由 task-114 更新为「kill/disk 真实 + 合成与真实断言已统一到 0.6.2 新契约」），非本轮引入、不阻断；`0 fail` 为硬判据结论。

## 5. 活文档回写

| 文档 | before | after | 依据 |
| --- | --- | --- | --- |
| `docs/PARITY-GAP.md` §1 能力账 | `db-mysql 0.5.3` | `db-mysql 0.6.2` | 索引 + 包内 `info.json` 均为 0.6.2 |
| `docs/FEATURE-PARITY.md` MySQL 行 | 无当前版本标注 | 补 `**dist / 索引已同步（当前 \`db-mysql\` 0.6.2，production）**` | 与同表 runtime-php / runtime-node / runtime-python / db-postgres 等行的既有「当前版本」写法对齐 |
| `docs/PLUGIN-CATALOG.md` | — | **未改** | 全表无「当前版本」列；§13 的 `kore-plugin-db-mysql | M3 | v0.3.0` 是「首个可发布版本」历史，按既有口径保留 |

**与任务卡口径的差异（诚实披露）**：任务卡写「0.6.1→0.6.2」，但现场索引与活文档现值均为 `0.5.3`；插件 `CHANGELOG.md` 直接从 `0.5.3` 跳到 `0.6.2`（`0.6.0/0.6.1` 未发布、未入账本），故本轮按**现场真实旧值** `0.5.3 → 0.6.2` 更新，不存在被覆盖的 0.6.1 条目。

## 6. 改动清单（精确路径）

| 仓库 | 文件 | 变化 |
| --- | --- | --- |
| kore-plugins | `index/plugins.json` | db-mysql 条目 version/sha256/size_bytes/download_url |
| kore-plugins | `index/versions.lock.json` | 追加 0.6.2 |
| kore-plugins | `index/plugins.json.sig` | 长期钥重签 |
| kore-plugins | `market/plugins.js` | 重建市场页（db-mysql 0.6.2） |
| kore-plugins | `presets/db-only.json`、`presets/full.json`、`presets/web-pro.json` | 精确版本 0.6.2 |
| kore | `docs/PARITY-GAP.md`、`docs/FEATURE-PARITY.md` | 回写 0.6.2 |
| kore | `.agents/verify/dbmysql-index.md` | 本报告 |

未提交的既有未跟踪物：`kore-plugins/.tmp-validate-out.txt`、`kore-plugins/dist/`（非本轮产生，未纳入提交）。

## 7. 提交

| 仓库 | 提交 | 内容 |
| --- | --- | --- |
| kore-plugins | `22150316fb483d57ba94c34110faff1be440f19b`（`[agent:dbmysql-index] chore(index): 收录 db-mysql 0.6.2 并重签（task-115）`） | 上述 7 个文件，一次提交 |
| kore | 与本报告同一提交（`[agent:dbmysql-index] docs(parity): 回写 db-mysql 0.6.2 并补索引验收报告（task-115）`）；自引用无法预写 sha，取 `git log -1 --format=%H -- .agents/verify/dbmysql-index.md` | 2 份文档 + 本报告，一次提交 |

## 8. 残余风险与边界

- **签名**：本轮用仓库外长期私钥重签，内置公钥常量未变，全量验签通过；私钥路径/内容未写入本报告、未进日志。
- **商店生效时机**：运行中的主实例未重启，且本轮**未改**主实例运行态配置（G-29）；已签名索引与市场页已落盘，消费者下次读取/重启后可见 0.6.2。
- **docs-check 既有 FAIL（非本轮）**：`bash scripts/docs-check.sh` 报 1 条断链 `.agents/verify/dbmysql-real.md → docs/DECISIONS/0072-fault-gate-b.md`（该文件为 `[agent:dbmysql-real]` 提交 `5460cda` 的既有证据，相对路径少一层 `../../`），不在本卡写域，未修；kore 任务要求的 `store-check / presets-check / market-check` 三道门禁均 exit 0。
- **size_bytes 自指偏差**：包内 `1583092` vs 实测 `1583090`（+2）属既有口径正常值，索引以实测为准已按 `validate-index.sh` 明示执行。
