# 0018 · 跨仓推送报告（cross-repo-push）

> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准
- 执行时间：2026-12-23 10:18–10:33 CST
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`，主仓 `kore/`
- 口径：`origin`（Gitea）为权威源先推；`github` / `gitee` 仅只读探测，可达才推；SDK tag 先核对 origin。

## 1. origin main 推送：成功

推送前基线：

```
$ git rev-parse HEAD
105e493f5e72a5eb6ea4aac98a9f6f530b94fa28
$ git ls-remote origin refs/heads/main
5c8e3ae3286fa9e8acbd9e67ac26ddddd4cfefc3	refs/heads/main
$ git rev-list --count origin/main..HEAD
16
```

过程：

- `git push origin main`（原样）：凭证存储在只读家目录下无法加锁
  （`fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统`），随后卡在 askpass 输入，
  180s 后转入后台并被终止（未改动任何配置或工作树）。
- 改用环境变量临时覆盖 `credential.helper`（不改仓库/全局配置），凭证文件用 `/tmp`
  临时副本（同一命令内创建、600 权限、结束后删除），并设 `GIT_TERMINAL_PROMPT=0`：

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials' \
    git push origin main
EXIT=0
To https://gitea.iouf.cn/kore-pl/kore.git
   5c8e3ae..105e493  main -> main
```

说明：其间两次带超时的尝试（90s / 45s）均 exit=124，原因是 16 个提交含约 30 MB
未压缩 blob（截图为主），仍处于打包/上传阶段，不是报错；最终后台一次完成。

推送后核对：

```
$ git rev-parse HEAD
105e493f5e72a5eb6ea4aac98a9f6f530b94fa28
$ git ls-remote origin refs/heads/main
105e493f5e72a5eb6ea4aac98a9f6f530b94fa28	refs/heads/main
```

→ 远端 sha == 本地 HEAD，一致。

## 2. github 镜像：跳过（不可达）

```
$ GIT_SSH_COMMAND='ssh -o ControlMaster=no -o ControlPath=/tmp/ssh-cm-%r@%h:%p -o BatchMode=yes' \
    git ls-remote github refs/heads/main
EXIT=128
stderr: Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf
        fatal: 无法读取远程仓库。
```

原因：沙箱内 `/etc/ssh/ssh_config` 与 `ssh_config.d/*` 显示为 `nobody:nogroup` 所有，
ssh 的所有权检查拒绝读取系统配置（`ls -l` 已确认）。既不是网络不可达，也不是此前的
ControlMaster socket 目录问题。按指令最多探测一次，未重试，未执行 push。

## 3. gitee 镜像：跳过（不可达）

同一命令对 `gitee`：`EXIT=128`，stderr 同上（同样的 ssh 配置所有权问题）。
按指令最多探测一次，未重试，未执行 push。

## 4. SDK tag `pkg/pluginapi/v0.6.3`：origin 已有

```
$ git ls-remote --tags origin | grep 'pluginapi/v0.6.3'
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992	refs/tags/pkg/pluginapi/v0.6.3
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b	refs/tags/pkg/pluginapi/v0.6.3^{}
$ git rev-parse --verify refs/tags/pkg/pluginapi/v0.6.3
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992
EXIT=0
```

origin 已有该 tag（annotated tag 对象 `3d8f98d`，peeled 指向 `e2723ca`），与本地一致。
github / gitee 不可达，未推送。

## 5. 其它 tag

未推送任何 tag：origin 已全有；镜像端 release tag 属发版动作，需用户另行授权。

## 6. 收尾核对

```
$ git ls-remote origin refs/heads/main
105e493f5e72a5eb6ea4aac98a9f6f530b94fa28	refs/heads/main
$ git status -sb | head -1
## main...origin/main
$ git status --porcelain | wc -l
185
```

- 工作树未提交改动仍在（185 项，含 `web/` 旧前端删除的已暂存改动、`.agents/BOARD.md`、
  `.agents/LOG/DECISIONS.md` 等）；均未提交，也未进入本次推送。
- 本轮未 force push、未 `--all` / `--tags`、未删除 tag、未改仓库配置、未 commit。

## 待办清单

1. github 镜像：在 ssh 配置可读、家目录可写的环境执行 `git push github main`。
2. gitee 镜像：同上执行 `git push gitee main`。
3. SDK tag 镜像（若对应远端缺该 tag）：
   `git push github refs/tags/pkg/pluginapi/v0.6.3`；
   `git push gitee refs/tags/pkg/pluginapi/v0.6.3`。
4. 旧前端删除改动仍待单独提交（本任务未处理，勿混入推送）。

---

## 第二批推送 · 2026-12-23 18:20（105e493 之后 19 个提交）

推送前基线：

```
$ git rev-parse HEAD
48166c74f96afecb502f31f755c645a5f2d3d07b
$ git ls-remote origin refs/heads/main
105e493f5e72a5eb6ea4aac98a9f6f530b94fa28	refs/heads/main
$ git rev-list --count origin/main..HEAD
19
```

推送命令（同上次成功方式：环境变量临时覆盖 credential helper + `/tmp` 临时凭证副本，
不改配置；凭证副本同命令内创建、600 权限、结束后删除）：

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials' \
    git push origin main
