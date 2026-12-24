> [!WARNING]
> **已过期标注（2026-11-26）**：本文件记录的「SSH 不可用 / 改用 HTTPS 覆盖 SSH remote」是 2026-11-25 某受限发版沙箱会话的历史快照，当时因 `/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf` 属主损坏且 22 端口被拦而成立，**当前已不成立**。2026-11-26 实测 kore 三个 SSH remote（github / gitee / gitea）的 `git push --dry-run` 全部 RC=0 并显示真实 ref 更新，SSH 通道正常，无需 `GIT_SSH_COMMAND` 绕行、无需 HTTPS 兜底、不受 OAuth workflow scope 限制。推送口径以 `docs/GITEE-MIRROR.md` 为准（走 SSH，不用 HTTPS 明文口令）。下方原文仅作历史追溯，请勿据此执行。

# 发版批次计划（release-batch-plan）

> 生成：2026-11-25 · 作者：architect（release-batch-plan）· 状态：**只读扫描 + 待授权**
> 范围：`kore` / `kore-plugins` / 24 个 `kore-plugin-*` 仓
> 纪律声明：本轮**未 push、未打 tag、未建 release、未重签、未改索引/插件代码、未碰运行态（G-29 未触）**；除本文件外零写入。

---

## 0. 一句话授权摘要（可直接复制给用户）

> **「授权按 `kore/.agents/verify/release-batch-plan.md` 执行发版：把 container / cron / db-postgres / firewall / monitor / runtime-node / runtime-php / runtime-python / site / ssl 共 10 个插件仓推到三端 main、打 annotated tag、建 10 个 GitHub release 并补建 10 个 Gitee release；随后同批更新 kore-plugins 索引 10 条 + 版本账本 + 7 个预设 25 处 pin、重建 market、第 54 把重签、跑 validate 正反例与 market-check / presets-check / store-check。不做 force-push、不覆盖同版本资产、不动运行态、不动 kore 主仓与 SDK tag。」**

授权即覆盖的不可逆动作：**10 仓 × 3 端 = 60 次推送（10 次 main + 10 次 tag，各推 3 端）+ 10 个 GitHub release + 10 个 Gitee release + 1 次 kore-plugins 推送**。
**不在**该句内、需单独点头的两件事见 §7（Gitee release prune 删历史、SDK tag 与 kore 主仓 105 个提交推送）。

---

## 1. 结论速览

| 项 | 实测值 |
| --- | --- |
| 插件仓总数 | 24（`kore-plugin-*` 目录 24 个，索引 `plugins` 24 条） |
| 已同步（仓内版本 == 索引版本 == 账本 sha） | **14** |
| 待发版（仓内版本 > 索引版本，dist 已就绪） | **6**：container / cron / db-postgres / firewall / site / ssl |
| 缺 dist（仓内版本 > 索引版本，无对应 tar.gz） | **4**：monitor / runtime-node / runtime-php / runtime-python |
| 索引当前健康度 | `validate-index.sh` **exit 0**（24 条 schema/唯一性/单调/账本/sig/market 全绿） |
| 索引里 24 条 download_url 可达性 | **24/24 HTTP 200** |
| 需授权的 release 数 | GitHub **10** + Gitee **10** = 20 |
| 索引改动量 | plugins.json 10 条、versions.lock 追加 10 条、presets 7 文件 25 处 pin |

**一句话判据**：本轮不是"补发一两个包"，而是**索引落后于 10 个仓的一次整体对账**；其中 4 个仓连包都还没打。

---

## 2. 环境与沙箱事实（决定"能不能从这里执行"）

