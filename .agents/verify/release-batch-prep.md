> [!WARNING]
> **已过期标注（2026-11-26）**：本文件记录的「SSH 不可用 / 改用 HTTPS 覆盖 SSH remote」是 2026-11-25 某受限发版沙箱会话的历史快照，当时因 `/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf` 属主损坏且 22 端口被拦而成立，**当前已不成立**。2026-11-26 实测 kore 三个 SSH remote（github / gitee / gitea）的 `git push --dry-run` 全部 RC=0 并显示真实 ref 更新，SSH 通道正常，无需 `GIT_SSH_COMMAND` 绕行、无需 HTTPS 兜底、不受 OAuth workflow scope 限制。推送口径以 `docs/GITEE-MIRROR.md` 为准（走 SSH，不用 HTTPS 明文口令）。下方原文仅作历史追溯，请勿据此执行。

# 发版预执行（release-batch-prep）

> 生成：2026-11-25 · 作者：implementer（release-batch-prep）· 依据：`.agents/verify/release-batch-plan.md`
> 性质：**不需要授权**的本地部分全部预执行完毕；未 push、未打 tag、未建 release、未真重签真索引、未碰运行态（G-29）。
> 写域：4 个插件仓的 `dist/`（+ `make dist` 自带的 `info.json` size_bytes 回填）+ 本文件；重签预演全程在 `/tmp/fake-index`（已删）。

---

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 4 个缺 dist 仓 | **全部打包成功**（exit 0），sha256/字节数已实测，干净树复现**逐字节一致** |
| size_bytes 自指窗口 | **无一个仓需要手改**（Δ 均在 ±2 内，未触发 ±24 兜底搜索） |
| 6 个已就绪 dist | **6/6 与 .sha256 一致**；info.json 声明与实测差 **−1..+1**（索引写实测值） |
| 索引草稿 | 10 条完整 JSON + 账本 10 条 + 预设 **25 处 pin / 7 文件**（与计划一致） |
| 重签预演（/tmp 副本） | **全绿**：validate 正例 0 / 反例 1 / 字节还原 / presets 0 / market --check 0 |
| 真仓 | **零改动**（index sha 与 sig sha 与开工前一致，`git status` 空） |
| 阻塞 | **1 个**：site 工作树 6 个在途改动（发版窗口冻结违反）；另有 1 个环境噪声（presets-check 依赖可写 `/etc`） |

---

## 1. 任务 1 · 打包 4 个缺 dist 的仓

命令：`cd kore-plugin-<id> && make dist`（`make dist` 依赖 `build`，CGO_ENABLED=0 + GOWORK=off + GOAMD64=v1 + trimpath + -s -w）

> 环境注：本会话沙箱 `~/.cache/go-build` 只读，构建需 `export GOCACHE=/tmp/gocache-full`；`/tmp` 在每次 bash 调用后即被丢弃（bwrap `--tmpfs /tmp`），故复现检查与主构建同批执行。

### 1.1 实测结果

| 插件 | 版本 | `make dist` rc | 实测 sha256 | 实测字节数 | info.json size_bytes | Δ(实测−声明) | 干净树复现 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| monitor | 0.5.0 | 0 | `d563ec64eafb98c4e8f88abdf3ec04c5e592c88e2543e6c6119069e0533f0424` | 1464544 | 1464543（未变，基线同值） | +1 | 逐字节一致 |
| runtime-node | 0.3.0 | 0 | `541ba6e68dce6a6d47f14109212d7812b9b67350685c0f054f43f213d10be331` | 1563455 | 1502824 → **1563453** | +2 | 逐字节一致 |
| runtime-php | 0.3.0 | 0 | `ad5d99bb82dee7b5ac47b670e01d009eef40e12b0c095749151f2c95865c79d2` | 1566319 | 1506123 → **1566319** | 0 | 逐字节一致 |
| runtime-python | 0.4.0 | 0 | `05ce6b032f2b335d362df6f9886dbb32c32298572641bbc63bc62f61f0dfaa8c` | 1586516 | 1550368 → **1586518** | −2 | 逐字节一致 |

关键输出（monitor）：
```
打包完成: dist/monitor-0.5.0.tar.gz sha256=d563ec64…0424 size_bytes=1464543 实际=1464544
```
`dist/<id>-<ver>.tar.gz.sha256` 与实测 sha 全部一致（4/4）。

### 1.2 需要落地的副作用（**打 tag 前必须做**）

`make dist` 的收敛逻辑会**回填 `info.json` 的 `size_bytes`**（这是 [RELEASE.md] 要求的「包与树一致」，不是缺陷）。因此：

| 仓 | `git status --short info.json` | 需提交 |
| --- | --- | --- |
| monitor | 空（1464543 已是固定点） | 否 |
| runtime-node | ` M info.json`（1502824→1563453） | **是** |
| runtime-php | ` M info.json`（1506123→1566319） | **是** |
| runtime-python | ` M info.json`（1550368→1586518） | **是** |

