# 发版批 R79 执行证据（release-r79）

> 执行者：`release-r79`（发版执行 worker）· 时间 2026-11-30 10:00–10:12 +08 · 任务 `task-450`（claim 时 revision 1 → 2）
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`
> 发版对象：`kore-plugin-ssh-guard v0.5.1`（D1c/D3 修复）+ `kore-plugin-waf v0.6.0`（升 production）+ `kore-plugins` 索引收口
> 口径：命令 + 退出码 + sha/tag peeled + 三端回读 + Release URL + 24 条 download_url 全部实跑记录，未伪造；未 force push、未 reset、未删/改写历史 tag、未推多余分支、未碰 kore 仓 main / ledger-rollback 在途代码 / 8787 / `.kore-local-*` / 宿主；他人 dirty 基线原样；token 全程不明文（URL/输出脱敏）。
> 写产物说明：按任务卡「不推 kore 仓 main / 不动 kore 仓任何文件」及前批 `release-r67.md` 先例，本报告为唯一写产物，**保留为未跟踪文件，未 commit、未 push kore**（commit 会使 kore main 变成 ahead=1，且 kore 纯文档提交留后续批）。「精确 git add 报告文件」按纪律理解为「若暂存只精确暂存本报告、禁 `git add .`」，本批未产生需暂存的改动。

## 0. 硬前置盘点（动手前回读，命令 + 退出码）

| 仓 | 分支 / HEAD | 发版前 main | 发版前 ahead/behind | 他人 dirty 基线（原样不碰） |
| --- | --- | --- | --- | --- |
| `kore-plugin-ssh-guard` | develop = `c0badc13c59e78aa432b6f6e903f4ed0781c1257` | `604321ddbc81e2627817fb9adb84c88b384034af`（v0.5.0 旧） | 1/0（develop 领先 main 1） | `?? zeroparam_test.go` |
| `kore-plugin-waf` | develop = `1c1b58d2e8c8c58b3d19dfc83250003a46f2f8dd` | `63b7b89518328dbb856f8cc51bde7f9d9d6c7954`（v0.5.4 旧） | 1/0 | `?? internal/wafop/zeroparam_test.go` |
| `kore-plugins` | main = `5be1cc804716e36b7b2ed177c21113275e371685`（已含两版索引收口） | 同 HEAD | origin 2/0 · github 3/0 · gitee 3/0 | `?? .tmp-validate-out.txt` + `?? dist/` |

- 远端全部 HTTPS 可达（`git remote -v` EXIT=0）：origin=`https://gitea.iouf.cn/kore-pl/<repo>.git`（权威源）、github=`https://github.com/kore-pl/<repo>.git`、gitee=`https://gitee.com/pengtang1024/<repo>.git`（waf/部分仓配置为 SSH，本批统一用显式 HTTPS URL，规避只读 SSH ControlPath）。
- 签名 key：`ssh-keygen -lf /home/pt/.ssh/id_ed25519_github_docker_panel.pub` → `SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I`，与任务卡锚点一致；`gpg.format=ssh`、`user.signingkey=...docker_panel.pub`、`tag.gpgsign=true`。
- 凭据预检（不打印明文）：`git credential fill` 对三端 EXIT=0；`gh auth status` EXIT=0（github pengtang1024，token 含 repo 权限）；Gitee token 仅从 `~/.git-credentials` 读取、输出以 `<TOKEN>` 脱敏。
- 前置 tag 检查：`git tag -l v0.5.1` / `v0.6.0` 均为空（无同号旧 tag，无改写风险）。

## 1. main 纯 FF 修正（带旧值 CAS，禁 force/reset）

| 命令 | 退出码 / 结果 |
| --- | --- |
| `git -C kore-plugin-ssh-guard merge-base --is-ancestor main develop` | 0（纯快进前提成立） |
| `git -C kore-plugin-waf merge-base --is-ancestor main develop` | 0 |
| `git -C kore-plugin-ssh-guard update-ref refs/heads/main c0badc13… 604321dd…` | 0（CAS 命中旧值成功） |
| `git -C kore-plugin-waf update-ref refs/heads/main 1c1b58d2… 63b7b895…` | 0 |

回读：`ssh-guard main == develop == c0badc13c59e78aa432b6f6e903f4ed0781c1257`；`waf main == develop == 1c1b58d2e8c8c58b3d19dfc83250003a46f2f8dd`。未使用 force / reset / rebase。

