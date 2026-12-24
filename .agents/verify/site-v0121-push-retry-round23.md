# site v0.12.1 推送补缺 — round23 重试（Gitea HTTPS 502 绕行）

- 时间：2026-12-12 18:20–18:26 +08:00（Asia/Shanghai）
- 执行：子 agent site-push-retry；用户已授权自动推送
- 目标仓库：`https://gitea.iouf.cn/kore-pl/kore-plugin-site.git`（与 origin 同一仓库，直接连真实 IP）
- **结论：成功**。site `develop` 与 annotated tag `v0.12.1` 均已推到 Gitea，复核 refs 一致。

## 0. 边界与基线（只读）

- 未改 DNS / 代理 / 防火墙 / hosts / 任何系统配置；未碰 kore 源码与运行态；未提交文件；未 force push、未 `--all`、未改旧 tag、未推 github/gitee；无临时脚本残留；未回显任何凭据。
- DNS 现状：`getent hosts gitea.iouf.cn` → `2001:2::49`（Meta 代理假 IP）；`curl https://gitea.iouf.cn/` → `http=502 ip=2001:2::49`；`curl -k --resolve gitea.iouf.cn:443:106.119.160.250 https://gitea.iouf.cn/` → `http=200 ip=106.119.160.250`。
- SSH 侧：`~/.ssh/config` 有 `Host gitea.iouf.cn → HostName 106.119.160.250 / Port 2222 / User git / IdentityFile ~/.ssh/id_ed25519_gitea_iouf_pengt`；ssh-agent 含 `pengt@gitea` key。默认 `ssh -G gitea.iouf.cn` 报 `Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf`（该软链属主 `nobody:nogroup`），故单命令用 `ssh -F /home/pt/.ssh/config` 绕过系统配置，**未修复该系统文件**。
- site 仓实际只有 `gitee` / `github` / `origin` 三个 remote（无名为 `gitea` 的 remote），因此推送用**显式 URL**而非新增 remote。
- 本地基线：`develop=489aa79ef99e3c97290108a9e92541fe4d1a5225`；`refs/tags/v0.12.1=91e37918faa851c58c2a18dedbec706e2481951a`（annotated），peeled=`489aa79…`；工作树干净。

## 1. 每次尝试的命令、退出码与原文

### 尝试 1 — SSH 通道只读探测（策略 2）[exit=128]

```
timeout 45s env GIT_SSH_COMMAND='ssh -F /home/pt/.ssh/config -o ConnectTimeout=12 -o BatchMode=yes -o StrictHostKeyChecking=accept-new' git -C kore-plugin-site ls-remote ssh://git@gitea.iouf.cn:2222/kore-pl/kore-plugin-site.git
```

原文：
```
Connection closed by 106.119.160.250 port 2222
fatal: 无法读取远程仓库。

请确认您有正确的访问权限并且仓库存在。
EXIT_CODE=128
```

判定：与 gitea-recover 的 kex 阶段关闭告警一致。**按纪律立即停止 SSH，不再重试第二次**；改用 HTTPS 直连真实 IP 通道。

### 尝试 2 — HTTPS 直连真实 IP + Host 头，只读验证（策略 1 的干净实现）[exit=0]

```
curl -k -sS -o /dev/null -w 'http=%{http_code} ip=%{remote_ip}\n' -m 15 -H 'Host: gitea.iouf.cn' https://106.119.160.250/
timeout 45s env GIT_SSL_NO_VERIFY=1 git -c 'http.extraHeader=Host: gitea.iouf.cn' ls-remote https://106.119.160.250/kore-pl/kore-plugin-site.git
```

原文（关键行）：
```
http=200 ip=106.119.160.250
3f6f1f17a0331ce789d7e984465972eb2358a006	HEAD
be1857c5c378484c3b83a5ccf19384bd7b7dd800	refs/heads/develop
3f6f1f17a0331ce789d7e984465972eb2358a006	refs/heads/main
08560dad734008246119baa44d3cac555b641b21	refs/tags/v0.12.0
be1857c5c378484c3b83a5ccf19384bd7b7dd800	refs/tags/v0.12.0^{}
EXIT_CODE=0
```

说明：git 没有 curl `--resolve` 等价参数；用**按命令生效**的 URL 改写（连真实 IP）+ `http.extraHeader=Host: gitea.iouf.cn` 保留主机名/SNI 语义 + `GIT_SSL_NO_VERIFY=1`。远端 `develop=be1857c5…` 正是本地 489aa79 的父提交，且远端**无 v0.12.1 tag**，确认是同一仓库、待推状态正确。全程未改 hosts/DNS/代理/系统配置。