| 事实 | 证据 | 影响 |
| --- | --- | --- |
| SSH 到 github / gitee / gitea **全部失败** | `git ls-remote github` → `Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf`（该文件 `nobody:nogroup 777` 坏链接）；`ssh -F /dev/null -T git@github.com` → `Connection closed by 198.18.0.23 port 22` | **不能按 GITEE-MIRROR 的 SSH 推送流程走**；沙箱网络对 22 端口做了拦截 |
| HTTPS 读三端 **可用** | `git ls-remote https://github.com/kore-pl/kore-plugin-site.git main` → `65e3293…` exit 0；gitee 同 sha exit 0；origin(gitea) HTTPS exit 0 | 推送需改走 HTTPS |
| GitHub 写通道可用 | `gh auth status` → `✓ Logged in to github.com account pengtang1024`；`credential.https://github.com.helper = gh auth git-credential` | GitHub push / `gh release create` 可直接跑 |
| `GITEE_TOKEN` **不在当前进程环境** | 对 `env` 做 `grep -c GITEE_TOKEN` → `0`；凭据文件存在：`~/.config/environment.d/10-api-tokens.conf`（**未读取内容**） | Gitee release 补建需执行者先 `export`（见 [GITEE-MIRROR.md:95](../../docs/GITEE-MIRROR.md)、:98、:113） |
| 签名私钥在位 | `~/.config/kore/signing/index-signing.seed` 存在（**未读取内容**） | 重签可执行；默认路径即脚本默认（[sign-index.sh:19](../../../kore-plugins/scripts/sign-index.sh)） |
| Go 工具链 | `go version go1.26.8 linux/amd64`；`make dist` 只依赖 `build: CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build …`（不跑测试） | 补 dist 不受 untracked 测试文件影响 |

> 沙箱注：上述 SSH 失败可能部分是沙箱产物；但**从本会话确实推不了 SSH**，计划里统一给 HTTPS 写法。

---

## 3. 全仓扫描表（24 仓，实测）

`dist` 列含义：**该行"仓内版本"对应的 `dist/<id>-<ver>.tar.gz`**；sha 为实测 `sha256sum` 前 8 位，字节数为 `stat -c%s` 实测值。索引版本行的 sha/size 与本地 dist **逐条比对无差异**（仅 `INFO_JSON_DRIFT` 为我最初的误比对，已排除）。

| # | 插件 | 仓内版本 | 索引版本 | dist 是否就绪（sha256 / size） | 状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | app-deploy | 0.3.3 | 0.3.3 | ✅ `3253c1a7…` / 1691013 | 已同步 |
| 2 | backup | 0.5.1 | 0.5.1 | ✅ `bc202ac6…` / 1718249 | 已同步 |
| 3 | container | **0.6.0** | 0.5.5 | ✅ `b28db2a9…` / 1548136 | **待发版** |
| 4 | cron | **0.8.0** | 0.7.0 | ✅ `5f6bd1ea…` / 1588412 | **待发版** |
| 5 | db-mysql | 0.5.2 | 0.5.2 | ✅ `cc172d7f…` / 1581024 | 已同步 |
| 6 | db-postgres | **0.4.0** | 0.3.4 | ✅ `27a0af99…` / 1671156 | **待发版** |
| 7 | discover | 0.3.1 | 0.3.1 | ✅ `972d932b…` / 1533965 | 已同步 |
| 8 | dns | 0.5.2 | 0.5.2 | ✅ `fce69085…` / 2973707 | 已同步 |
| 9 | echo | 0.1.5 | 0.1.5 | ✅ `0a2153dd…` / 1353316 | 已同步 |
| 10 | file | 0.3.5 | 0.3.5 | ✅ `db8388f0…` / 1697592 | 已同步 |
| 11 | firewall | **0.3.0** | 0.2.6 | ✅ `6b2acbb6…` / 2884060 | **待发版** |
| 12 | integrity | 0.5.1 | 0.5.1 | ✅ `22f9ec48…` / 1468288 | 已同步 |
| 13 | logs | 0.5.4 | 0.5.4 | ✅ `34301a77…` / 1601926 | 已同步 |
| 14 | monitor | **0.5.0** | 0.3.1 | ❌ 无 `monitor-0.5.0.tar.gz`（dist 最新只有 0.4.0） | **缺 dist** |
| 15 | process | 0.3.0 | 0.3.0 | ✅ `36d43524…` / 1468449 | 已同步 |
| 16 | redis | 0.6.0 | 0.6.0 | ✅ `3088ef0e…` / 1520442 | 已同步 |
| 17 | runtime-node | **0.3.0** | 0.2.5 | ❌ 无（dist 最新 0.2.5） | **缺 dist** |
| 18 | runtime-php | **0.3.0** | 0.2.2 | ❌ 无（dist 最新 0.2.2） | **缺 dist** |
| 19 | runtime-python | **0.4.0** | 0.3.2 | ❌ 无（dist 最新 0.3.2） | **缺 dist** |
| 20 | site | **0.8.1** | 0.4.4 | ✅ `d652b23b…` / 2955576 | **待发版** |
| 21 | ssh-guard | 0.3.1 | 0.3.1 | ✅ `260af4b5…` / 2840537 | 已同步 |
| 22 | ssl | **0.8.0** | 0.7.1 | ✅ `e9b0a851…` / 3219769 | **待发版** |
| 23 | terminal | 0.2.1 | 0.2.1 | ✅ `146a62bb…` / 1522791 | 已同步 |
| 24 | waf | 0.4.5 | 0.4.5 | ✅ `94680629…` / 2938640 | 已同步 |

