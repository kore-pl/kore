# site / backup 两插件仓检查点一批一次推送 origin（第 23 轮）— 验证报告

- 执行子 agent：`site-backup-push`（lead 派发）
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`（29 个独立 git 仓）
- 授权：用户已授权自动推送；一批推完；不 force push；不改旧 tag；不刷屏。
- 证据口径：以下命令均在推送前／推送后实时执行，命令、退出码与原文按当时输出逐字记录；工作目录在每节标题注明。
- 结论：**成功**。site `origin/develop = be1857c5c378484c3b83a5ccf19384bd7b7dd800`，backup `origin/main = e7755a8601120f8ee92ed901afbfae26439f036f`，两仓均 `0 0`，运行态 healthz 200，报告落盘。

## 一、kore-plugin-site

- 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-site`
- 当前分支：`develop`（无 upstream）；origin：`https://gitea.iouf.cn/kore-pl/kore-plugin-site.git`

### 1.1 前置检查

命令：
```bash
git status -sb
```
退出码：`0`
原文：
```text
## develop
```
判定：工作树干净，无落后、无意外提交。PASS

命令：
```bash
git log --oneline origin/develop..HEAD
```
退出码：`0`
原文：
```text
be1857c [agent:r3-commit] feat(site): 受控目录预置声明与默认根动态化（ADR-0079 R3，0.12.0）
54db0bb [agent:imp-site] refactor(import): 移除竞品迁入解析方法（对标≠替代）
```
判定：仅 2 条预期提交，并发轨道 `54db0bb` 与 R3 提交一并 FF 推送。PASS

命令：
```bash
git rev-list --left-right --count origin/develop...HEAD
```
退出码：`0`
原文：
```text
0	2
```
判定：`0 2`，领先 2、落后 0。PASS

命令：
```bash
git rev-parse HEAD
```
退出码：`0`
原文：
```text
be1857c5c378484c3b83a5ccf19384bd7b7dd800
```

命令：
```bash
git remote -v
```
退出码：`0`
原文：
```text
gitee	https://gitee.com/pengtang1024/kore-plugin-site.git (fetch)
gitee	https://gitee.com/pengtang1024/kore-plugin-site.git (push)
github	https://github.com/kore-pl/kore-plugin-site.git (fetch)
github	https://github.com/kore-pl/kore-plugin-site.git (push)
origin	https://gitea.iouf.cn/kore-pl/kore-plugin-site.git (fetch)
origin	https://gitea.iouf.cn/kore-pl/kore-plugin-site.git (push)
```
判定：origin 指向 Gitea 权威源；github/gitee 本批不动。PASS

### 1.2 FF 检查

命令：
```bash
git merge-base --is-ancestor origin/develop HEAD
```
退出码：`0`
原文：（无输出）
判定：`origin/develop`（`39c40b1`）是 HEAD 的祖先，可快进；无需强推。PASS

### 1.3 推送

**过程如实记录（未隐瞒）**：第一次直接执行 `git push origin develop` 在 harness 120s 上限处被截断，**未返回任何 git 原文与退出码**。随后只读核验确认该次未落地：

命令：
```bash
git rev-parse origin/develop
```
退出码：`0`；原文：
```text
39c40b10188287eb9a7b1d02704d3209be4c6b10
```

命令：
```bash
git reflog show origin/develop -3
```
退出码：`0`；原文：
```text
39c40b1 refs/remotes/origin/develop@{0}: update by push
0f7447b refs/remotes/origin/develop@{1}: update by push
3f6f1f1 refs/remotes/origin/develop@{2}: fetch origin: fast-forward
```
判定：`origin/develop` 仍为 `39c40b1`，reflog 的 `update by push` 是更早一轮遗留，非本次写入。该次属**观测被截断、无 git 失败原文可贴**，不是 git 失败后重试。

诊断（只读）：
```bash
git config --get credential.helper   # store；另有 !/home/pt/.local/bin/git-credential-secrets
curl -sS -o /dev/null -w 'HTTP=%{http_code} time=%{time_total}' --max-time 10 https://gitea.iouf.cn/
ps -ef | grep -E '[g]it (push|remote-https|credential)|[g]it-credential'
```
原文：`HTTP=200 time=0.070732`；无残留 git/credential 进程。结论：网络正常，挂起发生在凭证/等待环节。