未提交直接打 tag → tag 树与包内 `info.json` 不一致（[RELEASE.md:40]、:42）。提交命令见 §5 P0-2。
本轮**未提交**（写域不含提交），这是授权后第一条要执行的动作。

### 1.3 ±24 窗口判决

- 4 个仓**全部在一次迭代内命中 ±2**，未进入 `seq (a−24)..(a+24)` 兜底搜索，**无一个仓需要手改 `info.json`**。
- 已知偏差：runtime-node +2、runtime-python −2（`[RELEASE.md:53]` 允许的自指偏差）。
- **索引一律写实测字节数**（§3.1 已按实测写），不写 info.json 声明值。

---

## 2. 任务 2 · 校验 6 个已就绪 dist

命令：`sha256sum dist/*.tar.gz` + `stat -c%s` + 与 `.sha256` / `info.json` / `HEAD:info.json` / 包内 `info.json` 四路比对。

| # | 插件 | version | sha256（实测，64 位） | size_bytes（实测） | .sha256 文件 | info.json 声明 | Δ | 包内 info.json |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | container | 0.6.0 | `b28db2a9328dfdfcc9781f5cd5d40f394280428c8faea66e9eec7a973660a19c` | 1548136 | 一致 | 1548136 | 0 | 1548136 |
| 2 | cron | 0.8.0 | `5f6bd1ea8b02d2ff51c07c8370c3fbefd98d20911340661a5d480cec965a3db2` | 1588412 | 一致 | 1588411 | +1 | 1588411 |
| 3 | db-postgres | 0.4.0 | `27a0af99c036cae9375d84306aaf6e9093d14c1cb118795d0adbc4df9c06ae9c` | 1671156 | 一致 | 1671157 | −1 | 1671157 |
| 4 | firewall | 0.3.0 | `6b2acbb629c6c2bef5c7ec94c9c1f2e57a6d798189f7326ebb392f8c4276bf42` | 2884060 | 一致 | 2884061 | −1 | 2884061 |
| 5 | site | 0.8.1 | `d652b23b4b79026dfa4dd16b6566a9c0c1862ed18b9c86d13d444c35a953943a` | 2955576 | 一致 | 2955575 | +1 | 2955575 |
| 6 | ssl | 0.8.0 | `e9b0a8513b226f605f9bd71f02fe52def8532923b5e00fc223372a91af02165e` | 3219769 | 一致 | 3219768 | +1 | 3219768 |

download_url（10 条统一形态）：
`https://github.com/kore-pl/kore-plugin-<id>/releases/download/v<ver>/<id>-<ver>.tar.gz`

结论：6/6 可发布；**索引写实测 size_bytes**（上表第 5 列），不写声明值。

---

## 3. 任务 3 · 索引条目草稿（**不写入真索引**）

字段结构与现网一致：`id / name / version / depth_level / lifecycle / size_bytes / sha256 / download_url / requires_kore / depends_on / conflicts / scenario_tags`。
`name`、`depth_level`、`lifecycle`、`requires_kore`、`depends_on`、`conflicts`、`scenario_tags` **沿用现值不变**，只改 `version / sha256 / size_bytes / download_url` 四个字段。

### 3.1 plugins.json 10 条（完整对象）