补充事实：24 仓 `manifest.json.version` 与 `info.json.version` **全部一致**；10 个待发版仓的 `CHANGELOG.md` 顶部**都已有新版本条目**（`monitor` `## [0.5.0]`、`site` `## [0.8.1]`、`ssl` `## [0.8.0]` …），即 [RELEASE.md:72](../../docs/RELEASE.md) 的 bump 动作**已完成**，本轮只剩打包/发布/记账。

---

## 4. 待发版 10 仓：还缺什么

「远端 main 落后」= 本地 HEAD 有未推提交数（`git rev-list --count origin/main..HEAD`）。

| 插件 | 新版本 | dist | 本地 tag | 远端 tag 最高 | 远端 main 落后 | GitHub release | Gitee release | 还缺 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| container | 0.6.0 | ✅ | **无 v0.6.0** | v0.5.5 | 2 | 10 个，最高 v0.5.5 | 5 个，最高 v0.5.5 | tag + 推送 + 双端 release |
| cron | 0.8.0 | ✅ | **无 v0.8.0** | v0.7.0 | 2 | 8 个，v0.7.0 | 5 个，v0.7.0 | 同上 |
| db-postgres | 0.4.0 | ✅ | **无 v0.4.0** | v0.3.4 | 3 | 9 个，v0.3.4 | 5 个，v0.3.4 | 同上 |
| firewall | 0.3.0 | ✅ | **无 v0.3.0** | v0.2.6 | 2 | 7 个，v0.2.6 | 5 个，v0.2.6 | 同上 |
| monitor | 0.5.0 | ❌ | 无 | v0.3.1 | 4 | 6 个，v0.3.1 | 5 个，v0.3.1 | **make dist** + tag + 推送 + 双端 release |
| runtime-node | 0.3.0 | ❌ | 无 | v0.2.5 | 2 | 8 个，v0.2.5 | 5 个，v0.2.5 | **make dist** + 同上 |
| runtime-php | 0.3.0 | ❌ | 无 | v0.2.2 | 2 | 5 个，v0.2.2 | 5 个，v0.2.2 | **make dist** + 同上 |
| runtime-python | 0.4.0 | ❌ | 无 | v0.3.2 | 2 | 9 个，v0.3.2 | 5 个，v0.3.2 | **make dist** + 同上 |
| site | 0.8.1 | ✅ | **有 v0.8.1（annotated → `2a72ead`）** | v0.6.0 | 7 | 10 个，v0.6.0 | **7 个**（已超 5） | tag 免打，**直接推** + 双端 release + prune |
| ssl | 0.8.0 | ✅ | 无 | v0.7.1 | 2 | 9 个，v0.7.1 | **6 个**（已超 5） | tag + 推送 + 双端 release + prune |

