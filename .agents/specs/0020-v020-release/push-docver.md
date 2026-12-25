# kore v0.2.0 文档版本同步 · 批量推送报告（push-docver）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 store-check 100 漂移清零后的批量推送
> 执行者：push-docver · 时间：2026-12-25 22:16–22:26 CST
> 依据：`kore/.agents/specs/0020-v020-release/PUSH_RULES.md`、`kore/AGENTS.md` §3/§6
> 范围：28 个非 waf 插件仓文档版本同步提交 + `kore` 主仓报告提交 `ba75f9e`，共 29 仓 × 3 端。**未触碰 `kore-plugin-waf`**（由 fix-waf-a1 卡处理）。
> 口径：多提交少推送——每仓按 origin（Gitea HTTPS + `/tmp` 临时凭证副本）→ github（HTTPS + gh helper）→ gitee（HTTPS + 钥匙串 helper，900s 超时）顺序，各端一次 `git push <url> <HEAD>:<分支>` 推完该仓所有待推提交；逐端 `git ls-remote` 核对远端分支 sha == 本地 HEAD。
> 纪律：未 force、未 `--all` / `--tags`、未 rebase / amend / reset、未 `git add .`、未推 tag、未建 Release、未改本地源码或 git 配置、未碰运行态、未打印凭据。本报告未提交 git（由 lead 统一提交）。

## 1. 逐仓三端 sha 核对表（最终复核，29 仓）

