---
title: C12 SSH 加固 drop-in 隔离真机闭环实测（R79）
task: task-438
agent: c12-live
status: PASS（6/6 步）
date: 2026-11-30
scope: 一次性隔离 privileged systemd 容器内的真 sshd；不碰宿主 /etc/ssh、宿主 sshd、8787
---

# C12 SSH 加固 drop-in 隔离真机闭环实测

## 0. 目标与边界

把 ssh-guard 0.5.0 的 `apply-hardening` / `rollback-hardening`，经 **kore 内核真实 root_action 通道**（`file_write` / `file_delete`），在**隔离容器内的真 sshd** 上跑通
「写入 → 校验 → reload → 生效 → 回滚 → 恢复」全链一手证据，补齐既有 harness/单测（见 `c12-prod-vm.md`）没有覆盖的「真 kored + 真插件 + 真 sshd」闭环。

**诚实边界（写在前，防止被误读）：**

- 这是**隔离容器真 sshd**，非宿主生产；容器内 systemd/openssh 行为可能与发行版宿主不同，结论不外推到宿主生产。
- `sshd -t` 只是**语法预检**，不是安全验证器（ADR-0052 §3.3）——本报告**不写「安全达标」**，只用它确认配置可被 sshd 解析。
- 测试密钥全程容器内、权限 0600，**私钥从不打印、不入库、不进 argv**（G-30）；口令从容器内 0600 文件读取，报告不出现明文。
- 只证实「配置值 + 新会话实测双向一致」与「旧会话不中断」，**不作超越竞品断言**。
- 实测中发现 3 项真实代码缺陷（§7），**如实记录、不自修、另派**。

## 1. 前置只读探测（命令 + 退出码 + 关键输出）

| 项 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 身份 | `whoami` | 0 | `pt` |
| Docker | `docker version` | 0 | client/server 29.7.2，runc 1.4.3，overlayfs，Cgroup v2/systemd |
| 镜像 | `docker images jrei/systemd-ubuntu:24.04` | 0 | `9018448b37c6`，282MB（有 round59 先例） |
| KVM | `ls -l /dev/kvm` | 2 | 不存在 |
| virsh | `virsh -c qemu:///system list --all` | 0 | 仅 tiny10-live / win11-live 且均关闭 |
| 端口 | `ss -ltnp \| grep 18940` | 1（无匹配） | 空闲 |
| 8787 基线 | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz` | 0 | `200 {"status":"ok"}` |
| 主配置基线 | `stat -c '%Y %s' .kore-local.yaml` | 0 | `1795608944 1734`（mode 600） |
| 主 bin 基线 | `sha256sum bin/kored` | 0 | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`，size 13496482，mode 755 |

结论：`/dev/kvm` 缺失 → 排除 VM；选 **privileged systemd 容器**。

## 2. 隔离容器与代码注入

```
docker run -d --privileged --name kore-c12-live --hostname kore-c12 \
  --cgroupns=host --tmpfs /run --tmpfs /run/lock \
  -v /sys/fs/cgroup:/sys/fs/cgroup:rw \
  -p 18940:22 jrei/systemd-ubuntu:24.04 /lib/systemd/systemd
# EXIT=0 → b27a4fb38497；systemd=running，PID1=systemd
```
> 首次尝试缺 `--cgroupns=host` / `--tmpfs` 时容器 Exited(255)，修正参数后正常（工具纪律：读报错、改参数重试，非原样重跑）。

容器内 `apt-get update && apt-get install -y openssh-server sshpass`（openssh 9.6p1）。把 sshd 从 socket-activation 改为常驻并创建 `sshd` 别名：

```
systemctl disable --now ssh.socket
ln -sfn /usr/lib/systemd/system/ssh.service /etc/systemd/system/sshd.service
systemctl daemon-reload && systemctl enable --now sshd
# systemctl is-active sshd → active (EXIT=0)
```
主配置 `/etc/ssh/sshd_config:12` 有 `Include /etc/ssh/sshd_config.d/*.conf`，位于所有认证指令之前 → drop-in 优先生效。