逐仓要点：

- **site 的账已经挂在"推"上，不是"打"**：本地 `v0.8.1` 是 **annotated** tag → `2a72ead`；该树 `info.json` 版本 0.8.1、`size_bytes` 2955575，与本仓 `dist/site-0.8.1.tar.gz` 内嵌 `info.json` **逐字节相同** → 符合 [RELEASE.md:100](../../docs/RELEASE.md) 的"tag peeled sha == 打 dist 的树"。**不需要移动 tag**（也不允许移动已推 tag，此处未推）。
- **但 site 工作树有在途改动**（`MM apply.go` / `D rollback.go` + `?? rollback.go` / `D tests/boundary/rollback_window_test.go`，共 6 行）——**违反 [RELEASE.md:85](../../docs/RELEASE.md) 发版窗口冻结**。发布前必须由 site owner 收口（提交或明确放弃），否则 `git status` 不干净、且无法回答"dist 是从哪棵树打的"。
- **其余 9 仓工作树只有 1 个 untracked 测试文件**（`zeroparam_test.go` 形态），`info.json` **无未提交改动** → 不阻塞；建议顺手 `.gitignore` 或移走，保持发版窗口干净。
- **6 个 dist 已就绪的仓，dist 内嵌 `info.json` 与 `HEAD:info.json` 逐字节相同**（`container/cron/db-postgres/firewall/site/ssl` 全 True）→ 包与树亲缘成立；`declared size_bytes` 与实测差在 −1..+1，属 [RELEASE.md:53](../../docs/RELEASE.md) 的自指偏差（索引必须写**实测字节数**）。
- **4 个缺 dist 的仓 `info.json.size_bytes` 仍是旧版本的数**（例：runtime-node 1502824 = 0.2.5 的值）→ `make dist` 会回填，回填后**必须随发版检查点提交**，否则 tag 树与包不一致（[RELEASE.md:40](../../docs/RELEASE.md)、:42）。

---

## 5. 动作分层：本地可做 / 远端不可逆

| 类别 | 动作 | 可否本会话直接做 | 说明 |
| --- | --- | --- | --- |
| 只读预检 | validate-index / store-check / presets-check / market-check / `gitee-release-fill --dry-run` | ✅ | 全部只读，零远端写入 |
| 本地写 | `make build && make dist`（4 仓）、`git commit`（size_bytes 收口）、索引/账本/预设改写、`build-market.sh`、`sign-index.sh`、篡改反例 | ✅ | 重签虽本地，但**建议与发版同批**（避免索引已改、签名是旧的中间态） |
| **远端不可逆** | `git push`（main / tag，3 端 × 10 仓）、`gh release create` ×10、Gitee 补建 ×10 | ❌ **需授权** | 已推 tag 不许 force push（[RELEASE.md:96](../../docs/RELEASE.md)）；release 资产不许覆盖同版本（[RELEASE.md:131](../../docs/RELEASE.md)） |
| **删历史（更不可逆）** | `gitee-release-prune.sh` 真删 | ❌ **需单独授权** | site 7 个 / ssl 6 个已超 5；[GITEE-MIRROR.md:37](../../docs/GITEE-MIRROR.md)、:44 判序、:50 删除护栏 |
| 运行态 | 重启 kored / 改 `.kore-local*` | 🚫 **禁止（G-29）** | 本批**不需要**：公钥是编译期常量，重签不重启（[RELEASE.md:79](../../docs/RELEASE.md)）；只允许 GET 核对 |

---

## 6. 可执行批次计划（B0 → B9，顺序不可跳）

### B0 预检（只读，现在就能跑，0 风险）