```json
{"id":"container","name":"容器管理插件","version":"0.6.0","depth_level":"basic","lifecycle":"lazy","size_bytes":1548136,"sha256":"b28db2a9328dfdfcc9781f5cd5d40f394280428c8faea66e9eec7a973660a19c","download_url":"https://github.com/kore-pl/kore-plugin-container/releases/download/v0.6.0/container-0.6.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["ops"]}
{"id":"cron","name":"计划任务插件","version":"0.8.0","depth_level":"production","lifecycle":"lazy","size_bytes":1588412,"sha256":"5f6bd1ea8b02d2ff51c07c8370c3fbefd98d20911340661a5d480cec965a3db2","download_url":"https://github.com/kore-pl/kore-plugin-cron/releases/download/v0.8.0/cron-0.8.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["ops"]}
{"id":"db-postgres","name":"PostgreSQL 管理插件","version":"0.4.0","depth_level":"basic","lifecycle":"lazy","size_bytes":1671156,"sha256":"27a0af99c036cae9375d84306aaf6e9093d14c1cb118795d0adbc4df9c06ae9c","download_url":"https://github.com/kore-pl/kore-plugin-db-postgres/releases/download/v0.4.0/db-postgres-0.4.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":["db-mysql"],"scenario_tags":["data"]}
{"id":"firewall","name":"防火墙/端口管理插件","version":"0.3.0","depth_level":"production","lifecycle":"lazy","size_bytes":2884060,"sha256":"6b2acbb629c6c2bef5c7ec94c9c1f2e57a6d798189f7326ebb392f8c4276bf42","download_url":"https://github.com/kore-pl/kore-plugin-firewall/releases/download/v0.3.0/firewall-0.3.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["sec","ops"]}
{"id":"monitor","name":"系统监控插件","version":"0.5.0","depth_level":"production","lifecycle":"lazy","size_bytes":1464544,"sha256":"d563ec64eafb98c4e8f88abdf3ec04c5e592c88e2543e6c6119069e0533f0424","download_url":"https://github.com/kore-pl/kore-plugin-monitor/releases/download/v0.5.0/monitor-0.5.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["ops","sec"]}
{"id":"runtime-node","name":"Node 运行时插件","version":"0.3.0","depth_level":"basic","lifecycle":"lazy","size_bytes":1563455,"sha256":"541ba6e68dce6a6d47f14109212d7812b9b67350685c0f054f43f213d10be331","download_url":"https://github.com/kore-pl/kore-plugin-runtime-node/releases/download/v0.3.0/runtime-node-0.3.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["app"]}
{"id":"runtime-php","name":"PHP 运行时插件","version":"0.3.0","depth_level":"production","lifecycle":"lazy","size_bytes":1566319,"sha256":"ad5d99bb82dee7b5ac47b670e01d009eef40e12b0c095749151f2c95865c79d2","download_url":"https://github.com/kore-pl/kore-plugin-runtime-php/releases/download/v0.3.0/runtime-php-0.3.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["web","app"]}
{"id":"runtime-python","name":"Python 运行时插件","version":"0.4.0","depth_level":"basic","lifecycle":"lazy","size_bytes":1586516,"sha256":"05ce6b032f2b335d362df6f9886dbb32c32298572641bbc63bc62f61f0dfaa8c","download_url":"https://github.com/kore-pl/kore-plugin-runtime-python/releases/download/v0.4.0/runtime-python-0.4.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["app"]}
{"id":"site","name":"Nginx 站点管理插件","version":"0.8.1","depth_level":"production","lifecycle":"resident","size_bytes":2955576,"sha256":"d652b23b4b79026dfa4dd16b6566a9c0c1862ed18b9c86d13d444c35a953943a","download_url":"https://github.com/kore-pl/kore-plugin-site/releases/download/v0.8.1/site-0.8.1.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["web","ops"]}
{"id":"ssl","name":"SSL 证书与自动续期插件","version":"0.8.0","depth_level":"production","lifecycle":"lazy","size_bytes":3219769,"sha256":"e9b0a8513b226f605f9bd71f02fe52def8532923b5e00fc223372a91af02165e","download_url":"https://github.com/kore-pl/kore-plugin-ssl/releases/download/v0.8.0/ssl-0.8.0.tar.gz","requires_kore":">=0.1.0 <0.2.0","depends_on":[],"conflicts":[],"scenario_tags":["web","sec"]}
```

> 写入方式提示：`index/plugins.json` 用 `json.dumps(indent=2, ensure_ascii=False)` 重写与原文**逐字节格式兼容**（实测 `FORMAT_FIDELITY=yes`），可安全整体重写；或只改上述 4 个字段。

### 3.2 versions.lock.json 需追加的 10 条（**只追加**）

```json
{"id":"container","append":{"version":"0.6.0","sha256":"b28db2a9328dfdfcc9781f5cd5d40f394280428c8faea66e9eec7a973660a19c"}}
{"id":"cron","append":{"version":"0.8.0","sha256":"5f6bd1ea8b02d2ff51c07c8370c3fbefd98d20911340661a5d480cec965a3db2"}}
{"id":"db-postgres","append":{"version":"0.4.0","sha256":"27a0af99c036cae9375d84306aaf6e9093d14c1cb118795d0adbc4df9c06ae9c"}}
{"id":"firewall","append":{"version":"0.3.0","sha256":"6b2acbb629c6c2bef5c7ec94c9c1f2e57a6d798189f7326ebb392f8c4276bf42"}}
{"id":"monitor","append":{"version":"0.5.0","sha256":"d563ec64eafb98c4e8f88abdf3ec04c5e592c88e2543e6c6119069e0533f0424"}}
{"id":"runtime-node","append":{"version":"0.3.0","sha256":"541ba6e68dce6a6d47f14109212d7812b9b67350685c0f054f43f213d10be331"}}
{"id":"runtime-php","append":{"version":"0.3.0","sha256":"ad5d99bb82dee7b5ac47b670e01d009eef40e12b0c095749151f2c95865c79d2"}}
{"id":"runtime-python","append":{"version":"0.4.0","sha256":"05ce6b032f2b335d362df6f9886dbb32c32298572641bbc63bc62f61f0dfaa8c"}}
{"id":"site","append":{"version":"0.8.1","sha256":"d652b23b4b79026dfa4dd16b6566a9c0c1862ed18b9c86d13d444c35a953943a"}}
{"id":"ssl","append":{"version":"0.8.0","sha256":"e9b0a8513b226f605f9bd71f02fe52def8532923b5e00fc223372a91af02165e"}}
```

