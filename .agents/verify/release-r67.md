# site P1 发版执行证据（release-r67）

> 执行者：`release-r67`（发版执行 worker）· 时间 2026-11-29 19:43–19:52 +08 · 任务 `task-381`（claim 时 revision 2 → 3）
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`
> 口径：命令 + 退出码 + sha/tag peeled + 三端回读 + Release URL 状态全部实跑记录；未伪造；未 force push、未删/改写历史 tag、未推多余分支、未碰 8787/.kore-local-*/宿主 /etc、他人 dirty 原样；临时文件仅 /tmp（只读产物与 URL 清单），无仓库内临时资产。
> 例外说明：本报告为唯一写产物，按 lead 验收口径「ahead=0 / 三仓 main 正好停在发版 commit」保留，**未 commit**（若 commit 会使 kore main 变成 ahead=1，破坏发版终态）；与 kore 仓既有 `release-exec.md`/`release-batch-plan.md` 等未跟踪证据文件同形态。

## 0. 硬前置（动手前回读）

| 命令 | 退出码 / 结果 |
| --- | --- |
| `wc -l kore/.agents/verify/site-p1-verification.md` | 0 · 109 行 |
| `cat kore/.agents/verify/site-p1-verification.md` | 0 · 总评 **PASS**，四维全 PASS（临时 index 无污染 / 功能一致 / 门禁+截图硬门 / dist+索引一致），未发现 BLOCKED → 继续发版 |

## 1. 发版前状态核对

### 1.1 三仓 HEAD / 分支 / remote

| 仓 | 分支 | HEAD（发版前） | main（发版前） |
| --- | --- | --- | --- |
| kore-plugin-site | develop | `3f6f1f17a0331ce789d7e984465972eb2358a006` | `8d750dbd6a49a4b116a68bcee9a4a886124dbd59` |
| kore-plugins | main | `63035a345da7aabff4b4923c15407e814c679c21` | 同 HEAD |
| kore | main | `32be93b682140b2c846677cacae306ecfede827e` | 同 HEAD |

remote 全部 HTTPS 可达（`git remote -v` EXIT=0）：origin=`https://gitea.iouf.cn/kore-pl/<repo>.git`、github=`https://github.com/kore-pl/<repo>.git`、gitee=`https://gitee.com/pengtang1024/<repo>.git`（kore gitee 远端配置为 SSH，但本次统一用显式 HTTPS URL 推送，规避只读 ControlPath）。

### 1.2 dist sha/size 实测（与任务卡逐字一致）

| 产物 | size | sha256（实测） | sidecar |
| --- | --- | --- | --- |
| `kore-plugin-site/dist/site-0.9.0.tar.gz` | 2959443 B | `781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3` | 一致 |
| `kore/dist/kore-0.1.9.tar.gz` | 5154227 B | `d0246573cb57a06469a5b25bb10dbfb9337554d89067d6060df2acec6c4641e1` | 一致 |

命令 `stat -c '%s bytes %n' ...` / `sha256sum ...` / `cat ...sha256` 均 EXIT=0。

### 1.3 索引四处一致（site 0.9.0）

- `index/plugins.json`：`version=0.9.0`、`size_bytes=2959443`、`sha256=781ffe8b…`、`download_url=https://github.com/kore-pl/kore-plugin-site/releases/download/v0.9.0/site-0.9.0.tar.gz`
- `index/versions.lock.json`：site 段 `0.9.0` → `sha256=781ffe8b…`
- `market/plugins.js`：site `version=0.9.0`
- `presets/{full,gateway,web-lite,web-pro}.json`：4 处 site `version=0.9.0`

均 grep 实证，EXIT=0。info.json `size_bytes=2959445` 与实测差 Δ2 属文档化自指估算（容限 ±32），非缺陷。

### 1.4 签名 key

- `ssh-keygen -lf /home/pt/.ssh/id_ed25519_github_docker_panel.pub` → `256 SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I docker-panel (ED25519)` EXIT=0，与任务卡锚点一致。
- 三仓 `gpg.format=ssh`、`user.signingkey=/home/pt/.ssh/id_ed25519_github_docker_panel.pub`、`tag.gpgsign=true`。
- 凭据预检（不打印明文）：`printf ... | git credential fill >/dev/null` 对 gitea.iouf.cn/github.com/gitee.com 均 EXIT=0；`gh auth status` EXIT=0（github pengtang1024，token scopes 含 repo）。