EXIT=0
To https://gitea.iouf.cn/kore-pl/kore.git
   105e493..48166c7  main -> main
```

推送后核对：

```
$ git rev-parse HEAD
48166c74f96afecb502f31f755c645a5f2d3d07b
$ git ls-remote origin refs/heads/main
48166c74f96afecb502f31f755c645a5f2d3d07b	refs/heads/main
$ git status -sb | head -1
## main...origin/main
```

→ 远端 sha == 本地 HEAD，一致。

镜像探测（各一次，均失败跳过）：

```
$ GIT_SSH_COMMAND='ssh -o ControlMaster=no -o ControlPath=/tmp/ssh-cm-%r@%h:%p -o BatchMode=yes' \
    git ls-remote github refs/heads/main   # EXIT=128
$ GIT_SSH_COMMAND='...' git ls-remote gitee refs/heads/main   # EXIT=128
stderr: Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf
        fatal: 无法读取远程仓库。
```

原因同前：沙箱内 `/etc/ssh` 配置显示为 `nobody:nogroup` 所有，ssh 拒绝读取；不是网络不可达。

- 未推 tag、未 force、未 `--all` / `--tags`、未删除 tag、未改配置、未 commit。
- 工作树仍有 108 项未提交改动，未进入本次推送。
- 待办同前：github / gitee 的 `main` 镜像与所需 tag 仍需在 ssh 配置可读、家目录可写的环境执行。

---

## 第三批 · 2026-12-23 20:10–20:14（HTTPS + gh 凭据改写尝试）

> 执行者：mirror-push（agent lead 下的发布执行者）。本轮未 commit、未改任何 git 配置（只用 `-c` 单次覆盖）、未 force、未 `--all` / `--tags`、未碰运行态。

现状记录：

```
$ gh auth status
  ✓ Logged in to github.com account pengtang1024 (keyring)
  - Git operations protocol: ssh
$ git -C kore status -sb | head -1
## main...origin/main [领先 3]
$ git -C kore rev-parse HEAD
a46994c3be2844b5ff33e7a613dd90cc18fa5381
$ git -C kore rev-parse origin/main
48166c74f96afecb502f31f755c645a5f2d3d07b
```

→ 本地 main 比 origin 多 3 个未推提交（`48166c7..a46994c`），origin 仍是上一批的 sha。

### github：可达，但推送被拒（non-fast-forward）

只读探测（不写入）：

```
$ GIT_TERMINAL_PROMPT=0 git ls-remote https://github.com/kore-pl/kore.git refs/heads/main
01275ada0f9d7a04dcf3ab0a7ecaa0c330da0d12	refs/heads/main
EXIT=0
```

推送一次（未重试）：

```
$ GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' \
    push https://github.com/kore-pl/kore.git main:main
To https://github.com/kore-pl/kore.git
 ! [rejected]        main -> main (non-fast-forward)
error: 无法推送一些引用到 'https://github.com/kore-pl/kore.git'
EXIT=1
```

原因：github 的 main（`01275ad`，2026-12-08）与本地 / origin 已分叉——`origin/main..01275ad` 25 个提交、`01275ad..origin/main` 107 个提交，不是 fast-forward。按纪律不加 force，停止。

### gitee：凭据存在，但推送失败（凭证存储锁）

- 凭据检查（不打印值）：`GITEE_TOKEN` / `GITEE_ACCESS_TOKEN` / `GITEE_USERNAME` / `GITEE_PASSWORD` 均未设置；`~/.git-credentials` 无 gitee 条目；钥匙串 helper（`~/.local/bin/git-credential-secrets`）对 `host=gitee.com` 返回 username / password 均存在。
- 只读探测：`refs/heads/main = 32a80861277ecf2ab8b96b32347042a298dbc40f`（EXIT=0，是 origin/main 的祖先）。
- 推送：因本地 main 比 origin 多 3 个提交，为守住「origin 先推」纪律，只推权威 sha（`origin/main:main`）一次：

```
$ GIT_TERMINAL_PROMPT=0 git push https://gitee.com/pengtang1024/kore.git origin/main:main
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
EXIT=无（挂起 60s 后转后台并被终止）
```

- 推送后复核：gitee main 仍为 `32a8086`（未变）。未重试。

### 收尾核对

```
$ git ls-remote https://github.com/kore-pl/kore.git refs/heads/main   # 01275ad（未变）
$ git ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main   # 32a8086（未变）
$ git -C kore status -sb | head -1   # ## main...origin/main [领先 3]
```

### 待办

1. origin 先推本地领先的 3 个提交（`48166c7 → a46994c`），镜像才有权威 sha 可跟。
2. github 镜像已分叉（远端多 25 个提交），需人工决定如何对齐；未获授权不得 force。
3. gitee 推送需绕开 `credential.helper=store` 的只读锁（例如 `-c credential.helper=` 后只保留钥匙串 helper），且同样建议在 origin 推平后再执行。

---

## 第四批 · 2026-12-23 20:15–20:20（origin 推平 + gitee 钥匙串单次覆盖）

> 执行者：mirror-retry（agent lead 下的发布执行者）。本轮未 commit、未改任何 git 配置（只用环境变量 / `-c` 单次覆盖）、未 force、未 `--all` / `--tags`、未碰 github、未碰运行态。

推送前基线：

```
$ git -C kore status -sb | head -1
## main...origin/main [领先 3]
$ git -C kore rev-parse HEAD
a46994c3be2844b5ff33e7a613dd90cc18fa5381
$ git -C kore rev-parse origin/main
48166c74f96afecb502f31f755c645a5f2d3d07b
```

### 1. origin main 推送：成功

沿用上批方式（环境变量临时覆盖 helper + 同一次 shell 内的 `/tmp` 凭证副本，600 权限、结束即删；未打印内容、未改配置）：

```
$ cp ~/.git-credentials /tmp/kc-git-credentials.XXXXXX && chmod 600 ...
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials.XXXXXX' \
    timeout 120 git push origin main
