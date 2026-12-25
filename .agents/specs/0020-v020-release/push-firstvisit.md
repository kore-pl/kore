# kore 首访修复 · 3 笔提交三端推送报告（push-firstvisit）

> 状态: 已完成 · 依据 `kore/.agents/specs/0020-v020-release/PUSH_RULES.md`、`kore/AGENTS.md` §3/§6
> 口径：多提交少推送——origin（Gitea 权威源）→ github → gitee，每端一次 `git push <url> HEAD:main` 推完 3 笔；逐端 `git ls-remote refs/heads/main` 核对 == 本地 HEAD。
> 边界：未推 tag、未 force、未 `--all` / `--tags`、未 rebase / amend / reset、未改配置、未打印凭据、未碰运行态、未 commit。本报告未提交（由 lead 统一提交）。

## 1. 结果

本地 HEAD：`3be78ec434877a55b037810614257afc3bca3e61`；推送前三端 `refs/heads/main` 均为 `db1ffa711e6bf9843afaecab426d15ac6e97a90b`。

| 端 | PUSH EXIT | 推送输出 | `ls-remote` EXIT | `refs/heads/main` | 核对 |
| --- | ---: | --- | ---: | --- | --- |
| origin（Gitea） | 0 | `db1ffa7..3be78ec  HEAD -> main` | 0 | `3be78ec434877a55b037810614257afc3bca3e61` | ✓ |
| github | 0 | `db1ffa7..3be78ec  HEAD -> main` | 0 | `3be78ec434877a55b037810614257afc3bca3e61` | ✓ |
| gitee | 0 | `db1ffa7..3be78ec  HEAD -> main` | 0 | `3be78ec434877a55b037810614257afc3bca3e61` | ✓ |

**3/3 端成功**，一次成功、无超时、无重试、`git tag --points-at HEAD` 为空。

## 2. 推送提交清单（3 笔）

- `72ed284` `[agent:lead] docs(agents): G-28 28 仓证据批量三端推送核对表（db1ffa7）`
- `88feca4` `[agent:fix-firstvisit] fix(web): 修 appdeploy 与 runtimes 首访/切 tab 未自动发 invoke 的时序缺陷`
- `3be78ec` `[agent:fix-firstvisit] docs(agents): 补入 kore-ffv1 VM 验证日志证据`

## 3. 命令形态

- origin：`cp ~/.git-credentials /tmp/kc-ffv-credentials && chmod 600 /tmp/kc-ffv-credentials`，同一次 shell 内 `GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2` 临时覆盖 `credential.helper` 后 `timeout 300 git push https://gitea.iouf.cn/kore-pl/kore.git HEAD:main`，结束即 `rm -f` 临时副本。
- github：`GIT_TERMINAL_PROMPT=0 timeout 300 git -c credential.helper='!gh auth git-credential' push https://github.com/kore-pl/kore.git HEAD:main`
- gitee：`GIT_TERMINAL_PROMPT=0 timeout 900 git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' push https://gitee.com/pengtang1024/kore.git HEAD:main`

每端 push 后立即同口径 `git ls-remote <url> refs/heads/main`，收尾再复核一次三端均为 `3be78ec434877a55b037810614257afc3bca3e61`。工作树原有未提交/未跟踪改动未进入推送。
