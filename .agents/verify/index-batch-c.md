# 索引收录验收：runtime-node 0.4.2 + runtime-python 0.5.1（production）（index-batch-c）

> 执行者：`index-batch-c`（implementer）· 时间 2026-11-30 16:31–17:05 +08 · 任务卡 `task-13`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`｜索引仓：`kore-plugins`（独立 git，main）
> 范围：两条运行时插件升 production 的索引收录 + 账本追加 + 预设精确版本对齐 + 重签 + 市场页重建
> 硬约束：不碰 kore 仓 `docs/`、不碰任何插件仓；未 push、未 amend/reset；`.tmp-validate-out.txt` 与 `dist/` 未提交。

## 0. 前置状态（动手前）

```
$ cd kore-plugins && git log --oneline -1
5828fe1 [agent:index-batch-b] chore(index): 收录 dns 0.5.4（production）并对齐预设精确版本

$ git status --short
?? .tmp-validate-out.txt
?? dist/

$ stat -c '%a %s %n' ~/.config/kore/signing/index-signing.seed
600 65 /home/pt/.config/kore/signing/index-signing.seed
```

- 索引现状：`runtime-node@0.4.1`（`depth_level=basic`、`size_bytes=1574118`、`sha256=d9e7d170…6ae140a`）；`runtime-python@0.5.0`（`depth_level=basic`、`size_bytes=1606036`、`sha256=cc9d8712…182252a`）。
- 账本现状：`runtime-node` 末条 `0.4.1 / d9e7d170…`；`runtime-python` 末条 `0.5.0 / cc9d8712…`。
- 插件仓现状（只读核对，未改动）：`kore-plugin-runtime-node/info.json` = `0.4.2` + `production`；`kore-plugin-runtime-python/info.json` = `0.5.1` + `production`；两仓 `git status --short` 均为空。
- 签名私钥在位且 `0600`（64 hex + 换行）；`sign-index.sh` 走默认路径，未 `--generate`、未新建密钥。

## 1. dist 复核（权威值 = 独立实测，非 sidecar 抄录）

```
$ sha256sum kore-plugin-runtime-node/dist/runtime-node-0.4.2.tar.gz kore-plugin-runtime-python/dist/runtime-python-0.5.1.tar.gz
75f31b391257aefefe44d93c0323118e45aea9e45c10a60982847a0b95d662f5  kore-plugin-runtime-node/dist/runtime-node-0.4.2.tar.gz
651eeb36e6571ce765870e2f72bf12570232f0c904abcc726e26d26eb0b01439  kore-plugin-runtime-python/dist/runtime-python-0.5.1.tar.gz

$ stat -c '%s %n' kore-plugin-runtime-node/dist/runtime-node-0.4.2.tar.gz kore-plugin-runtime-python/dist/runtime-python-0.5.1.tar.gz
1574105 kore-plugin-runtime-node/dist/runtime-node-0.4.2.tar.gz
1606393 kore-plugin-runtime-python/dist/runtime-python-0.5.1.tar.gz
```

与任务卡已知值逐字一致：node `75f31b39…662f5` / `1574105`；python `651eeb36…01439` / `1606393`。sidecar `.sha256` 同值（独立计算与 sidecar 一致）。

包内 `info.json` 字段原文（`tar -xOzf <pkg> info.json`）：

```
runtime-node 0.4.2:   "version": "0.4.2"   "depth_level": "production"   "lifecycle": "lazy"
                      "requires_kore": ">=0.1.0 <0.2.0"   "size_bytes": 1574105
runtime-python 0.5.1: "version": "0.5.1"   "depth_level": "production"   "lifecycle": "lazy"
                      "requires_kore": ">=0.1.0 <0.2.0"   "size_bytes": 1606393
```

包内 `SHA256SUMS` 逐文件校验（解包到 `mktemp -d`，用后即删）：

```
$ tar -xzf <pkg> -C <tmpdir> && (cd <tmpdir> && sha256sum -c SHA256SUMS)
runtime-node-0.4.2:   info.json: OK
                      bin/runtime-node: OK
runtime-python-0.5.1: info.json: OK
                      bin/runtime-python: OK
