# 索引收录验收：dns 0.5.4（production）+ 预设版本对齐（index-batch-b）

> 执行者：`index-batch-b`（implementer）· 时间 2026-11-30 16:20–16:35 +08 · 任务卡 `task-11`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`｜索引仓：`kore-plugins`（独立 git，main）
> 范围：dns 0.5.4 索引收录 + 账本追加 + 三条插件精确版本 preset 对齐 + 重签 + 市场页重建
> 硬约束：不碰 kore 仓 `docs/`、不碰任何插件仓、不收录 runtime-node / runtime-python；未 push、未 amend/reset；`.tmp-validate-out.txt` 与 `dist/` 未提交。

## 0. 前置状态（动手前）

```
$ cd kore-plugins && git log --oneline -1
1ce552f [agent:index-batch-a] chore(index): 收录 container 0.6.2 + db-postgres 0.6.1（production）并重签

$ git status --short
?? .tmp-validate-out.txt
?? dist/

$ stat -c '%a %s %n' ~/.config/kore/signing/index-signing.seed
600 65 /home/pt/.config/kore/signing/index-signing.seed
```

- 索引现状：`dns@0.5.3`（`depth_level=basic`、`size_bytes=2973707`、`sha256=7faca668…240ca5`）；`container@0.6.2` / `db-postgres@0.6.1` 已是现状（核对一致，未动）。
- 账本现状：`dns` 末条 `0.5.3 / 7faca668…240ca5`；`container` 末条 `0.6.2`、`db-postgres` 末条 `0.6.1`。
- 签名私钥在位且 `0600`（64 hex + 换行）；`sign-index.sh` 走默认路径，未 `--generate`、未新建密钥。

## 1. dns 包实测（权威值 = dist 实测）

产出提交：`kore-plugin-dns` HEAD `69cd03b23f17666887811b1b062ba1c335d1c1ed`（`[agent:repo-prep] test(dns): 升 production 0.5.4 …`），工作树 clean；`info.json` / `manifest.json` 均为 `0.5.4`。

```
$ sha256sum kore-plugin-dns/dist/dns-0.5.4.tar.gz
027c80727e4858c0d9eaee054bcad6c846161663345f94cf50175a20faa98602  kore-plugin-dns/dist/dns-0.5.4.tar.gz

$ stat -c '%s %n' kore-plugin-dns/dist/dns-0.5.4.tar.gz
2972424 kore-plugin-dns/dist/dns-0.5.4.tar.gz

$ cat kore-plugin-dns/dist/dns-0.5.4.tar.gz.sha256
027c80727e4858c0d9eaee054bcad6c846161663345f94cf50175a20faa98602  dns-0.5.4.tar.gz

