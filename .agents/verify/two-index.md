# 索引收录 container 0.6.3 + app-deploy 0.4.3 并重签（task-143）验收报告

> 执行 agent：`[agent:two-index]` · 日期：2026-12-01 · 类型：发布侧执行（双条索引收录 + 重签 + 门禁 + 活文档）
> 写域：`kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/**`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、本文件。
> 取证现场：kore-plugins `main` 基线 `8ff907a`；kore `main` 基线 `65a9d40`；`kore-plugin-container` HEAD `c4de0e5`（0.6.3 dist 产出提交）；`kore-plugin-app-deploy` HEAD `7a03363`（0.4.3 dist 产出提交）。
> 纪律：未 push、未 `amend`、未 `git add .`；门禁脚本 / 插件仓 / 他人写域零改动；未改主实例运行态配置、未碰 8787 与 `.kore-local-*`。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| dist 自算（两包） | ✅ container `0a9da00b…f4b2` / `1548504`；app-deploy `2af00245…20b6` / `1709243`，与任务卡期望、`.sha256` 伴生文件、包内 `SHA256SUMS` 一致 | §1 |
| 包内 info | ✅ container `0.6.3` / `lazy` / `production` / entry `bin/container`；app-deploy `0.4.3` / `lazy` / `production` / entry `bin/app-deploy`；`requires_kore` / `conflicts` / `scenario_tags` 已逐项核对 | §1 |
| entry↔dist | ✅ 两包 `bin/<id>` 与工作区同名二进制 sha 逐字一致，且与包内 `SHA256SUMS` 一致（三处自洽） | §1 |
| 索引两条 | ✅ container 0.6.3 / app-deploy 0.4.3：`version` / `sha256` / `size_bytes`（实测）/ `download_url` 与 dist 逐字一致 | §2 |
| 版本账本 | ✅ 两 id 各追加一条；版本严格递增、同 `id@version` 唯一 sha、索引与账本末条一致 | §3 |
| 预设 | ✅ 唯一引用文件 `presets/full.json` 精确版本 `0.6.2→0.6.3`、`0.4.2→0.4.3`；8 预设 / 24 索引插件 **0 FAIL / 0 WARN** | §3 |
| 重签 | ✅ 长期私钥重签，**内置公钥全量验签通过**（公钥常量未变） | §4 |
| 门禁 | ✅ kore-plugins 5 项 + kore 3 项全部 exit 0（另跑 `docs-check` exit 0） | §4 |
| 活文档 | ✅ PARITY-GAP / FEATURE-PARITY 回写两条当前版本；PLUGIN-CATALOG 无「当前版本」字段，不动 | §5 |
| 提交 | ✅ kore-plugins 一次 `c0eecfc` + kore 一次（本文件与文档同提交），均带 `[agent:two-index]` | §7 |

**一句话**：container 0.6.3 与 app-deploy 0.4.3 已按「自算 sha/size → 索引 + 账本 + 预设 → 市场页重建 → 长期钥重签 → 全量验签」闭环收录，kore 侧 3 道发布门禁全绿，市场页与索引逐字节一致。

## 1. dist 复核（自算，不采信任务卡与伴生文件）

### 1.1 container 0.6.3

```console
$ cd kore-plugin-container
$ sha256sum dist/container-0.6.3.tar.gz
0a9da00b2141929d90d240133e3c6f381e1baedf14802a7ae877e7a120ecf4b2  dist/container-0.6.3.tar.gz
$ stat -c '%s' dist/container-0.6.3.tar.gz
1548504
$ cat dist/container-0.6.3.tar.gz.sha256
0a9da00b2141929d90d240133e3c6f381e1baedf14802a7ae877e7a120ecf4b2  container-0.6.3.tar.gz
$ tar -tzf dist/container-0.6.3.tar.gz
info.json
bin/
bin/container
SHA256SUMS
```

任务卡期望 sha256 `0a9da00b…`、size `1548504`——**实测逐位一致**；伴生 `.sha256` 与实测同值。

包内 `info.json` 关键字段（tarball 解出后原文解析）：

