> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 native-certs 修复三端推送
# native-certs 收尾批次 · 两仓三端推送核对

> 执行者：`push-native-certs` · 依据 `PUSH_RULES.md` · 顺序 origin（Gitea）→ github → gitee，多提交少推送（每端一次 `HEAD:main`）。
> 未推 tag、未建 Release、未 force、未 `--all`/`--tags`、未改配置、未打印凭据、未碰运行态；未 commit（由 lead 统一提交报告）。

## 推送前基线

- `kore` HEAD `ceb53e02990afda7be7f6e1573e4c0315f720397`（main，领先 3 笔：`29a6df2`、`94f6ecb`、`ceb53e0`）；三端 main 均 `80ef8ee124fbf3f499f910a365d0636281fb5a56`，`git merge-base --is-ancestor 80ef8ee HEAD` EXIT=0。
- `kore-plugin-panel-desktop` HEAD `0a0568c60387ea4d982c9ce4ab2e1e1f4174855f`（main，无 upstream）；三端 main 均 `cb49bee636ef70b80565e94563f8d5c4e3799fdd`，`git merge-base --is-ancestor cb49bee HEAD` EXIT=0。

## 推送与逐端 `ls-remote refs/heads/main` 核对

| 仓库 / 端 | 推送输出 | PUSH EXIT | `ls-remote` sha | LS EXIT | 核对 |
| --- | --- | --- | --- | --- | --- |
| `kore` origin | `80ef8ee..ceb53e0  HEAD -> main` | 0 | `ceb53e02990afda7be7f6e1573e4c0315f720397` | 0 | ✓ |
| `kore` github | `80ef8ee..ceb53e0  HEAD -> main` | 0 | `ceb53e02990afda7be7f6e1573e4c0315f720397` | 0 | ✓ |
| `kore` gitee | `80ef8ee..ceb53e0  HEAD -> main` | 0 | `ceb53e02990afda7be7f6e1573e4c0315f720397` | 0 | ✓ |
| `panel-desktop` origin | `cb49bee..0a0568c  HEAD -> main` | 0 | `0a0568c60387ea4d982c9ce4ab2e1e1f4174855f` | 0 | ✓ |
| `panel-desktop` github | `cb49bee..0a0568c  HEAD -> main` | 0 | `0a0568c60387ea4d982c9ce4ab2e1e1f4174855f` | 0 | ✓ |
| `panel-desktop` gitee | `cb49bee..0a0568c  HEAD -> main` | 0 | `0a0568c60387ea4d982c9ce4ab2e1e1f4174855f` | 0 | ✓ |

凭据方式（与既有成功批次一致，均 `GIT_TERMINAL_PROMPT=0`）：
- origin：`/tmp` 临时凭证副本（同一次 shell 内创建 / chmod 600 / trap 删除）+ `GIT_CONFIG_*` 环境变量临时覆盖 helper。
- github：`git -c credential.helper='!gh auth git-credential'` + HTTPS。
- gitee：`git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets'` + HTTPS（900s 超时，未超时）。

两仓原有未提交/未跟踪改动未进入推送；工作区与配置未改动。
