# pkg/pluginapi v0.6.3 annotated tag — round23（G-15 五步顺序第 1 步）

- 时间：2026-12-12 16:31–16:33 +08:00（Asia/Shanghai）
- 执行：子 agent sdk-tag-v063；用户已授权自动发版、一批推完、不 force push、不改旧 tag
- 仓库：`kore/`（真实 git 仓），权威源 `origin = https://gitea.iouf.cn/kore-pl/kore.git`
- 依据：ADR-0079 §5 / G-15 五步顺序第 1 步；按 ADR-0024 权威源 origin 先推
- 边界：tag 钉 sha `e2723ca`（非 HEAD）；只推这一个 tag、一次；无 `--force`、无 `--all`、不带 `main`；未改旧 tag、未动 `pkg/pluginapi` 源码、未碰运行态、未推 github/gitee、未打印凭据。

## 一、前置复核（命令 + 退出码 + 原文）

### 1. `git status -sb`  [exit=0]

```
## main...origin/main
 M .agents/LOG/DECISIONS.md
 M web/shell.js
?? .agents/.agents/
?? .agents/specs/0013-status-combined-size-fix/
?? .agents/specs/0014-local-uninstall/
?? .agents/specs/0015-leftover-cleanup/
（其余约 90 条为无关的 .agents/verify/*.md、截图、config/、data/、docs/ 等未跟踪证据与产物，与本 SDK tag 无关；完整原文可由 `git status -sb` 原样重跑获得）
```

### 1b. `git tag -l 'pkg/pluginapi/v0.6.3'`  [exit=0]

```
（空输出 → v0.6.3 未占用）
```

现有 SDK tag（只读枚举）：`v0.1.0 … v0.6.2`，最新为 `pkg/pluginapi/v0.6.2`，v0.6.3 不存在。

### 1c. `git rev-parse e2723ca`  [exit=0]

```
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b
```

### 1d. HEAD / origin/main  [exit=0]

```
871207f2cdc046ec1d490038e30318c22ead07b0   (HEAD)
871207f2cdc046ec1d490038e30318c22ead07b0   (refs/remotes/origin/main)
```

### 1e. `git status --porcelain -- pkg/pluginapi/`  [exit=0]

```
（空输出 → SDK 工作树干净）
```

### 1f. R1 提交内容确认  [exit=0]

```
e2723ca [agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）
 .agents/verify/site-root-r1-sdk-round23.md | 209 ++++++++++++++++++++++++
 pkg/pluginapi/rootaction.go                | 137 +++++++++++++++-
 pkg/pluginapi/rootdirprovision_test.go     | 252 +++++++++++++++++++++++++++++
 3 files changed, 597 insertions(+), 1 deletion(-)

e2723ca:pkg/pluginapi/rootaction.go:80:type DirProvision struct {
e2723ca:pkg/pluginapi/rootaction.go:96:	DirProvisionTargetTemplate = "<install>/sites/<domain>"
e2723ca:pkg/pluginapi/rootaction.go:450:func ValidateDirProvision(decl *DirProvision) error {
e2723ca:pkg/pluginapi/rootaction.go:486:func ValidateDirProvisionDomain(domain string) error {
```

判定：R1 SDK 新符号在 e2723ca 中齐备，SDK 工作树干净，v0.6.3 未占用，HEAD=origin/main=871207f。

## 二、祖先确认（第 2 步）

`git merge-base --is-ancestor e2723ca HEAD`  [exit=0]


```
（无输出，exit 0 → e2723ca 是 HEAD 的祖先，可安全钉 tag）
```

## 三、创建 annotated tag（第 3 步）

签名配置（只读）：`tag.gpgSign=true`、`gpg.format=ssh`、`user.signingkey=/home/pt/.ssh/id_ed25519_github_docker_panel.pub`（仅文件名，非凭据）。

命令：
```
git tag -a pkg/pluginapi/v0.6.3 e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b -m 'pluginapi v0.6.3: 新增受控目录预置声明 dir_provision（ADR-0079 R1）'
```

退出码：**0**（无 stdout/stderr，成功）

## 四、tag 校验（第 4–5 步）

### 4a. `git cat-file -t pkg/pluginapi/v0.6.3`  [exit=0]
```
tag
```
→ annotated tag（非 lightweight）。

### 4b. `git rev-parse 'pkg/pluginapi/v0.6.3^{}'`  [exit=0]
```
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b
```
→ peeled sha == R1 提交，tag 钉在 e2723ca 而非 HEAD。

### 4c. tag 对象 sha  [exit=0]
```
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992
```

### 4d. `git tag -n99 -l 'pkg/pluginapi/v0.6.3'`  [exit=0]
```
pkg/pluginapi/v0.6.3 pluginapi v0.6.3: 新增受控目录预置声明 dir_provision（ADR-0079 R1）
```

### 4e. `git show --no-patch --show-signature pkg/pluginapi/v0.6.3`  [exit=0]
```
tag pkg/pluginapi/v0.6.3
Tagger: pengtang1024 <pengtang1024@qq.com>
Date:   Sat Dec 12 16:31:49 2026 +0800

pluginapi v0.6.3: 新增受控目录预置声明 dir_provision（ADR-0079 R1）
-----BEGIN SSH SIGNATURE-----
U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgycgojG0LJ7051LMNw/1jGaiHkT
w4N0fuVVjw641hgRAAAAADZ2l0AAAAAAAAAAZzaGE1MTIAAABTAAAAC3NzaC1lZDI1NTE5
AAAAQBA53kd1rAXi64EpIh6OagW69s4PZ5PcH/LeNbAAkyQAupyY47dYd7pJa/O3ni9Exq
68BWVfrO5mCshg1nipBQs=
-----END SSH SIGNATURE-----

commit e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b
Author: pengtang1024 <pengtang1024@qq.com>
Date:   Sat Dec 12 16:25:49 2026 +0800

    [agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）
```
→ tag 带 SSH 签名（公钥签名数据，非凭据）。`git cat-file -p` 原始对象头亦确认 `object e2723ca...` / `type commit` / `tag pkg/pluginapi/v0.6.3`。