- **monitor 跳版已实测可接受**：账本由 0.3.1 直接追加 0.5.0（0.4.0 从未入账/入索引）。`validate-index.sh` 只校验「严格递增 + 末条与索引一致 + 同版本唯一 sha」，**不做跳版检查**——预演里 `validate-index` 在此账本下 exit 0（证据 §4 第 6 步），**无需补 0.4.0**。

### 3.3 presets 25 处 pin（7 个文件；`minimal.json` 无改动）

| 预设文件 | 处数 | 旧 → 新 |
| --- | --- | --- |
| full.json | 10 | container 0.5.5→0.6.0 / cron 0.7.0→0.8.0 / db-postgres 0.3.4→0.4.0 / firewall 0.2.6→0.3.0 / monitor 0.3.1→0.5.0 / runtime-node 0.2.5→0.3.0 / runtime-php 0.2.2→0.3.0 / runtime-python 0.3.2→0.4.0 / site 0.4.4→0.8.1 / ssl 0.7.1→0.8.0 |
| web-pro.json | 4 | monitor 0.3.1→0.5.0 / runtime-php 0.2.2→0.3.0 / site 0.4.4→0.8.1 / ssl 0.7.1→0.8.0 |
| gateway.json | 3 | firewall 0.2.6→0.3.0 / site 0.4.4→0.8.1 / ssl 0.7.1→0.8.0 |
| web-lite.json | 3 | runtime-php 0.2.2→0.3.0 / site 0.4.4→0.8.1 / ssl 0.7.1→0.8.0 |
| security.json | 2 | firewall 0.2.6→0.3.0 / ssl 0.7.1→0.8.0 |
| dev.json | 2 | runtime-node 0.2.5→0.3.0 / runtime-python 0.3.2→0.4.0 |
| db-only.json | 1 | db-postgres 0.3.4→0.4.0 |
| **合计** | **25** | 与计划表逐条一致 |

> 只改 `version`，`desired` 与其余字段不动；`json.dumps(indent=2, ensure_ascii=False)` 重写与原文**格式一致**（对 `gateway.json`/`db-only.json` 逐字节核对 `fidelity=True`）。

---

## 4. 任务 4 · 重签预演（/tmp/fake-index，已删除）

整仓来源：`git -C kore-plugins archive HEAD | tar -x -C /tmp/fake-index`（干净树，无 untracked 干扰）。
副本上应用 §3 全部草稿（index 10 + lock 10 + presets 25）后逐步执行：

| # | 步骤 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- | --- |
| 1 | 建副本 | `git archive HEAD \| tar -x -C /tmp/fake-index` | 0 | 24 条索引 + scripts/presets/market |
| 2 | 应用草稿 | python（§3 的 index/lock/presets 改写） | 0 | `applied: index10+lock10+presets25` |
| 3 | **先验负例**：改索引未重建 market | `validate-index.sh` | **1** | 1c 步列出 10 条 `market↔index` 版本差（container 0.5.5 vs 0.6.0 … ssl 0.7.1 vs 0.8.0），提示 `bash scripts/build-market.sh` |
| 4 | 重建市场页 | `bash scripts/build-market.sh` | 0 | `[OK] 生成 …/market/plugins.js：24 个插件（3765 字节）` |
| 5 | 重签（默认私钥路径） | `KORE_SIGNING_KEY=$HOME/.config/kore/signing/index-signing.seed bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名`；`plugins.json.sig` sha=`987e66110fde301919c96f6017c91701d38e5343d0ae56dba5dee09577d11dc7`（基线 b02a3598…） |
| 6 | **正例** | `bash scripts/validate-index.sh` | **0** | 6×`[OK]`：schema 24 条 / 账本 24 条 / 预设 47 引用 / market 逐字节一致 / ed25519 验签通过 / 全部通过 |
| 7 | **反例**：`plugins[0].version="9.9.9"` | `bash scripts/validate-index.sh` | **1** | `[FAIL] 索引 echo@9.9.9 sha=0a2153ddb1f9 与基线最新 echo@0.1.5 sha=0a2153ddb1f9 不一致` |
| 8 | 字节级还原 | `cp index/plugins.json.orig index/plugins.json` | 0 | 还原后 sha=`0818a03f6cbf3d6c471e81623ce272160b3687e58804a9bf65659f608c2e6746` == 基线，**逐字节相同** |
| 9 | 预设校验 | `bash scripts/validate-presets.sh`（草稿态） | **0** | 8 预设全部 `[OK]`；常驻 ≤1/3、包体积最大 full 37.85 MiB；`8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |
| 10 | 市场页一致性 | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 11 | 真仓核对 | `sha256sum kore-plugins/index/plugins.json` 等 | — | index **0818a03f…**、sig **b02a3598…**（与开工前一致）、`git status` **空** |
| 12 | 清理 | `rm -rf /tmp/fake-index` | 0 | `ls: cannot access '/tmp/fake-index'` |

预演结论：**草稿可一次跑通**；顺序必须是「改索引 → build-market → sign → validate」，且「索引已改、market 未重建」会被 1c 拦下（第 3 步实证）。

---

## 5. 任务 5 · 授权后精确命令序列

固定映射（10 仓 / 版本 / 本地 HEAD）：

| 插件 | 版本 | 本地 tag | HEAD（前 8） | origin/main 落后 |
| --- | --- | --- | --- | --- |
| container | 0.6.0 | 无 | f5dd1a61 | 2 |
| cron | 0.8.0 | 无 | e2bf184d | 2 |
| db-postgres | 0.4.0 | 无 | 4d43ed16 | 3 |
| firewall | 0.3.0 | 无 | 553d2477 | 2 |
| monitor | 0.5.0 | 无 | 4395d1f9 | 4 |
| runtime-node | 0.3.0 | 无 | 6fc250b5 | 2 |
| runtime-php | 0.3.0 | 无 | 880d00ba | 2 |
| runtime-python | 0.4.0 | 无 | 7e855ea6 | 2 |
| site | 0.8.1 | **有**（annotated → 2a72ead） | 8ac2b5bc | 7 |
| ssl | 0.8.0 | 无 | e46010bc | 2 |

### P0 冻结与收口（本地，可回滚）

```bash
cd /home/pt/Work/GolandProjects/kore-pl
# P0-1 site 在途改动必须先定夺（见 §7 阻塞 1），二选一：
git -C kore-plugin-site status --short
#  P0-1a 收口：提交 → 必须重打 dist 且重打「未推送」的 v0.8.1（sha 会变，§3 的 site sha 需更新）
#  P0-1b 移出：git -C kore-plugin-site stash push -u -m "pre-release-<date>"（推荐；tag/包不动）

