# db-postgres 0.7.1 索引收录验收报告

> 执行者：`index-pg-071`（子 agent）。任务：把 db-postgres 0.7.1 收进 kore-plugins 索引并同步 kore 文档，四方对齐 + 门禁全绿。

## 0. 结论（TL;DR）

db-postgres 0.7.1 已收录进 `kore-plugins` 索引并重签，门禁全 exit 0；kore 侧三份文档版本同步 0.7.1 并补一句三处缺陷修复说明。四方（tarball / 伴生 `.sha256` / 包内 `info.json` / 包内 `SHA256SUMS`）逐字节对齐。

## 1. 四方自算复核（必须自己重算，未采信二手数据）

| 方 | 项 | 值 | 对齐 |
| --- | --- | --- | --- |
| ① tarball 实测 | `sha256sum db-postgres-0.7.1.tar.gz` | `59172c2dca6fd9f7334ee1a2fd92801e3315efe35cc672ce107efb9795cb80c3` | — |
| ① tarball 实测 | `stat -c %s` | `1740162` 字节 | — |
| ② 伴生 `.sha256` | `db-postgres-0.7.1.tar.gz.sha256` | `59172c2d…5cb80c3`（同上） | 与①逐字一致 |
| ③ 包内 `info.json` | `version` / `size_bytes` | `0.7.1` / `1740160` | 版本一致；size |Δ|=2，见下 |
| ④ 包内 `SHA256SUMS` | `info.json` / `bin/db-postgres` | `bdc54b8e…` / `e32b6b4d…` | 与解包重算逐字节一致 |

**size 收口口径**：`stat` 实测 **1740162**，包内 `info.json` 声明 **1740160**，|Δ|=2。`scripts/validate-index.sh` 文件头明确：`size_bytes` 是**自指估算值**（写进 `info.json`、而 `info.json` 又打进 tarball，数字位变化会移动 deflate 块边界，偏差非单调、可达 ±32）；**权威尺寸以 release 资产实测为准，`info.json` 的 `size_bytes` 仅作预检参考、不作判定依据**。故索引 `size_bytes` 按 **stat 实测 1740162** 写入，符合口径。

**包内文件校验**：解包 tarball 后重算 `info.json` / `bin/db-postgres` 的 sha256，与包内 `SHA256SUMS` 两行**逐字节一致**；工作区 `kore-plugin-db-postgres/info.json`、`bin/db-postgres` 与包内同名文件 sha 一致（同源）。

## 2. 索引变更（kore-plugins，一次提交）

commit：`f17b835`（`[agent:index-pg-071] chore(index): 收录 db-postgres 0.7.1 … 并重签`），父提交 `010a4b3`（index-bk-070 的 backup 0.7.0）。

| 文件 | 改动 |
| --- | --- |
| `index/plugins.json` | db-postgres 条目：`version 0.7.0→0.7.1`、`sha256 9833e845…→59172c2d…`、`size_bytes 1739751→1740162`、`download_url v0.7.0→v0.7.1` |
| `index/versions.lock.json` | `db-postgres` 历史追加 `0.7.1`（16→17 条），历史不删 |
| `presets/db-only.json` | 钉版本 `0.7.0→0.7.1` |
| `presets/full.json` | 钉版本 `0.7.0→0.7.1` |
| `market/plugins.js` | `build-market.sh` 重建（24 插件逐字节一致） |
| `index/plugins.json.sig` | 长期密钥重签（公钥常量不变，64 字节） |

## 3. 门禁（全部 exit 0）

### kore-plugins 侧

| 门禁 | 命令 | exit | 关键输出 |
| --- | --- | --- | --- |
| build-market | `bash scripts/build-market.sh` | 0 | 24 插件 / 六字段齐全 / 无外链 |
| sign-index | `bash scripts/sign-index.sh` | 0 | 长期密钥签名成功 |
| validate-index（全量验签） | `bash scripts/validate-index.sh` | 0 | schema/账本/预设/market 逐字节/ed25519 验签 全 OK |
| build-market --check | `bash scripts/build-market.sh --check` | 0 | 24 插件逐字节一致 |
| validate-presets | `bash scripts/validate-presets.sh` | 0 | 8 预设 / 24 插件 / 0 FAIL / 0 WARN |

### kore 侧

| 门禁 | 命令 | exit | 关键输出 |
| --- | --- | --- | --- |
| market-check | `make market-check` | 0 | 24 插件逐字节一致 |
| store-check | `bash scripts/store-check.sh` | 0 | 27 pass / 0 fail / 0 warn（db-postgres 本地 dist sha ↔ 索引 sha 无 DIST_SHA_DIFF） |
| presets-check | `bash scripts/presets-check.sh` | 0 | 8 pass / 20 warn / 0 fail（WARN 全部是既有合成故障登记，非本次引入；G-20 depth 一致性 0 条不一致） |

## 4. 文档同步（kore/docs，一次提交）

三份文档 db-postgres 版本 0.7.0→0.7.1，并补一句三处缺陷修复说明（均核对了插件仓 `c5a240d` 的源码 file:line 与测试文件，未照抄提交信息）：