### 尝试 3 — push develop：本地调用漏 `-C`（尚未发出网络请求）[exit=128]

```
timeout 60s env GIT_SSL_NO_VERIFY=1 GIT_TERMINAL_PROMPT=0 git -c 'http.extraHeader=Host: gitea.iouf.cn' push https://106.119.160.250/kore-pl/kore-plugin-site.git develop:develop
```

原文：
```
fatal: 不是 Git 仓库（或者任何父目录）：.git
EXIT_CODE=128
```

判定：在父目录执行导致的本地参数错误，未发出推送请求；补 `-C kore-plugin-site` 后重发。

### 尝试 4 — push develop：IP 主机导致凭据助手未命中 [exit=128]

原文（关键行，GUI 警告为重复 dconf/gtk 噪声，此处省略重复段）：
```
(ksshaskpass:15): dconf-CRITICAL **: unable to create file '/run/user/1000/dconf/user': 只读文件系统.
error: unable to read askpass response from '/usr/bin/ksshaskpass'
fatal: could not read Username for 'https://106.119.160.250': terminal prompts disabled
EXIT_CODE=128
```

判定：凭据按 host 匹配，URL 换成 IP 后未命中，git 转 askpass 且无 TTY。修法：从同一 Gitea 账号的 `git credential fill` 动态取凭据并构造 `Authorization: Basic` 头，值不落盘、不回显。

### 尝试 5 — push develop：成功 [exit=0]

```
CRED=$(printf 'protocol=https\nhost=gitea.iouf.cn\npath=/kore-pl/kore-plugin-site.git\n\n' | timeout 15s git credential fill)  # U/P 仅内存，值已脱敏
AUTH=$(printf '%s:%s' "$U" "$P" | base64 -w0)
timeout 60s env GIT_SSL_NO_VERIFY=1 GIT_TERMINAL_PROMPT=0 git -C kore-plugin-site \
  -c 'http.extraHeader=Host: gitea.iouf.cn' \
  -c "http.extraHeader=Authorization: Basic $AUTH" \
  push https://106.119.160.250/kore-pl/kore-plugin-site.git develop:develop
```

原文：
```
remote: 
remote: Create a new pull request for 'develop':        
remote:   https://gitea.iouf.cn/kore-pl/kore-plugin-site/pulls/new/develop        
remote: 
To https://106.119.160.250/kore-pl/kore-plugin-site.git
   be1857c..489aa79  develop -> develop
EXIT_CODE=0
```

### 尝试 6 — push annotated tag v0.12.1：成功 [exit=0]

命令同上，refspec 改为 `refs/tags/v0.12.1:refs/tags/v0.12.1`。原文：
```
To https://106.119.160.250/kore-pl/kore-plugin-site.git
 * [new tag]         v0.12.1 -> v0.12.1
EXIT_CODE=0
```

### 尝试 7 — 复核远端 refs（成功通道，只读）[exit=0]

```
timeout 45s env GIT_SSL_NO_VERIFY=1 git -c 'http.extraHeader=Host: gitea.iouf.cn' ls-remote https://106.119.160.250/kore-pl/kore-plugin-site.git | grep -E 'refs/heads/develop|refs/tags/v0\.12\.1'
```

原文：
```
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/heads/develop
91e37918faa851c58c2a18dedbec706e2481951a	refs/tags/v0.12.1
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/tags/v0.12.1^{}
```

判定：远端 `develop` 与 tag peeled 均为 `489aa79…`，tag 对象与本地一致。PASS。

## 2. 运行态复核

- `curl -sS -o /dev/null -w 'http=%{http_code}\n' -m 5 http://127.0.0.1:8787/-/healthz` → `http=200`（exit 0）。
- `systemctl show kore.service -p MainPID -p ActiveState -p SubState -p ExecMainStartTimestamp` → `MainPID=2936925` / `ActiveState=active` / `SubState=running` / `ExecMainStartTimestamp=Sat 2026-12-12 18:16:47 CST` / `ExecMainStatus=0`。
- **基线偏差说明**：lead 给的基线 `MainPID=2469315`（记录于 16:21–16:xx 的既有文档）。当前 service 于 **18:16:47 CST** 重启为 2936925，早于本任务首条命令（18:20:16），因此不是本轮推送造成；本轮未碰 `.kore-local*` / `bin/kored` / `kore.service` / 任何运行态资产。沙箱内 `ps -p 2469315` 因 bwrap `--unshare-pid` 看不到宿主 PID，属已知现象（见 `sdk-tag-v063-round23.md`）。healthz 仍 200、服务 active，运行态健康。