| 仓库 | 分支 | 本地 HEAD / 推送目标 sha | origin（Gitea）ls-remote | github ls-remote | gitee ls-remote | 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| `kore` | `main` | `ba75f9ea16c0ffa9269d8e653616cc23fcdb79b7` | `ba75f9ea16c0ffa9269d8e653616cc23fcdb79b7` | `ba75f9ea16c0ffa9269d8e653616cc23fcdb79b7` | `ba75f9ea16c0ffa9269d8e653616cc23fcdb79b7` | ✅ |
| `kore-plugin-app-deploy` | `main` | `35862f82503e80033103304238c0984647ebca13` | `35862f82503e80033103304238c0984647ebca13` | `35862f82503e80033103304238c0984647ebca13` | `35862f82503e80033103304238c0984647ebca13` | ✅ |
| `kore-plugin-backup` | `main` | `c0f80434611df4b91158fddbb2584fb596948a8b` | `c0f80434611df4b91158fddbb2584fb596948a8b` | `c0f80434611df4b91158fddbb2584fb596948a8b` | `c0f80434611df4b91158fddbb2584fb596948a8b` | ✅ |
| `kore-plugin-container` | `develop` | `d31a67dcce4facf3104852082d0aa94dbf25c500` | `d31a67dcce4facf3104852082d0aa94dbf25c500` | `d31a67dcce4facf3104852082d0aa94dbf25c500` | `d31a67dcce4facf3104852082d0aa94dbf25c500` | ✅ |
| `kore-plugin-cron` | `develop` | `d20490b1e51f011f43f5684600cc4e499dc2136a` | `d20490b1e51f011f43f5684600cc4e499dc2136a` | `d20490b1e51f011f43f5684600cc4e499dc2136a` | `d20490b1e51f011f43f5684600cc4e499dc2136a` | ✅ |
| `kore-plugin-db-mysql` | `develop` | `7da38fef5c6879d81e0db818b506f6e000b38f51` | `7da38fef5c6879d81e0db818b506f6e000b38f51` | `7da38fef5c6879d81e0db818b506f6e000b38f51` | `7da38fef5c6879d81e0db818b506f6e000b38f51` | ✅ |
| `kore-plugin-db-postgres` | `develop` | `398513462f00ab65608a84c25ad5c3ab36d65f03` | `398513462f00ab65608a84c25ad5c3ab36d65f03` | `398513462f00ab65608a84c25ad5c3ab36d65f03` | `398513462f00ab65608a84c25ad5c3ab36d65f03` | ✅ |
| `kore-plugin-discover` | `develop` | `1e4337e5a8c6ecbd669895202974f1bdee4276d2` | `1e4337e5a8c6ecbd669895202974f1bdee4276d2` | `1e4337e5a8c6ecbd669895202974f1bdee4276d2` | `1e4337e5a8c6ecbd669895202974f1bdee4276d2` | ✅ |
| `kore-plugin-dns` | `develop` | `1af08958f9fa6bd0271161270d8bd97fccbabc09` | `1af08958f9fa6bd0271161270d8bd97fccbabc09` | `1af08958f9fa6bd0271161270d8bd97fccbabc09` | `1af08958f9fa6bd0271161270d8bd97fccbabc09` | ✅ |
| `kore-plugin-echo` | `main` | `4ad2d60b797cd0556d9f1b4618d513bf94fd07b3` | `4ad2d60b797cd0556d9f1b4618d513bf94fd07b3` | `4ad2d60b797cd0556d9f1b4618d513bf94fd07b3` | `4ad2d60b797cd0556d9f1b4618d513bf94fd07b3` | ✅ |
| `kore-plugin-file` | `develop` | `6b7ce4cdb97d5f1dc3498ded1531f33929425734` | `6b7ce4cdb97d5f1dc3498ded1531f33929425734` | `6b7ce4cdb97d5f1dc3498ded1531f33929425734` | `6b7ce4cdb97d5f1dc3498ded1531f33929425734` | ✅ |
| `kore-plugin-firewall` | `main` | `9bb0ae5137c28b52912dd516920cdc491dd0e35b` | `9bb0ae5137c28b52912dd516920cdc491dd0e35b` | `9bb0ae5137c28b52912dd516920cdc491dd0e35b` | `9bb0ae5137c28b52912dd516920cdc491dd0e35b` | ✅ |
| `kore-plugin-integrity` | `develop` | `0f5e52d5129b2e50e15b1b7060df2e391b28ee2d` | `0f5e52d5129b2e50e15b1b7060df2e391b28ee2d` | `0f5e52d5129b2e50e15b1b7060df2e391b28ee2d` | `0f5e52d5129b2e50e15b1b7060df2e391b28ee2d` | ✅ |
| `kore-plugin-logs` | `develop` | `c4aea90237585f5b8838a925d63d493f042c721f` | `c4aea90237585f5b8838a925d63d493f042c721f` | `c4aea90237585f5b8838a925d63d493f042c721f` | `c4aea90237585f5b8838a925d63d493f042c721f` | ✅ |
| `kore-plugin-monitor` | `develop` | `ecbbdb4b1f707e19cced7b8f1521072931daea7d` | `ecbbdb4b1f707e19cced7b8f1521072931daea7d` | `ecbbdb4b1f707e19cced7b8f1521072931daea7d` | `ecbbdb4b1f707e19cced7b8f1521072931daea7d` | ✅ |
| `kore-plugin-network` | `master` | `7f224f70204389e42d630fcdbef2d5f9415138c6` | `7f224f70204389e42d630fcdbef2d5f9415138c6` | `7f224f70204389e42d630fcdbef2d5f9415138c6` | `7f224f70204389e42d630fcdbef2d5f9415138c6` | ✅ |
| `kore-plugin-panel-desktop` | `main` | `cb49bee636ef70b80565e94563f8d5c4e3799fdd` | `cb49bee636ef70b80565e94563f8d5c4e3799fdd` | `cb49bee636ef70b80565e94563f8d5c4e3799fdd` | `cb49bee636ef70b80565e94563f8d5c4e3799fdd` | ✅ |
| `kore-plugin-panel-web` | `main` | `4912078d8d25ebd1e63a63e6c02239d14cf93ed8` | `4912078d8d25ebd1e63a63e6c02239d14cf93ed8` | `4912078d8d25ebd1e63a63e6c02239d14cf93ed8` | `4912078d8d25ebd1e63a63e6c02239d14cf93ed8` | ✅ |
| `kore-plugin-process` | `develop` | `37cd7502244c07e9e7e1d4522f17679cbf7ab16e` | `37cd7502244c07e9e7e1d4522f17679cbf7ab16e` | `37cd7502244c07e9e7e1d4522f17679cbf7ab16e` | `37cd7502244c07e9e7e1d4522f17679cbf7ab16e` | ✅ |
| `kore-plugin-redis` | `develop` | `b8a767684539600082cb0958fcfd9a1f769bcc42` | `b8a767684539600082cb0958fcfd9a1f769bcc42` | `b8a767684539600082cb0958fcfd9a1f769bcc42` | `b8a767684539600082cb0958fcfd9a1f769bcc42` | ✅ |
| `kore-plugin-runtime-node` | `develop` | `e4890e83e0750a940b74f5bca1c4ab11b008a0eb` | `e4890e83e0750a940b74f5bca1c4ab11b008a0eb` | `e4890e83e0750a940b74f5bca1c4ab11b008a0eb` | `e4890e83e0750a940b74f5bca1c4ab11b008a0eb` | ✅ |
| `kore-plugin-runtime-php` | `develop` | `0cd32d211880e71b1df64a8dc87642a70601456a` | `0cd32d211880e71b1df64a8dc87642a70601456a` | `0cd32d211880e71b1df64a8dc87642a70601456a` | `0cd32d211880e71b1df64a8dc87642a70601456a` | ✅ |
| `kore-plugin-runtime-python` | `main` | `e434faab61e2b435343c6ca08c003cf0fb87eed8` | `e434faab61e2b435343c6ca08c003cf0fb87eed8` | `e434faab61e2b435343c6ca08c003cf0fb87eed8` | `e434faab61e2b435343c6ca08c003cf0fb87eed8` | ✅ |
| `kore-plugin-service` | `master` | `4b2004186ea3c35df2abd25c6fc37f6243e7f131` | `4b2004186ea3c35df2abd25c6fc37f6243e7f131` | `4b2004186ea3c35df2abd25c6fc37f6243e7f131` | `4b2004186ea3c35df2abd25c6fc37f6243e7f131` | ✅ 三端已一致，跳过 push |
| `kore-plugin-site` | `develop` | `5040f53af600c869c3a0741733b2ddf636408654` | `5040f53af600c869c3a0741733b2ddf636408654` | `5040f53af600c869c3a0741733b2ddf636408654` | `5040f53af600c869c3a0741733b2ddf636408654` | ✅ |
| `kore-plugin-ssh-guard` | `develop` | `cb9f4669edf027dad32dff08dad37ab99423a5a6` | `cb9f4669edf027dad32dff08dad37ab99423a5a6` | `cb9f4669edf027dad32dff08dad37ab99423a5a6` | `cb9f4669edf027dad32dff08dad37ab99423a5a6` | ✅ |
| `kore-plugin-ssl` | `develop` | `756a91af6836b531a0a4c3d35f4c68d630f2b7ae` | `756a91af6836b531a0a4c3d35f4c68d630f2b7ae` | `756a91af6836b531a0a4c3d35f4c68d630f2b7ae` | `756a91af6836b531a0a4c3d35f4c68d630f2b7ae` | ✅ |
| `kore-plugin-sysconfig` | `master` | `b3dd4a2f92bd3ebb75d4f11260a941980cf01e08` | `b3dd4a2f92bd3ebb75d4f11260a941980cf01e08` | `b3dd4a2f92bd3ebb75d4f11260a941980cf01e08` | `b3dd4a2f92bd3ebb75d4f11260a941980cf01e08` | ✅ |
| `kore-plugin-terminal` | `develop` | `843acf1c7e42c54f97d9fa655ff3ea82f1860c10` | `843acf1c7e42c54f97d9fa655ff3ea82f1860c10` | `843acf1c7e42c54f97d9fa655ff3ea82f1860c10` | `843acf1c7e42c54f97d9fa655ff3ea82f1860c10` | ✅ |

