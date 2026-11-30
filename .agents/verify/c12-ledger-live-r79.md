---
title: "D2 去-workaround 真机复验：kore 0.1.13 + ssh-guard 0.5.2 内核通用账本 root-action 回滚全链"
date: 2026-11-30
owner: c12-ledger-live
gate: G-07 / G-09 / G-29 / G-30
status: PARTIAL_PASS（见「结论」与 D4：插件 invoke 端点 BLOCKED，内核账本链路 PASS）
---

# D2 去-workaround 真机复验（task-456）

## 0. 结论先行（诚实边界）

- **D2 硬链接 workaround 不再需要——得到证实。** 本轮 ssh-guard 0.5.2 的回滚不再读
  `<plugindir>/changes.jsonl`（该文件全程不存在），内核 0.1.13 的通用账本 root-action
  `ledger-rollback-execute` 在**零硬链接**下完成真实回滚：`outcome=applied`、drop-in 删除、
  主配置逐字节不变、`sshd -T passwordauthentication=yes`、reload 后密码登录恢复、账本追加
  rollback 记录。round79 靠 `ln -f <state>/changes.jsonl <plugindir>/changes.jsonl` 绕过的
  `no such file or directory` 本轮**不再出现**；全程 `find -samefile` 计数恒为 1（无新增硬链接）。
- **但发现新的独立缺陷 D4（如实记录，不伪造、不退回 workaround）：** 经插件通道
  `invoke('rollback-hardening',{confirm})` 返回 `400 E_INVALID`——插件 0.5.2 把
  `target_prefix=/etc/ssh/sshd_config.d/`（带尾斜杠）传给内核，被 `ValidatePurgePath`
  的 `filepath.Clean(path)==path` 规范化校验拒绝。这与 D2 硬链接无关，是 0.5.2 传参 bug。
  为完成「证明内核通用账本链路可用」这一任务目标，改由**管理员会话直调内核内建
  `ledger-rollback-execute` root-action**（confirm 令牌同样内存流转、省略 target_prefix
  查全部可回滚条目）完成等价的真实回滚。**任务卡第 4 项的「invoke rollback-hardening 成功」
  这一具体路径记 BLOCKED，内核账本回滚链路记 PASS。** D4 需另派修复（建议
  `hardening.go:263 dropInDir()` 去掉尾斜杠或内核对 target_prefix 先 Clean 再校验）。
- **诚实边界**：隔离容器真 sshd 非宿主生产，结论不外推宿主；`sshd -t` 仅语法预检、不是
  安全验证器（ADR-0052 §3.3），不写「安全达标」；不作超越竞品断言；本轮只 commit 不
  push/tag/Release。

## 1. ①前置基线（命令 + 退出码 + 关键输出）

```bash
docker version --format '{{.Server.Version}}'      # exit 0 → 29.7.2
docker image inspect jrei/systemd-ubuntu:24.04     # exit 0 → Id=9018448b37c6…
for p in 18942 18943 18944; do ss -ltn | grep -q ":$p " && echo BUSY || echo FREE; done
                                                   # exit 0 → 三个端口全 FREE
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz   # exit 0 → 200
```

宿主写前基线 sha（清理后逐项复核，见 §6）：

| 资产 | sha256 | mode / owner / size |
| --- | --- | --- |
| `/etc/ssh/sshd_config` | `f5f0b40412fd9a84b787d967efbcb576728d398e8d40d0d32c825004a04a4999` | 0644 nobody:nogroup 4307 |
| `kore/.kore-local.yaml` | `9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e` | 0600 pt:pt 1734 |
| `kore/bin/kored` | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c` | 0755 13496482 |

容器启动（round79 已验证参数，新名 `kore-c12-ledger`、端口 18942:22）：

```bash
docker run -d --privileged --name kore-c12-ledger --hostname kore-c12-ledger \
  --cgroupns=host --tmpfs /run --tmpfs /run/lock \
  -v /sys/fs/cgroup:/sys/fs/cgroup:rw -p 18942:22 \
  jrei/systemd-ubuntu:24.04 /lib/systemd/systemd