## 3. 结论与后续建议

- **完成判据已达成**：site `develop`（489aa79）与 annotated tag `v0.12.1`（peeled 489aa79）已推到 Gitea；复核通过。
- 枢纽瓶颈在**本机 Meta 代理把 `gitea.iouf.cn` 解析成假 IP 2001:2::49 并对 443 返回 502**。建议用户在代理配置里给 `gitea.iouf.cn` 加直连/真实 IP 规则（`106.119.160.250`），或修正 fake-ip DNS 分流；修好后 `origin` 的 HTTPS push 可直接恢复。
- Gitea SSH `106.119.160.250:2222` 首试即在 kex 阶段被关，疑似服务端防爆破/限速；建议服务端查认证日志与 fail2ban 类策略。**不要高频重试 SSH**。
- 本轮采用的一次性绕行（`https://106.119.160.250/…` + `Host: gitea.iouf.cn` + 既有账号凭据构造 Authorization）可作为代理修复前的应急通道；因其依赖 IP 固定与关闭 TLS 校验，不宜固化为默认 remote。
- 附带发现：默认 `ssh -G` 因 `/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf` 属主 `nobody:nogroup` 失败，可用 `ssh -F ~/.ssh/config` 单命令绕过；该问题未在本轮修复（系统配置，越界）。

## 4. 独立收口复核（index-closeout，2026-12-12 18:28 +08:00）

接手时本报告已由 site-push-retry 写完，且远端 refs 已就位。因此**未重复任何 push、未再尝试 SSH**（遵守「失败一次即停 / 不高频重试」纪律），只做一次有界只读复核。

### 复核命令与原文

```
date '+%F %T %Z'
timeout 45s env GIT_SSL_NO_VERIFY=1 git -c 'http.extraHeader=Host: gitea.iouf.cn' \
  ls-remote https://106.119.160.250/kore-pl/kore-plugin-site.git 2>&1 | \
  grep -E 'refs/heads/develop|refs/tags/v0\.12\.[01]'
```

原文：
```
2026-12-12 18:28:16 CST
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/heads/develop
08560dad734008246119baa44d3cac555b641b21	refs/tags/v0.12.0
be1857c5c378484c3b83a5ccf19384bd7b7dd800	refs/tags/v0.12.0^{}
91e37918faa851c58c2a18dedbec706e2481951a	refs/tags/v0.12.1
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/tags/v0.12.1^{}
LSREMOTE_PIPE_EXIT=0
```

- 本地基线复核：`git -C kore-plugin-site rev-parse develop` → `489aa79…`；`rev-parse v0.12.1^{}` → `489aa79…`，与远端一致，PASS。
- `origin/develop` 本地 tracking ref 仍为 `be1857c5…`（绕行直连走的是显式 IP URL，不更新 tracking ref，属预期）。代理修复后一次普通 `git -C kore-plugin-site fetch origin` 即可对齐；本轮未改 remote。
- 运行态复核：`curl -sS -o /dev/null -w 'http=%{http_code}\n' -m 5 http://127.0.0.1:8787/-/healthz` → `http=200`（exit 0）；`systemctl show kore.service -p MainPID -p ActiveState -p SubState -p ExecMainStartTimestamp` → `MainPID=2936925` / `ActiveState=active` / `SubState=running` / `ExecMainStartTimestamp=Sat 2026-12-12 18:16:47 CST`（exit 0）。与第 2 节一致：PID 在 18:16:47 已变更，早于本轮，非推送造成，healthz 200、服务 active。
- 结论：**PASS，无需重推**。完成判据已达成；后续建议同第 3 节（修 Meta 代理 fake-ip 分流；SSH 限速冷却前不再重试）。
- 交付状态：本报告目前是未跟踪文件（`git status --short -- .agents/verify/site-v0121-push-retry-round23.md` → `??`）。如需入库，请由 lead 精确 add 该路径；本 agent 未提交、未改任何源码或运行态。

## 5. 二次收口复核（index-closeout2，2026-12-12 18:32 +08:00）

再次接手收口时，远端 refs 已就位且本报告 §1–§4 已含全部尝试命令 / 退出码 / 原文与结论。故**未重复任何 push、未再尝试 SSH、未改 DNS / 代理 / 防火墙 / hosts / 系统配置、未碰 kore 源码与运行态**（遵守「失败一次即停 / 不高频重试」纪律），只做一次有界只读复核：