EXIT=0
To https://gitea.iouf.cn/kore-pl/kore.git
   48166c7..a46994c  main -> main
```

推送后核对：

```
$ git rev-parse HEAD
a46994c3be2844b5ff33e7a613dd90cc18fa5381
$ git ls-remote origin refs/heads/main
a46994c3be2844b5ff33e7a613dd90cc18fa5381	refs/heads/main
EXIT=0
```

→ 远端 sha == 本地 HEAD（当时），一致。

### 2. 凭据辅助器（只读探测）

```
$ git -C kore config --get-all credential.helper
!/home/pt/.local/bin/git-credential-secrets
store
```

- 钥匙串 helper：`~/.local/bin/git-credential-secrets`（libsecret / Secret Service；已读源码，仅 get/store/erase，无明文落盘）。
- gitee 只读探测：`refs/heads/main = 32a80861277ecf2ab8b96b32347042a298dbc40f`（EXIT=0）。
- 本地祖先核对：`git merge-base --is-ancestor 32a8086 a46994c` → EXIT=0（可 fast-forward）。

### 3. gitee 推送（单次覆盖为钥匙串 helper）：失败（90s 超时）

```
$ GIT_TERMINAL_PROMPT=0 timeout 90 git \
    -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' \
    push https://gitee.com/pengtang1024/kore.git a46994c3be2844b5ff33e7a613dd90cc18fa5381:main
EXIT=124
```

- 无任何输出，90s 被 `timeout` 终止；按「一次失败即停」未重试。
- 未验证的观察（不是结论）：超时点无法区分是钥匙串 get 挂起（DBus / 解锁等待）、还是网络认证 / 上传挂起，需下次带可见日志或分段探测再定位。

推送后复核（gitee main 未变）：

```
$ GIT_TERMINAL_PROMPT=0 git ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main
32a80861277ecf2ab8b96b32347042a298dbc40f	refs/heads/main
EXIT=0
```

### 4. github：本轮未触碰

按指令不对 github 做任何操作（远端 main 已分叉，需用户决定对齐方式；不 force）。

### 收尾状态

```
$ git -C kore status -sb | head -1
## main...origin/main [领先 1]
```

说明：origin 推送完成后，同仓并发 agent 又提交了 `e021610`，故 HEAD 前移、显示领先 1；`origin/main` 仍为本次推送的 `a46994c`，gitee main 仍为 `32a8086`。

### 待办

1. 并发 agent 的新提交 `e021610` 尚未推 origin，需要时再执行一次 origin 推送。
2. gitee 镜像仍停在 `32a8086`：90s 超时未定位阻塞点；下次先确认沙箱内 Secret Service（DBus）可用，或改用 token 方式并给足超时后台执行。
3. github 镜像已分叉（远端 `01275ad`），需人工决定对齐方式；未获授权不得 force。
4. 工作树未提交改动仍在（未进入本轮推送）。

---

## 第五批 · 2026-12-23 20:29–20:30（HTTPS 推送 SDK tag `pkg/pluginapi/v0.6.3`）

> 执行者：sdk-tag-push（agent lead 下的发布执行者）。本轮未 commit、未改 git 配置（只用 `-c` 单次覆盖）、未 force、未 `--tags` / `--all`、未推任何分支、未碰运行态。

背景：GitHub 镜像缺 `pkg/pluginapi/v0.6.3` tag，导致 goproxy 无法为插件仓解析 `github.com/pengtang1024/kore/pkg/pluginapi v0.6.3`。SSH 在沙箱不可用，本轮走 HTTPS。

本地 tag（annotated）：

```
$ git rev-parse pkg/pluginapi/v0.6.3
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992
$ git rev-parse 'pkg/pluginapi/v0.6.3^{}'
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b
$ git cat-file -t pkg/pluginapi/v0.6.3
tag
```

### 1. github：探测缺失 → 推送成功 → 复核一致

推送前只读探测（无输出 = 缺失）：

```
$ GIT_TERMINAL_PROMPT=0 timeout 60 git ls-remote https://github.com/kore-pl/kore.git 'refs/tags/pkg/pluginapi/v0.6.3*'
（无输出）
EXIT=0
```

推送（一次，成功；`gh` 登录凭据经 `-c` 单次覆盖使用）：

```
$ GIT_TERMINAL_PROMPT=0 timeout 120 git -c credential.helper='!gh auth git-credential' \
    push https://github.com/kore-pl/kore.git refs/tags/pkg/pluginapi/v0.6.3