```bash
cd kore-plugins && bash scripts/validate-index.sh          # 期望 exit 0（本轮基线已实测 exit 0）
cd ../kore && make market-check                            # 期望 [OK] 逐字节一致
cd ../kore && make store-check                             # 24 仓三件套（WARN 级）
cd ../kore && make presets-check                            # 8 pass
bash ../kore/scripts/gitee-release-fill.sh --dry-run --all  # 无需 token，列 Gitee 缺口
gh auth status                                              # 确认 github 写通道
```

### B1 补 4 个 dist（本地写；仅 monitor / runtime-node / runtime-php / runtime-python）

```bash
cd ../kore-plugin-<id>
git status --porcelain                 # 只允许已知 untracked 测试文件
make build && make dist                # 产出 dist/<id>-<v>.tar.gz + .sha256
# 复现性（干净树，不在发布树里跑，避免二次回填）：[RELEASE.md:74](../../docs/RELEASE.md)
rm -rf /tmp/repro-<id> && mkdir -p /tmp/repro-<id>
git archive HEAD | tar -x -C /tmp/repro-<id>
( cd /tmp/repro-<id> && make dist )
sha256sum dist/<id>-<v>.tar.gz /tmp/repro-<id>/dist/<id>-<v>.tar.gz   # 必须一致
rm -rf /tmp/repro-<id>
# size_bytes 回填必须进发版检查点：[RELEASE.md:40](../../docs/RELEASE.md)
git status --porcelain info.json && git add info.json \
  && git commit -m "[agent:release-batch-54] chore(release): <id> <v> 收口 size_bytes" -- info.json
```

### B2 打 tag（annotated，钉 sha，禁止默认 HEAD）

```bash
git tag -a v<v> $(git rev-parse HEAD) -m "<id> v<v>"
git cat-file -t v<v>              # 必须是 tag
git rev-parse v<v>^{}             # == 打 dist 的树   [RELEASE.md:87-94](../../docs/RELEASE.md)
```

> **site 例外**：`v0.8.1` 已存在且已核（→`2a72ead`，annotated，树与包一致），**跳过重打，直接进 B3**；前提是 B1 的"工作树干净"条件先满足。

### B3 推三端（**不可逆 · 需授权**）

```bash
# origin(Gitea 权威源) 先推，失败即终止；镜像只 WARN
git push origin main && git push origin v<v>        || exit 1
git push github main && git push github v<v>        || echo "WARN github"
git push gitee  main && git push gitee  v<v>        || echo "WARN gitee"
```

> 本会话 SSH 不可用（§2），实际执行需 `https://github.com/kore-pl/<repo>.git` + gh token（已在 credential helper）、`https://gitee.com/pengtang1024/<repo>.git` + token。顺序语义见 [GITEE-MIRROR.md:20-22](../../docs/GITEE-MIRROR.md)、[AGENTS.md:83](../../AGENTS.md)。

### B4 建 release（**不可逆 · 需授权**）

```bash
# GitHub（release 基线，全量保留）[RELEASE.md:76](../../docs/RELEASE.md)
gh release create v<v> dist/<id>-<v>.tar.gz -R kore-pl/kore-plugin-<id> \
   --title "<id> v<v>" --notes-file <(sed -n '/^## \[<v>\]/,/^## \[/p' CHANGELOG.md | head -40)
# 双端资产回读（发版自查第 2 条）[RELEASE.md:101](../../docs/RELEASE.md)
curl -sSL https://github.com/kore-pl/kore-plugin-<id>/releases/download/v<v>/<id>-<v>.tar.gz | sha256sum

# Gitee 补建（幂等；需 GITEE_TOKEN，从环境注入，不落日志）
export GITEE_TOKEN=***      # 由执行者从 ~/.config/environment.d/10-api-tokens.conf 取值，禁止 echo
bash kore/scripts/gitee-release-fill.sh --dir ../kore-plugin-<id> --require-dist
```

### B5 索引 + 账本 + 预设（本地写；与 market 同一提交）

