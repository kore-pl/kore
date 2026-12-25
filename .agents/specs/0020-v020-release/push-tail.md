# kore v0.2.0 收尾批次 · 批量推送报告（push-tail）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 收尾批次推送
> 执行者：push-tail · 时间：2026-12-25 22:34–22:36 CST
> 依据：`kore/.agents/specs/0020-v020-release/PUSH_RULES.md`、`kore/AGENTS.md` §3/§6
> 口径：多提交少推送——每仓按 origin（Gitea）→ github → gitee 顺序，各端仅一次 `git push <url> <HEAD>:<分支>` 推完该仓全部待推提交；逐端 `git ls-remote` 核对远端分支 sha == 本地 HEAD。
> 纪律：未推 tag、未建 Release、未 force、未 `--all` / `--tags`、未 rebase / amend / reset、未改配置、未打印凭据、未碰运行态。本报告未提交 git（由 lead 统一提交）。

## 1. 两仓三端 sha 核对表

| 仓库 | 分支 | 本地 HEAD / 推送目标 sha | 推送前远端 sha | origin（Gitea）ls-remote | github ls-remote | gitee ls-remote | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `kore` | `main` | `decf7bac6fa8e948c6d0c879eebb24d943ff842c` | `ba75f9ea16c0ffa9269d8e653616cc23fcdb79b7` | `decf7bac6fa8e948c6d0c879eebb24d943ff842c` | `decf7bac6fa8e948c6d0c879eebb24d943ff842c` | `decf7bac6fa8e948c6d0c879eebb24d943ff842c` | ✅ |
| `kore-plugin-waf` | `develop` | `15922eaea894f65fe6a8ccaf7e5f23cbfeeac7bb` | `2963e9758419bbeffb32f014f34d41e4d9e151c1` | `15922eaea894f65fe6a8ccaf7e5f23cbfeeac7bb` | `15922eaea894f65fe6a8ccaf7e5f23cbfeeac7bb` | `15922eaea894f65fe6a8ccaf7e5f23cbfeeac7bb` | ✅ |

**6/6 端成功**，三端 sha 与本地 HEAD 逐字一致。

## 2. 推送提交清单

`kore`（`main`，5 笔，`ba75f9e..decf7ba`）：

- `e911506` `[agent:lead] docs(agents): ADR-0081 剩余 OQ 决策清单与 v0.2.0 全量门禁 HANDOFF 快照`
- `da233d4` `[agent:web-tests-more] test(web): 补主题/Toast/注册表第二批单元测试`
- `5e39103` `[agent:lead] docs(agents): 29 仓文档版本同步批量推送核对表（三端全绿）`
- `b7908a2` `[agent:fix-waf-a1] docs(agents): G-33 第20段 A1 waf TestMain 修复报告`
- `decf7ba` `[agent:lead] docs(agents): v0.2.0 收尾汇总（100 漂移清零 / 135 单测 / A1 0 FAIL / 21 段全绿）`

`kore-plugin-waf`（实际当前分支为 `develop`，2 笔，`2963e97..15922ea`）：

- `9ac6c4a` `[agent:docver-b3] docs(waf): 同步 README/CONTRIBUTING 的 dist 版本至 info.json.version`
- `15922ea` `[agent:fix-waf-a1] fix(tests/e2e): TestMain 仅在选中本包用例时拉起 netns，修 A1 误触发 unshare`

## 3. 命令形态与退出码

```
origin:  cp ~/.git-credentials /tmp/kc-tail-credentials && chmod 600 /tmp/kc-tail-credentials
         GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
           GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
           GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-tail-credentials' \
           timeout 300 git -C <repo> push https://gitea.iouf.cn/kore-pl/<repo>.git <HEAD>:<branch>
github:  GIT_TERMINAL_PROMPT=0 timeout 300 git -C <repo> -c credential.helper='!gh auth git-credential' \
           push https://github.com/kore-pl/<repo>.git <HEAD>:<branch>
gitee:   GIT_TERMINAL_PROMPT=0 timeout 900 git -C <repo> -c credential.helper= \
           -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' \
           push https://gitee.com/pengtang1024/<repo>.git <HEAD>:<branch>
```

- 6 次 push 全部 `EXIT=0`：
  - `kore` origin `ba75f9e..decf7ba main` / github `ba75f9e..decf7ba main` / gitee `ba75f9e..decf7ba main`
  - `kore-plugin-waf` origin `2963e97..15922ea develop` / github `2963e97..15922ea develop` / gitee `2963e97..15922ea develop`
- `/tmp/kc-tail-credentials` 同一次 shell 内创建、600 权限、结束即删；未改仓库或全局配置、未打印凭据。
- 每次 push 后立即执行同口径 `git ls-remote <url> refs/heads/<branch>`，结果见 §1。

## 4. 失败项

无（6/6 一次成功，无超时、无重试、无 WARN）。
