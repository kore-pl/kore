# 索引收录验收：container 0.6.2 + db-postgres 0.6.1（index-batch-a）

> 执行者：`index-batch-a`（implementer）· 时间 2026-11-30 16:13–16:25 +08 · 任务卡 `task-8`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`｜索引仓：`kore-plugins`（独立 git，main）
> 范围：两条 production 升级的索引收录 + 账本追加 + 重签 + 市场页重建；**只提交** `index/plugins.json`、`index/versions.lock.json`、`index/plugins.json.sig`、`market/plugins.js`
> 硬约束：不碰 kore 仓 docs、不碰任何插件仓、不收录 dns/runtime-node/runtime-python；未 push、未 amend/reset；`.tmp-validate-out.txt` 与 `dist/` 未提交。

## 0. 前置状态（动手前）

```
$ cd kore-plugins && git status --short
?? .tmp-validate-out.txt
?? dist/
$ git log --oneline -1
ea7130a [agent:sshguard-prod] chore(index): 收录 ssh-guard 0.6.0（production）并重签索引
$ stat -c '%a %s' ~/.config/kore/signing/index-signing.seed
600 65
```

- 签名私钥在位且权限 `0600`（64 hex + 换行）；`sign-index.sh` 用默认路径 `~/.config/kore/signing/index-signing.seed`，无 `--generate`、未新建密钥。
- 索引现状：`container@0.6.1`、`db-postgres@0.6.0`；账本对应末条与索引 sha 一致。

## 1. 包实测（权威值 = dist 实测）

```
$ sha256sum kore-plugin-container/dist/container-0.6.2.tar.gz kore-plugin-db-postgres/dist/db-postgres-0.6.1.tar.gz
59f0fd70c3d4661352a3218e15f075098710a428f2296160f3247cc2ccee1d6a  kore-plugin-container/dist/container-0.6.2.tar.gz
24272eb6803a46653d323f83764c18ddf1580dc823733ba89a08e1a00e435b0e  kore-plugin-db-postgres/dist/db-postgres-0.6.1.tar.gz