# P0-2 提交 make dist 回填的 size_bytes（3 仓，精确路径）
for id in runtime-node runtime-php runtime-python; do
  git -C kore-plugin-$id commit -m "[agent:release-batch-54] chore(release): $id 收口 size_bytes" -- info.json
done
git -C kore-plugin-monitor status --short info.json   # 期望：空
```

### P1 打 annotated tag（9 仓；**site 跳过**，已存在且钉对树）

```bash
cd kore-plugin-<id>
git tag -a v<ver> $(git rev-parse HEAD) -m "<id> v<ver>"   # 必须显式传 sha，禁默认 HEAD
git cat-file -t v<ver>        # 期望：tag（不是 commit）
git rev-parse v<ver>^{}       # 期望：== git rev-parse HEAD
```
site 的等价核对（勿重打）：
```bash
git -C kore-plugin-site rev-parse v0.8.1^{}   # 期望 2a72eadf1a62ca1267701acf204d6f839e28c5b4
git -C kore-plugin-site show v0.8.1:info.json | sha256sum   # 期望 a395f595688397166a72483044c1240d1442a61c798e2178e19f2844aedfea2c
```

### P2 推三端（**不可逆**；origin 先推，失败即终止）

```bash
# 凭据垫片：token 不进 argv / 不进日志（G-30）
umask 077
export GITEE_TOKEN=$(sed -n 's/^GITEE_TOKEN=//p' ~/.config/environment.d/10-api-tokens.conf | tr -d '"')
cat > /tmp/askpass.sh <<'EOF'
#!/bin/sh
case "$1" in *sername*) echo pengtang1024 ;; *) printf '%s' "$GITEE_TOKEN" ;; esac
EOF
chmod +x /tmp/askpass.sh

# 每仓（10 次，顺序固定）
git push origin main && git push origin v<ver>                          || exit 1   # Gitea 权威源
git push https://github.com/kore-pl/kore-plugin-<id>.git main                       # gh credential helper 已配
git push https://github.com/kore-pl/kore-plugin-<id>.git v<ver>
GIT_ASKPASS=/tmp/askpass.sh git push https://gitee.com/pengtang1024/kore-plugin-<id>.git main
GIT_ASKPASS=/tmp/askpass.sh git push https://gitee.com/pengtang1024/kore-plugin-<id>.git v<ver>
```
> SSH 不可用（沙箱拦 22 端口），故 GitHub/Gitee 一律用 HTTPS URL 覆盖 SSH remote；**不要**改 remote 配置本身。

### P3 GitHub release（10 个）+ 资产回读

```bash
gh release create v<ver> dist/<id>-<ver>.tar.gz -R kore-pl/kore-plugin-<id> --verify-tag \
  --title "<id> v<ver>" \
  --notes-file <(sed -n "/^## \[<ver>\]/,/^## \[/p" CHANGELOG.md | head -40)