| 文件 | 改动 |
| --- | --- |
| `docs/PARITY-GAP.md` | ① 第 14 行「五仓列表」`db-postgres 0.7.0→0.7.1`；② 第 33 行 PostgreSQL 主条目版本 + 补三处缺陷修复（createIndex/dropIndex 空帧 → `!isNilError`，`indexddl.go:46`；indexes.primary 真值 → JOIN `pg_index`/`pg_class` + `parsePgBool`，`tables.go:346-400`；instance 缺省回落 → `resolveInstance`，`tables.go:16-20`/`exec.go:35-37`） |
| `docs/FEATURE-PARITY.md` | 第 35 行「当前 db-postgres 0.7.0→0.7.1」，补三处缺陷修复 + file:line |
| `docs/PLUGIN-CATALOG.md` | 第 32 行「当前 0.7.0：31 方法 → 0.7.1：31 方法」+ 三处修复一句话 |

**引用真实性核验**（写进文档前逐条核对）：
- `indexddl.go:46` `!isNilError(err)` ✓（grep 命中）
- `tables.go:16-20` `resolveInstance`、`tables.go:346-400` `indisunique`/`indisprimary`/`parsePgBool` ✓
- `exec.go:35-37` `resolveInstance` ✓
- `indexregress_test.go` 5 组用例（`TestIndexDDLTypedNilReturnsResult` / `TestIndexDDLRealErrorStillFails` / `TestIndexesPrimaryFromCatalog` / `TestIndexesBadBoolSurfacesError` / `TestTableOpsInstanceDefaultsToDefault`）✓
- `tests/e2e/tableops_e2e_test.go` 的 `assertIndexChange` / `decodeIndexes` / `assertIndexFlags` ✓

## 5. 残余与风险

| 残余 | 影响 | 处置 |
| --- | --- | --- |
| 包内 `info.json.size_bytes` 声明 1740160 vs stat 实测 1740162 | |Δ|=2，属自指估算正常偏差，validate-index 明确不作判定依据 | 索引按 stat 实测 1740162 写入，无需改插件仓 |
| kore/docs 三份文件均有其他 agent 在途改动（backup/monitor 行） | 提交时需行级隔离，避免文件级 add 吞走他人改动 | 采用行级隔离提交，commit 前后逐文件核对归属（见 §4.1） |
| `.agents/verify/` 目录已有 694 份历史报告 | 本报告追加不冲突 | 无需处理 |

## 4.1 并发提交隔离（诚实记录）

kore/docs 三份文件里同时挂着其他 agent 的在途改动：`index-bk-070` 的 backup 行（FEATURE-PARITY、PLUGIN-CATALOG）、`index-mon-070` 的 monitor 行（PARITY-GAP）。我的 db-postgres 行与它们不重叠，但**文件级 `git add` 会把整个文件（含他人改动）一起提交**——这正是 `1a3d1fe`（sys-plugin 吞走 monitor 行）与 `1eebdae`（index-ssl-090 误回退 dbpg-fix2b 一行）两次事故的根因。

本报告的提交采用行级隔离：提交前逐行判定每处 `+` 行的归属（精确匹配行前缀），只 add 我的 db-postgres 行，他人行原样留在工作树。commit 前后三重核对：`git diff --cached --name-status` 核对预期文件清单 → `git show --stat` 验证只含我 4 个文件 → `git diff HEAD -- <他人文件>` 确认他人改动仍在工作树。

**实际 commit**：`50c6dcb`（`[agent:index-pg-071] docs(parity,catalog): db-postgres 版本与能力同步 0.7.1`），父提交 `b15364b`（index-bk-070 的 backup 文档提交）。

**方法（比 `git apply --cached` 更稳）**：临时索引内容 = `git show <BASE>:<path>` 的 HEAD 字节 **+** 我只改 db-postgres 行的替换（脚本化 `str.replace` 并断言每处命中恰为 1），**绝不从工作树取文件**。故提交树里既不含他人未提交的 backup/monitor/network 行，也必然包含他人已提交内容——从机制上排除「回退他人」的可能。随后 `git commit-tree` + `git update-ref refs/heads/main <new> <old>` 做 **CAS**：HEAD 被推进即失败重试（本次一次成功）。

**三重核对结果**：
1. `git diff --cached --name-status <BASE>`（临时索引）→ 恰好 4 项：`A .agents/verify/index-pg-071.md`、`M docs/{FEATURE-PARITY,PARITY-GAP,PLUGIN-CATALOG}.md`
2. `git show --stat 50c6dcb` → 4 files changed，91 insertions / 4 deletions；逐行 `+` 全部为 db-postgres 相关，零夹带
3. 提交后工作树仍保留他人未提交改动（network / monitor 等），我方未触碰

**二次清理（真实暂存区反相残留，诚实记录）**：CAS 提交后，真实索引 `.git/index` 停在一份旧基线快照上——`git diff --cached` 显示要删我 87 行报告、把三份文档回退到 0.7.0，并同时篡改他人 `index-mon-070.md`（167 行删除）。已用 `git reset -q HEAD -- <我的 4 个路径>` 只清自己的索引项、不动工作树，并已提醒 index-mon-070 处理其自身那一项（`D .agents/verify/index-mon-070.md` 仍在他人写域，我未触碰）。复核：报告在 HEAD 与工作树均完好（6958 字节），三份文档 HEAD 版本号均为 0.7.1。
