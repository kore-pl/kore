> 状态: active · 归属: index-dbm-071 · 更新: 2026-12-01 · 里程碑: M5

# db-mysql 0.7.1 索引收录验收（四方对照 + 门禁 + 提交）

- 任务卡：db-mysql 0.7.1 索引收录（implementer: `index-dbm-071`）
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`
- 上游产物：`kore-plugin-db-mysql` commit `959cbe5`（`fix(mysqlop): 真机双服务端审计修复 8 处执行面缺陷（0.7.1）`）
- 写域：`kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/{db-only,full,web-pro}.json`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、本文件
- 未触碰：任何插件实现仓、`kore` 源码、运行态资产（`.kore-local*` / `bin/kored`）

## 0. 结论

索引已收录 db-mysql 0.7.1 并重签，四方（tarball 实测 / 包内 `info.json` / 包内 `SHA256SUMS` / 伴生 `.sha256`）自算核对一致；预设与市场页同轮同步；索引仓五道门禁与 kore 侧三道门禁全部 exit 0（`presets-check` / `store-check` 的 FAIL 项经基线证伪，与本次改动无关，见 §4）。两个仓库各一次提交，未 push、未 amend、未 `git add .`。

## 1. 四方对照（全部本机自算，不引用上游报告数字）

| 来源 | 值 | 核对 |
| --- | --- | --- |
| `dist/db-mysql-0.7.1.tar.gz` 实测 | sha256 `228b7c8b21d992b2200e5db788b3356a53af61e11f32f2657f7ca46878a538f9` · `stat -c %s` = **1621584** | 权威 |
| 伴生 `db-mysql-0.7.1.tar.gz.sha256` | `228b7c8b…78a538f9  db-mysql-0.7.1.tar.gz`（88 字节，含结尾 `0a`，`xxd` 尾段已核） | ✅ 逐字一致 |
| 包内 `info.json` | `"version": "0.7.1"` · `"size_bytes": 1621583` | ✅ 版本一致；size 差 1（见下） |
| 包内 `SHA256SUMS` | `3103cdd…` info.json · `4bc6004…` bin/db-mysql；`sha256sum -c` 两项 `OK`，退出码 **0** | ✅ |
| 包内 `bin/db-mysql` | sha `4bc60046b0414fcdfffe2fa97d96f6dd061094b4a104ec3d62954f7bb8307b6c` · 3907746 字节 | ✅ 与 SHA256SUMS 一致 |

**命令原文**

```bash
$ stat -c '%s %n' db-mysql-0.7.1.tar.gz
1621584 db-mysql-0.7.1.tar.gz
$ sha256sum db-mysql-0.7.1.tar.gz
228b7c8b21d992b2200e5db788b3356a53af61e11f32f2657f7ca46878a538f9  db-mysql-0.7.1.tar.gz
$ cd <extracted> && sha256sum -c SHA256SUMS
info.json: OK
bin/db-mysql: OK          # 退出码 0
```

### 1.1 `info.json.size_bytes` 与实测差 1 的口径（不是缺陷）

`size_bytes` 是**自指估算值**：它写在 `info.json` 里，而 `info.json` 又被打进 tarball，改这个数字会改变 deflate 块边界。`kore-plugins/scripts/validate-index.sh` 文件头已把该口径写死为权威说明——「索引与下载校验一律以 **release 资产实测 size** 为准；`info.json` 的 `size_bytes` 仅作预检参考，不作为判定依据」，偏差实测可达 −29..+32 且非单调。

本机抽验（同仓历史版本）也印证该字段不能当判据：

| 版本 | tarball 实测 | info.size_bytes | 差 |
| --- | --- | --- | --- |
| 0.5.3 | 1581028 | 1581026 | −2 |
| 0.6.2 | 1583090 | 1583092 | +2 |
| 0.7.1 | **1621584** | 1621583 | −1 |

**因此 `index/plugins.json` 的 `size_bytes` 写实测 1621584**（与 24 条索引现有条目口径一致：`index.size_bytes == real` 在 24 条中 23 条成立，仅 monitor 0.6.0 沿用 info 值）。

## 2. 索引仓改动（一次提交）

`kore-plugins` commit **`fc2c05419c3eb19b7d05b7abcfcbf30eacf44ffa`** `[agent:index-dbm-071] chore(index): 收录 db-mysql 0.7.1 并重签`，7 文件：

| 文件 | 改动 |
| --- | --- |
| `index/plugins.json` | `version` 0.6.2→**0.7.1**；`sha256`→`228b7c8b…78a538f9`；`size_bytes` 1583090→**1621584**；`download_url`→`…/v0.7.1/db-mysql-0.7.1.tar.gz` |
| `index/versions.lock.json` | **追加** `db-mysql@0.7.1`（历史 0.1.0→0.6.2 共 10 条不删）；序列 0.6.2 → 0.7.1 |
| `presets/db-only.json` / `full.json` / `web-pro.json` | 钉版本 `"0.6.2"` → `"0.7.1"`（三处，`desired` 不变） |
| `market/plugins.js` | 由 `build-market.sh` 从索引重建（24 插件 / 3806 字节） |
| `index/plugins.json.sig` | 长私钥重签（公钥常量不变，无需重编 `kored`） |

**0.7.0 为何不进账本**：上游 `959cbe5` 明示「旧 0.7.0 包已删除作废」，本机 `dist/` 已无该文件；且 `validate-index.sh` 第 1b 步本身拒绝同 `id@version` 换 sha。故锁定序列为 `0.6.2 → 0.7.1`，属预期，不是漏收。

提交纪律：`git commit -s`（DCO）、精确 `git add` 7 个文件、无 amend / 无 push。提交后工作树仅余两个既存未跟踪项（`.tmp-validate-out.txt`、`dist/`，非本次改动）。

## 3. 门禁退出码（全部本机实跑）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh` | **0** | `[OK] 生成 …/market/plugins.js：24 个插件（3806 字节）` |
| 2 | `bash scripts/sign-index.sh` | **0** | `[OK] 已用长期密钥签名（公钥常量不变…）` |
| 3 | `bash scripts/validate-index.sh`（**全量验签**，未设 `KORE_INDEX_SKIP_SIG`） | **0** | `schema…（24 条）` / `版本单调递增…（基线 24 条）` / `预设引用可解析（47 条引用）` / `market 逐字节一致（24 个插件）` / `ed25519 签名验证通过` / `索引校验全部通过` |
| 4 | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 5 | `bash scripts/validate-presets.sh` | **0** | `8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |
| 6 | `make --no-print-directory market-check`（kore 仓） | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 7 | `bash scripts/docs-check.sh`（kore 仓，文档改动后） | **0** | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）` |