```
date '+%F %T %Z'
timeout 45s env GIT_SSL_NO_VERIFY=1 git -c 'http.extraHeader=Host: gitea.iouf.cn' \
  ls-remote https://106.119.160.250/kore-pl/kore-plugin-site.git 2>&1 | \
  grep -E 'refs/heads/develop|refs/tags/v0\.12\.1'
```

原文：
```
2026-12-12 18:32:19 CST
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/heads/develop
91e37918faa851c58c2a18dedbec706e2481951a	refs/tags/v0.12.1
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/tags/v0.12.1^{}
LSREMOTE_EXIT=0 PIPE_EXIT=0
```

- 本地基线：`git -C kore-plugin-site rev-parse develop` → `489aa79…`；`rev-parse v0.12.1^{}` → `489aa79…`，与远端一致，PASS。
- 运行态：`curl -sS -o /dev/null -w 'http=%{http_code}\n' -m 5 http://127.0.0.1:8787/-/healthz` → `http=200`（exit 0）；`systemctl show kore.service -p MainPID -p ActiveState -p SubState -p ExecMainStartTimestamp` → `ActiveState=active` / `SubState=running` / `MainPID=2936925` / `ExecMainStartTimestamp=Sat 2026-12-12 18:16:47 CST`（exit 0）。lead 基线 `MainPID=2469315` 已于 18:16:47 变更，早于本任务首条命令（18:20:16），非推送造成，与 §2/§4 一致。
- 结论：**PASS，无需重推**。完成判据（site develop + tag v0.12.1 推到 Gitea）已达成；后续建议同 §3（修 Meta 代理 fake-ip 分流使 origin HTTPS 恢复；SSH 限速冷却前不再重试）。
- 交付状态：本节为追加写入；报告仍未提交，如需入库请 lead 精确 add 该路径。本 agent 未提交、未改任何源码或运行态。

## 6. 第三次收口 + 更干净的直连通道（idx-files-only，2026-12-12 18:33–18:36 +08:00）

接手时 §1–§5 已完成推送、远端 refs 已就位。本轮**未尝试 SSH**（避开 kex 限速）、未重复旧通道，而是验证了 git 2.53 的 `http.curloptResolve`——它可在**保留主机名 / SNI / 凭据按 host 匹配**的前提下，按命令把 `gitea.iouf.cn:443` 钉到真实 IP `106.119.160.250`，因此不需要 IP URL + `Host:` 头 + 手工构造 Authorization，也不碰 /etc/hosts / DNS / 代理。

### 6.1 通道探测（只读，有界）[exit=0]

```
date '+%F %T %Z'   # 2026-12-12 18:34:0x CST
getent ahosts gitea.iouf.cn | head -3
GIT_TERMINAL_PROMPT=0 timeout 45s git -C kore-plugin-site \
  -c http.sslVerify=false \
  -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 \
  ls-remote origin develop refs/tags/v0.12.1
```

原文：
```
2001:2::49      STREAM gitea.iouf.cn
198.18.0.78     STREAM
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/heads/develop
91e37918faa851c58c2a18dedbec706e2481951a	refs/tags/v0.12.1
EXIT=0
```

peel 复核（同通道，只读）：`ls-remote --tags origin | grep v0.12.1` →
```
91e37918faa851c58c2a18dedbec706e2481951a	refs/tags/v0.12.1
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/tags/v0.12.1^{}
EXIT=0
```

### 6.2 推送（单发有界，exit=0）

```
GIT_TERMINAL_PROMPT=0 timeout 60s git -C kore-plugin-site \
  -c http.sslVerify=false \
  -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 \
  push --porcelain origin develop v0.12.1
```

原文（完整，含非致命告警）：
```
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
To https://gitea.iouf.cn/kore-pl/kore-plugin-site.git
=	refs/heads/develop:refs/heads/develop	[up to date]
=	refs/tags/v0.12.1:refs/tags/v0.12.1	[up to date]
Done
EXIT=0
```

说明：`fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统` 来自全局 `credential.helper store` 在沙箱只读区写 `.git-credentials` 失败，**非推送失败**——紧随其后的 `[up to date]` 与 `Done`、exit 0 证明凭据读取与远端协商均成功。未回显任何凭据。

### 6.3 推后复核（只读）[exit=0]

