# Release 补齐报告（round 23）

- 执行时间：2026-12-08 21:08 ~ 21:36（+08:00），最终回读快照 2026-12-08T21:36:11+08:00
- 执行者：release-backfill（kore-pl 工作区）
- 权威源：Gitea https://gitea.iouf.cn（org kore-pl）；镜像：GitHub github.com/kore-pl
- 范围：29 个 git 仓（kore、kore-plugins、27 个 kore-plugin-*），每仓 `git tag --list 'v*'` 且排除 `pkg/` 子模块 tag
- 凭据：Gitea 使用环境文件中的 GITEA_TOKEN（未打印）；GitHub 使用已登录的 gh（pengtang1024）。本报告不含任何凭据。
- 本次为补齐历史缺口，未发新版本、未改任何 tag/分支/代码。

## 汇总

| 指标 | 数值 |
|---|---|
| 仓库数 | 29 |
| v* tag 总数（排除 pkg/） | 306 |
| Gitea release：before → after | 173 → 302（新建 **127**） |
| GitHub release：before → after | 303 → 308（新建 **4**，不含 kore 的 4 个 pkg/pluginapi release） |
| 新建 release 合计 | **131** |
| 失败项 | **0** |
| 跳过项（tag 不在该端远端） | 6（Gitea 4、GitHub 2） |
| 资产上传 | 0（理由见下） |

回读校验：每个仓在创建后重新 GET 两端 release 列表并逐 tag 比对；除下表列出的跳过项外，所有 tag 均能在对应端找到 release 且 tag_name 一致。

## 仓库清单

Gitea/GitHub 列均为 release 数（before → after）。tag 数为本地 v* tag（排除 pkg/）。

| 仓库 | tag 数 | Gitea | GitHub |
|---|---|---|---|
| kore | 15 | 1 → 15 | 19 → 19 |
| kore-plugins | 2 | 1 → 2 | 2 → 2 |
| kore-plugin-app-deploy | 13 | 9 → 13 | 13 → 13 |
| kore-plugin-backup | 13 | 3 → 13 | 13 → 13 |
| kore-plugin-container | 15 | 10 → 15 | 15 → 15 |
| kore-plugin-cron | 10 | 8 → 10 | 10 → 10 |
| kore-plugin-db-mysql | 11 | 7 → 11 | 11 → 11 |
| kore-plugin-db-postgres | 16 | 9 → 16 | 16 → 16 |
| kore-plugin-discover | 5 | 4 → 5 | 5 → 5 |
| kore-plugin-dns | 13 | 10 → 13 | 12 → 13 |
| kore-plugin-echo | 8 | 1 → 8 | 7 → 8 |
| kore-plugin-file | 11 | 8 → 11 | 11 → 11 |
| kore-plugin-firewall | 11 | 6 → 10 | 11 → 11 |
| kore-plugin-integrity | 12 | 10 → 12 | 12 → 12 |
| kore-plugin-logs | 13 | 9 → 13 | 13 → 13 |
| kore-plugin-monitor | 10 | 5 → 10 | 10 → 10 |
| kore-plugin-network | 3 | 1 → 3 | 3 → 3 |
| kore-plugin-process | 7 | 5 → 7 | 7 → 7 |
| kore-plugin-redis | 9 | 5 → 9 | 9 → 9 |
| kore-plugin-runtime-node | 13 | 8 → 13 | 13 → 13 |
| kore-plugin-runtime-php | 9 | 5 → 9 | 9 → 9 |
| kore-plugin-runtime-python | 14 | 9 → 14 | 14 → 14 |
| kore-plugin-service | 3 | 1 → 2 | 3 → 3 |
| kore-plugin-site | 18 | 10 → 18 | 15 → 16 |
| kore-plugin-ssh-guard | 15 | 8 → 14 | 15 → 15 |
| kore-plugin-ssl | 13 | 8 → 13 | 12 → 13 |
| kore-plugin-sysconfig | 2 | 1 → 1 | 2 → 2 |
| kore-plugin-terminal | 6 | 4 → 6 | 6 → 6 |
| kore-plugin-waf | 16 | 9 → 16 | 16 → 16 |

说明：kore 的 GitHub release 数（19）大于本地 v* tag 数（15），多出的 4 个是 `pkg/pluginapi/v0.1.4`、`v0.1.5`、`v0.2.0`、`v0.3.0` 子模块 release，按任务口径不计入差集。kore-plugins 的 GitHub release 在首次盘点时被一次瞬时读取错误少算为 1，实际一直是 2（v0.1.0、v0.1.1 已存在，创建前复核确认，未重复创建）。

## 跳过项（6 个，均因 tag 不在该端远端）

创建前先查询该端远端 tag；不存在则不建 release，避免 GitHub/Gitea 在默认分支 HEAD 上自动创建 tag（那会改写 tag 状态）。已用 `git ls-remote --tags` 复核。