To https://github.com/kore-pl/kore.git
 * [new tag]         pkg/pluginapi/v0.6.3 -> pkg/pluginapi/v0.6.3
EXIT=0
```

推送后复核：

```
$ GIT_TERMINAL_PROMPT=0 timeout 60 git ls-remote https://github.com/kore-pl/kore.git 'refs/tags/pkg/pluginapi/v0.6.3*'
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992	refs/tags/pkg/pluginapi/v0.6.3
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b	refs/tags/pkg/pluginapi/v0.6.3^{}
EXIT=0
```

→ tag 对象 `3d8f98d` 与 peeled `e2723ca` 均与本地一致。

### 2. gitee：探测缺失 → 钥匙串 helper 单次尝试成功 → 复核一致

推送前只读探测（无输出 = 缺失）：

```
$ GIT_TERMINAL_PROMPT=0 timeout 60 git ls-remote https://gitee.com/pengtang1024/kore.git 'refs/tags/pkg/pluginapi/v0.6.3*'
（无输出）
EXIT=0
```

推送（单次尝试，90s 内完成；上一批的 90s 超时本轮未复现）：

```
$ GIT_TERMINAL_PROMPT=0 timeout 90 git -c credential.helper= \
    -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' \
    push https://gitee.com/pengtang1024/kore.git refs/tags/pkg/pluginapi/v0.6.3
remote: Powered by GITEE.COM [1.1.23]
To https://gitee.com/pengtang1024/kore.git
 * [new tag]         pkg/pluginapi/v0.6.3 -> pkg/pluginapi/v0.6.3
EXIT=0
```

推送后复核：

```
$ GIT_TERMINAL_PROMPT=0 timeout 60 git ls-remote https://gitee.com/pengtang1024/kore.git 'refs/tags/pkg/pluginapi/v0.6.3*'
3d8f98d96a9919ccd0b335a74f7c5e26fb7e7992	refs/tags/pkg/pluginapi/v0.6.3
e2723caf7f843f4c1723c5f8d8b9fbfc5f93b01b	refs/tags/pkg/pluginapi/v0.6.3^{}
EXIT=0
```

→ 与本地一致。

### 3. 边界与遗留

- 只推了 `pkg/pluginapi/v0.6.3` 一个 tag：未推分支、未 `--tags` / `--all`、未 force、未删除 tag、未改配置、未打印任何凭据。
- 本报告追加内容未提交（本轮无 commit 授权）；github / gitee 的 `main` 镜像状态未变（仍见上批待办）。

---

## 第六批 · 2026-12-23 21:14–21:18（gitee main 分支推送 · 单次尝试超时）

> 执行者：gitee-branch（agent lead 下的发布执行者）。本轮未 commit、未改 git 配置（只用 `-c` 单次覆盖）、未 force、未 `--all` / `--tags`、未碰 github、未碰运行态。

背景：Gitee 镜像 main 停在 `32a8086`；最近 `pkg/pluginapi/v0.6.3` tag 推送在 90s 内成功。只推 origin 已发布的 sha，不发明引用。

### 1. 基线（两端 sha）

```
$ git ls-remote origin refs/heads/main
a46994c3be2844b5ff33e7a613dd90cc18fa5381	refs/heads/main
$ git ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main
32a80861277ecf2ab8b96b32347042a298dbc40f	refs/heads/main
$ git merge-base --is-ancestor 32a8086 a46994c
EXIT=0
$ git rev-list --count 32a8086..a46994c
68
```

→ gitee 落后 origin 68 个提交，且可 fast-forward（无分叉）。

### 2. 推送（一次尝试，超时即停）

```
$ GIT_TERMINAL_PROMPT=0 timeout 240 git -c credential.helper= \
    -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' \
    push https://gitee.com/pengtang1024/kore.git a46994c3be2844b5ff33e7a613dd90cc18fa5381:main
EXIT=124
```

- 无任何 stdout / stderr 输出，240s 被 `timeout` 终止；按「一次尝试，失败即停」未重试。

### 3. 推送后复核（gitee main 未变）

```
$ GIT_TERMINAL_PROMPT=0 timeout 60 git ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main
32a80861277ecf2ab8b96b32347042a298dbc40f	refs/heads/main
EXIT=0
```

→ 不等于 origin sha；推送未生效。

### 4. 观察与遗留

- 只读 `ls-remote` 在 60s 内正常返回，说明 HTTPS 通道与认证路径可用；240s 超时发生在推送阶段（无法区分是钥匙串 get 挂起、打包 68 个提交、还是上传慢）。
- 未 force、未推其它引用、未改配置、未打印凭据；本报告追加内容未提交（本轮无 commit 授权）。
- 遗留：gitee main 仍为 `32a8086`；需要时在更长超时 / 后台执行下重试同一命令（推 `a46994c:main`）。

## 补记（2026-12-23 深夜）：Gitee main 实际已同步

后续以 900s 超时在后台重跑同一推送（`a46994c:main`，keychain helper 单次覆盖），结果 `PUSH_EXIT=0` 且 stderr 为 `Everything up-to-date`；复核 `git ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main` = `a46994c3be2844b5ff33e7a613dd90cc18fa5381`。
即前一次被 `timeout 240` 终止的推送在服务端已生效（客户端超时不等于推送失败）。Gitee 的 main 与 SDK tag 现均与 origin 一致；GitHub main 仍分叉、待用户决定对齐方式。

---

## kore-plugins 索引仓推送 · 2026-12-23 21:24

仓库：`/home/pt/Work/GolandProjects/kore-pl/kore-plugins`（索引仓）。

推送前：

```
$ git rev-parse HEAD
d400fd8bd065f17512262b58157b8c49f0e41ad3
$ git log --oneline -1
d400fd8 [agent:lead] fix(presets): 预设版本对齐索引（site 0.12.1 / backup 0.7.1）
$ git ls-remote origin refs/heads/main
a59e76c213f629db1281fcf07a83f2f7ddda55d4	refs/heads/main
$ git rev-list --count origin/main..HEAD
1
```

推送命令（HTTPS + `/tmp` 临时凭证副本 + 环境变量覆盖 helper，不改配置、不打印凭据）：

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials' \
    git push origin main
EXIT=0
To https://gitea.iouf.cn/kore-pl/kore-plugins.git
   a59e76c..d400fd8  main -> main
```