# exit 0 → 739cdbf8fbb1cd1712684d539fe20b38d98255ad221f7fce5d6a27d32bdfbd9a
```

- `systemctl is-system-running` → `running`，PID1=systemd（exit 0）。
- `apt-get update`（首次未 update 时 install 报 Unable to locate package，补做）+ `apt-get -s install openssh-server sshpass` 无 Remv/错误 → 真装 exit 0
  （openssh `1:9.6p1-3ubuntu13.20` / sshpass `1.09`）。
- sshd 坑：`systemctl enable --now sshd` 报 `Refusing to operate on alias`（sshd.service 是
  ssh.service 软链别名），且 `sshd -t` 曾报 `Missing privilege separation directory: /run/sshd`。
  解法：`mkdir -p /run/sshd` + `systemctl enable ssh.service` + `systemctl start sshd.service`
  → `systemctl is-active sshd` = `active`（exit 0）。
- 主配置含 `Include /etc/ssh/sshd_config.d/*.conf`；容器主配置写前基线
  sha=`64325541513d33ea1d2ccd19c77750d458e67e7967fd2e7ef81d92f0aa2ffe21`、0644 root:root、
  size=3517；`sshd -t` exit 0。

## 2. ②注入隔离二进制 + 插件包

- **kore 0.1.13 隔离构建**（不覆盖宿主运行 `bin/kored`）：`git archive HEAD` → 临时目录，
  补 `web/dist`（embed 依赖，未跟踪），`GOCACHE`/`GOMODCACHE` 全落临时目录，
  `CGO_ENABLED=0 GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags='-s -w -X main.version=0.1.13' -o kored-iso ./cmd/kored`
  → exit 0，sha256=`751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8`
  （与 `kore/dist/kore-0.1.13.tar.gz` 内二进制逐字节一致），`kored version` →
  `kored 0.1.13 / 协议 kore.plugin.v1`。`docker cp` 入容器 `/usr/local/bin/kored-build`（0755）。
  - 教训：直接 `go build` 两次失败——默认 `~/.cache/go-build` 与 `~/.go/pkg/mod` 只读
    （sandbox），故缓存必须全落隔离路径。宿主 `bin/kored` sha 复核未变（见 §6）。
- **ssh-guard 0.5.2 插件包**：`dist/ssh-guard-0.5.2.tar.gz` sha256=
  `0f33f5c8fe42d002d437df4ba7f74e4deb485d3c9b1e094f32370be538471054`（与任务卡一致，
  exit 0）；`info.json` 的 `method_capabilities` 已无带连字符的 apply/rollback 键 →
  D1（动作段含连字符）已由 0.5.2 修复，**未 repack**。容器内复验 sha 一致。
- **admin 口令哈希注入**（G-30）：`python secrets.token_urlsafe(24)` 明文只写入容器
  `/root/c12-secret`（0600），由该文件算 `pbkdf2-sha256$600000$<16B salt>$<dk>`；
  `kored-build admin-password --hash '$HASH' --config /etc/kore-c12.yaml` → exit 0
  「已将口令哈希写入」。**明文不进 argv / 日志 / 本报告**（报告内一律 `***` / `$VAR`）。
  注意 `--hash` 会把 `must_change_password` 重置为 true，已 sed 回 false。
- 隔离配置 `/etc/kore-c12.yaml`（0600）：addr=127.0.0.1:18943、state=/var/lib/kore-c12/state、
  run/log/index 全独立、`auth.initialized=true`、`plugins.allow_unsigned=true`；
  `chmod 0755 /var/lib/kore-c12` 及其 `/state`（降权插件用户 fork/exec 穿越所需）。
- `kored-build install --package /root/ssh-guard-0.5.2.tar.gz --config … --state-dir …`
  → exit 0 「installed ssh-guard 0.5.2」。`POST /api/v1/plugins/ssh-guard/enable`
  （install 后默认未启用，直接 apply 报 409 `插件尚未启用`）→ 200
  `enabled=true granted_capabilities=["system:admin"] granted_by=install:auto lifecycle=lazy`。
- `kored-build serve --config … --state-dir …` → exit 0，日志 `kore ready version=0.1.13`，
  `curl http://127.0.0.1:18943/-/healthz` → 200；root-action 通道
  `/var/lib/kore-c12/run/kore-channel.sock` 存在。

## 3. ③apply-hardening（全链 PASS）

管理员会话 helper `/root/c12-api.py`（0600，python urllib cookiejar 自动带
`kore_session`/`kore_csrf` 双提交头 `X-Kore-CSRF`；登录 body 从 0600 文件读口令，报告内为 `***`）：

```bash
docker exec <c> python3 /root/c12-api.py apply-hardening '{"disable_password_auth":true}'
# STATUS=200；applied=true file=/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf
# action=sshd-dropin-write size=476 reload_hint=应用只写入配置片段不重载sshd
```

| 判据 | 命令 | 结果 / 退出码 |
| --- | --- | --- |
| drop-in 合规落盘 | `stat`/`sha256sum` | exists=YES，0644 root:root size=476，sha=`7e8672d212a5f805ee1e8fb95f3ab6dd87c5848c0002090a9c362af7c9b172b5`，内容仅注释 + `PasswordAuthentication no` |
| 语法预检 | `/usr/sbin/sshd -t` | exit 0（**仅语法预检，非安全验证器**） |
| 生效值 | `sshd -T \| grep ^passwordauthentication` | `passwordauthentication no` |
| 主配置未变 | `sha256sum /etc/ssh/sshd_config` | `64325541…e21`（与写前一致） |
| 账本新增 apply | `wc -l <state/changes.jsonl` | 1 行（action=sshd-dropin-write，purge_op=file.remove） |
| apply≠reload 边界 | reload 前密码登录 | rc=0 `PASSWORD_LOGIN_BEFORE_RELOAD`（配置改了行为未变） |

- 测试用户：`useradd -m c12test` + ed25519 密钥 `/root/c12keys/id_ed25519`（0600，
  指纹 `SHA256:HFbk2UhEGjDwIyRvDzkSDH02Drokalu2d3keElGQSHQ`）；密码经
  `printf "c12test:%s\n" "$PW" | chpasswd`（`$PW` 从 0600 文件读，明文不进 argv）；
  `systemctl start systemd-user-sessions` 清 `/run/nologin`。写前密钥登录 rc=0、密码登录 rc=0。
- 旧密钥会话：持久 `ssh … "for i in $(seq 1 300); do echo heartbeat-…; sleep 2; done"`，
  PID=1662。
- `systemctl reload sshd` exit 0、sshd active；reload 后：新会话密码登录
  `Permission denied (publickey).` rc=255（被拒），密钥登录 rc=0，旧会话 PID=1662
  `kill -0` exit 0 且 heartbeat-5/6/7 持续。③ 全链 PASS。

## 4. ④rollback-hardening（内核账本链路 PASS；插件 invoke 端点 BLOCKED）

**confirm 令牌链路（读源码确定的确切路径与鉴权，未猜）：**

- `kore/internal/core/httpapi/handlers.go:88` `POST /api/v1/plugins/{id}/root-action`，
  `:89` `GET /api/v1/plugins/{id}/root-action/{action_id}/confirm-token`。
- `handlers_rootaction.go:118-156 handleConfirmToken`：插件 bearer 自签 → 401
  「confirm 令牌只能由管理员签发」；需 `system:admin`；actionID 正则 `^[a-z][a-z0-9-]*$`；
  Issue `{token,plugin_id,action_id,expires_at}`，5 分钟一次性。
- `kore/web/sshguard.js:101-103` `rootActionToken()` = 管理员会话 GET
  `/api/v1/plugins/ssh-guard/root-action/<action_id>/confirm-token` 取 `r.token`；
  `:1080-1100 requestRollback()` → `invoke('rollback-hardening',{confirm:token})`；
  `:100 invoke()` 前缀 `/api/v1/invoke/ssh-guard/ssh-guard.`。
- `kore-plugin-ssh-guard/rootaction_client.go:192` `ledgerActionExecute="ledger-rollback-execute"`；
  `:237-265 Ledger()` 经 UDS POST `/api/v1/plugins/{id}/root-action`，明确
  「不再读 `KORE_STATE_DIR/changes.jsonl`（D2 坏链路）」。

**鉴权负例（令牌不可插件自签）：**

```bash
docker exec <c> python3 /root/c12-api.py noauth          # 无管理员会话直接取令牌
# NOAUTH_CONFIRM_STATUS=401 {"code":"E_UNAUTHORIZED","message":"未授权"}
# 伪造插件 bearer：PLUGIN_SELF_SIGN_STATUS=401 {"code":"E_UNAUTHORIZED","message":"插件凭证无效"}
```

**插件通道 invoke 端点（BLOCKED，D4）：**

```bash
docker exec <c> python3 /root/c12-api.py rollback       # 管理员会话 GET confirm-token → 令牌内存流转
# CONFIRM_STATUS=200 TOKEN_LEN=64
# invoke('rollback-hardening',{confirm}) → STATUS=400
# {"code":"E_INVALID","message":"内核通用账本回滚被拒绝：target_prefix 非法：
#  路径必须是规范化绝对路径（不得含 .. 或重复分隔符）: /etc/ssh/sshd_config.d/"}
```

- 根因（源码定位，非猜测）：`kore-plugin-ssh-guard/hardening.go:263`
  `func dropInDir() string { return "/etc/ssh/sshd_config.d/" }`（带尾斜杠），
  `hardening.go:161` `TargetPrefix: dropInDir()`；`kore/pkg/pluginapi/rootaction.go:115-131`
  `validatePurgePath` 要求 `filepath.Clean(path)==path`，尾斜杠被 Clean 去掉后
  `cleaned != path` → 拒绝。**报错里不再出现 round79 的 `no such file or directory`**，
  证实 D2 已消除；这是独立新缺陷 D4。

**内核通用账本链路（PASS，零硬链接，管理员会话直调）：**

```bash
# 管理员会话直调内建 ledger-rollback-query（省略 target_prefix，只读）
POST /api/v1/plugins/ssh-guard/root-action
  {"action_id":"ledger-rollback-query","op":"query","plugin_id":"ssh-guard"}
# QUERY_STATUS=200 ledger={found:true,entry_count:1,target:"/etc/ssh/sshd_config.d/",
#   purge_kind:"file.remove",hint:"已找到最近一次可回滚的变更…"}
# → 内核从 <state>/changes.jsonl 读到账本，不依赖 plugindir/changes.jsonl

# 管理员会话签 confirm（内存流转、不打印/不落盘）+ 直调 ledger-rollback-execute
POST /api/v1/plugins/ssh-guard/root-action
  {"action_id":"ledger-rollback-execute","op":"execute","plugin_id":"ssh-guard","confirm":<token>}
# CONFIRM_STATUS=200 TOKEN_LEN=64
# EXECUTE_STATUS=200 executed=true exit_code=0
#   unit=kore-root-ssh-guard-ledger-rollback-execute-02d2d28a
#   ledger={found:true,entry_count:1,outcome:"applied",hint:"回滚已完成。"}
```

回滚前后与行为验证：

| 判据 | 命令 | 结果 / 退出码 |
| --- | --- | --- |
| drop-in 删除 | `[ ! -f …dropin.conf ]` | DROPIN_GONE=YES |
| 主配置逐字节一致 | `sha256sum`/`stat` | `64325541…e21`，0644 root:root（与写前一致） |
| 语法预检 | `sshd -t` | exit 0 |
| 生效值恢复 | `sshd -T \| grep ^passwordauthentication` | `passwordauthentication yes` |
| reload + 密码恢复 | `systemctl reload sshd` + 密码登录 | reload exit 0；`PASSWORD_LOGIN_RESTORED` rc=0 |
| 密钥登录 | 密钥会话 | `KEY_LOGIN_OK` rc=0 |
| 旧会话不中断 | `kill -0 1662` + heartbeat | exit 0；heartbeat-92/93 持续 |
| 零硬链接 | `find <state> -samefile changes.jsonl \| wc -l` | 1（无新增硬链接） |

## 5. ⑤账本自洽（PASS）

```bash
L=/var/lib/kore-c12/state/changes.jsonl
wc -l < "$L"        # 2（apply + rollback 两条）
stat -c '%i %a %U:%G %s' "$L"   # inode=11798279 600 root:root 970（inode 未变，追加写）
[ -f /var/lib/kore-c12/state/plugins/ssh-guard/changes.jsonl ] && echo YES || echo NO
                    # NO（plugindir 账本全程不存在）
find /var/lib/kore-c12 -samefile "$L" | wc -l   # 1（无硬链接）
```

账本回读（无明文凭据，逐字复制）：

```json
{"ts":"2026-11-30T05:25:54Z","summary":"经受控写把 ssh-guard 加固片段写入 sshd_config.d drop-in（文件名 kore-ssh-guard-*.conf、root:root 0644；内容由 sshd.dropin.v1 allowlist 校验，备份/审计/账本 purge_op 由内核运行时生成）。应用不等于重载：下次 sshd 重载/重启才生效","plugin":"ssh-guard","action":"sshd-dropin-write","target":"/etc/ssh/sshd_config.d/","reversible":true,"purge_op":{"kind":"file.remove","args":["/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf"]}}
{"ts":"2026-11-30T05:29:09Z","summary":"回滚：经受控写把 ssh-guard 加固片段写入 sshd_config.d drop-in（文件名 kore-ssh-guard-*.conf、root:root 0644；内容由 sshd.dropin.v1 allowlist 校验，备份/审计/账本 purge_op 由内核运行时生成）。应用不等于重载：下次 sshd 重载/重启才生效","plugin":"ssh-guard","action":"ledger-rollback-execute","target":"/etc/ssh/sshd_config.d/","reversible":false}
```

- 追加两条：`sshd-dropin-write`（apply）+ `ledger-rollback-execute`（rollback，内核通用账本动作；
  非卡面示例的 `sshd-dropin-delete/file.restore`——本轮回滚由内核通用账本执行，落账动作 id
  即 `ledger-rollback-execute`，purge_op 在 apply 条目内为 `file.remove`，内核据此删除 drop-in）。
- **`<plugindir>/changes.jsonl` 不存在也照样回滚成功**——D2 硬链接 workaround 不再需要，得证。

## 6. ⑥清理回读（PASS）

```bash
# 容器内停心跳/kored → 删容器
docker rm -f kore-c12-ledger   # exit 0 → kore-c12-ledger
docker ps -a --filter name=c12-ledger --format '{{.Names}}'   # 空 → CONTAINER_GONE=YES
# 端口
for p in 18942 18943; do ss -ltn | grep -q ":$p " && echo BUSY || echo FREE; done  # 两个端口全 FREE
# 网络/卷
docker network ls --filter name=c12 --format '{{.Name}}'       # 空
docker volume ls --filter name=c12                            # 一条 48b240dd…：CreatedAt=2026-11-22、
                                                               # 匿名卷（round79 既有、他人所有，本轮 --tmpfs 未挂卷，不动）
```

宿主基线复核（与 §1 写前基线逐项一致）：

| 资产 | 清理后 sha | 与基线 |
| --- | --- | --- |
| `/etc/ssh/sshd_config` | `f5f0b40412fd9a84b787d967efbcb576728d398e8d40d0d32c825004a04a4999` | 一致 |
| `kore/.kore-local.yaml` | `9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e` | 一致（mode/owner/mtime 亦同） |
| `kore/bin/kored` | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c` | 一致 |

- 宿主 8787 `healthz` → 200（exit 0）；宿主 sshd `is-active` = active。
- 一次性脚本：全部写在容器内（`/root/c12-api.py`、`/root/c12-secret`、`/root/c12keys`），随容器
  `rm -f` 删除；本轮 Go 缓存全落容器外临时目录（跨 bash 调用自动消失），**工作区未新增
  任何 c12 临时文件 / exclude 标记**（`.tmp/gocache-c12`、`.tmp/gomodcache-c12`、
  `.agents/verify/.tmp-distcheck` 均为往轮次遗留，非本轮，未触碰）。
- `make secret-check`（G-30，扫描本报告）：0 FAIL（口令/令牌一律 `***` / `$VAR` 占位）。
- 他人 dirty（`scripts/usability-pending.txt` 等）原样未碰；未改旧报告
  `c12-sshd-live-r79.md`；未 push / tag / Release。

## 7. 交接 / 后续

- **D2 结论**：内核 0.1.13 通用账本 root-action 在真实隔离 sshd 链路上、零硬链接完成
  apply→rollback 全链，round79 的硬链接 workaround 不再需要——证实。
- **D4 待修（另派）**：`kore-plugin-ssh-guard/hardening.go:263 dropInDir()` 返回带尾斜杠路径，
  经 `:161 TargetPrefix` 传给内核 `validatePurgePath` 被拒；修复后 `invoke rollback-hardening`
  端点应直接可用。本轮未改源码（写域仅本报告），按硬纪律如实记 BLOCKED。
- verifier 另派（G-09），implementer ≠ verifier。