第 3 步必须全量验签：`KORE_INDEX_SKIP_SIG=1` 只许用于 PR 侧 schema 校验，判定「索引可发布」的场合不得用跳过模式的退出码作证据（该脚本文件头禁止场景原文）。

## 4. `store-check` / `presets-check` 的 FAIL 与本改动无关（基线证伪）

两次门禁各出现过 FAIL，均**用改动前的索引做基线对照**或**三次复跑**证伪：

### 4.1 `store-check` exit 1 —— 未收录的在途仓

`bash scripts/store-check.sh` → **24 pass / 3 fail / 0 warn，exit 1**。3 个 FAIL 全在 `kore-plugin-network`（缺 `info.json` / `Makefile` / `CHANGELOG.md`）、`kore-plugin-service`（缺 `info.json` / `Makefile` / `CHANGELOG.md`）、`kore-plugin-sysconfig`（缺 `Makefile` / `CHANGELOG.md`）——三者**都不在索引 24 条 id 里**，且 `kore-plugin-network` / `kore-plugin-service` 连 `.git` 都没有（新建未提交仓）。

**基线对照**（用 `fc2c054` 之前的 `plugins.json` + `versions.lock.json` 跑同一命令）：

```
store-check: 24 pass, 3 fail, 0 warn      基线退出码=1
DIST 检查: 248 一致 / 0 缺件跳过 / 31 索引未收录跳过     ← 改前
DIST 检查: 249 一致 / 0 缺件跳过 / 30 索引未收录跳过     ← 改后（0.7.1 进账本，一致数 +1、未收录 −1）
```