[EXIT] 两组 sha256sum -c 均 = 0
```

两个包内 `info.json.size_bytes` 均与包体实测**逐字节相等**（1574105 / 1606393），无需按自指估算区间解释。

### 对照表（dist 实测 ↔ 索引写入值）

| 字段 | runtime-node | runtime-python |
| --- | --- | --- |
| 包内 `version` | 0.4.2 | 0.5.1 |
| 包内 `depth_level` | production | production |
| 实测 `sha256` | `75f31b391257aefefe44d93c0323118e45aea9e45c10a60982847a0b95d662f5` | `651eeb36e6571ce765870e2f72bf12570232f0c904abcc726e26d26eb0b01439` |
| 实测 `size_bytes` | 1574105 | 1606393 |
| 索引 `version` | 0.4.2（逐字一致） | 0.5.1（逐字一致） |
| 索引 `sha256` | 同上（逐字一致） | 同上（逐字一致） |
| 索引 `size_bytes` | 1574105（= 实测） | 1606393（= 实测） |
| 索引 `depth_level` | production（逐字一致） | production（逐字一致） |
| `lifecycle` | lazy（未动） | lazy（未动） |
| `requires_kore` / `depends_on` / `conflicts` / `scenario_tags` | `>=0.1.0 <0.2.0` / `[]` / `[]` / `["app"]`（逐字未动） | 同左（逐字未动） |
| `download_url` | `https://github.com/kore-pl/kore-plugin-runtime-node/releases/download/v0.4.2/runtime-node-0.4.2.tar.gz` | `https://github.com/kore-pl/kore-plugin-runtime-python/releases/download/v0.5.1/runtime-python-0.5.1.tar.gz` |

## 2. 索引 / 账本 / 预设变更（diff 只含目标字段）

`git diff --stat`（提交前）：

```
 index/plugins.json       | 20 ++++++++++----------
 index/plugins.json.sig   |  3 +--
 index/versions.lock.json |  8 ++++++++
 market/plugins.js        |  2 +-
 presets/dev.json         |  4 ++--
 presets/full.json        |  4 ++--
 6 files changed, 24 insertions(+), 17 deletions(-)
```

- `index/plugins.json`：两条 entry 仅改 `version` / `depth_level` / `size_bytes` / `sha256` / `download_url`；`name` / `lifecycle` / `requires_kore` / `depends_on` / `conflicts` / `scenario_tags` 未动；其余 22 条零改动。
- `index/versions.lock.json`：两数组尾部各追加一条（+4 行 × 2），无重复 / 回退 / 同版本换 sha：
  - `runtime-node`: +`{"version":"0.4.2","sha256":"75f31b39…662f5"}`
  - `runtime-python`: +`{"version":"0.5.1","sha256":"651eeb36…01439"}`
- `presets/*.json`：全量 grep 仅 `dev.json` / `full.json` 引用两运行时，精确 `"version"` 共 4 处（其余字段零改动）：

| 文件 | 插件 | 旧 → 新 |
| --- | --- | --- |
| `presets/dev.json` | runtime-node | 0.4.1 → 0.4.2 |
| `presets/dev.json` | runtime-python | 0.5.0 → 0.5.1 |
| `presets/full.json` | runtime-node | 0.4.1 → 0.4.2 |
| `presets/full.json` | runtime-python | 0.5.0 → 0.5.1 |

改后逐个 JSON 解析（`python3 -m json.tool`）：`presets/*.json` 8 个全部 `=0`，`index/plugins.json=0`、`index/versions.lock.json=0`。
- `market/plugins.js`：同轮重建，仅两运行时行变为 `"version":"0.4.2","depth_level":"production"` / `"version":"0.5.1","depth_level":"production"`。
- `index/plugins.json.sig`：同轮用长期密钥重签（私钥 0600、未入库）。

## 3. 门禁（命令 + 退出码）

