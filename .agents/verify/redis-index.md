# 索引收录 redis 0.6.2 并重签（task-134）验收报告

> 执行 agent：`[agent:redis-index]` · 日期：2026-12-01 · 类型：发布侧执行（索引收录 + 重签 + 门禁 + 活文档）
> 写域：`kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/**`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、本文件。
> 取证现场：kore-plugins `main` 基线 `2215031`；kore `main` 基线 `1bf2cc0`；插件仓 `kore-plugin-redis` HEAD `bb6a714`（`[agent:redis-timeout-msg] fix(redisop): 统一超时文案并接线 timeoutError`，dist `0.6.2` 产出提交）。
> 纪律：未 push、未 `amend`、未 `git add .`；门禁脚本 / 插件仓 / 他人写域文件零改动；未改主实例运行态配置、未碰 8787 与 `.kore-local-*`。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| dist 自算 | ✅ sha256 = `08cbc73e…a254`，size = `1521307`，与任务卡期望、`.sha256` 伴生文件、包内 `SHA256SUMS` 一致 | §1 |
| 包内 info | ✅ `version=0.6.2`、`lifecycle=lazy`、`depth_level=production`、`entry=bin/redis`、`requires_kore=>=0.1.0 <0.2.0`、`conflicts=[]`、`scenario_tags=[data, ops]` | §1 |
| entry↔dist | ✅ 包内 `bin/redis` 与工作区 `bin/redis` 同 sha256 `17ca4801…0260`，且与包内 `SHA256SUMS` 逐字一致 | §1 |
| 索引条目 | ✅ redis 0.6.2：version / sha256 / size_bytes(实测) / download_url 与 dist 逐字一致 | §2 |
| 版本账本 | ✅ `versions.lock.json` 追加 0.6.2；严格递增、同版本唯一 sha | §3 |
| 预设 | ✅ 2 个引用文件（db-only / full）精确版本 0.6.1→0.6.2；8 预设 / 24 索引插件 0 FAIL / 0 WARN | §3 |
| 重签 | ✅ 长期私钥重签，**内置公钥全量验签通过**（公钥常量未变） | §4 |
| 门禁 | ✅ kore-plugins 5 项 + kore 3 项全部 exit 0 | §4 |
| 活文档 | ✅ PARITY-GAP 0.6.1→0.6.2；FEATURE-PARITY 补当前版本标注；PLUGIN-CATALOG 无「当前版本」字段，不动 | §5 |
| 提交 | ✅ kore-plugins 一次 + kore 一次（本文件与文档同提交），均带 `[agent:redis-index]` | §7 |

**一句话**：redis 0.6.2 已按「实测 sha/size → 索引 + 账本 + 预设 → 市场页重建 → 长期钥重签 → 全量验签」闭环收录，kore 侧 3 道发布门禁全绿。

## 1. dist 复核（自算，不采信任务卡与伴生文件）

```console
$ cd kore-plugin-redis
$ sha256sum dist/redis-0.6.2.tar.gz
08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254  dist/redis-0.6.2.tar.gz
$ stat -c '%s' dist/redis-0.6.2.tar.gz
1521307
$ cat dist/redis-0.6.2.tar.gz.sha256
08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254  redis-0.6.2.tar.gz
$ tar -tzf dist/redis-0.6.2.tar.gz
info.json
bin/
bin/redis
SHA256SUMS
```

任务卡期望 sha256 `08cbc73e…`、size `1521307`——**实测逐位一致**；伴生 `.sha256` 与实测同值。

包内 `info.json` 关键字段（`tar -xzf … info.json` 原文解析）：

| 字段 | 值 |
| --- | --- |
| `id` / `version` | `redis` / `0.6.2` |
| `protocol` | `kore.plugin.v1` |
| `lifecycle` / `depth_level` | `lazy` / `production` |
| `entry` | `bin/redis` |
| `capabilities` / `method_capabilities` | `["system:admin"]` / 21 个方法（11 read + 10 admin） |
| `requires_kore` | `>=0.1.0 <0.2.0` |
| `depends_on` / `conflicts` | `[]` / `[]` |
| `scenario_tags` | `["data", "ops"]` |
| `resources` | memory 6 MB / cpu 15% / pids_max 16 |
| `size_bytes`（包内自指估算） | `1521309` |