生产二进制直接注入（均 statically linked，`file` 实测）：
- `kore/bin/kored` → 容器 `/usr/local/bin/kored`（0755），sha256 与宿主一致 = `21c0a5f5…4ea9c`，version 0.1.11 / 协议 `kore.plugin.v1`。
- 插件包来自 `kore-plugin-ssh-guard/dist/ssh-guard-0.5.0.tar.gz`（sha256 `c380cb6c…f2ccb`）；插件二进制 sha256 `636be6a0…61147`。

## 3. 隔离实例启动（真 kored + 真插件）

- admin 口令哈希用 python `pbkdf2-sha256`（600000 轮，16B salt）从 0600 文件生成；`kored admin-password --hash <串>` 注入配置（避免明文进 argv/日志）。
  > 踩坑：`--hash` 传的是**已算好的哈希串**，误传明文报「给定的哈希不可用: 格式非法」EXIT=2。
- 隔离配置 `/etc/kore-c12.yaml`（0600）：`server.addr=127.0.0.1:18941`、`paths.state_dir=/var/lib/kore-c12/state`、`run_dir/log_dir/index_dir` 均落隔离目录、`auth.initialized=true` + `admin_password_hash`、`must_change_password=false`、`plugins.allow_unsigned=true`。
- 启动：
  ```
  nohup kored serve --config /etc/kore-c12.yaml --state-dir /var/lib/kore-c12/state > log 2>&1 &
  # PID=1395(root)；healthz HTTP=200
  ```
  日志关键行：`插件进程降权已启用：插件将以 kore-<id> 运行 kernel_uid=0`、`kore ready socket=/var/lib/kore-c12/run/kore.sock`。
  root-action 通道 `/var/lib/kore-c12/run/kore-channel.sock` 存在（`srw-rw---- root:kore`）→ 提权写通道可用。
- 插件 `enable` 成功：`enabled=true, granted_capabilities=["system:admin"], granted_by=install:auto`（lazy，invoke 时才拉起）。

**API 形状**（容器内 python urllib，无 curl）：登录 `POST /api/v1/auth/login {"username":"admin","password":<0600文件>}` → 200 + `kore_session`(HttpOnly) + `kore_csrf`(非 HttpOnly)；CSRF 双提交头 `X-Kore-CSRF`；invoke `POST /api/v1/invoke/ssh-guard/<method> <params>`。容器内 helper `/root/c12-api.py`（0600）封装 login→取 csrf→invoke，入参不落盘私钥/口令。

> `info.json` 与 kore HEAD 校验冲突（缺陷 D1，§7）：容器专用 repack 仅删两个冗余授权键（值均 `system:admin`，等于插件级默认），**插件二进制 sha256 前后一致 `636be6a0…61147`（BINARY_UNCHANGED=YES）**、root_actions 5 项逐项保留。repack 包名必须为 `ssh-guard-0.5.0.tar.gz`（否则 install 报「包名中的 id 不合法」EXIT=2）。`kored install` EXIT=0。

> 首次 invoke 报 `fork/exec …/ssh-guard: permission denied`：隔离态父目录 `/var/lib/kore-c12` 为 0700 root 独占，降权插件用户无法穿越。容器内 `chmod 0755 /var/lib/kore-c12` 后 `EXEC_OK`（此为隔离目录配置问题，非产品缺陷）。

## 4. 实测链：每步命令 + 退出码 + 关键输出