| 命令（cwd=`kore-plugins`） | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/build-market.sh` | 0 | `[OK] 生成 …market/plugins.js：24 个插件（3805 字节）` |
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
$ cd kore && GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-idxc bash scripts/presets-check.sh
索引: /home/pt/Work/GolandProjects/kore-pl/kore/../kore-plugins/index/plugins.json（24 个已收录插件）
预设: 8 个

深度等级一致性（G-20）：索引 depth_level ↔ 仓库 info.json depth_level
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）

生产级声明内容（G-20 判据①②）：production 的 tests/fault + tests/boundary
[INFO] production 声明核对: 23 条 · 判据①②全满足 23 条（其余为待裁决 WARN 或已 FAIL）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 45.5s（单仓上限 120s；静态已不满足的仓不跑）

[OK] db-only.json: 5 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 7.84 MiB
[OK] dev.json: 3 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 4.32 MiB
[OK] full.json: 21 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 39.66 MiB
[OK] gateway.json: 4 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 11.48 MiB
[OK] minimal.json: 0 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 0.00 MiB
[OK] security.json: 5 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 12.79 MiB
[OK] web-lite.json: 3 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 7.40 MiB
[OK] web-pro.json: 6 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 11.83 MiB

presets-check: 8 pass, 0 warn, 0 fail
[EXIT] presets-check.sh = 0
```

- **剩余 FAIL：0 条**。`scripts/boundary-pending.txt` 为空（全注释），两条新 production 均按硬判据核对：两仓 `tests/boundary/` 各 5 个 `_test.go`（异常输入 / 并发 / 权限 / 资源耗尽）、`tests/fault/` 各 5–6 个文件，边界真跑 PASS 计入 23/23。

### 索引 depth 计数核实

```
$ python3 - <<'PY'  # 统计 index/plugins.json
counts: {'production': 23, 'basic': 1} total: 24
non-production: integrity 0.6.1 basic
```

与任务卡口径一致：**23 production / 1 basic（仅剩 integrity）**；runtime-node / runtime-python 均已从 basic 升 production，且索引 ↔ 仓库 info.json 不一致 0 条。

## 4. 提交

### kore-plugins（精确 6 文件，未 push）

```
$ git show --stat --format='%H%n%s' HEAD
b65ea71744b2de522111e3d1e58c4c00318504e3
[agent:index-batch-c] chore(index): 收录 runtime-node 0.4.2 + runtime-python 0.5.1（production）并对齐预设精确版本

 index/plugins.json       | 20 ++++++++++----------
 index/plugins.json.sig   |  3 +--
 index/versions.lock.json |  8 ++++++++
 market/plugins.js        |  2 +-
 presets/dev.json         |  4 ++--
 presets/full.json        |  4 ++--
```

- 提交前 `git status --porcelain` 仅有上述 6 个 `M` + 既有 untracked（`.tmp-validate-out.txt` / `dist/`），无他人改动被夹带；提交后 untracked 原样保留。
- `git commit -s -- <6 个精确路径>` 一步到位；未 `git add .`、未 amend/reset、未 push；一次成功（无 `index.lock` 重试）。

### kore 仓（仅新增本报告）

```
[agent:index-batch-c] docs(agents): 补 runtime-node 0.4.2 + runtime-python 0.5.1 索引收录验收报告
```

- kore 仓只提交 `.agents/verify/index-batch-c.md` 一个文件；`docs/ROADMAP.md` / `docs/SECURITY.md` / `scripts/usability-pending.txt` 的既有他人改动与其它 untracked 均未触碰、未提交；未碰 `docs/`。
- 本报告所在 kore 提交的 sha 无法在文件内自指（提交后才生成）；定位命令：`git log -1 --format=%H -- .agents/verify/index-batch-c.md`，最终回报中同时给出两个完整 sha。

## 5. 范围外观察（未在本卡处理）

1. `presets/dev.json` 的 `description` 仍写「三者均为 basic 深度，非开箱可用」——两运行时升 production 后该文案已漂移（echo 早已是 production）。本卡写域只允许改精确 `"version"` 字段，未动 `description`；需文案侧另行校正（不阻断任何门禁）。
2. 插件仓 README / CHANGELOG 的版本引用未在本卡核对（不属于索引仓写域）。

## 6. 结论与运行态声明

- runtime-node 0.4.2（`75f31b39…662f5` / 1574105 B / production）与 runtime-python 0.5.1（`651eeb36…01439` / 1606393 B / production）已按 dist 独立实测收录进索引并追加账本；dev / full 两个预设的精确版本已对齐；重签 + 市场页重建 + 全量验签链路 exit 0。
- 全部门禁：`build-market.sh=0`、`sign-index.sh=0`、`validate-index.sh=0`、`build-market.sh --check=0`、`validate-presets.sh=0`、kore `presets-check.sh=0`；剩余 FAIL 0 条。
- 未 push、未改写历史、未提交既有 untracked；未改动主实例运行态（未重启 kored、未触碰 8787）。
