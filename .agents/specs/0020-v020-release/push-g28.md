> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全链发布
# kore v0.2.0 全链发布 · push-g28 执行报告（G-28 补拍 6 提交三端推送）

> 执行者：`push-g28` · 依据：`PUSH_RULES.md`、`kore/AGENTS.md` §3/§6
> 写域：`kore` 远端 `main`（origin → github → gitee）+ 本报告及 `0018-frontend-solidjs/push-report.md` 追加
> 边界：未 commit、未 git add、未改源码/仓库或全局 git 配置/运行态；未推 tag、未 force、未 `--all` / `--tags`、未 rebase、未打印凭据。
> 本报告与通用报告追加均未提交（由 lead 统一提交）。

## 0. 结论

**6 笔已验证提交一次性三端推送全绿**，逐端 `git ls-remote refs/heads/main` == 本地 HEAD `db1ffa711e6bf9843afaecab426d15ac6e97a90b`。

推送前基线：`76721e9`（三端 `refs/heads/main` 均为该 sha，快进 6 提交，无分叉）：

```
db1ffa7 [agent:lead] docs(agents): G-28 v0.2.0 批次2 双端证据（7 仓 14 张，真实 MariaDB/PostgreSQL 数据）
b2f90d8 [agent:lead] docs(agents): G-28 v0.2.0 批次1 双端证据（7 仓 14 张，定位首访 invoke 缺陷）
3d29d3b [agent:lead] docs(agents): b4 报告未入库日志/目录链接降级为行内代码（docs-check 5 pass/0 fail）
f494138 [agent:lead] docs(agents): G-28 v0.2.0 批次4 双端证据（panel-web/panel-desktop/service/site/ssl/sysconfig/terminal，14 张）
9ce11e1 [agent:lead] docs(agents): G-28 v0.2.0 批次3 双端证据（7 仓 14 张；G-30 安全修正排除 VM 临时私钥）
3dd7abe [agent:lead] docs(agents): P1-P5 六笔提交三端推送核对表（76721e9）
```

## 1. 三端推送与核对

| 端 | 推送方式 | 推送输出 | PUSH EXIT | `ls-remote refs/heads/main` | LS EXIT | 核对 |
| --- | --- | --- | --- | --- | --- | --- |
| origin（Gitea，权威源先行） | HTTPS + `/tmp` 临时凭证副本（同一次 shell 内创建 / 600 / 删除）+ `GIT_CONFIG_COUNT` 临时覆盖 helper | `76721e9..db1ffa7  HEAD -> main` | 0 | `db1ffa711e6bf9843afaecab426d15ac6e97a90b` | 0 | ✓ |
| github | `git -c credential.helper='!gh auth git-credential'` + HTTPS | `76721e9..db1ffa7  HEAD -> main` | 0 | `db1ffa711e6bf9843afaecab426d15ac6e97a90b` | 0 | ✓ |
| gitee | `git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets'` + HTTPS（900s 超时，未超时） | `76721e9..db1ffa7  HEAD -> main` | 0 | `db1ffa711e6bf9843afaecab426d15ac6e97a90b` | 0 | ✓ |

收尾复核命令与结果：

```
$ git rev-parse HEAD
db1ffa711e6bf9843afaecab426d15ac6e97a90b
$ git ls-remote origin refs/heads/main
db1ffa711e6bf9843afaecab426d15ac6e97a90b	refs/heads/main
$ git -c credential.helper='!gh auth git-credential' ls-remote https://github.com/kore-pl/kore.git refs/heads/main
db1ffa711e6bf9843afaecab426d15ac6e97a90b	refs/heads/main
$ git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main
db1ffa711e6bf9843afaecab426d15ac6e97a90b	refs/heads/main
$ git tag --points-at HEAD
（空，未推 tag）
```

工作树原有未提交/未跟踪改动未进入推送，其中并发 `fix-firstvisit` 卡对 `web/src/views/appdeploy/useAppDeploy.ts`、`web/src/views/runtimes/{controller.ts,index.tsx}` 的未提交改动保持原样；`git config --get-regexp '^credential\.'` 与推送前一致（未改配置）。