### 步骤 1 · 测试密钥 / 用户 / 密钥登录基线
```
# 容器内生成 ed25519 密钥对（私钥 0600，指纹上报，私钥从不打印）
ssh-keygen -t ed25519 -f /root/c12keys/id_ed25519 -N ''        # EXIT=0
stat -c %a id_ed25519 → 600 ; 指纹 SHA256:JG5G4rMDHhiUaBO/tcG8ycnqvpcR+JY8s+veKsuGCtY
useradd -m c12test ; install -d -m 700 /home/c12test/.ssh
cat id_ed25519.pub > /home/c12test/.ssh/authorized_keys        # 600
systemctl start systemd-user-sessions   # 清除 /run/nologin（否则 rc=255）
```
| 登录方式 | 命令 | 退出码 | 输出 |
| --- | --- | --- | --- |
| 密钥 | `ssh -i id_ed25519 c12test@127.0.0.1 "echo PASS"` | 0 | `PASS` |
| 密码 | `sshpass -f 0600文件 ssh -o PreferredAuthentications=password -o PubkeyAuthentication=no … "echo PASS"` | 0 | `PASS` |

**基线（写前）快照：**
- `/etc/ssh/sshd_config` sha256 = `64325541513d33ea1d2ccd19c77750d458e67e7967fd2e7ef81d92f0aa2ffe21`，mode 644，owner root:root。
- `/etc/ssh/sshd_config.d/` 空（无 `*.conf`）；`changes.jsonl` 不存在。
- `sshd -T`：`port 22 / maxauthtries 6 / permitrootlogin without-password / passwordauthentication yes`。

### 步骤 2 · 真实 apply-hardening（经内核 root_action file_write）
```
python3 /root/c12-api.py apply-hardening '{"disable_password_auth":true}'
# STATUS 200
# BODY applied=true, file=/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf,
#       action=sshd-dropin-write, size=456, risk=[disable_password_auth/high],
#       reload_hint="应用只写入配置片段，不重载 sshd…"
```
落盘证据：
| 项 | 值 |
| --- | --- |
| mode / owner | `644 / root:root`（符合 `sshd.config.d` 类目 0644 root:root） |
| size | 456 |
| sha256 | `37f4abedcfad91a694e1744b9dacb24126d68844790bbb063690ddb5bba1d135` |
| 内容 | 仅注释 + `PasswordAuthentication no`（allowlist `sshd.dropin.v1` 由内核 `ValidateFileWriteContent` 校验通过） |
| changes.jsonl | 1 条 `plugin=ssh-guard, action=sshd-dropin-write, reversible=true, purge_op={kind:file.remove, args:[<drop-in>]}` |

### 步骤 3 · sshd -t + sshd -T（语法预检 + 磁盘配置值）
```
/usr/sbin/sshd -t ; echo $?     # EXIT=0（仅语法预检，非安全验证器 ADR-0052 §3.3）
/usr/sbin/sshd -T | grep -iE '^(passwordauthentication|…) '  # EXIT=0
# port 22 / maxauthtries 6 / permitrootlogin without-password / passwordauthentication no
```
建立**持久密钥会话**（后续 reload/rollback 全程存活）：
```
ssh -i id_ed25519 c12test@127.0.0.1 \
  'for i in $(seq 1 150); do echo heartbeat-$i-$(date +%s); sleep 2; done' > old-session.log 2>&1 &
# PID=1571；OLD_SESSION_ALIVE=YES；heartbeat-1 / heartbeat-2 正常
```

### 步骤 4 · systemctl reload → 生效 + 旧会话不断
| 检查 | 命令 | 退出码 | 输出 |
| --- | --- | --- | --- |
| reload | `systemctl reload sshd` | 0 | — |
| 服务状态 | `systemctl is-active sshd` | 0 | `active` |
| **新会话密码登录** | `sshpass … -o PreferredAuthentications=password -o PubkeyAuthentication=no … "echo PASSWORD_LOGIN_OK"` | **255** | `Permission denied (publickey).`（密码被拒） |
| 新会话密钥登录 | `ssh -i id_ed25519 … "echo NEW_KEY_LOGIN_OK"` | 0 | `NEW_KEY_LOGIN_OK` |
| **旧密钥会话** | `kill -0 <pid>` + heartbeat tail | 0 | `OLD_SESSION_ALIVE=YES`，heartbeat-8/9 持续 |