- `kore-plugins/index/plugins.json`：10 条改 `version` / `sha256`（全 64 位）/ `size_bytes`（**实测字节数**，[RELEASE.md:50](../../docs/RELEASE.md)）/ `download_url`。
- `index/versions.lock.json`：**只追加** 10 条（[kore-plugins/AGENTS.md:7](../../../kore-plugins/AGENTS.md)）。
- `presets/*.json`：**25 处 pin、7 个文件**（不 bump 会让 `validate-index` 的"预设引用可解析"直接失败）：

| 预设文件 | 需改 pin |
| --- | --- |
| `full.json` | 10 条（container, cron, db-postgres, firewall, monitor, runtime-node, runtime-php, runtime-python, site, ssl） |
| `gateway.json` | firewall, site, ssl |
| `web-pro.json` | monitor, runtime-php, site, ssl |
| `web-lite.json` | runtime-php, site, ssl |
| `security.json` | firewall, ssl |
| `dev.json` | runtime-node, runtime-python |
| `db-only.json` | db-postgres |

```bash
cd kore-plugins && bash scripts/build-market.sh     # 必须同提交：[RELEASE.md:123](../../docs/RELEASE.md)
```

### B6 重签（第 54 把；本地，但与发版同批）

```bash
cd kore-plugins
bash scripts/sign-index.sh          # 默认读 ~/.config/kore/signing/index-signing.seed（[sign-index.sh:19](../../../kore-plugins/scripts/sign-index.sh)）
```

### B7 正反例（缺一不得宣布完成）

```bash
bash scripts/validate-index.sh; echo "rc=$?"        # 正例 rc=0
cp index/plugins.json /tmp/idx.bak
python3 - <<'PY'                                    # 反例：正文改 1 字节
import json;p="index/plugins.json";d=json.load(open(p))
d["plugins"][0]["version"]="9.9.9";json.dump(d,open(p,"w"),ensure_ascii=False,indent=2)
PY
bash scripts/validate-index.sh; echo "rc=$?"        # 期望非 0
git checkout -- index/plugins.json && rm -f /tmp/idx.bak
```

### B8 门禁

```bash
cd kore && make market-check && make presets-check && make store-check
cd kore-plugins && make check          # 可选：全段（约 160s+），PR 侧可 KORE_INDEX_SKIP_SIG=1
```

### B9 线上三方一致（只读核对，不重启、不改配置）

```bash
curl -s localhost:8787/api/v1/system/info | python3 -c 'import json,sys;print(json.load(sys.stdin)["paths"]["index_dir"])'
curl -s localhost:8787/api/v1/store/plugins | python3 -c 'import json,sys;print({p["id"]:p["version"] for p in json.load(sys.stdin)["plugins"]})'
# release tag 版本 == plugins.json version == store 返回版本   [RELEASE.md:114-117](../../docs/RELEASE.md)
```

### B10 推送索引仓（**不可逆 · 含在授权句内**）

```bash
cd kore-plugins && git push origin main && git push github main || true && git push gitee main || true
```

---

## 7. 用户授权清单

### 7.1 一句话可覆盖（= §0 那句）

| 授权项 | 数量 | 不可逆性 |
| --- | --- | --- |
| 10 仓 main 推送（origin→github→gitee） | 30 次推送 | 中（历史前移，正常操作） |
| 10 个 annotated tag 推送（3 端） | 30 次推送 | **高**（已推 tag 不许移动/force push） |
| GitHub release + 资产 | 10 | **高**（同版本资产不许覆盖） |
| Gitee release 补建 | 10 | 中（幂等，可重跑） |
| kore-plugins 索引推送 | 1 | 中 |
| 本地：4 次 make dist、索引/账本/预设改写、build-market、第 54 把重签、反例篡改后还原 | — | 低（可 `git checkout` 回滚，重签可重跑） |

### 7.2 **必须单独点头**的两件事