推送后核对：

```
$ git rev-parse HEAD
d400fd8bd065f17512262b58157b8c49f0e41ad3
$ git ls-remote origin refs/heads/main
d400fd8bd065f17512262b58157b8c49f0e41ad3	refs/heads/main
$ git status -sb | head -1
## main...origin/main
```

→ 远端 sha == 本地 HEAD，一致。

- github / gitee 对该仓未动；未推 tag、未 force、未改配置、未 commit。
- 工作树未跟踪文件（`.tmp-validate-out.txt`、`dist/`）未进入推送。

---

## kore 主仓批量推送 · 2026-12-23 22:09

推送前：

```
$ git rev-parse HEAD
275b35864b1756d2ebfcfb56f1aa4f8aa82bbd85
$ git ls-remote origin refs/heads/main
a46994c3be2844b5ff33e7a613dd90cc18fa5381	refs/heads/main
$ git rev-list --count origin/main..HEAD
8
```

推送（同前：HTTPS + `/tmp` 临时凭证副本 + 环境变量覆盖 helper，不改配置、不打印凭据）：

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials' \
    git push origin main
EXIT=0
To https://gitea.iouf.cn/kore-pl/kore.git
   a46994c..275b358  main -> main
```

推送后核对：

```
$ git rev-parse HEAD
275b35864b1756d2ebfcfb56f1aa4f8aa82bbd85
$ git ls-remote origin refs/heads/main
275b35864b1756d2ebfcfb56f1aa4f8aa82bbd85	refs/heads/main
$ git status -sb | head -1
## main...origin/main
```

→ 远端 sha == 本地 HEAD，一致。

- 未推 tag、未 force、未改配置、未 commit；github / gitee 未动。
- 工作树未提交改动未进入推送。

## 第八批：GitHub main 分叉根因分析（2026-12-23，只读）

`git fetch https://github.com/kore-pl/kore.git main:refs/remotes/github/main` 成功（EXIT=0）。
- 计数：`git rev-list --left-right --count github/main...HEAD` = **25 25?** 实测 `25 120`（GitHub 独有 25，本地独有 120）；merge-base = `88f9c71`（2026-12-06 v0.1.16）。
- GitHub 独有的 25 个提交是 2026-12-06～12-08 的真实工作（verify-package 子命令、conflicts 互斥检查、i18n 519 键、sysconfig 写入口、发版链校验）。
- 用 patch-id 对照：这些提交在本地历史中**没有同 patch 的副本**（例外：一条 docs 登记），但**功能在本地已以其它实现存在**（`cmd/kored/verify_package.go`、`internal/core/installer/conflicts.go`、en-US 1502 键）。
- 结论：两条线是同一时期、不同 clone 的并行实现，内容高度重叠但不逐字相同；直接 merge 会在已删除的旧前端文件上大量冲突，force-push 又会丢掉这 25 个提交。**按项目纪律（禁 force push main / 禁 rebase）推荐：GitHub 镜像保持现状不动，作为只读归档；** 已在本地建 `github-main-20261206` 分支指向 `github/main` 保留历史。
- 若用户要对齐：唯一合规路径是 merge（需人工解决冲突，并复核不复活旧前端文件），或用户明确授权后 force-push 并用该分支保底。

---

## kore 主仓批量推送 · 2026-12-23 23:39

推送前：

```
$ git rev-parse HEAD
3e390aabaf7f72187e51bf1de22412e334e81595
$ git ls-remote origin refs/heads/main
275b35864b1756d2ebfcfb56f1aa4f8aa82bbd85	refs/heads/main
$ git rev-list --count origin/main..HEAD
6
```

推送（HTTPS + `/tmp` 临时凭证副本 + 环境变量覆盖 helper，不改配置、不打印凭据）：

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials' \
    git push origin main
EXIT=0
To https://gitea.iouf.cn/kore-pl/kore.git
   275b358..3e390aa  main -> main