$ tar -tzf kore-plugin-dns/dist/dns-0.5.4.tar.gz | head -4
info.json
bin/
bin/dns
SHA256SUMS
```

包内 `info.json` 原文（`tar -xOzf kore-plugin-dns/dist/dns-0.5.4.tar.gz info.json`，头 9 行）：

```
{
  "id": "dns",
  "name": "DNS 区域 / 记录管理插件",
  "version": "0.5.4",
  "protocol": "kore.plugin.v1",
  "lifecycle": "lazy",
  "depth_level": "production",
  "entry": "bin/dns",
  "capabilities": [
```

包内其余关键字段原文：

```
  "requires_kore": ">=0.1.0 <0.2.0",
  "resources": {
    "memory_mb": 6,
    "cpu_quota": "20%",
    "pids_max": 32
  },
  "depends_on": [],
  "conflicts": [],
  "scenario_tags": [
    "ops",
    "web"
  ],
  "size_bytes": 2972423,
  "requires_root": true,
```

包内 `SHA256SUMS` 逐文件校验（解包到工作区内临时目录，用后即删）：

```
$ tar -xzf kore-plugin-dns/dist/dns-0.5.4.tar.gz -C <tmpdir> && (cd <tmpdir> && sha256sum -c SHA256SUMS)
info.json: OK
bin/dns: OK
[EXIT] sha256sum -c = 0
```

### 对照表（dist 实测 ↔ 索引写入值）

| 字段 | dist 实测 | 索引写入 |
| --- | --- | --- |
| `version` | 0.5.4 | 0.5.4（逐字一致） |
| `depth_level` | production | production（逐字一致） |
| `sha256` | `027c80727e4858c0d9eaee054bcad6c846161663345f94cf50175a20faa98602` | 同上（逐字一致） |
| 包体 `size_bytes`（index 口径） | 2972424（`stat`） | 2972424（= 实测） |
| 包内 `info.json.size_bytes` | 2972423（自指估算，包体 -1） | 不作为判定依据（见 `validate-index.sh` 头部口径） |
| `lifecycle` | lazy | lazy（未动） |
| `requires_kore` / `depends_on` / `conflicts` / `scenario_tags` | `>=0.1.0 <0.2.0` / `[]` / `[]` / `["ops","web"]` | 逐字未动 |
| `download_url` | — | `https://github.com/kore-pl/kore-plugin-dns/releases/download/v0.5.4/dns-0.5.4.tar.gz` |

> `info.json.size_bytes=2972423` 与包体实测差 1 字节，属 `validate-index.sh` 头部已声明的自指估算稀疏混沌区间（`-29..+32`），索引按「release 资产实测」写 2972424，不构成偏差。

## 2. 索引 / 账本 / 预设变更（diff 只含目标字段）

`git diff --stat`（提交前）：

```
 index/plugins.json       | 10 +++++-----
 index/plugins.json.sig   |  3 ++-
 index/versions.lock.json |  4 ++++
 market/plugins.js        |  2 +-
 presets/db-only.json     |  2 +-
 presets/full.json        |  6 +++---
 presets/gateway.json     |  2 +-
 7 files changed, 17 insertions(+), 12 deletions(-)
```

- `index/plugins.json`：dns entry 仅改 `version` / `depth_level` / `size_bytes` / `sha256` / `download_url`；`name` / `lifecycle` / `requires_kore` / `depends_on` / `conflicts` / `scenario_tags` 未动；container / db-postgres 条目零改动。
- `index/versions.lock.json`：`dns` 数组尾部追加 `{"version":"0.5.4","sha256":"027c8072…98602"}`（+4 行），无重复/回退/同版本换 sha。
- `presets/*.json`：仅精确 `"version"` 字段 5 处（其余字段零改动）：

| 文件 | 插件 | 旧 → 新 |
| --- | --- | --- |
| `presets/db-only.json` | db-postgres | 0.6.0 → 0.6.1 |
| `presets/full.json` | dns | 0.5.3 → 0.5.4 |
| `presets/full.json` | db-postgres | 0.6.0 → 0.6.1 |
| `presets/full.json` | container | 0.6.1 → 0.6.2 |
| `presets/gateway.json` | dns | 0.5.3 → 0.5.4 |

改后逐个 JSON 解析（`python3 -m json.tool`）：`db-only.json=0`、`full.json=0`、`gateway.json=0`；索引与账本同法复核 `=0`。
改后全量扫 `presets/*.json`：container/db-postgres/dns 的引用版本再无旧值（全部 0.6.2 / 0.6.1 / 0.5.4）。
- `market/plugins.js`：同轮重建，dns 行 `"version":"0.5.4","depth_level":"production"`。
- `index/plugins.json.sig`：同轮用长期密钥重签（私钥 0600、未入库）。

## 3. 门禁（命令 + 退出码）

| 命令（cwd=`kore-plugins`） | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/build-market.sh` | 0 | `[OK] 生成 …market/plugins.js：24 个插件（3795 字节）` |
| `bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名…index/plugins.json → index/plugins.json.sig` |
| `bash scripts/validate-index.sh`（默认全量验签） | 0 | 见下 |
| `bash scripts/build-market.sh --check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| `bash scripts/validate-presets.sh` | 0 | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

`validate-index.sh` 原始输出：

```
[INFO] 签名校验：开启（ed25519 全量验签）
[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（24 条）
[OK] 版本单调递增 / 同 id@version 唯一 sha 校验通过（基线 24 条）
[OK] 预设引用可解析（占位/已校验 47 条引用）
[OK] market/plugins.js 与索引逐字节一致（24 个插件）
[OK] ed25519 签名验证通过（内置公钥）
[OK] 索引校验全部通过
```

### kore 侧 `presets-check.sh`（G-18 出口）

```
$ cd kore && GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-idxb bash scripts/presets-check.sh
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 21 条 · 判据①②全满足 21 条
[INFO] 判据① 实跑: 静态核对通过 21 个仓 → go test PASS 21 / 不通过 0 · 累计 34.1s
[OK] db-only.json … full.json: 21 个引用 · 常驻 1 个 = 8 MiB … gateway.json: 4 个引用 …
presets-check: 8 pass, 0 warn, 0 fail
[EXIT] presets-check.sh = 0
```

- **剩余 FAIL：0 条**。runtime-node / runtime-python 相关 FAIL 未出现（本轮未触碰这两仓，也无需归属说明）。
- dns 由 `basic` 升 `production` 后，G-20 判据①②实跑通过（`kore-plugin-dns/tests/boundary/` 5 个用例文件、`tests/fault/` 5 个文件；边界真跑 PASS 计入 21/21）。

## 4. 提交

### kore-plugins（精确 7 文件，未 push）

```
$ git show --stat --format='%H%n%s' HEAD
5828fe1b128fe8dcac2960aca0dfec48f515bea1
[agent:index-batch-b] chore(index): 收录 dns 0.5.4（production）并对齐预设精确版本

 index/plugins.json       | 10 +++++-----
 index/plugins.json.sig   |  3 ++-
 index/versions.lock.json |  4 ++++
 market/plugins.js        |  2 +-
 presets/db-only.json     |  2 +-
 presets/full.json        |  6 +++---
 presets/gateway.json     |  2 +-
```

- 提交前 `git status --porcelain` 仅有上述 7 个 `M` + 既有 untracked（`.tmp-validate-out.txt` / `dist/`），无他人改动被夹带；提交后 untracked 原样保留。
- `git add` 精确列文件、`git commit -- <paths>` 限定路径；未 `git add .`、未 amend/reset、未 push；一次成功（无 `index.lock` 重试）。
- 同一 `id@version` 未换 sha、未回退、未跳版。

### kore 仓（仅新增本报告）

```
[agent:index-batch-b] docs(agents): 补 dns 0.5.4 索引收录与预设对齐验收报告
```

- kore 仓只提交 `.agents/verify/index-batch-b.md` 一个文件；`scripts/usability-pending.txt` 的既有改动与其它 untracked 均未触碰、未提交；未碰 `docs/`。
- 本报告所在 kore 提交的 sha 无法在文件内自指（提交后才生成）；定位命令：`git log -1 --format=%H -- .agents/verify/index-batch-b.md`，最终回报中同时给出两个完整 sha。

## 5. 范围外观察（未在本卡处理）

1. `presets/gateway.json` 的 `description` 仍写「dns 为基础级，非开箱可用」——文本已与 dns 升 production 的事实漂移。本卡写域只允许改精确 `"version"` 字段，未动 `description`；需文案侧另行校正（不阻断任何门禁）。
2. `kore-plugin-dns` 仓 README 的版本引用未在本卡核对（不属于索引仓写域）。

## 6. 结论与运行态声明

- dns 0.5.4（`027c8072…98602` / 2972424 B / production）已按 dist 实测收录进索引并追加账本；三条插件（container 0.6.2 / db-postgres 0.6.1 / dns 0.5.4）的 preset 精确版本已对齐；重签 + 市场页重建 + 全量验签链路 exit 0。
- 全部门禁：`build-market.sh=0`、`sign-index.sh=0`、`validate-index.sh=0`、`build-market.sh --check=0`、`validate-presets.sh=0`、kore `presets-check.sh=0`；剩余 FAIL 0 条。
- 未 push、未改写历史、未提交既有 untracked；未改动主实例运行态（未重启 kored、未触碰 8787）。