FAIL 集合与改前完全相同 ⇒ 与本改动无关。**db-mysql 行 `[OK]`**，且 `DIST 检查` 一致数 248→249 正是「新包已被账本收录并比对通过」的正向证据（0 warn，无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT`）。

### 4.2 `presets-check` —— 首跑 exit 1，复跑两次 exit 0

首跑 `8 pass, 20 warn, 3 fail`（exit 1），`判据② 实跑` 报 `PASS 20 / 不通过 3`；随后两次连跑均 `8 pass, 20 warn, 0 fail`、`判据② 实跑 PASS 23 / 不通过 0`、`判据① 实跑 PASS 23`、**exit 0**。

判据② 是 `GOWORK=off go test ./tests/fault/...` 的**真跑**，而多个插件仓当前有他人未提交的在途改动（并发 agent 正在改 `tests/fault/*`），编译结果随工作树漂移。`presets-check` 的输出中**不含任何 db-mysql 相关 FAIL**，预设行 `db-only / full / web-pro` 全 `[OK]`。

**并存事实（不写成我的实测）**：并发 agent `index-ssl-090` 报告其在另一次运行时看到 `presets-check` 唯一 FAIL 为 `waf: tests/fault/real_cgroup_test.go:25:33 not enough arguments in call to newRealFaultChannel`（waf 仓 5 个 `tests/fault/real_*_test.go` 未提交），另一次为 `ssh-guard: undefined: newFaultScopeUnit`。二者都是他人 in-flight 引发的编译漂移，同样与索引收录无关。

**残余风险（如实披露）**：`presets-check` 的判据② 真跑依赖兄弟仓工作树干净度，在并发写期间不是稳定绿；本任务收口以其后两次连跑 exit 0 为准，不代表仓库任意时刻恒绿。

## 5. 文档更新（kore 仓，一次提交）

三份文档的 db-mysql 行更新为 0.7.1 与真实能力面，**只改 db-mysql 行，不动相邻行**：

| 文件 | 改动要点 |
| --- | --- |
| `docs/PARITY-GAP.md:32` | 版本 `0.6.2`→`0.7.1`；能力补「表数据 / 表结构 / 索引 / `explain`」；补真机双服务端审计修复（8 处，`959cbe5`）；证据列追加本文件 |
| `docs/FEATURE-PARITY.md:34` | `dist / 索引已同步（当前 db-mysql 0.7.1）`；补表数据/表结构/索引/EXPLAIN 能力与 **16→26 方法**（实测：0.6.2 包内 16 方法、0.7.1 `info.json` 26 方法）；补 MariaDB 方言识别与 `IS NULL` 语义修复 |
| `docs/PLUGIN-CATALOG.md:31` | 对标列 `MySQL 管理/慢查询` → `MySQL/MariaDB 管理 + 表数据/表结构/索引/EXPLAIN（当前 0.7.1：26 方法；…双服务端审计修复）`，与同表 `db-postgres`（31 方法）/ `redis`（30 方法）行写法对齐 |

**主动收敛的两处越界（自我纠偏，留痕）**：

1. 曾把 CATALOG 的 `capabilities` 列加 `system:admin`；核对后发现 0.6.2 与 0.7.1 的 `info.json.capabilities` **同为 `["system:admin"]`**，该列本就不区分 method 级 capability，且同表 `db-postgres` / `redis` 行同写法 → 已回退，不在本卡修既有文档漂移。
2. 曾写「13→26 方法」；实测 0.6.2 包内 `method_capabilities` = **16** 条 → 已改为「16→26 方法」。

## 6. 提交与写域核对

```bash
# kore-plugins
$ git rev-parse HEAD
fc2c05419c3eb19b7d05b7abcfcbf30eacf44ffa
$ git log --oneline -1
fc2c054 [agent:index-dbm-071] chore(index): 收录 db-mysql 0.7.1 并重签

# kore
$ git rev-parse HEAD
42503f17c6a374e186d5631ebc7a4e10f07eb8b1
```

- 两仓各**一次**提交；均精确 `git add`，未 `git add .`、未 `--amend`、未 push（按任务要求）。
- `kore-plugins` 提交前 `git diff --cached --name-only` 逐条核对 = 7 个白名单文件，无夹带。
- `kore` 侧只提交 `docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md` + 本文件；工作树中 `web/backups.js`、`web/ssl.js`、`web/style.css` 及大量 `.agents/verify/*` 未跟踪项均为他人 in-flight，一律不碰（G-08 / G-12）。

## 7. 残余与交接

1. **未 push**：按任务指令只提交不推送。`kore-plugins` 提交后 `index-ssl-090` 已在其上追加 `7b2756e`（ssl 0.9.0），本卡提交未被覆盖。
2. **release 资产未验证可达**：本机出网对 `github.com` 是 TLS 阻断（`SSL routines::unexpected eof while reading`，对 `kore-plugin-site` 等所有仓库同样复现，属环境限制非本卡缺陷）。因此 `download_url` 的 404/200 未能实测，`download_url` 依上游既有命名约定生成（`.../releases/download/v<ver>/<id>-<ver>.tar.gz`，与 0.6.2 及全部 23 条一致）。**该 URL 的可用性需在有网环境或 release 发布动作中复核。**
3. **上游 tag 未打**：`kore-plugin-db-mysql` 远端最新 tag 为 `v0.5.3`，本地 `v0.6.2` / `v0.7.1` 均无 tag、`dist/` 未提交（`dist/` 不入库）。索引已指向 `v0.7.1` 的 release 路径——**发布侧仍需打 `v0.6.2` / `v0.7.1` tag 并上传 dist 资产，否则用户点击下载会 404**。这是本卡的硬前置风险，已同步 lead。
4. **`presets-check` 稳定性**：见 §4.2，判据② 真跑受兄弟仓 in-flight 影响。
5. **`store-check` exit 1 为既存**：见 §4.1，来自未收录的新建仓，需在对应卡修，不属本卡。