```

推送后核对：

```
$ git rev-parse HEAD
3e390aabaf7f72187e51bf1de22412e334e81595
$ git ls-remote origin refs/heads/main
3e390aabaf7f72187e51bf1de22412e334e81595	refs/heads/main
$ git status -sb | head -1
## main...origin/main
```

→ 远端 sha == 本地 HEAD，一致。

- 未推 tag、未 force、未改配置、未 commit；github / gitee 未动。
- 工作树未提交改动未进入推送。

---

## kore 主仓批量推送 · 2026-12-24 02:20

推送前：

```
$ git rev-parse HEAD
0c4f3733fd86a9144a004689357fd6d81203c5cf
$ git ls-remote origin refs/heads/main
3e390aabaf7f72187e51bf1de22412e334e81595	refs/heads/main
$ git rev-list --count origin/main..HEAD
4
```

推送（HTTPS + `/tmp` 临时凭证副本 + 环境变量覆盖 helper，不改配置、不打印凭据）：

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials' \
    git push origin main
EXIT=0
To https://gitea.iouf.cn/kore-pl/kore.git
   3e390aa..0c4f373  main -> main
```

推送后核对：

```
$ git rev-parse HEAD
0c4f3733fd86a9144a004689357fd6d81203c5cf
$ git ls-remote origin refs/heads/main
0c4f3733fd86a9144a004689357fd6d81203c5cf	refs/heads/main
$ git status -sb | head -1
## main...origin/main
```

→ 远端 sha == 本地 HEAD，一致。

- 未推 tag、未 force、未改配置、未 commit；github / gitee 未动。
- 工作树未提交改动未进入推送。

---

## 第九批 · 2026-12-24 11:01–11:16（kore v0.2.0 批次 4–6 · 14 插件仓 · 执行者 push-p2）

> 完整证据见 `kore/.agents/specs/0020-v020-release/push-p2.md` 与 `evidence/ubuntu-noble/repack/`、`evidence/push-p2/`。

- 缺失 dist 补齐：`panel-desktop` / `panel-web` / `process` / `redis` / `runtime-node` 5 仓在临时 VM `kore-v020-repack` 内 `git archive v<ver>` 干净树 + `make dist`，sha256 与 `batch4.md` 一致后回拷宿主 `dist/`（未 git add），VM 已 destroy + undefine --remove-all-storage；另为 `ssl` / `sysconfig` / `terminal` / `waf` 补齐缺失 `.sha256`。
- 成功 12 仓：`process` 0.3.2 / `redis` 0.8.1 / `runtime-node` 0.4.3 / `runtime-php` 0.4.1 / `runtime-python` 0.5.2 / `service` 0.2.3 / `site` 0.12.2 / `ssh-guard` 0.7.1 / `ssl` 0.9.1 / `sysconfig` 0.3.2 / `terminal` 0.2.4 / `waf` 0.9.1。各仓 `origin → github → gitee` 分支与 annotated tag 推送及 `ls-remote` 核对全绿（分支 HEAD / tag 对象 / peeled 一致），GitHub Release 挂 `.tar.gz` + `.sha256` 两资产，下载 HTTP 200 且 sha256 与本地一致。
- 失败 2 仓：`panel-desktop` 0.1.1 / `panel-web` 0.1.1 三端均无远端仓库（Gitea/GitHub `Repository not found`、Gitee `404 not found`，EXIT=128），未擅自建仓；dist 已补齐，待 lead 决定是否建仓后补推。
- Gitea / Gitee Release 跳过（四类 token 环境变量均未设置）；`service` 的他人未跟踪 `zeroparam_test.go` 未提交未删除；未 commit、未改配置、未 force、未碰运行态。

---

## kore v0.2.0 全链发布 · 2026-12-24 11:02–11:10（push-core）

> 详细命令 / 退出码 / 复核见 `../0020-v020-release/push-core.md`。未 commit、未改源码、未改配置、未 force、未碰运行态。

关键 sha：`kore-plugins` HEAD `86043f5`；`kore` HEAD `40a5d64`；bump / `v0.2.0` peeled `b4ad26e`；annotated tag 对象 `a166142`；发行包 sha256 `63d4446fc595c335ae528382a37ccf2785dda2454540723e6f70eb915169f90f`。

| 仓库 / 端 | main | `v0.2.0` tag (peeled) | 结果 |
| --- | --- | --- | --- |
| `kore-plugins` origin | `86043f5` | — | ✓（`d400fd8..86043f5`） |
| `kore-plugins` gitee | `86043f5` | — | ✓（`fad2c78..86043f5`） |
| `kore-plugins` github | `2eeceb0`（未变） | — | ✗ non-fast-forward：与本地**无共同祖先**（21 vs 152，patch-id 交集 0），禁 force，留待用户决定 |
| `kore` origin | `40a5d64` | `b4ad26e` | ✓ |
| `kore` github | `01275ad`（按禁令未推） | `b4ad26e` | ✓ 仅推 tag；main 分叉（25 / 133）留待用户决定 |
| `kore` gitee | `40a5d64` | `b4ad26e` | ✓ |

- GitHub Release `v0.2.0` 创建成功（`https://github.com/kore-pl/kore/releases/tag/v0.2.0`）：`kore-0.2.0.tar.gz` 与 `.sha256` 两资产下载链接 HTTP 200，下载 sha256 == 本地 == `.sha256` 内容。
- Gitea / Gitee Release：跳过（`GITEA_TOKEN` / `GITEA_ACCESS_TOKEN` / `GITEE_TOKEN` / `GITEE_ACCESS_TOKEN` 均未设置，未硬造凭据）。
- `kore-plugins` 索引仓无新 tag，未建 Release。