## 2. dist sha 四处一致（实包 / `.sha256` / `index/plugins.json` / `index/versions.lock.json`）

| 产物 | size（实测） | sha256（实测，与任务卡锚点一致） |
| --- | --- | --- |
| `kore-plugin-ssh-guard/dist/ssh-guard-0.5.1.tar.gz` | 2,880,686 B | `032845be848de5fbc3ae19a7ec9efe780cddf0a2e22fd555ec3a4a710f93f112` |
| `kore-plugin-waf/dist/waf-0.6.0.tar.gz` | 2,947,691 B | `5728a3d8304976cce2bcf90ecaa0547bc16af2166a9d87ee191325a254087e81` |

- `sha256sum` + sidecar `.sha256` + `index/plugins.json` + `index/versions.lock.json` 四处逐字一致，EXIT=0。
- waf 索引 `size_bytes=2947692` vs 实测 `2947691`（Δ1）：属 `scripts/validate-index.sh:22-30` 明文的**自指估算值**（包体随声明数字变化，实测偏差 -29..+32 呈稀疏混沌映射），**sha 为权威**，非缺陷，不「修正」。
- `download_url`：`https://github.com/kore-pl/kore-plugin-ssh-guard/releases/download/v0.5.1/ssh-guard-0.5.1.tar.gz`、`https://github.com/kore-pl/kore-plugin-waf/releases/download/v0.6.0/waf-0.6.0.tar.gz`

## 3. 签名 annotated tag

| 命令 | 退出码 |
| --- | --- |
| `git -C kore-plugin-ssh-guard tag -s v0.5.1 -m "ssh-guard v0.5.1: D1c/D3 fix" c0badc1…` | 0 |
| `git -C kore-plugin-waf tag -s v0.6.0 -m "waf v0.6.0: promote to production" 1c1b58d…` | 0 |

`git verify-tag` 两者均输出 `Good "git" signature for pengtang1024@qq.com with ED25519 key SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I`，EXIT=0。`cat-file -t` = `tag`。

| tag | tag 对象 | peeled（回读） | 本地 main |
| --- | --- | --- | --- |
| ssh-guard `v0.5.1` | `71e4425da246a2a9be9f5e18a567ccf7d6562442` | `c0badc13c59e78aa432b6f6e903f4ed0781c1257` | 同值 ✓ |
| waf `v0.6.0` | `85650e55ea670c1784b35fa5bc596034150f93ce` | `1c1b58d2e8c8c58b3d19dfc83250003a46f2f8dd` | 同值 ✓ |

## 4. 索引收口（全 exit 0）