## 2. site main 纯 FF 快进（CAS）

| 命令 | 退出码 / 结果 |
| --- | --- |
| `git -C kore-plugin-site merge-base --is-ancestor main develop` | 0（纯快进） |
| `git -C kore-plugin-site rev-list --left-right --count main...develop` | 0 · `0 1` |
| `git -C kore-plugin-site tag -l v0.9.0` | 0 · 空（tag 不存在，无改写风险） |
| `git -C kore-plugin-site update-ref refs/heads/main 3f6f1f1 8d750db` | 0（CAS 成功） |
| `git rev-parse refs/heads/main` / `refs/heads/develop` | 0 · 两者均 `3f6f1f17a0331ce789d7e984465972eb2358a006` |

## 3. 打签名 tag

| 命令 | 退出码 |
| --- | --- |
| `git -C kore-plugin-site tag -s -m 'site v0.9.0 release (site P1)' v0.9.0 3f6f1f1…` | 0 |
| `git -C kore tag -s -m 'kore v0.1.9 release (site P1)' v0.1.9 32be93b…` | 0 |
| `git -C kore-plugin-site verify-tag v0.9.0` | 0 · `Good "git" signature for pengtang1024@qq.com with ED25519 key SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I` |
| `git -C kore verify-tag v0.1.9` | 0 · 同上（同 key） |

tag peeled / tag object：

- site `v0.9.0`：peeled=`3f6f1f17a0331ce789d7e984465972eb2358a006`，tag object=`d199e4b14274886a290b0002b3eb85b756d92456`
- kore `v0.1.9`：peeled=`32be93b682140b2c846677cacae306ecfede827e`，tag object=`a577160a4868f9d8b0d99366861aabfcb7d06c22`

## 4. 一批推三端（HTTPS + 凭证）

推前 `git ls-remote` 实测远端基线（EXIT=0）：site main/develop=`8d750db`、plugins main=`2f84392`、kore main=`13d701c`，与任务卡一致（github/gitee 本次 ls-remote 正常返回，未见空返回）；FF 前置 `merge-base --is-ancestor` plugins/kore 均 EXIT=0。无 url insteadOf rewrite（`git config --get-regexp '^url\.'` EXIT=1）。

推送命令形态：`git push <https-url> <refspecs>`，`GIT_TERMINAL_PROMPT=0`，逐仓 fail-fast。stderr 出现 `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统` —— 这是 credential store helper 在沙箱只读下的写锁告警，凭据已从 secrets/keyring 正常读出，**不影响推送，push 退出码均为 0**。

### 4.1 site（`refs/heads/main`、`refs/heads/develop`、`refs/tags/v0.9.0`）

| 远端 | 命令 | 退出码 | 远端输出 |
| --- | --- | --- | --- |
| origin (gitea) | `git push https://gitea.iouf.cn/kore-pl/kore-plugin-site.git refs/heads/main:refs/heads/main refs/heads/develop:refs/heads/develop refs/tags/v0.9.0:refs/tags/v0.9.0` | 0 | `8d750db..3f6f1f1 main/develop`、`* [new tag] v0.9.0` |
| github | `git push https://github.com/kore-pl/kore-plugin-site.git …同上…` | 0 | `8d750db..3f6f1f1 main/develop`、`* [new tag] v0.9.0` |
| gitee | `git push https://gitee.com/pengtang1024/kore-plugin-site.git …同上…` | 0 | `8d750db..3f6f1f1 main/develop`、`* [new tag] v0.9.0` |

`ALL_SITE_PUSH_OK`。

### 4.2 plugins（`refs/heads/main`，按惯例不打 tag）

| 远端 | 命令 | 退出码 | 远端输出 |
| --- | --- | --- | --- |
| origin | `git push https://gitea.iouf.cn/kore-pl/kore-plugins.git refs/heads/main:refs/heads/main` | 0 | `2f84392..63035a3 main -> main` |
| github | `git push https://github.com/kore-pl/kore-plugins.git refs/heads/main:refs/heads/main` | 0 | `2f84392..63035a3` |
| gitee | `git push https://gitee.com/pengtang1024/kore-plugins.git refs/heads/main:refs/heads/main` | 0 | `2f84392..63035a3` |