---

## kore v0.2.0 · 批次 1–3 共 15 插件仓全链推送与 Release · 2026-12-24 11:02–11:09（push-p1）

> 详细逐仓 sha / 资产表与异常原文见 [push-p1.md](../0020-v020-release/push-p1.md)。未 commit、未改源码、未改配置、未 force、未碰运行态。

- 15/15 仓成功：`app-deploy v0.4.4`（main）、`backup v0.7.2`（main）、`container v0.6.8`（develop）、`cron v0.9.2`（develop）、`db-mysql v0.10.1`（develop）、`db-postgres v0.11.1`（develop）、`discover v0.3.3`（develop）、`dns v0.6.2`（develop）、`echo v0.1.8`（main）、`file v0.3.8`（develop）、`firewall v0.5.1`（main）、`integrity v0.6.2`（develop）、`logs v0.5.6`（develop）、`monitor v0.7.1`（develop）、`network v0.2.2`（master）。
- 顺序：origin（Gitea）先行 → github → gitee（900s 超时，15 仓均 exit 0，无超时复核情形）→ GitHub Release。三端逐仓 `ls-remote` 复核：`refs/heads/<b>` 与 `refs/tags/v<ver>^{}` 均等于本地 HEAD；annotated tag 对象 sha 三端一致；dist sha256 与 `sync-index.md` 索引值逐条一致。
- GitHub Release 15/15 创建成功，`gh release view --json assets` 均含 `<id>-<ver>.tar.gz` 与 `.sha256` 两件；tarball 下载 HTTP 200 且实算 sha256 == 本地 dist sha == `.sha256` 索引 == Release `digest`；`.sha256` 附件下载 HTTP 200。
- Gitea / Gitee Release：跳过（`GITEA_TOKEN` / `GITEA_ACCESS_TOKEN` / `GITEE_TOKEN` / `GITEE_ACCESS_TOKEN` 均未设置，未硬造凭据）。
- 异常与处置：`echo` 首轮 origin HTTPS 推送被仓内 `insteadOf` 改写为 SSH、ControlPath 落只读文件系统，失败 `ORIGIN_PUSH_EXIT=128`（错误原文见 push-p1.md §4），当仓即停；改用单次 `-c core.sshCommand=ssh -o ControlMaster=no -o ControlPath=none ...` 推同一 Gitea origin 后全链成功，未改配置。`network` gitee 复核曾报凭证存储锁 stderr 但 `EXIT=0` 且 sha 匹配，独立复核干净通过。

---

## kore 主仓收尾报告提交推送 · 2026-12-24 11:17–11:19（push-final）

> 只推 `kore` 最新 1 个报告提交 `fc623c6`（`[agent:lead] docs(agents): v0.2.0 全链发布收口报告…`），不推 github / tag、不 force、不改配置、不碰运行态。本报告追加未提交。

- 本地 HEAD：`fc623c6e415665f0000abdf04f5992e0b272c0c4`；推送前 origin / gitee main 均为 `40a5d64`。
- **origin（Gitea）✓**：HTTPS + `/tmp` 临时凭证副本（同一次 shell 内创建 / chmod 600 / 删除，未打印凭据）+ 环境变量覆盖 helper，`git push origin main` → `40a5d64..fc623c6  main -> main`，`EXIT=0`；`git ls-remote origin refs/heads/main` = `fc623c6e415665f0000abdf04f5992e0b272c0c4`（EXIT=0）。
- **gitee ✓**：钥匙串 helper + HTTPS，`timeout 900 git -c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' push https://gitee.com/pengtang1024/kore.git main:main` → `40a5d64..fc623c6  main -> main`，`EXIT=0`（未超时，无需超时复核）；`git ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main` = `fc623c6e415665f0000abdf04f5992e0b272c0c4`（EXIT=0）。
- **github 未推**（main 分叉待用户决定）：只读 `ls-remote` 仍为 `01275ada0f9d7a04dcf3ab0a7ecaa0c330da0d12`，未变。
- 收尾：`git status -sb | head -1` = `## main...origin/main`；工作树未提交改动未进入推送。

---

## kore 主仓最终收口提交推送 · 2026-12-24 13:48–13:50（push-last）

> 只推最终收口提交 `2bfd421`（`[agent:lead] docs(agents): v0.2.0 全链发布最终收口（面板仓建仓/merge 对齐/索引收录/Gitea·Gitee 56 Release）`），不推 tag、不 force、不改配置、不打印凭据、不碰运行态。依据 `../0020-v020-release/PUSH_RULES.md`。本报告追加未提交。

- 本地 HEAD：`2bfd421dd3fecd68e5abd8a3aa273c191fbf97b7`；推送前三端 main 均为 `2631219d40f69d7b4ff4a99ce349ec4bf96ee641`，`git merge-base --is-ancestor 2631219 HEAD` = 0（快进 1 个提交，无分叉）。
- 顺序 `origin → github → gitee`，逐端 `git ls-remote refs/heads/main` 核对 == `2bfd421dd3fecd68e5abd8a3aa273c191fbf97b7`：