**双向确认**：`sshd -T` 配置值 `passwordauthentication no` ＋ 新会话实测密码登录被拒（rc=255）——两者一致；旧会话不中断。

### 步骤 5 · rollback-hardening（changes.jsonl → file_delete）→ 恢复
```
python3 /root/c12-api.py rollback-hardening '{}'
# STATUS 200
# BODY rolled_back=true, operation=sshd-dropin-delete/file.restore,
#       ledger_purge_op=file.remove,
#       hint="回滚只撤销文件内容，不逆转 sshd 进程状态…"
```
> 首次回滚报 `读取宿主变更账本失败（…/state/plugins/ssh-guard/changes.jsonl）: no such file or directory`（缺陷 D2，§7）。容器专用 workaround：把内核生成的**同一份账本硬链接**到插件实际读取路径（`ln -f <state>/changes.jsonl <plugindir>/changes.jsonl`，inode 相同、`cmp` IDENTICAL），内容未改，随后回滚成功。

| 检查项 | 回滚前 | 回滚后 | 结论 |
| --- | --- | --- | --- |
| drop-in 存在 | 是 | `DROPIN_GONE=YES` | 消失 ✅ |
| `/etc/ssh/sshd_config` sha256 | `64325541…e21` | `64325541513d33ea1d2ccd19c77750d458e67e7967fd2e7ef81d92f0aa2ffe21` | 与写前一致 ✅ |
| `/etc/ssh/sshd_config` mode/owner | `644 root:root` | `644 root:root` | 与写前一致 ✅ |
| `sshd -t` | — | EXIT=0 | 语法通过 ✅ |
| `sshd -T` passwordauthentication | `no` | `yes` | 磁盘配置恢复 ✅ |
| reload + 新会话密码登录 | 拒(255) | `systemctl reload sshd` EXIT=0；`PASSWORD_LOGIN_RESTORED` EXIT=0 | 行为恢复 ✅ |
| 旧密钥会话 | alive | `OLD_SESSION_ALIVE=YES`，heartbeat-35/36 | 全程不中断 ✅ |

回滚后 `changes.jsonl` 追加第 2 条 `action=sshd-dropin-delete, purge_op={kind:file.restore, args:[<backup>, <drop-in>]}`——内核受控删除前已强制备份并登记，`file.restore` 路径齐备。

### 步骤 6 · 边界：apply ≠ reload（DESIGN-SSH-DROPIN.md §3.3）
| 阶段 | 命令 | 退出码 | 新会话密码登录 |
| --- | --- | --- | --- |
| 仅 apply、未 reload（步骤 2 后） | `sshpass … password … "echo PASSWORD_LOGIN_OK"` | **0** | `PASSWORD_LOGIN_OK`（行为不变） |
| 显式 reload 后（步骤 4） | 同上 | **255** | `Permission denied (publickey).`（行为改变） |

**结论**：真实 root_action 写入只改磁盘文件、不重载 sshd；行为变化以显式 `systemctl reload sshd` 为界。apply ≠ reload 得到双向实证。

## 5. 全链结论

6/6 步全部 PASS。真 kored（root、root-action UDS 通道）+ 真 ssh-guard 0.5.0 二进制 + 容器真 sshd 上：
- `apply-hardening` 经内核 `file_write` 写出合规 drop-in（0644 root:root、allowlist 通过、changes.jsonl 记账）；
- `sshd -t`（语法）+ `sshd -T`（配置值）+ 新会话实测三方交叉印证；
- reload 后密码登录被拒、密钥登录正常、旧会话不中断；
- `rollback-hardening` 经内核 `file_delete` 撤销，主配置 sha/mode 与写前逐字节一致，reload 后密码登录恢复；
- apply 与 reload 行为边界得到实证。