`ALL_PLUGINS_PUSH_OK`。

### 4.3 kore（`refs/heads/main`、`refs/tags/v0.1.9`）

| 远端 | 命令 | 退出码 | 远端输出 |
| --- | --- | --- | --- |
| origin | `git push https://gitea.iouf.cn/kore-pl/kore.git refs/heads/main:refs/heads/main refs/tags/v0.1.9:refs/tags/v0.1.9` | 0 | `13d701c..32be93b main`、`* [new tag] v0.1.9` |
| github | `git push https://github.com/kore-pl/kore.git …同上…` | 0 | `13d701c..32be93b main`、`* [new tag] v0.1.9` |
| gitee | `git push https://gitee.com/pengtang1024/kore.git …同上…` | 0 | `13d701c..32be93b main`、`* [new tag] v0.1.9` |

`ALL_KORE_PUSH_OK`。合计 9 次 push 全部 exit 0。

### 4.4 三端 ls-remote 回读（推后立即）

| 仓 | 远端 | main | develop | tag |
| --- | --- | --- | --- | --- |
| site | origin/github/gitee | `3f6f1f1…` | `3f6f1f1…` | `v0.9.0` → `d199e4b…` 三端一致 |
| plugins | origin/github/gitee | `63035a3…` | — | — |
| kore | origin/github/gitee | `32be93b…` | — | `v0.1.9` → `a577160…` 三端一致 |

所有 `git ls-remote` EXIT=0。

## 5. Release

### 5.1 GitHub（`gh release create`，EXIT=0）

| Release | URL | 资产（size / digest） |
| --- | --- | --- |
| site v0.9.0 | https://github.com/kore-pl/kore-plugin-site/releases/tag/v0.9.0 | `site-0.9.0.tar.gz` 2959443 B `sha256:781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3`；`site-0.9.0.tar.gz.sha256` 84 B |
| kore v0.1.9 | https://github.com/kore-pl/kore/releases/tag/v0.1.9 | `kore-0.1.9.tar.gz` 5154227 B `sha256:d0246573cb57a06469a5b25bb10dbfb9337554d89067d6060df2acec6c4641e1`；`kore-0.1.9.tar.gz.sha256` 89 B |

### 5.2 Gitee（API v5，token 仅进程内 `$GITEE_TOKEN`，未落盘/未入日志）

- 首次尝试 site 建 release 因curl 参数 `--data-urlencode 'body@<'` 写错导致本地 curl exit 26（请求未发出、无副作用）；改参数后重跑成功——如实记录。
- `POST /repos/pengtang1024/kore-plugin-site/releases` → HTTP 201，release id=1383761，tag=v0.9.0。
- `POST /repos/pengtang1024/kore/releases` → HTTP 201，release id=1383763，tag=v0.1.9。
- 四个 `POST /releases/{id}/attach_files` → 均 HTTP 201：site tar id=3886645 (2959443 B)、site sha id=3886646 (84 B)、kore tar id=3886650 (5154227 B)、kore sha id=3886651 (89 B)。
- 鉴权 `GET /releases/tags/<tag>` → 均 HTTP 200（两个 tar 两个 sha 资产齐全，另 Gitee 自动附 source archive zip/tar.gz）。

Release 页 URL：
- site：https://gitee.com/pengtang1024/kore-plugin-site/releases/tag/v0.9.0
- kore：https://gitee.com/pengtang1024/kore/releases/tag/v0.1.9

### 5.3 下载 URL 回读（404→200 口径：首次探测即为 200，未观察到 404 阶段，如实记录）

命令形态 `curl -sSL --max-time N -o <file> -w '%{http_code}' <url>`，时间戳来自 `date '+%F %T %z'`。

| 资产 | 首次探测时间 | 结果时间 | HTTP | 备注 |
| --- | --- | --- | --- | --- |
| GitHub site tar | 19:48:24 +08 | 19:48:27 | 200 | 首探即 200，无 404 阶段 |
| GitHub site sha | 19:48:27 | 19:48:28 | 200 | 同上 |
| GitHub kore tar | 19:48:28 | 19:48:30 | 200 | 同上 |
| GitHub kore sha | 19:48:30 | 19:48:31 | 200 | 同上 |
| Gitee site tar | 19:50:04 | 19:50:06 | 200 | 2959443 B，sha256=781ffe8b… 与本地逐字一致 |
| Gitee site sha | 19:50:06 | 19:50:07 | 200 | 84 B |
| Gitee kore tar | 19:50:07 | 19:50:09 | 200 | 5154227 B，sha256=d0246573… 与本地逐字一致 |
| Gitee kore sha | 19:50:09 | 19:50:10 | 200 | 89 B |