实际推送（显式 90s 上限 + 禁交互提示，以便拿到原文）：
```bash
timeout --signal=TERM 90s env GIT_TERMINAL_PROMPT=0 git push origin develop 2>&1
```
退出码：`0`
原文：
```text
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
remote: 
remote: Create a new pull request for 'develop':        
remote:   https://gitea.iouf.cn/kore-pl/kore-plugin-site/pulls/new/develop        
remote: 
To https://gitea.iouf.cn/kore-pl/kore-plugin-site.git
   39c40b1..be1857c  develop -> develop
```
判定：`fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统` 为已知的**非致命凭证锁告警**（任务卡已明示可忽略）；推送退出码 0、远端指针 `39c40b1..be1857c`。单次推送完成，无 tag、无 `--all`、无 `--force`。PASS

### 1.4 推后核验

命令：
```bash
git status -sb
```
退出码：`0`；原文：
```text
## develop
```
无领先／落后标记。PASS

命令：
```bash
git rev-list --left-right --count origin/develop...HEAD
```
退出码：`0`；原文：
```text
0	0
```
判定：`0 0`。PASS

命令：
```bash
git rev-parse HEAD
```
退出码：`0`；原文：
```text
be1857c5c378484c3b83a5ccf19384bd7b7dd800
```

命令：
```bash
timeout --signal=TERM 30s git ls-remote origin refs/heads/develop
```
退出码：`0`；原文：
```text
be1857c5c378484c3b83a5ccf19384bd7b7dd800	refs/heads/develop
```
判定：远端 `refs/heads/develop` == 本地 HEAD == `be1857c...`。PASS

## 二、kore-plugin-backup

- 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-backup`
- 当前分支：`main`（upstream=`origin/main`）；origin：`https://gitea.iouf.cn/kore-pl/kore-plugin-backup.git`

### 2.1 前置检查

命令：
```bash
git status -sb
```
退出码：`0`
原文：
```text
## main...origin/main [领先 1]
```
判定：仅领先 1，无落后。PASS

命令：
```bash
git log --oneline origin/main..HEAD
```
退出码：`0`
原文：
```text
e7755a8 [agent:r4-commit] feat(backup): 安装内 sites 加入备份白名单（ADR-0079 R4，0.7.1）
```
判定：仅 1 条预期提交。PASS

命令：
```bash
git rev-list --left-right --count origin/main...HEAD
```
退出码：`0`
原文：
```text
0	1
```
判定：`0 1`。PASS

命令：
```bash
git rev-parse HEAD
```
退出码：`0`
原文：
```text
e7755a8601120f8ee92ed901afbfae26439f036f
```

命令：
```bash
git remote -v
```
退出码：`0`
原文：
```text
gitee	git@gitee.com:pengtang1024/kore-plugin-backup.git (fetch)
gitee	git@gitee.com:pengtang1024/kore-plugin-backup.git (push)
github	git@github.com:kore-pl/kore-plugin-backup.git (fetch)
github	git@github.com:kore-pl/kore-plugin-backup.git (push)
origin	https://gitea.iouf.cn/kore-pl/kore-plugin-backup.git (fetch)
origin	https://gitea.iouf.cn/kore-pl/kore-plugin-backup.git (push)
```
判定：origin 指向 Gitea 权威源；github/gitee 本批不动。PASS

### 2.2 FF 检查

命令：
```bash
git merge-base --is-ancestor origin/main HEAD
```
退出码：`0`
原文：（无输出）
判定：可快进；无需强推。PASS

### 2.3 推送

命令：
```bash
timeout --signal=TERM 90s env GIT_TERMINAL_PROMPT=0 git push origin main 2>&1
```
退出码：`0`
原文：
```text
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
To https://gitea.iouf.cn/kore-pl/kore-plugin-backup.git
   c9cd0c9..e7755a8  main -> main
```
判定：同样的非致命凭证锁告警；退出码 0、远端指针 `c9cd0c9..e7755a8`。单次推送完成，无 tag、无 `--all`、无 `--force`。PASS

### 2.4 推后核验

命令：
```bash
git status -sb
```
退出码：`0`；原文：
```text
## main...origin/main
```
无领先／落后标记。PASS