| 命令 | 退出码 / 关键输出 |
| --- | --- |
| `bash kore-plugins/scripts/validate-index.sh` | 0 · `[INFO] 签名校验：开启（ed25519 全量验签）` · `[OK] schema 24 条` · `[OK] 版本账本 24 条` · `[OK] 预设引用 47 条` · `[OK] market 逐字节一致（24 插件）` · `[OK] ed25519 签名验证通过（内置公钥）` · `[OK] 索引校验全部通过` |
| `bash kore-plugins/scripts/build-market.sh --check` | 0 · `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| `bash kore/scripts/presets-check.sh`（GOCACHE 改写） | 0 · `production 声明核对 17 条 · 判据①②全满足 17 条` · `go test PASS 17 / 不通过 0（31.0s）` · `presets-check: 8 pass, 0 warn, 0 fail` |

> presets-check 首跑 EXIT=1：17 条 production 全部 `go test ./tests/boundary/ [setup failed]`，根因为沙箱下 `~/.cache/go-build` 只读（`open .../da8fea…‑d: read-only file system`，脚本 `presets-check.sh:502-523` 继承 `os.environ` 仅覆写 GOWORK）。这是环境产物、非仓库缺陷。设 `GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.gocache-release-r79`（工作区内、未入库）后重跑全绿，如实记录。

## 5. 推送（HTTPS + 凭证，dry-run 先行，权威源先推）

- 前置 `ls-remote`：三端 main 均为旧值（ssh-guard `604321d`、waf `63b7b89`、kore-plugins `63035a3`），确认需 FF 推送。
- 逐远端 `git fetch <https-url> main:refs/remotes/<name>/main` EXIT=0；pure-FF 复核：ssh-guard main 1/0、waf 1/0、kore-plugins 2/0，`merge-base --is-ancestor <remote>/main main` 全部成立；`for-each-ref` 无 dependabot/分叉分支。
- **dry-run**（`push --dry-run` 三端 × 三仓，main + tag）：全部 EXIT=0，显示正确 main 更新 + `[new tag]`。
- **真实推送**（origin=Gitea 权威源先 → github → gitee，一批推完 main×3 + tag×2）：9 次推送全部 EXIT=0：
  - ssh-guard `604321d..c0badc1 main` + `[new tag] v0.5.1`（三端）
  - waf `63b7b89..1c1b58d main` + `[new tag] v0.6.0`（三端）
  - kore-plugins `63035a3..5be1cc8 main`（三端）
- Gitee/Gitea 出现 `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统`：良性凭证锁告警，推送仍 EXIT=0、远端已更新。

**ls-remote 回读（三端完全一致，均等于本地）**：

| ref | origin | github | gitee |
| --- | --- | --- | --- |
| ssh-guard main / v0.5.1 / peeled | `c0badc13…` / `71e4425d…` / `c0badc13…` | 同 | 同 |
| waf main / v0.6.0 / peeled | `1c1b58d2…` / `85650e55…` / `1c1b58d2…` | 同 | 同 |
| kore-plugins main | `5be1cc80…` | 同 | 同 |

## 6. Release 创建

| 平台 | 仓库 / tag | 结果 |
| --- | --- | --- |
| GitHub（`gh release create`，附 dist + `.sha256`） | `kore-pl/kore-plugin-ssh-guard` `v0.5.1` | EXIT=0 · https://github.com/kore-pl/kore-plugin-ssh-guard/releases/tag/v0.5.1 |
| GitHub | `kore-pl/kore-plugin-waf` `v0.6.0` | EXIT=0 · https://github.com/kore-pl/kore-plugin-waf/releases/tag/v0.6.0 |
| Gitee（API 建 release + attach_files，token 脱敏） | `pengtang1024/kore-plugin-ssh-guard` `v0.5.1` | create http=201（id `1385706`）；attach tar.gz http=201（id `3900998`, size 2880686）、.sha256 http=201（id `3900999`, size 89） |
| Gitee | `pengtang1024/kore-plugin-waf` `v0.6.0` | create http=201（id `1385707`）；attach tar.gz http=201（id `3901000`, size 2947691）、.sha256 http=201（id `3901001`, size 83） |

创建前已核对两端均无同号 release（GitHub 最新 ssh-guard v0.5.0 / waf v0.5.4；Gitee 同），无覆盖。

**新 download_url 首探**：ssh-guard v0.5.1 = 200（立即）、waf v0.6.0 = 200（立即）——无 404→200 CDN 延迟，无需重试计时。

## 7. 收口回读

| 检查 | 结果 |
| --- | --- |
| 索引 24 条 `download_url` 全量 GET（follow redirect） | **24/24 = 200**，non-200 = 0（逐条：echo/site/file/ssl/integrity/cron/ssh-guard/monitor/logs/dns/runtime-php/runtime-node/runtime-python/db-mysql/db-postgres/redis/backup/firewall/waf/container/app-deploy/terminal/process/discover 全 200） |
| 三端 ahead/behind（9 组 repo×remote） | **全部 `0 0`**（最终 fetch 后回读） |
| 多余分支 / force / 历史 tag | 无推送多余分支；无 force；未删改任何历史 tag |
| 他人 dirty 基线 | ssh-guard `?? zeroparam_test.go`；waf `?? internal/wafop/zeroparam_test.go`；kore-plugins `?? .tmp-validate-out.txt` + `?? dist/` —— 与开工前逐字一致，原样未碰 |
| kore 仓 / 8787 / `.kore-local-*` / 宿主 | 未改 kore 仓任何 tracked 文件、未推 kore main；未碰 8787、`.kore-local-*`、宿主 |

## 8. 结论

R79 发版执行完毕：两仓 main 经带旧值 CAS 纯 FF 对齐 develop，v0.5.1 / v0.6.0 为指定 ED25519 key 签名的 annotated tag 且 peeled 回读正确，三端（origin 权威源先）main+tag 一批推送并以 ls-remote 回读一致，GitHub + Gitee Release 均已创建并挂载 dist/.sha256，索引三项门禁全 0，24 条 download_url 全 200，三端 0/0，他人 dirty 原样。**全部硬纪律满足，无失败项。**