## 6. 清理与宿主零影响回读

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 停心跳/kored | `kill <heartbeat_pid> <kored_pid>` | EXIT=0 / 0 |
| 删容器 | `docker rm -f kore-c12-live` | EXIT=0，`CONTAINER_GONE=YES` |
| 宿主端口 | `ss -ltnp \| grep 18940` | `PORT_18940_FREE=YES` |
| c12 网络 | `docker network ls --filter name=c12` | 空（无残留） |
| c12 卷 | `docker volume ls --filter name=c12` | 仅一条 2026-11-22 的匿名卷（他人既有，未动） |
| 临时密钥/口令 | 容器销毁 | 全随容器消失；工作区无测试密钥材料 |
| exclude | 删除 `.agents/verify/.tmp-c12-live/` 条目 + `rmdir` 空目录 | `EXCLUDE_CLEAN=YES`，RMDIR_RC=0 |
| 8787 | `curl … /-/healthz` | `HTTP=200 {"status":"ok"}` |
| 主配置 | `stat .kore-local.yaml` | mtime `1795608944`、size `1734`、mode 600 — **未变** |
| 主 bin | `sha256sum bin/kored` + `stat` | `21c0a5f5…4ea9c`、mtime `1795977652`、size `13496482`、mode 755 — **未变** |
| 宿主 sshd | `systemctl is-active ssh` | `active`（宿主服务未受影响） |
| 宿主 `/etc/ssh/sshd_config` | `sha256sum` | `f5f0b404…a4999`（未触碰） |

**本轮是否改动过主实例运行态配置：否**（全程隔离容器 + 独立 config/state/run/log；G-29 合规）。

## 7. 实测发现的真实代码缺陷（记录，不自修，另派）

| ID | 缺陷 | 证据 | 影响 | 本轮 workaround（仅容器） |
| --- | --- | --- | --- | --- |
| D1 | kore HEAD（ADR-0047）拒绝 `method_capabilities` 动作段含连字符，ssh-guard 0.5.0 dist 声明了 `ssh-guard.apply-hardening` / `ssh-guard.rollback-hardening` | `kore/internal/core/registry/validate.go:226`、`kore/pkg/pluginapi/pluginapitest/infocheck_test.go:109-110`；install 报动作段非法 | 当前 dist 无法在 kore HEAD 上安装/注册 | repack 删两键（值均 system:admin，等于插件级默认，授权不变） |
| D2 | supervisor 注入的 `KORE_STATE_DIR` 是插件安装目录（`filepath.Dir(inst.manifest.Dir)`），非内核账本所在 `<state>/`；ssh-guard 回滚读 `$KORE_STATE_DIR/changes.jsonl` 找不到账本 | `kore/internal/core/supervisor/start.go:83,100,169` vs `kore-plugin-ssh-guard/hardening.go:155-162`；回滚报 `no such file or directory` | 真实回滚链路断裂 | 同一份账本硬链接到插件读取路径（内容未改） |
| D3 | drop-in 头部注释写目标文件 `kore.conf`，实际文件名 `kore-ssh-guard-hardening.conf`（注释与实际漂移） | 步骤 2 content 原文 | 仅文案不一致，不影响功能 | 无（记录即可） |

> 三项均为隔离环境实测观察；在发行版宿主上的表现可能不同，另派时需在目标环境复核。

## 8. 交付

- 本报告路径（唯一写域）：`.agents/verify/c12-sshd-live-r79.md`。
- 提交：`git commit -s -m "[agent:c12-sshd-live] docs(verify): C12 SSH 加固 drop-in 隔离真机闭环实测" -- .agents/verify/c12-sshd-live-r79.md`（精确路径，只 commit，不 push / 不 tag）。
- 任务板：`task-438` claim → complete。
