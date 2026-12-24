# D2/D4 全链落地统一发版执行证据（release-d2-r80）

> 执行者：`release-d2`（发版执行 worker）· 时间 2026-11-30 14:03–14:13 +08 · 任务 `task-458`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`（三仓同树：kore / kore-plugin-ssh-guard / kore-plugins）
> 发版对象：`kore v0.1.13` + `kore-plugin-ssh-guard v0.5.3` + `kore-plugins` 索引重签，三仓三端推送 + 双 Release + 下载 URL 收口。
> 口径：命令 + 退出码 + tag peeled + sha/size + 三端回读 + Release URL + download_url 实探，全部实跑未伪造。未 force / delete / mirror、未推历史 tag 或其他分支、未改写历史 tag、token 不明文（URL 脱敏）、失败如实记；未碰 8787 / `.kore-local-*` / 宿主 / 运行 `bin/kored`；他人 dirty 基线原样。
> **写产物说明**：按 `release-v0112.md` / `release-r79.md` 先例，本报告保留为 **untracked，未 commit、未 push**。若此刻 commit 报告会使 HEAD 前进到已推 tag `v0.1.13`（peeled=`dcc6131`）之后，破坏「tag peeled==HEAD」并使三端再次 ahead。所有源码/版本 bump 已在发版前由 D2/D4 各卡精确提交，本批**未改动任何 tracked 文件**。

## 0. 硬前置盘点（动手前回读，命令 + 退出码）

| 仓 | 分支 / HEAD | 起推前远端 main | ahead/behind | 他人 dirty 基线（原样不碰） |
| --- | --- | --- | --- | --- |
| `kore` | main `dcc61319ee63604da1ed823d9a41f7947cf134f8` | `90a09224d092956911c643f1ebb464009f0ab1f7` | 0 5 | `M scripts/usability-pending.txt` + 大量 `??`（`.agents/.agents/`、`dist/kore-0.1.{1..13}`、screenshots、data/ 等，共 40 条） |
| `kore-plugin-ssh-guard` | develop `e809284fda525fc68fb94de461d90f3298b09802`；本地 main=`c0badc13…`（落后 2） | `c0badc13c59e78aa432b6f6e903f4ed0781c1257` | 0 2 | `?? zeroparam_test.go` |
| `kore-plugins` | main `b4741b38eb596ce727f36d03415e997d12b35969` | `5be1cc804716e36b7b2ed177c21113275e371685` | 0 2 | `?? .tmp-validate-out.txt` + `?? dist/` |

- kore `git log -5`：dcc6131(D4验收6/6) / 8bf81bf(D4真机invoke200) / 68deb52(D2验收8/8) / b41039d(D2真机去workaround) / 9aa3415(D2 web 改造)；`Makefile:29 = VERSION ?= 0.1.13`、`cmd/kored/main.go:17 = version = "0.1.13"`。
- 签名 key：`ssh-keygen -lf /home/pt/.ssh/id_ed25519_github_docker_panel.pub` → `256 SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I`；`gpg.format=ssh`、`user.signingkey=…docker_panel.pub`、`tag.gpgsign=true`（两仓一致）。
- 前置 tag 检查：`git tag -l v0.1.13` / `v0.5.3` 均为空（origin / github / gitee 三端亦无同号 tag），无同号旧 tag、无改写风险。
- dist 逐字核对（sha/size 与 lead 基线一致）：

| 产物 | size（实测） | sha256（实测） |
| --- | --- | --- |
| `kore/dist/kore-0.1.13.tar.gz` | 5,162,530 B | `929b2bd19286df6aecb0a7961ab8b0501dccad77c44c7823fd88b4ace57f1eac` |
| `kore/dist/kore-0.1.13.tar.gz.sha256` | 90 B | sidecar 内容 `929b2bd1…  dist/kore-0.1.13.tar.gz`，`sha256sum -c` = OK |
| `kore-plugin-ssh-guard/dist/ssh-guard-0.5.3.tar.gz` | 2,888,341 B | `068bd62741ffd7fd5fa43456de5d5d35b8cc1df021313389d3a3b1fd262ef6f4` |
| `kore-plugin-ssh-guard/dist/ssh-guard-0.5.3.tar.gz.sha256` | 89 B | sidecar 内容 `068bd627…  ssh-guard-0.5.3.tar.gz`，`sha256sum -c` = OK |

- 包内一致性：kore 包仅 `kore-0.1.13/{kored,checksums.txt}`，`checksums.txt = 751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8  kored`，解包 `sha256sum -c` → `kored: OK`，内嵌版本串 `0.1.13`；**二进制在 9aa3415 隔离构建，之后 4 笔仅文档 commit 未改 .go/web 源码，二进制与源码逻辑一致**（未因「非 HEAD 现编」误判）。ssh-guard 包内 `info.json.version=0.5.3`。临时解包目录 `.tmp-r80-pkgcheck` 已删除。
- `bin/kored` 基线 sha `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`，全程未覆盖（G-29）。
- `make version-check`（kore）EXIT=0：`version-check: 内核 VERSION=0.1.13 覆盖 24 个插件，全部落在 requires_kore 区间内`。

## 1. 通道与凭证

- **全程显式 HTTPS URL**：origin=`https://gitea.iouf.cn/kore-pl/<repo>.git`（权威源先推）、github=`https://github.com/kore-pl/<repo>.git`（`gh auth git-credential`）、gitee=`https://gitee.com/pengtang1024/<repo>.git`（credential secrets+store）。不使用 SSH（ControlPath 在 `~/.cache/ssh-mux` 沙箱只读会报 `unix_listener: cannot bind`）。
- `gh auth status` EXIT=0（github pengtang1024）；`git credential fill` 三端 EXIT=0；Gitee token 从 credential helper 读取、只在 curl URL 中使用，输出全程 `<TOKEN>` 脱敏、未进日志/报告；凭证锁 `无法在 1000 ms 获得凭证存储锁: 只读文件系统` 为非致命告警（本批推送均 EXIT=0、远端已更新）。