# 回读（发版自查第 2 条）
curl -sSL https://github.com/kore-pl/kore-plugin-<id>/releases/download/v<ver>/<id>-<ver>.tar.gz | sha256sum
```
> 资产约定已核对：现有 release 只挂 `<id>-<ver>.tar.gz` 一个资产（例：container v0.5.5），**不挂 .sha256**，保持一致。

### P4 Gitee release（10 个，幂等补建）

```bash
bash kore/scripts/gitee-release-fill.sh --dir ../kore-plugin-<id> --require-dist
# 期望 exit 0：建 release（带 target_commitish）+ 上传资产 + 下载回读 sha256 与本地比对
```
原始 API 兜底（脚本异常时，owner=pengtang1024）：
```bash
curl -sS -X POST "https://gitee.com/api/v5/repos/pengtang1024/kore-plugin-<id>/releases" \
  -H "Authorization: token $GITEE_TOKEN" \
  -d "tag_name=v<ver>" -d "name=<id> v<ver>" -d "target_commitish=<peeled-sha>" -d "body=<CHANGELOG 段>"
# 取返回 id 后：
curl -sS -X POST "https://gitee.com/api/v5/repos/pengtang1024/kore-plugin-<id>/releases/<id>/attach_files" \
  -H "Authorization: token $GITEE_TOKEN" -F "file=@dist/<id>-<ver>.tar.gz"
```

### P5 索引 + 账本 + 预设 + market + 重签（**必须在 P3/P4 之后**）

```bash
cd kore-plugins
# 5a index/plugins.json：10 条按 §3.1 改 version/sha256/size_bytes/download_url
# 5b index/versions.lock.json：按 §3.2 追加 10 条（只追加）
# 5c presets/*.json：按 §3.3 改 25 处 pin（7 个文件）
bash scripts/build-market.sh      # 期望 exit 0：[OK] 24 个插件（3765 字节）
bash scripts/sign-index.sh        # 期望 exit 0：[OK] 已用长期密钥签名（默认读 ~/.config/kore/signing/index-signing.seed）
bash scripts/validate-index.sh    # 期望 exit 0：6×[OK]（含 1c market 与 ed25519）
```
> 顺序理由：本地索引目录**可能**就是运行实例读取的目录（见 §7 风险 3），先改索引后补 release 会出现商店指向 404 的窗口。

### P6 门禁

```bash
cd ../kore
make market-check      # 期望 [OK] 逐字节一致
make store-check       # 期望 24 pass / 0 fail（README_VERSION_DRIFT 为 WARN）
make presets-check     # 期望 8 pass / 0 warn / 0 fail（需可写 /etc，见 §7 阻塞 2）
```

### P7 推索引仓（**不可逆**）

```bash
cd ../kore-plugins
git add index/plugins.json index/plugins.json.sig index/versions.lock.json market/plugins.js \
        presets/full.json presets/gateway.json presets/web-pro.json presets/web-lite.json \
        presets/security.json presets/dev.json presets/db-only.json      # 精确列文件，禁 git add .
git commit -m "[agent:release-batch-54] chore(index): 收录 10 插件新版本 + 账本 + 预设 pin，第 54 把重签，重建 market" \
  -- index/plugins.json index/plugins.json.sig index/versions.lock.json market/plugins.js \
     presets/full.json presets/gateway.json presets/web-pro.json presets/web-lite.json \
     presets/security.json presets/dev.json presets/db-only.json