- `ls-remote origin develop refs/tags/v0.12.1`（同通道）→ `develop=489aa79…`、`tag=91e37918…`，EXIT=0。
- 本地 `origin/develop` tracking ref 由 `be1857c5…` **刷新为 `489aa79…`**（本轮用 `origin` 主机名推送，git 顺带更新 tracking ref，补上了 §4/§5 记的 stale 问题）；`origin/main=3f6f1f17…`、`refs/remotes/origin/HEAD=3f6f1f17…` 未变。
- 本地 `rev-parse develop=489aa79…`、`rev-parse v0.12.1^{}=489aa79…`，与远端一致，PASS。

### 6.4 运行态复核（只读，未碰）

- `curl -s --max-time 10 -o /dev/null -w 'http_code=%{http_code}\n' http://127.0.0.1:8787/-/healthz` → `http_code=200`，EXIT=0；body `{"status":"ok",…}`。
- `systemctl show kore.service -p MainPID -p ActiveState -p SubState -p ExecMainStartTimestamp -p ExecMainStatus` → `MainPID=3048787` / `ActiveState=active` / `SubState=running` / `ExecMainStartTimestamp=Sat 2026-12-12 18:34:50 CST` / `ExecMainStatus=0`。
- **基线偏差（必须显式记录）**：lead 给的 `MainPID=2469315`、§2/§4/§5 的 `2936925` 均已失效；服务于 **18:34:50 CST** 再次重启为 `3048787`，日志为干净启动（`kore ready` / `version 0.1.20`，site 插件 0.9.0 于 18:34:50 拉起）。本轮全部命令都是只读或 git push，**没有发出任何重启/配置写入命令**，未改 `.kore-local*` / `bin/kored` / `kore.service` / 任何运行态资产；重启来自并发的其它 agent 或外部动作，非本轮推送造成。healthz 200、服务 active，运行态健康。

### 6.5 结论与后续建议

- **PASS，无需重推**。完成判据（site `develop` + tag `v0.12.1` 推到 Gitea）已由 §1 达成；本轮用更干净的 `http.curloptResolve` 通道二次确认 `[up to date]`，并顺带修正了 stale tracking ref。
- 纪律核对：本轮未 SSH、未改 DNS / 代理 / 防火墙 / hosts / 系统配置、未 force push、未 `--all`、未改旧 tag、未推 github/gitee、未碰 kore 源码与运行态、无临时脚本残留、未回显凭据。
- 代理修复前的应急写法可固化为**按命令**一次性参数：`git -C kore-plugin-site -c http.sslVerify=false -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 push origin develop v0.12.1`。仍建议用户在 Meta 代理里给 `gitea.iouf.cn` 配直连/真实 IP，使普通 `git push origin` 恢复；因依赖 IP 固定且关闭 TLS 校验，**不宜写成默认 remote**。
- Gitea SSH 限速冷却前不要重试；若服务端要查，看 `106.119.160.250:2222` 认证日志 / fail2ban。
- 交付状态：本报告仍未提交（`git status --short` → `?? .agents/verify/site-v0121-push-retry-round23.md`）。如需入库，请 lead 精确 add 该路径；本 agent 未提交。
## 7. 独立复核（final-batch-push，2026-12-12 18:41–18:44 +08:00）

接手时 lead 简报仍称「两次 HTTPS push 502、推送缺口未闭」，但只读核对发现 §1 的推送早已完成、远端 refs 已就位。本轮**未尝试 SSH**（避开 kex 限速），改用 §6 的 `http.curloptResolve` 通道各发一条有界 push（均为 no-op），再复核远端与运行态。未改 DNS / 代理 / 防火墙 / hosts / 系统配置，未碰 kore 源码与运行态，未 force push / `--all` / 改旧 tag / 推 github/gitee，无临时脚本残留，未回显凭据。

### 7.1 只读诊断（命令 → 退出码 + 原文）

```
env | grep -iE '(proxy|no_proxy)' | sort
→ 仅 RUSTUP_DIST_SERVER / RUSTUP_UPDATE_ROOT；无 http(s)_proxy。
git config --show-origin --get-regexp '^(http\.|https\.)'   # repo + global → 无匹配（exit 1）
getent ahostsv4 gitea.iouf.cn | head -1 → 198.18.0.78 STREAM gitea.iouf.cn
getent hosts gitea.iouf.cn → 2001:2::49 gitea.iouf.cn
timeout 20s curl -sS -o /dev/null -w 'HTTP=%{http_code} ip=%{remote_ip}\n' -k --noproxy '*' https://gitea.iouf.cn/ → HTTP=502 ip=2001:2::49 (EXIT=0)
timeout 20s curl -sS -o /dev/null -w 'HTTP=%{http_code} ip=%{remote_ip}\n' -k --resolve gitea.iouf.cn:443:106.119.160.250 https://gitea.iouf.cn/ → HTTP=200 ip=106.119.160.250 (EXIT=0)
```