所有 curl EXIT=0；GitHub 侧资产 digest 由 `gh release view` 直接回读亦与本地一致（见 5.1）。未观测到任务卡提到的 ~40–50s CDN 404→200 延迟——发布后首探即 200，不编造 404 阶段。

## 6. 索引收口（plugins 推三端后）

| 命令 | 退出码 / 关键输出 |
| --- | --- |
| `bash scripts/validate-index.sh` | 0 · `[INFO] 签名校验：开启（ed25519 全量验签）`；`[OK] schema/必填/id唯一/sha 格式（24 条）`；`[OK] 版本单调/同 id@version 唯一 sha（24 条）`；`[OK] 预设引用可解析（47 条）`；`[OK] market 与索引逐字节一致（24）`；`[OK] ed25519 签名验证通过`；`[OK] 索引校验全部通过` |
| `bash scripts/build-market.sh --check` | 0 · `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 24 条 download_url 全量回读（`curl -sSL -w '%{http_code}'`） | 24/24 HTTP=200，fail=0（含 `site@0.9.0`；其余 echo/file/ssl/integrity/cron/ssh-guard/monitor/logs/dns/runtime-*/db-*/redis/backup/firewall/waf/container/app-deploy/terminal/process/discover 全部 200） |

校验前后 `git status --short` 均为 `?? .tmp-validate-out.txt` / `?? dist/`（他人 dirty 未动）。

## 7. 收尾回读验收

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 本地 remote-tracking 同步 | `GIT_SSH_COMMAND=true git -C <repo> fetch origin` | 三仓 EXIT=0；origin/develop、origin/main 全部更新到发版 commit |
| ahead/behind | `git rev-list --left-right --count refs/heads/main...refs/remotes/origin/main` | 三仓均 `0 0`（ahead=0），local main == origin/main == 发版 commit |
| site develop | `git rev-list --left-right --count develop...origin/develop` | 0 0 |
| tag peeled | `git rev-parse v0.9.0^{}` / `v0.1.9^{}` | `3f6f1f1…` / `32be93b…`（正确的发版 commit） |
| 无多余 tag | `git tag -l v0.9.0` / `v0.1.9` / plugins `git tag -l` | 各仅预期 tag；plugins 无新 tag |
| 无多余分支 | `git ls-remote --heads https://github.com/kore-pl/<repo>.git` | site 仅 `main`+`develop`（均 3f6f1f1）；plugins 仅 `main`(63035a3)+既有 `develop`(5d2b957)；kore 仅 `main`(32be93b)+既有 `develop`(d9f12c2)——未推任何其它分支 |
| 他人 dirty 保留 | `git status --short` | site `MM apply.go`/`D rollback.go`/`D rollback_window_test.go`/`?? rollback.go`/`?? rollback_window_test.go`/`?? zeroparam_test.go`；plugins `?? .tmp-validate-out.txt`/`?? dist/`；kore `M scripts/usability-pending.txt` + 既有大量 untracked（.agents/.agents/、screenshots/、.gocache-*、data/、dist/）——与任务卡基线一致，未覆盖未提交 |

## 8. 结论

site P1 发版全部步骤达成：硬前置 PASS → site main 纯 FF → 两个 ED25519 签名 tag → 三仓三端 9/9 push → 4 个 Release（GitHub+Gitee 各 2）资产齐全且下载 200 → 索引门禁绿 + 24/24 URL 200 → 三端回读一致、ahead=0、无多余分支/tag、他人 dirty 原样。全程无 force push、无删改历史 tag、无临时资产残留仓库。

发版 commit：site `3f6f1f17a0331ce789d7e984465972eb2358a006`（main==develop==v0.9.0 peeled）；plugins `63035a345da7aabff4b4923c15407e814c679c21`（main）；kore `32be93b682140b2c846677cacae306ecfede827e`（main==v0.1.9 peeled）。本报告未 commit（理由见头部例外说明）；无补提交，故无 `[agent:release-r67]` 提交号。
