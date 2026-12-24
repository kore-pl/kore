# kore v0.2.0 修复批次 · 三端批量推送报告（push-gate-fixes）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全量门禁 21/21 全绿后的修复批次推送
> 执行者：push-gate-fixes · 时间：2026-12-24 15:18–15:25 CST
> 依据：`PUSH_RULES.md`、`kore/AGENTS.md` §3/§6
> 边界：未 commit、未改源码、未改 git 配置（credential helper 仅以环境变量 / `-c` 单次覆盖）、未 force、未 `--all` / `--tags`、未 rebase / amend / reset、未 `git add .`、未推 tag、未建 Release、未碰运行态。
> 口径：用户「多提交少推送」——每仓按 origin → github → gitee 顺序，各端一次 `git push <url> <HEAD>:<分支>` 将该仓所有待推提交一次推完；逐端 `git ls-remote` 核对远端分支 sha == 本地 HEAD。

## 1. 5 仓 × 3 端 sha 核对表

| 仓库 | 分支 | 本地 HEAD | origin（Gitea HTTPS）ls-remote | github（HTTPS + gh helper）ls-remote | gitee（HTTPS + 钥匙串 helper）ls-remote |
| --- | --- | --- | --- | --- | --- |
| `kore` | `main` | `2aed7a3d4c4331edd8fe1280339c9e4fe6de3757` | `2aed7a3d4c4331edd8fe1280339c9e4fe6de3757` ✅ | `2aed7a3d4c4331edd8fe1280339c9e4fe6de3757` ✅ | `2aed7a3d4c4331edd8fe1280339c9e4fe6de3757` ✅ |
| `kore-plugin-panel-web` | `main` | `53746fe6399a6eb657a4b8f5fd24349919f407f6` | `53746fe6399a6eb657a4b8f5fd24349919f407f6` ✅ | `53746fe6399a6eb657a4b8f5fd24349919f407f6` ✅ | `53746fe6399a6eb657a4b8f5fd24349919f407f6` ✅ |
| `kore-plugin-panel-desktop` | `main` | `c64b20c27ac83612cb02c738ccf973650ee6ba22` | `c64b20c27ac83612cb02c738ccf973650ee6ba22` ✅ | `c64b20c27ac83612cb02c738ccf973650ee6ba22` ✅ | `c64b20c27ac83612cb02c738ccf973650ee6ba22` ✅ |
| `kore-plugin-firewall` | `main` | `eb3650c873c980179ba81454aba5a9b3f81b693d` | `eb3650c873c980179ba81454aba5a9b3f81b693d` ✅ | `eb3650c873c980179ba81454aba5a9b3f81b693d` ✅ | `eb3650c873c980179ba81454aba5a9b3f81b693d` ✅ |
| `kore-plugin-logs` | `develop` | `ddd5330bd2fb34e1f156531491e96c3444a1696d` | `ddd5330bd2fb34e1f156531491e96c3444a1696d` ✅ | `ddd5330bd2fb34e1f156531491e96c3444a1696d` ✅ | `ddd5330bd2fb34e1f156531491e96c3444a1696d` ✅ |

15/15 推送 `PUSH_EXIT=0`，15/15 `ls-remote` `EXIT=0` 且 sha 与本地 HEAD 完全一致。

## 2. 推送范围与方式

- `kore`：本地 `main` 一次推完 7 笔（`c0392a5`、`c28900e`、`74c26c1`、`16a40ca`、`6e45cbb`、`0c04ef4`、`2aed7a3`），远端 `b7491c8..2aed7a3` 快进。
- `kore-plugin-panel-web` / `kore-plugin-panel-desktop`：本地无 upstream，直接 `HEAD:main` 推三端，远端已有 `main`（分别 `c268272`、`ad9977c`），快进，未新建远端分支。
- `kore-plugin-firewall`：本地 `main` 领先 origin 1 笔（`eb3650c`），三端均 `c0dcbc0..eb3650c` 快进。
- `kore-plugin-logs`：本地无 upstream，直接 `HEAD:develop` 推三端，远端已有 `develop`（`b75c0e6`），快进，未新建远端分支。

三端命令形态（凭据仅存在于同一次 shell 的 `/tmp` 临时副本或已配置 helper，未打印）：

```
origin:   GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 ... store --file=/tmp/<临时副本> timeout 300 git push https://gitea.iouf.cn/kore-pl/<repo>.git <HEAD>:<branch>
github:   GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' push https://github.com/kore-pl/<repo>.git <HEAD>:<branch>
gitee:    GIT_TERMINAL_PROMPT=0 timeout 900 git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' push https://gitee.com/pengtang1024/<repo>.git <HEAD>:<branch>
```

## 3. 失败项

**无**。无超时、无拒绝、无重试、无 force；gitee 全部一次成功（无 900s 超时触发，故无需 ls-remote 复核超时场景）。

## 4. 纪律核对

- 每仓各端仅 1 次 push，共 15 次，不逐提交刷屏；每端 push 后紧接 `ls-remote` 核对。
- 顺序严格为 origin（权威源）→ github → gitee。
- 未改任何仓库或全局 git 配置；临时凭证副本在同一次 shell 内 `chmod 600` 创建并 `trap` 删除。
- 本报告未提交到 git（由 lead 统一提交）。