## 2. FF 预检（fetch + ancestor + dry-run，全 EXIT=0）

- 三仓 × 三端 `git fetch <https-url> main:refs/remotes/{origin,github,gitee}/main` 全 EXIT=0。
- `merge-base --is-ancestor <remote>/main HEAD`：kore 3× 成立（`0 5`）、ssh-guard 3× 成立（`0 2`）、plugins 3× 成立（`0 2`）；`ssh-guard merge-base --is-ancestor main develop` EXIT=0。`for-each-ref refs/remotes` 仅 main/develop/HEAD，无 dependabot 分叉/多余分支。
- ssh-guard 本地 main 落后 develop 两笔 → 按 `release-r79` 先例用**带旧值 CAS**对齐（非 force / reset / checkout）：`git update-ref refs/heads/main e809284fda525fc68fb94de461d90f3298b09802 c0badc13c59e78aa432b6f6e903f4ed0781c1257` EXIT=0；回读 main=e809284。
- dry-run 三端 × 三仓（main + tag）全 EXIT=0：kore `90a0922..dcc6131 main -> main` + `[new tag] v0.1.13`；guard `c0badc1..e809284 main -> main` + `[new tag] v0.5.3`；plugins `5be1cc8..b4741b3 main -> main`。

## 3. 签 tag（全 EXIT=0）

| 命令 | 结果 |
| --- | --- |
| `git -C kore tag -s v0.1.13 -m "kore v0.1.13: D2 回滚走内核账本 root-action + D4 修复（D2 8/8 + D4 6/6 PASS）" dcc61319ee…` | 0 |
| `git -C kore-plugin-ssh-guard tag -s v0.5.3 -m "ssh-guard v0.5.3: D2 内核账本回滚 + D4 target_prefix 规范化修复（invoke 200 PASS）" e809284fd…` | 0 |

两枚 `git verify-tag` 均 EXIT=0，输出：

```
Good "git" signature for pengtang1024@qq.com with ED25519 key SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I
```

`git cat-file -t` = `tag`。

| tag | tag 对象 | peeled（回读） | 本地 HEAD |
| --- | --- | --- | --- |
| kore `v0.1.13` | `63c840e4095817b5422e881218d5dd5868055896` | `dcc61319ee63604da1ed823d9a41f7947cf134f8` | 同值 ✓ |
| ssh-guard `v0.5.3` | `b5d8e93a0ec303796c626c492f37171b07f41d49` | `e809284fda525fc68fb94de461d90f3298b09802` | 同值 ✓ |

## 4. 三端推送 + ls-remote 回读（origin → github → gitee，一批推完）