git push origin main
git push https://github.com/kore-pl/kore-plugins.git main
GIT_ASKPASS=/tmp/askpass.sh git push https://gitee.com/pengtang1024/kore-plugins.git main
```

### P8 三方一致（只读）

```bash
curl -s localhost:8787/api/v1/system/info        # 核对 paths.index_dir（需鉴权，见 §7 风险 3）
curl -s localhost:8787/api/v1/store/plugins      # 10 个 id 的 version == 索引 == tag
curl -sIL <每条新 download_url>                  # 期望 10/10 HTTP 200
```

### P9 清理

```bash
unset GITEE_TOKEN; rm -f /tmp/askpass.sh
```

---

## 6. 任务 6 · 一旦执行就不可回滚的动作（逐项确认）

| # | 动作 | 数量 | 不可逆性 | 回滚代价 |
| --- | --- | --- | --- | --- |
| R1 | 10 仓 `main` 推送 × 3 端 | 30 次 | 中 | 历史前移；**禁 force-push**，只能追加 revert 提交 |
| R2 | 10 个 annotated tag 推送 × 3 端 | 30 次 | **高** | 已推 tag 不得移动/覆盖；删远端 tag 亦属改写历史 → 基本等于永久 |
| R3 | GitHub release + 资产 ×10 | 10 | **高** | 同版本资产不许覆盖（RELEASE.md:131）；只能删 release 后重发 |
| R4 | Gitee release 补建 ×10 | 10 | 中 | 幂等可重跑；删除需 R6 |
| R5 | kore-plugins `main` 推送 ×3 端 | 3 次 | 中 | 索引/签名/账本对外可见即生效 |
| R6 | `gitee-release-prune.sh` **真删** | site 7 / ssl 6（超 5） | **高（需单独授权）** | 删 release 含附件，**不可恢复**；先 `--dry-run` 出清单 |
| R7 | SDK tag（`pkg/pluginapi/v0.2.0`、`v0.3.0`）+ kore 主仓 105 提交推送 | 2 tag + 1 push | **高（需单独授权）** | 一次性公开 105 个内核提交；tag 一旦推不可改 |
| R8 | 本地：build-market / sign-index / 索引 commit | 3 次 | 低 | `git checkout` 可回滚；重签可重跑（公钥常量不变，无需重启） |

> R1–R5 含在计划 §0 那句授权内；**R6、R7 必须单独点头**。

---

## 7. 阻塞与风险（诚实清单）

### 阻塞 1（**发 site 前必须解决**）：site 工作树 6 个在途改动

```
MM apply.go                                   # 已暂存 + 工作树又改（净 16+/39-）
D  rollback.go        ?? rollback.go          # 改名未登记
D  tests/boundary/rollback_window_test.go  ?? tests/boundary/rollback_window_test.go
?? zeroparam_test.go
```
- 违反 [RELEASE.md:85] 发版窗口冻结；无法回答「dist 是从哪棵树打的」。
- **tag 本身没问题**：`v0.8.1` → `2a72ead`，是 HEAD `8ac2b5bc` 的**祖先**，两者只差 1 个 `.gitignore` 提交；`info.json` 在 tag / HEAD / dist 三处 sha256 **完全相同**（`a395f595…`）→ **dist 与 tag 树一致，不需要重打 tag**。
- 二选一：**(a)** 收口提交 → 代码变了就得重打 dist、重打未推送的 `v0.8.1`，§3.1 的 site sha 作废需重算；**(b)** `git stash push -u` 移出在途改动（推荐，tag/包不动）。

### 阻塞 2（环境，不是代码）：`make presets-check` 在本会话失败

```
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: site:
  go test ./tests/boundary/ -count=1 未通过：--- FAIL: TestBoundaryNeedRootWhenConfDirRootOwned
  needroot_test.go:66: 错误码="E_INTERNAL" 期望 "E_NEED_ROOT"
  （msg=打开站点清单锁失败: open /etc/kore-site-manifest.json.lock: read-only file system）