命令：
```bash
git rev-list --left-right --count origin/main...HEAD
```
退出码：`0`；原文：
```text
0	0
```
判定：`0 0`。PASS

命令：
```bash
git rev-parse HEAD
```
退出码：`0`；原文：
```text
e7755a8601120f8ee92ed901afbfae26439f036f
```

命令：
```bash
timeout --signal=TERM 30s git ls-remote origin refs/heads/main
```
退出码：`0`；原文：
```text
e7755a8601120f8ee92ed901afbfae26439f036f	refs/heads/main
```
判定：远端 `refs/heads/main` == 本地 HEAD == `e7755a8...`。PASS

## 三、dist 裁决记录（lead 已定，本轮只读复核）

- **backup 仓**：`dist/` 被 `.gitignore` 忽略，R4 产物 `dist/backup-0.7.1.tar.gz` 按既有口径**不入库**（未用 `git add -f` 强加）。复核证据：
  - `git -C kore-plugin-backup check-ignore -v dist/backup-0.7.1.tar.gz` → exit 0，原文 `.gitignore:2:/dist/	dist/backup-0.7.1.tar.gz`
  - `git -C kore-plugin-backup log --oneline -- dist/ | wc -l` → exit 0，原文 `0`
  - `git -C kore-plugin-backup ls-files dist/ | wc -l` → exit 0，原文 `0`
  - `ls -l .../dist/backup-0.7.1.tar.gz` → exit 0，原文 `-rw-r--r-- 1 pt pt 3081094 Dec 12 16:46 .../dist/backup-0.7.1.tar.gz`（磁盘产物有效，sha 见 r4 各自报告）
- **site 仓**：`dist/` 已由 r3-commit 用 `git add -f` 入库，属**既成事实**，不回退。复核证据：
  - `git -C kore-plugin-site ls-files dist/` → exit 0，原文：`dist/site-0.12.0.tar.gz`、`dist/site-0.12.0.tar.gz.sha256`
  - `git -C kore-plugin-site log --oneline -3 -- dist/` → exit 0，原文 `be1857c [agent:r3-commit] feat(site): ...（0.12.0）`
- 两仓 dist 口径不同，均**不回退历史**；本批未对 dist 做任何新增／删除／强加操作。

## 四、运行态与远端边界

命令：
```bash
curl -sS -o /dev/null -w 'HTTP:%{http_code}\n' --max-time 5 http://127.0.0.1:8787/-/healthz
```
退出码：`0`；原文：
```text
HTTP:200
```
body 原文：
```text
{"status":"ok","invoke_budget":"16 MiB","invoke_budget_source":"default(无 cgroup 限额，16 MiB)","memory_limit":"unknown","memory_advice":"未检测到 cgroup memory.max（无限额或不可读）：按默认/环境变量预算 16 MiB 运行，无额外内存限制建议"}
```
判定：healthz 200 不变，未触碰 `.kore-local*` / `bin/kored` / `kore.service`。
备注：`systemctl --user show kore.service -p MainPID -p ActiveState` 在本子 agent shell 下返回 `Failed to connect to user scope bus via local transport: 没有可用的数据`（exit 1），属 shell 环境总线不可达，不影响 healthz 判据。

- 本批**未推 github / gitee**（两仓 `git remote -v` 中二者均存在，但本次只执行 `git push origin <branch>` 各一次）。
- 本批**无 tag 推送**、无 `--all`、无 `--force`。

## 五、完成判据核对

| 判据 | 结果 | 证据 |
| --- | --- | --- |
| site `origin/develop = be1857c` | PASS | §1.4 ls-remote == `be1857c5c378484c3b83a5ccf19384bd7b7dd800` |
| backup `origin/main = e7755a8` | PASS | §2.4 ls-remote == `e7755a8601120f8ee92ed901afbfae26439f036f` |
| 两仓 `0 0` | PASS | §1.4 / §2.4 `rev-list --left-right --count` 均 `0	0` |
| 运行态 healthz 200 不变 | PASS | §四 `HTTP:200`，body `status: ok` |
| 报告落盘 | PASS | 本文件 `kore/.agents/verify/site-backup-batch-push-round23.md`（kore 仓未跟踪证据） |

**总判定：本批两仓推送全部成功，完成判据 5/5 满足。**
