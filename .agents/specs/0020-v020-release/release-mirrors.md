# kore v0.2.0 · Gitea / Gitee Release 补建报告（release-mirrors）

> 状态: 已完成 · 里程碑: M5 · 依据用户 2026-12-24 全 token 授权
> 执行者：`release-mirrors` · 执行时间：2026-12-24 12:58–13:44 CST
> 写域：仅 Gitea / Gitee 远端 Release 与资产上传 + 本报告；未改任何本地源码、git 历史、tag、索引，未碰运行态，未 commit（由 lead 统一提交）。
> 依据：`PUSH_RULES.md`、`push-p1.md`、`push-p2.md`、`push-core.md`、`0018-frontend-solidjs/push-report.md`。

## 1. 结论与复核数字

- 范围 **28 个 tag × 2 端 = 56 个 Release 目标**：`kore v0.2.0` + 27 个已交付插件仓新版本 tag（`panel-desktop` / `panel-web` 2 个面板仓由另一张卡单独处理）。
- **56/56 Release 存在且挂齐 2 件资产**（`dist/<id>-<ver>.tar.gz` + `.sha256`），合计 **112 件资产上传并复核**。
- 公开无鉴权 GET 复核：**52/56** 返回 Release HTTP 200、两资产下载 HTTP 200、tarball 下载实算 sha256 == 宿主 dist == `.sha256` 索引；**4 个 Gitee Release**（`network` / `service` / `sysconfig` / `waf`）在验证尾声撞 Gitee WAF `403 Forbidden (Rate Limit Exceeded)`，改用带 token 的官方 API 复核：Release GET 200、`attach_files` 2 件、`attach_files/{id}/download` 200 且 sha256 与 `.sha256` 逐字一致 → 实际交付 **56/56 全绿，无失败项**。
- 幂等口径：先 GET releases 列表（Gitea `limit=100` / Gitee `per_page=100` 分页）查同名 tag，已存在则只补缺资产；本轮 56 个目标全部为首次创建（除 `kore` Gitea 端在 API 形状验证时先建后 PATCH 修正正文），未重复创建 release 或资产。
- 全程 token 仅由 `~/.local/bin/git-credential-secrets get` 在 shell / Python 进程内存中读取，经 curl `--config -` 或 `--data-binary @-` 传入，**未打印、未写入文件或日志、未出现在 URL 或 argv**；curl 输出统一脱敏。

## 2. API 形状与调整记录（可复用）

| 项 | Gitea | Gitee |
| --- | --- | --- |
| Release 列表 | `GET /api/v1/repos/kore-pl/<repo>/releases?limit=100&page=N` | `GET /api/v5/repos/pengtang1024/<repo>/releases?per_page=100&page=N` |
| 创建 Release | `POST /api/v1/repos/kore-pl/<repo>/releases`，`Authorization: token <TOKEN>` + JSON `{"tag_name","name","body"}` | `POST /api/v5/repos/pengtang1024/<repo>/releases`，form `access_token` + `tag_name` + `name` + `body` + **`target_commitish`**（必填，取本地 `git rev-parse <tag>^{}`） |
| 上传资产 | `POST .../releases/<id>/assets?name=<file>`，`Content-Type: application/octet-stream` + raw body | **`POST .../releases/<id>/attach_files`**（不是 `/assets`），multipart `access_token` + `file` |
| 公开复核 | `GET .../releases/tags/<tag>` → 200；`browser_download_url` 下载 200 | 同左；受限时用 `GET .../releases/<id>/attach_files` + `/attach_files/<id>/download`（带 token） |

首轮 API 形状探测的失败原文（均已按真实 API 修正，非最终失败项）：