- kore：`git push <url> refs/heads/main:refs/heads/main refs/tags/v0.1.13:refs/tags/v0.1.13` 三端全 EXIT=0（`90a0922..dcc6131 main -> main` + `[new tag] v0.1.13`）。
- ssh-guard：同式推 main + v0.5.3 三端全 EXIT=0（`c0badc1..e809284 main -> main` + `[new tag] v0.5.3`）。
- plugins：`git push <url> refs/heads/main:refs/heads/main` 三端全 EXIT=0（`5be1cc8..b4741b3 main -> main`）。
- **ls-remote 回读（三端完全一致、均等于本地，全 EXIT=0）**：

| ref | origin | github | gitee |
| --- | --- | --- | --- |
| kore `refs/heads/main` | `dcc61319…` | 同 | 同 |
| kore `refs/tags/v0.1.13` / `^{}` | `63c840e4…` / `dcc61319…` | 同 | 同 |
| guard `refs/heads/main` | `e809284f…` | 同 | 同 |
| guard `refs/tags/v0.5.3` / `^{}` | `b5d8e93a…` / `e809284f…` | 同 | 同 |
| plugins `refs/heads/main` | `b4741b38…` | 同 | 同 |

## 5. 双 Release（GitHub + Gitee）

| 平台 / 仓 / tag | 结果 |
| --- | --- |
| GitHub `gh release create v0.1.13 --repo kore-pl/kore … dist + .sha256` | EXIT=0 · https://github.com/kore-pl/kore/releases/tag/v0.1.13 |
| GitHub `gh release create v0.5.3 --repo kore-pl/kore-plugin-ssh-guard … dist + .sha256` | EXIT=0 · https://github.com/kore-pl/kore-plugin-ssh-guard/releases/tag/v0.5.3 |
| Gitee `POST /repos/pengtang1024/kore/releases`（token 走 URL 脱敏） | kore release id `1386771`，target_commitish=`dcc61319…` |
| Gitee `POST /repos/pengtang1024/kore-plugin-ssh-guard/releases` | guard release id `1386778`，target_commitish=`e809284f…` |
| Gitee `attach_files` 四个 asset | 全 HTTP=201：kore tar.gz id `3904969` size 5,162,530 / .sha256 id `3904971` size 90；guard tar.gz id `3904973` size 2,888,341 / .sha256 id `3904974` size 89 |

- 创建前核对：GitHub `gh release view` 两仓均 `release not found`；Gitee 按 tag 探针 body=`null`，无同号 release，无覆盖。
- 如实记录的小插曲：Gitee create 首版 body 漏 `tag_name` → HTTP=400 `{"messages":["tag_name is missing"]}`（两仓，未创建任何对象）；补 `tag_name` 后 kore release 由诊断探针请求创建（id 1386771，初为精简说明），随后 `PATCH`（同样须带 `tag_name`，首版不带 400、带上 200）补全正式中文说明；guard 一次 create 201 带完整说明。未删、未覆盖、未重试第三次无意义请求。
- **Release view 回读**：GitHub `gh release view --json tagName,name,url,assets` 两仓均 tag/name/url 正确，asset digest 逐字匹配：
  - kore tar.gz `sha256:929b2bd19286df6aecb0a7961ab8b0501dccad77c44c7823fd88b4ace57f1eac`（5,162,530 B）
  - guard tar.gz `sha256:068bd62741ffd7fd5fa43456de5d5d35b8cc1df021313389d3a3b1fd262ef6f4`（2,888,341 B）
  - 两个 `.sha256` sidecar asset 分别 90 / 89 B。
  - Gitee `GET /releases/<id>` 回读 tag/target 正确、四个 dist asset 的 `browser_download_url` 正确（API 的 `size` 字段为 null，实测下载字节在下节核对）。

## 6. 索引收口与下载 URL 全探