| 仓库 | tag | 端 | 原因 |
|---|---|---|---|
| kore-plugin-firewall | v0.5.0 | Gitea | 远端无此 tag（ls-remote 为空） |
| kore-plugin-service | v0.2.0 | Gitea | 远端无此 tag（ls-remote 为空） |
| kore-plugin-ssh-guard | v0.7.0 | Gitea | 远端无此 tag（ls-remote 为空） |
| kore-plugin-sysconfig | v0.3.0 | Gitea | 远端无此 tag（ls-remote 为空） |
| kore-plugin-site | v0.7.0 | GitHub | 远端无此 tag（ls-remote 为空） |
| kore-plugin-site | v0.8.0 | GitHub | 远端无此 tag（ls-remote 为空） |

上述 tag 在另一端/本地存在，需要在对应远端先有 tag 才能补 release；本次不改 tag，故留待后续授权处理。

## 失败项

无。所有 Gitea POST 返回 201，所有 GitHub `gh release create` 退出码 0；未出现 403/429/409/422，未触发退避重试。

## 资产上传

未上传任何资产。理由：同仓历史 release 并非普遍带资产，且趋势是"越新越不带"——以 kore-plugin-site 为例，Gitea 上 v0.11.1、v0.9.0、v0.8.x、v0.7.0、v0.5.0 均为空，只有 v0.6.0 及更早（≤2026-11-24）带 `<id>-<ver>.tar.gz` 与 `.sha256`；db-postgres 亦然（v0.4.0 以后全空）。GitHub 端 site 的 v0.11.1 虽带资产，但 v0.5.0 为空，同样不一致。按任务口径"仅当同仓已有 release 普遍带资产"才上传，判定不满足，故 dist 目录中的文件一律未动（未重新打包、未改插件版本）。

## Gitee 只读盘点（仅数字，未做任何写操作）

匿名只读 API `gitee.com/api/v5/repos/pengtang1024/<repo>`，tag 数与 release 数如下（Gitee 远端为 pengtang1024，org 名与 Gitea/GitHub 不同）：

| 仓库 | Gitee tag | Gitee release |
|---|---|---|
| kore | 28 | 12 |
| kore-plugins | 2 | 0 |
| kore-plugin-app-deploy | 13 | 7 |
| kore-plugin-backup | 13 | 9 |
| kore-plugin-container | 14 | 6 |
| kore-plugin-cron | 10 | 6 |
| kore-plugin-db-mysql | 11 | 5 |
| kore-plugin-db-postgres | 16 | 8 |
| kore-plugin-discover | 5 | 4 |
| kore-plugin-dns | 13 | 7 |
| kore-plugin-echo | 8 | 6 |
| kore-plugin-file | 11 | 9 |
| kore-plugin-firewall | 10 | 6 |
| kore-plugin-integrity | 12 | 6 |
| kore-plugin-logs | 13 | 7 |
| kore-plugin-monitor | 10 | 7 |
| kore-plugin-network | HTTP 404 | HTTP 404 |
| kore-plugin-process | 7 | 5 |
| kore-plugin-redis | 9 | 5 |
| kore-plugin-runtime-node | 13 | 7 |
| kore-plugin-runtime-php | 9 | 7 |
| kore-plugin-runtime-python | 14 | 7 |
| kore-plugin-service | HTTP 404 | HTTP 404 |
| kore-plugin-site | 18 | 16 |
| kore-plugin-ssh-guard | 14 | 9 |
| kore-plugin-ssl | 13 | 7 |
| kore-plugin-sysconfig | HTTP 404 | HTTP 404 |
| kore-plugin-terminal | 6 | 4 |
| kore-plugin-waf | 16 | 8 |

3 个仓在 Gitee 返回 404（未镜像或非公开）。kore 的 Gitee tag 数 28 含 pkg/ 子模块 tag。Gitee 未做任何写操作（保留策略与 prune 属破坏性动作，需另行授权）。

## 操作说明

- 幂等：每仓先取两端现有 release 集合，只对差集创建；无 409/422 冲突。
- 未删除、未覆盖任何既有 release；未传 `target_commitish`；未修改 tag 或分支。
- notes 生成：优先 annotated tag 正文（去 PGP/SSH 签名块与尾部空行），为空则用 `git log -1 --format='%s'`，末尾追加一行"仓库 <repo> 版本 <tag>"；未编造内容。
- 本轮最初为 kore-plugins v0.1.0、v0.1.1 创建的 2 个 Gitea release，其 notes 初次残留 SSH 签名块，已 PATCH 清理（只改本轮自己新建的 release，HTTP 200）；未触碰任何历史 release。
- 未 push 代码、未改 tag、未 force push、未打印任何凭据。
- API 逐仓串行执行。
