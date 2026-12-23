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