| 字段 | 值 |
| --- | --- |
| `id` / `version` | `container` / `0.6.3` |
| `protocol` | `kore.plugin.v1` |
| `lifecycle` / `depth_level` | `lazy` / `production` |
| `entry` | `bin/container` |
| `capabilities` / `method_capabilities` | `["system:read","system:admin"]` / 15 个方法（7 read + 8 admin） |
| `requires_kore` | `>=0.1.0 <0.2.0` |
| `depends_on` / `conflicts` | `[]` / `[]` |
| `scenario_tags` | `["ops"]` |
| `resources` | memory 6 MB / cpu 15% / pids_max 16 |
| `size_bytes`（包内自指估算） | `1548506` |

包内摘要自洽（`sha256sum -c SHA256SUMS` 逐条复核）：

| 文件 | 实测 sha256 | 与包内 `SHA256SUMS` |
| --- | --- | --- |
| `info.json` | `704477161489c95a9db7c10bdbfd202f08a135d4b3ae44438d5864112dc00a9e` | ✅ 一致 |
| `bin/container` | `fd59bf341c540d0a813bab71a40b3f0f6040f1d4c260f53c4b4cd875af12fb5f` | ✅ 一致 |

**entry↔dist 证据**：工作区 `kore-plugin-container/bin/container` 与 `tar -xzf … bin/container` 解出的文件 sha256 同为 `fd59bf341c540d0a813bab71a40b3f0f6040f1d4c260f53c4b4cd875af12fb5f`；`info.json.entry` 指向 `bin/container`，三处自洽。

**口径说明**：包内 `size_bytes=1548506` 与实际包体 `1548504` 差 +2，属 `validate-index.sh` 文件头定义的「自指估算值」正常区间（info.json 自身入包，改数字会改包体；插件 Makefile 收口判据为 ≤2 字节）。索引 `size_bytes` 按**发布资产实测**填 `1548504`，与 `kore-plugins/AGENTS.md`「值必须来自插件仓产物」一致。

### 1.2 app-deploy 0.4.3

```console
$ cd kore-plugin-app-deploy
$ sha256sum dist/app-deploy-0.4.3.tar.gz
2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6  dist/app-deploy-0.4.3.tar.gz
$ stat -c '%s' dist/app-deploy-0.4.3.tar.gz
1709243
$ cat dist/app-deploy-0.4.3.tar.gz.sha256
2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6  app-deploy-0.4.3.tar.gz
$ tar -tzf dist/app-deploy-0.4.3.tar.gz
info.json
bin/
bin/app-deploy
SHA256SUMS
```

任务卡期望 sha256 `2af00245…`、size `1709243`——**实测逐位一致**；伴生 `.sha256` 与实测同值。

包内 `info.json` 关键字段：

| 字段 | 值 |
| --- | --- |
| `id` / `version` | `app-deploy` / `0.4.3` |
| `protocol` | `kore.plugin.v1` |
| `lifecycle` / `depth_level` | `lazy` / `production` |
| `entry` | `bin/app-deploy` |
| `capabilities` / `method_capabilities` | `["system:admin"]` / 11 个方法（4 read + 7 admin） |
| `requires_kore` | `>=0.1.0 <0.2.0` |
| `depends_on` / `conflicts` | `[]` / `[]` |
| `scenario_tags` | `["app","web"]` |
| `resources` | memory 8 MB / cpu 20% / pids_max 16 |
| `size_bytes`（包内自指估算） | `1709244` |

包内摘要自洽：

| 文件 | 实测 sha256 | 与包内 `SHA256SUMS` |
| --- | --- | --- |
| `info.json` | `0145814ffa2d4f7d00ad9de0edd1daf2f54b9da310972709f2e0e2c5ec466142` | ✅ 一致 |
| `bin/app-deploy` | `94f1e4ba3cac9669f5154422b5960d5c9500c9479eb8df5424169bda1c939c1a` | ✅ 一致 |

**entry↔dist 证据**：工作区 `kore-plugin-app-deploy/bin/app-deploy` 与包内同名文件 sha256 同为 `94f1e4ba3cac9669f5154422b5960d5c9500c9479eb8df5424169bda1c939c1a`；`info.json.entry` 指向 `bin/app-deploy`。
包内 `size_bytes=1709244` 与实测包体 `1709243` 差 +1，同属自指估算正常区间；索引按实测填 `1709243`。

