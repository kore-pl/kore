# G-15 顺序收口发版验证报告（round23）

- 执行：g15-tags 子 agent（lead 派发）
- 时间：2026-12-12（Asia/Shanghai）
- 范围：kore VERSION bump 推送 → site v0.12.0 tag → backup v0.7.1 tag
- 授权：用户已授权自动发版、一批推完；不 force push、不改旧 tag、只推 origin（Gitea 权威源），github/gitee 留后续一批补

## 结论

三步顺序收口全部完成：kore origin/main 已推进到 4d41c71（0/0）；site v0.12.0、backup v0.7.1 两个 annotated tag 已推 origin 且 peeled 指向正确提交；运行态未受影响（/-/healthz 200、MainPID 2469315 未变）。

## 前置只读复核

### kore
- 命令：git rev-parse HEAD / git log -1 --format=%s / git rev-parse origin/main / git tag -l v0.1.19
- 原文：HEAD=4d41c7129a98bbfde7e2f7c852bea2fa546df6ac；subject=[agent:kore-v0119-release] chore(release): 版本 0.1.18 → 0.1.19；origin/main=871207f2cdc046ec1d490038e30318c22ead07b0；tag=v0.1.19
- 命令：git merge-base --is-ancestor origin/main HEAD → exit=0
- 命令：git rev-list --count origin/main..HEAD → 1；git rev-list --count HEAD..origin/main → 0（FF，领先 1、落后 0）
- origin=https://gitea.iouf.cn/kore-pl/kore.git（另配 gitea/gitee/github 远端，本次均不推）

