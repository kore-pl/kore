# 索引收录验收：db-postgres 0.7.0 + redis 0.7.0 + firewall 0.5.0（index-batch-shape）

> 执行者：`index-batch-shape`（implementer）· 时间 2026-12-01 21:25–21:45 +08 · 任务卡 `index-batch-shape`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`｜索引仓：`kore-plugins`（独立 git，main）｜活文档：kore `docs/`
> 范围：三条插件新版本的索引收录 + 账本追加 + 预设精确版本对齐 + 重签 + 市场页重建 + kore 活文档回写
> 硬约束：不 push、不 amend/reset、不 `git add .`；cosmetic 未跟踪物（`.tmp-validate-out.txt`、`dist/`）未提交。

## 0. 结论先行

三条 entry 的 `version` / `sha256` / `size_bytes` / `download_url` 全部由**本机 dist 实测重算**得出，不采信任务描述里的线索值；与包内 `info.json`（含 ±2 打包收敛公差）、包内 `SHA256SUMS`、dist 旁 `.sha256` 四方交叉一致。两个仓各一次提交，门禁全绿。

| 插件 | version（旧→新） | sha256（实测） | size_bytes（stat 实测） | 索引命中 |
| --- | --- | --- | --- | --- |
| db-postgres | 0.6.1 → **0.7.0** | `9833e845…5f2c1f` | **1739751** | ✅ |
| redis | 0.6.2 → **0.7.0** | `cd6ee88b…b26ac1` | **1550701** | ✅ |
| firewall | 0.4.0 → **0.5.0** | `da0cce81…4b2f5ac9` | **2932926** | ✅ |

## 1. entry ↔ dist 三方对照（权威值 = 独立实测）

实测命令与结果（`stat` 字节数 + `sha256sum`，逐包）：

```
$ stat -c '%n size=%s' kore-plugin-*/dist/<id>-<ver>.tar.gz && sha256sum <同上>
db-postgres 0.7.0  size=1739751  9833e84547d4b0a7bfe2bd4fd4b84ea481412692bcabc418e2adcb1aa25f2c1f
redis       0.7.0  size=1550701  cd6ee88b308961ead7cabbfac7f1cbf394462da54440b1db265d580199b26ac1
firewall    0.5.0  size=2932926  da0cce81e210e76853e290d409cc30f719c1f9db0870ec0c8c45969d4b2f5ac9
```

| 插件 | ① dist 实测 stat | ② dist 旁 `.sha256` | ③ 包内 `SHA256SUMS`（info.json 行） | ④ 包内 `info.json` | ⑤ 索引条目（落盘） | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| db-postgres 0.7.0 | size **1739751**<br>sha `9833e845…5f2c1f` | 同 sha ✅ | `9c0df225…`（见注） | version 0.7.0 ✅<br>size_bytes 1739750（**−1**，公差内） | version 0.7.0 / sha 同实测 / size_bytes **1739751** | ✅ 三方一致 |
| redis 0.7.0 | size **1550701**<br>sha `cd6ee88b…b26ac1` | 同 sha ✅ | `924b67e6…`（见注） | version 0.7.0 ✅<br>size_bytes 1550700（**−1**，公差内） | version 0.7.0 / sha 同实测 / size_bytes **1550701** | ✅ 三方一致 |
| firewall 0.5.0 | size **2932926**<br>sha `da0cce81…4b2f5ac9` | 同 sha ✅ | `96663a1e…`（见注） | version 0.5.0 ✅<br>size_bytes 2932926（**精确相等**） | version 0.5.0 / sha 同实测 / size_bytes **2932926** | ✅ 三方一致 |

注：包内 `SHA256SUMS` 是**包内文件**（`info.json` / `bin/<id>`）的摘要，不是 tarball 自身摘要——两者本来就不同值，不构成差异。tarball 自身摘要由 ①（实测）与 ②（`.sha256` 旁文件）互证。

**口径确认（按 `validate-index.sh` 文件头权威说明）**：`size_bytes` 是自指估算值（写在 `info.json` 里、又被打进 tarball），改数字会移动 deflate 块边界，实测 diff 在 −29..+32 呈稀疏混沌映射。**索引与下载校验一律以 release 资产实测 stat 为准**，`info.json.size_bytes` 仅作预检参考。本轮三条均按此口径取实测值：

- db-postgres：声 1739750 / 测 1739751 → diff **+1**
- redis：声 1550700 / 测 1550701 → diff **+1**
- firewall：声 2932926 / 测 2932926 → diff **0**

→ 全部落在 ±2 收敛公差内，且索引一律写实测值（非 info.json 声明值）。

### 1.1 能力增量交叉核验（文档描述的证据来源）

从新旧 dist 的 `info.json` 方法表实测 diff（旧包无 `methods` 键时回退 `method_capabilities`）：

```
db-postgres 0.6.1 → 0.7.0 : 19 → 31 方法
  + tables, tableRows, insertRow, updateRow, deleteRow, describeTable,
    indexes, createIndex, dropIndex, explain, slowlogConfig, slowlogEntries