29/29 仓三端 `ls-remote` 全部与本卡目标 sha 一致（`kore` == `ba75f9e` 按任务目标核对；见 §4 并发变更说明）。成功仓数：**29**（其中 28 仓实际推送，`service` 三端已一致跳过；`echo` origin 经修正 URL 后推送成功）。

## 2. 方式与命令形态

```
origin:   GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 ... store --file=/tmp/<临时副本> timeout 300 git -C <repo> push https://gitea.iouf.cn/kore-pl/<repo>.git <HEAD>:<branch>
github:   GIT_TERMINAL_PROMPT=0 git -C <repo> -c credential.helper='!gh auth git-credential' push https://github.com/kore-pl/<repo>.git <HEAD>:<branch>
gitee:    GIT_TERMINAL_PROMPT=0 timeout 900 git -C <repo> -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' push https://gitee.com/pengtang1024/<repo>.git <HEAD>:<branch>
```

- `/tmp` 临时凭证副本在同一次 shell 内 `chmod 600` 创建、结束即删；未改仓库或全局配置、未打印凭据。
- 每仓推送前先 `ls-remote`：远端已 == 目标 sha 时跳过 push（仅 `service` 三端命中），其余每端各 1 次 push，push 后紧接 `ls-remote` 核对。
- gitee 全部一次成功，未触发 900s 超时。