$ stat -c '%n %s' kore-plugin-container/dist/container-0.6.2.tar.gz kore-plugin-db-postgres/dist/db-postgres-0.6.1.tar.gz
kore-plugin-container/dist/container-0.6.2.tar.gz 1548158
kore-plugin-db-postgres/dist/db-postgres-0.6.1.tar.gz 1676873
```

包内 `info.json` 原始输出（`tar -xOzf <pkg> info.json`，取头 9 行）：

```
$ tar -xOzf kore-plugin-container/dist/container-0.6.2.tar.gz info.json | sed -n '1,9p'
{
  "id": "container",
  "name": "容器管理插件",
  "version": "0.6.2",
  "protocol": "kore.plugin.v1",
  "lifecycle": "lazy",
  "depth_level": "production",
  "entry": "bin/container",
  "capabilities": [

$ tar -xOzf kore-plugin-db-postgres/dist/db-postgres-0.6.1.tar.gz info.json | sed -n '1,9p'
{
  "id": "db-postgres",
  "name": "PostgreSQL 管理插件",
  "version": "0.6.1",
  "protocol": "kore.plugin.v1",
  "lifecycle": "lazy",
  "depth_level": "production",
  "entry": "bin/db-postgres",
  "capabilities": [
```

包内 `SHA256SUMS` 逐文件校验（解包到 `mktemp -d`，用后即删）：

```
container-0.6.2:   info.json: OK
                   bin/container: OK
db-postgres-0.6.1: info.json: OK
                   bin/db-postgres: OK
（两组 sha256sum -c 均 exit=0）
```

### 对照表（dist 实测 ↔ 索引写入值）

| 字段 | container | db-postgres |
| --- | --- | --- |
| 包内 `version` | 0.6.2 | 0.6.1 |
| 包内 `depth_level` | production | production |
| 实测 `sha256` | `59f0fd70c3d4661352a3218e15f075098710a428f2296160f3247cc2ccee1d6a` | `24272eb6803a46653d323f83764c18ddf1580dc823733ba89a08e1a00e435b0e` |
| 实测 `size_bytes` | 1548158 | 1676873 |
| 索引 `version` | 0.6.2 | 0.6.1 |
| 索引 `sha256` | 同上（逐字一致） | 同上（逐字一致） |
| 索引 `size_bytes` | 1548158（= 实测） | 1676873（= 实测） |
| 索引 `depth_level` | production | production |
| `download_url` | `.../releases/download/v0.6.2/container-0.6.2.tar.gz` | `.../releases/download/v0.6.1/db-postgres-0.6.1.tar.gz` |

> 两包 `info.json.size_bytes` 恰好等于包体实测（自指不动点），与索引无偏差。

## 2. 索引 / 账本变更（diff 只含目标字段）

`git diff --stat`（提交前）：

```
 index/plugins.json       | 20 ++++++++++----------
 index/plugins.json.sig   |  3 +--
 index/versions.lock.json |  8 ++++++++
 market/plugins.js        |  2 +-
 4 files changed, 20 insertions(+), 13 deletions(-)
```

- `index/plugins.json`：仅两条 entry 的 `version` / `sha256` / `size_bytes` / `depth_level` / `download_url`；`requires_kore` / `depends_on` / `conflicts` / `scenario_tags` / `name` / `lifecycle` 未动。
- `index/versions.lock.json`：`db-postgres` 追加 `0.6.1`、`container` 追加 `0.6.2`，均只追加到数组尾部，无重复、无回退、未替换旧版本 sha。
- `index/plugins.json.sig`：同轮用长期密钥重签（私钥 0600，未入库）。
- `market/plugins.js`：`container` 已是 `0.6.2` / `production`，`db-postgres` 同步（六字段生成，无外链）。

## 3. 重建 / 重签 / 校验（命令 + 退出码）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/build-market.sh` | 0 | `[OK] 生成 …market/plugins.js：24 个插件（3790 字节）` |
| `bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名…index/plugins.json → index/plugins.json.sig` |
| `bash scripts/validate-index.sh`（默认全量验签，未设 `KORE_INDEX_SKIP_SIG`） | 0 | 见下 |
| `bash scripts/build-market.sh --check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |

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

## 4. 提交（kore-plugins，精确 4 文件，未 push）

```
$ git show --stat --format='%H%n%s' HEAD
1ce552ffd87a703cb91c131084803130e7df2501
[agent:index-batch-a] chore(index): 收录 container 0.6.2 + db-postgres 0.6.1（production）并重签

 index/plugins.json       | 20 ++++++++++----------
 index/plugins.json.sig   |  3 +--
 index/versions.lock.json |  8 ++++++++
 market/plugins.js        |  2 +-
 4 files changed, 20 insertions(+), 13 deletions(-)
```

- 提交前 `git status --porcelain` 仅有上述 4 个 `M` + 既有 untracked（`.tmp-validate-out.txt` / `dist/`），无他人改动被夹带。
- 同一 id@version 未换 sha、未回退；未发生 `index.lock` 重试（一次成功）。
- 未 `git add .`、未 amend/reset、未 push。

## 5. 范围外发现（预算外异常，未在本卡处理）

1. **`presets/*.json` 精确固定版本未同步**：`db-only.json` / `full.json` 仍写 `db-postgres: 0.6.0`，`full.json` 仍写 `container: 0.6.1`。实测 `cd kore && bash scripts/presets-check.sh` **exit=1**：
   - `[FAIL] db-only.json: id=db-postgres 区间 '0.6.0' 不被索引实际版本 0.6.1 满足`
   - `[FAIL] full.json: id=db-postgres 区间 '0.6.0' 不被索引实际版本 0.6.1 满足`
   - `[FAIL] full.json: id=container 区间 '0.6.1' 不被索引实际版本 0.6.2 满足`
   - 汇总 `presets-check: 6 pass, 0 warn, 3 fail`。
   本卡写域锁定 4 个索引文件，未改 presets；需另开任务同步（否则 kore `make presets-check` 的 G-18 红）。
2. **dns depth_level 不一致（非本卡）**：同次 presets-check 报 `[FAIL] depth_level 不一致（新增，阻断）: dns: 索引 basic / 仓库 production`；dns 属另一批，本轮未碰。
3. **`store-check`（只读，附加核对）**：`bash scripts/store-check.sh` **exit=0** → `24 pass, 0 fail, 33 warn`；两条目标仓均 `[OK]`，索引 `depth_level=production` 与仓库 `info.json` 一致；`DIST 检查(按 dist 文件计): 230 一致 / 0 缺件跳过 / 24 索引未收录跳过`（含两包新 sha）。剩余 warn 为存量 `README_VERSION_DRIFT`（container README 0.6.0 / db-postgres README 0.4.0 等），不阻断、非本卡写域。

## 6. 结论与运行态声明

- container 0.6.2（`59f0fd70…` / 1548158 B）与 db-postgres 0.6.1（`24272eb6…` / 1676873 B）已作为 production 收录进索引并追加账本；`build-market` → `sign-index` → `validate-index`（全量验签 exit 0）→ `build-market --check`（byte 一致 exit 0）全链路通过。
- kore-plugins 提交 `1ce552ffd87a703cb91c131084803130e7df2501`；未 push、未改写历史、未提交既有 untracked。
- kore 仓仅新增本报告，未碰 `docs/` 与其它 dirty 文件，未提交。
- **运行态**：本轮未改动主实例运行态配置（`.kore-local.yaml` / state / run / `bin/kored`），未重启 kored，未触碰 8787。