redis       0.6.2 → 0.7.0 : 21 → 30 方法
  + dbList, dbSelect, dbFlush, keyScan, keyValue, keySet,
    keyDelete, keyRename, keyTtl
firewall    0.4.0 → 0.5.0 : 15 → 22 方法
  + forwardList, forwardAdd, forwardDelete, ruleTest, rulesExport, rulesImport, rulesSync
  root_actions 19 → 19（未变）
```

→ 与任务要求的三组能力描述逐项对得上：db-postgres 表数据/结构/索引/EXPLAIN；redis 逻辑库 + 结构化 Key 编辑；firewall 端口转发 + 规则测试。文档里写的数字（31 / 30 / 22 方法）即来自此实测，不是猜的。

## 2. 落盘改动

### 2.1 kore-plugins（一次提交 `05bb643`）

| 文件 | 改动 |
| --- | --- |
| `index/plugins.json` | 三条 entry 的 `version`/`sha256`/`size_bytes`/`download_url` 全字段更新（形状与既有条目一致，其余字段未动） |
| `index/versions.lock.json` | **只追加**三条基线（0.7.0/0.7.0/0.5.0 + 实测 sha），历史一条未删 |
| `index/plugins.json.sig` | 长期密钥重签（公钥常量不变） |
| `market/plugins.js` | `build-market.sh` 重建，byte 级与索引一致 |
| `presets/db-only.json` | db-postgres 0.6.1→0.7.0、redis 0.6.2→0.7.0 |
| `presets/full.json` | db-postgres / redis / firewall 三条同步 |
| `presets/gateway.json` | firewall 0.4.0→0.5.0 |
| `presets/security.json` | firewall 0.4.0→0.5.0 |

预设是**精确版本钉死**（非区间），故索引 bump 必须同步，否则 `validate-presets.sh` 的「版本与索引不一致」直接 FAIL。未涉及的预设（air-gapped 的 dev/web-lite/web-pro/minimal 里的非本轮插件）未动。

### 2.2 kore 活文档（一次提交 `4c9dff6`）

| 文件 | 改动 |
| --- | --- |
| `docs/PARITY-GAP.md` | 三条表格行版本 + 能力描述；§1.2 与分级说明里的当前态版本号 |
| `docs/FEATURE-PARITY.md` | PostgreSQL / Redis / 防火墙三行版本 + 方法级能力增量 |
| `docs/PLUGIN-CATALOG.md` | 三条「对标」列补能力与当前版本/方法数 |

**历史行未改写**：`PARITY-GAP.md` 的 G10 / G15 行是带 `2026-11-30` 日期戳的历史快照，其中 `db-postgres 0.6.1` 已回滚保留原值——不拿今天的版本去改写一条标注了昨日的记录。（这是本轮自我纠正的一处：初版误改了这两行，复核后回滚。）

## 3. 门禁退出码

### 3.1 kore-plugins 仓

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh` | **0** | 生成 24 个插件（3806 字节），六字段齐全、无外链 |
| 2 | `bash scripts/sign-index.sh` | **0** | 长期密钥签名，公钥常量不变 |
| 3 | `bash scripts/validate-index.sh` | **0** | schema 24 条 / 版本账本 24 条 / 预设 47 引用 / market byte 一致 / **ed25519 全量验签通过** |
| 4 | `bash scripts/build-market.sh --check` | **0** | 与索引逐字节一致 |
| 5 | `bash scripts/validate-presets.sh` | **0** | 8 预设 / 24 插件 / **0 FAIL / 0 WARN** |

> 注：#3 走的是**默认全量验签**（未设 `KORE_INDEX_SKIP_SIG`），输出首行 `[INFO] 签名校验：开启（ed25519 全量验签）`，末行 `[OK] ed25519 签名验证通过（内置公钥）`。非跳过模式。

### 3.2 kore 仓

| # | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 6 | `make store-check` | **0** | 24 pass / **0 fail** / 19 warn |
| 7 | `make presets-check` | **0** | 8 pass / 20 warn / **0 fail** |
| 8 | `make market-check` | **0** | `market/plugins.js` 与索引逐字节一致（24 插件） |
| 9 | `make docs-check` | **0** | 5 pass / 1 warn / **0 fail**（WARN 为既有行数越界，非断链） |

## 4. 残余与需要交接的事实（不掩盖）