包内摘要自洽（`SHA256SUMS` 逐条实测复核）：

| 文件 | 实测 sha256 | 与包内 `SHA256SUMS` |
| --- | --- | --- |
| `info.json` | `c87aeeb0105dffcddc449eed2f80bc20d419c73a49d61fa387604a8c0c11d305` | ✅ 一致 |
| `bin/redis` | `17ca480173da1b1307966b676ed52cbf6e0bd80a52a8cd185d69191cc70f0260` | ✅ 一致 |

**entry↔dist 证据**：`sha256sum bin/redis`（工作区）与 `tar -xOzf dist/redis-0.6.2.tar.gz bin/redis | sha256sum`（包内）同为 `17ca480173da1b1307966b676ed52cbf6e0bd80a52a8cd185d69191cc70f0260`；`info.json.entry` 指向 `bin/redis`，三处自洽。

**口径说明**：包内 `size_bytes=1521309` 与实际包体 `1521307` 差 +2，属 `validate-index.sh` 文件头定义的「自指估算值」正常区间（info.json 自身入包，改数字会改包体；插件 Makefile 的收口判据为 ≤2 字节）。索引 `size_bytes` 按**发布资产实测**填 `1521307`，与 `kore-plugins/AGENTS.md`「值必须来自插件仓产物」一致。

## 2. 索引条目 ↔ dist 对照

`index/plugins.json` 的 redis 条目（改动后原文）：

| 字段 | 索引值 | dist / 包内现场 | 判定 |
| --- | --- | --- | --- |
| `version` | `0.6.2` | 包内 `info.json.version=0.6.2` | ✅ |
| `sha256` | `08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254` | `sha256sum dist/redis-0.6.2.tar.gz` 同值 | ✅ |
| `size_bytes` | `1521307` | `stat -c %s` 同值 | ✅ |
| `download_url` | `https://github.com/kore-pl/kore-plugin-redis/releases/download/v0.6.2/redis-0.6.2.tar.gz` | 仓库 / tag / 文件名与 dist 命名一致 | ✅ |
| `depth_level` / `lifecycle` | `production` / `lazy` | 包内 `info.json` 同值 | ✅ |
| `requires_kore` | `>=0.1.0 <0.2.0` | 包内 `info.json` 同值 | ✅ |
| `depends_on` / `conflicts` / `scenario_tags` | `[]` / `[]` / `["data","ops"]` | 包内 `info.json` 同值 | ✅ |

其余字段（`name` / `id`）未动；24 条索引总数不变。市场页 redis 行已随索引重建：`"id":"redis", …, "version":"0.6.2", "depth_level":"production"`。

## 3. 版本账本与预设

**versions.lock.json**：`redis` 历史尾部由 `0.6.1` 追加为 `…, 0.6.0, 0.6.1, 0.6.2`（只追加，不删历史）：

| 版本 | sha256 |
| --- | --- |
| `0.6.0`（既有） | `3088ef0ee71808c4efbabf569006e814ecce9a22175bd13d1819ea5abb3b01fc` |
| `0.6.1`（既有） | `f5fa0dc7727bde57e81415f38b99f4b8443d077cc5002a42b009b234cbb2fde9` |
| `0.6.2`（本轮追加） | `08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254` |

`validate-index.sh` 判据：版本严格递增、同 `id@version` 唯一 sha、索引与账本最新一条逐字一致——均通过（§4）。

**presets**：`grep -n '"redis"' presets/*.json` 仅 2 处引用且均带精确版本，逐文件改精确版本（`id` / `desired` 不动）：