| 命令 | 退出码 / 关键输出 |
| --- | --- |
| `bash kore-plugins/scripts/validate-index.sh` | 0 · `[INFO] 签名校验：开启（ed25519 全量验签）` · `[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（24 条）` · `[OK] 版本单调递增 / 同 id@version 唯一 sha 校验（基线 24 条）` · `[OK] 预设引用可解析（47 条）` · `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` · `[OK] ed25519 签名验证通过（内置公钥）` · `[OK] 索引校验全部通过` |
| `bash kore-plugins/scripts/build-market.sh --check` | 0 · `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |

- `index/plugins.json` ssh-guard entry：`version=0.5.3`、`sha256=068bd627…`、`size_bytes=2888339`、`requires_kore=">=0.1.12 <0.2.0"`、`download_url=https://github.com/kore-pl/kore-plugin-ssh-guard/releases/download/v0.5.3/ssh-guard-0.5.3.tar.gz`；`versions.lock.json` 同版同 sha（size 自指估算偏差属 `validate-index.sh:22-30` 明文口径，sha 为权威，未「修正」）。
- **索引 24 条 download_url 全量实探（curl -L follow redirect + 下载 sha256sum）**：**24/24 HTTP=200，24/24 sha 与索引逐字一致，non-200=0，MISMATCH=0**。逐条：echo@0.1.7 / site@0.9.0 / file@0.3.7 / ssl@0.8.1 / integrity@0.6.1 / cron@0.9.1 / ssh-guard@0.5.3 / monitor@0.6.0 / logs@0.5.5 / dns@0.5.3 / runtime-php@0.4.0 / runtime-node@0.4.1 / runtime-python@0.5.0 / db-mysql@0.5.3 / db-postgres@0.6.0 / redis@0.6.1 / backup@0.6.0 / firewall@0.3.2 / waf@0.6.0 / container@0.6.1 / app-deploy@0.4.2 / terminal@0.2.2 / process@0.3.1 / discover@0.3.2 —— 全 200，含新 0.5.3，历史版本无回退。
- **新包四源首探（follow redirect）**：kore GitHub / kore Gitee / guard GitHub / guard Gitee 全 HTTP=200，下载 sha 分别 `929b2bd1…` / `929b2bd1…` / `068bd627…` / `068bd627…`，与 dist 逐字节一致；**无 404→200 CDN 延迟**，无需重试计时。
- `make version-check`（kore）EXIT=0，24 仓全在 `requires_kore` 区间内（见 §0）。清理：`.tmp-r80-dl/`、`.tmp-r80-newdl/`、`.tmp-r80-pkgcheck/`、`.tmp-r80-urlcheck.sh`、`.tmp-r80-notes-*.md` 全部已删除。

## 7. 收口回读

| 检查 | 结果 |
| --- | --- |
| 三端 ahead/behind（`rev-list --left-right --count <remote>/main...HEAD`，最终 fetch 后） | **kore 0/0 ×3 · ssh-guard 0/0 ×3 · plugins 0/0 ×3**；三端 main 均等于本地 HEAD |
| `bin/kored` sha | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（与开工前逐字一致，G-29 ✓） |
| 他人 dirty 基线 | kore 40 条（`M scripts/usability-pending.txt` + 各 `??` 含 `dist/kore-0.1.13.tar.gz*`）、guard 1 条（`?? zeroparam_test.go`）、plugins 2 条（`?? .tmp-validate-out.txt` + `?? dist/`）——与开工前逐字一致，原样未碰 |
| tag / 分支卫生 | 新增且仅新增两枚 tag（kore `v0.1.13`、guard `v0.5.3`），peeled==HEAD；无历史 tag 改写；`git worktree list` 仅主工作树 1 行；`git branch --list 'wt-*' 'tmp-*'` 为空 |
| 运行态 / 宿主 | 未碰 8787、`.kore-local.yaml` / `.kore-local-*` / `.kore-local-run/` / 宿主；本轮未改主实例运行态配置 |
| 写产物 | 本报告为唯一新增文件，保留 untracked、未 commit、未 push；HEAD 未越过已推 tag peeled，三端维持 0/0 |

## 8. 结论

D2/D4 全链统一发版执行完毕：两枚指定 ED25519 key 签名的 annotated tag（`v0.1.13` peeled=`dcc6131`、`v0.5.3` peeled=`e809284`，verify-tag Good signature）verify 通过；三仓三端（origin 权威源先）main+tag 一批 HTTPS 推送、dry-run 与 ls-remote 回读一致；GitHub + Gitee 双 Release 均创建并挂载 dist+.sha256、asset digest 与 dist sha 逐字一致；索引 ed25519 全量验签 + market 逐字节一致全绿，24 条 download_url 全 200 且 sha 全一致（含新 0.5.3，历史无回退），新包 GitHub/Gitee 四源首探 200；三端 ahead/behind 全 0/0、运行 `bin/kored` 未覆盖、worktree 仅主树、无多余 refs、他人 dirty 原样。**全部硬纪律满足，无失败项。** 8787 本地部署由 lead 另卡跟进。

> powered by DeepSeek Harness
