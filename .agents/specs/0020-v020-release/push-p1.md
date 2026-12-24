# kore v0.2.0 全链发布 · 批次 1–3（15 插件仓）推送与 Release 报告（push-p1）

> 状态: 已完成 · 里程碑: M5 · 依据 PUSH_RULES.md / ADR-0024 / ADR-0081
> 执行者: push-p1 · 执行时间: 2026-12-24 11:02–11:09 CST
> 写域: 15 个插件仓远端 push / tag / GitHub Release + 本报告文件；未 commit、未改仓库配置、未碰运行态。

## 1. 执行口径与命令

- **origin（Gitea，权威源）先行**：HTTPS + `GIT_TERMINAL_PROMPT=0` + 环境变量 `GIT_CONFIG_COUNT=2` 临时覆盖 `credential.helper` 到同一次 shell 内创建/600/删除的 `/tmp` 临时凭证副本；推 `HEAD:<当前分支>` 与 `refs/tags/v<version>`。
- **echo 例外**：该仓 `.git/config` 有 `url.git@gitea.iouf.cn:...insteadOf https://gitea.iouf.cn/...`，且全局 `core.sshCommand` 的 ControlPath 落在只读的 `/home/pt/.cache/ssh-mux`，首轮 HTTPS 推送被 SSH mux 拒绝（错误原文见 §4）。按单次 `-c` 覆盖 `core.sshCommand=ssh -o ControlMaster=no -o ControlPath=none -o BatchMode=yes -F /home/pt/.ssh/config` 直接推 `origin`（仍是同一 Gitea 权威源），复核一致；未改任何配置。
- **github**：`GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' push https://github.com/kore-pl/<id>.git HEAD:<b> refs/tags/v<ver>`。
- **gitee**：`GIT_TERMINAL_PROMPT=0 timeout 900 git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' push https://gitee.com/pengtang1024/<id>.git ...`；15 仓均 exit 0，未出现超时复核情形。
- **GitHub Release**：`gh release create v<ver> dist/<id>-<ver>.tar.gz dist/<id>-<ver>.tar.gz.sha256 --repo kore-pl/kore-plugin-<id> --title "<id> v<ver>" --notes "kore v0.2.0 兼容更新：requires_kore 上界抬至 <0.3.0"`，均 exit 0（无「已存在」回退情形）；`gh release view --json assets,url,tagName` 复核资产两件齐备。
- **下载复核**：每仓 `curl -sSL -o <tmp> -w '%{http_code}'` 下载 Release tarball，均 HTTP 200、下载字节 sha256 == 宿主 dist sha256 == `.sha256` 索引值 == Release asset `digest`；`.sha256` 附件下载均 HTTP 200。

## 2. 15 仓结果表

三端列均为 `ls-remote` 复核结果：`refs/heads/<b>` 与 `refs/tags/v<ver>^{}` 是否同时等于本地 HEAD（annotated tag 对象 sha 单列于「tag 对象」）。15/15 三端一致。