| 文件 | 引用位置 | before | after | desired |
| --- | --- | --- | --- | --- |
| `presets/db-only.json` | 第 29-31 行 | `0.6.1` | `0.6.2` | `enabled` |
| `presets/full.json` | 第 84-86 行 | `0.6.1` | `0.6.2` | `disabled` |

`validate-presets.sh`：8 个预设 / 24 个索引插件 / **0 FAIL / 0 WARN**（各预设常驻 ≤1、合计体积代理 0.00–12.85 MiB，远低于 48 MiB 红线）。

## 4. 门禁（命令 + 退出码 + 关键输出）

### 4.1 kore-plugins（发版侧）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh` | **0** | `[OK] 生成 …/market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| 2 | `bash scripts/sign-index.sh` | **0** | `[OK] 已用长期密钥签名（公钥常量不变，无需 make build / 重启 kored）` |
| 3 | `bash scripts/validate-index.sh` | **0** | `[INFO] 签名校验：开启（ed25519 全量验签）` → schema 24 条 OK → 账本 24 条 OK → 预设 47 条引用 OK → market 逐字节一致 → `[OK] ed25519 签名验证通过（内置公钥）` → `[OK] 索引校验全部通过` |
| 4 | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 5 | `bash scripts/validate-presets.sh` | **0** | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

签名物与生成物 sha256：`index/plugins.json` = `5b21b73c831898a4a0e6141e26b3a3aa30f056299aeb6fd14ccb81a0fcd9f553`，`index/plugins.json.sig` = `2a5a41765d3a6f235da8528ce4dcdae1762664a731e6ac69ea81cd2a693ade07`，`market/plugins.js` = `701f2785f366e48e2db01b05da87b6f4348b427e81904b1cd8bc99ea089cc99e`。

### 4.2 kore（消费侧）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/store-check.sh` | **0** | `store-check: 24 pass, 0 fail, 3 warn`；`DIST 检查(按 dist 文件计): 241 一致 / 0 缺件跳过 / 27 索引未收录跳过`（redis 0.6.2 已由「未收录跳过」转为「一致」） |
| 2 | `bash scripts/presets-check.sh`（`GOCACHE` 指向工作区隔离缓存，`GOTMPDIR` 不注入） | **0** | `depth_level 核对: 24 个已收录插件 · 不一致 0 条`；`production 声明核对: 23 条 · 判据①②硬判据通过 23 条`；`判据② 实跑 23/23 PASS（25.1s）`；`判据① 实跑 23/23 PASS（25.3s）`；`presets-check: 8 pass, 20 warn, 0 fail` |
| 3 | `make --no-print-directory market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |

说明 ①：presets-check 的 20 条 WARN 全部是既有「合成故障已登记（期限 v1.1）」登记行（含 redis 一行，其理由已写明 kill/容器停机/ENOSPC/超时/cgroup 五类真实注入 + 仅剩 19 方法级 `NewFaultError` 矩阵），非本轮引入、不阻断；`0 fail` 为硬判据结论。
说明 ②（诚实披露）：本轮首次跑 presets-check 时我额外导出了长路径 `GOTMPDIR=.verify-tmp-redis-index`，runtime-node / runtime-python / ssh-guard 的 3 条 boundary 用例因 UDS `sun_path` 超限 FAIL（0.0–5.3s）；去掉该变量重跑即 23/23 PASS。这是**取证环境问题**（脚本只为 fault runner 设短 `/tmp`，boundary runner 继承父环境），不是仓库红灯，也未改造门禁脚本。

## 5. 活文档回写

| 文档 | before | after | 依据 |
| --- | --- | --- | --- |
| `docs/PARITY-GAP.md` §1 能力账 | `redis 0.6.1` | `redis 0.6.2` | 索引 + 包内 `info.json` 均为 0.6.2 |
| `docs/FEATURE-PARITY.md` Redis 行 | 无当前版本标注 | 补 `**dist / 索引已同步（当前 \`redis\` 0.6.2，production）**` | 与同表 runtime-php / runtime-node / db-mysql 等行的既有「当前版本」写法对齐 |
| `docs/PLUGIN-CATALOG.md` | — | **未改** | 全表无「当前版本」列；§13 的 `kore-plugin-redis | M3 | v0.3.0` 是「首个可发布版本」历史，按既有口径保留 |

