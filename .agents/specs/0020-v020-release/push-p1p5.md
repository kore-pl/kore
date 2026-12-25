> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全链发布
# kore v0.2.0 全链发布 · push-p1p5 执行报告（kore 主仓 6 提交单批三端推送）

> 执行者：`push-p1p5` · 依据：`PUSH_RULES.md`、`kore/AGENTS.md` §3/§6
> 写域：`kore` 远端 `main`（origin → github → gitee）+ 本报告及 `0018-frontend-solidjs/push-report.md` 追加
> 边界：未 commit、未改源码/仓库或全局 git 配置/运行态；未推 tag、未 force、未 `--all` / `--tags`、未 rebase、未打印凭据。
> 本报告与通用报告追加均未提交（由 lead 统一提交）。

## 0. 结论

**6 笔已验证提交一次性三端推送全绿**，逐端 `git ls-remote refs/heads/main` == 本地 HEAD `76721e9163a1b95552e003600888d4db554199a5`。

推送前基线：`4033452^` = `c0e478624496db7c74a3bab7884cf56ec922a064`，三端 `refs/heads/main` 均为该 sha（快进 6 提交，无分叉）：

```
4033452 [agent:lead] docs(agents): 提交 v0.2.0 29 仓能力覆盖与缺口盘点（479 方法 / Top 5 缺口）
de805e4 [agent:lead] docs(agents): P1 索引 4 仓 requires_kore 下界对齐与重签报告
be7dd7e [agent:p2-contract-fix] docs(spec): 纠偏 panel.ui.v1 契约 15 条虚假 invoke 声明并补 PUT security/tokens/{id}
de64b2f [agent:p5-doc-drift] docs: 收敛 v0.2.0 文档口径 16 条漂移（29 仓 / 84 端点 / 479 方法）
868c583 [agent:lead] docs(web): sites/types.ts 注释 invoke ssl.list 由 GET 更正为 POST（0021 P5 #16）
76721e9 [agent:p4-front-wiring] feat(web): 补接 container 11 方法与 service 6 写动词（P4）
```

## 1. 三端推送与核对

| 端 | 推送方式 | 推送输出 | PUSH EXIT | `ls-remote refs/heads/main` | 核对 |
| --- | --- | --- | --- | --- | --- |
| origin（Gitea，权威源先行） | HTTPS + `/tmp` 临时凭证副本（同一次 shell 内创建 / 600 / 删除）+ `GIT_CONFIG_COUNT` 临时覆盖 helper | `c0e4786..76721e9  HEAD -> main` | 0 | `76721e9163a1b95552e003600888d4db554199a5` | ✓ |
| github | `git -c credential.helper='!gh auth git-credential'` + HTTPS | `c0e4786..76721e9  HEAD -> main` | 0 | `76721e9163a1b95552e003600888d4db554199a5` | ✓ |
| gitee | `git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets'` + HTTPS | `c0e4786..76721e9  HEAD -> main` | 0 | `76721e9163a1b95552e003600888d4db554199a5` | ✓ |

复核命令（收尾一次，逐端输出同上）：

```
$ git rev-parse HEAD
76721e9163a1b95552e003600888d4db554199a5
$ git ls-remote origin refs/heads/main
76721e9163a1b95552e003600888d4db554199a5	refs/heads/main
$ git -c credential.helper='!gh auth git-credential' ls-remote https://github.com/kore-pl/kore.git refs/heads/main
76721e9163a1b95552e003600888d4db554199a5	refs/heads/main
$ git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main
76721e9163a1b95552e003600888d4db554199a5	refs/heads/main
$ git tag --points-at HEAD
（空，未推 tag）
```

工作树原有未提交/未跟踪改动未进入推送；`git config --get-regexp '^credential\.'` 与推送前一致（未改配置）。