## 3. 失败项与处理（均非最终失败，按原文记录）

1. **批次 1 驱动脚本命令重复 `git`（10 仓 × 3 端，30 次 push 失败，远端无变化）**
   - 命令：`git -C <repo> git push <url> <HEAD>:<branch>`（脚本 `base` 列表误含 `git`）
   - 退出码：`1`
   - 错误原文：`git：'git' 不是一个 git 命令。参见 'git --help'。 | 最相似的命令是 | init`
   - 处理：修正 `base` 列表后重跑该批，30/30 成功，未包装为成功。

2. **`kore-plugin-echo` origin 被仓内 `insteadOf` 改写为 SSH（2 次 push 失败）**
   - 仓内 `.git/config` 存在 `url.git@gitea.iouf.cn:kore-pl/kore-plugin-echo.git.insteadof = https://gitea.iouf.cn/kore-pl/kore-plugin-echo.git`，HTTPS URL 被改写走 SSH 多路复用，沙箱只读 `/home/pt/.cache/ssh-mux`。
   - 命令：`git -C kore-plugin-echo push https://gitea.iouf.cn/kore-pl/kore-plugin-echo.git 4ad2d60b797cd0556d9f1b4618d513bf94fd07b3:main`；退出码 `128`
   - 错误原文：`unix_listener: cannot bind to path /home/pt/.cache/ssh-mux/cm-git@106.119.160.250:2222.hFjFdbKN2p9EYnfn: Read-only file system | fatal: 无法读取远程仓库。 | 请确认您有正确的访问权限并且仓库存在。`
   - 第一次改用 `:443` 端口 URL 绕开 `insteadOf` 后，因凭证项按 `gitea.iouf.cn` 匹配而失败：`git -C kore-plugin-echo push https://gitea.iouf.cn:443/kore-pl/kore-plugin-echo.git 4ad2d60b797cd0556d9f1b4618d513bf94fd07b3:main`；退出码 `128`；错误原文：`error: unable to read askpass response from '/usr/bin/ksshaskpass' | fatal: could not read Username for 'https://gitea.iouf.cn:443': terminal prompts disabled`
   - 处理：仅在同一次 shell 的 `/tmp` 临时凭证副本中追加 `:443` 主机别名（不改 `~/.git-credentials`、不改仓内配置），用 `https://gitea.iouf.cn:443/kore-pl/kore-plugin-echo.git` 推送，`PUSH_EXIT=0`（`31a0339..4ad2d60`），`ls-remote` 核对 == 本地 HEAD；github/gitee 本就一次成功。

**最终失败项：无**（29/29 仓三端 sha 一致）。

## 4. 并发变更说明

最终复核时 `kore` 本地 HEAD 已由 lead 追加一笔 `e911506e9ac71d3b9b957bf2e9d7dd453cf1b176`（`[agent:lead] docs(agents): ADR-0081 剩余 OQ 决策清单与 v0.2.0 全量门禁 HANDOFF 快照`），发生在本卡完成 `ba75f9e` 推送之后，不属于本卡指定推送目标；三端 `main` 均保持 `ba75f9e`，未擅自推送 `e911506`，留由 lead 处理。