**范围外披露**：`docs/PLUGIN-MATURITY.md:68` 的「当前索引版本」快照仍写 `redis 0.6.1`（该行为 2026-11-30 复核快照，文件自身口径明确「以 `index/plugins.json` 为准、旧值不逐条回填」）。该文件不在本卡写域，未改。

## 6. 改动清单（精确路径）

| 仓库 | 文件 | 变化 |
| --- | --- | --- |
| kore-plugins | `index/plugins.json` | redis 条目 version/sha256/size_bytes/download_url |
| kore-plugins | `index/versions.lock.json` | 追加 0.6.2 |
| kore-plugins | `index/plugins.json.sig` | 长期钥重签 |
| kore-plugins | `market/plugins.js` | 重建市场页（redis 0.6.2） |
| kore-plugins | `presets/db-only.json`、`presets/full.json` | 精确版本 0.6.2 |
| kore | `docs/PARITY-GAP.md`、`docs/FEATURE-PARITY.md` | 回写 0.6.2 |
| kore | `.agents/verify/redis-index.md` | 本报告 |

未提交的既有未跟踪物：`kore-plugins/.tmp-validate-out.txt`、`kore-plugins/dist/`（非本轮产生，未纳入提交）；`kore-plugin-redis/dist/` 为构建产物，不入库。

## 7. 提交

| 仓库 | 提交 | 内容 |
| --- | --- | --- |
| kore-plugins | `8ff907a3c03faa59ad3886c1efed4b115ff613f5`（`[agent:redis-index] chore(index): 收录 redis 0.6.2 并重签（task-134）`） | 上述 6 个文件，一次提交（`6 files changed, 12 insertions(+), 8 deletions(-)`） |
| kore | 与本报告同一提交（`[agent:redis-index] docs(parity): 回写 redis 0.6.2 并补索引验收报告（task-134）`）；自引用无法预写 sha，取 `git log -1 --format=%H -- .agents/verify/redis-index.md` | 2 份文档 + 本报告，一次提交 |

两条提交均按 G-12 用 `git commit -m … -- <精确路径>` 一步到位，未 `add .`、未 `amend`、未 push；提交前 `git diff --cached --name-only` 为空。

## 8. 残余风险与边界

- **签名**：本轮用仓库外长期私钥重签，内置公钥常量未变，全量验签通过；私钥路径/内容未写入本报告、未进日志。
- **商店生效时机**：运行中的主实例未重启，且本轮**未改**主实例运行态配置（G-29）；已签名索引与市场页已落盘，消费者下次读取/重启后可见 0.6.2。
- **store-check 3 条 WARN（非本轮、非本卡写域）**：`kore-plugin-redis/README.md:139`、`CONTRIBUTING.md:29`、`CONTRIBUTING.md:68` 仍引用 `dist/redis-0.6.1.tar.gz`（插件仓 `info.json` 已 bump 到 0.6.2，文档未跟），`store-check` 判 WARN 不阻断；建议插件仓 owner 在下个检查点同步，本卡未越域修改。
- **跨仓变更集登记（G-15）**：本卡涉及 kore-plugins + kore 两仓，`.agents/BOARD.md` 的变更集登记不在本卡写域，留给 lead / scribe 收口时登记。
- **验收角色（G-09）**：本报告为**实现侧自证**（命令 + 退出码 + 关键输出均已贴出）；独立 verifier 可按 §4 原样复跑，命令幂等、只读/可重复。
- **presets-check WARN 基线**：20 条合成登记 WARN 与上一轮（task-115）同源，未新增未登记合成；redis 一行的理由由 task-11x 更新为真实注入口径，本轮未改登记文件。