presets-check: 8 pass, 0 warn, 1 fail   → exit 1
```
- **已定性为沙箱产物**：在**干净 HEAD 的 `/tmp` archive 上同一用例同样失败**（本会话 `/etc` 只读，open 失败被归到 `E_INTERNAL`，用例期望 `E_NEED_ROOT`）→ 与脏树、与本批改动**无关**。
- 授权执行时需在 `/etc` 可写（或该用例前提成立）的会话里跑，预期恢复 `8 pass / 0 fail`。本会话 `make market-check` = 0、`store-check` = 24 pass/0 fail/17 warn。

### 风险 3：线上实例无法核对（只读也受限）

- `GET localhost:8787/api/v1/system/info` 与 `/store/plugins` 均返回 **401 `E_UNAUTHORIZED`** → 本会话做不了计划 B9 的三方一致核对。
- `.kore-local.yaml` 的 `index_dir` = `/home/pt/Work/GolandProjects/kore-plugins/index`，该路径在沙箱视图（`ro-bind /`）下**不存在** → **无法确认**改 `kore-pl/kore-plugins/index` 是否即时影响线上商店。按 G-29 未触碰运行态；授权执行时先 GET 核对，再决定是否需要重启（仅换签名不需要重启，换公钥才需要）。

### 风险 4：3 个仓的 `info.json` 已被 `make dist` 回填但**未提交**

见 §1.2。不提交就打 tag → tag 树与包内 `info.json` 不一致（G-17 延伸）。授权后第一条动作。

### 风险 5：4 个仓各留 1 个 untracked 测试文件

`zeroparam_test.go`（monitor / runtime-node `internal/nodeop/` / runtime-php `internal/phpop/` / runtime-python `internal/pyop/`）+ site 1 个。
不影响包内容（tarball 只有 `info.json` + `bin/<id>` + `SHA256SUMS`），但违反「窗口 git status 干净」。建议移出或 `.gitignore`，**不删他人文件**。

### 风险 6：`store-check` 17 个 WARN（`README_VERSION_DRIFT`）

集中在 `file`（3）、`firewall`（1）、`runtime-node`（2）、`runtime-php`（2）、`runtime-python`（2）、`ssl`（2）等：README 正文里的 `dist/<id>-<ver>.tar.gz` 仍指向旧版本。发版后应随该仓检查点更新（WARN 不阻断，但属发版完整性缺口）。

### 已核实的好消息

| 项 | 实测 |
| --- | --- |
| 三端 HTTPS 读 | 全部 exit 0，`main` 同一 sha `1991e249…`（github / gitee / gitea） |
| GitHub 写通道 | `gh auth status` exit 0，account `pengtang1024`，scopes 含 `repo`；helper = `gh auth git-credential` |
| **Gitee 写权限**（计划 §8 风险 4，本轮补测） | token 只读探测：`GET /api/v5/user` → **HTTP 200**（login `pengtang1024`）；`GET /repos/pengtang1024/kore-plugin-container` → **HTTP 200**，`permission={pull:true, push:true, admin:true}` |
| 签名私钥 | `~/.config/kore/signing/index-signing.seed` 在位（0600，未读取内容），预演签名+验签通过 |
| 索引基线 | `index/plugins.json` sha `0818a03f…`、`plugins.json.sig` sha `b02a3598…`（开工=收工） |
| release 基线 | GitHub：container 10 / cron 8 / db-postgres 9 / firewall 7 / monitor 6 / runtime-node 8 / runtime-php 5 / runtime-python 9 / site 10 / ssl 9；Gitee：site 7、ssl 6、container 5（site/ssl 已超 5，待 prune） |

---

## 8. 证据索引（命令 + 退出码）

| # | 命令 | rc | 关键输出 |
| --- | --- | --- | --- |
| E1 | `make dist` ×4（monitor/runtime-node/runtime-php/runtime-python） | 0/0/0/0 | 见 §1.1 四个 sha |
| E2 | `git archive HEAD \| tar -x -C /tmp/repro-<id> && make dist && cmp` ×4 | 0 | `BYTE_IDENTICAL=yes` ×4 |
| E3 | `sha256sum dist/*.tar.gz` vs `.sha256`（6 仓） | 0 | 6/6 一致 |
| E4 | `git archive HEAD` → `/tmp/fake-index` + 草稿应用 | 0 | `applied: index10+lock10+presets25` |
| E5 | `validate-index.sh`（改索引未重建 market） | **1** | 10 条 market↔index 版本差 |
| E6 | `build-market.sh` | 0 | `[OK] …24 个插件（3765 字节）` |
| E7 | `sign-index.sh`（KORE_SIGNING_KEY=默认路径） | 0 | sig sha `987e6611…` |
| E8 | `validate-index.sh`（正例） | **0** | 6×[OK] |
| E9 | `validate-index.sh`（篡改 version=9.9.9） | **1** | `[FAIL] 索引 echo@9.9.9 … 与基线最新不一致` |
| E10 | `cp orig → plugins.json` | 0 | sha `0818a03f…` == 基线 |
| E11 | `validate-presets.sh`（草稿态） | **0** | 8 预设 / 0 FAIL / 0 WARN |
| E12 | `build-market.sh --check` | **0** | `[OK] 逐字节一致（24 个插件）` |
| E13 | `rm -rf /tmp/fake-index` | 0 | 目录不存在 |
| E14 | 真仓 `sha256sum index/*` + `git status` | 0 | 0818a03f… / b02a3598… / status 空 |
| E15 | `make market-check` | 0 | `[OK] 逐字节一致（24 个插件）` |
| E16 | `bash scripts/store-check.sh` | 1（WARN 级） | `24 pass, 0 fail, 17 warn`；DIST 164 一致 / 0 缺件 / 31 索引未收录跳过 |
| E17 | `make presets-check` | **1** | 8 pass / 1 fail（site 判据①，见 §7 阻塞 2） |
| E18 | `go test ./tests/boundary/ -run TestBoundaryNeedRoot…`（脏树 & 干净 HEAD） | FAIL/FAIL | 两边同样 `read-only file system` → 环境产物 |
| E19 | `git ls-remote https://<github/gitee/gitea>…` | 0 | 三端同 sha `1991e249…` |
| E20 | `gh auth status` | 0 | `✓ Logged in … pengtang1024` |
| E21 | `curl -H "Authorization: token ***" /api/v5/user` + `/repos/…` | 0（HTTP 200/200） | push/admin=true |
| E22 | `gh release list -R …` ×10 | 0 | 见 §7 release 基线 |

---

## 9. 一句话

本地预执行**全部就绪**（4 个 dist 已产出且可复现、6 个 dist 已交叉核对、10 条索引/账本/25 处 pin 草稿齐备、重签预演正反例全绿、真仓零改动）；**唯一必须先解决的是 site 工作树 6 个在途改动**（二选一：stash 移出，或收口后重打 dist 与未推送的 tag），另有 3 仓 `info.json` 待提交为授权后第一条动作。授权后剩下的不可回滚动作是：**10 仓 × 3 端 main 推送（30）+ 10 个 annotated tag × 3 端推送（30）+ 10 个 GitHub release + 10 个 Gitee release 补建 + 1 次 kore-plugins 索引推送**；而 **Gitee release prune（R6）与 SDK tag / kore 主仓 105 提交推送（R7）需单独点头**。