### 5. `git ls-tree -r --name-only pkg/pluginapi/v0.6.3 -- pkg/pluginapi/ | grep -E 'rootaction\.go|rootdirprovision_test\.go'`  [grep exit=0]
```
pkg/pluginapi/rootaction.go
pkg/pluginapi/rootdirprovision_test.go
```
→ tag 点 R1 SDK 源码与测试文件均在，内容完整。

## 五、推送（第 6 步，仅此 tag，一次）

命令：`git push origin refs/tags/pkg/pluginapi/v0.6.3`（无 `--force`、无 `--all`、不带 `main`）

退出码：**0**

原文（经脱敏过滤输出，无任何凭据）：
```
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
To https://gitea.iouf.cn/kore-pl/kore.git
 * [new tag]         pkg/pluginapi/v0.6.3 -> pkg/pluginapi/v0.6.3
```

说明：凭证存储锁告警为非致命告警（与既往 push 同），推送本体成功 `* [new tag] pkg/pluginapi/v0.6.3 -> pkg/pluginapi/v0.6.3`；未重试、未换方式绕过、未强推。

## 六、回读（第 7 步）

### 7a. `git ls-remote origin refs/tags/pkg/pluginapi/v0.6.3`  [exit=0]
```
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992	refs/tags/pkg/pluginapi/v0.6.3
```

精确 ref 查询不返回 peeled 行，补查：

### 7b. `git ls-remote --tags origin 'refs/tags/pkg/pluginapi/v0.6.3*'`  [exit=0]
```
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992	refs/tags/pkg/pluginapi/v0.6.3
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b	refs/tags/pkg/pluginapi/v0.6.3^{}
```

### 7c. `git ls-remote origin 'refs/tags/pkg/pluginapi/v0.6.3^{}'`  [exit=0]
```
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b	refs/tags/pkg/pluginapi/v0.6.3^{}
```

判定：远端 tag 对象 sha `3d8f98d9…` 与 peeled `e2723caf…` 均与本地一致，annotated tag 已落 origin。

### 7d. 本地对照  [exit=0]
```
refs/tags/pkg/pluginapi/v0.6.3   = 3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992
pkg/pluginapi/v0.6.3^{}           = e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b
```

## 七、状态与运行态复核（第 8 步）

### 8a. `git rev-parse refs/remotes/origin/main HEAD`  [exit=0]
```
871207f2cdc046ec1d490038e30318c22ead07b0
871207f2cdc046ec1d490038e30318c22ead07b0
```

### 8b. `git rev-list --left-right --count origin/main...HEAD`  [exit=0]
```
0	0
```

### 8c. `git status --porcelain -- pkg/pluginapi/`  [exit=0]
```
（空输出 → SDK 工作树仍干净）
```

### 8d. `curl -s -o /dev/null -w 'http_code=%{http_code}\n' --max-time 5 http://127.0.0.1:8787/-/healthz`  [exit=0]
```
http_code=200
body: {"status":"ok","invoke_budget":"16 MiB",...}
```
说明：探针端点为 `/-/healthz`（其余 `/healthz` / `/api/healthz` / `/health` 均 404，`/api/v1/healthz` 401，属预期）。

### 8e. `./bin/kored status`  [exit=0]
```
配置: /home/pt/Work/GolandProjects/kore-pl/kore/config/config.yaml（存在）｜状态目录: /home/pt/Work/GolandProjects/kore-pl/kore/data
profile: portable
实例: 运行中（healthz 200 @ http://127.0.0.1:8787，state.db 持有者 pid=2469315）
```

### 8f. `systemctl show -p Id -p ActiveState -p MainPID kore.service`  [exit=0]
```
Id=kore.service
ActiveState=active
MainPID=2469315
```

判定：8787 `/-/healthz` 200；state.db 持有者 pid 与 systemd MainPID 均为 2469315，未变化；运行态未受影响。

说明：沙箱内 `ps -p 2469315` 退出 1 是因为 bash 运行在 bwrap `--unshare-pid` 命名空间，看不到宿主 PID；已用 systemd 与 `kored status` 两个宿主视角交叉确认。本轮**未改动任何主实例运行态配置**（`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 均未触碰）。

## 八、未推 github / gitee 的说明

本轮全会话只执行了 1 条 push 命令：`git push origin refs/tags/pkg/pluginapi/v0.6.3`。仓库虽配置 github / gitee 等镜像远端，但按 ADR-0024「权威源先推、镜像 tag 后续一批补」的口径，**本 tag 未推 github、未推 gitee**，也未对其做任何 tag 创建/修改/删除或刷屏推送；github/gitee 镜像 tag 留待后续一批统一补推。

## 九、完成判据核对

- [x] `pkg/pluginapi/v0.6.3` annotated（SSH 签名）tag 已推 origin，一次
- [x] tag 对象 sha `3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992`，peeled sha `e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b`（== e2723ca，本地/远端一致）
- [x] tag 点 `rootaction.go` + `rootdirprovision_test.go` 均在，内容完整
- [x] HEAD / origin/main 仍 871207f，0/0；8787 healthz 200；MainPID 2469315 不变
- [x] 未改旧 tag、未 force、未 --all、未动源码、未碰运行态、未推 github/gitee、未打印凭据
- [x] 报告落盘（本文件，工作树中为未跟踪证据）
