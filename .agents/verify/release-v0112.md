# 内核发版 v0.1.12 执行证据（release-v0112）

> 执行者：`release-v0112`（发版执行 worker）· 时间 2026-11-30 11:33–11:52 +08 · 任务 `task-453`（claim 时 revision 1 → 2）
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`（git 根）
> 发版对象：内核 `kore v0.1.12` —— 通用账本回滚 root-action（`ledger-rollback-query` / `ledger-rollback-execute`，实现 `b832978` + 独立验收 `44d1f98` PASS 十项全绿）。G-14 非破坏性协议扩展，patch 不递增主版本。
> 口径：命令 + 退出码 + commit/tag peeled + sha/size + 三端回读 + Release URL + download_url 实探，全部实跑未伪造；未 force、未 reset、未删改历史 tag、未推 main+tag 之外的任何 refs、未碰 8787 / `.kore-local-*` / 宿主 / 运行中 `bin/kored`；他人 dirty 基线原样；token 全程不明文（URL 脱敏）。
> 写产物说明：bump 5 文件已精确 commit（`90a0922`）并打 tag、推送三端；本报告按前批 `release-r79.md` 先例**保留为未跟踪文件，未 commit、未 push**——若此刻 commit 报告会使 HEAD 前进到 `90a0922` 之后，令已推送的 annotated tag `v0.1.12`（peeled=`90a0922`）不再等于 HEAD，破坏「tag peeled==HEAD」验收口径，并使三端再次 ahead。「精确 git add（源码 bump 文件 + 报告）」据此理解为：若需暂存只精确暂存，本批 bump 文件已精确提交，报告不入库。

## 0. 硬前置盘点（动手前回读，命令 + 退出码）

| 项 | 实测 |
| --- | --- |
| 分支 / HEAD | `main` / `44d1f98af5768d9738fed0afe6ac2a342feb6eb4` |
| `git log -3 --format='%h %s'` | `44d1f98` (verify) / `b832978` (impl) / `d9876b3` (origin/main) |
| `git rev-list --left-right --count origin/main...HEAD` | `0 2`（b832978 + 44d1f98） |
| 他人 dirty 基线 | `M scripts/usability-pending.txt` + 大量 `??`（`.agents/.agents/`、`.agents/verify/*.md`、`screenshots/adp-debug-desktop-01.png`、`data/`、`dist/kore-0.1.{1..10,11}.tar.gz` + `.sha256`）——原样不碰 |
| 签名 key | `ssh-keygen -lf /home/pt/.ssh/id_ed25519_github_docker_panel.pub` → `SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I`；`gpg.format=ssh`、`user.signingkey=…docker_panel.pub`、`tag.gpgsign=true` |
| 远端 | `origin=https://gitea.iouf.cn/kore-pl/kore.git`（权威源）；`github` / `gitee` 配置虽为 SSH，按 lead 提示与历史先例统一用**显式 HTTPS URL** 推送，规避只读 SSH ControlPath |
| 前置 tag 检查 | `git tag -l v0.1.12` 为空（无同号旧 tag，无改写风险） |
| `bin/kored` 基线 | sha `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`，size 13,496,482，mtime 2026-11-30 09:37:18 +0800 |

## 1. 版本 bump 5 处 + 精确 commit -s（EXIT 全部 0）

| 文件 | 行 | 改前 → 改后 |
| --- | --- | --- |
| `Makefile` | 29 | `VERSION   ?= 0.1.11` → `VERSION   ?= 0.1.12` |
| `cmd/kored/main.go` | 17 | `var version = "0.1.11"` → `"0.1.12"` |
| `docs/CORE.md` | 13 | 版本基线 `0.1.11` → `0.1.12`，并在同段补注 0.1.12 新增通用账本回滚 root-action（query 需 system:read、execute 需 system:admin + confirm、旧插件不受影响） |
| `README.md` | 146 | `当前版本（v0.1.11）` → `v0.1.12` |
| `CHANGELOG.md` | 新增 `## [0.1.12] - 2026-11-30` | Added：ledger-rollback-query/execute、非破坏性扩展、回滚需 system:admin+confirm、旧插件不受影响、实现 b832978 + 验收 44d1f98 |

- bump 后回读：`grep -rn "0.1.11"` 的残留仅在 `docs/CORE.md`（历史版本说明）与 `CHANGELOG.md`（旧条目），5 处目标均为 `0.1.12`。
- 提交前 `make docs-check` EXIT=0（5 pass / 1 warn / 0 fail）；`make secret-check` EXIT=0（0 FAIL，无明文凭据）。
- 提交命令（一步到位、`-- <精确路径>`、-s 签名）：

  ```
  git commit -s -m "[agent:kore-release] chore(release): 0.1.12 通用账本回滚 root-action 发版" -m <body> \
    -- Makefile cmd/kored/main.go docs/CORE.md README.md CHANGELOG.md
  ```
  EXIT=0 → `[main 90a0922]`，5 files changed, +24/-4，`Signed-off-by: pengtang1024@qq.com`。
- 提交后 `ahead origin/main = 0 3`；dirty 基线未变（bump 文件已 clean，无夹带他人内容）。

## 2. 隔离构建瘦包（G-29，不覆盖运行 bin/kored，EXIT 全部 0）

- 临时目录 `TMP=/home/pt/Work/GolandProjects/kore-pl/.tmp-release-v0112`（放工作区内，因 `/tmp` 不跨 bash 调用持久）。
- 隔离构建：

  ```
  GOCACHE=$TMP/gocache GOMODCACHE=$TMP/gomodcache GOWORK=off CGO_ENABLED=0 GOAMD64=v1 GOFLAGS="" \
    go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.12" -o $TMP/out/kored ./cmd/kored
  ```
  EXIT=0（首次在隔离缓存下载 yaml.v3 v3.0.1 / bbolt v1.5.0 / x/sys v0.45.0）。产物 13,521,058 B，ELF x86-64 statically linked stripped；内嵌版本串 `0.1.12`。
- **运行二进制保护**：`bin/kored` sha 构建前 = 构建后 = `21c0a5f5…`（未变）；隔离构建输出只落 `$TMP/out`，从未覆盖 `bin/kored`。
- 瘦包 `$TMP/pkg/kore-0.1.12.tar.gz`，内容仅 `kore-0.1.12/{kored, checksums.txt}`（无截图/大文件，G-01 薄壳）；`checksums.txt` = `f2d9785a8eddd6999f024315e95942d75cd619ab8f73a4727fe417469f341372  kored`，解包后 `sha256sum -c` → `kored: OK`。

| 产物 | size（实测） | sha256（实测） |
| --- | --- | --- |
| `dist/kore-0.1.12.tar.gz` | 5,162,157 B | `30800af9d942e7850dd6cd8829e8289ce775376635bb776c718ff915042dcfa1` |
| `dist/kore-0.1.12.tar.gz.sha256` | 90 B | sidecar 内容 `30800af9…  dist/kore-0.1.12.tar.gz`，`sha256sum -c` = OK |

- 版本串三处一致回读：Makefile `0.1.12` / `main.go` `0.1.12` / 包内 kored 内嵌 `0.1.12`。
- `dist/kore-0.1.12.tar.gz*` 保持 `??` untracked，未 `git add`、未 commit 二进制。

## 3. 签名 annotated tag v0.1.12（EXIT 全部 0）

| 命令 | 退出码 / 结果 |
| --- | --- |
| `git tag -s v0.1.12 -m "kore v0.1.12: 通用账本回滚 root-action（b832978 + 44d1f98 PASS）" 90a0922…` | 0 |
| `git verify-tag v0.1.12` | 0 · `Good "git" signature for pengtang1024@qq.com with ED25519 key SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I` |
| `git cat-file -t v0.1.12` | `tag` |

| tag | tag 对象 | peeled（回读） | 本地 HEAD |
| --- | --- | --- | --- |
| `v0.1.12` | `0eed288c6503585abd1b284b1cc8bd719f2c46ac` | `90a09224d092956911c643f1ebb464009f0ab1f7` | 同值 ✓ |

## 4. 门禁（EXIT 全部 0）

| 命令 | 退出码 / 关键输出 |
| --- | --- |
| `make version-check` | 0 · `内核 VERSION=0.1.12 覆盖 24 个插件，全部落在 requires_kore 区间内`（全部 `[OK]`，如 site `>=0.1.1 <0.2.0`、ssh-guard `>=0.1.6 <0.2.0`）；证明 0.1.12 仍在 24 仓上界内，旧插件不受影响 |
| `GOCACHE=$TMP/gocache GOMODCACHE=$TMP/gomodcache make check` | 0 · 末行 `[OK] 门禁全部通过`（21 段全绿）。日志中出现 `[FAIL]` 字样的行属 G-33 usability-check **WARN 级存量段**（脚本退出 0、不阻断），非真实阻断 FAIL |

> `make check` 用隔离缓存运行，未污染 `~/.cache/go-build`；日志留在 `$TMP/make-check.log`（缓存清理时随临时目录删除，关键结论已抄入本报告）。

## 5. 推送（HTTPS + 凭证，dry-run 先行，权威源先推，EXIT 全部 0）

- 前置 `git ls-remote` 三端 main 均为旧值 `d9876b38…`，确认需 FF 推送。
- 逐远端 `git fetch <https-url> main:refs/remotes/{origin,github,gitee}/main` EXIT=0；三端 remote/main = `d9876b38…`，HEAD = `90a0922…`；`merge-base --is-ancestor <remote>/main HEAD` 全部 YES（纯 FF）；`rev-list --left-right --count` 三端均 `0 3`；`for-each-ref refs/remotes` 仅 main/develop/HEAD，无 dependabot/分叉分支。
- **dry-run**（三端 × `refs/heads/main` + `refs/tags/v0.1.12`）：全部 EXIT=0，各显示 `d9876b3..90a0922 main -> main` + `* [new tag] v0.1.12 -> v0.1.12`。
- **真实推送一批**（origin=Gitea 权威源先 → github → gitee，每端一次推 main+tag）：3 次 `git push <https-url> refs/heads/main:refs/heads/main refs/tags/v0.1.12:refs/tags/v0.1.12` 全部 EXIT=0，各 `d9876b3..90a0922 main -> main` + `[new tag] v0.1.12`。Gitee 出现良性非阻断提示（Powered by / trace flag）已过滤，推送成功。
- **ls-remote 回读**（三端完全一致，均等于本地）：

| ref | origin | github | gitee |
| --- | --- | --- | --- |
| `refs/heads/main` | `90a09224d092956911c643f1ebb464009f0ab1f7` | 同 | 同 |
| `refs/tags/v0.1.12` | `0eed288c6503585abd1b284b1cc8bd719f2c46ac` | 同 | 同 |
| `refs/tags/v0.1.12^{}` (peeled) | `90a09224d092956911c643f1ebb464009f0ab1f7` | 同 | 同 |

## 6. Release 创建（EXIT 全部 0）

| 平台 | 结果 |
| --- | --- |
| GitHub `gh release create v0.1.12 --repo kore-pl/kore --title ... --notes ... dist/kore-0.1.12.tar.gz dist/kore-0.1.12.tar.gz.sha256` | EXIT=0 · **https://github.com/kore-pl/kore/releases/tag/v0.1.12** |
| Gitee API `POST /repos/pengtang1024/kore/releases`（token 走 URL、脱敏） | HTTP=201 · release id `1386251` · target_commitish=`90a09224…` |
| Gitee `attach_files` tar.gz | HTTP=201 · attach id `3903137` · size `5162157` |
| Gitee `attach_files` .sha256 | HTTP=201 · attach id `3903138` · size `90` |

- 创建前核对：GitHub `gh release view v0.1.12` = `release not found`（最新 v0.1.11）；Gitee 按 tag 探针返回 HTTP 200 body=`null`（无同号 release）；无覆盖。
- Gitee 首次 create 用 body 内 token + 带 `target_commitish` 之外多余字段返回 400（Bad Request），改为 token 走 URL + 精简 body 后 201 成功，如实记录；未重试第三次。
- GitHub API 读回 assets：`kore-0.1.12.tar.gz` 5,162,157 B、`kore-0.1.12.tar.gz.sha256` 90 B，download_url 正确。

**download_url 首探（真实 GET follow redirect，EXIT 全部 0）**：

| 源 | download_url | HTTP | 下载字节 sha |
| --- | --- | --- | --- |
| GitHub | `https://github.com/kore-pl/kore/releases/download/v0.1.12/kore-0.1.12.tar.gz` | 200 | `30800af9…` = 本地 ✓ |
| Gitee | `https://gitee.com/pengtang1024/kore/releases/download/v0.1.12/kore-0.1.12.tar.gz` | 200 | `30800af9…` = 本地 ✓ |

两端均首探即 200（无 404→200 CDN 延迟），下载包解包内容仅 `kored` + `checksums.txt`，与发布页/本地一致。

## 7. 收口回读

| 检查 | 结果 |
| --- | --- |
| 三端 ahead/behind（`rev-list --left-right --count <remote>/main...HEAD`） | **origin 0 0 / github 0 0 / gitee 0 0** |
| `bin/kored` sha | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（与开工前逐字一致，未覆盖运行二进制，G-29 ✓） |
| 他人 dirty 基线 | `M scripts/usability-pending.txt` + 原有各 `??` 证据/dist 原样；仅新增预期的 `?? dist/kore-0.1.12.tar.gz` + `.sha256`（未入库） |
| tag / 分支卫生 | 仅一个 `v0.1.12`（ peeled==HEAD==`90a0922`）；`git worktree list` 仅主工作树 1 行；无 `wt-*` / `tmp-*` 分支；无 force、无删改历史 tag |
| 运行态 / 宿主 | 未碰 8787、`.kore-local.yaml` / `.kore-local-*` / `.kore-local-run/`、宿主；只读探 `system/info` 未改任何配置 |
| 隔离缓存 | `$TMP/gocache` / `gomodcache` / `out` / `pkg` / `verify` / `dl-*` 用后删除；`dist` 瘦包保留 |

## 8. 结论

v0.1.12 发版执行完毕：5 处版本 bump 精确提交 `90a0922`，sign-off 齐全；隔离构建瘦包仅含 `kored` + `checksums.txt`（sha `30800af9…`，运行 `bin/kored` 未覆盖）；annotated tag `v0.1.12` 为指定 ED25519 key 签名且 peeled 回读正确；`make version-check` / `make check` 退出 0；三端（Gitea 权威源先）main+tag 一批推送、dry-run 与 ls-remote 回读一致；GitHub + Gitee Release 均创建并挂载瘦包与 sha，两端 download_url 首探 200 且下载 sha 与本地一致；三端 0/0、dirty 基线原样、无多余 refs、未碰运行态与宿主。**全部硬纪律满足，无失败项。**