1. **Gitee release prune（删历史）**：site 7 个 / ssl 6 个已超 5；补建后更多。删 release 含附件，不可恢复（[GITEE-MIRROR.md:50](../../docs/GITEE-MIRROR.md) 删除护栏、:44 判序规则、:41 例外清单；先 `--dry-run`）。建议做法：`--dry-run` 出清单给用户过目后再真删。
2. **SDK tag 与 kore 主仓推送**：`pkg/pluginapi/v0.2.0`、`pkg/pluginapi/v0.3.0` **本地有 tag、GitHub 上 404**（`gh api repos/kore-pl/kore/git/refs/tags/pkg/pluginapi/v0.3.0` → `Not Found`），而 **site 的 `go.mod` 已 require v0.3.0**。kore 主仓 `origin/main` 落后 **105 个提交**。推它等于一次性公开 105 个内核提交 —— 与"插件发版"是两件事，需单独立项（含 [RELEASE.md:165-180](../../docs/RELEASE.md) 干净目录消费验证）。

---

## 8. 未核实 / 风险（诚实清单）

| # | 未核实项 | 原因 | 风险 |
| --- | --- | --- | --- |
| 1 | 6 个已就绪 dist 的**二进制**是否由 `HEAD` 源码构建 | 只核到 "tar 内 `info.json` == `HEAD:info.json`" + "sha/size 自洽"；重打 dist 属写操作，按要求未执行 | 低（发版自查 3 条可补）；若要铁证，B1 的 `git archive` 复现法对 6 仓也跑一遍 |
| 2 | 4 个缺 dist 的仓 `make dist` **能否成功** | 未执行构建（写操作） | 中（`size_bytes` 固定点 ±24 窗口收敛失败会 exit 1） |
| 3 | GitHub / Gitee **写权限** | 仅验证读（HTTPS）+ gh 登录 + 凭据 helper 存在；未做写测试 | 中（沙箱 SSH 被拦，必须 HTTPS） |
| 4 | `GITEE_TOKEN` 实际可用性 | 当前进程环境无该变量；凭据文件存在但**未读取**（G-30） | 中（[GITEE-MIRROR.md:95](../../docs/GITEE-MIRROR.md) 有同类事故：tag 推成功、release 页缺失） |
| 5 | site 在途改动的归属与意图 | 只读观察（`git status`），未看内容 | **高**：不解决就不能发 site（窗口冻结） |
| 6 | kore 105 个未推提交的内容性质 | 只看了 tip 3 条 | 中（影响 §7.2 第二项） |
| 7 | Gitee release 与 GitHub 资产的 sha 一致性 | 只统计了数量/最高版本，未下载比对 | 低（`gitee-release-fill` 内置回读校验） |
| 8 | `make check` 全 21 段 | 未跑（160s+ 且会构建主壳，属重活） | 低（本批只碰索引/插件仓，B8 已覆盖相关段） |
| 9 | monitor 索引跨两版（0.3.1 → 0.5.0，跳过 0.4.0） | 只读事实：index=0.3.1、dist 有 0.4.0 但从未入索引 | 需确认 0.4.0 是否"故意不发"；若是，B5 直接写 0.5.0 即可，账本无需补 0.4.0（只追加，不补历史） |

---