1. Gitea `POST` 同时用 `--config -`（传 token）与 `--data-binary @-`（传 JSON）时 stdin 冲突，报 `HTTP=401 {"message":"token is required"}`；改用 `--config -` 内 `data = "<escaped JSON>"` 一次通过 `HTTP=201`。另 curl config 单引号会被当字面量，报 `HTTP=422 jsontext: invalid character '\'' at start of value`，改为双引号加转义。
2. Gitee `GET` 误带 `form = "access_token=..."` 变成 POST，报 `HTTP=400 {"messages":["tag_name is missing",...]}`；列表 GET 只带 `header`，`form` 仅用于附件上传。
3. Gitee 创建 Release 缺 `target_commitish`，报 `HTTP=400 {"messages":["target_commitish is missing"]}`；补本地 tag peeled sha 后 `HTTP=201`。
4. Gitee 资产上传用 `/assets` 报 `HTTP=404` 页面；查 [Gitee API v5 doc_json](https://gitee.com/api/v5/doc_json) 确认端点为 `/releases/{release_id}/attach_files`，改用后 201。
5. 验证尾声 Gitee WAF 对本 IP 公开 API 限流，原文 `403 Forbidden (Rate Limit Exceeded)`；带 token 的 API 与附件下载接口不受影响，4 项均 200 且 sha 匹配。

## 3. 逐 tag 复核表（28 项）

Gitea / Gitee 列格式：`公开 GET 200 · tar.gz 200/sha 一致 · .sha256 200/内容一致`；标 `API 复核` 者因公开 GET 限流改走带 token 的 `attach_files` 下载接口复核，同样 200 且 sha 一致。

| # | 仓库 / tag | dist 资产 | tarball sha256 | Gitea | Gitee |
| --- | --- | --- | --- | --- | --- |
| 1 | `kore` `v0.2.0` | `kore-0.2.0.tar.gz` | `63d4446fc595c335ae528382a37ccf2785dda2454540723e6f70eb915169f90f` | ✓ 200/200/sha | ✓ 200/200/sha |
| 2 | `app-deploy` `v0.4.4` | `app-deploy-0.4.4.tar.gz` | `ab216036e5e9b63c4c20c5300f6a7a539bc03ce717dfbde4a584fa1a2ab938ce` | ✓ | ✓ |
| 3 | `backup` `v0.7.2` | `backup-0.7.2.tar.gz` | `39429f651d9602e3e850bd563aa79867a672eb99bcdb4a677fa70c2fde753a0b` | ✓ | ✓ |
| 4 | `container` `v0.6.8` | `container-0.6.8.tar.gz` | `b687593abc7651c7890d9394074488e447528404e8601f42b2a37d2742934d9e` | ✓ | ✓ |
| 5 | `cron` `v0.9.2` | `cron-0.9.2.tar.gz` | `8ed225a4690eb7c327b80732adca61ccc99840e14dc42274f355730e19d5ba47` | ✓ | ✓ |
| 6 | `db-mysql` `v0.10.1` | `db-mysql-0.10.1.tar.gz` | `f7b372ac49f86c7098567cfd1db2d87318c17ad9bea98cf946d0857882570cd3` | ✓ | ✓ |
| 7 | `db-postgres` `v0.11.1` | `db-postgres-0.11.1.tar.gz` | `c7d9ef9c54a5e928728fa9b6a12a308e60658695daf1d26f053f2c1f982ade1a` | ✓ | ✓ |
| 8 | `discover` `v0.3.3` | `discover-0.3.3.tar.gz` | `2f3529b350f300214aa60f171f9de0f26a8f72d725b26f87dfc50ac6aebba629` | ✓ | ✓ |
| 9 | `dns` `v0.6.2` | `dns-0.6.2.tar.gz` | `a5cb2e10fbfce75a6e97750928da2fc92700c6b9a3b13e514af7c1ad31db3fbc` | ✓ | ✓ |
| 10 | `echo` `v0.1.8` | `echo-0.1.8.tar.gz` | `d7b7ffe774f3be662c750227f98b579a398ab2293173527e4d83ea2128e64e81` | ✓ | ✓ |
| 11 | `file` `v0.3.8` | `file-0.3.8.tar.gz` | `dbcd2a2c678e6bb6fb0f976b0fb4e729cd86c59dabaad136ac9008833d09d297` | ✓ | ✓ |
| 12 | `firewall` `v0.5.1` | `firewall-0.5.1.tar.gz` | `3481d12b092ac581e6844042ee716c2d037efd5fd37d63bfca7fd87a6726aa63` | ✓ | ✓ |
| 13 | `integrity` `v0.6.2` | `integrity-0.6.2.tar.gz` | `ca1c713d75a6b1a223a1d3bba4b7aaa9b06b90b59d1fa8dc4d000f925ab65075` | ✓ | ✓ |
| 14 | `logs` `v0.5.6` | `logs-0.5.6.tar.gz` | `78379eea509ae552b46912b5542720fb240fb8338d15605a2919bc6633de3820` | ✓ | ✓ |
| 15 | `monitor` `v0.7.1` | `monitor-0.7.1.tar.gz` | `7bf9facbe7e5fba70509a51958c2aaaeff61a24f24400aecfd1b617bd94eca57` | ✓ | ✓ |
| 16 | `network` `v0.2.2` | `network-0.2.2.tar.gz` | `1720d39177e8b96f713a5c42803479d0c7a4d02f4dcdd90d978e6d8a1fc1e85d` | ✓ | ✓ API 复核（公开 GET 403 限流） |
| 17 | `process` `v0.3.2` | `process-0.3.2.tar.gz` | `4f72fd2d4c62b72e3e44074f68abaf13412b4a2f0a2e36927925972b9d0ad3cc` | ✓ | ✓ |
| 18 | `redis` `v0.8.1` | `redis-0.8.1.tar.gz` | `9dbb797b59670c241df4b52ff6627bcd01d9cf0a469d4f160d73a33700ee560d` | ✓ | ✓ |
| 19 | `runtime-node` `v0.4.3` | `runtime-node-0.4.3.tar.gz` | `ef0f69cbe83d1c4ae91d5f9b9e6951de8af23992a2d1aac76d7368733778ce04` | ✓ | ✓ |
| 20 | `runtime-php` `v0.4.1` | `runtime-php-0.4.1.tar.gz` | `0b9d185ab40caec72f50ac37e0ccaa7bfd748be02fea4590fef30ce88f7da600` | ✓ | ✓ |
| 21 | `runtime-python` `v0.5.2` | `runtime-python-0.5.2.tar.gz` | `934bec908c49dcebd10ddca33b5a98fe3ecd1f3b01c735e788e98024ae5b0326` | ✓ | ✓ |
| 22 | `service` `v0.2.3` | `service-0.2.3.tar.gz` | `e085a42803cd5a0772906de3b94577f7998f5333674e191aeab0a05554142962` | ✓ | ✓ API 复核（公开 GET 403 限流） |
| 23 | `site` `v0.12.2` | `site-0.12.2.tar.gz` | `d4fa835dbaf08c5ad4a42fa06e69524cfb5c1cacdb6c4fe706b7f2d628665ad8` | ✓ | ✓ |
| 24 | `ssh-guard` `v0.7.1` | `ssh-guard-0.7.1.tar.gz` | `10636bb4836e433d7330e0a311bd15a6b4b2a73d361f0cfc973fa39b9a59a693` | ✓ | ✓ |
| 25 | `ssl` `v0.9.1` | `ssl-0.9.1.tar.gz` | `5bf723e4b8e30582a5a0f786418358c4199786c10645d3cfdd3b729421871ac3` | ✓ | ✓ |
| 26 | `sysconfig` `v0.3.2` | `sysconfig-0.3.2.tar.gz` | `1e1103a1961804fa9a9e2cd69c57d773f48f7628419835d4eff3aafa85b70aea` | ✓ | ✓ API 复核（公开 GET 403 限流） |
| 27 | `terminal` `v0.2.4` | `terminal-0.2.4.tar.gz` | `56621860064fe016abe977968c5d7535d518b4bbc298bb85f8b75bbc29553fd0` | ✓ | ✓ |
| 28 | `waf` `v0.9.1` | `waf-0.9.1.tar.gz` | `60cc75616f88f3a85f060b74c4357f8b1279ff9b36a5a005bc141fc47f2c3e7f` | ✓ | ✓ API 复核（公开 GET 403 限流） |

每仓 `.sha256` 资产均为对应 tarball 的 sha256 单行文本，公开下载 HTTP 200、内容与宿主 `.sha256` 逐字一致（4 个限流仓经带 token 的 `attach_files/{id}/download` 200 一致）。

## 4. 边界与纪律复核

- 仅写远端 Release 与本报告；未改任何本地源码、git 历史、tag、索引、`.git-credentials` 或运行态（8787 / `.kore-local*` / `bin/kored`）。
- 工作区无临时脚本残留：执行用的解释器与结果文件全部位于隔离 `/tmp`，与本报告同批随 shell 生命周期结束；无新增临时文件落入工作区。
- 未打印、未明文记录任何 token；每次 curl 输出与异常文本均经 `sed`/Python 脱敏替换。
- 本报告未提交，由 lead 统一提交。