| 端 | 推送方式 | 推送输出 | 退出码 | `ls-remote` sha | 核对 |
| --- | --- | --- | --- | --- | --- |
| origin（Gitea） | HTTPS + `/tmp` 临时凭证副本（同一次 shell 内创建 / chmod 600 / 删除）+ 环境变量临时覆盖 helper | `2631219..2bfd421  HEAD -> main` | 0 | `2bfd421dd3fecd68e5abd8a3aa273c191fbf97b7` | ✓ |
| github | `git -c credential.helper='!gh auth git-credential'` + HTTPS | `2631219..2bfd421  HEAD -> main` | 0 | `2bfd421dd3fecd68e5abd8a3aa273c191fbf97b7` | ✓ |
| gitee | 钥匙串 helper + HTTPS（900s 超时，未超时） | `2631219..2bfd421  HEAD -> main` | 0 | `2bfd421dd3fecd68e5abd8a3aa273c191fbf97b7` | ✓ |

- 未推 tag、未 force、未 `--all` / `--tags`、未改仓库或全局配置、未打印凭据、未碰运行态；工作树原有未提交/未跟踪改动（`.agents/LOG/DECISIONS.md`、`dist/`、本报告追加等）未进入推送。

---

## native-certs 收尾批次 · 两仓三端推送 · 2026-12-26（push-native-certs）

> 详细命令与逐端核对见 `../0020-v020-release/push-native-certs.md`。多提交少推送，每端一次 `HEAD:main`；未推 tag、未建 Release、未 force、未改配置、未打印凭据、未碰运行态；本报告追加未提交。

| 仓库 / 端 | 推送输出 | PUSH EXIT | `ls-remote refs/heads/main` | LS EXIT | 核对 |
| --- | --- | --- | --- | --- | --- |
| `kore` origin | `80ef8ee..ceb53e0  HEAD -> main` | 0 | `ceb53e02990afda7be7f6e1573e4c0315f720397` | 0 | ✓ |
| `kore` github | `80ef8ee..ceb53e0  HEAD -> main` | 0 | `ceb53e02990afda7be7f6e1573e4c0315f720397` | 0 | ✓ |
| `kore` gitee | `80ef8ee..ceb53e0  HEAD -> main` | 0 | `ceb53e02990afda7be7f6e1573e4c0315f720397` | 0 | ✓ |
| `panel-desktop` origin | `cb49bee..0a0568c  HEAD -> main` | 0 | `0a0568c60387ea4d982c9ce4ab2e1e1f4174855f` | 0 | ✓ |
| `panel-desktop` github | `cb49bee..0a0568c  HEAD -> main` | 0 | `0a0568c60387ea4d982c9ce4ab2e1e1f4174855f` | 0 | ✓ |
| `panel-desktop` gitee | `cb49bee..0a0568c  HEAD -> main` | 0 | `0a0568c60387ea4d982c9ce4ab2e1e1f4174855f` | 0 | ✓ |

---

## kore 主仓 P1–P5 六提交批次 · 三端推送 · 2026-12-26（push-p1p5）

> 详细命令与逐端核对见 `../0020-v020-release/push-p1p5.md`。多提交少推送，每端一次 `HEAD:main`（`c0e4786..76721e9`，快进 6 提交）；未推 tag、未 force、未 `--all` / `--tags`、未改配置、未打印凭据、未碰运行态；本报告追加未提交。

| 仓库 / 端 | 推送输出 | PUSH EXIT | `ls-remote refs/heads/main` | 核对 |
| --- | --- | --- | --- | --- |
| `kore` origin | `c0e4786..76721e9  HEAD -> main` | 0 | `76721e9163a1b95552e003600888d4db554199a5` | ✓ |
| `kore` github | `c0e4786..76721e9  HEAD -> main` | 0 | `76721e9163a1b95552e003600888d4db554199a5` | ✓ |
| `kore` gitee | `c0e4786..76721e9  HEAD -> main` | 0 | `76721e9163a1b95552e003600888d4db554199a5` | ✓ |

---

## kore 主仓 G-28 补拍 6 提交批次 · 三端推送 · 2026-12-26（push-g28）

> 详细命令与逐端核对见 `../0020-v020-release/push-g28.md`。多提交少推送，每端一次 `HEAD:main`（`76721e9..db1ffa7`，快进 6 提交）；未推 tag、未 force、未 `--all` / `--tags`、未改配置、未打印凭据、未碰运行态；本报告追加未提交。

| 仓库 / 端 | 推送输出 | PUSH EXIT | `ls-remote refs/heads/main` | LS EXIT | 核对 |
| --- | --- | --- | --- | --- | --- |
| `kore` origin | `76721e9..db1ffa7  HEAD -> main` | 0 | `db1ffa711e6bf9843afaecab426d15ac6e97a90b` | 0 | ✓ |
| `kore` github | `76721e9..db1ffa7  HEAD -> main` | 0 | `db1ffa711e6bf9843afaecab426d15ac6e97a90b` | 0 | ✓ |
| `kore` gitee | `76721e9..db1ffa7  HEAD -> main` | 0 | `db1ffa711e6bf9843afaecab426d15ac6e97a90b` | 0 | ✓ |
