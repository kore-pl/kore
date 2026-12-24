# kore v0.2.0 全链发布 · 统一推送规则
> 里程碑: M5 · v0.2.0 全链发布

> 状态: 生效 · 用户 2026-12-24 明确授权「提交，推送，发布新版本」并拍板「继续 0.2.0，联动 29 仓抬上界」
> 推送顺序：Gitea（origin，权威源）先行 → github → gitee（镜像失败只 WARN，不阻塞权威源，ADR-0024 决策 B）。

## 凭据与方式（已在本会话验证成功，不重复试错）

- **origin（Gitea, HTTPS）**：`GIT_TERMINAL_PROMPT=0` + 环境变量临时覆盖 credential helper 到 `/tmp` 临时凭证副本（同一次 shell 内创建/600/删除），不改仓库或全局配置、不打印凭据。参考 push-report.md。
- **github（HTTPS）**：`GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' push https://github.com/kore-pl/<repo>.git ...`（gh 已登录 pengtang1024）。SSH 在沙箱不可用，勿用。
- **gitee（HTTPS）**：`GIT_TERMINAL_PROMPT=0 git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' push https://gitee.com/pengtang1024/<repo>.git ...`（可给 900s 超时；超时先 `ls-remote` 复核是否已生效，不盲目重试）。
- **绝不** force push、--all、--tags、rebase、改配置、打印凭据、碰运行态。

## 插件仓步骤（每个仓库）

1. 读取本地 `info.json.version`、当前分支 `b`、`git describe --tags --exact-match HEAD`（应为 `v<version>`）、dist 文件 `dist/<id>-<version>.tar.gz` 与 `.sha256`。
2. 若 dist 缺失：在临时 Ubuntu VM 内对该 tag 做 `git archive v<ver>` 并 `make dist`，把产物回拷宿主 `dist/`（不 git add），核对 sha256 与 batch*.md 报告一致。
3. origin：`git push origin HEAD:<b> refs/tags/v<ver>`，复核 `git ls-remote origin refs/heads/<b> refs/tags/v<ver> refs/tags/v<ver>^{}` 等于本地 HEAD 与 peeled sha。
4. github：同法推 `HEAD:<b>` 与 tag，复核远端。
5. gitee：同法推一次（长超时），复核；超时且远端已生效视为成功，否则记 WARN 待办。
6. GitHub Release：`gh release create v<ver> dist/<id>-<ver>.tar.gz dist/<id>-<ver>.tar.gz.sha256 --title "<id> v<ver>" --notes "kore v0.2.0 兼容更新：requires_kore 上界抬至 <0.3.0"`（若 release 已存在则 `gh release upload v<ver> ... --clobber`）；复核 `gh release view v<ver>` 资产列表 + `curl -sSL -o /dev/null -w '%{http_code}'` 下载链接 200 且 sha 与索引一致。
7. Gitea / Gitee release：缺 token 时如实记录跳过，不硬造凭据。

## 记录

每路写报告 `kore/.agents/specs/0020-v020-release/push-<N>.md`（含每仓三端 main/tag sha 核对、Release 资产、失败项），并追加通用 `kore/.agents/specs/0018-frontend-solidjs/push-report.md`。不提交（由 lead 统一提交报告）。