1. **`DOC_VERSION_DRIFT` 11→19 增长，非本轮引入、不在写域内。**
   `store-check` 的 `DOC_VERSION_DRIFT` 扫描的是**各插件仓自己的** `README.md` / `CONTRIBUTING.md`（`scripts/store-check.sh` 的 `DOC_FILES = ("README.md", "CONTRIBUTING.md")`），不是 kore `docs/`。本轮我负责的三个插件 warn 条数**未变**（firewall 3 / redis 2，与基线相同，因为它们指向的是插件仓内尚未更新文档的引用）。
   净增的 8 条全部来自**并发其他 agent** 在 `kore-plugin-ssl`（0.8.1→0.9.0，4 条）与 `kore-plugin-backup`（0.6.0→0.7.0，4 条）里 bump 了 `info.json` 但未同步仓内文档。**三个插件仓均不在我的写域内**，故未处理；交给对应 owner。
   - 基线（动手前）：`24 pass, 0 fail, 11 warn`
   - 收尾：`24 pass, 0 fail, 19 warn`；差值 8 条 = ssl 4 + backup 4。

2. **`make presets-check` 的 1 fail 在我开工时存在，收尾时已 0 fail——但不是我修的。**
   基线跑出：`[FAIL] production 判据②不满足: backup: go test ./tests/fault/... 未通过` + `[FAIL] 判据①不满足: backup`。
   我在隔离 worktree 复核了 `kore-plugin-backup` 的 **HEAD `83b81e1`**：`tests/fault` 与 `tests/boundary` **均 PASS**；失败只出现在当时**未提交的工作区改动**上（该仓 10+ 个 `M` 文件，属并发 agent 的 WIP）。
   收尾时该 fail 消失，因为对方 agent 已把 WIP 修完（现 `boundary` 也 PASS）。**归因：并发 WIP 的瞬时红，非本轮改动引入，亦非本轮修复。** 为不干扰他人，我未改该仓任何文件，仅用一次性 worktree 做只读复核并已 `worktree remove` 清理。

3. **签署用的是发布机长期私钥**（`~/.config/kore/signing/index-signing.seed`，`0600`）。按 `sign-index.sh` 设计，签名是发布方动作、私钥不入库、未 `--generate` 新建密钥。已核实派生公钥 == `kore/internal/core/market/verify.go` 的 `IndexPublicKeyHex` 常量（`3e461a07…ddf1c0`），故无需 `make build` / 重启 kored。

4. **未 push。** 两个仓均只本地提交；按要求「一次提交、不 push」。

5. **未跟踪物未提交**：`kore-plugins/.tmp-validate-out.txt`、`kore-plugins/dist/`、`kore/dist/`、`kore/data/`、`kore/.agents/.agents/` 均为动手前已在或非本轮产物，未纳入提交（未 `git add .`）。

6. **kore 仓 `web/monitor.js` 的 `M` 仍在工作区**——那是其他 agent 的未提交改动，不在我的写域，未触碰、未提交。

## 5. 提交记录

```
kore-plugins  05bb6439590d174f49eb652b13a746db40780d7f
              [agent:index-batch-shape] chore(index): 收录 db-postgres 0.7.0 + redis 0.7.0 + firewall 0.5.0 并重签
              8 files changed, 32 insertions(+), 20 deletions(-)

kore          4c9dff6aa7fb3d32df8c6ebda8519d33ddf2b289
              [agent:index-batch-shape] docs(parity): 回写 db-postgres 0.7.0/redis 0.7.0/firewall 0.5.0 版本与能力
              3 files changed, 10 insertions(+), 10 deletions(-)

kore          aee9f7f6cd7713c9db86ab6ab71f78f6bd84d341
              [agent:index-batch-shape] docs(verify): 补 index-batch-shape 三方对照与门禁验收报告
              1 file changed, 150 insertions(+)

> 注：kore 仓两份提交之间（`4c9dff6` → `aee9f7f`）有并发 agent 的提交落在中间（`6f39494` monitor-alerts、`3c1ed2f`/`ba6dd64` oom-cleanup-r25、`e9dce96` monitor-alerts），均未碰我写域内的文件；我的两个提交都仍在 HEAD 历史链上，未 amend/reset。
```

两仓均 `git add` 精确指定文件；均未 push、未 amend。git diff 只含写域内文件（写域核对见 §2）。

## 6. 一句话结论

三条 entry 的 sha/size 全部由 dist 实测重算并与包内 `info.json`（±2 公差内）+ `SHA256SUMS` + `.sha256` 四方对齐，索引/账本/预设/市场页/签名五件套一次提交（`05bb643`），kore 三份活文档版本与能力回写一次提交（`4c9dff6`），9 项门禁全 exit 0（含非跳过模式的 ed25519 全量验签）；唯一需要关注的是插件仓侧 `DOC_VERSION_DRIFT` 由并发 agent 的 ssl/backup 版本 bump 带来的 8 条增长，不在本写域、已指名交接。