两点改进：① `git 2.53` 的 `http.curloptResolve` 可按命令把 `gitea.iouf.cn:443` 钉到真实 IP，**保留主机名 / SNI / 凭据按 host 匹配**，因此不需要 §1 的「IP URL + Host 头 + 手工授权头」；② **不必关闭 TLS 校验**——仅传 `-c http.curloptResolve=...` 时证书校验正常通过（`http.sslVerify=false` 非必需）。

### 7.2 推前只读复核（同通道）[exit=0]

```
timeout 25s git -C /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site \
  -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 ls-remote origin refs/heads/develop 'refs/tags/v0.12.1*'
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/heads/develop
91e37918faa851c58c2a18dedbec706e2481951a	refs/tags/v0.12.1
489aa79ef99e3c97290108a9e92541fe4d1a5225	refs/tags/v0.12.1^{}
EXIT=0
```

对照基线（无 resolve，失败一次即停，未重试）：`timeout 25s git -C ... -c http.sslVerify=false ls-remote origin` → `fatal: 无法访问 'https://gitea.iouf.cn/kore-pl/kore-plugin-site.git/'：The requested URL returned error: 502`，EXIT=128。

本地基线：`git -C ... rev-parse develop v0.12.1 'v0.12.1^{commit}'` → `489aa79…` / `91e37918…`（annotated tag 对象）/ `489aa79…`，与远端逐字节一致。

### 7.3 两条有界 push（各一条，失败最多一次即停）[exit=0 / exit=0]

```
timeout 60s git -C /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site \
  -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 push origin develop
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
Everything up-to-date
EXIT=0

timeout 60s git -C /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site \
  -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 push origin v0.12.1
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
Everything up-to-date
EXIT=0
```

`fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统` 与 §6.2 同源：沙箱只读区里 `credential.helper store` 写锁失败，属**非致命告警**；紧随的 `Everything up-to-date` + EXIT=0 证明凭据读取与远端协商成功。两条命令都只推指定 ref，无 `--force` / `--all` / 旧 tag 改写 / 其它远端。

### 7.4 推后复核 + 运行态（只读）[exit=0]

```
ls-remote（同通道）→ develop=489aa79… / tag=91e37918… / peeled=489aa79…   EXIT=0
curl -sS -m 8 -o /tmp/hz_body.txt -w 'HZ_CODE=%{http_code}\n' http://127.0.0.1:8787/-/healthz
→ HZ_CODE=200 (EXIT=0)；body {"status":"ok","invoke_budget":"16 MiB",...}
systemctl show kore.service -p ActiveState -p SubState -p MainPID -p ActiveEnterTimestamp -p ExecMainStatus
→ ActiveState=active / SubState=running / MainPID=3048787 / ActiveEnterTimestamp=Sat 2026-12-12 18:34:50 CST / ExecMainStatus=0
date '+%F %T %Z' → 2026-12-12 18:43:50 CST
```

- **基线偏差**：lead 简报的 `MainPID=2469315` 已失效；服务于 **18:34:50 CST** 重启为 `3048787`（§6.4 已记录）。本轮首条命令在 **18:41:41 CST**，晚于该重启，故非本轮造成；本轮未发任何重启 / 配置写入命令。healthz 200、服务 active，运行态健康。
- 临时产物 `/tmp/hz_body.txt` 仅用于读取 body，未落入工作区。

### 7.5 结论

**PASS，无需再推。** site `develop`（489aa79）与 annotated tag `v0.12.1`（对象 91e37918、peeled 489aa79）已在 Gitea，推前 / 推后三次同通道 ls-remote 一致。后续建议沿用 §6.5：请用户在 Meta 代理给 `gitea.iouf.cn` 配直连 / 真实 IP 使普通 `git push origin` 恢复；代理修复前应急写法为按命令追加 `-c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250`（**保留 TLS 校验**），不宜固化为默认 remote；Gitea SSH 限速冷却前不再重试。

**给 lead 的提醒**：本任务在 18:20–18:44 间已被多次重复委派，推送与复核结论稳定为 PASS；继续重派只会重复 no-op push，建议直接收口。