## 2. 索引条目 ↔ dist 对照

`index/plugins.json` 两条改动后原文与 dist 现场对照：

| 字段 | container | app-deploy | dist / 包内现场 | 判定 |
| --- | --- | --- | --- | --- |
| `version` | `0.6.3` | `0.4.3` | 包内 `info.json.version` 同值 | ✅ |
| `sha256` | `0a9da00b2141929d90d240133e3c6f381e1baedf14802a7ae877e7a120ecf4b2` | `2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6` | `sha256sum dist/*.tar.gz` 同值 | ✅ |
| `size_bytes` | `1548504` | `1709243` | `stat -c %s` 同值 | ✅ |
| `download_url` | `…/v0.6.3/container-0.6.3.tar.gz` | `…/v0.4.3/app-deploy-0.4.3.tar.gz` | 仓库 / tag / 文件名与 dist 命名一致 | ✅ |
| `depth_level` / `lifecycle` | `production` / `lazy` | `production` / `lazy` | 包内 `info.json` 同值 | ✅ |
| `requires_kore` | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.2.0` | 包内 `info.json` 同值 | ✅ |
| `depends_on` / `conflicts` / `scenario_tags` | `[]` / `[]` / `["ops"]` | `[]` / `[]` / `["app","web"]` | 包内 `info.json` 同值 | ✅ |

其余字段（`id` / `name`）未动；24 条索引总数不变。市场页两行已随索引重建：`"id":"container", … "version":"0.6.3"`、`"id":"app-deploy", … "version":"0.4.3"`。

## 3. 版本账本与预设

**versions.lock.json**：两个 id 历史尾部各追加一条（只追加，不删历史）：

| id | 上一版（既有） | 本轮追加 |
| --- | --- | --- |
| `container` | `0.6.2` / `59f0fd70c3d4661352a3218e15f075098710a428f2296160f3247cc2ccee1d6a` | `0.6.3` / `0a9da00b2141929d90d240133e3c6f381e1baedf14802a7ae877e7a120ecf4b2` |
| `app-deploy` | `0.4.2` / `9cb53ea2a7fc0d0cbc3ae4b93ba304078bc13d65442e33a1aced26f94899e9f9` | `0.4.3` / `2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6` |

`validate-index.sh` 判据：版本严格递增、同 `id@version` 唯一 sha、索引与账本末条逐字一致——均通过（§4）。

**presets**：`grep -n '"container"\|"app-deploy"' presets/*.json` 仅 `presets/full.json` 两处引用且均带精确版本；逐文件改精确版本（`id` / `desired` 不动，其余 7 个预设不引用这两条，未改）：

| 文件 | 引用 | before | after | desired |
| --- | --- | --- | --- | --- |
| `presets/full.json` | 第 104-106 行 | `0.6.2` | `0.6.3` | `disabled` |
| `presets/full.json` | 第 109-111 行 | `0.4.2` | `0.4.3` | `disabled` |

`validate-presets.sh`：8 个预设 / 24 个索引插件 / **0 FAIL / 0 WARN**（full 常驻 1/3、体积代理 5.53 MiB，远低于 48 MiB 红线）。

## 4. 门禁（命令 + 退出码 + 关键输出）

### 4.1 kore-plugins（发版侧，全部在 `kore-plugins` 目录执行）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh` | **0** | `[OK] 生成 …/market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| 2 | `bash scripts/sign-index.sh` | **0** | `[OK] 已用长期密钥签名（公钥常量不变，无需 make build / 重启 kored）` |
| 3 | `bash scripts/validate-index.sh` | **0** | `[INFO] 签名校验：开启（ed25519 全量验签）` → schema 24 条 OK → 账本 24 条 OK → 预设 47 条引用 OK → market 逐字节一致 → `[OK] ed25519 签名验证通过（内置公钥）` → `[OK] 索引校验全部通过` |
| 4 | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 5 | `bash scripts/validate-presets.sh` | **0** | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

签名物与生成物 sha256：`index/plugins.json` = `4a97dcb6c2f21081d197706665333aeb468152a5ab310fa4ce32e0161e15ae73`，`index/plugins.json.sig` = `51e1d9b782a000f3c9bd98019892aa77f739458a69a44068a1240e2aaf299bc6`，`market/plugins.js` = `e1e8640795f1ec9f7fefba359350d0a7ef49e60e73420b5b67b2f8662874694d`。

### 4.2 kore（消费侧，全部在 `kore` 目录执行）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/store-check.sh` | **0** | `store-check: 24 pass, 0 fail, 8 warn`；`DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`（container 0.6.3 / app-deploy 0.4.3 已由「索引未收录跳过」转为「一致」） |
| 2 | `bash scripts/presets-check.sh` | **0** | `depth_level 核对: 24 个已收录插件 · 不一致 0 条`；`production 声明核对: 23 条 · 判据①②硬判据通过 23 条`；`判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.8s`；`判据① 实跑: … PASS 23 / 不通过 0 · 累计 25.7s`；`presets-check: 8 pass, 20 warn, 0 fail` |
| 3 | `make --no-print-directory market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 4 | `bash scripts/docs-check.sh`（活文档改动后补跑） | **0** | `docs-check: 5 pass, 1 warn, 0 fail`（既有 WARN 为 11 份文档行数越界，与本轮无关） |

说明 ①：store-check 的 8 条 WARN 全部为 `DOC_VERSION_DRIFT`，来自两个插件仓 README / CONTRIBUTING 仍引用旧 tarball 名（`app-deploy`：`README.md:118,144`、`CONTRIBUTING.md:29,47` 写 0.4.2；`container`：`README.md:174,201`、`CONTRIBUTING.md:29,47` 写 0.6.2）。属插件仓文档滞后，WARN 不阻断；插件仓不在本卡写域，未越域修改（见 §8）。
说明 ②：presets-check 的 20 条 WARN 全部是既有「合成故障已登记（期限 v1.1）」登记行，与上一轮（task-134）同源；container / app-deploy 两行的登记理由已由 kore 的 `00e4f26` 按真实注入事实更新（daemon 不可达 / 容器停机 / CLI SIGKILL / tmpfs ENOSPC / cgroup OOM，残留方法级协议码矩阵），登记条数未新增、非本轮引入，不阻断；`0 fail` 为硬判据结论。

## 5. 活文档回写

| 文档 | before | after | 依据 |
| --- | --- | --- | --- |
| `docs/PARITY-GAP.md` §1.1 能力账 | `app-deploy 0.4.2` / `container 0.6.2` | `app-deploy 0.4.3` / `container 0.6.3`，并各补一句本轮修复内容（ENOSPC→`E_INTERNAL`；docker 连接失败 5 类文案 + fault 断言收紧） | 索引 + 包内 `info.json` + 插件仓提交信息 |
| `docs/PARITY-GAP.md` §1.2 索引对账 | `container` 0.6.2 | `container` 0.6.3（该句断言「24 一致 / 0 在途」，版本须为当前值） | 索引现场 |
| `docs/FEATURE-PARITY.md` 容器管理行 | `**当前 container 0.6.2**` | `**当前 container 0.6.3**` + 本轮修复标注 | 同表其它行的既有「当前版本」写法 |
| `docs/FEATURE-PARITY.md` 一键部署行 | 无当前版本标注 | 补 `**dist / 索引已同步（当前 app-deploy 0.4.3，production）**` + ENOSPC 修复标注 | 与 docker / runtime-* / db-mysql 等行写法对齐 |
| `docs/FEATURE-PARITY.md` 文档头 | `更新: 2026-11-30` | `更新: 2026-12-01` | 本轮实际改动日期 |
| `docs/PLUGIN-CATALOG.md` | — | **未改** | 全表无「当前版本」列；§13 的 `kore-plugin-container`（M4，v0.4.0）与 `kore-plugin-app-deploy`（M4，v0.4.0）是「首个可发布版本」历史，按既有口径保留 |

**历史快照保留**：`docs/PARITY-GAP.md` §0、G10、G15 三处仍含 `container 0.6.2` 字样，均为「2026-11-30 五仓升 production 收录批次 / 当时回写动作」的历史记录，按该文件既有口径（G15 行明文「其余历史快照按各文件既有口径保留」）不逐条回填，避免改写历史。

**范围外披露**：`docs/PLUGIN-MATURITY.md:16` 的滚动快照仍写 `container 0.6.2`（该文件口径为「当前索引版本以 `index/plugins.json` 为准；上列为历史快照，保留原值不抹掉」）。该文件不在本卡写域，未改。

## 6. 改动清单（精确路径）

| 仓库 | 文件 | 变化 |
| --- | --- | --- |
| kore-plugins | `index/plugins.json` | container / app-deploy 两条 version / sha256 / size_bytes / download_url |
| kore-plugins | `index/versions.lock.json` | 两 id 各追加一条历史（0.6.3 / 0.4.3） |
| kore-plugins | `index/plugins.json.sig` | 长期钥重签 |
| kore-plugins | `market/plugins.js` | 重建市场页（两条升版） |
| kore-plugins | `presets/full.json` | 精确版本 0.6.3 / 0.4.3 |
| kore | `docs/PARITY-GAP.md` | 两条能力行 + §1.2 索引对账 |
| kore | `docs/FEATURE-PARITY.md` | 两条能力行 + 文档头日期 |
| kore | `.agents/verify/two-index.md` | 本报告 |

未提交的既有未跟踪物：`kore-plugins/.tmp-validate-out.txt`、`kore-plugins/dist/`（非本轮产生，未纳入提交）；两个插件仓的 `dist/` 为构建产物，未动。

## 7. 提交

| 仓库 | 提交 | 内容 |
| --- | --- | --- |
| kore-plugins | `c0eecfc15efe97b0983af1624d354f4fecd23475`（`[agent:two-index] chore(index): 收录 container 0.6.3 + app-deploy 0.4.3 并重签（task-143）`，正文含两条实测 sha/size） | 上述 5 个文件，一次提交（`5 files changed, 21 insertions(+), 12 deletions(-)`），DCO sign-off |
| kore | 与本报告同一提交（`[agent:two-index] docs(parity): 回写 container 0.6.3 / app-deploy 0.4.3 并补索引验收报告（task-143）`）；自引用无法预写 sha，取 `git log -1 --format=%H -- .agents/verify/two-index.md` | 2 份文档 + 本报告，一次提交 |

两条提交均按 G-12 用 `git commit -m … -- <精确路径>` 一步到位，未 `add .`、未 `amend`、未 push；提交前 `git diff --cached --name-only` 为空。

## 8. 残余风险与边界

- **签名**：本轮用仓库外长期私钥（`~/.config/kore/signing/index-signing.seed`，0600）重签，内置公钥常量未变，全量验签通过；私钥路径/内容未写入本报告、未进日志。
- **商店生效时机**：运行中的主实例未重启，且本轮**未改**主实例运行态配置（G-29）；已签名索引与市场页已落盘，消费者下次读取/重启后可见 0.6.3 / 0.4.3。
- **store-check 8 条 WARN（非本轮引入、非本卡写域）**：`kore-plugin-container` 与 `kore-plugin-app-deploy` 的 README / CONTRIBUTING 仍引用 `dist/<id>-0.6.2/0.4.2.tar.gz`（`info.json` 已 bump），属插件仓文档滞后；建议插件仓 owner 在下个检查点同步，本卡未越域修改。
- **presets-check 20 条 WARN**：既有合成故障登记基线，与上一轮同源；container 登记理由已随 `c4de0e5` 更新为真实注入口径，本轮未改登记文件、未新增未登记合成。
- **跨仓变更集登记（G-15）**：本卡涉及 kore-plugins + kore + 两个插件仓（dist 来源），`.agents/BOARD.md` 的变更集登记不在本卡写域，留给 lead / scribe 收口时登记。
- **验收角色（G-09）**：本报告为**实现侧自证**（命令 + 退出码 + 关键输出均已贴出）；独立 verifier 可按 §1–§4 原样复跑，命令幂等、只读/可重复。