### kore-plugin-site
- 命令：git rev-parse HEAD / git branch --show-current / git rev-parse origin/develop / git status --short / git tag -l v0.12.0
- 原文：HEAD=be1857c5c378484c3b83a5ccf19384bd7b7dd800，branch=develop，origin/develop 同值，工作区干净，无 v0.12.0 tag
- 命令：git show HEAD:info.json | grep -n dir_provision → 77:      "dir_provision": {
- 命令：git log -1 --format=%s → [agent:r3-commit] feat(site): 受控目录预置声明与默认根动态化（ADR-0079 R3，0.12.0）

### kore-plugin-backup
- 原文：HEAD=e7755a8601120f8ee92ed901afbfae26439f036f，branch=main，origin/main 同值，工作区干净，无 v0.7.1 tag
- 命令：git log -1 --format=%s → [agent:r4-commit] feat(backup): 安装内 sites 加入备份白名单（ADR-0079 R4，0.7.1）

## 步骤① kore push origin main

- 命令：cd kore && git push origin main
- 退出码：0（工具未报 [exit code]，推送结果行确认成功）
- 原文（stderr 告警 + stdout）：
  fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
  To https://gitea.iouf.cn/kore-pl/kore.git
     871207f..4d41c71  main -> main
- 说明：stderr 为 credential store 锁只读告警，非致命；推送成功。未带 tag、未 force、未 --all。
- 复核命令：git ls-remote origin refs/heads/main → 4d41c7129a98bbfde7e2f7c852bea2fa546df6ac refs/heads/main
- 复核：本地 origin/main=4d41c71，HEAD=4d41c71，git rev-list --left-right --count origin/main...HEAD → 0 0

## 步骤② site v0.12.0 tag

- 命令：cd kore-plugin-site && git tag -a v0.12.0 be1857c -m 'site v0.12.0: 受控目录预置声明与默认根动态化（ADR-0079 R3）'
- 退出码：0（输出 exit=0）
- 本地校验原文：
  git cat-file -t v0.12.0 → tag
  git rev-parse v0.12.0^{} → be1857c5c378484c3b83a5ccf19384bd7b7dd800
  git ls-tree --name-only v0.12.0 -- info.json → info.json
  git show v0.12.0:info.json | grep -n dir_provision → 77:      "dir_provision": {
- 命令：git push origin v0.12.0（只此 tag）
- 退出码：0
- 原文：
  fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
  To https://gitea.iouf.cn/kore-pl/kore-plugin-site.git
   * [new tag]         v0.12.0 -> v0.12.0
- 复核：git ls-remote origin refs/tags/v0.12.0 → 08560dad734008246119baa44d3cac555b641b21 refs/tags/v0.12.0
- 复核：git ls-remote origin refs/tags/v0.12.0^{} → be1857c5c378484c3b83a5ccf19384bd7b7dd800 refs/tags/v0.12.0^{}

## 步骤③ backup v0.7.1 tag

- 命令：cd kore-plugin-backup && git tag -a v0.7.1 e7755a8 -m 'backup v0.7.1: 安装内 sites 加入备份白名单（ADR-0079 R4）'
- 退出码：0（输出 exit=0）
- 本地校验原文：
  git cat-file -t v0.7.1 → tag
  git rev-parse v0.7.1^{} → e7755a8601120f8ee92ed901afbfae26439f036f
- 命令：git push origin v0.7.1（只此 tag）
- 退出码：0
- 原文：
  fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
  To https://gitea.iouf.cn/kore-pl/kore-plugin-backup.git
   * [new tag]         v0.7.1 -> v0.7.1
- 复核：git ls-remote origin refs/tags/v0.7.1 → 476b9c799e3dd0d1c84a66b2a63053cff4068cb1 refs/tags/v0.7.1
- 复核：git ls-remote origin refs/tags/v0.7.1^{} → e7755a8601120f8ee92ed901afbfae26439f036f refs/tags/v0.7.1^{}

## 三端指针与 tag peeled

| 仓 | 远端 | ref | 值 | peeled |
| --- | --- | --- | --- | --- |
| kore | origin(Gitea) | refs/heads/main | 4d41c7129a98bbfde7e2f7c852bea2fa546df6ac | — |
| kore | origin | refs/tags/v0.1.19（前置已推） | — | 871207f2cdc046ec1d490038e30318c22ead07b0 |
| site | origin(Gitea) | refs/tags/v0.12.0 | 08560dad734008246119baa44d3cac555b641b21 | be1857c5c378484c3b83a5ccf19384bd7b7dd800 |
| backup | origin(Gitea) | refs/tags/v0.7.1 | 476b9c799e3dd0d1c84a66b2a63053cff4068cb1 | e7755a8601120f8ee92ed901afbfae26439f036f |

## 未推 github/gitee 说明

三个仓都配置了 github/gitee 远端（ADR-0024 镜像）。本次所有推送命令都显式指定 origin（https://gitea.iouf.cn/...），推送原文中的目标 URL 均为 Gitea，未对 github/gitee 执行任何 push，也未使用 --all。镜像留后续一批补。
尝试用 git ls-remote 读取镜像指针作旁证时受只读文件系统限制（ssh-mux 无法 bind 到 /home/pt/.cache/ssh-mux/...、/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf 权限错误，exit 128），属环境限制，不影响本次只推 origin 的结论。

## 运行态复核

- 命令：curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/-/healthz → 200
- body：status=ok，invoke_budget=16 MiB（readonly 提示，无异常）
- 注意：正确探活路径是 /-/healthz（带 - 前缀）；早期误探 /healthz 返回 404 属路径写错，非服务异常，已用正确路径复测 200。
- 命令：systemctl show kore.service -p MainPID -p ActiveState -p SubState → ActiveState=active，SubState=running，MainPID=2469315（未变）
- 未碰源码与运行态：未重启服务、未改配置、未切分支或改工作区内容。

## 完成判据

- [x] kore origin/main=4d41c71（ls-remote 确认，0/0）
- [x] site v0.12.0 tag 推 origin，peeled=be1857c
- [x] backup v0.7.1 tag 推 origin，peeled=e7755a8
- [x] 报告落盘 kore/.agents/verify/g15-tags-round23.md

## G-15 变更集登记状态（供 lead 收口）

- 项目门禁 G-15 要求跨仓库改动在 `.agents/BOARD.md` §5 登记变更集（含各仓 commit/tag 与合并顺序）。本子任务写域仅本报告文件，未改 BOARD.md。
- 复核命令：`grep -o 'CS-[0-9A-Za-z-]*' .agents/BOARD.md | sort -u` → 最新为 `CS-20261212-01`（竞品迁入移除：kore @ 374a95d / site @ 54db0bb / cron @ 68ea765，均未 push），与本批 0.1.19 / 0.12.0 / 0.7.1 无关；本批尚无变更集行。
- 建议 lead / scribe 补登一行：`kore` @ `4d41c71`（VERSION 0.1.19，已推 origin/main）→ `kore-plugin-site` @ `be1857c` / tag `v0.12.0`（已推）→ `kore-plugin-backup` @ `e7755a8` / tag `v0.7.1`（已推）；合并顺序 kore 先行、插件后行；无协议破坏性变更（site 的 `requires_kore>=0.1.19` 与新 kore 版本匹配）。