## 9. 证据附录（命令 + 退出码）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| E1 | `python3` 扫描 24 仓 `info.json`/`manifest.json`/`git tag --sort=-v:refname` | 0 | 24 行；容器版本与 tag 差异见 §3/§4 |
| E2 | `git ls-remote --tags origin` ×10（HTTPS，Gitea） | 0 | 10 仓远端最高 tag 均 < 仓内版本；site 最高 v0.6.0 |
| E3 | `git rev-list --count origin/main..HEAD` ×10 | 0 | container 2 / cron 2 / db-postgres 3 / firewall 2 / monitor 4 / runtime-* 2 / site 7 / ssl 2 |
| E4 | `sha256sum dist/*.tar.gz` vs `.sha256` 声明 | 0 | 24/24 一致（6 个新包 + 历史包） |
| E5 | tar 解 `info.json` 与 `git show HEAD:info.json` 比对 | 0 | 6/6 `True`（container/cron/db-postgres/firewall/site/ssl） |
| E6 | `cd kore-plugins && bash scripts/validate-index.sh` | **0** | `[OK]` ×6：schema 24 条、单调+唯一 sha、预设 47 引用、market 逐字节一致、ed25519 验签通过 |
| E7 | `curl -sIL` 24 条 index `download_url` | 0 | **24/24 http=200** |
| E8 | `gh release list -R kore-pl/kore-plugin-<id>` ×10 | 0 | 10 仓 GitHub release 最高版本 == 索引版本（无新版本） |
| E9 | `curl gitee.com/api/v5/repos/pengtang1024/<repo>/releases` ×10 | 0 | 多数 5 个；**site 7、ssl 6**（超保留上限） |
| E10 | `git ls-remote github/gitee/gitea`（SSH） | 非 0 | `Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf` |
| E11 | `git ls-remote https://github.com/... https://gitee.com/...` | 0 | 两侧 `main = 65e3293…`（与本地旧值一致，可读可推） |
| E12 | `gh auth status` | 0 | `✓ Logged in to github.com account pengtang1024` |
| E13 | `gh api repos/kore-pl/kore/git/refs/tags/pkg/pluginapi/v0.3.0` | 非 0（404） | `{"message":"Not Found"}`；本地 `git tag -l` 有 `pkg/pluginapi/v0.3.0 → 29f4fc3` |
| E14 | `git -C kore rev-list --count <remote_main>..HEAD` | 0 | `105`；kore-plugins `2`（`f17b0f5` / `37a0f6d`） |

引用位置：发版清单 [RELEASE.md:70-79](../../docs/RELEASE.md)；窗口冻结 [RELEASE.md:85](../../docs/RELEASE.md)；tag 钉 sha [RELEASE.md:87-94](../../docs/RELEASE.md)；发布后自查 [RELEASE.md:98-102](../../docs/RELEASE.md)；`size_bytes` 两套口径 [RELEASE.md:50](../../docs/RELEASE.md)；三方版本一致 [RELEASE.md:114-117](../../docs/RELEASE.md)；market 同提交 [RELEASE.md:123](../../docs/RELEASE.md)；三端推送顺序 [GITEE-MIRROR.md:20-22](../../docs/GITEE-MIRROR.md)、[AGENTS.md:83](../../AGENTS.md)；release 保留策略 [GITEE-MIRROR.md:36-37](../../docs/GITEE-MIRROR.md)；Gitee 补建 [GITEE-MIRROR.md:121-131](../../docs/GITEE-MIRROR.md)；账本只追加 [kore-plugins/AGENTS.md:7](../../../kore-plugins/AGENTS.md)；索引条目样例 [plugins.json:5-18](../../../kore-plugins/index/plugins.json)。

---

## 10. 建议的最小授权路径（给 lead 做决策）

1. **先放行 B1+B2 的本地部分**（补 4 个 dist、写索引/账本/预设、build-market、重签）→ 产物全在本地，可 diff、可回滚；此时**索引已指向尚未存在的 release，商店会短暂 404**，所以必须紧接着 B3/B4，不能停在这一步。
2. **再放行 B3+B4**（10 仓推送 + 20 个 release）→ 这是唯一的不可逆段，建议**分批 2×5 仓**跑，每批后立即回读资产 sha。
3. **B5-B9 收尾** → 立即跑 §2.3 的三方版本核对，避免重演 2026-11-23 的"商店显示旧版本"。
4. Gitee prune 与 SDK 另开一单。

> 若用户只想"先让商店对得上"，最短路径是 **10 仓 push+tag+release → 索引一处改 → 重签 → market**；4 个缺 dist 的仓可以**单独第二批**（它们现在索引里还是 0.2.x/0.3.x，属于"落后但不假"），不必拖住整批。