| 仓库(id) | 分支 | 版本 | 本地 HEAD / 三端分支与 peeled sha | tag 对象 | dist sha256（Release 下载 200 且一致） | GitHub Release | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| app-deploy | main | 0.4.4 | `4ec3110edb535d27a5b176b609e58a17dff9e930` | `cff4cfe7c10fc5aee6235adaed90568dd761f353` | `ab216036e5e9b63c4c20c5300f6a7a539bc03ce717dfbde4a584fa1a2ab938ce` | `v0.4.4` 2 资产 | 成功 |
| backup | main | 0.7.2 | `29396c1d913e2a15129ebc2cb2eba3a3d2f58f58` | `e3d3c35b0a7ae19c9d8ce92c91ec6f28ee5d9b89` | `39429f651d9602e3e850bd563aa79867a672eb99bcdb4a677fa70c2fde753a0b` | `v0.7.2` 2 资产 | 成功 |
| container | develop | 0.6.8 | `f4da4cdf132e35aabea7d9b271bfbef30153662a` | `c9e7a1fd1f26640decf9d6ca31997721fc5dd366` | `b687593abc7651c7890d9394074488e447528404e8601f42b2a37d2742934d9e` | `v0.6.8` 2 资产 | 成功 |
| cron | develop | 0.9.2 | `b5891cfa4063615421377105d51a369b8ddf66c2` | `db9478bc4a2d69f749513e61abd42afce06f89a5` | `8ed225a4690eb7c327b80732adca61ccc99840e14dc42274f355730e19d5ba47` | `v0.9.2` 2 资产 | 成功 |
| db-mysql | develop | 0.10.1 | `d52671f31f85141cd990f2adef8d886f712c393b` | `017df50e81ce828bbcbd018a9156f690f097c940` | `f7b372ac49f86c7098567cfd1db2d87318c17ad9bea98cf946d0857882570cd3` | `v0.10.1` 2 资产 | 成功 |
| db-postgres | develop | 0.11.1 | `b6cf5b83bbd37bca5dfde063abd6ac1789401e04` | `da244d7ffe4eb2254c688205a640f2d87e4cfae9` | `c7d9ef9c54a5e928728fa9b6a12a308e60658695daf1d26f053f2c1f982ade1a` | `v0.11.1` 2 资产 | 成功 |
| discover | develop | 0.3.3 | `c9870a4993da91d3ca9d621ddcbd0d806b72e74c` | `377991312291b38661106992f1dcd793e6db87c7` | `2f3529b350f300214aa60f171f9de0f26a8f72d725b26f87dfc50ac6aebba629` | `v0.3.3` 2 资产 | 成功 |
| dns | develop | 0.6.2 | `68dc06be589abd0f599c1183ec58f0933cd48046` | `a5a393acbb572017995fe43f5c9a0d1daad45a39` | `a5cb2e10fbfce75a6e97750928da2fc92700c6b9a3b13e514af7c1ad31db3fbc` | `v0.6.2` 2 资产 | 成功 |
| echo | main | 0.1.8 | `31a03398a7ae0a20c62cb5cecd02476e53782475` | `6b4eec0400b9cbe54c2732e05593288c2c9de75b` | `d7b7ffe774f3be662c750227f98b579a398ab2293173527e4d83ea2128e64e81` | `v0.1.8` 2 资产 | 成功（首轮失败后合规重试，见 §4） |
| file | develop | 0.3.8 | `48bcef6c1424cd651e172c27c06ed203e26044a1` | `507ff396c05c015fa85f640252aad677d6261df3` | `dbcd2a2c678e6bb6fb0f976b0fb4e729cd86c59dabaad136ac9008833d09d297` | `v0.3.8` 2 资产 | 成功 |
| firewall | main | 0.5.1 | `c0dcbc0088078d7019c3b060b77238a50ab9ac6c` | `e680a555338e2f03beb5d70f9ec55fb1679793fe` | `3481d12b092ac581e6844042ee716c2d037efd5fd37d63bfca7fd87a6726aa63` | `v0.5.1` 2 资产 | 成功 |
| integrity | develop | 0.6.2 | `c140d02d4774e727a3d2b154646b6f0743e28542` | `c1c70e523008b4711a706bcc76b9eda655273b5d` | `ca1c713d75a6b1a223a1d3bba4b7aaa9b06b90b59d1fa8dc4d000f925ab65075` | `v0.6.2` 2 资产 | 成功 |
| logs | develop | 0.5.6 | `b75c0e6063c01d6dea05ee5f752d3398162385b0` | `6477df82d91fb7914a8875847d6ae967ba02d0dc` | `78379eea509ae552b46912b5542720fb240fb8338d15605a2919bc6633de3820` | `v0.5.6` 2 资产 | 成功 |
| monitor | develop | 0.7.1 | `5fd94f9aa2dea11dc028675a3dfcb6b93fb90c00` | `5bcc2a4576d288f709c8e0999edc06558184f12f` | `7bf9facbe7e5fba70509a51958c2aaaeff61a24f24400aecfd1b617bd94eca57` | `v0.7.1` 2 资产 | 成功 |
| network | master | 0.2.2 | `7931ccfa236a7f276a2745a55c01358d4e795068` | `847293de44f66dbb879c1a38ff6d5f6f37ab1c96` | `1720d39177e8b96f713a5c42803479d0c7a4d02f4dcdd90d978e6d8a1fc1e85d` | `v0.2.2` 2 资产 | 成功（gitee 复核 stderr 锁告警，见 §4） |

dist sha256 与 [sync-index.md](sync-index.md) §2 索引值逐条一致。

## 3. Gitea / Gitee Release

`GITEA_TOKEN` / `GITEA_ACCESS_TOKEN` / `GITEE_TOKEN` / `GITEE_ACCESS_TOKEN` 均为 UNSET；按 PUSH_RULES.md 第 7 条**如实记录跳过 Gitea / Gitee 端 Release 创建**，未硬造凭据。GitHub Release 15/15 创建并复核通过。

## 4. 失败与异常原文记录

1. `echo` origin 首轮推送失败（HTTPS 被仓内 `insteadOf` 改写为 SSH，ControlPath 落只读文件系统），`ORIGIN_PUSH_EXIT=128`，按「失败即停该仓」未继续后续步骤：

   ```
   unix_listener: cannot bind to path /home/pt/.cache/ssh-mux/cm-git@106.119.160.250:2222.BPVLtdYpMTG6CCje: Read-only file system
   fatal: 无法读取远程仓库。
   ```

   诊断：`git -C kore-plugin-echo config --show-origin --get-regexp 'url\.|sshCommand'` 确认 `.git/config` 有 `url.git@gitea.iouf.cn:kore-pl/kore-plugin-echo.git.insteadof https://gitea.iouf.cn/kore-pl/kore-plugin-echo.git`。改用单次 `-c core.sshCommand=ssh -o ControlMaster=no -o ControlPath=none -o BatchMode=yes -F /home/pt/.ssh/config` 推 `origin`（同一 Gitea 权威源，未改配置），`ORIGIN_PUSH_EXIT=0`，三端复核一致，随后 github / gitee / GitHub Release 全部成功。

2. `network` gitee 复核时曾输出 `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统`（stderr），但 `EXIT=0` 且 `refs/heads/master` 与 `refs/tags/v0.2.2^{}` 均等于本地 HEAD；随后以钥匙串 helper 单次覆盖独立复核，无任何 stderr、`EXIT=0`、sha 一致，判定推送已生效、非失败。

## 5. 纪律与边界复核

- 15 仓三端（origin Gitea / github / gitee）`refs/heads/<b>` 与 `refs/tags/v<ver>^{}` 逐一复核等于本地 HEAD；tag 对象与 peeled sha 亦逐一核对。
- 未 force push、未 `--all` / `--tags`、未 rebase / amend / reset、未改任何仓库或全局 git 配置、未打印凭据、未 commit、未碰运行态（8787 / `.kore-local*` / `bin/kored`）。
- 本报告与追加内容未提交（由 lead 统一提交）。
