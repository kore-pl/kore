# 索引收录 backup 0.7.0 验收（index-bk-070）

> 执行者：`index-bk-070`（索引侧 worker）· 时间 2026-12-01 22:25–22:5x +08
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`
> 对象：`kore-plugin-backup v0.7.0`（commit `f9b6689` + `93e69fc`：恢复还库 / 站点实体恢复 / 按站点·数据库实体备份 / 快照回滚）→ `kore-plugins` 索引 + `kore` 文档
> 口径：四方对照（自算 sha256 / stat 字节 / 包内 `info.json` / 包内 `SHA256SUMS` / 伴生 `.sha256`）+ 门禁命令与退出码 + commit sha，均为本机实跑，未伪造。

## 0. 写域与并发协调

| 项 | 内容 |
| --- | --- |
| 我的写域 | `kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/**`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、`kore/.agents/verify/index-bk-070.md` |
| 并发对象 1 | `index-mon-070`（monitor 0.7.0）：同改三份 docs。索引侧已先落 `e323508`；docs 侧约定**它先提交 PARITY-GAP**，我再写 backup 行 |
| 并发对象 2 | `index-pg-071`（db-postgres 0.7.1）：同改索引 5 文件。已双向确认：我 `010a4b3` 先落，它在其之上改，各自重签 |
| 越界声明 | 未改他人仓、未 push、未 amend、未 `git add .`；他人 untracked（`kore-plugins/.tmp-validate-out.txt`、`kore-plugins/dist/`、`kore/dist/*`、`kore/.agents/verify/screenshots/*` 等）原样未动；**未 add 任何他人验收报告** |

## 1. 四方对照（自算 sha256 / 字节数）

命令与实测输出（工作目录 `kore-plugin-backup`）：

| 来源 | 实测值 | 是否一致 |
| --- | --- | --- |
| `sha256sum dist/backup-0.7.0.tar.gz`（**自算**） | `d0d74076cfda4f5ab95c85d344e8ee96b9aff9ee5723caee611f9f8fe3ab4d8d` | 基准 |
| `stat -c %s dist/backup-0.7.0.tar.gz`（**自算**） | `3080052` | 基准 |
| 伴生 `dist/backup-0.7.0.tar.gz.sha256` | `d0d74076cfda4f5ab95c85d344e8ee96b9aff9ee5723caee611f9f8fe3ab4d8d  backup-0.7.0.tar.gz` | ✅ sha 逐字节一致 |
| 包内 `info.json` → `version` / `size_bytes` | `0.7.0` / `3080050` | ✅ 版本一致；`size_bytes` 差 **−2**（见 §1.1） |
| 包内 `SHA256SUMS` | `61d09b16…33f40  info.json`<br>`d6e46507…0ac73  bin/backup` | ✅ 解包后 `sha256sum -c SHA256SUMS` → `info.json: OK` / `bin/backup: OK`（exit 0） |
| 包内 `manifest.json` → `version` | `0.7.0` | ✅ 与 `info.json` 同步 |
| 索引 `index/plugins.json` backup 条目（写入值） | `version=0.7.0`、`size_bytes=3080052`、`sha256=d0d7407…ab4d8d`、`download_url=…/v0.7.0/backup-0.7.0.tar.gz` | ✅ 与自算 sha + stat 字节一致 |

包成员（`tar -tzf`）：`info.json` / `bin/backup` / `SHA256SUMS` —— 三项显式列条目、无根 `./`，与 `make dist` 的确定性打包契约一致。

### 1.1 `size_bytes` 自指偏差（−2 字节，非缺陷）

包内 `info.json` 声明 `size_bytes: 3080050`，落盘实测 `3080052`，差 **−2**。这是索引仓已明文记录的**自指估算值**现象：`size_bytes` 写在 `info.json` 里、而 `info.json` 又被打进 tarball，改这个数字会移动 deflate 块边界，实测偏差在 **−29..+32** 区间且非单调。

依据（`kore-plugins/scripts/validate-index.sh` 文件头「size_bytes 口径」权威说明）：

> 索引与下载校验一律以 release 资产实测 size 为准；info.json 的 size_bytes 仅作预检参考，不作为判定依据。本脚本只校验它是非负整数（schema 层），不与包体比对。

同库先例（本轮实测复核，同一 `make dist` 收敛机制）：`ssl 0.9.0` 实测 3243662 vs 声明 3243663（−1）、`redis 0.7.0` 实测 1550701 vs 声明 1550700（+1）、`db-mysql 0.7.1` 实测 1621584 vs 声明 1621583（+1）、`monitor 0.7.0` 实测 2860912 vs 声明 2860912（0，命中不动点）。**索引取实测 `3080052`，与先例同口径。**

## 2. 索引改动（kore-plugins，一次提交）

commit：`010a4b3`（`[agent:index-bk-070]`，父 `e323508` = index-mon-070 的 monitor 0.7.0）

| 文件 | 改动 |
| --- | --- |
| `index/plugins.json` | backup：`0.6.0 → 0.7.0`、`size_bytes 1741526 → 3080052`、`sha256 a5043d36… → d0d7407…`、`download_url …/v0.6.0/… → …/v0.7.0/backup-0.7.0.tar.gz` |
| `index/versions.lock.json` | 追加 `backup@0.7.0`（**只追加**，`0.2.0`–`0.6.0` 共 11 条历史全保留；同 `id@version` 换 sha 会被门禁拒绝，故未改历史） |
| `index/plugins.json.sig` | `scripts/sign-index.sh` 用长期 ed25519 私钥重签（公钥常量未变） |
| `market/plugins.js` | `scripts/build-market.sh` 重建（24 插件，3806 字节，backup 行 `0.7.0`，无外链） |
| `presets/db-only.json` | backup 钉版本 `0.6.0 → 0.7.0`（`desired: enabled`） |
| `presets/full.json` | backup 钉版本 `0.6.0 → 0.7.0`（`desired: disabled`） |

预设全量普查：`grep -n '"id": "backup"' presets/*.json` 仅命中 `db-only.json:24`、`full.json:89` 两处，**其余 6 个预设不钉 backup 版本**，无需同步。

提交后 `git status --short` 仅余他人既存 untracked（`.tmp-validate-out.txt`、`dist/`），无残留改动。

## 3. 门禁（命令 + 退出码，全部本机实跑）

### 3.1 kore-plugins（索引仓）

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- | --- |
| 1 | 市场页重建 | `bash scripts/build-market.sh` | **0** | `[OK] 生成 …/market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| 2 | 重签 | `bash scripts/sign-index.sh` | **0** | `[OK] 已用长期密钥签名（公钥常量不变…）` |
| 3 | 全量验签校验 | `bash scripts/validate-index.sh` | **0** | `[INFO] 签名校验：开启（ed25519 全量验签）` + `[OK] schema/必填字段/id 唯一/sha256 格式通过（24 条）` + `[OK] 版本单调递增/同 id@version 唯一 sha（基线 24 条）` + `[OK] 预设引用可解析（占位/已校验 47 条引用）` + `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` + `[OK] ed25519 签名验证通过（内置公钥）` |
| 4 | 市场页只读比对 | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 5 | 预设一致性 | `bash scripts/validate-presets.sh` | **0** | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN`（8 份预设逐条常驻数与体积代理均在红线内） |

> 第 3 项是**全量验签模式**（未设 `KORE_INDEX_SKIP_SIG`），即发布侧判据，不是 PR schema 空窗。

### 3.2 kore（内核仓）

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- | --- |
| 6 | 索引→市场页 | `make market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 7 | 插件仓规范 | `bash scripts/store-check.sh` | **0** | `store-check: 27 pass, 0 fail, 0 warn`；`DIST 检查(按 dist 文件计): 252 一致 / 0 缺件跳过 / 31 索引未收录跳过` |
| 8 | 预设一致性 | `bash scripts/presets-check.sh` | **0** | `presets-check: 8 pass, 20 warn, 0 fail`；`判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0`；`判据① 实跑: 23 个仓 → PASS 23 / 不通过 0`；`depth_level 核对: 24 个已收录插件 · 不一致 0 条` |
| 9 | 文档门禁 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`（1 WARN = 11 份既有文档行数越界，WARN 不阻断；非本轮引入） |

> **store-check 的 0 warn 值得单列**：本轮 `010a4b3` 提交后它当场比对了本地 `dist/backup-0.7.0.tar.gz` 的 sha 与索引账本，`252 一致 / 0 缺件` 即 backup 条目的 `sha256` 与 release 资产逐字节吻合，`DIST_SHA_DIFF` 无一条命中——这是「索引值不是手写的」最硬的一条旁证。
>
> `presets-check` 的 20 条 WARN 全部是 v1.1 期限的**合成故障登记**（`fault-synthetic-pending.txt`），与 backup 收录无关；backup 那一条明写「kill/disk/cgroup + timeout 真实注入已落地，残留仅为 `NewFaultError` 协议码映射」，属既有登记，非本轮新增。

## 4. 文档改动（kore，三份）

每份文档**仅改 backup 一行**，sync 到 0.7.0 的版本与能力口径：

| 文档 | 改动要点 |
| --- | --- |
| `docs/PARITY-GAP.md` | `backup 0.6.0 → 0.7.0`；能力补「恢复还库（两级确认 + 快照回滚 + 回读表数/行数比对）/ 站点实体恢复（经内核受控通道 `POST /api/v1/plugins/site/root-action`）/ 实体维度备份（`backup.targets`）」。**该文件本轮由 `index-mon-070` 持有**（其 monitor 37 行在途），按约定等其提交后我再改 backup 行，行号与最终 sha 见 §4.1 |
| `docs/FEATURE-PARITY.md` | 归属列补「恢复还库 + 快照回滚 + 站点/数据库实体维度」；正文把「索引 0.6.0 共 16 个方法」改为「索引 0.7.0 共 **17 个方法**」，并补 0.7.0 三项能力的实现口径（含「密码只走 `MYSQL_PWD`/`PGPASSWORD`，绝不进 argv」）；S3 按 G-11 不做的既有口径整段保留未删 |
| `docs/PLUGIN-CATALOG.md` | 名称列补「打包/校验 + 恢复还库（含快照回滚）+ 站点实体恢复 + 实体维度备份」；对标列补「本地备份 + 恢复（站点/数据库实体维度，当前 0.7.0：17 方法）」；**capabilities 列按 `info.json` 事实订正**为 `system:admin`（`backup.targets` 为 `system:read`），原 `backup:read`/`backup:write`/`net:write`(S3) 三项在 `info.json` 中并不存在——见 §6 残余 R2 |

### 4.1 kore 提交

kore 侧一次提交：`b15364b`（`[agent:index-bk-070]`，父 `f9dcae9`）。实际用**临时索引** （`GIT_INDEX_FILE` + 基于 HEAD blob 逐行替换，工作树与真实索引均未参与）只带自己那 3 个 hunk，故同文件里 `index-mon-070` 的 monitor 37 行、`index-pg-071` 的 db-postgres 行、他人的 network 行全部原样留在工作树，未被本提交带走（提交后已逐项复核）。

## 5. 门禁覆盖与判据对账

| 任务要求 | 实际执行 | 结论 |
| --- | --- | --- |
| 自算 dist sha256 与 stat 字节，四方对齐 | §1 六源对照 | ✅ 一致（size_bytes 自指偏差 −2 已按权威口径说明） |
| `index/plugins.json` backup 条目更新 | §2 | ✅ |
| `versions.lock.json` 追加 | §2（只追加，历史不删） | ✅ |
| `presets` 钉版本同步 | §2（2 处命中全改） | ✅ |
| build-market / sign-index / validate-index（全量）/ build-market --check / validate-presets 全 exit 0 | §3.1 第 1–5 项 | ✅ 5/5 |
| kore `store-check` / `presets-check` / `market-check` | §3.2 第 6–8 项 | ✅ 3/3 exit 0（store-check 0 fail 0 warn） |
| 三份 docs 版本与能力改 0.7.0 | §4 | ✅ |
| git diff 只含写域 | §0 + §2 + §7 | ✅ |
| kore-plugins 一次提交、kore 一次提交、不 push / 不 amend / 不 `git add .` | §7 | ✅ |

## 6. 残余与如实披露

| # | 项 | 事实 | 影响 / 处置 |
| --- | --- | --- | --- |
| R1 | `size_bytes` 自指偏差 −2 | 包内声明 3080050 / 实测 3080052（§1.1） | **非缺陷**。索引按权威口径取实测值；`make dist` 的 ±2 收敛窗口是设计内的（gzip 对数字位变化有 ±数字节抖动），历史先例同口径 |
| R2 | 三份文档旧的 capabilities 列与 `info.json` 不符（存量） | `PLUGIN-CATALOG` 原写 `backup:read` `backup:write` `system:read` `net:write`(S3)；`info.json` 实为 `capabilities: ["system:admin"]` + `method_capabilities` 内 `system:read`/`system:admin`。`monitor` 行有同型问题（`net:write` 未声明），由 `index-mon-070` 在其验收报告记同编号残余 | 本轮按事实订正 backup 行的 capabilities 并就地标注；`backup:read`/`backup:write`/`net:write` 在插件侧**从未声明**，属文档历史漂移，不影响索引与安装（索引不校验 capabilities 列）。**未扩大改动去改其它插件的同型行**（超写域） |
| R3 | `docs/PLUGIN-MATURITY.md:68` 仍写 `backup 0.6.0` | 该行是「2026-11-30 复核」的**历史快照**，文件自身声明「旧值不逐条回填…当前索引版本以 `index/plugins.json` 为准」 | **不在写域，未改**。按文件自述口径不构成新增漂移；如需刷新由该文档 owner 随发版复核 |
| R4 | `docs/FRONTEND.md` 备份页描述为「恢复到空目录」口径 | 0.7.0 新增还库/站点恢复，前端 `web/backups.js` 已接「识别 → 两级确认 → 回读结果」三步向导（`kore` 侧 `26a66c5` 已提交） | **不在写域**（任务只给三份文档），未改。文档口径与前端实现的差距建议由前端/文档 owner 下一轮收口 |
| R5 | 并发提交吞并（他人） | `1a3d1fe`（`sys-plugin`）把 `index-mon-070` 在 `FEATURE-PARITY`/`PLUGIN-CATALOG` 的 monitor 行一起带走；内容经 mon-070 核对**正确**，不 revert、不改写历史 | 与本任务产物无关，仅留痕：提醒后续同改三份 docs 的 agent，`git commit -- <path>` 提交的是**工作区该路径内容**，文件共享时须走临时索引 |
| R6 | `validate-index.sh` 未校验 capabilities 列 | 该脚本只校验 schema / 必填 / id 唯一 / sha 格式 / 版本账本 / 预设引用 / 验签 / market 一致性，不与插件 `info.json` 的 capabilities 对账 | 属门禁设计边界，非本轮缺陷；文档 capabilities 的正确性靠人工核对（本轮已做） |

## 7. commit 清单

| 仓库 | commit | 说明 |
| --- | --- | --- |
| `kore-plugins` | `010a4b3` | `[agent:index-bk-070] chore(index): 收录 backup 0.7.0（恢复还库/快照回滚/站点实体恢复/实体维度备份）并重签`（父 `e323508`） |
| `kore` | `b15364b` | `[agent:index-bk-070] docs(parity,catalog): backup 版本与能力同步 0.7.0（恢复还库/快照回滚/站点实体恢复/实体维度备份）`（父 `f9dcae9`） |

均**未 push**、**未 amend**、**未 `git add .`**；两仓各一次提交。

## 8. 一句话结论

`backup 0.7.0` 的 dist 四方自算完全对齐（sha `d0d7407…ab4d8d` / 实测 3080052 B / 包内 SHA256SUMS 双项 OK），索引与预设已按实测值收录并重签，索引仓 5 道 + 内核仓 4 道门禁共 9 项全 exit 0（store-check 27 pass / 0 fail / 0 warn），三份文档的 backup 版本与能力已对齐 0.7.0，写域外零改动。
